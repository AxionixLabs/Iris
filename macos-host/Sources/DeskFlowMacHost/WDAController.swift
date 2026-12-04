import AppKit
import Foundation
import ImageIO
import Darwin

/// Uses monotonic time so clock changes cannot keep a disconnected mirror ready.
struct WDAVideoHealth {
    static let staleInterval: TimeInterval = 5
    private(set) var startedAt: TimeInterval?
    private(set) var receivedAt: TimeInterval?

    mutating func begin(at now: TimeInterval) { startedAt = now; receivedAt = nil }
    mutating func receive(at now: TimeInterval) { receivedAt = now }
    func isFresh(at now: TimeInterval) -> Bool {
        guard let receivedAt else { return false }
        return now - receivedAt < Self.staleInterval
    }
    func isStale(at now: TimeInterval) -> Bool {
        guard let reference = receivedAt ?? startedAt else { return false }
        return now - reference >= Self.staleInterval
    }
}

/// One device session at a time per phone view; every forwarder is explicitly bound to its USB UDID.
@MainActor
final class WDAController {
    let input = WDAInputProvider()
    var onLog: ((String) -> Void)?
    private var inputReady = false
    var onEvent: (([String: Any], (() -> Void)?) -> Void)?
    var onFrame: ((Data) -> Void)?
    private(set) var serial = ""
    private(set) var latestFrame: Data?
    private var controlPort = 0, videoPort = 0
    private static var reservedPorts: Set<Int> = []
    private var forwarder: Process?, runner: Process?
    private var runnerSerial = ""
    private var runnerLog: FileHandle?
    private var forwarderLog: FileHandle?
    private var stream: WDAMjpegStream?
    private var serviceTask: Task<Void, Never>?
    private var healthTask: Task<Void, Never>?
    private var videoHealth = WDAVideoHealth()
    private var freshVideo: Bool { videoHealth.isFresh(at: ProcessInfo.processInfo.systemUptime) }
    private static let usbRecoveryMessage = "iPhone 连接中断或 WDA 无响应，请检查 USB 连接并解锁手机；正在自动重连，也可点击重试"
    private var token = UUID(), videoToken = UUID()
    private var sessionID = "", frameSession = ""
    private var error = "", phase = "stopped"
    private var signing: WDASigning?
    private var signingUpdateSerial: String?
    private var ready = false, delivering = false
    private var lastFrame = Date.distantPast, statsAt = Date()
    private var frames = 0, sequence = 0, width = 0, height = 0
    private var previewPending: WDAVideoFrame?
    private var timings: [String: [Double]] = [:]
    private func recordTiming(_ name: String, _ milliseconds: Double) {
        guard milliseconds.isFinite, milliseconds >= 0, milliseconds < 120_000 else { return }
        timings[name, default: []].append(milliseconds)
        if timings[name]!.count > 256 { timings[name]!.removeFirst() }
    }
    func recordPreviewTiming(_ payload: [String: Any]) {
        guard payload["serial"] as? String == serial, payload["session_id"] as? String == frameSession else { return }
        for key in ["decode_ms", "draw_ms", "receive_to_draw_ms", "render_fps"] {
            if let value = payload[key] as? Double { recordTiming(key, value) }
        }
    }
    private var deliveryMs = 0.0, cpuAt = ProcessInfo.processInfo.systemUptime, cpuSeconds = 0.0
    private var runnerAttempt = Date.distantPast
    private var serviceFailureSince: Date?
    private var statusFailureCount = 0
    private let http: URLSession
    private let healthHTTP: URLSession
    private let signingDirectory: URL
    private let separateRunnerLog: Bool
    static var directory: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/DeskFlow/WDA")
    }

    init(signingDirectory: URL = WDAController.directory, separateRunnerLog: Bool = false) {
        self.signingDirectory = signingDirectory
        self.separateRunnerLog = separateRunnerLog
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        config.timeoutIntervalForRequest = 30; config.timeoutIntervalForResource = 35
        http = URLSession(configuration: config)
        let healthConfig = URLSessionConfiguration.ephemeral
        healthConfig.connectionProxyDictionary = [:]
        healthConfig.timeoutIntervalForRequest = 2; healthConfig.timeoutIntervalForResource = 2
        healthHTTP = URLSession(configuration: healthConfig)
        input.request = { [weak self] route, body in
            guard let self, self.inputReady, self.ready, self.freshVideo, !self.sessionID.isEmpty else { throw WDAError("WDA 输入尚未就绪，请等待连接恢复") }
            let generation = self.token
            _ = try await self.call("/session/\(self.sessionID)/wda/\(route)", body: body)
            guard generation == self.token else { throw CancellationError() }
        }
        input.screenSize = { [weak self] in
            guard let self, self.inputReady, self.ready, self.freshVideo else { throw WDAError("WDA 会话未就绪") }
            let value = try await self.call("/session/\(self.sessionID)/window/size")["value"] as? [String: Any] ?? [:]
            return CGSize(width: (value["width"] as? NSNumber)?.doubleValue ?? 0,
                          height: (value["height"] as? NSNumber)?.doubleValue ?? 0)
        }
        input.onTiming = { [weak self] name, ms in self?.recordTiming(name, ms) }
        input.onError = { [weak self] message in
            guard let self else { return }
            onLog?("WDA input: \(message)")
            self.onEvent?(["kind": "device-screen-control-error", "serial": self.serial,
                           "backend": "ios-wda", "error": message], nil)
        }
    }

    func state(for requested: String) -> [String: Any] {
        let active = requested == serial && (serviceTask != nil || phase == "signature-updating")
        var value: [String: Any] = ["ok": error.isEmpty, "active": active, "ready": active && ready && freshVideo,
                "serial": requested, "backend": "ios-wda", "error": error,
                "input_ready": active && inputReady && ready && freshVideo, "session_id": frameSession, "phase": phase, "width": width, "height": height,
                "control_port": controlPort, "video_port": videoPort]
        if requested == serial { value["signing"] = signing?.state(at: Date()) }
        return value
    }
    private func emitState() {
        var value = state(for: serial); value["kind"] = "device-screen-state"
        onEvent?(value, nil)
    }

    func start(serial: String, reconnect: Bool = false) -> [String: Any] {
        guard !serial.isEmpty else { return ["ok": false, "error": "未选择 iPhone"] }
        if self.serial == serial, phase == "signature-updating" || (!reconnect && phase != "stopped") {
            return state(for: serial)
        }
        stop(preservingRunner: runnerSerial == serial)
        self.serial = serial; error = ""; phase = "connecting"; frameSession = UUID().uuidString
        signing = WDASigning.load(serial: serial, directory: signingDirectory)
        if signingUpdateSerial == serial {
            phase = "signature-updating"
            emitState()
            return state(for: serial)
        }
        if stopIfSignatureExpired() { return state(for: serial) }
        statusFailureCount = 0; serviceFailureSince = nil
        let generation = token
        videoHealth.begin(at: ProcessInfo.processInfo.systemUptime)
        // Runs independently of serialized XCTest commands, including a stalled input request.
        healthTask = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(500)) }
                catch { return }
                guard let self, self.token == generation else { return }
                if self.stopIfSignatureExpired() { return }
                if self.videoHealth.isStale(at: ProcessInfo.processInfo.systemUptime) {
                    self.invalidateVideo(message: Self.usbRecoveryMessage)
                }
            }
        }
        serviceTask = Task { [weak self] in
            guard let self else { return }
            var failures = 0
            while !Task.isCancelled && self.token == generation {
                do {
                    try self.ensureForwarder()
                    // XCTest serializes commands. Do not queue health probes behind
                    // an active gesture and mistake that wait for a dead Runner.
                    if self.input.isExecuting {
                        try await Task.sleep(for: .milliseconds(500))
                        continue
                    }
                    let status: [String: Any]
                    do { status = try await self.call("/status") }
                    catch {
                        try Task.checkCancellation()
                        guard self.token == generation else { return }
                        if self.forwarder?.isRunning != true { throw WDAError("USB 端口转发进程已退出，将重新连接") }
                        self.statusFailureCount += 1
                        if self.serviceFailureSince == nil { self.serviceFailureSince = Date() }
                        let failureAge = Date().timeIntervalSince(self.serviceFailureSince!)
                        let frameFresh = self.freshVideo
                        // Keep live video and its Runner while the control endpoint recovers.
                        // Inputs remain disabled until a successful lock/session probe.
                        if failureAge >= 12 { try self.ensureRunner() }
                        if frameFresh || self.statusFailureCount < 3 {
                            self.phase = "control-recovering"
                            self.error = frameFresh ? "WDA 控制连接暂时无响应，画面仍在接收；正在自动恢复控制" : Self.usbRecoveryMessage
                            self.emitState()
                            try await Task.sleep(for: .milliseconds(frameFresh ? 250 : 500))
                            continue
                        }
                        throw WDAError("USB 转发进程仍在运行，但设备端 WDA 无响应；正在等待 Runner 或 USB 恢复")
                    }
                    try Task.checkCancellation()
                    guard self.token == generation else { return }
                    self.serviceFailureSince = nil
                    self.statusFailureCount = 0
                    if self.sessionID.isEmpty || self.sessionID != status["sessionId"] as? String {
                        self.input.reset()
                        self.sessionID = status["sessionId"] as? String ?? ""
                        if self.sessionID.isEmpty {
                            let session = try await self.call("/session", body: ["capabilities": ["alwaysMatch": [:]]])
                            self.sessionID = session["sessionId"] as? String ?? (session["value"] as? [String: Any])?["sessionId"] as? String ?? ""
                        }
                        guard !self.sessionID.isEmpty else { throw WDAError("WDA 未返回有效自动化会话") }
                        _ = try await self.call("/session/\(self.sessionID)/appium/settings", body: ["settings": [
                            "mjpegServerFramerate": 15, "mjpegServerScreenshotQuality": 70,
                            "mjpegScalingFactor": 75, "mjpegFixOrientation": true,
                            "waitForIdleTimeout": 0.5, "animationCoolOffTimeout": 0.2]])
                    }
                    try Task.checkCancellation()
                    guard self.token == generation else { return }
                    if self.stream == nil {
                        self.startVideo(generation: generation)
                    }
                    let locked = try await self.call("/session/\(self.sessionID)/wda/locked")["value"] as? Bool ?? true
                    try Task.checkCancellation()
                    guard self.token == generation else { return }
                    self.inputReady = !locked
                    self.error = locked ? "iPhone 已锁定，请在手机上解锁；DeskFlow 不读取或输入锁屏密码" : (self.ready ? "" : "正在等待 WDA 视频帧，输入控制将在画面恢复后启用")
                    self.phase = locked ? "device-locked" : (self.ready ? "streaming" : "video-connecting")
                    self.emitState()
                    failures = 0
                    try await Task.sleep(for: .seconds(3))
                } catch is CancellationError { break }
                catch {
                    guard self.token == generation else { return }
                    failures += 1; self.inputReady = false; self.error = "\(Self.usbRecoveryMessage)（\(error.localizedDescription)）"
                    if !self.freshVideo { self.ready = false; self.latestFrame = nil }
                    self.phase = "recovering"; self.input.reset(); self.sessionID = ""
                    self.emitState(); self.onLog?("WDA recovery attempt=\(failures): \(self.error)")
                    // Video is independent: leave any running stream alive while HTTP recovers.
                    try? await Task.sleep(for: .seconds(min(10, 1 + failures)))
                }
            }
        }
        emitState()
        return state(for: serial)
    }

    // Closing a phone view only releases its video/input/USB channels. Keep our
    // XCTest launcher alive so returning to this phone can reuse the Runner.
    // App exit, a different iPhone, and native mirroring still release ownership.
    func stop(preservingRunner: Bool = false, emitStopped: Bool = true) {
        token = UUID(); videoToken = UUID(); serviceTask?.cancel(); serviceTask = nil
        healthTask?.cancel(); healthTask = nil; videoHealth = WDAVideoHealth()
        input.reset(); stream?.stop(); stream = nil
        if forwarder?.isRunning == true { forwarder?.terminate() }; forwarder = nil
        if !preservingRunner {
            if runner?.isRunning == true {
                onLog?("WDA stopping owned Runner pid=\(runner!.processIdentifier) device=\(runnerSerial)")
                runner?.terminate()
            }
            runner = nil; runnerSerial = ""
            try? runnerLog?.close(); runnerLog = nil
            runnerAttempt = .distantPast
        } else if runner?.isRunning == true {
            onLog?("WDA view stopped; retained Runner pid=\(runner!.processIdentifier) device=\(runnerSerial)")
        }
        try? forwarderLog?.close(); forwarderLog = nil
        serviceFailureSince = nil; statusFailureCount = 0
        ready = false; inputReady = false; delivering = false; previewPending = nil; timings.removeAll(); latestFrame = nil; sessionID = ""
        phase = "stopped"; error = ""; signing = nil; width = 0; height = 0; sequence = 0
        if emitStopped && !serial.isEmpty { emitState() }
        serial = ""
    }

    func renewSigning(serial: String) async throws {
        guard !serial.isEmpty, self.serial == serial else { throw WDAError("请先打开这台 iPhone 的独立控制模式") }
        guard signingUpdateSerial == nil else { throw WDAError("WDA 签名正在更新") }
        guard signing?.state(at: Date())["can_renew"] as? Bool == true else {
            throw WDAError("未找到这台 iPhone 注册的 WDA 工程，请先配置 Xcode 签名")
        }
        signingUpdateSerial = serial
        setSigningPhase("signature-updating", message: "")
        defer {
            signingUpdateSerial = nil
            if self.serial == serial, phase == "signature-updating" {
                phase = "stopped"
                _ = start(serial: serial, reconnect: true)
            }
        }
        try await WDASigning.renew(serial: serial, directory: signingDirectory)
    }

    private func stopIfSignatureExpired() -> Bool {
        guard let signing, signing.expires_at <= Date().timeIntervalSince1970 else { return false }
        setSigningPhase("signature-expired", message: "WDA 签名描述文件已过期，请更新签名并重新安装 Runner")
        return true
    }

    private func setSigningPhase(_ phase: String, message: String) {
        let selected = serial, installedSigning = signing
        stop(emitStopped: false)
        serial = selected; signing = installedSigning; frameSession = UUID().uuidString
        self.phase = phase; error = message
        emitState()
        if !message.isEmpty { onLog?("WDA \(phase): \(message)") }
    }

    func screenshotPNG(serial: String) throws -> Data {
        try screenshotFrame(serial: serial).png
    }

    func screenshotFrame(serial: String) throws -> (png: Data, timestamp: Int) {
        guard self.serial == serial, ready, freshVideo, Date().timeIntervalSince(lastFrame) < 3,
              let jpeg = latestFrame, let image = NSBitmapImageRep(data: jpeg),
              let png = image.representation(using: .png, properties: [:]) else {
            throw WDAError("当前没有新鲜的 iPhone 视频帧，请等待视频连接恢复")
        }
        return (png, Int(lastFrame.timeIntervalSince1970 * 1000))
    }

    func sendControl(_ payload: [String: Any]) {
        guard payload["serial"] as? String == serial else { return }
        guard inputReady && ready && freshVideo else { input.onError?("独立控制尚未连接，请保持 iPhone 解锁并检查 USB"); return }
        if let sent = payload["sent_at_ms"] as? Double {
            recordTiming("input_bridge", Date().timeIntervalSince1970 * 1000 - sent)
        }
        // DOM event creation to bridge send; does not measure hardware/OS capture time.
        if let dispatch = payload["event_dispatch_ms"] as? Double { recordTiming("event_dispatch", dispatch) }
        input.send(payload)
    }

    static func requestTimeout(for path: String) -> TimeInterval {
        // Health probes must not inherit the longer budget required for XCTest gestures/setup.
        path == "/status" || path.hasSuffix("/wda/locked") || path.hasSuffix("/window/size") ? 2 : 30
    }

    private func call(_ path: String, body: [String: Any]? = nil) async throws -> [String: Any] {
        let generation = token
        do { return try await performCall(path, body: body) }
        catch {
            // A cancelled request from the previous view must not change the replacement view.
            guard generation == token, !Task.isCancelled else { throw CancellationError() }
            inputReady = false
            if !freshVideo { ready = false; latestFrame = nil }
            self.error = "\(Self.usbRecoveryMessage)（\(error.localizedDescription)）"
            phase = "control-recovering"
            emitState()
            throw error
        }
    }

    private func performCall(_ path: String, body: [String: Any]? = nil) async throws -> [String: Any] {
        let generation = token
        var request = URLRequest(url: URL(string: "http://127.0.0.1:\(controlPort)\(path)")!)
        request.timeoutInterval = Self.requestTimeout(for: path)
        if let body {
            request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let transport = Self.requestTimeout(for: path) == 2 ? healthHTTP : http
        let (data, response) = try await transport.data(for: request)
        try Task.checkCancellation()
        guard generation == token else { throw CancellationError() }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw WDAError("WDA 返回无效 JSON") }
        let value = json["value"] as? [String: Any]
        guard (response as? HTTPURLResponse)?.statusCode == 200, value?["error"] == nil else {
            throw WDAError(value?["message"] as? String ?? "WDA 请求失败：\(path)")
        }
        return json
    }

    private func ensureForwarder() throws {
        if forwarder?.isRunning == true { return }
        if stream != nil { invalidateVideo(message: Self.usbRecoveryMessage) }
        let paths = ["/opt/homebrew/bin/iproxy", "/usr/local/bin/iproxy"]
        guard let executable = paths.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else {
            throw WDAError("缺少 USB 转发工具 iproxy，请安装 libimobiledevice / libusbmuxd")
        }
        let control = try Self.reservePort(preferred: 18100)
        var video: Int?
        var launched = false
        defer {
            if !launched {
                Self.releasePort(control)
                if let video { Self.releasePort(video) }
            }
        }
        let preview = try Self.reservePort(preferred: 19100)
        video = preview
        controlPort = control
        videoPort = preview
        let process = Process(); process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = ["--udid", serial, "--local", "--source", "127.0.0.1", "\(controlPort):8100", "\(videoPort):9100"]
        try FileManager.default.createDirectory(at: Self.directory, withIntermediateDirectories: true)
        let log = Self.directory.appendingPathComponent("usb-\(serial).log")
        try? forwarderLog?.close()
        FileManager.default.createFile(atPath: log.path, contents: nil)
        forwarderLog = try FileHandle(forWritingTo: log)
        process.standardOutput = forwarderLog; process.standardError = forwarderLog
        process.terminationHandler = { [weak self] process in
            let pid = process.processIdentifier, status = process.terminationStatus
            Task { @MainActor in
                Self.releasePort(control)
                Self.releasePort(preview)
                guard let self else { return }
                self.onLog?("WDA USB forwarder ended pid=\(pid) status=\(status)")
                guard self.forwarder?.processIdentifier == pid else { return }
                self.forwarder = nil
                self.invalidateVideo(message: Self.usbRecoveryMessage)
            }
        }
        try process.run(); launched = true; forwarder = process
        onLog?("WDA USB forwarder pid=\(process.processIdentifier) device=\(serial) control=\(controlPort) video=\(videoPort)")
    }

    private func ensureRunner() throws {
        if let runner {
            // Let the termination handler inspect this launch's log before another attempt.
            guard runner.isRunning else { return }
            // Only restart the process this controller launched, after allowing XCTest startup time.
            guard let since = serviceFailureSince, Date().timeIntervalSince(since) > 20,
                  Date().timeIntervalSince(runnerAttempt) > 20 else { return }
            // Fresh frames prove the existing Runner is still serving video.
            // An input failure alone must never tear down that channel.
            guard Date().timeIntervalSince(lastFrame) > 15 else { return }
            runner.terminate()
            onLog?("WDA owned Runner unresponsive for 20s; terminating before retry")
            return
        }
        // Device-specific paths are user-local configuration, never credentials or repository dependencies.
        let url = Self.directory.appendingPathComponent("devices.json")
        guard let data = try? Data(contentsOf: url),
              let devices = try? JSONSerialization.jsonObject(with: data) as? [String: [String: String]],
              let testRun = devices[serial]?["xctestrun"], FileManager.default.fileExists(atPath: testRun) else {
            throw WDAError("USB 转发进程运行中，但 Runner 无响应。尚未配置此设备的已签名 xctestrun；使用 scripts/ios/configure-wda.sh 注册现有产物后可自动恢复。")
        }
        let configuration = try Data(contentsOf: URL(fileURLWithPath: testRun))
        try Self.validateInstalledRunner(configuration)
        guard Date().timeIntervalSince(runnerAttempt) > 5 else { return }
        runnerAttempt = Date()
        try FileManager.default.createDirectory(at: Self.directory, withIntermediateDirectories: true)
        let logURL = Self.directory.appendingPathComponent(separateRunnerLog ? "runner-\(serial).log" : "runner.log")
        if !FileManager.default.fileExists(atPath: logURL.path) { FileManager.default.createFile(atPath: logURL.path, contents: nil) }
        try? runnerLog?.close()
        let output = try FileHandle(forWritingTo: logURL)
        let logOffset = try output.seekToEnd()
        runnerLog = output
        let process = Process(); process.executableURL = URL(fileURLWithPath: "/usr/bin/xcodebuild")
        process.arguments = ["-xctestrun", testRun, "-destination", "platform=iOS,id=\(serial)",
                             "-only-testing:WebDriverAgentRunner/UITestingUITests/testRunner", "test-without-building"]
        process.standardOutput = runnerLog; process.standardError = runnerLog
        process.terminationHandler = { [weak self] process in
            let pid = process.processIdentifier, status = process.terminationStatus
            let reason = process.terminationReason == .uncaughtSignal ? "signal" : "exit"
            Task { @MainActor in
                guard let self else { return }
                self.onLog?("WDA Runner launcher ended pid=\(pid) reason=\(reason) status=\(status)")
                guard self.runner?.processIdentifier == pid else { return }
                self.runner = nil
                self.runnerSerial = ""
                try? self.runnerLog?.close()
                self.runnerLog = nil
                if status != 0, reason == "exit", self.serviceTask != nil, !self.freshVideo {
                    if self.stopIfSignatureExpired() { return }
                    let report = WDASigning.lastLogText(at: logURL, after: logOffset)
                    if report.localizedCaseInsensitiveContains("Developer App Certificate is not trusted") {
                        self.setSigningPhase("signature-untrusted", message: "iPhone 拒绝启动 WDA Runner：开发者签名不受信任。请在手机的 VPN 与设备管理中检查信任状态，或更新 WDA 签名。")
                    }
                }
            }
        }
        try process.run(); runner = process; runnerSerial = serial
        onLog?("WDA restarting existing Runner pid=\(process.processIdentifier), no build or signing")
    }

    static func validateInstalledRunner(_ data: Data) throws {
        guard let plist = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              let target = plist["WebDriverAgentRunner"] as? [String: Any],
              target["UseDestinationArtifacts"] as? Bool == true,
              let bundle = target["TestHostBundleIdentifier"] as? String, !bundle.isEmpty,
              target["TestBundleDestinationRelativePath"] as? String == "__TESTHOST__/PlugIns/WebDriverAgentRunner.xctest",
              target["TestHostPath"] == nil, target["TestBundlePath"] == nil, target["UITargetAppPath"] == nil,
              Set(plist.keys).isSubset(of: ["WebDriverAgentRunner", "__xctestrun_metadata__"]) else {
            throw WDAError("Runner 配置必须使用已安装产物（UseDestinationArtifacts）；请重新注册现有 xctestrun。不会自动安装或签名。")
        }
    }

    private func invalidateVideo(message: String) {
        // Invalidate queued delegate callbacks before cancelling the old stream.
        videoToken = UUID()
        stream?.stop(); stream = nil; videoHealth = WDAVideoHealth()
        ready = false; inputReady = false; latestFrame = nil
        delivering = false; previewPending = nil; input.reset()
        error = message; phase = "video-reconnecting"; emitState()
    }

    private func startVideo(generation: UUID) {
        videoToken = UUID(); let video = videoToken
        stream?.stop(); ready = false; delivering = false; previewPending = nil; latestFrame = nil
        videoHealth.begin(at: ProcessInfo.processInfo.systemUptime)
        var usage = rusage(); getrusage(RUSAGE_SELF, &usage)
        cpuSeconds = Double(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) + Double(usage.ru_utime.tv_usec + usage.ru_stime.tv_usec) / 1_000_000
        cpuAt = ProcessInfo.processInfo.systemUptime
        frameSession = UUID().uuidString; sequence = 0; frames = 0; statsAt = Date()
        phase = "video-connecting"; error = ""; emitState()
        let stream = WDAMjpegStream()
        let mailbox = WDALatestFrame()
        stream.onFrame = { [weak self] jpeg in
            guard let frame = WDAVideoFrame(jpeg), mailbox.offer(frame) else { return }
            Task { @MainActor in
                guard let self, self.token == generation, self.videoToken == video else { return }
                if let frame = mailbox.take() { self.receive(frame) }
            }
        }
        stream.onFailure = { [weak self] message in
            Task { @MainActor in
                guard let self, self.token == generation, self.videoToken == video else { return }
                self.invalidateVideo(message: "\(Self.usbRecoveryMessage)（视频流中断：\(message)）")
            }
        }
        self.stream = stream; stream.start(port: videoPort)
    }

    private func receive(_ frame: WDAVideoFrame) {
        let jpeg = frame.jpeg, w = frame.width, h = frame.height
        input.observeFrame(width: w, height: h)
        videoHealth.receive(at: ProcessInfo.processInfo.systemUptime)
        latestFrame = jpeg; lastFrame = Date(); frames += 1; width = w; height = h
        recordTiming("jpeg_prepare", frame.preparedMs)
        recordTiming("frame_dispatch", Date().timeIntervalSince1970 * 1000 - frame.receivedAt * 1000)
        onFrame?(jpeg)
        if !ready { ready = true; if inputReady { error = ""; phase = "streaming" }; emitState() }
        if Date().timeIntervalSince(statsAt) >= 10 {
            var usage = rusage(); getrusage(RUSAGE_SELF, &usage)
            let cpu = Double(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) + Double(usage.ru_utime.tv_usec + usage.ru_stime.tv_usec) / 1_000_000
            let uptime = ProcessInfo.processInfo.systemUptime
            onLog?(String(format: "WDA stats fps=%.1f delivery_ms=%.1f host_cpu=%.1f%% host_peak_rss_mb=%.1f size=%dx%d", Double(frames) / Date().timeIntervalSince(statsAt), deliveryMs, (cpu - cpuSeconds) / max(0.1, uptime - cpuAt) * 100, Double(usage.ru_maxrss) / 1048576, w, h))
            for (name, values) in timings.sorted(by: { $0.key < $1.key }) where !values.isEmpty {
                let sorted = values.sorted()
                onLog?(String(format: "WDA perf %@ n=%d p50=%.2f p95=%.2f", name, sorted.count, sorted[sorted.count / 2], sorted[min(sorted.count - 1, Int(Double(sorted.count) * 0.95))]))
            }
            timings.removeAll(keepingCapacity: true)
            cpuAt = uptime; cpuSeconds = cpu; statsAt = Date(); frames = 0
        }
        if delivering { previewPending = frame; return }
        deliverPreview(frame)
    }

    private func deliverPreview(_ frame: WDAVideoFrame) {
        delivering = true; sequence += 1
        let generation = token, video = videoToken, received = Date()
        onEvent?(["kind": "device-screen-image", "serial": serial, "backend": "ios-wda",
                  "session_id": frameSession, "sequence": sequence, "mime_type": "image/jpeg",
                  "data": frame.base64, "width": frame.width, "height": frame.height,
                  // This is host receive time, NOT a device capture timestamp.
                  "received_at_ms": frame.receivedAt * 1000], { [weak self] in
            guard let self, self.token == generation, self.videoToken == video else { return }
            self.delivering = false; self.deliveryMs = Date().timeIntervalSince(received) * 1000
            if let pending = self.previewPending {
                self.previewPending = nil
                self.deliverPreview(pending)
            }
        })
    }

    static func reservePort(preferred: Int) throws -> Int {
        for _ in 0..<16 {
            let port = try availablePort(preferred: reservedPorts.contains(preferred) ? 0 : preferred)
            if reservedPorts.insert(port).inserted { return port }
        }
        throw WDAError("无法为设备分配独立的 WDA 转发端口")
    }

    static func releasePort(_ port: Int) { reservedPorts.remove(port) }

    private static func availablePort(preferred: Int) throws -> Int {
        func bindPort(_ port: Int) -> Int? {
            let fd = socket(AF_INET, SOCK_STREAM, 0); guard fd >= 0 else { return nil }
            defer { Darwin.close(fd) }
            var address = sockaddr_in(); address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            address.sin_family = sa_family_t(AF_INET); address.sin_port = UInt16(port).bigEndian
            address.sin_addr.s_addr = inet_addr("127.0.0.1")
            let result = withUnsafePointer(to: &address) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
            }
            guard result == 0 else { return nil }
            var length = socklen_t(MemoryLayout<sockaddr_in>.size)
            _ = withUnsafeMutablePointer(to: &address) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &length) }
            }
            return Int(UInt16(bigEndian: address.sin_port))
        }
        guard let port = bindPort(preferred) ?? bindPort(0) else { throw WDAError("无法分配 WDA 本地端口") }
        return port
    }
}

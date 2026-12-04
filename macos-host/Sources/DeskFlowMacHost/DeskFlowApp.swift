import AppKit
import Foundation
import WebKit
import Darwin
import ServiceManagement
import CoreGraphics
import UniformTypeIdentifiers

private let jsonOptions: JSONSerialization.WritingOptions = [.fragmentsAllowed]

private struct IosMonitorHostError: LocalizedError {
    let errorDescription: String?
    init(_ description: String) { errorDescription = description }
}

@MainActor
final class DeskFlowApplication: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private static let deviceMeshURL = URL(string: "http://192.168.2.85/#jobs")!
    private let desktop = DesktopServices()
    private let hotkeys = GlobalHotkeys()
    private let iosMirror = NativeIosMirror()
    private var wda = WDAController()
    private var canvasWDA: [String: WDAController] = [:]
    private struct CanvasLease: Equatable {
        let platform: String
        let token: String
        func workerOwner(_ owner: String) -> String { "\(owner):\(token)" }
    }
    private var canvasDevices: [String: [String: CanvasLease]] = [:]
    private var primaryWDADevice = ""
    private var primaryWDAAttached = false
    private var wdaReminderTask: Task<Void, Never>?
    private var announcedWDAExpiry: [String: TimeInterval] = [:]
    private var iosMode = "native"
    private var mirrorOperation: Task<Void, Never>?
    private var iosMirrorGeneration = 0
    private let iosRecordingProtection = IosRecordingProtectionStore()
    private lazy var iosMonitorRecorder = IosMonitorRecorder(protection: iosRecordingProtection)
    private var iosMonitorOperationInProgress = false
    private var terminationPending = false
    private var configurationSaving = false
    private let rpcRoutes = WindowRPCRoutes<WKWebView>()
    private var businessWindows: [String: BusinessWindow] = [:]
    private var visibilityRevision = 0
    private var phoneToolsActivated = false
    private var phonePageVisible = false
    private var currentConfig: [String: Any] = [:]
    private var screenshotProcess: Process?
    private var screenshotURL: URL?
    private var screenshotRequestID: String?
    private var window: NSWindow?
    private var webView: WKWebView?
    private var deviceMeshWebView: WKWebView?
    private var deviceMeshDisposeWorkItem: DispatchWorkItem?
    private var worker: WorkerClient?
    private var messageHandler: BridgeMessageHandler?
    private var diagnosticsHandler: BridgeMessageHandler?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        HostLog.write("applicationDidFinishLaunching")
        iosMirror.onEvent = { [weak self] event, completion in
            guard let data = try? JSONSerialization.data(withJSONObject: event),
                  let json = String(data: data, encoding: .utf8) else { completion?(); return }
            guard let self else { completion?(); return }
            self.deliver(eventJSON: json, completion: completion)
        }
        wireWDA(wda)
        iosMirror.onLog = { HostLog.write($0) }
        iosMonitorRecorder.onLog = { HostLog.write($0) }
        installMenus()
        desktop.onClipboardChange = { [weak self] in
            self?.deliver(eventJSON: "{\"kind\":\"clipboard-updated\"}")
        }
        desktop.start()
        hotkeys.action = { [weak self] name in
            guard let self else { return }
            self.showMainWindow()
            let callback = name == "screenshot_hotkey" ? "openScreenshot" : name == "clipboard_hotkey" ? "openClipboard" : "focusSearch"
            self.webView?.evaluateJavaScript("window.\(callback)?.()", completionHandler: nil)
        }
        let worker = WorkerClient()
        self.worker = worker
        worker.setEventHandler { [weak self] eventJSON in
            DispatchQueue.main.async {
                self?.deliver(eventJSON: eventJSON)
                if eventJSON.contains("\"worker-reconnected\"") {
                    self?.updateDeviceObservation()
                    self?.restoreCanvasAndroidSubscriptions()
                }
            }
        }

        let configuration = WKWebViewConfiguration()
        let controller = WKUserContentController()
        let bridgeScript = WKUserScript(
            source: NativeBridge.script,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        controller.addUserScript(bridgeScript)
        let handler = BridgeMessageHandler { [weak self] message in
            self?.handleBridgeMessage(message, source: self?.webView)
        }
        controller.add(handler, name: "deskflow")
        self.messageHandler = handler
        let diagnosticsHandler = BridgeMessageHandler { message in
            Self.handleDiagnosticsMessage(message)
        }
        controller.add(diagnosticsHandler, name: "deskflowDiagnostics")
        self.diagnosticsHandler = diagnosticsHandler
        configuration.userContentController = controller
        configuration.websiteDataStore = .default()

        let webView = DeskFlowWebView(frame: .zero, configuration: configuration)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        self.webView = webView

        let contentView = NSView(frame: .zero)
        contentView.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            webView.topAnchor.constraint(equalTo: contentView.topAnchor),
            webView.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
        ])

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "DeskFlow"
        window.delegate = self
        window.contentView = contentView
        window.center()
        window.isReleasedWhenClosed = false
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        self.window = window

        worker.start { [weak self] result in
            DispatchQueue.main.async {
                switch result {
                case .success:
                    HostLog.write("worker connected")
                    self?.worker?.request(id: "initial-config", method: "get_config", args: []) { response in
                        DispatchQueue.main.async {
                            if let data = response.data(using: .utf8), let envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let config = envelope["result"] as? [String: Any] {
                                self?.applyConfiguration(config)
                            }
                            self?.loadFrontend()
                        }
                    }
                case let .failure(error):
                    HostLog.write("worker startup failed: \(error.localizedDescription)")
                    self?.loadErrorPage(title: "Worker 启动失败", message: error.localizedDescription)
                }
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindowMenu()
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !terminationPending else { return .terminateLater }
        guard !iosMonitorRecorder.path.isEmpty else { return .terminateNow }
        terminationPending = true
        // AVAssetWriter must write the MP4 index before the process exits.
        // Keep the run loop alive until native and WDA recordings finish alike.
        Task { @MainActor in
            do {
                let recording = try await iosMonitorRecorder.stop()
                HostLog.write("Quit saved iOS recording path=\(recording.path)")
            } catch {
                HostLog.write("Quit failed to finalize iOS recording: \(error.localizedDescription)")
            }
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        HostLog.write("applicationWillTerminate: stopping worker")
        wdaReminderTask?.cancel()
        deviceMeshDisposeWorkItem?.cancel()
        deviceMeshWebView?.stopLoading()
        screenshotProcess?.terminate()
        if let url = screenshotURL { try? FileManager.default.removeItem(at: url) }
        wda.stop()
        for controller in canvasWDA.values { controller.stop() }
        worker?.stop()
    }

    func windowWillClose(_ notification: Notification) {
        if let closed = notification.object as? NSWindow,
           let dialog = businessWindows.values.first(where: { $0.window === closed }) {
            for (serial, lease) in canvasDevices.removeValue(forKey: dialog.id) ?? [:] {
                releaseCanvasDevice(serial, lease: lease, owner: dialog.id)
            }
            businessWindows.removeValue(forKey: dialog.id)
            if dialog.type == "monitor-report", dialog.result["action"] as? String != "submitted",
               let session = dialog.context["session"] as? [String: Any], let logs = session["canvas_log_paths"] as? [String] {
                let images = (dialog.context["supplemental_images"] as? [[String: Any]] ?? []).compactMap { $0["path"] as? String }
                worker?.request(id: UUID().uuidString, method: "discard_canvas_draft", args: [logs + images]) { _ in }
            }
            rpcRoutes.remove(target: dialog.webView)
            dialog.webView.stopLoading()
            dialog.webView.configuration.userContentController.removeAllScriptMessageHandlers()
            broadcast(["kind": "webview-dialog-result", "dialog_id": dialog.id, "dialog_type": dialog.type, "result": dialog.result])
        }
        DispatchQueue.main.async { [weak self] in self?.publishVisibility() }
    }

    func windowDidMiniaturize(_ notification: Notification) {
        publishVisibility()
    }

    func windowDidDeminiaturize(_ notification: Notification) {
        publishVisibility()
    }

    func windowDidChangeOcclusionState(_ notification: Notification) { publishVisibility() }
    func applicationDidHide(_ notification: Notification) { publishVisibility() }
    func applicationDidUnhide(_ notification: Notification) { publishVisibility() }

    func windowDidEnterFullScreen(_ notification: Notification) {
        updateFullScreenMenu(isFullScreen: true)
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        updateFullScreenMenu(isFullScreen: false)
    }

    private func updateFullScreenMenu(isFullScreen: Bool) {
        if let menu = NSApp.windowsMenu {
            let index = menu.indexOfItem(withTarget: nil, andAction: #selector(NSWindow.toggleFullScreen(_:)))
            if index >= 0 { menu.item(at: index)?.title = isFullScreen ? "退出全屏" : "进入全屏" }
        }
        HostLog.write("main window fullscreen=\(isFullScreen)")
    }

    private func handleBridgeMessage(_ message: [String: Any], source: WKWebView?) {
        guard let source else { return }
        guard let kind = message["kind"] as? String else { return }
        if kind == "host-message" {
            if message["message"] as? String == "window:drag" {
                if let event = NSApp.currentEvent { source.window?.performDrag(with: event) }
                return
            }
            let payload = message["message"] as? [String: Any] ?? [:]
            // Business dialogs cannot activate device discovery, video or input channels.
            guard source === webView else { return }
            if payload["kind"] as? String == "app-view" {
                if wdaReminderTask == nil {
                    wdaReminderTask = Task { [weak self] in
                        while !Task.isCancelled {
                            self?.showWDASigningReminder()
                            do { try await Task.sleep(for: .seconds(60)) } catch { return }
                        }
                    }
                }
                phonePageVisible = ["device", "device-canvas"].contains(payload["view"] as? String ?? "")
                if phonePageVisible { phoneToolsActivated = true }
                updateDeviceObservation()
                if payload["view"] as? String == "devicemesh" {
                    showDeviceMesh(bounds: payload["bounds"] as? [String: Any])
                } else {
                    hideDeviceMesh()
                }
            } else if payload["kind"] as? String == "wda-preview-performance" {
                wda.recordPreviewTiming(payload)
            } else if payload["kind"] as? String == "device-screen-control" {
                if payload["backend"] as? String == "ios-wda" {
                    if iosMode == "wda" { wda.sendControl(payload) }
                } else if payload["backend"] as? String == "ios-native-window" {
                    if let error = iosMirror.sendControl(payload), iosMirror.shouldReportControlError(error) {
                        HostLog.write("iOS mirror control: \(error)")
                        let event: [String: Any] = ["kind": "device-screen-control-error", "error": error]
                        if let data = try? JSONSerialization.data(withJSONObject: event),
                           let json = String(data: data, encoding: .utf8) { deliver(eventJSON: json) }
                    }
                } else {
                    let id = "screen-control-\(UUID().uuidString)"
                    worker?.request(id: id, method: "send_android_screen_control", args: [payload]) { responseJSON in
                        HostLog.write("screen control response: \(responseJSON)")
                    }
                }
            } else {
                HostLog.write("webview host-message: \(Self.describe(message["message"]))")
            }
            return
        }
        guard kind == "rpc" else {
            HostLog.write("webview ignored message: \(Self.describe(message))")
            return
        }
        guard let localID = message["id"] as? String,
              let method = message["method"] as? String else {
            return
        }
        let id = rpcRoutes.register(target: source, localID: localID)
        HostLog.write("bridge rpc request id=\(id) method=\(method)")
        let args = message["args"] as? [Any] ?? []
        if handleHostRPC(id: id, method: method, args: args) { return }
        guard let worker else {
            deliverHostError(id: id, message: "Worker 尚未连接")
            return
        }
        // A submission may reach the server even when the reply is lost. Commit
        // its video pin before IPC; failure to persist must prevent forwarding.
        if method == "submit_ios_log_ai_analysis" {
            do {
                try iosRecordingProtection.beginSubmission(requestID: id,
                    serial: args.first as? String ?? "",
                    sessionPath: args.count > 1 ? args[1] as? String ?? "" : "",
                    videoPath: args.count > 9 ? args[9] as? String ?? "" : "")
            } catch {
                deliverHostError(id: id, message: "无法保存 iOS 录屏保护登记，提单未发送：\(error.localizedDescription)")
                return
            }
        }
        let expectedSubmissionID = method == "submit_ios_log_ai_analysis" ? nil : args.first as? String
        worker.request(id: id, method: method, args: args) { [weak self] responseJSON in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if method == "submit_ios_log_ai_analysis" || method == "get_android_monitor_analysis" || method == "confirm_android_monitor_analysis" {
                    do {
                        try self.iosRecordingProtection.observe(responseJSON: responseJSON,
                            requestID: method == "submit_ios_log_ai_analysis" ? id : nil,
                            expectedSubmissionID: expectedSubmissionID)
                    } catch { HostLog.write("iOS video protection retained: \(error.localizedDescription)") }
                }
                self.deliverWorkerResponse(responseJSON, method: method)
            }
        }
    }

    private func wireWDA(_ controller: WDAController) {
        controller.onEvent = iosMirror.onEvent
        controller.onLog = { HostLog.write($0) }
        controller.onFrame = { [weak self, weak controller] jpeg in
            guard let self, let controller, iosMode == "wda", controller.serial == iosMonitorRecorder.serial else { return }
            iosMonitorRecorder.appendJPEG(jpeg)
        }
    }

    private func canvasController(for serial: String) -> WDAController {
        if let controller = canvasWDA[serial] { return controller }
        let controller = WDAController(separateRunnerLog: true)
        wireWDA(controller)
        canvasWDA[serial] = controller
        return controller
    }

    private func selectPrimaryWDA(_ serial: String) {
        if primaryWDADevice == serial { primaryWDAAttached = true; return }
        releasePrimaryWDA(preservingRunner: false)
        primaryWDADevice = serial
        primaryWDAAttached = true
        wda = canvasController(for: serial)
    }

    private func releasePrimaryWDA(preservingRunner: Bool) {
        let serial = primaryWDADevice
        primaryWDAAttached = false
        if !preservingRunner { primaryWDADevice = "" }
        guard !serial.isEmpty, !canvasDevices.values.contains(where: { $0[serial]?.platform == "ios" }) else { return }
        wda.stop(preservingRunner: preservingRunner)
        if !preservingRunner { canvasWDA.removeValue(forKey: serial) }
    }

    private func releaseCanvasDevice(_ serial: String, lease: CanvasLease, owner: String) {
        if lease.platform == "ios" {
            if iosMonitorRecorder.serial != serial && !canvasDevices.values.contains(where: { $0[serial]?.platform == lease.platform }) {
                if serial != primaryWDADevice { canvasWDA.removeValue(forKey: serial)?.stop() }
                else if !primaryWDAAttached { canvasWDA[serial]?.stop(preservingRunner: true) }
            }
        } else {
            worker?.request(id: UUID().uuidString, method: "stop_android_screen_mirror", args: [serial, lease.workerOwner(owner)]) { _ in }
        }
    }

    private func restoreCanvasAndroidSubscriptions() {
        for (owner, devices) in canvasDevices {
            for (serial, lease) in devices where lease.platform == "android" {
                worker?.request(id: UUID().uuidString, method: "start_android_screen_mirror",
                    args: [serial, lease.workerOwner(owner)]) { [weak self] _ in
                    Task { @MainActor in
                        guard let self, self.canvasDevices[owner]?[serial] != lease else { return }
                        self.releaseCanvasDevice(serial, lease: lease, owner: owner)
                    }
                }
            }
        }
    }

    private func handleCanvasRPC(id: String, method: String, args: [Any]) {
        guard let source = rpcRoutes.target(for: id), let serial = args.first as? String,
              !serial.isEmpty, serial.count <= 128,
              let platform = args.dropFirst().first as? String, ["ios", "android"].contains(platform) else {
            deliverHostError(id: id, message: "设备标识无效"); return
        }
        let owner: String
        if source === webView { owner = "canvas-main" }
        else if let dialog = businessWindows.values.first(where: { $0.webView === source && $0.type == "device-canvas" }) { owner = dialog.id }
        else { deliverHostError(id: id, message: "当前窗口没有投屏订阅权限"); return }
        if method == "unsubscribe_canvas_device" {
            if let lease = canvasDevices[owner]?[serial], lease.platform == platform, lease.token == args.dropFirst(2).first as? String {
                canvasDevices[owner]?.removeValue(forKey: serial)
                releaseCanvasDevice(serial, lease: lease, owner: owner)
            }
            deliverHostResult(id: id, result: ["ok": true]); return
        }
        if method == "canvas_screen_control" {
            guard let lease = canvasDevices[owner]?[serial], lease.platform == platform,
                  lease.token == args.dropFirst(3).first as? String, var payload = args.dropFirst(2).first as? [String: Any] else {
                deliverHostError(id: id, message: "设备画布未连接"); return
            }
            payload["serial"] = serial
            if platform == "ios" {
                guard let controller = canvasWDA[serial], controller.state(for: serial)["input_ready"] as? Bool == true else {
                    deliverHostError(id: id, message: "WDA 控制尚未就绪，请检查 iPhone 解锁状态"); return
                }
                controller.sendControl(payload)
                deliverHostResult(id: id, result: ["ok": true])
            } else {
                worker?.request(id: id, method: "send_android_screen_control", args: [payload]) { [weak self] response in
                    Task { @MainActor in self?.deliver(responseJSON: response) }
                }
            }
            return
        }
        if method == "capture_canvas_device" {
            guard let lease = canvasDevices[owner]?[serial], lease.platform == platform,
                  lease.token == args.dropFirst(2).first as? String else {
                deliverHostError(id: id, message: "当前设备的画布订阅已失效")
                return
            }
            do {
                if platform == "ios" {
                    guard let controller = canvasWDA[serial] else { throw WDAError("iPhone 画布尚未连接") }
                    let frame = try controller.screenshotFrame(serial: serial)
                    deliverHostResult(id: id, result: ["ok": true, "serial": serial, "timestamp": frame.timestamp,
                        "data": "data:image/png;base64," + frame.png.base64EncodedString()])
                } else {
                    Task { @MainActor in
                        do {
                            let frame = try await requestWorkerResult(method: "capture_canvas_android", args: [serial])
                            guard canvasDevices[owner]?[serial] == lease else { throw WDAError("设备截图完成前画布订阅已更换") }
                            deliverHostResult(id: id, result: frame)
                        } catch { deliverHostError(id: id, message: error.localizedDescription) }
                    }
                }
            } catch { deliverHostError(id: id, message: error.localizedDescription) }
            return
        }
        if platform == "ios" && !serial.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }) {
            deliverHostError(id: id, message: "iPhone UDID 无效"); return
        }
        guard let token = args.dropFirst(2).first as? String, token.count <= 64, !token.isEmpty else {
            deliverHostError(id: id, message: "画布订阅标识无效"); return
        }
        let lease = CanvasLease(platform: platform, token: token)
        if let previous = canvasDevices[owner, default: [:]].updateValue(lease, forKey: serial), previous != lease {
            releaseCanvasDevice(serial, lease: previous, owner: owner)
        }
        if platform == "ios" {
            // The subscription joins the same controller when Phone Tools already owns this UDID.
            let result = canvasController(for: serial).start(serial: serial)
            deliverHostResult(id: id, result: result)
        } else {
            Task { @MainActor in
                do {
                    let result = try await requestWorkerResult(method: "start_android_screen_mirror", args: [serial, lease.workerOwner(owner)])
                    if canvasDevices[owner]?[serial] != lease { releaseCanvasDevice(serial, lease: lease, owner: owner) }
                    deliverHostResult(id: id, result: result)
                } catch { deliverHostError(id: id, message: error.localizedDescription) }
            }
        }
    }

    private func bindIosRecording(path: String, serial: String, result: [String: Any]) throws {
        try iosRecordingProtection.bindSession(path: path, serial: serial,
            sessionPath: result["session_path"] as? String ?? result["path"] as? String ?? "")
    }

    private func startIosRecording(serial: String) async throws -> String {
        if iosMode == "wda" {
            guard wda.serial == serial, let jpeg = wda.latestFrame,
                  wda.state(for: serial)["ready"] as? Bool == true else {
                throw IosMonitorHostError("独立视频尚未连接，无法开始录屏")
            }
            return try iosMonitorRecorder.startJPEG(serial: serial, initialFrame: jpeg)
        }
        return try await iosMonitorRecorder.start(serial: serial)
    }

    private func handleHostRPC(id: String, method: String, args: [Any]) -> Bool {
        if handleBusinessWindowRPC(id: id, method: method, args: args) { return true }
        switch method {
        case "subscribe_canvas_device", "unsubscribe_canvas_device", "canvas_screen_control", "capture_canvas_device":
            handleCanvasRPC(id: id, method: method, args: args)
        case "mark_ios_monitor_anchor":
            guard !iosMonitorOperationInProgress, args.first as? String == iosMonitorRecorder.serial else {
                deliverHostError(id: id, message: "设备不匹配或监听正在切换")
                return true
            }
            do {
                let second = args.count > 1 ? (args[1] as? NSNumber)?.doubleValue : nil
                let anchor = try iosMonitorRecorder.markAnchor(second: second)
                deliverHostResult(id: id, result: ["ok": true, "defect_second": anchor,
                    "capture_id": iosMonitorRecorder.captureID])
            } catch { deliverHostError(id: id, message: error.localizedDescription) }
            return true
        case "start_ios_monitor":
            guard !iosMonitorOperationInProgress else {
                deliverHostError(id: id, message: "iOS 监听正在启动或停止，请稍后重试")
                return true
            }
            iosMonitorOperationInProgress = true
            let serial = args.first as? String ?? ""
            Task { @MainActor in
                defer { iosMonitorOperationInProgress = false }
                do {
                    if let active = await activeIosMonitor(serial: serial) {
                        let path = try await startIosRecording(serial: serial)
                        try bindIosRecording(path: path, serial: serial, result: active)
                        var response = active
                        response["video_path"] = path
                        response["message"] = "iOS 日志监听和镜像录屏正在运行"
                        deliverHostResult(id: id, result: response)
                        return
                    }
                    let path = try await startIosRecording(serial: serial)
                    let result: [String: Any]
                    do { result = try await requestWorkerResult(method: method, args: args) }
                    catch {
                        if let active = await activeIosMonitor(serial: serial) {
                            try bindIosRecording(path: path, serial: serial, result: active)
                            var response = active
                            response["video_path"] = path
                            response["message"] = "iOS 日志监听和镜像录屏正在运行"
                            deliverHostResult(id: id, result: response)
                            return
                        }
                        _ = try? await iosMonitorRecorder.stop()
                        throw error
                    }
                    guard result["ok"] as? Bool == true else {
                        _ = try? await iosMonitorRecorder.stop()
                        deliverHostResult(id: id, result: result)
                        return
                    }
                    try bindIosRecording(path: path, serial: serial, result: result)
                    var response = result
                    response["video_path"] = path
                    response["message"] = "已开始 iOS 日志监听和镜像录屏"
                    deliverHostResult(id: id, result: response)
                } catch {
                    _ = try? await iosMonitorRecorder.stop()
                    deliverHostResult(id: id, result: ["ok": false, "message": "iOS 监听启动失败：\(error.localizedDescription)"])
                }
            }
        case "stop_ios_monitor":
            guard !iosMonitorOperationInProgress else {
                deliverHostError(id: id, message: "iOS 监听正在启动或停止，请稍后重试")
                return true
            }
            iosMonitorOperationInProgress = true
            let discard = args.first as? Bool == true
            Task { @MainActor in
                defer { iosMonitorOperationInProgress = false }
                let recording: IosRecordingResult?
                let recordingError: String?
                do {
                    recording = try await iosMonitorRecorder.stop(discard: discard)
                    recordingError = nil
                } catch {
                    recording = nil
                    recordingError = error.localizedDescription
                    HostLog.write("iOS monitor recording failed: \(error.localizedDescription)")
                }
                do {
                    var result = try await requestWorkerResult(method: method, args: [discard])
                    if discard, result["ok"] as? Bool == true {
                        var deleted = recording != nil
                        for path in recording?.paths ?? [] {
                            if try !iosRecordingProtection.discard(path: path) { deleted = false }
                        }
                        result["message"] = deleted ? "本次 iOS 监听数据已丢弃" : "日志已丢弃；录屏仍受保护，已保留"
                        if !deleted, let recording { result["video_path"] = recording.path }
                        if let recordingError { result["video_error"] = recordingError }
                    } else if let recording, result["ok"] as? Bool == true {
                        do {
                            result["video_path"] = recording.path
                            var previews: [[String: Any]] = []
                            for segment in recording.segments {
                                let media = try await requestWorkerResult(method: "register_ios_monitor_video", args: [segment.path])
                                guard media["ok"] as? Bool == true, let url = media["url"] as? String else {
                                    throw IosMonitorHostError(media["message"] as? String ?? "录屏预览注册失败")
                                }
                                previews.append(["url": url, "start_second": segment.startSecond,
                                                 "duration_seconds": segment.duration])
                            }
                            result["preview_segments"] = previews
                            result["segment_count"] = recording.segments.count
                            result["segment_seconds"] = iosMonitorRecorder.segmentSeconds
                            result["duration_seconds"] = recording.duration
                            result["recorded_frames"] = recording.frames
                            result["message"] = "iOS 监听及录屏已保存"
                        } catch { result["video_error"] = error.localizedDescription }
                    } else if let recordingError { result["video_error"] = recordingError }
                    deliverHostResult(id: id, result: result)
                } catch { deliverHostError(id: id, message: error.localizedDescription) }
            }
        case "start_ios_screen_mirror", "reconnect_ios_screen_mirror":
            let serial = args.first as? String ?? ""
            let mode = args.count > 1 && args[1] as? String == "wda" ? "wda" : "native"
            let requestedGeneration = args.count > 2 ? (args[2] as? Int ?? 0) : 0
            if requestedGeneration > 0 && requestedGeneration < iosMirrorGeneration {
                deliverHostResult(id: id, result: ["ok": false, "active": false, "serial": serial, "error": "镜像切换请求已过期"])
                return true
            }
            if requestedGeneration > 0 { iosMirrorGeneration = requestedGeneration }
            else { iosMirrorGeneration += 1 }
            let generation = iosMirrorGeneration
            let previous = mirrorOperation
            mirrorOperation = Task { @MainActor in
                await previous?.value
                guard generation == iosMirrorGeneration else {
                    deliverHostResult(id: id, result: ["ok": false, "active": false, "serial": serial, "error": "镜像切换请求已过期"])
                    return
                }
                if !iosMonitorRecorder.path.isEmpty && (mode != iosMode || serial != iosMonitorRecorder.serial) {
                    deliverHostError(id: id, message: "请先停止当前 iPhone 监听录屏，再切换投屏模式或设备")
                    return
                }
                iosMode = mode
                do {
                    let result: [String: Any]
                    if mode == "wda" {
                        await iosMirror.stop()
                        selectPrimaryWDA(serial)
                        result = wda.start(serial: serial, reconnect: method == "reconnect_ios_screen_mirror")
                    } else {
                        releasePrimaryWDA(preservingRunner: false)
                        result = try await (method == "reconnect_ios_screen_mirror"
                            ? iosMirror.reconnect(serial: serial) : iosMirror.start(serial: serial))
                    }
                    deliverHostResult(id: id, result: result)
                } catch {
                    deliverHostResult(id: id, result: ["ok": false, "active": false,
                        "ready": false, "serial": serial, "backend": mode == "wda" ? "ios-wda" : "ios-native-window",
                        "error": error.localizedDescription])
                }
            }
        case "renew_ios_wda_signing":
            let serial = args.first as? String ?? ""
            Task { @MainActor in
                do {
                    try await wda.renewSigning(serial: serial)
                    deliverHostResult(id: id, result: ["ok": true, "message": "WDA 签名已更新，正在恢复连接"])
                } catch { deliverHostError(id: id, message: error.localizedDescription) }
            }
        case "get_ios_screen_mirror_state":
            let serial = args.first as? String ?? ""
            deliverHostResult(id: id, result: iosMode == "wda" ? wda.state(for: serial) : iosMirror.state(for: serial))
        case "stop_ios_screen_mirror":
            let requestedGeneration = args.count > 2 ? (args[2] as? Int ?? 0) : 0
            let previous = mirrorOperation
            mirrorOperation = Task { @MainActor in
                await previous?.value
                let requestedMode = args.count > 1 ? args[1] as? String : nil
                let serial = args.first as? String ?? ""
                // A delayed teardown from the old view must not stop a replacement session or its recording.
                let generationMatches = requestedGeneration == 0 || requestedGeneration == iosMirrorGeneration
                if generationMatches && (requestedMode == nil || requestedMode == iosMode) && iosMonitorRecorder.path.isEmpty {
                    if iosMode == "wda" { if primaryWDADevice == serial { releasePrimaryWDA(preservingRunner: true) } }
                    else if iosMirror.state(for: serial)["active"] as? Bool == true { await iosMirror.stop() }
                }
                deliverHostResult(id: id, result: ["ok": true])
            }
        case "get_clipboard_history":
            deliverHostResult(id: id, result: desktop.history(query: args.first as? String ?? ""))
        case "copy_clipboard_item", "clear_clipboard_history":
            do {
                if method == "clear_clipboard_history" { try desktop.clear() }
                else { try desktop.copyItem(id: args.first as? String ?? "") }
                deliverHostResult(id: id, result: ["ok": true, "message": method == "clear_clipboard_history" ? "剪贴板历史已清空" : "已复制到剪贴板"])
            } catch { deliverHostError(id: id, message: error.localizedDescription) }
        case "copy_screenshot":
            do {
                try desktop.copyPNG(DesktopServices.imageData(args.first))
                worker?.request(id: id, method: "mark_screenshot_copied", args: args) { [weak self] response in
                    DispatchQueue.main.async { self?.deliver(responseJSON: response) }
                }
            } catch { deliverHostError(id: id, message: error.localizedDescription) }
        case "take_ios_mirror_screenshot":
            do {
                guard iosMode == "wda" else { throw WDAError("请先切换到独立控制模式") }
                let data = try wda.screenshotPNG(serial: args.first as? String ?? "")
                worker?.request(id: id, method: "import_screenshot", args: ["data:image/png;base64," + data.base64EncodedString(), "ios:" + (args.first as? String ?? "")]) { [weak self] response in
                    DispatchQueue.main.async { self?.deliver(responseJSON: response) }
                }
            } catch { deliverHostError(id: id, message: error.localizedDescription) }
        case "take_screenshot":
            takeScreenshot(id: id)
        case "choose_submission_images":
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = true
            panel.allowedContentTypes = [.png, .jpeg]
            panel.prompt = "添加图片"
            panel.message = "最多选择 5 张 PNG 或 JPEG 图片"
            panel.begin { [weak self] response in
                guard response == .OK else {
                    self?.deliverHostResult(id: id, result: ["ok": false, "cancelled": true]); return
                }
                self?.worker?.request(id: id, method: "import_submission_images", args: [panel.urls.prefix(5).map(\.path)]) { [weak self] response in
                    DispatchQueue.main.async { self?.deliver(responseJSON: response) }
                }
            }
        case "choose_screenshot_output_dir":
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.canCreateDirectories = true
            panel.allowsMultipleSelection = false
            panel.prompt = "选择截图目录"
            panel.begin { [weak self] response in
                guard response == .OK, let url = panel.url else {
                    self?.deliverHostResult(id: id, result: ["ok": false, "cancelled": true]); return
                }
                self?.worker?.request(id: id, method: "save_config", args: [["screenshot_output_dir": url.path]]) { [weak self] response in
                    DispatchQueue.main.async {
                        guard let data = response.data(using: .utf8), let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any], result["ok"] as? Bool == true else { self?.deliver(responseJSON: response); return }
                        self?.deliverHostResult(id: id, result: ["ok": true, "path": url.path])
                    }
                }
            }
        case "save_config":
            guard let patch = args.first as? [String: Any] else { deliverHostError(id: id, message: "配置格式无效"); return true }
            guard !configurationSaving else { deliverHostError(id: id, message: "配置正在保存，请稍后重试"); return true }
            let allowed: Set<String> = ["hotkey", "screenshot_hotkey", "clipboard_hotkey", "startup_enabled", "clipboard_history_limit", "clipboard_history_width", "screenshot_history_height", "window_opacity", "theme", "theme_accent", "scene_theme", "visual_mode", "default_start_tab", "screenshot_output_dir", "android_log_apps", "adb_path", "ai_prompt_templates", "ai_last_prompt_template_id", "analysis_endpoint_mode", "submission_recording_radius_seconds", "submission_echo", "font_app_title_size", "font_app_title_bold", "font_feature_title_size", "font_feature_title_bold", "font_feature_body_size", "font_feature_body_bold", "font_description_size", "font_description_bold"]
            guard patch.keys.allSatisfy({ allowed.contains($0) }) else { deliverHostError(id: id, message: "配置中包含尚未支持的 macOS 功能"); return true }
            let previous = currentConfig
            let previousHotkeys = previous.compactMapValues { $0 as? String }
            let changesStartup = patch["startup_enabled"] != nil
            let startupWasEnabled = SMAppService.mainApp.status == .enabled
            do {
                try hotkeys.update(patch)
                if let enabled = patch["startup_enabled"] as? Bool {
                    if enabled && SMAppService.mainApp.status != .enabled { try SMAppService.mainApp.register() }
                    else if !enabled && SMAppService.mainApp.status != .notRegistered { try SMAppService.mainApp.unregister() }
                }
                configurationSaving = true
                worker?.request(id: id, method: method, args: args) { [weak self] response in
                    DispatchQueue.main.async {
                        guard let self else { return }
                        self.configurationSaving = false
                        let envelope = response.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                        if envelope?["ok"] as? Bool != true {
                            try? self.hotkeys.update(previousHotkeys)
                            if changesStartup {
                                if startupWasEnabled { try? SMAppService.mainApp.register() }
                                else { try? SMAppService.mainApp.unregister() }
                            }
                        }
                        self.deliverWorkerResponse(response, method: method)
                    }
                }
            } catch {
                try? hotkeys.update(previous)
                deliverHostError(id: id, message: error.localizedDescription)
            }
        case "minimize_window":
            rpcRoutes.target(for: id)?.window?.miniaturize(nil)
            deliverHostResult(id: id, result: ["ok": true])
        case "toggle_fullscreen":
            rpcRoutes.target(for: id)?.window?.toggleFullScreen(nil)
            deliverHostResult(id: id, result: ["ok": true, "fullscreen": rpcRoutes.target(for: id)?.window?.styleMask.contains(.fullScreen) ?? false])
        case "close_window":
            let targetWindow = rpcRoutes.target(for: id)?.window
            deliverHostResult(id: id, result: ["ok": true])
            DispatchQueue.main.async { targetWindow?.close() }
        case "close_screenshot":
            if let process = screenshotProcess, process.isRunning { process.terminate() }
            deliverHostResult(id: id, result: ["ok": true])
        case "open_url":
            guard let value = args.first as? String,
                  let url = URL(string: value),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "https" || scheme == "http" else {
                deliverHostResult(id: id, result: ["ok": false, "message": "仅支持打开 HTTP/HTTPS 链接"])
                return true
            }
            let opened = NSWorkspace.shared.open(url)
            deliverHostResult(id: id, result: ["ok": opened, "message": opened ? "已打开链接" : "无法打开链接"])
        default:
            return false
        }
        return true
    }

    private func requestWorkerResult(method: String, args: [Any]) async throws -> [String: Any] {
        guard let worker else { throw IosMonitorHostError("Worker 未连接") }
        let response: String = await withCheckedContinuation { continuation in
            worker.request(id: UUID().uuidString, method: method, args: args) { json in
                continuation.resume(returning: json)
            }
        }
        guard let data = response.data(using: .utf8),
              let envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw IosMonitorHostError("Worker 返回了无效响应")
        }
        guard envelope["ok"] as? Bool == true, let result = envelope["result"] as? [String: Any] else {
            throw IosMonitorHostError(envelope["error"] as? String ?? "Worker 请求失败")
        }
        return result
    }

    private func activeIosMonitor(serial: String) async -> [String: Any]? {
        guard let state = try? await requestWorkerResult(method: "get_device_tool_state", args: []),
              var monitor = state["monitor"] as? [String: Any],
              monitor["active"] as? Bool == true,
              monitor["platform"] as? String == "ios",
              monitor["device"] as? String == serial else { return nil }
        monitor["ok"] = true
        return monitor
    }

    private func deliverHostResult(id: String, result: Any) {
        let response: [String: Any] = ["kind": "rpc-result", "id": id, "ok": true, "result": result]
        guard let data = try? JSONSerialization.data(withJSONObject: response, options: jsonOptions),
              let json = String(data: data, encoding: .utf8) else { return }
        deliver(responseJSON: json)
    }

    private func showWDASigningReminder() {
        guard NSApp.isActive, window?.isVisible == true, window?.isMiniaturized == false, let webView else { return }
        let expiring = WDASigning.upcomingExpirations(in: WDAController.directory, now: Date())
        let pending = expiring.filter { announcedWDAExpiry[$0.key] != $0.value }
        guard !pending.isEmpty else { return }
        announcedWDAExpiry.merge(pending) { _, updated in updated }
        sendEvent(["kind": "wda-signing-expiring", "device_count": pending.count], to: webView)
    }

    private func deliver(responseJSON json: String) {
        guard let data = json.data(using: .utf8),
              var envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = envelope["id"] as? String, let (target, localID) = rpcRoutes.take(id) else { return }
        envelope["id"] = localID
        guard let encoded = try? JSONSerialization.data(withJSONObject: envelope),
              let text = String(data: encoded, encoding: .utf8) else { return }
        target.evaluateJavaScript("window.__deskflowNativeDeliver(\(text));", completionHandler: nil)
    }

    private func deliver(eventJSON json: String, completion: (() -> Void)? = nil) {
        if let data = json.data(using: .utf8),
           let event = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let kind = event["kind"] as? String {
            if ["device-log-records-changed", "submission-task-changed", "submission-history-cleanup"].contains(kind) {
                for dialog in businessWindows.values { sendEvent(event, to: dialog.webView) }
            } else if kind.hasPrefix("device-screen-"), let serial = event["serial"] as? String {
                for dialog in businessWindows.values where dialog.type == "device-canvas" && canvasDevices[dialog.id]?[serial] != nil {
                    sendEvent(event, to: dialog.webView)
                }
            }
        }
        let escaped = json
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "\\r")
        guard let webView else { completion?(); return }
        webView.evaluateJavaScript("window.__deskflowNativeEvent(JSON.parse('\(escaped)'));", completionHandler: { _, error in
            if let error, json.contains("device-screen-image") {
                HostLog.write("iOS mirror WebView frame delivery failed: \(error.localizedDescription)")
            }
            completion?()
        })
    }

    private func deliverHostError(id: String, message: String) {
        let envelope: [String: Any] = ["kind": "rpc-result", "id": id, "ok": false, "error_code": "MACOS_OPERATION_FAILED", "error": message]
        if let data = try? JSONSerialization.data(withJSONObject: envelope), let json = String(data: data, encoding: .utf8) { deliver(responseJSON: json) }
    }

    private func deliverWorkerResponse(_ json: String, method: String) {
        if method == "get_device_tool_state", !iosMonitorRecorder.path.isEmpty,
           let data = json.data(using: .utf8),
           var envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           var result = envelope["result"] as? [String: Any],
           var monitor = result["monitor"] as? [String: Any], monitor["platform"] as? String == "ios" {
            monitor["segment_seconds"] = iosMonitorRecorder.segmentSeconds
            monitor["segment_count"] = iosMonitorRecorder.segments.count + 1
            monitor["retention_seconds"] = iosMonitorRecorder.retentionSeconds
            if let error = iosMonitorRecorder.rollingError {
                monitor["capture_healthy"] = false
                monitor["video_error"] = error
            }
            result["monitor"] = monitor; envelope["result"] = result
            if let updated = try? JSONSerialization.data(withJSONObject: envelope), let text = String(data: updated, encoding: .utf8) {
                deliver(responseJSON: text); return
            }
        }
        guard ["get_config", "save_config"].contains(method), let data = json.data(using: .utf8),
              var envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              var config = envelope["result"] as? [String: Any], envelope["ok"] as? Bool == true else {
            deliver(responseJSON: json); return
        }
        config["startup_enabled"] = SMAppService.mainApp.status == .enabled
        config["startup_requires_approval"] = SMAppService.mainApp.status == .requiresApproval
        applyConfiguration(config)
        if method == "save_config" { broadcast(["kind": "config-updated", "config": config]) }
        envelope["result"] = config
        if let updated = try? JSONSerialization.data(withJSONObject: envelope), let text = String(data: updated, encoding: .utf8) { deliver(responseJSON: text) }
    }

    private func applyConfiguration(_ config: [String: Any]) {
        currentConfig = config
        let theme = NativeWindowTheme.read(directory: FrontendLocator.findDirectory(), config: config)
        if let window, let webView { theme.apply(to: window, webView: webView, config: config) }
        for dialog in businessWindows.values { theme.apply(to: dialog.window, webView: dialog.webView, config: config) }
        desktop.historyLimit = min(500, max(10, config["clipboard_history_limit"] as? Int ?? 100))
        do { try hotkeys.update(config) } catch { HostLog.write("hotkey registration: \(error.localizedDescription)") }
    }

    private func sendEvent(_ event: [String: Any], to target: WKWebView) {
        guard let data = try? JSONSerialization.data(withJSONObject: event), let text = String(data: data, encoding: .utf8) else { return }
        target.evaluateJavaScript("window.__deskflowNativeEvent?.(\(text));", completionHandler: nil)
    }

    private func broadcast(_ event: [String: Any]) {
        if let webView { sendEvent(event, to: webView) }
        for dialog in businessWindows.values { sendEvent(event, to: dialog.webView) }
    }

    private func isVisible(_ target: NSWindow?) -> Bool {
        guard let target else { return false }
        return !NSApp.isHidden && target.isVisible && !target.isMiniaturized && target.occlusionState.contains(.visible)
    }

    private func publishVisibility() {
        visibilityRevision += 1
        if let webView { sendEvent(["kind": "host-visibility-changed", "visible": isVisible(window), "revision": visibilityRevision], to: webView) }
        for dialog in businessWindows.values {
            sendEvent(["kind": "host-visibility-changed", "visible": isVisible(dialog.window), "revision": visibilityRevision], to: dialog.webView)
        }
        updateDeviceObservation()
    }

    private func updateDeviceObservation() {
        let canvasVisible = businessWindows.values.contains { $0.type == "device-canvas" && isVisible($0.window) }
        worker?.request(id: UUID().uuidString, method: "set_device_observation", args: [
            phoneToolsActivated, canvasVisible || phonePageVisible && isVisible(window)
        ]) { _ in }
    }

    private func handleBusinessWindowRPC(id: String, method: String, args: [Any]) -> Bool {
        switch method {
        case "get_window_visibility":
            deliverHostResult(id: id, result: ["ok": true, "visible": isVisible(rpcRoutes.target(for: id)?.window), "revision": visibilityRevision])
        case "publish_workflow_event":
            guard let payload = args.first as? [String: Any], let event = BusinessWindowPolicy.workflowEvent(payload) else {
                deliverHostError(id: id, message: "不支持的窗口事件"); return true
            }
            broadcast(event)
            deliverHostResult(id: id, result: ["ok": true])
        case "open_webview_dialog":
            let type = args.first as? String ?? ""
            let context = args.count > 1 ? args[1] as? [String: Any] ?? [:] : [:]
            guard let title = BusinessWindowPolicy.titles[type], let directory = FrontendLocator.findDirectory() else {
                deliverHostError(id: id, message: "不支持的业务窗口或前端资源缺失"); return true
            }
            if let existing = businessWindows.values.first(where: { $0.type == type }) {
                if type == "monitor-report", !BusinessWindowPolicy.canReuse(type: type, previous: existing.context, next: context) {
                    existing.window.makeKeyAndOrderFront(nil)
                    deliverHostError(id: id, message: "请先完成或关闭正在编辑的提单")
                    return true
                }
                if BusinessWindowPolicy.canReuse(type: type, previous: existing.context, next: context) {
                    existing.window.deminiaturize(nil)
                    existing.window.makeKeyAndOrderFront(nil)
                    deliverHostResult(id: id, result: ["ok": true, "dialog_id": existing.id]); return true
                }
                existing.window.close()
            }
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .default()
            let target = DeskFlowWebView(frame: .zero, configuration: configuration)
            let dialogWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1080, height: 740),
                styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
            let dialog = BusinessWindow(type: type, context: context, window: dialogWindow, webView: target)
            target.configuration.userContentController.addUserScript(WKUserScript(source: NativeBridge.script,
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
            let params = "dialog=\(type)&dialogId=\(dialog.id)"
            target.configuration.userContentController.addUserScript(WKUserScript(source: "window.__deskflowDialogParams = '\(params)';",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
            target.configuration.userContentController.add(BridgeMessageHandler { [weak self, weak target] message in
                self?.handleBridgeMessage(message, source: target)
            }, name: "deskflow")
            target.configuration.userContentController.add(BridgeMessageHandler { message in Self.handleDiagnosticsMessage(message) }, name: "deskflowDiagnostics")
            let container = NSView(frame: dialogWindow.contentLayoutRect)
            target.frame = container.bounds
            target.autoresizingMask = [.width, .height]
            container.addSubview(target)
            target.navigationDelegate = self
            dialogWindow.contentView = container
            dialogWindow.title = title
            dialogWindow.minSize = NSSize(width: 720, height: 480)
            dialogWindow.isReleasedWhenClosed = false
            dialogWindow.delegate = self
            businessWindows[dialog.id] = dialog
            NativeWindowTheme.read(directory: directory, config: currentConfig).apply(to: dialogWindow, webView: target, config: currentConfig)
            do {
                let html = try String(contentsOf: directory.appendingPathComponent("index.html"), encoding: .utf8)
                    .replacingOccurrences(of: " crossorigin", with: "")
                    .replacingOccurrences(of: "type=\"module\"", with: "defer")
                target.loadHTMLString(html, baseURL: directory)
                dialogWindow.center()
                dialogWindow.makeKeyAndOrderFront(nil)
                if type == "device-canvas" {
                    phoneToolsActivated = true
                    updateDeviceObservation()
                }
                deliverHostResult(id: id, result: ["ok": true, "dialog_id": dialog.id])
            } catch {
                dialogWindow.close()
                deliverHostError(id: id, message: error.localizedDescription)
            }
        case "get_webview_dialog_context", "minimize_webview_dialog", "close_webview_dialog", "hide_webview_dialog", "begin_webview_dialog_drag":
            guard let key = args.first as? String, let dialog = businessWindows[key] else {
                deliverHostError(id: id, message: "业务窗口已关闭"); return true
            }
            if method == "get_webview_dialog_context" {
                deliverHostResult(id: id, result: dialog.context.merging(["ok": true]) { _, new in new })
            } else if method == "begin_webview_dialog_drag" {
                if let event = NSApp.currentEvent, event.type == .leftMouseDown { dialog.window.performDrag(with: event) }
                deliverHostResult(id: id, result: ["ok": true])
            } else if method == "hide_webview_dialog" {
                dialog.window.orderOut(nil)
                if args.count > 1, let progress = args[1] as? [String: Any] {
                    broadcast(["kind": "webview-dialog-progress", "dialog_id": dialog.id, "dialog_type": dialog.type, "result": progress])
                }
                deliverHostResult(id: id, result: ["ok": true])
            } else if method == "minimize_webview_dialog" {
                dialog.window.miniaturize(nil)
                deliverHostResult(id: id, result: ["ok": true])
            } else {
                if args.count > 1, let result = args[1] as? [String: Any] { dialog.result = result }
                deliverHostResult(id: id, result: ["ok": true])
                dialog.window.close()
            }
        default: return false
        }
        return true
    }

    private func showDeviceMesh(bounds: [String: Any]?) {
        guard let container = window?.contentView else { return }
        deviceMeshDisposeWorkItem?.cancel()
        deviceMeshDisposeWorkItem = nil
        if deviceMeshWebView == nil {
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .default()
            let view = WKWebView(frame: .zero, configuration: configuration)
            view.navigationDelegate = self
            container.addSubview(view)
            deviceMeshWebView = view
            view.load(URLRequest(url: Self.deviceMeshURL))
        }
        guard let view = deviceMeshWebView else { return }
        let containerBounds = container.bounds
        func coordinate(_ key: String, fallback: CGFloat) -> CGFloat {
            guard let number = bounds?[key] as? NSNumber, number.doubleValue.isFinite else { return fallback }
            return CGFloat(number.doubleValue)
        }
        let x = min(max(0, coordinate("x", fallback: 0)), max(0, containerBounds.width - 1))
        let y = min(max(0, coordinate("y", fallback: 0)), max(0, containerBounds.height - 1))
        let width = max(1, min(coordinate("width", fallback: containerBounds.width), containerBounds.width - x))
        let height = max(1, min(coordinate("height", fallback: containerBounds.height), containerBounds.height - y))
        view.frame = NSRect(x: x, y: containerBounds.height - y - height, width: width, height: height)
        view.pageZoom = min(1, max(0.8, width / 1280))
        view.isHidden = false
    }

    private func hideDeviceMesh() {
        guard let view = deviceMeshWebView, !view.isHidden else { return }
        view.isHidden = true
        window?.makeFirstResponder(webView)
        let dispose = DispatchWorkItem { [weak self, weak view] in
            guard let self, let view, view.isHidden else { return }
            view.stopLoading()
            view.navigationDelegate = nil
            view.removeFromSuperview()
            self.deviceMeshWebView = nil
            self.deviceMeshDisposeWorkItem = nil
            HostLog.write("DeviceMesh WKWebView disposed after inactivity")
        }
        deviceMeshDisposeWorkItem = dispose
        DispatchQueue.main.asyncAfter(deadline: .now() + 30, execute: dispose)
    }

    private func showDeviceMeshError(_ error: Error, in view: WKWebView) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        let message = Self.escapeHTML(error.localizedDescription)
        HostLog.write("DeviceMesh navigation failed: \(error.localizedDescription)")
        view.loadHTMLString("""
        <!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
        body{font:14px -apple-system,sans-serif;background:#171b24;color:#f2f4f7;padding:32px}
        p{color:#b9c0cc;line-height:1.6}a{color:#8fb9ff}
        </style><h2>DeviceMesh 暂时无法连接</h2><p>\(message)</p>
        <a href="\(Self.deviceMeshURL.absoluteString)">重新连接</a>
        """, baseURL: nil)
    }

    private func showMainWindow() {
        if window?.isMiniaturized == true { window?.deminiaturize(nil) }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func captureMenu() {
        showMainWindow()
        webView?.evaluateJavaScript("window.openScreenshot?.()", completionHandler: nil)
    }

    @objc private func clipboardMenu() {
        showMainWindow()
        webView?.evaluateJavaScript("window.openClipboard?.()", completionHandler: nil)
    }

    @objc private func showWindowMenu() {
        showMainWindow()
        webView?.evaluateJavaScript("window.restoreMain?.()", completionHandler: nil)
    }
    private func installMenus() {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 DeskFlow", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏 DeskFlow", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "退出 DeskFlow", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        menu.addItem(appItem)
        let edit = NSMenuItem(title: "编辑", action: nil, keyEquivalent: "")
        let editMenu = NSMenu(title: "编辑")
        for (title, selector, key) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            editMenu.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let redo = editMenu.addItem(withTitle: "重做", action: NSSelectorFromString("redo:"), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.submenu = editMenu
        menu.addItem(edit)
        let windows = NSMenuItem(title: "窗口", action: nil, keyEquivalent: "")
        let toolsMenu = NSMenu(title: "工具")
        let capture = toolsMenu.addItem(withTitle: "区域截图…", action: #selector(captureMenu), keyEquivalent: "")
        capture.target = self
        let clipboard = toolsMenu.addItem(withTitle: "剪贴板历史", action: #selector(clipboardMenu), keyEquivalent: "")
        clipboard.target = self
        let toolsItem = menu.addItem(withTitle: "工具", action: nil, keyEquivalent: "")
        toolsItem.submenu = toolsMenu

        let windowsMenu = NSMenu(title: "窗口")
        let show = windowsMenu.addItem(withTitle: "显示 DeskFlow", action: #selector(showWindowMenu), keyEquivalent: "0")
        show.target = self
        // Use AppKit's responder chain so menus, shortcuts and traffic lights
        // act on the native window, including while WKWebView has keyboard focus.
        windowsMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowsMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        let fullscreen = windowsMenu.addItem(withTitle: "进入全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullscreen.keyEquivalentModifierMask = [.control, .command]
        windowsMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windows.submenu = windowsMenu
        menu.addItem(windows)
        NSApp.mainMenu = menu
        NSApp.windowsMenu = windowsMenu
    }

    private func takeScreenshot(id: String) {
        guard screenshotProcess == nil else { deliverHostError(id: id, message: "截图正在进行，请先完成或按 Esc 取消"); return }
        guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else {
            deliverHostError(id: id, message: "请在系统设置 → 隐私与安全性 → 屏幕与系统音频录制中允许 DeskFlow，必要时重新启动应用"); return
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("deskflow-capture-\(UUID().uuidString).png")
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        // Native region/window selection supports every connected display, Retina, and Escape.
        process.arguments = ["-i", "-x", "-t", "png", url.path]
        process.terminationHandler = { [weak self] process in
            let status = process.terminationStatus
            DispatchQueue.main.async { self?.finishScreenshot(id: id, url: url, status: status) }
        }
        screenshotProcess = process
        screenshotURL = url
        screenshotRequestID = id
        window?.orderOut(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
            do { try process.run() }
            catch {
                self?.screenshotProcess = nil
                self?.screenshotRequestID = nil
                self?.showMainWindow()
                self?.deliverHostError(id: id, message: error.localizedDescription)
            }
        }
    }

    private func finishScreenshot(id: String, url: URL, status: Int32) {
        screenshotProcess = nil
        screenshotURL = nil
        screenshotRequestID = nil
        showMainWindow()
        defer { try? FileManager.default.removeItem(at: url) }
        if !FileManager.default.fileExists(atPath: url.path), [0, 1, 15].contains(status) {
            deliverHostResult(id: id, result: ["ok": false, "cancelled": true]); return
        }
        guard status == 0 else { deliverHostError(id: id, message: "系统截图失败，请检查屏幕录制权限（\(status)）"); return }
        guard let data = try? Data(contentsOf: url) else { deliverHostResult(id: id, result: ["ok": false, "cancelled": true]); return }
        worker?.request(id: id, method: "import_screenshot", args: ["data:image/png;base64," + data.base64EncodedString()]) { [weak self] response in
            DispatchQueue.main.async { self?.deliver(responseJSON: response) }
        }
    }

    private func loadFrontend() {
        guard let directory = FrontendLocator.findDirectory() else {
            HostLog.write("frontend directory not found")
            loadErrorPage(title: "前端资源未找到", message: "请设置 DESKFLOW_FRONTEND_DIR，或从 DeskFlow 仓库根目录启动 macOS 宿主。")
            return
        }
        HostLog.write("loading frontend: \(directory.path)")
        let index = directory.appendingPathComponent("index.html")
        do {
            // The macOS Vite build emits IIFE scripts, including resolved asset URLs.
            // File-origin ES modules are blocked by WKWebView's cross-origin policy.
            let html = try String(contentsOf: index, encoding: .utf8)
                .replacingOccurrences(of: " crossorigin", with: "")
                .replacingOccurrences(of: "type=\"module\"", with: "defer")
            webView?.loadHTMLString(html, baseURL: directory)
        } catch {
            loadErrorPage(title: "前端资源读取失败", message: error.localizedDescription)
        }
    }

    private static func handleDiagnosticsMessage(_ message: [String: Any]) {
        let kind = message["kind"] as? String ?? "unknown"
        let level = message["level"] as? String ?? "info"
        HostLog.write("webview \(kind) [\(level)]: \(describe(message["message"]))")
    }

    private static func describe(_ value: Any?) -> String {
        guard let value else { return "null" }
        if JSONSerialization.isValidJSONObject(value),
           let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
           let text = String(data: data, encoding: .utf8) {
            return text
        }
        return String(describing: value)
    }

    private func loadErrorPage(title: String, message: String) {
        HostLog.write("loading error page: \(title): \(message)")
        let html = """
        <!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DeskFlow</title>
        <style>body{font:16px -apple-system,BlinkMacSystemFont,sans-serif;background:#171717;color:#eee;padding:48px}h1{font-size:24px}p{color:#bbb;line-height:1.6}</style>
        <h1>\(Self.escapeHTML(title))</h1><p>\(Self.escapeHTML(message))</p>
        """
        webView?.loadHTMLString(html, baseURL: nil)
    }

    private static func escapeHTML(_ value: String) -> String {
        value.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }
}

@main
struct DeskFlowMain {
    @MainActor
    static func main() {
        let application = NSApplication.shared
        let delegate = DeskFlowApplication()
        application.delegate = delegate
        application.setActivationPolicy(.regular)
        application.run()
    }
}

private enum HostLog {
    private static let lock = NSLock()
    private static let maximumLogBytes = 8 * 1024 * 1024
    static let path: String = {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        return (home as NSString).appendingPathComponent("Library/Application Support/DeskFlow/host.log")
    }()

    static func write(_ message: String) {
        lock.lock()
        defer { lock.unlock() }
        do {
            let manager = FileManager.default
            let directory = (path as NSString).deletingLastPathComponent
            try manager.createDirectory(atPath: directory, withIntermediateDirectories: true)
            let line = "\(ISO8601DateFormatter().string(from: Date())) \(message)\n"
            if manager.fileExists(atPath: path) {
                let attributes = try manager.attributesOfItem(atPath: path)
                if let size = attributes[.size] as? NSNumber, size.intValue >= maximumLogBytes {
                    let previous = path + ".1"
                    if manager.fileExists(atPath: previous) { try manager.removeItem(atPath: previous) }
                    try manager.moveItem(atPath: path, toPath: previous)
                }
            }
            if manager.fileExists(atPath: path) {
                let handle = try FileHandle(forWritingTo: URL(fileURLWithPath: path))
                try handle.seekToEnd()
                try handle.write(contentsOf: Data(line.utf8))
                try handle.close()
            } else {
                try Data(line.utf8).write(to: URL(fileURLWithPath: path), options: .atomic)
            }
        } catch { }
    }
}

extension DeskFlowApplication: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === deviceMeshWebView {
            HostLog.write("DeviceMesh navigation completed: \(webView.url?.absoluteString ?? "<nil>")")
            return
        }
        HostLog.write("webview didFinish: \(webView.url?.absoluteString ?? "<nil>")")
        let diagnostics = """
        (function(){return JSON.stringify({readyState:document.readyState,root:!!document.getElementById('root'),rootHTML:(document.getElementById('root')||{}).innerHTML||'',native:!!window.deskflowNative,api:!!(window.deskflowNative&&window.deskflowNative.api),body:document.body?document.body.innerHTML:''});})()
        """
        webView.evaluateJavaScript(diagnostics) { result, error in
            if let error {
                HostLog.write("webview diagnostics failed: \(error.localizedDescription)")
            } else if let result {
                HostLog.write("webview diagnostics: \(result)")
            }
        }
        webView.evaluateJavaScript("window.dispatchEvent(new Event('deskflowready'));", completionHandler: nil)
        publishVisibility()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if webView === deviceMeshWebView {
            showDeviceMeshError(error, in: webView)
            return
        }
        HostLog.write("webview didFail: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === deviceMeshWebView {
            showDeviceMeshError(error, in: webView)
            return
        }
        HostLog.write("webview didFailProvisionalNavigation: \(error.localizedDescription)")
    }
}

private enum NativeBridge {
    static let script = """
    (function(){
      if(window.deskflowNative&&window.deskflowNative.api)return;
      var pending={},sequence=0;
      function invoke(method,args){
        return new Promise(function(resolve,reject){
          var id=String(++sequence);
          pending[id]={resolve:resolve,reject:reject};
          window.webkit.messageHandlers.deskflow.postMessage({kind:'rpc',id:id,method:method,args:args});
        });
      }
      var api={};
      ["get_storage_overview", "cleanup_storage", "mark_ios_monitor_anchor", "get_pc_app_status", "get_pc_app_details", "get_pc_log_files", "preview_pc_log_excerpt", "submit_pc_log_analysis", "get_pc_log_analysis", "get_pc_zentao_products", "get_pc_zentao_users", "confirm_pc_log_analysis", "reanalyze_pc_log_analysis", "get_release_latest", "get_release_history", "get_release_detail", "get_release_download_state", "get_release_token_settings", "save_release_token", "download_release", "install_release", "open_release_download_dir", "phone_screenshot_pending", "phone_screenshot_history", "phone_screenshot_edit", "phone_screenshot_select", "phone_screenshot_stage", "get_zentao_config", "save_zentao_config", "validate_zentao_config", "check_zentao_session", "reconnect_zentao_session", "discard_android_monitor", "confirm_android_monitor_bug", "keep_android_monitor", "prepare_android_log_record_analysis", "submit_android_monitor_ai_analysis", "submit_android_log_record_ai_analysis", "submit_ios_log_ai_analysis", "submit_screenshot_ai_analysis", "get_android_monitor_analysis", "confirm_android_monitor_analysis", "stage_submission_image", "get_submission_image_data", "choose_submission_images", "choose_screenshot_output_dir", "clear_clipboard_history", "close_screenshot", "close_window", "copy_clipboard_item", "copy_screenshot", "delete_android_log_records", "delete_ios_log_records", "delete_screenshot_history", "get_android_devices", "get_android_log_apps", "get_android_log_records", "get_android_screen_mirror_state", "get_ios_screen_mirror_state", "get_clipboard_history", "get_config", "get_connected_devices", "get_device_tool_state", "get_environment_status", "get_external_scrcpy_state", "get_ios_devices", "get_ios_log_records", "get_screenshot_history", "get_screenshot_history_item", "get_update_state", "minimize_window", "open_device_output_dir", "open_url", "save_config", "save_screenshot", "send_android_screen_control", "start_android_recording", "start_android_log", "start_android_monitor", "start_android_screen_mirror", "start_external_scrcpy", "start_ios_log", "start_ios_monitor", "start_ios_screen_mirror", "stop_android_recording", "stop_android_log", "stop_android_monitor", "stop_android_screen_mirror", "stop_external_scrcpy", "stop_ios_log", "stop_ios_monitor", "stop_ios_screen_mirror", "take_screenshot", "toggle_android_screen_power", "toggle_fullscreen"].forEach(function(method){
        api[method]=function(){return invoke(method,Array.prototype.slice.call(arguments));};
      });
      ["open_webview_dialog","get_webview_dialog_context","minimize_webview_dialog","close_webview_dialog","hide_webview_dialog","begin_webview_dialog_drag","publish_workflow_event","get_window_visibility"].forEach(function(method){
        api[method]=function(){return invoke(method,Array.prototype.slice.call(arguments));};
      });
      api.import_screenshot=function(){return invoke("import_screenshot",Array.prototype.slice.call(arguments));};
      api.take_ios_mirror_screenshot=function(){return invoke("take_ios_mirror_screenshot",Array.prototype.slice.call(arguments));};
      api.reconnect_ios_screen_mirror=function(){return invoke("reconnect_ios_screen_mirror",Array.prototype.slice.call(arguments));};
      api.renew_ios_wda_signing=function(serial){return invoke("renew_ios_wda_signing",[serial]);};
      ["subscribe_canvas_device","unsubscribe_canvas_device","canvas_screen_control","capture_canvas_device","stage_canvas_logs","discard_canvas_draft"].forEach(function(method){
        api[method]=function(){return invoke(method,Array.prototype.slice.call(arguments));};
      });
      window.deskflowNative={api:api,platform:"macos"};
      window.chrome=window.chrome||{};
      window.chrome.webview=window.chrome.webview||{
        postMessage:function(message){
          window.webkit.messageHandlers.deskflow.postMessage({kind:'host-message',message:message});
        },
        addEventListener:function(type,listener){if(type==='message'&&typeof listener==='function')messageListeners.push(listener)},
        removeEventListener:function(type,listener){if(type!=='message')return;var index=messageListeners.indexOf(listener);if(index>=0)messageListeners.splice(index,1)}
      };
      (function(){
        function stringify(value){
          try{return typeof value==='string'?value:JSON.stringify(value)}catch(_){return String(value)}
        }
        function report(level,args){
          try{window.webkit.messageHandlers.deskflowDiagnostics.postMessage({kind:'console',level:level,message:Array.prototype.map.call(args,stringify).join(' ')})}catch(_){}
        }
        ['error','warn'].forEach(function(level){
          var original=console[level];
          console[level]=function(){report(level,arguments);if(original)original.apply(console,arguments)};
        });
        window.addEventListener('error',function(event){report('error',['window.error',event.message,event.filename+':'+event.lineno+':'+event.colno])});
        window.addEventListener('unhandledrejection',function(event){report('error',['unhandledrejection',event.reason])});
      })();
      window.__deskflowNativeDeliver=function(message){
        message=message||{};
        if(message.kind!=='rpc-result')return;
        var task=pending[String(message.id)];
        if(!task)return;
        delete pending[String(message.id)];
        if(message.ok)task.resolve(message.result);
        else task.reject(new Error((message.error_code?message.error_code+': ':'')+(message.error||'Native API error')));
      };
      var messageListeners=[];
      window.__deskflowNativeEvent=function(message){
        var event={data:message};
        messageListeners.slice().forEach(function(listener){try{listener.call(window,event)}catch(error){console.error('message listener',error)}});
      };
      if(document.documentElement)document.documentElement.classList.add('native-host');
      setTimeout(function(){window.dispatchEvent(new Event('deskflowready'));},0);
    })();
    """
}

private final class BridgeMessageHandler: NSObject, WKScriptMessageHandler {
    private let callback: ([String: Any]) -> Void

    init(callback: @escaping ([String: Any]) -> Void) {
        self.callback = callback
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        callback(body)
    }
}

private enum FrontendLocator {
    static func findDirectory() -> URL? {
        let fileManager = FileManager.default
        var candidates: [URL] = []
        if let configured = ProcessInfo.processInfo.environment["DESKFLOW_FRONTEND_DIR"] {
            candidates.append(URL(fileURLWithPath: configured, isDirectory: true))
        }
        let current = URL(fileURLWithPath: fileManager.currentDirectoryPath, isDirectory: true)
        if let resource = Bundle.main.resourceURL {
            candidates.append(resource.appendingPathComponent("frontend/dist"))
            candidates.append(resource)
        }
        candidates.append(current.appendingPathComponent("frontend/dist-macos"))
        candidates.append(current.deletingLastPathComponent().appendingPathComponent("frontend/dist-macos"))
        return candidates.first { fileManager.fileExists(atPath: $0.appendingPathComponent("index.html").path) }
    }
}

final class WorkerClient: @unchecked Sendable {
    private let queue = DispatchQueue(label: "com.deskflow.worker-client")
    private let executableURL: URL?
    private var process: Process?
    private var socket: WorkerSocket?
    private var connectionID: UUID?
    private var buffer = Data()
    private var pending: [String: @Sendable (String) -> Void] = [:]
    private var timeoutItems: [String: DispatchWorkItem] = [:]
    private var socketPath = ""
    private var isStopping = false
    private var restartWorkItem: DispatchWorkItem?
    private var restartAttempts = 0
    private var eventHandler: (@Sendable (String) -> Void)?

    init(executableURL: URL? = nil) {
        self.executableURL = executableURL
    }

    func setEventHandler(_ handler: @escaping @Sendable (String) -> Void) {
        queue.async { self.eventHandler = handler }
    }

    func start(completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        queue.async {
            self.isStopping = false
            do {
                try self.launchWorkerLocked()
                self.restartAttempts = 0
                completion(.success(()))
            } catch {
                HostLog.write("worker start error: \(error.localizedDescription)")
                self.stopLocked()
                completion(.failure(error))
            }
        }
    }

    private func launchWorkerLocked() throws {
        cleanupStaleWorkerSockets()
        if socketPath.isEmpty {
            socketPath = FileManager.default.temporaryDirectory
                .appendingPathComponent("deskflow-\(ProcessInfo.processInfo.processIdentifier).sock").path
        }
        let executable = try executableURL ?? WorkerLocator.findExecutable()
        HostLog.write("starting worker: \(executable.path), socket: \(socketPath)")
        let process = Process()
        process.executableURL = executable
        process.arguments = ["--socket", socketPath, "--parent-pid", String(ProcessInfo.processInfo.processIdentifier)]
        process.standardOutput = FileHandle.standardOutput
        process.standardError = FileHandle.standardError
        process.terminationHandler = { [weak self] process in
            guard let self else { return }
            self.queue.async {
                guard self.process === process else { return }
                self.handleWorkerTerminationLocked(status: process.terminationStatus)
            }
        }
        try process.run()
        self.process = process
        try connectWithRetry()
        restartAttempts = 0
        HostLog.write("worker IPC connected")
    }

    private func cleanupStaleWorkerSockets() {
        let directory = FileManager.default.temporaryDirectory
        guard let entries = try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: nil,
            options: [.skipsHiddenFiles]
        ) else { return }

        for entry in entries where entry.lastPathComponent.hasPrefix("deskflow-") && entry.pathExtension == "sock" {
            let name = entry.deletingPathExtension().lastPathComponent
            let pidText = String(name.dropFirst("deskflow-".count))
            guard let pid = Int32(pidText), pid > 0 else { continue }

            // A live PID may own a valid socket. Only remove sockets whose owner
            // is definitely gone, so unrelated processes are never disturbed.
            errno = 0
            if Darwin.kill(pid, 0) == 0 || errno == EPERM { continue }
            guard errno == ESRCH else { continue }
            do {
                try FileManager.default.removeItem(at: entry)
                HostLog.write("removed stale worker socket: \(entry.path)")
            } catch {
                HostLog.write("stale worker socket cleanup failed: \(entry.path): \(error.localizedDescription)")
            }
        }
    }

    func request(id: String, method: String, args: [Any], completion: @escaping @Sendable (String) -> Void) {
        // Serialize on the caller before crossing queues; [Any] can contain
        // mutable Foundation objects and is not Sendable.
        let request: [String: Any] = ["id": id, "method": method, "args": args]
        guard let data = try? JSONSerialization.data(withJSONObject: request, options: jsonOptions) else {
            completion(Self.errorJSON(id: id, code: "INVALID_REQUEST", message: "请求参数无法序列化"))
            return
        }
        queue.async {
            guard let socket = self.socket else {
                completion(Self.errorJSON(id: id, code: "WORKER_UNAVAILABLE", message: "Worker 尚未连接"))
                return
            }
            self.pending[id] = completion
            let timeout = DispatchWorkItem { [weak self] in
                guard let self, let callback = self.pending.removeValue(forKey: id) else { return }
                HostLog.write("ipc timeout id=\(id) method=\(method)")
                callback(Self.errorJSON(id: id, code: "IPC_TIMEOUT", message: "Worker 请求超时"))
            }
            self.timeoutItems[id] = timeout
            // Video finalization and submission include media processing before
            // the network request. Polls may also queue behind local operations.
            let timeoutSeconds: Double
            switch method {
            case "submit_pc_log_analysis", "confirm_pc_log_analysis", "reanalyze_pc_log_analysis", "submit_android_monitor_ai_analysis", "submit_android_log_record_ai_analysis", "submit_ios_log_ai_analysis", "submit_screenshot_ai_analysis":
                timeoutSeconds = 900
            case "stop_android_monitor", "prepare_android_log_record_analysis", "confirm_android_monitor_bug", "keep_android_monitor":
                timeoutSeconds = 300
            default:
                timeoutSeconds = 90
            }
            self.queue.asyncAfter(deadline: .now() + timeoutSeconds, execute: timeout)
            do {
                var line = data
                line.append(0x0A)
                HostLog.write("ipc write start id=\(id) bytes=\(line.count)")
                try socket.write(contentsOf: line)
                HostLog.write("ipc write complete id=\(id)")
            } catch {
                self.handleTransportFailureLocked(code: "IPC_WRITE_FAILED", message: error.localizedDescription)
            }
        }
    }

    func stop() {
        queue.sync { stopLocked() }
    }

    private func connectWithRetry() throws {
        var lastError: Error?
        for _ in 0..<80 {
            do {
                let fd = try UnixSocket.connect(path: socketPath)
                let connectionID = UUID()
                let socket = try WorkerSocket(descriptor: fd, queue: queue, receive: { [weak self] data in
                    guard let self, self.connectionID == connectionID else { return }
                    self.processIncoming(data)
                }, failure: { [weak self] code, message in
                    guard let self, self.connectionID == connectionID else { return }
                    self.handleTransportFailureLocked(code: code, message: message)
                })
                self.connectionID = connectionID
                self.socket = socket
                return
            } catch {
                lastError = error
                Thread.sleep(forTimeInterval: 0.05)
            }
        }
        throw lastError ?? WorkerError.message("无法连接 Worker IPC")
    }

    private func processIncoming(_ data: Data) {
        buffer.append(data)
        while let newline = buffer.firstIndex(of: 0x0A) {
            let line = buffer.prefix(upTo: newline)
            buffer.removeSubrange(...newline)
            guard var response = try? JSONSerialization.jsonObject(with: Data(line)) as? [String: Any] else { continue }
            if response["kind"] as? String == "event" {
                var event = response["payload"] as? [String: Any] ?? [:]
                event["kind"] = response["event"] as? String ?? event["kind"] ?? "event"
                if let deliveredData = try? JSONSerialization.data(withJSONObject: event, options: jsonOptions),
                   let deliveredJSON = String(data: deliveredData, encoding: .utf8) {
                    eventHandler?(deliveredJSON)
                }
                continue
            }
            guard let id = response["id"] as? String,
                  let callback = pending.removeValue(forKey: id),
                  let deliveredData = { () -> Data? in
                      response["kind"] = "rpc-result"
                      return try? JSONSerialization.data(withJSONObject: response, options: jsonOptions)
                  }(),
                  let deliveredJSON = String(data: deliveredData, encoding: .utf8) else { continue }
            timeoutItems.removeValue(forKey: id)?.cancel()
            callback(deliveredJSON)
        }
    }

    private static func errorJSON(id: String, code: String, message: String) -> String {
        let value: [String: Any] = ["kind": "rpc-result", "id": id, "ok": false, "error_code": code, "error": message]
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: jsonOptions),
              let text = String(data: data, encoding: .utf8) else { return "{}" }
        return text
    }

    private func failAll(code: String, message: String) {
        let callbacks = pending
        pending.removeAll()
        timeoutItems.values.forEach { $0.cancel() }
        timeoutItems.removeAll()
        callbacks.forEach { id, callback in
            callback(Self.errorJSON(id: id, code: code, message: message))
        }
    }

    private func handleWorkerTerminationLocked(status: Int32) {
        guard !isStopping else { return }
        HostLog.write("worker terminated unexpectedly: status=\(status)")
        handleTransportFailureLocked(code: "WORKER_EXITED", message: "Worker 异常退出，正在恢复连接")
    }

    private func handleTransportFailureLocked(code: String, message: String) {
        guard !isStopping else { return }
        HostLog.write("worker transport failure: \(code): \(message)")
        connectionID = nil
        socket?.close()
        socket = nil
        buffer.removeAll(keepingCapacity: false)
        failAll(code: code, message: message)
        if let process, process.isRunning {
            // Its termination callback starts the replacement after the old writer releases its journal.
            process.terminate()
            return
        }
        self.process = nil
        scheduleRestartLocked()
    }

    private func scheduleRestartLocked() {
        guard !isStopping, restartWorkItem == nil, restartAttempts < 3 else {
            if restartAttempts >= 3 { HostLog.write("worker restart abandoned after 3 attempts") }
            return
        }
        restartAttempts += 1
        let attempt = restartAttempts
        let item = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.restartWorkItem = nil
            guard !self.isStopping else { return }
            do {
                try self.launchWorkerLocked()
                HostLog.write("worker IPC recovered on attempt \(attempt)")
                self.eventHandler?("{\"kind\":\"worker-reconnected\"}")
            } catch {
                HostLog.write("worker restart failed attempt \(attempt): \(error.localizedDescription)")
                // A process may have launched but failed to establish IPC.
                // Retire it before another attempt, ignoring its late callback.
                let failedProcess = self.process
                self.process = nil
                if failedProcess?.isRunning == true { failedProcess?.terminate() }
                self.scheduleRestartLocked()
            }
        }
        restartWorkItem = item
        queue.asyncAfter(deadline: .now() + 0.8, execute: item)
    }

    private func stopLocked() {
        guard !isStopping else { return }
        isStopping = true
        restartWorkItem?.cancel()
        restartWorkItem = nil
        connectionID = nil
        socket?.close()
        socket = nil
        process?.terminate()
        process = nil
        if !socketPath.isEmpty { try? FileManager.default.removeItem(atPath: socketPath) }
        failAll(code: "WORKER_STOPPED", message: "Worker 已停止")
    }
}

private enum WorkerLocator {
    static func findExecutable() throws -> URL {
        let environment = ProcessInfo.processInfo.environment
        var candidates: [URL] = []
        if let configured = environment["DESKFLOW_WORKER_PATH"] {
            candidates.append(URL(fileURLWithPath: configured))
        }
        if let resource = Bundle.main.resourceURL {
            candidates.append(resource.appendingPathComponent("DeskFlowWorker"))
        }
        let current = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        candidates.append(current.appendingPathComponent("macos-worker/bin/DeskFlowWorker"))
        candidates.append(current.appendingPathComponent("macos-worker/bin/Debug/net8.0/DeskFlowWorker"))
        candidates.append(current.appendingPathComponent("macos-worker/bin/Release/net8.0/DeskFlowWorker"))
        candidates.append(current.appendingPathComponent("macos-worker/DeskFlowWorker"))
        let parent = current.deletingLastPathComponent()
        candidates.append(parent.appendingPathComponent("macos-worker/bin/DeskFlowWorker"))
        candidates.append(parent.appendingPathComponent("macos-worker/bin/Debug/net8.0/DeskFlowWorker"))
        candidates.append(parent.appendingPathComponent("macos-worker/bin/Release/net8.0/DeskFlowWorker"))
        if let url = candidates.first(where: { FileManager.default.isExecutableFile(atPath: $0.path) }) {
            return url
        }
        throw WorkerError.message("未找到 DeskFlowWorker。请先发布 macos-worker，或设置 DESKFLOW_WORKER_PATH。当前环境没有可用的 .NET Worker 可执行文件。")
    }
}

private enum UnixSocket {
    static func connect(path: String) throws -> Int32 {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { throw POSIXError(.init(rawValue: errno) ?? .EIO) }
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = Array(path.utf8) + [0]
        let capacity = MemoryLayout.size(ofValue: address.sun_path)
        guard pathBytes.count <= capacity else {
            close(fd)
            throw WorkerError.message("IPC socket 路径过长")
        }
        withUnsafeMutableBytes(of: &address.sun_path) { rawBuffer in
            rawBuffer.initializeMemory(as: UInt8.self, repeating: 0)
            for (index, byte) in pathBytes.enumerated() { rawBuffer[index] = byte }
        }
        let result = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard result == 0 else {
            let error = POSIXError(.init(rawValue: errno) ?? .EIO)
            close(fd)
            throw error
        }
        return fd
    }
}

private enum WorkerError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case let .message(value): return value }
    }
}

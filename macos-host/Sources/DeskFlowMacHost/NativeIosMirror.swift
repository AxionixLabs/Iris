import AppKit
import ApplicationServices
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import Foundation
@preconcurrency import ScreenCaptureKit

private final class IosMirrorFrameSink: NSObject, SCStreamOutput, @unchecked Sendable {
    private let lock = NSLock()
    private let context = CIContext()
    private var inFlight = false
    private var inFlightSequence = 0
    private var lastSent = 0.0
    private var lastSampleAt = 0.0
    private var sampleCount = 0
    private var emptySampleCount = 0
    private var deliveredCount = 0
    private var deliveryLatencyTotalMs = 0.0
    private var sequence = 0
    var onFrame: ((Data, Int, Int, Int, Double, @escaping () -> Void) -> Void)?

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen else { return }
        let pixels = CMSampleBufferGetImageBuffer(buffer)
        let now = Date().timeIntervalSince1970
        lock.lock()
        lastSampleAt = now
        sampleCount += 1
        if pixels == nil { emptySampleCount += 1 }
        guard let pixels else { lock.unlock(); return }
        guard !inFlight && now - lastSent >= 1.0 / 15.0 else { lock.unlock(); return }
        inFlight = true
        lastSent = now
        sequence += 1
        let frameNumber = sequence
        inFlightSequence = frameNumber
        lock.unlock()

        let image = CIImage(cvPixelBuffer: pixels)
        guard let cgImage = context.createCGImage(image, from: image.extent),
              let jpeg = NSBitmapImageRep(cgImage: cgImage).representation(
                using: .jpeg, properties: [.compressionFactor: 0.72]
              ) else {
            finishFrame(frameNumber)
            return
        }
        onFrame?(jpeg, cgImage.width, cgImage.height, frameNumber, now) { [weak self] in
            self?.finishFrame(frameNumber, deliveredAt: Date().timeIntervalSince1970, capturedAt: now)
        }
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 0.25) { [weak self] in
            self?.finishFrame(frameNumber)
        }
    }

    private func finishFrame(_ frameNumber: Int, deliveredAt: Double = 0, capturedAt: Double = 0) {
        lock.lock()
        if deliveredAt > 0 {
            deliveredCount += 1
            deliveryLatencyTotalMs += max(0, (deliveredAt - capturedAt) * 1000)
        }
        if inFlightSequence == frameNumber { inFlight = false }
        lock.unlock()
    }

    func sampleStats() -> (lastAt: Double, count: Int, empty: Int, delivered: Int, latencyMs: Double) {
        lock.lock()
        defer { lock.unlock() }
        return (lastSampleAt, sampleCount, emptySampleCount, deliveredCount,
                deliveryLatencyTotalMs / Double(max(1, deliveredCount)))
    }
}

private final class IosMirrorStreamObserver: NSObject, SCStreamDelegate {
    var onStop: ((SCStream, Error) -> Void)?

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        onStop?(stream, error)
    }
}

@MainActor
final class NativeIosMirror {
    private var stream: SCStream?
    private var sink: IosMirrorFrameSink?
    private var streamObserver: IosMirrorStreamObserver?
    private var recoveryTask: Task<Void, Never>?
    private var recoveryToken = 0
    private var desiredSerial = ""
    private var serial = ""
    private var generation = 0
    private var windowID: CGWindowID = 0
    private var processID: pid_t = 0
    private var streamSession = ""
    private var windowFrame = CGRect.zero
    private var ready = false
    private var lastFrameAt = 0.0
    private var firstFrameAt = 0.0
    private var frameCount = 0
    private var lastStatsAt = 0.0
    private var lastError = ""
    private var lastControlError = ""
    private var loggedWindowInventory = false
    var onEvent: (([String: Any], (() -> Void)?) -> Void)?
    var onLog: ((String) -> Void)?

    func start(serial requestedSerial: String) async throws -> [String: Any] {
        if stream != nil && serial == requestedSerial { return state() }
        if desiredSerial != requestedSerial { await stop() }
        desiredSerial = requestedSerial
        loggedWindowInventory = false
        startRecoveryLoop()
        do { return try await connect(serial: requestedSerial) }
        catch {
            reportFailure(error.localizedDescription)
            throw error
        }
    }

    func reconnect(serial requestedSerial: String) async throws -> [String: Any] {
        await stop()
        return try await start(serial: requestedSerial)
    }

    private func connect(serial requestedSerial: String) async throws -> [String: Any] {
        let attemptGeneration = generation
        let preflight = CGPreflightScreenCaptureAccess()
        onLog?("iOS mirror screen capture preflight=\(preflight) pid=\(ProcessInfo.processInfo.processIdentifier)")
        guard preflight || CGRequestScreenCaptureAccess() else {
            throw MirrorError("屏幕录制权限不足：macOS 未授权当前构建的 DeskFlow")
        }
        let diagnostic = !loggedWindowInventory
        if diagnostic {
            let visible = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            logWindows(visible, mode: "onscreen", verbose: true)
        }
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        logWindows(content, mode: "all", verbose: diagnostic)
        loggedWindowInventory = true
        guard desiredSerial == requestedSerial, generation == attemptGeneration else {
            throw MirrorError("投屏连接已取消")
        }
        let mirrorWindows = content.windows.filter { $0.owningApplication?.bundleIdentifier == "com.apple.ScreenContinuity" }
        let mainWindows = mirrorWindows.filter { $0.frame.height > 200 && $0.frame.width > 100 && $0.frame.height > $0.frame.width }
        guard let window = mainWindows.filter(\.isOnScreen).max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            if NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.ScreenContinuity").isEmpty {
                throw MirrorError("iPhone 镜像应用未启动")
            }
            if mirrorWindows.isEmpty { throw MirrorError("iPhone 镜像应用已启动，但镜像会话未建立") }
            if mainWindows.isEmpty { throw MirrorError("镜像窗口未识别：发现 \(mirrorWindows.count) 个窗口，但没有有效的竖屏主窗口") }
            throw MirrorError("镜像窗口已最小化或位于其他桌面，等待窗口恢复")
        }

        let filter = SCContentFilter(desktopIndependentWindow: window)
        let configuration = SCStreamConfiguration()
        configuration.width = max(2, Int(window.frame.width * 2))
        configuration.height = max(2, Int(window.frame.height * 2))
        configuration.pixelFormat = kCVPixelFormatType_32BGRA
        configuration.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        configuration.queueDepth = 5
        configuration.showsCursor = false

        let frameSink = IosMirrorFrameSink()
        let sessionID = UUID().uuidString
        frameSink.onFrame = { [weak self] jpeg, width, height, sequence, capturedAt, done in
            DispatchQueue.main.async { [weak self] in
                guard let self, self.serial == requestedSerial,
                      self.streamSession == sessionID else { done(); return }
                self.ready = true
                self.lastFrameAt = capturedAt
                self.frameCount += 1
                if self.firstFrameAt == 0 {
                    self.firstFrameAt = capturedAt
                    self.lastStatsAt = capturedAt
                }
                self.onEvent?([
                    "kind": "device-screen-image", "serial": requestedSerial,
                    "session_id": sessionID,
                    "backend": "ios-native-window", "mime_type": "image/jpeg",
                    "data": jpeg.base64EncodedString(), "width": width, "height": height,
                    "sequence": sequence, "captured_at_ms": Int(capturedAt * 1000),
                ], done)
            }
        }
        let observer = IosMirrorStreamObserver()
        observer.onStop = { [weak self] stoppedStream, error in
            Task { @MainActor [weak self] in
                guard let self, self.stream === stoppedStream else { return }
                self.lastError = "视频流中断：\(error.localizedDescription)"
                self.onLog?("iOS mirror failure: \(self.lastError)")
                await self.disconnectStream()
            }
        }
        let nextStream = SCStream(filter: filter, configuration: configuration, delegate: observer)
        try nextStream.addStreamOutput(frameSink, type: .screen, sampleHandlerQueue: DispatchQueue(label: "deskflow.ios-mirror.frames"))
        do { try await nextStream.startCapture() }
        catch { throw MirrorError("视频流启动失败：\(error.localizedDescription)") }
        guard desiredSerial == requestedSerial, generation == attemptGeneration else {
            try? await nextStream.stopCapture()
            throw MirrorError("投屏连接已取消")
        }
        serial = requestedSerial
        streamSession = sessionID
        stream = nextStream
        sink = frameSink
        streamObserver = observer
        windowID = window.windowID
        processID = window.owningApplication?.processID ?? 0
        windowFrame = window.frame
        ready = false
        lastError = ""
        firstFrameAt = 0
        lastFrameAt = Date().timeIntervalSince1970
        frameCount = 0
        lastStatsAt = lastFrameAt
        onLog?("iOS native mirror started serial=\(requestedSerial) window=\(windowID) size=\(Int(windowFrame.width))x\(Int(windowFrame.height))")
        emitState()
        return state()
    }

    private func logWindows(_ content: SCShareableContent, mode: String, verbose: Bool) {
        onLog?("iOS mirror windows mode=\(mode) count=\(content.windows.count) apps=\(content.applications.count)")
        for window in content.windows {
            let app = window.owningApplication
            let bundle = app?.bundleIdentifier ?? ""
            if !verbose && bundle != "com.apple.ScreenContinuity" { continue }
            let reason = bundle != "com.apple.ScreenContinuity" ? "bundle-mismatch" :
                !window.isOnScreen ? "offscreen" :
                window.frame.height <= 200 ? "height-too-small" :
                window.frame.width <= 100 ? "width-too-small" :
                window.frame.height <= window.frame.width ? "not-portrait" : "candidate"
            onLog?("iOS mirror window mode=\(mode) app=\(app?.applicationName ?? "") bundle=\(bundle) pid=\(app?.processID ?? 0) id=\(window.windowID) title=\(window.title ?? "") frame=\(window.frame) onscreen=\(window.isOnScreen) reason=\(reason)")
        }
    }

    func stop() async {
        desiredSerial = ""
        generation += 1
        recoveryToken += 1
        recoveryTask?.cancel()
        recoveryTask = nil
        lastError = ""
        await disconnectStream()
    }

    private func disconnectStream() async {
        let previousStream = stream
        let previousSerial = serial
        stream = nil
        sink = nil
        streamObserver = nil
        serial = ""
        streamSession = ""
        ready = false
        windowID = 0
        processID = 0
        windowFrame = .zero
        if let previousStream { try? await previousStream.stopCapture() }
        if !previousSerial.isEmpty {
            onEvent?(["kind": "device-screen-state", "serial": previousSerial,
                      "ok": desiredSerial.isEmpty, "active": false, "ready": false,
                      "backend": "ios-native-window", "error": lastError], nil)
            onLog?("iOS native mirror stopped serial=\(previousSerial)")
        }
    }

    func state(for requestedSerial: String = "") -> [String: Any] {
        let active = stream != nil && (requestedSerial.isEmpty || requestedSerial == serial)
        return ["ok": active, "active": active, "ready": active && ready,
                "serial": requestedSerial.isEmpty ? (active ? serial : desiredSerial) : requestedSerial,
                "backend": "ios-native-window", "error": active ? "" : lastError,
                "session_id": active ? streamSession : "",
                "window_id": active ? windowID : 0,
                "last_frame_at_ms": active ? Int(lastFrameAt * 1000) : 0]
    }

    private func reportFailure(_ message: String) {
        guard desiredSerial != "", message != lastError else { return }
        lastError = message
        onLog?("iOS mirror failure: \(message)")
        emitState()
    }

    private func startRecoveryLoop() {
        guard recoveryTask == nil else { return }
        recoveryToken += 1
        let token = recoveryToken
        recoveryTask = Task { [weak self] in
            while let self, !Task.isCancelled, !self.desiredSerial.isEmpty {
                do { try await Task.sleep(for: .seconds(2)) }
                catch { break }
                if let stream = self.stream {
                    let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, self.windowID) as? [[String: Any]]
                    let visible = info?.first?[kCGWindowIsOnscreen as String] as? Bool ?? false
                    let now = Date().timeIntervalSince1970
                    let samples = self.sink?.sampleStats()
                    if now - self.lastStatsAt >= 15 {
                        let elapsed = max(0.001, now - (self.firstFrameAt == 0 ? self.lastStatsAt : self.firstFrameAt))
                        self.onLog?("iOS mirror frames=\(self.frameCount) fps=\(String(format: "%.1f", Double(self.frameCount) / elapsed)) samples=\(samples?.count ?? 0) empty=\(samples?.empty ?? 0) delivered=\(samples?.delivered ?? 0) delivery_ms=\(String(format: "%.1f", samples?.latencyMs ?? 0)) window=\(self.windowID)")
                        self.lastStatsAt = now
                    }
                    if !visible || now - max(samples?.lastAt ?? 0, self.lastFrameAt) > 8 {
                        let message = visible ? "视频流中断：超过 8 秒没有收到流回调" : "镜像窗口已关闭或最小化，等待恢复"
                        self.lastError = message
                        self.onLog?("iOS mirror failure: \(message)")
                        if self.stream === stream { await self.disconnectStream() }
                    }
                } else {
                    do { _ = try await self.connect(serial: self.desiredSerial) }
                    catch { self.reportFailure(error.localizedDescription) }
                }
            }
            if self?.recoveryToken == token { self?.recoveryTask = nil }
        }
    }

    func sendControl(_ message: [String: Any]) -> String? {
        guard stream != nil, windowID != 0, processID != 0 else { return "iPhone 镜像画面尚未连接" }
        let trusted = AXIsProcessTrusted()
        onLog?("iOS mirror control action=\(message["action"] as? String ?? "unknown") axTrusted=\(trusted) window=\(windowID) pid=\(processID)")
        guard trusted else {
            let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
            _ = AXIsProcessTrustedWithOptions(options)
            return "请在系统设置的辅助功能中允许 DeskFlow 控制 iPhone 镜像"
        }
        guard let action = message["action"] as? String else { return "无效的镜像操作" }
        switch action {
        case "touch", "scroll":
            guard let point = mappedPoint(message) else { return "镜像窗口位置已变化，请重新连接画面" }
            onLog?("iOS mirror control mapped action=\(action) point=\(point) frame=\(windowFrame)")
            if action == "scroll" {
                let vertical = Int32(clamping: Int((message["delta_y"] as? Double ?? 0).rounded()))
                let horizontal = Int32(clamping: Int((message["delta_x"] as? Double ?? 0).rounded()))
                guard let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel,
                                          wheelCount: 2, wheel1: vertical, wheel2: horizontal, wheel3: 0) else { return "无法创建滚动事件" }
                event.location = point
                postControlEvent(event, action: "scroll", point: point)
            } else {
                let touchAction = message["touch_action"] as? Int ?? -1
                let type: CGEventType = touchAction == 0 ? .leftMouseDown :
                    touchAction == 2 ? .leftMouseDragged : .leftMouseUp
                let beforeCreation = controlSnapshot()
                guard let event = CGEvent(mouseEventSource: nil, mouseType: type,
                                          mouseCursorPosition: point, mouseButton: .left) else { return "无法创建触摸事件" }
                postControlEvent(event, action: "touch phase=\(touchAction)", point: point,
                                 beforeCreation: beforeCreation)
            }
        case "text":
            guard let text = message["text"] as? String, !text.isEmpty else { return nil }
            let characters = Array(text.utf16)
            for isDown in [true, false] {
                guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: isDown) else { return "无法创建键盘事件" }
                characters.withUnsafeBufferPointer { buffer in
                    if let base = buffer.baseAddress { event.keyboardSetUnicodeString(stringLength: buffer.count, unicodeString: base) }
                }
                postControlEvent(event, action: "text \(isDown ? "down" : "up")")
            }
        case "key", "back":
            let keyName = action == "back" ? "Escape" : (message["key_name"] as? String ?? "")
            let keys: [String: CGKeyCode] = ["Escape": 53, "Backspace": 51, "Delete": 117,
                "Enter": 36, "Tab": 48, "ArrowLeft": 123, "ArrowRight": 124,
                "ArrowDown": 125, "ArrowUp": 126, "Home": 115, "End": 119,
                "PageUp": 116, "PageDown": 121]
            guard let keyCode = keys[keyName] else { return "该按键暂不支持镜像控制" }
            guard let event = CGEvent(keyboardEventSource: nil, virtualKey: keyCode,
                                      keyDown: (message["key_action"] as? Int ?? 0) == 0) else { return "无法创建键盘事件" }
            postControlEvent(event, action: "key \(keyName)")
        default:
            return "该操作暂不支持镜像控制"
        }
        lastControlError = ""
        return nil
    }

    private func controlSnapshot() -> (cursor: CGPoint, frontPID: pid_t) {
        (CGEvent(source: nil)?.location ?? .zero,
         NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0)
    }

    private func postControlEvent(_ event: CGEvent, action: String, point: CGPoint? = nil,
                                  beforeCreation: (cursor: CGPoint, frontPID: pid_t)? = nil) {
        let before = beforeCreation ?? controlSnapshot()
        let created = controlSnapshot()
        event.postToPid(processID)
        let posted = controlSnapshot()
        let targetPID = processID
        let targetWindowID = windowID
        onLog?("iOS mirror input method=postToPid action=\(action) target_pid=\(targetPID) window=\(targetWindowID) target_point=\(String(describing: point)) cursor_before=\(before.cursor) cursor_created=\(created.cursor) cursor_posted=\(posted.cursor) front_before=\(before.frontPID) front_posted=\(posted.frontPID)")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            guard let self else { return }
            let later = self.controlSnapshot()
            self.onLog?("iOS mirror input after_100ms action=\(action) target_pid=\(targetPID) window=\(targetWindowID) cursor=\(later.cursor) front_pid=\(later.frontPID)")
        }
    }

    func shouldReportControlError(_ error: String) -> Bool {
        guard error != lastControlError else { return false }
        lastControlError = error
        return true
    }

    private func mappedPoint(_ message: [String: Any]) -> CGPoint? {
        let width = (message["screen_width"] as? Int ?? 0)
        let height = (message["screen_height"] as? Int ?? 0)
        let x = (message["x"] as? Int ?? -1)
        let y = (message["y"] as? Int ?? -1)
        guard width > 0, height > 0, x >= 0, y >= 0 else { return nil }
        let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, windowID) as? [[String: Any]]
        if let bounds = info?.first?[kCGWindowBounds as String] as? [String: Any],
           let originX = bounds["X"] as? Double, let originY = bounds["Y"] as? Double,
           let frameWidth = bounds["Width"] as? Double, let frameHeight = bounds["Height"] as? Double,
           frameWidth > 0, frameHeight > 0 {
            windowFrame = CGRect(x: originX, y: originY, width: frameWidth, height: frameHeight)
        }
        return CGPoint(x: windowFrame.minX + CGFloat(x) / CGFloat(width) * windowFrame.width,
                       y: windowFrame.minY + CGFloat(y) / CGFloat(height) * windowFrame.height)
    }

    private func emitState() {
        var event = state()
        event["kind"] = "device-screen-state"
        onEvent?(event, nil)
    }
}

private struct MirrorError: LocalizedError {
    let errorDescription: String?
    init(_ description: String) { errorDescription = description }
}

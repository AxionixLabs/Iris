import AppKit
import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
@preconcurrency import ScreenCaptureKit

private final class IosRecordingSink: NSObject, SCStreamOutput, @unchecked Sendable {
    private let lock = NSLock()
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private var frames = 0
    private var started = false
    private var finished = false
    private var failure: String?
    private var firstSampleUptime = 0.0
    private var lastSampleSecond = 0.0
    private var lastPixelBuffer: CVPixelBuffer?
    private let holdFrameTimer: DispatchSourceTimer

    init(writer: AVAssetWriter, input: AVAssetWriterInput) {
        self.writer = writer
        self.input = input
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "deskflow.ios-monitor.hold-frame"))
        holdFrameTimer = timer
        super.init()
        timer.schedule(deadline: .now() + .milliseconds(200), repeating: .milliseconds(200))
        timer.setEventHandler { [weak self] in self?.appendHeldFrame() }
        timer.resume()
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let pixels = CMSampleBufferGetImageBuffer(sample) else { return }
        lock.lock()
        defer { lock.unlock() }
        guard !finished, failure == nil else { return }
        if !started {
            guard writer.startWriting() else {
                failure = writer.error?.localizedDescription ?? "录屏编码器无法启动"
                return
            }
            writer.startSession(atSourceTime: .zero)
            firstSampleUptime = ProcessInfo.processInfo.systemUptime
            started = true
        }
        if input.isReadyForMoreMediaData {
            let second = max(lastSampleSecond + (frames == 0 ? 0 : 0.001),
                             ProcessInfo.processInfo.systemUptime - firstSampleUptime)
            if adaptor.append(pixels, withPresentationTime: CMTime(seconds: second, preferredTimescale: 600)) {
                frames += 1
                lastSampleSecond = second
                lastPixelBuffer = pixels
            }
            else { failure = writer.error?.localizedDescription ?? "录屏帧写入失败" }
        }
    }

    func status() -> (frames: Int, error: String?) {
        lock.lock()
        defer { lock.unlock() }
        return (frames, failure)
    }

    private func appendHeldFrame() {
        lock.lock()
        defer { lock.unlock() }
        guard started, !finished, failure == nil, let pixels = lastPixelBuffer,
              input.isReadyForMoreMediaData else { return }
        let second = ProcessInfo.processInfo.systemUptime - firstSampleUptime
        guard second - lastSampleSecond >= 0.16 else { return }
        if adaptor.append(pixels, withPresentationTime: CMTime(seconds: second, preferredTimescale: 600)) {
            frames += 1
            lastSampleSecond = second
        } else { failure = writer.error?.localizedDescription ?? "静止画面补帧失败" }
    }

    nonisolated func finish() async throws -> Int {
        holdFrameTimer.cancel()
        let (count, error, hasStarted) = lock.withLock {
            finished = true
            if started, let pixels = lastPixelBuffer, input.isReadyForMoreMediaData {
                let endSecond = max(lastSampleSecond + 0.1,
                                    ProcessInfo.processInfo.systemUptime - firstSampleUptime)
                if !adaptor.append(pixels, withPresentationTime: CMTime(seconds: endSecond, preferredTimescale: 600)) {
                    failure = writer.error?.localizedDescription ?? "录屏结束帧写入失败"
                }
            }
            lastPixelBuffer = nil
            if started { input.markAsFinished() }
            return (frames, failure, started)
        }
        if let error { writer.cancelWriting(); throw IosRecordingError(error) }
        guard hasStarted, count > 0 else {
            writer.cancelWriting()
            throw IosRecordingError("镜像窗口没有产生可录制的视频帧")
        }
        await withCheckedContinuation { continuation in
            let completion: @Sendable () -> Void = { continuation.resume() }
            writer.finishWriting(completionHandler: completion)
        }
        guard writer.status == .completed else {
            throw IosRecordingError(writer.error?.localizedDescription ?? "录屏文件收尾失败")
        }
        return count
    }
}

private final class IosRecordingStreamObserver: NSObject, SCStreamDelegate {
    var onStop: ((Error) -> Void)?
    func stream(_ stream: SCStream, didStopWithError error: Error) { onStop?(error) }
}

@MainActor
final class IosMonitorRecorder {
    private var stream: SCStream?
    private var sink: IosRecordingSink?
    private var observer: IosRecordingStreamObserver?
    private(set) var path = ""
    private(set) var serial = ""
    private(set) var startedAt = Date()
    private var streamError: String?
    var onLog: ((String) -> Void)?

    func start(serial: String) async throws -> String {
        if stream != nil, self.serial == serial { return path }
        guard stream == nil else { throw IosRecordingError("另一台 iPhone 的录屏仍在进行") }
        guard CGPreflightScreenCaptureAccess() else { throw IosRecordingError("DeskFlow 没有生效的屏幕录制权限") }
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let candidates = content.windows.filter {
            $0.owningApplication?.bundleIdentifier == "com.apple.ScreenContinuity" &&
            $0.isOnScreen && $0.frame.width > 100 && $0.frame.height > 200 && $0.frame.height > $0.frame.width
        }
        guard let window = candidates.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            throw IosRecordingError("没有可录制的 iPhone 镜像窗口，请保持原生镜像会话可见")
        }
        let directory = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/DeskFlow/DeviceTools", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let output = directory.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4")
        let width = max(2, Int(window.frame.width * 2) / 2 * 2)
        let height = max(2, Int(window.frame.height * 2) / 2 * 2)
        let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
        ])
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else { throw IosRecordingError("无法配置 iPhone 录屏编码器") }
        writer.add(input)
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.queueDepth = 5
        config.showsCursor = false
        let sink = IosRecordingSink(writer: writer, input: input)
        let observer = IosRecordingStreamObserver()
        observer.onStop = { [weak self] error in
            Task { @MainActor [weak self] in
                self?.streamError = error.localizedDescription
                self?.onLog?("iOS monitor stream interrupted: \(error.localizedDescription)")
            }
        }
        let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: window), configuration: config, delegate: observer)
        try stream.addStreamOutput(sink, type: .screen, sampleHandlerQueue: DispatchQueue(label: "deskflow.ios-monitor.recording"))
        do { try await stream.startCapture() }
        catch { writer.cancelWriting(); throw IosRecordingError("iPhone 录屏采集启动失败：\(error.localizedDescription)") }
        self.stream = stream
        self.sink = sink
        self.observer = observer
        self.path = output.path
        self.serial = serial
        self.startedAt = Date()
        streamError = nil
        onLog?("iOS monitor recording started window=\(window.windowID) path=\(output.path)")
        for _ in 0..<30 {
            let status = sink.status()
            if status.frames > 0 { return output.path }
            if let error = status.error ?? streamError {
                _ = try? await stop()
                throw IosRecordingError("iPhone 录屏没有收到有效画面：\(error)")
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        _ = try? await stop()
        throw IosRecordingError("iPhone 录屏启动后 3 秒内没有收到有效画面")
    }

    func stop() async throws -> (path: String, frames: Int, duration: Double) {
        guard let stream, let sink else { throw IosRecordingError("当前没有 iPhone 录屏任务") }
        let output = path
        let duration = Date().timeIntervalSince(startedAt)
        self.stream = nil
        self.sink = nil
        observer = nil
        serial = ""
        path = ""
        try? await stream.stopCapture()
        let frames = try await sink.finish()
        guard FileManager.default.fileExists(atPath: output),
              (try? FileManager.default.attributesOfItem(atPath: output)[.size] as? Int) ?? 0 > 1024 else {
            throw IosRecordingError("iPhone 录屏文件为空")
        }
        onLog?("iOS monitor recording saved frames=\(frames) duration=\(String(format: "%.1f", duration)) path=\(output)")
        return (output, frames, duration)
    }
}

private struct IosRecordingError: LocalizedError {
    let errorDescription: String?
    init(_ description: String) { errorDescription = description }
}

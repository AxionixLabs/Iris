import AppKit
import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
import ImageIO
@preconcurrency import ScreenCaptureKit

// Quantize before comparing: a 1 ms floating-point increment can still round
// to the same tick at a 600 Hz media timescale.
struct IosRecordingTimeline {
    private var lastTick: Int64 = -1
    mutating func next(seconds: Double) -> CMTime {
        let tick = max(lastTick + 1, CMTime(seconds: max(0, seconds), preferredTimescale: 600).value)
        lastTick = tick
        return CMTime(value: tick, timescale: 600)
    }
}

final class IosRecordingSink: NSObject, SCStreamOutput, @unchecked Sendable {
    private let lock = NSLock()
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private var frames = 0
    private var started = false
    private var finished = false
    private var failure: String? {
        didSet { if oldValue == nil, let failure { onFailure?(failure) } }
    }
    var onFailure: (@Sendable (String) -> Void)?
    private var timeline = IosRecordingTimeline()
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

    deinit { holdFrameTimer.cancel() }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let pixels = CMSampleBufferGetImageBuffer(sample) else { return }
        append(pixels)
    }

    func append(_ pixels: CVPixelBuffer) {
        lock.lock()
        defer { lock.unlock() }
        guard !finished, failure == nil else { return }
        if !started {
            guard writer.startWriting() else {
                failure = writer.error.map { String(reflecting: $0 as NSError) } ?? "录屏编码器无法启动"
                return
            }
            writer.startSession(atSourceTime: .zero)
            firstSampleUptime = ProcessInfo.processInfo.systemUptime
            started = true
        }
        if input.isReadyForMoreMediaData {
            let time = timeline.next(seconds: ProcessInfo.processInfo.systemUptime - firstSampleUptime)
            if adaptor.append(pixels, withPresentationTime: time) {
                frames += 1
                lastSampleSecond = time.seconds
                lastPixelBuffer = pixels
            }
            else { failure = writer.error.map { String(reflecting: $0 as NSError) } ?? "录屏帧写入失败" }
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
        let time = timeline.next(seconds: second)
        if adaptor.append(pixels, withPresentationTime: time) {
            frames += 1
            lastSampleSecond = time.seconds
        } else { failure = writer.error.map { String(reflecting: $0 as NSError) } ?? "静止画面补帧失败" }
    }

    nonisolated func finish() async throws -> Int {
        holdFrameTimer.cancel()
        let (count, error, hasStarted) = lock.withLock {
            finished = true
            if started, let pixels = lastPixelBuffer, input.isReadyForMoreMediaData {
                let endSecond = max(lastSampleSecond + 0.1,
                                    ProcessInfo.processInfo.systemUptime - firstSampleUptime)
                if !adaptor.append(pixels, withPresentationTime: timeline.next(seconds: endSecond)) {
                    failure = writer.error.map { String(reflecting: $0 as NSError) } ?? "录屏结束帧写入失败"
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
            throw IosRecordingError(writer.error.map { String(reflecting: $0 as NSError) } ?? "录屏文件收尾失败")
        }
        return count
    }
}

private final class IosRecordingStreamObserver: NSObject, SCStreamDelegate {
    var onStop: ((Error) -> Void)?
    func stream(_ stream: SCStream, didStopWithError error: Error) { onStop?(error) }
}

// A stable stream output lets the capture session survive encoder rotation.
private final class IosRecordingOutput: NSObject, SCStreamOutput, @unchecked Sendable {
    private let lock = NSLock()
    private var sink: IosRecordingSink?
    private var latest: CVPixelBuffer?

    func replace(with next: IosRecordingSink?) {
        lock.withLock {
            if let next, let latest { next.append(latest) }
            sink = next
            if next == nil { latest = nil }
        }
    }
    func append(_ pixels: CVPixelBuffer) {
        lock.withLock { latest = pixels; sink?.append(pixels) }
    }
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let pixels = CMSampleBufferGetImageBuffer(sample) else { return }
        append(pixels)
    }
}

struct IosRecordingSegment {
    let path: String
    let startSecond: Double
    let duration: Double
    let frames: Int
}

struct IosRecordingResult {
    let path: String
    let frames: Int
    let duration: Double
    let segments: [IosRecordingSegment]
    var paths: [String] { Array(Set(segments.map(\.path) + [path])) }
}

@MainActor
final class IosMonitorRecorder {
    private let protection: IosRecordingProtectionStore
    let segmentSeconds: Double
    let retentionSeconds: Double
    private let clock: () -> Double
    init(protection: IosRecordingProtectionStore, segmentSeconds: Double = 30,
         retentionSeconds: Double = 300, clock: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime }) {
        self.protection = protection
        self.segmentSeconds = max(0.1, segmentSeconds)
        self.retentionSeconds = max(segmentSeconds, retentionSeconds)
        self.clock = clock
    }
    private var stream: SCStream?
    private var sink: IosRecordingSink?
    private var output = IosRecordingOutput()
    private var observer: IosRecordingStreamObserver?
    private(set) var path = ""
    private(set) var serial = ""
    private(set) var startedAt = Date()
    private(set) var captureID = ""
    private(set) var segments: [IosRecordingSegment] = []
    private var startedUptime = 0.0
    private var segmentStart = 0.0
    private var size = CGSize.zero
    private var rollingTask: Task<Void, Never>?
    private var stopping = false
    private var rotating = false
    private(set) var rollingError: String?
    private var streamError: String?
    private var jpegSize: CGSize?
    private let jpegQueue = DispatchQueue(label: "deskflow.wda.recording")
    private let jpegSlots = DispatchSemaphore(value: 2)
    var onLog: ((String) -> Void)?
    var elapsed: Double { max(0, clock() - startedUptime) }

    private func begin(serial: String, size: CGSize) throws {
        self.serial = serial; self.size = size
        startedAt = Date(); startedUptime = clock(); segmentStart = 0
        captureID = UUID().uuidString; segments = []; rollingError = nil; streamError = nil
        output = IosRecordingOutput()
        let next = try makeSegment(start: 0)
        sink = next.sink; path = next.path
        output.replace(with: next.sink)
    }

    private func makeSegment(start: Double) throws -> (path: String, sink: IosRecordingSink) {
        let file = protection.directory.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4")
        try protection.beginCapture(path: file.path, serial: serial, captureID: captureID, startSecond: start)
        let writer = try AVAssetWriter(outputURL: file, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: Int(size.width), AVVideoHeightKey: Int(size.height)])
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else { throw IosRecordingError("无法配置 iPhone 录屏编码器") }
        writer.add(input)
        let next = IosRecordingSink(writer: writer, input: input)
        next.onFailure = { [weak self] message in
            Task { @MainActor in self?.onLog?("iOS recording encoder failed: \(message)") }
        }
        return (file.path, next)
    }

    private func scheduleRotation() {
        rollingTask = Task { @MainActor [weak self] in
            while let self, !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(self.segmentSeconds)) }
                catch { return }
                guard !Task.isCancelled else { return }
                do { try await self.rotateSegment() }
                catch {
                    self.rollingError = error.localizedDescription
                    self.onLog?("iOS segment rotation failed; protected files retained: \(error.localizedDescription)")
                    return
                }
            }
        }
    }

    func markAnchor(second: Double? = nil) throws -> Double {
        guard sink != nil, !stopping else { throw IosRecordingError("当前没有 iPhone 录屏任务") }
        let point = second ?? elapsed
        guard point.isFinite, point >= 0, point <= elapsed else { throw IosRecordingError("缺陷时间超出录屏范围") }
        try protection.markAnchor(captureID: captureID, second: point, before: 60, after: 30)
        return point
    }

    // Internal entry point also permits deterministic rotation tests without waiting 30 seconds.
    func rotateSegment() async throws {
        guard let previous = sink, !stopping, !rotating else { return }
        rotating = true
        defer { rotating = false }
        let previousPath = path, start = segmentStart, end = elapsed
        let next = try makeSegment(start: end)
        output.replace(with: next.sink)
        sink = next.sink; path = next.path; segmentStart = end
        let frames = try await previous.finish()
        try protection.finishCapture(path: previousPath, endSecond: end)
        segments.append(IosRecordingSegment(path: previousPath, startSecond: start,
                                            duration: max(0.001, end - start), frames: frames))
        for segment in segments {
            _ = try protection.expireSegment(path: segment.path, beforeSecond: elapsed - retentionSeconds)
        }
        segments.removeAll { !FileManager.default.fileExists(atPath: $0.path) }
    }

    func startJPEG(serial: String, initialFrame: Data) throws -> String {
        if sink != nil, self.serial == serial, jpegSize != nil, !stopping { return path }
        guard sink == nil, !stopping else { throw IosRecordingError("请先结束当前录屏") }
        guard let source = CGImageSourceCreateWithData(initialFrame as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
            throw IosRecordingError("WDA 尚未提供有效视频帧")
        }
        let dimensions = CGSize(width: max(2, image.width / 2 * 2), height: max(2, image.height / 2 * 2))
        guard let pixels = Self.jpegPixels(initialFrame, size: dimensions) else { throw IosRecordingError("无法解码首帧") }
        try begin(serial: serial, size: dimensions)
        jpegSize = dimensions
        output.append(pixels)
        if let error = sink?.status().error { throw IosRecordingError(error) }
        scheduleRotation()
        onLog?("WDA rolling recording started path=\(path)")
        return path
    }

    func appendJPEG(_ jpeg: Data) {
        guard sink != nil, let size = jpegSize, !stopping, jpegSlots.wait(timeout: .now()) == .success else { return }
        let slots = jpegSlots, output = self.output
        jpegQueue.async {
            defer { slots.signal() }
            if let pixels = Self.jpegPixels(jpeg, size: size) { output.append(pixels) }
        }
    }

    private nonisolated static func jpegPixels(_ jpeg: Data, size: CGSize) -> CVPixelBuffer? {
        guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
        var buffer: CVPixelBuffer?
        let attrs = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary
        guard CVPixelBufferCreate(kCFAllocatorDefault, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, attrs, &buffer) == kCVReturnSuccess,
              let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: Int(size.width), height: Int(size.height),
            bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
        context.setFillColor(CGColor(gray: 0, alpha: 1)); context.fill(CGRect(origin: .zero, size: size))
        let scale = min(size.width / Double(image.width), size.height / Double(image.height))
        let w = Double(image.width) * scale, h = Double(image.height) * scale
        context.draw(image, in: CGRect(x: (size.width - w) / 2, y: (size.height - h) / 2, width: w, height: h))
        return buffer
    }

    func start(serial: String) async throws -> String {
        if sink != nil, self.serial == serial, !stopping { return path }
        guard sink == nil, !stopping else { throw IosRecordingError("另一台 iPhone 的录屏仍在进行") }
        guard CGPreflightScreenCaptureAccess() else { throw IosRecordingError("DeskFlow 没有生效的屏幕录制权限") }
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let candidates = content.windows.filter {
            $0.owningApplication?.bundleIdentifier == "com.apple.ScreenContinuity" &&
            $0.isOnScreen && $0.frame.width > 100 && $0.frame.height > 200 && $0.frame.height > $0.frame.width
        }
        guard let window = candidates.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            throw IosRecordingError("没有可录制的 iPhone 镜像窗口，请保持原生镜像会话可见")
        }
        let width = max(2, Int(window.frame.width * 2) / 2 * 2)
        let height = max(2, Int(window.frame.height * 2) / 2 * 2)
        try begin(serial: serial, size: CGSize(width: width, height: height))
        let config = SCStreamConfiguration()
        config.width = width; config.height = height
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.queueDepth = 5; config.showsCursor = false
        let observer = IosRecordingStreamObserver()
        observer.onStop = { [weak self] error in
            Task { @MainActor [weak self] in
                self?.streamError = error.localizedDescription
                self?.onLog?("iOS monitor stream interrupted: \(error.localizedDescription)")
            }
        }
        let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: window), configuration: config, delegate: observer)
        try stream.addStreamOutput(output, type: .screen, sampleHandlerQueue: DispatchQueue(label: "deskflow.ios-monitor.recording"))
        self.stream = stream; self.observer = observer
        do { try await stream.startCapture() }
        catch {
            _ = try? await stop(discard: true)
            throw IosRecordingError("iPhone 录屏采集启动失败：\(error.localizedDescription)")
        }
        for _ in 0..<30 {
            let status = sink?.status()
            if (status?.frames ?? 0) > 0 { scheduleRotation(); return path }
            if let error = status?.error ?? streamError {
                _ = try? await stop(discard: true)
                throw IosRecordingError("iPhone 录屏没有收到有效画面：\(error)")
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        _ = try? await stop(discard: true)
        throw IosRecordingError("iPhone 录屏启动后 3 秒内没有收到有效画面")
    }

    func stop(discard: Bool = false) async throws -> IosRecordingResult {
        guard sink != nil, !stopping else { throw IosRecordingError("当前没有 iPhone 录屏任务") }
        if !discard { _ = try markAnchor() }
        stopping = true
        defer { stopping = false; sink = nil; stream = nil; observer = nil; jpegSize = nil; serial = ""; path = "" }
        rollingTask?.cancel()
        await rollingTask?.value
        rollingTask = nil
        guard let sink else { throw IosRecordingError("当前没有 iPhone 录屏任务") }
        let end = elapsed, outputPath = path
        output.replace(with: nil)
        var stopError: Error?
        do { try await stream?.stopCapture() } catch { stopError = error }
        let frames = try await sink.finish()
        if let stopError { throw stopError }
        guard (try FileManager.default.attributesOfItem(atPath: outputPath)[.size] as? Int ?? 0) > 1024 else {
            throw IosRecordingError("iPhone 录屏文件为空")
        }
        try protection.finishCapture(path: outputPath, endSecond: end)
        segments.append(IosRecordingSegment(path: outputPath, startSecond: segmentStart,
                                            duration: max(0.001, end - segmentStart), frames: frames))
        // Preserve session-relative offsets for previews and creation timestamps for
        // the existing worker's log/video time alignment.
        let videoPath = !discard && segments.count > 1 ? try await exportRetainedSegments() : outputPath
        return IosRecordingResult(path: videoPath, frames: segments.reduce(0) { $0 + $1.frames },
                                  duration: end, segments: segments)
    }

    private func exportRetainedSegments() async throws -> String {
        guard let first = segments.first else { throw IosRecordingError("没有可导出的录屏分段") }
        let composition = AVMutableComposition()
        guard let track = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else {
            throw IosRecordingError("无法创建录屏预览")
        }
        for segment in segments {
            let asset = AVURLAsset(url: URL(fileURLWithPath: segment.path))
            guard let source = try await asset.loadTracks(withMediaType: .video).first else {
                throw IosRecordingError("录屏分段缺少视频轨道")
            }
            let available = try await asset.load(.duration)
            let duration = min(available.seconds, segment.duration)
            let offset = CMTime(seconds: segment.startSecond - first.startSecond, preferredTimescale: 600)
            if CMTimeCompare(offset, composition.duration) > 0 {
                composition.insertEmptyTimeRange(CMTimeRange(start: composition.duration,
                                                            duration: CMTimeSubtract(offset, composition.duration)))
            }
            try track.insertTimeRange(CMTimeRange(start: .zero, duration: CMTime(seconds: duration, preferredTimescale: 600)),
                                      of: source, at: offset)
        }
        let file = protection.directory.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4")
        try protection.beginCapture(path: file.path, serial: serial, captureID: captureID)
        guard let exporter = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetPassthrough) else {
            throw IosRecordingError("无法导出滚动录屏")
        }
        exporter.outputURL = file; exporter.outputFileType = .mp4
        await exporter.export()
        guard exporter.status == .completed else { throw IosRecordingError(exporter.error?.localizedDescription ?? "滚动录屏导出失败") }
        try FileManager.default.setAttributes([.creationDate: startedAt.addingTimeInterval(first.startSecond)], ofItemAtPath: file.path)
        try protection.finishCapture(path: file.path)
        return file.path
    }
}

private struct IosRecordingError: LocalizedError {
    let errorDescription: String?
    init(_ description: String) { errorDescription = description }
}

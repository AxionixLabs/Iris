import AppKit
import AVFoundation
import XCTest
@testable import DeskFlowMacHost

final class IosRollingRecordingTests: XCTestCase {
    private func jpeg() throws -> Data {
        let context = try XCTUnwrap(CGContext(data: nil, width: 320, height: 480, bitsPerComponent: 8,
            bytesPerRow: 1280, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(red: 0.2, green: 0.6, blue: 0.9, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 320, height: 480))
        for row in 0..<24 {
            for column in 0..<16 {
                context.setFillColor(CGColor(gray: Double((row * 7 + column * 3) % 11) / 10, alpha: 1))
                context.fill(CGRect(x: column * 20, y: row * 20, width: 10, height: 10))
            }
        }
        let image = try XCTUnwrap(context.makeImage())
        return try XCTUnwrap(NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [:]))
    }

    @MainActor func testRealEncodingRotationRetentionAnchorAndExport() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let protection = IosRecordingProtectionStore(directory: root)
        var now = 0.0
        // Advance only the retention clock; all writers and the export are real AVFoundation.
        let recorder = IosMonitorRecorder(protection: protection, segmentSeconds: 30,
                                          retentionSeconds: 60, clock: { now })
        let first = try recorder.startJPEG(serial: "test-iphone", initialFrame: jpeg())
        now = 30
        try await recorder.rotateSegment()
        _ = try recorder.markAnchor(second: 15)
        now = 60
        try await recorder.rotateSegment()
        let expired = recorder.path
        now = 90
        try await recorder.rotateSegment()
        now = 180
        try await recorder.rotateSegment()
        XCTAssertFalse(FileManager.default.fileExists(atPath: expired))
        XCTAssertTrue(FileManager.default.fileExists(atPath: first), "Older anchor must survive rolling cleanup")
        let current = recorder.path
        XCTAssertFalse(try protection.discard(path: current), "Current writer must remain protected")
        now = 181
        let result = try await recorder.stop()
        XCTAssertTrue(recorder.path.isEmpty)
        XCTAssertEqual(result.duration, 181)
        XCTAssertGreaterThan(result.segments.count, 1)
        XCTAssertFalse(result.segments.contains { $0.path == expired })
        XCTAssertEqual(result.segments.first?.path, first)
        XCTAssertNotEqual(result.path, current, "The worker gets an exported single video")
        let asset = AVURLAsset(url: URL(fileURLWithPath: result.path))
        let playable = try await asset.load(.isPlayable)
        let duration = try await asset.load(.duration)
        XCTAssertTrue(playable)
        XCTAssertGreaterThan(duration.seconds, 180, "Export must retain original timeline gaps")
        let generator = AVAssetImageGenerator(asset: asset)
        generator.requestedTimeToleranceBefore = .zero
        let image = try await generator.image(at: CMTime(seconds: 180, preferredTimescale: 600))
        XCTAssertEqual(image.image.width, 320, "Last retained segment must be decodable at its original offset")
        let created = try XCTUnwrap(FileManager.default.attributesOfItem(atPath: result.path)[.creationDate] as? Date)
        XCTAssertEqual(created.timeIntervalSince(recorder.startedAt), 0, accuracy: 1)
        let recovered = IosRecordingProtectionStore(directory: root)
        XCTAssertFalse(try recovered.cleanup(path: result.path), "Export remains a protected draft")
        XCTAssertFalse(try recovered.expireSegment(path: first, beforeSecond: 1000))
    }

    @MainActor func testTimerRotatesWithoutRestartingJPEGSession() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let protection = IosRecordingProtectionStore(directory: root)
        let recorder = IosMonitorRecorder(protection: protection, segmentSeconds: 0.15, retentionSeconds: 5)
        let first = try recorder.startJPEG(serial: "test-iphone", initialFrame: jpeg())
        let captureID = recorder.captureID
        for _ in 0..<40 {
            if !recorder.segments.isEmpty { break }
            try await Task.sleep(for: .milliseconds(25))
        }
        XCTAssertFalse(recorder.segments.isEmpty, "Timer must finalize a real MP4 segment")
        XCTAssertNotEqual(recorder.path, first)
        XCTAssertEqual(recorder.captureID, captureID)
        XCTAssertNil(recorder.rollingError)
        let result = try await recorder.stop(discard: true)
        XCTAssertGreaterThanOrEqual(result.segments.count, 2)
        for path in result.paths {
            let asset = AVURLAsset(url: URL(fileURLWithPath: path))
            let playable = try await asset.load(.isPlayable)
            XCTAssertTrue(playable)
            XCTAssertTrue(try protection.discard(path: path))
        }
    }
}

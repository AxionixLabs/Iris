import XCTest
import CoreGraphics
import AVFoundation
@testable import DeskFlowMacHost

final class WDATests: XCTestCase {
    func testRecordingTimestampsRemainStrictlyIncreasingAfterQuantization() {
        var timeline = IosRecordingTimeline()
        var previous = CMTime(value: -1, timescale: 600)
        // Closely spaced real and held frames, clock duplicates, and long sessions.
        for seconds in [0, 0.0007, 0.0017, 0.0017, 0.001, 3994, 3994.0007, 3994.0017] {
            let time = timeline.next(seconds: seconds)
            XCTAssertGreaterThan(CMTimeCompare(time, previous), 0)
            previous = time
        }
    }

    func testRecordingFinalizesAndDecodesAfterCloselySpacedFrames() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("deskflow-recording-\(UUID()).mp4")
        defer { try? FileManager.default.removeItem(at: file) }
        let writer = try AVAssetWriter(outputURL: file, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 64, AVVideoHeightKey: 64])
        input.expectsMediaDataInRealTime = true
        writer.add(input)
        let sink = IosRecordingSink(writer: writer, input: input)
        var pixels: CVPixelBuffer?
        XCTAssertEqual(CVPixelBufferCreate(kCFAllocatorDefault, 64, 64, kCVPixelFormatType_32BGRA, nil, &pixels), kCVReturnSuccess)
        let buffer = try XCTUnwrap(pixels)
        for _ in 0..<500 { sink.append(buffer) }
        let count = try await sink.finish()
        XCTAssertGreaterThan(count, 0)
        let asset = AVURLAsset(url: file)
        let playable = try await asset.load(.isPlayable)
        XCTAssertTrue(playable)
        let generator = AVAssetImageGenerator(asset: asset)
        let (image, _) = try await generator.image(at: .zero)
        XCTAssertEqual(image.width, 64)
    }

    func testMultipartAndFoundationJPEGPartResponses() {
        let url = URL(string: "http://127.0.0.1:19100/")!
        for mime in ["multipart/x-mixed-replace; boundary=--BoundaryString", "image/jpeg"] {
            let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.0", headerFields: ["Content-Type": mime])!
            XCTAssertTrue(WDAMjpegStream.accepts(response))
        }
        XCTAssertTrue(WDAMjpegStream.accepts(URLResponse(url: url, mimeType: "image/jpeg", expectedContentLength: 100, textEncodingName: nil)))
        XCTAssertFalse(WDAMjpegStream.accepts(HTTPURLResponse(url: url, statusCode: 404, httpVersion: nil, headerFields: ["Content-Type": "image/jpeg"])!))
        XCTAssertFalse(WDAMjpegStream.accepts(URLResponse(url: url, mimeType: "text/html", expectedContentLength: 100, textEncodingName: nil)))
    }

    func testMultipartChunkBoundariesAndMultipleFrames() {
        var parser = WDAJPEGParser()
        XCTAssertTrue(parser.append(Data([13, 10, 255])).isEmpty)
        XCTAssertTrue(parser.append(Data([216, 1, 2, 255])).isEmpty)
        XCTAssertEqual(parser.append(Data([217, 13, 10, 255, 216, 3, 255, 217])),
                       [Data([255, 216, 1, 2, 255, 217]), Data([255, 216, 3, 255, 217])])
        XCTAssertTrue(parser.append(Data()).isEmpty)
    }

    @MainActor func testCoordinateScalingRotationAndInvalidValues() throws {
        let size = CGSize(width: 375, height: 812)
        XCTAssertEqual(try WDAInputProvider.map(x: 375, y: 812, width: 750, height: 1624, size: size), CGPoint(x: 187.5, y: 406))
        XCTAssertEqual(try WDAInputProvider.map(x: 800, y: -4, width: 750, height: 1624, size: size), CGPoint(x: 374, y: 0))
        XCTAssertThrowsError(try WDAInputProvider.map(x: 1, y: 1, width: 812, height: 375, size: size))
        XCTAssertThrowsError(try WDAInputProvider.map(x: .nan, y: 1, width: 375, height: 812, size: size))
    }

    @MainActor func testInstalledRunnerRejectsBuildArtifactPaths() throws {
        var target: [String: Any] = ["UseDestinationArtifacts": true,
            "TestHostBundleIdentifier": "example.WDARunner.xctrunner",
            "TestBundleDestinationRelativePath": "__TESTHOST__/PlugIns/WebDriverAgentRunner.xctest"]
        func data(_ target: [String: Any]) throws -> Data {
            try PropertyListSerialization.data(fromPropertyList: ["WebDriverAgentRunner": target], format: .xml, options: 0)
        }
        XCTAssertNoThrow(try WDAController.validateInstalledRunner(data(target)))
        target["TestHostPath"] = "/tmp/old-runner.app"
        XCTAssertThrowsError(try WDAController.validateInstalledRunner(data(target)))
        target.removeValue(forKey: "TestHostPath"); target["UseDestinationArtifacts"] = false
        XCTAssertThrowsError(try WDAController.validateInstalledRunner(data(target)))
    }

    @MainActor func testUnsupportedModifiersDoNotSendKeys() async throws {
        let provider = WDAInputProvider()
        var routes: [String] = [], errors: [String] = []
        provider.request = { route, _ in routes.append(route) }
        provider.onError = { errors.append($0) }
        for modifier in [2, 4096, 65536] {
            provider.send(["action": "key", "key_action": 0, "key_name": "Enter", "meta_state": modifier])
        }
        provider.send(["action": "key", "key_action": 0, "key_name": "Enter", "meta_state": 0])
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(routes, ["keys"])
        XCTAssertEqual(errors.count, 3)
    }

    @MainActor func testDistinctTapsPrecedeTextAndResetCancelsPendingTap() async throws {
        let provider = WDAInputProvider()
        var routes: [String] = []
        provider.screenSize = { CGSize(width: 375, height: 812) }
        provider.request = { route, _ in routes.append(route) }
        func tap(_ x: Int) {
            provider.send(["action": "touch", "touch_action": 0, "pointer_id": 1, "x": x, "y": 100, "screen_width": 375, "screen_height": 812])
            provider.send(["action": "touch", "touch_action": 1, "pointer_id": 1, "x": x, "y": 100])
        }
        tap(20); tap(200)
        provider.send(["action": "text", "text": "中文abc123"])
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(routes, ["tap", "tap", "keys"])
        tap(100); provider.reset()
        try await Task.sleep(for: .milliseconds(350))
        XCTAssertEqual(routes, ["tap", "tap", "keys"])
    }
    @MainActor func testFailedInputDiscardsQueuedActions() async throws {
        let provider = WDAInputProvider()
        var sent: [String] = [], errors: [String] = []
        provider.request = { route, _ in
            sent.append(route)
            try await Task.sleep(for: .milliseconds(30))
            throw WDAError("request timed out")
        }
        provider.onError = { errors.append($0) }
        provider.send(["action": "home"])
        provider.send(["action": "text", "text": "must not reach a different page"])
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(sent, ["pressButton"])
        XCTAssertEqual(errors.count, 1)
        XCTAssertFalse(provider.isExecuting)
    }

    @MainActor func testResetCancelsActiveRequest() async throws {
        let provider = WDAInputProvider()
        var cancelled = false, sent: [String] = []
        provider.request = { route, _ in
            sent.append(route)
            do { try await Task.sleep(for: .seconds(5)) }
            catch { cancelled = true; throw error }
        }
        provider.send(["action": "home"])
        provider.send(["action": "text", "text": "discard"])
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertTrue(provider.isExecuting)
        provider.reset()
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertTrue(cancelled)
        XCTAssertEqual(sent, ["pressButton"])
        XCTAssertFalse(provider.isExecuting)
    }

    @MainActor func testTextBatchingPreservesUnicodeAndKeyBarriers() async throws {
        let provider = WDAInputProvider()
        var sent: [String] = []
        provider.request = { route, body in sent.append((body["value"] as? [String])?.joined() ?? route) }
        provider.send(["action": "text", "text": "abc"])
        provider.send(["action": "text", "text": "中文👨‍👩‍👧"])
        provider.send(["action": "key", "key_action": 0, "key_name": "Backspace"])
        provider.send(["action": "text", "text": String(repeating: "好", count: 70)])
        provider.send(["action": "home"])
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(sent, ["abc中文👨‍👩‍👧", "\u{8}", String(repeating: "好", count: 64), String(repeating: "好", count: 6), "pressButton"])
    }

    @MainActor func testQueuedInputDoesNotDropAtOldLimit() async throws {
        let provider = WDAInputProvider()
        var count = 0
        provider.request = { _, _ in count += 1 }
        for _ in 0..<40 { provider.send(["action": "home"]) }
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(count, 40)
    }

    @MainActor func testScreenSizeCacheInvalidatesOnRotationAndReset() async throws {
        let provider = WDAInputProvider()
        var queries = 0
        var size = CGSize(width: 375, height: 812)
        provider.screenSize = { queries += 1; return size }
        provider.request = { _, _ in }
        func tap() {
            provider.send(["action": "touch", "touch_action": 0, "pointer_id": 1, "x": 20, "y": 100,
                           "screen_width": size.width, "screen_height": size.height])
            provider.send(["action": "touch", "touch_action": 1, "pointer_id": 1, "x": 20, "y": 100])
            provider.send(["action": "home"])
        }
        provider.observeFrame(width: 843, height: 1827)
        tap(); tap()
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(queries, 1)
        size = CGSize(width: 812, height: 375)
        provider.observeFrame(width: 1827, height: 843)
        tap()
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(queries, 2)
        provider.reset(); tap()
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(queries, 3)
    }

}

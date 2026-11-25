import XCTest
import AppKit
@testable import DeskFlowMacHost

final class DesktopServicesTests: XCTestCase {
    @MainActor func testClipboardPersistencePrivacyAndImages() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let board = NSPasteboard(name: .init("DeskFlowTest-" + UUID().uuidString))
        defer { board.releaseGlobally(); try? FileManager.default.removeItem(at: directory) }
        let service = DesktopServices(directory: directory, pasteboard: board)
        let text = "  line one\nline two\n"
        board.clearContents(); board.setString(text, forType: .string)
        service.captureClipboard()
        XCTAssertEqual(service.history(query: "line").first?["text"] as? String, text)
        board.clearContents(); board.setString(text, forType: .string)
        service.captureClipboard()
        XCTAssertEqual(service.history(query: "").count, 1)
        board.clearContents(); board.setString("private password", forType: .string)
        board.setData(Data(), forType: .init("org.nspasteboard.ConcealedType"))
        service.captureClipboard()
        XCTAssertTrue(service.history(query: "private password").isEmpty)
        let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 2, pixelsHigh: 2, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let png = image.representation(using: .png, properties: [:])!
        try service.copyPNG(png)
        service.captureClipboard()
        let records = service.history(query: "")
        XCTAssertEqual(records.first?["type"] as? String, "image")
        XCTAssertNotNil(records.first?["image_data"])
        let restored = DesktopServices(directory: directory, pasteboard: board)
        XCTAssertEqual(restored.history(query: "").count, 2)
        try restored.copyItem(id: records.last!["id"] as! String)
        XCTAssertEqual(board.string(forType: .string), text)
        try restored.clear()
        XCTAssertTrue(restored.history(query: "").isEmpty)
        XCTAssertEqual(board.string(forType: .string), text)
        XCTAssertThrowsError(try restored.copyItem(id: "missing"))
    }

    @MainActor func testHotkeyValidation() throws {
        let command = try GlobalHotkeys.parse("cmd+shift+2")
        let alias = try GlobalHotkeys.parse("command+shift+2")
        XCTAssertEqual(command.0, alias.0)
        XCTAssertEqual(command.1, alias.1)
        XCTAssertThrowsError(try GlobalHotkeys.parse("a"))
        XCTAssertThrowsError(try GlobalHotkeys.parse("cmd+a+b"))
        XCTAssertThrowsError(try GlobalHotkeys.parse("cmd+unknown"))
    }
}

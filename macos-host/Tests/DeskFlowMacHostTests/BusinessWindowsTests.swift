import XCTest
@testable import DeskFlowMacHost

final class BusinessWindowsTests: XCTestCase {
    @MainActor func testRPCIdsAreIsolatedAndClosedTargetsRetired() {
        let routes = WindowRPCRoutes<NSObject>()
        let main = NSObject(), child = NSObject()
        let a = routes.register(target: main, localID: "1")
        let b = routes.register(target: child, localID: "1")
        XCTAssertNotEqual(a, b)
        XCTAssertTrue(routes.take(b)?.0 === child)
        XCTAssertNil(routes.take(b))
        XCTAssertTrue(routes.target(for: a) === main)
        routes.remove(target: main)
        XCTAssertNil(routes.take(a))
        var transient: NSObject? = NSObject()
        let c = routes.register(target: transient!, localID: "2")
        transient = nil
        XCTAssertNil(routes.take(c))
    }

    func testBusinessWindowScopeAndDeviceIsolation() {
        XCTAssertNil(BusinessWindowPolicy.titles["external-screen"])
        XCTAssertTrue(BusinessWindowPolicy.canReuse(type: "submission-records", previous: [:], next: [:]))
        XCTAssertTrue(BusinessWindowPolicy.canReuse(type: "device-logs", previous: ["selected_device_serial":"ios"], next: ["selected_device_serial":"ios"]))
        XCTAssertFalse(BusinessWindowPolicy.canReuse(type: "device-logs", previous: ["selected_device_serial":"ios"], next: ["selected_device_serial":"android"]))
        XCTAssertFalse(BusinessWindowPolicy.canReuse(type: "monitor-report", previous: ["analysis_record_id":"a"], next: ["analysis_record_id":"b"]))
        XCTAssertNil(BusinessWindowPolicy.workflowEvent(["kind":"device-tools-changed", "state": [:]]))
        XCTAssertNil(BusinessWindowPolicy.workflowEvent(["kind":"submission-task-changed"]))
        let event = BusinessWindowPolicy.workflowEvent(["kind":"device-log-records-changed", "device_serial":"ios", "unexpected":true])
        XCTAssertEqual(event?.count, 2)
        XCTAssertEqual(event?["device_serial"] as? String, "ios")
    }

    func testThemeComesFromManifestAndRejectsPathTraversal() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let theme = root.appendingPathComponent("themes/custom")
        try FileManager.default.createDirectory(at: theme, withIntermediateDirectories: true)
        try Data(##"{"window":{"material":"acrylic","background":{"dark":"#123456","light":"#abcdef"}}}"##.utf8).write(to: theme.appendingPathComponent("theme.json"))
        let light = NativeWindowTheme.read(directory: root, config: ["scene_theme":"custom", "theme":"light"])
        XCTAssertEqual(light.material, "acrylic")
        XCTAssertEqual(light.background, "#abcdef")
        XCTAssertEqual(NativeWindowTheme.read(directory: root, config: ["scene_theme":"custom"]).background, "#123456")
        XCTAssertEqual(NativeWindowTheme.read(directory: root, config: ["scene_theme":"../custom"]).material, "opaque")
    }
}

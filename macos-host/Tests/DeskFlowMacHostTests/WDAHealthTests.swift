import XCTest
@testable import DeskFlowMacHost

final class WDAHealthTests: XCTestCase {
    func testStartingAStreamDoesNotCountAsAReceivedFrame() {
        var health = WDAVideoHealth()
        health.begin(at: 100)
        XCTAssertFalse(health.isFresh(at: 100))
        XCTAssertFalse(health.isStale(at: 104.999))
        XCTAssertTrue(health.isStale(at: 105))
    }

    func testSilentDisconnectExpiresEvenWithoutAStreamFailureCallback() {
        var health = WDAVideoHealth()
        health.begin(at: 100)
        health.receive(at: 101)
        XCTAssertTrue(health.isFresh(at: 105.999))
        XCTAssertFalse(health.isFresh(at: 106))
        XCTAssertTrue(health.isStale(at: 106))
    }

    func testContinuingFramesKeepVideoHealthyDuringControlRecovery() {
        var health = WDAVideoHealth()
        health.begin(at: 100)
        for time in stride(from: 100.0, through: 130.0, by: 1) {
            health.receive(at: time)
            XCTAssertTrue(health.isFresh(at: time + 0.5))
            XCTAssertFalse(health.isStale(at: time + 0.5))
        }
    }

    func testRetryRequiresANewFrameAndThenRecovers() {
        var health = WDAVideoHealth()
        health.begin(at: 100)
        health.receive(at: 101)
        health.begin(at: 102)
        XCTAssertFalse(health.isFresh(at: 102))
        XCTAssertTrue(health.isStale(at: 107))
        health.receive(at: 108)
        XCTAssertTrue(health.isFresh(at: 108))
        XCTAssertFalse(health.isStale(at: 108))
    }

    func testStoppedHealthDoesNotRetainThePreviousPhoneFrameOrExpire() {
        var health = WDAVideoHealth()
        health.begin(at: 100)
        health.receive(at: 101)
        health = WDAVideoHealth()
        XCTAssertFalse(health.isFresh(at: 102))
        XCTAssertFalse(health.isStale(at: 200))
        health.begin(at: 201)
        XCTAssertFalse(health.isFresh(at: 201))
        XCTAssertFalse(health.isStale(at: 201))
    }

    @MainActor func testHealthProbesUseShortTimeoutWithoutShorteningGesturesOrSetup() {
        for path in ["/status", "/session/abc/wda/locked", "/session/abc/window/size"] {
            XCTAssertEqual(WDAController.requestTimeout(for: path), 2)
        }
        for path in ["/session", "/session/abc/appium/settings", "/session/abc/wda/dragfromtoforduration"] {
            XCTAssertEqual(WDAController.requestTimeout(for: path), 30)
        }
    }

    @MainActor func testRapidViewReplacementCancelsOldTasksBeforeTheyCanStartUSBWork() async throws {
        let controller = WDAController()
        var events: [[String: Any]] = []
        controller.onEvent = { event, _ in events.append(event) }
        // Remain on the actor through teardown, so no test launches iproxy or a real Runner.
        _ = controller.start(serial: "test-phone-A")
        _ = controller.start(serial: "test-phone-A", reconnect: true)
        controller.stop(preservingRunner: true)
        _ = controller.start(serial: "test-phone-B")
        controller.stop(preservingRunner: true)
        let count = events.count
        try await Task.sleep(for: .milliseconds(600))
        XCTAssertEqual(events.count, count, "Cancelled service/watchdog tasks must not emit into a later view")
        XCTAssertFalse(events.contains { $0["ready"] as? Bool == true })
        XCTAssertFalse(events.contains { $0["input_ready"] as? Bool == true })
        XCTAssertEqual(controller.state(for: "test-phone-B")["active"] as? Bool, false)
        XCTAssertNil(controller.latestFrame)
    }

    @MainActor func testExpiredSigningBlocksUSBAndReportsTheReason() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let serial = "test-phone"
        let bundle = "example.WDARunner.xctrunner"
        let registry = [serial: ["bundle_id": bundle]]
        try JSONEncoder().encode(registry).write(to: directory.appendingPathComponent("devices.json"))
        let expiry = Date().timeIntervalSince1970 - 1
        let record: [String: Any] = ["bundle_id": bundle, "project": directory.path, "expires_at": expiry]
        try JSONSerialization.data(withJSONObject: record).write(to: directory.appendingPathComponent("\(serial).signing.json"))

        let controller = WDAController(signingDirectory: directory)
        for retry in [false, true] {
            let state = controller.start(serial: serial, reconnect: retry)
            XCTAssertEqual(state["phase"] as? String, "signature-expired")
            XCTAssertEqual(state["active"] as? Bool, false)
            XCTAssertEqual(state["control_port"] as? Int, 0)
            XCTAssertTrue((state["error"] as? String)?.contains("已过期") == true)
        }
        XCTAssertEqual(WDASigning.upcomingExpirations(in: directory, now: Date(timeIntervalSince1970: expiry - 86_401)), [:])
        XCTAssertEqual(WDASigning.upcomingExpirations(in: directory, now: Date(timeIntervalSince1970: expiry - 86_400)), [serial: expiry])
        XCTAssertEqual(WDASigning.upcomingExpirations(in: directory, now: Date(timeIntervalSince1970: expiry)), [:])
    }

    @MainActor func testIndependentForwardersReserveUniquePortsBeforeEitherProcessBinds() throws {
        let first = try WDAController.reservePort(preferred: 18100)
        defer { WDAController.releasePort(first) }
        let second = try WDAController.reservePort(preferred: 18100)
        defer { WDAController.releasePort(second) }
        let third = try WDAController.reservePort(preferred: first)
        defer { WDAController.releasePort(third) }
        XCTAssertEqual(Set([first, second, third]).count, 3)
    }
}

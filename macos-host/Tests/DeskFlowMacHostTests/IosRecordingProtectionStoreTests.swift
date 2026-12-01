import XCTest
@testable import DeskFlowMacHost

final class IosRecordingProtectionStoreTests: XCTestCase {
    @MainActor private func fixture(_ body: (IosRecordingProtectionStore, URL, String) throws -> Void) throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let store = IosRecordingProtectionStore(directory: root)
        let path = root.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4").path
        try store.beginCapture(path: path, serial: "iphone-a")
        try Data("test recording".utf8).write(to: URL(fileURLWithPath: path))
        try body(store, root, path)
    }

    private func reply(_ id: String = "job-a", status: String = "completed", bug: Any = 123,
                       action: String = "create_bug", ok: Bool = true,
                       receipts: [[String: Any]] = [["fileName": "clip.mp4", "attached": true], ["fileName": "log.txt", "attached": true]]) throws -> String {
        let response: [String: Any] = ["ok": ok, "result": ["ok": true, "submissionId": id,
            "status": status, "outcome": ["action": action, "bugId": bug, "attachments": receipts]]]
        return String(decoding: try JSONSerialization.data(withJSONObject: response), as: UTF8.self)
    }

    @MainActor private func submit(_ store: IosRecordingProtectionStore, _ path: String, request: String = "rpc-a") throws {
        try store.beginSubmission(requestID: request, serial: "iphone-a", sessionPath: "log-a", videoPath: path,
                                  expectedAttachmentNames: ["clip.mp4", "log.txt"])
    }

    @MainActor func testCollectingCannotBeDiscardedEvenAfterRestart() throws {
        try fixture { store, root, path in
            XCTAssertFalse(try store.discard(path: path))
            XCTAssertFalse(try IosRecordingProtectionStore(directory: root).cleanup(path: path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testStoppedUnsubmittedNeedsExplicitDiscard() throws {
        try fixture { store, _, path in
            try store.finishCapture(path: path)
            XCTAssertFalse(try store.cleanup(path: path))
            XCTAssertTrue(try store.discard(path: path))
            XCTAssertFalse(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testUnknownSubmissionSurvivesDiscardAndRestart() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            XCTAssertFalse(try store.discard(path: path))
            let recovered = IosRecordingProtectionStore(directory: root)
            XCTAssertFalse(try recovered.cleanup(path: path))
            // No association was received for this lost response; never guess one.
            try recovered.observe(responseJSON: reply(), expectedSubmissionID: "job-a")
            XCTAssertFalse(try recovered.cleanup(path: path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testVerifiedMatchingSuccessReleasesAfterRestart() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            try store.observe(responseJSON: reply(status: "awaiting_confirmation", action: "analyze"), requestID: "rpc-a")
            let recovered = IosRecordingProtectionStore(directory: root)
            XCTAssertFalse(try recovered.cleanup(path: path))
            try recovered.observe(responseJSON: reply(), expectedSubmissionID: "job-a")
            XCTAssertTrue(FileManager.default.fileExists(atPath: path), "Success must not itself delete")
            XCTAssertTrue(try IosRecordingProtectionStore(directory: root).cleanup(path: path))
        }
    }

    @MainActor func testSuccessNeverReleasesActiveCapture() throws {
        try fixture { store, _, path in
            try submit(store, path)
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            XCTAssertFalse(try store.discard(path: path))
            try store.finishCapture(path: path)
            XCTAssertTrue(try store.cleanup(path: path))
        }
    }

    @MainActor func testEveryAttemptMustBeResolved() throws {
        try fixture { store, _, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            try submit(store, path, request: "rpc-b")
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            XCTAssertFalse(try store.discard(path: path))
            try store.observe(responseJSON: reply("job-b"), requestID: "rpc-b")
            XCTAssertTrue(try store.cleanup(path: path))
        }
    }

    @MainActor func testInvalidOrContradictoryEvidenceKeepsProtection() throws {
        try fixture { store, _, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            let invalid = try [reply(bug: 0), reply(bug: -1), reply(bug: true), reply(bug: 1.5),
                reply(bug: "bad"), reply(bug: "9007199254740992"), reply(status: "failed"),
                reply(status: "expired"), reply(status: "processing"), reply(status: "unknown"), reply(status: ""), reply(action: "analyze"), reply(ok: false)]
            for response in invalid {
                try store.observe(responseJSON: response, requestID: "rpc-a")
                XCTAssertFalse(try store.cleanup(path: path), response)
            }
            try store.observe(responseJSON: "{\"ok\":true,\"result\":{\"ok\":true}}", requestID: "rpc-a")
            try store.observe(responseJSON: reply("wrong-job"), expectedSubmissionID: "job-a")
            XCTAssertFalse(try store.discard(path: path))
        }
    }

    @MainActor func testNestedWorkerEvidenceRequiresConsistentIdentityAndStatus() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            let invalid = [
                #"{"ok":true,"result":{"ok":true,"submission_id":"job-b","submission":{"submissionId":"job-a","status":"completed","outcome":{"action":"create_bug","bugId":123}}}}"#,
                #"{"ok":true,"result":{"ok":true,"submission_id":"job-a","analysis_status":"failed","submission":{"submissionId":"job-a","status":"completed","outcome":{"action":"create_bug","bugId":123}}}}"#,
                #"{"ok":true,"result":{"ok":true,"submission_id":"job-a","status":" FAILED ","outcome":{"action":"create_bug","bugId":123}}}"#,
                #"{"ok":true,"result":{"ok":true,"submission_id":"job-a","status":"completed","error_code":"UNKNOWN","outcome":{"action":"create_bug","bugId":123}}}"#
            ]
            for response in invalid {
                try store.observe(responseJSON: response, requestID: "rpc-a")
                XCTAssertFalse(try store.discard(path: path), response)
            }
            let success = #"{"ok":true,"result":{"ok":true,"submission_id":"job-a","submission":{"submissionId":"job-a","status":"completed","outcome":{"action":"create_bug","bugId":"123","attachments":[{"fileName":"clip.mp4","attached":true},{"fileName":"log.txt","attached":true}]}}}}"#
            try store.observe(responseJSON: success, requestID: "rpc-a")
            XCTAssertTrue(try IosRecordingProtectionStore(directory: root).cleanup(path: path))
        }
    }

    @MainActor func testDeviceAndSessionIsolation() throws {
        try fixture { store, _, path in
            try store.bindSession(path: path, serial: "iphone-a", sessionPath: "log-a")
            XCTAssertThrowsError(try store.bindSession(path: path, serial: "iphone-b", sessionPath: "log-a"))
            XCTAssertThrowsError(try store.beginSubmission(requestID: "x", serial: "iphone-b", sessionPath: "log-a", videoPath: path))
            XCTAssertThrowsError(try store.beginSubmission(requestID: "x", serial: "iphone-a", sessionPath: "log-b", videoPath: path))
            // The same log name on another device cannot pin or release this video.
            try store.beginSubmission(requestID: "b", serial: "iphone-b", sessionPath: "log-a", videoPath: "")
            try store.finishCapture(path: path)
            XCTAssertTrue(try store.discard(path: path))
        }
    }

    @MainActor func testSessionLookupProtectsWhenVideoArgumentMissing() throws {
        try fixture { store, _, path in
            try store.bindSession(path: path, serial: "iphone-a", sessionPath: "log-a")
            try store.finishCapture(path: path)
            try store.beginSubmission(requestID: "a", serial: "iphone-a", sessionPath: "log-a", videoPath: "")
            XCTAssertFalse(try store.discard(path: path))
        }
    }

    @MainActor func testCorruptLedgerFailsClosedWithoutOverwriting() throws {
        try fixture { store, root, path in
            let ledger = root.appendingPathComponent("ios-recording-protection.json")
            let corrupt = Data("broken ledger".utf8)
            try corrupt.write(to: ledger)
            XCTAssertThrowsError(try store.finishCapture(path: path))
            XCTAssertThrowsError(try store.discard(path: path))
            XCTAssertThrowsError(try submit(store, path))
            XCTAssertEqual(try Data(contentsOf: ledger), corrupt)
            XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testPersistenceFailureBlocksRelease() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            let ledger = root.appendingPathComponent("ios-recording-protection.json")
            try FileManager.default.removeItem(at: ledger)
            try FileManager.default.createDirectory(at: ledger, withIntermediateDirectories: false)
            XCTAssertThrowsError(try store.discard(path: path))
            XCTAssertThrowsError(try submit(store, path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testMultipleStoreInstancesDoNotLosePins() throws {
        try fixture { store, root, path in
            let second = IosRecordingProtectionStore(directory: root)
            try store.finishCapture(path: path)
            try submit(second, path)
            XCTAssertFalse(try store.discard(path: path))
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            XCTAssertTrue(try second.cleanup(path: path))
        }
    }

    @MainActor func testOnlyRegisteredRegularFilesInsideRootCanBeDeleted() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            let unregistered = root.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4").path
            try Data("untouched".utf8).write(to: URL(fileURLWithPath: unregistered))
            XCTAssertFalse(try store.cleanup(path: unregistered))
            XCTAssertThrowsError(try store.cleanup(path: root.path + "/../" + URL(fileURLWithPath: path).lastPathComponent))
            try FileManager.default.removeItem(atPath: path)
            try FileManager.default.createSymbolicLink(atPath: path, withDestinationPath: unregistered)
            XCTAssertThrowsError(try store.discard(path: path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: unregistered))
            try FileManager.default.removeItem(atPath: path)
            try FileManager.default.createDirectory(atPath: path, withIntermediateDirectories: false)
            XCTAssertFalse(try store.discard(path: path), "Never recursively delete a directory")
        }
    }

    @MainActor func testExistingRegistrationCannotResetSubmissionPins() throws {
        try fixture { store, _, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            XCTAssertThrowsError(try store.beginCapture(path: path, serial: "iphone-a"))
            XCTAssertFalse(try store.discard(path: path))
        }
    }
    @MainActor private func segment(_ store: IosRecordingProtectionStore, group: String,
                                    start: Double, end: Double? = nil, serial: String = "iphone-a") throws -> String {
        let path = store.directory.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4").path
        try store.beginCapture(path: path, serial: serial, captureID: group, startSecond: start)
        try Data("segment".utf8).write(to: URL(fileURLWithPath: path))
        if let end { try store.finishCapture(path: path, endSecond: end) }
        return path
    }

    @MainActor func testRollingExpiresOnlyCompletedSegmentsOutsideWindow() throws {
        try fixture { store, _, _ in
            let old = try segment(store, group: "rolling", start: 0, end: 30)
            let recent = try segment(store, group: "rolling", start: 30, end: 60)
            let active = try segment(store, group: "rolling", start: 60)
            XCTAssertTrue(try store.expireSegment(path: old, beforeSecond: 60))
            XCTAssertFalse(try store.expireSegment(path: recent, beforeSecond: 60))
            XCTAssertFalse(try store.expireSegment(path: active, beforeSecond: 1000))
            XCTAssertTrue(FileManager.default.fileExists(atPath: recent))
            XCTAssertTrue(FileManager.default.fileExists(atPath: active))
        }
    }

    @MainActor func testAnchorSurvivesRestartAndProtectsFutureSegments() throws {
        try fixture { store, root, _ in
            let old = try segment(store, group: "rolling", start: 0, end: 30)
            let anchored = try segment(store, group: "rolling", start: 60, end: 90)
            let active = try segment(store, group: "rolling", start: 90)
            try store.markAnchor(captureID: "rolling", second: 110, before: 60, after: 30)
            let recovered = IosRecordingProtectionStore(directory: root)
            try recovered.finishCapture(path: active, endSecond: 120)
            let future = try segment(recovered, group: "rolling", start: 120, end: 150)
            let later = try segment(recovered, group: "rolling", start: 150, end: 180)
            XCTAssertTrue(try recovered.expireSegment(path: old, beforeSecond: 1000))
            for path in [anchored, active, future] {
                XCTAssertFalse(try recovered.expireSegment(path: path, beforeSecond: 1000))
                XCTAssertTrue(FileManager.default.fileExists(atPath: path))
            }
            XCTAssertTrue(try recovered.expireSegment(path: later, beforeSecond: 1000))
        }
    }

    @MainActor func testNewSegmentsInheritSessionAndUnknownSubmissionProtection() throws {
        try fixture { store, root, _ in
            let first = try segment(store, group: "rolling", start: 0, end: 30)
            try store.bindSession(path: first, serial: "iphone-a", sessionPath: "log-a")
            try submit(store, first)
            let next = try segment(store, group: "rolling", start: 30, end: 60)
            let otherDevice = try segment(store, group: "other", start: 0, end: 30, serial: "iphone-b")
            let recovered = IosRecordingProtectionStore(directory: root)
            for path in [first, next] {
                XCTAssertFalse(try recovered.expireSegment(path: path, beforeSecond: 1000))
                XCTAssertFalse(try recovered.discard(path: path))
            }
            XCTAssertTrue(try recovered.expireSegment(path: otherDevice, beforeSecond: 1000))
            try recovered.observe(responseJSON: reply(), requestID: "rpc-a")
            for path in [first, next] { XCTAssertTrue(try recovered.cleanup(path: path)) }
        }
    }

    @MainActor func testFirstCaptureCreatesMissingDirectory() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let store = IosRecordingProtectionStore(directory: root)
        let path = store.directory.appendingPathComponent("ios_monitor_\(UUID().uuidString).mp4").path
        try store.beginCapture(path: path, serial: "iphone-a")
        XCTAssertTrue(FileManager.default.fileExists(atPath: store.directory.path))
    }

    @MainActor func testMissingManifestNeverReleasesOriginalDespiteReceipts() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            // Actual host bridge has no trusted manifest of the worker's cropped files.
            try store.beginSubmission(requestID: "rpc-a", serial: "iphone-a", sessionPath: "log-a", videoPath: path)
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            XCTAssertFalse(try IosRecordingProtectionStore(directory: root).discard(path: path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        }
    }

    @MainActor func testIncompleteOrInvalidAttachmentReceiptsKeepOriginalPinned() throws {
        try fixture { store, root, path in
            try store.finishCapture(path: path)
            try submit(store, path)
            let invalid: [[[String: Any]]] = [
                [], [["fileName": "clip.mp4", "attached": true]],
                [["fileName": "clip.mp4", "attached": true], ["fileName": "log.txt", "attached": false]],
                [["fileName": "clip.mp4", "attached": true], ["fileName": "other.txt", "attached": true]],
                [["fileName": "clip.mp4", "attached": true], ["fileName": "log.txt", "attached": 1]],
                [["fileName": "clip.mp4", "attached": true], ["fileName": "clip.mp4", "attached": true]]
            ]
            for receipts in invalid {
                try store.observe(responseJSON: reply(receipts: receipts), requestID: "rpc-a")
                XCTAssertFalse(try IosRecordingProtectionStore(directory: root).discard(path: path))
            }
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            XCTAssertTrue(try IosRecordingProtectionStore(directory: root).cleanup(path: path))
        }
    }

    @MainActor func testAnchorAndSubmissionGuardsBothApply() throws {
        try fixture { store, root, _ in
            let path = try segment(store, group: "anchor-submit", start: 0, end: 30)
            try store.markAnchor(captureID: "anchor-submit", second: 15, before: 10, after: 10)
            try submit(store, path)
            try store.observe(responseJSON: reply(), requestID: "rpc-a")
            let recovered = IosRecordingProtectionStore(directory: root)
            XCTAssertFalse(try recovered.cleanup(path: path), "Success alone cannot drop an anchor")
            XCTAssertFalse(try recovered.expireSegment(path: path, beforeSecond: 1000))
            try submit(recovered, path, request: "rpc-b")
            XCTAssertFalse(try recovered.discard(path: path), "Discard cannot bypass unresolved submission")
            try recovered.observe(responseJSON: reply("job-b"), requestID: "rpc-b")
            XCTAssertTrue(try recovered.discard(path: path))
        }
    }

}

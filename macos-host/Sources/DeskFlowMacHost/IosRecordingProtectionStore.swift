import Foundation
import CoreFoundation
import Darwin

/// Host-owned iOS videos only. Unknown outcomes and interrupted captures stay pinned
/// across launches. This is deliberately not a general attachment/task store.
@MainActor
final class IosRecordingProtectionStore {
    struct Attempt: Codable {
        var submissionID: String?
        var bugID: Int?
        var expectedAttachmentNames: [String]?
        var attachmentsVerified: Bool?
    }
    struct Record: Codable {
        let serial: String
        var sessionPath = ""
        var collecting = true
        var discarded = false
        var attempts: [String: Attempt] = [:]
        var captureID: String?
        var startSecond: Double?
        var endSecond: Double?
        var anchorProtected: Bool?
    }
    struct Anchor: Codable {
        let start: Double
        let end: Double
    }
    private struct Ledger: Codable {
        var version = 1
        var records: [String: Record] = [:]
        var anchors: [String: [Anchor]]?
    }
    enum ProtectionError: Error {
        case invalidPath, invalidIdentity, unavailable, unsupportedVersion
    }
    let directory: URL
    private let ledgerURL: URL

    init(directory: URL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/DeskFlow/DeviceTools")) {
        self.directory = directory.standardizedFileURL.resolvingSymlinksInPath()
        ledgerURL = self.directory.appendingPathComponent("ios-recording-protection.json")
    }

    // Reload under an OS lock: two host instances must not overwrite each other's pins.
    // A corrupt/unreadable ledger fails closed; never replace it with an empty one.
    private func transaction<T>(persist: Bool = true, _ body: (inout Ledger) throws -> T) throws -> T {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let lockURL = directory.appendingPathComponent("ios-recording-protection.lock")
        let fd = open(lockURL.path, O_CREAT | O_RDWR | O_NOFOLLOW, S_IRUSR | S_IWUSR)
        guard fd >= 0 else { throw ProtectionError.unavailable }
        defer { close(fd) }
        guard flock(fd, LOCK_EX) == 0 else { throw ProtectionError.unavailable }
        defer { flock(fd, LOCK_UN) }
        var ledger: Ledger
        do { ledger = try JSONDecoder().decode(Ledger.self, from: Data(contentsOf: ledgerURL)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { ledger = Ledger() }
        guard ledger.version == 1 else { throw ProtectionError.unsupportedVersion }
        let result = try body(&ledger)
        if persist { try JSONEncoder().encode(ledger).write(to: ledgerURL, options: .atomic) }
        return result
    }

    private func key(_ path: String) throws -> String {
        let url = URL(fileURLWithPath: path).standardizedFileURL
        let canonical = url.resolvingSymlinksInPath()
        let name = url.deletingPathExtension().lastPathComponent
        guard url.path == canonical.path, url.deletingLastPathComponent().path == directory.path,
              url.pathExtension == "mp4", name.hasPrefix("ios_monitor_"),
              UUID(uuidString: String(name.dropFirst("ios_monitor_".count))) != nil else {
            throw ProtectionError.invalidPath
        }
        return url.path
    }

    func beginCapture(path: String, serial: String, captureID: String? = nil, startSecond: Double? = nil) throws {
        let path = try key(path)
        guard !serial.isEmpty else { throw ProtectionError.invalidIdentity }
        try transaction { ledger in
            guard ledger.records[path] == nil else { throw ProtectionError.invalidIdentity }
            var record = Record(serial: serial)
            record.captureID = captureID
            record.startSecond = startSecond
            if let captureID {
                let related = ledger.records.values.filter { $0.captureID == captureID && $0.serial == serial }
                record.sessionPath = related.first(where: { !$0.sessionPath.isEmpty })?.sessionPath ?? ""
                for previous in related {
                    record.attempts.merge(previous.attempts) { current, _ in current }
                }
            }
            ledger.records[path] = record
        }
    }

    func finishCapture(path: String, endSecond: Double? = nil) throws {
        let path = try key(path)
        try transaction { ledger in
            guard ledger.records[path] != nil else { throw ProtectionError.invalidIdentity }
            ledger.records[path]?.collecting = false
            ledger.records[path]?.endSecond = endSecond
            if let record = ledger.records[path], let captureID = record.captureID,
               let start = record.startSecond, let end = endSecond {
                ledger.records[path]?.anchorProtected = (ledger.anchors?[captureID] ?? []).contains {
                    start <= $0.end && end >= $0.start
                }
            }
        }
    }

    func bindSession(path: String, serial: String, sessionPath: String) throws {
        let path = try key(path)
        guard !sessionPath.isEmpty else { return }
        try transaction { ledger in
            guard var record = ledger.records[path], record.serial == serial,
                  record.sessionPath.isEmpty || record.sessionPath == sessionPath else {
                throw ProtectionError.invalidIdentity
            }
            record.sessionPath = sessionPath
            ledger.records[path] = record
            if let captureID = record.captureID {
                for key in Array(ledger.records.keys) where ledger.records[key]?.captureID == captureID {
                    guard ledger.records[key]?.serial == serial,
                          ledger.records[key]?.sessionPath.isEmpty == true || ledger.records[key]?.sessionPath == sessionPath else {
                        throw ProtectionError.invalidIdentity
                    }
                    ledger.records[key]?.sessionPath = sessionPath
                }
            }
        }
    }

    /// Must commit before forwarding the submission RPC. A lost response leaves this pin intact.
    func beginSubmission(requestID: String, serial: String, sessionPath: String, videoPath: String, expectedAttachmentNames: [String]? = nil) throws {
        try transaction { ledger in
            var paths = ledger.records.filter {
                $0.value.serial == serial && !sessionPath.isEmpty && $0.value.sessionPath == sessionPath
            }.map(\.key)
            if !videoPath.isEmpty {
                let path = try key(videoPath)
                guard let record = ledger.records[path], record.serial == serial,
                      record.sessionPath.isEmpty || record.sessionPath == sessionPath else {
                    throw ProtectionError.invalidIdentity
                }
                paths.append(path)
            }
            for path in Set(paths) {
                guard ledger.records[path]?.attempts[requestID] == nil else { continue }
                ledger.records[path]?.attempts[requestID] = Attempt(expectedAttachmentNames: expectedAttachmentNames)
            }
        }
    }

    /// Only called for responses to host-forwarded submission/status/confirmation RPCs.
    /// Generic ok:true, a preview, an error, or a bare bug ID are not creation evidence.
    func observe(responseJSON: String, requestID: String? = nil, expectedSubmissionID: String? = nil) throws {
        guard let data = responseJSON.data(using: .utf8),
              let envelope = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              envelope["ok"] as? Bool == true,
              let result = envelope["result"] as? [String: Any] else { return }
        let response = result["submission"] as? [String: Any] ?? result
        let submissionID = response["submissionId"] as? String ?? response["submission_id"] as? String
            ?? result["submission_id"] as? String ?? ""
        guard !submissionID.isEmpty,
              expectedSubmissionID == nil || expectedSubmissionID == submissionID else { return }
        // The worker adds submission_id alongside the server payload. Conflicting
        // identities or failure states must never become evidence for another task.
        let identities = [result["submission_id"], result["submissionId"],
                          response["submission_id"], response["submissionId"]].compactMap { $0 as? String }
        guard identities.allSatisfy({ $0 == submissionID }) else { return }
        let states = [result["analysis_status"], result["status"], response["status"]]
            .compactMap { $0 as? String }.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
        let status = (response["status"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let outcome = response["outcome"] as? [String: Any]
        let rawBugID = outcome?["bugId"]
        let bugID: Int? = (rawBugID as? String).flatMap(Int.init)
            ?? (rawBugID as? NSNumber).flatMap { number in
                guard CFGetTypeID(number) != CFBooleanGetTypeID(),
                      number.doubleValue > 0, number.doubleValue <= 9_007_199_254_740_991,
                      number.doubleValue.rounded() == number.doubleValue else { return nil }
                return number.intValue
            }
        let verified = result["ok"] as? Bool != false && response["ok"] as? Bool != false
            && ["analyzed", "completed"].contains(status)
            && states.allSatisfy { ["analyzed", "completed"].contains($0) }
            && outcome?["action"] as? String == "create_bug"
            && (bugID ?? 0) > 0 && (bugID ?? 0) <= 9_007_199_254_740_991
            && result["error_code"] == nil && response["error_code"] == nil
            && result["errorCode"] == nil && response["errorCode"] == nil
            && result["error"] == nil && response["error"] == nil
        try transaction { ledger in
            for path in Array(ledger.records.keys) {
                guard var record = ledger.records[path] else { continue }
                for token in Array(record.attempts.keys) {
                    guard var attempt = record.attempts[token] else { continue }
                    if token == requestID && attempt.submissionID == nil { attempt.submissionID = submissionID }
                    if attempt.submissionID == submissionID && verified {
                        attempt.bugID = bugID
                        // The host does not know the worker's final cropped/uploaded file
                        // manifest yet. Missing manifests (including old ledgers) stay pinned.
                        if let expected = attempt.expectedAttachmentNames, !expected.isEmpty,
                           expected.allSatisfy({ !$0.isEmpty }),
                           var receipts = outcome?["attachments"] as? [[String: Any]] {
                            var complete = true
                            for name in expected {
                                guard let index = receipts.firstIndex(where: {
                                    guard $0["fileName"] as? String == name,
                                          let attached = $0["attached"] as? NSNumber else { return false }
                                    return CFGetTypeID(attached) == CFBooleanGetTypeID() && attached.boolValue
                                }) else { complete = false; break }
                                receipts.remove(at: index)
                            }
                            if complete { attempt.attachmentsVerified = true }
                        }
                    }
                    record.attempts[token] = attempt
                }
                ledger.records[path] = record
            }
        }
    }

    /// Anchors are durable and also apply to segments finalized after the mark.
    func markAnchor(captureID: String, second: Double, before: Double, after: Double) throws {
        guard second.isFinite, second >= 0, before.isFinite, before >= 0, after.isFinite, after >= 0 else {
            throw ProtectionError.invalidIdentity
        }
        try transaction { ledger in
            guard ledger.records.values.contains(where: { $0.captureID == captureID }) else {
                throw ProtectionError.invalidIdentity
            }
            let anchor = Anchor(start: max(0, second - before), end: second + after)
            if ledger.anchors == nil { ledger.anchors = [:] }
            ledger.anchors?[captureID, default: []].append(anchor)
            for path in Array(ledger.records.keys) {
                guard let record = ledger.records[path], record.captureID == captureID,
                      let start = record.startSecond, start <= anchor.end,
                      (record.endSecond ?? .infinity) >= anchor.start else { continue }
                ledger.records[path]?.anchorProtected = true
            }
        }
    }

    /// Only expired rolling segments are disposable without an explicit discard.
    /// Pending submissions, anchors and all open writers always win over retention.
    func expireSegment(path: String, beforeSecond: Double) throws -> Bool {
        let path = try key(path)
        return try transaction(persist: false) { ledger in
            guard let record = ledger.records[path], record.captureID != nil,
                  !record.collecting, record.attempts.isEmpty, record.anchorProtected != true,
                  let end = record.endSecond, end < beforeSecond else { return false }
            return try removeRegularFile(path)
        }
    }

    private func removeRegularFile(_ path: String) throws -> Bool {
        guard FileManager.default.fileExists(atPath: path) else { return false }
        let attributes = try FileManager.default.attributesOfItem(atPath: path)
        guard attributes[.type] as? FileAttributeType == .typeRegular,
              (attributes[.referenceCount] as? NSNumber)?.intValue == 1 else { return false }
        try FileManager.default.removeItem(atPath: path)
        return true
    }

    func discard(path: String) throws -> Bool {
        let path = try key(path)
        try transaction { ledger in
            guard ledger.records[path] != nil else { throw ProtectionError.invalidIdentity }
            ledger.records[path]?.discarded = true
        }
        return try cleanup(path: path)
    }

    /// No recursive deletion and no automatic TTL. Success only makes a video eligible;
    /// an explicit discard/cleanup still has to call this gate.
    func cleanup(path: String) throws -> Bool {
        let path = try key(path)
        // Eligibility is already durable. Do not rewrite the ledger after deleting
        // a file, which could report a save failure after the deletion succeeded.
        return try transaction(persist: false) { ledger in
            guard let record = ledger.records[path], !record.collecting,
                  record.anchorProtected != true || record.discarded else { return false }
            guard record.attempts.isEmpty ? record.discarded :
                    record.attempts.values.allSatisfy({ ($0.bugID ?? 0) > 0 && $0.attachmentsVerified == true }) else { return false }
            // Keep the tombstone so delayed responses cannot recreate an unprotected record.
            return try removeRegularFile(path)
        }
    }
}

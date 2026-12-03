import Foundation

struct WDASigning: Decodable {
    let bundle_id: String
    let project: String
    let expires_at: TimeInterval

    static func load(serial: String, directory: URL) -> Self? {
        guard let bundle = devices(in: directory)[serial]?["bundle_id"] else { return nil }
        return load(serial: serial, bundle: bundle, directory: directory)
    }

    private static func devices(in directory: URL) -> [String: [String: String]] {
        guard let registry = try? Data(contentsOf: directory.appendingPathComponent("devices.json")) else { return [:] }
        return (try? JSONDecoder().decode([String: [String: String]].self, from: registry)) ?? [:]
    }

    private static func load(serial: String, bundle: String, directory: URL) -> Self? {
        guard !serial.isEmpty, serial.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }),
              let data = try? Data(contentsOf: directory.appendingPathComponent("\(serial).signing.json")),
              let signing = try? JSONDecoder().decode(Self.self, from: data),
              signing.bundle_id == bundle else { return nil }
        return signing
    }

    static func upcomingExpirations(in directory: URL, now: Date) -> [String: TimeInterval] {
        devices(in: directory).reduce(into: [:]) { result, device in
            guard let bundle = device.value["bundle_id"],
                  let signing = load(serial: device.key, bundle: bundle, directory: directory),
                  signing.status(at: now) == "expiring" else { return }
            result[device.key] = signing.expires_at
        }
    }

    private func status(at now: Date) -> String {
        let remaining = expires_at - now.timeIntervalSince1970
        return remaining <= 0 ? "expired" : remaining <= 86_400 ? "expiring" : "valid"
    }

    func state(at now: Date) -> [String: Any] {
        let remaining = max(0, ceil(expires_at - now.timeIntervalSince1970))
        return ["expires_at": expires_at, "remaining_seconds": remaining,
                "status": status(at: now),
                "can_renew": FileManager.default.fileExists(atPath: project)]
    }

    static func renew(serial: String, directory: URL) async throws {
        guard let script = Bundle.main.url(forResource: "renew_wda", withExtension: "py") else {
            throw WDAError("当前应用未包含 WDA 签名更新工具")
        }
        let url = directory.appendingPathComponent("renew-\(serial).log")
        try Data().write(to: url)
        let log = try FileHandle(forWritingTo: url)
        defer { try? log.close() }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        process.arguments = ["-u", script.path, "--udid", serial]
        process.standardOutput = log
        process.standardError = log
        let status: Int32 = try await withCheckedThrowingContinuation { continuation in
            process.terminationHandler = { continuation.resume(returning: $0.terminationStatus) }
            do { try process.run() } catch { continuation.resume(throwing: error) }
        }
        guard status == 0 else {
            let detail = lastLogText(at: url).split(whereSeparator: \.isNewline).last.map(String.init)
            throw WDAError(detail ?? "WDA 签名更新失败，请查看 \(url.lastPathComponent)")
        }
    }

    static func lastLogText(at url: URL, after offset: UInt64 = 0) -> String {
        guard let file = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? file.close() }
        guard let end = try? file.seekToEnd(), end > offset,
              (try? file.seek(toOffset: max(offset, end - min(end, 65_536)))) != nil,
              let data = try? file.readToEnd() else { return "" }
        return String(decoding: data, as: UTF8.self)
    }
}

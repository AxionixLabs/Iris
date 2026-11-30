import Foundation
import ImageIO

/// Bounded incremental JPEG extraction. The WDA multipart stream uses JPEG SOI/EOI markers.
struct WDAJPEGParser {
    private var buffer = Data()
    mutating func append(_ data: Data) -> [Data] {
        buffer.append(data)
        var frames: [Data] = []
        let start = Data([0xff, 0xd8]), end = Data([0xff, 0xd9])
        while let a = buffer.range(of: start), let b = buffer.range(of: end, in: a.upperBound..<buffer.endIndex) {
            frames.append(Data(buffer[a.lowerBound..<b.upperBound]))
            buffer.removeSubrange(buffer.startIndex..<b.upperBound)
        }
        if buffer.count > 12 * 1024 * 1024 { buffer.removeAll(keepingCapacity: false) }
        return frames
    }
}

final class WDAMjpegStream: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    var onFrame: (@Sendable (Data) -> Void)?
    var onFailure: (@Sendable (String) -> Void)?
    private var parser = WDAJPEGParser()
    private var session: URLSession?
    private var task: URLSessionDataTask?
    func start(port: Int) {
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 86400
        let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
        session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
        task = session?.dataTask(with: URL(string: "http://127.0.0.1:\(port)/")!)
        task?.resume()
    }
    static func accepts(_ response: URLResponse) -> Bool {
        if let http = response as? HTTPURLResponse, http.statusCode != 200 { return false }
        let mime = response.mimeType?.lowercased()
        return mime == "multipart/x-mixed-replace" || mime == "image/jpeg"
    }
    func stop() { task?.cancel(); session?.invalidateAndCancel(); task = nil; session = nil }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        // Foundation unwraps multipart/x-mixed-replace and also calls this for
        // each image/jpeg part. Rejecting those responses cancels a healthy stream.
        guard Self.accepts(response) else {
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            onFailure?("WDA 视频响应无效（HTTP \(status)，\(response.mimeType ?? "unknown")）")
            completionHandler(.cancel); return
        }
        completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        // Keep only the newest complete frame in this network packet.
        if let frame = parser.append(data).last { onFrame?(frame) }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if (error as NSError?)?.code != NSURLErrorCancelled {
            onFailure?(error?.localizedDescription ?? "WDA 视频流已结束")
        }
    }
}

/// Preparation happens on the stream delegate queue, never on AppKit's main actor.
struct WDAVideoFrame: Sendable {
    let jpeg: Data
    let base64: String
    let width: Int, height: Int
    let receivedAt: TimeInterval
    let preparedMs: Double

    init?(_ jpeg: Data) {
        receivedAt = Date().timeIntervalSince1970
        let started = ProcessInfo.processInfo.systemUptime
        guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = properties[kCGImagePropertyPixelWidth] as? Int,
              let h = properties[kCGImagePropertyPixelHeight] as? Int else { return nil }
        self.jpeg = jpeg; width = w; height = h
        base64 = jpeg.base64EncodedString()
        preparedMs = (ProcessInfo.processInfo.systemUptime - started) * 1000
    }
}

/// One pending main-actor notification and one latest frame, even if WebKit is busy.
final class WDALatestFrame: @unchecked Sendable {
    private let lock = NSLock()
    private var latest: WDAVideoFrame?
    func offer(_ frame: WDAVideoFrame) -> Bool {
        lock.lock(); defer { lock.unlock() }
        let needsNotification = latest == nil
        latest = frame
        return needsNotification
    }
    func take() -> WDAVideoFrame? {
        lock.lock(); defer { lock.unlock() }
        defer { latest = nil }
        return latest
    }
}

import Foundation
import Darwin

/// All operations and callbacks run on the owner's serial queue. The dispatch
/// source owns the descriptor until its cancellation handler has finished.
final class WorkerSocket: @unchecked Sendable {
    private let queue: DispatchQueue
    private let descriptor: Int32
    private let source: DispatchSourceRead
    private var closed = false
    private let receive: (Data) -> Void
    private let failure: (String, String) -> Void

    /// Takes ownership of descriptor, including when initialization fails.
    init(descriptor: Int32, queue: DispatchQueue,
         receive: @escaping (Data) -> Void,
         failure: @escaping (String, String) -> Void) throws {
        dispatchPrecondition(condition: .onQueue(queue))
        var noSignal: Int32 = 1
        guard setsockopt(descriptor, SOL_SOCKET, SO_NOSIGPIPE, &noSignal,
                         socklen_t(MemoryLayout.size(ofValue: noSignal))) == 0 else {
            let error = POSIXError(.init(rawValue: errno) ?? .EIO)
            Darwin.close(descriptor)
            throw error
        }
        // Bound a stalled peer's write; reads use MSG_DONTWAIT independently.
        var timeout = timeval(tv_sec: 2, tv_usec: 0)
        guard setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &timeout,
                         socklen_t(MemoryLayout.size(ofValue: timeout))) == 0 else {
            let error = POSIXError(.init(rawValue: errno) ?? .EIO)
            Darwin.close(descriptor)
            throw error
        }
        self.descriptor = descriptor
        self.queue = queue
        self.receive = receive
        self.failure = failure
        source = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
        source.setEventHandler { [weak self] in self?.readAvailable() }
        source.setCancelHandler { Darwin.close(descriptor) }
        source.resume()
    }

    deinit { source.cancel() }

    func close() {
        dispatchPrecondition(condition: .onQueue(queue))
        guard !closed else { return }
        closed = true
        source.cancel()
    }

    func write(contentsOf data: Data) throws {
        dispatchPrecondition(condition: .onQueue(queue))
        guard !closed else { throw POSIXError(.EBADF) }
        try data.withUnsafeBytes { bytes in
            var offset = 0
            while offset < bytes.count {
                let count = Darwin.send(descriptor, bytes.baseAddress!.advanced(by: offset), bytes.count - offset, 0)
                if count > 0 { offset += count; continue }
                if count < 0 && errno == EINTR { continue }
                throw POSIXError(count == 0 ? .EPIPE : (.init(rawValue: errno) ?? .EIO))
            }
        }
    }

    private func readAvailable() {
        dispatchPrecondition(condition: .onQueue(queue))
        guard !closed else { return }
        var bytes = [UInt8](repeating: 0, count: 64 * 1024)
        // Yield between batches so a busy mirror cannot starve stop/restart.
        for _ in 0..<16 {
            guard !closed else { return }
            let count = bytes.withUnsafeMutableBytes {
                Darwin.recv(descriptor, $0.baseAddress, $0.count, MSG_DONTWAIT)
            }
            if count > 0 {
                receive(Data(bytes.prefix(count)))
            } else if count == 0 {
                close()
                failure("IPC_CLOSED", "Worker 连接已关闭")
                return
            } else {
                let code = errno
                if code == EINTR { continue }
                if code == EAGAIN || code == EWOULDBLOCK { return }
                close()
                failure("IPC_READ_FAILED", POSIXError(.init(rawValue: code) ?? .EIO).localizedDescription)
                return
            }
        }
    }
}

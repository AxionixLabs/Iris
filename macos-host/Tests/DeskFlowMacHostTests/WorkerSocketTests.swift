import XCTest
import Foundation
import Darwin
@testable import DeskFlowMacHost

final class WorkerSocketTests: XCTestCase {
    private func pair() throws -> [Int32] {
        var descriptors: [Int32] = [-1, -1]
        guard socketpair(AF_UNIX, SOCK_STREAM, 0, &descriptors) == 0 else {
            throw POSIXError(.init(rawValue: errno) ?? .EIO)
        }
        return descriptors
    }

    func testReadsFinalResponseBeforeReportingPeerExit() throws {
        let descriptors = try pair()
        let queue = DispatchQueue(label: "test.worker-socket.eof")
        let finished = expectation(description: "peer exit delivered once")
        var received = Data()
        var failures = 0
        let message = Data("{\"id\":\"last\",\"ok\":true}\n".utf8)
        let transport = try queue.sync {
            try WorkerSocket(descriptor: descriptors[0], queue: queue, receive: {
                received.append($0)
            }, failure: { code, _ in
                failures += 1
                XCTAssertEqual(code, "IPC_CLOSED")
                XCTAssertEqual(received, message)
                finished.fulfill()
            })
        }
        message.withUnsafeBytes { bytes in
            XCTAssertEqual(Darwin.write(descriptors[1], bytes.baseAddress, bytes.count), bytes.count)
        }
        Darwin.close(descriptors[1])
        wait(for: [finished], timeout: 3)
        try queue.sync {
            XCTAssertEqual(failures, 1)
            transport.close()
            XCTAssertThrowsError(try transport.write(contentsOf: message))
        }
    }

    func testCloseWithReadEventsQueuedAndRapidDescriptorReuse() throws {
        let queue = DispatchQueue(label: "test.worker-socket.close")
        // Reproduce the old race: data is readable while stop closes the socket.
        // Every iteration creates another connection to exercise descriptor reuse.
        for _ in 0..<300 {
            let descriptors = try pair()
            try queue.sync {
                let transport = try WorkerSocket(descriptor: descriptors[0], queue: queue,
                    receive: { _ in XCTFail("Read callback after local stop") },
                    failure: { _, _ in XCTFail("Local stop must not trigger recovery") })
                var byte: UInt8 = 10
                XCTAssertEqual(Darwin.write(descriptors[1], &byte, 1), 1)
                transport.close()
                transport.close()
                XCTAssertThrowsError(try transport.write(contentsOf: Data([10])))
            }
            Darwin.close(descriptors[1])
            queue.sync {}
        }
    }

    func testWriteToClosedPeerThrowsWithoutSIGPIPE() throws {
        let descriptors = try pair()
        let queue = DispatchQueue(label: "test.worker-socket.write")
        try queue.sync {
            let transport = try WorkerSocket(descriptor: descriptors[0], queue: queue,
                receive: { _ in }, failure: { _, _ in })
            Darwin.close(descriptors[1])
            XCTAssertThrowsError(try transport.write(contentsOf: Data([10]))) { error in
                XCTAssertEqual((error as? POSIXError)?.code, .EPIPE)
            }
            transport.close()
        }
        queue.sync {}
    }
}

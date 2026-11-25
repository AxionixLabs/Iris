import XCTest
import Foundation
@testable import DeskFlowMacHost

final class WorkerClientTests: XCTestCase {
    func testWorkerExitFailsPendingRequestAndReconnects() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("deskflow-ipc-test-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let executable = directory.appendingPathComponent("worker.py")
        // A real subprocess and Unix socket exercise both EOF and Process's
        // termination callback. No phone, UI, or user configuration is used.
        try #"""
        #!/usr/bin/env python3
        import json, os, socket, sys, time
        path = sys.argv[sys.argv.index('--socket') + 1]
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(path)
        server.listen(1)
        client, _ = server.accept()
        client.sendall(b'{"kind":"event","event":"fixture-ready","payload":{}}\n')
        for line in client.makefile('rb'):
            request = json.loads(line)
            if request['method'] == 'stop_android_monitor':
                time.sleep(16)
            if request['method'] == 'exit':
                os._exit(23)
            client.sendall((json.dumps({'id':request['id'], 'ok':True, 'result':{'alive':True}})+'\n').encode())
        """#.write(to: executable, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: executable.path)
        let client = WorkerClient(executableURL: executable)
        defer { client.stop() }
        let started = expectation(description: "IPC connected")
        let ready = expectation(description: "Initial connection and recovery")
        ready.expectedFulfillmentCount = 2
        client.setEventHandler { event in
            if event.contains("fixture-ready") { ready.fulfill() }
        }
        client.start { result in
            if case .failure(let error) = result { XCTFail(error.localizedDescription) }
            started.fulfill()
        }
        wait(for: [started], timeout: 6)
        let firstReply = expectation(description: "Initial RPC")
        client.request(id: "first", method: "ping", args: []) { response in
            let object = try? JSONSerialization.jsonObject(with: Data(response.utf8)) as? [String: Any]
            XCTAssertEqual(object?["ok"] as? Bool, true)
            firstReply.fulfill()
        }
        wait(for: [firstReply], timeout: 3)
        // Regression: finalizing a real capture took 18 seconds, which used
        // to expire the bridge's universal 15-second timeout despite success.
        let finalized = expectation(description: "Slow monitor finalization succeeds")
        client.request(id: "finalize", method: "stop_android_monitor", args: []) { response in
            let object = try? JSONSerialization.jsonObject(with: Data(response.utf8)) as? [String: Any]
            XCTAssertEqual(object?["ok"] as? Bool, true)
            finalized.fulfill()
        }
        wait(for: [finalized], timeout: 25)
        let pendingFailed = expectation(description: "exit request failed exactly once")
        client.request(id: "crash", method: "exit", args: []) { response in
            let object = try? JSONSerialization.jsonObject(with: Data(response.utf8)) as? [String: Any]
            XCTAssertEqual(object?["ok"] as? Bool, false)
            XCTAssertTrue(["IPC_CLOSED", "WORKER_EXITED"].contains(object?["error_code"] as? String ?? ""))
            pendingFailed.fulfill()
        }
        wait(for: [pendingFailed, ready], timeout: 10)
        let recoveredReply = expectation(description: "Recovered RPC")
        client.request(id: "recovered", method: "ping", args: []) { response in
            let object = try? JSONSerialization.jsonObject(with: Data(response.utf8)) as? [String: Any]
            XCTAssertEqual(object?["ok"] as? Bool, true)
            recoveredReply.fulfill()
        }
        wait(for: [recoveredReply], timeout: 3)
    }
}

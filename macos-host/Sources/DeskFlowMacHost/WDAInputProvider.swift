import Foundation
import CoreGraphics

struct WDAError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

/// The browser supplies coordinates in the decoded video, excluding letterboxing.
/// WDA uses the current oriented logical screen. Never posts macOS input events.
@MainActor
final class WDAInputProvider {
    var request: (@MainActor (String, [String: Any]) async throws -> Void)?
    var screenSize: (@MainActor () async throws -> CGSize)?
    var onError: ((String) -> Void)?
    var onTiming: ((String, Double) -> Void)?
    private final class TextBatch {
        var text: String
        init(_ text: String) { self.text = text }
    }
    private var textBatch: TextBatch?
    private var cachedSize: CGSize?
    private var frameLandscape: Bool?

    func observeFrame(width: Int, height: Int) {
        let landscape = width > height
        if frameLandscape != landscape { cachedSize = nil }
        frameLandscape = landscape
    }
    private struct Gesture {
        let x: Double, y: Double, width: Double, height: Double, started: Date
    }
    private var gestures: [Int: Gesture] = [:]
    private var tail: Task<Void, Never>?
    private var operations: [UUID: Task<Void, Never>] = [:]
    private(set) var isExecuting = false
    private var generation = UUID()
    private var pending = 0
    private var wheelTask: Task<Void, Never>?
    private var wheelX = 0.0, wheelY = 0.0
    private var lastTap: (start: Gesture, x: Double, y: Double, date: Date)?
    private var wheelStart: Gesture?
    private var tapTask: Task<Void, Never>?

    func reset() {
        generation = UUID()
        textBatch = nil; cachedSize = nil; frameLandscape = nil
        for task in operations.values { task.cancel() }
        operations.removeAll(); tail = nil; pending = 0; isExecuting = false
        wheelTask?.cancel(); wheelTask = nil; wheelX = 0; wheelY = 0; wheelStart = nil
        tapTask?.cancel(); tapTask = nil; lastTap = nil; gestures.removeAll()
    }

    private func enqueue(_ operation: @escaping @MainActor () async throws -> Void) {
        // Preserve accepted input; never silently drop the 25th operation.
        textBatch = nil
        let queuedAt = ProcessInfo.processInfo.systemUptime
        let previous = tail, token = generation, id = UUID()
        pending += 1
        tail = Task { [weak self] in
            await previous?.value
            guard let self, !Task.isCancelled, self.generation == token else { return }
            self.onTiming?("queue", (ProcessInfo.processInfo.systemUptime - queuedAt) * 1000)
            self.isExecuting = true
            defer {
                self.operations.removeValue(forKey: id)
                if self.generation == token { self.pending -= 1; self.isExecuting = false }
            }
            do { try await operation() }
            catch {
                guard self.generation == token else { return }
                // A timed-out gesture may already have reached the phone. Never replay
                // it or execute queued clicks against a potentially different page.
                self.reset()
                self.onError?("\(error.localizedDescription)；已取消等待中的输入，请确认手机画面后重试")
            }
        }
        operations[id] = tail
    }

    static func map(x: Double, y: Double, width: Double, height: Double, size: CGSize) throws -> CGPoint {
        guard x.isFinite, y.isFinite, width > 0, height > 0, size.width > 0, size.height > 0,
              width.isFinite, height.isFinite, size.width.isFinite, size.height.isFinite else { throw WDAError("无效的设备画面坐标") }
        // Reject a stale portrait frame after device rotation rather than tapping the wrong control.
        guard (width > height) == (size.width > size.height) else {
            throw WDAError("设备方向已变化，请等待新画面后重试")
        }
        return CGPoint(x: min(size.width - 1, max(0, x / width * size.width)),
                       y: min(size.height - 1, max(0, y / height * size.height)))
    }

    func send(_ payload: [String: Any]) {
        let action = payload["action"] as? String ?? ""
        func number(_ key: String) -> Double { (payload[key] as? NSNumber)?.doubleValue ?? 0 }
        if action == "touch" {
            let pointer = Int(number("pointer_id")), phase = Int(number("touch_action"))
            if phase == 0 {
                flushWheel()
                guard gestures.isEmpty else { onError?("独立控制暂不支持多指手势"); return }
                gestures[pointer] = Gesture(x: number("x"), y: number("y"), width: number("screen_width"),
                                            height: number("screen_height"), started: Date())
            } else if phase == 3 { gestures.removeValue(forKey: pointer) }
            else if phase == 1, let start = gestures.removeValue(forKey: pointer) {
                let x = number("x"), y = number("y"), duration = Date().timeIntervalSince(start.started)
                let distance = hypot((x - start.x) / max(1, start.width), (y - start.y) / max(1, start.height))
                if distance < 0.012 && duration < 0.45 {
                    let isDouble = lastTap.map { Date().timeIntervalSince($0.date) < 0.3 && hypot((x - $0.x) / max(1, start.width), (y - $0.y) / max(1, start.height)) < 0.025 } ?? false
                    if isDouble {
                        tapTask?.cancel(); tapTask = nil; lastTap = nil
                        enqueue { try await self.gesture(start, x: x, y: y, route: "doubleTap", duration: 0) }
                    } else {
                        flushTap()
                        lastTap = (start, x, y, Date())
                        tapTask = Task { [weak self] in
                            try? await Task.sleep(for: .milliseconds(280))
                            guard !Task.isCancelled else { return }
                            self?.flushTap()
                        }
                    }
                } else {
                    flushTap(); flushWheel()
                    enqueue { try await self.gesture(start, x: x, y: y,
                        route: distance < 0.012 ? "touchAndHold" : "dragfromtoforduration", duration: duration) }
                }
            }
            return
        }
        if action == "scroll" {
            flushTap()
            wheelX += number("delta_x"); wheelY += number("delta_y")
            guard wheelTask == nil else { return }
            wheelStart = Gesture(x: number("x"), y: number("y"), width: number("screen_width"),
                                 height: number("screen_height"), started: Date())
            wheelTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(120))
                guard !Task.isCancelled else { return }
                self?.flushWheel()
            }
            return
        }
        if action == "key", number("key_action") != 0 { return }
        if action == "key", Int(number("meta_state")) & (2 | 4096 | 65536) != 0 {
            onError?("独立控制暂不支持此组合键")
            return
        }
        flushTap(); flushWheel()
        let key = payload["key_name"] as? String ?? ""
        if action == "home" || (action == "key" && key == "Home") {
            enqueue { try await self.perform("pressButton", ["name": "home"]) }
        } else if action == "text", let text = payload["text"] as? String, !text.isEmpty {
            enqueueText(text)
        } else if action == "key", ["Enter", "Backspace"].contains(key) {
            enqueue { try await self.perform("keys", ["value": [key == "Enter" ? "\n" : "\u{8}"]]) }
        } else {
            onError?(action == "back" ? "iOS 没有通用返回键，请点击画面中的返回按钮" : "独立控制暂不支持该按键：\(key)")
        }
    }

    private func enqueueText(_ text: String) {
        // Only merge adjacent, not-yet-started text. Keys/gestures remain barriers.
        // Bound each request so a long paste cannot become one huge XCTest call.
        var remainder = text[...]
        while !remainder.isEmpty {
            if let batch = textBatch, batch.text.count < 64 {
                let part = remainder.prefix(64 - batch.text.count)
                batch.text += part; remainder = remainder.dropFirst(part.count)
            } else {
                let part = remainder.prefix(64)
                let batch = TextBatch(String(part)); remainder = remainder.dropFirst(part.count)
                enqueue {
                    if self.textBatch === batch { self.textBatch = nil }
                    try await self.perform("keys", ["value": [batch.text]])
                }
                textBatch = batch
            }
        }
    }

    private func flushTap() {
        tapTask?.cancel(); tapTask = nil
        guard let tap = lastTap else { return }
        lastTap = nil
        enqueue { try await self.gesture(tap.start, x: tap.x, y: tap.y, route: "tap", duration: 0) }
    }

    private func flushWheel() {
        wheelTask?.cancel(); wheelTask = nil
        guard let start = wheelStart else { return }
        let dx = wheelX, dy = wheelY, w = start.width, h = start.height
        wheelX = 0; wheelY = 0; wheelStart = nil
        enqueue { try await self.gesture(start,
            x: max(w * 0.05, min(w * 0.95, start.x - max(-w * 0.65, min(w * 0.65, dx)))),
            y: max(h * 0.08, min(h * 0.92, start.y - max(-h * 0.65, min(h * 0.65, dy)))),
            route: "dragfromtoforduration", duration: 0.05) }
    }

    private func perform(_ route: String, _ body: [String: Any]) async throws {
        guard let request else { throw WDAError("WDA 输入会话尚未连接") }
        let started = ProcessInfo.processInfo.systemUptime
        defer { onTiming?("http_" + route, (ProcessInfo.processInfo.systemUptime - started) * 1000) }
        try await request(route, body)
    }

    private func gesture(_ start: Gesture, x: Double, y: Double, route: String, duration: Double) async throws {
        guard let screenSize else { throw WDAError("WDA 屏幕尺寸不可用") }
        let token = generation
        let size: CGSize
        if let cachedSize { size = cachedSize }
        else {
            let started = ProcessInfo.processInfo.systemUptime
            size = try await screenSize()
            onTiming?("size", (ProcessInfo.processInfo.systemUptime - started) * 1000)
            // A rotation can arrive while the HTTP request is suspended.
            if token == generation, frameLandscape == nil || frameLandscape == (size.width > size.height) {
                cachedSize = size
            }
        }
        guard token == generation else { throw CancellationError() }
        let from = try Self.map(x: start.x, y: start.y, width: start.width, height: start.height, size: size)
        let to = try Self.map(x: x, y: y, width: start.width, height: start.height, size: size)
        if route == "dragfromtoforduration" {
            try await perform(route, ["fromX": from.x, "fromY": from.y, "toX": to.x, "toY": to.y,
                                      "duration": min(2, max(0.05, duration > 0.5 ? duration - 0.3 : 0.05))])
        } else {
            var body: [String: Any] = ["x": from.x, "y": from.y]
            if route == "touchAndHold" { body["duration"] = min(5, max(0.5, duration)) }
            try await perform(route, body)
        }
    }
}

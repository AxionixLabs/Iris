import AppKit
import WebKit

/// Each WebView starts its RPC counter at 1. Never send that local ID to the shared worker.
@MainActor
final class WindowRPCRoutes<T: AnyObject> {
    private struct Route {
        weak var target: T?
        let localID: String
    }
    private var pending: [String: Route] = [:]
    func register(target: T, localID: String) -> String {
        let id = UUID().uuidString
        pending[id] = Route(target: target, localID: localID)
        return id
    }
    func target(for id: String) -> T? { pending[id]?.target }
    func take(_ id: String) -> (T, String)? {
        guard let route = pending.removeValue(forKey: id), let target = route.target else { return nil }
        return (target, route.localID)
    }
    func remove(target: T) { pending = pending.filter { $0.value.target !== target } }
}

@MainActor
final class BusinessWindow {
    let id = UUID().uuidString
    let type: String
    let context: [String: Any]
    let window: NSWindow
    let webView: WKWebView
    var result: [String: Any] = ["action": "closed"]
    init(type: String, context: [String: Any], window: NSWindow, webView: WKWebView) {
        self.type = type; self.context = context; self.window = window; self.webView = webView
    }
}

struct BusinessWindowPolicy {
    static let titles = ["submission-records": "提单记录", "device-logs": "设备日志记录", "monitor-report": "日志一键提单", "device-canvas": "DeskFlow Canvas"]
    static func canReuse(type: String, previous: [String: Any], next: [String: Any]) -> Bool {
        type == "submission-records" || type == "device-canvas" || (type == "monitor-report" &&
            previous["analysis_record_id"] as? String != nil &&
            previous["analysis_record_id"] as? String == next["analysis_record_id"] as? String) || (type == "device-logs" &&
            (previous["selected_device_serial"] as? String ?? "") == (next["selected_device_serial"] as? String ?? ""))
    }
    static func workflowEvent(_ payload: [String: Any]) -> [String: Any]? {
        guard let kind = payload["kind"] as? String else { return nil }
        let field: String
        switch kind {
        case "submission-task-changed": field = "task"
        case "submission-refresh-requested": field = "submission_id"
        case "submission-refresh-state": field = "submission_ids"
        case "device-log-records-changed": field = "device_serial"
        default: return nil
        }
        guard let value = payload[field] else { return nil }
        return ["kind": kind, field: value]
    }
}

struct NativeWindowTheme {
    let material: String
    let background: String
    static func read(directory: URL?, config: [String: Any]) -> NativeWindowTheme {
        let selected = config["scene_theme"] as? String ?? "none"
        let id = selected == "none" ? "classic" : selected
        let safeID = !id.isEmpty && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
        let theme = config["theme"] as? String == "light" ? "light" : "dark"
        if safeID, let url = directory?.appendingPathComponent("themes/\(id)/theme.json"),
           let data = try? Data(contentsOf: url),
           let manifest = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let settings = manifest["window"] as? [String: Any],
           let colors = settings["background"] as? [String: String], let background = colors[theme] {
            return NativeWindowTheme(material: settings["material"] as? String ?? "opaque", background: background)
        }
        return NativeWindowTheme(material: "opaque", background: theme == "light" ? "#f3f5f8" : "#10131e")
    }
    var color: NSColor {
        guard background.count == 7, background.hasPrefix("#"), let hex = UInt32(background.dropFirst(), radix: 16) else { return .windowBackgroundColor }
        return NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
                       blue: CGFloat(hex & 255) / 255, alpha: 1)
    }
    @MainActor func apply(to window: NSWindow, webView: WKWebView, config: [String: Any]) {
        window.appearance = NSAppearance(named: config["theme"] as? String == "light" ? .aqua : .darkAqua)
        // Keep text fully opaque; the frontend owns panel opacity via shared CSS variables.
        window.alphaValue = 1
        window.backgroundColor = color
        guard let container = window.contentView else { return }
        let existing = container.subviews.first { $0 is NSVisualEffectView } as? NSVisualEffectView
        if material == "acrylic" {
            let effect = existing ?? NSVisualEffectView(frame: container.bounds)
            effect.autoresizingMask = [.width, .height]
            effect.material = .underWindowBackground
            effect.blendingMode = .behindWindow
            effect.state = .active
            if existing == nil { container.addSubview(effect, positioned: .below, relativeTo: webView) }
            window.isOpaque = false
            window.backgroundColor = .clear
        } else {
            existing?.removeFromSuperview()
            window.isOpaque = true
        }
        webView.setValue(false, forKey: "drawsBackground")
    }
}

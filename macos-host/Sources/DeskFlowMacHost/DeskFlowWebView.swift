import AppKit
import WebKit

/// Keep native application/window commands available when a web input consumes keys.
@MainActor
final class DeskFlowWebView: WKWebView {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.contains(.command) {
            // Use the actual menus, including their enabled state and key equivalents.
            // Editing commands still pass through WebKit's normal responder handling.
            if NSApp.windowsMenu?.performKeyEquivalent(with: event) == true {
                return true
            }
            if NSApp.mainMenu?.items.first?.submenu?.performKeyEquivalent(with: event) == true {
                return true
            }
        }
        return super.performKeyEquivalent(with: event)
    }
}

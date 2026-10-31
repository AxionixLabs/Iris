from __future__ import annotations
import webbrowser

class DeskFlowAPI:
    def __init__(self, config, clipboard, launcher, screenshot, startup, app):
        # Keep implementation objects private. pywebview recursively exposes
        # public attributes on the API object to JavaScript; exposing the
        # DesktopApp would make it inspect the native WebView2 control from a
        # worker thread.
        self._config = config
        self._clipboard = clipboard
        self._launcher = launcher
        self._screenshot = screenshot
        self._startup = startup
        self._app = app

    def get_config(self):
        data = self._config.get()
        data["startup_enabled"] = self._startup.enabled()
        data["screenshot_output_dir"] = self._app.get_screenshot_output_dir()
        return data

    def save_config(self, patch):
        allowed = {
            "hotkey",
            "screenshot_hotkey",
            "clipboard_hotkey",
            "clipboard_history_limit",
            "clipboard_history_width",
            "screenshot_history_height",
            "window_width",
            "window_height",
            "window_opacity",
            "theme",
            "screenshot_output_dir",
            "dev_mode",
            "font_app_title_size",
            "font_app_title_bold",
            "font_feature_title_size",
            "font_feature_title_bold",
            "font_feature_body_size",
            "font_feature_body_bold",
            "font_description_size",
            "font_description_bold",
        }
        safe = {k: v for k, v in (patch or {}).items() if k in allowed}
        for key in (
            "font_app_title_size",
            "font_feature_title_size",
            "font_feature_body_size",
            "font_description_size",
        ):
            if key in safe:
                try:
                    safe[key] = max(8, min(48, int(float(safe[key]))))
                except (TypeError, ValueError):
                    safe.pop(key)
        for key in (
            "clipboard_history_width",
            "screenshot_history_height",
        ):
            if key in safe:
                try:
                    safe[key] = max(60, min(100, int(float(safe[key]))))
                except (TypeError, ValueError):
                    safe.pop(key)
        for key in (
            "font_app_title_bold",
            "font_feature_title_bold",
            "font_feature_body_bold",
            "font_description_bold",
        ):
            if key in safe:
                safe[key] = bool(safe[key])
        if "theme" in safe:
            theme = str(safe["theme"]).lower()
            if theme not in {"dark", "light"}:
                safe.pop("theme")
            else:
                safe["theme"] = theme
        if "window_opacity" in safe:
            safe["window_opacity"] = self._app.set_window_opacity(safe["window_opacity"])
        if "screenshot_output_dir" in safe:
            safe["screenshot_output_dir"] = self._app.set_screenshot_output_dir(
                safe["screenshot_output_dir"], persist=False
            )
        data = self._config.update(safe)
        if {"hotkey", "screenshot_hotkey", "clipboard_hotkey"}.intersection(safe):
            self._app.reload_hotkeys()
        return data

    def set_window_opacity(self, value):
        try:
            opacity = self._app.set_window_opacity(value)
            return {"ok": True, "window_opacity": opacity}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    def choose_screenshot_output_dir(self):
        return self._app.choose_screenshot_output_dir()

    def search_items(self, query=""):
        return self._launcher.search(query)

    def launch_item(self, path):
        return self._launcher.launch(path)

    def get_clipboard_history(self, query=""):
        return self._clipboard.search(query)

    def copy_clipboard_item(self, item_id):
        return self._clipboard.copy(item_id)

    def clear_clipboard_history(self):
        return self._clipboard.clear()

    def take_screenshot(self):
        try:
            # Notify the WebView immediately so the screenshot layer is
            # mounted before the native window fades back in.
            capture = self._app.capture_screenshot(notify=True)
            if not capture:
                return {"ok": False, "message": "已取消截图"}
            return capture
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    def get_pending_screenshot(self):
        return self._app.get_pending_screenshot()

    def get_screenshot_history(self):
        return self._screenshot.get_history()

    def get_screenshot_history_item(self, item_id):
        return self._screenshot.get_history_item(str(item_id or ""))

    def delete_screenshot_history(self, item_id):
        return self._screenshot.delete_history(str(item_id or ""))

    def close_screenshot(self, force=False):
        return self._app.close_screenshot(bool(force))

    def save_screenshot(self, data_url, history_id=None, annotations=None, selection=None):
        # Saving is a local file operation only. Screenshot history is created
        # by the copy action, not by downloading an image to disk.
        return self._screenshot.save_image_data(data_url)

    def copy_screenshot(self, path, history_id=None, annotations=None, selection=None):
        # Accept file URI from the frontend; don't accept arbitrary non-local protocols.
        if str(path).startswith("data:image/"):
            history_id = str(history_id or "") or None
            pending = self._app.get_pending_screenshot() if not history_id else None
            result = self._screenshot.copy_image(path)
            if result.get("ok"):
                # A successful copy is also a screenshot-history action. For a
                # fresh capture, retain the uncropped source image and store
                # the selected/annotated result as its current version.
                if pending:
                    history_id = self._screenshot.ensure_history(
                        history_id,
                        pending.get("data"),
                    )
                if history_id:
                    self._screenshot.mark_history_copied_data(
                        history_id,
                        path,
                        annotations,
                        selection,
                    )
                if history_id:
                    result["history_id"] = history_id
            return result
        from urllib.parse import urlparse, unquote
        parsed = urlparse(path)
        local_path = unquote(parsed.path)
        if local_path.startswith("/") and len(local_path) > 2 and local_path[2] == ":":
            local_path = local_path[1:]
        return self._screenshot.copy_image(local_path)

    def set_startup(self, enabled):
        result = self._startup.set_enabled(bool(enabled))
        if result.get("ok"):
            self._config.update({"startup_enabled": bool(enabled)})
        return result

    def open_url(self, url):
        if not str(url).startswith(("https://", "http://")):
            return {"ok": False, "message": "只允许打开 http/https 链接"}
        webbrowser.open(url)
        return {"ok": True}

    def close_window(self):
        self._app._hide_window()
        return {"ok": True}

    def quit_app(self):
        self._app.quit_app()
        return {"ok": True}

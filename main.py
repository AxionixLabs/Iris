from __future__ import annotations
import atexit
import os
import shutil
import sys
import tempfile

import threading
import time
import webbrowser
import re
import ctypes
from ctypes import wintypes
from pathlib import Path

import keyboard
import pystray
import webview
from PIL import Image, ImageDraw

from backend.api import DeskFlowAPI
from backend.clipboard_manager import ClipboardManager
from backend.config_store import ConfigStore
from backend.launcher import Launcher
from backend.screenshot import ScreenshotService
from backend.startup import StartupManager

APP_NAME = "DeskFlow"


def _configure_webview_runtime():
    """Prefer the installed WebView2 runtime known to work on this machine."""
    if webview.settings["WEBVIEW2_RUNTIME_PATH"]:
        return
    roots = []
    for variable in ("ProgramFiles(x86)", "ProgramFiles"):
        value = os.environ.get(variable)
        if value:
            roots.append(Path(value) / "Microsoft" / "EdgeWebView" / "Application")
    versions = []
    for root in roots:
        if not root.is_dir():
            continue
        for candidate in root.iterdir():
            if not candidate.is_dir() or not re.fullmatch(r"\d+(?:\.\d+){3}", candidate.name):
                continue
            try:
                versions.append((tuple(int(part) for part in candidate.name.split(".")), candidate))
            except ValueError:
                continue
    compatible = [item for item in versions if item[0][0] == 154]
    if compatible:
        webview.settings["WEBVIEW2_RUNTIME_PATH"] = str(
            max(compatible, key=lambda item: item[0])[1]
        )


def make_tray_image():
    image = Image.new("RGBA", (64, 64), (24, 28, 38, 255))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((8, 8, 56, 56), radius=14, fill=(105, 125, 255, 255))
    draw.text((20, 16), "D", fill="white", stroke_width=1)
    return image


class DesktopApp:
    def __init__(self):
        self.base_dir = Path(__file__).resolve().parent
        self.config = ConfigStore(self.base_dir / "config.json")
        self.clipboard = ClipboardManager(self.config)
        self.launcher = Launcher()
        self.screenshot = ScreenshotService()
        configured_screenshot_dir = self.config.get().get("screenshot_output_dir")
        if configured_screenshot_dir:
            try:
                self.screenshot.set_output_dir(configured_screenshot_dir)
            except Exception as exc:
                print(f"Screenshot output directory error: {exc}")
        self.startup = StartupManager()
        self.window = None
        self.api = DeskFlowAPI(self.config, self.clipboard, self.launcher, self.screenshot, self.startup, self)
        self.tray = None
        self._running = True
        self._window_lock = threading.RLock()
        self._window_visible = False
        self._window_action_busy = False
        self._hotkey_registered = False
        self._hotkey_handles = []
        self._hotkey_recovery_lock = threading.RLock()
        self._hotkey_recovery_pending = False
        self._power_mode_handler = None
        self._session_switch_handler = None
        self._power_events_bound = False
        self._tray_started = False
        self._native_auto_hide_bound = False
        self._native_deactivate_handler = None
        self._foreground_monitor_stop = threading.Event()
        self._foreground_monitor_thread = None
        self._foreground_grace_until = 0.0
        self._closing = False
        self._screenshot_active = False
        self._screenshot_closing = False
        self._screenshot_fullscreen = False
        self._pending_screenshot = None
        self._window_fade_token = 0
        self._webview_storage_path = None
        atexit.register(self._cleanup_webview_storage)
        self._window_opacity = self._normalize_window_opacity(
            self.config.get().get("window_opacity", 1.0)
        )

    def get_screenshot_output_dir(self):
        return str(self.screenshot.output_dir)

    def set_screenshot_output_dir(self, value, persist=True):
        output_dir = self.screenshot.set_output_dir(value)
        if persist:
            self.config.update({"screenshot_output_dir": output_dir})
        return output_dir

    def choose_screenshot_output_dir(self):
        """Open the Windows folder picker and persist the selected directory."""
        if sys.platform != "win32":
            return {"ok": False, "message": "文件夹选择器仅支持 Windows"}

        class BrowseInfo(ctypes.Structure):
            _fields_ = [
                ("hwndOwner", wintypes.HWND),
                ("pidlRoot", wintypes.LPVOID),
                ("pszDisplayName", wintypes.LPWSTR),
                ("lpszTitle", wintypes.LPCWSTR),
                ("ulFlags", wintypes.UINT),
                ("lpfn", wintypes.LPVOID),
                ("lParam", wintypes.LPARAM),
                ("iImage", ctypes.c_int),
            ]

        native = getattr(self.window, "native", None) if self.window else None
        owner = 0
        try:
            owner = int(native.Handle.ToInt64()) if native is not None else 0
        except Exception:
            owner = 0
        display_name = ctypes.create_unicode_buffer(260)
        info = BrowseInfo(
            hwndOwner=owner,
            pidlRoot=None,
            pszDisplayName=ctypes.cast(display_name, wintypes.LPWSTR),
            lpszTitle="选择截图保存文件夹",
            ulFlags=0x0001 | 0x0040,  # BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE
            lpfn=None,
            lParam=0,
            iImage=0,
        )
        shell32 = ctypes.windll.shell32
        shell32.SHBrowseForFolderW.argtypes = [ctypes.POINTER(BrowseInfo)]
        shell32.SHBrowseForFolderW.restype = wintypes.LPVOID
        shell32.SHGetPathFromIDListW.argtypes = [wintypes.LPVOID, wintypes.LPWSTR]
        shell32.SHGetPathFromIDListW.restype = wintypes.BOOL
        pidl = shell32.SHBrowseForFolderW(ctypes.byref(info))
        if not pidl:
            return {"ok": False, "cancelled": True}
        try:
            selected = ctypes.create_unicode_buffer(520)
            if not shell32.SHGetPathFromIDListW(pidl, selected):
                return {"ok": False, "message": "无法读取所选文件夹"}
            path = self.set_screenshot_output_dir(selected.value)
            return {"ok": True, "path": path, "message": f"截图保存路径已更新为 {path}"}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}
        finally:
            try:
                ctypes.windll.ole32.CoTaskMemFree(pidl)
            except Exception:
                pass

    def _begin_window_action(self, allow_screenshot=False):
        with self._window_lock:
            if (
                self._closing
                or not self.window
                or self._window_action_busy
                or (
                    not allow_screenshot
                    and (self._screenshot_active or self._screenshot_closing)
                )
            ):
                return None
            self._window_action_busy = True
            return self.window

    def _finish_window_action(self, visible=None):
        with self._window_lock:
            if visible is not None and not self._closing:
                self._window_visible = visible
                if visible:
                    # SetForegroundWindow can be delayed by Windows foreground
                    # lock policy. Give the native form a short grace period
                    # before treating the old foreground window as external.
                    self._foreground_grace_until = time.monotonic() + 0.8
            self._window_action_busy = False

    @staticmethod
    def _set_window_topmost(window, enabled):
        try:
            window.on_top = enabled
        except Exception as exc:
            # Showing the window should still work if a backend does not
            # support changing the topmost flag at runtime.
            print(f"Window topmost error: {exc}")

    @staticmethod
    def _focus_window(window):
        """Activate the native form so a hotkey-launched window receives input."""
        native = getattr(window, "native", None)
        if native is None:
            return False

        def focus():
            native.Show()
            native.BringToFront()
            native.Activate()
            native.Focus()
            try:
                import ctypes

                user32 = ctypes.windll.user32
                kernel32 = ctypes.windll.kernel32
                handle = int(native.Handle.ToInt64())
                if not handle:
                    return
                user32.GetForegroundWindow.restype = ctypes.c_void_p
                user32.GetWindowThreadProcessId.argtypes = [
                    ctypes.c_void_p,
                    ctypes.POINTER(ctypes.c_ulong),
                ]
                user32.GetWindowThreadProcessId.restype = ctypes.c_ulong
                user32.AttachThreadInput.argtypes = [
                    ctypes.c_ulong,
                    ctypes.c_ulong,
                    ctypes.c_bool,
                ]
                user32.AttachThreadInput.restype = ctypes.c_bool
                user32.AllowSetForegroundWindow.argtypes = [ctypes.c_ulong]
                user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
                user32.BringWindowToTop.argtypes = [ctypes.c_void_p]
                user32.SetForegroundWindow.argtypes = [ctypes.c_void_p]
                user32.SetActiveWindow.argtypes = [ctypes.c_void_p]
                user32.SetFocus.argtypes = [ctypes.c_void_p]

                foreground = user32.GetForegroundWindow()
                foreground_pid = ctypes.c_ulong(0)
                foreground_thread = int(
                    user32.GetWindowThreadProcessId(
                        foreground,
                        ctypes.byref(foreground_pid),
                    )
                    if foreground
                    else 0
                )
                current_thread = int(kernel32.GetCurrentThreadId())
                attached = bool(
                    foreground_thread
                    and foreground_thread != current_thread
                    and user32.AttachThreadInput(
                        current_thread,
                        foreground_thread,
                        True,
                    )
                )
                try:
                    # A global hotkey callback can run outside the current
                    # foreground input queue. Attach it briefly so Windows
                    # accepts this activation request reliably.
                    user32.AllowSetForegroundWindow(0xFFFFFFFF)
                    hwnd = ctypes.c_void_p(handle)
                    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                    user32.BringWindowToTop(hwnd)
                    user32.SetForegroundWindow(hwnd)
                    user32.SetActiveWindow(hwnd)
                    user32.SetFocus(hwnd)
                finally:
                    if attached:
                        user32.AttachThreadInput(
                            current_thread,
                            foreground_thread,
                            False,
                        )
            except Exception:
                # The WinForms activation calls above remain a fallback when
                # a Windows focus API is unavailable or rejects the request.
                pass

        try:
            from System import Func, Type
        except ModuleNotFoundError as exc:
            # Some pywebview backends expose the native object without
            # pythonnet's System namespace. Call the form directly there.
            if exc.name != "System":
                print(f"Window focus error: {exc}")
                return False
            try:
                focus()
            except Exception as fallback_exc:
                print(f"Window focus error: {fallback_exc}")
                return False
        else:
            try:
                if native.InvokeRequired:
                    native.Invoke(Func[Type](focus))
                else:
                    focus()
            except Exception as exc:
                print(f"Window focus error: {exc}")
                return False
        return True

    @staticmethod
    def _work_area():
        try:
            screens = webview.screens
            if not screens:
                return None
            screen = screens[0]
            frame = getattr(screen, "frame", None)
            if frame is not None:
                return (
                    int(getattr(frame, "X", screen.x)),
                    int(getattr(frame, "Y", screen.y)),
                    int(getattr(frame, "Width", screen.width)),
                    int(getattr(frame, "Height", screen.height)),
                )
            return int(screen.x), int(screen.y), int(screen.width), int(screen.height)
        except Exception as exc:
            print(f"Screen geometry error: {exc}")
            return None

    @staticmethod
    def _move_resize_window(window, x, y, width, height):
        try:
            window.resize(int(width), int(height))
            window.move(int(x), int(y))
        except Exception as exc:
            print(f"Window geometry error: {exc}")

    def _position_main_window(self, window):
        area = self._work_area()
        if not area:
            return
        area_x, area_y, area_width, area_height = area
        cfg = self.config.get()
        width = min(area_width, max(720, int(cfg.get("window_width", 920))))
        height = min(area_height, max(520, int(cfg.get("window_height", 680))))
        x = area_x + max(0, (area_width - width) // 2)
        y = area_y + max(0, (area_height - height) // 2)
        self._move_resize_window(window, x, y, width, height)

    def _position_clipboard_window(self, window):
        area = self._work_area()
        if not area:
            return
        area_x, area_y, area_width, area_height = area
        try:
            width_percent = int(float(self.config.get().get("clipboard_history_width", 100)))
        except (TypeError, ValueError):
            width_percent = 100
        width_percent = max(60, min(100, width_percent))
        width = min(area_width, max(720, int(area_width * width_percent / 100)))
        height = min(area_height, max(260, int(area_height * 0.25)))
        x = area_x + max(0, int((area_width - width) * 0.5))
        y = area_y + max(0, area_height - height)
        self._move_resize_window(window, x, y, width, height)

    def _position_screenshot_window(self, window):
        """Put the editor over the complete monitor, including the taskbar area."""
        try:
            # ``maximize`` is unreliable for this frameless WinForms window: it
            # can leave the previous 920x680 bounds in place.  pywebview's
            # fullscreen implementation sets the native form bounds from the
            # monitor, and marshals the operation to the UI thread for us.
            with self._window_lock:
                already_fullscreen = self._screenshot_fullscreen
            if not already_fullscreen:
                window.toggle_fullscreen()
                with self._window_lock:
                    self._screenshot_fullscreen = True
            return
        except Exception as exc:
            print(f"Screenshot maximize error: {exc}")
        area = self._work_area()
        if not area:
            return
        area_x, area_y, area_width, area_height = area
        self._move_resize_window(window, area_x, area_y, area_width, area_height)

    def _restore_screenshot_window(self, window):
        """Leave screenshot fullscreen mode before returning to another view."""
        with self._window_lock:
            fullscreen = self._screenshot_fullscreen
        if not fullscreen:
            return
        try:
            window.toggle_fullscreen()
        except Exception as exc:
            print(f"Screenshot restore error: {exc}")
        finally:
            with self._window_lock:
                self._screenshot_fullscreen = False

    @staticmethod
    def _normalize_window_opacity(value):
        try:
            value = float(value)
        except (TypeError, ValueError):
            value = 0.92
        return round(max(0.6, min(1.0, value)), 2)

    @staticmethod
    def _apply_window_opacity(window, opacity):
        native = getattr(window, "native", None)
        if native is None:
            return False

        def apply():
            native.Opacity = opacity

        try:
            # WinForms controls must be changed on their UI thread. pywebview
            # API methods run on worker threads, so marshal the update through
            # the native form when needed.
            from System import Func, Type

            if native.InvokeRequired:
                native.Invoke(Func[Type](apply))
            else:
                apply()
            return True
        except Exception as exc:
            print(f"Window opacity error: {exc}")
            return False

    def _animate_window_opacity(self, window, start, end, duration=0.16, on_complete=None):
        """Fade a native window without blocking the pywebview/API thread."""
        with self._window_lock:
            self._window_fade_token += 1
            token = self._window_fade_token

        def worker():
            steps = max(2, int(duration * 60))
            for index in range(steps + 1):
                with self._window_lock:
                    if token != self._window_fade_token or self._closing:
                        return
                progress = index / steps
                value = float(start) + (float(end) - float(start)) * progress
                self._apply_window_opacity(window, value)
                if index < steps:
                    time.sleep(duration / steps)
            if on_complete:
                on_complete()

        threading.Thread(
            target=worker,
            daemon=True,
            name="deskflow-window-fade",
        ).start()

    def set_window_opacity(self, value, persist=True):
        opacity = self._normalize_window_opacity(value)
        with self._window_lock:
            self._window_opacity = opacity
            window = self.window
            screenshot_active = self._screenshot_active or self._screenshot_closing
        if window:
            # The fullscreen screenshot contains the captured desktop itself;
            # applying native window opacity would fade that image as well.
            self._apply_window_opacity(window, 1.0 if screenshot_active else opacity)
        if persist:
            self.config.update({"window_opacity": opacity})
        return opacity

    def _on_native_window_deactivated(self, *_):
        # WinForms raises Deactivate on its UI thread. Hide through a worker so
        # pywebview can marshal the operation without blocking that thread.
        with self._window_lock:
            if (
                self._screenshot_active
                or self._screenshot_closing
                or self._closing
                or not self._window_visible
                or time.monotonic() < self._foreground_grace_until
            ):
                return
        threading.Thread(
            target=self._hide_window,
            daemon=True,
            name="deskflow-auto-hide",
        ).start()

    def _bind_native_auto_hide(self):
        with self._window_lock:
            if self._native_auto_hide_bound or not self.window:
                return False
            native = getattr(self.window, "native", None)
        if native is None:
            return False

        handler = self._on_native_window_deactivated

        def bind():
            native.Deactivate += handler

        try:
            from System import Func, Type

            if native.InvokeRequired:
                native.Invoke(Func[Type](bind))
            else:
                bind()
            with self._window_lock:
                self._native_deactivate_handler = handler
                self._native_auto_hide_bound = True
            return True
        except Exception as exc:
            print(f"Window auto-hide binding error: {exc}")
            return False

    @staticmethod
    def _native_root_handle(window):
        native = getattr(window, "native", None)
        if native is None:
            return 0
        try:
            import ctypes

            handle = int(native.Handle.ToInt64())
            if not handle:
                return 0
            user32 = ctypes.windll.user32
            user32.GetAncestor.argtypes = [ctypes.c_void_p, ctypes.c_uint]
            user32.GetAncestor.restype = ctypes.c_void_p
            root = user32.GetAncestor(handle, 2)  # GA_ROOT
            return int(root or handle)
        except Exception:
            return 0

    def _start_foreground_monitor(self):
        with self._window_lock:
            if self._closing or self._foreground_monitor_thread:
                return False
            self._foreground_monitor_stop.clear()

        def monitor():
            try:
                import ctypes

                user32 = ctypes.windll.user32
                user32.GetAncestor.argtypes = [ctypes.c_void_p, ctypes.c_uint]
                user32.GetAncestor.restype = ctypes.c_void_p
                user32.GetForegroundWindow.restype = ctypes.c_void_p
                user32.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong)]
                user32.GetWindowThreadProcessId.restype = ctypes.c_uint
                while not self._foreground_monitor_stop.wait(0.08):
                    with self._window_lock:
                        window = self.window
                        visible = self._window_visible
                        grace_until = self._foreground_grace_until
                        exempt = self._closing or self._screenshot_active or self._screenshot_closing
                    if not window or not visible or exempt or time.monotonic() < grace_until:
                        continue
                    own_root = self._native_root_handle(window)
                    foreground = int(user32.GetForegroundWindow() or 0)
                    if not own_root or not foreground:
                        continue
                    foreground_root = int(user32.GetAncestor(foreground, 2) or foreground)
                    foreground_pid = ctypes.c_ulong(0)
                    user32.GetWindowThreadProcessId(foreground, ctypes.byref(foreground_pid))
                    own_process = foreground_pid.value == os.getpid()
                    if foreground_root != own_root and not own_process:
                        self._hide_window()
            except Exception as exc:
                print(f"Foreground monitor error: {exc}")
            finally:
                with self._window_lock:
                    self._foreground_monitor_thread = None

        thread = threading.Thread(
            target=monitor,
            daemon=True,
            name="deskflow-foreground-monitor",
        )
        with self._window_lock:
            self._foreground_monitor_thread = thread
        thread.start()
        return True

    def toggle_window(self):
        with self._window_lock:
            if self._closing or self._screenshot_active or self._screenshot_closing or not self.window or self._window_action_busy:
                return
            should_show = not self._window_visible
            window = self.window
            self._window_action_busy = True

        visible = None
        try:
            if should_show:
                self._set_window_topmost(window, True)
                self._apply_window_opacity(window, self._window_opacity)
                window.restore()
                self._position_main_window(window)
                window.evaluate_js("window.focusSearch && window.focusSearch()")
                time.sleep(0.05)
                window.show()
                self._focus_window(window)
                visible = True
            else:
                window.hide()
                visible = False
        except Exception as exc:
            print(f"Window toggle error: {exc}")
        finally:
            self._finish_window_action(visible)

    def _hide_window(self, force=False):
        with self._window_lock:
            if (self._screenshot_active or self._screenshot_closing) and not force:
                return False
        window = self._begin_window_action(allow_screenshot=force)
        if not window:
            return False
        visible = None
        try:
            # Keep the topmost flag while hidden. Changing WinForms.TopMost
            # from a pywebview API worker can block; a hidden window cannot
            # obstruct other applications, and the flag is useful on next show.
            window.hide()
            visible = False
            return True
        except Exception as exc:
            print(f"Window hide error: {exc}")
            return False
        finally:
            self._finish_window_action(visible)

    @staticmethod
    def _native_window_visible(window):
        native = getattr(window, "native", None)
        if native is None:
            return False
        try:
            import ctypes

            handle = native.Handle.ToInt64()
            return bool(handle and ctypes.windll.user32.IsWindowVisible(handle))
        except Exception:
            return False

    def _wait_for_window_hidden(self, window, timeout=0.4):
        """Wait for DWM to acknowledge the native form is no longer visible."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if not self._native_window_visible(window):
                return True
            time.sleep(0.015)
        return not self._native_window_visible(window)

    def show_window(self, *_, focus=False):
        window = self._begin_window_action()
        if not window:
            return False
        visible = None
        try:
            self._set_window_topmost(window, True)
            self._apply_window_opacity(window, self._window_opacity)
            window.restore()
            self._position_main_window(window)
            window.evaluate_js("window.focusSearch && window.focusSearch()")
            time.sleep(0.05)
            window.show()
            self._focus_window(window)
            visible = True
            return True
        except Exception as exc:
            print(f"Window show error: {exc}")
            return False
        finally:
            self._finish_window_action(visible)

    def show_clipboard(self, *_):
        window = self._begin_window_action()
        if not window:
            return
        visible = None
        try:
            self._set_window_topmost(window, True)
            self._apply_window_opacity(window, self._window_opacity)
            window.restore()
            self._position_clipboard_window(window)
            window.evaluate_js("window.openClipboard && window.openClipboard()")
            time.sleep(0.06)
            window.show()
            self._focus_window(window)
            visible = True
        except Exception as exc:
            print(f"Clipboard window error: {exc}")
        finally:
            self._finish_window_action(visible)

    def _notify_screenshot_editor(self):
        with self._window_lock:
            window = self.window
        if not window:
            return
        try:
            window.evaluate_js("window.openScreenshot && window.openScreenshot()")
        except Exception as exc:
            print(f"Screenshot editor error: {exc}")

    def capture_screenshot(self, notify=True):
        """Capture the desktop, then turn the existing WebView into the editor."""
        with self._window_lock:
            if self._closing or self._screenshot_active or self._screenshot_closing or not self.window:
                return None
            window = self.window

        self._hide_window(force=True)
        hidden = self._wait_for_window_hidden(window)
        if not hidden:
            # A native hide can be delayed while another UI action is finishing.
            # Retry once, then force the form fully opaque/hidden before the
            # capture so its last compositor frame cannot leak into the shot.
            self._hide_window(force=True)
            hidden = self._wait_for_window_hidden(window, timeout=0.25)
        if not hidden:
            self._apply_window_opacity(window, 0.0)
        # Let the hidden WebView and DWM leave the compositor before taking the frame.
        time.sleep(0.10)
        try:
            capture = self.screenshot.capture_screen()
        except Exception:
            if not hidden:
                self._apply_window_opacity(window, self._window_opacity)
            raise
        with self._window_lock:
            self._pending_screenshot = capture
            self._screenshot_active = True

        try:
            self._set_window_topmost(window, True)
            self._apply_window_opacity(window, 0.0)
            window.restore()
            self._position_screenshot_window(window)
            window.show()
            self._focus_window(window)
            self._finish_window_action(True)
            if notify:
                self._notify_screenshot_editor()
            # Give React one paint cycle to replace the main page before the
            # native form becomes visible again.
            time.sleep(0.08)
            # Keep the captured desktop fully opaque. The toolbar and history
            # panel retain their own translucent CSS backgrounds.
            self._animate_window_opacity(window, 0.0, 1.0, duration=0.16)
            return capture
        except Exception:
            with self._window_lock:
                self._screenshot_active = False
                self._screenshot_closing = False
                self._pending_screenshot = None
            self._restore_screenshot_window(window)
            self._apply_window_opacity(window, self._window_opacity)
            self._hide_window(force=True)
            raise

    def get_pending_screenshot(self):
        with self._window_lock:
            return self._pending_screenshot

    def _finish_screenshot_native(self, window):
        """Hide the fullscreen editor before restoring the normal window."""
        try:
            # Keep the captured frame opaque until the native form is hidden.
            # Fading a fullscreen form to transparent exposes the live desktop
            # through DWM and causes a visible whole-screen flash.
            self._hide_window(force=True)
            self._wait_for_window_hidden(window, timeout=0.8)
            self._restore_screenshot_window(window)
            self._apply_window_opacity(window, self._window_opacity)
        finally:
            with self._window_lock:
                self._screenshot_active = False
                self._screenshot_closing = False
                self._pending_screenshot = None

    def close_screenshot(self, force=False):
        with self._window_lock:
            active = self._screenshot_active
            window = self.window
            if self._screenshot_closing:
                return {"ok": True}
            self._screenshot_closing = bool(active and window)
            self._pending_screenshot = None
        if not active or not window:
            return {"ok": True}

        if force:
            # Cancellation must not depend on a fade worker or a second click.
            self._finish_screenshot_native(window)
            return {"ok": True}

        # Use the same immediate hide path for Esc and normal exit. A native
        # opacity fade covers the entire monitor and visibly flashes the desktop.
        self._finish_screenshot_native(window)
        return {"ok": True}

    def take_screenshot(self, *_):
        try:
            self.capture_screenshot(notify=True)
        except Exception as exc:
            print(f"Screenshot error: {exc}")
            self.show_window()

    @staticmethod
    def _normalize_hotkey(value):
        """Normalize user-facing hotkeys to names accepted by ``keyboard``.

        The settings UI intentionally displays the familiar backtick key as
        ``Ctrl + ` ``.  The ``keyboard`` package does not recognize a literal
        backtick in a hotkey expression, however; its key name for that
        physical key is ``grave``.  Keep the display/config value unchanged
        and translate it only at registration time.
        """
        value = str(value or "").strip().lower()
        value = re.sub(r"\s*\+\s*", "+", value)
        value = re.sub(r"\s*,\s*", ",", value)
        value = value.replace("`", "grave")
        value = re.sub(r"\bbackquote\b", "grave", value)
        return value

    def _unregister_hotkeys(self):
        with self._window_lock:
            handles = self._hotkey_handles
            self._hotkey_handles = []
            self._hotkey_registered = False
        for handle in handles:
            try:
                keyboard.remove_hotkey(handle)
            except Exception:
                pass

    def _register_hotkeys(self, config=None):
        # A resume event and a settings update can arrive at the same time.
        # Serialize both paths so the recovery cannot remove a fresh binding.
        with self._hotkey_recovery_lock:
            return self._register_hotkeys_unlocked(config)

    def _register_hotkeys_unlocked(self, config=None):
        config = config or self.config.get()
        self._unregister_hotkeys()
        bindings = [
            ("面板呼出", config.get("hotkey", "ctrl+shift+space"), self.toggle_window),
            ("区域截图", config.get("screenshot_hotkey", "ctrl+`"), self.take_screenshot),
            ("剪贴板", config.get("clipboard_hotkey", "ctrl+shift+v"), self.show_clipboard),
        ]
        registered = []
        seen = set()
        for label, hotkey, callback in bindings:
            normalized = self._normalize_hotkey(hotkey)
            if not normalized or normalized in seen:
                print(f"跳过{label}快捷键：快捷键为空或与其他快捷键重复")
                continue
            seen.add(normalized)
            try:
                # Parse before installing so malformed settings do not leave a
                # partially installed listener behind.
                keyboard.parse_hotkey(normalized)
                registered.append(keyboard.add_hotkey(normalized, callback, suppress=False))
            except Exception as exc:
                print(f"Could not register {label} hotkey '{normalized}': {exc}")
        with self._window_lock:
            self._hotkey_handles = registered
            self._hotkey_registered = bool(registered)
        return bool(registered)

    @staticmethod
    def _reset_keyboard_state():
        """Clear phantom key state left by Windows while waking from sleep."""
        try:
            pressed_events = getattr(keyboard, "_pressed_events", None)
            pressed_events_lock = getattr(keyboard, "_pressed_events_lock", None)
            if pressed_events is not None and pressed_events_lock is not None:
                with pressed_events_lock:
                    pressed_events.clear()
            elif pressed_events is not None:
                pressed_events.clear()
        except Exception as exc:
            print(f"Keyboard pressed-state reset error: {exc}")

        try:
            logical_keys = getattr(keyboard, "_logically_pressed_keys", None)
            if logical_keys is not None:
                logical_keys.clear()
            listener = getattr(keyboard, "_listener", None)
            for name in ("active_modifiers", "modifier_states"):
                state = getattr(listener, name, None)
                if hasattr(state, "clear"):
                    state.clear()
        except Exception as exc:
            print(f"Keyboard modifier-state reset error: {exc}")

    @staticmethod
    def _event_name(value):
        return str(value or "").rsplit(".", 1)[-1].lower()

    def _schedule_hotkey_recovery(self, reason):
        with self._window_lock:
            if self._closing or self._hotkey_recovery_pending:
                return False
            self._hotkey_recovery_pending = True

        def recover():
            try:
                # The lock screen/input stack needs a moment to finish sending
                # its wake-up events before the state is rebuilt.
                time.sleep(1.5)
                with self._window_lock:
                    if self._closing:
                        return
                with self._hotkey_recovery_lock:
                    self._unregister_hotkeys()
                    # Remove any stale internal combinations before adding
                    # the app bindings back. This is needed when the wake-up
                    # key never produced a matching KEY_UP event.
                    try:
                        listener = getattr(keyboard, "_listener", None)
                        if hasattr(listener, "blocking_hotkeys"):
                            keyboard.unhook_all_hotkeys()
                    except Exception as exc:
                        print(f"Keyboard hotkey cleanup error: {exc}")
                    self._reset_keyboard_state()
                    registered = self._register_hotkeys_unlocked(self.config.get())
                print(f"Hotkeys recovered after {reason}: {registered}")
            except Exception as exc:
                print(f"Hotkey recovery error ({reason}): {exc}")
            finally:
                with self._window_lock:
                    self._hotkey_recovery_pending = False

        threading.Thread(
            target=recover,
            daemon=True,
            name="deskflow-hotkey-recovery",
        ).start()
        return True

    def _on_power_mode_changed(self, _sender, event):
        if self._event_name(getattr(event, "Mode", None)) == "resume":
            self._schedule_hotkey_recovery("power resume")

    def _on_session_switch(self, _sender, event):
        if self._event_name(getattr(event, "Reason", None)) == "sessionunlock":
            self._schedule_hotkey_recovery("session unlock")

    def _bind_power_events(self):
        with self._window_lock:
            if self._power_events_bound or self._closing:
                return False

        power_handler = None
        session_handler = None
        try:
            # pywebview loads pythonnet for the WinForms backend, but the
            # namespace is not guaranteed to be imported before this callback.
            import clr

            clr.AddReference("System")
            from Microsoft.Win32 import (
                PowerModeChangedEventHandler,
                SessionSwitchEventHandler,
                SystemEvents,
            )

            power_handler = PowerModeChangedEventHandler(self._on_power_mode_changed)
            session_handler = SessionSwitchEventHandler(self._on_session_switch)
            SystemEvents.PowerModeChanged += power_handler
            SystemEvents.SessionSwitch += session_handler
        except Exception as exc:
            print(f"Power event binding error: {exc}")
            try:
                if "SystemEvents" in locals() and power_handler:
                    SystemEvents.PowerModeChanged -= power_handler
                if "SystemEvents" in locals() and session_handler:
                    SystemEvents.SessionSwitch -= session_handler
            except Exception:
                pass
            return False

        with self._window_lock:
            if self._closing:
                try:
                    SystemEvents.PowerModeChanged -= power_handler
                    SystemEvents.SessionSwitch -= session_handler
                except Exception:
                    pass
                return False
            self._power_mode_handler = power_handler
            self._session_switch_handler = session_handler
            self._power_events_bound = True
        return True

    def _unbind_power_events(self):
        with self._window_lock:
            power_handler = self._power_mode_handler
            session_handler = self._session_switch_handler
            self._power_mode_handler = None
            self._session_switch_handler = None
            self._power_events_bound = False
        if not power_handler and not session_handler:
            return
        try:
            from Microsoft.Win32 import SystemEvents

            if power_handler:
                SystemEvents.PowerModeChanged -= power_handler
            if session_handler:
                SystemEvents.SessionSwitch -= session_handler
        except Exception as exc:
            print(f"Power event unbinding error: {exc}")

    def reload_hotkeys(self):
        with self._window_lock:
            if self._closing:
                return False
        return self._register_hotkeys(self.config.get())

    def quit_app(self, *_):
        with self._window_lock:
            if self._closing:
                return
            self._closing = True
            self._running = False
            self._foreground_monitor_stop.set()

        try:
            self._unbind_power_events()
        except Exception:
            pass
        try:
            self._unregister_hotkeys()
        except Exception:
            pass
        try:
            if self.tray:
                self.tray.stop()
        except Exception:
            pass
        try:
            with self._window_lock:
                window = self.window
            if window:
                window.destroy()
        except Exception:
            pass

    def _on_window_loaded(self, *_):
        """Enable external callbacks only after WebView2 has finished loading."""
        with self._window_lock:
            if self._closing:
                return
            # The tray process and global hotkeys are available immediately,
            # but the panel should stay hidden until the user invokes it.
            self._window_visible = False
            register_hotkeys = not self._hotkey_registered
            start_tray = not self._tray_started
            self._tray_started = True

        self.set_window_opacity(self._window_opacity, persist=False)
        self._bind_native_auto_hide()
        self._start_foreground_monitor()
        self._bind_power_events()
        if register_hotkeys:
            self._register_hotkeys()

        if start_tray:
            threading.Thread(target=self.run_tray, daemon=True, name="deskflow-tray").start()

    def _cleanup_webview_storage(self):
        storage_path = self._webview_storage_path
        if not storage_path:
            return
        try:
            shutil.rmtree(storage_path, ignore_errors=True)
        except Exception:
            pass

    def run_tray(self):
        menu = pystray.Menu(
            pystray.MenuItem("显示 / 隐藏面板", lambda icon, item: self.toggle_window(), default=True),
            pystray.MenuItem("立即截图", self.take_screenshot),
            pystray.MenuItem("退出 DeskFlow", self.quit_app),
        )
        self.tray = pystray.Icon(APP_NAME, make_tray_image(), APP_NAME, menu)
        self.tray.run()

    def run(self):
        _configure_webview_runtime()
        cfg = self.config.get()
        frontend_dist = self.base_dir / "frontend" / "dist" / "index.html"
        if cfg.get("dev_mode"):
            url = "http://127.0.0.1:5173"
        elif frontend_dist.exists():
            # Serve the built bundle over localhost. This avoids WebView2
            # file:// restrictions for ES modules and keeps asset URLs stable.
            url = str(frontend_dist)
        else:
            raise FileNotFoundError(
                f"前端构建产物不存在: {frontend_dist}. 请先在 frontend 目录执行 npm run build。"
            )

        self.window = webview.create_window(
            APP_NAME, url=url, js_api=self.api,
            width=int(cfg.get("window_width", 920)),
            height=int(cfg.get("window_height", 680)),
            min_size=(720, 260),
            frameless=True,
            hidden=True,
            # The marked header is handled by pywebview's drag-region bridge.
            # Keep easy_drag disabled so inputs and buttons remain interactive.
            easy_drag=False,
            on_top=False,
            background_color="#111522",
            transparent=False,
            text_select=True,
        )
        self.clipboard.start()
        self.window.events.loaded += self._on_window_loaded
        session_root = Path(tempfile.gettempdir()) / "DeskFlow" / "WebView2Sessions"
        session_root.mkdir(parents=True, exist_ok=True)
        self._webview_storage_path = Path(
            tempfile.mkdtemp(prefix="session-", dir=str(session_root))
        )
        webview.start(
            debug=bool(cfg.get("dev_mode")),
            http_server=False,
            private_mode=False,
            storage_path=str(self._webview_storage_path),
        )

if __name__ == "__main__":
    if sys.platform != "win32":
        print("DeskFlow MVP is designed for Windows 10/11.")
    DesktopApp().run()

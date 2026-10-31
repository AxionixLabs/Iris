from __future__ import annotations

import base64
import io
import json
import os
import sys
import threading
import uuid
from datetime import datetime
from pathlib import Path

import mss
from PIL import Image


class ScreenshotService:
    """Capture and persist screenshots without creating a second native UI."""

    def __init__(self, output_dir=None):
        default_dir = Path(os.getenv("USERPROFILE", str(Path.home()))) / "Pictures" / "DeskFlow"
        self.output_dir = self._normalize_output_dir(output_dir or default_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        user_dir = Path(os.getenv("APPDATA", str(Path.home()))) / "DeskFlow"
        user_dir.mkdir(parents=True, exist_ok=True)
        self.history_store = user_dir / "screenshot_history.json"
        self.history_lock = threading.RLock()
        self.history_limit = 60
        self.history = self._load_history()

    @staticmethod
    def _normalize_output_dir(value):
        expanded = os.path.expandvars(os.path.expanduser(str(value)))
        return Path(expanded).resolve()

    def set_output_dir(self, value):
        value = str(value or "").strip()
        if not value:
            raise ValueError("截图保存路径不能为空")
        output_dir = self._normalize_output_dir(value)
        output_dir.mkdir(parents=True, exist_ok=True)
        self.output_dir = output_dir
        return str(output_dir)

    def _load_history(self):
        try:
            data = json.loads(self.history_store.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data[:self.history_limit]
        except Exception:
            pass
        return []

    def _save_history(self):
        try:
            self.history_store.write_text(
                json.dumps(self.history, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        except Exception:
            pass

    @staticmethod
    def _image_to_data_url(image):
        buffer = io.BytesIO()
        image.save(buffer, "PNG", optimize=False)
        return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")

    @staticmethod
    def _image_from_data_url(data_url):
        if not str(data_url).startswith("data:image/"):
            raise ValueError("无效的截图数据")
        _, encoded = str(data_url).split(",", 1)
        return Image.open(io.BytesIO(base64.b64decode(encoded))).convert("RGB")

    @staticmethod
    def _capture_image():
        with mss.mss() as sct:
            # Monitor 1 is the primary display; monitor 0 is the complete
            # virtual desktop and can be wider than the fullscreen WebView.
            monitor = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
            shot = sct.grab(monitor)
            image = Image.frombytes("RGB", shot.size, shot.rgb)
            geometry = {
                "left": int(monitor.get("left", 0)),
                "top": int(monitor.get("top", 0)),
                "width": int(shot.width),
                "height": int(shot.height),
            }
        return image, geometry

    def capture_screen(self):
        """Capture the primary display and return data for the WebView editor."""
        image, geometry = self._capture_image()
        return {
            "ok": True,
            "data": self._image_to_data_url(image),
            **geometry,
        }

    def capture_fullscreen(self):
        image, _ = self._capture_image()
        return self._save_image(image)

    def capture_region(self):
        """Compatibility alias; selection is now performed by the WebView."""
        return self.capture_screen()

    def _save_image(self, image):
        filename = f"screenshot_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.png"
        path = self.output_dir / filename
        image.save(path, "PNG")
        return path

    @staticmethod
    def _unlink(path):
        try:
            if path:
                Path(path).unlink(missing_ok=True)
        except Exception:
            pass

    @staticmethod
    def _preview_data(path):
        try:
            data = Path(path).read_bytes()
            return "data:image/png;base64," + base64.b64encode(data).decode("ascii")
        except Exception:
            return ""

    def _write_preview(self, image, path):
        preview = image.copy()
        preview.thumbnail((280, 170), Image.Resampling.LANCZOS)
        preview.save(path, "PNG", optimize=True)

    def _trim_history(self):
        stale = self.history[self.history_limit:]
        self.history = self.history[:self.history_limit]
        for item in stale:
            for key in (
                "original_path",
                "original_preview_path",
                "annotated_path",
                "annotated_preview_path",
            ):
                self._unlink(item.get(key))

    def _public_history_item(self, item):
        return {
            "id": item.get("id", ""),
            "time": item.get("time", ""),
            "width": item.get("width", 0),
            "height": item.get("height", 0),
            "copied": bool(item.get("copied_at")),
            "saved": bool(item.get("saved_at")),
            "original_preview_data": self._preview_data(item.get("original_preview_path", "")),
            "annotated_preview_data": self._preview_data(item.get("annotated_preview_path", "")),
        }

    def create_history(self, data_url):
        """Persist a full capture separately from any later annotation result."""
        image = self._image_from_data_url(data_url)
        item_id = uuid.uuid4().hex
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        original_path = self.output_dir / f"screenshot_{stamp}_{item_id[:8]}_original.png"
        original_preview_path = self.output_dir / f"screenshot_{stamp}_{item_id[:8]}_original_preview.png"
        image.save(original_path, "PNG")
        self._write_preview(image, original_preview_path)
        item = {
            "id": item_id,
            "time": datetime.now().strftime("%H:%M:%S"),
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "width": image.width,
            "height": image.height,
            "original_path": str(original_path),
            "original_preview_path": str(original_preview_path),
        }
        with self.history_lock:
            self.history.insert(0, item)
            self._trim_history()
            self._save_history()
        return self._public_history_item(item)

    def ensure_history(self, item_id=None, original_data_url=None):
        with self.history_lock:
            if item_id and any(entry.get("id") == item_id for entry in self.history):
                return item_id
        if original_data_url:
            item = self.create_history(original_data_url)
            return item.get("id", "") if item else ""
        return str(item_id or "")

    def get_history(self):
        with self.history_lock:
            return [self._public_history_item(item) for item in self.history]

    def get_history_item(self, item_id):
        with self.history_lock:
            item = next((entry for entry in self.history if entry.get("id") == item_id), None)
            if not item:
                return {"ok": False, "message": "截图历史不存在"}
            original_path = item.get("original_path", "")
            width = item.get("width", 0)
            height = item.get("height", 0)
        try:
            return {
                "ok": True,
                "history_id": item_id,
                "data": self.to_data_url(original_path),
                "width": width,
                "height": height,
                "annotations": item.get("annotations", []),
                "selection": item.get("selection"),
            }
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    def delete_history(self, item_id):
        """Remove one saved history entry and all files owned by it."""
        item_id = str(item_id or "")
        with self.history_lock:
            index = next(
                (index for index, entry in enumerate(self.history)
                 if entry.get("id") == item_id),
                None,
            )
            if index is None:
                return {"ok": False, "message": "截图历史不存在"}
            item = self.history.pop(index)
            for key in (
                "original_path",
                "original_preview_path",
                "annotated_path",
                "annotated_preview_path",
            ):
                self._unlink(item.get(key))
            self._save_history()
        return {"ok": True, "message": "截图历史已删除"}

    @staticmethod
    def _editor_state(annotations=None, selection=None):
        try:
            normalized_annotations = json.loads(json.dumps(annotations or [], ensure_ascii=False))
        except Exception:
            normalized_annotations = []
        try:
            normalized_selection = json.loads(json.dumps(selection, ensure_ascii=False)) if selection else None
        except Exception:
            normalized_selection = None
        return normalized_annotations, normalized_selection

    def _write_history_annotation(self, item_id, image, annotations=None, selection=None):
        with self.history_lock:
            item = next((entry for entry in self.history if entry.get("id") == item_id), None)
            if not item:
                return False
            annotated_path = self.output_dir / f"screenshot_{item_id[:12]}_annotated.png"
            annotated_preview_path = self.output_dir / f"screenshot_{item_id[:12]}_annotated_preview.png"
            image.save(annotated_path, "PNG")
            self._write_preview(image, annotated_preview_path)
            item["annotated_path"] = str(annotated_path)
            item["annotated_preview_path"] = str(annotated_preview_path)
            item["annotations"], item["selection"] = self._editor_state(annotations, selection)
            return True

    def mark_history_saved(self, item_id, image, annotations=None, selection=None):
        if not item_id or not self._write_history_annotation(item_id, image, annotations, selection):
            return
        with self.history_lock:
            item = next((entry for entry in self.history if entry.get("id") == item_id), None)
            if item:
                item["saved_at"] = datetime.now().isoformat(timespec="seconds")
                self._save_history()

    def mark_history_copied(self, item_id, image, annotations=None, selection=None):
        if not item_id or not self._write_history_annotation(item_id, image, annotations, selection):
            return
        with self.history_lock:
            item = next((entry for entry in self.history if entry.get("id") == item_id), None)
            if item:
                item["copied_at"] = datetime.now().isoformat(timespec="seconds")
                self._save_history()

    def mark_history_copied_data(self, item_id, data_url, annotations=None, selection=None):
        try:
            self.mark_history_copied(item_id, self._image_from_data_url(data_url), annotations, selection)
        except Exception:
            pass

    def save_image_data(self, data_url, history_id=None, annotations=None, selection=None):
        try:
            image = self._image_from_data_url(data_url)
            path = self._save_image(image)
            self.mark_history_saved(history_id, image, annotations, selection)
            return {"ok": True, "path": str(path), "message": f"截图已保存到 {path}"}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    @staticmethod
    def to_data_url(file_path):
        """Return a browser-safe image URL for WebView2's HTTP page."""
        data = Path(file_path).read_bytes()
        return "data:image/png;base64," + base64.b64encode(data).decode("ascii")

    def copy_image(self, file_path):
        if sys.platform != "win32":
            return {"ok": False, "message": "图片剪贴板仅支持 Windows"}
        try:
            import win32clipboard
            import win32con

            source = str(file_path)
            if source.startswith("data:image/"):
                _, encoded = source.split(",", 1)
                image = Image.open(io.BytesIO(base64.b64decode(encoded))).convert("RGB")
            else:
                image = Image.open(file_path).convert("RGB")
            output = io.BytesIO()
            image.save(output, "BMP")
            data = output.getvalue()[14:]
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32con.CF_DIB, data)
            finally:
                win32clipboard.CloseClipboard()
            return {"ok": True, "message": "图片已复制"}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

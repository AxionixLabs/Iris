from __future__ import annotations

import base64
import hashlib
import io
import json
import threading
import uuid
from datetime import datetime
from pathlib import Path

import pyperclip
from PIL import Image, ImageGrab


class ClipboardManager:
    def __init__(self, config):
        self.config = config
        self.items = []
        self.last_text = None
        self.last_image_signature = None
        self.lock = threading.RLock()
        self._stop = threading.Event()
        self.store_path = config.user_dir / "clipboard_history.json"
        self.image_dir = config.user_dir / "clipboard_images"
        self.image_dir.mkdir(parents=True, exist_ok=True)
        try:
            self.items = json.loads(self.store_path.read_text(encoding="utf-8"))[:self.limit]
            self.last_text = pyperclip.paste()
        except Exception:
            self.items = []

        try:
            current_image = ImageGrab.grabclipboard()
            if isinstance(current_image, Image.Image):
                self.last_image_signature = self._image_signature(current_image)
        except Exception:
            pass

    @property
    def limit(self):
        return max(10, min(500, int(self.config.get().get("clipboard_history_limit", 100))))

    def start(self):
        threading.Thread(target=self._poll, daemon=True, name="clipboard-monitor").start()

    def _poll(self):
        while not self._stop.is_set():
            try:
                text = pyperclip.paste()
                if isinstance(text, str) and text.strip() and text != self.last_text:
                    self.last_text = text
                    self.add_text(text)
            except Exception:
                pass

            try:
                image = ImageGrab.grabclipboard()
                if isinstance(image, Image.Image):
                    signature = self._image_signature(image)
                    if signature != self.last_image_signature:
                        self.last_image_signature = signature
                        self.add_image(image, signature)
            except Exception:
                pass
            self._stop.wait(0.7)

    @staticmethod
    def _image_signature(image):
        digest = hashlib.sha1()
        digest.update(str(image.size).encode("ascii"))
        digest.update(image.convert("RGB").tobytes())
        return digest.hexdigest()

    def add_text(self, text):
        text = text.strip()
        if not text:
            return
        with self.lock:
            self.items = [
                item for item in self.items
                if item.get("type", "text") != "text" or item.get("text") != text
            ]
            self.items.insert(
                0,
                {
                    "id": uuid.uuid4().hex,
                    "type": "text",
                    "text": text[:20000],
                    "time": datetime.now().strftime("%H:%M:%S"),
                },
            )
            self._trim_and_save()

    def add_image(self, image, signature=None):
        if not isinstance(image, Image.Image):
            return
        signature = signature or self._image_signature(image)
        item_id = uuid.uuid4().hex
        image_path = self.image_dir / f"{item_id}.png"
        preview_path = self.image_dir / f"{item_id}_preview.png"
        try:
            image.convert("RGBA").save(image_path, "PNG")
            preview = image.convert("RGB")
            preview.thumbnail((420, 220), Image.Resampling.LANCZOS)
            preview.save(preview_path, "PNG", optimize=True)
        except Exception:
            return

        with self.lock:
            duplicates = [item for item in self.items if item.get("image_signature") == signature]
            self.items = [item for item in self.items if item.get("image_signature") != signature]
            for item in duplicates:
                for key in ("image_path", "preview_path"):
                    try:
                        Path(item.get(key, "")).unlink(missing_ok=True)
                    except Exception:
                        pass
            self.items.insert(
                0,
                {
                    "id": item_id,
                    "type": "image",
                    "text": "",
                    "image_path": str(image_path),
                    "preview_path": str(preview_path),
                    "image_signature": signature,
                    "width": image.width,
                    "height": image.height,
                    "time": datetime.now().strftime("%H:%M:%S"),
                },
            )
            self._trim_and_save()

    def _trim_and_save(self):
        stale = self.items[self.limit:]
        self.items = self.items[:self.limit]
        for item in stale:
            if item.get("type") == "image":
                for key in ("image_path", "preview_path"):
                    try:
                        Path(item.get(key, "")).unlink(missing_ok=True)
                    except Exception:
                        pass
        self._save()

    def _save(self):
        try:
            self.store_path.write_text(json.dumps(self.items, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    @staticmethod
    def _preview_data(path):
        try:
            data = Path(path).read_bytes()
            return "data:image/png;base64," + base64.b64encode(data).decode("ascii")
        except Exception:
            return ""

    def _public_item(self, item):
        public = {
            key: value
            for key, value in item.items()
            if key not in {"image_path", "preview_path", "image_signature"}
        }
        if item.get("type", "text") == "image":
            public["image_data"] = self._preview_data(item.get("preview_path", ""))
        return public

    def search(self, query=""):
        query = (query or "").lower().strip()
        with self.lock:
            result = []
            for item in self.items:
                if item.get("type", "text") == "image":
                    searchable = f"图片 image {item.get('width', '')}x{item.get('height', '')}"
                else:
                    searchable = item.get("text", "")
                if not query or query in searchable.lower():
                    result.append(self._public_item(item))
            return result

    @staticmethod
    def _copy_image(path):
        try:
            import win32clipboard
            import win32con

            image = Image.open(path).convert("RGB")
            output = io.BytesIO()
            image.save(output, "BMP")
            data = output.getvalue()[14:]
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32con.CF_DIB, data)
            finally:
                win32clipboard.CloseClipboard()
            return {"ok": True, "message": "图片已复制到剪贴板"}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    def copy(self, item_id):
        with self.lock:
            item = next((item for item in self.items if item["id"] == item_id), None)
        if not item:
            return {"ok": False, "message": "记录不存在"}
        if item.get("type", "text") == "image":
            return self._copy_image(item.get("image_path", ""))
        pyperclip.copy(item.get("text", ""))
        return {"ok": True, "message": "已复制到剪贴板"}

    def clear(self):
        with self.lock:
            image_items = [item for item in self.items if item.get("type") == "image"]
            self.items = []
            for item in image_items:
                for key in ("image_path", "preview_path"):
                    try:
                        Path(item.get(key, "")).unlink(missing_ok=True)
                    except Exception:
                        pass
            self._save()
        return {"ok": True}

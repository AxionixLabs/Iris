import json
import os
from pathlib import Path
from threading import RLock

class ConfigStore:
    def __init__(self, default_path: Path):
        self.default_path = default_path
        self.user_dir = Path(os.getenv("APPDATA", str(Path.home()))) / "DeskFlow"
        self.user_dir.mkdir(parents=True, exist_ok=True)
        self.path = self.user_dir / "config.json"
        self.lock = RLock()
        defaults = {}
        if default_path.exists():
            try:
                defaults = json.loads(default_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        if not self.path.exists():
            self.path.write_text(json.dumps(defaults, ensure_ascii=False, indent=2), encoding="utf-8")
        self.defaults = defaults

    def get(self):
        with self.lock:
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
            except Exception:
                data = {}
            return {**self.defaults, **data}

    def update(self, patch):
        with self.lock:
            data = self.get()
            data.update(patch)
            self.path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            return data

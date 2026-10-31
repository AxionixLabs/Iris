from __future__ import annotations
import os
import subprocess
import webbrowser
from pathlib import Path
from urllib.parse import urlparse

class Launcher:
    def __init__(self):
        self.roots = self._roots()

    def _roots(self):
        home = Path.home()
        appdata = Path(os.getenv("APPDATA", home / "AppData/Roaming"))
        programdata = Path(os.getenv("PROGRAMDATA", "C:/ProgramData"))
        return [
            home / "Desktop",
            appdata / "Microsoft/Windows/Start Menu/Programs",
            programdata / "Microsoft/Windows/Start Menu/Programs",
            home / "Documents",
            home / "Downloads",
        ]

    def search(self, query: str, limit: int = 40):
        query = (query or "").strip()
        if not query:
            return self._popular()
        lower = query.lower()
        results = []
        # URL support
        if lower.startswith(("https://", "http://")) or ("." in lower and " " not in lower and "\\" not in lower):
            url = query if lower.startswith(("http://", "https://")) else "https://" + query
            results.append({"name": f"打开网页：{query}", "path": url, "kind": "web", "detail": "在默认浏览器中打开"})
        # Search a limited set of user-facing folders; don't recursively index the whole disk.
        count = 0
        for root in self.roots:
            if not root.exists():
                continue
            try:
                for current, dirs, files in os.walk(root):
                    depth = len(Path(current).relative_to(root).parts)
                    dirs[:] = dirs[:40] if depth < 2 else []
                    for name in files:
                        path = Path(current) / name
                        if lower in name.lower():
                            suffix = path.suffix.lower()
                            if suffix in {".lnk", ".url", ".exe", ".bat", ".cmd", ".ps1"} or root.name in {"Desktop", "Documents", "Downloads"}:
                                results.append({
                                    "name": path.stem,
                                    "path": str(path),
                                    "kind": "app" if suffix in {".lnk", ".exe", ".bat", ".cmd", ".ps1"} else "file",
                                    "detail": str(path.parent),
                                })
                                count += 1
                                if count >= limit:
                                    break
                    if count >= limit:
                        break
            except (PermissionError, OSError):
                continue
            if count >= limit:
                break
        return results[:limit] or [{"name": "没有找到匹配项", "path": "", "kind": "empty", "detail": "尝试更短的关键词"}]

    def _popular(self):
        return [
            {"name": "打开下载文件夹", "path": str(Path.home() / "Downloads"), "kind": "folder", "detail": "常用位置"},
            {"name": "打开桌面", "path": str(Path.home() / "Desktop"), "kind": "folder", "detail": "常用位置"},
            {"name": "打开 ChatGPT", "path": "https://chatgpt.com", "kind": "web", "detail": "网页"},
            {"name": "打开 GitHub", "path": "https://github.com", "kind": "web", "detail": "网页"},
        ]

    def launch(self, target: str):
        if not target:
            return {"ok": False, "message": "目标为空"}
        try:
            if target.startswith(("https://", "http://")):
                webbrowser.open(target)
            else:
                path = Path(target)
                if not path.exists():
                    # A shortcut may still be valid but hidden; let Windows Shell resolve it.
                    if target.lower().endswith((".lnk", ".url")):
                        os.startfile(target)
                    else:
                        return {"ok": False, "message": "文件不存在"}
                else:
                    os.startfile(str(path))
            return {"ok": True, "message": "已启动"}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

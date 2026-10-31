import sys
from pathlib import Path

class StartupManager:
    RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
    VALUE_NAME = "DeskFlow"

    def enabled(self):
        if sys.platform != "win32":
            return False
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.RUN_KEY) as key:
                winreg.QueryValueEx(key, self.VALUE_NAME)
                return True
        except Exception:
            return False

    def set_enabled(self, enabled: bool):
        if sys.platform != "win32":
            return {"ok": False, "message": "开机启动仅支持 Windows"}
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
                if enabled:
                    exe = sys.executable
                    script = str(Path(__file__).resolve().parent.parent / "main.py")
                    command = f'"{exe}" "{script}"'
                    winreg.SetValueEx(key, self.VALUE_NAME, 0, winreg.REG_SZ, command)
                else:
                    try:
                        winreg.DeleteValue(key, self.VALUE_NAME)
                    except FileNotFoundError:
                        pass
            return {"ok": True, "enabled": bool(enabled)}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

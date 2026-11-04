# DeskFlow native WebView2 host

This host keeps the existing React UI and replaces the Python/pywebview window
and API layer with a native WinForms + WebView2 process.

Build from the repository root:

```powershell
.\native-host\build.ps1
```

Run:

```powershell
.\native-host\bin\DeskFlow.Native.exe
```

Create the single-file distributable launcher:

```powershell
.\native-host\package.ps1
```

The output is `dist\DeskFlow.exe`. It embeds the native host, WebView2 loader
assemblies and frontend assets. On first run it extracts the matching build to
`%LOCALAPPDATA%\DeskFlow\App` and starts it from there. The system WebView2
Runtime, adb and scrcpy remain external prerequisites.

The app shows the main window by default. Its first run opens the Android device
tools; later runs restore the last main page and settings section. Pass
`--hidden` to start in the tray only. Existing config, clipboard history and
screenshot history remain under `%APPDATA%\DeskFlow`.
The fixed WebView2 profile is `%LOCALAPPDATA%\DeskFlow\WebView2Native`.

The Python entry point is intentionally unchanged and remains available during
the migration period.

## Android device tools

The **手机工具** page uses Android Debug Bridge (`adb`) to inspect connected
Android devices and capture `logcat` output. Its low-latency live screen connects
directly to the scrcpy server, decodes H.264 through WebCodecs and draws the
result in the WebView2 canvas; no external scrcpy window is embedded. DeskFlow
still uses the regular `scrcpy` executable for screen recording when available.
Install Android Platform Tools and scrcpy, put `adb.exe` and `scrcpy.exe` on
`PATH`, then enable USB debugging on the phone and approve the computer when
prompted.

Logs and recordings are saved to:

```text
%USERPROFILE%\Documents\DeskFlow\DeviceTools
```

The log application list is read from `%APPDATA%\DeskFlow\config.json`.
DeskFlow always adds an `全部` option; add any application-specific entries as
name/package pairs:

```json
"android_log_apps": [
  { "name": "示例应用", "package": "com.example.app" }
]
```

Application-specific capture requires the selected application process to be
running on the device when capture starts.

The live screen supports pointer/touch gestures, display power toggling, the Android
back action and keyboard/text injection through scrcpy's control socket. Screen recordings are
limited to three minutes; Android's native `screenrecord` remains the fallback
when scrcpy is unavailable.

Phone monitoring captures full `logcat` output and records consecutive
five-minute scrcpy segments in an isolated session tree:

```text
DeviceTools\PhoneMonitor\<device name>\<start time>\
  logs\
  videos\
```

Stopping a monitoring session requires the user to confirm whether a bug was
found. Sessions without a bug are deleted. Bug sessions filter logs by the
selected application, trim and join video around the selected time point with
Windows MediaComposition, and produce a ZIP archive in the session directory.

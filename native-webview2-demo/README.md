# DeskFlow Native WebView2 Glass Demo

This is an isolated proof of concept. It does not modify or depend on the running DeskFlow application.

## Build

From the repository root:

```powershell
& .\native-webview2-demo\build.ps1
```

## Run

```powershell
& .\native-webview2-demo\bin\DeskFlow.GlassDemo.exe
```

The demo provides three native backdrop modes:

- Acrylic blur
- Windows 11 Mica
- Solid background

The page itself remains transparent. Window commands and backdrop changes are sent from WebView2 JavaScript to the C# host with `WebMessageReceived`.

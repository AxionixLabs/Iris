param([switch]$SkipWebView, [string]$HotkeyStressReportRoot)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.tmp\window-visibility'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$references = @(
    'System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll',
    'System.Web.Extensions.dll', 'System.Security.dll', 'System.Net.Http.dll',
    'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll',
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll',
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll'
)
$references += @('Foundation', 'Graphics', 'Media', 'Storage', 'Data', 'UI') | ForEach-Object {
    "C:\Windows\System32\WinMetadata\Windows.$_.winmd"
}
$references += @('Core', 'WinForms') | ForEach-Object {
    Join-Path $sdk.ManagedPath "Microsoft.Web.WebView2.$_.dll"
}
$arguments = @('/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
    '/main:MainWindowVisibilitySmoke', "/out:$output\MainWindowVisibilitySmoke.exe")
$arguments += $references | ForEach-Object { "/reference:$_" }
$arguments += Get-ChildItem -LiteralPath (Join-Path $repo 'native-host\src') -Filter '*.cs' -Recurse |
    Sort-Object FullName | ForEach-Object { $_.FullName }
$arguments += Join-Path $PSScriptRoot 'MainWindowVisibilitySmoke.cs'
$arguments += Join-Path $PSScriptRoot 'MainWindowGeometrySmoke.cs'
$arguments += Join-Path $PSScriptRoot 'HotkeyActivationStress.cs'
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Window visibility smoke compilation failed' }
Copy-Item -LiteralPath (Join-Path $repo 'config.json') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $repo 'version.json') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.Core.dll') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.WinForms.dll') -Destination $output -Force
Copy-Item -LiteralPath $sdk.LoaderPath -Destination $output -Force
$smoke = Join-Path $output 'MainWindowVisibilitySmoke.exe'
if ($HotkeyStressReportRoot) {
    $frontendOutput = Join-Path $output 'frontend'
    New-Item -ItemType Directory -Force -Path $frontendOutput | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo 'frontend\dist') -Destination $frontendOutput -Recurse -Force
    & $smoke --hotkey-stress $HotkeyStressReportRoot
    if ($LASTEXITCODE -ne 0) { throw 'Hotkey stress failed' }
    return
}
& $smoke
if ($LASTEXITCODE -ne 0) { throw 'Window visibility state smoke failed' }
if (-not $SkipWebView) {
    $frontendOutput = Join-Path $output 'frontend'
    New-Item -ItemType Directory -Force -Path $frontendOutput | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo 'frontend\dist') -Destination $frontendOutput -Recurse -Force
    foreach ($mode in @('standard', 'separate', 'cold-hotkey', 'cold-notification')) {
        & $smoke --webview $mode
        if ($LASTEXITCODE -ne 0) { throw "Window visibility WebView smoke failed: $mode" }
    }
}

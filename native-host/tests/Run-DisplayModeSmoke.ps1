param([switch]$SkipFrontend, [switch]$SkipScreenCapture, [switch]$RecordsOnly, [switch]$ScreenshotToolbarOnly, [switch]$CoastalThemeOnly, [switch]$ThemeCatalogOnly, [switch]$ThemeSystemOnly, [switch]$ScreenshotStartupOnly)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.tmp\display-mode'
New-Item -ItemType Directory -Force -Path $output | Out-Null
if (-not $SkipFrontend) {
    Push-Location (Join-Path $repo 'frontend')
    try {
        & npm.cmd run typecheck
        if ($LASTEXITCODE -ne 0) { throw 'Frontend typecheck failed' }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
    } finally { Pop-Location }
}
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
    '/main:DisplayModeSmoke', "/out:$output\DeskFlow.DisplayModeSmoke.exe")
$arguments += $references | ForEach-Object { "/reference:$_" }
$arguments += Get-ChildItem -LiteralPath (Join-Path $repo 'native-host\src') -Filter '*.cs' -Recurse |
    Sort-Object FullName | ForEach-Object { $_.FullName }
$arguments += Join-Path $PSScriptRoot 'DisplayModeSmoke.cs'
$arguments += Join-Path $PSScriptRoot 'RecordWindowsSmoke.cs'
$arguments += Join-Path $PSScriptRoot 'ScreenshotToolbarThemeSmoke.cs'
$arguments += Join-Path $PSScriptRoot 'CoastalThemeSmoke.cs'
$arguments += Join-Path $PSScriptRoot 'ThemePackageCatalogSmoke.cs'
$arguments += Join-Path $PSScriptRoot 'ThemeSystemSmoke.cs'
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Display mode smoke compilation failed' }
Copy-Item -LiteralPath (Join-Path $repo 'config.json') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $repo 'version.json') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.Core.dll') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.WinForms.dll') -Destination $output -Force
Copy-Item -LiteralPath $sdk.LoaderPath -Destination $output -Force
$frontendOutput = Join-Path $output 'frontend'
New-Item -ItemType Directory -Force -Path $frontendOutput | Out-Null
Copy-Item -LiteralPath (Join-Path $repo 'frontend\dist') -Destination $frontendOutput -Recurse -Force
if ($ThemeSystemOnly) {
    & node (Join-Path $repo 'frontend\tests\buildThemeBundleFixture.mjs') (Join-Path $output 'external-probe.dftheme')
    if ($LASTEXITCODE -ne 0) { throw 'External theme fixture failed' }
}
[string[]]$smokeArguments = if ($SkipScreenCapture) { @('--skip-screen-capture') } else { @() }
if ($RecordsOnly) { $smokeArguments += '--records-only' }
if ($ScreenshotToolbarOnly) { $smokeArguments += '--screenshot-toolbar-only' }
if ($CoastalThemeOnly) { $smokeArguments += '--coastal-only' }
if ($ThemeCatalogOnly) { $smokeArguments += '--theme-catalog-only' }
if ($ThemeSystemOnly) { $smokeArguments += '--theme-system-only' }
if ($ScreenshotStartupOnly) { $smokeArguments += '--screenshot-startup-only' }
& (Join-Path $output 'DeskFlow.DisplayModeSmoke.exe') @smokeArguments
if ($LASTEXITCODE -ne 0) { throw 'Display mode smoke failed' }

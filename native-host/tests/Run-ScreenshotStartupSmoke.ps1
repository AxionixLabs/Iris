param([switch]$SkipFrontend)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$output=Join-Path $repo '.tmp\screenshot-startup'
$sdk=& (Join-Path $repo 'native-host\resolve-webview2.ps1')
New-Item -ItemType Directory -Force -Path $output | Out-Null
if (-not $SkipFrontend) {
    & npm.cmd --prefix (Join-Path $repo 'frontend') run typecheck
    if ($LASTEXITCODE -ne 0) { throw 'Frontend typecheck failed' }
    & npm.cmd --prefix (Join-Path $repo 'frontend') run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
}
$arguments=@('/nologo','/target:exe','/platform:x64','/codepage:65001',"/out:$output\ScreenshotStartupSmoke.exe")
$references=@('System.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll','System.Web.Extensions.dll',
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll',
    (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.Core.dll'),
    (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.WinForms.dll'))
$arguments+=$references | ForEach-Object { "/reference:$_" }
$arguments+=@((Join-Path $PSScriptRoot 'ScreenshotStartupSmoke.cs'),
    (Join-Path $repo 'native-host\src\Host\WebViewDialogForm.cs'),
    (Join-Path $repo 'native-host\src\Host\ScreenshotPreviewControl.cs'),
    (Join-Path $repo 'native-host\src\Services\ScreenshotCapture.cs'),
    (Join-Path $repo 'native-host\src\Platform\Windows\WindowsAcrylicBackdrop.cs'),
    (Join-Path $repo 'native-host\src\Interop\NativeMethods.cs'))
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Screenshot smoke compilation failed' }
Copy-Item -Path (Join-Path $sdk.ManagedPath '*.dll') -Destination $output -Force
Copy-Item -LiteralPath $sdk.LoaderPath -Destination $output -Force
$cache=Join-Path $output 'themes'
$frontend=Join-Path $repo 'frontend\dist'
& node (Join-Path $repo 'frontend\tests\buildScreenshotFixture.mjs') $cache $frontend
if ($LASTEXITCODE -ne 0) { throw 'Screenshot theme fixture failed' }
foreach ($theme in @('classic','coast','ink')) {
    foreach ($tone in @('dark','light')) {
        Write-Output "Checking screenshot startup: $theme $tone"
        & (Join-Path $output 'ScreenshotStartupSmoke.exe') $frontend $cache $theme $tone
        if ($LASTEXITCODE -ne 0) { throw "Screenshot startup smoke failed: $theme $tone" }
    }
}

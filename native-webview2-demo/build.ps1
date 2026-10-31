$ErrorActionPreference = 'Stop'

$demoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $demoRoot
$webviewLib = Join-Path $repoRoot '.venv\Lib\site-packages\webview\lib'
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output = Join-Path $demoRoot 'bin'

if (-not (Test-Path $compiler)) {
    throw "C# compiler not found: $compiler"
}
if (-not (Test-Path (Join-Path $webviewLib 'Microsoft.Web.WebView2.WinForms.dll'))) {
    throw 'WebView2 assemblies were not found. Install pywebview in the project virtual environment first.'
}

New-Item -ItemType Directory -Force -Path $output | Out-Null

& $compiler `
    /nologo `
    /target:winexe `
    /platform:x64 `
    /codepage:65001 `
    /out:"$output\DeskFlow.GlassDemo.exe" `
    /reference:System.dll `
    /reference:System.Core.dll `
    /reference:System.Drawing.dll `
    /reference:System.Windows.Forms.dll `
    /reference:"$webviewLib\Microsoft.Web.WebView2.Core.dll" `
    /reference:"$webviewLib\Microsoft.Web.WebView2.WinForms.dll" `
    "$demoRoot\Program.cs"

if ($LASTEXITCODE -ne 0) {
    throw "C# compilation failed with exit code $LASTEXITCODE"
}

Copy-Item "$demoRoot\demo.html" "$output\demo.html" -Force
Copy-Item "$webviewLib\Microsoft.Web.WebView2.Core.dll" $output -Force
Copy-Item "$webviewLib\Microsoft.Web.WebView2.WinForms.dll" $output -Force
Copy-Item "$webviewLib\runtimes\win-x64\native\WebView2Loader.dll" $output -Force

Write-Host "Built: $output\DeskFlow.GlassDemo.exe"

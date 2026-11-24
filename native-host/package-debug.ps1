param(
    [switch]$SkipBuild,
    [Alias('Version')]
    [string]$VersionOverride = '0.2.3-debug',
    [string]$OutputRoot = ''
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$binRoot = Join-Path $hostRoot 'bin'
$version = $VersionOverride.Trim()
$outputBase = if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
    Join-Path $repoRoot 'output'
} else {
    [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputRoot))
}
$packageName = "DeskFlow-$version-portable"
$staging = Join-Path $outputBase $packageName
$archive = Join-Path $outputBase ($packageName + '.zip')

if ([string]::IsNullOrWhiteSpace($version)) {
    throw 'A debug package version is required.'
}

if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1') -VersionOverride $version -DebugBuild
    if ($LASTEXITCODE -ne 0) { throw "Debug build failed with exit code $LASTEXITCODE" }
}

$builtVersionPath = Join-Path $binRoot 'version.json'
if (-not (Test-Path -LiteralPath $builtVersionPath)) {
    throw 'Debug build output is missing version.json.'
}
$builtVersionInfo = Get-Content -LiteralPath $builtVersionPath -Raw | ConvertFrom-Json
if ([string]$builtVersionInfo.version -ne $version) {
    throw "Built version $($builtVersionInfo.version) does not match package version $version."
}
if (-not [bool]$builtVersionInfo.debugVersionEditable) {
    throw 'The build output is not marked as a Debug build.'
}

$requiredFiles = @(
    'DeskFlow.Native.exe',
    'DeskFlow.Updater.exe',
    'config.json',
    'version.json',
    'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll'
)
foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $binRoot $file) -PathType Leaf)) {
        throw "Debug build output is missing $file."
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $binRoot 'frontend\dist\index.html') -PathType Leaf)) {
    throw 'Debug build output is missing frontend/dist/index.html.'
}

$runtimeCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\EdgeWebView\Application'),
    (Join-Path ${env:ProgramFiles} 'Microsoft\EdgeWebView\Application')
) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and (Test-Path -LiteralPath $_) }
$runtimeSource = $null
foreach ($root in $runtimeCandidates) {
    $candidate = Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'msedgewebview2.exe') } |
        Sort-Object { try { [version]$_.Name } catch { [version]'0.0.0.0' } } -Descending |
        Select-Object -First 1
    if ($candidate) {
        $runtimeSource = $candidate.FullName
        break
    }
}
if (-not $runtimeSource) {
    throw 'A local WebView2 Runtime was not found. Install WebView2 Runtime before creating a complete portable package.'
}

if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
}
if (Test-Path -LiteralPath $archive) {
    Remove-Item -LiteralPath $archive -Force
}
New-Item -ItemType Directory -Force -Path $staging | Out-Null

foreach ($file in $requiredFiles) {
    Copy-Item -LiteralPath (Join-Path $binRoot $file) -Destination (Join-Path $staging $file) -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $staging 'frontend') | Out-Null
Copy-Item -LiteralPath (Join-Path $binRoot 'frontend\dist') -Destination (Join-Path $staging 'frontend\dist') -Recurse -Force
Copy-Item -LiteralPath $runtimeSource -Destination (Join-Path $staging 'WebView2Runtime') -Recurse -Force

@('@echo off', 'setlocal', 'cd /d "%~dp0"', 'if not exist "DeskFlow.Native.exe" (', '  echo DeskFlow.Native.exe is missing.', '  pause', '  exit /b 1', ')', 'start "DeskFlow Debug" "%~dp0DeskFlow.Native.exe"', 'endlocal'
) | Set-Content -LiteralPath (Join-Path $staging 'Run-DeskFlow-Debug.cmd') -Encoding ascii

@"
DeskFlow $version portable Debug package
=======================================

运行方式：双击 Run-DeskFlow-Debug.cmd。

此目录包含：
- DeskFlow Native 宿主、前端资源和 WebView2 SDK 组件
- 固定版本 WebView2 Runtime，不需要安装 WebView2
- 调试版本标记，设置页可以查看和修改调试版本号

Android 设备功能仍需要 adb、scrcpy 和 ffmpeg。可将这些工具放在本目录、对应工具目录或系统 PATH 中。
用户配置、日志和设备数据继续保存到当前 Windows 用户目录，不会写入程序目录。
"@ | Set-Content -LiteralPath (Join-Path $staging 'README.txt') -Encoding utf8

Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $archive -CompressionLevel Optimal
$archiveFile = Get-Item -LiteralPath $archive
$stagingSize = (Get-ChildItem -LiteralPath $staging -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ("Portable Debug package: {0} ({1:N2} MB compressed, {2:N2} MB unpacked)" -f $archiveFile.FullName, ($archiveFile.Length / 1MB), ($stagingSize / 1MB))

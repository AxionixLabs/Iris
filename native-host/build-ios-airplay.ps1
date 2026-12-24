param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'bin\tools\ios-pack'),
    [switch]$Package
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$airplayRoot = Join-Path $hostRoot 'ios-airplay'
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $compiler)) {
    throw "C# compiler not found: $compiler"
}
if (-not (Test-Path -LiteralPath $airplayRoot)) {
    throw "iOS AirPlay source directory not found: $airplayRoot"
}

$output = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $output | Out-Null

$sources = @()
$sources += Get-ChildItem -LiteralPath (Join-Path $airplayRoot 'FairPlay') -Filter '*.cs' | Sort-Object Name | ForEach-Object { $_.FullName }
$sources += Get-ChildItem -LiteralPath (Join-Path $airplayRoot 'src') -Filter '*.cs' | Sort-Object Name | ForEach-Object { $_.FullName }

$resources = @()
1..10 | ForEach-Object {
    $tablePath = Join-Path $airplayRoot ("Resources\table_s$_.bin")
    if (-not (Test-Path -LiteralPath $tablePath)) { throw "Missing FairPlay table: $tablePath" }
    $resources += "/resource:$tablePath,AirPlay.Resources.table_s$_.bin"
}

$exePath = Join-Path $output 'Iris.AirPlay.exe'
& $compiler `
    /nologo `
    /optimize+ `
    /target:exe `
    /platform:x64 `
    /codepage:65001 `
    /out:"$exePath" `
    /reference:System.dll `
    /reference:System.Core.dll `
    /reference:System.Numerics.dll `
    /reference:System.Xml.dll `
    /reference:System.Web.Extensions.dll `
    $resources `
    $sources

if ($LASTEXITCODE -ne 0) {
    throw "Iris.AirPlay compilation failed with exit code $LASTEXITCODE"
}

$licenseSrc = Join-Path $airplayRoot 'LICENSE-AirPlay.txt'
if (Test-Path -LiteralPath $licenseSrc) {
    Copy-Item -LiteralPath $licenseSrc -Destination (Join-Path $output 'LICENSE-AirPlay.txt') -Force
}

$versionInfo = Get-Content -LiteralPath (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json
$patchVersion = [string]$versionInfo.version
$patchDescription = '提供 iPhone USB 识别、智能日志与崩溃/沙盒日志抓取、AirPlay 实时投屏与录屏提单能力'
$utf8NoBom = [Text.UTF8Encoding]::new($false)

$manifest = [ordered]@{
    id = 'iris-ios-patch'
    name = 'iOS 设备支持补丁包'
    description = $patchDescription
    version = $patchVersion
    entry = 'Iris.AirPlay.exe'
    installDir = '%LOCALAPPDATA%\Iris\Tools\ios-pack'
} | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText((Join-Path $output 'manifest.json'), $manifest, $utf8NoBom)

Write-Host "Built standalone iOS patch payload: $exePath"

if ($Package) {
    $packDistDir = Join-Path $repoRoot 'dist\ios-pack'
    New-Item -ItemType Directory -Force -Path $packDistDir | Out-Null
    $zipName = "Iris-iOS-Patch-$patchVersion.zip"
    $zipPath = Join-Path $packDistDir $zipName
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    Compress-Archive -Path (Join-Path $output '*') -DestinationPath $zipPath -CompressionLevel Optimal

    $zipFile = Get-Item -LiteralPath $zipPath
    $sha256 = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    $index = [ordered]@{
        schemaVersion = 1
        id = 'iris-ios-patch'
        name = 'iOS 设备支持补丁包'
        description = $patchDescription
        version = $patchVersion
        size = $zipFile.Length
        sha256 = $sha256
        fileName = $zipName
        downloadUrl = "/iris/ios-pack/$zipName"
    } | ConvertTo-Json -Depth 4
    $indexPath = Join-Path $packDistDir 'index.json'
    [IO.File]::WriteAllText($indexPath, $index, $utf8NoBom)

    Write-Host "Packaged Z-drive iOS patch directory: $packDistDir"
    Write-Host "  ZIP   : $zipPath ($($zipFile.Length) bytes, sha256=$sha256)"
    Write-Host "  INDEX : $indexPath"
    Write-Host "Copy the 'ios-pack' folder into Z:\iris\ios-pack\ to publish."
}

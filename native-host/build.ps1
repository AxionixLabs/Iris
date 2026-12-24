param(
    [switch]$SkipFrontend,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [switch]$DebugBuild,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'bin')
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$frontendRoot = Join-Path $repoRoot 'frontend'
. (Join-Path $hostRoot 'version-checks.ps1')
$buildVersion = Get-IrisProjectVersion -Root $repoRoot -Requested $VersionOverride -DebugMode:$DebugBuild
$webviewPackage = & (Join-Path $hostRoot 'resolve-webview2.ps1')
$webviewLib = $webviewPackage.ManagedPath
$webviewLoader = $webviewPackage.LoaderPath
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output = [IO.Path]::GetFullPath($OutputDirectory)
$icon = Join-Path $hostRoot 'Iris.ico'
$sourceRoot = Join-Path $hostRoot 'src'
$versionFile = Join-Path $repoRoot 'version.json'
$updaterSource = Join-Path $hostRoot 'Iris.Updater.cs.txt'
$frontendOutput = Join-Path $output 'frontend\dist'
$defaultOutput = [IO.Path]::GetFullPath((Join-Path $hostRoot 'bin'))
if ($output -ne $defaultOutput -and (Test-Path -LiteralPath $frontendOutput)) {
    throw "Choose a fresh output directory: $frontendOutput already exists."
}

if (-not (Test-Path -LiteralPath $compiler)) {
    throw "C# compiler not found: $compiler"
}
if (-not (Test-Path -LiteralPath (Join-Path $webviewLib 'Microsoft.Web.WebView2.WinForms.dll'))) {
    throw 'Microsoft.Web.WebView2 assemblies were not restored correctly.'
}
if (-not (Test-Path -LiteralPath $icon)) {
    throw "Application icon not found: $icon"
}
if (-not (Test-Path -LiteralPath $sourceRoot)) {
    throw "Native source directory not found: $sourceRoot"
}
if (-not (Test-Path -LiteralPath $versionFile)) {
    throw "Version file not found: $versionFile"
}
if (-not (Test-Path -LiteralPath $updaterSource)) {
    throw "Updater source not found: $updaterSource"
}
$versionInfo = Get-Content -LiteralPath $versionFile -Raw | ConvertFrom-Json
$versionCore = ($buildVersion -split '-', 2)[0]
$assemblyVersion = ([version]$versionCore).ToString()
$debugVersionFlag = ([bool]$DebugBuild).ToString().ToLowerInvariant()

if (-not $SkipFrontend) {
    Push-Location $frontendRoot
    try {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed with exit code $LASTEXITCODE" }
    }
    finally { Pop-Location }
}

New-Item -ItemType Directory -Force -Path $output | Out-Null
$sources = Get-ChildItem -LiteralPath $sourceRoot -Filter '*.cs' -Recurse |
    Sort-Object FullName |
    ForEach-Object { $_.FullName }

$hostAssemblyInfo = Join-Path ([IO.Path]::GetTempPath()) ('Iris.AssemblyInfo.' + [Guid]::NewGuid().ToString('N') + '.cs')
try {
    $assemblyInfoContent = @"
using System.Reflection;
[assembly: AssemblyTitle("Iris")]
[assembly: AssemblyProduct("Iris")]
[assembly: AssemblyVersion("$assemblyVersion")]
[assembly: AssemblyFileVersion("$assemblyVersion")]
[assembly: AssemblyMetadata("IrisDebugVersionEditable", "$debugVersionFlag")]
"@
    [IO.File]::WriteAllText($hostAssemblyInfo, $assemblyInfoContent, [Text.UTF8Encoding]::new($false))
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        /out:"$output\Iris.Native.exe" `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Drawing.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.Web.Extensions.dll `
        /reference:System.Security.dll `
        /reference:System.ServiceProcess.dll `
        /reference:System.Xml.dll `
        /reference:System.Net.Http.dll `
        /reference:"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll" `
        /reference:"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll" `
        /reference:System.IO.Compression.dll `
        /reference:System.IO.Compression.FileSystem.dll `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Foundation.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Networking.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Graphics.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Media.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Storage.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.Data.winmd" `
        /reference:"C:\Windows\System32\WinMetadata\Windows.UI.winmd" `
        /reference:"$webviewLib\Microsoft.Web.WebView2.Core.dll" `
        /reference:"$webviewLib\Microsoft.Web.WebView2.WinForms.dll" `
        $sources `
        "$hostAssemblyInfo"
    if ($LASTEXITCODE -ne 0) { throw "C# compilation failed with exit code $LASTEXITCODE" }
}
finally {
    if (Test-Path -LiteralPath $hostAssemblyInfo) { Remove-Item -LiteralPath $hostAssemblyInfo -Force }
}

$updaterBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Updater.' + [Guid]::NewGuid().ToString('N') + '.cs')
try {
    $updaterContent = [IO.File]::ReadAllText($updaterSource, [Text.Encoding]::UTF8).Replace('__IRIS_ASSEMBLY_VERSION__', $assemblyVersion)
    [IO.File]::WriteAllText($updaterBuildSource, $updaterContent, [Text.UTF8Encoding]::new($false))
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        /out:"$output\Iris.Updater.exe" `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.Web.Extensions.dll `
        "$updaterBuildSource" `
        (Join-Path $sourceRoot 'Infrastructure\DiagnosticLog.cs')
    if ($LASTEXITCODE -ne 0) { throw "Updater compilation failed with exit code $LASTEXITCODE" }
}
finally {
    if (Test-Path -LiteralPath $updaterBuildSource) { Remove-Item -LiteralPath $updaterBuildSource -Force }
}

Copy-Item -LiteralPath (Join-Path $repoRoot 'config.json') -Destination (Join-Path $output 'config.json') -Force
foreach ($binary in 'Iris.Native.exe', 'Iris.Updater.exe') {
    Assert-IrisBinaryVersion -Path (Join-Path $output $binary) -Expected $assemblyVersion
}
$runtimeVersionInfo = [ordered]@{
    version = $buildVersion
    channel = if ($versionInfo.channel) { [string]$versionInfo.channel } else { 'stable' }
    debugVersionEditable = [bool]$DebugBuild
}
$runtimeVersionJson = $runtimeVersionInfo | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText((Join-Path $output 'version.json'), $runtimeVersionJson, [Text.UTF8Encoding]::new($false))
Copy-Item -LiteralPath (Join-Path $webviewLib 'Microsoft.Web.WebView2.Core.dll') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $webviewLib 'Microsoft.Web.WebView2.WinForms.dll') -Destination $output -Force
Copy-Item -LiteralPath $webviewLoader -Destination $output -Force

if ($output -eq $defaultOutput -and (Test-Path -LiteralPath $frontendOutput)) {
    Remove-Item -LiteralPath $frontendOutput -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $frontendOutput | Out-Null
Copy-Item -Path (Join-Path $frontendRoot 'dist\*') -Destination $frontendOutput -Recurse -Force
$bundledThemesDir = Join-Path $frontendOutput 'themes'
if (Test-Path -LiteralPath $bundledThemesDir) {
    Get-ChildItem -LiteralPath $bundledThemesDir -Filter '*.iristheme' -File |
        Where-Object { $_.Name -ine 'classic.iristheme' } |
        Remove-Item -Force
}

Write-Host "Built: $output\Iris.Native.exe (version $buildVersion)"

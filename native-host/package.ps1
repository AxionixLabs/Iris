param(
    [switch]$SkipBuild,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [Alias('ReleaseNote')]
    [string[]]$ReleaseNotes = @(),
    [string]$OutputRoot = '',
    [switch]$DebugPackage,
    [switch]$PassThru,
    [string]$BuildDirectory = (Join-Path $PSScriptRoot 'bin')
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$binRoot = [IO.Path]::GetFullPath($BuildDirectory)
$distBase = if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
    Join-Path $repoRoot 'dist'
} else {
    [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputRoot))
}
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$launcherSource = Join-Path $hostRoot 'Iris.Installer.cs.txt'
$uninstallerSource = Join-Path $hostRoot 'Iris.Uninstaller.cs.txt'
$icon = Join-Path $hostRoot 'Iris.ico'
$payload = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Payload.' + [Guid]::NewGuid().ToString('N') + '.zip')
$versionFile = Join-Path $repoRoot 'version.json'
$versionInfo = Get-Content -LiteralPath $versionFile -Raw | ConvertFrom-Json
$version = if ([string]::IsNullOrWhiteSpace($VersionOverride)) { [string]$versionInfo.version } else { $VersionOverride.Trim() }
$versionPattern = if ($DebugPackage) { '^[0-9A-Za-z][0-9A-Za-z._+-]*-debug$' } else { '^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$' }
if ($version -notmatch $versionPattern) { throw "Invalid package version for the selected channel: $version" }
$normalizedReleaseNotes = @($ReleaseNotes | ForEach-Object {
    if (-not [string]::IsNullOrWhiteSpace($_)) { $_.Trim() }
})
if (-not $normalizedReleaseNotes.Count) {
    throw 'ReleaseNotes is required. Provide at least one non-empty update note.'
}
$distRoot = $null
$output = $null
$installerBinary = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Installer.' + [Guid]::NewGuid().ToString('N') + '.exe')
$releasePackage = $null
$updateResponse = $null
$versionCore = ($version -split '-', 2)[0]
$assemblyVersion = ([version]$versionCore).ToString()
$launcherBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Launcher.' + [Guid]::NewGuid().ToString('N') + '.cs')
$uninstallerBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Uninstaller.' + [Guid]::NewGuid().ToString('N') + '.cs')
$uninstallerBinary = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Uninstall.' + [Guid]::NewGuid().ToString('N') + '.exe')

if (-not (Test-Path -LiteralPath $icon)) {
    throw "Application icon not found: $icon"
}
if (-not (Test-Path -LiteralPath $uninstallerSource)) {
    throw "Uninstaller source not found: $uninstallerSource"
}
if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1') -VersionOverride $version -DebugBuild:$DebugPackage -OutputDirectory $binRoot
    if ($LASTEXITCODE -ne 0) { throw "Application build failed with exit code $LASTEXITCODE" }
}

foreach ($required in @('Iris.Native.exe', 'Iris.Updater.exe', 'config.json', 'version.json', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'frontend')) {
    if (-not (Test-Path -LiteralPath (Join-Path $binRoot $required))) {
        throw "Package input is missing: $required"
    }
}
$builtVersionInfo = Get-Content -LiteralPath (Join-Path $binRoot 'version.json') -Raw | ConvertFrom-Json
$builtVersion = [string]$builtVersionInfo.version
if ($builtVersion -ne $version) {
    throw "Built runtime version $builtVersion does not match package version $version"
}
$builtDebug = [bool]$builtVersionInfo.debugVersionEditable
if ($builtDebug -ne [bool]$DebugPackage) {
    throw 'The build debug flag does not match the requested package mode.'
}

try {
    $uninstallerContent = [IO.File]::ReadAllText($uninstallerSource, [Text.Encoding]::UTF8).Replace('__IRIS_ASSEMBLY_VERSION__', $assemblyVersion)
    [IO.File]::WriteAllText($uninstallerBuildSource, $uninstallerContent, [Text.UTF8Encoding]::new($false))
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        /out:"$uninstallerBinary" `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Drawing.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.Web.Extensions.dll `
        "$uninstallerBuildSource"
    if ($LASTEXITCODE -ne 0) { throw "Uninstaller compilation failed with exit code $LASTEXITCODE" }

    $launcherContent = [IO.File]::ReadAllText($launcherSource, [Text.Encoding]::UTF8).Replace('__IRIS_ASSEMBLY_VERSION__', $assemblyVersion)
    [IO.File]::WriteAllText($launcherBuildSource, $launcherContent, [Text.UTF8Encoding]::new($false))
    $packageInputs = @(
        (Join-Path $binRoot 'Iris.Native.exe'),
        (Join-Path $binRoot 'Iris.Updater.exe'),
        (Join-Path $binRoot 'config.json'),
        (Join-Path $binRoot 'version.json'),
        (Join-Path $binRoot 'Microsoft.Web.WebView2.Core.dll'),
        (Join-Path $binRoot 'Microsoft.Web.WebView2.WinForms.dll'),
        (Join-Path $binRoot 'WebView2Loader.dll'),
        (Join-Path $binRoot 'frontend')
    )
    Compress-Archive -Path $packageInputs -DestinationPath $payload -CompressionLevel Optimal
    $releaseHash = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToLowerInvariant()
    $hashSuffix = $releaseHash.Substring($releaseHash.Length - 6)
    $outputArgument = '/out:' + $installerBinary
    $resourceArgument = '/resource:' + $payload + ',Iris.Payload.zip'
    $uninstallerResourceArgument = '/resource:' + $uninstallerBinary + ',Iris.Uninstaller.exe'
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        $outputArgument `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Drawing.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.IO.Compression.dll `
        /reference:System.IO.Compression.FileSystem.dll `
        /reference:System.Web.Extensions.dll `
        $resourceArgument `
        $uninstallerResourceArgument `
        "$launcherBuildSource"
    if ($LASTEXITCODE -ne 0) { throw "Package compilation failed with exit code $LASTEXITCODE" }

    $installerHash = (Get-FileHash -LiteralPath $installerBinary -Algorithm SHA256).Hash.ToLowerInvariant()
    $installerHashSuffix = $installerHash.Substring($installerHash.Length - 6)
    $packageName = "Iris-{0}-{1}" -f $version, $installerHashSuffix
    $distRoot = Join-Path $distBase $packageName
    New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
    $output = Join-Path $distRoot ($packageName + '.exe')
    Copy-Item -LiteralPath $installerBinary -Destination $output -Force
    if ($DebugPackage) {
        $file = Get-Item -LiteralPath $output
        Write-Host ("Packaged debug installer: {0} ({1:N2} MB)" -f $file.FullName, ($file.Length / 1MB))
        if ($PassThru) { $file }
        return
    }
    $releasePackage = Join-Path $distRoot ("Iris-{0}-{1}.zip" -f $version, $hashSuffix)
    $updateResponse = Join-Path $distRoot 'Version.json'
    Copy-Item -LiteralPath $payload -Destination $releasePackage -Force
    $releaseFile = Get-Item -LiteralPath $releasePackage
    $response = [ordered]@{
        updateAvailable = $true
        latestVersion = $version
        downloadUrl = $releaseFile.Name
        sha256 = (Get-FileHash -LiteralPath $releaseFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        size = $releaseFile.Length
        mandatory = $false
        releaseNotes = $normalizedReleaseNotes
    }
    [IO.File]::WriteAllText($updateResponse, ($response | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
}
finally {
    if (Test-Path -LiteralPath $payload) { Remove-Item -LiteralPath $payload -Force }
    if (Test-Path -LiteralPath $launcherBuildSource) { Remove-Item -LiteralPath $launcherBuildSource -Force }
    if (Test-Path -LiteralPath $uninstallerBuildSource) { Remove-Item -LiteralPath $uninstallerBuildSource -Force }
    if (Test-Path -LiteralPath $uninstallerBinary) { Remove-Item -LiteralPath $uninstallerBinary -Force }
    if (Test-Path -LiteralPath $installerBinary) { Remove-Item -LiteralPath $installerBinary -Force }
}

$file = Get-Item -LiteralPath $output
Write-Host ("Packaged: {0} ({1:N2} MB)" -f $file.FullName, ($file.Length / 1MB))
Write-Host 'Package mode: interactive installer'
Write-Host ("Update package: {0}" -f $releasePackage)
Write-Host ("Update API payload: {0}" -f $updateResponse)
if ($PassThru) { $file }

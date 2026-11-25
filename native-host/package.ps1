param(
    [switch]$SkipBuild,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [Alias('ReleaseNote')]
    [string[]]$ReleaseNotes = @(),
    [string]$OutputRoot = ''
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$binRoot = Join-Path $hostRoot 'bin'
$distBase = if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
    Join-Path $repoRoot 'dist'
} else {
    [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputRoot))
}
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$launcherSource = Join-Path $hostRoot 'DeskFlow.Installer.cs.txt'
$uninstallerSource = Join-Path $hostRoot 'DeskFlow.Uninstaller.cs.txt'
$icon = Join-Path $hostRoot 'DeskFlow.ico'
$payload = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Payload.' + [Guid]::NewGuid().ToString('N') + '.zip')
$versionFile = Join-Path $repoRoot 'version.json'
$versionInfo = Get-Content -LiteralPath $versionFile -Raw | ConvertFrom-Json
$version = if ([string]::IsNullOrWhiteSpace($VersionOverride)) { [string]$versionInfo.version } else { $VersionOverride.Trim() }
if ($version -notmatch '^[0-9A-Za-z][0-9A-Za-z._+-]*$') { throw "Invalid package version: $version" }
$normalizedReleaseNotes = @($ReleaseNotes | ForEach-Object {
    if (-not [string]::IsNullOrWhiteSpace($_)) { $_.Trim() }
})
if (-not $normalizedReleaseNotes.Count) {
    throw 'ReleaseNotes is required. Provide at least one non-empty update note.'
}
$distRoot = $null
$output = $null
$installerBinary = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Installer.' + [Guid]::NewGuid().ToString('N') + '.exe')
$releasePackage = $null
$updateResponse = $null
$versionCore = ($version -split '-', 2)[0]
$assemblyVersion = ([version]$versionCore).ToString()
$launcherBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Launcher.' + [Guid]::NewGuid().ToString('N') + '.cs')
$uninstallerBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Uninstaller.' + [Guid]::NewGuid().ToString('N') + '.cs')
$uninstallerBinary = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Uninstall.' + [Guid]::NewGuid().ToString('N') + '.exe')

if (-not (Test-Path -LiteralPath $icon)) {
    throw "Application icon not found: $icon"
}
if (-not (Test-Path -LiteralPath $uninstallerSource)) {
    throw "Uninstaller source not found: $uninstallerSource"
}
if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1') -VersionOverride $version
    if ($LASTEXITCODE -ne 0) { throw "Application build failed with exit code $LASTEXITCODE" }
}

foreach ($required in @('DeskFlow.Native.exe', 'DeskFlow.Updater.exe', 'config.json', 'version.json', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'frontend')) {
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
if ($builtDebug) {
    throw 'Debug builds cannot be packaged. Run package.ps1 without -SkipBuild to create an online package.'
}

try {
    $uninstallerContent = [IO.File]::ReadAllText($uninstallerSource, [Text.Encoding]::UTF8).Replace('__DESKFLOW_ASSEMBLY_VERSION__', $assemblyVersion)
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

    $launcherContent = [IO.File]::ReadAllText($launcherSource, [Text.Encoding]::UTF8).Replace('__DESKFLOW_ASSEMBLY_VERSION__', $assemblyVersion)
    [IO.File]::WriteAllText($launcherBuildSource, $launcherContent, [Text.UTF8Encoding]::new($false))
    $packageInputs = @(
        (Join-Path $binRoot 'DeskFlow.Native.exe'),
        (Join-Path $binRoot 'DeskFlow.Updater.exe'),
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
    $resourceArgument = '/resource:' + $payload + ',DeskFlow.Payload.zip'
    $uninstallerResourceArgument = '/resource:' + $uninstallerBinary + ',DeskFlow.Uninstaller.exe'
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
    $packageName = "DeskFlow-{0}-{1}" -f $version, $installerHashSuffix
    $distRoot = Join-Path $distBase $packageName
    New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
    $output = Join-Path $distRoot ($packageName + '.exe')
    $releasePackage = Join-Path $distRoot ("DeskFlow-{0}-{1}.zip" -f $version, $hashSuffix)
    $updateResponse = Join-Path $distRoot 'Version.json'
    Copy-Item -LiteralPath $installerBinary -Destination $output -Force
    Copy-Item -LiteralPath $payload -Destination $releasePackage -Force
    $releaseFile = Get-Item -LiteralPath $releasePackage
    $response = [ordered]@{
        updateAvailable = $true
        latestVersion = $version
        installerFileName = [IO.Path]::GetFileName($output)
        downloadUrl = $releaseFile.Name
        sha256 = $releaseHash
        size = $releaseFile.Length
        mandatory = $false
        releaseNotes = $normalizedReleaseNotes
    }
    $response | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $updateResponse -Encoding utf8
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

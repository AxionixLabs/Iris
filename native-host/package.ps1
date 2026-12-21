param(
    [switch]$SkipBuild,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [Alias('ReleaseNote')]
    [string[]]$ReleaseNotes = @(),
    [string]$OutputRoot = '',
    [switch]$DebugPackage,
    [switch]$PassThru,
    [string]$BuildDirectory = '',
    [string]$InnoSetupCompiler = '',
    [string]$IrisRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path -LiteralPath $IrisRoot -ErrorAction Stop).ProviderPath
$hostRoot = Join-Path $repoRoot 'native-host'
if ([string]::IsNullOrWhiteSpace($BuildDirectory)) { $BuildDirectory = Join-Path $hostRoot 'bin' }
$binRoot = [IO.Path]::GetFullPath($BuildDirectory)
$distBase = if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
    Join-Path $repoRoot 'dist'
} elseif ([IO.Path]::IsPathRooted($OutputRoot)) {
    [IO.Path]::GetFullPath($OutputRoot)
} else {
    [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputRoot))
}
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$launcherSource = Join-Path $hostRoot 'Iris.Launcher.cs.txt'
$setupScript = Join-Path $hostRoot 'Iris.Setup.iss'
$icon = Join-Path $hostRoot 'Iris.ico'
$payload = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Payload.' + [Guid]::NewGuid().ToString('N') + '.zip')
$payloadStage = Join-Path ([IO.Path]::GetTempPath()) ('Iris.PayloadStage.' + [Guid]::NewGuid().ToString('N'))
. (Join-Path $PSScriptRoot 'version-checks.ps1')
$version = Get-IrisProjectVersion -Root $repoRoot -Requested $VersionOverride -DebugMode:$DebugPackage
if ($DebugPackage -and [string]::IsNullOrWhiteSpace($VersionOverride)) { $version += '-debug' }
$versionPattern = if ($DebugPackage) { '^[0-9A-Za-z][0-9A-Za-z._+-]*-debug$' } else { '^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$' }
if ($version -notmatch $versionPattern) { throw "Invalid package version for the selected channel: $version" }
$normalizedReleaseNotes = @($ReleaseNotes | ForEach-Object {
    if (-not [string]::IsNullOrWhiteSpace($_)) { $_.Trim() }
})
if (-not $normalizedReleaseNotes.Count) {
    throw 'ReleaseNotes is required. Provide at least one non-empty update note.'
}
if (-not $DebugPackage) {
    if ($normalizedReleaseNotes.Count -gt 20) { throw 'At most 20 release notes are allowed.' }
    foreach ($note in $normalizedReleaseNotes) {
        if ($note -match '[\x00-\x1f]' -or [Text.Encoding]::UTF32.GetByteCount($note) -gt 800) {
            throw 'Each release note must be a single line of at most 200 Unicode characters.'
        }
    }
}
$distRoot = $null
$output = $null
$setupOutputDir = Join-Path ([IO.Path]::GetTempPath()) ('Iris.SetupOut.' + [Guid]::NewGuid().ToString('N'))
$setupBaseName = 'Iris.Setup'
$installerBinary = Join-Path $setupOutputDir ($setupBaseName + '.exe')
$releasePackage = $null
$updateResponse = $null
$versionCore = ($version -split '-', 2)[0]
$parsedCore = [version]$versionCore
$assemblyVersion = if ($parsedCore.Revision -ge 0) {
    $parsedCore.ToString()
} else {
    '{0}.{1}.{2}.0' -f $parsedCore.Major, $parsedCore.Minor, ([Math]::Max(0, $parsedCore.Build))
}
$launcherBuildSource = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Launcher.' + [Guid]::NewGuid().ToString('N') + '.cs')
$launcherBinary = Join-Path ([IO.Path]::GetTempPath()) ('Iris.Launcher.' + [Guid]::NewGuid().ToString('N') + '.exe')

$isccCandidates = @()
if (-not [string]::IsNullOrWhiteSpace($InnoSetupCompiler)) { $isccCandidates += $InnoSetupCompiler }
if (-not [string]::IsNullOrWhiteSpace($env:IRIS_ISCC_PATH)) { $isccCandidates += $env:IRIS_ISCC_PATH }
$isccFromPath = Get-Command ISCC.exe -ErrorAction SilentlyContinue
if ($isccFromPath) { $isccCandidates += $isccFromPath.Source }
$isccCandidates += @(
    'C:\Program Files\Inno Setup 7\ISCC.exe',
    'C:\Program Files (x86)\Inno Setup 7\ISCC.exe',
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 7\ISCC.exe'),
    'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
    'C:\Program Files\Inno Setup 6\ISCC.exe'
)
$iscc = $isccCandidates | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $iscc) {
    throw 'Inno Setup compiler (ISCC.exe) not found. Install Inno Setup 7 or pass -InnoSetupCompiler / set IRIS_ISCC_PATH.'
}
if (-not (Test-Path -LiteralPath $icon)) {
    throw "Application icon not found: $icon"
}
if (-not (Test-Path -LiteralPath $launcherSource)) {
    throw "Launcher source not found: $launcherSource"
}
if (-not (Test-Path -LiteralPath $setupScript)) {
    throw "Inno Setup script not found: $setupScript"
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
if ($builtVersion -cne $version) {
    throw "Built runtime version $builtVersion does not match package version $version"
}
$builtDebug = [bool]$builtVersionInfo.debugVersionEditable
if ($builtDebug -ne [bool]$DebugPackage) {
    throw 'The build debug flag does not match the requested package mode.'
}

try {
    if (-not $DebugPackage -and ($builtVersionInfo.channel -cne 'stable' -or
        $builtVersionInfo.debugVersionEditable -isnot [bool])) {
        throw 'Intranet publication requires an explicitly marked stable build.'
    }
    $launcherContent = [IO.File]::ReadAllText($launcherSource, [Text.Encoding]::UTF8).Replace('__IRIS_ASSEMBLY_VERSION__', $assemblyVersion)
    [IO.File]::WriteAllText($launcherBuildSource, $launcherContent, [Text.UTF8Encoding]::new($false))
    $binThemesDir = Join-Path $binRoot 'frontend\dist\themes'
    if (Test-Path -LiteralPath $binThemesDir) {
        Get-ChildItem -LiteralPath $binThemesDir -Filter '*.iristheme' -File |
            Where-Object { $_.Name -ine 'classic.iristheme' } |
            Remove-Item -Force
    }
    New-Item -ItemType Directory -Path $payloadStage -Force | Out-Null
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
    foreach ($inputItem in $packageInputs) {
        Copy-Item -LiteralPath $inputItem -Destination $payloadStage -Recurse -Force
    }
    foreach ($binary in 'Iris.Native.exe', 'Iris.Updater.exe') {
        Assert-IrisBinaryVersion -Path (Join-Path $payloadStage $binary) -Expected $assemblyVersion
    }
    Compress-Archive -Path (Join-Path $payloadStage '*') -DestinationPath $payload -CompressionLevel Optimal
    if (-not $DebugPackage) {
        if ((Get-Item -LiteralPath $payload).Length -gt 512MB) { throw 'ZIP exceeds the 512 MiB client limit.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($payload)
        try {
            $entries = @($zip.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
            foreach ($entry in @('Iris.Native.exe', 'Iris.Updater.exe', 'frontend/dist/index.html', 'frontend/dist/themes/classic.iristheme', 'version.json')) {
                if ($entries -cnotcontains $entry) { throw "Missing ZIP entry: $entry" }
            }
            $extraThemes = @($entries | Where-Object { $_ -like 'frontend/dist/themes/*.iristheme' -and $_ -cne 'frontend/dist/themes/classic.iristheme' })
            if ($extraThemes.Count) { throw "Unexpected bundled themes in release ZIP: $($extraThemes -join ', ')" }
            $reader = [IO.StreamReader]::new($zip.GetEntry('version.json').Open())
            try { $embedded = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
            if ($embedded.version -cne $version -or $embedded.channel -cne 'stable' -or
                $embedded.debugVersionEditable -isnot [bool] -or $embedded.debugVersionEditable) {
                throw 'ZIP version or channel mismatch.'
            }
        } finally { $zip.Dispose() }
    }
    $releaseHash = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToLowerInvariant()
    $hashSuffix = $releaseHash.Substring($releaseHash.Length - 6)
    $safeVersion = ($version -replace '[^0-9A-Za-z._-]', '-')
    $versionFolder = '{0}-{1}' -f $safeVersion, $releaseHash.Substring(0, 8)
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        /out:"$launcherBinary" `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.Web.Extensions.dll `
        "$launcherBuildSource"
    if ($LASTEXITCODE -ne 0) { throw "Launcher compilation failed with exit code $LASTEXITCODE" }

    Assert-IrisBinaryVersion -Path $launcherBinary -Expected $assemblyVersion
    New-Item -ItemType Directory -Path $setupOutputDir -Force | Out-Null
    & $iscc `
        /Qp `
        "/DAppVersion=$version" `
        "/DAssemblyVersion=$assemblyVersion" `
        "/DVersionFolder=$versionFolder" `
        "/DLauncherExe=$launcherBinary" `
        "/DPayloadDir=$payloadStage" `
        "/DOutputDir=$setupOutputDir" `
        "/DOutputBaseFilename=$setupBaseName" `
        "/DIconFile=$icon" `
        "$setupScript"
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup compilation failed with exit code $LASTEXITCODE" }
    if (-not (Test-Path -LiteralPath $installerBinary)) {
        throw "Inno Setup did not produce expected installer: $installerBinary"
    }

    Assert-IrisBinaryVersion -Path $installerBinary -Expected $assemblyVersion -Installer
    $installerHash = (Get-FileHash -LiteralPath $installerBinary -Algorithm SHA256).Hash.ToLowerInvariant()
    $installerHashSuffix = $installerHash.Substring($installerHash.Length - 6)
    $packageName = "Iris-{0}-{1}" -f $version, $installerHashSuffix
    $distRoot = Join-Path $distBase $packageName
    if (-not $DebugPackage -and (Test-Path -LiteralPath $distRoot)) {
        throw "Package already exists. Choose another -OutputRoot to preserve existing files: $distRoot"
    }
    New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
    if ($DebugPackage) {
        $output = Join-Path $distRoot ($packageName + '.exe')
        Copy-Item -LiteralPath $installerBinary -Destination $output -Force
        $file = Get-Item -LiteralPath $output
        Write-Host ("Packaged debug installer: {0} ({1:N2} MB)" -f $file.FullName, ($file.Length / 1MB))
        if ($PassThru) { $file }
        return
    }
    $releaseRoot = Join-Path $distRoot 'releases'
    $versionRoot = Join-Path $releaseRoot $version
    New-Item -ItemType Directory -Path $versionRoot -Force | Out-Null
    $output = Join-Path $versionRoot ($packageName + '.exe')
    $releasePackage = Join-Path $versionRoot ("Iris-{0}-{1}.zip" -f $version, $hashSuffix)
    $updateResponse = Join-Path $versionRoot 'Version.json'
    Copy-Item -LiteralPath $installerBinary -Destination $output -Force
    Copy-Item -LiteralPath $payload -Destination $releasePackage -Force
    if ((Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash -ne $installerHash) {
        throw "Staged installer failed SHA-256 verification: $([IO.Path]::GetFileName($output))"
    }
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
    $utf8 = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText($updateResponse, ($response | ConvertTo-Json -Depth 5), $utf8)
    if ((Get-Item -LiteralPath $updateResponse).Length -gt 65536) { throw 'Version.json exceeds 64 KiB.' }
    if ($response.sha256 -ne $releaseHash) { throw 'ZIP copy failed verification.' }

    $metadataHash = (Get-FileHash -LiteralPath $updateResponse -Algorithm SHA256).Hash.ToLowerInvariant()
    $checksums = @(
        ('{0}  {1}' -f $releaseHash, $releaseFile.Name),
        ('{0}  {1}' -f $installerHash, ([IO.Path]::GetFileName($output))),
        ('{0}  Version.json' -f $metadataHash)
    )
    [IO.File]::WriteAllLines((Join-Path $versionRoot 'SHA256SUMS.txt'), [string[]]$checksums, $utf8)
    $pointer = [ordered]@{
        enabled = $true
        version = $version
        manifest = "$version/Version.json"
        metadataSha256 = $metadataHash
    }
    $latest = Join-Path $releaseRoot 'latest.json'
    $pending = Join-Path $releaseRoot 'latest.json.tmp'
    [IO.File]::WriteAllText($pending, ($pointer | ConvertTo-Json -Depth 3), $utf8)
    Assert-IrisReleaseVersion -Root $repoRoot -Version $version -Manifest $updateResponse -Pointer $pending -Zip $releasePackage
    [IO.File]::Move($pending, $latest)
    Write-Host "Intranet release (local only): $releaseRoot"
    Write-Host "Copy $version to Z:\iris\releases first, then replace latest.json."

}
finally {
    if (Test-Path -LiteralPath $payload) { Remove-Item -LiteralPath $payload -Force }
    if (Test-Path -LiteralPath $payloadStage) { Remove-Item -LiteralPath $payloadStage -Recurse -Force }
    if (Test-Path -LiteralPath $launcherBuildSource) { Remove-Item -LiteralPath $launcherBuildSource -Force }
    if (Test-Path -LiteralPath $launcherBinary) { Remove-Item -LiteralPath $launcherBinary -Force }
    if (Test-Path -LiteralPath $setupOutputDir) { Remove-Item -LiteralPath $setupOutputDir -Recurse -Force }
}

$file = Get-Item -LiteralPath $output
Write-Host ("Packaged: {0} ({1:N2} MB)" -f $file.FullName, ($file.Length / 1MB))
Write-Host 'Package mode: Inno Setup installer'
Write-Host ("Update package: {0}" -f $releasePackage)
Write-Host ("Update API payload: {0}" -f $updateResponse)
if ($PassThru) { $file }

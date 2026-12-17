param(
    [string]$Config = (Join-Path $PSScriptRoot '..\github-release.json'),
    [switch]$Build,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [Alias('ReleaseNote')]
    [string[]]$ReleaseNotes = @(),
    [switch]$DryRun,
    [switch]$Force,
    [switch]$DebugPackage,
    [string]$InstallerPath = '',
    [string]$ReleaseNotesFile = '',
    [ValidateRange(0, [long]::MaxValue)][long]$ReleaseId = 0
)

$ErrorActionPreference = 'Stop'

function Read-Utf8Text {
    param([string]$Path)
    return [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)
}

function Read-Utf8Lines {
    param([string]$Path)
    return [IO.File]::ReadAllLines($Path, [Text.Encoding]::UTF8)
}

function Read-JsonFile {
    param([string]$Path)
    try {
        return Read-Utf8Text -Path $Path | ConvertFrom-Json
    }
    catch {
        throw "Invalid UTF-8 JSON file: $Path. $($_.Exception.Message)"
    }
}

function Assert-UpdateMetadata {
    param([object]$Metadata)
    $expected = @('updateAvailable', 'latestVersion', 'downloadUrl', 'sha256', 'size', 'mandatory', 'releaseNotes')
    $actual = @($Metadata.PSObject.Properties.Name)
    $missing = @($expected | Where-Object { $_ -cnotin $actual })
    $unexpected = @($actual | Where-Object { $_ -cnotin $expected })
    if ($missing.Count -or $unexpected.Count) {
        throw "Version.json fields differ from the release contract. Missing: [$($missing -join ', ')]. Unexpected: [$($unexpected -join ', ')]."
    }
    if ($Metadata.updateAvailable -isnot [bool] -or -not $Metadata.updateAvailable -or $Metadata.mandatory -isnot [bool] -or
        $Metadata.latestVersion -isnot [string] -or [string]::IsNullOrWhiteSpace($Metadata.latestVersion) -or
        $Metadata.downloadUrl -isnot [string] -or [string]::IsNullOrWhiteSpace($Metadata.downloadUrl) -or
        $Metadata.sha256 -isnot [string] -or $Metadata.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        ($Metadata.size -isnot [int] -and $Metadata.size -isnot [long]) -or $Metadata.size -le 0 -or
        $Metadata.releaseNotes -isnot [array] -or @($Metadata.releaseNotes | Where-Object { $_ -isnot [string] }).Count) {
        throw 'Version.json contains invalid release field types or values.'
    }
}

function Get-RequiredText {
    param([object]$Value, [string]$Name)
    $text = if ($null -eq $Value) { '' } else { [string]$Value }
    if ([string]::IsNullOrWhiteSpace($text)) { throw "Missing configuration value: $Name" }
    return $text.Trim()
}

function ConvertTo-UrlSegment {
    param([string]$Value)
    return [Uri]::EscapeDataString($Value)
}

function Resolve-ArtifactDirectory {
    param([string]$Root, [string]$Version)
    if (Test-Path -LiteralPath (Join-Path $Root 'Version.json') -PathType Leaf) { return $Root }
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { throw "Artifact root not found: $Root" }
    $escapedVersion = [Regex]::Escape($Version)
    $candidates = @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object {
        ($_.Name -eq $Version -or $_.Name -match "^Iris-$escapedVersion-[0-9a-f]{6}$" -or
            $_.Name -match "^Iris-[0-9a-f]{6}-$escapedVersion$") -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'Version.json') -PathType Leaf)
    })
    if ($candidates.Count -eq 0) { throw "No artifact directory found for version $Version in $Root" }
    if ($candidates.Count -gt 1) {
        throw "Multiple artifact directories found for version $Version. Set artifactDirectory to the exact package directory."
    }
    return $candidates[0].FullName
}

function Get-DebugInstaller {
    param([string]$Root, [string]$Version, [string]$Path)
    $pattern = '^Iris-' + [Regex]::Escape($Version) + '-([0-9a-f]{6})\.exe$'
    if ($Path) {
        $file = Get-Item -LiteralPath $Path
    } else {
        $candidates = @(Get-ChildItem -LiteralPath $Root -Directory | ForEach-Object {
            Get-ChildItem -LiteralPath $_.FullName -File | Where-Object Name -Match $pattern
        })
        if ($candidates.Count -ne 1) {
            throw "Found $($candidates.Count) debug installers for $Version. Specify -InstallerPath or run with -Build."
        }
        $file = $candidates[0]
    }
    if ($file -isnot [IO.FileInfo] -or $file.Name -notmatch $pattern) {
        throw "Invalid debug installer filename for $Version."
    }
    $suffix = $Matches[1]
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if (-not $hash.EndsWith($suffix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Debug installer hash does not match its filename.'
    }
    Add-Type -AssemblyName System.IO.Compression
    $assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($file.FullName))
    $payload = $assembly.GetManifestResourceStream('Iris.Payload.zip')
    if ($null -eq $payload) { throw 'Debug installer is missing its application payload.' }
    try {
        $archive = [IO.Compression.ZipArchive]::new($payload)
        try {
            foreach ($name in @('Iris.Native.exe', 'Iris.Updater.exe', 'frontend/dist/index.html', 'version.json')) {
                if ($null -eq $archive.GetEntry($name)) { throw "Debug installer payload is missing $name." }
            }
            $reader = [IO.StreamReader]::new($archive.GetEntry('version.json').Open())
            try { $runtime = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
            if ($runtime.version -ne $Version -or $runtime.debugVersionEditable -isnot [bool] -or -not $runtime.debugVersionEditable) {
                throw 'Debug installer payload has incorrect runtime version or debug flag.'
            }
        } finally { $archive.Dispose() }
    } finally { $payload.Dispose() }
    return $file
}

function Get-HttpStatusCode {
    param([System.Management.Automation.ErrorRecord]$ErrorRecord)
    try { return [int]$ErrorRecord.Exception.Response.StatusCode }
    catch { return 0 }
}

function Get-HttpErrorDetail {
    param([System.Management.Automation.ErrorRecord]$ErrorRecord)
    if (-not [string]::IsNullOrWhiteSpace($ErrorRecord.ErrorDetails.Message)) {
        return $ErrorRecord.ErrorDetails.Message
    }
    return $ErrorRecord.Exception.Message
}

function Import-LocalEnvironment {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
    foreach ($rawLine in Read-Utf8Lines -Path $Path) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        if ($line.StartsWith('export ')) { $line = $line.Substring(7).Trim() }
        $separator = $line.IndexOf('=')
        if ($separator -le 0) { throw "Invalid .env entry: $rawLine" }
        $name = $line.Substring(0, $separator).Trim()
        $value = $line.Substring($separator + 1).Trim()
        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw "Invalid .env variable name: $name" }
        if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
            [Environment]::SetEnvironmentVariable($name, $value, 'Process')
        }
    }
    Write-Host "Loaded local environment: $Path"
}

function Invoke-GitHubJson {
    param(
        [ValidateSet('GET','POST','PATCH','DELETE')][string]$Method,
        [string]$Uri,
        [hashtable]$Headers,
        [object]$Body,
        [switch]$AllowNotFound
    )
    try {
        $parameters = @{
            Method = $Method
            Uri = $Uri
            Headers = $Headers
            UseBasicParsing = $true
        }
        if ($null -ne $Body) {
            $parameters.ContentType = 'application/json; charset=utf-8'
            $parameters.Body = $Body | ConvertTo-Json -Depth 8 -Compress
        }
        return Invoke-RestMethod @parameters
    }
    catch {
        $status = Get-HttpStatusCode $_
        if ($AllowNotFound -and $status -eq 404) { return $null }
        $detail = Get-HttpErrorDetail $_
        throw "GitHub API request failed: $Method $Uri (HTTP $status) $detail"
    }
}

function Test-ReleaseAsset {
    param([object]$Asset, [object]$Entry)
    return $null -ne $Asset -and $Asset.name -ceq $Entry.UploadName -and
        $Asset.state -ceq 'uploaded' -and [long]$Asset.size -eq $Entry.File.Length -and
        $Asset.digest -eq "sha256:$($Entry.Sha256)"
}

function Get-ReleaseAssets {
    param([string]$ReleaseUri, [hashtable]$Headers)
    $page = 1
    do {
        $batch = @(Invoke-GitHubJson -Method GET -Uri "$ReleaseUri/assets?per_page=100&page=$page" -Headers $Headers | ForEach-Object { $_ })
        $batch
        $page++
    } while ($batch.Count -eq 100)
}

function Assert-ReleaseAssets {
    param([object[]]$Assets, [object[]]$Entries, [string]$Tag)
    if ($Assets.Count -ne $Entries.Count) { throw "Asset set differs for $Tag. Check the draft or use a new version number." }
    foreach ($entry in $Entries) {
        $matchesForName = @($Assets | Where-Object { $_.name -ceq $entry.UploadName })
        if ($matchesForName.Count -ne 1 -or -not (Test-ReleaseAsset $matchesForName[0] $entry)) {
            throw "GitHub asset verification failed for $($entry.UploadName) on $Tag. If already published, use a new version number."
        }
    }
}

function Send-ReleaseAsset {
    param(
        [System.IO.FileInfo]$File,
        [string]$UploadName,
        [string]$LocalSha256,
        [object[]]$ExistingAssets,
        [string]$ApiBase,
        [string]$Repository,
        [string]$UploadBase,
        [hashtable]$Headers,
        [switch]$ForceUpload,
        [switch]$RetryIncomplete
    )
    $entry = @{ File = $File; UploadName = $UploadName; Sha256 = $LocalSha256 }
    $existing = $ExistingAssets | Where-Object { $_.name -ceq $UploadName } | Select-Object -First 1
    if ($null -ne $existing) {
        if (Test-ReleaseAsset $existing $entry) {
            Write-Host "Already uploaded: $UploadName"
            return
        }
        if (-not $ForceUpload -and -not ($RetryIncomplete -and $existing.state -eq 'starter')) {
            throw "An asset named '$UploadName' already exists on this release with a different or unknown digest. Bump version.json or rerun with -Force to replace it."
        }
        $assetId = [string]$existing.id
        if ($assetId -notmatch '^[0-9]+$') {
            throw "Unexpected GitHub asset identifier for ${UploadName}: '$assetId'"
        }
        Invoke-GitHubJson -Method DELETE -Uri "$ApiBase/repos/$Repository/releases/assets/$assetId" -Headers $Headers | Out-Null
        Write-Host "Deleted existing asset: $UploadName"
    }

    $nameSegment = ConvertTo-UrlSegment $UploadName
    $uploadUri = "$uploadBase`?name=$nameSegment"
    try {
        $response = Invoke-WebRequest -Method Post -Uri $uploadUri -Headers $Headers -InFile $File.FullName `
            -ContentType 'application/octet-stream' -UseBasicParsing
        if ($RetryIncomplete) {
            $uploaded = $response.Content | ConvertFrom-Json
            if (-not (Test-ReleaseAsset $uploaded $entry)) {
                throw "GitHub returned unexpected name, state, size, or SHA-256 for $UploadName."
            }
        }
        Write-Host "Uploaded: $UploadName"
    }
    catch {
        $status = Get-HttpStatusCode $_
        $detail = Get-HttpErrorDetail $_
        throw "Asset upload failed: $UploadName (HTTP $status) $detail"
    }
}

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$configPath = if ([IO.Path]::IsPathRooted($Config)) { $Config } else { Join-Path $repoRoot $Config }
$configPath = [IO.Path]::GetFullPath($configPath)
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) { throw "Configuration file not found: $configPath" }
$settings = Read-JsonFile -Path $configPath
$envFile = if ($null -eq $settings.envFile -or [string]::IsNullOrWhiteSpace([string]$settings.envFile)) {
    Join-Path $repoRoot '.env'
} else {
    [IO.Path]::GetFullPath((Join-Path $repoRoot ([string]$settings.envFile)))
}
Import-LocalEnvironment -Path $envFile

$source = (Get-RequiredText $settings.source 'source').ToLowerInvariant()
$target = (Get-RequiredText $settings.target 'target').ToLowerInvariant()
$artifactType = (Get-RequiredText $settings.artifactType 'artifactType').ToLowerInvariant()
if ($source -ne 'local') { throw "This publisher only accepts source=local, received: $source" }
if ($target -ne 'release') { throw "This publisher only accepts target=release, received: $target" }
if ($artifactType -notin @('all','installer','update')) { throw "Unsupported artifactType: $artifactType" }

$githubApiUrl = (Get-RequiredText $settings.githubApiUrl 'githubApiUrl').TrimEnd('/')
$githubWebUrl = (Get-RequiredText $settings.githubWebUrl 'githubWebUrl').TrimEnd('/')
$repository = (Get-RequiredText $settings.repository 'repository').Trim('/')
if ($repository -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw "Invalid GitHub repository format (expected owner/repo): $repository"
}
$targetCommitish = Get-RequiredText $settings.targetCommitish 'targetCommitish'
$tagPrefix = if ($null -eq $settings.tagPrefix) { 'v' } else { [string]$settings.tagPrefix }
$stableInstallerAssetName = if ($null -eq $settings.stableInstallerAssetName) { '' } else { ([string]$settings.stableInstallerAssetName).Trim() }
$isDraft = [bool]$settings.draft
$isPrerelease = [bool]$settings.prerelease
$tokenVariable = Get-RequiredText $settings.tokenEnvironmentVariable 'tokenEnvironmentVariable'
$artifactRoot = Get-RequiredText $settings.artifactDirectory 'artifactDirectory'
if (-not [IO.Path]::IsPathRooted($artifactRoot)) { $artifactRoot = Join-Path $repoRoot $artifactRoot }
$artifactRoot = [IO.Path]::GetFullPath($artifactRoot)
$versionPath = [IO.Path]::GetFullPath((Join-Path $repoRoot (Get-RequiredText $settings.versionFile 'versionFile')))

if (-not (Test-Path -LiteralPath $versionPath -PathType Leaf)) { throw "Version file not found: $versionPath" }
$versionInfo = Read-JsonFile -Path $versionPath
$sourceVersion = Get-RequiredText $versionInfo.version 'version.json.version'
$version = if ([string]::IsNullOrWhiteSpace($VersionOverride)) { $sourceVersion } else { $VersionOverride.Trim() }
$versionPattern = if ($DebugPackage) { '^[0-9A-Za-z][0-9A-Za-z._+-]*-debug$' } else { '^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$' }
if ($version -notmatch $versionPattern) { throw "Invalid package version for the selected channel: $version" }
if (-not $DebugPackage -and ($tagPrefix -cne 'v' -or $isPrerelease -or (-not $isDraft -and $artifactType -ne 'all'))) {
    throw 'Stable releases require vX.Y.Z tags and all artifacts when publishing. Use -DebugPackage for prereleases.'
}
if (-not $DebugPackage -and ($InstallerPath -or $ReleaseNotesFile -or $ReleaseId)) {
    throw '-InstallerPath, -ReleaseNotesFile and -ReleaseId are for debug prereleases.'
}
if ($ReleaseNotesFile -and $ReleaseNotes.Count) { throw 'Use either -ReleaseNotesFile or -ReleaseNotes.' }
if ($ReleaseNotesFile) {
    $debugNotes = (Read-Utf8Text -Path (Get-Item -LiteralPath $ReleaseNotesFile).FullName).Trim()
} else {
    $debugNotes = (@($ReleaseNotes | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        ForEach-Object { '- ' + $_.Trim() }) -join "`n")
}
if ($DebugPackage -and -not $debugNotes) { throw 'A debug prerelease requires release notes.' }

if (($Build -or [bool]$settings.buildBeforeUpload) -and -not $DryRun) {
    if ($DebugPackage) {
        if ($InstallerPath) { throw 'Use either -Build or -InstallerPath.' }
        $builtInstallers = @(& (Join-Path $repoRoot 'native-host\package.ps1') -Version $version `
            -DebugPackage -ReleaseNotes $debugNotes -PassThru | ForEach-Object {
                if ($_ -is [IO.FileInfo]) { $_ } else { Write-Host $_ }
            })
        if ($builtInstallers.Count -ne 1) { throw 'Expected one installer from the debug package build.' }
        $InstallerPath = $builtInstallers[0].FullName
    } else {
        & (Join-Path $repoRoot 'native-host\package.ps1') -Version $version -ReleaseNotes $ReleaseNotes
        if ($LASTEXITCODE -ne 0) { throw "Local package build failed with exit code $LASTEXITCODE" }
    }
}
$tag = $tagPrefix + $version
if ($DebugPackage) {
    $installer = Get-DebugInstaller -Root $artifactRoot -Version $version -Path $InstallerPath
    $artifactDirectory = $installer.DirectoryName
    $installerName = $installer.Name
    $artifactType = 'installer'
    $artifacts = @($installer)
    $isPrerelease = $true
    $stableInstallerAssetName = ''
} else {
    $artifactDirectory = Resolve-ArtifactDirectory -Root $artifactRoot -Version $version
    $updateMetadataPath = Join-Path $artifactDirectory 'Version.json'
    if (-not (Test-Path -LiteralPath $updateMetadataPath -PathType Leaf)) {
        throw "Update metadata is missing: $updateMetadataPath"
    }
    $metadataBytes = [IO.File]::ReadAllBytes($updateMetadataPath)
    $metadataText = [Text.UTF8Encoding]::new($false, $true).GetString($metadataBytes)
    if ($metadataText.StartsWith([string][char]0xFEFF, [StringComparison]::Ordinal)) {
        throw 'Version.json must use UTF-8 without a BOM.'
    }
    $metadata = $metadataText | ConvertFrom-Json
    Assert-UpdateMetadata -Metadata $metadata
    if ($version -ne $sourceVersion) {
        Write-Host "Local artifact version override: source $sourceVersion -> package $version"
    }

    $allArtifacts = @(Get-ChildItem -LiteralPath $artifactDirectory -File | Sort-Object Name)
    if (-not $allArtifacts.Count) { throw "No local artifacts found in $artifactDirectory" }
    $updateArchiveName = [string]$metadata.downloadUrl
    if ($updateArchiveName -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,254}\.zip$') {
        throw 'Version.json downloadUrl must be the ZIP asset filename on this release.'
    }
    $escapedVersion = [Regex]::Escape($version)
    $matchedInstallers = @($allArtifacts | Where-Object { $_.Name -match "^Iris-$escapedVersion-[0-9a-f]{6}\.exe$" })
    if ($artifactType -ne 'update' -and $matchedInstallers.Count -gt 1) { throw 'Multiple installers found in the package directory.' }
    $installerName = if ($matchedInstallers.Count -eq 1) { $matchedInstallers[0].Name } else { 'Iris.exe' }
    if ($artifactType -ne 'update' -and -not ($allArtifacts | Where-Object Name -EQ $installerName)) {
        throw "Installer is missing: $installerName"
    }
    $artifacts = switch ($artifactType) {
        'installer' { @($allArtifacts | Where-Object Name -EQ $installerName) }
        'update' { @($allArtifacts | Where-Object { $_.Name -eq 'Version.json' -or $_.Name -eq $updateArchiveName }) }
        default { @($allArtifacts | Where-Object { $_.Name -in @($installerName, 'Version.json', $updateArchiveName) }) }
    }
    if (-not $artifacts.Count) { throw "No artifacts matched artifactType=$artifactType" }

    if ([string]$metadata.latestVersion -ne $version) {
        throw "Version.json latestVersion '$($metadata.latestVersion)' does not match package version '$version'"
    }
    $updateArchivePath = Join-Path $artifactDirectory ([string]$metadata.downloadUrl)
    if (-not (Test-Path -LiteralPath $updateArchivePath -PathType Leaf)) { throw "Update package referenced by Version.json is missing: $updateArchivePath" }
    $archive = Get-Item -LiteralPath $updateArchivePath
    $archiveHash = (Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($archiveHash -ne ([string]$metadata.sha256).ToLowerInvariant()) { throw 'Version.json SHA-256 does not match the update package' }
    if ([long]$metadata.size -ne $archive.Length) { throw 'Version.json size does not match the update package' }

    $metadataReleaseNotes = @($metadata.releaseNotes | ForEach-Object {
        if (-not [string]::IsNullOrWhiteSpace([string]$_)) { ([string]$_).Trim() }
    })
    if (-not $metadataReleaseNotes.Count) {
        throw "Version $version has no release notes. Rebuild it with -ReleaseNotes before uploading."
    }
}

if (-not $DebugPackage -and [bool]$settings.generateChecksums) {
    $checksumPath = Join-Path $artifactDirectory 'SHA256SUMS.txt'
    $checksumInputs = @($artifacts | Where-Object Name -NE 'SHA256SUMS.txt')
    $checksumLines = @($checksumInputs | ForEach-Object {
        '{0}  {1}' -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant(), $_.Name
    })
    [IO.File]::WriteAllLines($checksumPath, $checksumLines, [Text.UTF8Encoding]::new($false))
    if ($artifactType -eq 'all') {
        $artifacts = @($artifacts + (Get-Item -LiteralPath $checksumPath) | Sort-Object Name)
    }
}

$uploadEntries = @()
foreach ($file in $artifacts) {
    $fileHash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $uploadEntries += [pscustomobject]@{
        File = $file
        UploadName = $file.Name
        Sha256 = $fileHash
    }
}
if ($artifactType -ne 'update' -and -not [string]::IsNullOrWhiteSpace($stableInstallerAssetName) -and $stableInstallerAssetName -ne $installerName) {
    $installerFile = $artifacts | Where-Object Name -EQ $installerName | Select-Object -First 1
    if ($null -ne $installerFile) {
        $installerHash = (Get-FileHash -LiteralPath $installerFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $uploadEntries += [pscustomobject]@{
            File = $installerFile
            UploadName = $stableInstallerAssetName
            Sha256 = $installerHash
        }
    }
}

$releaseName = (Get-RequiredText $settings.releaseName 'releaseName').Replace('{tag}', $tag).Replace('{version}', $version)
$description = (Get-RequiredText $settings.releaseDescription 'releaseDescription').Replace('{tag}', $tag).Replace('{version}', $version)
if ($DebugPackage) {
    $description = $debugNotes
} else {
    $description += "`n`n## Release notes`n"
    foreach ($note in $metadataReleaseNotes) {
        $description += "`n- $note"
    }
}
$description += "`n`n## Artifacts`n"
foreach ($entry in $uploadEntries) {
    $description += "`n- ``$($entry.UploadName)`` ($($entry.File.Length) bytes, SHA-256 ``$($entry.Sha256)``)"
}

$releasePageUrl = "$githubWebUrl/$repository/releases/tag/$tag"
Write-Host "Source: $source"
Write-Host "Target: $target"
Write-Host "Artifact type: $artifactType"
Write-Host "Repository: $repository"
Write-Host "Target commitish: $targetCommitish"
Write-Host "Version: $version"
Write-Host "Tag: $tag"
Write-Host "Prerelease: $isPrerelease"
Write-Host "Release URL: $releasePageUrl"
Write-Host "Upload assets: $($uploadEntries.Count)"
foreach ($entry in $uploadEntries) {
    if ($entry.UploadName -eq $entry.File.Name) {
        Write-Host "  - $($entry.UploadName) ($($entry.File.Length) bytes)"
    } else {
        Write-Host "  - $($entry.UploadName) <- $($entry.File.Name) ($($entry.File.Length) bytes)"
    }
}

if ($DryRun) {
    Write-Host 'Dry run complete. No GitHub releases, tags, or assets were changed.'
    exit 0
}

$token = [Environment]::GetEnvironmentVariable($tokenVariable)
if ([string]::IsNullOrWhiteSpace($token)) {
    throw "Environment variable $tokenVariable is not set. Store a GitHub access token with contents:write / repo scope in that variable."
}
$headers = @{
    Authorization = "Bearer $token"
    Accept = 'application/vnd.github+json'
    'X-GitHub-Api-Version' = '2022-11-28'
    'User-Agent' = 'Iris-Release-Publisher'
}

$releasesBase = "$githubApiUrl/repos/$repository/releases"
$tagSegment = ConvertTo-UrlSegment $tag
$release = if ($ReleaseId -gt 0) {
    Invoke-GitHubJson -Method GET -Uri "$releasesBase/$ReleaseId" -Headers $headers
} else {
    Invoke-GitHubJson -Method GET -Uri "$releasesBase/tags/$tagSegment" -Headers $headers -AllowNotFound
}
if ($ReleaseId -gt 0 -and $release.tag_name -ne $tag) { throw "Release $ReleaseId does not use tag $tag." }
if ($null -eq $release) {
    $matching = @()
    $page = 1
    do {
        $batch = @(Invoke-GitHubJson -Method GET -Uri "$releasesBase`?per_page=100&page=$page" -Headers $headers | ForEach-Object { $_ })
        $matching += @($batch | Where-Object { $_.tag_name -eq $tag })
        $page++
    } while ($batch.Count -eq 100)
    if ($matching.Count -gt 1) {
        throw "Multiple releases use $tag. Matching IDs: $($matching.id -join ', ')"
    }
    $release = $matching | Select-Object -First 1
}

$releaseBody = [ordered]@{
    tag_name = $tag
    target_commitish = $targetCommitish
    name = $releaseName
    body = $description
    draft = $true
    prerelease = $isPrerelease
}
if ($DebugPackage) {
    if ($null -ne $release -and -not $release.draft -and -not $release.prerelease) {
        throw "Tag $tag belongs to a published stable release."
    }
    $releaseBody.make_latest = 'false'
    $releaseBody.draft = $null -eq $release -or [bool]$release.draft
} elseif ($null -ne $release -and $release.prerelease) {
    throw "Tag $tag belongs to a prerelease. Use a new version number."
}
if ($null -eq $release) {
    $release = Invoke-GitHubJson -Method POST -Uri $releasesBase -Headers $headers -Body $releaseBody
    Write-Host "Created release: $tag"
}
if ([string]$release.id -notmatch '^[0-9]+$') { throw "Unexpected GitHub release identifier for $tag." }
if ($release.tag_name -cne $tag -or [bool]$release.prerelease -ne $isPrerelease) {
    throw "GitHub returned an unexpected release for $tag."
}
$releaseUri = "$releasesBase/$($release.id)"
$existingAssets = @(Get-ReleaseAssets -ReleaseUri $releaseUri -Headers $headers)
if (-not $DebugPackage) {
    if (-not $release.draft) {
        Assert-ReleaseAssets -Assets $existingAssets -Entries $uploadEntries -Tag $tag
        Write-Host "Already published with identical assets: $releasePageUrl"
        return
    }
    $unexpectedAssets = @($existingAssets | Where-Object { $_.name -cnotin $uploadEntries.UploadName })
    if ($unexpectedAssets.Count) {
        throw "Unexpected draft assets for ${tag}: $($unexpectedAssets.name -join ', '). Check the draft or use a new version number."
    }
}

$uploadUrlTemplate = if ($null -eq $release.upload_url) { '' } else { [string]$release.upload_url }
$uploadBase = if (-not [string]::IsNullOrWhiteSpace($uploadUrlTemplate)) {
    ($uploadUrlTemplate -replace '\{\?.*\}$', '')
} else {
    "https://uploads.github.com/repos/$repository/releases/$($release.id)/assets"
}
foreach ($entry in $uploadEntries) {
    Send-ReleaseAsset -File $entry.File -UploadName $entry.UploadName -LocalSha256 $entry.Sha256 `
        -ExistingAssets $existingAssets -ApiBase $githubApiUrl -Repository $repository `
        -UploadBase $uploadBase -Headers $headers -ForceUpload:$Force -RetryIncomplete
}

if ($DebugPackage) {
    $releaseBody.draft = $isDraft -and [bool]$release.draft
} else {
    Assert-ReleaseAssets -Assets @(Get-ReleaseAssets -ReleaseUri $releaseUri -Headers $headers) -Entries $uploadEntries -Tag $tag
    $releaseBody.draft = $isDraft
    if (-not $isDraft) { $releaseBody.make_latest = 'true' }
}
$release = Invoke-GitHubJson -Method PATCH -Uri $releaseUri -Headers $headers -Body $releaseBody
if ($release.tag_name -cne $tag -or [bool]$release.prerelease -ne $isPrerelease -or [bool]$release.draft -ne $releaseBody.draft) {
    throw "GitHub returned an unexpected release state for $tag."
}
$publishedUrl = if ($null -ne $release.html_url -and -not [string]::IsNullOrWhiteSpace([string]$release.html_url)) {
    [string]$release.html_url
} else {
    $releasePageUrl
}
if ($release.draft) { Write-Host "Saved release draft: $publishedUrl" }
else { Write-Host "Published release: $publishedUrl" }

param(
    [string]$Config = (Join-Path $PSScriptRoot '..\github-release.json'),
    [switch]$Build,
    [Alias('Version')]
    [string]$VersionOverride = '',
    [Alias('ReleaseNote')]
    [string[]]$ReleaseNotes = @(),
    [switch]$DryRun,
    [switch]$Force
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
        [switch]$ForceUpload
    )
    $existing = $ExistingAssets | Where-Object { $_.name -eq $UploadName } | Select-Object -First 1
    if ($null -ne $existing) {
        $remoteDigest = if ($null -eq $existing.digest) { '' } else { [string]$existing.digest }
        if ($remoteDigest.Trim().ToLowerInvariant() -eq ("sha256:$LocalSha256")) {
            Write-Host "Already uploaded: $UploadName"
            return
        }
        if (-not $ForceUpload) {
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
        Invoke-WebRequest -Method Post -Uri $uploadUri -Headers $Headers -InFile $File.FullName `
            -ContentType 'application/octet-stream' -UseBasicParsing | Out-Null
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
$artifactRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot (Get-RequiredText $settings.artifactDirectory 'artifactDirectory')))
$versionPath = [IO.Path]::GetFullPath((Join-Path $repoRoot (Get-RequiredText $settings.versionFile 'versionFile')))

if (-not (Test-Path -LiteralPath $versionPath -PathType Leaf)) { throw "Version file not found: $versionPath" }
$versionInfo = Read-JsonFile -Path $versionPath
$sourceVersion = Get-RequiredText $versionInfo.version 'version.json.version'
$version = if ([string]::IsNullOrWhiteSpace($VersionOverride)) { $sourceVersion } else { $VersionOverride.Trim() }
if ($version -notmatch '^[0-9A-Za-z][0-9A-Za-z._+-]*$') { throw "Invalid package version: $version" }

if (($Build -or [bool]$settings.buildBeforeUpload) -and -not $DryRun) {
    & (Join-Path $repoRoot 'native-host\package.ps1') -Version $version -ReleaseNotes $ReleaseNotes
    if ($LASTEXITCODE -ne 0) { throw "Local package build failed with exit code $LASTEXITCODE" }
}
$artifactDirectory = Resolve-ArtifactDirectory -Root $artifactRoot -Version $version
$updateMetadataPath = Join-Path $artifactDirectory 'Version.json'
if (-not (Test-Path -LiteralPath $updateMetadataPath -PathType Leaf)) {
    throw "Update metadata is missing: $updateMetadataPath"
}
$metadata = Read-JsonFile -Path $updateMetadataPath
$tag = $tagPrefix + $version
if ($version -ne $sourceVersion) {
    Write-Host "Local artifact version override: source $sourceVersion -> package $version"
}

$allArtifacts = @(Get-ChildItem -LiteralPath $artifactDirectory -File | Sort-Object Name)
if (-not $allArtifacts.Count) { throw "No local artifacts found in $artifactDirectory" }
$updateArchiveName = if (-not [string]::IsNullOrWhiteSpace([string]$metadata.downloadUrl)) {
    [string]$metadata.downloadUrl
} else {
    "Iris-$version-win-x64.zip"
}
$escapedVersion = [Regex]::Escape($version)
$installerName = if (-not [string]::IsNullOrWhiteSpace([string]$metadata.installerFileName)) {
    [string]$metadata.installerFileName
} else {
    $matchedInstaller = $allArtifacts | Where-Object { $_.Name -match "^Iris-$escapedVersion-[0-9a-f]{6}\.exe$" } | Select-Object -First 1
    if ($null -ne $matchedInstaller) { $matchedInstaller.Name } else { 'Iris.exe' }
}
if ($artifactType -ne 'update' -and -not ($allArtifacts | Where-Object Name -EQ $installerName)) {
    throw "Installer referenced by Version.json is missing: $installerName"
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

if ([bool]$settings.generateChecksums) {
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
$description += "`n`n## Release notes`n"
foreach ($note in $metadataReleaseNotes) {
    $description += "`n- $note"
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
    Write-Host 'Dry run complete. No GitHub releases, tags, or assets were changed. The local checksum manifest was refreshed.'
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
$release = Invoke-GitHubJson -Method GET -Uri "$releasesBase/tags/$tagSegment" -Headers $headers -AllowNotFound
if ($null -eq $release -and $isDraft) {
    $allReleases = @(Invoke-GitHubJson -Method GET -Uri "$releasesBase`?per_page=100" -Headers $headers | ForEach-Object { $_ })
    $release = $allReleases | Where-Object { $_.tag_name -eq $tag } | Select-Object -First 1
}

$releaseBody = [ordered]@{
    tag_name = $tag
    target_commitish = $targetCommitish
    name = $releaseName
    body = $description
    draft = $isDraft
    prerelease = $isPrerelease
}
if ($null -eq $release) {
    $release = Invoke-GitHubJson -Method POST -Uri $releasesBase -Headers $headers -Body $releaseBody
    Write-Host "Created release: $tag"
}
else {
    $releaseId = [string]$release.id
    if ($releaseId -notmatch '^[0-9]+$') {
        throw "Unexpected GitHub release identifier for ${tag}: '$releaseId'"
    }
    $release = Invoke-GitHubJson -Method PATCH -Uri "$releasesBase/$releaseId" -Headers $headers -Body $releaseBody
    Write-Host "Updated release: $tag"
}

$uploadUrlTemplate = if ($null -eq $release.upload_url) { '' } else { [string]$release.upload_url }
$uploadBase = if (-not [string]::IsNullOrWhiteSpace($uploadUrlTemplate)) {
    ($uploadUrlTemplate -replace '\{\?.*\}$', '')
} else {
    "https://uploads.github.com/repos/$repository/releases/$($release.id)/assets"
}
$existingAssets = @()
if ($null -ne $release.assets) {
    $existingAssets = @($release.assets | ForEach-Object { $_ })
}

foreach ($entry in $uploadEntries) {
    Send-ReleaseAsset -File $entry.File -UploadName $entry.UploadName -LocalSha256 $entry.Sha256 `
        -ExistingAssets $existingAssets -ApiBase $githubApiUrl -Repository $repository `
        -UploadBase $uploadBase -Headers $headers -ForceUpload:$Force
}

$publishedUrl = if ($null -ne $release.html_url -and -not [string]::IsNullOrWhiteSpace([string]$release.html_url)) {
    [string]$release.html_url
} else {
    $releasePageUrl
}
Write-Host "Published release: $publishedUrl"

param(
    [string]$Config = (Join-Path $PSScriptRoot '..\gitlab-release.json'),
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
        ($_.Name -eq $Version -or $_.Name -match "^DeskFlow-$escapedVersion-[0-9a-f]{6}$" -or
            $_.Name -match "^DeskFlow-[0-9a-f]{6}-$escapedVersion$") -and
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

function Invoke-GitLabJson {
    param(
        [ValidateSet('GET','POST','PUT','DELETE')][string]$Method,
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
        throw "GitLab API request failed: $Method $Uri (HTTP $status) $detail"
    }
}

function Get-RemoteChecksum {
    param([string]$Uri, [hashtable]$Headers)
    try {
        $response = Invoke-WebRequest -Method Head -Uri $Uri -Headers $Headers -UseBasicParsing
        return [string]$response.Headers['X-Checksum-SHA256']
    }
    catch {
        $status = Get-HttpStatusCode $_
        if ($status -eq 404) { return $null }
        $detail = Get-HttpErrorDetail $_
        throw "Unable to inspect existing package file: HEAD $Uri (HTTP $status) $detail"
    }
}

function Send-PackageFile {
    param(
        [System.IO.FileInfo]$File,
        [string]$Uri,
        [hashtable]$Headers,
        [switch]$ForceUpload
    )
    $localHash = (Get-FileHash -LiteralPath $File.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $remoteHash = Get-RemoteChecksum -Uri $Uri -Headers $Headers
    if (-not [string]::IsNullOrWhiteSpace($remoteHash)) {
        if ($remoteHash.Trim().ToLowerInvariant() -eq $localHash) {
            Write-Host "Already uploaded: $($File.Name)"
            return
        }
        if (-not $ForceUpload) {
            throw "A different file already exists for $($File.Name). Bump version.json or rerun with -Force if duplicate package files are enabled in GitLab."
        }
    }
    try {
        Invoke-WebRequest -Method Put -Uri $Uri -Headers $Headers -InFile $File.FullName `
            -ContentType 'application/octet-stream' -UseBasicParsing | Out-Null
        Write-Host "Uploaded: $($File.Name)"
    }
    catch {
        $status = Get-HttpStatusCode $_
        $detail = Get-HttpErrorDetail $_
        throw "Package upload failed: $($File.Name) (HTTP $status) $detail"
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

$gitlabUrl = (Get-RequiredText $settings.gitlabUrl 'gitlabUrl').TrimEnd('/')
$project = Get-RequiredText $settings.project 'project'
$ref = Get-RequiredText $settings.ref 'ref'
$packageName = Get-RequiredText $settings.packageName 'packageName'
$tagPrefix = if ($null -eq $settings.tagPrefix) { 'v' } else { [string]$settings.tagPrefix }
$tokenVariable = Get-RequiredText $settings.tokenEnvironmentVariable 'tokenEnvironmentVariable'
$tokenHeader = Get-RequiredText $settings.tokenHeader 'tokenHeader'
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
$metadata = $null
if (Test-Path -LiteralPath $updateMetadataPath -PathType Leaf) {
    $metadata = Read-JsonFile -Path $updateMetadataPath
}
$tag = $tagPrefix + $version
if ($version -ne $sourceVersion) {
    Write-Host "Local artifact version override: source $sourceVersion -> package $version"
}

$allArtifacts = @(Get-ChildItem -LiteralPath $artifactDirectory -File | Sort-Object Name)
if (-not $allArtifacts.Count) { throw "No local artifacts found in $artifactDirectory" }
$updateArchiveName = if ($null -ne $metadata -and -not [string]::IsNullOrWhiteSpace([string]$metadata.downloadUrl)) {
    [string]$metadata.downloadUrl
} else {
    "DeskFlow-$version-win-x64.zip"
}
$installerName = if ($null -ne $metadata -and -not [string]::IsNullOrWhiteSpace([string]$metadata.installerFileName)) {
    [string]$metadata.installerFileName
} else {
    'DeskFlow.exe'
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

if ($null -ne $metadata) {
    if ([string]$metadata.latestVersion -ne $version) {
        throw "Version.json latestVersion '$($metadata.latestVersion)' does not match package version '$version'"
    }
    $updateArchivePath = Join-Path $artifactDirectory ([string]$metadata.downloadUrl)
    if (-not (Test-Path -LiteralPath $updateArchivePath -PathType Leaf)) { throw "Update package referenced by Version.json is missing: $updateArchivePath" }
    $archive = Get-Item -LiteralPath $updateArchivePath
    $archiveHash = (Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($archiveHash -ne ([string]$metadata.sha256).ToLowerInvariant()) { throw 'Version.json SHA-256 does not match the update package' }
    if ([long]$metadata.size -ne $archive.Length) { throw 'Version.json size does not match the update package' }
}
else {
    throw "Update metadata is missing: $updateMetadataPath"
}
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

$projectSegment = ConvertTo-UrlSegment $project
$packageSegment = ConvertTo-UrlSegment $packageName
$versionSegment = ConvertTo-UrlSegment $version
$apiBase = "$gitlabUrl/api/v4"
$packageBase = "$apiBase/projects/$projectSegment/packages/generic/$packageSegment/$versionSegment"
$releaseBase = "$apiBase/projects/$projectSegment/releases"
$tagSegment = ConvertTo-UrlSegment $tag
$releaseName = (Get-RequiredText $settings.releaseName 'releaseName').Replace('{tag}', $tag).Replace('{version}', $version)
$description = (Get-RequiredText $settings.releaseDescription 'releaseDescription').Replace('{tag}', $tag).Replace('{version}', $version)
$description += "`n`n## Release notes`n"
foreach ($note in $metadataReleaseNotes) {
    $description += "`n- $note"
}
$description += "`n`n## Artifacts`n"
foreach ($file in $artifacts) {
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $description += "`n- ``$($file.Name)`` ($($file.Length) bytes, SHA-256 ``$hash``)"
}

Write-Host "Source: $source"
Write-Host "Target: $target"
Write-Host "Artifact type: $artifactType"
Write-Host "Project: $project"
Write-Host "Version: $version"
Write-Host "Tag: $tag"
Write-Host "Artifacts: $($artifacts.Count)"
foreach ($file in $artifacts) { Write-Host "  - $($file.Name) ($($file.Length) bytes)" }

if ($DryRun) {
    Write-Host 'Dry run complete. No GitLab packages, tags, releases, or links were changed. The local checksum manifest was refreshed.'
    exit 0
}

$token = [Environment]::GetEnvironmentVariable($tokenVariable)
if ([string]::IsNullOrWhiteSpace($token)) {
    throw "Environment variable $tokenVariable is not set. Store a GitLab access token with api scope in that variable."
}
$headers = @{ $tokenHeader = $token }

foreach ($file in $artifacts) {
    $fileSegment = ConvertTo-UrlSegment $file.Name
    Send-PackageFile -File $file -Uri "$packageBase/$fileSegment" -Headers $headers -ForceUpload:$Force
}

$releaseUri = "$releaseBase/$tagSegment"
$release = Invoke-GitLabJson -Method GET -Uri $releaseUri -Headers $headers -AllowNotFound
if ($null -eq $release) {
    $release = Invoke-GitLabJson -Method POST -Uri $releaseBase -Headers $headers -Body ([ordered]@{
        name = $releaseName
        tag_name = $tag
        description = $description
        ref = $ref
    })
    Write-Host "Created release: $tag"
}
else {
    $release = Invoke-GitLabJson -Method PUT -Uri $releaseUri -Headers $headers -Body ([ordered]@{
        name = $releaseName
        description = $description
    })
    Write-Host "Updated release: $tag"
}

$linksUri = "$releaseUri/assets/links"
# Invoke-RestMethod emits a JSON array as one object, so ForEach-Object is required
# to flatten it; otherwise a single element holding the whole array is returned.
$existingLinks = @(Invoke-GitLabJson -Method GET -Uri $linksUri -Headers $headers | ForEach-Object { $_ })
$directPrefix = (Get-RequiredText $settings.directAssetPathPrefix 'directAssetPathPrefix').TrimEnd('/')
if (-not $directPrefix.StartsWith('/')) { $directPrefix = '/' + $directPrefix }
foreach ($file in $artifacts) {
    $fileSegment = ConvertTo-UrlSegment $file.Name
    $fileUri = "$packageBase/$fileSegment"
    # Keep the latest-installer permalink stable while the downloaded filename
    # identifies the exact installer content and version.
    $directFileName = if ($file.Name -eq $installerName) { 'DeskFlow.exe' } else { $file.Name }
    $directAssetPath = "$directPrefix/$directFileName"
    $linkBody = [ordered]@{
        name = $file.Name
        url = $fileUri
        direct_asset_path = $directAssetPath
        link_type = 'package'
    }
    $existing = $existingLinks | Where-Object {
        $_.name -eq $file.Name -or ($file.Name -eq $installerName -and
            ($_.name -eq 'DeskFlow.exe' -or ([string]$_.direct_asset_url).EndsWith($directAssetPath)))
    } | Select-Object -First 1
    if ($null -eq $existing) {
        Invoke-GitLabJson -Method POST -Uri $linksUri -Headers $headers -Body $linkBody | Out-Null
        Write-Host "Created release link: $($file.Name)"
    }
    else {
        $linkId = [string]$existing.id
        if ($linkId -notmatch '^[0-9]+$') {
            throw "Unexpected release link identifier for $($file.Name): '$linkId'"
        }
        Invoke-GitLabJson -Method PUT -Uri "$linksUri/$linkId" -Headers $headers -Body $linkBody | Out-Null
        Write-Host "Updated release link: $($file.Name)"
    }
}

Write-Host "Published release: $gitlabUrl/$project/-/releases/$tag"

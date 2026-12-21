function Get-IrisProjectVersion {
    param([string]$Root, [string]$Requested, [switch]$DebugMode)
    $source = & node (Join-Path $Root 'frontend/scripts/project-version.mjs')
    if ($LASTEXITCODE -ne 0 -or !$source) { throw 'Project version validation failed.' }
    if ([string]::IsNullOrWhiteSpace($Requested)) { return $source }
    if (!$DebugMode -and $Requested.Trim() -cne $source) {
        throw "Requested version $Requested differs from version.json $source. Run .\set-version.ps1 first."
    }
    return $Requested.Trim()
}

function Assert-IrisBinaryVersion {
    param([string]$Path, [version]$Expected, [switch]$Installer)
    $expectedParts = '{0}.{1}.{2}.{3}' -f $Expected.Major, $Expected.Minor,
        [Math]::Max(0, $Expected.Build), [Math]::Max(0, $Expected.Revision)
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($Path)
    $actual = '{0}.{1}.{2}.{3}' -f $info.FileMajorPart, $info.FileMinorPart, $info.FileBuildPart, $info.FilePrivatePart
    if (!$info.FileVersion -or $actual -cne $expectedParts) {
        throw "File version mismatch for $Path (found $actual, expected $expectedParts)"
    }
    if (!$Installer -and [Reflection.AssemblyName]::GetAssemblyName($Path).Version.ToString() -cne $expectedParts) {
        throw "Assembly version mismatch for $Path (expected $expectedParts)"
    }
}

# Re-read the staged files before making latest.json visible.
function Assert-IrisReleaseVersion {
    param([string]$Root, [string]$Version, [string]$Manifest, [string]$Pointer, [string]$Zip)
    $null = Get-IrisProjectVersion -Root $Root -Requested $Version
    $metadata = [IO.File]::ReadAllText($Manifest) | ConvertFrom-Json
    $latest = [IO.File]::ReadAllText($Pointer) | ConvertFrom-Json
    $fields = 'updateAvailable', 'latestVersion', 'downloadUrl', 'sha256', 'size', 'mandatory', 'releaseNotes'
    if (Compare-Object $fields @($metadata.PSObject.Properties.Name) -CaseSensitive) {
        throw 'Unexpected Version.json fields.'
    }
    if ($metadata.updateAvailable -isnot [bool] -or $metadata.mandatory -isnot [bool] -or
        $metadata.latestVersion -isnot [string] -or $metadata.downloadUrl -isnot [string] -or
        $metadata.sha256 -isnot [string] -or $metadata.releaseNotes -isnot [array] -or
        ($metadata.size -isnot [int] -and $metadata.size -isnot [long])) {
        throw 'Invalid Version.json field types.'
    }
    if ($metadata.latestVersion -cne $Version -or $latest.version -cne $Version -or
        $latest.manifest -cne "$Version/Version.json" -or
        $latest.metadataSha256 -ne (Get-FileHash -LiteralPath $Manifest -Algorithm SHA256).Hash) {
        throw 'Release version or manifest pointer mismatch.'
    }
    $file = Get-Item -LiteralPath $Zip
    if (!$file.Name.StartsWith("Iris-$Version-") -or $metadata.downloadUrl -cne $file.Name -or $metadata.size -ne $file.Length -or
        $metadata.sha256 -ne (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash) {
        throw 'Release ZIP metadata mismatch.'
    }
}

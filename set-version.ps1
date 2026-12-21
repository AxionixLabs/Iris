param(
    [Parameter(Mandatory = $true)]
    [string]$Version
)

$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'frontend/scripts/project-version.mjs') --set $Version
if ($LASTEXITCODE -ne 0) { throw 'Version synchronization failed.' }

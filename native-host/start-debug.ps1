param(
    [Alias('Version')]
    [string]$VersionOverride = '0.1.0',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$executable = Join-Path $hostRoot 'bin\DeskFlow.Native.exe'

$running = @(Get-Process -Name 'DeskFlow.Native' -ErrorAction SilentlyContinue)
if ($running.Count) {
    throw 'DeskFlow is already running. Close the installed or local instance before starting debug mode.'
}

if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1') -Version $VersionOverride -DebugBuild
    if ($LASTEXITCODE -ne 0) { throw "Debug build failed with exit code $LASTEXITCODE" }
}
if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw "Debug executable not found: $executable"
}

Start-Process -FilePath $executable -WorkingDirectory (Split-Path -Parent $executable)
Write-Host "Debug DeskFlow started: $executable (version $VersionOverride)"

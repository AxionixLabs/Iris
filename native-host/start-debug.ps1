param(
    [Alias('Version')]
    [string]$VersionOverride = '',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$executable = Join-Path $hostRoot 'bin\Iris.Native.exe'

. (Join-Path $hostRoot 'version-checks.ps1')
$VersionOverride = Get-IrisProjectVersion -Root (Split-Path -Parent $hostRoot) -Requested $VersionOverride -DebugMode
$running = @(Get-Process -Name 'Iris.Native' -ErrorAction SilentlyContinue)
if ($running.Count) {
    throw 'Iris is already running. Close the installed or local instance before starting debug mode.'
}

if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1') -Version $VersionOverride -DebugBuild
    if ($LASTEXITCODE -ne 0) { throw "Debug build failed with exit code $LASTEXITCODE" }
}
if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw "Debug executable not found: $executable"
}

$runtime = Get-Content -LiteralPath (Join-Path $hostRoot 'bin/version.json') -Raw | ConvertFrom-Json
Start-Process -FilePath $executable -WorkingDirectory (Split-Path -Parent $executable)
Write-Host "Debug Iris started: $executable (version $($runtime.version))"

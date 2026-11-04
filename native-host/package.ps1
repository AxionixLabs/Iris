param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$binRoot = Join-Path $hostRoot 'bin'
$distRoot = Join-Path $repoRoot 'dist'
$compiler = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$launcherSource = Join-Path $hostRoot 'DeskFlow.Launcher.cs.txt'
$icon = Join-Path $hostRoot 'DeskFlow.ico'
$payload = Join-Path ([IO.Path]::GetTempPath()) ('DeskFlow.Payload.' + [Guid]::NewGuid().ToString('N') + '.zip')
$output = Join-Path $distRoot 'DeskFlow.exe'

if (-not (Test-Path -LiteralPath $icon)) {
    throw "Application icon not found: $icon"
}

if (-not $SkipBuild) {
    & (Join-Path $hostRoot 'build.ps1')
    if ($LASTEXITCODE -ne 0) { throw "Application build failed with exit code $LASTEXITCODE" }
}

foreach ($required in @('DeskFlow.Native.exe', 'config.json', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'frontend')) {
    if (-not (Test-Path -LiteralPath (Join-Path $binRoot $required))) {
        throw "Package input is missing: $required"
    }
}

New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
try {
    $packageInputs = @(
        (Join-Path $binRoot 'DeskFlow.Native.exe'),
        (Join-Path $binRoot 'config.json'),
        (Join-Path $binRoot 'Microsoft.Web.WebView2.Core.dll'),
        (Join-Path $binRoot 'Microsoft.Web.WebView2.WinForms.dll'),
        (Join-Path $binRoot 'WebView2Loader.dll'),
        (Join-Path $binRoot 'frontend')
    )
    Compress-Archive -Path $packageInputs -DestinationPath $payload -CompressionLevel Optimal
    $outputArgument = '/out:' + $output
    $resourceArgument = '/resource:' + $payload + ',DeskFlow.Payload.zip'
    & $compiler `
        /nologo `
        /target:winexe `
        /platform:x64 `
        /codepage:65001 `
        /win32icon:"$icon" `
        $outputArgument `
        /reference:System.dll `
        /reference:System.Core.dll `
        /reference:System.Windows.Forms.dll `
        /reference:System.IO.Compression.dll `
        /reference:System.IO.Compression.FileSystem.dll `
        $resourceArgument `
        "$launcherSource"
    if ($LASTEXITCODE -ne 0) { throw "Package compilation failed with exit code $LASTEXITCODE" }
}
finally {
    if (Test-Path -LiteralPath $payload) { Remove-Item -LiteralPath $payload -Force }
}

$file = Get-Item -LiteralPath $output
Write-Host ("Packaged: {0} ({1:N2} MB)" -f $file.FullName, ($file.Length / 1MB))

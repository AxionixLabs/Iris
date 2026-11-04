param(
    [string]$Version = '1.0.3856.49'
)

$ErrorActionPreference = 'Stop'

$hostRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $hostRoot
$packagesRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot '.packages'))
$packageRoot = [IO.Path]::GetFullPath((Join-Path $packagesRoot (Join-Path 'Microsoft.Web.WebView2' $Version)))
$managedPath = Join-Path $packageRoot 'lib\net462'
$loaderPath = Join-Path $packageRoot 'runtimes\win-x64\native\WebView2Loader.dll'
$requiredFiles = @(
    (Join-Path $managedPath 'Microsoft.Web.WebView2.Core.dll'),
    (Join-Path $managedPath 'Microsoft.Web.WebView2.WinForms.dll'),
    $loaderPath
)

$packagesPrefix = $packagesRoot.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
if (-not $packageRoot.StartsWith($packagesPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Unexpected WebView2 package path: $packageRoot"
}

if ($requiredFiles.Where({ -not (Test-Path -LiteralPath $_) }).Count -gt 0) {
    New-Item -ItemType Directory -Force -Path $packagesRoot | Out-Null
    $downloadPath = Join-Path $packagesRoot ('webview2-' + $Version + '-' + [Guid]::NewGuid().ToString('N') + '.nupkg')
    $extractPath = Join-Path $packagesRoot ('webview2-' + $Version + '-' + [Guid]::NewGuid().ToString('N'))
    $packageUri = 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
        $Version.ToLowerInvariant() + '/microsoft.web.webview2.' + $Version.ToLowerInvariant() + '.nupkg'
    try {
        Write-Host "Restoring Microsoft.Web.WebView2 $Version..."
        Invoke-WebRequest -Uri $packageUri -OutFile $downloadPath -UseBasicParsing
        New-Item -ItemType Directory -Force -Path $extractPath | Out-Null
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($downloadPath, $extractPath)

        if ($requiredFiles.Where({ -not (Test-Path -LiteralPath $_) }).Count -gt 0) {
            if (Test-Path -LiteralPath $packageRoot) {
                Remove-Item -LiteralPath $packageRoot -Recurse -Force
            }
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $packageRoot) | Out-Null
            Move-Item -LiteralPath $extractPath -Destination $packageRoot
        }
    }
    finally {
        if (Test-Path -LiteralPath $downloadPath) { Remove-Item -LiteralPath $downloadPath -Force }
        if (Test-Path -LiteralPath $extractPath) { Remove-Item -LiteralPath $extractPath -Recurse -Force }
    }
}

if ($requiredFiles.Where({ -not (Test-Path -LiteralPath $_) }).Count -gt 0) {
    throw "Microsoft.Web.WebView2 $Version is incomplete in $packageRoot"
}

[pscustomobject]@{
    ManagedPath = $managedPath
    LoaderPath = $loaderPath
    Version = $Version
}

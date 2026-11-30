$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$output = Join-Path $repo '.tmp\acrylic-backdrop'
New-Item -ItemType Directory -Path $output -Force | Out-Null
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /target:exe /platform:x64 /codepage:65001 "/out:$output\AcrylicBackdropSmoke.exe" /reference:System.dll /reference:System.Core.dll `
    (Join-Path $repo 'native-host\src\Platform\Windows\WindowsAcrylicBackdrop.cs') (Join-Path $PSScriptRoot 'AcrylicBackdropSmoke.cs')
if ($LASTEXITCODE -ne 0) { throw 'Backdrop smoke compilation failed' }
& (Join-Path $output 'AcrylicBackdropSmoke.exe')
if ($LASTEXITCODE -ne 0) { throw 'Backdrop state/capability smoke failed' }

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$output = Join-Path $repo 'artifacts\device-tool-discovery-smoke'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$executable = Join-Path $output 'DeviceToolDiscoverySmoke.exe'
$sources = @(
    (Join-Path $repo 'native-host\src\Platform\Abstractions\PlatformContracts.cs'),
    (Join-Path $repo 'native-host\src\Platform\Windows\WindowsDeviceToolProvider.cs'),
    (Join-Path $PSScriptRoot 'DeviceToolDiscoverySmoke.cs')
)
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /target:exe /platform:x64 /codepage:65001 /reference:System.dll /reference:System.Core.dll "/out:$executable" @sources
if ($LASTEXITCODE -ne 0) { throw 'Device tool discovery smoke compilation failed' }
& $executable
if ($LASTEXITCODE -ne 0) { throw 'Device tool discovery smoke failed' }

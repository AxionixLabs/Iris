$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.runtime\logging-smoke'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$references = @(
    'System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll',
    'System.Web.Extensions.dll', 'System.Security.dll', 'System.Net.Http.dll',
    'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll',
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll',
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll'
)
$references += @('Foundation', 'Graphics', 'Media', 'Storage', 'Data', 'UI') | ForEach-Object {
    "C:\Windows\System32\WinMetadata\Windows.$_.winmd"
}
$references += @('Core', 'WinForms') | ForEach-Object {
    Join-Path $sdk.ManagedPath "Microsoft.Web.WebView2.$_.dll"
}
$sources = Get-ChildItem -LiteralPath (Join-Path $repo 'native-host\src') -Filter '*.cs' -Recurse |
    Sort-Object FullName | ForEach-Object { $_.FullName }
foreach ($entry in @('NativeLogSmoke', 'UpdateServiceSmoke')) {
    $arguments = @('/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
        "/main:DeskFlow.Native.$entry", "/out:$output\$entry.exe")
    $arguments += $references | ForEach-Object { "/reference:$_" }
    $arguments += $sources
    $arguments += Join-Path $PSScriptRoot "$entry.cs"
    & 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
    if ($LASTEXITCODE -ne 0) { throw "Logging smoke compilation failed: $entry" }
    & (Join-Path $output "$entry.exe")
    if ($LASTEXITCODE -ne 0) { throw "Logging smoke failed: $entry" }
}

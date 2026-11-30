$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.runtime\actual-image-smoke'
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
$arguments = @('/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
    '/main:DeskFlow.Native.SubmissionActualImagesSmoke', "/out:$output\SubmissionActualImagesSmoke.exe")
$arguments += $references | ForEach-Object { "/reference:$_" }
$arguments += Get-ChildItem -LiteralPath (Join-Path $repo 'native-host\src') -Filter '*.cs' -Recurse |
    Sort-Object FullName | ForEach-Object { $_.FullName }
$arguments += Join-Path $PSScriptRoot 'SubmissionActualImagesSmoke.cs'
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Actual image smoke compilation failed' }
$imageTestFfmpeg = (Get-Command ffmpeg -ErrorAction Stop).Source
$video = Join-Path $output 'fixture.mp4'
& $imageTestFfmpeg -hide_banner -loglevel error -y -f lavfi -i 'color=c=blue:size=320x640:rate=10:duration=2' -c:v libx264 -pix_fmt yuv420p $video
if ($LASTEXITCODE -ne 0) { throw 'Actual image video fixture generation failed' }
& (Join-Path $output 'SubmissionActualImagesSmoke.exe') $video $imageTestFfmpeg
if ($LASTEXITCODE -ne 0) { throw 'Actual image smoke failed' }

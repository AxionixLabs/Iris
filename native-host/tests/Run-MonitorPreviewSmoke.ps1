$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.runtime\monitor-preview-smoke'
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
    '/main:DeskFlow.Native.MonitorPreviewSmoke', "/out:$output\MonitorPreviewSmoke.exe")
$arguments += $references | ForEach-Object { "/reference:$_" }
$arguments += Get-ChildItem -LiteralPath (Join-Path $repo 'native-host\src') -Filter '*.cs' -Recurse |
    Sort-Object FullName | ForEach-Object { $_.FullName }
$arguments += Join-Path $PSScriptRoot 'MonitorPreviewSmoke.cs'
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Monitor preview smoke compilation failed' }
$previewTestFfmpeg = (Get-Command ffmpeg -ErrorAction Stop).Source
foreach ($previewOrientation in @('portrait','landscape')) {
    $previewSize = if ($previewOrientation -eq 'portrait') { '320x640' } else { '640x320' }
    & $previewTestFfmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=blue:size=${previewSize}:rate=10:duration=2,drawbox=x=(iw-100)/2:y=(ih-100)/2:w=100:h=100:color=red:t=fill" -c:v libx264 -preset ultrafast -pix_fmt yuv420p -f mpegts (Join-Path $output "$previewOrientation.ts")
    if ($LASTEXITCODE -ne 0) { throw 'Orientation fixture generation failed' }
}
$previewSource = Join-Path $output 'rotation.mp4'
& $previewTestFfmpeg -hide_banner -loglevel error -y -i "concat:$output/portrait.ts|$output/landscape.ts|$output/portrait.ts" -c:v copy $previewSource
if ($LASTEXITCODE -ne 0) { throw 'Dynamic-resolution fixture mux failed' }
& (Join-Path $output 'MonitorPreviewSmoke.exe') $previewSource $previewTestFfmpeg
if ($LASTEXITCODE -ne 0) { throw 'Monitor preview smoke failed' }

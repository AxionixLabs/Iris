$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sdk = & (Join-Path $repo 'native-host\resolve-webview2.ps1')
$output = Join-Path $repo '.tmp\dialog-window-focus'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$references = @('System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll')
$references += @('Core', 'WinForms') | ForEach-Object {
    Join-Path $sdk.ManagedPath "Microsoft.Web.WebView2.$_.dll"
}
$arguments = @('/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
    '/main:DialogWindowFocusSmoke', "/out:$output\DialogWindowFocusSmoke.exe")
$arguments += $references | ForEach-Object { "/reference:$_" }
$arguments += @(
    'native-host\src\Host\WebViewDialogForm.cs',
    'native-host\src\Platform\Windows\WindowsAcrylicBackdrop.cs',
    'native-host\src\Interop\NativeMethods.cs',
    'native-host\tests\DialogWindowFocusSmoke.cs'
) | ForEach-Object { Join-Path $repo $_ }
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' @arguments
if ($LASTEXITCODE -ne 0) { throw 'Dialog window focus smoke compilation failed' }
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.Core.dll') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk.ManagedPath 'Microsoft.Web.WebView2.WinForms.dll') -Destination $output -Force
Copy-Item -LiteralPath $sdk.LoaderPath -Destination $output -Force
& (Join-Path $output 'DialogWindowFocusSmoke.exe')
if ($LASTEXITCODE -ne 0) { throw 'Dialog window focus/taskbar smoke failed' }

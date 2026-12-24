param([string]$HostPath = (Join-Path $PSScriptRoot '..\bin\Iris.Native.exe'))
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Core') {
    & powershell.exe -NoProfile -File $PSCommandPath -HostPath $HostPath
    if ($LASTEXITCODE) { throw 'Chromium log probe failed' }
    return
}
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path $HostPath).Path)
$type = $assembly.GetType('Iris.Native.ChromiumGpuLog', $true)
$filter = $type.GetMethod('Filter', [Reflection.BindingFlags]'NonPublic,Static')
$prefix = '[123:456:1223/202137.718:ERROR:'
$source = $prefix + 'components\viz\service\gl\exit_code.cc:11] '
$restart = 'Restarting GPU process due to unrecoverable error. DXGI_ERROR_DEVICE_RESET'
$result = $filter.Invoke($null, @($source + $restart))
if (!$result -or !$result.Contains($restart)) { throw 'Lost GPU restart reason' }
$result = $filter.Invoke($null, @($prefix + 'content\browser\gpu\gpu_process_host.cc:1089] GPU process exited unexpectedly: exit_code=34'))
if (!$result -or !$result.Contains('exit_code=34')) { throw 'Lost GPU exit code' }
$result = $filter.Invoke($null, @($source + 'context lost token=privatevalue'))
if (!$result -or $result.Contains('privatevalue')) { throw 'Failed to redact token' }
foreach ($ignored in @(
    ($prefix + 'CONSOLE:2] ' + $restart),
    ($prefix + 'components\optimization_guide\performance_class.cc:109] Unrelated'),
    ($source + 'https://example.test/private'),
    ($source + 'file:///private'),
    ($source + 'C:\Users\Example\private'),
    ($source + 'data:image/png;base64,private'),
    ('malformed ' + $restart)
)) {
    if ($null -ne $filter.Invoke($null, @($ignored))) { throw 'Unexpected diagnostic content' }
}
Write-Output 'Chromium GPU log filter checks passed'

param([string]$HostPath = (Join-Path $PSScriptRoot '..\bin\Iris.Native.exe'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path $HostPath).Path)
$nonPublicStatic = [Reflection.BindingFlags]'NonPublic,Static'
$nonPublicInstance = [Reflection.BindingFlags]'NonPublic,Instance'

$submitterType = $assembly.GetType('Iris.Native.SubmissionSubmitter', $true)
$profileType = $assembly.GetType('Iris.Native.SubmissionSubmitterProfile', $true)
$snapshotType = $assembly.GetType('Iris.Native.SubmissionSubmitterSnapshot', $true)
$phoneType = $assembly.GetType('Iris.Native.PhoneMonitorService', $true)
$pcType = $assembly.GetType('Iris.Native.PcLogService', $true)

$resolveMethod = $submitterType.GetMethod('ResolveForSubmission', $nonPublicStatic, $null, @(
    [string], [string], $profileType, [System.Collections.Generic.IEnumerable[string]]
), $null)
$resolveWithOsMethod = $submitterType.GetMethod('ResolveForSubmission', $nonPublicStatic, $null, @(
    [string], [string], $profileType, [System.Collections.Generic.IEnumerable[string]], [string]
), $null)
$normalizeOsMethod = $submitterType.GetMethod('NormalizeOs', $nonPublicStatic)
$addFieldsMethod = $submitterType.GetMethod('AddFields', $nonPublicStatic)
$clearCacheMethod = $submitterType.GetMethod('ClearCacheForTests', $nonPublicStatic)
$phoneFormMethod = $phoneType.GetMethod('CreateSubmissionForm', $nonPublicStatic)
$pcFormMethod = $pcType.GetMethod('CreateAnalysisFormWithSubmitter', $nonPublicStatic)

function Read-FormFields([System.Net.Http.MultipartFormDataContent]$Form) {
    $map = @{}
    $counts = @{}
    foreach ($part in $Form) {
        $key = $part.Headers.ContentDisposition.Name.Trim('"')
        if (!$part.Headers.ContentDisposition.FileName) {
            if (!$counts.ContainsKey($key)) { $counts[$key] = 0 }
            $counts[$key]++
            $map[$key] = $part.ReadAsStringAsync().Result
        }
    }
    return @{ Fields = $map; Counts = $counts }
}

function New-Profile([string]$Name, [string]$Account) {
    return [Activator]::CreateInstance($profileType, $nonPublicInstance, $null, @($Name, $Account), $null)
}

$env:IRIS_SUBMITTER_STATS_ENDPOINTS = ''
$clearCacheMethod.Invoke($null, @())

$localEndpoint = 'http://127.0.0.1:8011/submissions'
$onlineEndpoint = 'http://192.168.2.82/submissions'
$enabledLocalOnly = [string[]]@($localEndpoint)
$emptyEndpoints = [string[]]@()

# 1. 连接未升级服务端（开关关闭）：绝不发送 submitterName / submitterAccount
$snapDisabled = $resolveMethod.Invoke($null, @('sub-disabled-1', $onlineEndpoint, (New-Profile '张三' 'zhangsan'), $enabledLocalOnly))
$form1 = $phoneFormMethod.Invoke($null, @($null, 'sub-disabled-1', 'ai_one_click', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapDisabled))
try {
    $r1 = Read-FormFields $form1
    if ($r1.Fields.ContainsKey('submitterName') -or $r1.Fields.ContainsKey('submitterAccount')) {
        throw 'Unconfirmed endpoint must omit submitter fields'
    }
} finally { $form1.Dispose() }

# 2. 首次提交（含前后空白）+ echo=false 自动建单：正常去空白上报，且各字段最多出现一次
$snapAuto = $resolveMethod.Invoke($null, @('sub-auto-1', $localEndpoint, (New-Profile '  张三  ' '  zhangsan '), $enabledLocalOnly))
$form2 = $phoneFormMethod.Invoke($null, @($null, 'sub-auto-1', 'ai_one_click', '', 'tok', 'prompt', $false, 'Tpl', '', '', $snapAuto))
try {
    $addFieldsMethod.Invoke($null, @($form2, $snapAuto)) # 重复追加必须幂等
    $r2 = Read-FormFields $form2
    if ($r2.Fields.submitterName -cne '张三' -or $r2.Fields.submitterAccount -cne 'zhangsan') {
        throw 'Expected trimmed submitterName and submitterAccount'
    }
    if ($r2.Counts['submitterName'] -ne 1 -or $r2.Counts['submitterAccount'] -ne 1) {
        throw 'Submitter fields must be appended at most once'
    }
    if ($r2.Fields.echo -cne 'false') { throw 'echo=false must be preserved' }
} finally { $form2.Dispose() }

# 3. 通过 previousSubmissionId 关联旧任务的新 submissionId：作为新任务取本次发起人
$snapLinked = $resolveMethod.Invoke($null, @('sub-linked-2', $localEndpoint, (New-Profile '李四' 'lisi'), $enabledLocalOnly))
$form3 = $phoneFormMethod.Invoke($null, @($null, 'sub-linked-2', 'manual_review', 'sub-auto-1', 'tok', 'prompt', $true, '', '', '', $snapLinked))
try {
    $r3 = Read-FormFields $form3
    if ($r3.Fields.previousSubmissionId -cne 'sub-auto-1' -or
        $r3.Fields.submitterName -cne '李四' -or $r3.Fields.submitterAccount -cne 'lisi') {
        throw 'Linked submission must carry current submitter'
    }
} finally { $form3.Dispose() }

# 4. 仅姓名 / 仅账号 / 占位符（null、undefined、未知用户）独立过滤与省略
$snapNameOnly = $resolveMethod.Invoke($null, @('sub-name-only', $localEndpoint, (New-Profile '王五' 'null'), $enabledLocalOnly))
$form4 = $phoneFormMethod.Invoke($null, @($null, 'sub-name-only', 'manual_review', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapNameOnly))
try {
    $r4 = Read-FormFields $form4
    if ($r4.Fields.submitterName -cne '王五' -or $r4.Fields.ContainsKey('submitterAccount')) {
        throw 'Name-only profile must omit invalid/missing account'
    }
} finally { $form4.Dispose() }

$snapAccountOnly = $resolveMethod.Invoke($null, @('sub-acc-only', $localEndpoint, (New-Profile '未知用户' 'wangwu'), $enabledLocalOnly))
$form5 = $phoneFormMethod.Invoke($null, @($null, 'sub-acc-only', 'manual_review', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapAccountOnly))
try {
    $r5 = Read-FormFields $form5
    if ($r5.Fields.ContainsKey('submitterName') -or $r5.Fields.submitterAccount -cne 'wangwu') {
        throw 'Account-only profile must omit placeholder name'
    }
} finally { $form5.Dispose() }

$snapBothMissing = $resolveMethod.Invoke($null, @('sub-empty', $localEndpoint, (New-Profile 'undefined' '   '), $enabledLocalOnly))
$form6 = $phoneFormMethod.Invoke($null, @($null, 'sub-empty', 'ai_one_click', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapBothMissing))
try {
    $r6 = Read-FormFields $form6
    if ($r6.Fields.ContainsKey('submitterName') -or $r6.Fields.ContainsKey('submitterAccount')) {
        throw 'Both-missing/placeholder profile must omit both fields'
    }
} finally { $form6.Dispose() }

# 5. 网络超时后使用相同 submissionId 重发：即使已切换账号或关闭开关，也必须复用首次快照（含当时省略的字段）
$snapResend = $resolveMethod.Invoke($null, @('sub-acc-only', $localEndpoint, (New-Profile '新用户' 'newuser'), $emptyEndpoints))
$form7 = $phoneFormMethod.Invoke($null, @($null, 'sub-acc-only', 'manual_review', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapResend))
try {
    $r7 = Read-FormFields $form7
    if ($r7.Fields.ContainsKey('submitterName') -or $r7.Fields.submitterAccount -cne 'wangwu') {
        throw 'Same submissionId resend must freeze original fields and omissions'
    }
} finally { $form7.Dispose() }

# 6. PC 日志分析表单同步支持 submitterName / submitterAccount / os
$images = [Collections.Generic.List[Collections.Generic.Dictionary[string,object]]]::new()
$snapPc = $resolveWithOsMethod.Invoke($null, @('iris-pc-probe-1', $localEndpoint, (New-Profile '张三' 'zhangsan'), $enabledLocalOnly, 'windows'))
$formPc = $pcFormMethod.Invoke($null, @($PSCommandPath, 'iris-pc-probe-1', 'Product', 'dummy', 'context', $images, 'Local Name', $snapPc))
try {
    $rPc = Read-FormFields $formPc
    if ($rPc.Fields.submitterName -cne '张三' -or $rPc.Fields.submitterAccount -cne 'zhangsan' -or $rPc.Fields.os -cne 'windows') {
        throw 'PC analysis form must include submitter fields and os=windows when enabled'
    }
} finally { $formPc.Dispose() }

# 7. 可选字段 os 枚举标准化、未升级服务端省略、同 submissionId 重发冻结
$snapOsDisabled = $resolveWithOsMethod.Invoke($null, @('sub-os-off', $onlineEndpoint, (New-Profile '张三' 'zhangsan'), $enabledLocalOnly, 'ios'))
$formOsOff = $phoneFormMethod.Invoke($null, @($null, 'sub-os-off', 'ai_one_click', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapOsDisabled))
try {
    $rOff = Read-FormFields $formOsOff
    if ($rOff.Fields.ContainsKey('os')) { throw 'Unconfirmed endpoint must omit os field' }
} finally { $formOsOff.Dispose() }

foreach ($pair in @(
    @('Android', 'android'), @('iOS', 'ios'), @('Windows', 'windows'),
    @('macOS', 'macos'), @('Linux', 'linux'), @('other', 'other'),
    @('HarmonyOS', 'other'), @('   ', '')
)) {
    $actual = [string]$normalizeOsMethod.Invoke($null, @($pair[0]))
    if ($actual -cne $pair[1]) { throw "NormalizeOs('$($pair[0])') expected '$($pair[1])', got '$actual'" }
}

$snapIos = $resolveWithOsMethod.Invoke($null, @('sub-ios-1', $localEndpoint, (New-Profile '张三' 'zhangsan'), $enabledLocalOnly, 'ios'))
$formIos = $phoneFormMethod.Invoke($null, @($null, 'sub-ios-1', 'ai_one_click', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapIos))
try {
    $addFieldsMethod.Invoke($null, @($formIos, $snapIos))
    $rIos = Read-FormFields $formIos
    if ($rIos.Fields.os -cne 'ios' -or $rIos.Counts['os'] -ne 1) {
        throw 'iOS submission must carry os=ios at most once'
    }
} finally { $formIos.Dispose() }

$snapIosResend = $resolveWithOsMethod.Invoke($null, @('sub-ios-1', $localEndpoint, (New-Profile '李四' 'lisi'), $enabledLocalOnly, 'android'))
$formIosResend = $phoneFormMethod.Invoke($null, @($null, 'sub-ios-1', 'ai_one_click', '', 'tok', 'prompt', $true, 'Tpl', '', '', $snapIosResend))
try {
    $rIosResend = Read-FormFields $formIosResend
    if ($rIosResend.Fields.os -cne 'ios' -or $rIosResend.Fields.submitterAccount -cne 'zhangsan') {
        throw 'Same submissionId resend must preserve original os and submitter'
    }
} finally { $formIosResend.Dispose() }

# 8. 默认配置及老版本遗留的空数组 [] 均对所有地址开启上报，紧急场景仍可通过环境变量 off 关闭
$routerType = $assembly.GetType('Iris.Native.ApiRouter', $true)
$defaultEndpointsMethod = $routerType.GetMethod('SubmitterStatsEndpoints', $nonPublicStatic)
$shouldReportMethod = $submitterType.GetMethod('ShouldReportForEndpoint', $nonPublicStatic)
$normalizeListMethod = $submitterType.GetMethod('NormalizeEndpointList', $nonPublicStatic)
$emptyConfig = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$defaultEndpoints = [string[]]$defaultEndpointsMethod.Invoke($null, [object[]]@($emptyConfig.PSObject.BaseObject))
foreach ($target in @($onlineEndpoint, $localEndpoint, 'https://horizon.example.test/submissions')) {
    if (-not [bool]$shouldReportMethod.Invoke($null, @($target, $defaultEndpoints))) {
        throw "Default config must enable submitter stats for endpoint: $target"
    }
}
$wildcardArg = [object[]]::new(1)
$wildcardArg[0] = [object[]]@('*')
$wildcardNormalized = [string[]]$normalizeListMethod.Invoke($null, $wildcardArg)
if ($wildcardNormalized.Count -ne 1 -or $wildcardNormalized[0] -cne '*') {
    throw 'NormalizeEndpointList must preserve wildcard "*"'
}
$legacyEmptyConfig = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$legacyEmptyConfig['submitter_stats_endpoints'] = [object[]]@()
$legacyEndpoints = [string[]]$defaultEndpointsMethod.Invoke($null, [object[]]@($legacyEmptyConfig.PSObject.BaseObject))
if (-not [bool]$shouldReportMethod.Invoke($null, @($onlineEndpoint, $legacyEndpoints))) {
    throw 'Legacy empty submitter_stats_endpoints in config.json must fall back to enabled'
}
try {
    $env:IRIS_SUBMITTER_STATS_ENDPOINTS = 'off'
    if ([bool]$shouldReportMethod.Invoke($null, @($onlineEndpoint, $legacyEndpoints))) {
        throw 'IRIS_SUBMITTER_STATS_ENDPOINTS=off must still disable reporting'
    }
} finally {
    $env:IRIS_SUBMITTER_STATS_ENDPOINTS = ''
}

Write-Output 'Submission submitter checks passed'

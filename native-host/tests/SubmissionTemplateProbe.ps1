param([string]$HostPath = (Join-Path $PSScriptRoot '..\bin\Iris.Native.exe'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path $HostPath).Path)
$static = [Reflection.BindingFlags]'NonPublic,Static'
$target = $assembly.GetType('Iris.Native.SubmissionTemplate', $true)
$pc = $assembly.GetType('Iris.Native.PcLogService', $true)
$add = $target.GetMethod('AddSelection',$static)
foreach ($name in @('Studio A', 'STUDIO A', 'Studio  A', 'Studio-A', ([string][char]0x706f + ' Studio'), '')) {
    $form = [Net.Http.MultipartFormDataContent]::new()
    try {
        $add.Invoke($null,@($form,$name,''))
        if (!$name) {
            if (@($form).Count) { throw 'Empty template name must be omitted' }
            continue
        }
        $part = @($form)[0]
        if (@($form).Count -ne 1 -or $part.Headers.ContentDisposition.Name.Trim('"') -cne 'templateName' -or
            $part.ReadAsStringAsync().Result -cne $name) { throw 'Template name changed' }
    } finally { $form.Dispose() }
}
$form = [Net.Http.MultipartFormDataContent]::new()
try {
    $add.Invoke($null,@($form,'New Name','previous-id'))
    if (@($form).Count -ne 1 -or @($form)[0].Headers.ContentDisposition.Name.Trim('"') -cne 'previousSubmissionId') {
        throw 'Linked review must reuse the original snapshot'
    }
} finally { $form.Dispose() }
$images = [Collections.Generic.List[Collections.Generic.Dictionary[string,object]]]::new()
$form = $pc.GetMethod('CreateAnalysisForm',$static).Invoke($null,@($PSCommandPath,'probe','Product','dummy','context',$images,'Local Name'))
try {
    $fields = @{}
    foreach ($part in $form) {
        $key = $part.Headers.ContentDisposition.Name.Trim('"')
        if (!$part.Headers.ContentDisposition.FileName) { $fields[$key] = $part.ReadAsStringAsync().Result }
    }
    if ($fields.templateName -cne 'Local Name' -or $fields.projectName -cne 'Product' -or
        $fields.prompt -cne 'context' -or $fields.ContainsKey('templateId')) { throw 'Wrong PC form' }
} finally { $form.Dispose() }
Write-Output 'Submission template checks passed'

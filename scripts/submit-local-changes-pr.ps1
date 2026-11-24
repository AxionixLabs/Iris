param(
    [Parameter(Mandatory = $true)][string]$Plan,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$settings = Get-Content -LiteralPath $Plan -Raw | ConvertFrom-Json
$runtimeDirectory = Split-Path -Parent ([IO.Path]::GetFullPath($Plan))
$resultPath = Join-Path $runtimeDirectory 'result.json'
$worktree = [IO.Path]::GetFullPath($settings.worktree)
$env:GIT_TERMINAL_PROMPT = '0'

function Invoke-Git {
    param([string[]]$Arguments)
    $output = @(& git -c "safe.directory=$worktree" -C $worktree @Arguments 2>&1)
    if ($LASTEXITCODE -ne 0) { throw "Git operation failed: $($Arguments[0]) ($LASTEXITCODE)" }
    return $output
}

function Read-Token {
    $token = [Environment]::GetEnvironmentVariable('GITLAB_TOKEN')
    if ($token) { return $token }
    foreach ($line in [IO.File]::ReadAllLines((Join-Path $settings.source_root '.env'))) {
        if ($line -match '^\s*GITLAB_TOKEN\s*=(.*)$') {
            return $matches[1].Trim().Trim('"').Trim("'")
        }
    }
    throw 'GITLAB_TOKEN is unavailable'
}

function Save-Result {
    param([object]$Value)
    $temporary = "$resultPath.tmp"
    $Value | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $temporary -Encoding utf8
    Move-Item -LiteralPath $temporary -Destination $resultPath -Force
}

Start-Transcript -Path (Join-Path $runtimeDirectory 'publish.log') -Append | Out-Null
try {
    $currentCommit = (Invoke-Git -Arguments @('rev-parse', 'HEAD') | Select-Object -First 1).Trim()
    $branch = (Invoke-Git -Arguments @('branch', '--show-current') | Select-Object -First 1).Trim()
    if ($currentCommit -ne $settings.commit -or $branch -ne $settings.branch) {
        throw 'Prepared snapshot HEAD or branch changed; publication stopped'
    }
    if ((Invoke-Git -Arguments @('status', '--porcelain')).Count) { throw 'Prepared snapshot has uncommitted changes' }
    if ($settings.validation.status -ne 'passed' -or $settings.validation.commit -ne $currentCommit) {
        throw 'Prepared snapshot has not passed validation'
    }
    $remote = (Invoke-Git -Arguments @('remote', 'get-url', 'origin') | Select-Object -First 1).Trim()
    if ($remote -ne $settings.remote) { throw 'Prepared remote changed' }

    if ($DryRun) {
        Write-Host "Verified snapshot: $currentCommit -> $($settings.branch) -> $($settings.target_branch)"
        Write-Host "Scheduled for: $($settings.scheduled_at)"
        Write-Host 'Dry run: no push, MR creation, or optimization started.'
        return
    }
    if ([DateTimeOffset]::Now -lt [DateTimeOffset]::Parse($settings.scheduled_at)) {
        throw 'Publication time has not arrived'
    }

    $token = Read-Token
    $headers = @{ 'PRIVATE-TOKEN' = $token }
    $project = [Uri]::EscapeDataString($settings.project)
    $api = "$($settings.gitlab_url)/api/v4/projects/$project/merge_requests"
    $previousCount = $env:GIT_CONFIG_COUNT
    $previousKey = $env:GIT_CONFIG_KEY_0
    $previousValue = $env:GIT_CONFIG_VALUE_0
    try {
        # Credentials stay in the child environment, never in a URL or log.
        $env:GIT_CONFIG_COUNT = '1'
        $env:GIT_CONFIG_KEY_0 = "http.$($settings.gitlab_url)/.extraHeader"
        $env:GIT_CONFIG_VALUE_0 = 'Authorization: Basic ' + [Convert]::ToBase64String(
            [Text.Encoding]::UTF8.GetBytes("oauth2:$token"))
        Invoke-Git -Arguments @('push', '--set-upstream', 'origin', "$($settings.branch):$($settings.branch)") | Out-Null
    }
    finally {
        $env:GIT_CONFIG_COUNT = $previousCount
        $env:GIT_CONFIG_KEY_0 = $previousKey
        $env:GIT_CONFIG_VALUE_0 = $previousValue
    }

    $source = [Uri]::EscapeDataString($settings.branch)
    $existing = @(Invoke-RestMethod -Uri "$($api)?state=opened&source_branch=$source" -Headers $headers -TimeoutSec 30)
    $mr = $existing | Where-Object { $_.target_branch -eq $settings.target_branch } | Select-Object -First 1
    if (-not $mr) {
        $body = @{
            source_branch = $settings.branch
            target_branch = $settings.target_branch
            title = $settings.title
            description = $settings.description
            remove_source_branch = $false
        } | ConvertTo-Json
        $mr = Invoke-RestMethod -Method Post -Uri $api -Headers $headers `
            -ContentType 'application/json; charset=utf-8' -Body $body -TimeoutSec 30
    }
    Save-Result @{
        status = 'published'; commit = $currentCommit; branch = $settings.branch
        merge_request_url = $mr.web_url; published_at = [DateTimeOffset]::Now.ToString('o')
        optimization_status = 'pending'
    }
    Write-Host "Created merge request: $($mr.web_url)"
}
catch {
    Save-Result @{ status = 'failed'; error = $_.Exception.Message; failed_at = [DateTimeOffset]::Now.ToString('o') }
    throw
}
finally { Stop-Transcript | Out-Null }

# Start the follow-up only after the original changes have an online MR.
& (Join-Path $PSScriptRoot 'run-hardcoded-optimization.ps1') -Plan $Plan

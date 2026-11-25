param([Parameter(Mandatory = $true)][string]$Plan)

$ErrorActionPreference = 'Stop'
$settings = Get-Content -LiteralPath $Plan -Raw | ConvertFrom-Json
$runtimeDirectory = Split-Path -Parent ([IO.Path]::GetFullPath($Plan))
$resultPath = Join-Path $runtimeDirectory 'result.json'
$result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
if ($result.status -ne 'published') { throw 'The initial merge request must be published first' }
$worktree = [IO.Path]::GetFullPath($settings.worktree)
$branch = [string]$settings.optimization_branch
Start-Transcript -Path (Join-Path $runtimeDirectory 'optimization-driver.log') -Append | Out-Null
try {
    $currentBranch = (& git -c "safe.directory=$worktree" -C $worktree branch --show-current).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Unable to read worktree branch' }
    if ($currentBranch -ne $branch) {
        if ($currentBranch -ne $settings.branch) { throw 'Unexpected worktree branch' }
        & git -c "safe.directory=$worktree" -C $worktree switch -c $branch
        if ($LASTEXITCODE -ne 0) { throw 'Unable to create optimization branch' }
    }
    $result.optimization_status = 'running'
    $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $resultPath -Encoding utf8

    $prompt = @'
用户已授权：先在上海时间 2026-11-25 00:00 把现有修改以一句话 GitLab MR 提交线上；随后严格按照 docs/hardcoded-parameters-audit.md 第 9 节逐项优化。本次调用发生于初始 MR 创建成功之后。

只在当前隔离工作树工作，先读 AGENTS.md 和 docs/hardcoded-parameters-audit.md。原始工作目录仍有人使用，禁止在那里修改代码、切分支、提交、回滚、启动或停止用户宿主。没有授权合并 MR 或发布安装包。请使用当前模型与凭据，禁止启动子代理或并行代理。

顺序执行六项：1) 配置默认值和 schema；2) 分析/DeviceMesh 地址与开发端口；3) 内部 RuntimeOptions 策略参数；4) 项目模板/联系人/快捷入口；5) 主题变量和四类文字；6) Mock/探针/文档。每项先核实当前代码，修正文档中的过时或错误假设，再做最小完整改动。themeAccents 的唯一来源继续遵循 AGENTS.md，禁止另建独立主题状态。所有已有未提交工作必须保留。

每项改完立即自测：先跑相关回归，前端变更必须 npm.cmd run typecheck、npm.cmd run build 和 git diff --check；原生变更必须 native-host/build.ps1 及相关 smoke。测试接口请用本地 fixture，不向真实禅道创建缺陷，不上传包、不发消息。界面修改必须完成 AGENTS.md 要求的亮暗主题、两种强调色、选中/悬停/焦点/禁用、主窗口/剪贴板/截图/弹窗、窄窗口/长内容/滚动和重新拉起验证；原生窗口与快捷键修改要在隔离宿主重启后冒烟。不能用静态检查或构建成功替代功能验证。

每次自测结束，无论成功失败，都在当前工作树 docs/hardcoded-parameters-audit.md 文末“逐项调整与自测记录”追加日期、项目/阶段、调整方向、改动文件、测试命令、测试接口/fixture、实际结果、失败原因、证据路径和下一步；涉及其他 docs 时也在对应文档末尾同步。失败先修复并复测，确实无法验证则如实写明阻塞并停止，不得跳到下一项或称已通过。证据和日志放 .runtime，禁止提交构建产物、token、运行日志或用户本地配置。

仅在一项全部必要检查通过且文档记录完成后，本地提交该项源文件和文档，再开始下一项。初始 MR 保留原始快照；后续优化在当前独立分支保留本地提交，未额外授权推送、合并或发布。完整完成六项后汇总 commits、测试和限制；不要只给计划或做完第一项就主动结束。如果受外部依赖阻塞，记录具体复现和恢复方式，不宣称完成。
'@
    $promptPath = Join-Path $runtimeDirectory 'optimization-prompt.txt'
    $prompt | Set-Content -LiteralPath $promptPath -Encoding utf8
    $cli = [string]$settings.codex_cli
    $finalMessage = Join-Path $runtimeDirectory 'optimization-final.md'
    Get-Content -LiteralPath $promptPath -Raw | & $cli -a never -s danger-full-access exec `
        -C $worktree --color never --json -o $finalMessage - `
        2> (Join-Path $runtimeDirectory 'optimization-stderr.log') |
        Out-File -LiteralPath (Join-Path $runtimeDirectory 'optimization-events.jsonl') -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw "Codex optimization exited with code $LASTEXITCODE" }
    # Exit 0 indicates a session ended, not that every optimization passed.
    $result.optimization_status = 'session_finished_review_report'
    $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $resultPath -Encoding utf8
}
catch {
    $result.optimization_status = 'failed'
    $result | Add-Member -NotePropertyName optimization_error -NotePropertyValue $_.Exception.Message -Force
    $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $resultPath -Encoding utf8
    throw
}
finally { Stop-Transcript | Out-Null }

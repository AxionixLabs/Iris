# 提单任务的客户端等待超时

服务端的 `SubmissionResponse.status` 保持原样。客户端把等待阶段、开始时间、截止时间、最近成功查询时间和同步异常保存在 `SubmissionTask.clientWait`，用于显示提示和停止自动查询。客户端等待超时不会取消服务端任务、删除采集数据或发起新的提单。

## 默认时间

| 阶段 | 提醒时间 | 等待预算 | 同步宽限 |
| --- | --- | --- | --- |
| queued | 1 分钟 | 3 分钟 | 30 秒 |
| analyzing / reanalyzing | 3 分钟 | 5 分钟 | 30 秒 |
| creating_bug | 30 秒 | 2 分钟 | 30 秒 |

排队从 `queuedAt` 或 `receivedAt` 计算；分析使用 `phaseStartedAt` 或 `startedAt`。新发起的重新分析和确认提单使用该次决策请求的本地开始时间，避免沿用原任务接收时间。旧接口缺少时间时，保存第一次观察该阶段的时间，后续查询和重启不重置预算。等待用户确认的任务不使用上述自动执行超时。

若服务端提供 `queueDeadlineAt`、`runDeadlineAt` 或 `creationDeadlineAt`，优先使用对应截止时间。收到 `serverNow` 时计算客户端与服务端的时间差，并保存用于后续阶段；尚未返回新阶段的旧分析响应不能用旧截止时间覆盖本次决策的等待预算。

## 查询和恢复

- 客户端对单次查询增加 10 秒保护，原生 HTTP 查询也保留既有超时。
- 各阶段开始后的前 15 秒每秒查询，之后至 105 秒每 2 秒查询，再改为每 5 秒查询。按照持久化截止时间结束自动查询，不再用 120 次计数代替任务超时。
- 重启恢复、超时后的手动刷新都先查询一次。仍然超时则停止；服务端已经完成或进入新阶段则更新显示，必要时继续查询。
- 网络异常、HTTP 5xx 或鉴权等状态查询异常显示“状态同步失败”，保留服务端最后状态。404/410 沿用既有任务失效处理。
- 服务端明确返回 `failed` 时展示 `failure.message`；`QUEUE_TIMEOUT`、`ANALYSIS_TIMEOUT` 等错误码可以显示对应超时名称。
- 操作记录、提单记录和日志记录提供刷新入口，查询期间禁用按钮。替换查询循环时通过代次标识丢弃旧响应，避免覆盖新决策。
- 任务截止时间和同步异常保存在已有本地任务缓存中；界面刷新不停止原生常驻采集。任务仍在执行或等待核实时，日志记录提供刷新入口，避免从该入口重复发起分析。

## 重试边界

服务端已支持部分失败场景的独立重试，但当前客户端尚未接入 POST /submissions/{submissionId}/retry；已接入的待确认结果 reanalyze 决策属于另一条链路，不能据此描述为所有失败任务都可重试。客户端仍保留原任务、附件路径、草稿与 failure.retryable 信息，不自动重传附件或重复提单，也没有独立取消入口。创建缺陷等待超时继续显示“提单结果待核实”，需要先确认结果。

缺少指派人的服务端重试需要补充 assignedTo，并由服务端创建新的重新分析尝试；该能力仍需单独接入客户端和验证缺参拦截、请求去重及状态恢复。本文档不将服务端能力记作客户端已完成。

## 验证

```powershell
cd frontend
node --test tests/operationActivity.test.mjs tests/submissionWait.test.mjs
npm.cmd run typecheck
npm.cmd run build
cd ..
node native-host/tests/SubmissionTimeoutProbe.mjs
git diff --check
```

界面测试使用独立的隐藏 Edge 实例、临时配置及模拟原生接口，覆盖旧任务只查询一次、同步异常、阶段计时、重载、刷新去重、晚到结果恢复、服务端错误详情，以及亮暗主题和不同窗口宽度。不会提交真实任务或操作真实设备。

## 2026-11-24 夜间提交基线复测

调整方向：保持已有提单超时行为，先验证夜间提交的隔离快照。前端类型检查与生产构建通过；`node --test frontend/tests/operationActivity.test.mjs frontend/tests/submissionWait.test.mjs` 共 20 条通过；`node native-host/tests/SubmissionTimeoutProbe.mjs` 返回 `result=passed`，覆盖 10 组行为检查和四组主题/宽度布局。所有命令退出码为 0。

接口使用本地 HTTP fixture 和模拟原生 RPC，没有创建真实禅道缺陷或触发真实设备采集。截图保存在当时隔离工作树的 artifacts/submission-timeout/；完整阶段记录见 [原始审计的自测记录](archive/hardcoded-parameters-audit-2026-11-24.md#11-逐项调整与自测记录)。其中夜间提交与后续安排属于历史计划，当前待办见 [最新审计](hardcoded-parameters-audit.md)。

# DeskFlow WebSocket / SSE 协议审计与建议

## 1. 当前结论

当前生产代码没有发现业务 WebSocket 或 SSE：

- 未发现 `ClientWebSocket`、`EventSource`、SignalR、`wss://` 或 `ws://` 业务连接。
- `native-host/tests/*Probe.mjs` 中的 WebSocket 连接来自 WebView2 Chrome DevTools Protocol。
- 测试先访问 `http://127.0.0.1:<debugPort>/json/list`，再连接返回的 `webSocketDebuggerUrl`。
- 该通道只用于 UI 自动化、截图和调试，不能作为移动端实时通信协议。

因此当前协议状态为：**未实现业务实时通道**。

## 2. 当前可观察的调试通道

| 通道 | 用途 | 状态 | 移动端可复用 |
|---|---|---|---|
| `GET http://127.0.0.1:<debugPort>/json/list` | WebView2/CDP 目标发现 | 测试/调试 | 否 |
| `webSocketDebuggerUrl` | Chrome DevTools Protocol | 测试/调试 | 否 |

证据：`native-host/tests/DeviceMeshLifecycleProbe.mjs`、`DeviceScreenAlignmentProbe.mjs`、`SeparateScreenModeProbe.mjs`、`DebugUnlockUiProbe.mjs`、`UpdateUiProbe.mjs`、`MonitorFrameSnapshotProbe.mjs`、`ChromeSurfaceProbe.mjs`、`MonitorFrameEditorProbe.mjs`、`SubmissionFeedbackProbe.mjs`。

## 3. 目标架构建议

建议新增：

```text
WSS /api/v1/events
```

由 Backend 统一向客户端推送跨端事件。Agent 与 Backend 之间可以使用独立的双向连接，但不应把 Agent 的内部控制协议暴露给移动端。

### 3.1 连接和认证

建议：

- 使用 TLS，生产环境只允许 `wss://`。
- 客户端先通过 REST 登录，获得短期 access token 和 refresh token。
- WebSocket 握手使用 `Authorization: Bearer <access-token>` 或受控的短期 query token；优先 Header。
- 连接建立后发送 `subscribe`，按项目、设备或任务过滤事件。
- 每 30 秒发送 ping/pong 或使用 WebSocket 原生心跳。
- 服务端为每条事件提供 `eventId`，客户端断线重连时带 `lastEventId`，必要时通过 REST 补偿。

### 3.2 建议消息结构

以下是建议协议，不是当前已实现接口：

```json
{
  "eventId": "evt_01J...",
  "type": "submission.updated",
  "occurredAt": "2026-11-13T12:00:00Z",
  "projectId": "project_001",
  "agentId": "agent_001",
  "deviceId": "device_001",
  "taskId": "task_001",
  "payload": {}
}
```

建议客户端到服务端的订阅消息：

```json
{
  "type": "subscribe",
  "projects": ["project_001"],
  "devices": ["device_001"],
  "tasks": ["task_001"]
}
```

### 3.3 建议事件类型

| 事件 | 触发条件 | 当前状态 |
|---|---|---|
| `agent.online` | Agent 建立连接并注册 | 未实现 |
| `agent.offline` | 心跳超时或主动断开 | 未实现 |
| `device.updated` | 设备上线、离线、能力变化 | 未实现 |
| `monitor.started` | 监控会话开始 | 未实现 |
| `monitor.stopped` | 监控会话结束 | 未实现 |
| `task.updated` | 测试任务状态变化 | 未实现 |
| `submission.updated` | 分析状态变化 | 未实现 |
| `file.upload.progress` | 大文件上传进度变化 | 未实现 |
| `report.ready` | 报告生成完成 | 未实现 |
| `bug.created` | 禅道 Bug 创建完成 | 未实现 |

### 3.4 SSE 备选

如果只需要服务端到客户端推送，可以先实现：

```text
GET /api/v1/events/stream
```

SSE 对 iOS、Android 和 Web 客户端都容易接入，但 Agent 双向控制仍建议使用独立的 HTTPS 命令 API 或 Agent WebSocket。无论选择 WebSocket 还是 SSE，都需要定义事件 ID、重连、权限过滤和补偿读取。

## 4. 画面流建议

任务事件通道不应直接承载 scrcpy 原始视频。建议分阶段：

1. 第一阶段：Agent 生成短时 JPEG/PNG 帧或受保护的 HTTP 流，用于低频预览。
2. 第二阶段：使用 WebSocket 二进制帧或 H.264 低延迟流，验证移动网络下的可用性。
3. 第三阶段：使用 WebRTC，提供 NAT 穿透、音视频同步和自适应码率。

画面流必须独立于任务事件，避免大数据堵塞控制事件。

## 5. 必须确认的协议问题

- 事件是否需要按租户、项目和设备做服务端过滤。
- 断线期间事件是否持久化，保留多久。
- Agent 是否与客户端共用事件通道。
- 控制命令是否需要二次确认、设备锁和审计日志。
- 是否允许多个客户端同时订阅和控制同一设备。

# DeskFlow Device Agent 架构方案

## 1. 目标

把当前 Windows 宿主中与 Android 设备和本地进程相关的能力抽离为跨平台 Device Agent，使 iOS、iPadOS、Android 和 PC 都通过统一 Backend 访问设备能力。

当前代码已经包含 Agent 所需的大部分底层能力，但这些能力嵌在 WinForms 宿主中，尚未形成独立进程和远程协议。

## 2. Agent 运行平台

| 平台 | 目标 | 当前证据 |
|---|---|---|
| Windows | 首要支持，承接现有实现 | `native-host/src/Platform/Windows/*`、设备服务 |
| macOS | 后续支持本地 Android 设备 | 当前没有 macOS Agent 实现 |
| Linux | 可选，适合 CI 和实验室 | 当前没有 Linux Agent 实现 |

Agent 运行在连接 Android 设备的 PC 上。移动客户端只负责发起任务、查看状态、浏览结果和执行有权限的控制操作。

## 3. 职责边界

### Agent 负责

- ADB 设备发现、连接和状态读取
- Android 包、进程和 logcat 采集
- scrcpy 启停、输入控制和画面采集
- FFmpeg/系统编码器调用和录屏
- 本地临时目录、缓存、附件打包
- 设备电源和输入命令
- 将采集文件上传到 Backend
- 向 Backend 报告心跳、设备能力和任务状态

### Backend 负责

- Agent 注册、认证、在线状态和项目归属
- 设备资源和并发锁
- 任务队列、权限和审计
- 文件对象、上传会话和下载授权
- AI 分析、报告和禅道代理
- WebSocket/SSE 事件

### 客户端负责

- SwiftUI、Compose 或 React 界面
- 用户认证、任务创建和结果查看
- 图片/视频预览
- 控制命令的用户确认
- 移动端本地安全存储

## 4. 当前代码映射

| 当前实现 | 目标 Agent 模块 | 当前状态 |
|---|---|---|
| `AndroidDeviceService.GetDevices` | `DeviceDiscovery` | 已实现 Windows 本地能力 |
| `StartMonitor/StopMonitor` | `MonitorSession` | 已实现宿主内，需服务化 |
| `GetLogRecords/DeleteLogRecords` | `LogCollector` | 已实现宿主内，需服务化 |
| `StartExternalScrcpy/StopExternalScrcpy` | `ScreenMirror` | 已实现宿主内，需抽象流协议 |
| `ToggleMirrorPower` | `DeviceControl` | 已实现宿主内，需权限和审计 |
| `StartAndroidRecording/StopAndroidRecording` | `Recording` | 已实现宿主内，需任务化 |
| `PhoneMonitorService` 附件准备 | `ArtifactManager` | 已实现部分流程，需对象存储接入 |
| `ClearDeviceToolCache` | `CacheManager` | 已实现本地能力 |
| `get_environment_status/install_environment_tool` | `ToolchainManager` | 已实现 Windows 方向 |

## 5. Agent 与 Backend 连接

建议 Agent 主动回连 Backend，避免 Backend 直接访问用户 PC：

```text
Agent --TLS/WebSocket--> Backend
Backend --REST/WebSocket--> Client
Client --REST command--> Backend --command--> Agent
```

注册流程：

1. 用户在 Backend 创建 Agent 注册会话。
2. Agent 使用一次性注册码或设备授权码完成注册。
3. Backend 返回 Agent 长期身份和可轮换凭据。
4. Agent 上报平台、版本、工具版本和能力集合。
5. Agent 周期性发送心跳；Backend 超时标记离线。
6. Agent 只接收被授权项目的任务。

建议 Agent 能力模型：

```json
{
  "agentId": "agent_001",
  "platform": "windows",
  "agentVersion": "0.1.0",
  "capabilities": [
    "android.adb",
    "android.logcat",
    "android.scrcpy",
    "android.recording",
    "android.input"
  ],
  "devices": [
    {
      "deviceId": "serial-001",
      "model": "待设备上报",
      "state": "online",
      "capabilities": ["screen", "input", "logcat"]
    }
  ]
}
```

## 6. 命令模型

Backend 不应允许任意 shell。建议命令白名单：

- `device.refresh`
- `device.start_monitor`
- `device.stop_monitor`
- `device.start_recording`
- `device.stop_recording`
- `device.start_screen`
- `device.stop_screen`
- `device.tap`
- `device.swipe`
- `device.key`
- `device.power`
- `device.collect_logs`
- `device.upload_artifact`

每条命令需要：`commandId`、`deviceId`、`taskId`、参数、超时、幂等键和操作者。Agent 返回 accepted/running/succeeded/failed 状态并附带错误码。

## 7. 画面和录屏

- 低频预览：Agent 定期生成缩略图上传，适合任务列表。
- 交互投屏：由 Agent 生成低延迟流，Backend 只负责授权和信令，优先 WebRTC。
- 录屏：Agent 本地编码，分片上传 Backend；移动端只查看进度和结果。
- 原始 scrcpy 控制协议留在 Agent 内部，不暴露给 iOS。

## 8. 安全要求

- Agent 与 Backend 全程 TLS。
- Agent 凭据可撤销、可轮换，不能写入前端配置。
- 所有设备命令执行项目权限校验。
- 输入控制、清缓存、删除日志和创建 Bug 写入审计日志。
- 文件下载使用短期签名 URL 或带权限的 Backend 下载接口。
- 限制单 Agent 并行任务数，避免同一设备被多个任务同时控制。
- Agent 进程使用最小权限运行，禁止把任意命令参数原样交给 shell。

## 9. 分阶段落地

### 阶段一：抽象，不改现有行为

从当前 `AndroidDeviceService` 和 `PhoneMonitorService` 抽取接口边界，保留现有 Windows 宿主作为第一种 Agent 实现。增加内部 DTO、错误码和能力模型。

### 阶段二：Backend 接管任务

增加 Agent 注册、心跳、设备列表、任务命令和文件上传 API。现有桌面 UI 改为调用 Backend，Agent 仍复用已有本地实现。

### 阶段三：移动端接入

iOS/Android 只调用 Backend，查看设备、创建任务、观察分析和下载结果。先不上实时投屏，减少首期风险。

### 阶段四：实时画面和跨平台 Agent

补充 WebRTC 或受保护的低延迟流，并实现 macOS Agent，再评估 Linux Agent。

## 10. 当前未实现项

- 独立 Agent 进程和安装器
- Agent 注册/心跳/撤销协议
- Backend 任务队列和设备锁
- Agent 与 Backend 的双向事件通道
- macOS/Linux 工具链适配
- 统一文件对象和断点续传
- WebRTC 画面流

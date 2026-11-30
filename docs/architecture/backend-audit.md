# DeskFlow 后台 API 与系统架构审计

- 审计日期：2026-11-13
- 审计范围：当前仓库全部源码、前端调用、C# 宿主、测试探针和配置文件
- 审计方式：静态扫描与源码交叉检查
- 约束：只新增审计文档，不修改现有业务代码

## 1. 审计结论

当前 DeskFlow 不是“Android 客户端 + 独立后台”的项目，而是一个 Windows 桌面应用：

```text
React + TypeScript UI
        │ WebView2 RPC
        ▼
C# WinForms 宿主（ApiRouter）
        ├── Windows 系统能力
        ├── ADB / logcat
        ├── scrcpy
        ├── FFmpeg/录屏
        ├── 本地文件和缓存
        └── 外部 HTTP：提交分析、禅道、PC 更新
```

当前没有发现：

- Android Gradle 工程、Java/Kotlin 源码、Android XML 或 Jetpack Compose
- 仓库内独立 Backend 服务
- 业务 WebSocket、SSE、SignalR 或 EventSource 服务
- 服务端 OpenAPI、数据库迁移或服务端路由定义

因此，本次审计能够确认的是“当前客户端实际观察到的接口契约”，不能证明远端服务端完整实现了哪些接口。服务端返回字段、权限模型、限流、幂等语义和数据库结构均有待服务端代码或运行环境进一步验证。

推荐后续目标架构：

```text
iOS / iPadOS SwiftUI     Android Compose     PC 客户端
          \                 |                 /
           \                |                /
                 DeskFlow Backend
              REST + WebSocket/SSE
                         │
              Windows/macOS/Linux Agent
                         │
       ADB / scrcpy / FFmpeg / logcat
                         │
                    Android 设备
```

移动端不应直接承担 ADB、scrcpy、FFmpeg 和 Windows 本地能力。PC 负责本地设备控制，统一 Backend 负责用户、任务、文件、分析、权限和跨端事件。

## 2. 证据文件

| 范畴 | 证据 |
|---|---|
| 本地 RPC 路由 | `native-host/src/Host/ApiRouter.cs:72-183` |
| 前端 RPC 类型 | `frontend/src/platform/nativeApi.ts:1-58` |
| 业务模型 | `frontend/src/domain/types.ts:1-64` |
| 提交状态机和草稿 | `frontend/src/domain/submissions.ts:1-109` |
| Android 设备工具 | `native-host/src/Devices/AndroidDeviceService.cs` |
| 设备监控和远端提交 | `native-host/src/Devices/PhoneMonitorService.cs:27-42, 2080-2315` |
| 禅道 HTTP 调用 | `native-host/src/Services/ZentaoConfigService.cs:90-260` |
| PC 更新 HTTP 调用 | `native-host/src/Services/UpdateService.cs:42-128, 301-311` |
| WebView2 虚拟域名 | `native-host/src/Host/MainForm.cs:347-360` |
| CDP 调试 WebSocket | `native-host/tests/*Probe.mjs` |

## 3. 分层架构审计

### 3.1 React 前端

前端通过 `window.deskflowNative.api` 调用宿主能力。`NativeApi` 被定义为 `Record<string, (...args:any[]) => Promise<any>>`，没有正式的接口版本、JSON Schema 或生成式类型契约。这使跨平台重写时无法直接把当前 RPC 当作稳定 Backend API。

前端域模型已经包含设备、监控任务、提交状态、分析结果和附件等信息，可作为后续 REST/客户端模型的输入，但这些类型不是服务端协议证明。

### 3.2 C# Windows 宿主

`ApiRouter.Invoke` 将 81 个 RPC 名称分发到 WinForms、设备服务、禅道服务、更新服务、剪贴板服务和截图服务。它同时承担桌面 UI 控制和业务编排，因此存在明显的职责耦合：

- `open_webview_dialog`、`minimize_window`、`toggle_fullscreen` 属于桌面 UI
- `get_android_devices`、`start_android_monitor` 属于设备控制
- `submit_android_monitor_ai_analysis` 属于远端业务提交
- `check_for_update`、`apply_update` 属于 Windows 软件分发

这些能力不适合整体暴露给 iOS。

### 3.3 外部 HTTP

当前观察到三组外部 HTTP：

1. 提交分析服务：`/submissions`
2. 禅道：`/api.php/v2/users/login`、`/api.php/v1/tokens`、`/api.php/v2/users`
3. PC 更新服务：`/deskflow/Version` 和其返回的 `downloadUrl`

提交分析服务的地址由代码固定为本机 `http://127.0.0.1:8011/submissions` 或局域网 `http://192.168.2.82:8000/submissions`，这说明它不是面向移动端的稳定公网 API 配置。

### 3.4 数据库与持久化

当前仓库未发现服务端数据库连接、迁移脚本、ORM 模型或 DDL。宿主侧主要是本地配置、DPAPI 加密会话、设备输出目录、缓存和提交草稿/历史，不能推断出统一 Backend 的数据库结构。后续 Backend 至少需要持久化用户/项目/权限、Agent/设备、任务/事件索引、提交状态、报告元数据和文件对象元数据；大文件应放对象存储，数据库只保存元数据和权限关系。

### 3.5 本地设备能力

Android 设备控制通过宿主内的设备服务完成，依赖 ADB、scrcpy、logcat、FFmpeg 和 Windows 进程/文件能力。该层是 Device Agent 的直接候选，不应迁移到 iOS 进程内。

## 4. 业务模块审计

| 业务模块 | 当前实现 | 主要源码 | iOS 结论 |
|---|---|---|---|
| 用户登录与权限 | 部分实现：禅道登录、Token 校验；无 DeskFlow 统一身份服务 | `ZentaoConfigService.cs:90-260` | 禅道接口可由 Backend 代理；统一账号、租户、RBAC 需新增 |
| 设备管理 | 已实现本机 Android 设备发现和工具状态 | `ApiRouter.cs:114-121`、`AndroidDeviceService.cs` | iOS 不能直接调用本机 ADB；必须通过 Agent |
| 设备远程控制 | 已实现投屏、scrcpy、亮屏/熄屏、录屏 | `ApiRouter.cs:123-139` | 控制命令可由 iOS 调 Backend，再由 Agent 执行 |
| 自动化测试任务 | 当前代码有监控/日志会话，但没有独立任务资源 API | `PhoneMonitorService.cs`、`ApiRouter.cs:137-153` | 需要新增任务、队列、取消、重试和事件 API |
| AI 测试分析 | 已实现客户端提交、查询、确认流程 | `PhoneMonitorService.cs:2080-2315` | 可复用业务语义；应统一为 Backend API |
| 测试报告 | 有提交分析和结果模型，没有独立报告查询/导出 API | `frontend/src/domain/types.ts:30-56` | 需要新增报告资源、权限和导出能力 |
| Bug 管理 | 通过提交确认间接创建 Bug，目标系统是禅道 | `PhoneMonitorService.cs:2187-2262` | iOS 可调用统一 Backend；不建议客户端直连禅道 |
| 文件上传下载 | 提交时 multipart 上传，设备输出和截图为本地文件 | `PhoneMonitorService.cs:2093-2137`、`ApiRouter.cs:158-171` | iOS 需新增对象存储/分片上传/下载授权 |
| 系统配置 | 本地配置、禅道配置、Windows 更新和窗口设置 | `ApiRouter.cs:77-111,173-183` | 业务配置迁移到 Backend；窗口和自更新保留端侧 |
| 实时通信 | 生产代码未发现业务 WebSocket/SSE | `native-host/tests/*Probe.mjs` 仅为 CDP | 需要新建事件通道；当前没有可复用协议 |

## 5. 认证与权限

### 5.1 已观察认证

- 提交分析：multipart 字段 `token`；确认 `create_bug` 时也传 `token`。未发现 `Authorization` Header。token 的语义是分析服务认证还是禅道 Token 透传，待验证。
- 禅道用户接口：Header `Token: <token>`。
- 本地禅道凭据：Windows DPAPI 加密存储，见 `ZentaoConfigService.cs:313-322`。
- 更新接口：未发现认证 Header。
- 本地 RPC：由 WebView2 宿主边界提供调用能力，没有用户级鉴权。

### 5.2 需要补齐的统一权限

建议 Backend 至少定义：

- 用户、组织、项目、角色
- Agent 所属项目和允许控制的设备
- 任务查看、执行、取消、重试权限
- 文件读取和下载时效权限
- 报告查看、导出、Bug 创建权限
- 禅道 Token 的服务端安全存储与审计

## 6. 接口依赖关系

```mermaid
flowchart TD
  UI[React UI] --> RPC[WebView2 Native RPC]
  RPC --> Config[本地配置]
  RPC --> Device[AndroidDeviceService]
  RPC --> Win[Windows/WinForms]
  RPC --> ZT[ZentaoConfigService]
  RPC --> Update[UpdateService]
  Device --> ADB[ADB/logcat]
  Device --> SC[ scrcpy ]
  Device --> FF[FFmpeg/录屏]
  Device --> Monitor[监控/日志会话]
  Monitor --> Submit[POST /submissions]
  Submit --> Poll[GET /submissions/{id}]
  Poll --> Confirm[POST /submissions/{id}/confirm]
  Confirm --> Bug[禅道 Bug 或通知]
  ZT --> Login[禅道 login/token]
  Login --> User[禅道 users]
```

关键依赖：

1. 设备发现成功后，才能开始监控、日志和录屏。
2. 监控或日志会话产出本地附件后，才能提交分析。
3. 提交返回 `submissionId` 后，客户端轮询状态。
4. 分析状态进入 `awaiting_confirmation` 后，才能执行 `create_bug` 或 `reanalyze`。
5. 创建 Bug 需要可用的禅道 Token；该 Token 当前由宿主注入提交请求。

## 7. iOS 适配矩阵

| 能力 | iOS 直接调用 | 平台依赖 | Agent | 备注 |
|---|---|---|---|---|
| 提交分析 HTTP | 可以，前提是服务端可达且认证契约稳定 | 无硬性桌面依赖 | 否 | 当前地址和 Token 语义待改造 |
| 查询提交状态 | 可以 | 无 | 否 | 适合 REST + WebSocket 事件 |
| 确认创建 Bug | 可以通过 Backend | 禅道由服务端代理更安全 | 否 | 不建议 iOS 持有禅道长期 Token |
| 禅道登录 | 技术上可以 | 外部禅道部署 | 建议 Backend | Keychain 可存短期会话，但优先服务端代理 |
| Android 设备发现 | 不可直接 | ADB/USB/宿主环境 | 是 | PC/macOS Agent 执行 |
| scrcpy 投屏 | 不可直接复用 | 原生桌面进程和视频管线 | 是 | 移动端消费转码流或 WebRTC |
| Android logcat | 不可直接复用 | ADB | 是 | Agent 上传日志摘要或文件 |
| Android 录屏 | 不可直接复用当前实现 | scrcpy/FFmpeg | 是 | 后续可增加 Android 端采集，但不等同于当前流程 |
| Windows 剪贴板/截图 | 不可 | Windows | 否 | iOS 使用系统 Photos/Pasteboard 能力重写 |
| Windows 更新 | 不应复用 | Windows 安装器 | 否 | iOS 使用 App Store/TestFlight |
| 本地 WebView2 RPC | 不可 | Windows WebView2 | 否 | SwiftUI 使用 URLSession/Swift Concurrency |

## 8. 缺失的后台能力

按优先级排序：

1. 统一身份、项目和 RBAC。
2. Agent 注册、心跳、在线状态和能力声明。
3. 设备资源、设备锁和并发控制。
4. 任务资源：创建、排队、执行、取消、重试、超时。
5. 文件对象和分片上传下载。
6. 分析任务异步状态和事件推送。
7. 报告资源、历史查询、导出和审计记录。
8. 禅道连接配置的服务端加密存储和操作代理。
9. 统一错误码、幂等键、请求追踪 ID 和版本策略。
10. WebSocket/SSE 事件协议。
11. 跨平台设备画面流协议，推荐从临时 HTTP/WebSocket 过渡到 WebRTC。

## 9. 未使用、重复和废弃接口结论

对 `ApiRouter.cs` 的 81 个 RPC 名称与 `frontend/src` 字符串调用进行了静态比较，以下接口没有在普通前端源码中发现直接调用：

- `set_window_opacity`
- `get_submission_image_data`
- `search_items`
- `launch_item`
- `get_android_screen_mirror_state`
- `get_external_scrcpy_state`
- `start_android_log`
- `stop_android_log`
- `quit_app`

这只能标记为“疑似未使用、宿主生命周期调用、测试调用或 mock 使用”，不能直接判定废弃。例如 `search_items` 在宿主自测脚本中有调用，`get_external_scrcpy_state` 在 `browserMock.ts` 中存在。建议增加运行时埋点后再删除。

没有证据证明远端 HTTP 路由存在重复或废弃版本，因为服务端代码不在仓库。本文中的“未发现”仅表示当前客户端没有观察到。

## 10. 统一 Backend + Device Agent 方案

### Backend

负责身份、权限、项目、Agent、设备、任务、文件、分析、报告、禅道集成和事件。所有客户端统一调用 Backend，不直接访问局域网固定 IP 或禅道内部地址。

### Device Agent

运行在 Windows、macOS，Linux 可选。负责 ADB、scrcpy、FFmpeg、logcat、设备控制、画面采集、录屏、临时文件和网络回连。Agent 只暴露受权限保护的业务命令，不把任意 shell 执行能力暴露给客户端。

### 客户端

- iOS/iPadOS：SwiftUI + URLSession + Keychain + 后台上传
- Android：Jetpack Compose + Kotlin 协程
- PC：继续保留现有 Windows 能力，逐步把宿主逻辑下沉为 Agent/Backend 客户端

## 11. 风险与解决方案

| 风险 | 影响 | 解决方案 |
|---|---|---|
| 服务端不在仓库 | 无法确认完整 API 和数据库 | 先获取服务端仓库或 OpenAPI，本文契约全部标待验证 |
| 固定局域网地址 | iOS 无法跨网络访问 | Backend 配置化、TLS、环境分层 |
| Token 语义不清 | 可能泄露禅道凭据或权限错配 | 统一 OAuth/OIDC 或 Backend 会话，短期 Token 存 Keychain |
| 设备画面链路未抽象 | 移动端无法复用 scrcpy | Agent 输出标准流，先轮询/HTTP，后 WebRTC |
| 当前 RPC 无类型契约 | 跨端重写容易产生字段漂移 | 先冻结 OpenAPI、事件 schema 和错误码 |
| 长任务依赖轮询 | 延迟和负载增加 | 保留轮询兜底，新增 WebSocket/SSE 事件 |
| 大文件直接 multipart | 移动网络易失败 | 对象存储、分片、断点续传、校验和 |
| iOS 后台限制 | 采集和上传可能中断 | 采用后台 URLSession，采集任务由 Agent 执行 |

## 12. 待验证项

- 提交服务端的完整响应 JSON、错误码和鉴权语义。
- `token` 是否为禅道 Token，是否允许长期使用。
- 提交分析服务是否支持公网、TLS、幂等键和分片上传。
- `downloadUrl` 是否需要签名、是否受权限保护。
- 禅道 API v1/v2 的版本支持范围和字段差异。
- 服务端实际是否存在未被当前客户端调用的报告、任务、用户和文件接口。
- 设备控制是否允许多 Agent、多设备并行。
- 当前分析状态是否有事件推送能力。
- 服务端数据库、对象存储和备份策略。

# DeskFlow iOS 原生客户端接口可用性评估

- 评估日期：2026-11-17
- 评估范围：当前仓库已有审计文档和接口观察结果
- 本阶段限制：只更新 `docs/`，不修改业务源码，不创建 SwiftUI 工程
- 依据文档：
  - `docs/architecture/backend-audit.md`
  - `docs/api/api-inventory.md`
  - `docs/api/openapi.yaml`
  - `docs/api/websocket.md`
  - `docs/architecture/device-agent.md`
  - `docs/architecture/ios-development-plan.md`

## 1. 结论

当前 DeskFlow **不能直接支持一个完全独立开发的 iOS SwiftUI 客户端**。综合结论为：

> **C. 需要较大规模后台重构。**

这里的“较大规模”不是指要重写现有 Windows 设备能力，而是当前仓库缺少一个可以被 iOS 独立访问的 Backend 边界。现有 81 个 RPC 是 WebView2 到 C# WinForms 宿主的本地调用，不是 REST、GraphQL、WebSocket 或可跨平台部署的服务端 API。仓库也没有独立 Backend、服务端路由、数据库迁移、正式 OpenAPI 实现或业务 WebSocket/SSE 证据（`backend-audit.md` 第 25-32、71-84 行）。

现有 `/submissions`、禅道和 PC 更新 HTTP 调用只能证明桌面客户端曾经发起过这些请求，不能证明它们已经具备移动端所需的公网可达性、TLS、标准认证、项目权限、统一错误码、幂等、文件续传和跨端状态能力。尤其是分析端点当前使用固定的 `127.0.0.1:8011` 或 `192.168.2.82:8000`，并将禅道 Token 放在表单或请求体中，不能作为独立 iOS 客户端的直接生产接口（`api-inventory.md` 第 20-82 行，`openapi.yaml` 第 19-100 行）。

可以复用的是业务语义和部分已观察到的 DTO 形状，例如提交分析、分析状态、附件分类、分析结果和确认动作；需要新增的是统一 Backend、认证和权限、Agent 注册与任务、文件对象、事件通道，以及禅道代理。ADB、logcat、scrcpy、FFmpeg、Windows 文件系统和本地进程能力必须留在 PC/Agent 侧（`device-agent.md` 第 20-47 行）。

### 1.1 判断依据

| 判断项 | 当前证据 | 对独立 iOS 的影响 |
|---|---|---|
| 81 个 RPC 的传输协议 | WebView2 JS 调用 `window.deskflowNative.api`，由 C# `ApiRouter` 分发 | SwiftUI 不能直接调用；必须改成 HTTPS API、SSE 或 WebSocket |
| Backend 是否存在 | 未发现仓库内独立 Backend 服务、服务端路由、数据库迁移或服务端 OpenAPI 实现 | 没有统一的用户、项目、任务、权限和数据入口 |
| 设备能力位置 | ADB、logcat、scrcpy、FFmpeg、本地缓存和文件系统均在 Windows 宿主 | iOS 只能通过 Agent 间接使用 |
| 当前 HTTP 地址 | 提交服务使用本机或固定局域网地址 | iOS 无法把桌面本地地址当成稳定生产服务 |
| 认证和权限 | `/submissions` 的 `token` 语义待验证；GET 状态接口未观察到 Header/Query 认证；禅道使用外部账号/Token | 不能安全地让 iOS 直接持有或转发桌面凭据 |
| 实时协议 | 未发现业务 WebSocket、SSE、SignalR 或 EventSource；CDP WebSocket 仅用于调试 | 只能轮询；跨端任务事件和 Agent 状态需要新增协议 |
| 文件能力 | 当前依赖宿主本地目录和一次性 multipart 上传 | 需要对象存储、上传会话、下载授权和断点续传 |

## 2. 证据边界与判定规则

### 2.1 协议标记

| 标记 | 含义 |
|---|---|
| `R` | WebView2 到 Windows C# 宿主的本地 RPC。参数由 `StringArg`、`BoolArg`、`IntArg`、`DoubleArg`、`DictionaryArg` 等包装；现有文档没有正式 JSON Schema。 |
| `R→H` | 本地 RPC 由宿主继续调用外部 HTTP。 |
| `R→W` | 本地 RPC 直接操作 WinForms、Windows API、进程或本地文件。 |
| `H` | 已观察到的外部 HTTP。它不是独立 Backend 的证明。 |
| `目标 B` | 为 iOS 建议新增的统一 Backend API，当前没有实现证据。 |

### 2.2 iOS 判定标记

| 标记 | 含义 |
|---|---|
| `直接复用` | 只有在接口已经是稳定、可达、带标准认证的跨平台协议，并且不依赖桌面环境时才使用。当前 81 个 RPC 没有满足这一条件的项目。 |
| `条件复用` | 请求/返回的业务形状可以保留，但仍需要地址、认证、TLS、权限、错误码或幂等契约确认。 |
| `需适配` | 业务能力可保留，但必须改成 Backend API、Agent 命令或 iOS 原生能力。 |
| `不可直接调用` | 依赖 Windows 窗口、桌面更新、宿主进程、ADB、scrcpy、FFmpeg 或 iOS 不提供的系统能力。 |

### 2.3 参数和返回结构的限制

除 `api-inventory.md` 和 `openapi.yaml` 对外部 HTTP 的明确字段外，现有文档没有为 81 个本地 RPC 提供正式请求/返回 Schema。下表中的“参数/返回”只记录审计文档已经确认的语义；标记为“未定义”表示不能根据现有材料凭空补齐字段，不表示接口一定没有参数或返回值。

## 3. 81 个 RPC 逐项评估

### 3.1 配置、禅道、环境、更新和调试（18 个）

| # | RPC | 业务模块 | 实际调用协议 | 已知请求参数 / 返回结构 | 认证与权限 | 桌面运行依赖 | iOS 直接调用 | Device Agent | 新 Backend 接口 |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | `get_config` | 配置 | `R→W` | 无正式 Schema；返回配置对象的具体字段未定义 | 本地宿主信任边界；无独立用户权限证据 | 本地配置、宿主进程 | 不可直接调用 | 否 | `目标 B /user-settings`；窗口字段应移出 |
| 2 | `save_config` | 配置 | `R→W` | 配置对象；返回状态未定义 | 同上 | 本地配置、Windows 存储 | 需适配 | 否 | `目标 B /user-settings` |
| 3 | `get_zentao_config` | 禅道连接 | `R→W` | 返回禅道地址和本地配置；字段未定义 | 本地 DPAPI 保护；不是移动端会话 | Windows DPAPI、本地配置 | 需适配 | 否 | `目标 B /integrations/zentao` |
| 4 | `validate_zentao_config` | 禅道连接 | `R→H` | 输入配置；通过/失败结构未定义 | 外部禅道账号；权限语义待验证 | 宿主负责 HTTP 和本地配置 | 需 Backend 代理 | 否 | `目标 B /integrations/zentao/validate` |
| 5 | `save_zentao_config` | 禅道连接 | `R→W` | 禅道配置；保存结果未定义 | 本地 DPAPI；移动端应使用 Keychain，禅道凭据不应下沉到 App | Windows DPAPI | 需适配 | 否 | `目标 B /integrations/zentao` |
| 6 | `check_zentao_session` | 禅道会话 | `R→H` | 无正式 Schema；返回会话有效性未定义 | 禅道 Token/会话 | 宿主网络和本地会话 | 需 Backend 代理 | 否 | `目标 B /integrations/zentao/session` |
| 7 | `reconnect_zentao_session` | 禅道会话 | `R→H` | 账号/密码或已保存配置；返回 Token/状态形状参考禅道登录接口，但完整结构待验证 | JSON 账号密码或 Token；不应由 iOS 直连禅道 | 宿主 HTTP、DPAPI | 需 Backend 代理 | 否 | `目标 B /integrations/zentao/reconnect` |
| 8 | `set_window_opacity` | 桌面窗口 | `R→W` | 透明度值类型可从 RPC 名称推断，但范围和返回未定义 | 本地宿主权限 | WinForms 窗口 | 不可直接调用 | 否 | 无；iOS 使用系统布局 |
| 9 | `get_environment_status` | 工具链环境 | `R→W` | 返回工具安装/可用状态；字段未定义 | 本地宿主信任边界 | Windows 工具链、进程和文件系统 | 不可直接调用 | 是 | `目标 B /agents/{id}/capabilities` |
| 10 | `install_environment_tool` | 工具链环境 | `R→W` | 安装目标/工具参数未定义；结果未定义 | 本地进程安装权限 | Windows 安装器、文件系统 | 不可直接调用 | 是 | `目标 B /agents/{id}/toolchain/install`；命令白名单 |
| 11 | `get_update_state` | PC 更新 | `R→W` | 更新状态对象；字段未定义 | 本地宿主信任边界 | Windows 应用更新状态 | 不适用于 iOS | 否 | 无；iOS 使用 App Store/TestFlight |
| 12 | `check_for_update` | PC 更新 | `R→H` | `currentVersion`；返回 `updateAvailable`、`latestVersion`、`downloadUrl`、`sha256`、`size`、`mandatory`、`releaseNotes` | 未发现认证 | PC 更新服务、桌面版本 | 不适用于 iOS | 否 | 无；移动端分发使用 App Store |
| 13 | `download_update` | PC 更新 | `R→H→W` | `downloadUrl` 或更新目标；下载结果未定义 | 未发现认证 | Windows 下载和本地文件 | 不适用于 iOS | 否 | 无 |
| 14 | `schedule_update` | PC 更新 | `R→W` | 调度时间/更新目标未定义；结果未定义 | 本地宿主权限 | Windows 任务/更新机制 | 不适用于 iOS | 否 | 无 |
| 15 | `apply_update` | PC 更新 | `R→W` | 更新包/安装目标未定义；结果未定义 | 本地安装权限 | Windows 软件分发和进程重启 | 不适用于 iOS | 否 | 无 |
| 16 | `set_debug_version` | 调试 | `R→W` | 版本值可能为字符串；返回未定义 | 本地调试开关 | Windows 宿主配置 | 不适用于生产 iOS | 否 | 无 |
| 17 | `enable_debug_mode` | 调试 | `R→W` | 无正式 Schema；返回未定义 | 本地调试权限 | Windows 宿主 | 不适用于生产 iOS | 否 | 无 |
| 18 | `disable_debug_mode` | 调试 | `R→W` | 无正式 Schema；返回未定义 | 本地调试权限 | Windows 宿主 | 不适用于生产 iOS | 否 | 无 |

### 3.2 设备、日志、投屏、录制和监控（27 个）

| # | RPC | 业务模块 | 实际调用协议 | 已知请求参数 / 返回结构 | 认证与权限 | 桌面运行依赖 | iOS 直接调用 | Device Agent | 新 Backend 接口 |
|---:|---|---|---|---|---|---|---|---|---|
| 19 | `get_android_devices` | 设备发现 | `R→W` | 返回 Android 设备集合；具体字段未定义 | 当前是本地宿主信任；目标需要项目权限 | ADB、Windows 工具链 | 不可直接调用 | 是 | `目标 B /agents`、`/devices` |
| 20 | `get_device_tool_state` | 设备工具状态 | `R→W` | 工具状态对象；字段未定义 | 本地宿主信任 | ADB/scrcpy/工具链 | 不可直接调用 | 是 | `目标 B /agents/{id}/capabilities` |
| 21 | `get_android_log_apps` | 日志采集 | `R→W` | 设备标识可能是输入；返回应用集合；Schema 未定义 | 目标需项目/设备权限 | ADB、logcat | 不可直接调用 | 是 | `目标 B /devices/{id}/log-apps` |
| 22 | `get_android_log_records` | 日志采集 | `R→W` | 设备/应用/时间等筛选字段未定义；返回日志记录集合 | 目标需项目/设备权限 | ADB/logcat、本地缓存 | 不可直接调用 | 是 | `目标 B /devices/{id}/logs` |
| 23 | `delete_android_log_records` | 日志管理 | `R→W` | 记录标识/筛选条件未定义；删除结果未定义 | 目标需设备权限并写审计日志 | 本地日志缓存、文件系统 | 不可直接调用 | 是 | `目标 B /devices/{id}/logs` 删除命令 |
| 24 | `prepare_android_log_record_analysis` | 日志分析准备 | `R→W` | 日志记录或附件选择；返回待分析材料未定义 | 设备权限 + 分析提交权限 | 本地日志文件和打包 | 需适配 | 是 | `目标 B /submissions` + `目标 B /files` |
| 25 | `start_android_screen_mirror` | 投屏 | `R→W` | 设备/显示模式参数未定义；返回会话状态未定义 | 目标需设备控制权限、锁和审计 | scrcpy、ADB、窗口 | 不可直接调用 | 是 | `目标 B /devices/{id}/screen-sessions`；流协议另行设计 |
| 26 | `get_android_screen_mirror_state` | 投屏 | `R→W` | 返回投屏状态；字段未定义 | 设备控制权限 | scrcpy/本地窗口 | 不可直接调用 | 是 | `目标 B /screen-sessions/{id}` |
| 27 | `stop_android_screen_mirror` | 投屏 | `R→W` | 会话/设备标识未定义；结果未定义 | 设备控制权限 + 审计 | scrcpy、宿主进程 | 不可直接调用 | 是 | `目标 B /screen-sessions/{id}` |
| 28 | `start_external_scrcpy` | 投屏 | `R→W` | 设备、窗口或流参数未定义；状态未定义 | 设备控制权限 | scrcpy 外部进程 | 不可直接调用 | 是 | `目标 B /devices/{id}/screen-sessions` |
| 29 | `get_external_scrcpy_state` | 投屏 | `R→W` | 返回外部 scrcpy 状态；字段未定义 | 设备控制权限 | scrcpy 进程 | 不可直接调用 | 是 | `目标 B /screen-sessions/{id}` |
| 30 | `stop_external_scrcpy` | 投屏 | `R→W` | 会话/设备标识未定义；结果未定义 | 设备控制权限 | scrcpy 进程 | 不可直接调用 | 是 | `目标 B /screen-sessions/{id}` |
| 31 | `update_separate_screen_overlay` | 桌面投屏 UI | `R→W` | 覆盖层位置/显示参数未定义；结果未定义 | 本地窗口权限 | WinForms 窗口、桌面显示器 | 不可直接调用 | 否；Agent 只提供流 | 无；iOS 使用原生播放器布局 |
| 32 | `toggle_android_screen_power` | 设备控制 | `R→W` | 设备标识和开关状态未定义；结果未定义 | 设备控制权限 + 审计 | ADB/设备输入 | 不可直接调用 | 是 | `目标 B /devices/{id}/commands` |
| 33 | `start_android_log` | 日志采集 | `R→W` | 设备/过滤参数未定义；采集状态未定义 | 设备权限 | ADB/logcat 进程 | 不可直接调用 | 是 | `目标 B /devices/{id}/log-sessions` |
| 34 | `stop_android_log` | 日志采集 | `R→W` | 日志会话/设备标识未定义；结果未定义 | 设备权限 + 审计 | ADB/logcat 进程 | 不可直接调用 | 是 | `目标 B /log-sessions/{id}` |
| 35 | `start_android_recording` | 录屏 | `R→W` | 设备/录制参数未定义；返回录制状态未定义 | 设备控制权限 | scrcpy/FFmpeg/本地文件 | 不可直接调用 | 是 | `目标 B /devices/{id}/recordings` |
| 36 | `stop_android_recording` | 录屏 | `R→W` | 录制会话标识未定义；返回附件未定义 | 设备控制权限 + 文件权限 | FFmpeg、本地文件 | 不可直接调用 | 是 | `目标 B /recordings/{id}` + `目标 B /files` |
| 37 | `start_android_monitor` | 监控任务 | `R→W` | 设备和监控参数由宿主处理；完整字段未定义；返回任务/会话未定义 | 本地宿主信任；目标需要项目权限、设备锁 | ADB/logcat/录屏/本地进程 | 不可直接调用 | 是 | `目标 B /tasks`，Backend 派发 Agent 命令 |
| 38 | `stop_android_monitor` | 监控任务 | `R→W` | 监控会话标识未定义；返回状态未定义 | 任务控制权限 + 审计 | 宿主任务和本地进程 | 不可直接调用 | 是 | `目标 B /tasks/{id}/cancel` |
| 39 | `discard_android_monitor` | 监控任务 | `R→W` | 监控会话/草稿标识未定义；删除结果未定义 | 任务和文件删除权限 + 审计 | 本地附件/缓存 | 不可直接调用 | 是 | `目标 B /tasks/{id}`、`目标 B /files` |
| 40 | `confirm_android_monitor_bug` | 缺陷确认 | `R→H` | 缺陷确认数据未定义；业务语义与创建 Bug 相关 | 当前依赖禅道会话；权限待验证 | 宿主 HTTP、禅道 Token | 需 Backend 代理 | 否 | `目标 B /submissions/{id}/confirm` |
| 41 | `keep_android_monitor` | 监控任务 | `R→W` | 监控结果/附件保留参数未定义；返回未定义 | 文件/任务权限 | 本地缓存和文件系统 | 需适配 | 是 | `目标 B /tasks/{id}` + `目标 B /files` |
| 42 | `submit_android_monitor_ai_analysis` | AI 分析 | `R→H` | 业务上对应 multipart `/submissions`：`submissionId`、`submissionSource`、`echo`、`previousSubmissionId`、`token`、`prompt`、`files[]`、`categories[]`、`attachmentRoles[]` | `token` 在 multipart 中，语义待验证；无标准 Authorization | 固定本机/局域网端点、宿主文件 | 条件复用；必须 Backend 化 | 否；Agent 负责采集附件 | `目标 B /submissions`、`目标 B /files` |
| 43 | `get_android_monitor_analysis` | AI 分析 | `R→H` | 业务上对应 `GET /submissions/{submissionId}`；返回 `status`、`analysisRevision`、`analysis`、`outcome`、`failure` 等客户端读取字段 | 未观察到认证 Header/Query；必须补充 | 固定端点；公网可达性未确认 | 条件复用；必须补认证和权限 | 否 | `目标 B /submissions/{id}` |
| 44 | `confirm_android_monitor_analysis` | AI 分析 | `R→H` | 业务上对应 `POST /submissions/{id}/confirm`；`action` 为 `create_bug` 或 `reanalyze`，必有 `requestId`、`analysisRevision`，可有 `token`/`remark` | `create_bug` 将 Token 放 body；权限、幂等、revision 冲突待验证 | 宿主 HTTP、禅道 Token | 需 Backend 代理 | 否 | `目标 B /submissions/{id}/confirm` |
| 45 | `submit_android_log_record_ai_analysis` | AI 分析 | `R→H` | 业务上复用提交分析 multipart；文件类别至少可包含 `log` | Token 语义待验证 | 本地日志文件、固定 HTTP 端点 | 条件复用；必须 Backend 化 | Agent 负责日志采集 | `目标 B /submissions`、`目标 B /files` |

### 3.3 文件、截图和剪贴板（15 个）

| # | RPC | 业务模块 | 实际调用协议 | 已知请求参数 / 返回结构 | 认证与权限 | 桌面运行依赖 | iOS 直接调用 | Device Agent | 新 Backend 接口 |
|---:|---|---|---|---|---|---|---|---|---|
| 46 | `open_device_output_dir` | 文件 | `R→W` | 设备输出目录标识可能为输入；返回未定义 | 本地文件访问 | Windows 文件夹和 Shell | 不可直接调用 | 是；目录由 Agent 管理 | `目标 B /files` 列表/下载 |
| 47 | `clear_device_cache` | 文件缓存 | `R→W` | 设备/缓存目标未定义；清理结果未定义 | 文件删除权限 + 审计 | Windows 本地缓存 | 不可直接调用 | 是 | `目标 B /agents/{id}/cache` 或任务清理命令 |
| 48 | `open_monitor_frame` | 监控帧 | `R→W` | 帧/文件标识未定义；返回窗口状态未定义 | 本地文件访问 | 桌面窗口、宿主文件 | 需适配 | Agent 提供文件 | `目标 B /files/{id}`；iOS 原生预览 |
| 49 | `open_submission_image` | 提交附件 | `R→W` | 图片/附件标识未定义；返回窗口状态未定义 | 本地文件访问 | 桌面窗口、宿主文件 | 需适配 | 否；附件可来自 Agent | `目标 B /files/{id}/download` |
| 50 | `get_clipboard_history` | 剪贴板 | `R→W` | 历史条目返回结构未定义 | 本地用户会话 | Windows 剪贴板 | 不可直接调用；改用 iOS Pasteboard | 无 | 无；若要跨端同步需另建数据接口 |
| 51 | `copy_clipboard_item` | 剪贴板 | `R→W` | 条目标识/内容未定义；结果未定义 | 本地用户会话 | Windows 剪贴板 | 需 iOS 原生重写 | 否 | 无 |
| 52 | `clear_clipboard_history` | 剪贴板 | `R→W` | 清理目标未定义；结果未定义 | 本地用户会话 | Windows 剪贴板 | 需 iOS 原生重写 | 否 | 无 |
| 53 | `take_screenshot` | 截图 | `R→W` | 截图目标/显示器/窗口参数未定义；返回文件或状态未定义 | 本地桌面权限 | Windows 全局桌面截图 | 不可直接调用；iOS 只能处理 App 自身内容或用户选择媒体 | 否 | 无；设备截图应由 Agent 命令提供 |
| 54 | `get_pending_screenshot` | 截图 | `R→W` | 待处理截图状态/文件标识未定义 | 本地文件访问 | 宿主临时文件 | 需适配 | 否 | `目标 B /files` 或 iOS 本地草稿 |
| 55 | `get_screenshot_history` | 截图历史 | `R→W` | 返回历史集合；字段未定义 | 本地文件/用户会话 | Windows 本地存储 | 需适配 | 否 | `目标 B /artifacts`，或 iOS 本地持久化 |
| 56 | `get_screenshot_history_item` | 截图历史 | `R→W` | 历史条目标识；返回详情未定义 | 本地文件/用户会话 | Windows 本地存储 | 需适配 | 否 | `目标 B /artifacts/{id}` |
| 57 | `delete_screenshot_history` | 截图历史 | `R→W` | 条目标识/批量条件未定义；删除结果未定义 | 删除权限 + 审计 | Windows 本地存储 | 需适配 | 否 | `目标 B /artifacts/{id}` 删除 |
| 58 | `close_screenshot` | 截图窗口 | `R→W` | 截图窗口标识未定义；返回未定义 | 本地窗口权限 | WinForms 窗口 | 不可直接调用 | 否 | 无；SwiftUI 页面生命周期替代 |
| 59 | `save_screenshot` | 截图导出 | `R→W` | 图片/输出路径未定义；保存结果未定义 | 本地文件权限 | Windows 路径和文件系统 | 需 iOS 原生重写 | 否 | 无；使用 Photos/FileExporter |
| 60 | `copy_screenshot` | 截图复制 | `R→W` | 图片标识未定义；结果未定义 | 本地剪贴板 | Windows 剪贴板 | 需 iOS 原生重写 | 否 | 无 |

### 3.4 文件选择、提交图片、WebView、启动器、反馈和窗口（21 个）

| # | RPC | 业务模块 | 实际调用协议 | 已知请求参数 / 返回结构 | 认证与权限 | 桌面运行依赖 | iOS 直接调用 | Device Agent | 新 Backend 接口 |
|---:|---|---|---|---|---|---|---|---|---|
| 61 | `choose_screenshot_output_dir` | 文件选择 | `R→W` | 目录选择结果未定义 | Windows 文件选择权限 | WinForms 文件夹选择器 | 需 iOS 原生重写 | 否 | 无；使用 FileExporter |
| 62 | `choose_submission_images` | 提交附件 | `R→W` | 选择结果/文件列表未定义 | Windows 文件选择权限 | WinForms 文件选择器 | 需 iOS 原生重写 | 否 | 无；使用 PhotosPicker/FileImporter |
| 63 | `stage_submission_image` | 提交附件 | `R→W` | 图片/临时文件参数未定义；暂存结果未定义 | 本地文件访问 | Windows 临时目录 | 需适配 | 否 | `目标 B /files/upload-sessions` |
| 64 | `get_submission_image_data` | 提交附件 | `R→W` | 图片标识；返回二进制/数据结构未定义 | 本地文件访问 | Windows 文件系统 | 需适配 | 否 | `目标 B /files/{id}/download` |
| 65 | `open_webview_dialog` | 桌面 UI | `R→W` | URL/窗口上下文可能为输入；窗口结果未定义 | 本地宿主信任 | WebView2/WinForms | 不可直接调用；SwiftUI sheet/WebView 重写 | 否 | 无 |
| 66 | `get_webview_dialog_context` | 桌面 UI | `R→W` | 返回对话框上下文；字段未定义 | 本地宿主信任 | WebView2 | 不可直接调用 | 否 | 无 |
| 67 | `close_webview_dialog` | 桌面 UI | `R→W` | 对话框标识未定义；结果未定义 | 本地窗口权限 | WebView2/WinForms | 不可直接调用 | 否 | 无 |
| 68 | `hide_webview_dialog` | 桌面 UI | `R→W` | 对话框标识未定义；结果未定义 | 本地窗口权限 | WebView2/WinForms | 不可直接调用 | 否 | 无 |
| 69 | `begin_webview_dialog_drag` | 桌面 UI | `R→W` | 鼠标/窗口位置参数未定义；结果未定义 | 本地窗口权限 | WinForms 窗口拖动 | 不可直接调用 | 否 | 无 |
| 70 | `resize_webview_dialog` | 桌面 UI | `R→W` | 宽高/窗口标识未定义；结果未定义 | 本地窗口权限 | WinForms 窗口布局 | 不可直接调用 | 否 | 无 |
| 71 | `search_items` | Windows 启动器 | `R→W` | 查询字符串可能为输入；返回启动项集合未定义 | 本地用户会话 | Windows 启动器/文件系统 | 不可直接调用 | 否 | 无；如需跨端搜索，另定义资源搜索 API |
| 72 | `launch_item` | Windows 启动器 | `R→W` | 启动项标识/参数未定义；返回未定义 | 本地进程启动权限 | Windows 进程和 Shell | 不可直接调用 | 否 | 无；移动端不能启动 PC 任意程序 |
| 73 | `set_startup` | 应用启动 | `R→W` | 开机启动开关可能为布尔值；结果未定义 | Windows 系统设置权限 | Windows 启动项 | 不适用于 iOS | 否 | 无；iOS 生命周期由系统管理 |
| 74 | `open_url` | 外部链接 | `R→W` | URL 字符串；打开结果未定义 | 本地 Shell/默认浏览器 | Windows 默认浏览器 | 需 iOS 原生重写 | 否 | 无；使用 `openURL` |
| 75 | `notify_submission_feedback` | 提交反馈 | `R→W` | 反馈内容/提交标识未定义；通知结果未定义 | 本地通知权限 | Windows 通知中心 | 需适配 | 否 | `目标 B /events` 或推送通知 |
| 76 | `open_dingtalk_contact` | 外部联系 | `R→W` | 联系人/URL 参数未定义；结果未定义 | 本地 URL scheme 或外部应用 | Windows Shell/钉钉客户端 | 需 iOS 原生或 Backend 反馈重写 | 否 | 无；如需审计则 `目标 B /feedback` |
| 77 | `minimize_window` | 桌面窗口 | `R→W` | 无正式 Schema；返回未定义 | 本地窗口权限 | WinForms 窗口 | 不可直接调用 | 否 | 无 |
| 78 | `set_separate_screen_mode` | 桌面显示 | `R→W` | 模式开关/显示参数未定义；结果未定义 | 本地窗口权限 | Windows 多窗口/显示器 | 不可直接调用 | 否 | 无 |
| 79 | `toggle_fullscreen` | 桌面窗口 | `R→W` | 无正式 Schema；返回未定义 | 本地窗口权限 | WinForms 全屏 | 不可直接调用 | 否 | 无 |
| 80 | `close_window` | 桌面窗口 | `R→W` | 无正式 Schema；返回未定义 | 本地窗口权限 | WinForms 窗口 | 不可直接调用 | 否 | 无 |
| 81 | `quit_app` | 桌面应用 | `R→W` | 无正式 Schema；返回未定义 | 本地进程权限 | Windows 应用进程 | 不可直接调用 | 否 | 无 |

## 4. 现有 HTTP 接口的独立 iOS 适用性

81 个 RPC 之外，审计文档还记录了 7 个外部 HTTP 操作。它们需要单独判断，因为“HTTP”本身不等于“可作为 iOS Backend API”。

| 现有 HTTP 操作 | 请求/返回依据 | 当前认证 | 桌面依赖 | iOS 结论 | 处理方式 |
|---|---|---|---|---|---|
| `POST /submissions` | multipart：`submissionId`、`submissionSource`、`echo`、`previousSubmissionId`、`token`、`prompt`、`files[]`、`categories[]`、`attachmentRoles[]`；响应读取 `SubmissionResponse` | `token` 字段，语义待验证；未观察到标准 Authorization | 固定 `127.0.0.1`/局域网地址；文件来自宿主 | 不能直接作为生产接口 | Backend 代理；Token 改为 Backend 管理的用户/项目授权；大文件拆为上传会话 |
| `GET /submissions/{submissionId}` | 路径 ID；响应可能含 `status`、`analysisRevision`、`analysis`、`outcome`、`failure`、`attachments` | 未观察到认证 Header/Query | 正式域名和公网可达性未确认 | 只有协议形状可条件复用 | 放到 `/api/v1/submissions/{id}`，补认证、权限和错误码 |
| `POST /submissions/{id}/confirm` | JSON：`action`、`requestId`、`analysisRevision`；可选 `token`、`remark` | `create_bug` 的 Token 在 body；幂等/权限待验证 | 依赖禅道 Token 和宿主流程 | 不能让 iOS 直持 Token | Backend 代理禅道，按项目权限创建 Bug |
| `POST /api.php/v2/users/login` | JSON：`account`、`password`；客户端寻找 `token`、`status` | 禅道账号密码 | 外部禅道地址由 PC 配置；凭据本地 DPAPI | 不建议 iOS 直连 | Backend 集成配置和凭据保管 |
| `POST /api.php/v1/tokens` | JSON：`account`、`password`；作为 v2 fallback | 禅道账号密码 | 同上 | 不建议 iOS 直连 | Backend 内部 fallback，不能暴露给 App |
| `GET /api.php/v2/users` | Query：`orderBy=account_asc`、`recPerPage=1000`、`pageID=1`；Header `Token`；返回用户集合，读取 `realname/name/account` | 禅道 Token | 外部禅道地址和 Token 管理在 PC | 技术上可调用，生产上不应直连 | Backend 提供项目成员/可分配用户接口 |
| `GET /deskflow/Version?currentVersion=...` | 返回 `updateAvailable`、`latestVersion`、`downloadUrl`、`sha256`、`size`、`mandatory`、`releaseNotes` | 未发现认证 | 用于 PC 软件分发 | 不适用于 iOS | 使用 App Store/TestFlight |

### 4.1 iOS 可直接复用接口清单

严格按“独立 iOS 生产客户端可以直接调用”的标准，当前清单为：

> **无。**

可以复用的只有以下协议形状和业务语义，仍需经过 Backend 适配：

- `GET /submissions/{submissionId}` 的查询语义和 `SubmissionResponse` 字段形状。
- `POST /submissions/{submissionId}/confirm` 的 `create_bug` / `reanalyze` 动作模型、`requestId` 和 `analysisRevision`。
- `POST /submissions` 的提交元数据、附件分类和角色模型。
- 禅道用户显示名字段 `realname` / `name` / `account`，但应由 Backend 转换成项目成员模型。

这类复用是 DTO/业务语义复用，不代表 iOS 可以直连当前地址。

## 5. iOS 需要适配接口清单

### 5.1 可以保留业务语义、必须 Backend 化的接口

1. **分析提交闭环**：
   - `submit_android_monitor_ai_analysis`
   - `get_android_monitor_analysis`
   - `confirm_android_monitor_analysis`
   - `submit_android_log_record_ai_analysis`
   - `POST /submissions`
   - `GET /submissions/{submissionId}`
   - `POST /submissions/{submissionId}/confirm`
2. **禅道集成**：
   - `validate_zentao_config`
   - `save_zentao_config`
   - `check_zentao_session`
   - `reconnect_zentao_session`
   - `confirm_android_monitor_bug`
   - 三个禅道外部 HTTP 操作
3. **任务和结果**：
   - `start_android_monitor`
   - `stop_android_monitor`
   - `discard_android_monitor`
   - `keep_android_monitor`
   - `notify_submission_feedback`
4. **文件和附件**：
   - `prepare_android_log_record_analysis`
   - `stage_submission_image`
   - `get_submission_image_data`
   - `open_monitor_frame`
   - `open_submission_image`
   - `get_screenshot_history*`
   - `delete_screenshot_history`
   - `clear_device_cache`

这些接口需要转换为资源化 REST API，并补齐用户、项目、权限、幂等、错误码、文件对象和状态机。

### 5.2 必须通过 Device Agent 适配的接口

- `get_environment_status`
- `install_environment_tool`
- `get_android_devices`
- `get_device_tool_state`
- `get_android_log_apps`
- `get_android_log_records`
- `delete_android_log_records`
- `prepare_android_log_record_analysis`
- `start_android_screen_mirror`
- `get_android_screen_mirror_state`
- `stop_android_screen_mirror`
- `start_external_scrcpy`
- `get_external_scrcpy_state`
- `stop_external_scrcpy`
- `toggle_android_screen_power`
- `start_android_log`
- `stop_android_log`
- `start_android_recording`
- `stop_android_recording`
- `start_android_monitor`
- `stop_android_monitor`
- `discard_android_monitor`
- `keep_android_monitor`
- `open_device_output_dir`
- `clear_device_cache`

iOS 只调用 Backend；Backend 根据任务权限、设备锁和 Agent 能力把白名单命令发送给 Agent。Agent 内部继续负责 ADB、logcat、scrcpy、FFmpeg、临时目录、缓存和附件打包。

### 5.3 必须在 iOS 端原生重写的接口

- 文件和媒体选择：`choose_screenshot_output_dir`、`choose_submission_images`。
- 媒体导出与剪贴板：`save_screenshot`、`copy_screenshot`、`copy_clipboard_item`、`clear_clipboard_history`。
- 页面和外链：`open_url`、`open_webview_dialog` 的业务页面部分、`notify_submission_feedback` 的本地通知部分、`open_dingtalk_contact`。
- 业务页面替代窗口动作：`open_webview_dialog`、`get_webview_dialog_context`、`close_webview_dialog`、`hide_webview_dialog`、`resize_webview_dialog`。

这些不是 Backend 缺少的同名 API，而是平台 UI 语义不同，应在 SwiftUI、`WKWebView`、PhotosPicker、FileImporter、Photos 和 Pasteboard 中实现。

## 6. iOS 无法直接调用接口清单

### 6.1 Windows/桌面专属

以下接口没有移动端等价调用目标：

- `set_window_opacity`
- `get_update_state`
- `check_for_update`
- `download_update`
- `schedule_update`
- `apply_update`
- `set_debug_version`
- `enable_debug_mode`
- `disable_debug_mode`
- `update_separate_screen_overlay`
- `open_webview_dialog`
- `get_webview_dialog_context`
- `close_webview_dialog`
- `hide_webview_dialog`
- `begin_webview_dialog_drag`
- `resize_webview_dialog`
- `search_items`
- `launch_item`
- `set_startup`
- `minimize_window`
- `set_separate_screen_mode`
- `toggle_fullscreen`
- `close_window`
- `quit_app`

### 6.2 不能由 iOS 直接承担的设备能力

以下接口必须由 PC/Agent 执行，iOS 只能通过 Backend 的任务或命令接口间接使用：

- `get_android_devices`
- `get_device_tool_state`
- `get_android_log_apps`
- `get_android_log_records`
- `delete_android_log_records`
- `start_android_screen_mirror`
- `get_android_screen_mirror_state`
- `stop_android_screen_mirror`
- `start_external_scrcpy`
- `get_external_scrcpy_state`
- `stop_external_scrcpy`
- `toggle_android_screen_power`
- `start_android_log`
- `stop_android_log`
- `start_android_recording`
- `stop_android_recording`
- `start_android_monitor`
- `stop_android_monitor`
- `discard_android_monitor`
- `keep_android_monitor`
- `open_device_output_dir`
- `clear_device_cache`

原因是这些接口依赖 ADB、logcat、scrcpy、FFmpeg、Windows 进程和本地文件系统；`device-agent.md` 明确将它们划给 Agent。

### 6.3 不能把当前外部 HTTP 原样暴露给 iOS 的接口

- `/submissions` 三个端点：需要统一认证、正式域名、权限、上传会话、幂等和错误码。
- 禅道登录、Token fallback 和用户查询：需要 Backend 代理，避免 iOS 直接持有禅道账号密码或长期 Token。
- `/deskflow/Version`：属于 PC 更新，iOS 使用 App Store/TestFlight。

## 7. Backend 最小改造方案

“最小”按能支撑一个独立 iOS MVP 定义，保留现有 Windows 宿主作为第一种 Agent 实现，不要求首期完成 macOS/Linux Agent、实时投屏或 WebRTC。

### 7.1 统一 API Gateway

需要统一 API Gateway，原因不是为了增加一层抽象，而是当前调用方同时面对本地 RPC、固定局域网分析服务、禅道和 PC 更新服务，缺少一个能承载用户身份、项目权限、文件授权和跨端状态的边界。

建议统一前缀 `/api/v1`，至少提供：

```text
POST /auth/login
POST /auth/refresh
GET  /projects
GET  /projects/{projectId}/members
GET  /agents
POST /agents/registration-sessions
POST /agents/{agentId}/revoke
GET  /devices
GET  /devices/{deviceId}
POST /tasks
GET  /tasks/{taskId}
POST /tasks/{taskId}/cancel
POST /submissions
GET  /submissions/{submissionId}
POST /submissions/{submissionId}/confirm
POST /files/upload-sessions
POST /files/{fileId}/complete
GET  /files/{fileId}/download
GET  /reports
GET  /events/stream 或 WSS /events
```

这些是目标接口，不是当前已实现接口；`backend-audit.md` 第 154-172 行和 `websocket.md` 第 23-95 行也将其标记为目标设计。

### 7.2 最小闭环

1. **身份和权限**：用户登录、短期 access token、refresh token、项目 RBAC、统一错误码和请求 ID。
2. **Agent 管理**：注册、撤销、心跳、在线状态、能力集合、设备列表和设备锁。
3. **任务模型**：创建、取消、状态、幂等键、超时、操作者和审计事件。
4. **文件模型**：对象元数据、上传会话、分片/断点续传、短期下载授权；大文件不再依赖一次 multipart 请求。
5. **分析适配器**：Backend 内部调用当前 `/submissions`，对 iOS 输出稳定的 `/api/v1/submissions`；保留 `analysisRevision`、状态和失败信息。
6. **禅道代理**：禅道账号/Token 保存在 Backend 受保护存储，iOS 只看到项目成员和创建 Bug 的业务接口。
7. **状态读取**：首期可用 REST 轮询完成；事件通道随后补充 SSE 或 WebSocket，必须带 `eventId`、断线补偿和权限过滤。

### 7.3 必须保留在 PC/Agent 的能力

- ADB 设备发现、连接和状态读取。
- Android 包、进程和 logcat 采集。
- scrcpy 启停、输入控制和画面采集。
- FFmpeg/系统编码器调用和录屏。
- 本地临时目录、缓存和附件打包。
- 设备电源、点击、滑动、按键等输入命令。
- 设备文件上传前的采集与整理。
- Windows 工具链安装、PC 更新、窗口和桌面显示控制。

原始 scrcpy 控制协议不应暴露给 iOS；画面流也应独立于任务事件，后续优先评估受保护的低频预览或 WebRTC（`device-agent.md` 第 67-75 行，`websocket.md` 第 97-105 行）。

### 7.4 最小改造工作量

从当前仓库能够可靠确认的最小工作单元是：

| 工作单元 | 必须完成的内容 | 是否已有实现证据 |
|---|---|---|
| Backend 基础 | 服务进程、HTTPS、路由、用户/项目/RBAC、统一错误码 | 否 |
| 分析适配器 | 将 `/submissions` 封装成稳定的 `/api/v1/submissions`，处理 Token、状态和幂等 | 仅有客户端调用证据 |
| Agent 接入 | Agent 注册、心跳、能力、设备列表、任务命令和设备锁 | 否；设备底层能力已有部分实现 |
| 文件服务 | 上传会话、分片/断点续传、下载授权和附件元数据 | 否 |
| 禅道代理 | 登录/Token fallback、用户查询、创建 Bug 的服务端代理 | 只有 PC 侧调用证据 |
| iOS MVP 支撑 | 登录、项目、设备/任务查询、提交、结果确认、文件预览 | 否 |
| 实时事件 | SSE/WebSocket、事件 ID、重连和补偿 | 否；首期可先轮询 |

现有文档给出的 iOS 相对估算是：P0 API 契约确认 1-2 周；iPhone 核心流程 3-5 周；文件选择、后台上传、缓存和通知 2-3 周；iPadOS、错误处理和测试 1-2 周。这个估算以 Backend 由另一名工程师同步建设为前提；仓库没有足够证据给出 Backend/Agent 的人周数，因此不应把上述数字理解为完整项目总工期（`ios-development-plan.md` 第 184-198 行）。

## 8. iOS MVP 功能范围

### 8.1 首期纳入

1. SwiftUI 登录、会话刷新和 Keychain 保存。
2. 项目选择和项目权限展示。
3. Agent/Android 设备列表，只读显示在线状态、能力和占用状态。
4. 任务列表、任务详情、取消任务和状态轮询。
5. 选择日志、截图和录屏附件，使用后台上传。
6. 提交 AI 分析，显示排队、分析、失败、过期和完成状态。
7. 查看分析摘要、步骤、实际结果、预期结果、疑似原因和置信度。
8. 重新分析和确认创建 Bug；由 Backend 代理禅道。
9. 查看/下载图片、日志和录屏附件。
10. 网络失败提示、重试、离线草稿和上传恢复。

### 8.2 首期排除

- iOS 直接执行 ADB、logcat、scrcpy、FFmpeg。
- iOS 直接连接禅道或持有禅道长期 Token。
- 复刻 Windows 全局截图、桌面窗口、启动器、剪贴板历史和 PC 更新。
- 第一版实现全功能交互投屏、实时输入和 WebRTC。
- 依赖 iOS 后台长期运行来采集 Android 设备。

这与现有计划中“只读设备/任务 + 提交分析 + 结果确认”的首期建议一致（`ios-development-plan.md` 第 198 行）。

## 9. SwiftUI 客户端推荐目录结构

以下是客户端代码边界建议，不代表本阶段创建工程：

```text
DeskFlowIOS/
├── App/
│   ├── DeskFlowApp.swift
│   ├── AppRouter.swift
│   └── AppEnvironment.swift
├── Core/
│   ├── Networking/
│   │   ├── APIClient.swift
│   │   ├── AuthInterceptor.swift
│   │   ├── APIError.swift
│   │   └── EventStreamClient.swift
│   ├── Security/
│   │   └── KeychainStore.swift
│   ├── Persistence/
│   │   ├── DraftStore.swift
│   │   └── CacheStore.swift
│   └── Uploads/
│       ├── BackgroundUploadCoordinator.swift
│       └── UploadSession.swift
├── API/
│   ├── DTO/
│   │   ├── AuthDTO.swift
│   │   ├── ProjectDTO.swift
│   │   ├── AgentDTO.swift
│   │   ├── DeviceDTO.swift
│   │   ├── TaskDTO.swift
│   │   ├── SubmissionDTO.swift
│   │   ├── ArtifactDTO.swift
│   │   └── ReportDTO.swift
│   └── Services/
│       ├── AuthAPI.swift
│       ├── ProjectAPI.swift
│       ├── DeviceAPI.swift
│       ├── TaskAPI.swift
│       ├── SubmissionAPI.swift
│       ├── FileAPI.swift
│       └── ReportAPI.swift
├── Domain/
│   ├── Models/
│   ├── Repositories/
│   └── UseCases/
│       ├── LoadDevices.swift
│       ├── CreateTask.swift
│       ├── SubmitAnalysis.swift
│       └── ConfirmAnalysis.swift
├── Features/
│   ├── Login/
│   ├── Projects/
│   ├── Devices/
│   ├── Tasks/
│   ├── Submissions/
│   ├── Artifacts/
│   └── Settings/
└── SharedUI/
    ├── LoadingStateView.swift
    ├── ErrorStateView.swift
    ├── StatusBadge.swift
    └── MediaPreview.swift
```

目录划分的关键约束是：SwiftUI 页面不能直接知道 ADB、scrcpy、禅道地址或 Windows 路径；API DTO、领域模型和本地平台能力分开，便于后续把 REST 轮询替换为事件流。

## 10. 分阶段开发计划

### P0：冻结事实和契约

- 获取服务端源码或正式 OpenAPI。
- 用真实环境确认登录、提交、查询、确认的完整请求和响应。
- 确认 Token 归属、权限、错误码、幂等键、状态机和过期策略。
- 确认正式域名、TLS、文件限制和对象存储方案。
- 定义 Backend、Agent、iOS 三组 DTO。
- 将固定局域网地址移出代码，改为服务端环境配置。

完成标准：iOS 不需要猜测任何字段、认证方式或状态转换。

### P1：Backend 最小闭环和 Windows Agent 化

- 建立 `/api/v1`、用户/项目/RBAC 和统一错误模型。
- 将现有 Windows 宿主中的设备实现按 Agent 接口抽象，保留原有行为。
- 增加 Agent 注册、心跳、能力、设备列表、任务命令和设备锁。
- 增加文件上传会话、下载授权和附件元数据。
- 增加分析适配器和禅道代理。
- 首期使用 REST 轮询，不阻塞 iOS 开发等待 WebSocket。

完成标准：Backend 能在不暴露桌面本地地址和禅道 Token 的情况下完成设备、任务、文件、分析和创建 Bug 的闭环。

### P2：iOS MVP

- SwiftUI 登录、项目选择、设备列表和任务列表。
- 任务详情、附件选择、后台上传和提交分析。
- 分析结果、重新分析、确认创建 Bug。
- Keychain、缓存、重试、离线草稿和通知。
- iPhone 和 iPadOS 布局、错误处理和测试。

现有计划对 iOS 相关工作的相对估算为：核心流程 3-5 周，文件/后台上传/缓存/通知 2-3 周，iPadOS/错误处理/测试 1-2 周；前提是 Backend 可用。

### P3：实时事件和设备控制

- 增加 SSE 或 WebSocket 事件通道。
- 为 Agent 在线、设备状态、任务、提交、文件进度、报告和 Bug 创建定义事件。
- 增加 `eventId`、断线重连、`lastEventId` 和 REST 补偿读取。
- 增加受控设备命令、二次确认、设备锁和审计。
- 先做低频画面预览，再评估低延迟流。

### P4：实时画面和跨平台 Agent

- 评估 WebRTC 或其他受保护的低延迟流。
- 增加 macOS Agent，再评估 Linux Agent。
- 完善离线能力、复杂权限、多客户端并发和移动网络适配。
- 保持任务事件通道和画面流分离。

## 11. 最终回答

- **A. 可以直接开发 iOS 客户端：否。** 现有 81 个 RPC 都是 Windows 宿主内部 RPC；没有独立 Backend，也没有可直接承载 iOS 的认证、权限、文件和任务协议。
- **B. 需要少量后台适配：不足以完成目标。** 仅包装 `/submissions` 不能解决设备发现、Agent、任务队列、文件上传、项目权限和禅道代理等缺口。
- **C. 需要较大规模后台重构：是。** 最小可行路径是新增统一 Backend/API Gateway、保留并抽象 Windows Device Agent、增加文件和禅道适配、再接入 iOS。首期可以省略 WebSocket 和全功能投屏，但不能省略身份/项目/RBAC、Agent/设备、任务、文件和分析闭环。

因此，本阶段建议先冻结 Backend/Agent 合同和 DTO，再开始 SwiftUI 客户端；可以提前做无网络的页面原型和模型映射，但不应把当前 81 个 RPC 当作 iOS 网络接口。

# DeskFlow API 接口清单

- 审计日期：2026-11-13
- 证据范围：当前仓库客户端和宿主源码
- 重要限制：服务端源码不在仓库，HTTP 接口均表示“客户端已观察到”，不是服务端完整接口清单

## 1. 状态定义

| 标记 | 含义 |
|---|---|
| 已实现 | 当前代码明确实现调用，并处理了请求或响应 |
| 部分实现 | 客户端有调用，但服务端实现、完整 schema 或跨端能力不在仓库 |
| 未实现 | 为目标统一架构建议的接口，当前没有实现证据 |
| 待验证 | 能从代码推断存在，但认证、字段或服务端行为需要确认 |
| iOS 可直接调用 | 移动端理论上可通过 HTTPS/REST 调用，且不依赖 Windows 本地能力 |
| 需 Agent | 必须由 Windows/macOS/Linux 设备代理执行 |

## 2. 当前 HTTP API

### 2.1 提交分析服务

源码：`native-host/src/Devices/PhoneMonitorService.cs:41-42, 2080-2315`。

代码在两个固定地址之间选择提交端点：

- `http://127.0.0.1:8011/submissions`
- `http://192.168.2.82:8000/submissions`

| 方法 | 路径 | 状态 | iOS | 认证 | 源码 |
|---|---|---|---|---|---|
| POST | `/submissions` | 部分实现、待验证 | 可调用但需 Backend 改造 | multipart 字段 `token`；语义待验证 | `PhoneMonitorService.cs:2080-2137` |
| GET | `/submissions/{submissionId}` | 部分实现、待验证 | 可调用 | 未发现 Header/Query 认证 | `PhoneMonitorService.cs:2139-2185` |
| POST | `/submissions/{submissionId}/confirm` | 部分实现、待验证 | 可调用 | `create_bug` 使用 body `token`；语义待验证 | `PhoneMonitorService.cs:2187-2262` |

#### POST `/submissions` 请求字段

| 字段 | 类型 | 必需性 | 说明 |
|---|---|---|---|
| `submissionId` | string | 是 | 客户端生成或传入的提交 ID |
| `submissionSource` | string | 是 | 代码支持 `manual_review`、`ai_one_click` 等来源 |
| `echo` | boolean string | 是 | 代码以 `true`/`false` 字符串提交 |
| `previousSubmissionId` | string | 否 | 重新分析时关联历史提交 |
| `token` | string | 是 | 当前传入禅道访问 Token，认证语义待验证 |
| `prompt` | string | 是 | 分析提示词/补充上下文 |
| `files[]` | binary | 否/按场景 | 附件文件 |
| `categories[]` | string | 与文件对应 | `log`、`screen_recording`、`screenshot`、`other` |
| `attachmentRoles[]` | string | 与文件对应 | `source_log`、`defect_recording`、`defect_screenshot`、`expected_screenshot`、`reference_image`、`other` |

限制：日志约 10 MiB，单个非日志附件约 50 MiB，总附件约 64 MiB，请求超时 60 秒。限制来源：`PhoneMonitorService.cs:27-38`，服务端实际限制待验证。

#### GET `/submissions/{submissionId}`

`submissionId` 必须匹配 `[A-Za-z0-9._:-]{1,128}`。客户端读取的字段包括：

```json
{
  "submissionId": "sub-001",
  "status": "queued|analyzing|reanalyzing|creating_bug|awaiting_confirmation|analyzed|expired|failed",
  "analysisRevision": 1,
  "analysis": {},
  "outcome": {},
  "failure": {"code": "", "message": "", "retryable": true}
}
```

以上是客户端模型支持的字段，不代表服务端保证完整返回这些字段。

#### POST `/submissions/{submissionId}/confirm`

请求 JSON：

```json
{
  "action": "create_bug",
  "requestId": "req-001",
  "analysisRevision": 1,
  "token": "仅 create_bug 使用",
  "remark": "仅 reanalyze 使用"
}
```

`action` 当前观察到 `create_bug` 和 `reanalyze`。重复请求、版本冲突、权限失败的服务端行为待验证。

### 2.2 禅道 API

源码：`native-host/src/Services/ZentaoConfigService.cs:90-260`。

| 方法 | 路径 | 状态 | iOS | 认证 | 源码 |
|---|---|---|---|---|---|
| POST | `{zentaoAddress}/api.php/v2/users/login` | 已实现客户端调用、服务端待验证 | 建议 Backend 代理 | JSON 账号密码 | `ZentaoConfigService.cs:109,136` |
| POST | `{zentaoAddress}/api.php/v1/tokens` | 已实现 fallback、服务端待验证 | 建议 Backend 代理 | JSON 账号密码 | `ZentaoConfigService.cs:112,138` |
| GET | `{zentaoAddress}/api.php/v2/users?orderBy=account_asc&recPerPage=1000&pageID=1` | 已实现客户端调用 | 技术上可调用 | Header `Token` | `ZentaoConfigService.cs:215-226` |

登录请求：

```json
{"account":"username","password":"password"}
```

登录响应中客户端寻找 `token` 和 `status` 字段，并在 v2 不支持时 fallback 到 v1。完整返回结构待验证。

用户查询响应被解析为用户集合，客户端寻找 `realname`、`name` 或 `account` 作为显示名。服务端分页、权限和字段名待验证。

本地存储使用 Windows DPAPI，源码：`ZentaoConfigService.cs:313-322`。iOS 应改用 Keychain，Android 应使用 Keystore/Encrypted storage。

### 2.3 PC 更新 API

源码：`native-host/src/Services/UpdateService.cs:42-128, 301-311`。

| 方法 | 路径 | 状态 | iOS | 认证 | 源码 |
|---|---|---|---|---|---|
| GET | `{serviceAuthority}/deskflow/Version?currentVersion={version}` | 已实现 PC 客户端调用、服务端待验证 | 不适用于 iOS 自更新 | 未发现认证 | `UpdateService.cs:42-48, 61-128` |
| GET | 响应中的 `downloadUrl` | 已实现 PC 下载 | 不适用 | 待验证 | `UpdateService.cs:301-311` |

客户端读取字段：`updateAvailable`、`latestVersion`、`downloadUrl`、`sha256`、`size`、`mandatory`、`releaseNotes`。iOS 应使用 App Store/TestFlight 分发。

## 3. 本地 RPC 清单

入口：`native-host/src/Host/ApiRouter.cs:72-183`。这是 WebView2 到 Windows 宿主的内部 RPC，不是跨平台 Backend API。参数类型来自 `StringArg`、`BoolArg`、`IntArg`、`DoubleArg`、`DictionaryArg` 等调用包装；完整 JSON schema 当前不存在。

### 配置、禅道、系统更新

| RPC | 行号 | 状态 | iOS |
|---|---:|---|---|
| `get_config` | 77 | 已实现 | 业务配置需 Backend；不可直接复用 |
| `save_config` | 78 | 已实现 | 业务配置需 Backend；窗口配置重写 |
| `get_zentao_config` | 79 | 已实现 | 可改为 Backend 配置查询 |
| `validate_zentao_config` | 80-82 | 已实现 | 建议 Backend |
| `save_zentao_config` | 82-83 | 已实现 | 建议 Backend |
| `check_zentao_session` | 84 | 已实现 | 建议 Backend |
| `reconnect_zentao_session` | 85 | 已实现 | 建议 Backend |
| `set_window_opacity` | 86 | 已实现 | 不适用，疑似未使用 |
| `get_environment_status` | 102 | 已实现 | 需 Agent |
| `install_environment_tool` | 103 | 已实现 | 需 Agent |
| `get_update_state` | 104 | 已实现 | 不适用 iOS |
| `check_for_update` | 105 | 已实现 | 不适用 iOS |
| `download_update` | 106 | 已实现 | 不适用 iOS |
| `schedule_update` | 107 | 已实现 | 不适用 iOS |
| `apply_update` | 108 | 已实现 | 不适用 iOS |
| `set_debug_version` | 109 | 已实现 | 不适用于生产移动端 |
| `enable_debug_mode` | 110 | 已实现 | 不适用于生产移动端 |
| `disable_debug_mode` | 111 | 已实现 | 不适用于生产移动端 |

### 设备、日志、投屏和录制

| RPC | 行号 | 状态 | iOS |
|---|---:|---|---|
| `get_android_devices` | 114-116 | 已实现 | 需 Agent |
| `get_device_tool_state` | 116 | 已实现 | 需 Agent |
| `get_android_log_apps` | 117 | 已实现 | 需 Agent |
| `get_android_log_records` | 118 | 已实现 | 需 Agent |
| `delete_android_log_records` | 119-120 | 已实现 | 需 Agent |
| `prepare_android_log_record_analysis` | 121-122 | 已实现 | 需 Agent + Backend |
| `start_android_screen_mirror` | 123 | 已实现 | 需 Agent，流协议需重做 |
| `get_android_screen_mirror_state` | 124 | 已实现 | 需 Agent；疑似未使用 |
| `stop_android_screen_mirror` | 125 | 已实现 | 需 Agent |
| `start_external_scrcpy` | 126-127 | 已实现 | 需 Agent |
| `get_external_scrcpy_state` | 128 | 已实现 | 需 Agent；疑似未使用，仅 mock 有调用 |
| `stop_external_scrcpy` | 129 | 已实现 | 需 Agent |
| `update_separate_screen_overlay` | 130-131 | 已实现 | 不适用移动端 |
| `toggle_android_screen_power` | 132 | 已实现 | 需 Agent |
| `start_android_log` | 133 | 已实现 | 需 Agent；疑似未使用 |
| `stop_android_log` | 134 | 已实现 | 需 Agent；疑似未使用 |
| `start_android_recording` | 135 | 已实现 | 需 Agent |
| `stop_android_recording` | 136 | 已实现 | 需 Agent |
| `start_android_monitor` | 137-139 | 已实现 | 需 Agent |
| `stop_android_monitor` | 139 | 已实现 | 需 Agent |
| `discard_android_monitor` | 140 | 已实现 | 需 Agent + Backend |
| `confirm_android_monitor_bug` | 141 | 已实现 | 需 Backend/禅道代理 |
| `keep_android_monitor` | 142 | 已实现 | 需 Agent + Backend |
| `submit_android_monitor_ai_analysis` | 143-147 | 已实现客户端流程 | 可复用业务语义，接口需 Backend 化 |
| `get_android_monitor_analysis` | 148-150 | 已实现客户端流程 | 可复用业务语义，接口需 Backend 化 |
| `confirm_android_monitor_analysis` | 150-152 | 已实现客户端流程 | 可复用业务语义，接口需 Backend 化 |
| `submit_android_log_record_ai_analysis` | 153-157 | 已实现客户端流程 | 可复用业务语义，接口需 Backend 化 |

### 文件、截图、剪贴板

| RPC | 行号 | 状态 | iOS |
|---|---:|---|---|
| `open_device_output_dir` | 158 | 已实现 | 不适用；需 Backend 文件列表 |
| `clear_device_cache` | 159 | 已实现 | 需 Agent |
| `open_monitor_frame` | 160 | 已实现 | 客户端预览需重做 |
| `open_submission_image` | 161 | 已实现 | 可用远端文件 URL 替代 |
| `get_clipboard_history` | 162 | 已实现 | 不可直接复用，受 iOS 剪贴板限制 |
| `copy_clipboard_item` | 163 | 已实现 | SwiftUI/Pasteboard 重写 |
| `clear_clipboard_history` | 164 | 已实现 | SwiftUI/Pasteboard 重写 |
| `take_screenshot` | 165 | 已实现 | 只能截取 App 自身内容，需重新定义 |
| `get_pending_screenshot` | 166 | 已实现 | 需客户端重写 |
| `get_screenshot_history` | 167 | 已实现 | 可保留业务模型，存储重写 |
| `get_screenshot_history_item` | 168 | 已实现 | 可保留业务模型，存储重写 |
| `delete_screenshot_history` | 169 | 已实现 | 可保留业务模型，存储重写 |
| `close_screenshot` | 170 | 已实现 | 不适用当前桌面窗口语义 |
| `save_screenshot` | 171 | 已实现 | Photos/文件导出重写 |
| `copy_screenshot` | 172 | 已实现 | Pasteboard 重写 |

### 窗口、启动器和反馈

| RPC | 行号 | 状态 | iOS |
|---|---:|---|---|
| `choose_screenshot_output_dir` | 87 | 已实现 | 使用 iOS 文件选择器重写 |
| `choose_submission_images` | 88 | 已实现 | 使用 Photos/PHPicker 重写 |
| `stage_submission_image` | 89-90 | 已实现 | 可保留业务语义，存储重写 |
| `get_submission_image_data` | 91 | 已实现 | 疑似未使用，改为远端文件读取 |
| `open_webview_dialog` | 92-93 | 已实现 | SwiftUI sheet 重写 |
| `get_webview_dialog_context` | 94 | 已实现 | 不适用 WebView2 |
| `close_webview_dialog` | 95-96 | 已实现 | SwiftUI sheet 重写 |
| `hide_webview_dialog` | 97-98 | 已实现 | SwiftUI sheet 重写 |
| `begin_webview_dialog_drag` | 99 | 已实现 | 不适用 |
| `resize_webview_dialog` | 100-101 | 已实现 | SwiftUI 布局重写 |
| `search_items` | 112 | 已实现 | Windows 启动器；疑似未使用 |
| `launch_item` | 113 | 已实现 | Windows 启动器；疑似未使用 |
| `set_startup` | 173 | 已实现 | iOS 不适用 |
| `open_url` | 174 | 已实现 | 可用系统 Browser/URL 跳转重写 |
| `notify_submission_feedback` | 175-176 | 已实现 | 可改为通知/状态事件 |
| `open_dingtalk_contact` | 177 | 已实现 | 通过 URL scheme 或 Backend 反馈重写 |
| `minimize_window` | 178 | 已实现 | 不适用 |
| `set_separate_screen_mode` | 179-180 | 已实现 | 不适用 |
| `toggle_fullscreen` | 181 | 已实现 | 不适用 |
| `close_window` | 182 | 已实现 | 不适用 |
| `quit_app` | 183 | 已实现 | 不适用；疑似未使用 |

## 4. 内部设备能力

| 能力 | 当前实现 | 依赖 | iOS |
|---|---|---|---|
| ADB 设备枚举 | 已实现 | Windows 工具链 | 需 Agent |
| logcat 采集和筛选 | 已实现 | ADB/logcat | 需 Agent |
| scrcpy 投屏和控制 | 已实现 | scrcpy/ADB | 需 Agent |
| FFmpeg/录屏 | 已实现 | 本地进程和文件 | 需 Agent |
| 设备输出目录和缓存 | 已实现 | Windows 文件系统 | 需 Agent |

## 5. WebSocket / SSE

生产代码未发现业务 WebSocket 或 SSE。测试探针通过 `http://127.0.0.1:<debugPort>/json/list` 获取 `webSocketDebuggerUrl`，再连接 WebView2 Chrome DevTools Protocol。这些是测试/调试通道，不是移动端业务接口。

目标架构需要新增 `/api/v1/events`，详见 `docs/api/websocket.md`，当前状态为未实现。

## 6. 缺失 API

建议新增的资源：`/api/v1/auth/*`、`/api/v1/projects/*`、`/api/v1/agents/*`、`/api/v1/devices/*`、`/api/v1/tasks/*`、`/api/v1/submissions/*`、`/api/v1/files/*`、`/api/v1/reports/*`、`/api/v1/zentao/*`、`/api/v1/events`。这些不是当前已实现接口，不能直接当作现有契约。

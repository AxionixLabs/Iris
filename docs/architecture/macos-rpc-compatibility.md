# DeskFlow 81 个 RPC 的 macOS 兼容性矩阵

- 评估日期：2026-11-17
- RPC 总数：81
- 唯一清单来源：`native-host/src/Host/ApiRouter.cs:77-183`
- 关联清单：`docs/api/api-inventory.md`、`docs/architecture/ios-api-availability-assessment.md`
- 本文只分析本地桌面 RPC，不把它们误认为远程 REST API。

## 判定规则

- **直接复用**：业务实现和 RPC 语义可以迁移到跨平台核心，当前没有直接的 Windows 宿主依赖；仍需放入可在 macOS 编译的现代 .NET 工程。
- **平台适配**：名称、参数意图和返回语义可以保留，但需要 macOS 路径、进程、工具、凭据、媒体、通知或 HTTP 配置。
- **必须重写**：当前 RPC 表达的是 WinForms/WebView2/Windows 桌面生命周期，macOS 应以 WKWebView、AppKit/SwiftUI 或 macOS 更新机制重新实现，或在 macOS 版本删除。

协议标记：`R` 是前端到本地 C# `ApiRouter` 的 WebView RPC；`R→W` 继续访问本地 Windows/桌面能力；`R→H` 由宿主调用外部 HTTP；`R→P` 访问跨平台业务核心或外部进程。当前没有正式 JSON Schema；参数和返回结构只记录源码能确认的内容。

## 1. 配置、禅道、窗口、工具、更新和调试

| # | RPC | 模块 | 源码位置 | 参数 / 返回（源码可确认） | 当前依赖与协议 | macOS 判定 | 适配建议 |
|---:|---|---|---|---|---|---|---|
| 1 | `get_config` | 配置 | `ApiRouter.cs:77,188-202` → `ConfigStore.Get` | 无参数；返回配置对象并装饰主题字段 | `R→W`；JSON 文件和平台路径 | 平台适配 | `IPlatformPaths` 注入；把窗口字段与业务配置分开 |
| 2 | `save_config` | 配置 | `ApiRouter.cs:78,204-300` → `ConfigStore.Update` | 一个配置 patch；返回配置/状态对象 | `R→W`；本地 JSON、路径和用户目录 | 平台适配 | 保留字段校验；使用 macOS Application Support/Caches |
| 3 | `get_zentao_config` | 禅道连接 | `ApiRouter.cs:79` → `ZentaoConfigService.Get`；`ZentaoConfigService.cs:33-61` | 无参数；返回 address、username、password 空值/has_password、message | `R→W`；当前 DPAPI 加密文件 | 平台适配 | 引入 `ISecretStore`，macOS Keychain；UI 不直接暴露 Token |
| 4 | `validate_zentao_config` | 禅道连接 | `ApiRouter.cs:80-81` → `ZentaoConfigService.Validate` | address、username、password；返回 ok/message 类状态 | `R→H`；禅道登录 HTTP | **直接复用** | 保留 HTTP 业务；把 HttpClient 和错误模型注入共享层 |
| 5 | `save_zentao_config` | 禅道连接 | `ApiRouter.cs:82-83` → `ZentaoConfigService.Save` | address、username、password；保存结果 | `R→W`；DPAPI + JSON | 平台适配 | 共享校验，macOS Keychain 保存秘密 |
| 6 | `check_zentao_session` | 禅道会话 | `ApiRouter.cs:84` → `ZentaoConfigService.CheckSession` | 无参数；返回 configured/status/username/message 等 | `R→H`；读取本地 Token 后调用禅道用户接口 | 平台适配 | `ISecretStore` + 可注入 HTTP；保留返回语义 |
| 7 | `reconnect_zentao_session` | 禅道会话 | `ApiRouter.cs:85` → `ZentaoConfigService.ReconnectSession` | 无参数；返回会话状态 | `R→H`；账号/密码、Token fallback、本地存储 | 平台适配 | 将凭据读取和登录流程解耦；Keychain 迁移旧配置 |
| 8 | `set_window_opacity` | 桌面窗口 | `ApiRouter.cs:86,335-339` → WinForms `MainForm` | 透明度值；返回 ok/message | `R→W`；WinForms/窗口句柄 | **必须重写** | macOS 使用宿主窗口透明度；业务核心不保留此 RPC |
| 9 | `choose_screenshot_output_dir` | 文件选择 | `ApiRouter.cs:87` → `MainForm.cs:1379` | 无参数；目录选择结果 | `R→W`；WinForms FolderBrowserDialog | **必须重写** | `IFileDialogService`；macOS `NSOpenPanel`/SwiftUI fileImporter |
| 10 | `choose_submission_images` | 附件选择 | `ApiRouter.cs:88` → `MainForm.cs:1411` | 无参数；文件列表/预览结果 | `R→W`；WinForms OpenFileDialog | **必须重写** | macOS 原生多选；返回资源描述而非 Windows 路径假设 |
| 11 | `stage_submission_image` | 附件暂存 | `ApiRouter.cs:89-90` → `MainForm.cs:1458` | data URL、建议文件名；返回暂存图片信息 | `R→W`；临时目录、System.Drawing | 平台适配 | `IImageProcessor` + `IPlatformPaths`；保留预览 DTO |
| 12 | `get_submission_image_data` | 附件读取 | `ApiRouter.cs:91` → `MainForm.cs:1501` | 图片路径/标识；返回图片数据 | `R→W`；本地文件和 data URL | 平台适配 | 使用受控资源 ID/临时文件，避免页面依赖 Windows 路径 |
| 13 | `open_webview_dialog` | Web 对话框 | `ApiRouter.cs:92-93` → `MainForm.cs:513` | type、context；返回 dialog id/状态 | `R→W`；WebView2 + WinForms Form | **必须重写** | `IWebViewHost`；macOS WKWebView sheet/window |
| 14 | `get_webview_dialog_context` | Web 对话框 | `ApiRouter.cs:94` → `MainForm.cs:549` | dialog id；返回 context | `R→W`；WebView2 对话框集合 | **必须重写** | 由 SwiftUI/宿主状态管理，移除 WinForms dialog id |
| 15 | `close_webview_dialog` | Web 对话框 | `ApiRouter.cs:95-96` → `MainForm.cs:559` | dialog id、结果字典；返回状态 | `R→W`；Form close + WebView2 disposal | **必须重写** | 以统一 bridge 回调或 SwiftUI dismiss 实现 |
| 16 | `hide_webview_dialog` | Web 对话框 | `ApiRouter.cs:97-98` → `MainForm.cs:583` | dialog id、progress；返回状态 | `R→W`；WinForms hide | **必须重写** | macOS sheet 状态控制；不保留窗口隐藏协议 |
| 17 | `begin_webview_dialog_drag` | Web 对话框 | `ApiRouter.cs:99` → `MainForm.cs:594` | dialog id；返回状态 | `R→W`；Win32 `ReleaseCapture/SendMessage` | **必须重写** | 使用 macOS 标题栏/窗口拖动能力 |
| 18 | `resize_webview_dialog` | Web 对话框 | `ApiRouter.cs:100-101` → `MainForm.cs:603` | dialog id、type；返回状态 | `R→W`；WinForms尺寸和DWM | **必须重写** | SwiftUI/AppKit layout；页面不直接调整原生窗口 |
| 19 | `get_environment_status` | 工具链 | `ApiRouter.cs:102` → `AndroidDeviceService.cs:335` | 无参数；ADB/AAPT/scrcpy/FFmpeg 可用状态和路径 | `R→W`；工具发现、文件系统 | 平台适配 | `IDeviceToolProvider` 的 macOS 实现 |
| 20 | `install_environment_tool` | 工具链 | `ApiRouter.cs:103` → `AndroidDeviceService.cs:358` | tool 名；返回安装状态 | `R→W`；Windows WinGet/安装进程 | 平台适配 | 采用内置签名工具或 macOS 安装器；不要复用 WinGet |
| 21 | `get_update_state` | PC 更新 | `ApiRouter.cs:104` → `UpdateService.GetState` | 无参数；更新状态对象 | `R→W`；Windows 更新目录/Updater | **必须重写** | macOS 更新器独立实现；首版可移除 |
| 22 | `check_for_update` | PC 更新 | `ApiRouter.cs:105` → `UpdateService.CheckForUpdate` | 读取 current/latest/downloadUrl/sha256/size/mandatory/releaseNotes | `R→H`；检查协议可跨平台，包目标是 Windows | 平台适配 | 保留检查 DTO，替换 macOS 发布清单和签名校验 |
| 23 | `download_update` | PC 更新 | `ApiRouter.cs:106` → `UpdateService.StartDownload` | 无参数/更新目标；返回下载状态 | `R→H→W`；Windows 本地缓存 | 平台适配 | `IUpdateProvider`；macOS `.app` 下载和校验 |
| 24 | `schedule_update` | PC 更新 | `ApiRouter.cs:107` → `MainForm.cs:1262` | 无参数；调度状态 | `R→W`；Windows updater/重启 | **必须重写** | macOS 更新流程独立，首版不纳入 |
| 25 | `apply_update` | PC 更新 | `ApiRouter.cs:108` → `MainForm.cs:1253` | 无参数；应用更新/重启状态 | `R→W`；替换 `DeskFlow.Native.exe` | **必须重写** | macOS 签名 `.app` 替换与重启；首版不纳入 |
| 26 | `set_debug_version` | 调试 | `ApiRouter.cs:109,308-316` | 版本字符串；返回配置状态 | `R→W`；本地调试配置 | 平台适配 | 共享调试配置；移除 Windows assembly 元数据写入假设 |
| 27 | `enable_debug_mode` | 调试 | `ApiRouter.cs:110,317-325` | 无参数；返回状态 | `R→W`；本地宿主调试开关 | 平台适配 | 共享 debug flag；不作为生产 macOS MVP |
| 28 | `disable_debug_mode` | 调试 | `ApiRouter.cs:111,326-333` | 无参数；返回状态 | `R→W`；本地宿主调试开关 | 平台适配 | 同上；保留跨平台配置语义 |
| 29 | `search_items` | 启动器 | `ApiRouter.cs:112` → `LauncherService.Search` | 查询字符串；返回启动项数组 | `R→W`；Windows Start Menu/文件根目录 | 平台适配 | 复用搜索逻辑，替换 `LauncherRoots` 和文件类型 |
| 30 | `launch_item` | 启动器 | `ApiRouter.cs:113` → `LauncherService.Launch` | target 路径/URL；返回 ok/message | `R→W`；Windows Shell/.lnk/.exe | 平台适配 | `IDesktopIntegration.OpenTarget` 用 `open`/NSWorkspace |

## 2. 设备、日志、投屏、录制和监控

| # | RPC | 模块 | 源码位置 | 参数 / 返回（源码可确认） | 当前依赖与协议 | macOS 判定 | 适配建议 |
|---:|---|---|---|---|---|---|---|
| 31 | `get_android_devices` | 设备发现 | `ApiRouter.cs:114-115` → `AndroidDeviceService.GetDevices:108` | selectedSerial、forceDetails；返回设备集合 | `R→P`；ADB 命令和本地缓存 | 平台适配 | 替换 ADB 路径和进程监督，保留设备 DTO |
| 32 | `get_device_tool_state` | 工具状态 | `ApiRouter.cs:116` → `AndroidDeviceService.GetState:298` | 无参数；返回设备工具/运行任务状态 | `R→W`；工具路径、进程、输出目录 | 平台适配 | 共享状态模型，macOS provider 提供路径 |
| 33 | `get_android_log_apps` | 日志采集 | `ApiRouter.cs:117,341-367` | serial；返回应用列表 | `R→P`；ADB shell/package 查询 | **直接复用** | 迁移共享 ADB 命令层，仅替换工具发现 |
| 34 | `get_android_log_records` | 日志记录 | `ApiRouter.cs:118` → `AndroidDeviceService.GetLogRecords:440` | serial；返回日志记录集合 | `R→W`；本地 output/cache 路径 | 平台适配 | 路径 provider；保留记录和过滤逻辑 |
| 35 | `delete_android_log_records` | 日志管理 | `ApiRouter.cs:119-120` → `AndroidDeviceService.DeleteLogRecords:445` | serial、recordIds；删除结果 | `R→W`；本地文件删除 | 平台适配 | `IPlatformPaths` + 审计/错误处理 |
| 36 | `prepare_android_log_record_analysis` | 分析准备 | `ApiRouter.cs:121-122` → `AndroidDeviceService.PrepareLogRecordAnalysis:450` | serial、recordId；返回待提交数据 | `R→W`；日志文件和附件打包 | 平台适配 | 复用附件分类；资源路径改为临时资源 |
| 37 | `start_android_screen_mirror` | 投屏 | `ApiRouter.cs:123` → `MainForm.cs:1305` | serial；返回 mirror state | `R→W`；scrcpy stream + WinForms显示 | 平台适配 | 设备流逻辑共享，macOS 窗口/渲染器重写 |
| 38 | `get_android_screen_mirror_state` | 投屏 | `ApiRouter.cs:124` → `MainForm.cs:1331` | serial；返回 state | `R→W`；MainForm session 状态 | 平台适配 | 将状态移至共享 session manager |
| 39 | `stop_android_screen_mirror` | 投屏 | `ApiRouter.cs:125` → `MainForm.cs:1336` | serial；返回停止状态 | `R→W`；scrcpy session + 窗口释放 | 平台适配 | 共享设备会话，macOS host 负责渲染/关闭 |
| 40 | `start_external_scrcpy` | 投屏 | `ApiRouter.cs:126-127` → `AndroidDeviceService.StartExternalScrcpy:534` | serial、deviceName；返回进程状态 | `R→W`；外部 scrcpy 进程和窗口 | 平台适配 | macOS 进程启动、窗口标题和进程组 |
| 41 | `get_external_scrcpy_state` | 投屏 | `ApiRouter.cs:128` → `AndroidDeviceService.GetExternalScrcpyState:570` | 无参数；active/pid/message 等 | `R→W`；Process 状态 | 平台适配 | `IProcessSupervisor` 的 macOS 实现 |
| 42 | `stop_external_scrcpy` | 投屏 | `ApiRouter.cs:129` → `AndroidDeviceService.StopExternalScrcpy:584` | 无参数；停止结果 | `R→W`；进程终止 | 平台适配 | 使用进程组终止，保留状态 DTO |
| 43 | `update_separate_screen_overlay` | 投屏桌面 UI | `ApiRouter.cs:130-131` → `MainForm` | serial、位置/显示参数；返回 overlay 状态 | `R→W`；WinForms 多窗口/显示器 | **必须重写** | macOS 原生播放器布局；不下沉到设备核心 |
| 44 | `toggle_android_screen_power` | 设备控制 | `ApiRouter.cs:132` → `AndroidDeviceService.ToggleMirrorPower:666` | serial；返回 ADB 控制结果 | `R→P`；ADB input/keyevent | **直接复用** | 共享命令层；仅替换 ADB provider |
| 45 | `start_android_log` | 日志采集 | `ApiRouter.cs:133` → `AndroidDeviceService.StartLog:714` | serial、targetPackage；返回日志任务状态 | `R→W`；ADB/logcat Process、文件 | 平台适配 | macOS process group + output path |
| 46 | `stop_android_log` | 日志采集 | `ApiRouter.cs:134` → `AndroidDeviceService.StopLog:786` | 无参数；返回日志文件状态 | `R→W`；Process/文件 | 平台适配 | 共享停止协议；平台 supervisor 清理 |
| 47 | `start_android_recording` | 录屏 | `ApiRouter.cs:135` → `MainForm.cs:1341` | serial；返回录制状态 | `R→W`；scrcpy/FFmpeg/WinForms | 平台适配 | 录制核心共享，媒体和临时目录适配 |
| 48 | `stop_android_recording` | 录屏 | `ApiRouter.cs:136` → `MainForm.cs:1346` | 无参数；返回附件/状态 | `R→W`；FFmpeg、文件和窗口 | 平台适配 | `IMediaProcessor` + macOS 文件权限 |
| 49 | `start_android_monitor` | 监控任务 | `ApiRouter.cs:137-138` → `AndroidDeviceService.StartMonitor:398` | serial、deviceName、packages；返回 monitor state | `R→W`；ADB/logcat/录屏/本地进程 | 平台适配 | 共享任务状态；平台执行器注入 |
| 50 | `stop_android_monitor` | 监控任务 | `ApiRouter.cs:139` → `AndroidDeviceService.StopMonitor:413` | 无参数；返回停止状态 | `R→W`；后台进程和文件 | 平台适配 | 共享任务控制，macOS 负责进程清理 |
| 51 | `discard_android_monitor` | 监控任务 | `ApiRouter.cs:140` → `AndroidDeviceService.DiscardMonitor:414` | sessionId；返回清理结果 | `R→W`；本地监控目录 | 平台适配 | 路径 provider；共享数据清理 |
| 52 | `confirm_android_monitor_bug` | 缺陷确认 | `ApiRouter.cs:141` → `AndroidDeviceService.ConfirmMonitorBug:415` | sessionId；返回确认结果 | `R→W`；监控记录/禅道上下文 | 平台适配 | 业务动作共享；凭据由 `ISecretStore` 提供 |
| 53 | `keep_android_monitor` | 监控任务 | `ApiRouter.cs:142` → `AndroidDeviceService.KeepMonitor:416` | sessionId；返回保留结果 | `R→W`；本地会话/文件 | 平台适配 | 路径和持久化 provider |
| 54 | `submit_android_monitor_ai_analysis` | AI 分析 | `ApiRouter.cs:143-147` → `AndroidDeviceService.SubmitMonitorAiAnalysis:417` → `PhoneMonitorService` | sessionId、缺陷秒数、radius、revision、prompt、source、device、attachments 等 | `R→H`；multipart `/submissions`，携带禅道 Token | 平台适配 | 保留 HTTP/附件协议；路径与 Token 注入 |
| 55 | `get_android_monitor_analysis` | AI 分析 | `ApiRouter.cs:148-149` → `AndroidDeviceService.GetMonitorAnalysis:427` → `PhoneMonitorService.GetAnalysisStatus` | submissionId、endpoint；返回分析状态/结果 | `R→H`；GET `/submissions/{id}` | **直接复用** | 共享 HTTP 状态读取；部署时只需验证端点配置 |
| 56 | `confirm_android_monitor_analysis` | AI 分析确认 | `ApiRouter.cs:150-152` → `AndroidDeviceService.ConfirmMonitorAnalysis:432` | submissionId、action、requestId、revision、remark、endpoint；返回确认结果 | `R→H`；POST confirm，Token/幂等语义待验证 | 平台适配 | 共享业务；Secret store 与 endpoint 注入 |
| 57 | `submit_android_log_record_ai_analysis` | 日志 AI 分析 | `ApiRouter.cs:153-157` → `AndroidDeviceService.SubmitLogRecordAiAnalysis:455` | serial、recordId、时间/revision/prompt/附件等 | `R→H`；multipart `/submissions` | 平台适配 | 共享提交器；文件资源和 Token 适配 |
| 58 | `open_device_output_dir` | 文件 | `ApiRouter.cs:158` → `AndroidDeviceService.OpenOutputDirectory:963` | 无参数；返回打开结果 | `R→W`；Windows Shell/目录 | **必须重写** | macOS `NSWorkspace.open`；可改为显示文件列表 |
| 59 | `clear_device_cache` | 文件缓存 | `ApiRouter.cs:159` → `AndroidDeviceService.ClearDeviceToolCache:974` | 无参数；返回清理状态 | `R→W`；本地工具/缓存目录 | 平台适配 | 保留清理业务，使用 macOS cache 路径 |

## 3. 文件、截图和剪贴板

| # | RPC | 模块 | 源码位置 | 参数 / 返回（源码可确认） | 当前依赖与协议 | macOS 判定 | 适配建议 |
|---:|---|---|---|---|---|---|---|
| 60 | `open_monitor_frame` | 监控帧 | `ApiRouter.cs:160,550-580` | data URL、second；写 PNG 后返回 path | `R→W`；System.Drawing/文件/系统查看器 | **必须重写** | iOS/SwiftUI 或 macOS 原生预览；桌面版用 `NSWorkspace` |
| 61 | `open_submission_image` | 提交图片 | `ApiRouter.cs:161,527-547` | 图片路径；校验 PNG/JPG 后打开 | `R→W`；System.Drawing + Shell | **必须重写** | macOS Quick Look/NSWorkspace；共享层只做格式校验 |
| 62 | `get_clipboard_history` | 剪贴板 | `ApiRouter.cs:162` → `ClipboardService.Search:69` | query；返回历史数组 | `R→W`；WinForms Clipboard/Win32 序列号 | **必须重写** | 建 `IClipboardProvider`；macOS NSPasteboard 权限和历史策略不同 |
| 63 | `copy_clipboard_item` | 剪贴板 | `ApiRouter.cs:163` → `ClipboardService.Copy:88` | itemId；返回复制结果 | `R→W`；Windows Clipboard | **必须重写** | macOS NSPasteboard；不承诺跨平台共享历史 |
| 64 | `clear_clipboard_history` | 剪贴板 | `ApiRouter.cs:164` → `ClipboardService.Clear:114` | 无参数；返回清理结果 | `R→W`；本地历史文件/剪贴板 | **必须重写** | macOS 原生剪贴板与历史存储重新定义 |
| 65 | `take_screenshot` | 桌面截图 | `ApiRouter.cs:165` → `MainForm.CaptureScreenshot:894` | notify bool 固定为 true；返回截图状态/数据 | `R→W`；System.Drawing、全局桌面捕获、权限 | **必须重写** | ScreenCaptureKit/系统授权；首版可删除全局截图 |
| 66 | `get_pending_screenshot` | 截图草稿 | `ApiRouter.cs:166` → `MainForm.GetPendingScreenshot:945` | 无参数；返回待处理截图 | `R→W`；宿主临时文件 | 平台适配 | 共享草稿 DTO；路径由 `IPlatformPaths` 提供 |
| 67 | `get_screenshot_history` | 截图历史 | `ApiRouter.cs:167` → `ScreenshotService.GetHistory:69` | 无参数；返回历史集合 | `R→W`；JSON/图片文件和 System.Drawing 预览 | 平台适配 | `IImageProcessor` + macOS 数据目录 |
| 68 | `get_screenshot_history_item` | 截图历史 | `ApiRouter.cs:168` → `ScreenshotService.GetHistoryItem:74` | itemId；返回详情/预览数据 | `R→W`；图片文件 | 平台适配 | 资源 ID + data URL/临时 URL |
| 69 | `delete_screenshot_history` | 截图历史 | `ApiRouter.cs:169` → `ScreenshotService.DeleteHistory:97` | itemId；返回删除结果 | `R→W`；文件删除 | 平台适配 | 共享历史业务，路径由 provider 管理 |
| 70 | `close_screenshot` | 截图窗口 | `ApiRouter.cs:170` → `MainForm.CloseScreenshot:950` | force bool；返回状态 | `R→W`；WinForms overlay/window | **必须重写** | SwiftUI/AppKit 页面 dismiss |
| 71 | `save_screenshot` | 截图导出 | `ApiRouter.cs:171` → `ScreenshotService.SaveImageData:164` | data URL；返回保存结果/path | `R→W`；System.Drawing 和 Windows 图片目录 | 平台适配 | `IFileDialogService` + `IImageProcessor` |
| 72 | `copy_screenshot` | 截图复制 | `ApiRouter.cs:172,469-490` | data URL/图片参数；返回复制状态 | `R→W`；WinForms Clipboard/System.Drawing | **必须重写** | NSPasteboard；共享层只处理图片数据 |

## 4. 桌面集成、反馈和窗口生命周期

| # | RPC | 模块 | 源码位置 | 参数 / 返回（源码可确认） | 当前依赖与协议 | macOS 判定 | 适配建议 |
|---:|---|---|---|---|---|---|---|
| 73 | `set_startup` | 启动项 | `ApiRouter.cs:173,492-501` → `IDesktopIntegration.SetStartupEnabled` | enabled bool；返回 ok/enabled | `R→W`；Windows Registry Run | 平台适配 | macOS Login Items/SMAppService；保留意图接口 |
| 74 | `open_url` | 外部链接 | `ApiRouter.cs:174,503-513` → `IDesktopIntegration.OpenTarget` | http/https URL；返回 ok | `R→W`；Windows Shell/cmd | 平台适配 | macOS `NSWorkspace.open` 或宿主 openURL |
| 75 | `notify_submission_feedback` | 提交反馈 | `ApiRouter.cs:175-176` → `MainForm.NotifySubmissionFeedback:714` | submissionId、key、title、message、url 等 | `R→W`；Windows Toast/宿主回调 | 平台适配 | `IDesktopNotificationService` 的 macOS 实现 |
| 76 | `open_dingtalk_contact` | 外部集成 | `ApiRouter.cs:177,515-525` | 受白名单 URL；返回 ok | `R→W`；cmd.exe custom URI | 平台适配 | macOS URL scheme/NSWorkspace；保留白名单 |
| 77 | `minimize_window` | 桌面窗口 | `ApiRouter.cs:178` → `MainForm.MinimizeDeskFlow:990` | 无参数；ok | `R→W`；WinForms window state | **必须重写** | AppKit window miniaturize；宿主私有实现 |
| 78 | `set_separate_screen_mode` | 多屏窗口 | `ApiRouter.cs:179-180` → `MainForm.SetSeparateScreenMode:1039-1044` | enabled + 多个显示/尺寸参数；返回状态 | `R→W`；WinForms 多窗口和显示器 | **必须重写** | macOS 原生窗口/显示器布局；首版可删除 |
| 79 | `toggle_fullscreen` | 桌面窗口 | `ApiRouter.cs:181` → `MainForm.ToggleFullscreen:1267` | 无参数；返回全屏状态 | `R→W`；WinForms/DWM | **必须重写** | AppKit fullScreen；不进入业务核心 |
| 80 | `close_window` | 桌面窗口 | `ApiRouter.cs:182` → `MainForm.HideDeskFlow:967` | 无参数；ok | `R→W`；WinForms hide | **必须重写** | macOS window close/hide；统一 bridge 仅保留桌面宿主命令 |
| 81 | `quit_app` | 应用生命周期 | `ApiRouter.cs:183` → `MainForm.QuitApplication:1945` | 无参数；ok | `R→W`；WinForms application exit | **必须重写** | AppKit application terminate；共享层不感知 |

## 5. 数量校验和分组

| 分类 | RPC 数量 | 校验结果 |
|---|---:|---|
| 直接复用 | 4 | `validate_zentao_config`、`get_android_log_apps`、`toggle_android_screen_power`、`get_android_monitor_analysis` |
| 平台适配 | 50 | 业务语义保留，替换平台 provider 或运行时宿主 |
| 必须重写 | 27 | 窗口、WebView、文件选择、桌面截图/剪贴板、更新和桌面生命周期 |
| 合计 | **81** | 与 `ApiRouter.cs` 的 81 个 `case` 一一对应 |

按 RPC 编号连续覆盖：第 1-30 行覆盖配置和桌面基础能力；第 31-59 行覆盖设备、日志、投屏、录制和监控；第 60-72 行覆盖文件、截图和剪贴板；第 73-81 行覆盖桌面集成、反馈和窗口生命周期。没有新增编号、重复编号或遗漏编号。

## 6. 与未来 Backend 的边界

这些 RPC 在本地 macOS 客户端中不需要新增 Backend 才能继续工作。需要新增的是跨平台抽象和 macOS provider。未来 iOS/远程控制再将设备类 RPC 映射为 Agent 任务、文件资源和状态 API；不能把当前 WinForms 窗口 RPC 原样暴露到远程 Backend。

当前仅有的外部 HTTP 仍应按 `docs/api/api-inventory.md` 处理：`/submissions`、禅道 API 和 PC 更新接口的生产可达性、TLS、认证、幂等和错误 schema 需要单独确认，但这是统一 Backend 的后续边界，不是 macOS 本地宿主必须先完成的重构。

# DeskFlow Windows/macOS 兼容性评估

- 评估日期：2026-11-17
- 评估范围：当前仓库源码、后台 API 审计文档、iOS 接口可用性评估文档
- 本阶段限制：只分析源码并更新 `docs/architecture/`；未修改业务源码，未创建客户端工程，未安装依赖
- 结论：**B. 可以通过业务抽离和平台适配实现 macOS 兼容，不需要大规模后台重构。**

## 1. 结论和边界

当前 DeskFlow 不能直接把现有 Windows 构建产物拿到 macOS 编译运行，因此不属于 A。`native-host/build.ps1` 直接调用 Windows 路径下的 .NET Framework `csc.exe`，以 `winexe/x64` 编译，引用 `System.Windows.Forms`、Windows Runtime metadata、WebView2 WinForms assemblies，并复制 `WebView2Loader.dll`。当前宿主还有 `user32.dll`、`dwmapi.dll`、`kernel32.dll`、注册表、Windows Toast、WinForms 窗口和 DPAPI 依赖。

但这不等于需要重写后台。当前仓库没有独立 Backend 服务；81 个 RPC 是 React 页面通过 `window.deskflowNative.api` 发给本地 C# 宿主的进程内桥接。ADB、logcat、scrcpy、FFmpeg、日志解析、提交分析 HTTP、禅道 HTTP 和多数 JSON 业务处理没有绑定 Windows 协议。只要把业务核心与宿主分开，并为 macOS 替换窗口、WebView、路径、进程监督、工具发现、凭据、通知、截图和更新实现，就可以保留现有 UI 语义和主要业务流程。

本报告中的“无需大规模后台重构”指不要求把现有本地桌面能力改成远程 Backend，也不要求首期改变 `/submissions` 或禅道服务端。它仍需要一次中等规模的桌面宿主迁移和构建工程迁移。

## 2. 证据和判定口径

主要证据：

- `native-host/build.ps1:77-104`：Windows .NET Framework 编译、WinForms/System.Drawing/Windows Runtime/WebView2 引用。
- `native-host/src/Host/ApiRouter.cs:72-184`：81 个 RPC 的集中分发；构造函数直接依赖 `MainForm`、设备服务、更新服务和桌面服务。
- `native-host/src/Host/MainForm.cs`、`WebViewDialogForm.cs`、`SeparateModeFloatingForm.cs`：WinForms 窗口、WebView2 生命周期、窗口动画、截图覆盖层和多窗口行为。
- `native-host/src/Platform/Abstractions/PlatformContracts.cs`：已有路径、桌面集成、快捷键、工具发现、进程监督和通知抽象。
- `native-host/src/Platform/Windows/`：现有 Windows 实现，包括注册表启动项、WinGet、Job Object、Windows Toast 和 Windows 路径。
- `native-host/src/Devices/AndroidDeviceService.cs`、`PhoneMonitorService.cs`、`ExternalScrcpySession.cs`、`ScrcpyStreamSession.cs`：设备工具、子进程、日志、投屏、录制和分析提交业务。
- `native-host/src/Services/ZentaoConfigService.cs`、`ScreenshotService.cs`、`ClipboardService.cs`、`UpdateService.cs`：凭据、媒体、剪贴板和更新的 Windows 依赖。
- `frontend/src/platform/nativeApi.ts`、`browserMock.ts`：前端通过 `window.deskflowNative.api` 使用动态 RPC，且已有浏览器 mock。
- `docs/macos-migration-progress.md`：已有平台边界的迁移状态和未完成事项。

本报告采用三个严格类别：

| 类别 | 含义 |
|---|---|
| 直接复用 | RPC 的业务协议和实现逻辑可以迁移到跨平台核心，当前源码没有直接命中 macOS 专属实现；仍需放入新的可编译工程并通过依赖注入接入宿主。 |
| 平台适配 | RPC 名称、业务语义和大部分返回结构可以保留，但实现依赖路径、进程、凭据、工具发现、HTTP 端点、文件或系统集成，需要 macOS provider。 |
| 必须重写 | RPC 本身表达 WinForms/WebView2/Windows 桌面生命周期，macOS 没有同一执行语义；应由 macOS 原生宿主或 SwiftUI/AppKit 生命周期取代，部分接口可以在 macOS 产品中移除。 |

## 3. 整体兼容性判断

| 层 | 当前实现 | macOS 判断 | 处理方式 |
|---|---|---|---|
| C# 构建 | Windows .NET Framework 脚本编译，无 `.csproj`/`.sln` | 不能直接编译 | 新建现代 .NET SDK 工程或等价跨平台构建工程；先迁移共享源码和测试，不改 Windows 行为 |
| 业务核心 | 设备、日志、分析、禅道、配置逻辑集中在 C# 类中 | 大部分可保留 | 将默认 `new WindowsPlatformServices()` 和 UI 回调改为注入接口 |
| 桌面宿主 | WinForms `MainForm`、多个 `Form`、WebView2 | 不能直接运行 | 建立 `IWebViewHost`、`IWindowHost`、`IFileDialogService` 等边界；macOS 用 WKWebView + AppKit/SwiftUI 宿主 |
| 前端 | React + TypeScript + Vite；RPC 为动态 API | 页面和交互大部分可保留 | 保持 RPC 名称和 DTO；将 WebView bridge 统一为异步 JSON 消息 |
| 设备工具 | ADB、logcat、scrcpy、FFmpeg 通过外部进程工作 | 协议和命令大体可保留，工具路径/权限/进程组需替换 | `MacPlatformServices`、macOS 工具目录和进程组监督；设备能力仍留在桌面端 |
| 禅道 | HTTP API + 本地 DPAPI 文件 | HTTP 业务可保留，安全存储需换 | `ISecretStore`；macOS 使用 Keychain；不要让 UI 直接管理长期 Token |
| 更新 | Windows 包下载、目录替换、Updater.exe | 当前实现不可用 | macOS `.app`、签名、公证和发布渠道单独实现，保留更新检查 DTO |
| 后台/API | 没有统一 Backend；只有客户端观察到的提交/禅道/更新 HTTP | 不需要为本地 macOS 首期重构成远程 Backend | 保持本地宿主边界；未来 iOS 继续沿用已有独立 Backend 改造方案 |

## 4. C# 跨平台兼容性

### 4.1 可以保留的核心

`AndroidDeviceService` 已把设备工具查找、进程监督、桌面集成通过 `IPlatformServices` 注入，构造函数在 `AndroidDeviceService.cs:80-97` 接收平台服务。ADB 命令、logcat 解析、scrcpy TCP 控制协议、监控记录、附件分类、提交分析的 HTTP multipart 逻辑主要是标准 `System.Diagnostics`、文件流、正则、TCP 和 HTTP。`PhoneMonitorService` 的提交字段、附件角色、日志清理和分析状态也与操作系统窗口无关。

`JsonStore` 的 JSON 合并和配置读写逻辑可以保留，但默认构造函数仍然实例化 `WindowsPlatformPaths`，所以必须把路径提供者变成构造依赖。`LauncherService` 的搜索逻辑可保留，根目录、可启动文件判断和打开目标由 `IDesktopIntegration` 提供。

### 4.2 必须建立的跨平台边界

现有 `PlatformContracts.cs` 已覆盖路径、桌面集成、快捷键、工具发现、进程监督和通知，但还不足以隔离所有 UI 和媒体能力。macOS 迁移前至少应新增或重划分以下接口：

- `IWebViewHost` / `IWebMessageBridge`：隐藏 WebView2 与 WKWebView 的消息和资源加载差异。
- `IWindowHost`：透明度、全屏、最小化、显示器布局、窗口拖动、焦点和关闭行为。
- `IFileDialogService`：文件夹、图片和多文件选择。
- `IClipboardProvider`：剪贴板读取、写入、历史和变化通知。
- `IScreenCaptureProvider`：桌面截图和系统授权状态。
- `IImageProcessor` / `IMediaProcessor`：替代 `System.Drawing` 和 Windows Media 特定路径。
- `ISecretStore`：Windows DPAPI 与 macOS Keychain 的共同接口。
- `IProcessSupervisor` 的进程组语义：Windows Job Object 与 macOS process group/termination tree。
- `IUpdateProvider`：保留检查 DTO，分离 Windows 更新包替换和 macOS `.app` 更新。

现有 `IDesktopIntegration`、`IGlobalHotkeyService` 还带有 Windows 形状：全局快捷键使用 `IntPtr windowHandle`，启动项直接访问注册表，URL 自定义 scheme 通过 `cmd.exe`。这些接口的抽象层应先改成平台无关意图，Windows 端再通过 adapter 保持原行为。

### 4.3 当前必须重写或替换的实现

- `native-host/src/Host/*.cs`：WinForms `Form`、`System.Drawing`、WebView2、DWM、`user32` 调用不能直接移植。
- `WindowsProcessSupervisor.cs`：依赖 `kernel32.dll` Job Object；macOS 应使用进程组或现代 .NET 的跨平台进程管理。
- `WindowsDeviceToolProvider.cs`：依赖 `.exe`、Windows 用户目录、WinGet Links 和 WinGet 安装包；macOS 需要内置工具或明确的安装策略。
- `WindowsDesktopIntegration.cs`：依赖 `Microsoft.Win32.Registry`、`cmd.exe start`、`.lnk/.url/.exe/.bat/.cmd/.ps1`。
- `WindowsDesktopNotificationService.cs`：依赖 Windows Runtime、Toast XML、COM 和注册表。
- `ZentaoConfigService.cs:313-322`：使用 Windows DPAPI；macOS 需要 Keychain。
- `ScreenshotService.cs`、`ClipboardService.cs`、`MainForm.CaptureScreenshot`：使用 System.Drawing、WinForms Clipboard、Windows 全局屏幕 API；应接入 macOS 原生实现或跨平台媒体库。
- `UpdateService.cs`：验证和替换 `DeskFlow.Native.exe`、`DeskFlow.Updater.exe` 及 Windows 目录结构；macOS 需要 `.app`、签名、公证和替换/重启流程。

## 5. WebView 和前端复用

前端入口明确依赖 `window.deskflowNative.api`，`waitForApi()` 只等待 `get_config`，并监听 `deskflowready` 事件。React 业务代码没有直接引用 WebView2 类型；`browserMock.ts` 已经提供了大量 RPC 的浏览器演示实现。这说明页面和业务交互可以优先保留。

当前需要替换的是桥接层：

1. Windows WebView2 和 macOS WKWebView 都注入同一套 `deskflowNative.api` 外观。
2. 统一消息包使用 `{ id, method, args }` 和 `{ id, ok, result, error }`，宿主只负责转发，业务对象由共享 C# 核心处理。
3. 事件使用独立的 `{ event, payload }` 通道，避免把截图、设备状态和通知塞进一次 RPC 返回。
4. 本地资源、文件路径和 `data:` 图片不再由页面假设为 Windows 路径；页面接收资源 ID、临时 URL 或 data URL。
5. 仅把桌面窗口动作映射到桌面宿主；React 页面本身不再承担 WinForms 对话框 ID、拖动和窗口尺寸协议。

WKWebView 可以承载现有静态 React 资源，但宿主资源加载、JS 注入、消息回调、文件导入和多窗口行为都需要新实现。页面能否“直接运行”与宿主能否直接复用是两个问题：前者大体可以，后者不能。

## 6. 设备和工具兼容性

### ADB / logcat

`AndroidDeviceService` 通过 `ProcessStartInfo` 启动 ADB，读取标准输出/错误并设置超时；命令参数、设备序列号和 logcat 过滤逻辑是跨平台的。macOS 需要替换 `FindAdb`、工具目录、权限提示和进程组清理。USB 调试授权仍由 Android/macOS 系统和设备状态决定，不能由 C# 业务层假设成功。

### scrcpy / 投屏

`ExternalScrcpySession` 启动外部 scrcpy 进程；`ScrcpyStreamSession` 负责 server 推送、TCP video/control socket、触控和电源控制。scrcpy 的 Android 协议部分可以复用，但外部窗口归属、进程监督、显示器布局、窗口叠加和输入焦点必须由 macOS 宿主实现。`update_separate_screen_overlay` 是桌面窗口能力，不应下沉到设备 Agent。

### FFmpeg / 录屏

录屏业务负责选择 FFmpeg、处理远端录屏文件、复制/裁剪/封装和本地输出。FFmpeg 命令语义可复用，但二进制路径、文件权限、临时目录、进程终止和沙盒/隐私授权需要 macOS 实现。首个 macOS MVP 应先支持设备日志和提交分析，再把投屏和录屏纳入独立验收。

### 工具安装与权限

当前 `install_environment_tool` 依赖 Windows 安装器和 WinGet 语义。macOS 不应直接复刻 WinGet；建议采用“随应用分发已验证工具 + 首次启动检查 + 用户明确授权/安装”的策略。若允许 Homebrew，只能作为可选发现路径，不能把 Homebrew 作为运行时必需条件。

## 7. 禅道和业务集成

禅道登录、Token fallback、用户查询和提交分析 HTTP 本身可以保留业务语义，当前实现位置是 `ZentaoConfigService.cs` 和 `PhoneMonitorService.cs:2080` 附近。问题在于：

- 本地配置使用 DPAPI，macOS 不能复用。
- Token 与提交分析的认证语义来自现有客户端行为，服务端没有在本仓库提供正式 schema。
- `reconnect_zentao_session` 依赖本地保存的账号/密码和 Token。
- `/submissions` 当前在固定本机/局域网地址之间选择，不是统一的跨平台 API Gateway。

因此 macOS 本地客户端可以继续由宿主管理禅道会话，并通过 Keychain 保存秘密；首期不必强制引入独立 Backend。未来 iOS 的统一 Backend 仍应代理禅道账号和 Token，避免移动端直接保存长期凭据。

## 8. 可复用范围和主要风险

严格按当前源码分类的 81 个 RPC：

| 分类 | 数量 | 含义 |
|---|---:|---|
| 直接复用 | 4 | `validate_zentao_config`、`get_android_log_apps`、`get_android_monitor_analysis`、`toggle_android_screen_power` 的核心逻辑和协议可迁移；仍需现代 .NET 工程和依赖注入。 |
| 平台适配 | 50 | 业务语义可以保留，但需要 macOS 路径、进程、工具、存储、HTTP、通知或媒体实现。 |
| 必须重写 | 27 | WebView2/WinForms/Windows 窗口、更新、桌面截图/剪贴板和桌面生命周期等能力要由 macOS 宿主重写或移除。 |
| 合计 | **81** | 由 `ApiRouter.cs:77-183` 的全部 case 覆盖。 |

主要风险：

1. C# 工程迁移风险：当前没有 SDK 风格工程，不能用现有 Windows 脚本证明现代 .NET/macOS 编译成功。
2. 宿主重构风险：`ApiRouter` 直接持有 `MainForm`，业务调用和窗口动作没有完整隔离；抽离不当会影响 Windows。
3. 媒体风险：System.Drawing、Windows Media 和全局截图的行为差异比普通 HTTP/文件逻辑大。
4. 设备进程风险：ADB、scrcpy、FFmpeg 的退出、权限和进程树在 macOS 上需要真实设备回归。
5. 凭据风险：DPAPI 到 Keychain 迁移必须处理旧配置、Token 失效、锁屏和 Keychain 拒绝。
6. 更新风险：macOS 签名、公证、应用替换和重启不能沿用 Windows Updater。
7. Windows 回归风险：如果直接改写共享类的默认构造和 RPC 返回，可能破坏现有 Windows 逻辑；应先保留 Windows adapter 和契约测试。

## 9. 最小可运行版本

macOS 第一版建议范围：

- React 主界面通过 WKWebView 加载并完成统一 RPC bridge。
- 配置读取/保存，主题和业务偏好。
- 禅道配置验证、会话检查和 Keychain 保存。
- ADB 工具检测、设备发现、应用列表和日志采集。
- 日志记录查看、删除、准备分析。
- 提交日志/截图附件到现有分析服务，查询分析结果，确认创建缺陷或重新分析。
- 本地日志、错误提示和最基本的 macOS 文件选择。
- `open_url`、通知、退出、最小化等由 macOS 宿主提供最小实现。

首版暂不纳入：分离 scrcpy 窗口、多窗口投屏叠加、全局桌面截图、完整剪贴板历史、自动更新、自定义全局快捷键、Windows 启动器语义和所有 Windows 调试/更新 RPC。

## 10. 推荐路线

先做“共享业务核心 + 两个桌面宿主”，再考虑远程 Backend：

```text
React UI
  -> 统一 Native Bridge（Windows WebView2 / macOS WKWebView）
  -> C# RPC Facade
  -> 跨平台业务核心
  -> Platform Contracts
       -> Windows adapters（保持现有行为）
       -> macOS adapters（路径、进程、Keychain、媒体、窗口）
  -> ADB / logcat / scrcpy / FFmpeg / 禅道 / 分析 HTTP
```

这条路线最大化复用现有前端、C# 设备逻辑、禅道集成和测试工具，同时把未来 iOS Backend 边界保持在远程身份、项目权限、Agent 注册、文件对象和任务状态，不把桌面窗口 RPC 伪装成远程 API。

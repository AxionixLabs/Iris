# DeskFlow macOS 跨平台架构方案

- 评估日期：2026-11-17
- 目标：在保持 Windows 现有运行逻辑的前提下，抽离业务核心并增加 macOS 原生桌面宿主
- 约束：本文只提出架构和迁移边界，不创建客户端工程，不修改业务源码

## 1. 推荐架构

推荐采用“React UI + 统一 Bridge + 跨平台 C# 业务核心 + 两套桌面宿主/平台适配”的路线：

```text
React + TypeScript + Vite
        │
        │ window.deskflowNative.api / deskflowNative.events
        ▼
统一 Native Bridge 契约
        │
        ├── Windows：WebView2 + WinForms MainForm（保持现有行为）
        └── macOS：WKWebView + AppKit/Swift 宿主
                         │
                         │ 本地 IPC 或宿主托管的 C# worker
                         ▼
跨平台 C# RPC Facade
        │
        ▼
设备/日志/分析/禅道/配置业务核心
        │
        ├── Windows adapters
        └── macOS adapters
              ├── 路径和应用目录
              ├── ADB/scrcpy/FFmpeg 工具发现
              ├── 进程组监督
              ├── Keychain
              ├── 文件选择、剪贴板、截图、通知
              ├── URL、启动项、窗口
              └── macOS 更新和签名发布
```

目标是让 RPC 业务处理不再直接依赖 `MainForm`。窗口、文件选择、通知、媒体和系统集成属于宿主/平台层；设备命令、日志解析、附件校验、提交分析和禅道会话属于共享核心。

## 2. 为什么不能直接复制现有宿主

`ApiRouter` 的构造函数直接接收 `MainForm`、`ConfigStore`、`ClipboardService`、`ScreenshotService`、`LauncherService`、`AndroidDeviceService` 和 `UpdateService`，并直接实例化 `ZentaoConfigService`。RPC case 中大量调用 `form.*`，包括 WebView 对话框、截图、录制、窗口状态、更新调度和退出。

`MainForm` 又同时承担：

- WebView2 初始化、虚拟主机映射、JS 注入和 `PostWebMessageAsJson`。
- WinForms 窗口、多窗口、托盘、全屏、透明度、焦点、拖动和动画。
- 投屏画面承载、录制状态、文件选择和截图覆盖层。
- 更新对话框、通知和关闭流程。

因此单纯增加 `MacPlatformServices` 不够。必须先把 UI 调用从 `ApiRouter` 抽到宿主接口，才能让 WKWebView 和 AppKit 承载同一业务核心。

## 3. 宿主方案比较

| 方案 | 前端复用 | C# 业务复用 | 原生 macOS 能力 | 实施复杂度 | 维护成本 | 结论 |
|---|---|---|---|---|---|---|
| Swift/AppKit + WKWebView + C# worker | 高；现有 React 静态资源可保留 | 高；共享核心可独立进程运行 | 高；Keychain、ScreenCaptureKit、NSWorkspace、登录项和窗口都可直接接入 | 中高；需要 worker 生命周期和本地 IPC | 中；两种语言但边界清晰 | **推荐** |
| SwiftUI/AppKit 宿主 + WKWebView + C# 原生托管 | 高 | 高 | 高；SwiftUI 负责页面壳，AppKit 补桌面能力 | 中高；与上方案相近 | 中 | 适合后续宿主 UI，首期仍需 AppKit 处理窗口和权限 |
| Avalonia 等 .NET 桌面 UI + WebView | 中高；需重新验证 WebView/bridge | 很高；C# 可进程内 | 中；macOS 特有能力需要额外 adapter | 高；当前没有 SDK 工程和跨平台 WebView 基础 | 中高 | 可作为纯 .NET 备选，不是首选 |
| .NET MAUI Mac Catalyst | 中；现有 React 仍需嵌入 | 高 | 中低；桌面窗口、多显示器、系统集成需额外处理 | 高；与当前 WinForms 模型差异大 | 高 | 不建议作为首个迁移目标 |
| Electron + Node bridge | 高 | 低；C# 需改为 sidecar/IPC | 中高；Node/macOS API 丰富 | 中；但会引入新的运行时和桥接 | 高；双重业务运行时 | 只适合放弃 C# 宿主的路线 |
| 完全 Swift 重写业务核心 | 低 | 低 | 高 | 很高 | 高 | 不符合复用目标 |

推荐方案不是因为 WKWebView 能直接替代 WebView2，而是因为它同时保留 React 页面和 macOS 原生系统能力。C# 业务核心可先作为本地 worker，通过受控 Unix domain socket、标准输入输出或 loopback IPC 与 Swift 宿主通信；具体 IPC 选型应在工程阶段以进程生命周期、调试能力和签名分发验证为准。若选择现代 .NET 原生宿主，也必须把 WebView/窗口能力留在 macOS adapter，不能把 WinForms 直接移植。

## 4. 统一 Bridge 设计

### 4.1 请求和响应

Windows 与 macOS 都对前端暴露同一 JavaScript 外观：

```ts
type NativeRequest = {
  id: string
  method: string
  args: unknown[]
}

type NativeResponse = {
  id: string
  ok: boolean
  result?: unknown
  error?: { code: string; message: string; retryable?: boolean }
}

type NativeEvent = {
  event: string
  payload: unknown
}
```

`window.deskflowNative.api[method](...args)` 可以保持现有调用形式。Windows 继续把请求接入现有 `ApiRouter`，macOS bridge 把请求转给共享 C# Facade。双方都应保证：

- `id` 唯一，响应只完成一次。
- 参数错误、权限错误、工具缺失、设备离线和外部 HTTP 错误使用稳定错误码。
- 长任务返回 session/task id，进度通过事件发送。
- 二进制和本地文件不返回不稳定的绝对路径；优先使用资源 ID、临时 URL 或受控 data URL。
- 关闭窗口、全屏、拖动、窗口尺寸等 host-only 方法不进入跨端业务 core。

### 4.2 事件

现有前端已经有状态轮询和提交反馈逻辑，但宿主事件仍分散在 MainForm。建议新增事件分类：

- `device.changed`
- `log.session.changed`
- `recording.changed`
- `monitor.changed`
- `submission.changed`
- `notification.requested`
- `host.permission.changed`
- `toolchain.changed`

事件只承载业务状态和资源引用；窗口句柄、WinForms 控件 ID、DWM 动画参数不能出现在共享事件模型中。

## 5. 模块拆分

### 5.1 共享 C# 业务核心

可以迁移或重构为共享模块：

- `ApiRouter` 的参数解析、RPC 白名单、错误归一化。
- `AndroidDeviceService` 的设备发现、ADB 命令、logcat、scrcpy 控制协议、监控任务状态。
- `PhoneMonitorService` 的日志筛选、录屏记录、附件分类、multipart 提交和分析状态。
- `LogcatTimeFilter`、scrcpy packet/control 协议、提交 DTO 和版本比较等纯逻辑。
- `ConfigStore` 的 JSON 合并和字段校验，但路径由 `IPlatformPaths` 注入。
- 禅道 HTTP 请求、用户响应解析、会话状态机，但秘密由 `ISecretStore` 注入。
- `LauncherService` 的搜索和结果模型，但根目录与打开动作由平台 provider 提供。

### 5.2 Windows 宿主保留

Windows 继续使用现有 WebView2/WinForms 路径，避免本阶段改变行为。迁移时只增加 adapter 接口，并让 Windows 实现实现这些接口：

- `IWebViewHost`
- `IWindowHost`
- `IFileDialogService`
- `IClipboardProvider`
- `IScreenCaptureProvider`
- `IImageProcessor`
- `ISecretStore`
- `IUpdateProvider`
- `IProcessSupervisor`

每次拆分都应让 Windows 端先通过现有冒烟测试和人工回归，再接入 macOS 实现。

### 5.3 macOS 宿主新增

macOS 宿主需要提供：

- WKWebView 生命周期、静态资源加载和 JavaScript 消息注入。
- AppKit/SwiftUI 窗口、sheet、全屏、最小化、关闭和显示器布局。
- `NSOpenPanel`/SwiftUI importer、Quick Look、`NSWorkspace`、`openURL`。
- NSPasteboard、UserNotifications、ScreenCaptureKit 和 Apple Keychain。
- Login Items、沙盒/隐私权限状态和首次授权引导。
- macOS 进程组终止和工具路径发现。
- `.app` 打包、签名、公证、更新和崩溃日志收集。

这些实现不应被放进 ADB、日志和提交分析业务类。

## 6. 设备工具适配方案

### ADB、AAPT 和工具发现

保留 `IDeviceToolProvider` 的业务接口，移除 Windows provider 中的 `.exe`、WinGet Links 和 Windows SDK 目录假设。macOS provider 应按优先级查找：应用内已验证工具目录、用户配置目录、明确的 Android SDK 环境变量、最后才是 PATH。工具版本和 SHA 校验应在安装/启动时记录。

### 子进程生命周期

Windows `WindowsProcessSupervisor` 使用 `kernel32.dll` Job Object 的 kill-on-close 行为。macOS 不能复用。建议让 supervisor 对外只承诺：注册子进程、按 session 取消、宿主退出时清理、报告退出码。Windows 以 Job Object 实现，macOS 以 process group、SIGTERM/SIGKILL 和退出等待实现。

### scrcpy 和投屏

共享层保留 scrcpy server 上传、TCP video/control 流、触控和电源命令。macOS 宿主负责：

- 把视频 packet 转换为 WKWebView 可消费的帧或原生渲染层。
- 管理外部 scrcpy 窗口和应用激活。
- 处理多显示器、分离画面和 overlay。
- 处理 Screen Recording / Accessibility 等权限。

首个 macOS MVP 可以先只提供设备发现、日志和提交分析，投屏作为下一阶段功能，不需要为了首版引入远程视频 Backend。

### FFmpeg 和文件

统一媒体调用参数、超时、退出码和临时文件生命周期；平台层只提供二进制路径、临时目录、文件权限和进程控制。录屏产物一律先登记为资源，再由 bridge 返回资源描述，避免前端拼接 `C:\` 或 `/Users/...`。

## 7. 禅道、提交分析和未来 iOS Backend 的边界

macOS 本地宿主可继续采用本地管理方式：C# 负责禅道 HTTP、Token 会话和 `/submissions` 调用，Keychain 负责秘密。这样不要求本地 macOS 首期引入新的远程 Backend。

未来 iOS Backend 应独立提供：

- 用户登录、刷新令牌、项目和权限。
- Agent 注册、在线状态、能力和设备锁。
- 任务、提交、分析状态和幂等确认。
- 文件上传会话、下载授权和附件元数据。
- SSE/WebSocket/推送事件。
- 禅道代理和审计日志。

未来 Backend 只承载设备资源和业务状态，不承载 Windows/macOS 窗口行为；桌面客户端仍保留本地 bridge。

## 8. Windows 现有功能的保护措施

1. 不修改现有 RPC 名称和 Windows 返回字段，先在共享层增加契约测试。
2. `ApiRouter` 的 Windows form 调用先通过 adapter 包装，再逐步把纯业务调用移入 core。
3. Windows 默认构造函数暂时保留，macOS 通过显式 platform composition root 创建服务；迁移完成后再清理默认构造。
4. 所有路径、工具、进程、凭据、截图和窗口能力必须有 Windows 实现，避免共享层反向引用 `WindowsPlatformServices`。
5. Windows build/self-test、设备探测、禅道配置、提交分析和更新冒烟测试作为每个拆分阶段的回归门槛。
6. 不把 macOS 首期的签名、Keychain、屏幕授权失败降级成静默成功；RPC 返回明确的 permission/tool-unavailable 状态。

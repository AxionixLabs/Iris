# DeskFlow macOS 开发计划

- 评估日期：2026-11-17
- 目标：在不修改 Windows 现有运行逻辑的前提下，完成共享业务核心抽离、macOS 宿主替换和平台适配
- 本文状态：规划文档；本阶段没有创建客户端工程，也没有修改业务源码

## 1. 实施原则

1. 先冻结现有 RPC、DTO、错误和状态语义，再拆分宿主。
2. 先建立现代 .NET 可编译工程和共享核心，再做 macOS UI。
3. Windows 保留现有 WebView2/WinForms 组合，通过 adapter 接入共享接口；每一步先通过 Windows 回归。
4. macOS 首版优先实现设备发现、日志、分析提交、禅道和文件附件，不把投屏、剪贴板、全局截图、自动更新作为首个阻塞条件。
5. 业务核心不引用 WinForms、WebView2、Win32、AppKit 或 WKWebView。
6. 不把本地桌面 RPC 改造为远程 Backend；未来 iOS Backend 单独按 `docs/architecture/ios-api-availability-assessment.md` 规划。

## 2. 分阶段计划

### P0：事实冻结和契约基线

**目标**：锁定当前 Windows 行为，防止抽离时改变接口。

**范围**：

- 以 `ApiRouter.cs:77-183` 的 81 个 RPC 作为唯一基线。
- 固化现有 RPC 参数转换、返回对象、错误消息和长任务状态。
- 记录 `MainForm`、`AndroidDeviceService`、`PhoneMonitorService`、截图、剪贴板、更新和禅道的调用链。
- 维护前端 `nativeApi.ts` 与 `browserMock.ts` 的 API 兼容性。
- 为现有 Windows 自测工具建立“迁移前基线”记录，包括设备、监控、提交、禅道和更新流程。

**预计修改范围**：后续只改测试/契约和 `docs/`；不改变业务行为。

**完成标准**：81 个 RPC 逐项有来源、参数、返回和失败路径；Windows 现有构建和宿主自检结果可复现。

### P1：SDK 工程和共享核心边界

**目标**：解决当前 .NET Framework 脚本编译不能直接面向 macOS 的阻塞。

**范围**：

- 建立 SDK 风格的共享工程和 Windows 宿主工程；实际 Target Framework 需在工程阶段根据仓库兼容性和发布要求确认。
- 将 JSON、HTTP、RPC DTO、日志解析、提交分析、设备命令和版本比较放入共享核心。
- 把 `WindowsPlatformServices` 的默认实例化改成 composition root 注入，保留 Windows adapter。
- 增加 `ISecretStore`、`IWebViewHost`、`IWindowHost`、`IFileDialogService`、`IClipboardProvider`、`IScreenCaptureProvider`、`IImageProcessor`、`IUpdateProvider`。
- 把 `ApiRouter` 中的 form-only case 移到宿主命令处理器，避免共享 core 直接引用 `MainForm`。

**主要修改范围**：

- `native-host/src/Host/ApiRouter.cs`
- `native-host/src/Host/MainForm.cs`
- `native-host/src/Platform/Abstractions/PlatformContracts.cs`
- `native-host/src/Platform/Windows/`
- `native-host/src/Services/`
- `native-host/src/Devices/`
- 新的工程文件和构建脚本

**Windows 保护**：保留旧 WinForms 宿主作为兼容入口，先让它实现新的接口，再删除重复路径。

**完成标准**：

- 共享核心可以在目标 macOS runtime 上编译。
- Windows 构建、宿主 self-test 和关键冒烟不回归。
- Windows 行为仍通过同一 RPC 名称和返回形状访问。

### P2：macOS 原生宿主和统一 Bridge

**目标**：让现有 React 页面在 WKWebView 中可启动，并能调用共享 C# 核心。

**范围**：

- 创建 macOS 原生宿主工程；本阶段只在真正开始实现时创建，当前评估阶段不创建。
- 接入 WKWebView 静态资源加载、JS 注入、请求/响应 bridge 和事件通道。
- 建立 C# worker 的启动、退出、版本检查和本地 IPC。
- 实现最小窗口、sheet、最小化、关闭、外部 URL 和通知。
- 用 `FileImporter`/`NSOpenPanel` 替换图片和目录选择。

**完成标准**：

- React 首页能在 WKWebView 加载。
- `get_config`、`save_config`、`open_url`、`quit_app` 和基础错误状态可用。
- bridge 支持并发请求、超时、worker 重启和错误返回。
- 不需要修改 Windows 的 bridge 行为。

### P3：禅道、配置、工具链和日志 MVP

**目标**：形成第一个可用的 macOS 桌面业务闭环。

**范围**：

- macOS Application Support、Caches、Downloads、Pictures 和临时目录。
- Keychain 中保存禅道密码和 Token；处理旧 Windows 配置导入时不复制 DPAPI 密文。
- macOS ADB/AAPT/scrcpy/FFmpeg 工具发现、版本展示和可用性错误。
- 设备发现、设备详情、应用列表、日志开始/停止、记录查询/删除。
- 日志附件准备、分析提交、状态查询、分析确认。
- 本地日志和最小通知。

**最小可运行版本功能**：

- React 主界面与统一 bridge。
- 配置和禅道会话。
- ADB 设备发现和工具状态。
- logcat 采集、日志记录管理。
- 分析提交、轮询结果、确认创建缺陷/重新分析。
- 图片附件导入、预览和提交。
- 外部 URL、基础通知和应用退出。

**首版排除**：完整桌面全局截图、剪贴板历史、多窗口投屏 overlay、外部 scrcpy 窗口、自动更新、自定义全局快捷键和 Windows 启动器语义。

**完成标准**：使用真实 Android 设备和真实禅道/分析服务完成一次端到端提交；关键失败路径可观察并可恢复。

### P4：媒体、投屏和桌面集成

**目标**：恢复与 Windows 客户端接近的设备操作体验。

**范围**：

- scrcpy stream 播放、触控、返回和电源控制。
- 外部 scrcpy 窗口、分离屏幕模式和多显示器布局。
- FFmpeg 录屏、停止、裁剪、附件登记。
- ScreenCaptureKit 桌面截图和系统权限引导。
- NSPasteboard 剪贴板读取/写入；是否保留历史由产品范围决定。
- macOS 登录项、UserNotifications、系统图片查看器和 Quick Look。

**完成标准**：

- scrcpy 会话可以正常启动、停止、异常退出和重新连接。
- ADB、scrcpy、FFmpeg 子进程在宿主退出时全部清理。
- 首次拒绝和重新授权 Screen Recording/Accessibility 等权限时返回可解释状态。
- 文件和视频产物在提交分析中可被正确分类和读取。

### P5：发布、更新和长期维护

**目标**：形成可交付的 macOS `.app`。

**范围**：

- `osx-arm64` 和 `osx-x64` 发布包策略。
- 代码签名、公证、安装和升级验证。
- macOS 更新检查、下载、校验、替换和重启。
- 崩溃日志、worker 日志、工具诊断和权限诊断。
- Windows/macOS 共用契约测试、设备回归和版本发布门禁。

**完成标准**：

- 干净 macOS 环境可安装、启动、升级和卸载。
- 签名/公证状态可验证。
- 更新失败不会破坏现有 `.app` 和本地用户数据。
- Windows 发行流程和现有功能不受影响。

## 3. 主要风险和应对

| 风险 | 证据 | 影响 | 应对 |
|---|---|---|---|
| 当前构建不能跨平台 | `build.ps1` 调用 Windows `csc.exe`、WinForms、WinMetadata 和 WebView2 | 无法开始 macOS 编译 | P1 先建立 SDK 工程；先迁移共享核心 |
| ApiRouter 与 MainForm 强耦合 | `ApiRouter` 直接调用大量 `form.*` | UI 宿主替换会影响 RPC | 先建立宿主接口和 facade，逐个迁移 |
| WebView2 与 WKWebView 行为差异 | WebView2 虚拟主机、脚本注入、dialog Form | 页面桥接和资源加载失败 | 统一请求/事件协议；用浏览器 mock 做 bridge 回归 |
| System.Drawing/全局截图 | `ScreenshotService`、`MainForm.CaptureScreenshot` | 图片、截图和预览行为差异 | 先用资源/图片处理接口；截图单独验收 |
| 进程生命周期 | Windows Job Object、多个 Process、FFmpeg/scrcpy | 残留进程和文件损坏 | session supervisor 契约测试，macOS 进程组清理 |
| 工具安装和签名 | Windows WinGet 与 `.exe` 假设 | macOS 首次启动失败 | 优先内置已验证工具；安装动作显式报告权限和版本 |
| DPAPI 到 Keychain | `ZentaoConfigService` 使用 DPAPI | 凭据丢失或不可解密 | 只迁移明文配置字段，要求重新登录并用 Keychain 保存 |
| macOS 权限 | 屏幕录制、辅助功能、文件访问 | 投屏/截图/外部控制不可用 | 首次授权页、权限状态 RPC、拒绝后可继续使用日志 MVP |
| Windows 回归 | 共享类默认构造和返回对象容易变化 | 现有客户端行为变化 | Windows adapter、契约测试、每阶段基线回归 |

## 4. 验收矩阵

### 共享核心

- [ ] 81 个 RPC 仍能被唯一识别，未引入重复或未定义方法。
- [ ] 共享 core 不引用 `System.Windows.Forms`、WebView2、Win32、Windows Runtime 或注册表。
- [ ] 设备命令、logcat 解析、scrcpy 控制、附件分类和提交 HTTP 通过跨平台契约测试。
- [ ] HTTP 超时、取消、非 2xx、空响应和 malformed JSON 返回稳定错误。

### Windows

- [ ] 现有 `build.ps1`/Windows 构建仍通过，或由等价兼容构建明确替换。
- [ ] Windows 前端构建和宿主 self-test 通过。
- [ ] 设备发现、日志采集、监控、提交分析、禅道配置、截图和更新冒烟通过。
- [ ] RPC 名称和前端调用方式不需要业务级修改。

### macOS

- [ ] WKWebView 可以加载完整 React 静态资源。
- [ ] bridge 支持并发 RPC、事件、超时、worker 崩溃和重新启动。
- [ ] Keychain 保存和读取禅道秘密；拒绝 Keychain 时错误可见。
- [ ] 真实 Android 设备可以被发现，logcat 可以开始/停止并形成记录。
- [ ] 日志/图片附件可以提交，分析状态可以查询，确认动作可完成或明确失败。
- [ ] 工具缺失、USB 未授权、设备离线、网络失败、无文件权限均有可读错误。
- [ ] Screen Recording、Accessibility、通知、登录项和外部链接按系统授权路径测试。
- [ ] `.app` 可在干净环境安装、启动、退出、升级和卸载。

## 5. 工作量判断

按本次 81 RPC 分类，业务协议层只有 4 个可直接复用，50 个需要平台 provider 或宿主适配，27 个需要重写宿主语义。这个数字不能直接等同于代码行数：设备和提交分析的 50 个适配项可共享大量逻辑，27 个重写项主要集中在窗口、WebView、媒体、更新和系统集成。

因此最小路线是：

1. P0 冻结契约。
2. P1 迁移工程和共享 core，同时保持 Windows adapter。
3. P2 建立 WKWebView + C# worker bridge。
4. P3 交付日志/分析/禅道 MVP。
5. P4、P5 再恢复投屏、媒体、系统集成和更新。

结论仍为 **B**：需要明显的桌面宿主和构建迁移，但现有业务能力不要求大规模 Backend 重构，也不要求重写 ADB、日志解析、分析提交和禅道业务。

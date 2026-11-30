# DeskFlow macOS 迁移进度

最后更新：2026-11-30（按当前 Windows 源码和已有验收记录核对；本次未重跑功能测试）

本文档是 macOS 迁移的唯一进度来源。每完成一个平台能力，必须先完成对应自测，再更新状态和进度日志。接口已经创建但缺少实现或测试时，不能标记为“完成”。

## 目标

- 保留 React、日志解析、ADB/scrcpy 协议、缺陷分析和提单业务逻辑。
- 将窗口、Web 宿主、系统集成、媒体和安全存储放到平台边界之后。
- Windows 和 macOS 共用业务层，各自提供平台实现。
- 最终发布 `osx-arm64` 和 `osx-x64` 的 `.app`，并完成签名、公证和安装验证。

## 状态规则

| 状态 | 含义 |
|---|---|
| 未开始 | 尚未建立契约或实现 |
| 设计中 | 正在确定跨平台契约，不能用于生产 |
| Windows 已实现 | Windows 实现已接入，但跨平台能力尚未完成 |
| 待验证 | 已实现，缺少规定的自动化或人工验证 |
| 完成 | 契约、Windows、macOS、自动化测试和必要人工测试全部通过 |
| 阻塞 | 存在外部依赖、权限或技术方案问题 |

## 完成门禁

每个能力必须满足以下要求：

1. 业务层只依赖 `Platform/Abstractions`，不能引用 WinForms、WebView2、Win32、AppKit 或 WKWebView。
2. Windows 实现保留现有行为，并通过自动化测试和对应的真实交互测试。
3. macOS 实现通过相同的契约测试；涉及权限的功能必须验证首次拒绝、授权和再次启动。
4. `frontend` 类型检查、前端构建、Windows 宿主构建和宿主自检保持通过。
5. 更新本页能力表和进度日志，记录命令、结果、已知限制与下一步。

## 当前进度

Windows 自测列汇总已有记录，不代表 macOS 已完成；状态仍以跨平台契约、macOS 实现和对应验证为门槛。旧的“仅启动验证”已按后续专项更新，真实设备、多屏/DPI、休眠及权限场景仍保留人工验证要求。

| 能力 | 契约 | Windows 实现 | Windows 自测 | macOS 实现 | macOS 自测 | 当前状态 | 下一步 |
|---|---|---|---|---|---|---|---|
| 系统路径 | 已有 `IPlatformPaths` | 已接入 | 平台冒烟通过 | 未开始 | 未开始 | Windows 已实现 | 增加 macOS Application Support、Caches、Pictures 路径实现 |
| 桌面集成 | 已有 `IDesktopIntegration` | 已接入 | 只完成无副作用检查 | 未开始 | 未开始 | 待验证 | 补启动项切换、URL 和文件打开回归；扩展启动项状态 |
| 全局快捷键 | 已有 `IGlobalHotkeyService` | 已接入 | 四个快捷键注册成功 | 未开始 | 未开始 | 设计中 | 去掉 `IntPtr` 窗口句柄，改成回调式注册接口 |
| ADB/scrcpy/FFmpeg 发现与安装 | 已有 `IDeviceToolProvider` | 已接入 | 环境冒烟通过 | 未开始 | 未开始 | Windows 已实现 | 实现 macOS 路径、Homebrew/内置工具策略 |
| 子进程托管 | 已有 `IProcessSupervisor` | Job Object 已接入 | 已有模拟 ADB/子进程生命周期回归；真实多工具长时运行待人工 | 未开始 | 未开始 | 待验证 | 增加子进程退出与强制清理测试；设计 macOS 进程组实现 |
| 进程窗口控制 | 未建立 | 直接使用 Win32 窗口句柄 | 未覆盖 | 未开始 | 未开始 | 未开始 | 建立 `IProcessController`，移除 `ShowWindow/PostMessage` 依赖 |
| 窗口、焦点、置顶、全屏 | 未建立 | MainForm / WebViewDialogForm / MainWindowGeometry / WindowTransitionForm | 已有普通/分离、恢复、独立窗口、主题及最大化专项记录；混合 DPI 待验证 | 未开始 | 未开始 | 未开始 | 建立 `IWindowHost`，将窗口状态从 RPC 路由中分离 |
| 托盘、休眠恢复和毛玻璃 | 未建立 | WinForms、SystemEvents、DWM | 已有托盘/窗口恢复、两包亮暗材质记录；休眠与多版本待人工 | 未开始 | 未开始 | 待验证 | 拆分 `ITrayService`、`IPowerEventService`、`IBackdropService`，补多版本 Windows 人工回归 |
| Web 宿主与 RPC | 未建立 | WebView2 专用 | 已有真实隔离 WebView2、RPC/事件及独立窗口专项 | 未开始 | 未开始 | 未开始 | 建立 `IWebViewHost/IWebMessageBridge`，兼容 WKWebView |
| 文件与文件夹选择器 | 未建立 | WinForms 对话框 | 未覆盖 | 未开始 | 未开始 | 未开始 | 建立异步 `IFileDialogService` |
| 剪贴板 | 未建立 | WinForms Clipboard、Win32 序列号 | 独立窗口已有专项，真实剪贴板读写仍需人工 | 未开始 | 未开始 | 未开始 | 分离历史业务与 `IClipboardProvider` |
| 屏幕截图 | 未建立 | `Screen`、`Graphics.CopyFromScreen` | 已有合成截图/首帧专项；真实多屏/DPI 待验证 | 未开始 | 未开始 | 未开始 | 建立 `IScreenCaptureProvider`；macOS 使用 ScreenCaptureKit |
| 图片编解码与缩放 | 未建立 | `System.Drawing` | 已有实际结果图片、参考图与原图像素回归记录 | 未开始 | 未开始 | 未开始 | 建立 `IImageProcessor`，迁移到 SkiaSharp 或 ImageSharp |
| 视频取帧、裁剪与拼接 | 未建立 | Windows.Media + FFmpeg fallback | 已有 Windows 方向切换、取帧与片段专项；macOS 未覆盖 | 未开始 | 未开始 | 未开始 | 建立 `IMediaProcessor`，优先统一到 FFmpeg |
| 禅道密码和 Token 安全存储 | 未建立 | Windows DPAPI | 已有 Windows 配置/测试包令牌密文专项记录 | 未开始 | 未开始 | 未开始 | 建立 `ISecretStore`；macOS 使用 Keychain |
| 桌面通知 | 已有 IDesktopNotificationService | Windows Toast 已接入 | 已有模拟通知状态与激活回归；实际显示受系统设置影响 | 未开始 | 未开始 | Windows 已实现 | 增加 macOS 通知实现与权限验证 |
| 已安装应用发现 | 已有 IInstalledAppLocator | WindowsInstalledAppLocator | 需沿用桌面工具专项并补平台契约验证 | 未开始 | 未开始 | Windows 已实现 | 实现 macOS 应用发现策略 |
| JSON 与 HTTP 基础设施 | 未建立统一契约 | JavaScriptSerializer、HttpWebRequest | 业务冒烟通过 | 不适用 | 不适用 | 未开始 | 迁移到 System.Text.Json、HttpClient |
| SDK 风格工程 | 未建立 | .NET Framework `csc.exe` 脚本 | Windows 构建通过 | 未开始 | 未开始 | 未开始 | 建立共享 Core、Windows Host、macOS Host 项目 |
| macOS 打包发布 | 未建立 | 仅有 Windows EXE 打包 | Windows 打包可用 | 未开始 | 未开始 | 未开始 | 增加 `.app`、Info.plist、签名、公证和 DMG 流程 |

当前没有任何能力达到跨平台“完成”状态；第一批 Windows 平台契约已经落地，但仍需要调整契约并实现 macOS 版本。

## 推荐实施顺序

### 阶段 1：可移植工程基础

1. 建立 SDK 风格解决方案和共享 Core 项目。
2. 将 JSON 切换到 `System.Text.Json`，HTTP 切换到 `HttpClient`。
3. 保持现有 Windows Host 可构建、可启动、可运行自检。

### 阶段 2：纯业务与媒体解耦

1. 抽离 `IImageProcessor`，替换 `System.Drawing` 图像处理。
2. 抽离 `IMediaProcessor`，统一 FFmpeg 取帧、裁剪和拼接。
3. 抽离 `ISecretStore`，让禅道配置不再直接调用 DPAPI。
4. 抽离 `IProcessController`，移除设备服务中的 Win32 窗口操作。

### 阶段 3：桌面平台能力

1. 抽离剪贴板、截图、文件选择器、托盘和电源事件。
2. 重构全局快捷键契约，避免暴露 Windows 句柄。
3. 抽离窗口生命周期、焦点、全屏、毛玻璃和窗口定位。

### 阶段 4：macOS 宿主（候选路线需重新核实）

1. 原候选为 Avalonia 与 NativeWebView；正式实施前重新核实支持版本、许可、WKWebView 与窗口集成能力，再确定宿主方案。
2. 将 WebView2 的 `window.chrome.webview` 桥替换为跨平台消息桥。
3. 实现 `Platform/MacOS`：WKWebView、Keychain、ScreenCaptureKit、登录启动和快捷键。
4. 验证主页面、剪贴板、截图、实时屏幕、日志与提交流程。

### 阶段 5：发布

1. 分别发布 `osx-arm64`、`osx-x64`。
2. 创建 `.app`、`Info.plist` 和 `.icns`。
3. 签名主程序及内置的 adb、scrcpy、FFmpeg 等可执行文件。
4. 完成 Apple notarization、ticket staple 和 DMG 安装验证。

## 能力测试清单

| 能力 | 自动化测试 | 必要人工测试 |
|---|---|---|
| 系统路径 | 路径非空、目录可创建、数据与缓存分离 | 升级后旧数据可读取 |
| 桌面集成 | URL/文件目标校验、启动项状态转换 | 实际打开钉钉、目录；登录后自动启动 |
| 全局快捷键 | 解析、重复注册、注销、冲突处理 | 四个快捷键实际触发；睡眠恢复后再次触发 |
| 子进程 | 启动测试子进程并验证宿主退出后清理 | adb/scrcpy/FFmpeg 长时间运行与退出 |
| Web 消息桥 | RPC 成功、异常、并发、序列化和来源校验 | 页面切换、DeviceMesh、窗口拖动 |
| 剪贴板 | 文本/图片读写、去重、数量上限、持久化 | 外部应用复制后自动出现，点击后可粘贴 |
| 截图 | 多分辨率、缩放、保存、标注数据回读 | 多屏、DPI、权限拒绝/授权、复制和取消 |
| 图片处理 | PNG/JPEG/Data URL、尺寸、透明通道和缩略图 | 亮暗图片及大图视觉检查 |
| 视频处理 | 固定样本取帧、±5/10/15/30 秒裁剪、拼接可播放 | 竖屏/横屏、拖动预览和长时间监听 |
| 安全存储 | 加密往返、磁盘无明文、错误数据处理 | macOS Keychain 首次访问和升级读取 |
| 窗口宿主 | 状态机、页面恢复、显示/隐藏事件 | 置顶、失焦、全屏、托盘、主题和毛玻璃 |
| macOS 包 | 启动冒烟、资源完整、工具可执行 | 新机器安装、Gatekeeper、权限提示、卸载重装 |

## 基线验证记录

### 2026-11-05：Windows 第一阶段平台抽象

实现内容：

- 新增 `IPlatformPaths`、`IDesktopIntegration`、`IGlobalHotkeyService`、`IDeviceToolProvider` 和 `IProcessSupervisor`。
- Windows 路径、注册表启动项、全局快捷键、工具发现、WinGet 安装和 Job Object 已迁移到 `Platform/Windows`。
- `MainForm`、`ApiRouter`、`AndroidDeviceService`、`PhoneMonitorService`、启动器和日志路径已接入部分平台接口。

验证结果：

| 检查 | 结果 |
|---|---|
| `native-host/build.ps1` | 通过 |
| 宿主 `--self-test` | 通过 |
| `PlatformAbstractionSmoke` | 通过 |
| `EnvironmentStatusSmoke` | 通过，发现 adb、scrcpy、FFmpeg 和 WinGet |
| `SubmissionLogExcerptSmoke` | 通过 |
| `SubmissionImageSmoke` | 通过 |
| `MultipartSubmissionSmoke` | 通过 |
| `ScrcpyControlProtocolSmoke` | 通过 |
| WebView2 初始化 | 通过 |
| 四个全局快捷键注册 | 通过 |

保留风险：快捷键实际触发、截图、剪贴板、文件选择器、启动项切换和设备触控尚未完成本轮人工回归，因此相关能力未标记为完成。

### 2026-11-05：Windows 亮色 Acrylic 合成修复

- 定位结果：主题类名、配置保存和 DWM 调用均正常；Windows 11 LTSC 26100 上同时启用 `DWMWA_SYSTEMBACKDROP_TYPE` 与 `AccentPolicy` 时，官方 backdrop 会在首次亮色启动或暗色切亮色后覆盖 Acrylic，并退化为均匀灰白面。WinForms 根窗口提前写入不透明亮色背景会进一步遮挡材质。
- Windows：根窗口在 Acrylic 活跃时保持预乘透明背景；只启用一个 Accent Acrylic 合成路径，官方 transient backdrop 仅在 Accent 不可用时回退；主题切换后跨两个合成帧重应用并执行 `DwmFlush`。
- 自动化测试：`native-host/build.ps1` 通过；宿主 `--self-test` 通过；`ThemeBackdropTransitionProbe.mjs` 实际点击暗色、亮色设置后均返回正确主题类名。
- 视觉测试：`WindowCaptureProbe` 验证首次亮色启动、暗色和暗色切回亮色三种场景，窗口根面均保留连续的桌面取色和模糊，不再退化为纯白或纯灰。
- 诊断工具：新增 DPI-aware 窗口捕获和主题切换探针，后续可在不同 Windows 构建上重复验证。
- 已知限制：当前只在 Windows 11 LTSC build 26100、系统透明效果开启的环境验证；节能模式、远程桌面、透明效果关闭和旧版 Windows 仍需人工回归。
- 状态变更：未开始 -> 待验证。

### 2026-11-11：DeviceMesh WebView2 生命周期回收

- 契约：无业务接口变化；宿主只在 DeviceMesh 页面活跃时保留独立 WebView2。
- Windows：`MainForm` 在离开 DeviceMesh 后启动 30 秒一次性回收定时器；重新进入页面会取消定时器；超时后移除并释放控件，应用退出时同步释放。
- 自动化测试：`native-host/build.ps1` 通过；`node native-host/tests/DeviceMeshLifecycleProbe.mjs 9337` 返回 `opened=true, disposed=true, rebuilt=true`。
- 人工测试：页面重新创建和布局探针已通过；仍需在 macOS WKWebView 宿主中实现同等生命周期回收。
- 已知限制：当前仍使用 WebView2；macOS 版本需要在宿主迁移时使用对应 WKWebView 生命周期。
- 状态变更：Windows 已实现 -> 待验证。

### 2026-11-11：更新链路本地发布冒烟

- 契约：保持 `GET /deskflow/Version` 的版本、下载地址、大小、SHA-256 和更新说明字段不变。
- Windows：更新服务完成检查、异步下载、SHA-256 校验、ZIP 解压和 `current.json` 下次启动指针写入。
- 自动化测试：编译并运行 `UpdateServiceSmoke`，返回 `ok=true`、`status=scheduled`、`progress=100`，覆盖 UTF-8 更新说明和版本比较。
- 生产验证：尚未连接线上发布服务器；实际发布前仍需用真实 `Version.json`、更新 ZIP 和签名包做一次端到端验证。
- 已知限制：更新服务仍依赖 Windows 更新助手；macOS 需要独立的 `.app` 替换和签名更新流程。
- 状态变更：Windows 待验证 -> 本地冒烟通过，生产验证待完成。

## 2026-11-30 文档状态核对

- 当前仓库仍为 WinForms/WebView2、.NET Framework csc 脚本，没有 macOS 宿主或 SDK 风格共享工程，跨平台完成项仍为零。
- 补录已存在的通知、应用发现契约，以及 Windows 窗口、主题、图片和合成截图等后续验收范围；不将 Windows 实现记为 macOS 完成。
- 当前主题按包加载，原生材质由包内 window 配置提供；macOS 迁移还需实现等效材质与窗口策略，不能固定假设所有主题启用 Acrylic。
- 本次只核对源码和既有记录，没有执行新的平台测试、跨屏操作、手机操作或发布。最新 Windows 验收入口见 [主题加载](theme-package-loading.md)、[窗口过渡](window-maximize-transition.md)、[图片](submission-actual-images.md) 和 [测试包](test-packages.md)。

## 进度更新模板

每次完成一个能力后，在此处追加记录：

```markdown
### YYYY-MM-DD：能力名称

- 契约：新增或修改的接口
- Windows：实现文件及兼容性影响
- macOS：实现文件、权限和系统版本要求
- 自动化测试：命令与结果
- 人工测试：操作场景与结果
- 已知限制：未覆盖内容
- 状态变更：原状态 -> 新状态
```

## 官方参考

- Avalonia macOS 发布：https://docs.avaloniaui.net/docs/deployment/macos
- Avalonia NativeWebView：https://docs.avaloniaui.net/controls/web/nativewebview
- Apple ScreenCaptureKit：https://developer.apple.com/documentation/screencapturekit
- Apple Keychain Services：https://developer.apple.com/documentation/security/keychain-services
- Apple Service Management：https://developer.apple.com/documentation/servicemanagement
- Apple notarization：https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution


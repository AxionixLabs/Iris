# Deskland 与 DeskFlow 的 Windows 流畅度对比

> 分析日期：2026-11-28
>
> Deskland 源码快照：[`024cef23eaacf4bcc8a887f55683166a27b32832`](https://github.com/BLEZZ0102/Deskland/tree/024cef23eaacf4bcc8a887f55683166a27b32832)，主分支，提交日期 2026-11-26。
>
> DeskFlow 对照范围：本地工作区，基于 `f2e9595c98101518e0c30284ad9eaee0cd0bd330`，包含已有未提交修改。分析期间窗口过渡等代码仍有变化，因此下文按方法名定位。
>
> 验证方式：两边源码阅读、Windows API 文档核对、隔离的日志微测试。没有完成两款应用在同一条件下的帧率、输入延迟或 GPU 对比测试。

## 1. 结论

本页对比和测量固定在上述快照。后续已完成主题 v2、包按需加载与 JS 分块，WindowTransitionForm 也已成为当前实现，见 [最大化过渡](window-maximize-transition.md) 和 [主题加载](theme-package-loading.md)。这些改动没有补做本页未完成的端到端帧率/延迟对比，不能据此更新旧测量数值。

两者都是 **WinForms + WebView2**。源码支持的主要差异，是 Deskland 的窗口显示路径较简单，动态内容有明确的计算预算，并减少重复消息和配置落盘。不能据此认定框架导致 DeskFlow 卡顿，也不能给出整体快几倍的结论。

如果用户感受到的是拖动、缩放和切换窗口卡顿，首先检查 DeskFlow 的透明 WebView2、整窗 Acrylic、自定义缩放和窗口过渡；如果是连接手机后界面才变慢，优先检查投屏消息排队和绘制；如果是滑动设置项时停顿，优先检查配置和日志在 UI 线程上的同步工作。

Deskland 是壁纸应用，DeskFlow 同时承担设备管理、投屏、录屏、日志、提单等业务。比较应分场景，不能把运行中的全部进程 CPU/GPU 用量直接当作前端效率差距。

## 2. Deskland 针对 Windows 做了什么

### 2.1 设置窗口沿用原生窗口边框，WebView2 背景不透明

`SettingsForm` 没有接管标题栏和边缘缩放，WebView2 使用 `DockStyle.Fill`，背景与窗体背景一致。标题栏只通过 DWM 属性适配系统亮暗色。该设置窗口未启用 DeskFlow 这样的整窗 Acrylic。

这使它避开了 DeskFlow 当前透明页面与桌面背景共同合成的路径，也是窗口拖动、缩放体验差异中应优先做 A/B 验证的部分。但本次没有测量 DWM 耗时，不能把毛玻璃确定为唯一原因。

证据：[SettingsForm](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/DesktopHost.cs#L890)。

### 2.2 使用 PerMonitorV2，并处理画布尺寸的像素取整

宿主启动时设置 PerMonitorV2，失败才回退到旧的 DPI 感知方式，应用清单也声明 PerMonitorV2。主题画布使用 `getBoundingClientRect()` 的小数尺寸计算实际像素，避免高 DPI 缩放时 `innerWidth` 取整带来的一个像素误差。

这是清晰度和跨显示器尺寸稳定性的优化。不能把它直接等同于单显示器帧率提升；声明 PerMonitorV2 也不代表所有跨屏布局情况已经验证。

证据：[启动 DPI 设置](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/DesktopHost.cs#L63)、[应用清单](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/app.manifest)、[画布尺寸](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/flat.html#L1025)。

### 2.3 最大化或全屏覆盖主屏时暂停壁纸运算

宿主每 500 ms 检查前台窗口，排除自身、桌面窗口、不可见窗口和 cloaked 窗口；前台窗口最大化或覆盖主屏时发送暂停通知。暂停状态未变化时不重复发消息。

主题页面收到暂停后，主循环直接返回，跳过动画计算和绘制。这里仍然安排下一次 `requestAnimationFrame`，并非销毁 WebView2 或完全停止所有回调；设置页内的实时预览也明确不使用壁纸暂停状态。

证据：[PollForeground](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/DesktopHost.cs#L1350)、[动画循环](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/flat.html#L1042)。

### 2.4 壁纸窗口不抢焦点，并维护桌面层级

壁纸挂接在桌面 WorkerW 层，显示和定位时避免激活窗口，并对桌面层级失效做恢复。关闭时停止相关定时器并释放图标读取器。

这些主要改善桌面集成、焦点和资源生命周期，不能直接用于解释普通设置窗口的 FPS。DeskFlow 的主窗口与独立提单窗口也不能照搬壁纸层的窗口风格。

证据：[WallpaperForm](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/DesktopHost.cs#L987)。

## 3. 它在渲染和交互上怎样减少工作量

| 做法 | 源码中的具体行为 | 对流畅度的意义 |
| --- | --- | --- |
| 帧率预算 | 主题默认 `cap30: true`，相邻绘制不足 31 ms 时跳过 | 目标是约 30 FPS，减少计算并维持帧间隔；并非追求 60/120 FPS |
| 预览分辨率独立控制 | 预览画布比例为 `0.45`；壁纸按 `min(devicePixelRatio, quality)`，默认 quality 为 2 | 小预览不用承担完整桌面像素数的绘制成本；壁纸本身仍保留高 DPI 清晰度 |
| WebGL2 绘制 | 上下文关闭 antialias；噪声和地形以纹理复用 | 动态效果由着色器完成，避免每帧重新生成全部静态内容 |
| 地形按变化计算 | 图标布局或参数变化后生成场并上传纹理，帧内进行插值 | 把较重的场计算移出普通动画帧 |
| 图集和局部绘制 | 棕榈树图集、小猫纹理缓存；小猫额外绘制限制在 scissor 区域 | 避免每个小物体都增加一次完整屏幕的额外计算 |
| 图标消息去重 | 每 400 ms 读取图标位置，JSON 与上次相同则返回 | 宿主存在轮询，但稳定状态不重复向前端发送布局 |
| 参数输入合并 | 30 ms 窗口内按 key 保留最新值，再发送并更新预览 | 高频输入不会每次都直接形成一轮完整通信 |
| 配置延迟保存 | 宿主变更后设置 600 ms 保存期限，由定时检查执行；退出时补写 | 连续拖动参数时避免每个输入事件都写文件 |

证据：[主题默认值与主循环](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/flat.html#L163)、[场纹理上传](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/flat.html#L731)、[小猫局部绘制](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/meadow.html#L953)、[参数合并](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/prototype/settings.html#L568)、[延迟保存](https://github.com/BLEZZ0102/Deskland/blob/024cef23eaacf4bcc8a887f55683166a27b32832/host/DesktopHost.cs#L459)。

这些机制多数是通用的渲染和交互优化，不是某个 Windows 专用的 GPU 加速开关。源码没有显示 Deskland 配置了特殊的 Chromium GPU 启动参数。

## 4. DeskFlow 当前的主要差异

### 4.1 窗口合成和缩放路径更复杂，需先按操作场景测量

相关位置：

- [WindowsAcrylicBackdrop.cs](../native-host/src/Platform/Windows/WindowsAcrylicBackdrop.cs)：扩展整个客户区的 DWM 框架，启用 Acrylic；初始化按 HWND 缓存，不是每次切换主题都重新创建。
- [MainForm.cs](../native-host/src/Host/MainForm.cs)：透明 WebView2，自定义边缘缩放；`WM_MOUSEMOVE` 中设置窗口 Bounds，`OnResize` 同步 WebView2 Bounds。
- `WindowsAcrylicBackdrop.SetMoving`：Windows 10 拖动时已有轻量渐变处理；Windows 11 保持原合成路径。
- 本地尚未提交的 `WindowTransitionForm`：窗口切换增加覆盖窗口和动画。这是正在变化的实现，本次没有把它判定为已经证实的瓶颈。

**判断：**拖动或缩放时的卡顿，应优先观察原生 UI 线程、DWM 与 WebView2 Resize 的关系。保持现有圆角、毛玻璃和主题切换动画，通过实验分离各自成本，再决定优化方式。不可只为性能直接取消用户要求保留的效果，也不应重新引入此前灰边问题。

### 4.2 投屏存在持续的数据转换、UI 调度和两次绘制

当前主要链路为：

```text
手机编码的 H.264 包
  → C# Base64 编码
  → BeginInvoke 进入宿主 UI 线程
  → JSON 序列化与 WebView2 消息
  → 前端 Base64 解码、构造 EncodedVideoChunk
  → VideoDecoder
  → 源 Canvas 绘制
  → 可见 Canvas 按比例、圆角再次绘制
```

相关位置：[MainForm.StartAndroidScreenMirror / PostScreenMirrorMessage](../native-host/src/Host/MainForm.cs)、[App.tsx 的 drawScreenFrame / renderScreenSource](../frontend/src/App.tsx)。

**已存在的优化：**[ScrcpyStreamSession.cs](../native-host/src/Devices/ScrcpyStreamSession.cs) 已限制 `max_size=1280`、`max_fps=30`；前端已设置低延迟和 `prefer-hardware`，视频帧通过 ref 和 Canvas 处理，几何尺寸变化时才更新对应 React 状态。因此不能说“DeskFlow 没开硬件解码”“每帧重渲染全部 React”或“缺少限帧”。硬件偏好也不保证当前设备实际使用硬件解码。

**仍需验证：**可见代码没有对每个视频包的宿主 `BeginInvoke` 队列设置上限。前端 `decodeQueueSize > 10` 会重建解码器，但无法阻止更早的宿主消息排队。两次 `drawImage` 是额外的绘制步骤，其实际内存复制和 GPU 成本仍需 trace，不能简单认定全部为 CPU 拷贝。

优化方向是测量消息排队、解码积压和帧年龄，再减少转换、合并显示调度或评估二进制传输。H.264 包有帧间依赖，不能任意丢包；队列策略必须处理配置包、关键帧和恢复。该问题主要适用于内嵌投屏，分离模式没有同一条前端视频绘制链路。

### 4.3 设置更新和日志仍可能占用 UI 线程

DeskFlow 已把设备查询、更新、监听和分析等一批 RPC 放到后台执行，但不是所有方法都如此：

- `save_config` 仍走同步分支；[ConfigStore.Update](../native-host/src/Infrastructure/JsonStore.cs) 读取当前配置、合并后同步写文件。
- `updateFontSetting`、`updatePanelPercent` 更新前端状态后直接发送保存请求，没有 Deskland 这种统一的参数合并与延迟落盘。
- `OnWebMessageReceived` 在业务执行前后记录 RPC 日志；[NativeLog.Event](../native-host/src/Infrastructure/NativeLog.cs) 同步序列化、脱敏并写入。
- [DiagnosticLog.Write](../native-host/src/Infrastructure/DiagnosticLog.cs) 每条日志进行脱敏、路径哈希、命名 Mutex 等待、文件检查与追加写入。后台线程写日志时也可能与 UI 线程竞争日志锁。

WebView2 的回调依赖宿主 UI 线程消息循环，耗时操作应与必须在 UI 线程执行的 WebView2/窗口调用分离。[微软线程模型文档](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/threading-model)。

优化方向：配置即时更新内存和界面，合并连续保存；日志由后台统一批量写入，保留脱敏、完整记录和轮转，并定义正常退出、队列压力和写入失败时的处理。不能以删除日志、降低记录范围代替优化，也不能把所有窗口和 WebView2 调用直接移到 `Task.Run`。

### 4.4 隐藏窗口的状态同步已有处理，投屏显示还需单独核对

[useDeviceToolStateSync.ts](../frontend/src/features/devices/useDeviceToolStateSync.ts) 已接入宿主可见性、页面可见性和设备任务事件；[deviceToolStateSync.ts](../frontend/src/features/devices/deviceToolStateSync.ts) 的兜底间隔为 60 秒。ADB 设备发现也已使用 track-devices。剪贴板轮询先比较系统 sequence，没有变化便返回。

这些现有措施不应重复列为“尚未事件化”。不过投屏启停 effect 的条件是页面、设备和分离模式，没有使用同一个宿主可见性条件，需要单独验证最小化后是否仍有视频消息、解码和 Canvas 绘制。

如果调整隐藏策略，应只暂停不需要的显示工作，保证后台录屏、日志采集、手机监听继续运行，并验证恢复后的首帧和关键帧处理。

### 4.5 DPI 和运行时版本需要区分处理

DeskFlow 当前启动代码调用旧的 `SetProcessDPIAware`；Deskland 采用 PerMonitorV2。迁移时需要连同窗口比例、截图物理坐标、拖拽边缘、独立窗口和跨屏布局一起验证。微软说明 DPI 模式变化后，应用也必须处理相应布局更新，单独更改声明不够。[微软 DPI 文档](https://learn.microsoft.com/en-us/windows/win32/hidpi/high-dpi-desktop-application-development-on-windows)。

2026-11-28 补充只读验证：通过 `GetWindowDpiAwarenessContext` 和 `GetAwarenessFromDpiAwarenessContext` 查询正在运行的 DeskFlow 主窗口，结果为 `1`（System Aware）；与 PerMonitorV2 上下文比较为 false，`GetDpiForWindow` 返回 `96`。这确认了该次运行的主窗口模式，未逐个查询 WebView2 子窗口或其他独立窗口，也未修改系统缩放和窗口位置。

现有 `windowScale` / `--df-window-scale` 用于应用全屏时的内容缩放；投屏使用 `devicePixelRatio` 配置 Canvas 像素。这些处理服务于应用内部排版或画布清晰度，不能代替宿主窗口的 PerMonitorV2。System Aware 使用系统 DPI，Windows 在窗口移到不同 DPI 显示器时可能对其做位图缩放；PerMonitorV2 则允许按目标显示器 DPI 重新布局和渲染。单屏、缩放不变时通常差异有限；混合 DPI 跨屏、运行中改变缩放或远程桌面切换时收益更明显。它主要改善清晰度、尺寸与坐标一致性，没有证据说明单独切换后能提高当前主屏的帧率。[微软对 SetProcessDPIAware 的定义](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setprocessdpiaware)。

Deskland 构建脚本使用 WebView2 SDK `1.0.4191.47`，DeskFlow 默认 SDK 为 `1.0.3856.49`。这是开发 SDK 的差异，不能等同于当前运行的 Edge/WebView2 内核版本。DeskFlow 还支持优先使用随包运行时，公平测试时应记录双方实际运行时、显示缩放和显卡环境。

## 5. 已完成的隔离日志微测试

为了避免仅凭源码把日志认定为主要原因，使用当前 `DiagnosticLog.cs` 的副本，在临时目录以 `/optimize+` 编译独立 .NET Framework 测试程序，全部写入合成内容；没有修改应用日志、用户配置或运行中的应用。

- 系统实际版本：Windows `10.0.26100`；CLR `4.0.30319.42000`。测试 exe 未携带应用清单，其 `Environment.OSVersion` 返回兼容版本，系统版本以 CIM 查询为准。
- 源码 SHA-256：`68B8AEB99D0077FE11E96D919185F02218B395F8469FF303C4011937B4D16D02`。
- 两种输入：582 字符普通文本；1121 字符模拟 RPC JSON，包含 12 条合成记录。
- 每种输入预热 30 次，每种写入方式测试 3 轮，每轮 1000 条，交替执行顺序。
- 对照实现采用 Deskland `Log.Write` 同样的目录检查、日期拼接和 `File.AppendAllText`；它没有脱敏功能，仅用于估算基础追加开销，不是替换方案。

| 输入 | 写入方式 | 三轮平均耗时 / 条 | 各轮 P95 范围 | 正式测试落盘条数 |
| --- | --- | --- | --- | --- |
| 普通文本 | 简单追加对照 | 0.052 ms | 0.074–0.089 ms | 3000 / 3000 |
| 普通文本 | 当前 DiagnosticLog | 0.309 ms | 0.446–0.505 ms | 3000 / 3000 |
| 模拟 RPC | 简单追加对照 | 0.060 ms | 0.079–0.094 ms | 3000 / 3000 |
| 模拟 RPC | 当前 DiagnosticLog | 0.541 ms | 0.791–0.828 ms | 3000 / 3000 |

**测试结果：通过，正式测试 12000 条全部落盘。** 这里只测了单线程、预热后的同步函数成本，未覆盖真实调用频率、冷磁盘、多进程锁竞争和轮转；也未包含 `NativeLog.Event` 外层的首次结构化序列化与锁等待。

单条平均耗时不足以证明明显卡顿。结果说明它确实占用调用线程时间，连续多条和竞争时值得优化；不能把两种写入函数的耗时比当作两款应用的流畅度倍数。Deskland 本身也同步写日志，没有可直接照搬的异步日志架构。

## 6. 建议验证与调整顺序

以下是待执行计划，尚未修改或验证应用行为；每项实施后在表后续写调整方向和自测结果。

| 优先级 | 项目 | 首先测量 | 调整方向 | 通过条件 | 当前状态 |
| --- | --- | --- | --- | --- | --- |
| P0 | 建立可复现基线 | 相同窗口尺寸、缩放、运行时；空闲、拖动、缩放、设置滑动、内嵌投屏、分离模式分别记录 | 记录 UI 线程耗时、帧间隔 P95/P99、长任务、GPU 合成和输入延迟 | 能区分窗口合成、业务任务和视频负载 | 待执行 |
| P1 | 配置保存和日志 | 保存请求数、UI 线程同步时长、写入和锁等待 | 配置合并保存；完整脱敏日志后台批量写入 | 连续操作最终值正确；正常退出刷盘；无日志遗漏；界面延迟改善 | 仅完成日志函数微测试 |
| P1 | 拖动与缩放 | 断开设备条件下的 UI/DWM trace；诊断版本切换透明合成做 A/B | 合并重复尺寸更新，减少移动和缩放期间不必要的页面工作；再按测量结果调整合成策略 | 保留毛玻璃、圆角、1.6 比例和动画；无灰边；帧间隔改善 | 待执行 |
| P1 | 投屏队列与绘制 | 接收包数、宿主待处理消息、解码队列、显示帧年龄 | 限制积压、改善恢复和显示调度，评估减少一次绘制和二进制传输 | 横竖屏、输入坐标和重连正确；视频不因任意丢包损坏；延迟改善 | 待执行 |
| P2 | 不可见时的显示预算 | 最小化前后包数、解码和 Canvas 绘制次数 | 暂停不可见的预览显示，恢复时正确接续 | 后台录屏/监听不受影响，恢复无黑屏 | 状态同步可见性已有；视频显示待验证 |
| P2 | PerMonitorV2 | 100% / 150% / 200% 显示缩放与跨屏 | 明确 DPI 模式并统一物理像素、CSS 像素转换 | 主窗口、截图、独立弹窗和鼠标坐标一致 | 待执行 |
| P3 | 前端状态与样式 | React Profiler、Layout/Paint trace | 只拆分实际高频更新和昂贵布局，复用稳定 props | 实测减少提交或布局成本，主题与字体规则不回退 | 待执行 |

窗口相关验证必须包含宿主重启、亮暗主题和两种强调色。绘制优化要同时覆盖主窗口、相关独立弹窗、截图和剪贴板窗口。每项比较保持同一负载和采样方法，不能只凭任务管理器的瞬时百分比判断成功。

## 7. 本次交付与限制

- 仅新增本文档，保留工作区原有修改，未改动产品代码或打包产物。
- Deskland 未作为桌面壁纸启动；本次未改变用户桌面、结束 DeskFlow 或干预设备任务。
- 已完成源码对照、官方 API 文档核对和隔离日志测试；尚无端到端帧率、窗口合成或真实投屏延迟测量。
- 文档改动检查使用 `git diff --check`；本次无前端代码改动，未运行前端构建或原生重启测试。

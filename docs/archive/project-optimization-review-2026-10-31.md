# DeskFlow 项目优化审查

> 已于 2026-11-30 归档。历史初审，已不作为当前实施清单。依赖版本、线程调度、单实例及主题等已有后续实现；未完成事项见 [当前审计](../hardcoded-parameters-audit.md)，现行边界见 [工程架构](../architecture.md)。正文保留当时结论，旧建议不构成新增协议字段的授权。

> 审查日期：2026-10-31
> 审查范围：原生 WinForms/WebView2 宿主、React 前端、本地存储、Android 工具链与单文件打包流程
> 文档性质：技术债与改进路线，不代表所有项目都必须立即配置化

## 1. 结论

当前项目已经具备可用的原生桌面应用形态，但下一阶段应优先处理安全边界、线程模型和升级机制，而不是继续堆叠功能或把所有常量都暴露成设置项。

建议按以下优先级推进：

| 优先级 | 方向 | 主要收益 |
| --- | --- | --- |
| P0 | WebView RPC 来源校验与导航限制 | 阻止非本地页面调用原生能力 |
| P0 | ADB、文件和媒体任务异步化 | 消除窗口卡死与无响应 |
| P0 | 稳定启动器、升级与单实例通信 | 避免升级后仍启动旧版本 |
| P1 | JSON 原子写入、备份与配置迁移 | 避免配置和历史损坏 |
| P1 | 统一配置模型与策略常量 | 减少默认值和限制规则不一致 |
| P1 | 剪贴板及设置写入性能优化 | 减少 UI 线程计算和磁盘写入 |
| P2 | 前端拆分、主题变量和依赖固定 | 降低迭代和回归成本 |
| P2 | 离线资源、版本管理和发布签名 | 提升可复现构建与分发体验 |

## 2. P0：WebView 原生桥安全边界

### 当前情况

- 原生桥通过 `AddScriptToExecuteOnDocumentCreatedAsync` 注入到每一个 WebView 文档：[MainForm.cs](../../native-host/src/Host/MainForm.cs#L183)。
- RPC 消息处理没有校验 `CoreWebView2WebMessageReceivedEventArgs.Source`：[MainForm.cs](../../native-host/src/Host/MainForm.cs#L230)。
- WebView 没有注册 `NavigationStarting`、`NewWindowRequested` 和权限拦截器。
- 本地资源映射使用 `CoreWebView2HostResourceAccessKind.Allow`：[MainForm.cs](../../native-host/src/Host/MainForm.cs#L188)。

### 风险

如果 WebView 因链接、脚本或未来功能被导航到外部页面，该页面可能获得原生 RPC 桥，并尝试调用文件启动、历史删除、设备操作或配置读取等本机能力。

### 建议

1. 仅允许主框架导航到 `https://deskflow.local/`。
2. 在 `OnWebMessageReceived` 中再次检查 `args.Source`。
3. 将外部链接统一交给系统浏览器，不在应用 WebView 内打开。
4. 默认拒绝摄像头、麦克风、定位等 WebView 权限请求。
5. 将本地资源访问模式收紧为同源可用的最小权限。
6. RPC 层保留明确的方法白名单，并按能力划分只读、文件、设备和系统操作。

### 验收标准

- 导航到任意非 `deskflow.local` 地址都会被取消或转交系统浏览器。
- 伪造来源的 WebMessage 无法调用任何原生方法。
- 主页面、剪贴板和截图页面功能不受影响。

## 3. P0：耗时任务阻塞 UI 线程

### 当前情况

目前只有禅道验证通过 `Task.Run` 在后台执行，其他 RPC 仍直接运行在 UI 线程：[MainForm.cs](../../native-host/src/Host/MainForm.cs#L288)。

设备工具包含多项同步等待：

| 操作 | 当前最长等待 |
| --- | ---: |
| `adb devices -l` | 6 秒 |
| 获取第三方应用列表 | 15 秒 |
| `getprop` | 6 秒 |
| 分辨率、电池、存储查询 | 每项约 5 秒 |
| ffmpeg 裁剪或拼接 | 180 秒 |

相关实现位于 [AndroidDeviceService.cs](../../native-host/src/Devices/AndroidDeviceService.cs#L67) 和 [PhoneMonitorService.cs](../../native-host/src/Devices/PhoneMonitorService.cs#L787)。

### 影响

- ADB 异常或设备响应慢时，窗口会卡死。
- WebView 无法及时重绘，用户会认为应用闪退。
- 关闭、最小化和快捷键响应也会被延迟。

### 建议

- 建立 RPC 元数据，标记 `UIThread`、`Background` 和 `LongRunning` 方法。
- ADB 查询、日志处理、视频裁剪、图片编码和文件扫描全部后台执行。
- 每个长任务接入取消令牌、统一超时和进度事件。
- 只在 UI 线程执行窗口、剪贴板和 WinForms 控件操作。
- 避免简单地把所有 RPC 放入 `Task.Run`，否则会引入 WinForms 跨线程访问问题。

## 4. P0：单文件升级、开机启动与单实例

### 当前情况

单文件启动器按内嵌包哈希释放到版本目录：[DeskFlow.Launcher.cs.txt](../../native-host/DeskFlow.Launcher.cs.txt#L30)。开机启动注册表记录的却是当前 `DeskFlow.Native.exe` 路径：[ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L231)。

应用通过固定互斥锁阻止第二实例：[Program.cs](../../native-host/src/Host/Program.cs#L29)，第二实例只退出，不会通知旧实例显示窗口或执行新版本切换。

### 风险

- 安装新包后，开机启动仍可能指向旧版本目录。
- 旧版本正在运行时，用户启动新包没有可见反馈。
- 每次内容变化会留下新的释放目录，长期使用会积累旧文件。

### 建议

1. 开机启动始终指向稳定路径下的启动器，而不是版本目录中的宿主程序。
2. 增加命名管道或窗口消息，实现第二实例通知第一实例显示页面。
3. 启动器记录当前版本，在应用退出后清理无进程占用的旧版本目录。
4. 更新时先完成原子释放，再切换当前版本指针。
5. 为升级失败保留上一版本回退入口。

## 5. P1：本地 JSON 存储可靠性

### 当前情况

以下文件均存在直接覆盖写入：

- 应用配置：[JsonStore.cs](../../native-host/src/Infrastructure/JsonStore.cs#L111)
- 剪贴板历史：[ClipboardService.cs](../../native-host/src/Services/ClipboardService.cs#L217)
- 截图历史：[ScreenshotService.cs](../../native-host/src/Services/ScreenshotService.cs#L215)

部分写入和读取异常被静默忽略，损坏的 JSON 会被当作空数据或默认配置。

### 建议

- 提供统一的 `AtomicJsonStore<T>`。
- 写入流程使用“临时文件 -> 刷盘 -> 原子替换”。
- 保留一个 `.bak` 文件，主文件损坏时自动恢复。
- 增加 `schema_version`，配置升级时执行显式迁移。
- 无法恢复时记录错误并向用户提示，不再静默丢弃历史。
- 历史元数据与图片文件删除应采用可恢复顺序，避免产生孤立文件或丢失引用。

## 6. P1：配置来源和硬编码整理

### 6.1 默认值重复

当前默认值至少分布在三处：

- [config.json](../../config.json)
- [App.tsx](../../frontend/src/App.tsx#L100)
- [MainForm.cs](../../native-host/src/Host/MainForm.cs#L23)

例如快捷键、窗口大小、字体大小和历史栏比例在多个位置分别声明，修改时容易遗漏。

建议由原生层维护唯一的强类型默认配置。前端启动时只显示加载状态，收到 `get_config` 后再渲染设置，不再复制业务默认值。

### 6.2 建议开放给用户的配置

| 配置 | 当前来源 | 建议 |
| --- | --- | --- |
| `adb.exe` 路径 | 应用目录、SDK 环境变量、`PATH` | 设置页支持自动检测和手动指定 |
| `scrcpy.exe` 路径 | 应用目录、`SCRCPY_PATH`、`PATH` | 设置页支持自动检测和手动指定 |
| `ffmpeg.exe` 路径 | 应用目录、scrcpy 目录、`FFMPEG_PATH`、`PATH` | 设置页支持自动检测和手动指定 |
| 普通录屏时长 | 固定 180 秒 | 允许选择时长，并显示设备限制 |
| 录屏码率、帧率 | 固定 `8M`、`30/60fps` | 提供质量预设，不直接暴露复杂参数 |
| 手机监听切片时长 | 固定 300 秒 | 高级设置中配置，保留合理范围 |
| 快捷启动入口 | 固定 ChatGPT、GitHub 等 | 迁移到用户可编辑列表 |
| 搜索目录 | 桌面、开始菜单、文档、下载 | 支持增加或排除目录 |

证据位置：

- 录屏限制：[AndroidDeviceService.cs](../../native-host/src/Devices/AndroidDeviceService.cs#L422)
- 监听切片与质量：[PhoneMonitorService.cs](../../native-host/src/Devices/PhoneMonitorService.cs#L19)
- 工具路径发现：[AndroidDeviceService.cs](../../native-host/src/Devices/AndroidDeviceService.cs#L973)
- 固定快捷入口：[LauncherService.cs](../../native-host/src/Services/LauncherService.cs#L93)

### 6.3 只需集中管理、不建议开放给用户的策略

以下值不适合作为普通设置项，但应该集中到内部选项类，避免散落：

- 窗口焦点保护时间和显示动画延迟。
- ADB 命令超时。
- 搜索最大深度与最大结果数。
- 截图和剪贴板缩略图尺寸。
- WebView 初始化重试次数。
- 最小窗口尺寸和布局断点。

## 7. P1：高频写入与剪贴板性能

### 设置写入

透明度和历史栏尺寸滑块在每次 `onChange` 时调用 `save_config`：[App.tsx](../../frontend/src/App.tsx#L928)。拖动一次滑块可能产生大量 RPC 和 JSON 写入。

建议：

- 前端即时更新预览。
- 持久化写入增加 200–300ms 防抖。
- 在 `pointerup`、`change` 或窗口关闭时提交最终值。
- 后端配置存储合并短时间内的连续修改。

### 剪贴板监听

剪贴板当前每 650ms 在 UI 线程轮询：[MainForm.cs](../../native-host/src/Host/MainForm.cs#L136)。遇到图片后会执行 PNG 保存、再次 PNG 编码计算哈希、生成缩略图和更新历史：[ClipboardService.cs](../../native-host/src/Services/ClipboardService.cs#L145)。

建议：

- 使用 `AddClipboardFormatListener` 和 `WM_CLIPBOARDUPDATE` 替代轮询。
- 仅在 UI 线程读取剪贴板句柄，图片编码、哈希和落盘放入后台队列。
- 对连续重复事件做去重和背压。
- 限制单张图片尺寸及历史目录总容量。

## 8. P2：前端结构与样式维护

[App.tsx](../../frontend/src/App.tsx#L74) 已超过 1200 行，同时包含主窗口、设置、剪贴板、截图编辑器和手机工具状态。设置页 JSX 也存在超长单行结构，回归和冲突概率会继续上升。

建议拆分为：

```text
frontend/src/
|- app/
|  |- AppShell.tsx
|  `- nativeApi.ts
|- features/
|  |- clipboard/
|  |- screenshot/
|  |- device-tools/
|  `- settings/
|- hooks/
|  |- useNativeRpc.ts
|  `- usePersistedSetting.ts
`- styles/
   |- tokens.css
   |- dark.css
   `- light.css
```

同时将重复颜色、边框、背景和间距整理为 CSS 变量。当前 CSS 中存在两百余处颜色字面量，亮暗主题修改容易遗漏。

## 9. P2：构建、依赖和离线能力

### 构建工具链

[build.ps1](../../native-host/build.ps1) 已固定使用官方 NuGet `Microsoft.Web.WebView2`，依赖恢复到仓库忽略的 `.packages` 缓存，不再依赖其他运行环境提供程序集。当前仍使用 Windows 固定位置的 `.NET Framework64\v4.0.30319\csc.exe` 和 WinMetadata。

后续可以迁移为 SDK 风格 `.csproj`：

- 使用 `dotnet build` 和 `dotnet publish`。
- 在 CI 中执行前端构建、原生编译、自检和打包。
- 为 NuGet 恢复增加离线缓存或内部镜像。

### 前端依赖未固定

[package.json](../../frontend/package.json#L12) 中依赖均使用 `latest`。虽然当前 lock 文件记录了具体版本，但重新解析依赖或更新 lock 时可能一次跨越多个大版本。

建议固定明确版本，CI 使用 `npm ci`，依赖升级单独提交并执行回归测试。

### 在线字体

[styles.css](../../frontend/src/styles.css#L1) 启动时请求 Google Fonts，与“本地优先”和离线运行目标不一致，也可能在受限网络中产生延迟。

建议使用系统字体，或将确实需要的字体文件随应用一起发布。

## 10. P2：禅道凭据边界

密码在磁盘中已经使用 Windows DPAPI 加密，这是正确方向。但读取配置时，后端会解密密码并返回前端：[ZentaoConfigService.cs](../../native-host/src/Services/ZentaoConfigService.cs#L48)，随后保存在 React 状态中：[App.tsx](../../frontend/src/App.tsx#L476)。

建议：

- `get_zentao_config` 只返回 `has_password`，不返回明文密码。
- 输入框用固定圆点表示已保存密码。
- 用户未修改密码时，验证和保存操作由后端直接使用原密文解密值。
- 用户输入新密码时才替换已有凭据。
- token 继续保持只在请求生命周期内使用，不落盘。

## 11. P2：版本与发布信息

版本号目前出现在前端、`package.json`、启动器程序集属性和说明文档中，例如 [App.tsx](../../frontend/src/App.tsx) 和 [DeskFlow.Launcher.cs.txt](../../native-host/DeskFlow.Launcher.cs.txt#L11)，发布时仍可能遗漏同步。

建议：

- 使用单一 `version.json` 或构建参数生成前端与程序集版本。
- 构建产物写入 commit、构建时间和渠道信息。
- 构建时自动生成界面和说明文档使用的版本信息。
- 正式分发前增加 Authenticode 签名，减少 SmartScreen 警告。

## 12. 建议配置模型

配置不应继续作为无类型的扁平键集合扩张。建议逐步迁移为分组模型：

```json
{
  "schema_version": 2,
  "general": {
    "theme": "dark",
    "startup_enabled": false
  },
  "window": {
    "width": 1325,
    "height": 979,
    "opacity": 1.0
  },
  "clipboard": {
    "history_limit": 100,
    "popup_width_percent": 100
  },
  "screenshot": {
    "output_directory": "%USERPROFILE%\\Pictures\\DeskFlow",
    "history_height_percent": 100
  },
  "device_tools": {
    "adb_path": "",
    "scrcpy_path": "",
    "ffmpeg_path": "",
    "recording_profile": "balanced",
    "monitor_segment_seconds": 300
  },
  "hotkeys": {
    "main": "ctrl+shift+space",
    "screenshot": "ctrl+`",
    "clipboard": "ctrl+shift+v"
  }
}
```

禅道密码等敏感信息继续单独存储，不应进入普通配置 JSON。

## 13. 实施路线

### 第一阶段：安全与稳定性

- 限制 WebView 导航和 RPC 来源。
- 建立后台 RPC 调度与取消机制。
- 修复稳定启动器、开机启动和第二实例通信。
- 为关键 JSON 增加原子写入、备份和日志。

### 第二阶段：配置与性能

- 建立强类型配置模型和迁移器。
- 增加工具路径及录屏质量设置。
- 设置写入防抖。
- 剪贴板改为系统消息驱动并异步处理图片。

### 第三阶段：工程化

- 迁移到 `.csproj` 和 NuGet WebView2。
- 拆分前端页面、hooks 和样式 token。
- 固定依赖并建立 CI。
- 统一版本信息、签名和发布产物。

## 14. 测试与验收补充

当前原生自检主要确认页面挂载和 API 返回类型，还需要增加：

- 非法 WebView 来源调用 RPC 的拒绝测试。
- ADB 超时期间窗口仍可响应的测试。
- 配置写到一半中断后的备份恢复测试。
- 单文件从旧版本升级到新版本的测试。
- 开机启动始终指向当前稳定启动器的测试。
- 第二实例唤起已有窗口的测试。
- 大图片连续写入剪贴板时的内存和响应测试。
- 禅道密码不会返回前端的安全测试。

完成 P0 和 P1 后，再继续扩展业务功能，整体风险会显著降低。

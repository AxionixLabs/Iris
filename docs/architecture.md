# Iris 工程架构

Iris 保留 React + TypeScript 与 WinForms + WebView2 的现有技术栈。当前优化重点是明确依赖方向、隔离平台代码，并让新增功能落在可定位的模块中，而不是更换框架。

## 总体边界

```text
React UI
  -> app / domain / shared
  -> platform/nativeApi
  -> WebView2 RPC
  -> Host/ApiRouter
  -> Devices / Services
  -> Platform abstractions
  -> Platform/Windows + Infrastructure / Interop
```

前端不能直接访问 Windows、文件系统或 Android 工具；所有平台能力统一经过 `platform/nativeApi.ts` 和原生 RPC。原生服务不依赖 React 页面结构，只返回可序列化的数据。

## 前端

`frontend/src` 按以下职责组织：

- `app`：业务启动配置、功能可见性和跨页面状态的读写。
- `themes`：主题包、自动目录、按需加载、ThemeManager、Provider 和设计 Tokens 解析。
- `features`：设备同步、提单轮询、录屏预览、测试包等功能逻辑。
- `components`：布局、页面、截图和弹窗展示组件。
- `domain`：业务类型、提交任务状态、草稿持久化和领域规则。
- `platform`：WebView2 原生 API 的发现、类型声明和调用入口。
- `shared`：格式化、字节处理等不依赖业务的纯函数。
- `App.tsx`：页面编排、交互状态和组件渲染。

新增原生调用应先扩展 `NativeApi`，再由页面调用。可复用业务规则应放入 `domain`，与具体页面无关的函数放入 `shared`。

启动先读取配置并准备选中的主题，再挂载 App；公共层只同步读取轻量目录与预览，完整配置、CSS、图标和品牌由包内 `index.ts` 管理。动态场景由包内 `loadScene` 提供，独立窗口只加载基础主题。主题切换、失败回滚和窗口配置同步由 ThemeManager 统一协调，规范见 [主题包](theme-packages.md) 与 [加载验收](theme-package-loading.md)。

## 原生宿主

`native-host/src` 按以下职责组织：

- `Host`：进程入口、WinForms 主窗口、WebView2 生命周期和 RPC 路由。
- `Devices`：ADB 设备、scrcpy 视频流、logcat 与监听会话。
- `Services`：剪贴板、截图、快捷启动、禅道配置、测试包、应用更新及桌面日志服务。
- `Infrastructure`：本地 JSON、日志、子进程生命周期等技术设施。
- `Interop`：Windows P/Invoke 声明。
- `Platform/Abstractions`：桌面集成、系统路径、全局快捷键、设备工具、应用发现、通知和子进程托管契约。
- `Platform/Windows`：注册表、WinGet、Windows Job Object、Win32 热键等 Windows 实现。

`Host` 负责创建 `IPlatformServices` 并组合服务。`ApiRouter`、`LauncherService` 和
`AndroidDeviceService` 只通过平台契约访问桌面能力，不得新增注册表、`cmd.exe`、
WinGet 或 Windows Job Object 的直接调用。窗口渲染、剪贴板、截图和媒体处理仍是
Windows 宿主能力，后续迁移时应继续下沉到对应的平台实现。

## 构建约束

```powershell
cd frontend
npm.cmd ci
npm.cmd run typecheck
cd ..
.\native-host\build.ps1
```

`build.ps1` 会递归编译 `native-host/src`，不会将 `tests` 编入正式宿主。只有发布时才运行 `native-host/package.ps1`。

## 应用更新

仓库根目录 `version.json` 是运行时和发布版本的来源。`package.ps1` 除首次
分发使用的单文件入口外，还生成完整更新 ZIP 和 `Version.json` 接口响应示例。
应用复用当前缺陷分析环境的 origin，通过
`GET /deskflow/Version?currentVersion=<当前版本>` 检查更新，随后由
`UpdateService` 执行下载、大小限制、SHA-256 校验和安全解压；运行中
不覆盖当前版本。客户端通过安装目录中的 `pending-update.json` 记录候选版本。
立即更新时，`Iris.Updater.exe` 等待宿主退出并重启固定启动器。下次启动更新时，
关闭窗口仍可缩到托盘，用户退出后重新打开应用才会试启动候选版本。
WebView2、React 首屏和本地 RPC 验收通过后，宿主原子更新 `current.json`。
候选版本崩溃或超时时，原宿主继续启动，并阻止同一份失败候选重复应用。

已安装的调试版在设置中的运行环境选择「本地调试」后，可联调后台无感更新。
原生宿主启动约一分钟后检查，通常每六小时复查，网络失败时从五分钟开始退避，
最长一小时。后台联调从本机更新接口下载 `-debug` 全量 ZIP，核对清单字节数、
SHA-256 和包结构后自动安排下次启动应用。设置页显示下载进度和待应用状态，
点击待应用状态可手动立即重启。正式渠道在签名发行清单接通前沿用手动更新。

版本目录保留在用户选择的安装目录下的 `App` 子目录，用户数据继续使用
`%APPDATA%\Iris` 和 `%LOCALAPPDATA%\Iris`，因此升级与回滚不会迁移配置。
安装包由 Inno Setup 7（`Iris.Setup.iss`）构建，向用户目录释放轻量启动器
`Iris.exe` 并自动登记标准卸载程序；卸载时按安装清单及受控白名单清理安装目录、
Iris 快捷方式和属于该安装路径的开机启动项，默认保留用户数据（也可选择清除）。

依赖使用精确版本并由 `package-lock.json` 锁定。升级 React、Vite、TypeScript 或 WebView2 时，应单独提交并完成前端构建、原生构建和冒烟测试。

## macOS 迁移

macOS 平台拆分、测试门禁和实时进度统一维护在
[macos-migration-progress.md](./macos-migration-progress.md)。每完成一个平台能力，必须先执行该文档定义的自动化与人工测试，再同步能力表和进度日志。

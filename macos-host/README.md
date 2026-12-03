# DeskFlow macOS Host

AppKit + WKWebView 宿主，加载共享 React 前端，通过 Unix domain socket 调用独立 .NET Worker。本地构建面向 Apple Silicon、macOS 13 及以上；其他系统版本未完成兼容性验证。

## 已实现范围

- 原生应用菜单、Command 编辑快捷键、最小化/全屏、关闭窗口后保持进程、Dock 重新打开；Command+0 返回主界面。
- Carbon 全局快捷键：默认 Command+Shift+Space 唤起、Command+Shift+2 截图、Command+Shift+V 剪贴板。保存快捷键时注册失败会返回错误。
- AppKit 文本/图片剪贴板历史、持久化、去重、复制和清空；忽略声明为私密、临时或自动生成的内容。剪贴板视图目前复用主窗口，尚非独立 NSWindow。
- 原生区域/窗口截图选择、系统权限检查、NSOpenPanel 输出目录选择；导入后复用前端编辑和 Worker 历史保存。
- 使用 SMAppService 管理登录启动，返回系统实际状态，可能需要系统设置批准。
- 系统外观与共享主题同步；透明度设置控制前端面板，不降低整窗文字透明度。

设备能力见 `../macos-worker/README.md`。已接入提单配置、Android AI 一键提单和历史记录提单，复用共享前端并在主窗口中展示提单弹窗；补充图片使用原生 NSOpenPanel。iOS 设备尝试通过 `idevicescreenshot` 在主窗口显示低帧率实时预览；若设备未挂载匹配的 Developer Disk Image，界面会在有限重试后显示原因和处理建议，触控控制仍不支持。DeviceMesh 复用 Windows 的局域网服务地址，在主内容区使用独立 WKWebView 展示，离开页面 30 秒后释放；服务不可达时显示连接错误。Windows 分离窗口编排、AI 全局快捷键和自动更新尚未适配，未实现 RPC 返回错误。

## iOS 双模式

原生镜像与 WDA 独立控制的安装依赖、现有 Runner 注册、运行方式和验收边界见 [iOS 独立控制模式](../docs/ios-independent-control.md)。该模式只复用设备上已安装的 Runner，不在运行时构建、签名或安装 WDA。下方较早日期的 iOS 限制为历史记录。

## DeskFlow Canvas

从侧边栏「Canvas」打开。顶部「更多操作」可以打开独立窗口。拖动设备标题栏排序，或聚焦设备标题后按 `Option` 加方向键移动。选中设备标题可切换提单行。截图优先取最近一秒的画面，必要时等待对应设备的新帧。超时会指出对应设备。两端日志以设备 ID 查找现有采集记录，未采集的一端会在公共提单草稿中标明。

Canvas 与手机工具共享同一设备的 scrcpy 或 WDA 会话。外置 scrcpy 占用该 Android 设备时，需要先关闭该外置画面。iPhone 需要已配置、签名有效的 WDA。

公共提单收到服务端确认的 Bug 编号后触发后台清理。采集切换日志文件并保留设备连接和录屏。未完成任务、运行诊断、外部应用原始日志及清理边界后产生的数据均保留。

## 构建

在仓库根目录执行，需要 Node、Swift 和 .NET 8 SDK：

```sh
cd frontend
npm ci
npm run typecheck
npm run build
cd ..
dotnet publish macos-worker/DeskFlow.Worker.csproj -c Release -r osx-arm64 --self-contained true -o macos-worker/bin-self-contained
swift test --package-path macos-host
./macos-host/package-app.sh
open macos-host/dist/DeskFlow.app
```

脚本将已构建前端和自包含 Worker 放入应用，并使用本机有效的 Apple Development 证书签名。也可通过 `DESKFLOW_CODESIGN_IDENTITY` 指定其他有效签名身份。屏幕录制授权依赖稳定的签名要求，因此缺少证书时打包会失败，不再退回每次构建都改变身份的 ad-hoc 签名。本地开发包不是 Developer ID 签名或 Apple 公证的发布包。

开发时可通过 `DESKFLOW_WORKER_PATH`、`DESKFLOW_FRONTEND_DIR` 指定资源。配置和日志在 `~/Library/Application Support/DeskFlow/`；Worker 支持 `DESKFLOW_DATA_DIR` 隔离测试数据。

## 验证边界

截图需要系统设置“隐私与安全性 → 屏幕与系统音频录制”权限，必要时重启。本次机器尚未授权，已验证权限不足的错误提示，未完成系统截图选区/取消/保存的端到端验证。浏览器测试图片不代表系统截图成功。

2026-11-23：前端类型检查/构建、Swift 剪贴板与快捷键解析测试、隔离 Worker 实机冒烟通过。重启打包应用后确认 Pixel 9 画面在 WKWebView 显示，录屏按钮可启动/停止并保存可解析 MP4，原生菜单能打开剪贴板。亮暗主题、浅粉/深紫强调色、窄窗口和截图编辑界面通过浏览器夹具验证。Command+Q 后宿主与 Worker 均退出，重新启动后可用；剪贴板视图可用 Command+0 返回主界面。全局快捷键的解析和注册路径已检查，但自动化按键未确认触发，仍需物理键盘验证；已有配置中的 Control 快捷键会保留。登录启动仍需目标机器验证；iOS 未接入实机。


## 2026-11-23 异常退出修复

当天 09:39:15、13:40:58 的宿主崩溃报告均为 `SIGABRT`，触发线程为 `com.deskflow.worker-client-reader`，调用栈指向 `NSConcreteFileHandle.availableData` / `WorkerClient.readAvailable(from:)`。旧版在独立读队列读取、在另一队列关闭连接，存在关闭后继续读取的竞态；此处的 Objective-C 异常不能由 Swift 的 `do/catch` 捕获。14:00:45 退出旧版时再次产生相同报告，报告中的二进制 UUID 与修复包不同。

通信改为由 `WorkerSocket` 在同一串行队列中读写和关闭，取消读事件后再释放描述符；同时忽略旧连接与旧进程的迟到回调，设置 `SO_NOSIGPIPE`，把断连转为可处理错误及后台重连。保持 macOS 关闭窗口后驻留、Command+Q 完整退出的行为。

验证：`swift test --package-path macos-host` 共 6 项测试通过，包含 300 次带待读事件的关闭循环、对端关闭后写入，以及真实测试子进程异常退出后重启并恢复 RPC。Release 打包和 `codesign --verify --deep --strict` 通过；修复包实际启动识别 Pixel 9 并显示后台可用，Command+Q 后宿主及 Worker 均退出，再启动后恢复设备连接。验证期间未发现修复包的新崩溃报告。后台异常退出测试使用隔离子进程，未强制中断正在采集的实际设备 Worker；这些检查不等于长期稳定性保证。


## 2026-11-23 原生窗口按钮与快捷键

macOS 只使用 AppKit 标题栏自带的红、黄、绿窗口按钮，前端不再渲染重复的 Windows 风格最小化、全屏和关闭按钮。平台判断优先使用启动时注入的原生桥，避免配置返回前短暂显示重复按钮。绿色按钮保留系统的缩放/全屏行为。

| 快捷键 | 行为 |
| --- | --- |
| Command+M | 最小化当前窗口 |
| Control+Command+F | 进入或退出全屏 |
| Command+W | 关闭当前窗口，应用保持运行 |
| Command+0 | 显示/恢复 DeskFlow 主界面 |
| Command+Q | 退出应用，同时停止后台 Worker |

窗口命令通过 AppKit 菜单和响应链执行。`DeskFlowWebView` 优先处理窗口菜单和应用菜单的 Command 快捷键，避免手机键盘输入框将其吞掉或转发给 Android；编辑命令仍沿用 WebKit 的响应处理。“窗口 → 缩放”使用系统原生操作，未另设自定义快捷键。这些应用内快捷键与全局唤起/截图/剪贴板快捷键分开验证。

验证：前端类型检查和构建、Swift 构建及 6 项测试、Release 打包和签名检查通过。打包应用中实测手机输入框聚焦时的 Command+M、Command+0、Control+Command+F、Command+W、Command+Q；日志确认最小化、恢复、进入/退出全屏和关闭，Command+Q 后进程检查确认宿主与 Worker 均已退出。原生绿色按钮的缩放动作可用。亮暗主题分别检查浅粉和深紫强调色，未出现重复窗口按钮；测试后恢复原有暗色/麂棕配置和窗口尺寸。重新启动后 Pixel 9 在线、后台服务可用。系统截图端到端和全局快捷键的验证限制仍见上文。

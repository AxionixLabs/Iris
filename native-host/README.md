# Iris Native Host

原生宿主使用 WinForms 承载 WebView2，通过受控的 `window.irisNative.api` RPC 桥连接 React 界面与 Windows、文件和 Android 设备能力。

任务栏按钮控制主页面的最小化与恢复，普通模式和分离模式都保留可恢复的任务栏按钮。
通知区域（“显示隐藏的图标”中）的 Iris 图标在分离模式下展开右下角设备状态浮窗，
重复点击保持浮窗展开，不改变主页面当前的显示或最小化状态。托盘右键菜单的“打开 Iris”
打开主页面。浮窗沿用现有自动收起和关闭行为。

源代码按职责放在 `src` 下：

- `Host`：程序入口、主窗口和 RPC 路由。
- `Devices`：ADB、scrcpy、日志、录屏和设备控制。
- `Services`：剪贴板、截图、快捷启动与禅道配置。
- `Infrastructure`：JSON 存储、原生日志和子进程回收。
- `Interop`：Windows API 声明。
- `Platform/Abstractions`：平台无关的桌面能力契约。
- `Platform/Windows`：路径、启动项、全局快捷键、环境工具和进程托管的 Windows 实现。

宿主只在启动阶段创建 `WindowsPlatformServices`。业务服务通过 `IPlatformServices`
获取系统能力，以便后续增加 macOS 宿主时复用设备、日志和提单逻辑。

## 构建与运行

在仓库根目录执行：

```powershell
.\native-host\build.ps1
.\native-host\bin\Iris.Native.exe
```

构建脚本会完成以下工作：

1. 构建 `frontend`。
2. 将固定版本的官方 WebView2 SDK 恢复到 `.packages` 缓存。
3. 使用 Windows .NET Framework 编译器生成 x64 宿主。
4. 将前端资源和 WebView2 加载组件复制到 `native-host\bin`。

运行时仍使用系统安装的 WebView2 Runtime，不会重复打包浏览器内核。

窗口入口回归使用隔离配置，不连接真实手机：

```powershell
.\native-host\tests\Run-MainWindowVisibilitySmoke.ps1
```

该测试覆盖普通/分离模式的主页面最小化与恢复、托盘重复点击展开浮窗、主页面状态保持和截图期间保护。

## 分发包

```powershell
.\native-host\package.ps1 -ReleaseNotes "本次更新内容"
```

输出到 `dist\Iris-<version>-<installer-hash6>\`。安装器内嵌宿主、卸载器、前端资源和 WebView2 加载组件，
首次运行时允许用户选择安装目录和桌面快捷方式，并按版本与内容哈希释放到所选目录的
`App` 子目录。安装后会写入当前用户的 Windows 卸载注册项；卸载默认保留应用数据。
`ReleaseNotes` 为必填项；多条更新内容可通过字符串数组传入，并会同步写入更新接口元数据。
本地执行 `start-debug.ps1` 时，会生成允许在“设置 → 启动与记录”编辑运行时版本的
调试构建。`package.ps1` 只生成线上包，并会拒绝通过 `-SkipBuild` 打包调试构建。
线上包默认隐藏版本编辑入口，可通过设置页版本图标连续点击 5 次显式解锁。

当前发布脚本生成单一制品目录：

```text
dist\Iris-<version>-<installer-hash6>\releases\latest.json
dist\Iris-<version>-<installer-hash6>\releases\<version>\Iris-<version>-<installer-hash6>.exe
dist\Iris-<version>-<installer-hash6>\releases\<version>\Iris-<version>-<zip-hash6>.zip
dist\Iris-<version>-<installer-hash6>\releases\<version>\Version.json
dist\Iris-<version>-<installer-hash6>\releases\<version>\SHA256SUMS.txt
```

`hash6` 是各自文件 SHA-256 的后六位，安装器与 ZIP 的哈希分别计算。
`Version.json` 记录更新清单字段（由 `downloadUrl` 指向更新 ZIP 文件名）。
调试便携包及其解压目录也使用 `Iris-<version>-<hash6>`，版本号保留 `-debug` 标记。

安装器 EXE 由 Inno Setup 7（`Iris.Setup.iss`）打包（需在本机安装 Inno Setup 7，或通过
`-InnoSetupCompiler` / `IRIS_ISCC_PATH` 指定 `ISCC.exe`）。首次运行后会在
用户选择的安装目录建立轻量启动器 `Iris.exe`、`current.json` 和版本目录。
后续应用更新下载完整 ZIP，校验接口返回的 SHA-256 后释放到新版本目录，再由
`Iris.Updater.exe` 等待主程序退出、切换 `current.json` 并重启。用户配置、
WebView2 Profile、日志和手机工具数据不会随版本切换被覆盖。

发布更新时必须先修改仓库根目录的 `version.json`，执行 `package.ps1`，再上传
更新 ZIP。应用根据当前缺陷分析环境的协议、主机和端口，通过
`GET /deskflow/Version?currentVersion=<当前版本>` 检查更新；
产物目录中的 `Version.json` 是接口响应示例，可用于部署和联调。接口在需要更新时返回
`updateAvailable`、`latestVersion`、`downloadUrl`、`sha256` 和 `size`。正式部署应
使用 HTTPS；内网 HTTP 部署需要在后续接入响应签名后再开放无人值守更新。

## Android 工具

手机工具依赖 `adb`，录屏依赖 `scrcpy`，视频裁剪和缺陷截图可以使用 `ffmpeg`。工具可放在应用目录、Android SDK 目录或系统 `PATH` 中。

环境检测按进程、当前用户和系统的 `PATH` 顺序查找，每次检测都会重读用户和系统保存的值。升级工具后，即使启动器仍保留旧环境，也能通过“重新检测”找到新目录，无需注销 Windows。scrcpy 目录必须同时包含 `scrcpy.exe` 和 `scrcpy-server`。路径查找回归可运行 `.\native-host\tests\Run-DeviceToolDiscoverySmoke.ps1`，使用临时文件模拟旧路径及安装后的新路径，不修改系统环境变量。

当前选中的已连接设备会自动启动常驻日志和录屏采集。实时屏幕直接连接 scrcpy server，通过 WebCodecs 解码 H.264 并绘制到 WebView2 Canvas，支持触摸、滑动、键盘输入和电源控制。

采集数据保存在：

```text
%USERPROFILE%\Documents\Iris\DeviceTools
```

手机监听数据按设备和开始时间分目录保存，日志进行滚动限制，录屏以分片方式保留最近的有效窗口。AI 提交流程会按缺陷时间生成截图、裁剪录屏，并以 multipart 附件提交日志、录屏、缺陷截图和补充图片。

设备提单中的默认当前帧支持删除和恢复，删除后调整时间轴不会自动加回；实际结果至少保留一张图片才可提交。选择替换实际图后原生不再补回已删帧，详细规则和自测见[实际结果图片说明](../docs/submission-actual-images.md)。

提单记录、日志记录复用一键提单的独立窗口框架，支持任务栏、最小化、重复打开激活及统一主题。提单状态由主窗口统一查询和写入，日志窗口绑定设备并通过事件刷新；详细行为和分项自测见[记录独立窗口说明](../docs/independent-record-windows.md)。

“设置 → 提单配置 → 提单回显”默认开启，对应本地配置 `submission_echo`。提交时原生宿主读取当前配置，向 `/submissions` 显式发送 `echo=true/false`：开启时等待 `awaiting_confirmation`，由用户确认提单或重新分析；关闭时跟踪服务端自动提单或钉钉通知的结果，不调用 `/confirm`。模式随任务持久化，后续切换开关不影响已有任务；确认接口返回 `410 analysis_expired` 时将任务标为已过期。

## 本地存储

手机工具页的测试包卡片支持查询最新/历史版本、下载到电脑和向当前 Android 设备安装 APK。
接口认证、下载路径与自测见[测试包说明](../docs/test-packages.md)。

- 配置和历史：`%APPDATA%\Iris`
- WebView2 Profile：`%LOCALAPPDATA%\Iris\WebView2Native`
- 原生日志：`%LOCALAPPDATA%\Iris\native.log`
- 更新助手日志：`%LOCALAPPDATA%\Iris\update.log`
- 历史日志归档：`%LOCALAPPDATA%\Iris\Logs\`，达到 10 MiB 后滚动归档，不自动删除历史文件。

诊断日志在写盘前统一脱敏，包含 RPC 请求/结果/耗时，以及更新检测、HTTP 响应、下载、校验和应用更新过程。排查关键词和自测记录见 [日志说明](../docs/logging.md)。

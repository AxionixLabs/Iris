# DeskFlow Native Host

原生宿主使用 WinForms 承载 WebView2，通过受控的 `window.deskflowNative.api` RPC 桥连接 React 界面与 Windows、文件和 Android 设备能力。

源代码按职责放在 `src` 下：

- `Host`：程序入口、主窗口和 RPC 路由。
- `Devices`：ADB、scrcpy、日志、录屏和设备控制。
- `Services`：剪贴板、截图、快捷启动与禅道配置。
- `Infrastructure`：JSON 存储、原生日志和子进程回收。
- `Interop`：Windows API 声明。

## 构建与运行

在仓库根目录执行：

```powershell
.\native-host\build.ps1
.\native-host\bin\DeskFlow.Native.exe
```

构建脚本会完成以下工作：

1. 构建 `frontend`。
2. 将固定版本的官方 WebView2 SDK 恢复到 `.packages` 缓存。
3. 使用 Windows .NET Framework 编译器生成 x64 宿主。
4. 将前端资源和 WebView2 加载组件复制到 `native-host\bin`。

运行时仍使用系统安装的 WebView2 Runtime，不会重复打包浏览器内核。

## 分发包

```powershell
.\native-host\package.ps1
```

输出为 `dist\DeskFlow.exe`。启动器内嵌宿主、前端资源和 WebView2 加载组件，并按内容哈希释放到 `%LOCALAPPDATA%\DeskFlow\App`。

## Android 工具

手机工具依赖 `adb`，录屏依赖 `scrcpy`，视频裁剪和缺陷截图可以使用 `ffmpeg`。工具可放在应用目录、Android SDK 目录或系统 `PATH` 中。

当前选中的已连接设备会自动启动常驻日志和录屏采集。实时屏幕直接连接 scrcpy server，通过 WebCodecs 解码 H.264 并绘制到 WebView2 Canvas，支持触摸、滑动、键盘输入和电源控制。

采集数据保存在：

```text
%USERPROFILE%\Documents\DeskFlow\DeviceTools
```

手机监听数据按设备和开始时间分目录保存，日志进行滚动限制，录屏以分片方式保留最近的有效窗口。AI 提交流程会按缺陷时间生成截图、裁剪录屏，并以 multipart 附件提交日志、录屏、缺陷截图和补充图片。

## 本地存储

- 配置和历史：`%APPDATA%\DeskFlow`
- WebView2 Profile：`%LOCALAPPDATA%\DeskFlow\WebView2Native`
- 原生日志：`%LOCALAPPDATA%\DeskFlow\native.log`

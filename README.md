# Iris

Iris 是基于 **WinForms + WebView2 + React + TypeScript** 的 Windows 桌面效率工具，原生宿主负责窗口、系统快捷键、本地数据、剪贴板、截图和 Android 设备能力。

## 主要功能

- 多 Android 设备识别、实时投屏、触摸、键盘与电源控制
- 设备连接后自动常驻抓取日志和录屏，并支持 AI 一键提单
- 日志记录、缺陷节点预览、录屏裁剪、截图和补充附件
- 文本与图片剪贴板历史、搜索及快捷复制
- 全屏区域截图、实时标注、保存、复制和截图历史
- Aether 页面、禅道连接和提示词模板管理
- 亮色/暗色主题、主题色、字体、窗口透明度和 Acrylic
- 系统托盘、全局快捷键、开机启动及睡眠恢复后的热键重注册

## 环境要求

- Windows 10/11 x64
- Node.js 20.19+
- Microsoft Edge WebView2 Runtime
- Windows 自带的 .NET Framework 4.x C# 编译器
- 手机工具需要 Android Platform Tools；录屏和媒体处理建议安装 scrcpy 与 ffmpeg

构建脚本会从 NuGet 恢复固定版本的 `Microsoft.Web.WebView2` SDK 到仓库忽略的 `.packages` 缓存目录。

## 构建

首次构建先安装前端依赖：

```powershell
cd frontend
npm ci
cd ..
```

构建前端和原生宿主：

```powershell
.\native-host\build.ps1
```

输出文件：

```text
native-host\bin\Iris.Native.exe
```

## 启动

```powershell
.\native-host\bin\Iris.Native.exe
```

应用首次启动进入手机工具，后续启动恢复退出前的主页面。后台启动可使用：

```powershell
.\native-host\bin\Iris.Native.exe --hidden
```

## 打包

正式版本以根目录 `version.json` 为准。升版时在仓库根目录执行以下命令，示例版本号请替换为目标版本。脚本同步前端包和锁文件中的项目版本，保留依赖版本。

```powershell
.\set-version.ps1 -Version 0.2.6
```

仅在需要发布时运行以下命令，同版本重新构建可跳过升版步骤。

```powershell
.\native-host\package.ps1 -ReleaseNotes "本次更新内容"
```

输出到 `dist\Iris-<version>-<installer-hash6>\`，安装器和更新包分别命名为
`Iris-<version>-<hash6>.exe` 和 `Iris-<version>-<hash6>.zip`；
`hash6` 是对应文件 SHA-256 的后六位。首次运行会显示安装向导，用户可以选择安装目录；
安装时可选择是否创建桌面快捷方式。安装完成后由该目录中的固定启动器启动应用，
并注册到 Windows“已安装的应用”；卸载程序会移除程序文件、快捷方式和启动项，
默认保留用户配置、日志与缓存。目标机器不需要 Node.js 或开发工具。
更新日志为必填项，至少需要提供一条非空内容。

需要验证更新逻辑时，直接启动本地调试构建：

```powershell
.\native-host\start-debug.ps1
```

本地调试构建默认使用项目版本，可在“设置 → 启动与记录”修改运行时版本号。正式打包默认重新构建并隐藏该入口。
需要在正式安装中验证更新时，可在设置页连续点击版本号旁的
Iris 图标 5 次开启调试模式。

## 默认快捷键

- `Ctrl+Shift+Space`：显示主窗口
- `Ctrl+Shift+B`：打开手机工具并进入 AI 一键提单流程
- `Ctrl+Shift+V`：显示剪贴板历史
- `Ctrl+\``：进入全屏截图
- `Ctrl+Alt+Shift+1`：切换透明控件调试模式

快捷键可以在设置页录入并立即生效。

## 本地数据

- WebView2 数据目录：`%LOCALAPPDATA%\Iris\WebView2Native`
- 配置和历史数据：`%APPDATA%\Iris`
- 手机工具数据：`%USERPROFILE%\Documents\Iris\DeviceTools`
- 默认截图目录：`%USERPROFILE%\Pictures\Iris`

## 项目结构

```text
Iris/
|- native-host/            # WinForms + WebView2 原生宿主
|  |- src/
|  |  |- Host/             # 窗口、启动入口和原生 RPC 路由
|  |  |- Devices/          # Android、scrcpy、日志和录屏能力
|  |  |- Services/         # 剪贴板、截图、启动器和禅道服务
|  |  |- Infrastructure/   # 存储、日志和进程生命周期
|  |  `- Interop/          # Windows 原生 API
|  |- tests/               # 原生冒烟测试
|  `- build.ps1            # 前端与宿主构建
|- frontend/src/
|  |- app/                 # 应用配置和启动状态
|  |- domain/              # 业务类型、提交状态和领域规则
|  |- platform/            # WebView2 原生桥接
|  |- shared/              # 无业务依赖的通用函数
|  `- App.tsx              # 页面编排和界面状态
|- docs/                   # 设计和工程文档
`- config.json             # 默认配置
```

工程分层和依赖规则见 [docs/architecture.md](docs/architecture.md)，原生宿主细节见 [native-host/README.md](native-host/README.md)。

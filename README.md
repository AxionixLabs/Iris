# DeskFlow

DeskFlow 是基于 **WinForms + WebView2 + React + TypeScript** 的 Windows 桌面效率工具，原生宿主负责窗口、系统快捷键、本地数据、剪贴板、截图和 Android 设备能力。

## 主要功能

- 多 Android 设备识别、实时投屏、触摸、键盘与电源控制
- 设备连接后自动常驻抓取日志和录屏，并支持 AI 一键提单
- 日志记录、缺陷节点预览、录屏裁剪、截图和补充附件
- 文本与图片剪贴板历史、搜索及快捷复制
- 全屏区域截图、实时标注、保存、复制和截图历史
- DeviceMesh 页面、禅道连接和提示词模板管理
- 亮色/暗色主题、主题色、字体、窗口透明度和 Acrylic
- 系统托盘、全局快捷键、开机启动及睡眠恢复后的热键重注册

## 环境要求

- Windows 10/11 x64
- Node.js 18+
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
native-host\bin\DeskFlow.Native.exe
```

## 启动

```powershell
.\native-host\bin\DeskFlow.Native.exe
```

应用首次启动进入手机工具，后续启动恢复退出前的主页面。后台启动可使用：

```powershell
.\native-host\bin\DeskFlow.Native.exe --hidden
```

## 打包

仅在需要发布时运行：

```powershell
.\native-host\package.ps1
```

输出为 `dist\DeskFlow.exe`。单文件启动器首次运行会将应用释放到 `%LOCALAPPDATA%\DeskFlow\App`，目标机器不需要 Node.js 或开发工具。

## 默认快捷键

- `Ctrl+Shift+Space`：显示主窗口
- `Ctrl+Shift+V`：显示剪贴板历史
- `Ctrl+\``：进入全屏截图
- `Ctrl+Alt+Shift+1`：切换透明控件调试模式

快捷键可以在设置页录入并立即生效。

## 本地数据

- WebView2 数据目录：`%LOCALAPPDATA%\DeskFlow\WebView2Native`
- 配置和历史数据：`%APPDATA%\DeskFlow`
- 手机工具数据：`%USERPROFILE%\Documents\DeskFlow\DeviceTools`
- 默认截图目录：`%USERPROFILE%\Pictures\DeskFlow`

## 项目结构

```text
DeskFlow/
|- native-host/            # WinForms + WebView2 宿主、服务及构建脚本
|  |- MainForm.cs          # 窗口、WebView2、快捷键和原生 RPC
|  |- ApiRouter.cs         # 原生 API 路由
|  |- *Service.cs          # 剪贴板、截图、设备、监听和禅道服务
|  |- tests/               # 原生冒烟测试
|  `- build.ps1            # 前端与宿主构建
|- frontend/               # React + TypeScript 界面
|- docs/                   # 设计和工程文档
`- config.json             # 默认配置
```

更多原生宿主细节见 [native-host/README.md](native-host/README.md)。

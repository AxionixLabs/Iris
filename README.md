# DeskFlow MVP

基于 **原生 WinForms + WebView2 + React + TypeScript + Vite** 的 Windows 桌面效率工具。原 Python/pywebview 入口仍保留为迁移期回退方案。

## 功能

- 全局快捷键拉起设置页、剪贴板历史和全屏截图
- 应用、文件、常用目录和网页快捷启动
- 文本与图片剪贴板历史、搜索及一键复制
- 全屏区域截图、实时标注、复制、保存和可再次编辑的截图历史
- 暗色/亮色主题、字体分级、窗口透明度和 Windows Acrylic
- 系统托盘、失焦隐藏、开机启动与睡眠恢复后的热键重注册
- 配置和历史数据完全保存在本机

## 环境要求

- Windows 10/11
- Node.js 18+
- Microsoft Edge WebView2 Runtime
- 当前构建脚本使用 Windows 自带的 .NET Framework C# 编译器
- 仓库 `.venv` 中需存在 pywebview 附带的 WebView2 SDK 程序集；原生程序运行时不需要 Python

## 构建

在项目根目录运行：

```powershell
cd frontend
npm install
cd ..
.\native-host\build.ps1
```

输出位于：

```text
native-host\bin\DeskFlow.Native.exe
```

生成单文件分发包：

```powershell
.\native-host\package.ps1
```

输出文件为 `dist\DeskFlow.exe`。首次运行时会将当前版本释放到
`%LOCALAPPDATA%\DeskFlow\App`，无需安装 Python 或 Node.js。

原生程序和前端资源当前合计约 1.2 MB，系统 WebView2 Runtime 不重复打包。

## 启动

```powershell
.\native-host\bin\DeskFlow.Native.exe
```

应用默认显示主窗口；首次启动进入手机工具，后续启动恢复上次打开的主页面和设置分类。
如需只在系统托盘后台启动，可使用：

```powershell
.\native-host\bin\DeskFlow.Native.exe --hidden
```

Python 回退入口仍可使用：

```powershell
.\.venv\Scripts\python.exe main.py
```

## 默认快捷键

- `Ctrl+Shift+Space`：显示主面板
- `Ctrl+Shift+V`：显示剪贴板历史
- `Ctrl+\``：进入全屏截图

快捷键可在设置页直接录入并立即生效。系统从睡眠恢复后，原生宿主会自动重新注册快捷键。

## 本地数据

- WebView2 固定数据目录：`%LOCALAPPDATA%\DeskFlow\WebView2Native`
- 配置和历史数据目录：`%APPDATA%\DeskFlow`
- 默认截图目录：`%USERPROFILE%\Pictures\DeskFlow`

原生宿主沿用既有 JSON 数据格式，可直接读取 Python 版本产生的配置、剪贴板历史和截图历史。

## 项目结构

```text
DeskFlowMVP/
|- native-host/            # 原生 WinForms + WebView2 宿主
|  |- MainForm.cs          # 窗口、热键、托盘、截图和 RPC 桥
|  |- ApiRouter.cs         # 前端 API 兼容层
|  |- *Service.cs          # 剪贴板、截图历史和快捷启动
|  `- build.ps1            # 前端及原生应用构建
|- frontend/               # React 界面
|- backend/                # Python 回退实现
|- main.py                 # Python/pywebview 回退入口
`- config.json             # 默认配置
```

## 迁移状态

原生宿主已覆盖设置、快捷启动、剪贴板历史、全屏截图、截图历史、托盘、全局快捷键、开机启动、失焦隐藏和 Acrylic。Python 文件暂不删除，便于迁移期对照与回退。

## 项目文档

- [项目优化审查与实施路线](docs/project-optimization-review.md)

# DeviceMesh 内容区域与圆角

## 原因与调整

DeviceMesh 通过独立 WinForms WebView2 覆盖在主页面上。此前前端向宿主上报整个 `.main` 的外框，原生控件直接占满主内容区，因此页面 `.view` 的内边距没有生效。CSS 圆角也无法裁剪这个独立原生控件。

现在 `.devicemesh-page` 沿用通用页面内边距，并通过内部 `.devicemesh-viewport` 明确原生内容区域。前端上报此区域的坐标、尺寸及当前主题的卡片圆角；宿主据此调整 WebView2 的边界并设置原生圆角 Region。窗口大小、页面缩放或亮暗/界面风格变化时同步更新；离开页面后断开尺寸监听，保留原有 WebView2 隐藏与延迟回收行为。

圆角使用已有的 `--df-control-card-radius`，没有新增主题参数。经典/海岛当前为 10px，墨隐为 7px。页面留白继续由现有 `.view` 的主题与响应式规则决定。

## 自测记录

2026-12-02：调整方向为“使用真正的页面内容区域承载原生 WebView2，并同步原生裁剪”，避免仅给占位元素设置样式。

- 前端 12 组检查通过：经典/海岛/墨隐 × 亮暗 × 宽窄窗口，右侧留白、左右对称、无额外溢出、上报边界与实际 DOM 一致；缩放后边界更新，离开页面后上报恢复正常。
- 默认窗口左右留白为 42px，窄窗口为 25px；圆角分别跟随主题取 10px 或 7px。测试覆盖普通与分离模式。
- 原生 C# 编译及 `native-host/tests/DeviceMeshViewportSmoke.cs` 通过。测试实际 WebView2 控件 HWND 的窗口 Region，验证四角裁剪、中央和边缘内容保留、宽窄及极小尺寸、7/10/20px 圆角，以及零圆角时清理旧 Region。
- 前端 `typecheck`、生产构建、原生程序集重新编译和 `git diff --check` 通过。
- `native-host/tests/DeviceMeshLayoutProbe.mjs` 补充内容区域留白与圆角检查，供启动新版宿主后验证真实 DeviceMesh 页面。

原生编译和 HWND 检查使用隔离目录 `artifacts/devicemesh-layout/host`，没有终止当前正在运行的 DeskFlow。要在实际应用中看到原生裁剪，需要退出旧宿主后构建并启动新版：

```powershell
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
.\native-host\build.ps1 -SkipFrontend
```

# 界面外观

DeskFlow 统一使用 Windows 原生毛玻璃外观。设置页已删除液态玻璃显示模式入口；原生面板透明度控制和配置保留，主页面、剪贴板、全屏截图、提单编辑及其他弹窗共用亮暗主题和主题色。

已移除液态玻璃模式的 WebGL 画布、CSS 背景模糊、全局玻璃按钮材质、窗口尺寸过渡快照和主题切换动画。Windows 原生 Acrylic、透明 WebView2 背景及必要的合成帧刷新保留，不受旧显示模式字段控制。设备视频解码与截图标注继续使用业务画布。

`frontend/src/styles/appearance.css` 集中定义静态表面；弹窗沿用 `workflow-dialog-root` 和已有主题变量。原生宿主直接应用窗口尺寸，并通过透明的 WebView2 背景及前端半透明着色层透出系统毛玻璃。监听确认、一键提单及剪贴板历史独立窗口复用主窗口的 `WindowsAcrylicBackdrop`，显示后的合成刷新不改变焦点和窗口所属关系；全屏截图保留不透明表面及原有预加载机制。

旧配置中的 `visual_mode` 在原生启动、读取和保存时统一规范为 `normal`，`window_opacity` 保留用户保存的 0–1 原生面板着色强度。`visual_mode` 只用于旧配置兼容，无法再启用液态玻璃渲染。

验证命令：

```powershell
.\native-host\tests\Run-DisplayModeSmoke.ps1
.\native-host\tests\Run-MainWindowVisibilitySmoke.ps1
```

外观冒烟使用临时用户目录和真实 WebView2，覆盖旧配置迁移、原生 Acrylic、WebView2 及页面透明度、亮暗主题、浅深主题色、窄窗口、剪贴板、提单、实际截图、两类监听弹窗及剪贴板历史的原生/前端透明度及重载。屏幕采集不可用时可显式传入 `-SkipScreenCapture`。测试不会修改用户配置或连接真实设备。

截图回归另覆盖宿主 `WM_HOTKEY` 消息入口、预加载、重复拉起和连续拖动框选。画布只在图片尺寸改变时重设宽高，使用不透明绘制缓冲，选区边框不再使用覆盖全屏的大阴影。

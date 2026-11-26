# 界面外观

DeskFlow 统一使用 Windows 原生毛玻璃外观。设置页已删除液态玻璃显示模式入口；原生面板透明度控制和配置保留，主页面、剪贴板、全屏截图、提单编辑及其他弹窗共用亮暗主题和主题色。

已移除液态玻璃模式的 WebGL 画布、CSS 背景模糊、全局玻璃按钮材质和窗口尺寸过渡快照。Windows 原生 Acrylic、透明 WebView2 背景及必要的合成帧刷新保留，不受旧显示模式字段控制。设备视频解码与截图标注继续使用业务画布。

亮暗主题切换保留约 0.7 秒的圆形扩散动画：暗转亮从右上角展开，亮转暗从左上角展开。动画独立于已移除的液态玻璃模式，沿用当前主题色、文字配置、窗口缩放和滚动位置；旧界面副本不可交互，动画结束、取消或超时后移除。系统开启“减少动态效果”时直接切换。只有用户在设置页主动切换亮暗主题才播放，配置加载、重载及独立窗口同步主题不播放。

`frontend/src/styles/appearance.css` 集中定义静态表面；弹窗沿用 `workflow-dialog-root` 和已有主题变量。原生宿主直接应用窗口尺寸，并通过透明的 WebView2 背景及前端半透明着色层透出系统毛玻璃。监听确认、一键提单及剪贴板历史独立窗口复用主窗口的 `WindowsAcrylicBackdrop`，显示后的合成刷新不改变焦点和窗口所属关系；全屏截图保留不透明表面及原有预加载机制。

旧配置中的 `visual_mode` 在原生启动、读取和保存时统一规范为 `normal`，`window_opacity` 保留用户保存的 0–1 原生面板着色强度。`visual_mode` 只用于旧配置兼容，无法再启用液态玻璃渲染。

验证命令：

```powershell
.\native-host\tests\Run-DisplayModeSmoke.ps1
.\native-host\tests\Run-MainWindowVisibilitySmoke.ps1
```

外观冒烟使用临时用户目录和真实 WebView2，覆盖旧配置迁移、原生 Acrylic、WebView2 及页面透明度、亮暗主题、浅深主题色、窄窗口、剪贴板、提单、实际截图、两类监听弹窗及剪贴板历史的原生/前端透明度及重载。屏幕采集不可用时可显式传入 `-SkipScreenCapture`。测试不会修改用户配置或连接真实设备。

截图回归另覆盖宿主 `WM_HOTKEY` 消息入口、预加载、重复拉起和连续拖动框选。画布只在图片尺寸改变时重设宽高，使用不透明绘制缓冲，选区边框不再使用覆盖全屏的大阴影。

## 2026-11-26 主题切换动画恢复与自测

调整方向：将亮暗主题圆形扩散作为独立效果恢复，不再受旧 `visual_mode` 限制。`features/theme/themeTransition.ts` 负责旧界面副本及清理，`styles/theme-transition.css` 负责动画，背景从现有主题根节点的语义变量传入。配置保存与动画同时进行；重复切换在本次保存和动画结束前被拦截。配置同步仍直接应用，独立窗口继续使用同一主题链路。

| 自测命令/阶段 | 实际结果和验证范围 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd run build`（`frontend/`） | 退出码 0，类型检查及生产构建通过。 |
| `Run-DisplayModeSmoke.ps1 -SkipFrontend -SkipScreenCapture` 首两轮 | 探针编译失败：首次误写 WebView2 开发者工具方法名，修正后发现仓库 C# 5 编译器不支持在 `finally` 中 `await`；均只调整新增探针代码。 |
| 同命令修正后首轮 | 退出码 0，真实隔离 WebView2 双向切换 × 两种强调色、700ms 遮罩、主题来源、布局尺寸、焦点、重复点击保护、无关/子元素动画事件过滤、正常清理、主题保存、减少动态效果通过；既有主窗口及独立窗口回归通过。 |
| 同命令扩展后复测 | 退出码 0，增加 740×700 窄窗口中非零滚动位置保持、动画取消和暂停至超时后的清理检查，全部通过。监听确认、一键提单、剪贴板的亮暗主题 × 两种强调色、重开、重载和焦点检查通过。 |
| 动画截图检查 | 查看 `.tmp/display-mode/theme-transition-light-F596AA.png` 和 `theme-transition-dark-813C85.png`，双向圆形扩散边缘正常，正文、主题色与布局保持一致。 |
| `node --test frontend/tests/*.test.mjs` | 40/40 通过。 |
| `native-host/build.ps1 -SkipFrontend` | 退出码 0，宿主及最新前端输出到 `native-host/bin/`，版本 0.2.4。 |
| `git diff --check` | 退出码 0。 |

本次外观回归显式跳过真实桌面采集；未修改截图业务和录屏流程。自测使用隔离用户目录，当前已安装运行的实例不会自动加载源码构建，需要重新打包安装后使用。

## 2026-11-26 监听结束确认窗口调整

“是否发现 Bug”窗口的复选框文案改为“删除当前日志并重新开始录制”。默认尺寸从 520×240 改为 520×168，高度减少 30%、宽度保留；最小尺寸同步由 420×210 改为 420×147，避免最小高度阻止默认高度生效。控件、字体及复选框对应的业务动作沿用现有实现。

| 自测阶段 | 结果 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd run build`（`frontend/`） | 退出码 0，类型检查与生产构建通过。 |
| `Run-DisplayModeSmoke.ps1 -SkipFrontend -SkipScreenCapture` | 退出码 0。真实隔离宿主启动后，监听确认、一键提单、剪贴板窗口的亮暗主题 × 两种强调色、毛玻璃、焦点、重开/重载及主题切换动画回归通过；本轮显式跳过实际桌面采集。 |
| 截图检查 | `web-monitor-confirm-light.png`、`web-monitor-confirm-dark.png` 实际尺寸均为 520×168；查看对应原生截图，新文案完整显示，复选框、“否”“是”及关闭按钮未裁切。图片位于 `.tmp/display-mode/`。 |
| 隔离构建及差异检查 | 运行中的 `native-host/bin/DeskFlow.Native.exe` 已知占用常规输出，未关闭用户实例；同一构建脚本仅将输出及路径校验替换为 `.runtime/monitor-confirm-size-build/`，宿主与前端复制完成，版本 0.2.4；`git diff --check` 退出码 0。退出后重新构建启动或重新打包安装生效。 |

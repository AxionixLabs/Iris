# 无用代码核查与清理

核查日期：2026-11-30。开始时工作区干净；本次清理以现有功能和调用关系为依据。

本文是该次清理的实施记录。后续主题 v2 与按需加载已增加测试并拆分 JS，以下 48 项和单包提醒仅代表清理当时；当前加载/构建结果见 [主题包加载验收](theme-package-loading.md)。

## 核查方式

- 对全部前端源码执行 TypeScript 未使用局部变量与参数检查，逐项检查报告的导入、操作函数与状态。
- 核对前端模块引用图。`main.tsx`、`vite-env.d.ts` 和两个主题包 `index.ts` 分别是应用、类型声明与自动发现入口，不能按普通导入次数删除。
- 对原生方法交叉核对源码调用、RPC 路由、事件绑定、接口实现、WinForms 生命周期和测试中的反射调用；检索结果只是候选，不能直接作为删除依据。
- 通过隔离配置的原生宿主、真实 WebView2、合成录屏和原有回归测试验证清理结果，不访问真实手机或向提单服务发送数据。

## 已移除

| 位置 | 清理内容 | 判定依据与处理 |
| --- | --- | --- |
| `frontend/src/App.tsx` | `startDeviceRecording`、`stopDeviceRecording`、`openDeviceOutputDirectory` | 无调用、无按钮或事件绑定；移除未接入界面的包装函数 |
| 同上 | `deviceTaskBusy` 状态及相关判断、依赖项 | 仅由上述两个未使用录屏函数修改，实际运行始终为 `null`；移除恒成立的附加条件 |
| 同上 | 7 项未使用导入 | `CSSProperties`、`createPortal`、`Bug`、`ChevronRight`、`Video`、`SubmissionStatus`、`MonitorSnapshotCanvas`；组件本身在其他位置仍使用，保留实现 |
| `frontend/src/components/dialogs/MonitorDialog.tsx` | 2 项未使用模型字段 | 移除 `activeThemeAccent`、`styleVariables` 的解构与 App 传参，主题仍由现有根节点和上下文继承 |
| `frontend/src/components/dialogs/SystemDialogs.tsx` | 未使用的 `CSSProperties` 导入 | 编译器确认无引用 |
| `native-host/src/Host/SeparateModeFloatingForm.cs` | 整个旧分离模式悬浮窗 | 已由 Windows Toast 替代，`EnableMode` 无调用；不再创建字体、计时器和隐藏窗口对象 |
| `native-host/src/Host/MainForm.cs` | 旧悬浮窗字段、初始化、截图暂停/恢复、禁用和销毁接线，以及 `UpdateSeparateScreenOverlay` | 已无启用路径，更新方法也没有 RPC 注册或生产调用；一并移除无效链路 |
| 同上 | `ApplyScreenshotBackdrop` | 无生产调用与反射入口，截图继续使用现有独立窗口背景策略 |
| `native-host/src/Devices/PhoneMonitorService.cs` | `BugTypeName` | 无调用的缺陷类型名称映射 |
| 同上 | `CreateReferenceScreenshot` | 只剩旧测试反射调用的包装函数；测试改为覆盖生产使用的 `WriteReferenceScreenshot`，保留 240×533 图片尺寸及视频截取断言 |
| `native-host/src/Interop/NativeMethods.cs` | `WM_SIZE`、`SIZE_RESTORED` | 未被任何宿主代码或测试引用的常量 |

未修改录屏、日志和提单 RPC 契约。仍在使用的自动监听、Windows 通知、全屏截图和独立弹窗继续保留。

## 防止再次积累

`frontend/tsconfig.json` 开启 `noUnusedLocals` 和 `noUnusedParameters`，常规 typecheck/build 会检查未使用的局部声明和参数。

原窗口回归从反射读取已删除的悬浮窗，调整为检测意外可见的辅助窗口，继续验证启动无闪窗、任务栏最小化/恢复、托盘和截图保护。修复海岛点缀模块缺少 `.ts` 后缀导致 Node 布局探针无法加载的问题，浏览器构建行为不变。

## 自测

| 检查 | 结果 |
| --- | --- |
| 前端 typecheck（含新增未使用检查）和生产构建 | 通过；已有主包大于 500 kB 的构建提示保留，不属于本次清理错误 |
| 前端现有自动测试 | 48 项全部通过 |
| 主窗口与真实 WebView2 回归 | 通过；7 种启动状态、普通/分离/冷快捷键/冷通知四种页面启动、任务栏/托盘、几何、亮暗及两种强调色、通知导航、事件同步、截图保护 |
| 提单实际结果图片 | 通过；AI/人工必填校验、删除帧与替换帧、原图保留、附件角色与去重 |
| 缺陷截图与视频 | 通过；合成视频提帧、240×533 参考图、尾部边界回退与视频片段生成 |
| 海岛布局探针 | 通过；4 种尺寸、18172 个海面/岸边姿态、2596 个卡片姿态、100 组随机种子、树木分布与避让 |
| 完整显示模式回归 | 通过；主题切换动画、3 次截图快捷键、监听确认/提单/剪贴板窗口亮暗与两种强调色、截图工具栏 8 组合、重载和窄窗口 |
| 原生构建 | 全部宿主源码在隔离回归程序中编译通过；常规 `native-host/build.ps1 -SkipFrontend` 因运行中的 `bin/DeskFlow.Native.exe` 文件占用未能覆盖生产 EXE，未停止用户应用 |
| 差异空白检查 | `git diff --check` 通过 |

复现主要检查：

```powershell
cd frontend
npm.cmd run typecheck
npm.cmd run build
cd ..
node --test frontend/tests/*.test.mjs
node native-host/tests/CoastalDecorationsProbe.mjs
.\native-host\tests\Run-MainWindowVisibilitySmoke.ps1
.\native-host\tests\Run-SubmissionActualImagesSmoke.ps1
.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend
git diff --check
```

静态检查无法证明所有动态路径都没有冗余；本次仅移除已核实的代码。主题自动发现入口、RPC、COM 接口布局、P/Invoke 以及现有反射使用的成员按实际调用契约核对后保留，不按名称出现次数批量删除。

# 显示模式

设置 → 外观与字体 → 显示模式。`visual_mode` 只接受 `normal` 和 `liquid-glass`，未配置时默认 `normal`。切换立即生效并持久化；主页面、剪贴板、截图及提单独立窗口共用配置广播。

- 普通模式：使用静态表面，停止装饰动画、过渡和背景模糊，关闭原生 Acrylic，主题即时切换，窗口尺寸直接切换。
- 液态玻璃：保留现有 WebGL、毛玻璃、流光和主题过渡。文档隐藏时暂停 WebGL 绘制，恢复可见后继续。
- 设备视频、截图标注、录屏预览等业务内容继续正常工作。

`DisplayModeProvider` 同时控制文档模式属性和 React context，portal 与原生独立窗口都沿用该机制。普通模式不挂载玻璃画布，切换时取消绘制循环和观察器，删除纹理、缓冲、着色器及程序，并释放已移出文档的 WebGL context。释放 context 延迟到微任务，以兼容 React StrictMode 的 effect 重放。

普通模式样式独立放在 `frontend/src/styles/normal-mode.css`，在现有样式之后加载。后续新增装饰效果必须遵守该模式开关；不要仅用 `display:none` 隐藏持续渲染的组件。该文件的背景模糊覆盖只写标准 `backdrop-filter`，由构建工具添加前缀，避免重复前缀声明被压缩器合并后丢失标准属性。

验证命令：

```powershell
.\native-host\tests\Run-DisplayModeSmoke.ps1
```

测试使用临时用户目录和真实 WebView2，覆盖模式切换、GL 资源释放、配置保存及重载、亮暗主题和主题色、窄窗口，以及剪贴板、提单和实际截图窗口。截图与测试程序生成在忽略的 `.tmp/display-mode/` 中，不修改用户配置或连接设备。

屏幕采集不可用的桌面会话可显式传入 `-SkipScreenCapture`，跳过真实桌面采集；其他窗口与截图预加载窗口的配置同步仍会检查。测试同时比较两种显示模式及亮暗主题下切换主题色的文字颜色，保证文字不随强调色染色、图标继续跟随主题色。

2026-11-20 本机设置页空闲采样示例（每段 6 秒，宿主与该 WebView2 环境的进程合计；CPU 以单核 100% 为基准）：

| 状态 | CPU 时间占比 | 私有内存 | WebGL 绘制次数 |
| --- | ---: | ---: | ---: |
| 启动普通模式 | 6.74% | 266.5 MB | 0 |
| 液态玻璃模式 | 61.36% | 573.0 MB | 290 |
| 切回普通模式 | 4.68% | 475.4 MB | 0 |

这些是一次本地对比，不是固定性能指标。WebView2、图形驱动及画面缓存会保留部分已分配内存，因此切回普通模式不等于马上恢复到首次启动的内存水平；普通模式默认启动可避免一开始分配玻璃渲染资源。

## 2026-11-25：修复普通模式按钮悬停下跳

调整方向：普通模式原先对所有 `button:hover` 设置 `transform: none`，覆盖了定位控件所需的居中变换。截图编辑器的一键提单按钮依赖 `translateY(-50%)`，密码查看按钮同样如此，实际复现悬停时分别下移 17px 和 14px。修复在 `frontend/src/styles/normal-mode.css` 中缩小取消变换的选择器，只针对现有装饰性悬停效果，保留定位控件的变换。没有新增颜色、文字样式或主题状态。

| 自测阶段与命令 | 实际结果 | 测试接口和证据 |
| --- | --- | --- |
| `node .runtime/hover-controls/hover-probe.mjs --baseline` | 首次探针未等待截图图像绘制完成，选区工具栏未出现；补齐绘制等待后成功复现密码下跳 14px、一键提单下跳 17px | 独立隐藏 Edge、Vite 回环地址、模拟原生 RPC；`baseline.json` |
| `npm.cmd run typecheck`、`npm.cmd run build`（在 `frontend/` 执行） | 均退出码 0 | 最新前端生产产物 |
| `node .runtime/hover-controls/hover-probe.mjs` | 退出码 0；normal/liquid-glass × dark/light × 桃/桔梗紫，密码显示/隐藏及截图按钮共 24 次悬停检查，按钮及图标最大位移均为 0px；密码切换和键盘焦点通过 | 本地 fixture 的 `get_config`、`get_zentao_config`、`get_screenshot_history`；`result.json` 与八组截图 |
| `DESKFLOW_HOVER_URL=http://127.0.0.1:5198` 下执行 `node .runtime/hover-controls/hover-probe.mjs --surfaces` | 首次重载后有 0.5px 页面布局变化，居中 transform 保持不变；增加字体就绪等待后在线字体超时。探针随后屏蔽外部字体请求，使用系统字体稳定布局，最终退出码 0，20 次悬停检查最大位移 0px；按下、禁用、720×520 窄窗口、重载、独立截图页面、剪贴板长内容横向滚动及主题弹窗通过，普通工具按钮仍不产生悬浮位移 | 测试使用 `vite preview` 生产产物、本地 RPC fixture 和合成截图，不发送真实提单；`surfaces-initial-failure.json`、`surfaces-font-wait-timeout.json`、`surfaces.json` |
| `.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -SkipScreenCapture` | 退出码 0；真实隔离 WebView2 的模式、亮暗主题、强调色、持久化、原生背景、GL 释放、窄布局、剪贴板和提单窗口通过；显式跳过真实桌面采集 | 临时用户目录与设备平台，输出在 `.tmp/display-mode/` |
| `.\native-host\build.ps1 -SkipFrontend` | 退出码 0；版本 0.2.3 宿主编译完成，最新前端同步到宿主构建目录 | 没有重启用户正在运行的宿主 |
| `git diff --check` | 退出码 0，无空白错误 | 保留工作区中其他任务的既有改动 |

浏览器探针与 JSON、截图证据均保存在 Git 忽略的 `.runtime/hover-controls/`，不作为产品测试代码提交。在线字体屏蔽只用于探针，没有修改产品字体。真实桌面采集和向禅道提交缺陷未执行；全屏截图按钮使用实际 React 截图编辑器和合成图像验证。下一步：宿主加载最新前端后，可在正常使用时检查两处按钮悬停均保持居中。

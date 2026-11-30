# 不透明背景检查

> 已于 2026-11-30 归档。历史采样，只代表 2026-11-26 的经典主题及指定配置，不能作为当前所有主题的待修复清单。现行材质见 [界面外观](../display-modes.md)，颜色来源见 [主题包规范](../theme-packages.md)。

检查日期：2026-11-26。按当前工作区源码及对应前端构建检查实际生效样式，覆盖 Windows 原生宿主中的暗色、亮色主题和 `window_opacity=0 / 0.7`。此次只整理检查结果，未调整产品样式。

后续全屏截图工具栏的配色统一和验证见[工具栏主题说明](../screenshot-toolbar-theme.md)。下列行号对应本次审计时的源码快照，后续修改时可按选择器定位；截图、视频像素底板保留实色的结论不变。

## 仍会遮住毛玻璃的大块背景

| 区域 | 实色部分 | 代码位置 |
| --- | --- | --- |
| 分析结果／确认提单 | `.submission-decision-dialog` 主面板、标题区和底部操作区 | `frontend/src/styles/appearance.css:30`、`:45`；`frontend/src/components/dialogs/SubmissionDecisionDialog.tsx` |
| 未提单原因 | `.device-log-reason-dialog` 主面板、标题区和底部操作区 | `frontend/src/styles/appearance.css:30`、`:45`；`frontend/src/components/dialogs/DeviceLogDialogs.tsx` |
| 环境检测 | `.environment-dialog` 主面板，以及依赖项 `.environment-tool-item` | `frontend/src/styles/appearance.css:30`、`:45`；`frontend/src/components/dialogs/SystemDialogs.tsx` |
| 清空设备缓存 | `.cache-clear-dialog` 主面板 | `frontend/src/styles.css:1091`；`frontend/src/components/dialogs/SystemDialogs.tsx` |
| 清空剪贴板历史 | 复用 `.cache-clear-dialog`，主面板仍为实色 | `frontend/src/styles.css:1091`；`frontend/src/components/dialogs/SystemDialogs.tsx` |
| 版本更新提示 | `.update-dialog` 全实色渐变，版本信息 `.update-version-flow` 也是实色 | `frontend/src/styles.css:1235`、`:1240`；`frontend/src/components/dialogs/SystemDialogs.tsx` |
| 设置 → 提单配置 → AI 模板 | `.ai-template-list-panel`、`.ai-template-editor` 两块大面板及内部编辑控件 | `frontend/src/styles.css:130` |
| 手机工具 → 操作记录 | `.device-operation-latest` 卡片使用全实色渐变，局部盖住所在半透明面板 | `frontend/src/styles.css:1157` |

前三类弹窗的主题根节点重新定义了 `--df-normal-panel: var(--df-ui-surface)`，没有获得独立记录窗口及监听窗口的原生半透明覆盖；暗色实测为 `rgb(23,28,42)`，亮色为 `rgb(251,252,253)`，alpha 均为 1。父级遮罩半透明不代表子面板本身半透明。

版本更新及操作记录卡片的 `background-color` 虽显示透明，但背景图是所有色标均不透明的渐变，仍会覆盖下面的毛玻璃。不能只检查 `background-color`。

## 仍使用实色的交互控件

| 控件 | 具体位置／选择器 | 实测与来源 |
| --- | --- | --- |
| 禅道配置输入框 | 地址、账号、密码，`.text-field.zentao-input` | 暗色 `#191f30`，亮色 `#fbfcfd`；`styles.css:37`、`:72` |
| 快捷键及路径输入框 | `.hotkey-capture-input`、`.path-field` | 沿用实色 `.text-field`；`styles.css:37` |
| 字号输入框 | `.font-setting-control>input` | 暗色 `#22283a`、亮色 `#f1f4f8`；`styles.css:123` |
| 调试模式控件 | 调试版本号输入框、剪贴板历史数量 `select` | 实色 `.text-field` 和 `.setting-row select`；`styles.css:37`、`:39`、`:73`，仅调试模式显示 |
| AI 模板编辑字段 | 模板名称 `input`、模板提示词 `textarea` | 暗色 `#121722`、亮色 `#fff`；`styles.css:130` |
| 一键提单提示词 | `textarea.monitor-ai-prompt` | 暗色 `#121722`、亮色 `#f0f3f8`；`styles.css:486`、`:544` |
| 一键提单模板选择 | `.monitor-template-trigger`、`.monitor-template-menu` | 使用实色 `--df-ui-surface`；`styles.css:488` |
| 设备选择菜单 | `.device-select-menu` | 当前暗色实测 `#121722`，亮色为浅色实面；多处主题覆盖，入口规则在 `styles.css:402` |
| 主题／录屏范围等分段选项 | `.theme-switch` 及部分选中选项 | 暗色 `#22283b`、亮色 `#eef2f7`，选中态也有实色混色；`styles.css:75`、`:735` |
| 部分按钮 | `.primary`、`.tool`、危险按钮、`.device-log-analyze`、提示词保存按钮等 | 主按钮为实色主题色；其他按钮使用实色表面或对实色表面混色。并非所有图标按钮都为实色；`styles.css:37`、`:433`、`:735`，`appearance.css:65` |
| 选中项 | 侧边栏选中导航、设置分类选中项等 | 部分背景混入 `--df-ui-control` 后 alpha 仍为 1；`styles.css:735` |
| 标签与图标底板 | 提单来源标签、部分状态标签、设置功能图标底板、分析字段标题标签等 | 典型为 `.submission-record-source`、`.settings-feature-icon`，小面积实色；`styles.css:1255`、`:1356`、`:1451` |

`color-mix()` 混合两个不透明颜色，结果仍然不透明；只有显式混入 `transparent` 或 alpha 小于 1 的颜色才可能透出底层。禁用态还可能通过整个控件的 `opacity` 降低可见度，这与背景颜色本身的 alpha 是两回事。

## 有实色用途的特殊区域

- 录屏预览／画面占位区域 `.monitor-preview-stage`（`styles.css:502`、`:542`）保留媒体底色。
- 全屏截图覆盖层 `.screenshot-overlay`（`styles.css:78`）及实际截图、视频和 canvas 像素，属于媒体显示，不应按普通玻璃面板处理。
- 主题色调色块、品牌图案、状态圆点和主按钮使用实色，以表示实际颜色和交互状态。
- 主题切换旧画面的临时底板使用实色，动画结束即移除，属于过渡效果。

上述区域与普通弹窗主面板的实色原因不同，后续优化时需要分别决定是否保留。

## 已经半透明的主要面板

当前原生模式下，提单记录和日志记录的窗口主面板、是否发现 Bug 确认窗口及一键提单窗口的主面板已沿用 `--df-native-shell-alpha`，默认 alpha 为 0.6。主窗口及剪贴板弹出窗口也已有原生透明链路。

这些面板内部的按钮、模板选择框、来源标签等仍可能是实色，不能据此认为整个窗口没有毛玻璃。`window_opacity=1` 时使用该设置的内部表面会主动变为实色，不属于固定背景遗漏。

## 检查方法及结果

使用现有隔离 WinForms/WebView2 冒烟框架临时加载样式采集器，读取 `getComputedStyle()`，同时检查背景色、背景图、伪元素及控件状态。18 个界面／弹层场景在暗亮主题和面板透明度 0、0.7 下共采集 72 份快照，另采集 2 份亮色调试设置快照，共 74 份。所有采集完成，退出码 0。

场景包括手机工具与设备菜单、四类设置页、环境检测、两种清空确认、分析结果、未提单原因、提单记录、日志记录、监听确认、一键提单、提单模板菜单、剪贴板和更新提示。使用合成设备、任务、日志及更新数据；未执行实际删除、禅道提交或更新安装，也未修改正在运行的用户实例。

采集器支持 `rgb()/rgba()` 和 `color(srgb … / alpha)`，避免将现代 CSS 半透明颜色误认成实色。诊断源码、编译输出与 JSON 位于 `.runtime/opaque-background-audit/`，不纳入发布包。

边界：此次采样以可见默认／选中状态为主，未穷举所有悬停、禁用、媒体内容及系统原生控件内部绘制。更新提示实测“发现新版本”，下载完成状态共用外壳并对照源码检查。全屏截图媒体底板按源码确认；颜色数值只针对实际采样配置。

建议先处理上表 6 类弹窗的主面板、AI 模板两块大面板及操作记录卡片，再逐项评估输入框、菜单和选中态。主按钮、调色块、状态指示和媒体底板保留足够的不透明度以保证辨识度。

# DeskFlow 主题作者指南

当前格式为 v5。作者从独立模板开始，按“页面 → 部件 → 状态 → 属性”改 JSON，无需复制经典包、查 React 组件或理解 DOM。完整可独立交付的文件是 [guide.md](guide.md)，其中嵌入了所有模板文件和参数表；本文件是其说明正文。

## 创建和预览

在仓库根目录运行：

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题"
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run theme:preview
```

浏览器打开 `http://127.0.0.1:5188/theme-kit.html`。选择 starter 或已有包，选择页面和亮暗模式，再点“验证并预览”。左侧搜索中文位置，选中参数后编辑，点击“应用并验证”。“定位页面”在真实组件外画青色框；没有可见匹配时会明确提示。模板默认不包含自定义场景。

工作台直接提供：全局基础、通用控件、主窗口、手机工具、桌面工具、一键提单编辑、提单记录、全屏截图、剪贴板历史、安装测试包和设置。右侧是真实 React 页面，使用模拟 API，不连接设备、不提交 BUG。下方属性样例只显示单个值，不代表完整级联；按钮样例按用途展示默认、悬停、按下、焦点、选中、禁用、加载状态。场景私有色板提供值索引；场景代码从包内模块读取色板，更改后重新编译主题包并导入宿主验证绘制效果，不需要重建应用。

工作台内修改只保存在当前会话，刷新会丢失。字段先“应用并验证”，文件先“保存文件并验证”；未应用的编辑会阻止导出。完成后“导出 .dftheme”，会生成包含运行入口、场景、样式、资源和完整源码的一个文件。可以直接导入该文件继续编辑；只有运行资源、未附带源码的包会明确拒绝编辑。仍可导出完整主题 ZIP 或导入完整目录。预览不会执行导入脚本；编译生成包也不会执行它们，实际场景和 Windows 材质需导入宿主验证。

## 只有一份 Markdown 时

`guide.md` 自带完整模板，不需要 starter 目录和经典包。在仓库中可以直接从说明提取：

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题" --from-guide ..\theme-kit\guide.md
```

路径相对于 frontend（npm 脚本工作目录）。没有仓库工具时，把独立 guide.md 保存在当前目录，运行下面的 PowerShell；它只在新目录创建文件，拒绝覆盖：

```powershell
$themeId = 'my-theme'
$outputPath = Join-Path (Get-Location) $themeId
if (Test-Path -LiteralPath $outputPath) { throw '目标目录已存在' }
$text = [IO.File]::ReadAllText((Join-Path (Get-Location) 'guide.md'))
$pattern = '<!-- theme-file: ([a-zA-Z\d/._-]+) -->\r?\n```[^\n]*\n([\s\S]*?)\r?\n```'
$utf8 = New-Object Text.UTF8Encoding($false)
foreach ($block in [regex]::Matches($text, $pattern)) {
  $relativePath = $block.Groups[1].Value
  if ($relativePath.Split('/') -contains '..') { throw '非法模板路径' }
  $targetPath = Join-Path $outputPath $relativePath
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($targetPath)) | Out-Null
  [IO.File]::WriteAllText($targetPath, $block.Groups[2].Value + "`n", $utf8)
}
$manifestPath = Join-Path $outputPath 'theme.json'
$metadata = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$metadata.id = $themeId
$metadata.name = '我的主题'
[IO.File]::WriteAllText($manifestPath, ($metadata | ConvertTo-Json -Depth 20), $utf8)
```

将生成的目录放入 `frontend/src/themes/`，运行校验和构建。`theme:new` 不覆盖目录；手动提取后也应运行校验。

## 从哪里开始改

| 文件 | 对应界面与用途 |
| --- | --- |
| theme.json | 名称、标识、描述、包版本、logo 路径；不再堆放视觉参数 |
| colors.json | 全局亮暗表面、中性文字、成功/警告/错误和滚动条配色 |
| regions.json | 主窗口、标题栏、侧栏、卡片、弹窗、截图和原生区域的背景材质 |
| interaction.json | 强调色与默认、悬停、按下、焦点、禁用、截图暗化 |
| typography.json | 应用标题、功能标题、功能正文、描述文本的颜色；字号由用户的四类文字设置控制；标题字重固定 700，正文和描述固定 400 |
| fonts.json | 自定义字体名称、包内字体路径、字体字重与样式 |
| icons.json | 功能角色 → 图标名称；图标用于交互，不改变功能 |
| window.json | Windows 原生窗口背景、Acrylic 着色、DWM 亮暗标记 |
| controls/button.json | 普通按钮基础、几何与状态 |
| controls/confirm.json、cancel.json、delete.json | 确认、取消、删除等用途变体；只覆盖声明的状态 |
| controls/field.json、dropdown.json、list.json、card.json | 输入框、下拉选项、列表项、卡片 |
| pages/<页面>/<功能区>.json | 指定页面的布局间距、背景、边框、阴影与条件样式 |
| scene.json | 是否启用场景色板及 dark/light 色板；启用色板不等于自动创建绘制程序 |
| index.ts | 包内入口，导入编译后的本包配置、样式和资产；无场景时保留模板即可 |
| assets/ | logo、字体、图片等本包资源 |

建议先修改 colors、regions、interaction 和通用控件，就能整体改变外观，再处理页面细节。页面文件中的 `base` 是普通条件，`light` 是亮色条件，`native` 是 Windows 原生窗口；较窄宽度、高对比度等条件在参数表中标出。亮色与原生条件可以组合，不能只修改普通条件后推断所有窗口都已生效。

### 使用自带字体

主题可以在 `fonts.json` 中指定一个字体，作用于整个 Web 界面。将有权随主题包分发的 `.woff`、`.woff2`、`.ttf` 或 `.otf` 文件放进 `assets/`，再设置：

```json
{
  "family": "Studio Sans",
  "source": "./assets/studio-sans.woff2",
  "weight": "100 900",
  "style": "normal"
}
```

静态字体的 `weight` 填对应字重（例如 `400`）；可变字体可填支持范围（例如 `100 900`）。`style` 可选 `normal` 或 `italic`。系统字体配置为 `family: system`、空 `source`、`400`、`normal`。工作台可导入带字体文件的完整主题目录，ZIP 导出会保留字体资源；单份 Markdown 提取时先将字体文件放到模板 `assets/` 中。

自定义字体统一应用到四类文字；设置页的四类字号仍有效，字重统一使用全局默认层级。不配置自定义字体时使用原有系统回退栈。主题只会加载当前选中包的字体；加载失败会拒绝切换并保留原主题。代码片段继续使用等宽字体，Windows 原生标题栏使用系统字体。

例：提单记录卡片中的等待提示，位于 `pages/records/history.json` 的 `waitingMessage.base.margin`。说明表给出中文位置，工作台可搜索“等待提示”并定位。作者不需要知道内部的 submissionRecordCopyChildSubmissionWaitMessage。

## 值、状态与边界

JSON 不允许注释、尾逗号、重复键或未知字段。配置键固定，禁止 color413、shadow120 或自行增加编号参数。CSS 值使用颜色、渐变、px/rem 长度、现有 var() 或 calc()；每项的具体类型以模板、参数表和验证结果为准。不能注入额外 CSS 声明、@import 或 !important。

原生 background 为 `#RRGGBB`，acrylicTint 为 CSS `#RRGGBBAA`，darkMode 为布尔值。场景开关 enabled 也是布尔值。透明背景用 transparent。控件 opacity 使用 0–1 字符串；尺寸不得为负。卡片 background 的 region 表示使用该卡片所属区域的背景。

普通控件状态继承基础值，确认/取消/删除等用途继续继承普通控件，局部覆盖不会连带改掉其他用途。具体页面仍可有业务状态、媒体覆盖或原生条件；按参数表检查最终页面。减少动态效果和系统高对比度属于应用的可访问性约束，主题不能绕过。

控件模板仅提供默认值。每个状态都可按契约补充 background、text、icon、border、shadow、opacity；不局限于模板已经写出的属性。比如 controls/delete.json 可以新增 dark.states.hover.icon，省略的属性继续继承；用途文件也可新增或移除允许的状态。未知属性、拼错的状态与类型错误仍会拒绝，基础外观和通用控件必填状态仍须完整。参数表中的“省略（继承）”表示可选覆盖，不是要填写的字符串。

| 控件类别 | 允许的状态 |
| --- | --- |
| 按钮及确认/取消/删除等用途 | default、hover、pressed、focus、selected、disabled、loading |
| 输入框 | default、hover、focus、disabled、readOnly、error |
| 下拉框 | default、hover、focus、expanded、disabled、error |
| 列表项、卡片及下拉选项 | default、hover、selected、focus、disabled |

区域样式会按实际 CSS 属性检查值类型：margin: red 会报错，13px、0 auto、calc(1rem + 2px) 10% 可以通过。相同检查用于 validate:themes、构建与工作台，错误定位到作者文件和参数路径。引用已声明的样式变量时也检查其值类型；页面局部变量以已知语义类型探测，仍需在预览中确认最终计算值与布局。

主题控制视觉外观，不增加业务页面、不改变功能和滚动归属，也不新增第五类文字。新的绘制算法可以放进本包固定代码文件，通过包入口延迟加载；这仍属于主题包代码。起步包没有内置海岛鸟/船/树程序，海岛原包保留自己的完整绘制文件。

自定义场景可接收 `ThemeSceneProps.entrance` 的一次性 `{key, complete}` 请求，自行播放显现并在完成后调用 `complete()`。若需要先在原主题上播放效果，可给场景附加 `Scene.Entrance` 组件：它接收目标 `tone`、当前 `visible` 和 `complete(skipReveal?)`，调用后才应用新主题。前奏颜色须来自本包，不能依赖目标主题已经生效。隐藏、减少动画或高对比度时应调用 `complete(true)` 并清理动画；场景的 `entrance.complete()` 无参数。启动恢复、切页、亮暗切换与独立窗口不播放这些入场效果。纯 JSON 起步包未启用场景，保持原样即可。

连续绘制可让 `Scene.Entrance` 引用场景本身，并通过 props 判断当前阶段。管理器按包 ID 保留组件身份，在提交新主题时才完成交接，因此可以继续使用同一张 Canvas 和同一个动画时钟。

`.dftheme` 在前奏期间只预加载目标包的 CSS，整套样式要等新主题应用后才启用。前奏所需的绝对定位、画布尺寸、前景层级和关键帧必须随组件提供，例如在场景 JSX 内渲染 `<style data-scene-styles="包ID">{sceneStyles}</style>`；选择器只针对本包场景类及其存在时的布局容器。React 卸载场景时会移除该样式。不要仅把这些规则放进尚未生效的 `styles.css`，也不要提前启用目标包的全部 CSS 或副作用。

## 固定文件与验证

必填配置文件集合见下面的逐文件索引，不允许遗漏；固定入口为 index.ts。额外代码文件只允许 styles.css、palette.ts、scene.tsx、renderer.ts、decorations.ts、decoration-atlas.ts。资源只允许 assets/ 下的单层小写文件名及 ico、svg、png、jpg、jpeg、webp、avif、gif、woff、woff2、ttf、otf。

运行 `npm.cmd --prefix frontend run validate:themes` 检测文件名、JSON、字段集合、值类型、引用、循环变量、数字键、包外代码引用和资源缺失。构建时再次校验；不兼容包不会静默忽略字段。修改后执行 typecheck、build，并在亮/暗、宽/窄、悬停/焦点/禁用和相关独立窗口检查。构建后的 dist/themes/<id>.dftheme 是运行交付物，其中 compiled/theme.json 为机器聚合产物，不能手工维护。

下文的覆盖率只统计公开字段是否有文件位置、中文界面索引、值说明与可用样例种类；不能把这个数字当成“任意新设计有多少能仅改 JSON 实现”。新增布局结构、绘制算法和原生效果有上述边界。现场找不到元素时必须检查对应页面/状态，不能用通用色块替代真实验收。

## 单文件主题交付

在仓库根目录运行，npm 参数路径相对于 frontend：

```powershell
npm.cmd --prefix frontend run theme:bundle -- pack my-theme --source D:\MyThemes\my-theme --out theme-bundles\my-theme.dftheme
npm.cmd --prefix frontend run theme:bundle -- verify theme-bundles\my-theme.dftheme
npm.cmd --prefix frontend run theme:bundle -- extract theme-bundles\my-theme.dftheme ..\.tmp\my-theme-unpacked
```

只维护一个主题文件时，把 `<id>.dftheme` 放入 frontend/theme-bundles/，不要同时保留同 ID 的 src/themes/ 源码目录。工作台可重新导入带源码的包，完成后覆盖这一个文件。解包的 source/ 是完整作者文件；CLI 的 --source 可直接指向该目录。正式内置包为减小安装体积省略源码；需要编辑内置主题时从工作台的已有主题起点导出。

已有客户端无需重建应用：开启调试模式后，在“设置 → 系统设置 → 主题包”导入可信 `.dftheme`，再到“外观与字体”选择。导入与导出入口仅调试模式可见，原生接口同时校验；普通模式仍可使用已安装主题。外部主题可能包含 JS，完整性哈希不代表作者身份，也不提供沙箱隔离。classic 为恢复主题，禁止外部包覆盖。

包内代码继续导入 react / react/jsx-runtime / lucide-react；编译器连接应用共享 React。可选 activate() 在当前窗口应用主题时执行，并返回清理函数；主题切走或更新时移除全局事件、观察器和样式。场景继续通过 loadScene 动态导入，独立弹窗只加载基础主题。


## 文件与参数完整索引

公开视觉字段 3060 项。按页面和文件组织；配置值为独立模板的默认值。

内置图标名称：`arrow-up-right`、`bug`、`camera`、`check`、`chevron-down`、`chevron-left`、`chevron-right`、`chevron-up`、`time`、`file-search`、`info`、`circle-alert`、`clipboard`、`clipboard-copy`、`clock`、`command`、`copy`、`download`、`eraser`、`eye`、`eye-off`、`file-text`、`folder-open`、`globe`、`hard-drive`、`history`、`image`、`loader-circle`、`maximize`、`restore`、`minus`、`monitor`、`moon`、`network`、`package-open`、`package-search`、`palette`、`pencil-line`、`plus`、`power`、`radio`、`redo`、`refresh-cw`、`rocket`、`rotate-ccw`、`save`、`scan`、`search`、`settings`、`shield-check`、`sliders-horizontal`、`smartphone`、`sparkles`、`square`、`sun`、`terminal`、`delete`、`type`、`undo`、`video`、`waves`、`wrench`、`x`。在 icons.json 中按功能角色选用；自定义图标需本包入口注册。

### 主窗口

#### pages/shell/surfaces.json

主窗口 → 全局表面

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| root.base.submissionWarning | 主窗口 → 全局表面 → 全局基础 → 默认 → 提单·警告 | "#e5ad46" | CSS 提单·警告值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorPage | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Page | "#10131e" | CSS 颜色·Page值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorRootText | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Root·文字 | "#edf0fa" | CSS 颜色·Root·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorControl | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·控件 | "#22283b" | CSS 颜色·控件值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorSurface | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·表面 | "#171c2a" | CSS 颜色·表面值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorSurfaceRaised | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·表面·Raised | "#1a2030" | CSS 颜色·表面·Raised值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorInset | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Inset | "#121722" | CSS 颜色·Inset值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorBorder | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Border | "#353c57" | CSS 颜色·Border值；允许语义变量，不允许额外声明或脚本。 / border |
| root.base.colorBorderSubtle | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Border·Subtle | "#2b3246" | CSS 颜色·Border·Subtle值；允许语义变量，不允许额外声明或脚本。 / border |
| root.base.colorText | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·文字 | "#c7cee4" | CSS 颜色·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorBody | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·内容区 | "#dce2f4" | CSS 颜色·内容区值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorStrong | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Strong | "#f3f5ff" | CSS 颜色·Strong值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorMuted | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Muted | "#77839e" | CSS 颜色·Muted值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorSuccess | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·成功 | "#58cf93" | CSS 颜色·成功值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorWarning | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·警告 | "#e7ad58" | CSS 颜色·警告值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorDanger | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Danger | "#e9747d" | CSS 颜色·Danger值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorDangerIcon | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Danger·Icon | "#ff8f86" | CSS 颜色·Danger·Icon值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorScrollTrack | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Scroll·轨道 | "#151a29" | CSS 颜色·Scroll·轨道值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorScrollThumb | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Scroll·滑块 | "#3c486b" | CSS 颜色·Scroll·滑块值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.colorScrollThumbHover | 主窗口 → 全局表面 → 全局基础 → 默认 → 颜色·Scroll·滑块·悬停 | "#6878c8" | CSS 颜色·Scroll·滑块·悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| root.base.buttonSizeCompact | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·紧凑 | "28px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonSizeIcon | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·Icon | "30px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonSizeDefault | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·Default | "34px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonSizeDialog | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·弹窗 | "36px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonSizeNav | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·导航 | "40px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonSizeToolbar | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·尺寸·工具栏 | "48px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonPaddingInline | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·Padding·行内 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonPaddingCompact | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·Padding·紧凑 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonPaddingDialog | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·Padding·弹窗 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonMinWidth | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·Min·宽度 | "88px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| root.base.buttonDialogMinWidth | 主窗口 → 全局表面 → 全局基础 → 默认 → 按钮·弹窗·Min·宽度 | "112px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| surface.base.background | 主窗口 → 全局表面 → 表面 → 默认 → 背景 | "radial-gradient(ellipse at 78% 5%,rgba(77,94,177,.15),transparent 38%),var(--df-color-page)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.base.border | 主窗口 → 全局表面 → 表面 → 默认 → 边框 | "1px solid #2b3040" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| surface.base.borderRadius | 主窗口 → 全局表面 → 表面 → 默认 → 圆角 | "16px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| surface.base.shadow | 主窗口 → 全局表面 → 表面 → 默认 → 阴影 | "0 18px 54px rgba(2,6,15,.22),0 1px 0 rgba(255,255,255,.035) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.light.text | 主窗口 → 全局表面 → 表面 → 亮色 → 文字 | "#1d2735" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.background | 主窗口 → 全局表面 → 表面 → 亮色 → 背景 | "#f3f5f8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.scrollbarColor | 主窗口 → 全局表面 → 表面 → 亮色 → 滚动条配色 | "#b9c3d2 #edf0f5" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellMain.light.scrollbarColor | 主窗口 → 全局表面 → 应用·窗口·主体 → 亮色 → 滚动条配色 | "color-mix(in srgb,var(--df-accent) 42%,#9eabbf) transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| windowSurface.light.background | 主窗口 → 全局表面 → 窗口·表面 → 亮色 → 背景 | "radial-gradient(ellipse at 78% 5%,color-mix(in srgb,var(--df-accent) 11%,transparent),transparent 38%),#f3f5f8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.borderColor | 主窗口 → 全局表面 → 表面 → 亮色 → 边框颜色 | "#d8dee8" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| surface.light.shadow | 主窗口 → 全局表面 → 表面 → 亮色 → 阴影 | "0 18px 54px rgba(44,58,84,.13),0 1px 0 rgba(255,255,255,.9) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| topbar.light.borderColor | 主窗口 → 全局表面 → topbar → 亮色 → 边框颜色 | "#dfe4ec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| topbar.light.background | 主窗口 → 全局表面 → topbar → 亮色 → 背景 | "rgba(249,250,252,.9)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| brandMark.light.background | 主窗口 → 全局表面 → 品牌·标志 → 亮色 → 背景 | "linear-gradient(145deg,#668de0,#4969b5)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| brandMark.light.shadow | 主窗口 → 全局表面 → 品牌·标志 → 亮色 → 阴影 | "0 5px 18px color-mix(in srgb,var(--df-accent) 22%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| eyebrow.light.text | 主窗口 → 全局表面 → eyebrow → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| subheading.light.text | 主窗口 → 全局表面 → subheading → 亮色 → 文字 | "#68758a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| sectionRow.light.text | 主窗口 → 全局表面 → 分组·行 → 亮色 → 文字 | "#4d5c72" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| muted.light.text | 主窗口 → 全局表面 → 辅助文字 → 亮色 → 文字 | "#8490a2" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| versionPill.light.borderColor | 主窗口 → 全局表面 → 版本·Pill → 亮色 → 边框颜色 | "#b8c8e2" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| versionPill.light.text | 主窗口 → 全局表面 → 版本·Pill → 亮色 → 文字 | "#5272b5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.borderColor | 主窗口 → 全局表面 → 轻提示 → 亮色 → 边框颜色 | "#b8c8e2" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toast.light.background | 主窗口 → 全局表面 → 轻提示 → 亮色 → 背景 | "#e5ecfa" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.text | 主窗口 → 全局表面 → 轻提示 → 亮色 → 文字 | "#2f4d84" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.shadow | 主窗口 → 全局表面 → 轻提示 → 亮色 → 阴影 | "0 10px 30px rgba(43,66,105,.16)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toastSvg.light.text | 主窗口 → 全局表面 → 轻提示·图标 → 亮色 → 文字 | "#32936f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeSwitch.light.borderColor | 主窗口 → 全局表面 → 主题·Switch → 亮色 → 边框颜色 | "#d1d9e6" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShell.native.background | 主窗口 → 全局表面 → 应用·窗口 → Windows窗口 → 背景 | "rgba(16,19,30,var(--df-native-shell-alpha,.28))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellTopbar.native.background | 主窗口 → 全局表面 → 应用·窗口·Topbar → Windows窗口 → 背景 | "rgba(19,23,36,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellTopbar.native.borderColor | 主窗口 → 全局表面 → 应用·窗口·Topbar → Windows窗口 → 边框颜色 | "rgba(77,88,119,.42)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShellThemeLight.lightNative.background | 主窗口 → 全局表面 → 应用·窗口·主题·亮色 → 亮色·原生窗口 → 背景 | "rgb(243 245 248 / var(--df-native-shell-alpha,.6))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLight.lightNative.borderColor | 主窗口 → 全局表面 → 应用·窗口·主题·亮色 → 亮色·原生窗口 → 边框颜色 | "rgba(175,188,208,.58)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShellThemeLightTopbar.lightNative.background | 主窗口 → 全局表面 → 应用·窗口·主题·亮色·Topbar → 亮色·原生窗口 → 背景 | "rgba(249,250,252,var(--df-native-panel-alpha,.4))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightTopbar.lightNative.borderColor | 主窗口 → 全局表面 → 应用·窗口·主题·亮色·Topbar → 亮色·原生窗口 → 边框颜色 | "rgba(184,195,213,.54)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hostAppShellThemeLightTopbar.lightNative.background | 主窗口 → 全局表面 → 宿主·应用·窗口·主题·亮色·Topbar → 亮色·原生窗口 → 背景 | "rgba(251,252,253,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| themeAccentPickerButtonSpan.light.shadow | 主窗口 → 全局表面 → 主题·Accent·Picker·按钮·说明 → 亮色 → 阴影 | "0 0 0 1px rgba(31,42,58,.18),0 2px 7px rgba(43,59,83,.16)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| themeAccentPickerButtonActiveSpan.light.shadow | 主窗口 → 全局表面 → 主题·Accent·Picker·按钮·激活·说明 → 亮色 → 阴影 | "0 0 0 2px var(--df-ui-surface),0 0 0 4px var(--theme-accent-swatch),0 3px 9px rgba(43,59,83,.2)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.base.accentHover | 主窗口 → 全局表面 → 表面 → 默认 → 强调色·悬停 | "color-mix(in srgb,var(--df-accent) 84%,white)" | CSS 强调色·悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.base.line | 主窗口 → 全局表面 → 表面 → 默认 → line | "color-mix(in srgb,var(--df-accent) 9%,#30374c)" | CSS line值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.base.lineStrong | 主窗口 → 全局表面 → 表面 → 默认 → line·Strong | "color-mix(in srgb,var(--df-accent) 30%,#3a435d)" | CSS line·Strong值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.base.elevatedShadow | 主窗口 → 全局表面 → 表面 → 默认 → elevated·Shadow | "0 1px 0 rgba(255,255,255,.025) inset,0 5px 16px rgba(3,7,17,.08)" | CSS elevated·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.base.controlShadow | 主窗口 → 全局表面 → 表面 → 默认 → 控件·Shadow | "0 1px 2px rgba(3,7,17,.16)" | CSS 控件·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.base.uiHoverShadow | 主窗口 → 全局表面 → 表面 → 默认 → ui·悬停·Shadow | "rgba(2,6,15,.12)" | CSS ui·悬停·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.light.lineStrong | 主窗口 → 全局表面 → 表面 → 亮色 → line·Strong | "color-mix(in srgb,var(--df-accent) 28%,#c8d3e2)" | CSS line·Strong值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.elevatedShadow | 主窗口 → 全局表面 → 表面 → 亮色 → elevated·Shadow | "0 1px 0 rgba(255,255,255,.72) inset,0 4px 14px rgba(47,61,88,.04)" | CSS elevated·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.light.controlShadow | 主窗口 → 全局表面 → 表面 → 亮色 → 控件·Shadow | "0 1px 2px rgba(47,61,88,.08)" | CSS 控件·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| surface.light.uiHoverShadow | 主窗口 → 全局表面 → 表面 → 亮色 → ui·悬停·Shadow | "rgba(47,61,88,.12)" | CSS ui·悬停·Shadow值；允许语义变量，不允许额外声明或脚本。 / shadow |
| windowVersionPill.light.borderColor | 主窗口 → 全局表面 → 窗口·版本·Pill → 亮色 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 28%,#d7deea)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| versionPill.light.background | 主窗口 → 全局表面 → 版本·Pill → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 7%,#edf1f7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/chrome.json

主窗口 → 窗口边界与标题栏

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| themeLight.base.submissionWarning | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 提单·警告 | "#8a5900" | CSS 提单·警告值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorPage | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Page | "#f3f6fa" | CSS 颜色·Page值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorRootText | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Root·文字 | "#30445f" | CSS 颜色·Root·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorControl | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·控件 | "#eef2f7" | CSS 颜色·控件值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorSurface | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·表面 | "#fbfcfd" | CSS 颜色·表面值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorSurfaceRaised | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·表面·Raised | "#f5f7fa" | CSS 颜色·表面·Raised值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorInset | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Inset | "#f0f3f8" | CSS 颜色·Inset值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorBorder | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Border | "#d4dce8" | CSS 颜色·Border值；允许语义变量，不允许额外声明或脚本。 / border |
| themeLight.base.colorBorderSubtle | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Border·Subtle | "#dce2eb" | CSS 颜色·Border·Subtle值；允许语义变量，不允许额外声明或脚本。 / border |
| themeLight.base.colorText | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·文字 | "#53647d" | CSS 颜色·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorBody | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·内容区 | "#40516a" | CSS 颜色·内容区值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorStrong | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Strong | "#30445f" | CSS 颜色·Strong值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorMuted | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Muted | "#718096" | CSS 颜色·Muted值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorSuccess | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·成功 | "#247553" | CSS 颜色·成功值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorWarning | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·警告 | "#a16e2d" | CSS 颜色·警告值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorDanger | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Danger | "#b83e45" | CSS 颜色·Danger值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorDangerIcon | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Danger·Icon | "#b83e45" | CSS 颜色·Danger·Icon值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorScrollTrack | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Scroll·轨道 | "#edf1f7" | CSS 颜色·Scroll·轨道值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorScrollThumb | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Scroll·滑块 | "#aebed8" | CSS 颜色·Scroll·滑块值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLight.base.colorScrollThumbHover | 主窗口 → 窗口边界与标题栏 → 主题·亮色 → 默认 → 颜色·Scroll·滑块·悬停 | "#6687cf" | CSS 颜色·Scroll·滑块·悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| topbar.base.padding | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 内间距 | "0 22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| topbar.base.gap | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| topbar.base.borderBottom | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 下边框 | "1px solid #272c3b" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| topbar.base.background | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 背景 | "rgba(19,23,36,.9)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| topbar.base.paddingBlock | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 纵向内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| topbar.base.shadow | 主窗口 → 窗口边界与标题栏 → topbar → 默认 → 阴影 | "0 1px 0 color-mix(in srgb,var(--df-accent) 8%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| brandMark.base.borderRadius | 主窗口 → 窗口边界与标题栏 → 品牌·标志 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| brandMark.base.background | 主窗口 → 窗口边界与标题栏 → 品牌·标志 → 默认 → 背景 | "linear-gradient(145deg,#8290ff,#5a64d8)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| brandMark.base.text | 主窗口 → 窗口边界与标题栏 → 品牌·标志 → 默认 → 文字 | "#fff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| brandMark.base.shadow | 主窗口 → 窗口边界与标题栏 → 品牌·标志 → 默认 → 阴影 | "0 6px 20px color-mix(in srgb,var(--df-accent) 25%,transparent),0 1px 0 rgba(255,255,255,.24) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| brandMark.base.border | 主窗口 → 窗口边界与标题栏 → 品牌·标志 → 默认 → 边框 | "1px solid color-mix(in srgb,var(--df-accent-hover) 36%,transparent)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| brandCopy.base.gap | 主窗口 → 窗口边界与标题栏 → 品牌·内容 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dragHint.base.text | 主窗口 → 窗口边界与标题栏 → drag·提示 → 默认 → 文字 | "#68728b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowActions.base.gap | 主窗口 → 窗口边界与标题栏 → 窗口·Actions → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowActions.base.marginLeft | 主窗口 → 窗口边界与标题栏 → 窗口·Actions → 默认 → 左外间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| statusDot.base.background | 主窗口 → 窗口边界与标题栏 → 状态·指示点 → 默认 → 背景 | "#67d6a1" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| statusDot.base.marginRight | 主窗口 → 窗口边界与标题栏 → 状态·指示点 → 默认 → 右外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| statusDot.base.shadow | 主窗口 → 窗口边界与标题栏 → 状态·指示点 → 默认 → 阴影 | "0 0 8px #67d6a14d" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| main.base.scrollbarColor | 主窗口 → 窗口边界与标题栏 → 主体 → 默认 → 滚动条配色 | "color-mix(in srgb,var(--df-accent) 48%,#3a455f) transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| view.base.padding | 主窗口 → 窗口边界与标题栏 → view → 默认 → 内间距 | "38px 42px 26px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| view.base.narrowWindow.padding | 主窗口 → 窗口边界与标题栏 → view → 默认 → 窄窗口 → 内间距 | "30px 25px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| eyebrow.base.text | 主窗口 → 窗口边界与标题栏 → eyebrow → 默认 → 文字 | "#8995ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| eyebrow.base.marginBottom | 主窗口 → 窗口边界与标题栏 → eyebrow → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| subheading.base.text | 主窗口 → 窗口边界与标题栏 → subheading → 默认 → 文字 | "#8b95ad" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| subheading.base.margin | 主窗口 → 窗口边界与标题栏 → subheading → 默认 → 外间距 | "10px 0 25px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sectionRow.base.margin | 主窗口 → 窗口边界与标题栏 → 分组·行 → 默认 → 外间距 | "25px 2px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sectionRow.base.text | 主窗口 → 窗口边界与标题栏 → 分组·行 → 默认 → 文字 | "#b7bfd5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| muted.base.text | 主窗口 → 窗口边界与标题栏 → 辅助文字 → 默认 → 文字 | "#68738c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| imageClip.base.padding | 主窗口 → 窗口边界与标题栏 → 图片·片段 → 默认 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| imageClip.base.gap | 主窗口 → 窗口边界与标题栏 → 图片·片段 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| primary.base.paddingBlock | 主窗口 → 窗口边界与标题栏 → primary → 默认 → 纵向内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| versionPill.base.border | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 边框 | "1px solid #41496a" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| versionPill.base.borderRadius | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| versionPill.base.padding | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 内间距 | "4px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| versionPill.base.text | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 文字 | "#a5adff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.base.gap | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toast.base.padding | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 内间距 | "11px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toast.base.border | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 边框 | "1px solid #3a4565" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| toast.base.background | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 背景 | "#252d43" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.base.borderRadius | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| toast.base.text | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 文字 | "#dce2ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.base.shadow | 主窗口 → 窗口边界与标题栏 → 轻提示 → 默认 → 阴影 | "0 8px 20px rgba(0,0,0,.2),inset 3px 0 0 var(--df-accent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toastSvg.base.text | 主窗口 → 窗口边界与标题栏 → 轻提示·图标 → 默认 → 文字 | "#77dfb0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeSwitch.base.gap | 主窗口 → 窗口边界与标题栏 → 主题·Switch → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeSwitch.base.padding | 主窗口 → 窗口边界与标题栏 → 主题·Switch → 默认 → 内间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeSwitch.base.border | 主窗口 → 窗口边界与标题栏 → 主题·Switch → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| themeSwitch.base.borderRadius | 主窗口 → 窗口边界与标题栏 → 主题·Switch → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| selectionHandle.base.border | 主窗口 → 窗口边界与标题栏 → 选区·手柄 → 默认 → 边框 | "1px solid #172137" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| selectionHandle.base.borderRadius | 主窗口 → 窗口边界与标题栏 → 选区·手柄 → 默认 → 圆角 | "2px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| selectionHandle.base.background | 主窗口 → 窗口边界与标题栏 → 选区·手柄 → 默认 → 背景 | "#b8c9ff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| selectionHandle.base.shadow | 主窗口 → 窗口边界与标题栏 → 选区·手柄 → 默认 → 阴影 | "0 0 0 1px rgba(255,255,255,.75)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| textClip.base.paddingRight | 主窗口 → 窗口边界与标题栏 → 文字·片段 → 默认 → 右内间距 | "50px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeAccentPicker.base.gap | 主窗口 → 窗口边界与标题栏 → 主题·Accent·Picker → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeAccentPickerButtonSpan.base.shadow | 主窗口 → 窗口边界与标题栏 → 主题·Accent·Picker·按钮·说明 → 默认 → 阴影 | "0 0 0 1px rgba(255,255,255,.2),0 2px 7px rgba(0,0,0,.25)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| themeAccentPickerButtonActiveSpan.base.shadow | 主窗口 → 窗口边界与标题栏 → 主题·Accent·Picker·按钮·激活·说明 → 默认 → 阴影 | "0 0 0 2px var(--df-ui-surface),0 0 0 4px var(--theme-accent-swatch),0 3px 9px rgba(0,0,0,.32)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| versionPill.base.borderColor | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 34%,#41496a)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| versionPill.base.background | 主窗口 → 窗口边界与标题栏 → 版本·Pill → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 9%,#292f44)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toastError.base.borderColor | 主窗口 → 窗口边界与标题栏 → 轻提示·错误 → 默认 → 边框颜色 | "color-mix(in srgb,#e56d76 56%,var(--df-line))" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toastError.base.shadow | 主窗口 → 窗口边界与标题栏 → 轻提示·错误 → 默认 → 阴影 | "0 8px 20px rgba(0,0,0,.2),inset 3px 0 0 #e56d76" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toastErrorSvg.base.text | 主窗口 → 窗口边界与标题栏 → 轻提示·错误·图标 → 默认 → 文字 | "#e56d76" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/scrollbars.json

主窗口 → 滚动条

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| browserScrollbarThumb.base.border | 主窗口 → 滚动条 → browser·滚动条·滑块 → 默认 → 边框 | "3px solid var(--df-color-scroll-track)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| browserScrollbarThumb.base.borderRadius | 主窗口 → 滚动条 → browser·滚动条·滑块 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| mainBrowserScrollbarTrack.base.margin | 主窗口 → 滚动条 → 主体·Browser·滚动条·轨道 → 默认 → 外间距 | "7px 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| mainBrowserScrollbarThumb.base.background | 主窗口 → 滚动条 → 主体·Browser·滚动条·滑块 → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 48%,#3a455f)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| mainBrowserScrollbarThumb.base.border | 主窗口 → 滚动条 → 主体·Browser·滚动条·滑块 → 默认 → 边框 | "2px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| mainBrowserScrollbarThumb.base.borderRadius | 主窗口 → 滚动条 → 主体·Browser·滚动条·滑块 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| mainBrowserScrollbarThumb.base.shadow | 主窗口 → 滚动条 → 主体·Browser·滚动条·滑块 → 默认 → 阴影 | "inset 0 0 0 1px color-mix(in srgb,var(--df-accent) 22%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| mainBrowserScrollbarThumbHover.base.background | 主窗口 → 滚动条 → 主体·Browser·滚动条·滑块·悬停 → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 72%,#6c7895)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| browserScrollbarTrack.light.background | 主窗口 → 滚动条 → browser·滚动条·轨道 → 亮色 → 背景 | "#edf0f5" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| browserScrollbarThumb.light.background | 主窗口 → 滚动条 → browser·滚动条·滑块 → 亮色 → 背景 | "#b9c3d2" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| browserScrollbarThumb.light.borderColor | 主窗口 → 滚动条 → browser·滚动条·滑块 → 亮色 → 边框颜色 | "#edf0f5" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| browserScrollbarThumbHover.light.background | 主窗口 → 滚动条 → browser·滚动条·滑块·悬停 → 亮色 → 背景 | "#8097bf" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| browserScrollbarCorner.light.background | 主窗口 → 滚动条 → browser·滚动条·角落 → 亮色 → 背景 | "#edf0f5" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellMainBrowserScrollbarThumb.light.background | 主窗口 → 滚动条 → 应用·窗口·主体·Browser·滚动条·滑块 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 42%,#9eabbf)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellMainBrowserScrollbarThumb.light.shadow | 主窗口 → 滚动条 → 应用·窗口·主体·Browser·滚动条·滑块 → 亮色 → 阴影 | "inset 0 0 0 1px color-mix(in srgb,var(--df-accent) 22%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| appShellMainBrowserScrollbarThumbHover.light.background | 主窗口 → 滚动条 → 应用·窗口·主体·Browser·滚动条·滑块·悬停 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 68%,#7187aa)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/navigation.json

主窗口 → 侧边导航

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| sidebar.base.padding | 主窗口 → 侧边导航 → 侧栏 → 默认 → 内间距 | "24px 13px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sidebar.base.borderRight | 主窗口 → 侧边导航 → 侧栏 → 默认 → 右边框 | "1px solid #272c3b" | CSS 右边框值；允许语义变量，不允许额外声明或脚本。 / border |
| sidebar.base.background | 主窗口 → 侧边导航 → 侧栏 → 默认 → 背景 | "rgba(18,22,34,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| sidebar.base.shadow | 主窗口 → 侧边导航 → 侧栏 → 默认 → 阴影 | "1px 0 0 rgba(255,255,255,.018) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| sideLabel.base.text | 主窗口 → 侧边导航 → side·标签 → 默认 → 文字 | "#67728d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| sideLabel.base.margin | 主窗口 → 侧边导航 → side·标签 → 默认 → 外间距 | "0 11px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| nav.base.gap | 主窗口 → 侧边导航 → 导航 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| nav.base.marginBottom | 主窗口 → 侧边导航 → 导航 → 默认 → 下外间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sidebar.light.borderColor | 主窗口 → 侧边导航 → 侧栏 → 亮色 → 边框颜色 | "#dfe4ec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| sidebar.light.background | 主窗口 → 侧边导航 → 侧栏 → 亮色 → 背景 | "rgba(232,236,243,.74)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| sideLabel.light.text | 主窗口 → 侧边导航 → side·标签 → 亮色 → 文字 | "#7d8899" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| sidebarPrimaryNav.base.gap | 主窗口 → 侧边导航 → 侧栏·Primary·导航 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appShellSidebar.native.background | 主窗口 → 侧边导航 → 应用·窗口·侧栏 → Windows窗口 → 背景 | "rgba(18,22,34,var(--df-native-shell-alpha,.28))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellSidebar.native.borderColor | 主窗口 → 侧边导航 → 应用·窗口·侧栏 → Windows窗口 → 边框颜色 | "rgba(77,88,119,.38)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShellThemeLightSidebar.lightNative.background | 主窗口 → 侧边导航 → 应用·窗口·主题·亮色·侧栏 → 亮色·原生窗口 → 背景 | "rgba(232,236,243,var(--df-native-panel-alpha,.4))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightSidebar.lightNative.borderColor | 主窗口 → 侧边导航 → 应用·窗口·主题·亮色·侧栏 → 亮色·原生窗口 → 边框颜色 | "rgba(184,195,213,.5)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hostAppShellThemeLightSidebar.lightNative.background | 主窗口 → 侧边导航 → 宿主·应用·窗口·主题·亮色·侧栏 → 亮色·原生窗口 → 背景 | "rgb(235 239 245 / var(--df-native-shell-alpha,.6))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| navBefore.base.borderRadius | 主窗口 → 侧边导航 → 导航·Before → 默认 → 圆角 | "2px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/shell/search.json

主窗口 → 搜索与结果

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| searchbox.base.gap | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| searchbox.base.padding | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 内间距 | "0 15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| searchbox.base.paddingBlock | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| searchbox.base.background | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 背景 | "#191f30" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| searchbox.base.border | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 边框 | "1px solid #353d58" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| searchbox.base.borderRadius | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| searchbox.base.text | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 文字 | "#929db9" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchbox.base.shadow | 主窗口 → 搜索与结果 → 搜索框 → 默认 → 阴影 | "0 8px 24px #00000014" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| searchboxFocusWithin.base.borderColor | 主窗口 → 搜索与结果 → 搜索框·焦点·Within → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| searchboxInput.base.text | 主窗口 → 搜索与结果 → 搜索框·输入框 → 默认 → 文字 | "#f2f4ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxInputPlaceholder.base.text | 主窗口 → 搜索与结果 → 搜索框·输入框·Placeholder → 默认 → 文字 | "#66718c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxKbd.base.background | 主窗口 → 搜索与结果 → 搜索框·按键 → 默认 → 背景 | "#292f44" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxKbd.base.border | 主窗口 → 搜索与结果 → 搜索框·按键 → 默认 → 边框 | "1px solid #3b435c" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| searchboxKbd.base.text | 主窗口 → 搜索与结果 → 搜索框·按键 → 默认 → 文字 | "#9ca7c6" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxKbd.base.padding | 主窗口 → 搜索与结果 → 搜索框·按键 → 默认 → 内间距 | "3px 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| searchboxKbd.base.borderRadius | 主窗口 → 搜索与结果 → 搜索框·按键 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| resultList.base.gap | 主窗口 → 搜索与结果 → 结果·列表 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| result.base.gap | 主窗口 → 搜索与结果 → 结果 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| result.base.padding | 主窗口 → 搜索与结果 → 结果 → 默认 → 内间距 | "0 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| result.base.border | 主窗口 → 搜索与结果 → 结果 → 默认 → 边框 | "1px solid #292f42" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| result.base.borderRadius | 主窗口 → 搜索与结果 → 结果 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| resultHover.base.borderColor | 主窗口 → 搜索与结果 → 结果·悬停 → 默认 → 边框颜色 | "#4d5882" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| resultHover.base.background | 主窗口 → 搜索与结果 → 结果·悬停 → 默认 → 背景 | "#20263a" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultHover.base.shadow | 主窗口 → 搜索与结果 → 结果·悬停 → 默认 → 阴影 | "0 10px 24px color-mix(in srgb,var(--df-accent) 9%,rgba(0,0,0,.18))" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| resultIcon.base.borderRadius | 主窗口 → 搜索与结果 → 结果·Icon → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| resultIcon.base.background | 主窗口 → 搜索与结果 → 结果·Icon → 默认 → 背景 | "#292f47" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIcon.base.text | 主窗口 → 搜索与结果 → 结果·Icon → 默认 → 文字 | "#a3adff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconWeb.base.background | 主窗口 → 搜索与结果 → 结果·Icon·网页 → 默认 → 背景 | "#1c3540" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconWeb.base.text | 主窗口 → 搜索与结果 → 结果·Icon·网页 → 默认 → 文字 | "#6dd6d4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconFolder.base.background | 主窗口 → 搜索与结果 → 结果·Icon·文件夹 → 默认 → 背景 | "#3b3025" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconFolder.base.text | 主窗口 → 搜索与结果 → 结果·Icon·文件夹 → 默认 → 文字 | "#e8b977" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultCopy.base.gap | 主窗口 → 搜索与结果 → 结果·内容 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| resultCopySpan.base.text | 主窗口 → 搜索与结果 → 结果·内容·说明 → 默认 → 文字 | "#727d98" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultGo.base.text | 主窗口 → 搜索与结果 → 结果·Go → 默认 → 文字 | "#5d6884" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| tip.base.marginTop | 主窗口 → 搜索与结果 → 提示 → 默认 → 上外间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tip.base.gap | 主窗口 → 搜索与结果 → 提示 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tip.base.padding | 主窗口 → 搜索与结果 → 提示 → 默认 → 内间距 | "12px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tip.base.borderRadius | 主窗口 → 搜索与结果 → 提示 → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| tip.base.text | 主窗口 → 搜索与结果 → 提示 → 默认 → 文字 | "#7f8aa6" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| tipIcon.base.text | 主窗口 → 搜索与结果 → 提示·Icon → 默认 → 文字 | "#a1aaff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| empty.base.gap | 主窗口 → 搜索与结果 → 空状态 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| empty.base.padding | 主窗口 → 搜索与结果 → 空状态 → 默认 → 内间距 | "65px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| empty.base.text | 主窗口 → 搜索与结果 → 空状态 → 默认 → 文字 | "#707b97" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| emptyB.base.text | 主窗口 → 搜索与结果 → 空状态·主信息 → 默认 → 文字 | "#c5cbe0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchbox.light.borderColor | 主窗口 → 搜索与结果 → 搜索框 → 亮色 → 边框颜色 | "#ccd5e3" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| searchbox.light.text | 主窗口 → 搜索与结果 → 搜索框 → 亮色 → 文字 | "#728096" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchbox.light.shadow | 主窗口 → 搜索与结果 → 搜索框 → 亮色 → 阴影 | "0 8px 24px rgba(51,69,99,.08)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| searchboxFocusWithin.light.borderColor | 主窗口 → 搜索与结果 → 搜索框·焦点·Within → 亮色 → 边框颜色 | "#6687cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| searchboxInput.light.text | 主窗口 → 搜索与结果 → 搜索框·输入框 → 亮色 → 文字 | "#1f2c3e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxInputPlaceholder.light.text | 主窗口 → 搜索与结果 → 搜索框·输入框·Placeholder → 亮色 → 文字 | "#8995a7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxKbd.light.background | 主窗口 → 搜索与结果 → 搜索框·按键 → 亮色 → 背景 | "#edf1f7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| searchboxKbd.light.borderColor | 主窗口 → 搜索与结果 → 搜索框·按键 → 亮色 → 边框颜色 | "#d7deea" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| searchboxKbd.light.text | 主窗口 → 搜索与结果 → 搜索框·按键 → 亮色 → 文字 | "#687894" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| result.light.borderColor | 主窗口 → 搜索与结果 → 结果 → 亮色 → 边框颜色 | "#dce2eb" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| resultHover.light.borderColor | 主窗口 → 搜索与结果 → 结果·悬停 → 亮色 → 边框颜色 | "#a9bddf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| resultHover.light.background | 主窗口 → 搜索与结果 → 结果·悬停 → 亮色 → 背景 | "#f1f5fc" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultHover.light.shadow | 主窗口 → 搜索与结果 → 结果·悬停 → 亮色 → 阴影 | "0 10px 24px color-mix(in srgb,var(--df-accent) 8%,rgba(47,61,88,.12))" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| resultIcon.light.background | 主窗口 → 搜索与结果 → 结果·Icon → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIcon.light.text | 主窗口 → 搜索与结果 → 结果·Icon → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconWeb.light.background | 主窗口 → 搜索与结果 → 结果·Icon·网页 → 亮色 → 背景 | "#e0f0ef" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconWeb.light.text | 主窗口 → 搜索与结果 → 结果·Icon·网页 → 亮色 → 文字 | "#298c8a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconFolder.light.background | 主窗口 → 搜索与结果 → 结果·Icon·文件夹 → 亮色 → 背景 | "#f5eadb" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| resultIconFolder.light.text | 主窗口 → 搜索与结果 → 结果·Icon·文件夹 → 亮色 → 文字 | "#b47633" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultCopySpan.light.text | 主窗口 → 搜索与结果 → 结果·内容·说明 → 亮色 → 文字 | "#7e8b9e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| resultGo.light.text | 主窗口 → 搜索与结果 → 结果·Go → 亮色 → 文字 | "#7b94c2" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| tip.light.background | 主窗口 → 搜索与结果 → 提示 → 亮色 → 背景 | "#e9eef7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| tip.light.text | 主窗口 → 搜索与结果 → 提示 → 亮色 → 文字 | "#687993" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| tipIcon.light.text | 主窗口 → 搜索与结果 → 提示·Icon → 亮色 → 文字 | "#5277c5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| empty.light.text | 主窗口 → 搜索与结果 → 空状态 → 亮色 → 文字 | "#7f8da2" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| emptyB.light.text | 主窗口 → 搜索与结果 → 空状态·主信息 → 亮色 → 文字 | "#40516b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| applicationSearchbox.base.shadow | 主窗口 → 搜索与结果 → application·搜索框 → 默认 → 阴影 | "var(--df-elevated-shadow)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| windowResultHover.base.shadow | 主窗口 → 搜索与结果 → 窗口·结果·悬停 → 默认 → 阴影 | "0 10px 24px var(--df-ui-hover-shadow)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

#### pages/shell/utilities.json

主窗口 → 公共工具

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| toolbar.base.gap | 主窗口 → 公共工具 → 截图工具栏 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolbar.base.marginBottom | 主窗口 → 公共工具 → 截图工具栏 → 默认 → 下外间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tool.base.border | 主窗口 → 公共工具 → 工具 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| tool.base.shadow | 主窗口 → 公共工具 → 工具 → 默认 → 阴影 | "var(--df-control-shadow)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toolHover.base.borderColor | 主窗口 → 公共工具 → 工具·悬停 → 默认 → 边框颜色 | "#6674df" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toolHover.base.background | 主窗口 → 公共工具 → 工具·悬停 → 默认 → 背景 | "#303858" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toolHover.base.text | 主窗口 → 公共工具 → 工具·悬停 → 默认 → 文字 | "#e6e9ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toolDivider.base.background | 主窗口 → 公共工具 → 工具·分隔线 → 默认 → 背景 | "#353b50" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toolDivider.base.margin | 主窗口 → 公共工具 → 工具·分隔线 → 默认 → 外间距 | "0 3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| textAnnotation.base.padding | 主窗口 → 公共工具 → 文字·标注 → 默认 → 内间距 | "8px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| textAnnotation.base.background | 主窗口 → 公共工具 → 文字·标注 → 默认 → 背景 | "#191f30" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| textAnnotation.base.border | 主窗口 → 公共工具 → 文字·标注 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| textAnnotation.base.borderRadius | 主窗口 → 公共工具 → 文字·标注 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| textAnnotation.base.text | 主窗口 → 公共工具 → 文字·标注 → 默认 → 文字 | "#e8ebfa" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| textAnnotation.base.marginBottom | 主窗口 → 公共工具 → 文字·标注 → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| canvasWrap.base.border | 主窗口 → 公共工具 → 画布·Wrap → 默认 → 边框 | "1px dashed #363e58" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| canvasWrap.base.borderRadius | 主窗口 → 公共工具 → 画布·Wrap → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| canvasWrap.base.background | 主窗口 → 公共工具 → 画布·Wrap → 默认 → 背景 | "repeating-linear-gradient(45deg,var(--df-ui-surface),var(--df-ui-surface) 10px,#141927 10px,#141927 20px)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| cameraOrb.base.background | 主窗口 → 公共工具 → 截图·指示球 → 默认 → 背景 | "#252c44" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| cameraOrb.base.border | 主窗口 → 公共工具 → 截图·指示球 → 默认 → 边框 | "1px solid #3b4568" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| cameraOrb.base.text | 主窗口 → 公共工具 → 截图·指示球 → 默认 → 文字 | "#9da8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| cameraOrb.base.borderRadius | 主窗口 → 公共工具 → 截图·指示球 → 默认 → 圆角 | "18px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| cameraOrb.base.marginBottom | 主窗口 → 公共工具 → 截图·指示球 → 默认 → 下外间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| rangeControl.base.gap | 主窗口 → 公共工具 → 滑块·控件 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| rangeControlInputTypeRange.base.accentColor | 主窗口 → 公共工具 → 滑块·控件·输入框·Type·滑块 → 默认 → 原生控件颜色 | "#7e8aff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| rangeControlOutput.base.text | 主窗口 → 公共工具 → 滑块·控件·Output → 默认 → 文字 | "#b9c2e8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| tool.light.text | 主窗口 → 公共工具 → 工具 → 亮色 → 文字 | "#53647d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toolHover.light.borderColor | 主窗口 → 公共工具 → 工具·悬停 → 亮色 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 48%,#ccd5e3)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toolHover.light.background | 主窗口 → 公共工具 → 工具·悬停 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 13%,#f7f9fc)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toolHover.light.text | 主窗口 → 公共工具 → 工具·悬停 → 亮色 → 文字 | "#385b9c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| textAnnotation.light.borderColor | 主窗口 → 公共工具 → 文字·标注 → 亮色 → 边框颜色 | "#ccd5e3" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| canvasWrap.light.borderColor | 主窗口 → 公共工具 → 画布·Wrap → 亮色 → 边框颜色 | "#cbd5e3" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| canvasWrap.light.background | 主窗口 → 公共工具 → 画布·Wrap → 亮色 → 背景 | "repeating-linear-gradient(45deg,#eef1f5,#eef1f5 10px,#e9edf2 10px,#e9edf2 20px)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| cameraOrb.light.background | 主窗口 → 公共工具 → 截图·指示球 → 亮色 → 背景 | "#e6edf9" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| cameraOrb.light.borderColor | 主窗口 → 公共工具 → 截图·指示球 → 亮色 → 边框颜色 | "#c6d5ee" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| cameraOrb.light.text | 主窗口 → 公共工具 → 截图·指示球 → 亮色 → 文字 | "#5d7dc2" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| rangeControlInputTypeRange.light.accentColor | 主窗口 → 公共工具 → 滑块·控件·输入框·Type·滑块 → 亮色 → 原生控件颜色 | "#5f7fc6" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| rangeControlOutput.light.text | 主窗口 → 公共工具 → 滑块·控件·Output → 亮色 → 文字 | "#5873a7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| sliderTrack.base.borderRadius | 主窗口 → 公共工具 → 滑块轨道 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| rangeControlInputTypeRangeBrowserSliderThumb.base.marginTop | 主窗口 → 公共工具 → 滑块·控件·输入框·Type·滑块·Browser·Slider·滑块 → 默认 → 上外间距 | "-5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| rangeControlInputTypeRangeBrowserSliderThumb.base.border | 主窗口 → 公共工具 → 滑块·控件·输入框·Type·滑块·Browser·Slider·滑块 → 默认 → 边框 | "2px solid color-mix(in srgb,var(--df-accent) 76%,transparent)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| rangeControlInputTypeRangeBrowserSliderThumb.base.shadow | 主窗口 → 公共工具 → 滑块·控件·输入框·Type·滑块·Browser·Slider·滑块 → 默认 → 阴影 | "0 0 0 3px color-mix(in srgb,var(--df-accent) 18%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| sliderThumbHover.base.shadow | 主窗口 → 公共工具 → 滑块悬停 → 默认 → 阴影 | "0 0 0 5px color-mix(in srgb,var(--df-accent) 24%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toolHoverDisabled.base.shadow | 主窗口 → 公共工具 → 工具·悬停·禁用 → 默认 → 阴影 | "0 5px 14px color-mix(in srgb,var(--df-accent) 10%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

#### pages/shell/footer.json

主窗口 → 页脚

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| footer.base.borderTop | 主窗口 → 页脚 → 页脚 → 默认 → 上边框 | "1px solid #252b3b" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| footer.base.background | 主窗口 → 页脚 → 页脚 → 默认 → 背景 | "#141826" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| footer.base.padding | 主窗口 → 页脚 → 页脚 → 默认 → 内间距 | "0 17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| footer.base.text | 主窗口 → 页脚 → 页脚 → 默认 → 文字 | "#68738d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| footer.base.paddingBlock | 主窗口 → 页脚 → 页脚 → 默认 → 纵向内间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| footerB.base.text | 主窗口 → 页脚 → 底部操作·主信息 → 默认 → 文字 | "#a1abc4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| footerB.base.marginLeft | 主窗口 → 页脚 → 底部操作·主信息 → 默认 → 左外间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterMeta.base.gap | 主窗口 → 页脚 → 应用·底部操作·Meta → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterVersion.base.marginLeft | 主窗口 → 页脚 → 应用·底部操作·版本 → 默认 → 左外间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackTrigger.base.gap | 主窗口 → 页脚 → 应用·底部操作·反馈·触发按钮 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackTrigger.base.padding | 主窗口 → 页脚 → 应用·底部操作·反馈·触发按钮 → 默认 → 内间距 | "0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackPopover.base.gap | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackPopover.base.padding | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackPopover.base.border | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 边框 | "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| appFooterFeedbackPopover.base.borderRadius | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| appFooterFeedbackPopover.base.background | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 背景 | "rgba(25,30,44,.68)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appFooterFeedbackPopover.base.shadow | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 默认 → 阴影 | "0 14px 32px rgba(0,0,0,.3)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| appFooterFeedbackPopoverAfter.base.borderRight | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层·After → 默认 → 右边框 | "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))" | CSS 右边框值；允许语义变量，不允许额外声明或脚本。 / border |
| appFooterFeedbackPopoverAfter.base.borderBottom | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层·After → 默认 → 下边框 | "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| appFooterFeedbackPopoverAfter.base.background | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层·After → 默认 → 背景 | "rgba(25,30,44,.78)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appFooterFeedbackTitle.base.padding | 主窗口 → 页脚 → 应用·底部操作·反馈·标题 → 默认 → 内间距 | "2px 7px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| appFooterFeedbackTitle.base.text | 主窗口 → 页脚 → 应用·底部操作·反馈·标题 → 默认 → 文字 | "#7f8aa3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| footer.light.borderColor | 主窗口 → 页脚 → 页脚 → 亮色 → 边框颜色 | "#dfe4ec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| footer.light.background | 主窗口 → 页脚 → 页脚 → 亮色 → 背景 | "#e9edf3" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| footer.light.text | 主窗口 → 页脚 → 页脚 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| footerB.light.text | 主窗口 → 页脚 → 底部操作·主信息 → 亮色 → 文字 | "#5b6e8e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| appFooterFeedbackPopover.light.borderColor | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 亮色 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 20%,rgba(86,103,128,.22))" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appFooterFeedbackPopover.light.background | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 亮色 → 背景 | "rgba(247,249,252,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appFooterFeedbackPopover.light.shadow | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层 → 亮色 → 阴影 | "0 14px 32px rgba(57,72,94,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| appFooterFeedbackPopoverAfter.light.borderColor | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层·After → 亮色 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 20%,rgba(86,103,128,.22))" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appFooterFeedbackPopoverAfter.light.background | 主窗口 → 页脚 → 应用·底部操作·反馈·浮层·After → 亮色 → 背景 | "rgba(247,249,252,.86)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appFooterFeedbackTitle.light.text | 主窗口 → 页脚 → 应用·底部操作·反馈·标题 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellFooter.native.background | 主窗口 → 页脚 → 应用·窗口·底部操作 → Windows窗口 → 背景 | "rgba(20,24,38,var(--df-native-shell-alpha,.28))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellFooter.native.borderColor | 主窗口 → 页脚 → 应用·窗口·底部操作 → Windows窗口 → 边框颜色 | "rgba(77,88,119,.36)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShellThemeLightFooter.lightNative.background | 主窗口 → 页脚 → 应用·窗口·主题·亮色·底部操作 → 亮色·原生窗口 → 背景 | "rgba(233,237,243,var(--df-native-shell-alpha,.32))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightFooter.lightNative.borderColor | 主窗口 → 页脚 → 应用·窗口·主题·亮色·底部操作 → 亮色·原生窗口 → 边框颜色 | "rgba(184,195,213,.5)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |

#### pages/shell/dialogs.json

主窗口 → 通用弹窗

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| analysisEndpointControl.base.gap | 主窗口 → 通用弹窗 → 分析·服务地址·控件 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| analysisEndpointControlCode.base.text | 主窗口 → 通用弹窗 → 分析·服务地址·控件·Code → 默认 → 文字 | "var(--df-description-color,#8793aa)" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| debugVersionControl.base.gap | 主窗口 → 通用弹窗 → 调试·版本·控件 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogShell.base.shadow | 主窗口 → 通用弹窗 → 弹窗·窗口 → 默认 → 阴影 | "0 18px 54px rgba(2,6,15,.22)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| embeddedDialogRoot.base.background | 主窗口 → 通用弹窗 → embedded·弹窗·Root → 默认 → 背景 | "rgba(0,0,0,.3)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| embeddedDialogRootThemeLight.light.background | 主窗口 → 通用弹窗 → embedded·弹窗·Root·主题·亮色 → 亮色 → 背景 | "rgba(42,56,80,.12)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/environment.json

主窗口 → 环境检测

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| environmentDialogBackdrop.base.padding | 主窗口 → 环境检测 → 环境·弹窗·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogBackdrop.base.background | 主窗口 → 环境检测 → 环境·弹窗·遮罩 → 默认 → 背景 | "rgba(5,8,14,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| environmentDialog.base.border | 主窗口 → 环境检测 → 环境·弹窗 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| environmentDialog.base.borderRadius | 主窗口 → 环境检测 → 环境·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| environmentDialog.base.shadow | 主窗口 → 环境检测 → 环境·弹窗 → 默认 → 阴影 | "0 26px 80px rgba(0,0,0,.48)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| environmentDialogHeader.base.padding | 主窗口 → 环境检测 → 环境·弹窗·标题区 → 默认 → 内间距 | "0 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogHeader.base.borderBottom | 主窗口 → 环境检测 → 环境·弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-line)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| environmentDialogHeader.base.paddingBlock | 主窗口 → 环境检测 → 环境·弹窗·标题区 → 默认 → 纵向内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogHeaderDiv.base.gap | 主窗口 → 环境检测 → 环境·弹窗·标题区·内容组 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogHeaderSpan.base.marginTop | 主窗口 → 环境检测 → 环境·弹窗·标题区·说明 → 默认 → 上外间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolList.base.gap | 主窗口 → 环境检测 → 环境·工具·列表 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolList.base.padding | 主窗口 → 环境检测 → 环境·工具·列表 → 默认 → 内间距 | "16px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentLoading.base.gap | 主窗口 → 环境检测 → 环境·加载 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolItem.base.gap | 主窗口 → 环境检测 → 环境·工具·条目 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolItem.base.padding | 主窗口 → 环境检测 → 环境·工具·条目 → 默认 → 内间距 | "9px 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolItem.base.border | 主窗口 → 环境检测 → 环境·工具·条目 → 默认 → 边框 | "1px solid var(--df-line)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| environmentToolItem.base.borderRadius | 主窗口 → 环境检测 → 环境·工具·条目 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| environmentToolIcon.base.borderRadius | 主窗口 → 环境检测 → 环境·工具·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| environmentToolItemDiv.base.gap | 主窗口 → 环境检测 → 环境·工具·条目·内容组 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentToolItemEmAvailable.base.text | 主窗口 → 环境检测 → 环境·工具·条目·状态·可用 → 默认 → 文字 | "#5fcf94" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| environmentToolItemEmInstalling.base.text | 主窗口 → 环境检测 → 环境·工具·条目·状态·安装中 → 默认 → 文字 | "#e4ac5d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| environmentToolItemEmMissing.base.text | 主窗口 → 环境检测 → 环境·工具·条目·状态·缺失 → 默认 → 文字 | "#e7838b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| environmentDialogFooter.base.gap | 主窗口 → 环境检测 → 环境·弹窗·底部操作 → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogFooter.base.padding | 主窗口 → 环境检测 → 环境·弹窗·底部操作 → 默认 → 内间距 | "10px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogFooter.base.borderTop | 主窗口 → 环境检测 → 环境·弹窗·底部操作 → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| environmentDialogFooterSpan.base.gap | 主窗口 → 环境检测 → 环境·弹窗·底部操作·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogFooterDiv.base.gap | 主窗口 → 环境检测 → 环境·弹窗·底部操作·内容组 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| environmentDialogBackdrop.light.background | 主窗口 → 环境检测 → 环境·弹窗·遮罩 → 亮色 → 背景 | "rgba(38,50,69,.42)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/cache.json

主窗口 → 清理缓存

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| cacheClearDialog.base.border | 主窗口 → 清理缓存 → 缓存·清理·弹窗 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| cacheClearDialog.base.borderRadius | 主窗口 → 清理缓存 → 缓存·清理·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| cacheClearDialog.base.shadow | 主窗口 → 清理缓存 → 缓存·清理·弹窗 → 默认 → 阴影 | "0 26px 80px rgba(0,0,0,.48)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| cacheClearDialogHeader.base.gap | 主窗口 → 清理缓存 → 缓存·清理·弹窗·标题区 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogHeader.base.padding | 主窗口 → 清理缓存 → 缓存·清理·弹窗·标题区 → 默认 → 内间距 | "15px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogHeader.base.borderBottom | 主窗口 → 清理缓存 → 缓存·清理·弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-line)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| cacheClearDialogIcon.base.borderRadius | 主窗口 → 清理缓存 → 缓存·清理·弹窗·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| cacheClearDialogIcon.base.background | 主窗口 → 清理缓存 → 缓存·清理·弹窗·Icon → 默认 → 背景 | "color-mix(in srgb,#d85662 16%,transparent)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| cacheClearDialogIcon.base.text | 主窗口 → 清理缓存 → 缓存·清理·弹窗·Icon → 默认 → 文字 | "#f08b91" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| cacheClearDialogHeaderP.base.margin | 主窗口 → 清理缓存 → 缓存·清理·弹窗·标题区·说明段落 → 默认 → 外间距 | "4px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogBody.base.gap | 主窗口 → 清理缓存 → 缓存·清理·弹窗·内容区 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogBody.base.padding | 主窗口 → 清理缓存 → 缓存·清理·弹窗·内容区 → 默认 → 内间距 | "18px 20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogBodyCode.base.padding | 主窗口 → 清理缓存 → 缓存·清理·弹窗·内容区·Code → 默认 → 内间距 | "9px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogBodyCode.base.border | 主窗口 → 清理缓存 → 缓存·清理·弹窗·内容区·Code → 默认 → 边框 | "1px solid var(--df-line)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| cacheClearDialogBodyCode.base.borderRadius | 主窗口 → 清理缓存 → 缓存·清理·弹窗·内容区·Code → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| cacheClearDialogFooter.base.gap | 主窗口 → 清理缓存 → 缓存·清理·弹窗·底部操作 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogFooter.base.padding | 主窗口 → 清理缓存 → 缓存·清理·弹窗·底部操作 → 默认 → 内间距 | "12px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cacheClearDialogFooter.base.borderTop | 主窗口 → 清理缓存 → 缓存·清理·弹窗·底部操作 → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |

#### pages/shell/update.json

主窗口 → 更新弹窗

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| updateDialogBackdrop.base.padding | 主窗口 → 更新弹窗 → 更新·弹窗·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogBackdrop.base.background | 主窗口 → 更新弹窗 → 更新·弹窗·遮罩 → 默认 → 背景 | "rgba(5,8,14,.68)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| updateDialogBackdrop.base.phoneWidth.padding | 主窗口 → 更新弹窗 → 更新·弹窗·遮罩 → 默认 → 手机宽度 → 内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialog.base.border | 主窗口 → 更新弹窗 → 更新·弹窗 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| updateDialog.base.borderRadius | 主窗口 → 更新弹窗 → 更新·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| updateDialog.base.shadow | 主窗口 → 更新弹窗 → 更新·弹窗 → 默认 → 阴影 | "0 26px 80px rgba(0,0,0,.46)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| updateDialogHeader.base.gap | 主窗口 → 更新弹窗 → 更新·弹窗·标题区 → 默认 → 内容间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogHeader.base.padding | 主窗口 → 更新弹窗 → 更新·弹窗·标题区 → 默认 → 内间距 | "22px 22px 13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogIcon.base.borderRadius | 主窗口 → 更新弹窗 → 更新·弹窗·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| updateDialogHeaderP.base.margin | 主窗口 → 更新弹窗 → 更新·弹窗·标题区·说明段落 → 默认 → 外间距 | "4px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogBody.base.padding | 主窗口 → 更新弹窗 → 更新·弹窗·内容区 → 默认 → 内间距 | "5px 22px 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVersionFlow.base.gap | 主窗口 → 更新弹窗 → 更新·版本·流程 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVersionFlow.base.padding | 主窗口 → 更新弹窗 → 更新·版本·流程 → 默认 → 内间距 | "11px 13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVersionFlow.base.borderRadius | 主窗口 → 更新弹窗 → 更新·版本·流程 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| updateVersionFlowSpan.base.gap | 主窗口 → 更新弹窗 → 更新·版本·流程·说明 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVersionFlowEm.base.gap | 主窗口 → 更新弹窗 → 更新·版本·流程·状态 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateReleaseNotes.base.padding | 主窗口 → 更新弹窗 → 更新·测试包·说明 → 默认 → 内间距 | "18px 2px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateReleaseNotesB.base.marginBottom | 主窗口 → 更新弹窗 → 更新·测试包·说明·主信息 → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateReleaseNotesUl.base.gap | 主窗口 → 更新弹窗 → 更新·测试包·说明·列表 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateReleaseNotesUl.base.paddingLeft | 主窗口 → 更新弹窗 → 更新·测试包·说明·列表 → 默认 → 左内间距 | "19px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVerification.base.gap | 主窗口 → 更新弹窗 → 更新·校验 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVerification.base.padding | 主窗口 → 更新弹窗 → 更新·校验 → 默认 → 内间距 | "18px 2px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateVerification.base.text | 主窗口 → 更新弹窗 → 更新·校验 → 默认 → 文字 | "#5fcf94" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| updateVerificationDiv.base.gap | 主窗口 → 更新弹窗 → 更新·校验·内容组 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateRestartWarning.base.margin | 主窗口 → 更新弹窗 → 更新·重启·警告 → 默认 → 外间距 | "5px 22px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateRestartWarning.base.gap | 主窗口 → 更新弹窗 → 更新·重启·警告 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateRestartWarning.base.padding | 主窗口 → 更新弹窗 → 更新·重启·警告 → 默认 → 内间距 | "10px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateRestartWarning.base.borderRadius | 主窗口 → 更新弹窗 → 更新·重启·警告 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| updateRestartWarningSvg.base.marginTop | 主窗口 → 更新弹窗 → 更新·重启·警告·图标 → 默认 → 上外间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogFooter.base.gap | 主窗口 → 更新弹窗 → 更新·弹窗·底部操作 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogFooter.base.padding | 主窗口 → 更新弹窗 → 更新·弹窗·底部操作 → 默认 → 内间距 | "10px 22px 20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| updateDialogBackdrop.light.background | 主窗口 → 更新弹窗 → 更新·弹窗·遮罩 → 亮色 → 背景 | "rgba(38,50,69,.4)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/shell/transitions.json

主窗口 → 窗口过渡

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| reveal.base.maskImage | 主窗口 → 窗口过渡 → reveal → 默认 → 遮罩图像 | "radial-gradient(circle at var(--df-theme-reveal-x) var(--df-theme-reveal-y),\n    transparent 0, transparent calc(var(--df-theme-reveal-radius) - 28px),\n    rgb(0 0 0 / .58) var(--df-theme-reveal-radius), #000 calc(var(--df-theme-reveal-radius) + 28px), #000 150vmax)" | CSS 遮罩图像值；允许语义变量，不允许额外声明或脚本。 / color |
| reveal.base.animation | 主窗口 → 窗口过渡 → reveal → 默认 → 动画 | "deskflow-theme-reveal .7s cubic-bezier(.2, .75, .25, 1) both" | 动画声明；减少动态效果设置仍由应用统一处理。 / motion |

### 手机工具

#### pages/phone/workspace.json

手机工具 → 页面布局

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| workspace.base.padding | 手机工具 → 页面布局 → 页面布局 → 默认 → 内间距 | "16px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceWorkspace.base.gap | 手机工具 → 页面布局 → 页面布局·设备·Workspace → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceDetailsColumn.base.gap | 手机工具 → 页面布局 → 页面布局·设备·Details·Column → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceToolsControls.base.gap | 手机工具 → 页面布局 → 页面布局·设备·工具·控件 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceReleasePackageCard.base.padding | 手机工具 → 页面布局 → 页面布局·测试包·安装包·Card → 默认 → 内间距 | "12px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionCompact.base.gap | 手机工具 → 页面布局 → 页面布局·设备·操作·紧凑 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionCompactButton.base.paddingBlock | 手机工具 → 页面布局 → 页面布局·设备·操作·紧凑·按钮 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspace.base.gap | 手机工具 → 页面布局 → 页面布局 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspace.base.mediumPanel.marginTop | 手机工具 → 页面布局 → 页面布局 → 默认 → 中等面板 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionGrid.base.marginTop | 手机工具 → 页面布局 → 页面布局·设备·操作·网格 → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionGrid.base.largeWindow.gap | 手机工具 → 页面布局 → 页面布局·设备·操作·网格 → 默认 → 宽窗口 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionGrid.base.largeWindow.marginTop | 手机工具 → 页面布局 → 页面布局·设备·操作·网格 → 默认 → 宽窗口 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionGrid.base.expandedWindow.gap | 手机工具 → 页面布局 → 页面布局·设备·操作·网格 → 默认 → 展开窗口 → 内容间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionGrid.base.expandedWindow.marginTop | 手机工具 → 页面布局 → 页面布局·设备·操作·网格 → 默认 → 展开窗口 → 上外间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionPanel.base.padding | 手机工具 → 页面布局 → 页面布局·设备·操作·面板 → 默认 → 内间距 | "10px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionPanel.base.largeWindow.padding | 手机工具 → 页面布局 → 页面布局·设备·操作·面板 → 默认 → 宽窗口 → 内间距 | "12px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionPanel.base.expandedWindow.padding | 手机工具 → 页面布局 → 页面布局·设备·操作·面板 → 默认 → 展开窗口 → 内间距 | "14px 17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceActionControls.base.marginTop | 手机工具 → 页面布局 → 页面布局·设备·操作·控件 → 默认 → 上外间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/phone/selector.json

手机工具 → 设备选择

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| workspaceDeviceSelectorBar.base.padding | 手机工具 → 设备选择 → 页面布局·设备·Selector·Bar → 默认 → 内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceSelectorBar.base.gap | 手机工具 → 设备选择 → 页面布局·设备·Selector·Bar → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageHeading.base.gap | 手机工具 → 设备选择 → 页面·标题 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageHeading.base.marginBottom | 手机工具 → 设备选择 → 页面·标题 → 默认 → 下外间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageHeading.base.mediumPanel.marginBottom | 手机工具 → 设备选择 → 页面·标题 → 默认 → 中等面板 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageActions.base.gap | 手机工具 → 设备选择 → 页面·Actions → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageActions.base.phoneWidth.gap | 手机工具 → 设备选择 → 页面·Actions → 默认 → 手机宽度 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| folderButton.base.marginTop | 手机工具 → 设备选择 → 文件夹·按钮 → 默认 → 上外间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBar.base.gap | 手机工具 → 设备选择 → 设备选择·Bar → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBar.base.padding | 手机工具 → 设备选择 → 设备选择·Bar → 默认 → 内间距 | "10px 10px 10px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBar.base.largeWindow.padding | 手机工具 → 设备选择 → 设备选择·Bar → 默认 → 宽窗口 → 内间距 | "10px 12px 10px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBar.base.expandedWindow.padding | 手机工具 → 设备选择 → 设备选择·Bar → 默认 → 展开窗口 → 内间距 | "12px 14px 12px 19px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorCopy.base.gap | 手机工具 → 设备选择 → 设备选择·内容 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorCopySvg.base.text | 手机工具 → 设备选择 → 设备选择·内容·图标 → 默认 → 文字 | "#8f9cff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorCopyDiv.base.gap | 手机工具 → 设备选择 → 设备选择·内容·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBarSelect.base.padding | 手机工具 → 设备选择 → 设备选择·Bar·下拉框 → 默认 → 内间距 | "0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorBarSelect.base.border | 手机工具 → 设备选择 → 设备选择·Bar·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| selectorBarSelect.base.borderRadius | 手机工具 → 设备选择 → 设备选择·Bar·下拉框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| selectorBarSelectFocus.base.borderColor | 手机工具 → 设备选择 → 设备选择·Bar·下拉框·焦点 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| selectorCopySvg.light.text | 手机工具 → 设备选择 → 设备选择·内容·图标 → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectTrigger.base.gap | 手机工具 → 设备选择 → 下拉框·触发按钮 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectTrigger.base.paddingBlock | 手机工具 → 设备选择 → 下拉框·触发按钮 → 默认 → 纵向内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectMenu.base.padding | 手机工具 → 设备选择 → 下拉框·菜单 → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectMenuButton.base.gap | 手机工具 → 设备选择 → 下拉框·菜单·按钮 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectMenuButton.base.padding | 手机工具 → 设备选择 → 下拉框·菜单·按钮 → 默认 → 内间距 | "8px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectMenuButtonSpan.base.gap | 手机工具 → 设备选择 → 下拉框·菜单·按钮·说明 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectMenuButtonSvg.base.text | 手机工具 → 设备选择 → 下拉框·菜单·按钮·图标 → 默认 → 文字 | "#75d7a5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentity.base.gap | 手机工具 → 设备选择 → 设备选择·身份信息 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorIcon.base.borderRadius | 手机工具 → 设备选择 → 设备选择·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| selectorIconDeviceStateDot.base.border | 手机工具 → 设备选择 → 设备选择·Icon·设备·状态·指示点 → 默认 → 边框 | "2px solid var(--df-ui-surface)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| selectorIdentityDiv.base.gap | 手机工具 → 设备选择 → 设备选择·身份信息·内容组 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorIdentityEm.base.padding | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 默认 → 内间距 | "4px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| selectorIdentityEm.base.borderRadius | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| selectorIdentityEm.base.background | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 默认 → 背景 | "#183027" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityEm.base.text | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 默认 → 文字 | "#70d5a3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityDeviceStateDotOfflineEm.base.background | 手机工具 → 设备选择 → 设备选择·身份信息·设备·状态·指示点·离线·状态 → 默认 → 背景 | "#332126" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityDeviceStateDotOfflineEm.base.text | 手机工具 → 设备选择 → 设备选择·身份信息·设备·状态·指示点·离线·状态 → 默认 → 文字 | "#ed9299" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityEm.light.background | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 亮色 → 背景 | "#e2f3ea" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityEm.light.text | 手机工具 → 设备选择 → 设备选择·身份信息·状态 → 亮色 → 文字 | "#248458" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityDeviceStateDotOfflineEm.light.background | 手机工具 → 设备选择 → 设备选择·身份信息·设备·状态·指示点·离线·状态 → 亮色 → 背景 | "#f8e2e4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| selectorIdentityDeviceStateDotOfflineEm.light.text | 手机工具 → 设备选择 → 设备选择·身份信息·设备·状态·指示点·离线·状态 → 亮色 → 文字 | "#b94f59" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/phone/screen.json

手机工具 → 画面与录屏

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| workspaceDeviceToolsAndRecords.base.gap | 手机工具 → 画面与录屏 → 页面布局·设备·工具·And·Records → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceSeparateScreenDeviceToolsAndRecords.base.gap | 手机工具 → 画面与录屏 → 页面布局·分离·画面·设备·工具·And·Records → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| screenPanel.base.borderRadius | 手机工具 → 画面与录屏 → 画面·面板 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| screenNative.base.borderRadius | 手机工具 → 画面与录屏 → 画面·原生窗口 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| screenStatus.base.text | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 文字 | "#99a3ba" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatus.base.textShadow | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 文字阴影 | "0 1px 3px #000" | CSS 文字阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| screenStatusSpan.base.gap | 手机工具 → 画面与录屏 → 画面·状态·说明 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| screenStatusSpanBefore.base.background | 手机工具 → 画面与录屏 → 画面·状态·说明·Before → 默认 → 背景 | "#8b94aa" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatusSpanBefore.base.shadow | 手机工具 → 画面与录屏 → 画面·状态·说明·Before → 默认 → 阴影 | "0 0 0 2px #8b94aa18" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| screenStatusReady.base.text | 手机工具 → 画面与录屏 → 画面·状态·Ready → 默认 → 文字 | "#70d5a3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatusReadySpanBefore.base.shadow | 手机工具 → 画面与录屏 → 画面·状态·Ready·说明·Before → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| screenStatusError.base.text | 手机工具 → 画面与录屏 → 画面·状态·错误 → 默认 → 文字 | "#f09299" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatusErrorSpanBefore.base.shadow | 手机工具 → 画面与录屏 → 画面·状态·错误·说明·Before → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| screenViewport.base.borderRadius | 手机工具 → 画面与录屏 → 画面·Viewport → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| screenCanvas.base.borderRadius | 手机工具 → 画面与录屏 → 画面·画布 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| screenCanvasScreenRevealing.base.webkitMaskImage | 手机工具 → 画面与录屏 → 画面·画布·画面·Revealing → 默认 → 遮罩图像 | "radial-gradient(circle at 50% 50%,#000 0 66%,rgba(0,0,0,.8) 76%,rgba(0,0,0,.38) 88%,transparent 100%)" | CSS 遮罩图像值；允许语义变量，不允许额外声明或脚本。 / color |
| screenCanvasScreenRevealing.base.maskImage | 手机工具 → 画面与录屏 → 画面·画布·画面·Revealing → 默认 → 遮罩图像 | "radial-gradient(circle at 50% 50%,#000 0 66%,rgba(0,0,0,.8) 76%,rgba(0,0,0,.38) 88%,transparent 100%)" | CSS 遮罩图像值；允许语义变量，不允许额外声明或脚本。 / color |
| screenPlaceholder.base.gap | 手机工具 → 画面与录屏 → 画面·Placeholder → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| screenPlaceholder.base.padding | 手机工具 → 画面与录屏 → 画面·Placeholder → 默认 → 内间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| screenPlaceholder.base.text | 手机工具 → 画面与录屏 → 画面·Placeholder → 默认 → 文字 | "#66728d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenPlaceholderSvg.base.text | 手机工具 → 画面与录屏 → 画面·Placeholder·图标 → 默认 → 文字 | "#7e8bd0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenPlaceholderB.base.text | 手机工具 → 画面与录屏 → 画面·Placeholder·主信息 → 默认 → 文字 | "#c5ccde" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatus.base.border | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 边框 | "1px solid rgba(255,255,255,.3)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| screenStatus.base.borderRadius | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 圆角 | "16px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| screenStatus.base.background | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 背景 | "rgba(255,255,255,.05)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| screenStatus.base.shadow | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 阴影 | "0 15px 30px rgba(0,0,0,.15)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| screenStatus.base.padding | 手机工具 → 画面与录屏 → 画面·状态 → 默认 → 内间距 | "0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowScreenStatus.base.textShadow | 手机工具 → 画面与录屏 → 窗口·画面·状态 → 默认 → 文字阴影 | "0 1px 3px rgba(0,0,0,.35)" | CSS 文字阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| windowScreenStatusSpanBefore.base.shadow | 手机工具 → 画面与录屏 → 窗口·画面·状态·说明·Before → 默认 → 阴影 | "0 0 0 3px color-mix(in srgb,var(--df-accent) 20%,transparent),0 0 10px color-mix(in srgb,var(--df-accent) 52%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| windowScreenStatusError.base.text | 手机工具 → 画面与录屏 → 窗口·画面·状态·错误 → 默认 → 文字 | "#f09299" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowScreenStatusErrorSpanBefore.base.shadow | 手机工具 → 画面与录屏 → 窗口·画面·状态·错误·说明·Before → 默认 → 阴影 | "0 0 0 3px rgba(233,116,125,.18),0 0 10px rgba(233,116,125,.42)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

#### pages/phone/activity.json

手机工具 → 操作记录

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| workspaceDeviceOperationHeading.base.padding | 手机工具 → 操作记录 → 页面布局·设备·Operation·标题 → 默认 → 内间距 | "8px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOperationHeading.base.gap | 手机工具 → 操作记录 → 页面布局·设备·Operation·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOperationEmpty.base.padding | 手机工具 → 操作记录 → 页面布局·设备·Operation·空状态 → 默认 → 内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeading.base.gap | 手机工具 → 操作记录 → operation·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeading.base.padding | 手机工具 → 操作记录 → operation·标题 → 默认 → 内间距 | "0 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeading.base.borderBottom | 手机工具 → 操作记录 → operation·标题 → 默认 → 下边框 | "1px solid #293044" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| operationHeading.base.paddingBlock | 手机工具 → 操作记录 → operation·标题 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeading.base.borderBottomColor | 手机工具 → 操作记录 → operation·标题 → 默认 → 下边框颜色 | "color-mix(in srgb,var(--df-accent) 18%,#293044)" | CSS 下边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| operationHeading.base.shadow | 手机工具 → 操作记录 → operation·标题 → 默认 → 阴影 | "inset 2px 0 0 color-mix(in srgb,var(--df-accent) 76%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| operationHeading.base.paddingInline | 手机工具 → 操作记录 → operation·标题 → 默认 → 横向内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeadingSpan.base.gap | 手机工具 → 操作记录 → operation·标题·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeadingSvg.base.text | 手机工具 → 操作记录 → operation·标题·图标 → 默认 → 文字 | "#8f9cff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationList.base.padding | 手机工具 → 操作记录 → operation·列表 → 默认 → 内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationList.base.scrollbarColor | 手机工具 → 操作记录 → operation·列表 → 默认 → 滚动条配色 | "#3d4660 transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| operationList.base.gap | 手机工具 → 操作记录 → operation·列表 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationListBrowserScrollbarThumb.base.borderRadius | 手机工具 → 操作记录 → operation·列表·Browser·滚动条·滑块 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| operationListBrowserScrollbarThumb.base.background | 手机工具 → 操作记录 → operation·列表·Browser·滚动条·滑块 → 默认 → 背景 | "#3d4660" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItem.base.gap | 手机工具 → 操作记录 → operation·条目 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItem.base.padding | 手机工具 → 操作记录 → operation·条目 → 默认 → 内间距 | "4px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItem.base.borderRadius | 手机工具 → 操作记录 → operation·条目 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| operationItem.base.text | 手机工具 → 操作记录 → operation·条目 → 默认 → 文字 | "#aeb7cc" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemHover.base.background | 手机工具 → 操作记录 → operation·条目·悬停 → 默认 → 背景 | "rgba(51,59,82,.42)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemI.base.background | 手机工具 → 操作记录 → operation·条目·I → 默认 → 背景 | "#7e8ba8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemInfoI.base.background | 手机工具 → 操作记录 → operation·条目·信息·I → 默认 → 背景 | "#7d8cff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemInfoI.base.shadow | 手机工具 → 操作记录 → operation·条目·信息·I → 默认 → 阴影 | "0 0 0 3px var(--df-accent-soft)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| operationItemDivSpan.base.gap | 手机工具 → 操作记录 → operation·条目·内容组·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItemEm.base.text | 手机工具 → 操作记录 → operation·条目·状态 → 默认 → 文字 | "#aeb7cc" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemSmall.base.marginTop | 手机工具 → 操作记录 → operation·条目·辅助信息 → 默认 → 上外间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItemSmall.base.text | 手机工具 → 操作记录 → operation·条目·辅助信息 → 默认 → 文字 | "#6f7b97" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemTime.base.paddingTop | 手机工具 → 操作记录 → operation·条目·时间 → 默认 → 上内间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItemTime.base.text | 手机工具 → 操作记录 → operation·条目·时间 → 默认 → 文字 | "#68748d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationEmpty.base.text | 手机工具 → 操作记录 → operation·空状态 → 默认 → 文字 | "#66728c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationLink.base.marginTop | 手机工具 → 操作记录 → operation·链接 → 默认 → 上外间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeadingSvg.light.text | 手机工具 → 操作记录 → operation·标题·图标 → 亮色 → 文字 | "#5c7bc0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationList.light.scrollbarColor | 手机工具 → 操作记录 → operation·列表 → 亮色 → 滚动条配色 | "#c0cad9 transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| operationListBrowserScrollbarThumb.light.background | 手机工具 → 操作记录 → operation·列表·Browser·滚动条·滑块 → 亮色 → 背景 | "#c0cad9" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemHover.light.background | 手机工具 → 操作记录 → operation·条目·悬停 → 亮色 → 背景 | "rgba(225,232,243,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemEm.light.text | 手机工具 → 操作记录 → operation·条目·状态 → 亮色 → 文字 | "#63738a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemSmall.light.text | 手机工具 → 操作记录 → operation·条目·辅助信息 → 亮色 → 文字 | "#8794a8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationEmpty.light.text | 手机工具 → 操作记录 → operation·空状态 → 亮色 → 文字 | "#8996a9" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActions.base.gap | 手机工具 → 操作记录 → operation·标题·Actions → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeadingActionsButton.base.text | 手机工具 → 操作记录 → operation·标题·Actions·按钮 → 默认 → 文字 | "#8d98b1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActionsButtonHoverDisabled.base.background | 手机工具 → 操作记录 → operation·标题·Actions·按钮·悬停·禁用 → 默认 → 背景 | "rgba(210,88,98,.16)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActionsButtonHoverDisabled.base.text | 手机工具 → 操作记录 → operation·标题·Actions·按钮·悬停·禁用 → 默认 → 文字 | "#f08b94" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemDeviceOperationLatest.base.gap | 手机工具 → 操作记录 → operation·条目·设备·Operation·Latest → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItemDeviceOperationLatest.base.padding | 手机工具 → 操作记录 → operation·条目·设备·Operation·Latest → 默认 → 内间距 | "9px 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationItemDeviceOperationLatest.base.border | 手机工具 → 操作记录 → operation·条目·设备·Operation·Latest → 默认 → 边框 | "1px solid color-mix(in srgb,var(--df-accent) 28%,var(--df-line))" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| operationItemDeviceOperationLatest.base.borderRadius | 手机工具 → 操作记录 → operation·条目·设备·Operation·Latest → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| operationItemDeviceOperationLatest.base.shadow | 手机工具 → 操作记录 → operation·条目·设备·Operation·Latest → 默认 → 阴影 | "0 7px 18px rgba(0,0,0,.08)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| operationLatestStatus.base.shadow | 手机工具 → 操作记录 → operation·Latest·状态 → 默认 → 阴影 | "inset 0 0 0 1px color-mix(in srgb,var(--operation-status) 24%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| operationLatestStatusAfter.base.shadow | 手机工具 → 操作记录 → operation·Latest·状态·After → 默认 → 阴影 | "0 0 8px color-mix(in srgb,var(--operation-status) 72%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| operationLatestCopy.base.gap | 手机工具 → 操作记录 → operation·Latest·内容 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationLatestHead.base.gap | 手机工具 → 操作记录 → operation·Latest·Head → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationLatestHeadSpan.base.gap | 手机工具 → 操作记录 → operation·Latest·Head·说明 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationLatestHeadEm.base.padding | 手机工具 → 操作记录 → operation·Latest·Head·状态 → 默认 → 内间距 | "1px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationLatestHeadEm.base.borderRadius | 手机工具 → 操作记录 → operation·Latest·Head·状态 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| operationLatestHeadEmOperationState.base.text | 手机工具 → 操作记录 → operation·Latest·Head·状态·Operation·状态 → 默认 → 文字 | "color-mix(in srgb,var(--operation-status) 82%,white)" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationLatestHeadTime.base.text | 手机工具 → 操作记录 → operation·Latest·Head·时间 → 默认 → 文字 | "#7d889f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationItemDeviceOperationHistory.base.padding | 手机工具 → 操作记录 → operation·条目·设备·Operation·历史 → 默认 → 内间距 | "3px 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHistoryCopy.base.gap | 手机工具 → 操作记录 → operation·历史·内容 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHistoryTail.base.gap | 手机工具 → 操作记录 → operation·历史·Tail → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHistoryTailTime.base.text | 手机工具 → 操作记录 → operation·历史·Tail·时间 → 默认 → 文字 | "#68748d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActionsButtonHoverDisabled.light.background | 手机工具 → 操作记录 → operation·标题·Actions·按钮·悬停·禁用 → 亮色 → 背景 | "rgba(196,75,86,.12)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActionsButtonHoverDisabled.light.text | 手机工具 → 操作记录 → operation·标题·Actions·按钮·悬停·禁用 → 亮色 → 文字 | "#bd5560" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationLatestHeadTime.light.text | 手机工具 → 操作记录 → operation·Latest·Head·时间 → 亮色 → 文字 | "#8794a8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| operationHeadingActionsSmall.base.paddingLeft | 手机工具 → 操作记录 → operation·标题·Actions·辅助信息 → 默认 → 左内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| operationHeadingActionsSmall.base.borderLeft | 手机工具 → 操作记录 → operation·标题·Actions·辅助信息 → 默认 → 左边框 | "1px solid var(--df-line)" | CSS 左边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logAction.base.gap | 手机工具 → 操作记录 → 日志入口 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/phone/overview.json

手机工具 → 设备信息

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| alert.base.marginTop | 手机工具 → 设备信息 → alert → 默认 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| alert.base.border | 手机工具 → 设备信息 → alert → 默认 → 边框 | "1px solid #49383e" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| alert.base.borderRadius | 手机工具 → 设备信息 → alert → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| alert.base.background | 手机工具 → 设备信息 → alert → 默认 → 背景 | "#251c23" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| alert.base.text | 手机工具 → 设备信息 → alert → 默认 → 文字 | "#f1a7ad" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| alert.base.gap | 手机工具 → 设备信息 → alert → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| alert.base.padding | 手机工具 → 设备信息 → alert → 默认 → 内间距 | "12px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| empty.base.gap | 手机工具 → 设备信息 → 空状态 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| emptyB.base.text | 手机工具 → 设备信息 → 空状态·主信息 → 默认 → 文字 | "#c7cde0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| overview.base.padding | 手机工具 → 设备信息 → 设备信息 → 默认 → 内间距 | "18px 2px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| overview.base.borderBottom | 手机工具 → 设备信息 → 设备信息 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| identity.base.gap | 手机工具 → 设备信息 → 身份信息 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| identity.base.marginBottom | 手机工具 → 设备信息 → 身份信息 → 默认 → 下外间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| identityDiv.base.gap | 手机工具 → 设备信息 → 身份信息·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| identityEm.base.padding | 手机工具 → 设备信息 → 身份信息·状态 → 默认 → 内间距 | "4px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| identityEm.base.borderRadius | 手机工具 → 设备信息 → 身份信息·状态 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| identityEm.base.background | 手机工具 → 设备信息 → 身份信息·状态 → 默认 → 背景 | "#183027" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| identityEm.base.text | 手机工具 → 设备信息 → 身份信息·状态 → 默认 → 文字 | "#70d5a3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| stateDot.base.shadow | 手机工具 → 设备信息 → 状态·指示点 → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| stateDotOnline.base.shadow | 手机工具 → 设备信息 → 状态·指示点·在线 → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| identityDeviceStateDotOfflineEm.base.background | 手机工具 → 设备信息 → 身份信息·设备·状态·指示点·离线·状态 → 默认 → 背景 | "#332126" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| identityDeviceStateDotOfflineEm.base.text | 手机工具 → 设备信息 → 身份信息·设备·状态·指示点·离线·状态 → 默认 → 文字 | "#ed9299" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGrid.base.gap | 手机工具 → 设备信息 → 信息·网格 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| infoGrid.base.background | 手机工具 → 设备信息 → 信息·网格 → 默认 → 背景 | "#2c3347" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGrid.base.border | 手机工具 → 设备信息 → 信息·网格 → 默认 → 边框 | "1px solid #2c3347" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| infoGrid.base.borderRadius | 手机工具 → 设备信息 → 信息·网格 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| infoGridDiv.base.columnGap | 手机工具 → 设备信息 → 信息·网格·内容组 → 默认 → 列间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| infoGridDiv.base.padding | 手机工具 → 设备信息 → 信息·网格·内容组 → 默认 → 内间距 | "10px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| infoGridSvg.base.text | 手机工具 → 设备信息 → 信息·网格·图标 → 默认 → 文字 | "#96a4d7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridSvg.base.padding | 手机工具 → 设备信息 → 信息·网格·图标 → 默认 → 内间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| infoGridSvg.base.borderRadius | 手机工具 → 设备信息 → 信息·网格·图标 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| infoGridSvg.base.background | 手机工具 → 设备信息 → 信息·网格·图标 → 默认 → 背景 | "#262d43" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overview.light.borderBottomColor | 手机工具 → 设备信息 → 设备信息 → 亮色 → 下边框颜色 | "#dce3ec" | CSS 下边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| identityEm.light.background | 手机工具 → 设备信息 → 身份信息·状态 → 亮色 → 背景 | "#e5f4ed" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| identityEm.light.text | 手机工具 → 设备信息 → 身份信息·状态 → 亮色 → 文字 | "#2e8062" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| identityDeviceStateDotOfflineEm.light.background | 手机工具 → 设备信息 → 身份信息·设备·状态·指示点·离线·状态 → 亮色 → 背景 | "#fbeaec" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| identityDeviceStateDotOfflineEm.light.text | 手机工具 → 设备信息 → 身份信息·设备·状态·指示点·离线·状态 → 亮色 → 文字 | "#b24f5c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGrid.light.background | 手机工具 → 设备信息 → 信息·网格 → 亮色 → 背景 | "#dce3ec" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGrid.light.borderColor | 手机工具 → 设备信息 → 信息·网格 → 亮色 → 边框颜色 | "#dce3ec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| infoGridSvg.light.text | 手机工具 → 设备信息 → 信息·网格·图标 → 亮色 → 文字 | "#5575b8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridSvg.light.background | 手机工具 → 设备信息 → 信息·网格·图标 → 亮色 → 背景 | "#e7edf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| alert.light.borderColor | 手机工具 → 设备信息 → alert → 亮色 → 边框颜色 | "#edc5ca" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| alert.light.background | 手机工具 → 设备信息 → alert → 亮色 → 背景 | "#fff2f3" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| alert.light.text | 手机工具 → 设备信息 → alert → 亮色 → 文字 | "#a24d58" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellDeviceInfoGrid.native.background | 手机工具 → 设备信息 → 应用·窗口·设备·信息·网格 → Windows窗口 → 背景 | "rgba(70,82,112,.38)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellDeviceInfoGrid.native.borderColor | 手机工具 → 设备信息 → 应用·窗口·设备·信息·网格 → Windows窗口 → 边框颜色 | "rgba(86,99,133,.45)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| appShellDeviceEmpty.native.background | 手机工具 → 设备信息 → 应用·窗口·设备·空状态 → Windows窗口 → 背景 | "rgba(37,28,35,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellDeviceAlert.native.background | 手机工具 → 设备信息 → 应用·窗口·设备·Alert → Windows窗口 → 背景 | "rgba(48,31,38,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightDeviceEmpty.lightNative.background | 手机工具 → 设备信息 → 应用·窗口·主题·亮色·设备·空状态 → 亮色·原生窗口 → 背景 | "rgba(251,252,253,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightDeviceAlert.lightNative.background | 手机工具 → 设备信息 → 应用·窗口·主题·亮色·设备·Alert → 亮色·原生窗口 → 背景 | "rgba(255,242,244,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| workspaceDeviceOverview.base.marginTop | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOverview.base.padding | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 内间距 | "2px 0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOverview.base.largeWindow.marginTop | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 宽窗口 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOverview.base.largeWindow.paddingBottom | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 宽窗口 → 下内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOverview.base.expandedWindow.marginTop | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 展开窗口 → 上外间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceOverview.base.expandedWindow.paddingBottom | 手机工具 → 设备信息 → 页面布局·设备·Overview → 默认 → 展开窗口 → 下内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceIdentity.base.marginBottom | 手机工具 → 设备信息 → 页面布局·设备·身份信息 → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceIdentity.base.margin | 手机工具 → 设备信息 → 页面布局·设备·身份信息 → 默认 → 外间距 | "0 3px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceIdentity.base.largeWindow.marginBottom | 手机工具 → 设备信息 → 页面布局·设备·身份信息 → 默认 → 宽窗口 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceIdentity.base.expandedWindow.marginBottom | 手机工具 → 设备信息 → 页面布局·设备·身份信息 → 默认 → 展开窗口 → 下外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceInfoGridDiv.base.paddingBlock | 手机工具 → 设备信息 → 页面布局·设备·信息·网格·内容组 → 默认 → 纵向内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceInfoGridDiv.base.largeWindow.padding | 手机工具 → 设备信息 → 页面布局·设备·信息·网格·内容组 → 默认 → 宽窗口 → 内间距 | "8px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| workspaceDeviceInfoGridDiv.base.expandedWindow.padding | 手机工具 → 设备信息 → 页面布局·设备·信息·网格·内容组 → 默认 → 展开窗口 → 内间距 | "10px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| devicesInfoGridDiv.base.columnGap | 手机工具 → 设备信息 → devices·信息·网格·内容组 → 默认 → 列间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| devicesInfoGridDiv.base.padding | 手机工具 → 设备信息 → devices·信息·网格·内容组 → 默认 → 内间距 | "6px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| infoGridDiv.base.border | 手机工具 → 设备信息 → 信息·网格·内容组 → 默认 → 边框 | "1px solid #2d3449" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| infoGridDiv.base.borderRadius | 手机工具 → 设备信息 → 信息·网格·内容组 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| infoGridDiv.base.background | 手机工具 → 设备信息 → 信息·网格·内容组 → 默认 → 背景 | "rgba(23,28,42,.76)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridSpan.base.text | 手机工具 → 设备信息 → 信息·网格·说明 → 默认 → 文字 | "#7f8aa3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridB.base.text | 手机工具 → 设备信息 → 信息·网格·主信息 → 默认 → 文字 | "#e2e7f5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridDiv.light.background | 手机工具 → 设备信息 → 信息·网格·内容组 → 亮色 → 背景 | "rgba(255,255,255,.68)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellDeviceInfoGridDiv.native.background | 手机工具 → 设备信息 → 应用·窗口·设备·信息·网格·内容组 → Windows窗口 → 背景 | "rgba(23,28,42,.58)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellThemeLightDeviceInfoGridDiv.lightNative.background | 手机工具 → 设备信息 → 应用·窗口·主题·亮色·设备·信息·网格·内容组 → 亮色·原生窗口 → 背景 | "rgba(255,255,255,.58)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| infoGridDivHover.base.shadow | 手机工具 → 设备信息 → 信息·网格·内容组·悬停 → 默认 → 阴影 | "0 8px 20px color-mix(in srgb,var(--df-accent) 5%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| appShellDeviceInfoGridDiv.native.shadow | 手机工具 → 设备信息 → 应用·窗口·设备·信息·网格·内容组 → Windows窗口 → 阴影 | "0 1px 0 rgba(255,255,255,.025) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| appShellThemeLightDeviceInfoGridDiv.lightNative.shadow | 手机工具 → 设备信息 → 应用·窗口·主题·亮色·设备·信息·网格·内容组 → 亮色·原生窗口 → 阴影 | "0 1px 0 rgba(255,255,255,.66) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

#### pages/phone/actions.json

手机工具 → 操作按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| actionGrid.base.gap | 手机工具 → 操作按钮 → 操作·网格 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionGrid.base.marginTop | 手机工具 → 操作按钮 → 操作·网格 → 默认 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionPanel.base.padding | 手机工具 → 操作按钮 → 操作·面板 → 默认 → 内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionHeading.base.gap | 手机工具 → 操作按钮 → 操作·标题 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionHeadingSpan.base.borderRadius | 手机工具 → 操作按钮 → 操作·标题·说明 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| actionHeadingSpan.base.background | 手机工具 → 操作按钮 → 操作·标题·说明 → 默认 → 背景 | "#282f48" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| actionHeadingSpan.base.text | 手机工具 → 操作按钮 → 操作·标题·说明 → 默认 → 文字 | "#9aa6ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| actionHeadingDiv.base.gap | 手机工具 → 操作按钮 → 操作·标题·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionHeadingIRunning.base.text | 手机工具 → 操作按钮 → 操作·标题·IRunning → 默认 → 文字 | "#71d8a6" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| actionControls.base.gap | 手机工具 → 操作按钮 → 操作·控件 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionControls.base.marginTop | 手机工具 → 操作按钮 → 操作·控件 → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| taskPath.base.padding | 手机工具 → 操作按钮 → task·路径 → 默认 → 内间距 | "8px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| taskPath.base.border | 手机工具 → 操作按钮 → task·路径 → 默认 → 边框 | "1px solid #292f42" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| taskPath.base.borderRadius | 手机工具 → 操作按钮 → task·路径 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| taskPath.base.text | 手机工具 → 操作按钮 → task·路径 → 默认 → 文字 | "#6f7b97" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| actionHeadingSpan.light.background | 手机工具 → 操作按钮 → 操作·标题·说明 → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| actionHeadingSpan.light.text | 手机工具 → 操作按钮 → 操作·标题·说明 → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| actionHeadingIRunning.light.text | 手机工具 → 操作按钮 → 操作·标题·IRunning → 亮色 → 文字 | "#2e8f6d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| taskPath.light.text | 手机工具 → 操作按钮 → task·路径 → 亮色 → 文字 | "#68778d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toolsPage.base.padding | 手机工具 → 操作按钮 → 工具·Page → 默认 → 内间距 | "10px 28px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolsPage.base.gap | 手机工具 → 操作按钮 → 工具·Page → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolsPage.base.mediumPanel.padding | 手机工具 → 操作按钮 → 工具·Page → 默认 → 中等面板 → 内间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionCompact.base.gap | 手机工具 → 操作按钮 → 操作·紧凑 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionLabel.base.gap | 手机工具 → 操作按钮 → 操作·标签 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionLabelSpan.base.borderRadius | 手机工具 → 操作按钮 → 操作·标签·说明 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| actionLabelSpan.base.background | 手机工具 → 操作按钮 → 操作·标签·说明 → 默认 → 背景 | "#282f48" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| actionLabelSpan.base.text | 手机工具 → 操作按钮 → 操作·标签·说明 → 默认 → 文字 | "#9aa6ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| actionCopy.base.gap | 手机工具 → 操作按钮 → 操作·内容 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionLabelSpan.light.background | 手机工具 → 操作按钮 → 操作·标签·说明 → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| actionLabelSpan.light.text | 手机工具 → 操作按钮 → 操作·标签·说明 → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/phone/logs-log-app-select.json

手机工具 → 日志 → 日志·应用·下拉框

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| logAppSelect.base.gap | 手机工具 → 日志 → 日志·应用·下拉框 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppSelect.base.paddingLeft | 手机工具 → 日志 → 日志·应用·下拉框 → 默认 → 左内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppSelect.base.border | 手机工具 → 日志 → 日志·应用·下拉框 → 默认 → 边框 | "1px solid #292f42" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logAppSelect.base.borderRadius | 手机工具 → 日志 → 日志·应用·下拉框 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logAppTrigger.base.gap | 手机工具 → 日志 → 日志·应用·触发按钮 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppTrigger.base.padding | 手机工具 → 日志 → 日志·应用·触发按钮 → 默认 → 内间距 | "0 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppTrigger.base.borderLeft | 手机工具 → 日志 → 日志·应用·触发按钮 → 默认 → 左边框 | "1px solid var(--df-ui-border)" | CSS 左边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logAppSelectOpen.base.borderColor | 手机工具 → 日志 → 日志·应用·下拉框·展开 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| logAppMenu.base.padding | 手机工具 → 日志 → 日志·应用·菜单 → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppMenu.base.border | 手机工具 → 日志 → 日志·应用·菜单 → 默认 → 边框 | "1px solid #3a435e" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logAppMenu.base.borderRadius | 手机工具 → 日志 → 日志·应用·菜单 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logAppMenu.base.background | 手机工具 → 日志 → 日志·应用·菜单 → 默认 → 背景 | "#1b2131" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logAppMenu.base.shadow | 手机工具 → 日志 → 日志·应用·菜单 → 默认 → 阴影 | "0 12px 30px rgba(0,0,0,.34)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logAppMenuButton.base.gap | 手机工具 → 日志 → 日志·应用·菜单·按钮 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppMenuButton.base.padding | 手机工具 → 日志 → 日志·应用·菜单·按钮 → 默认 → 内间距 | "7px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppMenuButtonSpan.base.gap | 手机工具 → 日志 → 日志·应用·菜单·按钮·说明 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAppMenuSvg.base.text | 手机工具 → 日志 → 日志·应用·菜单·图标 → 默认 → 文字 | "#75d7a5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordPanel.base.border | 手机工具 → 日志 → 日志·记录·面板 → 默认 → 边框 | "1px solid #2d3449" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logRecordPanel.base.borderRadius | 手机工具 → 日志 → 日志·记录·面板 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logRecordHeading.base.gap | 手机工具 → 日志 → 日志·记录·标题 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordHeading.base.padding | 手机工具 → 日志 → 日志·记录·标题 → 默认 → 内间距 | "0 6px 0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordHeading.base.borderBottom | 手机工具 → 日志 → 日志·记录·标题 → 默认 → 下边框 | "1px solid #293044" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logRecordHeading.base.paddingBlock | 手机工具 → 日志 → 日志·记录·标题 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordHeadingSpan.base.gap | 手机工具 → 日志 → 日志·记录·标题·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordHeadingSpanSvg.base.text | 手机工具 → 日志 → 日志·记录·标题·说明·图标 → 默认 → 文字 | "#8f9cff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logSelectAllSpan.base.border | 手机工具 → 日志 → 日志·下拉框·All·说明 → 默认 → 边框 | "1px solid #515c76" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logSelectAllSpan.base.borderRadius | 手机工具 → 日志 → 日志·下拉框·All·说明 → 默认 → 圆角 | "3px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logSelectAllInputCheckedSpan.base.borderColor | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 默认 → 边框颜色 | "#7d8cff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| logSelectAllInputCheckedSpan.base.background | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 默认 → 背景 | "#7d8cff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logSelectAllInputCheckedSpan.base.shadow | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 默认 → 阴影 | "inset 0 0 0 2px var(--df-ui-inset)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logRecordList.base.padding | 手机工具 → 日志 → 日志·记录·列表 → 默认 → 内间距 | "3px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordList.base.scrollbarColor | 手机工具 → 日志 → 日志·记录·列表 → 默认 → 滚动条配色 | "#3d4660 transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordListBrowserScrollbarThumb.base.borderRadius | 手机工具 → 日志 → 日志·记录·列表·Browser·滚动条·滑块 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logRecordListBrowserScrollbarThumb.base.background | 手机工具 → 日志 → 日志·记录·列表·Browser·滚动条·滑块 → 默认 → 背景 | "#3d4660" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordItem.base.gap | 手机工具 → 日志 → 日志·记录·条目 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordItem.base.padding | 手机工具 → 日志 → 日志·记录·条目 → 默认 → 内间距 | "4px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordItem.base.borderRadius | 手机工具 → 日志 → 日志·记录·条目 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logRecordItemHover.base.background | 手机工具 → 日志 → 日志·记录·条目·悬停 → 默认 → 背景 | "rgba(51,59,82,.42)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopySpan.base.gap | 手机工具 → 日志 → 日志·记录·内容·说明 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordCopyEm.base.padding | 手机工具 → 日志 → 日志·记录·内容·状态 → 默认 → 内间距 | "1px 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordCopyEm.base.borderRadius | 手机工具 → 日志 → 日志·记录·内容·状态 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logRecordCopyEm.base.background | 手机工具 → 日志 → 日志·记录·内容·状态 → 默认 → 背景 | "#20362d" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEm.base.text | 手机工具 → 日志 → 日志·记录·内容·状态 → 默认 → 文字 | "#68d19d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopySvg.base.text | 手机工具 → 日志 → 日志·记录·内容·图标 → 默认 → 文字 | "#8795d4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopySmall.base.marginTop | 手机工具 → 日志 → 日志·记录·内容·辅助信息 → 默认 → 上外间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordCopySmall.base.text | 手机工具 → 日志 → 日志·记录·内容·辅助信息 → 默认 → 文字 | "#6f7b97" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logTitleButton.base.gap | 手机工具 → 日志 → 日志·标题·按钮 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordCopyEmAnalysisStatusQueued.base.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Queued → 默认 → 背景 | "#252f52" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusQueued.base.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Queued → 默认 → 文字 | "#9facff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusCreatingBug.base.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Creating·Bug → 默认 → 背景 | "#44351e" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusCreatingBug.base.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Creating·Bug → 默认 → 文字 | "#f1c56b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusAnalyzed.base.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·已分析 → 默认 → 背景 | "#20362d" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusAnalyzed.base.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·已分析 → 默认 → 文字 | "#68d19d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusFailed.base.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·失败 → 默认 → 背景 | "#44272d" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusFailed.base.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·失败 → 默认 → 文字 | "#f39aa1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logAnalysisResult.base.paddingRight | 手机工具 → 日志 → 日志·分析·结果 → 默认 → 右内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAnalysisResultButton.base.gap | 手机工具 → 日志 → 日志·分析·结果·按钮 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logAnalysisResultButton.base.text | 手机工具 → 日志 → 日志·分析·结果·按钮 → 默认 → 文字 | "#95a5ec" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logAnalysisResultButtonHover.base.text | 手机工具 → 日志 → 日志·分析·结果·按钮·悬停 → 默认 → 文字 | "#c5ceff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logAnalysisResultFailed.base.text | 手机工具 → 日志 → 日志·分析·结果·失败 → 默认 → 文字 | "#e78b94" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logAnalyze.base.gap | 手机工具 → 日志 → 日志·Analyze → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logDialogBackdrop.base.padding | 手机工具 → 日志 → 日志·弹窗·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logDialogBackdrop.base.background | 手机工具 → 日志 → 日志·弹窗·遮罩 → 默认 → 背景 | "rgba(7,9,15,.66)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordDialog.base.shadow | 手机工具 → 日志 → 日志·记录·弹窗 → 默认 → 阴影 | "0 24px 70px rgba(0,0,0,.48)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logRecordDialogDeviceLogRecordHeading.base.gap | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·标题 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordHeading.base.padding | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·标题 → 默认 → 内间距 | "6px 12px 6px 15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordHeading.base.mediumPanel.paddingInline | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·标题 → 默认 → 中等面板 → 横向内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordHeadingSpan.base.gap | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·标题·说明 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordHeadingSmall.base.marginLeft | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·标题·辅助信息 → 默认 → 左外间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordList.base.padding | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·列表 → 默认 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logRecordDialogDeviceLogRecordItem.base.padding | 手机工具 → 日志 → 日志·记录·弹窗·设备·日志·记录·条目 → 默认 → 内间距 | "6px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonBackdrop.base.padding | 手机工具 → 日志 → 日志·Reason·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonBackdrop.base.background | 手机工具 → 日志 → 日志·Reason·遮罩 → 默认 → 背景 | "rgba(7,9,15,.58)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialog.base.border | 手机工具 → 日志 → 日志·Reason·弹窗 → 默认 → 边框 | "1px solid #39425c" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logReasonDialog.base.borderRadius | 手机工具 → 日志 → 日志·Reason·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| logReasonDialog.base.shadow | 手机工具 → 日志 → 日志·Reason·弹窗 → 默认 → 阴影 | "0 28px 80px rgba(0,0,0,.56)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logReasonDialogHeader.base.gap | 手机工具 → 日志 → 日志·Reason·弹窗·标题区 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogHeader.base.padding | 手机工具 → 日志 → 日志·Reason·弹窗·标题区 → 默认 → 内间距 | "20px 22px 17px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogHeader.base.borderBottom | 手机工具 → 日志 → 日志·Reason·弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logReasonDialogHeaderSpan.base.gap | 手机工具 → 日志 → 日志·Reason·弹窗·标题区·说明 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogHeaderSpan.base.text | 手机工具 → 日志 → 日志·Reason·弹窗·标题区·说明 → 默认 → 文字 | "#f2b16c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialogHeaderH.base.margin | 手机工具 → 日志 → 日志·Reason·弹窗·标题区·标题 → 默认 → 外间距 | "7px 0 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogHeaderH.base.text | 手机工具 → 日志 → 日志·Reason·弹窗·标题区·标题 → 默认 → 文字 | "#eef1fb" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonContent.base.padding | 手机工具 → 日志 → 日志·Reason·内容 → 默认 → 内间距 | "22px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonContentSpan.base.marginBottom | 手机工具 → 日志 → 日志·Reason·内容·说明 → 默认 → 下外间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonContentSpan.base.text | 手机工具 → 日志 → 日志·Reason·内容·说明 → 默认 → 文字 | "#7f8ba5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonContentP.base.paddingLeft | 手机工具 → 日志 → 日志·Reason·内容·说明段落 → 默认 → 左内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonContentP.base.borderLeft | 手机工具 → 日志 → 日志·Reason·内容·说明段落 → 默认 → 左边框 | "3px solid #d69355" | CSS 左边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logReasonSteps.base.marginTop | 手机工具 → 日志 → 日志·Reason·步骤 → 默认 → 上外间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonSteps.base.paddingTop | 手机工具 → 日志 → 日志·Reason·步骤 → 默认 → 上内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonSteps.base.borderTop | 手机工具 → 日志 → 日志·Reason·步骤 → 默认 → 上边框 | "1px solid var(--df-ui-border-subtle)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logAnalysisResultButton.light.text | 手机工具 → 日志 → 日志·分析·结果·按钮 → 亮色 → 文字 | "#5575b8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusQueued.light.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Queued → 亮色 → 背景 | "#e5eaf8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusQueued.light.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Queued → 亮色 → 文字 | "#536db4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusCreatingBug.light.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Creating·Bug → 亮色 → 背景 | "#fff0d2" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusCreatingBug.light.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·Creating·Bug → 亮色 → 文字 | "#9b681c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusFailed.light.background | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·失败 → 亮色 → 背景 | "#f8e2e4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEmAnalysisStatusFailed.light.text | 手机工具 → 日志 → 日志·记录·内容·状态·分析·状态·失败 → 亮色 → 文字 | "#b94f59" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logAnalysisResultFailed.light.text | 手机工具 → 日志 → 日志·分析·结果·失败 → 亮色 → 文字 | "#b94f59" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordHeadingSpanSvg.light.text | 手机工具 → 日志 → 日志·记录·标题·说明·图标 → 亮色 → 文字 | "#5c7bc0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logSelectAllSpan.light.borderColor | 手机工具 → 日志 → 日志·下拉框·All·说明 → 亮色 → 边框颜色 | "#aeb9c9" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| logSelectAllSpan.light.background | 手机工具 → 日志 → 日志·下拉框·All·说明 → 亮色 → 背景 | "#fff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logSelectAllInputCheckedSpan.light.borderColor | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 亮色 → 边框颜色 | "#6687cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| logSelectAllInputCheckedSpan.light.background | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 亮色 → 背景 | "#6687cf" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logSelectAllInputCheckedSpan.light.shadow | 手机工具 → 日志 → 日志·下拉框·All·输入框·Checked·说明 → 亮色 → 阴影 | "inset 0 0 0 2px #fff" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logRecordList.light.scrollbarColor | 手机工具 → 日志 → 日志·记录·列表 → 亮色 → 滚动条配色 | "#c0cad9 transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordListBrowserScrollbarThumb.light.background | 手机工具 → 日志 → 日志·记录·列表·Browser·滚动条·滑块 → 亮色 → 背景 | "#c0cad9" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordItemHover.light.background | 手机工具 → 日志 → 日志·记录·条目·悬停 → 亮色 → 背景 | "rgba(225,232,243,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopySmall.light.text | 手机工具 → 日志 → 日志·记录·内容·辅助信息 → 亮色 → 文字 | "#8794a8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEm.light.background | 手机工具 → 日志 → 日志·记录·内容·状态 → 亮色 → 背景 | "#e2f3ea" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopyEm.light.text | 手机工具 → 日志 → 日志·记录·内容·状态 → 亮色 → 文字 | "#248458" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordCopySvg.light.text | 手机工具 → 日志 → 日志·记录·内容·图标 → 亮色 → 文字 | "#6687cf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logDialogBackdrop.light.background | 手机工具 → 日志 → 日志·弹窗·遮罩 → 亮色 → 背景 | "rgba(41,52,70,.38)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordDialog.light.shadow | 手机工具 → 日志 → 日志·记录·弹窗 → 亮色 → 阴影 | "0 24px 70px rgba(44,60,88,.24)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logReasonBackdrop.light.background | 手机工具 → 日志 → 日志·Reason·遮罩 → 亮色 → 背景 | "rgba(41,52,70,.34)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialog.light.borderColor | 手机工具 → 日志 → 日志·Reason·弹窗 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| logReasonDialog.light.shadow | 手机工具 → 日志 → 日志·Reason·弹窗 → 亮色 → 阴影 | "0 28px 80px rgba(44,60,88,.26)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| logReasonContentP.light.borderColor | 手机工具 → 日志 → 日志·Reason·内容·说明段落 → 亮色 → 边框颜色 | "#d08b4e" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |

#### pages/phone/logs-log-reason-steps-ol.json

手机工具 → 日志 → 日志·Reason·步骤·有序列表

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| logReasonStepsOl.base.paddingLeft | 手机工具 → 日志 → 日志·Reason·步骤·有序列表 → 默认 → 左内间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonStepsOl.base.text | 手机工具 → 日志 → 日志·Reason·步骤·有序列表 → 默认 → 文字 | "#b9c1d4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonStepsLi.base.padding | 手机工具 → 日志 → 日志·Reason·步骤·列表项 → 默认 → 内间距 | "3px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogFooter.base.gap | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogFooter.base.padding | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作 → 默认 → 内间距 | "13px 22px 13px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| logReasonDialogFooter.base.borderTop | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作 → 默认 → 上边框 | "1px solid var(--df-ui-border-subtle)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| logReasonDialogFooter.base.background | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作 → 默认 → 背景 | "#141925" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialogFooterSmall.base.text | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作·辅助信息 → 默认 → 文字 | "#65718a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialogHeaderSmall.light.text | 手机工具 → 日志 → 日志·Reason·弹窗·标题区·辅助信息 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonStepsOl.light.text | 手机工具 → 日志 → 日志·Reason·步骤·有序列表 → 亮色 → 文字 | "#526278" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonDialogFooterSmall.light.text | 手机工具 → 日志 → 日志·Reason·弹窗·底部操作·辅助信息 → 亮色 → 文字 | "#8491a4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logDialogBackdropThemeLight.light.background | 手机工具 → 日志 → 日志·弹窗·遮罩·主题·亮色 → 亮色 → 背景 | "rgba(41,52,70,.38)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordsPanel.light.shadow | 手机工具 → 日志 → 日志记录面板 → 亮色 → 阴影 | "0 24px 70px rgba(44,60,88,.24)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| recordsHeadingIcon.light.text | 手机工具 → 日志 → 日志标题图标 → 亮色 → 文字 | "#5c7bc0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| selectAllLabel.light.borderColor | 手机工具 → 日志 → 全选标签 → 亮色 → 边框颜色 | "#aeb9c9" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| selectAllLabel.light.background | 手机工具 → 日志 → 全选标签 → 亮色 → 背景 | "#fff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordsList.light.scrollbarColor | 手机工具 → 日志 → 日志记录列表 → 亮色 → 滚动条配色 | "#c0cad9 transparent" | CSS 滚动条配色值；允许语义变量，不允许额外声明或脚本。 / color |
| recordsScrollThumb.light.background | 手机工具 → 日志 → 日志列表滑块 → 亮色 → 背景 | "#c0cad9" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordHover.light.background | 手机工具 → 日志 → 记录悬停 → 亮色 → 背景 | "rgba(225,232,243,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordDescription.light.text | 手机工具 → 日志 → 记录描述 → 亮色 → 文字 | "#8794a8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| recordState.light.background | 手机工具 → 日志 → 记录状态 → 亮色 → 背景 | "#e2f3ea" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordState.light.text | 手机工具 → 日志 → 记录状态 → 亮色 → 文字 | "#248458" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| recordIcon.light.text | 手机工具 → 日志 → 记录图标 → 亮色 → 文字 | "#6687cf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logReasonBackdropThemeLight.light.background | 手机工具 → 日志 → 日志·Reason·遮罩·主题·亮色 → 亮色 → 背景 | "rgba(41,52,70,.34)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| reasonPanel.light.borderColor | 手机工具 → 日志 → 日志原因面板 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| reasonPanel.light.shadow | 手机工具 → 日志 → 日志原因面板 → 亮色 → 阴影 | "0 28px 80px rgba(44,60,88,.26)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| reasonSubtitle.light.text | 手机工具 → 日志 → 原因副标题 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| reasonDescription.light.borderColor | 手机工具 → 日志 → 原因说明 → 亮色 → 边框颜色 | "#d08b4e" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| reasonSteps.light.text | 手机工具 → 日志 → 原因步骤 → 亮色 → 文字 | "#526278" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| reasonFooterNote.light.text | 手机工具 → 日志 → 原因底部说明 → 亮色 → 文字 | "#8491a4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| logRecordButton.base.phoneWidth.paddingInline | 手机工具 → 日志 → 日志·记录·按钮 → 默认 → 手机宽度 → 横向内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageActionsDeviceLogRecordButtonHoverDisabled.light.background | 手机工具 → 日志 → 页面·Actions·设备·日志·记录·按钮·悬停·禁用 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 14%,#f7f9fc)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| pageActionsDeviceLogRecordButtonHoverDisabled.base.shadow | 手机工具 → 日志 → 页面·Actions·设备·日志·记录·按钮·悬停·禁用 → 默认 → 阴影 | "0 5px 14px var(--df-ui-hover-shadow)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| selectedCheckbox.light.shadow | 手机工具 → 日志 → 已选复选框 → 亮色 → 阴影 | "inset 0 0 0 1px var(--df-ui-accent-border)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

### 桌面工具

#### pages/desktop/workspace-pc-page-heading.json

桌面工具 → 页面布局 → 电脑·Page·标题

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| pcPageHeading.base.gap | 桌面工具 → 页面布局 → 电脑·Page·标题 → 默认 → 内容间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPageHeading.base.marginBottom | 桌面工具 → 页面布局 → 电脑·Page·标题 → 默认 → 下外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPageTitle.base.gap | 桌面工具 → 页面布局 → 电脑·Page·标题 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSoftwareSelect.base.gap | 桌面工具 → 页面布局 → 电脑·Software·下拉框 → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSoftwareSelect.base.marginBottom | 桌面工具 → 页面布局 → 电脑·Software·下拉框 → 默认 → 下外间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSoftwareSelect.base.narrowPreview.gap | 桌面工具 → 页面布局 → 电脑·Software·下拉框 → 默认 → 窄预览区 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSoftwareSelectSelect.base.padding | 桌面工具 → 页面布局 → 电脑·Software·下拉框·下拉框 → 默认 → 内间距 | "8px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSoftwareSelectSelect.base.border | 桌面工具 → 页面布局 → 电脑·Software·下拉框·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcSoftwareSelectSelect.base.borderRadius | 桌面工具 → 页面布局 → 电脑·Software·下拉框·下拉框 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcAppStatus.base.gap | 桌面工具 → 页面布局 → 电脑·应用·状态 → 默认 → 内容间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcAppStatus.base.padding | 桌面工具 → 页面布局 → 电脑·应用·状态 → 默认 → 内间距 | "12px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcAppStatusDiv.base.gap | 桌面工具 → 页面布局 → 电脑·应用·状态·内容组 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcStateDotReady.base.background | 桌面工具 → 页面布局 → 电脑·状态·指示点·Ready → 默认 → 背景 | "#42aa78" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| pcPathRow.base.gap | 桌面工具 → 页面布局 → 电脑·路径·行 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPathRow.base.padding | 桌面工具 → 页面布局 → 电脑·路径·行 → 默认 → 内间距 | "12px 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSection.base.marginTop | 桌面工具 → 页面布局 → 电脑·信息·分组 → 默认 → 上外间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSection.base.padding | 桌面工具 → 页面布局 → 电脑·信息·分组 → 默认 → 内间距 | "9px 0 1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSection.base.borderTop | 桌面工具 → 页面布局 → 电脑·信息·分组 → 默认 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcInfoHeading.base.gap | 桌面工具 → 页面布局 → 电脑·信息·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoToggle.base.gap | 桌面工具 → 页面布局 → 电脑·信息·开关 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoToggle.base.padding | 桌面工具 → 页面布局 → 电脑·信息·开关 → 默认 → 内间距 | "0 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSummary.base.gap | 桌面工具 → 页面布局 → 电脑·信息·摘要 → 默认 → 内容间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSummary.base.marginTop | 桌面工具 → 页面布局 → 电脑·信息·摘要 → 默认 → 上外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSummary.base.border | 桌面工具 → 页面布局 → 电脑·信息·摘要 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcInfoSummary.base.borderRadius | 桌面工具 → 页面布局 → 电脑·信息·摘要 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcInfoSummaryDiv.base.gap | 桌面工具 → 页面布局 → 电脑·信息·摘要·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoSummaryDiv.base.padding | 桌面工具 → 页面布局 → 电脑·信息·摘要·内容组 → 默认 → 内间距 | "7px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoGrid.base.gap | 桌面工具 → 页面布局 → 电脑·信息·网格 → 默认 → 内容间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoGrid.base.marginTop | 桌面工具 → 页面布局 → 电脑·信息·网格 → 默认 → 上外间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoGrid.base.border | 桌面工具 → 页面布局 → 电脑·信息·网格 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcInfoGrid.base.borderRadius | 桌面工具 → 页面布局 → 电脑·信息·网格 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcInfoGridDiv.base.gap | 桌面工具 → 页面布局 → 电脑·信息·网格·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcInfoGridDiv.base.padding | 桌面工具 → 页面布局 → 电脑·信息·网格·内容组 → 默认 → 内间距 | "7px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcWorkspace.base.gap | 桌面工具 → 页面布局 → 电脑·Workspace → 默认 → 内容间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcWorkspace.base.marginTop | 桌面工具 → 页面布局 → 电脑·Workspace → 默认 → 上外间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcWorkspace.base.compactDesktop.gap | 桌面工具 → 页面布局 → 电脑·Workspace → 默认 → 紧凑桌面 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileSection.base.borderRight | 桌面工具 → 页面布局 → 电脑·File·分组 → 默认 → 右边框 | "1px solid var(--df-ui-border)" | CSS 右边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcFileSection.base.paddingRight | 桌面工具 → 页面布局 → 电脑·File·分组 → 默认 → 右内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileSection.base.compactDesktop.borderBottom | 桌面工具 → 页面布局 → 电脑·File·分组 → 默认 → 紧凑桌面 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcFileSection.base.compactDesktop.padding | 桌面工具 → 页面布局 → 电脑·File·分组 → 默认 → 紧凑桌面 → 内间距 | "0 0 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSectionHeading.base.gap | 桌面工具 → 页面布局 → 电脑·分组·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSectionHeading.base.marginBottom | 桌面工具 → 页面布局 → 电脑·分组·标题 → 默认 → 下外间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileList.base.gap | 桌面工具 → 页面布局 → 电脑·File·列表 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileRow.base.gap | 桌面工具 → 页面布局 → 电脑·File·行 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileRow.base.padding | 桌面工具 → 页面布局 → 电脑·File·行 → 默认 → 内间距 | "8px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFileRowSpan.base.gap | 桌面工具 → 页面布局 → 电脑·File·行·说明 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcField.base.gap | 桌面工具 → 页面布局 → 电脑·字段 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcField.base.marginBottom | 桌面工具 → 页面布局 → 电脑·字段 → 默认 → 下外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFieldInput.base.padding | 桌面工具 → 页面布局 → 电脑·字段·输入框 → 默认 → 内间距 | "8px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcFieldInput.base.border | 桌面工具 → 页面布局 → 电脑·字段·输入框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcFieldInput.base.borderRadius | 桌面工具 → 页面布局 → 电脑·字段·输入框 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcSubmitRowButton.base.border | 桌面工具 → 页面布局 → 电脑·提交·行·按钮 → 默认 → 边框 | "1px solid var(--df-accent)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcError.base.gap | 桌面工具 → 页面布局 → 电脑·错误 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcError.base.marginTop | 桌面工具 → 页面布局 → 电脑·错误 → 默认 → 上外间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcError.base.text | 桌面工具 → 页面布局 → 电脑·错误 → 默认 → 文字 | "#e57882" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLightPcError.base.text | 桌面工具 → 页面布局 → 主题·亮色·电脑·错误 → 默认 → 文字 | "#a52e42" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| pcPreviewSection.base.marginTop | 桌面工具 → 页面布局 → 电脑·预览·分组 → 默认 → 上外间距 | "30px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewSection.base.paddingTop | 桌面工具 → 页面布局 → 电脑·预览·分组 → 默认 → 上内间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewSection.base.borderTop | 桌面工具 → 页面布局 → 电脑·预览·分组 → 默认 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewMeta.base.gap | 桌面工具 → 页面布局 → 电脑·预览·Meta → 默认 → 内容间距 | "6px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewMeta.base.marginBottom | 桌面工具 → 页面布局 → 电脑·预览·Meta → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewToolbar.base.gap | 桌面工具 → 页面布局 → 电脑·预览·工具栏 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewToolbar.base.margin | 桌面工具 → 页面布局 → 电脑·预览·工具栏 → 默认 → 外间距 | "0 0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewModes.base.gap | 桌面工具 → 页面布局 → 电脑·预览·Modes → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewModes.base.padding | 桌面工具 → 页面布局 → 电脑·预览·Modes → 默认 → 内间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewModes.base.border | 桌面工具 → 页面布局 → 电脑·预览·Modes → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewModes.base.borderRadius | 桌面工具 → 页面布局 → 电脑·预览·Modes → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcPreviewModesButton.base.padding | 桌面工具 → 页面布局 → 电脑·预览·Modes·按钮 → 默认 → 内间距 | "3px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewModesButton.base.border | 桌面工具 → 页面布局 → 电脑·预览·Modes·按钮 → 默认 → 边框 | "1px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewModesButton.base.borderRadius | 桌面工具 → 页面布局 → 电脑·预览·Modes·按钮 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcPreviewLines.base.border | 桌面工具 → 页面布局 → 电脑·预览·Lines → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewLines.base.borderRadius | 桌面工具 → 页面布局 → 电脑·预览·Lines → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcPreviewLine.base.gap | 桌面工具 → 页面布局 → 电脑·预览·Line → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewLine.base.padding | 桌面工具 → 页面布局 → 电脑·预览·Line → 默认 → 内间距 | "9px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewLine.base.borderBottom | 桌面工具 → 页面布局 → 电脑·预览·Line → 默认 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewLine.base.narrowPreview.gap | 桌面工具 → 页面布局 → 电脑·预览·Line → 默认 → 窄预览区 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewLine.base.narrowPreview.padding | 桌面工具 → 页面布局 → 电脑·预览·Line → 默认 → 窄预览区 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewExpand.base.gap | 桌面工具 → 页面布局 → 电脑·预览·Expand → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewExpand.base.marginTop | 桌面工具 → 页面布局 → 电脑·预览·Expand → 默认 → 上外间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewExpand.base.padding | 桌面工具 → 页面布局 → 电脑·预览·Expand → 默认 → 内间距 | "3px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewPagination.base.gap | 桌面工具 → 页面布局 → 电脑·预览·Pagination → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewPagination.base.marginTop | 桌面工具 → 页面布局 → 电脑·预览·Pagination → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewPaginationButton.base.border | 桌面工具 → 页面布局 → 电脑·预览·Pagination·按钮 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcEmpty.base.gap | 桌面工具 → 页面布局 → 电脑·空状态 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcEmpty.base.padding | 桌面工具 → 页面布局 → 电脑·空状态 → 默认 → 内间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcPreviewEmpty.base.border | 桌面工具 → 页面布局 → 电脑·预览·空状态 → 默认 → 边框 | "1px dashed var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcPreviewEmpty.base.borderRadius | 桌面工具 → 页面布局 → 电脑·预览·空状态 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcSubmitRow.base.gap | 桌面工具 → 页面布局 → 电脑·提交·行 → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcSubmitRow.base.marginTop | 桌面工具 → 页面布局 → 电脑·提交·行 → 默认 → 上外间距 | "15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDesktopPageButtonFocusVisible.base.outline | 桌面工具 → 页面布局 → 电脑·桌面·Page·按钮·焦点·可见 → 默认 → 焦点轮廓 | "2px solid var(--df-accent)" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageGroups.base.border | 桌面工具 → 页面布局 → 电脑·图片·Groups → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageGroups.base.borderRadius | 桌面工具 → 页面布局 → 电脑·图片·Groups → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcImageGroup.base.padding | 桌面工具 → 页面布局 → 电脑·图片·组 → 默认 → 内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageGroupPcImageGroup.base.borderLeft | 桌面工具 → 页面布局 → 电脑·图片·组·电脑·图片·组 → 默认 → 左边框 | "1px solid var(--df-ui-border)" | CSS 左边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageGroupPcImageGroup.base.narrowPreview.borderTop | 桌面工具 → 页面布局 → 电脑·图片·组·电脑·图片·组 → 默认 → 窄预览区 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageGroupFocusVisible.base.outline | 桌面工具 → 页面布局 → 电脑·图片·组·焦点·可见 → 默认 → 焦点轮廓 | "2px solid var(--df-accent)" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageHeading.base.gap | 桌面工具 → 页面布局 → 电脑·图片·标题 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageHeading.base.marginBottom | 桌面工具 → 页面布局 → 电脑·图片·标题 → 默认 → 下外间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageList.base.gap | 桌面工具 → 页面布局 → 电脑·图片·列表 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageItem.base.borderRadius | 桌面工具 → 页面布局 → 电脑·图片·条目 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcImageExpanded.base.borderTop | 桌面工具 → 页面布局 → 电脑·图片·Expanded → 默认 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcImageExpanded.base.paddingTop | 桌面工具 → 页面布局 → 电脑·图片·Expanded → 默认 → 上内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageExpandedDiv.base.gap | 桌面工具 → 页面布局 → 电脑·图片·Expanded·内容组 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageExpandedDiv.base.marginBottom | 桌面工具 → 页面布局 → 电脑·图片·Expanded·内容组 → 默认 → 下外间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcImageExpandedButton.base.border | 桌面工具 → 页面布局 → 电脑·图片·Expanded·按钮 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcTargetError.base.text | 桌面工具 → 页面布局 → 电脑·Target·错误 → 默认 → 文字 | "#e57882" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLightPcTargetError.base.text | 桌面工具 → 页面布局 → 主题·亮色·电脑·Target·错误 → 默认 → 文字 | "#a52e42" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| pcDecisionAttachments.base.marginTop | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAttachments.base.paddingTop | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments → 默认 → 上内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAttachments.base.borderTop | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionAttachmentsHeading.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments·标题 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAttachmentsUl.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments·列表 → 默认 → 内容间距 | "8px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAttachmentsUl.base.margin | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments·列表 → 默认 → 外间距 | "11px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAttachmentsLi.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments·列表项 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/desktop/workspace-pc-decision-attachments-p.json

桌面工具 → 页面布局 → 电脑·建单确认·Attachments·说明段落

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| pcDecisionAttachmentsP.base.margin | 桌面工具 → 页面布局 → 电脑·建单确认·Attachments·说明段落 → 默认 → 外间距 | "10px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAssignee.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAssignee.base.marginTop | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAssignee.base.paddingTop | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee → 默认 → 上内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAssignee.base.borderTop | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionAssigneeSelect.base.padding | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee·下拉框 → 默认 → 内间距 | "7px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionAssigneeSelect.base.border | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionAssigneeSelect.base.borderRadius | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee·下拉框 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pcDecisionAssigneeSelectFocusVisible.base.outline | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee·下拉框·焦点·可见 → 默认 → 焦点轮廓 | "2px solid var(--df-accent)" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionAssigneeSmallPcDecisionReviewError.base.text | 桌面工具 → 页面布局 → 电脑·建单确认·Assignee·辅助信息·电脑·建单确认·Review·错误 → 默认 → 文字 | "#e57882" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeValidation.base.text | 桌面工具 → 页面布局 → 指派人校验提示 → 默认 → 文字 | "#a52e42" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| pcDecisionTarget.base.marginTop | 桌面工具 → 页面布局 → 电脑·建单确认·Target → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionTarget.base.paddingTop | 桌面工具 → 页面布局 → 电脑·建单确认·Target → 默认 → 上内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionTarget.base.borderTop | 桌面工具 → 页面布局 → 电脑·建单确认·Target → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionTargetDiv.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Target·内容组 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionTargetDivSpanMismatch.base.text | 桌面工具 → 页面布局 → 电脑·建单确认·Target·内容组·说明·Mismatch → 默认 → 文字 | "#e57882" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLightPcDecisionTargetDivSpanMismatch.base.text | 桌面工具 → 页面布局 → 主题·亮色·电脑·建单确认·Target·内容组·说明·Mismatch → 默认 → 文字 | "#a52e42" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| pcDecisionTargetDl.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Target·Dl → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionTargetDl.base.margin | 桌面工具 → 页面布局 → 电脑·建单确认·Target·Dl → 默认 → 外间距 | "10px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionTargetDlDiv.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·Target·Dl·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionStepList.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·步骤·列表 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionStepRow.base.gap | 桌面工具 → 页面布局 → 电脑·建单确认·步骤·行 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionStepRowSpan.base.paddingTop | 桌面工具 → 页面布局 → 电脑·建单确认·步骤·行·说明 → 默认 → 上内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionStepRowButton.base.border | 桌面工具 → 页面布局 → 电脑·建单确认·步骤·行·按钮 → 默认 → 边框 | "1px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionStepListButtonTextareaFocusVisible.base.outline | 桌面工具 → 页面布局 → 电脑·建单确认·步骤·列表·按钮·多行输入·焦点·可见 → 默认 → 焦点轮廓 | "2px solid var(--df-accent)" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| pcDecisionSaveError.base.margin | 桌面工具 → 页面布局 → 电脑·建单确认·Save·错误 → 默认 → 外间距 | "10px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pcDecisionSaveError.base.text | 桌面工具 → 页面布局 → 电脑·建单确认·Save·错误 → 默认 → 文字 | "#e57882" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| themeLightPcDecisionSaveError.base.text | 桌面工具 → 页面布局 → 主题·亮色·电脑·建单确认·Save·错误 → 默认 → 文字 | "#a52e42" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

### 一键提单编辑

#### pages/editor/form.json

一键提单编辑 → 编辑表单

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| backdrop.base.padding | 一键提单编辑 → 编辑表单 → 遮罩 → 默认 → 内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| backdrop.base.background | 一键提单编辑 → 编辑表单 → 遮罩 → 默认 → 背景 | "rgba(5,9,18,.63)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialog.base.border | 一键提单编辑 → 编辑表单 → 弹窗 → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialog.base.borderRadius | 一键提单编辑 → 编辑表单 → 弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dialog.base.shadow | 一键提单编辑 → 编辑表单 → 弹窗 → 默认 → 阴影 | "0 22px 60px rgba(0,0,0,.32)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| dialogHeader.base.gap | 一键提单编辑 → 编辑表单 → 弹窗·标题区 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogHeader.base.padding | 一键提单编辑 → 编辑表单 → 弹窗·标题区 → 默认 → 内间距 | "12px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogHeader.base.borderBottom | 一键提单编辑 → 编辑表单 → 弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogHeaderDiv.base.gap | 一键提单编辑 → 编辑表单 → 弹窗·标题区·内容组 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogHeaderButton.base.border | 一键提单编辑 → 编辑表单 → 弹窗·标题区·按钮 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| body.base.padding | 一键提单编辑 → 编辑表单 → 正文 → 默认 → 内间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| source.base.gap | 一键提单编辑 → 编辑表单 → 来源 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| source.base.padding | 一键提单编辑 → 编辑表单 → 来源 → 默认 → 内间距 | "0 0 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| source.base.borderBottom | 一键提单编辑 → 编辑表单 → 来源 → 默认 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| sourceDiv.base.gap | 一键提单编辑 → 编辑表单 → 来源·内容组 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fields.base.gap | 一键提单编辑 → 编辑表单 → 字段组 → 默认 → 内容间距 | "15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fields.base.marginTop | 一键提单编辑 → 编辑表单 → 字段组 → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fieldsLabel.base.gap | 一键提单编辑 → 编辑表单 → 字段组·标签 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fieldsSelectTextarea.base.padding | 一键提单编辑 → 编辑表单 → 字段组·下拉框·多行输入 → 默认 → 内间距 | "9px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fieldsSelectTextarea.base.border | 一键提单编辑 → 编辑表单 → 字段组·下拉框·多行输入 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| fieldsSelectTextarea.base.borderRadius | 一键提单编辑 → 编辑表单 → 字段组·下拉框·多行输入 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dialogFooter.base.gap | 一键提单编辑 → 编辑表单 → 弹窗·底部操作 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogFooter.base.padding | 一键提单编辑 → 编辑表单 → 弹窗·底部操作 → 默认 → 内间距 | "12px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogFooter.base.borderTop | 一键提单编辑 → 编辑表单 → 弹窗·底部操作 → 默认 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogFooterButton.base.border | 一键提单编辑 → 编辑表单 → 弹窗·底部操作·按钮 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogButtonSelectTextareaFocusVisible.base.outline | 一键提单编辑 → 编辑表单 → 弹窗·按钮·下拉框·多行输入·焦点·可见 → 默认 → 焦点轮廓 | "2px solid var(--df-accent)" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| sourceTime.base.narrowPreview.marginLeft | 一键提单编辑 → 编辑表单 → 来源·时间 → 默认 → 窄预览区 → 左外间距 | "28px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFields.base.gap | 一键提单编辑 → 编辑表单 → 提单·字段组 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFields.base.paddingRight | 一键提单编辑 → 编辑表单 → 提单·字段组 → 默认 → 右内间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFieldsTextarea.base.padding | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入 → 默认 → 内间距 | "10px 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFieldsTextarea.base.border | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionFieldsTextarea.base.borderRadius | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionFieldsTextarea.base.text | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入 → 默认 → 文字 | "#e5e9f7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFieldsTextareaFocus.base.borderColor | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入·焦点 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionFieldsTextareaReadonly.base.text | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入·只读 → 默认 → 文字 | "#9ca7c0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiSupplement.base.padding | 一键提单编辑 → 编辑表单 → AI补充说明 → 默认 → 内间距 | "7px 0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFieldsTextareaReadonly.light.background | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入·只读 → 亮色 → 背景 | "#f5f7fa" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFieldsTextareaReadonly.light.text | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入·只读 → 亮色 → 文字 | "#68778d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFieldsTextareaFocus.light.borderColor | 一键提单编辑 → 编辑表单 → 提单·字段组·多行输入·焦点 → 亮色 → 边框颜色 | "#6687cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogFields.base.background | 一键提单编辑 → 编辑表单 → 弹窗·字段组 → 默认 → 背景 | "rgba(9,15,29,.22)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogFieldsLight.base.background | 一键提单编辑 → 编辑表单 → 弹窗·字段组·亮色 → 默认 → 背景 | "rgba(255,255,255,.28)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogFieldLabels.base.padding | 一键提单编辑 → 编辑表单 → 弹窗·字段·Labels → 默认 → 内间距 | "1px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogFieldLabels.base.border | 一键提单编辑 → 编辑表单 → 弹窗·字段·Labels → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogFieldLabels.base.borderRadius | 一键提单编辑 → 编辑表单 → 弹窗·字段·Labels → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/editor/decision.json

一键提单编辑 → 确认建单

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| stepEditor.base.padding | 一键提单编辑 → 确认建单 → 复现步骤编辑框 → 默认 → 内间距 | "7px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| stepEditor.base.border | 一键提单编辑 → 确认建单 → 复现步骤编辑框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| stepEditor.base.borderRadius | 一键提单编辑 → 确认建单 → 复现步骤编辑框 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionDecisionBackdrop.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionBackdrop.base.background | 一键提单编辑 → 确认建单 → 提单·建单确认·遮罩 → 默认 → 背景 | "rgba(7,9,15,.58)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionDialog.base.border | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗 → 默认 → 边框 | "1px solid #39425c" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionDialog.base.borderRadius | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionDecisionDialog.base.shadow | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗 → 默认 → 阴影 | "0 28px 80px rgba(0,0,0,.56)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionDecisionDialogHeader.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogHeader.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区 → 默认 → 内间距 | "20px 22px 17px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogHeader.base.borderBottom | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionDialogHeaderSpan.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区·说明 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogHeaderSpan.base.text | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区·说明 → 默认 → 文字 | "#f2b16c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionDialogHeaderH.base.margin | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区·标题 → 默认 → 外间距 | "7px 0 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogHeaderH.base.text | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区·标题 → 默认 → 文字 | "#eef1fb" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionContent.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·内容 → 默认 → 内间距 | "20px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionSummary.base.margin | 一键提单编辑 → 确认建单 → 提单·建单确认·摘要 → 默认 → 外间距 | "0 0 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFacts.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFactsDiv.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·内容组 → 默认 → 内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFactsDiv.base.border | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·内容组 → 默认 → 边框 | "1px solid #2d354b" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionFactsDiv.base.borderRadius | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·内容组 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionDecisionFactsSpan.base.marginBottom | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·说明 → 默认 → 下外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFactsSpan.base.text | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·说明 → 默认 → 文字 | "#7f8ba5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionSteps.base.marginTop | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤 → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionSteps.base.paddingTop | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤 → 默认 → 上内间距 | "15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionSteps.base.borderTop | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤 → 默认 → 上边框 | "1px solid var(--df-ui-border-subtle)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionStepsOl.base.paddingLeft | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤·有序列表 → 默认 → 左内间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionStepsOl.base.text | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤·有序列表 → 默认 → 文字 | "#c8cfdf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionStepsLi.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤·列表项 → 默认 → 内间距 | "3px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionRemark.base.marginTop | 一键提单编辑 → 确认建单 → 提单·建单确认·备注 → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionRemarkTextarea.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·备注·多行输入 → 默认 → 内间距 | "9px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionRemarkTextarea.base.border | 一键提单编辑 → 确认建单 → 提单·建单确认·备注·多行输入 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionRemarkTextarea.base.borderRadius | 一键提单编辑 → 确认建单 → 提单·建单确认·备注·多行输入 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionDecisionDialogFooter.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogFooter.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作 → 默认 → 内间距 | "13px 22px 13px 24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionDialogFooter.base.borderTop | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作 → 默认 → 上边框 | "1px solid var(--df-ui-border-subtle)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionDialogFooter.base.background | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作 → 默认 → 背景 | "#141925" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionDialogFooterDiv.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作·内容组 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| factsAfterSteps.base.marginTop | 一键提单编辑 → 确认建单 → 步骤后的基础信息 → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionBackdropThemeLight.light.background | 一键提单编辑 → 确认建单 → 提单·建单确认·遮罩·主题·亮色 → 亮色 → 背景 | "rgba(41,52,70,.34)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| confirmationPanel.light.borderColor | 一键提单编辑 → 确认建单 → 建单确认面板 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| confirmationPanel.light.shadow | 一键提单编辑 → 确认建单 → 建单确认面板 → 亮色 → 阴影 | "0 28px 80px rgba(44,60,88,.26)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| confirmationSubtitle.light.text | 一键提单编辑 → 确认建单 → 建单确认副标题 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| factRow.light.borderColor | 一键提单编辑 → 确认建单 → 基础信息行 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| confirmationFooterNote.light.text | 一键提单编辑 → 确认建单 → 确认区底部说明 → 亮色 → 文字 | "#8491a4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionBackdrop.light.background | 一键提单编辑 → 确认建单 → 提单·建单确认·遮罩 → 亮色 → 背景 | "rgba(41,52,70,.34)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionDialog.light.borderColor | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionDialog.light.shadow | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗 → 亮色 → 阴影 | "0 28px 80px rgba(44,60,88,.26)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionDecisionDialogHeaderSmall.light.text | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·标题区·辅助信息 → 亮色 → 文字 | "#78869a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionFactsDiv.light.borderColor | 一键提单编辑 → 确认建单 → 提单·建单确认·基础信息·内容组 → 亮色 → 边框颜色 | "#d6dfec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionDialogFooterSmall.light.text | 一键提单编辑 → 确认建单 → 提单·建单确认·弹窗·底部操作·辅助信息 → 亮色 → 文字 | "#8491a4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionSectionHeading.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·分组·标题 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionSectionHeadingSpan.base.marginBottom | 一键提单编辑 → 确认建单 → 提单·建单确认·分组·标题·说明 → 默认 → 下外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionStepsInput.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤·输入框 → 默认 → 内间距 | "8px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionEditFieldTextarea.base.border | 一键提单编辑 → 确认建单 → 提单·建单确认·编辑·字段·多行输入 → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionDecisionEditFieldTextarea.base.borderRadius | 一键提单编辑 → 确认建单 → 提单·建单确认·编辑·字段·多行输入 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionDecisionStepsHint.base.marginTop | 一键提单编辑 → 确认建单 → 提单·建单确认·步骤·提示 → 默认 → 上外间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionEditField.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·编辑·字段 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionEditFieldSpan.base.marginBottom | 一键提单编辑 → 确认建单 → 提单·建单确认·编辑·字段·说明 → 默认 → 下外间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| factField.base.padding | 一键提单编辑 → 确认建单 → 基础信息字段 → 默认 → 内间距 | "18px 12px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFieldSpan.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·字段·说明 → 默认 → 内间距 | "0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| stepsField.base.paddingBottom | 一键提单编辑 → 确认建单 → 复现步骤字段 → 默认 → 下内间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| editableField.base.gap | 一键提单编辑 → 确认建单 → 可编辑字段 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| editableField.base.padding | 一键提单编辑 → 确认建单 → 可编辑字段 → 默认 → 内间距 | "18px 12px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| stepsHint.base.marginTop | 一键提单编辑 → 确认建单 → 步骤填写提示 → 默认 → 上外间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFieldTitle.base.gap | 一键提单编辑 → 确认建单 → 提单·建单确认·字段·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFieldTitle.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·字段·标题 → 默认 → 内间距 | "0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionFieldTitleSpan.base.padding | 一键提单编辑 → 确认建单 → 提单·建单确认·字段·标题·说明 → 默认 → 内间距 | "0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| remarkField.base.gap | 一键提单编辑 → 确认建单 → 备注字段 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| remarkField.base.marginTop | 一键提单编辑 → 确认建单 → 备注字段 → 默认 → 上外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| remarkField.base.padding | 一键提单编辑 → 确认建单 → 备注字段 → 默认 → 内间距 | "18px 12px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| remarkLabel.base.padding | 一键提单编辑 → 确认建单 → 备注标签 → 默认 → 内间距 | "0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionValidation.base.marginBottom | 一键提单编辑 → 确认建单 → 提单·建单确认·校验提示 → 默认 → 下外间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionValidation.base.text | 一键提单编辑 → 确认建单 → 提单·建单确认·校验提示 → 默认 → 文字 | "#f08b91" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionDecisionValidationP.base.margin | 一键提单编辑 → 确认建单 → 提单·建单确认·校验提示·说明段落 → 默认 → 外间距 | "0 0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionDecisionValidation.light.text | 一键提单编辑 → 确认建单 → 提单·建单确认·校验提示 → 亮色 → 文字 | "#bc4e58" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/editor/frontNotice.json

一键提单编辑 → 前台提示

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| submissionFrontNotice.base.gap | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFrontNotice.base.padding | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 内间距 | "10px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFrontNotice.base.border | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 边框 | "1px solid rgba(239,125,135,.48)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionFrontNotice.base.borderRadius | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionFrontNotice.base.background | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 背景 | "rgba(50,25,31,.94)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNotice.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 文字 | "#ffd9dc" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNotice.base.shadow | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 默认 → 阴影 | "0 16px 38px rgba(0,0,0,.32)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionFrontNoticeSvg.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·图标 → 默认 → 文字 | "#f58b95" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeDiv.base.gap | 一键提单编辑 → 前台提示 → 提单·前台·提示条·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionFrontNoticeB.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·主信息 → 默认 → 文字 | "#fff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeSpan.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·说明 → 默认 → 文字 | "#f3bfc4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeButton.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·按钮 → 默认 → 文字 | "#eeb7bc" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeButtonHover.base.background | 一键提单编辑 → 前台提示 → 提单·前台·提示条·按钮·悬停 → 默认 → 背景 | "rgba(255,255,255,.08)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeButtonHover.base.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·按钮·悬停 → 默认 → 文字 | "#fff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNotice.light.borderColor | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 亮色 → 边框颜色 | "#edb5bb" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionFrontNotice.light.background | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 亮色 → 背景 | "rgba(255,246,247,.96)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNotice.light.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 亮色 → 文字 | "#8f303a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNotice.light.shadow | 一键提单编辑 → 前台提示 → 提单·前台·提示条 → 亮色 → 阴影 | "0 16px 38px rgba(91,45,53,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionFrontNoticeSvg.light.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·图标 → 亮色 → 文字 | "#c9505c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeB.light.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·主信息 → 亮色 → 文字 | "#762731" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeSpan.light.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·说明 → 亮色 → 文字 | "#98444e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionFrontNoticeButton.light.text | 一键提单编辑 → 前台提示 → 提单·前台·提示条·按钮 → 亮色 → 文字 | "#a6535c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/editor/preview.json

一键提单编辑 → 附件预览

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| submissionImagePreviewDialog.base.border | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionImagePreviewDialog.base.borderRadius | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionImagePreviewDialog.base.shadow | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗 → 默认 → 阴影 | "0 26px 80px rgba(0,0,0,.54)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionImagePreviewDialogHeader.base.padding | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·标题区 → 默认 → 内间距 | "0 15px 0 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewDialogHeader.base.borderBottom | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·标题区 → 默认 → 下边框 | "1px solid var(--df-line)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionImagePreviewDialogHeaderDiv.base.gap | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·标题区·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewStage.base.padding | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区 → 默认 → 内间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewStage.base.background | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区 → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 3%,#0d111a)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionImagePreviewStageImg.base.borderRadius | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·图片 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionImagePreviewStageSpan.base.gap | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewStageSpan.base.padding | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·说明 → 默认 → 内间距 | "7px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewStageSpan.base.border | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·说明 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionImagePreviewStageSpan.base.borderRadius | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·说明 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| submissionImagePreviewStageSpan.base.shadow | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·说明 → 默认 → 阴影 | "0 8px 22px rgba(0,0,0,.22)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| submissionImagePreviewDialogP.base.padding | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·说明段落 → 默认 → 内间距 | "9px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| submissionImagePreviewDialogP.base.borderTop | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·说明段落 → 默认 → 上边框 | "1px solid var(--df-line)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| submissionImagePreviewDialogP.base.text | 一键提单编辑 → 附件预览 → 提单·图片·预览·弹窗·说明段落 → 默认 → 文字 | "#e7838b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| submissionImagePreviewStageCanvas.base.borderRadius | 一键提单编辑 → 附件预览 → 提单·图片·预览·预览区·画布 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/editor/monitor.json

一键提单编辑 → 手机监听

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| workspaceDeviceMonitorPanel.base.padding | 一键提单编辑 → 手机监听 → 页面布局·设备·监听·面板 → 默认 → 内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogBackdrop.base.padding | 一键提单编辑 → 手机监听 → 弹窗·遮罩 → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogBackdrop.base.background | 一键提单编辑 → 手机监听 → 弹窗·遮罩 → 默认 → 背景 | "rgba(7,9,15,.66)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialog.base.padding | 一键提单编辑 → 手机监听 → 弹窗 → 默认 → 内间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialog.base.border | 一键提单编辑 → 手机监听 → 弹窗 → 默认 → 边框 | "1px solid #3a435c" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialog.base.borderRadius | 一键提单编辑 → 手机监听 → 弹窗 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dialog.base.shadow | 一键提单编辑 → 手机监听 → 弹窗 → 默认 → 阴影 | "0 24px 70px rgba(0,0,0,.48)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| dialogIcon.base.marginBottom | 一键提单编辑 → 手机监听 → 弹窗·Icon → 默认 → 下外间距 | "15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogIcon.base.borderRadius | 一键提单编辑 → 手机监听 → 弹窗·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dialogIcon.base.background | 一键提单编辑 → 手机监听 → 弹窗·Icon → 默认 → 背景 | "#29314b" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogIcon.base.text | 一键提单编辑 → 手机监听 → 弹窗·Icon → 默认 → 文字 | "#9ca8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogHeadingH.base.text | 一键提单编辑 → 手机监听 → 弹窗·标题·标题 → 默认 → 文字 | "#eef1ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogHeadingP.base.margin | 一键提单编辑 → 手机监听 → 弹窗·标题·说明段落 → 默认 → 外间距 | "8px 0 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogHeadingP.base.text | 一键提单编辑 → 手机监听 → 弹窗·标题·说明段落 → 默认 → 文字 | "#8994ad" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogActions.base.gap | 一键提单编辑 → 手机监听 → 弹窗·Actions → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dialogActions.base.marginTop | 一键提单编辑 → 手机监听 → 弹窗·Actions → 默认 → 上外间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| promptSave.base.gap | 一键提单编辑 → 手机监听 → 提示词·Save → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| templateTrigger.base.gap | 一键提单编辑 → 手机监听 → 模板·触发按钮 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| templateMenu.base.padding | 一键提单编辑 → 手机监听 → 模板·菜单 → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| templateMenuButton.base.gap | 一键提单编辑 → 手机监听 → 模板·菜单·按钮 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| templateMenuButton.base.padding | 一键提单编辑 → 手机监听 → 模板·菜单·按钮 → 默认 → 内间距 | "8px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeMenu.base.padding | 一键提单编辑 → 手机监听 → assignee·菜单 → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeMenu.base.border | 一键提单编辑 → 手机监听 → assignee·菜单 → 默认 → 边框 | "1px solid #3a435e" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeMenu.base.borderRadius | 一键提单编辑 → 手机监听 → assignee·菜单 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| assigneeMenu.base.background | 一键提单编辑 → 手机监听 → assignee·菜单 → 默认 → 背景 | "#1b2131" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeMenu.base.shadow | 一键提单编辑 → 手机监听 → assignee·菜单 → 默认 → 阴影 | "0 12px 30px rgba(0,0,0,.34)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| assigneeMenuButton.base.gap | 一键提单编辑 → 手机监听 → assignee·菜单·按钮 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeMenuButton.base.padding | 一键提单编辑 → 手机监听 → assignee·菜单·按钮 → 默认 → 内间距 | "7px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeMenuButtonSpan.base.gap | 一键提单编辑 → 手机监听 → assignee·菜单·按钮·说明 → 默认 → 内容间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeMenuSvg.base.text | 一键提单编辑 → 手机监听 → assignee·菜单·图标 → 默认 → 文字 | "#75d7a5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeEmpty.base.padding | 一键提单编辑 → 手机监听 → assignee·空状态 → 默认 → 内间距 | "18px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| reportLayout.base.gap | 一键提单编辑 → 手机监听 → 提单布局 → 默认 → 内容间距 | "22px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| uploadOption.base.gap | 一键提单编辑 → 手机监听 → upload·选项 → 默认 → 内容间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| uploadOption.base.text | 一键提单编辑 → 手机监听 → upload·选项 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionI.base.borderRadius | 一键提单编辑 → 手机监听 → upload·选项·I → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| uploadOptionI.base.background | 一键提单编辑 → 手机监听 → upload·选项·I → 默认 → 背景 | "#353d54" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionIAfter.base.background | 一键提单编辑 → 手机监听 → upload·选项·IAfter → 默认 → 背景 | "#b8c0d3" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| timelineLabels.base.marginTop | 一键提单编辑 → 手机监听 → timeline·Labels → 默认 → 上外间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| timelineLabels.base.text | 一键提单编辑 → 手机监听 → timeline·Labels → 默认 → 文字 | "#68748f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebar.base.gap | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowTitlebar.base.padding | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 内间距 | "0 12px 0 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowTitlebar.base.borderBottom | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| windowTitlebar.base.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 背景 | "rgba(18,23,34,.32)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebar.base.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 文字 | "#eef1ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebar.base.paddingBlock | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 默认 → 纵向内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowTitlebarDiv.base.gap | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowTitlebarDivSpan.base.borderRadius | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组·说明 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| windowTitlebarDivSpan.base.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组·说明 → 默认 → 背景 | "#29314b" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarDivSpan.base.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组·说明 → 默认 → 文字 | "#9ca8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarButton.base.border | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮 → 默认 → 边框 | "1px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| windowTitlebarButtonHoverDisabled.base.borderColor | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 默认 → 边框颜色 | "#3a435c" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| windowTitlebarButtonHoverDisabled.base.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 默认 → 背景 | "#272e43" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarButtonHoverDisabled.base.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 默认 → 文字 | "#f2f4ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| reportBody.base.padding | 一键提单编辑 → 手机监听 → 提单内容区 → 默认 → 内间距 | "18px 18px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| reportLayout.base.padding | 一键提单编辑 → 手机监听 → 提单布局 → 默认 → 内间距 | "18px 22px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| reportActions.base.padding | 一键提单编辑 → 手机监听 → 提单底部操作 → 默认 → 内间距 | "12px 22px 12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| reportActions.base.borderTop | 一键提单编辑 → 手机监听 → 提单底部操作 → 默认 → 上边框 | "1px solid var(--df-ui-border)" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dialogBackdrop.light.background | 一键提单编辑 → 手机监听 → 弹窗·遮罩 → 亮色 → 背景 | "rgba(41,52,70,.38)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialog.light.borderColor | 一键提单编辑 → 手机监听 → 弹窗 → 亮色 → 边框颜色 | "#cbd5e3" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| dialog.light.shadow | 一键提单编辑 → 手机监听 → 弹窗 → 亮色 → 阴影 | "0 24px 70px rgba(44,60,88,.24)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| dialogIcon.light.background | 一键提单编辑 → 手机监听 → 弹窗·Icon → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogIcon.light.text | 一键提单编辑 → 手机监听 → 弹窗·Icon → 亮色 → 文字 | "#5876bf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogHeadingH.light.text | 一键提单编辑 → 手机监听 → 弹窗·标题·标题 → 亮色 → 文字 | "#26374d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebar.light.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 亮色 → 背景 | "rgba(251,252,253,.38)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebar.light.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar → 亮色 → 文字 | "#26374d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarDivSpan.light.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组·说明 → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarDivSpan.light.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar·内容组·说明 → 亮色 → 文字 | "#5876bf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarButtonHoverDisabled.light.borderColor | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 亮色 → 边框颜色 | "#cbd5e3" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| windowTitlebarButtonHoverDisabled.light.background | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 亮色 → 背景 | "#e5ecf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| windowTitlebarButtonHoverDisabled.light.text | 一键提单编辑 → 手机监听 → 窗口·Titlebar·按钮·悬停·禁用 → 亮色 → 文字 | "#294d80" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeMenu.light.borderColor | 一键提单编辑 → 手机监听 → assignee·菜单 → 亮色 → 边框颜色 | "#cbd6e5" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeMenu.light.shadow | 一键提单编辑 → 手机监听 → assignee·菜单 → 亮色 → 阴影 | "0 12px 30px rgba(53,72,104,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| uploadOption.light.text | 一键提单编辑 → 手机监听 → upload·选项 → 亮色 → 文字 | "#344760" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionI.light.background | 一键提单编辑 → 手机监听 → upload·选项·I → 亮色 → 背景 | "#c7d0dd" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionIAfter.light.background | 一键提单编辑 → 手机监听 → upload·选项·IAfter → 亮色 → 背景 | "#fff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dialogReport.base.compactDesktop.padding | 一键提单编辑 → 手机监听 → 弹窗·报告 → 默认 → 紧凑桌面 → 内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| panel.base.monitorTitleColor | 一键提单编辑 → 手机监听 → 面板 → 默认 → 监听·标题·颜色 | "#edf0fa" | CSS 监听·标题·颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| cleanupOption.base.gap | 一键提单编辑 → 手机监听 → cleanup·选项 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| cleanupOption.base.text | 一键提单编辑 → 手机监听 → cleanup·选项 → 默认 → 文字 | "#8994ad" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/editor/fields.json

一键提单编辑 → 字段组

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| formField.base.gap | 一键提单编辑 → 字段组 → 编辑表单·字段 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| formField.base.marginBottom | 一键提单编辑 → 字段组 → 编辑表单·字段 → 默认 → 下外间距 | "17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| formFieldSpan.base.text | 一键提单编辑 → 字段组 → 编辑表单·字段·说明 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| formFieldHeading.base.gap | 一键提单编辑 → 字段组 → 编辑表单·字段·标题 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| formFieldSelect.base.padding | 一键提单编辑 → 字段组 → 编辑表单·字段·下拉框 → 默认 → 内间距 | "0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| formFieldSelect.base.border | 一键提单编辑 → 字段组 → 编辑表单·字段·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| formFieldSelect.base.borderRadius | 一键提单编辑 → 字段组 → 编辑表单·字段·下拉框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| formFieldSelect.base.text | 一键提单编辑 → 字段组 → 编辑表单·字段·下拉框 → 默认 → 文字 | "#e5e9f7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| formFieldSelectFocus.base.borderColor | 一键提单编辑 → 字段组 → 编辑表单·字段·下拉框·焦点 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectInput.base.padding | 一键提单编辑 → 字段组 → assignee·下拉框·输入框 → 默认 → 内间距 | "0 38px 0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| assigneeSelectInput.base.border | 一键提单编辑 → 字段组 → assignee·下拉框·输入框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectInput.base.borderRadius | 一键提单编辑 → 字段组 → assignee·下拉框·输入框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| assigneeSelectInput.base.text | 一键提单编辑 → 字段组 → assignee·下拉框·输入框 → 默认 → 文字 | "#e5e9f7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectInputPlaceholder.base.text | 一键提单编辑 → 字段组 → assignee·下拉框·输入框·Placeholder → 默认 → 文字 | "#69758e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectInputFocus.base.borderColor | 一键提单编辑 → 字段组 → assignee·下拉框·输入框·焦点 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectOpenInput.base.borderColor | 一键提单编辑 → 字段组 → assignee·下拉框·展开·输入框 → 默认 → 边框颜色 | "#7785ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectOpenInput.base.shadow | 一键提单编辑 → 字段组 → assignee·下拉框·展开·输入框 → 默认 → 阴影 | "0 0 0 3px var(--df-accent-soft)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| assigneeSelectButtonHoverDisabled.base.background | 一键提单编辑 → 字段组 → assignee·下拉框·按钮·悬停·禁用 → 默认 → 背景 | "#252c41" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectButtonHoverDisabled.base.text | 一键提单编辑 → 字段组 → assignee·下拉框·按钮·悬停·禁用 → 默认 → 文字 | "#dfe4f5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoFields.base.gap | 一键提单编辑 → 字段组 → 禅道·字段组 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| uploadOptionInputCheckedI.base.background | 一键提单编辑 → 字段组 → upload·选项·输入框·Checked·I → 默认 → 背景 | "#6677df" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionInputCheckedIAfter.base.background | 一键提单编辑 → 字段组 → upload·选项·输入框·Checked·IAfter → 默认 → 背景 | "#fff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| timelineField.base.padding | 一键提单编辑 → 字段组 → timeline·字段 → 默认 → 内间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| timelineField.base.border | 一键提单编辑 → 字段组 → timeline·字段 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| timelineField.base.borderRadius | 一键提单编辑 → 字段组 → timeline·字段 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| timelineFieldDivFirst.base.marginBottom | 一键提单编辑 → 字段组 → timeline·字段·内容组·First → 默认 → 下外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| timelineFieldOutput.base.text | 一键提单编辑 → 字段组 → timeline·字段·Output → 默认 → 文字 | "#aeb8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| timelineFieldInput.base.accentColor | 一键提单编辑 → 字段组 → timeline·字段·输入框 → 默认 → 原生控件颜色 | "#7e8aff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| formFieldSpan.light.text | 一键提单编辑 → 字段组 → 编辑表单·字段·说明 → 亮色 → 文字 | "#344760" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectInputPlaceholder.light.text | 一键提单编辑 → 字段组 → assignee·下拉框·输入框·Placeholder → 亮色 → 文字 | "#8491a3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectInputFocus.light.borderColor | 一键提单编辑 → 字段组 → assignee·下拉框·输入框·焦点 → 亮色 → 边框颜色 | "#6687cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectOpenInput.light.borderColor | 一键提单编辑 → 字段组 → assignee·下拉框·展开·输入框 → 亮色 → 边框颜色 | "#6687cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| assigneeSelectOpenInput.light.shadow | 一键提单编辑 → 字段组 → assignee·下拉框·展开·输入框 → 亮色 → 阴影 | "0 0 0 3px rgba(102,135,207,.12)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| assigneeSelectButtonHoverDisabled.light.background | 一键提单编辑 → 字段组 → assignee·下拉框·按钮·悬停·禁用 → 亮色 → 背景 | "#e4eaf3" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| assigneeSelectButtonHoverDisabled.light.text | 一键提单编辑 → 字段组 → assignee·下拉框·按钮·悬停·禁用 → 亮色 → 文字 | "#34598f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| uploadOptionInputCheckedI.light.background | 一键提单编辑 → 字段组 → upload·选项·输入框·Checked·I → 亮色 → 背景 | "#6687cf" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| reportFields.base.compactDesktop.marginTop | 一键提单编辑 → 字段组 → 报告·字段组 → 默认 → 紧凑桌面 → 上外间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| windowAssigneeSelectOpenInput.base.shadow | 一键提单编辑 → 字段组 → 窗口·Assignee·下拉框·展开·输入框 → 默认 → 阴影 | "0 0 0 3px color-mix(in srgb,var(--df-accent) 18%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| cleanupOptionInputChecked.base.text | 一键提单编辑 → 字段组 → cleanup·选项·输入框·Checked → 默认 → 文字 | "#f0a2a8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| cleanupOptionInputChecked.light.text | 一键提单编辑 → 字段组 → cleanup·选项·输入框·Checked → 亮色 → 文字 | "#a94d58" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/editor/composer.json

一键提单编辑 → 提单编辑器

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| composer.base.border | 一键提单编辑 → 提单编辑器 → composer → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| composer.base.borderRadius | 一键提单编辑 → 提单编辑器 → composer → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| composerInput.base.gap | 一键提单编辑 → 提单编辑器 → composer·输入框 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerInput.base.padding | 一键提单编辑 → 提单编辑器 → composer·输入框 → 默认 → 内间距 | "10px 11px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerInputSpan.base.text | 一键提单编辑 → 提单编辑器 → composer·输入框·说明 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerAttachments.base.gap | 一键提单编辑 → 提单编辑器 → composer·Attachments → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerAttachments.base.padding | 一键提单编辑 → 提单编辑器 → composer·Attachments → 默认 → 内间距 | "10px 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerAttachments.base.borderTop | 一键提单编辑 → 提单编辑器 → composer·Attachments → 默认 → 上边框 | "1px solid #2e3549" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| composerImage.base.borderRadius | 一键提单编辑 → 提单编辑器 → composer·图片 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| composerInputSpan.light.text | 一键提单编辑 → 提单编辑器 → composer·输入框·说明 → 亮色 → 文字 | "#344760" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerAttachments.light.borderTopColor | 一键提单编辑 → 提单编辑器 → composer·Attachments → 亮色 → 上边框颜色 | "#d7dfe9" | CSS 上边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| composerImage.light.background | 一键提单编辑 → 提单编辑器 → composer·图片 → 亮色 → 背景 | "#fff" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| composerImage.light.text | 一键提单编辑 → 提单编辑器 → composer·图片 → 亮色 → 文字 | "#8290a3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerMedia.base.borderTop | 一键提单编辑 → 提单编辑器 → composer·Media → 默认 → 上边框 | "1px solid #2e3549" | CSS 上边框值；允许语义变量，不允许额外声明或脚本。 / border |
| composerImageGroup.base.padding | 一键提单编辑 → 提单编辑器 → composer·图片·组 → 默认 → 内间距 | "7px 9px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerImageGroupMonitorComposerImageGroup.base.borderLeft | 一键提单编辑 → 提单编辑器 → composer·图片·组·监听·Composer·图片·组 → 默认 → 左边框 | "1px solid #2e3549" | CSS 左边框值；允许语义变量，不允许额外声明或脚本。 / border |
| composerImageHeading.base.gap | 一键提单编辑 → 提单编辑器 → composer·图片·标题 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerImageHeading.base.text | 一键提单编辑 → 提单编辑器 → composer·图片·标题 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerImageHeadingSmall.base.text | 一键提单编辑 → 提单编辑器 → composer·图片·标题·辅助信息 → 默认 → 文字 | "#69758e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerImageGroupMonitorComposerAttachments.base.gap | 一键提单编辑 → 提单编辑器 → composer·图片·组·监听·Composer·Attachments → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| composerImageGroupMonitorComposerImage.base.borderRadius | 一键提单编辑 → 提单编辑器 → composer·图片·组·监听·Composer·图片 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| composerMedia.light.borderColor | 一键提单编辑 → 提单编辑器 → composer·Media → 亮色 → 边框颜色 | "#d7dfe9" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| composerImageHeading.light.text | 一键提单编辑 → 提单编辑器 → composer·图片·标题 → 亮色 → 文字 | "#344760" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| composerImageGroupTabindexFocusVisible.base.borderRadius | 一键提单编辑 → 提单编辑器 → composer·图片·组·Tabindex·焦点·可见 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/editor/media.json

一键提单编辑 → 附件与视频

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| previewPanel.base.border | 一键提单编辑 → 附件与视频 → 预览·面板 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| previewPanel.base.borderRadius | 一键提单编辑 → 附件与视频 → 预览·面板 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| previewHeading.base.gap | 一键提单编辑 → 附件与视频 → 预览·标题 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| previewHeading.base.padding | 一键提单编辑 → 附件与视频 → 预览·标题 → 默认 → 内间距 | "0 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| previewHeading.base.borderBottom | 一键提单编辑 → 附件与视频 → 预览·标题 → 默认 → 下边框 | "1px solid var(--df-ui-border)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| previewHeading.base.text | 一键提单编辑 → 附件与视频 → 预览·标题 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewHeading.base.paddingBlock | 一键提单编辑 → 附件与视频 → 预览·标题 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| previewHeadingSpan.base.gap | 一键提单编辑 → 附件与视频 → 预览·标题·说明 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| previewHeadingSvg.base.text | 一键提单编辑 → 附件与视频 → 预览·标题·图标 → 默认 → 文字 | "#96a4ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewHeadingTime.base.text | 一键提单编辑 → 附件与视频 → 预览·标题·时间 → 默认 → 文字 | "#aeb8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewOverlay.base.gap | 一键提单编辑 → 附件与视频 → 预览·覆盖层 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| previewOverlay.base.background | 一键提单编辑 → 附件与视频 → 预览·覆盖层 → 默认 → 背景 | "rgba(18,23,34,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| previewOverlayError.base.text | 一键提单编辑 → 附件与视频 → 预览·覆盖层·错误 → 默认 → 文字 | "#ef9aa1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewEmptySvg.base.text | 一键提单编辑 → 附件与视频 → 预览·空状态·图标 → 默认 → 文字 | "#7481bd" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewHeading.light.text | 一键提单编辑 → 附件与视频 → 预览·标题 → 亮色 → 文字 | "#344760" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewHeadingSvg.light.text | 一键提单编辑 → 附件与视频 → 预览·标题·图标 → 亮色 → 文字 | "#5876bf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewHeadingTime.light.text | 一键提单编辑 → 附件与视频 → 预览·标题·时间 → 亮色 → 文字 | "#5876bf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewStage.light.background | 一键提单编辑 → 附件与视频 → 预览·预览区 → 亮色 → 背景 | "#e8edf5" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| previewOverlay.light.text | 一键提单编辑 → 附件与视频 → 预览·覆盖层 → 亮色 → 文字 | "#65758c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewOverlay.light.background | 一键提单编辑 → 附件与视频 → 预览·覆盖层 → 亮色 → 背景 | "rgba(240,243,248,.76)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| previewOverlayError.light.text | 一键提单编辑 → 附件与视频 → 预览·覆盖层·错误 → 亮色 → 文字 | "#b84e59" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewEmpty.light.text | 一键提单编辑 → 附件与视频 → 预览·空状态 → 亮色 → 文字 | "#7a889c" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| previewStageClickableAfter.base.border | 一键提单编辑 → 附件与视频 → 预览·预览区·Clickable·After → 默认 → 边框 | "1px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |

### 提单记录

#### pages/records/history.json

提单记录 → 历史列表

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| waitingMessage.base.margin | 提单记录 → 历史列表 → 等待提示 → 默认 → 外间距 | "4px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| readyStatus.light.text | 提单记录 → 历史列表 → 等待确认与分析完成状态 → 亮色 → 文字 | "#23734d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| recordStatusStatusFailedStatusExpired.light.text | 提单记录 → 历史列表 → 记录·状态·状态·失败·状态·过期 → 亮色 → 文字 | "#ad3e4a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| topbarSubmissionRecords.base.marginLeft | 提单记录 → 历史列表 → topbar·提单·Records → 默认 → 左外间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| topbarSubmissionRecords.base.padding | 提单记录 → 历史列表 → topbar·提单·Records → 默认 → 内间距 | "0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordDialogSubmissionRecordsHeading.base.paddingRight | 提单记录 → 历史列表 → 记录·弹窗·提单·Records·标题 → 默认 → 右内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordDialogSubmissionRecordsHeading.base.padding | 提单记录 → 历史列表 → 记录·弹窗·提单·Records·标题 → 默认 → 内间距 | "6px 14px 6px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordList.base.padding | 提单记录 → 历史列表 → 记录·列表 → 默认 → 内间距 | "14px 12px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordList.base.gap | 提单记录 → 历史列表 → 记录·列表 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordEmpty.base.gap | 提单记录 → 历史列表 → 记录·空状态 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordItem.base.gap | 提单记录 → 历史列表 → 记录·条目 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordItem.base.padding | 提单记录 → 历史列表 → 记录·条目 → 默认 → 内间距 | "12px 11px 11px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCopy.base.gap | 提单记录 → 历史列表 → 记录·内容 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCopyDiv.base.gap | 提单记录 → 历史列表 → 记录·内容·内容组 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCopyEm.base.padding | 提单记录 → 历史列表 → 记录·内容·状态 → 默认 → 内间距 | "2px 5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCopyEm.base.borderRadius | 提单记录 → 历史列表 → 记录·内容·状态 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordCopyEmStatusAwaitingConfirmation.base.background | 提单记录 → 历史列表 → 记录·内容·状态·状态·等待·确认 → 默认 → 背景 | "color-mix(in srgb,#59c98e 14%,transparent)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordCopyEmStatusAwaitingConfirmation.base.text | 提单记录 → 历史列表 → 记录·内容·状态·状态·等待·确认 → 默认 → 文字 | "#59c98e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| recordHeadingMain.base.gap | 提单记录 → 历史列表 → 记录·标题·主体 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordHeadingIcon.base.border | 提单记录 → 历史列表 → 记录·标题·Icon → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| recordHeadingIcon.base.borderRadius | 提单记录 → 历史列表 → 记录·标题·Icon → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordHeadingMainSpan.base.gap | 提单记录 → 历史列表 → 记录·标题·主体·说明 → 默认 → 内容间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCount.base.padding | 提单记录 → 历史列表 → 记录·数量 → 默认 → 内间距 | "0 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordCount.base.border | 提单记录 → 历史列表 → 记录·数量 → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| recordCount.base.borderRadius | 提单记录 → 历史列表 → 记录·数量 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordItemClickableHover.base.shadow | 提单记录 → 历史列表 → 记录·条目·Clickable·悬停 → 默认 → 阴影 | "0 8px 20px rgba(0,0,0,.14)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| recordStatusMark.base.borderRadius | 提单记录 → 历史列表 → 记录·状态·标志 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordStatusMarkStatusAwaitingConfirmation.base.background | 提单记录 → 历史列表 → 记录·状态·标志·状态·等待·确认 → 默认 → 背景 | "#59c98e" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordTitleRow.base.gap | 提单记录 → 历史列表 → 记录·标题·行 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordSource.base.padding | 提单记录 → 历史列表 → 记录·来源 → 默认 → 内间距 | "4px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordSource.base.border | 提单记录 → 历史列表 → 记录·来源 → 默认 → 边框 | "1px solid var(--df-line-strong)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| recordSource.base.borderRadius | 提单记录 → 历史列表 → 记录·来源 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordMeta.base.gap | 提单记录 → 历史列表 → 记录·Meta → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordMetaSubmissionRecordStatus.base.padding | 提单记录 → 历史列表 → 记录·Meta·提单·记录·状态 → 默认 → 内间距 | "3px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| recordMetaSubmissionRecordStatus.base.borderRadius | 提单记录 → 历史列表 → 记录·Meta·提单·记录·状态 → 默认 → 圆角 | "999px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| recordItemClickableHover.light.background | 提单记录 → 历史列表 → 记录·条目·Clickable·悬停 → 亮色 → 背景 | "rgba(220,230,244,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| recordItemClickableHover.light.borderColor | 提单记录 → 历史列表 → 记录·条目·Clickable·悬停 → 亮色 → 边框颜色 | "rgba(91,121,177,.38)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| recordItemClickableHover.light.shadow | 提单记录 → 历史列表 → 记录·条目·Clickable·悬停 → 亮色 → 阴影 | "0 8px 20px rgba(42,58,89,.14)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| recordSource.light.borderColor | 提单记录 → 历史列表 → 记录·来源 → 亮色 → 边框颜色 | "rgba(110,132,168,.3)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |

### 全屏截图

#### pages/capture/overlay.json

全屏截图 → 截图遮罩

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dialogFields.base.shadow | 全屏截图 → 截图遮罩 → 弹窗·字段组 → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| overlayButton.base.shadow | 全屏截图 → 截图遮罩 → 覆盖层·按钮 → 默认 → 阴影 | "none" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| overlayButtonInputSelectTextareaFocusVisible.base.forcedColors.outline | 全屏截图 → 截图遮罩 → 覆盖层·按钮·输入框·下拉框·多行输入·焦点·可见 → 默认 → 系统高对比 → 焦点轮廓 | "solid 2px Highlight" | CSS 焦点轮廓值；允许语义变量，不允许额外声明或脚本。 / border |
| overlay.base.background | 全屏截图 → 截图遮罩 → 截图遮罩 → 默认 → 背景 | "#0b0e16" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overlay.base.text | 全屏截图 → 截图遮罩 → 截图遮罩 → 默认 → 文字 | "#edf1ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| overlay.base.screenshotControlGloss | 全屏截图 → 截图遮罩 → 截图遮罩 → 默认 → 截图·控件·Gloss | "rgba(255,255,255,.08)" | CSS 截图·控件·Gloss值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.text | 全屏截图 → 截图遮罩 → 表面 → 亮色 → 文字 | "#1e2c40" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| surface.light.screenshotControlGloss | 全屏截图 → 截图遮罩 → 表面 → 亮色 → 截图·控件·Gloss | "rgba(255,255,255,.45)" | CSS 截图·控件·Gloss值；允许语义变量，不允许额外声明或脚本。 / color |
| selection.base.border | 全屏截图 → 截图遮罩 → 选区 → 默认 → 边框 | "2px solid #82a4ff" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| selection.base.shadow | 全屏截图 → 截图遮罩 → 选区 → 默认 → 阴影 | "0 0 0 1px rgba(255,255,255,.75)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| textInput.base.padding | 全屏截图 → 截图遮罩 → 文字·输入框 → 默认 → 内间距 | "0 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| textInput.base.border | 全屏截图 → 截图遮罩 → 文字·输入框 → 默认 → 边框 | "1px solid #465578" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| textInput.base.borderRadius | 全屏截图 → 截图遮罩 → 文字·输入框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| bodyScreenshotActive.base.background | 全屏截图 → 截图遮罩 → 内容区·截图·激活 → 默认 → 背景 | "#0b0e16" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| bodyScreenshotActive.native.background | 全屏截图 → 截图遮罩 → 内容区·截图·激活 → Windows窗口 → 背景 | "#0b0e16" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| bodyScreenshotActiveRoot.native.background | 全屏截图 → 截图遮罩 → 内容区·截图·激活·Root → Windows窗口 → 背景 | "#0b0e16" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overlaySelectionHandle.base.borderColor | 全屏截图 → 截图遮罩 → 覆盖层·选区·手柄 → 默认 → 边框颜色 | "color-mix(in srgb,var(--df-accent) 64%,#172137)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| overlaySelectionHandle.base.background | 全屏截图 → 截图遮罩 → 覆盖层·选区·手柄 → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 68%,white)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/capture/feedback.json

全屏截图 → 消息反馈

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| empty.base.gap | 全屏截图 → 消息反馈 → 空状态 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| emptyB.base.text | 全屏截图 → 消息反馈 → 空状态·主信息 → 默认 → 文字 | "#c7cde0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| emptyB.light.text | 全屏截图 → 消息反馈 → 空状态·主信息 → 亮色 → 文字 | "#3f5068" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hint.base.padding | 全屏截图 → 消息反馈 → 提示 → 默认 → 内间距 | "8px 13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hint.base.border | 全屏截图 → 消息反馈 → 提示 → 默认 → 边框 | "1px solid rgba(158,175,225,.42)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| hint.base.borderRadius | 全屏截图 → 消息反馈 → 提示 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| hint.base.background | 全屏截图 → 消息反馈 → 提示 → 默认 → 背景 | "rgba(25,33,51,.9)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hint.base.text | 全屏截图 → 消息反馈 → 提示 → 默认 → 文字 | "#eef2ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.base.gap | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toast.base.padding | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 内间距 | "10px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toast.base.border | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 边框 | "1px solid rgba(130,161,223,.55)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| toast.base.borderRadius | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| toast.base.background | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 背景 | "rgba(26,35,56,.96)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.base.shadow | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 阴影 | "0 10px 30px #0007" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toast.base.text | 全屏截图 → 消息反馈 → 轻提示 → 默认 → 文字 | "#edf3ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toastSvg.base.text | 全屏截图 → 消息反馈 → 轻提示·图标 → 默认 → 文字 | "#78dfae" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hint.light.borderColor | 全屏截图 → 消息反馈 → 提示 → 亮色 → 边框颜色 | "rgba(97,126,182,.4)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hint.light.background | 全屏截图 → 消息反馈 → 提示 → 亮色 → 背景 | "rgba(250,252,255,.95)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hint.light.text | 全屏截图 → 消息反馈 → 提示 → 亮色 → 文字 | "#29415f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.background | 全屏截图 → 消息反馈 → 轻提示 → 亮色 → 背景 | "rgba(250,252,255,.98)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.borderColor | 全屏截图 → 消息反馈 → 轻提示 → 亮色 → 边框颜色 | "#b7c9e5" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toast.light.text | 全屏截图 → 消息反馈 → 轻提示 → 亮色 → 文字 | "#2e4d82" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| toast.light.shadow | 全屏截图 → 消息反馈 → 轻提示 → 亮色 → 阴影 | "0 10px 30px rgba(43,66,105,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| overlayScreenshotHintScreenshotToast.base.shadow | 全屏截图 → 消息反馈 → 覆盖层·截图·提示·截图·轻提示 → 默认 → 阴影 | "0 14px 34px var(--df-ui-hover-shadow)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| overlayScreenshotHint.base.borderRadius | 全屏截图 → 消息反馈 → 覆盖层·截图·提示 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| overlayScreenshotToast.base.borderRadius | 全屏截图 → 消息反馈 → 覆盖层·截图·轻提示 → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/capture/annotation.json

全屏截图 → 标注

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| toolbarColorInput.base.margin | 全屏截图 → 标注 → 工具栏·颜色·输入框 → 默认 → 外间距 | "0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| color.base.margin | 全屏截图 → 标注 → 颜色 → 默认 → 外间距 | "0 3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| color.base.borderRadius | 全屏截图 → 标注 → 颜色 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| color.base.background | 全屏截图 → 标注 → 颜色 → 默认 → 背景 | "#29334c" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| annotationSubtoolbar.base.gap | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| annotationSubtoolbar.base.padding | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 内间距 | "5px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| annotationSubtoolbar.base.border | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 边框 | "1px solid rgba(143,164,214,.38)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| annotationSubtoolbar.base.borderRadius | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| annotationSubtoolbar.base.background | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 背景 | "rgba(25,32,48,.82)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| annotationSubtoolbar.base.shadow | 全屏截图 → 标注 → 标注·子工具栏 → 默认 → 阴影 | "0 10px 28px rgba(0,0,0,.3)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| colorPalette.base.gap | 全屏截图 → 标注 → 颜色·色板 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| colorPaletteButton.base.border | 全屏截图 → 标注 → 颜色·色板·按钮 → 默认 → 边框 | "2px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| colorPaletteButton.base.shadow | 全屏截图 → 标注 → 颜色·色板·按钮 → 默认 → 阴影 | "0 0 0 1px rgba(255,255,255,.28)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| annotationSwatchSelectionFallback.base.borderColor | 全屏截图 → 标注 → 标注·色块·选区·回退 → 默认 → 边框颜色 | "#fff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| annotationSwatchSelectionFallback.base.shadow | 全屏截图 → 标注 → 标注·色块·选区·回退 → 默认 → 阴影 | "0 0 0 2px rgba(124,140,255,.85),0 0 0 3px rgba(255,255,255,.3)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| widthControl.base.gap | 全屏截图 → 标注 → 宽度·控件 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| widthControlInput.base.accentColor | 全屏截图 → 标注 → 宽度·控件·输入框 → 默认 → 原生控件颜色 | "#8da8ff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| inlineText.base.padding | 全屏截图 → 标注 → 行内·文字 → 默认 → 内间距 | "0 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| inlineTextPlaceholder.base.text | 全屏截图 → 标注 → 行内·文字·Placeholder → 默认 → 文字 | "#93a0ba" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| annotationSubtoolbar.light.borderColor | 全屏截图 → 标注 → 标注·子工具栏 → 亮色 → 边框颜色 | "rgba(101,128,181,.4)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| annotationSubtoolbar.light.background | 全屏截图 → 标注 → 标注·子工具栏 → 亮色 → 背景 | "rgba(247,250,255,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| annotationSubtoolbar.light.shadow | 全屏截图 → 标注 → 标注·子工具栏 → 亮色 → 阴影 | "0 10px 28px rgba(42,62,96,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| inlineTextPlaceholder.light.text | 全屏截图 → 标注 → 行内·文字·Placeholder → 亮色 → 文字 | "#8391a7" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotAnnotationSubtoolbar.base.background | 全屏截图 → 标注 → 覆盖层·截图·标注·子工具栏 → 默认 → 背景 | "rgba(25,32,48,.66)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotAnnotationSubtoolbar.base.borderRadius | 全屏截图 → 标注 → 覆盖层·截图·标注·子工具栏 → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| annotationSwatchSelectionSurface.base.shadow | 全屏截图 → 标注 → 标注·色块·选区·表面 → 默认 → 阴影 | "0 0 0 2px var(--df-accent),0 0 0 3px rgba(255,255,255,.3)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| paletteOption.base.border | 全屏截图 → 标注 → 色板选项 → 默认 → 边框 | "2px solid transparent" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| paletteOption.base.shadow | 全屏截图 → 标注 → 色板选项 → 默认 → 阴影 | "0 0 0 1px rgba(255,255,255,.28),0 2px 6px rgba(4,9,22,.18)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| annotationSwatchSelected.base.borderColor | 全屏截图 → 标注 → 标注·色块·选中 → 默认 → 边框颜色 | "#fff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| annotationSwatchSelected.base.shadow | 全屏截图 → 标注 → 标注·色块·选中 → 默认 → 阴影 | "0 0 0 2px color-mix(in srgb,var(--df-accent) 84%,white),0 0 0 3px rgba(255,255,255,.34)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |

#### pages/capture/toolbar.json

全屏截图 → 截图工具栏

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| toolbarFloat.base.gap | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolbarFloat.base.padding | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 内间距 | "5px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolbarFloat.base.border | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 边框 | "1px solid rgba(143,164,214,.45)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| toolbarFloat.base.borderRadius | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 圆角 | "12px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| toolbarFloat.base.background | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 背景 | "rgba(25,32,48,.94)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toolbarFloat.base.shadow | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 默认 → 阴影 | "0 12px 35px rgba(0,0,0,.38)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toolbarFloatButton.base.gap | 全屏截图 → 截图工具栏 → 工具栏·浮动·按钮 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolbarFloat.light.borderColor | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 亮色 → 边框颜色 | "rgba(101,128,181,.42)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| toolbarFloat.light.background | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 亮色 → 背景 | "rgba(247,250,255,.78)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| toolbarFloat.light.shadow | 全屏截图 → 截图工具栏 → 工具栏·浮动 → 亮色 → 阴影 | "0 12px 35px rgba(42,62,96,.2)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toolbarStack.base.gap | 全屏截图 → 截图工具栏 → 工具栏·堆叠 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| toolbarMainRow.base.gap | 全屏截图 → 截图工具栏 → 工具栏·主体·行 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| overlayScreenshotToolbarFloat.base.background | 全屏截图 → 截图工具栏 → 覆盖层·截图·工具栏·浮动 → 默认 → 背景 | "rgba(25,32,48,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotToolbarFloat.base.borderRadius | 全屏截图 → 截图工具栏 → 覆盖层·截图·工具栏·浮动 → 默认 → 圆角 | "13px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| pathControl.base.gap | 全屏截图 → 截图工具栏 → 路径·控件 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pathButton.base.mediumWindow.paddingInline | 全屏截图 → 截图工具栏 → 路径·按钮 → 默认 → 中等窗口 → 横向内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| captureToolbarFloat.base.shadow | 全屏截图 → 截图工具栏 → 截图·工具栏·浮动 → 默认 → 阴影 | "0 18px 48px rgba(0,0,0,.38),0 1px 0 rgba(255,255,255,.04) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| toolbarFloatButtonActive.base.shadow | 全屏截图 → 截图工具栏 → 工具栏·浮动·按钮·激活 → 默认 → 阴影 | "inset 0 -2px 0 var(--df-accent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| quickSubmit.base.gap | 全屏截图 → 截图工具栏 → 快捷·提交 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| quickSubmit.base.padding | 全屏截图 → 截图工具栏 → 快捷·提交 → 默认 → 内间距 | "5px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/capture/history.json

全屏截图 → 历史列表

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| historyPanel.base.gap | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyPanel.base.padding | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyPanel.base.border | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 边框 | "1px solid rgba(143,164,214,.45)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| historyPanel.base.borderRadius | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 圆角 | "14px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyPanel.base.background | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 背景 | "rgba(20,27,42,.86)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyPanel.base.shadow | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 阴影 | "0 16px 42px rgba(0,0,0,.36)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| historyPanel.base.text | 全屏截图 → 历史列表 → 历史·面板 → 默认 → 文字 | "#e5eaff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyPanelCollapsed.base.padding | 全屏截图 → 历史列表 → 历史·面板·收起 → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyPanelCollapsed.base.borderRadius | 全屏截图 → 历史列表 → 历史·面板·收起 → 默认 → 圆角 | "11px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyHeading.base.gap | 全屏截图 → 历史列表 → 历史·标题 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeading.base.padding | 全屏截图 → 历史列表 → 历史·标题 → 默认 → 内间距 | "3px 3px 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeading.base.borderBottom | 全屏截图 → 历史列表 → 历史·标题 → 默认 → 下边框 | "1px solid rgba(143,164,214,.2)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| historyHeadingDiv.base.gap | 全屏截图 → 历史列表 → 历史·标题·内容组 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeadingSvg.base.text | 全屏截图 → 历史列表 → 历史·标题·图标 → 默认 → 文字 | "#a9baff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingSpan.base.marginTop | 全屏截图 → 历史列表 → 历史·标题·说明 → 默认 → 上外间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeadingSpan.base.text | 全屏截图 → 历史列表 → 历史·标题·说明 → 默认 → 文字 | "#8996b1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyActions.base.gap | 全屏截图 → 历史列表 → 历史·Actions → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeadingEm.base.padding | 全屏截图 → 历史列表 → 历史·标题·状态 → 默认 → 内间距 | "3px 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeadingEm.base.border | 全屏截图 → 历史列表 → 历史·标题·状态 → 默认 → 边框 | "1px solid rgba(143,164,214,.32)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| historyHeadingEm.base.borderRadius | 全屏截图 → 历史列表 → 历史·标题·状态 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyHeadingEm.base.text | 全屏截图 → 历史列表 → 历史·标题·状态 → 默认 → 文字 | "#aebcff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyActionsButton.base.text | 全屏截图 → 历史列表 → 历史·Actions·按钮 → 默认 → 文字 | "#a9baff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyActionsButtonHover.base.background | 全屏截图 → 历史列表 → 历史·Actions·按钮·悬停 → 默认 → 背景 | "rgba(92,119,184,.42)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyActionsButtonHover.base.text | 全屏截图 → 历史列表 → 历史·Actions·按钮·悬停 → 默认 → 文字 | "#dce5ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyList.base.gap | 全屏截图 → 历史列表 → 历史·列表 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyList.base.padding | 全屏截图 → 历史列表 → 历史·列表 → 默认 → 内间距 | "1px 2px 2px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyItem.base.gap | 全屏截图 → 历史列表 → 历史·条目 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyItem.base.padding | 全屏截图 → 历史列表 → 历史·条目 → 默认 → 内间距 | "8px 38px 8px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyItem.base.border | 全屏截图 → 历史列表 → 历史·条目 → 默认 → 边框 | "1px solid rgba(108,128,179,.27)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItem.base.borderRadius | 全屏截图 → 历史列表 → 历史·条目 → 默认 → 圆角 | "9px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyItem.base.background | 全屏截图 → 历史列表 → 历史·条目 → 默认 → 背景 | "rgba(31,41,63,.7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyItemHover.base.borderColor | 全屏截图 → 历史列表 → 历史·条目·悬停 → 默认 → 边框颜色 | "rgba(129,157,228,.65)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItemHover.base.background | 全屏截图 → 历史列表 → 历史·条目·悬停 → 默认 → 背景 | "rgba(52,68,103,.82)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyItemActive.base.borderColor | 全屏截图 → 历史列表 → 历史·条目·激活 → 默认 → 边框颜色 | "#83a5ff" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItemActive.base.background | 全屏截图 → 历史列表 → 历史·条目·激活 → 默认 → 背景 | "rgba(62,80,126,.86)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyItemActive.base.shadow | 全屏截图 → 历史列表 → 历史·条目·激活 → 默认 → 阴影 | "0 0 0 1px rgba(131,165,255,.2)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| historyThumb.base.borderRadius | 全屏截图 → 历史列表 → 历史·滑块 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyThumb.base.background | 全屏截图 → 历史列表 → 历史·滑块 → 默认 → 背景 | "#101622" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyThumb.base.text | 全屏截图 → 历史列表 → 历史·滑块 → 默认 → 文字 | "#8091cf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopy.base.gap | 全屏截图 → 历史列表 → 历史·内容 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyCopy.base.paddingTop | 全屏截图 → 历史列表 → 历史·内容 → 默认 → 上内间距 | "2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyCopy.base.padding | 全屏截图 → 历史列表 → 历史·内容 → 默认 → 内间距 | "0 2px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyCopyB.base.text | 全屏截图 → 历史列表 → 历史·内容·主信息 → 默认 → 文字 | "#e8ecfb" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySpan.base.text | 全屏截图 → 历史列表 → 历史·内容·说明 → 默认 → 文字 | "#9ba8c2" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySmall.base.text | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 默认 → 文字 | "#77dca9" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySmall.base.padding | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 默认 → 内间距 | "2px 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyCopySmall.base.border | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 默认 → 边框 | "1px solid rgba(119,220,169,.22)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| historyCopySmall.base.borderRadius | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 默认 → 圆角 | "5px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyCopySmall.base.background | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 默认 → 背景 | "rgba(52,129,100,.2)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyEmpty.base.gap | 全屏截图 → 历史列表 → 历史·空状态 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyEmpty.base.text | 全屏截图 → 历史列表 → 历史·空状态 → 默认 → 文字 | "#8491ad" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyEmptySvg.base.text | 全屏截图 → 历史列表 → 历史·空状态·图标 → 默认 → 文字 | "#8091cf" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyPanel.light.borderColor | 全屏截图 → 历史列表 → 历史·面板 → 亮色 → 边框颜色 | "rgba(101,128,181,.42)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyPanel.light.background | 全屏截图 → 历史列表 → 历史·面板 → 亮色 → 背景 | "rgba(247,250,255,.72)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyPanel.light.shadow | 全屏截图 → 历史列表 → 历史·面板 → 亮色 → 阴影 | "0 16px 42px rgba(42,62,96,.2)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| historyPanel.light.text | 全屏截图 → 历史列表 → 历史·面板 → 亮色 → 文字 | "#2e405b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeading.light.borderColor | 全屏截图 → 历史列表 → 历史·标题 → 亮色 → 边框颜色 | "rgba(101,128,181,.22)" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyHeading.light.borderBottomColor | 全屏截图 → 历史列表 → 历史·标题 → 亮色 → 下边框颜色 | "#b8c8dc" | CSS 下边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyHeading.light.background | 全屏截图 → 历史列表 → 历史·标题 → 亮色 → 背景 | "rgba(255,255,255,.18)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingSvg.light.text | 全屏截图 → 历史列表 → 历史·标题·图标 → 亮色 → 文字 | "#3f65a0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingSpan.light.text | 全屏截图 → 历史列表 → 历史·标题·说明 → 亮色 → 文字 | "#526984" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingEm.light.borderColor | 全屏截图 → 历史列表 → 历史·标题·状态 → 亮色 → 边框颜色 | "#9eb4d2" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyHeadingEm.light.text | 全屏截图 → 历史列表 → 历史·标题·状态 → 亮色 → 文字 | "#2d568d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingEm.light.padding | 全屏截图 → 历史列表 → 历史·标题·状态 → 亮色 → 内间距 | "4px 7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyHeadingEm.light.background | 全屏截图 → 历史列表 → 历史·标题·状态 → 亮色 → 背景 | "#e7eef8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyHeadingEm.light.shadow | 全屏截图 → 历史列表 → 历史·标题·状态 → 亮色 → 阴影 | "0 1px 2px rgba(50,78,119,.12)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| historyItem.light.borderColor | 全屏截图 → 历史列表 → 历史·条目 → 亮色 → 边框颜色 | "#d0dbea" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItem.light.background | 全屏截图 → 历史列表 → 历史·条目 → 亮色 → 背景 | "rgba(235,241,250,.88)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyItemHover.light.borderColor | 全屏截图 → 历史列表 → 历史·条目·悬停 → 亮色 → 边框颜色 | "#99afd5" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItemHover.light.background | 全屏截图 → 历史列表 → 历史·条目·悬停 → 亮色 → 背景 | "#e2ebf8" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyItemActive.light.borderColor | 全屏截图 → 历史列表 → 历史·条目·激活 → 亮色 → 边框颜色 | "#7193cf" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyItemActive.light.background | 全屏截图 → 历史列表 → 历史·条目·激活 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 13%,white)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyThumb.light.background | 全屏截图 → 历史列表 → 历史·滑块 → 亮色 → 背景 | "#e5ebf4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyThumb.light.text | 全屏截图 → 历史列表 → 历史·滑块 → 亮色 → 文字 | "#7090c8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySpan.light.text | 全屏截图 → 历史列表 → 历史·内容·说明 → 亮色 → 文字 | "#718198" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySmall.light.text | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 亮色 → 文字 | "#2e8f6d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyCopySmall.light.borderColor | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 亮色 → 边框颜色 | "#b8e2d1" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| historyCopySmall.light.background | 全屏截图 → 历史列表 → 历史·内容·辅助信息 → 亮色 → 背景 | "#e5f4ed" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| historyEmpty.light.text | 全屏截图 → 历史列表 → 历史·空状态 → 亮色 → 文字 | "#728198" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| historyEmptySvg.light.text | 全屏截图 → 历史列表 → 历史·空状态·图标 → 亮色 → 文字 | "#7090c8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotHistoryPanel.base.background | 全屏截图 → 历史列表 → 覆盖层·截图·历史·面板 → 默认 → 背景 | "rgba(20,27,42,.62)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotHistoryPanel.base.borderRadius | 全屏截图 → 历史列表 → 覆盖层·截图·历史·面板 → 默认 → 圆角 | "16px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| historyHeadingB.light.text | 全屏截图 → 历史列表 → 历史·标题·主信息 → 亮色 → 文字 | "#203653" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| overlayScreenshotHistoryItemActive.base.shadow | 全屏截图 → 历史列表 → 覆盖层·截图·历史·条目·激活 → 默认 → 阴影 | "0 0 0 1px color-mix(in srgb,var(--df-accent) 20%,transparent)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| floatingPanels.base.shadow | 全屏截图 → 历史列表 → 历史与标注浮层 → 默认 → 阴影 | "0 18px 46px var(--df-ui-hover-shadow),inset 0 1px 0 var(--df-screenshot-control-gloss)" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| floatingPanelGloss.base.border | 全屏截图 → 历史列表 → 浮层高光 → 默认 → 边框 | "1px solid var(--df-screenshot-control-gloss)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |

### 剪贴板历史

#### pages/clipboard/workspace.json

剪贴板历史 → 页面布局

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| clipboardPopupDialogShellSettingsPage.base.padding | 剪贴板历史 → 页面布局 → 剪贴板·Popup·弹窗·窗口·设置·Page → 默认 → 内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| popupAppearance.base.gap | 剪贴板历史 → 页面布局 → 剪贴板外观区 → 默认 → 内容间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| popupGroup.base.paddingInline | 剪贴板历史 → 页面布局 → 剪贴板设置分组 → 默认 → 横向内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| popupSetting.base.gap | 剪贴板历史 → 页面布局 → 剪贴板设置项 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| popupSetting.base.paddingBlock | 剪贴板历史 → 页面布局 → 剪贴板设置项 → 默认 → 纵向内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipboardView.base.padding | 剪贴板历史 → 页面布局 → 剪贴板·Popup·剪贴板·View → 默认 → 内间距 | "10px 18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipboardView.base.columnGap | 剪贴板历史 → 页面布局 → 剪贴板·Popup·剪贴板·View → 默认 → 列间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipboardView.base.rowGap | 剪贴板历史 → 页面布局 → 剪贴板·Popup·剪贴板·View → 默认 → 行间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipboardView.base.paddingBottom | 剪贴板历史 → 页面布局 → 剪贴板·Popup·剪贴板·View → 默认 → 下内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipGrid.base.gap | 剪贴板历史 → 页面布局 → 剪贴板·Popup·片段·网格 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardPopupClipCard.base.padding | 剪贴板历史 → 页面布局 → 剪贴板·Popup·片段·Card → 默认 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardHeading.base.gap | 剪贴板历史 → 页面布局 → 剪贴板·标题 → 默认 → 内容间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardHeading.base.marginBottom | 剪贴板历史 → 页面布局 → 剪贴板·标题 → 默认 → 下外间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardSummary.base.gap | 剪贴板历史 → 页面布局 → 剪贴板·摘要 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardSummary.base.text | 剪贴板历史 → 页面布局 → 剪贴板·摘要 → 默认 → 文字 | "#8d98b3" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipGrid.base.gap | 剪贴板历史 → 页面布局 → 片段·网格 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipGrid.base.padding | 剪贴板历史 → 页面布局 → 片段·网格 → 默认 → 内间距 | "1px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipCard.base.gap | 剪贴板历史 → 页面布局 → 片段·Card → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipCard.base.padding | 剪贴板历史 → 页面布局 → 片段·Card → 默认 → 内间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipCardMeta.base.gap | 剪贴板历史 → 页面布局 → 片段·Card·Meta → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipCardMetaSpan.base.gap | 剪贴板历史 → 页面布局 → 片段·Card·Meta·说明 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipCardMetaSmall.base.text | 剪贴板历史 → 页面布局 → 片段·Card·Meta·辅助信息 → 默认 → 文字 | "#77839f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipTypeIcon.base.borderRadius | 剪贴板历史 → 页面布局 → 片段·Type·Icon → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| clipTypeIcon.base.background | 剪贴板历史 → 页面布局 → 片段·Type·Icon → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 14%,#2a3150)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| clipTypeIcon.base.text | 剪贴板历史 → 页面布局 → 片段·Type·Icon → 默认 → 文字 | "#a8b1ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipPreview.base.borderRadius | 剪贴板历史 → 页面布局 → 片段·预览 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| clipPreview.base.background | 剪贴板历史 → 页面布局 → 片段·预览 → 默认 → 背景 | "#101522" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| clipPreview.base.text | 剪贴板历史 → 页面布局 → 片段·预览 → 默认 → 文字 | "#7d8bd0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| imageClipClipCardMeta.base.padding | 剪贴板历史 → 页面布局 → 图片·片段·片段·Card·Meta → 默认 → 内间距 | "0 36px 0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipTypeIcon.light.background | 剪贴板历史 → 页面布局 → 片段·Type·Icon → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 12%,#edf1f7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| clipTypeIcon.light.text | 剪贴板历史 → 页面布局 → 片段·Type·Icon → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipCardMetaSmall.light.text | 剪贴板历史 → 页面布局 → 片段·Card·Meta·辅助信息 → 亮色 → 文字 | "#7d8ba0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipPreview.light.text | 剪贴板历史 → 页面布局 → 片段·预览 → 亮色 → 文字 | "#7690c8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| clipPreviewImg.base.borderRadius | 剪贴板历史 → 页面布局 → 片段·预览·图片 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| textClipClipCardMeta.base.paddingRight | 剪贴板历史 → 页面布局 → 文字·片段·片段·Card·Meta → 默认 → 右内间距 | "40px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| textClipClipCardMetaSpan.base.gap | 剪贴板历史 → 页面布局 → 文字·片段·片段·Card·Meta·说明 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| imageClipDescription.base.padding | 剪贴板历史 → 页面布局 → 图片·片段·Description → 默认 → 内间距 | "0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| imageClipDescriptionSpan.base.gap | 剪贴板历史 → 页面布局 → 图片·片段·Description·说明 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| imageClipClipPreview.base.borderRadius | 剪贴板历史 → 页面布局 → 图片·片段·片段·预览 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/clipboard/history.json

剪贴板历史 → 历史列表

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| clipboardPopupClipboardListHead.base.margin | 剪贴板历史 → 历史列表 → 剪贴板·Popup·剪贴板·列表·Head → 默认 → 外间距 | "0 2px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardListHead.base.margin | 剪贴板历史 → 历史列表 → 剪贴板·列表·Head → 默认 → 外间距 | "18px 2px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| clipboardListHead.base.text | 剪贴板历史 → 历史列表 → 剪贴板·列表·Head → 默认 → 文字 | "#b7bfd5" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

### 安装测试包

#### pages/packages/release.json

安装测试包 → 测试包

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| card.base.marginTop | 安装测试包 → 测试包 → 卡片 → 默认 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| card.base.padding | 安装测试包 → 测试包 → 卡片 → 默认 → 内间距 | "12px 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| heading.base.gap | 安装测试包 → 测试包 → 标题区 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| icon.base.borderRadius | 安装测试包 → 测试包 → 图标 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| filters.base.gap | 安装测试包 → 测试包 → filters → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| filters.base.marginTop | 安装测试包 → 测试包 → filters → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| filtersLabel.base.gap | 安装测试包 → 测试包 → filters·标签 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| filtersSelect.base.padding | 安装测试包 → 测试包 → filters·下拉框 → 默认 → 内间距 | "5px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| filtersSelect.base.border | 安装测试包 → 测试包 → filters·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| latest.base.gap | 安装测试包 → 测试包 → latest → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| latest.base.marginTop | 安装测试包 → 测试包 → latest → 默认 → 上外间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| latestCopy.base.gap | 安装测试包 → 测试包 → latest·内容 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tag.base.padding | 安装测试包 → 测试包 → tag → 默认 → 内间距 | "3px 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| tag.base.border | 安装测试包 → 测试包 → tag → 默认 → 边框 | "1px solid var(--df-ui-accent-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| tag.base.borderRadius | 安装测试包 → 测试包 → tag → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| details.base.marginTop | 安装测试包 → 测试包 → details → 默认 → 上外间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| detailsDiv.base.gap | 安装测试包 → 测试包 → details·内容组 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| detailsDiv.base.marginTop | 安装测试包 → 测试包 → details·内容组 → 默认 → 上外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| detailsDiv.base.padding | 安装测试包 → 测试包 → details·内容组 → 默认 → 内间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| detailsDiv.base.border | 安装测试包 → 测试包 → details·内容组 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| detailsDiv.base.borderRadius | 安装测试包 → 测试包 → details·内容组 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| detailsP.base.margin | 安装测试包 → 测试包 → details·说明段落 → 默认 → 外间距 | "4px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actions.base.gap | 安装测试包 → 测试包 → 操作按钮 → 默认 → 内容间距 | "9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actions.base.marginTop | 安装测试包 → 测试包 → 操作按钮 → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| actionsButton.base.paddingBlock | 安装测试包 → 测试包 → 操作按钮·按钮 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hint.base.margin | 安装测试包 → 测试包 → 提示 → 默认 → 外间距 | "7px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| error.base.margin | 安装测试包 → 测试包 → 错误 → 默认 → 外间距 | "10px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| error.base.padding | 安装测试包 → 测试包 → 错误 → 默认 → 内间距 | "8px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| error.base.border | 安装测试包 → 测试包 → 错误 → 默认 → 边框 | "1px solid var(--df-ui-danger-icon)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| error.base.borderRadius | 安装测试包 → 测试包 → 错误 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| empty.base.gap | 安装测试包 → 测试包 → 空状态 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| empty.base.padding | 安装测试包 → 测试包 → 空状态 → 默认 → 内间距 | "14px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| status.base.marginTop | 安装测试包 → 测试包 → 状态 → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| statusP.base.gap | 安装测试包 → 测试包 → 状态·说明段落 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| statusProgress.base.margin | 安装测试包 → 测试包 → 状态·Progress → 默认 → 外间距 | "8px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| folder.base.gap | 安装测试包 → 测试包 → 文件夹 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| folder.base.marginTop | 安装测试包 → 测试包 → 文件夹 → 默认 → 上外间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| folder.base.padding | 安装测试包 → 测试包 → 文件夹 → 默认 → 内间距 | "4px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyToggle.base.gap | 安装测试包 → 测试包 → 历史·开关 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyToggle.base.marginTop | 安装测试包 → 测试包 → 历史·开关 → 默认 → 上外间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyToggle.base.padding | 安装测试包 → 测试包 → 历史·开关 → 默认 → 内间距 | "8px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| history.base.gap | 安装测试包 → 测试包 → 历史列表 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| history.base.margin | 安装测试包 → 测试包 → 历史列表 → 默认 → 外间距 | "8px 0 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyButton.base.gap | 安装测试包 → 测试包 → 历史·按钮 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyButton.base.padding | 安装测试包 → 测试包 → 历史·按钮 → 默认 → 内间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| historyButton.base.compactCard.gap | 安装测试包 → 测试包 → 历史·按钮 → 默认 → 紧凑卡片 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/packages/token.json

安装测试包 → 访问令牌

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| releaseTokenEditor.base.gap | 安装测试包 → 访问令牌 → 测试包·令牌·Editor → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| releaseTokenInput.base.gap | 安装测试包 → 访问令牌 → 测试包·令牌·输入框 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| releaseTokenInputInput.base.padding | 安装测试包 → 访问令牌 → 测试包·令牌·输入框·输入框 → 默认 → 内间距 | "8px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| releaseTokenInputInput.base.border | 安装测试包 → 访问令牌 → 测试包·令牌·输入框·输入框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| releaseTokenActions.base.gap | 安装测试包 → 访问令牌 → 测试包·令牌·Actions → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| releaseTokenActionsButton.base.paddingBlock | 安装测试包 → 访问令牌 → 测试包·令牌·Actions·按钮 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

### 设置

#### pages/settings/appearance.json

设置 → 外观与文字

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| sceneThemeSettingSceneThemeOptions.base.gap | 设置 → 外观与文字 → 场景扩展·主题·设置·Scene·主题·Options → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sceneThemeOption.base.padding | 设置 → 外观与文字 → 场景扩展·主题·选项 → 默认 → 内间距 | "6px var(--df-button-padding-inline)" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sceneThemeSwatch.base.borderRadius | 设置 → 外观与文字 → 场景扩展·主题·色块 → 默认 → 圆角 | "4px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| sceneThemeSwatch.base.border | 设置 → 外观与文字 → 场景扩展·主题·色块 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| sceneThemeSetting.base.narrowWindow.gap | 设置 → 外观与文字 → 场景扩展·主题·设置 → 默认 → 窄窗口 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCard.light.background | 设置 → 外观与文字 → hotkey·Card → 亮色 → 背景 | "#e9edf4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCard.light.borderColor | 设置 → 外观与文字 → hotkey·Card → 亮色 → 边框颜色 | "#d3dbe8" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCard.light.text | 设置 → 外观与文字 → hotkey·Card → 亮色 → 文字 | "#6e7c92" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.text | 设置 → 外观与文字 → hotkey·Card·按键 → 亮色 → 文字 | "#4966a1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.background | 设置 → 外观与文字 → hotkey·Card·按键 → 亮色 → 背景 | "#dce5f5" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.borderColor | 设置 → 外观与文字 → hotkey·Card·按键 → 亮色 → 边框颜色 | "#c7d4e9" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| category.light.borderColor | 设置 → 外观与文字 → 类别 → 亮色 → 边框颜色 | "#e3e7ee" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| categorySvg.light.background | 设置 → 外观与文字 → 类别·图标 → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| categorySvg.light.text | 设置 → 外观与文字 → 类别·图标 → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| settingRow.light.borderColor | 设置 → 外观与文字 → 设置·行 → 亮色 → 边框颜色 | "#e3e7ee" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| settingRowInputTypeCheckbox.light.accentColor | 设置 → 外观与文字 → 设置·行·输入框·Type·Checkbox → 亮色 → 原生控件颜色 | "#5f7fc6" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| themeOption.base.gap | 设置 → 外观与文字 → 主题·选项 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeOption.base.paddingBlock | 设置 → 外观与文字 → 主题·选项 → 默认 → 纵向内间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControl.base.gap | 设置 → 外观与文字 → 字体·设置·控件 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlInputTypeNumber.base.padding | 设置 → 外观与文字 → 字体·设置·控件·输入框·Type·Number → 默认 → 内间距 | "5px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlInputTypeNumber.base.border | 设置 → 外观与文字 → 字体·设置·控件·输入框·Type·Number → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| fontSettingControlInputTypeNumber.base.borderRadius | 设置 → 外观与文字 → 字体·设置·控件·输入框·Type·Number → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| fontSettingControlLabel.base.gap | 设置 → 外观与文字 → 字体·设置·控件·标签 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlLabel.base.text | 设置 → 外观与文字 → 字体·设置·控件·标签 → 默认 → 文字 | "#8793aa" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| fontSettingControlLabelInputTypeCheckbox.base.accentColor | 设置 → 外观与文字 → 字体·设置·控件·标签·输入框·Type·Checkbox → 默认 → 原生控件颜色 | "#7e8aff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| navLabel.light.text | 设置 → 外观与文字 → 导航·标签 → 亮色 → 文字 | "#2f4058" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| categoryTabs.light.background | 设置 → 外观与文字 → 类别·Tabs → 亮色 → 背景 | "#edf1f6" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureInputPlaceholder.light.text | 设置 → 外观与文字 → hotkey·Capture·输入框·Placeholder → 亮色 → 文字 | "#8b98aa" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButton.light.borderColor | 设置 → 外观与文字 → hotkey·Capture·Actions·按钮 → 亮色 → 边框颜色 | "#c7d3e4" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButton.light.text | 设置 → 外观与文字 → hotkey·Capture·Actions·按钮 → 亮色 → 文字 | "#6f809b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.light.borderColor | 设置 → 外观与文字 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 边框颜色 | "#8da7d7" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButtonHover.light.background | 设置 → 外观与文字 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 背景 | "#e4ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.light.text | 设置 → 外观与文字 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 文字 | "#3e5e96" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowCategorySvg.light.background | 设置 → 外观与文字 → 窗口·类别·图标 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 12%,#edf1f7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

#### pages/settings/zentao.json

设置 → 禅道配置

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| zentaoAccountStatus.base.gap | 设置 → 禅道配置 → 禅道·账号·状态 → 默认 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoAccountStatus.base.padding | 设置 → 禅道配置 → 禅道·账号·状态 → 默认 → 内间距 | "0 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoAccountName.base.text | 设置 → 禅道配置 → 禅道·账号·名称 → 默认 → 文字 | "#c7cee0" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoAccountState.base.gap | 设置 → 禅道配置 → 禅道·账号·状态 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoAccountStatusOnlineZentaoAccountState.base.text | 设置 → 禅道配置 → 禅道·账号·状态·在线·禅道·账号·状态 → 默认 → 文字 | "#59c98e" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoAccountStatusExpiredZentaoAccountState.base.text | 设置 → 禅道配置 → 禅道·账号·状态·过期·禅道·账号·状态 → 默认 → 文字 | "#ef858d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoPasswordControlZentaoInput.base.paddingRight | 设置 → 禅道配置 → 禅道·Password·控件·禅道·输入框 → 默认 → 右内间距 | "40px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoConfigFooter.base.gap | 设置 → 禅道配置 → 禅道·Config·底部操作 → 默认 → 内容间距 | "18px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoStatusSuccess.base.text | 设置 → 禅道配置 → 禅道·状态·成功 → 默认 → 文字 | "#62d39a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoStatusError.base.text | 设置 → 禅道配置 → 禅道·状态·错误 → 默认 → 文字 | "#f08b91" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoActions.base.gap | 设置 → 禅道配置 → 禅道·Actions → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| zentaoStatusSuccess.light.text | 设置 → 禅道配置 → 禅道·状态·成功 → 亮色 → 文字 | "#29865f" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoStatusError.light.text | 设置 → 禅道配置 → 禅道·状态·错误 → 亮色 → 文字 | "#bc4e58" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| zentaoCategoryToggleFocusVisible.base.borderRadius | 设置 → 禅道配置 → 禅道·类别·开关·焦点·可见 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |

#### pages/settings/preferences.json

设置 → 偏好设置

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| hotkeyCard.base.margin | 设置 → 偏好设置 → hotkey·Card → 默认 → 外间距 | "24px 4px 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCard.base.padding | 设置 → 偏好设置 → hotkey·Card → 默认 → 内间距 | "12px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCard.base.border | 设置 → 偏好设置 → hotkey·Card → 默认 → 边框 | "1px solid #2a3249" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCard.base.borderRadius | 设置 → 偏好设置 → hotkey·Card → 默认 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| hotkeyCard.base.text | 设置 → 偏好设置 → hotkey·Card → 默认 → 文字 | "#8994ae" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.base.marginTop | 设置 → 偏好设置 → hotkey·Card·按键 → 默认 → 上外间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCardKbd.base.text | 设置 → 偏好设置 → hotkey·Card·按键 → 默认 → 文字 | "#c5ccf4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| layout.base.gap | 设置 → 偏好设置 → 布局 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| group.base.padding | 设置 → 偏好设置 → 组 → 默认 → 内间距 | "0 17px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| category.base.gap | 设置 → 偏好设置 → 类别 → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| category.base.padding | 设置 → 偏好设置 → 类别 → 默认 → 内间距 | "14px 0 11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| category.base.borderBottom | 设置 → 偏好设置 → 类别 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| categorySvg.base.padding | 设置 → 偏好设置 → 类别·图标 → 默认 → 内间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categorySvg.base.borderRadius | 设置 → 偏好设置 → 类别·图标 → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| categorySvg.base.background | 设置 → 偏好设置 → 类别·图标 → 默认 → 背景 | "#252c44" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| categorySvg.base.text | 设置 → 偏好设置 → 类别·图标 → 默认 → 文字 | "#9da8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| categoryDiv.base.gap | 设置 → 偏好设置 → 类别·内容组 → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categorySpan.base.text | 设置 → 偏好设置 → 类别·说明 → 默认 → 文字 | "#75809a" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| title.base.padding | 设置 → 偏好设置 → 标题 → 默认 → 内间距 | "13px 0 4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRow.base.gap | 设置 → 偏好设置 → 设置·行 → 默认 → 内容间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRow.base.padding | 设置 → 偏好设置 → 设置·行 → 默认 → 内间距 | "15px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRow.base.borderBottom | 设置 → 偏好设置 → 设置·行 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| settingRowDiv.base.gap | 设置 → 偏好设置 → 设置·行·内容组 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRowInputTypeCheckbox.base.accentColor | 设置 → 偏好设置 → 设置·行·输入框·Type·Checkbox → 默认 → 原生控件颜色 | "#7e8aff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| settingRowSelect.base.padding | 设置 → 偏好设置 → 设置·行·下拉框 → 默认 → 内间距 | "7px 9px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRowSelect.base.border | 设置 → 偏好设置 → 设置·行·下拉框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| settingRowSelect.base.borderRadius | 设置 → 偏好设置 → 设置·行·下拉框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| aboutCard.base.gap | 设置 → 偏好设置 → about·Card → 默认 → 内容间距 | "11px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aboutCard.base.padding | 设置 → 偏好设置 → about·Card → 默认 → 内间距 | "16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aboutCard.base.marginTop | 设置 → 偏好设置 → about·Card → 默认 → 上外间距 | "15px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aboutCardDivPositionedContent.base.gap | 设置 → 偏好设置 → about·Card·内容组·Positioned·内容 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| navLabel.base.margin | 设置 → 偏好设置 → 导航·标签 → 默认 → 外间距 | "0 11px 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| navLabel.base.text | 设置 → 偏好设置 → 导航·标签 → 默认 → 文字 | "#e9edff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| navList.base.gap | 设置 → 偏好设置 → 导航·列表 → 默认 → 内容间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| sidebarPrimaryNavSettingsNavItem.base.paddingBlock | 设置 → 偏好设置 → 侧栏·Primary·导航·设置·导航·条目 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categoryTabs.base.gap | 设置 → 偏好设置 → 类别·Tabs → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categoryTabs.base.margin | 设置 → 偏好设置 → 类别·Tabs → 默认 → 外间距 | "18px 0 14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categoryTabs.base.padding | 设置 → 偏好设置 → 类别·Tabs → 默认 → 内间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| categoryTabs.base.border | 设置 → 偏好设置 → 类别·Tabs → 默认 → 边框 | "1px solid var(--df-ui-border-subtle)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| categoryTabs.base.borderRadius | 设置 → 偏好设置 → 类别·Tabs → 默认 → 圆角 | "8px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| categoryTabsButton.base.paddingBlock | 设置 → 偏好设置 → 类别·Tabs·按钮 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingRowHotkeyCapture.base.gap | 设置 → 偏好设置 → 设置·行·Hotkey·Capture → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCaptureActions.base.gap | 设置 → 偏好设置 → hotkey·Capture·Actions → 默认 → 内容间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCaptureActionsButton.base.border | 设置 → 偏好设置 → hotkey·Capture·Actions·按钮 → 默认 → 边框 | "1px solid #3a4563" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButton.base.text | 设置 → 偏好设置 → hotkey·Capture·Actions·按钮 → 默认 → 文字 | "#9aa7c4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.base.borderColor | 设置 → 偏好设置 → hotkey·Capture·Actions·按钮·悬停 → 默认 → 边框颜色 | "#8295e8" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButtonHover.base.background | 设置 → 偏好设置 → hotkey·Capture·Actions·按钮·悬停 → 默认 → 背景 | "#2b3555" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.base.text | 设置 → 偏好设置 → hotkey·Capture·Actions·按钮·悬停 → 默认 → 文字 | "#edf1ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| appShellSettingsCategoryTabs.native.background | 设置 → 偏好设置 → 应用·窗口·设置·类别·Tabs → Windows窗口 → 背景 | "rgba(20,25,37,var(--df-native-panel-alpha,.36))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| pageSettingsGroup.base.largeWindow.paddingInline | 设置 → 偏好设置 → 页面·设置·组 → 默认 → 宽窗口 → 横向内间距 | "20px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsGroup.base.expandedWindow.paddingInline | 设置 → 偏好设置 → 页面·设置·组 → 默认 → 展开窗口 → 横向内间距 | "24px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsCategory.base.largeWindow.padding | 设置 → 偏好设置 → 页面·设置·类别 → 默认 → 宽窗口 → 内间距 | "17px 0 13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsCategory.base.expandedWindow.padding | 设置 → 偏好设置 → 页面·设置·类别 → 默认 → 展开窗口 → 内间距 | "20px 0 16px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsCategory.base.gap | 设置 → 偏好设置 → 页面·设置·类别 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsCategory.base.padding | 设置 → 偏好设置 → 页面·设置·类别 → 默认 → 内间距 | "8px 0 6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingRow.base.largeWindow.padding | 设置 → 偏好设置 → 页面·设置·行 → 默认 → 宽窗口 → 内间距 | "18px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingRow.base.expandedWindow.padding | 设置 → 偏好设置 → 页面·设置·行 → 默认 → 展开窗口 → 内间距 | "22px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| settingsCategorySvg.base.background | 设置 → 偏好设置 → 设置·类别·图标 → 默认 → 背景 | "color-mix(in srgb,var(--df-accent) 14%,#252c44)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| categorySvg.base.shadow | 设置 → 偏好设置 → 类别·图标 → 默认 → 阴影 | "0 1px 0 rgba(255,255,255,.035) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| pageSettingsCategorySvg.base.padding | 设置 → 偏好设置 → 页面·设置·类别·图标 → 默认 → 内间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| pageSettingsCategorySvg.base.borderRadius | 设置 → 偏好设置 → 页面·设置·类别·图标 → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| featureIcon.base.padding | 设置 → 偏好设置 → feature·Icon → 默认 → 内间距 | "4px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| featureIcon.base.borderRadius | 设置 → 偏好设置 → feature·Icon → 默认 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| featureIcon.base.shadow | 设置 → 偏好设置 → feature·Icon → 默认 → 阴影 | "0 1px 0 rgba(255,255,255,.035) inset" | CSS 阴影值；允许语义变量，不允许额外声明或脚本。 / shadow |
| settingTitleWithIcon.base.gap | 设置 → 偏好设置 → 设置·标题·With·Icon → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |

#### pages/settings/templates.json

设置 → 提示词模板

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| aiTemplateManager.base.gap | 设置 → 提示词模板 → AI·模板·Manager → 默认 → 内容间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateManager.base.padding | 设置 → 提示词模板 → AI·模板·Manager → 默认 → 内间距 | "16px 0" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListPanel.base.border | 设置 → 提示词模板 → AI·模板·列表·面板 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| aiTemplateListPanel.base.borderRadius | 设置 → 提示词模板 → AI·模板·列表·面板 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| aiTemplateListHeading.base.padding | 设置 → 提示词模板 → AI·模板·列表·标题 → 默认 → 内间距 | "0 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListHeading.base.borderBottom | 设置 → 提示词模板 → AI·模板·列表·标题 → 默认 → 下边框 | "1px solid var(--df-ui-border-subtle)" | CSS 下边框值；允许语义变量，不允许额外声明或脚本。 / border |
| aiTemplateListHeading.base.text | 设置 → 提示词模板 → AI·模板·列表·标题 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeading.base.paddingBlock | 设置 → 提示词模板 → AI·模板·列表·标题 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListHeadingButton.base.background | 设置 → 提示词模板 → AI·模板·列表·标题·按钮 → 默认 → 背景 | "#283049" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeadingButton.base.text | 设置 → 提示词模板 → AI·模板·列表·标题·按钮 → 默认 → 文字 | "#aeb8ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeadingButtonHoverDisabled.base.background | 设置 → 提示词模板 → AI·模板·列表·标题·按钮·悬停·禁用 → 默认 → 背景 | "#343e60" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeadingButtonHoverDisabled.base.text | 设置 → 提示词模板 → AI·模板·列表·标题·按钮·悬停·禁用 → 默认 → 文字 | "#f0f2ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateList.base.padding | 设置 → 提示词模板 → AI·模板·列表 → 默认 → 内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListButton.base.paddingBlock | 设置 → 提示词模板 → AI·模板·列表·按钮 → 默认 → 纵向内间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListButtonActiveSvg.base.text | 设置 → 提示词模板 → AI·模板·列表·按钮·激活·图标 → 默认 → 文字 | "#9ca7ff" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateEditor.base.gap | 设置 → 提示词模板 → AI·模板·Editor → 默认 → 内容间距 | "13px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateEditor.base.padding | 设置 → 提示词模板 → AI·模板·Editor → 默认 → 内间距 | "14px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateEditorLabel.base.gap | 设置 → 提示词模板 → AI·模板·Editor·标签 → 默认 → 内容间距 | "7px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateEditorLabel.base.text | 设置 → 提示词模板 → AI·模板·Editor·标签 → 默认 → 文字 | "#aeb7ce" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateEditorInput.base.padding | 设置 → 提示词模板 → AI·模板·Editor·输入框 → 默认 → 内间距 | "9px 10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateEditorInput.base.border | 设置 → 提示词模板 → AI·模板·Editor·输入框 → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| aiTemplateEditorInput.base.borderRadius | 设置 → 提示词模板 → AI·模板·Editor·输入框 → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| aiTemplateEditorFooter.base.gap | 设置 → 提示词模板 → AI·模板·Editor·底部操作 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateEditorFooterDiv.base.gap | 设置 → 提示词模板 → AI·模板·Editor·底部操作·内容组 → 默认 → 内容间距 | "8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| aiTemplateListPanel.light.background | 设置 → 提示词模板 → AI·模板·列表·面板 → 亮色 → 背景 | "#f5f7fa" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeading.light.borderColor | 设置 → 提示词模板 → AI·模板·列表·标题 → 亮色 → 边框颜色 | "#dce3ec" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| aiTemplateListHeadingButton.light.background | 设置 → 提示词模板 → AI·模板·列表·标题·按钮 → 亮色 → 背景 | "#e2e9f4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| aiTemplateListHeadingButton.light.text | 设置 → 提示词模板 → AI·模板·列表·标题·按钮 → 亮色 → 文字 | "#5876b8" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |

### 全局基础

#### window.json

全局基础 → 原生窗口材质

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| material | 全局基础 → 原生窗口材质 → 材质 | "acrylic" | 原生材质：acrylic 为 Windows 毛玻璃，opaque 为不透明；浏览器只显示普通表面。 / color |
| background.dark | 全局基础 → 原生窗口材质 → 背景 → 暗色 | "#2c2e34" | CSS 暗色值；允许语义变量，不允许额外声明或脚本。 / color |
| background.light | 全局基础 → 原生窗口材质 → 背景 → 亮色 | "#2c2e34" | CSS 亮色值；允许语义变量，不允许额外声明或脚本。 / color |
| acrylicTint.dark | 全局基础 → 原生窗口材质 → 毛玻璃着色 → 暗色 | "#42464a66" | CSS 暗色值；允许语义变量，不允许额外声明或脚本。 / color |
| acrylicTint.light | 全局基础 → 原生窗口材质 → 毛玻璃着色 → 亮色 | "#eff3f8bb" | CSS 亮色值；允许语义变量，不允许额外声明或脚本。 / color |
| darkMode.dark | 全局基础 → 原生窗口材质 → 窗口深色标记 → 暗色 | true | 布尔值 true / false，决定 Windows DWM 亮暗标记；使用文件 JSON 编辑器修改并在宿主验证。 / color |
| darkMode.light | 全局基础 → 原生窗口材质 → 窗口深色标记 → 亮色 | false | 布尔值 true / false，决定 Windows DWM 亮暗标记；使用文件 JSON 编辑器修改并在宿主验证。 / color |

#### colors.json

全局基础 → 基础颜色

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.page | 全局基础 → 基础颜色 → 暗色 → 页面 | "#10131e" | CSS 页面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.rootText | 全局基础 → 基础颜色 → 暗色 → 根文字 | "#edf0fa" | CSS 根文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.control | 全局基础 → 基础颜色 → 暗色 → 控件 | "#22283b" | CSS 控件值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.surface | 全局基础 → 基础颜色 → 暗色 → 表面 | "#171c2a" | CSS 表面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.surfaceRaised | 全局基础 → 基础颜色 → 暗色 → 抬升表面 | "#1a2030" | CSS 抬升表面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.inset | 全局基础 → 基础颜色 → 暗色 → 凹陷表面 | "#121722" | CSS 凹陷表面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.border | 全局基础 → 基础颜色 → 暗色 → 边框 | "#353c57" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.borderSubtle | 全局基础 → 基础颜色 → 暗色 → 弱边框 | "#2b3246" | CSS 弱边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.text | 全局基础 → 基础颜色 → 暗色 → 文字 | "#c7cee4" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.body | 全局基础 → 基础颜色 → 暗色 → 正文 | "#dce2f4" | CSS 正文值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.strong | 全局基础 → 基础颜色 → 暗色 → 高对比文字 | "#f3f5ff" | CSS 高对比文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.muted | 全局基础 → 基础颜色 → 暗色 → 辅助文字 | "#77839e" | CSS 辅助文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.success | 全局基础 → 基础颜色 → 暗色 → 成功 | "#58cf93" | CSS 成功值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.warning | 全局基础 → 基础颜色 → 暗色 → 警告 | "#e7ad58" | CSS 警告值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.danger | 全局基础 → 基础颜色 → 暗色 → 错误 | "#e9747d" | CSS 错误值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.dangerIcon | 全局基础 → 基础颜色 → 暗色 → 错误图标 | "#ff8f86" | CSS 错误图标值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.scrollTrack | 全局基础 → 基础颜色 → 暗色 → 滚动轨道 | "#151a29" | CSS 滚动轨道值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.scrollThumb | 全局基础 → 基础颜色 → 暗色 → 滚动滑块 | "#3c486b" | CSS 滚动滑块值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.scrollThumbHover | 全局基础 → 基础颜色 → 暗色 → 滑块悬停 | "#6878c8" | CSS 滑块悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| light.page | 全局基础 → 基础颜色 → 亮色 → 页面 | "#f3f6fa" | CSS 页面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.rootText | 全局基础 → 基础颜色 → 亮色 → 根文字 | "#30445f" | CSS 根文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.control | 全局基础 → 基础颜色 → 亮色 → 控件 | "#eef2f7" | CSS 控件值；允许语义变量，不允许额外声明或脚本。 / color |
| light.surface | 全局基础 → 基础颜色 → 亮色 → 表面 | "#fbfcfd" | CSS 表面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.surfaceRaised | 全局基础 → 基础颜色 → 亮色 → 抬升表面 | "#f5f7fa" | CSS 抬升表面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.inset | 全局基础 → 基础颜色 → 亮色 → 凹陷表面 | "#f0f3f8" | CSS 凹陷表面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.border | 全局基础 → 基础颜色 → 亮色 → 边框 | "#d4dce8" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| light.borderSubtle | 全局基础 → 基础颜色 → 亮色 → 弱边框 | "#dce2eb" | CSS 弱边框值；允许语义变量，不允许额外声明或脚本。 / border |
| light.text | 全局基础 → 基础颜色 → 亮色 → 文字 | "#53647d" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.body | 全局基础 → 基础颜色 → 亮色 → 正文 | "#40516a" | CSS 正文值；允许语义变量，不允许额外声明或脚本。 / color |
| light.strong | 全局基础 → 基础颜色 → 亮色 → 高对比文字 | "#30445f" | CSS 高对比文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.muted | 全局基础 → 基础颜色 → 亮色 → 辅助文字 | "#718096" | CSS 辅助文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.success | 全局基础 → 基础颜色 → 亮色 → 成功 | "#247553" | CSS 成功值；允许语义变量，不允许额外声明或脚本。 / color |
| light.warning | 全局基础 → 基础颜色 → 亮色 → 警告 | "#a16e2d" | CSS 警告值；允许语义变量，不允许额外声明或脚本。 / color |
| light.danger | 全局基础 → 基础颜色 → 亮色 → 错误 | "#b83e45" | CSS 错误值；允许语义变量，不允许额外声明或脚本。 / color |
| light.dangerIcon | 全局基础 → 基础颜色 → 亮色 → 错误图标 | "#b83e45" | CSS 错误图标值；允许语义变量，不允许额外声明或脚本。 / color |
| light.scrollTrack | 全局基础 → 基础颜色 → 亮色 → 滚动轨道 | "#edf1f7" | CSS 滚动轨道值；允许语义变量，不允许额外声明或脚本。 / color |
| light.scrollThumb | 全局基础 → 基础颜色 → 亮色 → 滚动滑块 | "#aebed8" | CSS 滚动滑块值；允许语义变量，不允许额外声明或脚本。 / color |
| light.scrollThumbHover | 全局基础 → 基础颜色 → 亮色 → 滑块悬停 | "#6687cf" | CSS 滑块悬停值；允许语义变量，不允许额外声明或脚本。 / color |

#### regions.json

全局基础 → 区域表面

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.page | 全局基础 → 区域表面 → 暗色 → 页面 | "#10131e" | CSS 页面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.chrome | 全局基础 → 区域表面 → 暗色 → 窗口边界与标题栏 | "var(--df-normal-background)" | CSS 窗口边界与标题栏值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.sidebar | 全局基础 → 区域表面 → 暗色 → 侧栏 | "var(--df-normal-background)" | CSS 侧栏值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.main | 全局基础 → 区域表面 → 暗色 → 主体 | "transparent" | CSS 主体值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.panel | 全局基础 → 区域表面 → 暗色 → 面板 | "var(--df-color-surface)" | CSS 面板值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.raised | 全局基础 → 区域表面 → 暗色 → raised | "var(--df-color-surface-raised)" | CSS raised值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.control | 全局基础 → 区域表面 → 暗色 → 控件 | "var(--df-color-control)" | CSS 控件值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.inset | 全局基础 → 区域表面 → 暗色 → 凹陷表面 | "var(--df-color-inset)" | CSS 凹陷表面值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.dialog | 全局基础 → 区域表面 → 暗色 → 弹窗 | "var(--df-color-surface)" | CSS 弹窗值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.footer | 全局基础 → 区域表面 → 暗色 → 页脚 | "var(--df-normal-background)" | CSS 页脚值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.settingsPanel | 全局基础 → 区域表面 → 暗色 → 设置·面板 | "var(--df-normal-panel)" | CSS 设置·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.devicePanel | 全局基础 → 区域表面 → 暗色 → 设备·面板 | "var(--df-normal-panel)" | CSS 设备·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.nativePage | 全局基础 → 区域表面 → 暗色 → 原生窗口·Page | "rgb(16 19 30 / var(--df-native-shell-alpha, .6))" | CSS 原生窗口·Page值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.nativePanel | 全局基础 → 区域表面 → 暗色 → 原生窗口·面板 | "rgb(20 25 37 / var(--df-native-panel-alpha, 0))" | CSS 原生窗口·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.nativeDialog | 全局基础 → 区域表面 → 暗色 → 原生窗口·弹窗 | "rgb(20 25 37 / var(--df-native-shell-alpha, .6))" | CSS 原生窗口·弹窗值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.nativeMain | 全局基础 → 区域表面 → 暗色 → 原生窗口·主体 | "rgb(16 19 30 / .5)" | CSS 原生窗口·主体值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.clipboard | 全局基础 → 区域表面 → 暗色 → 剪贴板 | "rgb(20 27 42 / .62)" | CSS 剪贴板值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.screenshotPanel | 全局基础 → 区域表面 → 暗色 → 截图·面板 | "var(--df-screenshot-control-surface)" | CSS 截图·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.page | 全局基础 → 区域表面 → 亮色 → 页面 | "#f3f5f8" | CSS 页面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.chrome | 全局基础 → 区域表面 → 亮色 → 窗口边界与标题栏 | "var(--df-normal-background)" | CSS 窗口边界与标题栏值；允许语义变量，不允许额外声明或脚本。 / color |
| light.sidebar | 全局基础 → 区域表面 → 亮色 → 侧栏 | "var(--df-normal-background)" | CSS 侧栏值；允许语义变量，不允许额外声明或脚本。 / color |
| light.main | 全局基础 → 区域表面 → 亮色 → 主体 | "transparent" | CSS 主体值；允许语义变量，不允许额外声明或脚本。 / color |
| light.panel | 全局基础 → 区域表面 → 亮色 → 面板 | "var(--df-color-surface)" | CSS 面板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.raised | 全局基础 → 区域表面 → 亮色 → raised | "var(--df-color-surface-raised)" | CSS raised值；允许语义变量，不允许额外声明或脚本。 / color |
| light.control | 全局基础 → 区域表面 → 亮色 → 控件 | "var(--df-color-control)" | CSS 控件值；允许语义变量，不允许额外声明或脚本。 / color |
| light.inset | 全局基础 → 区域表面 → 亮色 → 凹陷表面 | "var(--df-color-inset)" | CSS 凹陷表面值；允许语义变量，不允许额外声明或脚本。 / color |
| light.dialog | 全局基础 → 区域表面 → 亮色 → 弹窗 | "var(--df-color-surface)" | CSS 弹窗值；允许语义变量，不允许额外声明或脚本。 / color |
| light.footer | 全局基础 → 区域表面 → 亮色 → 页脚 | "var(--df-normal-background)" | CSS 页脚值；允许语义变量，不允许额外声明或脚本。 / color |
| light.settingsPanel | 全局基础 → 区域表面 → 亮色 → 设置·面板 | "var(--df-normal-panel)" | CSS 设置·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.devicePanel | 全局基础 → 区域表面 → 亮色 → 设备·面板 | "var(--df-normal-panel)" | CSS 设备·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.nativePage | 全局基础 → 区域表面 → 亮色 → 原生窗口·Page | "rgb(243 245 248 / var(--df-native-shell-alpha, .6))" | CSS 原生窗口·Page值；允许语义变量，不允许额外声明或脚本。 / color |
| light.nativePanel | 全局基础 → 区域表面 → 亮色 → 原生窗口·面板 | "rgb(251 252 253 / var(--df-native-panel-alpha, 0))" | CSS 原生窗口·面板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.nativeDialog | 全局基础 → 区域表面 → 亮色 → 原生窗口·弹窗 | "rgb(243 245 248 / var(--df-native-shell-alpha, .6))" | CSS 原生窗口·弹窗值；允许语义变量，不允许额外声明或脚本。 / color |
| light.nativeMain | 全局基础 → 区域表面 → 亮色 → 原生窗口·主体 | "rgb(243 245 248 / .5)" | CSS 原生窗口·主体值；允许语义变量，不允许额外声明或脚本。 / color |
| light.clipboard | 全局基础 → 区域表面 → 亮色 → 剪贴板 | "rgb(247 250 255 / .72)" | CSS 剪贴板值；允许语义变量，不允许额外声明或脚本。 / color |
| light.screenshotPanel | 全局基础 → 区域表面 → 亮色 → 截图·面板 | "var(--df-screenshot-control-surface)" | CSS 截图·面板值；允许语义变量，不允许额外声明或脚本。 / color |

#### interaction.json

全局基础 → 交互强调色

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.accent | 全局基础 → 交互强调色 → 暗色 → 强调色 | "#DE7622" | CSS 强调色值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.foreground | 全局基础 → 交互强调色 → 暗色 → 按钮文字 | "#ffffff" | CSS 按钮文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.hover | 全局基础 → 交互强调色 → 暗色 → 悬停 | "color-mix(in srgb,var(--df-accent) 84%,white)" | CSS 悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.pressed | 全局基础 → 交互强调色 → 暗色 → 按下 | "color-mix(in srgb,var(--df-accent) 82%,black)" | CSS 按下值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.soft | 全局基础 → 交互强调色 → 暗色 → soft | "color-mix(in srgb,var(--df-accent) 18%,transparent)" | CSS soft值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.muted | 全局基础 → 交互强调色 → 暗色 → 辅助文字 | "color-mix(in srgb,var(--df-accent) 38%,transparent)" | CSS 辅助文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.border | 全局基础 → 交互强调色 → 暗色 → 边框 | "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.background | 全局基础 → 交互强调色 → 暗色 → 背景 | "color-mix(in srgb,var(--df-accent) 11%,var(--df-ui-control))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.icon | 全局基础 → 交互强调色 → 暗色 → 图标 | "#DE7622" | CSS 图标值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.hoverBackground | 全局基础 → 交互强调色 → 暗色 → 悬停·Background | "color-mix(in srgb,var(--df-accent) 18%,var(--df-ui-control))" | CSS 悬停·Background值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.hoverBorder | 全局基础 → 交互强调色 → 暗色 → 悬停·Border | "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))" | CSS 悬停·Border值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.disabledBackground | 全局基础 → 交互强调色 → 暗色 → 禁用·Background | "var(--df-color-control)" | CSS 禁用·Background值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.disabledText | 全局基础 → 交互强调色 → 暗色 → 禁用·文字 | "var(--df-color-muted)" | CSS 禁用·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.focus | 全局基础 → 交互强调色 → 暗色 → 焦点 | "#DE7622" | CSS 焦点值；允许语义变量，不允许额外声明或脚本。 / color |
| dark.captureDim | 全局基础 → 交互强调色 → 暗色 → 截图·Dim | "rgba(10, 13, 22, .56)" | CSS 截图·Dim值；允许语义变量，不允许额外声明或脚本。 / color |
| light.accent | 全局基础 → 交互强调色 → 亮色 → 强调色 | "#DE7622" | CSS 强调色值；允许语义变量，不允许额外声明或脚本。 / color |
| light.foreground | 全局基础 → 交互强调色 → 亮色 → 按钮文字 | "#ffffff" | CSS 按钮文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.hover | 全局基础 → 交互强调色 → 亮色 → 悬停 | "color-mix(in srgb,var(--df-accent) 84%,white)" | CSS 悬停值；允许语义变量，不允许额外声明或脚本。 / color |
| light.pressed | 全局基础 → 交互强调色 → 亮色 → 按下 | "color-mix(in srgb,var(--df-accent) 82%,black)" | CSS 按下值；允许语义变量，不允许额外声明或脚本。 / color |
| light.soft | 全局基础 → 交互强调色 → 亮色 → soft | "color-mix(in srgb,var(--df-accent) 18%,transparent)" | CSS soft值；允许语义变量，不允许额外声明或脚本。 / color |
| light.muted | 全局基础 → 交互强调色 → 亮色 → 辅助文字 | "color-mix(in srgb,var(--df-accent) 38%,transparent)" | CSS 辅助文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.border | 全局基础 → 交互强调色 → 亮色 → 边框 | "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| light.background | 全局基础 → 交互强调色 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 11%,var(--df-ui-control))" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| light.icon | 全局基础 → 交互强调色 → 亮色 → 图标 | "#DE7622" | CSS 图标值；允许语义变量，不允许额外声明或脚本。 / color |
| light.hoverBackground | 全局基础 → 交互强调色 → 亮色 → 悬停·Background | "color-mix(in srgb,var(--df-accent) 18%,var(--df-ui-control))" | CSS 悬停·Background值；允许语义变量，不允许额外声明或脚本。 / color |
| light.hoverBorder | 全局基础 → 交互强调色 → 亮色 → 悬停·Border | "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))" | CSS 悬停·Border值；允许语义变量，不允许额外声明或脚本。 / border |
| light.disabledBackground | 全局基础 → 交互强调色 → 亮色 → 禁用·Background | "var(--df-color-control)" | CSS 禁用·Background值；允许语义变量，不允许额外声明或脚本。 / color |
| light.disabledText | 全局基础 → 交互强调色 → 亮色 → 禁用·文字 | "var(--df-color-muted)" | CSS 禁用·文字值；允许语义变量，不允许额外声明或脚本。 / color |
| light.focus | 全局基础 → 交互强调色 → 亮色 → 焦点 | "#DE7622" | CSS 焦点值；允许语义变量，不允许额外声明或脚本。 / color |
| light.captureDim | 全局基础 → 交互强调色 → 亮色 → 截图·Dim | "rgba(10, 13, 22, .56)" | CSS 截图·Dim值；允许语义变量，不允许额外声明或脚本。 / color |

#### typography.json

全局基础 → 四类文字颜色

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| appTitle | 全局基础 → 四类文字颜色 → 应用标题 | "var(--df-color-strong)" | CSS 应用标题值；允许语义变量，不允许额外声明或脚本。 / color |
| featureTitle | 全局基础 → 四类文字颜色 → 功能标题 | "var(--df-color-strong)" | CSS 功能标题值；允许语义变量，不允许额外声明或脚本。 / color |
| featureBody | 全局基础 → 四类文字颜色 → 功能正文 | "var(--df-color-text)" | CSS 功能正文值；允许语义变量，不允许额外声明或脚本。 / color |
| description | 全局基础 → 四类文字颜色 → 描述文本 | "var(--df-color-muted)" | CSS 描述文本值；允许语义变量，不允许额外声明或脚本。 / color |

#### fonts.json

全局基础 → 自定义字体

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| family | 全局基础 → 自定义字体 → 字体名称 | "system" | 字体名称。system 使用应用默认字体；其他名称须与字体文件对应，且只能包含安全的字体名称字符。 / font |
| source | 全局基础 → 自定义字体 → 字体文件 | "" | 字体文件的包内路径，支持 woff、woff2、ttf、otf。与 family=system 一起时必须为空。 / font |
| weight | 全局基础 → 自定义字体 → 字重范围 | "400" | 字体文件声明的字重，例如 400；可变字体可声明范围，例如 100 900。 / font |
| style | 全局基础 → 自定义字体 → 字体样式 | "normal" | 字体样式 normal 或 italic。 / font |

#### icons.json

全局基础 → 功能图标

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| arrow-up-right | 全局基础 → 功能图标 → arrow·up·right | "arrow-up-right" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| bug | 全局基础 → 功能图标 → bug | "bug" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| camera | 全局基础 → 功能图标 → 截图 | "camera" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| check | 全局基础 → 功能图标 → check | "check" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| chevron-down | 全局基础 → 功能图标 → chevron·down | "chevron-down" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| chevron-left | 全局基础 → 功能图标 → chevron·left | "chevron-left" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| chevron-right | 全局基础 → 功能图标 → chevron·right | "chevron-right" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| chevron-up | 全局基础 → 功能图标 → chevron·up | "chevron-up" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| time | 全局基础 → 功能图标 → 时间 | "time" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| file-search | 全局基础 → 功能图标 → file·搜索与结果 | "file-search" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| info | 全局基础 → 功能图标 → 信息 | "info" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| circle-alert | 全局基础 → 功能图标 → circle·alert | "circle-alert" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| clipboard | 全局基础 → 功能图标 → 剪贴板 | "clipboard" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| clipboard-copy | 全局基础 → 功能图标 → 剪贴板·内容 | "clipboard-copy" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| clock | 全局基础 → 功能图标 → clock | "clock" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| command | 全局基础 → 功能图标 → command | "command" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| copy | 全局基础 → 功能图标 → 主要内容 | "copy" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| download | 全局基础 → 功能图标 → download | "download" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| eraser | 全局基础 → 功能图标 → eraser | "eraser" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| eye | 全局基础 → 功能图标 → eye | "eye" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| eye-off | 全局基础 → 功能图标 → eye·off | "eye-off" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| file-text | 全局基础 → 功能图标 → file·文字 | "file-text" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| folder-open | 全局基础 → 功能图标 → 文件夹·展开 | "folder-open" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| globe | 全局基础 → 功能图标 → globe | "globe" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| hard-drive | 全局基础 → 功能图标 → hard·drive | "hard-drive" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| history | 全局基础 → 功能图标 → 历史列表 | "history" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| image | 全局基础 → 功能图标 → 图片 | "image" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| loader-circle | 全局基础 → 功能图标 → loader·circle | "loader-circle" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| maximize | 全局基础 → 功能图标 → maximize | "maximize" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| restore | 全局基础 → 功能图标 → restore | "restore" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| minus | 全局基础 → 功能图标 → minus | "minus" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| monitor | 全局基础 → 功能图标 → 手机监听 | "monitor" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| moon | 全局基础 → 功能图标 → moon | "moon" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| network | 全局基础 → 功能图标 → network | "network" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| package-open | 全局基础 → 功能图标 → 安装包·展开 | "package-open" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| package-search | 全局基础 → 功能图标 → 安装包·搜索与结果 | "package-search" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| scene | 全局基础 → 功能图标 → 场景扩展 | "palette" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| pencil-line | 全局基础 → 功能图标 → pencil·line | "pencil-line" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| plus | 全局基础 → 功能图标 → plus | "plus" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| power | 全局基础 → 功能图标 → power | "power" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| radio | 全局基础 → 功能图标 → radio | "radio" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| redo | 全局基础 → 功能图标 → redo | "redo" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| refresh | 全局基础 → 功能图标 → 刷新 | "refresh-cw" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| rocket | 全局基础 → 功能图标 → rocket | "rocket" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| rotate-ccw | 全局基础 → 功能图标 → rotate·ccw | "rotate-ccw" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| save | 全局基础 → 功能图标 → save | "save" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| scan | 全局基础 → 功能图标 → scan | "scan" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| search | 全局基础 → 功能图标 → 搜索与结果 | "search" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| settings | 全局基础 → 功能图标 → 设置 | "sliders-horizontal" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| shield-check | 全局基础 → 功能图标 → shield·check | "shield-check" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| sliders-horizontal | 全局基础 → 功能图标 → sliders·horizontal | "sliders-horizontal" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| phone | 全局基础 → 功能图标 → phone | "smartphone" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| sparkles | 全局基础 → 功能图标 → sparkles | "sparkles" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| square | 全局基础 → 功能图标 → square | "square" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| sun | 全局基础 → 功能图标 → sun | "sun" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| terminal | 全局基础 → 功能图标 → terminal | "terminal" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| delete | 全局基础 → 功能图标 → 删除按钮 | "delete" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| type | 全局基础 → 功能图标 → type | "type" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| undo | 全局基础 → 功能图标 → undo | "undo" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| video | 全局基础 → 功能图标 → video | "video" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| waves | 全局基础 → 功能图标 → waves | "waves" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| brand | 全局基础 → 功能图标 → 品牌 | "wrench" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |
| close | 全局基础 → 功能图标 → 关闭 | "x" | 图标注册名称，使用图标表中已有名称或包入口注册的 SVG 图标。 / icon |

#### scene.json

全局基础 → 场景扩展

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| enabled | 是否提供本包场景色板 | false | 布尔值；不会自动创建场景 |
| dark / light | 场景私有语义色板 | {} | 配合本包绘制代码使用，不是普通页面参数 |

### 通用控件

#### controls/button.json

通用控件 → 按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 按钮 → 暗色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 按钮 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.gap | 通用控件 → 按钮 → 暗色 → 图文间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dark.paddingInline | 通用控件 → 按钮 → 暗色 → 横向内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dark.transitionDuration | 通用控件 → 按钮 → 暗色 → 过渡时长 | "120ms" | CSS 过渡时长值；允许语义变量，不允许额外声明或脚本。 / spacing |
| dark.transitionTiming | 通用控件 → 按钮 → 暗色 → 缓动曲线 | "ease" | CSS 过渡曲线值；允许语义变量，不允许额外声明或脚本。 / spacing |
| dark.base.background | 通用控件 → 按钮 → 暗色 → 基础外观 → 背景 | "var(--df-color-control)" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 按钮 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 按钮 → 暗色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 按钮 → 暗色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 按钮 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 按钮 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 背景 | "var(--df-accent-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 按钮 → 亮色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 按钮 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.gap | 通用控件 → 按钮 → 亮色 → 图文间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| light.paddingInline | 通用控件 → 按钮 → 亮色 → 横向内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| light.transitionDuration | 通用控件 → 按钮 → 亮色 → 过渡时长 | "120ms" | CSS 过渡时长值；允许语义变量，不允许额外声明或脚本。 / spacing |
| light.transitionTiming | 通用控件 → 按钮 → 亮色 → 缓动曲线 | "ease" | CSS 过渡曲线值；允许语义变量，不允许额外声明或脚本。 / spacing |
| light.base.background | 通用控件 → 按钮 → 亮色 → 基础外观 → 背景 | "var(--df-color-control)" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 按钮 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 按钮 → 亮色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 按钮 → 亮色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 按钮 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 按钮 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 背景 | "var(--df-accent-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/normal.json

通用控件 → 普通按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 普通按钮 → 暗色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 普通按钮 → 亮色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/confirm.json

通用控件 → 确认按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 背景 | "var(--df-accent)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 文字 | "#151820" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 图标 | "#151820" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-accent-hover)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-accent) 92%,black)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 确认按钮 → 暗色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 背景 | "var(--df-accent)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 文字 | "#151820" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 图标 | "#151820" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-accent-hover)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-accent) 92%,black)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 确认按钮 → 亮色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/cancel.json

通用控件 → 取消按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 取消按钮 → 暗色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 取消按钮 → 亮色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/delete.json

通用控件 → 删除按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 背景 | "color-mix(in srgb,var(--df-color-danger) 12%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 文字 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 图标 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 边框颜色 | "color-mix(in srgb,var(--df-color-danger) 48%,transparent)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 背景 | "color-mix(in srgb,var(--df-color-danger) 22%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-color-danger) 30%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 背景 | "color-mix(in srgb,var(--df-color-danger) 20%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 删除按钮 → 暗色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 背景 | "color-mix(in srgb,var(--df-color-danger) 12%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 文字 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 图标 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 边框颜色 | "color-mix(in srgb,var(--df-color-danger) 48%,transparent)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 背景 | "color-mix(in srgb,var(--df-color-danger) 22%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-color-danger) 30%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 背景 | "color-mix(in srgb,var(--df-color-danger) 20%,var(--df-color-control))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 删除按钮 → 亮色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/deleteConfirm.json

通用控件 → 删除确认按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 背景 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 文字 | "#171c2a" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 图标 | "#171c2a" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 背景 | "color-mix(in srgb,var(--df-color-danger) 85%,var(--df-color-strong))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-color-danger) 78%,var(--df-color-page))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 背景 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 删除确认按钮 → 暗色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 背景 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 文字 | "#ffffff" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 图标 | "#ffffff" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 背景 | "color-mix(in srgb,var(--df-color-danger) 85%,var(--df-color-strong))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 背景 | "color-mix(in srgb,var(--df-color-danger) 78%,var(--df-color-page))" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 背景 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 删除确认按钮 → 亮色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/icon.json

通用控件 → 图标

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 图标 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 图标 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 图标 | "var(--df-ui-accent-icon)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 图标 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 图标 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 图标 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 图标 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 图标 → 暗色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 图标 → 暗色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 图标 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 图标 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 图标 | "var(--df-ui-accent-icon)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 图标 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 图标 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 图标 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 图标 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 图标 → 亮色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 图标 → 亮色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/iconQuiet.json

通用控件 → 轻量图标按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.states.default.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 图标 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 图标 | "var(--df-ui-accent-icon)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 轻量图标按钮 → 暗色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 图标 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 图标 | "var(--df-ui-accent-icon)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 背景 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 边框颜色 | "transparent" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 禁用 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 轻量图标按钮 → 亮色 → 状态 → 加载 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/field.json

通用控件 → 输入框

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 输入框 → 暗色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 输入框 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.base.background | 通用控件 → 输入框 → 暗色 → 基础外观 → 背景 | "var(--df-color-inset)" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 输入框 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 输入框 → 暗色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 输入框 → 暗色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 输入框 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 输入框 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-color-muted)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.readOnly.background | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 背景 | "var(--df-color-surface-raised)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.readOnly.text | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 文字 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.readOnly.icon | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.readOnly.border | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.readOnly.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.readOnly.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 只读 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.error.background | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.error.text | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.error.icon | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.error.border | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.error.shadow | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.error.opacity | 通用控件 → 输入框 → 暗色 → 状态 → 错误 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 输入框 → 亮色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 输入框 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.base.background | 通用控件 → 输入框 → 亮色 → 基础外观 → 背景 | "var(--df-color-inset)" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 输入框 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 输入框 → 亮色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 输入框 → 亮色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 输入框 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 输入框 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-color-muted)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.readOnly.background | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 背景 | "var(--df-color-surface-raised)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.readOnly.text | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 文字 | "var(--df-color-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.readOnly.icon | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.readOnly.border | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.readOnly.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.readOnly.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 只读 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.error.background | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.error.text | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.error.icon | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.error.border | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.error.shadow | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.error.opacity | 通用控件 → 输入框 → 亮色 → 状态 → 错误 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/dropdown.json

通用控件 → 下拉框

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 下拉框 → 暗色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 下拉框 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.base.background | 通用控件 → 下拉框 → 暗色 → 基础外观 → 背景 | "var(--df-color-inset)" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 下拉框 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 下拉框 → 暗色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 下拉框 → 暗色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 下拉框 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 下拉框 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.expanded.background | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.expanded.text | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.expanded.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.expanded.border | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.expanded.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.expanded.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 展开 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.error.background | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.error.text | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.error.icon | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.error.border | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.error.shadow | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.error.opacity | 通用控件 → 下拉框 → 暗色 → 状态 → 错误 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.popup.background | 通用控件 → 下拉框 → 暗色 → popup → 背景 | "var(--df-color-surface-raised)" | CSS 背景值，允许公共语义变量。 / color |
| dark.popup.text | 通用控件 → 下拉框 → 暗色 → popup → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.popup.icon | 通用控件 → 下拉框 → 暗色 → popup → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.popup.border | 通用控件 → 下拉框 → 暗色 → popup → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.popup.shadow | 通用控件 → 下拉框 → 暗色 → popup → 阴影 | "0 8px 24px color-mix(in srgb,var(--df-color-root-text) 15%,transparent)" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.popup.opacity | 通用控件 → 下拉框 → 暗色 → popup → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.option.base.background | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 背景 | "transparent" | CSS 背景值，允许公共语义变量。 / color |
| dark.option.base.text | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.option.base.icon | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 图标 | "var(--df-text-feature-body)" | CSS 图标值，允许公共语义变量。 / color |
| dark.option.base.border | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 边框颜色 | "transparent" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.base.shadow | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.base.opacity | 通用控件 → 下拉框 → 暗色 → option → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.option.states.default.background | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.option.states.default.text | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.option.states.default.icon | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.option.states.default.border | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.states.default.shadow | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.states.default.opacity | 通用控件 → 下拉框 → 暗色 → option → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.option.states.hover.background | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.option.states.hover.text | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.option.states.hover.icon | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.option.states.hover.border | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.states.hover.shadow | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.states.hover.opacity | 通用控件 → 下拉框 → 暗色 → option → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.option.states.selected.background | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.option.states.selected.text | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.option.states.selected.icon | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.option.states.selected.border | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.states.selected.shadow | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.states.selected.opacity | 通用控件 → 下拉框 → 暗色 → option → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.option.states.focus.background | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.option.states.focus.text | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.option.states.focus.icon | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.option.states.focus.border | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.states.focus.shadow | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.states.focus.opacity | 通用控件 → 下拉框 → 暗色 → option → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.option.states.disabled.background | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.option.states.disabled.text | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.option.states.disabled.icon | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.option.states.disabled.border | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.option.states.disabled.shadow | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.option.states.disabled.opacity | 通用控件 → 下拉框 → 暗色 → option → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 下拉框 → 亮色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 下拉框 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.base.background | 通用控件 → 下拉框 → 亮色 → 基础外观 → 背景 | "var(--df-color-inset)" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 下拉框 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 下拉框 → 亮色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 下拉框 → 亮色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 下拉框 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 下拉框 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.expanded.background | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.expanded.text | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.expanded.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.expanded.border | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.expanded.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.expanded.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 展开 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.error.background | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.error.text | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.error.icon | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.error.border | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 边框颜色 | "var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.error.shadow | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 阴影 | "inset 0 0 0 1px var(--df-color-danger)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.error.opacity | 通用控件 → 下拉框 → 亮色 → 状态 → 错误 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.popup.background | 通用控件 → 下拉框 → 亮色 → popup → 背景 | "var(--df-color-surface-raised)" | CSS 背景值，允许公共语义变量。 / color |
| light.popup.text | 通用控件 → 下拉框 → 亮色 → popup → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.popup.icon | 通用控件 → 下拉框 → 亮色 → popup → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.popup.border | 通用控件 → 下拉框 → 亮色 → popup → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.popup.shadow | 通用控件 → 下拉框 → 亮色 → popup → 阴影 | "0 8px 24px color-mix(in srgb,var(--df-color-root-text) 15%,transparent)" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.popup.opacity | 通用控件 → 下拉框 → 亮色 → popup → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.option.base.background | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 背景 | "transparent" | CSS 背景值，允许公共语义变量。 / color |
| light.option.base.text | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.option.base.icon | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 图标 | "var(--df-text-feature-body)" | CSS 图标值，允许公共语义变量。 / color |
| light.option.base.border | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 边框颜色 | "transparent" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.base.shadow | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.base.opacity | 通用控件 → 下拉框 → 亮色 → option → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.option.states.default.background | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.option.states.default.text | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.option.states.default.icon | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.option.states.default.border | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.states.default.shadow | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.states.default.opacity | 通用控件 → 下拉框 → 亮色 → option → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.option.states.hover.background | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.option.states.hover.text | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.option.states.hover.icon | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.option.states.hover.border | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.states.hover.shadow | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.states.hover.opacity | 通用控件 → 下拉框 → 亮色 → option → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.option.states.selected.background | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.option.states.selected.text | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.option.states.selected.icon | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.option.states.selected.border | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.states.selected.shadow | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.states.selected.opacity | 通用控件 → 下拉框 → 亮色 → option → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.option.states.focus.background | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.option.states.focus.text | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.option.states.focus.icon | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.option.states.focus.border | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.states.focus.shadow | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.states.focus.opacity | 通用控件 → 下拉框 → 亮色 → option → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.option.states.disabled.background | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.option.states.disabled.text | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.option.states.disabled.icon | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.option.states.disabled.border | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.option.states.disabled.shadow | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.option.states.disabled.opacity | 通用控件 → 下拉框 → 亮色 → option → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/list.json

通用控件 → 列表项

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 列表项 → 暗色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 列表项 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.base.background | 通用控件 → 列表项 → 暗色 → 基础外观 → 背景 | "transparent" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 列表项 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 列表项 → 暗色 → 基础外观 → 图标 | "var(--df-text-feature-body)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 列表项 → 暗色 → 基础外观 → 边框颜色 | "transparent" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 列表项 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 列表项 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 列表项 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 列表项 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 列表项 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 列表项 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 列表项 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 列表项 → 亮色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 列表项 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.base.background | 通用控件 → 列表项 → 亮色 → 基础外观 → 背景 | "transparent" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 列表项 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 列表项 → 亮色 → 基础外观 → 图标 | "var(--df-text-feature-body)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 列表项 → 亮色 → 基础外观 → 边框颜色 | "transparent" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 列表项 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 列表项 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 列表项 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 列表项 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 列表项 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 列表项 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 列表项 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

#### controls/card.json

通用控件 → 卡片

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 卡片 → 暗色 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 卡片 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.base.background | 通用控件 → 卡片 → 暗色 → 基础外观 → 背景 | "region" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 卡片 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 卡片 → 暗色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 卡片 → 暗色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 卡片 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 卡片 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 卡片 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 卡片 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 卡片 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 卡片 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 卡片 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 卡片 → 亮色 → 圆角 | "10px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 卡片 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.base.background | 通用控件 → 卡片 → 亮色 → 基础外观 → 背景 | "region" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 卡片 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 卡片 → 亮色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 卡片 → 亮色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 卡片 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 卡片 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 卡片 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 卡片 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 卡片 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 卡片 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 卡片 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

## 完整独立模板文件

以下块可直接由上面的提取命令生成全部文件。无外部参考包依赖。

<!-- theme-file: assets/logo.svg -->
```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5a72d8"/><path d="m8 17 5 5 11-12" fill="none" stroke="white" stroke-width="3"/></svg>
```

<!-- theme-file: colors.json -->
```json
{
  "dark": {
    "page": "#10131e",
    "rootText": "#edf0fa",
    "control": "#22283b",
    "surface": "#171c2a",
    "surfaceRaised": "#1a2030",
    "inset": "#121722",
    "border": "#353c57",
    "borderSubtle": "#2b3246",
    "text": "#c7cee4",
    "body": "#dce2f4",
    "strong": "#f3f5ff",
    "muted": "#77839e",
    "success": "#58cf93",
    "warning": "#e7ad58",
    "danger": "#e9747d",
    "dangerIcon": "#ff8f86",
    "scrollTrack": "#151a29",
    "scrollThumb": "#3c486b",
    "scrollThumbHover": "#6878c8"
  },
  "light": {
    "page": "#f3f6fa",
    "rootText": "#30445f",
    "control": "#eef2f7",
    "surface": "#fbfcfd",
    "surfaceRaised": "#f5f7fa",
    "inset": "#f0f3f8",
    "border": "#d4dce8",
    "borderSubtle": "#dce2eb",
    "text": "#53647d",
    "body": "#40516a",
    "strong": "#30445f",
    "muted": "#718096",
    "success": "#247553",
    "warning": "#a16e2d",
    "danger": "#b83e45",
    "dangerIcon": "#b83e45",
    "scrollTrack": "#edf1f7",
    "scrollThumb": "#aebed8",
    "scrollThumbHover": "#6687cf"
  }
}
```

<!-- theme-file: controls/button.json -->
```json
{
  "dark": {
    "radius": "6px",
    "borderWidth": "1px",
    "gap": "6px",
    "paddingInline": "12px",
    "transitionDuration": "120ms",
    "transitionTiming": "ease",
    "base": {
      "background": "var(--df-color-control)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "pressed": {
        "background": "var(--df-accent-bg)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "selected": {
        "background": "var(--df-accent-soft)",
        "border": "var(--df-accent-border)",
        "text": "var(--df-text-feature-body)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  },
  "light": {
    "radius": "6px",
    "borderWidth": "1px",
    "gap": "6px",
    "paddingInline": "12px",
    "transitionDuration": "120ms",
    "transitionTiming": "ease",
    "base": {
      "background": "var(--df-color-control)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "pressed": {
        "background": "var(--df-accent-bg)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "selected": {
        "background": "var(--df-accent-soft)",
        "border": "var(--df-accent-border)",
        "text": "var(--df-text-feature-body)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  }
}
```

<!-- theme-file: controls/cancel.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "transparent"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "transparent"
      }
    }
  }
}
```

<!-- theme-file: controls/card.json -->
```json
{
  "dark": {
    "radius": "10px",
    "borderWidth": "1px",
    "base": {
      "background": "region",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "border": "var(--df-accent-border)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "opacity": "0.65"
      },
      "selected": {
        "border": "var(--df-accent-border)"
      }
    }
  },
  "light": {
    "radius": "10px",
    "borderWidth": "1px",
    "base": {
      "background": "region",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "border": "var(--df-accent-border)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "opacity": "0.65"
      },
      "selected": {
        "border": "var(--df-accent-border)"
      }
    }
  }
}
```

<!-- theme-file: controls/confirm.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "var(--df-accent)",
        "border": "transparent",
        "text": "#151820",
        "icon": "#151820"
      },
      "hover": {
        "background": "var(--df-accent-hover)",
        "border": "transparent"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-accent) 92%,black)",
        "border": "transparent"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "var(--df-accent)",
        "border": "transparent",
        "text": "#151820",
        "icon": "#151820"
      },
      "hover": {
        "background": "var(--df-accent-hover)",
        "border": "transparent"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-accent) 92%,black)",
        "border": "transparent"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  }
}
```

<!-- theme-file: controls/delete.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "color-mix(in srgb,var(--df-color-danger) 12%,var(--df-color-control))",
        "border": "color-mix(in srgb,var(--df-color-danger) 48%,transparent)",
        "text": "var(--df-color-danger)",
        "icon": "var(--df-color-danger)"
      },
      "hover": {
        "background": "color-mix(in srgb,var(--df-color-danger) 22%,var(--df-color-control))",
        "border": "var(--df-color-danger)"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-color-danger) 30%,var(--df-color-control))"
      },
      "focus": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "selected": {
        "background": "color-mix(in srgb,var(--df-color-danger) 20%,var(--df-color-control))",
        "border": "var(--df-color-danger)"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "color-mix(in srgb,var(--df-color-danger) 12%,var(--df-color-control))",
        "border": "color-mix(in srgb,var(--df-color-danger) 48%,transparent)",
        "text": "var(--df-color-danger)",
        "icon": "var(--df-color-danger)"
      },
      "hover": {
        "background": "color-mix(in srgb,var(--df-color-danger) 22%,var(--df-color-control))",
        "border": "var(--df-color-danger)"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-color-danger) 30%,var(--df-color-control))"
      },
      "focus": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "selected": {
        "background": "color-mix(in srgb,var(--df-color-danger) 20%,var(--df-color-control))",
        "border": "var(--df-color-danger)"
      }
    }
  }
}
```

<!-- theme-file: controls/deleteConfirm.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "var(--df-color-danger)",
        "border": "transparent",
        "text": "#171c2a",
        "icon": "#171c2a"
      },
      "hover": {
        "background": "color-mix(in srgb,var(--df-color-danger) 85%,var(--df-color-strong))",
        "border": "transparent"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-color-danger) 78%,var(--df-color-page))",
        "border": "transparent"
      },
      "focus": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "selected": {
        "background": "var(--df-color-danger)",
        "border": "transparent"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "var(--df-color-danger)",
        "border": "transparent",
        "text": "#ffffff",
        "icon": "#ffffff"
      },
      "hover": {
        "background": "color-mix(in srgb,var(--df-color-danger) 85%,var(--df-color-strong))",
        "border": "transparent"
      },
      "pressed": {
        "background": "color-mix(in srgb,var(--df-color-danger) 78%,var(--df-color-page))",
        "border": "transparent"
      },
      "focus": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "loading": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "selected": {
        "background": "var(--df-color-danger)",
        "border": "transparent"
      }
    }
  }
}
```

<!-- theme-file: controls/dropdown.json -->
```json
{
  "dark": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "var(--df-color-inset)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "expanded": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "error": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      }
    },
    "popup": {
      "background": "var(--df-color-surface-raised)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "0 8px 24px color-mix(in srgb,var(--df-color-root-text) 15%,transparent)",
      "opacity": "1"
    },
    "option": {
      "base": {
        "background": "transparent",
        "text": "var(--df-text-feature-body)",
        "icon": "var(--df-text-feature-body)",
        "border": "transparent",
        "shadow": "none",
        "opacity": "1"
      },
      "states": {
        "hover": {
          "background": "var(--df-ui-accent-hover-bg)",
          "border": "var(--df-accent-border)"
        },
        "selected": {
          "background": "var(--df-accent-soft)",
          "border": "var(--df-accent-border)",
          "text": "var(--df-text-feature-body)"
        },
        "focus": {
          "border": "var(--df-focus)",
          "shadow": "inset 0 0 0 1px var(--df-focus)"
        },
        "disabled": {
          "background": "var(--df-disabled-background)",
          "text": "var(--df-disabled-text)",
          "icon": "var(--df-disabled-text)",
          "border": "var(--df-color-border-subtle)",
          "opacity": "0.65",
          "shadow": "none"
        }
      }
    }
  },
  "light": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "var(--df-color-inset)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "expanded": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "error": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      }
    },
    "popup": {
      "background": "var(--df-color-surface-raised)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "0 8px 24px color-mix(in srgb,var(--df-color-root-text) 15%,transparent)",
      "opacity": "1"
    },
    "option": {
      "base": {
        "background": "transparent",
        "text": "var(--df-text-feature-body)",
        "icon": "var(--df-text-feature-body)",
        "border": "transparent",
        "shadow": "none",
        "opacity": "1"
      },
      "states": {
        "hover": {
          "background": "var(--df-ui-accent-hover-bg)",
          "border": "var(--df-accent-border)"
        },
        "selected": {
          "background": "var(--df-accent-soft)",
          "border": "var(--df-accent-border)",
          "text": "var(--df-text-feature-body)"
        },
        "focus": {
          "border": "var(--df-focus)",
          "shadow": "inset 0 0 0 1px var(--df-focus)"
        },
        "disabled": {
          "background": "var(--df-disabled-background)",
          "text": "var(--df-disabled-text)",
          "icon": "var(--df-disabled-text)",
          "border": "var(--df-color-border-subtle)",
          "opacity": "0.65",
          "shadow": "none"
        }
      }
    }
  }
}
```

<!-- theme-file: controls/field.json -->
```json
{
  "dark": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "var(--df-color-inset)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "border": "var(--df-color-muted)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "readOnly": {
        "background": "var(--df-color-surface-raised)",
        "text": "var(--df-color-text)"
      },
      "error": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      }
    }
  },
  "light": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "var(--df-color-inset)",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-ui-accent-icon)",
      "border": "var(--df-color-border)",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "border": "var(--df-color-muted)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      },
      "readOnly": {
        "background": "var(--df-color-surface-raised)",
        "text": "var(--df-color-text)"
      },
      "error": {
        "border": "var(--df-color-danger)",
        "shadow": "inset 0 0 0 1px var(--df-color-danger)"
      }
    }
  }
}
```

<!-- theme-file: controls/icon.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-color-text)"
      },
      "hover": {
        "background": "var(--df-accent-soft)",
        "icon": "var(--df-ui-accent-icon)"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-color-text)"
      },
      "hover": {
        "background": "var(--df-accent-soft)",
        "icon": "var(--df-ui-accent-icon)"
      }
    }
  }
}
```

<!-- theme-file: controls/iconQuiet.json -->
```json
{
  "dark": {
    "states": {
      "default": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-color-text)"
      },
      "hover": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-ui-accent-icon)"
      },
      "pressed": {
        "background": "transparent",
        "border": "transparent"
      }
    }
  },
  "light": {
    "states": {
      "default": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-color-text)"
      },
      "hover": {
        "background": "transparent",
        "border": "transparent",
        "icon": "var(--df-ui-accent-icon)"
      },
      "pressed": {
        "background": "transparent",
        "border": "transparent"
      }
    }
  }
}
```

<!-- theme-file: controls/list.json -->
```json
{
  "dark": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "transparent",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-text-feature-body)",
      "border": "transparent",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "selected": {
        "background": "var(--df-accent-soft)",
        "border": "var(--df-accent-border)",
        "text": "var(--df-text-feature-body)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  },
  "light": {
    "radius": "6px",
    "borderWidth": "1px",
    "base": {
      "background": "transparent",
      "text": "var(--df-text-feature-body)",
      "icon": "var(--df-text-feature-body)",
      "border": "transparent",
      "shadow": "none",
      "opacity": "1"
    },
    "states": {
      "hover": {
        "background": "var(--df-ui-accent-hover-bg)",
        "border": "var(--df-accent-border)"
      },
      "selected": {
        "background": "var(--df-accent-soft)",
        "border": "var(--df-accent-border)",
        "text": "var(--df-text-feature-body)"
      },
      "focus": {
        "border": "var(--df-focus)",
        "shadow": "inset 0 0 0 1px var(--df-focus)"
      },
      "disabled": {
        "background": "var(--df-disabled-background)",
        "text": "var(--df-disabled-text)",
        "icon": "var(--df-disabled-text)",
        "border": "var(--df-color-border-subtle)",
        "opacity": "0.65",
        "shadow": "none"
      }
    }
  }
}
```

<!-- theme-file: controls/normal.json -->
```json
{
  "dark": {
    "states": {}
  },
  "light": {
    "states": {}
  }
}
```

<!-- theme-file: fonts.json -->
```json
{
  "family": "system",
  "source": "",
  "weight": "400",
  "style": "normal"
}
```

<!-- theme-file: icons.json -->
```json
{
  "arrow-up-right": "arrow-up-right",
  "bug": "bug",
  "camera": "camera",
  "check": "check",
  "chevron-down": "chevron-down",
  "chevron-left": "chevron-left",
  "chevron-right": "chevron-right",
  "chevron-up": "chevron-up",
  "time": "time",
  "file-search": "file-search",
  "info": "info",
  "circle-alert": "circle-alert",
  "clipboard": "clipboard",
  "clipboard-copy": "clipboard-copy",
  "clock": "clock",
  "command": "command",
  "copy": "copy",
  "download": "download",
  "eraser": "eraser",
  "eye": "eye",
  "eye-off": "eye-off",
  "file-text": "file-text",
  "folder-open": "folder-open",
  "globe": "globe",
  "hard-drive": "hard-drive",
  "history": "history",
  "image": "image",
  "loader-circle": "loader-circle",
  "maximize": "maximize",
  "restore": "restore",
  "minus": "minus",
  "monitor": "monitor",
  "moon": "moon",
  "network": "network",
  "package-open": "package-open",
  "package-search": "package-search",
  "scene": "palette",
  "pencil-line": "pencil-line",
  "plus": "plus",
  "power": "power",
  "radio": "radio",
  "redo": "redo",
  "refresh": "refresh-cw",
  "rocket": "rocket",
  "rotate-ccw": "rotate-ccw",
  "save": "save",
  "scan": "scan",
  "search": "search",
  "settings": "sliders-horizontal",
  "shield-check": "shield-check",
  "sliders-horizontal": "sliders-horizontal",
  "phone": "smartphone",
  "sparkles": "sparkles",
  "square": "square",
  "sun": "sun",
  "terminal": "terminal",
  "delete": "delete",
  "type": "type",
  "undo": "undo",
  "video": "video",
  "waves": "waves",
  "brand": "wrench",
  "close": "x"
}
```

<!-- theme-file: index.ts -->
```typescript
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest} satisfies ThemePackageDefinition
```

<!-- theme-file: interaction.json -->
```json
{
  "dark": {
    "accent": "#DE7622",
    "foreground": "#ffffff",
    "hover": "color-mix(in srgb,var(--df-accent) 84%,white)",
    "pressed": "color-mix(in srgb,var(--df-accent) 82%,black)",
    "soft": "color-mix(in srgb,var(--df-accent) 18%,transparent)",
    "muted": "color-mix(in srgb,var(--df-accent) 38%,transparent)",
    "border": "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))",
    "background": "color-mix(in srgb,var(--df-accent) 11%,var(--df-ui-control))",
    "icon": "#DE7622",
    "hoverBackground": "color-mix(in srgb,var(--df-accent) 18%,var(--df-ui-control))",
    "hoverBorder": "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))",
    "disabledBackground": "var(--df-color-control)",
    "disabledText": "var(--df-color-muted)",
    "focus": "#DE7622",
    "captureDim": "rgba(10, 13, 22, .56)"
  },
  "light": {
    "accent": "#DE7622",
    "foreground": "#ffffff",
    "hover": "color-mix(in srgb,var(--df-accent) 84%,white)",
    "pressed": "color-mix(in srgb,var(--df-accent) 82%,black)",
    "soft": "color-mix(in srgb,var(--df-accent) 18%,transparent)",
    "muted": "color-mix(in srgb,var(--df-accent) 38%,transparent)",
    "border": "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))",
    "background": "color-mix(in srgb,var(--df-accent) 11%,var(--df-ui-control))",
    "icon": "#DE7622",
    "hoverBackground": "color-mix(in srgb,var(--df-accent) 18%,var(--df-ui-control))",
    "hoverBorder": "color-mix(in srgb,var(--df-accent) 62%,var(--df-ui-border))",
    "disabledBackground": "var(--df-color-control)",
    "disabledText": "var(--df-color-muted)",
    "focus": "#DE7622",
    "captureDim": "rgba(10, 13, 22, .56)"
  }
}
```

<!-- theme-file: pages/capture/annotation.json -->
```json
{
  "toolbarColorInput": {
    "base": {
      "margin": "0 2px"
    }
  },
  "color": {
    "base": {
      "margin": "0 3px",
      "borderRadius": "7px",
      "background": "#29334c"
    }
  },
  "annotationSubtoolbar": {
    "base": {
      "gap": "12px",
      "padding": "5px 9px",
      "border": "1px solid rgba(143,164,214,.38)",
      "borderRadius": "10px",
      "background": "rgba(25,32,48,.82)",
      "shadow": "0 10px 28px rgba(0,0,0,.3)"
    },
    "light": {
      "borderColor": "rgba(101,128,181,.4)",
      "background": "rgba(247,250,255,.72)",
      "shadow": "0 10px 28px rgba(42,62,96,.18)"
    }
  },
  "colorPalette": {
    "base": {
      "gap": "5px"
    }
  },
  "colorPaletteButton": {
    "base": {
      "border": "2px solid transparent",
      "shadow": "0 0 0 1px rgba(255,255,255,.28)"
    }
  },
  "annotationSwatchSelectionFallback": {
    "base": {
      "borderColor": "#fff",
      "shadow": "0 0 0 2px rgba(124,140,255,.85),0 0 0 3px rgba(255,255,255,.3)"
    }
  },
  "widthControl": {
    "base": {
      "gap": "6px"
    }
  },
  "widthControlInput": {
    "base": {
      "accentColor": "#8da8ff"
    }
  },
  "inlineText": {
    "base": {
      "padding": "0 9px"
    }
  },
  "inlineTextPlaceholder": {
    "base": {
      "text": "#93a0ba"
    },
    "light": {
      "text": "#8391a7"
    }
  },
  "overlayScreenshotAnnotationSubtoolbar": {
    "base": {
      "background": "rgba(25,32,48,.66)",
      "borderRadius": "11px"
    }
  },
  "annotationSwatchSelectionSurface": {
    "base": {
      "shadow": "0 0 0 2px var(--df-accent),0 0 0 3px rgba(255,255,255,.3)"
    }
  },
  "paletteOption": {
    "base": {
      "border": "2px solid transparent",
      "shadow": "0 0 0 1px rgba(255,255,255,.28),0 2px 6px rgba(4,9,22,.18)"
    }
  },
  "annotationSwatchSelected": {
    "base": {
      "borderColor": "#fff",
      "shadow": "0 0 0 2px color-mix(in srgb,var(--df-accent) 84%,white),0 0 0 3px rgba(255,255,255,.34)"
    }
  }
}
```

<!-- theme-file: pages/capture/feedback.json -->
```json
{
  "empty": {
    "base": {
      "gap": "12px"
    }
  },
  "emptyB": {
    "base": {
      "text": "#c7cde0"
    },
    "light": {
      "text": "#3f5068"
    }
  },
  "hint": {
    "base": {
      "padding": "8px 13px",
      "border": "1px solid rgba(158,175,225,.42)",
      "borderRadius": "8px",
      "background": "rgba(25,33,51,.9)",
      "text": "#eef2ff"
    },
    "light": {
      "borderColor": "rgba(97,126,182,.4)",
      "background": "rgba(250,252,255,.95)",
      "text": "#29415f"
    }
  },
  "toast": {
    "base": {
      "gap": "8px",
      "padding": "10px 14px",
      "border": "1px solid rgba(130,161,223,.55)",
      "borderRadius": "9px",
      "background": "rgba(26,35,56,.96)",
      "shadow": "0 10px 30px #0007",
      "text": "#edf3ff"
    },
    "light": {
      "background": "rgba(250,252,255,.98)",
      "borderColor": "#b7c9e5",
      "text": "#2e4d82",
      "shadow": "0 10px 30px rgba(43,66,105,.18)"
    }
  },
  "toastSvg": {
    "base": {
      "text": "#78dfae"
    }
  },
  "overlayScreenshotHintScreenshotToast": {
    "base": {
      "shadow": "0 14px 34px var(--df-ui-hover-shadow)"
    }
  },
  "overlayScreenshotHint": {
    "base": {
      "borderRadius": "10px"
    }
  },
  "overlayScreenshotToast": {
    "base": {
      "borderRadius": "11px"
    }
  }
}
```

<!-- theme-file: pages/capture/history.json -->
```json
{
  "historyPanel": {
    "base": {
      "gap": "10px",
      "padding": "12px",
      "border": "1px solid rgba(143,164,214,.45)",
      "borderRadius": "14px",
      "background": "rgba(20,27,42,.86)",
      "shadow": "0 16px 42px rgba(0,0,0,.36)",
      "text": "#e5eaff"
    },
    "light": {
      "borderColor": "rgba(101,128,181,.42)",
      "background": "rgba(247,250,255,.72)",
      "shadow": "0 16px 42px rgba(42,62,96,.2)",
      "text": "#2e405b"
    }
  },
  "historyPanelCollapsed": {
    "base": {
      "padding": "5px",
      "borderRadius": "11px"
    }
  },
  "historyHeading": {
    "base": {
      "gap": "8px",
      "padding": "3px 3px 11px",
      "borderBottom": "1px solid rgba(143,164,214,.2)"
    },
    "light": {
      "borderColor": "rgba(101,128,181,.22)",
      "borderBottomColor": "#b8c8dc",
      "background": "rgba(255,255,255,.18)"
    }
  },
  "historyHeadingDiv": {
    "base": {
      "gap": "8px"
    }
  },
  "historyHeadingSvg": {
    "base": {
      "text": "#a9baff"
    },
    "light": {
      "text": "#3f65a0"
    }
  },
  "historyHeadingSpan": {
    "base": {
      "marginTop": "3px",
      "text": "#8996b1"
    },
    "light": {
      "text": "#526984"
    }
  },
  "historyActions": {
    "base": {
      "gap": "5px"
    }
  },
  "historyHeadingEm": {
    "base": {
      "padding": "3px 6px",
      "border": "1px solid rgba(143,164,214,.32)",
      "borderRadius": "6px",
      "text": "#aebcff"
    },
    "light": {
      "borderColor": "#9eb4d2",
      "text": "#2d568d",
      "padding": "4px 7px",
      "background": "#e7eef8",
      "shadow": "0 1px 2px rgba(50,78,119,.12)"
    }
  },
  "historyActionsButton": {
    "base": {
      "text": "#a9baff"
    }
  },
  "historyActionsButtonHover": {
    "base": {
      "background": "rgba(92,119,184,.42)",
      "text": "#dce5ff"
    }
  },
  "historyList": {
    "base": {
      "gap": "7px",
      "padding": "1px 2px 2px 0"
    }
  },
  "historyItem": {
    "base": {
      "gap": "12px",
      "padding": "8px 38px 8px 8px",
      "border": "1px solid rgba(108,128,179,.27)",
      "borderRadius": "9px",
      "background": "rgba(31,41,63,.7)"
    },
    "light": {
      "borderColor": "#d0dbea",
      "background": "rgba(235,241,250,.88)"
    }
  },
  "historyItemHover": {
    "base": {
      "borderColor": "rgba(129,157,228,.65)",
      "background": "rgba(52,68,103,.82)"
    },
    "light": {
      "borderColor": "#99afd5",
      "background": "#e2ebf8"
    }
  },
  "historyItemActive": {
    "base": {
      "borderColor": "#83a5ff",
      "background": "rgba(62,80,126,.86)",
      "shadow": "0 0 0 1px rgba(131,165,255,.2)"
    },
    "light": {
      "borderColor": "#7193cf",
      "background": "color-mix(in srgb,var(--df-accent) 13%,white)"
    }
  },
  "historyThumb": {
    "base": {
      "borderRadius": "6px",
      "background": "#101622",
      "text": "#8091cf"
    },
    "light": {
      "background": "#e5ebf4",
      "text": "#7090c8"
    }
  },
  "historyCopy": {
    "base": {
      "gap": "5px",
      "paddingTop": "2px",
      "padding": "0 2px 0 0"
    }
  },
  "historyCopyB": {
    "base": {
      "text": "#e8ecfb"
    }
  },
  "historyCopySpan": {
    "base": {
      "text": "#9ba8c2"
    },
    "light": {
      "text": "#718198"
    }
  },
  "historyCopySmall": {
    "base": {
      "text": "#77dca9",
      "padding": "2px 6px",
      "border": "1px solid rgba(119,220,169,.22)",
      "borderRadius": "5px",
      "background": "rgba(52,129,100,.2)"
    },
    "light": {
      "text": "#2e8f6d",
      "borderColor": "#b8e2d1",
      "background": "#e5f4ed"
    }
  },
  "historyEmpty": {
    "base": {
      "gap": "8px",
      "text": "#8491ad"
    },
    "light": {
      "text": "#728198"
    }
  },
  "historyEmptySvg": {
    "base": {
      "text": "#8091cf"
    },
    "light": {
      "text": "#7090c8"
    }
  },
  "overlayScreenshotHistoryPanel": {
    "base": {
      "background": "rgba(20,27,42,.62)",
      "borderRadius": "16px"
    }
  },
  "historyHeadingB": {
    "light": {
      "text": "#203653"
    }
  },
  "overlayScreenshotHistoryItemActive": {
    "base": {
      "shadow": "0 0 0 1px color-mix(in srgb,var(--df-accent) 20%,transparent)"
    }
  },
  "floatingPanels": {
    "base": {
      "shadow": "0 18px 46px var(--df-ui-hover-shadow),inset 0 1px 0 var(--df-screenshot-control-gloss)"
    }
  },
  "floatingPanelGloss": {
    "base": {
      "border": "1px solid var(--df-screenshot-control-gloss)"
    }
  }
}
```

<!-- theme-file: pages/capture/overlay.json -->
```json
{
  "dialogFields": {
    "base": {
      "shadow": "none"
    }
  },
  "overlayButton": {
    "base": {
      "shadow": "none"
    }
  },
  "overlayButtonInputSelectTextareaFocusVisible": {
    "base": {
      "forcedColors": {
        "outline": "solid 2px Highlight"
      }
    }
  },
  "overlay": {
    "base": {
      "background": "#0b0e16",
      "text": "#edf1ff",
      "screenshotControlGloss": "rgba(255,255,255,.08)"
    }
  },
  "surface": {
    "light": {
      "text": "#1e2c40",
      "screenshotControlGloss": "rgba(255,255,255,.45)"
    }
  },
  "selection": {
    "base": {
      "border": "2px solid #82a4ff",
      "shadow": "0 0 0 1px rgba(255,255,255,.75)"
    }
  },
  "textInput": {
    "base": {
      "padding": "0 7px",
      "border": "1px solid #465578",
      "borderRadius": "7px"
    }
  },
  "bodyScreenshotActive": {
    "base": {
      "background": "#0b0e16"
    },
    "native": {
      "background": "#0b0e16"
    }
  },
  "bodyScreenshotActiveRoot": {
    "native": {
      "background": "#0b0e16"
    }
  },
  "overlaySelectionHandle": {
    "base": {
      "borderColor": "color-mix(in srgb,var(--df-accent) 64%,#172137)",
      "background": "color-mix(in srgb,var(--df-accent) 68%,white)"
    }
  }
}
```

<!-- theme-file: pages/capture/toolbar.json -->
```json
{
  "toolbarFloat": {
    "base": {
      "gap": "3px",
      "padding": "5px 7px",
      "border": "1px solid rgba(143,164,214,.45)",
      "borderRadius": "12px",
      "background": "rgba(25,32,48,.94)",
      "shadow": "0 12px 35px rgba(0,0,0,.38)"
    },
    "light": {
      "borderColor": "rgba(101,128,181,.42)",
      "background": "rgba(247,250,255,.78)",
      "shadow": "0 12px 35px rgba(42,62,96,.2)"
    }
  },
  "toolbarFloatButton": {
    "base": {
      "gap": "4px"
    }
  },
  "toolbarStack": {
    "base": {
      "gap": "6px"
    }
  },
  "toolbarMainRow": {
    "base": {
      "gap": "6px"
    }
  },
  "overlayScreenshotToolbarFloat": {
    "base": {
      "background": "rgba(25,32,48,.72)",
      "borderRadius": "13px"
    }
  },
  "pathControl": {
    "base": {
      "gap": "8px"
    }
  },
  "pathButton": {
    "base": {
      "mediumWindow": {
        "paddingInline": "8px"
      }
    }
  },
  "captureToolbarFloat": {
    "base": {
      "shadow": "0 18px 48px rgba(0,0,0,.38),0 1px 0 rgba(255,255,255,.04) inset"
    }
  },
  "toolbarFloatButtonActive": {
    "base": {
      "shadow": "inset 0 -2px 0 var(--df-accent)"
    }
  },
  "quickSubmit": {
    "base": {
      "gap": "6px",
      "padding": "5px 14px"
    }
  }
}
```

<!-- theme-file: pages/clipboard/history.json -->
```json
{
  "clipboardPopupClipboardListHead": {
    "base": {
      "margin": "0 2px"
    }
  },
  "clipboardListHead": {
    "base": {
      "margin": "18px 2px 9px",
      "text": "#b7bfd5"
    }
  }
}
```

<!-- theme-file: pages/clipboard/workspace.json -->
```json
{
  "clipboardPopupDialogShellSettingsPage": {
    "base": {
      "padding": "24px"
    }
  },
  "popupAppearance": {
    "base": {
      "gap": "16px"
    }
  },
  "popupGroup": {
    "base": {
      "paddingInline": "16px"
    }
  },
  "popupSetting": {
    "base": {
      "gap": "12px",
      "paddingBlock": "16px"
    }
  },
  "clipboardPopupClipboardView": {
    "base": {
      "padding": "10px 18px",
      "columnGap": "12px",
      "rowGap": "7px",
      "paddingBottom": "8px"
    }
  },
  "clipboardPopupClipGrid": {
    "base": {
      "gap": "7px"
    }
  },
  "clipboardPopupClipCard": {
    "base": {
      "padding": "8px"
    }
  },
  "clipboardHeading": {
    "base": {
      "gap": "18px",
      "marginBottom": "20px"
    }
  },
  "clipboardSummary": {
    "base": {
      "gap": "12px",
      "text": "#8d98b3"
    }
  },
  "clipGrid": {
    "base": {
      "gap": "8px",
      "padding": "1px"
    }
  },
  "clipCard": {
    "base": {
      "gap": "10px",
      "padding": "10px"
    }
  },
  "clipCardMeta": {
    "base": {
      "gap": "9px"
    }
  },
  "clipCardMetaSpan": {
    "base": {
      "gap": "5px"
    }
  },
  "clipCardMetaSmall": {
    "base": {
      "text": "#77839f"
    },
    "light": {
      "text": "#7d8ba0"
    }
  },
  "clipTypeIcon": {
    "base": {
      "borderRadius": "8px",
      "background": "color-mix(in srgb,var(--df-accent) 14%,#2a3150)",
      "text": "#a8b1ff"
    },
    "light": {
      "background": "color-mix(in srgb,var(--df-accent) 12%,#edf1f7)",
      "text": "#5b79c1"
    }
  },
  "clipPreview": {
    "base": {
      "borderRadius": "7px",
      "background": "#101522",
      "text": "#7d8bd0"
    },
    "light": {
      "text": "#7690c8"
    }
  },
  "imageClipClipCardMeta": {
    "base": {
      "padding": "0 36px 0 2px"
    }
  },
  "clipPreviewImg": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "textClipClipCardMeta": {
    "base": {
      "paddingRight": "40px"
    }
  },
  "textClipClipCardMetaSpan": {
    "base": {
      "gap": "6px"
    }
  },
  "imageClipDescription": {
    "base": {
      "padding": "0 2px"
    }
  },
  "imageClipDescriptionSpan": {
    "base": {
      "gap": "8px"
    }
  },
  "imageClipClipPreview": {
    "base": {
      "borderRadius": "8px"
    }
  }
}
```

<!-- theme-file: pages/desktop/workspace-pc-decision-attachments-p.json -->
```json
{
  "pcDecisionAttachmentsP": {
    "base": {
      "margin": "10px 0 0"
    }
  },
  "pcDecisionAssignee": {
    "base": {
      "gap": "7px",
      "marginTop": "17px",
      "paddingTop": "14px",
      "borderTop": "1px solid var(--df-line)"
    }
  },
  "pcDecisionAssigneeSelect": {
    "base": {
      "padding": "7px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcDecisionAssigneeSelectFocusVisible": {
    "base": {
      "outline": "2px solid var(--df-accent)"
    }
  },
  "pcDecisionAssigneeSmallPcDecisionReviewError": {
    "base": {
      "text": "#e57882"
    }
  },
  "assigneeValidation": {
    "base": {
      "text": "#a52e42"
    }
  },
  "pcDecisionTarget": {
    "base": {
      "marginTop": "17px",
      "paddingTop": "14px",
      "borderTop": "1px solid var(--df-line)"
    }
  },
  "pcDecisionTargetDiv": {
    "base": {
      "gap": "10px"
    }
  },
  "pcDecisionTargetDivSpanMismatch": {
    "base": {
      "text": "#e57882"
    }
  },
  "themeLightPcDecisionTargetDivSpanMismatch": {
    "base": {
      "text": "#a52e42"
    }
  },
  "pcDecisionTargetDl": {
    "base": {
      "gap": "12px",
      "margin": "10px 0 0"
    }
  },
  "pcDecisionTargetDlDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "pcDecisionStepList": {
    "base": {
      "gap": "8px"
    }
  },
  "pcDecisionStepRow": {
    "base": {
      "gap": "7px"
    }
  },
  "pcDecisionStepRowSpan": {
    "base": {
      "paddingTop": "8px"
    }
  },
  "pcDecisionStepRowButton": {
    "base": {
      "border": "1px solid transparent"
    }
  },
  "pcDecisionStepListButtonTextareaFocusVisible": {
    "base": {
      "outline": "2px solid var(--df-accent)"
    }
  },
  "pcDecisionSaveError": {
    "base": {
      "margin": "10px 0 0",
      "text": "#e57882"
    }
  },
  "themeLightPcDecisionSaveError": {
    "base": {
      "text": "#a52e42"
    }
  }
}
```

<!-- theme-file: pages/desktop/workspace-pc-page-heading.json -->
```json
{
  "pcPageHeading": {
    "base": {
      "gap": "18px",
      "marginBottom": "12px"
    }
  },
  "pcPageTitle": {
    "base": {
      "gap": "10px"
    }
  },
  "pcSoftwareSelect": {
    "base": {
      "gap": "16px",
      "marginBottom": "16px",
      "narrowPreview": {
        "gap": "7px"
      }
    }
  },
  "pcSoftwareSelectSelect": {
    "base": {
      "padding": "8px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcAppStatus": {
    "base": {
      "gap": "13px",
      "padding": "12px 16px"
    }
  },
  "pcAppStatusDiv": {
    "base": {
      "gap": "5px"
    }
  },
  "pcStateDotReady": {
    "base": {
      "background": "#42aa78"
    }
  },
  "pcPathRow": {
    "base": {
      "gap": "9px",
      "padding": "12px 2px"
    }
  },
  "pcInfoSection": {
    "base": {
      "marginTop": "4px",
      "padding": "9px 0 1px",
      "borderTop": "1px solid var(--df-ui-border)"
    }
  },
  "pcInfoHeading": {
    "base": {
      "gap": "12px"
    }
  },
  "pcInfoToggle": {
    "base": {
      "gap": "5px",
      "padding": "0 8px"
    }
  },
  "pcInfoSummary": {
    "base": {
      "gap": "1px",
      "marginTop": "7px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "pcInfoSummaryDiv": {
    "base": {
      "gap": "3px",
      "padding": "7px 10px"
    }
  },
  "pcInfoGrid": {
    "base": {
      "gap": "1px",
      "marginTop": "6px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "pcInfoGridDiv": {
    "base": {
      "gap": "3px",
      "padding": "7px 10px"
    }
  },
  "pcWorkspace": {
    "base": {
      "gap": "24px",
      "marginTop": "20px",
      "compactDesktop": {
        "gap": "20px"
      }
    }
  },
  "pcFileSection": {
    "base": {
      "borderRight": "1px solid var(--df-ui-border)",
      "paddingRight": "24px",
      "compactDesktop": {
        "borderBottom": "1px solid var(--df-ui-border)",
        "padding": "0 0 18px"
      }
    }
  },
  "pcSectionHeading": {
    "base": {
      "gap": "12px",
      "marginBottom": "13px"
    }
  },
  "pcFileList": {
    "base": {
      "gap": "5px"
    }
  },
  "pcFileRow": {
    "base": {
      "gap": "11px",
      "padding": "8px 10px"
    }
  },
  "pcFileRowSpan": {
    "base": {
      "gap": "5px"
    }
  },
  "pcField": {
    "base": {
      "gap": "7px",
      "marginBottom": "12px"
    }
  },
  "pcFieldInput": {
    "base": {
      "padding": "8px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcSubmitRowButton": {
    "base": {
      "border": "1px solid var(--df-accent)"
    }
  },
  "pcError": {
    "base": {
      "gap": "8px",
      "marginTop": "18px",
      "text": "#e57882"
    }
  },
  "themeLightPcError": {
    "base": {
      "text": "#a52e42"
    }
  },
  "pcPreviewSection": {
    "base": {
      "marginTop": "30px",
      "paddingTop": "18px",
      "borderTop": "1px solid var(--df-ui-border)"
    }
  },
  "pcPreviewMeta": {
    "base": {
      "gap": "6px 18px",
      "marginBottom": "10px"
    }
  },
  "pcPreviewToolbar": {
    "base": {
      "gap": "12px",
      "margin": "0 0 10px"
    }
  },
  "pcPreviewModes": {
    "base": {
      "gap": "3px",
      "padding": "3px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcPreviewModesButton": {
    "base": {
      "padding": "3px 9px",
      "border": "1px solid transparent",
      "borderRadius": "4px"
    }
  },
  "pcPreviewLines": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcPreviewLine": {
    "base": {
      "gap": "9px",
      "padding": "9px 12px",
      "borderBottom": "1px solid var(--df-ui-border)",
      "narrowPreview": {
        "gap": "6px",
        "padding": "8px"
      }
    }
  },
  "pcPreviewExpand": {
    "base": {
      "gap": "4px",
      "marginTop": "6px",
      "padding": "3px 0"
    }
  },
  "pcPreviewPagination": {
    "base": {
      "gap": "9px",
      "marginTop": "10px"
    }
  },
  "pcPreviewPaginationButton": {
    "base": {
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "pcEmpty": {
    "base": {
      "gap": "9px",
      "padding": "18px"
    }
  },
  "pcPreviewEmpty": {
    "base": {
      "border": "1px dashed var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcSubmitRow": {
    "base": {
      "gap": "16px",
      "marginTop": "15px"
    }
  },
  "pcDesktopPageButtonFocusVisible": {
    "base": {
      "outline": "2px solid var(--df-accent)"
    }
  },
  "pcImageGroups": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "pcImageGroup": {
    "base": {
      "padding": "10px"
    }
  },
  "pcImageGroupPcImageGroup": {
    "base": {
      "borderLeft": "1px solid var(--df-ui-border)",
      "narrowPreview": {
        "borderTop": "1px solid var(--df-ui-border)"
      }
    }
  },
  "pcImageGroupFocusVisible": {
    "base": {
      "outline": "2px solid var(--df-accent)"
    }
  },
  "pcImageHeading": {
    "base": {
      "gap": "8px",
      "marginBottom": "9px"
    }
  },
  "pcImageList": {
    "base": {
      "gap": "7px"
    }
  },
  "pcImageItem": {
    "base": {
      "borderRadius": "6px"
    }
  },
  "pcImageExpanded": {
    "base": {
      "borderTop": "1px solid var(--df-ui-border)",
      "paddingTop": "12px"
    }
  },
  "pcImageExpandedDiv": {
    "base": {
      "gap": "12px",
      "marginBottom": "8px"
    }
  },
  "pcImageExpandedButton": {
    "base": {
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "pcTargetError": {
    "base": {
      "text": "#e57882"
    }
  },
  "themeLightPcTargetError": {
    "base": {
      "text": "#a52e42"
    }
  },
  "pcDecisionAttachments": {
    "base": {
      "marginTop": "17px",
      "paddingTop": "14px",
      "borderTop": "1px solid var(--df-line)"
    }
  },
  "pcDecisionAttachmentsHeading": {
    "base": {
      "gap": "10px"
    }
  },
  "pcDecisionAttachmentsUl": {
    "base": {
      "gap": "8px 16px",
      "margin": "11px 0 0"
    }
  },
  "pcDecisionAttachmentsLi": {
    "base": {
      "gap": "7px"
    }
  }
}
```

<!-- theme-file: pages/editor/composer.json -->
```json
{
  "composer": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "composerInput": {
    "base": {
      "gap": "5px",
      "padding": "10px 11px 0"
    }
  },
  "composerInputSpan": {
    "base": {
      "text": "#aeb7ce"
    },
    "light": {
      "text": "#344760"
    }
  },
  "composerAttachments": {
    "base": {
      "gap": "8px",
      "padding": "10px 11px",
      "borderTop": "1px solid #2e3549"
    },
    "light": {
      "borderTopColor": "#d7dfe9"
    }
  },
  "composerImage": {
    "base": {
      "borderRadius": "7px"
    },
    "light": {
      "background": "#fff",
      "text": "#8290a3"
    }
  },
  "composerMedia": {
    "base": {
      "borderTop": "1px solid #2e3549"
    },
    "light": {
      "borderColor": "#d7dfe9"
    }
  },
  "composerImageGroup": {
    "base": {
      "padding": "7px 9px 8px"
    }
  },
  "composerImageGroupMonitorComposerImageGroup": {
    "base": {
      "borderLeft": "1px solid #2e3549"
    }
  },
  "composerImageHeading": {
    "base": {
      "gap": "8px",
      "text": "#aeb7ce"
    },
    "light": {
      "text": "#344760"
    }
  },
  "composerImageHeadingSmall": {
    "base": {
      "text": "#69758e"
    }
  },
  "composerImageGroupMonitorComposerAttachments": {
    "base": {
      "gap": "6px"
    }
  },
  "composerImageGroupMonitorComposerImage": {
    "base": {
      "borderRadius": "6px"
    }
  },
  "composerImageGroupTabindexFocusVisible": {
    "base": {
      "borderRadius": "6px"
    }
  }
}
```

<!-- theme-file: pages/editor/decision.json -->
```json
{
  "stepEditor": {
    "base": {
      "padding": "7px 9px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "5px"
    }
  },
  "submissionDecisionBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(7,9,15,.58)"
    },
    "light": {
      "background": "rgba(41,52,70,.34)"
    }
  },
  "submissionDecisionDialog": {
    "base": {
      "border": "1px solid #39425c",
      "borderRadius": "8px",
      "shadow": "0 28px 80px rgba(0,0,0,.56)"
    },
    "light": {
      "borderColor": "#d6dfec",
      "shadow": "0 28px 80px rgba(44,60,88,.26)"
    }
  },
  "submissionDecisionDialogHeader": {
    "base": {
      "gap": "20px",
      "padding": "20px 22px 17px 24px",
      "borderBottom": "1px solid var(--df-ui-border-subtle)"
    }
  },
  "submissionDecisionDialogHeaderSpan": {
    "base": {
      "gap": "6px",
      "text": "#f2b16c"
    }
  },
  "submissionDecisionDialogHeaderH": {
    "base": {
      "margin": "7px 0 4px",
      "text": "#eef1fb"
    }
  },
  "submissionDecisionContent": {
    "base": {
      "padding": "20px 24px"
    }
  },
  "submissionDecisionSummary": {
    "base": {
      "margin": "0 0 16px"
    }
  },
  "submissionDecisionFacts": {
    "base": {
      "gap": "12px"
    }
  },
  "submissionDecisionFactsDiv": {
    "base": {
      "padding": "12px",
      "border": "1px solid #2d354b",
      "borderRadius": "7px"
    },
    "light": {
      "borderColor": "#d6dfec"
    }
  },
  "submissionDecisionFactsSpan": {
    "base": {
      "marginBottom": "7px",
      "text": "#7f8ba5"
    }
  },
  "submissionDecisionSteps": {
    "base": {
      "marginTop": "17px",
      "paddingTop": "15px",
      "borderTop": "1px solid var(--df-ui-border-subtle)"
    }
  },
  "submissionDecisionStepsOl": {
    "base": {
      "paddingLeft": "22px",
      "text": "#c8cfdf"
    }
  },
  "submissionDecisionStepsLi": {
    "base": {
      "padding": "3px 0"
    }
  },
  "submissionDecisionRemark": {
    "base": {
      "marginTop": "17px"
    }
  },
  "submissionDecisionRemarkTextarea": {
    "base": {
      "padding": "9px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "submissionDecisionDialogFooter": {
    "base": {
      "gap": "20px",
      "padding": "13px 22px 13px 24px",
      "borderTop": "1px solid var(--df-ui-border-subtle)",
      "background": "#141925"
    }
  },
  "submissionDecisionDialogFooterDiv": {
    "base": {
      "gap": "8px"
    }
  },
  "factsAfterSteps": {
    "base": {
      "marginTop": "17px"
    }
  },
  "submissionDecisionBackdropThemeLight": {
    "light": {
      "background": "rgba(41,52,70,.34)"
    }
  },
  "confirmationPanel": {
    "light": {
      "borderColor": "#d6dfec",
      "shadow": "0 28px 80px rgba(44,60,88,.26)"
    }
  },
  "confirmationSubtitle": {
    "light": {
      "text": "#78869a"
    }
  },
  "factRow": {
    "light": {
      "borderColor": "#d6dfec"
    }
  },
  "confirmationFooterNote": {
    "light": {
      "text": "#8491a4"
    }
  },
  "submissionDecisionDialogHeaderSmall": {
    "light": {
      "text": "#78869a"
    }
  },
  "submissionDecisionDialogFooterSmall": {
    "light": {
      "text": "#8491a4"
    }
  },
  "submissionDecisionSectionHeading": {
    "base": {
      "gap": "10px"
    }
  },
  "submissionDecisionSectionHeadingSpan": {
    "base": {
      "marginBottom": "7px"
    }
  },
  "submissionDecisionStepsInput": {
    "base": {
      "padding": "8px 9px"
    }
  },
  "submissionDecisionEditFieldTextarea": {
    "base": {
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "5px"
    }
  },
  "submissionDecisionStepsHint": {
    "base": {
      "marginTop": "5px"
    }
  },
  "submissionDecisionEditField": {
    "base": {
      "gap": "5px"
    }
  },
  "submissionDecisionEditFieldSpan": {
    "base": {
      "marginBottom": "2px"
    }
  },
  "factField": {
    "base": {
      "padding": "18px 12px 12px"
    }
  },
  "submissionDecisionFieldSpan": {
    "base": {
      "padding": "0 6px"
    }
  },
  "stepsField": {
    "base": {
      "paddingBottom": "9px"
    }
  },
  "editableField": {
    "base": {
      "gap": "5px",
      "padding": "18px 12px 12px"
    }
  },
  "stepsHint": {
    "base": {
      "marginTop": "5px"
    }
  },
  "submissionDecisionFieldTitle": {
    "base": {
      "gap": "12px",
      "padding": "0 6px"
    }
  },
  "submissionDecisionFieldTitleSpan": {
    "base": {
      "padding": "0 6px"
    }
  },
  "remarkField": {
    "base": {
      "gap": "5px",
      "marginTop": "17px",
      "padding": "18px 12px 12px"
    }
  },
  "remarkLabel": {
    "base": {
      "padding": "0 6px"
    }
  },
  "submissionDecisionValidation": {
    "base": {
      "marginBottom": "20px",
      "text": "#f08b91"
    },
    "light": {
      "text": "#bc4e58"
    }
  },
  "submissionDecisionValidationP": {
    "base": {
      "margin": "0 0 6px"
    }
  }
}
```

<!-- theme-file: pages/editor/fields.json -->
```json
{
  "formField": {
    "base": {
      "gap": "7px",
      "marginBottom": "17px"
    }
  },
  "formFieldSpan": {
    "base": {
      "text": "#aeb7ce"
    },
    "light": {
      "text": "#344760"
    }
  },
  "formFieldHeading": {
    "base": {
      "gap": "10px"
    }
  },
  "formFieldSelect": {
    "base": {
      "padding": "0 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px",
      "text": "#e5e9f7"
    }
  },
  "formFieldSelectFocus": {
    "base": {
      "borderColor": "#7785ff"
    }
  },
  "assigneeSelectInput": {
    "base": {
      "padding": "0 38px 0 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px",
      "text": "#e5e9f7"
    }
  },
  "assigneeSelectInputPlaceholder": {
    "base": {
      "text": "#69758e"
    },
    "light": {
      "text": "#8491a3"
    }
  },
  "assigneeSelectInputFocus": {
    "base": {
      "borderColor": "#7785ff"
    },
    "light": {
      "borderColor": "#6687cf"
    }
  },
  "assigneeSelectOpenInput": {
    "base": {
      "borderColor": "#7785ff",
      "shadow": "0 0 0 3px var(--df-accent-soft)"
    },
    "light": {
      "borderColor": "#6687cf",
      "shadow": "0 0 0 3px rgba(102,135,207,.12)"
    }
  },
  "assigneeSelectButtonHoverDisabled": {
    "base": {
      "background": "#252c41",
      "text": "#dfe4f5"
    },
    "light": {
      "background": "#e4eaf3",
      "text": "#34598f"
    }
  },
  "zentaoFields": {
    "base": {
      "gap": "12px"
    }
  },
  "uploadOptionInputCheckedI": {
    "base": {
      "background": "#6677df"
    },
    "light": {
      "background": "#6687cf"
    }
  },
  "uploadOptionInputCheckedIAfter": {
    "base": {
      "background": "#fff"
    }
  },
  "timelineField": {
    "base": {
      "padding": "13px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "timelineFieldDivFirst": {
    "base": {
      "marginBottom": "10px"
    }
  },
  "timelineFieldOutput": {
    "base": {
      "text": "#aeb8ff"
    }
  },
  "timelineFieldInput": {
    "base": {
      "accentColor": "#7e8aff"
    }
  },
  "reportFields": {
    "base": {
      "compactDesktop": {
        "marginTop": "16px"
      }
    }
  },
  "windowAssigneeSelectOpenInput": {
    "base": {
      "shadow": "0 0 0 3px color-mix(in srgb,var(--df-accent) 18%,transparent)"
    }
  },
  "cleanupOptionInputChecked": {
    "base": {
      "text": "#f0a2a8"
    },
    "light": {
      "text": "#a94d58"
    }
  }
}
```

<!-- theme-file: pages/editor/form.json -->
```json
{
  "backdrop": {
    "base": {
      "padding": "16px",
      "background": "rgba(5,9,18,.63)"
    }
  },
  "dialog": {
    "base": {
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "8px",
      "shadow": "0 22px 60px rgba(0,0,0,.32)"
    }
  },
  "dialogHeader": {
    "base": {
      "gap": "12px",
      "padding": "12px 18px",
      "borderBottom": "1px solid var(--df-ui-border)"
    }
  },
  "dialogHeaderDiv": {
    "base": {
      "gap": "10px"
    }
  },
  "dialogHeaderButton": {
    "base": {
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "body": {
    "base": {
      "padding": "18px"
    }
  },
  "source": {
    "base": {
      "gap": "11px",
      "padding": "0 0 16px",
      "borderBottom": "1px solid var(--df-ui-border)"
    }
  },
  "sourceDiv": {
    "base": {
      "gap": "5px"
    }
  },
  "fields": {
    "base": {
      "gap": "15px",
      "marginTop": "17px"
    }
  },
  "fieldsLabel": {
    "base": {
      "gap": "7px"
    }
  },
  "fieldsSelectTextarea": {
    "base": {
      "padding": "9px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "dialogFooter": {
    "base": {
      "gap": "9px",
      "padding": "12px 18px",
      "borderTop": "1px solid var(--df-ui-border)"
    }
  },
  "dialogFooterButton": {
    "base": {
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "dialogButtonSelectTextareaFocusVisible": {
    "base": {
      "outline": "2px solid var(--df-accent)"
    }
  },
  "sourceTime": {
    "base": {
      "narrowPreview": {
        "marginLeft": "28px"
      }
    }
  },
  "submissionFields": {
    "base": {
      "gap": "12px",
      "paddingRight": "3px"
    }
  },
  "submissionFieldsTextarea": {
    "base": {
      "padding": "10px 11px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px",
      "text": "#e5e9f7"
    }
  },
  "submissionFieldsTextareaFocus": {
    "base": {
      "borderColor": "#7785ff"
    },
    "light": {
      "borderColor": "#6687cf"
    }
  },
  "submissionFieldsTextareaReadonly": {
    "base": {
      "text": "#9ca7c0"
    },
    "light": {
      "background": "#f5f7fa",
      "text": "#68778d"
    }
  },
  "aiSupplement": {
    "base": {
      "padding": "7px 0 10px"
    }
  },
  "dialogFields": {
    "base": {
      "background": "rgba(9,15,29,.22)"
    }
  },
  "dialogFieldsLight": {
    "base": {
      "background": "rgba(255,255,255,.28)"
    }
  },
  "dialogFieldLabels": {
    "base": {
      "padding": "1px 8px",
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "6px"
    }
  }
}
```

<!-- theme-file: pages/editor/frontNotice.json -->
```json
{
  "submissionFrontNotice": {
    "base": {
      "gap": "11px",
      "padding": "10px 12px",
      "border": "1px solid rgba(239,125,135,.48)",
      "borderRadius": "8px",
      "background": "rgba(50,25,31,.94)",
      "text": "#ffd9dc",
      "shadow": "0 16px 38px rgba(0,0,0,.32)"
    },
    "light": {
      "borderColor": "#edb5bb",
      "background": "rgba(255,246,247,.96)",
      "text": "#8f303a",
      "shadow": "0 16px 38px rgba(91,45,53,.18)"
    }
  },
  "submissionFrontNoticeSvg": {
    "base": {
      "text": "#f58b95"
    },
    "light": {
      "text": "#c9505c"
    }
  },
  "submissionFrontNoticeDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "submissionFrontNoticeB": {
    "base": {
      "text": "#fff"
    },
    "light": {
      "text": "#762731"
    }
  },
  "submissionFrontNoticeSpan": {
    "base": {
      "text": "#f3bfc4"
    },
    "light": {
      "text": "#98444e"
    }
  },
  "submissionFrontNoticeButton": {
    "base": {
      "text": "#eeb7bc"
    },
    "light": {
      "text": "#a6535c"
    }
  },
  "submissionFrontNoticeButtonHover": {
    "base": {
      "background": "rgba(255,255,255,.08)",
      "text": "#fff"
    }
  }
}
```

<!-- theme-file: pages/editor/media.json -->
```json
{
  "previewPanel": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "previewHeading": {
    "base": {
      "gap": "12px",
      "padding": "0 11px",
      "borderBottom": "1px solid var(--df-ui-border)",
      "text": "#aeb7ce",
      "paddingBlock": "6px"
    },
    "light": {
      "text": "#344760"
    }
  },
  "previewHeadingSpan": {
    "base": {
      "gap": "7px"
    }
  },
  "previewHeadingSvg": {
    "base": {
      "text": "#96a4ff"
    },
    "light": {
      "text": "#5876bf"
    }
  },
  "previewHeadingTime": {
    "base": {
      "text": "#aeb8ff"
    },
    "light": {
      "text": "#5876bf"
    }
  },
  "previewOverlay": {
    "base": {
      "gap": "9px",
      "background": "rgba(18,23,34,.72)"
    },
    "light": {
      "text": "#65758c",
      "background": "rgba(240,243,248,.76)"
    }
  },
  "previewOverlayError": {
    "base": {
      "text": "#ef9aa1"
    },
    "light": {
      "text": "#b84e59"
    }
  },
  "previewEmptySvg": {
    "base": {
      "text": "#7481bd"
    }
  },
  "previewStage": {
    "light": {
      "background": "#e8edf5"
    }
  },
  "previewEmpty": {
    "light": {
      "text": "#7a889c"
    }
  },
  "previewStageClickableAfter": {
    "base": {
      "border": "1px solid transparent"
    }
  }
}
```

<!-- theme-file: pages/editor/monitor.json -->
```json
{
  "workspaceDeviceMonitorPanel": {
    "base": {
      "padding": "12px"
    }
  },
  "dialogBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(7,9,15,.66)"
    },
    "light": {
      "background": "rgba(41,52,70,.38)"
    }
  },
  "dialog": {
    "base": {
      "padding": "22px",
      "border": "1px solid #3a435c",
      "borderRadius": "8px",
      "shadow": "0 24px 70px rgba(0,0,0,.48)"
    },
    "light": {
      "borderColor": "#cbd5e3",
      "shadow": "0 24px 70px rgba(44,60,88,.24)"
    }
  },
  "dialogIcon": {
    "base": {
      "marginBottom": "15px",
      "borderRadius": "8px",
      "background": "#29314b",
      "text": "#9ca8ff"
    },
    "light": {
      "background": "#e5ebf7",
      "text": "#5876bf"
    }
  },
  "dialogHeadingH": {
    "base": {
      "text": "#eef1ff"
    },
    "light": {
      "text": "#26374d"
    }
  },
  "dialogHeadingP": {
    "base": {
      "margin": "8px 0 18px",
      "text": "#8994ad"
    }
  },
  "dialogActions": {
    "base": {
      "gap": "8px",
      "marginTop": "20px"
    }
  },
  "promptSave": {
    "base": {
      "gap": "5px"
    }
  },
  "templateTrigger": {
    "base": {
      "gap": "10px"
    }
  },
  "templateMenu": {
    "base": {
      "padding": "5px"
    }
  },
  "templateMenuButton": {
    "base": {
      "gap": "9px",
      "padding": "8px 9px"
    }
  },
  "assigneeMenu": {
    "base": {
      "padding": "5px",
      "border": "1px solid #3a435e",
      "borderRadius": "8px",
      "background": "#1b2131",
      "shadow": "0 12px 30px rgba(0,0,0,.34)"
    },
    "light": {
      "borderColor": "#cbd6e5",
      "shadow": "0 12px 30px rgba(53,72,104,.18)"
    }
  },
  "assigneeMenuButton": {
    "base": {
      "gap": "8px",
      "padding": "7px 8px"
    }
  },
  "assigneeMenuButtonSpan": {
    "base": {
      "gap": "2px"
    }
  },
  "assigneeMenuSvg": {
    "base": {
      "text": "#75d7a5"
    }
  },
  "assigneeEmpty": {
    "base": {
      "padding": "18px 10px"
    }
  },
  "reportLayout": {
    "base": {
      "gap": "22px",
      "padding": "18px 22px 0"
    }
  },
  "uploadOption": {
    "base": {
      "gap": "14px",
      "text": "#aeb7ce"
    },
    "light": {
      "text": "#344760"
    }
  },
  "uploadOptionI": {
    "base": {
      "borderRadius": "11px",
      "background": "#353d54"
    },
    "light": {
      "background": "#c7d0dd"
    }
  },
  "uploadOptionIAfter": {
    "base": {
      "background": "#b8c0d3"
    },
    "light": {
      "background": "#fff"
    }
  },
  "timelineLabels": {
    "base": {
      "marginTop": "4px",
      "text": "#68748f"
    }
  },
  "windowTitlebar": {
    "base": {
      "gap": "12px",
      "padding": "0 12px 0 18px",
      "borderBottom": "1px solid var(--df-ui-border)",
      "background": "rgba(18,23,34,.32)",
      "text": "#eef1ff",
      "paddingBlock": "8px"
    },
    "light": {
      "background": "rgba(251,252,253,.38)",
      "text": "#26374d"
    }
  },
  "windowTitlebarDiv": {
    "base": {
      "gap": "8px"
    }
  },
  "windowTitlebarDivSpan": {
    "base": {
      "borderRadius": "6px",
      "background": "#29314b",
      "text": "#9ca8ff"
    },
    "light": {
      "background": "#e5ebf7",
      "text": "#5876bf"
    }
  },
  "windowTitlebarButton": {
    "base": {
      "border": "1px solid transparent"
    }
  },
  "windowTitlebarButtonHoverDisabled": {
    "base": {
      "borderColor": "#3a435c",
      "background": "#272e43",
      "text": "#f2f4ff"
    },
    "light": {
      "borderColor": "#cbd5e3",
      "background": "#e5ecf7",
      "text": "#294d80"
    }
  },
  "reportBody": {
    "base": {
      "padding": "18px 18px 12px"
    }
  },
  "reportActions": {
    "base": {
      "padding": "12px 22px 12px",
      "borderTop": "1px solid var(--df-ui-border)"
    }
  },
  "dialogReport": {
    "base": {
      "compactDesktop": {
        "padding": "16px"
      }
    }
  },
  "panel": {
    "base": {
      "monitorTitleColor": "#edf0fa"
    }
  },
  "cleanupOption": {
    "base": {
      "gap": "8px",
      "text": "#8994ad"
    }
  }
}
```

<!-- theme-file: pages/editor/preview.json -->
```json
{
  "submissionImagePreviewDialog": {
    "base": {
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "8px",
      "shadow": "0 26px 80px rgba(0,0,0,.54)"
    }
  },
  "submissionImagePreviewDialogHeader": {
    "base": {
      "padding": "0 15px 0 18px",
      "borderBottom": "1px solid var(--df-line)"
    }
  },
  "submissionImagePreviewDialogHeaderDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "submissionImagePreviewStage": {
    "base": {
      "padding": "18px",
      "background": "color-mix(in srgb,var(--df-accent) 3%,#0d111a)"
    }
  },
  "submissionImagePreviewStageImg": {
    "base": {
      "borderRadius": "6px"
    }
  },
  "submissionImagePreviewStageSpan": {
    "base": {
      "gap": "7px",
      "padding": "7px 10px",
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "7px",
      "shadow": "0 8px 22px rgba(0,0,0,.22)"
    }
  },
  "submissionImagePreviewDialogP": {
    "base": {
      "padding": "9px 16px",
      "borderTop": "1px solid var(--df-line)",
      "text": "#e7838b"
    }
  },
  "submissionImagePreviewStageCanvas": {
    "base": {
      "borderRadius": "6px"
    }
  }
}
```

<!-- theme-file: pages/packages/release.json -->
```json
{
  "card": {
    "base": {
      "marginTop": "12px",
      "padding": "12px 14px"
    }
  },
  "heading": {
    "base": {
      "gap": "9px"
    }
  },
  "icon": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "filters": {
    "base": {
      "gap": "10px",
      "marginTop": "10px"
    }
  },
  "filtersLabel": {
    "base": {
      "gap": "7px"
    }
  },
  "filtersSelect": {
    "base": {
      "padding": "5px 8px",
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "latest": {
    "base": {
      "gap": "8px",
      "marginTop": "12px"
    }
  },
  "latestCopy": {
    "base": {
      "gap": "4px"
    }
  },
  "tag": {
    "base": {
      "padding": "3px 6px",
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "4px"
    }
  },
  "details": {
    "base": {
      "marginTop": "8px"
    }
  },
  "detailsDiv": {
    "base": {
      "gap": "5px",
      "marginTop": "7px",
      "padding": "9px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "6px"
    }
  },
  "detailsP": {
    "base": {
      "margin": "4px 0 0"
    }
  },
  "actions": {
    "base": {
      "gap": "9px",
      "marginTop": "10px"
    }
  },
  "actionsButton": {
    "base": {
      "paddingBlock": "6px"
    }
  },
  "hint": {
    "base": {
      "margin": "7px 0 0"
    }
  },
  "error": {
    "base": {
      "margin": "10px 0 0",
      "padding": "8px 9px",
      "border": "1px solid var(--df-ui-danger-icon)",
      "borderRadius": "6px"
    }
  },
  "empty": {
    "base": {
      "gap": "6px",
      "padding": "14px 0"
    }
  },
  "status": {
    "base": {
      "marginTop": "10px"
    }
  },
  "statusP": {
    "base": {
      "gap": "6px"
    }
  },
  "statusProgress": {
    "base": {
      "margin": "8px 0"
    }
  },
  "folder": {
    "base": {
      "gap": "6px",
      "marginTop": "7px",
      "padding": "4px 0"
    }
  },
  "historyToggle": {
    "base": {
      "gap": "6px",
      "marginTop": "10px",
      "padding": "8px 0"
    }
  },
  "history": {
    "base": {
      "gap": "5px",
      "margin": "8px 0 0"
    }
  },
  "historyButton": {
    "base": {
      "gap": "8px",
      "padding": "8px",
      "compactCard": {
        "gap": "4px"
      }
    }
  }
}
```

<!-- theme-file: pages/packages/token.json -->
```json
{
  "releaseTokenEditor": {
    "base": {
      "gap": "8px"
    }
  },
  "releaseTokenInput": {
    "base": {
      "gap": "6px"
    }
  },
  "releaseTokenInputInput": {
    "base": {
      "padding": "8px 10px",
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "releaseTokenActions": {
    "base": {
      "gap": "8px"
    }
  },
  "releaseTokenActionsButton": {
    "base": {
      "paddingBlock": "6px"
    }
  }
}
```

<!-- theme-file: pages/phone/actions.json -->
```json
{
  "actionGrid": {
    "base": {
      "gap": "10px",
      "marginTop": "12px"
    }
  },
  "actionPanel": {
    "base": {
      "padding": "14px"
    }
  },
  "actionHeading": {
    "base": {
      "gap": "10px"
    }
  },
  "actionHeadingSpan": {
    "base": {
      "borderRadius": "8px",
      "background": "#282f48",
      "text": "#9aa6ff"
    },
    "light": {
      "background": "#e5ebf7",
      "text": "#5b79c1"
    }
  },
  "actionHeadingDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "actionHeadingIRunning": {
    "base": {
      "text": "#71d8a6"
    },
    "light": {
      "text": "#2e8f6d"
    }
  },
  "actionControls": {
    "base": {
      "gap": "10px",
      "marginTop": "10px"
    }
  },
  "taskPath": {
    "base": {
      "padding": "8px 9px",
      "border": "1px solid #292f42",
      "borderRadius": "6px",
      "text": "#6f7b97"
    },
    "light": {
      "text": "#68778d"
    }
  },
  "toolsPage": {
    "base": {
      "padding": "10px 28px 8px",
      "gap": "6px",
      "mediumPanel": {
        "padding": "20px"
      }
    }
  },
  "actionCompact": {
    "base": {
      "gap": "10px"
    }
  },
  "actionLabel": {
    "base": {
      "gap": "10px"
    }
  },
  "actionLabelSpan": {
    "base": {
      "borderRadius": "8px",
      "background": "#282f48",
      "text": "#9aa6ff"
    },
    "light": {
      "background": "#e5ebf7",
      "text": "#5b79c1"
    }
  },
  "actionCopy": {
    "base": {
      "gap": "3px"
    }
  }
}
```

<!-- theme-file: pages/phone/activity.json -->
```json
{
  "workspaceDeviceOperationHeading": {
    "base": {
      "padding": "8px 12px",
      "gap": "12px"
    }
  },
  "workspaceDeviceOperationEmpty": {
    "base": {
      "padding": "12px"
    }
  },
  "operationHeading": {
    "base": {
      "gap": "12px",
      "padding": "0 11px",
      "borderBottom": "1px solid #293044",
      "paddingBlock": "6px",
      "borderBottomColor": "color-mix(in srgb,var(--df-accent) 18%,#293044)",
      "shadow": "inset 2px 0 0 color-mix(in srgb,var(--df-accent) 76%,transparent)",
      "paddingInline": "12px"
    }
  },
  "operationHeadingSpan": {
    "base": {
      "gap": "7px"
    }
  },
  "operationHeadingSvg": {
    "base": {
      "text": "#8f9cff"
    },
    "light": {
      "text": "#5c7bc0"
    }
  },
  "operationList": {
    "base": {
      "padding": "6px",
      "scrollbarColor": "#3d4660 transparent",
      "gap": "2px"
    },
    "light": {
      "scrollbarColor": "#c0cad9 transparent"
    }
  },
  "operationListBrowserScrollbarThumb": {
    "base": {
      "borderRadius": "4px",
      "background": "#3d4660"
    },
    "light": {
      "background": "#c0cad9"
    }
  },
  "operationItem": {
    "base": {
      "gap": "7px",
      "padding": "4px 5px",
      "borderRadius": "5px",
      "text": "#aeb7cc"
    }
  },
  "operationItemHover": {
    "base": {
      "background": "rgba(51,59,82,.42)"
    },
    "light": {
      "background": "rgba(225,232,243,.7)"
    }
  },
  "operationItemI": {
    "base": {
      "background": "#7e8ba8"
    }
  },
  "operationItemInfoI": {
    "base": {
      "background": "#7d8cff",
      "shadow": "0 0 0 3px var(--df-accent-soft)"
    }
  },
  "operationItemDivSpan": {
    "base": {
      "gap": "7px"
    }
  },
  "operationItemEm": {
    "base": {
      "text": "#aeb7cc"
    },
    "light": {
      "text": "#63738a"
    }
  },
  "operationItemSmall": {
    "base": {
      "marginTop": "2px",
      "text": "#6f7b97"
    },
    "light": {
      "text": "#8794a8"
    }
  },
  "operationItemTime": {
    "base": {
      "paddingTop": "1px",
      "text": "#68748d"
    }
  },
  "operationEmpty": {
    "base": {
      "text": "#66728c"
    },
    "light": {
      "text": "#8996a9"
    }
  },
  "operationLink": {
    "base": {
      "marginTop": "2px"
    }
  },
  "operationHeadingActions": {
    "base": {
      "gap": "7px"
    }
  },
  "operationHeadingActionsButton": {
    "base": {
      "text": "#8d98b1"
    }
  },
  "operationHeadingActionsButtonHoverDisabled": {
    "base": {
      "background": "rgba(210,88,98,.16)",
      "text": "#f08b94"
    },
    "light": {
      "background": "rgba(196,75,86,.12)",
      "text": "#bd5560"
    }
  },
  "operationItemDeviceOperationLatest": {
    "base": {
      "gap": "10px",
      "padding": "9px 11px",
      "border": "1px solid color-mix(in srgb,var(--df-accent) 28%,var(--df-line))",
      "borderRadius": "7px",
      "shadow": "0 7px 18px rgba(0,0,0,.08)"
    }
  },
  "operationLatestStatus": {
    "base": {
      "shadow": "inset 0 0 0 1px color-mix(in srgb,var(--operation-status) 24%,transparent)"
    }
  },
  "operationLatestStatusAfter": {
    "base": {
      "shadow": "0 0 8px color-mix(in srgb,var(--operation-status) 72%,transparent)"
    }
  },
  "operationLatestCopy": {
    "base": {
      "gap": "4px"
    }
  },
  "operationLatestHead": {
    "base": {
      "gap": "10px"
    }
  },
  "operationLatestHeadSpan": {
    "base": {
      "gap": "6px"
    }
  },
  "operationLatestHeadEm": {
    "base": {
      "padding": "1px 5px",
      "borderRadius": "4px"
    }
  },
  "operationLatestHeadEmOperationState": {
    "base": {
      "text": "color-mix(in srgb,var(--operation-status) 82%,white)"
    }
  },
  "operationLatestHeadTime": {
    "base": {
      "text": "#7d889f"
    },
    "light": {
      "text": "#8794a8"
    }
  },
  "operationItemDeviceOperationHistory": {
    "base": {
      "padding": "3px 6px"
    }
  },
  "operationHistoryCopy": {
    "base": {
      "gap": "7px"
    }
  },
  "operationHistoryTail": {
    "base": {
      "gap": "5px"
    }
  },
  "operationHistoryTailTime": {
    "base": {
      "text": "#68748d"
    }
  },
  "operationHeadingActionsSmall": {
    "base": {
      "paddingLeft": "8px",
      "borderLeft": "1px solid var(--df-line)"
    }
  },
  "logAction": {
    "base": {
      "gap": "5px"
    }
  }
}
```

<!-- theme-file: pages/phone/logs-log-app-select.json -->
```json
{
  "logAppSelect": {
    "base": {
      "gap": "8px",
      "paddingLeft": "10px",
      "border": "1px solid #292f42",
      "borderRadius": "6px"
    }
  },
  "logAppTrigger": {
    "base": {
      "gap": "6px",
      "padding": "0 7px",
      "borderLeft": "1px solid var(--df-ui-border)"
    }
  },
  "logAppSelectOpen": {
    "base": {
      "borderColor": "#7785ff"
    }
  },
  "logAppMenu": {
    "base": {
      "padding": "5px",
      "border": "1px solid #3a435e",
      "borderRadius": "8px",
      "background": "#1b2131",
      "shadow": "0 12px 30px rgba(0,0,0,.34)"
    }
  },
  "logAppMenuButton": {
    "base": {
      "gap": "8px",
      "padding": "7px 8px"
    }
  },
  "logAppMenuButtonSpan": {
    "base": {
      "gap": "2px"
    }
  },
  "logAppMenuSvg": {
    "base": {
      "text": "#75d7a5"
    }
  },
  "logRecordPanel": {
    "base": {
      "border": "1px solid #2d3449",
      "borderRadius": "8px"
    }
  },
  "logRecordHeading": {
    "base": {
      "gap": "7px",
      "padding": "0 6px 0 10px",
      "borderBottom": "1px solid #293044",
      "paddingBlock": "6px"
    }
  },
  "logRecordHeadingSpan": {
    "base": {
      "gap": "7px"
    }
  },
  "logRecordHeadingSpanSvg": {
    "base": {
      "text": "#8f9cff"
    },
    "light": {
      "text": "#5c7bc0"
    }
  },
  "logSelectAllSpan": {
    "base": {
      "border": "1px solid #515c76",
      "borderRadius": "3px"
    },
    "light": {
      "borderColor": "#aeb9c9",
      "background": "#fff"
    }
  },
  "logSelectAllInputCheckedSpan": {
    "base": {
      "borderColor": "#7d8cff",
      "background": "#7d8cff",
      "shadow": "inset 0 0 0 2px var(--df-ui-inset)"
    },
    "light": {
      "borderColor": "#6687cf",
      "background": "#6687cf",
      "shadow": "inset 0 0 0 2px #fff"
    }
  },
  "logRecordList": {
    "base": {
      "padding": "3px 5px",
      "scrollbarColor": "#3d4660 transparent"
    },
    "light": {
      "scrollbarColor": "#c0cad9 transparent"
    }
  },
  "logRecordListBrowserScrollbarThumb": {
    "base": {
      "borderRadius": "4px",
      "background": "#3d4660"
    },
    "light": {
      "background": "#c0cad9"
    }
  },
  "logRecordItem": {
    "base": {
      "gap": "7px",
      "padding": "4px 5px",
      "borderRadius": "5px"
    }
  },
  "logRecordItemHover": {
    "base": {
      "background": "rgba(51,59,82,.42)"
    },
    "light": {
      "background": "rgba(225,232,243,.7)"
    }
  },
  "logRecordCopySpan": {
    "base": {
      "gap": "6px"
    }
  },
  "logRecordCopyEm": {
    "base": {
      "padding": "1px 4px",
      "borderRadius": "4px",
      "background": "#20362d",
      "text": "#68d19d"
    },
    "light": {
      "background": "#e2f3ea",
      "text": "#248458"
    }
  },
  "logRecordCopySvg": {
    "base": {
      "text": "#8795d4"
    },
    "light": {
      "text": "#6687cf"
    }
  },
  "logRecordCopySmall": {
    "base": {
      "marginTop": "3px",
      "text": "#6f7b97"
    },
    "light": {
      "text": "#8794a8"
    }
  },
  "logTitleButton": {
    "base": {
      "gap": "3px"
    }
  },
  "logRecordCopyEmAnalysisStatusQueued": {
    "base": {
      "background": "#252f52",
      "text": "#9facff"
    },
    "light": {
      "background": "#e5eaf8",
      "text": "#536db4"
    }
  },
  "logRecordCopyEmAnalysisStatusCreatingBug": {
    "base": {
      "background": "#44351e",
      "text": "#f1c56b"
    },
    "light": {
      "background": "#fff0d2",
      "text": "#9b681c"
    }
  },
  "logRecordCopyEmAnalysisStatusAnalyzed": {
    "base": {
      "background": "#20362d",
      "text": "#68d19d"
    }
  },
  "logRecordCopyEmAnalysisStatusFailed": {
    "base": {
      "background": "#44272d",
      "text": "#f39aa1"
    },
    "light": {
      "background": "#f8e2e4",
      "text": "#b94f59"
    }
  },
  "logAnalysisResult": {
    "base": {
      "paddingRight": "6px"
    }
  },
  "logAnalysisResultButton": {
    "base": {
      "gap": "4px",
      "text": "#95a5ec"
    },
    "light": {
      "text": "#5575b8"
    }
  },
  "logAnalysisResultButtonHover": {
    "base": {
      "text": "#c5ceff"
    }
  },
  "logAnalysisResultFailed": {
    "base": {
      "text": "#e78b94"
    },
    "light": {
      "text": "#b94f59"
    }
  },
  "logAnalyze": {
    "base": {
      "gap": "5px"
    }
  },
  "logDialogBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(7,9,15,.66)"
    },
    "light": {
      "background": "rgba(41,52,70,.38)"
    }
  },
  "logRecordDialog": {
    "base": {
      "shadow": "0 24px 70px rgba(0,0,0,.48)"
    },
    "light": {
      "shadow": "0 24px 70px rgba(44,60,88,.24)"
    }
  },
  "logRecordDialogDeviceLogRecordHeading": {
    "base": {
      "gap": "9px",
      "padding": "6px 12px 6px 15px",
      "mediumPanel": {
        "paddingInline": "10px"
      }
    }
  },
  "logRecordDialogDeviceLogRecordHeadingSpan": {
    "base": {
      "gap": "9px"
    }
  },
  "logRecordDialogDeviceLogRecordHeadingSmall": {
    "base": {
      "marginLeft": "4px"
    }
  },
  "logRecordDialogDeviceLogRecordList": {
    "base": {
      "padding": "8px"
    }
  },
  "logRecordDialogDeviceLogRecordItem": {
    "base": {
      "padding": "6px 8px"
    }
  },
  "logReasonBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(7,9,15,.58)"
    },
    "light": {
      "background": "rgba(41,52,70,.34)"
    }
  },
  "logReasonDialog": {
    "base": {
      "border": "1px solid #39425c",
      "borderRadius": "8px",
      "shadow": "0 28px 80px rgba(0,0,0,.56)"
    },
    "light": {
      "borderColor": "#d6dfec",
      "shadow": "0 28px 80px rgba(44,60,88,.26)"
    }
  },
  "logReasonDialogHeader": {
    "base": {
      "gap": "20px",
      "padding": "20px 22px 17px 24px",
      "borderBottom": "1px solid var(--df-ui-border-subtle)"
    }
  },
  "logReasonDialogHeaderSpan": {
    "base": {
      "gap": "6px",
      "text": "#f2b16c"
    }
  },
  "logReasonDialogHeaderH": {
    "base": {
      "margin": "7px 0 4px",
      "text": "#eef1fb"
    }
  },
  "logReasonContent": {
    "base": {
      "padding": "22px 24px"
    }
  },
  "logReasonContentSpan": {
    "base": {
      "marginBottom": "8px",
      "text": "#7f8ba5"
    }
  },
  "logReasonContentP": {
    "base": {
      "paddingLeft": "12px",
      "borderLeft": "3px solid #d69355"
    },
    "light": {
      "borderColor": "#d08b4e"
    }
  },
  "logReasonSteps": {
    "base": {
      "marginTop": "20px",
      "paddingTop": "16px",
      "borderTop": "1px solid var(--df-ui-border-subtle)"
    }
  }
}
```

<!-- theme-file: pages/phone/logs-log-reason-steps-ol.json -->
```json
{
  "logReasonStepsOl": {
    "base": {
      "paddingLeft": "22px",
      "text": "#b9c1d4"
    },
    "light": {
      "text": "#526278"
    }
  },
  "logReasonStepsLi": {
    "base": {
      "padding": "3px 0"
    }
  },
  "logReasonDialogFooter": {
    "base": {
      "gap": "20px",
      "padding": "13px 22px 13px 24px",
      "borderTop": "1px solid var(--df-ui-border-subtle)",
      "background": "#141925"
    }
  },
  "logReasonDialogFooterSmall": {
    "base": {
      "text": "#65718a"
    },
    "light": {
      "text": "#8491a4"
    }
  },
  "logReasonDialogHeaderSmall": {
    "light": {
      "text": "#78869a"
    }
  },
  "logDialogBackdropThemeLight": {
    "light": {
      "background": "rgba(41,52,70,.38)"
    }
  },
  "recordsPanel": {
    "light": {
      "shadow": "0 24px 70px rgba(44,60,88,.24)"
    }
  },
  "recordsHeadingIcon": {
    "light": {
      "text": "#5c7bc0"
    }
  },
  "selectAllLabel": {
    "light": {
      "borderColor": "#aeb9c9",
      "background": "#fff"
    }
  },
  "recordsList": {
    "light": {
      "scrollbarColor": "#c0cad9 transparent"
    }
  },
  "recordsScrollThumb": {
    "light": {
      "background": "#c0cad9"
    }
  },
  "recordHover": {
    "light": {
      "background": "rgba(225,232,243,.7)"
    }
  },
  "recordDescription": {
    "light": {
      "text": "#8794a8"
    }
  },
  "recordState": {
    "light": {
      "background": "#e2f3ea",
      "text": "#248458"
    }
  },
  "recordIcon": {
    "light": {
      "text": "#6687cf"
    }
  },
  "logReasonBackdropThemeLight": {
    "light": {
      "background": "rgba(41,52,70,.34)"
    }
  },
  "reasonPanel": {
    "light": {
      "borderColor": "#d6dfec",
      "shadow": "0 28px 80px rgba(44,60,88,.26)"
    }
  },
  "reasonSubtitle": {
    "light": {
      "text": "#78869a"
    }
  },
  "reasonDescription": {
    "light": {
      "borderColor": "#d08b4e"
    }
  },
  "reasonSteps": {
    "light": {
      "text": "#526278"
    }
  },
  "reasonFooterNote": {
    "light": {
      "text": "#8491a4"
    }
  },
  "logRecordButton": {
    "base": {
      "phoneWidth": {
        "paddingInline": "8px"
      }
    }
  },
  "pageActionsDeviceLogRecordButtonHoverDisabled": {
    "light": {
      "background": "color-mix(in srgb,var(--df-accent) 14%,#f7f9fc)"
    },
    "base": {
      "shadow": "0 5px 14px var(--df-ui-hover-shadow)"
    }
  },
  "selectedCheckbox": {
    "light": {
      "shadow": "inset 0 0 0 1px var(--df-ui-accent-border)"
    }
  }
}
```

<!-- theme-file: pages/phone/overview.json -->
```json
{
  "alert": {
    "base": {
      "marginTop": "12px",
      "border": "1px solid #49383e",
      "borderRadius": "8px",
      "background": "#251c23",
      "text": "#f1a7ad",
      "gap": "9px",
      "padding": "12px 14px"
    },
    "light": {
      "borderColor": "#edc5ca",
      "background": "#fff2f3",
      "text": "#a24d58"
    }
  },
  "empty": {
    "base": {
      "gap": "8px"
    }
  },
  "emptyB": {
    "base": {
      "text": "#c7cde0"
    }
  },
  "overview": {
    "base": {
      "padding": "18px 2px 16px",
      "borderBottom": "1px solid var(--df-ui-border-subtle)"
    },
    "light": {
      "borderBottomColor": "#dce3ec"
    }
  },
  "identity": {
    "base": {
      "gap": "10px",
      "marginBottom": "16px"
    }
  },
  "identityDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "identityEm": {
    "base": {
      "padding": "4px 7px",
      "borderRadius": "5px",
      "background": "#183027",
      "text": "#70d5a3"
    },
    "light": {
      "background": "#e5f4ed",
      "text": "#2e8062"
    }
  },
  "stateDot": {
    "base": {
      "shadow": "none"
    }
  },
  "stateDotOnline": {
    "base": {
      "shadow": "none"
    }
  },
  "identityDeviceStateDotOfflineEm": {
    "base": {
      "background": "#332126",
      "text": "#ed9299"
    },
    "light": {
      "background": "#fbeaec",
      "text": "#b24f5c"
    }
  },
  "infoGrid": {
    "base": {
      "gap": "6px",
      "background": "#2c3347",
      "border": "1px solid #2c3347",
      "borderRadius": "8px"
    },
    "light": {
      "background": "#dce3ec",
      "borderColor": "#dce3ec"
    }
  },
  "infoGridDiv": {
    "base": {
      "columnGap": "8px",
      "padding": "10px 12px",
      "border": "1px solid #2d3449",
      "borderRadius": "7px",
      "background": "rgba(23,28,42,.76)"
    },
    "light": {
      "background": "rgba(255,255,255,.68)"
    }
  },
  "infoGridSvg": {
    "base": {
      "text": "#96a4d7",
      "padding": "7px",
      "borderRadius": "7px",
      "background": "#262d43"
    },
    "light": {
      "text": "#5575b8",
      "background": "#e7edf7"
    }
  },
  "appShellDeviceInfoGrid": {
    "native": {
      "background": "rgba(70,82,112,.38)",
      "borderColor": "rgba(86,99,133,.45)"
    }
  },
  "appShellDeviceEmpty": {
    "native": {
      "background": "rgba(37,28,35,var(--df-native-panel-alpha,.36))"
    }
  },
  "appShellDeviceAlert": {
    "native": {
      "background": "rgba(48,31,38,var(--df-native-panel-alpha,.36))"
    }
  },
  "appShellThemeLightDeviceEmpty": {
    "lightNative": {
      "background": "rgba(251,252,253,var(--df-native-panel-alpha,.36))"
    }
  },
  "appShellThemeLightDeviceAlert": {
    "lightNative": {
      "background": "rgba(255,242,244,var(--df-native-panel-alpha,.36))"
    }
  },
  "workspaceDeviceOverview": {
    "base": {
      "marginTop": "10px",
      "padding": "2px 0 10px",
      "largeWindow": {
        "marginTop": "12px",
        "paddingBottom": "12px"
      },
      "expandedWindow": {
        "marginTop": "14px",
        "paddingBottom": "14px"
      }
    }
  },
  "workspaceDeviceIdentity": {
    "base": {
      "marginBottom": "10px",
      "margin": "0 3px 8px",
      "largeWindow": {
        "marginBottom": "10px"
      },
      "expandedWindow": {
        "marginBottom": "12px"
      }
    }
  },
  "workspaceDeviceInfoGridDiv": {
    "base": {
      "paddingBlock": "8px",
      "largeWindow": {
        "padding": "8px 12px"
      },
      "expandedWindow": {
        "padding": "10px 14px"
      }
    }
  },
  "devicesInfoGridDiv": {
    "base": {
      "columnGap": "9px",
      "padding": "6px 10px"
    }
  },
  "infoGridSpan": {
    "base": {
      "text": "#7f8aa3"
    }
  },
  "infoGridB": {
    "base": {
      "text": "#e2e7f5"
    }
  },
  "appShellDeviceInfoGridDiv": {
    "native": {
      "background": "rgba(23,28,42,.58)",
      "shadow": "0 1px 0 rgba(255,255,255,.025) inset"
    }
  },
  "appShellThemeLightDeviceInfoGridDiv": {
    "lightNative": {
      "background": "rgba(255,255,255,.58)",
      "shadow": "0 1px 0 rgba(255,255,255,.66) inset"
    }
  },
  "infoGridDivHover": {
    "base": {
      "shadow": "0 8px 20px color-mix(in srgb,var(--df-accent) 5%,transparent)"
    }
  }
}
```

<!-- theme-file: pages/phone/screen.json -->
```json
{
  "workspaceDeviceToolsAndRecords": {
    "base": {
      "gap": "12px"
    }
  },
  "workspaceSeparateScreenDeviceToolsAndRecords": {
    "base": {
      "gap": "16px"
    }
  },
  "screenPanel": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "screenNative": {
    "base": {
      "borderRadius": "10px"
    }
  },
  "screenStatus": {
    "base": {
      "text": "#99a3ba",
      "textShadow": "0 1px 3px #000",
      "border": "1px solid rgba(255,255,255,.3)",
      "borderRadius": "16px",
      "background": "rgba(255,255,255,.05)",
      "shadow": "0 15px 30px rgba(0,0,0,.15)",
      "padding": "0 10px"
    }
  },
  "screenStatusSpan": {
    "base": {
      "gap": "4px"
    }
  },
  "screenStatusSpanBefore": {
    "base": {
      "background": "#8b94aa",
      "shadow": "0 0 0 2px #8b94aa18"
    }
  },
  "screenStatusReady": {
    "base": {
      "text": "#70d5a3"
    }
  },
  "screenStatusReadySpanBefore": {
    "base": {
      "shadow": "none"
    }
  },
  "screenStatusError": {
    "base": {
      "text": "#f09299"
    }
  },
  "screenStatusErrorSpanBefore": {
    "base": {
      "shadow": "none"
    }
  },
  "screenViewport": {
    "base": {
      "borderRadius": "10px"
    }
  },
  "screenCanvas": {
    "base": {
      "borderRadius": "10px"
    }
  },
  "screenCanvasScreenRevealing": {
    "base": {
      "webkitMaskImage": "radial-gradient(circle at 50% 50%,#000 0 66%,rgba(0,0,0,.8) 76%,rgba(0,0,0,.38) 88%,transparent 100%)",
      "maskImage": "radial-gradient(circle at 50% 50%,#000 0 66%,rgba(0,0,0,.8) 76%,rgba(0,0,0,.38) 88%,transparent 100%)"
    }
  },
  "screenPlaceholder": {
    "base": {
      "gap": "8px",
      "padding": "18px",
      "text": "#66728d"
    }
  },
  "screenPlaceholderSvg": {
    "base": {
      "text": "#7e8bd0"
    }
  },
  "screenPlaceholderB": {
    "base": {
      "text": "#c5ccde"
    }
  },
  "windowScreenStatus": {
    "base": {
      "textShadow": "0 1px 3px rgba(0,0,0,.35)"
    }
  },
  "windowScreenStatusSpanBefore": {
    "base": {
      "shadow": "0 0 0 3px color-mix(in srgb,var(--df-accent) 20%,transparent),0 0 10px color-mix(in srgb,var(--df-accent) 52%,transparent)"
    }
  },
  "windowScreenStatusError": {
    "base": {
      "text": "#f09299"
    }
  },
  "windowScreenStatusErrorSpanBefore": {
    "base": {
      "shadow": "0 0 0 3px rgba(233,116,125,.18),0 0 10px rgba(233,116,125,.42)"
    }
  }
}
```

<!-- theme-file: pages/phone/selector.json -->
```json
{
  "workspaceDeviceSelectorBar": {
    "base": {
      "padding": "12px",
      "gap": "12px"
    }
  },
  "pageHeading": {
    "base": {
      "gap": "20px",
      "marginBottom": "22px",
      "mediumPanel": {
        "marginBottom": "10px"
      }
    }
  },
  "pageActions": {
    "base": {
      "gap": "8px",
      "phoneWidth": {
        "gap": "5px"
      }
    }
  },
  "folderButton": {
    "base": {
      "marginTop": "3px"
    }
  },
  "selectorBar": {
    "base": {
      "gap": "10px",
      "padding": "10px 10px 10px 14px",
      "largeWindow": {
        "padding": "10px 12px 10px 16px"
      },
      "expandedWindow": {
        "padding": "12px 14px 12px 19px"
      }
    }
  },
  "selectorCopy": {
    "base": {
      "gap": "10px"
    }
  },
  "selectorCopySvg": {
    "base": {
      "text": "#8f9cff"
    },
    "light": {
      "text": "#5b79c1"
    }
  },
  "selectorCopyDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "selectorBarSelect": {
    "base": {
      "padding": "0 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "selectorBarSelectFocus": {
    "base": {
      "borderColor": "#7785ff"
    }
  },
  "selectTrigger": {
    "base": {
      "gap": "8px",
      "paddingBlock": "5px"
    }
  },
  "selectMenu": {
    "base": {
      "padding": "5px"
    }
  },
  "selectMenuButton": {
    "base": {
      "gap": "9px",
      "padding": "8px 9px"
    }
  },
  "selectMenuButtonSpan": {
    "base": {
      "gap": "2px"
    }
  },
  "selectMenuButtonSvg": {
    "base": {
      "text": "#75d7a5"
    }
  },
  "selectorIdentity": {
    "base": {
      "gap": "10px"
    }
  },
  "selectorIcon": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "selectorIconDeviceStateDot": {
    "base": {
      "border": "2px solid var(--df-ui-surface)"
    }
  },
  "selectorIdentityDiv": {
    "base": {
      "gap": "2px"
    }
  },
  "selectorIdentityEm": {
    "base": {
      "padding": "4px 7px",
      "borderRadius": "5px",
      "background": "#183027",
      "text": "#70d5a3"
    },
    "light": {
      "background": "#e2f3ea",
      "text": "#248458"
    }
  },
  "selectorIdentityDeviceStateDotOfflineEm": {
    "base": {
      "background": "#332126",
      "text": "#ed9299"
    },
    "light": {
      "background": "#f8e2e4",
      "text": "#b94f59"
    }
  }
}
```

<!-- theme-file: pages/phone/workspace.json -->
```json
{
  "workspace": {
    "base": {
      "padding": "16px 24px",
      "gap": "12px",
      "mediumPanel": {
        "marginTop": "10px"
      }
    }
  },
  "workspaceDeviceWorkspace": {
    "base": {
      "gap": "16px"
    }
  },
  "workspaceDeviceDetailsColumn": {
    "base": {
      "gap": "12px"
    }
  },
  "workspaceDeviceToolsControls": {
    "base": {
      "gap": "12px"
    }
  },
  "workspaceReleasePackageCard": {
    "base": {
      "padding": "12px 16px"
    }
  },
  "workspaceDeviceActionCompact": {
    "base": {
      "gap": "12px"
    }
  },
  "workspaceDeviceActionCompactButton": {
    "base": {
      "paddingBlock": "6px"
    }
  },
  "workspaceDeviceActionGrid": {
    "base": {
      "marginTop": "10px",
      "largeWindow": {
        "gap": "12px",
        "marginTop": "12px"
      },
      "expandedWindow": {
        "gap": "14px",
        "marginTop": "14px"
      }
    }
  },
  "workspaceDeviceActionPanel": {
    "base": {
      "padding": "10px 12px",
      "largeWindow": {
        "padding": "12px 14px"
      },
      "expandedWindow": {
        "padding": "14px 17px"
      }
    }
  },
  "workspaceDeviceActionControls": {
    "base": {
      "marginTop": "9px"
    }
  }
}
```

<!-- theme-file: pages/records/history.json -->
```json
{
  "waitingMessage": {
    "base": {
      "margin": "4px 0 0"
    }
  },
  "readyStatus": {
    "light": {
      "text": "#23734d"
    }
  },
  "recordStatusStatusFailedStatusExpired": {
    "light": {
      "text": "#ad3e4a"
    }
  },
  "topbarSubmissionRecords": {
    "base": {
      "marginLeft": "2px",
      "padding": "0 2px"
    }
  },
  "recordDialogSubmissionRecordsHeading": {
    "base": {
      "paddingRight": "12px",
      "padding": "6px 14px 6px 16px"
    }
  },
  "recordList": {
    "base": {
      "padding": "14px 12px 16px",
      "gap": "8px"
    }
  },
  "recordEmpty": {
    "base": {
      "gap": "8px"
    }
  },
  "recordItem": {
    "base": {
      "gap": "11px",
      "padding": "12px 11px 11px 10px"
    }
  },
  "recordCopy": {
    "base": {
      "gap": "4px"
    }
  },
  "recordCopyDiv": {
    "base": {
      "gap": "6px"
    }
  },
  "recordCopyEm": {
    "base": {
      "padding": "2px 5px",
      "borderRadius": "4px"
    }
  },
  "recordCopyEmStatusAwaitingConfirmation": {
    "base": {
      "background": "color-mix(in srgb,#59c98e 14%,transparent)",
      "text": "#59c98e"
    }
  },
  "recordHeadingMain": {
    "base": {
      "gap": "10px"
    }
  },
  "recordHeadingIcon": {
    "base": {
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "9px"
    }
  },
  "recordHeadingMainSpan": {
    "base": {
      "gap": "1px"
    }
  },
  "recordCount": {
    "base": {
      "padding": "0 7px",
      "border": "1px solid var(--df-ui-accent-border)",
      "borderRadius": "999px"
    }
  },
  "recordItemClickableHover": {
    "base": {
      "shadow": "0 8px 20px rgba(0,0,0,.14)"
    },
    "light": {
      "background": "rgba(220,230,244,.72)",
      "borderColor": "rgba(91,121,177,.38)",
      "shadow": "0 8px 20px rgba(42,58,89,.14)"
    }
  },
  "recordStatusMark": {
    "base": {
      "borderRadius": "999px"
    }
  },
  "recordStatusMarkStatusAwaitingConfirmation": {
    "base": {
      "background": "#59c98e"
    }
  },
  "recordTitleRow": {
    "base": {
      "gap": "8px"
    }
  },
  "recordSource": {
    "base": {
      "padding": "4px 9px",
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "999px"
    },
    "light": {
      "borderColor": "rgba(110,132,168,.3)"
    }
  },
  "recordMeta": {
    "base": {
      "gap": "8px"
    }
  },
  "recordMetaSubmissionRecordStatus": {
    "base": {
      "padding": "3px 7px",
      "borderRadius": "999px"
    }
  }
}
```

<!-- theme-file: pages/settings/appearance.json -->
```json
{
  "sceneThemeSettingSceneThemeOptions": {
    "base": {
      "gap": "8px"
    }
  },
  "sceneThemeOption": {
    "base": {
      "padding": "6px var(--df-button-padding-inline)"
    }
  },
  "sceneThemeSwatch": {
    "base": {
      "borderRadius": "4px",
      "border": "1px solid var(--df-ui-border)"
    }
  },
  "sceneThemeSetting": {
    "base": {
      "narrowWindow": {
        "gap": "10px"
      }
    }
  },
  "hotkeyCard": {
    "light": {
      "background": "#e9edf4",
      "borderColor": "#d3dbe8",
      "text": "#6e7c92"
    }
  },
  "hotkeyCardKbd": {
    "light": {
      "text": "#4966a1",
      "background": "#dce5f5",
      "borderColor": "#c7d4e9"
    }
  },
  "category": {
    "light": {
      "borderColor": "#e3e7ee"
    }
  },
  "categorySvg": {
    "light": {
      "background": "#e5ebf7",
      "text": "#5b79c1"
    }
  },
  "settingRow": {
    "light": {
      "borderColor": "#e3e7ee"
    }
  },
  "settingRowInputTypeCheckbox": {
    "light": {
      "accentColor": "#5f7fc6"
    }
  },
  "themeOption": {
    "base": {
      "gap": "6px",
      "paddingBlock": "3px"
    }
  },
  "fontSettingControl": {
    "base": {
      "gap": "12px"
    }
  },
  "fontSettingControlInputTypeNumber": {
    "base": {
      "padding": "5px 8px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "fontSettingControlLabel": {
    "base": {
      "gap": "5px",
      "text": "#8793aa"
    }
  },
  "fontSettingControlLabelInputTypeCheckbox": {
    "base": {
      "accentColor": "#7e8aff"
    }
  },
  "navLabel": {
    "light": {
      "text": "#2f4058"
    }
  },
  "categoryTabs": {
    "light": {
      "background": "#edf1f6"
    }
  },
  "hotkeyCaptureInputPlaceholder": {
    "light": {
      "text": "#8b98aa"
    }
  },
  "hotkeyCaptureActionsButton": {
    "light": {
      "borderColor": "#c7d3e4",
      "text": "#6f809b"
    }
  },
  "hotkeyCaptureActionsButtonHover": {
    "light": {
      "borderColor": "#8da7d7",
      "background": "#e4ebf7",
      "text": "#3e5e96"
    }
  },
  "windowCategorySvg": {
    "light": {
      "background": "color-mix(in srgb,var(--df-accent) 12%,#edf1f7)"
    }
  }
}
```

<!-- theme-file: pages/settings/preferences.json -->
```json
{
  "hotkeyCard": {
    "base": {
      "margin": "24px 4px 4px",
      "padding": "12px 10px",
      "border": "1px solid #2a3249",
      "borderRadius": "10px",
      "text": "#8994ae"
    }
  },
  "hotkeyCardKbd": {
    "base": {
      "marginTop": "8px",
      "text": "#c5ccf4"
    }
  },
  "layout": {
    "base": {
      "gap": "12px"
    }
  },
  "group": {
    "base": {
      "padding": "0 17px"
    }
  },
  "category": {
    "base": {
      "gap": "11px",
      "padding": "14px 0 11px",
      "borderBottom": "1px solid var(--df-ui-border-subtle)"
    }
  },
  "categorySvg": {
    "base": {
      "padding": "7px",
      "borderRadius": "8px",
      "background": "#252c44",
      "text": "#9da8ff",
      "shadow": "0 1px 0 rgba(255,255,255,.035) inset"
    }
  },
  "categoryDiv": {
    "base": {
      "gap": "3px"
    }
  },
  "categorySpan": {
    "base": {
      "text": "#75809a"
    }
  },
  "title": {
    "base": {
      "padding": "13px 0 4px"
    }
  },
  "settingRow": {
    "base": {
      "gap": "20px",
      "padding": "15px 0",
      "borderBottom": "1px solid var(--df-ui-border-subtle)"
    }
  },
  "settingRowDiv": {
    "base": {
      "gap": "5px"
    }
  },
  "settingRowInputTypeCheckbox": {
    "base": {
      "accentColor": "#7e8aff"
    }
  },
  "settingRowSelect": {
    "base": {
      "padding": "7px 9px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "aboutCard": {
    "base": {
      "gap": "11px",
      "padding": "16px",
      "marginTop": "15px"
    }
  },
  "aboutCardDivPositionedContent": {
    "base": {
      "gap": "5px"
    }
  },
  "navLabel": {
    "base": {
      "margin": "0 11px 16px",
      "text": "#e9edff"
    }
  },
  "navList": {
    "base": {
      "gap": "4px"
    }
  },
  "sidebarPrimaryNavSettingsNavItem": {
    "base": {
      "paddingBlock": "6px"
    }
  },
  "categoryTabs": {
    "base": {
      "gap": "6px",
      "margin": "18px 0 14px",
      "padding": "5px",
      "border": "1px solid var(--df-ui-border-subtle)",
      "borderRadius": "8px"
    }
  },
  "categoryTabsButton": {
    "base": {
      "paddingBlock": "6px"
    }
  },
  "settingRowHotkeyCapture": {
    "base": {
      "gap": "5px"
    }
  },
  "hotkeyCaptureActions": {
    "base": {
      "gap": "3px"
    }
  },
  "hotkeyCaptureActionsButton": {
    "base": {
      "border": "1px solid #3a4563",
      "text": "#9aa7c4"
    }
  },
  "hotkeyCaptureActionsButtonHover": {
    "base": {
      "borderColor": "#8295e8",
      "background": "#2b3555",
      "text": "#edf1ff"
    }
  },
  "appShellSettingsCategoryTabs": {
    "native": {
      "background": "rgba(20,25,37,var(--df-native-panel-alpha,.36))"
    }
  },
  "pageSettingsGroup": {
    "base": {
      "largeWindow": {
        "paddingInline": "20px"
      },
      "expandedWindow": {
        "paddingInline": "24px"
      }
    }
  },
  "pageSettingsCategory": {
    "base": {
      "largeWindow": {
        "padding": "17px 0 13px"
      },
      "expandedWindow": {
        "padding": "20px 0 16px"
      },
      "gap": "8px",
      "padding": "8px 0 6px"
    }
  },
  "pageSettingRow": {
    "base": {
      "largeWindow": {
        "padding": "18px 0"
      },
      "expandedWindow": {
        "padding": "22px 0"
      }
    }
  },
  "settingsCategorySvg": {
    "base": {
      "background": "color-mix(in srgb,var(--df-accent) 14%,#252c44)"
    }
  },
  "pageSettingsCategorySvg": {
    "base": {
      "padding": "4px",
      "borderRadius": "6px"
    }
  },
  "featureIcon": {
    "base": {
      "padding": "4px",
      "borderRadius": "6px",
      "shadow": "0 1px 0 rgba(255,255,255,.035) inset"
    }
  },
  "settingTitleWithIcon": {
    "base": {
      "gap": "8px"
    }
  }
}
```

<!-- theme-file: pages/settings/templates.json -->
```json
{
  "aiTemplateManager": {
    "base": {
      "gap": "14px",
      "padding": "16px 0"
    }
  },
  "aiTemplateListPanel": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    },
    "light": {
      "background": "#f5f7fa"
    }
  },
  "aiTemplateListHeading": {
    "base": {
      "padding": "0 10px",
      "borderBottom": "1px solid var(--df-ui-border-subtle)",
      "text": "#aeb7ce",
      "paddingBlock": "6px"
    },
    "light": {
      "borderColor": "#dce3ec"
    }
  },
  "aiTemplateListHeadingButton": {
    "base": {
      "background": "#283049",
      "text": "#aeb8ff"
    },
    "light": {
      "background": "#e2e9f4",
      "text": "#5876b8"
    }
  },
  "aiTemplateListHeadingButtonHoverDisabled": {
    "base": {
      "background": "#343e60",
      "text": "#f0f2ff"
    }
  },
  "aiTemplateList": {
    "base": {
      "padding": "6px"
    }
  },
  "aiTemplateListButton": {
    "base": {
      "paddingBlock": "6px"
    }
  },
  "aiTemplateListButtonActiveSvg": {
    "base": {
      "text": "#9ca7ff"
    }
  },
  "aiTemplateEditor": {
    "base": {
      "gap": "13px",
      "padding": "14px"
    }
  },
  "aiTemplateEditorLabel": {
    "base": {
      "gap": "7px",
      "text": "#aeb7ce"
    }
  },
  "aiTemplateEditorInput": {
    "base": {
      "padding": "9px 10px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px"
    }
  },
  "aiTemplateEditorFooter": {
    "base": {
      "gap": "12px"
    }
  },
  "aiTemplateEditorFooterDiv": {
    "base": {
      "gap": "8px"
    }
  }
}
```

<!-- theme-file: pages/settings/zentao.json -->
```json
{
  "zentaoAccountStatus": {
    "base": {
      "gap": "10px",
      "padding": "0 4px"
    }
  },
  "zentaoAccountName": {
    "base": {
      "text": "#c7cee0"
    }
  },
  "zentaoAccountState": {
    "base": {
      "gap": "5px"
    }
  },
  "zentaoAccountStatusOnlineZentaoAccountState": {
    "base": {
      "text": "#59c98e"
    }
  },
  "zentaoAccountStatusExpiredZentaoAccountState": {
    "base": {
      "text": "#ef858d"
    }
  },
  "zentaoPasswordControlZentaoInput": {
    "base": {
      "paddingRight": "40px"
    }
  },
  "zentaoConfigFooter": {
    "base": {
      "gap": "18px"
    }
  },
  "zentaoStatusSuccess": {
    "base": {
      "text": "#62d39a"
    },
    "light": {
      "text": "#29865f"
    }
  },
  "zentaoStatusError": {
    "base": {
      "text": "#f08b91"
    },
    "light": {
      "text": "#bc4e58"
    }
  },
  "zentaoActions": {
    "base": {
      "gap": "8px"
    }
  },
  "zentaoCategoryToggleFocusVisible": {
    "base": {
      "borderRadius": "6px"
    }
  }
}
```

<!-- theme-file: pages/shell/cache.json -->
```json
{
  "cacheClearDialog": {
    "base": {
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "8px",
      "shadow": "0 26px 80px rgba(0,0,0,.48)"
    }
  },
  "cacheClearDialogHeader": {
    "base": {
      "gap": "12px",
      "padding": "15px 16px",
      "borderBottom": "1px solid var(--df-line)"
    }
  },
  "cacheClearDialogIcon": {
    "base": {
      "borderRadius": "8px",
      "background": "color-mix(in srgb,#d85662 16%,transparent)",
      "text": "#f08b91"
    }
  },
  "cacheClearDialogHeaderP": {
    "base": {
      "margin": "4px 0 0"
    }
  },
  "cacheClearDialogBody": {
    "base": {
      "gap": "8px",
      "padding": "18px 20px"
    }
  },
  "cacheClearDialogBodyCode": {
    "base": {
      "padding": "9px 10px",
      "border": "1px solid var(--df-line)",
      "borderRadius": "6px"
    }
  },
  "cacheClearDialogFooter": {
    "base": {
      "gap": "8px",
      "padding": "12px 16px",
      "borderTop": "1px solid var(--df-line)"
    }
  }
}
```

<!-- theme-file: pages/shell/chrome.json -->
```json
{
  "themeLight": {
    "base": {
      "submissionWarning": "#8a5900",
      "colorPage": "#f3f6fa",
      "colorRootText": "#30445f",
      "colorControl": "#eef2f7",
      "colorSurface": "#fbfcfd",
      "colorSurfaceRaised": "#f5f7fa",
      "colorInset": "#f0f3f8",
      "colorBorder": "#d4dce8",
      "colorBorderSubtle": "#dce2eb",
      "colorText": "#53647d",
      "colorBody": "#40516a",
      "colorStrong": "#30445f",
      "colorMuted": "#718096",
      "colorSuccess": "#247553",
      "colorWarning": "#a16e2d",
      "colorDanger": "#b83e45",
      "colorDangerIcon": "#b83e45",
      "colorScrollTrack": "#edf1f7",
      "colorScrollThumb": "#aebed8",
      "colorScrollThumbHover": "#6687cf"
    }
  },
  "topbar": {
    "base": {
      "padding": "0 22px",
      "gap": "12px",
      "borderBottom": "1px solid #272c3b",
      "background": "rgba(19,23,36,.9)",
      "paddingBlock": "10px",
      "shadow": "0 1px 0 color-mix(in srgb,var(--df-accent) 8%,transparent)"
    }
  },
  "brandMark": {
    "base": {
      "borderRadius": "10px",
      "background": "linear-gradient(145deg,#8290ff,#5a64d8)",
      "text": "#fff",
      "shadow": "0 6px 20px color-mix(in srgb,var(--df-accent) 25%,transparent),0 1px 0 rgba(255,255,255,.24) inset",
      "border": "1px solid color-mix(in srgb,var(--df-accent-hover) 36%,transparent)"
    }
  },
  "brandCopy": {
    "base": {
      "gap": "2px"
    }
  },
  "dragHint": {
    "base": {
      "text": "#68728b"
    }
  },
  "windowActions": {
    "base": {
      "gap": "3px",
      "marginLeft": "6px"
    }
  },
  "statusDot": {
    "base": {
      "background": "#67d6a1",
      "marginRight": "7px",
      "shadow": "0 0 8px #67d6a14d"
    }
  },
  "main": {
    "base": {
      "scrollbarColor": "color-mix(in srgb,var(--df-accent) 48%,#3a455f) transparent"
    }
  },
  "view": {
    "base": {
      "padding": "38px 42px 26px",
      "narrowWindow": {
        "padding": "30px 25px"
      }
    }
  },
  "eyebrow": {
    "base": {
      "text": "#8995ff",
      "marginBottom": "10px"
    }
  },
  "subheading": {
    "base": {
      "text": "#8b95ad",
      "margin": "10px 0 25px"
    }
  },
  "sectionRow": {
    "base": {
      "margin": "25px 2px 10px",
      "text": "#b7bfd5"
    }
  },
  "muted": {
    "base": {
      "text": "#68738c"
    }
  },
  "imageClip": {
    "base": {
      "padding": "8px",
      "gap": "8px"
    }
  },
  "primary": {
    "base": {
      "paddingBlock": "5px"
    }
  },
  "versionPill": {
    "base": {
      "border": "1px solid #41496a",
      "borderRadius": "5px",
      "padding": "4px 7px",
      "text": "#a5adff",
      "borderColor": "color-mix(in srgb,var(--df-accent) 34%,#41496a)",
      "background": "color-mix(in srgb,var(--df-accent) 9%,#292f44)"
    }
  },
  "toast": {
    "base": {
      "gap": "8px",
      "padding": "11px 14px",
      "border": "1px solid #3a4565",
      "background": "#252d43",
      "borderRadius": "9px",
      "text": "#dce2ff",
      "shadow": "0 8px 20px rgba(0,0,0,.2),inset 3px 0 0 var(--df-accent)"
    }
  },
  "toastSvg": {
    "base": {
      "text": "#77dfb0"
    }
  },
  "themeSwitch": {
    "base": {
      "gap": "3px",
      "padding": "3px",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "8px"
    }
  },
  "selectionHandle": {
    "base": {
      "border": "1px solid #172137",
      "borderRadius": "2px",
      "background": "#b8c9ff",
      "shadow": "0 0 0 1px rgba(255,255,255,.75)"
    }
  },
  "textClip": {
    "base": {
      "paddingRight": "50px"
    }
  },
  "themeAccentPicker": {
    "base": {
      "gap": "12px"
    }
  },
  "themeAccentPickerButtonSpan": {
    "base": {
      "shadow": "0 0 0 1px rgba(255,255,255,.2),0 2px 7px rgba(0,0,0,.25)"
    }
  },
  "themeAccentPickerButtonActiveSpan": {
    "base": {
      "shadow": "0 0 0 2px var(--df-ui-surface),0 0 0 4px var(--theme-accent-swatch),0 3px 9px rgba(0,0,0,.32)"
    }
  },
  "toastError": {
    "base": {
      "borderColor": "color-mix(in srgb,#e56d76 56%,var(--df-line))",
      "shadow": "0 8px 20px rgba(0,0,0,.2),inset 3px 0 0 #e56d76"
    }
  },
  "toastErrorSvg": {
    "base": {
      "text": "#e56d76"
    }
  }
}
```

<!-- theme-file: pages/shell/dialogs.json -->
```json
{
  "analysisEndpointControl": {
    "base": {
      "gap": "7px"
    }
  },
  "analysisEndpointControlCode": {
    "base": {
      "text": "var(--df-description-color,#8793aa)"
    }
  },
  "debugVersionControl": {
    "base": {
      "gap": "7px"
    }
  },
  "dialogShell": {
    "base": {
      "shadow": "0 18px 54px rgba(2,6,15,.22)"
    }
  },
  "embeddedDialogRoot": {
    "base": {
      "background": "rgba(0,0,0,.3)"
    }
  },
  "embeddedDialogRootThemeLight": {
    "light": {
      "background": "rgba(42,56,80,.12)"
    }
  }
}
```

<!-- theme-file: pages/shell/environment.json -->
```json
{
  "environmentDialogBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(5,8,14,.7)"
    },
    "light": {
      "background": "rgba(38,50,69,.42)"
    }
  },
  "environmentDialog": {
    "base": {
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "8px",
      "shadow": "0 26px 80px rgba(0,0,0,.48)"
    }
  },
  "environmentDialogHeader": {
    "base": {
      "padding": "0 18px",
      "borderBottom": "1px solid var(--df-line)",
      "paddingBlock": "10px"
    }
  },
  "environmentDialogHeaderDiv": {
    "base": {
      "gap": "11px"
    }
  },
  "environmentDialogHeaderSpan": {
    "base": {
      "marginTop": "3px"
    }
  },
  "environmentToolList": {
    "base": {
      "gap": "8px",
      "padding": "16px 18px"
    }
  },
  "environmentLoading": {
    "base": {
      "gap": "9px"
    }
  },
  "environmentToolItem": {
    "base": {
      "gap": "11px",
      "padding": "9px 11px",
      "border": "1px solid var(--df-line)",
      "borderRadius": "8px"
    }
  },
  "environmentToolIcon": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "environmentToolItemDiv": {
    "base": {
      "gap": "4px"
    }
  },
  "environmentToolItemEmAvailable": {
    "base": {
      "text": "#5fcf94"
    }
  },
  "environmentToolItemEmInstalling": {
    "base": {
      "text": "#e4ac5d"
    }
  },
  "environmentToolItemEmMissing": {
    "base": {
      "text": "#e7838b"
    }
  },
  "environmentDialogFooter": {
    "base": {
      "gap": "16px",
      "padding": "10px 18px",
      "borderTop": "1px solid var(--df-line)"
    }
  },
  "environmentDialogFooterSpan": {
    "base": {
      "gap": "7px"
    }
  },
  "environmentDialogFooterDiv": {
    "base": {
      "gap": "8px"
    }
  }
}
```

<!-- theme-file: pages/shell/footer.json -->
```json
{
  "footer": {
    "base": {
      "borderTop": "1px solid #252b3b",
      "background": "#141826",
      "padding": "0 17px",
      "text": "#68738d",
      "paddingBlock": "4px"
    },
    "light": {
      "borderColor": "#dfe4ec",
      "background": "#e9edf3",
      "text": "#78869a"
    }
  },
  "footerB": {
    "base": {
      "text": "#a1abc4",
      "marginLeft": "5px"
    },
    "light": {
      "text": "#5b6e8e"
    }
  },
  "appFooterMeta": {
    "base": {
      "gap": "10px"
    }
  },
  "appFooterVersion": {
    "base": {
      "marginLeft": "3px"
    }
  },
  "appFooterFeedbackTrigger": {
    "base": {
      "gap": "5px",
      "padding": "0 2px"
    }
  },
  "appFooterFeedbackPopover": {
    "base": {
      "gap": "3px",
      "padding": "8px",
      "border": "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))",
      "borderRadius": "9px",
      "background": "rgba(25,30,44,.68)",
      "shadow": "0 14px 32px rgba(0,0,0,.3)"
    },
    "light": {
      "borderColor": "color-mix(in srgb,var(--df-accent) 20%,rgba(86,103,128,.22))",
      "background": "rgba(247,249,252,.72)",
      "shadow": "0 14px 32px rgba(57,72,94,.18)"
    }
  },
  "appFooterFeedbackPopoverAfter": {
    "base": {
      "borderRight": "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))",
      "borderBottom": "1px solid color-mix(in srgb,var(--df-accent) 22%,rgba(255,255,255,.22))",
      "background": "rgba(25,30,44,.78)"
    },
    "light": {
      "borderColor": "color-mix(in srgb,var(--df-accent) 20%,rgba(86,103,128,.22))",
      "background": "rgba(247,249,252,.86)"
    }
  },
  "appFooterFeedbackTitle": {
    "base": {
      "padding": "2px 7px 5px",
      "text": "#7f8aa3"
    },
    "light": {
      "text": "#78869a"
    }
  },
  "appShellFooter": {
    "native": {
      "background": "rgba(20,24,38,var(--df-native-shell-alpha,.28))",
      "borderColor": "rgba(77,88,119,.36)"
    }
  },
  "appShellThemeLightFooter": {
    "lightNative": {
      "background": "rgba(233,237,243,var(--df-native-shell-alpha,.32))",
      "borderColor": "rgba(184,195,213,.5)"
    }
  }
}
```

<!-- theme-file: pages/shell/navigation.json -->
```json
{
  "sidebar": {
    "base": {
      "padding": "24px 13px 14px",
      "borderRight": "1px solid #272c3b",
      "background": "rgba(18,22,34,.7)",
      "shadow": "1px 0 0 rgba(255,255,255,.018) inset"
    },
    "light": {
      "borderColor": "#dfe4ec",
      "background": "rgba(232,236,243,.74)"
    }
  },
  "sideLabel": {
    "base": {
      "text": "#67728d",
      "margin": "0 11px 10px"
    },
    "light": {
      "text": "#7d8899"
    }
  },
  "nav": {
    "base": {
      "gap": "11px",
      "marginBottom": "5px"
    }
  },
  "sidebarPrimaryNav": {
    "base": {
      "gap": "6px"
    }
  },
  "appShellSidebar": {
    "native": {
      "background": "rgba(18,22,34,var(--df-native-shell-alpha,.28))",
      "borderColor": "rgba(77,88,119,.38)"
    }
  },
  "appShellThemeLightSidebar": {
    "lightNative": {
      "background": "rgba(232,236,243,var(--df-native-panel-alpha,.4))",
      "borderColor": "rgba(184,195,213,.5)"
    }
  },
  "hostAppShellThemeLightSidebar": {
    "lightNative": {
      "background": "rgb(235 239 245 / var(--df-native-shell-alpha,.6))"
    }
  },
  "navBefore": {
    "base": {
      "borderRadius": "2px"
    }
  }
}
```

<!-- theme-file: pages/shell/scrollbars.json -->
```json
{
  "browserScrollbarThumb": {
    "base": {
      "border": "3px solid var(--df-color-scroll-track)",
      "borderRadius": "8px"
    },
    "light": {
      "background": "#b9c3d2",
      "borderColor": "#edf0f5"
    }
  },
  "mainBrowserScrollbarTrack": {
    "base": {
      "margin": "7px 2px"
    }
  },
  "mainBrowserScrollbarThumb": {
    "base": {
      "background": "color-mix(in srgb,var(--df-accent) 48%,#3a455f)",
      "border": "2px solid transparent",
      "borderRadius": "999px",
      "shadow": "inset 0 0 0 1px color-mix(in srgb,var(--df-accent) 22%,transparent)"
    }
  },
  "mainBrowserScrollbarThumbHover": {
    "base": {
      "background": "color-mix(in srgb,var(--df-accent) 72%,#6c7895)"
    }
  },
  "browserScrollbarTrack": {
    "light": {
      "background": "#edf0f5"
    }
  },
  "browserScrollbarThumbHover": {
    "light": {
      "background": "#8097bf"
    }
  },
  "browserScrollbarCorner": {
    "light": {
      "background": "#edf0f5"
    }
  },
  "appShellMainBrowserScrollbarThumb": {
    "light": {
      "background": "color-mix(in srgb,var(--df-accent) 42%,#9eabbf)",
      "shadow": "inset 0 0 0 1px color-mix(in srgb,var(--df-accent) 22%,transparent)"
    }
  },
  "appShellMainBrowserScrollbarThumbHover": {
    "light": {
      "background": "color-mix(in srgb,var(--df-accent) 68%,#7187aa)"
    }
  }
}
```

<!-- theme-file: pages/shell/search.json -->
```json
{
  "searchbox": {
    "base": {
      "gap": "12px",
      "padding": "0 15px",
      "paddingBlock": "6px",
      "background": "#191f30",
      "border": "1px solid #353d58",
      "borderRadius": "11px",
      "text": "#929db9",
      "shadow": "0 8px 24px #00000014"
    },
    "light": {
      "borderColor": "#ccd5e3",
      "text": "#728096",
      "shadow": "0 8px 24px rgba(51,69,99,.08)"
    }
  },
  "searchboxFocusWithin": {
    "base": {
      "borderColor": "#7785ff"
    },
    "light": {
      "borderColor": "#6687cf"
    }
  },
  "searchboxInput": {
    "base": {
      "text": "#f2f4ff"
    },
    "light": {
      "text": "#1f2c3e"
    }
  },
  "searchboxInputPlaceholder": {
    "base": {
      "text": "#66718c"
    },
    "light": {
      "text": "#8995a7"
    }
  },
  "searchboxKbd": {
    "base": {
      "background": "#292f44",
      "border": "1px solid #3b435c",
      "text": "#9ca7c6",
      "padding": "3px 6px",
      "borderRadius": "5px"
    },
    "light": {
      "background": "#edf1f7",
      "borderColor": "#d7deea",
      "text": "#687894"
    }
  },
  "resultList": {
    "base": {
      "gap": "6px"
    }
  },
  "result": {
    "base": {
      "gap": "12px",
      "padding": "0 12px",
      "border": "1px solid #292f42",
      "borderRadius": "10px"
    },
    "light": {
      "borderColor": "#dce2eb"
    }
  },
  "resultHover": {
    "base": {
      "borderColor": "#4d5882",
      "background": "#20263a",
      "shadow": "0 10px 24px color-mix(in srgb,var(--df-accent) 9%,rgba(0,0,0,.18))"
    },
    "light": {
      "borderColor": "#a9bddf",
      "background": "#f1f5fc",
      "shadow": "0 10px 24px color-mix(in srgb,var(--df-accent) 8%,rgba(47,61,88,.12))"
    }
  },
  "resultIcon": {
    "base": {
      "borderRadius": "9px",
      "background": "#292f47",
      "text": "#a3adff"
    },
    "light": {
      "background": "#e5ebf7",
      "text": "#5b79c1"
    }
  },
  "resultIconWeb": {
    "base": {
      "background": "#1c3540",
      "text": "#6dd6d4"
    },
    "light": {
      "background": "#e0f0ef",
      "text": "#298c8a"
    }
  },
  "resultIconFolder": {
    "base": {
      "background": "#3b3025",
      "text": "#e8b977"
    },
    "light": {
      "background": "#f5eadb",
      "text": "#b47633"
    }
  },
  "resultCopy": {
    "base": {
      "gap": "5px"
    }
  },
  "resultCopySpan": {
    "base": {
      "text": "#727d98"
    },
    "light": {
      "text": "#7e8b9e"
    }
  },
  "resultGo": {
    "base": {
      "text": "#5d6884"
    },
    "light": {
      "text": "#7b94c2"
    }
  },
  "tip": {
    "base": {
      "marginTop": "22px",
      "gap": "9px",
      "padding": "12px 14px",
      "borderRadius": "9px",
      "text": "#7f8aa6"
    },
    "light": {
      "background": "#e9eef7",
      "text": "#687993"
    }
  },
  "tipIcon": {
    "base": {
      "text": "#a1aaff"
    },
    "light": {
      "text": "#5277c5"
    }
  },
  "empty": {
    "base": {
      "gap": "10px",
      "padding": "65px 0",
      "text": "#707b97"
    },
    "light": {
      "text": "#7f8da2"
    }
  },
  "emptyB": {
    "base": {
      "text": "#c5cbe0"
    },
    "light": {
      "text": "#40516b"
    }
  },
  "applicationSearchbox": {
    "base": {
      "shadow": "var(--df-elevated-shadow)"
    }
  },
  "windowResultHover": {
    "base": {
      "shadow": "0 10px 24px var(--df-ui-hover-shadow)"
    }
  }
}
```

<!-- theme-file: pages/shell/surfaces.json -->
```json
{
  "root": {
    "base": {
      "submissionWarning": "#e5ad46",
      "colorPage": "#10131e",
      "colorRootText": "#edf0fa",
      "colorControl": "#22283b",
      "colorSurface": "#171c2a",
      "colorSurfaceRaised": "#1a2030",
      "colorInset": "#121722",
      "colorBorder": "#353c57",
      "colorBorderSubtle": "#2b3246",
      "colorText": "#c7cee4",
      "colorBody": "#dce2f4",
      "colorStrong": "#f3f5ff",
      "colorMuted": "#77839e",
      "colorSuccess": "#58cf93",
      "colorWarning": "#e7ad58",
      "colorDanger": "#e9747d",
      "colorDangerIcon": "#ff8f86",
      "colorScrollTrack": "#151a29",
      "colorScrollThumb": "#3c486b",
      "colorScrollThumbHover": "#6878c8",
      "buttonSizeCompact": "28px",
      "buttonSizeIcon": "30px",
      "buttonSizeDefault": "34px",
      "buttonSizeDialog": "36px",
      "buttonSizeNav": "40px",
      "buttonSizeToolbar": "48px",
      "buttonPaddingInline": "12px",
      "buttonPaddingCompact": "8px",
      "buttonPaddingDialog": "16px",
      "buttonMinWidth": "88px",
      "buttonDialogMinWidth": "112px"
    }
  },
  "surface": {
    "base": {
      "background": "radial-gradient(ellipse at 78% 5%,rgba(77,94,177,.15),transparent 38%),var(--df-color-page)",
      "border": "1px solid #2b3040",
      "borderRadius": "16px",
      "shadow": "0 18px 54px rgba(2,6,15,.22),0 1px 0 rgba(255,255,255,.035) inset",
      "accentHover": "color-mix(in srgb,var(--df-accent) 84%,white)",
      "line": "color-mix(in srgb,var(--df-accent) 9%,#30374c)",
      "lineStrong": "color-mix(in srgb,var(--df-accent) 30%,#3a435d)",
      "elevatedShadow": "0 1px 0 rgba(255,255,255,.025) inset,0 5px 16px rgba(3,7,17,.08)",
      "controlShadow": "0 1px 2px rgba(3,7,17,.16)",
      "uiHoverShadow": "rgba(2,6,15,.12)"
    },
    "light": {
      "text": "#1d2735",
      "background": "#f3f5f8",
      "scrollbarColor": "#b9c3d2 #edf0f5",
      "borderColor": "#d8dee8",
      "shadow": "0 18px 54px rgba(44,58,84,.13),0 1px 0 rgba(255,255,255,.9) inset",
      "lineStrong": "color-mix(in srgb,var(--df-accent) 28%,#c8d3e2)",
      "elevatedShadow": "0 1px 0 rgba(255,255,255,.72) inset,0 4px 14px rgba(47,61,88,.04)",
      "controlShadow": "0 1px 2px rgba(47,61,88,.08)",
      "uiHoverShadow": "rgba(47,61,88,.12)"
    }
  },
  "appShellMain": {
    "light": {
      "scrollbarColor": "color-mix(in srgb,var(--df-accent) 42%,#9eabbf) transparent"
    }
  },
  "windowSurface": {
    "light": {
      "background": "radial-gradient(ellipse at 78% 5%,color-mix(in srgb,var(--df-accent) 11%,transparent),transparent 38%),#f3f5f8"
    }
  },
  "topbar": {
    "light": {
      "borderColor": "#dfe4ec",
      "background": "rgba(249,250,252,.9)"
    }
  },
  "brandMark": {
    "light": {
      "background": "linear-gradient(145deg,#668de0,#4969b5)",
      "shadow": "0 5px 18px color-mix(in srgb,var(--df-accent) 22%,transparent)"
    }
  },
  "eyebrow": {
    "light": {
      "text": "#5b79c1"
    }
  },
  "subheading": {
    "light": {
      "text": "#68758a"
    }
  },
  "sectionRow": {
    "light": {
      "text": "#4d5c72"
    }
  },
  "muted": {
    "light": {
      "text": "#8490a2"
    }
  },
  "versionPill": {
    "light": {
      "borderColor": "#b8c8e2",
      "text": "#5272b5",
      "background": "color-mix(in srgb,var(--df-accent) 7%,#edf1f7)"
    }
  },
  "toast": {
    "light": {
      "borderColor": "#b8c8e2",
      "background": "#e5ecfa",
      "text": "#2f4d84",
      "shadow": "0 10px 30px rgba(43,66,105,.16)"
    }
  },
  "toastSvg": {
    "light": {
      "text": "#32936f"
    }
  },
  "themeSwitch": {
    "light": {
      "borderColor": "#d1d9e6"
    }
  },
  "appShell": {
    "native": {
      "background": "rgba(16,19,30,var(--df-native-shell-alpha,.28))"
    }
  },
  "appShellTopbar": {
    "native": {
      "background": "rgba(19,23,36,var(--df-native-panel-alpha,.36))",
      "borderColor": "rgba(77,88,119,.42)"
    }
  },
  "appShellThemeLight": {
    "lightNative": {
      "background": "rgb(243 245 248 / var(--df-native-shell-alpha,.6))",
      "borderColor": "rgba(175,188,208,.58)"
    }
  },
  "appShellThemeLightTopbar": {
    "lightNative": {
      "background": "rgba(249,250,252,var(--df-native-panel-alpha,.4))",
      "borderColor": "rgba(184,195,213,.54)"
    }
  },
  "hostAppShellThemeLightTopbar": {
    "lightNative": {
      "background": "rgba(251,252,253,var(--df-native-panel-alpha,.36))"
    }
  },
  "themeAccentPickerButtonSpan": {
    "light": {
      "shadow": "0 0 0 1px rgba(31,42,58,.18),0 2px 7px rgba(43,59,83,.16)"
    }
  },
  "themeAccentPickerButtonActiveSpan": {
    "light": {
      "shadow": "0 0 0 2px var(--df-ui-surface),0 0 0 4px var(--theme-accent-swatch),0 3px 9px rgba(43,59,83,.2)"
    }
  },
  "windowVersionPill": {
    "light": {
      "borderColor": "color-mix(in srgb,var(--df-accent) 28%,#d7deea)"
    }
  }
}
```

<!-- theme-file: pages/shell/transitions.json -->
```json
{
  "reveal": {
    "base": {
      "maskImage": "radial-gradient(circle at var(--df-theme-reveal-x) var(--df-theme-reveal-y),\n    transparent 0, transparent calc(var(--df-theme-reveal-radius) - 28px),\n    rgb(0 0 0 / .58) var(--df-theme-reveal-radius), #000 calc(var(--df-theme-reveal-radius) + 28px), #000 150vmax)",
      "animation": "deskflow-theme-reveal .7s cubic-bezier(.2, .75, .25, 1) both"
    }
  }
}
```

<!-- theme-file: pages/shell/update.json -->
```json
{
  "updateDialogBackdrop": {
    "base": {
      "padding": "24px",
      "background": "rgba(5,8,14,.68)",
      "phoneWidth": {
        "padding": "14px"
      }
    },
    "light": {
      "background": "rgba(38,50,69,.4)"
    }
  },
  "updateDialog": {
    "base": {
      "border": "1px solid var(--df-line-strong)",
      "borderRadius": "8px",
      "shadow": "0 26px 80px rgba(0,0,0,.46)"
    }
  },
  "updateDialogHeader": {
    "base": {
      "gap": "13px",
      "padding": "22px 22px 13px"
    }
  },
  "updateDialogIcon": {
    "base": {
      "borderRadius": "8px"
    }
  },
  "updateDialogHeaderP": {
    "base": {
      "margin": "4px 0 0"
    }
  },
  "updateDialogBody": {
    "base": {
      "padding": "5px 22px 4px"
    }
  },
  "updateVersionFlow": {
    "base": {
      "gap": "10px",
      "padding": "11px 13px",
      "borderRadius": "8px"
    }
  },
  "updateVersionFlowSpan": {
    "base": {
      "gap": "3px"
    }
  },
  "updateVersionFlowEm": {
    "base": {
      "gap": "5px"
    }
  },
  "updateReleaseNotes": {
    "base": {
      "padding": "18px 2px 8px"
    }
  },
  "updateReleaseNotesB": {
    "base": {
      "marginBottom": "10px"
    }
  },
  "updateReleaseNotesUl": {
    "base": {
      "gap": "8px",
      "paddingLeft": "19px"
    }
  },
  "updateVerification": {
    "base": {
      "gap": "11px",
      "padding": "18px 2px 8px",
      "text": "#5fcf94"
    }
  },
  "updateVerificationDiv": {
    "base": {
      "gap": "4px"
    }
  },
  "updateRestartWarning": {
    "base": {
      "margin": "5px 22px 0",
      "gap": "9px",
      "padding": "10px 12px",
      "borderRadius": "7px"
    }
  },
  "updateRestartWarningSvg": {
    "base": {
      "marginTop": "1px"
    }
  },
  "updateDialogFooter": {
    "base": {
      "gap": "8px",
      "padding": "10px 22px 20px"
    }
  }
}
```

<!-- theme-file: pages/shell/utilities.json -->
```json
{
  "toolbar": {
    "base": {
      "gap": "7px",
      "marginBottom": "13px"
    }
  },
  "tool": {
    "base": {
      "border": "1px solid var(--df-ui-border)",
      "shadow": "var(--df-control-shadow)"
    },
    "light": {
      "text": "#53647d"
    }
  },
  "toolHover": {
    "base": {
      "borderColor": "#6674df",
      "background": "#303858",
      "text": "#e6e9ff"
    },
    "light": {
      "borderColor": "color-mix(in srgb,var(--df-accent) 48%,#ccd5e3)",
      "background": "color-mix(in srgb,var(--df-accent) 13%,#f7f9fc)",
      "text": "#385b9c"
    }
  },
  "toolDivider": {
    "base": {
      "background": "#353b50",
      "margin": "0 3px"
    }
  },
  "textAnnotation": {
    "base": {
      "padding": "8px 10px",
      "background": "#191f30",
      "border": "1px solid var(--df-ui-border)",
      "borderRadius": "7px",
      "text": "#e8ebfa",
      "marginBottom": "10px"
    },
    "light": {
      "borderColor": "#ccd5e3"
    }
  },
  "canvasWrap": {
    "base": {
      "border": "1px dashed #363e58",
      "borderRadius": "11px",
      "background": "repeating-linear-gradient(45deg,var(--df-ui-surface),var(--df-ui-surface) 10px,#141927 10px,#141927 20px)"
    },
    "light": {
      "borderColor": "#cbd5e3",
      "background": "repeating-linear-gradient(45deg,#eef1f5,#eef1f5 10px,#e9edf2 10px,#e9edf2 20px)"
    }
  },
  "cameraOrb": {
    "base": {
      "background": "#252c44",
      "border": "1px solid #3b4568",
      "text": "#9da8ff",
      "borderRadius": "18px",
      "marginBottom": "4px"
    },
    "light": {
      "background": "#e6edf9",
      "borderColor": "#c6d5ee",
      "text": "#5d7dc2"
    }
  },
  "rangeControl": {
    "base": {
      "gap": "10px"
    }
  },
  "rangeControlInputTypeRange": {
    "base": {
      "accentColor": "#7e8aff"
    },
    "light": {
      "accentColor": "#5f7fc6"
    }
  },
  "rangeControlOutput": {
    "base": {
      "text": "#b9c2e8"
    },
    "light": {
      "text": "#5873a7"
    }
  },
  "sliderTrack": {
    "base": {
      "borderRadius": "999px"
    }
  },
  "rangeControlInputTypeRangeBrowserSliderThumb": {
    "base": {
      "marginTop": "-5px",
      "border": "2px solid color-mix(in srgb,var(--df-accent) 76%,transparent)",
      "shadow": "0 0 0 3px color-mix(in srgb,var(--df-accent) 18%,transparent)"
    }
  },
  "sliderThumbHover": {
    "base": {
      "shadow": "0 0 0 5px color-mix(in srgb,var(--df-accent) 24%,transparent)"
    }
  },
  "toolHoverDisabled": {
    "base": {
      "shadow": "0 5px 14px color-mix(in srgb,var(--df-accent) 10%,transparent)"
    }
  }
}
```

<!-- theme-file: regions.json -->
```json
{
  "dark": {
    "page": "#10131e",
    "chrome": "var(--df-normal-background)",
    "sidebar": "var(--df-normal-background)",
    "main": "transparent",
    "panel": "var(--df-color-surface)",
    "raised": "var(--df-color-surface-raised)",
    "control": "var(--df-color-control)",
    "inset": "var(--df-color-inset)",
    "dialog": "var(--df-color-surface)",
    "footer": "var(--df-normal-background)",
    "settingsPanel": "var(--df-normal-panel)",
    "devicePanel": "var(--df-normal-panel)",
    "nativePage": "rgb(16 19 30 / var(--df-native-shell-alpha, .6))",
    "nativePanel": "rgb(20 25 37 / var(--df-native-panel-alpha, 0))",
    "nativeDialog": "rgb(20 25 37 / var(--df-native-shell-alpha, .6))",
    "nativeMain": "rgb(16 19 30 / .5)",
    "clipboard": "rgb(20 27 42 / .62)",
    "screenshotPanel": "var(--df-screenshot-control-surface)"
  },
  "light": {
    "page": "#f3f5f8",
    "chrome": "var(--df-normal-background)",
    "sidebar": "var(--df-normal-background)",
    "main": "transparent",
    "panel": "var(--df-color-surface)",
    "raised": "var(--df-color-surface-raised)",
    "control": "var(--df-color-control)",
    "inset": "var(--df-color-inset)",
    "dialog": "var(--df-color-surface)",
    "footer": "var(--df-normal-background)",
    "settingsPanel": "var(--df-normal-panel)",
    "devicePanel": "var(--df-normal-panel)",
    "nativePage": "rgb(243 245 248 / var(--df-native-shell-alpha, .6))",
    "nativePanel": "rgb(251 252 253 / var(--df-native-panel-alpha, 0))",
    "nativeDialog": "rgb(243 245 248 / var(--df-native-shell-alpha, .6))",
    "nativeMain": "rgb(243 245 248 / .5)",
    "clipboard": "rgb(247 250 255 / .72)",
    "screenshotPanel": "var(--df-screenshot-control-surface)"
  }
}
```

<!-- theme-file: scene.json -->
```json
{
  "enabled": false,
  "dark": {},
  "light": {}
}
```

<!-- theme-file: theme.json -->
```json
{
  "schemaVersion": 5,
  "id": "starter",
  "name": "我的主题",
  "description": "独立完整起步主题",
  "version": "1.0.0",
  "format": "deskflow-theme",
  "assets": {
    "logo": "./assets/logo.svg"
  }
}
```

<!-- theme-file: typography.json -->
```json
{
  "appTitle": "var(--df-color-strong)",
  "featureTitle": "var(--df-color-strong)",
  "featureBody": "var(--df-color-text)",
  "description": "var(--df-color-muted)"
}
```

<!-- theme-file: window.json -->
```json
{
  "material": "acrylic",
  "background": {
    "dark": "#2c2e34",
    "light": "#2c2e34"
  },
  "acrylicTint": {
    "dark": "#42464a66",
    "light": "#eff3f8bb"
  },
  "darkMode": {
    "dark": true,
    "light": false
  }
}
```

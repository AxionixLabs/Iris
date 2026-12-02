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

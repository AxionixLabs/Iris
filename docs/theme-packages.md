# Iris 主题包 v5

当前作者格式为 schemaVersion 5，内置 classic / coast / ink 三套主题，包版本以各包元数据为准。主题源码位于 frontend/src/themes/<id>/，每包自行声明区域、亮暗颜色、控件、图标、资源和场景，新增包无需改 App、公共 CSS 或原生主题分支。主题协议与发布/更新清单协议互不相干。

## 作者交付物

- [完整独立指南和模板](../theme-kit/standalone-guide.md)：一份 Markdown 包含使用说明、按页面参数表和全部起步文件，可单独交付和提取。
- [精简开发指南](../theme-kit/guide.md)：给模型和作者读取的规则、工作流与文件职责。
- [独立起步包](../theme-kit/starter/)：直接可用的完整源码，不引用 classic；没有海岛场景依赖。
- [简明说明](../theme-kit/README.md)：创建、编辑、预览、导出与能力边界。
- [实施及验收](theme-authoring.md)：本轮检查项、结果与限制。

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题"
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run theme:preview
```

工作台地址 http://127.0.0.1:5188/theme-kit.html。按中文页面/部件查找，编辑后验证；可在真实页面定位元素、检查亮暗/窄窗口和按钮状态，导出可安装的单文件 `.iristheme`，并保留完整 ZIP 源码出口。可重新导入包含源码的 `.iristheme`；预览不执行导入的场景脚本，打包只编译脚本。原生毛玻璃、绘制算法和额外资源需要安装到宿主验证。所有预览使用模拟 API 和隔离的内存草稿，不能操作真实设备或建单。

## 源码格式

主清单 theme.json 仅有 schemaVersion、id、name、description、version、format、assets。schemaVersion 固定整数 5；format 固定 iris-theme；id 为小写字母开头的字母、数字、连字符，必须等于目录名，不能使用保留值 none。包版本使用三段数字，可带预发布后缀。

| 文件/目录 | 责任 |
| --- | --- |
| colors.json、regions.json | 亮暗基础色、区域背景和原生区域着色 |
| interaction.json、typography.json、icons.json | 交互色、四类文字颜色、图标角色 |
| fonts.json | 当前主题的单一字体家族；可引用 assets/ 中的静态或可变字体文件 |
| window.json | Acrylic/opaque、六位背景色、八位 CSS RGBA 着色与布尔 DWM 模式 |
| controls/ | 普通按钮、确认、取消、删除等用途及输入框、下拉、列表、卡片状态 |
| pages/ | shell、phone、desktop、editor、records、capture、clipboard、packages、settings 的功能区配置 |
| scene.json | enabled 与 dark/light 私有场景色板 |
| index.ts | 唯一入口，自行导入本包配置、样式及资源，默认导出 ThemePackageDefinition |
| assets/ | 本包单层小写图片、字体、品牌图标与可选亮暗封面预览图（`preview-dark.*` / `preview-light.*` / `preview.*`） |

完整固定文件清单及字段路径由 theme-authoring.contract.json 定义，完整模板/参数表见作者指南。当前每包 65 份 JSON，theme.json 11 行，最大配置 351 行。含数字参数键、未知文件/字段、重复 JSON 键、遗漏字段、错误类型、非法引用与循环变量均拒绝。

作者参数按页面分组，例如 pages/records/history.json 的 waitingMessage.base.margin，说明和预览给出“提单记录 → 历史列表 → 等待提示 → 外间距”。内部 CSS 选择器及旧长路径只存在构建契约中，不作为作者接口。属性仍在实际元素、伪元素与媒体条件处绑定，不能提前放到根节点求值。

controls/ 使用 recipe 绑定到既有控件契约；模板是默认示例，允许补充契约中的全部状态属性，新增覆盖在组装、预览和导出时完整保留。共用属性/状态仍按契约校验，未知字段不放行。参数索引同时列出尚未覆盖的可选项，显示“省略（继承）”。

区域样式使用 [CSSTree 的属性值语法校验](https://github.com/csstree/csstree#syntax-matching)，实际 CSS 属性与自定义变量的语义类型共同检查；margin: red 在命令行、构建及工作台均拒绝。样式变量递归检查，页面局部别名只作类型探测，不改变生成 CSS 的局部解析方式；最终计算与布局仍由浏览器预览验收。校验器依赖仅在开发/构建端使用。

字号沿用用户的四类文字设置；字重由全局文字系统固定为标题 700、正文和描述 400。fonts.json 可选择 system 字体或包内一个自定义字体，统一作用于整个 Web 界面；四类文字不能分别选字体。字体只在当前选中主题加载；加载失败会拒绝切换并保留已生效主题。Windows 原生标题栏和代码等宽内容继续使用系统字体。typography.json 仍决定四类文字颜色。区域背景使用 regions；交互强调使用 interaction；新控件优先消费 controls 和 data-control/data-variant。业务文字使用中性颜色，状态色保留成功、警告和错误语义。减少动态效果、高对比度和业务布局边界由应用统一维护。

fonts.json 字段为 family、source、weight、style。自定义字体资源须位于 assets/，支持 woff、woff2、ttf、otf；静态字重填 100 到 900 的整百值，可变字体填合法区间，例如 `100 900`。字体名称只允许字母、数字、空格和连字符。入口以 import.meta.glob 解析 logo 与字体 URL，主题管理器使用 FontFace 加载，并给 CSS 注册包 ID 隔离的家族名，避免不同包的同名字体冲突。未使用自定义字体时 family 为 system 且 source 必须为空。

## 包入口与场景

```typescript
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})
export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest} satisfies ThemePackageDefinition
```

截图工具栏的钉图按钮使用公共图标角色 `pin`，默认显示图钉。主题可在包入口的运行时 `icons.pin` 提供自定义图形。v5 的 `icons.json` 保持原有字段集合。

两个 query import 由构建器生成配置/CSS，不是磁盘文件。运行时可选 icons、Brand、loadScene、activate；loadScene 必须延迟导入包内场景。相对代码引用只允许包内文件及 ../types。可选磁盘代码为 styles.css、palette.ts、scene.tsx、renderer.ts、decorations.ts、decoration-atlas.ts；不得随意创建额外代码文件名。

`activate()` 在主题应用到窗口后调用，可返回清理函数；切走、同 ID 更新和窗口卸载时清理观察器、事件与临时样式。不要在入口模块顶层启动 DOM 观察或全局事件，已导入模块会被缓存。墨隐按此约定管理选择纹理。

海岛仍完整持有 scene.tsx、renderer.ts、decorations.ts、decoration-atlas.ts、styles.css；palette.ts 读取自己的 scene.json。鸟、船、树由包内 Canvas 程序生成纹理，没有外部参考包资源。新增主题可以自行提供绘制代码，只改该主题包；纯 JSON 不会自动生成新布局或绘制算法。

场景的 `ThemeSceneProps` 可收到一次性的 `entrance?: {key, complete}` 入场请求。仅当前窗口主动切换到另一主题包且目标有场景时提供；启动恢复、外部配置同步、亮暗切换和普通切页不创建请求。包内决定是否播放、如何播放以及时长；完成或跳过后调用 `complete()`，过期请求不会清除新请求。入场不得阻塞控件交互，卸载须清理定时器和绘制，减少动画、隐藏窗口与高对比度时应直接显示最终状态。该运行时参数没有新增 manifest 或发布清单字段。海岛示例与验收见 [海岛入场动画](coastal-entrance.md)。

此外，`ThemeSceneProps` 还会收到可选的 `appFocused?: boolean`，由原生宿主基于整个 Iris 进程的激活状态（`WM_ACTIVATEAPP` 与前台窗口 PID）通过 `get_window_visibility` / `host-visibility-changed` 通道统一透传。带动画场景做失焦降帧、休眠或切回迎候判断时，应优先使用 `appFocused`（未传入时再回退至 `window.focus`/`blur` 与 `document.hasFocus()`），避免切换到其他 Iris 独立弹窗时误降帧；`window.blur` 仅用于清理当前窗口的悬停指针等局部交互状态。该字段同样不新增 manifest 或发布清单字段。

需要在原主题上播放前奏时，可给场景组件附加可选的 `Scene.Entrance` 组件，接收 `ThemeEntranceProps` 的 `tone`（目标亮暗模式）、`visible` 与 `complete(skipReveal?)`。资源准备好后，管理器将其挂在仍使用原主题的主窗口中；调用 `complete()` 后才应用目标主题。隐藏、减少动画或高对比度时调用 `complete(true)`，同时跳过后续场景显现。前奏必须使用自己声明的色板，不能依赖当前文档已经应用目标主题；独立窗口不加载或播放前奏。没有该静态组件的主题沿用直接应用流程。

需要连续绘制时，`Scene.Entrance` 可以引用场景组件本身，组件通过 props 区分前奏和常态阶段。管理器按主题包 ID 保留 React key，并在目标主题提交时才结束前奏；两阶段使用同一组件时，Canvas、动画时钟与本地状态可继续使用，避免卸载重建产生断帧。

运行时 `.iristheme` 的完整 CSS 在目标主题提交后才生效。前奏依赖的定位、尺寸、层级和关键帧应由场景组件自身随挂载提供，并在卸载时清理；不能依赖当前未激活的包样式。海岛和墨隐在 JSX 内使用包内作用域的 `<style data-scene-styles>` 提供这些规则，继续保持旧主题在前奏阶段有效。回归入口为 `frontend/tests/themeEntrance.production.mjs`，直接读取构建产物中的真实 `.iristheme`。

资源扩展名允许 ico、svg、png、jpg、jpeg、webp、avif、gif、woff、woff2、ttf、otf。logo 声明 ./assets/<文件名>，缺失会拒绝；浏览器加载失败时使用 icons.brand。公共图标名称见完整指南中的图标表，新增 SVG 在本包入口注册。

设置页首分类为「外观与布局」（四类字号的「字体」分组与「界面缩放」选项仅在开启调试模式时显示）；「界面风格」列表使用 `data-control="card"` 卡片呈现（上方 16:10 封面图 + 底部仅含主题名称的标题栏，使用 `var(--df-color-surface)`、`var(--df-accent)`、`var(--df-ui-accent-icon)` 与 `var(--df-text-feature-body)`）。主题包在 `assets/` 下放置 `preview-dark.(webp|png|jpg|jpeg|avif|svg)` 与 `preview-light.*`（或共用 `preview.*`）即可在构建目录、`.iristheme` 开发服务及原生宿主的 `ThemeBundleStore` 中自动识别为封面图，无需扩展清单字段；未提供封面图时按亮暗模式回退为居中 `mark.svg` / `logo` 叠加强调色径向光晕。`pages/settings/appearance.json` 中的 `sceneThemeOption.base.padding` 与 `sceneThemeSwatch.*` 作为契约兼容字段保留，卡片几何与状态仍由 `controls/card.json` 控制。

## 编译、加载与兼容

源文件 → theme-source.mjs 按固定映射组装 → 完整渲染校验 → 本包虚拟配置/CSS → index.ts 动态导入 → ThemeManager/Provider → 各窗口。同一页面不会预先加载所有包；场景只在主窗口需要时加载，独立窗口加载基础配置、图标、品牌。

正式构建默认仅产出离线兜底主题 `frontend/dist/themes/classic.iristheme`，其余主题与线上更新统一由原生宿主按需从 `http://192.168.2.82/iris/themes/index.json` 拉取并在校验文件大小与 SHA-256 后安装到用户目录 `themes/online/`（可通过环境变量 `IRIS_BUNDLE_ALL_THEMES=1` 在构建期全量打出所有内置 `.iristheme` 供主题包服务端分发）；不再另外输出 `<id>/theme.json` 或将全部主题编进业务 JS。包内 `compiled/theme.json` 是聚合机器文件，供宿主读取材质与颜色，不能手工编辑或作为作者模板。原生 ThemePackageCatalog 先校验包，再从运行缓存读取材质；前端和宿主需一起构建。v4 单文件包不能直接使用，应转成完整 v5 结构；没有旧字段别名或静默兼容层。

契约职责：theme-authoring.contract.json 固定作者文件、短路径、页面说明与内部映射；theme-package.contract.json 固定编译后的渲染形状、CSS 绑定与变量白名单。二者不参与主业务 JS，参数索引和预览工具仅开发服务可用，不随正式入口加载。

验证：validate:themes、typecheck、build；再检查亮/暗、宽/窄、状态、相关弹窗和独立窗口。作者工具的字段说明覆盖率不是“任意设计可纯 JSON 实现”的比例；真实支持边界见完整指南，不把属性色块替代实际页面验收。

## 单文件交付、安装与版本管理

[单文件包协议与验收](theme-bundle-migration.md) 固定容器结构、SDK、缓存、可信策略和命令。作者可继续维护分文件源码；希望一次只提交一个文件时，将导出的 `<id>.iristheme` 放在 `frontend/theme-bundles/`，开发服务和构建自动发现。不要与源码目录主题重名。内置源码保留用于代码评审与场景开发，现有源码不会自动删除。

客户端在“设置 → 系统设置”中，只有开启会话调试模式才显示“导入主题包 / 导出当前主题包”；两条原生接口也检查同一个调试状态。导入成功广播目录变更，所有已打开窗口刷新；同 ID 的新哈希准备成功后替换，失败保留当前画面。普通模式可选择已安装主题，但不能导入或导出。

应用自带包受安装来源信任；外部 JS 主题仅在调试模式下由用户主动导入可信文件。SHA-256 校验用于完整性，不是作者签名或脚本沙箱。SDK 共享应用 React/JSX 与模块重试传输，避免第二份 React；客户端无需 Node/Vite，也不执行 TS/TSX。

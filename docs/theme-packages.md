# DeskFlow 主题包

主题包协议固定为 schemaVersion 2，源文件目录为 frontend/src/themes/：

- classic/：经典主题包，包含固定文件 theme.json、index.ts 和 assets/logo.ico。
- coast/：海岛主题包，包含固定文件 theme.json、index.ts、styles.css、palette.ts、scene.tsx、renderer.ts、decorations.ts、decoration-atlas.ts 和 assets/logo.ico。
- themePackages.ts：轻量目录、预览及公共变量解析入口，不同步导入各包运行时。
- themePackageRegistry.ts / themePackageLoader.ts：自动发现包入口、按需导入、缓存与失败重试。
- ThemeBootstrap.tsx / useThemeManager.ts：首次主题就绪、切换准备、统一应用及跨窗口同步。
- theme-package.contract.json：主题包文件和清单字段的唯一机器可读契约。
- theme-package-validator.mjs：构建前和手动校验共用的实现。

海岛包的完整实现均位于 coast/ 内：

- index.ts：唯一运行时入口，必须 default export ThemePackageDefinition；导入自身清单、样式和资源，使用 loadScene 延迟加载场景。相对代码引用只能指向包内文件和共享的 themes/types.ts，React 等公共依赖继续共用。
- theme.json、palette.ts：区域、字体颜色、图标、原生窗口材质与海岛配色。
- scene.tsx：场景生命周期、布局避让、可见性与动画开关。
- renderer.ts：WebGL2 海水、岸线、海浪和场景合成。
- decorations.ts：鸟、船、树的位置、数量、动画和实例绘制。
- decoration-atlas.ts：用 Canvas 绘制鸟、帆船和棕榈树并生成纹理图集。这些资源在运行时生成，没有单独的 PNG/SVG 素材文件。
- styles.css：海岛专属区域材质与样式。

每份清单包含包标识、名称、版本、区域配置、亮暗配色、四类文字颜色、图标映射和品牌资源。它们都由实际组件消费。

theme.json 只允许固定顶层字段：schemaVersion、id、name、description、version、format、regions、tones、typography、icons、assets、window，interaction、palette、metrics、effects，以及可选的 scenePalettes。未知顶层字段、未知区域字段、未知文字字段、未知图标角色和错误类型都会被拒绝。

schemaVersion 当前固定为整数 2；format 当前固定为 deskflow-theme；id 必须与包目录相同，只允许小写字母、数字和连字符，且 none 是保留值；version 使用三段数字版本，可带预发布后缀。

| 配置 | 生效范围 |
| --- | --- |
| tones.dark / tones.light | 表面、边框、中性文字、状态色和滚动条基础配色 |
| regions.dark / regions.light | 以下区域的背景与材质，可填 CSS 颜色、渐变或变量引用 |
| typography.appTitle | 品牌名称和应用标题颜色 |
| typography.featureTitle | 页面、分组和弹窗标题颜色 |
| typography.featureBody | 按钮、字段、列表等正文颜色 |
| typography.description | 辅助说明和元数据颜色，业务状态仍可使用状态色 |
| icons | 全项目 Lucide 图标的角色映射，包括主页面、截图、剪贴板和弹窗 |
| assets.logo | 标题栏和关于区域的品牌图片；必须指向包内 assets/ 的资源，加载失败时显示 icons.brand |
| scenePalettes | 海岛渲染器、场景预览及海岛材质共用的海水、陆地和装饰物配色 |
| window.material | 原生窗口使用 acrylic（Windows 毛玻璃）或 opaque（不透明场景） |
| window.background.dark / light | 原生窗口的实色底色，使用六位十六进制颜色 |
| window.acrylicTint.dark / light | Acrylic 着色，CSS #RRGGBBAA，宿主转换为 Windows ABGR |
| window.darkMode.dark / light | 原生 DWM 的暗色标记，布尔值 |
| interaction.dark / light | 完整强调色、交互状态与截图预览暗化；字段见下文 |
| palette.dark / light | 基础颜色表达式，固定 color001…color759，输出 --df-palette-colorNNN |
| metrics | 尺寸、间距、圆角和描边，输出 --df-metric-<key> |
| effects.dark / light | 阴影、动效时长和缓动，输出 --df-effect-<key> |

固定文件规则：每个包必须有 theme.json 和 index.ts；可选文件只有 styles.css、palette.ts、scene.tsx、renderer.ts、decorations.ts、decoration-atlas.ts。资源只能放在 assets/ 下，使用小写文件名和 ico、svg、png、jpg、jpeg、webp、avif、gif、woff、woff2、ttf、otf 扩展名；logo 必须通过 ./assets/<文件名> 声明。未声明的文件、目录、大小写变体和主题包外部代码引用都视为不兼容。

区域配置包括：page（应用背景）、chrome（标题栏）、sidebar（侧边栏）、main（内容区）、panel（通用面板）、raised（浮起表面）、control（控件）、inset（内嵌表面）、dialog（弹窗）、footer（状态栏）、settingsPanel（设置卡片）、devicePanel（设备卡片）、clipboard（剪贴板）、screenshotPanel（截图浮层）。

Windows 原生毛玻璃还使用 nativePage、nativePanel、nativeDialog、nativeMain，分别控制主窗口、内容面板、独立弹窗和内容区域的着色。经典主题保留现有的 --df-native-shell-alpha 和 --df-native-panel-alpha；海岛主题使用场景材质。配置普通区域时，请同时检查对应的原生区域。

加载链路为保存的 scene_theme/theme → 自动发现的轻量目录 → 动态导入选中包 index.ts → ThemeManager → ThemePackageProvider → 各窗口的 styleVariables、主题组件和图标。包内 loadScene 只在主窗口需要场景时调用，截图、剪贴板及其他独立窗口只加载基础配置/图标/品牌。经典保留旧保存值 none，其他主题直接保存包 ID，不再限制为 coast。主题切换、重新打开窗口和重载时都从同一配置恢复。React Portal 继续继承主题上下文，独立 WebView 窗口则各自加载保存的配置。

业务组件从 themes/icons.tsx 导入图标，继续使用原来的尺寸、className、ref 和事件属性。修改清单的 icons.phone、icons.refresh、icons.close 等映射即可替换所有对应图标；内置图形名称见该文件的 themeIconRegistry。主题也可在自身 index.ts 的 icons 中提供全新的 SVG 组件，然后在自身清单中引用，无需修改公共图标注册表。图标的颜色、悬停、禁用和焦点继续使用语义变量及控件状态规则。

桌面工具和 PC 提单窗口也通过同一入口读取图标，新增公共角色 chevron-up、clock3、file-search 和 info，分别对应收起日志、发生时间、日志定位和应用信息；每份主题清单均应提供这些角色。

## 新增主题只改主题包

1. 在 frontend/src/themes/ 新增一个目录，例如 aurora；复制经典清单作为完整配置起点，并将 id 改成 aurora。ID 必须与目录同名，使用小写字母、数字和连字符，不能使用保留值 none。
2. 在包内修改 theme.json 的名称、描述、区域、文字颜色、图标和原生材质。
3. 保留必需的 index.ts，默认导出 ThemePackageDefinition：manifest 为必填，必须导入自身 theme.json 并将 assets.logo 解析为构建后的资源 URL；icons、Brand、loadScene 可选。loadScene 动态导入自己的场景组件，不能在入口顶层静态导入绘制模块。类型位于 themes/types.ts，模板见下文。
4. 样式使用 html[data-theme-package="aurora"] 限定作用范围，保证切换后不会影响其他主题。CSS 可以定义新的区域材质、形状、背景与装饰；文字继续使用四类全局角色。Scene 通过 tone、visible、videoActive、layoutKey 获得运行状态；不可见时应暂停动画并在卸载时释放资源。
5. 图片、字体和程序绘图资源放在自己的 assets/ 中。assets.logo 可使用 ./assets/logo.svg 这类包内相对路径，构建器自动生成资源 URL；CSS 和组件也可以直接导入包内资源。
6. 重新构建前端及宿主资源。设置页自动出现新主题；新增主题不需要修改 App.tsx、设置页、公共 CSS、图标注册表、Vite 配置或原生代码。

包入口模板（存在 styles.css、scene.tsx 时）：

```ts
import manifest from './theme.json'
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import './styles.css'

const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})
export default {
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.AuroraScene),
} satisfies ThemePackageDefinition
```

纯静态主题省略 loadScene 和对应场景文件；自定义 icons/Brand 直接在包入口提供。这里的资源 URL glob 只属于当前包，包入口被选中后才执行；真实图片和字体仍在实际使用时读取。ThemeManifest 断言用于处理 TypeScript 对 JSON 字面量的类型扩宽，构建校验器仍严格检查实际 JSON。

JSON schemaVersion 仍为 2，字段和包文件名称不变；旧的默认导出空对象或直接导出 Scene 的入口需要改为上述运行时结构。运行时固定字段记录在 contract.runtime；静态检查要求入口导入自身清单，动态导入也不得越出包目录，加载时继续检查身份、资源解析及未知入口字段。

构建器自动将每包的 theme.json 输出到 frontend/dist/themes/<id>/theme.json。原生宿主从这份包内元数据读取可用 ID、窗口材质和底色，因此后续添加主题也不需要修改宿主中的主题名单或颜色常量。

校验在 npm.cmd run build 的 Vite 插件阶段自动执行；也可以单独运行 npm.cmd run validate:themes。校验失败会列出包目录、文件路径和字段路径，构建会立即停止。

文字字号和字重继续由现有四类全局文字配置控制，颜色全权由包内亮暗配置决定；旧 theme_accent 不再读取或写入，设置页不再提供主题色选择。主题包只选择颜色，不新增文字类别或局部字号。

当前为随应用构建的内置主题源文件，修改后需重新构建前端；尚无外部主题导入或 ZIP 安装功能。

“只改主题包”指源码扩展边界。应用安装后直接复制主题 ZIP 并即时加载，属于另一套尚未实现的安装机制。

验证命令：npm.cmd run validate:themes、npm.cmd run typecheck、npm.cmd run build、node --test frontend/tests/*.test.mjs。实际渲染回归为 frontend/tests/themePackages.browser.mjs，沿用 DESKFLOW_PLAYWRIGHT_MODULE 和 DESKFLOW_UI_TEST_URL 环境变量，覆盖主题切换、清单配置修改、原生材质和独立窗口。

themeExtension.browser.mjs 会临时增加第三个完整主题目录，验证自动发现、设置入口、自定义场景/图标/图片/CSS、亮暗模式、切换与重载、截图浮层和原生元数据输出；完成后自动清理该测试主题。测试后重新构建前端以移除构建产物中的临时主题。

按需加载验收见 [主题包加载记录](theme-package-loading.md)。themeLoading.browser.mjs 验证启动等待、请求隔离、失败重试、保存回滚及配置竞争；themeLoading.production.mjs 使用真实生产分块和内存模拟 API 验证资源请求、五类独立窗口与每个 JS 小于 500 kB，不连接真实业务服务。

页面场景区域统一使用 `data-scene-region`、`data-scene-key` 和 `data-scene-decoration`，定义和现有接入范围见 [页面场景区域标记](scene-region-markers.md)。新页面按功能分组声明语义，不需要向海岛追加业务类名白名单。该约定属于页面 DOM，不扩展主题 JSON 清单字段；独立弹窗和截图仍按各窗口的原有场景策略执行。

## v2 解析与固定参数

所有字段与键名以 theme-package.contract.json 为准；v1 会明确拒绝，需要按经典 v2 包补齐协议。version 为包版本，schemaVersion 为协议版本，不代表发布更新字段。

interaction 的固定字段：accent、foreground、hover、pressed、soft、muted、border、background、icon、hoverBackground、hoverBorder、disabledBackground、disabledText、focus、captureDim。普通文字使用 typography 与中性颜色，强调色用于按钮、图标、边框和反馈。

palette 为共享旧样式提供完整基础色，dark/light 分别有相同的固定键集合。它是迁移期间保留原外观的基础调色板，语义别名仍是组件消费入口；新增基础键必须同步协议，不能在组件里直接写色值。metrics 固定键以 space/radius/stroke/button 为前缀；effects 固定键以 shadow/duration/easing 为前缀，当前完整键表由机器契约维护。包内可使用不同值，但不得删除公共消费键。

ThemeManager 每个 WebView 一份，按序保存主题偏好、处理失败恢复与外部配置；宿主 config-updated 广播在窗口之间同步，页面只消费解析结果。四类字体由用户设置覆盖对应字号/字重，无法通过包增加文字类别。

系统 forced-colors 优先于包的装饰颜色，使用 Canvas/CanvasText/Highlight 等系统语义色；减少动态效果会将非必要动效时长设为 0 并暂停装饰。Windows 高对比度关闭原生毛玻璃，退出后恢复包材质。亮暗模式继续由现有设置选择。

真实截图、视频和用户标注颜色不属于界面主题；captureDim 只控制编辑预览暗化。

迁移顺序、逐项自测和原生专项命令见 [主题系统迁移记录](theme-system-migration.md)。

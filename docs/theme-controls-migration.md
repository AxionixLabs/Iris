# 控件主题迁移

当前作者接口已升级为 [v5 分文件格式](theme-packages.md)，完整模板与按页面参数见 [独立指南](../theme-kit/standalone-guide.md)。本文后续为对应阶段的实施记录；其中聚合 theme.json 路径不能用于当前源码编辑。

本轮将控件外观按“类别 → 用途变体 → 状态 → 属性”归一。主题包负责视觉，公共组件负责原生 HTML 行为、禁用、忙碌与可访问性，页面只声明用途；海岛绘制与按需加载边界不变。

本文记录 v3 控件接入。之后已完成 [v4 语义键收尾](theme-semantic-tokens.md)，移除全部编号参数及旧基础表；现行入口和参数以主题包规范为准。下文测试数量属于控件接入阶段。

## 固定契约

主题协议升级为 v3，新增必填 `controls.dark / controls.light`，同步两份内置包、类型、构建校验与宿主版本识别。v2 包需按新契约补齐，不能静默忽略控件配置。发布更新清单不受此变更影响。

- `button`：normal、confirm、cancel、delete、deleteConfirm、icon、iconQuiet。普通确认与危险确认独立；状态为 default、hover、pressed、focus、selected、disabled、loading。
- `field`：文本、搜索、密码与多行输入共享外观；default、hover、focus、disabled、readOnly、error。
- `dropdown`：trigger、popup、option；展开、选中、错误与禁用各自声明。原生 select、普通下拉和可搜索下拉继续保留各自行为。
- `listItem`：列表项的 default、hover、selected、focus、disabled。
- `card`：卡片的 default、hover、selected、focus、disabled；普通卡片不会因为有 hover 配置自动变成可点击控件。
- 标题沿用 `typography` 的四类颜色和全局四类排版，不增加局部字号。

视觉属性固定为 background、text、icon、border、shadow、opacity；几何与动效使用具名 radius、gap、paddingInline、borderWidth、transitionDuration、transitionTiming。基础状态完整，变体只覆盖差异，解析器展开继承；禁止编号颜色引用进入新控件树。CSS 合法性、未知字段、空值、变量引用及循环引用均需校验。

## 顺序与验收

每项通过自测后再进入下一项。

1. [x] v3 控件契约、内置包、变量解析与失败用例。21 项专项单测、包校验和类型检查通过。
2. [x] 公共按钮和用途声明，旧视觉选择器退出已接管控件；四种主题/亮暗组合验证删除悬停、图标、圆角/间距隔离与危险确认/取消。
3. [x] 输入框、下拉触发器/菜单/选项；四种组合验证焦点、展开、选中、只读和错误。状态选择器使用相同优先级，按明确顺序应用，避免 hover 覆盖展开态。
4. [x] 列表、卡片沿用四类文字颜色；按钮 gap/radius 独立。四种组合验证卡片材质/圆角和导航选中状态；移除 463 条失效控件选择器。静默图标按钮使用 iconQuiet，保留截图历史展开按钮悬停无背景的约定。
5. [x] 包内修改隔离验证，经典/海岛亮暗、主窗口/独立窗口/截图、窄窗口/大字号/重载、按需加载与原生冒烟，更新规范。

## 本轮验证

- 67 项单元测试通过，包括变体隔离、圆角/间距解耦、固定结构拒绝和语义别名循环检测。
- 13 个控件浏览器场景通过：真实删除/确认/取消按钮、SVG 图标、下拉展开/选中、只读/错误、忙碌禁用、大字号、窄窗口、系统高对比度、重载、非法 CSS 回退和剪贴板组合输入焦点。
- 52 个主题回归场景通过：两包亮暗、包内配置变更、原生/浏览器材质、独立记录/监听/剪贴板窗口与截图原始像素。
- 开发加载 12 个场景、生产加载 10 个场景及新增第三主题目录扩展测试通过。包入口、场景和五类独立窗口仍按需读取；最大 JS 为约 296.53 kB，未放宽 500 kB 提醒阈值。
- 隔离原生宿主完成全 C# 编译、两包×两模式、窗口材质/tint、五类独立窗口、截图夹具、关闭重开与 WebView 重载。
- validate:themes、typecheck、build 通过，未覆盖运行中的主程序。发布协议和 user-guide 不在本轮改动内。

主按钮默认/悬停/按下的文字对比度均以实际渲染值验证至少 4.5:1。修正海岛暗色主按钮的前景色及经典按下/海岛亮色悬停配色。卡片使用 region 延迟读取所在区域材质；旧样式排除控件时使用零优先级的 :where，避免影响独立窗口的既有材质级联。另移除 34 条旧导航图标颜色选择器，让图标状态配置实际生效。

复现命令（浏览器测试需要 DESKFLOW_PLAYWRIGHT_MODULE 指向已安装 Playwright，开发测试使用本地 Vite）：

```powershell
node --test frontend/tests/*.test.mjs
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
node frontend/tests/themeControls.browser.mjs
node frontend/tests/themePackages.browser.mjs
node frontend/tests/themeLoading.browser.mjs
node frontend/tests/themeExtension.browser.mjs
# 扩展测试清理临时源包后重新构建，避免 dist 残留测试主题
npm.cmd --prefix frontend run build
node frontend/tests/themeLoading.production.mjs
.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly
git diff --check
```

## 边界

v3 当时保留的旧基础表已在 v4 收尾中移除。控件继续使用 controls，场景外区域、业务状态展示、媒体覆盖和窗口过渡使用 styles 的具名路径，未保留编号兼容别名。

`docs/user-guide/` 保持原样。本轮不发布安装包，不替换正在运行的宿主。

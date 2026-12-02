# 主题系统迁移与逐项验收

当前作者接口已升级为 [v5 分文件格式](theme-packages.md)，完整模板与按页面参数见 [独立指南](../theme-kit/standalone-guide.md)。本文后续为对应阶段的实施记录；其中聚合 theme.json 路径不能用于当前源码编辑。

日期：2026-11-30。依据：当前主题设计调研及用户要求“颜色全权交给主题包”“按文档逐项实现，每项自测通过后再继续”。

本文保留主题 v2 第一阶段实施及当时验收。随后完成了按需加载、v3 控件接入和 [v4 语义键收尾](theme-semantic-tokens.md)，原编号表、同步目录和约 645 kB 单包均已替代。第一阶段只是将值归入包内，语义改造当时尚未完成；当前以 [主题包规范](theme-packages.md) 为准。下文历史测试数量、构建提醒与运行实例状态不作为当前状态。

## 目标与边界

- 移除设置页主题色选择；旧 theme_accent 不再参与解析或写入。
- 每包提供亮暗颜色、完整交互状态、基础设计 Tokens、原生材质；所有窗口使用同一解析链路。
- 建立 ThemeManager，负责主题配置解析、保存、失败恢复、系统偏好和跨窗口配置接收；原生广播继续承担不同 WebView 间同步。
- 保留经典/海岛风格、四类字号/字重设置和场景语义标记；截图、视频像素与用户标注颜色是内容，不随主题修改。
- 保留自动发现和包内场景/图标/品牌能力；新增主题只修改主题目录，重新构建生效。
- 本任务不引入 Fluent UI 组件库，不修改发布更新清单协议，不停止或替换用户正在使用的宿主。

现有未提交修改：frontend/src/styles/main-window.css、native-host/tests/CoastalThemeSmoke.cs，以及两份文档。实施保留其内容。

## 实施顺序和验收门槛

每项完成后填写实际命令、结果和限制；失败先修复，不进入下一项。前端项目每项执行 validate:themes、typecheck、build、相关单元测试和 git diff --check。涉及界面时补浏览器渲染；涉及 Windows 时使用隔离测试宿主，不覆盖正在运行的 EXE。

| 项目 | 内容 | 专项验收 | 状态 |
| --- | --- | --- | --- |
| 1 | 升级主题包 v2，包内强调色/状态色，移除设置入口和旧强调色配置 | 两套主题亮暗模式、旧配置不影响颜色、清单错误拒绝、设置入口消失 | 已通过 |
| 2 | ThemeManager 统一状态、字体/透明度组合、保存回滚与配置同步 | 保存成功/失败/快速操作、外部更新、无效主题回退、字体只映射四类变量 | 已通过 |
| 3 | 公共 CSS 颜色迁入包内基础 Tokens，组件消费语义颜色 | 应用 CSS 无界面颜色字面量；两套主题、独立窗口、状态与内容像素回归 | 已通过 |
| 4 | 原生 Acrylic 着色与暗色标记来自包，配置/窗口同步 | C# 编译、主题目录与 tint 测试、材质切换、独立窗口及兼容分支 | 已通过 |
| 5 | 圆角/间距/描边/阴影/动效 Tokens 与系统无障碍策略 | 包内修改影响控件；减少动画、高对比度；新主题目录自动发现 | 已通过 |
| 6 | 文档、协作约定和全量回归收尾 | 前端全部测试、主题渲染/扩展测试、原生专项、无旧配置消费、构建产物清理 | 已通过 |

## v2 主题协议设计

theme.json 的 schemaVersion 改为 2，严格拒绝 v1，避免旧包遗漏状态参数却静默使用另一套颜色。现有包同步升级。版本号 version 仍表示包版本，schemaVersion 表示协议版本。

在既有字段外增加：interaction（dark/light 下的强调色、前景色和控件状态）、palette（包拥有的基础颜色表）、metrics（尺寸/间距/圆角/描边）、effects（阴影、时长、缓动）。window 增加 acrylicTint 和使用亮暗主题的 DWM 标记。所有新增字段均属于本地主题协议，与 Version.json 发布协议无关。

基础颜色 → 语义变量 → 控件。公共混色公式可引用包内颜色；对完整交互状态优先使用包内显式值。遗留组件直接色值归入包内基础调色板，并固定键名，保持现有亮暗效果且允许主题修改。特殊海岛场景继续使用 scenePalettes。

## 管理与兼容策略

- ConfigStore 仍保存 scene_theme、theme、四类字体等偏好；移除 theme_accent 的可写入口，读取历史值时不使用该字段。
- ThemeManager 生成 resolved theme：包、模式、颜色变量、字体变量、窗口参数；页面不再自行选取强调色。
- 先应用用户选择并保存，失败恢复；按序保存，外部配置更新采用新状态；不同窗口通过现有原生 config-updated 广播同步。
- 包无效时构建拒绝；配置指向缺失主题时回退 classic。
- 强制对比度采用系统语义色，减少动画按系统偏好禁用非必要动效；不新增第五类文字。

## 自测记录

后续每项在此追加实际结果，完成后更新上表。

### 项目 1

v2 interaction 提供完整状态；设置选择器、旧列表与配置写入已移除。经典使用原橙色，海岛使用亮暗分别校准的青色。旧 theme_accent 被忽略。修正语义面板规则，使设备和设置区域继续读取各自包内材质。

自测：validate:themes、typecheck、build、49 项单元测试、48 个主题浏览器场景通过；原生全源码编译及 ThemeCatalogOnly 通过。浏览器保留不同旧 theme_accent 输入，验证结果始终等于包内颜色。构建仅有既有大于 500 KB 提醒。完成后进入项目 2。

### 项目 2

ThemeManager 按序保存、失败回滚，外部配置更新优先于过期保存响应；useThemeManager 统一主题选择、四类文字、透明度、DOM 属性与动画。业务配置继续由 App 管理，主题模块只处理允许的偏好键，旧强调色和令牌不会进入主题保存请求。

自测：3 项 ThemeManager 单测验证顺序保存、回滚、外部更新、不相关字段过滤和四类字体；validate:themes、typecheck、build、48 个主题浏览器场景通过。完成后进入项目 3。

### 项目 3

共享 CSS 中 759 个不同的基础颜色表达式迁入各包 palette.dark/light，固定键 color001…color759；这些是保留历史外观的基础色，控件仍通过既有语义变量/选择器取值。每包完整拥有基础值，后续主题可独立修改。页面和 Portal 文档根使用同一组基础变量，截图预览暗化也来自包内 captureDim，用户标注与真实图片不改色。

自测：53 项单元测试通过（含共享 CSS 无十六进制/rgb 字面量的守卫）；validate:themes、typecheck、build、48 个主题浏览器场景和 diff --check 通过。基础调色板增加了包大小，构建仍有既有 chunk 大小提醒；后续可在不改协议键名的前提下整理未使用的历史规则。完成后进入项目 4。

### 项目 4

window.acrylicTint 使用 CSS #RRGGBBAA，宿主转换为 Windows #AABBGGRR；window.darkMode 为各模式的布尔值。窗口缓存只更新着色和模式参数，切换颜色不重建毛玻璃；Win10 拖动降级复用当前包 tint。主窗口及独立窗口读取同一目录和参数。

自测：validate:themes、typecheck、build、8 项相关单测、全 C# 编译通过；隔离宿主 ThemeSystemOnly 实际完成两包×两模式、原生 tint/mode/material、日志/提单记录/剪贴板/提单编辑四种独立窗口、关闭重开及 WebView 重载。该测试不依赖桌面截图捕获，也没有覆盖用户正在运行的宿主。diff --check 通过。完成后进入项目 5。

### 项目 5

包内新增 65 个 metrics 和 123 个 effects：间距/圆角/描边与按钮尺寸、阴影/时长/缓动均由共享 CSS 消费。固定布局尺寸和四类文字保持原有职责。ThemeManager 监听减少动态效果及 forced-colors，覆盖系统语义色和焦点，暂停装饰场景；Windows 高对比度关闭毛玻璃并响应 WM_SETTINGCHANGE。

自测：53 项单元测试、validate:themes、typecheck、build、52 个浏览器场景通过（包含包内修改按钮圆角生效、四种主题/模式的高对比度与减少动画、系统偏好恢复）。修复 forced-colors 焦点被旧规则覆盖的问题，使用限定系统对比度范围的覆盖。隔离原生主题系统回归再次通过；人工查看经典暗色和海岛亮色截图，布局和场景正常。完成后进入项目 6。

### 项目 6

同步 theme-packages.md 和 AGENTS.md：明确包内颜色唯一来源、v2 固定字段、ThemeManager、系统偏好、四类文字及扩展边界。旧强调色测试改为验证历史值被忽略；补充非对象 JSON 和未知亮暗字段的拒绝测试，字体回归在筛选不到用例时直接失败。设置说明不再提示已经移除的主题色功能。

最终自测：

- `node --test frontend/tests/*.test.mjs`：55 项通过，无跳过。
- `npm.cmd run validate:themes`、`npm.cmd run typecheck`、`npm.cmd run build`：通过；最终 dist/themes 仅包含 classic、coast。
- `themePackages.browser.mjs`：52 个场景通过，覆盖两包亮暗、控件状态、包内参数修改、系统偏好、独立窗口及截图选区内容像素不变。
- `themeExtension.browser.mjs`：只新增第三个主题目录，场景/图标/品牌/CSS、亮暗、切换重载、截图与原生元数据输出全部通过；测试目录自动清理，随后重新构建清除临时主题产物。
- `fontLayout.browser.mjs`：normal-separate-dark-960 和 normal-separate-light-720 两个筛选各 10 项，共 20 组字体大小组合通过，包含 8/48 极值、记录文本、弹窗和截图工具栏边界。
- `.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly`：全 C# 编译与隔离新宿主通过；两包×两模式、tint/mode/material、日志/提单记录/剪贴板/提单编辑/截图五类窗口、关闭重开及重载通过。
- `git diff --check`：通过。源码中无旧 theme_accent 消费，仅原生读取响应删除旧字段；本次没有修改发布脚本或更新清单。

验证边界：原生回归使用当前 Windows 环境；Win10 实机材质和系统级高对比度开关未人工切换，前端系统偏好使用浏览器模拟验证。构建仍提示 JS chunk 超过 500 KB（当前约 645 KB，gzip 178 KB），不影响构建通过。本次只更新源码与构建产物，未替换用户正在使用的宿主或发布安装包。

## 复现命令

从仓库根目录运行单元测试和原生专项；前端脚本在 frontend 目录执行。浏览器测试需设置 DESKFLOW_PLAYWRIGHT_MODULE 指向已安装 Playwright 模块，DESKFLOW_UI_TEST_URL 指向本地 Vite 地址。

```powershell
node --test frontend/tests/*.test.mjs
cd frontend
npm.cmd run validate:themes
npm.cmd run typecheck
npm.cmd run build
cd ..
node frontend/tests/themePackages.browser.mjs
node frontend/tests/themeExtension.browser.mjs
# 扩展测试后重新 build，移除 dist 中的测试包
.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly
git diff --check
```

六项迁移已按顺序完成。后续新增主题沿用 v2 契约与包内扩展入口；外部 ZIP 安装/运行时动态加载仍不在本次实现范围。

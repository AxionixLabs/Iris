# DeskFlow 协作与界面规范

本文档适用于仓库根目录下的前端、原生宿主和文档改动。开始任务前先阅读本文件；如果已有未提交修改，先确认修改范围再继续，不能为了完成当前任务回滚或覆盖已有工作。

## 项目边界

DeskFlow 由 React/Vite 前端和 WinForms/WebView2 原生宿主组成：

- `frontend/`：页面、组件、主题、交互状态和原生桥调用。
- `frontend/src/app/`：启动状态、主题定义和跨页面配置。
- `frontend/src/domain/`：业务类型、提单状态、草稿和领域规则。
- `frontend/src/platform/`：`window.deskflowNative.api` 的类型声明与调用入口。
- `frontend/src/shared/`：不依赖页面的格式化和通用纯函数。
- `frontend/src/components/`：布局、页面、截图、弹窗和视觉层组件。
- `frontend/src/App.tsx`：页面编排、跨页面状态、原生事件和业务动作。新增展示区域应优先拆到 `components/`，不要继续把大型 JSX 直接堆进 `App.tsx`。
- `native-host/src/Host/`：窗口生命周期、WebView2 和 RPC 路由。
- `native-host/src/Devices/`：ADB、scrcpy、日志、录屏和设备控制。
- `native-host/src/Services/`：剪贴板、截图、快捷启动和禅道服务。
- `native-host/src/Platform/`、`Infrastructure/`、`Interop/`：平台契约、Windows 实现、存储、日志和 Win32 调用。
- `docs/`：架构和发布文档；`frontend/dist/`、`native-host/bin/`、`dist/` 是构建产物，不手工编辑。

前端不能直接访问文件系统、Windows API、ADB 或 scrcpy。新增平台能力时先扩展 `frontend/src/platform/nativeApi.ts` 和原生 RPC，再由页面调用。

## 主题色应用规范

### 唯一来源和传递链路

主题颜色唯一来源是 `frontend/src/themes/<id>/` 的 v5 分文件配置；theme.json 仅保存元数据，视觉参数位于 colors/regions/interaction/typography/icons/window、controls/、pages/ 和 scene.json。`ThemeManager` / `useThemeManager` 根据保存的主题与模式生成语义和字体变量；包入口导入自身 theme.json?theme-styles.css，按需提供具名区域样式。`App.tsx` 与独立窗口消费同一结果，并在根节点设置：

- `theme-dark` 或 `theme-light` 类名；
- `data-theme-accent` 属性；
- `--df-accent`、`--df-accent-foreground` 等 CSS 变量。

页面根节点、截图覆盖层和弹窗根节点都要沿用这条链路。新增弹窗或独立窗口时，必须接收当前主题和 `styleVariables`，不要另起一套颜色状态。

经典和海岛主题的区域、亮暗配色、四类文字颜色、字体、图标及品牌资源分别位于 `frontend/src/themes/classic/` 和 `frontend/src/themes/coast/` 的对应配置文件。区域材质通过 `themePackages.ts` 输出到同一份 `styleVariables`；主题字体由包入口解析资源、ThemePackageLoader 按需加载，并通过 `--df-font-family-root` 应用。图标通过 `ThemePackageProvider` 和 `themes/icons.tsx` 读取当前主题。业务组件不得绕过该入口直接导入 Lucide 图标。新增业务图标角色时同步公共语义约定；主题自定义图形在包内声明，相关约定见 `docs/theme-packages.md`。强调色由包内 interaction 决定；四类文字字号、字重继续使用现有全局用户设置。

主题包按 `frontend/src/themes/<id>/` 自动发现。新增或修改主题应只改包内的 `theme.json`、`index.ts`、样式、组件和资源；不要为新主题修改 `App.tsx`、设置页、公共 CSS、公共图标表或原生宿主中的主题分支。包内入口通过 `loadScene` 提供场景，并可提供 `icons` 和 `Brand`，自定义图标直接在包内实现。原生窗口材质与底色来自包内 `window` 配置，构建时自动输出。海岛的绘制及鸟船树纹理生成也必须保留在 `themes/coast/` 内，不能重新散落到公共组件目录。

主题包文件名和 manifest 字段以 `frontend/src/themes/theme-package.contract.json` 为准，构建阶段必须通过 `theme-package-validator.mjs`。新增主题不能添加未声明的根文件、子目录、manifest 字段或外部代码引用；修改协议时必须同步更新契约、校验器、文档和失败用例。

页面场景区域统一使用 `data-scene-region`（panel/media/chrome/toolbar/overlay）、稳定的 `data-scene-key` 和 `data-scene-decoration`（edge/none），约定见 `docs/scene-region-markers.md`。按完整功能分组标记，主题读取语义和几何，不再追加业务类名或 `data-coast-landmark` 白名单。面板点缀需明确允许，媒体、覆盖层和密集内容须避让；新增标记不代表授权在独立弹窗或真实截图上启用动画。

### 变量使用规则

优先使用 `frontend/src/styles.css` 已有的语义变量：

- 品牌和交互强调：`--df-accent`、`--df-accent-hover`、`--df-accent-soft`、`--df-accent-border`、`--df-accent-bg`、`--df-accent-foreground`。
- 控件和界面语义：`--df-ui-accent-icon`、`--df-ui-accent-border`、`--df-ui-accent-hover-bg`、`--df-ui-surface`、`--df-ui-text`、`--df-ui-muted`、`--df-ui-strong`。

主题色用于图标、边框、背景和交互反馈，不给文字染色。标题、正文、描述及其悬停和选中状态使用亮暗主题的中性文字变量；图标使用 `--df-ui-accent-icon`。主按钮保留中性的 `--df-accent-foreground` 以确保对比度，成功、警告和错误文字可以沿用状态色。文字流光只能使用中性色，不能混入主题色。
- 尺寸和字体：沿用 `--df-button-size-*`、`--df-button-radius`、`--df-button-padding-inline`、`--df-button-gap` 以及现有字体变量。

### 文字层级与样式限制

界面文字只允许使用以下四类，新增文案必须归入其中一类，不得创建第五类文字或在组件内临时定义文字层级：

- **应用标题**：产品名称、品牌标识和应用级标题，使用 `--df-app-title-size`、`--df-app-title-weight`。
- **功能标题**：页面标题、功能区标题、弹窗标题和主要分组标题，使用 `--df-feature-title-size`、`--df-feature-title-weight`。
- **功能正文**：按钮文字、表单标签、字段值、列表主信息和主要交互内容，使用 `--df-feature-body-size`、`--df-feature-body-weight`。
- **描述文本**：辅助说明、状态、提示、时间、元数据和页脚信息，使用 `--df-description-size`、`--df-description-weight`。

四类文字的字号和字重由全局文字系统统一决定；字体家族由当前主题的 `fonts.json` 统一设置并应用到整个 Web 界面，不能按文字类别指定不同字体。行高、字间距等属性不应通过局部规则创建变体。组件只能选择所属类别，不能通过局部 `font-size`、`font-weight`、`font-family`、`line-height`、`letter-spacing`、`calc()` 或内联样式创建变体；语义相同的文字必须使用同一类别。文字的唯一可定制排版属性是主题包级字体家族，颜色使用主题语义变量或已定义状态色，并同时检查暗色和亮色对比度。

修改文字相关代码时，必须确认每个文字节点属于上述四类之一，移除无法归类的独立字号和字重，并检查设置页的四类文字配置仍然只映射到对应的全局变量。主题字体只通过根级字体变量应用；不要添加页面/组件级字体覆盖。

组件 CSS 不得为某一个主题色硬编码橙色、紫色等强调色。需要的新语义颜色应先在主题变量区域补齐，再让组件消费变量。成功、警告、错误、离线等状态可以使用固定的语义色，但要同时提供暗色和亮色可读性。

强调色应覆盖完整状态：默认、悬停、按下/选中、键盘焦点、禁用和错误状态。按钮文字必须使用 `--df-accent-foreground` 或对应语义文字变量，不能假设所有主题色上都适合白字。

### 暗色和亮色要求

- 暗色主题以深色表面和高对比文字为基础，强调色用于选中项、主按钮、焦点环和关键图标。
- 亮色主题必须显式检查文字、图标、边框和焦点环的对比度；不要只把暗色背景替换成白色。
- 亮色主题下侧边栏未选中项和选中项的文字、图标使用深色；暗色主题下使用浅色。未选中导航项默认透明，只有选中项拥有背景和边框；悬停只提供轻量反馈，不得让所有导航项长期带框。
- 搜索框、输入框、下拉菜单、弹窗、截图浮层和剪贴板独立窗口都要验证亮暗主题。独立窗口不能因为没有继承 `app-shell` 而退回默认黑色或白色。
- 不要用全局 `!important` 解决主题问题。若因现有级联顺序必须覆盖，使用带主题根节点的最小选择器，并把规则放在相关主题规则之后，同时说明原因。

### 修改主题时的检查

1. 从包内 controls/styles/interaction/tones 和 ThemeManager 解析链路开始检查，不在组件里复制主题状态，不重新引入 theme_accent 设置。
2. 验证经典和海岛两包的亮暗模式；通过包内夹具修改浅色/深色强调色，检查控件状态，不依赖用户强调色选择器。
3. 检查侧边栏选中/未选中、主按钮、输入框焦点、卡片悬停、弹窗按钮和禁用态。
4. 检查截图、剪贴板、提单记录等独立窗口是否继续使用同一主题色。
5. 检查浏览器重载和窗口重新拉起后主题仍从配置恢复。

## 页面布局规范

### 基础骨架

主页面沿用现有结构：

```text
.app-shell
├─ .topbar
├─ .body
│  ├─ .sidebar
│  └─ .main
│     └─ .view / 页面组件
└─ footer
```

- `.app-shell` 负责窗口边界、主题背景和整体高度；不要在页面组件中重新设置 `100vw/100vh` 覆盖窗口缩放。
- `.body` 和 `.main` 使用现有的 `flex`、`min-width: 0`、`min-height: 0` 约束，避免内容把侧边栏或窗口撑开。
- 一个面板只保留一个主要滚动容器。新增列表前先确认滚动归属，不要同时让父层和子层垂直滚动。
- 页面内容使用现有 `.view` 的最大宽度、内边距和居中规则；需要全宽时为具体页面增加作用域类，不要修改所有页面的 `.view`。
- 顶部标题栏、侧边栏和底部状态栏的几何尺寸是公共布局，页面功能调整不能随意改变它们的高度、定位和层级。

### 页面和组件

- 页面级内容放入 `components/views/`，公共顶部和侧边栏放入 `components/layout/`，弹窗放入 `components/dialogs/`，截图编辑放入 `components/screenshot/`。
- 组件接收明确的 `model` 或 props；不要通过查询 DOM 读取业务状态，也不要在组件内重复保存主题、窗口模式或提单状态。
- 列表/卡片通常按“标题 + 辅助信息/状态 + 末端操作”组织，长标题使用截断，操作按钮保持固定可点击区域，键盘焦点必须可见。
- 弹窗标题、内容和底部操作区应有清晰分隔；弹窗需保持居中、最大高度和内部滚动，不能用不透明的全屏层无意遮住主页面内容。
- 已有弹窗或独立窗口的实现优先复用当前 portal、根节点和主题参数；修改一个弹窗的布局时同步检查提单记录、环境检测、日志和截图相关弹窗。

### 独立窗口和特殊模式

剪贴板历史、全屏截图、分离模式和提单弹窗可能使用不同的窗口尺寸或根类。它们不是普通主页面的缩小版：

- 修改 `.app-shell`、`.body`、`.main`、`.view`、`.topbar` 等公共选择器前，必须检查 `clipboard-popup`、`window-fullscreen`、`separate-screen-mode` 和 `dialog-window` 的覆盖规则。
- 独立窗口的底部间距、屏幕边缘间隙、最大高度和滚动方向要用窗口实际尺寸验证，不用主页面的固定高度猜测。
- 全屏截图的工具栏、框选层和图片查看器属于覆盖层，必须保持点击区域、层级和主题对比度，不能被主页面滚动或弹窗遮住。
- 页面缩放使用应用现有的 `--df-window-scale` 和窗口模式，不要在单个组件中引入第二套缩放计算。

### 响应式和滚动条

- 保留现有媒体查询和 WebView2 可用宽度；窄窗口下先压缩间距、允许文本换行或调整网格，再考虑隐藏内容。
- 固定宽度只用于确实需要稳定尺寸的工具栏、按钮或弹窗，页面主体使用 `minmax`、`flex` 和 `max-width`。
- 隐藏滚动条箭头时只覆盖 `::-webkit-scrollbar-button` 等按钮伪元素，不要误删滚动轨道和拖动滑块；修改后需在主页面、设置页、剪贴板和弹窗分别滚动验证。
- 不要通过 `overflow:hidden` 掩盖布局溢出。确认内容可达、键盘焦点可滚动后再限制溢出。

## 打包与发布协议约束

- 修改 `native-host/package.ps1`、`scripts/publish-gitlab-release.ps1`、版本清单、校验清单或下载链接时，必须遵守已确认的客户端和服务端协议，不能把本地脚本需要的信息自行扩展成发布字段。
- **模型不得未经用户明确授权新增发布或更新字段。** “打正式包”“发布到线上”“文件名或文件夹带哈希”等任务，不代表授权扩展协议。删除、重命名字段，改变字段类型、含义或必填规则，也按协议变更处理。
- 发布产物中的更新清单 `Version.json` 当前字段契约为 `updateAvailable`、`latestVersion`、`downloadUrl`、`sha256`、`size`、`mandatory`、`releaseNotes`。该清单与程序目录中的运行时 `version.json` 是不同契约，不得混用字段；例如不能为了定位安装器就自行向更新清单加入 `installerFileName`。
- 版本号、文件哈希、文件名、目录和更新日志的常规调整，应通过既有字段、脚本参数及文件命名约定完成。确需新增或调整字段时，先说明字段名、用途、消费方、兼容影响及验证方式，获得用户对该协议变更的明确授权后再实施。
- 上传前核对字段集合、字段类型、消费端兼容性，以及更新 ZIP 的大小和 SHA-256。发现协议差异时先指出差异，不得先发布再修改消费端来迁就未经授权的字段。
- 不得擅自放宽服务端或客户端校验、静默过滤字段、生成另一份兼容清单或覆盖线上元数据，以掩盖未经授权的协议改动。处理已出现的兼容问题时，先确定已授权的协议和修复范围。

## 修改流程与验证

前端改动后至少执行：

```powershell
cd frontend
npm.cmd run typecheck
npm.cmd run build
cd ..
git diff --check
```

需要让原生宿主加载最新前端时，再执行：

```powershell
cd native-host
.\build.ps1 -SkipFrontend -Version 0.2.2
```

从源码完整构建时使用 `.\build.ps1`；发布包才使用 `.\package.ps1 -ReleaseNotes "..."`。前端构建失败时不要继续用旧的 `dist` 判断界面已经生效。

每次界面改动至少验证：

- 经典/海岛两套主题的暗色与亮色，以及包内浅色/深色强调色夹具；
- 选中/未选中、悬停、焦点、禁用状态；
- 正常主窗口、剪贴板窗口、全屏截图窗口和涉及的弹窗；
- 窄窗口、内容较长、滚动和窗口重新拉起；
- 如果涉及原生窗口或快捷键，完成一次宿主重启后的冒烟检查。

提交前检查 `git diff` 和 `git status`，只提交本次任务需要的源文件和文档，不提交构建产物、临时截图、运行日志或本地配置。

## 协作约定

- 先定位现有状态来源和 CSS 级联，再修改；不要用重复规则盲目覆盖问题。
- 保留用户已有的未提交代码，发现冲突时缩小改动范围并在最终说明。
- 业务行为变更和视觉调整分开描述；最终说明改了什么、为什么改、执行了哪些验证，以及仍存在的限制。

## 主题 v5 与迁移验收

主题包字段扩展必须同步 contract、校验器、类型、内置包和文档。共享 CSS 的颜色/间距/圆角/描边/阴影/动效使用包内 Tokens；禁止重新写入界面色值。系统对比度和减少动画策略优先于装饰；四类字体与媒体内容边界继续遵守上文。实施记录见 docs/theme-system-migration.md，每项自测通过后再进入下一项。

控件按 controls.dark/light 的类别、用途与状态配置。操作按钮使用 components/controls/Button，通过 variant/busy/iconOnly 声明用途与状态；输入、下拉、列表和卡片使用固定 data-control 标记及 styles/controls.css。新增控件不能直接消费 colorNNN 或恢复页面私有的按钮颜色。危险确认使用 deleteConfirm；按钮 gap/radius 独立。卡片背景 region 在当前区域解析；保留场景与独立窗口材质。固定参数及逐项验收见 docs/theme-controls-migration.md 和 docs/theme-packages.md。

其他样式由 pages/ 的页面/部件/状态路径配置，构建器映射到内部 styles，旧基础编号表及变量已移除。主题包和契约的参数键不得含数字；角色、尺寸、阴影与动效均按真实用途命名，数字只作为值。包入口必须导入 ./theme.json?theme-styles.css；构建器按固定绑定生成本包的作用域 CSS，保留局部变量、伪元素和媒体条件。禁止改为把全部样式表达式放到根节点提前求值。验收与规则见 docs/theme-semantic-tokens.md。

主题按需加载：公共层只保留构建生成的目录/预览和入口加载函数，禁止同步导入全部清单、运行时或场景。包内 index.ts 默认导出 ThemePackageDefinition，自行组织 manifest、资源、CSS、icons/Brand 和 loadScene；绘制依赖通过包内动态导入。独立窗口只加载基础主题。首次挂载等待选中包就绪，切换先准备再应用，失败保留旧主题，过期加载不得覆盖新配置。验收见 docs/theme-package-loading.md；涉及加载边界时执行开发/生产请求检查和新增主题目录回归。

主题作者使用 theme-kit/guide.md 独立模板和 theme:new，不再要求复制经典包。作者文件、短参数路径与中文页面索引固定在 theme-authoring.contract.json；新增主题不修改映射契约。主题配置单文件不超过 400 行。入口同时导入 ./theme.json?theme-config 与 ./theme.json?theme-styles.css；聚合清单仅为构建产物。修改作者接口后同步独立 starter、生成 guide.md 并测试二者一致，保持 docs/user-guide 不变。

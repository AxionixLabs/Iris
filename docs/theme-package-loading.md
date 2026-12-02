# 主题包按需加载与验收

当前生产加载已升级为 [单文件运行包](theme-bundle-migration.md)：构建独立生成 `.dftheme`，原生校验后映射按内容哈希隔离的缓存；公共 JS 只保留目录与 SDK，主窗口按需加载选中包和场景，独立窗口只加载基础包。调试模式可导入/导出，同 ID 新哈希成功准备后切换，已导入模块缓存继续保留。开发时源码目录与 `frontend/theme-bundles/` 均可发现。

以下为早期分块改造的历史记录，旧 dist/themes/<id>/theme.json 和 assets/<id>-*.js 的产物路径不再适用于生产包。当前作者接口已升级为 [v5 分文件格式](theme-packages.md)，完整模板与按页面参数见 [独立指南](../theme-kit/standalone-guide.md)。本文后续为对应阶段的实施记录；其中聚合 theme.json 路径不能用于当前源码编辑。

日期：2026-11-30。按已确认方案实施：应用只发现和加载选中包，包内 index.ts 管理自己的配置、样式、图标、品牌与场景依赖。

本文主体保留首次加载改造的验收数据；v4 新增包内生成 CSS、样式失败恢复及现行构建大小，见 [语义键收尾](theme-semantic-tokens.md)。

## 边界

- 本次加载改造时保留主题 JSON v2。后续经控件迁移与 [语义键收尾](theme-semantic-tokens.md) 升级到 v4；固定包目录、默认导出和按需边界继续适用。v4 入口还导入本包生成 CSS，不改变发布更新协议。
- 构建时从现有清单生成轻量目录与静态预览；目录不包含完整 Tokens、图标或绘制代码。
- 每包 index.ts 默认导出 ThemePackageDefinition：manifest 为完整配置并解析包内资源，icons/Brand 为可选扩展，loadScene 延迟返回场景组件。
- 公共加载器负责入口发现、并发去重、缓存和失败重试；ThemeManager 负责选择、保存、回滚和窗口同步。
- 首次渲染等待选中包就绪；切换先准备资源再统一应用，失败保留旧主题。过期异步结果不得覆盖新选择。
- 主窗口按需加载场景；截图、剪贴板和其他独立窗口只加载基础主题。离开场景卸载组件，释放绘制资源；已导入模块留在浏览器缓存。
- 原生窗口继续读取构建输出的各包 theme.json；新增主题只改包目录，重新构建生效。

## 顺序

每项先自测通过，再进入下一项。

| 项目 | 改动与验收 | 状态 |
| --- | --- | --- |
| 1 | 轻量自动目录、入口类型、加载缓存与失败重试；校验/类型/构建及加载器单测 | 已通过 |
| 2 | 启动、ThemeManager、Provider 与设置预览接入；加载失败、快速切换、保存回滚和浏览器回归 | 已通过 |
| 3 | 生产分块与请求验证；未选中主题不加载、独立窗口不加载场景、新增第三包、原生新宿主回归 | 已通过 |
| 4 | 更新主题包与协作文档，完整检查和证据归档 | 已通过 |

## 自测记录

实施前工作区干净。现有实现通过 eager glob 导入全部清单、入口和资源 URL；Provider 和设置预览也依赖完整主题集合。除动态入口外，必须同步移除这些静态依赖。

### 项目 1

新增构建时轻量目录与预览生成、纯变量解析和通用加载器。并发读取复用入口与场景请求，基础包与场景分别缓存；失败移除对应缓存后可重试。运行时检查包身份、入口字段与资源解析结果。应用暂沿用原入口，下一项再整体接入，避免中间状态缺失场景。

自测：13 项加载器/协议/变量相关单测、validate:themes、typecheck、build 和 diff --check 通过。首轮构建提示新增配置导入缺少扩展名，已补齐并复测；现有单包大小提醒保留到按需入口接入后核对。

### 项目 2

两包 index.ts 自行导入完整清单、解析包内品牌资源，海岛通过 loadScene 动态导入绘制模块。启动先读取配置和选中包再挂载 App；Provider 只接收已加载的配置与运行时。ThemeManager 先准备包，再统一提交配置/运行时，保存失败回滚二者，过期外部读取按代次丢弃。设置预览只使用构建生成的颜色，不触发其他包入口。

自测：61 项单测、12 个加载专项、原有 52 个主题浏览器场景、validate:themes、typecheck、build 与 diff --check 通过。首次回归发现旧测试用空 logo 绕过清单要求，改为有效声明下模拟图片 404，继续验证图标回退。另修复启动模板补齐返回值覆盖启动主题回退的问题，仅合并实际修改的模板字段。

加载专项覆盖未选中包零请求、预览隔离、首次渲染等待、失败启动恢复、入口 503 后重试、延迟切换、保存回滚、外部新配置覆盖旧请求、场景卸载及三类独立窗口。接入后包已独立输出，业务入口仍约 509 kB；下一项拆出公共 React 依赖，保持原告警门槛，并核对生产资源请求。

### 项目 3

保持 500 kB 门槛，按当前 Vite/Rolldown 接口拆出 React/React DOM/scheduler。实际 JS 为业务入口 289.44 kB、公共 React 218.76 kB、经典 59.74 kB、海岛基础 61.04 kB、场景 21.11 kB、构建运行时 0.71 kB，构建不再出现大小告警。动态入口的运行时依赖由 Vite 生成预加载关系，不将全部主题加入 HTML 预加载。

自测：themeLoading.production.mjs 用实际 dist 和内存编译的模拟 API 执行 10 项浏览器检查，四种主题/模式、五类独立窗口、切换/缓存及生产资源失败重试通过；全部输出 JS 均小于 500 kB。网络故障用例首次只拦截一条请求，Vite 预加载失败后实际导入成功，因此改为持续故障直至显式恢复，验证真实的失败保留与重试。

themeExtension.browser.mjs 只增加第三包目录验证新入口、自定义图标/场景/品牌/CSS、切换重载、截图和原生元数据，全部通过。测试后删除临时源目录并重建，dist 仅保留 classic/coast。

Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly 全 C# 编译与新隔离宿主通过：两包×亮暗、原生 tint/mode/material、五类独立窗口、截图、关闭重开与重载；新增网络资源断言确认独立窗口未加载场景 JS。未替换或停止用户运行中的宿主。

### 项目 4

主题包文档增加可复制的入口模板和运行时字段约定，明确包内资源 URL、延迟场景、缓存/卸载及 JSON v2 兼容边界；AGENTS.md 增加加载边界与验收要求。

收尾核对补齐启动期间 config-updated 的临时订阅，旧配置读取/旧包加载不能覆盖更新后的首次主题；重复且无变化的广播不会取消正在准备的包。亮暗切换按顺序处理，快速切回不会被旧的前端相等判断丢弃，已稳定的重复选择不保存。设置预览和选中项跟随实际应用的主题，外部切换准备期间保留旧显示。

最终结果：63 项单元测试、12 个开发加载专项、52 个现有主题场景、10 个真实生产分块场景、第三包扩展和新隔离原生宿主均通过。validate:themes、typecheck、build、diff --check 通过；最终业务入口 290.00 kB、公共 React 218.76 kB，其余主题/场景/构建分块均小于 62 kB，无分块大小告警。dist 中仅 classic/coast，临时第三包未留在产物中。

人工查看生产构建的经典暗色与海岛亮色截图，样式、图标、品牌和场景正确。证据位于忽略的 artifacts/theme-loading/、artifacts/theme-loading-production/、artifacts/theme-packages/、artifacts/theme-extension/ 及 .tmp/display-mode/。

边界：模块代码加载后留在各 WebView 的模块缓存，切走只卸载场景与资源，不承诺从 JavaScript 堆中强制删除代码。主题仍随应用构建，未实现外部 ZIP 安装或热插拔。JS 分块大小与请求隔离已实测，尚未进行新旧快捷键端到端耗时对比。运行中的正式宿主未替换，也未打包或发布安装器。

## 复现

浏览器脚本需已安装 Playwright；开发脚本用 DESKFLOW_UI_TEST_URL 指向本地 Vite，生产脚本直接读取当前 frontend/dist 并启动临时回环服务。所有业务数据为模拟，不调用真实设备或提单服务。

```powershell
node --test frontend/tests/*.test.mjs
cd frontend
npm.cmd run validate:themes
npm.cmd run typecheck
npm.cmd run build
cd ..
node frontend/tests/themeLoading.browser.mjs
node frontend/tests/themePackages.browser.mjs
node frontend/tests/themeLoading.production.mjs
node frontend/tests/themeExtension.browser.mjs
cd frontend
npm.cmd run build
cd ..
.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly
git diff --check
```

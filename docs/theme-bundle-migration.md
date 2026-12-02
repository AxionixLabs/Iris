# 主题单文件包改造与验收

实施日期：2026-12-02。作者格式保持 v5；交付格式为一个 `.dftheme`，客户端使用预编译 JS/CSS，不需要 Node、Vite 或 TS 编译器。导入、导出仅在“设置 → 系统设置”的会话调试模式中显示，原生接口执行相同检查。普通模式可正常使用已安装主题。

## 清单与逐项自测

每项实现后先执行对应验证，再进入下一项。未删除既有主题源码和用户未提交修改；发布/更新清单 `Version.json` 未变更。

| 项目 | 状态 | 本项验证 |
| --- | --- | --- |
| 一、固定容器结构、摘要及解包边界 | 已完成 | 同源确定性打包、篡改拒绝、完整源码字节恢复、非空目录拒绝、路径穿越/大小写冲突/不兼容 SDK/无效配置拒绝 |
| 二、工作台导出和重新导入 `.dftheme` | 已完成 | classic/coast/ink 全部配置和二进制资源完整往返；真实浏览器下载后重新导入；原 ZIP 兼容出口保留 |
| 三、固定运行 ABI 与共享 SDK | 已完成 | React/JSX 共享应用实例；独立场景 Hooks 可交互；入口和场景失败重试；可选 activate/清理函数管理全局效果 |
| 四、独立编译器 | 已完成 | 同一源码输出一致；解包源码在原目录外重新编译；工作台编译不继承开发 JSX；内置三包各自产出独立运行资源 |
| 五、运行目录、安装与按需加载 | 已完成 | 新主题在应用构建后安装，无须重建应用；仅请求当前主题；同 ID 新哈希可热替换，旧 CSS 停用，切走卸载场景和全局效果 |
| 六、原生缓存与窗口材质 | 已完成 | 三包 × 亮暗、原生 mode/tint/material、五类独立窗口、关闭重开和重载；外部主题字体、图标、Hooks 与持久恢复 |
| 七、可信导入与失败边界 | 已完成 | 普通模式导入/导出 RPC 拒绝；外部 classic 覆盖拒绝；SDK/未知字段/摘要/穿越/重复路径拒绝；失败导入保留旧安装；缓存篡改修复 |
| 八、单文件版本管理入口与收尾 | 已完成 | 仅新增 frontend/theme-bundles/<id>.dftheme 即可开发加载、交互和正式构建；输出与原输入逐字节一致；文档和独立指南更新 |

阶段回归发现并修复了 Windows MAX_PATH：宿主不解压作者 source/，缓存物理目录只使用完整文件哈希，避免主题 ID 与源码长路径叠加；剩余超长运行资源返回明确错误。测试使用隔离 profile，未停止、替换当前运行中的 DeskFlow。

## 固定容器协议

[机器契约](../frontend/src/themes/theme-bundle.contract.json) 固定字段集合；未知字段和不兼容版本报错。`.dftheme` 为 UTF-8 路径、无加密的确定性 ZIP/DEFLATE，同内容保持输出字节一致。

```text
manifest.json
compiled/theme.json
runtime/index.js
runtime/chunks/*.js
runtime/assets/*
source/...                 可选，完整 v5 作者源码与资源
```

manifest 字段仅有 format、schemaVersion、bundleKind、sdkVersion、theme、payload、contentSha256、files。format 固定 deskflow-theme-bundle，schemaVersion 与 sdkVersion 固定 1；theme 固定 schemaVersion/id/name/description/version/format，与 compiled/theme.json 的身份逐项相同。files 逐项声明 path/size/sha256，不包括 manifest 自身；contentSha256 对按 ordinal 路径排序的“路径\0摘要\0大小\0”计算 SHA-256。完整 ZIP SHA-256 用作运行缓存身份。

运行包的 bundleKind 为 runtime；payload 固定 manifest=compiled/theme.json、entry=runtime/index.js、styles=包内 CSS 路径数组、sourceRoot=source 或 null。仅源码容器的 bundleKind 为 source，payload 不含 entry/styles，不能安装执行。CLI 和工作台默认生成同时包含源码和运行资源的 runtime 包；应用内置包为节省重复图片和字体体积省略源码。客户端导出保持当前已安装包的原始字节，不承诺给省略源码的包还原源码。

限制：ZIP 不超过 64 MiB，单文件 32 MiB、解包合计 128 MiB、最多 1024 个条目；拒绝绝对路径、反斜杠、冒号、控制字符、空段、点段、Windows 保留名、大小写重名和符号链接。编译前执行完整 v5 文件、JSON、字段、CSS 值、资源及包外引用校验；校验包时核对所有文件、内容摘要和编译配置。原生安装前复核包与 SDK/身份/材质，解出运行文件前校验完成，复制时使用同一份已验证的字节快照。

## SDK、生命周期与缓存

固定 Theme SDK v1 共享应用 React、JSX 和模块重试传输；作者继续 import react、react/jsx-runtime、lucide-react，不需要读写 SDK 全局对象。编译器保留场景动态边界，并将 ESM 失败重试委托 SDK，避免浏览器复用失败 URL 的拒绝结果。配置、品牌和图标属于基础入口；场景仅主窗口按需加载，独立窗口加载基础入口。

入口默认导出 ThemePackageDefinition，manifest 必填；icons、Brand、loadScene、activate 可选。activate 在窗口应用该主题时调用，可返回清理函数。切换离开、同 ID 更新、组件卸载时释放事件、观察器和临时样式；禁止模块顶层启动这些副作用。主题先准备配置、字体、CSS 和必要场景，再应用；准备中的 CSS 不生效；运行包字体别名包含完整包哈希，新版字体预加载不会覆盖旧版同名字体。失败保持旧主题，过期结果不能覆盖新选择。

原生将包校验后缓存至 `<用户配置目录>/themes/cache/<完整包哈希>/`，映射为 `https://deskflow-themes.local/<哈希>/runtime/...`。不同版本 URL 隔离，不修改仍被旧窗口使用的文件。缓存每次发现时核对并修复；作者源码保留在归档中，不进入宿主运行缓存。旧缓存暂不自动删除，避免破坏仍打开的窗口；需要清理时应退出应用后处理该专属缓存目录。

## 信任与调试入口

本轮采用明确的调试模式授权，不提供作者签名或不可信脚本沙箱。应用内置主题随应用安装受信任；用户主动在调试模式导入可信文件后，保存原包和对应完整性批准摘要。未经过该入口直接放入用户 approved/ 的文件不会成为可用主题。包文件被外部改动时批准摘要失效；这不等于身份认证，能够控制当前用户文件系统的程序不属于这个机制的隔离对象。

会话调试开关使用 debug_version_editable / ApiRouter.sessionDebugMode，与 DevTools 的 dev_mode 无关。导入/导出按钮放在系统设置，普通外观页只负责选择主题。两条 RPC 在打开文件对话框前验证会话调试状态；关闭调试模式不卸载已授权安装的主题。classic 保留为恢复主题，禁止被外部同名包替换。

## 作者命令与单文件提交

在仓库根目录执行，npm 脚本的相对路径以 frontend 为基准：

```powershell
npm.cmd --prefix frontend run theme:bundle -- pack classic --out ..\.tmp\themes\classic.dftheme
npm.cmd --prefix frontend run theme:bundle -- verify ..\.tmp\themes\classic.dftheme
npm.cmd --prefix frontend run theme:bundle -- extract ..\.tmp\themes\classic.dftheme ..\.tmp\themes\classic-unpacked
npm.cmd --prefix frontend run theme:bundle -- pack my-theme --source D:\MyThemes\my-theme --out theme-bundles\my-theme.dftheme
```

作者可以在独立目录维护源码，只向应用仓库提交 frontend/theme-bundles/<id>.dftheme 一个文件。开发服务与构建自动发现，不修改 App、设置页或原生主题分支；与 src/themes/<id>/ 同名时拒绝构建。工作台重新导入其中 source/ 继续编辑，导出后只替换这一个文件。内置源码目录继续保留用于评审和绘制开发，不自动将用户已有源码转换或删除。二进制包不提供逐行 Git diff，需要评审细节时用 extract 恢复 source/。

已有客户端通过调试模式导入即可立即使用，无需重新构建应用；导入成功通知已打开窗口刷新。客户端导出的是当前选中主题，不读取任意前端指定路径。DEV 作者工作台和 CLI 是开发工具，不在正式应用入口加载。

## 验证入口

```powershell
node --test frontend/tests/*.test.mjs
node frontend/tests/themeBundle.browser.mjs
node frontend/tests/themeLoading.production.mjs
node frontend/tests/themeLoading.browser.mjs
node frontend/tests/themePackages.browser.mjs
node frontend/tests/themeAuthoring.browser.mjs
node frontend/tests/themeExtension.browser.mjs
.\native-host\tests\Run-DisplayModeSmoke.ps1 -SkipFrontend -ThemeSystemOnly
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
git diff --check
```

浏览器测试需要 Playwright，可通过 DESKFLOW_PLAYWRIGHT_MODULE 指定模块目录、DESKFLOW_UI_TEST_URL 指定开发服务；产物与截图位于忽略的 artifacts/，原生测试位于 .tmp/ 与隔离的临时用户目录。已有桌面工具回归中的旧 Info 图标和已移除启动工具选择器断言同步为当前界面与远端配置接口，未改变桌面工具业务代码。docs/user-guide 保持原样。

## 本轮验收结果

2026-12-02 入场回归补齐：完整运行包的 CSS 在前奏阶段保持未激活，因此前奏所需定位与关键帧不能只放在包 CSS 中。海岛和墨隐改为随场景挂载包内作用域的 style，继续保留“准备中的整套 CSS 不生效”约束。新增 `themeEntrance.production.mjs` 直接加载正式 JS 与真实运行包，24 项入场/回退/清理检查通过；原有 16 项生产加载检查和 108 项单测通过。作者说明已补充这一要求，没有修改容器格式、SDK 或发布字段。

- 108 项单元测试通过，包含容器、确定性编译、资源恢复、控件/参数契约与同 ID 字体隔离。
- 16 项真实生产加载场景通过，涵盖三包亮暗、五类独立窗口、入口/CSS/场景/字体失败重试、外部新主题及同 ID 更新失败时的字体/CSS 保留与恢复。
- 12 项开发加载、52 项主题页面、13 项控件、18 项作者预览及新增目录扩展回归通过；工作台单文件导入导出、三包资源往返、调试显隐和单文件输入开发/构建验证通过。
- 隔离原生宿主通过三包亮暗、五类独立窗口、调试 RPC 拦截、可信安装、失败包拒绝、缓存修复，以及构建后新增外部主题的字体、图标、Hooks 和重载恢复。
- validate:themes、typecheck、build、原生 build.ps1 -SkipFrontend、diff --check 和本地文档链接检查通过。业务 JS 约 302 kB，React 公共块约 219 kB，保持 500 kB 分块门槛。
- 新宿主已构建至 native-host/bin/DeskFlow.Native.exe，版本沿用 0.2.5；本轮未制作正式发布包、修改发布协议或执行线上发布。

# 硬编码参数与变量审计

> 已于 2026-11-30 归档。历史审计及一次性执行记录。旧颜色统计、主题色允许列表和夜间调度安排均不代表当前状态；历史授权不用于新任务或再次调度。最新待办见 [当前审计](../hardcoded-parameters-audit.md)。

> 审计日期：2026-11-24
> 审计范围：`frontend/`、`native-host/`、根目录配置和相关文档
> 初次审计方式：静态搜索与源码阅读；后续调整与自测状态见文末记录

## 结论

当前项目中的硬编码主要集中在四类：

1. 同一份默认配置在前端、原生端和浏览器演示模式重复维护。
2. 分析服务、DeviceMesh 和开发服务器地址绑定了具体机器或端口。
3. 录屏、提单、ADB、更新和 UI 任务的限制值分散在多个服务中。
4. CSS 已有设计变量，但仍保留大量直接写入的颜色、字号和尺寸。

优先级最高的是配置重复和环境地址。它们会导致改动只生效于某一层，或者换机器、换部署环境后仍然连接旧地址。

## 优先级总览

| 优先级 | 问题 | 主要位置 | 建议 |
| --- | --- | --- | --- |
| P0 | 默认配置重复 | `config.json`、`App.tsx`、`browserMock.ts`、`ApiRouter.cs` | 以原生配置为唯一运行时来源，前端只消费 `get_config()` |
| P0 | 环境地址写死 | `PhoneMonitorService.cs`、`MainForm.cs`、Vite 配置 | 使用部署配置、环境变量或构建参数 |
| P0 | 项目业务信息写死 | AI 默认提示词、禅道和钉钉入口 | 移到项目模板或用户配置 |
| P1 | 超时、容量和范围分散 | 设备、提单、更新、剪贴板服务 | 集中到内部策略配置，必要时再开放设置项 |
| P1 | 窗口和弹窗尺寸重复 | `MainForm.cs`、`WebViewDialogForm.cs`、CSS | 统一布局常量，用户可调参数走配置 |
| P1 | 主题色与文字样式仍有字面量 | `config.ts`、`ApiRouter.cs`、`styles.css` | 主题色和文字系统只保留一个来源 |
| P2 | 演示、测试和文档 fixture 固定 | `browserMock.ts`、`native-host/tests`、发布文档 | 与产品运行配置隔离，测试值通过参数传入 |

## 1. 默认配置重复

根目录的 [config.json](../../config.json) 已经提供默认配置，包含快捷键、窗口尺寸、历史数量、主题、字体和提单参数。但前端又在 [App.tsx](../../frontend/src/App.tsx#L146) 初始化了一整份默认状态，浏览器演示模式在 [browserMock.ts](../../frontend/src/platform/browserMock.ts#L49) 再维护一份。

原生端还在 [ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L31) 维护可写配置白名单，并在 [ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L219) 重复写入默认值、范围和枚举：

- 字体大小范围 `8–48`；
- 历史栏比例范围 `60–100`；
- 录屏范围 `[5, 10, 15, 30]` 秒；
- `dark/light` 和普通模式（含旧玻璃配置迁移）；
- 主题色允许列表；
- `separate_screen_mode`、`submission_echo` 等布尔默认值。

这会产生几个问题：修改 `config.json` 后，前端首屏 fallback 仍可能显示旧值；Mock 与真实宿主行为不一致；原生校验和前端选项可能出现分叉。

建议建立一份强类型默认配置和配置 schema：

- 原生端负责默认值、迁移、范围校验和持久化；
- 前端启动时只使用最小的加载状态，收到 `get_config()` 后再填充完整设置；
- 浏览器 Mock 从同一份 fixture 或生成配置读取，不再复制生产默认值；
- 配置结构增加 `schema_version`，支持显式迁移。

## 2. 环境地址与外部入口

### 分析服务

[PhoneMonitorService.cs](../../native-host/src/Devices/PhoneMonitorService.cs#L41) 直接写死了：

- 本地：`http://127.0.0.1:8011/submissions`；
- 在线：`http://192.168.2.82/submissions`。

同一个本地地址也出现在 [App.tsx](../../frontend/src/App.tsx#L146) 和 [browserMock.ts](../../frontend/src/platform/browserMock.ts#L56)。原生端通过 `analysis_endpoint_mode` 选择 local/online，但实际地址仍只能改代码。

建议把地址拆为部署配置，例如：

- `DESKFLOW_LOCAL_ANALYSIS_ENDPOINT`；
- `DESKFLOW_ONLINE_ANALYSIS_ENDPOINT`；
- 打包时写入发布配置；
- 前端只显示原生端返回的有效地址，不保留自己的 live fallback。

### DeviceMesh

[MainForm.cs](../../native-host/src/Host/MainForm.cs#L48) 将 DeviceMesh 固定为 `http://192.168.2.85/#jobs`。这是明显的环境依赖，应该由配置、命令行参数或部署清单提供。

### 开发服务器

[frontend/vite.config.ts](../../frontend/vite.config.ts#L8) 固定 host `127.0.0.1` 和端口 `5173`；`frontend/package.json` 的开发命令重复声明 host。开发默认值可以保留，但建议支持环境变量，并避免两个文件分别声明 host。

### 用户和项目入口

[ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L23) 写死了两个钉钉联系人 URI。[LauncherService.cs](../../native-host/src/Services/LauncherService.cs#L93) 写死了 ChatGPT 和 GitHub 快捷入口。前者属于用户或组织配置，后者适合迁移到可编辑的快捷启动列表。

## 3. 项目业务数据写死

AI 默认模板在以下位置重复出现：

- [config.json](../../config.json#L21)；
- [frontend/src/app/config.ts](../../frontend/src/app/config.ts#L30)；
- [ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L14)。

内容包含 `Neewer Home`、测试轮次、Android/iOS 开发负责人和缺陷标题规则。它们不是 DeskFlow 的通用产品常量，而是具体项目的业务数据。换项目时如果只修改配置文件，原生端的迁移逻辑仍可能把旧模板写回去。

建议将其定义为项目模板：

- 模板 ID、名称和提示词由配置管理；
- 原生端只负责格式校验和长度限制；
- 旧模板迁移逻辑单独放入迁移器，并标记版本；
- 不把项目名称、人员姓名和测试轮次写入通用代码。

## 4. 超时、容量和范围限制

这些值不一定需要全部暴露给用户，但当前分散在服务和 UI 中，应该集中管理。

### 手机监听和提单

[PhoneMonitorService.cs](../../native-host/src/Devices/PhoneMonitorService.cs#L27) 包含：

- 分段时长 `300` 秒；
- 最大录屏 `30` 分钟；
- 日志上限 `32 MiB`；
- 单条日志提单上限 `10 MiB`；
- 单个附件上限 `50 MiB`；
- 总附件上限 `64 MiB`；
- 提交请求超时 `60` 秒；
- 日志窗口前后范围 `30/10` 秒；
- 日志最多 `10000` 行。

同一文件中还存在系统提示词 `12000` 字符、token `8192` 字符、编辑字段 `300/800` 字符、ffmpeg 和 WinRT 等多个内联上限。

### ADB 和设备服务

[AdbDeviceManager.cs](../../native-host/src/Devices/AdbDeviceManager.cs#L87) 默认使用 `60` 秒校验间隔和 `1` 秒重试间隔，设备校验进程又使用 `6000ms` 超时。

[AndroidDeviceService.cs](../../native-host/src/Devices/AndroidDeviceService.cs#L130) 每 `10` 秒执行自动监听恢复；应用列表解析使用最大并行度 `3`，见同文件约第 320 行。设备命令还分散使用 `350/500/4500/10000/120000ms` 等等待时间。

### scrcpy

[ScrcpyStreamSession.cs](../../native-host/src/Devices/ScrcpyStreamSession.cs#L78) 固定了：

- 最大数据包 `16 MiB`；
- 最大视频边长 `16384`；
- 协议尝试次数 `2`；
- 视频连接 `10` 秒；
- 控制连接 `5` 秒；
- 连接重试间隔 `80ms`。

这些属于内部策略，可以继续是代码常量，但应集中在设备流策略类中，避免和协议位标志混在一起。

### 更新和禅道

[UpdateService.cs](../../native-host/src/Services/UpdateService.cs#L17) 将更新包上限固定为 `512 MiB`，下载超时为 `30` 秒。 [ZentaoConfigService.cs](../../native-host/src/Services/ZentaoConfigService.cs#L14) 将请求超时固定为 `10` 秒。

## 5. 窗口和 UI 尺寸

[MainForm.cs](../../native-host/src/Host/MainForm.cs#L25) 固定了：

- 主窗口默认 `1325×979`；
- 最小窗口 `720×520`；
- 分离模式宽度范围 `820–960`；
- 动画时长 `280ms`；
- 剪贴板轮询 `650ms`；
- 背景刷新和移动视觉定时器 `120ms`；
- DeviceMesh 销毁延迟 `30s`。

主窗口尺寸已经存在 `window_width/window_height` 配置，但最小尺寸、分离模式范围和多个定时器仍然散落在代码中。

[WebViewDialogForm.cs](../../native-host/src/Host/WebViewDialogForm.cs#L383) 又固定了确认、报告和帧编辑器的大小与最小大小。建议将弹窗尺寸集中为一个窗口策略表，并保留窗口实际尺寸验证，避免普通主窗口规则影响独立窗口。

## 6. 主题色、字体和 CSS 字面量

前端主题色在 [config.ts](../../frontend/src/app/config.ts#L6) 定义，原生端又在 [ApiRouter.cs](../../native-host/src/Host/ApiRouter.cs#L245) 定义允许色和旧色兼容。建议生成共享主题清单，或者由原生端返回主题色元数据，避免两边各自维护。

`styles.css` 已经有 `--df-*` 变量和四类文字变量，但仍存在大量直接写入的颜色、字号、字重和间距。例如：

- [styles.css](../../frontend/src/styles.css#L31) 的主布局、导航和表单颜色/尺寸；
- [styles.css](../../frontend/src/styles.css#L112) 的全局文字映射之外，仍有局部字号和字重；
- [styles.css](../../frontend/src/styles.css#L1542) 的截图提单按钮仍直接写颜色、字号和字重；
- [styles.css](../../frontend/src/styles.css#L1694) 的截图覆盖层仍直接写多组颜色。

当前静态扫描约有 1200 个十六进制颜色字面量、200 余个 `font-size` 和 100 余个 `font-weight`。其中一部分是状态色或绘图工具色，可以保留；主题表面、边框、交互色和文字层级应优先迁移到已有语义变量。

2026-11-28 已完成 CSS 主题表面和文字层级的第一轮收敛：在 [styles.css](../../frontend/src/styles.css) 建立暗色/亮色调色板，现有 `--df-ui-*` 变量统一从调色板继承，并将页面、设置、设备面板、弹窗、截图覆盖层和滚动条使用的公共表面、边框、正文、弱化文字及状态色改为语义变量。所有前端 CSS 的 `font-size` 和 `font-weight` 声明均归入应用标题、功能标题、功能正文、描述文本四类变量；保留截图绘制色、状态细分色、主题色渐变和资产前景色等需要独立对比度的颜色。`ApiRouter.cs` 中的主题色允许列表仍作为原生配置校验和旧色兼容表保留，不参与 CSS 表面收敛。

## 7. 演示、测试和文档中的固定值

这些值通常不属于生产配置，但要和产品运行参数明确隔离。

- [browserMock.ts](../../frontend/src/platform/browserMock.ts#L6) 固定了模拟设备序列号、型号、Windows 路径、版本、禅道地址和假更新结果；
- `native-host/tests` 下多个探针默认使用调试端口 `9337` 和固定等待时间；
- [docs/gitlab-release-upload.md](../gitlab-release-upload.md#配置与产物) 包含部署 IP 和下载地址。

建议测试通过命令行参数或测试环境变量传入端口和地址，演示数据放入单独 fixture 文件，并在文档中标注示例地址，避免复制到生产配置。

## 8. 可以继续保留为代码常量的内容

并非所有数字和字符串都需要配置化。以下内容属于协议、平台或实现契约，保留在代码中更安全：

- Win32 消息号、窗口属性和热键注册 ID；
- scrcpy 协议位标志、控制消息类型和 H.264 编码标识；
- 文件名、资源协议名和本地 WebView host 名称；
- ADB 命令格式、文件扩展名白名单和安全校验正则；
- 由算法推导出的最小值、边界保护和帧解析参数。

判断标准是：如果修改它需要适配部署环境、项目业务、用户偏好或运营策略，就应该配置化；如果修改它会改变协议兼容性或平台契约，就应继续作为代码常量，并写清楚注释。

## 9. 建议的收敛顺序

1. 先统一 `config.json`、原生默认配置和前端初始化状态，删除前端业务默认值副本。
2. 把本地/在线分析地址和 DeviceMesh 地址移到部署配置，开发端口改为可覆盖参数。
3. 建立 `RuntimeOptions` 或同等策略类，收拢录屏、提单、ADB、更新和窗口策略。
4. 将项目 AI 模板、钉钉联系人和快捷启动入口迁移到项目/用户配置。
5. 按主题表面、状态色、文字层级三个层次清理 CSS 字面量。
6. 最后整理 Mock、测试探针和发布文档，确保它们不再暗示生产默认值。

## 10. 夜间执行安排

用户于 2026-11-24 授权在今晚 24:00（上海时区，即 2026-11-25 00:00，UTC+08:00）提交当前本地修改到线上，然后按第 9 节逐项优化。

- 提交目标：GitLab `toolbox/deskflow` 的 `main` 分支，以独立分支创建合并请求；不自动合并、不发布安装包。
- 一句话标题与描述：完善提单超时反馈、设备断线录屏恢复与窗口唤起，并补齐发布校验和硬编码审计文档。
- 为保护当前工作区，先准备当前修改的独立快照并验证；午夜只推送这份已验证快照，不临时执行 `git add -A` 收集未知文件。
- MR 创建成功后，在独立工作树的优化分支开始第 1 项。原始目录后续新增的修改不自动加入快照。
- 执行脚本：[submit-local-changes-pr.ps1](../../scripts/submit-local-changes-pr.ps1)、[run-hardcoded-optimization.ps1](../../scripts/run-hardcoded-optimization.ps1)。
- 一次性任务名称：`DeskFlow Midnight Local PR`；运行计划、发布结果、MR 地址、执行日志和优化报告保存在源仓库忽略的 `.runtime/nightly-20261125/`。
- Windows 任务使用当前用户的交互会话；机器需要开机、用户保持登录，GitLab 与 Codex 服务需要可访问。设置了可用时补跑和睡眠唤醒；关机或离线时无法保证准点完成。
- 这里只记录计划和执行规则；实际发布成功、优化完成或阻塞必须以结果文件和后续实测记录为准。

## 11. 逐项调整与自测记录

每项完成后先自测，通过并完成文档记录后才提交该项并进入下一项。失败时先修复并复测；仍无法验证时记录阻塞并停在当前项。构建成功不等同于功能验证完成。

每次自测结束（包括失败）均追加以下信息；涉及其他文档时，在对应文档末尾同步：

| 字段 | 记录要求 |
| --- | --- |
| 日期、阶段与状态 | 使用上海时区；区分准备、执行、通过、失败、阻塞 |
| 调整方向 | 说明本项目标、实际改动和原因 |
| 代码位置 | 文件路径和本地提交；记录与已有修改的关系 |
| 自测命令 | 完整命令、退出码和必要环境条件 |
| 测试接口与数据 | URL、RPC 方法或本地 fixture；不得记录凭据 |
| 自测结果 | 具体断言与实际行为；未覆盖项单独说明 |
| 证据与失败原因 | 日志、截图等放 `.runtime`；说明失败复现和修复 |
| 下一步 | 通过后进入下一项，或注明阻塞和恢复方式 |

前端变更至少执行 `npm.cmd run typecheck`、`npm.cmd run build` 与 `git diff --check`；原生变更执行宿主构建和相关 smoke。界面、独立窗口、主题、快捷键和宿主重启验证遵循 `AGENTS.md`。真实禅道提单、发消息和安装包发布不属于自测，接口使用本地 fixture。

后续优化在独立工作树保留逐项本地提交，初始 MR 保存原始快照；优化分支尚未授权自动推送、合并或发布。

### 2026-11-24：阶段 0，夜间任务与修改快照基线

调整方向：准备定时提交和后续顺序优化流程，本阶段不执行第 1 项业务重构。修改快照在源仓库的 `.runtime/nightly-20261125/worktree/`；源目录 `main` 的既有修改保持原位。

| 自测命令或检查 | 实际结果 | 测试接口 / fixture |
| --- | --- | --- |
| `npm.cmd run typecheck` | 退出码 0 | 独立工作树前端 |
| `npm.cmd run build` | 退出码 0，Vite 生产构建成功 | 独立工作树前端 |
| `node --test frontend/tests/operationActivity.test.mjs frontend/tests/submissionWait.test.mjs` | 20/20 通过，退出码 0 | 本地时间、状态与原生查询模拟 |
| `.\native-host\build.ps1 -SkipFrontend` | 退出码 0，宿主与更新器编译成功，版本 0.2.3 | 使用刚构建的前端 |
| `.\native-host\tests\Run-AdbDeviceManagerSmoke.ps1` | 退出码 0；分帧、恢复、断连、并发冻结会话、幂等性通过 | 自身模拟 ADB，无真实手机 |
| `.\native-host\tests\Run-MainWindowVisibilitySmoke.ps1` | 退出码 0；WinForms 状态、standard/separate/cold-hotkey 三组真实 WebView 启动通过 | 隔离用户目录与设备平台 |
| `node native-host/tests/SubmissionTimeoutProbe.mjs` | 退出码 0；10 组行为检查与四组主题/宽度布局通过 | 隐藏 Edge、临时本地 HTTP 服务、模拟原生 RPC |
| GitLab 只读 API 与 `git ls-remote origin HEAD` | 可访问，组权限为 Maintainer（40） | `toolbox/deskflow`，未创建 MR 或推送 |
| `codex doctor --network-only --summary --no-color --ascii` | 0 fail；HTTP 端点可达；有配置提示和警告，后续执行仍以真实会话结果为准 | 当前 Codex provider；未启动优化会话 |

过程记录：首次计划任务注册因日期格式错误失败，未创建任务；修正为 Windows 接受的格式。隔离快照首次复制时发现 `MainForm.cs` 仍在变化，终止复制并重新捕获稳定的源文件清单，没有覆盖原文件。

证据：行为探针截图在独立工作树的 `artifacts/submission-timeout/`，基线记录、调度配置及后续日志保存在源目录 `.runtime/nightly-20261125/`。本次未覆盖真实手机插拔、真实禅道缺陷创建和安装包发布；这些不被标记为通过。

下一步：锁定已验证快照并在 2026-11-25 00:00 创建 MR，成功后才进入第 1 项。之后每一项按本节表格记录测试结果与未覆盖范围。

### 2026-11-24：阶段 0，调度与提交保护检查

调整方向：确认午夜动作使用已验证快照，且未来时刻之前不会推送。源工作区仍在 `main`；提交分支为 `codex/midnight-local-changes-20261125`，后续优化分支为 `codex/hardcoded-optimization-20261125`。

| 检查 | 实际结果 |
| --- | --- |
| 两份调度脚本的 PowerShell AST 语法解析 | 通过，无解析错误 |
| 暂存快照 `git diff --cached --check` | 修复新文档的尾随空格及多余 EOF 空行后通过 |
| 发布脚本 `-Plan <plan.json> -DryRun` | 退出码 0；验证 commit、分支、工作树清洁状态、远程和基线结果，无推送/创建 MR/启动优化 |
| `git push --dry-run origin codex/midnight-local-changes-20261125:codex/midnight-local-changes-20261125` | 退出码 0；令牌可推送；随后 `ls-remote` 确认远程分支尚不存在 |
| 提前执行保护（使用独立 guard-check 计划） | 预期退出码 1，错误为 `Publication time has not arrived`；未执行远程操作，检查通过 |
| `Get-ScheduledTask` / `Get-ScheduledTaskInfo` | 状态 `Ready`，下次运行 `2026-11-25T00:00:00+08:00`，当前用户交互会话、睡眠唤醒和可用时补跑已启用 |

计划文件：`.runtime/nightly-20261125/plan.json`；任务配置：同目录 `scheduled-task.xml`；提前执行检查证据：同目录 `guard-check/`。发布及优化尚未执行，实际状态以 `result.json` 和后续文档记录为准。

### 2026-11-28：阶段 6，主题色与文字系统收敛（通过）

调整方向：完成第 6 项中 CSS 主题表面、状态色和四级文字变量的收敛。新增暗色/亮色调色板与滚动条颜色来源，`--df-ui-*` 语义变量统一引用调色板；公共页面、设置页、设备面板、提单/日志弹窗、截图覆盖层和独立滚动条不再重复维护相同的表面、边框、正文和弱化文字值。将剩余 CSS 文字尺寸和字重全部映射到四级文字变量，并新增回归测试防止后续重新写入字面量。

| 自测命令或检查 | 实际结果 | 测试接口 / fixture |
| --- | --- | --- |
| `npm.cmd run typecheck` | 退出码 0 | `frontend/` |
| `npm.cmd run build` | 退出码 0，Vite 生产构建成功 | `frontend/` |
| `node --test frontend/tests/themeTokens.test.mjs` | 2/2 通过；确认所有 CSS `font-size`/`font-weight` 使用四级变量，调色板和亮色覆盖存在 | 本地 CSS 文件 |
| `node --test frontend/tests/*.test.mjs` | 44/44 通过 | 前端本地行为测试 |
| `git diff --check` | 退出码 0；仅提示现有 smoke 文件的 CRLF 转换 | 当前工作区 |
| 本地 Vite + Playwright 暗色/亮色检查 | 通过；暗色和亮色设置页可正常渲染，计算样式读取到 `--df-ui-surface`、`--df-ui-inset`、`--df-ui-body`，设置卡片背景和边框有效 | `http://127.0.0.1:5173/`，浏览器 Mock |

静态扫描结果：`frontend/src/styles.css` 共 889 个十六进制颜色字面量、229 个 `font-size` 和 131 个 `font-weight` 声明；后两类字面量均为 0。仍保留的十六进制颜色属于截图绘制、状态细分、主题色渐变、图片/图标前景和亮色专用对比度。未覆盖真实原生独立窗口截图、真实设备屏幕和原生主题色允许列表回归；后两者不改变本次 CSS 语义变量结果。

代码位置：`frontend/src/styles.css`、`frontend/tests/themeTokens.test.mjs`、本节文档记录。改动与工作区已有的外观、键盘焦点、发布包和原生 smoke 修改共存，未覆盖或回滚既有未提交文件。

下一步：第 6 项 CSS 收敛完成；继续第 7 项前先按同一表格记录 Mock、测试探针和发布文档中的固定值。

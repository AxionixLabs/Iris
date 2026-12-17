# GitHub Release 上传

## 已约定的更新清单

Version.json 仅包含以下字段，与程序目录中的运行时 version.json 分开维护：

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| updateAvailable | boolean | 是否存在更新 |
| latestVersion | string | 最新版本 |
| downloadUrl | string | 更新 ZIP 文件名或服务端提供的下载地址，按相应消费端处理 |
| sha256 | string | 更新 ZIP 的 SHA-256 |
| size | number | 更新 ZIP 字节数 |
| mandatory | boolean | 是否强制更新 |
| releaseNotes | string[] | 非空更新说明列表 |

正式包的 `Version.json` 使用无 BOM 的 UTF-8，`downloadUrl` 填写同一 Release 中的 ZIP 文件名。DryRun 检查清单字段、类型和 ZIP 的实际字节数及 SHA-256。安装器通过现有文件名定位。

## 配置与产物

当前发布配置位于 `github-release.json`：

- 产物来源：`local`
- 上传目标：`release`
- 产物类型：`all`
- GitHub API：`https://api.github.com`
- 仓库：`AxionixLabs/Iris`
- 目标分支：`main`

脚本先校验本地制品，再创建或复用 `vX.Y.Z` 草稿，上传安装器、更新 ZIP、`Version.json`、校验清单和安装器别名 `Iris.exe`。GitHub 上传响应和发布前的附件列表均须通过名称、上传状态、字节数和 SHA-256 校验。校验通过后，脚本公开 Release 并设置为最新。仓库默认读取 Git 已忽略的根目录 `.env` 中的 GitHub 令牌。

新包按 `Iris-<version>-<hash6>.exe/.zip` 命名，`hash6` 为对应文件 SHA-256 后六位。
正式包目录为 `dist/Iris-<version>-<installer-hash6>/`，与安装器文件名同名。
发布脚本兼容旧顺序的哈希目录；同一版本存在多个目录时，必须将现有配置
`artifactDirectory` 指向具体产物目录，避免误传另一套产物。
上传脚本目前从 `downloadUrl` 读取更新 ZIP 文件名；安装器支持 `Iris-<version>-<hash6>.exe` 命名规则及旧 `Iris.exe` 名称回退。最新安装器的稳定链接格式见文末，发布前仍需核对实际 Release 资源。

## 准备令牌

使用具有 `AxionixLabs/Iris` 仓库 `contents: write` 权限（Fine-grained PAT）或 `repo` scope（Classic PAT）的 GitHub Personal Access Token。
编辑仓库根目录 `.env`：

```dotenv
GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx
```

脚本会自动加载该文件；如果当前进程已经存在 `GITHUB_TOKEN`，进程环境变量优先。
`.env` 已被 `.gitignore` 排除，不会提交到 Git。

## 发布调试安装器

`-DebugPackage` 发布 Windows 调试安装器到同版本 GitHub 预发布。版本号须以 `-debug` 结尾。脚本检查安装器哈希、内嵌运行时版本和调试标记，先上传并校验附件，再公开预发布。上传失败时草稿可供下次继续。调试版只上传带哈希的 EXE。

使用已有安装器时，从仓库根目录执行：

```powershell
.\scripts\publish-github-release.ps1 -DebugPackage -Version 0.2.6-debug `
  -InstallerPath .\dist\Iris-0.2.6-debug-7b92a9\Iris-0.2.6-debug-7b92a9.exe `
  -ReleaseNotesFile .\output\Iris-0.2.6-debug-release-notes.md -DryRun
```

去掉 `-DryRun` 即执行上传。可以用 `-Build` 代替 `-InstallerPath`，由脚本调用 `package.ps1 -DebugPackage` 并发布本次构建生成的安装器。存在多个同标签草稿时，通过 `-ReleaseId` 指定要继续使用的草稿。发布需要能访问 GitHub API 和附件上传地址，并使用具备仓库写权限的令牌。

## 检查与发布流程

从仓库根目录生成指定正式版本，然后执行 DryRun：

```powershell
.\native-host\package.ps1 -Version 0.2.6 -ReleaseNotes "修复正式更新清单与 Windows 更新启动回退。"
.\scripts\publish-github-release.ps1 -Version 0.2.6 -DryRun
```

已有宿主进程占用默认构建目录时，使用一个新的 `-BuildDirectory`：

```powershell
.\native-host\package.ps1 -Version 0.2.6 -BuildDirectory .tmp\release-build -ReleaseNotes "修复正式更新清单与 Windows 更新启动回退。"
```

获得公开发布授权后，使用已经验收的原产物发布：

```powershell
.\scripts\publish-github-release.ps1 -Version 0.2.6
```

版本覆盖仅写入本次二进制和相应 `dist/Iris-<version>-<installer-hash6>/Version.json`，不会修改仓库根目录与前端包的源码版本。
更新日志为必填项。打包时至少提供一条非空日志；上传时脚本会再次校验
`Version.json.releaseNotes`，为空则拒绝发布。相同日志也会写入 GitHub Release 描述。

上传失败后，使用同一批本地文件重新运行命令。脚本保留草稿，复用已经校验通过的附件，并清理 GitHub 留下的同名 `starter` 附件。`-Force` 可以替换草稿内校验不通过的同名附件。已公开的正式 Release 只接受附件完全一致的重复执行。制品有变更时使用新版本号。

使用本地 GitHub 模拟接口复测草稿恢复、上传校验、设为最新及已发布版本的不可变性：

```powershell
node scripts/test-publish-github-release.mjs .\dist\Iris-0.2.6-661aa4
```

发布完成后，Release 页面为：

```text
https://github.com/AxionixLabs/Iris/releases/tag/v<version>
```

最新 Release 的稳定下载地址格式为：

```text
https://github.com/AxionixLabs/Iris/releases/latest/download/Iris.exe
```

Horizon 部署在默认 `latest` 模式时，按需读取最新正式 Release，并缓存五分钟。发布后通过已部署的 `/deskflow/Version?currentVersion=0.2.5` 验证新版本及下载地址。现有 `latest` 部署直接发现新发布，无需修改 `.env` 或重新部署。

## Windows 更新验收

已安装的正式版在启动后约一分钟后台查更，正常情况下每六小时检查一次。现有 Horizon 接口仍决定推荐版本。后台下载正式包前，客户端通过 GitHub HTTPS 确认对应 Release 已公开，并核对下载地址、字节数和 SHA-256。调试包仍仅使用本机更新联调渠道。

后台下载并暂存完成后，下次手动启动可以应用更新。客户端持续运行时，Windows 登录会话连续三小时没有键鼠输入，才会自动在后台重启。截图、录屏、日志采集、测试包传输、打开的原生弹窗或进行中的原生请求会延后重启。调试版及手动暂存的更新保留原来的重启流程。

从已安装的 `0.2.5` 测试查更、ZIP 下载、SHA-256 校验、暂存和立即重启。重启后核对 `current.json` 与新版运行时 `version.json` 的版本号。首次升级使用 `0.2.5` 自带的更新助手。

回退验收从已含启动验收逻辑的 `0.2.6` 开始，在隔离安装目录测试更高版本。分别通过「立即重启」与「下次启动」触发验收。候选版的 React 主界面完成挂载并通过一次原生 `get_config` 调用后，才提交 `current.json`。候选版提前退出或 30 秒内未就绪时，旧版本继续启动，失败原因写入 `pending-update.json` 与 `rejected-updates`。使用同一个失败 ZIP 再次尝试时，应拒绝重复试启动。

分别用正常候选版、提前退出候选版和无法挂载主界面的候选版执行验收。核对安装目录的 `current.json`、`pending-update.json` 和 `%LOCALAPPDATA%\Iris\native.log` 中的 `update.startup.accepted` 或 `update.startup.rolled_back` 记录。

`native-host/tests/IdleUpdateProbe.cs` 可用 .NET Framework C# 编译器和 `System.Web.Extensions.dll` 编译。运行时传入新版宿主构建目录与隔离测试目录，可验证三小时边界、新输入与计时器回绕、正式附件验证，以及更新助手等待原进程退出后后台重启。公开发布后，仍需用已启用该机制的旧版客户端验证 Horizon 线上下载及自动应用。

## 0.2.6 验证结果

| 项目 | 结果 |
| --- | --- |
| 正式制品 | `dist/Iris-0.2.6-661aa4/`。安装器 `Iris-0.2.6-661aa4.exe`，更新包 `Iris-0.2.6-b4ae5b.zip`，以及 `Version.json`、`SHA256SUMS.txt`。使用 `-Version 0.2.6` 构建。 |
| 清单及 ZIP | Horizon 现有 GitHub 更新源用模拟 Release 响应读取了真实清单与 ZIP，严格解析通过。ZIP 为 `10533242` 字节，SHA-256 为 `f4a0fc40e8e377e711698df1ea0fcebaa2cfeb0ffe0aeace1d706ac5f7b4ae5b`。`0.2.5` 获得更新，`0.2.6` 获得无更新。 |
| 发布脚本 | PowerShell 7 的正式版和调试预发布 `-DryRun` 均通过。模拟 GitHub 回归在 PowerShell 7 与 Windows PowerShell 中均通过，覆盖 HTTP 502、缺失摘要、草稿复用、设为最新，以及同一正式版重复执行和拒绝不同摘要。 |
| Windows 首次升级 | 在 Windows 隔离安装目录使用本机已安装的 `0.2.5` 二进制和原更新助手，经本地 `/deskflow/Version` 查更、下载、校验、暂存并启动了 `0.2.6`。新版 WebView2 到达原生桥就绪，隔离指针记录了新旧版本。真实安装目录的版本指针仍为 `0.2.5`。 |
| Windows 回退 | 以含验收逻辑的 `0.2.6` 为基线。正常的 `0.2.7` 候选版完成主界面与桥接验收后提交。下次启动遇到候选版提前退出，以及更新助手重启遇到候选版超时，均保留 `0.2.6` 并恢复其主界面。进程级测试另验证了同一失败包无法再次安排。 |
| 实际发布 | 本次交付本地制品。GitHub 正式 Release 未公开，Horizon 线上自动发现尚未联调。 |

加入闲置重启后的本地候选包为 `.tmp/iris-idle-update-release-final/Iris-0.2.6-2b9071/`。该版本通过闲置时间与正式附件校验探针、后台重启助手探针、发布模拟回归，以及 Horizon 现有代码读取真实 ZIP 和清单的验证。

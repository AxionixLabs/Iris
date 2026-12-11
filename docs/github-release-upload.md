# GitHub Release 上传

核对日期：2026-12-10。本页明确区分约定协议与脚本现状；当前存在尚未修复的字段冲突，不能直接将脚本生成的清单认定为符合发布协议。以下说明已由 GitLab 迁移为 GitHub Releases。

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

当前 package.ps1 仍额外写入 installerFileName，publish-github-release.ps1 仍兼容读取该字段定位安装器（若缺省则按 `Iris-<version>-<hash6>.exe` 规则匹配）。`package.ps1` 额外写入 `installerFileName` 与 AGENTS.md 中确认的字段集合冲突，属于待修复差异，不能保留为“默认支持的发布字段”。后续应清理 `package.ps1` 中的该字段，只通过现有命名规则或脚本参数定位安装器，并核对清单、大小、哈希与消费端；不能放宽校验、另造兼容清单或修改服务端掩盖差异。

以下真实上传命令仅作为差异修复后的流程说明；DryRun 可检查脚本现有逻辑，但当前脚本的大小/哈希检查不能代替约定字段集合检查。未经明确授权，不新增、删除、重命名或改变更新协议字段。

## 配置与产物

当前发布配置位于 `github-release.json`：

- 产物来源：`local`
- 上传目标：`release`
- 产物类型：`all`
- GitHub API：`https://api.github.com`
- 仓库：`AxionixLabs/Iris`
- 目标分支：`main`

脚本先校验 `version.json`、产物目录中的 `Version.json`、当前版本更新 ZIP 的大小和 SHA-256，随后通过 GitHub Releases API 创建或更新 `v<version>` Release，并上传当前版本的安装器、更新 ZIP、元数据和校验清单（同时将安装器额外上传一份稳定别名 `Iris.exe` 以便固定链接下载）。访问令牌不会写入发布配置，而是从 Git 已忽略的根目录 `.env` 读取。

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

## 检查与发布流程（协议差异修复后）

先检查当前源码版本会上传的文件，不修改 GitHub：

```powershell
.\scripts\publish-github-release.ps1 -DryRun
```

检查指定版本目录：

```powershell
.\scripts\publish-github-release.ps1 -Version 0.2.5 -DryRun
```

上传当前源码版本目录中的产物：

```powershell
.\scripts\publish-github-release.ps1
```

上传指定版本目录中的产物：

```powershell
.\scripts\publish-github-release.ps1 -Version 0.2.5
```

需要先重新构建再上传时：

```powershell
.\scripts\publish-github-release.ps1 -Build -ReleaseNotes "本次更新内容"
```

需要以现有源码临时生成其他显示版本（例如用 `0.2.5` 代码验证 `0.2.6` 更新）时：

```powershell
.\scripts\publish-github-release.ps1 -Build -Version 0.2.6 -ReleaseNotes "本次更新内容"
```

版本覆盖仅写入本次二进制和相应 `dist/Iris-<version>-<installer-hash6>/Version.json`，不会修改仓库根目录与前端包的源码版本。
更新日志为必填项。打包时至少提供一条非空日志；上传时脚本会再次校验
`Version.json.releaseNotes`，为空则拒绝发布。相同日志也会写入 GitHub Release 描述。

同一 Release 中若已存在同名资源且内容摘要不同（或远端无 SHA-256 摘要），脚本默认终止，避免一个版本对应多套二进制。
正确做法是更新根目录 `version.json` 后重新打包。只有在明确需要覆盖同一 Release 中的已有资产时，才使用：

```powershell
.\scripts\publish-github-release.ps1 -Force
```

发布完成后，Release 页面为：

```text
https://github.com/AxionixLabs/Iris/releases/tag/v<version>
```

最新 Release 的稳定下载地址格式为：

```text
https://github.com/AxionixLabs/Iris/releases/latest/download/Iris.exe
```

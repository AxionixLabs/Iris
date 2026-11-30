# GitLab Release 上传

当前发布配置为：

- 产物来源：`local`
- 上传目标：`release`
- 产物类型：`all`
- GitLab：`http://192.168.2.100:8000`
- 项目：`toolbox/deskflow`

脚本先校验 `version.json`、产物目录中的 `Version.json`、当前版本更新 ZIP 的大小和 SHA-256，随后把
当前版本的安装器、更新 ZIP、元数据和校验清单上传到 GitLab Generic Package Registry，并创建或更新
`v<version>` Release 及其资源链接。访问令牌不会写入发布配置，而是从 Git 已忽略的
根目录 `.env` 读取。

新包按 `DeskFlow-<version>-<hash6>.exe/.zip` 命名，`hash6` 为对应文件 SHA-256 后六位。
正式包目录为 `dist/DeskFlow-<version>-<installer-hash6>/`，与安装器文件名同名。
发布脚本兼容旧版本目录及旧顺序的哈希目录；同一版本存在多个目录时，必须将现有配置
`artifactDirectory` 指向具体产物目录，避免误传另一套产物。
上传脚本从 `Version.json.installerFileName` 和 `downloadUrl` 读取实际文件名，
并兼容旧版本的 `DeskFlow.exe` 安装器。最新安装器的固定下载地址继续使用文末的链接。

当前 GitLab 地址使用内网 HTTP，令牌会通过该网络连接传输。生产环境应将 GitLab
配置为 HTTPS 后再使用长期有效令牌。

## 准备令牌

使用具有项目 Developer 及以上权限、并带有 `api` scope 的个人或项目访问令牌。
编辑仓库根目录 `.env`：

```dotenv
GITLAB_TOKEN=glpat-xxxxxxxxxxxxxxxxxxxx
```

脚本会自动加载该文件；如果当前进程已经存在 `GITLAB_TOKEN`，进程环境变量优先。
`.env` 已被 `.gitignore` 排除，不会提交到 Git。

如果使用 Deploy Token，需要把 `gitlab-release.json` 中的 `tokenHeader` 改为
`DEPLOY-TOKEN`，并确保令牌具有 `write_package_registry` 权限；创建 Release 仍需要
支持 Releases API 的个人、项目或 CI Job Token，因此本地发布推荐使用 `api` scope
的个人或项目访问令牌。

## 发布

先检查当前源码版本会上传的文件，不修改 GitLab：

```powershell
.\scripts\publish-gitlab-release.ps1 -DryRun
```

检查指定版本目录：

```powershell
.\scripts\publish-gitlab-release.ps1 -Version 0.2.1 -DryRun
```

上传当前源码版本目录中的产物：

```powershell
.\scripts\publish-gitlab-release.ps1
```

上传指定版本目录中的产物：

```powershell
.\scripts\publish-gitlab-release.ps1 -Version 0.2.1
```

需要先重新构建再上传时：

```powershell
.\scripts\publish-gitlab-release.ps1 -Build -ReleaseNotes "本次更新内容"
```

需要以现有源码临时生成其他显示版本（例如用 `0.2.0` 代码验证 `0.2.1` 更新）时：

```powershell
.\scripts\publish-gitlab-release.ps1 -Build -Version 0.2.1 -ReleaseNotes "本次更新内容"
```

版本覆盖仅写入本次二进制和 `dist/<version>/Version.json`，不会修改仓库根目录与前端包的源码版本。
更新日志为必填项。打包时至少提供一条非空日志；上传时脚本会再次校验
`Version.json.releaseNotes`，为空则拒绝发布。相同日志也会写入 GitLab Release 描述。

同一版本已经存在但文件内容不同，脚本默认终止，避免一个版本对应多套二进制。
正确做法是更新根目录 `version.json` 后重新打包。只有 GitLab 已允许重复包文件且
明确需要覆盖式上传时，才使用：

```powershell
.\scripts\publish-gitlab-release.ps1 -Force
```

发布完成后，Release 页面为：

```text
http://192.168.2.100:8000/toolbox/deskflow/-/releases/v<version>
```

最新 Release 的稳定下载地址格式为：

```text
http://192.168.2.100:8000/toolbox/deskflow/-/releases/permalink/latest/downloads/artifacts/DeskFlow.exe
```

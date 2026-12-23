# Iris 内网打包与发布

从仓库根目录生成 Windows x64 正式制品：

```powershell
# 仅在升版时执行，0.2.6 为示例
.\set-version.ps1 -Version 0.2.6
.\native-host\package.ps1 -ReleaseNotes "填写本次正式更新说明"
```

打包生成安装器、全量更新 ZIP 和无 BOM 的 UTF-8 `Version.json`。正式清单沿用七个字段 `updateAvailable`、`latestVersion`、`downloadUrl`、`sha256`、`size`、`mandatory`、`releaseNotes`。其中 `downloadUrl` 是同目录的 ZIP 文件名，`size` 和 `sha256` 使用实际 ZIP 的字节数和 SHA-256。

准备内网分发时，先将制品及校验清单复制到制品站的版本目录，核对线上文件，再更新制品站的 `latest.json`。有相同版本的公开目录时，使用新版本号发布变更后的制品。Horizon 读取内网制品站的版本指针，校验清单和 ZIP，再通过现有 `/deskflow/Version?currentVersion=...` 向客户端推荐更新。

## 版本一致性

根目录 version.json 是正式版本源。升版脚本同步 frontend/package.json 和 frontend/package-lock.json 的顶层版本及根包版本。版本号使用三段十进制整数，每段为 0 到 65534，单独的 0 以外不带前导零。

正式构建和打包默认读取项目版本，显式传入 -Version 时必须与项目一致。-SkipBuild 仍会检查前端版本、运行时配置、宿主及更新器。启动器和安装器编译后也要通过版本检查。Windows 数字版本末尾的第四段 0 与三段项目版本等价。写入 latest.json 前会再次读取项目版本，核对清单和 ZIP。

调试构建允许显式指定测试版本。调试打包默认在项目版本后追加 -debug，调试覆盖不会写回项目版本。构建及打包需要 Node.js 执行版本检查，包括使用 -SkipBuild 时。

## 客户端更新

- 手动查更继续使用 Horizon 接口，并校验下载后的 ZIP 大小和 SHA-256。
- 正式版后台更新允许使用客户端信任的 HTTPS，或内置的受信内网更新源（`http://192.168.2.82`）；均要求直接返回 HTTP 200 响应并严格校验包大小与 SHA-256。设置进程环境变量 `IRIS_UPDATE_SERVICE_URL` 为 HTTPS Horizon 服务地址，可覆盖「线上」模式的默认查更地址；其他任意 HTTP 地址仍仅允许手动更新。
- 已安全暂存的正式更新可以在下次启动时应用。客户端持续运行时，当前登录会话连续闲置三小时且无阻塞任务，Iris 会后台重启。候选版完成 WebView2 与原生桥验收后才会切换版本指针，退出或超时会恢复旧版。
- 调试包的后台下载仍使用本机回环地址和 `-debug` 版本。

## 验收

先核对安装器、更新 ZIP、七字段清单及 SHA-256。分发后，从目标客户端网络调用 Horizon 的版本接口，验证旧版本获得新版本与正确的 ZIP，当前版本返回无更新。使用已启用启动验收逻辑的安装版验证候选版就绪、提前退出和超时。可编译运行 `native-host/tests/IdleUpdateProbe.cs`，验证正式与调试下载条件、闲置时间边界和后台重启助手。

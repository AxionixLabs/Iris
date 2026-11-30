# 测试包下载与安装

手机工具页在设备选择器下方提供“测试包”卡片，无设备时也可查询和下载。支持五个项目与 Android、iOS 测试、iOS 预发布渠道；默认选择 Neewer Home / Android。历史版本最多读取 150 条，选择历史项后按制品 ID 重新查询详情，再下载或安装该版本。

原生宿主调用以下既有接口，全部使用 GET、无请求体，并发送 `Authorization: Bearer <RELEASE_READ_TOKEN>`：

- `/api/v1/releases/latest?project=...&channel=...`
- `/api/v1/releases?project=...&channel=...&limit=150`
- `/api/v1/releases/{id}`
- `/api/v1/releases/{id}/download`

接口地址默认 `http://192.168.2.82`，可通过进程环境变量 `DESKFLOW_RELEASE_ENDPOINT` 覆盖。调试模式下可在“设置 → 系统设置 → 测试包读取令牌”输入并保存 `RELEASE_READ_TOKEN`。输入默认隐藏，保存后立即生效并清空输入框；配置状态只返回是否已配置及来源，不回传令牌原文。关闭调试模式后入口卸载，原生 RPC 同时拒绝读取和修改配置；已保存的令牌仍供测试包功能使用。

令牌使用 Windows 当前用户的 DPAPI 加密，保存在 `%APPDATA%\DeskFlow\release_token.dat`，不写入 `config.json`、源码或发布清单。保存的本机配置优先于启动时的 `DESKFLOW_RELEASE_READ_TOKEN` / `RELEASE_READ_TOKEN` 环境变量；“清除配置”删除本机密文，并恢复使用启动时的环境变量（如有）。下载或安装正在执行时禁止修改令牌。保存 RPC 的参数在日志记录前脱敏。缺少令牌、密文无法解密、无权限、版本被移除、网络失败时，显示具体错误并允许重新配置或刷新。

当前按提供的接口说明消费单个元数据对象及历史数组，`id` 必须存在；界面读取 `fileName`、`version`、`build`、`size`、`uploadedAt`、`releaseNotes`、`packageName` / `bundleId` 等可选元数据。有 `size`、`sha256` 时下载后校验；未提供 SHA-256 时不会复用旧缓存。真实字段映射、下载和手机安装的已知验证范围以文末 2026-11-27 联调记录为准，本次文档整理没有重新查询服务或将当时的空列表/404 视为当前状态。

下载过程在后台执行，卡片显示字节数、进度和结果；切换页面不取消任务，WebView 重载后会恢复观察宿主中的任务。先写入 `.partial` 文件，通过校验后才进入缓存；失败会删除临时文件。同一制品的有效缓存可供后续下载和安装复用，缓存按制品 ID 隔离。

下载到电脑的文件保存在 `%USERPROFILE%\Downloads\DeskFlow\TestPackages\<制品ID>\`，可从成功提示打开目录。Android 安装使用当前已授权设备执行 `adb -s <serial> install -r -d <apk>`，支持覆盖和历史版本安装；设备掉线、手机拒绝安装、签名不匹配等失败由 ADB 返回到界面。iOS IPA 当前支持下载到电脑，直接安装按钮禁用。

结果同时写入手机工具的操作记录。缓存位于 `%LOCALAPPDATA%\DeskFlow\ReleasePackages\`；本功能未接入现有设备采集缓存的清理入口。

## 验证

```powershell
cd frontend
npm.cmd run typecheck
npm.cmd run build
cd ..
.\native-host\tests\Run-ReleaseArtifactSmoke.ps1
git diff --check
```

原生 smoke 以本地随机回环端口模拟四个接口，并使用假的安装器，不访问真实服务、不操作手机。覆盖 Bearer 请求头、GET 无请求体、筛选与历史上限、下载内容、缓存复用与损坏恢复、同名历史版本隔离、SHA-256 / 大小失败、IPA 拦截、设备断开反馈、重复任务拦截、退出取消和缺失令牌，以及调试 RPC 读写限制、密文落盘、保存即时生效、重启恢复、替换/清除与环境变量回退、损坏配置恢复和日志脱敏，共 51 项检查。

浏览器演示验证了历史选择、下载、安装状态、操作记录、iOS 安装禁用、请求失败后刷新恢复、快速切换项目时丢弃旧响应，以及下载期间切换页面后完成记录只出现一次。亮暗主题 × 桃/桔梗紫强调色 × 12/48 字号的 8 组布局通过；大字号与窄窗口下按钮可换行且无裁切。

令牌设置界面另行验证了隐藏输入、显示/隐藏切换、保存后清空草稿、返回设置时恢复配置状态、清除配置及关闭调试模式后不再挂载入口；同样的 8 组主题/字体布局无裁切。

2026-11-27 使用真实令牌访问历史列表返回 HTTP 200，缺少或错误令牌返回 401；列表暂为空。`latest` 接口返回 HTTP 404，正文将 `latest` 标识为未找到的制品 ID，需服务端确认。通过原生保存配置后重新创建服务，也能读取加密令牌并成功查询历史接口。未取得真实包，下载与手机安装仍待联调。

使用最新前端与原生源码在隔离配置中重启 WebView，普通/分离模式的启动、主题、设备状态与 RPC 检查通过。完整 `Run-MainWindowVisibilitySmoke.ps1` 在前置 WinForms 状态测试的 `Submission editor fixture could not activate` 处停止，不能将完整窗口回归标为通过；两种 WebView 模式随后单独执行成功。真实服务下载与实际手机安装尚未验证。

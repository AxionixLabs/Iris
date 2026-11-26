# 诊断日志

## 位置与保留

| 内容 | 位置 |
| --- | --- |
| 应用原生诊断、RPC、更新检测和下载 | `%LOCALAPPDATA%\DeskFlow\native.log` |
| 独立更新助手 | `%LOCALAPPDATA%\DeskFlow\update.log` |
| 滚动归档 | `%LOCALAPPDATA%\DeskFlow\Logs\native-*.log`、`update-*.log` |
| 主目录无法写入时的回退日志 | `%TEMP%\DeskFlowLogs\diagnostic-<进程ID>.log` |

当前文件达到 10 MiB 后，以时间和唯一 ID 命名归档，随后继续写入当前日志。历史归档不自动删除，重启不清空日志，多进程通过命名互斥锁协调写入。移除了此前超过 1 MiB 就清空整个文件的行为；过去已经被清空的记录无法由本次改动恢复。

每条记录包含本地时间、时区、进程 ID 和线程 ID。诊断正文在脱敏后保留，不按固定字符数截断。该规则覆盖 `NativeLog` 的既有调用、全部 WebView RPC 的请求与完成记录，以及更新助手的诊断输出。

## 更新检测与更新过程

- `update.check.start`：本次 `check_id`、当前版本和更新接口。
- `update.manifest.read`：实际读取源，HTTP 地址包含 `currentVersion`，也支持已有本地清单 fixture。
- `update.http.request` / `update.http.response`：请求方法、地址、超时、请求/响应头、HTTP 状态、响应长度和耗时。
- `update.manifest.body`：完整脱敏后的响应正文，含 UTF-8 更新说明。JSON 正文按结构脱敏。
- `update.check.complete`：检查结果、可用版本、下载地址、SHA-256、大小和强制更新状态。
- `update.http.failed` / `update.check.failed` / `update.state.failed`：HTTP 错误正文、状态、网络异常类型、完整异常堆栈和耗时。无效 JSON、缺少字段等清单校验失败也有记录。
- `update.download.*` / `update.extract.*`：下载请求与进度、字节数、预期和实际哈希、解压条目、目标目录、成功状态及失败/清理异常。
- `update.schedule.*` / `update.apply.*`：下次启动更新的保存状态，或立即更新时助手启动参数及异常。
- `updater.*`：更新助手启动、等待原进程退出、切换版本指针和启动新程序。

`rpc.start` 与 `rpc.complete` 通过 `id` 和 `method` 对应，保留参数、返回结果、业务失败状态和 `elapsed_ms`；发送结果失败时记录 `rpc.response.delivery_failed`。排查更新时可搜索 `check_for_update`、`update.check`、`update.http`；同一次检查按 `check_id` 串联。

日志中的字段只用于本地诊断，没有修改更新接口或发布清单的字段契约。

## 脱敏规则

写盘前统一过滤密码、令牌、Authorization、Cookie、API Key、私钥、凭据、会话标识、账号字段和签名参数，以 `[REDACTED]` 标记。支持嵌套 JSON、请求/响应头、URL 用户凭据与查询参数、常见命令行及文本赋值、XML 密码字段和 JWT。

禅道保存/验证的账号和密码属于位置参数，按 RPC 方法单独屏蔽。剪贴板检索词及返回正文、截图/图片数据也屏蔽，保留操作、记录标识、尺寸和路径等排查信息。脱敏产生的是独立副本，不修改发给接口或前端的数据。诊断格式化失败时使用安全标记替代该部分数据。

## 2026-11-26 调整与自测

调整方向：补齐更新链路可观测性，将日志保留由清空改为归档，并在公共写入层执行脱敏，使既有原生日志与新增诊断遵循相同规则。保留工作区已有截图相关改动。

| 检查 | 实际结果与测试接口 |
| --- | --- |
| `native-host/tests/Run-LoggingSmoke.ps1`（首轮及文本/图片处理调整后复测） | 均退出码 0。覆盖嵌套 JSON、普通文本、URL 签名和编码参数、HTTP 头、命令行、XML、位置参数和剪贴板内容脱敏；验证诊断 JSON 可解析、超过原 1 MiB 后保留、10 MiB 归档、重新配置不清空，以及三进程和四线程的 350 条记录完整写入。 |
| 上述脚本中的 `UpdateServiceSmoke` | 退出码 0。本地随机回环端口模拟 HTTP 200、503、无效 JSON、缺字段、无更新和更新 ZIP 下载；检查中文正文、状态码、请求版本、耗时及异常堆栈，确认密码/令牌/Cookie/签名 fixture 未落盘。校验、解压和下次启动更新均通过，不访问线上更新服务。 |
| `native-host/tests/Run-AdbDeviceManagerSmoke.ps1` | 退出码 0。模拟设备发现、重试、断连恢复、录屏生命周期及通知回归通过。 |
| `native-host/build.ps1 -SkipFrontend` | 失败：运行中的 `native-host/bin/DeskFlow.Native.exe` 被占用（CS0016）。未关闭用户应用。 |
| 隔离完整构建 | 使用相同 `build.ps1`，仅将宿主根路径固定、输出与对应路径校验指向 `.runtime/logging-build/`；前端 `tsc -b && vite build`、宿主和共享脱敏日志实现的更新助手编译均退出码 0，版本 0.2.4。未执行打包或上传。 |
| `native-host/tests/Run-MainWindowVisibilitySmoke.ps1` | WinForms 状态及 standard/separate/cold-hotkey/cold-notification 四组真实隔离 WebView2 启动、托盘和窗口恢复检查通过；每组额外调用空地址的禅道本地验证 RPC，确认请求、结果、耗时已记录，账号和密码 fixture 未落盘；不发登录请求、不保存配置。 |
| `git diff --check` | 退出码 0。 |

本次使用临时目录、本地 HTTP fixture、模拟设备和隔离宿主；没有发起真实下载升级或替换运行中的程序。当前运行实例仍使用原可执行文件，需退出后重新构建并启动，或使用包含本次改动的新版本，才会采用新日志机制。

## 2026-11-26：设备状态查询事件化

`get_device_tool_state` 不再由手机工具页每 1.2 秒定时调用。任务变化直接推送完整状态，新增 `device.task_state.changed` 保存变化快照；自然增长的时长由前端本地更新，不产生 RPC 日志。仅可见的手机工具页保留 60 秒兜底，恢复窗口和用户动作仍有实际同步记录。原生每 10 秒健康检查不会重复推送未变化的快照，所有实际 RPC 和状态变化仍按本页规则脱敏、保存与归档。

同步单元测试、模拟设备生命周期、真实 WebView2 的计时/暂停/恢复与 RPC 数量断言，以及主题和独立窗口回归通过；常规构建受运行中的 EXE 占用，隔离构建通过。各次失败、修正方向和完整自测结果记录在[设备管理文档](android-device-manager.md#2026-11-26任务状态事件化与低频兜底)。

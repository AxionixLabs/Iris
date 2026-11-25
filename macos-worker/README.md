# DeskFlow macOS Worker

独立 .NET 8 Worker，复用跨平台设备协议，不参与 Windows 宿主构建。通过 `--socket <path>` 接收逐行 JSON RPC：

```json
{"id":"7","method":"get_android_devices","args":[""]}
```

响应包含相同 `id`、`ok`，以及 `result` 或 `error_code`/`error`。工具调用使用 `ProcessStartInfo.ArgumentList`，不将 RPC 参数拼接成 shell 命令。SIGTERM/SIGINT 触发会话和录屏清理，不支持的接口明确报错。

## 实际能力

- 配置白名单、校验、原子保存和环境检测。
- Android 设备发现、应用包列表、logcat 全量或 PID 过滤日志、日志记录管理；手机监听同时采集日志和分段录屏，复用 Windows 的保留、丢弃、历史记录及 AI 分析流程。
- scrcpy 内嵌视频流及控制通道、外部 scrcpy 窗口、屏幕电源控制。前端通过 WebCodecs 解码，支持取决于 macOS/WKWebView；解码失败显示提示。
- Android 无音频 MP4 录屏。独立 scrcpy 会话通过 SIGINT 刷新文件尾；强制结束或异常退出不返回保存成功。静止画面帧数和文件时长可能短于实际运行时间。
- PNG 截图导入、编辑结果及原图/标注历史保存、复制标记、历史删除。删除内部历史不删除导出文件。系统截图和实际剪贴板操作由 Swift 宿主完成。
- iOS USB 设备发现、元数据和 syslog，依赖 libimobiledevice；实时画面尝试使用 `idevicescreenshot` 以约 2 FPS 刷新 PNG 预览。该工具要求设备挂载匹配的 Developer Disk Image，现代 iOS 若截图服务不可用会在有限重试后显示明确错误。iOS 不提供 Android scrcpy 同等的输入控制通道，因此当前只读画面，不支持点击/滑动控制、iOS 录屏、应用包枚举或 AI 提单。

提单配置支持禅道地址/账号、登录校验、连接状态、提示词模板、录屏截取范围、回显开关和本地/线上分析环境。密码和 Token 使用 AES-GCM 加密，密钥保存在 macOS 登录钥匙串；钥匙串不可用时明确返回错误，不回退到明文。

Android AI 一键提单支持录屏时间点、缺陷截图/标注、日志和视频截取、补充图片、分析轮询、再次分析，以及编辑后确认创建缺陷。复用 Windows 的接口和附件角色；预览使用带随机能力令牌的仅回环 HTTP 服务，支持视频 Range 请求。真实提单依赖可用的禅道账号和分析服务；DeviceMesh 由 macOS 宿主加载现有局域网服务，不在 Worker 中实现。iOS 提单、AI 全局快捷键、Windows 悬浮球/分离窗口和自动更新仍未适配。

## 工具与数据

Android 需要已授权 USB 调试的设备及 ADB/scrcpy。工具发现检查配置、环境变量、Android SDK、Homebrew 路径和 PATH，不自动安装。iOS 使用 idevice_id、ideviceinfo、idevicesyslog、idevicescreenshot。首次连接需要在 iPhone 上点“信任此电脑”。

默认数据目录为 `~/Library/Application Support/DeskFlow/`，日志和录屏在 `DeviceTools`。测试可设置 `DESKFLOW_DATA_DIR`，避免改动日常数据。

## 构建与验证

```sh
dotnet build macos-worker/DeskFlow.Worker.csproj
dotnet publish macos-worker/DeskFlow.Worker.csproj -c Release -r osx-arm64 --self-contained true -o macos-worker/bin-self-contained
python3 macos-worker/tests/smoke.py --device <ADB设备序列号>
python3 macos-worker/tests/submission_smoke.py --device <ADB设备序列号>
```

冒烟脚本使用临时数据目录，检查配置原子性、未实现接口错误、PNG 原图/标注/导出保留、Android 日志、真实视频包、录屏和已连接 IPC 下 SIGTERM 退出。需要 ffprobe 验证 MP4。2026-11-23 已在 Pixel 9 通过；浏览器 mock 仅验证界面。

提单集成测试使用临时数据目录、临时钥匙串项和本地 HTTP 测试服务（127.0.0.1:8011），不会创建真实缺陷单。测试包含加密凭据、登录会话、PNG 验证、预览 Range/HEAD、截图 multipart、编辑后的确认请求、慢请求期间 IPC 响应，以及真实 Android 监听和视频附件；结束时删除测试钥匙串项。

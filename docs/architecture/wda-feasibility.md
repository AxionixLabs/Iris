# WDA 真机可行性验证（阶段一）

## 2026-11-26 当前实测结果

Runner 已成功启动，开发者证书信任和开发者模式均已完成。此前重新启动失败的最新原因是 Enable UI Automation 认证提示等待超时；用户重试后 XCTest 已运行，不应继续将旧的证书信任错误当作当前阻塞。

- WDA 16.15.3，固定提交 `30aac069ecf7891fe1673482d3e962b181e714b5`。
- iPhone 12 mini / iOS 18.7.2，经指定 USB 设备转发 18100→8100、19100→9100；`/status` ready，自动化 session 已创建，逻辑尺寸 375×812。
- 官方镜像与 DeskFlow 显示 NEEWER Studio 搜索设备页，WDA activeAppInfo 也返回该应用。尚未通过镜像设置独立核验目标设备身份。
- WDA 坐标点击返回按钮及 Home 返回成功，但观察到官方镜像仍停留原页；WDA 截图显示密码锁屏。`/wda/locked` 却返回 false，不能单凭该字段推断物理解锁或控制可用。
- MJPEG 在 3 秒样本中收到 23 个完整 JPEG 帧，已查看首帧为黑屏。因此仅证明传输通道存在，不能认定替代视频方案可用。
- 尚未完成解锁基线点击、锁定后重连镜像、滑动及文字输入的完整对照验证。需用户在手机上正常解锁后继续，不需要重复信任证书或提供密码。

当前共存验证未通过；这些现象尚不足以断言所有系统版本均不兼容。保留现有视频后端，先取得解锁状态下视频与真实输入一致的证据，再确定产品集成路径。不将 HTTP 成功当作实机输入成功。

实验截图和日志位于忽略目录 `.runtime/`，不随源码交付，也不是产品运行依赖。未执行 Git commit/push。

## 可复现工具

仓库提供 `scripts/ios/wda_probe.py`，仅用于阶段一验证，不接入应用运行时。

依赖：

- macOS、完整 Xcode（已选择 Command Line Tools，完成首次启动和许可流程）。
- 本机 Xcode 登录的开发者账号和有效开发签名身份。
- Git、Python 3（仅标准库）。
- `libimobiledevice` 的 `idevice_id`、`idevicepair`、`ideviceinfo`。
- `libusbmuxd` 的 `iproxy`。

若缺少 USB 工具，可自行通过 Homebrew 安装：`brew install libimobiledevice libusbmuxd`。当前 Mac 已有这些工具，本次没有额外安装。

在仓库根目录执行（尖括号内容由每位开发者使用自己的本机配置替换）：

```sh
export DESKFLOW_WDA_UDID='<USB device UDID>'
export DESKFLOW_WDA_TEAM='<your Xcode development team ID>'
export DESKFLOW_WDA_BUNDLE_ID='<your unique reverse-DNS WebDriverAgentRunner bundle ID>'
python3 scripts/ios/wda_probe.py doctor
python3 scripts/ios/wda_probe.py fetch
python3 scripts/ios/wda_probe.py build
```

`fetch` 固定上游提交，并拒绝复用不同提交或有本地修改的 checkout，不覆盖已有工作。构建通过 Xcode 自动管理签名；团队 ID、bundle ID 和设备 ID 由环境变量或参数传入，源码不含个人默认值。bundle ID 不要加 `.xctrunner`，Xcode 会为 Runner 生成该后缀。当前实验复用了机器已有的 WDA bundle ID，避免无必要地注册另一个 App ID。

信任证书后，在两个终端分别持续运行：

```sh
python3 scripts/ios/wda_probe.py run
python3 scripts/ios/wda_probe.py proxy
```

第三个终端检查：

```sh
python3 scripts/ios/wda_probe.py status
```

`run` 使用 `test-without-building`，需要同一份已成功构建的 Runner；更换设备、团队或 bundle ID 时重新 build。`proxy` 显式选择 USB 和目标 UDID，只监听回环地址，Ctrl-C 结束。状态检查有 5 秒超时，忽略 HTTP 代理，只有 WDA 返回 `value.ready=true` 才退出成功；这仍仅代表服务就绪，不代表点击成功。

## 后续顺序

1. 手机正常解锁后验证实际坐标点击，并观察截图、MJPEG 与手机响应。
2. 保持 WDA，锁定手机并连接同一设备的官方镜像，验证点击、滑动及文本是否作用于镜像画面。
3. 如有冲突，优先验证 WDA MJPEG + WDA 或原生 USB 视频 + WDA，保留 NativeIosMirror。
4. 可行性确认后直接集成 DeskFlow 现有窗口，不扩展独立测试 App。随后完成编译、签名、打包和产品内实机验收。

## 参考

- https://github.com/appium/WebDriverAgent
- https://github.com/appium/appium-xcuitest-driver
- https://github.com/zhongerxin/iPhone-use
- 固定版本内 `WebDriverAgentLib/Commands/`（原生 WDA 路由）。

上游设计和接口存在不等于本机真机验证通过；本报告以实测日志和设备状态为准。

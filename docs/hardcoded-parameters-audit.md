# 硬编码参数与变量审计

核对日期：2026-11-30。当前状态按源码及已有验收记录整理；本次文档清理不代表重新执行功能测试，也不代表下列待办已获实施授权。

## 当前进度

| 原审计项 | 状态 | 当前事实与剩余工作 |
| --- | --- | --- |
| 1. 默认配置来源 | 部分完成 | 启动先通过原生配置准备主题；config.json、App 初始默认值、browserMock 与 ApiRouter 的默认/校验规则仍重复，尚无统一配置 schema/迁移器 |
| 2. 环境地址与外部入口 | 部分完成 | 测试包支持 DESKFLOW_RELEASE_ENDPOINT；手机分析本地/在线地址、PC 地址允许名单、DeviceMesh URL 及开发端口仍有代码常量 |
| 3. 项目业务数据 | 部分完成 | 用户可维护 AI 模板；默认项目名称、负责人、提示词和联系人仍分布在配置及代码中 |
| 4. 超时、容量与范围 | 未统一 | 设备、scrcpy、录屏、附件、更新和 UI 的内部策略仍分散，没有统一 RuntimeOptions |
| 5. 窗口与布局策略 | 部分完成 | 主窗口比例/几何已集中到 MainWindowGeometry；独立窗口尺寸和多种定时策略仍分散 |
| 6. 主题与文字系统 | 已完成语义键收尾 | v5 包使用分文件 controls/ 和 pages/，构建映射到具名 styles，移除旧编号表；ThemeManager、四类文字和包内按需 CSS/场景统一，校验器拒绝数字参数键。固定窗口几何仍按平台职责维护 |
| 7. Mock、探针与文档固定值 | 部分完成 | 浏览器/生产加载测试使用隔离模拟 API，多项探针已有端口/目录参数；生产默认配置与 Mock 仍未统一生成，尚有固定测试值 |

这里的“完成”只适用于已验证范围：固定布局几何、平台/协议常量、真实图片像素和用户标注色继续保留各自职责，不要求全部变成用户设置。

## 仍需处理的配置来源

- 默认值与校验：[config.json](../config.json)、[App.tsx](../frontend/src/App.tsx)、[browserMock.ts](../frontend/src/platform/browserMock.ts)、[ApiRouter.cs](../native-host/src/Host/ApiRouter.cs)。四类字号范围等仍由多处维护。
- 环境地址：[PhoneMonitorService.cs](../native-host/src/Devices/PhoneMonitorService.cs) 的本地/在线分析地址，[PcLogService.cs](../native-host/src/Services/PcLogService.cs) 的允许名单，以及 [MainForm.cs](../native-host/src/Host/MainForm.cs) 的 DeviceMesh URL。测试包环境变量能力见 [测试包说明](test-packages.md)。
- 项目默认数据：config.json、[app/config.ts](../frontend/src/app/config.ts) 和 ApiRouter 中的默认提示词及迁移规则；联系人和快捷入口仍需区分组织配置与产品默认值。
- 运行策略：PhoneMonitorService 的分段/总录屏时长、附件限制和提交超时，设备命令超时、scrcpy 连接/数据包限制、UpdateService 下载策略、窗口时序等。

建议先统一配置模型和迁移规则，再集中内部策略。允许继续使用代码常量的内容包括 Win32 消息、scrcpy 协议、固定文件名、资源协议、扩展名校验和算法边界。新增配置或改变接口字段仍需遵守 AGENTS.md。

## 已被替代的主题结论

旧审计中的 themeAccents、原生允许色列表、设置主题色入口和 CSS 颜色数量统计均已过期，不能继续作为待办或当前测量值。

现行颜色来源是各包 controls/、pages/、interaction.json、colors.json、regions.json 与 typography.json；公共 CSS 消费语义 Tokens，四类字号/字重保留用户偏好。旧编号颜色、尺寸和效果表已移除。theme_accent 已退出读写和解析，仅在兼容响应中移除旧字段。选中包入口负责配置、生成 CSS、资源和按需场景。

规范及验收见 [主题包](theme-packages.md)、[v2 迁移记录](theme-system-migration.md) 和 [按需加载记录](theme-package-loading.md)。后续修改新增键时同步契约、校验器、类型、两包和失败用例。

## 工程层仍需跟进

初始优化审查中的部分问题已经处理，剩余事项按当前代码区分：

| 事项 | 当前事实 | 后续边界 |
| --- | --- | --- |
| WebView RPC 来源与导航 | MainForm 的 RPC 处理尚无显式 Source 校验，资源映射仍使用 Allow；未见主 WebView 统一导航/权限拦截注册 | 同时覆盖主窗口、独立窗口和 DeviceMesh，不把已有来源限制当作已完成 |
| UI 线程耗时 | 多种设备、更新、提单和测试包 RPC 已后台执行；save_config 与日志仍有同步工作，截图抓取/编码链路仍需测量 | 按实际耗时拆分；窗口、剪贴板与 WebView2 调用遵守 UI 线程要求 |
| JSON 可靠性 | ConfigStore 和截图历史仍直接覆盖写入；剪贴板已具有后台保存和临时文件替换，但没有统一备份/迁移方案 | 不再把剪贴板列为“完全未异步/未原子化”；分别评估失败恢复 |
| 禅道凭据边界 | 密码使用 DPAPI 落盘，但读取配置仍返回解密 password 字段 | has_password 与编辑行为需共同设计，不能只删除前端字段而破坏验证/保存 |
| 离线资源和平台迁移 | 依赖已固定，主题按需分块已完成；Google Fonts 仍在线加载，SDK 工程与 macOS 尚未实现 | 平台进度见 macOS 文档；不重复安排已完成的依赖固定/主题拆分 |
| 发布协议一致性 | 打包/上传脚本仍使用 installerFileName，与约定字段集合冲突 | 见发布文档的明确差异；本次未改脚本、清单或服务端校验 |

单实例通知、稳定启动器、日志归档脱敏、设备事件化等已有实现或独立文档，不再沿用初审中的“尚无实现”描述。性能假设和测量边界见 [Windows 流畅度分析](deskland-windows-performance-analysis.md)，不能用拆分 JS 证明端到端窗口延迟已改善。

## 历史与继续实施

[2026-11-24 原始审计和逐项记录](archive/hardcoded-parameters-audit-2026-11-24.md) 保留当时的测量、失败、自测和一次性夜间安排；[2026-10-31 初审](archive/project-optimization-review-2026-10-31.md) 仅用于追溯。旧调度时间已经过去，本页不重建任务、不确认过去未记录的执行结果，也不将历史授权用于新的推送、合并或发布。

继续实施时，一项完成并自测后再进行下一项，记录实际命令、结果与未覆盖项。前端至少执行 typecheck/build，原生变更补相关隔离 smoke；历史测试数量和运行实例状态保留原日期，不能复制成当前通过结论。

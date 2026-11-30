# DeskFlow iOS / iPadOS 原生开发方案

## 1. 产品边界

iOS/iPadOS 客户端应定位为统一 DeskFlow Backend 的移动控制台：

- 登录和项目切换
- 查看 Agent、Android 设备和在线状态
- 创建或查看测试任务
- 查看日志、截图、录屏和 AI 分析
- 确认重新分析或创建 Bug
- 接收任务和分析状态通知
- 在权限允许时发起设备控制

ADB、scrcpy、FFmpeg、Windows 桌面窗口、全局快捷键和 PC 自更新继续由 PC/macOS Agent 或桌面端负责。

## 2. 迁移策略判断

直接把当前项目迁移为 iOS 原生 App 的适配性较低。原因是当前主要能力集中在 Windows 宿主：

- `ApiRouter` 是本地 RPC，不是稳定的跨平台 API。
- 设备控制依赖 ADB、scrcpy、logcat、FFmpeg。
- 文件、剪贴板、截图、窗口和更新流程依赖 Windows。
- HTTP 提交服务使用固定局域网地址，认证契约不清。
- 当前没有业务 WebSocket/SSE，也没有独立 Backend。

更稳妥的方案是“保留业务语义，重做客户端界面和统一服务边界”。已有提交状态模型、分析字段、附件类别和禅道流程可以作为产品协议输入，但 UI、网络层、设备层需要重新设计。

## 3. 推荐 iOS 技术栈

- SwiftUI
- Swift Concurrency / async-await
- URLSession
- Codable，配合 OpenAPI 生成或手写稳定 DTO
- Keychain 保存短期会话和刷新凭据
- SwiftData 或 SQLite 保存草稿、最近任务和离线缓存
- PhotosPicker / FileImporter 选择附件
- Background URLSession 处理大文件上传和下载
- UserNotifications 接收任务完成提醒
- WebSocket 或 SSE 接收实时事件，REST 轮询作为兜底

不要把 C# RPC 或 `Record<string, (...args:any[]) => Promise<any>>` 直接映射到 Swift。应先冻结 REST、事件、错误码和版本策略。

## 4. 建议的 iOS 项目目录结构

```text
DeskFlow-iOS/
├── App/
│   ├── DeskFlowApp.swift
│   └── AppEnvironment.swift
├── Core/
│   ├── Networking/        # URLSession、认证、重试、APIClient
│   ├── Realtime/          # WebSocket/SSE、事件解码、重连
│   ├── Security/          # Keychain、会话和设备绑定
│   ├── Persistence/       # SwiftData/SQLite、草稿和缓存
│   └── DesignSystem/      # 颜色、组件、排版、iPad 布局
├── Domain/
│   ├── Models/            # User、Project、Agent、Device、Task、Submission
│   ├── UseCases/          # 登录、创建设备任务、确认分析、创建 Bug
│   └── Repositories/      # 协议定义，不绑定具体网络实现
├── Data/
│   ├── API/               # OpenAPI DTO、请求和响应映射
│   ├── Repositories/      # Backend repository 实现
│   └── Uploads/           # 分片上传、后台 URLSession、断点恢复
├── Features/
│   ├── Auth/
│   ├── Dashboard/
│   ├── Agents/
│   ├── Devices/
│   ├── Tasks/
│   ├── Submissions/
│   ├── Reports/
│   └── Settings/
├── Shared/
│   ├── Components/
│   ├── Formatters/
│   └── PreviewData/
└── Tests/
    ├── DomainTests/
    ├── NetworkingTests/
    └── FeatureTests/
```

该目录结构只用于新 iOS 客户端，不要求对当前 Android/Windows 代码做改造。

## 5. iOS 可复用接口

| 接口/业务 | 复用判断 | 需要的改造 |
|---|---|---|
| 提交分析 | 业务语义可复用 | 固定局域网地址改为 Backend；token 改为会话认证；支持分片上传 |
| 查询提交状态 | 可复用 | 增加权限、事件推送和错误码 |
| 确认创建 Bug/重新分析 | 可复用 | Backend 代理禅道，增加幂等和 revision 冲突处理 |
| 禅道登录/用户校验 | 不建议 iOS 直连 | Backend 代理和服务端加密存储 |
| 提交状态机 | 可复用 | 将 `frontend/src/domain/submissions.ts` 语义转为 Swift 领域层 |
| 分析模型 | 可复用 | 以服务端 schema 为准，处理未知字段和版本 |
| 文件附件规则 | 可复用 | 改为后台上传、断点续传和临时 URL |
| PC 更新 | 不复用 | 使用 App Store/TestFlight |
| 本地截图/剪贴板 | 只复用业务意图 | 采用 iOS API，重新定义权限和范围 |

## 6. 必须重写或由 Agent 提供的模块

### 必须 SwiftUI 重写

- 登录、项目、设备、任务、分析、报告、设置页面
- 提交草稿和附件选择
- 图片/视频预览
- 状态轮询、事件订阅和错误提示
- iOS 本地 Keychain、缓存和通知
- iOS 分享、文件导入、Photos 导出
- iPadOS 多栏布局、横屏和外接键盘支持

### 必须由 Backend/Agent 替代

- ADB 设备发现
- logcat 采集
- scrcpy 投屏和输入控制
- FFmpeg 录屏
- Windows 系统剪贴板和桌面截图
- Windows 开机启动、窗口透明度、全屏和更新
- 本地设备输出目录和缓存清理

## 7. 页面规划

1. 登录/组织选择
2. 项目首页
3. Agent 列表
4. 设备列表和设备详情
5. 测试任务列表
6. 创建任务/启动监控
7. 任务实时状态
8. 日志、截图和录屏附件
9. AI 分析结果
10. 分析确认和创建 Bug
11. 测试报告列表、详情和导出
12. 禅道连接设置
13. 通知、缓存和账号设置

iPadOS 建议使用 NavigationSplitView；iPhone 使用 TabView + NavigationStack。设备控制和删除/清理操作必须有明确确认并记录审计事件。

## 8. 权限和系统限制

| 能力 | iOS 处理 |
|---|---|
| 本地网络 | 只有需要访问局域网设备时申请 Local Network；推荐改为访问 HTTPS Backend |
| 照片 | 使用 PhotosPicker，按需授权 |
| 文件 | 使用 FileImporter，避免依赖固定本地路径 |
| 通知 | 任务完成、分析完成、Agent 离线时按需请求 |
| 凭据 | Keychain 保存会话，不保存明文禅道密码 |
| 后台上传 | Background URLSession；大文件分片和断点续传 |
| 后台长时间采集 | 不依赖 iOS 持续运行；由 Agent 采集 |
| 全局快捷键 | iOS 不提供桌面级全局热键，改为 App 内操作或通知入口 |
| 任意系统截图 | iOS 不能像 Windows 一样截取全局桌面，只支持 App 自身或用户选择的媒体 |

## 9. 网络层设计

建议统一 API 前缀 `/api/v1`：

- `POST /auth/login`
- `POST /auth/refresh`
- `GET /projects`
- `GET /agents`
- `GET /devices`
- `POST /tasks`
- `GET /tasks/{taskId}`
- `POST /submissions`
- `GET /submissions/{submissionId}`
- `POST /submissions/{submissionId}/confirm`
- `POST /files/upload-sessions`
- `GET /reports`
- `GET /events/stream` 或 `WSS /events`

以上 `/api/v1` 路由是目标设计，当前均未在仓库实现。现有观察到的接口见 `docs/api/openapi.yaml`。

网络客户端应具备：

- access token 自动刷新
- 请求 ID 和设备/任务上下文
- 统一错误码
- 取消任务和超时
- 指数退避重试
- 离线草稿和网络恢复后继续上传
- 对未知字段向前兼容

## 10. 工作量评估

以下是以 1 名熟悉 SwiftUI 的工程师、Backend 由另一名工程师同步建设、已有产品流程可确认作为前提的相对估算：

| 阶段 | 内容 | 估算 |
|---|---|---:|
| P0 | API 契约确认、登录、项目、任务和提交查询原型 | 1-2 周 |
| P1 | iPhone 核心流程：设备、任务、分析、创建 Bug | 3-5 周 |
| P1 | 文件选择、后台上传、缓存和通知 | 2-3 周 |
| P1 | iPadOS 布局、错误处理、埋点和测试 | 1-2 周 |
| P2 | 实时事件、报告、历史和导出 | 2-4 周 |
| P2 | Agent 控制和画面预览 | 3-6 周，取决于流方案 |
| P3 | 离线能力、复杂权限、WebRTC 实时投屏 | 4-8 周 |

如果 Backend 和 Agent 尚未开始，iOS 首期最合理的目标是“只读设备/任务 + 提交分析 + 结果确认”，不要在第一版复刻 scrcpy 全功能投屏。

## 11. 实施顺序

### P0：冻结事实和契约

1. 获取服务端源码或正式 OpenAPI。
2. 用真实环境抓取登录、提交、查询、确认的完整请求响应。
3. 明确 token 归属、权限、错误码、幂等键和状态机。
4. 定义 Backend、Agent、客户端三组 DTO。
5. 将固定局域网地址改为环境配置和 TLS。

### P1：统一 Backend 最小闭环

1. 用户、项目、RBAC。
2. Agent 注册、心跳、设备列表。
3. 任务创建、状态、取消和结果。
4. 文件上传会话和下载授权。
5. 提交分析、轮询、确认创建 Bug。
6. REST 可用后再补 WebSocket/SSE。

### P2：iOS MVP

1. SwiftUI 登录和项目选择。
2. 设备和任务列表。
3. 任务详情、日志、截图、录屏预览。
4. AI 分析结果和确认流程。
5. Keychain、后台上传、通知和崩溃监控。

### P3：实时和设备控制

1. 任务事件通道。
2. 设备控制命令和审计。
3. 低频画面预览。
4. WebRTC 投屏和移动网络适配。

### P4：Android/PC 统一体验

Android 使用 Compose 复用同一套 Backend 协议；PC 逐步将现有宿主能力转换成 Agent 客户端，保持 Windows 原有设备控制能力。

## 12. 验收标准

- iOS 不需要知道 ADB、scrcpy、FFmpeg 或禅道内部地址。
- 设备、任务、提交、分析和报告都有稳定的版本化 API。
- 大文件在弱网下可恢复上传。
- 分析状态可通过事件更新，并可用 REST 补偿。
- 所有设备控制都经过项目权限、设备锁和审计。
- iPhone 和 iPadOS 页面可独立完成登录、查看任务、查看分析和创建 Bug。
- Backend 不在线时，客户端能明确显示离线状态并保留草稿。

## 13. 当前待后端确认

- 服务端是否有完整代码、OpenAPI 或数据库结构。
- `/submissions` 的正式域名、TLS 和认证方式。
- Token 是否是禅道 Token，是否可以被移动端直接持有。
- AI 分析状态是否可以由事件推送。
- 文件是否有对象存储、签名 URL 和分片上传。
- 是否允许多个 Agent 和多个客户端并行。
- 报告、任务、用户和权限接口是否已经存在但未被当前桌面端使用。

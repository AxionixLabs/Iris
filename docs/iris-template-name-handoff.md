# Horizon 提单模板名称匹配改动清单

Iris 只维护本地模板名称与提示词。用户选定本地模板后，客户端随提单发送名称，不拉取服务端模板目录，不保存服务端模板 ID。下列改动待 Horizon 实施。

## 请求约定

`POST /submissions` 的 JSON 和 multipart 新增可选字符串 `templateName`，适用于 `ai_one_click`、`manual_review`。Iris 发送已保存的本地模板名，长度为 1 至 80，单行。保存时去除首尾空白，保留内部空格、大小写及标点。客户端仍通过 `prompt` 发送本地提示词、设备或日志信息及用户补充说明。

以下为 multipart 业务字段示例，省略令牌与附件。

| 字段 | 截图或 Android 日志 | PC 日志 |
| --- | --- | --- |
| submissionSource | ai_one_click 或 manual_review | manual_review |
| templateName | 灯光控制 | Studio 回归 |
| prompt | 本地提示词和问题上下文 | 本地提示词和日志上下文 |
| projectName | 省略 | 用户单独选定的项目，仅用于确定产品 |
| templateId | 省略 | 省略 |

关联原单的人工分析只传 `previousSubmissionId` 和本次上下文，不传新的模板名、模板 ID 或项目名。保留旧客户端的 `templateId` 和 `projectName` 请求行为。显式指定 `templateName` 时不得同时指定 `templateId` 或 `previousSubmissionId`。

## 服务端修改位置

文件均在 Horizon 的 `src/zentao-bugs-events/` 下。

1. **接口解析**。在 `module.ts` 的请求 schema、`http-payload.ts` 的 multipart 白名单和字段提取、`submission-payload.ts` 的 JSON 白名单及校验中加入 `templateName`。仅接收一个非空单行字符串。非法类型、超长及互斥字段冲突返回 400。当前版本会拒绝未知字段，须先发布服务端再启用新版客户端。
2. **类型与任务记录**。在 `types.ts`、`submission-service.ts` 的请求、来源、持久化和分析上下文中传递名称。保留未传名称与传了名称但未命中的区别。检查重复提交的一致性比较，避免不同名称复用同一个提交 ID 的结果。
3. **首次接收**。在 `submission-service.ts` 用当前账号可见且启用的独立模板筛选 `item.name === parsed.templateName`。不忽略大小写，不删品牌前缀，不折叠空格或标点，不使用别名、包含、拼音或相似度。只能有一个同名候选才能命中。PC 先独立校验所选项目对应的产品，候选产品不一致时不命中，不改写所选产品。
4. **未命中**。无同名、重名、停用、删除、不可见或产品冲突，均继续正常分析，保留全局指令、客户端提示词及附件。产品仍按合法项目或原有产品识别流程确定，不把模板名直接当成项目或产品名。认证失败、目录故障和无效项目仍按原有错误处理。
5. **阻止再次匹配**。在 `ai-log-analysis.ts` 调整 `useProject`。传过 `templateName` 的任务即使没有 `ticketTemplate`，也不能通过项目、产品或提示词再追加旧项目模板。未命中时 `analysis.projectTemplateApplied=false`，不套用服务端模板前缀、优先级和默认指派人。命中时使用现有独立模板处理链，按实际是否注入填写标志。
6. **快照与历史**。首次接收时保存命中模板快照，未命中也保存名称匹配结果。重试、重新分析和关联原单都继承快照或未命中状态，不重新查找。全局系统提示词仍按分析时配置读取。同步更新 `docs/zentao-bugs-events-client.md`。

## 验收用例

| 输入或场景 | 预期 |
| --- | --- |
| 本地与可见启用模板均为 `Studio A`，且唯一 | 服务端模板仅追加一次 |
| `studio A`、`Studio  A`、`Studio-A`、`NEEWER Studio A` 对比 `Studio A` | 全部未命中，继续分析 |
| 同名模板有两条、唯一同名模板不可见或已停用 | 不选第一条，不泄露目录信息 |
| 名称未命中，但旧项目模板能匹配 | 不使用旧模板，保留本地提示词 |
| PC 项目产品与唯一同名模板产品不同 | 沿用所选项目，不套用该模板 |
| 首次未命中后新增同名模板，或首次命中后修改模板 | 原任务重试和关联分析保持原结果，新提交重新匹配 |
| 旧客户端只传 templateId 或 projectName | 现有行为不变 |

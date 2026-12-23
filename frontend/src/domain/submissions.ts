/**
 * 提单任务领域规则模块：包含状态归一化、响应版本合并、PC/移动端人工确认校验、
 * 本地草稿与任务持久化以及状态文案映射。
 */
import type { PcZentaoUser, PendingSubmissionDecision, SubmissionDraft, SubmissionPrecondition, SubmissionResponse, SubmissionStatus, SubmissionTask, SupplementalImage, SupplementalImageRole } from './types'
import {reconcileSubmissionWait} from './submissionWait.ts'

/** 仍处于进行中、需要前端持续轮询的任务状态集合。 */
export const pendingSubmissionStatuses = new Set<SubmissionStatus>(['queued','analyzing','reanalyzing','creating_bug'])
/** 提单编辑草稿在 localStorage 中的存储键名。 */
export const submissionDraftStorageKey = 'iris.submission-drafts.v1'
/** 提单任务列表在 localStorage 中的存储键名。 */
export const submissionTaskStorageKey = 'iris.submission-tasks.v1'
const pcDecisionDraftStorageKey = 'iris.pc-decision-drafts.v1'
/** PC 端人工确认提单时本地可编辑的草稿结构。 */
export type PcDecisionDraft = {steps:string[];expectedResult:string;actualResult:string;assigneeAccount:string;assigneeReviewed?:boolean}

/**
 * 按姓名或账号精确匹配 PC 禅道用户（忽略大小写与首尾空白）；
 * 仅在存在唯一匹配时返回该用户，避免重名误指派。
 */
export const matchPcSuggestedAssignee = (suggestion:string|undefined,users:PcZentaoUser[]):PcZentaoUser|null => {
  const value = (suggestion||'').trim().toLocaleLowerCase('zh-CN')
  if (!value) return null
  const matches = users.filter(user => user.name.trim().toLocaleLowerCase('zh-CN')===value ||
    user.account.trim().toLocaleLowerCase('zh-CN')===value)
  return matches.length===1 ? matches[0] : null
}

/** 在用户尚未人工核对指派人时，尝试按 AI 建议自动预选唯一匹配的禅道账号。 */
export const preselectPcAssignee = (draft:PcDecisionDraft,suggestion:string|undefined,users:PcZentaoUser[]):PcDecisionDraft => {
  if (draft.assigneeAccount || draft.assigneeReviewed) return draft
  const matched = matchPcSuggestedAssignee(suggestion,users)
  return matched ? {...draft,assigneeAccount:matched.account} : draft
}

/**
 * 提交 PC 端确认提单前的前置核验：检查版本有效性、过期时间、产品一致性、
 * 指派人约束以及步骤和结果的字数限制，并返回相对原始分析的变更字段。
 */
export const preparePcConfirmationReview = (response:SubmissionResponse,draft:PcDecisionDraft,users:PcZentaoUser[]) => {
  const invalid = (reason:string) => ({ok:false as const,reason})
  if (!requiresSubmissionConfirmation(response) || !response.submissionId || !(Number(response.analysisRevision)>0))
    return invalid('分析结果不是可确认版本')
  const expiresAt = Date.parse(response.analysisExpiresAt||'')
  if (Number.isFinite(expiresAt) && Date.now()>=expiresAt)
    return invalid('分析结果已过期，请重新发起分析')
  if (!response.product || !(Number(response.product.id) > 0))
    return invalid('服务端尚未返回匹配的禅道产品')
  if (response.requestedProduct?.id && response.requestedProduct.id !== response.product.id)
    return invalid('选定产品与服务端产品未核对一致')
  if (!draft.assigneeAccount || !users.some(user=>user.account===draft.assigneeAccount))
    return invalid('请核对并选择有效的指派账号')
  if (matchPcSuggestedAssignee(response.analysis?.assignedTo,users)?.account !== draft.assigneeAccount)
    return invalid('当前仅支持 AI 建议姓名唯一匹配的账号，改选指派暂不能提交')
  const steps = draft.steps.map(step=>step.trim())
  if (!steps.length || steps.length>8 || steps.some(step=>!step || step.length>300))
    return invalid('操作步骤需保留 1 至 8 项，每项不超过 300 字且不能为空')
  const expected = draft.expectedResult.trim()
  const actual = draft.actualResult.trim()
  if (!expected || expected.length>800 || !actual || actual.length>800)
    return invalid('预期结果和实际结果都需填写且不超过 800 字')
  const originalSteps = (response.analysis?.steps||[]).map(step=>String(step ?? ''))
  const stepsChanged = JSON.stringify(draft.steps)!==JSON.stringify(originalSteps)
  return {ok:true as const,productId:response.product.id,assigneeAccount:draft.assigneeAccount,
    editedSteps:stepsChanged?steps:null,
    editedExpectedResult:draft.expectedResult!==String(response.analysis?.expectedResult||'')?draft.expectedResult:null,
    editedActualResult:stepsChanged||draft.actualResult!==String(response.analysis?.actualResult||'')?draft.actualResult:null}
}

/** 判断提单响应当前是否处于需要人工确认的状态。 */
export const requiresSubmissionConfirmation = (response:SubmissionResponse):boolean =>
  response.echo!==false && (response.status==='analyzed'||response.status==='awaiting_confirmation') &&
  (response.submissionSource!=='pc_log' ||
    (response.decisionStatus!=='created' && response.decisionStatus!=='expired')) &&
  (response.status==='awaiting_confirmation'||response.decisionStatus==='awaiting_confirmation')

/** 归一化前置条件对象；仅当测试版本与系统版本同时非空时返回有效对象，否则返回 null。 */
export const normalizeSubmissionPrecondition = (raw:any):SubmissionPrecondition|null => {
  if (!raw || typeof raw !== 'object') return null
  const testVersion = String(raw.testVersion ?? raw.test_version ?? '').replace(/[\r\n\0]/g,'').trim()
  const osVersion = String(raw.osVersion ?? raw.os_version ?? '').replace(/[\r\n\0]/g,'').trim()
  if (!testVersion || !osVersion) return null
  return {testVersion:testVersion.slice(0,64), osVersion:osVersion.slice(0,64)}
}

/** 移动端提单确认弹窗的可编辑草稿字段。 */
export type SubmissionConfirmationDraft = {
  steps:string[]; expectedResult:string; actualResult:string
  precondition?:{visible:boolean; testVersion:string; osVersion:string}
}

// 校验当前可编辑草稿，同时确保标题、指派人等服务端字段非空；
// 即使分析结果尚不足以提单，也必须允许用户发起重新分析。
export const submissionConfirmationErrors = (response:SubmissionResponse, draft:SubmissionConfirmationDraft):string[] => {
  const errors:string[] = []
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(response.submissionId||''))
    errors.push('缺少有效的提单编号，请重新获取分析结果')
  const revision = Number(response.analysisRevision)
  if (!Number.isInteger(revision) || revision<=0)
    errors.push('缺少有效的分析版本，请重新获取分析结果')
  const hasText = (value:unknown) => typeof value==='string' && !!value.trim()
  const steps = draft.steps.map(step=>step.trim())
  while (steps.length>0 && !steps[steps.length-1]) steps.pop()
  const missing = [
    !hasText(response.analysis?.title) && '缺陷标题',
    !hasText(response.analysis?.assignedTo) && '指派人',
    (!steps.length || steps.some(step=>!step)) && '操作步骤',
    !hasText(draft.expectedResult) && '预期结果',
    !hasText(draft.actualResult) && '实际结果',
  ].filter(Boolean)
  if (missing.length) errors.push(`缺少必填项：${missing.join('、')}`)
  if (steps.length>8) errors.push('操作步骤最多只能保留 8 项')
  if (steps.some(step=>step.length>300)) errors.push('每项操作步骤最多 300 个字符')
  if (draft.expectedResult.length>800) errors.push('预期结果最多 800 个字符')
  if (draft.actualResult.length>800) errors.push('实际结果最多 800 个字符')
  if (draft.precondition?.visible) {
    const testVersion = draft.precondition.testVersion.trim()
    const osVersion = draft.precondition.osVersion.trim()
    if (!testVersion || !osVersion)
      errors.push('前置条件的测试版本和系统版本不能为空')
    if (testVersion.length>64 || osVersion.length>64)
      errors.push('前置条件每项最多 64 个字符')
  }
  return errors
}

/** 汇总 PC 提单附件中日志与预期/实际截图的数量分布。 */
export const pcSubmissionAttachmentSummary = (attachments:SubmissionResponse['attachments']) => {
  if (!Array.isArray(attachments)) return null
  const logs = attachments.filter(item => item?.category === 'log').length
  const expected = attachments.filter(item => item?.category === 'screenshot' && item.role === 'expected_screenshot').length
  const actual = attachments.filter(item => item?.category === 'screenshot' && item.role === 'defect_screenshot').length
  return {total:attachments.length,logs,expected,actual,other:attachments.length-logs-expected-actual}
}

/** 提取提单失败的可读错误提示，对 AI 输出结构校验失败补充字段定位说明。 */
export const submissionFailureMessage = (response:SubmissionResponse):string => {
  if (response.failure?.code === 'ai_output_schema_invalid') {
    const detail = response.failure.message || response.error || ''
    const field = /\bfield:\s*([A-Za-z_][A-Za-z0-9_]*)\b/.exec(detail)?.[1]
    return `AI 返回结果格式校验失败${field ? `（${field} 字段）` : ''}，本次分析未完成，请重新发起分析。`
  }
  return response.failure?.message || response.error || response.message || '日志分析失败'
}

// 分析就绪与后续创建缺陷属于两个独立的反馈事件；
// 等待态响应可能保留旧分析结果，不应重复触发通知。
export const submissionFeedbackKey = (response:SubmissionResponse):string => {
  if (response.echo===false || !['analyzed','awaiting_confirmation'].includes(response.status) ||
    !response.analysis || !response.submissionId) return ''
  return JSON.stringify([response.submissionId,response.analysisRevision||response.completedAt||'',
    response.decisionStatus||'',response.outcome?.action||'',
    response.outcome?.action==='create_bug'?response.outcome.bugId:'',response.analysis.title])
}

/** 将服务端或宿主返回的原始提单响应字段（含蛇形/驼峰兼容）归一化为标准结构。 */
export const normalizeSubmissionResponse = (raw:any):SubmissionResponse => {
  let status = String(raw?.analysis_status || raw?.status || 'queued').trim().toLowerCase() as SubmissionStatus
  if (status!=='failed' && status!=='expired' && status!=='awaiting_confirmation') {
    if (raw?.decisionStatus==='reanalyzing') status='reanalyzing'
    else if (raw?.decisionStatus==='creating_bug') status='creating_bug'
  }
  const precondition = normalizeSubmissionPrecondition(raw?.precondition)
  const editedPrecondition = normalizeSubmissionPrecondition(raw?.editedPrecondition ?? raw?.edited_precondition)
  return {
    ...raw,
    submissionId:String(raw?.submissionId || raw?.submission_id || ''),
    submissionSource:raw?.submissionSource || raw?.submission_source,
    ...(precondition ? {precondition} : {}),
    ...(editedPrecondition ? {editedPrecondition} : {}),
    status:['queued','analyzing','reanalyzing','creating_bug','awaiting_confirmation','analyzed','expired','failed'].includes(status) ? status : 'queued',
    ...(status==='awaiting_confirmation' &&
      (raw?.submissionSource!=='pc_log' && raw?.submission_source!=='pc_log' || raw?.decisionStatus!=='created')
      ? {decisionStatus:'awaiting_confirmation'} : {}),
  }
}

/**
 * 计算提单任务在列表排序与展示中使用的活跃时间戳；
 * 仅当核心业务状态发生变化时才推进时间，避免纯轮询刷新打乱排序。
 */
export const submissionActivityTime = (previous:SubmissionTask|undefined, response:SubmissionResponse,
  feature:string, sessionPath:string, now=Date.now()):number => {
  // 从本地恢复的排队任务保留服务端接收时间，避免旧版客户端在每次状态轮询时覆盖 updatedAt。
  const receivedAt = Date.parse(response.receivedAt||'')
  if (response.status==='queued' && !previous?.pendingDecision && Number.isFinite(receivedAt)) return receivedAt
  const activity = (value:SubmissionResponse) => JSON.stringify([
    value.status,value.decisionStatus,value.analysisRevision,value.analysis,value.outcome,
    value.failure,value.error,value.message,value.duplicate,
  ])
  if (previous && previous.feature===feature && previous.sessionPath===sessionPath &&
    activity(previous.response)===activity(response)) return previous.updatedAt
  if (!previous) {
    const serverTime = Date.parse(response.completedAt||response.startedAt||response.receivedAt||'')
    if (Number.isFinite(serverTime)) return serverTime
  }
  return now
}

/**
 * 协调新旧提单响应与本地待决操作：
 * 丢弃版本号或修订号倒退的乱序响应，并在重新分析/创建缺陷完成前维持前端过渡状态。
 */
export const reconcileSubmissionResponse = (previous:SubmissionResponse|undefined,raw:any,
  pendingDecision?:PendingSubmissionDecision) => {
  const incoming = normalizeSubmissionResponse(raw)
  if (previous && Number(incoming.analysisRevision)>0 &&
    Number(incoming.analysisRevision)<Number(previous.analysisRevision))
    return {response:previous,pendingDecision,stale:true}
  if (previous && Number(incoming.stateVersion)>0 && Number(incoming.stateVersion)<Number(previous.stateVersion))
    return {response:previous,pendingDecision,stale:true}
  const status = raw?.analysis_status||raw?.status ? incoming.status : previous?.status||incoming.status
  const response = normalizeSubmissionResponse({...previous,...raw,
    submissionId:incoming.submissionId||previous?.submissionId||'',status,analysis_status:status,
    // 回显设置变更仅作用于新提单，不影响已存在的历史任务。
    echo:previous?.echo ?? raw?.echo,
    // 轮询响应未返回前置条件时保留本地已知值，避免重新分析或刷新时丢失。
    precondition:raw?.precondition ?? previous?.precondition,
    editedPrecondition:raw?.editedPrecondition ?? raw?.edited_precondition ?? previous?.editedPrecondition})
  if (!pendingDecision) return {response,pendingDecision:undefined,stale:false}
  const finished = response.status==='failed' || response.status==='expired' || response.decisionStatus==='expired' ||
    (['analyzed','awaiting_confirmation'].includes(response.status) && (pendingDecision.action==='reanalyze'
      ? Number(response.analysisRevision)>pendingDecision.analysisRevision && !!raw?.analysis
      : response.decisionStatus==='created'||response.outcome?.action==='create_bug'))
  if (finished) return {response,pendingDecision:undefined,stale:false}
  const pendingStatus = pendingDecision.action==='reanalyze'?'reanalyzing':'creating_bug'
  return {response:{...response,status:pendingStatus,analysis_status:pendingStatus,decisionStatus:pendingStatus} as SubmissionResponse,
    pendingDecision,stale:false}
}

const loadRecord = <T>(key:string):Record<string,T> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

const pcDecisionDraftKey = (response:SubmissionResponse) =>
  `${response.submissionId}:${Math.max(0,Number(response.analysisRevision)||0)}`

/** 按提单 ID 与分析修订号加载 PC 端人工确认草稿，缺失项回退到服务端编辑值或原始分析结果。 */
export const loadPcDecisionDraft = (response:SubmissionResponse):PcDecisionDraft => {
  const fallback = {
    steps:Array.isArray(response.editedSteps) ? response.editedSteps : response.analysis?.steps || [],
    expectedResult:response.editedExpectedResult ?? response.analysis?.expectedResult ?? '',
    actualResult:response.editedActualResult ?? response.analysis?.actualResult ?? '',
  }
  const saved = response.submissionId
    ? loadRecord<PcDecisionDraft>(pcDecisionDraftStorageKey)[pcDecisionDraftKey(response)] : undefined
  return {
    steps:(Array.isArray(saved?.steps) ? saved.steps : fallback.steps).map(step=>String(step ?? '')),
    expectedResult:String(saved?.expectedResult ?? fallback.expectedResult),
    actualResult:String(saved?.actualResult ?? fallback.actualResult),
    assigneeAccount:String(saved?.assigneeAccount ?? ''),
    assigneeReviewed:saved?.assigneeReviewed === true ||
      (saved?.assigneeReviewed === undefined && !!saved?.assigneeAccount),
  }
}

/** 保存 PC 端人工确认草稿到 localStorage，按最近更新时间保留最多 40 条记录。 */
export const persistPcDecisionDraft = (response:SubmissionResponse,draft:PcDecisionDraft) => {
  if (!response.submissionId) return
  const entries = Object.entries({...loadRecord<PcDecisionDraft & {updatedAt:number}>(pcDecisionDraftStorageKey),
    [pcDecisionDraftKey(response)]:{...draft,updatedAt:Date.now()}})
    .sort((left,right)=>right[1].updatedAt-left[1].updatedAt).slice(0,40)
  window.localStorage.setItem(pcDecisionDraftStorageKey,JSON.stringify(Object.fromEntries(entries)))
}

/** 从 localStorage 恢复提单任务列表，并重算每个待处理任务的等待元数据。 */
export const loadSubmissionTasks = () => Object.fromEntries(Object.entries(loadRecord<SubmissionTask>(submissionTaskStorageKey))
  .filter(([,task])=>!!task?.response?.submissionId)
  .map(([id,task])=>{
    const {response,pendingDecision} = reconcileSubmissionResponse(undefined,task.response,task.pendingDecision)
    const restored = {...task,response,pendingDecision}
    return [id,{...restored,clientWait:reconcileSubmissionWait(task,restored)}]
  })) as Record<string,SubmissionTask>

/** 从 localStorage 加载提单补充信息草稿表。 */
export const loadSubmissionDrafts = () => loadRecord<SubmissionDraft>(submissionDraftStorageKey)

/** 规范化文件路径格式（统一反斜杠、去除末尾斜杠并转小写）以便作为跨平台去重键。 */
export const normalizedFilePath = (value:string) => String(value||'').replace(/\//g,'\\').replace(/\\+$/,'').toLocaleLowerCase('en-US')

/** 根据记录 ID 或会话路径生成提单草稿的唯一索引键。 */
export const submissionDraftKey = (recordId:string,sessionPath:string) => recordId
  ? `record:${recordId}`
  : `path:${normalizedFilePath(sessionPath)}`

/** 规范化单张补充图片对象，缺省路径时返回 null。 */
export const normalizeSupplementalImage = (item:any,fallbackRole:SupplementalImageRole='expected_screenshot'):SupplementalImage|null => {
  const path = String(item?.path || '').trim()
  if (!path) return null
  const role:SupplementalImageRole = item?.role==='defect_screenshot'||item?.role==='expected_screenshot'
    ? item.role : fallbackRole
  return {
    path,
    name:String(item?.name || '图片'),
    size:Math.max(0,Number(item?.size)||0),
    width:Math.max(0,Number(item?.width)||0),
    height:Math.max(0,Number(item?.height)||0),
    preview_data:String(item?.preview_data||''),
    role,
  }
}

/** 将提单响应状态与结果动作映射为界面展示的中文状态标签。 */
export const submissionStatusLabel = (response:SubmissionResponse) => {
  if (response.status==='failed') return ({QUEUE_TIMEOUT:'排队超时',ANALYSIS_TIMEOUT:'分析超时',
    BUG_CREATE_RESULT_UNKNOWN:'结果待核实'} as Record<string,string>)[response.failure?.code||'']||'失败'
  if (response.status==='expired') return '已过期'
  if (response.status==='queued') return '排队中'
  if (response.status==='analyzing') return '分析中'
  if (response.status==='reanalyzing') return '重新分析中'
  if (response.status==='creating_bug') return '提单中'
  if (response.decisionStatus==='expired') return '已过期'
  if (requiresSubmissionConfirmation(response)) return '待确认'
  if (response.decisionStatus==='reanalyzing') return '重新分析中'
  if (response.decisionStatus==='created') return '已提单'
  return response.outcome?.action==='create_bug' ? '已提单' : response.outcome?.action==='notify_dingtalk' ? '已通知' : '已完成'
}

/** 判断提单任务是否允许从提单记录列表重新提交。 */
export const canRetrySubmissionTask = (task:SubmissionTask|undefined):boolean => {
  if (!task?.response?.submissionId) return false
  if (task.response.status!=='failed' && task.response.status!=='expired') return false
  if (task.retryPayload) return true
  return task.response.submissionSource!=='pc_log' &&
    (!!task.response.screenshot_path || !!task.sessionPath)
}

/** 持久化提单任务映射表到 localStorage；空间不足时自动裁剪重试快照中的内联缩略图。 */
export const persistSubmissionTasks = (value:Record<string,SubmissionTask>) => {
  try {
    window.localStorage.setItem(submissionTaskStorageKey,JSON.stringify(value))
  } catch {
    const compact = Object.fromEntries(Object.entries(value).map(([id,task])=>{
      const payload = task?.retryPayload
      if (!payload || payload.kind==='pc_log' || !payload.supplementalImages.length) return [id,task]
      return [id,{
        ...task,
        retryPayload:{
          ...payload,
          supplementalImages:payload.supplementalImages.map(image=>({...image,preview_data:''})),
        },
      }]
    }))
    window.localStorage.setItem(submissionTaskStorageKey,JSON.stringify(compact))
  }
}

/** 持久化提单草稿映射表到 localStorage。 */
export const persistSubmissionDrafts = (value:Record<string,SubmissionDraft>) =>
  window.localStorage.setItem(submissionDraftStorageKey,JSON.stringify(value))

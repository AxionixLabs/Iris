import type { PendingSubmissionDecision, SubmissionDraft, SubmissionResponse, SubmissionStatus, SubmissionTask, SupplementalImage, SupplementalImageRole } from './types'
import {reconcileSubmissionWait} from './submissionWait.ts'

export const pendingSubmissionStatuses = new Set<SubmissionStatus>(['queued','analyzing','reanalyzing','creating_bug'])
export const submissionDraftStorageKey = 'deskflow.submission-drafts.v1'
export const submissionTaskStorageKey = 'deskflow.submission-tasks.v1'

export const requiresSubmissionConfirmation = (response:SubmissionResponse):boolean =>
  response.echo!==false && (response.status==='analyzed'||response.status==='awaiting_confirmation') &&
  (response.status==='awaiting_confirmation'||response.decisionStatus==='awaiting_confirmation')

export type SubmissionConfirmationDraft = {steps:string[]; expectedResult:string; actualResult:string}

// Validate the current editable draft, while keeping server-owned fields such
// as the title and assignee mandatory. Reanalysis must remain available even
// when the analysis is not complete enough to create a BUG.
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
  return errors
}

// A ready analysis and a subsequently created BUG are separate feedback events.
// Pending responses may retain an older analysis; they must not notify again.
export const submissionFeedbackKey = (response:SubmissionResponse):string => {
  if (response.echo===false || !['analyzed','awaiting_confirmation'].includes(response.status) ||
    !response.analysis || !response.submissionId) return ''
  return JSON.stringify([response.submissionId,response.analysisRevision||response.completedAt||'',
    response.decisionStatus||'',response.outcome?.action||'',
    response.outcome?.action==='create_bug'?response.outcome.bugId:'',response.analysis.title])
}

export const normalizeSubmissionResponse = (raw:any):SubmissionResponse => {
  let status = String(raw?.analysis_status || raw?.status || 'queued').trim().toLowerCase() as SubmissionStatus
  if (status!=='failed' && status!=='expired' && status!=='awaiting_confirmation') {
    if (raw?.decisionStatus==='reanalyzing') status='reanalyzing'
    else if (raw?.decisionStatus==='creating_bug') status='creating_bug'
  }
  return {
    ...raw,
    submissionId:String(raw?.submissionId || raw?.submission_id || ''),
    status:['queued','analyzing','reanalyzing','creating_bug','awaiting_confirmation','analyzed','expired','failed'].includes(status) ? status : 'queued',
    ...(status==='awaiting_confirmation'?{decisionStatus:'awaiting_confirmation'}:{}),
  }
}

export const submissionActivityTime = (previous:SubmissionTask|undefined, response:SubmissionResponse,
  feature:string, sessionPath:string, now=Date.now()):number => {
  // A restored queued task retains the time the server accepted it, even if an
  // older client had overwritten updatedAt on every status poll.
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
    // A setting change only affects new submissions, never an existing task.
    echo:previous?.echo ?? raw?.echo})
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

export const loadSubmissionTasks = () => Object.fromEntries(Object.entries(loadRecord<SubmissionTask>(submissionTaskStorageKey))
  .filter(([,task])=>!!task?.response?.submissionId)
  .map(([id,task])=>{
    const {response,pendingDecision} = reconcileSubmissionResponse(undefined,task.response,task.pendingDecision)
    const restored = {...task,response,pendingDecision}
    return [id,{...restored,clientWait:reconcileSubmissionWait(task,restored)}]
  })) as Record<string,SubmissionTask>
export const loadSubmissionDrafts = () => loadRecord<SubmissionDraft>(submissionDraftStorageKey)
export const normalizedFilePath = (value:string) => String(value||'').replace(/\//g,'\\').replace(/\\+$/,'').toLocaleLowerCase('en-US')
export const submissionDraftKey = (recordId:string,sessionPath:string) => recordId
  ? `record:${recordId}`
  : `path:${normalizedFilePath(sessionPath)}`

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

export const submissionStatusLabel = (response:SubmissionResponse) => {
  if (response.status==='queued') return '排队中'
  if (response.status==='analyzing') return '分析中'
  if (response.status==='reanalyzing') return '重新分析中'
  if (response.status==='creating_bug') return '提单中'
  if (response.status==='expired') return '已过期'
  if (response.decisionStatus==='expired') return '已过期'
  if (requiresSubmissionConfirmation(response)) return '待确认'
  if (response.decisionStatus==='reanalyzing') return '重新分析中'
  if (response.decisionStatus==='created') return '已提单'
  if (response.status==='failed') return ({QUEUE_TIMEOUT:'排队超时',ANALYSIS_TIMEOUT:'分析超时',
    BUG_CREATE_RESULT_UNKNOWN:'结果待核实'} as Record<string,string>)[response.failure?.code||'']||'失败'
  return response.outcome?.action==='create_bug' ? '已提单' : response.outcome?.action==='notify_dingtalk' ? '已通知' : '已完成'
}

export const persistSubmissionTasks = (value:Record<string,SubmissionTask>) =>
  window.localStorage.setItem(submissionTaskStorageKey,JSON.stringify(value))
export const persistSubmissionDrafts = (value:Record<string,SubmissionDraft>) =>
  window.localStorage.setItem(submissionDraftStorageKey,JSON.stringify(value))

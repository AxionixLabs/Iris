import type { SubmissionDraft, SubmissionResponse, SubmissionStatus, SubmissionTask, SupplementalImage, SupplementalImageRole } from './types'

export const pendingSubmissionStatuses = new Set<SubmissionStatus>(['queued','analyzing','reanalyzing','creating_bug'])
export const submissionDraftStorageKey = 'deskflow.submission-drafts.v1'
export const submissionTaskStorageKey = 'deskflow.submission-tasks.v1'

export const normalizeSubmissionResponse = (raw:any):SubmissionResponse => {
  const status = String(raw?.analysis_status || raw?.status || 'queued') as SubmissionStatus
  return {
    ...raw,
    submissionId:String(raw?.submissionId || raw?.submission_id || ''),
    status:['queued','analyzing','reanalyzing','creating_bug','analyzed','expired','failed'].includes(status) ? status : 'queued',
  }
}

const loadRecord = <T>(key:string):Record<string,T> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

export const loadSubmissionTasks = () => loadRecord<SubmissionTask>(submissionTaskStorageKey)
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
  if (response.decisionStatus==='awaiting_confirmation') return '待确认'
  if (response.decisionStatus==='reanalyzing') return '重新分析中'
  if (response.decisionStatus==='created') return '已提单'
  if (response.status==='failed') return '失败'
  return response.outcome?.action==='create_bug' ? '已提单' : response.outcome?.action==='notify_dingtalk' ? '已通知' : '已完成'
}

export const persistSubmissionTasks = (value:Record<string,SubmissionTask>) =>
  window.localStorage.setItem(submissionTaskStorageKey,JSON.stringify(value))
export const persistSubmissionDrafts = (value:Record<string,SubmissionDraft>) =>
  window.localStorage.setItem(submissionDraftStorageKey,JSON.stringify(value))

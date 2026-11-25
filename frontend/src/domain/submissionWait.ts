import type {SubmissionClientWait, SubmissionResponse, SubmissionStatus, SubmissionTask} from './types'

const minute = 60_000
export const submissionWaitGraceMs = 30_000
const policies = {
  queued:{warning:minute,timeout:3*minute,label:'排队',serverLabel:'排队中'},
  analyzing:{warning:3*minute,timeout:5*minute,label:'分析',serverLabel:'分析中'},
  reanalyzing:{warning:3*minute,timeout:5*minute,label:'重新分析',serverLabel:'重新分析中'},
  creating_bug:{warning:30_000,timeout:2*minute,label:'提单',serverLabel:'创建缺陷中'},
} as const
const pendingPhase = (response:SubmissionResponse):keyof typeof policies|undefined =>
  Object.prototype.hasOwnProperty.call(policies,response.status) ? response.status as keyof typeof policies : undefined
const timestamp = (value:string|undefined) => {
  const parsed = Date.parse(value||'')
  return Number.isFinite(parsed) ? parsed : undefined
}

// Local waiting metadata never changes the server's task status. Dates are
// persisted so reopening a window or restarting cannot grant another timeout.
export const reconcileSubmissionWait = (previous:SubmissionTask|undefined, task:SubmissionTask,
  now=Date.now(), observation?:{serverNow?:string;checked?:boolean;serverPhase?:SubmissionStatus;serverDeadlineAt?:string|null}):SubmissionClientWait|undefined => {
  const phase = pendingPhase(task.response)
  if (!phase) return undefined
  const phaseKey = `${phase}:${task.pendingDecision?.requestId||task.response.attempt||''}`
  const stored = previous?.clientWait
  const same = stored?.phaseKey===phaseKey && Number.isFinite(stored.startedAt) && Number.isFinite(stored.deadlineAt)
    && Number.isFinite(stored.clockOffsetMs) ? stored : undefined
  const serverNow = timestamp(observation?.serverNow)
  const priorOffset = previous?.clientWait?.clockOffsetMs
  const clockOffsetMs = serverNow===undefined ? (Number.isFinite(priorOffset)?priorOffset!:0) : now-serverNow
  const response = task.response
  const decisionStart = task.pendingDecision?.startedAt
  const changedPhase = previous && previous.response.status!==phase
  const serverStart = timestamp(phase==='queued' ? response.queuedAt||response.receivedAt
    : response.phaseStartedAt || (task.pendingDecision ? undefined
      : phase==='creating_bug' ? undefined : response.startedAt || (!changedPhase?response.receivedAt:undefined)))
  const startedAt = decisionStart ?? (serverStart===undefined ? same?.startedAt??now : serverStart+clockOffsetMs)
  const suppliedDeadline = observation?.serverDeadlineAt
  const deadlineValue = suppliedDeadline===null ? undefined : suppliedDeadline ?? (phase==='queued' ? response.queueDeadlineAt
    : phase==='creating_bug' ? response.creationDeadlineAt : response.runDeadlineAt)
  // A reanalysis request may briefly receive the previous completed analysis.
  // Its old run deadline must not expire the new decision's waiting period.
  const serverDeadline = !task.pendingDecision || observation?.serverPhase===phase ? timestamp(deadlineValue) : undefined
  const deadlineAt = serverDeadline===undefined ? same?.deadlineAt??startedAt+policies[phase].timeout : serverDeadline+clockOffsetMs
  return {phase,phaseKey,startedAt,deadlineAt,clockOffsetMs,
    lastCheckedAt:observation?.checked ? now : same?.lastCheckedAt,
    syncError:observation?.checked ? undefined : same?.syncError}
}

export const submissionWaitView = (task:SubmissionTask, now=Date.now()) => {
  const phase = pendingPhase(task.response)
  if (!phase) return undefined
  const wait = task.clientWait || reconcileSubmissionWait(undefined,task,now)!
  const policy = policies[phase]
  const stopAt = wait.deadlineAt+submissionWaitGraceMs
  if (now>=stopAt) return {
    kind:'overdue' as const,stopAt,label:phase==='creating_bug'?'提单结果待核实':`${policy.label}等待超时`,
    message:wait.syncError
      ? `${policy.label}等待超时，暂时无法同步状态；服务端最后状态：${policy.serverLabel}。可手动刷新状态。`
      : phase==='creating_bug'
        ? '提单结果等待超时，服务端仍在创建缺陷。请先刷新确认结果，避免重复提单。'
        : `${policy.label}等待超时，服务端仍显示${policy.serverLabel}。已暂停自动查询，可手动刷新状态。`,
  }
  if (wait.syncError) return {kind:'sync_error' as const,stopAt,label:'状态同步失败',
    message:`暂时无法同步状态，服务端最后状态：${policy.serverLabel}。正在重试查询。`}
  if (now>=Math.min(wait.startedAt+policy.warning,wait.deadlineAt)) return {
    kind:'slow' as const,stopAt,label:phase==='creating_bug'?'正在确认提单结果':`${policy.label}耗时较长`,
    message:phase==='creating_bug'?'正在确认提单结果，请勿重复提交。':`${policy.label}耗时较长，仍在等待服务端处理。`,
  }
  return {kind:'waiting' as const,stopAt,label:policy.serverLabel,message:''}
}

export const submissionPollDelay = (task:SubmissionTask, now=Date.now()) => {
  const wait = task.clientWait
  const elapsed = now-(wait?.startedAt??now)
  const delay = elapsed<15_000 ? 1000 : elapsed<105_000 ? 2000 : 5000
  return Math.max(0,Math.min(delay,(submissionWaitView(task,now)?.stopAt??now)-now))
}

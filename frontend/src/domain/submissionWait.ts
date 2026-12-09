/**
 * 提单分析与创建缺陷阶段的客户端等待策略模块：
 * 负责时钟偏移校准、阶段超时判断、等待态展示视图计算及轮询退避间隔。
 */
import type {SubmissionClientWait, SubmissionResponse, SubmissionStatus, SubmissionTask} from './types'

const minute = 60_000

/** 服务端截止时间之后的本地宽限毫秒数，避免临界抖动误判超时。 */
export const submissionWaitGraceMs = 30_000

// 各待处理阶段的告警阈值与默认超时策略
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

// 本地等待元数据绝不会修改服务端任务状态；
// 时间戳会持久化保存，防止重开窗口或重启应用后重新获得新的超时时间。
export const reconcileSubmissionWait = (previous:SubmissionTask|undefined, task:SubmissionTask,
  now=Date.now(), observation?:{serverNow?:string;checked?:boolean;serverPhase?:SubmissionStatus;serverDeadlineAt?:string|null}):SubmissionClientWait|undefined => {
  const phase = pendingPhase(task.response)
  if (!phase) return undefined
  const phaseKey = `${phase}:${task.pendingDecision?.requestId||task.response.attempt||''}`
  const stored = previous?.clientWait
  const same = stored?.phaseKey===phaseKey && Number.isFinite(stored.startedAt) && Number.isFinite(stored.deadlineAt)
    && Number.isFinite(stored.clockOffsetMs) ? stored : undefined
  // 计算并继承客户端与服务端的时间偏移量，使服务端时间能准确换算到本地单调对比基准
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
  // 重新分析请求发出后可能短暂收到上一轮已完成的分析响应，
  // 不能用旧的执行截止时间让新决策的等待周期提前过期。
  const serverDeadline = !task.pendingDecision || observation?.serverPhase===phase ? timestamp(deadlineValue) : undefined
  const deadlineAt = serverDeadline===undefined ? same?.deadlineAt??startedAt+policies[phase].timeout : serverDeadline+clockOffsetMs
  return {phase,phaseKey,startedAt,deadlineAt,clockOffsetMs,
    lastCheckedAt:observation?.checked ? now : same?.lastCheckedAt,
    syncError:observation?.checked ? undefined : same?.syncError}
}

/**
 * 根据当前时间和任务等待元数据生成界面等待状态摘要（正常等待、耗时较长、同步失败或已超时）。
 */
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

/**
 * 计算下一次状态轮询的退避延迟：15 秒内每 1 秒、105 秒内每 2 秒、其后每 5 秒，
 * 并确保不超过自动停止轮询的截止时刻。
 */
export const submissionPollDelay = (task:SubmissionTask, now=Date.now()) => {
  const wait = task.clientWait
  const elapsed = now-(wait?.startedAt??now)
  const delay = elapsed<15_000 ? 1000 : elapsed<105_000 ? 2000 : 5000
  return Math.max(0,Math.min(delay,(submissionWaitView(task,now)?.stopAt??now)-now))
}

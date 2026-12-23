/** 提单历史记录列表弹窗：按时间倒序展示设备/桌面/截图提单进度、刷新按钮及禅道 Bug 跳转。 */
import {Button} from '../controls/Button'
import { createPortal } from 'react-dom'
import { ArrowUpRight, FileText, RotateCcw, X } from '../../themes/icons'
import { canRetrySubmissionTask, submissionFailureMessage, submissionStatusLabel } from '../../domain/submissions'
import {submissionWaitView} from '../../domain/submissionWait'
import {SubmissionRefreshButton} from '../submissions/SubmissionRefreshButton'
import {RecordsWindowActions} from './RecordsWindowActions'

type SubmissionRecordsDialogModel = Record<string, any>

/** 提取提单记录用于排序和展示的时间戳（优先采用服务端接收/开始/完成时间）。 */
const submissionRecordTimestamp = (task:any) => {
  const response=task?.response||{}
  const source=response.receivedAt||response.startedAt||response.completedAt
  const parsed=source ? Date.parse(String(source)) : Number.NaN
  return Number.isFinite(parsed) ? parsed : Number(task?.updatedAt)||0
}

const formatSubmissionRecordTime = (task:any) => {
  const timestamp=submissionRecordTimestamp(task)
  if (!timestamp) return '--'
  const date=new Date(timestamp)
  const pad=(value:number)=>String(value).padStart(2,'0')
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function SubmissionRecordsDialog({model}:{model:SubmissionRecordsDialogModel}) {
  const { submissionRecordsOpen, submissionHistory, closeEmbeddedRecords, feedbackPending, openSubmissionFeedback, refreshSubmissionTask, submissionRefreshBusy, retrySubmissionTask, submissionRetryBusy, call, activeTheme, activeThemeAccent, styleVariables, standalone, beginDialogDrag, closeRecordsWindow, minimizeRecordsWindow } = model as any
  if (!submissionRecordsOpen) return null
  const sortedSubmissionHistory=[...submissionHistory].sort((left:any,right:any)=>submissionRecordTimestamp(right)-submissionRecordTimestamp(left))
  return createPortal(
<div className={`device-log-dialog-backdrop themed-dialog-root workflow-dialog-root ${standalone?'records-window-backdrop':'embedded-dialog-root'} theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(!standalone&&event.target===event.currentTarget)closeEmbeddedRecords()}}>
      <section className="device-log-record-panel device-log-record-dialog submission-records-dialog" data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="submission-records-dialog-title" onMouseDown={event=>event.stopPropagation()}>
        <div className={`device-log-record-heading submission-records-heading${standalone?' dialog-drag-region':''}`} onMouseDown={event=>{if(standalone&&event.button===0&&!((event.target as HTMLElement).closest('button,input,label')))beginDialogDrag()}}>
          <span className="submission-records-heading-main"><i className="submission-records-heading-icon"><FileText size={17}/></i><span><b id="submission-records-dialog-title">提单记录</b><small>AI 分析与禅道提交历史</small></span><em className="submission-records-count">{submissionHistory.length}</em></span>
          {standalone?<RecordsWindowActions close={closeRecordsWindow} minimize={minimizeRecordsWindow}/>:<Button variant="icon" type="button" className="device-log-close" title="关闭提单记录" aria-label="关闭提单记录" onClick={()=>closeEmbeddedRecords()}><X size={16}/></Button>}
        </div>
        <div className="device-log-record-list submission-records-list">
          {!submissionHistory.length&&<div className="submission-records-empty"><b>还没有提单记录</b><span>完成一次 AI 一键提单后，记录会显示在这里。</span></div>}
          {sortedSubmissionHistory.map((task:any)=>{
            const response=task.response
            const canOpen=response.echo!==false&&!(response.status==='failed'&&!response.analysis)
            const source=response.submissionSource==='pc_log'?'桌面':task.sessionPath?'设备':'截图'
            const title=response.analysis?.title||task.feature||'AI 一键提单'
            const time=formatSubmissionRecordTime(task)
            const wait=submissionWaitView(task)
            const notice=wait&&wait.kind!=='waiting'?wait:undefined
            const outcome=response.outcome?.action==='create_bug'?`BUG #${response.outcome.bugId}`:wait?.label||submissionStatusLabel(response)
            const statusClass=notice?'warning':response.status
            const detail=notice?.message||(response.status==='failed'
              ? response.submissionSource==='pc_log' ? submissionFailureMessage(response)
                : response.failure?.message||response.error||response.message : '')
            const bugOutcome=response.outcome?.action==='create_bug'?response.outcome:null
            const opening=!!response.submissionId&&feedbackPending===response.submissionId
            const canRetry=canRetrySubmissionTask(task)
            const retrying=!!response.submissionId&&!!submissionRetryBusy?.has(response.submissionId)
            const open=()=>{if(canOpen&&!opening)void openSubmissionFeedback(response.submissionId,response.analysis_endpoint)}
            return <article aria-busy={opening||retrying} data-control="card" className={`submission-record-item${canOpen?' clickable':''}`} key={response.submissionId||task.operationId} role={canOpen?'button':undefined} tabIndex={canOpen?0:-1} onClick={open} onKeyDown={event=>{if(event.target===event.currentTarget&&canOpen&&(event.key==='Enter'||event.key===' ')){event.preventDefault();open()}}}>
              <i className={`submission-record-status-mark status-${statusClass}`} aria-hidden="true" />
              <div className="submission-record-copy"><div className="submission-record-title-row"><em className="submission-record-source">{source}</em><b title={title}>{title}</b></div><div className="submission-record-meta"><em className={`submission-record-status status-${statusClass}`}>{opening?'正在读取禅道回显':outcome}</em><small title={`${time} · ${response.submissionId}`}>{time}</small>{detail&&<span className={`submission-record-detail status-${statusClass}`} title={detail}>{detail}</span>}</div></div>
              <div className="submission-record-actions">{canRetry&&<Button variant="normal" type="button" className="submission-record-retry tool" busy={retrying} disabled={retrying} title="重新提交" aria-label="重新提交" icon={<RotateCcw size={13}/>} onClick={event=>{event.stopPropagation();void retrySubmissionTask(response.submissionId)}}>重新提交</Button>}{wait&&<SubmissionRefreshButton submissionId={response.submissionId} busy={submissionRefreshBusy.has(response.submissionId)} onRefresh={refreshSubmissionTask}/>}{bugOutcome&&<Button variant="icon" type="button" className="submission-record-link" title="打开禅道 Bug" aria-label="打开禅道 Bug" onClick={event=>{event.stopPropagation();void call('open_url',bugOutcome.bugUrl)}}><ArrowUpRight size={14}/></Button>}</div>
            </article>
          })}
        </div>
      </section>
    </div>, document.body)
}

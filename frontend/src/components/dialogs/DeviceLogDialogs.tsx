import { createPortal } from 'react-dom'
import { ArrowUpRight, Bug, Check, FileText, LoaderCircle, Sparkles, Trash2, Video, X, ChevronRight } from '../../themes/icons'
import { requiresSubmissionConfirmation, submissionStatusLabel } from '../../domain/submissions'
import { verifiedBugOutcome } from '../../domain/submissions'
import {submissionWaitView} from '../../domain/submissionWait'
import {SubmissionRefreshButton} from '../submissions/SubmissionRefreshButton'
import {RecordsWindowActions} from './RecordsWindowActions'

type DeviceLogDialogsModel = Record<string, any>

export function DeviceLogDialogs({model}:{model:DeviceLogDialogsModel}) {
  const { logRecordsDialog, activeTheme, activeThemeAccent, styleVariables, logRecordsBusy, setLogRecordsDialog, allLogRecordsSelected, selectableLogRecords, toggleAllLogRecords, selectedLogRecordIds, deleteSelectedLogRecords, selectedDevice, selectedDeviceSerial, selectedDeviceIsIos, deviceLogRecords, logRecordsLoading, androidLogApps, submissionTaskByRecordId, toggleLogRecord, noTicketDetail, setNoTicketDetail, call, analyzeDeviceLogRecord, formatElapsed, formatFileSize, openSubmissionDecision, standalone, beginDialogDrag, closeRecordsWindow, minimizeRecordsWindow } = model as any
  return <>
    {logRecordsDialog&&createPortal(<div className={`device-log-dialog-backdrop themed-dialog-root workflow-dialog-root ${standalone?'records-window-backdrop':'embedded-dialog-root'} theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(!standalone&&event.target===event.currentTarget&&!logRecordsBusy)setLogRecordsDialog(false)}}>
      <section className="device-log-record-panel device-log-record-dialog" role="dialog" aria-modal="true" aria-labelledby="device-log-dialog-title">
        <div className={`device-log-record-heading${standalone?' dialog-drag-region':''}`} onMouseDown={event=>{if(standalone&&event.button===0&&!((event.target as HTMLElement).closest('button,input,label')))beginDialogDrag()}}>
          <label className="device-log-select-all" title="选择全部可操作记录"><input type="checkbox" aria-label="选择全部日志" checked={allLogRecordsSelected} disabled={!selectableLogRecords.length||!!logRecordsBusy} onChange={event=>toggleAllLogRecords(event.target.checked)}/><span aria-hidden="true"><Check size={11}/></span></label>
          <span><FileText size={17}/><b id="device-log-dialog-title">日志记录</b><small>{selectedDevice?.model||selectedDeviceSerial} · {deviceLogRecords.length} 条</small></span>
          <button type="button" className="device-log-delete" title="删除已选择的日志" aria-label="删除已选择的日志" disabled={!selectedLogRecordIds.length||!!logRecordsBusy} onClick={()=>void deleteSelectedLogRecords()}>{logRecordsBusy==='delete'?<LoaderCircle className="spinning" size={15}/>:<Trash2 size={15}/>}</button>
          {standalone?<RecordsWindowActions close={closeRecordsWindow} minimize={minimizeRecordsWindow} disabled={!!logRecordsBusy}/>:<button type="button" className="device-log-close" title="关闭" aria-label="关闭日志记录" disabled={!!logRecordsBusy} onClick={()=>setLogRecordsDialog(false)}><X size={16}/></button>}
        </div>
        <div className="device-log-record-list">
          {logRecordsLoading?<div className="device-operation-empty"><LoaderCircle className="spinning" size={18}/>正在读取日志记录</div>:deviceLogRecords.length?deviceLogRecords.map((record:any)=>{
            const application = record.application&&record.application!=='all'
              ? androidLogApps.find((item:any)=>item.package===record.application)?.name||record.application
              : '全部日志'
            const submissionTask = submissionTaskByRecordId[record.id]
            const submission = submissionTask?.response
            const wait = submissionTask&&submissionWaitView(submissionTask)
            const waitNotice = wait&&wait.kind!=='waiting'?wait:undefined
            const bugOutcome = submission ? verifiedBugOutcome(submission) : null
            const noTicketOutcome = submission?.outcome?.action==='notify_dingtalk' ? submission.outcome : null
            const awaitingConfirmation = !!submission&&requiresSubmissionConfirmation(submission)
            const recordTitle = record.kind==='monitor'?'手机监听':application
            return <div className={`device-log-record-item${record.active?' active':''}`} key={record.id}>
              <label className="device-log-record-check" title={record.active?'当前日志不可选择':'选择日志'}><input type="checkbox" aria-label={`选择${recordTitle}`} checked={selectedLogRecordIds.includes(record.id)} disabled={record.active||!!logRecordsBusy} onChange={event=>toggleLogRecord(record.id,event.target.checked)}/><span aria-hidden="true"><Check size={11}/></span></label>
              <div className="device-log-record-copy">
                <span>{noTicketOutcome?<button type="button" className="device-log-title-button" title="查看未提单原因" onClick={()=>setNoTicketDetail({recordId:record.id,title:recordTitle,startedAt:record.started_at,response:submission})}><span>{recordTitle}</span><ChevronRight size={12}/></button>:<b>{recordTitle}</b>}{record.active&&<em>进行中</em>}{submission&&<em className={`analysis-status ${waitNotice?'warning':submission.status}`}>{wait?.label||submissionStatusLabel(submission)}</em>}{record.has_video&&<Video size={13}/>}</span>
                <small title={record.path}>{record.started_at} · {formatElapsed(record.duration_seconds)} · {formatFileSize(record.size_bytes)}</small>
                {submission&&<small className={`device-log-analysis-result ${submission.status}`}>{waitNotice?waitNotice.message:bugOutcome?<button type="button" title={bugOutcome.bugUrl} onClick={()=>void call('open_url',bugOutcome.bugUrl)}>BUG #{bugOutcome.bugId} · {bugOutcome.title}<ArrowUpRight size={11}/></button>:awaitingConfirmation?<button type="button" title="查看分析结果并确认提单" onClick={()=>openSubmissionDecision(record,submission)}>查看分析结果并确认提单<ArrowUpRight size={11}/></button>:submission.outcome?.action==='notify_dingtalk'?submission.outcome.reason:submission.status==='failed'?(submission.failure?.message||submission.error||submission.message||'分析失败'):submission.status==='expired'?'禅道分析数据已过期，请重新发起提单':submission.status==='creating_bug'?'分析完成，正在创建禅道 BUG':submission.status==='analyzing'||submission.status==='reanalyzing'?'AI 正在分析日志':'等待分析服务处理'}</small>}
              </div>
              {wait?<SubmissionRefreshButton submissionId={submission.submissionId} busy={model.submissionRefreshBusy.has(submission.submissionId)} onRefresh={model.refreshSubmissionTask}/>:<button type="button" className="device-log-analyze" disabled={record.active||!!logRecordsBusy} onClick={()=>void analyzeDeviceLogRecord(record)}>{logRecordsBusy==='prepare'?<LoaderCircle className="spinning" size={13}/>:<Sparkles size={13}/>}<span>AI 一键提单</span></button>}
            </div>
          }):<div className="device-operation-empty">当前设备还没有日志记录</div>}
        </div>
      </section>
    </div>, document.body)}
    {logRecordsDialog&&noTicketDetail&&noTicketDetail.response.outcome?.action==='notify_dingtalk'&&createPortal(<div className={`device-log-reason-backdrop themed-dialog-root workflow-dialog-root embedded-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setNoTicketDetail(null)}}>
      <section className="device-log-reason-dialog" role="dialog" aria-modal="true" aria-labelledby="device-log-reason-title">
        <header><div><span><Bug size={15}/>未自动提单</span><h2 id="device-log-reason-title">{noTicketDetail.title}</h2><small>{noTicketDetail.startedAt}</small></div><button type="button" className="device-log-close" title="关闭" aria-label="关闭未提单原因" onClick={()=>setNoTicketDetail(null)}><X size={16}/></button></header>
        <div className="device-log-reason-content"><span>接口返回原因</span><p>{noTicketDetail.response.outcome.reason||noTicketDetail.response.analysis?.routing?.reason||'接口未返回具体原因'}</p>{Array.isArray(noTicketDetail.response.outcome.steps)&&noTicketDetail.response.outcome.steps.length>0&&<div className="device-log-reason-steps"><span>识别到的操作步骤</span><ol>{noTicketDetail.response.outcome.steps.map((step:any,index:number)=><li key={`${noTicketDetail.recordId}-${index}`}>{step}</li>)}</ol></div>}</div>
        <footer><small title={noTicketDetail.response.submissionId}>{noTicketDetail.response.submissionId}</small><button type="button" className="primary" onClick={()=>setNoTicketDetail(null)}>知道了</button></footer>
      </section>
    </div>, document.body)}
  </>
}

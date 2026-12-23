/** AI 分析结果二次确认弹窗：支持移动端提单编辑与 PC 端草稿持久化、禅道用户指派及产品核对。 */
import {Button} from '../controls/Button'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, FileText, Image, Plus, RotateCcw, Sparkles, Trash2, X } from '../../themes/icons'
import {loadPcDecisionDraft, matchPcSuggestedAssignee, pcSubmissionAttachmentSummary, persistPcDecisionDraft, preparePcConfirmationReview, preselectPcAssignee, submissionConfirmationErrors, type PcDecisionDraft} from '../../domain/submissions'
import type {PcZentaoUser, SubmissionResponse} from '../../domain/types'
import {hasApiMethod, waitForApi} from '../../platform/nativeApi'
import {RecordsWindowActions} from './RecordsWindowActions'

type SubmissionDecisionDialogModel = Record<string, any>

export function SubmissionDecisionDialog({model}:{model:SubmissionDecisionDialogModel}) {
  const { submissionDecisionDialog, submissionDecisionBusy, closeSubmissionDecision, submissionDecisionSteps, setSubmissionDecisionSteps, submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult, submissionDecisionActualResult, setSubmissionDecisionActualResult, submissionDecisionPreconditionVisible, submissionDecisionTestVersion, setSubmissionDecisionTestVersion, submissionDecisionOsVersion, setSubmissionDecisionOsVersion, submissionDecisionRemark, setSubmissionDecisionRemark, requiresSubmissionConfirmation, submissionDialogBug, confirmSubmissionDecision, call, activeTheme, activeThemeAccent, styleVariables, standalone, beginDialogDrag, closeDecisionWindow, minimizeDecisionWindow } = model as any
  if (!submissionDecisionDialog) return null
  const confirmationErrors = submissionDecisionDialog.response.submissionSource !== 'pc_log' &&
    requiresSubmissionConfirmation(submissionDecisionDialog.response) && !submissionDialogBug
    ? submissionConfirmationErrors(submissionDecisionDialog.response, {
      steps:submissionDecisionSteps, expectedResult:submissionDecisionExpectedResult,
      actualResult:submissionDecisionActualResult,
      precondition:submissionDecisionPreconditionVisible
        ? {visible:true, testVersion:submissionDecisionTestVersion, osVersion:submissionDecisionOsVersion}
        : undefined,
    }) : []
  const response:SubmissionResponse = submissionDecisionDialog.response
  const isPcSubmission = response.submissionSource === 'pc_log'
  const draftRevision = `${response.submissionId}:${response.analysisRevision || 0}`
  const [pcDraft,setPcDraft] = useState<PcDecisionDraft>(()=>loadPcDecisionDraft(response))
  const [pcUsers,setPcUsers] = useState<PcZentaoUser[]>([])
  const [pcUsersError,setPcUsersError] = useState('')
  const [pcUsersLoading,setPcUsersLoading] = useState(isPcSubmission)
  const [pcDraftError,setPcDraftError] = useState('')
  // PC 端提单需要拉取禅道用户列表，并按 AI 建议自动预选指派账号。
  useEffect(()=>{setPcDraft(loadPcDecisionDraft(response));setPcDraftError('')},[draftRevision])
  // PC 端提单需要拉取禅道用户列表，并按 AI 建议自动预选指派账号。
  useEffect(()=>{
    if(!isPcSubmission) return
    let active=true
    setPcUsers([]);setPcUsersError('');setPcUsersLoading(true)
    void (async()=>{
      try{
        const native=await waitForApi(1200)
        if(!hasApiMethod(native,'get_pc_zentao_users')) throw new Error('当前版本无法读取禅道用户')
        const result=await native.get_pc_zentao_users() as {ok:boolean;users:PcZentaoUser[];message?:string}
        if(!result.ok) throw new Error(result.message||'无法读取禅道用户')
        if(!active) return
        const users=Array.isArray(result.users)?result.users:[]
        setPcUsers(users)
        const saved=loadPcDecisionDraft(response)
        const next=preselectPcAssignee(saved,response.analysis?.assignedTo,users)
        if(next!==saved){setPcDraft(next);persistPcDecisionDraft(response,next)}
      }catch(error){if(active)setPcUsersError(error instanceof Error?error.message:'无法读取禅道用户')}
      finally{if(active)setPcUsersLoading(false)}
    })()
    return()=>{active=false}
  },[isPcSubmission,draftRevision])
  const editPcDraft=(next:PcDecisionDraft)=>{
    setPcDraft(next)
    try{persistPcDecisionDraft(response,next);setPcDraftError('')}
    catch{setPcDraftError('本地草稿保存失败，关闭窗口后可能丢失修改')}
  }
  const canEdit=!submissionDecisionBusy&&requiresSubmissionConfirmation(response)
  const pcReview=isPcSubmission&&canEdit?preparePcConfirmationReview(response,pcDraft,pcUsers):null
  const pcAttachments=isPcSubmission?pcSubmissionAttachmentSummary(response.attachments):null
  const suggestedAccount=matchPcSuggestedAssignee(response.analysis?.assignedTo,pcUsers)?.account
  const pcProductMatched=!!response.product?.id&&(!response.requestedProduct?.id||response.requestedProduct.id===response.product.id)
  const validationErrors=isPcSubmission?pcReview?.ok?[]:pcReview?[pcReview.reason]:[]:confirmationErrors
  return createPortal(
<div className={`submission-decision-backdrop themed-dialog-root workflow-dialog-root ${standalone?'records-window-backdrop':'embedded-dialog-root'} theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(!standalone&&event.target===event.currentTarget&&!submissionDecisionBusy)closeSubmissionDecision()}}>
      <section className={`submission-decision-dialog${standalone?' submission-decision-window':''}`} data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="submission-decision-title">
        <header className={standalone?'dialog-drag-region':''} onMouseDown={event=>{if(standalone&&event.button===0&&!((event.target as HTMLElement).closest('button,input,label')))beginDialogDrag()}}><div><span><Sparkles size={15}/>禅道回显</span><h2 id="submission-decision-title">{submissionDecisionDialog.response.analysis?.title||'接口未返回缺陷标题'}</h2></div>{standalone?<RecordsWindowActions close={closeDecisionWindow} minimize={minimizeDecisionWindow} disabled={!!submissionDecisionBusy}/>:<Button variant="icon" type="button" className="device-log-close" title="关闭" aria-label="关闭分析结果" disabled={!!submissionDecisionBusy} onClick={closeSubmissionDecision}><X size={16}/></Button>}</header>
        <div className="submission-decision-content">
          {validationErrors.length>0&&<div id="submission-decision-validation" className="submission-decision-validation" role="alert"><p>无法确认提单：{validationErrors.join('；')}。</p><p>请补全内容，或填写补充说明后重新分析。</p></div>}
          <div className="submission-decision-facts">
            {!isPcSubmission&&submissionDecisionPreconditionVisible&&<div data-control="field" className="submission-decision-field submission-decision-precondition-field"><span>前置条件</span><div className="submission-decision-precondition-grid"><label><span>测试版本</span><input data-control="field" className="text-field" type="text" maxLength={64} disabled={!canEdit} value={submissionDecisionTestVersion} onChange={event=>setSubmissionDecisionTestVersion(event.target.value)} placeholder="测试版本"/></label><label><span>系统版本</span><input data-control="field" className="text-field" type="text" maxLength={64} disabled={!canEdit} value={submissionDecisionOsVersion} onChange={event=>setSubmissionDecisionOsVersion(event.target.value)} placeholder="系统版本"/></label></div></div>}
            <div data-control="field" className="submission-decision-field submission-decision-steps-field"><div className="submission-decision-field-title"><span>操作步骤</span><small>{isPcSubmission?'AI 建议指派给：':'指派给：'}{response.analysis?.assignedTo?.trim()||'未指派'}</small></div>{isPcSubmission?<div className="pc-decision-step-list">{pcDraft.steps.map((step,index)=><div className="pc-decision-step-row" key={index}><span>{index+1}.</span><textarea data-control="field" className="submission-decision-autosize-step" value={step} maxLength={300} rows={2} disabled={!canEdit} aria-label={`第 ${index+1} 步`} onChange={event=>editPcDraft({...pcDraft,steps:pcDraft.steps.map((item,position)=>position===index?event.target.value:item)})}/><Button iconOnly variant="delete" type="button" title={`删除第 ${index+1} 步`} disabled={!canEdit} onClick={()=>editPcDraft({...pcDraft,steps:pcDraft.steps.filter((_,position)=>position!==index)})}><Trash2 size={15}/></Button></div>)}<Button variant="normal" type="button" className="pc-decision-add-step" disabled={!canEdit||pcDraft.steps.length>=8} onClick={()=>editPcDraft({...pcDraft,steps:[...pcDraft.steps,'']})}><Plus size={15}/>添加步骤</Button></div>:<textarea data-control="field" className="submission-decision-steps-input submission-decision-autosize-steps" value={submissionDecisionSteps.join('\n')} maxLength={2470} rows={3} disabled={!canEdit} onChange={event=>setSubmissionDecisionSteps(event.target.value.replace(/\r/g,'').split('\n'))} placeholder="每行填写一项操作步骤" aria-label="操作步骤"/>}<small className="submission-decision-steps-hint">每项最多 300 个字符</small></div>
            <div data-control="field" className="submission-decision-field"><span>预期结果</span><textarea data-control="field" className="submission-decision-autosize-expected" value={isPcSubmission?pcDraft.expectedResult:submissionDecisionExpectedResult} maxLength={800} rows={2} disabled={!canEdit} onChange={event=>isPcSubmission?editPcDraft({...pcDraft,expectedResult:event.target.value}):setSubmissionDecisionExpectedResult(event.target.value)} placeholder="接口未返回预期结果" aria-label="预期结果"/></div>
            <div data-control="field" className="submission-decision-field submission-decision-edit-field"><span>实际结果</span><textarea data-control="field" className="submission-decision-autosize-actual" value={isPcSubmission?pcDraft.actualResult:submissionDecisionActualResult} maxLength={800} rows={2} disabled={!canEdit} onChange={event=>isPcSubmission?editPcDraft({...pcDraft,actualResult:event.target.value}):setSubmissionDecisionActualResult(event.target.value)} placeholder="接口未返回实际结果"/><small>{(isPcSubmission?pcDraft.actualResult:submissionDecisionActualResult).length}/800</small></div>
          </div>
          {isPcSubmission&&<><section className="pc-decision-assignee"><label htmlFor="pc-decision-assignee">指派给</label><select data-control="dropdown" id="pc-decision-assignee" value={pcUsers.some(user=>user.account===pcDraft.assigneeAccount)?pcDraft.assigneeAccount:''} disabled={!canEdit||pcUsersLoading||!!pcUsersError||!pcUsers.length} onChange={event=>editPcDraft({...pcDraft,assigneeAccount:event.target.value,assigneeReviewed:true})}><option value="">{pcUsersLoading?'正在读取禅道用户':'请选择账号'}</option>{pcUsers.map(user=><option key={user.account} value={user.account}>{user.name} ({user.account})</option>)}</select><small>{pcUsersError||(!pcUsersLoading&&suggestedAccount===pcDraft.assigneeAccount&&!pcDraft.assigneeReviewed?'已按 AI 建议匹配账号；请核对产品归属，可改选':'请核对指派账号及产品归属')}</small></section><section className="pc-decision-target"><div><strong>禅道产品核对</strong><span className={!pcProductMatched?'mismatch':''}>{pcProductMatched?'一致':'待核对'}</span></div><dl><div><dt>选定项目</dt><dd>{response.requestedProduct?.name||'未记录'}</dd></div><div><dt>服务端识别</dt><dd>{response.product?.name||'未返回'}</dd></div></dl></section><section className="pc-decision-attachments"><div className="pc-decision-attachments-heading"><strong>服务端附件</strong><span>{pcAttachments?`共 ${pcAttachments.total} 个`:'未返回清单'}</span></div>{pcAttachments?<ul><li><FileText size={15}/><span>日志</span><span>{pcAttachments.logs} 个</span></li><li><Image size={15}/><span>预期截图</span><span>{pcAttachments.expected} 张</span></li><li><Image size={15}/><span>实际截图</span><span>{pcAttachments.actual} 张</span></li></ul>:<p>服务端未返回附件清单。</p>}</section>{pcDraftError&&<p className="pc-decision-save-error" role="alert">{pcDraftError}</p>}</>}
          <div data-control="field" className="submission-decision-field submission-decision-remark"><span>补充说明（重新分析时必填）</span><textarea data-control="field" className="submission-decision-autosize-remark" value={submissionDecisionRemark} maxLength={4000} rows={2} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionRemark(event.target.value)} placeholder="补充复现条件、实际表现或优先级"/></div>
        </div>
        <footer><div>{requiresSubmissionConfirmation(response)&&<Button busy={submissionDecisionBusy==='reanalyze'} variant="normal" type="button" className="tool" disabled={!!submissionDecisionBusy} onClick={()=>void confirmSubmissionDecision('reanalyze')} icon={<RotateCcw size={14}/>}>重新分析</Button>}{submissionDialogBug?<Button variant="confirm" type="button" className="primary" disabled={!!submissionDecisionBusy||!submissionDialogBug.bugUrl} title="打开禅道对应的缺陷单" onClick={()=>void call('open_url',submissionDialogBug.bugUrl)}><ArrowUpRight size={14}/>缺陷详情</Button>:<Button busy={submissionDecisionBusy==='create_bug'} variant="confirm" type="button" className="primary" disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(response)||validationErrors.length>0||isPcSubmission&&!pcReview?.ok} aria-describedby={validationErrors.length?'submission-decision-validation':undefined} onClick={()=>void confirmSubmissionDecision('create_bug',pcReview)} icon={<Check size={14}/>}>确认提单</Button>}</div></footer>
      </section>
    </div>, document.body)
}

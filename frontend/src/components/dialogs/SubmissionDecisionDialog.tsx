import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, LoaderCircle, RotateCcw, Sparkles, X } from 'lucide-react'
import {submissionConfirmationErrors} from '../../domain/submissions'

type SubmissionDecisionDialogModel = Record<string, any>

export function SubmissionDecisionDialog({model}:{model:SubmissionDecisionDialogModel}) {
  const { submissionDecisionDialog, submissionDecisionBusy, closeSubmissionDecision, submissionDecisionSteps, setSubmissionDecisionSteps, submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult, submissionDecisionActualResult, setSubmissionDecisionActualResult, submissionDecisionRemark, setSubmissionDecisionRemark, requiresSubmissionConfirmation, submissionDialogBug, confirmSubmissionDecision, call, activeTheme, activeThemeAccent, styleVariables } = model as any
  const confirmationErrors = requiresSubmissionConfirmation(submissionDecisionDialog.response) && !submissionDialogBug
    ? submissionConfirmationErrors(submissionDecisionDialog.response, {
      steps:submissionDecisionSteps, expectedResult:submissionDecisionExpectedResult,
      actualResult:submissionDecisionActualResult,
    }) : []
  return createPortal(
<div className={`submission-decision-backdrop themed-dialog-root workflow-dialog-root embedded-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!submissionDecisionBusy)closeSubmissionDecision()}}>
      <section className="submission-decision-dialog" role="dialog" aria-modal="true" aria-labelledby="submission-decision-title">
        <header><div><span><Sparkles size={15}/>缺陷标题</span><h2 id="submission-decision-title">{submissionDecisionDialog.response.analysis?.title||'接口未返回缺陷标题'}</h2></div><button type="button" className="device-log-close" title="关闭" aria-label="关闭分析结果" disabled={!!submissionDecisionBusy} onClick={closeSubmissionDecision}><X size={16}/></button></header>
        <div className="submission-decision-content">
          {confirmationErrors.length>0&&<div id="submission-decision-validation" className="submission-decision-validation" role="alert"><p>无法确认提单：{confirmationErrors.join('；')}。</p><p>请补全内容，或填写补充说明后重新分析。</p></div>}
          <div className="submission-decision-facts">
            <div className="submission-decision-field submission-decision-steps-field"><div className="submission-decision-field-title"><span>操作步骤</span><small>指派给：{submissionDecisionDialog.response.analysis?.assignedTo?.trim()||'未指派'}</small></div><textarea className="submission-decision-steps-input" value={submissionDecisionSteps.join('\n')} maxLength={2470} rows={7} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionSteps(event.target.value.replace(/\r/g,'').split('\n'))} placeholder="每行填写一项操作步骤" aria-label="操作步骤"/><small className="submission-decision-steps-hint">每项最多 300 个字符</small></div>
            <div className="submission-decision-field"><span>预期结果</span><textarea value={submissionDecisionExpectedResult} maxLength={800} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionExpectedResult(event.target.value)} placeholder="接口未返回预期结果" aria-label="预期结果"/></div>
            <div className="submission-decision-field submission-decision-edit-field"><span>实际结果</span><textarea value={submissionDecisionActualResult} maxLength={800} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionActualResult(event.target.value)} placeholder="接口未返回实际结果"/><small>{submissionDecisionActualResult.length}/800</small></div>
          </div>
          <div className="submission-decision-field submission-decision-remark"><span>补充说明（重新分析时必填）</span><textarea value={submissionDecisionRemark} maxLength={4000} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionRemark(event.target.value)} placeholder="补充复现条件、实际表现或优先级"/></div>
        </div>
        <footer><div>{requiresSubmissionConfirmation(submissionDecisionDialog.response)&&<button type="button" className="tool" disabled={!!submissionDecisionBusy} onClick={()=>void confirmSubmissionDecision('reanalyze')}>{submissionDecisionBusy==='reanalyze'?<LoaderCircle className="spinning" size={14}/>:<RotateCcw size={14}/>}重新分析</button>}{submissionDialogBug?<button type="button" className="primary" disabled={!!submissionDecisionBusy||!submissionDialogBug.bugUrl} title="打开禅道对应的缺陷单" onClick={()=>void call('open_url',submissionDialogBug.bugUrl)}><ArrowUpRight size={14}/>缺陷详情</button>:<button type="button" className="primary" disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)||confirmationErrors.length>0} aria-describedby={confirmationErrors.length?'submission-decision-validation':undefined} onClick={()=>void confirmSubmissionDecision('create_bug')}>{submissionDecisionBusy==='create_bug'?<LoaderCircle className="spinning" size={14}/>:<Check size={14}/>}确认提单</button>}</div></footer>
      </section>
    </div>, document.body)
}

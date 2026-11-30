import {Button} from '../controls/Button'
import {LoaderCircle,RefreshCw} from '../../themes/icons'
import './submissionWait.css'

export function SubmissionRefreshButton({submissionId,busy,onRefresh,compact=false}:{
  submissionId:string;busy:boolean;onRefresh:(id:string)=>void;compact?:boolean
}) {
  return <Button busy={!!(busy)} variant="normal" type="button" className={`tool submission-refresh-button${compact?' compact':''}`}
    data-submission-id={submissionId} title="刷新任务状态" aria-label="刷新任务状态" aria-busy={busy}
    disabled={busy} onClick={event=>{event.stopPropagation();onRefresh(submissionId)}}>
    {busy?<LoaderCircle size={14} className="spinning"/>:<RefreshCw size={14}/>}{!compact&&<span>刷新状态</span>}
  </Button>
}

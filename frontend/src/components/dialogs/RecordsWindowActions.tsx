/** 独立宿主页弹窗（记录/审核窗口）右上角的最小化与关闭按钮组。 */
import {Button} from '../controls/Button'
import {Minus,X} from '../../themes/icons'

export function RecordsWindowActions({close,minimize,disabled=false}:{
  close:()=>void;minimize:()=>void;disabled?:boolean
}) {
  return <div className="records-window-actions" onMouseDown={event=>event.stopPropagation()}>
    <Button variant="icon" className="device-log-close" type="button" title="最小化窗口" aria-label="最小化窗口" onClick={minimize}><Minus size={16}/></Button>
    <Button variant="icon" className="device-log-close" type="button" title="关闭窗口" aria-label="关闭窗口" disabled={disabled} onClick={close}><X size={16}/></Button>
  </div>
}

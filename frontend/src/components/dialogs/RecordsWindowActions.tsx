import {Minus,X} from '../../themes/icons'

export function RecordsWindowActions({close,minimize,disabled=false}:{
  close:()=>void;minimize:()=>void;disabled?:boolean
}) {
  return <div className="records-window-actions" onMouseDown={event=>event.stopPropagation()}>
    <button className="device-log-close" type="button" title="最小化窗口" aria-label="最小化窗口" onClick={minimize}><Minus size={16}/></button>
    <button className="device-log-close" type="button" title="关闭窗口" aria-label="关闭窗口" disabled={disabled} onClick={close}><X size={16}/></button>
  </div>
}

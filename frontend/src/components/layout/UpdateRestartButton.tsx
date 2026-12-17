import {useId, useState} from 'react'
import {ArrowUpRight, LoaderCircle} from '../../themes/icons'
import {Button} from '../controls/Button'
import './updateRestartButton.css'

type UpdateRestartButtonProps = {
  version: string
  simulated: boolean
  restarting: boolean
  onRestart: () => void
}

export function UpdateRestartButton({version, simulated, restarting, onRestart}:UpdateRestartButtonProps) {
  const [hovered, setHovered] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const actionId = useId()
  const showAction = hovered || expanded || restarting
  const readyText = simulated ? `模拟更新 ${version} 已就绪` : `Iris ${version} 已就绪`
  const actionText = restarting ? '正在重启…' : '立即重启'

  return <div
    className="footer-update"
    data-update-expanded={showAction}
    onPointerEnter={event=>{if(event.pointerType!=='touch') setHovered(true)}}
    onPointerLeave={()=>setHovered(false)}
    onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)}}
    onKeyDown={event=>{
      if(event.key!=='Escape' || restarting) return
      event.currentTarget.querySelector('button')?.focus()
      setHovered(false)
      setExpanded(false)
      event.stopPropagation()
    }}
  >
    <Button
      className="footer-update-arrow-button"
      variant="iconQuiet"
      aria-label={`升级详情，${readyText}`}
      aria-expanded={showAction}
      aria-controls={actionId}
      onFocus={event=>{if(event.currentTarget.matches(':focus-visible')) setExpanded(true)}}
      onClick={()=>setExpanded(true)}
    >
      <ArrowUpRight className="footer-update-arrow" size={16} aria-hidden="true"/>
    </Button>
    <div className="footer-update-copy" id={actionId} inert={!showAction}>
      <span className="df-description-text">{readyText}</span>
      <Button className="footer-update-restart df-feature-body-text" variant="iconQuiet" iconOnly={false}
        busy={restarting} onClick={onRestart}>
        {restarting&&<LoaderCircle className="spinning" size={14} aria-hidden="true"/>}
        {actionText}
      </Button>
    </div>
  </div>
}

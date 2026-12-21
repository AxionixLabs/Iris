import {useEffect,useRef,useState,type ReactNode} from 'react'
import {LoaderCircle} from '../../themes/icons'

// 操作立即锁定，较慢的请求才展示动画。由挂载周期管理计时，结束时直接卸载。
export function useLoadingVisible() {
  const [visible,setVisible] = useState(false)
  useEffect(()=>{
    const timer=window.setTimeout(()=>setVisible(true),200)
    return ()=>window.clearTimeout(timer)
  },[])
  return visible
}

// 无独立业务状态的窗口入口只在 RPC 返回前锁定，包含快捷键连续触发的情况。
export function usePendingAction(action:()=>Promise<void>) {
  const running=useRef(false)
  const [busy,setBusy]=useState(false)
  const run=async()=>{
    if (running.current) return
    running.current=true
    setBusy(true)
    try { await action() }
    finally {
      running.current=false
      setBusy(false)
    }
  }
  return [busy,run] as const
}

const sizes = {compact:14,inline:16,panel:22} as const
type LoadingProps = {
  size?:keyof typeof sizes
  className?:string
  fallback?:ReactNode
  label?:string
}

export function LoadingIcon({size='inline',className=''}:Pick<LoadingProps,'size'|'className'>) {
  return <LoaderCircle className={`spinning ${className}`.trim()} size={sizes[size]} aria-hidden="true"/>
}

export function Loading({size,className,fallback=null,label}:LoadingProps) {
  const visible=useLoadingVisible()
  const icon=visible?<LoadingIcon size={size} className={className}/>:fallback
  return label?<span className="df-loading df-description-text" role="status">{icon}{label}</span>:icon
}

export function Skeleton({label}:{label:string}) {
  const visible=useLoadingVisible()
  return <span className="df-skeleton df-description-text" role="status">
    {visible&&<span className="df-skeleton-lines" aria-hidden="true"><i/><i/><i/></span>}
    {label}
  </span>
}

export function Progress({label,value}:{label:string;value?:number}) {
  const percent=value!==undefined&&Number.isFinite(value)?Math.min(100,Math.max(0,value)):undefined
  return <progress className="df-progress" aria-label={label} max={100} value={percent}/>
}

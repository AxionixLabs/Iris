/**
 * 订阅原生宿主推送的设备任务状态与窗口可见性变化，仅在页面可见且启用时保持状态同步。
 */
import {useCallback,useEffect,useRef,useState} from 'react'
import type {DeviceToolState} from '../../domain/types'
import {hasApiMethod,waitForApi,type DeviceTasksChangedMessage,type HostVisibilityState} from '../../platform/nativeApi'
import {DeviceToolStateSync} from './deviceToolStateSync'

export function useDeviceToolStateSync(options:{enabled:boolean;read:()=>Promise<DeviceToolState|null|undefined>;apply:(state:DeviceToolState)=>void}){
  const latest=useRef(options)
  latest.current=options
  const syncRef=useRef<DeviceToolStateSync|null>(null)
  const visibleRef=useRef(false)
  const [visible,setVisible]=useState(false)
  const [appFocused,setAppFocused]=useState<boolean|undefined>(undefined)
  const [resizing,setResizing]=useState(false)
  useEffect(()=>{
    let disposed=false
    let hostVisible=!window.chrome?.webview
    let visibilityRevision=-1
    const sync=new DeviceToolStateSync({read:()=>latest.current.read(),apply:state=>latest.current.apply(state)})
    syncRef.current=sync
    const updateVisibility=()=>{
      visibleRef.current=hostVisible&&document.visibilityState!=='hidden'
      setVisible(visibleRef.current)
      sync.setActive(latest.current.enabled&&visibleRef.current)
    }
    const applyVisibility=(state:HostVisibilityState)=>{
      const revision=Number(state.revision)
      // 仅接收不回退的可见性版本号，避免异步初始化响应覆盖最新状态。
      if(Number.isFinite(revision)){
        if(revision<visibilityRevision)return
        visibilityRevision=revision
      }else if(visibilityRevision>=0)return
      hostVisible=state.visible
      if(typeof state.app_focused==='boolean')setAppFocused(state.app_focused)
      if(typeof state.resizing==='boolean')setResizing(state.resizing)
      updateVisibility()
    }
    const onMessage=(event:MessageEvent)=>{
      const message=event.data
      if(message?.kind==='host-visibility-changed')applyVisibility(message)
      if(message?.kind==='device-tools-changed')sync.accept((message as DeviceTasksChangedMessage).state)
    }
    const onFocus=()=>{if(latest.current.enabled&&visibleRef.current)void sync.refresh()}
    const webview=window.chrome?.webview
    webview?.addEventListener('message',onMessage)
    document.addEventListener('visibilitychange',updateVisibility)
    window.addEventListener('focus',onFocus)
    updateVisibility()
    void waitForApi().then(async api=>hasApiMethod(api,'get_window_visibility')?await api.get_window_visibility():null)
      .then(state=>{
        if(disposed)return
        if(typeof state?.visible==='boolean')applyVisibility(state)
        else if(visibilityRevision<0){hostVisible=true;updateVisibility()}
      }).catch(()=>{if(!disposed&&visibilityRevision<0){hostVisible=true;updateVisibility()}})
    return()=>{
      disposed=true
      sync.dispose()
      if(syncRef.current===sync)syncRef.current=null
      webview?.removeEventListener('message',onMessage)
      document.removeEventListener('visibilitychange',updateVisibility)
      window.removeEventListener('focus',onFocus)
    }
  },[])
  useEffect(()=>{syncRef.current?.setActive(options.enabled&&visibleRef.current)},[options.enabled])
  const refresh=useCallback(()=>syncRef.current?.refresh()||Promise.resolve(),[])
  return {refresh,visible,appFocused,resizing}
}

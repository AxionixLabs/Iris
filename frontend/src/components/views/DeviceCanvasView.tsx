import {Fragment,useCallback,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import {ArrowUpRight, ChevronDown, Maximize2, Minimize2, MoreHorizontal, Pause, Play, Sparkles, X} from '../../themes/icons'
import {api} from '../../platform/nativeApi'
import type {AndroidDevice} from '../../domain/types'
import {canvasDeviceKey,canvasDeviceName,DeviceCanvasStream} from '../../features/deviceCanvas/DeviceCanvasStream'
import type {CanvasCapture} from '../../features/deviceCanvas/evidence'
import './deviceCanvas.css'

const storageKey='deskflow.device-canvas.v1'
const defaultAspectRatio=9/19.5
type Preferences={order:string[];paused:string[];closed:string[]}
const readPreferences=():Preferences=>{
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey)||'{}')
    return Object.fromEntries(['order','paused','closed'].map(key=>[key,Array.isArray(stored[key])?stored[key].filter((value:unknown)=>typeof value==='string'):[]])) as Preferences
  } catch {return {order:[],paused:[],closed:[]}}
}

type Props={standalone?:boolean;onOpenWindow:()=>void;onFullscreen:()=>void;onSubmit:(frames:CanvasCapture[],includeOriginals:boolean)=>Promise<void>;onError:(error:string)=>void}

export function DeviceCanvasView({standalone=false,onOpenWindow,onFullscreen,onSubmit,onError}:Props) {
  const [devices,setDevices]=useState<AndroidDevice[]>([])
  const [preferences,setPreferences]=useState(readPreferences)
  const [selected,setSelected]=useState('')
  const [maximized,setMaximized]=useState('')
  const [includeOriginals,setIncludeOriginals]=useState(false)
  const [busy,setBusy]=useState(false)
  const [dragged,setDragged]=useState('')
  const [availability,setAvailability]=useState('')
  const [aspectRatios,setAspectRatios]=useState<Record<string,number>>({})
  const captures=useRef(new Map<string,()=>CanvasCapture|Promise<CanvasCapture>>())
  const tiles=useRef(new Map<string,HTMLElement>())
  const positions=useRef(new Map<string,DOMRect>())
  const scroll=useRef<HTMLDivElement>(null)
  const drag=useRef<{key:string;pointer:number;y:number;x:number;active:boolean}|null>(null)
  const register=useCallback((key:string,capture?:()=>CanvasCapture|Promise<CanvasCapture>)=>{
    if (capture) captures.current.set(key,capture)
    else captures.current.delete(key)
  },[])
  const updateAspectRatio=useCallback((key:string,ratio:number)=>{
    setAspectRatios(previous=>previous[key]===ratio?previous:{...previous,[key]:ratio})
  },[])

  useEffect(()=>{
    const sync=(event:StorageEvent)=>{if(event.key===storageKey)setPreferences(readPreferences())}
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  const update=(change:(previous:Preferences)=>Preferences)=>{
    setPreferences(previous=>{
      const next=change(previous)
      try {localStorage.setItem(storageKey,JSON.stringify(next))} catch { /* preferences remain in memory */ }
      return next
    })
  }
  useEffect(()=>{
    const native=api()
    if (!native?.subscribe_canvas_device) {setAvailability('当前宿主不支持多设备投屏');return}
    let cancelled=false, pending=false
    const refresh=async()=>{
      if (pending) return
      pending=true
      try {
        const result=await native.get_connected_devices()
        if (cancelled||!Array.isArray(result?.devices)) return
        const next=result.devices as AndroidDevice[]
        setDevices(previous=>[...next,...previous.filter(device=>!next.some(other=>canvasDeviceKey(other)===canvasDeviceKey(device))).map(device=>({...device,state:'offline' as const}))])
        const keys=next.map(canvasDeviceKey)
        update(previous=>keys.every(key=>previous.order.includes(key))?previous:{...previous,order:[...previous.order,...keys.filter(key=>!previous.order.includes(key))]})
        setAvailability('')
      } catch (error) {if(!cancelled)setAvailability(String(error))}
      finally {pending=false}
    }
    void refresh()
    const timer=window.setInterval(()=>void refresh(),5000)
    return ()=>{cancelled=true;window.clearInterval(timer)}
  },[])
  useEffect(()=>{
    if (!dragged) return
    let animation=0
    const move=()=>{
      const active=drag.current, region=scroll.current
      if (active&&region) {
        const bounds=region.getBoundingClientRect()
        if (active.y<bounds.top+60) region.scrollTop-=14
        if (active.y>bounds.bottom-60) region.scrollTop+=14
      }
      animation=requestAnimationFrame(move)
    }
    animation=requestAnimationFrame(move)
    return ()=>cancelAnimationFrame(animation)
  },[dragged])
  useLayoutEffect(()=>{
    for (const [key,previous] of positions.current) {
      const tile=tiles.current.get(key)
      if (!tile) continue
      const next=tile.getBoundingClientRect()
      if (previous.x!==next.x||previous.y!==next.y)
        tile.animate([{transform:`translate(${previous.x-next.x}px, ${previous.y-next.y}px)`},{transform:'none'}],{duration:160,easing:'ease-out'})
    }
    positions.current.clear()
  },[preferences.order])

  const ordered=preferences.order.flatMap(key=>devices.filter(device=>canvasDeviceKey(device)===key))
  const displayed=ordered.filter(device=>!preferences.closed.includes(canvasDeviceKey(device)))
  const selectedIndex=Math.max(0,displayed.findIndex(device=>canvasDeviceKey(device)===selected))
  const rowStart=Math.floor(selectedIndex/2)*2
  const move=(key:string,target:string)=>{
    if (!target||key===target) return
    positions.current=new Map([...tiles.current].map(([id,tile])=>[id,tile.getBoundingClientRect()]))
    update(current=>{
      const to=current.order.indexOf(target)
      if (to<0) return current
      const order=current.order.filter(item=>item!==key)
      order.splice(to,0,key)
      return {...current,order}
    })
  }
  const dragMove=(event:PointerEvent<HTMLElement>)=>{
    const active=drag.current
    if (!active||active.pointer!==event.pointerId) return
    if (!active.active&&Math.hypot(event.clientX-active.x,event.clientY-active.y)<6) return
    active.active=true;active.y=event.clientY
    setDragged(active.key)
    const target=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-canvas-device]')?.dataset.canvasDevice
    if (target) move(active.key,target)
  }
  const finishDrag=()=>{drag.current=null;setDragged('')}
  const submit=async()=>{
    if (busy) return
    const group=displayed.slice(rowStart,rowStart+2)
    if (!group.length) return
    setBusy(true)
    try {
      const frames=await Promise.all(group.map(async device=>{
        const capture=captures.current.get(canvasDeviceKey(device))
        if (!capture) throw new Error(`${canvasDeviceName(device)} 没有可用的实时截图`)
        return capture()
      }))
      await onSubmit(frames,includeOriginals)
    } catch (error) {onError(error instanceof Error?error.message:String(error))}
    finally {setBusy(false)}
  }
  const visibleMaximized=displayed.some(device=>canvasDeviceKey(device)===maximized)?maximized:''
  const ratios=displayed.map(device=>aspectRatios[canvasDeviceKey(device)]??defaultAspectRatio)
  const toggle=(field:'paused'|'closed',key:string)=>update(current=>({...current,[field]:current[field].includes(key)?current[field].filter(value=>value!==key):[...current[field],key]}))
  return <section className="device-canvas-view" aria-label="DeskFlow Canvas">
    <header className="canvas-toolbar">
      <h1>DeskFlow Canvas</h1>
      <div className="canvas-toolbar-actions">
        <details className="canvas-menu"><summary>{devices.filter(device=>device.state==='device').length} 台在线 <ChevronDown size={15}/></summary>
          <div className="canvas-menu-content">
            {ordered.map(device=>{
              const key=canvasDeviceKey(device)
              return <button key={key} type="button" aria-pressed={!preferences.closed.includes(key)} onClick={()=>toggle('closed',key)}>
                {canvasDeviceName(device)} · {preferences.closed.includes(key)?'开启投屏':'关闭投屏'}</button>
            })}
            {!ordered.length&&<span>暂无设备</span>}
          </div>
        </details>
        <button type="button" className="primary" disabled={!displayed.length||busy} onClick={()=>void submit()}><Sparkles size={16}/>{busy?'正在准备附件…':'AI 一键提单'}</button>
        <button type="button" aria-label="全屏" title="全屏" onClick={onFullscreen}><Maximize2 size={16}/></button>
        <details className="canvas-menu"><summary aria-label="更多操作" title="更多操作"><MoreHorizontal size={16}/></summary>
          <div className="canvas-menu-content">
            {!standalone&&<button type="button" onClick={onOpenWindow}><ArrowUpRight size={15}/>在独立窗口打开</button>}
            <button type="button" aria-pressed={includeOriginals} onClick={()=>setIncludeOriginals(value=>!value)}>{includeOriginals?'已附带原始截图':'附带原始截图'}</button>
          </div>
        </details>
      </div>
    </header>
    <div ref={scroll} className="canvas-viewport">
      {availability&&<p className="canvas-empty" role="status">{availability}</p>}
      {!availability&&!displayed.length&&<p className="canvas-empty" role="status">暂无投屏设备</p>}
      <div className="canvas-grid">
        {displayed.map((device,index)=>{
          const key=canvasDeviceKey(device), paused=preferences.paused.includes(key)
          const selectedRow=index>=rowStart&&index<rowStart+2
          const aspect=ratios[index]
          const first=index-index%2
          const peer=visibleMaximized?0:ratios[index===first?first+1:first]??0
          const status=device.state==='device'?(paused?'已暂停':'在线'):'离线'
          return <Fragment key={key}>
            {!visibleMaximized&&index>0&&index===first&&<div className="canvas-row-break" aria-hidden="true"/>}
            <article data-canvas-device={key} ref={node=>{if(node)tiles.current.set(key,node);else tiles.current.delete(key)}}
            className={`canvas-device${peer?' paired':''}${selectedRow?' selected':''}${dragged===key?' dragging':''}`} hidden={!!visibleMaximized&&visibleMaximized!==key}
            style={{'--canvas-aspect':aspect,'--canvas-row-aspect':aspect+peer} as CSSProperties}
            onClick={event=>{if(event.target===event.currentTarget)setSelected(key)}}>
            <header className="canvas-device-title" onClick={()=>setSelected(key)}
              onPointerDown={event=>{
                if (event.button!==0||(event.target as HTMLElement).closest('.canvas-tile-actions')) return
                drag.current={key,pointer:event.pointerId,x:event.clientX,y:event.clientY,active:false}
                event.currentTarget.setPointerCapture(event.pointerId)
              }} onPointerMove={dragMove} onPointerUp={finishDrag} onPointerCancel={finishDrag}>
              <span className={`canvas-device-status ${device.state==='device'?(paused?'paused':'online'):'offline'}`}
                role="img" aria-label={status} title={status}/>
              <button type="button" className="canvas-device-label" onClick={()=>setSelected(key)}
                aria-pressed={selectedRow} title={canvasDeviceName(device)}
                onKeyDown={event=>{
                  if (!event.altKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(event.key)) return
                  event.preventDefault()
                  const offset:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2,Home:-index}
                  const target=displayed[index+offset[event.key]]
                  if (target) move(key,canvasDeviceKey(target))
                }}>{canvasDeviceName(device)}</button>
              <div className="canvas-tile-actions">
                <button type="button" aria-label={paused?'恢复投屏':'暂停投屏'} title={paused?'恢复投屏':'暂停投屏'} onClick={event=>{event.stopPropagation();toggle('paused',key)}}>{paused?<Play size={15}/>:<Pause size={15}/>}</button>
                <button type="button" aria-label={visibleMaximized===key?'恢复大小':'最大化画布'} title="调整画布大小" onClick={event=>{event.stopPropagation();setMaximized(current=>current===key?'':key)}}>{visibleMaximized===key?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button>
                <button type="button" aria-label="关闭投屏" title="关闭投屏" onClick={event=>{event.stopPropagation();toggle('closed',key)}}><X size={15}/></button>
              </div>
            </header>
            <DeviceCanvasStream device={device} paused={paused} register={register} onError={onError} onAspectRatio={updateAspectRatio}/>
            </article>
          </Fragment>
        })}
      </div>
    </div>
  </section>
}

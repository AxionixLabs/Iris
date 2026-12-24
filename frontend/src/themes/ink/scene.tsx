import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {ThemeEntranceProps,ThemeSceneProps} from '../types'
import {inkPalettes} from './palette'
import {createInkEntryRenderer,createInkMistRenderer,createInkPointerRenderer,createInkRenderer,inkEntryTiming,type InkRect} from './renderer'
import {loadInkBrushes} from './decoration-atlas'
import {inkGeometryKey} from './decorations'

// Prelude geometry must exist before the destination package activates CSS.
// React removes these scoped styles together with the owning scene.
const sceneStyles=`
.app-shell>.ink-scene-host {
  position:absolute;
  inset:0;
  z-index:0;
  pointer-events:none;
}
.app-shell:not(.dialog-shell):has(>.ink-scene-host .ink-entry-canvas) {position:relative;isolation:isolate}
.app-shell:not(.dialog-shell):has(>.ink-scene-host .ink-entry-canvas)>:is(.topbar,.body,.app-footer) {position:relative;z-index:1}
/* Incoming ink must sit above the outgoing background's native tints. The
   scope lasts only for this package's entry; control materials stay intact. */
html.native-host .app-shell:not(.dialog-shell):not(.clipboard-popup):has(>.ink-scene-host .ink-entry-canvas) :is(.topbar,.body,.sidebar,.main,.app-footer) {background:transparent !important}
.ink-scene-host>.ink-entry-canvas {
  position:absolute;
  inset:0;
  z-index:1;
  width:100%;
  height:100%;
  pointer-events:none;
  opacity:1;
}
.ink-scene-host>.ink-pointer-canvas {position:absolute;inset:0;z-index:0;width:100%;height:100%;pointer-events:none;mix-blend-mode:normal}
@media (prefers-reduced-motion:reduce),(prefers-contrast:more),(forced-colors:active) {.ink-entry-canvas {display:none}}
`

const panels='[data-scene-region="panel"]'
const protectedRegions='[data-scene-region="media"],[data-scene-region="overlay"]'
const geometry='[data-scene-region],[data-control]'
function InkScene({tone,visible,videoActive,layoutKey,resizing=false,onReady}:ThemeSceneProps&{onReady:()=>void}){
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const pointerCanvasRef=useRef<HTMLCanvasElement>(null)
  const refreshRef=useRef<()=>void>(()=>{})
  const measureNowRef=useRef<()=>void>(()=>{})
  const motionNowRef=useRef<()=>void>(()=>{})
  const prevResizingRef=useRef(resizing)
  const seedRef=useRef<number|null>(null)
  const rendererRef=useRef<ReturnType<typeof createInkRenderer>|null>(null)
  const pointerRendererRef=useRef<ReturnType<typeof createInkPointerRenderer>|null>(null)
  const latest=useRef({visible,resizing,videoActive,layoutKey,tone,onReady})
  const [generation,setGeneration]=useState(0)
  latest.current={visible,resizing,videoActive,layoutKey,tone,onReady}
  useEffect(()=>{
    const canvas=canvasRef.current,root=canvas?.closest<HTMLElement>('.app-shell')
    if(!canvas||!root)return
    let renderer:ReturnType<typeof createInkRenderer>,pointerRenderer:ReturnType<typeof createInkPointerRenderer>
    try{
      renderer=createInkRenderer(canvas,inkPalettes[latest.current.tone]);rendererRef.current=renderer
      const pointerCanvas=pointerCanvasRef.current
      if(!pointerCanvas)throw Error('Ink pointer canvas unavailable')
      pointerRenderer=createInkPointerRenderer(pointerCanvas,inkPalettes[latest.current.tone]);pointerRendererRef.current=pointerRenderer
    }
    catch(error){canvas.dataset.sceneError=String(error);canvas.dataset.sceneMotion='fallback';latest.current.onReady();return}
    delete canvas.dataset.sceneError
    let pending=0,settlePending=0,revealPending=0,available=false,alive=true,interactionUntil=0,stableGeometry=''
    const measure=()=>{
      if(!available||!latest.current.visible||latest.current.resizing||!canvas.isConnected)return
      const bounds=canvas.getBoundingClientRect(),viewport=root.querySelector('main')?.getBoundingClientRect()
      if(!bounds.width||!bounds.height||!viewport)return
      if(seedRef.current===null)seedRef.current=Math.random()
      const sx=canvas.clientWidth/bounds.width,sy=canvas.clientHeight/bounds.height
      const toRect=(element:HTMLElement,b:DOMRect):InkRect=>({x:(b.left-bounds.left)*sx,y:(b.top-bounds.top)*sy,width:b.width*sx,height:b.height*sy,key:element.dataset.sceneKey,protection:element.closest(protectedRegions)?'media':undefined})
      const visible=(element:HTMLElement,b:DOMRect)=>b.width>0&&b.height>0&&b.right>bounds.left&&b.left<bounds.right&&b.bottom>bounds.top&&b.top<bounds.bottom&&
        getComputedStyle(element).visibility!=='hidden'&&(!element.closest('main')||b.bottom>viewport.top&&b.top<viewport.bottom)
      const clouds=Array.from(root.querySelectorAll<HTMLElement>(panels)).flatMap(element=>{
        const b=element.getBoundingClientRect()
        if(!element.closest('main')||element.closest('[data-scene-region="overlay"]')||element.parentElement?.closest(panels)||!visible(element,b))return []
        return [toRect(element,b)]
      })
      // Geometry only: no device state, text, business class or page whitelist.
      const guards=Array.from(document.querySelectorAll<HTMLElement>(`${protectedRegions},[data-control],[data-scene-region="chrome"] :is(svg,img)`)).flatMap(element=>{
        if(!root.contains(element)&&!element.closest('[data-scene-region="overlay"]'))return []
        if(element.dataset.control==='card')return []
        const b=element.getBoundingClientRect();return visible(element,b)?[toRect(element,b)]:[]
      })
      // Controls receive a transparent wash; individual labels and media keep
      // their clear paper. Do not turn the full input hit area into a white tile.
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange()
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        const element=node.parentElement
        if(!element||element.closest(`svg,script,style,textarea,select,${protectedRegions}`))continue
        range.selectNodeContents(node)
        for(const b of range.getClientRects())if(visible(element,b))guards.push({...toRect(element,b),protection:'text'})
      }
      const width=canvas.clientWidth,height=canvas.clientHeight,seed=seedRef.current,layout=latest.current.layoutKey
      pointerRenderer.resize(width,height)
      const key=inkGeometryKey(width,height,clouds,guards,seed)+layout
      if(key===stableGeometry)return
      stableGeometry=key;clearTimeout(settlePending);clearTimeout(revealPending)
      const interacted=performance.now()<interactionUntil
      const apply=(phase:'moving'|'settled'|'clear')=>{
        if(stableGeometry!==key||!alive)return
        if(!available||!latest.current.visible){stableGeometry='';return}
        renderer.resize(width,height,clouds,guards,seed,layout,phase,interacted)
      }
      apply('moving')
      settlePending=window.setTimeout(()=>apply('settled'),300)
      revealPending=window.setTimeout(()=>apply('clear'),650)
      root.dataset.inkSceneReady='true';canvas.dataset.cloudCount=String(clouds.length)
    }
    const schedule=()=>{clearTimeout(pending);if(latest.current.resizing)return;pending=window.setTimeout(measure,65)}
    const resize=new ResizeObserver(schedule)
    const observe=()=>{resize.disconnect();resize.observe(root);root.querySelectorAll(geometry).forEach(e=>resize.observe(e));schedule()}
    const mutations=new MutationObserver(changes=>{
      if(changes.some(c=>c.type==='childList'||c.attributeName?.startsWith('data-scene-')))observe();else schedule()
    })
    mutations.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','open','class','style','data-scene-region','data-scene-key']})
    root.addEventListener('scroll',schedule,true)
    const pointerMove=(event:PointerEvent)=>{
      if(event.pointerType==='touch'||event.pointerType==='pen'||!latest.current.visible||latest.current.resizing||!available)return
      const bounds=canvas.getBoundingClientRect(),scaleX=canvas.clientWidth/Math.max(1,bounds.width),scaleY=canvas.clientHeight/Math.max(1,bounds.height)
      const x=(event.clientX-bounds.left)*scaleX,y=(event.clientY-bounds.top)*scaleY
      if(x<0||y<0||x>canvas.clientWidth||y>canvas.clientHeight)return
      const previousX=Number(canvas.dataset.pointerInkX||x),previousY=Number(canvas.dataset.pointerInkY||y)
      canvas.dataset.pointerInkX=String(x);canvas.dataset.pointerInkY=String(y)
      if(Math.hypot(x-previousX,y-previousY)<1.5)return
      const target=document.elementFromPoint(event.clientX,event.clientY)
      const surface=target?.closest<HTMLElement>('[data-control],[data-scene-region="chrome"],.sidebar,.topbar,.app-footer')
      const strength=surface?.dataset.control==='card'?.18:surface?.matches('[data-control]')?.32:surface?.matches('.sidebar,.topbar,.app-footer')?.45:1
      pointerRenderer.move(x,y,(x-previousX)*60,(y-previousY)*60,strength)
    }
    const pointerLeave=()=>{delete canvas.dataset.pointerInkX;delete canvas.dataset.pointerInkY}
    root.addEventListener('pointermove',pointerMove,{passive:true});root.addEventListener('pointerleave',pointerLeave,{passive:true})
    // Bootstrap data and font measurements must not grow the initial pine
    // into a forest. Additions follow an actual interface interaction.
    const interact=()=>{interactionUntil=performance.now()+2200}
    root.addEventListener('click',interact);root.addEventListener('keydown',interact)
    const reduced=matchMedia('(prefers-reduced-motion: reduce)'),contrast=matchMedia('(prefers-contrast: more)'),forced=matchMedia('(forced-colors: active)')
    const motion=()=>{
      if(!available)return
      const enabled=latest.current.visible&&!latest.current.resizing&&document.visibilityState!=='hidden'&&!reduced.matches&&!contrast.matches&&!forced.matches
      renderer.setMotion(enabled,latest.current.videoActive?15:24)
      pointerRenderer.setMotion(enabled)
      canvas.dataset.sceneMotion=enabled?'running':latest.current.visible&&!latest.current.resizing?'still':'paused';canvas.dataset.sceneFps=String(latest.current.videoActive?15:24)
      if(latest.current.visible&&!latest.current.resizing)schedule()
    }
    const lost=(event:Event)=>{event.preventDefault();available=false;clearTimeout(pending);clearTimeout(settlePending);clearTimeout(revealPending);renderer.contextLost();delete root.dataset.inkSceneReady;canvas.dataset.sceneMotion='fallback';latest.current.onReady()}
    const restored=()=>setGeneration(value=>value+1)
    canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored)
    for(const query of [reduced,contrast,forced])query.addEventListener('change',motion)
    document.addEventListener('visibilitychange',motion)
    refreshRef.current=()=>{observe();motion()};measureNowRef.current=measure;motionNowRef.current=motion;observe()
    void renderer.ready.then(()=>{if(alive&&!canvas.getContext('webgl2')?.isContextLost()){available=true;measure();motion();latest.current.onReady()}},error=>{
      if(alive){canvas.dataset.sceneError=String(error);canvas.dataset.sceneMotion='fallback';latest.current.onReady()}
    })
    return()=>{
      alive=false
      clearTimeout(pending);clearTimeout(settlePending);clearTimeout(revealPending);resize.disconnect();mutations.disconnect();root.removeEventListener('scroll',schedule,true)
      root.removeEventListener('click',interact);root.removeEventListener('keydown',interact)
      root.removeEventListener('pointermove',pointerMove);root.removeEventListener('pointerleave',pointerLeave)
      for(const query of [reduced,contrast,forced])query.removeEventListener('change',motion)
      document.removeEventListener('visibilitychange',motion);delete root.dataset.inkSceneReady
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored)
      pointerRenderer.dispose();pointerRendererRef.current=null;renderer.dispose();rendererRef.current=null;refreshRef.current=()=>{};measureNowRef.current=()=>{};motionNowRef.current=()=>{}
    }
  },[generation])
  useLayoutEffect(()=>{
    const was=prevResizingRef.current
    prevResizingRef.current=resizing
    if(resizing){motionNowRef.current();return}
    if(was){measureNowRef.current();motionNowRef.current()}
  },[resizing])
  useEffect(()=>{rendererRef.current?.setPalette(inkPalettes[tone]);pointerRendererRef.current?.setPalette(inkPalettes[tone])},[tone])
  useEffect(()=>{refreshRef.current()},[visible,videoActive,layoutKey])
  return <>
    <canvas ref={canvasRef} className="ink-landscape" aria-hidden="true" data-visible={visible}/>
    <canvas ref={pointerCanvasRef} className="ink-pointer-canvas" aria-hidden="true" data-visible={visible}/>
  </>
}

export function InkLandscape(props:ThemeSceneProps|ThemeEntranceProps){
  const scene='layoutKey' in props?props:null
  const prelude=scene===null,{tone,visible}=props
  const completePrelude='complete' in props?props.complete:undefined
  const hostRef=useRef<HTMLDivElement>(null),entryRef=useRef<HTMLCanvasElement>(null)
  const started=useRef<number|null>(null),mistStarted=useRef<number|null>(null),mistSeed=useRef<number|null>(null),lifetime=useRef(0)
  const latest=useRef({visible,completePrelude,entrance:scene?.entrance})
  latest.current={visible,completePrelude,entrance:scene?.entrance}
  const [entryVisible,setEntryVisible]=useState(prelude),[sceneReady,setSceneReady]=useState(false),[clearing,setClearing]=useState(false)
  const ready=useCallback(()=>setSceneReady(true),[])
  const finishOverlay=useCallback(()=>{setEntryVisible(false);latest.current.entrance?.complete()},[])
  useLayoutEffect(()=>{
    if(!prelude)return
    const currentLifetime=++lifetime.current,canvas=entryRef.current,host=hostRef.current
    if(!canvas||!host)return
    let alive=true,signalled=false,waiting=false,watchdog=0
    let renderer:ReturnType<typeof createInkEntryRenderer>|null=null
    const prepare=loadInkBrushes()
    const finish=(skip=false)=>{
      if(signalled)return
      if(skip){signalled=true;renderer?.dispose();setEntryVisible(false);latest.current.completePrelude?.(true);return}
      if(waiting)return
      waiting=true
      void prepare.then(()=>{if(alive&&!signalled){signalled=true;latest.current.completePrelude?.()}},()=>{if(alive)finish(true)})
    }
    // A failed prefetch is handled when the stain completes (or skip occurs).
    void prepare.catch(()=>{})
    const preferences=['(prefers-reduced-motion: reduce)','(prefers-contrast: more)','(forced-colors: active)'].map(query=>matchMedia(query))
    const motion=()=>{if(!latest.current.visible||document.visibilityState==='hidden'||preferences.some(query=>query.matches))finish(true)}
    const resize=()=>renderer?.resize(host.clientWidth,host.clientHeight)
    const observer=new ResizeObserver(resize)
    motion()
    if(!signalled){
      try{
        renderer=createInkEntryRenderer(canvas,inkPalettes[tone],()=>finish())
        started.current??=performance.now();resize();observer.observe(host)
        renderer.start(performance.now()-started.current)
        watchdog=window.setTimeout(()=>finish(true),Math.max(0,inkEntryTiming.filled+4000-(performance.now()-started.current)))
      }catch{finish(true)}
    }
    document.addEventListener('visibilitychange',motion)
    preferences.forEach(query=>query.addEventListener('change',motion))
    return()=>{
      alive=false;clearTimeout(watchdog);observer.disconnect();renderer?.dispose()
      document.removeEventListener('visibilitychange',motion);preferences.forEach(query=>query.removeEventListener('change',motion))
      queueMicrotask(()=>{if(lifetime.current===currentLifetime&&!signalled)latest.current.completePrelude?.(true)})
    }
  },[prelude,tone])
  useEffect(()=>{
    if(!prelude||visible)return
    setEntryVisible(false);latest.current.completePrelude?.(true)
  },[prelude,visible])
  useLayoutEffect(()=>{
    if(prelude||!entryVisible)return
    const preferences=['(prefers-reduced-motion: reduce)','(prefers-contrast: more)','(forced-colors: active)'].map(query=>matchMedia(query))
    let renderer:ReturnType<typeof createInkMistRenderer>|null=null,timer=0
    const skip=()=>!latest.current.visible||document.visibilityState==='hidden'||preferences.some(query=>query.matches)
    const motion=()=>{if(skip()){renderer?.dispose();finishOverlay()}}
    const canvas=entryRef.current,host=hostRef.current
    const resize=()=>{if(host)renderer?.resize(host.clientWidth,host.clientHeight)}
    const observer=new ResizeObserver(resize)
    if(skip())finishOverlay()
    else if(sceneReady&&canvas&&host){
      try{
        mistSeed.current??=Math.random()*1000
        renderer=createInkMistRenderer(canvas,inkPalettes[tone],finishOverlay,mistSeed.current)
        mistStarted.current??=performance.now();resize();observer.observe(host)
        setClearing(true);renderer.start(performance.now()-mistStarted.current)
        timer=window.setTimeout(finishOverlay,Math.max(0,inkEntryTiming.reveal+1000-(performance.now()-mistStarted.current)))
      }catch{finishOverlay()}
    }
    document.addEventListener('visibilitychange',motion);preferences.forEach(query=>query.addEventListener('change',motion))
    return()=>{clearTimeout(timer);observer.disconnect();renderer?.dispose();document.removeEventListener('visibilitychange',motion);preferences.forEach(query=>query.removeEventListener('change',motion))}
  },[prelude,tone,visible,entryVisible,sceneReady,finishOverlay])
  return <div ref={hostRef} className="ink-scene-host" aria-hidden="true">
    <style data-scene-styles="ink">{sceneStyles}</style>
    {scene&&<InkScene {...scene} onReady={ready}/>}
    {entryVisible&&<canvas key="entry" ref={entryRef} className={`ink-entry-canvas${clearing?' is-clearing':''}`}/>}
  </div>
}
InkLandscape.Entrance=InkLandscape

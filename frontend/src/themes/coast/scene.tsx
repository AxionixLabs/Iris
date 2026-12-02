import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import {coastalPalettes} from './palette'
import {coastalRainDuration,coastalRainLead,createCoastalRenderer,type CoastRect} from './renderer'

import type {ThemeEntranceProps,ThemeSceneProps,ThemeSceneRegion} from '../types'
// Package CSS remains inactive during the prelude. Mount the scene-owned
// positioning and rain styles with the component, including in .dftheme builds.
const sceneStyles=`
/* The entrance replaces the background beneath the live page. Keep chrome
   and controls above both the incoming water and the outgoing scene. */
.app-shell:not(.dialog-shell):has(>.coastal-scene-host .coastal-entry-rain) {
  position:relative;
  isolation:isolate;
}
.app-shell:not(.dialog-shell):has(>.coastal-scene-host .coastal-entry-rain)>:is(.topbar,.body,.app-footer) {
  position:relative;
  z-index:1;
}
/* Native layout tints would veil the incoming sea. These scoped important
   rules override appearance.css's important chrome backgrounds only while
   this package enters; cards, buttons and fields retain their own materials. */
html.native-host .app-shell:not(.dialog-shell):not(.clipboard-popup):has(>.coastal-scene-host .coastal-entry-rain) :is(.topbar,.body,.sidebar,.main,.app-footer) {
  background:transparent !important;
}
.app-shell>.coastal-scene-host {
  position:absolute;
  inset:0;
  z-index:0;
  pointer-events:none;
}
.coastal-scene-host>.coastal-entry-rain {
  position:absolute;
  inset:0;
  z-index:1;
  overflow:hidden;
  pointer-events:none;
  contain:strict;
}
.coastal-entry-rain.is-clearing {animation:coast-entry-rain-clear .2s ease-out both}
@keyframes coast-entry-rain-clear {to{opacity:0}}
.coastal-entry-flood {
  position:absolute;
  inset:0;
  width:100%;
  height:100%;
}
.coastal-entry-rain>i {
  position:absolute;
  top:-52px;
  width:2px;
  height:var(--coast-rain-length);
  border-radius:2px;
  background:linear-gradient(to bottom,transparent,var(--coast-entry-rain) 65%,color-mix(in srgb,var(--coast-entry-rain) 72%,var(--coast-entry-foam)));
  opacity:0;
  animation:coast-entry-rainfall var(--coast-rain-duration) cubic-bezier(.35,.05,.68,.65) var(--coast-rain-delay) infinite both;
}
@keyframes coast-entry-rainfall {
  0% {transform:translate3d(-18px,0,0) rotate(-6deg);opacity:0}
  12%,82% {opacity:var(--coast-rain-opacity)}
  100% {transform:translate3d(18px,var(--coast-entry-travel,100vh),0) rotate(-6deg);opacity:0}
}
@media (prefers-reduced-motion:reduce),(prefers-contrast:more),(forced-colors:active) {
  .coastal-entry-rain {display:none}
}
`

const regions='[data-scene-region]'
const landmarks='[data-scene-region="panel"],[data-scene-region="media"]'
const protectedRegions='[data-scene-region="chrome"],[data-scene-region="toolbar"],[data-scene-region="media"],[data-scene-region="overlay"]'
const palmContent=`main :is(button,input,select,textarea,a,[role="button"],[role="listbox"],[role="radio"],[role="option"],img,video,canvas,svg),${protectedRegions},[data-scene-decoration="none"],[data-scene-region="panel"]:not([data-scene-decoration="edge"])`
const observedGeometry=`${regions},${palmContent},main :is(b,span,p,small,label,h1,h2,h3,h4,summary)`
const terrainKinds=new Set<ThemeSceneRegion>(['panel','media'])

// Prelude and scene intentionally use this same keyed component and canvas.
// Applying the package changes its phase without resetting WebGL or water time.
export function CoastalScene(props:ThemeSceneProps|ThemeEntranceProps){
  const scene='layoutKey' in props?props:null
  const mode:'scene'|'flood'=scene?'scene':'flood'
  const {tone,visible}=props
  const videoActive=scene?.videoActive??false,layoutKey=scene?.layoutKey??'',entrance=scene?.entrance
  const completePrelude='complete' in props?props.complete:undefined
  const hostRef=useRef<HTMLDivElement>(null),canvasRef=useRef<HTMLCanvasElement>(null),rainRef=useRef<HTMLDivElement>(null)
  const entrySession=useRef<{key:number;started:number;finished:boolean}|null>(null)
  const started=useRef<number|null>(null),phaseLifetime=useRef(0)
  const rendererMode=useRef<'scene'|'flood'>(mode)
  const motionRef=useRef<()=>void>(()=>{}),finishRef=useRef<()=>void>(()=>{})
  const rendererRef=useRef<ReturnType<typeof createCoastalRenderer>|null>(null)
  const refreshRef=useRef<()=>void>(()=>{}),measureRef=useRef<()=>void>(()=>{})
  const decorationSeed=useRef<{key:string;value:number}|null>(null)
  const [generation,setGeneration]=useState(0),[available,setAvailable]=useState(false)
  const [raining,setRaining]=useState(mode==='flood')
  const [drops]=useState(()=>Array.from({length:60},(_,index)=>({
    left:`${(index%20+Math.random()*.75)/20*100}%`,
    '--coast-rain-delay':`${Math.floor(index/20)*180+Math.random()*100}ms`,
    '--coast-rain-duration':`${510+Math.random()*120}ms`,
    '--coast-rain-length':`${22+Math.random()*22}px`,
    '--coast-rain-opacity':String(.4+Math.random()*.45),
  } as CSSProperties)))
  const [reducedMotion,setReducedMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const latest=useRef({visible,videoActive,reducedMotion,entrance,completePrelude,mode,sceneKey:`${tone}:${layoutKey}`})
  latest.current={visible,videoActive,reducedMotion,entrance,completePrelude,mode,sceneKey:`${tone}:${layoutKey}`}
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>setReducedMotion(preference.matches)
    preference.addEventListener('change',update)
    return()=>preference.removeEventListener('change',update)
  },[])
  useLayoutEffect(()=>{
    const canvas=canvasRef.current,root=hostRef.current?.parentElement
    if(!canvas||!root)return
    let renderer:ReturnType<typeof createCoastalRenderer>
    try{renderer=createCoastalRenderer(canvas,coastalPalettes[tone],latest.current.mode)}
    catch{setAvailable(false);latest.current.completePrelude?.(true);latest.current.entrance?.complete();return}
    rendererRef.current=renderer;rendererMode.current=latest.current.mode;setAvailable(true)
    let pending=0
    const contrast=window.matchMedia('(prefers-contrast: more)'),forced=window.matchMedia('(forced-colors: active)')
    const measure=()=>{
      if(!latest.current.visible||!canvas.isConnected)return
      const rainStyle=rainRef.current?.style,travel=`${canvas.clientHeight+100}px`
      if(rainStyle&&rainStyle.getPropertyValue('--coast-entry-travel')!==travel)rainStyle.setProperty('--coast-entry-travel',travel)
      if(latest.current.mode==='flood'){
        renderer.resize(canvas.clientWidth,canvas.clientHeight,[],[],{panels:[],guards:[],seed:0})
        return
      }
      const bounds=canvas.getBoundingClientRect()
      if(!bounds.width||!bounds.height)return
      const scaleX=canvas.clientWidth/bounds.width,scaleY=canvas.clientHeight/bounds.height
      if(decorationSeed.current?.key!==latest.current.sceneKey)decorationSeed.current={key:latest.current.sceneKey,value:Math.random()}
      // Only layout geometry is read here; business state arrives through props.
      const main=root.querySelector('main'),viewport=main?.getBoundingClientRect()
      const visible=(element:HTMLElement,rect:DOMRect)=>rect.width>0&&rect.height>0&&rect.bottom>bounds.top&&rect.top<bounds.bottom&&rect.right>bounds.left&&rect.left<bounds.right&&
        getComputedStyle(element).visibility!=='hidden'&&(!element.closest('main')||!viewport||rect.bottom>viewport.top&&rect.top<viewport.bottom&&rect.right>viewport.left&&rect.left<viewport.right)
      const pixels=(value:number,scale:number)=>Math.round(value*scale*1000)/1000
      const toRect=(element:HTMLElement,rect:DOMRect):CoastRect=>({x:pixels(rect.x-bounds.x,scaleX),y:pixels(rect.y-bounds.y,scaleY),width:pixels(rect.width,scaleX),height:pixels(rect.height,scaleY),
        ...(element.dataset.sceneKey?{key:element.dataset.sceneKey}:{})})
      const rectangles=(selector:string):CoastRect[]=>Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(element=>root.contains(element)||!!element.closest('[data-scene-region="overlay"]'))
        .flatMap(element=>{const rect=element.getBoundingClientRect();return visible(element,rect)?[toRect(element,rect)]:[]})
      const terrain=Array.from(root.querySelectorAll<HTMLElement>(regions)).flatMap(element=>{
        const rect=element.getBoundingClientRect(),kind=element.dataset.sceneRegion as ThemeSceneRegion
        if(!terrainKinds.has(kind)||!element.closest('main')||element.closest('[data-scene-region="overlay"]')||element.parentElement?.closest(landmarks)||!visible(element,rect)||rect.width<=60||rect.height<=35)return []
        const area=Math.max(0,Math.min(rect.right,viewport?.right??bounds.right)-Math.max(rect.left,viewport?.left??bounds.left))*Math.max(0,Math.min(rect.bottom,viewport?.bottom??bounds.bottom)-Math.max(rect.top,viewport?.top??bounds.top))
        return [{element,rect,area}]
      }).sort((a,b)=>b.area-a.area).slice(0,10)
      const landRects=terrain.map(({element,rect})=>toRect(element,rect))
      const panels=terrain.filter(({element})=>element.dataset.sceneRegion==='panel'&&element.dataset.sceneDecoration==='edge')
        .map(({element,rect})=>toRect(element,rect)).filter(rect=>rect.width>=100&&rect.height>=68)
      canvas.dataset.sceneRegions=JSON.stringify(landRects)
      const textRects:CoastRect[]=[]
      if(main){
        // Protect rendered glyph geometry, not the full width of text containers.
        // This does not read domain values or use text as a source of business state.
        const walker=document.createTreeWalker(main,NodeFilter.SHOW_TEXT)
        const range=document.createRange()
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          if(node.parentElement?.closest('script,style,svg,textarea,select'))continue
          range.selectNodeContents(node)
          for(const rect of range.getClientRects())if(rect.width>0&&rect.height>0&&rect.bottom>bounds.top&&rect.top<bounds.bottom)
            textRects.push({x:(rect.x-bounds.x)*scaleX,y:(rect.y-bounds.y)*scaleY,width:rect.width*scaleX,height:rect.height*scaleY})
        }
      }
      renderer.resize(canvas.clientWidth,canvas.clientHeight,landRects,rectangles(regions),
        {panels,guards:[...rectangles(palmContent),...textRects],seed:decorationSeed.current.value})
    }
    const schedule=()=>{
      window.clearTimeout(pending)
      pending=window.setTimeout(measure,80)
    }
    const observer=new ResizeObserver(schedule)
    const observeLayout=()=>{
      observer.disconnect();observer.observe(root)
      root.querySelectorAll<HTMLElement>(observedGeometry).forEach(element=>observer.observe(element))
      schedule()
    }
    refreshRef.current=observeLayout;observeLayout()
    const isLandmark=(node:Node)=>node instanceof Element&&(node.matches(`${regions},button,input,select,textarea,img,video,svg,b,span,p,small,label`)||!!node.querySelector(observedGeometry))
    const mutations=new MutationObserver(changes=>{
      if(changes.some(change=>[...change.addedNodes,...change.removedNodes].some(isLandmark)||change.type==='attributes'&&change.attributeName?.startsWith('data-scene-')))observeLayout()
      else if(changes.some(change=>change.type==='attributes'||change.type==='characterData'&&change.target.parentElement?.closest('main')))schedule()
    })
    mutations.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-scene-region','data-scene-key','data-scene-decoration','hidden','open','class','style']})
    root.addEventListener('scroll',schedule,true)
    measureRef.current=measure
    const updateMotion=()=>{
      const state=latest.current
      const shown=state.visible&&document.visibilityState!=='hidden'
      const animated=shown&&!state.reducedMotion&&!contrast.matches&&!forced.matches
      if(!animated)finishRef.current()
      renderer.setMotion(animated,state.videoActive?15:30)
      if(shown)schedule()
    }
    document.addEventListener('visibilitychange',updateMotion)
    contrast.addEventListener('change',updateMotion);forced.addEventListener('change',updateMotion)
    motionRef.current=updateMotion
    const lost=(event:Event)=>{
      event.preventDefault();renderer.contextLost();setAvailable(false);finishRef.current()
      if(latest.current.mode==='flood')setGeneration(value=>value+1)
    }
    const restored=()=>setGeneration(value=>value+1)
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    measure();updateMotion()
    return()=>{
      window.clearTimeout(pending);observer.disconnect();mutations.disconnect();root.removeEventListener('scroll',schedule,true)
      document.removeEventListener('visibilitychange',updateMotion)
      contrast.removeEventListener('change',updateMotion);forced.removeEventListener('change',updateMotion)
      if(motionRef.current===updateMotion)motionRef.current=()=>{}
      if(measureRef.current===measure)measureRef.current=()=>{}
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored)
      if(refreshRef.current===observeLayout)refreshRef.current=()=>{}
      renderer.dispose();if(rendererRef.current===renderer)rendererRef.current=null
    }
  },[tone,generation])
  useLayoutEffect(()=>{
    const lifetime=++phaseLifetime.current,renderer=rendererRef.current
    if(!renderer)return
    let finished=false,watchdog=0,rainTimer=0
    const request=latest.current
    const finish=(skip=false)=>{
      if(finished)return
      finished=true;window.clearTimeout(watchdog)
      if(request.mode==='flood')request.completePrelude?.(skip)
      else{
        if(entrySession.current)entrySession.current.finished=true
        renderer.finishEntrance();request.entrance?.complete()
      }
      if(skip)setRaining(false)
    }
    const cancel=()=>finish(true)
    finishRef.current=cancel
    const animated=visible&&document.visibilityState!=='hidden'&&!reducedMotion&&
      !window.matchMedia('(prefers-contrast: more)').matches&&!window.matchMedia('(forced-colors: active)').matches
    if(mode==='flood'){
      started.current??=performance.now()
      renderer.onEntranceComplete(()=>finish())
      renderer.startEntrance(performance.now()-started.current-coastalRainLead)
      watchdog=window.setTimeout(()=>finish(true),Math.max(0,coastalRainDuration+1500-(performance.now()-started.current)))
      if(!animated)finish(true)
    }else{
      if(rendererMode.current==='flood'){renderer.revealCoast();rendererMode.current='scene'}
      rainTimer=window.setTimeout(()=>setRaining(false),200)
      if(entrance&&(entrySession.current?.key!==entrance.key||!entrySession.current.finished)&&animated){
        if(entrySession.current?.key!==entrance.key)entrySession.current={key:entrance.key,started:performance.now(),finished:false}
        renderer.onEntranceComplete(()=>finish())
        renderer.startEntrance(0)
      }else{renderer.onEntranceComplete(null);renderer.finishEntrance();entrance?.complete();if(!animated)setRaining(false)}
    }
    // Parent theme variables are applied in the same commit. Read the final
    // geometry before paint, while the existing canvas keeps its water frame.
    queueMicrotask(()=>{if(rendererRef.current===renderer){measureRef.current();motionRef.current()}})
    return()=>{
      window.clearTimeout(watchdog);window.clearTimeout(rainTimer);renderer.onEntranceComplete(null)
      if(finishRef.current===cancel)finishRef.current=()=>{}
      queueMicrotask(()=>{if(phaseLifetime.current===lifetime)finish(true)})
    }
  },[mode,entrance?.key,tone,generation])
  useEffect(()=>{refreshRef.current()},[layoutKey])
  useEffect(()=>{motionRef.current();if(visible)refreshRef.current()},[visible,videoActive,reducedMotion])
  return <div ref={hostRef} className="coastal-scene-host" aria-hidden="true">
    <style data-scene-styles="coast">{sceneStyles}</style>
    <canvas key={generation} ref={canvasRef} className={mode==='flood'?'coastal-entry-flood':`coastal-scene${available?' is-ready':''}`}
      data-scene-motion={!visible?'paused':reducedMotion?'still':available?'running':'fallback'} data-scene-fps={videoActive?15:30}/>
    {raining&&<div ref={rainRef} className={`coastal-entry-rain${mode==='scene'?' is-clearing':''}`} style={{
      '--coast-entry-rain':coastalPalettes[tone].rain,'--coast-entry-foam':coastalPalettes[tone].foam,
    } as CSSProperties}>{drops.map((style,index)=><i key={index} style={style}/>)}</div>}
  </div>
}
CoastalScene.Entrance=CoastalScene

import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import {coastalPalettes} from './palette'
import {coastalEntranceDuration,coastalRainDuration,coastalRainLead,createCoastalRenderer,type CoastRect} from './renderer'

import type {ThemeEntranceProps,ThemeSceneProps,ThemeSceneRegion} from '../types'
const regions='[data-scene-region]'
const landmarks='[data-scene-region="panel"],[data-scene-region="media"]'
const protectedRegions='[data-scene-region="chrome"],[data-scene-region="toolbar"],[data-scene-region="media"],[data-scene-region="overlay"]'
const palmContent=`main :is(button,input,select,textarea,a,[role="button"],[role="listbox"],[role="radio"],[role="option"],img,video,canvas,svg),${protectedRegions},[data-scene-decoration="none"],[data-scene-region="panel"]:not([data-scene-decoration="edge"])`
const observedGeometry=`${regions},${palmContent},main :is(b,span,p,small,label,h1,h2,h3,h4,summary)`
const terrainKinds=new Set<ThemeSceneRegion>(['panel','media'])

// Keep the outgoing page live beneath a transparent tide and continuous rain.
// Hand over to the real coast only once open water covers the whole window.
function CoastalRainEntrance({tone,visible,complete}:ThemeEntranceProps){
  const rainRef=useRef<HTMLDivElement>(null)
  const floodRef=useRef<HTMLCanvasElement>(null)
  const started=useRef<number|null>(null),lifetime=useRef(0)
  const latest=useRef({visible,complete});latest.current={visible,complete}
  const finishRef=useRef<()=>void>(()=>{})
  const [drops]=useState(()=>Array.from({length:60},(_,index)=>({
    left:`${(index%20+Math.random()*.75)/20*100}%`,
    '--coast-rain-delay':`${Math.floor(index/20)*180+Math.random()*100}ms`,
    '--coast-rain-duration':`${510+Math.random()*120}ms`,
    '--coast-rain-length':`${22+Math.random()*22}px`,
    '--coast-rain-opacity':String(.4+Math.random()*.45),
  } as CSSProperties)))
  useLayoutEffect(()=>{
    const currentLifetime=++lifetime.current,rain=rainRef.current
    let timer=0,finished=false
    let renderer:ReturnType<typeof createCoastalRenderer>|null=null
    const finish=(skipReveal=false)=>{if(!finished){finished=true;window.clearTimeout(timer);renderer?.setMotion(false,30);latest.current.complete(skipReveal)}}
    const preferences=['(prefers-reduced-motion: reduce)','(prefers-contrast: more)','(forced-colors: active)'].map(query=>window.matchMedia(query))
    const update=()=>{if(!latest.current.visible||document.visibilityState==='hidden'||preferences.some(query=>query.matches))finish(true)}
    finishRef.current=update
    const resize=()=>{
      if(!rain)return
      rain.style.setProperty('--coast-entry-travel',`${rain.clientHeight+100}px`)
      renderer?.resize(rain.clientWidth,rain.clientHeight,[],[],{panels:[],guards:[],seed:0})
    }
    const observer=new ResizeObserver(resize)
    started.current??=performance.now()
    update()
    if(!finished&&floodRef.current){
      try{
        renderer=createCoastalRenderer(floodRef.current,coastalPalettes[tone],'flood')
        renderer.startEntrance(performance.now()-started.current-coastalRainLead)
        if(rain){observer.observe(rain);resize()}
        renderer.setMotion(true,30)
      }catch{finish(true)}
    }
    const lost=(event:Event)=>{event.preventDefault();renderer?.contextLost();finish(true)}
    const flood=floodRef.current
    flood?.addEventListener('webglcontextlost',lost)
    if(!finished)timer=window.setTimeout(()=>finish(),Math.max(0,coastalRainDuration-(performance.now()-started.current)))
    document.addEventListener('visibilitychange',update)
    preferences.forEach(query=>query.addEventListener('change',update))
    return()=>{
      window.clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',update)
      flood?.removeEventListener('webglcontextlost',lost);renderer?.dispose()
      preferences.forEach(query=>query.removeEventListener('change',update))
      if(finishRef.current===update)finishRef.current=()=>{}
      queueMicrotask(()=>{if(lifetime.current===currentLifetime)finish(true)})
    }
  },[])
  useEffect(()=>{finishRef.current()},[visible])
  return <div ref={rainRef} className="coastal-entry-rain" aria-hidden="true" style={{
    '--coast-entry-rain':coastalPalettes[tone].rain,'--coast-entry-foam':coastalPalettes[tone].foam,
  } as CSSProperties}>
    <canvas ref={floodRef} className="coastal-entry-flood"/>
    {drops.map((style,index)=><i key={index} style={style}/>)}
  </div>
}

export function CoastalScene({tone,visible,videoActive,layoutKey,entrance}:ThemeSceneProps){
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const entrySession=useRef<{key:number;started:number;finished:boolean}|null>(null)
  const lifetime=useRef(0)
  const motionRef=useRef<()=>void>(()=>{})
  const rendererRef=useRef<ReturnType<typeof createCoastalRenderer>|null>(null)
  const refreshRef=useRef<()=>void>(()=>{})
  const decorationSeed=useRef<{key:string;value:number}|null>(null)
  const [generation,setGeneration]=useState(0)
  const [available,setAvailable]=useState(false)
  const [reducedMotion,setReducedMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const latest=useRef({visible,videoActive,reducedMotion,entrance,sceneKey:`${tone}:${layoutKey}`})
  latest.current={visible,videoActive,reducedMotion,entrance,sceneKey:`${tone}:${layoutKey}`}
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>setReducedMotion(preference.matches)
    preference.addEventListener('change',update)
    return()=>preference.removeEventListener('change',update)
  },[])
  useLayoutEffect(()=>{
    const currentLifetime=++lifetime.current
    const canvas=canvasRef.current
    const root=canvas?.parentElement
    if(!canvas||!root)return
    let renderer:ReturnType<typeof createCoastalRenderer>
    try{renderer=createCoastalRenderer(canvas,coastalPalettes[tone])}
    catch{setAvailable(false);latest.current.entrance?.complete();return}
    rendererRef.current=renderer;setAvailable(true)
    let pending=0,entryTimer=0,entering=false
    const requestedEntry=latest.current.entrance
    const finishEntrance=()=>{
      if(!entering)return
      entering=false;window.clearTimeout(entryTimer)
      if(entrySession.current)entrySession.current.finished=true
      renderer.finishEntrance();requestedEntry?.complete()
    }
    const contrast=window.matchMedia('(prefers-contrast: more)'),forced=window.matchMedia('(forced-colors: active)')
    if(requestedEntry&&(entrySession.current?.key!==requestedEntry.key||!entrySession.current.finished)){
      if(entrySession.current?.key!==requestedEntry.key)entrySession.current={key:requestedEntry.key,started:performance.now(),finished:false}
      if(latest.current.visible&&!latest.current.reducedMotion&&document.visibilityState!=='hidden'&&!contrast.matches&&!forced.matches){
        const elapsed=performance.now()-entrySession.current.started
        entering=true;renderer.startEntrance(elapsed)
        entryTimer=window.setTimeout(finishEntrance,Math.max(0,coastalEntranceDuration-elapsed))
      }else requestedEntry.complete()
    }
    const measure=()=>{
      if(!latest.current.visible||!canvas.isConnected)return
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
    const updateMotion=()=>{
      const state=latest.current
      const shown=state.visible&&document.visibilityState!=='hidden'
      const animated=shown&&!state.reducedMotion&&!contrast.matches&&!forced.matches
      if(!animated)finishEntrance()
      renderer.setMotion(animated,state.videoActive?15:30)
      if(shown)schedule()
    }
    document.addEventListener('visibilitychange',updateMotion)
    contrast.addEventListener('change',updateMotion);forced.addEventListener('change',updateMotion)
    motionRef.current=updateMotion
    const lost=(event:Event)=>{event.preventDefault();finishEntrance();renderer.contextLost();setAvailable(false)}
    const restored=()=>setGeneration(value=>value+1)
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    measure();updateMotion()
    return()=>{
      window.clearTimeout(pending);observer.disconnect();mutations.disconnect();root.removeEventListener('scroll',schedule,true)
      window.clearTimeout(entryTimer)
      // React StrictMode immediately sets up the same scene again. A real
      // unmount consumes its request; rehearsal resumes the original clock.
      if(entering)queueMicrotask(()=>{if(lifetime.current===currentLifetime)requestedEntry?.complete()})
      document.removeEventListener('visibilitychange',updateMotion)
      contrast.removeEventListener('change',updateMotion);forced.removeEventListener('change',updateMotion)
      if(motionRef.current===updateMotion)motionRef.current=()=>{}
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored)
      if(refreshRef.current===observeLayout)refreshRef.current=()=>{}
      renderer.dispose();if(rendererRef.current===renderer)rendererRef.current=null
    }
  },[tone,generation])
  useEffect(()=>{refreshRef.current()},[layoutKey])
  useEffect(()=>{
    motionRef.current()
    // Resuming needs one layout pass even when no new video frame arrives.
    if(visible)refreshRef.current()
  },[visible,videoActive,reducedMotion])
  return <canvas ref={canvasRef} className={`coastal-scene${available?' is-ready':''}`} aria-hidden="true"
    data-scene-motion={!visible?'paused':reducedMotion?'still':available?'running':'fallback'} data-scene-fps={videoActive?15:30}/>
}
CoastalScene.Entrance=CoastalRainEntrance


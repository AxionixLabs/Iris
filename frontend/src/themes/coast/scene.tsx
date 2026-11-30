import {useEffect,useRef,useState} from 'react'
import {coastalPalettes} from './palette'
import {createCoastalRenderer,type CoastRect} from './renderer'

import type {ThemeSceneProps,ThemeSceneRegion} from '../types'
const regions='[data-scene-region]'
const landmarks='[data-scene-region="panel"],[data-scene-region="media"]'
const protectedRegions='[data-scene-region="chrome"],[data-scene-region="toolbar"],[data-scene-region="media"],[data-scene-region="overlay"]'
const palmContent=`main :is(button,input,select,textarea,a,[role="button"],[role="listbox"],[role="radio"],[role="option"],img,video,canvas,svg),${protectedRegions},[data-scene-decoration="none"],[data-scene-region="panel"]:not([data-scene-decoration="edge"])`
const observedGeometry=`${regions},${palmContent},main :is(b,span,p,small,label,h1,h2,h3,h4,summary)`
const terrainKinds=new Set<ThemeSceneRegion>(['panel','media'])

export function CoastalScene({tone,visible,videoActive,layoutKey}:ThemeSceneProps){
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const rendererRef=useRef<ReturnType<typeof createCoastalRenderer>|null>(null)
  const refreshRef=useRef<()=>void>(()=>{})
  const decorationSeed=useRef<{key:string;value:number}|null>(null)
  const [generation,setGeneration]=useState(0)
  const [available,setAvailable]=useState(false)
  const [reducedMotion,setReducedMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const latest=useRef({visible,videoActive,reducedMotion,sceneKey:`${tone}:${layoutKey}`})
  latest.current={visible,videoActive,reducedMotion,sceneKey:`${tone}:${layoutKey}`}
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>setReducedMotion(preference.matches)
    preference.addEventListener('change',update)
    return()=>preference.removeEventListener('change',update)
  },[])
  useEffect(()=>{
    const canvas=canvasRef.current
    const root=canvas?.parentElement
    if(!canvas||!root)return
    let renderer:ReturnType<typeof createCoastalRenderer>
    try{renderer=createCoastalRenderer(canvas,coastalPalettes[tone])}
    catch{setAvailable(false);return}
    rendererRef.current=renderer;setAvailable(true)
    let pending=0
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
      renderer.setMotion(shown&&!state.reducedMotion,state.videoActive?15:30)
      if(shown)schedule()
    }
    document.addEventListener('visibilitychange',updateMotion)
    const lost=(event:Event)=>{event.preventDefault();renderer.setMotion(false,30);setAvailable(false)}
    const restored=()=>setGeneration(value=>value+1)
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    measure();updateMotion()
    return()=>{
      window.clearTimeout(pending);observer.disconnect();mutations.disconnect();root.removeEventListener('scroll',schedule,true)
      document.removeEventListener('visibilitychange',updateMotion)
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored)
      if(refreshRef.current===observeLayout)refreshRef.current=()=>{}
      renderer.dispose();if(rendererRef.current===renderer)rendererRef.current=null
    }
  },[tone,generation])
  useEffect(()=>{refreshRef.current()},[layoutKey])
  useEffect(()=>{
    rendererRef.current?.setMotion(visible&&document.visibilityState!=='hidden'&&!reducedMotion,videoActive?15:30)
    // Resuming needs one layout pass even when no new video frame arrives.
    if(visible)refreshRef.current()
  },[visible,videoActive,reducedMotion])
  return <canvas ref={canvasRef} className={`coastal-scene${available?' is-ready':''}`} aria-hidden="true"
    data-scene-motion={!visible?'paused':reducedMotion?'still':available?'running':'fallback'} data-scene-fps={videoActive?15:30}/>
}


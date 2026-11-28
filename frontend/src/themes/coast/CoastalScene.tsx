import {useEffect,useRef,useState} from 'react'
import {coastalPalettes} from './palette'
import {createCoastalRenderer,type CoastRect} from './coastalRenderer'

import type {ThemeSceneProps} from '../types'
const landmarks='[data-coast-landmark],.settings-group,.about-card'
const protectedGeometry=`${landmarks},.topbar,.sidebar nav,.app-footer,.settings-category-tabs,.view>.eyebrow,.device-alert`
const palmContent='.main :is(button,input,select,textarea,a,[role="button"],[role="listbox"],img,video,canvas,svg),.topbar,.sidebar nav,.app-footer,.settings-category-tabs,.view>.eyebrow,.device-alert,.device-screen-panel,.monitor-preview-stage'
const observedGeometry=`${protectedGeometry},${palmContent},.main :is(b,span,p,small,label,h1,h2,h3,h4,summary)`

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
      const rectangles=(selector:string,minWidth:number,minHeight:number):CoastRect[]=>Array.from(root.querySelectorAll<HTMLElement>(selector))
        .map(element=>element.getBoundingClientRect())
        .filter(rect=>rect.width>minWidth&&rect.height>minHeight&&rect.bottom>bounds.top&&rect.top<bounds.bottom)
        .map(rect=>({x:(rect.x-bounds.x)*scaleX,y:(rect.y-bounds.y)*scaleY,width:rect.width*scaleX,height:rect.height*scaleY}))
      const panels=Array.from(root.querySelectorAll<HTMLElement>(landmarks)).filter(element=>!!element.closest('.main')&&!element.matches('.device-screen-panel,.monitor-preview-panel,.monitor-preview-stage'))
        .map(element=>element.getBoundingClientRect()).filter(rect=>rect.width>=100&&rect.height>=68&&rect.bottom>bounds.top&&rect.top<bounds.bottom)
        .map(rect=>({x:(rect.x-bounds.x)*scaleX,y:(rect.y-bounds.y)*scaleY,width:rect.width*scaleX,height:rect.height*scaleY}))
      const textRects:CoastRect[]=[]
      const main=root.querySelector('.main')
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
      renderer.resize(canvas.clientWidth,canvas.clientHeight,rectangles(landmarks,60,35).slice(0,10),rectangles(protectedGeometry,0,0),
        {panels,guards:[...rectangles(palmContent,0,0),...textRects],seed:decorationSeed.current.value})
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
    const isLandmark=(node:Node)=>node instanceof Element&&(node.matches(`${landmarks},button,input,select,textarea,img,video,svg,b,span,p,small,label`)||!!node.querySelector(observedGeometry))
    const mutations=new MutationObserver(changes=>{
      if(changes.some(change=>[...change.addedNodes,...change.removedNodes].some(isLandmark)))observeLayout()
      else if(changes.some(change=>change.type==='characterData'&&change.target.parentElement?.closest('.main'))){
        window.clearTimeout(pending);pending=window.setTimeout(measure,80)
      }
    })
    mutations.observe(root,{childList:true,subtree:true,characterData:true})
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

import {useEffect,useRef,useState} from 'react'
import type {ThemeSceneProps} from '../types'
import {inkPalettes} from './palette'
import {createInkRenderer,type InkRect} from './renderer'

const panels='[data-scene-region="panel"]'
const protectedRegions='[data-scene-region="media"],[data-scene-region="overlay"]'
const geometry='[data-scene-region],[data-control]'
export function InkLandscape({tone,visible,videoActive,layoutKey}:ThemeSceneProps){
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const refreshRef=useRef<()=>void>(()=>{})
  const seedRef=useRef<number|null>(null)
  const latest=useRef({visible,videoActive,layoutKey})
  const [generation,setGeneration]=useState(0)
  latest.current={visible,videoActive,layoutKey}
  useEffect(()=>{
    const canvas=canvasRef.current,root=canvas?.parentElement
    if(!canvas||!root)return
    let renderer:ReturnType<typeof createInkRenderer>
    try{renderer=createInkRenderer(canvas,inkPalettes[tone])}
    catch(error){canvas.dataset.sceneError=String(error);canvas.dataset.sceneMotion='fallback';return}
    delete canvas.dataset.sceneError
    let pending=0,available=true
    const measure=()=>{
      if(!available||!latest.current.visible||!canvas.isConnected)return
      const bounds=canvas.getBoundingClientRect(),viewport=root.querySelector('main')?.getBoundingClientRect()
      if(!bounds.width||!bounds.height||!viewport)return
      if(seedRef.current===null)seedRef.current=Math.random()
      const sx=canvas.clientWidth/bounds.width,sy=canvas.clientHeight/bounds.height
      const toRect=(element:HTMLElement,b:DOMRect):InkRect=>({x:(b.left-bounds.left)*sx,y:(b.top-bounds.top)*sy,width:b.width*sx,height:b.height*sy,key:element.dataset.sceneKey})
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
        if(element.hasAttribute('data-control')&&element.closest(panels))return []
        const b=element.getBoundingClientRect();return visible(element,b)?[toRect(element,b)]:[]
      })
      // Protect glyphs and controls rather than whole chrome rectangles, so
      // one uninterrupted landscape can pass behind every part of the shell.
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange()
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        const element=node.parentElement
        if(!element||element.closest(`${panels},svg,script,style,textarea,select,[data-control],${protectedRegions}`))continue
        range.selectNodeContents(node)
        for(const b of range.getClientRects())if(visible(element,b))guards.push(toRect(element,b))
      }
      renderer.resize(canvas.clientWidth,canvas.clientHeight,clouds,guards,seedRef.current)
      root.dataset.inkSceneReady='true';canvas.dataset.cloudCount=String(clouds.length)
    }
    const schedule=()=>{clearTimeout(pending);pending=window.setTimeout(measure,65)}
    const resize=new ResizeObserver(schedule)
    const observe=()=>{resize.disconnect();resize.observe(root);root.querySelectorAll(geometry).forEach(e=>resize.observe(e));schedule()}
    const mutations=new MutationObserver(changes=>{
      if(changes.some(c=>c.type==='childList'||c.attributeName?.startsWith('data-scene-')))observe();else schedule()
    })
    mutations.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','open','class','style','data-scene-region','data-scene-key']})
    root.addEventListener('scroll',schedule,true)
    const reduced=matchMedia('(prefers-reduced-motion: reduce)'),contrast=matchMedia('(prefers-contrast: more)'),forced=matchMedia('(forced-colors: active)')
    const motion=()=>{
      if(!available)return
      const enabled=latest.current.visible&&document.visibilityState!=='hidden'&&!reduced.matches&&!contrast.matches&&!forced.matches
      renderer.setMotion(enabled,latest.current.videoActive?15:24)
      canvas.dataset.sceneMotion=enabled?'running':latest.current.visible?'still':'paused';canvas.dataset.sceneFps=String(latest.current.videoActive?15:24)
      if(latest.current.visible)schedule()
    }
    const lost=(event:Event)=>{event.preventDefault();available=false;clearTimeout(pending);renderer.contextLost();delete root.dataset.inkSceneReady;canvas.dataset.sceneMotion='fallback'}
    const restored=()=>setGeneration(value=>value+1)
    canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored)
    for(const query of [reduced,contrast,forced])query.addEventListener('change',motion)
    document.addEventListener('visibilitychange',motion)
    refreshRef.current=()=>{observe();motion()};observe();measure();motion()
    return()=>{
      clearTimeout(pending);resize.disconnect();mutations.disconnect();root.removeEventListener('scroll',schedule,true)
      for(const query of [reduced,contrast,forced])query.removeEventListener('change',motion)
      document.removeEventListener('visibilitychange',motion);delete root.dataset.inkSceneReady
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored)
      renderer.dispose();refreshRef.current=()=>{}
    }
  },[tone,generation])
  useEffect(()=>{refreshRef.current()},[visible,videoActive,layoutKey])
  return <canvas ref={canvasRef} className="ink-landscape" aria-hidden="true" data-visible={visible}/>
}

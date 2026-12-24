import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import type {ThemeEntranceProps,ThemeSceneProps} from '../types'
import palette from './scene.json'
const nightForest=new URL('./assets/forest.svg',import.meta.url).href
const dayForest=new URL('./assets/forest-day.svg',import.meta.url).href
// The prelude mounts before package activation; its geometry travels with it.
const geometry=`
.app-shell:has(>.firefly-host){position:relative;isolation:isolate}
.app-shell>.firefly-host{position:absolute;inset:0;pointer-events:none;contain:strict;z-index:0;background:var(--forest-ground)}
.app-shell>.firefly-host[data-cover="true"]{z-index:0;background:var(--forest-night)}
.app-shell:has(>.firefly-host)>:is(.topbar,.body,.app-footer){position:relative;z-index:1}
.firefly-host>img,.firefly-host>canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.firefly-host>img{z-index:0;object-fit:cover;object-position:center;filter:saturate(.78) contrast(1.01);opacity:var(--forest-image-opacity)}
.firefly-host::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(180deg,rgb(0 9 4 / .12),transparent 42%,rgb(0 10 5 / .24)),radial-gradient(ellipse at 50% 42%,transparent 34%,rgb(0 7 3 / .16) 100%)}
.firefly-host>canvas{z-index:2}
.app-shell.theme-dark .firefly-host>img{filter:saturate(1.08) contrast(1.03)}
.app-shell.theme-dark .firefly-host::after{background:linear-gradient(180deg,rgb(0 9 4 / .03),transparent 54%,rgb(0 10 5 / .07)),radial-gradient(ellipse at 50% 42%,transparent 46%,rgb(0 7 3 / .04) 100%)}
.app-shell.theme-light .firefly-host>img{filter:saturate(1.18) contrast(1.06)}
.app-shell.theme-light .firefly-host::after{background:linear-gradient(180deg,rgb(255 255 255 / 0),transparent 64%,rgb(30 84 39 / .01)),radial-gradient(ellipse at 50% 42%,transparent 56%,rgb(24 76 39 / .01) 100%)}
.firefly-host[data-cover="true"]>img{opacity:.82}
.firefly-host[data-phase="reveal"]{animation:forest-handoff .7s ease-out both}
@keyframes forest-handoff{from{opacity:1}to{opacity:0}}
@media(prefers-contrast:more),(forced-colors:active){.firefly-host{display:none}}
`
const random=(n:number)=>{const x=Math.sin(n*12.9898)*43758.5453;return x-Math.floor(x)}
const flies=Array.from({length:120},(_,i)=>({x:random(i+3),y:.1+random(i+41)*.8,
 radius:.6+random(i+79)*1.1,phase:random(i+117)*Math.PI*2,speed:.35+random(i+163)*.45,
 drift:4+random(i+211)*12,arrival:random(i+257)*.6}))
const duration=2800
export function FireflyForestScene(props:ThemeSceneProps|ThemeEntranceProps){
 const scene='layoutKey' in props?props:null,prelude=scene===null,resizing=Boolean(scene?.resizing)
 const [cover,setCover]=useState(prelude),canvasRef=useRef<HTMLCanvasElement>(null)
 const latest=useRef(props),started=useRef<number|null>(null),signalled=useRef(false),prevResizing=useRef(resizing)
 const refresh=useRef<()=>void>(()=>{}),resizeNow=useRef<()=>void>(()=>{}),entryKey=scene?.entrance?.key
 latest.current=props
 const colors=palette[props.tone]
 const finish=(skip=false)=>{
  if(signalled.current)return
  signalled.current=true
  const state=latest.current
  if('complete' in state)state.complete(skip)
  else {setCover(false);state.entrance?.complete()}
 }
 useLayoutEffect(()=>{
  signalled.current=false
  if(prelude){started.current=performance.now();setCover(true)}
  else setCover(entryKey!==undefined)
  // A failed canvas or suspended RAF must not strand a theme switch.
  const timer=window.setTimeout(()=>finish(prelude),prelude?duration+1000:750)
  refresh.current()
  return()=>window.clearTimeout(timer)
 },[prelude,entryKey])
 useEffect(()=>{
  const canvas=canvasRef.current,host=canvas?.parentElement
  if(!canvas||!host)return
  const ctx=canvas.getContext('2d')
  if(!ctx){finish(true);return}
  const preferences=['(prefers-reduced-motion: reduce)','(prefers-contrast: more)','(forced-colors: active)'].map(q=>matchMedia(q))
  let frame=0,last=0,disposed=false
  const isResizing=()=>'resizing' in latest.current&&Boolean(latest.current.resizing)
  const allowed=()=>latest.current.visible&&!isResizing()&&document.visibilityState!=='hidden'&&!preferences.some(q=>q.matches)
  const draw=(now:number)=>{
   frame=0
   if(disposed)return
   const state=latest.current,isPrelude='complete' in state
   if('resizing' in state&&state.resizing){canvas.dataset.sceneMotion='paused';return}
   const animated=allowed()
   // Schedule before throttling: skipping a frame must not stop the loop.
   if(animated)frame=requestAnimationFrame(draw)
   const fps='videoActive' in state&&state.videoActive?15:30
   if(animated&&now-last<1000/fps)return
   last=now
   const w=host.clientWidth,h=host.clientHeight,p=palette[state.tone]
   const progress=isPrelude?Math.min(1,(now-(started.current??now))/duration):1
   ctx.clearRect(0,0,w,h)
   if(!state.visible||preferences.slice(1).some(q=>q.matches)){finish(true);return}
   if(isPrelude){ctx.fillStyle=p.night;ctx.globalAlpha=1-progress;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1}
   const time=animated?now/1000:0
   if(state.tone!=='light') for(const [i,fly] of flies.entries()){
    if(!isPrelude&&i>47)break
    const arrival=isPrelude?Math.max(0,Math.min(1,(progress-fly.arrival)*3)):1
    const pulse=.15+.85*Math.pow(.5+.5*Math.sin(time*fly.speed+fly.phase),2)
    const strength=arrival*pulse*(isPrelude?.85:.5)
    if(strength<.015)continue
    const x=fly.x*w+Math.sin(time*fly.speed+fly.phase)*fly.drift,y=fly.y*h+Math.cos(time*fly.speed*.6+fly.phase)*fly.drift,r=fly.radius
    const ground=Math.max(0,Math.min(1,(y/h-.48)*2.2))
    ctx.globalCompositeOperation='screen'
    const environment=ctx.createRadialGradient(x,y,0,x,y,r*(18+ground*22))
    environment.addColorStop(0,`rgba(167,205,116,${strength*(.1+ground*.15)})`)
    environment.addColorStop(.3,`rgba(103,163,117,${strength*(.06+ground*.08)})`)
    environment.addColorStop(1,'transparent')
    ctx.globalAlpha=1;ctx.fillStyle=environment;ctx.fillRect(x-r*40,y-r*40,r*80,r*80)
    const glow=ctx.createRadialGradient(x,y,0,x,y,r*(10+ground*5))
    glow.addColorStop(0,p.core);glow.addColorStop(.15,p.glow);glow.addColorStop(1,'transparent')
    ctx.globalAlpha=strength;ctx.fillStyle=glow;ctx.fillRect(x-r*12,y-r*12,r*24,r*24)
    ctx.globalCompositeOperation='source-over';ctx.globalAlpha=Math.min(1,strength+.12);ctx.fillStyle=p.core;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
   }
   ctx.globalAlpha=1
   if(isPrelude&&(progress>=1||!animated))finish(!animated)
   canvas.dataset.sceneMotion=animated?'running':'still'
  }
  const update=()=>{cancelAnimationFrame(frame);last=0;draw(performance.now())}
  const resize=(force=false)=>{
   if(!force&&isResizing())return
   const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),ratio=Math.min(devicePixelRatio||1,1.5,Math.sqrt(1500000/(w*h)))
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);update()
  }
  refresh.current=update
  resizeNow.current=()=>resize(true)
  const observer=new ResizeObserver(()=>resize());observer.observe(host);resize()
  preferences.forEach(q=>q.addEventListener('change',update));document.addEventListener('visibilitychange',update)
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();preferences.forEach(q=>q.removeEventListener('change',update));document.removeEventListener('visibilitychange',update);refresh.current=()=>{};resizeNow.current=()=>{}}
 },[])
 useLayoutEffect(()=>{
  const was=prevResizing.current
  prevResizing.current=resizing
  if(resizing){refresh.current();return}
  if(was)resizeNow.current()
 },[resizing])
 useEffect(()=>{refresh.current()},[props.visible,props.tone,scene?.videoActive,prelude])
 const style={'--forest-image-opacity':colors.imageOpacity,'--forest-ground':colors.ground,'--forest-night':colors.night} as CSSProperties
  return <div className="firefly-host" data-cover={cover} data-phase={!prelude&&cover?'reveal':prelude?'entry':'ambient'} style={style} aria-hidden="true">
  <style>{geometry}</style><img src={props.tone==='light'?dayForest:nightForest} alt="" draggable={false}/><canvas ref={canvasRef}/>
  </div>
}
FireflyForestScene.Entrance=FireflyForestScene

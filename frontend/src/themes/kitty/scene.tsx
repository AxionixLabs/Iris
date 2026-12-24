import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import type {ThemeEntranceProps,ThemeSceneComponent,ThemeSceneProps,ThemeTone} from '../types'
import {placeKitties,type KittyPlacement,type KittyRect} from './renderer'

const protectedGeometry='[data-scene-region="chrome"],[data-scene-region="toolbar"],[data-scene-region="media"],[data-scene-region="overlay"],[data-scene-decoration="none"],button,input,select,textarea,a,[role="button"],[role="listbox"],img,video,canvas,svg'
const observedGeometry='[data-scene-region],[data-scene-decoration],[data-control],button,input,select,textarea,img,video'

type PawPrint={id:number;left:number;top:number;angle:number}

function SittingCat(){
  return <g className="kitty-pose kitty-sitting">
    <g className="kitty-alert-tail"><path className="kitty-tail-outline" d="M108 143c28 5 45-10 40-25-3-10-17-11-19-2-2 6 5 9 8 5"/><path className="kitty-tail-fill" d="M108 143c28 5 45-10 40-25-3-10-17-11-19-2-2 6 5 9 8 5"/></g>
    <path className="kitty-fur" d="M70 94c-6 12-17 30-15 43 2 14 17 18 34 18 19 0 34-5 35-18 1-13-10-32-16-43Z"/>
    <ellipse className="kitty-cream" cx="89" cy="123" rx="20" ry="25"/>
    <path className="kitty-stripe-line" d="m59 124 8 3m-8 4 8 2m47-8-7 3m8 4-8 2"/>
    <path className="kitty-fur" d="m58 61-4-29c0-4 3-5 6-2l21 16c7-1 14-1 21 1l19-16c3-2 6-1 5 3l-6 29c5 7 6 17 2 25-6 12-18 17-32 17-15 0-28-6-34-17-5-9-3-19 2-27Z"/>
    <path className="kitty-ear" d="m60 38 14 12-12 6Zm59 1-12 12 10 6Z"/>
    <ellipse className="kitty-cream" cx="90" cy="88" rx="24" ry="15"/>
    <path className="kitty-stripe-line" d="m86 48 1 9m9-9-1 9"/>
    <g className="kitty-alert-eyes"><ellipse cx="76" cy="75" rx="3.6" ry="5"/><ellipse cx="103" cy="75" rx="3.6" ry="5"/><circle className="kitty-cream" cx="75" cy="73" r="1.2"/><circle className="kitty-cream" cx="102" cy="73" r="1.2"/></g>
    <ellipse className="kitty-blush" cx="65" cy="84" rx="5" ry="2.5"/><ellipse className="kitty-blush" cx="115" cy="84" rx="5" ry="2.5"/>
    <path className="kitty-face" d="m87 84 3 3 3-3m-3 4c0 5-5 6-7 3m7-3c0 5 5 6 7 3m-41-9 10 2m-8 5 8-2m59-5-10 2m8 5-8-2"/>
    <path className="kitty-fur" d="M76 117v28m26-28v28"/>
    <path className="kitty-cream kitty-paws" d="M67 149c0-9 21-9 21 0 0 8-21 8-21 0Zm24 0c0-9 21-9 21 0 0 8-21 8-21 0Z"/>
    <path className="kitty-face" d="m75 148v4m6-4v4m17-4v4m6-4v4"/>
  </g>
}

function StretchingCat(){
  return <g className="kitty-pose kitty-stretching">
    <g className="kitty-stretch-tail"><path className="kitty-tail-outline" d="M148 110c21-8 24-31 11-38-10-5-17 5-12 12"/><path className="kitty-tail-fill" d="M148 110c21-8 24-31 11-38-10-5-17 5-12 12"/></g>
    <g transform="rotate(-13 148 152) scale(1.04 .93)">
      <ellipse className="kitty-fur" cx="108" cy="124" rx="45" ry="29"/>
      <path className="kitty-stripe" d="M100 96c-3 10-2 16 4 17 6 0 4-10 4-17m11 1c-2 9 0 13 5 12 4-1 4-5 3-9"/>
      <path className="kitty-fur" d="m31 111-1-29c0-4 3-5 6-2l18 16c9-2 16-1 22 2l17-13c3-3 6-1 5 3l-6 28c5 20-9 34-31 34-26 0-40-17-30-39Z"/>
      <path className="kitty-ear" d="m36 89 11 10-11 5Zm54 3-11 10 8 5Z"/>
      <ellipse className="kitty-cream" cx="61" cy="132" rx="25" ry="15"/>
      <path className="kitty-stripe-line" d="m55 99 1 9m9-10-1 9m-37 16 8 2m-8 7 8-2"/>
      <path className="kitty-sleep" d="M40 122q6 5 12-1m17 0q6 5 12-1"/>
      <ellipse className="kitty-blush" cx="38" cy="130" rx="5" ry="2.5"/><ellipse className="kitty-blush" cx="84" cy="130" rx="5" ry="2.5"/>
      <path className="kitty-face" d="m58 130 3 2 3-2m-3 3c0 5-5 5-6 2m6-2c0 5 5 5 6 2m-39-4 9 1m-8 6 9-2m57-6-9 1m8 6-9-2"/>
    </g>
    <path className="kitty-fur" d="M60 152c-14 2-31 7-37 10-5 3-4 8 2 8 11 1 31-5 38-9 5-3 4-8-3-9Z"/>
    <ellipse className="kitty-cream kitty-paws" cx="19" cy="158" rx="7.5" ry="5" transform="rotate(-4 19 158)"/>
    <path className="kitty-fur" d="M64 167c-13 2-27 7-33 10-5 3-4 8 2 8 10 1 28-5 35-9 5-3 4-8-4-9Z"/>
    <ellipse className="kitty-cream kitty-paws" cx="24" cy="173" rx="6.5" ry="4.5" transform="rotate(-2 24 173)"/>
  </g>
}

function Cat({nest}:{nest:boolean}){
  return <svg viewBox={nest?'0 0 180 202':'0 65 180 106'} focusable="false" aria-hidden="true">
    {nest&&<g className="kitty-paw-trail">
      <g transform="translate(113 20) rotate(23)"><ellipse cx="0" cy="9" rx="6" ry="5"/><ellipse cx="-7" cy="0" rx="2.8" ry="3.5"/><ellipse cx="0" cy="-3" rx="2.8" ry="3.5"/><ellipse cx="7" cy="0" rx="2.8" ry="3.5"/></g>
      <g transform="translate(75 43) rotate(-20)"><ellipse cx="0" cy="9" rx="6" ry="5"/><ellipse cx="-7" cy="0" rx="2.8" ry="3.5"/><ellipse cx="0" cy="-3" rx="2.8" ry="3.5"/><ellipse cx="7" cy="0" rx="2.8" ry="3.5"/></g>
    </g>}
    <g className="kitty-cushion"><path d="M18 142c10-14 132-15 145 0 7 8 1 24-8 28-21 8-110 9-132-1-10-5-13-18-5-27Z"/><path className="kitty-seam" d="M23 154c28 13 104 13 132 0"/></g>
    <g className="kitty-cat kitty-pose kitty-resting">
      <ellipse className="kitty-fur" cx="108" cy="124" rx="45" ry="29"/>
      <path className="kitty-stripe" d="M100 96c-3 10-2 16 4 17 6 0 4-10 4-17m11 1c-2 9 0 13 5 12 4-1 4-5 3-9"/>
      <g className="kitty-tail"><path className="kitty-tail-outline" d="M142 131c31-10 28-33 15-34-11-1-13 12-7 15"/><path className="kitty-tail-fill" d="M142 131c31-10 28-33 15-34-11-1-13 12-7 15"/></g>
      <path className="kitty-fur" d="m31 111-1-29c0-4 3-5 6-2l18 16c9-2 16-1 22 2l17-13c3-3 6-1 5 3l-6 28c5 20-9 34-31 34-26 0-40-17-30-39Z"/>
      <path className="kitty-ear" d="m36 89 11 10-11 5Zm54 3-11 10 8 5Z"/>
      <ellipse className="kitty-cream" cx="61" cy="132" rx="25" ry="15"/>
      <path className="kitty-stripe-line" d="m55 99 1 9m9-10-1 9m-37 16 8 2m-8 7 8-2"/>
      <g className="kitty-eyes"><ellipse cx="46" cy="121" rx="2.4" ry="3"/><ellipse cx="75" cy="121" rx="2.4" ry="3"/></g>
      <path className="kitty-sleep" d="M40 122q6 5 12-1m17 0q6 5 12-1"/>
      <ellipse className="kitty-blush" cx="38" cy="130" rx="5" ry="2.5"/><ellipse className="kitty-blush" cx="84" cy="130" rx="5" ry="2.5"/>
      <path className="kitty-face" d="m58 130 3 2 3-2m-3 3c0 5-5 5-6 2m6-2c0 5 5 5 6 2m-39-4 9 1m-8 6 9-2m57-6-9 1m8 6-9-2"/>
      <path className="kitty-cream kitty-paws" d="M45 145c0-8 17-9 20-1 6-9 22-6 22 2 0 5-13 8-21 3-10 5-21 2-21-4Zm58-2c1-7 23-8 25 1 0 8-25 8-25-1Z"/>
      <path className="kitty-face" d="m54 145 1 3m21-4v3m36-3v3"/>
    </g>
    {nest&&<SittingCat/>}
    {nest&&<StretchingCat/>}
  </svg>
}

// 从别的主题切到猫咪小窝：三下爪印按完，奶油从最后一下的位置漫开；
// 前奏结束时整窗已经是奶油色，再由 KittyHandoff 把这层奶油淡掉，露出已经挂载好的新主题。
const entranceDuration=400
const handoffDuration=300
type EntrancePalette={flood:string;pad:string;toe:string}
const entrancePalettes:Record<ThemeTone,EntrancePalette>={
  light:{flood:'#fdf3e6',pad:'#e08d78',toe:'rgb(224 141 120 / .52)'},
  dark:{flood:'#201e1c',pad:'#c97f6c',toe:'rgb(201 127 108 / .5)'},
}
const entrancePrints=[{x:26,y:66,angle:-16,delay:0},{x:52,y:48,angle:11,delay:70},{x:78,y:26,angle:-7,delay:140}]
// 前奏在旧主题仍在渲染时播放，包内样式此时还没生效，所以入场样式随组件一起注入。
const entranceCss=`
@property --kitty-flood-radius{syntax:'<length>';inherits:false;initial-value:0px}
.kitty-entrance,.kitty-handoff{position:fixed;inset:0;z-index:9000;pointer-events:none;contain:strict;overflow:clip}
.kitty-entrance-print,.kitty-handoff-print{position:absolute;z-index:2;width:26vmin;height:26vmin;transform:translate(-50%,-50%) rotate(var(--kitty-print-angle,0deg))}
.kitty-entrance-print svg,.kitty-handoff-print svg{display:block;width:100%;height:100%;overflow:visible}
.kitty-entrance-print svg{opacity:0;transform:scale(.6);transform-origin:50% 50%;animation:kitty-entrance-print .2s cubic-bezier(.2,.85,.3,1.2) var(--kitty-print-delay,0ms) both}
.kitty-entrance-print svg path,.kitty-handoff-print svg path{fill:var(--kitty-entrance-pad)}
.kitty-entrance-print svg ellipse,.kitty-handoff-print svg ellipse{fill:var(--kitty-entrance-toe)}
.kitty-entrance-flood{position:absolute;inset:0;z-index:1;background:var(--kitty-entrance-flood);--kitty-flood-radius:0px;clip-path:circle(var(--kitty-flood-radius) at 78% 26%);animation:kitty-entrance-flood .22s cubic-bezier(.45,0,.55,1) 180ms both}
.kitty-handoff{background:var(--kitty-entrance-flood);animation:kitty-handoff .3s ease-out both}
@keyframes kitty-entrance-print{0%{opacity:0;transform:scale(.6)}60%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}
@keyframes kitty-entrance-flood{from{--kitty-flood-radius:0px}to{--kitty-flood-radius:150vmax}}
@keyframes kitty-handoff{0%{opacity:1}100%{opacity:0}}
`
function paletteStyle(palette:EntrancePalette):CSSProperties{
  // 外壳里有一条 `.app-shell:not(.dialog-shell) > *` 的 relative/z-index 规则比类选择器更强，
  // 所以整窗定位用行内样式钉住，其余交给随组件注入的样式表。
  const style:CSSProperties={position:'fixed',inset:0,zIndex:9000,pointerEvents:'none'}
  const custom=style as Record<string,string>
  custom['--kitty-entrance-flood']=palette.flood
  custom['--kitty-entrance-pad']=palette.pad
  custom['--kitty-entrance-toe']=palette.toe
  return style
}
function printStyle(print:{x:number;y:number;angle:number;delay?:number}):CSSProperties{
  const style:CSSProperties={left:`${print.x}%`,top:`${print.y}%`}
  const custom=style as Record<string,string>
  custom['--kitty-print-angle']=`${print.angle}deg`
  if(print.delay!==undefined)custom['--kitty-print-delay']=`${print.delay}ms`
  return style
}
function EntrancePaw(){
  return <svg viewBox="0 0 64 64" focusable="false" aria-hidden="true">
    <ellipse cx="11" cy="26" rx="6.2" ry="8.2" transform="rotate(-26 11 26)"/>
    <ellipse cx="24" cy="16" rx="5.8" ry="8"/>
    <ellipse cx="40" cy="16" rx="5.8" ry="8"/>
    <ellipse cx="53" cy="26" rx="6.2" ry="8.2" transform="rotate(26 53 26)"/>
    <path d="M32 31c10.6 0 19 8.7 19 17.5 0 7.6-8.5 10.6-19 10.6s-19-3-19-10.6C13 39.7 21.4 31 32 31Z"/>
  </svg>
}
function KittyEntrance({tone,visible,complete}:ThemeEntranceProps){
  const settled=useRef(false)
  const palette=entrancePalettes[tone]??entrancePalettes.light
  const finish=(skip:boolean)=>{if(settled.current)return;settled.current=true;complete(skip)}
  useLayoutEffect(()=>{
    settled.current=false
    // 弱动效、高对比和强制配色下直接跳过，避免整段过渡变成闪烁。
    const blocked=['(prefers-reduced-motion: reduce)','(prefers-contrast: more)','(forced-colors: active)'].some(query=>matchMedia(query).matches)
    if(blocked||!visible){finish(true);return}
    const timer=window.setTimeout(()=>finish(false),entranceDuration)
    return()=>window.clearTimeout(timer)
  },[])
  if(!visible)return null
  return <div className="kitty-entrance" aria-hidden="true" style={paletteStyle(palette)}>
    <style>{entranceCss}</style>
    {entrancePrints.map(print=><span className="kitty-entrance-print" key={print.delay} style={printStyle(print)}><EntrancePaw/></span>)}
    <span className="kitty-entrance-flood"/>
  </div>
}
function KittyHandoff({tone,entrance}:{tone:ThemeTone;entrance?:{key:number;complete:()=>void}}){
  const complete=entrance?.complete
  const key=entrance?.key
  useEffect(()=>{
    if(!complete)return
    const timer=window.setTimeout(()=>complete(),handoffDuration+60)
    return()=>window.clearTimeout(timer)
  },[key])
  if(!entrance)return null
  const palette=entrancePalettes[tone]??entrancePalettes.light
  return <div className="kitty-handoff" aria-hidden="true" style={paletteStyle(palette)}>
    <style>{entranceCss}</style>
    {entrancePrints.map(print=><span className="kitty-handoff-print" key={print.delay} style={printStyle(print)}><EntrancePaw/></span>)}
  </div>
}

function KittySceneBase({visible,videoActive,layoutKey,tone,resizing=false,entrance}:ThemeSceneProps){
  const sceneRef=useRef<HTMLDivElement>(null)
  const refreshRef=useRef<()=>void>(()=>{})
  const resetInteractionRef=useRef<()=>void>(()=>{})
  const latest=useRef({visible,videoActive,resizing})
  latest.current={visible,videoActive,resizing}
  const [placements,setPlacements]=useState<KittyPlacement[]>([])
  const placementsRef=useRef<KittyPlacement[]>([])
  placementsRef.current=placements
  const [motion,setMotion]=useState(false)
  const [pose,setPose]=useState<'resting'|'sitting'|'stretching'>('resting')
  const [pawPrints,setPawPrints]=useState<PawPrint[]>([])
  useEffect(()=>{
    const scene=sceneRef.current,root=scene?.parentElement
    if(!scene||!root)return
    let idleTimer=0,stretchTimer=0,dwellTimer=0,lastMovement=0,awake=false,armed=true,sequence=0
    let lastPoint:{left:number;top:number}|null=null
    let prints:PawPrint[]=[]
    const timers=new Map<number,number>()
    const contrast=matchMedia('(prefers-contrast: more)'),forced=matchMedia('(forced-colors: active)')
    const allowed=(target:EventTarget|null)=>latest.current.visible&&!latest.current.resizing&&document.visibilityState!=='hidden'&&!contrast.matches&&!forced.matches&&
      target instanceof Element&&!target.closest('[data-scene-region="overlay"],[role="dialog"],.dialog-shell,.screenshot-overlay')
    const reset=()=>{
      window.clearTimeout(idleTimer);window.clearTimeout(stretchTimer);window.clearTimeout(dwellTimer);idleTimer=0;stretchTimer=0;dwellTimer=0;awake=false;armed=true;lastPoint=null
      for(const timer of timers.values())window.clearTimeout(timer)
      timers.clear();prints=[];setPose('resting');setPawPrints([])
    }
    const rest=()=>{
      const remaining=3000-(performance.now()-lastMovement)
      if(remaining>0){idleTimer=window.setTimeout(rest,remaining);return}
      idleTimer=0;awake=false;setPose('resting')
    }
    const nearCat=(clientX:number,clientY:number)=>{
      const bounds=scene.getBoundingClientRect()
      if(!bounds.width||!bounds.height)return false
      const scaleX=scene.clientWidth/bounds.width,scaleY=scene.clientHeight/bounds.height
      const pointX=(clientX-bounds.left)*scaleX,pointY=(clientY-bounds.top)*scaleY
      return placementsRef.current.some(placement=>{
        if(placement.kind!=='nest')return false
        const dx=Math.max(placement.left-pointX,0,pointX-(placement.left+placement.width))
        const dy=Math.max(placement.top-pointY,0,pointY-(placement.top+placement.height))
        return Math.hypot(dx,dy)<=130
      })
    }
    const stretch=()=>{
      setPose('stretching')
      window.clearTimeout(stretchTimer)
      stretchTimer=window.setTimeout(()=>{stretchTimer=0;setPose(awake?'sitting':'resting')},1500)
    }
    const move=(event:PointerEvent)=>{
      if(event.pointerType!=='mouse'||!allowed(event.target))return
      if(lastPoint?.left===event.clientX&&lastPoint.top===event.clientY)return
      lastPoint={left:event.clientX,top:event.clientY}
      if(!nearCat(event.clientX,event.clientY)){
        if(dwellTimer){window.clearTimeout(dwellTimer);dwellTimer=0}
        armed=true
        return
      }
      lastMovement=performance.now()
      if(!awake){awake=true;setPose('sitting')}
      if(!idleTimer)idleTimer=window.setTimeout(rest,3000)
      if(armed&&!dwellTimer)dwellTimer=window.setTimeout(()=>{dwellTimer=0;armed=false;stretch()},1100)
    }
    const click=(event:MouseEvent)=>{
      if(event.button!==0||event.detail===0||!allowed(event.target))return
      if(event instanceof PointerEvent&&event.pointerType&&event.pointerType!=='mouse')return
      const bounds=scene.getBoundingClientRect()
      if(!bounds.width||!bounds.height)return
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)return
      const pointX=(event.clientX-bounds.left)*scene.clientWidth/bounds.width
      const pointY=(event.clientY-bounds.top)*scene.clientHeight/bounds.height
      const nest=placementsRef.current.find(placement=>placement.kind==='nest')
      const onCat=!!nest&&pointX>=nest.left-6&&pointX<=nest.left+nest.width+6&&pointY>=nest.top&&pointY<=nest.top+nest.height
      if(onCat)return
      const id=++sequence
      const print={id,left:pointX,top:pointY,angle:id%2? -14:14}
      if(prints.length>=8){const oldest=prints.shift()!;window.clearTimeout(timers.get(oldest.id));timers.delete(oldest.id)}
      prints=[...prints,print];setPawPrints(prints)
      timers.set(id,window.setTimeout(()=>{timers.delete(id);prints=prints.filter(item=>item.id!==id);setPawPrints(prints)},1600))
    }
    const visibility=()=>{if(document.visibilityState==='hidden')reset()}
    const preference=()=>{if(contrast.matches||forced.matches)reset()}
    resetInteractionRef.current=reset
    root.addEventListener('pointermove',move,{capture:true,passive:true})
    root.addEventListener('click',click,{capture:true,passive:true})
    window.addEventListener('blur',reset)
    document.addEventListener('visibilitychange',visibility)
    contrast.addEventListener('change',preference);forced.addEventListener('change',preference)
    return()=>{
      window.clearTimeout(idleTimer);window.clearTimeout(stretchTimer);for(const timer of timers.values())window.clearTimeout(timer)
      root.removeEventListener('pointermove',move,true);root.removeEventListener('click',click,true)
      window.removeEventListener('blur',reset);document.removeEventListener('visibilitychange',visibility)
      contrast.removeEventListener('change',preference);forced.removeEventListener('change',preference)
      resetInteractionRef.current=()=>{}
    }
  },[])
  useEffect(()=>{
    const scene=sceneRef.current,root=scene?.parentElement
    if(!scene||!root)return
    let frame=0,guards:KittyRect[]|null=null,textTimer=0
    const measure=()=>{
      frame=0
      if(!latest.current.visible||latest.current.resizing||!scene.isConnected)return
      const bounds=scene.getBoundingClientRect()
      if(!bounds.width||!bounds.height)return
      const scaleX=scene.clientWidth/bounds.width,scaleY=scene.clientHeight/bounds.height
      const rectangle=(rect:DOMRect):KittyRect=>({left:(rect.left-bounds.left)*scaleX,top:(rect.top-bounds.top)*scaleY,width:rect.width*scaleX,height:rect.height*scaleY})
      const shown=(element:Element)=>{
        const rect=element.getBoundingClientRect()
        return rect.width>0&&rect.height>0&&rect.bottom>bounds.top&&rect.top<bounds.bottom&&getComputedStyle(element).visibility!=='hidden'
      }
      const hard=[protectedGeometry,'[data-scene-region="media"]'].join(',')
      const collect=(selector:string,skipMedia:boolean)=>{
        const list:KittyRect[]=Array.from(document.querySelectorAll(selector))
          .filter(element=>!scene.contains(element)&&(root.contains(element)||!!element.closest('[data-scene-region="overlay"]'))&&shown(element)&&!(skipMedia&&element.closest('[data-scene-region="media"]')))
          .map(element=>rectangle(element.getBoundingClientRect()))
        const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
        const range=document.createRange()
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          const parent=node.parentElement
          if(!parent||parent.closest('svg,script,style,textarea,select')||!shown(parent))continue
          if(skipMedia&&parent.closest('[data-scene-region="media"]'))continue
          range.selectNodeContents(node)
          for(const rect of range.getClientRects())if(rect.width&&rect.height)list.push(rectangle(rect))
        }
        return list
      }
      const main=root.querySelector('main')
      const viewport=main?rectangle(main.getBoundingClientRect()):{left:0,top:0,width:0,height:0}
      const sidebar=root.querySelector('[data-scene-key="window-sidebar"]')?.closest('aside')
      if(!guards)guards=collect(hard,false)
      const floorGuards=collect(hard,true)
      const panels=Array.from(root.querySelectorAll<HTMLElement>('main [data-scene-region="panel"][data-scene-decoration="edge"]'))
        .filter(element=>!!element.dataset.sceneKey&&shown(element)&&!element.parentElement?.closest('[data-scene-region="panel"]'))
        .map(element=>({...rectangle(element.getBoundingClientRect()),key:element.dataset.sceneKey!}))
      const next=placeKitties(sidebar&&shown(sidebar)?rectangle(sidebar.getBoundingClientRect()):null,panels,guards,viewport,floorGuards)
      setPlacements(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next)
    }
    const schedule=()=>{if(!frame&&!latest.current.resizing)frame=requestAnimationFrame(measure)}
    const invalidate=()=>{if(latest.current.resizing)return;guards=null;schedule()}
    const resize=new ResizeObserver(invalidate)
    const observe=()=>{
      resize.disconnect();resize.observe(root)
      root.querySelectorAll(observedGeometry).forEach(element=>{if(!scene.contains(element))resize.observe(element)})
      invalidate()
    }
    const mutations=new MutationObserver(changes=>{
      if(changes.every(change=>scene.contains(change.target)))return
      if(changes.some(change=>change.type==='childList')){observe();return}
      if(changes.some(change=>change.type==='attributes')){invalidate();return}
      window.clearTimeout(textTimer)
      textTimer=window.setTimeout(invalidate,250)
    })
    mutations.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden','open','data-scene-region','data-scene-decoration']})
    const reduced=matchMedia('(prefers-reduced-motion: reduce)'),contrast=matchMedia('(prefers-contrast: more)'),forced=matchMedia('(forced-colors: active)')
    const update=()=>{
      setMotion(latest.current.visible&&!latest.current.resizing&&!latest.current.videoActive&&document.visibilityState!=='hidden'&&!reduced.matches&&!contrast.matches&&!forced.matches)
      if(!latest.current.resizing)schedule()
    }
    refreshRef.current=update
    for(const preference of [reduced,contrast,forced])preference.addEventListener('change',update)
    document.addEventListener('visibilitychange',update)
    root.addEventListener('scroll',invalidate,true)
    observe();update()
    return()=>{
      cancelAnimationFrame(frame);window.clearTimeout(textTimer);resize.disconnect();mutations.disconnect()
      for(const preference of [reduced,contrast,forced])preference.removeEventListener('change',update)
      document.removeEventListener('visibilitychange',update);root.removeEventListener('scroll',invalidate,true)
      refreshRef.current=()=>{}
    }
  },[])
  useEffect(()=>{refreshRef.current()},[visible,resizing,videoActive,layoutKey])
  useEffect(()=>{if(!visible)resetInteractionRef.current()},[visible])
  return <>
    <div ref={sceneRef} className="kitty-scene" aria-hidden="true" data-visible={visible} data-scene-motion={motion?'running':'still'}>
      {placements.map(placement=><div className={`kitty-decoration kitty-${placement.kind}`} key={placement.key}
        data-pose={placement.kind==='nest'?pose:'resting'}
        style={{left:placement.left,top:placement.top,width:placement.width,height:placement.height}}><Cat nest={placement.kind==='nest'}/></div>)}
      {pawPrints.map(print=><div key={print.id} className="kitty-click-mark" style={{left:print.left,top:print.top,transform:`translate(-50%,-50%) rotate(${print.angle}deg)`}}>
        <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><ellipse cx="6" cy="12" rx="3.3" ry="4.4" transform="rotate(-24 6 12)"/><ellipse cx="12.5" cy="7" rx="3.1" ry="4.3"/><ellipse cx="20" cy="7" rx="3.1" ry="4.3"/><ellipse cx="26" cy="12" rx="3.3" ry="4.4" transform="rotate(24 26 12)"/><path d="M7 24c0-4 4-9 9-9s9 5 9 9c0 4-5 5-9 3-4 2-9 1-9-3Z"/></svg>
      </div>)}
    </div>
    <KittyHandoff tone={tone} entrance={entrance}/>
  </>
}

export const KittyScene:ThemeSceneComponent=Object.assign(KittySceneBase,{Entrance:KittyEntrance})

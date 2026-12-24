/**
 * 暹罗猫（Siamese Cat）2D Canvas 互动场景与主题切换入场动画。
 * - 入场前奏（SiameseCatScene.Entrance）：猫咪从窗口右侧奔跑至常规睡觉位置并蜷身睡下，
 *   随后以睡下位置为圆心荡开层叠水波纹完成主题底纸切换；
 * - 主场景（SiameseCatScene）：无缝承接睡姿并由水波纹揭开新主题界面，
 *   支持悬停蹭鼠标、点击抚摸/打断睡觉、老鼠追逐、小鸟掉落事件与侧边栏猫粮碗互动。
 */
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {createEmptyOutfit,type AccessorySlot,type CatOutfit} from './decoration-atlas'
import {SIAMESE_SEASONS,siameseSeasonPalettes,type SiameseSeason} from './palette'
import {createSiameseRenderer,createSiameseRevealRenderer,type SiameseCarryUpdate,type SiameseCursorMode,type SiameseItemAnchor,type SiameseLayout,type SiamesePetTarget,type SiameseRect,type SiameseRestSpot,type SiameseWornAccessory} from './renderer'
import type {ThemeEntranceProps,ThemeSceneComponent,ThemeSceneProps} from '../types'

const INTERACTIVE_SELECTOR='button,a,input,textarea,select,[role="button"],[role="option"],[role="tab"],[role="menuitem"],[data-control="button"],[data-control="field"],[data-control="dropdown"],[data-control="listItem"],[data-control="dropdownOption"],.themed-dialog-root,.workflow-dialog-root,.screenshot-overlay'
const STEALABLE_SELECTOR='[data-control="button"]:not([data-variant="iconQuiet"]),[data-control="dropdown"],[data-control="listItem"]'
const ITEM_ANCHOR_SELECTOR='[data-control="card"],[data-scene-region="panel"],[data-control="button"]:not([data-variant="iconQuiet"]),[data-control="dropdown"],[data-control="field"]'
const LEDGE_SELECTOR=`${ITEM_ANCHOR_SELECTOR},.settings-category-tabs [data-control="listItem"]`
const OCCLUDER_SELECTOR='[data-scene-region="panel"],[data-control="card"],[data-control="button"],[data-control="field"],[data-control="dropdown"],[data-control="listItem"]'
const PROTECTED_MEDIA_SELECTOR='[data-scene-region="media"],[data-scene-region="overlay"]'
const COMPANION_STORAGE_KEY='iris.siameseCat.companionEnabled'
const OUTFITS_STORAGE_KEY='iris.siameseCat.outfits'
const REST_SPOTS_STORAGE_KEY='iris.siameseCat.restSpots'
const SEASON_STORAGE_KEY='iris.siameseCat.season'
const SEASON_PICKER_SELECTOR='.siamese-season-picker'
const seasonLabels:Record<SiameseSeason,string>={
  spring:'春',
  summer:'夏',
  autumn:'秋',
  winter:'冬',
}

function SeasonWatercolorIcon({season,tone}:{season:SiameseSeason;tone:'light'|'dark'}){
  const outline=tone==='light'?'#a19693':'#98a6c4'
  if(season==='spring'){
    // 1:1 hand-drawn watercolor twin of drawHandDrawnSakuraBlossom (5 notched petals + pink radial blush + golden stamen dots)
    const petalFill=tone==='light'?'#fff5f7':'#52436b'
    const blushStop=tone==='light'?'#f6b0c6':'#e8a2c2'
    const coreCol=tone==='light'?'#e7a56e':'#f4d498'
    return <svg viewBox="0 0 28 28" aria-hidden="true">
      <defs>
        <radialGradient id={`siamese-spr-${tone}`} cx="50%" cy="70%" r="65%">
          <stop offset="0%" stopColor={blushStop} stopOpacity={tone==='light'?0.78:0.62}/>
          <stop offset="100%" stopColor={petalFill} stopOpacity="0"/>
        </radialGradient>
      </defs>
      <g transform="translate(14 14)">
        {[0,72,144,216,288].map(deg=><g key={deg} transform={`rotate(${deg}) translate(0 -5.6)`}>
          <path
            d="M0 4.6C-4.4 2.6 -4.8 -2.8 -1.3 -4.7Q0 -2.8 1.3 -4.7C4.8 -2.8 4.4 2.6 0 4.6Z"
            fill={petalFill}
          />
          <path
            d="M0 4.6C-4.4 2.6 -4.8 -2.8 -1.3 -4.7Q0 -2.8 1.3 -4.7C4.8 -2.8 4.4 2.6 0 4.6Z"
            fill={`url(#siamese-spr-${tone})`}
            stroke={outline}
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>)}
        <circle cx="0" cy="0" r="2.2" fill={coreCol}/>
        {[18,90,162,234,306].map(deg=>{
          const rad=(deg*Math.PI)/180
          return <circle key={deg} cx={Math.cos(rad)*3.4} cy={Math.sin(rad)*3.4} r="0.95" fill={coreCol}/>
        })}
      </g>
    </svg>
  }
  if(season==='summer'){
    // 1:1 hand-drawn watercolor twin of drawHandDrawnCloverAndDaisy (3 plump mint clover leaves + tiny creamy daisy)
    const leafFill=tone==='light'?'#d4ebd4':'#3d6364'
    const leafShade=tone==='light'?'#6fb482':'#7cc9aa'
    const daisyFill=tone==='light'?'#fffdf8':'#dce5f8'
    const daisyCore=tone==='light'?'#f0c45e':'#f7de8e'
    return <svg viewBox="0 0 28 28" aria-hidden="true">
      <defs>
        <radialGradient id={`siamese-sum-${tone}`} cx="50%" cy="72%" r="68%">
          <stop offset="0%" stopColor={leafShade} stopOpacity={tone==='light'?0.65:0.55}/>
          <stop offset="100%" stopColor={leafFill} stopOpacity="0"/>
        </radialGradient>
      </defs>
      <path d="M14 15.5C14 19.6 13.0 22.8 11.4 25.0" fill="none" stroke={outline} strokeWidth="1.5" strokeLinecap="round"/>
      {[
        {x:14,y:8.2,rot:0},
        {x:8.4,y:15.2,rot:-112},
        {x:19.6,y:15.2,rot:112},
      ].map((c,i)=><g key={i} transform={`translate(${c.x} ${c.y}) rotate(${c.rot})`}>
        <path
          d="M0 5.4C-5.0 3.0 -5.4 -3.2 -1.5 -5.4Q0 -3.1 1.5 -5.4C5.4 -3.2 5.0 3.0 0 5.4Z"
          fill={leafFill}
        />
        <path
          d="M0 5.4C-5.0 3.0 -5.4 -3.2 -1.5 -5.4Q0 -3.1 1.5 -5.4C5.4 -3.2 5.0 3.0 0 5.4Z"
          fill={`url(#siamese-sum-${tone})`}
          stroke={outline}
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>)}
      <g transform="translate(14 13.8)">
        {[0,60,120,180,240,300].map(deg=><ellipse
          key={deg}
          cx="0"
          cy="-2.8"
          rx="1.35"
          ry="2.2"
          transform={`rotate(${deg})`}
          fill={daisyFill}
          stroke={outline}
          strokeWidth="0.7"
        />)}
        <circle cx="0" cy="0" r="1.7" fill={daisyCore}/>
      </g>
    </svg>
  }
  if(season==='autumn'){
    // 1:1 hand-drawn watercolor twin of drawHandDrawnGinkgoLeaf (golden honey fan + caramel blush + curved veins)
    const leafFill=tone==='light'?'#f8dc96':'#9c7e62'
    const leafBlush=tone==='light'?'#e59a48':'#f0be74'
    const veinCol=tone==='light'?'#b5824c':'#e2be8d'
    return <svg viewBox="0 0 28 28" aria-hidden="true">
      <defs>
        <radialGradient id={`siamese-aut-${tone}`} cx="50%" cy="76%" r="72%">
          <stop offset="0%" stopColor={leafBlush} stopOpacity={tone==='light'?0.62:0.55}/>
          <stop offset="100%" stopColor={leafFill} stopOpacity="0"/>
        </radialGradient>
      </defs>
      <path
        d="M14 18.8Q8.4 14.2 4.2 8.6Q8.8 3.2 13.1 5.4L14 8.4L14.9 5.4Q19.2 3.2 23.8 8.6Q19.6 14.2 14 18.8Z"
        fill={leafFill}
      />
      <path
        d="M14 18.8Q8.4 14.2 4.2 8.6Q8.8 3.2 13.1 5.4L14 8.4L14.9 5.4Q19.2 3.2 23.8 8.6Q19.6 14.2 14 18.8Z"
        fill={`url(#siamese-aut-${tone})`}
        stroke={outline}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14 23.8C14 21.4 14 19.8 14 18.4M14 17.2Q11.4 13.0 9.0 9.4M14 17.2Q16.6 13.0 19.0 9.4"
        fill="none"
        stroke={veinCol}
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  }
  // Winter: 1:1 hand-drawn watercolor twin of our winter snow-crystal + soft frosty pastel snow puff core
  const snowCore=tone==='light'?'#eef6ff':'#d8e8ff'
  const snowGlow=tone==='light'?'#96bce8':'#88b6f2'
  const crystalCol=tone==='light'?'#6e98cc':'#cfe4ff'
  return <svg viewBox="0 0 28 28" aria-hidden="true">
    <defs>
      <radialGradient id={`siamese-win-${tone}`} cx="50%" cy="50%" r="54%">
        <stop offset="0%" stopColor={snowCore} stopOpacity="0.95"/>
        <stop offset="68%" stopColor={snowGlow} stopOpacity={tone==='light'?0.42:0.38}/>
        <stop offset="100%" stopColor={snowGlow} stopOpacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="14" cy="14" r="10.2" fill={`url(#siamese-win-${tone})`}/>
    <g stroke={crystalCol} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M14 4.2V23.8M5.5 9.1L22.5 18.9M22.5 9.1L5.5 18.9"/>
      <path d="M11.6 6.4L14 8.6L16.4 6.4M11.6 21.6L14 19.4L16.4 21.6"/>
      <path d="M6.8 12.2L9.4 11.3L8.8 8.6M21.2 15.8L18.6 16.7L19.2 19.4"/>
      <path d="M21.2 12.2L18.6 11.3L19.2 8.6M6.8 15.8L9.4 16.7L8.8 19.4"/>
    </g>
    <circle cx="14" cy="14" r="2.2" fill={snowCore} stroke={outline} strokeWidth="1.1"/>
  </svg>
}

function readSavedSeason():SiameseSeason{
  try{
    const saved=window.localStorage.getItem(SEASON_STORAGE_KEY)
    return SIAMESE_SEASONS.find(season=>season===saved)??'spring'
  }catch{return 'spring'}
}

function sanitizeOutfit(raw:unknown):CatOutfit{
  const out=createEmptyOutfit()
  if(!raw||typeof raw!=='object')return out
  const rec=raw as Record<string,unknown>
  if(rec.head==='hat-beret'||rec.head==='hat-crown')out.head=rec.head
  if(rec.face==='face-glasses')out.face=rec.face
  if(rec.neck==='neck-bow'||rec.neck==='neck-scarf'||rec.neck==='neck-moon-bell')out.neck=rec.neck
  const rawOrder=Array.isArray(rec.order)?rec.order:[]
  const validSlots:AccessorySlot[]=['head','face','neck']
  const seen=new Set<AccessorySlot>()
  for(const s of rawOrder){
    if(typeof s==='string'&&validSlots.includes(s as AccessorySlot)&&out[s as AccessorySlot]!==null&&!seen.has(s as AccessorySlot)){
      seen.add(s as AccessorySlot)
      out.order.push(s as AccessorySlot)
    }
  }
  for(const s of validSlots){
    if(out[s]!==null&&!seen.has(s)){seen.add(s);out.order.push(s)}
  }
  while(out.order.length>2){
    const evicted=out.order.shift()!
    out[evicted]=null
  }
  return out
}

function readSavedOutfits():Partial<Record<0|1,CatOutfit>>{
  try{
    const raw=window.localStorage.getItem(OUTFITS_STORAGE_KEY)
    if(!raw)return{}
    const parsed=JSON.parse(raw) as Record<string,unknown>
    return{
      0:sanitizeOutfit(parsed['0']),
      1:sanitizeOutfit(parsed['1']),
    }
  }catch{
    return{}
  }
}

function writeSavedOutfits(outfits:Record<0|1,CatOutfit>){
  try{
    window.localStorage.setItem(OUTFITS_STORAGE_KEY,JSON.stringify(outfits))
  }catch{
    // ignore storage errors
  }
}

function readSavedRestSpots():Partial<Record<0|1,SiameseRestSpot>>{
  try{
    const raw=window.localStorage.getItem(REST_SPOTS_STORAGE_KEY)
    if(!raw)return{}
    const parsed=JSON.parse(raw) as Record<string,unknown>|null
    const spots:Partial<Record<0|1,SiameseRestSpot>>={}
    for(const id of [0,1] as const){
      const value=parsed?.[id]
      if(!value||typeof value!=='object')continue
      const {x,y}=value as Partial<SiameseRestSpot>
      if(typeof x==='number'&&typeof y==='number'&&x>=0&&x<=1&&y>=0&&y<=1)spots[id]={x,y}
    }
    return spots
  }catch{
    return{}
  }
}

function writeSavedRestSpots(spots:Partial<Record<0|1,SiameseRestSpot>>){
  try{
    window.localStorage.setItem(REST_SPOTS_STORAGE_KEY,JSON.stringify(spots))
  }catch{
    // ignore storage errors
  }
}

function readCompanionEnabled():boolean{
  try{
    return window.localStorage.getItem(COMPANION_STORAGE_KEY)==='1'
  }catch{
    return false
  }
}

function writeCompanionEnabled(enabled:boolean){
  try{
    window.localStorage.setItem(COMPANION_STORAGE_KEY,enabled?'1':'0')
  }catch{
    // ignore storage errors
  }
}

// Prelude 挂载在旧主题包激活期间，需自带最小作用域几何样式以覆盖在窗口最上层（不拦截鼠标事件）。
const entranceStyles=`
.app-shell:not(.dialog-shell)>.siamese-entrance-host {
  position:absolute;
  inset:0;
  z-index:40;
  overflow:hidden;
  pointer-events:none;
  contain:strict;
}
.app-shell:not(.dialog-shell)>.siamese-entrance-host>.siamese-canvas {
  position:absolute;
  inset:0;
  display:block;
  width:100%;
  height:100%;
  pointer-events:none;
  user-select:none;
}
@media (prefers-reduced-motion:reduce),(prefers-contrast:more),(forced-colors:active) {
  .app-shell:not(.dialog-shell)>.siamese-entrance-host {display:none}
}
`

const elementAnchorIds=new WeakMap<HTMLElement,number>()
let nextElementAnchorId=1
function getElementAnchorId(el:HTMLElement):number{
  let id=elementAnchorIds.get(el)
  if(id===undefined){
    id=nextElementAnchorId++
    elementAnchorIds.set(el,id)
  }
  return id
}

function measureLayout(root:HTMLElement):SiameseLayout{
  const rootRect=root.getBoundingClientRect()
  const width=root.clientWidth||rootRect.width||960
  const height=root.clientHeight||rootRect.height||720
  const scaleX=rootRect.width>0?width/rootRect.width:1
  const scaleY=rootRect.height>0?height/rootRect.height:1

  const topbarEl=root.querySelector<HTMLElement>('.topbar')
  const sidebarEl=root.querySelector<HTMLElement>('.sidebar')
  const navEl=root.querySelector<HTMLElement>('.sidebar-primary-nav')
  const footerEl=root.querySelector<HTMLElement>('.app-footer')

  let sidebar:SiameseLayout['sidebar']=null
  if(sidebarEl){
    const sbStyle=getComputedStyle(sidebarEl)
    const sbRect=sidebarEl.getBoundingClientRect()
    if(sbStyle.display!=='none'&&sbRect.width>10&&sbRect.height>10){
      const navRect=navEl?.getBoundingClientRect()
      const pickerRect=sidebarEl.querySelector(SEASON_PICKER_SELECTOR)?.getBoundingClientRect()
      const navBottom=navRect?(navRect.bottom-rootRect.top)*scaleY:(sbRect.top-rootRect.top)*scaleY+180
      sidebar={
        left:(sbRect.left-rootRect.left)*scaleX,
        top:(sbRect.top-rootRect.top)*scaleY,
        width:sbRect.width*scaleX,
        height:sbRect.height*scaleY,
        navBottom,
        seasonPickerBottom:pickerRect?.height?(Math.min(pickerRect.bottom,sbRect.bottom)-rootRect.top)*scaleY:undefined,
      }
    }
  }

  const topbarBottom=topbarEl?((topbarEl.getBoundingClientRect().bottom-rootRect.top)*scaleY):52
  const footerTop=footerEl?((footerEl.getBoundingClientRect().top-rootRect.top)*scaleY):height-28

  const occluders:SiameseRect[]=[]
  const mediaRects:SiameseRect[]=[]
  const itemAnchors:SiameseItemAnchor[]=[]
  const ledges:SiameseRect[]=[]
  let mainRectOut:SiameseRect|undefined
  const mainEl=root.querySelector<HTMLElement>('main')
  if(mainEl){
    const mainRect=mainEl.getBoundingClientRect()
    if(mainRect.width>10&&mainRect.height>10){
      mainRectOut={
        x:(mainRect.left-rootRect.left)*scaleX,
        y:(mainRect.top-rootRect.top)*scaleY,
        width:mainRect.width*scaleX,
        height:mainRect.height*scaleY,
      }
    }
    const clipToMain=(b:DOMRect):SiameseRect|null=>{
      const left=Math.max(b.left,mainRect.left)
      const top=Math.max(b.top,mainRect.top)
      const right=Math.min(b.right,mainRect.right)
      const bottom=Math.min(b.bottom,mainRect.bottom)
      if(right-left<6||bottom-top<6)return null
      return{
        x:(left-rootRect.left)*scaleX,
        y:(top-rootRect.top)*scaleY,
        width:(right-left)*scaleX,
        height:(bottom-top)*scaleY,
      }
    }
    for(const el of mainEl.querySelectorAll<HTMLElement>(PROTECTED_MEDIA_SELECTOR)){
      const r=clipToMain(el.getBoundingClientRect())
      if(r&&getComputedStyle(el).visibility!=='hidden')mediaRects.push(r)
    }
    for(const el of mainEl.querySelectorAll<HTMLElement>(OCCLUDER_SELECTOR)){
      if(el.closest(PROTECTED_MEDIA_SELECTOR))continue
      if(el.parentElement?.closest('[data-scene-region="panel"],[data-control="card"]'))continue
      const r=clipToMain(el.getBoundingClientRect())
      if(r&&getComputedStyle(el).visibility!=='hidden')occluders.push(r)
    }
    for(const el of mainEl.querySelectorAll<HTMLElement>(ITEM_ANCHOR_SELECTOR)){
      if(el.closest(`${PROTECTED_MEDIA_SELECTOR},.themed-dialog-root,.workflow-dialog-root,.screenshot-overlay,[data-control="dropdownPopup"]`))continue
      if(el.matches(':disabled,[aria-disabled="true"],[aria-hidden="true"]'))continue
      const b=el.getBoundingClientRect()
      if(b.width<64||b.height<26)continue
      // Only require the top-right anchor itself to lie within mainRect (+24px scroll overscan for smooth clip glide)
      if(b.right<mainRect.left+20||b.right>mainRect.right-4||b.top<mainRect.top-24||b.top>mainRect.bottom+24)continue
      const cs=getComputedStyle(el)
      if(cs.visibility==='hidden'||cs.display==='none'||Number.parseFloat(cs.opacity)<0.2)continue
      const ax=(b.right-rootRect.left-18)*scaleX
      const ay=(b.top-rootRect.top-2)*scaleY
      if(mediaRects.some(m=>ax>=m.x-18&&ax<=m.x+m.width+18&&ay>=m.y-18&&ay<=m.y+m.height+18))continue
      if(itemAnchors.some(a=>Math.hypot(a.x-ax,a.y-ay)<96))continue
      itemAnchors.push({id:getElementAnchorId(el),x:ax,y:ay,width:b.width*scaleX,height:b.height*scaleY})
      if(itemAnchors.length>=32)break
    }
    for(const el of mainEl.querySelectorAll<HTMLElement>(LEDGE_SELECTOR)){
      if(el.closest(`${PROTECTED_MEDIA_SELECTOR},.themed-dialog-root,.workflow-dialog-root,.screenshot-overlay,[data-control="dropdownPopup"]`))continue
      if(el.matches(':disabled,[aria-disabled="true"],[aria-hidden="true"]'))continue
      const b=el.getBoundingClientRect()
      if(b.width<44||b.height<24)continue
      if(b.top<mainRect.top-16||b.top>mainRect.bottom+16)continue
      const left=Math.max(b.left,mainRect.left+4)
      const right=Math.min(b.right,mainRect.right-4)
      if(right-left<40)continue
      const cs=getComputedStyle(el)
      if(cs.visibility==='hidden'||cs.display==='none'||Number.parseFloat(cs.opacity)<0.2)continue
      const lx=(left-rootRect.left)*scaleX
      const ly=(b.top-rootRect.top)*scaleY
      const lw=(right-left)*scaleX
      const lh=b.height*scaleY
      if(mediaRects.some(m=>lx<m.x+m.width+8&&lx+lw>m.x-8&&ly>=m.y-12&&ly<=m.y+m.height+8))continue
      const overlapsSameTop=ledges.some(prev=>{
        if(Math.abs(prev.y-ly)>9)return false
        const overlap=Math.min(prev.x+prev.width,lx+lw)-Math.max(prev.x,lx)
        return overlap>Math.min(prev.width,lw)*0.55
      })
      if(overlapsSameTop)continue
      ledges.push({id:getElementAnchorId(el),x:lx,y:ly,width:lw,height:lh})
      if(ledges.length>=28)break
    }
    ledges.sort((a,b)=>a.y-b.y)
  }

  return{width,height,sidebar,topbarBottom,footerTop,mainRect:mainRectOut,occluders,mediaRects,itemAnchors,ledges}
}

function shouldSkipMotion(){
  return document.visibilityState==='hidden'
    ||window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ||window.matchMedia('(prefers-contrast: more)').matches
    ||window.matchMedia('(forced-colors: active)').matches
}

function SiameseCatEntrance({tone,visible,complete}:ThemeEntranceProps){
  const hostRef=useRef<HTMLDivElement>(null)
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const lifetime=useRef(0)
  const latest=useRef({tone,visible,complete})
  latest.current={tone,visible,complete}

  useLayoutEffect(()=>{
    const currentLifetime=++lifetime.current
    const canvas=canvasRef.current
    const root=hostRef.current?.parentElement
    if(!canvas||!root){
      latest.current.complete(true)
      return
    }

    let signalled=false
    let raf=0
    let watchdog=0
    let renderer:ReturnType<typeof createSiameseRenderer>|null=null

    const finish=(skip=false)=>{
      if(signalled)return
      signalled=true
      if(raf){cancelAnimationFrame(raf);raf=0}
      if(watchdog){window.clearTimeout(watchdog);watchdog=0}
      latest.current.complete(skip)
    }

    const queries=[
      window.matchMedia('(prefers-reduced-motion: reduce)'),
      window.matchMedia('(prefers-contrast: more)'),
      window.matchMedia('(forced-colors: active)'),
    ]
    const checkAllowed=()=>{
      if(!latest.current.visible||shouldSkipMotion())finish(true)
    }

    checkAllowed()
    if(signalled)return

    try{
      renderer=createSiameseRenderer(canvas,latest.current.tone,undefined,{
        initialSeason:readSavedSeason(),
        initialOutfits:readSavedOutfits(),
        entrancePrelude:{onCovered:()=>finish(false)},
      })
    }catch{
      finish(true)
      return
    }

    const syncLayout=()=>{
      if(!root.isConnected||!renderer)return
      renderer.resize(measureLayout(root))
    }
    syncLayout()
    renderer.step(0.001)

    const observer=new ResizeObserver(syncLayout)
    observer.observe(root)

    let last=performance.now()
    const tick=(now:number)=>{
      if(signalled||!renderer)return
      const dt=Math.min(Math.max((now-last)/1000,0.001),0.05)
      last=now
      renderer.step(dt)
      if(!signalled)raf=requestAnimationFrame(tick)
    }
    raf=requestAnimationFrame(tick)
    watchdog=window.setTimeout(()=>finish(true),6000)

    document.addEventListener('visibilitychange',checkAllowed)
    for(const q of queries)q.addEventListener('change',checkAllowed)

    return()=>{
      if(raf)cancelAnimationFrame(raf)
      if(watchdog)window.clearTimeout(watchdog)
      observer.disconnect()
      document.removeEventListener('visibilitychange',checkAllowed)
      for(const q of queries)q.removeEventListener('change',checkAllowed)
      renderer?.destroy()
      queueMicrotask(()=>{
        if(lifetime.current===currentLifetime&&!signalled)latest.current.complete(true)
      })
    }
  },[tone])

  useEffect(()=>{
    if(!visible)latest.current.complete(true)
  },[visible])

  return <div ref={hostRef} className="siamese-entrance-host" aria-hidden="true">
    <style data-scene-styles="siamese-cat-entrance">{entranceStyles}</style>
    <canvas ref={canvasRef} className="siamese-canvas"/>
  </div>
}

export const SiameseCatScene:ThemeSceneComponent=function SiameseCatScene({tone,visible,videoActive,layoutKey,appFocused,resizing=false,entrance}:ThemeSceneProps){
  const hostRef=useRef<HTMLDivElement>(null)
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const fgCanvasRef=useRef<HTMLCanvasElement>(null)
  const revealCanvasRef=useRef<HTMLCanvasElement>(null)
  const rendererRef=useRef<ReturnType<typeof createSiameseRenderer>|null>(null)
  const layoutRef=useRef<SiameseLayout>({width:960,height:720,sidebar:null,topbarBottom:52,footerTop:692})
  const dragQuietUntilRef=useRef(0)
  const checkHoverStealRef=useRef<(now:number)=>void>(()=>{})
  const [reducedMotion,setReducedMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [highContrast,setHighContrast]=useState(()=>window.matchMedia('(prefers-contrast: more)').matches||window.matchMedia('(forced-colors: active)').matches)
  const [tabHidden,setTabHidden]=useState(()=>document.visibilityState==='hidden')
  const [windowFocused,setWindowFocused]=useState(()=>document.hasFocus())
  const effectiveFocused=appFocused!==undefined?appFocused:windowFocused
  const blurredAtRef=useRef<number|null>(effectiveFocused?null:performance.now())
  const prevEffectiveFocusedRef=useRef(effectiveFocused)
  const [revealKey,setRevealKey]=useState<number|undefined>(()=>entrance?.key)
  const [season,setSeason]=useState(readSavedSeason)
  const [sidebarHost,setSidebarHost]=useState<HTMLElement|null>(null)
  const prevLayoutKeyRef=useRef(layoutKey)
  const prevResizingRef=useRef(resizing)
  const syncLayoutRef=useRef<()=>void>(()=>{})
  const cancelResizeInteractionRef=useRef<()=>void>(()=>{})

  const latest=useRef({tone,visible,videoActive,reducedMotion,highContrast,tabHidden,resizing,entrance})
  latest.current={tone,visible,videoActive,reducedMotion,highContrast,tabHidden,resizing,entrance}

  const finishReveal=useCallback(()=>{
    setRevealKey(undefined)
    latest.current.entrance?.complete()
  },[])

  useEffect(()=>{
    if(entrance?.key!==undefined)setRevealKey(entrance.key)
  },[entrance?.key])

  useEffect(()=>{
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
    const contrast=window.matchMedia('(prefers-contrast: more)')
    const forced=window.matchMedia('(forced-colors: active)')
    const syncPrefs=()=>{
      setReducedMotion(reduce.matches)
      setHighContrast(contrast.matches||forced.matches)
      setTabHidden(document.visibilityState==='hidden')
    }
    const onFocus=()=>setWindowFocused(true)
    const onBlur=()=>setWindowFocused(false)
    syncPrefs()
    for(const q of [reduce,contrast,forced])q.addEventListener('change',syncPrefs)
    document.addEventListener('visibilitychange',syncPrefs)
    window.addEventListener('focus',onFocus)
    window.addEventListener('blur',onBlur)
    return()=>{
      for(const q of [reduce,contrast,forced])q.removeEventListener('change',syncPrefs)
      document.removeEventListener('visibilitychange',syncPrefs)
      window.removeEventListener('focus',onFocus)
      window.removeEventListener('blur',onBlur)
    }
  },[])

  useEffect(()=>{
    const prev=prevEffectiveFocusedRef.current
    prevEffectiveFocusedRef.current=effectiveFocused
    if(prev===effectiveFocused)return
    if(!effectiveFocused){
      blurredAtRef.current=performance.now()
      return
    }
    const away=blurredAtRef.current===null?0:performance.now()-blurredAtRef.current
    blurredAtRef.current=null
    const state=latest.current
    if(away>=12000&&state.visible&&!state.videoActive&&!state.reducedMotion&&!state.highContrast&&document.visibilityState==='visible'){
      rendererRef.current?.greetOnFocus()
    }
  },[effectiveFocused])

  useLayoutEffect(()=>{
    const canvas=canvasRef.current
    const root=hostRef.current?.parentElement
    if(!canvas||!root)return

    const applyCursor=(mode:SiameseCursorMode)=>{
      if(mode==='default')delete root.dataset.siameseCursor
      else root.dataset.siameseCursor=mode
    }

    let renderer:ReturnType<typeof createSiameseRenderer>
    try{
      renderer=createSiameseRenderer(canvas,latest.current.tone,applyCursor,{
        initialSeason:season,
        startSleeping:Boolean(latest.current.entrance),
        companionEnabled:readCompanionEnabled(),
        initialOutfits:readSavedOutfits(),
        onOutfitsChange:writeSavedOutfits,
        initialRestSpots:readSavedRestSpots(),
        onRestSpotsChange:writeSavedRestSpots,
        foregroundCanvas:fgCanvasRef.current,
      })
    }catch{
      return
    }
    rendererRef.current=renderer
    setSidebarHost(root.querySelector<HTMLElement>('.sidebar'))

    let cachedCanvasRect={left:0,top:0,scaleX:1,scaleY:1}
    const refreshCanvasRect=()=>{
      const rect=canvas.getBoundingClientRect()
      const cssW=canvas.clientWidth||rect.width||1
      const cssH=canvas.clientHeight||rect.height||1
      cachedCanvasRect={
        left:rect.left,
        top:rect.top,
        scaleX:rect.width>0?cssW/rect.width:1,
        scaleY:rect.height>0?cssH/rect.height:1,
      }
    }

    const runSyncLayout=(force:boolean)=>{
      if(!root.isConnected)return
      if(!force&&latest.current.resizing)return
      const measured=measureLayout(root)
      layoutRef.current=measured
      refreshCanvasRect()
      renderer.resize(measured)
      if(!latest.current.visible||latest.current.videoActive||latest.current.reducedMotion||latest.current.highContrast){
        renderer.renderStatic()
      }
    }
    const syncLayout=()=>runSyncLayout(false)
    syncLayoutRef.current=()=>runSyncLayout(true)
    syncLayout()
    if(latest.current.entrance)renderer.step(0.001)

    let layoutPending=0
    const scheduleLayout=()=>{
      if(layoutPending||latest.current.resizing)return
      layoutPending=window.setTimeout(()=>{
        layoutPending=0
        if(latest.current.resizing)return
        syncLayout()
      },120)
    }

    const observer=new ResizeObserver(()=>{
      if(latest.current.resizing)return
      if(renderer.isStealingActive())renderer.releaseStolenControl(true)
      syncLayout()
    })
    observer.observe(root)
    const topbarEl=root.querySelector('.topbar')
    const sidebarEl=root.querySelector('.sidebar')
    const navEl=root.querySelector('.sidebar-primary-nav')
    const footerEl=root.querySelector('.app-footer')
    const mainEl=root.querySelector<HTMLElement>('main')
    if(topbarEl)observer.observe(topbarEl)
    if(sidebarEl)observer.observe(sidebarEl)
    if(navEl)observer.observe(navEl)
    if(footerEl)observer.observe(footerEl)
    if(mainEl)observer.observe(mainEl)
    const mutations=new MutationObserver(scheduleLayout)
    if(mainEl)mutations.observe(mainEl,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open','class','data-scene-region']})
    let scrollRaf=0
    const syncScroll=()=>{
      scrollRaf=0
      if(!root.isConnected||latest.current.resizing)return
      const measured=measureLayout(root)
      layoutRef.current=measured
      const state=latest.current
      if(!state.visible||state.videoActive||state.reducedMotion||state.highContrast){
        renderer.resize(measured)
        renderer.renderStatic()
      }else{
        renderer.syncScrollLayout(measured)
      }
    }
    const onMainScroll=()=>{
      renderer.setUserBusy(true)
      renderer.setUserBusy(false)
      if(renderer.isStealingActive())renderer.releaseStolenControl(true)
      if(!scrollRaf)scrollRaf=window.requestAnimationFrame(syncScroll)
    }
    if(mainEl)mainEl.addEventListener('scroll',onMainScroll,{passive:true,capture:true})

    const toLocalCoords=(event:PointerEvent)=>({
      x:(event.clientX-cachedCanvasRect.left)*cachedCanvasRect.scaleX,
      y:(event.clientY-cachedCanvasRect.top)*cachedCanvasRect.scaleY,
    })

    const isUiTarget=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest(INTERACTIVE_SELECTOR))
    const isDragRegion=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest('.native-drag-region'))

    // 方案 A：悬停控件超过 3s 被猫咪叼走，点击猫咪或被叼按钮后弹性归位
    let hoveredControlEl:HTMLElement|null=null
    let hoveredControlSince=0
    let stolenEl:HTMLElement|null=null
    let returningEl:HTMLElement|null=null
    let returnCleanupTimer=0

    const clearCarriedStyle=(el:HTMLElement|null)=>{
      if(!el)return
      delete el.dataset.siameseCarried
      el.style.removeProperty('--siamese-carry-x')
      el.style.removeProperty('--siamese-carry-y')
      el.style.removeProperty('--siamese-carry-rot')
    }

    const findStealableControl=(target:EventTarget|null):HTMLElement|null=>{
      if(!mainEl||!(target instanceof Element))return null
      const el=target.closest<HTMLElement>(STEALABLE_SELECTOR)
      if(!el||!mainEl.contains(el))return null
      if(el.closest(`${PROTECTED_MEDIA_SELECTOR},.themed-dialog-root,.workflow-dialog-root,.screenshot-overlay,[data-control="dropdownPopup"]`))return null
      if(el.matches(':disabled,[aria-disabled="true"],[aria-busy="true"],[aria-expanded="true"]'))return null
      if(el.querySelector('input:focus,textarea:focus,select:focus'))return null
      const r=el.getBoundingClientRect()
      const mr=mainEl.getBoundingClientRect()
      if(r.width<24||r.width>260||r.height<20||r.height>74)return null
      if(r.left<mr.left-2||r.right>mr.right+2||r.top<mr.top-2||r.bottom>mr.bottom+2)return null
      return el
    }

    const applyCarryUpdate=(update:SiameseCarryUpdate)=>{
      if(returnCleanupTimer){window.clearTimeout(returnCleanupTimer);returnCleanupTimer=0}
      if(!stolenEl||!stolenEl.isConnected){
        clearCarriedStyle(stolenEl)
        stolenEl=null
        if(update.phase!=='cleared')renderer.releaseStolenControl(true)
        return
      }
      if(update.phase==='cleared'){
        clearCarriedStyle(stolenEl)
        stolenEl=null
        return
      }
      if(update.phase==='returning'){
        if(returningEl)clearCarriedStyle(returningEl)
        returningEl=stolenEl
        stolenEl=null
        returningEl.dataset.siameseCarried='returning'
        returningEl.style.setProperty('--siamese-carry-x','0px')
        returningEl.style.setProperty('--siamese-carry-y','0px')
        returningEl.style.setProperty('--siamese-carry-rot','0deg')
        const elToClean=returningEl
        returnCleanupTimer=window.setTimeout(()=>{
          returnCleanupTimer=0
          clearCarriedStyle(elToClean)
          if(returningEl===elToClean)returningEl=null
        },500)
        return
      }
      stolenEl.dataset.siameseCarried=update.phase
      stolenEl.style.setProperty('--siamese-carry-x',`${update.dx.toFixed(1)}px`)
      stolenEl.style.setProperty('--siamese-carry-y',`${update.dy.toFixed(1)}px`)
      stolenEl.style.setProperty('--siamese-carry-rot',`${update.rot.toFixed(2)}deg`)
    }

    checkHoverStealRef.current=(now:number)=>{
      const st=latest.current
      if(!st.visible||st.videoActive||st.reducedMotion||st.highContrast||st.tabHidden){
        hoveredControlEl=null
        return
      }
      if(stolenEl&&!stolenEl.isConnected){
        stolenEl=null
        renderer.releaseStolenControl(true)
      }
      if(!hoveredControlEl||stolenEl)return
      if(!hoveredControlEl.isConnected){
        hoveredControlEl=null
        return
      }
      if(now-hoveredControlSince<3000)return
      if(!renderer.canStartSteal())return
      const verified=findStealableControl(hoveredControlEl)
      if(!verified){
        hoveredControlEl=null
        return
      }
      refreshCanvasRect()
      const r=verified.getBoundingClientRect()
      const rect:SiameseRect={
        x:(r.left-cachedCanvasRect.left)*cachedCanvasRect.scaleX,
        y:(r.top-cachedCanvasRect.top)*cachedCanvasRect.scaleY,
        width:r.width*cachedCanvasRect.scaleX,
        height:r.height*cachedCanvasRect.scaleY,
      }
      stolenEl=verified
      hoveredControlEl=null
      hoveredControlSince=0
      if(!renderer.startStealControl(rect,applyCarryUpdate)){
        stolenEl=null
      }
    }

    const onCaptureRescue=(event:Event)=>{
      if(dragSuppressClick&&event.type==='click'){
        dragSuppressClick=false
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if(event.target instanceof Element&&event.target.closest(SEASON_PICKER_SELECTOR))return
      // 画布小物和穿戴配饰在捕获阶段接管按下事件，避免触发后方控件。
      if(event.type==='pointerdown'&&event instanceof PointerEvent&&event.button===0&&!draggingCat&&!draggingItem&&!aimingYarn){
        if(!isUiTarget(event.target)&&canDragItems()){
          const {x,y}=toLocalCoords(event)
          if(renderer.hitTest(x,y)==='yarn'&&renderer.startAimYarn(x,y)){
            event.preventDefault()
            event.stopPropagation()
            aimingYarn=true
            aimYarnPointerId=event.pointerId
            hoveredControlEl=null
            hoveredControlSince=0
            armDragClickSuppress()
            root.dataset.siameseDragging='true'
            window.getSelection()?.removeAllRanges()
            try{root.setPointerCapture(event.pointerId)}catch{}
            renderer.notifyActivity()
            return
          }
        }
        if(!wornAccessoryPress&&canDragItems()&&!isDragRegion(event.target)){
          const {x,y}=toLocalCoords(event)
          const started=renderer.startDragItem(x,y)
          const accessory=started||!event.isPrimary?null:renderer.hitTestWornAccessory(x,y,isUiTarget(event.target))
          if(started||accessory){
            event.preventDefault()
            event.stopPropagation()
            hoveredControlEl=null
            hoveredControlSince=0
            armDragClickSuppress()
            if(accessory){
              wornAccessoryPress={accessory,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY}
              try{root.setPointerCapture(event.pointerId)}catch{}
              renderer.notifyActivity()
              renderer.setHover('item')
            }else{
              beginDragItem()
            }
            return
          }
        }
      }
      if(!(event.target instanceof Node))return
      // 拦截救援点击（含正在弹回中的那一次 click），防止误触发按钮原业务动作
      if(returningEl&&event.type==='click'&&returningEl.contains(event.target)){
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if(!stolenEl)return
      const phase=stolenEl.dataset.siameseCarried
      if((phase==='carrying'||phase==='stashed')&&stolenEl.contains(event.target)){
        event.preventDefault()
        event.stopPropagation()
        if(event.type==='pointerdown')renderer.releaseStolenControl(false)
      }
    }

    let holdTimer=0
    let holdTriggered=false
    let draggingCat=false
    let draggingItem=false
    let aimingYarn=false
    let aimYarnPointerId:number|null=null
    let dragSuppressClick=false
    let dragSuppressTimer=0
    let wornAccessoryPress:{accessory:SiameseWornAccessory;pointerId:number;clientX:number;clientY:number}|null=null
    let pendingCatDown:{x:number;y:number;target:SiamesePetTarget}|null=null
    let holdOrigin:{x:number;y:number;target:SiamesePetTarget}|null=null

    const canDragItems=()=>{
      const state=latest.current
      return state.visible&&!state.videoActive&&!state.highContrast&&!state.reducedMotion&&!state.tabHidden
    }

    const armDragClickSuppress=()=>{
      dragSuppressClick=true
      if(dragSuppressTimer)window.clearTimeout(dragSuppressTimer)
      dragSuppressTimer=window.setTimeout(()=>{
        dragSuppressTimer=0
        dragSuppressClick=false
      },120)
    }

    const endDrag=(commit=false)=>{
      if(!draggingCat)return
      draggingCat=false
      delete root.dataset.siameseDragging
      if(commit)armDragClickSuppress()
      renderer.endDragCat(commit)
    }

    const beginDragItem=()=>{
      draggingItem=true
      renderer.setHover(null)
      root.dataset.siameseDragging='true'
      window.getSelection()?.removeAllRanges()
    }

    const endDragItem=(commit:boolean)=>{
      if(!draggingItem)return
      draggingItem=false
      delete root.dataset.siameseDragging
      renderer.endDragItem(commit)
    }

    const finishWornAccessory=(commit:boolean)=>{
      if(!wornAccessoryPress)return
      const {pointerId}=wornAccessoryPress
      wornAccessoryPress=null
      endDragItem(commit)
      renderer.setHover(null)
      armDragClickSuppress()
      try{if(root.hasPointerCapture(pointerId))root.releasePointerCapture(pointerId)}catch{}
    }

    const endAimYarn=(commit:boolean)=>{
      if(!aimingYarn)return
      const pid=aimYarnPointerId
      aimingYarn=false
      aimYarnPointerId=null
      delete root.dataset.siameseDragging
      armDragClickSuppress()
      renderer.endAimYarn(commit)
      if(pid!==null){
        try{if(root.hasPointerCapture(pid))root.releasePointerCapture(pid)}catch{}
      }
    }

    const cancelHold=()=>{
      if(holdTimer){window.clearTimeout(holdTimer);holdTimer=0}
      if(aimingYarn)endAimYarn(false)
      if(draggingCat)endDrag(false)
      if(wornAccessoryPress)finishWornAccessory(false)
      else if(draggingItem)endDragItem(false)
      if(holdTriggered){
        holdTriggered=false
        renderer.endHoldPet()
      }
      renderer.releasePressCat()
      pendingCatDown=null
      holdOrigin=null
    }

    const clearPointer=()=>{
      cancelHold()
      hoveredControlEl=null
      hoveredControlSince=0
      renderer.setHover(null)
      renderer.setPointer(0,0,false,false)
      renderer.cancelChase()
      delete root.dataset.siameseCursor
    }
    cancelResizeInteractionRef.current=()=>{
      clearPointer()
      if(renderer.isStealingActive())renderer.releaseStolenControl(true)
    }

    const onSelectStart=(event:Event)=>{
      if(aimingYarn||draggingCat||draggingItem||wornAccessoryPress||pendingCatDown||holdTriggered){
        event.preventDefault()
      }
    }

    const onPointerMove=(event:PointerEvent)=>{
      if(aimingYarn){
        if(aimYarnPointerId!==null&&event.pointerId!==aimYarnPointerId)return
        if(!canDragItems()||(event.buttons&1)===0||!renderer.isAimingYarn()){
          endAimYarn(false)
          return
        }
        renderer.notifyActivity()
        const {x,y}=toLocalCoords(event)
        renderer.moveAimYarn(x,y)
        return
      }
      if(wornAccessoryPress){
        if(event.pointerId!==wornAccessoryPress.pointerId)return
        if(!canDragItems()||(event.buttons&1)===0){
          finishWornAccessory(false)
          return
        }
        if(!draggingItem){
          const {accessory,clientX,clientY}=wornAccessoryPress
          if(Math.hypot(event.clientX-clientX,event.clientY-clientY)<6)return
          const {x,y}=toLocalCoords(event)
          if(!renderer.startDragWornAccessory(accessory,x,y)){
            finishWornAccessory(false)
            return
          }
          beginDragItem()
        }else if(!renderer.isDraggingItem()){
          finishWornAccessory(false)
          return
        }
      }
      if(draggingItem){
        if(!canDragItems()||(event.buttons&1)===0||!renderer.isDraggingItem()){
          endDragItem(false)
          return
        }
        renderer.notifyActivity()
        const {x,y}=toLocalCoords(event)
        renderer.moveDragItem(x,y)
        return
      }
      if(draggingCat){
        const state=latest.current
        if(!state.visible||state.videoActive||state.highContrast||(event.buttons&1)===0){
          endDrag(false)
          return
        }
        renderer.notifyActivity()
        const {x,y}=toLocalCoords(event)
        renderer.moveDragCat(x,y)
        return
      }
      const state=latest.current
      if(!state.visible||state.resizing||state.videoActive||state.highContrast){
        clearPointer()
        return
      }
      const {x,y}=toLocalCoords(event)
      const curLayout=layoutRef.current
      const overUi=isUiTarget(event.target)
      const inMainArea=x>=0&&x<=curLayout.width&&y>=curLayout.topbarBottom&&y<=curLayout.footerTop
      if(!overUi&&renderer.hitTest(x,y)==='yarn'){
        renderer.setPointer(x,y,inMainArea,overUi)
        hoveredControlEl=null
        hoveredControlSince=0
        renderer.setHover('yarn')
        return
      }
      if(isDragRegion(event.target)){
        // Moving onto the native titlebar drag region leaves the main area; update pointer so chase ends cleanly
        renderer.setPointer(x,y,false,true)
        hoveredControlEl=null
        renderer.setHover(null)
        return
      }
      renderer.notifyActivity()
      renderer.setPointer(x,y,inMainArea,overUi)
      if((pendingCatDown||holdTriggered)&&holdOrigin&&Math.hypot(x-holdOrigin.x,y-holdOrigin.y)>12){
        if(!state.reducedMotion&&renderer.startDragCat(holdOrigin.x,holdOrigin.y,holdOrigin.target)){
          renderer.releasePressCat()
          renderer.moveDragCat(x,y)
          if(holdTimer){window.clearTimeout(holdTimer);holdTimer=0}
          holdTriggered=false
          pendingCatDown=null
          holdOrigin=null
          draggingCat=true
          hoveredControlEl=null
          hoveredControlSince=0
          renderer.setHover(null)
          root.dataset.siameseDragging='true'
          window.getSelection()?.removeAllRanges()
          return
        }
        if(pendingCatDown&&Math.hypot(x-pendingCatDown.x,y-pendingCatDown.y)>24){
          if(holdTimer){window.clearTimeout(holdTimer);holdTimer=0}
          pendingCatDown=null
          holdOrigin=null
        }
      }
      if(inMainArea&&canDragItems()&&(renderer.hitTestItem(x,y)||renderer.hitTestWornAccessory(x,y,overUi))){
        hoveredControlEl=null
        hoveredControlSince=0
        renderer.setHover('item')
        return
      }
      if(!stolenEl&&!state.reducedMotion){
        const candidate=findStealableControl(event.target)
        if(candidate!==hoveredControlEl){
          hoveredControlEl=candidate
          hoveredControlSince=candidate?performance.now():0
        }
      }
      if(!inMainArea||overUi){
        renderer.setHover(null)
        return
      }
      renderer.setHover(renderer.hitTest(x,y))
    }

    const onPointerDown=(event:PointerEvent)=>{
      if(isDragRegion(event.target)){
        // 原生标题栏拖动开始时立即暂停短时画布重绘，避免与 DWM 拖动循环争抢帧队列
        dragQuietUntilRef.current=performance.now()+260
        cancelHold()
        hoveredControlEl=null
        renderer.setHover(null)
        return
      }
      renderer.notifyActivity()
      hoveredControlEl=null
      hoveredControlSince=0
      if(event.button!==0)return
      const state=latest.current
      if(!state.visible||state.resizing||state.videoActive||state.highContrast)return
      // 若正在靠近尚未叼起的控件被用户主动点击，立刻取消本次叼走，不干扰正常点击
      if(stolenEl&&!stolenEl.dataset.siameseCarried&&event.target instanceof Node&&stolenEl.contains(event.target)){
        renderer.releaseStolenControl(true)
        return
      }
      if(isUiTarget(event.target))return
      const selection=window.getSelection()
      if(selection&&selection.toString().length>0)return
      const {x,y}=toLocalCoords(event)
      const hit=renderer.hitTest(x,y)
      if(hit==='bowl'){
        renderer.triggerPour()
        if(state.reducedMotion)renderer.renderStatic()
      }else if(hit==='bell'){
        const nextEnabled=renderer.toggleCompanion()
        writeCompanionEnabled(nextEnabled)
        if(state.reducedMotion)renderer.renderStatic()
      }else if(hit==='carrier'){
        renderer.clickCarrier()
        if(state.reducedMotion)renderer.renderStatic()
      }else if(hit==='cat'){
        if(renderer.isThiefCatAt(x,y)){
          renderer.releaseStolenControl(false)
          return
        }
        cancelHold()
        const target=renderer.pressCat(x,y)
        if(!target)return
        pendingCatDown={x,y,target}
        holdOrigin=pendingCatDown
        holdTimer=window.setTimeout(()=>{
          holdTimer=0
          const st=latest.current
          if(!st.visible||st.videoActive||st.highContrast||st.tabHidden){
            pendingCatDown=null
            holdOrigin=null
            renderer.releasePressCat()
            return
          }
          holdTriggered=true
          pendingCatDown=null
          renderer.startHoldPet(x,y,target)
          if(st.reducedMotion)renderer.renderStatic()
        },280)
      }else if(hit&&hit!=='item'){
        renderer.interactProp(hit,x,y)
        if(state.reducedMotion)renderer.renderStatic()
      }
    }

    const onPointerUp=(event:PointerEvent)=>{
      if(aimingYarn){
        if(aimYarnPointerId!==null&&event.pointerId!==aimYarnPointerId)return
        const {x,y}=toLocalCoords(event)
        renderer.moveAimYarn(x,y)
        endAimYarn(canDragItems())
        return
      }
      if(wornAccessoryPress){
        if(event.pointerId!==wornAccessoryPress.pointerId)return
        const {x,y}=toLocalCoords(event)
        const {width,topbarBottom,footerTop}=layoutRef.current
        const dropTarget=document.elementFromPoint(event.clientX,event.clientY)
        const commit=draggingItem&&canDragItems()&&x>=0&&x<=width&&y>=topbarBottom&&y<=footerTop&&!isUiTarget(dropTarget)
        if(commit)renderer.moveDragItem(x,y)
        finishWornAccessory(commit)
        return
      }
      if(holdTimer){window.clearTimeout(holdTimer);holdTimer=0}
      holdOrigin=null
      renderer.releasePressCat()
      if(draggingItem){
        armDragClickSuppress()
        endDragItem(canDragItems())
      }else if(draggingCat){
        endDrag(true)
      }else if(holdTriggered){
        holdTriggered=false
        renderer.endHoldPet()
      }else if(pendingCatDown){
        const pt=pendingCatDown
        pendingCatDown=null
        renderer.petCat(pt.x,pt.y,pt.target)
        if(latest.current.reducedMotion)renderer.renderStatic()
      }
    }

    const onLostPointerCapture=(event:PointerEvent)=>{
      if(aimingYarn&&aimYarnPointerId===event.pointerId)endAimYarn(false)
      if(wornAccessoryPress?.pointerId===event.pointerId)finishWornAccessory(false)
    }

    const onPointerCancel=(event:PointerEvent)=>{
      if(aimingYarn&&aimYarnPointerId===event.pointerId)endAimYarn(false)
      if(!wornAccessoryPress||wornAccessoryPress.pointerId===event.pointerId)cancelHold()
    }

    const onKeyActivity=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&(aimingYarn||wornAccessoryPress||draggingItem||draggingCat)){
        cancelHold()
        return
      }
      renderer.notifyActivity()
      // 用户正在打字/输入时，猫咪保持安静不乱动
      if(!event.ctrlKey&&!event.metaKey&&!event.altKey){
        renderer.setUserBusy(true)
        renderer.setUserBusy(false)
      }
    }

    const onInputActivity=()=>{
      renderer.notifyActivity()
      renderer.setUserBusy(true)
      renderer.setUserBusy(false)
    }

    const onSelectionChange=()=>{
      const sel=window.getSelection()
      const hasSel=Boolean(sel&&sel.toString().length>0)
      renderer.setUserBusy(hasSel)
    }

    root.addEventListener('pointerdown',onCaptureRescue,true)
    root.addEventListener('click',onCaptureRescue,true)
    document.addEventListener('selectstart',onSelectStart)
    document.addEventListener('selectionchange',onSelectionChange)
    root.addEventListener('input',onInputActivity,{passive:true,capture:true})
    root.addEventListener('pointerenter',onPointerMove,{passive:true})
    root.addEventListener('pointermove',onPointerMove,{passive:true})
    root.addEventListener('pointerdown',onPointerDown,{passive:true})
    root.addEventListener('lostpointercapture',onLostPointerCapture,{passive:true})
    window.addEventListener('pointerup',onPointerUp,{passive:true})
    window.addEventListener('pointercancel',onPointerCancel,{passive:true})
    window.addEventListener('keydown',onKeyActivity,{passive:true})
    root.addEventListener('pointerleave',clearPointer,{passive:true})
    window.addEventListener('blur',clearPointer)
    window.addEventListener('resize',syncLayout,{passive:true})

    return()=>{
      cancelHold()
      if(dragSuppressTimer)window.clearTimeout(dragSuppressTimer)
      checkHoverStealRef.current=()=>{}
      if(returnCleanupTimer)window.clearTimeout(returnCleanupTimer)
      clearCarriedStyle(stolenEl)
      clearCarriedStyle(returningEl)
      stolenEl=null
      returningEl=null
      if(layoutPending)window.clearTimeout(layoutPending)
      if(scrollRaf){window.cancelAnimationFrame(scrollRaf);scrollRaf=0}
      mutations.disconnect()
      if(mainEl)mainEl.removeEventListener('scroll',onMainScroll,{capture:true})
      observer.disconnect()
      root.removeEventListener('pointerdown',onCaptureRescue,true)
      root.removeEventListener('click',onCaptureRescue,true)
      document.removeEventListener('selectstart',onSelectStart)
      document.removeEventListener('selectionchange',onSelectionChange)
      root.removeEventListener('input',onInputActivity,{capture:true})
      root.removeEventListener('pointerenter',onPointerMove)
      root.removeEventListener('pointermove',onPointerMove)
      root.removeEventListener('pointerdown',onPointerDown)
      root.removeEventListener('lostpointercapture',onLostPointerCapture)
      window.removeEventListener('pointerup',onPointerUp)
      window.removeEventListener('pointercancel',onPointerCancel)
      window.removeEventListener('keydown',onKeyActivity)
      root.removeEventListener('pointerleave',clearPointer)
      window.removeEventListener('blur',clearPointer)
      window.removeEventListener('resize',syncLayout)
      delete root.dataset.siameseDragging
      delete root.dataset.siameseCursor
      renderer.destroy()
      rendererRef.current=null
      syncLayoutRef.current=()=>{}
      cancelResizeInteractionRef.current=()=>{}
    }
  },[])

  // Phase 2: 水波纹由猫咪睡姿中心向外揭开新主题 UI
  useLayoutEffect(()=>{
    if(revealKey===undefined)return
    const canvas=revealCanvasRef.current
    const root=hostRef.current?.parentElement
    if(!canvas||!root||!visible||reducedMotion||highContrast||tabHidden){
      finishReveal()
      return
    }
    let done=false
    let raf=0
    let watchdog=0
    const complete=()=>{
      if(done)return
      done=true
      if(raf){cancelAnimationFrame(raf);raf=0}
      if(watchdog){window.clearTimeout(watchdog);watchdog=0}
      finishReveal()
    }
    let reveal:ReturnType<typeof createSiameseRevealRenderer>
    try{
      reveal=createSiameseRevealRenderer(canvas,tone,complete)
    }catch{
      complete()
      return
    }
    const sync=()=>reveal.resize(measureLayout(root))
    sync()
    const observer=new ResizeObserver(sync)
    observer.observe(root)

    let last=performance.now()
    const tick=(now:number)=>{
      if(done)return
      const dt=Math.min(Math.max((now-last)/1000,0.001),0.05)
      last=now
      reveal.step(dt)
      if(!done)raf=requestAnimationFrame(tick)
    }
    raf=requestAnimationFrame(tick)
    watchdog=window.setTimeout(complete,1800)

    return()=>{
      if(raf)cancelAnimationFrame(raf)
      if(watchdog)window.clearTimeout(watchdog)
      observer.disconnect()
      reveal.destroy()
    }
  },[revealKey,tone,visible,reducedMotion,highContrast,tabHidden,finishReveal])

  useLayoutEffect(()=>{
    const root=hostRef.current?.parentElement
    const picker=sidebarHost?.querySelector(SEASON_PICKER_SELECTOR)
    if(!root||!sidebarHost||!picker)return
    const sync=()=>{
      if(latest.current.resizing)return
      const layout=measureLayout(root)
      layoutRef.current=layout
      rendererRef.current?.resize(layout)
    }
    sync()
    const observer=new ResizeObserver(sync)
    observer.observe(picker)
    sidebarHost.addEventListener('scroll',sync,{passive:true})
    return()=>{
      observer.disconnect()
      sidebarHost.removeEventListener('scroll',sync)
    }
  },[sidebarHost,highContrast])

  const chooseSeason=(next:SiameseSeason)=>{
    setSeason(next)
    const renderer=rendererRef.current
    if(renderer){
      renderer.setSeason(next)
      const st=latest.current
      if(!st.visible||st.videoActive||st.reducedMotion||st.highContrast||st.tabHidden){
        renderer.renderStatic()
      }
    }
    try{window.localStorage.setItem(SEASON_STORAGE_KEY,next)}catch{}
  }

  useEffect(()=>{
    const root=hostRef.current?.parentElement
    if(!root)return
    root.dataset.siameseSeason=season
    const colors=siameseSeasonPalettes[tone][season]
    root.style.setProperty('--siamese-season-detail',colors.detail)
    root.style.setProperty('--siamese-season-border',colors.highlight)
    return()=>{
      delete root.dataset.siameseSeason
      root.style.removeProperty('--siamese-season-detail')
      root.style.removeProperty('--siamese-season-border')
    }
  },[season,tone])

  useEffect(()=>{
    const renderer=rendererRef.current
    if(!renderer)return
    renderer.setTone(tone)
    if(!visible||videoActive||reducedMotion||highContrast||tabHidden){
      renderer.cancelChase()
      renderer.renderStatic()
    }
  },[tone,visible,videoActive,reducedMotion,highContrast,tabHidden])

  useEffect(()=>{
    const renderer=rendererRef.current
    const root=hostRef.current?.parentElement
    if(!renderer||!root)return
    if(renderer.isStealingActive())renderer.releaseStolenControl(true)
    const measured=measureLayout(root)
    layoutRef.current=measured
    renderer.cancelChase()
    renderer.resize(measured)
    const switched=prevLayoutKeyRef.current!==layoutKey
    prevLayoutKeyRef.current=layoutKey
    if(!visible||videoActive||reducedMotion||highContrast||tabHidden){
      renderer.renderStatic()
      return
    }
    if(switched){
      // 切页时让新页面面板先就位（160ms），猫咪再跑/跳到避开可点击控件的新落点
      const timer=window.setTimeout(()=>{
        if(!root.isConnected)return
        const updated=measureLayout(root)
        layoutRef.current=updated
        renderer.resize(updated)
        renderer.onPageSwitch()
      },160)
      return()=>window.clearTimeout(timer)
    }
  },[layoutKey,visible,videoActive,reducedMotion,highContrast,tabHidden])

  useLayoutEffect(()=>{
    const wasResizing=prevResizingRef.current
    prevResizingRef.current=resizing
    if(resizing){
      cancelResizeInteractionRef.current()
      return
    }
    if(!wasResizing)return
    syncLayoutRef.current()
    const renderer=rendererRef.current
    if(!renderer)return
    if(!visible||videoActive||reducedMotion||highContrast||tabHidden){
      renderer.renderStatic()
    }else{
      renderer.step(0.001,true,effectiveFocused)
    }
  },[resizing,visible,videoActive,reducedMotion,highContrast,tabHidden,effectiveFocused])

  useEffect(()=>{
    const renderer=rendererRef.current
    if(!renderer||resizing)return
    if(!visible||videoActive||highContrast||tabHidden){
      renderer.cancelChase()
      renderer.renderStatic()
      return
    }
    // prefers-reduced-motion：仅保留 3.2s 轻呼吸，关闭所有位移与互动动画
    if(reducedMotion){
      renderer.cancelChase()
      renderer.renderStatic()
      let raf=0
      let lastDraw=performance.now()
      const tickBreath=(now:number)=>{
        raf=requestAnimationFrame(tickBreath)
        const elapsed=now-lastDraw
        if(elapsed<95)return
        const dt=Math.min(Math.max(elapsed/1000,0.001),0.12)
        lastDraw=now
        renderer.stepBreathOnly(dt)
      }
      raf=requestAnimationFrame(tickBreath)
      return()=>cancelAnimationFrame(raf)
    }
    let raf=0
    let lastDraw=performance.now()
    let lastScreenX=window.screenX
    let lastScreenY=window.screenY
    // 仅在整个应用失焦时降帧至 ~8 FPS（120ms），聚焦时约 36 FPS（28ms）；通过时间切片保证模拟速率恒定不变慢
    const minFrameMs=effectiveFocused?28:120
    const MAX_SLICE=0.05
    const MAX_CATCH_UP=0.25
    const tick=(now:number)=>{
      raf=requestAnimationFrame(tick)
      // 检测到窗口正在拖动位移（>=1px）时跳过画布重绘，停拖后 160ms 自动恢复
      if(Math.abs(window.screenX-lastScreenX)>=1||Math.abs(window.screenY-lastScreenY)>=1){
        lastScreenX=window.screenX
        lastScreenY=window.screenY
        dragQuietUntilRef.current=now+160
        lastDraw=now
        return
      }
      if(now<dragQuietUntilRef.current){
        lastDraw=now
        return
      }
      const elapsed=now-lastDraw
      if(elapsed<minFrameMs)return
      lastDraw=now
      checkHoverStealRef.current(now)
      let remaining=Math.min(Math.max(elapsed/1000,0.001),MAX_CATCH_UP)
      while(remaining>0){
        const sliceDt=Math.min(remaining,MAX_SLICE)
        remaining-=sliceDt
        const isLast=remaining<=0.0001
        if(isLast)remaining=0
        renderer.step(sliceDt,isLast,effectiveFocused)
      }
    }
    raf=requestAnimationFrame(tick)
    return()=>cancelAnimationFrame(raf)
  },[visible,resizing,videoActive,reducedMotion,highContrast,tabHidden,effectiveFocused])

  return <>
    {sidebarHost&&!highContrast&&createPortal(
      <section className="siamese-season-picker" role="group" aria-label="季节" data-scene-region="chrome" data-scene-key="siamese-seasons" data-scene-decoration="none">
        <div className="siamese-season-options">
          {SIAMESE_SEASONS.map(id=><button key={id} type="button" data-control="listItem" data-season={id} className="siamese-season-option" aria-pressed={id===season} onClick={()=>chooseSeason(id)}>
            <SeasonWatercolorIcon season={id} tone={tone}/>
            <span className="siamese-season-sr-only">{seasonLabels[id]}</span>
          </button>)}
        </div>
      </section>,sidebarHost,
    )}
    <div ref={hostRef} className="siamese-scene-host" aria-hidden="true">
      <canvas ref={canvasRef} className="siamese-canvas"/>
    </div>
    <div className="siamese-foreground-host" aria-hidden="true">
      <canvas ref={fgCanvasRef} className="siamese-canvas"/>
    </div>
    {revealKey!==undefined&&<div className="siamese-reveal-host" aria-hidden="true">
      <canvas ref={revealCanvasRef} className="siamese-canvas"/>
    </div>}
  </>
}

SiameseCatScene.Entrance=SiameseCatEntrance

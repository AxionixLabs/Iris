import type {ThemeTone} from '../types'
import {siamesePalettes,type SiameseCanvasPalette} from './palette'
import {
  drawBoxBack,
  drawBoxFront,
  drawButterflyProp,
  drawDaySkyBackdrop,
  drawFishProp,
  drawLaserProp,
  drawLeafProp,
  drawNightSkyBackdrop,
  drawSleepBubble,
  drawSunbeamProp,
  drawYarnProp,
  type BoxEntity,
  type ButterflyEntity,
  type FishEntity,
  type LaserEntity,
  type LeafEntity,
  type SunbeamEntity,
  type YarnEntity,
} from './decorations'

export interface SiameseSidebarRect{
  left:number
  top:number
  width:number
  height:number
  navBottom:number
}

export interface SiameseRect{
  x:number
  y:number
  width:number
  height:number
}

export interface SiameseLayout{
  width:number
  height:number
  sidebar:SiameseSidebarRect|null
  topbarBottom:number
  footerTop:number
  mainRect?:SiameseRect
  occluders?:SiameseRect[]
  mediaRects?:SiameseRect[]
}

export type SiameseCarryPhase='carrying'|'stashed'|'returning'|'cleared'
export interface SiameseCarryUpdate{
  phase:SiameseCarryPhase
  dx:number
  dy:number
  rot:number
}

export type SiameseHitTarget='cat'|'bowl'|'yarn'|'box'|'fish'|'butterfly'|'leaf'|'sunbeam'|null
export type SiameseCursorMode='default'|'pointer'|'mouse-toy'|'grabbing'

export interface SiameseRendererOptions{
  startSleeping?:boolean
  entrancePrelude?:{onCovered:()=>void}
  foregroundCanvas?:HTMLCanvasElement|null
}

export interface SiameseRevealRenderer{
  setTone(tone:ThemeTone):void
  resize(layout:SiameseLayout):void
  step(dt:number):void
  destroy():void
}

export interface SiameseRenderer{
  setTone(tone:ThemeTone):void
  resize(layout:SiameseLayout):void
  setHover(target:SiameseHitTarget):void
  setPointer(x:number,y:number,inside:boolean,overUi:boolean):void
  cancelChase():void
  hitTest(x:number,y:number):SiameseHitTarget
  petCat(x:number,y:number):void
  startHoldPet(x:number,y:number):void
  endHoldPet():void
  startDragCat(x:number,y:number):boolean
  moveDragCat(x:number,y:number):void
  endDragCat():void
  isDraggingCat():boolean
  interactProp(target:Exclude<SiameseHitTarget,'cat'|'bowl'|null>,x:number,y:number):void
  notifyActivity():void
  canStartSteal():boolean
  isStealingActive():boolean
  startStealControl(rect:SiameseRect,onUpdate:(update:SiameseCarryUpdate)=>void):boolean
  releaseStolenControl(instant?:boolean):void
  triggerPour():void
  renderStatic():void
  step(dt:number):void
  destroy():void
}

type CatState=
  |'sit-calm'
  |'sit-meow'
  |'yawn'
  |'groom'
  |'head-tilt'
  |'chase-tail'
  |'startle'
  |'loaf-happy'
  |'knead'
  |'belly-roll'
  |'sleeping'
  |'stretch'
  |'scratch'
  |'loaf-love'
  |'stroll'
  |'rubbing'
  |'enjoy'
  |'hold-pet'
  |'tsundere-swat'
  |'alert'
  |'chase'
  |'caught'
  |'bird-alert'
  |'chase-bird'
  |'bird-miss'
  |'butterfly-play'
  |'yarn-chase'
  |'leaf-catch'
  |'laser-stalk'
  |'laser-pounce'
  |'laser-confused'
  |'box-approach'
  |'box-inside'
  |'fish-approach'
  |'fish-eat'
  |'sunbeam-approach'
  |'walk-to-bowl'
  |'eating'
  |'satisfied'
  |'walk-home'
  |'hop-to-front'
  |'hop-to-back'
  |'steal-approach'
  |'steal-grab'
  |'steal-carry'
  |'steal-guard'
  |'steal-return'
  |'dragged'
  |'drag-fall'
  |'entry-peek'
  |'entry-run'
  |'entry-settle'
  |'entry-ripple'

type EyeMode='calm'|'happy'|'enjoy'|'closed'|'wide'|'pout'

interface Particle{
  kind:'heart'|'sparkle'|'purr'|'crumb'|'paw'|'alert'|'zzz'|'scratch'|'feather'|'question'|'pop'|'moon'
  x:number
  y:number
  vx:number
  vy:number
  life:number
  maxLife:number
  size:number
  rot:number
  vrot:number
}

interface FallingKibble{
  x:number
  y:number
  vx:number
  vy:number
  rot:number
  size:number
}

interface BirdEntity{
  phase:'none'|'falling'|'landed'|'flee'
  x:number
  y:number
  vx:number
  vy:number
  groundY:number
  facing:number
  wingPhase:number
  hopPhase:number
  timer:number
  squash:number
  alertPopped:boolean
}

const clamp=(v:number,lo:number,hi:number)=>v<lo?lo:v>hi?hi:v
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const damp=(cur:number,target:number,speed:number,dt:number)=>lerp(cur,target,1-Math.exp(-speed*dt))

type Pt=[number,number]
type LimbPts=[Pt,Pt,Pt]
type TailPts=[Pt,Pt,Pt]

interface GaitKeyframe{
  headX:number
  headY:number
  tilt:number
  rumpX:number
  rumpY:number
  arch:number
  tail:TailPts
  sh:Pt
  hip:Pt
  fl:LimbPts
  fr:LimbPts
  rl:LimbPts
  rr:LimbPts
  curlF:number
  shadow:number
}

// Tuck legs snugly inside the fluffy body while enlarging limb thickness another +20% (1.10 * 1.20 = 1.32)
const LEG_REACH=0.88
const LEG_WIDTH_SCALE=1.32

const catmullRom=(v0:number,v1:number,v2:number,v3:number,t:number)=>{
  const t2=t*t
  const t3=t2*t
  return 0.5*((2*v1)+(-v0+v2)*t+(2*v0-5*v1+4*v2-v3)*t2+(-v0+3*v1-3*v2+v3)*t3)
}

const catmullPt=(p0:Pt,p1:Pt,p2:Pt,p3:Pt,t:number):Pt=>[
  catmullRom(p0[0],p1[0],p2[0],p3[0],t),
  catmullRom(p0[1],p1[1],p2[1],p3[1],t),
]

const catmullTriplet=(a0:LimbPts,a1:LimbPts,a2:LimbPts,a3:LimbPts,t:number):LimbPts=>[
  catmullPt(a0[0],a1[0],a2[0],a3[0],t),
  catmullPt(a0[1],a1[1],a2[1],a3[1],t),
  catmullPt(a0[2],a1[2],a2[2],a3[2],t),
]

// 5 periodic feline gait keyframes matched to reference [1] -> [4] -> [7] -> [10] -> [13]
const GAIT_KFS:GaitKeyframe[]=[
  {
    headX:-36,headY:-48,tilt:0.12,rumpX:34,rumpY:-52,arch:-8,
    tail:[[10,-2],[30,6],[45,22]],
    sh:[-26,-26],hip:[28,-36],
    fl:[[-34,-14],[-44,-5],[-56,-2]],fr:[[-28,-15],[-38,-7],[-48,-4]],
    rl:[[36,-22],[49,-24],[54,-12]],rr:[[42,-24],[56,-27],[62,-16]],
    curlF:0,shadow:56,
  },
  {
    headX:-32,headY:-49,tilt:0.05,rumpX:28,rumpY:-50,arch:-15,
    tail:[[10,-6],[28,-14],[44,-14]],
    sh:[-24,-26],hip:[22,-34],
    fl:[[-24,-14],[-30,-5],[-41,-2]],fr:[[-18,-15],[-22,-6],[-32,-3.5]],
    rl:[[12,-20],[22,-14],[13,-7]],rr:[[20,-22],[31,-17],[23,-10]],
    curlF:0,shadow:48,
  },
  {
    headX:-28,headY:-53,tilt:0,rumpX:24,rumpY:-48,arch:-18,
    tail:[[10,-8],[24,-22],[32,-36]],
    sh:[-22,-28],hip:[18,-32],
    fl:[[-22,-18],[-29,-13],[-38,-10]],fr:[[-17,-19],[-22,-15],[-31,-13]],
    rl:[[4,-20],[14,-7],[2,-2]],rr:[[12,-22],[22,-9],[11,-4]],
    curlF:0.35,shadow:44,
  },
  {
    headX:-34,headY:-63,tilt:-0.12,rumpX:30,rumpY:-38,arch:-6,
    tail:[[10,0],[28,6],[46,4]],
    sh:[-25,-38],hip:[24,-24],
    fl:[[-31,-27],[-38,-22],[-35,-14]],fr:[[-24,-29],[-30,-25],[-27,-18]],
    rl:[[22,-14],[35,-6],[22,-2]],rr:[[29,-16],[42,-8],[30,-4]],
    curlF:0.9,shadow:50,
  },
  {
    headX:-41,headY:-59,tilt:-0.02,rumpX:38,rumpY:-46,arch:-3,
    tail:[[10,-2],[30,4],[48,10]],
    sh:[-28,-32],hip:[30,-30],
    fl:[[-42,-21],[-53,-13],[-64,-10]],fr:[[-36,-23],[-47,-16],[-58,-13]],
    rl:[[39,-18],[50,-12],[60,-7]],rr:[[44,-20],[57,-16],[68,-12]],
    curlF:0.2,shadow:60,
  },
]

const sampleGaitPose=(phase:number):GaitKeyframe=>{
  const n=GAIT_KFS.length
  const p=(((phase%1)+1)%1)*n
  const i1=Math.floor(p)%n
  const t=p-Math.floor(p)
  const k0=GAIT_KFS[(i1-1+n)%n]
  const k1=GAIT_KFS[i1]
  const k2=GAIT_KFS[(i1+1)%n]
  const k3=GAIT_KFS[(i1+2)%n]
  return{
    headX:catmullRom(k0.headX,k1.headX,k2.headX,k3.headX,t),
    headY:catmullRom(k0.headY,k1.headY,k2.headY,k3.headY,t),
    tilt:catmullRom(k0.tilt,k1.tilt,k2.tilt,k3.tilt,t),
    rumpX:catmullRom(k0.rumpX,k1.rumpX,k2.rumpX,k3.rumpX,t),
    rumpY:catmullRom(k0.rumpY,k1.rumpY,k2.rumpY,k3.rumpY,t),
    arch:catmullRom(k0.arch,k1.arch,k2.arch,k3.arch,t),
    tail:catmullTriplet(k0.tail,k1.tail,k2.tail,k3.tail,t),
    sh:catmullPt(k0.sh,k1.sh,k2.sh,k3.sh,t),
    hip:catmullPt(k0.hip,k1.hip,k2.hip,k3.hip,t),
    fl:catmullTriplet(k0.fl,k1.fl,k2.fl,k3.fl,t),
    fr:catmullTriplet(k0.fr,k1.fr,k2.fr,k3.fr,t),
    rl:catmullTriplet(k0.rl,k1.rl,k2.rl,k3.rl,t),
    rr:catmullTriplet(k0.rr,k1.rr,k2.rr,k3.rr,t),
    curlF:catmullRom(k0.curlF,k1.curlF,k2.curlF,k3.curlF,t),
    shadow:catmullRom(k0.shadow,k1.shadow,k2.shadow,k3.shadow,t),
  }
}

const computeSiameseScale=(layout:SiameseLayout)=>clamp(Math.min(layout.width/1080,layout.height/760),0.72,1.12)

const computeSiameseHome=(layout:SiameseLayout)=>{
  const w=Math.max(320,layout.width)
  const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
  const s=computeSiameseScale(layout)
  return{
    x:clamp(w-Math.round(148*s),200,w-88),
    y:clamp(fTop-Math.round(32*s),180,layout.height-22),
  }
}

const fillSiamesePaper=(ctx:CanvasRenderingContext2D,w:number,h:number,palette:SiameseCanvasPalette)=>{
  if(palette.paper==='#111626'){
    const sky=ctx.createLinearGradient(0,0,0,h)
    sky.addColorStop(0,'#0e1324')
    sky.addColorStop(0.54,'#111626')
    sky.addColorStop(1,'#1b243f')
    ctx.fillStyle=sky
    ctx.fillRect(0,0,w,h)
    const moonGrad=ctx.createRadialGradient(w*0.86,h*0.14,0,w*0.86,h*0.14,Math.max(w,h)*0.34)
    moonGrad.addColorStop(0,'rgba(248, 232, 180, 0.14)')
    moonGrad.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=moonGrad
    ctx.fillRect(0,0,w,h)
  }else{
    const daySky=ctx.createLinearGradient(0,0,0,h)
    daySky.addColorStop(0,'#fffaf3')
    daySky.addColorStop(0.55,palette.paper)
    daySky.addColorStop(1,'#faf4f0')
    ctx.fillStyle=daySky
    ctx.fillRect(0,0,w,h)
    const sunGrad=ctx.createRadialGradient(w*0.86,h*0.14,0,w*0.86,h*0.14,Math.max(w,h)*0.36)
    sunGrad.addColorStop(0,'rgba(255, 224, 152, 0.22)')
    sunGrad.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=sunGrad
    ctx.fillRect(0,0,w,h)
  }
  const gx=w*0.78
  const gy=h*0.78
  const gr=Math.max(w,h)*0.56
  const grad=ctx.createRadialGradient(gx,gy,0,gx,gy,gr)
  grad.addColorStop(0,palette.paperGlow)
  grad.addColorStop(1,'rgba(0,0,0,0)')
  ctx.fillStyle=grad
  ctx.fillRect(0,0,w,h)
}

const traceWaterRipplePath=(
  ctx:CanvasRenderingContext2D,
  cx:number,
  cy:number,
  radius:number,
  waveAmp:number,
  phase:number,
)=>{
  const segs=72
  ctx.beginPath()
  for(let i=0;i<=segs;i++){
    const a=(i/segs)*Math.PI*2
    const wobble=waveAmp>0.05
      ?Math.sin(a*10+phase)*waveAmp+Math.sin(a*17-phase*1.35)*waveAmp*0.38
      :0
    const r=Math.max(0.5,radius+wobble)
    const px=cx+Math.cos(a)*r
    const py=cy+Math.sin(a)*r
    if(i===0)ctx.moveTo(px,py)
    else ctx.lineTo(px,py)
  }
  ctx.closePath()
}

const computeRectCoverage=(target:SiameseRect,rects?:SiameseRect[])=>{
  if(!rects||rects.length===0||target.width<=0||target.height<=0)return 0
  let covered=0
  const total=9
  for(let gx=0;gx<3;gx++){
    const px=target.x+target.width*(0.2+gx*0.3)
    for(let gy=0;gy<3;gy++){
      const py=target.y+target.height*(0.2+gy*0.3)
      for(let i=0;i<rects.length;i++){
        const r=rects[i]
        if(px>=r.x&&px<=r.x+r.width&&py>=r.y&&py<=r.y+r.height){
          covered++
          break
        }
      }
    }
  }
  return covered/total
}

export function createSiameseRenderer(
  canvas:HTMLCanvasElement,
  initialTone:ThemeTone,
  onCursorChange?:(mode:SiameseCursorMode)=>void,
  options?:SiameseRendererOptions,
):SiameseRenderer{
  const context=canvas.getContext('2d')
  if(!context)throw new Error('2D Canvas 不可用')
  const bgCtx=context
  const fgCanvas=options?.foregroundCanvas??null
  const fgCtx=fgCanvas?fgCanvas.getContext('2d'):null
  let ctx:CanvasRenderingContext2D=bgCtx

  const isPrelude=Boolean(options?.entrancePrelude)
  let preludeSignalled=false
  let entryRippleProgress=0
  let entryRunStartDist=260
  let entryPeekSparkled=false
  let entryPeekSpotted=false
  let peekLookX=0
  let peekLookY=0

  // Foreground hop state (jump in front of occluding controls after 5s)
  let catOnForeground=false
  let fgDirty=false
  let occludedTimer=0
  let uncoveredTimer=0
  let foregroundTimer=0
  let hopCooldown=0
  let hopDepthScale=1
  let hopApexSwitched=false
  let hopLanded=false
  let hopAnticipationSparkled=false
  let hopResumeState:CatState='sit-calm'

  // Control-heist state (hover control >= 3s -> steal to sleeping corner -> click cat/button to spring back!)
  let stealCooldown=0
  const steal={
    active:false,
    grabbed:false,
    origCx:0,
    origCy:0,
    origW:0,
    origH:0,
    stashX:0,
    stashY:0,
    guardSparkleAccum:0,
    onUpdate:null as ((update:SiameseCarryUpdate)=>void)|null,
  }

  // Scruff-drag & gravity-drop physics state
  let dragActive=false
  let dragTargetX=0
  let dragTargetY=0
  let dragPrevX=0
  let dragSwingAngle=0
  let dragSwingVel=0
  let dragKickPhase=0
  let fallVy=0
  let fallTargetX=0
  let fallTargetY=0
  let dropPlayTimer=0
  let pendingReturnHome=false

  let tone:ThemeTone=initialTone
  let palette:SiameseCanvasPalette=siamesePalettes[tone]
  let layout:SiameseLayout={width:960,height:720,sidebar:null,topbarBottom:54,footerTop:692}
  let hover:SiameseHitTarget=null
  let cursorMode:SiameseCursorMode='default'
  let dpr=1
  let destroyed=false
  let time=0

  // Pointer & chase state
  const pointer={x:0,y:0,inside:false,overUi:false}
  let nearCatTimer=0
  let chaseActive=false
  let chaseCooldown=0

  const isNight=()=>tone==='dark'
  const sleepDurationForTone=()=>isNight()?(40+Math.random()*20):(20+Math.random()*10)
  const nextEventInterval=()=>isNight()?(22+Math.random()*10):(13+Math.random()*7)
  const deepSleepThreshold=()=>isNight()?35:75

  // Cat world & state
  let state:CatState=isPrelude?'entry-peek':options?.startSleeping?'sleeping':'loaf-happy'
  let stateTimer=0
  let stateDuration=isPrelude
    ?1.24
    :options?.startSleeping
      ?(initialTone==='dark'?(40+Math.random()*20):(6+Math.random()*4))
      :3.8
  let pendingNightSleep=false
  let pendingMorningGreet=false
  let boxNightSleepAccum=0
  let resumeState:CatState='loaf-happy'
  let x=800
  let y=640
  let initializedPos=false
  let facing=-1 // -1 facing left (like reference), +1 facing right
  let facingScale=1 // local art faces left when scaleX = +1

  // Continuous rig parameters
  let sitBlend=0
  let walkBlend=0
  let runBlend=0
  let strollTargetX=680
  let strollTargetY=640
  let stretchBlend=0
  let scratchBlend=0
  let scratchPhase=0
  let scratchStrokeMark=0
  let groomBlend=0
  let groomPhase=0
  let bellyBlend=0
  let bellyPhase=0
  let kneadBlend=0
  let kneadPhase=0
  let kneadPurrAccum=0
  let startleFluff=0
  let airplaneEars=0
  let jumpOffsetY=0
  let swatExtend=0
  let tailChaseSpin=0
  let headDrop=options?.startSleeping?0.36:0
  let headTilt=0
  let rubOffsetX=0
  let rubOffsetY=0
  let earFold=options?.startSleeping?0.16:0
  let mouthOpen=0
  let blushBoost=0
  let squashX=1
  let squashY=1
  let pawCycles=0
  let tailWagPhase=0
  let tailWagAmp=options?.startSleeping?0.05:0.14
  let eatPhase=0
  let pawPrintDist=0

  // Deep sleep (C4) & interactive petting (C1/C2)
  let inactivityTimer=0
  let deepSleep=false
  let sleepBubbleRadius=0
  let rapidClickCount=0
  let lastClickAt=-10
  let holdPetActive=false
  let holdPetAccum=0
  let tsundereTargetX=680
  let lastRandomEvent=''
  let randomEventCooldown=15.5
  let laserConfusedSpawned=false
  let laserWigglePhase=0
  let butterflySwatMark=0

  // Blinking
  let blinkCooldown=3.2
  let blinkProgress=0

  // Bowl & pouring
  let foodLevel=0
  let pourTimer=0
  let pourAccum=0
  let pourTriggeredWalk=false
  const kibbles:FallingKibble[]=[]
  const particles:Particle[]=[]
  let loveSpawnAccum=0
  let sleepSpawnAccum=0
  let enjoySpawnAccum=0
  let rubSpawnAccum=0
  let eatSpawnAccum=0
  let yawnPuffSpawned=false
  let stretchSparkleAccum=0

  // Random events: falling bird + B1 butterfly + B2 yarn + B3 leaf + B4 laser + B5 box + B6 fish
  let birdCatNoticed=false
  const bird:BirdEntity={
    phase:'none',
    x:0,
    y:0,
    vx:0,
    vy:0,
    groundY:0,
    facing:-1,
    wingPhase:0,
    hopPhase:0,
    timer:0,
    squash:1,
    alertPopped:false,
  }
  const butterfly:ButterflyEntity={
    phase:'none',kind:'butterfly',x:0,y:0,baseY:0,vx:0,vy:0,wingPhase:0,timer:0,swats:0,facing:-1,
  }
  const sunbeam:SunbeamEntity={
    phase:'none',x:0,y:0,rx:68,ry:18,alpha:0,timer:0,motePhase:0,
  }
  const yarn:YarnEntity={
    phase:'none',x:0,y:0,vx:0,rot:0,radius:14,timer:0,bats:0,trailX:[],trailY:[],
  }
  const leaf:LeafEntity={
    phase:'none',x:0,y:0,vx:0,vy:0,groundY:0,rot:0,swayPhase:0,timer:0,
  }
  const laser:LaserEntity={
    phase:'none',x:0,y:0,timer:0,jumpsLeft:0,pounceCount:0,jitterPhase:0,
  }
  const box:BoxEntity={
    phase:'none',x:0,y:0,alpha:0,scale:0.7,shake:0,timer:0,peekBoost:0,
  }
  const fish:FishEntity={
    phase:'none',x:0,y:0,vy:0,groundY:0,rot:0,squash:1,timer:0,bites:0,
  }

  const baseScale=()=>computeSiameseScale(layout)

  const homePoint=()=>computeSiameseHome(layout)

  const bowlPosition=()=>{
    const sb=layout.sidebar
    if(!sb||sb.width<60||sb.height<120)return null
    const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
    const bottomLimit=Math.min(fTop,sb.top+sb.height)-24
    const minTop=sb.navBottom+52
    if(bottomLimit<minTop-12)return null
    return{x:sb.left+sb.width*0.5,y:Math.max(minTop,bottomLimit)}
  }

  const feedTarget=()=>{
    const bowl=bowlPosition()
    if(!bowl)return homePoint()
    return{
      x:clamp(bowl.x+58,64,layout.width-80),
      y:bowl.y+4,
    }
  }

  const isRestingState=()=>state==='sleeping'||state==='loaf-love'

  const syncCursor=()=>{
    const catClickable=hover==='cat'&&!isRestingState()
    const propClickable=hover==='yarn'||hover==='box'||hover==='fish'||hover==='butterfly'||hover==='leaf'||hover==='sunbeam'
    const next:SiameseCursorMode=dragActive?'grabbing':chaseActive?'mouse-toy':(hover==='bowl'||catClickable||propClickable)?'pointer':'default'
    if(next!==cursorMode){
      cursorMode=next
      onCursorChange?.(next)
    }
  }

  const applySize=()=>{
    dpr=Math.min(window.devicePixelRatio||1,2)
    const cw=Math.max(1,Math.round(layout.width*dpr))
    const ch=Math.max(1,Math.round(layout.height*dpr))
    if(canvas.width!==cw||canvas.height!==ch){
      canvas.width=cw
      canvas.height=ch
    }
    if(fgCanvas&&(fgCanvas.width!==cw||fgCanvas.height!==ch)){
      fgCanvas.width=cw
      fgCanvas.height=ch
      fgDirty=true
    }
  }

  const enterState=(next:CatState,duration=0)=>{
    state=next
    stateTimer=0
    stateDuration=duration
    if(next==='sit-calm')resumeState='sit-calm'
    if(next==='loaf-happy')resumeState='loaf-happy'
    if(next==='yawn')yawnPuffSpawned=false
    if(next==='scratch')scratchStrokeMark=0
    syncCursor()
  }

  const spawnParticle=(p:Omit<Particle,'life'>)=>{
    if(particles.length>80)particles.shift()
    particles.push({...p,life:0})
  }

  const spawnPetBurst=(px:number,py:number)=>{
    for(let i=0;i<4;i++){
      spawnParticle({
        kind:'heart',
        x:px+(Math.random()-0.5)*38,
        y:py-16-Math.random()*16,
        vx:(Math.random()-0.5)*28,
        vy:-26-Math.random()*20,
        maxLife:1.15+Math.random()*0.45,
        size:9+Math.random()*5,
        rot:(Math.random()-0.5)*0.4,
        vrot:(Math.random()-0.5)*0.9,
      })
    }
    for(let i=0;i<3;i++){
      spawnParticle({
        kind:'sparkle',
        x:px+(Math.random()-0.5)*56,
        y:py-22-Math.random()*20,
        vx:(Math.random()-0.5)*38,
        vy:-18-Math.random()*22,
        maxLife:0.75+Math.random()*0.3,
        size:6+Math.random()*4,
        rot:Math.random()*Math.PI,
        vrot:1.6,
      })
    }
    spawnParticle({
      kind:'purr',
      x:px+(Math.random()>0.5?28:-28),
      y:py-36,
      vx:(Math.random()-0.5)*10,
      vy:-14,
      maxLife:0.9,
      size:12,
      rot:0,
      vrot:0,
    })
  }

  const startleBird=()=>{
    if(bird.phase!=='falling'&&bird.phase!=='landed')return
    bird.phase='flee'
    bird.timer=0
    const away=bird.x>=x?1:-1
    bird.facing=away
    bird.vx=away*168
    bird.vy=-215
    bird.squash=1.18
    if(!bird.alertPopped){
      bird.alertPopped=true
      spawnParticle({
        kind:'alert',
        x:bird.x,
        y:bird.y-24,
        vx:0,
        vy:-18,
        maxLife:0.55,
        size:10,
        rot:0,
        vrot:0,
      })
    }
    for(let i=0;i<3;i++){
      spawnParticle({
        kind:'feather',
        x:bird.x+(Math.random()-0.5)*16,
        y:bird.y-10,
        vx:(Math.random()-0.5)*40,
        vy:-14+Math.random()*18,
        maxLife:1.45+Math.random()*0.4,
        size:6.5+Math.random()*2.5,
        rot:Math.random()*Math.PI,
        vrot:(Math.random()-0.5)*2.5,
      })
    }
  }

  const spawnBird=()=>{
    const s=baseScale()
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+46:54
    const minX=Math.min(sbRight,layout.width-120)
    const maxX=Math.max(minX+20,layout.width-58)
    const preferLeft=x>minX+190*s
    const offset=(preferLeft?-1:1)*(135+Math.random()*75)*s
    const targetX=clamp(x+offset,minX,maxX)
    const minGroundY=Math.max(layout.topbarBottom+110,160)
    const maxGroundY=Math.max(minGroundY,layout.footerTop-22)
    const groundY=clamp(y+(Math.random()-0.5)*24,minGroundY,maxGroundY)

    bird.phase='falling'
    bird.x=clamp(targetX+(Math.random()-0.5)*26,minX,maxX)
    bird.y=layout.topbarBottom+14
    bird.vx=(Math.random()-0.5)*24
    bird.vy=42
    bird.groundY=groundY
    bird.facing=bird.x>x?-1:1
    bird.wingPhase=0
    bird.hopPhase=0
    bird.timer=0
    bird.squash=1
    bird.alertPopped=false
    birdCatNoticed=false
  }

  const hasActiveRandomEvent=()=>
    bird.phase!=='none'||butterfly.phase!=='none'||yarn.phase!=='none'||
    leaf.phase!=='none'||laser.phase!=='none'||box.phase!=='none'||fish.phase!=='none'||sunbeam.phase!=='none'

  const clearTransientProps=()=>{
    bird.phase='none'
    butterfly.phase='none'
    yarn.phase='none'
    yarn.trailX.length=0
    yarn.trailY.length=0
    leaf.phase='none'
    laser.phase='none'
    box.phase='none'
    box.alpha=0
    fish.phase='none'
    sunbeam.phase='none'
    sunbeam.alpha=0
  }

  const propBounds=()=>{
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+68:68
    const minX=Math.min(sbRight,layout.width-140)
    const maxX=Math.max(minX+40,layout.width-76)
    const minY=Math.max(layout.topbarBottom+88,150)
    const maxY=Math.max(minY+20,layout.footerTop-26)
    return{minX,maxX,minY,maxY}
  }

  const spawnButterfly=(kind:'butterfly'|'firefly'='butterfly')=>{
    const s=baseScale()
    const fromRight=x<layout.width*0.65
    butterfly.phase='flutter'
    butterfly.kind=kind
    butterfly.x=fromRight?layout.width+24:(layout.sidebar?layout.sidebar.left+layout.sidebar.width+10:10)
    butterfly.baseY=clamp(y-72*s,layout.topbarBottom+70,layout.footerTop-78)
    butterfly.y=butterfly.baseY
    const spd=kind==='firefly'?(44+Math.random()*18):(62+Math.random()*24)
    butterfly.vx=(fromRight?-1:1)*spd
    butterfly.vy=0
    butterfly.facing=fromRight?-1:1
    butterfly.wingPhase=0
    butterfly.timer=0
    butterfly.swats=0
  }

  const spawnSunbeam=()=>{
    const b=propBounds()
    const side=x>b.minX+200?-1:1
    sunbeam.phase='appear'
    sunbeam.x=clamp(x+side*(115+Math.random()*55),b.minX+56,b.maxX-56)
    sunbeam.y=clamp(y+(Math.random()-0.5)*32,b.minY+16,b.maxY)+2
    sunbeam.rx=72
    sunbeam.ry=18
    sunbeam.alpha=0
    sunbeam.timer=0
    sunbeam.motePhase=Math.random()*Math.PI*2
  }

  const spawnYarn=()=>{
    const s=baseScale()
    const b=propBounds()
    const fromLeft=x>layout.width*0.52
    const startX=fromLeft?(layout.sidebar?layout.sidebar.left+layout.sidebar.width+22:22):layout.width-20
    yarn.phase='rolling'
    yarn.x=startX
    yarn.y=clamp(y-10*s+(Math.random()-0.5)*28,b.minY+12,b.maxY)
    yarn.vx=(fromLeft?1:-1)*(165+Math.random()*45)
    yarn.rot=0
    yarn.radius=14
    yarn.timer=0
    yarn.bats=0
    yarn.trailX=[startX]
    yarn.trailY=[yarn.y+10*s]
  }

  const spawnLeaf=()=>{
    const b=propBounds()
    const targetX=clamp(x+(x>b.minX+160?-1:1)*(95+Math.random()*85),b.minX,b.maxX)
    leaf.phase='falling'
    leaf.x=targetX
    leaf.y=layout.topbarBottom+16
    leaf.vx=(Math.random()-0.5)*16
    leaf.vy=38+Math.random()*14
    leaf.groundY=clamp(y-4+(Math.random()-0.5)*28,b.minY+18,b.maxY)
    leaf.rot=Math.random()*Math.PI
    leaf.swayPhase=Math.random()*Math.PI*2
    leaf.timer=0
  }

  const spawnLaser=()=>{
    const b=propBounds()
    const side=x>b.minX+180?-1:1
    laser.phase='active'
    laser.x=clamp(x+side*(115+Math.random()*75),b.minX,b.maxX)
    laser.y=clamp(y-(6+Math.random()*22)+(Math.random()-0.5)*46,b.minY+12,b.maxY)
    laser.timer=0
    laser.jumpsLeft=2
    laser.pounceCount=0
    laser.jitterPhase=0
  }

  const spawnBox=()=>{
    const b=propBounds()
    const side=x>b.minX+210?-1:1
    box.phase='appear'
    box.x=clamp(x+side*(135+Math.random()*55),b.minX+36,b.maxX-36)
    box.y=clamp(y+(Math.random()-0.5)*30,b.minY+18,b.maxY)
    box.alpha=0
    box.scale=0.72
    box.shake=0
    box.timer=0
    box.peekBoost=0
  }

  const spawnFish=()=>{
    const b=propBounds()
    const side=x>b.minX+170?-1:1
    fish.phase='falling'
    fish.x=clamp(x+side*(105+Math.random()*65),b.minX,b.maxX)
    fish.y=layout.topbarBottom+16
    fish.vy=55
    fish.groundY=clamp(y-4+(Math.random()-0.5)*26,b.minY+18,b.maxY)
    fish.rot=-0.25+Math.random()*0.5
    fish.squash=1
    fish.timer=0
    fish.bites=0
  }

  const triggerNextRandomEvent=()=>{
    const candidates=isNight()
      ?['firefly','laser','laser','box','fish','leaf']
      :['bird','butterfly','sunbeam','yarn','leaf','box','fish']
    const pool=candidates.filter(k=>k!==lastRandomEvent)
    const picked=pool[Math.floor(Math.random()*pool.length)]??(isNight()?'firefly':'butterfly')
    lastRandomEvent=picked
    if(picked==='bird')spawnBird()
    else if(picked==='butterfly')spawnButterfly('butterfly')
    else if(picked==='firefly')spawnButterfly('firefly')
    else if(picked==='sunbeam')spawnSunbeam()
    else if(picked==='yarn')spawnYarn()
    else if(picked==='leaf')spawnLeaf()
    else if(picked==='laser')spawnLaser()
    else if(picked==='box')spawnBox()
    else spawnFish()
  }

  const popSleepBubble=(wakeCat:boolean)=>{
    if(!deepSleep&&sleepBubbleRadius<=0.6)return
    const u=0.78*baseScale()
    const bx=x-facingScale*46*u
    const by=y-48*u
    deepSleep=false
    sleepBubbleRadius=0
    inactivityTimer=0
    spawnParticle({
      kind:'pop',
      x:bx,
      y:by,
      vx:0,
      vy:-6,
      maxLife:0.48,
      size:10*u,
      rot:Math.random()*Math.PI,
      vrot:0,
    })
    if(wakeCat&&state==='sleeping'){
      sleepSpawnAccum=0
      squashX=0.9
      squashY=1.15
      jumpOffsetY=14*u
      startleFluff=0.85
      enterState('startle',1.25)
    }
  }

  const setTone=(nextTone:ThemeTone)=>{
    const changed=nextTone!==tone
    tone=nextTone
    palette=siamesePalettes[tone]
    if(!changed||isPrelude||!initializedPos)return
    const u=0.78*baseScale()
    const busy=
      chaseActive||pourTimer>0||holdPetActive||steal.active||dragActive||
      state==='eating'||state==='walk-to-bowl'||state==='alert'||
      state==='hop-to-front'||state==='hop-to-back'||state==='tsundere-swat'||state==='dragged'||state==='drag-fall'

    if(nextTone==='dark'){
      // Day -> Night: clear daytime props, yawn & curl up into peaceful night sleep
      startleBird()
      if(sunbeam.phase!=='none')sunbeam.phase='fade'
      if(butterfly.phase==='flutter'&&butterfly.kind==='butterfly')butterfly.phase='flee'
      randomEventCooldown=Math.max(randomEventCooldown,nextEventInterval())
      if(!busy){
        if(state==='sleeping'){
          stateDuration=Math.max(stateDuration,sleepDurationForTone())
        }else{
          pendingNightSleep=true
          pendingMorningGreet=false
          squashX=0.95
          squashY=1.06
          spawnParticle({
            kind:'moon',
            x:x-facingScale*18*u,
            y:y-96*u,
            vx:-6,
            vy:-14,
            maxLife:1.6,
            size:12,
            rot:-0.2,
            vrot:0.15,
          })
          enterState('yawn',2.35)
        }
      }
    }else{
      // Night -> Day: clear nocturnal props, big morning stretch & cheerful meow hello!
      if(laser.phase!=='none')laser.phase='none'
      if(butterfly.phase==='flutter'&&butterfly.kind==='firefly')butterfly.phase='flee'
      if(deepSleep)popSleepBubble(false)
      randomEventCooldown=Math.min(randomEventCooldown,nextEventInterval())
      if(!busy){
        pendingNightSleep=false
        for(let i=0;i<2;i++){
          spawnParticle({
            kind:'sparkle',
            x:x+(i===0?-22:22)*u,
            y:y-88*u,
            vx:(i===0?-10:10),
            vy:-18,
            maxLife:0.85,
            size:7.5,
            rot:0.2,
            vrot:1.6,
          })
        }
        if(state==='box-inside'){
          box.phase='fade'
          box.shake=4
          jumpOffsetY=20*u
          pendingMorningGreet=true
          enterState('stretch',2.3)
        }else if(state==='sleeping'||state==='loaf-happy'||state==='knead'||state==='loaf-love'||state==='belly-roll'){
          pendingMorningGreet=true
          squashX=0.94
          squashY=1.08
          enterState('stretch',2.4)
        }else{
          pendingMorningGreet=false
          squashX=0.94
          squashY=1.08
          enterState('sit-meow',1.85)
        }
      }
    }
  }

  const resize=(nextLayout:SiameseLayout)=>{
    const prevHome=homePoint()
    layout=nextLayout
    applySize()
    const nextHome=homePoint()
    if(!initializedPos){
      if(isPrelude){
        const u0=0.78*baseScale()
        x=layout.width+84*u0
        y=nextHome.y
        entryRunStartDist=Math.max(120,x-nextHome.x)
      }else{
        x=nextHome.x
        y=nextHome.y
      }
      initializedPos=true
    }else if(isPrelude){
      if(state==='entry-settle'||state==='entry-ripple'){
        x=nextHome.x
        y=nextHome.y
      }else{
        y=nextHome.y
      }
    }else if(
      state==='sit-calm'||state==='sit-meow'||state==='yawn'||
      state==='loaf-happy'||state==='sleeping'||state==='stretch'||
      state==='scratch'||state==='loaf-love'||state==='stroll'||state==='rubbing'||state==='enjoy'
    ){
      x+=nextHome.x-prevHome.x
      y+=nextHome.y-prevHome.y
      x=clamp(x,80,Math.max(80,layout.width-60))
      y=clamp(y,100,Math.max(100,layout.height-18))
    }
  }

  const setHover=(target:SiameseHitTarget)=>{
    if(hover!==target){
      hover=target
      syncCursor()
    }
  }

  const setPointer=(px:number,py:number,inside:boolean,overUi:boolean)=>{
    pointer.x=px
    pointer.y=py
    pointer.inside=inside
    pointer.overUi=overUi
    if(!inside&&chaseActive)cancelChase()
  }

  const cancelChase=()=>{
    nearCatTimer=0
    if(!chaseActive&&state!=='chase')return
    chaseActive=false
    syncCursor()
    if(state==='chase'){
      const home=homePoint()
      if(Math.hypot(home.x-x,home.y-y)>120)enterState('walk-home',0)
      else enterState('sit-calm',3.4)
    }
  }

  const hitTest=(px:number,py:number):SiameseHitTarget=>{
    const bowl=bowlPosition()
    if(bowl){
      if(Math.abs(px-bowl.x)<=40&&py>=bowl.y-30&&py<=bowl.y+18)return 'bowl'
    }
    const u=0.78*baseScale()
    // C3: Interactive props hit testing
    if(yarn.phase!=='none'&&Math.hypot(px-yarn.x,py-yarn.y)<=yarn.radius*u+16)return 'yarn'
    if(fish.phase==='landed'&&Math.hypot(px-fish.x,py-fish.y)<=26*u)return 'fish'
    if(butterfly.phase==='flutter'&&Math.hypot(px-butterfly.x,py-butterfly.y)<=26*u)return 'butterfly'
    if(leaf.phase!=='none'&&leaf.phase!=='blow'&&Math.hypot(px-leaf.x,py-leaf.y)<=24*u)return 'leaf'
    if((box.phase==='idle'||box.phase==='occupied')&&Math.abs(px-box.x)<=52*u&&py>=box.y-64*u&&py<=box.y+12*u){
      return 'box'
    }
    if((sunbeam.phase==='active'||sunbeam.phase==='appear')&&Math.abs(px-sunbeam.x)<=sunbeam.rx*u&&Math.abs(py-sunbeam.y)<=sunbeam.ry*u+16){
      return 'sunbeam'
    }
    const bodyCenterY=y-(38+sitBlend*12)*u
    const rx=(84+stretchBlend*24)*u
    const ry=(54+sitBlend*12)*u
    const dx=(px-x)/rx
    const dy=(py-bodyCenterY)/ry
    if(dx*dx+dy*dy<=1.1)return 'cat'
    return null
  }

  const notifyActivity=()=>{
    inactivityTimer=0
  }

  const startHoldPet=(px:number,py:number)=>{
    inactivityTimer=0
    if(deepSleep)popSleepBubble(false)
    if(state==='eating'||state==='walk-to-bowl'||state==='box-inside'||state==='entry-peek'||state==='entry-run'||state==='entry-settle'||state==='entry-ripple')return
    holdPetActive=true
    holdPetAccum=0.2
    if(chaseActive)cancelChase()
    startleBird()
    if(state!=='hold-pet'){
      resumeState=sitBlend>0.5?'sit-calm':'loaf-happy'
      enterState('hold-pet',0)
      squashX=1.08
      squashY=0.92
      spawnPetBurst(Number.isFinite(px)?px:x,Number.isFinite(py)?py:y-62*baseScale())
    }
  }

  const endHoldPet=()=>{
    if(!holdPetActive)return
    holdPetActive=false
    if(state==='hold-pet'){
      squashX=1.06
      squashY=0.94
      enterState('knead',2.6)
    }
  }

  const isDraggingCat=()=>dragActive

  const startDragCat=(px:number,py:number)=>{
    if(isPrelude)return false
    inactivityTimer=0
    if(steal.active)releaseStolenControl(false)
    if(chaseActive)cancelChase()
    if(holdPetActive)holdPetActive=false
    if(deepSleep)popSleepBubble(false)
    if(box.phase==='occupied'){box.phase='fade';box.shake=4}
    startleBird()

    const u=0.78*baseScale()
    dragActive=true
    catOnForeground=true
    foregroundTimer=0
    uncoveredTimer=0
    dropPlayTimer=0
    pendingReturnHome=false
    // Clear stale action blends & keep sitBlend=1 so release transitions seamlessly into drawSitCat without pose flashing
    sitBlend=1
    walkBlend=0
    runBlend=0
    stretchBlend=0
    bellyBlend=0
    scratchBlend=0
    groomBlend=0
    kneadBlend=0
    swatExtend=0
    rubOffsetX=0
    rubOffsetY=0
    headDrop=0
    headTilt=0
    dragTargetX=clamp(px,46,Math.max(46,layout.width-46))
    dragTargetY=clamp(py+123*u,layout.topbarBottom+132*u,Math.max(layout.topbarBottom+132*u,layout.footerTop-6))
    dragPrevX=x
    dragSwingAngle=0
    dragSwingVel=0
    squashX=0.90
    squashY=1.14
    enterState('dragged',0)
    syncCursor()
    return true
  }

  const moveDragCat=(px:number,py:number)=>{
    if(!dragActive)return
    inactivityTimer=0
    const u=0.78*baseScale()
    dragTargetX=clamp(px,46,Math.max(46,layout.width-46))
    dragTargetY=clamp(py+123*u,layout.topbarBottom+132*u,Math.max(layout.topbarBottom+132*u,layout.footerTop-6))
  }

  const endDragCat=()=>{
    if(!dragActive)return
    dragActive=false
    const s=baseScale()
    const u=0.78*s
    const home=homePoint()
    const feed=feedTarget()
    const hasFood=foodLevel>0.02||pourTimer>0

    if(hasFood&&bowlPosition()&&Math.hypot(x-feed.x,y-feed.y)<=105*s){
      // Shortcut: released right beside the filled food bowl -> settle at bowl & eat!
      fallTargetX=feed.x
      fallTargetY=feed.y
    }else{
      // Stay on the exact 2D planar drop spot (only nudging out of sidebar / protected media regions)
      const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+68*s:68*s
      const minSafeX=Math.min(sbRight,layout.width-90)
      const maxSafeX=Math.max(minSafeX+20,layout.width-74*s)
      const minSafeY=Math.max(layout.topbarBottom+104*u,138)
      const maxSafeY=Math.max(minSafeY,layout.footerTop-10)
      let safeX=clamp(x,minSafeX,maxSafeX)
      let safeY=clamp(y,minSafeY,maxSafeY)
      const testBox:SiameseRect={x:safeX-46*u,y:safeY-76*u,width:92*u,height:72*u}
      if(computeRectCoverage(testBox,layout.mediaRects)>0){
        safeX=home.x
        safeY=home.y
      }
      fallTargetX=safeX
      fallTargetY=safeY
    }

    fallVy=45
    enterState('drag-fall',0)
    syncCursor()
  }

  const interactProp=(target:Exclude<SiameseHitTarget,'cat'|'bowl'|null>,px:number,py:number)=>{
    inactivityTimer=0
    const u=0.78*baseScale()
    if(target==='yarn'&&yarn.phase!=='none'){
      const dir=px>=yarn.x?-1:1
      yarn.vx=dir*(210+Math.random()*55)
      yarn.phase='rolling'
      yarn.bats=Math.max(0,yarn.bats-1)
      yarn.timer=0
      spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y-12*u,vx:dir*24,vy:-22,maxLife:0.55,size:7,rot:0.2,vrot:2.0})
      if(state!=='eating'&&state!=='walk-to-bowl'&&state!=='yarn-chase'){
        enterState('yarn-chase',0)
      }
    }else if(target==='box'&&(box.phase==='idle'||box.phase==='occupied')){
      box.shake=6.5
      box.peekBoost=1
      spawnParticle({kind:'sparkle',x:box.x+(Math.random()-0.5)*28*u,y:box.y-58*u,vx:0,vy:-20,maxLife:0.55,size:7,rot:0.2,vrot:1.6})
      if(box.phase==='idle'&&state!=='eating'&&state!=='walk-to-bowl'&&state!=='box-approach'){
        enterState('box-approach',0)
      }else if(box.phase==='occupied'&&state==='box-inside'){
        squashX=0.92
        squashY=1.12
        spawnParticle({kind:'heart',x:box.x,y:box.y-66*u,vx:0,vy:-22,maxLife:1.0,size:8.5,rot:0,vrot:0.4})
      }
    }else if(target==='fish'&&fish.phase==='landed'){
      fish.squash=0.72
      fish.y=fish.groundY-14*u
      fish.vy=-70
      fish.phase='falling'
      spawnParticle({kind:'sparkle',x:fish.x,y:fish.y-10*u,vx:0,vy:-18,maxLife:0.5,size:6.5,rot:0.3,vrot:1.5})
      if(state!=='eating'&&state!=='walk-to-bowl'&&state!=='fish-eat'){
        enterState('fish-approach',0)
      }
    }else if(target==='butterfly'&&butterfly.phase==='flutter'){
      const dir=px>=butterfly.x?-1:1
      butterfly.vx=dir*110
      butterfly.baseY=clamp(py-24*u,layout.topbarBottom+68,layout.footerTop-72)
      butterfly.facing=dir
      spawnParticle({kind:'sparkle',x:butterfly.x,y:butterfly.y,vx:dir*14,vy:-16,maxLife:0.5,size:6,rot:0.2,vrot:1.8})
    }else if(target==='leaf'&&leaf.phase!=='none'){
      leaf.phase='falling'
      leaf.y=Math.max(layout.topbarBottom+32,leaf.y-36*u)
      leaf.vy=26
      leaf.vx=(px>=leaf.x?-1:1)*38
      spawnParticle({kind:'sparkle',x:leaf.x,y:leaf.y,vx:0,vy:-16,maxLife:0.45,size:5.5,rot:0.2,vrot:1.5})
    }else if(target==='sunbeam'&&sunbeam.phase!=='none'){
      sunbeam.timer=0
      spawnParticle({kind:'sparkle',x:sunbeam.x,y:sunbeam.y-24*u,vx:0,vy:-18,maxLife:0.65,size:7,rot:0.2,vrot:1.5})
      if(state!=='eating'&&state!=='walk-to-bowl'&&state!=='belly-roll'){
        enterState('sunbeam-approach',0)
      }
    }
  }

  const canStartSteal=()=>{
    if(isPrelude||steal.active||stealCooldown>0||chaseActive||pourTimer>0||holdPetActive||dragActive||!fgCtx)return false
    return(
      state==='sit-calm'||state==='sit-meow'||state==='yawn'||state==='groom'||
      state==='head-tilt'||state==='loaf-happy'||state==='knead'||state==='belly-roll'||
      state==='stretch'||state==='scratch'||state==='stroll'
    )
  }

  const isStealingActive=()=>steal.active

  const releaseStolenControl=(instant=false)=>{
    if(!steal.active)return
    const cb=steal.onUpdate
    const wasGrabbed=steal.grabbed
    const u=0.78*baseScale()
    steal.active=false
    steal.grabbed=false
    steal.onUpdate=null
    stealCooldown=24
    if(instant||!wasGrabbed){
      cb?.({phase:'cleared',dx:0,dy:0,rot:0})
      if(state==='steal-approach'||state==='steal-grab'||state==='steal-carry'||state==='steal-guard'||state==='steal-return'){
        enterState('sit-calm',2.8)
      }
      return
    }
    // Spring-bounce back!
    cb?.({phase:'returning',dx:0,dy:0,rot:0})
    squashX=0.88
    squashY=1.16
    jumpOffsetY=22*u
    startleFluff=0.75
    spawnParticle({kind:'sparkle',x:steal.origCx,y:steal.origCy,vx:0,vy:-18,maxLife:0.65,size:8,rot:0.2,vrot:1.8})
    spawnParticle({kind:'alert',x,y:y-88*u,vx:0,vy:-18,maxLife:0.55,size:10,rot:0,vrot:0})
    enterState('steal-return',0.54)
  }

  const startStealControl=(rect:SiameseRect,onUpdate:(update:SiameseCarryUpdate)=>void)=>{
    if(!canStartSteal())return false
    const u=0.78*baseScale()
    const home=homePoint()
    const mr=layout.mainRect
    // Choose a cozy stash spot right by the cat's sleeping corner, safely inside <main> so it never clips
    const padX=rect.width*0.5+18
    const padY=rect.height*0.5+18
    const minSx=mr?mr.x+padX:80
    const maxSx=mr?Math.max(minSx,mr.x+mr.width-padX):layout.width-80
    const minSy=mr?mr.y+padY:layout.topbarBottom+40
    const maxSy=mr?Math.max(minSy,mr.y+mr.height-padY):layout.footerTop-28

    steal.active=true
    steal.grabbed=false
    steal.origCx=rect.x+rect.width*0.5
    steal.origCy=rect.y+rect.height*0.5
    steal.origW=rect.width
    steal.origH=rect.height
    steal.stashX=clamp(home.x-36*u,minSx,maxSx)
    steal.stashY=clamp(home.y-16*u,minSy,maxSy)
    steal.guardSparkleAccum=0
    steal.onUpdate=onUpdate

    clearTransientProps()
    catOnForeground=true
    foregroundTimer=0
    uncoveredTimer=0
    squashX=0.90
    squashY=1.14
    spawnParticle({kind:'alert',x,y:y-88*u,vx:0,vy:-18,maxLife:0.55,size:10.5,rot:0,vrot:0})
    enterState('steal-approach',0)
    return true
  }

  const petCat=(px:number,py:number)=>{
    inactivityTimer=0
    if(steal.active){
      releaseStolenControl(false)
      return
    }
    const u=0.78*baseScale()
    const burstX=Number.isFinite(px)?px:x
    const burstY=Number.isFinite(py)?py:y-68*u
    if(deepSleep&&state==='sleeping'){
      popSleepBubble(true)
      return
    }
    const wasSleeping=state==='sleeping'
    if(chaseActive)cancelChase()
    startleBird()

    // C1: Detect rapid consecutive clicks (3+ clicks within 1.4s) -> playful tsundere swat & scurry away!
    if(time-lastClickAt<=1.4){
      rapidClickCount++
    }else{
      rapidClickCount=1
    }
    lastClickAt=time

    if(rapidClickCount>=3&&!wasSleeping&&state!=='eating'&&state!=='walk-to-bowl'&&state!=='box-inside'){
      rapidClickCount=0
      const b=propBounds()
      const awayDir=burstX>=x?-1:1
      facing=-awayDir
      tsundereTargetX=clamp(x+awayDir*(92+Math.random()*42)*baseScale(),b.minX+24,b.maxX-24)
      swatExtend=1
      squashX=0.90
      squashY=1.12
      spawnParticle({
        kind:'alert',
        x:x+facing*24*u,
        y:y-82*u,
        vx:facing*12,
        vy:-20,
        maxLife:0.55,
        size:10,
        rot:0,
        vrot:0,
      })
      enterState('tsundere-swat',1.55)
      return
    }

    squashX=wasSleeping?0.9:1.15
    squashY=wasSleeping?1.14:0.86
    spawnPetBurst(burstX,burstY)
    if(
      state==='sit-calm'||state==='sit-meow'||state==='yawn'||state==='groom'||
      state==='head-tilt'||state==='chase-tail'||state==='startle'||
      state==='loaf-happy'||state==='knead'||state==='belly-roll'||state==='sleeping'||state==='stretch'||
      state==='scratch'||state==='loaf-love'||state==='stroll'||state==='rubbing'||state==='enjoy'
    ){
      if(wasSleeping)sleepSpawnAccum=0
      if(state!=='enjoy'&&state!=='rubbing')resumeState=wasSleeping?'loaf-happy':(sitBlend>0.5?'sit-calm':'loaf-happy')
      enterState('enjoy',2.8)
    }
  }

  const triggerPour=()=>{
    const bowl=bowlPosition()
    if(!bowl)return
    if(steal.active)releaseStolenControl(false)
    if(chaseActive)cancelChase()
    startleBird()
    nearCatTimer=0
    pourTimer=1.25
    pourAccum=0
    pourTriggeredWalk=false
    squashX=1.06
    squashY=0.94
    if(state==='eating')stateTimer=0
  }

  // Hand-drawn sketchy primitives
  const drawSoftShade=(cx:number,cy:number,rx:number,ry:number,rot:number,alpha=1)=>{
    if(alpha<=0.01)return
    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(rot)
    ctx.scale(1,ry/Math.max(1,rx))
    const grad=ctx.createRadialGradient(0,0,rx*0.06,0,0,rx)
    grad.addColorStop(0,palette.shade)
    grad.addColorStop(1,palette.shadeSoft)
    ctx.globalAlpha*=alpha
    ctx.fillStyle=grad
    ctx.beginPath()
    ctx.arc(0,0,rx,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  const drawSoftBlush=(cx:number,cy:number,rx:number,ry:number,rot:number,alpha=1)=>{
    if(alpha<=0.01)return
    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(rot)
    ctx.scale(1,ry/Math.max(1,rx))
    const grad=ctx.createRadialGradient(0,0,rx*0.05,0,0,rx)
    grad.addColorStop(0,palette.blush)
    grad.addColorStop(1,palette.blushSoft)
    ctx.globalAlpha*=alpha
    ctx.fillStyle=grad
    ctx.beginPath()
    ctx.arc(0,0,rx,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  const drawDot=(dx:number,dy:number,r:number,color=palette.outline)=>{
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.arc(dx,dy,r,0,Math.PI*2)
    ctx.fill()
  }

  const drawHeartShape=(hx:number,hy:number,size:number,rot:number,alpha:number)=>{
    ctx.save()
    ctx.translate(hx,hy)
    ctx.rotate(rot)
    ctx.globalAlpha*=alpha
    ctx.beginPath()
    ctx.moveTo(0,size*0.35)
    ctx.bezierCurveTo(-size*0.8,-size*0.2,-size*0.58,-size*0.92,0,-size*0.42)
    ctx.bezierCurveTo(size*0.58,-size*0.92,size*0.8,-size*0.2,0,size*0.35)
    ctx.closePath()
    ctx.fillStyle=palette.heartFill
    ctx.fill()
    ctx.strokeStyle=palette.heartStroke
    ctx.lineWidth=2.0
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.stroke()
    ctx.restore()
  }

  const drawSparkleShape=(sx:number,sy:number,size:number,rot:number,alpha:number)=>{
    ctx.save()
    ctx.translate(sx,sy)
    ctx.rotate(rot)
    ctx.globalAlpha*=alpha
    ctx.strokeStyle=palette.sparkle
    ctx.lineWidth=2.0
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(-size,0)
    ctx.lineTo(size,0)
    ctx.moveTo(0,-size)
    ctx.lineTo(0,size)
    ctx.stroke()
    ctx.restore()
  }

  const drawBowl=(bx:number,by:number)=>{
    ctx.save()
    const isHovered=hover==='bowl'
    const strokeCol=isHovered?palette.bowlHoverOutline:palette.outline

    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(bx,by+3,28,5.8,0,0,Math.PI*2)
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(bx-27,by-12)
    ctx.quadraticCurveTo(bx-28,by-2,bx-23,by+1)
    ctx.quadraticCurveTo(bx,by+6.5,bx+23,by+1)
    ctx.quadraticCurveTo(bx+28,by-2,bx+27,by-12)
    ctx.closePath()
    ctx.fillStyle=palette.bowlFill
    ctx.fill()

    ctx.save()
    ctx.clip()
    ctx.fillStyle=palette.bowlShade
    ctx.beginPath()
    ctx.ellipse(bx+15,by-2,17,15,0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()

    ctx.beginPath()
    ctx.ellipse(bx,by-12,27,7.5,0,0,Math.PI*2)
    ctx.fillStyle=palette.bowlRim
    ctx.fill()

    if(foodLevel>0.02){
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(bx,by-12,24,6.4,0,0,Math.PI*2)
      ctx.clip()
      const moundH=foodLevel*11
      const nuggets:[number,number,number][]=[
        [-13,-10,4.2],[-5,-11.5,4.5],[4,-11.2,4.4],[13,-10.2,4.1],
        [-9,-13,4.3],[0,-14,4.7],[9,-13.2,4.2],
        [-4,-15.5,4.1],[5,-15.2,4.0],[0,-16.8,3.8],
      ]
      for(let i=0;i<nuggets.length;i++){
        const [ox,oy,r]=nuggets[i]
        if(foodLevel<(i/nuggets.length)*0.85)continue
        const ny=oy+(1-foodLevel)*6-moundH*0.28
        ctx.fillStyle=i%2===0?palette.kibble:palette.kibbleDark
        ctx.beginPath()
        ctx.ellipse(bx+ox,by+ny,r,r*0.74,(i%3-1)*0.3,0,Math.PI*2)
        ctx.fill()
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.15
        ctx.stroke()
      }
      ctx.restore()
    }

    if(isHovered){
      ctx.strokeStyle=palette.bowlHoverTint
      ctx.lineWidth=4.8
      ctx.lineCap='round'
      ctx.lineJoin='round'
      ctx.beginPath()
      ctx.ellipse(bx,by-12,27,7.5,0,0,Math.PI*2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(bx-27,by-11)
      ctx.quadraticCurveTo(bx-27.5,by-2,bx-22.5,by+1)
      ctx.quadraticCurveTo(bx,by+6.2,bx+23,by+1)
      ctx.quadraticCurveTo(bx+27.5,by-2,bx+27,by-11)
      ctx.stroke()
    }

    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.2
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.ellipse(bx,by-12,27,7.5,0,0.22,Math.PI-0.25)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(bx,by-12,27,7.5,0,Math.PI+0.2,Math.PI*2-0.28)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(bx-27,by-11)
    ctx.quadraticCurveTo(bx-27.5,by-2,bx-22.5,by+1)
    ctx.quadraticCurveTo(bx-8,by+4.6,bx+2,by+4.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(bx+9,by+4)
    ctx.quadraticCurveTo(bx+18,by+2.8,bx+23,by+1)
    ctx.quadraticCurveTo(bx+27.5,by-2,bx+27,by-11)
    ctx.stroke()
    drawDot(bx+5.5,by+4.3,1.15,strokeCol)

    ctx.strokeStyle=strokeCol
    ctx.lineWidth=1.5
    ctx.beginPath()
    ctx.moveTo(bx-4,by-1.5)
    ctx.lineTo(bx-2.8,by-3.5)
    ctx.lineTo(bx-1,by-2)
    ctx.moveTo(bx+1,by-2)
    ctx.lineTo(bx+2.8,by-3.5)
    ctx.lineTo(bx+4,by-1.5)
    ctx.stroke()
    drawDot(bx-2.2,by+0.2,0.95,palette.eye)
    drawDot(bx+2.2,by+0.2,0.95,palette.eye)
    ctx.restore()

    for(const k of kibbles){
      ctx.save()
      ctx.translate(k.x,k.y)
      ctx.rotate(k.rot)
      ctx.fillStyle=palette.kibble
      ctx.beginPath()
      ctx.ellipse(0,0,k.size,k.size*0.76,0,0,Math.PI*2)
      ctx.fill()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.2
      ctx.stroke()
      ctx.restore()
    }

    if(pourTimer>0){
      const p=1-pourTimer/1.25
      const entry=clamp(p/0.18,0,1)
      const exit=clamp((1-p)/0.22,0,1)
      const bagAlpha=Math.min(entry,exit)
      const shake=Math.sin(p*Math.PI*10)*2.2
      const bagX=bx+30+shake*0.6
      const bagY=by-54+shake-(1-entry)*14
      const tilt=-0.72+Math.sin(p*Math.PI*8)*0.07

      ctx.save()
      ctx.globalAlpha=bagAlpha
      ctx.translate(bagX,bagY)
      ctx.rotate(tilt)
      ctx.beginPath()
      ctx.roundRect(-14,-19,28,34,6)
      ctx.fillStyle=palette.bagFill
      ctx.fill()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=2
      ctx.stroke()

      ctx.fillStyle=palette.bagAccent
      ctx.beginPath()
      ctx.roundRect(-10,-7,20,13,3)
      ctx.fill()

      drawDot(0,0,2.3,palette.outline)
      drawDot(-3.2,-3.2,1.1,palette.outline)
      drawDot(0,-4.1,1.1,palette.outline)
      drawDot(3.2,-3.2,1.1,palette.outline)
      ctx.restore()
    }
  }

  const drawBird=()=>{
    if(bird.phase==='none')return
    const u=0.78*baseScale()
    const hopOffset=bird.phase==='landed'?Math.abs(Math.sin(bird.hopPhase))*9*u:0
    const drawY=bird.y-hopOffset
    const flying=bird.phase==='falling'||bird.phase==='flee'
    const flap=flying?Math.sin(bird.wingPhase)*0.95:Math.sin(time*3)*0.08

    ctx.save()
    // Ground shadow when near ground
    if(bird.phase==='landed'||bird.phase==='falling'){
      const distGround=Math.max(0,bird.groundY-drawY)
      const shadowAlpha=clamp(1-distGround/140,0.12,1)
      ctx.save()
      ctx.globalAlpha*=shadowAlpha
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(bird.x,bird.groundY+2,13*u,3.8*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }

    ctx.translate(bird.x,drawY)
    ctx.scale(-bird.facing*(2-bird.squash),bird.squash)

    // Tiny stick legs when landed
    if(!flying){
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.8*u
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.moveTo(-3*u,-4*u)
      ctx.lineTo(-4*u,0)
      ctx.lineTo(-7*u,0)
      ctx.moveTo(3*u,-4*u)
      ctx.lineTo(3*u,0)
      ctx.lineTo(0,0)
      ctx.stroke()
    }

    // Little tail feathers
    ctx.beginPath()
    ctx.moveTo(9*u,-10*u)
    ctx.quadraticCurveTo(18*u,-15*u,17*u,-9*u)
    ctx.quadraticCurveTo(15*u,-5*u,9*u,-7*u)
    ctx.closePath()
    ctx.fillStyle=palette.birdWing
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.2*u
    ctx.lineCap='round'
    ctx.stroke()

    // Plump round bird body
    ctx.beginPath()
    ctx.ellipse(0,-11*u,12*u,10.5*u,-0.08,0,Math.PI*2)
    ctx.fillStyle=palette.birdBody
    ctx.fill()

    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.5*u
    ctx.beginPath()
    ctx.ellipse(0,-11*u,12*u,10.5*u,-0.08,0.22,Math.PI*1.9)
    ctx.stroke()

    // Flapping wing
    ctx.save()
    ctx.translate(2*u,-12*u)
    ctx.rotate(flap)
    ctx.beginPath()
    ctx.ellipse(2*u,1*u,7.5*u,4.8*u,0.25,0,Math.PI*2)
    ctx.fillStyle=palette.birdWing
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.1*u
    ctx.stroke()
    ctx.restore()

    // Tiny beak (facing left in local space)
    ctx.beginPath()
    ctx.moveTo(-11*u,-13*u)
    ctx.lineTo(-16.5*u,-11*u)
    ctx.lineTo(-11*u,-9*u)
    ctx.closePath()
    ctx.fillStyle=palette.birdBeak
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.7*u
    ctx.lineJoin='round'
    ctx.stroke()

    // Rosy cheek & dot eye
    ctx.fillStyle=palette.birdBlush
    ctx.beginPath()
    ctx.ellipse(-6.5*u,-9.5*u,3.2*u,2.0*u,0,0,Math.PI*2)
    ctx.fill()
    drawDot(-7.5*u,-13*u,1.6*u,palette.outline)

    ctx.restore()
  }

  // Delicate reference fluff ticks (angled soft short strokes)
  const drawCatFluffTicks=(tx:number,ty:number,angle:number,count:number,lw:number,scale=1)=>{
    const c=Math.cos(angle)
    const s=Math.sin(angle)
    ctx.save()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.72
    ctx.lineCap='round'
    for(let i=0;i<count;i++){
      const oy=(i-(count-1)*0.5)*4.4*scale
      const px=tx+(-oy*s)
      const py=ty+(oy*c)
      const dx=2.1*scale*c
      const dy=2.1*scale*s
      ctx.beginPath()
      ctx.moveTo(px-dx,py-dy)
      ctx.lineTo(px+dx,py+dy)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Soft open-seam marshmallow front paw bun (matches caca30c0.jpg & 548ead88.jpg)
  const drawSoftPawBun=(px:number,py:number,rx:number,ry:number,lw:number,u:number,showTicks:boolean)=>{
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(px+rx*0.08,py+ry*0.16,rx*0.88,ry*0.82,0,0.92)
    ctx.restore()

    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineWidth=lw*0.88
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,Math.PI*1.28,Math.PI*1.64)
    ctx.stroke()
    ctx.lineWidth=lw*0.94
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,Math.PI*0.14,Math.PI*0.88)
    ctx.stroke()

    if(showTicks){
      drawCatFluffTicks(px-rx*0.94,py-ry*0.08,0.25,2,lw*0.65,0.72*u)
    }
  }

  // Smooth kink-free articulated feline limb tucked deeper into body with +20% thicker plush proportions
  const drawArticulatedCatLimb=(
    root:Pt,
    mid:Pt,
    wrist:Pt,
    paw:Pt,
    widths:[number,number,number],
    isFar:boolean,
    curl:number,
    u:number,
    lw:number,
  )=>{
    const scalePt=(p:Pt):Pt=>[
      (root[0]+(p[0]-root[0])*LEG_REACH)*u,
      (root[1]+(p[1]-root[1])*LEG_REACH)*u,
    ]
    const rPt:Pt=[root[0]*u,root[1]*u]
    const mPt=scalePt(mid)
    const wPt=scalePt(wrist)
    const pPt=scalePt(paw)
    const ws:[number,number,number,number]=[
      widths[0]*LEG_WIDTH_SCALE*u,
      widths[1]*LEG_WIDTH_SCALE*u,
      widths[2]*LEG_WIDTH_SCALE*u,
      widths[2]*1.04*LEG_WIDTH_SCALE*u,
    ]

    const evalQuadPts=(a:Pt,b:Pt,c:Pt,steps:number):Pt[]=>{
      const res:Pt[]=[]
      for(let i=0;i<=steps;i++){
        const t=i/steps
        const k=1-t
        res.push([k*k*a[0]+2*k*t*b[0]+t*t*c[0],k*k*a[1]+2*k*t*b[1]+t*t*c[1]])
      }
      return res
    }

    const m01:Pt=[(rPt[0]+mPt[0])*0.5,(rPt[1]+mPt[1])*0.5]
    const m12:Pt=[(mPt[0]+wPt[0])*0.5,(mPt[1]+wPt[1])*0.5]
    const segA=evalQuadPts(rPt,m01,m12,10)
    const segB=evalQuadPts(m12,wPt,pPt,12)
    const center:Pt[]=segA.slice(0,-1).concat(segB)
    const nPts=center.length

    const left:Pt[]=[]
    const right:Pt[]=[]
    let prevNx=0
    let prevNy=0
    let hasPrev=false
    for(let i=0;i<nPts;i++){
      const a=center[Math.max(0,i-1)]
      const b=center[Math.min(nPts-1,i+1)]
      const tx=b[0]-a[0]
      const ty=b[1]-a[1]
      const d=Math.max(1e-4,Math.hypot(tx,ty))
      let nx=-ty/d
      let ny=tx/d
      if(hasPrev&&nx*prevNx+ny*prevNy<0){
        nx=-nx
        ny=-ny
      }
      prevNx=nx
      prevNy=ny
      hasPrev=true
      const frac=i/Math.max(1,nPts-1)
      let w:number
      if(frac<0.5)w=ws[0]+(ws[1]-ws[0])*(frac*2)
      else if(frac<0.82)w=ws[1]+(ws[2]-ws[1])*((frac-0.5)/0.32)
      else w=ws[2]+(ws[3]-ws[2])*((frac-0.82)/0.18)
      left.push([center[i][0]+nx*w,center[i][1]+ny*w])
      right.push([center[i][0]-nx*w,center[i][1]-ny*w])
    }

    const endTx=center[nPts-1][0]-center[nPts-2][0]
    const endTy=center[nPts-1][1]-center[nPts-2][1]
    const endD=Math.max(1e-4,Math.hypot(endTx,endTy))
    const ux=endTx/endD
    const uy=endTy/endD
    const pr=ws[3]
    const capPts:Pt[]=[]
    for(let k=1;k<12;k++){
      const ang=(k/12)*Math.PI
      capPts.push([
        pPt[0]+(prevNx*Math.cos(ang)+ux*Math.sin(ang))*pr,
        pPt[1]+(prevNy*Math.cos(ang)+uy*Math.sin(ang))*pr,
      ])
    }

    ctx.beginPath()
    ctx.moveTo(left[0][0],left[0][1])
    for(let i=1;i<left.length;i++)ctx.lineTo(left[i][0],left[i][1])
    for(let i=0;i<capPts.length;i++)ctx.lineTo(capPts[i][0],capPts[i][1])
    for(let i=right.length-1;i>=0;i--)ctx.lineTo(right[i][0],right[i][1])
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    ctx.save()
    ctx.clip()
    drawSoftShade(pPt[0],pPt[1],ws[3]*1.55,ws[3]*1.25,Math.atan2(uy,ux),isFar?1.02:0.78)
    if(isFar)drawSoftShade(rPt[0],rPt[1]+3*u,ws[0]*1.35,ws[0]*1.35,0,0.62)
    ctx.restore()

    const startIdx=Math.max(1,Math.floor(nPts*0.38))
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.78
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.moveTo(left[startIdx][0],left[startIdx][1])
    for(let i=startIdx+1;i<left.length;i++)ctx.lineTo(left[i][0],left[i][1])
    for(let i=0;i<capPts.length;i++)ctx.lineTo(capPts[i][0],capPts[i][1])
    for(let i=right.length-1;i>=startIdx;i--)ctx.lineTo(right[i][0],right[i][1])
    ctx.stroke()

    if(curl>0.55&&!isFar){
      drawSoftBlush(pPt[0]-prevNx*1.2*u,pPt[1]-prevNy*1.2*u,3.4*LEG_WIDTH_SCALE*u,2.3*LEG_WIDTH_SCALE*u,0,Math.min(1,curl)*0.72)
    }
  }

  // 3 tiny slanted fur-tuft strokes placed mathematically ON an ellipse arc (exact motif of media_1796960916625_bca36e3a.png)
  const drawEllipseTailTufts=(
    rx:number,
    ry:number,
    centerAng:number,
    angStep:number,
    u:number,
    lw:number,
  )=>{
    ctx.save()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.84
    ctx.lineCap='round'
    for(let i=-1;i<=1;i++){
      const a=centerAng+i*angStep
      const px=rx*Math.cos(a)
      const py=ry*Math.sin(a)
      // Exact ellipse tangent along increasing angle, slanted gently outward like reference fur tufts
      const tAng=Math.atan2(ry*Math.cos(a),-rx*Math.sin(a))
      const slantAng=tAng+0.56
      const sx=Math.cos(slantAng)*2.05*u
      const sy=Math.sin(slantAng)*2.05*u
      ctx.beginPath()
      ctx.moveTo(px-sx,py-sy)
      ctx.lineTo(px+sx,py+sy)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Ultra-round, plush convex snowball-oval tail shared by walk, run & stretch (zero pinch/kinks, pure elliptical arcs)
  const drawGaitTail=(rx:number,ry:number,tail:TailPts,u:number,lw:number)=>{
    const aimX=tail[1][0]*0.45+tail[2][0]*0.55
    const aimY=tail[1][1]*0.45+tail[2][1]*0.55
    const ang=Math.atan2(aimY,Math.max(6,aimX))
    // Nest the big round snowball snugly behind the rump so its curve emerges seamlessly with zero lightbulb pinch
    const offset=32.5*u
    const cx=(rx+tail[0][0]*0.18)*u+Math.cos(ang)*offset
    const cy=(ry+tail[0][1]*0.18)*u+Math.sin(ang)*offset
    const rxPuff=25.5*u
    const ryPuff=21.8*u

    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(ang)

    ctx.beginPath()
    ctx.ellipse(0,0,rxPuff,ryPuff,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()

    // Large centered Siamese mocha airbrush glow filling the fluffy round core
    ctx.save()
    ctx.clip()
    drawSoftShade(2.8*u,1.2*u,rxPuff*0.86,ryPuff*0.86,0,0.98)
    ctx.restore()

    // Silky-smooth broken hand-drawn strokes strictly on the exact round oval + 3 bottom tufts
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.95
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,rxPuff,ryPuff,0,-0.82*Math.PI,0.28*Math.PI)
    ctx.stroke()

    drawEllipseTailTufts(rxPuff,ryPuff,0.49*Math.PI,0.11*Math.PI,u,lw)

    ctx.beginPath()
    ctx.ellipse(0,0,rxPuff,ryPuff,0,0.69*Math.PI,0.86*Math.PI)
    ctx.stroke()
    ctx.restore()
  }

  // 1) Pixel-matched Sitting Siamese Cat (media_1796908633556_2d3a6a7c.png & e26f4af9.jpg)
  const drawSitCat=(u:number,lw:number,eyeMode:EyeMode)=>{
    ctx.save()
    // Anchor sitting paws firmly on ground y≈0 so sit <-> loaf <-> walk have zero vertical lift/pop
    ctx.scale(0.90,0.90)
    ctx.translate(-81*u,-124*u)
    const earDip=earFold*4.5*u
    const rxOff=rubOffsetX*0.65*u
    const ryOff=rubOffsetY*0.65*u

    // Main pear silhouette
    ctx.beginPath()
    ctx.moveTo(46*u,122*u)
    ctx.bezierCurveTo(31*u,119*u,25*u,109*u,23*u,90*u)
    ctx.bezierCurveTo(22*u,78*u,16*u+rxOff*0.5,65*u+ryOff*0.4,17*u+rxOff*0.6,52*u+ryOff*0.5)
    ctx.bezierCurveTo(18*u+rxOff*0.7,41*u+ryOff*0.6,26*u+rxOff*0.7,35*u+ryOff*0.6,33*u+rxOff*0.7,28*u+ryOff*0.6+earDip*0.5)
    ctx.bezierCurveTo(37*u+rxOff*0.7,16*u+earDip,45*u+rxOff*0.7,9*u+earDip,53*u+rxOff*0.7,9*u+earDip)
    ctx.bezierCurveTo(61*u+rxOff*0.7,9*u+earDip,69*u+rxOff*0.6,17*u+ryOff*0.5,81*u+rxOff*0.5,21*u+ryOff*0.5)
    ctx.bezierCurveTo(90*u+rxOff*0.5,24*u+ryOff*0.5,97*u+rxOff*0.5,26*u+earDip*0.5,107*u+rxOff*0.5,26*u+earDip*0.8)
    ctx.bezierCurveTo(118*u+rxOff*0.5,26*u+earDip,127*u+rxOff*0.4,29*u+earDip,127*u+rxOff*0.3,40*u+earDip*0.5)
    ctx.bezierCurveTo(127*u,51*u,124*u,62*u,125*u,74*u)
    ctx.bezierCurveTo(126*u,86*u,130*u,96*u,128*u,110*u)
    ctx.bezierCurveTo(124*u,122*u,102*u,127*u,76*u,123*u)
    ctx.bezierCurveTo(62*u,123*u,56*u,122*u,46*u,122*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    // Signature Siamese mocha airbrush points
    ctx.save()
    ctx.clip()
    drawSoftShade(53*u+rxOff*0.7,22*u+earDip*0.7,23*u,20*u,-0.18,0.86)
    drawSoftShade(108*u+rxOff*0.5,40*u+earDip*0.6,32*u,25*u,0.25,1.0)
    drawSoftShade(36*u,108*u,19*u,14*u,0,0.66)
    drawSoftShade(63*u,112*u,18*u,14*u,0,0.6)
    ctx.restore()

    // Thick warm-taupe broken outline matching 2d3a6a7c.png
    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw

    // Left ear arch
    ctx.beginPath()
    ctx.moveTo(32*u+rxOff*0.7,30*u+ryOff*0.5+earDip*0.4)
    ctx.bezierCurveTo(36*u+rxOff*0.7,16*u+earDip,45*u+rxOff*0.7,9*u+earDip,53*u+rxOff*0.7,9*u+earDip)
    ctx.bezierCurveTo(60*u+rxOff*0.7,9*u+earDip,65*u+rxOff*0.6,13*u+ryOff*0.4,68*u+rxOff*0.6,16*u+ryOff*0.4)
    ctx.stroke()

    // Forehead crown stroke
    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(76*u+rxOff*0.5,20*u+ryOff*0.4)
    ctx.quadraticCurveTo(83*u+rxOff*0.5,22*u+ryOff*0.4,91*u+rxOff*0.5,24*u+ryOff*0.4)
    ctx.stroke()

    // Right ear curved dome
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(99*u+rxOff*0.5,27*u+earDip*0.6)
    ctx.bezierCurveTo(109*u+rxOff*0.5,25*u+earDip,124*u+rxOff*0.4,26*u+earDip,127*u+rxOff*0.3,36*u+earDip*0.7)
    ctx.quadraticCurveTo(128*u+rxOff*0.2,45*u+earDip*0.3,125*u,54*u)
    ctx.stroke()

    // Upper-left cheek fluff ticks + round C-cheek + lower-left fluff ticks
    drawCatFluffTicks(32*u+rxOff*0.7,34*u+ryOff*0.5,0.65,2,lw*0.70,0.68*u)
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(26*u+rxOff*0.6,39*u+ryOff*0.5)
    ctx.bezierCurveTo(16*u+rxOff*0.6,44*u+ryOff*0.5,15*u+rxOff*0.6,58*u+ryOff*0.5,23*u+rxOff*0.5,66*u+ryOff*0.4)
    ctx.stroke()
    drawCatFluffTicks(22*u+rxOff*0.4,74*u+ryOff*0.3,0.28,2,lw*0.68,0.65*u)

    // Left belly -> tucked paw bottom & center paw divider
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(24*u,86*u)
    ctx.bezierCurveTo(22*u,102*u,27*u,114*u,39*u,118*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(44*u,120*u)
    ctx.lineTo(50*u,120*u)
    ctx.stroke()
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(55*u,111*u)
    ctx.bezierCurveTo(57*u,119*u,64*u,122*u,76*u,122*u)
    ctx.stroke()

    // Right flank organic broken strokes
    ctx.lineWidth=lw*0.90
    ctx.beginPath()
    ctx.moveTo(125*u,62*u)
    ctx.quadraticCurveTo(124*u,70*u,126*u,77*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.95
    ctx.beginPath()
    ctx.moveTo(129*u,86*u)
    ctx.bezierCurveTo(130*u,94*u,129*u,101*u,126*u,107*u)
    ctx.stroke()

    // Plush curved tail-stem bridge behind the foreground snowball (keeps dark-mode fill seamless)
    ctx.beginPath()
    ctx.moveTo(122*u,83*u)
    ctx.bezierCurveTo(135*u,85*u,141*u,94*u,139*u,106*u)
    ctx.bezierCurveTo(137*u,116*u,127*u,122*u,115*u,114*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    // Outer back hip arc curving smoothly into the curled snowball tail
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(133*u,84*u)
    ctx.bezierCurveTo(141*u,93*u,141*u,105*u,133*u,114*u)
    ctx.stroke()

    // Huge, ultra-round foreground curled snowball plume tail (exact circular-oval contour matching media_1796960916625_bca36e3a.png)
    const wag=Math.sin(tailWagPhase)*tailWagAmp*5*u
    ctx.save()
    ctx.translate(106*u+wag*0.35,108*u+Math.abs(wag)*0.12)
    ctx.rotate(-0.15)
    const sitTailRx=26.5*u
    const sitTailRy=23.5*u
    ctx.beginPath()
    ctx.ellipse(0,0,sitTailRx,sitTailRy,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(0,2.0*u,23.5*u,21.0*u,0,0.98)
    ctx.restore()

    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw
    ctx.lineCap='round'
    // Silky-smooth circular arc wrapping bottom-left -> left -> top -> upper-right
    ctx.beginPath()
    ctx.ellipse(0,0,sitTailRx,sitTailRy,0,0.68*Math.PI,1.74*Math.PI)
    ctx.stroke()
    // Exact 3 slanted bottom fur-tuft strokes placed right ON the round bottom curve
    drawEllipseTailTufts(sitTailRx,sitTailRy,0.50*Math.PI,0.11*Math.PI,u,lw)
    // Smooth lower-right circular arc meeting the outer hip sweep
    ctx.beginPath()
    ctx.ellipse(0,0,sitTailRx,sitTailRy,0,-0.02*Math.PI,0.31*Math.PI)
    ctx.stroke()
    ctx.restore()

    // Tilted Siamese face
    ctx.save()
    ctx.translate(57*u+rxOff,52*u+ryOff)
    ctx.rotate(headTilt)
    const blushScale=1+blushBoost*0.2
    drawSoftBlush(-22*u,-1*u,11.5*u*blushScale,8.5*u*blushScale,-0.1,0.9+blushBoost*0.1)
    drawSoftBlush(24*u,6*u,12.0*u*blushScale,9.0*u*blushScale,0.1,0.9+blushBoost*0.1)

    ctx.strokeStyle=palette.eye
    ctx.fillStyle=palette.eye
    ctx.lineWidth=3.2*u
    ctx.lineCap='round'
    ctx.lineJoin='round'
    const blinkScale=blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(blinkProgress*Math.PI))):1

    if(eyeMode==='happy'){
      ctx.beginPath()
      ctx.moveTo(-18*u,-8.5*u)
      ctx.lineTo(-12.5*u,-5.5*u)
      ctx.lineTo(-18*u,-2.5*u)
      ctx.moveTo(18.5*u,-2.5*u)
      ctx.lineTo(13*u,0.5*u)
      ctx.lineTo(18.5*u,3.5*u)
      ctx.stroke()
    }else if(eyeMode==='enjoy'){
      ctx.beginPath()
      ctx.moveTo(-19*u,-5*u)
      ctx.quadraticCurveTo(-14*u,-12*u,-9*u,-6*u)
      ctx.moveTo(10*u,1*u)
      ctx.quadraticCurveTo(15*u,-6*u,20*u,0)
      ctx.stroke()
    }else if(eyeMode==='closed'){
      ctx.beginPath()
      ctx.moveTo(-18*u,-6*u)
      ctx.quadraticCurveTo(-13.5*u,-2.5*u,-9*u,-5.5*u)
      ctx.moveTo(10*u,0)
      ctx.quadraticCurveTo(14.5*u,3.5*u,19*u,0.5*u)
      ctx.stroke()
    }else if(eyeMode==='pout'){
      // Cute tsundere narrowed pouty eyes (C1)
      ctx.beginPath()
      ctx.moveTo(-19*u,-7*u)
      ctx.lineTo(-9.5*u,-4*u)
      ctx.moveTo(20*u,-1*u)
      ctx.lineTo(10.5*u,0.8*u)
      ctx.stroke()
    }else if(eyeMode==='wide'){
      const lookDx=clamp((pointer.x-x)*facingScale*0.014,-2.2,2.2)*u
      const lookDy=clamp((pointer.y-(y-56*u))*0.014,-1.8,1.8)*u
      const eScale=isNight()?1.10:1
      ctx.beginPath()
      ctx.ellipse(-13.2*u+lookDx,-6*u+lookDy,4.3*u*eScale,3.2*u*eScale,0.55,0,Math.PI*2)
      ctx.ellipse(14.5*u+lookDx,0.3*u+lookDy,4.3*u*eScale,3.2*u*eScale,-0.18,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.save()
      ctx.translate(-13.2*u,-6*u)
      ctx.rotate(0.75)
      ctx.scale(1,blinkScale)
      ctx.beginPath()
      ctx.ellipse(0,0,4.1*u,2.2*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.translate(14.5*u,0.3*u)
      ctx.rotate(-0.18)
      ctx.scale(1,blinkScale)
      ctx.beginPath()
      ctx.ellipse(0,0,4.2*u,2.1*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }

    // Mouth: exact pink bean open mouth for meow, expanding with inner pink tongue for yawn, else tiny 'w'
    if(mouthOpen>0.12){
      const mAmt=clamp(mouthOpen,0,1.55)
      const mw=lerp(5.0,7.5,clamp((mAmt-0.12)/1.43,0,1))*u
      const mh=lerp(5.5,9.5,clamp((mAmt-0.12)/1.43,0,1))*u
      const my=3.2*u
      ctx.beginPath()
      ctx.moveTo(-mw,my-mh*0.65)
      ctx.quadraticCurveTo(-mw*0.45,my-mh*0.25,-0.5*u,my-mh*0.6)
      ctx.quadraticCurveTo(mw*0.45,my-mh*0.2,mw,my-mh*0.52)
      ctx.bezierCurveTo(mw*1.38,my+mh*0.52,mw*0.75,my+mh*1.22,-0.8*u,my+mh*1.16)
      ctx.bezierCurveTo(-mw*0.85,my+mh*1.12,-mw*1.35,my+mh*0.4,-mw,my-mh*0.65)
      ctx.closePath()
      ctx.fillStyle=palette.mouthFill
      ctx.fill()
      if(mAmt>0.88){
        ctx.save()
        ctx.clip()
        ctx.fillStyle=palette.tongue
        ctx.beginPath()
        ctx.ellipse(-0.5*u,my+mh*0.85,mw*0.82,mh*0.46,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=2.55*u
      ctx.stroke()
    }else{
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=2.55*u
      ctx.beginPath()
      ctx.moveTo(-5.5*u,-1.5*u)
      ctx.quadraticCurveTo(-3.0*u,2.0*u,-0.5*u,-1.0*u)
      ctx.quadraticCurveTo(2.0*u,2.2*u,4.5*u,-0.8*u)
      ctx.stroke()
    }
    ctx.restore()

    // A1: Raised front grooming paw licking & swiping gently across cheek/ear
    if(groomBlend>0.04){
      const swipe=Math.sin(groomPhase)
      const lift=Math.cos(groomPhase)
      const px=lerp(36,24+swipe*10,groomBlend)*u
      const py=lerp(116,66-Math.max(0,lift)*18,groomBlend)*u
      drawSoftPawBun(px,py,14.5*u,12.5*u,lw*0.92,u,false)
    }

    // A3: Startled fluff ticks & airplane-ear aura when spooked
    if(startleFluff>0.06){
      ctx.save()
      ctx.globalAlpha*=clamp(startleFluff,0,1)
      drawCatFluffTicks(46*u,4*u,-0.45,3,lw*0.72,0.82*u)
      drawCatFluffTicks(118*u,16*u,0.55,3,lw*0.72,0.82*u)
      drawCatFluffTicks(134*u,66*u,0.12,3,lw*0.68,0.78*u)
      ctx.restore()
    }

    // C1 / B2: Quick playful marshmallow paw swat forward
    if(swatExtend>0.04){
      const ext=clamp(swatExtend,0,1)
      drawSoftPawBun((26-ext*28)*u,(94-ext*14)*u,15*u,12*u,lw*0.9,u,false)
    }

    ctx.restore()
  }

  // 2) Pixel-matched Loaf Siamese Cat (media_1796904145759_caca30c0.jpg & 548ead88.jpg)
  const drawLoafCat=(u:number,lw:number,eyeMode:EyeMode)=>{
    ctx.save()
    ctx.translate(-85*u,-102*u)
    const headDip=headDrop*10.5*u
    const earDip=earFold*4.0*u
    const rxOff=rubOffsetX*0.65*u
    const ryOff=rubOffsetY*0.55*u
    const wagY=Math.sin(tailWagPhase)*tailWagAmp*16*u

    // Ultra-round fluffy convex snowball tail tucked snugly behind the round rump
    ctx.save()
    ctx.translate(134*u,64*u)
    ctx.rotate(wagY*0.008)
    ctx.translate(27*u,-2*u)
    ctx.rotate(-0.08)
    const loafRx=26.5*u
    const loafRy=22.2*u

    ctx.beginPath()
    ctx.ellipse(0,0,loafRx,loafRy,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(3.0*u,1.5*u,loafRx*0.86,loafRy*0.86,0,0.98)
    ctx.restore()

    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.96
    ctx.lineCap='round'
    // Continuous, perfectly round upper + right tip sweep
    ctx.beginPath()
    ctx.ellipse(0,0,loafRx,loafRy,0,-0.82*Math.PI,0.28*Math.PI)
    ctx.stroke()
    // Exact 3 tiny slanted fur tufts sitting directly on the round bottom arc
    drawEllipseTailTufts(loafRx,loafRy,0.49*Math.PI,0.11*Math.PI,u,lw)
    // Gentle bottom-back arc curving back into the rump
    ctx.beginPath()
    ctx.ellipse(0,0,loafRx,loafRy,0,0.69*Math.PI,0.86*Math.PI)
    ctx.stroke()
    ctx.restore()

    // Main ultra-plump loaf body + ears
    ctx.beginPath()
    ctx.moveTo(24*u,96*u)
    ctx.bezierCurveTo(10*u,92*u,5*u,76*u,6*u,56*u)
    ctx.bezierCurveTo(6*u,44*u,14*u+rxOff*0.5,34*u+ryOff*0.4,17*u+rxOff*0.6,25*u+headDip*0.5+earDip*0.4)
    ctx.bezierCurveTo(19*u+rxOff*0.6,13*u+headDip+earDip,26*u+rxOff*0.6,7*u+headDip+earDip,35*u+rxOff*0.6,7*u+headDip+earDip)
    ctx.bezierCurveTo(44*u+rxOff*0.6,7*u+headDip+earDip,52*u+rxOff*0.5,13*u+headDip,64*u+rxOff*0.5,15*u+headDip)
    ctx.bezierCurveTo(73*u+rxOff*0.5,14*u+headDip,81*u+rxOff*0.5,11*u+headDip+earDip,92*u+rxOff*0.5,13*u+headDip+earDip)
    ctx.bezierCurveTo(102*u+rxOff*0.4,15*u+headDip+earDip,108*u,22*u+headDip,118*u,29*u+headDip*0.5)
    ctx.bezierCurveTo(132*u,37*u,141*u,49*u,141*u,66*u)
    ctx.bezierCurveTo(141*u,86*u,128*u,98*u,106*u,99*u)
    ctx.bezierCurveTo(78*u,100*u,42*u,99*u,24*u,96*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    ctx.save()
    ctx.clip()
    drawSoftShade(32*u+rxOff*0.6,20*u+headDip+earDip*0.7,22*u,18*u,-0.1,0.84)
    drawSoftShade(91*u+rxOff*0.4,30*u+headDip+earDip*0.6,30*u,24*u,0.2,1.0)
    drawSoftShade(133*u,53*u,14*u,12*u,0.3,0.46)
    ctx.restore()

    // Broken outline of loaf body
    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(17*u+rxOff*0.6,29*u+headDip*0.5)
    ctx.bezierCurveTo(18*u+rxOff*0.6,13*u+headDip+earDip,26*u+rxOff*0.6,7*u+headDip+earDip,35*u+rxOff*0.6,7*u+headDip+earDip)
    ctx.quadraticCurveTo(43*u+rxOff*0.6,8*u+headDip+earDip*0.5,48*u+rxOff*0.5,12*u+headDip)
    ctx.stroke()

    ctx.lineWidth=lw*0.94
    ctx.beginPath()
    ctx.moveTo(55*u+rxOff*0.5,14*u+headDip)
    ctx.quadraticCurveTo(61*u+rxOff*0.5,16*u+headDip,67*u+rxOff*0.5,15*u+headDip)
    ctx.stroke()

    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(73*u+rxOff*0.5,13*u+headDip+earDip*0.5)
    ctx.bezierCurveTo(83*u+rxOff*0.5,10*u+headDip+earDip,97*u+rxOff*0.4,11*u+headDip+earDip,104*u+rxOff*0.3,21*u+headDip+earDip*0.5)
    ctx.quadraticCurveTo(105*u,25*u+headDip*0.8,104*u,28*u+headDip*0.6)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(125*u,32*u)
    ctx.bezierCurveTo(136*u,40*u,141*u,52*u,141*u,66*u)
    ctx.bezierCurveTo(141*u,79*u,136*u,89*u,129*u,93*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(122*u,95*u)
    ctx.lineTo(109*u,98*u)
    ctx.stroke()
    drawDot(80*u,101.5*u,1.6*u)

    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(11*u+rxOff*0.5,39*u+ryOff*0.4)
    ctx.bezierCurveTo(6*u+rxOff*0.5,46*u+ryOff*0.4,5*u+rxOff*0.5,56*u+ryOff*0.4,9*u+rxOff*0.5,62*u+ryOff*0.3)
    ctx.stroke()

    // Two open-seam squishy marshmallow front paw buns (slide in scratch / gently pump alternately in A4 knead!)
    const sL=scratchBlend*Math.sin(scratchPhase)*10*u
    const sR=scratchBlend*Math.sin(scratchPhase+Math.PI)*10*u
    const kL=kneadBlend*Math.max(0,Math.sin(kneadPhase))*7.5*u
    const kR=kneadBlend*Math.max(0,Math.sin(kneadPhase+Math.PI))*7.5*u
    const swatL=swatExtend*26*u
    drawSoftPawBun(24*u+sL-swatL,80*u-kL-swatExtend*8*u,19.5*u,17.5*u*(1-kneadBlend*Math.max(0,-Math.sin(kneadPhase))*0.12),lw,u,true)
    drawSoftPawBun(58*u+sR,82*u-kR,18.5*u,17.0*u*(1-kneadBlend*Math.max(0,-Math.sin(kneadPhase+Math.PI))*0.12),lw,u,false)

    // A3: Startled fluff ticks on loaf/airplane ears
    if(startleFluff>0.06){
      ctx.save()
      ctx.globalAlpha*=clamp(startleFluff,0,1)
      drawCatFluffTicks(34*u,2*u,-0.4,3,lw*0.72,0.8*u)
      drawCatFluffTicks(98*u,8*u,0.45,3,lw*0.72,0.8*u)
      ctx.restore()
    }

    // Face visible unless buried in loaf-love / deep eating
    const faceVisible=state==='loaf-love'?0:clamp(1-(headDrop-0.42)*2.2,0,1)
    if(faceVisible>0.04){
      ctx.save()
      ctx.globalAlpha*=faceVisible
      ctx.translate(38*u+rxOff,48*u+headDip*0.6+ryOff)
      ctx.rotate(headTilt)
      const blushScale=1+blushBoost*0.2
      drawSoftBlush(-25*u,2*u,9.0*u*blushScale,6.8*u*blushScale,-0.1,0.9+blushBoost*0.1)
      drawSoftBlush(22*u,8*u,9.5*u*blushScale,7.0*u*blushScale,0.1,0.9+blushBoost*0.1)

      ctx.strokeStyle=palette.eye
      ctx.fillStyle=palette.eye
      ctx.lineWidth=3.1*u
      ctx.lineCap='round'
      ctx.lineJoin='round'
      const blinkScale=blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(blinkProgress*Math.PI))):1

      if(eyeMode==='happy'){
        ctx.beginPath()
        ctx.moveTo(-19.5*u,-5.5*u)
        ctx.lineTo(-14.5*u,-2.5*u)
        ctx.lineTo(-19.5*u,0.5*u)
        ctx.moveTo(18.5*u,-1.5*u)
        ctx.lineTo(13.5*u,1.5*u)
        ctx.lineTo(18.5*u,4.5*u)
        ctx.stroke()
      }else if(eyeMode==='enjoy'){
        ctx.beginPath()
        ctx.moveTo(-20*u,-2*u)
        ctx.quadraticCurveTo(-16*u,-8*u,-12*u,-2.5*u)
        ctx.moveTo(12*u,2*u)
        ctx.quadraticCurveTo(16*u,-4*u,20*u,1.5*u)
        ctx.stroke()
      }else if(eyeMode==='closed'){
        ctx.lineWidth=2.8*u
        ctx.beginPath()
        ctx.moveTo(-20.5*u,-1*u)
        ctx.quadraticCurveTo(-17*u,2.5*u,-13.5*u,-0.5*u)
        ctx.moveTo(12.5*u,3*u)
        ctx.quadraticCurveTo(16*u,6.5*u,19.5*u,3.5*u)
        ctx.stroke()
      }else if(eyeMode==='pout'){
        ctx.beginPath()
        ctx.moveTo(-20*u,-4.5*u)
        ctx.lineTo(-11.5*u,-2.0*u)
        ctx.moveTo(20*u,-0.5*u)
        ctx.lineTo(11.5*u,1.2*u)
        ctx.stroke()
      }else if(eyeMode==='wide'){
        const lx=(state==='entry-peek'?peekLookX:clamp((pointer.x-x)*facingScale*0.014,-2.2,2.2))*u
        const ly=(state==='entry-peek'?peekLookY:clamp((pointer.y-(y-48*u))*0.014,-1.8,1.8))*u
        ctx.save()
        ctx.translate(-15.5*u+lx,-3.5*u+ly)
        ctx.scale(1,blinkScale)
        ctx.beginPath()
        ctx.ellipse(0,0,4.2*u,3.1*u,0.45,0,Math.PI*2)
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.translate(15.5*u+lx,1.2*u+ly)
        ctx.scale(1,blinkScale)
        ctx.beginPath()
        ctx.ellipse(0,0,4.2*u,3.1*u,-0.16,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else{
        ctx.save()
        ctx.translate(-16*u,-3.5*u)
        ctx.rotate(0.70)
        ctx.scale(1,blinkScale)
        ctx.beginPath()
        ctx.ellipse(0,0,3.8*u,2.0*u,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.translate(15.5*u,1.5*u)
        ctx.rotate(-0.18)
        ctx.scale(1,blinkScale)
        ctx.beginPath()
        ctx.ellipse(0,0,3.9*u,2.0*u,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }

      // Mouth
      if(mouthOpen>0.15){
        const mh=lerp(3.2,6.0,clamp(mouthOpen,0,1))*u
        ctx.beginPath()
        ctx.ellipse(0,2.5*u,4.2*u,mh,0,0,Math.PI*2)
        ctx.fillStyle=palette.mouthFill
        ctx.fill()
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=2.2*u
        ctx.stroke()
      }else if(eyeMode==='closed'){
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=2.4*u
        ctx.beginPath()
        ctx.moveTo(-3.5*u,3.5*u)
        ctx.quadraticCurveTo(0,5.5*u,3.5*u,3.5*u)
        ctx.stroke()
      }else{
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=2.5*u
        ctx.beginPath()
        ctx.moveTo(-4.5*u,0)
        ctx.quadraticCurveTo(-2.2*u,2.8*u,0,0.3*u)
        ctx.quadraticCurveTo(2.2*u,3.0*u,4.5*u,0.5*u)
        ctx.stroke()
      }
      ctx.restore()
    }
    ctx.restore()
  }

  // A2) Playful Belly-Up Rolling Siamese Cat (soft tummy up, 4 curled marshmallow paws kicking gently!)
  const drawBellyRollCat=(u:number,lw:number)=>{
    ctx.save()
    const wobble=Math.sin(bellyPhase*1.6)*0.11
    ctx.translate(0,-34*u)
    ctx.rotate(wobble)

    // Curled plush snowball tail peeking behind right hip
    ctx.save()
    ctx.translate(64*u,10*u)
    ctx.rotate(0.22+Math.sin(tailWagPhase)*tailWagAmp*0.35)
    const rxT=22.5*u
    const ryT=19.5*u
    ctx.beginPath()
    ctx.ellipse(0,0,rxT,ryT,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(2*u,1*u,rxT*0.86,ryT*0.86,0,0.96)
    ctx.restore()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw*0.92
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,rxT,ryT,0,-0.78*Math.PI,0.28*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(rxT,ryT,0.49*Math.PI,0.11*Math.PI,u,lw)
    ctx.restore()

    // Soft rounded upside-down mochi torso resting on its fluffy back
    ctx.beginPath()
    ctx.moveTo(-58*u,6*u)
    ctx.bezierCurveTo(-68*u,-6*u,-66*u,-24*u,-52*u,-32*u)
    ctx.bezierCurveTo(-36*u,-40*u,-12*u,-38*u,18*u,-36*u)
    ctx.bezierCurveTo(46*u,-34*u,64*u,-20*u,64*u,2*u)
    ctx.bezierCurveTo(64*u,24*u,44*u,34*u,8*u,35*u)
    ctx.bezierCurveTo(-28*u,36*u,-50*u,26*u,-58*u,6*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    // Soft Siamese ear points on lower-left + soft warm belly blush
    ctx.save()
    ctx.clip()
    drawSoftShade(-48*u,16*u,22*u,18*u,0.2,0.86)
    drawSoftShade(-20*u,24*u,24*u,18*u,-0.2,0.88)
    drawSoftBlush(8*u,-6*u,26*u,15*u,0,0.42)
    ctx.restore()

    // Broken cozy hand-drawn belly-up body outline + two tilted ears tucked at bottom-left
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.moveTo(-48*u,24*u)
    ctx.bezierCurveTo(-24*u,36*u,22*u,36*u,52*u,24*u)
    ctx.bezierCurveTo(64*u,16*u,67*u,-2*u,58*u,-16*u)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-44*u,-32*u)
    ctx.bezierCurveTo(-16*u,-40*u,20*u,-38*u,44*u,-28*u)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-58*u,8*u)
    ctx.bezierCurveTo(-72*u,14*u,-74*u,26*u,-60*u,28*u)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-56*u,-12*u)
    ctx.bezierCurveTo(-68*u,-20*u,-66*u,-32*u,-52*u,-30*u)
    ctx.stroke()

    // 4 curled squishy marshmallow paws kicking playfully up in the air!
    const kickA=Math.sin(bellyPhase*3.4)*6*u
    const kickB=Math.sin(bellyPhase*3.4+Math.PI)*6*u
    drawSoftPawBun(-16*u+kickA*0.35,-36*u-Math.abs(kickA)*0.45,13.5*u,11.5*u,lw*0.9,u,false)
    drawSoftPawBun(8*u+kickB*0.35,-38*u-Math.abs(kickB)*0.45,13.0*u,11.0*u,lw*0.9,u,false)
    drawSoftPawBun(34*u+kickA*0.4,-33*u-Math.abs(kickA)*0.4,14.0*u,11.8*u,lw*0.9,u,false)
    drawSoftPawBun(52*u+kickB*0.4,-24*u-Math.abs(kickB)*0.35,13.0*u,11.0*u,lw*0.9,u,false)

    // Blissed-out upside-down happy face on the left
    ctx.save()
    ctx.translate(-34*u,-2*u)
    ctx.rotate(-0.35+Math.sin(bellyPhase*2)*0.08)
    drawSoftBlush(-14*u,6*u,8.5*u,6.2*u,0,0.92)
    drawSoftBlush(14*u,2*u,8.5*u,6.2*u,0,0.92)
    ctx.strokeStyle=palette.eye
    ctx.lineWidth=3.0*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(-14*u,-2*u)
    ctx.quadraticCurveTo(-10*u,-8*u,-6*u,-2*u)
    ctx.moveTo(6*u,-4*u)
    ctx.quadraticCurveTo(10*u,-10*u,14*u,-4*u)
    ctx.stroke()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.4*u
    ctx.beginPath()
    ctx.moveTo(-4.2*u,2*u)
    ctx.quadraticCurveTo(-2*u,4.8*u,0,2.2*u)
    ctx.quadraticCurveTo(2*u,4.8*u,4.2*u,2*u)
    ctx.stroke()
    ctx.restore()
    ctx.restore()
  }

  // Scruff-picked dangling Siamese kitten pose — matches drawSitCat's exact 0.90 scale, 3/4 silhouette, ears, fluff ticks, face & plush snowball tail!
  const drawDraggedCat=(u:number,lw:number)=>{
    ctx.save()
    // Pivot at neck scruff (0, -95*u) matching drawSitCat's (80*u, 18*u) at 0.90 scale so pickup has zero size/shape pop
    ctx.translate(0,-95*u)
    ctx.rotate(dragSwingAngle*(facingScale>=0?1:-1))
    ctx.scale(0.90,0.90)
    ctx.translate(-80*u,-18*u)

    const kickA=Math.sin(dragKickPhase)*6.5*u
    const kickB=Math.sin(dragKickPhase+Math.PI)*6.5*u
    const wag=Math.sin(dragKickPhase*0.72)*0.15

    // Two chubby dangling hind paws peeking & kicking gently below the elongated mochi tummy (stays cleanly above planar shadow!)
    drawSoftPawBun(54*u+kickA*0.35,128*u+Math.max(0,kickA)*0.28,14.0*u,11.5*u,lw*0.92,u,false)
    drawSoftPawBun(94*u+kickB*0.35,129*u+Math.max(0,kickB)*0.28,14.0*u,11.5*u,lw*0.92,u,false)

    // Main pear-mochi silhouette: exact drawSitCat head/ears/cheeks (y=9..78), softly elongated downward by gravity (y=78..131)
    ctx.beginPath()
    ctx.moveTo(48*u,129*u)
    ctx.bezierCurveTo(33*u,124*u,27*u,110*u,25*u,91*u)
    ctx.bezierCurveTo(23*u,78*u,16*u,65*u,17*u,52*u)
    ctx.bezierCurveTo(18*u,41*u,26*u,35*u,33*u,28*u)
    ctx.bezierCurveTo(37*u,16*u,45*u,9*u,53*u,9*u)
    ctx.bezierCurveTo(61*u,9*u,69*u,16*u,80*u,17*u)
    ctx.bezierCurveTo(89*u,18*u,97*u,25*u,107*u,26*u)
    ctx.bezierCurveTo(118*u,26*u,127*u,29*u,127*u,40*u)
    ctx.bezierCurveTo(127*u,51*u,124*u,63*u,124*u,76*u)
    ctx.bezierCurveTo(125*u,92*u,127*u,108*u,122*u,120*u)
    ctx.bezierCurveTo(115*u,131*u,96*u,134*u,74*u,132*u)
    ctx.bezierCurveTo(60*u,132*u,54*u,131*u,48*u,129*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    // Exact signature Siamese mocha airbrush points (left ear, right temple/ear, soft tummy/paw points)
    ctx.save()
    ctx.clip()
    drawSoftShade(53*u,22*u,23*u,20*u,-0.18,0.86)
    drawSoftShade(108*u,40*u,32*u,25*u,0.25,1.0)
    drawSoftShade(44*u,114*u,19*u,14*u,0,0.58)
    drawSoftShade(76*u,118*u,18*u,14*u,0,0.52)
    ctx.restore()

    // Exact warm-taupe broken hand-drawn outline matching drawSitCat
    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw

    // Left ear arch
    ctx.beginPath()
    ctx.moveTo(32*u,30*u)
    ctx.bezierCurveTo(36*u,16*u,45*u,9*u,53*u,9*u)
    ctx.bezierCurveTo(60*u,9*u,65*u,13*u,68*u,16*u)
    ctx.stroke()

    // Forehead / scruff pinch stroke
    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(75*u,18*u)
    ctx.quadraticCurveTo(82*u,17*u,91*u,22*u)
    ctx.stroke()

    // Right ear curved dome
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(99*u,27*u)
    ctx.bezierCurveTo(109*u,25*u,124*u,26*u,127*u,36*u)
    ctx.quadraticCurveTo(128*u,45*u,125*u,54*u)
    ctx.stroke()

    // Upper-left cheek fluff ticks + round C-cheek + lower-left fluff ticks
    drawCatFluffTicks(32*u,34*u,0.65,2,lw*0.70,0.68*u)
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(26*u,39*u)
    ctx.bezierCurveTo(16*u,44*u,15*u,58*u,23*u,66*u)
    ctx.stroke()
    drawCatFluffTicks(22*u,74*u,0.28,2,lw*0.68,0.65*u)

    // Gently elongated left flank & soft bottom belly curve
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(25*u,86*u)
    ctx.bezierCurveTo(25*u,104*u,31*u,120*u,44*u,127*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.94
    ctx.beginPath()
    ctx.moveTo(64*u,131*u)
    ctx.quadraticCurveTo(79*u,133*u,94*u,131*u)
    ctx.stroke()

    // Right flank organic broken strokes
    ctx.lineWidth=lw*0.90
    ctx.beginPath()
    ctx.moveTo(124*u,63*u)
    ctx.quadraticCurveTo(123*u,72*u,125*u,80*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.95
    ctx.beginPath()
    ctx.moveTo(126*u,90*u)
    ctx.bezierCurveTo(127*u,101*u,125*u,112*u,120*u,120*u)
    ctx.stroke()

    // Two dangling plump front marshmallow paws tucked forward & paddling gently
    drawSoftPawBun(39*u+kickB*0.32,107*u+kickB*0.32,14.5*u,13.0*u,lw*0.94,u,false)
    drawSoftPawBun(74*u+kickA*0.32,111*u+kickA*0.32,14.5*u,13.0*u,lw*0.94,u,false)

    // Plush curved tail-stem bridge + huge ultra-round snowball tail drooping gently behind right hip
    ctx.beginPath()
    ctx.moveTo(118*u,96*u)
    ctx.bezierCurveTo(132*u,98*u,139*u,108*u,136*u,121*u)
    ctx.bezierCurveTo(133*u,130*u,122*u,134*u,111*u,125*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(129*u,98*u)
    ctx.bezierCurveTo(138*u,107*u,138*u,119*u,130*u,127*u)
    ctx.stroke()

    ctx.save()
    ctx.translate(107*u,122*u)
    ctx.rotate(0.28+wag)
    const dragTailRx=26.0*u
    const dragTailRy=23.0*u
    ctx.beginPath()
    ctx.ellipse(0,0,dragTailRx,dragTailRy,0,0,Math.PI*2)
    ctx.fillStyle=palette.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(0,2.0*u,23.0*u,20.5*u,0,0.98)
    ctx.restore()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=lw
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,dragTailRx,dragTailRy,0,0.68*Math.PI,1.74*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(dragTailRx,dragTailRy,0.50*Math.PI,0.11*Math.PI,u,lw)
    ctx.beginPath()
    ctx.ellipse(0,0,dragTailRx,dragTailRy,0,-0.02*Math.PI,0.31*Math.PI)
    ctx.stroke()
    ctx.restore()

    // Exact drawSitCat tilted Siamese face (same position 57*u, 52*u, same eye tilt & blushes!)
    ctx.save()
    ctx.translate(57*u,52*u)
    drawSoftBlush(-22*u,-1*u,11.5*u,8.5*u,-0.1,0.94)
    drawSoftBlush(24*u,6*u,12.0*u,9.0*u,0.1,0.94)

    const hungryNow=foodLevel>0.02||pourTimer>0
    const bowlPos=bowlPosition()
    const swingDir=facingScale>=0?1:-1
    let lx=clamp(dragSwingAngle*swingDir*5.5,-2.4,2.4)*u
    let ly=0.8*u
    if(hungryNow&&bowlPos){
      lx=clamp((bowlPos.x-x)*facingScale*0.015,-2.6,2.6)*u
      ly=clamp((bowlPos.y-(y-56*u))*0.014,-1.8,2.2)*u
    }
    ctx.fillStyle=palette.eye
    const eScale=isNight()?1.10:1
    ctx.beginPath()
    ctx.ellipse(-13.2*u+lx,-6*u+ly,4.3*u*eScale,3.2*u*eScale,0.55,0,Math.PI*2)
    ctx.ellipse(14.5*u+lx,0.3*u+ly,4.3*u*eScale,3.2*u*eScale,-0.18,0,Math.PI*2)
    ctx.fill()

    // Mouth: cute surprised pink bean mouth when swung fast or hungry, else signature tiny 'w'
    if(hungryNow||Math.abs(dragSwingAngle)>0.15){
      const mw=5.2*u
      const mh=5.8*u
      const my=3.2*u
      ctx.beginPath()
      ctx.moveTo(-mw,my-mh*0.65)
      ctx.quadraticCurveTo(-mw*0.45,my-mh*0.25,-0.5*u,my-mh*0.6)
      ctx.quadraticCurveTo(mw*0.45,my-mh*0.2,mw,my-mh*0.52)
      ctx.bezierCurveTo(mw*1.38,my+mh*0.52,mw*0.75,my+mh*1.22,-0.8*u,my+mh*1.16)
      ctx.bezierCurveTo(-mw*0.85,my+mh*1.12,-mw*1.35,my+mh*0.4,-mw,my-mh*0.65)
      ctx.closePath()
      ctx.fillStyle=palette.mouthFill
      ctx.fill()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=2.55*u
      ctx.stroke()
    }else{
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=2.55*u
      ctx.beginPath()
      ctx.moveTo(-5.5*u,-1.5*u)
      ctx.quadraticCurveTo(-3.0*u,2.0*u,-0.5*u,-1.0*u)
      ctx.quadraticCurveTo(2.0*u,2.2*u,4.5*u,-0.8*u)
      ctx.stroke()
    }
    ctx.restore()
    ctx.restore()
  }

  // 3) Stretching Siamese Cat (tucked +20% thicker articulated feline hind limbs!)
  const drawStretchCat=(u:number,lw:number)=>{
    ctx.save()
    // Keep body tucked snugly over shorter chubbier hind limbs resting on y=0
    ctx.translate(0,1.2*u)
    const wag=Math.sin(tailWagPhase)*tailWagAmp*10
    drawGaitTail(52,-58,[[4,-8],[16+wag*0.4,-26],[26+wag,-40]],u,lw)

    // Far articulated feline hind limb (plush & thickened +10% reach)
    drawArticulatedCatLimb([46,-34],[44,-18],[52,-8],[42,-3],[11.4,8.8,7.2],true,0,u,lw)

    // Bowing mochi torso
    ctx.beginPath()
    ctx.moveTo(-56*u,-12*u)
    ctx.bezierCurveTo(-66*u,-20*u,-67*u,-34*u,-62*u,-46*u)
    ctx.bezierCurveTo(-58*u,-54*u,-52*u,-59*u,-47*u,-64*u)
    ctx.bezierCurveTo(-43*u,-75*u,-35*u,-81*u,-26*u,-80*u)
    ctx.bezierCurveTo(-17*u,-79*u,-9*u,-73*u,3*u,-71*u)
    ctx.bezierCurveTo(12*u,-69*u,20*u,-72*u,30*u,-73*u)
    ctx.bezierCurveTo(40*u,-74*u,48*u,-68*u,50*u,-60*u)
    ctx.bezierCurveTo(60*u,-68*u,70*u,-62*u,70*u,-46*u)
    ctx.bezierCurveTo(70*u,-32*u,60*u,-24*u,44*u,-24*u)
    ctx.bezierCurveTo(18*u,-22*u,-4*u,-10*u,-30*u,-9*u)
    ctx.bezierCurveTo(-46*u,-9*u,-52*u,-10*u,-56*u,-12*u)
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    ctx.save()
    ctx.clip()
    drawSoftShade(-27*u,-68*u,20*u,16*u,-0.15,0.84)
    drawSoftShade(32*u,-58*u,26*u,20*u,0.2,0.98)
    ctx.restore()

    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(-48*u,-62*u)
    ctx.bezierCurveTo(-44*u,-75*u,-35*u,-81*u,-26*u,-80*u)
    ctx.quadraticCurveTo(-19*u,-79*u,-13*u,-75*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.94
    ctx.beginPath()
    ctx.moveTo(-5*u,-73*u)
    ctx.quadraticCurveTo(3*u,-71*u,11*u,-70*u)
    ctx.stroke()
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(19*u,-71*u)
    ctx.bezierCurveTo(31*u,-74*u,44*u,-72*u,49*u,-62*u)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(56*u,-66*u)
    ctx.bezierCurveTo(66*u,-64*u,71*u,-54*u,69*u,-40*u)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-56*u,-54*u)
    ctx.bezierCurveTo(-66*u,-46*u,-67*u,-32*u,-58*u,-22*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.88
    ctx.beginPath()
    ctx.moveTo(-2*u,-13*u)
    ctx.quadraticCurveTo(10*u,-16*u,20*u,-20*u)
    ctx.stroke()

    // Near articulated feline hind limb (plush & thickened +10% reach)
    drawArticulatedCatLimb([36,-30],[32,-16],[40,-7],[29,-2],[12.2,9.4,7.8],false,0,u,lw)

    // Soft slid-forward marshmallow front paws
    drawSoftPawBun(-70*u,-6.2*u,18.5*u,9.5*u,lw*0.95,u,true)
    drawSoftPawBun(-42*u,-5.2*u,18.0*u,9.2*u,lw*0.95,u,false)

    // Enjoy ^ ^ face low down
    drawSoftBlush(-49*u,-37*u,9.5*u,7.2*u,-0.1,0.95)
    drawSoftBlush(-5*u,-31*u,10.0*u,7.4*u,0.1,0.95)
    ctx.strokeStyle=palette.eye
    ctx.lineWidth=3.0*u
    ctx.beginPath()
    ctx.moveTo(-45*u,-40*u)
    ctx.quadraticCurveTo(-41*u,-46*u,-37*u,-40*u)
    ctx.moveTo(-17*u,-35*u)
    ctx.quadraticCurveTo(-13*u,-41*u,-9*u,-35*u)
    ctx.stroke()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.4*u
    ctx.beginPath()
    ctx.moveTo(-32.5*u,-36*u)
    ctx.quadraticCurveTo(-30.2*u,-33.2*u,-28.0*u,-36*u)
    ctx.quadraticCurveTo(-25.8*u,-33.0*u,-23.5*u,-35.8*u)
    ctx.stroke()
    ctx.restore()
  }

  // Shared flexing Siamese mochi body + head + face renderer for both Walking & Running gaits
  const drawMovingTorso=(
    hx:number,
    hy:number,
    tilt:number,
    rx:number,
    ry:number,
    arch:number,
    shY:number,
    hipY:number,
    u:number,
    lw:number,
  )=>{
    const hc=Math.cos(tilt)
    const hs=Math.sin(tilt)
    const hp=(lx:number,ly:number):Pt=>[(hx+lx*hc-ly*hs)*u,(hy+lx*hs+ly*hc)*u]

    const neck=hp(42,-20)
    const rumpTop:Pt=[(rx+2)*u,(ry-22)*u]
    const backMid:Pt=[(neck[0]+rx*u)*0.5,(neck[1]+(ry-22)*u)*0.5+arch*u]
    const rumpBack:Pt=[(rx+22)*u,ry*u]
    const rumpBot:Pt=[(rx+6)*u,(ry+20)*u]
    const bellyY=(Math.max(shY,hipY)+6)*u
    const chest=hp(-24,24)

    ctx.beginPath()
    ctx.moveTo(chest[0],chest[1])
    const c1=hp(-36,18);const c2=hp(-42,4);const c3=hp(-38,-10)
    ctx.bezierCurveTo(c1[0],c1[1],c2[0],c2[1],c3[0],c3[1])
    const c4=hp(-35,-20);const c5=hp(-28,-26);const c6=hp(-24,-31)
    ctx.bezierCurveTo(c4[0],c4[1],c5[0],c5[1],c6[0],c6[1])
    const e1=hp(-20,-44);const e2=hp(-12,-50);const e3=hp(-3,-50)
    ctx.bezierCurveTo(e1[0],e1[1],e2[0],e2[1],e3[0],e3[1])
    const e4=hp(6,-50);const e5=hp(14,-43);const e6=hp(24,-41)
    ctx.bezierCurveTo(e4[0],e4[1],e5[0],e5[1],e6[0],e6[1])
    const r1=hp(32,-40);const r2=hp(40,-40);const r3=hp(44,-32)
    ctx.bezierCurveTo(r1[0],r1[1],r2[0],r2[1],r3[0],r3[1])
    const r4=hp(46,-26)
    ctx.quadraticCurveTo(r4[0],r4[1],neck[0],neck[1])
    ctx.quadraticCurveTo(backMid[0],backMid[1],rumpTop[0],rumpTop[1])
    ctx.bezierCurveTo(rumpTop[0]+14*u,rumpTop[1],rumpBack[0],rumpBack[1]-12*u,rumpBack[0],rumpBack[1])
    ctx.bezierCurveTo(rumpBack[0],rumpBack[1]+12*u,rumpBot[0]+10*u,rumpBot[1],rumpBot[0],rumpBot[1])
    ctx.bezierCurveTo((rumpBot[0]+chest[0])*0.5+10*u,bellyY+2*u,(rumpBot[0]+chest[0])*0.5-14*u,bellyY+2*u,chest[0],chest[1])
    ctx.closePath()
    ctx.fillStyle=palette.body
    ctx.fill()

    ctx.save()
    ctx.clip()
    const shA=hp(-4,-36)
    const shB=hp(32,-26)
    drawSoftShade(shA[0],shA[1],20*u,16*u,tilt-0.15,0.84)
    drawSoftShade(shB[0],shB[1],26*u,20*u,tilt+0.22,0.98)
    drawSoftShade((rx+8)*u,(ry+2)*u,14*u,13*u,0,0.38)
    ctx.restore()

    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw
    const leEnd=hp(4,-49);const leEnd2=hp(9,-45)
    ctx.beginPath()
    ctx.moveTo(c6[0],c6[1])
    ctx.bezierCurveTo(e1[0],e1[1],e2[0],e2[1],e3[0],e3[1])
    ctx.quadraticCurveTo(leEnd[0],leEnd[1],leEnd2[0],leEnd2[1])
    ctx.stroke()

    ctx.lineWidth=lw*0.94
    const cr0=hp(16,-42);const cr1=hp(23,-41);const cr2=hp(29,-40)
    ctx.beginPath()
    ctx.moveTo(cr0[0],cr0[1])
    ctx.quadraticCurveTo(cr1[0],cr1[1],cr2[0],cr2[1])
    ctx.stroke()

    ctx.lineWidth=lw
    const re0=hp(35,-40);const re1=hp(41,-38);const re2=hp(46,-30)
    ctx.beginPath()
    ctx.moveTo(re0[0],re0[1])
    ctx.bezierCurveTo(re1[0],re1[1],re2[0],re2[1],neck[0],neck[1])
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo((neck[0]+backMid[0])*0.5+4*u,(neck[1]+backMid[1])*0.5)
    ctx.quadraticCurveTo(backMid[0],backMid[1],(backMid[0]+rumpTop[0])*0.5,(backMid[1]+rumpTop[1])*0.5-1*u)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(rumpTop[0],rumpTop[1])
    ctx.bezierCurveTo(rumpTop[0]+14*u,rumpTop[1],rumpBack[0],rumpBack[1]-12*u,rumpBack[0],rumpBack[1])
    ctx.quadraticCurveTo(rumpBack[0],rumpBack[1]+9*u,rumpBack[0]-5*u,rumpBack[1]+15*u)
    ctx.stroke()

    const mxb=(rumpBot[0]+chest[0])*0.5
    ctx.lineWidth=lw*0.86
    ctx.beginPath()
    ctx.moveTo(mxb-7*u,bellyY+1*u)
    ctx.quadraticCurveTo(mxb,bellyY+2.5*u,mxb+7*u,bellyY+1*u)
    ctx.stroke()

    const tck=hp(-27,-24)
    drawCatFluffTicks(tck[0],tck[1],0.58+tilt,2,lw*0.68,0.68*u)
    ctx.lineWidth=lw
    const ch0=hp(-31,-20);const ch1=hp(-41,-12);const ch2=hp(-42,2);const ch3=hp(-34,10)
    ctx.beginPath()
    ctx.moveTo(ch0[0],ch0[1])
    ctx.bezierCurveTo(ch1[0],ch1[1],ch2[0],ch2[1],ch3[0],ch3[1])
    ctx.stroke()
  }

  const drawMovingFace=(hx:number,hy:number,tilt:number,u:number,eyeMode:EyeMode)=>{
    const hc=Math.cos(tilt)
    const hs=Math.sin(tilt)
    const hp=(lx:number,ly:number):Pt=>[(hx+lx*hc-ly*hs)*u,(hy+lx*hs+ly*hc)*u]

    const lb=hp(-24,-4)
    const rb=hp(14,2)
    drawSoftBlush(lb[0],lb[1],9.0*u,6.8*u,tilt,0.92)
    drawSoftBlush(rb[0],rb[1],9.4*u,7.0*u,tilt,0.92)

    const le=hp(-16,-10)
    const re=hp(8,-4)
    ctx.fillStyle=palette.eye
    const blinkScale=blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(blinkProgress*Math.PI))):1
    if(eyeMode==='wide'){
      const lookDx=clamp((pointer.x-x)*facingScale*0.014,-2.0,2.0)*u
      const lookDy=clamp((pointer.y-(y-48*u))*0.014,-1.6,1.6)*u
      ctx.beginPath()
      ctx.ellipse(le[0]+lookDx,le[1]+lookDy,4.2*u,3.0*u,0.5+tilt,0,Math.PI*2)
      ctx.ellipse(re[0]+lookDx,re[1]+lookDy,4.2*u,3.0*u,-0.18+tilt,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.save()
      ctx.translate(le[0],le[1])
      ctx.rotate(0.70+tilt)
      ctx.scale(1,blinkScale)
      ctx.beginPath()
      ctx.ellipse(0,0,3.8*u,2.1*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.translate(re[0],re[1])
      ctx.rotate(-0.18+tilt)
      ctx.scale(1,blinkScale)
      ctx.beginPath()
      ctx.ellipse(0,0,4.0*u,2.0*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }

    const m0=hp(-8.5,-5.5);const m1=hp(-6.3,-2.4);const m2=hp(-4.1,-5.2);const m3=hp(-1.9,-2.2);const m4=hp(0.3,-5.0)
    ctx.strokeStyle=palette.outline
    ctx.lineCap='round'
    ctx.lineWidth=2.5*u
    ctx.beginPath()
    ctx.moveTo(m0[0],m0[1])
    ctx.quadraticCurveTo(m1[0],m1[1],m2[0],m2[1])
    ctx.quadraticCurveTo(m3[0],m3[1],m4[0],m4[1])
    ctx.stroke()
  }

  // 4) Dedicated Calm 4-Beat Lateral Feline Walking Gait (RL=0.00 -> FL=0.25 -> RR=0.50 -> FR=0.75)
  const computeWalkLimb=(root:Pt,phaseOffset:number,isHind:boolean):{mid:Pt;wrist:Pt;paw:Pt;curl:number}=>{
    const ph=(((pawCycles+phaseOffset)%1)+1)%1
    const fwdReach=isHind?13.5:14.5
    const backPush=isHind?14.0:12.5
    const liftAmp=isHind?8.5:9.5
    let footX:number
    let footY:number
    let lift=0
    if(ph<0.68){
      const t=ph/0.68
      footX=root[0]+lerp(-fwdReach,backPush,t)
      footY=-2.0
    }else{
      const t=(ph-0.68)/0.32
      footX=root[0]+lerp(backPush,-fwdReach,t)
      lift=Math.sin(t*Math.PI)
      footY=-2.0-lift*liftAmp
    }

    if(isHind){
      // Feline hind limb: hip -> forward knee -> gentle rear hock -> forward-pointing kitten paw
      const knee:Pt=[lerp(root[0],footX,0.34)-3.5,lerp(root[1],footY,0.44)-1.5]
      const hock:Pt=[lerp(root[0],footX,0.72)+7.5,lerp(root[1],footY,0.76)-1.0]
      const paw:Pt=[footX-5.5+lift*3.0,footY+lift*1.5]
      return{mid:knee,wrist:hock,paw,curl:lift*0.35}
    }
    // Feline front limb: shoulder -> gentle rear elbow -> wrist -> forward-pointing (or dainty curled!) kitten paw
    const elbow:Pt=[lerp(root[0],footX,0.40)+4.8,lerp(root[1],footY,0.46)]
    const wrist:Pt=[lerp(root[0],footX,0.82)+1.0,footY-4.2-lift*2.2]
    const paw:Pt=[footX-5.8+lift*4.2,footY+lift*2.2]
    return{mid:elbow,wrist,paw,curl:lift*0.72}
  }

  const drawStrollCat=(u:number,lw:number,eyeMode:EyeMode)=>{
    ctx.save()
    ctx.translate(0,2.2*u)

    const bob=-Math.sin(pawCycles*Math.PI*4)*1.6
    const nod=Math.sin(pawCycles*Math.PI*2)*0.024
    const tailSway=Math.sin(pawCycles*Math.PI*2-0.6)*6.5

    const hx=-33
    const hy=-47+bob
    const rx=31
    const ry=-41+bob
    const shY=-24+bob
    const hipY=-26+bob

    // Friendly relaxed raised curved tail swaying gently as cat strolls
    drawGaitTail(rx,ry,[[10,-6],[25,-19+tailSway*0.5],[36,-31+tailSway]],u,lw)

    // Far walking limbs (RR=0.50, FR=0.75) — tucked deeper & +20% thicker plush legs!
    const rrRoot:Pt=[31,hipY-2]
    const frRoot:Pt=[-18,shY-2]
    const rr=computeWalkLimb(rrRoot,0.50,true)
    const fr=computeWalkLimb(frRoot,0.75,false)
    drawArticulatedCatLimb(rrRoot,rr.mid,rr.wrist,rr.paw,[11.4,8.8,7.2],true,rr.curl,u,lw)
    drawArticulatedCatLimb(frRoot,fr.mid,fr.wrist,fr.paw,[9.8,8.0,7.0],true,fr.curl,u,lw)

    // Level, calm mochi torso tucked comfortably over upper legs
    drawMovingTorso(hx,hy,nod,rx,ry,-6,shY+4,hipY+4,u,lw)

    // Near walking limbs (RL=0.00, FL=0.25) — tucked deeper & +20% thicker plush legs!
    const rlRoot:Pt=[23,hipY-1]
    const flRoot:Pt=[-27,shY-1]
    const rl=computeWalkLimb(rlRoot,0.00,true)
    const fl=computeWalkLimb(flRoot,0.25,false)
    drawArticulatedCatLimb(rlRoot,rl.mid,rl.wrist,rl.paw,[12.2,9.4,7.8],false,rl.curl,u,lw)
    drawArticulatedCatLimb(flRoot,fl.mid,fl.wrist,fl.paw,[10.6,8.6,7.6],false,fl.curl,u,lw)

    drawMovingFace(hx,hy,nod,u,eyeMode)
    ctx.restore()
  }

  // 5) 5-Keyframe Periodic Feline Bounding/Running Cat (tucked deeper & +20% thicker legs!)
  const drawRunCat=(u:number,lw:number,eyeMode:EyeMode)=>{
    const P=sampleGaitPose(pawCycles)
    ctx.save()
    ctx.translate(0,2.4*u)

    const hx=P.headX
    const hy=P.headY+3.5
    const rx=P.rumpX
    const ry=P.rumpY+3.5
    const tilt=P.tilt
    const sh:Pt=[P.sh[0],P.sh[1]]
    const hip:Pt=[P.hip[0],P.hip[1]]

    drawGaitTail(rx,ry,P.tail,u,lw)

    // Far articulated running limbs (tucked deeper & +20% thicker!)
    drawArticulatedCatLimb([hip[0]+5,hip[1]-3],P.rr[0],P.rr[1],P.rr[2],[11.4,8.8,7.2],true,0,u,lw)
    drawArticulatedCatLimb([sh[0]+5,sh[1]-3],P.fr[0],P.fr[1],P.fr[2],[9.8,8.0,7.0],true,P.curlF,u,lw)

    drawMovingTorso(hx,hy,tilt,rx,ry,P.arch,sh[1]+4.5,hip[1]+4.5,u,lw)

    // Near articulated running limbs (tucked deeper & +20% thicker!)
    drawArticulatedCatLimb([hip[0]-2,hip[1]-1],P.rl[0],P.rl[1],P.rl[2],[12.2,9.4,7.8],false,0,u,lw)
    drawArticulatedCatLimb([sh[0]-2,sh[1]-1],P.fl[0],P.fl[1],P.fl[2],[10.6,8.6,7.6],false,P.curlF,u,lw)

    drawMovingFace(hx,hy,tilt,u,eyeMode)
    ctx.restore()
  }

  const drawCat=()=>{
    const s=baseScale()
    const u=0.78*s
    const lw=4.2*u

    // Eye mode selection
    let eyeMode:EyeMode='calm'
    if(state==='loaf-happy'||state==='satisfied'||state==='caught'||state==='scratch'||state==='leaf-catch'||state==='steal-guard')eyeMode='happy'
    else if(state==='enjoy'||state==='rubbing'||state==='stretch'||state==='yawn'||state==='groom'||state==='knead'||state==='hold-pet'||state==='belly-roll')eyeMode='enjoy'
    else if(state==='loaf-love'||state==='eating'||state==='fish-eat'||state==='sleeping'||state==='entry-ripple')eyeMode='closed'
    else if(state==='entry-settle')eyeMode=stateTimer>0.14?'closed':'enjoy'
    else if(state==='tsundere-swat')eyeMode='pout'
    else if(state==='box-inside')eyeMode=isNight()&&stateTimer>1.8?'closed':'wide'
    else if(
      state==='chase'||state==='chase-bird'||state==='bird-miss'||
      state==='entry-peek'||state==='entry-run'||state==='startle'||
      state==='butterfly-play'||state==='yarn-chase'||state==='laser-stalk'||
      state==='laser-pounce'||state==='laser-confused'||
      state==='chase-tail'||state==='head-tilt'||state==='hop-to-front'||state==='hop-to-back'||
      state==='steal-approach'||state==='steal-grab'||state==='steal-carry'||state==='steal-return'
    )eyeMode='wide'

    const isDragged=state==='dragged'||(state==='drag-fall'&&jumpOffsetY>14*u)
    const isMoving=!isDragged&&walkBlend>=0.45
    const isRunning=isMoving&&runBlend>=0.5
    const isStretching=!isDragged&&!isMoving&&stretchBlend>=0.35
    const isBelly=!isDragged&&!isMoving&&!isStretching&&bellyBlend>=0.45
    const isSitting=!isDragged&&!isMoving&&!isStretching&&!isBelly&&sitBlend>=0.5

    ctx.save()
    ctx.translate(x,y)

    // Smoothly interpolated planar contact shadow directly underneath cat on the 2D layout plane
    const runShadow=sampleGaitPose(pawCycles).shadow
    const idleShadow=lerp(62,48,sitBlend)
    const restShadow=lerp(lerp(idleShadow,74,stretchBlend),60,bellyBlend)
    const moveShadow=lerp(54,runShadow,runBlend)
    const jumpScale=clamp(1-jumpOffsetY/(140*u),0.52,1)
    const shadowRx=(isDragged?48:lerp(restShadow,moveShadow,walkBlend))*u*jumpScale

    if(state!=='box-inside'){
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(0,2,shadowRx*squashX,6.8*u*jumpScale,0,0,Math.PI*2)
      ctx.fill()
    }

    // Lift cat slightly off the 2D plane during drag, hops, startle jumps, butterfly swats & laser pounces
    if(jumpOffsetY>0.1)ctx.translate(0,-jumpOffsetY)
    // Peek height inside cardboard box (C3 clicks make cat pop slightly higher!)
    if(state==='box-inside')ctx.translate(0,-(10+box.peekBoost*14)*u)

    // Continuous posture-bridge squash/stretch easing so sit <-> loaf <-> walk <-> stretch flow seamlessly across blend thresholds
    let poseScaleX=1
    let poseScaleY=1
    if(isDragged){
      poseScaleX=1
      poseScaleY=1
    }else if(isRunning){
      const ease=clamp((walkBlend-0.45)/0.55,0,1)
      poseScaleX=lerp(1.06,1,ease)
      poseScaleY=lerp(0.94,1,ease)
    }else if(isMoving){
      const ease=clamp((walkBlend-0.45)/0.55,0,1)
      poseScaleX=lerp(1.06,1,ease)
      poseScaleY=lerp(0.93,1,ease)
    }else if(isStretching){
      const ease=clamp((stretchBlend-0.35)/0.65,0,1)
      poseScaleX=lerp(0.90,1,ease)
      poseScaleY=lerp(1.08,1,ease)
    }else if(isBelly){
      const ease=clamp((bellyBlend-0.45)/0.55,0,1)
      poseScaleX=lerp(1.06,1,ease)
      poseScaleY=lerp(0.92,1,ease)
    }else if(isSitting){
      const sitEase=clamp((sitBlend-0.5)/0.5,0,1)
      const walkPrep=clamp(walkBlend/0.45,0,1)
      poseScaleX=lerp(1.06,1,sitEase)*lerp(1,0.97,walkPrep)
      poseScaleY=lerp(0.94,1,sitEase)*lerp(1,1.02,walkPrep)
    }else{
      const loafEase=clamp(sitBlend/0.5,0,1)
      const strPrep=clamp(stretchBlend/0.35,0,1)
      const walkPrep=clamp(walkBlend/0.45,0,1)
      poseScaleX=lerp(1,0.96,loafEase)*lerp(1,1.10,strPrep)*lerp(1,0.97,walkPrep)
      poseScaleY=lerp(1,1.03,loafEase)*lerp(1,0.93,strPrep)*lerp(1,1.02,walkPrep)
    }

    ctx.scale(facingScale*squashX*poseScaleX*hopDepthScale,squashY*poseScaleY*hopDepthScale)

    if(isDragged){
      drawDraggedCat(u,lw)
    }else if(isRunning){
      drawRunCat(u,lw,eyeMode)
    }else if(isMoving){
      drawStrollCat(u,lw,eyeMode)
    }else if(isStretching){
      drawStretchCat(u,lw)
    }else if(isBelly){
      drawBellyRollCat(u,lw)
    }else if(isSitting){
      drawSitCat(u,lw,eyeMode)
    }else{
      drawLoafCat(u,lw,eyeMode)
    }

    ctx.restore() // end cat root

    // C4: Deep-sleep translucent breathing snot bubble at the sleeping cat's nose
    if(sleepBubbleRadius>0.6&&state==='sleeping'){
      const bx=x-facingScale*46*u
      const by=y-48*u
      drawSleepBubble(ctx,bx,by,sleepBubbleRadius*u,u,palette)
    }
  }

  const drawParticles=()=>{
    for(const p of particles){
      const t=p.life/p.maxLife
      const fadeIn=clamp(t/0.16,0,1)
      const fadeOut=clamp((1-t)/0.35,0,1)
      const alpha=fadeIn*fadeOut

      if(p.kind==='heart'){
        drawHeartShape(p.x,p.y,p.size,p.rot,alpha)
      }else if(p.kind==='sparkle'){
        drawSparkleShape(p.x,p.y,p.size,p.rot,alpha)
      }else if(p.kind==='purr'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.globalAlpha*=alpha*0.85
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.9
        ctx.lineCap='round'
        ctx.beginPath()
        ctx.moveTo(-p.size*0.5,0)
        ctx.quadraticCurveTo(-p.size*0.2,-4,0,0)
        ctx.quadraticCurveTo(p.size*0.2,4,p.size*0.5,0)
        ctx.stroke()
        ctx.restore()
      }else if(p.kind==='crumb'){
        ctx.save()
        ctx.globalAlpha*=alpha
        ctx.fillStyle=palette.kibble
        ctx.beginPath()
        ctx.arc(p.x,p.y,p.size,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else if(p.kind==='paw'){
        ctx.save()
        ctx.globalAlpha*=alpha*0.32
        ctx.fillStyle=palette.outline
        ctx.beginPath()
        ctx.ellipse(p.x,p.y,p.size,p.size*0.72,p.rot,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else if(p.kind==='alert'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.globalAlpha*=alpha
        ctx.strokeStyle=palette.eye
        ctx.fillStyle=palette.eye
        ctx.lineWidth=2.6
        ctx.lineCap='round'
        ctx.beginPath()
        ctx.moveTo(0,-p.size)
        ctx.lineTo(0,-p.size*0.22)
        ctx.stroke()
        drawDot(0,p.size*0.18,1.8,palette.eye)
        ctx.restore()
      }else if(p.kind==='zzz'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.82
        ctx.strokeStyle=palette.eye
        ctx.lineWidth=2.0
        ctx.lineCap='round'
        ctx.lineJoin='round'
        const s=p.size*0.45
        ctx.beginPath()
        ctx.moveTo(-s,-s)
        ctx.lineTo(s,-s)
        ctx.lineTo(-s,s)
        ctx.lineTo(s,s)
        ctx.stroke()
        ctx.restore()
      }else if(p.kind==='scratch'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.85
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=2.1
        ctx.lineCap='round'
        for(let i=-1;i<=1;i++){
          ctx.beginPath()
          ctx.moveTo(i*4.5-3,-p.size*0.45)
          ctx.lineTo(i*4.5+3,p.size*0.45)
          ctx.stroke()
        }
        ctx.restore()
      }else if(p.kind==='feather'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.9
        ctx.fillStyle=palette.birdWing
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.4
        ctx.beginPath()
        ctx.ellipse(0,0,p.size,p.size*0.42,0,0,Math.PI*2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }else if(p.kind==='question'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha
        ctx.strokeStyle=palette.eye
        ctx.fillStyle=palette.eye
        ctx.lineWidth=2.3
        ctx.lineCap='round'
        const r=p.size*0.36
        ctx.beginPath()
        ctx.arc(0,-r*1.1,r,Math.PI*1.05,Math.PI*0.25)
        ctx.lineTo(0,r*0.2)
        ctx.stroke()
        drawDot(0,r*0.95,1.7,palette.eye)
        ctx.restore()
      }else if(p.kind==='pop'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.globalAlpha*=clamp(1-t,0,1)*0.85
        const r=p.size*(0.6+t*1.6)
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.8*(1-t*0.6)
        ctx.beginPath()
        ctx.arc(0,0,r,0,Math.PI*2)
        ctx.stroke()
        for(let k=0;k<6;k++){
          const a=(k/6)*Math.PI*2+p.rot
          ctx.beginPath()
          ctx.moveTo(Math.cos(a)*(r+2),Math.sin(a)*(r+2))
          ctx.lineTo(Math.cos(a)*(r+6),Math.sin(a)*(r+6))
          ctx.stroke()
        }
        ctx.restore()
      }else if(p.kind==='moon'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.88
        const r=p.size*0.48
        ctx.fillStyle=palette.moonColor
        ctx.beginPath()
        ctx.arc(0,0,r,0.45,Math.PI*2-0.45)
        ctx.arc(r*0.38,-r*0.08,r*0.76,Math.PI*2-0.55,0.55,true)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    }
  }

  const drawFrame=()=>{
    if(destroyed)return
    ctx=bgCtx
    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,layout.width,layout.height)

    if(isPrelude&&entryRippleProgress>0){
      const u=0.78*baseScale()
      const cx=x
      const cy=y-26*u
      const maxR=Math.hypot(Math.max(cx,layout.width-cx),Math.max(cy,layout.height-cy))+64
      const p=clamp(entryRippleProgress,0,1)
      const ease=1-Math.pow(1-p,2.35)
      const radius=ease*maxR
      const waveAmp=3.8*(1-p*0.65)

      ctx.save()
      traceWaterRipplePath(ctx,cx,cy,radius,waveAmp,time*5.2)
      ctx.clip()
      fillSiamesePaper(ctx,layout.width,layout.height,palette)
      if(isNight()){
        drawNightSkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,u,palette)
      }else{
        drawDaySkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,u,palette)
      }
      ctx.restore()

      // Concentric water ripple crests riding the expanding theme-switch wave
      ctx.save()
      const outerAlpha=clamp(1-p*0.42,0.18,0.92)
      traceWaterRipplePath(ctx,cx,cy,radius,waveAmp,time*5.2)
      ctx.strokeStyle=palette.rippleGlow
      ctx.lineWidth=11*(1-p*0.35)
      ctx.globalAlpha=outerAlpha*0.52
      ctx.stroke()

      ctx.strokeStyle=palette.rippleRing
      ctx.lineWidth=2.8*(1-p*0.25)
      ctx.globalAlpha=outerAlpha*0.88
      ctx.stroke()

      if(radius>26){
        const r2=radius*0.82
        traceWaterRipplePath(ctx,cx,cy,r2,waveAmp*0.72,time*4.6+1.4)
        ctx.strokeStyle=palette.rippleInner
        ctx.lineWidth=2.1*(1-p*0.3)
        ctx.globalAlpha=clamp((1-p*0.68)*0.72,0,0.72)
        ctx.stroke()
      }
      if(radius>48){
        const r3=radius*0.62
        traceWaterRipplePath(ctx,cx,cy,r3,waveAmp*0.5,time*4.0+2.8)
        ctx.strokeStyle=palette.rippleRing
        ctx.lineWidth=1.5
        ctx.globalAlpha=clamp((1-p*0.82)*0.48,0,0.48)
        ctx.stroke()
      }
      if(p<0.45){
        const bloom=1-p/0.45
        ctx.beginPath()
        ctx.arc(cx,cy,18*u+p*120*u,0,Math.PI*2)
        ctx.strokeStyle=palette.rippleGlow
        ctx.lineWidth=3.2*bloom
        ctx.globalAlpha=bloom*0.65
        ctx.stroke()
      }
      ctx.restore()
    }

    const uDraw=0.78*baseScale()
    const drawInFg=!isPrelude&&catOnForeground&&fgCtx!==null
    if(!isPrelude){
      if(isNight()){
        drawNightSkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,uDraw,palette)
      }else{
        drawDaySkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,uDraw,palette)
      }
      const bowl=bowlPosition()
      if(bowl)drawBowl(bowl.x,bowl.y)
    }
    const drawPropsBack=()=>{
      drawSunbeamProp(ctx,sunbeam,uDraw,palette)
      drawBoxBack(ctx,box,uDraw,palette)
      drawLaserProp(ctx,laser,uDraw,palette)
      drawLeafProp(ctx,leaf,uDraw,palette)
      drawFishProp(ctx,fish,uDraw,palette)
      drawYarnProp(ctx,yarn,uDraw,palette)
      drawBird()
    }
    const drawPropsFront=()=>{
      drawBoxFront(ctx,box,uDraw,palette)
      drawButterflyProp(ctx,butterfly,uDraw,palette)
    }
    if(!drawInFg){
      if(!isPrelude)drawPropsBack()
      drawCat()
      if(!isPrelude)drawPropsFront()
      drawParticles()
      if(fgCtx&&fgDirty){
        fgCtx.setTransform(dpr,0,0,dpr,0,0)
        fgCtx.clearRect(0,0,layout.width,layout.height)
        fgDirty=false
      }
    }else{
      ctx=fgCtx
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.clearRect(0,0,layout.width,layout.height)
      drawPropsBack()
      drawCat()
      drawPropsFront()
      drawParticles()
      fgDirty=true
      ctx=bgCtx
    }
  }

  const step=(dt:number)=>{
    if(destroyed)return
    time+=dt
    stateTimer+=dt
    if(chaseCooldown>0)chaseCooldown=Math.max(0,chaseCooldown-dt)

    // Smooth blink timer
    blinkCooldown-=dt
    if(blinkCooldown<=0){
      blinkProgress+=dt*6.5
      if(blinkProgress>=1){
        blinkProgress=0
        blinkCooldown=3.0+Math.random()*2.8
      }
    }

    // Pouring bag & kibble nuggets
    if(pourTimer>0){
      pourTimer=Math.max(0,pourTimer-dt)
      const bowl=bowlPosition()
      if(bowl){
        const elapsed=1.25-pourTimer
        if(elapsed>0.12&&elapsed<1.05){
          pourAccum+=dt
          while(pourAccum>=0.042){
            pourAccum-=0.042
            kibbles.push({
              x:bowl.x+16+(Math.random()-0.5)*7,
              y:bowl.y-42+(Math.random()-0.5)*4,
              vx:-16+(Math.random()-0.5)*16,
              vy:18+Math.random()*26,
              rot:Math.random()*Math.PI,
              size:3.4+Math.random()*1.1,
            })
          }
        }
        if(!pourTriggeredWalk&&elapsed>0.26){
          pourTriggeredWalk=true
          if(state!=='eating'&&state!=='walk-to-bowl'&&state!=='alert'){
            enterState('alert',0.36)
            squashX=0.92
            squashY=1.12
            spawnParticle({
              kind:'alert',
              x,
              y:y-(74+sitBlend*18)*baseScale(),
              vx:0,
              vy:-16,
              maxLife:0.62,
              size:11,
              rot:0,
              vrot:0,
            })
          }
        }
      }
    }

    const bowl=bowlPosition()
    for(let i=kibbles.length-1;i>=0;i--){
      const k=kibbles[i]
      k.vy+=460*dt
      k.x+=k.vx*dt
      k.y+=k.vy*dt
      k.rot+=4*dt
      if(bowl&&k.y>=bowl.y-12-foodLevel*5){
        foodLevel=Math.min(1,foodLevel+0.055)
        kibbles.splice(i,1)
      }else if(!bowl||k.y>layout.height+20){
        kibbles.splice(i,1)
      }
    }

    // Step unified random events (bird + B1 butterfly + B2 yarn + B3 leaf + B4 laser + B5 box + B6 fish)
    const u=0.78*baseScale()
    const awakeIdle=!isPrelude&&(
      state==='sit-calm'||state==='sit-meow'||state==='yawn'||state==='groom'||
      state==='head-tilt'||state==='chase-tail'||state==='loaf-happy'||state==='knead'||
      state==='belly-roll'||state==='stretch'||state==='scratch'||state==='stroll'
    )

    if(!isPrelude){
      inactivityTimer+=dt

      // C4: Long inactivity triggers deep sleep + breathing snot bubble (faster at night: 35s vs day: 75s)
      if(state==='sleeping'&&inactivityTimer>=deepSleepThreshold()&&!deepSleep){
        deepSleep=true
      }
      if(deepSleep&&state==='sleeping'&&pointer.inside&&Math.hypot(pointer.x-x,pointer.y-(y-42*u))<=108*baseScale()){
        popSleepBubble(true)
      }

      // Occlusion check: if covered by UI panels/controls >= 5s (and NOT over protected media), hop cleanly to foreground!
      if(stealCooldown>0)stealCooldown=Math.max(0,stealCooldown-dt)
      if(hopCooldown>0)hopCooldown=Math.max(0,hopCooldown-dt)
      if(fgCtx&&!steal.active&&!dragActive&&state!=='hop-to-front'&&state!=='hop-to-back'&&state!=='steal-return'&&state!=='dragged'&&state!=='drag-fall'){
        const catBox:SiameseRect={x:x-46*u,y:y-76*u,width:92*u,height:72*u}
        const overMedia=computeRectCoverage(catBox,layout.mediaRects)>0
        const coverRatio=overMedia?0:computeRectCoverage(catBox,layout.occluders)
        const hopEligible=
          state==='sit-calm'||state==='sit-meow'||state==='yawn'||state==='groom'||
          state==='head-tilt'||state==='loaf-happy'||state==='knead'||state==='belly-roll'||
          state==='sleeping'||state==='stretch'||state==='scratch'||state==='loaf-love'||state==='stroll'

        if(!catOnForeground){
          if(coverRatio>=0.28&&hopEligible&&!chaseActive&&pourTimer<=0&&!holdPetActive&&hopCooldown<=0){
            occludedTimer+=dt
            if(occludedTimer>=3.8&&!hopAnticipationSparkled){
              hopAnticipationSparkled=true
              spawnParticle({
                kind:'sparkle',
                x:x+(Math.random()-0.5)*18*u,
                y:y-86*u,
                vx:0,
                vy:-16,
                maxLife:0.55,
                size:6.5,
                rot:0.25,
                vrot:1.6,
              })
            }
            if(occludedTimer>=5.0){
              occludedTimer=0
              hopAnticipationSparkled=false
              deepSleep=false
              sleepBubbleRadius=0
              foregroundTimer=0
              uncoveredTimer=0
              hopApexSwitched=false
              hopLanded=false
              hopResumeState=isNight()
                ?(state==='sleeping'?'sleeping':'loaf-happy')
                :(state==='sleeping'||state==='loaf-happy'||state==='knead'||state==='loaf-love'?'loaf-happy':'sit-calm')
              enterState('hop-to-front',0.96)
            }
          }else{
            occludedTimer=Math.max(0,occludedTimer-dt*2.0)
            if(occludedTimer<1.0)hopAnticipationSparkled=false
          }
        }else{
          foregroundTimer+=dt
          if(overMedia){
            hopApexSwitched=false
            hopLanded=false
            hopCooldown=6.0
            enterState('hop-to-back',0.84)
          }else if(coverRatio<0.12){
            uncoveredTimer+=dt
            if(uncoveredTimer>=0.8){
              catOnForeground=false
              uncoveredTimer=0
            }
          }else{
            uncoveredTimer=0
            if(foregroundTimer>=22&&hopEligible&&!holdPetActive&&hover!=='cat'){
              hopApexSwitched=false
              hopLanded=false
              hopCooldown=9.0
              enterState('hop-to-back',0.84)
            }
          }
        }
      }

      // Post-drop play timer: after playing at the drop spot for a bit, naturally walk back to home corner!
      if(pendingReturnHome&&!dragActive&&!steal.active&&!chaseActive&&pourTimer<=0&&!holdPetActive){
        if(dropPlayTimer>0){
          dropPlayTimer=Math.max(0,dropPlayTimer-dt)
        }else if(
          state==='sit-calm'||state==='loaf-happy'||state==='groom'||state==='head-tilt'||state==='sleeping'
        ){
          pendingReturnHome=false
          if(Math.hypot(homePoint().x-x,homePoint().y-y)>72){
            enterState('walk-home',0)
          }
        }
      }

      if(!hasActiveRandomEvent()){
        randomEventCooldown-=dt
        if(randomEventCooldown<=0){
          if(awakeIdle&&!chaseActive&&pourTimer<=0&&!holdPetActive&&Math.random()<(isNight()?0.68:0.84)){
            triggerNextRandomEvent()
            randomEventCooldown=nextEventInterval()
          }else{
            randomEventCooldown=isNight()?(10+Math.random()*6):(6+Math.random()*4)
          }
        }
      }

      // Bird event
      if(bird.phase==='falling'){
        bird.timer+=dt
        bird.wingPhase+=dt*22
        bird.vy=Math.min(185,bird.vy+240*dt)
        bird.x+=Math.sin(bird.timer*10)*28*dt
        bird.y+=bird.vy*dt
        if(Math.random()<dt*2.4){
          spawnParticle({
            kind:'feather',x:bird.x,y:bird.y-10,vx:(Math.random()-0.5)*22,vy:-8,
            maxLife:1.2,size:5.5,rot:Math.random()*Math.PI,vrot:1.4,
          })
        }
        if(bird.y>=bird.groundY){
          bird.y=bird.groundY
          bird.phase='landed'
          bird.timer=0
          bird.squash=0.78
        }
      }else if(bird.phase==='landed'){
        bird.timer+=dt
        bird.hopPhase+=dt*7.5
        bird.squash=damp(bird.squash,1,12,dt)
        if(!birdCatNoticed&&bird.timer>0.28&&awakeIdle&&!chaseActive&&pourTimer<=0){
          birdCatNoticed=true
          enterState('bird-alert',0.42)
          squashX=0.92
          squashY=1.12
          spawnParticle({kind:'alert',x,y:y-105*u,vx:0,vy:-16,maxLife:0.55,size:11,rot:0,vrot:0})
        }
        if(bird.timer>6.5)startleBird()
      }else if(bird.phase==='flee'){
        bird.timer+=dt
        bird.wingPhase+=dt*26
        bird.squash=damp(bird.squash,1,10,dt)
        bird.x+=bird.vx*dt
        bird.y+=bird.vy*dt
        bird.vy-=85*dt
        if(bird.y<layout.topbarBottom-45||bird.x<-40||bird.x>layout.width+40)bird.phase='none'
      }

      // B1: Butterfly physics
      if(butterfly.phase==='flutter'){
        butterfly.timer+=dt
        butterfly.wingPhase+=dt*21
        const bBounds=propBounds()
        butterfly.x+=butterfly.vx*dt
        butterfly.y=butterfly.baseY+Math.sin(butterfly.timer*4.5)*22*u
        if(butterfly.x<bBounds.minX+16){butterfly.vx=Math.abs(butterfly.vx);butterfly.facing=1}
        if(butterfly.x>bBounds.maxX-16){butterfly.vx=-Math.abs(butterfly.vx);butterfly.facing=-1}
        if(awakeIdle&&!chaseActive&&pourTimer<=0&&Math.abs(butterfly.x-x)<210*baseScale()){
          butterflySwatMark=0
          enterState('butterfly-play',3.4)
        }
        if(butterfly.timer>5.2||butterfly.swats>=2){
          butterfly.phase='flee'
          butterfly.vx=(butterfly.x>=x?1:-1)*155
          butterfly.vy=-135
          butterfly.facing=butterfly.vx>=0?1:-1
        }
      }else if(butterfly.phase==='flee'){
        butterfly.wingPhase+=dt*28
        butterfly.x+=butterfly.vx*dt
        butterfly.y+=butterfly.vy*dt
        butterfly.vy-=40*dt
        if(butterfly.y<layout.topbarBottom-40||butterfly.x<-40||butterfly.x>layout.width+40)butterfly.phase='none'
      }

      // B2: Yarn ball physics
      if(yarn.phase==='rolling'||yarn.phase==='exit'){
        yarn.timer+=dt
        yarn.x+=yarn.vx*dt
        yarn.rot+=(yarn.vx*dt)/Math.max(8,yarn.radius*u)
        if(yarn.phase==='rolling')yarn.vx*=Math.exp(-1.1*dt)
        yarn.trailX.unshift(yarn.x-Math.sign(yarn.vx||1)*yarn.radius*u*0.7)
        yarn.trailY.unshift(yarn.y+yarn.radius*u*0.65)
        if(yarn.trailX.length>14){yarn.trailX.pop();yarn.trailY.pop()}
        if(yarn.phase==='rolling'){
          const bBounds=propBounds()
          if(yarn.x<bBounds.minX-12||yarn.x>bBounds.maxX+12){
            yarn.vx*=-0.75
            yarn.x=clamp(yarn.x,bBounds.minX-10,bBounds.maxX+10)
          }
          if(awakeIdle&&!chaseActive&&pourTimer<=0&&yarn.timer>0.25){
            enterState('yarn-chase',0)
          }
          if(Math.abs(yarn.vx)<18&&yarn.bats>=2){
            yarn.phase='exit'
            yarn.vx=(yarn.x>=layout.width*0.5?1:-1)*220
          }
          if(yarn.timer>7.5){
            yarn.phase='exit'
            yarn.vx=(yarn.x>=layout.width*0.5?1:-1)*220
          }
        }else{
          if(yarn.x<-60||yarn.x>layout.width+60){
            yarn.phase='none'
            yarn.trailX.length=0
            yarn.trailY.length=0
          }
        }
      }

      // B3: Falling leaf physics
      if(leaf.phase==='falling'){
        leaf.timer+=dt
        leaf.swayPhase+=dt*3.4
        leaf.x+=(leaf.vx+Math.sin(leaf.swayPhase)*38)*dt
        leaf.y+=leaf.vy*dt
        leaf.rot=Math.sin(leaf.swayPhase)*0.55
        if(awakeIdle&&!chaseActive&&pourTimer<=0&&leaf.y>layout.topbarBottom+65){
          enterState('leaf-catch',0)
        }
        if(leaf.y>=leaf.groundY){
          leaf.y=leaf.groundY
          leaf.phase='caught'
          leaf.timer=0
          leaf.rot=0.12
        }
      }else if(leaf.phase==='caught'){
        leaf.timer+=dt
        if(leaf.timer>3.2){
          leaf.phase='blow'
          leaf.vx=165
          leaf.vy=-58
        }
      }else if(leaf.phase==='blow'){
        leaf.x+=leaf.vx*dt
        leaf.y+=leaf.vy*dt
        leaf.rot+=dt*4.5
        if(leaf.x>layout.width+40||leaf.y<layout.topbarBottom-40)leaf.phase='none'
      }

      // B4: Laser red dot physics
      if(laser.phase==='active'){
        laser.timer+=dt
        laser.jitterPhase+=dt
        if(awakeIdle&&!chaseActive&&pourTimer<=0&&laser.timer>0.2){
          laserWigglePhase=0
          enterState('laser-stalk',0.78)
        }
        if(laser.timer>9.0)laser.phase='none'
      }

      // B5: Cardboard box physics
      if(box.phase==='appear'){
        box.timer+=dt
        box.alpha=damp(box.alpha,1,7,dt)
        box.scale=damp(box.scale,1,8,dt)
        if(box.timer>0.42){
          box.phase='idle'
          box.timer=0
          if(awakeIdle&&!chaseActive&&pourTimer<=0)enterState('box-approach',0)
        }
      }else if(box.phase==='idle'||box.phase==='occupied'){
        box.timer+=dt
        box.alpha=damp(box.alpha,1,8,dt)
        box.scale=damp(box.scale,1,8,dt)
        box.shake=damp(box.shake,0,10,dt)
        box.peekBoost=damp(box.peekBoost,0,4.5,dt)
        if(box.phase==='idle'&&box.timer>7.5)box.phase='fade'
      }else if(box.phase==='fade'){
        box.alpha=damp(box.alpha,0,5.5,dt)
        box.scale=damp(box.scale,0.82,5.5,dt)
        if(box.alpha<=0.03){box.phase='none';box.alpha=0}
      }

      // B6: Dried fish drop physics
      if(fish.phase==='falling'){
        fish.timer+=dt
        fish.vy=Math.min(260,fish.vy+320*dt)
        fish.y+=fish.vy*dt
        fish.rot+=dt*1.8
        if(fish.y>=fish.groundY){
          fish.y=fish.groundY
          fish.phase='landed'
          fish.rot=0.06
          fish.squash=0.72
          fish.timer=0
          if(awakeIdle&&!chaseActive&&pourTimer<=0)enterState('fish-approach',0)
        }
      }else if(fish.phase==='landed'){
        fish.timer+=dt
        fish.squash=damp(fish.squash,1,12,dt)
        if(fish.timer>10.5)fish.phase='none'
      }

      // Daytime warm sunbeam physics (light mode sunbathing spot)
      if(sunbeam.phase==='appear'){
        sunbeam.timer+=dt
        sunbeam.motePhase+=dt*1.4
        sunbeam.alpha=damp(sunbeam.alpha,1,4.5,dt)
        if(sunbeam.timer>0.65){
          sunbeam.phase='active'
          sunbeam.timer=0
          if(awakeIdle&&!chaseActive&&pourTimer<=0&&!isNight())enterState('sunbeam-approach',0)
        }
      }else if(sunbeam.phase==='active'){
        sunbeam.timer+=dt
        sunbeam.motePhase+=dt*1.4
        sunbeam.alpha=damp(sunbeam.alpha,1,5.5,dt)
        if(isNight()||sunbeam.timer>11.0)sunbeam.phase='fade'
      }else if(sunbeam.phase==='fade'){
        sunbeam.motePhase+=dt*1.4
        sunbeam.alpha=damp(sunbeam.alpha,0,3.5,dt)
        if(sunbeam.alpha<=0.02){sunbeam.phase='none';sunbeam.alpha=0}
      }
    }

    const s=baseScale()
    const sleepingNow=isRestingState()

    // Hover directly on cat -> affectionately rub ONLY when NOT sleeping/resting!
    if(!isPrelude&&hover==='cat'&&!chaseActive&&!sleepingNow&&!holdPetActive&&(state==='sit-calm'||state==='sit-meow'||state==='yawn'||state==='groom'||state==='head-tilt'||state==='loaf-happy'||state==='knead'||state==='belly-roll'||state==='stretch'||state==='scratch'||state==='stroll')){
      resumeState=sitBlend>0.5?'sit-calm':'loaf-happy'
      enterState('rubbing',0)
      rubSpawnAccum=0.42
      nearCatTimer=0
    }else if(state==='rubbing'&&hover!=='cat'){
      enterState(resumeState,3.4)
    }

    // Mouse lingering near cat -> anticipate, then transform cursor into mouse toy & start chase (ONLY when awake!)
    if(!chaseActive&&chaseCooldown<=0&&!sleepingNow&&pointer.inside&&!pointer.overUi&&hover!=='cat'&&hover!=='bowl'&&awakeIdle){
      const distToCat=Math.hypot(pointer.x-x,pointer.y-(y-48*u))
      if(distToCat<=320*s){
        const prevTimer=nearCatTimer
        nearCatTimer+=dt
        if(prevTimer<0.3&&nearCatTimer>=0.3){
          spawnParticle({
            kind:'sparkle',
            x:x+facing*14*s,
            y:y-(74+sitBlend*14)*s,
            vx:facing*8,
            vy:-14,
            maxLife:0.55,
            size:6.5,
            rot:0.2,
            vrot:1.4,
          })
        }
        if(nearCatTimer>=1.0){
          chaseActive=true
          nearCatTimer=0
          startleBird()
          syncCursor()
          enterState('chase',0)
          squashX=0.9
          squashY=1.14
          spawnParticle({
            kind:'sparkle',
            x,
            y:y-76*s,
            vx:0,
            vy:-20,
            maxLife:0.65,
            size:8,
            rot:0.2,
            vrot:1.8,
          })
        }
      }else{
        nearCatTimer=Math.max(0,nearCatTimer-dt*1.1)
      }
    }else if(sleepingNow||hover==='cat'||!pointer.inside||pointer.overUi){
      nearCatTimer=sleepingNow?0:Math.max(0,nearCatTimer-dt*1.5)
    }

    // State machine targets
    let targetSit=0
    let targetWalk=0
    let targetRun=0
    let targetStretch=0
    let targetScratch=0
    let targetGroom=0
    let targetBelly=0
    let targetKnead=0
    let targetStartle=0
    let targetAirplane=0
    let targetJumpY=0
    let targetDepthScale=1
    let targetSwat=0
    let targetHeadDrop=0
    let targetHeadTilt=0
    let targetRubX=0
    let targetRubY=0
    let targetEarFold=0
    let targetMouthOpen=0
    let targetBlushBoost=0
    let targetTailWagAmp=0.14
    let tailSpeed=2.2

    const home=homePoint()
    const feed=feedTarget()

    if(state==='dragged'){
      // Lifted slightly above the 2D layout plane: follow pointer smoothly with damped pendulum inertia swing!
      catOnForeground=true
      x=damp(x,dragTargetX,22,dt)
      y=damp(y,dragTargetY,22,dt)
      targetJumpY=28*u
      const vx=(x-dragPrevX)/Math.max(0.008,dt)
      dragPrevX=x
      // Canvas +Y points down: positive clockwise rotation trails the hanging body LEFT when moving RIGHT (vx > 0)
      const targetSwing=clamp(vx*0.00075,-0.42,0.42)
      dragSwingVel+=(targetSwing-dragSwingAngle)*42*dt
      dragSwingVel*=Math.exp(-7.5*dt)
      dragSwingAngle=clamp(dragSwingAngle+dragSwingVel*dt,-0.46,0.46)
      const hungryNow=foodLevel>0.02||pourTimer>0
      dragKickPhase+=dt*(hungryNow?11.5:5.8)
      targetSit=1
      targetWalk=0
      targetRun=0
    }else if(state==='drag-fall'){
      // Soft in-place planar set-down onto the released spot (no vertical drop to bottom of screen!)
      fallVy=Math.min(480,fallVy+1400*dt)
      jumpOffsetY=Math.max(0,jumpOffsetY-fallVy*dt)
      targetJumpY=jumpOffsetY
      x=damp(x,fallTargetX,14,dt)
      y=damp(y,fallTargetY,14,dt)
      dragSwingAngle=damp(dragSwingAngle,0,16,dt)
      dragKickPhase+=dt*7.5
      targetSit=1
      targetWalk=0
      targetRun=0
      if(jumpOffsetY<=0.1){
        jumpOffsetY=0
        targetJumpY=0
        x=fallTargetX
        y=fallTargetY
        dragSwingAngle=0
        squashX=1.18
        squashY=0.84
        spawnParticle({kind:'sparkle',x:x-18*u,y:y-10*u,vx:-16,vy:-18,maxLife:0.55,size:6.5,rot:0.2,vrot:1.6})
        spawnParticle({kind:'sparkle',x:x+18*u,y:y-10*u,vx:16,vy:-18,maxLife:0.55,size:6.5,rot:0.5,vrot:-1.6})

        const hasFood=foodLevel>0.02||pourTimer>0
        if(hasFood&&bowl){
          if(Math.hypot(x-feed.x,y-feed.y)<=105*s){
            // Released right beside filled bowl -> start eating immediately!
            x=feed.x
            y=feed.y
            facing=-1
            catOnForeground=false
            dropPlayTimer=0
            pendingReturnHome=false
            enterState('eating',0)
          }else{
            // Released elsewhere on the plane while bowl still has food -> walk across plane to bowl!
            facing=feed.x<x?-1:1
            dropPlayTimer=0
            pendingReturnHome=false
            spawnParticle({kind:'alert',x,y:y-88*u,vx:0,vy:-16,maxLife:0.55,size:10.5,rot:0,vrot:0})
            enterState('alert',0.35)
          }
        }else{
          // Normal drop: stay & play right at this planar spot for 7–11s, then walk back to corner!
          dropPlayTimer=7.0+Math.random()*4.0
          pendingReturnHome=true
          enterState('sit-calm',2.8)
        }
      }
    }else if(state==='steal-approach'){
      // Stage 1: Dash briskly in foreground toward the hovered control!
      catOnForeground=true
      const side=x>=steal.origCx?1:-1
      const targetX=clamp(steal.origCx+side*(steal.origW*0.5+24*u),62,layout.width-62)
      const targetY=clamp(steal.origCy+32*u,layout.topbarBottom+68,layout.footerTop-14)
      const dx=targetX-x
      const dy=targetY-y
      const dist=Math.hypot(dx,dy)
      if(dist>12){
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        targetWalk=1
        targetRun=dist>80*s?1:0
        targetSit=0.5
        targetEarFold=-0.24
        targetTailWagAmp=0.48
        tailSpeed=8.5
        const spd=targetRun>0?185:125
        const stepDist=Math.min(dist,spd*dt)
        x+=(dx/dist)*stepDist
        y+=(dy/dist)*stepDist
        pawCycles+=stepDist/(targetRun>0?108*s:66*s)
      }else{
        facing=steal.origCx<x?-1:1
        squashX=1.12
        squashY=0.88
        enterState('steal-grab',0.34)
      }
    }else if(state==='steal-grab'){
      // Stage 2: Open mouth & playfully snatch the control!
      catOnForeground=true
      facing=steal.origCx<x?-1:1
      targetSit=1
      targetWalk=0
      targetRun=0
      targetMouthOpen=0.78
      targetHeadTilt=facing*0.08
      targetTailWagAmp=0.45
      tailSpeed=8.0
      if(!steal.grabbed&&stateTimer>=0.14){
        steal.grabbed=true
        const mouthX=x-facingScale*32*u
        const mouthY=y-44*u
        steal.onUpdate?.({
          phase:'carrying',
          dx:mouthX-steal.origCx,
          dy:mouthY-steal.origCy-6,
          rot:-facing*7,
        })
        spawnParticle({kind:'sparkle',x:steal.origCx,y:steal.origCy-10,vx:0,vy:-18,maxLife:0.55,size:7.5,rot:0.2,vrot:1.8})
      }
      if(stateTimer>=stateDuration){
        enterState('steal-carry',0)
      }
    }else if(state==='steal-carry'){
      // Stage 3: Trot smugly back to sleeping corner carrying the live control in mouth!
      catOnForeground=true
      const carryTargetX=clamp(steal.stashX+36*u,70,layout.width-70)
      const carryTargetY=clamp(steal.stashY+18*u,layout.topbarBottom+68,layout.footerTop-16)
      const dx=carryTargetX-x
      const dy=carryTargetY-y
      const dist=Math.hypot(dx,dy)
      if(dist>10){
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        targetWalk=1
        targetRun=dist>100*s?1:0
        targetSit=0.5
        targetMouthOpen=0.45
        targetBlushBoost=0.6
        targetTailWagAmp=0.48
        tailSpeed=7.8
        const spd=targetRun>0?162:118
        const stepDist=Math.min(dist,spd*dt)
        x+=(dx/dist)*stepDist
        y+=(dy/dist)*stepDist
        pawCycles+=stepDist/(targetRun>0?108*s:66*s)
        const mouthX=x-facingScale*36*u
        const mouthY=y-46*u-Math.abs(Math.sin(pawCycles*Math.PI*2))*5*u
        const swingRot=Math.sin(pawCycles*Math.PI*4)*6.5-facing*5
        steal.onUpdate?.({
          phase:'carrying',
          dx:mouthX-steal.origCx,
          dy:mouthY-steal.origCy,
          rot:swingRot,
        })
        pawPrintDist+=stepDist
        if(pawPrintDist>=32){
          pawPrintDist=0
          spawnParticle({kind:'paw',x,y:y+2,vx:0,vy:0,maxLife:0.9,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
        }
      }else{
        facing=-1
        squashX=1.10
        squashY=0.90
        steal.onUpdate?.({
          phase:'stashed',
          dx:steal.stashX-steal.origCx,
          dy:steal.stashY-steal.origCy,
          rot:-5.5,
        })
        spawnParticle({kind:'heart',x:x-14*u,y:y-76*u,vx:0,vy:-20,maxLife:1.1,size:9,rot:0,vrot:0.4})
        enterState('steal-guard',0)
      }
    }else if(state==='steal-guard'){
      // Stage 4: Sit proudly guarding the stolen control until the user clicks cat or button!
      catOnForeground=true
      facing=-1
      targetSit=1
      targetWalk=0
      targetRun=0
      targetBlushBoost=0.75
      targetTailWagAmp=0.38
      tailSpeed=4.8
      targetHeadTilt=Math.sin(time*1.8)*0.09
      steal.guardSparkleAccum+=dt
      if(steal.guardSparkleAccum>=2.4){
        steal.guardSparkleAccum=0
        spawnParticle({
          kind:Math.random()>0.45?'sparkle':'heart',
          x:steal.stashX+(Math.random()-0.5)*28*u,
          y:steal.stashY-18*u,
          vx:(Math.random()-0.5)*10,
          vy:-16,
          maxLife:0.95,
          size:7.5,
          rot:0.2,
          vrot:1.2,
        })
      }
    }else if(state==='steal-return'){
      // Stage 5: Watch the rescued control spring-bounce back home!
      targetSit=1
      targetWalk=0
      targetRun=0
      targetStartle=clamp(1-stateTimer/0.38,0,1)
      targetEarFold=0.32*targetStartle
      targetHeadTilt=-0.12*targetStartle
      if(stateTimer>=stateDuration){
        enterState('sit-calm',2.8)
      }
    }else if(state==='hop-to-front'){
      // Smooth 3-stage parabolic leap from behind UI controls to foreground:
      // [0..0.22s] crouch behind -> [0.22..0.72s] leap arc + seamless layer swap at apex -> [0.72..0.96s] squishy foreground landing
      if(stateTimer<0.22){
        const p=clamp(stateTimer/0.22,0,1)
        targetSit=0.35
        targetWalk=0
        targetRun=0
        targetHeadDrop=0.14*p
        targetEarFold=-0.26
        targetTailWagAmp=0.45
        tailSpeed=8.5
        squashX=lerp(1,1.18,p)
        squashY=lerp(1,0.80,p)
        targetDepthScale=1
      }else if(stateTimer<0.72){
        const arcT=clamp((stateTimer-0.22)/0.50,0,1)
        const arc=Math.sin(arcT*Math.PI)
        targetWalk=1
        targetRun=1
        targetSit=0.5
        targetEarFold=-0.28
        targetTailWagAmp=0.52
        tailSpeed=9.5
        // Drive bounding gallop smoothly from launch pose -> mid-air stretch -> landing reach
        pawCycles=0.62+arcT*0.42
        targetJumpY=arc*78*u
        jumpOffsetY=targetJumpY
        targetDepthScale=1+arc*0.14
        if(arcT<0.18){
          squashX=0.86
          squashY=1.18
        }
        // Seamless single-frame layer handoff right at the parabolic apex!
        if(!hopApexSwitched&&arcT>=0.45){
          hopApexSwitched=true
          catOnForeground=true
          spawnParticle({
            kind:'sparkle',
            x:x-14*u,
            y:y-targetJumpY-68*u,
            vx:-18,
            vy:-18,
            maxLife:0.65,
            size:7.5,
            rot:0.2,
            vrot:1.8,
          })
          spawnParticle({
            kind:'sparkle',
            x:x+18*u,
            y:y-targetJumpY-62*u,
            vx:16,
            vy:-16,
            maxLife:0.6,
            size:6.5,
            rot:0.5,
            vrot:-1.6,
          })
        }
      }else{
        targetWalk=0
        targetRun=0
        targetSit=hopResumeState==='sit-calm'?1:0
        targetJumpY=0
        targetDepthScale=1
        targetBlushBoost=0.65
        targetTailWagAmp=0.38
        tailSpeed=5.5
        if(!hopLanded){
          hopLanded=true
          squashX=1.20
          squashY=0.82
          spawnParticle({
            kind:'heart',
            x:x+(Math.random()-0.5)*22*u,
            y:y-74*u,
            vx:(Math.random()-0.5)*14,
            vy:-22,
            maxLife:1.05,
            size:8.5,
            rot:0,
            vrot:0.4,
          })
        }
        if(stateTimer>=stateDuration){
          enterState(hopResumeState,hopResumeState==='sleeping'?sleepDurationForTone():3.4)
        }
      }
    }else if(state==='hop-to-back'){
      // Graceful parabolic hop back behind UI controls
      if(stateTimer<0.20){
        const p=clamp(stateTimer/0.20,0,1)
        targetSit=0.35
        targetWalk=0
        targetRun=0
        targetEarFold=-0.20
        squashX=lerp(1,1.14,p)
        squashY=lerp(1,0.84,p)
      }else if(stateTimer<0.66){
        const arcT=clamp((stateTimer-0.20)/0.46,0,1)
        const arc=Math.sin(arcT*Math.PI)
        targetWalk=1
        targetRun=1
        targetSit=0.5
        pawCycles=0.62+arcT*0.40
        targetJumpY=arc*64*u
        jumpOffsetY=targetJumpY
        targetDepthScale=1-arc*0.09
        if(!hopApexSwitched&&arcT>=0.50){
          hopApexSwitched=true
          catOnForeground=false
        }
      }else{
        targetWalk=0
        targetRun=0
        targetSit=1
        targetJumpY=0
        targetDepthScale=1
        if(!hopLanded){
          hopLanded=true
          squashX=1.14
          squashY=0.88
        }
        if(stateTimer>=stateDuration){
          enterState('sit-calm',3.4)
        }
      }
    }else if(state==='entry-peek'){
      targetSit=0
      targetWalk=0
      targetRun=0
      facing=-1
      y=home.y
      const hiddenX=layout.width+84*u
      const peekX=layout.width+14*u
      if(stateTimer<0.28){
        // Gently peek head & front paws out from the right edge
        const t=clamp(stateTimer/0.28,0,1)
        const ease=1-Math.pow(1-t,3)
        x=lerp(hiddenX,peekX,ease)
        targetEarFold=-0.22
        targetHeadTilt=-0.04
        targetRubX=-3
        targetRubY=-2
        peekLookX=-2.2
        peekLookY=-1.2
        targetTailWagAmp=0.14
      }else if(stateTimer<0.64){
        // Look around upward-left curiously
        x=peekX
        targetEarFold=-0.24
        targetHeadTilt=-0.12
        targetRubX=-6.5
        targetRubY=-4.5
        peekLookX=-2.8
        peekLookY=-2.1
        targetTailWagAmp=0.22
        if(!entryPeekSparkled&&stateTimer>0.36){
          entryPeekSparkled=true
          spawnParticle({
            kind:'sparkle',
            x:x-58*u,
            y:y-88*u,
            vx:-10,
            vy:-16,
            maxLife:0.55,
            size:6.5,
            rot:0.25,
            vrot:1.4,
          })
        }
      }else if(stateTimer<0.98){
        // Glance down-left across the workspace & sleeping spot
        x=peekX-3*u
        targetEarFold=-0.18
        targetHeadTilt=0.10
        targetRubX=-4.5
        targetRubY=3.2
        peekLookX=-2.4
        peekLookY=1.9
        targetTailWagAmp=0.28
        tailSpeed=4.8
      }else{
        // Spot the cozy home corner, coil slightly with anticipation, then pounce out!
        const p=clamp((stateTimer-0.98)/Math.max(0.01,stateDuration-0.98),0,1)
        x=peekX-3*u+Math.sin(p*Math.PI)*9*u
        targetEarFold=-0.30
        targetHeadTilt=-0.05
        targetRubX=4*p
        targetRubY=2.5*p
        peekLookX=-2.8
        peekLookY=0.3
        targetTailWagAmp=0.40
        tailSpeed=7.6
        if(!entryPeekSpotted){
          entryPeekSpotted=true
          squashX=1.10
          squashY=0.90
          spawnParticle({
            kind:'sparkle',
            x:x-46*u,
            y:y-92*u,
            vx:-8,
            vy:-20,
            maxLife:0.52,
            size:7.5,
            rot:0.15,
            vrot:1.8,
          })
        }
      }
      if(stateTimer>=stateDuration){
        entryRunStartDist=Math.max(120,x-home.x)
        squashX=0.88
        squashY=1.14
        walkBlend=0.72
        runBlend=1
        enterState('entry-run',0)
      }
    }else if(state==='entry-run'){
      targetSit=0.5
      targetWalk=1
      targetRun=1
      targetEarFold=-0.18
      targetTailWagAmp=0.42
      tailSpeed=8.4
      facing=-1
      const dx=home.x-x
      const dist=Math.abs(dx)
      if(dist>3){
        const baseSpeed=Math.max(240,entryRunStartDist/0.68)
        const decel=clamp(dist/58,0.46,1)
        const stepDist=Math.min(dist,baseSpeed*decel*dt)
        x-=stepDist
        y=home.y
        pawCycles+=stepDist/(110*s)
        pawPrintDist+=stepDist
        if(pawPrintDist>=26){
          pawPrintDist=0
          spawnParticle({
            kind:'paw',
            x:x+10*u,
            y:y+2,
            vx:0,
            vy:0,
            maxLife:0.9,
            size:3.5,
            rot:Math.PI,
            vrot:0,
          })
        }
        if(Math.random()<dt*5.5){
          spawnParticle({
            kind:'sparkle',
            x:x+24*u+(Math.random()-0.5)*14,
            y:y-22*u+(Math.random()-0.5)*16,
            vx:16+Math.random()*14,
            vy:-12-Math.random()*12,
            maxLife:0.45,
            size:4.6,
            rot:Math.random()*Math.PI,
            vrot:1.6,
          })
        }
      }else{
        x=home.x
        y=home.y
        facing=-1
        squashX=1.15
        squashY=0.87
        enterState('entry-settle',0.52)
      }
    }else if(state==='entry-settle'){
      targetSit=0
      targetWalk=0
      targetRun=0
      const settleEnv=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
      targetHeadDrop=0.36*settleEnv
      targetEarFold=0.16*settleEnv
      targetTailWagAmp=lerp(0.18,0.05,settleEnv)
      tailSpeed=1.4
      if(stateTimer>=stateDuration){
        squashX=1.05
        squashY=0.95
        spawnParticle({
          kind:'zzz',
          x:x-22*u,
          y:y-72*u,
          vx:-8,
          vy:-18,
          maxLife:1.3,
          size:10.5,
          rot:-0.14,
          vrot:0.12,
        })
        enterState('entry-ripple',0.86)
      }
    }else if(state==='entry-ripple'){
      targetSit=0
      targetWalk=0
      targetRun=0
      targetHeadDrop=0.36
      targetEarFold=0.16
      targetTailWagAmp=0.05
      tailSpeed=1.0
      entryRippleProgress=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
      if(entryRippleProgress>=1&&!preludeSignalled){
        preludeSignalled=true
        options?.entrancePrelude?.onCovered()
      }
    }else if(state==='sit-calm'){
      targetSit=1
      targetHeadTilt=Math.sin(time*1.1)*0.022
      if(nearCatTimer>0.25&&pointer.inside){
        const dx=pointer.x-x
        if(Math.abs(dx)>20)facing=dx<0?-1:1
        targetEarFold=-0.22
        targetHeadTilt=clamp((pointer.y-(y-48*s))*0.0014,-0.14,0.14)
      }
      if(stateTimer>=stateDuration){
        const r=Math.random()
        if(isNight()){
          // Night (dark mode): calmer, sleepier weights
          if(r<0.32)enterState('yawn',2.75)
          else if(r<0.58)enterState('head-tilt',3.0)
          else if(r<0.76)enterState('groom',3.0)
          else if(r<0.90)enterState('loaf-happy',2.8)
          else{
            squashX=0.86
            squashY=1.18
            enterState('startle',1.45)
          }
        }else{
          // Day (light mode): playful, curious, energetic weights
          if(r<0.22)enterState('sit-meow',1.85)
          else if(r<0.42)enterState('groom',3.2)
          else if(r<0.60)enterState('chase-tail',2.6)
          else if(r<0.76)enterState('head-tilt',2.6)
          else if(r<0.90)enterState('yawn',2.5)
          else{
            squashX=0.86
            squashY=1.18
            enterState('startle',1.45)
          }
        }
      }
    }else if(state==='groom'){
      // A1: Sitting upright licking front paw & swiping face/ear
      targetSit=1
      targetGroom=1
      groomPhase+=dt*7.8
      targetHeadTilt=0.06+Math.sin(groomPhase)*0.07
      targetEarFold=Math.max(0,Math.sin(groomPhase*0.5))*0.34
      targetTailWagAmp=0.12
      if(stateTimer>=stateDuration)enterState('loaf-happy',3.2)
    }else if(state==='head-tilt'){
      // A5: Curious 15° head tilt gazing out while plush tail sweeps slowly
      targetSit=1
      const p=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
      const tiltEnv=p<0.2?p/0.2:p<0.8?1:clamp((1-p)/0.2,0,1)
      targetHeadTilt=0.25*tiltEnv
      targetEarFold=-0.22*tiltEnv
      targetTailWagAmp=0.42
      tailSpeed=2.4
      if(stateTimer>=stateDuration)enterState('loaf-happy',3.0)
    }else if(state==='chase-tail'){
      // A6: Playful little spins & hops chasing its own snowball tail!
      targetSit=1
      tailChaseSpin+=dt*8.5
      const p=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
      if(p<0.76){
        facing=Math.sin(tailChaseSpin)>=0?1:-1
        targetJumpY=Math.abs(Math.sin(tailChaseSpin*1.4))*14*u
        targetHeadTilt=facing*0.14
        targetTailWagAmp=0.58
        tailSpeed=9.5
      }else{
        facing=-1
        targetJumpY=0
        targetHeadTilt=0
        targetTailWagAmp=0.14
      }
      if(stateTimer>=stateDuration)enterState('sit-calm',2.8)
    }else if(state==='startle'){
      // A3: Sudden startled fluff puff + airplane ears + hop, then acts completely cool
      targetSit=1
      const p=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
      if(p<0.38){
        const hp=p/0.38
        targetJumpY=Math.sin(hp*Math.PI)*30*u
        targetStartle=1
        targetAirplane=1
        targetEarFold=0.58
        targetTailWagAmp=0.55
        tailSpeed=10
      }else{
        targetStartle=clamp(1-(p-0.38)/0.35,0,1)
        targetAirplane=targetStartle
        targetEarFold=0.2*targetStartle
        targetTailWagAmp=0.14
      }
      if(stateTimer>=stateDuration)enterState('loaf-happy',3.2)
    }else if(state==='knead'){
      // A4: Blissful alternating paw kneading ("making biscuits") with purrs & blush
      targetSit=0
      targetKnead=1
      kneadPhase+=dt*4.6
      targetHeadTilt=Math.sin(kneadPhase*0.5)*0.055
      targetEarFold=0.35
      targetBlushBoost=0.85
      targetTailWagAmp=0.22
      tailSpeed=2.8
      kneadPurrAccum+=dt
      if(kneadPurrAccum>=0.75){
        kneadPurrAccum=0
        spawnParticle({
          kind:Math.random()>0.4?'purr':'heart',
          x:x+(Math.random()-0.5)*34*u,
          y:y-68*u,
          vx:(Math.random()-0.5)*10,
          vy:-18,
          maxLife:1.05,
          size:9.5,
          rot:0,
          vrot:0.3,
        })
      }
      if(stateTimer>=stateDuration)enterState('sleeping',sleepDurationForTone())
    }else if(state==='belly-roll'){
      // A2: Flopping belly-up showing tummy & gently kicking 4 paws
      targetSit=0
      targetBelly=1
      bellyPhase+=dt*2.4
      targetBlushBoost=0.9
      targetTailWagAmp=0.32
      tailSpeed=4.2
      if(stateTimer>=stateDuration){
        squashX=1.08
        squashY=0.92
        enterState('loaf-happy',3.0)
      }
    }else if(state==='hold-pet'){
      // C2: Sustained long-press petting bliss
      targetSit=0
      targetKnead=0.75
      kneadPhase+=dt*4.8
      targetEarFold=0.52
      targetBlushBoost=1.0
      targetHeadTilt=Math.sin(time*4.5)*0.08
      targetTailWagAmp=0.42
      tailSpeed=6.2
      holdPetAccum+=dt
      if(holdPetAccum>=0.38){
        holdPetAccum=0
        spawnParticle({
          kind:Math.random()>0.35?'heart':'purr',
          x:x+(Math.random()-0.5)*46*u,
          y:y-66*u,
          vx:(Math.random()-0.5)*14,
          vy:-24,
          maxLife:1.15,
          size:9.5,
          rot:(Math.random()-0.5)*0.3,
          vrot:0.4,
        })
      }
    }else if(state==='tsundere-swat'){
      // C1: Rapid-click playful swat & haughty scurry a few steps away!
      if(stateTimer<0.42){
        targetSit=1
        targetSwat=Math.sin((stateTimer/0.42)*Math.PI)
        targetEarFold=0.42
        targetBlushBoost=0.65
        targetTailWagAmp=0.5
        tailSpeed=9.0
      }else{
        const dx=tsundereTargetX-x
        if(Math.abs(dx)>5){
          facing=dx<0?-1:1
          targetWalk=1
          targetRun=1
          targetSit=0.5
          const stepDist=Math.min(Math.abs(dx),165*dt)
          x+=Math.sign(dx)*stepDist
          pawCycles+=stepDist/(100*s)
        }else{
          facing=pointer.x<x?-1:1
          targetWalk=0
          targetRun=0
          targetSit=1
          targetHeadTilt=-0.10
          targetEarFold=0.35
          if(stateTimer>=stateDuration){
            enterState('sit-calm',3.0)
          }
        }
      }
    }else if(state==='butterfly-play'){
      // B1: Watching & jumping playfully to swat the fluttering butterfly
      if(butterfly.phase!=='flutter'){
        enterState('sit-calm',2.4)
      }else{
        const b=propBounds()
        targetSit=1
        facing=butterfly.x<x?-1:1
        targetEarFold=-0.24
        targetHeadTilt=clamp((butterfly.y-(y-70*u))*0.0025,-0.22,0.12)
        targetTailWagAmp=0.48
        tailSpeed=8.2
        const dx=butterfly.x-x
        const desiredY=clamp(butterfly.baseY+72*s,b.minY+12,b.maxY)
        const dy=desiredY-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>64*s||Math.abs(dy)>34*s){
          targetWalk=1
          targetRun=0
          const stepDist=Math.min(dist,108*dt)
          if(dist>1){
            x+=(dx/dist)*stepDist
            y+=(dy/dist)*stepDist
          }
          pawCycles+=stepDist/(64*s)
        }else{
          const swatIdx=Math.floor(stateTimer/1.15)
          const sub=stateTimer%1.15
          if(sub<0.42){
            targetJumpY=Math.sin((sub/0.42)*Math.PI)*34*u
            targetSwat=Math.sin((sub/0.42)*Math.PI)
            if(swatIdx!==butterflySwatMark){
              butterflySwatMark=swatIdx
              butterfly.swats++
              butterfly.vx=(butterfly.x>=x?1:-1)*115
              spawnParticle({kind:'sparkle',x:butterfly.x,y:butterfly.y,vx:0,vy:-18,maxLife:0.5,size:6.5,rot:0.2,vrot:1.8})
            }
          }
        }
        if(stateTimer>=stateDuration)enterState('sit-calm',2.8)
      }
    }else if(state==='yarn-chase'){
      // B2: Running in 2D plane to yarn ball & batting it playfully
      if(yarn.phase==='none'||yarn.phase==='exit'){
        enterState('sit-calm',2.5)
      }else{
        const dx=yarn.x-x
        const dy=(yarn.y+10*s)-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        if(dist>48*s){
          targetWalk=1
          targetRun=dist>105*s?1:0
          targetSit=0.5
          const spd=targetRun>0?158:106
          const stepDist=Math.min(Math.max(0,dist-40*s),spd*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(targetRun>0?108*s:66*s)
        }else{
          targetSit=1
          targetSwat=1
          yarn.bats++
          yarn.vx=(dx>=0?1:-1)*(195+Math.random()*55)
          squashX=0.92
          squashY=1.10
          spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y-10*u,vx:Math.sign(yarn.vx)*18,vy:-18,maxLife:0.5,size:6.5,rot:0.3,vrot:1.7})
          if(yarn.bats>=2){
            yarn.phase='exit'
            yarn.vx=(dx>=0?1:-1)*230
            enterState('sit-calm',2.6)
          }
        }
      }
    }else if(state==='leaf-catch'){
      // B3: Tracking falling leaf in 2D plane & catching it proudly under paw
      if(leaf.phase==='none'||leaf.phase==='blow'){
        enterState('sit-calm',2.4)
      }else if(leaf.phase==='falling'){
        const dx=leaf.x-x
        const dy=(leaf.groundY+4)-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        if(dist>28*s){
          targetWalk=1
          targetRun=0
          targetSit=0.5
          const stepDist=Math.min(Math.max(0,dist-18*s),112*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(64*s)
        }else{
          targetSit=1
          targetHeadTilt=-0.16
          targetEarFold=-0.22
          targetTailWagAmp=0.42
          tailSpeed=6.8
        }
      }else{
        targetSit=0
        facing=leaf.x<x?-1:1
        targetBlushBoost=0.75
        targetTailWagAmp=0.45
        tailSpeed=6.5
        if(leaf.timer>2.6){
          leaf.phase='blow'
          leaf.vx=165
          leaf.vy=-58
          enterState('sit-calm',2.4)
        }
      }
    }else if(state==='laser-stalk'){
      // B4a: Low wiggle crouch eyeing the red laser dot
      if(laser.phase!=='active'){
        enterState('sit-calm',2.4)
      }else{
        facing=laser.x<x?-1:1
        laserWigglePhase+=dt*14
        targetSit=0
        targetHeadDrop=0.14
        targetEarFold=-0.26
        targetRubX=Math.sin(laserWigglePhase)*4.5
        targetTailWagAmp=0.52
        tailSpeed=9.5
        if(stateTimer>=stateDuration){
          squashX=0.86
          squashY=1.18
          enterState('laser-pounce',0.58)
        }
      }
    }else if(state==='laser-pounce'){
      // B4b: Pouncing in 2D plane toward the red dot -> dot teleports or vanishes!
      if(laser.phase!=='active'){
        enterState('sit-calm',2.4)
      }else{
        const dx=laser.x-x
        const dy=(laser.y+8*s)-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        targetWalk=1
        targetRun=1
        targetSit=0.5
        const p=clamp(stateTimer/Math.max(0.01,stateDuration),0,1)
        targetJumpY=Math.sin(p*Math.PI)*24*u
        const stepDist=Math.min(dist,220*dt)
        if(dist>1){
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
        }
        pawCycles+=stepDist/(100*s)
        if(Math.hypot(laser.x-x,(laser.y+8*s)-y)<34*s||stateTimer>=stateDuration){
          squashX=1.16
          squashY=0.85
          if(laser.jumpsLeft>0){
            laser.jumpsLeft--
            const b=propBounds()
            const side=x>b.minX+180?-1:1
            laser.x=clamp(x+side*(105+Math.random()*75),b.minX,b.maxX)
            laser.y=clamp(y+(Math.random()-0.5)*90,b.minY+12,b.maxY)
            laserWigglePhase=0
            enterState('laser-stalk',0.62)
          }else{
            laser.phase='none'
            laserConfusedSpawned=false
            enterState('laser-confused',1.95)
          }
        }
      }
    }else if(state==='laser-confused'){
      // B4c: Puzzled head tilt with floating '?' when laser dot disappears
      targetSit=1
      targetHeadTilt=Math.sin(stateTimer*2.2)*0.22
      targetEarFold=-0.18
      targetTailWagAmp=0.18
      if(!laserConfusedSpawned&&stateTimer>0.18){
        laserConfusedSpawned=true
        spawnParticle({
          kind:'question',
          x:x+facing*16*u,
          y:y-106*u,
          vx:0,
          vy:-14,
          maxLife:1.25,
          size:14,
          rot:0.08,
          vrot:0,
        })
      }
      if(stateTimer>=stateDuration)enterState('sit-calm',2.8)
    }else if(state==='box-approach'){
      // B5a: Trotting curiously in 2D plane to the cardboard box & hopping inside
      if(box.phase==='none'||box.phase==='fade'){
        enterState('sit-calm',2.4)
      }else{
        const dx=box.x-x
        const dy=box.y-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        if(dist>14){
          targetWalk=1
          targetRun=0
          targetSit=0.5
          const stepDist=Math.min(dist,102*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(64*s)
        }else{
          x=box.x
          y=box.y
          facing=-1
          box.phase='occupied'
          box.shake=5.5
          squashX=0.88
          squashY=1.16
          spawnParticle({kind:'heart',x:box.x,y:box.y-64*u,vx:0,vy:-20,maxLife:1.0,size:8.5,rot:0,vrot:0.4})
          enterState('box-inside',5.8)
        }
      }
    }else if(state==='box-inside'){
      // B5b: Snugly sitting inside the cardboard box; at night curls up for a cozy box nap with Zzz!
      x=box.x
      y=box.y
      targetSit=1
      const nightNapping=isNight()&&stateTimer>1.8
      targetEarFold=nightNapping?0.18:-0.20
      targetHeadDrop=nightNapping?0.24:0
      targetHeadTilt=nightNapping?0.04:Math.sin(time*1.8)*0.09
      targetTailWagAmp=nightNapping?0.05:0.18
      if(nightNapping){
        boxNightSleepAccum+=dt
        if(boxNightSleepAccum>=1.35){
          boxNightSleepAccum=0
          spawnParticle({
            kind:Math.random()<0.28?'moon':'zzz',
            x:box.x+16*u,
            y:box.y-74*u,
            vx:6,
            vy:-16,
            maxLife:1.4,
            size:9.5,
            rot:-0.15,
            vrot:0.12,
          })
        }
      }
      if(stateTimer>=stateDuration){
        boxNightSleepAccum=0
        box.phase='fade'
        box.shake=4.5
        squashX=0.90
        squashY=1.15
        jumpOffsetY=24*u
        enterState(isNight()?'loaf-happy':'sit-calm',2.6)
      }
    }else if(state==='sunbeam-approach'){
      // Daytime: happily trot in 2D plane into the warm sunlit patch and flop belly-up to sunbathe!
      if(sunbeam.phase==='none'||sunbeam.phase==='fade'||isNight()){
        enterState('sit-calm',2.4)
      }else{
        const dx=sunbeam.x-x
        const dy=(sunbeam.y-2)-y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        if(dist>14){
          targetWalk=1
          targetRun=0
          targetSit=0.5
          const stepDist=Math.min(dist,104*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(64*s)
        }else{
          x=sunbeam.x
          y=sunbeam.y-2
          facing=-1
          squashX=1.12
          squashY=0.88
          spawnParticle({kind:'heart',x,y:y-66*u,vx:0,vy:-20,maxLife:1.1,size:9,rot:0,vrot:0.4})
          enterState('belly-roll',4.6)
        }
      }
    }else if(state==='fish-approach'){
      // B6a: Sniffing & happily trotting in 2D plane over to dropped dried fish
      if(fish.phase==='none'||fish.phase==='eaten'){
        enterState('sit-calm',2.4)
      }else{
        const targetX=fish.x+(x>=fish.x?34*u:-34*u)
        const targetY=fish.groundY+4
        const dx=targetX-x
        const dy=targetY-y
        const dist=Math.hypot(dx,dy)
        facing=fish.x<x?-1:1
        if(dist>10){
          targetWalk=1
          targetRun=dist>90*s?1:0
          targetSit=0.5
          const spd=targetRun>0?148:106
          const stepDist=Math.min(dist,spd*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(targetRun>0?108*s:64*s)
        }else{
          facing=fish.x<x?-1:1
          enterState('fish-eat',2.7)
        }
      }
    }else if(state==='fish-eat'){
      // B6b: Munching the dried fish happily with crumbs & hearts
      facing=fish.x<x?-1:1
      targetSit=0
      eatPhase+=dt*7.5
      const dip=(Math.sin(eatPhase)+1)*0.5
      targetHeadDrop=0.45+dip*0.26
      targetMouthOpen=Math.max(0,Math.sin(eatPhase*1.6))*0.65
      targetBlushBoost=0.9
      targetTailWagAmp=0.42
      tailSpeed=6.8
      eatSpawnAccum+=dt
      if(eatSpawnAccum>=0.48){
        eatSpawnAccum=0
        fish.bites=Math.min(3,fish.bites+1)
        spawnParticle({
          kind:Math.random()>0.45?'crumb':'heart',
          x:fish.x+(Math.random()-0.5)*14,
          y:fish.y-8,
          vx:(Math.random()-0.5)*28,
          vy:-24-Math.random()*16,
          maxLife:0.85,
          size:Math.random()>0.45?2.5:8,
          rot:0,
          vrot:0.4,
        })
      }
      if(stateTimer>=stateDuration){
        fish.phase='none'
        squashX=1.08
        squashY=0.92
        enterState('knead',2.8)
      }
    }else if(state==='sit-meow'){
      targetSit=1
      const m1=stateTimer<0.72?Math.sin((stateTimer/0.72)*Math.PI):0
      const m2=stateTimer>1.02&&stateTimer<1.74?Math.sin(((stateTimer-1.02)/0.72)*Math.PI):0
      const m=Math.max(m1,m2)
      targetMouthOpen=m
      targetHeadTilt=-0.06*m
      targetTailWagAmp=0.22
      if(Math.abs(stateTimer-0.12)<dt*1.2||Math.abs(stateTimer-1.12)<dt*1.2){
        squashX=0.96
        squashY=1.05
        spawnParticle({
          kind:'sparkle',
          x:x+facing*24*s,
          y:y-84*s,
          vx:facing*14,
          vy:-18,
          maxLife:0.65,
          size:6,
          rot:0.3,
          vrot:1.2,
        })
      }
      if(stateTimer>=stateDuration)enterState('yawn',2.75)
    }else if(state==='yawn'){
      targetSit=1
      const p=clamp(stateTimer/stateDuration,0,1)
      const env=p<0.28?p/0.28:p<0.74?1:clamp((1-p)/0.26,0,1)
      targetHeadTilt=-0.16*env
      targetEarFold=0.38*env
      targetMouthOpen=1.55*env
      targetBlushBoost=0.5*env
      targetTailWagAmp=0.1
      if(p>0.42&&!yawnPuffSpawned){
        yawnPuffSpawned=true
        spawnParticle({
          kind:'purr',
          x:x+facing*34*u,
          y:y-92*u,
          vx:facing*14,
          vy:-14,
          maxLife:0.9,
          size:11,
          rot:0,
          vrot:0,
        })
      }
      if(stateTimer>=stateDuration){
        if(pendingNightSleep){
          pendingNightSleep=false
          enterState('sleeping',sleepDurationForTone())
        }else{
          enterState('loaf-happy',isNight()?2.8:3.6)
        }
      }
    }else if(state==='loaf-happy'){
      targetSit=0
      targetTailWagAmp=isNight()?0.11:0.18
      if(nearCatTimer>0.25&&pointer.inside){
        const dx=pointer.x-x
        if(Math.abs(dx)>20)facing=dx<0?-1:1
        targetEarFold=-0.22
        targetHeadTilt=clamp((pointer.y-(y-38*s))*0.0012,-0.12,0.12)
      }
      if(stateTimer>=stateDuration){
        const r=Math.random()
        if(isNight()){
          if(r<0.58)enterState('sleeping',sleepDurationForTone())
          else if(r<0.80)enterState('knead',3.6)
          else if(r<0.94)enterState('loaf-love',3.4)
          else{
            squashX=0.86
            squashY=1.18
            enterState('startle',1.4)
          }
        }else{
          if(r<0.30)enterState('belly-roll',3.6)
          else if(r<0.54)enterState('scratch',2.9)
          else if(r<0.74)enterState('knead',3.0)
          else enterState('sleeping',sleepDurationForTone())
        }
      }
    }else if(state==='sleeping'){
      targetSit=0
      targetHeadDrop=0.36
      targetEarFold=0.16
      targetTailWagAmp=isNight()?0.035:0.05
      tailSpeed=isNight()?0.8:1.0
      sleepSpawnAccum+=dt
      if(sleepSpawnAccum>=(isNight()?1.25:1.1)){
        sleepSpawnAccum=0
        const useMoon=isNight()&&Math.random()<0.28
        spawnParticle({
          kind:useMoon?'moon':'zzz',
          x:x+facing*26*u,
          y:y-76*u,
          vx:facing*8,
          vy:-18,
          maxLife:1.5,
          size:useMoon?11:(9.5+(Math.random()*3)),
          rot:-0.15,
          vrot:0.12,
        })
      }
      if(stateTimer>=stateDuration){
        deepSleep=false
        enterState('stretch',3.2)
      }
    }else if(state==='stretch'){
      targetSit=0
      const p=clamp(stateTimer/stateDuration,0,1)
      const env=p<0.22?p/0.22:p<0.72?1:clamp((1-p)/0.28,0,1)
      targetStretch=env
      targetEarFold=0.22*env
      targetHeadTilt=0.08*env
      targetBlushBoost=0.55*env
      targetTailWagAmp=0.28
      tailSpeed=4.5
      stretchSparkleAccum+=dt
      if(stretchSparkleAccum>=0.75&&env>0.6){
        stretchSparkleAccum=0
        spawnParticle({
          kind:'sparkle',
          x:x+(Math.random()-0.5)*64*u,
          y:y-70*u,
          vx:0,
          vy:-18,
          maxLife:0.75,
          size:6.5,
          rot:0.2,
          vrot:1.4,
        })
      }
      if(stateTimer>=stateDuration){
        if(pendingMorningGreet){
          pendingMorningGreet=false
          enterState('sit-meow',1.85)
        }else if(isNight()){
          if(Math.random()<0.55)enterState('knead',3.4)
          else enterState('loaf-love',3.2)
        }else{
          if(Math.random()<0.48)enterState('belly-roll',3.4)
          else enterState('scratch',2.9)
        }
      }
    }else if(state==='scratch'){
      targetSit=0.2
      targetScratch=1
      targetEarFold=-0.14
      targetTailWagAmp=0.32
      tailSpeed=6.0
      scratchPhase+=dt*11.5
      targetHeadTilt=Math.sin(scratchPhase*0.5)*0.06
      const strokeIdx=Math.floor(scratchPhase/Math.PI)
      if(strokeIdx!==scratchStrokeMark){
        scratchStrokeMark=strokeIdx
        spawnParticle({
          kind:'scratch',
          x:x+facing*(34+(strokeIdx%2)*14)*u,
          y:y-6*u,
          vx:facing*12,
          vy:-12,
          maxLife:0.65,
          size:11,
          rot:facing*0.25,
          vrot:0,
        })
      }
      if(stateTimer>=stateDuration)enterState('loaf-love',3.0)
    }else if(state==='loaf-love'){
      targetSit=0
      targetHeadDrop=0.68
      targetTailWagAmp=0.24
      loveSpawnAccum+=dt
      if(loveSpawnAccum>=0.85){
        loveSpawnAccum=0
        spawnParticle({
          kind:'heart',
          x:x-22*s+(Math.random()-0.5)*26,
          y:y-52*s,
          vx:(Math.random()-0.5)*14,
          vy:-20-Math.random()*12,
          maxLife:1.45,
          size:8.5+Math.random()*3,
          rot:(Math.random()-0.5)*0.35,
          vrot:(Math.random()-0.5)*0.5,
        })
      }
      if(stateTimer>=stateDuration){
        const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+92:92
        const minStrollX=Math.min(sbRight,layout.width-120)
        const maxStrollX=Math.max(minStrollX+20,layout.width-92)
        const minStrollY=Math.max(layout.topbarBottom+104*u,138)
        const maxStrollY=Math.max(minStrollY,layout.footerTop-12)
        const distHome=Math.hypot(home.x-x,home.y-y)
        if(!pendingReturnHome&&distHome>95){
          strollTargetX=home.x
          strollTargetY=home.y
        }else{
          const step=(120+Math.random()*80)*s
          const goLeft=x-step>=minStrollX
          strollTargetX=clamp(x+(goLeft?-step:step),minStrollX,maxStrollX)
          strollTargetY=pendingReturnHome?clamp(y+(Math.random()-0.5)*40,minStrollY,maxStrollY):home.y
        }
        if(Math.hypot(strollTargetX-x,strollTargetY-y)>36)enterState('stroll',0)
        else enterState('sit-calm',3.4)
      }
    }else if(state==='stroll'){
      targetSit=0.5
      targetWalk=1
      targetRun=0
      targetTailWagAmp=0.28
      tailSpeed=4.6
      const dx=strollTargetX-x
      const dy=strollTargetY-y
      const dist=Math.hypot(dx,dy)
      if(dist>4){
        if(Math.abs(dx)>4)facing=dx<0?-1:1
        const speed=88
        const stepDist=Math.min(dist,speed*dt)
        x+=(dx/dist)*stepDist
        y+=(dy/dist)*stepDist
        pawCycles+=stepDist/(64*s)
        pawPrintDist+=stepDist
        if(pawPrintDist>=28){
          pawPrintDist=0
          spawnParticle({
            kind:'paw',
            x,
            y:y+2,
            vx:0,
            vy:0,
            maxLife:1.1,
            size:3.5,
            rot:Math.atan2(dy,dx),
            vrot:0,
          })
        }
      }else{
        x=strollTargetX
        y=strollTargetY
        facing=-1
        squashX=1.06
        squashY=0.94
        enterState('sit-calm',3.4)
      }
    }else if(state==='rubbing'){
      targetSit=resumeState==='sit-calm'?0.85:0
      targetEarFold=0.45
      targetBlushBoost=1.0
      targetTailWagAmp=0.42
      tailSpeed=6.6
      const dx=pointer.x-x
      if(Math.abs(dx)>10)facing=dx<0?-1:1
      const localDx=clamp((pointer.x-x)*facingScale,-34,34)
      const localDy=clamp(pointer.y-(y-56*u),-24,20)
      const osc=Math.sin(time*6.8)
      targetRubX=localDx*0.44+osc*7.0
      targetRubY=localDy*0.28+Math.abs(osc)*3.2
      targetHeadTilt=osc*0.155
      rubSpawnAccum+=dt
      if(rubSpawnAccum>=0.52){
        rubSpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.42?'heart':'purr',
          x:x+(Math.random()-0.5)*42*s,
          y:y-(64+sitBlend*18)*u,
          vx:(Math.random()-0.5)*14,
          vy:-22-Math.random()*10,
          maxLife:1.05,
          size:9.5,
          rot:(Math.random()-0.5)*0.3,
          vrot:0.4,
        })
      }
    }else if(state==='enjoy'){
      targetSit=resumeState==='sit-calm'?0.85:0
      targetEarFold=0.55
      targetHeadTilt=Math.sin(time*7.5)*0.075
      targetBlushBoost=1
      targetTailWagAmp=0.45
      tailSpeed=7.5
      enjoySpawnAccum+=dt
      if(enjoySpawnAccum>=0.48){
        enjoySpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.38?'heart':'purr',
          x:x+(Math.random()-0.5)*50*s,
          y:y-(68+sitBlend*18)*u,
          vx:(Math.random()-0.5)*18,
          vy:-22-Math.random()*14,
          maxLife:1.15,
          size:9+Math.random()*3,
          rot:(Math.random()-0.5)*0.3,
          vrot:(Math.random()-0.5)*0.7,
        })
      }
      if(stateTimer>=stateDuration)enterState(resumeState,3.4)
    }else if(state==='chase'){
      if(!pointer.inside){
        cancelChase()
      }else{
        targetSit=0.5
        targetWalk=1
        targetRun=1
        targetEarFold=-0.22
        targetTailWagAmp=0.45
        tailSpeed=8.5
        const minY=Math.max(84,layout.topbarBottom+68)
        const maxY=Math.max(minY,layout.footerTop-18)
        const tx=clamp(pointer.x,58,Math.max(58,layout.width-58))
        const ty=clamp(pointer.y+18*s,minY,maxY)
        const dx=tx-x
        const dy=ty-y
        const dist=Math.hypot(dx,dy)
        const catchDist=Math.hypot(pointer.x-x,pointer.y-(y-32*u))
        if(catchDist<=40*s){
          chaseActive=false
          chaseCooldown=4.2
          nearCatTimer=0
          syncCursor()
          squashX=1.2
          squashY=0.82
          spawnPetBurst(x,y-46*s)
          enterState('caught',1.9)
        }else if(dist>2){
          if(Math.abs(dx)>6)facing=dx<0?-1:1
          const speed=175
          const stepDist=Math.min(dist,speed*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(112*s)
          pawPrintDist+=stepDist
          if(pawPrintDist>=28){
            pawPrintDist=0
            spawnParticle({
              kind:'paw',
              x,
              y:y+2,
              vx:0,
              vy:0,
              maxLife:1.0,
              size:3.5,
              rot:Math.atan2(dy,dx),
              vrot:0,
            })
          }
          if(Math.random()<dt*4.5){
            spawnParticle({
              kind:'sparkle',
              x:pointer.x+(Math.random()-0.5)*10,
              y:pointer.y+(Math.random()-0.5)*10,
              vx:(Math.random()-0.5)*14,
              vy:-10,
              maxLife:0.4,
              size:4.2,
              rot:Math.random()*Math.PI,
              vrot:1.5,
            })
          }
        }
      }
    }else if(state==='caught'){
      targetSit=0.85
      targetWalk=0
      targetBlushBoost=0.95
      targetTailWagAmp=0.42
      tailSpeed=6.2
      loveSpawnAccum+=dt
      if(loveSpawnAccum>=0.58){
        loveSpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.4?'heart':'sparkle',
          x:x+(Math.random()-0.5)*36,
          y:y-68*s,
          vx:(Math.random()-0.5)*16,
          vy:-24,
          maxLife:1.15,
          size:8.5,
          rot:(Math.random()-0.5)*0.3,
          vrot:0.6,
        })
      }
      if(stateTimer>=stateDuration){
        if(Math.hypot(home.x-x,home.y-y)>140)enterState('walk-home',0)
        else enterState('loaf-happy',3.6)
      }
    }else if(state==='bird-alert'){
      targetSit=0.3
      targetEarFold=-0.24
      facing=bird.x<x?-1:1
      targetHeadTilt=0.06
      targetTailWagAmp=0.38
      tailSpeed=7.5
      if(stateTimer>=stateDuration){
        if(bird.phase==='landed'||bird.phase==='falling')enterState('chase-bird',0)
        else enterState('loaf-happy',3.6)
      }
    }else if(state==='chase-bird'){
      if(bird.phase==='none'||bird.phase==='flee'){
        squashX=0.9
        squashY=1.18
        enterState('bird-miss',1.85)
      }else{
        targetSit=0.4
        targetWalk=1
        targetRun=1
        targetEarFold=-0.24
        targetTailWagAmp=0.45
        tailSpeed=8.5
        const dx=bird.x-x
        const dy=bird.groundY-y
        const dist=Math.hypot(dx,dy)
        if(dist<=96*s){
          startleBird()
          squashX=0.88
          squashY=1.2
          enterState('bird-miss',1.85)
        }else{
          if(Math.abs(dx)>6)facing=dx<0?-1:1
          const speed=192
          const stepDist=Math.min(dist,speed*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(112*s)
          pawPrintDist+=stepDist
          if(pawPrintDist>=28){
            pawPrintDist=0
            spawnParticle({
              kind:'paw',
              x,
              y:y+2,
              vx:0,
              vy:0,
              maxLife:1.0,
              size:3.5,
              rot:Math.atan2(dy,dx),
              vrot:0,
            })
          }
        }
      }
    }else if(state==='bird-miss'){
      targetSit=1
      targetWalk=0
      targetEarFold=-0.12
      targetHeadTilt=-0.18
      targetTailWagAmp=0.22
      if(stateTimer>=stateDuration){
        if(Math.hypot(home.x-x,home.y-y)>120)enterState('walk-home',0)
        else enterState('sit-calm',3.4)
      }
    }else if(state==='alert'){
      targetSit=1
      targetEarFold=-0.28
      facing=bowl&&bowl.x<x?-1:1
      targetTailWagAmp=0.35
      tailSpeed=6.0
      if(stateTimer>=stateDuration){
        if(bowl)enterState('walk-to-bowl',0)
        else enterState('loaf-happy',3.6)
      }
    }else if(state==='walk-to-bowl'){
      if(!bowl){
        enterState('walk-home',0)
      }else{
        targetSit=0.55
        targetWalk=1
        targetRun=0
        targetTailWagAmp=0.38
        tailSpeed=6.5
        const dx=feed.x-x
        const dy=feed.y-y
        const dist=Math.hypot(dx,dy)
        if(dist>4){
          facing=dx<0?-1:1
          const speed=106
          const stepDist=Math.min(dist,speed*dt)
          x+=(dx/dist)*stepDist
          y+=(dy/dist)*stepDist
          pawCycles+=stepDist/(64*s)
          pawPrintDist+=stepDist
          if(pawPrintDist>=26){
            pawPrintDist=0
            spawnParticle({
              kind:'paw',
              x,
              y:y+2,
              vx:0,
              vy:0,
              maxLife:1.1,
              size:3.5,
              rot:Math.atan2(dy,dx),
              vrot:0,
            })
          }
        }else{
          x=feed.x
          y=feed.y
          facing=-1
          catOnForeground=false
          squashX=1.08
          squashY=0.92
          enterState('eating',0)
        }
      }
    }else if(state==='eating'){
      if(!bowl){
        enterState('walk-home',0)
      }else{
        facing=-1
        targetSit=0.38
        targetWalk=0
        eatPhase+=dt*7.2
        const dip=(Math.sin(eatPhase)+1)*0.5
        targetHeadDrop=0.65+dip*0.32
        targetHeadTilt=-0.08*dip
        targetMouthOpen=Math.max(0,Math.sin(eatPhase*1.6))*0.7
        targetBlushBoost=0.85
        targetTailWagAmp=0.42
        tailSpeed=6.8
        foodLevel=Math.max(0,foodLevel-dt*0.185)

        eatSpawnAccum+=dt
        if(eatSpawnAccum>=0.26){
          eatSpawnAccum=0
          if(Math.random()>0.45){
            spawnParticle({
              kind:'crumb',
              x:bowl.x+(Math.random()-0.5)*16,
              y:bowl.y-14,
              vx:(Math.random()-0.5)*36,
              vy:-32-Math.random()*20,
              maxLife:0.55,
              size:2.4,
              rot:0,
              vrot:0,
            })
          }else{
            spawnParticle({
              kind:'heart',
              x:x-14*s,
              y:y-48*s,
              vx:(Math.random()-0.5)*12,
              vy:-22,
              maxLife:1.1,
              size:8,
              rot:-0.15,
              vrot:0.4,
            })
          }
        }
        if(foodLevel<=0&&pourTimer<=0){
          squashX=1.08
          squashY=0.93
          enterState('satisfied',1.95)
        }
      }
    }else if(state==='satisfied'){
      facing=-1
      targetSit=0.82
      targetBlushBoost=0.9
      targetTailWagAmp=0.35
      tailSpeed=5.0
      loveSpawnAccum+=dt
      if(loveSpawnAccum>=0.6){
        loveSpawnAccum=0
        spawnParticle({
          kind:'heart',
          x:x+(Math.random()-0.5)*28,
          y:y-66*s,
          vx:(Math.random()-0.5)*14,
          vy:-24,
          maxLife:1.25,
          size:9,
          rot:(Math.random()-0.5)*0.3,
          vrot:0.4,
        })
      }
      if(stateTimer>=stateDuration)enterState('walk-home',0)
    }else if(state==='walk-home'){
      targetSit=0.55
      targetWalk=1
      targetRun=0
      targetTailWagAmp=0.3
      tailSpeed=5.5
      const dx=home.x-x
      const dy=home.y-y
      const dist=Math.hypot(dx,dy)
      if(dist>4){
        facing=dx<0?-1:1
        const speed=104
        const stepDist=Math.min(dist,speed*dt)
        x+=(dx/dist)*stepDist
        y+=(dy/dist)*stepDist
        pawCycles+=stepDist/(64*s)
        pawPrintDist+=stepDist
        if(pawPrintDist>=28){
          pawPrintDist=0
          spawnParticle({
            kind:'paw',
            x,
            y:y+2,
            vx:0,
            vy:0,
            maxLife:1.1,
            size:3.5,
            rot:Math.atan2(dy,dx),
            vrot:0,
          })
        }
      }else{
        x=home.x
        y=home.y
        facing=-1
        squashX=1.1
        squashY=0.9
        if(Math.random()<0.55)enterState('knead',3.2)
        else enterState('loaf-happy',3.8)
      }
    }

    // Smooth continuous rig damping
    sitBlend=damp(sitBlend,targetSit,6.2,dt)
    walkBlend=damp(walkBlend,targetWalk,9.5,dt)
    runBlend=damp(runBlend,targetRun,10.5,dt)
    stretchBlend=damp(stretchBlend,targetStretch,7.5,dt)
    scratchBlend=damp(scratchBlend,targetScratch,9.5,dt)
    groomBlend=damp(groomBlend,targetGroom,8.5,dt)
    bellyBlend=damp(bellyBlend,targetBelly,7.5,dt)
    kneadBlend=damp(kneadBlend,targetKnead,8.5,dt)
    startleFluff=damp(startleFluff,targetStartle,9.0,dt)
    airplaneEars=damp(airplaneEars,targetAirplane,9.5,dt)
    jumpOffsetY=damp(jumpOffsetY,targetJumpY,14.0,dt)
    hopDepthScale=damp(hopDepthScale,targetDepthScale,12.0,dt)
    swatExtend=damp(swatExtend,targetSwat,14.0,dt)
    const targetBubble=state==='sleeping'&&deepSleep?(5.8+Math.sin(time*1.45)*3.4):0
    sleepBubbleRadius=damp(sleepBubbleRadius,targetBubble,5.0,dt)
    headDrop=damp(headDrop,targetHeadDrop,7.5,dt)
    headTilt=damp(headTilt,targetHeadTilt,8.5,dt)
    rubOffsetX=damp(rubOffsetX,targetRubX,10.0,dt)
    rubOffsetY=damp(rubOffsetY,targetRubY,10.0,dt)
    earFold=damp(earFold,targetEarFold+airplaneEars*0.35,8.5,dt)
    mouthOpen=damp(mouthOpen,targetMouthOpen,16.0,dt)
    blushBoost=damp(blushBoost,targetBlushBoost,5.5,dt)
    facingScale=damp(facingScale,-facing,11.0,dt)
    squashX=damp(squashX,1,10.0,dt)
    squashY=damp(squashY,1,10.0,dt)
    tailWagAmp=damp(tailWagAmp,targetTailWagAmp*(isNight()?0.84:1),5.0,dt)
    tailWagPhase+=dt*tailSpeed*(isNight()?0.82:1)

    if(walkBlend<0.1&&state!=='eating'){
      const sleepingBreath=state==='sleeping'||state==='entry-ripple'
      const breathSpeed=sleepingBreath?1.35:2.1
      const breathAmp=sleepingBreath?0.022:0.014
      const breath=Math.sin(time*breathSpeed)*breathAmp
      squashX+=breath*0.14
      squashY-=breath*0.14
    }

    for(let i=particles.length-1;i>=0;i--){
      const p=particles[i]
      p.life+=dt
      if(p.kind==='crumb')p.vy+=240*dt
      if(p.kind==='feather')p.x+=Math.sin(time*6+i)*18*dt
      p.x+=p.vx*dt
      p.y+=p.vy*dt
      p.rot+=p.vrot*dt
      if(p.life>=p.maxLife)particles.splice(i,1)
    }

    drawFrame()
  }

  const renderStatic=()=>{
    if(destroyed)return
    if(steal.active)releaseStolenControl(true)
    dragActive=false
    dragSwingAngle=0
    dropPlayTimer=0
    pendingReturnHome=false
    if(chaseActive){
      chaseActive=false
      syncCursor()
    }
    clearTransientProps()
    catOnForeground=false
    occludedTimer=0
    uncoveredTimer=0
    foregroundTimer=0
    hopDepthScale=1
    if(fgCtx){
      fgCtx.setTransform(dpr,0,0,dpr,0,0)
      fgCtx.clearRect(0,0,layout.width,layout.height)
      fgDirty=false
    }
    deepSleep=false
    sleepBubbleRadius=0
    holdPetActive=false
    if(!initializedPos){
      const home=homePoint()
      x=home.x
      y=home.y
      initializedPos=true
    }
    sitBlend=0
    walkBlend=0
    runBlend=0
    stretchBlend=0
    scratchBlend=0
    groomBlend=0
    bellyBlend=0
    kneadBlend=0
    startleFluff=0
    airplaneEars=0
    jumpOffsetY=0
    swatExtend=0
    headDrop=0
    headTilt=0
    rubOffsetX=0
    rubOffsetY=0
    earFold=0
    mouthOpen=0
    blushBoost=0
    facing=-1
    facingScale=1
    squashX=1
    squashY=1
    drawFrame()
  }

  const destroy=()=>{
    destroyed=true
    if(steal.active)releaseStolenControl(true)
    dragActive=false
    chaseActive=false
    holdPetActive=false
    clearTransientProps()
    particles.length=0
    kibbles.length=0
  }

  return{
    setTone,
    resize,
    setHover,
    setPointer,
    cancelChase,
    hitTest,
    petCat,
    startHoldPet,
    endHoldPet,
    startDragCat,
    moveDragCat,
    endDragCat,
    isDraggingCat,
    interactProp,
    notifyActivity,
    canStartSteal,
    isStealingActive,
    startStealControl,
    releaseStolenControl,
    triggerPour,
    renderStatic,
    step,
    destroy,
  }
}

export function createSiameseRevealRenderer(
  canvas:HTMLCanvasElement,
  initialTone:ThemeTone,
  onDone:()=>void,
):SiameseRevealRenderer{
  const context=canvas.getContext('2d')
  if(!context)throw new Error('2D Canvas 不可用')
  const ctx=context

  let tone:ThemeTone=initialTone
  let palette:SiameseCanvasPalette=siamesePalettes[tone]
  let layout:SiameseLayout={width:960,height:720,sidebar:null,topbarBottom:54,footerTop:692}
  let dpr=1
  let elapsed=0
  let finished=false
  let destroyed=false
  const duration=0.56

  const applySize=()=>{
    dpr=Math.min(window.devicePixelRatio||1,2)
    const cw=Math.max(1,Math.round(layout.width*dpr))
    const ch=Math.max(1,Math.round(layout.height*dpr))
    if(canvas.width!==cw||canvas.height!==ch){
      canvas.width=cw
      canvas.height=ch
    }
  }

  const draw=()=>{
    if(destroyed)return
    const w=layout.width
    const h=layout.height
    const home=computeSiameseHome(layout)
    const u=0.78*computeSiameseScale(layout)
    const cx=home.x
    const cy=home.y-26*u
    const maxR=Math.hypot(Math.max(cx,w-cx),Math.max(cy,h-cy))+72
    const p=clamp(elapsed/duration,0,1)
    const ease=1-Math.pow(1-p,2.15)
    // Start clearing right around the sleeping cat so the cat stays 100% crisp across the handoff
    const clearRadius=lerp(90*u,maxR,ease)
    const feather=Math.max(36,clearRadius*0.16)

    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,w,h)

    // Paper veil fading out smoothly from center outward via destination-out ripple
    ctx.save()
    ctx.globalAlpha=clamp(1-Math.pow(p,3.2),0,1)
    fillSiamesePaper(ctx,w,h,palette)
    ctx.globalCompositeOperation='destination-out'
    const innerR=Math.max(0,clearRadius-feather)
    const mask=ctx.createRadialGradient(cx,cy,innerR,cx,cy,clearRadius+feather*0.45)
    mask.addColorStop(0,'rgba(0,0,0,1)')
    mask.addColorStop(0.72,'rgba(0,0,0,0.88)')
    mask.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=mask
    ctx.fillRect(0,0,w,h)
    ctx.restore()

    // Dispersing concentric water-ripple rings trailing along the reveal crest
    const ringAlpha=clamp((1-p)*0.82,0,0.82)
    if(ringAlpha>0.01){
      const waveAmp=3.2*(1-p*0.7)
      ctx.save()
      traceWaterRipplePath(ctx,cx,cy,clearRadius,waveAmp,elapsed*6.2+0.8)
      ctx.strokeStyle=palette.rippleGlow
      ctx.lineWidth=8*(1-p*0.45)
      ctx.globalAlpha=ringAlpha*0.42
      ctx.stroke()

      ctx.strokeStyle=palette.rippleRing
      ctx.lineWidth=2.3*(1-p*0.35)
      ctx.globalAlpha=ringAlpha*0.82
      ctx.stroke()

      if(clearRadius>60){
        traceWaterRipplePath(ctx,cx,cy,clearRadius*0.86,waveAmp*0.65,elapsed*5.2+2.1)
        ctx.strokeStyle=palette.rippleInner
        ctx.lineWidth=1.5
        ctx.globalAlpha=ringAlpha*0.52
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  const setTone=(nextTone:ThemeTone)=>{
    tone=nextTone
    palette=siamesePalettes[tone]
  }

  const resize=(nextLayout:SiameseLayout)=>{
    layout=nextLayout
    applySize()
    draw()
  }

  const step=(dt:number)=>{
    if(destroyed||finished)return
    elapsed+=dt
    draw()
    if(elapsed>=duration){
      finished=true
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.clearRect(0,0,layout.width,layout.height)
      onDone()
    }
  }

  const destroy=()=>{
    destroyed=true
    finished=true
  }

  return{setTone,resize,step,destroy}
}

/**
 * 暹罗猫 & 焦糖橘白小团子双猫 2D Canvas 场景引擎。
 * - 采用 CatAgent 对象化实例管理多猫状态、步态、独立前景层、拖拽与护食升级；
 * - 统一调度双猫专属互动（先后入场、贴贴睡、互相理毛、追逐打闹、传毛线球、共享猫粮/光斑、拎起围观、纸箱围观）与交互互斥仲裁。
 */
import type {ThemeTone} from '../types'
import {getCatCoatPalette,siamesePalettes,type CatBreed,type SiameseCanvasPalette,type SiameseSeason} from './palette'
import {
  ALL_ACCESSORY_IDS,
  createEmptyOutfit,
  drawCatAgent,
  equipCatAccessory,
  getAccessorySlot,
  type CatAccessoryId,
  type CatEyeMode,
  type CatOutfit,
  type CatPetArea,
} from './decoration-atlas'
import {
  drawBoxBack,
  drawBoxFront,
  drawBoxPaw,
  drawButterflyProp,
  drawCarrierBack,
  drawCarrierFront,
  drawCatSeasonalMicroProp,
  drawControlItem,
  drawDaySkyBackdrop,
  drawFishProp,
  drawLaserProp,
  drawLeafProp,
  drawNightSkyBackdrop,
  drawSeasonalAccumulation,
  drawSunbeamProp,
  drawSummonBell,
  drawYarnAimArrow,
  drawYarnProp,
  getBoxRim,
  getWandFeatherOffset,
  type BoxEntity,
  type ButterflyEntity,
  type FishEntity,
  type LaserEntity,
  type LeafEntity,
  type PerchedItemKind,
  type SeasonalFaller,
  type SnowLedgeState,
  type SunbeamEntity,
  type YarnAimPreview,
  type YarnEntity,
} from './decorations'

export interface SiameseSidebarRect{
  left:number
  top:number
  width:number
  height:number
  navBottom:number
  seasonPickerBottom?:number
}

export interface SiameseRect{
  id?:number
  x:number
  y:number
  width:number
  height:number
}

export interface SiameseItemAnchor{
  id?:number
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
  itemAnchors?:SiameseItemAnchor[]
  ledges?:SiameseRect[]
}

export type SiameseHitTarget='cat'|'bowl'|'carrier'|'bell'|'item'|'yarn'|'box'|'fish'|'butterfly'|'leaf'|'sunbeam'|null
export type SiameseCursorMode='default'|'pointer'|'mouse-toy'|'grab'|'grabbing'

export interface SiameseWornAccessory{
  catId:CatId
  kind:CatAccessoryId
}

export interface SiamesePetTarget{
  catId:CatId
  area:CatPetArea|'body'
}

export interface SiameseRestSpot{
  x:number
  y:number
}

export interface SiameseCarryUpdate{
  phase:'carrying'|'stashed'|'returning'|'cleared'
  dx:number
  dy:number
  rot:number
}

export interface SiameseRendererOptions{
  startSleeping?:boolean
  initialSeason?:SiameseSeason
  companionEnabled?:boolean
  initialOutfits?:Partial<Record<0|1,CatOutfit>>
  onOutfitsChange?:(outfits:Record<0|1,CatOutfit>)=>void
  initialRestSpots?:Partial<Record<CatId,SiameseRestSpot>>
  onRestSpotsChange?:(spots:Partial<Record<CatId,SiameseRestSpot>>)=>void
  entrancePrelude?:{
    onCovered:()=>void
  }
  foregroundCanvas?:HTMLCanvasElement|null
}

export interface SiameseRenderer{
  setTone:(tone:ThemeTone)=>void
  setSeason:(season:SiameseSeason)=>void
  resize:(layout:SiameseLayout)=>void
  syncScrollLayout:(layout:SiameseLayout)=>void
  setHover:(target:SiameseHitTarget)=>void
  setPointer:(x:number,y:number,inside:boolean,overUi:boolean)=>void
  cancelChase:()=>void
  hitTest:(x:number,y:number)=>SiameseHitTarget
  hitTestItem:(x:number,y:number)=>boolean
  hitTestWornAccessory:(x:number,y:number,overUi:boolean)=>SiameseWornAccessory|null
  pressCat:(x:number,y:number)=>SiamesePetTarget|null
  releasePressCat:()=>void
  petCat:(x:number,y:number,target?:SiamesePetTarget)=>void
  startHoldPet:(x:number,y:number,target?:SiamesePetTarget)=>void
  endHoldPet:()=>void
  startDragCat:(x:number,y:number,target?:SiamesePetTarget)=>boolean
  moveDragCat:(x:number,y:number)=>void
  endDragCat:(commit?:boolean)=>void
  isDraggingCat:()=>boolean
  startDragItem:(x:number,y:number)=>boolean
  startDragWornAccessory:(accessory:SiameseWornAccessory,x:number,y:number)=>boolean
  moveDragItem:(x:number,y:number)=>void
  endDragItem:(commit?:boolean)=>void
  isDraggingItem:()=>boolean
  startAimYarn:(x:number,y:number)=>boolean
  moveAimYarn:(x:number,y:number)=>void
  endAimYarn:(commit?:boolean)=>void
  isAimingYarn:()=>boolean
  interactProp:(target:Exclude<SiameseHitTarget,'cat'|'bowl'|'carrier'|'bell'|'item'|null>,x:number,y:number)=>void
  clickCarrier:()=>void
  toggleCompanion:()=>boolean
  isCompanionEnabled:()=>boolean
  onPageSwitch:()=>void
  setUserBusy:(busy:boolean)=>void
  notifyActivity:()=>void
  greetOnFocus:()=>void
  canStartSteal:()=>boolean
  isStealingActive:()=>boolean
  isThiefCatAt:(x:number,y:number)=>boolean
  startStealControl:(rect:SiameseRect,onUpdate:(update:SiameseCarryUpdate)=>void)=>boolean
  releaseStolenControl:(instant?:boolean)=>void
  triggerPour:()=>void
  renderStatic:()=>void
  stepBreathOnly:(dt:number)=>void
  step:(dt:number,draw?:boolean,windowFocused?:boolean)=>void
  destroy:()=>void
}

export interface SiameseRevealRenderer{
  setTone:(tone:ThemeTone)=>void
  resize:(layout:SiameseLayout)=>void
  step:(dt:number)=>void
  destroy:()=>void
}

type CatId=0|1
type CatReactionKind=CatAccessoryId|'forehead'|'cheek'|'tail-tap'|'belly-tickle'|'greeting'|'sleepy-greeting'|'watch-outfit'

interface CatReaction{
  kind:CatReactionKind
  startedAt:number
  duration:number
  lookAtCat?:CatId
}

type CatState=
  |'entry-wait'
  |'entry-peek'
  |'entry-run'
  |'entry-settle'
  |'entry-ripple'
  |'sit-calm'
  |'sit-meow'
  |'yawn'
  |'groom'
  |'head-tilt'
  |'chase-tail'
  |'startle'
  |'knead'
  |'belly-roll'
  |'loaf-happy'
  |'sleeping'
  |'stretch'
  |'scratch'
  |'loaf-love'
  |'stroll'
  |'rubbing'
  |'enjoy'
  |'hold-pet'
  |'tsundere-swat'
  |'butterfly-play'
  |'yarn-chase'
  |'leaf-catch'
  |'laser-stalk'
  |'laser-pounce'
  |'laser-confused'
  |'box-approach'
  |'box-inside'
  |'box-watch'
  |'sunbeam-approach'
  |'fish-approach'
  |'fish-eat'
  |'chase'
  |'caught'
  |'bird-alert'
  |'chase-bird'
  |'bird-miss'
  |'alert'
  |'walk-to-bowl'
  |'eating'
  |'wash-face'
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
  |'sibling-watch'
  |'pair-cuddle-approach'
  |'pair-groom-approach'
  |'pair-groomer'
  |'pair-groomee'
  |'pair-tag-runner'
  |'pair-tag-chaser'
  |'caged'
  |'caged-escape'
  |'carrier-guard'
  |'treat-follow'
  |'wand-play'
  |'catnip-bliss'
  |'companion-off'
  |'exit-run'
  |'return-rub'
  |'page-relocate'
  |'tired-walk'
  |'spring-sneeze'
  |'summer-cool'
  |'autumn-leaf-hop'
  |'winter-snow-shake'

interface Particle{
  kind:'heart'|'sparkle'|'purr'|'crumb'|'paw'|'alert'|'zzz'|'scratch'|'feather'|'question'|'pop'|'moon'|'petal'|'maple'|'snow'|'mist'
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
  size:number
  rot:number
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

interface CatAgent{
  id:CatId
  breed:CatBreed
  scaleMul:number
  state:CatState
  stateTimer:number
  stateDuration:number
  resumeState:CatState
  x:number
  y:number
  facing:number
  facingScale:number
  // Continuous rig parameters
  sitBlend:number
  walkBlend:number
  runBlend:number
  stretchBlend:number
  scratchBlend:number
  scratchPhase:number
  scratchStrokeMark:number
  groomBlend:number
  groomPhase:number
  bellyBlend:number
  bellyPhase:number
  kneadBlend:number
  kneadPhase:number
  kneadPurrAccum:number
  startleFluff:number
  airplaneEars:number
  jumpOffsetY:number
  swatExtend:number
  tailChaseSpin:number
  headDrop:number
  headTilt:number
  rubOffsetX:number
  rubOffsetY:number
  earFold:number
  mouthOpen:number
  blushBoost:number
  squashX:number
  squashY:number
  pawCycles:number
  tailWagPhase:number
  tailWagAmp:number
  eatPhase:number
  pawPrintDist:number
  // Entrance helpers
  entryRunStartDist:number
  entryPeekSparkled:boolean
  entryPeekSpotted:boolean
  peekLookX:number
  peekLookY:number
  // Day/night & idle helpers
  pendingNightSleep:boolean
  pendingMorningGreet:boolean
  boxNightSleepAccum:number
  strollTargetX:number
  strollTargetY:number
  deepSleep:boolean
  sleepBubbleRadius:number
  rapidClickCount:number
  lastClickAt:number
  holdPetActive:boolean
  holdPetAccum:number
  holdPetArea:SiamesePetTarget['area']
  reaction:CatReaction|null
  tsundereTargetX:number
  laserConfusedSpawned:boolean
  laserWigglePhase:number
  butterflySwatMark:number
  blinkCooldown:number
  blinkProgress:number
  loveSpawnAccum:number
  sleepSpawnAccum:number
  enjoySpawnAccum:number
  rubSpawnAccum:number
  eatSpawnAccum:number
  afterWashing:'walk-home'|'knead'
  yawnPuffSpawned:boolean
  stretchSparkleAccum:number
  // Pointer chase
  nearCatTimer:number
  chaseActive:boolean
  chaseCooldown:number
  // Independent foreground hop
  catOnForeground:boolean
  occludedTimer:number
  uncoveredTimer:number
  foregroundTimer:number
  hopCooldown:number
  hopDepthScale:number
  hopApexSwitched:boolean
  hopLanded:boolean
  hopAnticipationSparkled:boolean
  hopResumeState:CatState
  // Drag & feeding tease escalation
  dragActive:boolean
  dragTargetX:number
  dragTargetY:number
  dragPrevX:number
  dragSwingAngle:number
  dragSwingVel:number
  dragKickPhase:number
  fallVy:number
  fallTargetX:number
  fallTargetY:number
  rememberLanding:boolean
  dropPlayTimer:number
  pendingReturnHome:boolean
  feedDragAwayCount:number
  dodgeHopCooldown:number
  dodgeFaceCooldown:number
  dodgeSide:number
  dodgeMoveX:number
  dodgeMoveY:number
  eatGuardAlertCooldown:number
  // Pair interaction & hysteresis flags
  pairTargetX:number
  pairTargetY:number
  pairSpawnAccum:number
  pairWaypointTimer:number
  leafWalking:boolean
  butterflyWalking:boolean
  seasonalTriggerDone:boolean
  winterBreathCooldown:number
  // 3-layer lifelike model: Attention (80-120ms), Body (200-400ms), Mood/Schedule (s-min)
  earFocusX:number
  eyeGazeX:number
  eyeGazeY:number
  pupilScale:number
  gazeDwellTimer:number
  gazeAwayTimer:number
  gazeStage:0|1|2
  sighTimer:number
  chestSighDrop:number
  breathPeriod:number
  breathPhase:number
  sleepRollTimer:number
  sleepRollDuration:number
  pressOffsetY:number
  pressActive:boolean
  purrRipplePhase:number
  returnRubPending:boolean
  returnRubDelay:number
  returnRubX:number
  returnRubY:number
  landBounceTimer:number
  edgeClingTimer:number
  pageTargetX:number
  pageTargetY:number
  pageIsHop:boolean
  actionGapTimer:number
  interactStreak:number
  interactLimit:number
  interactDecayTimer:number
  exhaustedSleeping:boolean
  selfPlayIdleTimer:number
  tailLagAmp:number
  outfit:CatOutfit
}

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const BOX_PEEK_DURATION=1.42
const BOX_PAW_DURATION=0.56
const YAWN_PEAK_PROGRESS=0.42
const SHARED_YAWN_COOLDOWN=18
const damp=(cur:number,target:number,rate:number,dt:number)=>lerp(cur,target,1-Math.exp(-rate*dt))
const jitter=(base:number,pct=0.15)=>base*(1+(Math.random()*2-1)*pct)

const computeSiameseScale=(layout:SiameseLayout)=>clamp(Math.min(layout.width/1080,layout.height/760),0.72,1.12)

const computeSiameseHome=(layout:SiameseLayout)=>{
  const w=Math.max(320,layout.width)
  const h=Math.max(220,layout.height)
  const fTop=layout.footerTop>0?layout.footerTop:h-28
  const s=computeSiameseScale(layout)
  return{
    x:clamp(w-Math.round(148*s),200,w-88),
    y:clamp(fTop-Math.round(32*s),180,Math.max(180,h-22)),
  }
}

const computeCompanionHome=(layout:SiameseLayout)=>{
  const h0=computeSiameseHome(layout)
  const s=computeSiameseScale(layout)
  const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+64*s:64*s
  const minX=Math.min(sbRight,h0.x-62*s)
  const tx=clamp(h0.x-Math.round(112*s),minX,Math.max(minX,h0.x-62*s))
  const minY=Math.max(layout.topbarBottom+96*s,140)
  const ty=clamp(h0.y-Math.round(12*s),minY,Math.max(minY,h0.y))
  return{x:tx,y:ty}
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
  let fgDirty=false

  let tone:ThemeTone=initialTone
  let season=options?.initialSeason??'spring'
  let seasonTransition:{from:SiameseSeason;to:SiameseSeason;progress:number}|null=null
  let palette:SiameseCanvasPalette=siamesePalettes[tone]
  let layout:SiameseLayout={width:960,height:720,sidebar:null,topbarBottom:54,footerTop:692}
  let hover:SiameseHitTarget=null
  let hoveredCatId:CatId|null=null
  let draggedCatId:CatId|null=null
  let holdPetCatId:CatId|null=null
  let cursorMode:SiameseCursorMode='default'
  let dpr=1
  let destroyed=false
  let time=0
  let initializedPos=false

  const pointer={x:0,y:0,inside:false,overUi:false}
  let inactivityTimer=0
  let lastRandomEvent=''
  let randomEventCooldown=15.5
  let pairCooldown=9.5
  let sharedYawn:{source:CatId;listener:CatId;respondAt:number}|null=null
  let nextSharedYawnAt=0
  let yarnLastBatter:CatId|null=null
  let nextYarnOfferAt=14
  let yarnOffer:{catId:CatId;fromX:number;toX:number}|null=null
  let yarnResumeDelay=0
  const restSpots={...options?.initialRestSpots}
  const lastRestDrops:Partial<Record<CatId,SiameseRestSpot>>={}
  let boxOwnerId:CatId|null=null
  let boxPeek:{startedAt:number;side:-1|1}|null=null
  let boxPaw:{startedAt:number;side:-1|1}|null=null
  let boxRimDwell=0

  // Control-heist shared lock (only one cat can carry a control at a time)
  let stealCooldown=0
  const steal={
    active:false,
    catId:0 as CatId,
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

  // Shared bowl & particles
  let foodLevel=0
  let pourTimer=0
  let pourAccum=0
  let pourTriggeredWalk=false
  const kibbles:FallingKibble[]=[]
  const particles:Particle[]=[]

  // Shared random event props
  let birdCatNoticed=false
  const bird:BirdEntity={
    phase:'none',x:0,y:0,vx:0,vy:0,groundY:0,facing:-1,wingPhase:0,hopPhase:0,timer:0,squash:1,alertPopped:false,
  }
  const butterfly:ButterflyEntity={
    phase:'none',kind:'butterfly',x:0,y:0,baseY:0,vx:0,vy:0,wingPhase:0,timer:0,swats:0,facing:-1,
  }
  const sunbeam:SunbeamEntity={
    phase:'none',x:0,y:0,rx:68,ry:18,alpha:0,timer:0,motePhase:0,
  }
  const yarn:YarnEntity={
    phase:'none',x:0,y:0,vx:0,vy:0,rot:0,radius:14,timer:0,bats:0,trailX:[],trailY:[],
  }
  const yarnAim={
    active:false,
    holdTime:0,
    pointerX:0,
    pointerY:0,
    maxPull:0,
    dirX:1,
    dirY:0,
    power:0,
    length:0,
    offerHostId:null as CatId|null,
  }
  const leaf:LeafEntity={
    phase:'none',variant:'ginkgo',x:0,y:0,vx:0,vy:0,groundY:0,rot:0,swayPhase:0,timer:0,
  }
  const laser:LaserEntity={
    phase:'none',x:0,y:0,timer:0,jumpsLeft:0,pounceCount:0,jitterPhase:0,
  }
  const box:BoxEntity={
    phase:'none',x:0,y:0,alpha:0,scale:0.7,shake:0,timer:0,
  }
  const fish:FishEntity={
    phase:'none',x:0,y:0,vy:0,groundY:0,rot:0,squash:1,timer:0,bites:0,
  }

  // Space-capsule cat carrier (holds at most 1 cat; click to release; auto-jailbreak on 2nd–4th attempt!)
  const carrier={
    occupantId:null as CatId|null,
    shake:0,
    doorOpen:0,
    doorHoldTimer:0,
    trappedTime:0,
    attempts:0,
    nextAttemptAt:15,
    targetBreakoutAttempt:3,
    tearAccum:0,
    guardHeartAccum:0,
    comfortTimer:0,
  }

  // Randomly perched interactive cat items on UI controls (小鱼干/猫条/逗猫棒/猫薄荷叶/铃铛毛球)
  interface PerchedItem{
    id:number
    anchorId:number
    kind:PerchedItemKind
    x:number
    y:number
    alpha:number
    phase:number
  }
  interface HeldItem{
    kind:PerchedItemKind
    accessorySource?:CatId
    x:number
    y:number
    prevX:number
    prevY:number
    vx:number
    vy:number
    swingAngle:number
    swingVel:number
    progress:number
    lickAccum:number
    swatCooldown:number
    treatLickers?:Set<CatId>
  }
  interface GroundItem{
    kind:'treat'|'catnip'
    x:number
    y:number
    progress:number
    timer:number
  }
  let nextItemId=1
  const perchedItems:PerchedItem[]=[]
  // Remembers which item kind is bound to each DOM control anchorId on the current page so scrolling never re-rolls or flashes items!
  const rememberedAnchorKinds=new Map<number,PerchedItemKind>()
  // Caches scrolled-off UI ledges by anchorId on the current page so snowdrifts & settled petals/leaves survive scrolling!
  const offscreenLedges=new Map<number,SnowLedgeState>()
  let hoveredItemId:number|null=null
  let heldItem:HeldItem|null=null
  const wornAccessoryHits:(SiameseWornAccessory&{
    foreground:boolean
    contains:(x:number,y:number)=>boolean
  })[]=[]
  const petAreaHits:(SiamesePetTarget&{contains:(x:number,y:number)=>boolean})[]=[]
  let groundItem:GroundItem|null=null
  let itemRespawnTimer=2.2
  const seasonalFallers:SeasonalFaller[]=[]
  const snowLedges:SnowLedgeState[]=[]
  let nextSnowLedgeId=1
  let seasonalSpawnAccum=0

  // Dynamic single/dual cat toggle (default: 1 cat; click hand-drawn summon bell to call/dismiss 2nd cat)
  let companionEnabled=Boolean(options?.companionEnabled)
  const summonBell={angle:0,vel:0}

  // Pointer velocity & user-busy restraint state (typing / scrolling / text-selecting)
  let prevPointerX=0
  let prevPointerY=0
  let pointerSpeed=0
  let userBusyTimer=0
  let userBusyHeld=false
  let pressedCatId:CatId|null=null

  const isNight=()=>tone==='dark'
  const activeSeason=():SiameseSeason=>seasonTransition?seasonTransition.to:season
  const pickWeighted=<T,>(entries:[T,number][]):T=>{
    let total=0
    for(const [,w] of entries)if(w>0)total+=w
    if(total<=0)return entries[0][0]
    let r=Math.random()*total
    for(const [val,w] of entries){
      if(w<=0)continue
      r-=w
      if(r<=0)return val
    }
    return entries[entries.length-1][0]
  }
  const sleepDurationForTone=(cat:CatAgent)=>{
    const mul=cat.breed==='ginger'?0.86:1.0
    const cur=activeSeason()
    const seasonMul=cur==='winter'?1.30:cur==='summer'?(isNight()?0.82:1.15):cur==='autumn'?0.88:0.95
    return (isNight()?(40+Math.random()*20):(20+Math.random()*10))*mul*seasonMul
  }
  const nextEventInterval=()=>{
    const cur=activeSeason()
    const base=isNight()?(22+Math.random()*10):(13+Math.random()*7)
    const mul=cur==='winter'?1.14:cur==='summer'?(isNight()?0.84:1.15):cur==='autumn'?0.88:0.96
    return base*mul
  }
  const deepSleepThreshold=()=>isNight()?35:75
  const baseScale=()=>computeSiameseScale(layout)
  const catU=(cat:CatAgent)=>0.78*baseScale()*cat.scaleMul

  const homePoint=(id:CatId=0)=>id===0?computeSiameseHome(layout):computeCompanionHome(layout)

  // Space-capsule cat carrier sits on the left desk edge (sidebar bottom); food bowl shifts rightward beside it!
  const carrierPosition=()=>{
    if(layout.width<140||layout.height<140)return null
    const s=baseScale()
    const sb=layout.sidebar
    const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
    if(sb&&sb.width>=60&&sb.height>=120){
      const bottomLimit=Math.min(fTop,sb.top+sb.height)-18
      const minTop=sb.navBottom+74*s
      if(bottomLimit<minTop-14)return null
      return{x:Math.max(58*s,sb.left+sb.width*0.5),y:Math.max(minTop,bottomLimit)}
    }
    return{x:Math.max(66*s,70),y:Math.max(layout.topbarBottom+120,fTop-18)}
  }

  const bowlPosition=()=>{
    if(layout.width<180||layout.height<140)return null
    const s=baseScale()
    const sb=layout.sidebar
    const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
    if(sb&&sb.width>=60&&sb.height>=120){
      const bottomLimit=Math.min(fTop,sb.top+sb.height)-18
      const minTop=sb.navBottom+52
      if(bottomLimit<minTop-12)return null
      return{x:clamp(sb.left+sb.width+46*s,130,Math.max(130,layout.width-160)),y:Math.max(minTop,bottomLimit)}
    }
    return{x:clamp(168*s,140,Math.max(140,layout.width-160)),y:Math.max(layout.topbarBottom+120,fTop-18)}
  }

  // Hanging branch + summon bell anchored on the left edge of the sidebar between nav and carrier
  const bellPosition=()=>{
    if(layout.width<140||layout.height<160)return null
    const s=baseScale()
    const u=0.78*s
    const sb=layout.sidebar
    const cPos=carrierPosition()
    if(sb&&sb.width>=68&&sb.height>=160){
      const topLimit=Math.max(sb.navBottom,sb.seasonPickerBottom??0)+26*s
      const bottomLimit=cPos?(cPos.y-106*s):(Math.min(layout.footerTop,sb.top+sb.height)-96*s)
      if(bottomLimit<topLimit+18*s)return null
      const branchY=clamp(lerp(topLimit,bottomLimit,0.62),topLimit,bottomLimit)
      const branchStartX=sb.left
      const x=sb.left+clamp(sb.width*0.44,44*s,82*s)
      return{x,y:branchY+29*u,branchStartX,branchY}
    }
    const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
    const minBranchY=layout.topbarBottom+46*s
    const maxBranchY=Math.max(minBranchY,fTop-110*s)
    const branchY=clamp(fTop-195*s,minBranchY,maxBranchY)
    return{x:58*s,y:branchY+29*u,branchStartX:0,branchY}
  }

  const feedTarget=(id:CatId=0)=>{
    const bowl=bowlPosition()
    if(!bowl)return homePoint(id)
    const s=baseScale()
    if(id===0){
      return{x:clamp(bowl.x+58,64,Math.max(64,layout.width-80)),y:bowl.y+4}
    }
    return{
      x:clamp(bowl.x+68*s,68,Math.max(68,layout.width-80)),
      y:Math.max(layout.topbarBottom+104*s,bowl.y-36*s),
    }
  }

  const createCat=(id:CatId,breed:CatBreed):CatAgent=>{
    const scaleMul=breed==='ginger'?0.84:1.0
    let initState:CatState='loaf-happy'
    let initDuration=3.8
    if(isPrelude){
      initState='entry-peek'
      initDuration=1.24
    }else if(id===1&&!companionEnabled){
      initState='companion-off'
      initDuration=0
    }else if(options?.startSleeping){
      if(id===0){
        initState='sleeping'
        initDuration=initialTone==='dark'?(40+Math.random()*20):(6+Math.random()*4)
      }else{
        // Sequential entrance: wait for water ripple reveal to clear, then peek & bound in!
        initState='entry-wait'
        initDuration=0.62
      }
    }else{
      initState=id===0?'loaf-happy':(initialTone==='dark'?'loaf-happy':'sit-calm')
      initDuration=id===0?3.8:2.9
    }
    const sleepingInit=initState==='sleeping'
    return{
      id,
      breed,
      scaleMul,
      state:initState,
      stateTimer:0,
      stateDuration:initDuration,
      resumeState:id===0?'loaf-happy':'sit-calm',
      x:800-id*112,
      y:640-id*12,
      facing:-1,
      facingScale:1,
      sitBlend:initState==='sit-calm'?1:0,
      walkBlend:0,
      runBlend:0,
      stretchBlend:0,
      scratchBlend:0,
      scratchPhase:0,
      scratchStrokeMark:-1,
      groomBlend:0,
      groomPhase:0,
      bellyBlend:0,
      bellyPhase:0,
      kneadBlend:0,
      kneadPhase:0,
      kneadPurrAccum:0,
      startleFluff:0,
      airplaneEars:0,
      jumpOffsetY:0,
      swatExtend:0,
      tailChaseSpin:0,
      headDrop:sleepingInit?0.36:0,
      headTilt:0,
      rubOffsetX:0,
      rubOffsetY:0,
      earFold:sleepingInit?0.16:0,
      mouthOpen:0,
      blushBoost:0,
      squashX:1,
      squashY:1,
      pawCycles:0,
      tailWagPhase:id*1.7,
      tailWagAmp:sleepingInit?0.05:0.14,
      eatPhase:0,
      pawPrintDist:0,
      entryRunStartDist:260,
      entryPeekSparkled:false,
      entryPeekSpotted:false,
      peekLookX:0,
      peekLookY:0,
      pendingNightSleep:false,
      pendingMorningGreet:false,
      boxNightSleepAccum:0,
      strollTargetX:680,
      strollTargetY:640,
      deepSleep:false,
      sleepBubbleRadius:0,
      rapidClickCount:0,
      lastClickAt:-10,
      holdPetActive:false,
      holdPetArea:'body',
      reaction:null,
      holdPetAccum:0,
      tsundereTargetX:680,
      laserConfusedSpawned:false,
      laserWigglePhase:0,
      butterflySwatMark:0,
      blinkCooldown:2.4+id*1.4,
      blinkProgress:0,
      loveSpawnAccum:0,
      sleepSpawnAccum:0,
      enjoySpawnAccum:0,
      rubSpawnAccum:0,
      eatSpawnAccum:0,
      afterWashing:'walk-home',
      yawnPuffSpawned:false,
      stretchSparkleAccum:0,
      nearCatTimer:0,
      chaseActive:false,
      chaseCooldown:0,
      catOnForeground:false,
      occludedTimer:0,
      uncoveredTimer:0,
      foregroundTimer:0,
      hopCooldown:0,
      hopDepthScale:1,
      hopApexSwitched:false,
      hopLanded:false,
      hopAnticipationSparkled:false,
      hopResumeState:'sit-calm',
      dragActive:false,
      dragTargetX:0,
      dragTargetY:0,
      dragPrevX:0,
      dragSwingAngle:0,
      dragSwingVel:0,
      dragKickPhase:0,
      fallVy:0,
      fallTargetX:0,
      fallTargetY:0,
      rememberLanding:false,
      dropPlayTimer:0,
      pendingReturnHome:false,
      feedDragAwayCount:0,
      dodgeHopCooldown:0,
      dodgeFaceCooldown:0,
      dodgeSide:0,
      dodgeMoveX:0,
      dodgeMoveY:0,
      eatGuardAlertCooldown:0,
      pairTargetX:0,
      pairTargetY:0,
      pairSpawnAccum:0,
      pairWaypointTimer:0,
      leafWalking:false,
      butterflyWalking:false,
      seasonalTriggerDone:false,
      winterBreathCooldown:2.4+id*1.3,
      earFocusX:0,
      eyeGazeX:0,
      eyeGazeY:0,
      pupilScale:1,
      gazeDwellTimer:0,
      gazeAwayTimer:0,
      gazeStage:0,
      sighTimer:0,
      chestSighDrop:0,
      breathPeriod:3.2+(Math.random()*0.8-0.4),
      breathPhase:id*1.7,
      sleepRollTimer:18+Math.random()*14,
      sleepRollDuration:0,
      pressOffsetY:0,
      pressActive:false,
      purrRipplePhase:0,
      returnRubPending:false,
      returnRubDelay:0,
      returnRubX:0,
      returnRubY:0,
      landBounceTimer:-1,
      edgeClingTimer:0,
      pageTargetX:800-id*112,
      pageTargetY:640-id*12,
      pageIsHop:false,
      actionGapTimer:0,
      interactStreak:0,
      interactLimit:5+Math.floor(Math.random()*2),
      interactDecayTimer:0,
      exhaustedSleeping:false,
      selfPlayIdleTimer:0,
      tailLagAmp:sleepingInit?0.05:0.14,
      outfit:options?.initialOutfits?.[id]
        ?{
          head:options.initialOutfits[id]!.head,
          face:options.initialOutfits[id]!.face,
          neck:options.initialOutfits[id]!.neck,
          order:[...options.initialOutfits[id]!.order],
        }
        :createEmptyOutfit(),
    }
  }

  const cats:CatAgent[]=isPrelude
    ?[createCat(0,'siamese')]
    :[createCat(0,'siamese'),createCat(1,'ginger')]

  const isCatHidden=(cat:CatAgent)=>cat.state==='entry-wait'||cat.state==='companion-off'
  const isCatInEntry=(cat:CatAgent)=>
    cat.state==='entry-wait'||cat.state==='entry-peek'||cat.state==='entry-run'||
    cat.state==='entry-settle'||cat.state==='entry-ripple'||cat.state==='companion-off'||cat.state==='exit-run'
  const getSibling=(cat:CatAgent):CatAgent|null=>{
    if(cats.length<2)return null
    const sib=cats[cat.id===0?1:0]
    if(isCatHidden(sib)||sib.state==='exit-run')return null
    return sib
  }
  const activeCatCount=()=>cats.filter(c=>!isCatHidden(c)&&c.state!=='exit-run').length
  const isRestingState=(cat:CatAgent)=>cat.state==='sleeping'||cat.state==='loaf-love'
  const isBellyRoll=(state:CatState)=>state==='belly-roll'||state==='catnip-bliss'
  const stepBellyRoll=(cat:CatAgent,dt:number)=>{
    // Resume from the visible angle if a belly press extends the roll during its return.
    const angle=Math.acos(clamp(1-2*cat.bellyBlend,-1,1))/Math.PI
    const progress=clamp(Math.min(angle+dt/0.83,(cat.stateDuration-cat.stateTimer)/0.86),0,1)
    return (1-Math.cos(Math.PI*progress))*0.5
  }
  const isCatAwakeIdle=(cat:CatAgent)=>!isPrelude&&!isCatInEntry(cat)&&(
    cat.state==='sit-calm'||cat.state==='sit-meow'||cat.state==='yawn'||cat.state==='groom'||
    cat.state==='head-tilt'||cat.state==='chase-tail'||cat.state==='loaf-happy'||cat.state==='knead'||
    cat.state==='belly-roll'||cat.state==='stretch'||cat.state==='scratch'||cat.state==='stroll'||
    cat.state==='spring-sneeze'||cat.state==='summer-cool'||cat.state==='autumn-leaf-hop'||cat.state==='winter-snow-shake'
  )
  // User-initiated items (wand/treat/fish/catnip/bellball/props) can also interrupt a cat walking back
  // to its resting spot or guarding the carrier; once finished, it naturally resumes resting/guarding.
  const canRespondToUserItem=(cat:CatAgent)=>
    (isCatAwakeIdle(cat)||cat.state==='carrier-guard'||cat.state==='walk-home'||cat.state==='page-relocate')&&
    !cat.dragActive&&!cat.holdPetActive

  const closestItemResponderTo=(px:number,py:number):CatAgent|null=>{
    let best:CatAgent|null=null
    let bestD=Infinity
    for(const c of cats){
      if(!canRespondToUserItem(c))continue
      const d=Math.hypot(px-c.x,py-c.y)
      if(d<bestD){bestD=d;best=c}
    }
    return best
  }

  const enterState=(cat:CatAgent,next:CatState,duration=0)=>{
    const keepExact=isPrelude||next==='entry-wait'||next==='entry-peek'||next==='entry-settle'||next==='entry-ripple'||next==='return-rub'||next==='exit-run'||next==='caged-escape'
    if((cat.state==='sleeping'&&next!=='sleeping')||(isBellyRoll(cat.state)&&!isBellyRoll(next)))cat.bellyBlend=0
    cat.state=next
    cat.stateTimer=0
    cat.stateDuration=duration>0?(keepExact?duration:jitter(duration,0.15)):0
    if(next==='sit-calm')cat.resumeState='sit-calm'
    if(next==='loaf-happy')cat.resumeState='loaf-happy'
    if(next==='yawn')cat.yawnPuffSpawned=false
    if(next==='scratch')cat.scratchStrokeMark=-1
    if(next==='sleeping'){
      cat.pendingReturnHome=false
      cat.dropPlayTimer=0
      cat.sleepSpawnAccum=0
      cat.deepSleep=false
      cat.sleepRollTimer=16+Math.random()*14
      cat.sleepRollDuration=0
    }
    if(next==='stretch')cat.stretchSparkleAccum=0
    if(next==='entry-peek'){cat.entryPeekSparkled=false;cat.entryPeekSpotted=false}
    if(next==='pair-groomer'||next==='pair-groomee')cat.pairSpawnAccum=0
    if(next==='pair-tag-runner')cat.pairWaypointTimer=0
    if(next==='leaf-catch')cat.leafWalking=false
    if(next==='butterfly-play')cat.butterflyWalking=false
    if(next==='spring-sneeze'||next==='summer-cool'||next==='autumn-leaf-hop'||next==='winter-snow-shake'){
      cat.seasonalTriggerDone=false
    }
    if(next==='walk-to-bowl'){
      cat.dodgeSide=0
      cat.dodgeMoveX=0
      cat.dodgeMoveY=0
      cat.dodgeFaceCooldown=0
    }
    if(next==='sit-calm'||next==='loaf-happy'){
      cat.actionGapTimer=0.2+Math.random()*0.6
    }
    syncCursor()
  }

  const washAfterEating=(cat:CatAgent,afterWashing:CatAgent['afterWashing'])=>{
    cat.afterWashing=afterWashing
    cat.groomPhase=0
    enterState(cat,'wash-face',1.5)
  }

  const lipLickAmount=(cat:CatAgent)=>cat.state==='wash-face'
    ?Math.sin(Math.PI*clamp((cat.stateTimer/cat.stateDuration-0.11)/0.24,0,1))
    :0

  const anyCatDragging=()=>cats.some(c=>c.dragActive)
  const anyCatChasing=()=>cats.some(c=>c.chaseActive)

  const syncCursor=()=>{
    const hoveredCat=hoveredCatId!==null?cats[hoveredCatId]:null
    const catClickable=hover==='cat'&&hoveredCat!==null&&!isRestingState(hoveredCat)&&!isCatHidden(hoveredCat)
    const carrierClickable=hover==='carrier'&&carrier.occupantId!==null
    const propClickable=hover==='box'||hover==='fish'||hover==='butterfly'||hover==='leaf'||hover==='sunbeam'
    const next:SiameseCursorMode=(anyCatDragging()||heldItem!==null||yarnAim.active)
      ?'grabbing'
      :(hover==='item'||hover==='yarn')
        ?'grab'
        :anyCatChasing()
          ?'mouse-toy'
          :(hover==='bowl'||hover==='bell'||carrierClickable||catClickable||propClickable)?'pointer':'default'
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

  const spawnParticle=(p:Omit<Particle,'life'>)=>{
    if(particles.length>68)particles.shift()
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
      y:py-26,
      vx:(Math.random()-0.5)*10,
      vy:-18,
      maxLife:1.05,
      size:12,
      rot:0,
      vrot:0,
    })
  }

  const startleBird=()=>{
    if(bird.phase!=='falling'&&bird.phase!=='landed')return
    bird.phase='flee'
    bird.timer=0
    const fleeDir=bird.x>=cats[0].x?1:-1
    bird.vx=fleeDir*(195+Math.random()*55)
    bird.vy=-(165+Math.random()*45)
    bird.facing=fleeDir
    if(!bird.alertPopped){
      bird.alertPopped=true
      spawnParticle({kind:'alert',x:bird.x,y:bird.y-28,vx:0,vy:-16,maxLife:0.55,size:9.5,rot:0,vrot:0})
    }
    for(let i=0;i<3;i++){
      spawnParticle({
        kind:'feather',
        x:bird.x+(Math.random()-0.5)*16,
        y:bird.y-10,
        vx:(Math.random()-0.5)*34,
        vy:-10+Math.random()*14,
        maxLife:1.3+Math.random()*0.5,
        size:6+Math.random()*3,
        rot:Math.random()*Math.PI,
        vrot:(Math.random()-0.5)*2.5,
      })
    }
  }

  const pickAnchorCat=():CatAgent=>{
    const idleCats=cats.filter(isCatAwakeIdle)
    if(idleCats.length===0)return cats[0]
    // Slightly favor playful ginger cat for random events
    if(idleCats.length===2&&Math.random()<0.58)return idleCats[1]
    return idleCats[Math.floor(Math.random()*idleCats.length)]
  }

  const propBounds=()=>{
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+68:68
    const minX=Math.max(32,Math.min(sbRight,layout.width-140))
    const maxX=Math.max(minX+40,layout.width-76)
    const minY=Math.max(layout.topbarBottom+88,150)
    const maxY=Math.max(minY+20,layout.footerTop-26)
    return{minX,maxX,minY,maxY}
  }

  const hasActiveRandomEvent=()=>
    bird.phase!=='none'||butterfly.phase!=='none'||yarn.phase!=='none'||
    leaf.phase!=='none'||laser.phase!=='none'||box.phase!=='none'||fish.phase!=='none'||sunbeam.phase!=='none'

  const endYarnOffer=()=>{
    if(!yarnOffer)return null
    const cat=cats[yarnOffer.catId]
    yarnOffer=null
    return cat
  }

  const boxOccupant=()=>{
    if(box.phase!=='occupied'||boxOwnerId===null)return null
    const cat=cats[boxOwnerId]
    return cat.state==='box-inside'?cat:null
  }

  const resetBoxPlay=()=>{
    boxPeek=null
    boxPaw=null
    boxRimDwell=0
  }

  const clearTransientProps=()=>{
    sharedYawn=null
    bird.phase='none'
    butterfly.phase='none'
    yarn.phase='none'
    yarn.vx=0
    yarn.vy=0
    yarnAim.active=false
    yarnAim.power=0
    yarnAim.length=0
    yarnAim.offerHostId=null
    endYarnOffer()
    yarnResumeDelay=0
    yarn.trailX.length=0
    yarn.trailY.length=0
    yarnLastBatter=null
    leaf.phase='none'
    laser.phase='none'
    box.phase='none'
    box.alpha=0
    boxOwnerId=null
    resetBoxPlay()
    fish.phase='none'
    sunbeam.phase='none'
    sunbeam.alpha=0
  }

  const spawnBird=()=>{
    const anchor=pickAnchorCat()
    const s=baseScale()
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+46:54
    const minX=Math.min(sbRight,layout.width-120)
    const maxX=Math.max(minX+20,layout.width-58)
    const preferLeft=anchor.x>minX+190*s
    const offset=(preferLeft?-1:1)*(135+Math.random()*75)*s
    const targetX=clamp(anchor.x+offset,minX,maxX)
    const minGroundY=Math.max(layout.topbarBottom+110,160)
    const maxGroundY=Math.max(minGroundY,layout.footerTop-22)
    bird.phase='falling'
    bird.x=clamp(targetX+(Math.random()-0.5)*26,minX,maxX)
    bird.y=layout.topbarBottom+14
    bird.vx=(Math.random()-0.5)*24
    bird.vy=42
    bird.groundY=clamp(anchor.y+(Math.random()-0.5)*24,minGroundY,maxGroundY)
    bird.facing=bird.x>anchor.x?-1:1
    bird.wingPhase=0
    bird.hopPhase=0
    bird.timer=0
    bird.squash=1
    bird.alertPopped=false
    birdCatNoticed=false
  }

  const spawnButterfly=(kind:'butterfly'|'firefly'='butterfly')=>{
    const anchor=pickAnchorCat()
    const s=baseScale()
    const fromRight=anchor.x<layout.width*0.65
    butterfly.phase='flutter'
    butterfly.kind=kind
    butterfly.x=fromRight?layout.width+24:(layout.sidebar?layout.sidebar.left+layout.sidebar.width+10:10)
    const minButterflyY=layout.topbarBottom+70
    butterfly.baseY=clamp(anchor.y-72*s,minButterflyY,Math.max(minButterflyY,layout.footerTop-78))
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
    const anchor=pickAnchorCat()
    const b=propBounds()
    const side=anchor.x>b.minX+200?-1:1
    sunbeam.phase='appear'
    const sunMinX=b.minX+56
    sunbeam.x=clamp(anchor.x+side*(115+Math.random()*55),sunMinX,Math.max(sunMinX,b.maxX-56))
    sunbeam.y=clamp(anchor.y+(Math.random()-0.5)*32,b.minY+16,Math.max(b.minY+16,b.maxY))+2
    sunbeam.rx=78
    sunbeam.ry=20
    sunbeam.alpha=0
    sunbeam.timer=0
    sunbeam.motePhase=Math.random()*Math.PI*2
  }

  const placeYarn=(x:number,y:number,vx:number,vy=0)=>{
    yarnResumeDelay=0
    yarnAim.active=false
    yarnAim.power=0
    yarnAim.length=0
    yarnAim.offerHostId=null
    yarn.phase='rolling'
    yarn.x=x
    yarn.y=y
    yarn.vx=vx
    yarn.vy=vy
    yarn.rot=0
    yarn.radius=14
    yarn.timer=0
    yarn.bats=0
    yarn.trailX=[x]
    yarn.trailY=[y+10*baseScale()]
    yarnLastBatter=null
  }

  const spawnYarn=()=>{
    const anchor=pickAnchorCat()
    const s=baseScale()
    const b=propBounds()
    const fromLeft=anchor.x>layout.width*0.52
    const x=fromLeft?22:Math.max(22,layout.width-20)
    const y=clamp(anchor.y-10*s+(Math.random()-0.5)*28,b.minY+12,b.maxY)
    placeYarn(x,y,(fromLeft?1:-1)*(165+Math.random()*45))
  }

  const spawnLeaf=()=>{
    const anchor=pickAnchorCat()
    const b=propBounds()
    const cur=activeSeason()
    const targetX=clamp(anchor.x+(anchor.x>b.minX+160?-1:1)*(95+Math.random()*85),b.minX,b.maxX)
    leaf.phase='falling'
    leaf.variant=cur==='spring'?'petal':cur==='winter'?'snow':(Math.random()<0.55?'ginkgo':'maple')
    leaf.x=targetX
    leaf.y=layout.topbarBottom+16
    leaf.vx=(Math.random()-0.5)*(leaf.variant==='snow'?12:16)
    leaf.vy=leaf.variant==='snow'?(24+Math.random()*10):leaf.variant==='petal'?(28+Math.random()*10):(38+Math.random()*14)
    leaf.groundY=clamp(anchor.y-4+(Math.random()-0.5)*28,b.minY+18,b.maxY)
    leaf.rot=Math.random()*Math.PI
    leaf.swayPhase=Math.random()*Math.PI*2
    leaf.timer=0
  }

  const spawnLaser=()=>{
    const anchor=pickAnchorCat()
    const b=propBounds()
    const side=anchor.x>b.minX+180?-1:1
    laser.phase='active'
    laser.x=clamp(anchor.x+side*(115+Math.random()*75),b.minX,b.maxX)
    laser.y=clamp(anchor.y-(6+Math.random()*22)+(Math.random()-0.5)*46,b.minY+12,b.maxY)
    laser.timer=0
    laser.jumpsLeft=2
    laser.pounceCount=0
    laser.jitterPhase=0
  }

  const spawnBox=()=>{
    const anchor=pickAnchorCat()
    const b=propBounds()
    const side=anchor.x>b.minX+210?-1:1
    box.phase='appear'
    const boxMinX=b.minX+36
    box.x=clamp(anchor.x+side*(135+Math.random()*55),boxMinX,Math.max(boxMinX,b.maxX-36))
    box.y=clamp(anchor.y+(Math.random()-0.5)*30,b.minY+18,Math.max(b.minY+18,b.maxY))
    box.alpha=0
    box.scale=0.72
    box.shake=0
    box.timer=0
    boxOwnerId=null
    resetBoxPlay()
  }

  const spawnFish=()=>{
    const anchor=pickAnchorCat()
    const b=propBounds()
    const side=anchor.x>b.minX+170?-1:1
    fish.phase='falling'
    fish.x=clamp(anchor.x+side*(105+Math.random()*65),b.minX,b.maxX)
    fish.y=layout.topbarBottom+16
    fish.vy=55
    fish.groundY=clamp(anchor.y-4+(Math.random()-0.5)*26,b.minY+18,b.maxY)
    fish.rot=-0.25+Math.random()*0.5
    fish.squash=1
    fish.timer=0
    fish.bites=0
  }

  const triggerNextRandomEvent=()=>{
    const cur=activeSeason()
    const night=isNight()
    let candidates:string[]
    if(cur==='spring'){
      candidates=night
        ?['firefly','laser','box','leaf','fish','yarn']
        :['butterfly','butterfly','bird','leaf','leaf','sunbeam','yarn','box','fish']
    }else if(cur==='summer'){
      candidates=night
        ?['firefly','firefly','firefly','laser','laser','fish','box']
        :['butterfly','laser','fish','yarn','bird','box']
    }else if(cur==='autumn'){
      candidates=night
        ?['box','box','laser','leaf','fish','yarn']
        :['leaf','leaf','yarn','yarn','box','box','sunbeam','bird','fish']
    }else{
      // winter: warm sunbeams, cozy boxes, yarn, snow crystals; no butterflies/fireflies/birds
      candidates=night
        ?['box','box','sunbeam','laser','leaf','fish']
        :['sunbeam','sunbeam','box','box','yarn','yarn','leaf','leaf','fish']
    }
    const pool=candidates.filter(k=>k!==lastRandomEvent)
    const picked=pool[Math.floor(Math.random()*pool.length)]??candidates[0]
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

  const closestIdleCatTo=(tx:number,ty:number,excludeId?:CatId|null):CatAgent|null=>{
    let best:CatAgent|null=null
    let bestDist=Infinity
    for(const c of cats){
      if(excludeId!==undefined&&excludeId!==null&&c.id===excludeId)continue
      if(!isCatAwakeIdle(c)||c.chaseActive||c.holdPetActive||c.dragActive)continue
      const d=Math.hypot(c.x-tx,c.y-ty)
      if(d<bestDist){bestDist=d;best=c}
    }
    return best
  }

  const popSleepBubble=(cat:CatAgent,wakeCat:boolean)=>{
    if(!cat.deepSleep&&cat.sleepBubbleRadius<=0.6)return
    const u=catU(cat)
    const bx=cat.x-cat.facingScale*46*u
    const by=cat.y-48*u
    cat.deepSleep=false
    cat.sleepBubbleRadius=0
    inactivityTimer=0
    spawnParticle({
      kind:'pop',x:bx,y:by,vx:0,vy:-6,maxLife:0.48,size:10*u,rot:Math.random()*Math.PI,vrot:0,
    })
    if(wakeCat&&cat.state==='sleeping'){
      cat.sleepSpawnAccum=0
      cat.squashX=0.9
      cat.squashY=1.15
      cat.jumpOffsetY=14*u
      cat.startleFluff=0.85
      enterState(cat,'startle',1.25)
    }
  }

  const setTone=(nextTone:ThemeTone)=>{
    const changed=nextTone!==tone
    tone=nextTone
    palette=siamesePalettes[tone]
    if(!changed||isPrelude||!initializedPos)return
    if(nextTone==='dark'){
      startleBird()
      if(sunbeam.phase!=='none')sunbeam.phase='fade'
      if(butterfly.phase==='flutter'&&butterfly.kind==='butterfly')butterfly.phase='flee'
      randomEventCooldown=Math.max(randomEventCooldown,nextEventInterval())
    }else{
      if(laser.phase!=='none')laser.phase='none'
      if(butterfly.phase==='flutter'&&butterfly.kind==='firefly')butterfly.phase='flee'
      randomEventCooldown=Math.min(randomEventCooldown,nextEventInterval())
    }

    for(const cat of cats){
      if(isCatInEntry(cat))continue
      const u=catU(cat)
      const busy=
        cat.chaseActive||pourTimer>0||cat.holdPetActive||(steal.active&&steal.catId===cat.id)||cat.dragActive||
        cat.state==='eating'||cat.state==='walk-to-bowl'||cat.state==='alert'||
        cat.state==='hop-to-front'||cat.state==='hop-to-back'||cat.state==='tsundere-swat'||
        cat.state==='dragged'||cat.state==='drag-fall'||
        cat.state==='caged'||cat.state==='caged-escape'||cat.state==='carrier-guard'
      if(nextTone==='dark'){
        if(!busy){
          if(cat.state==='sleeping'){
            cat.stateDuration=Math.max(cat.stateDuration,sleepDurationForTone(cat))
          }else{
            cat.pendingNightSleep=true
            cat.pendingMorningGreet=false
            cat.squashX=0.95
            cat.squashY=1.06
            spawnParticle({
              kind:'moon',x:cat.x-cat.facingScale*18*u,y:cat.y-96*u,
              vx:-6,vy:-14,maxLife:1.6,size:12,rot:-0.2,vrot:0.15,
            })
            enterState(cat,'yawn',2.25+cat.id*0.25)
          }
        }
      }else{
        if(cat.deepSleep)popSleepBubble(cat,false)
        if(!busy){
          cat.pendingNightSleep=false
          for(let i=0;i<2;i++){
            spawnParticle({
              kind:'sparkle',x:cat.x+(i===0?-22:22)*u,y:cat.y-88*u,
              vx:(i===0?-10:10),vy:-18,maxLife:0.85,size:7.5,rot:0.2,vrot:1.6,
            })
          }
          if(cat.state==='box-inside'){
            box.phase='fade'
            box.shake=4
            boxOwnerId=null
            cat.jumpOffsetY=20*u
            cat.pendingMorningGreet=true
            enterState(cat,'stretch',2.3)
          }else if(cat.state==='sleeping'||cat.state==='loaf-happy'||cat.state==='knead'||cat.state==='loaf-love'||cat.state==='belly-roll'){
            cat.pendingMorningGreet=true
            cat.squashX=0.94
            cat.squashY=1.08
            enterState(cat,'stretch',2.2+cat.id*0.3)
          }else{
            cat.pendingMorningGreet=false
            cat.squashX=0.94
            cat.squashY=1.08
            enterState(cat,'sit-meow',1.85)
          }
        }
      }
    }
  }

  const INTERACT_ITEM_KINDS:PerchedItemKind[]=['fish','treat','wand','catnip','bellball']
  const ALL_PERCHED_KINDS:PerchedItemKind[]=[...INTERACT_ITEM_KINDS,...ALL_ACCESSORY_IDS]

  const isAccessoryKind=(kind:PerchedItemKind):kind is CatAccessoryId=>
    ALL_ACCESSORY_IDS.some(accessory=>accessory===kind)

  const pickNextItemKind=():PerchedItemKind=>{
    const existing=new Set(perchedItems.map(i=>i.kind))
    const hasFood=perchedItems.some(i=>i.kind==='fish'||i.kind==='treat')
    const hasAccessory=perchedItems.some(i=>isAccessoryKind(i.kind))
    if(!hasFood)return Math.random()<0.52?'fish':'treat'
    if(!hasAccessory){
      const worn0=new Set<string>([cats[0]?.outfit.head??'',cats[0]?.outfit.face??'',cats[0]?.outfit.neck??''])
      const freshAcc=ALL_ACCESSORY_IDS.filter(k=>!existing.has(k)&&!worn0.has(k))
      const accPool=freshAcc.length>0?freshAcc:ALL_ACCESSORY_IDS.filter(k=>!existing.has(k))
      const pickPool=accPool.length>0?accPool:ALL_ACCESSORY_IDS
      return pickPool[Math.floor(Math.random()*pickPool.length)]
    }
    const unused=ALL_PERCHED_KINDS.filter(k=>!existing.has(k))
    const pool=unused.length>0?unused:ALL_PERCHED_KINDS
    // Balanced mix of snacks/toys and wearable accessories
    if(Math.random()<0.44){
      const accPool=pool.filter(isAccessoryKind)
      if(accPool.length>0)return accPool[Math.floor(Math.random()*accPool.length)]
    }
    if(pool.includes('fish')&&Math.random()<0.25)return 'fish'
    if(pool.includes('treat')&&Math.random()<0.25)return 'treat'
    return pool[Math.floor(Math.random()*pool.length)]
  }

  const spawnOnePerchedItem=():boolean=>{
    if(isPrelude)return false
    const anchors=layout.itemAnchors
    if(!anchors||anchors.length===0)return false
    const maxItems=Math.min(4,anchors.length)
    if(perchedItems.length>=maxItems)return false
    const cPos=carrierPosition()
    const bPos=bowlPosition()
    const bellPos=bellPosition()
    const mr=layout.mainRect
    const candidates=anchors.filter(a=>{
      if(a.id&&perchedItems.some(p=>p.anchorId===a.id))return false
      if(mr&&(a.y<mr.y+6||a.y>mr.y+mr.height-12))return false
      if(perchedItems.some(p=>Math.hypot(p.x-a.x,p.y-a.y)<84))return false
      if(cPos&&Math.hypot(cPos.x-a.x,cPos.y-a.y)<96)return false
      if(bPos&&Math.hypot(bPos.x-a.x,bPos.y-a.y)<72)return false
      if(bellPos&&Math.hypot(bellPos.x-a.x,bellPos.y-a.y)<56)return false
      return true
    })
    if(candidates.length===0)return false
    const chosen=candidates[Math.floor(Math.random()*candidates.length)]
    const anchorId=chosen.id??0
    const remembered=anchorId>0?rememberedAnchorKinds.get(anchorId):undefined
    const kind=remembered??pickNextItemKind()
    if(anchorId>0)rememberedAnchorKinds.set(anchorId,kind)
    perchedItems.push({
      id:nextItemId++,
      anchorId,
      kind,
      x:chosen.x,
      y:chosen.y,
      alpha:remembered?1:0,
      phase:Math.random()*Math.PI*2,
    })
    return true
  }

  const syncPerchedItemsToAnchors=()=>{
    if(isPrelude)return
    const anchors=layout.itemAnchors??[]
    if(anchors.length===0){
      for(const item of perchedItems){
        if(item.anchorId>0)rememberedAnchorKinds.set(item.anchorId,item.kind)
      }
      perchedItems.length=0
      hoveredItemId=null
      return
    }
    const usedIdx=new Set<number>()
    const anchorIdxById=new Map<number,number>()
    for(let j=0;j<anchors.length;j++){
      const aid=anchors[j].id
      if(aid!==undefined&&aid>0)anchorIdxById.set(aid,j)
    }

    // 1) Match existing perched items by stable DOM anchorId first (immune to fast scroll jumps!)
    for(let i=perchedItems.length-1;i>=0;i--){
      const item=perchedItems[i]
      let bestIdx=-1
      if(item.anchorId>0){
        const exact=anchorIdxById.get(item.anchorId)
        if(exact!==undefined&&!usedIdx.has(exact))bestIdx=exact
      }else{
        let bestDist=54
        for(let j=0;j<anchors.length;j++){
          if(usedIdx.has(j)||anchors[j].id)continue
          const d=Math.hypot(anchors[j].x-item.x,anchors[j].y-item.y)
          if(d<bestDist){bestDist=d;bestIdx=j}
        }
      }
      if(bestIdx>=0){
        usedIdx.add(bestIdx)
        item.x=anchors[bestIdx].x
        item.y=anchors[bestIdx].y
      }else{
        // Control scrolled off-screen: remember its bound material without re-rolling!
        if(item.anchorId>0)rememberedAnchorKinds.set(item.anchorId,item.kind)
        if(hoveredItemId===item.id)hoveredItemId=null
        perchedItems.splice(i,1)
      }
    }

    // 2) Restore any previously-bound controls that scrolled back into view (instant alpha=1, exact same material!)
    if(!heldItem&&rememberedAnchorKinds.size>0){
      for(let j=0;j<anchors.length;j++){
        if(usedIdx.has(j))continue
        const a=anchors[j]
        if(!a.id||!rememberedAnchorKinds.has(a.id))continue
        if(perchedItems.length>=4)break
        const kind=rememberedAnchorKinds.get(a.id)!
        usedIdx.add(j)
        perchedItems.push({
          id:nextItemId++,
          anchorId:a.id,
          kind,
          x:a.x,
          y:a.y,
          alpha:1,
          phase:Math.random()*Math.PI*2,
        })
      }
    }

    // 3) Only fill initial slots up to 4 on fresh controls (never exceeding 4 remembered+active items at once)
    const targetInitial=Math.min(4,anchors.length)
    while(perchedItems.length<targetInitial&&!heldItem){
      if(!spawnOnePerchedItem())break
    }
  }

  const makeSnowLedge=(r:SiameseRect,tag?:'carrier'|'bowl'):SnowLedgeState=>{
    const count=clamp(Math.round(r.width/10),4,42)
    return{
      id:nextSnowLedgeId++,
      anchorId:r.id,
      x:r.x,
      y:r.y,
      width:r.width,
      height:r.height,
      bins:new Array<number>(count).fill(0),
      glints:Array.from({length:count},(_,i)=>i*1.93+r.x*0.07),
      tag,
    }
  }

  const syncSeasonalLedges=()=>{
    if(isPrelude)return
    const uBase=0.78*baseScale()
    const cPos=carrierPosition()
    const bPos=bowlPosition()
    const nextSpecs:{rect:SiameseRect;tag?:'carrier'|'bowl'}[]=(layout.ledges??[]).map(rect=>({rect}))
    if(cPos){
      const cw=84*uBase
      nextSpecs.push({
        rect:{x:cPos.x-cw*0.5,y:cPos.y-87*uBase,width:cw,height:24*uBase},
        tag:'carrier',
      })
    }
    if(bPos){
      nextSpecs.push({
        rect:{x:bPos.x-25,y:bPos.y-16,width:50,height:16},
        tag:'bowl',
      })
    }
    if(nextSpecs.length===0){
      for(const prev of snowLedges){
        if(!prev.tag&&prev.anchorId&&prev.anchorId>0){
          offscreenLedges.set(prev.anchorId,prev)
        }
      }
      snowLedges.length=0
      return
    }
    const usedPrev=new Set<number>()
    const matched:SnowLedgeState[]=[]
    const aliveIds=new Map<number,SnowLedgeState>()
    const prevIdxByAnchor=new Map<number,number>()
    for(let i=0;i<snowLedges.length;i++){
      const aid=snowLedges[i].anchorId
      if(!snowLedges[i].tag&&aid&&aid>0)prevIdxByAnchor.set(aid,i)
    }
    for(const spec of nextSpecs){
      const {rect:r,tag}=spec
      let bestIdx=-1
      if(tag){
        bestIdx=snowLedges.findIndex((prev,idx)=>!usedPrev.has(idx)&&prev.tag===tag)
      }else if(r.id&&r.id>0){
        const exact=prevIdxByAnchor.get(r.id)
        if(exact!==undefined&&!usedPrev.has(exact))bestIdx=exact
      }else{
        let bestScore=150
        for(let i=0;i<snowLedges.length;i++){
          if(usedPrev.has(i)||snowLedges[i].tag||snowLedges[i].anchorId)continue
          const prev=snowLedges[i]
          if(Math.abs(prev.width-r.width)>28)continue
          const d=Math.hypot(prev.x-r.x,prev.y-r.y)
          if(d<bestScore){bestScore=d;bestIdx=i}
        }
      }
      if(bestIdx>=0){
        usedPrev.add(bestIdx)
        const reused=snowLedges[bestIdx]
        reused.x=r.x
        reused.y=r.y
        reused.width=r.width
        reused.height=r.height
        matched.push(reused)
        aliveIds.set(reused.id,reused)
      }else if(!tag&&r.id&&r.id>0&&offscreenLedges.has(r.id)){
        // Restore snowdrift & settled petals/leaves when control scrolls back into view!
        const restored=offscreenLedges.get(r.id)!
        offscreenLedges.delete(r.id)
        restored.x=r.x
        restored.y=r.y
        restored.width=r.width
        restored.height=r.height
        matched.push(restored)
        aliveIds.set(restored.id,restored)
      }else{
        const created=makeSnowLedge(r,tag)
        matched.push(created)
        aliveIds.set(created.id,created)
      }
    }
    // Park scrolled-off UI ledges in offscreenLedges cache (capped at 40) so snow & petals persist on scroll-back
    for(let i=0;i<snowLedges.length;i++){
      if(usedPrev.has(i))continue
      const parked=snowLedges[i]
      if(!parked.tag&&parked.anchorId&&parked.anchorId>0){
        offscreenLedges.set(parked.anchorId,parked)
        if(offscreenLedges.size>40){
          const firstKey=offscreenLedges.keys().next().value
          if(firstKey!==undefined)offscreenLedges.delete(firstKey)
        }
      }
    }
    const parkedIds=new Set<number>()
    for(const p of offscreenLedges.values())parkedIds.add(p.id)

    snowLedges.length=0
    snowLedges.push(...matched)

    for(const f of seasonalFallers){
      if(!f.settled)continue
      const ledge=aliveIds.get(f.ledgeId)
      if(ledge){
        f.relX=clamp(f.relX,8,Math.max(8,ledge.width-8))
        f.x=ledge.x+f.relX
        f.y=ledge.y-f.stackY
      }else if(!parkedIds.has(f.ledgeId)){
        f.settled=false
        f.detached=true
        f.ledgeId=0
        f.vx=-16+(Math.random()-0.5)*36
        f.vy=18+Math.random()*28
      }
    }
  }

  const shakePropLedge=(tag:'carrier'|'bowl',clearSnowRatio=0.55)=>{
    const ledge=snowLedges.find(l=>l.tag===tag)
    if(!ledge)return
    for(let i=0;i<ledge.bins.length;i++){
      ledge.bins[i]=Math.max(0,ledge.bins[i]*(1-clearSnowRatio))
    }
    for(const f of seasonalFallers){
      if(!f.settled||f.ledgeId!==ledge.id)continue
      f.settled=false
      f.detached=true
      f.ledgeId=0
      f.vx=(Math.random()-0.5)*92
      f.vy=-(32+Math.random()*44)
      f.vrot=(Math.random()-0.5)*4.2
    }
  }

  const blowAwaySeasonalFallers=(filter:(f:SeasonalFaller)=>boolean)=>{
    for(const f of seasonalFallers){
      if(!f.settled||!filter(f))continue
      f.settled=false
      f.detached=true
      f.ledgeId=0
      f.vx=-(52+Math.random()*58)
      f.vy=-14+Math.random()*28
      f.vrot=(Math.random()-0.5)*3.6
    }
  }

  const clearSnowBins=(keepProps=false)=>{
    for(const ledge of snowLedges){
      if(keepProps&&ledge.tag)continue
      ledge.bins.fill(0)
    }
  }

  const stepSeasonalAccumulation=(dt:number)=>{
    if(isPrelude||!fgCtx)return
    const activeSeason=seasonTransition?seasonTransition.to:season
    const s=baseScale()
    const u=0.78*s
    const playTop=Math.max(0,layout.topbarBottom)
    const playBottom=layout.footerTop>0?layout.footerTop:layout.height-28
    const minSpawnX=12
    const maxSpawnX=Math.max(80,layout.width+52)

    const ledgeSnowCap=(ledge:SnowLedgeState)=>{
      if(ledge.tag==='bowl')return 6.8*s
      if(ledge.tag==='carrier')return 8.8*s
      return (ledge.height??80)<58?7.2*s:10.5*s
    }
    const ledgeItemCap=(ledge:SnowLedgeState)=>{
      if(ledge.tag==='bowl')return 2
      if(ledge.tag==='carrier')return 3
      return clamp(Math.round(ledge.width/72),2,9)
    }

    // Smoothly melt snowdrifts when switching away from winter; in winter gently relax steep snow slopes
    if(activeSeason!=='winter'){
      for(const ledge of snowLedges){
        for(let i=0;i<ledge.bins.length;i++){
          if(ledge.bins[i]>0)ledge.bins[i]=Math.max(0,ledge.bins[i]-dt*6.5)
        }
      }
    }else{
      const slopeLimit=1.35*s
      const flowRate=Math.min(0.24,dt*1.9)
      for(const ledge of snowLedges){
        const bins=ledge.bins
        for(let i=0;i<bins.length-1;i++){
          const diff=bins[i]-bins[i+1]
          if(Math.abs(diff)>slopeLimit){
            const excess=diff-Math.sign(diff)*slopeLimit
            const shift=excess*flowRate
            bins[i]-=shift
            bins[i+1]+=shift
          }
        }
      }
    }

    // Pre-count settled petals/leaves per ledge for capacity-balanced distribution
    const settledPerLedge=new Map<number,number>()
    let settledCount=0
    for(const f of seasonalFallers){
      if(f.settled){
        settledCount++
        settledPerLedge.set(f.ledgeId,(settledPerLedge.get(f.ledgeId)??0)+1)
      }
    }

    // Spawn falling sakura petals (spring), ginkgo/maple leaves (autumn), or snowflakes (winter)
    if(snowLedges.length>0&&(activeSeason==='spring'||activeSeason==='autumn'||activeSeason==='winter')){
      const activeCount=seasonalFallers.length-settledCount
      const maxActive=activeSeason==='winter'?24:(activeSeason==='spring'?13:11)
      const interval=activeSeason==='winter'?0.27:(activeSeason==='spring'?0.64:0.80)
      seasonalSpawnAccum+=dt
      if(seasonalSpawnAccum>=interval&&activeCount<maxActive){
        seasonalSpawnAccum-=interval*(0.75+Math.random()*0.5)
        // ~82% targeted to a capacity-weighted ledge (passing cleanly over upper rows for 3D depth),
        // ~18% free-drifting ambient fallers across the full viewport.
        let targetLedge:SnowLedgeState|null=null
        if(Math.random()<0.82){
          const weighted:[SnowLedgeState,number][]=[]
          for(const ledge of snowLedges){
            let fillRatio=0
            if(activeSeason==='winter'){
              const cap=ledgeSnowCap(ledge)
              let sum=0
              for(let bi=0;bi<ledge.bins.length;bi++)sum+=ledge.bins[bi]
              fillRatio=clamp(sum/Math.max(1,ledge.bins.length*cap),0,1)
            }else{
              fillRatio=clamp((settledPerLedge.get(ledge.id)??0)/Math.max(1,ledgeItemCap(ledge)),0,1)
            }
            const capacityWeight=Math.pow(Math.max(0.06,1-fillRatio),1.6)
            const widthWeight=Math.sqrt(Math.max(44,ledge.width))
            weighted.push([ledge,widthWeight*capacityWeight])
          }
          targetLedge=pickWeighted(weighted)
        }

        const vx=activeSeason==='spring'
          ?-(14+Math.random()*16)
          :activeSeason==='autumn'
            ?-(16+Math.random()*18)
            :-(8+Math.random()*14)
        const vy=activeSeason==='spring'
          ?(26+Math.random()*18)
          :activeSeason==='autumn'
            ?(30+Math.random()*20)
            :(34+Math.random()*24)

        let sx=lerp(minSpawnX,maxSpawnX,Math.random())
        let sy=playTop-4-Math.random()*14
        let startFade=1
        if(targetLedge){
          // Pick landing X along target ledge, preferring shallower snow spots in winter for even pillows
          const pad=Math.min(12,targetLedge.width*0.10)
          let targetX=lerp(targetLedge.x+pad,targetLedge.x+Math.max(pad,targetLedge.width-pad),Math.random())
          if(activeSeason==='winter'&&targetLedge.bins.length>=3){
            const span=Math.max(8,targetLedge.width-pad*2)
            const b1=Math.floor(Math.random()*targetLedge.bins.length)
            const b2=Math.floor(Math.random()*targetLedge.bins.length)
            const chosenBin=targetLedge.bins[b1]<=targetLedge.bins[b2]?b1:b2
            const rel=(chosenBin+0.15+Math.random()*0.7)/targetLedge.bins.length
            targetX=targetLedge.x+pad+rel*span
          }
          const availDrop=Math.max(24,targetLedge.y-playTop)
          const fallDist=availDrop<=320?availDrop+8+Math.random()*12:Math.min(availDrop,180+Math.random()*160)
          sy=targetLedge.y-fallDist
          sx=clamp(targetX-vx*(fallDist/Math.max(16,vy)),minSpawnX-24,maxSpawnX+36)
          if(sy>playTop+8)startFade=0.05
        }

        if(activeSeason==='spring'){
          seasonalFallers.push({
            kind:'petal',
            x:sx,y:sy,vx,vy,
            rot:Math.random()*Math.PI*2,
            vrot:(Math.random()-0.5)*1.8,
            size:(4.6+Math.random()*1.8)*u,
            swayPhase:Math.random()*Math.PI*2,
            swayAmp:16+Math.random()*14,
            alpha:(isNight()?0.72:0.86)*startFade,
            settled:false,ledgeId:0,relX:0,stackY:0,settleTimer:0,detached:false,
            targetLedgeId:targetLedge?.id??0,
            fadeIn:startFade,
          })
        }else if(activeSeason==='autumn'){
          const isMaple=Math.random()<0.36
          seasonalFallers.push({
            kind:isMaple?'maple':'ginkgo',
            x:sx,y:sy,vx,vy,
            rot:(Math.random()-0.5)*1.6,
            vrot:(Math.random()-0.5)*2.1,
            size:(6.2+Math.random()*2.0)*u,
            swayPhase:Math.random()*Math.PI*2,
            swayAmp:20+Math.random()*16,
            alpha:(isNight()?0.74:0.88)*startFade,
            settled:false,ledgeId:0,relX:0,stackY:0,settleTimer:0,detached:false,
            targetLedgeId:targetLedge?.id??0,
            fadeIn:startFade,
          })
        }else{
          seasonalFallers.push({
            kind:'snow',
            x:sx,y:sy,vx,vy,
            rot:Math.random()*Math.PI*2,
            vrot:(Math.random()-0.5)*1.2,
            size:(2.1+Math.random()*2.3)*u,
            swayPhase:Math.random()*Math.PI*2,
            swayAmp:10+Math.random()*12,
            alpha:(isNight()?0.76:0.86)*startFade,
            settled:false,ledgeId:0,relX:0,stackY:0,settleTimer:0,detached:false,
            targetLedgeId:targetLedge?.id??0,
            fadeIn:startFade,
          })
        }
      }
    }

    // Pointer brush-off: briskly sweeping cursor over a visible ledge scatters petals/leaves & brushes snow
    if(pointer.inside&&pointerSpeed>150){
      const px=pointer.x
      const py=pointer.y
      const visibleLedgeIds=new Set<number>()
      for(const l of snowLedges)visibleLedgeIds.add(l.id)
      for(const f of seasonalFallers){
        if(!f.settled||!visibleLedgeIds.has(f.ledgeId))continue
        if(Math.hypot(f.x-px,f.y-py)<=28*s){
          f.settled=false
          f.detached=true
          f.ledgeId=0
          const pushDir=f.x>=px?1:-1
          f.vx=pushDir*(48+Math.random()*62)
          f.vy=-(32+Math.random()*46)
          f.vrot=(Math.random()-0.5)*4.5
        }
      }
      if(activeSeason==='winter'){
        for(const ledge of snowLedges){
          if(Math.abs(py-ledge.y)>24*s||px<ledge.x-12||px>ledge.x+ledge.width+12)continue
          const n=ledge.bins.length
          if(n<2)continue
          const pad=Math.min(10,ledge.width*0.09)
          const span=Math.max(8,ledge.width-pad*2)
          const idx=clamp(Math.round(((px-(ledge.x+pad))/span)*(n-1)),0,n-1)
          for(let k=Math.max(0,idx-2);k<=Math.min(n-1,idx+2);k++){
            if(ledge.bins[k]>0.5){
              ledge.bins[k]=Math.max(0,ledge.bins[k]-dt*15)
            }
          }
        }
      }
    }

    // Step all fallers & handle real top-edge landing + progressive piling
    const maxSettledCap=activeSeason==='spring'?46:38

    for(let i=seasonalFallers.length-1;i>=0;i--){
      const f=seasonalFallers[i]
      if(f.settled){
        f.settleTimer+=dt
        continue
      }
      if(f.fadeIn!==undefined&&f.fadeIn<1){
        f.fadeIn=Math.min(1,f.fadeIn+dt*2.4)
        const fullAlpha=f.kind==='snow'?(isNight()?0.76:0.86):f.kind==='petal'?(isNight()?0.72:0.86):(isNight()?0.74:0.88)
        f.alpha=fullAlpha*f.fadeIn
      }
      const prevY=f.y
      f.swayPhase+=dt*(f.kind==='snow'?2.2:2.8)
      if(f.detached)f.vy=Math.min(72,f.vy+95*dt)
      f.x+=(f.vx+Math.sin(f.swayPhase)*f.swayAmp)*dt
      f.y+=f.vy*dt
      f.rot+=f.vrot*dt

      if(!f.detached&&f.vy>0&&snowLedges.length>0){
        let landed=false
        const assignedId=f.targetLedgeId??0
        for(const ledge of snowLedges){
          // Targeted fallers drift naturally past non-target upper ledges (3D depth),
          // while free-ambient fallers (assignedId===0) only lightly catch on non-full ledges.
          if(assignedId>0&&ledge.id!==assignedId)continue
          if(prevY<=ledge.y+3&&f.y>=ledge.y-2&&f.x>=ledge.x+8&&f.x<=ledge.x+ledge.width-8){
            const catchChance=assignedId>0?0.94:(f.kind==='snow'?0.22:0.18)
            if(Math.random()>catchChance)continue
            if(f.kind==='snow'){
              const cap=ledgeSnowCap(ledge)
              const n=ledge.bins.length
              if(n>=2){
                const pad=Math.min(10,ledge.width*0.09)
                const span=Math.max(8,ledge.width-pad*2)
                const rel=(f.x-(ledge.x+pad))/span
                const center=clamp(Math.round(rel*(n-1)),0,n-1)
                // Overflow instead of swallowing flakes when this spot is already full!
                if(ledge.bins[center]>=cap*0.92){
                  f.targetLedgeId=0
                  continue
                }
                const deposit=(1.15+Math.random()*0.45)*s
                const weights:[number,number][]=[[-2,0.34],[-1,0.74],[0,1.0],[1,0.74],[2,0.34]]
                for(const [off,w] of weights){
                  const bi=center+off
                  if(bi>=0&&bi<n){
                    ledge.bins[bi]=Math.min(cap,ledge.bins[bi]+deposit*w)
                  }
                }
              }
              seasonalFallers.splice(i,1)
              landed=true
              break
            }else{
              // Respect per-ledge soft cap so top tabs don't hoard all petals/leaves
              const curOnLedge=settledPerLedge.get(ledge.id)??0
              if(curOnLedge>=ledgeItemCap(ledge)){
                f.targetLedgeId=0
                continue
              }
              // Settle petal or autumn leaf right onto the control top rim, gently stacking atop nearby neighbors!
              const relX=clamp(f.x-ledge.x,8,Math.max(8,ledge.width-8))
              let nearby=0
              let maxNearbyY=0
              for(const other of seasonalFallers){
                if(!other.settled||other.ledgeId!==ledge.id)continue
                if(Math.abs(other.relX-relX)<15*s){
                  nearby++
                  if(other.stackY>maxNearbyY)maxNearbyY=other.stackY
                }
              }
              if(nearby>=4)continue
              f.settled=true
              f.ledgeId=ledge.id
              f.targetLedgeId=0
              f.relX=relX
              f.stackY=Math.min(8.5*s,nearby>0?maxNearbyY+(1.6+Math.random()*1.2)*s:(0.6+Math.random()*1.0)*s)
              f.x=ledge.x+relX
              f.y=ledge.y-f.stackY
              f.rot=(Math.random()-0.5)*0.95
              f.settleTimer=0
              settledCount++
              settledPerLedge.set(ledge.id,curOnLedge+1)
              // If global cap exceeded, gently lift the oldest settled item so piles stay fresh!
              if(settledCount>maxSettledCap){
                const oldest=seasonalFallers.find(o=>o.settled&&o!==f)
                if(oldest){
                  const prevC=settledPerLedge.get(oldest.ledgeId)??1
                  settledPerLedge.set(oldest.ledgeId,Math.max(0,prevC-1))
                  oldest.settled=false
                  oldest.detached=true
                  oldest.ledgeId=0
                  oldest.vx=-(42+Math.random()*36)
                  oldest.vy=-16+Math.random()*14
                  settledCount--
                }
              }
              landed=true
              break
            }
          }
        }
        if(landed)continue
      }

      if(f.y>playBottom+20||f.x<-40||f.x>layout.width+60){
        seasonalFallers.splice(i,1)
      }
    }
  }

  const syncScrollLayout=(nextLayout:SiameseLayout)=>{
    if(destroyed)return
    layout=nextLayout
    syncPerchedItemsToAnchors()
    syncSeasonalLedges()
    drawFrame()
  }

  const clampActiveCatToLayout=(cat:CatAgent,clampTargets=false)=>{
    if(isPrelude||isCatHidden(cat)||isCatInEntry(cat)||cat.state==='exit-run'||cat.state==='dragged'||cat.state==='caged'||cat.state==='caged-escape')return
    const minX=56
    const maxX=Math.max(minX,layout.width-60)
    const minY=Math.max(100,layout.topbarBottom+44)
    const maxY=Math.max(minY,layout.height-18)
    if(cat.state==='box-inside'&&box.phase!=='none'){
      box.x=clamp(box.x,minX+16,Math.max(minX+16,layout.width-76))
      box.y=clamp(box.y,minY,maxY)
      cat.x=box.x
      cat.y=box.y
      return
    }
    cat.x=clamp(cat.x,minX,maxX)
    cat.y=clamp(cat.y,minY,maxY)
    if(clampTargets){
      cat.strollTargetX=clamp(cat.strollTargetX,minX,maxX)
      cat.strollTargetY=clamp(cat.strollTargetY,minY,maxY)
      cat.pageTargetX=clamp(cat.pageTargetX,minX,maxX)
      cat.pageTargetY=clamp(cat.pageTargetY,minY,maxY)
      cat.pairTargetX=clamp(cat.pairTargetX,minX,maxX)
      cat.pairTargetY=clamp(cat.pairTargetY,minY,maxY)
      cat.fallTargetX=clamp(cat.fallTargetX,minX,maxX)
      cat.fallTargetY=clamp(cat.fallTargetY,minY,maxY)
      cat.returnRubX=clamp(cat.returnRubX,minX,maxX)
      cat.returnRubY=clamp(cat.returnRubY,minY,maxY)
    }
  }

  const resize=(nextLayout:SiameseLayout)=>{
    const prevHomes=cats.map(c=>homePoint(c.id))
    const sleepersAtPreferredSpot=cats.map(cat=>{
      if(cat.state!=='sleeping')return false
      const rest=preferredRestPoint(cat)
      return Boolean(rest&&Math.hypot(cat.x-rest.x,cat.y-rest.y)<=24*baseScale())
    })
    layout=nextLayout
    applySize()
    syncPerchedItemsToAnchors()
    syncSeasonalLedges()
    const propMinX=56
    const propMaxX=Math.max(propMinX,layout.width-60)
    const propMinY=Math.max(100,layout.topbarBottom+44)
    const propMaxY=Math.max(propMinY,layout.height-18)
    if(box.phase!=='none'){box.x=clamp(box.x,propMinX+16,Math.max(propMinX+16,layout.width-76));box.y=clamp(box.y,propMinY,propMaxY)}
    if(yarn.phase!=='none'){yarn.x=clamp(yarn.x,propMinX,propMaxX);yarn.y=clamp(yarn.y,propMinY,propMaxY)}
    if(fish.phase!=='none'){fish.x=clamp(fish.x,propMinX,propMaxX);fish.y=clamp(fish.y,propMinY,propMaxY)}
    if(sunbeam.phase!=='none'){sunbeam.x=clamp(sunbeam.x,propMinX,propMaxX);sunbeam.y=clamp(sunbeam.y,propMinY,propMaxY)}
    if(groundItem){groundItem.x=clamp(groundItem.x,propMinX,propMaxX);groundItem.y=clamp(groundItem.y,propMinY,propMaxY)}
    if(!initializedPos){
      for(const cat of cats){
        const h=homePoint(cat.id)
        const u0=catU(cat)
        if(isPrelude){
          cat.x=layout.width+84*u0
          cat.y=h.y
          cat.entryRunStartDist=Math.max(120,cat.x-h.x)
        }else if(cat.state==='entry-wait'||cat.state==='companion-off'){
          cat.x=layout.width+84*u0
          cat.y=h.y
          cat.entryRunStartDist=Math.max(140,cat.x-h.x)
        }else{
          cat.x=h.x
          cat.y=h.y
        }
      }
      initializedPos=true
    }else{
      for(let i=0;i<cats.length;i++){
        const cat=cats[i]
        const prevH=prevHomes[i]
        const nextH=homePoint(cat.id)
        if(isPrelude){
          if(cat.state==='entry-settle'||cat.state==='entry-ripple'){
            cat.x=nextH.x;cat.y=nextH.y
          }else{
            cat.y=nextH.y
          }
        }else if(cat.state==='entry-wait'||cat.state==='companion-off'){
          cat.x=layout.width+84*catU(cat)
          cat.y=nextH.y
        }else if(cat.state==='caged'||cat.state==='caged-escape'){
          const cPos=carrierPosition()
          if(cPos){
            cat.x=cPos.x
            cat.y=cPos.y-11*0.78*baseScale()
          }
        }else if(cat.state==='tired-walk'||sleepersAtPreferredSpot[i]){
          const rest=findSafeRestPoint(cat)
          if(cat.state==='tired-walk'){
            cat.pageTargetX=rest.x
            cat.pageTargetY=rest.y
          }else if(!isSpotBlocked(rest.x,rest.y,cat)){
            cat.x=rest.x
            cat.y=rest.y
          }
          clampActiveCatToLayout(cat,true)
        }else if(
          cat.state==='sit-calm'||cat.state==='sit-meow'||cat.state==='yawn'||
          cat.state==='loaf-happy'||cat.state==='sleeping'||cat.state==='stretch'||
          cat.state==='scratch'||cat.state==='loaf-love'||cat.state==='stroll'||
          cat.state==='rubbing'||cat.state==='enjoy'||cat.state==='pair-groomer'||cat.state==='pair-groomee'
        ){
          cat.x+=nextH.x-prevH.x
          cat.y+=nextH.y-prevH.y
          clampActiveCatToLayout(cat,true)
        }else{
          clampActiveCatToLayout(cat,true)
        }
      }
    }
  }

  // Hit-test cats prioritizing foreground first, then visually closer (larger y)
  const hitTestCat=(px:number,py:number):CatAgent|null=>{
    const ordered=[...cats].filter(c=>!isCatHidden(c)&&c.state!=='caged'&&c.state!=='caged-escape'&&!(boxPeek&&c.state==='box-inside')).sort((a,b)=>{
      if(a.catOnForeground!==b.catOnForeground)return a.catOnForeground?-1:1
      return b.y-a.y
    })
    for(const cat of ordered){
      const u=catU(cat)
      const bodyCenterY=cat.y-cat.jumpOffsetY-(38+cat.sitBlend*12)*u
      const rx=(84+cat.stretchBlend*24)*u
      const ry=(54+cat.sitBlend*12)*u
      const dx=(px-cat.x)/rx
      const dy=(py-bodyCenterY)/ry
      if(dx*dx+dy*dy<=1.12)return cat
    }
    return null
  }

  const findPetTarget=(px:number,py:number):SiamesePetTarget|null=>{
    if(overProtectedMedia(px,py))return null
    const body=hitTestCat(px,py)
    for(let i=petAreaHits.length-1;i>=0;i--){
      const hit=petAreaHits[i]
      if(body&&hit.catId!==body.id)continue
      const cat=cats[hit.catId]
      if(isCatHidden(cat)||isCatInEntry(cat)||cat.state==='caged'||cat.state==='caged-escape')continue
      if(hit.contains(px*dpr,py*dpr))return {catId:hit.catId,area:hit.area}
    }
    return body?{catId:body.id,area:'body'}:null
  }

  const hitTest=(px:number,py:number):SiameseHitTarget=>{
    const u=0.78*baseScale()
    const bowl=bowlPosition()
    if(bowl&&Math.abs(px-bowl.x)<=40&&py>=bowl.y-30&&py<=bowl.y+18){
      hoveredCatId=null
      return 'bowl'
    }
    const bell=bellPosition()
    if(bell&&Math.hypot(px-bell.x,py-bell.y)<=26*u){
      hoveredCatId=null
      return 'bell'
    }
    if(yarn.phase!=='none'&&Math.hypot(px-yarn.x,py-yarn.y)<=yarn.radius*u+16){hoveredCatId=null;return 'yarn'}
    if(fish.phase==='landed'&&Math.hypot(px-fish.x,py-fish.y)<=26*u){hoveredCatId=null;return 'fish'}
    if(butterfly.phase==='flutter'&&Math.hypot(px-butterfly.x,py-butterfly.y)<=26*u){hoveredCatId=null;return 'butterfly'}
    if(leaf.phase!=='none'&&leaf.phase!=='blow'&&Math.hypot(px-leaf.x,py-leaf.y)<=24*u){hoveredCatId=null;return 'leaf'}
    const rim=getBoxRim(box,u)
    if((box.phase==='idle'||box.phase==='occupied')&&Math.abs(px-rim.x)<=rim.halfWidth+4*u&&py>=rim.y-18*u&&py<=box.y+12*u&&!overProtectedMedia(px,py)){
      hoveredCatId=null
      return 'box'
    }
    // Free cats are drawn in front of the carrier & sunbeam, so test them before carrier/sunbeam (caged cats are skipped by findPetTarget!)
    const catTarget=findPetTarget(px,py)
    if(catTarget){
      hoveredCatId=catTarget.catId
      return 'cat'
    }
    const cPos=carrierPosition()
    if(cPos&&Math.abs(px-cPos.x)<=60*u&&py>=cPos.y-96*u&&py<=cPos.y+8*u){
      hoveredCatId=null
      return 'carrier'
    }
    if((sunbeam.phase==='active'||sunbeam.phase==='appear')&&Math.abs(px-sunbeam.x)<=sunbeam.rx*u&&Math.abs(py-sunbeam.y)<=sunbeam.ry*u+16){
      hoveredCatId=null
      return 'sunbeam'
    }
    hoveredCatId=null
    return null
  }

  const findPerchedItemIndex=(px:number,py:number):number=>{
    if(isPrelude||heldItem!==null||anyCatDragging())return -1
    const mr=layout.mainRect
    if(mr&&(px<mr.x||px>mr.x+mr.width||py<mr.y||py>mr.y+mr.height))return -1
    const u=0.78*baseScale()
    const hitR=26*u
    for(let i=perchedItems.length-1;i>=0;i--){
      const item=perchedItems[i]
      if(item.alpha>0.35&&Math.hypot(px-item.x,py-item.y)<=hitR)return i
    }
    return -1
  }

  const hitTestItem=(px:number,py:number):boolean=>{
    const hitIdx=findPerchedItemIndex(px,py)
    hoveredItemId=hitIdx<0?null:perchedItems[hitIdx].id
    return hitIdx>=0
  }

  const overProtectedMedia=(px:number,py:number)=>layout.mediaRects?.some(rect=>
    px>=rect.x&&px<=rect.x+rect.width&&py>=rect.y&&py<=rect.y+rect.height,
  )??false

  const findWornAccessoryAt=(px:number,py:number,overUi:boolean):SiameseWornAccessory|null=>{
    for(let i=wornAccessoryHits.length-1;i>=0;i--){
      const hit=wornAccessoryHits[i]
      if(overUi&&!hit.foreground)continue
      const cat=cats[hit.catId]
      if(isCatHidden(cat)||isCatInEntry(cat)||cat.outfit[getAccessorySlot(hit.kind)]!==hit.kind)continue
      if(hit.contains(px*dpr,py*dpr))return {catId:hit.catId,kind:hit.kind}
    }
    return null
  }

  const hitTestWornAccessory=(px:number,py:number,overUi:boolean):SiameseWornAccessory|null=>
    isPrelude||heldItem!==null||anyCatDragging()||overProtectedMedia(px,py)?null:findWornAccessoryAt(px,py,overUi)

  const setHover=(target:SiameseHitTarget)=>{
    if(target!=='cat')hoveredCatId=null
    if(target!=='item')hoveredItemId=null
    if(hover!==target){
      hover=target
      syncCursor()
    }else if(target==='cat'||target==='item'){
      syncCursor()
    }
  }

  const cancelChase=()=>{
    for(const cat of cats){
      cat.nearCatTimer=0
      if(!cat.chaseActive&&cat.state!=='chase')continue
      cat.chaseActive=false
      if(cat.state==='chase'){
        const h=homePoint(cat.id)
        if(Math.hypot(h.x-cat.x,h.y-cat.y)>120)enterState(cat,'walk-home',0)
        else enterState(cat,'sit-calm',3.4)
      }
    }
    syncCursor()
  }

  const setPointer=(px:number,py:number,inside:boolean,overUi:boolean)=>{
    pointer.x=px
    pointer.y=py
    pointer.inside=inside
    pointer.overUi=overUi
    if(!inside&&anyCatChasing())cancelChase()
  }

  const notifyActivity=()=>{
    inactivityTimer=0
  }

  const canStartSteal=()=>{
    if(isPrelude||isUserBusy()||yarnResumeDelay>0||steal.active||stealCooldown>0||pourTimer>0||foodLevel>0.02||anyCatChasing()||anyCatDragging()||heldItem!==null)return false
    return cats.some(c=>isCatAwakeIdle(c)&&!c.holdPetActive)
  }

  const isStealingActive=()=>steal.active
  const isThiefCatAt=(px:number,py:number)=>steal.active&&findPetTarget(px,py)?.catId===steal.catId

  const releaseStolenControl=(instant=false)=>{
    if(!steal.active)return
    const cat=cats[steal.catId]
    const wasGrabbed=steal.grabbed
    const cb=steal.onUpdate
    const u=catU(cat)
    steal.active=false
    steal.grabbed=false
    steal.onUpdate=null
    stealCooldown=24
    if(instant||!wasGrabbed){
      cb?.({phase:'cleared',dx:0,dy:0,rot:0})
      if(cat.state==='steal-approach'||cat.state==='steal-grab'||cat.state==='steal-carry'||cat.state==='steal-guard'||cat.state==='steal-return'){
        enterState(cat,'sit-calm',2.8)
      }
      return
    }
    cb?.({phase:'returning',dx:0,dy:0,rot:0})
    cat.squashX=0.88
    cat.squashY=1.16
    cat.jumpOffsetY=22*u
    cat.startleFluff=0.75
    spawnParticle({kind:'sparkle',x:steal.origCx,y:steal.origCy,vx:0,vy:-18,maxLife:0.65,size:8,rot:0.2,vrot:1.8})
    spawnParticle({kind:'alert',x:cat.x,y:cat.y-88*u,vx:0,vy:-18,maxLife:0.55,size:10,rot:0,vrot:0})
    enterState(cat,'steal-return',0.54)
  }

  const startStealControl=(rect:SiameseRect,onUpdate:(update:SiameseCarryUpdate)=>void)=>{
    if(!canStartSteal())return false
    const cx=rect.x+rect.width*0.5
    const cy=rect.y+rect.height*0.5
    const thief=closestIdleCatTo(cx,cy)
    if(!thief)return false
    const u=catU(thief)
    const home=homePoint(thief.id)
    const mr=layout.mainRect
    const padX=rect.width*0.5+18
    const padY=rect.height*0.5+18
    const minSx=mr?mr.x+padX:80
    const maxSx=mr?Math.max(minSx,mr.x+mr.width-padX):layout.width-80
    const minSy=mr?mr.y+padY:layout.topbarBottom+40
    const maxSy=mr?Math.max(minSy,mr.y+mr.height-padY):layout.footerTop-28

    steal.active=true
    steal.catId=thief.id
    steal.grabbed=false
    steal.origCx=cx
    steal.origCy=cy
    steal.origW=rect.width
    steal.origH=rect.height
    steal.stashX=clamp(home.x-36*u,minSx,maxSx)
    steal.stashY=clamp(home.y-16*u,minSy,maxSy)
    steal.guardSparkleAccum=0
    steal.onUpdate=onUpdate

    clearTransientProps()
    thief.catOnForeground=true
    thief.foregroundTimer=0
    thief.uncoveredTimer=0
    thief.squashX=0.90
    thief.squashY=1.14
    spawnParticle({kind:'alert',x:thief.x,y:thief.y-88*u,vx:0,vy:-18,maxLife:0.55,size:10.5,rot:0,vrot:0})
    enterState(thief,'steal-approach',0)
    return true
  }

  const isUserBusy=()=>userBusyHeld||userBusyTimer>0

  const setUserBusy=(busy:boolean)=>{
    userBusyHeld=busy
    if(busy)userBusyTimer=Math.max(userBusyTimer,1.15)
  }

  const react=(cat:CatAgent,kind:CatReactionKind,duration:number,lookAtCat?:CatId)=>{
    cat.reaction={kind,startedAt:time,duration,lookAtCat}
  }

  const greetOnFocus=()=>{
    if(isPrelude||isUserBusy()||anyCatDragging()||heldItem||steal.active||pourTimer>0)return
    const awake=cats.find(c=>isCatAwakeIdle(c)&&!c.holdPetActive&&!c.chaseActive&&c.state!=='belly-roll')
    if(awake){
      react(awake,'greeting',1.15)
      return
    }
    const resting=cats.find(isRestingState)
    if(resting)react(resting,'sleepy-greeting',0.55)
  }

  const isSpotBlocked=(x:number,y:number,cat:CatAgent)=>{
    const u=catU(cat)
    const boxRect:SiameseRect={x:x-48*u,y:y-82*u,width:96*u,height:78*u}
    return computeRectCoverage(boxRect,layout.occluders)>0.08||computeRectCoverage(boxRect,layout.mediaRects)>0.02
  }

  const stepBoxPlay=(dt:number,windowFocused:boolean)=>{
    const cat=boxOccupant()
    if(!cat){
      resetBoxPlay()
      return
    }
    const rim=getBoxRim(box,0.78*baseScale())
    if(!windowFocused||overProtectedMedia(rim.x,rim.y)){
      resetBoxPlay()
      return
    }
    if(boxPeek&&time-boxPeek.startedAt>=BOX_PEEK_DURATION)boxPeek=null
    if(boxPaw&&time-boxPaw.startedAt>=BOX_PAW_DURATION)boxPaw=null
    if(isUserBusy()||heldItem||anyCatDragging()){
      boxPaw=null
      boxRimDwell=0
      return
    }
    const atRim=pointer.inside&&!pointer.overUi&&!overProtectedMedia(pointer.x,pointer.y)&&
      Math.abs(pointer.x-rim.x)<=rim.halfWidth&&Math.abs(pointer.y-rim.y)<=10*rim.unit
    if(!atRim){
      boxRimDwell=0
      return
    }
    if(boxRimDwell<0||boxPaw||(boxPeek?time-boxPeek.startedAt<0.63:isNight()&&cat.stateTimer>1.8))return
    boxRimDwell+=dt
    if(boxRimDwell<0.36)return
    boxPaw={startedAt:time,side:pointer.x<rim.x?-1:1}
    boxRimDwell=-1
    cat.stateDuration=Math.max(cat.stateDuration,cat.stateTimer+BOX_PAW_DURATION+0.12)
  }

  const stepYarnOffer=(dt:number,windowFocused:boolean)=>{
    if(yarnAim.active){
      yarnAim.holdTime+=dt
      yarnResumeDelay=0
      return
    }
    const activeGame=yarn.phase==='rolling'||yarn.phase==='idle'
    const attentionShifted=!windowFocused||isUserBusy()
    yarnResumeDelay=activeGame?(attentionShifted?0.45:Math.max(0,yarnResumeDelay-dt)):0
    const interrupted=anyCatDragging()||anyCatChasing()||heldItem!==null||steal.active||pourTimer>0||foodLevel>0.02
    if(yarnOffer){
      const {catId,fromX,toX}=yarnOffer
      const cat=cats[catId]
      if(interrupted||!canRespondToUserItem(cat)||isSpotBlocked(yarn.x,yarn.y+10*baseScale(),cat)||isSpotBlocked(toX,yarn.y+10*baseScale(),cat)){
        endYarnOffer()
        yarn.phase='none'
        yarn.trailX.length=0
        yarn.trailY.length=0
        return
      }
      if(yarnResumeDelay>0)return
      yarn.timer+=dt
      const progress=clamp(yarn.timer/0.65,0,1)
      const x=lerp(fromX,toX,1-(1-progress)**3)
      yarn.rot+=(x-yarn.x)/Math.max(8,yarn.radius*catU(cat))
      yarn.x=x
      if(progress===1)yarn.phase='idle'
      if(yarn.timer>=4.5){
        endYarnOffer()
        yarn.phase='rolling'
        yarn.timer=0
        enterState(cat,'yarn-chase')
      }
      return
    }
    const ginger=cats[1]
    if(attentionShifted||interrupted||!companionEnabled||!ginger||!isCatAwakeIdle(ginger)||ginger.holdPetActive||
      time<nextYarnOfferAt||inactivityTimer<5||hasActiveRandomEvent())return
    const s=baseScale()
    const b=propBounds()
    const y=clamp(ginger.y-10*s,b.minY+12,b.maxY)
    const firstDirection=ginger.x>layout.width*0.5?-1:1
    for(const direction of [firstDirection,-firstDirection]){
      const fromX=clamp(ginger.x+direction*35*s,b.minX,b.maxX)
      const toX=clamp(ginger.x+direction*126*s,b.minX,b.maxX)
      if(Math.abs(toX-fromX)<56*s)continue
      if([fromX,lerp(fromX,toX,0.5),toX].some(x=>isSpotBlocked(x,y+10*s,ginger)))continue
      if(cats.some(c=>c!==ginger&&!isCatInEntry(c)&&Math.abs(c.y-y)<64*s&&
        c.x>=Math.min(fromX,toX)-46*s&&c.x<=Math.max(fromX,toX)+46*s))continue
      yarnOffer={catId:ginger.id,fromX,toX}
      nextYarnOfferAt=time+42+Math.random()*16
      placeYarn(fromX,y,0)
      ginger.facing=direction
      enterState(ginger,'sit-calm',5.5)
      return
    }
    nextYarnOfferAt=time+5
  }

  const restBounds=()=>{
    const b=propBounds()
    const main=layout.mainRect
    const margin=40*baseScale()
    const minX=Math.max(b.minX,main?main.x+margin:margin)
    const maxX=Math.min(layout.width-margin,main?main.x+main.width-margin:layout.width-margin)
    const minY=Math.max(b.minY,lerp(layout.topbarBottom,layout.footerTop,0.55))
    const maxY=layout.footerTop-10
    return maxX>minX&&maxY>minY?{minX,maxX,minY,maxY}:null
  }

  const restSpotPoint=(spot:SiameseRestSpot|undefined)=>{
    const b=restBounds()
    return b&&spot?{x:lerp(b.minX,b.maxX,spot.x),y:lerp(b.minY,b.maxY,spot.y)}:null
  }

  const isRestSpotClear=(cat:CatAgent,x:number,y:number)=>{
    const sib=getSibling(cat)
    return !isSpotBlocked(x,y,cat)&&(!sib||Math.hypot(x-sib.x,y-sib.y)>=76*baseScale())
  }

  const preferredRestPoint=(cat:CatAgent)=>{
    const point=restSpotPoint(restSpots[cat.id])
    return point&&isRestSpotClear(cat,point.x,point.y)?point:null
  }

  const rememberRestDrop=(cat:CatAgent)=>{
    const {x,y}=cat
    const b=restBounds()
    if(!b||x<b.minX||x>b.maxX||y<b.minY||y>b.maxY||!isRestSpotClear(cat,x,y))return
    const radius=54*baseScale()
    const saved=restSpotPoint(restSpots[cat.id])
    if(saved&&Math.hypot(x-saved.x,y-saved.y)<=radius){
      delete lastRestDrops[cat.id]
      return
    }
    const previous=lastRestDrops[cat.id]
    const olderPoint=restSpotPoint(previous)
    const spot={x:(x-b.minX)/(b.maxX-b.minX),y:(y-b.minY)/(b.maxY-b.minY)}
    if(olderPoint&&previous&&Math.hypot(x-olderPoint.x,y-olderPoint.y)<=radius&&
      isRestSpotClear(cat,(x+olderPoint.x)/2,(y+olderPoint.y)/2)){
      restSpots[cat.id]={x:(spot.x+previous.x)/2,y:(spot.y+previous.y)/2}
      delete lastRestDrops[cat.id]
      options?.onRestSpotsChange?.({...restSpots})
      spawnParticle({kind:'zzz',x,y:y-82*catU(cat),vx:0,vy:-14,maxLife:1.15,size:8.5,rot:0,vrot:0})
    }else{
      lastRestDrops[cat.id]=spot
    }
  }

  const findSafeRestPoint=(cat:CatAgent)=>{
    const preferred=preferredRestPoint(cat)
    if(preferred)return preferred
    const h=homePoint(cat.id)
    const s=baseScale()
    const u=catU(cat)
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+84*s:84*s
    const minX=Math.min(sbRight,layout.width-120)
    const maxX=Math.max(minX+24,layout.width-72*s)
    const fTop=layout.footerTop>0?layout.footerTop:layout.height-28
    const baseY=clamp(fTop-Math.round(30*s),150,layout.height-18)
    const midLowY=clamp(fTop-Math.round(118*s),Math.max(layout.topbarBottom+180*s,220),baseY)
    // Only keep mid-lower & bottom open-space candidates; never crowd into top-right window light spot
    const candidates:{x:number;y:number}[]=[
      h,
      {x:clamp(layout.width-92*s,minX,maxX),y:baseY},
      {x:clamp((minX+maxX)*0.5,minX,maxX),y:baseY},
      {x:clamp(minX+78*s,minX,maxX),y:baseY},
      {x:clamp(layout.width-136*s,minX,maxX),y:midLowY},
      {x:clamp((minX+maxX)*0.5,minX,maxX),y:midLowY},
    ]
    const sib=getSibling(cat)
    let best=h
    let bestScore=Infinity
    for(let i=0;i<candidates.length;i++){
      const c=candidates[i]
      const boxRect:SiameseRect={x:c.x-48*u,y:c.y-82*u,width:96*u,height:78*u}
      const mediaCov=computeRectCoverage(boxRect,layout.mediaRects)
      const occCov=computeRectCoverage(boxRect,layout.occluders)
      const sibPen=sib&&Math.hypot(c.x-sib.x,c.y-sib.y)<84*s?0.35:0
      const score=mediaCov*10+occCov*4+sibPen+i*0.03
      if(score<bestScore){bestScore=score;best=c}
      if(score<0.04)break
    }
    return best
  }

  const startNap=(cat:CatAgent)=>{
    const preferred=preferredRestPoint(cat)
    const rest=preferred??(restSpots[cat.id]?findSafeRestPoint(cat):null)
    if(rest&&Math.hypot(rest.x-cat.x,rest.y-cat.y)>20*baseScale()&&!isSpotBlocked(rest.x,rest.y,cat)){
      cat.pageTargetX=rest.x
      cat.pageTargetY=rest.y
      enterState(cat,'tired-walk')
      return
    }
    enterState(cat,'sleeping',sleepDurationForTone(cat))
  }

  const pressCat=(px:number,py:number):SiamesePetTarget|null=>{
    if(isPrelude)return null
    const target=findPetTarget(px,py)
    if(!target)return null
    const cat=cats[target.catId]
    if(isCatInEntry(cat)||cat.dragActive)return null
    pressedCatId=cat.id
    cat.pressActive=true
    if(target.area==='belly'&&cat.state==='belly-roll'){
      cat.stateDuration=Math.max(cat.stateDuration,cat.stateTimer+1.2)
    }
    cat.earFold=Math.max(cat.earFold,0.38)
    return target
  }

  const releasePressCat=()=>{
    if(pressedCatId===null)return
    const cat=cats[pressedCatId]
    pressedCatId=null
    if(cat)cat.pressActive=false
  }

  const recordCatInteraction=(cat:CatAgent):boolean=>{
    cat.interactStreak++
    cat.interactDecayTimer=24
    if(cat.interactStreak>=cat.interactLimit){
      cat.interactStreak=0
      cat.interactLimit=5+Math.floor(Math.random()*2)
      cat.exhaustedSleeping=true
      cat.returnRubPending=false
      const rest=findSafeRestPoint(cat)
      cat.pageTargetX=rest.x
      cat.pageTargetY=rest.y
      cat.squashX=1.06
      cat.squashY=0.94
      spawnParticle({kind:'zzz',x:cat.x,y:cat.y-82*catU(cat),vx:0,vy:-14,maxLife:1.15,size:9.5,rot:-0.1,vrot:0.1})
      enterState(cat,'tired-walk',0)
      return true
    }
    return false
  }

  const onPageSwitch=()=>{
    if(isPrelude||isUserBusy())return
    rememberedAnchorKinds.clear()
    offscreenLedges.clear()
    const propLedgeIds=new Set(snowLedges.filter(l=>l.tag).map(l=>l.id))
    blowAwaySeasonalFallers(f=>!propLedgeIds.has(f.ledgeId))
    clearSnowBins(true)
    const s=baseScale()
    for(const cat of cats){
      if(isCatHidden(cat)||isCatInEntry(cat)||cat.dragActive||cat.holdPetActive||cat.chaseActive)continue
      if(cat.state==='eating'||cat.state==='walk-to-bowl'||cat.state==='caged'||cat.state==='caged-escape'||cat.state==='carrier-guard'||cat.state==='box-inside'||cat.state==='tired-walk')continue
      // Gate 1: Only move if the cat's current bounding box is actually covered by new controls/media
      const curBlocked=isSpotBlocked(cat.x,cat.y,cat)
      if(!curBlocked)continue
      // Gate 2: Target spot itself must be clean (not blocked); if dense/fullscreen media leaves none, stay put calmly
      const safe=findSafeRestPoint(cat)
      if(isSpotBlocked(safe.x,safe.y,cat))continue
      const dx=safe.x-cat.x
      const dy=safe.y-cat.y
      const dist=Math.hypot(dx,dy)
      if(dist<24*s)continue
      cat.pageTargetX=safe.x
      cat.pageTargetY=safe.y
      cat.pageIsHop=Math.abs(dx)<=180*s
      cat.catOnForeground=false
      cat.facing=dx<0?-1:1
      if(cat.pageIsHop){
        cat.squashX=0.88
        cat.squashY=1.15
      }
      enterState(cat,'page-relocate',cat.pageIsHop?0.42:0)
    }
  }

  const startHoldPet=(px:number,py:number,target=findPetTarget(px,py))=>{
    inactivityTimer=0
    if(!target)return
    const cat=cats[target.catId]
    if(isCatInEntry(cat)||cat.state==='caged'||cat.state==='caged-escape')return
    if(cat.exhaustedSleeping&&cat.state==='sleeping'){
      cat.earFold=0.45
      return
    }
    if(target.area==='tail'||target.area==='belly'){
      petCat(px,py,target)
      return
    }
    if(cat.deepSleep)popSleepBubble(cat,false)
    if(cat.state==='eating'||cat.state==='walk-to-bowl'||cat.state==='box-inside')return
    holdPetCatId=cat.id
    cat.holdPetActive=true
    cat.holdPetArea=target.area
    cat.holdPetAccum=0.2
    cat.pressActive=true
    if(cat.chaseActive)cancelChase()
    startleBird()
    if(cat.state!=='hold-pet'){
      cat.resumeState=cat.sitBlend>0.5?'sit-calm':'loaf-happy'
      enterState(cat,'hold-pet',0)
      cat.squashX=1.08
      cat.squashY=0.92
      if(target.area==='forehead')react(cat,'forehead',0.68)
      if(target.area==='cheek'){
        cat.returnRubX=px
        react(cat,'cheek',0.42)
      }
      spawnPetBurst(Number.isFinite(px)?px:cat.x,Number.isFinite(py)?py:cat.y-62*baseScale()*cat.scaleMul)
    }
  }

  const endHoldPet=()=>{
    releasePressCat()
    if(holdPetCatId===null)return
    const cat=cats[holdPetCatId]
    holdPetCatId=null
    if(!cat||!cat.holdPetActive)return
    cat.holdPetActive=false
    cat.pressActive=false
    if(cat.state==='hold-pet'){
      if(recordCatInteraction(cat))return
      cat.squashX=1.06
      cat.squashY=0.94
      // Schedule signature 400ms delayed return-rub toward where the finger left!
      cat.returnRubPending=cat.holdPetArea!=='forehead'
      cat.returnRubDelay=0.40
      cat.returnRubX=pointer.x
      cat.returnRubY=pointer.y
      enterState(cat,'knead',2.6)
    }
  }

  const isDraggingCat=()=>draggedCatId!==null

  const startDragCat=(px:number,py:number,target=findPetTarget(px,py))=>{
    if(isPrelude)return false
    const catId=target?.catId??hoveredCatId
    const cat=catId===null?null:cats[catId]
    if(!cat||isCatInEntry(cat)||cat.state==='caged'||cat.state==='caged-escape')return false
    inactivityTimer=0
    if(steal.active&&steal.catId===cat.id)releaseStolenControl(false)
    if(cat.chaseActive)cancelChase()
    if(cat.holdPetActive){cat.holdPetActive=false;if(holdPetCatId===cat.id)holdPetCatId=null}
    if(cat.deepSleep)popSleepBubble(cat,false)
    if(box.phase==='occupied'&&boxOwnerId===cat.id){box.phase='fade';box.shake=4;boxOwnerId=null}
    startleBird()

    // Break any active pair interaction cleanly
    const sib=getSibling(cat)
    if(sib&&(sib.state==='pair-groomer'||sib.state==='pair-groomee'||sib.state==='pair-groom-approach'||sib.state==='pair-tag-chaser'||sib.state==='pair-tag-runner')){
      enterState(sib,'sit-calm',2.4)
    }

    const u=catU(cat)
    draggedCatId=cat.id
    cat.dragActive=true
    cat.catOnForeground=true
    cat.foregroundTimer=0
    cat.uncoveredTimer=0
    cat.dropPlayTimer=0
    cat.pendingReturnHome=false
    cat.sitBlend=1
    cat.walkBlend=0
    cat.runBlend=0
    cat.stretchBlend=0
    cat.bellyBlend=0
    cat.scratchBlend=0
    cat.groomBlend=0
    cat.kneadBlend=0
    cat.swatExtend=0
    cat.rubOffsetX=0
    cat.rubOffsetY=0
    cat.headDrop=0
    cat.headTilt=0
    cat.dragTargetX=clamp(px,46,Math.max(46,layout.width-46))
    cat.dragTargetY=clamp(py+123*u,layout.topbarBottom+132*u,Math.max(layout.topbarBottom+132*u,layout.footerTop-6))
    cat.rememberLanding=false
    cat.dragPrevX=cat.x
    cat.dragSwingAngle=0
    cat.dragSwingVel=0
    cat.squashX=0.90
    cat.squashY=1.14
    enterState(cat,'dragged',0)
    syncCursor()
    return true
  }

  const moveDragCat=(px:number,py:number)=>{
    if(draggedCatId===null)return
    const cat=cats[draggedCatId]
    if(!cat||!cat.dragActive)return
    inactivityTimer=0
    const u=catU(cat)
    cat.dragTargetX=clamp(px,46,Math.max(46,layout.width-46))
    cat.dragTargetY=clamp(py+123*u,layout.topbarBottom+132*u,Math.max(layout.topbarBottom+132*u,layout.footerTop-6))
  }

  const releaseCagedCat=(wasJailbreak:boolean)=>{
    if(carrier.occupantId===null)return
    const cat=cats[carrier.occupantId]
    carrier.occupantId=null
    carrier.trappedTime=0
    carrier.attempts=0
    carrier.doorOpen=1
    carrier.doorHoldTimer=wasJailbreak?1.45:1.15
    carrier.shake=wasJailbreak?8.5:5.0
    const s=baseScale()
    const u=catU(cat)
    const cPos=carrierPosition()
    const bowl=bowlPosition()
    const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+84*s:136*s
    const exitX=clamp(bowl?bowl.x+64*s:(cPos?cPos.x+108*s:sbRight),sbRight,Math.max(sbRight,layout.width-80))
    const exitY=cPos?cPos.y:homePoint(cat.id).y
    cat.x=exitX
    cat.y=exitY
    cat.facing=1
    cat.catOnForeground=false
    cat.jumpOffsetY=wasJailbreak?34*u:24*u
    cat.squashX=0.86
    cat.squashY=1.18
    cat.startleFluff=wasJailbreak?0.75:0.25
    cat.dropPlayTimer=8.0+Math.random()*3.0
    cat.pendingReturnHome=true

    spawnPetBurst(exitX,exitY-44*u)
    if(wasJailbreak){
      spawnParticle({kind:'alert',x:exitX,y:exitY-92*u,vx:10,vy:-22,maxLife:0.7,size:12,rot:0.1,vrot:0})
      const dashX=clamp(exitX+130*s,sbRight,Math.max(sbRight,layout.width-96))
      const dashMinY=Math.max(layout.topbarBottom+110*u,140)
      const dashY=clamp(exitY-58*s,dashMinY,Math.max(dashMinY,layout.footerTop-20))
      cat.strollTargetX=dashX
      cat.strollTargetY=dashY
      enterState(cat,'stroll',0)
    }else{
      enterState(cat,'sit-meow',1.8)
    }

    // Celebrate with the loyal sibling who waited outside the carrier!
    const sib=getSibling(cat)
    if(sib&&sib.state==='carrier-guard'){
      sib.jumpOffsetY=20*catU(sib)
      sib.squashX=0.90
      sib.squashY=1.14
      spawnParticle({kind:'heart',x:sib.x,y:sib.y-72*catU(sib),vx:0,vy:-24,maxLife:1.2,size:9.5,rot:0,vrot:0.4})
      enterState(sib,'loaf-happy',3.2)
    }
    syncCursor()
  }

  const clickCarrier=()=>{
    inactivityTimer=0
    shakePropLedge('carrier',0.58)
    if(carrier.occupantId!==null){
      releaseCagedCat(false)
    }else{
      // Gentle playful door peek/shake if clicked while empty
      carrier.shake=3.2
      carrier.doorOpen=0.45
      carrier.doorHoldTimer=0.45
    }
  }

  const endDragCat=(commit=false)=>{
    if(draggedCatId===null)return
    const cat=cats[draggedCatId]
    draggedCatId=null
    if(!cat||!cat.dragActive)return
    cat.dragActive=false
    const s=baseScale()
    const u=catU(cat)
    const uBase=0.78*s
    const home=homePoint(cat.id)
    const feed=feedTarget(cat.id)
    const bowl=bowlPosition()
    const cPos=carrierPosition()
    const hasFood=foodLevel>0.02||pourTimer>0

    // Check drop into space-capsule cat carrier (holds at most 1 cat!)
    if(commit&&cPos&&Math.hypot(cat.x-cPos.x,(cat.y-36*u)-(cPos.y-44*uBase))<=86*s){
      if(carrier.occupantId===null){
        carrier.occupantId=cat.id
        carrier.trappedTime=0
        carrier.attempts=0
        carrier.nextAttemptAt=13+Math.random()*6
        carrier.targetBreakoutAttempt=2+Math.floor(Math.random()*3) // 2, 3, or 4!
        carrier.tearAccum=0
        carrier.guardHeartAccum=0
        carrier.shake=6.5
        carrier.doorOpen=0.68
        carrier.doorHoldTimer=0
        cat.x=cPos.x
        cat.y=cPos.y-11*uBase
        cat.facing=-1
        cat.catOnForeground=false
        cat.jumpOffsetY=0
        cat.dragSwingAngle=0
        cat.dropPlayTimer=0
        cat.pendingReturnHome=false
        cat.squashX=1.12
        cat.squashY=0.88
        spawnParticle({kind:'sparkle',x:cPos.x,y:cPos.y-48*uBase,vx:0,vy:-18,maxLife:0.55,size:7.5,rot:0.2,vrot:1.6})
        enterState(cat,'caged',0)
        // Summon sibling to stay loyally beside the carrier!
        const sib=getSibling(cat)
        if(sib&&!isCatInEntry(sib)&&!sib.dragActive&&sib.state!=='eating'&&sib.state!=='walk-to-bowl'){
          enterState(sib,'carrier-guard',0)
        }
        syncCursor()
        return
      }
      // Carrier already occupied -> rattle "full" and land cat safely beside carrier
      carrier.shake=5.2
      spawnParticle({kind:'alert',x:cPos.x,y:cPos.y-92*uBase,vx:0,vy:-16,maxLife:0.55,size:11,rot:0,vrot:0})
      const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+84*s:136*s
      const minBounceY=Math.max(layout.topbarBottom+104*u,138)
      cat.fallTargetX=clamp(bowl?bowl.x+72*s:sbRight+40*s,sbRight,Math.max(sbRight,layout.width-80))
      cat.fallTargetY=clamp(cPos.y-20*s,minBounceY,Math.max(minBounceY,layout.footerTop-10))
      cat.fallVy=45
      enterState(cat,'drag-fall',0)
      syncCursor()
      return
    }

    if(hasFood&&bowl&&Math.hypot(cat.x-bowl.x-60*s,cat.y-bowl.y)<=115*s){
      cat.fallTargetX=feed.x
      cat.fallTargetY=feed.y
    }else{
      // Allow landing anywhere on the full 2D layout plane (including sidebar), avoiding only window edges & protected media
      const minSafeX=Math.max(24,Math.min(58*s,layout.width-90))
      const maxSafeX=Math.max(minSafeX+20,layout.width-66*s)
      const minSafeY=Math.max(layout.topbarBottom+104*u,138)
      const maxSafeY=Math.max(minSafeY,layout.footerTop-10)
      let safeX=clamp(cat.x,minSafeX,maxSafeX)
      let safeY=clamp(cat.y,minSafeY,maxSafeY)
      const testBox:SiameseRect={x:safeX-46*u,y:safeY-76*u,width:92*u,height:72*u}
      if(computeRectCoverage(testBox,layout.mediaRects)>0){
        safeX=home.x
        safeY=home.y
      }else if(commit&&!hasFood){
        cat.rememberLanding=true
      }
      cat.fallTargetX=safeX
      cat.fallTargetY=safeY
    }

    cat.fallVy=45
    enterState(cat,'drag-fall',0)
    syncCursor()
  }

  const isDraggingItem=()=>heldItem!==null

  const comfortCagedCat=(kind:'fish'|'treat'|'catnip')=>{
    if(carrier.occupantId===null)return false
    const cPos=carrierPosition()
    if(!cPos)return false
    const uBase=0.78*baseScale()
    carrier.comfortTimer=kind==='fish'?5.5:6.8
    carrier.nextAttemptAt=Math.max(carrier.nextAttemptAt,carrier.trappedTime+10.5)
    carrier.shake=3.4
    carrier.doorOpen=0.45
    carrier.doorHoldTimer=0.48
    for(let i=0;i<4;i++){
      spawnParticle({
        kind:i%2===0?'heart':(kind==='fish'?'crumb':'sparkle'),
        x:cPos.x+(Math.random()-0.5)*34*uBase,
        y:cPos.y-54*uBase-Math.random()*14*uBase,
        vx:(Math.random()-0.5)*26,
        vy:-24-Math.random()*18,
        maxLife:1.1+Math.random()*0.35,
        size:i%2===0?9.5:6.5,
        rot:(Math.random()-0.5)*0.3,
        vrot:0.6,
      })
    }
    return true
  }

  const holdItem=(kind:PerchedItemKind,px:number,py:number,accessorySource?:CatId)=>{
    hoveredItemId=null
    inactivityTimer=0
    if(anyCatChasing())cancelChase()
    heldItem={
      kind,
      accessorySource,
      x:px,
      y:py,
      prevX:px,
      prevY:py,
      vx:0,
      vy:0,
      swingAngle:0,
      swingVel:0,
      progress:1,
      lickAccum:0,
      swatCooldown:0,
      treatLickers:kind==='treat'?new Set<CatId>():undefined,
    }
    syncCursor()
  }

  const startDragWornAccessory=({catId,kind}:SiameseWornAccessory,px:number,py:number):boolean=>{
    const cat=cats[catId]
    if(isPrelude||heldItem!==null||anyCatDragging()||isCatHidden(cat)||isCatInEntry(cat)||cat.outfit[getAccessorySlot(kind)]!==kind)return false
    holdItem(kind,px,py,catId)
    return true
  }

  const startDragItem=(px:number,py:number):boolean=>{
    const hitIdx=findPerchedItemIndex(px,py)
    if(hitIdx<0)return false
    const item=perchedItems.splice(hitIdx,1)[0]
    if(item.anchorId>0)rememberedAnchorKinds.delete(item.anchorId)
    holdItem(item.kind,px,py)
    startleBird()
    spawnParticle({kind:'pop',x:item.x,y:item.y,vx:0,vy:0,maxLife:0.42,size:9,rot:0.2,vrot:0})
    spawnParticle({kind:'sparkle',x:item.x,y:item.y-8,vx:(Math.random()-0.5)*18,vy:-18,maxLife:0.55,size:6.5,rot:0.3,vrot:1.6})
    itemRespawnTimer=Math.min(itemRespawnTimer,14+Math.random()*6)

    // Immediately alert awake idle (and carrier-guarding) cats when pulling out a cat treat or feather wand!
    if(item.kind==='treat'||item.kind==='wand'){
      const targetState:CatState=item.kind==='treat'?'treat-follow':'wand-play'
      for(const c of cats){
        if(canRespondToUserItem(c)){
          spawnParticle({kind:'sparkle',x:c.x,y:c.y-82*catU(c),vx:0,vy:-18,maxLife:0.55,size:7,rot:0.2,vrot:1.6})
          enterState(c,targetState,0)
        }
      }
    }
    return true
  }

  const moveDragItem=(px:number,py:number)=>{
    if(!heldItem)return
    inactivityTimer=0
    const fullPlane=heldItem.accessorySource!==undefined||heldItem.kind==='bellball'
    heldItem.x=fullPlane?clamp(px,18,Math.max(18,layout.width-18)):clamp(px,22,Math.max(22,layout.width-22))
    heldItem.y=fullPlane
      ?clamp(py,18,Math.max(18,layout.height-18))
      :clamp(py,layout.topbarBottom+10,Math.max(layout.topbarBottom+10,layout.footerTop-8))
  }

  const findNearestFreeCat=(px:number,py:number,maxDist:number):CatAgent|null=>{
    let best:CatAgent|null=null
    let bestD=maxDist
    for(const c of cats){
      if(isCatHidden(c)||isCatInEntry(c)||c.dragActive||c.state==='caged'||c.state==='caged-escape')continue
      const d=Math.hypot(px-c.x,py-(c.y-36*catU(c)))
      if(d<=bestD){bestD=d;best=c}
    }
    return best
  }

  const endDragItem=(commit=true)=>{
    if(!heldItem)return
    const item=heldItem
    heldItem=null
    if(!commit){
      syncCursor()
      return
    }
    const s=baseScale()
    const uBase=0.78*s
    const cPos=carrierPosition()
    const nearCarrier=Boolean(
      cPos&&carrier.occupantId!==null&&
      Math.hypot(item.x-cPos.x,item.y-(cPos.y-44*uBase))<=92*s,
    )
    const minDropY=Math.max(layout.topbarBottom+78,128)
    const maxDropY=Math.max(minDropY,layout.footerTop-14)
    const dropX=clamp(item.x,44,Math.max(44,layout.width-44))
    const dropY=clamp(item.y,minDropY,maxDropY)

    if(item.kind==='fish'){
      if(nearCarrier){
        comfortCagedCat('fish')
      }else{
        const directCat=findNearestFreeCat(item.x,item.y,84*s)
        if(directCat&&directCat.state!=='eating'&&directCat.state!=='walk-to-bowl'){
          if(directCat.deepSleep)popSleepBubble(directCat,false)
          if(directCat.state==='box-inside'){box.phase='fade';boxOwnerId=null}
          const cu=catU(directCat)
          fish.phase='landed'
          fish.x=clamp(directCat.x+directCat.facing*28*cu,40,Math.max(40,layout.width-40))
          fish.y=directCat.y-4
          fish.groundY=directCat.y-4
          fish.rot=0.05
          fish.squash=0.76
          fish.timer=0
          fish.bites=0
          directCat.squashX=1.08
          directCat.squashY=0.92
          spawnPetBurst(directCat.x,directCat.y-52*cu)
          enterState(directCat,'fish-eat',2.6)
        }else{
          // Drop fish on the 2D plane -> BOTH awake cats race to eat it!
          fish.phase='landed'
          fish.x=dropX
          fish.y=dropY
          fish.groundY=dropY
          fish.rot=0.05
          fish.squash=0.72
          fish.timer=0
          fish.bites=0
          spawnParticle({kind:'sparkle',x:dropX,y:dropY-10,vx:0,vy:-18,maxLife:0.55,size:7.5,rot:0.2,vrot:1.8})
          for(const c of cats){
            if(canRespondToUserItem(c)){
              enterState(c,'fish-approach',0)
            }
          }
        }
      }
    }else if(item.kind==='treat'){
      if(nearCarrier){
        comfortCagedCat('treat')
        for(const c of cats){
          if(c.state==='treat-follow')enterState(c,'loaf-happy',2.4)
        }
      }else if(item.progress>0.14){
        groundItem={kind:'treat',x:dropX,y:dropY,progress:item.progress,timer:0}
        spawnParticle({kind:'sparkle',x:dropX,y:dropY-8,vx:0,vy:-16,maxLife:0.5,size:6.5,rot:0.2,vrot:1.6})
        for(const c of cats){
          if(c.state==='treat-follow'||canRespondToUserItem(c)){
            enterState(c,'treat-follow',0)
          }
        }
      }else{
        for(const c of cats){
          if(c.state==='treat-follow')enterState(c,'knead',2.8)
        }
      }
    }else if(item.kind==='wand'){
      spawnParticle({kind:'sparkle',x:item.x,y:item.y,vx:0,vy:-16,maxLife:0.5,size:7,rot:0.2,vrot:1.6})
      for(const c of cats){
        if(c.state==='wand-play')enterState(c,'loaf-happy',2.8)
      }
    }else if(item.kind==='catnip'){
      if(nearCarrier){
        comfortCagedCat('catnip')
      }else{
        const directCat=findNearestFreeCat(item.x,item.y,88*s)
        if(directCat&&directCat.state!=='eating'&&directCat.state!=='walk-to-bowl'){
          if(directCat.deepSleep)popSleepBubble(directCat,false)
          if(directCat.state==='box-inside'){box.phase='fade';boxOwnerId=null}
          directCat.squashX=1.10
          directCat.squashY=0.90
          spawnPetBurst(directCat.x,directCat.y-46*catU(directCat))
          enterState(directCat,'catnip-bliss',4.8)
        }else{
          groundItem={kind:'catnip',x:dropX,y:dropY,progress:1,timer:0}
          spawnParticle({kind:'sparkle',x:dropX,y:dropY-8,vx:0,vy:-16,maxLife:0.55,size:7,rot:0.2,vrot:1.8})
          const sniffer=closestItemResponderTo(dropX,dropY)
          if(sniffer)enterState(sniffer,'treat-follow',0)
        }
      }
    }else if(item.kind==='bellball'){
      // Flick-launch the jingle yarn ball across the entire window plane (including sidebar, topbar & footer!)
      endYarnOffer()
      yarnResumeDelay=0
      yarn.phase='rolling'
      yarn.x=clamp(item.x,22,Math.max(22,layout.width-22))
      yarn.y=clamp(item.y,22,Math.max(22,layout.height-22))
      const rawVx=item.vx*0.72
      const rawVy=item.vy*0.65
      const hasDragVel=Math.hypot(rawVx,rawVy)>45
      yarn.vx=hasDragVel?clamp(rawVx,-340,340):(dropX>layout.width*0.5?-215:215)
      yarn.vy=hasDragVel?clamp(rawVy,-280,280):0
      yarn.rot=0
      yarn.radius=14
      yarn.timer=0
      yarn.bats=0
      yarn.trailX.length=0
      yarn.trailY.length=0
      yarnLastBatter=null
      for(let i=0;i<3;i++){
        spawnParticle({
          kind:'sparkle',x:yarn.x+(Math.random()-0.5)*16,y:yarn.y-8,
          vx:(Math.random()-0.5)*36,vy:-20-Math.random()*16,maxLife:0.55,size:7,rot:0.2,vrot:2.0,
        })
      }
      const chaser=closestItemResponderTo(yarn.x,yarn.y)
      if(chaser)enterState(chaser,'yarn-chase',0)
    }else if(isAccessoryKind(item.kind)){
      const sourceCat=item.accessorySource===undefined?null:cats[item.accessorySource]
      const hitAccessory=sourceCat?findWornAccessoryAt(item.x,item.y,false):null
      const freeTarget=sourceCat?hitTestCat(item.x,item.y):findNearestFreeCat(item.x,item.y,94*s)
      const targetCat=(hitAccessory?cats[hitAccessory.catId]:freeTarget)
        ??(nearCarrier&&carrier.occupantId!==null?cats[carrier.occupantId]:null)
      if(sourceCat){
        const slot=getAccessorySlot(item.kind)
        if(overProtectedMedia(item.x,item.y)||targetCat===sourceCat||
          targetCat?.outfit[slot]===item.kind||sourceCat.outfit[slot]!==item.kind){
          syncCursor()
          return
        }
        sourceCat.outfit=equipCatAccessory(sourceCat.outfit,item.kind).next
        if(targetCat&&isCatAwakeIdle(sourceCat))react(sourceCat,'watch-outfit',1.0,targetCat.id)
      }
      if(targetCat){
        const {next,action}=equipCatAccessory(targetCat.outfit,item.kind)
        targetCat.outfit=next
        const cu=catU(targetCat)
        targetCat.squashX=0.90
        targetCat.squashY=1.12
        if(action==='removed'){
          spawnParticle({kind:'pop',x:targetCat.x,y:targetCat.y-58*cu,vx:0,vy:-10,maxLife:0.48,size:10,rot:0.2,vrot:0})
          spawnParticle({kind:'sparkle',x:targetCat.x,y:targetCat.y-66*cu,vx:0,vy:-18,maxLife:0.6,size:7.5,rot:0.3,vrot:1.6})
        }else{
          spawnPetBurst(targetCat.x,targetCat.y-56*cu)
          if(targetCat.state==='caged'){
            carrier.comfortTimer=Math.max(carrier.comfortTimer,4.8)
            carrier.shake=2.8
          }else if(canRespondToUserItem(targetCat)&&!targetCat.exhaustedSleeping){
            enterState(targetCat,item.kind==='hat-crown'&&targetCat.breed==='siamese'?'sit-calm':'sit-meow',1.35)
            react(targetCat,item.kind,item.kind==='hat-crown'?1.35:1.05)
          }
        }
      }else{
        spawnParticle({kind:'pop',x:item.x,y:item.y,vx:0,vy:-8,maxLife:0.42,size:9,rot:0.2,vrot:0})
        itemRespawnTimer=Math.min(itemRespawnTimer,7+Math.random()*4)
      }
      if(sourceCat||targetCat){
        options?.onOutfitsChange?.({
          0:cats[0].outfit,
          1:cats[1]?.outfit??createEmptyOutfit(),
        })
      }
    }
    syncCursor()
  }

  const isCompanionEnabled=()=>companionEnabled

  const toggleCompanion=()=>{
    if(isPrelude||cats.length<2)return companionEnabled
    inactivityTimer=0
    sharedYawn=null
    const s=baseScale()
    const uBase=0.78*s
    const bell=bellPosition()
    summonBell.vel=companionEnabled?-13.5:14.5
    if(bell){
      for(let i=0;i<3;i++){
        spawnParticle({
          kind:i===0?'purr':'sparkle',
          x:bell.x+(Math.random()-0.5)*24*uBase,
          y:bell.y+(Math.random()-0.5)*14*uBase,
          vx:(Math.random()-0.5)*28,
          vy:-20-Math.random()*14,
          maxLife:0.75,
          size:i===0?10:6.5,
          rot:(Math.random()-0.5)*0.3,
          vrot:1.4,
        })
      }
    }

    const c0=cats[0]
    const c1=cats[1]
    if(!companionEnabled){
      // 1 -> 2: Summon ginger kitten from right edge!
      companionEnabled=true
      const h1=homePoint(1)
      const u1=catU(c1)
      c1.x=layout.width+84*u1
      c1.y=h1.y
      c1.facing=-1
      c1.facingScale=1
      c1.catOnForeground=false
      c1.dragActive=false
      c1.chaseActive=false
      c1.holdPetActive=false
      c1.deepSleep=false
      c1.sleepBubbleRadius=0
      c1.jumpOffsetY=0
      c1.entryRunStartDist=Math.max(140,c1.x-h1.x)
      enterState(c1,'entry-peek',1.12)
      if(isCatAwakeIdle(c0)&&!c0.dragActive&&!c0.holdPetActive){
        c0.facing=1
        c0.squashX=0.94
        c0.squashY=1.08
        spawnParticle({kind:'sparkle',x:c0.x+16*catU(c0),y:c0.y-84*catU(c0),vx:8,vy:-18,maxLife:0.65,size:7.5,rot:0.2,vrot:1.6})
      }
    }else{
      // 2 -> 1: Gently dismiss ginger kitten off the right edge!
      companionEnabled=false
      if(draggedCatId===1){draggedCatId=null;c1.dragActive=false}
      if(holdPetCatId===1){holdPetCatId=null;c1.holdPetActive=false}
      if(steal.active&&steal.catId===1)releaseStolenControl(true)
      if(box.phase==='occupied'&&boxOwnerId===1){box.phase='fade';box.shake=4;boxOwnerId=null}
      if(c1.deepSleep)popSleepBubble(c1,false)
      if(c1.chaseActive){c1.chaseActive=false;c1.nearCatTimer=0}
      if(carrier.occupantId===1){
        const cPos=carrierPosition()
        carrier.occupantId=null
        carrier.trappedTime=0
        carrier.attempts=0
        carrier.comfortTimer=0
        carrier.doorOpen=1
        carrier.doorHoldTimer=1.0
        carrier.shake=4.2
        if(cPos){
          c1.x=clamp(cPos.x+92*s,64,Math.max(64,layout.width-80))
          c1.y=cPos.y
        }
      }
      // Cleanly detach Siamese from any pair interaction with ginger kitten
      if(
        c0.state==='pair-groomer'||c0.state==='pair-groomee'||c0.state==='pair-groom-approach'||
        c0.state==='pair-cuddle-approach'||c0.state==='pair-tag-runner'||c0.state==='pair-tag-chaser'||
        c0.state==='sibling-watch'||c0.state==='box-watch'||c0.state==='carrier-guard'
      ){
        enterState(c0,'sit-calm',2.4)
      }
      if(isCatHidden(c1)){
        c1.state='companion-off'
        c1.x=layout.width+92*catU(c1)
      }else{
        c1.catOnForeground=false
        c1.dropPlayTimer=0
        c1.pendingReturnHome=false
        c1.facing=-1
        c1.squashX=1.08
        c1.squashY=0.92
        spawnParticle({kind:'heart',x:c1.x,y:c1.y-68*catU(c1),vx:0,vy:-22,maxLife:1.15,size:9.5,rot:0,vrot:0.4})
        enterState(c1,'exit-run',0.48)
      }
    }
    syncCursor()
    return companionEnabled
  }

  const computeYarnAimPreview=():YarnAimPreview|null=>{
    if(!yarnAim.active||yarn.phase==='none')return null
    const u=0.78*baseScale()
    const preview:YarnAimPreview={
      active:true,
      holdTime:yarnAim.holdTime,
      dirX:yarnAim.dirX,
      dirY:yarnAim.dirY,
      power:yarnAim.power,
      length:yarnAim.length,
    }
    // Ray-cast against full window bounce bounds for bank-shot preview hint at medium-high power
    if(yarnAim.power>0.32){
      const minX=24
      const maxX=Math.max(24,layout.width-24)
      const minY=24
      const maxY=Math.max(24,layout.height-24)
      const maxLook=lerp(130,300,yarnAim.power)*u
      let bestT=maxLook
      let hitX=false
      let hitY=false
      if(Math.abs(yarnAim.dirX)>0.02){
        const edgeX=yarnAim.dirX>0?maxX:minX
        const tx=(edgeX-yarn.x)/yarnAim.dirX
        if(tx>12&&tx<bestT){bestT=tx;hitX=true;hitY=false}
      }
      if(Math.abs(yarnAim.dirY)>0.02){
        const edgeY=yarnAim.dirY>0?maxY:minY
        const ty=(edgeY-yarn.y)/yarnAim.dirY
        if(ty>12&&ty<bestT){bestT=ty;hitX=false;hitY=true}
      }
      if(hitX||hitY){
        preview.bounceX=clamp(yarn.x+yarnAim.dirX*bestT,minX,maxX)
        preview.bounceY=clamp(yarn.y+yarnAim.dirY*bestT,minY,maxY)
        preview.bounceDirX=hitX?-yarnAim.dirX:yarnAim.dirX
        preview.bounceDirY=hitY?-yarnAim.dirY:yarnAim.dirY
      }
    }
    return preview
  }

  const startAimYarn=(px:number,py:number):boolean=>{
    if(yarn.phase==='none'||yarn.phase==='exit'||isPrelude)return false
    const u=0.78*baseScale()
    if(Math.hypot(px-yarn.x,py-yarn.y)>yarn.radius*u+20)return false
    inactivityTimer=0
    const host=endYarnOffer()
    yarnResumeDelay=0
    yarn.phase='idle'
    yarn.vx=0
    yarn.vy=0
    yarn.timer=0
    yarnAim.active=true
    yarnAim.holdTime=0
    yarnAim.pointerX=px
    yarnAim.pointerY=py
    yarnAim.maxPull=0
    yarnAim.dirX=1
    yarnAim.dirY=0
    yarnAim.power=0
    yarnAim.length=0
    yarnAim.offerHostId=host?host.id:null
    spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y-10*u,vx:0,vy:-16,maxLife:0.42,size:5.5,rot:0.2,vrot:1.6})
    syncCursor()
    return true
  }

  const moveAimYarn=(px:number,py:number)=>{
    if(!yarnAim.active||yarn.phase==='none')return
    inactivityTimer=0
    const s=baseScale()
    const u=0.78*s
    yarnAim.pointerX=px
    yarnAim.pointerY=py
    const dx=px-yarn.x
    const dy=py-yarn.y
    const dist=Math.hypot(dx,dy)
    if(dist>yarnAim.maxPull)yarnAim.maxPull=dist
    const minPull=14*s
    const maxRange=168*s
    if(dist>=minPull){
      yarnAim.dirX=dx/dist
      yarnAim.dirY=dy/dist
      yarnAim.power=clamp((dist-minPull)/(maxRange-minPull),0.08,1)
      yarnAim.length=lerp(36*u,148*u,Math.pow(yarnAim.power,0.85))
    }else{
      yarnAim.power=0
      yarnAim.length=0
    }
  }

  const endAimYarn=(commit=true)=>{
    if(!yarnAim.active)return
    const s=baseScale()
    const u=0.78*s
    const {power,dirX,dirY,maxPull,holdTime,pointerX,pointerY,offerHostId}=yarnAim
    yarnAim.active=false
    yarnAim.power=0
    yarnAim.length=0
    yarnAim.offerHostId=null
    if(!commit||yarn.phase==='none'){
      if(yarn.phase!=='none'){
        yarn.phase='idle'
        yarn.timer=0
      }
      syncCursor()
      return
    }
    if(power>0.01){
      const launchSpeed=lerp(205,560,Math.pow(power,0.9))
      yarn.vx=dirX*launchSpeed
      yarn.vy=dirY*launchSpeed
      yarn.phase='rolling'
      yarn.timer=0
      yarn.bats=0
      yarnLastBatter=null
      yarn.trailX=[yarn.x]
      yarn.trailY=[yarn.y]
      const burstCount=2+Math.round(power*3)
      for(let i=0;i<burstCount;i++){
        const spread=(Math.random()-0.5)*0.85
        const ang=Math.atan2(-dirY,-dirX)+spread
        const spd=24+Math.random()*36*(0.5+power*0.6)
        spawnParticle({
          kind:i===0?'paw':'sparkle',
          x:yarn.x-dirX*yarn.radius*u*0.6,
          y:yarn.y-dirY*yarn.radius*u*0.6,
          vx:Math.cos(ang)*spd,
          vy:Math.sin(ang)*spd-8,
          maxLife:0.45+Math.random()*0.25,
          size:i===0?5.2:(5.5+power*2.5),
          rot:Math.atan2(dirY,dirX),
          vrot:i===0?0:2.0,
        })
      }
      const offerCat=offerHostId!==null?cats[offerHostId]:null
      const player=(offerCat&&canRespondToUserItem(offerCat)?offerCat:null)
        ??closestItemResponderTo(yarn.x,yarn.y)
        ??closestIdleCatTo(yarn.x,yarn.y)
      if(player&&player.state!=='eating'&&player.state!=='walk-to-bowl'&&player.state!=='yarn-chase'&&!isCatInEntry(player)){
        enterState(player,'yarn-chase',0)
      }
    }else if(maxPull<14*s&&holdTime<0.35){
      // Quick tap fallback: playful nudge just like before
      interactProp('yarn',pointerX,pointerY)
    }else{
      // User pulled out then returned to center to cancel cleanly
      yarn.phase='idle'
      yarn.timer=0
    }
    syncCursor()
  }

  const isAimingYarn=()=>yarnAim.active

  const interactProp=(target:Exclude<SiameseHitTarget,'cat'|'bowl'|'carrier'|'bell'|'item'|null>,px:number,py:number)=>{
    inactivityTimer=0
    const u=0.78*baseScale()
    const responder=closestItemResponderTo(px,py)??closestIdleCatTo(px,py)??cats[0]
    if(target==='yarn'&&yarn.phase!=='none'){
      const host=endYarnOffer()
      const player=host&&canRespondToUserItem(host)?host:responder
      const dir=host?(host.x>=yarn.x?1:-1):(px>=yarn.x?-1:1)
      yarn.vx=dir*(210+Math.random()*55)
      yarn.vy=(Math.random()-0.5)*42
      yarn.phase='rolling'
      yarn.bats=Math.max(0,yarn.bats-1)
      yarn.timer=0
      yarnLastBatter=null
      spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y-12*u,vx:dir*24,vy:-22,maxLife:0.55,size:7,rot:0.2,vrot:2.0})
      if(player&&player.state!=='eating'&&player.state!=='walk-to-bowl'&&player.state!=='yarn-chase'&&!isCatInEntry(player)){
        enterState(player,'yarn-chase',0)
      }
    }else if(target==='box'&&(box.phase==='idle'||box.phase==='occupied')){
      if(overProtectedMedia(px,py))return
      const owner=boxOccupant()
      if(owner){
        if(boxPeek&&time-boxPeek.startedAt<BOX_PEEK_DURATION)return
        const rim=getBoxRim(box,u)
        boxPeek={startedAt:time,side:px<rim.x?1:-1}
        boxPaw=null
        boxRimDwell=0
        box.shake=5.2
        owner.stateDuration=Math.max(owner.stateDuration,owner.stateTimer+BOX_PEEK_DURATION+0.58)
      }else{
        box.shake=6.5
        spawnParticle({kind:'sparkle',x:box.x,y:box.y-58*u,vx:(Math.random()-0.5)*18,vy:-22,maxLife:0.65,size:7.5,rot:0.2,vrot:1.6})
        if(responder&&canRespondToUserItem(responder)){
          boxOwnerId=responder.id
          enterState(responder,'box-approach',0)
        }
      }
    }else if(target==='fish'&&fish.phase==='landed'){
      fish.squash=0.75
      spawnParticle({kind:'sparkle',x:fish.x,y:fish.y-14*u,vx:0,vy:-20,maxLife:0.55,size:7,rot:0.2,vrot:1.6})
      if(responder&&canRespondToUserItem(responder))enterState(responder,'fish-approach',0)
    }else if(target==='butterfly'&&butterfly.phase==='flutter'){
      butterfly.vx=(px>=butterfly.x?-1:1)*165
      butterfly.vy=-145
      butterfly.phase='flee'
      butterfly.facing=butterfly.vx>=0?1:-1
      spawnParticle({kind:'sparkle',x:px,y:py,vx:0,vy:-18,maxLife:0.55,size:7,rot:0.2,vrot:1.8})
    }else if(target==='leaf'&&leaf.phase!=='none'){
      leaf.phase='blow'
      leaf.vx=195
      leaf.vy=-68
      spawnParticle({kind:'sparkle',x:leaf.x,y:leaf.y,vx:18,vy:-16,maxLife:0.5,size:6.5,rot:0.2,vrot:1.6})
    }else if(target==='sunbeam'&&(sunbeam.phase==='active'||sunbeam.phase==='appear')&&!isNight()){
      spawnParticle({kind:'sparkle',x:sunbeam.x,y:sunbeam.y-18*u,vx:0,vy:-20,maxLife:0.65,size:7.5,rot:0.2,vrot:1.6})
      for(const c of cats){
        if(canRespondToUserItem(c))enterState(c,'sunbeam-approach',0)
      }
    }
  }

  const petCat=(px:number,py:number,target=findPetTarget(px,py))=>{
    releasePressCat()
    inactivityTimer=0
    if(!target)return
    const cat=cats[target.catId]
    if(isCatInEntry(cat)||cat.state==='caged'||cat.state==='caged-escape')return
    if(steal.active&&steal.catId===cat.id){
      releaseStolenControl(false)
      return
    }
    // Exhausted from 5-6 consecutive interactions -> ignores casual clicks while resting!
    if(cat.exhaustedSleeping&&(cat.state==='sleeping'||cat.state==='tired-walk')){
      cat.earFold=0.48
      cat.earFocusX=clamp((px-cat.x)*0.012,-1,1)
      return
    }
    const u=catU(cat)
    const burstX=Number.isFinite(px)?px:cat.x
    const burstY=Number.isFinite(py)?py:cat.y-68*u
    if(cat.deepSleep&&cat.state==='sleeping'){
      popSleepBubble(cat,true)
      return
    }
    const wasSleeping=cat.state==='sleeping'
    if(cat.chaseActive)cancelChase()
    startleBird()

    if(time-cat.lastClickAt<1.4)cat.rapidClickCount++
    else cat.rapidClickCount=1
    cat.lastClickAt=time

    if(
      cat.rapidClickCount>=3&&!wasSleeping&&
      cat.state!=='eating'&&cat.state!=='walk-to-bowl'&&cat.state!=='box-inside'&&cat.state!=='tsundere-swat'
    ){
      cat.rapidClickCount=0
      const b=propBounds()
      const awayDir=burstX>=cat.x?-1:1
      cat.facing=-awayDir
      const tsMinX=b.minX+24
      cat.tsundereTargetX=clamp(cat.x+awayDir*(92+Math.random()*42)*baseScale(),tsMinX,Math.max(tsMinX,b.maxX-24))
      cat.swatExtend=1
      cat.squashX=0.90
      cat.squashY=1.12
      spawnParticle({
        kind:'alert',x:cat.x+cat.facing*24*u,y:cat.y-82*u,
        vx:cat.facing*12,vy:-20,maxLife:0.55,size:10,rot:0,vrot:0,
      })
      enterState(cat,'tsundere-swat',1.55)
      return
    }

    if(recordCatInteraction(cat))return

    if(!wasSleeping&&target.area==='tail'){
      react(cat,'tail-tap',0.62)
      return
    }
    if(target.area==='belly'&&isBellyRoll(cat.state)){
      react(cat,'belly-tickle',0.76)
      if(cat.state==='belly-roll')cat.stateDuration=Math.max(cat.stateDuration,cat.stateTimer+1.62)
      return
    }
    if(target.area==='forehead')react(cat,'forehead',0.72)
    if(target.area==='cheek')react(cat,'cheek',0.38)
    cat.squashX=wasSleeping?0.9:1.15
    cat.squashY=wasSleeping?1.14:0.86
    spawnPetBurst(burstX,burstY)
    if(
      cat.state==='sit-calm'||cat.state==='sit-meow'||cat.state==='yawn'||cat.state==='groom'||
      cat.state==='head-tilt'||cat.state==='chase-tail'||cat.state==='startle'||
      cat.state==='loaf-happy'||cat.state==='knead'||cat.state==='belly-roll'||cat.state==='sleeping'||cat.state==='stretch'||
      cat.state==='scratch'||cat.state==='loaf-love'||cat.state==='stroll'||cat.state==='rubbing'||cat.state==='enjoy'||
      cat.state==='sibling-watch'||cat.state==='box-watch'
    ){
      if(wasSleeping)cat.sleepSpawnAccum=0
      if(cat.state!=='enjoy'&&cat.state!=='rubbing'){
        cat.resumeState=wasSleeping?'loaf-happy':(cat.sitBlend>0.5?'sit-calm':'loaf-happy')
      }
      // Schedule signature 400ms delayed return-rub toward where the finger left!
      cat.returnRubPending=target.area!=='forehead'
      cat.returnRubDelay=target.area==='cheek'?0.26:0.40
      cat.returnRubX=burstX
      cat.returnRubY=burstY
      enterState(cat,'enjoy',1.8)
    }
  }

  const triggerPour=()=>{
    const bowl=bowlPosition()
    if(!bowl)return
    shakePropLedge('bowl',0.85)
    if(foodLevel<=0.02&&pourTimer<=0){
      for(const c of cats)c.feedDragAwayCount=0
    }
    if(steal.active)releaseStolenControl(false)
    if(anyCatChasing())cancelChase()
    startleBird()
    for(const c of cats)c.nearCatTimer=0
    pourTimer=1.25
    pourAccum=0
    pourTriggeredWalk=false
    for(const c of cats){
      if(c.state==='eating')c.stateTimer=0
      if(!isCatInEntry(c)){c.squashX=1.06;c.squashY=0.94}
    }
  }

  // ---------- Shared Canvas Helpers (Bowl, Bird, Particles) ----------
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

    ctx.beginPath()
    ctx.ellipse(0,-11*u,12*u,10.5*u,-0.08,0,Math.PI*2)
    ctx.fillStyle=palette.birdBody
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.5*u
    ctx.beginPath()
    ctx.ellipse(0,-11*u,12*u,10.5*u,-0.08,0.22,Math.PI*1.9)
    ctx.stroke()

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

    ctx.fillStyle=palette.birdBlush
    ctx.beginPath()
    ctx.ellipse(-6.5*u,-9.5*u,3.2*u,2.0*u,0,0,Math.PI*2)
    ctx.fill()
    drawDot(-7.5*u,-13*u,1.6*u,palette.outline)
    ctx.restore()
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
        const sz=p.size*0.45
        ctx.beginPath()
        ctx.moveTo(-sz,-sz)
        ctx.lineTo(sz,-sz)
        ctx.lineTo(-sz,sz)
        ctx.lineTo(sz,sz)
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
      }else if(p.kind==='petal'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.92
        const r=Math.max(1.2,p.size*0.55)
        ctx.fillStyle=palette.heartFill
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.15
        ctx.beginPath()
        ctx.ellipse(0,0,r,r*0.62,0,0,Math.PI*2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }else if(p.kind==='maple'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.92
        const r=Math.max(1.2,p.size*0.56)
        ctx.fillStyle=p.rot>=0?palette.leafFill:palette.leafVein
        ctx.strokeStyle=palette.outline
        ctx.lineWidth=1.15
        ctx.beginPath()
        ctx.moveTo(0,-r)
        ctx.quadraticCurveTo(r*0.95,-r*0.1,0,r)
        ctx.quadraticCurveTo(-r*0.95,-r*0.1,0,-r)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }else if(p.kind==='snow'){
        ctx.save()
        ctx.translate(p.x,p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha*=alpha*0.90
        const r=Math.max(1.1,p.size*0.48)
        ctx.strokeStyle=palette.bubbleShine
        ctx.lineWidth=1.35
        ctx.lineCap='round'
        for(let k=0;k<3;k++){
          const a=(k*Math.PI)/3
          ctx.beginPath()
          ctx.moveTo(-Math.cos(a)*r,-Math.sin(a)*r)
          ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r)
          ctx.stroke()
        }
        ctx.fillStyle=palette.bubbleShine
        ctx.beginPath()
        ctx.arc(0,0,Math.max(0.8,r*0.35),0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else if(p.kind==='mist'){
        ctx.save()
        ctx.translate(p.x,p.y)
        const expand=0.72+t*0.95
        const r=Math.max(1.5,p.size*0.52*expand)
        ctx.globalAlpha*=clamp(Math.sin(t*Math.PI),0,1)*0.42
        ctx.fillStyle=palette.bubbleShine
        ctx.beginPath()
        ctx.arc(0,0,r,0,Math.PI*2)
        ctx.arc(r*0.52,-r*0.16,r*0.68,0,Math.PI*2)
        ctx.arc(-r*0.44,r*0.12,r*0.58,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }
    }
  }

  const resolveEyeMode=(cat:CatAgent):CatEyeMode=>{
    const s=baseScale()
    const u=catU(cat)
    const st=cat.state
    if(st==='caged')return carrier.comfortTimer>0?'enjoy':'sad'
    if(st==='caged-escape')return 'pout'
    if(st==='carrier-guard')return 'wide'
    if(st==='spring-sneeze'){
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      return p<0.46?'wide':p<0.68?'closed':'enjoy'
    }
    if(st==='summer-cool')return 'enjoy'
    if(st==='autumn-leaf-hop'){
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      return p<0.56?'wide':'happy'
    }
    if(st==='winter-snow-shake'){
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      return p>=0.28&&p<=0.68?'closed':'calm'
    }
    if(st==='loaf-happy'||st==='caught'||st==='scratch'||st==='leaf-catch'||st==='steal-guard'||st==='treat-follow'||(st==='exit-run'&&cat.stateTimer<cat.stateDuration))return 'happy'
    if(st==='enjoy'||st==='rubbing'||st==='return-rub'||st==='stretch'||st==='yawn'||st==='groom'||st==='wash-face'||st==='knead'||st==='belly-roll'||st==='pair-groomer'||st==='pair-groomee'||st==='catnip-bliss')return 'enjoy'
    if(st==='eating'&&cat.feedDragAwayCount>6&&pointer.inside&&Math.hypot(pointer.x-cat.x,pointer.y-(cat.y-34*u))<155*s)return 'pout'
    if(st==='hold-pet'||st==='loaf-love'||st==='eating'||st==='fish-eat'||st==='sleeping'||st==='entry-ripple')return 'closed'
    if(st==='entry-settle')return cat.stateTimer>0.14?'closed':'enjoy'
    if(st==='tsundere-swat')return 'pout'
    if(st==='box-inside')return isNight()&&cat.stateTimer>1.8&&!boxPeek&&!boxPaw?'closed':'wide'
    if(
      st==='chase'||st==='chase-bird'||st==='bird-miss'||
      st==='entry-peek'||st==='entry-run'||st==='startle'||
      st==='butterfly-play'||st==='yarn-chase'||st==='laser-stalk'||
      st==='laser-pounce'||st==='laser-confused'||
      st==='chase-tail'||st==='head-tilt'||st==='hop-to-front'||st==='hop-to-back'||
      st==='steal-approach'||st==='steal-grab'||st==='steal-carry'||st==='steal-return'||
      st==='sibling-watch'||st==='box-watch'||st==='pair-tag-chaser'||st==='pair-tag-runner'||
      st==='wand-play'||
      (st==='walk-to-bowl'&&cat.feedDragAwayCount>3)
    )return 'wide'
    return 'calm'
  }

  const renderCat=(cat:CatAgent)=>{
    if(isCatHidden(cat))return
    const u=catU(cat)
    const sib=getSibling(cat)
    const reaction=cat.reaction
    const watchingYawn=sharedYawn?.listener===cat.id&&sib?.id===sharedYawn.source
    const reactionAge=reaction?clamp((time-reaction.startedAt)/reaction.duration,0,1):0
    const rim=boxOccupant()===cat?getBoxRim(box,0.78*baseScale()):null
    // With boxScale (0.84 Siamese / 0.92 Ginger), head+torso fit snugly inside the ±48u box opening with full face above rim.
    const boxHeadCenterOffset=8*u*cat.facingScale
    const baseBoxY=rim?(rim.y+44*u):cat.y
    let drawX=rim?(rim.x+boxHeadCenterOffset):cat.x
    let drawY=baseBoxY
    if(rim&&boxPeek){
      const age=time-boxPeek.startedAt
      const ease=(t:number)=>{
        const p=clamp(t,0,1)
        return p*p*(3-2*p)
      }
      const rise=ease((age-0.39)/0.28)
      const settle=ease((age-1.02)/0.40)
      drawX+=boxPeek.side*5*rim.unit*rise*(1-settle)
      const hiddenY=lerp(rim.y+112*u,rim.y+40*u,rise)
      drawY=lerp(lerp(baseBoxY,hiddenY,ease(age/0.14)),baseBoxY,settle)
    }
    const visibleHit=(contains:(x:number,y:number)=>boolean)=>rim
      ?(x:number,y:number)=>Math.abs(x/dpr-rim.x)<=rim.halfWidth&&y/dpr<=rim.y&&contains(x,y)
      :contains
    let lookTarget:{x:number;y:number}|null=null
    if(cat.state==='wand-play'&&heldItem&&heldItem.kind==='wand'){
      const fOff=getWandFeatherOffset(heldItem.swingAngle,0.78*baseScale())
      lookTarget={x:heldItem.x+fOff.fx,y:heldItem.y+fOff.fy}
    }else if(cat.state==='treat-follow'&&heldItem&&heldItem.kind==='treat'){
      lookTarget={x:heldItem.x,y:heldItem.y}
    }else if(cat.state==='sibling-watch'&&sib){
      lookTarget={x:sib.x,y:sib.y-sib.jumpOffsetY-56*catU(sib)}
    }else if(cat.state==='carrier-guard'){
      const cPos=carrierPosition()
      if(cPos)lookTarget={x:cPos.x,y:cPos.y-44*0.78*baseScale()}
    }else if(cat.state==='box-watch'&&box.phase!=='none'){
      lookTarget={x:box.x,y:box.y-42*u}
    }else if((cat.state==='pair-tag-chaser'||cat.state==='pair-tag-runner')&&sib){
      lookTarget={x:sib.x,y:sib.y-38*catU(sib)}
    }else if(yarnAim.active&&yarn.phase!=='none'&&!isRestingState(cat)&&cat.state!=='caged'&&cat.state!=='caged-escape'&&!cat.dragActive){
      lookTarget={x:yarn.x,y:yarn.y}
    }
    if(sib&&(watchingYawn||(reaction?.kind==='watch-outfit'&&sib.id===reaction.lookAtCat))){
      lookTarget={x:sib.x,y:sib.y-58*catU(sib)}
    }
    const isDragged=cat.state==='dragged'||(cat.state==='drag-fall'&&cat.jumpOffsetY>14*u)
    if(rim){
      ctx.save()
      ctx.beginPath()
      ctx.rect(rim.x-rim.halfWidth,0,rim.halfWidth*2,Math.max(0,rim.y))
      ctx.clip()
    }
    drawCatAgent(
      ctx,
      {
        breed:cat.breed,
        scaleMul:cat.scaleMul,
        x:drawX,
        y:drawY,
        facingScale:cat.facingScale,
        state:cat.state,
        eyeMode:watchingYawn||reaction?.kind==='greeting'?'calm':resolveEyeMode(cat),
        isDragged,
        sitBlend:cat.sitBlend,
        walkBlend:cat.walkBlend,
        runBlend:cat.runBlend,
        stretchBlend:cat.stretchBlend,
        scratchBlend:cat.scratchBlend,
        scratchPhase:cat.scratchPhase,
        groomBlend:cat.groomBlend,
        groomPhase:cat.groomPhase,
        bellyBlend:cat.bellyBlend,
        bellyPhase:cat.bellyPhase,
        kneadBlend:cat.kneadBlend,
        kneadPhase:cat.kneadPhase,
        startleFluff:cat.startleFluff,
        jumpOffsetY:cat.jumpOffsetY,
        hopDepthScale:cat.hopDepthScale,
        swatExtend:cat.swatExtend,
        headDrop:cat.headDrop,
        headTilt:cat.headTilt,
        rubOffsetX:cat.rubOffsetX,
        rubOffsetY:cat.rubOffsetY,
        earFold:cat.earFold,
        mouthOpen:cat.mouthOpen,
        lipLick:lipLickAmount(cat),
        blushBoost:cat.blushBoost,
        squashX:cat.squashX,
        squashY:cat.squashY,
        pawCycles:cat.pawCycles,
        tailWagPhase:cat.tailWagPhase,
        tailWagAmp:cat.tailWagAmp,
        blinkProgress:reaction?.kind==='greeting'?clamp((reactionAge-0.20)/0.72,0,1):cat.blinkProgress,
        dragSwingAngle:cat.dragSwingAngle,
        dragKickPhase:cat.dragKickPhase,
        peekLookX:cat.peekLookX,
        peekLookY:cat.peekLookY,
        sleepBubbleRadius:cat.sleepBubbleRadius,
        earFocusX:cat.earFocusX,
        eyeGazeX:cat.eyeGazeX,
        eyeGazeY:cat.eyeGazeY,
        pupilScale:cat.pupilScale,
        pressOffsetY:cat.pressOffsetY,
        chestSighDrop:cat.chestSighDrop,
        purrRipplePhase:cat.purrRipplePhase,
        edgeClingBlend:cat.edgeClingTimer>0?Math.sin(clamp(cat.edgeClingTimer/0.42,0,1)*Math.PI):0,
        bellyTickle:reaction?.kind==='belly-tickle'?Math.sin(reactionAge*Math.PI):0,
        outfit:cat.outfit,
        heldAccessory:heldItem?.accessorySource===cat.id&&isAccessoryKind(heldItem.kind)?heldItem.kind:undefined,
      },
      {
        baseScale:baseScale(),
        coat:getCatCoatPalette(tone,cat.breed),
        palette,
        isNight:isNight(),
        pointer,
        lookTarget,
        bowlPos:bowlPosition(),
        hasFood:foodLevel>0.02||pourTimer>0,
        onAccessoryDrawn:isPrelude?undefined:(kind,contains)=>{
          wornAccessoryHits.push({catId:cat.id,kind,foreground:ctx===fgCtx,contains:visibleHit(contains)})
        },
        onPetAreaDrawn:isPrelude?undefined:(area,contains)=>{
          petAreaHits.push({catId:cat.id,area,contains:visibleHit(contains)})
        },
      },
    )
    if(rim)ctx.restore()
    if(
      !isPrelude&&
      (cat.state==='spring-sneeze'||cat.state==='summer-cool'||cat.state==='winter-snow-shake')&&
      cat.stateDuration>0
    ){
      drawCatSeasonalMicroProp(
        ctx,
        cat.state,
        drawX,
        drawY-cat.jumpOffsetY,
        cat.facingScale,
        u,
        clamp(cat.stateTimer/cat.stateDuration,0,1),
        time,
        palette,
      )
    }
  }

  const drawFrame=()=>{
    wornAccessoryHits.length=0
    petAreaHits.length=0
    ctx=bgCtx
    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,layout.width,layout.height)
    if(!isPrelude)fillSiamesePaper(ctx,layout.width,layout.height,palette)

    if(isPrelude&&entryRippleProgress>0){
      const c0=cats[0]
      const u=catU(c0)
      const cx=c0.x
      const cy=c0.y-26*u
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
        drawNightSkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,u,palette,season)
      }else{
        drawDaySkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,u,palette,season)
      }
      ctx.restore()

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
        traceWaterRipplePath(ctx,cx,cy,radius*0.82,waveAmp*0.72,time*4.6+1.4)
        ctx.strokeStyle=palette.rippleInner
        ctx.lineWidth=2.1*(1-p*0.3)
        ctx.globalAlpha=clamp((1-p*0.68)*0.72,0,0.72)
        ctx.stroke()
      }
      if(radius>48){
        traceWaterRipplePath(ctx,cx,cy,radius*0.62,waveAmp*0.5,time*4.0+2.8)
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
    const cPos=!isPrelude?carrierPosition():null
    const draggedCat=draggedCatId!==null?cats[draggedCatId]:null
    const carrierDropReady=Boolean(
      cPos&&draggedCat&&carrier.occupantId===null&&
      Math.hypot(draggedCat.x-cPos.x,(draggedCat.y-36*catU(draggedCat))-(cPos.y-44*uDraw))<=86*baseScale(),
    )
    const carrierSnackReady=Boolean(
      cPos&&heldItem&&(heldItem.kind==='fish'||heldItem.kind==='treat'||heldItem.kind==='catnip')&&
      carrier.occupantId!==null&&
      Math.hypot(heldItem.x-cPos.x,heldItem.y-(cPos.y-44*uDraw))<=92*baseScale(),
    )
    const carrierRenderState=cPos?{
      x:cPos.x,
      y:cPos.y,
      shake:carrier.shake,
      doorOpen:carrier.doorOpen,
      highlighted:(hover==='carrier'&&carrier.occupantId!==null)||carrierSnackReady,
      occupied:carrier.occupantId!==null,
      dropReady:carrierDropReady||carrierSnackReady,
    }:null
    const cagedCat=carrier.occupantId!==null?cats[carrier.occupantId]:null

    if(!isPrelude){
      const drawBackdrop=(nextSeason:SiameseSeason,alpha=1)=>{
        ctx.save()
        ctx.globalAlpha=alpha
        if(isNight()){
          drawNightSkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,uDraw,palette,nextSeason)
        }else{
          drawDaySkyBackdrop(ctx,layout.width,layout.height,layout.topbarBottom,layout.footerTop,time,uDraw,palette,nextSeason)
        }
        ctx.restore()
      }
      if(seasonTransition){
        const progress=clamp(seasonTransition.progress,0,1)
        const eased=progress*progress*(3-2*progress)
        drawBackdrop(seasonTransition.from,1-eased)
        drawBackdrop(seasonTransition.to,eased)
      }else{
        drawBackdrop(season)
      }
      const bowl=bowlPosition()
      if(bowl)drawBowl(bowl.x,bowl.y)
      const bell=bellPosition()
      if(bell){
        drawSummonBell(ctx,{
          x:bell.x,
          y:bell.y,
          branchStartX:bell.branchStartX,
          branchY:bell.branchY,
          active:companionEnabled,
          hovered:hover==='bell',
          ringAngle:summonBell.angle,
          season:seasonTransition?seasonTransition.to:season,
          mode:isNight()?'night':'day',
        },uDraw,time,palette)
      }
      // Draw space-capsule carrier back -> caged cat inside dome -> carrier front rim & transparent bubble hatch
      if(carrierRenderState){
        drawCarrierBack(ctx,carrierRenderState,uDraw,palette)
        if(cagedCat&&(cagedCat.state==='caged'||cagedCat.state==='caged-escape')){
          renderCat(cagedCat)
        }
        drawCarrierFront(ctx,carrierRenderState,uDraw,palette)
      }
      // Draw carrier & food-bowl snow/petals/leaves on bgCtx BEFORE bgCats so cats sitting/sleeping
      // on or in front of the carrier/bowl naturally render in front of the prop snowdrifts!
      const propLedges=snowLedges.filter(l=>Boolean(l.tag))
      if(propLedges.length>0){
        const propLedgeIds=new Set(propLedges.map(l=>l.id))
        const propSettled=seasonalFallers.filter(f=>f.settled&&propLedgeIds.has(f.ledgeId))
        if(propSettled.length>0||propLedges.some(l=>l.bins.some(h=>h>0.35))){
          drawSeasonalAccumulation(ctx,propSettled,propLedges,uDraw,time,isNight()?'night':'day',palette)
        }
      }
    }

    const bgCats=cats.filter(c=>!isCatHidden(c)&&c.state!=='caged'&&c.state!=='caged-escape'&&(!c.catOnForeground||fgCtx===null||isPrelude)).sort((a,b)=>a.y-b.y)
    const fgCats=!isPrelude&&fgCtx!==null?cats.filter(c=>!isCatHidden(c)&&c.state!=='caged'&&c.state!=='caged-escape'&&c.catOnForeground).sort((a,b)=>a.y-b.y):[]
    const boxOnFg=!isPrelude&&fgCtx!==null&&boxOwnerId!==null&&Boolean(cats[boxOwnerId]?.catOnForeground)
    const propsOnFg=fgCats.length>0

    const yarnAimPreview=computeYarnAimPreview()
    const drawPropsBack=(includeBox:boolean)=>{
      drawSunbeamProp(ctx,sunbeam,uDraw,palette)
      if(includeBox)drawBoxBack(ctx,box,uDraw,palette)
      drawLaserProp(ctx,laser,uDraw,palette)
      drawLeafProp(ctx,leaf,uDraw,palette)
      drawFishProp(ctx,fish,uDraw,palette)
      if(!yarnAimPreview||fgCtx===null)drawYarnProp(ctx,yarn,uDraw,palette,yarnAimPreview)
      drawBird()
    }
    const drawCardboardFront=()=>{
      drawBoxFront(ctx,box,uDraw,palette)
      const occupant=boxOccupant()
      if(!occupant||!boxPaw)return
      const reach=Math.sin(Math.PI*clamp((time-boxPaw.startedAt)/BOX_PAW_DURATION,0,1))
      drawBoxPaw(ctx,box,uDraw,getCatCoatPalette(tone,occupant.breed),boxPaw.side,reach)
    }
    const drawPropsFront=(includeBox:boolean)=>{
      if(includeBox)drawCardboardFront()
      drawButterflyProp(ctx,butterfly,uDraw,palette)
    }

    if(!isPrelude){
      if(!propsOnFg)drawPropsBack(!boxOnFg)
      else if(!boxOnFg)drawBoxBack(ctx,box,uDraw,palette)
    }
    for(const c of bgCats)renderCat(c)
    if(!isPrelude){
      if(!propsOnFg){
        drawPropsFront(!boxOnFg)
        if(yarnAimPreview&&fgCtx===null)drawYarnAimArrow(ctx,yarn,yarnAimPreview,uDraw,time,palette)
        drawParticles()
      }else if(!boxOnFg){
        drawCardboardFront()
      }
    }

    const uiLedges=!isPrelude?snowLedges.filter(l=>!l.tag):[]
    const uiLedgeIdsForFg=new Set<number>()
    for(const l of uiLedges)uiLedgeIdsForFg.add(l.id)
    const uiSettledFallers=!isPrelude
      ?seasonalFallers.filter(f=>f.settled&&uiLedgeIdsForFg.has(f.ledgeId))
      :[]
    const freeAirFallers=!isPrelude
      ?seasonalFallers.filter(f=>!f.settled)
      :[]
    const hasActiveUiSnow=!isPrelude&&uiLedges.some(l=>l.bins.some(h=>h>0.35))
    const hasFgItems=!isPrelude&&(perchedItems.length>0||heldItem!==null||groundItem!==null||uiSettledFallers.length>0||freeAirFallers.length>0||hasActiveUiSnow||yarnAimPreview!==null)
    if((fgCats.length>0||hasFgItems)&&fgCtx){
      ctx=fgCtx
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.clearRect(0,0,layout.width,layout.height)
      const mr=layout.mainRect
      if(!isPrelude&&(uiSettledFallers.length>0||hasActiveUiSnow)){
        if(mr){
          ctx.save()
          ctx.beginPath()
          ctx.rect(mr.x,mr.y,mr.width,mr.height)
          ctx.clip()
          drawSeasonalAccumulation(ctx,uiSettledFallers,uiLedges,uDraw,time,isNight()?'night':'day',palette)
          ctx.restore()
        }else{
          drawSeasonalAccumulation(ctx,uiSettledFallers,uiLedges,uDraw,time,isNight()?'night':'day',palette)
        }
      }
      if(!isPrelude&&freeAirFallers.length>0){
        drawSeasonalAccumulation(ctx,freeAirFallers,[],uDraw,time,isNight()?'night':'day',palette)
      }
      if(fgCats.length>0){
        drawPropsBack(boxOnFg)
        for(const c of fgCats)renderCat(c)
        drawPropsFront(boxOnFg)
        drawParticles()
      }
      if(!isPrelude){
        if(perchedItems.length>0){
          if(mr){
            ctx.save()
            ctx.beginPath()
            ctx.rect(mr.x,mr.y,mr.width,mr.height)
            ctx.clip()
          }
          for(const item of perchedItems){
            drawControlItem(ctx,{
              kind:item.kind,
              x:item.x,
              y:item.y,
              held:false,
              hovered:hover==='item'&&hoveredItemId===item.id,
              alpha:item.alpha,
              progress:1,
              swingAngle:0,
            },uDraw,time,palette)
          }
          if(mr)ctx.restore()
        }
        if(groundItem){
          drawControlItem(ctx,{
            kind:groundItem.kind,
            x:groundItem.x,
            y:groundItem.y,
            held:false,
            hovered:false,
            alpha:1,
            progress:groundItem.progress,
            swingAngle:0,
          },uDraw,time,palette)
        }
        if(heldItem){
          drawControlItem(ctx,{
            kind:heldItem.kind,
            x:heldItem.x,
            y:heldItem.y,
            held:true,
            hovered:false,
            alpha:1,
            progress:heldItem.progress,
            swingAngle:heldItem.swingAngle,
          },uDraw,time,palette)
        }
        if(yarnAimPreview){
          drawYarnProp(ctx,yarn,uDraw,palette,yarnAimPreview)
          drawYarnAimArrow(ctx,yarn,yarnAimPreview,uDraw,time,palette)
        }
      }
      fgDirty=true
      ctx=bgCtx
    }else if(fgCtx&&fgDirty){
      fgCtx.setTransform(dpr,0,0,dpr,0,0)
      fgCtx.clearRect(0,0,layout.width,layout.height)
      fgDirty=false
    }
  }

  // ---------- Per-Cat State Machine Step ----------
  const stepCat=(cat:CatAgent,dt:number)=>{
    cat.stateTimer+=dt
    if(cat.state==='box-inside'&&boxOccupant()!==cat)enterState(cat,'sit-calm',2.4)
    if(cat.reaction&&(time>=cat.reaction.startedAt+cat.reaction.duration||cat.dragActive||
      (isUserBusy()&&(cat.reaction.kind==='greeting'||cat.reaction.kind==='sleepy-greeting'))))cat.reaction=null
    if(cat.chaseCooldown>0)cat.chaseCooldown=Math.max(0,cat.chaseCooldown-dt)
    if(cat.dodgeHopCooldown>0)cat.dodgeHopCooldown=Math.max(0,cat.dodgeHopCooldown-dt)
    if(cat.dodgeFaceCooldown>0)cat.dodgeFaceCooldown=Math.max(0,cat.dodgeFaceCooldown-dt)
    if(cat.eatGuardAlertCooldown>0)cat.eatGuardAlertCooldown=Math.max(0,cat.eatGuardAlertCooldown-dt)
    if(cat.hopCooldown>0)cat.hopCooldown=Math.max(0,cat.hopCooldown-dt)

    // Smooth blink timer
    cat.blinkCooldown-=dt
    if(cat.blinkCooldown<=0){
      cat.blinkProgress+=dt*6.5
      if(cat.blinkProgress>=1){
        cat.blinkProgress=0
        cat.blinkCooldown=2.6+Math.random()*3.2
      }
    }

    const s=baseScale()
    const u=catU(cat)
    const home=homePoint(cat.id)
    const feed=feedTarget(cat.id)
    const bowl=bowlPosition()
    const sib=getSibling(cat)

    // Passive winter warm breath mist when resting/calm in winter
    if(
      !isPrelude&&
      activeSeason()==='winter'&&
      !isCatHidden(cat)&&
      !cat.dragActive&&
      (cat.state==='loaf-happy'||cat.state==='sit-calm'||cat.state==='sleeping'||cat.state==='knead'||cat.state==='yawn'||cat.state==='winter-snow-shake')
    ){
      cat.winterBreathCooldown-=dt
      if(cat.winterBreathCooldown<=0){
        cat.winterBreathCooldown=cat.state==='sleeping'?(3.2+Math.random()*1.4):(2.8+Math.random()*1.6)
        const noseX=cat.x-cat.facingScale*(cat.state==='sleeping'?38:28)*u
        const noseY=cat.y-(cat.state==='sleeping'?40:58+cat.sitBlend*14)*u
        spawnParticle({
          kind:'mist',
          x:noseX,
          y:noseY,
          vx:-cat.facingScale*(10+Math.random()*6),
          vy:-(12+Math.random()*6),
          maxLife:1.25+Math.random()*0.35,
          size:8.5+Math.random()*2.5,
          rot:0,
          vrot:0,
        })
      }
    }

    // Waiting off-screen for sequential entrance
    if(cat.state==='entry-wait'){
      cat.x=layout.width+84*u
      cat.y=home.y
      if(cat.stateTimer>=cat.stateDuration){
        cat.entryRunStartDist=Math.max(140,cat.x-home.x)
        enterState(cat,'entry-peek',1.02)
      }
      return
    }

    // Deep sleep snot bubble check
    if(!isPrelude){
      if(cat.state==='sleeping'&&inactivityTimer>=deepSleepThreshold()&&!cat.deepSleep){
        cat.deepSleep=true
      }
      if(cat.deepSleep&&cat.state==='sleeping'&&pointer.inside&&Math.hypot(pointer.x-cat.x,pointer.y-(cat.y-42*u))<=108*s*cat.scaleMul){
        popSleepBubble(cat,true)
      }

      // Independent foreground occlusion check
      const isThief=steal.active&&steal.catId===cat.id
      if(fgCtx&&!isThief&&!cat.dragActive&&cat.state!=='hop-to-front'&&cat.state!=='hop-to-back'&&cat.state!=='steal-return'&&cat.state!=='dragged'&&cat.state!=='drag-fall'&&cat.state!=='caged'&&cat.state!=='caged-escape'&&!isCatInEntry(cat)){
        const catBox:SiameseRect={x:cat.x-46*u,y:cat.y-76*u,width:92*u,height:72*u}
        const overMedia=computeRectCoverage(catBox,layout.mediaRects)>0
        const coverRatio=overMedia?0:computeRectCoverage(catBox,layout.occluders)
        const hopEligible=
          cat.state==='sit-calm'||cat.state==='sit-meow'||cat.state==='yawn'||cat.state==='groom'||
          cat.state==='head-tilt'||cat.state==='loaf-happy'||cat.state==='knead'||cat.state==='belly-roll'||
          cat.state==='sleeping'||cat.state==='stretch'||cat.state==='scratch'||cat.state==='loaf-love'||cat.state==='stroll'

        if(!cat.catOnForeground){
          if(coverRatio>=0.28&&hopEligible&&!cat.chaseActive&&pourTimer<=0&&!cat.holdPetActive&&cat.hopCooldown<=0){
            cat.occludedTimer+=dt
            if(cat.occludedTimer>=3.8&&!cat.hopAnticipationSparkled){
              cat.hopAnticipationSparkled=true
              spawnParticle({
                kind:'sparkle',x:cat.x+(Math.random()-0.5)*18*u,y:cat.y-86*u,
                vx:0,vy:-16,maxLife:0.55,size:6.5,rot:0.25,vrot:1.6,
              })
            }
            if(cat.occludedTimer>=5.0){
              cat.occludedTimer=0
              cat.hopAnticipationSparkled=false
              cat.deepSleep=false
              cat.sleepBubbleRadius=0
              cat.foregroundTimer=0
              cat.uncoveredTimer=0
              cat.hopApexSwitched=false
              cat.hopLanded=false
              cat.hopResumeState=isNight()
                ?(cat.state==='sleeping'?'sleeping':'loaf-happy')
                :(cat.state==='sleeping'||cat.state==='loaf-happy'||cat.state==='knead'||cat.state==='loaf-love'?'loaf-happy':'sit-calm')
              enterState(cat,'hop-to-front',0.96)
            }
          }else{
            cat.occludedTimer=Math.max(0,cat.occludedTimer-dt*2.0)
            if(cat.occludedTimer<1.0)cat.hopAnticipationSparkled=false
          }
        }else{
          cat.foregroundTimer+=dt
          if(overMedia){
            cat.hopApexSwitched=false
            cat.hopLanded=false
            cat.hopCooldown=6.0
            enterState(cat,'hop-to-back',0.84)
          }else if(coverRatio<0.12){
            cat.uncoveredTimer+=dt
            if(cat.uncoveredTimer>=0.8){
              cat.catOnForeground=false
              cat.uncoveredTimer=0
            }
          }else{
            cat.uncoveredTimer=0
            if(cat.foregroundTimer>=22&&hopEligible&&!cat.holdPetActive&&!(hover==='cat'&&hoveredCatId===cat.id)){
              cat.hopApexSwitched=false
              cat.hopLanded=false
              cat.hopCooldown=9.0
              enterState(cat,'hop-to-back',0.84)
            }
          }
        }
      }

      // Post-drop play timer: after playing at drop spot, walk back to own home corner
      if(cat.pendingReturnHome&&!cat.dragActive&&!(steal.active&&steal.catId===cat.id)&&!cat.chaseActive&&pourTimer<=0&&!cat.holdPetActive){
        if(cat.dropPlayTimer>0){
          cat.dropPlayTimer=Math.max(0,cat.dropPlayTimer-dt)
        }else if(
          cat.state==='sit-calm'||cat.state==='loaf-happy'||cat.state==='groom'||cat.state==='head-tilt'
        ){
          cat.pendingReturnHome=false
          if(Math.hypot(home.x-cat.x,home.y-cat.y)>72){
            enterState(cat,'walk-home',0)
          }
        }
      }
    }

    // Hover directly on THIS specific cat -> rub ONLY when awake
    const isThisCatHovered=hover==='cat'&&hoveredCatId===cat.id
    const sleepingNow=isRestingState(cat)
    if(!isPrelude&&!isUserBusy()&&yarnOffer?.catId!==cat.id&&isThisCatHovered&&!cat.chaseActive&&!sleepingNow&&!cat.holdPetActive&&cat.state!=='belly-roll'&&isCatAwakeIdle(cat)){
      cat.resumeState=cat.sitBlend>0.5?'sit-calm':'loaf-happy'
      enterState(cat,'rubbing',0)
      cat.rubSpawnAccum=0.42
      cat.nearCatTimer=0
    }else if(cat.state==='rubbing'&&!isThisCatHovered){
      enterState(cat,cat.resumeState,3.4)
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

    const st=cat.state

    if(st==='companion-off'){
      cat.x=layout.width+92*u
      cat.y=home.y
      return
    }else if(st==='exit-run'){
      cat.catOnForeground=false
      if(cat.stateTimer<cat.stateDuration){
        // Cute brief goodbye wave/meow before trotting off right edge
        targetSit=1
        const p=cat.stateTimer/Math.max(0.01,cat.stateDuration)
        targetMouthOpen=Math.sin(p*Math.PI)*0.82
        targetBlushBoost=0.9
        targetHeadTilt=Math.sin(p*Math.PI*2)*0.12
        targetTailWagAmp=0.45
        tailSpeed=7.8
      }else{
        cat.facing=1
        targetSit=0.5
        targetWalk=1
        targetRun=1
        targetTailWagAmp=0.46
        tailSpeed=8.8
        const exitTargetX=layout.width+96*u
        const stepDist=198*dt
        cat.x+=stepDist
        cat.y=damp(cat.y,home.y,3.2,dt)
        cat.pawCycles+=stepDist/(104*s*cat.scaleMul)
        cat.pawPrintDist+=stepDist
        if(cat.pawPrintDist>=30){
          cat.pawPrintDist=0
          spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:0.85,size:3.2,rot:0,vrot:0})
        }
        if(cat.x>=exitTargetX){
          cat.state='companion-off'
          cat.stateTimer=0
          cat.walkBlend=0
          cat.runBlend=0
          syncCursor()
          return
        }
      }
    }else if(st==='return-rub'){
      // 260ms ease-in-out active head-butt back toward where the user's finger left!
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      const easeInOut=p<0.5?2*p*p:1-Math.pow(-2*p+2,2)/2
      const bump=Math.sin(easeInOut*Math.PI)
      const dx=cat.returnRubX-cat.x
      if(Math.abs(dx)>8)cat.facing=dx<0?-1:1
      const localDx=clamp((cat.returnRubX-cat.x)*cat.facingScale,-26,26)
      const localDy=clamp(cat.returnRubY-(cat.y-52*u),-16,14)
      targetSit=cat.resumeState==='sit-calm'?0.85:0
      targetEarFold=0.42*bump
      targetRubX=localDx*0.52*bump
      targetRubY=localDy*0.36*bump-3.2*bump
      targetHeadTilt=0.14*bump*(localDx>=0?1:-1)
      targetBlushBoost=0.95*bump
      targetTailWagAmp=0.38
      tailSpeed=6.2
      if(cat.stateTimer>=cat.stateDuration){
        enterState(cat,cat.resumeState,3.2)
      }
    }else if(st==='page-relocate'){
      // Page switch: panels move first, cat relocates second (runs across bottom or nimble hop if same side)
      const dx=cat.pageTargetX-cat.x
      const dy=cat.pageTargetY-cat.y
      const dist=Math.hypot(dx,dy)
      if(cat.pageIsHop){
        const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
        // Smooth spring damping (stiffness 12) instead of first-frame coordinate snap
        cat.x=damp(cat.x,cat.pageTargetX,12,dt)
        cat.y=damp(cat.y,cat.pageTargetY,12,dt)
        targetSit=1
        targetJumpY=Math.sin(p*Math.PI)*36*u
        targetTailWagAmp=0.36
        tailSpeed=6.8
        if(p>=1&&Math.hypot(cat.pageTargetX-cat.x,cat.pageTargetY-cat.y)<4){
          cat.x=cat.pageTargetX
          cat.y=cat.pageTargetY
          cat.landBounceTimer=0
          enterState(cat,'sit-calm',3.0)
        }else if(cat.stateTimer>=cat.stateDuration+0.25){
          cat.x=cat.pageTargetX
          cat.y=cat.pageTargetY
          cat.landBounceTimer=0
          enterState(cat,'sit-calm',3.0)
        }
      }else if(dist>10){
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        targetSit=0.5
        targetWalk=1
        targetRun=dist>110*s?1:0
        targetTailWagAmp=0.44
        tailSpeed=8.2
        const spd=targetRun>0?182:114
        const stepDist=Math.min(dist,spd*dt)
        cat.x+=(dx/dist)*stepDist
        cat.y+=(dy/dist)*stepDist
        cat.pawCycles+=stepDist/((targetRun>0?108:64)*s*cat.scaleMul)
        cat.pawPrintDist+=stepDist
        if(cat.pawPrintDist>=28){
          cat.pawPrintDist=0
          spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:0.95,size:3.4,rot:Math.atan2(dy,dx),vrot:0})
        }
      }else{
        cat.x=cat.pageTargetX
        cat.y=cat.pageTargetY
        cat.facing=-1
        cat.landBounceTimer=0
        enterState(cat,'loaf-happy',3.2)
      }
    }else if(st==='tired-walk'){
      const blocked=isSpotBlocked(cat.pageTargetX,cat.pageTargetY,cat)
      const dx=blocked?0:cat.pageTargetX-cat.x
      const dy=blocked?0:cat.pageTargetY-cat.y
      const dist=Math.hypot(dx,dy)
      if(dist>10){
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        targetSit=0.5
        targetWalk=1
        targetEarFold=0.22
        targetHeadDrop=0.14
        targetTailWagAmp=0.12
        tailSpeed=2.8
        const stepDist=Math.min(dist,86*dt)
        cat.x+=(dx/dist)*stepDist
        cat.y+=(dy/dist)*stepDist
        cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
      }else{
        if(!blocked){
          cat.x=cat.pageTargetX
          cat.y=cat.pageTargetY
        }
        cat.facing=-1
        cat.squashX=1.08
        cat.squashY=0.92
        enterState(cat,'sleeping',cat.exhaustedSleeping?28+Math.random()*14:sleepDurationForTone(cat))
      }
    }else if(st==='dragged'){
      cat.catOnForeground=true
      cat.x=damp(cat.x,cat.dragTargetX,22,dt)
      cat.y=damp(cat.y,cat.dragTargetY,22,dt)
      targetJumpY=28*u
      const vx=(cat.x-cat.dragPrevX)/Math.max(0.008,dt)
      cat.dragPrevX=cat.x
      const targetSwing=clamp(vx*0.00075,-0.42,0.42)
      cat.dragSwingVel+=(targetSwing-cat.dragSwingAngle)*42*dt
      cat.dragSwingVel*=Math.exp(-7.5*dt)
      cat.dragSwingAngle=clamp(cat.dragSwingAngle+cat.dragSwingVel*dt,-0.46,0.46)
      const hungryNow=foodLevel>0.02||pourTimer>0
      cat.dragKickPhase+=dt*(hungryNow?11.5:5.8)
      targetSit=1
    }else if(st==='drag-fall'){
      cat.fallVy=Math.min(480,cat.fallVy+1400*dt)
      cat.jumpOffsetY=Math.max(0,cat.jumpOffsetY-cat.fallVy*dt)
      targetJumpY=cat.jumpOffsetY
      cat.x=damp(cat.x,cat.fallTargetX,14,dt)
      cat.y=damp(cat.y,cat.fallTargetY,14,dt)
      cat.dragSwingAngle=damp(cat.dragSwingAngle,0,16,dt)
      cat.dragKickPhase+=dt*7.5
      targetSit=1
      if(cat.jumpOffsetY<=0.1){
        cat.jumpOffsetY=0
        targetJumpY=0
        cat.x=cat.fallTargetX
        cat.y=cat.fallTargetY
        cat.dragSwingAngle=0
        // 120ms squash (0.92) + 180ms overshoot bounce (1.04) -> settle
        cat.landBounceTimer=0
        cat.squashX=1.09
        cat.squashY=0.92
        // If landed right next to left/right window edge -> cute quick edge-cling paw tap!
        if(cat.x<=78*s){
          cat.facing=-1
          cat.edgeClingTimer=0.42
        }else if(cat.x>=layout.width-78*s){
          cat.facing=1
          cat.edgeClingTimer=0.42
        }
        spawnParticle({kind:'sparkle',x:cat.x-18*u,y:cat.y-10*u,vx:-16,vy:-18,maxLife:0.55,size:6.5,rot:0.2,vrot:1.6})
        spawnParticle({kind:'sparkle',x:cat.x+18*u,y:cat.y-10*u,vx:16,vy:-18,maxLife:0.55,size:6.5,rot:0.5,vrot:-1.6})

        const hasFood=foodLevel>0.02||pourTimer>0
        if(cat.rememberLanding&&!hasFood)rememberRestDrop(cat)
        cat.rememberLanding=false
        if(hasFood&&bowl){
          if(Math.hypot(cat.x-bowl.x-60*s,cat.y-bowl.y)<=115*s){
            cat.x=feed.x
            cat.y=feed.y
            cat.facing=-1
            cat.catOnForeground=false
            cat.dropPlayTimer=0
            cat.pendingReturnHome=false
            enterState(cat,'eating',0)
          }else{
            cat.feedDragAwayCount++
            const rushToBowl=cat.feedDragAwayCount>3
            cat.facing=feed.x<cat.x?-1:1
            cat.dropPlayTimer=0
            cat.pendingReturnHome=false
            if(rushToBowl)cat.startleFluff=0.55
            spawnParticle({kind:'alert',x:cat.x,y:cat.y-88*u,vx:0,vy:-16,maxLife:0.55,size:rushToBowl?12.5:10.5,rot:0,vrot:0})
            enterState(cat,'alert',rushToBowl?0.16:0.35)
          }
        }else{
          cat.dropPlayTimer=7.0+Math.random()*4.0
          cat.pendingReturnHome=true
          enterState(cat,'sit-calm',2.8)
        }
      }
    }else if(st==='caged'){
      const cPos=carrierPosition()
      if(!cPos||carrier.occupantId!==cat.id){
        enterState(cat,'sit-calm',2.4)
      }else{
        const uBase=0.78*s
        cat.x=cPos.x
        cat.y=cPos.y-11*uBase
        cat.facing=-1
        cat.catOnForeground=false
        targetSit=1
        if(carrier.comfortTimer>0){
          targetEarFold=0.28
          targetBlushBoost=0.95
          targetHeadDrop=0.04
          targetHeadTilt=Math.sin(time*3.2)*0.09
          targetTailWagAmp=0.26
          tailSpeed=4.8
          carrier.tearAccum+=dt
          if(carrier.tearAccum>=0.9){
            carrier.tearAccum=0
            spawnParticle({
              kind:Math.random()>0.35?'heart':'purr',
              x:cPos.x+(Math.random()-0.5)*26*uBase,
              y:cPos.y-66*uBase,
              vx:(Math.random()-0.5)*10,vy:-18,maxLife:1.05,size:8.5,rot:(Math.random()-0.5)*0.3,vrot:0.4,
            })
          }
        }else{
          targetEarFold=0.56
          targetHeadDrop=0.14
          targetHeadTilt=Math.sin(time*1.5)*0.11-0.06
          targetTailWagAmp=0.05
          tailSpeed=1.4
          carrier.trappedTime+=dt
          carrier.tearAccum+=dt
          if(carrier.tearAccum>=2.4){
            carrier.tearAccum=0
            spawnParticle({
              kind:Math.random()>0.45?'purr':'sparkle',
              x:cPos.x+(Math.random()-0.5)*28*uBase,
              y:cPos.y-66*uBase,
              vx:(Math.random()-0.5)*10,vy:-16,maxLife:1.0,size:7.5,rot:0,vrot:0.4,
            })
          }
          // Long confinement -> cat attempts to break out of the space-capsule carrier!
          if(carrier.trappedTime>=carrier.nextAttemptAt){
            carrier.tearAccum=0
            enterState(cat,'caged-escape',1.45)
          }
        }
      }
    }else if(st==='caged-escape'){
      const cPos=carrierPosition()
      if(!cPos||carrier.occupantId!==cat.id){
        enterState(cat,'sit-calm',2.4)
      }else{
        const uBase=0.78*s
        cat.x=cPos.x+Math.sin(cat.stateTimer*30)*3.2*uBase
        cat.y=cPos.y-11*uBase
        cat.facing=-1
        cat.catOnForeground=false
        targetSit=1
        targetEarFold=0.42
        targetStartle=0.68
        targetAirplane=0.55
        cat.scratchPhase+=dt*16
        targetSwat=Math.abs(Math.sin(cat.scratchPhase))
        targetJumpY=Math.abs(Math.sin(cat.stateTimer*9.5))*7.5*uBase
        targetTailWagAmp=0.52
        tailSpeed=10.0
        carrier.shake=Math.sin(cat.stateTimer*32)*5.4
        carrier.tearAccum+=dt
        if(carrier.tearAccum>=0.26){
          carrier.tearAccum=0
          spawnParticle({
            kind:Math.random()>0.4?'scratch':'sparkle',
            x:cPos.x+16*uBase+(Math.random()-0.5)*18*uBase,
            y:cPos.y-46*uBase+(Math.random()-0.5)*18*uBase,
            vx:14+Math.random()*16,vy:-16-Math.random()*12,maxLife:0.52,size:8.5,rot:0.25,vrot:1.6,
          })
        }
        if(cat.stateTimer>=cat.stateDuration){
          carrier.attempts++
          if(carrier.attempts>=carrier.targetBreakoutAttempt){
            // 2nd–4th attempt succeeds -> JAILBREAK!!
            releaseCagedCat(true)
          }else{
            // Latch holds for now -> tired sigh, try again soon!
            carrier.shake=2.6
            carrier.nextAttemptAt=carrier.trappedTime+7.5+Math.random()*3.5
            spawnParticle({kind:'question',x:cPos.x,y:cPos.y-92*uBase,vx:0,vy:-14,maxLife:1.05,size:12.5,rot:0.08,vrot:0})
            enterState(cat,'caged',0)
          }
        }
      }
    }else if(st==='carrier-guard'){
      const cPos=carrierPosition()
      if(!cPos||carrier.occupantId===null||carrier.occupantId===cat.id){
        enterState(cat,'sit-calm',2.4)
      }else{
        const uBase=0.78*s
        const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+64*s:136*s
        const guardX=clamp(Math.max(sbRight,cPos.x+96*s),sbRight,layout.width-84)
        const guardY=clamp(cPos.y-58*s,Math.max(layout.topbarBottom+104*u,138),layout.footerTop-20)
        const dx=guardX-cat.x
        const dy=guardY-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>14){
          if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
          targetSit=0.5
          targetWalk=1
          const stepDist=Math.min(dist,104*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.facing=cPos.x<cat.x?-1:1
          targetSit=1
          const trappedSib=cats[carrier.occupantId]
          const escapingNow=trappedSib&&trappedSib.state==='caged-escape'
          if(escapingNow){
            targetEarFold=-0.26
            targetHeadTilt=Math.sin(time*12)*0.12
            targetJumpY=Math.abs(Math.sin(time*7.5))*12*u
            targetTailWagAmp=0.50
            tailSpeed=9.0
          }else{
            targetEarFold=0.22
            targetHeadTilt=Math.sin(time*1.6)*0.12+0.08
            targetTailWagAmp=0.24
            tailSpeed=3.4
            carrier.guardHeartAccum+=dt
            if(carrier.guardHeartAccum>=2.2){
              carrier.guardHeartAccum=0
              spawnParticle({
                kind:'heart',x:(cat.x+cPos.x)*0.5,y:Math.min(cat.y,cPos.y-24*uBase)-54*u,
                vx:-8,vy:-18,maxLife:1.2,size:8.5,rot:-0.15,vrot:0.35,
              })
            }
          }
        }
      }
    }else if(st==='sibling-watch'){
      // Watching the sibling dangling in mid-air!
      if(!sib||!sib.dragActive){
        enterState(cat,'sit-calm',2.4)
      }else{
        const dx=sib.x-cat.x
        const dy=(sib.y-sib.jumpOffsetY-42*catU(sib))-(cat.y-52*u)
        const dist=Math.hypot(sib.x-cat.x,sib.y-cat.y)
        if(Math.abs(dx)>8)cat.facing=dx<0?-1:1
        if(dist>210*s){
          targetSit=0.5
          targetWalk=1
          const stepDist=Math.min(dist-155*s,98*dt)
          cat.x+=((sib.x-cat.x)/dist)*stepDist
          cat.y+=((sib.y-cat.y)/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          targetSit=1
          targetEarFold=-0.26
          targetHeadTilt=clamp(dy*0.0014,-0.22,0.14)
          targetTailWagAmp=0.36
          tailSpeed=5.8
        }
      }
    }else if(st==='box-watch'){
      // Curiously watching sibling inside the cardboard box
      if(box.phase!=='occupied'||!sib||sib.state!=='box-inside'){
        enterState(cat,'sit-calm',2.4)
      }else{
        const side=cat.x>=box.x?1:-1
        const tx=clamp(box.x+side*84*s,propBounds().minX,propBounds().maxX)
        const ty=clamp(box.y+6*s,propBounds().minY,propBounds().maxY)
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>14){
          if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
          targetSit=0.5
          targetWalk=1
          const stepDist=Math.min(dist,96*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.facing=box.x<cat.x?-1:1
          targetSit=1
          targetEarFold=-0.22
          targetHeadTilt=Math.sin(time*2.0)*0.18
          targetTailWagAmp=0.32
          tailSpeed=4.2
        }
      }
    }else if(st==='pair-cuddle-approach'){
      if(!sib||sib.state!=='sleeping'){
        enterState(cat,'sit-calm',2.4)
      }else{
        const side=cat.x<=sib.x?-1:1
        const tx=clamp(sib.x+side*74*s,propBounds().minX,propBounds().maxX)
        const ty=clamp(sib.y-4*s,propBounds().minY,propBounds().maxY)
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>10){
          if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
          targetSit=0.5
          targetWalk=1
          const stepDist=Math.min(dist,92*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.x=tx
          cat.y=ty
          cat.facing=sib.x<cat.x?-1:1
          cat.squashX=1.08
          cat.squashY=0.92
          spawnParticle({kind:'heart',x:(cat.x+sib.x)*0.5,y:Math.min(cat.y,sib.y)-68*u,vx:0,vy:-18,maxLife:1.25,size:9.5,rot:0,vrot:0.35})
          enterState(cat,'sleeping',sleepDurationForTone(cat))
        }
      }
    }else if(st==='pair-groom-approach'){
      if(!sib||(!isCatAwakeIdle(sib)&&sib.state!=='pair-groomee')){
        enterState(cat,'sit-calm',2.4)
      }else{
        const side=cat.x<=sib.x?-1:1
        const tx=clamp(sib.x+side*68*s,propBounds().minX,propBounds().maxX)
        const ty=clamp(sib.y+2*s,propBounds().minY,propBounds().maxY)
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>10){
          if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
          targetSit=0.5
          targetWalk=1
          const stepDist=Math.min(dist,98*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.x=tx
          cat.y=ty
          cat.facing=sib.x<cat.x?-1:1
          sib.facing=cat.x<sib.x?-1:1
          enterState(cat,'pair-groomer',3.5)
          enterState(sib,'pair-groomee',3.5)
        }
      }
    }else if(st==='pair-groomer'){
      if(!sib||sib.state!=='pair-groomee'){
        enterState(cat,'sit-calm',2.6)
      }else{
        cat.facing=sib.x<cat.x?-1:1
        targetSit=1
        targetGroom=1
        cat.groomPhase+=dt*7.6
        targetHeadTilt=0.07+Math.sin(cat.groomPhase)*0.08
        targetEarFold=0.25
        targetBlushBoost=0.8
        targetTailWagAmp=0.26
        tailSpeed=4.0
        cat.pairSpawnAccum+=dt
        if(cat.pairSpawnAccum>=0.75){
          cat.pairSpawnAccum=0
          spawnParticle({
            kind:Math.random()>0.4?'heart':'purr',
            x:(cat.x+sib.x)*0.5+(Math.random()-0.5)*16,
            y:Math.min(cat.y,sib.y)-70*u,
            vx:(Math.random()-0.5)*10,vy:-20,maxLife:1.15,size:9,rot:(Math.random()-0.5)*0.3,vrot:0.4,
          })
        }
        if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-happy',3.2)
      }
    }else if(st==='pair-groomee'){
      if(!sib||sib.state!=='pair-groomer'){
        enterState(cat,'loaf-happy',3.0)
      }else{
        cat.facing=sib.x<cat.x?-1:1
        targetSit=0
        targetEarFold=0.48
        targetBlushBoost=1.0
        targetHeadTilt=Math.sin(time*4.0)*0.09
        targetTailWagAmp=0.36
        tailSpeed=5.5
        if(cat.stateTimer>=cat.stateDuration)enterState(cat,'knead',2.8)
      }
    }else if(st==='pair-tag-runner'){
      // Bounding playfully across the 2D plane while sibling chases!
      if(!sib||sib.state!=='pair-tag-chaser'){
        enterState(cat,'loaf-happy',2.8)
      }else{
        cat.pairWaypointTimer-=dt
        const dx=cat.pairTargetX-cat.x
        const dy=cat.pairTargetY-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist<28||cat.pairWaypointTimer<=0){
          const b=propBounds()
          cat.pairTargetX=clamp(b.minX+Math.random()*(b.maxX-b.minX),b.minX+24,b.maxX-24)
          cat.pairTargetY=clamp(b.minY+24+Math.random()*(b.maxY-b.minY-24),b.minY+20,b.maxY-10)
          cat.pairWaypointTimer=1.25
        }
        if(dist>4){
          if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
          targetSit=0.5
          targetWalk=1
          targetRun=1
          targetTailWagAmp=0.52
          tailSpeed=9.0
          const stepDist=Math.min(dist,176*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(106*s*cat.scaleMul)
          cat.pawPrintDist+=stepDist
          if(cat.pawPrintDist>=32){
            cat.pawPrintDist=0
            spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:0.9,size:3.2,rot:Math.atan2(dy,dx),vrot:0})
          }
        }
        if(cat.stateTimer>=cat.stateDuration){
          cat.squashX=1.12
          cat.squashY=0.88
          spawnParticle({kind:'heart',x:cat.x,y:cat.y-64*u,vx:0,vy:-20,maxLife:1.1,size:8.5,rot:0,vrot:0.4})
          enterState(cat,'belly-roll',3.2)
        }
      }
    }else if(st==='pair-tag-chaser'){
      if(!sib||sib.state!=='pair-tag-runner'){
        enterState(cat,'sit-calm',2.8)
      }else{
        const dx=sib.x-cat.x
        const dy=sib.y-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        if(dist>62*s){
          targetSit=0.5
          targetWalk=1
          targetRun=1
          targetEarFold=-0.22
          targetTailWagAmp=0.50
          tailSpeed=9.2
          const stepDist=Math.min(dist-48*s,166*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(106*s*cat.scaleMul)
        }else{
          targetSit=1
          targetSwat=0.8
          spawnParticle({kind:'sparkle',x:(cat.x+sib.x)*0.5,y:cat.y-48*u,vx:0,vy:-18,maxLife:0.5,size:6.5,rot:0.2,vrot:1.6})
          cat.squashX=1.10
          cat.squashY=0.90
          enterState(sib,'belly-roll',3.2)
          enterState(cat,'loaf-happy',3.2)
        }
        if(cat.stateTimer>=cat.stateDuration){
          enterState(cat,'loaf-happy',3.0)
        }
      }
    }else if(st==='steal-approach'){
      cat.catOnForeground=true
      const side=cat.x>=steal.origCx?1:-1
      const targetX=clamp(steal.origCx+side*(steal.origW*0.5+24*u),62,layout.width-62)
      const targetY=clamp(steal.origCy+32*u,layout.topbarBottom+68,layout.footerTop-14)
      const dx=targetX-cat.x
      const dy=targetY-cat.y
      const dist=Math.hypot(dx,dy)
      if(dist>12){
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        targetWalk=1
        targetRun=dist>80*s?1:0
        targetSit=0.5
        targetEarFold=-0.24
        targetTailWagAmp=0.48
        tailSpeed=8.5
        const spd=targetRun>0?185:125
        const stepDist=Math.min(dist,spd*dt)
        cat.x+=(dx/dist)*stepDist
        cat.y+=(dy/dist)*stepDist
        cat.pawCycles+=stepDist/((targetRun>0?108:66)*s*cat.scaleMul)
      }else{
        cat.facing=steal.origCx<cat.x?-1:1
        cat.squashX=1.12
        cat.squashY=0.88
        enterState(cat,'steal-grab',0.34)
      }
    }else if(st==='steal-grab'){
      cat.catOnForeground=true
      cat.facing=steal.origCx<cat.x?-1:1
      targetSit=1
      targetMouthOpen=0.78
      targetHeadTilt=cat.facing*0.08
      targetTailWagAmp=0.45
      tailSpeed=8.0
      if(!steal.grabbed&&cat.stateTimer>=0.14){
        steal.grabbed=true
        const mouthX=cat.x-cat.facingScale*32*u
        const mouthY=cat.y-44*u
        steal.onUpdate?.({phase:'carrying',dx:mouthX-steal.origCx,dy:mouthY-steal.origCy-6,rot:-cat.facing*7})
        spawnParticle({kind:'sparkle',x:steal.origCx,y:steal.origCy-10,vx:0,vy:-18,maxLife:0.55,size:7.5,rot:0.2,vrot:1.8})
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'steal-carry',0)
    }else if(st==='steal-carry'){
      cat.catOnForeground=true
      const carryTargetX=clamp(steal.stashX+36*u,70,layout.width-70)
      const carryTargetY=clamp(steal.stashY+18*u,layout.topbarBottom+68,layout.footerTop-16)
      const dx=carryTargetX-cat.x
      const dy=carryTargetY-cat.y
      const dist=Math.hypot(dx,dy)
      if(dist>10){
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        targetWalk=1
        targetRun=dist>100*s?1:0
        targetSit=0.5
        targetMouthOpen=0.45
        targetBlushBoost=0.6
        targetTailWagAmp=0.48
        tailSpeed=7.8
        const spd=targetRun>0?162:118
        const stepDist=Math.min(dist,spd*dt)
        cat.x+=(dx/dist)*stepDist
        cat.y+=(dy/dist)*stepDist
        cat.pawCycles+=stepDist/((targetRun>0?108:66)*s*cat.scaleMul)
        const mouthX=cat.x-cat.facingScale*36*u
        const mouthY=cat.y-46*u-Math.abs(Math.sin(cat.pawCycles*Math.PI*2))*5*u
        const swingRot=Math.sin(cat.pawCycles*Math.PI*4)*6.5-cat.facing*5
        steal.onUpdate?.({phase:'carrying',dx:mouthX-steal.origCx,dy:mouthY-steal.origCy,rot:swingRot})
        cat.pawPrintDist+=stepDist
        if(cat.pawPrintDist>=32){
          cat.pawPrintDist=0
          spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:0.9,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
        }
      }else{
        cat.facing=-1
        cat.squashX=1.10
        cat.squashY=0.90
        steal.onUpdate?.({phase:'stashed',dx:steal.stashX-steal.origCx,dy:steal.stashY-steal.origCy,rot:-5.5})
        spawnParticle({kind:'heart',x:cat.x-14*u,y:cat.y-76*u,vx:0,vy:-20,maxLife:1.1,size:9,rot:0,vrot:0.4})
        enterState(cat,'steal-guard',0)
      }
    }else if(st==='steal-guard'){
      cat.catOnForeground=true
      cat.facing=-1
      targetSit=1
      targetBlushBoost=0.75
      targetTailWagAmp=0.38
      tailSpeed=4.8
      targetHeadTilt=Math.sin(time*1.8)*0.09
      steal.guardSparkleAccum+=dt
      if(steal.guardSparkleAccum>=2.4){
        steal.guardSparkleAccum=0
        spawnParticle({
          kind:Math.random()>0.45?'sparkle':'heart',
          x:steal.stashX+(Math.random()-0.5)*28*u,y:steal.stashY-18*u,
          vx:(Math.random()-0.5)*10,vy:-16,maxLife:0.95,size:7.5,rot:0.2,vrot:1.2,
        })
      }
    }else if(st==='steal-return'){
      targetSit=1
      targetStartle=clamp(1-cat.stateTimer/0.38,0,1)
      targetEarFold=0.32*targetStartle
      targetHeadTilt=-0.12*targetStartle
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
    }else if(st==='hop-to-front'){
      if(cat.stateTimer<0.22){
        const p=clamp(cat.stateTimer/0.22,0,1)
        targetSit=0.35
        targetHeadDrop=0.14*p
        targetEarFold=-0.26
        targetTailWagAmp=0.45
        tailSpeed=8.5
        cat.squashX=lerp(1,1.18,p)
        cat.squashY=lerp(1,0.80,p)
      }else if(cat.stateTimer<0.72){
        const arcT=clamp((cat.stateTimer-0.22)/0.50,0,1)
        const arc=Math.sin(arcT*Math.PI)
        targetWalk=1
        targetRun=1
        targetSit=0.5
        targetEarFold=-0.28
        targetTailWagAmp=0.52
        tailSpeed=9.5
        cat.pawCycles=0.62+arcT*0.42
        targetJumpY=arc*78*u
        cat.jumpOffsetY=targetJumpY
        targetDepthScale=1+arc*0.14
        if(arcT<0.18){cat.squashX=0.86;cat.squashY=1.18}
        if(!cat.hopApexSwitched&&arcT>=0.45){
          cat.hopApexSwitched=true
          cat.catOnForeground=true
          spawnParticle({kind:'sparkle',x:cat.x-14*u,y:cat.y-targetJumpY-68*u,vx:-18,vy:-18,maxLife:0.65,size:7.5,rot:0.2,vrot:1.8})
          spawnParticle({kind:'sparkle',x:cat.x+18*u,y:cat.y-targetJumpY-62*u,vx:16,vy:-16,maxLife:0.6,size:6.5,rot:0.5,vrot:-1.6})
        }
      }else{
        targetSit=cat.hopResumeState==='sit-calm'?1:0
        targetBlushBoost=0.65
        targetTailWagAmp=0.38
        tailSpeed=5.5
        if(!cat.hopLanded){
          cat.hopLanded=true
          cat.squashX=1.20
          cat.squashY=0.82
          spawnParticle({kind:'heart',x:cat.x+(Math.random()-0.5)*22*u,y:cat.y-74*u,vx:(Math.random()-0.5)*14,vy:-22,maxLife:1.05,size:8.5,rot:0,vrot:0.4})
        }
        if(cat.stateTimer>=cat.stateDuration){
          enterState(cat,cat.hopResumeState,cat.hopResumeState==='sleeping'?sleepDurationForTone(cat):3.4)
        }
      }
    }else if(st==='hop-to-back'){
      if(cat.stateTimer<0.20){
        const p=clamp(cat.stateTimer/0.20,0,1)
        targetSit=0.35
        targetEarFold=-0.20
        cat.squashX=lerp(1,1.14,p)
        cat.squashY=lerp(1,0.84,p)
      }else if(cat.stateTimer<0.66){
        const arcT=clamp((cat.stateTimer-0.20)/0.46,0,1)
        const arc=Math.sin(arcT*Math.PI)
        targetWalk=1
        targetRun=1
        targetSit=0.5
        cat.pawCycles=0.62+arcT*0.40
        targetJumpY=arc*64*u
        cat.jumpOffsetY=targetJumpY
        targetDepthScale=1-arc*0.09
        if(!cat.hopApexSwitched&&arcT>=0.50){
          cat.hopApexSwitched=true
          cat.catOnForeground=false
        }
      }else{
        targetSit=1
        if(!cat.hopLanded){
          cat.hopLanded=true
          cat.squashX=1.14
          cat.squashY=0.88
        }
        if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',3.4)
      }
    }else if(st==='entry-peek'){
      cat.facing=-1
      cat.y=home.y
      const hiddenX=layout.width+84*u
      const peekX=layout.width+14*u
      if(cat.stateTimer<0.26){
        const t=clamp(cat.stateTimer/0.26,0,1)
        const ease=1-Math.pow(1-t,3)
        cat.x=lerp(hiddenX,peekX,ease)
        targetEarFold=-0.22
        targetHeadTilt=-0.04
        targetRubX=-3
        targetRubY=-2
        cat.peekLookX=-2.2
        cat.peekLookY=-1.2
        targetTailWagAmp=0.14
      }else if(cat.stateTimer<0.58){
        cat.x=peekX
        targetEarFold=-0.24
        targetHeadTilt=-0.12
        targetRubX=-6.5
        targetRubY=-4.5
        cat.peekLookX=-2.8
        cat.peekLookY=-2.1
        targetTailWagAmp=0.22
        if(!cat.entryPeekSparkled&&cat.stateTimer>0.34){
          cat.entryPeekSparkled=true
          spawnParticle({kind:'sparkle',x:cat.x-58*u,y:cat.y-88*u,vx:-10,vy:-16,maxLife:0.55,size:6.5,rot:0.25,vrot:1.4})
        }
      }else if(cat.stateTimer<0.86){
        cat.x=peekX-3*u
        targetEarFold=-0.18
        targetHeadTilt=0.10
        targetRubX=-4.5
        targetRubY=3.2
        cat.peekLookX=-2.4
        cat.peekLookY=1.9
        targetTailWagAmp=0.28
        tailSpeed=4.8
      }else{
        const p=clamp((cat.stateTimer-0.86)/Math.max(0.01,cat.stateDuration-0.86),0,1)
        cat.x=peekX-3*u+Math.sin(p*Math.PI)*9*u
        targetEarFold=-0.30
        targetHeadTilt=-0.05
        targetRubX=4*p
        targetRubY=2.5*p
        cat.peekLookX=-2.8
        cat.peekLookY=0.3
        targetTailWagAmp=0.40
        tailSpeed=7.6
        if(!cat.entryPeekSpotted){
          cat.entryPeekSpotted=true
          cat.squashX=1.10
          cat.squashY=0.90
          spawnParticle({kind:'sparkle',x:cat.x-46*u,y:cat.y-92*u,vx:-8,vy:-20,maxLife:0.52,size:7.5,rot:0.15,vrot:1.8})
        }
      }
      if(cat.stateTimer>=cat.stateDuration){
        cat.entryRunStartDist=Math.max(120,cat.x-home.x)
        cat.squashX=0.88
        cat.squashY=1.14
        cat.walkBlend=0.72
        cat.runBlend=1
        enterState(cat,'entry-run',0)
      }
    }else if(st==='entry-run'){
      targetSit=0.5
      targetWalk=1
      targetRun=1
      targetEarFold=-0.18
      targetTailWagAmp=0.42
      tailSpeed=8.4
      cat.facing=-1
      const dx=home.x-cat.x
      const dist=Math.abs(dx)
      if(dist>3){
        const baseSpeed=Math.max(230,cat.entryRunStartDist/(cat.id===0?0.68:0.82))
        const decel=clamp(dist/58,0.46,1)
        const stepDist=Math.min(dist,baseSpeed*decel*dt)
        cat.x-=stepDist
        cat.y=home.y
        cat.pawCycles+=stepDist/(110*s*cat.scaleMul)
        cat.pawPrintDist+=stepDist
        if(cat.pawPrintDist>=26){
          cat.pawPrintDist=0
          spawnParticle({kind:'paw',x:cat.x+10*u,y:cat.y+2,vx:0,vy:0,maxLife:0.9,size:3.5,rot:Math.PI,vrot:0})
        }
        if(Math.random()<dt*5.5){
          spawnParticle({
            kind:'sparkle',x:cat.x+24*u+(Math.random()-0.5)*14,y:cat.y-22*u+(Math.random()-0.5)*16,
            vx:16+Math.random()*14,vy:-12-Math.random()*12,maxLife:0.45,size:4.6,rot:Math.random()*Math.PI,vrot:1.6,
          })
        }
      }else{
        cat.x=home.x
        cat.y=home.y
        cat.facing=cat.id===1?1:-1
        cat.squashX=1.15
        cat.squashY=0.87
        if(isPrelude){
          enterState(cat,'entry-settle',0.52)
        }else{
          // Companion kitten arrives cheerfully beside Siamese -> cute meow greeting!
          spawnParticle({kind:'heart',x:cat.x+12*u,y:cat.y-76*u,vx:6,vy:-22,maxLife:1.15,size:9,rot:0.15,vrot:0.4})
          enterState(cat,'sit-meow',1.8)
        }
      }
    }else if(st==='entry-settle'){
      cat.x=home.x
      cat.y=home.y
      cat.facing=-1
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      targetHeadDrop=lerp(0.08,0.36,p)
      targetEarFold=lerp(0.02,0.16,p)
      targetTailWagAmp=lerp(0.2,0.05,p)
      tailSpeed=1.4
      if(cat.stateTimer>=cat.stateDuration){
        cat.squashX=1.08
        cat.squashY=0.92
        entryRippleProgress=0.001
        enterState(cat,'entry-ripple',0.64)
      }
    }else if(st==='entry-ripple'){
      cat.x=home.x
      cat.y=home.y
      cat.facing=-1
      targetHeadDrop=0.36
      targetEarFold=0.16
      targetTailWagAmp=0.05
      tailSpeed=1.0
      entryRippleProgress=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      if(entryRippleProgress>=1&&!preludeSignalled){
        preludeSignalled=true
        options?.entrancePrelude?.onCovered()
      }
    }else if(st==='sit-calm'){
      targetSit=1
      targetHeadTilt=Math.sin(time*1.1+cat.id)*0.022
      if(cat.gazeStage>=1&&pointer.inside){
        targetEarFold=-0.22
        targetHeadTilt=clamp((pointer.y-(cat.y-48*s))*0.0014,-0.14,0.14)
      }
      if(!isUserBusy()&&yarnOffer?.catId!==cat.id&&sharedYawn?.listener!==cat.id&&cat.actionGapTimer<=0&&cat.stateTimer>=cat.stateDuration){
        const lively=cat.breed==='ginger'
        const cur=activeSeason()
        const night=isNight()
        type SitNext='yawn'|'head-tilt'|'groom'|'loaf-happy'|'sit-meow'|'chase-tail'|'startle'|'spring-sneeze'|'summer-cool'|'autumn-leaf-hop'|'winter-snow-shake'
        let weights:[SitNext,number][]
        if(night){
          weights=[
            ['yawn',cur==='winter'?3.2:cur==='spring'?2.8:cur==='summer'?1.8:(lively?2.2:2.8)],
            ['head-tilt',cur==='autumn'||cur==='spring'?2.4:2.0],
            ['groom',cur==='summer'?2.4:1.9],
            ['loaf-happy',cur==='winter'?3.2:cur==='summer'?0.9:1.6],
            ['chase-tail',cur==='summer'?1.6:cur==='autumn'?1.4:0.4],
            ['startle',0.8],
            ...(cur==='spring'?[['spring-sneeze',1.15] as [SitNext,number]]:[]),
            ...(cur==='summer'?[['summer-cool',0.75] as [SitNext,number]]:[]),
            ...(cur==='autumn'?[['autumn-leaf-hop',1.15] as [SitNext,number]]:[]),
            ...(cur==='winter'?[['winter-snow-shake',1.25] as [SitNext,number]]:[]),
          ]
        }else{
          weights=[
            ['sit-meow',cur==='spring'?2.6:(lively?2.4:2.0)],
            ['groom',cur==='summer'?2.8:cur==='autumn'?2.0:1.8],
            ['chase-tail',cur==='winter'?0.7:cur==='summer'?1.0:cur==='autumn'?2.6:(lively?2.5:2.1)],
            ['head-tilt',cur==='spring'||cur==='autumn'?2.2:1.6],
            ['yawn',cur==='spring'||cur==='winter'?1.9:cur==='summer'?2.0:1.1],
            ['loaf-happy',cur==='winter'?2.8:cur==='summer'?0.7:1.0],
            ['startle',0.7],
            ...(cur==='spring'?[['spring-sneeze',1.65] as [SitNext,number]]:[]),
            ...(cur==='summer'?[['summer-cool',1.95] as [SitNext,number]]:[]),
            ...(cur==='autumn'?[['autumn-leaf-hop',1.75] as [SitNext,number]]:[]),
            ...(cur==='winter'?[['winter-snow-shake',1.65] as [SitNext,number]]:[]),
          ]
        }
        const next=pickWeighted(weights)
        if(next==='yawn')enterState(cat,'yawn',night?2.75:2.5)
        else if(next==='head-tilt')enterState(cat,'head-tilt',night?3.0:2.6)
        else if(next==='groom')enterState(cat,'groom',night?3.0:3.2)
        else if(next==='loaf-happy')enterState(cat,'loaf-happy',cur==='winter'?3.8:2.8)
        else if(next==='sit-meow')enterState(cat,'sit-meow',1.85)
        else if(next==='chase-tail')enterState(cat,'chase-tail',2.6)
        else if(next==='spring-sneeze')enterState(cat,'spring-sneeze',2.2)
        else if(next==='summer-cool')enterState(cat,'summer-cool',2.8)
        else if(next==='autumn-leaf-hop')enterState(cat,'autumn-leaf-hop',2.1)
        else if(next==='winter-snow-shake')enterState(cat,'winter-snow-shake',1.9)
        else{cat.squashX=0.86;cat.squashY=1.18;enterState(cat,'startle',1.45)}
      }
    }else if(st==='groom'){
      targetSit=1
      targetGroom=1
      cat.groomPhase+=dt*7.8
      targetHeadTilt=0.06+Math.sin(cat.groomPhase)*0.07
      targetEarFold=Math.max(0,Math.sin(cat.groomPhase*0.5))*0.34
      targetTailWagAmp=0.12
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-happy',3.2)
    }else if(st==='head-tilt'){
      targetSit=1
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      const tiltEnv=p<0.2?p/0.2:p<0.8?1:clamp((1-p)/0.2,0,1)
      targetHeadTilt=0.25*tiltEnv
      targetEarFold=-0.22*tiltEnv
      targetTailWagAmp=0.42
      tailSpeed=2.4
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-happy',3.0)
    }else if(st==='chase-tail'){
      targetSit=1
      cat.tailChaseSpin+=dt*8.5
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      if(p<0.76){
        cat.facing=Math.sin(cat.tailChaseSpin)>=0?1:-1
        targetJumpY=Math.abs(Math.sin(cat.tailChaseSpin*1.4))*14*u
        targetHeadTilt=cat.facing*0.14
        targetTailWagAmp=0.58
        tailSpeed=9.5
      }else{
        cat.facing=-1
        targetTailWagAmp=0.14
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
    }else if(st==='startle'){
      targetSit=1
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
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
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-happy',3.2)
    }else if(st==='knead'){
      targetKnead=1
      cat.kneadPhase+=dt*4.6
      targetHeadTilt=Math.sin(cat.kneadPhase*0.5)*0.055
      targetEarFold=0.35
      targetBlushBoost=0.85
      targetTailWagAmp=0.22
      tailSpeed=2.8
      cat.kneadPurrAccum+=dt
      if(cat.kneadPurrAccum>=0.75){
        cat.kneadPurrAccum=0
        spawnParticle({
          kind:Math.random()>0.4?'purr':'heart',
          x:cat.x+(Math.random()-0.5)*34*u,y:cat.y-68*u,
          vx:(Math.random()-0.5)*10,vy:-18,maxLife:1.05,size:9.5,rot:0,vrot:0.3,
        })
      }
      if(cat.stateTimer>=cat.stateDuration)startNap(cat)
    }else if(st==='belly-roll'){
      targetBelly=stepBellyRoll(cat,dt)
      cat.bellyPhase+=dt*2.4
      targetBlushBoost=0.9
      targetTailWagAmp=0.32
      tailSpeed=4.2
      if(cat.stateTimer>=cat.stateDuration){
        cat.squashX=1.018
        cat.squashY=0.985
        enterState(cat,'loaf-happy',3.0)
      }
    }else if(st==='spring-sneeze'){
      // 春 · 鼻尖落花小喷嚏
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      targetSit=1
      if(p<0.44){
        targetEarFold=-0.20
        targetHeadTilt=0.14*Math.sin(p/0.44*Math.PI*0.7)
        targetTailWagAmp=0.14
      }else if(p<0.54){
        const ip=(p-0.44)/0.10
        targetHeadDrop=-0.16*ip
        targetEarFold=0.18*ip
        cat.squashX=lerp(1,0.93,ip)
        cat.squashY=lerp(1,1.09,ip)
      }else if(p<0.70){
        const sp=(p-0.54)/0.16
        const jolt=Math.sin(sp*Math.PI)
        targetHeadDrop=0.36*jolt
        targetEarFold=0.48*jolt
        targetMouthOpen=0.45*jolt
        targetTailWagAmp=0.42
        tailSpeed=9.0
        cat.squashX=1+0.16*jolt
        cat.squashY=1-0.14*jolt
        if(!cat.seasonalTriggerDone){
          cat.seasonalTriggerDone=true
          const noseX=cat.x-cat.facingScale*28*u
          const noseY=cat.y-66*u
          for(let k=0;k<3;k++){
            spawnParticle({
              kind:'petal',
              x:noseX,
              y:noseY+(k-1)*3*u,
              vx:-cat.facingScale*(48+Math.random()*38),
              vy:-22-Math.random()*28,
              maxLife:1.05+Math.random()*0.35,
              size:8.5+Math.random()*2.5,
              rot:Math.random()*Math.PI,
              vrot:(Math.random()-0.5)*5,
            })
          }
          spawnParticle({
            kind:'mist',
            x:noseX-cat.facingScale*6*u,
            y:noseY,
            vx:-cat.facingScale*36,
            vy:-10,
            maxLife:0.65,
            size:9.5,
            rot:0,
            vrot:0,
          })
        }
      }else{
        targetBlushBoost=0.72
        targetTailWagAmp=0.22
        tailSpeed=3.4
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
    }else if(st==='summer-cool'){
      // 夏 · 摊凉散热 + 抖耳赶小飞虫
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      targetSit=0
      targetHeadDrop=0.18
      targetBlushBoost=0.55
      targetTailWagAmp=0.10
      tailSpeed=1.6
      cat.squashX=lerp(cat.squashX,1.07,Math.min(1,dt*5))
      cat.squashY=lerp(cat.squashY,0.93,Math.min(1,dt*5))
      // Cute subtle cooling pant
      const pantWave=Math.sin(cat.stateTimer*11.5)
      if(p>0.12&&p<0.86)targetMouthOpen=Math.max(0,pantWave)*0.32
      // Two crisp ear-twitch snaps when the summer speck zips past
      const twitch1=p>0.34&&p<0.44?Math.sin(((p-0.34)/0.10)*Math.PI):0
      const twitch2=p>0.58&&p<0.68?Math.sin(((p-0.58)/0.10)*Math.PI):0
      const twitch=Math.max(twitch1,twitch2)
      if(twitch>0.01){
        targetEarFold=0.46*twitch
        targetHeadTilt=0.09*twitch*(twitch1>0?1:-1)
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'belly-roll',3.2)
    }else if(st==='autumn-leaf-hop'){
      // 秋 · 踩落叶炸毛小跳
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      if(p<0.24){
        const cp=p/0.24
        targetSit=0.6
        targetHeadDrop=0.16*cp
        targetEarFold=-0.24
        cat.squashX=lerp(1,1.12,cp)
        cat.squashY=lerp(1,0.88,cp)
        targetTailWagAmp=0.45
        tailSpeed=8.5
      }else if(p<0.58){
        const hp=(p-0.24)/0.34
        targetSit=0.5
        targetJumpY=Math.sin(hp*Math.PI)*38*u
        targetStartle=0.82*Math.sin(hp*Math.PI)
        targetEarFold=-0.28
        targetTailWagAmp=0.58
        tailSpeed=10.5
        if(!cat.seasonalTriggerDone){
          cat.seasonalTriggerDone=true
          for(let k=0;k<4;k++){
            const side=k%2===0?-1:1
            spawnParticle({
              kind:'maple',
              x:cat.x+side*(10+Math.random()*16)*u,
              y:cat.y-4*u,
              vx:side*(34+Math.random()*32),
              vy:-(36+Math.random()*32),
              maxLife:1.05+Math.random()*0.35,
              size:9+Math.random()*3,
              rot:(Math.random()-0.5)*2,
              vrot:side*(3.2+Math.random()*2.5),
            })
          }
          spawnParticle({kind:'sparkle',x:cat.x,y:cat.y-64*u,vx:0,vy:-18,maxLife:0.55,size:7,rot:0.2,vrot:1.8})
        }
      }else{
        targetSit=1
        targetBlushBoost=0.72
        targetTailWagAmp=0.46
        tailSpeed=6.2
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
    }else if(st==='winter-snow-shake'){
      // 冬 · 头顶抖雪 + 暖团回缩
      const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
      targetSit=1
      if(p<0.30){
        targetEarFold=0.18
        targetHeadTilt=0.06
        targetTailWagAmp=0.10
      }else if(p<0.68){
        const sp=(p-0.30)/0.38
        const decay=1-sp*0.55
        targetHeadTilt=Math.sin(sp*Math.PI*6.5)*0.27*decay
        targetEarFold=0.38+Math.abs(Math.sin(sp*Math.PI*6.5))*0.24*decay
        targetTailWagAmp=0.28
        tailSpeed=7.5
        if(!cat.seasonalTriggerDone){
          cat.seasonalTriggerDone=true
          for(let k=0;k<6;k++){
            const a=(k/6)*Math.PI*2+Math.random()*0.4
            spawnParticle({
              kind:'snow',
              x:cat.x+(Math.random()-0.5)*22*u,
              y:cat.y-88*u,
              vx:Math.cos(a)*(32+Math.random()*34),
              vy:Math.sin(a)*18-24-Math.random()*18,
              maxLife:0.95+Math.random()*0.35,
              size:7.5+Math.random()*2.5,
              rot:Math.random()*Math.PI,
              vrot:(Math.random()-0.5)*4,
            })
          }
          spawnParticle({kind:'sparkle',x:cat.x,y:cat.y-92*u,vx:0,vy:-16,maxLife:0.48,size:6.2,rot:0.2,vrot:2.0})
        }
      }else{
        targetSit=0
        targetBlushBoost=0.65
        targetTailWagAmp=0.12
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-happy',3.8)
    }else if(st==='hold-pet'){
      targetKnead=0.75
      cat.kneadPhase+=dt*4.8
      cat.purrRipplePhase=(cat.purrRipplePhase+dt*0.95)%1||0.02
      targetEarFold=0.52
      targetBlushBoost=1.0
      targetHeadTilt=Math.sin(time*4.5)*0.08
      targetTailWagAmp=0.42
      tailSpeed=6.2
      cat.holdPetAccum+=dt
      if(cat.holdPetAccum>=0.38){
        cat.holdPetAccum=0
        spawnParticle({
          kind:Math.random()>0.35?'heart':'purr',
          x:cat.x+(Math.random()-0.5)*46*u,y:cat.y-66*u,
          vx:(Math.random()-0.5)*14,vy:-24,maxLife:1.15,size:9.5,rot:(Math.random()-0.5)*0.3,vrot:0.4,
        })
      }
    }else if(st==='tsundere-swat'){
      if(cat.stateTimer<0.42){
        targetSit=1
        targetSwat=Math.sin((cat.stateTimer/0.42)*Math.PI)
        targetEarFold=0.42
        targetBlushBoost=0.65
        targetTailWagAmp=0.5
        tailSpeed=9.0
      }else{
        const dx=cat.tsundereTargetX-cat.x
        if(Math.abs(dx)>5){
          cat.facing=dx<0?-1:1
          targetWalk=1
          targetRun=1
          targetSit=0.5
          const stepDist=Math.min(Math.abs(dx),165*dt)
          cat.x+=Math.sign(dx)*stepDist
          cat.pawCycles+=stepDist/(100*s*cat.scaleMul)
        }else{
          cat.facing=pointer.x<cat.x?-1:1
          targetSit=1
          targetHeadTilt=-0.10
          targetEarFold=0.35
          if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',3.0)
        }
      }
    }else if(st==='butterfly-play'){
      if(butterfly.phase!=='flutter'){
        cat.butterflyWalking=false
        enterState(cat,'sit-calm',2.4)
      }else{
        const b=propBounds()
        cat.facing=butterfly.x<cat.x?-1:1
        targetEarFold=-0.24
        targetHeadTilt=clamp((butterfly.y-(cat.y-70*u))*0.0025,-0.22,0.12)
        targetTailWagAmp=0.48
        tailSpeed=8.2
        const dx=butterfly.x-cat.x
        const desiredY=clamp(butterfly.baseY+72*s,b.minY+12,b.maxY)
        const dy=desiredY-cat.y
        const dist=Math.hypot(dx,dy)
        // Hysteresis + walk-gated motion so cat walks properly instead of sliding in sit pose
        if(!cat.butterflyWalking&&(Math.abs(dx)>74*s||Math.abs(dy)>42*s))cat.butterflyWalking=true
        else if(cat.butterflyWalking&&Math.abs(dx)<=48*s&&Math.abs(dy)<=24*s)cat.butterflyWalking=false

        if(cat.butterflyWalking&&dist>1){
          targetWalk=1
          targetSit=0.5
          const walkGain=clamp((cat.walkBlend-0.28)/0.32,0,1)
          const stepDist=Math.min(dist,110*dt*walkGain)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          targetSit=1
          const swatIdx=Math.floor(cat.stateTimer/1.15)
          const sub=cat.stateTimer%1.15
          if(sub<0.42){
            targetJumpY=Math.sin((sub/0.42)*Math.PI)*34*u
            targetSwat=Math.sin((sub/0.42)*Math.PI)
            if(swatIdx!==cat.butterflySwatMark){
              cat.butterflySwatMark=swatIdx
              butterfly.swats++
              butterfly.vx=(butterfly.x>=cat.x?1:-1)*115
              spawnParticle({kind:'sparkle',x:butterfly.x,y:butterfly.y,vx:0,vy:-18,maxLife:0.5,size:6.5,rot:0.2,vrot:1.8})
            }
          }
        }
        if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
      }
    }else if(st==='yarn-chase'){
      if(yarn.phase==='none'||yarn.phase==='exit'){
        enterState(cat,'sit-calm',2.5)
      }else if(yarnAim.active){
        // Eagerly crouch/sit & watch the held yarn ball while user aims their flick!
        if(Math.abs(yarn.x-cat.x)>4)cat.facing=yarn.x<cat.x?-1:1
        targetSit=1
        targetEarFold=-0.22
        targetTailWagAmp=0.44
        tailSpeed=8.8
      }else if(yarnResumeDelay>0){
        targetSit=1
        targetTailWagAmp=0.14
      }else{
        const dx=yarn.x-cat.x
        const dy=(yarn.y+10*s)-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        if(dist>48*s){
          targetWalk=1
          targetRun=dist>105*s?1:0
          targetSit=0.5
          const spd=targetRun>0?158:106
          const stepDist=Math.min(Math.max(0,dist-40*s),spd*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/((targetRun>0?108:66)*s*cat.scaleMul)
        }else{
          targetSit=1
          targetSwat=1
          yarn.bats++
          yarnLastBatter=cat.id
          // Two-cat pass: aim yarn ball in 2D toward idle sibling if available!
          const canPass=sib!==null&&isCatAwakeIdle(sib)&&Math.hypot(sib.x-cat.x,sib.y-cat.y)>70*s
          const batSpeed=195+Math.random()*60
          let bdx=canPass&&sib?(sib.x-yarn.x):(dx||cat.facing)
          let bdy=canPass&&sib?((sib.y-14*s)-yarn.y):(dy+(Math.random()-0.5)*46)
          const bLen=Math.hypot(bdx,bdy)
          if(bLen>1){bdx/=bLen;bdy/=bLen}else{bdx=cat.facing;bdy=0}
          yarn.vx=bdx*batSpeed
          yarn.vy=bdy*batSpeed
          yarn.phase='rolling'
          yarn.timer=0
          cat.squashX=0.92
          cat.squashY=1.10
          spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y-10*u,vx:bdx*20,vy:bdy*20-16,maxLife:0.5,size:6.5,rot:0.3,vrot:1.7})
          if(canPass&&sib&&yarn.bats<4){
            enterState(cat,'sit-calm',2.2)
            enterState(sib,'yarn-chase',0)
          }else if(yarn.bats>=(activeCatCount()>1?4:3)){
            yarn.phase='exit'
            yarn.vx=(bdx>=0?1:-1)*240
            yarn.vy=bdy*90
            enterState(cat,'sit-calm',2.6)
          }
        }
      }
    }else if(st==='leaf-catch'){
      if(leaf.phase==='none'||leaf.phase==='blow'){
        cat.leafWalking=false
        enterState(cat,'sit-calm',2.4)
      }else if(leaf.phase==='falling'){
        const dx=leaf.x-cat.x
        const dy=(leaf.groundY+4)-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>6)cat.facing=dx<0?-1:1
        // Hysteresis + walk-gated motion: never glide/slide sideways in sit pose when swaying leaf offsets!
        if(!cat.leafWalking&&dist>42*s)cat.leafWalking=true
        else if(cat.leafWalking&&dist<=18*s)cat.leafWalking=false

        if(cat.leafWalking&&dist>1){
          targetWalk=1
          targetSit=0.5
          const walkGain=clamp((cat.walkBlend-0.28)/0.32,0,1)
          const stepDist=Math.min(Math.max(0,dist-14*s),116*dt*walkGain)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          targetSit=1
          targetHeadTilt=clamp(-0.16+dx*0.0025,-0.24,0.12)
          targetEarFold=-0.22
          targetTailWagAmp=0.42
          tailSpeed=6.8
        }
      }else{
        cat.leafWalking=false
        cat.facing=leaf.x<cat.x?-1:1
        targetBlushBoost=0.75
        targetTailWagAmp=0.45
        tailSpeed=6.5
        if(leaf.variant==='snow'&&leaf.timer>0.72){
          // Winter snowflake melts into delicate icy sparkles on paw touch!
          for(let k=0;k<4;k++){
            const a=(k/4)*Math.PI*2+0.4
            spawnParticle({
              kind:k%2===0?'snow':'sparkle',
              x:leaf.x,
              y:leaf.y,
              vx:Math.cos(a)*26,
              vy:Math.sin(a)*18-16,
              maxLife:0.65,
              size:6.5,
              rot:0.2,
              vrot:2.0,
            })
          }
          leaf.phase='none'
          enterState(cat,'sit-calm',2.4)
        }else if(leaf.timer>2.6){
          leaf.phase='blow'
          leaf.vx=165
          leaf.vy=-58
          if(leaf.variant==='petal'){
            spawnParticle({kind:'petal',x:leaf.x,y:leaf.y,vx:58,vy:-28,maxLife:0.85,size:8,rot:0.3,vrot:2.5})
          }
          enterState(cat,'sit-calm',2.4)
        }
      }
    }else if(st==='laser-stalk'){
      if(laser.phase!=='active'){
        enterState(cat,'sit-calm',2.4)
      }else{
        cat.facing=laser.x<cat.x?-1:1
        cat.laserWigglePhase+=dt*14
        targetHeadDrop=0.14
        targetEarFold=-0.26
        targetRubX=Math.sin(cat.laserWigglePhase)*4.5
        targetTailWagAmp=0.52
        tailSpeed=9.5
        if(cat.stateTimer>=cat.stateDuration){
          cat.squashX=0.86
          cat.squashY=1.18
          enterState(cat,'laser-pounce',0.58)
        }
      }
    }else if(st==='laser-pounce'){
      if(laser.phase!=='active'){
        enterState(cat,'sit-calm',2.4)
      }else{
        const dx=laser.x-cat.x
        const dy=(laser.y+8*s)-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        targetWalk=1
        targetRun=1
        targetSit=0.5
        const p=clamp(cat.stateTimer/Math.max(0.01,cat.stateDuration),0,1)
        targetJumpY=Math.sin(p*Math.PI)*24*u
        const stepDist=Math.min(dist,220*dt)
        if(dist>1){cat.x+=(dx/dist)*stepDist;cat.y+=(dy/dist)*stepDist}
        cat.pawCycles+=stepDist/(100*s*cat.scaleMul)
        if(Math.hypot(laser.x-cat.x,(laser.y+8*s)-cat.y)<34*s||cat.stateTimer>=cat.stateDuration){
          cat.squashX=1.16
          cat.squashY=0.85
          if(laser.jumpsLeft>0){
            laser.jumpsLeft--
            const b=propBounds()
            const side=cat.x>b.minX+180?-1:1
            laser.x=clamp(cat.x+side*(105+Math.random()*75),b.minX,b.maxX)
            laser.y=clamp(cat.y+(Math.random()-0.5)*90,b.minY+12,b.maxY)
            cat.laserWigglePhase=0
            enterState(cat,'laser-stalk',0.62)
          }else{
            laser.phase='none'
            cat.laserConfusedSpawned=false
            enterState(cat,'laser-confused',1.95)
          }
        }
      }
    }else if(st==='laser-confused'){
      targetSit=1
      targetHeadTilt=Math.sin(cat.stateTimer*2.2)*0.22
      targetEarFold=-0.18
      targetTailWagAmp=0.18
      if(!cat.laserConfusedSpawned&&cat.stateTimer>0.18){
        cat.laserConfusedSpawned=true
        spawnParticle({kind:'question',x:cat.x+cat.facing*16*u,y:cat.y-106*u,vx:0,vy:-14,maxLife:1.25,size:14,rot:0.08,vrot:0})
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'sit-calm',2.8)
    }else if(st==='box-approach'){
      if(box.phase==='none'||box.phase==='fade'||(boxOwnerId!==null&&boxOwnerId!==cat.id)){
        enterState(cat,'sit-calm',2.4)
      }else{
        const dx=box.x-cat.x
        const dy=box.y-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        if(dist>14){
          targetWalk=1
          targetSit=0.5
          const stepDist=Math.min(dist,102*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.x=box.x
          cat.y=box.y
          cat.facing=-1
          box.phase='occupied'
          boxOwnerId=cat.id
          box.shake=5.5
          cat.squashX=0.88
          cat.squashY=1.16
          spawnParticle({kind:'heart',x:box.x,y:box.y-64*u,vx:0,vy:-20,maxLife:1.0,size:8.5,rot:0,vrot:0.4})
          enterState(cat,'box-inside',5.8)
          // Invite idle sibling to come peek curiously at the box!
          if(sib&&isCatAwakeIdle(sib))enterState(sib,'box-watch',0)
        }
      }
    }else if(st==='box-inside'){
      cat.x=box.x
      cat.y=box.y
      targetSit=1
      const nightNapping=isNight()&&cat.stateTimer>1.8&&!boxPeek&&!boxPaw
      targetEarFold=nightNapping?0.18:-0.20
      targetHeadDrop=nightNapping?0.24:0
      targetHeadTilt=nightNapping?0.04:Math.sin(time*1.8)*0.09
      targetTailWagAmp=nightNapping?0.05:0.18
      if(nightNapping){
        cat.boxNightSleepAccum+=dt
        if(cat.boxNightSleepAccum>=1.35){
          cat.boxNightSleepAccum=0
          spawnParticle({
            kind:Math.random()<0.28?'moon':'zzz',
            x:box.x+16*u,y:box.y-74*u,vx:6,vy:-16,maxLife:1.4,size:9.5,rot:-0.15,vrot:0.12,
          })
        }
      }
      if(cat.stateTimer>=cat.stateDuration){
        cat.boxNightSleepAccum=0
        box.phase='fade'
        box.shake=4.5
        boxOwnerId=null
        cat.squashX=0.90
        cat.squashY=1.15
        cat.jumpOffsetY=24*u
        enterState(cat,isNight()?'loaf-happy':'sit-calm',2.6)
      }
    }else if(st==='sunbeam-approach'){
      if(sunbeam.phase==='none'||sunbeam.phase==='fade'||isNight()){
        enterState(cat,'sit-calm',2.4)
      }else{
        const offset=activeCatCount()>1?(cat.id===0?30*s:-34*s):0
        const tx=sunbeam.x+offset
        const ty=sunbeam.y-2+(cat.id===1?-10*s:4*s)
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        if(dist>14){
          targetWalk=1
          targetSit=0.5
          const stepDist=Math.min(dist,104*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        }else{
          cat.x=tx
          cat.y=ty
          cat.facing=-1
          cat.squashX=1.12
          cat.squashY=0.88
          spawnParticle({kind:'heart',x:cat.x,y:cat.y-66*u,vx:0,vy:-20,maxLife:1.1,size:9,rot:0,vrot:0.4})
          enterState(cat,'belly-roll',4.6)
        }
      }
    }else if(st==='fish-approach'){
      if(fish.phase==='none'||fish.phase==='eaten'){
        enterState(cat,'sit-calm',2.4)
      }else if(sib&&sib.state==='fish-eat'){
        // Sibling won the dried fish race! Slower cat tilts head with a cute '?'
        cat.facing=sib.x<cat.x?-1:1
        spawnParticle({kind:'question',x:cat.x+cat.facing*14*u,y:cat.y-96*u,vx:0,vy:-14,maxLife:1.15,size:13,rot:0.08,vrot:0})
        enterState(cat,'head-tilt',2.2)
      }else{
        const targetX=fish.x+(cat.x>=fish.x?34*u:-34*u)
        const targetY=fish.groundY+4
        const dx=targetX-cat.x
        const dy=targetY-cat.y
        const dist=Math.hypot(dx,dy)
        cat.facing=fish.x<cat.x?-1:1
        if(dist>10){
          targetWalk=1
          targetRun=dist>90*s?1:0
          targetSit=0.5
          const spd=targetRun>0?148:106
          const stepDist=Math.min(dist,spd*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/((targetRun>0?108:64)*s*cat.scaleMul)
        }else{
          cat.facing=fish.x<cat.x?-1:1
          enterState(cat,'fish-eat',2.7)
        }
      }
    }else if(st==='fish-eat'){
      cat.facing=fish.x<cat.x?-1:1
      cat.eatPhase+=dt*7.5
      const dip=(Math.sin(cat.eatPhase)+1)*0.5
      targetHeadDrop=0.45+dip*0.26
      targetMouthOpen=Math.max(0,Math.sin(cat.eatPhase*1.6))*0.65
      targetBlushBoost=0.9
      targetTailWagAmp=0.42
      tailSpeed=6.8
      cat.eatSpawnAccum+=dt
      if(cat.eatSpawnAccum>=0.48){
        cat.eatSpawnAccum=0
        fish.bites=Math.min(3,fish.bites+1)
        spawnParticle({
          kind:Math.random()>0.45?'crumb':'heart',
          x:fish.x+(Math.random()-0.5)*14,y:fish.y-8,
          vx:(Math.random()-0.5)*28,vy:-24-Math.random()*16,
          maxLife:0.85,size:Math.random()>0.45?2.5:8,rot:0,vrot:0.4,
        })
      }
      if(cat.stateTimer>=cat.stateDuration){
        fish.phase='none'
        cat.squashX=1.08
        cat.squashY=0.92
        washAfterEating(cat,'knead')
      }
    }else if(st==='treat-follow'){
      const activeHeld=heldItem&&heldItem.kind==='treat'?heldItem:null
      const activeGround=!activeHeld?groundItem:null
      if(!activeHeld&&!activeGround){
        enterState(cat,'loaf-happy',2.4)
      }else{
        const targetX=activeHeld?activeHeld.x:activeGround!.x
        const targetY=activeHeld?activeHeld.y:activeGround!.y
        const sideOffset=activeCatCount()>1?(cat.id===0?42*s:-42*s):32*s
        const desiredX=clamp(targetX+(activeGround?.kind==='catnip'?0:sideOffset),48,Math.max(48,layout.width-48))
        const desiredY=clamp(targetY+(activeHeld?46*u:10*u),Math.max(layout.topbarBottom+96*u,134),Math.max(layout.topbarBottom+96*u,layout.footerTop-12))
        const dx=desiredX-cat.x
        const dy=desiredY-cat.y
        const dist=Math.hypot(dx,dy)
        cat.facing=targetX<cat.x?-1:1
        if(dist>22*s){
          targetWalk=1
          targetRun=dist>120*s?1:0
          targetSit=0.5
          targetEarFold=-0.18
          targetTailWagAmp=0.45
          tailSpeed=7.5
          const spd=targetRun>0?152:108
          const stepDist=Math.min(dist,spd*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/((targetRun>0?108:64)*s*cat.scaleMul)
        }else if(activeGround&&activeGround.kind==='catnip'){
          // Reached dropped catnip leaf -> blissed-out rolling!
          groundItem=null
          cat.squashX=1.10
          cat.squashY=0.90
          spawnPetBurst(cat.x,cat.y-46*u)
          enterState(cat,'catnip-bliss',4.8)
        }else{
          // Licking the cat treat happily!
          targetSit=1
          cat.eatPhase+=dt*9.2
          const lickDip=(Math.sin(cat.eatPhase)+1)*0.5
          targetHeadDrop=activeHeld?(targetY<cat.y-66*u?-0.12:0.12+lickDip*0.14):(0.38+lickDip*0.24)
          targetHeadTilt=Math.sin(cat.eatPhase*0.6)*0.09
          targetMouthOpen=Math.max(0,Math.sin(cat.eatPhase*1.5))*0.72
          targetBlushBoost=1.0
          targetTailWagAmp=0.48
          tailSpeed=8.2
          if(activeHeld){
            activeHeld.treatLickers?.add(cat.id)
            activeHeld.progress=Math.max(0,activeHeld.progress-dt*0.24)
          }else if(activeGround){
            activeGround.progress=Math.max(0,activeGround.progress-dt*0.32)
            if(activeGround.progress<=0){
              groundItem=null
              cat.squashX=1.08
              cat.squashY=0.92
              spawnPetBurst(cat.x,cat.y-46*u)
              washAfterEating(cat,'knead')
            }
          }
          cat.eatSpawnAccum+=dt
          if(cat.eatSpawnAccum>=0.46){
            cat.eatSpawnAccum=0
            spawnParticle({
              kind:Math.random()>0.38?'heart':'purr',
              x:cat.x+cat.facing*14*u+(Math.random()-0.5)*16,
              y:cat.y-64*u,
              vx:(Math.random()-0.5)*14,vy:-22,maxLife:1.05,size:9,rot:(Math.random()-0.5)*0.3,vrot:0.4,
            })
          }
        }
      }
    }else if(st==='wand-play'){
      if(!heldItem||heldItem.kind!=='wand'){
        enterState(cat,'loaf-happy',2.6)
      }else{
        const uBase=0.78*s
        const fOff=getWandFeatherOffset(heldItem.swingAngle,uBase)
        const fx=heldItem.x+fOff.fx
        const fy=heldItem.y+fOff.fy
        cat.facing=fx<cat.x?-1:1
        const sideOffset=activeCatCount()>1?(cat.id===0?48*s:-48*s):34*s
        const tx=clamp(fx+sideOffset,48,Math.max(48,layout.width-48))
        const ty=clamp(fy+62*u,Math.max(layout.topbarBottom+96*u,134),Math.max(layout.topbarBottom+96*u,layout.footerTop-12))
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        const featherDist=Math.hypot(fx-cat.x,fy-(cat.y-46*u))
        if(dist>78*s){
          targetWalk=1
          targetRun=dist>135*s?1:0
          targetSit=0.5
          targetEarFold=-0.24
          targetTailWagAmp=0.52
          tailSpeed=9.2
          const spd=targetRun>0?176:124
          const stepDist=Math.min(dist,spd*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/((targetRun>0?106:64)*s*cat.scaleMul)
        }else{
          targetSit=1
          cat.laserWigglePhase+=dt*13.5
          targetHeadDrop=0.08
          targetRubX=Math.sin(cat.laserWigglePhase)*3.8
          targetEarFold=-0.26
          targetTailWagAmp=0.55
          tailSpeed=9.8
          if(featherDist<=112*s&&heldItem.swatCooldown<=0){
            heldItem.swatCooldown=0.62
            heldItem.swingVel+=cat.facing*5.6
            cat.jumpOffsetY=Math.max(cat.jumpOffsetY,34*u)
            cat.swatExtend=1
            cat.squashX=0.88
            cat.squashY=1.16
            for(let i=0;i<2;i++){
              spawnParticle({
                kind:i===0?'feather':'sparkle',
                x:fx+(Math.random()-0.5)*14,y:fy+(Math.random()-0.5)*12,
                vx:(Math.random()-0.5)*36,vy:-18-Math.random()*16,
                maxLife:0.75+Math.random()*0.3,size:6.5,rot:Math.random()*Math.PI,vrot:1.8,
              })
            }
          }
        }
      }
    }else if(st==='catnip-bliss'){
      targetSit=0
      targetBelly=stepBellyRoll(cat,dt)
      cat.bellyPhase+=dt*3.8
      targetHeadTilt=Math.sin(cat.bellyPhase*0.72)*0.28
      targetEarFold=0.38
      targetBlushBoost=1.25
      targetTailWagAmp=0.52
      tailSpeed=8.2
      cat.loveSpawnAccum+=dt
      if(cat.loveSpawnAccum>=0.46){
        cat.loveSpawnAccum=0
        const r=Math.random()
        spawnParticle({
          kind:r<0.4?'sparkle':(r<0.75?'heart':'purr'),
          x:cat.x+(Math.random()-0.5)*46*u,
          y:cat.y-52*u-Math.random()*18*u,
          vx:(Math.random()-0.5)*22,vy:-22-Math.random()*12,
          maxLife:1.15,size:9,rot:(Math.random()-0.5)*0.4,vrot:0.7,
        })
      }
      if(cat.stateTimer>=cat.stateDuration){
        cat.squashX=1.018
        cat.squashY=0.985
        enterState(cat,'knead',3.0)
      }
    }else if(st==='sit-meow'){
      targetSit=1
      const m1=cat.stateTimer<0.72?Math.sin((cat.stateTimer/0.72)*Math.PI):0
      const m2=cat.stateTimer>1.02&&cat.stateTimer<1.74?Math.sin(((cat.stateTimer-1.02)/0.72)*Math.PI):0
      const m=Math.max(m1,m2)
      targetMouthOpen=m
      targetHeadTilt=-0.06*m
      targetTailWagAmp=0.22
      if(Math.abs(cat.stateTimer-0.12)<dt*1.2||Math.abs(cat.stateTimer-1.12)<dt*1.2){
        cat.squashX=0.96
        cat.squashY=1.05
        spawnParticle({
          kind:'sparkle',x:cat.x+cat.facing*24*s*cat.scaleMul,y:cat.y-84*s*cat.scaleMul,
          vx:cat.facing*14,vy:-18,maxLife:0.65,size:6,rot:0.3,vrot:1.2,
        })
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'yawn',2.75)
    }else if(st==='yawn'){
      targetSit=1
      const p=clamp(cat.stateTimer/cat.stateDuration,0,1)
      const env=p<0.28?p/0.28:p<0.74?1:clamp((1-p)/0.26,0,1)
      targetHeadTilt=-0.16*env
      targetEarFold=0.38*env
      targetMouthOpen=1.55*env
      targetBlushBoost=0.5*env
      targetTailWagAmp=0.1
      if(p>YAWN_PEAK_PROGRESS&&!cat.yawnPuffSpawned){
        cat.yawnPuffSpawned=true
        spawnParticle({kind:'purr',x:cat.x+cat.facing*34*u,y:cat.y-92*u,vx:cat.facing*14,vy:-14,maxLife:0.9,size:11,rot:0,vrot:0})
      }
      if(cat.stateTimer>=cat.stateDuration){
        if(cat.pendingNightSleep){
          cat.pendingNightSleep=false
          startNap(cat)
        }else{
          enterState(cat,'loaf-happy',isNight()?2.8:3.6)
        }
      }
    }else if(st==='loaf-happy'){
      targetSit=cat.gazeStage>=2?1:0
      targetTailWagAmp=isNight()?0.11:0.18
      if(cat.gazeStage>=1&&pointer.inside){
        targetEarFold=-0.22
        targetHeadTilt=clamp((pointer.y-(cat.y-38*s))*0.0012,-0.12,0.12)
      }
      if(!isUserBusy()&&sharedYawn?.listener!==cat.id&&cat.actionGapTimer<=0&&cat.stateTimer>=cat.stateDuration){
        const cur=activeSeason()
        const night=isNight()
        type LoafNext='nap'|'knead'|'loaf-love'|'startle'|'belly-roll'|'scratch'|'spring-sneeze'|'summer-cool'|'autumn-leaf-hop'|'winter-snow-shake'
        let weights:[LoafNext,number][]
        if(night){
          weights=[
            ['nap',cur==='winter'?6.8:cur==='summer'?3.6:cur==='autumn'?4.5:5.4],
            ['knead',cur==='winter'?2.8:cur==='summer'?1.3:2.0],
            ['loaf-love',cur==='winter'?1.8:1.2],
            ['belly-roll',cur==='summer'?2.0:cur==='winter'?0.2:0.5],
            ['startle',0.5],
            ...(cur==='winter'?[['winter-snow-shake',1.1] as [LoafNext,number]]:[]),
          ]
        }else{
          weights=[
            ['belly-roll',cur==='summer'?4.4:cur==='winter'?0.4:cur==='spring'?2.8:2.4],
            ['scratch',cur==='autumn'?3.2:cur==='summer'?1.2:cur==='winter'?1.4:2.2],
            ['knead',cur==='winter'?3.0:cur==='summer'?1.0:cur==='autumn'?2.2:1.9],
            ['nap',cur==='winter'?4.2:cur==='summer'?2.2:cur==='autumn'?1.5:2.2],
            ...(cur==='spring'?[['spring-sneeze',1.3] as [LoafNext,number]]:[]),
            ...(cur==='summer'?[['summer-cool',2.1] as [LoafNext,number]]:[]),
            ...(cur==='autumn'?[['autumn-leaf-hop',1.6] as [LoafNext,number]]:[]),
            ...(cur==='winter'?[['winter-snow-shake',1.5] as [LoafNext,number]]:[]),
          ]
        }
        const next=pickWeighted(weights)
        if(next==='nap')startNap(cat)
        else if(next==='knead')enterState(cat,'knead',cur==='winter'?3.8:3.0)
        else if(next==='loaf-love')enterState(cat,'loaf-love',3.4)
        else if(next==='belly-roll')enterState(cat,'belly-roll',cur==='summer'?4.2:3.6)
        else if(next==='scratch')enterState(cat,'scratch',2.9)
        else if(next==='spring-sneeze')enterState(cat,'spring-sneeze',2.2)
        else if(next==='summer-cool')enterState(cat,'summer-cool',2.8)
        else if(next==='autumn-leaf-hop')enterState(cat,'autumn-leaf-hop',2.1)
        else if(next==='winter-snow-shake')enterState(cat,'winter-snow-shake',1.9)
        else{cat.squashX=0.86;cat.squashY=1.18;enterState(cat,'startle',1.4)}
      }
    }else if(st==='sleeping'){
      targetHeadDrop=0.36
      targetEarFold=0.16
      targetTailWagAmp=isNight()?0.035:0.05
      tailSpeed=isNight()?0.8:1.0
      // Occasional cozy sleep rollover
      cat.sleepRollTimer-=dt
      if(cat.sleepRollTimer<=0&&cat.sleepRollDuration<=0){
        cat.sleepRollDuration=2.4
        cat.sleepRollTimer=20+Math.random()*16
      }
      if(cat.sleepRollDuration>0){
        cat.sleepRollDuration=Math.max(0,cat.sleepRollDuration-dt)
        const rp=Math.sin((cat.sleepRollDuration/2.4)*Math.PI)
        targetBelly=0.38*rp
        targetHeadTilt=0.14*rp
      }
      cat.sleepSpawnAccum+=dt
      if(cat.sleepSpawnAccum>=(isNight()?1.25:1.1)){
        cat.sleepSpawnAccum=0
        const useMoon=isNight()&&Math.random()<0.28
        spawnParticle({
          kind:useMoon?'moon':'zzz',
          x:cat.x+cat.facing*26*u,y:cat.y-76*u,
          vx:cat.facing*8,vy:-18,maxLife:1.5,size:useMoon?11:(9.5+Math.random()*3),rot:-0.15,vrot:0.12,
        })
      }
      // 3-minute idle self-play wake-up (chase tail, groom, or watch sunbeam)
      cat.selfPlayIdleTimer+=dt
      if(!isUserBusy()&&!cat.exhaustedSleeping&&cat.selfPlayIdleTimer>=180){
        cat.selfPlayIdleTimer=0
        cat.deepSleep=false
        const r=Math.random()
        if(r<0.38)enterState(cat,'chase-tail',2.6)
        else if(r<0.72)enterState(cat,'groom',3.0)
        else enterState(cat,'stretch',2.8)
      }else if(cat.stateTimer>=cat.stateDuration){
        cat.deepSleep=false
        cat.exhaustedSleeping=false
        cat.selfPlayIdleTimer=0
        enterState(cat,'stretch',3.2)
      }
    }else if(st==='stretch'){
      const p=clamp(cat.stateTimer/cat.stateDuration,0,1)
      const env=p<0.22?p/0.22:p<0.72?1:clamp((1-p)/0.28,0,1)
      targetStretch=env
      targetEarFold=0.22*env
      targetHeadTilt=0.08*env
      targetBlushBoost=0.55*env
      targetTailWagAmp=0.28
      tailSpeed=4.5
      cat.stretchSparkleAccum+=dt
      if(cat.stretchSparkleAccum>=0.75&&env>0.6){
        cat.stretchSparkleAccum=0
        spawnParticle({
          kind:'sparkle',x:cat.x+(Math.random()-0.5)*64*u,y:cat.y-70*u,
          vx:0,vy:-18,maxLife:0.75,size:6.5,rot:0.2,vrot:1.4,
        })
      }
      if(cat.stateTimer>=cat.stateDuration){
        if(cat.pendingMorningGreet){
          cat.pendingMorningGreet=false
          enterState(cat,'sit-meow',1.85)
        }else if(isNight()){
          if(Math.random()<0.55)enterState(cat,'knead',3.4)
          else enterState(cat,'loaf-love',3.2)
        }else{
          if(Math.random()<0.48)enterState(cat,'belly-roll',3.4)
          else enterState(cat,'scratch',2.9)
        }
      }
    }else if(st==='scratch'){
      targetSit=0.2
      targetScratch=1
      targetEarFold=-0.14
      targetTailWagAmp=0.32
      tailSpeed=6.0
      cat.scratchPhase+=dt*11.5
      targetHeadTilt=Math.sin(cat.scratchPhase*0.5)*0.06
      const strokeIdx=Math.floor(cat.scratchPhase/Math.PI)
      if(strokeIdx!==cat.scratchStrokeMark){
        cat.scratchStrokeMark=strokeIdx
        spawnParticle({
          kind:'scratch',x:cat.x+cat.facing*(34+(strokeIdx%2)*14)*u,y:cat.y-6*u,
          vx:cat.facing*12,vy:-12,maxLife:0.65,size:11,rot:cat.facing*0.25,vrot:0,
        })
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,'loaf-love',3.0)
    }else if(st==='loaf-love'){
      targetHeadDrop=0.68
      targetTailWagAmp=0.24
      cat.loveSpawnAccum+=dt
      if(cat.loveSpawnAccum>=0.85){
        cat.loveSpawnAccum=0
        spawnParticle({
          kind:'heart',x:cat.x-22*s*cat.scaleMul+(Math.random()-0.5)*26,y:cat.y-52*s*cat.scaleMul,
          vx:(Math.random()-0.5)*14,vy:-20-Math.random()*12,maxLife:1.45,size:8.5+Math.random()*3,rot:(Math.random()-0.5)*0.35,vrot:(Math.random()-0.5)*0.5,
        })
      }
      if(cat.stateTimer>=cat.stateDuration){
        const sbRight=layout.sidebar?layout.sidebar.left+layout.sidebar.width+92:92
        const minStrollX=Math.min(sbRight,layout.width-120)
        const maxStrollX=Math.max(minStrollX+20,layout.width-92)
        const minStrollY=Math.max(layout.topbarBottom+104*u,138)
        const maxStrollY=Math.max(minStrollY,layout.footerTop-12)
        const distHome=Math.hypot(home.x-cat.x,home.y-cat.y)
        if(!cat.pendingReturnHome&&distHome>95){
          cat.strollTargetX=home.x
          cat.strollTargetY=home.y
        }else{
          const step=(110+Math.random()*80)*s
          const goLeft=cat.x-step>=minStrollX
          cat.strollTargetX=clamp(cat.x+(goLeft?-step:step),minStrollX,maxStrollX)
          cat.strollTargetY=cat.pendingReturnHome?clamp(cat.y+(Math.random()-0.5)*40,minStrollY,maxStrollY):home.y
        }
        if(Math.hypot(cat.strollTargetX-cat.x,cat.strollTargetY-cat.y)>36)enterState(cat,'stroll',0)
        else enterState(cat,'sit-calm',3.4)
      }
    }else if(st==='stroll'){
      targetSit=0.5
      targetWalk=1
      targetTailWagAmp=0.28
      tailSpeed=4.6
      const dx=cat.strollTargetX-cat.x
      const dy=cat.strollTargetY-cat.y
      const dist=Math.hypot(dx,dy)
      if(dist>4){
        if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
        const stepDist=Math.min(dist,(cat.breed==='ginger'?96:88)*dt)
        cat.x+=(dx/dist)*stepDist
        cat.y+=(dy/dist)*stepDist
        cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
        cat.pawPrintDist+=stepDist
        if(cat.pawPrintDist>=28){
          cat.pawPrintDist=0
          spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:1.1,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
        }
      }else{
        cat.x=cat.strollTargetX
        cat.y=cat.strollTargetY
        cat.facing=-1
        cat.squashX=1.06
        cat.squashY=0.94
        enterState(cat,'sit-calm',3.4)
      }
    }else if(st==='rubbing'){
      targetSit=cat.resumeState==='sit-calm'?0.85:0
      targetEarFold=0.45
      targetBlushBoost=1.0
      targetTailWagAmp=0.42
      tailSpeed=6.6
      const dx=pointer.x-cat.x
      if(Math.abs(dx)>10)cat.facing=dx<0?-1:1
      const localDx=clamp((pointer.x-cat.x)*cat.facingScale,-34,34)
      const localDy=clamp(pointer.y-(cat.y-56*u),-24,20)
      const osc=Math.sin(time*6.8)
      targetRubX=localDx*0.44+osc*7.0
      targetRubY=localDy*0.28+Math.abs(osc)*3.2
      targetHeadTilt=osc*0.155
      cat.rubSpawnAccum+=dt
      if(cat.rubSpawnAccum>=0.52){
        cat.rubSpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.42?'heart':'purr',
          x:cat.x+(Math.random()-0.5)*42*s*cat.scaleMul,y:cat.y-(64+cat.sitBlend*18)*u,
          vx:(Math.random()-0.5)*14,vy:-22-Math.random()*10,maxLife:1.05,size:9.5,rot:(Math.random()-0.5)*0.3,vrot:0.4,
        })
      }
    }else if(st==='enjoy'){
      targetSit=cat.resumeState==='sit-calm'?0.85:0
      targetEarFold=0.55
      targetHeadTilt=Math.sin(time*7.5)*0.075
      targetBlushBoost=1
      targetTailWagAmp=0.45
      tailSpeed=7.5
      cat.enjoySpawnAccum+=dt
      if(cat.enjoySpawnAccum>=0.48){
        cat.enjoySpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.38?'heart':'purr',
          x:cat.x+(Math.random()-0.5)*50*s*cat.scaleMul,y:cat.y-(68+cat.sitBlend*18)*u,
          vx:(Math.random()-0.5)*18,vy:-22-Math.random()*14,maxLife:1.15,size:9+Math.random()*3,rot:(Math.random()-0.5)*0.3,vrot:(Math.random()-0.5)*0.7,
        })
      }
      if(cat.stateTimer>=cat.stateDuration)enterState(cat,cat.resumeState,3.4)
    }else if(st==='chase'){
      if(!pointer.inside){
        cancelChase()
      }else{
        targetSit=0.5
        targetWalk=1
        targetRun=1
        targetEarFold=-0.22
        targetTailWagAmp=0.45
        tailSpeed=8.5
        const padX=Math.round(38*s)
        const minX=Math.min(padX,layout.width*0.5)
        const maxX=Math.max(minX,layout.width-padX)
        const minY=Math.max(64*s,layout.topbarBottom+52*s)
        const maxY=Math.max(minY,layout.footerTop-8*s)
        const tx=clamp(pointer.x,minX,maxX)
        const ty=clamp(pointer.y+18*s,minY,maxY)
        const dx=tx-cat.x
        const dy=ty-cat.y
        const dist=Math.hypot(dx,dy)
        const catchDist=Math.hypot(pointer.x-cat.x,pointer.y-(cat.y-32*u))
        const catchRadius=Math.max(36,42*s*cat.scaleMul)
        const edgeClamped=Math.abs(tx-pointer.x)>1||Math.abs(ty-(pointer.y+18*s))>1
        const edgeReached=edgeClamped&&dist<=Math.max(12,18*s*cat.scaleMul)&&catchDist<=Math.max(76,92*s)
        if(catchDist<=catchRadius||edgeReached){
          if(Math.abs(pointer.x-cat.x)>4)cat.facing=pointer.x<cat.x?-1:1
          cat.chaseActive=false
          cat.chaseCooldown=4.2
          cat.nearCatTimer=0
          syncCursor()
          cat.squashX=1.2
          cat.squashY=0.82
          spawnPetBurst(cat.x,cat.y-46*s*cat.scaleMul)
          enterState(cat,'caught',1.9)
        }else if(dist>2){
          if(Math.abs(dx)>6)cat.facing=dx<0?-1:1
          const stepDist=Math.min(dist,(cat.breed==='ginger'?188:175)*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(112*s*cat.scaleMul)
          cat.pawPrintDist+=stepDist
          if(cat.pawPrintDist>=28){
            cat.pawPrintDist=0
            spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:1.0,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
          }
          if(Math.random()<dt*4.5){
            spawnParticle({
              kind:'sparkle',x:pointer.x+(Math.random()-0.5)*10,y:pointer.y+(Math.random()-0.5)*10,
              vx:(Math.random()-0.5)*14,vy:-10,maxLife:0.4,size:4.2,rot:Math.random()*Math.PI,vrot:1.5,
            })
          }
        }else{
          // Safety net: never freeze at clamped bounds on degenerate window layouts
          cancelChase()
        }
      }
    }else if(st==='caught'){
      targetSit=0.85
      targetBlushBoost=0.95
      targetTailWagAmp=0.42
      tailSpeed=6.2
      cat.loveSpawnAccum+=dt
      if(cat.loveSpawnAccum>=0.58){
        cat.loveSpawnAccum=0
        spawnParticle({
          kind:Math.random()>0.4?'heart':'sparkle',
          x:cat.x+(Math.random()-0.5)*36,y:cat.y-68*s*cat.scaleMul,
          vx:(Math.random()-0.5)*16,vy:-24,maxLife:1.15,size:8.5,rot:(Math.random()-0.5)*0.3,vrot:0.6,
        })
      }
      if(cat.stateTimer>=cat.stateDuration){
        if(Math.hypot(home.x-cat.x,home.y-cat.y)>140)enterState(cat,'walk-home',0)
        else enterState(cat,'loaf-happy',3.6)
      }
    }else if(st==='bird-alert'){
      targetSit=0.3
      targetEarFold=-0.24
      cat.facing=bird.x<cat.x?-1:1
      targetHeadTilt=0.06
      targetTailWagAmp=0.38
      tailSpeed=7.5
      if(cat.stateTimer>=cat.stateDuration){
        if(bird.phase==='landed'||bird.phase==='falling')enterState(cat,'chase-bird',0)
        else enterState(cat,'loaf-happy',3.6)
      }
    }else if(st==='chase-bird'){
      if(bird.phase==='none'||bird.phase==='flee'){
        cat.squashX=0.9
        cat.squashY=1.18
        enterState(cat,'bird-miss',1.85)
      }else{
        targetSit=0.4
        targetWalk=1
        targetRun=1
        targetEarFold=-0.24
        targetTailWagAmp=0.45
        tailSpeed=8.5
        const dx=bird.x-cat.x
        const dy=bird.groundY-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist<=96*s){
          startleBird()
          cat.squashX=0.88
          cat.squashY=1.2
          enterState(cat,'bird-miss',1.85)
        }else{
          if(Math.abs(dx)>6)cat.facing=dx<0?-1:1
          const stepDist=Math.min(dist,192*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(112*s*cat.scaleMul)
          cat.pawPrintDist+=stepDist
          if(cat.pawPrintDist>=28){
            cat.pawPrintDist=0
            spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:1.0,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
          }
        }
      }
    }else if(st==='bird-miss'){
      targetSit=1
      targetEarFold=-0.12
      targetHeadTilt=-0.18
      targetTailWagAmp=0.22
      if(cat.stateTimer>=cat.stateDuration){
        if(Math.hypot(home.x-cat.x,home.y-cat.y)>120)enterState(cat,'walk-home',0)
        else enterState(cat,'sit-calm',3.4)
      }
    }else if(st==='alert'){
      targetSit=1
      targetEarFold=-0.28
      cat.facing=bowl&&bowl.x<cat.x?-1:1
      targetTailWagAmp=0.35
      tailSpeed=6.0
      if(cat.stateTimer>=cat.stateDuration){
        if(bowl)enterState(cat,'walk-to-bowl',0)
        else enterState(cat,'loaf-happy',3.6)
      }
    }else if(st==='walk-to-bowl'){
      if(!bowl){
        enterState(cat,'walk-home',0)
      }else{
        const rushToBowl=cat.feedDragAwayCount>3
        const evadeMouse=cat.feedDragAwayCount>6
        targetSit=0.55
        targetWalk=1
        targetRun=rushToBowl?1:0
        if(rushToBowl)targetEarFold=-0.24
        targetTailWagAmp=rushToBowl?0.50:0.38
        tailSpeed=rushToBowl?8.8:6.5
        const dx=feed.x-cat.x
        const dy=feed.y-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>6){
          const goalX=dx/dist
          const goalY=dy/dist
          let moveX=goalX
          let moveY=goalY
          let speed=rushToBowl?188:(cat.breed==='ginger'?118:106)

          const clampMinX=Math.min(feed.x,layout.sidebar?layout.sidebar.left+layout.sidebar.width+56*s:56*s)
          const clampMaxX=Math.max(feed.x,clampMinX+20,layout.width-60*s)
          const clampMinY=Math.min(feed.y,Math.max(layout.topbarBottom+104*u,138))
          const clampMaxY=Math.max(feed.y,clampMinY,layout.footerTop-10)

          if(evadeMouse&&pointer.inside){
            const mx=cat.x-pointer.x
            const my=(cat.y-34*u)-pointer.y
            const mDist=Math.hypot(mx,my)
            const alertRadius=155*s
            if(mDist<alertRadius){
              const repel=clamp((alertRadius-mDist)/alertRadius,0,1)
              // Smoothly taper sidestep near the bowl or when the pointer camps next to the bowl
              // so the cat commits straight into eating instead of oscillating in a force-field.
              const pointerToFeed=Math.hypot(pointer.x-feed.x,pointer.y-(feed.y-34*u))
              const approachFade=clamp((dist-48*s)/(110*s),0,1)
              const bowlCampFade=clamp((pointerToFeed-72*s)/(96*s),0,1)
              const evadeAuthority=approachFade*bowlCampFade
              const effectiveRepel=repel*evadeAuthority

              if(effectiveRepel>0.01){
                const ax=mDist>1?mx/mDist:-goalX
                const ay=mDist>1?my/mDist:-goalY
                const p1x=-goalY;const p1y=goalX
                const p2x=goalY;const p2y=-goalX
                const edgeBiasX=cat.x<clampMinX+95*s?1:cat.x>clampMaxX-95*s?-1:0
                const edgeBiasY=cat.y<clampMinY+85*s?1:cat.y>clampMaxY-85*s?-1:0
                const score1=(p1x*ax+p1y*ay)*1.35+p1x*edgeBiasX*0.95+p1y*edgeBiasY*0.95
                const score2=(p2x*ax+p2y*ay)*1.35+p2x*edgeBiasX*0.95+p2y*edgeBiasY*0.95
                // Lock tangent side with hysteresis so moving near the centerline never flips left/right
                if(cat.dodgeSide===0){
                  cat.dodgeSide=score1>=score2?1:-1
                }else if(cat.dodgeSide===1&&score2>score1+0.55){
                  cat.dodgeSide=-1
                }else if(cat.dodgeSide===-1&&score1>score2+0.55){
                  cat.dodgeSide=1
                }
                const tx=cat.dodgeSide===1?p1x:p2x
                const ty=cat.dodgeSide===1?p1y:p2y

                // Forward progress along goal stays strictly positive (>= +0.33) while curving sharply around the cursor
                const steerX=goalX*(1.0-effectiveRepel*0.22)+tx*(effectiveRepel*1.15)+ax*(effectiveRepel*0.45)
                const steerY=goalY*(1.0-effectiveRepel*0.22)+ty*(effectiveRepel*1.15)+ay*(effectiveRepel*0.45)
                const steerLen=Math.hypot(steerX,steerY)
                if(steerLen>0.01){moveX=steerX/steerLen;moveY=steerY/steerLen}
              }

              speed=lerp(198,272,repel)
              targetAirplane=repel*0.68
              targetStartle=repel*0.36
              targetTailWagAmp=0.56
              tailSpeed=10.5

              if(evadeAuthority>0.2&&mDist<78*s&&cat.dodgeHopCooldown<=0){
                cat.dodgeHopCooldown=0.78
                cat.jumpOffsetY=Math.max(cat.jumpOffsetY,26*u)
                cat.squashX=0.86
                cat.squashY=1.18
                cat.startleFluff=0.75
                spawnParticle({kind:'alert',x:cat.x,y:cat.y-86*u,vx:0,vy:-18,maxLife:0.5,size:12,rot:0,vrot:0})
                spawnParticle({kind:'sparkle',x:cat.x-moveX*16*u,y:cat.y-18*u,vx:-moveX*24,vy:-16,maxLife:0.45,size:6.5,rot:0.2,vrot:1.8})
              }
            }else if(mDist>alertRadius*1.15){
              cat.dodgeSide=0
            }
          }else{
            cat.dodgeSide=0
          }

          if(evadeMouse){
            if(cat.dodgeMoveX===0&&cat.dodgeMoveY===0){
              cat.dodgeMoveX=moveX
              cat.dodgeMoveY=moveY
            }else{
              cat.dodgeMoveX=damp(cat.dodgeMoveX,moveX,12,dt)
              cat.dodgeMoveY=damp(cat.dodgeMoveY,moveY,12,dt)
            }
            const smoothLen=Math.hypot(cat.dodgeMoveX,cat.dodgeMoveY)
            if(smoothLen>0.01){
              moveX=cat.dodgeMoveX/smoothLen
              moveY=cat.dodgeMoveY/smoothLen
            }
          }

          if(Math.abs(moveX)>(evadeMouse?0.22:0.08)){
            const desiredFacing:1|-1=moveX<0?-1:1
            if(!evadeMouse||desiredFacing===cat.facing||cat.dodgeFaceCooldown<=0){
              if(evadeMouse&&desiredFacing!==cat.facing)cat.dodgeFaceCooldown=0.22
              cat.facing=desiredFacing
            }
          }
          const stepDist=Math.min(dist,speed*dt)
          cat.x+=moveX*stepDist
          cat.y+=moveY*stepDist
          if(evadeMouse){
            cat.x=clamp(cat.x,clampMinX,clampMaxX)
            cat.y=clamp(cat.y,clampMinY,clampMaxY)
          }
          cat.pawCycles+=stepDist/((rushToBowl?108:64)*s*cat.scaleMul)
          cat.pawPrintDist+=stepDist
          if(cat.pawPrintDist>=26){
            cat.pawPrintDist=0
            spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:1.1,size:3.5,rot:Math.atan2(moveY,moveX),vrot:0})
          }
        }else{
          cat.x=feed.x
          cat.y=feed.y
          cat.facing=-1
          cat.catOnForeground=false
          cat.squashX=1.08
          cat.squashY=0.92
          cat.dodgeSide=0
          cat.dodgeMoveX=0
          cat.dodgeMoveY=0
          enterState(cat,'eating',0)
        }
      }
    }else if(st==='eating'){
      if(!bowl){
        enterState(cat,'walk-home',0)
      }else{
        const guardEating=cat.feedDragAwayCount>6&&pointer.inside&&Math.hypot(pointer.x-cat.x,pointer.y-(cat.y-34*u))<155*s
        cat.facing=-1
        targetSit=0.38
        cat.eatPhase+=dt*(guardEating?13.5:7.2)
        const dip=(Math.sin(cat.eatPhase)+1)*0.5
        targetHeadDrop=guardEating?(0.48+dip*0.34):(0.65+dip*0.32)
        targetHeadTilt=(guardEating?-0.11:-0.08)*dip
        targetMouthOpen=Math.max(0,Math.sin(cat.eatPhase*1.6))*(guardEating?0.9:0.7)
        targetBlushBoost=guardEating?0.95:0.85
        targetTailWagAmp=guardEating?0.54:0.42
        tailSpeed=guardEating?10.5:6.8
        if(guardEating){
          targetAirplane=0.58
          targetEarFold=0.34
          targetStartle=0.34
          if(cat.eatGuardAlertCooldown<=0){
            cat.eatGuardAlertCooldown=0.95
            spawnParticle({kind:'alert',x:cat.x-10*u,y:cat.y-82*u,vx:0,vy:-16,maxLife:0.5,size:11,rot:0,vrot:0})
          }
        }
        // Divide base kibble drain gently when both cats share the bowl
        const eatingCount=cats.filter(c=>c.state==='eating').length
        const drain=(guardEating?0.42:0.185)/(eatingCount>1?1.35:1)
        foodLevel=Math.max(0,foodLevel-dt*drain)

        cat.eatSpawnAccum+=dt
        if(cat.eatSpawnAccum>=(guardEating?0.14:0.28)){
          cat.eatSpawnAccum=0
          if(guardEating||Math.random()>0.45){
            spawnParticle({
              kind:'crumb',x:bowl.x+(Math.random()-0.5)*16,y:bowl.y-14,
              vx:(Math.random()-0.5)*(guardEating?58:36),vy:-(guardEating?44:32)-Math.random()*22,
              maxLife:0.55,size:2.4,rot:0,vrot:0,
            })
          }else{
            spawnParticle({
              kind:'heart',x:cat.x-14*s*cat.scaleMul,y:cat.y-48*s*cat.scaleMul,
              vx:(Math.random()-0.5)*12,vy:-22,maxLife:1.1,size:8,rot:-0.15,vrot:0.4,
            })
          }
        }
        if(foodLevel<=0&&pourTimer<=0){
          cat.feedDragAwayCount=0
          cat.dodgeHopCooldown=0
          cat.eatGuardAlertCooldown=0
          cat.squashX=1.08
          cat.squashY=0.93
          washAfterEating(cat,'walk-home')
        }
      }
    }else if(st==='wash-face'){
      const progress=cat.stateTimer/cat.stateDuration
      const wipe=clamp((progress-0.35)/0.58,0,1)
      targetSit=1
      targetGroom=Math.min(clamp(wipe*8,0,1),clamp((1-wipe)*6,0,1))
      cat.groomPhase=(wipe*3.4-0.4)*Math.PI
      targetHeadDrop=lipLickAmount(cat)*0.18
      targetHeadTilt=targetGroom*Math.sin(cat.groomPhase)*0.12
      targetEarFold=targetGroom*0.24
      targetBlushBoost=0.6
      targetTailWagAmp=0.18
      if(cat.stateTimer>=cat.stateDuration){
        if(cat.afterWashing==='knead')enterState(cat,'knead',2.8)
        else if(carrier.occupantId!==null&&carrier.occupantId!==cat.id)enterState(cat,'carrier-guard',0)
        else enterState(cat,'walk-home',0)
      }
    }else if(st==='walk-home'){
      if(carrier.occupantId!==null&&carrier.occupantId!==cat.id){
        enterState(cat,'carrier-guard',0)
      }else{
        targetSit=0.55
        targetWalk=1
        targetTailWagAmp=0.3
        tailSpeed=5.5
        const dx=home.x-cat.x
        const dy=home.y-cat.y
        const dist=Math.hypot(dx,dy)
        if(dist>4){
          cat.facing=dx<0?-1:1
          const stepDist=Math.min(dist,(cat.breed==='ginger'?112:104)*dt)
          cat.x+=(dx/dist)*stepDist
          cat.y+=(dy/dist)*stepDist
          cat.pawCycles+=stepDist/(64*s*cat.scaleMul)
          cat.pawPrintDist+=stepDist
          if(cat.pawPrintDist>=28){
            cat.pawPrintDist=0
            spawnParticle({kind:'paw',x:cat.x,y:cat.y+2,vx:0,vy:0,maxLife:1.1,size:3.5,rot:Math.atan2(dy,dx),vrot:0})
          }
        }else{
          cat.x=home.x
          cat.y=home.y
          cat.facing=-1
          cat.squashX=1.1
          cat.squashY=0.9
          if(Math.random()<0.55)enterState(cat,'knead',3.2)
          else enterState(cat,'loaf-happy',3.8)
        }
      }
    }

    // ---------- 3-Layer Lifelike Clocks & Continuous Damping ----------
    if(cat.actionGapTimer>0)cat.actionGapTimer=Math.max(0,cat.actionGapTimer-dt)
    if(cat.edgeClingTimer>0)cat.edgeClingTimer=Math.max(0,cat.edgeClingTimer-dt)
    if(cat.interactDecayTimer>0){
      cat.interactDecayTimer=Math.max(0,cat.interactDecayTimer-dt)
      if(cat.interactDecayTimer<=0)cat.interactStreak=0
    }
    if(cat.state!=='hold-pet')cat.purrRipplePhase=0

    // Delayed 400ms active return-rub after pet/click release!
    if(cat.returnRubPending){
      cat.returnRubDelay-=dt
      if(cat.returnRubDelay<=0){
        cat.returnRubPending=false
        if(
          !cat.dragActive&&!cat.holdPetActive&&!cat.exhaustedSleeping&&!isUserBusy()&&
          (cat.state==='enjoy'||cat.state==='knead'||cat.state==='sit-calm'||cat.state==='loaf-happy')
        ){
          enterState(cat,'return-rub',0.26)
        }
      }
    }

    // Layer 1: Attention Layer (80ms ear-tip swivel, 120ms eye tracking, 300ms head turn + 8% pupil dilation, 1.5s sit up, 4s away -> 400ms 6% sigh)
    let targetEarFocus=0
    let targetEyeGazeX=0
    let targetEyeGazeY=0
    let targetPupilScale=1
    const canAttend=!isPrelude&&!cat.exhaustedSleeping&&!isRestingState(cat)&&!cat.dragActive&&cat.state!=='caged'&&cat.state!=='caged-escape'
    if(canAttend&&pointer.inside&&!isUserBusy()){
      const pdx=pointer.x-cat.x
      const pdy=pointer.y-(cat.y-48*u)
      const pDist=Math.hypot(pdx,pdy)
      if(pDist<=340*s){
        // Fast cursor pass-by: ONLY ear tips (80ms) and eye pupils (120ms) respond — head does not turn!
        targetEarFocus=clamp((pdx*cat.facingScale)/160,-1,1)
        targetEyeGazeX=clamp((pdx*cat.facingScale)*0.015,-2.3,2.3)
        targetEyeGazeY=clamp(pdy*0.013,-1.7,1.7)
        if(pointerSpeed<=260&&pDist<=275*s){
          cat.gazeDwellTimer+=dt
          cat.gazeAwayTimer=0
          if(cat.gazeDwellTimer>=0.30){
            if(cat.gazeStage<1)cat.gazeStage=1
            targetPupilScale=1.08
            // Head turns toward cursor after 300ms dwell (only in idle states)
            if((cat.state==='sit-calm'||cat.state==='loaf-happy')&&Math.abs(pdx)>22){
              cat.facing=pdx<0?-1:1
            }
          }
          if(cat.gazeDwellTimer>=1.50){
            cat.gazeStage=2
            if(cat.state==='loaf-happy')targetSit=1
          }
        }else{
          // Fast swipe across -> keep low-cost ear/eye tracking, do not advance head-turn dwell
          cat.gazeDwellTimer=Math.max(0,cat.gazeDwellTimer-dt*1.5)
        }
      }else{
        cat.gazeDwellTimer=0
        if(cat.gazeStage>=1){
          cat.gazeAwayTimer+=dt
          if(cat.gazeAwayTimer>=4.0){
            cat.gazeStage=0
            cat.gazeAwayTimer=0
            cat.sighTimer=0.40
          }
        }
      }
    }else{
      cat.gazeDwellTimer=0
      if(cat.gazeStage>=1){
        cat.gazeAwayTimer+=dt
        if(cat.gazeAwayTimer>=4.0){
          cat.gazeStage=0
          cat.gazeAwayTimer=0
          cat.sighTimer=0.40
        }
      }
    }

    const reaction=cat.reaction
    if(reaction){
      const age=clamp((time-reaction.startedAt)/reaction.duration,0,1)
      const pulse=Math.sin(Math.PI*age)
      switch(reaction.kind){
        case 'forehead':
          targetHeadDrop+=0.32*pulse
          targetHeadTilt+=0.08*pulse
          targetEarFold+=0.16*pulse
          break
        case 'cheek':
          targetRubX+=clamp((cat.returnRubX-cat.x)*cat.facingScale*0.15,-8,8)*pulse
          break
        case 'tail-tap':
          targetTailWagAmp=Math.max(targetTailWagAmp,1.15*pulse)
          tailSpeed+=15*pulse
          targetEarFocus+=Math.sin(age*Math.PI*2)*0.62
          break
        case 'belly-tickle':
          cat.bellyPhase+=dt*1.8*pulse
          break
        case 'greeting':
          targetHeadDrop-=0.24*pulse
          targetEarFold-=0.14*pulse
          break
        case 'sleepy-greeting':
          targetEarFocus+=Math.sin(age*Math.PI*2)*0.7*pulse
          break
        case 'hat-beret':
          targetHeadTilt+=0.20*pulse
          break
        case 'hat-crown':
          targetSit=1
          targetHeadDrop-=0.28*pulse
          if(cat.breed==='ginger')targetHeadTilt+=Math.sin(age*Math.PI*2)*0.24*pulse
          break
        case 'face-glasses':
          targetHeadDrop+=Math.sin(age*Math.PI*2)*0.30*pulse
          break
        case 'neck-bow':
          targetHeadDrop+=0.28*pulse
          targetEarFocus+=Math.sin(age*Math.PI*4)*0.85*pulse
          break
        case 'neck-scarf':
          targetHeadDrop+=0.25*pulse
          targetRubX+=Math.sin(age*Math.PI*2)*6*pulse
          break
        case 'neck-moon-bell':
          targetHeadTilt+=Math.sin(age*Math.PI*3)*0.18*pulse
          targetEarFocus+=0.35*pulse
          break
        case 'watch-outfit':
          if(sib&&sib.id===reaction.lookAtCat){
            const direction=sib.x<cat.x?-1:1
            cat.facing=direction
            targetEyeGazeX=clamp((sib.x-cat.x)*cat.facingScale*0.015,-2.3,2.3)
            targetEyeGazeY=-0.45
            targetHeadTilt+=0.12*pulse
          }
          break
      }
    }

    const offeringYarn=yarnOffer?.catId===cat.id
    if(offeringYarn){
      targetSit=1
      if(yarnResumeDelay===0){
        targetSwat=Math.sin(Math.PI*clamp(yarn.timer/0.46,0,1))
        targetHeadDrop+=yarn.phase==='rolling'?0.23:-0.12
      }
    }
    if((offeringYarn||st==='yarn-chase')&&yarnResumeDelay>0&&yarnResumeDelay<0.45){
      const dx=yarn.x-cat.x
      if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
      targetEyeGazeX=clamp(dx*cat.facingScale*0.015,-2.3,2.3)
      targetEyeGazeY=1.25
    }
    if(sharedYawn?.listener===cat.id&&sib&&sib.id===sharedYawn.source){
      const dx=sib.x-cat.x
      const dy=(sib.y-56*catU(sib))-(cat.y-54*u)
      if(Math.abs(dx)>4)cat.facing=dx<0?-1:1
      targetEyeGazeX=clamp(dx*cat.facingScale*0.015,-2.3,2.3)
      targetEyeGazeY=clamp(dy*0.013,-1.7,1.7)
      targetEarFocus=clamp(dx*cat.facingScale/120,-1,1)
      targetHeadTilt=clamp(dy*0.002,-0.12,0.12)
    }

    // 400ms chest sigh exhale (6% sink) when losing interest
    if(cat.sighTimer>0){
      cat.sighTimer=Math.max(0,cat.sighTimer-dt)
      const sp=1-(cat.sighTimer/0.40)
      cat.chestSighDrop=Math.sin(sp*Math.PI)*0.06
    }else{
      cat.chestSighDrop=damp(cat.chestSighDrop,0,14,dt)
    }

    if(st==='spring-sneeze'&&cat.stateDuration>0){
      const sp=clamp(cat.stateTimer/cat.stateDuration,0,1)
      if(sp<0.44){
        targetEyeGazeX=-cat.facingScale*0.6
        targetEyeGazeY=0.9
      }
    }else if(st==='summer-cool'&&cat.stateDuration>0){
      const sp=clamp(cat.stateTimer/cat.stateDuration,0,1)
      const twitch1=sp>0.34&&sp<0.44?Math.sin(((sp-0.34)/0.10)*Math.PI):0
      const twitch2=sp>0.58&&sp<0.68?Math.sin(((sp-0.58)/0.10)*Math.PI):0
      const twitch=Math.max(twitch1,twitch2)
      if(twitch>0.01)targetEarFocus=-cat.facingScale*0.85*twitch
    }

    // Layer 1 fast damping: ears ~80ms (rate 20), eyes ~120ms (rate 13.5)
    cat.earFocusX=damp(cat.earFocusX,targetEarFocus,20.0,dt)
    cat.eyeGazeX=damp(cat.eyeGazeX,targetEyeGazeX,13.5,dt)
    cat.eyeGazeY=damp(cat.eyeGazeY,targetEyeGazeY,13.5,dt)
    cat.pupilScale=damp(cat.pupilScale,targetPupilScale,11.0,dt)
    cat.pressOffsetY=damp(cat.pressOffsetY,cat.pressActive?3.0:0,24.0,dt)

    // Layer 2: Body damping (~220-380ms lag behind attention layer)
    cat.sitBlend=damp(cat.sitBlend,targetSit,6.2,dt)
    cat.walkBlend=damp(cat.walkBlend,targetWalk,9.5,dt)
    cat.runBlend=damp(cat.runBlend,targetRun,10.5,dt)
    cat.stretchBlend=damp(cat.stretchBlend,targetStretch,7.5,dt)
    cat.scratchBlend=damp(cat.scratchBlend,targetScratch,9.5,dt)
    cat.groomBlend=damp(cat.groomBlend,targetGroom,8.5,dt)
    if(st===cat.state){
      cat.bellyBlend=isBellyRoll(st)?targetBelly:damp(cat.bellyBlend,targetBelly,7.5,dt)
    }
    cat.kneadBlend=damp(cat.kneadBlend,targetKnead,8.5,dt)
    cat.startleFluff=damp(cat.startleFluff,targetStartle,9.0,dt)
    cat.airplaneEars=damp(cat.airplaneEars,targetAirplane,9.5,dt)
    cat.jumpOffsetY=damp(cat.jumpOffsetY,targetJumpY,14.0,dt)
    cat.hopDepthScale=damp(cat.hopDepthScale,targetDepthScale,12.0,dt)
    cat.swatExtend=damp(cat.swatExtend,targetSwat,14.0,dt)
    const targetBubble=cat.state==='sleeping'&&cat.deepSleep?(6.2+Math.sin(time*1.05+cat.id)*3.8):0
    cat.sleepBubbleRadius=damp(cat.sleepBubbleRadius,targetBubble,4.2,dt)
    cat.headDrop=damp(cat.headDrop,targetHeadDrop,7.5,dt)
    cat.headTilt=damp(cat.headTilt,targetHeadTilt,8.5,dt)
    cat.rubOffsetX=damp(cat.rubOffsetX,targetRubX,10.0,dt)
    cat.rubOffsetY=damp(cat.rubOffsetY,targetRubY,10.0,dt)
    cat.earFold=damp(cat.earFold,targetEarFold+cat.airplaneEars*0.35+(cat.pressActive?0.36:0),10.5,dt)
    cat.mouthOpen=damp(cat.mouthOpen,targetMouthOpen,16.0,dt)
    cat.blushBoost=damp(cat.blushBoost,targetBlushBoost,5.5,dt)
    // Head/body turn (~220ms cubic-out feel)
    cat.facingScale=damp(cat.facingScale,-cat.facing,9.2,dt)

    // Landing 120ms squash (0.92) + 180ms overshoot (1.04) -> settle
    if(cat.landBounceTimer>=0){
      cat.landBounceTimer+=dt
      if(cat.landBounceTimer<0.12){
        const p=cat.landBounceTimer/0.12
        cat.squashY=lerp(1.0,0.92,Math.sin(p*Math.PI*0.5))
        cat.squashX=lerp(1.0,1.08,Math.sin(p*Math.PI*0.5))
      }else if(cat.landBounceTimer<0.30){
        const p=(cat.landBounceTimer-0.12)/0.18
        const sWave=Math.sin(p*Math.PI)
        cat.squashY=lerp(0.92,1.0,p)+sWave*0.04
        cat.squashX=lerp(1.08,1.0,p)-sWave*0.03
      }else{
        cat.landBounceTimer=-1
        cat.squashX=damp(cat.squashX,1,12.0,dt)
        cat.squashY=damp(cat.squashY,1,12.0,dt)
      }
    }else{
      cat.squashX=damp(cat.squashX,1,10.0,dt)
      cat.squashY=damp(cat.squashY,1,10.0,dt)
    }

    // Tail phase lagged (~180ms) with amplitude gently decaying over time when idle
    const desiredTailAmp=targetTailWagAmp*(isNight()?0.84:1)
    cat.tailLagAmp=damp(cat.tailLagAmp,desiredTailAmp,5.5,dt)
    cat.tailWagAmp=damp(cat.tailWagAmp,cat.tailLagAmp,4.6,dt)
    cat.tailWagPhase+=dt*tailSpeed*(isNight()?0.82:1)

    // 3200ms ± 400ms sinusoidal belly breathing
    cat.breathPhase+=dt*(Math.PI*2/cat.breathPeriod)
    if(cat.walkBlend<0.1&&cat.state!=='eating'){
      const sleepingBreath=cat.state==='sleeping'||cat.state==='entry-ripple'
      const breathAmp=sleepingBreath?0.026:0.015
      const breath=Math.sin(cat.breathPhase)*breathAmp
      cat.squashX+=breath*0.18
      cat.squashY-=breath*0.18
    }
  }

  const canShareYawn=(source:CatAgent,listener:CatAgent)=>source.state==='yawn'&&!source.pressActive&&!source.holdPetActive&&
    (listener.state==='sit-calm'||listener.state==='loaf-happy')&&!listener.pressActive&&!listener.holdPetActive&&!listener.reaction&&
    Math.hypot(source.x-listener.x,source.y-listener.y)<=290*baseScale()&&
    !isSpotBlocked(source.x,source.y,source)&&!isSpotBlocked(listener.x,listener.y,listener)

  const stepSharedYawn=(a:CatAgent,b:CatAgent,dt:number)=>{
    if(sharedYawn){
      const {source,listener,respondAt}=sharedYawn
      if(!canShareYawn(cats[source],cats[listener]))sharedYawn=null
      else if(time>=respondAt){
        sharedYawn=null
        enterState(cats[listener],'yawn',2.2)
      }
      return
    }
    if(time<nextSharedYawnAt)return
    const source=a.state==='yawn'?a:b
    const listener=source===a?b:a
    // Schedule once as the original yawn becomes visible, using the same marker as its breath puff.
    if(source.state!=='yawn'||source.yawnPuffSpawned||source.stateTimer+dt<=source.stateDuration*YAWN_PEAK_PROGRESS)return
    if(!canShareYawn(source,listener))return
    sharedYawn={source:source.id,listener:listener.id,respondAt:time+0.48+Math.random()*0.14}
    nextSharedYawnAt=time+SHARED_YAWN_COOLDOWN
  }

  // ---------- Two-Cat Coordinator (Exclusive Pair Interactions + Mouse Arbitration + Soft Separation) ----------
  const stepTwoCatCoordinator=(dt:number,windowFocused:boolean)=>{
    if(isPrelude)return
    const s=baseScale()
    const u=0.78*s

    // 1) Mouse-toy chase arbitration: ONLY the single closest awake idle cat lingers & chases!
    if(!isUserBusy()&&!yarnOffer&&!yarnAim.active&&yarnResumeDelay===0&&!anyCatChasing()&&pointer.inside&&!pointer.overUi&&hover!=='cat'&&hover!=='bowl'&&hover!=='carrier'&&hover!=='bell'&&hover!=='item'&&hover!=='yarn'&&!anyCatDragging()&&heldItem===null){
      let best:CatAgent|null=null
      let bestDist=320*s
      for(const c of cats){
        if(c.chaseCooldown>0||c.state==='yawn'||c.id===sharedYawn?.listener||isRestingState(c)||!isCatAwakeIdle(c))continue
        const d=Math.hypot(pointer.x-c.x,pointer.y-(c.y-48*catU(c)))
        if(d<=bestDist){bestDist=d;best=c}
      }
      for(const c of cats){
        if(c===best){
          const prev=c.nearCatTimer
          c.nearCatTimer+=dt
          if(prev<0.3&&c.nearCatTimer>=0.3){
            spawnParticle({
              kind:'sparkle',x:c.x+c.facing*14*s*c.scaleMul,y:c.y-(74+c.sitBlend*14)*s*c.scaleMul,
              vx:c.facing*8,vy:-14,maxLife:0.55,size:6.5,rot:0.2,vrot:1.4,
            })
          }
          if(c.nearCatTimer>=1.0){
            c.chaseActive=true
            c.nearCatTimer=0
            startleBird()
            syncCursor()
            enterState(c,'chase',0)
            c.squashX=0.9
            c.squashY=1.14
            spawnParticle({kind:'sparkle',x:c.x,y:c.y-76*s*c.scaleMul,vx:0,vy:-20,maxLife:0.65,size:8,rot:0.2,vrot:1.8})
          }
        }else{
          c.nearCatTimer=Math.max(0,c.nearCatTimer-dt*1.4)
        }
      }
    }else{
      for(const c of cats){
        c.nearCatTimer=isRestingState(c)?0:Math.max(0,c.nearCatTimer-dt*1.5)
      }
    }

    if(cats.length<2||!companionEnabled)return
    const c0=cats[0]
    const c1=cats[1]
    if(isCatInEntry(c0)||isCatInEntry(c1)){
      sharedYawn=null
      return
    }

    // 2) Mid-air drag sibling watch & loyal carrier-guard when sibling is caged!
    if(c0.dragActive&&isCatAwakeIdle(c1)){
      enterState(c1,'sibling-watch',0)
    }else if(c1.dragActive&&isCatAwakeIdle(c0)){
      enterState(c0,'sibling-watch',0)
    }else if(carrier.occupantId!==null){
      const freeCat=cats[carrier.occupantId===0?1:0]
      if(
        freeCat&&isCatAwakeIdle(freeCat)&&
        pourTimer<=0&&foodLevel<=0.02&&
        heldItem===null&&groundItem===null&&fish.phase==='none'&&yarn.phase==='none'&&
        !freeCat.chaseActive&&!freeCat.holdPetActive
      ){
        enterState(freeCat,'carrier-guard',0)
      }
    }

    // 3) Periodic exclusive pair interactions (cuddle-sleep, mutual grooming, playful tag chase!)
    const pairQuiet=!isUserBusy()&&!steal.active&&!anyCatDragging()&&heldItem===null&&groundItem===null&&!anyCatChasing()&&pourTimer<=0&&foodLevel<=0.02&&!hasActiveRandomEvent()
    if(windowFocused&&pairQuiet)stepSharedYawn(c0,c1,dt)
    else sharedYawn=null
    if(pairQuiet&&!sharedYawn&&c0.state!=='yawn'&&c1.state!=='yawn'){
      pairCooldown-=dt
      if(pairCooldown<=0){
        const bothIdle=isCatAwakeIdle(c0)&&isCatAwakeIdle(c1)
        const c0Sleeping=c0.state==='sleeping'&&isCatAwakeIdle(c1)
        const c1Sleeping=c1.state==='sleeping'&&isCatAwakeIdle(c0)

        const cur=activeSeason()
        const cuddleChance=cur==='winter'?1.0:cur==='summer'&&!isNight()?0.25:0.85
        if(c0Sleeping&&Math.hypot(c0.x-c1.x,c0.y-c1.y)>86*s&&Math.random()<cuddleChance){
          enterState(c1,'pair-cuddle-approach',0)
          pairCooldown=(cur==='winter'?11:isNight()?18:14)+Math.random()*8
        }else if(c1Sleeping&&Math.hypot(c0.x-c1.x,c0.y-c1.y)>86*s&&Math.random()<cuddleChance){
          enterState(c0,'pair-cuddle-approach',0)
          pairCooldown=(cur==='winter'?11:isNight()?18:14)+Math.random()*8
        }else if(bothIdle){
          const roll=Math.random()
          const groomChance=cur==='winter'?0.72:cur==='spring'?0.38:cur==='summer'?(isNight()?0.35:0.65):(isNight()?0.65:0.46)
          if(cur==='winter'&&roll<0.28&&Math.hypot(c0.x-c1.x,c0.y-c1.y)>86*s){
            // Winter cozy cuddle: one curls up to nap, the sibling snuggles right beside!
            startNap(c0)
            enterState(c1,'pair-cuddle-approach',0)
          }else if(roll<groomChance){
            // Mutual grooming!
            const groomer=Math.random()<0.55?c0:c1
            enterState(groomer,'pair-groom-approach',0)
          }else{
            // Playful two-cat tag chase!
            const runner=Math.random()<0.65?c1:c0
            const chaser=runner===c0?c1:c0
            const b=propBounds()
            runner.pairTargetX=clamp(b.minX+Math.random()*(b.maxX-b.minX),b.minX+24,b.maxX-24)
            runner.pairTargetY=clamp(b.minY+24+Math.random()*(b.maxY-b.minY-24),b.minY+20,b.maxY-10)
            spawnParticle({kind:'sparkle',x:runner.x,y:runner.y-64*u,vx:0,vy:-18,maxLife:0.55,size:7,rot:0.2,vrot:1.8})
            enterState(runner,'pair-tag-runner',3.6)
            enterState(chaser,'pair-tag-chaser',3.6)
          }
          const cdBase=cur==='spring'||cur==='autumn'?12:cur==='winter'?16:(isNight()?20:14)
          pairCooldown=cdBase+Math.random()*8
        }else{
          pairCooldown=5+Math.random()*4
        }
      }
    }

    // 4) Soft pairwise separation so idle cats never stack identically on top of each other
    const exemptPair=(c:CatAgent)=>
      c.dragActive||c.state==='drag-fall'||c.state==='eating'||c.state==='walk-to-bowl'||
      c.state==='box-inside'||c.state==='pair-groomer'||c.state==='pair-groomee'||
      c.state==='pair-groom-approach'||c.state==='pair-cuddle-approach'||c.state==='sleeping'||
      c.state==='steal-approach'||c.state==='steal-carry'||c.state==='steal-guard'||
      c.state==='caged'||c.state==='caged-escape'||c.state==='carrier-guard'
    if(!exemptPair(c0)&&!exemptPair(c1)){
      const dx=c1.x-c0.x
      const dy=c1.y-c0.y
      const dist=Math.hypot(dx,dy)
      // Summer daytime: keep a slightly wider cooling gap; winter: sit a bit closer
      const cur=activeSeason()
      const minSep=(cur==='summer'&&!isNight()?86:cur==='winter'?64:74)*s
      if(dist>0.1&&dist<minSep){
        const push=(minSep-dist)*Math.min(1,dt*3.5)*0.5
        const nx=dx/dist
        const ny=dy/dist
        const minSepX=54*s
        const maxSepX=Math.max(minSepX+20,layout.width-58*s)
        const minSepY=Math.max(layout.topbarBottom+104*u,138)
        const maxSepY=Math.max(minSepY,layout.footerTop-10)
        c0.x=clamp(c0.x-nx*push,minSepX,maxSepX)
        c0.y=clamp(c0.y-ny*push,minSepY,maxSepY)
        c1.x=clamp(c1.x+nx*push,minSepX,maxSepX)
        c1.y=clamp(c1.y+ny*push,minSepY,maxSepY)
      }
    }
  }

  // ---------- Main Frame Step ----------
  const stepBreathOnly=(dt:number)=>{
    if(destroyed)return
    time+=dt
    for(const cat of cats){
      if(cat.state==='companion-off')continue
      cat.breathPhase+=dt*(Math.PI*2/cat.breathPeriod)
      const breath=Math.sin(cat.breathPhase)*0.018
      cat.squashX=1+breath*0.18
      cat.squashY=1-breath*0.18
    }
    drawFrame()
  }

  const step=(dt:number,draw=true,windowFocused=true)=>{
    if(destroyed)return
    time+=dt
    if(seasonTransition){
      seasonTransition.progress=clamp(seasonTransition.progress+dt/0.78,0,1)
      if(seasonTransition.progress>=1){
        season=seasonTransition.to
        seasonTransition=null
      }
    }
    if(stealCooldown>0)stealCooldown=Math.max(0,stealCooldown-dt)
    if(!userBusyHeld&&userBusyTimer>0)userBusyTimer=Math.max(0,userBusyTimer-dt)

    // Smooth pointer speed for fast pass-by detection (Layer 1 ears/eyes ONLY vs 300ms dwell)
    if(pointer.inside){
      const instSpd=Math.hypot(pointer.x-prevPointerX,pointer.y-prevPointerY)/Math.max(dt,0.008)
      pointerSpeed=damp(pointerSpeed,instSpd,10,dt)
      prevPointerX=pointer.x
      prevPointerY=pointer.y
    }else{
      pointerSpeed=0
    }

    // Summon bell chime damped spring
    if(Math.abs(summonBell.angle)>0.002||Math.abs(summonBell.vel)>0.01){
      const bellAcc=-summonBell.angle*165-summonBell.vel*7.8
      summonBell.vel+=bellAcc*dt
      summonBell.angle=clamp(summonBell.angle+summonBell.vel*dt,-0.52,0.52)
    }else{
      summonBell.angle=0
      summonBell.vel=0
    }

    // Space-capsule carrier door, comfort timer & shake physics
    if(carrier.comfortTimer>0){
      carrier.comfortTimer=Math.max(0,carrier.comfortTimer-dt)
    }
    if(carrier.doorHoldTimer>0){
      carrier.doorHoldTimer=Math.max(0,carrier.doorHoldTimer-dt)
    }
    const cPosNow=!isPrelude?carrierPosition():null
    const dragCatNow=draggedCatId!==null?cats[draggedCatId]:null
    const dropReadyNow=Boolean(
      cPosNow&&dragCatNow&&carrier.occupantId===null&&
      Math.hypot(dragCatNow.x-cPosNow.x,(dragCatNow.y-36*catU(dragCatNow))-(cPosNow.y-44*0.78*baseScale()))<=86*baseScale(),
    )
    const snackReadyNow=Boolean(
      cPosNow&&heldItem&&(heldItem.kind==='fish'||heldItem.kind==='treat'||heldItem.kind==='catnip')&&
      carrier.occupantId!==null&&
      Math.hypot(heldItem.x-cPosNow.x,heldItem.y-(cPosNow.y-44*0.78*baseScale()))<=92*baseScale(),
    )
    const targetDoorOpen=carrier.doorHoldTimer>0?1:(dropReadyNow||snackReadyNow?0.55:0)
    carrier.doorOpen=damp(carrier.doorOpen,targetDoorOpen,9.5,dt)
    if(carrier.occupantId===null||cats[carrier.occupantId]?.state!=='caged-escape'){
      carrier.shake=damp(carrier.shake,0,9.5,dt)
    }

    // Pouring animation & shared bowl notification
    if(pourTimer>0){
      pourTimer=Math.max(0,pourTimer-dt)
      const bowl=bowlPosition()
      if(bowl&&pourTimer>0.2){
        pourAccum+=dt
        while(pourAccum>=0.065){
          pourAccum-=0.065
          kibbles.push({
            x:bowl.x+16+(Math.random()-0.5)*10,
            y:bowl.y-42,
            vx:-18+(Math.random()-0.5)*22,
            vy:25+Math.random()*25,
            size:3.1+Math.random()*1.4,
            rot:Math.random()*Math.PI,
          })
        }
      }
      if(!pourTriggeredWalk&&pourTimer<0.95&&bowl){
        pourTriggeredWalk=true
        for(const cat of cats){
          if(isCatInEntry(cat)||cat.dragActive||cat.state==='drag-fall'||cat.state==='caged'||cat.state==='caged-escape')continue
          if(cat.state==='eating'||cat.state==='walk-to-bowl'||cat.state==='alert')continue
          if(cat.deepSleep)popSleepBubble(cat,false)
          if(cat.state==='box-inside'){box.phase='fade';boxOwnerId=null}
          cat.facing=bowl.x<cat.x?-1:1
          cat.squashX=0.92
          cat.squashY=1.12
          spawnParticle({kind:'alert',x:cat.x,y:cat.y-88*catU(cat),vx:0,vy:-16,maxLife:0.55,size:11,rot:0,vrot:0})
          enterState(cat,'alert',0.38+cat.id*0.18)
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

    const u=0.78*baseScale()
    const s=baseScale()
    if(!isPrelude){
      inactivityTimer+=dt
      stepYarnOffer(dt,windowFocused)

      // Random event spawner (quiet while user is actively typing/scrolling/selecting)
      if(!hasActiveRandomEvent()&&!isUserBusy()){
        randomEventCooldown-=dt
        if(randomEventCooldown<=0){
          const hasAnyIdle=cats.some(c=>isCatAwakeIdle(c)&&!c.chaseActive&&!c.holdPetActive&&!c.dragActive)
          if(hasAnyIdle&&pourTimer<=0&&Math.random()<(isNight()?0.68:0.84)){
            triggerNextRandomEvent()
            randomEventCooldown=nextEventInterval()
          }else{
            randomEventCooldown=isNight()?(10+Math.random()*6):(6+Math.random()*4)
          }
        }
      }

      // Bird physics
      if(bird.phase==='falling'){
        bird.timer+=dt
        bird.wingPhase+=dt*22
        bird.vy=Math.min(185,bird.vy+240*dt)
        bird.x+=Math.sin(bird.timer*10)*28*dt
        bird.y+=bird.vy*dt
        if(Math.random()<dt*2.4){
          spawnParticle({kind:'feather',x:bird.x,y:bird.y-10,vx:(Math.random()-0.5)*22,vy:-8,maxLife:1.2,size:5.5,rot:Math.random()*Math.PI,vrot:1.4})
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
        if(!birdCatNoticed&&bird.timer>0.28&&pourTimer<=0){
          const hunter=closestIdleCatTo(bird.x,bird.groundY)
          if(hunter){
            birdCatNoticed=true
            enterState(hunter,'bird-alert',0.42)
            hunter.squashX=0.92
            hunter.squashY=1.12
            spawnParticle({kind:'alert',x:hunter.x,y:hunter.y-105*catU(hunter),vx:0,vy:-16,maxLife:0.55,size:11,rot:0,vrot:0})
          }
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

      // Butterfly / Firefly physics
      if(butterfly.phase==='flutter'){
        butterfly.timer+=dt
        butterfly.wingPhase+=dt*21
        const bBounds=propBounds()
        butterfly.x+=butterfly.vx*dt
        butterfly.y=butterfly.baseY+Math.sin(butterfly.timer*4.5)*22*u
        if(butterfly.x<bBounds.minX+16){butterfly.vx=Math.abs(butterfly.vx);butterfly.facing=1}
        if(butterfly.x>bBounds.maxX-16){butterfly.vx=-Math.abs(butterfly.vx);butterfly.facing=-1}
        const alreadyPlaying=cats.some(c=>c.state==='butterfly-play')
        if(!alreadyPlaying&&pourTimer<=0){
          const player=closestIdleCatTo(butterfly.x,butterfly.y)
          if(player&&Math.abs(butterfly.x-player.x)<220*s){
            player.butterflySwatMark=0
            enterState(player,'butterfly-play',3.4)
          }
        }
        if(butterfly.timer>5.2||butterfly.swats>=2){
          butterfly.phase='flee'
          butterfly.vx=(butterfly.x>=cats[0].x?1:-1)*155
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

      // Yarn ball 2D physics (freezes smoothly while user holds & aims directional flick)
      if(!yarnOffer&&!yarnAim.active&&yarnResumeDelay===0){
        if(yarn.phase==='rolling'||yarn.phase==='exit'){
          yarn.timer+=dt
          yarn.x+=yarn.vx*dt
          yarn.y+=yarn.vy*dt
          const ySpeed=Math.hypot(yarn.vx,yarn.vy)
          const spinSign=Math.abs(yarn.vx)>=Math.abs(yarn.vy)*0.35?(yarn.vx>=0?1:-1):(yarn.vy>=0?1:-1)
          yarn.rot+=(ySpeed*dt*spinSign)/Math.max(8,yarn.radius*u)
          if(yarn.phase==='rolling'){
            const decay=Math.exp(-1.12*dt)
            yarn.vx*=decay
            yarn.vy*=decay
          }
          if(ySpeed>12){
            const nx=yarn.vx/ySpeed
            const ny=yarn.vy/ySpeed
            yarn.trailX.unshift(yarn.x-nx*yarn.radius*u*0.72)
            yarn.trailY.unshift(yarn.y-ny*yarn.radius*u*0.72+yarn.radius*u*0.35)
            if(yarn.trailX.length>14){yarn.trailX.pop();yarn.trailY.pop()}
          }
          if(yarn.phase==='rolling'){
            const yarnMinX=24
            const yarnMaxX=Math.max(24,layout.width-24)
            const yarnMinY=24
            const yarnMaxY=Math.max(24,layout.height-24)
            let bounced=false
            if(yarn.x<yarnMinX||yarn.x>yarnMaxX){
              yarn.vx*=-0.78
              yarn.vy*=0.92
              yarn.x=clamp(yarn.x,yarnMinX,yarnMaxX)
              bounced=true
            }
            if(yarn.y<yarnMinY||yarn.y>yarnMaxY){
              yarn.vy*=-0.78
              yarn.vx*=0.92
              yarn.y=clamp(yarn.y,yarnMinY,yarnMaxY)
              bounced=true
            }
            if(bounced&&ySpeed>125){
              spawnParticle({kind:'sparkle',x:yarn.x,y:yarn.y,vx:(Math.random()-0.5)*28,vy:-16-Math.random()*14,maxLife:0.42,size:5.5,rot:0.2,vrot:2.0})
            }
            const chasingYarn=cats.some(c=>c.state==='yarn-chase')
            if(!chasingYarn&&pourTimer<=0&&yarn.timer>0.25){
              const chaser=closestIdleCatTo(yarn.x,yarn.y,yarnLastBatter)??closestIdleCatTo(yarn.x,yarn.y)
              if(chaser)enterState(chaser,'yarn-chase',0)
            }
            if((ySpeed<18&&yarn.bats>=2)||yarn.timer>11.5){
              yarn.phase='exit'
              yarn.vx=(yarn.x>=layout.width*0.5?1:-1)*220
              yarn.vy=(Math.random()-0.5)*36
            }
          }else if(yarn.x<-60||yarn.x>layout.width+60||yarn.y<-60||yarn.y>layout.height+60){
            yarn.phase='none'
            yarn.vx=0
            yarn.vy=0
            yarn.trailX.length=0
            yarn.trailY.length=0
            yarnLastBatter=null
          }
        }else if(yarn.phase==='idle'){
          yarn.timer+=dt
          if(yarn.timer>10.5){
            yarn.phase='exit'
            yarn.vx=(yarn.x>=layout.width*0.5?1:-1)*210
            yarn.vy=0
          }
        }
      }

      // Falling leaf physics
      if(leaf.phase==='falling'){
        leaf.timer+=dt
        leaf.swayPhase+=dt*3.4
        leaf.x+=(leaf.vx+Math.sin(leaf.swayPhase)*38)*dt
        leaf.y+=leaf.vy*dt
        leaf.rot=Math.sin(leaf.swayPhase)*0.55
        if(!cats.some(c=>c.state==='leaf-catch')&&pourTimer<=0&&leaf.y>layout.topbarBottom+65){
          const catcher=closestIdleCatTo(leaf.x,leaf.groundY)
          if(catcher)enterState(catcher,'leaf-catch',0)
        }
        if(leaf.y>=leaf.groundY){
          leaf.y=leaf.groundY
          leaf.phase='caught'
          leaf.timer=0
          leaf.rot=0.12
        }
      }else if(leaf.phase==='caught'){
        leaf.timer+=dt
        if(leaf.timer>3.2){leaf.phase='blow';leaf.vx=165;leaf.vy=-58}
      }else if(leaf.phase==='blow'){
        leaf.x+=leaf.vx*dt
        leaf.y+=leaf.vy*dt
        leaf.rot+=dt*4.5
        if(leaf.x>layout.width+40||leaf.y<layout.topbarBottom-40)leaf.phase='none'
      }

      // Laser dot physics
      if(laser.phase==='active'){
        laser.timer+=dt
        laser.jitterPhase+=dt
        if(!cats.some(c=>c.state==='laser-stalk'||c.state==='laser-pounce')&&pourTimer<=0&&laser.timer>0.2){
          const stalker=closestIdleCatTo(laser.x,laser.y)
          if(stalker){stalker.laserWigglePhase=0;enterState(stalker,'laser-stalk',0.78)}
        }
        if(laser.timer>9.0)laser.phase='none'
      }

      // Cardboard box physics
      if(box.phase==='appear'){
        box.timer+=dt
        box.alpha=damp(box.alpha,1,7,dt)
        box.scale=damp(box.scale,1,8,dt)
        if(box.timer>0.42){
          box.phase='idle'
          box.timer=0
          if(pourTimer<=0){
            const explorer=closestIdleCatTo(box.x,box.y)
            if(explorer){boxOwnerId=explorer.id;enterState(explorer,'box-approach',0)}
          }
        }
      }else if(box.phase==='idle'||box.phase==='occupied'){
        box.timer+=dt
        box.alpha=damp(box.alpha,1,8,dt)
        box.scale=damp(box.scale,1,8,dt)
        box.shake=damp(box.shake,0,10,dt)
        if(box.phase==='idle'&&box.timer>7.5){box.phase='fade';boxOwnerId=null}
      }else if(box.phase==='fade'){
        box.alpha=damp(box.alpha,0,5.5,dt)
        box.scale=damp(box.scale,0.82,5.5,dt)
        if(box.alpha<=0.03){box.phase='none';box.alpha=0;boxOwnerId=null}
      }
      stepBoxPlay(dt,windowFocused)

      // Dried fish physics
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
          if(pourTimer<=0){
            const eater=closestIdleCatTo(fish.x,fish.groundY)
            if(eater)enterState(eater,'fish-approach',0)
          }
        }
      }else if(fish.phase==='landed'){
        fish.timer+=dt
        fish.squash=damp(fish.squash,1,12,dt)
        if(fish.timer>10.5)fish.phase='none'
      }

      // Perched, held & ground interactive control items physics
      for(const pItem of perchedItems){
        pItem.alpha=damp(pItem.alpha,1,5.2,dt)
      }
      const maxPerched=Math.min(4,layout.itemAnchors?.length??0)
      if(perchedItems.length<maxPerched&&heldItem===null){
        itemRespawnTimer-=dt
        if(itemRespawnTimer<=0){
          spawnOnePerchedItem()
          itemRespawnTimer=14+Math.random()*6
        }
      }
      if(heldItem){
        const instVx=(heldItem.x-heldItem.prevX)/Math.max(dt,0.008)
        const instVy=(heldItem.y-heldItem.prevY)/Math.max(dt,0.008)
        heldItem.vx=damp(heldItem.vx,instVx,14,dt)
        heldItem.vy=damp(heldItem.vy,instVy,14,dt)
        heldItem.prevX=heldItem.x
        heldItem.prevY=heldItem.y
        const targetSwing=clamp(-heldItem.vx*0.0014,-0.68,0.68)
        const swingAcc=(targetSwing-heldItem.swingAngle)*44-heldItem.swingVel*6.5
        heldItem.swingVel+=swingAcc*dt
        heldItem.swingAngle=clamp(heldItem.swingAngle+heldItem.swingVel*dt,-0.82,0.82)
        if(heldItem.swatCooldown>0)heldItem.swatCooldown=Math.max(0,heldItem.swatCooldown-dt)

        if(heldItem.kind==='treat'){
          if(snackReadyNow&&cPosNow){
            heldItem.progress=Math.max(0,heldItem.progress-dt*0.36)
            carrier.comfortTimer=Math.max(carrier.comfortTimer,3.6)
            carrier.nextAttemptAt=Math.max(carrier.nextAttemptAt,carrier.trappedTime+9.5)
            heldItem.lickAccum+=dt
            if(heldItem.lickAccum>=0.42){
              heldItem.lickAccum=0
              spawnParticle({
                kind:'heart',x:cPosNow.x+(Math.random()-0.5)*28*u,y:cPosNow.y-58*u,
                vx:(Math.random()-0.5)*14,vy:-22,maxLife:1.05,size:9,rot:(Math.random()-0.5)*0.3,vrot:0.4,
              })
            }
          }
          for(const c of cats){
            if(canRespondToUserItem(c))enterState(c,'treat-follow',0)
          }
          if(heldItem.progress<=0){
            for(const c of cats){
              if(c.state==='treat-follow'){
                spawnPetBurst(c.x,c.y-50*catU(c))
                if(heldItem.treatLickers?.has(c.id))washAfterEating(c,'knead')
                else enterState(c,'knead',2.8)
              }
            }
            heldItem=null
            syncCursor()
          }
        }else if(heldItem.kind==='wand'){
          for(const c of cats){
            if(canRespondToUserItem(c))enterState(c,'wand-play',0)
          }
        }
      }
      if(groundItem){
        groundItem.timer+=dt
        if(!cats.some(c=>c.state==='treat-follow')){
          const c=closestItemResponderTo(groundItem.x,groundItem.y)
          if(c)enterState(c,'treat-follow',0)
        }
        if(groundItem.timer>12||groundItem.progress<=0)groundItem=null
      }

      // Daytime warm sunbeam physics (both cats can share sunbathing!)
      if(sunbeam.phase==='appear'){
        sunbeam.timer+=dt
        sunbeam.motePhase+=dt*1.4
        sunbeam.alpha=damp(sunbeam.alpha,1,4.5,dt)
        if(sunbeam.timer>0.65){
          sunbeam.phase='active'
          sunbeam.timer=0
          if(pourTimer<=0&&!isNight()){
            for(const c of cats){
              if(isCatAwakeIdle(c)&&!c.chaseActive&&!c.holdPetActive)enterState(c,'sunbeam-approach',0)
            }
          }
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

    // Step two-cat arbitration & pair coordinator, then each active CatAgent
    stepTwoCatCoordinator(dt,windowFocused)
    for(const cat of cats){
      if(cat.state==='companion-off')continue
      stepCat(cat,dt)
      clampActiveCatToLayout(cat,false)
    }

    stepSeasonalAccumulation(dt)

    for(let i=particles.length-1;i>=0;i--){
      const p=particles[i]
      p.life+=dt
      if(p.kind==='crumb')p.vy+=240*dt
      if(p.kind==='feather'||p.kind==='petal'||p.kind==='maple')p.x+=Math.sin(time*6+i)*18*dt
      if(p.kind==='petal'||p.kind==='maple')p.vy+=52*dt
      if(p.kind==='snow'){p.x+=Math.sin(time*4.5+i)*12*dt;p.vy+=28*dt}
      p.x+=p.vx*dt
      p.y+=p.vy*dt
      p.rot+=p.vrot*dt
      if(p.life>=p.maxLife)particles.splice(i,1)
    }

    if(draw)drawFrame()
  }

  const renderStatic=()=>{
    if(destroyed)return
    if(seasonTransition){
      season=seasonTransition.to
      seasonTransition=null
    }
    if(steal.active)releaseStolenControl(true)
    carrier.occupantId=null
    carrier.shake=0
    carrier.doorOpen=0
    carrier.doorHoldTimer=0
    carrier.trappedTime=0
    carrier.attempts=0
    carrier.comfortTimer=0
    draggedCatId=null
    holdPetCatId=null
    heldItem=null
    groundItem=null
    hoveredItemId=null
    perchedItems.length=0
    rememberedAnchorKinds.clear()
    offscreenLedges.clear()
    seasonalFallers.length=0
    snowLedges.length=0
    seasonalSpawnAccum=0
    summonBell.angle=0
    summonBell.vel=0
    pressedCatId=null
    userBusyHeld=false
    userBusyTimer=0
    clearTransientProps()
    nextYarnOfferAt=time+14
    if(fgCtx){
      fgCtx.setTransform(dpr,0,0,dpr,0,0)
      fgCtx.clearRect(0,0,layout.width,layout.height)
      fgDirty=false
    }
    for(const cat of cats){
      const h=homePoint(cat.id)
      const hiddenCompanion=cat.id===1&&!companionEnabled
      cat.dragActive=false
      cat.rememberLanding=false
      cat.dragSwingAngle=0
      cat.dropPlayTimer=0
      cat.pendingReturnHome=false
      cat.feedDragAwayCount=0
      cat.dodgeHopCooldown=0
      cat.eatGuardAlertCooldown=0
      cat.chaseActive=false
      cat.catOnForeground=false
      cat.occludedTimer=0
      cat.uncoveredTimer=0
      cat.foregroundTimer=0
      cat.hopDepthScale=1
      cat.deepSleep=false
      cat.sleepBubbleRadius=0
      cat.holdPetActive=false
      cat.reaction=null
      cat.pressActive=false
      cat.pressOffsetY=0
      cat.purrRipplePhase=0
      cat.returnRubPending=false
      cat.earFocusX=0
      cat.eyeGazeX=0
      cat.eyeGazeY=0
      cat.pupilScale=1
      cat.gazeDwellTimer=0
      cat.gazeAwayTimer=0
      cat.gazeStage=0
      cat.sighTimer=0
      cat.chestSighDrop=0
      cat.landBounceTimer=-1
      cat.edgeClingTimer=0
      cat.exhaustedSleeping=false
      cat.interactStreak=0
      cat.x=hiddenCompanion?(layout.width+92*catU(cat)):h.x
      cat.y=h.y
      cat.state=hiddenCompanion?'companion-off':(cat.id===0?'loaf-happy':'sit-calm')
      cat.sitBlend=cat.id===0?0:1
      cat.walkBlend=0
      cat.runBlend=0
      cat.stretchBlend=0
      cat.scratchBlend=0
      cat.groomBlend=0
      cat.bellyBlend=0
      cat.kneadBlend=0
      cat.startleFluff=0
      cat.airplaneEars=0
      cat.jumpOffsetY=0
      cat.swatExtend=0
      cat.headDrop=0
      cat.headTilt=0
      cat.rubOffsetX=0
      cat.rubOffsetY=0
      cat.earFold=0
      cat.mouthOpen=0
      cat.blushBoost=0
      cat.facing=-1
      cat.facingScale=1
      cat.squashX=1
      cat.squashY=1
    }
    initializedPos=true
    syncCursor()
    drawFrame()
  }

  const destroy=()=>{
    destroyed=true
    seasonTransition=null
    if(steal.active)releaseStolenControl(true)
    carrier.occupantId=null
    carrier.shake=0
    carrier.doorOpen=0
    carrier.doorHoldTimer=0
    carrier.trappedTime=0
    carrier.attempts=0
    carrier.comfortTimer=0
    draggedCatId=null
    holdPetCatId=null
    heldItem=null
    groundItem=null
    hoveredItemId=null
    perchedItems.length=0
    rememberedAnchorKinds.clear()
    offscreenLedges.clear()
    seasonalFallers.length=0
    snowLedges.length=0
    seasonalSpawnAccum=0
    summonBell.angle=0
    summonBell.vel=0
    for(const cat of cats){
      cat.dragActive=false
      cat.chaseActive=false
      cat.holdPetActive=false
    }
    clearTransientProps()
    particles.length=0
    kibbles.length=0
    seasonalFallers.length=0
    snowLedges.length=0
    wornAccessoryHits.length=0
    petAreaHits.length=0
  }

  return{
    setTone,
    setSeason(nextSeason){
      const currentTarget=seasonTransition?seasonTransition.to:season
      if(destroyed||nextSeason===currentTarget)return
      blowAwaySeasonalFallers(f=>
        (nextSeason!=='spring'&&f.kind==='petal')||
        (nextSeason!=='autumn'&&(f.kind==='ginkgo'||f.kind==='maple'))
      )
      // Gently clear out-of-season transient props on season change
      if(nextSeason==='winter'&&butterfly.phase==='flutter'){
        butterfly.phase='flee'
        butterfly.vx=(butterfly.x>=layout.width*0.5?1:-1)*150
        butterfly.vy=-45
      }
      if(nextSeason==='summer'&&!isNight()&&sunbeam.phase==='appear'){
        sunbeam.phase='fade'
      }
      if(leaf.phase==='falling'||leaf.phase==='caught'){
        const validVariant=(nextSeason==='spring'&&leaf.variant==='petal')||
          (nextSeason==='winter'&&leaf.variant==='snow')||
          (nextSeason==='autumn'&&(leaf.variant==='ginkgo'||leaf.variant==='maple'))
        if(!validVariant){
          leaf.phase='blow'
          leaf.vx=165
          leaf.vy=-58
        }
      }
      randomEventCooldown=Math.min(randomEventCooldown,7.5)
      const reducedMotion=typeof window!=='undefined'&&(
        window.matchMedia('(prefers-reduced-motion: reduce)').matches||
        window.matchMedia('(prefers-contrast: more)').matches||
        window.matchMedia('(forced-colors: active)').matches
      )
      if(reducedMotion||isPrelude){
        season=nextSeason
        seasonTransition=null
      }else{
        const fromSeason=seasonTransition
          ?(seasonTransition.progress>=0.5?seasonTransition.to:seasonTransition.from)
          :season
        seasonTransition=fromSeason===nextSeason?null:{from:fromSeason,to:nextSeason,progress:0}
        if(!seasonTransition)season=nextSeason
      }
      if(initializedPos)drawFrame()
    },
    resize,
    syncScrollLayout,
    setHover,
    setPointer,
    cancelChase,
    hitTest,
    hitTestItem,
    hitTestWornAccessory,
    pressCat,
    releasePressCat,
    petCat,
    startHoldPet,
    endHoldPet,
    startDragCat,
    moveDragCat,
    endDragCat,
    isDraggingCat,
    startDragItem,
    startDragWornAccessory,
    moveDragItem,
    endDragItem,
    isDraggingItem,
    startAimYarn,
    moveAimYarn,
    endAimYarn,
    isAimingYarn,
    interactProp,
    clickCarrier,
    toggleCompanion,
    isCompanionEnabled,
    onPageSwitch,
    setUserBusy,
    notifyActivity,
    greetOnFocus,
    canStartSteal,
    isStealingActive,
    isThiefCatAt,
    startStealControl,
    releaseStolenControl,
    triggerPour,
    renderStatic,
    stepBreathOnly,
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
    const clearRadius=lerp(90*u,maxR,ease)
    const feather=Math.max(36,clearRadius*0.16)

    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,w,h)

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

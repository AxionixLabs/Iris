/**
 * 参数化猫咪骨骼与姿态绘制图集（支持多花色、多体型复用同一套手绘粗描边与步态关键帧）。
 */
import type {CatBreed,CatCoatPalette,SiameseCanvasPalette} from './palette'
import {drawMoonBell,drawSleepBubble} from './decorations'

export type CatEyeMode='calm'|'happy'|'enjoy'|'closed'|'wide'|'pout'|'sad'
export type AccessorySlot='head'|'face'|'neck'
export type CatAccessoryId='hat-beret'|'hat-crown'|'face-glasses'|'neck-bow'|'neck-scarf'|'neck-moon-bell'
export type CatPetArea='forehead'|'cheek'|'belly'|'tail'
type CanvasHitTest=(x:number,y:number)=>boolean
export const ALL_ACCESSORY_IDS:readonly CatAccessoryId[]=['hat-beret','hat-crown','face-glasses','neck-bow','neck-scarf','neck-moon-bell']
export interface CatOutfit{
  head:'hat-beret'|'hat-crown'|null
  face:'face-glasses'|null
  neck:'neck-bow'|'neck-scarf'|'neck-moon-bell'|null
  order:AccessorySlot[]
}
export function createEmptyOutfit():CatOutfit{
  return{head:null,face:null,neck:null,order:[]}
}
export function getAccessorySlot(id:CatAccessoryId):AccessorySlot{
  if(id==='hat-beret'||id==='hat-crown')return 'head'
  if(id==='face-glasses')return 'face'
  return 'neck'
}
export function equipCatAccessory(
  outfit:CatOutfit,
  id:CatAccessoryId,
):{next:CatOutfit;action:'equipped'|'replaced'|'removed'}{
  const slot=getAccessorySlot(id)
  const next:CatOutfit={
    head:outfit.head,
    face:outfit.face,
    neck:outfit.neck,
    order:[...outfit.order],
  }
  const current=next[slot]
  if(current===id){
    next[slot]=null
    next.order=next.order.filter(s=>s!==slot)
    return{next,action:'removed'}
  }
  const wasOccupied=current!==null
  ;(next as Record<AccessorySlot,CatAccessoryId|null>)[slot]=id
  next.order=next.order.filter(s=>s!==slot)
  next.order.push(slot)
  // Max 2 equipped accessories simultaneously: evict oldest slot if a 3rd distinct slot is added
  while(next.order.length>2){
    const evicted=next.order.shift()!
    ;(next as Record<AccessorySlot,CatAccessoryId|null>)[evicted]=null
  }
  return{next,action:wasOccupied?'replaced':'equipped'}
}
interface CatSocket{
  x:number
  y:number
  rot:number
  scale:number
}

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

export interface CatPoseInput{
  breed:CatBreed
  scaleMul:number
  x:number
  y:number
  facingScale:number
  state:string
  eyeMode:CatEyeMode
  isDragged:boolean
  sitBlend:number
  walkBlend:number
  runBlend:number
  stretchBlend:number
  scratchBlend:number
  scratchPhase:number
  groomBlend:number
  groomPhase:number
  bellyBlend:number
  bellyPhase:number
  kneadBlend:number
  kneadPhase:number
  startleFluff:number
  jumpOffsetY:number
  hopDepthScale:number
  swatExtend:number
  headDrop:number
  headTilt:number
  rubOffsetX:number
  rubOffsetY:number
  earFold:number
  mouthOpen:number
  lipLick?:number
  blushBoost:number
  squashX:number
  squashY:number
  pawCycles:number
  tailWagPhase:number
  tailWagAmp:number
  blinkProgress:number
  dragSwingAngle:number
  dragKickPhase:number
  peekLookX:number
  peekLookY:number
  sleepBubbleRadius:number
  // 3-layer lifelike micro-motion inputs (attention layer / tactile press / sigh / purr / edge cling)
  earFocusX?:number
  eyeGazeX?:number
  eyeGazeY?:number
  pupilScale?:number
  pressOffsetY?:number
  chestSighDrop?:number
  purrRipplePhase?:number
  edgeClingBlend?:number
  outfit?:CatOutfit
  heldAccessory?:CatAccessoryId
  bellyTickle?:number
}

export interface CatDrawEnv{
  baseScale:number
  coat:CatCoatPalette
  palette:SiameseCanvasPalette
  isNight:boolean
  pointer:{x:number;y:number}
  lookTarget?:{x:number;y:number}|null
  bowlPos:{x:number;y:number}|null
  hasFood:boolean
  onAccessoryDrawn?:(id:CatAccessoryId,contains:CanvasHitTest)=>void
  onPetAreaDrawn?:(area:CatPetArea,contains:CanvasHitTest)=>void
}

const LEG_REACH=0.88
const LEG_WIDTH_SCALE=1.32

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t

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

export function drawCatAgent(
  ctx:CanvasRenderingContext2D,
  cat:CatPoseInput,
  env:CatDrawEnv,
){
  const {coat,palette,isNight,pointer,bowlPos,hasFood}=env
  const lookPt=env.lookTarget??pointer
  const s=env.baseScale*cat.scaleMul
  const u=0.78*s
  const lw=4.2*u
  const invertCurrentTransform=():DOMMatrix|null=>{
    const m=ctx.getTransform()
    const det=m.a*m.d-m.b*m.c
    if(!Number.isFinite(det)||Math.abs(det)<1e-6)return null
    return m.invertSelf()
  }
  const ellipseHitArea=(x:number,y:number,rx:number,ry:number):CanvasHitTest=>{
    if(rx<=0||ry<=0||u<=0)return ()=>false
    const inverse=invertCurrentTransform()
    if(!inverse)return ()=>false
    return (canvasX,canvasY)=>{
      const dx=(inverse.a*canvasX+inverse.c*canvasY+inverse.e-x*u)/(rx*u)
      const dy=(inverse.b*canvasX+inverse.d*canvasY+inverse.f-y*u)/(ry*u)
      return dx*dx+dy*dy<=1
    }
  }
  const recordAccessory=(id:CatAccessoryId,x:number,y:number,rx:number,ry:number)=>{
    env.onAccessoryDrawn?.(id,ellipseHitArea(x,y,rx,ry))
  }
  const recordPetArea=(area:CatPetArea,x:number,y:number,rx:number,ry:number)=>{
    env.onPetAreaDrawn?.(area,ellipseHitArea(x,y,rx,ry))
  }

  const drawSoftShade=(cx:number,cy:number,rx:number,ry:number,rot:number,alpha=1)=>{
    if(alpha<=0.01)return
    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(rot)
    ctx.scale(1,ry/Math.max(1,rx))
    const grad=ctx.createRadialGradient(0,0,rx*0.06,0,0,rx)
    grad.addColorStop(0,coat.shade)
    grad.addColorStop(1,coat.shadeSoft)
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
    grad.addColorStop(0,coat.blush)
    grad.addColorStop(1,coat.blushSoft)
    ctx.globalAlpha*=alpha
    ctx.fillStyle=grad
    ctx.beginPath()
    ctx.arc(0,0,rx,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  const drawDot=(dx:number,dy:number,r:number,color=coat.outline)=>{
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.arc(dx,dy,r,0,Math.PI*2)
    ctx.fill()
  }

  // Subtle hand-drawn 3-stroke tabby forehead marks for ginger-white coat
  const drawForeheadTabby=(fx:number,fy:number,rot:number)=>{
    if(!coat.tabbyStripe)return
    ctx.save()
    ctx.translate(fx,fy)
    ctx.rotate(rot)
    ctx.strokeStyle=coat.tabbyStripe
    ctx.lineWidth=lw*0.56
    ctx.lineCap='round'
    for(const [ox,len,ang] of [[-5.8*u,5.2*u,-0.16],[0,6.6*u,0],[5.8*u,5.2*u,0.16]] as const){
      ctx.beginPath()
      ctx.moveTo(ox,0)
      ctx.lineTo(ox+Math.sin(ang)*len,len)
      ctx.stroke()
    }
    ctx.restore()
  }

  const drawCatFluffTicks=(tx:number,ty:number,angle:number,count:number,tickLw:number,scale=1)=>{
    const c=Math.cos(angle)
    const sn=Math.sin(angle)
    ctx.save()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=tickLw*0.72
    ctx.lineCap='round'
    for(let i=0;i<count;i++){
      const oy=(i-(count-1)*0.5)*4.4*scale
      const px=tx+(-oy*sn)
      const py=ty+(oy*c)
      const dx=2.1*scale*c
      const dy=2.1*scale*sn
      ctx.beginPath()
      ctx.moveTo(px-dx,py-dy)
      ctx.lineTo(px+dx,py+dy)
      ctx.stroke()
    }
    ctx.restore()
  }

  const drawSoftPawBun=(px:number,py:number,rx:number,ry:number,pawLw:number,showTicks:boolean)=>{
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,0,Math.PI*2)
    ctx.fillStyle=coat.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(px+rx*0.08,py+ry*0.16,rx*0.88,ry*0.82,0,0.92)
    ctx.restore()

    ctx.strokeStyle=coat.outline
    ctx.lineCap='round'
    ctx.lineWidth=pawLw*0.88
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,Math.PI*1.28,Math.PI*1.64)
    ctx.stroke()
    ctx.lineWidth=pawLw*0.94
    ctx.beginPath()
    ctx.ellipse(px,py,rx,ry,0,Math.PI*0.14,Math.PI*0.88)
    ctx.stroke()

    if(showTicks){
      drawCatFluffTicks(px-rx*0.94,py-ry*0.08,0.25,2,pawLw*0.65,0.72*u)
    }
  }

  // Layered slot accessory renderers driven purely by pose sockets (auto-adapts to all 7 poses & breeds)
  const drawNeckSlot=(socket:CatSocket)=>{
    const neck=cat.outfit?.neck
    if(!neck)return
    const sway=Math.sin(cat.tailWagPhase*1.15)*(0.07+cat.walkBlend*0.14)
    ctx.save()
    ctx.translate(socket.x,socket.y)
    ctx.rotate(socket.rot)
    ctx.scale(socket.scale,socket.scale)
    ctx.lineCap='round'
    ctx.lineJoin='round'

    if(neck==='neck-moon-bell'){
      if(env.onAccessoryDrawn){
        const collar=ellipseHitArea(0,-0.5,20,5.5)
        const pendant=ellipseHitArea(-10*Math.sin(sway),3.5+10*Math.cos(sway),10,9)
        env.onAccessoryDrawn(neck,(x,y)=>collar(x,y)||pendant(x,y))
      }
      if(neck!==cat.heldAccessory)drawMoonBell(ctx,u,palette,sway)
      ctx.restore()
      return
    }
    recordAccessory(neck,0,3.5,neck==='neck-bow'?16.5:21,7)
    if(neck===cat.heldAccessory){
      ctx.restore()
      return
    }
    if(neck==='neck-bow'){
      // Subtle collar strap
      ctx.strokeStyle=palette.treatTubeStripe
      ctx.lineWidth=3.2*u
      ctx.beginPath()
      ctx.moveTo(-14*u,-2*u)
      ctx.quadraticCurveTo(0,4.5*u,14*u,-1.5*u)
      ctx.stroke()

      // Puffy hand-drawn ribbon bowtie
      ctx.fillStyle=palette.treatTubeStripe
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.64
      ctx.beginPath()
      ctx.ellipse(-7.5*u,2.8*u,7.2*u,4.4*u,-0.25,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(7.5*u,2.8*u,7.2*u,4.4*u,0.25,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0,2.8*u,3.2*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()

      // Tiny golden charm bell beneath bow knot
      ctx.fillStyle=palette.bellGold
      ctx.beginPath()
      ctx.arc(0,7.2*u,2.5*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }else if(neck==='neck-scarf'){
      // Gently swaying vertical scarf tail first
      ctx.save()
      ctx.translate(5.5*u,3.5*u)
      ctx.rotate(sway)
      recordAccessory(neck,0,10,6,12)
      ctx.fillStyle=palette.treatTubeStripe
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.66
      ctx.beginPath()
      ctx.roundRect(-4.5*u,0,9.5*u,17.5*u,3.5*u)
      ctx.fill()
      ctx.stroke()
      // Cozy knit stripe & fringe ticks
      ctx.strokeStyle=palette.bubbleShine
      ctx.lineWidth=1.7*u
      ctx.beginPath()
      ctx.moveTo(-3.2*u,11.5*u)
      ctx.lineTo(3.8*u,11.5*u)
      ctx.stroke()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=1.4*u
      ctx.beginPath()
      ctx.moveTo(-2.5*u,17.5*u);ctx.lineTo(-2.8*u,20.5*u)
      ctx.moveTo(0.2*u,17.5*u);ctx.lineTo(0.2*u,20.8*u)
      ctx.moveTo(2.9*u,17.5*u);ctx.lineTo(3.2*u,20.5*u)
      ctx.stroke()
      ctx.restore()

      // Plush curved neck wrap
      const traceWrap=()=>{
        ctx.beginPath()
        ctx.moveTo(-19*u,-2.5*u)
        ctx.quadraticCurveTo(0,5.2*u,19*u,-2.0*u)
        ctx.quadraticCurveTo(21.5*u,4.0*u,16.5*u,6.5*u)
        ctx.quadraticCurveTo(0,12.5*u,-16.5*u,6.2*u)
        ctx.quadraticCurveTo(-21.5*u,3.8*u,-19*u,-2.5*u)
        ctx.closePath()
      }
      traceWrap()
      ctx.fillStyle=palette.treatTubeStripe
      ctx.fill()
      ctx.save()
      traceWrap()
      ctx.clip()
      ctx.fillStyle=palette.yarnShade
      ctx.beginPath()
      ctx.ellipse(6*u,7*u,18*u,6*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
      traceWrap()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.70
      ctx.stroke()
    }
    ctx.restore()
  }

  const drawFaceSlot=(socket:CatSocket)=>{
    const hasGlasses=cat.outfit?.face==='face-glasses'
    if(!hasGlasses&&!env.onPetAreaDrawn)return
    ctx.save()
    ctx.translate(socket.x,socket.y)
    ctx.rotate(socket.rot)
    ctx.scale(socket.scale,socket.scale)
    ctx.lineCap='round'
    ctx.lineJoin='round'
    recordPetArea('forehead',0,-15,19,12)
    recordPetArea('cheek',-22,12,10,11)
    recordPetArea('cheek',22,12,10,11)
    if(!hasGlasses){
      ctx.restore()
      return
    }
    if(env.onAccessoryDrawn&&u>0){
      const inverse=invertCurrentTransform()
      if(inverse){
        const rimRadius=8.2+1+1e-6 // Half the frame stroke plus inverse-transform rounding tolerance.
        env.onAccessoryDrawn('face-glasses',(x,y)=>{
          const lx=(inverse.a*x+inverse.c*y+inverse.e)/u
          const ly=(inverse.b*x+inverse.d*y+inverse.f)/u
          if(Math.hypot(lx+13.8,ly+2.6)<=rimRadius||Math.hypot(lx-14,ly-1.2)<=rimRadius)return true
          if(lx< -5.8||lx>6)return false
          // Bridge control x is within 0.1u of the midpoint, so x closely approximates curve progress.
          const t=(lx+5.8)/11.8
          const bridgeY=-1.4*(1-t)**2-2*3.8*t*(1-t)-0.2*t*t
          return Math.abs(ly-bridgeY)<=1.15
        })
      }
    }
    if(cat.heldAccessory==='face-glasses'){
      ctx.restore()
      return
    }

    const r=8.2*u
    // Translucent soft glossy lenses
    ctx.save()
    ctx.fillStyle=palette.bubbleFill
    ctx.globalAlpha*=0.46
    ctx.beginPath()
    ctx.arc(-13.8*u,-2.6*u,r,0,Math.PI*2)
    ctx.arc(14.0*u,1.2*u,r,0,Math.PI*2)
    ctx.fill()
    ctx.restore()

    // Crisp vintage round wire frames + curved nose bridge
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=2.0*u
    ctx.beginPath()
    ctx.arc(-13.8*u,-2.6*u,r,0,Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(14.0*u,1.2*u,r,0,Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-5.8*u,-1.4*u)
    ctx.quadraticCurveTo(0.2*u,-3.8*u,6.0*u,-0.2*u)
    ctx.stroke()

    // Tiny specular lens glints
    ctx.strokeStyle=palette.bubbleShine
    ctx.lineWidth=1.7*u
    ctx.beginPath()
    ctx.arc(-13.8*u,-2.6*u,r*0.64,Math.PI*1.08,Math.PI*1.42)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(14.0*u,1.2*u,r*0.64,Math.PI*1.08,Math.PI*1.42)
    ctx.stroke()
    ctx.restore()
  }

  const drawHeadSlot=(socket:CatSocket)=>{
    const hat=cat.outfit?.head
    if(!hat)return
    ctx.save()
    ctx.translate(socket.x,socket.y)
    ctx.rotate(socket.rot)
    ctx.scale(socket.scale,socket.scale)
    ctx.lineCap='round'
    ctx.lineJoin='round'

    const isBeret=hat==='hat-beret'
    recordAccessory(hat,0,isBeret?-7:-6,isBeret?22:17,13)
    if(hat===cat.heldAccessory){
      ctx.restore()
      return
    }
    if(hat==='hat-beret'){
      // Soft contact shadow right under beret brim
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(0,2.8*u,15.5*u,3.2*u,0,0,Math.PI*2)
      ctx.fill()

      const traceBeretDome=()=>{
        ctx.beginPath()
        ctx.moveTo(-14.5*u,1.2*u)
        ctx.bezierCurveTo(-22.5*u,-2.5*u,-20.5*u,-13.5*u,-6.5*u,-16.8*u)
        ctx.bezierCurveTo(6.5*u,-19.8*u,21.5*u,-14.8*u,21.0*u,-4.6*u)
        ctx.bezierCurveTo(20.6*u,0.6*u,14.8*u,2.8*u,6.5*u,2.2*u)
        ctx.quadraticCurveTo(-4.0*u,1.5*u,-14.5*u,1.2*u)
        ctx.closePath()
      }

      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.74
      ctx.beginPath()
      ctx.moveTo(0.8*u,-16.8*u)
      ctx.quadraticCurveTo(2.2*u,-21.4*u,5.2*u,-21.6*u)
      ctx.stroke()

      traceBeretDome()
      ctx.fillStyle=palette.yarnFill
      ctx.fill()

      ctx.save()
      traceBeretDome()
      ctx.clip()
      ctx.fillStyle=palette.yarnShade
      ctx.beginPath()
      ctx.ellipse(9.5*u,-2.5*u,14.5*u,9.5*u,-0.12,0,Math.PI*2)
      ctx.fill()
      ctx.restore()

      traceBeretDome()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.78
      ctx.stroke()

      ctx.fillStyle=palette.yarnShade
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.66
      ctx.beginPath()
      ctx.moveTo(-13.8*u,0.8*u)
      ctx.quadraticCurveTo(0.5*u,4.2*u,14.6*u,1.4*u)
      ctx.quadraticCurveTo(14.0*u,4.6*u,12.2*u,4.8*u)
      ctx.quadraticCurveTo(0.5*u,6.6*u,-12.2*u,3.8*u)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      ctx.strokeStyle=palette.bubbleShine
      ctx.lineWidth=2.0*u
      ctx.beginPath()
      ctx.moveTo(-12.2*u,-8.2*u)
      ctx.quadraticCurveTo(-5.2*u,-13.4*u,3.5*u,-13.8*u)
      ctx.stroke()

      ctx.fillStyle=palette.bellGold
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=1.4*u
      ctx.beginPath()
      ctx.arc(9.8*u,-6.2*u,2.6*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }else if(hat==='hat-crown'){
      // Dainty royal golden crown with 3 peaks & pastel gem
      const traceCrown=()=>{
        ctx.beginPath()
        ctx.moveTo(-12.5*u,1.8*u)
        ctx.lineTo(-14.5*u,-11.5*u)
        ctx.lineTo(-5.8*u,-5.5*u)
        ctx.lineTo(0,-16.0*u)
        ctx.lineTo(5.8*u,-5.5*u)
        ctx.lineTo(14.5*u,-11.5*u)
        ctx.lineTo(12.5*u,1.8*u)
        ctx.quadraticCurveTo(0,4.2*u,-12.5*u,1.8*u)
        ctx.closePath()
      }
      traceCrown()
      ctx.fillStyle=palette.bellGold
      ctx.fill()
      ctx.save()
      traceCrown()
      ctx.clip()
      ctx.fillStyle='rgba(202, 138, 42, 0.28)'
      ctx.beginPath()
      ctx.ellipse(8*u,-4*u,11*u,14*u,0.1,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
      traceCrown()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.74
      ctx.stroke()

      // Pearl tips & center jewel
      ctx.fillStyle=palette.bubbleShine
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=1.3*u
      for(const [px,py] of [[-14.5*u,-12.2*u],[0,-16.8*u],[14.5*u,-12.2*u]] as [number,number][]){
        ctx.beginPath()
        ctx.arc(px,py,2.2*u,0,Math.PI*2)
        ctx.fill()
        ctx.stroke()
      }
      ctx.fillStyle=palette.treatTubeStripe
      ctx.beginPath()
      ctx.arc(0,-3.5*u,2.7*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }

    ctx.restore()
  }

  const drawArticulatedCatLimb=(
    root:Pt,
    mid:Pt,
    wrist:Pt,
    paw:Pt,
    widths:[number,number,number],
    isFar:boolean,
    curl:number,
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

    const limb=new Path2D()
    limb.moveTo(left[0][0],left[0][1])
    for(let i=1;i<left.length;i++)limb.lineTo(left[i][0],left[i][1])
    for(let i=0;i<capPts.length;i++)limb.lineTo(capPts[i][0],capPts[i][1])
    for(let i=right.length-1;i>=0;i--)limb.lineTo(right[i][0],right[i][1])
    limb.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(limb)

    ctx.save()
    ctx.clip(limb)
    drawSoftShade(pPt[0],pPt[1],ws[3]*1.55,ws[3]*1.25,Math.atan2(uy,ux),isFar?1.02:0.78)
    if(isFar)drawSoftShade(rPt[0],rPt[1]+3*u,ws[0]*1.35,ws[0]*1.35,0,0.62)
    ctx.restore()

    const startIdx=Math.max(1,Math.floor(nPts*0.38))
    ctx.strokeStyle=coat.outline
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

  const drawEllipseTailTufts=(rx:number,ry:number,centerAng:number,angStep:number)=>{
    recordPetArea('tail',rx/u*0.65,0,rx/u*0.42,ry/u*0.62)
    ctx.save()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw*0.84
    ctx.lineCap='round'
    for(let i=-1;i<=1;i++){
      const a=centerAng+i*angStep
      const px=rx*Math.cos(a)
      const py=ry*Math.sin(a)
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

  const drawGaitTail=(rx:number,ry:number,tail:TailPts)=>{
    const aimX=tail[1][0]*0.45+tail[2][0]*0.55
    const aimY=tail[1][1]*0.45+tail[2][1]*0.55
    const ang=Math.atan2(aimY,Math.max(6,aimX))
    const offset=32.5*u
    const cx=(rx+tail[0][0]*0.18)*u+Math.cos(ang)*offset
    const cy=(ry+tail[0][1]*0.18)*u+Math.sin(ang)*offset
    const rxPuff=25.5*u
    const ryPuff=21.8*u

    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(ang)
    const puff=new Path2D()
    puff.ellipse(0,0,rxPuff,ryPuff,0,0,Math.PI*2)
    ctx.fillStyle=coat.body
    ctx.fill(puff)
    ctx.save()
    ctx.clip(puff)
    drawSoftShade(2.8*u,1.2*u,rxPuff*0.86,ryPuff*0.86,0,0.98)
    ctx.restore()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw*0.95
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,rxPuff,ryPuff,0,-0.82*Math.PI,0.28*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(rxPuff,ryPuff,0.49*Math.PI,0.11*Math.PI)
    ctx.beginPath()
    ctx.ellipse(0,0,rxPuff,ryPuff,0,0.69*Math.PI,0.86*Math.PI)
    ctx.stroke()
    ctx.restore()
  }

  const drawSitCat=()=>{
    ctx.save()
    ctx.scale(0.90,0.90)
    ctx.translate(-81*u,-124*u)
    const earDip=cat.earFold*4.5*u
    const rxOff=cat.rubOffsetX*0.65*u
    const ryOff=cat.rubOffsetY*0.65*u

    // Behind-body layer (magic cape flows naturally behind torso)

    const body=new Path2D()
    body.moveTo(46*u,122*u)
    body.bezierCurveTo(31*u,119*u,25*u,109*u,23*u,90*u)
    body.bezierCurveTo(22*u,78*u,16*u+rxOff*0.5,65*u+ryOff*0.4,17*u+rxOff*0.6,52*u+ryOff*0.5)
    body.bezierCurveTo(18*u+rxOff*0.7,41*u+ryOff*0.6,26*u+rxOff*0.7,35*u+ryOff*0.6,33*u+rxOff*0.7,28*u+ryOff*0.6+earDip*0.5)
    body.bezierCurveTo(37*u+rxOff*0.7,16*u+earDip,45*u+rxOff*0.7,9*u+earDip,53*u+rxOff*0.7,9*u+earDip)
    body.bezierCurveTo(61*u+rxOff*0.7,9*u+earDip,69*u+rxOff*0.6,17*u+ryOff*0.5,81*u+rxOff*0.5,21*u+ryOff*0.5)
    body.bezierCurveTo(90*u+rxOff*0.5,24*u+ryOff*0.5,97*u+rxOff*0.5,26*u+earDip*0.5,107*u+rxOff*0.5,26*u+earDip*0.8)
    body.bezierCurveTo(118*u+rxOff*0.5,26*u+earDip,127*u+rxOff*0.4,29*u+earDip,127*u+rxOff*0.3,40*u+earDip*0.5)
    body.bezierCurveTo(127*u,51*u,124*u,62*u,125*u,74*u)
    body.bezierCurveTo(126*u,86*u,130*u,96*u,128*u,110*u)
    body.bezierCurveTo(124*u,122*u,102*u,127*u,76*u,123*u)
    body.bezierCurveTo(62*u,123*u,56*u,122*u,46*u,122*u)
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)

    ctx.save()
    ctx.clip(body)
    drawSoftShade(53*u+rxOff*0.7,22*u+earDip*0.7,23*u,20*u,-0.18,0.86)
    drawSoftShade(108*u+rxOff*0.5,40*u+earDip*0.6,32*u,25*u,0.25,1.0)
    drawSoftShade(36*u,108*u,19*u,14*u,0,0.66)
    drawSoftShade(63*u,112*u,18*u,14*u,0,0.6)
    if(coat.tabbyStripe){
      drawSoftShade(116*u,84*u,20*u,18*u,0.2,0.58)
    }
    ctx.restore()

    drawForeheadTabby(78*u+rxOff*0.55,24*u+ryOff*0.45+earDip*0.3,0.18)

    ctx.strokeStyle=coat.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw
    const earSwivel=(cat.earFocusX??0)*3.8*u

    ctx.beginPath()
    ctx.moveTo(32*u+rxOff*0.7,30*u+ryOff*0.5+earDip*0.4)
    ctx.bezierCurveTo(36*u+rxOff*0.7+earSwivel*0.6,16*u+earDip,45*u+rxOff*0.7+earSwivel,9*u+earDip,53*u+rxOff*0.7+earSwivel,9*u+earDip)
    ctx.bezierCurveTo(60*u+rxOff*0.7+earSwivel*0.5,9*u+earDip,65*u+rxOff*0.6,13*u+ryOff*0.4,68*u+rxOff*0.6,16*u+ryOff*0.4)
    ctx.stroke()

    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(76*u+rxOff*0.5,20*u+ryOff*0.4)
    ctx.quadraticCurveTo(83*u+rxOff*0.5,22*u+ryOff*0.4,91*u+rxOff*0.5,24*u+ryOff*0.4)
    ctx.stroke()

    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(99*u+rxOff*0.5,27*u+earDip*0.6)
    ctx.bezierCurveTo(109*u+rxOff*0.5+earSwivel*0.5,25*u+earDip,124*u+rxOff*0.4+earSwivel,26*u+earDip,127*u+rxOff*0.3+earSwivel*0.7,36*u+earDip*0.7)
    ctx.quadraticCurveTo(128*u+rxOff*0.2,45*u+earDip*0.3,125*u,54*u)
    ctx.stroke()

    drawCatFluffTicks(32*u+rxOff*0.7,34*u+ryOff*0.5,0.65,2,lw*0.70,0.68*u)
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(26*u+rxOff*0.6,39*u+ryOff*0.5)
    ctx.bezierCurveTo(16*u+rxOff*0.6,44*u+ryOff*0.5,15*u+rxOff*0.6,58*u+ryOff*0.5,23*u+rxOff*0.5,66*u+ryOff*0.4)
    ctx.stroke()
    drawCatFluffTicks(22*u+rxOff*0.4,74*u+ryOff*0.3,0.28,2,lw*0.68,0.65*u)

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

    const hip=new Path2D()
    hip.moveTo(122*u,83*u)
    hip.bezierCurveTo(135*u,85*u,141*u,94*u,139*u,106*u)
    hip.bezierCurveTo(137*u,116*u,127*u,122*u,115*u,114*u)
    hip.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(hip)

    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(133*u,84*u)
    ctx.bezierCurveTo(141*u,93*u,141*u,105*u,133*u,114*u)
    ctx.stroke()

    const wag=Math.sin(cat.tailWagPhase)*cat.tailWagAmp*5*u
    ctx.save()
    ctx.translate(106*u+wag*0.35,108*u+Math.abs(wag)*0.12)
    ctx.rotate(-0.15)
    const sitTailRx=26.5*u
    const sitTailRy=23.5*u
    const tail=new Path2D()
    tail.ellipse(0,0,sitTailRx,sitTailRy,0,0,Math.PI*2)
    ctx.fillStyle=coat.body
    ctx.fill(tail)
    ctx.save()
    ctx.clip(tail)
    drawSoftShade(0,2.0*u,23.5*u,21.0*u,0,0.98)
    ctx.restore()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,sitTailRx,sitTailRy,0,0.68*Math.PI,1.74*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(sitTailRx,sitTailRy,0.50*Math.PI,0.11*Math.PI)
    ctx.beginPath()
    ctx.ellipse(0,0,sitTailRx,sitTailRy,0,-0.02*Math.PI,0.31*Math.PI)
    ctx.stroke()
    ctx.restore()

    ctx.save()
    ctx.translate(57*u+rxOff,52*u+ryOff)
    ctx.rotate(cat.headTilt)
    const blushScale=1+cat.blushBoost*0.2
    drawSoftBlush(-22*u,-1*u,11.5*u*blushScale,8.5*u*blushScale,-0.1,0.9+cat.blushBoost*0.1)
    drawSoftBlush(24*u,6*u,12.0*u*blushScale,9.0*u*blushScale,0.1,0.9+cat.blushBoost*0.1)

    ctx.strokeStyle=coat.eye
    ctx.fillStyle=coat.eye
    ctx.lineWidth=3.2*u
    ctx.lineCap='round'
    ctx.lineJoin='round'
    const blinkScale=cat.blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(cat.blinkProgress*Math.PI))):1

    if(cat.eyeMode==='happy'){
      ctx.beginPath()
      ctx.moveTo(-18*u,-8.5*u)
      ctx.lineTo(-12.5*u,-5.5*u)
      ctx.lineTo(-18*u,-2.5*u)
      ctx.moveTo(18.5*u,-2.5*u)
      ctx.lineTo(13*u,0.5*u)
      ctx.lineTo(18.5*u,3.5*u)
      ctx.stroke()
    }else if(cat.eyeMode==='enjoy'){
      ctx.beginPath()
      ctx.moveTo(-19*u,-5*u)
      ctx.quadraticCurveTo(-14*u,-12*u,-9*u,-6*u)
      ctx.moveTo(10*u,1*u)
      ctx.quadraticCurveTo(15*u,-6*u,20*u,0)
      ctx.stroke()
    }else if(cat.eyeMode==='closed'){
      ctx.beginPath()
      ctx.moveTo(-18*u,-6*u)
      ctx.quadraticCurveTo(-13.5*u,-2.5*u,-9*u,-5.5*u)
      ctx.moveTo(10*u,0)
      ctx.quadraticCurveTo(14.5*u,3.5*u,19*u,0.5*u)
      ctx.stroke()
    }else if(cat.eyeMode==='pout'){
      ctx.beginPath()
      ctx.moveTo(-19*u,-7*u)
      ctx.lineTo(-9.5*u,-4*u)
      ctx.moveTo(20*u,-1*u)
      ctx.lineTo(10.5*u,0.8*u)
      ctx.stroke()
    }else if(cat.eyeMode==='sad'){
      // 委屈含泪大眼 + 八字下垂委屈眉 + 眼角水光
      ctx.beginPath()
      ctx.ellipse(-13.4*u,-5.2*u,4.4*u,3.6*u,0.22,0,Math.PI*2)
      ctx.ellipse(14.2*u,0.6*u,4.4*u,3.6*u,-0.22,0,Math.PI*2)
      ctx.fill()
      ctx.fillStyle='rgba(255, 255, 255, 0.90)'
      ctx.beginPath()
      ctx.arc(-14.8*u,-6.3*u,1.5*u,0,Math.PI*2)
      ctx.arc(12.8*u,-0.6*u,1.5*u,0,Math.PI*2)
      ctx.arc(-11.4*u,-3.3*u,1.0*u,0,Math.PI*2)
      ctx.arc(16.0*u,2.4*u,1.0*u,0,Math.PI*2)
      ctx.fill()
      ctx.fillStyle=palette.bubbleFill
      ctx.beginPath()
      ctx.ellipse(-14.6*u,-1.8*u,3.0*u,1.6*u,0.18,0,Math.PI*2)
      ctx.ellipse(15.2*u,3.8*u,3.0*u,1.6*u,-0.18,0,Math.PI*2)
      ctx.fill()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.0*u
      ctx.beginPath()
      ctx.moveTo(-18.5*u,-10.2*u)
      ctx.quadraticCurveTo(-14.2*u,-12.0*u,-9.8*u,-13.0*u)
      ctx.moveTo(10.0*u,-7.0*u)
      ctx.quadraticCurveTo(14.5*u,-5.8*u,18.8*u,-3.8*u)
      ctx.stroke()
    }else if(cat.eyeMode==='wide'){
      const lookDx=((cat.eyeGazeX!==undefined)?cat.eyeGazeX:clamp((lookPt.x-cat.x)*cat.facingScale*0.014,-2.2,2.2))*u
      const lookDy=((cat.eyeGazeY!==undefined)?cat.eyeGazeY:clamp((lookPt.y-(cat.y-56*u))*0.014,-1.8,1.8))*u
      const eScale=(isNight?1.10:1)*(cat.pupilScale??1)
      ctx.beginPath()
      ctx.ellipse(-13.2*u+lookDx,-6*u+lookDy,4.3*u*eScale,3.2*u*eScale,0.55,0,Math.PI*2)
      ctx.ellipse(14.5*u+lookDx,0.3*u+lookDy,4.3*u*eScale,3.2*u*eScale,-0.18,0,Math.PI*2)
      ctx.fill()
    }else{
      const lookDx=(cat.eyeGazeX??0)*u
      const lookDy=(cat.eyeGazeY??0)*u
      const pScale=cat.pupilScale??1
      ctx.save()
      ctx.translate(-13.2*u+lookDx,-6*u+lookDy)
      ctx.rotate(0.75)
      ctx.scale(pScale,blinkScale*pScale)
      ctx.beginPath()
      ctx.ellipse(0,0,4.1*u,2.2*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.translate(14.5*u+lookDx,0.3*u+lookDy)
      ctx.rotate(-0.18)
      ctx.scale(pScale,blinkScale*pScale)
      ctx.beginPath()
      ctx.ellipse(0,0,4.2*u,2.1*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }

    if(cat.lipLick&&cat.lipLick>0.04){
      ctx.fillStyle=coat.tongue
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=1.4*u
      ctx.beginPath()
      ctx.ellipse((1.5+cat.lipLick)*u,0.4*u,2.8*u,(1+cat.lipLick*2.8)*u,-0.43,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }else if(cat.mouthOpen>0.12){
      const mAmt=clamp(cat.mouthOpen,0,1.55)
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
      ctx.fillStyle=coat.mouthFill
      ctx.fill()
      if(mAmt>0.88){
        ctx.save()
        ctx.clip()
        ctx.fillStyle=coat.tongue
        ctx.beginPath()
        ctx.ellipse(-0.5*u,my+mh*0.85,mw*0.82,mh*0.46,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.55*u
      ctx.stroke()
    }else if(cat.eyeMode==='sad'){
      // Tiny quivering downturned sad mouth
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.45*u
      ctx.beginPath()
      ctx.moveTo(-4.8*u,2.8*u)
      ctx.quadraticCurveTo(-0.4*u,-1.4*u,4.2*u,3.2*u)
      ctx.stroke()
    }else{
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.55*u
      ctx.beginPath()
      ctx.moveTo(-5.5*u,-1.5*u)
      ctx.quadraticCurveTo(-3.0*u,2.0*u,-0.5*u,-1.0*u)
      ctx.quadraticCurveTo(2.0*u,2.2*u,4.5*u,-0.8*u)
      ctx.stroke()
    }
    ctx.restore()

    if(cat.groomBlend>0.04){
      const swipe=Math.sin(cat.groomPhase)
      const lift=Math.cos(cat.groomPhase)
      const px=lerp(36,24+swipe*10,cat.groomBlend)*u
      const py=lerp(116,66-Math.max(0,lift)*18,cat.groomBlend)*u
      drawSoftPawBun(px,py,14.5*u,12.5*u,lw*0.92,false)
    }

    if(cat.startleFluff>0.06){
      ctx.save()
      ctx.globalAlpha*=clamp(cat.startleFluff,0,1)
      drawCatFluffTicks(46*u,4*u,-0.45,3,lw*0.72,0.82*u)
      drawCatFluffTicks(118*u,16*u,0.55,3,lw*0.72,0.82*u)
      drawCatFluffTicks(134*u,66*u,0.12,3,lw*0.68,0.78*u)
      ctx.restore()
    }

    const swatOrCling=Math.max(cat.swatExtend,cat.edgeClingBlend??0)
    if(swatOrCling>0.04){
      const ext=clamp(swatOrCling,0,1)
      drawSoftPawBun((26-ext*28)*u,(94-ext*14)*u,15*u,12*u,lw*0.9,false)
    }

    drawNeckSlot({
      x:56*u+rxOff*0.42,
      y:84*u+ryOff*0.35,
      rot:0.08+cat.headTilt*0.35,
      scale:1.0,
    })

    drawFaceSlot({
      x:57*u+rxOff,
      y:52*u+ryOff,
      rot:cat.headTilt,
      scale:1.0,
    })

    drawHeadSlot({
      x:82*u+rxOff*0.58,
      y:17*u+ryOff*0.42+earDip*0.45,
      rot:0.16+cat.headTilt*0.72,
      scale:1.0,
    })

    ctx.restore()
  }

  // Resting and rolling share the same markings, proportions and facial expressions.
  const drawRestTail=(wagY:number,tip=0)=>{
    ctx.save()
    ctx.translate((134-5*tip)*u,(64+14*tip)*u)
    ctx.rotate(wagY*0.008*(1-tip)+tip*(0.04+0.09*Math.sin(cat.bellyPhase*1.1)))
    ctx.translate(27*u,-2*u)
    ctx.rotate(-0.08)
    const loafRx=26.5*u
    const loafRy=22.2*u

    const tail=new Path2D()
    tail.ellipse(0,0,loafRx,loafRy,0,0,Math.PI*2)
    ctx.fillStyle=coat.body
    ctx.fill(tail)
    ctx.save()
    ctx.clip(tail)
    drawSoftShade(3.0*u,1.5*u,loafRx*0.86,loafRy*0.86,0,0.98)
    ctx.restore()

    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw*0.96
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,loafRx,loafRy,0,-0.82*Math.PI,0.28*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(loafRx,loafRy,0.49*Math.PI,0.11*Math.PI)
    ctx.beginPath()
    ctx.ellipse(0,0,loafRx,loafRy,0,0.69*Math.PI,0.86*Math.PI)
    ctx.stroke()
    ctx.restore()
  }

  const appendRestHead=(body:Path2D,rxOff=0,ryOff=0,headDip=0,earDip=0)=>{
    body.bezierCurveTo(6*u,44*u,14*u+rxOff*0.5,34*u+ryOff*0.4,17*u+rxOff*0.6,25*u+headDip*0.5+earDip*0.4)
    body.bezierCurveTo(19*u+rxOff*0.6,13*u+headDip+earDip,26*u+rxOff*0.6,7*u+headDip+earDip,35*u+rxOff*0.6,7*u+headDip+earDip)
    body.bezierCurveTo(44*u+rxOff*0.6,7*u+headDip+earDip,52*u+rxOff*0.5,13*u+headDip,64*u+rxOff*0.5,15*u+headDip)
    body.bezierCurveTo(73*u+rxOff*0.5,14*u+headDip,81*u+rxOff*0.5,11*u+headDip+earDip,92*u+rxOff*0.5,13*u+headDip+earDip)
  }

  const shadeRestHead=(rxOff=0,headDip=0,earDip=0)=>{
    drawSoftShade(32*u+rxOff*0.6,20*u+headDip+earDip*0.7,22*u,18*u,-0.1,0.84)
    drawSoftShade(91*u+rxOff*0.4,30*u+headDip+earDip*0.6,30*u,24*u,0.2,1.0)
  }

  const drawRestEars=(rxOff=0,headDip=0,earDip=0)=>{
    drawForeheadTabby(61*u+rxOff*0.5,18*u+headDip+earDip*0.25,0.06)

    ctx.strokeStyle=coat.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw
    const earSwivel=(cat.earFocusX??0)*3.6*u
    ctx.beginPath()
    ctx.moveTo(17*u+rxOff*0.6,29*u+headDip*0.5)
    ctx.bezierCurveTo(18*u+rxOff*0.6+earSwivel*0.6,13*u+headDip+earDip,26*u+rxOff*0.6+earSwivel,7*u+headDip+earDip,35*u+rxOff*0.6+earSwivel,7*u+headDip+earDip)
    ctx.quadraticCurveTo(43*u+rxOff*0.6+earSwivel*0.4,8*u+headDip+earDip*0.5,48*u+rxOff*0.5,12*u+headDip)
    ctx.stroke()

    ctx.lineWidth=lw*0.94
    ctx.beginPath()
    ctx.moveTo(55*u+rxOff*0.5,14*u+headDip)
    ctx.quadraticCurveTo(61*u+rxOff*0.5,16*u+headDip,67*u+rxOff*0.5,15*u+headDip)
    ctx.stroke()

    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(73*u+rxOff*0.5,13*u+headDip+earDip*0.5)
    ctx.bezierCurveTo(83*u+rxOff*0.5+earSwivel*0.5,10*u+headDip+earDip,97*u+rxOff*0.4+earSwivel,11*u+headDip+earDip,104*u+rxOff*0.3+earSwivel*0.6,21*u+headDip+earDip*0.5)
    ctx.quadraticCurveTo(105*u,25*u+headDip*0.8,104*u,28*u+headDip*0.6)
    ctx.stroke()
  }

  const drawRestExpression=(rxOff=0,ryOff=0,headDip=0,tilt=cat.headTilt)=>{
    const faceVisible=cat.state==='loaf-love'?0:clamp(1-(cat.headDrop-0.42)*2.2,0,1)
    if(faceVisible>0.04){
      ctx.save()
      ctx.globalAlpha*=faceVisible
      ctx.translate(38*u+rxOff,48*u+headDip*0.6+ryOff)
      ctx.rotate(tilt)
      const blushScale=1+cat.blushBoost*0.2
      drawSoftBlush(-25*u,2*u,9.0*u*blushScale,6.8*u*blushScale,-0.1,0.9+cat.blushBoost*0.1)
      drawSoftBlush(22*u,8*u,9.5*u*blushScale,7.0*u*blushScale,0.1,0.9+cat.blushBoost*0.1)

      ctx.strokeStyle=coat.eye
      ctx.fillStyle=coat.eye
      ctx.lineWidth=3.1*u
      ctx.lineCap='round'
      ctx.lineJoin='round'
      const blinkScale=cat.blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(cat.blinkProgress*Math.PI))):1

      if(cat.eyeMode==='happy'){
        ctx.beginPath()
        ctx.moveTo(-19.5*u,-5.5*u)
        ctx.lineTo(-14.5*u,-2.5*u)
        ctx.lineTo(-19.5*u,0.5*u)
        ctx.moveTo(18.5*u,-1.5*u)
        ctx.lineTo(13.5*u,1.5*u)
        ctx.lineTo(18.5*u,4.5*u)
        ctx.stroke()
      }else if(cat.eyeMode==='enjoy'){
        ctx.beginPath()
        ctx.moveTo(-20*u,-2*u)
        ctx.quadraticCurveTo(-16*u,-8*u,-12*u,-2.5*u)
        ctx.moveTo(12*u,2*u)
        ctx.quadraticCurveTo(16*u,-4*u,20*u,1.5*u)
        ctx.stroke()
      }else if(cat.eyeMode==='closed'){
        ctx.lineWidth=2.8*u
        ctx.beginPath()
        ctx.moveTo(-20.5*u,-1*u)
        ctx.quadraticCurveTo(-17*u,2.5*u,-13.5*u,-0.5*u)
        ctx.moveTo(12.5*u,3*u)
        ctx.quadraticCurveTo(16*u,6.5*u,19.5*u,3.5*u)
        ctx.stroke()
      }else if(cat.eyeMode==='pout'){
        ctx.beginPath()
        ctx.moveTo(-20*u,-4.5*u)
        ctx.lineTo(-11.5*u,-2.0*u)
        ctx.moveTo(20*u,-0.5*u)
        ctx.lineTo(11.5*u,1.2*u)
        ctx.stroke()
      }else if(cat.eyeMode==='sad'){
        ctx.beginPath()
        ctx.ellipse(-15.5*u,-2.8*u,4.2*u,3.4*u,0.22,0,Math.PI*2)
        ctx.ellipse(15.2*u,1.6*u,4.2*u,3.4*u,-0.22,0,Math.PI*2)
        ctx.fill()
        ctx.fillStyle='rgba(255, 255, 255, 0.90)'
        ctx.beginPath()
        ctx.arc(-16.8*u,-3.8*u,1.4*u,0,Math.PI*2)
        ctx.arc(14.0*u,0.6*u,1.4*u,0,Math.PI*2)
        ctx.fill()
        ctx.strokeStyle=coat.outline
        ctx.lineWidth=1.9*u
        ctx.beginPath()
        ctx.moveTo(-20.2*u,-7.0*u)
        ctx.quadraticCurveTo(-16.0*u,-8.8*u,-11.8*u,-9.8*u)
        ctx.moveTo(11.4*u,-5.2*u)
        ctx.quadraticCurveTo(15.6*u,-4.0*u,19.8*u,-2.2*u)
        ctx.stroke()
      }else if(cat.eyeMode==='wide'){
        const lx=(cat.state==='entry-peek'?cat.peekLookX:(cat.eyeGazeX!==undefined?cat.eyeGazeX:clamp((lookPt.x-cat.x)*cat.facingScale*0.014,-2.2,2.2)))*u
        const ly=(cat.state==='entry-peek'?cat.peekLookY:(cat.eyeGazeY!==undefined?cat.eyeGazeY:clamp((lookPt.y-(cat.y-48*u))*0.014,-1.8,1.8)))*u
        const pScale=cat.pupilScale??1
        ctx.save()
        ctx.translate(-15.5*u+lx,-3.5*u+ly)
        ctx.scale(pScale,blinkScale*pScale)
        ctx.beginPath()
        ctx.ellipse(0,0,4.2*u,3.1*u,0.45,0,Math.PI*2)
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.translate(15.5*u+lx,1.2*u+ly)
        ctx.scale(pScale,blinkScale*pScale)
        ctx.beginPath()
        ctx.ellipse(0,0,4.2*u,3.1*u,-0.16,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else{
        const lx=(cat.eyeGazeX??0)*u
        const ly=(cat.eyeGazeY??0)*u
        const pScale=cat.pupilScale??1
        ctx.save()
        ctx.translate(-16*u+lx,-3.5*u+ly)
        ctx.rotate(0.70)
        ctx.scale(pScale,blinkScale*pScale)
        ctx.beginPath()
        ctx.ellipse(0,0,3.8*u,2.0*u,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.translate(15.5*u+lx,1.5*u+ly)
        ctx.rotate(-0.18)
        ctx.scale(pScale,blinkScale*pScale)
        ctx.beginPath()
        ctx.ellipse(0,0,3.9*u,2.0*u,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }

      if(cat.mouthOpen>0.15){
        const mh=lerp(3.2,6.0,clamp(cat.mouthOpen,0,1))*u
        ctx.beginPath()
        ctx.ellipse(0,2.5*u,4.2*u,mh,0,0,Math.PI*2)
        ctx.fillStyle=coat.mouthFill
        ctx.fill()
        ctx.strokeStyle=coat.outline
        ctx.lineWidth=2.2*u
        ctx.stroke()
      }else if(cat.eyeMode==='closed'){
        ctx.strokeStyle=coat.outline
        ctx.lineWidth=2.4*u
        ctx.beginPath()
        ctx.moveTo(-3.5*u,3.5*u)
        ctx.quadraticCurveTo(0,5.5*u,3.5*u,3.5*u)
        ctx.stroke()
      }else{
        ctx.strokeStyle=coat.outline
        ctx.lineWidth=2.5*u
        ctx.beginPath()
        ctx.moveTo(-4.5*u,0)
        ctx.quadraticCurveTo(-2.2*u,2.8*u,0,0.3*u)
        ctx.quadraticCurveTo(2.2*u,3.0*u,4.5*u,0.5*u)
        ctx.stroke()
      }
      ctx.restore()
    }
    return faceVisible
  }

  const drawLoafCat=()=>{
    ctx.save()
    ctx.translate(-85*u,-102*u)
    const headDip=cat.headDrop*10.5*u
    const earDip=cat.earFold*4.0*u
    const rxOff=cat.rubOffsetX*0.65*u
    const ryOff=cat.rubOffsetY*0.55*u
    const wagY=Math.sin(cat.tailWagPhase)*cat.tailWagAmp*16*u
    drawRestTail(wagY)

    const body=new Path2D()
    body.moveTo(24*u,96*u)
    body.bezierCurveTo(10*u,92*u,5*u,76*u,6*u,56*u)
    appendRestHead(body,rxOff,ryOff,headDip,earDip)
    const backA:Pt=[118*u,29*u+headDip*0.5]
    const backB:Pt=[132*u,37*u]
    const backC:Pt=[141*u,49*u]
    const backD:Pt=[141*u,66*u]
    body.bezierCurveTo(102*u+rxOff*0.4,15*u+headDip+earDip,108*u,22*u+headDip,...backA)
    body.bezierCurveTo(...backB,...backC,...backD)
    body.bezierCurveTo(141*u,86*u,128*u,98*u,106*u,99*u)
    body.bezierCurveTo(78*u,100*u,42*u,99*u,24*u,96*u)
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)

    ctx.save()
    ctx.clip(body)
    shadeRestHead(rxOff,headDip,earDip)
    drawSoftShade(133*u,53*u,14*u,12*u,0.3,0.46)
    if(coat.tabbyStripe){
      drawSoftShade(116*u,62*u,22*u,16*u,0.18,0.58)
    }
    ctx.restore()

    drawRestEars(rxOff,headDip,earDip)

    ctx.beginPath()
    // Split the filled back curve at x ≈ 125u to keep the hand-drawn gap as the head dips.
    const splitT=0.18
    const mixBack=(a:Pt,b:Pt):Pt=>[lerp(a[0],b[0],splitT),lerp(a[1],b[1],splitT)]
    const bc=mixBack(backB,backC)
    const cd=mixBack(backC,backD)
    const abc=mixBack(mixBack(backA,backB),bc)
    const bcd=mixBack(bc,cd)
    ctx.moveTo(...mixBack(abc,bcd))
    ctx.bezierCurveTo(...bcd,...cd,...backD)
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

    const sL=cat.scratchBlend*Math.sin(cat.scratchPhase)*10*u
    const sR=cat.scratchBlend*Math.sin(cat.scratchPhase+Math.PI)*10*u
    const kL=cat.kneadBlend*Math.max(0,Math.sin(cat.kneadPhase))*7.5*u
    const kR=cat.kneadBlend*Math.max(0,Math.sin(cat.kneadPhase+Math.PI))*7.5*u
    const swatL=cat.swatExtend*26*u
    drawSoftPawBun(24*u+sL-swatL,80*u-kL-cat.swatExtend*8*u,19.5*u,17.5*u*(1-cat.kneadBlend*Math.max(0,-Math.sin(cat.kneadPhase))*0.12),lw,true)
    drawSoftPawBun(58*u+sR,82*u-kR,18.5*u,17.0*u*(1-cat.kneadBlend*Math.max(0,-Math.sin(cat.kneadPhase+Math.PI))*0.12),lw,false)

    if(cat.startleFluff>0.06){
      ctx.save()
      ctx.globalAlpha*=clamp(cat.startleFluff,0,1)
      drawCatFluffTicks(34*u,2*u,-0.4,3,lw*0.72,0.8*u)
      drawCatFluffTicks(98*u,8*u,0.45,3,lw*0.72,0.8*u)
      ctx.restore()
    }

    const faceVisible=drawRestExpression(rxOff,ryOff,headDip)
    drawNeckSlot({
      x:44*u+rxOff*0.45,
      y:72*u+headDip*0.45+ryOff*0.35,
      rot:0.04+cat.headTilt*0.35,
      scale:0.96,
    })
    if(faceVisible>0.04){
      ctx.save()
      ctx.globalAlpha*=faceVisible
      drawFaceSlot({
        x:38*u+rxOff,
        y:48*u+headDip*0.6+ryOff,
        rot:cat.headTilt,
        scale:0.96,
      })
      ctx.restore()
    }
    drawHeadSlot({
      x:61*u+rxOff*0.52,
      y:12*u+headDip*0.92+ryOff*0.35+earDip*0.42,
      rot:0.06+cat.headTilt*0.72,
      scale:0.96,
    })
    ctx.restore()
  }

  const drawBellyRollCat=()=>{
    // The shoulders turn first. The hips land first when the cat rolls back.
    const z=cat.bellyBlend
    const ease=(from:number,to:number)=>{
      const p=clamp((z-from)/(to-from),0,1)
      return p*p*(3-2*p)
    }
    const shoulder=ease(0,0.84)
    const hip=ease(0.14,0.96)
    const tuck=ease(0.06,0.82)
    const farFrontOut=ease(0.14,0.78)
    const farHindOut=ease(0.24,0.88)
    const tickle=cat.bellyTickle??0
    const kick=Math.sin(cat.bellyPhase*2.35)*tickle*hip
    const pawWave=Math.sin(cat.bellyPhase*1.45)*shoulder
    const rock=Math.sin(cat.bellyPhase*1.09)*shoulder
    const breath=Math.sin(cat.bellyPhase*0.82)*shoulder
    const tilt=-0.52*shoulder+0.024*rock-0.025*tickle
    const faceX=(-47-2*shoulder+0.5*rock)*u
    const faceY=(-54+16*shoulder+0.55*breath)*u
    const head=new DOMMatrix().translate(faceX,faceY).rotate(tilt*180/Math.PI).translate(-38*u,-48*u)
    const onHead=(paint:()=>void)=>{
      ctx.save()
      ctx.transform(head.a,head.b,head.c,head.d,head.e,head.f)
      paint()
      ctx.restore()
    }
    // Helper for plump, chubby Siamese-style curled paws with a true circular rounded dome tip (zero pointiness!)
    const drawCurledBellyPaw=(len:number,halfW:number,shadeBiasX:number,showBeansAlpha:number,toeTicksSide:-1|0|1)=>{
      const capR=halfW*0.98
      const shaft=Math.max(1*u,len)
      const paw=new Path2D()
      paw.moveTo(-capR*0.94,halfW*0.48)
      paw.quadraticCurveTo(-capR*1.04,-shaft*0.45,-capR,-shaft)
      paw.arc(0,-shaft,capR,Math.PI,0,false)
      paw.quadraticCurveTo(capR*1.04,-shaft*0.45,capR*0.92,halfW*0.48)
      paw.quadraticCurveTo(0,halfW*0.98,-capR*0.94,halfW*0.48)
      paw.closePath()
      ctx.fillStyle=coat.body
      ctx.fill(paw)
      ctx.save()
      ctx.clip(paw)
      drawSoftShade(shadeBiasX*halfW*0.26,-shaft-capR*0.18,capR*1.12,capR*0.96,0,0.88)
      ctx.restore()
      // Cozy hand-drawn broken circular contour around the plump paw dome & soft flanks
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=lw*0.90
      ctx.beginPath()
      ctx.moveTo(-capR*0.94,halfW*0.12)
      ctx.quadraticCurveTo(-capR*1.04,-shaft*0.45,-capR,-shaft)
      ctx.arc(0,-shaft,capR,Math.PI,Math.PI*1.44,false)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0,-shaft,capR,Math.PI*1.58,0,false)
      ctx.quadraticCurveTo(capR*1.04,-shaft*0.45,capR*0.90,halfW*0.16)
      ctx.stroke()
      if(toeTicksSide!==0){
        ctx.lineWidth=lw*0.42
        const sx=toeTicksSide
        ctx.beginPath()
        ctx.moveTo(sx*capR*0.86,-shaft-capR*0.24)
        ctx.lineTo(sx*capR*0.56,-shaft-capR*0.16)
        ctx.moveTo(sx*capR*0.90,-shaft+capR*0.08)
        ctx.lineTo(sx*capR*0.60,-shaft+capR*0.08)
        ctx.stroke()
      }
      if(showBeansAlpha>0.04){
        ctx.save()
        ctx.globalAlpha*=showBeansAlpha
        const cy=-shaft-capR*0.06
        drawDot(0,cy+capR*0.18,capR*0.25,coat.tongue)
        drawDot(-capR*0.38,cy-capR*0.16,capR*0.12,coat.tongue)
        drawDot(0,cy-capR*0.30,capR*0.125,coat.tongue)
        drawDot(capR*0.38,cy-capR*0.16,capR*0.12,coat.tongue)
        ctx.restore()
      }
    }

    ctx.save()
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.save()
    ctx.translate(-85*u,-102*u)
    drawRestTail(Math.sin(cat.tailWagPhase)*cat.tailWagAmp*16*u,ease(0.22,1))
    ctx.restore()

    // Far paws emerge smoothly from inside the plush chest/rump contour at cozy, compact angles
    if(farFrontOut>0.01){
      ctx.save()
      ctx.globalAlpha*=ease(0.12,0.38)
      const fLen=(4+12*farFrontOut-1.5*tickle)*u
      ctx.translate((-6+5*farFrontOut+1.2*rock)*u,(-52-16*farFrontOut+1.5*breath)*u)
      ctx.rotate(-0.56+0.12*farFrontOut+0.07*pawWave-0.12*tickle)
      const sc=0.58+0.42*farFrontOut
      ctx.scale(sc,sc)
      drawCurledBellyPaw(fLen,13.4*u,0.5,0,1)
      ctx.restore()
    }
    if(farHindOut>0.01){
      ctx.save()
      ctx.globalAlpha*=ease(0.22,0.48)
      const hLen=(4+13*farHindOut+3.2*kick)*u
      ctx.translate((22+10*farHindOut-1.2*kick)*u,(-50-14*farHindOut+2.2*kick)*u)
      ctx.rotate(0.44+0.14*farHindOut+0.14*kick-0.06*pawWave)
      const sc=0.58+0.42*farHindOut
      ctx.scale(sc,sc)
      drawCurledBellyPaw(hLen,13.8*u,-0.3,0.42*ease(0.62,0.92),0)
      ctx.restore()
    }

    // Use the original loaf head as the start of a single closed silhouette.
    // Its cheek rests on the floor while the far side of the chest rolls into view.
    const profile=new Path2D()
    profile.moveTo(6*u,56*u)
    appendRestHead(profile)
    const body=new Path2D()
    body.addPath(profile,head)
    const px=(a:number,b:number,q=shoulder)=>(a+(b-a)*q)*u
    const back:Pt=[px(33,10),px(-73,-83)-breath*u]
    const rib:Pt=[px(47,39),px(-65,-83,hip)-breath*u]
    const flank:Pt=[px(56,58),px(-53,-66,hip)]
    const hipPoint:Pt=[px(56,58),px(-36,-39,hip)]
    const base:Pt=[px(21,18),-3*u]
    const neck=head.transformPoint({x:102*u,y:15*u})
    const nape=head.transformPoint({x:108*u,y:22*u})
    body.bezierCurveTo(neck.x,neck.y,nape.x,nape.y,...back)
    body.bezierCurveTo(...rib,...flank,...hipPoint)
    body.bezierCurveTo(hipPoint[0],px(-16,-15,hip),43*u,-4*u,...base)
    const chin:Pt=[px(-61,-36),px(-6,-4)]
    body.bezierCurveTo(px(-7,-3),-2*u,px(-43,-25),-3*u,...chin)
    const cheek=head.transformPoint({x:6*u,y:56*u})
    const cheekB={x:px(-80,-74),y:px(-26,-3)}
    body.bezierCurveTo(px(-75,-57),px(-10,-3),cheekB.x,cheekB.y,cheek.x,cheek.y)
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)
    ctx.save()
    ctx.clip(body)
    onHead(()=>shadeRestHead())
    drawSoftShade(48*u,-49*u,14*u,12*u,0.3,0.46)
    if(coat.tabbyStripe)drawSoftShade(31*u,-40*u,22*u,16*u,0.18,0.58)
    drawSoftBlush(15*u,(-37+breath)*u,23*u,19*u,-0.1,0.34*hip)
    ctx.restore()
    onHead(()=>{
      drawRestEars()
      ctx.beginPath()
      ctx.moveTo(11*u,39*u)
      ctx.bezierCurveTo(6*u,46*u,5*u,56*u,px(9,6),px(62,56))
      ctx.stroke()
    })

    // Trace only the exposed segments. The unbroken fill remains underneath.
    const split=(a:Pt,b:Pt):Pt=>[lerp(a[0],b[0],0.18),lerp(a[1],b[1],0.18)]
    const middle=split(rib,flank)
    const cd=split(flank,hipPoint)
    const bcd=split(middle,cd)
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(...split(split(split(back,rib),middle),bcd))
    ctx.bezierCurveTo(...bcd,...cd,...hipPoint)
    ctx.bezierCurveTo(hipPoint[0],-23*u,px(51,52),-13*u,44*u,-9*u)
    ctx.stroke()
    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(37*u,-7*u)
    ctx.lineTo(24*u,-4*u)
    ctx.stroke()
    drawDot(-5*u,-0.5*u,1.6*u)
    ctx.save()
    ctx.globalAlpha*=shoulder
    ctx.beginPath()
    ctx.moveTo(-14*u,-3*u)
    ctx.quadraticCurveTo(-27*u,-3*u,...chin)
    ctx.bezierCurveTo(px(-75,-57),px(-10,-3),cheekB.x,cheekB.y,cheek.x,cheek.y)
    ctx.stroke()
    ctx.restore()

    // Near hind paw: smoothly grows out from inside the plush hip (zero 65% pop-in!) as a chunky rounded cat paw with soft pink toe-beans
    const lift=ease(0.18,0.84)
    if(lift>0.01){
      ctx.save()
      ctx.globalAlpha*=ease(0.16,0.44)
      ctx.translate((24+12*lift)*u,(-24-7*lift)*u)
      const scale=0.42+0.58*lift
      ctx.scale(scale,scale)
      ctx.rotate(0.24+0.34*lift+0.18*kick+0.05*rock)
      const reach=(3+14*lift+3.8*kick)*u
      drawCurledBellyPaw(reach,14.6*u,0.35,0.86*ease(0.54,0.84),0)
      ctx.restore()
    }

    // Left loaf paw bun gently rolls back into the chest silhouette as the cat turns onto its side
    const planted=1-ease(0.02,0.50)
    if(planted>0.01){
      ctx.save()
      ctx.globalAlpha*=planted
      ctx.translate(px(-16,-61,planted),px(-34,-22,planted))
      const ps=0.55+0.45*planted
      ctx.scale(ps,ps)
      drawSoftPawBun(0,0,19.5*u,17.5*u,lw,planted>0.70)
      ctx.restore()
    }

    // Near forepaw: smoothly lifts from the loaf forepaw bun and curls adorably across the chest like a plump bunny-paw!
    ctx.save()
    const foreArc=Math.sin(tuck*Math.PI)*5.5*u
    ctx.translate(px(-27,-5,tuck)+foreArc,px(-20,-42,tuck)+(1.4*rock-2.6*tickle+0.6*breath)*u)
    ctx.rotate(tuck*(0.38+0.09*pawWave-0.18*tickle))
    const pawW=lerp(18.5,14.2,tuck)*u
    const pawLen=lerp(4.5,10.5,tuck)*u
    drawCurledBellyPaw(pawLen,pawW,0.4,0.48*ease(0.68,0.96),tuck>0.45?1:0)
    ctx.restore()
    if(z>0.48&&(cat.state==='belly-roll'||cat.state==='catnip-bliss')){
      recordPetArea('belly',14,-34,20,18)
    }
    onHead(()=>{
      const faceTilt=cat.headTilt*(1-shoulder)-0.12*shoulder
      drawRestExpression(0,0,0,faceTilt)
      drawFaceSlot({x:38*u,y:48*u,rot:faceTilt,scale:0.96})
      drawHeadSlot({x:61*u,y:12*u,rot:0.06,scale:0.96})
    })
    drawNeckSlot({
      x:px(-41,-28),y:px(-30,-22),
      rot:0.04-1.01*shoulder+0.04*rock,scale:0.96-0.18*shoulder,
    })
    ctx.restore()
  }

  const drawDraggedCat=()=>{
    ctx.save()
    ctx.translate(0,-95*u)
    ctx.rotate(cat.dragSwingAngle*(cat.facingScale>=0?1:-1))
    ctx.scale(0.90,0.90)
    ctx.translate(-80*u,-18*u)

    const kickA=Math.sin(cat.dragKickPhase)*6.5*u
    const kickB=Math.sin(cat.dragKickPhase+Math.PI)*6.5*u
    const wag=Math.sin(cat.dragKickPhase*0.72)*0.15


    drawSoftPawBun(54*u+kickA*0.35,128*u+Math.max(0,kickA)*0.28,14.0*u,11.5*u,lw*0.92,false)
    drawSoftPawBun(94*u+kickB*0.35,129*u+Math.max(0,kickB)*0.28,14.0*u,11.5*u,lw*0.92,false)

    const body=new Path2D()
    body.moveTo(48*u,129*u)
    body.bezierCurveTo(33*u,124*u,27*u,110*u,25*u,91*u)
    body.bezierCurveTo(23*u,78*u,16*u,65*u,17*u,52*u)
    body.bezierCurveTo(18*u,41*u,26*u,35*u,33*u,28*u)
    body.bezierCurveTo(37*u,16*u,45*u,9*u,53*u,9*u)
    body.bezierCurveTo(61*u,9*u,69*u,16*u,80*u,17*u)
    body.bezierCurveTo(89*u,18*u,97*u,25*u,107*u,26*u)
    body.bezierCurveTo(118*u,26*u,127*u,29*u,127*u,40*u)
    body.bezierCurveTo(127*u,51*u,124*u,63*u,124*u,76*u)
    body.bezierCurveTo(125*u,92*u,127*u,108*u,122*u,120*u)
    body.bezierCurveTo(115*u,131*u,96*u,134*u,74*u,132*u)
    body.bezierCurveTo(60*u,132*u,54*u,131*u,48*u,129*u)
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)

    ctx.save()
    ctx.clip(body)
    drawSoftShade(53*u,22*u,23*u,20*u,-0.18,0.86)
    drawSoftShade(108*u,40*u,32*u,25*u,0.25,1.0)
    drawSoftShade(44*u,114*u,19*u,14*u,0,0.58)
    drawSoftShade(76*u,118*u,18*u,14*u,0,0.52)
    if(coat.tabbyStripe){
      drawSoftShade(116*u,88*u,20*u,18*u,0.2,0.58)
    }
    ctx.restore()

    drawForeheadTabby(78*u,23*u,0.18)

    ctx.strokeStyle=coat.outline
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.lineWidth=lw

    ctx.beginPath()
    ctx.moveTo(32*u,30*u)
    ctx.bezierCurveTo(36*u,16*u,45*u,9*u,53*u,9*u)
    ctx.bezierCurveTo(60*u,9*u,65*u,13*u,68*u,16*u)
    ctx.stroke()

    ctx.lineWidth=lw*0.96
    ctx.beginPath()
    ctx.moveTo(75*u,18*u)
    ctx.quadraticCurveTo(82*u,17*u,91*u,22*u)
    ctx.stroke()

    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(99*u,27*u)
    ctx.bezierCurveTo(109*u,25*u,124*u,26*u,127*u,36*u)
    ctx.quadraticCurveTo(128*u,45*u,125*u,54*u)
    ctx.stroke()

    drawCatFluffTicks(32*u,34*u,0.65,2,lw*0.70,0.68*u)
    ctx.lineWidth=lw
    ctx.beginPath()
    ctx.moveTo(26*u,39*u)
    ctx.bezierCurveTo(16*u,44*u,15*u,58*u,23*u,66*u)
    ctx.stroke()
    drawCatFluffTicks(22*u,74*u,0.28,2,lw*0.68,0.65*u)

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

    drawSoftPawBun(39*u+kickB*0.32,107*u+kickB*0.32,14.5*u,13.0*u,lw*0.94,false)
    drawSoftPawBun(74*u+kickA*0.32,111*u+kickA*0.32,14.5*u,13.0*u,lw*0.94,false)

    ctx.beginPath()
    ctx.moveTo(118*u,96*u)
    ctx.bezierCurveTo(132*u,98*u,139*u,108*u,136*u,121*u)
    ctx.bezierCurveTo(133*u,130*u,122*u,134*u,111*u,125*u)
    ctx.closePath()
    ctx.fillStyle=coat.body
    ctx.fill()

    ctx.strokeStyle=coat.outline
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
    ctx.fillStyle=coat.body
    ctx.fill()
    ctx.save()
    ctx.clip()
    drawSoftShade(0,2.0*u,23.0*u,20.5*u,0,0.98)
    ctx.restore()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=lw
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.ellipse(0,0,dragTailRx,dragTailRy,0,0.68*Math.PI,1.74*Math.PI)
    ctx.stroke()
    drawEllipseTailTufts(dragTailRx,dragTailRy,0.50*Math.PI,0.11*Math.PI)
    ctx.beginPath()
    ctx.ellipse(0,0,dragTailRx,dragTailRy,0,-0.02*Math.PI,0.31*Math.PI)
    ctx.stroke()
    ctx.restore()

    ctx.save()
    ctx.translate(57*u,52*u)
    drawSoftBlush(-22*u,-1*u,11.5*u,8.5*u,-0.1,0.94)
    drawSoftBlush(24*u,6*u,12.0*u,9.0*u,0.1,0.94)

    const swingDir=cat.facingScale>=0?1:-1
    let lx=clamp(cat.dragSwingAngle*swingDir*5.5,-2.4,2.4)*u
    let ly=0.8*u
    if(hasFood&&bowlPos){
      lx=clamp((bowlPos.x-cat.x)*cat.facingScale*0.015,-2.6,2.6)*u
      ly=clamp((bowlPos.y-(cat.y-56*u))*0.014,-1.8,2.2)*u
    }
    ctx.fillStyle=coat.eye
    const eScale=isNight?1.10:1
    ctx.beginPath()
    ctx.ellipse(-13.2*u+lx,-6*u+ly,4.3*u*eScale,3.2*u*eScale,0.55,0,Math.PI*2)
    ctx.ellipse(14.5*u+lx,0.3*u+ly,4.3*u*eScale,3.2*u*eScale,-0.18,0,Math.PI*2)
    ctx.fill()

    if(hasFood||Math.abs(cat.dragSwingAngle)>0.15){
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
      ctx.fillStyle=coat.mouthFill
      ctx.fill()
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.55*u
      ctx.stroke()
    }else if(cat.eyeMode==='sad'){
      // Tiny quivering downturned sad mouth
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.45*u
      ctx.beginPath()
      ctx.moveTo(-4.8*u,2.8*u)
      ctx.quadraticCurveTo(-0.4*u,-1.4*u,4.2*u,3.2*u)
      ctx.stroke()
    }else{
      ctx.strokeStyle=coat.outline
      ctx.lineWidth=2.55*u
      ctx.beginPath()
      ctx.moveTo(-5.5*u,-1.5*u)
      ctx.quadraticCurveTo(-3.0*u,2.0*u,-0.5*u,-1.0*u)
      ctx.quadraticCurveTo(2.0*u,2.2*u,4.5*u,-0.8*u)
      ctx.stroke()
    }
    ctx.restore()
    drawNeckSlot({x:56*u,y:86*u,rot:0.06,scale:0.98})
    drawFaceSlot({x:57*u,y:52*u,rot:0,scale:1.0})
    drawHeadSlot({
      x:82*u,
      y:16.5*u,
      rot:0.15,
      scale:1.0,
    })
    ctx.restore()
  }

  const drawStretchCat=()=>{
    ctx.save()
    ctx.translate(0,1.2*u)
    const wag=Math.sin(cat.tailWagPhase)*cat.tailWagAmp*10
    drawGaitTail(52,-58,[[4,-8],[16+wag*0.4,-26],[26+wag,-40]])

    drawArticulatedCatLimb([46,-34],[44,-18],[52,-8],[42,-3],[11.4,8.8,7.2],true,0)

    const body=new Path2D()
    body.moveTo(-56*u,-12*u)
    body.bezierCurveTo(-66*u,-20*u,-67*u,-34*u,-62*u,-46*u)
    body.bezierCurveTo(-58*u,-54*u,-52*u,-59*u,-47*u,-64*u)
    body.bezierCurveTo(-43*u,-75*u,-35*u,-81*u,-26*u,-80*u)
    body.bezierCurveTo(-17*u,-79*u,-9*u,-73*u,3*u,-71*u)
    body.bezierCurveTo(12*u,-69*u,20*u,-72*u,30*u,-73*u)
    body.bezierCurveTo(40*u,-74*u,48*u,-68*u,50*u,-60*u)
    body.bezierCurveTo(60*u,-68*u,70*u,-62*u,70*u,-46*u)
    body.bezierCurveTo(70*u,-32*u,60*u,-24*u,44*u,-24*u)
    body.bezierCurveTo(18*u,-22*u,-4*u,-10*u,-30*u,-9*u)
    body.bezierCurveTo(-46*u,-9*u,-52*u,-10*u,-56*u,-12*u)
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)

    ctx.save()
    ctx.clip(body)
    drawSoftShade(-27*u,-68*u,20*u,16*u,-0.15,0.84)
    drawSoftShade(32*u,-58*u,26*u,20*u,0.2,0.98)
    ctx.restore()

    drawForeheadTabby(-2*u,-66*u,0.12)

    ctx.strokeStyle=coat.outline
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

    drawArticulatedCatLimb([36,-30],[32,-16],[40,-7],[29,-2],[12.2,9.4,7.8],false,0)
    drawSoftPawBun(-70*u,-6.2*u,18.5*u,9.5*u,lw*0.95,true)
    drawSoftPawBun(-42*u,-5.2*u,18.0*u,9.2*u,lw*0.95,false)

    drawSoftBlush(-49*u,-37*u,9.5*u,7.2*u,-0.1,0.95)
    drawSoftBlush(-5*u,-31*u,10.0*u,7.4*u,0.1,0.95)
    ctx.strokeStyle=coat.eye
    ctx.lineWidth=3.0*u
    ctx.beginPath()
    ctx.moveTo(-45*u,-40*u)
    ctx.quadraticCurveTo(-41*u,-46*u,-37*u,-40*u)
    ctx.moveTo(-17*u,-35*u)
    ctx.quadraticCurveTo(-13*u,-41*u,-9*u,-35*u)
    ctx.stroke()
    ctx.strokeStyle=coat.outline
    ctx.lineWidth=2.4*u
    ctx.beginPath()
    ctx.moveTo(-32.5*u,-36*u)
    ctx.quadraticCurveTo(-30.2*u,-33.2*u,-28.0*u,-36*u)
    ctx.quadraticCurveTo(-25.8*u,-33.0*u,-23.5*u,-35.8*u)
    ctx.stroke()
    drawNeckSlot({x:-18*u,y:-19*u,rot:0.12,scale:0.92})
    drawFaceSlot({x:-27*u,y:-38*u,rot:0.08,scale:0.94})
    drawHeadSlot({
      x:2*u,
      y:-73*u,
      rot:0.10,
      scale:0.96,
    })
    ctx.restore()
  }

  const drawMovingTorso=(
    hx:number,hy:number,tilt:number,
    rx:number,ry:number,arch:number,
    shY:number,hipY:number,
  )=>{
    const hc=Math.cos(tilt)
    const hs=Math.sin(tilt)
    const hp=(lx:number,ly:number):Pt=>[(hx+lx*hc-ly*hs)*u,(hy+lx*hs+ly*hc)*u]

    const neck=hp(42,-20)
    const rumpTop:Pt=[(rx+2)*u,(ry-22)*u]
    const backMid:Pt=[(neck[0]+rx*u)*0.5,(neck[1]+(ry-22)*u)*0.5+arch*u]
    // Behind-body cape billows cleanly off moving shoulders
    const rumpBack:Pt=[(rx+22)*u,ry*u]
    const rumpBot:Pt=[(rx+6)*u,(ry+20)*u]
    const bellyY=(Math.max(shY,hipY)+6)*u
    const chest=hp(-24,24)

    const body=new Path2D()
    body.moveTo(chest[0],chest[1])
    const c1=hp(-36,18);const c2=hp(-42,4);const c3=hp(-38,-10)
    body.bezierCurveTo(c1[0],c1[1],c2[0],c2[1],c3[0],c3[1])
    const c4=hp(-35,-20);const c5=hp(-28,-26);const c6=hp(-24,-31)
    body.bezierCurveTo(c4[0],c4[1],c5[0],c5[1],c6[0],c6[1])
    const e1=hp(-20,-44);const e2=hp(-12,-50);const e3=hp(-3,-50)
    body.bezierCurveTo(e1[0],e1[1],e2[0],e2[1],e3[0],e3[1])
    const e4=hp(6,-50);const e5=hp(14,-43);const e6=hp(24,-41)
    body.bezierCurveTo(e4[0],e4[1],e5[0],e5[1],e6[0],e6[1])
    const r1=hp(32,-40);const r2=hp(40,-40);const r3=hp(44,-32)
    body.bezierCurveTo(r1[0],r1[1],r2[0],r2[1],r3[0],r3[1])
    const r4=hp(46,-26)
    body.quadraticCurveTo(r4[0],r4[1],neck[0],neck[1])
    body.quadraticCurveTo(backMid[0],backMid[1],rumpTop[0],rumpTop[1])
    body.bezierCurveTo(rumpTop[0]+14*u,rumpTop[1],rumpBack[0],rumpBack[1]-12*u,rumpBack[0],rumpBack[1])
    body.bezierCurveTo(rumpBack[0],rumpBack[1]+12*u,rumpBot[0]+10*u,rumpBot[1],rumpBot[0],rumpBot[1])
    body.bezierCurveTo((rumpBot[0]+chest[0])*0.5+10*u,bellyY+2*u,(rumpBot[0]+chest[0])*0.5-14*u,bellyY+2*u,chest[0],chest[1])
    body.closePath()
    ctx.fillStyle=coat.body
    ctx.fill(body)

    ctx.save()
    ctx.clip(body)
    const shA=hp(-4,-36)
    const shB=hp(32,-26)
    drawSoftShade(shA[0],shA[1],20*u,16*u,tilt-0.15,0.84)
    drawSoftShade(shB[0],shB[1],26*u,20*u,tilt+0.22,0.98)
    drawSoftShade((rx+8)*u,(ry+2)*u,14*u,13*u,0,coat.tabbyStripe?0.62:0.38)
    ctx.restore()

    const tabPt=hp(16,-38)
    drawForeheadTabby(tabPt[0],tabPt[1],tilt+0.12)

    ctx.strokeStyle=coat.outline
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

  const drawMovingFace=(hx:number,hy:number,tilt:number)=>{
    const hc=Math.cos(tilt)
    const hs=Math.sin(tilt)
    const hp=(lx:number,ly:number):Pt=>[(hx+lx*hc-ly*hs)*u,(hy+lx*hs+ly*hc)*u]

    const lb=hp(-24,-4)
    const rb=hp(14,2)
    drawSoftBlush(lb[0],lb[1],9.0*u,6.8*u,tilt,0.92)
    drawSoftBlush(rb[0],rb[1],9.4*u,7.0*u,tilt,0.92)

    const le=hp(-16,-10)
    const re=hp(8,-4)
    ctx.fillStyle=coat.eye
    const blinkScale=cat.blinkProgress>0?Math.max(0.14,Math.abs(Math.cos(cat.blinkProgress*Math.PI))):1
    if(cat.eyeMode==='wide'){
      const lookDx=clamp((lookPt.x-cat.x)*cat.facingScale*0.014,-2.0,2.0)*u
      const lookDy=clamp((lookPt.y-(cat.y-48*u))*0.014,-1.6,1.6)*u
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
    ctx.strokeStyle=coat.outline
    ctx.lineCap='round'
    ctx.lineWidth=2.5*u
    ctx.beginPath()
    ctx.moveTo(m0[0],m0[1])
    ctx.quadraticCurveTo(m1[0],m1[1],m2[0],m2[1])
    ctx.quadraticCurveTo(m3[0],m3[1],m4[0],m4[1])
    ctx.stroke()
    const neckPt=hp(-6,18)
    drawNeckSlot({
      x:neckPt[0],
      y:neckPt[1],
      rot:tilt+0.08,
      scale:0.92,
    })
    const facePt=hp(-4,-5)
    drawFaceSlot({
      x:facePt[0],
      y:facePt[1],
      rot:tilt,
      scale:0.92,
    })
    const crown=hp(21,-43)
    drawHeadSlot({
      x:crown[0],
      y:crown[1],
      rot:tilt+0.12,
      scale:0.95,
    })
  }

  const computeWalkLimb=(root:Pt,phaseOffset:number,isHind:boolean):{mid:Pt;wrist:Pt;paw:Pt;curl:number}=>{
    const ph=(((cat.pawCycles+phaseOffset)%1)+1)%1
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
      const knee:Pt=[lerp(root[0],footX,0.34)-3.5,lerp(root[1],footY,0.44)-1.5]
      const hock:Pt=[lerp(root[0],footX,0.72)+7.5,lerp(root[1],footY,0.76)-1.0]
      const paw:Pt=[footX-5.5+lift*3.0,footY+lift*1.5]
      return{mid:knee,wrist:hock,paw,curl:lift*0.35}
    }
    const elbow:Pt=[lerp(root[0],footX,0.40)+4.8,lerp(root[1],footY,0.46)]
    const wrist:Pt=[lerp(root[0],footX,0.82)+1.0,footY-4.2-lift*2.2]
    const paw:Pt=[footX-5.8+lift*4.2,footY+lift*2.2]
    return{mid:elbow,wrist,paw,curl:lift*0.72}
  }

  const drawStrollCat=()=>{
    ctx.save()
    ctx.translate(0,2.2*u)
    const bob=-Math.sin(cat.pawCycles*Math.PI*4)*1.6
    const nod=Math.sin(cat.pawCycles*Math.PI*2)*0.024
    const tailSway=Math.sin(cat.pawCycles*Math.PI*2-0.6)*6.5

    const hx=-33
    const hy=-47+bob
    const rx=31
    const ry=-41+bob
    const shY=-24+bob
    const hipY=-26+bob

    drawGaitTail(rx,ry,[[10,-6],[25,-19+tailSway*0.5],[36,-31+tailSway]])

    const rrRoot:Pt=[31,hipY-2]
    const frRoot:Pt=[-18,shY-2]
    const rr=computeWalkLimb(rrRoot,0.50,true)
    const fr=computeWalkLimb(frRoot,0.75,false)
    drawArticulatedCatLimb(rrRoot,rr.mid,rr.wrist,rr.paw,[11.4,8.8,7.2],true,rr.curl)
    drawArticulatedCatLimb(frRoot,fr.mid,fr.wrist,fr.paw,[9.8,8.0,7.0],true,fr.curl)

    drawMovingTorso(hx,hy,nod,rx,ry,-6,shY+4,hipY+4)

    const rlRoot:Pt=[23,hipY-1]
    const flRoot:Pt=[-27,shY-1]
    const rl=computeWalkLimb(rlRoot,0.00,true)
    const fl=computeWalkLimb(flRoot,0.25,false)
    drawArticulatedCatLimb(rlRoot,rl.mid,rl.wrist,rl.paw,[12.2,9.4,7.8],false,rl.curl)
    drawArticulatedCatLimb(flRoot,fl.mid,fl.wrist,fl.paw,[10.6,8.6,7.6],false,fl.curl)

    drawMovingFace(hx,hy,nod)
    ctx.restore()
  }

  const drawRunCat=()=>{
    const P=sampleGaitPose(cat.pawCycles)
    ctx.save()
    ctx.translate(0,2.4*u)
    const hx=P.headX
    const hy=P.headY+3.5
    const rx=P.rumpX
    const ry=P.rumpY+3.5
    const tilt=P.tilt
    const sh:Pt=[P.sh[0],P.sh[1]]
    const hip:Pt=[P.hip[0],P.hip[1]]

    drawGaitTail(rx,ry,P.tail)
    drawArticulatedCatLimb([hip[0]+5,hip[1]-3],P.rr[0],P.rr[1],P.rr[2],[11.4,8.8,7.2],true,0)
    drawArticulatedCatLimb([sh[0]+5,sh[1]-3],P.fr[0],P.fr[1],P.fr[2],[9.8,8.0,7.0],true,P.curlF)
    drawMovingTorso(hx,hy,tilt,rx,ry,P.arch,sh[1]+4.5,hip[1]+4.5)
    drawArticulatedCatLimb([hip[0]-2,hip[1]-1],P.rl[0],P.rl[1],P.rl[2],[12.2,9.4,7.8],false,0)
    drawArticulatedCatLimb([sh[0]-2,sh[1]-1],P.fl[0],P.fl[1],P.fl[2],[10.6,8.6,7.6],false,P.curlF)
    drawMovingFace(hx,hy,tilt)
    ctx.restore()
  }

  const isDragged=cat.isDragged
  const isMoving=!isDragged&&cat.walkBlend>=0.45
  const isRunning=isMoving&&cat.runBlend>=0.5
  const isStretching=!isDragged&&!isMoving&&cat.stretchBlend>=0.35
  const isBelly=!isDragged&&!isMoving&&!isStretching&&cat.bellyBlend>0.001&&cat.state!=='sleeping'&&cat.sitBlend<0.5
  const isSitting=!isDragged&&!isMoving&&!isStretching&&!isBelly&&cat.sitBlend>=0.5

  ctx.save()
  ctx.translate(cat.x,cat.y)

  const runShadow=sampleGaitPose(cat.pawCycles).shadow
  const idleShadow=lerp(62,48,cat.sitBlend)
  const restShadow=lerp(lerp(idleShadow,74,cat.stretchBlend),60,cat.bellyBlend)
  const moveShadow=lerp(54,runShadow,cat.runBlend)
  const jumpScale=clamp(1-cat.jumpOffsetY/(140*u),0.52,1)
  const shadowRx=(isDragged?48:lerp(restShadow,moveShadow,cat.walkBlend))*u*jumpScale

  const isCaged=cat.state==='caged'||cat.state==='caged-escape'
  const isInBox=cat.state==='box-inside'
  const cageScale=isCaged?(cat.breed==='ginger'?0.78:0.68):(isInBox?(cat.breed==='ginger'?0.92:0.84):1)

  if(cat.state!=='box-inside'&&!isCaged){
    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(0,2,shadowRx*cat.squashX,6.8*u*jumpScale,0,0,Math.PI*2)
    ctx.fill()
  }

  if(cat.jumpOffsetY>0.1)ctx.translate(0,-cat.jumpOffsetY)
  if(cat.pressOffsetY&&cat.pressOffsetY>0.05)ctx.translate(0,cat.pressOffsetY*u)
  if(cat.state==='box-inside')ctx.translate(0,-10*u)

  let poseScaleX=1
  let poseScaleY=1
  if(isDragged){
    poseScaleX=1
    poseScaleY=1
  }else if(isRunning){
    const ease=clamp((cat.walkBlend-0.45)/0.55,0,1)
    poseScaleX=lerp(1.06,1,ease)
    poseScaleY=lerp(0.94,1,ease)
  }else if(isMoving){
    const ease=clamp((cat.walkBlend-0.45)/0.55,0,1)
    poseScaleX=lerp(1.06,1,ease)
    poseScaleY=lerp(0.93,1,ease)
  }else if(isStretching){
    const ease=clamp((cat.stretchBlend-0.35)/0.65,0,1)
    poseScaleX=lerp(0.90,1,ease)
    poseScaleY=lerp(1.08,1,ease)
  }else if(isSitting){
    const sitEase=clamp((cat.sitBlend-0.5)/0.5,0,1)
    const walkPrep=clamp(cat.walkBlend/0.45,0,1)
    poseScaleX=lerp(1.06,1,sitEase)*lerp(1,0.97,walkPrep)
    poseScaleY=lerp(0.94,1,sitEase)*lerp(1,1.02,walkPrep)
  }else{
    const loafEase=clamp(cat.sitBlend/0.5,0,1)
    const strPrep=clamp(cat.stretchBlend/0.35,0,1)
    const walkPrep=clamp(cat.walkBlend/0.45,0,1)
    poseScaleX=lerp(1,0.96,loafEase)*lerp(1,1.10,strPrep)*lerp(1,0.97,walkPrep)
    poseScaleY=lerp(1,1.03,loafEase)*lerp(1,0.93,strPrep)*lerp(1,1.02,walkPrep)
  }

  const sighDrop=cat.chestSighDrop??0
  const sighScaleX=1+sighDrop*0.42
  const sighScaleY=1-sighDrop
  const safeFacing=Math.abs(cat.facingScale)<0.04?(cat.facingScale<0?-0.04:0.04):cat.facingScale
  ctx.scale(safeFacing*cat.squashX*poseScaleX*sighScaleX*cat.hopDepthScale*cageScale,cat.squashY*poseScaleY*sighScaleY*cat.hopDepthScale*cageScale)

  if(isDragged){
    drawDraggedCat()
  }else if(isRunning){
    drawRunCat()
  }else if(isMoving){
    drawStrollCat()
  }else if(isStretching){
    drawStretchCat()
  }else if(isBelly){
    drawBellyRollCat()
  }else if(isSitting){
    drawSitCat()
  }else{
    drawLoafCat()
  }

  ctx.restore()

  // Ultra-subtle pure-visual concentric "purr" throat rings while hold-petting
  if(cat.purrRipplePhase&&cat.purrRipplePhase>0.01){
    const tx=cat.x-cat.facingScale*18*u
    const ty=cat.y-(34+cat.sitBlend*10)*u
    ctx.save()
    for(let k=0;k<2;k++){
      const ph=(cat.purrRipplePhase+k*0.5)%1
      const r=(9+ph*22)*u
      const alpha=Math.sin(ph*Math.PI)*0.22
      if(alpha<=0.01)continue
      ctx.strokeStyle=palette.rippleRing
      ctx.lineWidth=1.4*u
      ctx.globalAlpha=alpha
      ctx.beginPath()
      ctx.arc(tx,ty,r,0,Math.PI*2)
      ctx.stroke()
    }
    ctx.restore()
  }

  if(cat.sleepBubbleRadius>0.6&&cat.state==='sleeping'){
    const bx=cat.x-cat.facingScale*46*u
    const by=cat.y-48*u
    drawSleepBubble(ctx,bx,by,cat.sleepBubbleRadius*u,u,palette)
  }
}

/**
 * 暹罗猫主题的随机事件手绘道具与装饰渲染：
 * 蝴蝶、毛线球、飘落树叶、激光红点、可钻入纸箱（前后分层）、小鱼干与熟睡鼻涕泡。
 */
import type {SiameseCanvasPalette} from './palette'

export interface ButterflyEntity{
  phase:'none'|'flutter'|'flee'
  kind:'butterfly'|'firefly'
  x:number
  y:number
  baseY:number
  vx:number
  vy:number
  wingPhase:number
  timer:number
  swats:number
  facing:number
}

export interface SunbeamEntity{
  phase:'none'|'appear'|'active'|'fade'
  x:number
  y:number
  rx:number
  ry:number
  alpha:number
  timer:number
  motePhase:number
}

export interface YarnEntity{
  phase:'none'|'rolling'|'idle'|'exit'
  x:number
  y:number
  vx:number
  rot:number
  radius:number
  timer:number
  bats:number
  trailX:number[]
  trailY:number[]
}

export interface LeafEntity{
  phase:'none'|'falling'|'caught'|'blow'
  x:number
  y:number
  vx:number
  vy:number
  groundY:number
  rot:number
  swayPhase:number
  timer:number
}

export interface LaserEntity{
  phase:'none'|'active'|'vanished'
  x:number
  y:number
  timer:number
  jumpsLeft:number
  pounceCount:number
  jitterPhase:number
}

export interface BoxEntity{
  phase:'none'|'appear'|'idle'|'occupied'|'fade'
  x:number
  y:number
  alpha:number
  scale:number
  shake:number
  timer:number
  peekBoost:number
}

export interface FishEntity{
  phase:'none'|'falling'|'landed'|'eaten'
  x:number
  y:number
  vy:number
  groundY:number
  rot:number
  squash:number
  timer:number
  bites:number
}

export function drawButterflyProp(
  ctx:CanvasRenderingContext2D,
  b:ButterflyEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(b.phase==='none')return
  const flap=Math.sin(b.wingPhase)
  if(b.kind==='firefly'){
    // Nighttime glowing firefly with pulsing golden-amber aura and delicate translucent wings
    const pulse=0.78+Math.sin(b.wingPhase*0.45)*0.22
    ctx.save()
    ctx.translate(b.x,b.y)
    const glowR=20*u*pulse
    const grad=ctx.createRadialGradient(0,0,1.5*u,0,0,glowR)
    grad.addColorStop(0,palette.fireflyGlow)
    grad.addColorStop(1,'rgba(255, 222, 122, 0)')
    ctx.fillStyle=grad
    ctx.beginPath()
    ctx.arc(0,0,glowR,0,Math.PI*2)
    ctx.fill()

    // Tiny fluttering wings
    ctx.save()
    ctx.scale(b.facing,0.45+Math.abs(flap)*0.55)
    ctx.fillStyle='rgba(235, 240, 255, 0.45)'
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.4*u
    ctx.beginPath()
    ctx.ellipse(-3.5*u,-5*u,5.5*u,3.2*u,0.4,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()

    // Warm glowing firefly core
    ctx.fillStyle=palette.fireflyCore
    ctx.beginPath()
    ctx.arc(0,0,3.8*u*pulse,0,Math.PI*2)
    ctx.fill()
    ctx.fillStyle='#ffffff'
    ctx.beginPath()
    ctx.arc(-0.8*u,-0.8*u,1.4*u,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
    return
  }

  const wingScaleY=0.38+Math.abs(flap)*0.72
  ctx.save()
  ctx.translate(b.x,b.y)
  ctx.scale(b.facing,1)
  ctx.rotate(Math.sin(b.wingPhase*0.5)*0.12)

  // Back wing
  ctx.save()
  ctx.scale(1,wingScaleY*0.92)
  ctx.fillStyle=palette.butterflyAccent
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.0*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.ellipse(4*u,-7*u,8.5*u,6.5*u,-0.45,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // Front upper & lower wings
  ctx.save()
  ctx.scale(1,wingScaleY)
  ctx.fillStyle=palette.butterflyWing
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.1*u
  ctx.beginPath()
  ctx.ellipse(-5*u,-8*u,10.5*u,7.5*u,0.38,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle=palette.butterflyAccent
  ctx.beginPath()
  ctx.ellipse(-2*u,4*u,7.2*u,5.5*u,-0.32,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // Tiny body + curved antennae
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.3*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(0,-5*u)
  ctx.lineTo(0,6*u)
  ctx.stroke()

  ctx.lineWidth=1.5*u
  ctx.beginPath()
  ctx.moveTo(-1*u,-5*u)
  ctx.quadraticCurveTo(-5*u,-11*u,-8*u,-10*u)
  ctx.moveTo(1*u,-5*u)
  ctx.quadraticCurveTo(4*u,-11*u,7*u,-11*u)
  ctx.stroke()
  ctx.restore()
}

export function drawYarnProp(
  ctx:CanvasRenderingContext2D,
  yarn:YarnEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(yarn.phase==='none')return
  const r=yarn.radius*u
  ctx.save()

  // Ground shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(yarn.x,yarn.y+r*0.92,r*1.05,3.8*u,0,0,Math.PI*2)
  ctx.fill()

  // Trailing curly yarn thread behind ball
  if(yarn.trailX.length>1){
    ctx.strokeStyle=palette.yarnShade
    ctx.lineWidth=2.4*u
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.moveTo(yarn.trailX[0],yarn.trailY[0])
    for(let i=1;i<yarn.trailX.length;i++){
      ctx.lineTo(yarn.trailX[i],yarn.trailY[i])
    }
    ctx.stroke()
  }

  // Yarn ball body
  ctx.translate(yarn.x,yarn.y)
  ctx.rotate(yarn.rot)
  ctx.beginPath()
  ctx.arc(0,0,r,0,Math.PI*2)
  ctx.fillStyle=palette.yarnFill
  ctx.fill()

  // Soft shading & criss-cross hand-drawn wool loops
  ctx.save()
  ctx.clip()
  ctx.fillStyle=palette.yarnShade
  ctx.beginPath()
  ctx.arc(r*0.35,r*0.35,r*0.85,0,Math.PI*2)
  ctx.fill()

  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.8*u
  ctx.lineCap='round'
  for(const offset of [-0.45,0,0.45]){
    ctx.beginPath()
    ctx.arc(offset*r*0.9,-r*0.1,r*0.92,-0.8,1.5)
    ctx.stroke()
  }
  for(const offset of [-0.35,0.28]){
    ctx.beginPath()
    ctx.arc(-r*0.2,offset*r*1.1,r*0.88,0.4,2.6)
    ctx.stroke()
  }
  ctx.restore()

  // Broken cozy hand-drawn outer ring
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.6*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.arc(0,0,r,0.25,Math.PI*1.85)
  ctx.stroke()
  ctx.restore()
}

export function drawLeafProp(
  ctx:CanvasRenderingContext2D,
  leaf:LeafEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(leaf.phase==='none')return
  ctx.save()
  // Soft shadow near ground
  const dist=Math.max(0,leaf.groundY-leaf.y)
  if(dist<120){
    ctx.save()
    ctx.globalAlpha*=Math.max(0.1,1-dist/120)
    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(leaf.x,leaf.groundY+2,11*u,3.2*u,0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  ctx.translate(leaf.x,leaf.y)
  ctx.rotate(leaf.rot)
  ctx.beginPath()
  ctx.moveTo(-14*u,0)
  ctx.quadraticCurveTo(-2*u,-11*u,14*u,-1*u)
  ctx.quadraticCurveTo(1*u,11*u,-14*u,0)
  ctx.closePath()
  ctx.fillStyle=palette.leafFill
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.2*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.stroke()

  // Stem & leaf veins
  ctx.strokeStyle=palette.leafVein
  ctx.lineWidth=1.6*u
  ctx.beginPath()
  ctx.moveTo(-18*u,2*u)
  ctx.quadraticCurveTo(-4*u,0,10*u,-0.5*u)
  ctx.moveTo(-3*u,-0.2*u)
  ctx.lineTo(2*u,-4.2*u)
  ctx.moveTo(-1*u,0.2*u)
  ctx.lineTo(3.5*u,4.0*u)
  ctx.stroke()
  ctx.restore()
}

export function drawLaserProp(
  ctx:CanvasRenderingContext2D,
  laser:LaserEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(laser.phase!=='active')return
  const jx=Math.sin(laser.jitterPhase*17)*1.4
  const jy=Math.cos(laser.jitterPhase*23)*1.2
  const pulse=0.88+Math.sin(laser.jitterPhase*14)*0.16
  ctx.save()
  ctx.translate(laser.x+jx,laser.y+jy)
  const gr=15*u*pulse
  const grad=ctx.createRadialGradient(0,0,1.5*u,0,0,gr)
  grad.addColorStop(0,palette.laserGlow)
  grad.addColorStop(1,'rgba(239, 83, 80, 0)')
  ctx.fillStyle=grad
  ctx.beginPath()
  ctx.arc(0,0,gr,0,Math.PI*2)
  ctx.fill()

  ctx.fillStyle=palette.laserCore
  ctx.beginPath()
  ctx.arc(0,0,4.2*u*pulse,0,Math.PI*2)
  ctx.fill()

  ctx.fillStyle='rgba(255,255,255,0.85)'
  ctx.beginPath()
  ctx.arc(-1.0*u,-1.0*u,1.5*u,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
}

export function drawBoxBack(
  ctx:CanvasRenderingContext2D,
  box:BoxEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(box.phase==='none'||box.alpha<=0.01)return
  const bw=96*u
  const bh=48*u
  ctx.save()
  ctx.globalAlpha*=box.alpha
  ctx.translate(box.x+box.shake*u,box.y)
  ctx.scale(box.scale,box.scale)

  // Ground shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(0,4*u,bw*0.64,7.5*u,0,0,Math.PI*2)
  ctx.fill()

  // Back interior wall & top open flaps
  ctx.fillStyle=palette.boxShade
  ctx.beginPath()
  ctx.roundRect(-bw*0.5,-bh-12*u,bw,bh+12*u,6*u)
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.6*u
  ctx.lineJoin='round'
  ctx.stroke()

  // Back flap tilted up
  ctx.fillStyle=palette.boxFlap
  ctx.beginPath()
  ctx.moveTo(-bw*0.5,-bh-12*u)
  ctx.lineTo(-bw*0.44,-bh-22*u)
  ctx.lineTo(bw*0.44,-bh-22*u)
  ctx.lineTo(bw*0.5,-bh-12*u)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function drawBoxFront(
  ctx:CanvasRenderingContext2D,
  box:BoxEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(box.phase==='none'||box.alpha<=0.01)return
  const bw=96*u
  const bh=48*u
  ctx.save()
  ctx.globalAlpha*=box.alpha
  ctx.translate(box.x+box.shake*u,box.y)
  ctx.scale(box.scale,box.scale)

  // Front box panel hiding lower body of cat when inside
  ctx.fillStyle=palette.boxFill
  ctx.beginPath()
  ctx.roundRect(-bw*0.5,-bh,bw,bh+3*u,6*u)
  ctx.fill()

  // Side folded flaps
  ctx.fillStyle=palette.boxFlap
  ctx.beginPath()
  ctx.moveTo(-bw*0.5,-bh)
  ctx.lineTo(-bw*0.62,-bh+10*u)
  ctx.lineTo(-bw*0.52,-bh+17*u)
  ctx.lineTo(-bw*0.5,-bh+8*u)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.4*u
  ctx.lineJoin='round'
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(bw*0.5,-bh)
  ctx.lineTo(bw*0.62,-bh+10*u)
  ctx.lineTo(bw*0.52,-bh+17*u)
  ctx.lineTo(bw*0.5,-bh+8*u)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Hand-drawn broken front border
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.8*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.beginPath()
  ctx.moveTo(-bw*0.5,-bh)
  ctx.lineTo(bw*0.5,-bh)
  ctx.lineTo(bw*0.5,3*u)
  ctx.lineTo(-bw*0.5,3*u)
  ctx.closePath()
  ctx.stroke()

  // Cute tiny paw emblem stamped on cardboard box front
  ctx.fillStyle=palette.boxShade
  ctx.beginPath()
  ctx.ellipse(0,-bh*0.42,6.5*u,5.2*u,0,0,Math.PI*2)
  ctx.fill()
  for(const [ox,oy] of [[-7,-10],[0,-13],[7,-10]]){
    ctx.beginPath()
    ctx.arc(ox*u,-bh*0.42+oy*u,2.3*u,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

export function drawFishProp(
  ctx:CanvasRenderingContext2D,
  fish:FishEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(fish.phase==='none'||fish.phase==='eaten')return
  ctx.save()
  const dist=Math.max(0,fish.groundY-fish.y)
  if(dist<140){
    ctx.save()
    ctx.globalAlpha*=Math.max(0.12,1-dist/140)
    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(fish.x,fish.groundY+2,15*u,4*u,0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  const biteScale=Math.max(0.42,1-fish.bites*0.24)
  ctx.translate(fish.x,fish.y)
  ctx.rotate(fish.rot)
  ctx.scale(biteScale*(2-fish.squash),biteScale*fish.squash)

  // Forked tail fin
  ctx.fillStyle=palette.fishShade
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.1*u
  ctx.lineJoin='round'
  ctx.beginPath()
  ctx.moveTo(11*u,0)
  ctx.lineTo(20*u,-7*u)
  ctx.lineTo(17*u,0)
  ctx.lineTo(20*u,7*u)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Plump dried fish body
  ctx.fillStyle=palette.fishFill
  ctx.beginPath()
  ctx.ellipse(0,0,14*u,7.2*u,0,0,Math.PI*2)
  ctx.fill()

  ctx.save()
  ctx.clip()
  ctx.fillStyle=palette.fishShade
  ctx.fillRect(-15*u,-9*u,30*u,6.5*u)
  ctx.restore()

  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.3*u
  ctx.beginPath()
  ctx.ellipse(0,0,14*u,7.2*u,0,0.18,Math.PI*1.92)
  ctx.stroke()

  // Tiny fish eye & gill curve
  ctx.fillStyle=palette.outline
  ctx.beginPath()
  ctx.arc(-7.5*u,-1*u,1.5*u,0,Math.PI*2)
  ctx.fill()
  ctx.lineWidth=1.5*u
  ctx.beginPath()
  ctx.arc(-3*u,0,3.8*u,-0.8,0.8)
  ctx.stroke()
  ctx.restore()
}

export function drawSunbeamProp(
  ctx:CanvasRenderingContext2D,
  sun:SunbeamEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(sun.phase==='none'||sun.alpha<=0.01)return
  ctx.save()
  ctx.globalAlpha*=sun.alpha

  // Soft diagonal shaft of warm daylight descending onto the floor patch
  const shaftGrad=ctx.createLinearGradient(sun.x+48*u,sun.y-170*u,sun.x,sun.y+12*u)
  shaftGrad.addColorStop(0,'rgba(255, 232, 178, 0)')
  shaftGrad.addColorStop(0.55,palette.sunbeamInner)
  shaftGrad.addColorStop(1,'rgba(255, 232, 178, 0)')
  ctx.fillStyle=shaftGrad
  ctx.beginPath()
  ctx.moveTo(sun.x-sun.rx*0.45*u+44*u,sun.y-168*u)
  ctx.lineTo(sun.x+sun.rx*0.55*u+72*u,sun.y-168*u)
  ctx.lineTo(sun.x+sun.rx*1.05*u,sun.y+10*u)
  ctx.lineTo(sun.x-sun.rx*1.05*u,sun.y+10*u)
  ctx.closePath()
  ctx.fill()

  // Warm glowing sunlit oval on the floor for belly-up sunbathing
  ctx.save()
  ctx.translate(sun.x,sun.y)
  ctx.scale(1,sun.ry/Math.max(1,sun.rx))
  const poolGrad=ctx.createRadialGradient(0,0,sun.rx*0.1*u,0,0,sun.rx*u)
  poolGrad.addColorStop(0,palette.sunbeamInner)
  poolGrad.addColorStop(1,palette.sunbeamOuter)
  ctx.fillStyle=poolGrad
  ctx.beginPath()
  ctx.arc(0,0,sun.rx*u,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // Delicate floating sunlit dust motes
  ctx.fillStyle='rgba(255, 245, 212, 0.78)'
  for(let i=0;i<4;i++){
    const a=sun.motePhase+i*1.7
    const mx=sun.x+(Math.sin(a*0.7+i)*sun.rx*0.55)*u
    const my=sun.y-(22+((sun.motePhase*12+i*28)%88))*u
    ctx.beginPath()
    ctx.arc(mx,my,(1.5+(i%2)*0.8)*u,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

export interface ShootingStarEntity{
  active:boolean
  x:number
  y:number
  vx:number
  vy:number
  life:number
  maxLife:number
}

interface NightStarSeed{
  nx:number
  ny:number
  r:number
  phase:number
  speed:number
  sparkle:boolean
  warm:boolean
}

const NIGHT_STARS:NightStarSeed[]=Array.from({length:30},(_,i)=>{
  const h=(n:number)=>{
    const v=Math.sin(n*127.1+311.7)*43758.5453
    return v-Math.floor(v)
  }
  return{
    nx:0.06+h(i+1)*0.88,
    ny:0.05+h(i+37)*0.56,
    r:1.05+h(i+73)*1.45,
    phase:h(i+109)*Math.PI*2,
    speed:0.75+h(i+149)*1.35,
    sparkle:i%6===0,
    warm:i%4===0,
  }
})

export function drawNightSkyBackdrop(
  ctx:CanvasRenderingContext2D,
  width:number,
  height:number,
  topbarBottom:number,
  footerTop:number,
  time:number,
  u:number,
  palette:SiameseCanvasPalette,
  shootingStar:ShootingStarEntity,
){
  const skyTop=Math.max(0,topbarBottom-8)
  const skyHeight=Math.max(120,footerTop-skyTop)

  // 1) Twinkling stars & delicate hand-drawn 4-point starlets across the upper/mid sky
  ctx.save()
  for(const st of NIGHT_STARS){
    const sx=st.nx*width
    const sy=skyTop+st.ny*skyHeight
    const twinkle=0.22+0.68*(0.5+0.5*Math.sin(time*st.speed+st.phase))
    ctx.globalAlpha=twinkle
    const col=st.warm?palette.moonColor:palette.sparkle
    if(st.sparkle){
      const sr=(3.4+st.r)*u
      ctx.strokeStyle=col
      ctx.lineWidth=1.3*u
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.moveTo(sx,sy-sr)
      ctx.lineTo(sx,sy+sr)
      ctx.moveTo(sx-sr*0.85,sy)
      ctx.lineTo(sx+sr*0.85,sy)
      ctx.stroke()
      ctx.fillStyle='#ffffff'
      ctx.beginPath()
      ctx.arc(sx,sy,1.2*u,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.fillStyle=col
      ctx.beginPath()
      ctx.arc(sx,sy,st.r*u,0,Math.PI*2)
      ctx.fill()
    }
  }
  ctx.restore()

  // 2) Soft translucent drifting night cloud wisps
  ctx.save()
  ctx.fillStyle='rgba(58, 74, 122, 0.20)'
  const drawCloudWisp=(cx:number,cy:number,scale:number)=>{
    ctx.beginPath()
    ctx.ellipse(cx,cy,44*scale*u,13*scale*u,0,0,Math.PI*2)
    ctx.ellipse(cx-24*scale*u,cy+3*scale*u,26*scale*u,10*scale*u,0,0,Math.PI*2)
    ctx.ellipse(cx+26*scale*u,cy+2*scale*u,28*scale*u,10.5*scale*u,0,0,Math.PI*2)
    ctx.fill()
  }
  const driftA=((time*5.5)%(width+220))-110
  const driftB=((time*3.8+width*0.55)%(width+240))-120
  drawCloudWisp(driftA,skyTop+56*u,1.15)
  drawCloudWisp(driftB,skyTop+108*u,0.92)
  ctx.restore()

  // 3) Hand-drawn cozy crescent moon glowing gently in upper-right sky
  const mx=Math.max(120,width-88*u)
  const my=skyTop+56*u+Math.sin(time*0.85)*2.0*u
  const mr=21*u
  ctx.save()
  const moonHalo=ctx.createRadialGradient(mx,my,mr*0.35,mx,my,mr*3.6)
  moonHalo.addColorStop(0,'rgba(247, 231, 180, 0.22)')
  moonHalo.addColorStop(0.55,'rgba(167, 184, 245, 0.08)')
  moonHalo.addColorStop(1,'rgba(17, 22, 38, 0)')
  ctx.fillStyle=moonHalo
  ctx.beginPath()
  ctx.arc(mx,my,mr*3.6,0,Math.PI*2)
  ctx.fill()

  ctx.translate(mx,my)
  ctx.rotate(-0.24)
  ctx.fillStyle=palette.moonColor
  ctx.beginPath()
  ctx.arc(0,0,mr,0.42,Math.PI*2-0.42)
  ctx.arc(mr*0.42,-mr*0.10,mr*0.78,Math.PI*2-0.54,0.54,true)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.0*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.beginPath()
  ctx.arc(0,0,mr,0.52,Math.PI*2-0.55)
  ctx.stroke()

  // Tiny hanging starlet next to the crescent moon
  const starPulse=0.55+0.45*Math.sin(time*2.1)
  ctx.globalAlpha=starPulse
  ctx.strokeStyle=palette.moonColor
  ctx.lineWidth=1.5*u
  const hsx=mr*0.78
  const hsy=mr*0.58
  const hsr=4.6*u
  ctx.beginPath()
  ctx.moveTo(hsx,hsy-hsr)
  ctx.lineTo(hsx,hsy+hsr)
  ctx.moveTo(hsx-hsr*0.85,hsy)
  ctx.lineTo(hsx+hsr*0.85,hsy)
  ctx.stroke()
  ctx.restore()

  // 4) Occasional delicate shooting star streaking across the upper sky
  if(shootingStar.active&&shootingStar.maxLife>0){
    const p=Math.min(1,Math.max(0,shootingStar.life/shootingStar.maxLife))
    const alpha=p<0.2?(p/0.2):(1-(p-0.2)/0.8)
    const speed=Math.max(1,Math.hypot(shootingStar.vx,shootingStar.vy))
    const tailLen=72*u*(0.5+0.5*alpha)
    const tx=shootingStar.x-(shootingStar.vx/speed)*tailLen
    const ty=shootingStar.y-(shootingStar.vy/speed)*tailLen
    ctx.save()
    ctx.globalAlpha=Math.max(0,alpha*0.88)
    const grad=ctx.createLinearGradient(shootingStar.x,shootingStar.y,tx,ty)
    grad.addColorStop(0,'#ffffff')
    grad.addColorStop(0.35,palette.moonColor)
    grad.addColorStop(1,'rgba(167, 184, 245, 0)')
    ctx.strokeStyle=grad
    ctx.lineWidth=2.2*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(shootingStar.x,shootingStar.y)
    ctx.lineTo(tx,ty)
    ctx.stroke()
    ctx.fillStyle='#ffffff'
    ctx.beginPath()
    ctx.arc(shootingStar.x,shootingStar.y,2.2*u,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  // 5) Distant ambient warm firefly motes gently drifting near lower night horizon
  ctx.save()
  const horizonY=Math.min(height-24,footerTop-18)
  for(let i=0;i<4;i++){
    const fx=(0.24+i*0.22)*width+Math.sin(time*(0.45+i*0.12)+i*2.1)*32*u
    const fy=horizonY-(24+i*18)*u+Math.cos(time*(0.65+i*0.1)+i*1.4)*14*u
    const glow=0.22+0.48*(0.5+0.5*Math.sin(time*(1.6+i*0.35)+i*1.8))
    ctx.globalAlpha=glow
    const fr=9*u
    const fg=ctx.createRadialGradient(fx,fy,0.8*u,fx,fy,fr)
    fg.addColorStop(0,palette.fireflyGlow)
    fg.addColorStop(1,'rgba(255, 226, 128, 0)')
    ctx.fillStyle=fg
    ctx.beginPath()
    ctx.arc(fx,fy,fr,0,Math.PI*2)
    ctx.fill()
    ctx.fillStyle=palette.fireflyCore
    ctx.beginPath()
    ctx.arc(fx,fy,1.8*u,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

export function drawDaySkyBackdrop(
  ctx:CanvasRenderingContext2D,
  width:number,
  height:number,
  topbarBottom:number,
  footerTop:number,
  time:number,
  u:number,
  palette:SiameseCanvasPalette,
){
  const skyTop=Math.max(0,topbarBottom-8)
  const sx=Math.max(120,width-88*u)
  const sy=skyTop+56*u+Math.sin(time*0.9)*1.8*u
  const sr=20*u

  // 1) Gentle diagonal morning sunlight wash radiating softly from the upper-right sun
  ctx.save()
  const rayGrad=ctx.createLinearGradient(sx,sy,sx-260*u,sy+240*u)
  rayGrad.addColorStop(0,'rgba(255, 228, 168, 0.14)')
  rayGrad.addColorStop(0.55,'rgba(255, 232, 182, 0.06)')
  rayGrad.addColorStop(1,'rgba(255, 232, 182, 0)')
  ctx.fillStyle=rayGrad
  ctx.beginPath()
  ctx.moveTo(sx-26*u,sy-16*u)
  ctx.lineTo(sx+28*u,sy+18*u)
  ctx.lineTo(sx-190*u,sy+270*u)
  ctx.lineTo(sx-310*u,sy+190*u)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // 2) Soft fluffy hand-drawn daytime clouds drifting lazily across upper sky
  ctx.save()
  const drawDayCloud=(cx:number,cy:number,scale:number)=>{
    ctx.fillStyle=palette.cloudFill
    ctx.beginPath()
    ctx.ellipse(cx,cy,42*scale*u,14*scale*u,0,0,Math.PI*2)
    ctx.ellipse(cx-24*scale*u,cy+3*scale*u,25*scale*u,11*scale*u,0,0,Math.PI*2)
    ctx.ellipse(cx+24*scale*u,cy+2*scale*u,27*scale*u,11.5*scale*u,0,0,Math.PI*2)
    ctx.ellipse(cx-4*scale*u,cy-8*scale*u,22*scale*u,11*scale*u,0,0,Math.PI*2)
    ctx.fill()
    // Subtle broken warm-taupe hand-drawn lower cloud line
    ctx.strokeStyle=palette.cloudStroke
    ctx.lineWidth=1.7*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(cx-36*scale*u,cy+11*scale*u)
    ctx.quadraticCurveTo(cx-8*scale*u,cy+15*scale*u,cx+16*scale*u,cy+12*scale*u)
    ctx.moveTo(cx+24*scale*u,cy+11*scale*u)
    ctx.quadraticCurveTo(cx+36*scale*u,cy+10*scale*u,cx+42*scale*u,cy+6*scale*u)
    ctx.stroke()
  }
  const driftA=((time*6.2+width*0.18)%(width+240))-120
  const driftB=((time*4.1+width*0.64)%(width+260))-130
  drawDayCloud(driftA,skyTop+54*u,1.08)
  drawDayCloud(driftB,skyTop+106*u,0.86)
  ctx.restore()

  // 3) Hand-drawn cozy warm sun in upper-right sky (mirrors the dark-mode crescent moon!)
  ctx.save()
  const halo=ctx.createRadialGradient(sx,sy,sr*0.35,sx,sy,sr*3.8)
  halo.addColorStop(0,palette.sunHalo)
  halo.addColorStop(0.55,'rgba(252, 214, 198, 0.10)')
  halo.addColorStop(1,'rgba(253, 251, 249, 0)')
  ctx.fillStyle=halo
  ctx.beginPath()
  ctx.arc(sx,sy,sr*3.8,0,Math.PI*2)
  ctx.fill()

  ctx.translate(sx,sy)
  // Softly rotating hand-drawn short sunbeam ticks
  const rayCount=9
  const rayRot=time*0.14
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.8*u
  ctx.lineCap='round'
  ctx.globalAlpha=0.52
  for(let i=0;i<rayCount;i++){
    const a=rayRot+(i/rayCount)*Math.PI*2
    const inner=sr+6.5*u
    const outer=sr+(i%2===0?13.5:10.5)*u
    ctx.beginPath()
    ctx.moveTo(Math.cos(a)*inner,Math.sin(a)*inner)
    ctx.lineTo(Math.cos(a)*outer,Math.sin(a)*outer)
    ctx.stroke()
  }

  // Warm sun orb with delicate broken hand-drawn rim
  ctx.globalAlpha=0.92
  ctx.fillStyle=palette.sunCore
  ctx.beginPath()
  ctx.arc(0,0,sr,0,Math.PI*2)
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.9*u
  ctx.globalAlpha=0.58
  ctx.beginPath()
  ctx.arc(0,0,sr,0.28,Math.PI*1.86)
  ctx.stroke()
  ctx.restore()

  // 4) Distant minimalist hand-drawn sky birds gliding calmly across the far upper sky
  ctx.save()
  ctx.strokeStyle=palette.cloudStroke
  ctx.lineWidth=1.55*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  const birdTravel=((time*14+width*0.35)%(width+180))-90
  for(let b=0;b<2;b++){
    const bx=birdTravel-b*26*u
    const by=skyTop+(74+b*18)*u+Math.sin(time*2.2+b*1.6)*3.5*u
    const flap=Math.sin(time*4.5+b*1.8)*3.2*u
    const span=(7.5-b*1.4)*u
    ctx.beginPath()
    ctx.moveTo(bx-span,by-flap)
    ctx.quadraticCurveTo(bx-span*0.4,by-4.2*u,bx,by)
    ctx.quadraticCurveTo(bx+span*0.4,by-4.2*u,bx+span,by-flap)
    ctx.stroke()
  }
  ctx.restore()

  // 5) Gentle sunlit dust motes & pastel blossom flecks drifting lazily in warm daylight
  ctx.save()
  const horizonY=Math.min(height-26,footerTop-20)
  for(let i=0;i<5;i++){
    const mx=(0.18+i*0.18)*width+Math.sin(time*(0.42+i*0.09)+i*1.9)*28*u
    const my=skyTop+90*u+((time*(7+i*1.5)+i*95)%Math.max(120,horizonY-skyTop-100*u))
    const alpha=0.22+0.36*(0.5+0.5*Math.sin(time*(1.2+i*0.3)+i))
    ctx.globalAlpha=alpha
    if(i%2===0){
      ctx.fillStyle=palette.sunCore
      ctx.beginPath()
      ctx.arc(mx,my,2.2*u,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.save()
      ctx.translate(mx,my)
      ctx.rotate(time*0.6+i)
      ctx.fillStyle=palette.mouthFill
      ctx.beginPath()
      ctx.ellipse(0,0,3.4*u,1.9*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }
  }
  ctx.restore()
}

export function drawSleepBubble(
  ctx:CanvasRenderingContext2D,
  bx:number,
  by:number,
  radius:number,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(radius<=0.6)return
  ctx.save()
  ctx.translate(bx,by)
  ctx.beginPath()
  ctx.arc(0,0,radius,0,Math.PI*2)
  ctx.fillStyle=palette.bubbleFill
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.8*u
  ctx.stroke()

  // Glossy bubble highlight
  ctx.fillStyle=palette.bubbleShine
  ctx.beginPath()
  ctx.ellipse(-radius*0.32,-radius*0.32,radius*0.26,radius*0.16,-0.55,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
}

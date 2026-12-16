/**
 * 暹罗猫主题的随机事件手绘道具与装饰渲染：
 * 蝴蝶、毛线球、飘落树叶、激光红点、可钻入纸箱（前后分层）、小鱼干与熟睡鼻涕泡。
 */
import {siameseSeasonPalettes,type CatCoatPalette,type SiameseCanvasPalette,type SiameseSeason} from './palette'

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

const BOX_HALF_WIDTH=48
const BOX_HEIGHT=48

export function getBoxRim(box:BoxEntity,u:number){
  const unit=u*box.scale
  return {x:box.x+box.shake*u,y:box.y-BOX_HEIGHT*unit,halfWidth:BOX_HALF_WIDTH*unit,unit}
}

export function drawBoxBack(
  ctx:CanvasRenderingContext2D,
  box:BoxEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(box.phase==='none'||box.alpha<=0.01)return
  const bw=BOX_HALF_WIDTH*2*u
  const bh=BOX_HEIGHT*u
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
  const bw=BOX_HALF_WIDTH*2*u
  const bh=BOX_HEIGHT*u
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

export function drawBoxPaw(
  ctx:CanvasRenderingContext2D,
  box:BoxEntity,
  u:number,
  coat:CatCoatPalette,
  side:-1|1,
  reach:number,
){
  if(box.phase!=='occupied'||reach<0.03)return
  const {x,y,unit}=getBoxRim(box,u)
  ctx.save()
  ctx.globalAlpha*=box.alpha
  ctx.translate(x+side*(21+13*reach)*unit,y+(5-9*reach)*unit)
  ctx.rotate(side*0.38)
  ctx.scale(0.72+0.28*reach,reach)
  ctx.fillStyle=coat.body
  ctx.strokeStyle=coat.outline
  ctx.lineWidth=2.2*unit
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.ellipse(0,0,8*unit,5.5*unit,0,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.lineWidth=1.2*unit
  ctx.beginPath()
  ctx.moveTo(-2.1*unit,1.2*unit)
  ctx.lineTo(-2.4*unit,3.4*unit)
  ctx.moveTo(2.1*unit,1.2*unit)
  ctx.lineTo(2.4*unit,3.4*unit)
  ctx.stroke()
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

interface PlanarMoteSeed{
  nx:number
  ny:number
  r:number
  phase:number
  speed:number
  warm:boolean
}

const MOON_DUST_SEEDS:PlanarMoteSeed[]=Array.from({length:10},(_,i)=>{
  const h=(n:number)=>{
    const v=Math.sin(n*127.1+311.7)*43758.5453
    return v-Math.floor(v)
  }
  return{
    nx:0.46+h(i+3)*0.48,
    ny:0.06+h(i+41)*0.56,
    r:1.0+h(i+79)*1.3,
    phase:h(i+113)*Math.PI*2,
    speed:0.7+h(i+151)*1.1,
    warm:i%3===0,
  }
})

const springPetal=new Path2D('M-5 0C-3-4 0-4 2-3Q6-4 6-0.6C4 2 0 4-5 0Z')
const autumnLeaf=new Path2D('M-10 1Q-8-4-1-5Q5-7 12-1Q6 4 0 5Q-6 7-10 1Z')
const autumnVein=new Path2D('M-12 2Q-4 0 9-2M-2 0L-1-3M1 0L4 2')

export function drawSeasonAtmosphere(ctx:CanvasRenderingContext2D,width:number,height:number,mode:'day'|'night',season:SiameseSeason){
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  const alpha=mode==='day'?0.2:0.15
  const wash=ctx.createLinearGradient(0,0,0,height)
  if(season==='spring'){
    wash.addColorStop(0,'rgba('+colors.light+','+(alpha*0.34)+')')
    wash.addColorStop(0.48,'rgba('+colors.wash+','+alpha+')')
    wash.addColorStop(1,'rgba(112, 157, 112,'+(alpha*0.52)+')')
  }else if(season==='summer'){
    wash.addColorStop(0,'rgba(250, 221, 144,'+(alpha*0.72)+')')
    wash.addColorStop(0.52,'rgba('+colors.wash+','+alpha+')')
    wash.addColorStop(1,'rgba(93, 137, 92,'+(alpha*0.58)+')')
  }else if(season==='autumn'){
    wash.addColorStop(0,'rgba('+colors.light+','+(alpha*0.56)+')')
    wash.addColorStop(0.55,'rgba('+colors.wash+','+alpha+')')
    wash.addColorStop(1,'rgba(174, 102, 64,'+(alpha*0.48)+')')
  }else{
    wash.addColorStop(0,'rgba(255, 255, 255,'+(alpha*0.72)+')')
    wash.addColorStop(0.5,'rgba('+colors.light+','+alpha+')')
    wash.addColorStop(1,'rgba(206, 224, 239,'+(alpha*0.64)+')')
  }
  ctx.save()
  ctx.fillStyle=wash
  ctx.fillRect(0,0,width,height)
  const glow=ctx.createRadialGradient(width*0.16,height*0.13,0,width*0.16,height*0.13,Math.max(width,height)*0.58)
  glow.addColorStop(0,season==='winter'?'rgba(255,255,255,.16)':'rgba(255,235,177,.14)')
  glow.addColorStop(1,'rgba(255,255,255,0)')
  ctx.fillStyle=glow
  ctx.fillRect(0,0,width,height)
  if(season==='winter'){
    const snow=ctx.createLinearGradient(0,height*0.74,0,height)
    snow.addColorStop(0,'rgba(238,247,255,0)')
    snow.addColorStop(1,'rgba(244,250,255,.2)')
    ctx.fillStyle=snow
    ctx.fillRect(0,height*0.74,width,height*0.26)
  }
  ctx.restore()
}

export function drawSeasonTreeAndParticles(ctx:CanvasRenderingContext2D,width:number,top:number,bottom:number,u:number,mode:'day'|'night',season:SiameseSeason,time:number){
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  const height=Math.max(180,bottom-top)
  const branchX=12*u
  const branchY=top+height*0.35
  ctx.save()
  ctx.globalAlpha=mode==='day'?0.3:0.42
  ctx.strokeStyle=colors.shadow
  ctx.lineWidth=3.2*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(-28*u,branchY+62*u)
  ctx.quadraticCurveTo(25*u,branchY+24*u,branchX+84*u,branchY-2*u)
  ctx.quadraticCurveTo(branchX+120*u,branchY-18*u,branchX+148*u,branchY-48*u)
  ctx.moveTo(branchX+62*u,branchY+8*u)
  ctx.quadraticCurveTo(branchX+68*u,branchY-30*u,branchX+56*u,branchY-58*u)
  ctx.stroke()
  ctx.globalAlpha*=0.42
  ctx.strokeStyle=colors.detail
  ctx.lineWidth=0.9*u
  ctx.beginPath()
  ctx.moveTo(-18*u,branchY+58*u)
  ctx.quadraticCurveTo(27*u,branchY+23*u,branchX+82*u,branchY+1*u)
  ctx.quadraticCurveTo(branchX+117*u,branchY-16*u,branchX+145*u,branchY-45*u)
  ctx.stroke()
  const leafSites=[[branchX+40*u,branchY+8*u],[branchX+74*u,branchY-10*u],[branchX+105*u,branchY-28*u],[branchX+55*u,branchY-43*u]]
  for(const [x,y] of leafSites){
    if(season==='winter'){
      ctx.fillStyle=colors.highlight;ctx.beginPath();ctx.ellipse(x,y,13*u,5*u,-0.34,0,Math.PI*2);ctx.fill()
      ctx.fillStyle='rgba(255,255,255,.72)';ctx.beginPath();ctx.ellipse(x-2*u,y-1.5*u,9*u,2.1*u,-0.34,0,Math.PI*2);ctx.fill()
      ctx.strokeStyle=colors.detail;ctx.lineWidth=.8*u;ctx.beginPath();ctx.moveTo(x+4*u,y+3*u);ctx.lineTo(x+6*u,y+9*u);ctx.stroke()
    }else if(season==='spring'){
      ctx.fillStyle=colors.detail
      for(let petal=0;petal<5;petal++){const angle=petal*Math.PI*0.4;ctx.beginPath();ctx.ellipse(x+Math.cos(angle)*4*u,y+Math.sin(angle)*3*u,3.2*u,2.3*u,angle,0,Math.PI*2);ctx.fill()}
      ctx.fillStyle=colors.highlight;ctx.beginPath();ctx.arc(x,y,1.8*u,0,Math.PI*2);ctx.fill()
    }else{
      ctx.fillStyle=colors.detail;ctx.beginPath();ctx.ellipse(x,y,12*u,5*u,-0.35,0,Math.PI*2);ctx.fill()
      ctx.strokeStyle=colors.highlight;ctx.lineWidth=.7*u;ctx.beginPath();ctx.moveTo(x-8*u,y+3*u);ctx.quadraticCurveTo(x,y,x+9*u,y-3*u);ctx.stroke()
    }
  }
  if(season==='summer'){
    const cx=branchX+78*u
    const cy=branchY-22*u+Math.sin(time*1.6)*2*u
    ctx.fillStyle=colors.shadow;ctx.strokeStyle=colors.detail;ctx.lineWidth=1.2*u
    ctx.beginPath();ctx.ellipse(cx,cy,5.5*u,3.5*u,0,0,Math.PI*2);ctx.fill();ctx.stroke()
    ctx.beginPath();ctx.ellipse(cx-5*u,cy-4*u,7*u,2.7*u,-0.45,0,Math.PI*2);ctx.stroke()
    ctx.beginPath();ctx.ellipse(cx+5*u,cy-4*u,7*u,2.7*u,0.45,0,Math.PI*2);ctx.stroke()
    ctx.beginPath();ctx.moveTo(cx-1*u,cy+3*u);ctx.lineTo(cx-4*u,cy+8*u);ctx.moveTo(cx+1*u,cy+3*u);ctx.lineTo(cx+4*u,cy+8*u);ctx.stroke()
  }
  ctx.restore()

  ctx.save()
  const particleCount=season==='winter'?22:season==='autumn'?18:season==='spring'?18:12
  for(let i=0;i<particleCount;i++){
    const seed=i*17.31+(season==='spring'?2:season==='summer'?5:season==='autumn'?8:11)
    const x=((Math.sin(seed)*0.5+0.5)*1.08-0.04)*width+Math.sin(time*(0.24+i*0.013)+seed)*12*u
    const y=top+((time*(season==='winter'?18:season==='autumn'?12:9)+Math.abs(Math.sin(seed*2))*height*0.75+Math.sin(seed)*height*0.2)%height)
    const drift=Math.sin(time*(0.5+i*0.03)+seed)*0.4
    ctx.save();ctx.translate(x,y);ctx.rotate(drift)
    if(season==='winter'){
      const radius=(1.5+Math.abs(Math.sin(seed))*2.2)*u
      ctx.strokeStyle=colors.highlight;ctx.fillStyle=colors.highlight;ctx.globalAlpha=0.42+0.28*(0.5+0.5*Math.sin(time*1.2+seed))
      if(i%3===0){
        ctx.lineWidth=.8*u;ctx.lineCap='round'
        for(let ray=0;ray<3;ray++){const angle=ray*Math.PI/3;ctx.beginPath();ctx.moveTo(Math.cos(angle)*-radius,Math.sin(angle)*-radius);ctx.lineTo(Math.cos(angle)*radius,Math.sin(angle)*radius);ctx.stroke()}
        ctx.beginPath();ctx.arc(0,0,.7*u,0,Math.PI*2);ctx.fill()
      }else{ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill()}
    }else if(season==='spring'){
      ctx.fillStyle=colors.detail;ctx.globalAlpha=0.38+0.22*(0.5+0.5*Math.sin(time+seed));ctx.scale(0.65*u,0.65*u);ctx.fill(springPetal)
      if(i%4===0){ctx.fillStyle=colors.highlight;ctx.beginPath();ctx.arc(0,0,1.8*u,0,Math.PI*2);ctx.fill()}
    }else if(season==='autumn'){
      ctx.fillStyle=colors.detail;ctx.globalAlpha=0.42+0.22*(0.5+0.5*Math.sin(time+seed));ctx.scale(0.45*u,0.45*u);ctx.fill(autumnLeaf);ctx.strokeStyle=colors.highlight;ctx.lineWidth=1.2;ctx.stroke(autumnVein);ctx.beginPath();ctx.moveTo(8,-1);ctx.lineTo(13,-4);ctx.stroke()
    }else{
      ctx.fillStyle=colors.highlight;ctx.globalAlpha=0.16+0.28*(0.5+0.5*Math.sin(time*1.8+seed));ctx.beginPath();ctx.arc(0,0,5*u,0,Math.PI*2);ctx.fill();ctx.fillStyle=colors.detail;ctx.globalAlpha=0.75;ctx.beginPath();ctx.arc(0,0,1.2*u,0,Math.PI*2);ctx.fill();if(i%3===0){ctx.strokeStyle=colors.detail;ctx.lineWidth=.7*u;ctx.beginPath();ctx.ellipse(-3*u,-2*u,4*u,1.5*u,-.35,0,Math.PI*2);ctx.ellipse(3*u,-2*u,4*u,1.5*u,.35,0,Math.PI*2);ctx.stroke()}
    }
    ctx.restore()
  }
  ctx.restore()

  ctx.save()
  const groundY=bottom-10*u
  ctx.globalAlpha=mode==='day'?0.34:0.26
  ctx.strokeStyle=colors.shadow
  ctx.lineWidth=1.1*u
  ctx.lineCap='round'
  for(let i=0;i<7;i++){
    const gx=(0.08+i*0.13)*width
    ctx.beginPath()
    ctx.moveTo(gx,groundY+Math.sin(i*2.4)*2*u)
    ctx.quadraticCurveTo(gx+8*u,groundY-5*u,gx+17*u,groundY+Math.cos(i)*2*u)
    ctx.stroke()
  }
  if(season==='winter'){
    ctx.fillStyle=colors.highlight
    ctx.globalAlpha=0.25
    ctx.beginPath();ctx.ellipse(width*.18,groundY+3*u,width*.16,8*u,0,0,Math.PI*2);ctx.fill()
  }else if(season==='autumn'){
    ctx.fillStyle=colors.detail
    ctx.globalAlpha=0.42
    for(let i=0;i<7;i++){const gx=width*(.12+i*.12);ctx.save();ctx.translate(gx,groundY+3*u);ctx.rotate(i*.7);ctx.scale(.34*u,.34*u);ctx.fill(autumnLeaf);ctx.restore()}
  }else if(season==='spring'){
    ctx.fillStyle=colors.detail
    ctx.globalAlpha=0.34
    for(let i=0;i<5;i++){const gx=width*(.1+i*.17);ctx.beginPath();ctx.arc(gx,groundY+2*u,2.5*u,0,Math.PI*2);ctx.fill()}
  }
  ctx.restore()
}

function drawSeasonFloorDetails(ctx:CanvasRenderingContext2D,width:number,top:number,bottom:number,u:number,mode:'day'|'night',season:SiameseSeason){
  if(season==='summer')return
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  const height=Math.max(0,bottom-top)
  ctx.save()
  for(const seed of MOON_DUST_SEEDS){
    const x=width-26*u-(seed.nx-0.46)*Math.min(width*0.7,700*u)
    const y=top+height*(0.46+seed.ny*0.73)
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(seed.phase)
    ctx.scale(u,u)
    ctx.globalAlpha=seed.warm?0.66:0.48
    if(season==='winter'){
      ctx.fillStyle=colors.highlight
      ctx.beginPath()
      ctx.ellipse(0,0,seed.r*1.15,0.72,0,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.scale(seed.r*0.46,seed.r*0.46)
      ctx.fillStyle=colors.shadow
      ctx.beginPath()
      ctx.ellipse(0,2,season==='spring'?5.4:9,2.1,0,0,Math.PI*2)
      ctx.fill()
      ctx.fillStyle=colors.detail
      ctx.fill(season==='spring'?springPetal:autumnLeaf)
      if(season==='autumn'){
        ctx.strokeStyle=colors.highlight
        ctx.lineWidth=0.8
        ctx.stroke(autumnVein)
      }
    }
    ctx.restore()
  }
  ctx.restore()
}

// The off-screen light source casts pane-shaped light onto the floor plane.
function drawWindowLightProjection(
  ctx:CanvasRenderingContext2D,
  width:number,
  topbarBottom:number,
  footerTop:number,
  time:number,
  u:number,
  mode:'day'|'night',
  season:SiameseSeason,
){
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  const strength=mode==='day'?1:0.73
  const playTop=Math.max(0,topbarBottom)
  const playH=Math.max(180,footerTop-playTop)
  const projW=Math.min(width*0.47,535*u)
  const projH=Math.min(playH*0.58,370*u)
  const originX=width-16*u
  const originY=playTop+14*u
  const sway=Math.sin(time*0.32)*3.5*u
  // Passing outdoor cloud softens the window light gently over time
  const cloudCycle=0.5+0.5*Math.sin(time*0.18+0.7)
  const lightIntensity=mode==='day'?(0.84+0.16*cloudCycle):(0.82+0.18*cloudCycle)

  // Map normalized window coordinates (sx in [0..1] going down-left, sy in [0..1] going down-right/down) onto oblique floor parallelogram
  const mapPt=(sx:number,sy:number):[number,number]=>[
    originX-sx*projW-sy*projH*0.34+sway*sx*0.45,
    originY+sx*projW*0.30+sy*projH*0.86,
  ]

  const traceQuad=(x0:number,y0:number,x1:number,y1:number)=>{
    const p0=mapPt(x0,y0)
    const p1=mapPt(x1,y0)
    const p2=mapPt(x1,y1)
    const p3=mapPt(x0,y1)
    ctx.beginPath()
    ctx.moveTo(p0[0],p0[1])
    ctx.lineTo(p1[0],p1[1])
    ctx.lineTo(p2[0],p2[1])
    ctx.lineTo(p3[0],p3[1])
    ctx.closePath()
  }

  ctx.save()
  // 1) Broad feathery ambient bounce wash pooling softly across the upper-right floor plane
  const washCenter=mapPt(0.45,0.42)
  const washRadius=Math.max(projW,projH)*0.96
  const wash=ctx.createRadialGradient(washCenter[0],washCenter[1],washRadius*0.05,washCenter[0],washCenter[1],washRadius)
  wash.addColorStop(0,'rgba('+colors.wash+','+0.24*lightIntensity*strength+')')
  wash.addColorStop(0.53,'rgba('+colors.wash+','+0.09*lightIntensity*strength+')')
  wash.addColorStop(1,'rgba('+colors.wash+',0)')
  ctx.fillStyle=wash
  ctx.beginPath()
  ctx.arc(washCenter[0],washCenter[1],washRadius,0,Math.PI*2)
  ctx.fill()

  // 2) Oblique 2x2 window-pane light projection with soft outer halo + crisp-yet-gentle pane falloff
  const srcPt=mapPt(0,0)
  const farPt=mapPt(1.04,1.02)
  const paneGrad=ctx.createLinearGradient(srcPt[0],srcPt[1],farPt[0],farPt[1])
  paneGrad.addColorStop(0,'rgba('+colors.light+','+0.37*lightIntensity*strength+')')
  paneGrad.addColorStop(0.48,'rgba('+colors.wash+','+0.23*lightIntensity*strength+')')
  paneGrad.addColorStop(1,'rgba('+colors.light+',0.012)')

  const panes:[number,number,number,number][]=[
    [0.04,0.04,0.45,0.45],
    [0.52,0.04,0.94,0.45],
    [0.04,0.52,0.45,0.94],
    [0.52,0.52,0.94,0.94],
  ]

  // Soft outer feathered bloom for each pane
  ctx.save()
  ctx.globalAlpha=0.45
  ctx.fillStyle=paneGrad
  for(const [x0,y0,x1,y1] of panes){
    traceQuad(x0-0.025,y0-0.025,x1+0.025,y1+0.025)
    ctx.fill()
  }
  ctx.restore()

  // Main soft window-pane light quads
  ctx.fillStyle=paneGrad
  for(const [x0,y0,x1,y1] of panes){
    traceQuad(x0,y0,x1,y1)
    ctx.fill()
  }

  // 3) Subtle breeze-swaying botanical leaf-shadow & slow passing outdoor cloud-shadow across the light patch
  ctx.save()
  traceQuad(0.02,0.02,0.96,0.96)
  ctx.clip()

  // Slow passing cloud shadow gliding gently across the projected window light
  const cloudShift=((time*0.035)%1.8)-0.4
  const cPt=mapPt(cloudShift,0.48)
  const cloudR=projW*0.44
  const cloudGrad=ctx.createRadialGradient(cPt[0],cPt[1],cloudR*0.08,cPt[0],cPt[1],cloudR)
  if(mode==='day'){
    cloudGrad.addColorStop(0,'rgba(154, 134, 120, 0.075)')
    cloudGrad.addColorStop(0.6,'rgba(154, 134, 120, 0.032)')
    cloudGrad.addColorStop(1,'rgba(154, 134, 120, 0)')
  }else{
    cloudGrad.addColorStop(0,'rgba(8, 12, 26, 0.26)')
    cloudGrad.addColorStop(0.6,'rgba(8, 12, 26, 0.11)')
    cloudGrad.addColorStop(1,'rgba(8, 12, 26, 0)')
  }
  ctx.fillStyle=cloudGrad
  ctx.beginPath()
  ctx.ellipse(cPt[0],cPt[1],cloudR*1.15,cloudR*0.62,-0.32,0,Math.PI*2)
  ctx.fill()

  // Gentle swaying outdoor leaf silhouettes cast onto the upper-right edge of the light patch
  const leafSway=Math.sin(time*0.68)*0.07
  const branchPt=mapPt(0.14,0.16)
  ctx.save()
  ctx.translate(branchPt[0],branchPt[1])
  ctx.rotate(-0.42+leafSway)
  ctx.globalAlpha=mode==='day'?0.13:0.27
  ctx.fillStyle=colors.shadow
  ctx.strokeStyle=colors.shadow
  ctx.lineWidth=(season==='summer'?3.8:2)*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(15*u,-16*u)
  ctx.quadraticCurveTo(-32*u,2*u,-83*u,41*u)
  ctx.moveTo(-42*u,16*u)
  ctx.quadraticCurveTo(-56*u,8*u,-64*u,7*u)
  ctx.stroke()
  const leafSpecs:[number,number,number,number,number][]=[
    [-26*u,12*u,24*u,9*u,-0.35],
    [-58*u,26*u,21*u,8*u,0.22],
    [-42*u,46*u,19*u,7.5*u,-0.55],
    [-84*u,38*u,17*u,6.8*u,0.15],
  ]
  for(const [lx,ly,lrx,lry,lrot] of leafSpecs){
    if(season==='winter')break
    if(season==='autumn'&&lrx===24*u)continue
    ctx.beginPath()
    if(season==='spring'){
      for(let i=0;i<5;i++){
        const angle=i*Math.PI*0.4
        const x=lx+Math.cos(angle)*4*u
        const y=ly+Math.sin(angle)*3*u
        ctx.moveTo(x+3.2*u,y)
        ctx.ellipse(x,y,3.2*u,2.5*u,0,0,Math.PI*2)
      }
    }else{
      ctx.ellipse(lx,ly,lrx,lry,lrot,0,Math.PI*2)
    }
    ctx.fill()
  }
  ctx.restore()
  ctx.restore()
  ctx.restore()
}

export function drawNightSkyBackdrop(
  ctx:CanvasRenderingContext2D,
  width:number,
  height:number,
  topbarBottom:number,
  footerTop:number,
  time:number,
  u:number,
  palette:SiameseCanvasPalette,
  season:SiameseSeason,
){
  const playTop=Math.max(0,topbarBottom)
  const playH=Math.max(160,footerTop-playTop)

  drawSeasonAtmosphere(ctx,width,height,'night',season)
  drawSeasonTreeAndParticles(ctx,width,topbarBottom,footerTop,u,'night',season,time)

  // 1) Oblique cool moonlight streaming through an off-screen upper-right window onto the 2D floor plane
  drawWindowLightProjection(ctx,width,topbarBottom,footerTop,time,u,'night',season)
  drawSeasonFloorDetails(ctx,width,topbarBottom,footerTop,u,'night',season)

  // 2) Cozy warm bedside night-light halo gently breathing in the bottom-right sleeping corner
  ctx.save()
  const lampX=Math.max(140,width-136*u)
  const lampY=Math.min(height-24,footerTop-36*u)
  const lampPulse=0.90+0.10*Math.sin(time*0.85)
  const lampR=168*u*lampPulse
  const lampGrad=ctx.createRadialGradient(lampX,lampY,6*u,lampX,lampY,lampR)
  lampGrad.addColorStop(0,'rgba(255, 214, 150, 0.115)')
  lampGrad.addColorStop(0.48,'rgba(248, 198, 134, 0.042)')
  lampGrad.addColorStop(1,'rgba(248, 198, 134, 0)')
  ctx.fillStyle=lampGrad
  ctx.beginPath()
  ctx.arc(lampX,lampY,lampR,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // 3) Subtle floating dust motes catching cool moonlight inside the upper-right light patch
  ctx.save()
  for(const st of MOON_DUST_SEEDS){
    const sx=st.nx*width+Math.sin(time*0.35+st.phase)*8*u
    const sy=playTop+st.ny*playH+Math.cos(time*0.28+st.phase)*6*u
    const twinkle=0.14+0.42*(0.5+0.5*Math.sin(time*st.speed+st.phase))
    ctx.globalAlpha=twinkle
    ctx.fillStyle=siameseSeasonPalettes.dark[season].highlight
    ctx.beginPath()
    ctx.arc(sx,sy,st.r*u,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()

  if(season!=='summer')return
  // Ambient fireflies drift through the summer light.
  ctx.save()
  for(let i=0;i<5;i++){
    const fx=(0.55+i*0.095)*width+Math.sin(time*(0.42+i*0.10)+i*2.1)*28*u
    const fy=playTop+playH*(0.24+(i%3)*0.27)+Math.cos(time*(0.58+i*0.09)+i*1.4)*18*u
    const glow=0.20+0.46*(0.5+0.5*Math.sin(time*(1.5+i*0.32)+i*1.8))
    ctx.globalAlpha=glow
    const fr=9.5*u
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
  season:SiameseSeason,
){
  const playTop=Math.max(0,topbarBottom)
  const playH=Math.max(160,Math.min(height-24,footerTop)-playTop)

  drawSeasonAtmosphere(ctx,width,height,'day',season)
  drawSeasonTreeAndParticles(ctx,width,topbarBottom,footerTop,u,'day',season,time)

  // 1) Warm morning/afternoon sunlight streaming through an off-screen upper-right window onto the 2D plane
  drawWindowLightProjection(ctx,width,topbarBottom,footerTop,time,u,'day',season)
  drawSeasonFloorDetails(ctx,width,topbarBottom,footerTop,u,'day',season)

  // 2) Gentle sunlit dust motes & pastel blossom petals drifting lazily across the sunlit planar mat
  ctx.save()
  for(let i=0;i<7;i++){
    const mx=(0.22+i*0.115)*width+Math.sin(time*(0.38+i*0.08)+i*1.9)*28*u
    const my=playTop+24*u+((time*(6.5+i*1.2)+i*88)%Math.max(120,playH-40*u))
    const alpha=0.20+0.34*(0.5+0.5*Math.sin(time*(1.15+i*0.26)+i))
    ctx.globalAlpha=alpha
    if(season!=='spring'||i%3!==1){
      const mr=6.5*u
      const mg=ctx.createRadialGradient(mx,my,0.6*u,mx,my,mr)
      mg.addColorStop(0,siameseSeasonPalettes.light[season].highlight)
      mg.addColorStop(1,'rgba(255, 228, 160, 0)')
      ctx.fillStyle=mg
      ctx.beginPath()
      ctx.arc(mx,my,mr,0,Math.PI*2)
      ctx.fill()
      ctx.fillStyle='#fffaf0'
      ctx.beginPath()
      ctx.arc(mx,my,1.4*u,0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.save()
      ctx.translate(mx,my)
      ctx.rotate(time*0.45+i*1.1)
      ctx.fillStyle=palette.mouthFill
      ctx.beginPath()
      ctx.ellipse(0,0,3.6*u,2.0*u,0,0,Math.PI*2)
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

export interface CarrierRenderState{
  x:number
  y:number
  shake:number
  doorOpen:number
  highlighted:boolean
  occupied:boolean
  dropReady:boolean
}

// Back shell, cozy cushion & top handle of the hand-drawn space-capsule cat carrier
export function drawCarrierBack(
  ctx:CanvasRenderingContext2D,
  carrier:CarrierRenderState,
  u:number,
  palette:SiameseCanvasPalette,
){
  const w=116*u
  const h=88*u
  const r=30*u
  const portY=-44*u
  const portR=33.5*u
  const tilt=carrier.shake*0.022
  const strokeCol=(carrier.highlighted||carrier.dropReady)?palette.bowlHoverOutline:palette.outline

  ctx.save()
  ctx.translate(carrier.x,carrier.y)

  // Ground contact shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(0,3.5*u,w*0.54,7.4*u,0,0,Math.PI*2)
  ctx.fill()

  ctx.rotate(tilt)

  // Top rounded carry handle
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=3.6*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.beginPath()
  ctx.moveTo(-20*u,-h+2*u)
  ctx.bezierCurveTo(-19*u,-h-14*u,19*u,-h-14*u,20*u,-h+2*u)
  ctx.stroke()

  // Main rounded space-capsule shell
  ctx.beginPath()
  ctx.roundRect(-w*0.5,-h,w,h,r)
  ctx.fillStyle=palette.carrierShell
  ctx.fill()

  // Soft interior crescent shade
  ctx.save()
  ctx.clip()
  ctx.fillStyle=palette.carrierShade
  ctx.beginPath()
  ctx.ellipse(w*0.28,-h*0.28,w*0.44,h*0.52,-0.15,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // Recessed dark cozy circular cabin interior behind the cat
  ctx.beginPath()
  ctx.arc(0,portY,portR+1.5*u,0,Math.PI*2)
  ctx.fillStyle=palette.carrierInterior
  ctx.fill()

  // Soft pastel pillow cushion at the bottom of the cabin
  ctx.save()
  ctx.beginPath()
  ctx.arc(0,portY,portR+0.5*u,0,Math.PI*2)
  ctx.clip()
  ctx.fillStyle=palette.carrierCushion
  ctx.beginPath()
  ctx.ellipse(0,portY+portR*0.76,portR*0.92,portR*0.42,0,0,Math.PI*2)
  ctx.fill()
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.6*u
  ctx.beginPath()
  ctx.arc(0,portY+portR*0.78,portR*0.86,Math.PI*1.18,Math.PI*1.82)
  ctx.stroke()
  ctx.restore()

  ctx.restore()
}

// Front mask rim, transparent space-bubble dome hatch, vent holes & latch drawn IN FRONT of the caged cat
export function drawCarrierFront(
  ctx:CanvasRenderingContext2D,
  carrier:CarrierRenderState,
  u:number,
  palette:SiameseCanvasPalette,
){
  const w=116*u
  const h=88*u
  const r=30*u
  const portY=-44*u
  const portR=33.5*u
  const tilt=carrier.shake*0.022
  const activeHover=carrier.highlighted||carrier.dropReady
  const strokeCol=activeHover?palette.bowlHoverOutline:palette.outline

  ctx.save()
  ctx.translate(carrier.x,carrier.y)
  ctx.rotate(tilt)

  // Front shell ring with circular porthole cut out (keeps caged cat cleanly framed inside!)
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(-w*0.5,-h,w,h,r)
  ctx.moveTo(portR,portY)
  ctx.arc(0,portY,portR,0,Math.PI*2,true)
  ctx.fillStyle=palette.carrierShell
  ctx.fill('evenodd')
  ctx.restore()

  // Subtle right-side shell shading on front frame
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(-w*0.5,-h,w,h,r)
  ctx.moveTo(portR,portY)
  ctx.arc(0,portY,portR,0,Math.PI*2,true)
  ctx.clip('evenodd')
  ctx.fillStyle=palette.carrierShade
  ctx.beginPath()
  ctx.ellipse(w*0.30,-h*0.26,w*0.42,h*0.50,-0.15,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // Hover / drop-target soft outer aura matching the food bowl highlight language
  if(activeHover){
    ctx.strokeStyle=carrier.dropReady?palette.rippleRing:palette.bowlHoverTint
    ctx.lineWidth=(carrier.dropReady?5.2:4.6)*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.roundRect(-w*0.5,-h,w,h,r)
    ctx.stroke()
  }

  // Cozy broken hand-drawn capsule outline
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=2.6*u
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.beginPath()
  ctx.roundRect(-w*0.5,-h,w,h,r)
  ctx.stroke()

  // Subtle double-ring porthole collar trim
  ctx.strokeStyle=palette.carrierRim
  ctx.lineWidth=4.2*u
  ctx.beginPath()
  ctx.arc(0,portY,portR+1.6*u,0,Math.PI*2)
  ctx.stroke()
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=2.3*u
  ctx.beginPath()
  ctx.arc(0,portY,portR+3.4*u,0.18,Math.PI*1.90)
  ctx.stroke()

  // Cute round ventilation holes on left & right shell sides
  ctx.fillStyle=palette.carrierInterior
  for(const side of [-1,1]){
    for(let i=0;i<3;i++){
      const vx=side*(w*0.40)
      const vy=-h*0.70+i*10.5*u
      ctx.beginPath()
      ctx.arc(vx,vy,2.5*u,0,Math.PI*2)
      ctx.fill()
    }
  }

  // Translucent glossy acrylic space-bubble hatch (swings open on left hinge when doorOpen > 0!)
  const openAmt=Math.min(1,Math.max(0,carrier.doorOpen))
  ctx.save()
  ctx.translate(-portR,portY)
  const scaleX=1-openAmt*0.76
  ctx.scale(scaleX,1)
  ctx.translate(portR,0)

  // Translucent bubble glass dome fill
  const domeGrad=ctx.createRadialGradient(-portR*0.28,-portR*0.30,portR*0.08,0,0,portR)
  domeGrad.addColorStop(0,'rgba(255, 255, 255, 0.28)')
  domeGrad.addColorStop(0.55,palette.carrierDome)
  domeGrad.addColorStop(1,'rgba(160, 190, 235, 0.14)')
  ctx.fillStyle=domeGrad
  ctx.beginPath()
  ctx.arc(0,0,portR-0.6*u,0,Math.PI*2)
  ctx.fill()

  // Crisp glossy curved bubble specular highlight on upper-left of acrylic dome
  ctx.strokeStyle=palette.bubbleShine
  ctx.lineWidth=3.0*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.arc(0,0,portR*0.74,Math.PI*1.08,Math.PI*1.44)
  ctx.stroke()
  ctx.fillStyle=palette.bubbleShine
  ctx.beginPath()
  ctx.arc(-portR*0.32,portR*0.58,2.1*u,0,Math.PI*2)
  ctx.fill()

  // Dome door inner rim stroke
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=2.0*u
  ctx.beginPath()
  ctx.arc(0,0,portR-0.8*u,0.08,Math.PI*1.92)
  ctx.stroke()

  // Cute round space-latch button on the right edge of the dome door
  ctx.fillStyle=palette.carrierLatch
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=1.7*u
  ctx.beginPath()
  ctx.roundRect(portR-5.5*u,-5.2*u,9.5*u,10.4*u,4.2*u)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // Tiny paw-print emblem near bottom-right corner
  ctx.fillStyle=palette.carrierLatch
  ctx.globalAlpha=0.58
  ctx.beginPath()
  ctx.arc(w*0.38,-14*u,2.4*u,0,Math.PI*2)
  ctx.arc(w*0.38-3.0*u,-17.5*u,1.1*u,0,Math.PI*2)
  ctx.arc(w*0.38,-18.6*u,1.1*u,0,Math.PI*2)
  ctx.arc(w*0.38+3.0*u,-17.5*u,1.1*u,0,Math.PI*2)
  ctx.fill()

  ctx.restore()
}

const moonBellPaths={
  collar:new Path2D('M -17 -3 Q -10 -0.1 -2 0.2 Q 7 1.4 17 -3'),
  stitch:new Path2D('M -16 -4 Q -8 -1.6 -2 -1 Q 6 0.5 15 -3.4'),
  clasp:new Path2D('M -3 -1.6 Q 0 -2.5 3 -1.6 L 2.5 2.7 Q 0 4.2 -2.5 2.7 Z'),
  loop:new Path2D('M 0 3 C -2.1 3 -2.1 6 0 6.3 C 2 6 2 3 0 3 Z'),
  shell:new Path2D('M -6.5 8.4 C -3.9 6.2 -0.5 6 2.3 6.4 C 6.8 7.2 9 10.3 8.7 14.3 C 8.6 19.1 5.2 21.1 1.1 21.5 C -3.5 21.9 -8.1 18.7 -8.3 14.4 C -8.45 12 -7.7 9.6 -6.5 8.4 Z'),
  shade:new Path2D('M -7.8 14.7 Q -4.2 17.3 0.8 17.1 Q 5.9 17.1 8.3 13.8 C 8.4 18.1 5.1 20.5 1.2 20.9 C -2.6 21.2 -6.7 19.2 -7.8 14.7 Z'),
  shine:new Path2D('M -5.65 11.8 Q -4.1 8.7 -1 8.9'),
  seam:new Path2D('M -7.7 13.5 Q 0.1 16.4 8.0 12.9'),
  slit:new Path2D('M -3.4 17.5 L 3.4 17.3'),
  opening:new Path2D('M -2.1 17.45 C -2.1 15.5 2.1 15.4 2.05 17.35 C 1.95 19.3 -2 19.4 -2.1 17.45 Z'),
}

export function drawMoonBell(ctx:CanvasRenderingContext2D,u:number,palette:SiameseCanvasPalette,swing=0){
  const {collar,stitch,clasp,loop,shell,shade,shine,seam,slit,opening}=moonBellPaths
  ctx.save()
  ctx.scale(u,u)
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.strokeStyle=palette.bellOutline
  ctx.lineWidth=6.2
  ctx.stroke(collar)
  ctx.strokeStyle=palette.bellCollar
  ctx.lineWidth=4.1
  ctx.stroke(collar)
  ctx.strokeStyle=palette.bellCollarHighlight
  ctx.lineWidth=0.65
  ctx.stroke(stitch)
  ctx.fillStyle=palette.bellGold
  ctx.fill(clasp)
  ctx.strokeStyle=palette.bellOutline
  ctx.lineWidth=1.1
  ctx.stroke(clasp)

  ctx.translate(0,3.5)
  ctx.rotate(swing)
  ctx.translate(0,-3.5)
  ctx.lineWidth=1.6
  ctx.stroke(loop)
  ctx.strokeStyle=palette.bellGold
  ctx.lineWidth=0.7
  ctx.stroke(loop)
  ctx.fill(shell)
  ctx.fillStyle=palette.bellShade
  ctx.fill(shade)
  ctx.strokeStyle=palette.bellHighlight
  ctx.lineWidth=1.35
  ctx.stroke(shine)
  ctx.strokeStyle=palette.bellOutline
  ctx.lineWidth=1.55
  ctx.stroke(shell)
  ctx.lineWidth=1
  ctx.stroke(seam)
  ctx.stroke(slit)
  ctx.fillStyle=palette.bellOutline
  ctx.fill(opening)
  ctx.restore()
}

export type PerchedItemKind=
  |'fish'
  |'treat'
  |'wand'
  |'catnip'
  |'bellball'
  |'hat-beret'
  |'hat-crown'
  |'face-glasses'
  |'neck-bow'
  |'neck-scarf'
  |'neck-moon-bell'

export interface ControlItemDrawState{
  kind:PerchedItemKind
  x:number
  y:number
  alpha:number
  hovered:boolean
  held:boolean
  progress:number
  swingAngle:number
}

export function getWandFeatherOffset(swingAngle:number,u:number){
  const tipX=-26*u
  const tipY=-18*u
  const fx=tipX+Math.sin(swingAngle)*36*u
  const fy=tipY+Math.cos(swingAngle)*44*u
  return{fx,fy,tipX,tipY}
}

export function drawControlItem(
  ctx:CanvasRenderingContext2D,
  item:ControlItemDrawState,
  u:number,
  time:number,
  palette:SiameseCanvasPalette,
){
  if(item.alpha<=0.02)return
  const lift=item.hovered&&!item.held?-3.5*u:0
  const wiggle=item.hovered&&!item.held?Math.sin(time*9.5)*0.11:Math.sin(time*2.2+item.x*0.03)*0.035
  const scale=item.held?1.08:(item.hovered?1.12:0.96)
  const strokeCol=item.hovered?palette.bowlHoverOutline:palette.outline

  ctx.save()
  ctx.globalAlpha*=item.alpha
  ctx.translate(item.x,item.y+lift)

  // Soft hover aura or perch shadow
  if(item.hovered&&!item.held){
    const aura=ctx.createRadialGradient(0,0,2*u,0,0,24*u)
    aura.addColorStop(0,palette.bowlHoverTint)
    aura.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=aura
    ctx.beginPath()
    ctx.arc(0,0,24*u,0,Math.PI*2)
    ctx.fill()
  }else if(!item.held){
    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(0,9*u,14*u,3.4*u,0,0,Math.PI*2)
    ctx.fill()
  }

  ctx.scale(scale,scale)

  if(item.kind==='fish'){
    ctx.rotate(-0.16+wiggle+(item.held?item.swingAngle*0.45:0))
    // Tail fin
    ctx.beginPath()
    ctx.moveTo(11*u,0)
    ctx.lineTo(19*u,-7*u)
    ctx.quadraticCurveTo(16.5*u,0,19*u,7*u)
    ctx.closePath()
    ctx.fillStyle=palette.fishShade
    ctx.fill()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.0*u
    ctx.lineJoin='round'
    ctx.stroke()

    // Plump dried fish body
    ctx.beginPath()
    ctx.ellipse(-2*u,0,14*u,7.4*u,0,0,Math.PI*2)
    ctx.fillStyle=palette.fishFill
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.fillStyle=palette.fishShade
    ctx.beginPath()
    ctx.ellipse(-2*u,4.6*u,14*u,4.8*u,0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.1*u
    ctx.stroke()

    // Eye & tiny gill/rib strokes
    ctx.fillStyle=strokeCol
    ctx.beginPath()
    ctx.arc(-9.5*u,-1.4*u,1.5*u,0,Math.PI*2)
    ctx.fill()
    ctx.lineWidth=1.4*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(-4*u,-3.8*u)
    ctx.quadraticCurveTo(-2.5*u,0,-4*u,3.8*u)
    ctx.moveTo(1.5*u,-3.2*u)
    ctx.quadraticCurveTo(2.8*u,0,1.5*u,3.2*u)
    ctx.stroke()
  }else if(item.kind==='treat'){
    // Cozy torn-top cat treat squeeze tube (visibly flattens from bottom up as progress drops!)
    const prog=Math.min(1,Math.max(0.08,item.progress))
    ctx.rotate((item.held?-0.48:-0.26)+wiggle+(item.held?item.swingAngle*0.35:0))
    const tw=14.5*u
    const fullH=32*u
    const activeH=fullH*(0.36+0.64*prog)
    const topY=-16*u

    // Creamy puree dollop emerging from torn top when held or full
    if(prog>0.12){
      ctx.fillStyle=palette.treatPuree
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.7*u
      ctx.beginPath()
      ctx.ellipse(0,topY-3.2*u,4.8*u,4.2*u,0,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }

    // Rolled/crimped empty bottom tail as cat licks it down
    if(prog<0.95){
      const crimpH=fullH-activeH
      ctx.fillStyle=palette.treatTubeStripe
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.6*u
      ctx.beginPath()
      ctx.roundRect(-tw*0.44,topY+activeH-2*u,tw*0.88,Math.max(4*u,crimpH*0.55),2.5*u)
      ctx.fill()
      ctx.stroke()
    }

    // Main plump treat packet body
    ctx.fillStyle=palette.treatTubeFill
    ctx.beginPath()
    ctx.roundRect(-tw*0.5,topY,tw,activeH,4.2*u)
    ctx.fill()

    // Pastel accent band & tiny heart emblem
    ctx.save()
    ctx.clip()
    ctx.fillStyle=palette.treatTubeStripe
    ctx.fillRect(-tw*0.5,topY+activeH*0.30,tw,activeH*0.36)
    ctx.restore()

    // Torn-top crimp zig + outer hand-drawn outline
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.0*u
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.roundRect(-tw*0.5,topY,tw,activeH,4.2*u)
    ctx.stroke()

    ctx.fillStyle=palette.heartFill
    ctx.beginPath()
    ctx.arc(0,topY+activeH*0.48,2.5*u,0,Math.PI*2)
    ctx.fill()
  }else if(item.kind==='wand'){
    if(!item.held){
      // Compact perched teaser wand tucked neatly on the control corner
      ctx.rotate(wiggle)
      ctx.strokeStyle=palette.wandStick
      ctx.lineWidth=3.6*u
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.moveTo(14*u,10*u)
      ctx.lineTo(-10*u,-12*u)
      ctx.stroke()
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.5*u
      ctx.stroke()

      // Short curled string + golden bell + pastel feather
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.3*u
      ctx.beginPath()
      ctx.moveTo(-10*u,-12*u)
      ctx.quadraticCurveTo(-17*u,-2*u,-12*u,6*u)
      ctx.stroke()

      ctx.fillStyle=palette.wandFeather
      ctx.beginPath()
      ctx.ellipse(-10*u,10*u,7.5*u,4.0*u,0.45,0,Math.PI*2)
      ctx.fill()
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.6*u
      ctx.stroke()

      ctx.fillStyle=palette.bellGold
      ctx.beginPath()
      ctx.arc(-12*u,5.5*u,3.4*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }else{
      // Full interactive handheld teaser wand with live pendulum string & twin feathers!
      const {fx,fy,tipX,tipY}=getWandFeatherOffset(item.swingAngle,u)
      // Wooden wand stick extending up-left from user's hand at (0, 0)
      ctx.strokeStyle=palette.wandStick
      ctx.lineWidth=4.2*u
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.moveTo(12*u,8*u)
      ctx.lineTo(tipX,tipY)
      ctx.stroke()
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.6*u
      ctx.stroke()

      // Flexible curved string
      const ctrlX=(tipX+fx)*0.5+Math.sin(item.swingAngle)*10*u
      const ctrlY=(tipY+fy)*0.5+6*u
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.5*u
      ctx.beginPath()
      ctx.moveTo(tipX,tipY)
      ctx.quadraticCurveTo(ctrlX,ctrlY,fx,fy)
      ctx.stroke()

      // Twin fluffy feathers + golden bell at the dangling tip
      ctx.save()
      ctx.translate(fx,fy)
      ctx.rotate(-item.swingAngle*0.75)
      ctx.fillStyle=palette.butterflyWing
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.7*u
      ctx.beginPath()
      ctx.ellipse(-4*u,9*u,5.2*u,10.5*u,0.28,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle=palette.wandFeather
      ctx.beginPath()
      ctx.ellipse(4*u,10*u,5.4*u,11.2*u,-0.22,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle=palette.bellGold
      ctx.beginPath()
      ctx.arc(0,0,4.2*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }else if(item.kind==='catnip'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.4:0))
    // Slender stem
    ctx.strokeStyle=palette.catnipVein
    ctx.lineWidth=2.1*u
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(0,11*u)
    ctx.quadraticCurveTo(1*u,2*u,-1*u,-6*u)
    ctx.stroke()

    // Two plump minty catnip leaves
    const drawMiniLeaf=(lx:number,ly:number,rot:number,sz:number)=>{
      ctx.save()
      ctx.translate(lx,ly)
      ctx.rotate(rot)
      ctx.beginPath()
      ctx.moveTo(0,sz)
      ctx.bezierCurveTo(-sz*0.95,sz*0.2,-sz*0.85,-sz*0.8,0,-sz)
      ctx.bezierCurveTo(sz*0.85,-sz*0.8,sz*0.95,sz*0.2,0,sz)
      ctx.closePath()
      ctx.fillStyle=palette.catnipFill
      ctx.fill()
      ctx.strokeStyle=strokeCol
      ctx.lineWidth=1.8*u
      ctx.stroke()
      ctx.strokeStyle=palette.catnipVein
      ctx.lineWidth=1.3*u
      ctx.beginPath()
      ctx.moveTo(0,sz*0.65)
      ctx.lineTo(0,-sz*0.55)
      ctx.stroke()
      ctx.restore()
    }
    drawMiniLeaf(-6.5*u,-2*u,-0.55,9.5*u)
    drawMiniLeaf(6.5*u,-3.5*u,0.52,10.5*u)

    // Subtle aroma sparkle dot
    const pulse=0.45+0.55*Math.sin(time*3.2)
    ctx.globalAlpha*=pulse
    ctx.fillStyle=palette.sparkle
    ctx.beginPath()
    ctx.arc(0,-13*u,2.0*u,0,Math.PI*2)
    ctx.fill()
  }else if(item.kind==='bellball'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.6:0))
    const r=11.5*u
    ctx.beginPath()
    ctx.arc(0,1*u,r,0,Math.PI*2)
    ctx.fillStyle=palette.yarnFill
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.fillStyle=palette.yarnShade
    ctx.beginPath()
    ctx.arc(r*0.35,r*0.38,r*0.82,0,Math.PI*2)
    ctx.fill()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=1.5*u
    ctx.beginPath()
    ctx.arc(-r*0.3,0,r*0.82,-0.8,1.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(r*0.3,0,r*0.82,1.6,3.9)
    ctx.stroke()
    ctx.restore()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.1*u
    ctx.beginPath()
    ctx.arc(0,1*u,r,0.2,Math.PI*1.88)
    ctx.stroke()

    // Golden jingle bell perched on top of the yarn ball
    ctx.fillStyle=palette.bellGold
    ctx.beginPath()
    ctx.arc(0,-r+1.5*u,4.2*u,0,Math.PI*2)
    ctx.fill()
    ctx.lineWidth=1.6*u
    ctx.stroke()
    ctx.fillStyle=strokeCol
    ctx.beginPath()
    ctx.arc(0,-r+2.2*u,1.1*u,0,Math.PI*2)
    ctx.fill()
  }else if(item.kind==='hat-beret'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.75:-0.08))
    const traceBeret=()=>{
      ctx.beginPath()
      ctx.moveTo(-12*u,3*u)
      ctx.bezierCurveTo(-18*u,-1*u,-16*u,-10*u,-5*u,-12.5*u)
      ctx.bezierCurveTo(6*u,-15*u,17*u,-10.5*u,16.5*u,-2*u)
      ctx.bezierCurveTo(16*u,2.5*u,11*u,4.2*u,4.5*u,3.8*u)
      ctx.closePath()
    }
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.0*u
    ctx.beginPath()
    ctx.moveTo(0.8*u,-12.5*u)
    ctx.quadraticCurveTo(2.0*u,-16*u,4.2*u,-16.2*u)
    ctx.stroke()

    traceBeret()
    ctx.fillStyle=palette.yarnFill
    ctx.fill()
    ctx.save()
    traceBeret()
    ctx.clip()
    ctx.fillStyle=palette.yarnShade
    ctx.beginPath()
    ctx.ellipse(7.5*u,-0.5*u,11*u,7.5*u,-0.12,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
    traceBeret()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.1*u
    ctx.stroke()

    // Brim band & golden pin
    ctx.fillStyle=palette.yarnShade
    ctx.beginPath()
    ctx.roundRect(-10.5*u,2.4*u,21*u,3.2*u,1.6*u)
    ctx.fill()
    ctx.lineWidth=1.6*u
    ctx.stroke()
    ctx.fillStyle=palette.bellGold
    ctx.beginPath()
    ctx.arc(7.5*u,-3.5*u,2.2*u,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
  }else if(item.kind==='hat-crown'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.75:0.06))
    const traceCrown=()=>{
      ctx.beginPath()
      ctx.moveTo(-10.5*u,6.5*u)
      ctx.lineTo(-12.5*u,-5.5*u)
      ctx.lineTo(-4.8*u,-0.5*u)
      ctx.lineTo(0,-9.5*u)
      ctx.lineTo(4.8*u,-0.5*u)
      ctx.lineTo(12.5*u,-5.5*u)
      ctx.lineTo(10.5*u,6.5*u)
      ctx.quadraticCurveTo(0,8.5*u,-10.5*u,6.5*u)
      ctx.closePath()
    }
    traceCrown()
    ctx.fillStyle=palette.bellGold
    ctx.fill()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.0*u
    ctx.stroke()
    ctx.fillStyle=palette.bubbleShine
    ctx.lineWidth=1.3*u
    for(const [px,py] of [[-12.5*u,-6.2*u],[0,-10.2*u],[12.5*u,-6.2*u]] as [number,number][]){
      ctx.beginPath()
      ctx.arc(px,py,1.9*u,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.fillStyle=palette.treatTubeStripe
    ctx.beginPath()
    ctx.arc(0,2.2*u,2.3*u,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
  }else if(item.kind==='face-glasses'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.7:-0.08))
    const r=6.4*u
    ctx.fillStyle=palette.bubbleFill
    ctx.beginPath()
    ctx.arc(-8.6*u,0,r,0,Math.PI*2)
    ctx.arc(8.6*u,0,r,0,Math.PI*2)
    ctx.fill()
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=2.1*u
    ctx.beginPath()
    ctx.arc(-8.6*u,0,r,0,Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(8.6*u,0,r,0,Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-2.2*u,-0.4*u)
    ctx.quadraticCurveTo(0,-2.6*u,2.2*u,-0.4*u)
    ctx.stroke()
    ctx.strokeStyle=palette.bubbleShine
    ctx.lineWidth=1.6*u
    ctx.beginPath()
    ctx.arc(-8.6*u,0,r*0.6,Math.PI*1.1,Math.PI*1.45)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(8.6*u,0,r*0.6,Math.PI*1.1,Math.PI*1.45)
    ctx.stroke()
  }else if(item.kind==='neck-bow'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.8:0.06))
    ctx.fillStyle=palette.treatTubeStripe
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=1.9*u
    ctx.beginPath()
    ctx.ellipse(-7.5*u,-1*u,7.2*u,4.6*u,-0.25,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(7.5*u,-1*u,7.2*u,4.6*u,0.25,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0,-1*u,3.2*u,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle=palette.bellGold
    ctx.beginPath()
    ctx.arc(0,4.5*u,2.6*u,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
  }else if(item.kind==='neck-scarf'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.75:-0.05))
    ctx.fillStyle=palette.treatTubeStripe
    ctx.strokeStyle=strokeCol
    ctx.lineWidth=1.9*u
    ctx.beginPath()
    ctx.roundRect(1.5*u,-2*u,7.8*u,14.5*u,3.2*u)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(-12*u,-7*u,24*u,8.5*u,4.2*u)
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle=palette.bubbleShine
    ctx.lineWidth=1.7*u
    ctx.beginPath()
    ctx.moveTo(2.8*u,7.5*u)
    ctx.lineTo(8.0*u,7.5*u)
    ctx.stroke()
  }else if(item.kind==='neck-moon-bell'){
    ctx.rotate(wiggle+(item.held?item.swingAngle*0.65:0.05))
    ctx.translate(0,-5*u)
    drawMoonBell(ctx,0.8*u,palette,item.held?-item.swingAngle*0.35:0.05)
  }
  ctx.restore()
}

export interface SummonBellRenderState{
  x:number
  y:number
  branchStartX:number
  branchY:number
  active:boolean
  hovered:boolean
  ringAngle:number
}

// Narrative hand-drawn tree branch extending from the left edge of the sidebar with a hanging summon bell
export function drawSummonBell(
  ctx:CanvasRenderingContext2D,
  bell:SummonBellRenderState,
  u:number,
  time:number,
  palette:SiameseCanvasPalette,
){
  const strokeCol=bell.hovered?palette.bowlHoverOutline:palette.outline
  const breeze=Math.sin(time*1.55)*0.032
  const hoverWiggle=bell.hovered?Math.sin(time*7.8)*0.11:0
  const tilt=bell.ringAngle+breeze+hoverWiggle
  const leafSway=Math.sin(time*1.9)*0.06

  ctx.save()
  ctx.lineCap='round'
  ctx.lineJoin='round'

  // 1) Narrative hand-drawn wooden branch growing from the left edge of the sidebar
  const bx0=bell.branchStartX-2
  const by0=bell.branchY-5*u
  const kx=bell.x
  const ky=bell.branchY
  const tipX=kx+22*u
  const tipY=ky-3.5*u

  // Main tapered branch body (outer hand-drawn stroke + warm wood inner stroke)
  const traceMainBranch=()=>{
    ctx.beginPath()
    ctx.moveTo(bx0,by0)
    ctx.bezierCurveTo(
      bx0+(kx-bx0)*0.38,by0+7.5*u,
      kx-16*u,ky+2.5*u,
      kx,ky,
    )
    ctx.quadraticCurveTo(kx+12*u,ky-1.2*u,tipX,tipY)
  }
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=6.2*u
  traceMainBranch()
  ctx.stroke()

  ctx.strokeStyle=palette.wandStick
  ctx.lineWidth=3.2*u
  traceMainBranch()
  ctx.stroke()

  // Small upward secondary twig fork
  const forkX=bx0+(kx-bx0)*0.54
  const forkY=by0+4.2*u
  const forkTipX=forkX+15*u
  const forkTipY=forkY-13*u
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=3.8*u
  ctx.beginPath()
  ctx.moveTo(forkX,forkY)
  ctx.quadraticCurveTo(forkX+6*u,forkY-8*u,forkTipX,forkTipY)
  ctx.stroke()
  ctx.strokeStyle=palette.wandStick
  ctx.lineWidth=1.8*u
  ctx.stroke()

  // Helper for soft hand-drawn leaves on the branch
  const drawBranchLeaf=(lx:number,ly:number,rot:number,len:number)=>{
    ctx.save()
    ctx.translate(lx,ly)
    ctx.rotate(rot+leafSway)
    const traceLeaf=()=>{
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.quadraticCurveTo(len*0.42,-len*0.46,len,0)
      ctx.quadraticCurveTo(len*0.42,len*0.46,0,0)
      ctx.closePath()
    }
    traceLeaf()
    ctx.fillStyle=palette.catnipFill
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.6*u
    ctx.stroke()
    ctx.strokeStyle=palette.catnipVein
    ctx.lineWidth=1.15*u
    ctx.beginPath()
    ctx.moveTo(len*0.16,0)
    ctx.lineTo(len*0.76,0)
    ctx.stroke()
    ctx.restore()
  }
  drawBranchLeaf(forkTipX-1*u,forkTipY+1*u,-0.62,12.5*u)
  drawBranchLeaf(forkTipX-6*u,forkTipY+4.5*u,-2.05,9.8*u)
  drawBranchLeaf(tipX-2*u,tipY+0.5*u,-0.32,11.5*u)

  // Tiny twine wrap tied around the branch at the hanging knot
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=2.0*u
  ctx.beginPath()
  ctx.moveTo(kx-2.2*u,ky-3.2*u)
  ctx.lineTo(kx-1.4*u,ky+3.2*u)
  ctx.moveTo(kx+1.4*u,ky-3.2*u)
  ctx.lineTo(kx+2.2*u,ky+3.2*u)
  ctx.stroke()

  // 2) Hanging pendulum bell pivoting naturally from the branch knot (kx, ky)
  ctx.save()
  ctx.translate(kx,ky+1.5*u)
  ctx.rotate(tilt)

  // Soft warm hover glow behind the hanging bell
  if(bell.hovered){
    ctx.save()
    ctx.globalAlpha=0.24
    ctx.fillStyle=bell.active?palette.treatTubeStripe:palette.bellGold
    ctx.beginPath()
    ctx.arc(0,28*u,21*u,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  // Hanging twine string
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=1.7*u
  ctx.beginPath()
  ctx.moveTo(0,0)
  ctx.lineTo(0,14.5*u)
  ctx.stroke()

  // Top metal eyelet loop of the bell
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=1.8*u
  ctx.beginPath()
  ctx.arc(0,16.5*u,2.8*u,0,Math.PI*2)
  ctx.stroke()

  // Classic flared hanging bell body (re-traced cleanly after clip so outline never drifts!)
  const traceBellCup=()=>{
    ctx.beginPath()
    ctx.moveTo(0,18.2*u)
    ctx.bezierCurveTo(7.2*u,18.2*u,9.4*u,24.8*u,10.8*u,31.2*u)
    ctx.quadraticCurveTo(12.2*u,35.6*u,14.2*u,37.8*u)
    ctx.quadraticCurveTo(14.8*u,39.4*u,12.2*u,39.6*u)
    ctx.quadraticCurveTo(0,41.4*u,-12.2*u,39.6*u)
    ctx.quadraticCurveTo(-14.8*u,39.4*u,-14.2*u,37.8*u)
    ctx.quadraticCurveTo(-12.2*u,35.6*u,-10.8*u,31.2*u)
    ctx.bezierCurveTo(-9.4*u,24.8*u,-7.2*u,18.2*u,0,18.2*u)
    ctx.closePath()
  }

  // Hollow underside bell opening & swinging golden clapper pearl underneath
  ctx.fillStyle='rgba(88, 66, 52, 0.34)'
  ctx.beginPath()
  ctx.ellipse(0,39.2*u,11.6*u,3.2*u,0,0,Math.PI*2)
  ctx.fill()

  const clapperDx=-Math.sin(tilt)*5.5*u
  ctx.fillStyle=palette.bellGold
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=1.7*u
  ctx.beginPath()
  ctx.arc(clapperDx,41.8*u,3.3*u,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()

  // Fill bell cup with soft pale gold (1 cat) or rich radiant gold (2 cats)
  traceBellCup()
  ctx.fillStyle=bell.active?palette.bellGold:palette.sunCore
  ctx.fill()

  // Subtle inner metallic crescent shade (clipped cleanly inside bell cup)
  ctx.save()
  traceBellCup()
  ctx.clip()
  ctx.fillStyle=bell.active?'rgba(196, 134, 42, 0.28)':palette.bowlShade
  ctx.beginPath()
  ctx.ellipse(7.5*u,29*u,9*u,15*u,0.16,0,Math.PI*2)
  ctx.fill()
  // Soft warm rim band along lower bell skirt
  ctx.strokeStyle=bell.active?'rgba(196, 134, 42, 0.34)':'rgba(148, 128, 114, 0.24)'
  ctx.lineWidth=2.0*u
  ctx.beginPath()
  ctx.moveTo(-12.5*u,36.2*u)
  ctx.quadraticCurveTo(0,38.0*u,12.5*u,36.2*u)
  ctx.stroke()
  ctx.restore()

  // Crisp hand-drawn outline around the exact bell cup path!
  traceBellCup()
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=2.0*u
  ctx.stroke()

  // Glossy curved specular highlight on left cheek of bell
  ctx.strokeStyle=palette.bubbleShine
  ctx.lineWidth=2.1*u
  ctx.beginPath()
  ctx.moveTo(-5.8*u,23.5*u)
  ctx.quadraticCurveTo(-7.2*u,28.5*u,-8.2*u,33.2*u)
  ctx.stroke()

  // Ribbon bow tied at the top of the bell:
  // 1 cat = calm slate-blue bow (Siamese eyes); 2 cats = warm ginger bow + fluttering tails (Ginger kitten!)
  const bowFill=bell.active?palette.treatTubeStripe:palette.eye
  if(bell.active){
    ctx.strokeStyle=bowFill
    ctx.lineWidth=2.2*u
    ctx.beginPath()
    ctx.moveTo(-2*u,17.2*u)
    ctx.quadraticCurveTo(-7.5*u,21.5*u,-6.2*u,25.5*u)
    ctx.moveTo(2*u,17.2*u)
    ctx.quadraticCurveTo(7.5*u,21.5*u,6.2*u,25.5*u)
    ctx.stroke()
  }
  ctx.fillStyle=bowFill
  ctx.strokeStyle=strokeCol
  ctx.lineWidth=1.5*u
  ctx.beginPath()
  ctx.ellipse(-4.6*u,15.6*u,4.4*u,2.5*u,-0.28,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(4.6*u,15.6*u,4.4*u,2.5*u,0.28,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0,15.8*u,2.1*u,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()

  // Ringing sound-wave arcs when actively chiming (or gently on hover)
  const ringMag=Math.min(1,Math.abs(bell.ringAngle)*3.2)
  if(ringMag>0.12){
    ctx.save()
    ctx.globalAlpha=ringMag*0.88
    ctx.strokeStyle=palette.sparkle
    ctx.lineWidth=1.8*u
    ctx.beginPath()
    ctx.arc(-16*u,31*u,6.2*u,Math.PI*0.72,Math.PI*1.28)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(16*u,31*u,6.2*u,-Math.PI*0.28,Math.PI*0.28)
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore()
  ctx.restore()
}

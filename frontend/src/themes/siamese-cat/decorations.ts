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
  vy:number
  rot:number
  radius:number
  timer:number
  bats:number
  trailX:number[]
  trailY:number[]
}

export interface YarnAimPreview{
  active:boolean
  holdTime:number
  dirX:number
  dirY:number
  power:number
  length:number
  bounceX?:number
  bounceY?:number
  bounceDirX?:number
  bounceDirY?:number
}

export type LeafPropVariant='petal'|'ginkgo'|'maple'|'snow'

export interface LeafEntity{
  phase:'none'|'falling'|'caught'|'blow'
  variant:LeafPropVariant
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
  aim?:YarnAimPreview|null,
){
  if(yarn.phase==='none')return
  const r=Math.max(1,yarn.radius*u)
  const aiming=Boolean(aim?.active)
  const aimPower=aiming&&aim?aim.power:0
  const holdEase=aiming&&aim?Math.min(1,aim.holdTime/0.14):0
  ctx.save()

  // Ground shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(yarn.x,yarn.y+r*0.92,r*(1.05+holdEase*0.1),Math.max(1,3.8*u),0,0,Math.PI*2)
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

  // Yarn ball body (subtle squash when pressed, lean-stretch along aim direction when charging)
  ctx.translate(yarn.x,yarn.y)
  if(aiming&&aim){
    if(aimPower>0.01){
      const aimAngle=Math.atan2(aim.dirY,aim.dirX)
      ctx.rotate(aimAngle)
      ctx.scale(1+aimPower*0.11,1-aimPower*0.08)
      ctx.rotate(-aimAngle)
    }else{
      ctx.scale(1+holdEase*0.07,1-holdEase*0.06)
    }
  }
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

export function drawYarnAimArrow(
  ctx:CanvasRenderingContext2D,
  yarn:YarnEntity,
  aim:YarnAimPreview,
  u:number,
  time:number,
  palette:SiameseCanvasPalette,
){
  if(!aim.active||yarn.phase==='none')return
  const r=Math.max(2,yarn.radius*u)
  const holdEase=Math.min(1,aim.holdTime/0.16)
  const power=Math.max(0,Math.min(1,aim.power))
  const pulse=0.5+0.5*Math.sin(time*(5.2+power*4.2))
  const baseAlpha=ctx.globalAlpha

  ctx.save()

  // 1) Cozy hand-drawn holding halo around the yarn ball
  const haloR=r+(6.5+holdEase*2.8+pulse*1.6)*u
  ctx.save()
  ctx.translate(yarn.x,yarn.y)
  ctx.globalAlpha=baseAlpha*(0.24+holdEase*0.18)
  ctx.strokeStyle=palette.blush
  ctx.lineWidth=5.2*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.arc(0,0,haloR,0,Math.PI*2)
  ctx.stroke()

  // Broken hand-drawn ink arcs rotating gently while held
  ctx.globalAlpha=baseAlpha*(0.55+holdEase*0.32)
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=1.85*u
  const ringSpin=time*1.35
  for(let i=0;i<4;i++){
    const a0=ringSpin+i*(Math.PI*0.5)+0.16
    const a1=a0+0.92
    ctx.beginPath()
    ctx.arc(0,0,haloR,a0,a1)
    ctx.stroke()
  }

  // When merely holding (inside deadzone), show 4 soft compass paw-beads hinting "drag in any direction"
  if(power<=0.01){
    const hintR=haloR+7.5*u
    for(let i=0;i<4;i++){
      const a=i*(Math.PI*0.5)+Math.sin(time*2.2)*0.12
      const bx=Math.cos(a)*hintR
      const by=Math.sin(a)*hintR
      ctx.globalAlpha=baseAlpha*(0.42+0.25*Math.sin(time*4+i*1.57))
      ctx.fillStyle=palette.yarnFill
      ctx.beginPath()
      ctx.arc(bx,by,Math.max(1.2,2.6*u),0,Math.PI*2)
      ctx.fill()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.25*u
      ctx.stroke()
    }
    ctx.restore()
    ctx.restore()
    return
  }
  ctx.restore()

  // 2) Optional bank-shot wall bounce preview hint at medium-high power
  if(
    power>0.32&&
    aim.bounceX!==undefined&&
    aim.bounceY!==undefined&&
    aim.bounceDirX!==undefined&&
    aim.bounceDirY!==undefined
  ){
    ctx.save()
    const bx=aim.bounceX
    const by=aim.bounceY
    const bAngle=Math.atan2(aim.bounceDirY,aim.bounceDirX)
    ctx.globalAlpha=baseAlpha*(0.28+power*0.30)
    ctx.fillStyle=palette.blush
    ctx.beginPath()
    ctx.arc(bx,by,Math.max(1.5,(3.6+pulse*1.2)*u),0,Math.PI*2)
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.5*u
    ctx.stroke()

    ctx.translate(bx,by)
    ctx.rotate(bAngle)
    ctx.lineCap='round'
    for(let seg=0;seg<3;seg++){
      const sx=(7+seg*11.5)*u
      const ex=sx+6.2*u
      ctx.globalAlpha=baseAlpha*(0.42-seg*0.11)*(0.6+power*0.4)
      ctx.strokeStyle=palette.yarnShade
      ctx.lineWidth=3.0*u
      ctx.beginPath()
      ctx.moveTo(sx,0)
      ctx.lineTo(ex,0)
      ctx.stroke()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.6*u
      ctx.beginPath()
      ctx.moveTo(sx,0)
      ctx.lineTo(ex,0)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 3) Theme-styled hand-drawn wool-thread trajectory shaft + rounded cat-paw arrowhead
  const angle=Math.atan2(aim.dirY,aim.dirX)
  const startX=r+8.5*u
  const shaftLen=Math.max(24*u,aim.length)
  const tipX=startX+shaftLen
  const headLen=(18+power*5.5)*u
  const headHalfW=(11.5+power*3.2)*u
  const shaftEndX=Math.max(startX+6*u,tipX-headLen*0.72)
  const waveAmp=(1.8+power*1.5)*u
  const waveFreq=0.14/Math.max(0.5,u)
  const wavePhase=-time*(4.5+power*4.8)
  const waveY=(x:number,t:number)=>{
    const envelope=Math.sin(Math.min(1,Math.max(0,t))*Math.PI)
    return Math.sin(x*waveFreq+wavePhase)*waveAmp*envelope
  }

  ctx.save()
  ctx.translate(yarn.x,yarn.y)
  ctx.rotate(angle)
  ctx.lineCap='round'
  ctx.lineJoin='round'

  // Soft watercolor under-glow ribbon along the wavy yarn shaft
  const samples=Math.max(10,Math.min(28,Math.round((shaftEndX-startX)/(5.5*u))))
  ctx.beginPath()
  for(let i=0;i<=samples;i++){
    const t=i/samples
    const sx=startX+(shaftEndX-startX)*t
    const sy=waveY(sx,t)
    if(i===0)ctx.moveTo(sx,sy)
    else ctx.lineTo(sx,sy)
  }
  ctx.globalAlpha=baseAlpha*(0.28+power*0.24)
  ctx.strokeStyle=power>0.68?palette.heartFill:palette.blush
  ctx.lineWidth=(8.5+power*2.8)*u
  ctx.stroke()

  // Main cozy wool strand underlay
  ctx.globalAlpha=baseAlpha*(0.72+power*0.22)
  ctx.strokeStyle=palette.yarnShade
  ctx.lineWidth=(3.8+power*1.1)*u
  ctx.stroke()

  // Hand-drawn broken ink stitches marching forward along the wool strand
  const span=shaftEndX-startX
  const dashStep=11.5*u
  const dashLen=6.0*u
  const marchOffset=(time*(34+power*42)*u)%dashStep
  ctx.globalAlpha=baseAlpha*(0.78+power*0.18)
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.05*u
  for(let d=marchOffset-dashStep;d<span;d+=dashStep){
    const d0=Math.max(0,d)
    const d1=Math.min(span,d+dashLen)
    if(d1-d0<1.6*u)continue
    const t0=d0/Math.max(1,span)
    const t1=d1/Math.max(1,span)
    const tm=(t0+t1)*0.5
    const x0=startX+d0
    const x1=startX+d1
    const xm=startX+(d0+d1)*0.5
    ctx.beginPath()
    ctx.moveTo(x0,waveY(x0,t0))
    ctx.quadraticCurveTo(xm,waveY(xm,tm),x1,waveY(x1,t1))
    ctx.stroke()
  }

  // Power wool-beads spaced along the shaft
  const beadCount=2+Math.floor(power*3.2)
  for(let b=1;b<=beadCount;b++){
    const bt=b/(beadCount+1)
    const bx=startX+span*bt
    const by=waveY(bx,bt)
    const br=Math.max(1.5,(2.5+power*1.1+(b===beadCount?pulse*0.6:0))*u)
    ctx.globalAlpha=baseAlpha*(0.82+power*0.16)
    ctx.fillStyle=b===beadCount&&power>0.65?palette.heartFill:palette.yarnFill
    ctx.beginPath()
    ctx.arc(bx,by,br,0,Math.PI*2)
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.45*u
    ctx.stroke()
  }

  // Plump rounded hand-drawn arrowhead (soft leaf/cushion silhouette, matching Siamese line style)
  const baseX=tipX-headLen
  const notchX=baseX+headLen*0.24
  ctx.save()
  ctx.translate(tipX,0)
  const headScale=1+pulse*0.045*power
  ctx.scale(headScale,headScale)
  ctx.translate(-tipX,0)

  // Soft blush/watercolor halo behind arrowhead
  ctx.globalAlpha=baseAlpha*(0.24+power*0.24)
  ctx.fillStyle=power>0.72?palette.heartFill:palette.blush
  ctx.beginPath()
  ctx.ellipse(baseX+headLen*0.48,0,headLen*0.68,headHalfW*1.12,0,0,Math.PI*2)
  ctx.fill()

  // Arrowhead body fill
  ctx.globalAlpha=baseAlpha*0.96
  ctx.beginPath()
  ctx.moveTo(tipX,0)
  ctx.quadraticCurveTo(baseX+headLen*0.58,-headHalfW*0.92,baseX,-headHalfW)
  ctx.quadraticCurveTo(notchX-1.5*u,-headHalfW*0.36,notchX,0)
  ctx.quadraticCurveTo(notchX-1.5*u,headHalfW*0.36,baseX,headHalfW)
  ctx.quadraticCurveTo(baseX+headLen*0.58,headHalfW*0.92,tipX,0)
  ctx.closePath()
  ctx.fillStyle=palette.yarnFill
  ctx.fill()

  // Warm watercolor inner shading toward the tip
  ctx.save()
  ctx.clip()
  ctx.globalAlpha=baseAlpha*(0.42+power*0.34)
  ctx.fillStyle=power>0.7?palette.heartFill:palette.blush
  ctx.beginPath()
  ctx.arc(tipX-headLen*0.22,0,headLen*0.56,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // Signature broken hand-drawn ink outline on arrowhead
  ctx.globalAlpha=baseAlpha*0.94
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=2.3*u
  ctx.beginPath()
  ctx.moveTo(baseX+1.2*u,-headHalfW*0.92)
  ctx.quadraticCurveTo(baseX+headLen*0.58,-headHalfW*0.92,tipX,0)
  ctx.quadraticCurveTo(baseX+headLen*0.58,headHalfW*0.92,baseX+1.2*u,headHalfW*0.92)
  ctx.stroke()
  // Soft inner notch accent stroke
  ctx.beginPath()
  ctx.moveTo(baseX+0.8*u,-headHalfW*0.64)
  ctx.quadraticCurveTo(notchX-1.0*u,-headHalfW*0.22,notchX,0)
  ctx.quadraticCurveTo(notchX-1.0*u,headHalfW*0.22,baseX+0.8*u,headHalfW*0.64)
  ctx.stroke()

  // Cute miniature cat toe-bean paw print nestled inside the arrowhead pointing forward!
  const pawX=baseX+headLen*0.44
  ctx.globalAlpha=baseAlpha*(0.76+power*0.22)
  ctx.fillStyle=power>0.72?palette.heartStroke:palette.yarnShade
  // Main pad
  ctx.beginPath()
  ctx.ellipse(pawX-1.2*u,0,Math.max(1.2,2.6*u),Math.max(1.2,3.1*u),0,0,Math.PI*2)
  ctx.fill()
  // Three tiny toe beans facing forward
  const toes:[number,number,number][]=[
    [pawX+2.4*u,-3.3*u,-0.35],
    [pawX+3.6*u,0,0],
    [pawX+2.4*u,3.3*u,0.35],
  ]
  for(const [tx,ty,tr] of toes){
    ctx.beginPath()
    ctx.ellipse(tx,ty,Math.max(0.9,1.55*u),Math.max(0.8,1.15*u),tr,0,Math.PI*2)
    ctx.fill()
  }

  // Tiny twinkle star above tip at high power
  if(power>0.65){
    const starAlpha=(power-0.65)/0.35*(0.55+0.45*pulse)
    const sx=tipX+5.5*u
    const sy=-headHalfW*0.58
    const sr=Math.max(1.2,3.8*u)
    ctx.globalAlpha=baseAlpha*starAlpha
    ctx.strokeStyle=palette.sparkle
    ctx.lineWidth=1.7*u
    ctx.beginPath()
    ctx.moveTo(sx-sr,sy);ctx.lineTo(sx+sr,sy)
    ctx.moveTo(sx,sy-sr);ctx.lineTo(sx,sy+sr)
    ctx.stroke()
  }

  ctx.restore()
  ctx.restore()
  ctx.restore()
}

export function drawLeafProp(
  ctx:CanvasRenderingContext2D,
  leaf:LeafEntity,
  u:number,
  palette:SiameseCanvasPalette,
){
  if(leaf.phase==='none')return
  const variant=leaf.variant??'ginkgo'
  ctx.save()
  // Soft shadow near ground
  const dist=Math.max(0,leaf.groundY-leaf.y)
  if(dist<120){
    ctx.save()
    ctx.globalAlpha*=Math.max(0.1,1-dist/120)*(variant==='snow'?0.45:1)
    ctx.fillStyle=palette.shadow
    ctx.beginPath()
    ctx.ellipse(leaf.x,leaf.groundY+2,Math.max(1,11*u),Math.max(0.8,3.2*u),0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }

  ctx.translate(leaf.x,leaf.y)
  ctx.rotate(leaf.rot)
  ctx.lineCap='round'
  ctx.lineJoin='round'

  if(variant==='petal'){
    // Plump hand-drawn spring sakura petal
    ctx.beginPath()
    ctx.moveTo(-12*u,0)
    ctx.bezierCurveTo(-9*u,-10*u,6*u,-11.5*u,13*u,-2.4*u)
    ctx.quadraticCurveTo(9.4*u,0,13*u,2.4*u)
    ctx.bezierCurveTo(6*u,11.5*u,-9*u,10*u,-12*u,0)
    ctx.closePath()
    ctx.fillStyle=palette.heartFill
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.globalAlpha*=0.45
    ctx.fillStyle=palette.body
    ctx.beginPath()
    ctx.ellipse(4*u,-1.5*u,9*u,5.5*u,-0.15,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.0*u
    ctx.stroke()
    ctx.strokeStyle=palette.heartStroke
    ctx.lineWidth=1.3*u
    ctx.beginPath()
    ctx.moveTo(-8*u,0)
    ctx.quadraticCurveTo(-1*u,-0.8*u,5*u,0)
    ctx.stroke()
  }else if(variant==='snow'){
    // Glowing 6-point hand-drawn winter snow crystal
    const sr=Math.max(2,11.5*u)
    ctx.save()
    ctx.globalAlpha*=0.32
    ctx.fillStyle=palette.bubbleShine
    ctx.beginPath()
    ctx.arc(0,0,sr*1.18,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.3*u
    for(let k=0;k<6;k++){
      const a=(k*Math.PI)/3
      const cx=Math.cos(a)*sr
      const cy=Math.sin(a)*sr
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.lineTo(cx,cy)
      ctx.stroke()
      const bx=Math.cos(a)*sr*0.62
      const by=Math.sin(a)*sr*0.62
      for(const side of [-1,1]){
        const ba=a+side*0.68
        ctx.beginPath()
        ctx.moveTo(bx,by)
        ctx.lineTo(bx+Math.cos(ba)*sr*0.34,by+Math.sin(ba)*sr*0.34)
        ctx.stroke()
      }
    }
    ctx.strokeStyle=palette.bubbleShine
    ctx.lineWidth=1.35*u
    for(let k=0;k<6;k++){
      const a=(k*Math.PI)/3
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.lineTo(Math.cos(a)*sr*0.92,Math.sin(a)*sr*0.92)
      ctx.stroke()
    }
    ctx.fillStyle=palette.bubbleShine
    ctx.beginPath()
    ctx.arc(0,0,Math.max(1,2.6*u),0,Math.PI*2)
    ctx.fill()
  }else if(variant==='maple'){
    // Cozy 5-lobed autumn maple leaf
    ctx.beginPath()
    ctx.moveTo(0,10*u)
    ctx.lineTo(-2.6*u,4.5*u)
    ctx.lineTo(-12*u,5.2*u)
    ctx.lineTo(-7.2*u,-0.4*u)
    ctx.lineTo(-11.5*u,-6.8*u)
    ctx.lineTo(-4.2*u,-4.6*u)
    ctx.lineTo(0,-13.5*u)
    ctx.lineTo(4.2*u,-4.6*u)
    ctx.lineTo(11.5*u,-6.8*u)
    ctx.lineTo(7.2*u,-0.4*u)
    ctx.lineTo(12*u,5.2*u)
    ctx.lineTo(2.6*u,4.5*u)
    ctx.closePath()
    ctx.fillStyle=palette.leafVein
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.0*u
    ctx.stroke()
    ctx.strokeStyle=palette.leafFill
    ctx.lineWidth=1.35*u
    ctx.beginPath()
    ctx.moveTo(0,13.5*u)
    ctx.lineTo(0,-8.5*u)
    ctx.moveTo(0,1*u);ctx.lineTo(-6.8*u,-3.8*u)
    ctx.moveTo(0,1*u);ctx.lineTo(6.8*u,-3.8*u)
    ctx.stroke()
  }else{
    // Warm golden fan-shaped ginkgo leaf (default autumn)
    ctx.beginPath()
    ctx.moveTo(0,9.5*u)
    ctx.quadraticCurveTo(-13.5*u,2.5*u,-11.5*u,-8.2*u)
    ctx.quadraticCurveTo(-5*u,-12.5*u,-1.4*u,-7.2*u)
    ctx.quadraticCurveTo(0,-4.8*u,1.4*u,-7.2*u)
    ctx.quadraticCurveTo(5*u,-12.5*u,11.5*u,-8.2*u)
    ctx.quadraticCurveTo(13.5*u,2.5*u,0,9.5*u)
    ctx.closePath()
    ctx.fillStyle=palette.leafFill
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=2.1*u
    ctx.stroke()
    ctx.strokeStyle=palette.leafVein
    ctx.lineWidth=1.45*u
    ctx.beginPath()
    ctx.moveTo(0,14.5*u)
    ctx.quadraticCurveTo(-0.5*u,10.5*u,0,7.5*u)
    ctx.moveTo(0,7.5*u);ctx.lineTo(-6.5*u,-5.2*u)
    ctx.moveTo(0,7.5*u);ctx.lineTo(0,-4.5*u)
    ctx.moveTo(0,7.5*u);ctx.lineTo(6.5*u,-5.2*u)
    ctx.stroke()
  }
  ctx.restore()
}

export function drawCatSeasonalMicroProp(
  ctx:CanvasRenderingContext2D,
  kind:'spring-sneeze'|'summer-cool'|'winter-snow-shake',
  x:number,
  y:number,
  facingScale:number,
  u:number,
  progress:number,
  time:number,
  palette:SiameseCanvasPalette,
){
  const baseAlpha=ctx.globalAlpha
  ctx.save()
  ctx.lineCap='round'
  ctx.lineJoin='round'
  if(kind==='spring-sneeze'&&progress<0.50){
    // Tiny sakura petal drifting down onto the cat's nose before the sneeze
    const dropT=Math.min(1,progress/0.24)
    const noseX=x-facingScale*24*u
    const noseY=y-62*u-(1-dropT)*34*u+Math.sin(dropT*Math.PI*2)*3*u
    ctx.translate(noseX,noseY)
    ctx.rotate(-0.35+Math.sin(time*5)*0.12)
    ctx.globalAlpha=baseAlpha*Math.min(1,dropT*2.2)
    ctx.fillStyle=palette.heartFill
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.4*u
    ctx.beginPath()
    ctx.moveTo(-6.2*u,0)
    ctx.bezierCurveTo(-4.5*u,-5.2*u,3.5*u,-5.5*u,6.5*u,-1.2*u)
    ctx.quadraticCurveTo(4.6*u,0,6.5*u,1.2*u)
    ctx.bezierCurveTo(3.5*u,5.5*u,-4.5*u,5.2*u,-6.2*u,0)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }else if(kind==='summer-cool'&&progress>0.18&&progress<0.76){
    // Tiny buzzing summer gnat zipping past the cat's ear while it twitches!
    const bt=(progress-0.18)/0.58
    const fade=Math.sin(Math.min(1,Math.max(0,bt))*Math.PI)
    const earX=x-facingScale*28*u+Math.cos(time*15)*16*u+bt*facingScale*18*u
    const earY=y-92*u+Math.sin(time*21)*7*u-bt*14*u
    ctx.globalAlpha=baseAlpha*fade*0.78
    ctx.fillStyle=palette.outline
    ctx.beginPath()
    ctx.arc(earX,earY,Math.max(1,1.7*u),0,Math.PI*2)
    ctx.fill()
    // Tiny fluttering translucent wing specks
    ctx.fillStyle=palette.bubbleShine
    const wingLift=Math.sin(time*48)*2.2*u
    ctx.beginPath()
    ctx.ellipse(earX-2*u,earY-2.2*u+wingLift*0.4,Math.max(0.8,2.4*u),Math.max(0.6,1.1*u),-0.5,0,Math.PI*2)
    ctx.ellipse(earX+2*u,earY-2.2*u-wingLift*0.4,Math.max(0.8,2.4*u),Math.max(0.6,1.1*u),0.5,0,Math.PI*2)
    ctx.fill()
  }else if(kind==='winter-snow-shake'&&progress<0.34){
    // Two cute mini snow crystals perched on the cat's head before the shake-off
    const land=Math.min(1,progress/0.14)
    const spots:[number,number,number][]=[
      [x-facingScale*14*u,y-94*u-(1-land)*18*u,4.2*u],
      [x+facingScale*10*u,y-88*u-(1-land)*22*u,3.4*u],
    ]
    ctx.globalAlpha=baseAlpha*land*0.92
    for(const [sx,sy,sr] of spots){
      ctx.save()
      ctx.translate(sx,sy)
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.5*u
      for(let k=0;k<3;k++){
        const a=(k*Math.PI)/3
        ctx.beginPath()
        ctx.moveTo(-Math.cos(a)*sr,-Math.sin(a)*sr)
        ctx.lineTo(Math.cos(a)*sr,Math.sin(a)*sr)
        ctx.stroke()
      }
      ctx.fillStyle=palette.bubbleShine
      ctx.beginPath()
      ctx.arc(0,0,Math.max(0.8,1.5*u),0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }
  }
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

const PLANAR_MOTE_SEEDS:PlanarMoteSeed[]=Array.from({length:10},(_,i)=>{
  const h=(n:number)=>{
    const v=Math.sin(n*127.1+311.7)*43758.5453
    return v-Math.floor(v)
  }
  return{
    nx:0.44+h(i+3)*0.50,
    ny:0.08+h(i+41)*0.56,
    r:1.1+h(i+79)*1.3,
    phase:h(i+113)*Math.PI*2,
    speed:0.7+h(i+151)*1.05,
    warm:i%3===0,
  }
})

// ---------- Cozy Hand-Drawn Seasonal Motifs (matching Siamese cat watercolor & broken-contour style) ----------

function drawHandDrawnSakuraPetal(
  ctx:CanvasRenderingContext2D,
  size:number,
  fill:string,
  blush:string,
  outline:string,
  strokeAlpha:number,
){
  const r=Math.max(0.5,size)
  ctx.beginPath()
  ctx.moveTo(0,r*0.92)
  ctx.bezierCurveTo(-r*0.86,r*0.52,-r*0.92,-r*0.56,-r*0.24,-r*0.92)
  ctx.quadraticCurveTo(0,-r*0.54,r*0.24,-r*0.92)
  ctx.bezierCurveTo(r*0.92,-r*0.56,r*0.86,r*0.52,0,r*0.92)
  ctx.closePath()
  ctx.fillStyle=fill
  ctx.fill()

  const g=ctx.createRadialGradient(0,r*0.32,0,0,r*0.18,r*0.78)
  g.addColorStop(0,blush)
  g.addColorStop(1,'rgba(255, 255, 255, 0)')
  ctx.fillStyle=g
  ctx.fill()

  if(strokeAlpha>0.01){
    ctx.save()
    ctx.globalAlpha*=strokeAlpha
    ctx.strokeStyle=outline
    ctx.lineWidth=Math.max(0.8,r*0.17)
    ctx.lineCap='round'
    ctx.lineJoin='round'
    ctx.stroke()
    ctx.restore()
  }
}

function drawHandDrawnSakuraBlossom(
  ctx:CanvasRenderingContext2D,
  x:number,
  y:number,
  radius:number,
  rot:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
){
  const r=Math.max(1,radius)
  const petalFill=mode==='day'?'#fff5f7':'#493d61'
  const petalBlush=mode==='day'?'rgba(247, 184, 202, 0.72)':'rgba(232, 166, 194, 0.48)'
  const coreCol=mode==='day'?'#e7a56e':'#f4d498'
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(rot)
  // Soft floor contact shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(r*0.08,r*0.22,r*1.02,r*0.62,0,0,Math.PI*2)
  ctx.fill()

  for(let i=0;i<5;i++){
    ctx.save()
    ctx.rotate((i*Math.PI*2)/5)
    ctx.translate(0,-r*0.56)
    drawHandDrawnSakuraPetal(ctx,r*0.52,petalFill,petalBlush,palette.outline,0.52)
    ctx.restore()
  }
  // Tiny warm stamen center dots
  ctx.fillStyle=coreCol
  ctx.beginPath()
  ctx.arc(0,0,r*0.17,0,Math.PI*2)
  ctx.fill()
  for(let i=0;i<5;i++){
    const a=(i*Math.PI*2)/5+0.3
    ctx.beginPath()
    ctx.arc(Math.cos(a)*r*0.28,Math.sin(a)*r*0.28,r*0.075,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

function drawHandDrawnGinkgoLeaf(
  ctx:CanvasRenderingContext2D,
  size:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
  withOutline=true,
){
  const r=Math.max(0.8,size)
  const fill=mode==='day'?'#f6d692':'#8d7564'
  const blush=mode==='day'?'rgba(232, 162, 86, 0.54)':'rgba(242, 190, 120, 0.44)'
  const vein=mode==='day'?'#b5824c':'#d8b384'

  ctx.beginPath()
  ctx.moveTo(0,r*0.65)
  ctx.quadraticCurveTo(-r*0.52,r*0.18,-r*0.94,-r*0.36)
  ctx.quadraticCurveTo(-r*0.48,-r*0.92,-r*0.08,-r*0.72)
  ctx.lineTo(0,-r*0.44)
  ctx.lineTo(r*0.08,-r*0.72)
  ctx.quadraticCurveTo(r*0.48,-r*0.92,r*0.94,-r*0.36)
  ctx.quadraticCurveTo(r*0.52,r*0.18,0,r*0.65)
  ctx.closePath()
  ctx.fillStyle=fill
  ctx.fill()

  const g=ctx.createRadialGradient(0,r*0.38,0,0,-r*0.1,r*0.95)
  g.addColorStop(0,blush)
  g.addColorStop(1,'rgba(255, 255, 255, 0)')
  ctx.fillStyle=g
  ctx.fill()

  ctx.save()
  ctx.strokeStyle=vein
  ctx.lineWidth=Math.max(0.7,r*0.11)
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(0,r*1.02)
  ctx.lineTo(0,r*0.56)
  ctx.moveTo(0,r*0.46)
  ctx.quadraticCurveTo(-r*0.26,r*0.04,-r*0.48,-r*0.34)
  ctx.moveTo(0,r*0.46)
  ctx.quadraticCurveTo(r*0.26,r*0.04,r*0.48,-r*0.34)
  ctx.stroke()

  if(withOutline){
    ctx.globalAlpha*=0.58
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=Math.max(0.85,r*0.14)
    ctx.lineJoin='round'
    ctx.beginPath()
    ctx.moveTo(-r*0.06,r*0.62)
    ctx.quadraticCurveTo(-r*0.52,r*0.18,-r*0.94,-r*0.36)
    ctx.quadraticCurveTo(-r*0.48,-r*0.92,-r*0.08,-r*0.72)
    ctx.lineTo(0,-r*0.44)
    ctx.lineTo(r*0.08,-r*0.72)
    ctx.quadraticCurveTo(r*0.48,-r*0.92,r*0.94,-r*0.36)
    ctx.quadraticCurveTo(r*0.52,r*0.18,r*0.06,r*0.62)
    ctx.stroke()
  }
  ctx.restore()
}

function drawHandDrawnMapleLeaf(
  ctx:CanvasRenderingContext2D,
  size:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
){
  const r=Math.max(0.8,size)
  const fill=mode==='day'?'#efb58a':'#7f5962'
  const blush=mode==='day'?'rgba(214, 118, 84, 0.45)':'rgba(224, 146, 114, 0.44)'
  ctx.beginPath()
  ctx.moveTo(0,r*0.62)
  ctx.quadraticCurveTo(-r*0.58,r*0.44,-r*0.86,r*0.06)
  ctx.quadraticCurveTo(-r*0.54,-r*0.08,-r*0.72,-r*0.44)
  ctx.quadraticCurveTo(-r*0.32,-r*0.36,0,-r*0.92)
  ctx.quadraticCurveTo(r*0.32,-r*0.36,r*0.72,-r*0.44)
  ctx.quadraticCurveTo(r*0.54,-r*0.08,r*0.86,r*0.06)
  ctx.quadraticCurveTo(r*0.58,r*0.44,0,r*0.62)
  ctx.closePath()
  ctx.fillStyle=fill
  ctx.fill()

  const g=ctx.createRadialGradient(0,-r*0.1,0,0,0,r*0.9)
  g.addColorStop(0,blush)
  g.addColorStop(1,'rgba(255, 255, 255, 0)')
  ctx.fillStyle=g
  ctx.fill()

  ctx.save()
  ctx.strokeStyle=palette.outline
  ctx.globalAlpha*=0.56
  ctx.lineWidth=Math.max(0.8,r*0.14)
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(0,r*0.98)
  ctx.lineTo(0,-r*0.42)
  ctx.moveTo(0,r*0.18)
  ctx.lineTo(-r*0.42,-r*0.16)
  ctx.moveTo(0,r*0.18)
  ctx.lineTo(r*0.42,-r*0.16)
  ctx.stroke()
  ctx.restore()
}

function drawHandDrawnBubble(
  ctx:CanvasRenderingContext2D,
  x:number,
  y:number,
  radius:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
){
  const r=Math.max(1.2,radius)
  ctx.save()
  ctx.translate(x,y)
  const grad=ctx.createRadialGradient(-r*0.32,-r*0.34,r*0.08,0,0,r)
  if(mode==='day'){
    grad.addColorStop(0,'rgba(255, 255, 255, 0.72)')
    grad.addColorStop(0.62,'rgba(222, 242, 232, 0.24)')
    grad.addColorStop(0.88,'rgba(246, 214, 226, 0.34)')
    grad.addColorStop(1,'rgba(164, 206, 186, 0.36)')
  }else{
    grad.addColorStop(0,'rgba(245, 250, 255, 0.45)')
    grad.addColorStop(0.65,'rgba(156, 214, 204, 0.16)')
    grad.addColorStop(1,'rgba(182, 206, 246, 0.30)')
  }
  ctx.fillStyle=grad
  ctx.beginPath()
  ctx.arc(0,0,r,0,Math.PI*2)
  ctx.fill()

  const bubbleAlpha=ctx.globalAlpha
  // Cozy broken bubble contour echoing the theme's bubble UI borders
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=Math.max(0.85,r*0.11)
  ctx.lineCap='round'
  ctx.globalAlpha=bubbleAlpha*0.56
  ctx.beginPath()
  ctx.arc(0,0,r,0.22,Math.PI*1.82)
  ctx.stroke()

  // Curved white specular highlight + tiny dot
  ctx.globalAlpha=bubbleAlpha
  ctx.strokeStyle=palette.bubbleShine
  ctx.lineWidth=Math.max(1.0,r*0.16)
  ctx.beginPath()
  ctx.arc(0,0,r*0.68,Math.PI*1.08,Math.PI*1.42)
  ctx.stroke()
  ctx.fillStyle=palette.bubbleShine
  ctx.beginPath()
  ctx.arc(-r*0.24,r*0.48,Math.max(0.6,r*0.12),0,Math.PI*2)
  ctx.fill()
  ctx.restore()
}

function drawHandDrawnSnowCrystal(
  ctx:CanvasRenderingContext2D,
  radius:number,
  color:string,
  outline:string,
){
  const r=Math.max(1.2,radius)
  ctx.strokeStyle=color
  ctx.lineWidth=Math.max(0.85,r*0.18)
  ctx.lineCap='round'
  for(let k=0;k<3;k++){
    const a=(k*Math.PI)/3
    const ca=Math.cos(a)
    const sa=Math.sin(a)
    ctx.beginPath()
    ctx.moveTo(-ca*r,-sa*r)
    ctx.lineTo(ca*r,sa*r)
    ctx.stroke()
    if(r>=5.2){
      const px=-sa
      const py=ca
      for(const dir of [-1,1]){
        const bx=dir*ca*r*0.58
        const by=dir*sa*r*0.58
        ctx.beginPath()
        ctx.moveTo(bx,by)
        ctx.lineTo(bx+dir*(ca*0.26+px*0.26)*r,by+dir*(sa*0.26+py*0.26)*r)
        ctx.moveTo(bx,by)
        ctx.lineTo(bx+dir*(ca*0.26-px*0.26)*r,by+dir*(sa*0.26-py*0.26)*r)
        ctx.stroke()
      }
    }
  }
  ctx.fillStyle=outline
  ctx.beginPath()
  ctx.arc(0,0,Math.max(0.6,r*0.18),0,Math.PI*2)
  ctx.fill()
}

function drawHandDrawnCloverAndDaisy(
  ctx:CanvasRenderingContext2D,
  x:number,
  y:number,
  u:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
){
  const leafFill=mode==='day'?'#cce5cc':'#375658'
  const leafShade=mode==='day'?'rgba(126, 178, 138, 0.42)':'rgba(128, 198, 176, 0.34)'
  const daisyFill=mode==='day'?'#fffdf8':'#d2dcf2'
  const daisyCore=mode==='day'?'#f2cc74':'#f4df96'
  ctx.save()
  ctx.translate(x,y)

  // Soft floor shadow
  ctx.fillStyle=palette.shadow
  ctx.beginPath()
  ctx.ellipse(2*u,5*u,24*u,7*u,-0.08,0,Math.PI*2)
  ctx.fill()

  // 3 hand-drawn clover leaves resting flat on the sunlit mat
  const clovers:[number,number,number,number][]=[
    [-10*u,2*u,8.2*u,-0.7],
    [11*u,4*u,7.6*u,0.62],
    [1*u,-8*u,8.0*u,0.06],
  ]
  for(const [cx,cy,cr,rot] of clovers){
    ctx.save()
    ctx.translate(cx,cy)
    ctx.rotate(rot)
    drawHandDrawnSakuraPetal(ctx,cr,leafFill,leafShade,palette.outline,0.48)
    ctx.restore()
  }

  // Tiny hand-drawn white daisy blossom nestled in the clover
  ctx.save()
  ctx.translate(5*u,1*u)
  for(let i=0;i<7;i++){
    ctx.save()
    ctx.rotate((i*Math.PI*2)/7)
    ctx.fillStyle=daisyFill
    ctx.beginPath()
    ctx.ellipse(0,-5.4*u,2.3*u,4.0*u,0,0,Math.PI*2)
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=0.9*u
    ctx.globalAlpha*=0.48
    ctx.stroke()
    ctx.restore()
  }
  ctx.fillStyle=daisyCore
  ctx.beginPath()
  ctx.arc(0,0,2.8*u,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
  ctx.restore()
}

// ---------- Layer 1: Airy Corner Watercolor Glaze (keeps cream rice-paper & indigo night clean!) ----------

function drawSeasonWatercolorWash(
  ctx:CanvasRenderingContext2D,
  width:number,
  height:number,
  mode:'day'|'night',
  season:SiameseSeason,
){
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  const baseAlpha=ctx.globalAlpha
  const span=Math.max(240,Math.max(width,height))
  ctx.save()

  // Upper-right window-side ambient watercolor bloom (airy, never muddies the center reading area)
  const topStrength=mode==='day'?(season==='winter'?0.13:0.11):(season==='winter'?0.16:0.13)
  const topGrad=ctx.createRadialGradient(width*0.92,height*0.10,0,width*0.92,height*0.10,span*0.64)
  topGrad.addColorStop(0,'rgba('+colors.wash+','+topStrength+')')
  topGrad.addColorStop(0.54,'rgba('+colors.light+','+(topStrength*0.42)+')')
  topGrad.addColorStop(1,'rgba('+colors.wash+',0)')
  ctx.globalAlpha=baseAlpha
  ctx.fillStyle=topGrad
  ctx.fillRect(0,0,width,height)

  // Gentle lower-right corner watercolor cushion tint around the cats' resting spot
  const lowStrength=mode==='day'?0.085:0.11
  const lowGrad=ctx.createRadialGradient(width*0.82,height*0.88,0,width*0.82,height*0.88,span*0.48)
  if(season==='winter'&&mode==='day'){
    // Cozy warm-cream hearth undertone balancing crisp winter window light
    lowGrad.addColorStop(0,'rgba(255, 228, 198, 0.14)')
    lowGrad.addColorStop(0.55,'rgba('+colors.wash+', 0.05)')
    lowGrad.addColorStop(1,'rgba(255, 228, 198, 0)')
  }else{
    lowGrad.addColorStop(0,'rgba('+colors.wash+','+lowStrength+')')
    lowGrad.addColorStop(0.58,'rgba('+colors.light+','+(lowStrength*0.36)+')')
    lowGrad.addColorStop(1,'rgba('+colors.wash+',0)')
  }
  ctx.fillStyle=lowGrad
  ctx.fillRect(0,0,width,height)
  ctx.restore()
}

// ---------- Layer 2: Oblique 2x2 Window-Pane Light Projection + Season-Tailored Botanical Cast Shadow ----------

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
  const baseAlpha=ctx.globalAlpha
  const strength=mode==='day'?1:0.74
  const playTop=Math.max(0,topbarBottom)
  const playH=Math.max(180,footerTop-playTop)
  const projW=Math.min(width*0.46,530*u)
  const projH=Math.min(playH*0.58,365*u)
  const originX=width-16*u
  const originY=playTop+14*u
  const sway=Math.sin(time*0.32)*3.5*u
  const cloudCycle=0.5+0.5*Math.sin(time*0.18+0.7)
  const lightIntensity=0.84+0.16*cloudCycle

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
  const washRadius=Math.max(24,Math.max(projW,projH)*0.96)
  const wash=ctx.createRadialGradient(washCenter[0],washCenter[1],washRadius*0.05,washCenter[0],washCenter[1],washRadius)
  wash.addColorStop(0,'rgba('+colors.wash+','+0.23*lightIntensity*strength+')')
  wash.addColorStop(0.54,'rgba('+colors.wash+','+0.085*lightIntensity*strength+')')
  wash.addColorStop(1,'rgba('+colors.wash+',0)')
  ctx.fillStyle=wash
  ctx.beginPath()
  ctx.arc(washCenter[0],washCenter[1],washRadius,0,Math.PI*2)
  ctx.fill()

  // 2) Oblique 2x2 window-pane light projection with soft outer halo + crisp-yet-gentle pane falloff
  const srcPt=mapPt(0,0)
  const farPt=mapPt(1.04,1.02)
  const paneGrad=ctx.createLinearGradient(srcPt[0],srcPt[1],farPt[0],farPt[1])
  paneGrad.addColorStop(0,'rgba('+colors.light+','+0.39*lightIntensity*strength+')')
  paneGrad.addColorStop(0.50,'rgba('+colors.wash+','+0.22*lightIntensity*strength+')')
  paneGrad.addColorStop(1,'rgba('+colors.light+',0.014)')

  const panes:[number,number,number,number][]=[
    [0.04,0.04,0.45,0.45],
    [0.52,0.04,0.94,0.45],
    [0.04,0.52,0.45,0.94],
    [0.52,0.52,0.94,0.94],
  ]

  ctx.save()
  ctx.globalAlpha=baseAlpha*0.44
  ctx.fillStyle=paneGrad
  for(const [x0,y0,x1,y1] of panes){
    traceQuad(x0-0.025,y0-0.025,x1+0.025,y1+0.025)
    ctx.fill()
  }
  ctx.restore()

  ctx.fillStyle=paneGrad
  for(const [x0,y0,x1,y1] of panes){
    traceQuad(x0,y0,x1,y1)
    ctx.fill()
  }

  // 3) Clipped interior details inside the projected window panes
  ctx.save()
  traceQuad(0.02,0.02,0.96,0.96)
  ctx.clip()

  // Slow passing outdoor cloud shadow gliding across the light patch
  const cloudShift=((time*0.032)%1.8)-0.4
  const cPt=mapPt(cloudShift,0.48)
  const cloudR=Math.max(16,projW*0.44)
  const cloudGrad=ctx.createRadialGradient(cPt[0],cPt[1],cloudR*0.08,cPt[0],cPt[1],cloudR)
  if(mode==='day'){
    cloudGrad.addColorStop(0,'rgba(154, 134, 120, 0.068)')
    cloudGrad.addColorStop(0.6,'rgba(154, 134, 120, 0.028)')
    cloudGrad.addColorStop(1,'rgba(154, 134, 120, 0)')
  }else{
    cloudGrad.addColorStop(0,'rgba(8, 12, 26, 0.24)')
    cloudGrad.addColorStop(0.6,'rgba(8, 12, 26, 0.10)')
    cloudGrad.addColorStop(1,'rgba(8, 12, 26, 0)')
  }
  ctx.fillStyle=cloudGrad
  ctx.beginPath()
  ctx.ellipse(cPt[0],cPt[1],cloudR*1.15,cloudR*0.62,-0.32,0,Math.PI*2)
  ctx.fill()

  // Summer exclusive: dappled sunlight bokeh circles (木漏れ日) shimmering through outdoor leaves
  if(season==='summer'){
    const bokehPts:[number,number,number][]=[
      [0.24,0.28,15],[0.38,0.62,19],[0.64,0.34,14],[0.74,0.68,21],[0.46,0.18,12],[0.18,0.72,16],
    ]
    for(let i=0;i<bokehPts.length;i++){
      const [bx,by,br]=bokehPts[i]
      const pt=mapPt(bx+Math.sin(time*0.48+i*1.3)*0.025,by+Math.cos(time*0.42+i)*0.02)
      const pulse=0.68+0.32*Math.sin(time*(0.85+i*0.14)+i*1.9)
      const rad=br*u*(0.92+0.14*pulse)
      ctx.save()
      ctx.globalAlpha=baseAlpha*(mode==='day'?0.22:0.15)*pulse
      const bg=ctx.createRadialGradient(pt[0],pt[1],0,pt[0],pt[1],rad)
      bg.addColorStop(0,mode==='day'?'rgba(255, 248, 210, 0.92)':'rgba(204, 242, 224, 0.78)')
      bg.addColorStop(1,'rgba(255, 248, 210, 0)')
      ctx.fillStyle=bg
      ctx.beginPath()
      ctx.arc(pt[0],pt[1],rad,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
    }
  }

  // Winter exclusive: delicate hand-drawn frost filigree etched lightly on upper-right pane corners
  if(season==='winter'){
    const frostPt=mapPt(0.08,0.09)
    ctx.save()
    ctx.translate(frostPt[0],frostPt[1])
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.28:0.34)
    drawHandDrawnSnowCrystal(ctx,16*u,mode==='day'?'#ffffff':'#dcebff',mode==='day'?'#b8d0ee':'#ffffff')
    ctx.translate(-34*u,24*u)
    drawHandDrawnSnowCrystal(ctx,10*u,mode==='day'?'#ffffff':'#dcebff',mode==='day'?'#b8d0ee':'#ffffff')
    ctx.restore()
  }

  // Gentle breeze-swaying seasonal botanical shadow cast onto the upper-right edge of the window light
  const leafSway=Math.sin(time*0.66)*0.065
  const branchPt=mapPt(0.14,0.16)
  ctx.save()
  ctx.translate(branchPt[0],branchPt[1])
  ctx.rotate(-0.40+leafSway)
  ctx.globalAlpha=baseAlpha*(mode==='day'?0.125:0.25)
  ctx.fillStyle=colors.shadow
  ctx.strokeStyle=colors.shadow
  ctx.lineWidth=(season==='summer'?3.2:2.2)*u
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(16*u,-16*u)
  ctx.quadraticCurveTo(-30*u,2*u,-88*u,42*u)
  ctx.moveTo(-40*u,15*u)
  ctx.quadraticCurveTo(-56*u,7*u,-68*u,6*u)
  ctx.moveTo(-22*u,4*u)
  ctx.quadraticCurveTo(-32*u,22*u,-46*u,36*u)
  ctx.stroke()

  if(season==='spring'){
    // Delicate 5-petal sakura blossom shadow clusters along the bough
    const clusters:[number,number,number][]=[
      [-24*u,10*u,10.5*u],[-52*u,24*u,12*u],[-42*u,38*u,9.5*u],[-76*u,34*u,10*u],[-64*u,7*u,8.5*u],
    ]
    for(const [cx,cy,cr] of clusters){
      for(let p=0;p<5;p++){
        const a=(p*Math.PI*2)/5+cx*0.03
        ctx.beginPath()
        ctx.ellipse(cx+Math.cos(a)*cr*0.58,cy+Math.sin(a)*cr*0.58,cr*0.48,cr*0.36,a,0,Math.PI*2)
        ctx.fill()
      }
    }
  }else if(season==='summer'){
    // Lush broad summer leaves casting soft shade
    const leaves:[number,number,number,number,number][]=[
      [-22*u,10*u,25*u,10.5*u,-0.32],
      [-56*u,24*u,23*u,9.5*u,0.24],
      [-40*u,44*u,20*u,8.8*u,-0.52],
      [-82*u,38*u,19*u,8.2*u,0.16],
      [-64*u,4*u,17*u,7.4*u,-0.18],
    ]
    for(const [lx,ly,lrx,lry,lrot] of leaves){
      ctx.beginPath()
      ctx.ellipse(lx,ly,lrx,lry,lrot,0,Math.PI*2)
      ctx.fill()
    }
  }else if(season==='autumn'){
    // Recognizable ginkgo fan leaf silhouettes swaying on the twig
    const fans:[number,number,number,number][]=[
      [-28*u,12*u,15*u,-0.45],[-60*u,26*u,14*u,0.32],[-44*u,39*u,13*u,-0.78],[-80*u,36*u,12.5*u,0.15],
    ]
    for(const [fx,fy,fr,frot] of fans){
      ctx.save()
      ctx.translate(fx,fy)
      ctx.rotate(frot)
      ctx.beginPath()
      ctx.moveTo(0,fr*0.5)
      ctx.quadraticCurveTo(-fr*0.6,0,-fr*0.92,-fr*0.42)
      ctx.quadraticCurveTo(-fr*0.42,-fr*0.92,0,-fr*0.46)
      ctx.quadraticCurveTo(fr*0.42,-fr*0.92,fr*0.92,-fr*0.42)
      ctx.quadraticCurveTo(fr*0.6,0,0,fr*0.5)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }else{
    // Winter: slender bare twig with 3 tiny soft frost buds
    for(const [bx,by] of [[-32*u,13*u],[-62*u,26*u],[-84*u,39*u]]){
      ctx.beginPath()
      ctx.ellipse(bx,by,5.5*u,3.2*u,-0.3,0,Math.PI*2)
      ctx.fill()
    }
  }
  ctx.restore()
  ctx.restore()
  ctx.restore()
}

// ---------- Layer 3: Cozy Hand-Drawn Floor-Mat Corner Vignettes (open right-side edges only, never cluttering sidebar!) ----------

function drawSeasonFloorVignette(
  ctx:CanvasRenderingContext2D,
  width:number,
  topbarBottom:number,
  footerTop:number,
  u:number,
  mode:'day'|'night',
  season:SiameseSeason,
  palette:SiameseCanvasPalette,
){
  if(width<260||footerTop-topbarBottom<180)return
  const baseAlpha=ctx.globalAlpha
  const playTop=Math.max(0,topbarBottom)
  const floorY=Math.min(footerTop-12*u,Math.max(playTop+140,footerTop-12*u))
  ctx.save()

  if(season==='spring'){
    // Cozy resting hand-drawn sakura blossoms & scattered petals tucked into the sunlit lower-right & upper-right corners
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.62:0.46)
    drawHandDrawnSakuraBlossom(ctx,width-58*u,floorY-22*u,12.5*u,0.28,mode,palette)
    drawHandDrawnSakuraBlossom(ctx,width-92*u,floorY-9*u,8.5*u,-0.45,mode,palette)
    drawHandDrawnSakuraBlossom(ctx,width-44*u,playTop+96*u,9.5*u,0.62,mode,palette)
    const restPetals:[number,number,number,number][]=[
      [width-136*u,floorY-14*u,5.8*u,0.65],
      [width-215*u,floorY-10*u,5.2*u,-0.82],
      [width-78*u,floorY-46*u,5.0*u,1.12],
      [width-106*u,playTop+132*u,5.4*u,-0.4],
    ]
    const pFill=mode==='day'?'#fff3f6':'#4d3f64'
    const pBlush=mode==='day'?'rgba(247, 184, 202, 0.72)':'rgba(232, 166, 194, 0.48)'
    for(const [px,py,pr,prot] of restPetals){
      ctx.save()
      ctx.translate(px,py)
      ctx.rotate(prot)
      drawHandDrawnSakuraPetal(ctx,pr,pFill,pBlush,palette.outline,0.42)
      ctx.restore()
    }
  }else if(season==='summer'){
    // Fresh hand-drawn clover & tiny white daisy nestled near the sunlit corner
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.58:0.44)
    drawHandDrawnCloverAndDaisy(ctx,width-66*u,floorY-18*u,u*0.86,mode,palette)
    // Soft resting pastel dew-bubble near the sunlit mat corner
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.44:0.32)
    drawHandDrawnBubble(ctx,width-114*u,floorY-22*u,7.5*u,mode,palette)
  }else if(season==='autumn'){
    // Organic cluster of hand-drawn golden ginkgo & persimmon maple leaves resting on the sunlit floor corner
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.62:0.48)
    const ginkgos:[number,number,number,number][]=[
      [width-62*u,floorY-18*u,12.5*u,-0.38],
      [width-124*u,floorY-11*u,9.8*u,0.52],
      [width-52*u,playTop+106*u,9.5*u,-0.74],
    ]
    for(const [gx,gy,gr,grot] of ginkgos){
      ctx.save()
      ctx.translate(gx,gy)
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(2*u,4*u,gr*0.86,gr*0.32,0,0,Math.PI*2)
      ctx.fill()
      ctx.rotate(grot)
      drawHandDrawnGinkgoLeaf(ctx,gr,mode,palette,true)
      ctx.restore()
    }
    const maples:[number,number,number,number][]=[
      [width-88*u,floorY-28*u,11*u,0.44],
      [width-196*u,floorY-12*u,8.8*u,-0.58],
    ]
    for(const [mx,my,mr,mrot] of maples){
      ctx.save()
      ctx.translate(mx,my)
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(1.5*u,3.5*u,mr*0.8,mr*0.3,0,0,Math.PI*2)
      ctx.fill()
      ctx.rotate(mrot)
      drawHandDrawnMapleLeaf(ctx,mr,mode,palette)
      ctx.restore()
    }
  }else{
    // Winter: delicate hand-drawn snow-crystals & fluffy cozy snow-puffs tucked gently into outer corners
    const snowFill=mode==='day'?'#ffffff':'#dce8fa'
    const snowShade=mode==='day'?'rgba(176, 202, 236, 0.36)':'rgba(128, 162, 214, 0.34)'
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.64:0.46)
    const puffs:[number,number,number,number][]=[
      [width-54*u,floorY-8*u,26*u,10*u],
      [width-86*u,floorY-5*u,17*u,7*u],
    ]
    for(const [px,py,prx,pry] of puffs){
      ctx.save()
      ctx.translate(px,py)
      ctx.fillStyle=snowFill
      ctx.beginPath()
      ctx.ellipse(0,0,prx,pry,0,0,Math.PI*2)
      ctx.fill()
      ctx.save()
      ctx.clip()
      ctx.fillStyle=snowShade
      ctx.beginPath()
      ctx.ellipse(prx*0.18,pry*0.42,prx*0.92,pry*0.66,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle=palette.outline
      ctx.globalAlpha*=0.46
      ctx.lineWidth=1.5*u
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.ellipse(0,0,prx,pry,0,Math.PI*1.08,Math.PI*1.92)
      ctx.stroke()
      ctx.restore()
    }
    ctx.globalAlpha=baseAlpha*(mode==='day'?0.48:0.44)
    ctx.save()
    ctx.translate(width-124*u,floorY-18*u)
    drawHandDrawnSnowCrystal(ctx,8.5*u,mode==='day'?'#8baad4':'#d4e6ff',palette.outline)
    ctx.restore()
    ctx.save()
    ctx.translate(width-46*u,floorY-46*u)
    drawHandDrawnSnowCrystal(ctx,6.5*u,mode==='day'?'#8baad4':'#d4e6ff',palette.outline)
    ctx.restore()
  }

  ctx.restore()
}

// ---------- Layer 5: Delicate Hand-Drawn Airborne Seasonal Drift ----------

function drawSeasonDriftElements(
  ctx:CanvasRenderingContext2D,
  width:number,
  topbarBottom:number,
  footerTop:number,
  time:number,
  u:number,
  mode:'day'|'night',
  season:SiameseSeason,
  palette:SiameseCanvasPalette,
){
  const baseAlpha=ctx.globalAlpha
  const playTop=Math.max(0,topbarBottom)
  const playH=Math.max(160,footerTop-playTop)
  const spanW=Math.max(200,width)
  const colors=siameseSeasonPalettes[mode==='day'?'light':'dark'][season]
  ctx.save()

  if(season==='spring'){
    // 9 airy hand-drawn notched sakura petals tumbling slowly on an upper-right -> lower-left breeze
    const pFill=mode==='day'?'#fff1f5':'#4e4066'
    const pBlush=mode==='day'?'rgba(247, 178, 198, 0.78)':'rgba(236, 170, 198, 0.56)'
    for(let i=0;i<9;i++){
      const seed=i*23.7+1.9
      const speedY=7.5+(i%3)*2.4
      const speedX=-(5.2+(i%4)*1.6)
      const rawX=(0.24+((Math.sin(seed)*0.5+0.5)*0.82))*spanW+time*speedX+Math.sin(time*(0.62+i*0.05)+seed)*22*u
      const rawY=((Math.abs(Math.cos(seed*1.7)))*playH)+time*speedY
      const x=(((rawX%spanW)+spanW)%spanW)
      const y=playTop+(((rawY%playH)+playH)%playH)
      const flutter=Math.sin(time*(1.45+i*0.12)+seed)
      const rot=time*(0.35+(i%3)*0.14)+seed
      const sz=(4.6+(i%3)*1.35)*u
      ctx.save()
      ctx.translate(x,y)
      ctx.rotate(rot)
      ctx.scale(1,0.58+0.42*Math.abs(flutter))
      ctx.globalAlpha=baseAlpha*(mode==='day'?0.64:0.48)*(0.72+0.28*Math.sin(time*0.9+seed))
      drawHandDrawnSakuraPetal(ctx,sz,pFill,pBlush,palette.outline,0.44)
      ctx.restore()
    }
  }else if(season==='summer'){
    if(mode==='day'){
      // 5 dreamy translucent hand-drawn pastel soap bubbles rising lazily (echoing the bubble UI!)
      for(let i=0;i<5;i++){
        const seed=i*31.3+4.2
        const rawY=playH-(((time*(8.2+i*1.6)+seed*17)%playH+playH)%playH)
        const x=(0.30+i*0.155)*spanW+Math.sin(time*(0.55+i*0.08)+seed)*24*u
        const y=playTop+rawY
        const r=(6.8+(i%3)*3.4)*u
        const edgeFade=Math.sin(Math.min(1,Math.max(0,rawY/playH))*Math.PI)
        ctx.save()
        ctx.globalAlpha=baseAlpha*(0.24+0.34*edgeFade)
        drawHandDrawnBubble(ctx,x,y,r,mode,palette)
        ctx.restore()
      }
    }else{
      // 6 warm glowing hand-drawn fireflies drifting through the summer moonlight
      for(let i=0;i<6;i++){
        const fx=(0.44+i*0.095)*spanW+Math.sin(time*(0.38+i*0.08)+i*2.1)*30*u
        const fy=playTop+playH*(0.20+(i%3)*0.27)+Math.cos(time*(0.52+i*0.07)+i*1.4)*20*u
        const glow=0.26+0.52*(0.5+0.5*Math.sin(time*(1.4+i*0.28)+i*1.8))
        ctx.save()
        ctx.globalAlpha=baseAlpha*glow
        const fr=11.5*u
        const fg=ctx.createRadialGradient(fx,fy,0.8*u,fx,fy,fr)
        fg.addColorStop(0,palette.fireflyGlow)
        fg.addColorStop(1,'rgba(255, 226, 128, 0)')
        ctx.fillStyle=fg
        ctx.beginPath()
        ctx.arc(fx,fy,fr,0,Math.PI*2)
        ctx.fill()
        // Tiny fluttering translucent wings
        const flap=0.45+0.55*Math.abs(Math.sin(time*14+i*2.3))
        ctx.fillStyle='rgba(236, 244, 255, 0.42)'
        ctx.beginPath()
        ctx.ellipse(fx-2.4*u,fy-2.2*u,3.0*u,1.5*u*flap,-0.4,0,Math.PI*2)
        ctx.ellipse(fx+2.4*u,fy-2.2*u,3.0*u,1.5*u*flap,0.4,0,Math.PI*2)
        ctx.fill()
        ctx.fillStyle=palette.fireflyCore
        ctx.beginPath()
        ctx.arc(fx,fy,2.0*u,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }
    }
  }else if(season==='autumn'){
    // 8 hand-drawn ginkgo & maple leaves rocking gently down-left in the amber autumn breeze
    for(let i=0;i<8;i++){
      const seed=i*19.9+7.4
      const speedY=9.2+(i%3)*2.8
      const speedX=-(6.2+(i%3)*2.0)
      const rawX=(0.28+((Math.sin(seed)*0.5+0.5)*0.78))*spanW+time*speedX+Math.sin(time*(0.75+i*0.06)+seed)*26*u
      const rawY=((Math.abs(Math.sin(seed*1.9)))*playH)+time*speedY
      const x=(((rawX%spanW)+spanW)%spanW)
      const y=playTop+(((rawY%playH)+playH)%playH)
      const swayRot=Math.sin(time*(1.35+i*0.09)+seed)*0.65+(i%2===0?-0.2:0.25)
      const sz=(6.4+(i%3)*1.6)*u
      ctx.save()
      ctx.translate(x,y)
      ctx.rotate(swayRot)
      ctx.globalAlpha=baseAlpha*(mode==='day'?0.58:0.46)*(0.76+0.24*Math.sin(time*0.8+seed))
      if(i%3===0)drawHandDrawnMapleLeaf(ctx,sz,mode,palette)
      else drawHandDrawnGinkgoLeaf(ctx,sz,mode,palette,true)
      ctx.restore()
    }
  }else{
    // 12 gentle hand-drawn snowflakes (delicate 6-branch crystals + soft powdery puffs) drifting diagonally
    const crystalCol=mode==='day'?'#8baad4':'#dceaff'
    const puffCol=mode==='day'?'#ffffff':'#eaf3ff'
    for(let i=0;i<12;i++){
      const seed=i*17.1+11.3
      const speedY=11.5+(i%4)*3.2
      const speedX=-(4.0+(i%3)*1.8)
      const rawX=(0.14+((Math.sin(seed)*0.5+0.5)*0.90))*spanW+time*speedX+Math.sin(time*(0.52+i*0.04)+seed)*16*u
      const rawY=((Math.abs(Math.cos(seed*2.1)))*playH)+time*speedY
      const x=(((rawX%spanW)+spanW)%spanW)
      const y=playTop+(((rawY%playH)+playH)%playH)
      const twinkle=0.68+0.32*Math.sin(time*1.1+seed)
      ctx.save()
      ctx.translate(x,y)
      if(i%3===0){
        ctx.rotate(time*0.24+seed)
        ctx.globalAlpha=baseAlpha*(mode==='day'?0.46:0.54)*twinkle
        drawHandDrawnSnowCrystal(ctx,(4.6+(i%2)*1.9)*u,crystalCol,palette.outline)
      }else{
        const r=(2.0+(i%3)*0.95)*u
        ctx.globalAlpha=baseAlpha*(mode==='day'?0.64:0.56)*twinkle
        ctx.fillStyle=puffCol
        ctx.beginPath()
        ctx.arc(0,0,r,0,Math.PI*2)
        ctx.fill()
        if(mode==='day'){
          ctx.strokeStyle=colors.detail
          ctx.lineWidth=0.75*u
          ctx.globalAlpha*=0.45
          ctx.stroke()
        }
      }
      ctx.restore()
    }
  }

  // Subtle ambient sunlit / moonlit dust motes floating inside the upper-right light patch
  for(const st of PLANAR_MOTE_SEEDS){
    const sx=st.nx*width+Math.sin(time*0.34+st.phase)*8*u
    const sy=playTop+st.ny*playH+Math.cos(time*0.28+st.phase)*6*u
    const twinkle=0.14+0.34*(0.5+0.5*Math.sin(time*st.speed+st.phase))
    ctx.save()
    ctx.globalAlpha=baseAlpha*twinkle
    if(mode==='day'){
      const mr=Math.max(1.2,st.r*3.2*u)
      const mg=ctx.createRadialGradient(sx,sy,0.4*u,sx,sy,mr)
      mg.addColorStop(0,colors.highlight)
      mg.addColorStop(1,'rgba(255, 240, 200, 0)')
      ctx.fillStyle=mg
      ctx.beginPath()
      ctx.arc(sx,sy,mr,0,Math.PI*2)
      ctx.fill()
      ctx.fillStyle='#fffcf5'
      ctx.beginPath()
      ctx.arc(sx,sy,Math.max(0.6,st.r*0.72*u),0,Math.PI*2)
      ctx.fill()
    }else{
      ctx.fillStyle=colors.highlight
      ctx.beginPath()
      ctx.arc(sx,sy,Math.max(0.6,st.r*u),0,Math.PI*2)
      ctx.fill()
    }
    ctx.restore()
  }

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
  const baseAlpha=ctx.globalAlpha

  // 1) Airy corner seasonal watercolor glaze
  drawSeasonWatercolorWash(ctx,width,height,'night',season)

  // 2) Oblique cool moonlight streaming through an off-screen upper-right window onto the 2D floor plane
  drawWindowLightProjection(ctx,width,topbarBottom,footerTop,time,u,'night',season)

  // 3) Cozy hand-drawn floor-mat seasonal corner vignettes
  drawSeasonFloorVignette(ctx,width,topbarBottom,footerTop,u,'night',season,palette)

  // 4) Cozy warm bedside night-light halo gently breathing in the bottom-right sleeping corner (extra snug in winter!)
  ctx.save()
  ctx.globalAlpha=baseAlpha
  const lampX=Math.max(140,width-136*u)
  const lampY=Math.min(height-24,footerTop-36*u)
  const lampPulse=0.90+0.10*Math.sin(time*0.85)
  const lampBoost=season==='winter'?1.28:(season==='autumn'?1.15:1.0)
  const lampR=Math.max(20,168*u*lampPulse*(season==='winter'?1.08:1.0))
  const lampGrad=ctx.createRadialGradient(lampX,lampY,6*u,lampX,lampY,lampR)
  lampGrad.addColorStop(0,'rgba(255, 214, 150, '+(0.115*lampBoost)+')')
  lampGrad.addColorStop(0.48,'rgba(248, 198, 134, '+(0.044*lampBoost)+')')
  lampGrad.addColorStop(1,'rgba(248, 198, 134, 0)')
  ctx.fillStyle=lampGrad
  ctx.beginPath()
  ctx.arc(lampX,lampY,lampR,0,Math.PI*2)
  ctx.fill()
  ctx.restore()

  // 5) Delicate hand-drawn seasonal airborne drift & moonlit dust motes
  drawSeasonDriftElements(ctx,width,topbarBottom,footerTop,time,u,'night',season,palette)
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
  // 1) Airy corner seasonal watercolor glaze (preserves crisp warm rice-paper center)
  drawSeasonWatercolorWash(ctx,width,height,'day',season)

  // 2) Warm morning/afternoon sunlight streaming through an off-screen upper-right window onto the 2D plane
  drawWindowLightProjection(ctx,width,topbarBottom,footerTop,time,u,'day',season)

  // 3) Cozy hand-drawn floor-mat seasonal corner vignettes
  drawSeasonFloorVignette(ctx,width,topbarBottom,footerTop,u,'day',season,palette)

  // 4) Delicate hand-drawn seasonal airborne drift (sakura petals / pastel bubbles / ginkgo & maple / snowflakes)
  drawSeasonDriftElements(ctx,width,topbarBottom,footerTop,time,u,'day',season,palette)
}

export interface SeasonalFaller{
  kind:'petal'|'ginkgo'|'maple'|'snow'
  x:number
  y:number
  vx:number
  vy:number
  rot:number
  vrot:number
  size:number
  swayPhase:number
  swayAmp:number
  alpha:number
  settled:boolean
  ledgeId:number
  relX:number
  stackY:number
  settleTimer:number
  detached:boolean
  targetLedgeId?:number
  fadeIn?:number
}

export interface SnowLedgeState{
  id:number
  anchorId?:number
  x:number
  y:number
  width:number
  height?:number
  bins:number[]
  glints:number[]
  tag?:'carrier'|'bowl'
}

export function drawSeasonalAccumulation(
  ctx:CanvasRenderingContext2D,
  fallers:SeasonalFaller[],
  snowLedges:SnowLedgeState[],
  u:number,
  time:number,
  mode:'day'|'night',
  palette:SiameseCanvasPalette,
){
  const baseAlpha=ctx.globalAlpha
  ctx.save()

  // 1) Puffy hand-drawn snowdrifts resting directly on UI control top edges (continuous height-field per ledge)
  const snowFill=mode==='day'?'#fffefe':'#dce8fa'
  const snowShade=mode==='day'?'rgba(174, 204, 240, 0.36)':'rgba(116, 150, 204, 0.38)'
  const snowRim=mode==='day'?'rgba(150, 144, 142, 0.44)':'rgba(162, 184, 224, 0.50)'
  for(const ledge of snowLedges){
    const n=ledge.bins.length
    if(n<2||ledge.width<24)continue
    const pad=Math.min(10,ledge.width*0.09)
    const span=ledge.width-pad*2
    if(span<=8)continue
    const step=span/(n-1)
    const bx=(idx:number)=>ledge.x+pad+idx*step

    let i=0
    while(i<n){
      while(i<n&&ledge.bins[i]<=0.35)i++
      if(i>=n)break
      const start=i
      while(i<n&&ledge.bins[i]>0.35)i++
      const end=i-1

      const leftEdge=bx(Math.max(0,start-1))
      const rightEdge=bx(Math.min(n-1,end+1))
      const pts:[number,number][]=[]
      pts.push([leftEdge,ledge.y+0.8])
      for(let k=start;k<=end;k++){
        const edgeFrac=Math.min(k,n-1-k)/Math.max(1,Math.min(2,n*0.25))
        const taper=Math.min(1,0.45+0.55*edgeFrac)
        const h=ledge.bins[k]*taper
        pts.push([bx(k),ledge.y-h])
      }
      pts.push([rightEdge,ledge.y+0.8])

      ctx.save()
      ctx.globalAlpha=baseAlpha*(mode==='day'?0.94:0.86)
      ctx.beginPath()
      ctx.moveTo(pts[0][0],pts[0][1])
      for(let p=1;p<pts.length-1;p++){
        const mx=(pts[p][0]+pts[p+1][0])*0.5
        const my=(pts[p][1]+pts[p+1][1])*0.5
        ctx.quadraticCurveTo(pts[p][0],pts[p][1],mx,my)
      }
      const lastPt=pts[pts.length-1]
      ctx.lineTo(lastPt[0],lastPt[1])
      // Soft pillowy bottom lip hugging the control's top border
      const dip=Math.min(3.0,1.4+(end-start+1)*0.16)
      ctx.quadraticCurveTo((leftEdge+rightEdge)*0.5,ledge.y+dip,pts[0][0],pts[0][1])
      ctx.closePath()

      ctx.fillStyle=snowFill
      ctx.fill()

      // Soft pale-blue snow underside shading clipped inside the snowdrift
      ctx.save()
      ctx.clip()
      ctx.fillStyle=snowShade
      ctx.fillRect(leftEdge-2,ledge.y-1.6,rightEdge-leftEdge+4,dip+4)
      ctx.restore()

      // Cozy hand-drawn rounded outline along the puffy snow crest
      ctx.strokeStyle=snowRim
      ctx.lineWidth=Math.max(1.0,1.35*u)
      ctx.lineCap='round'
      ctx.lineJoin='round'
      ctx.beginPath()
      ctx.moveTo(pts[0][0],pts[0][1])
      for(let p=1;p<pts.length-1;p++){
        const mx=(pts[p][0]+pts[p+1][0])*0.5
        const my=(pts[p][1]+pts[p+1][1])*0.5
        ctx.quadraticCurveTo(pts[p][0],pts[p][1],mx,my)
      }
      ctx.lineTo(lastPt[0],lastPt[1])
      ctx.stroke()

      // Subtle sparkling snow glints on thicker peaks
      for(let k=start;k<=end;k+=3){
        if(ledge.bins[k]<4.2)continue
        const phase=ledge.glints[k]??0
        const tw=0.5+0.5*Math.sin(time*2.2+phase)
        if(tw<0.72)continue
        ctx.save()
        ctx.translate(bx(k),ledge.y-ledge.bins[k]*0.62)
        ctx.globalAlpha=baseAlpha*(tw-0.62)*1.4
        ctx.fillStyle='#ffffff'
        ctx.beginPath()
        ctx.arc(0,0,1.25*u,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
  }

  // 2) Settled & actively falling seasonal petals, autumn leaves, and snowflakes
  const petalFill=mode==='day'?'#fff2f6':'#52436c'
  const petalBlush=mode==='day'?'rgba(247, 178, 198, 0.80)':'rgba(238, 174, 202, 0.58)'
  const crystalCol=mode==='day'?'#8baad4':'#dceaff'
  const snowPuffCol=mode==='day'?'#ffffff':'#eaf3ff'

  for(const f of fallers){
    if(f.alpha<=0.02)continue
    ctx.save()
    ctx.translate(f.x,f.y)
    ctx.globalAlpha=baseAlpha*f.alpha

    if(f.settled){
      // Soft contact shadow directly underneath the settled petal/leaf on the control top edge
      const settleEase=Math.min(1,f.settleTimer/0.32)
      const rock=Math.sin((1-settleEase)*Math.PI*2)*0.12*(1-settleEase)
      ctx.fillStyle=palette.shadow
      ctx.beginPath()
      ctx.ellipse(0,f.size*0.35,f.size*0.86,Math.max(1.2,f.size*0.26),0,0,Math.PI*2)
      ctx.fill()
      ctx.rotate(f.rot+rock)
      ctx.scale(1,0.72)
    }else{
      ctx.rotate(f.rot)
      if(f.kind==='petal'){
        ctx.scale(1,0.58+0.42*Math.abs(Math.sin(f.swayPhase*1.3)))
      }
    }

    if(f.kind==='petal'){
      drawHandDrawnSakuraPetal(ctx,f.size,petalFill,petalBlush,palette.outline,0.50)
    }else if(f.kind==='ginkgo'){
      drawHandDrawnGinkgoLeaf(ctx,f.size,mode,palette,true)
    }else if(f.kind==='maple'){
      drawHandDrawnMapleLeaf(ctx,f.size,mode,palette)
    }else{
      if(f.size>=3.6*u){
        drawHandDrawnSnowCrystal(ctx,f.size,crystalCol,palette.outline)
      }else{
        ctx.fillStyle=snowPuffCol
        ctx.beginPath()
        ctx.arc(0,0,Math.max(1.2,f.size),0,Math.PI*2)
        ctx.fill()
        if(mode==='day'){
          ctx.strokeStyle=palette.outline
          ctx.globalAlpha*=0.42
          ctx.lineWidth=0.75*u
          ctx.stroke()
        }
      }
    }
    ctx.restore()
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

export function drawMoonBell(ctx:CanvasRenderingContext2D,u:number,palette:SiameseCanvasPalette,swing=0){
  ctx.save()
  ctx.scale(u,u)
  ctx.lineCap='round'
  ctx.lineJoin='round'

  const outline=palette.outline

  // 1) Soft curved velvet cat collar strap with subtle satin highlight
  const traceCollar=()=>{
    ctx.beginPath()
    ctx.moveTo(-17.5,-2.8)
    ctx.quadraticCurveTo(0,3.2,17.5,-2.8)
  }
  ctx.strokeStyle=outline
  ctx.lineWidth=6.2
  traceCollar()
  ctx.stroke()

  ctx.strokeStyle=palette.bellCollar
  ctx.lineWidth=3.9
  traceCollar()
  ctx.stroke()

  ctx.strokeStyle=palette.bellCollarHighlight
  ctx.lineWidth=0.95
  ctx.beginPath()
  ctx.moveTo(-14.5,-2.5)
  ctx.quadraticCurveTo(0,2.2,14.5,-2.5)
  ctx.stroke()

  // Cute tiny pastel ribbon bow knot centered on the collar above the bell
  ctx.fillStyle=palette.treatTubeStripe
  ctx.strokeStyle=outline
  ctx.lineWidth=1.15
  ctx.beginPath()
  ctx.ellipse(-3.6,0.4,3.1,1.8,-0.25,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(3.6,0.4,3.1,1.8,0.25,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle=palette.bellGold
  ctx.beginPath()
  ctx.arc(0,0.6,1.65,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()

  // 2) Swinging plump round golden jingle bell hanging from a dainty gold ring
  ctx.translate(0,2.4)
  ctx.rotate(swing)
  ctx.translate(0,-2.4)

  // Dainty gold jump-ring eyelet
  ctx.strokeStyle=outline
  ctx.lineWidth=2.3
  ctx.beginPath()
  ctx.arc(0,4.6,2.0,0,Math.PI*2)
  ctx.stroke()
  ctx.strokeStyle=palette.bellGold
  ctx.lineWidth=1.0
  ctx.stroke()

  const cx=0
  const cy=12.8
  const r=7.5

  // Soft warm metallic gold sphere fill with gentle radial sheen
  const goldGrad=ctx.createRadialGradient(cx-2.6,cy-2.8,1.0,cx,cy,r*1.12)
  goldGrad.addColorStop(0,palette.bellHighlight)
  goldGrad.addColorStop(0.45,palette.bellGold)
  goldGrad.addColorStop(1,palette.bellShade)
  ctx.fillStyle=goldGrad
  ctx.beginPath()
  ctx.arc(cx,cy,r,0,Math.PI*2)
  ctx.fill()

  // Clipped lower crescent shade + classic raised equatorial ridge band
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx,cy,r,0,Math.PI*2)
  ctx.clip()

  const bellAlpha=ctx.globalAlpha
  ctx.fillStyle=palette.bellShade
  ctx.globalAlpha=bellAlpha*0.46
  ctx.beginPath()
  ctx.ellipse(cx+2.4,cy+4.2,r*0.92,r*0.58,-0.22,0,Math.PI*2)
  ctx.fill()

  ctx.globalAlpha=bellAlpha
  // Soft highlight ridge above the equator seam
  ctx.strokeStyle=palette.bellHighlight
  ctx.lineWidth=1.6
  ctx.beginPath()
  ctx.moveTo(cx-r-0.5,cy-0.2)
  ctx.quadraticCurveTo(cx,cy+2.6,cx+r+0.5,cy-0.2)
  ctx.stroke()

  // Equator seam stroke
  ctx.strokeStyle=outline
  ctx.lineWidth=1.15
  ctx.beginPath()
  ctx.moveTo(cx-r-0.5,cy+0.8)
  ctx.quadraticCurveTo(cx,cy+3.5,cx+r+0.5,cy+0.8)
  ctx.stroke()
  ctx.restore()

  // Glossy curved specular highlight + tiny sparkle dot on upper-left cheek
  ctx.strokeStyle=palette.bubbleShine
  ctx.lineWidth=1.65
  ctx.beginPath()
  ctx.arc(cx,cy,r*0.64,Math.PI*1.08,Math.PI*1.42)
  ctx.stroke()
  ctx.fillStyle=palette.bubbleShine
  ctx.beginPath()
  ctx.arc(cx-3.6,cy-3.0,0.95,0,Math.PI*2)
  ctx.fill()

  // Cozy broken hand-drawn outer contour matching the Siamese cat art style
  ctx.strokeStyle=outline
  ctx.lineWidth=1.65
  ctx.beginPath()
  ctx.arc(cx,cy,r,0.16,Math.PI*1.86)
  ctx.stroke()

  // Classic cat jingle bell sound-slit & round keyhole dot on lower front
  ctx.strokeStyle=palette.bellOutline
  ctx.lineWidth=1.25
  ctx.beginPath()
  ctx.moveTo(cx-3.4,cy+4.2)
  ctx.quadraticCurveTo(cx,cy+5.1,cx+3.4,cy+4.2)
  ctx.stroke()
  ctx.fillStyle=palette.bellOutline
  ctx.beginPath()
  ctx.arc(cx,cy+4.5,1.55,0,Math.PI*2)
  ctx.fill()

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
  season:SiameseSeason
  mode:'day'|'night'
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
  const {season,mode}=bell

  ctx.save()
  ctx.lineCap='round'
  ctx.lineJoin='round'

  // 1) Narrative hand-drawn seasonal wooden branch growing from the left edge of the sidebar
  const bx0=bell.branchStartX-2
  const by0=bell.branchY-5*u
  const kx=bell.x
  const ky=bell.branchY
  const tipX=kx+23*u
  const tipY=ky-4*u
  const barkCol=season==='winter'
    ?(mode==='day'?'#b2a298':'#5c6782')
    :season==='autumn'
      ?(mode==='day'?'#bc8f6c':'#6c5864')
      :palette.wandStick

  // Main tapered branch body (outer hand-drawn stroke + warm bark fill + soft upper wood highlight)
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
  ctx.lineWidth=6.4*u
  traceMainBranch()
  ctx.stroke()

  ctx.strokeStyle=barkCol
  ctx.lineWidth=3.4*u
  traceMainBranch()
  ctx.stroke()

  ctx.save()
  ctx.globalAlpha*=0.34
  ctx.strokeStyle=mode==='day'?'#fff7ee':'#d8e2ff'
  ctx.lineWidth=1.1*u
  ctx.beginPath()
  ctx.moveTo(bx0+4*u,by0-1.2*u)
  ctx.quadraticCurveTo(bx0+(kx-bx0)*0.45,by0+5.2*u,kx-2*u,ky-1.2*u)
  ctx.stroke()
  ctx.restore()

  // Small upward secondary twig fork
  const forkX=bx0+(kx-bx0)*0.52
  const forkY=by0+4.2*u
  const forkTipX=forkX+16*u
  const forkTipY=forkY-13.5*u
  ctx.strokeStyle=palette.outline
  ctx.lineWidth=3.9*u
  ctx.beginPath()
  ctx.moveTo(forkX,forkY)
  ctx.quadraticCurveTo(forkX+6*u,forkY-8*u,forkTipX,forkTipY)
  ctx.stroke()
  ctx.strokeStyle=barkCol
  ctx.lineWidth=1.9*u
  ctx.stroke()

  // Helper for soft hand-drawn leaves on the branch
  const drawBranchLeaf=(lx:number,ly:number,rot:number,len:number,fill=palette.catnipFill,vein=palette.catnipVein)=>{
    ctx.save()
    ctx.translate(lx,ly)
    ctx.rotate(rot+leafSway)
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.quadraticCurveTo(len*0.42,-len*0.48,len,0)
    ctx.quadraticCurveTo(len*0.42,len*0.48,0,0)
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.5*u
    ctx.stroke()
    ctx.strokeStyle=vein
    ctx.lineWidth=1.05*u
    ctx.beginPath()
    ctx.moveTo(len*0.16,0)
    ctx.lineTo(len*0.76,0)
    ctx.stroke()
    ctx.restore()
  }

  if(season==='spring'){
    // Tender pale-green sprout + hand-drawn 5-petal sakura blossoms & tiny pink flower buds!
    drawBranchLeaf(forkTipX-7*u,forkTipY+5.5*u,-2.12,9.2*u)
    drawHandDrawnSakuraBlossom(ctx,forkTipX+1*u,forkTipY-1*u,7.6*u,0.22+leafSway*0.6,mode,palette)
    drawHandDrawnSakuraBlossom(ctx,tipX-1*u,tipY-1.5*u,6.8*u,-0.4+leafSway*0.7,mode,palette)
    const budFill=mode==='day'?'#f8c6d4':'#c88da6'
    for(const [bx,by,br] of [[forkX-6*u,forkY-2.5*u,2.7*u],[kx+10*u,ky-4.5*u,2.4*u]] as const){
      ctx.fillStyle=budFill
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.3*u
      ctx.beginPath()
      ctx.ellipse(bx,by,br*1.25,br*0.9,-0.45,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }
  }else if(season==='summer'){
    // Lush vibrant summer leaf clusters swaying gently in the warm breeze
    const deepLeaf=mode==='day'?'#8cc696':'#4d8572'
    drawBranchLeaf(forkTipX-1*u,forkTipY+1*u,-0.58,13.5*u,palette.catnipFill,palette.catnipVein)
    drawBranchLeaf(forkTipX-6*u,forkTipY+4.5*u,-2.05,10.8*u,deepLeaf,palette.catnipVein)
    drawBranchLeaf(forkX-4*u,forkY-2*u,-2.45,9.5*u,palette.catnipFill,palette.catnipVein)
    drawBranchLeaf(tipX-2*u,tipY+0.5*u,-0.28,12.5*u,palette.catnipFill,palette.catnipVein)
    drawBranchLeaf(tipX-9*u,tipY+1.5*u,0.52,9.6*u,deepLeaf,palette.catnipVein)
  }else if(season==='autumn'){
    // Hand-drawn golden ginkgo fan leaves & warm persimmon maple leaf clinging to the autumn twig
    const leaves:[number,number,number,number,'ginkgo'|'maple'][]=[
      [forkTipX+1*u,forkTipY-1*u,8.5*u,-0.45,'ginkgo'],
      [forkTipX-8*u,forkTipY+5*u,7.2*u,-1.45,'maple'],
      [tipX-1*u,tipY-1*u,8.0*u,0.35,'ginkgo'],
    ]
    for(const [lx,ly,lr,lrot,kind] of leaves){
      ctx.save()
      ctx.translate(lx,ly)
      ctx.rotate(lrot+leafSway*0.8)
      if(kind==='ginkgo')drawHandDrawnGinkgoLeaf(ctx,lr,mode,palette,true)
      else drawHandDrawnMapleLeaf(ctx,lr,mode,palette)
      ctx.restore()
    }
  }else{
    // Winter: cozy puffy hand-drawn snow-caps resting along the branch + tiny translucent icicles!
    const snowFill=mode==='day'?'#fffefe':'#dce8fa'
    const snowShade=mode==='day'?'rgba(174, 204, 240, 0.42)':'rgba(116, 150, 204, 0.40)'
    const snowCaps:[number,number,number,number,number][]=[
      [bx0+(kx-bx0)*0.34,by0+2.2*u,11*u,3.8*u,0.14],
      [forkTipX-3*u,forkTipY-1*u,6.4*u,3.2*u,-0.45],
      [kx+11*u,ky-4.2*u,7.6*u,3.2*u,-0.16],
    ]
    for(const [sx,sy,rx,ry,srot] of snowCaps){
      ctx.save()
      ctx.translate(sx,sy)
      ctx.rotate(srot)
      ctx.fillStyle=snowFill
      ctx.beginPath()
      ctx.ellipse(0,0,rx,ry,0,0,Math.PI*2)
      ctx.fill()
      ctx.save()
      ctx.clip()
      ctx.fillStyle=snowShade
      ctx.beginPath()
      ctx.ellipse(0,ry*0.55,rx,ry*0.7,0,0,Math.PI*2)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle=palette.outline
      ctx.lineWidth=1.3*u
      ctx.beginPath()
      ctx.ellipse(0,0,rx,ry,0,Math.PI*1.06,Math.PI*1.94)
      ctx.stroke()
      ctx.restore()
    }
    ctx.save()
    ctx.fillStyle=mode==='day'?'rgba(218, 236, 255, 0.85)':'rgba(196, 222, 255, 0.72)'
    ctx.strokeStyle=palette.outline
    ctx.lineWidth=1.1*u
    for(const [ix,iy,ih] of [[bx0+(kx-bx0)*0.38,by0+7.2*u,7.5*u],[kx+13*u,ky-0.2*u,6.0*u]] as const){
      ctx.beginPath()
      ctx.moveTo(ix-1.8*u,iy)
      ctx.lineTo(ix,iy+ih)
      ctx.lineTo(ix+1.8*u,iy)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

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

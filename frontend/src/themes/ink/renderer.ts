import type {InkPalette} from './palette'
import {loadInkBrushes,sampleInkPineSilhouettes} from './decoration-atlas'
import {blendInkFields,blendInkLandscape,buildInkField,continueInkLandscape,inkBoatPosition,inkGeometryKey,inkMountainSceneBounds,inkPineOcclusion,paintInkCompanion,planInkBoats,planInkLandscape,type InkCompanionPaint,type InkField,type InkLandscapePlan,type InkPineSilhouettes,type InkRect} from './decorations'
export type {InkRect} from './decorations'

export const inkEntryTiming={drop:620,ripple:1050,spread:920,filled:2380,reveal:1650} as const

// A small, canvas-local wake of pigment follows the pointer. It deliberately
// stays separate from the cached landscape so a mouse pass never repaints the
// mountains, water or protection field. The moving blobs use velocity and a
// soft radial edge to suggest the wet, feathered ink in Art-Of-Ink while
// remaining cheap when the pointer is idle.
export function createInkPointerRenderer(canvas:HTMLCanvasElement,palette:InkPalette){
  const context=canvas.getContext('2d',{alpha:true})
  if(!context)throw Error('Ink pointer canvas unavailable')
  const ctx=context
  const simulation=document.createElement('canvas'),simCtx=simulation.getContext('2d',{alpha:true})
  if(!simCtx)throw Error('Ink fluid surface unavailable')
  let width=1,height=1,gridWidth=1,gridHeight=1,frame=0,last=0,active=false,enabled=true,disposed=false
  let density=new Float32Array(0),nextDensity=new Float32Array(0),velocityX=new Float32Array(0),velocityY=new Float32Array(0),pixelBuffer:ImageData|null=null
  let pendingX=0,pendingY=0,pendingVx=0,pendingVy=0,pendingStrength=1,pending=false
  let ink=palette.near
  const rgb=(hex:string)=>[0,2,4].map(index=>parseInt(hex.slice(index+1,index+3),16))
  const index=(x:number,y:number)=>y*gridWidth+x
  const sample=(values:Float32Array,x:number,y:number)=>{
    x=Math.max(0,Math.min(gridWidth-1,x));y=Math.max(0,Math.min(gridHeight-1,y))
    const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(gridWidth-1,x0+1),y1=Math.min(gridHeight-1,y0+1),fx=x-x0,fy=y-y0
    return values[index(x0,y0)]*(1-fx)*(1-fy)+values[index(x1,y0)]*fx*(1-fy)+values[index(x0,y1)]*(1-fx)*fy+values[index(x1,y1)]*fx*fy
  }
  const resize=(nextWidth:number,nextHeight:number)=>{
    width=Math.max(1,Math.round(nextWidth));height=Math.max(1,Math.round(nextHeight))
    const ratio=Math.min(devicePixelRatio||1,1,Math.sqrt(360_000/(width*height)))
    const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio))
    if(canvas.width!==pixelWidth)canvas.width=pixelWidth
    if(canvas.height!==pixelHeight)canvas.height=pixelHeight
    ctx.setTransform(pixelWidth/width,0,0,pixelHeight/height,0,0);ctx.imageSmoothingEnabled=true
    const scale=Math.min(8,Math.max(5,Math.sqrt((width*height)/16_000)))
    const nextGridWidth=Math.max(48,Math.min(180,Math.round(width/scale))),nextGridHeight=Math.max(32,Math.min(120,Math.round(height/scale)))
    if(nextGridWidth!==gridWidth||nextGridHeight!==gridHeight){
      gridWidth=nextGridWidth;gridHeight=nextGridHeight
      density=new Float32Array(gridWidth*gridHeight);nextDensity=new Float32Array(density.length);velocityX=new Float32Array(density.length);velocityY=new Float32Array(density.length)
      simulation.width=gridWidth;simulation.height=gridHeight
      simCtx.imageSmoothingEnabled=true
    }
    canvas.dataset.pointerInkWidth=String(width);canvas.dataset.pointerInkHeight=String(height)
  }
  const draw=(now:number)=>{
    if(disposed)return
    const dt=Math.min(.035,last?(now-last)/1000:.016);last=now
    if(enabled&&pending){
      const gx=pendingX/Math.max(1,width)*(gridWidth-1),gy=pendingY/Math.max(1,height)*(gridHeight-1)
      const radius=Math.max(2.2,Math.min(6.5,Math.hypot(pendingVx,pendingVy)*.0025+2.5))
      const forceX=Math.max(-7,Math.min(7,pendingVx*.012)),forceY=Math.max(-7,Math.min(7,pendingVy*.012))
      const forceLength=Math.hypot(forceX,forceY),axisX=forceLength>.001?forceX/forceLength:1,axisY=forceLength>.001?forceY/forceLength:0
      for(let y=Math.max(1,Math.floor(gy-radius));y<=Math.min(gridHeight-2,Math.ceil(gy+radius));y++)for(let x=Math.max(1,Math.floor(gx-radius));x<=Math.min(gridWidth-2,Math.ceil(gx+radius));x++){
        const dx=x-gx,dy=y-gy,along=dx*axisX+dy*axisY,across=dx*axisY-dy*axisX
        const distance=Math.sqrt((along/(radius*(1+Math.min(1.8,forceLength*.34))))**2+(across/radius)**2),weight=Math.max(0,1-distance*distance)
        const at=index(x,y);density[at]=Math.min(1,density[at]+weight*.22*pendingStrength);velocityX[at]+=forceX*weight*pendingStrength;velocityY[at]+=forceY*weight*pendingStrength
      }
      pending=false
    }
    let total=0
    const damping=Math.pow(.988,dt*60),velocityDamping=Math.pow(.86,dt*60)
    for(let y=1;y<gridHeight-1;y++)for(let x=1;x<gridWidth-1;x++){
      const at=index(x,y),vx=velocityX[at],vy=velocityY[at]
      const backX=x-vx*dt*9,backY=y-vy*dt*9
      const advected=sample(density,backX,backY)
      const neighbor=(density[index(x-1,y)]+density[index(x+1,y)]+density[index(x,y-1)]+density[index(x,y+1)])*.25
      nextDensity[at]=Math.min(1,(advected*.82+neighbor*.18)*damping)
      const curl=(velocityY[index(x+1,y)]-velocityY[index(x-1,y)]-velocityX[index(x,y+1)]+velocityX[index(x,y-1)])*.5
      velocityX[at]=(velocityX[index(x-1,y)]+velocityX[index(x+1,y)]+velocityX[index(x,y-1)]+velocityX[index(x,y+1)])*.05+vx*velocityDamping*.8-curl*.035
      velocityY[at]=(velocityY[index(x-1,y)]+velocityY[index(x+1,y)]+velocityY[index(x,y-1)]+velocityY[index(x,y+1)])*.05+vy*velocityDamping*.8+curl*.035
      total+=nextDensity[at]
    }
    const swap=density;density=nextDensity;nextDensity=swap
    ctx.clearRect(0,0,width,height)
    const [r,g,b]=rgb(ink),pixels=pixelBuffer??(pixelBuffer=simCtx.createImageData(gridWidth,gridHeight))
    for(let y=0;y<gridHeight;y++)for(let x=0;x<gridWidth;x++){
      const value=Math.max(0,Math.min(1,density[index(x,y)])),grain=.79+.16*Math.sin(x*12.73+y*7.91)+.05*Math.sin(x*31.7-y*18.2)
      const alpha=Math.min(180,Math.round(value*255*grain))
      const at=(y*gridWidth+x)*4;pixels.data[at]=r;pixels.data[at+1]=g;pixels.data[at+2]=b;pixels.data[at+3]=alpha
    }
    simCtx.putImageData(pixels,0,0);ctx.drawImage(simulation,0,0,width,height)
    const alive=total>0.025||pending
    canvas.dataset.pointerInkCount=String(Math.round(total*100));canvas.dataset.pointerInkActive=String(alive)
    if(active&&alive)frame=requestAnimationFrame(draw)
    else {active=false;if(!alive){ctx.clearRect(0,0,width,height);canvas.dataset.pointerInkCount='0';canvas.dataset.pointerInkActive='false'}}
  }
  const wake=()=>{if(disposed||!enabled)return;if(!active){active=true;last=performance.now();frame=requestAnimationFrame(draw)}}
  return {
    resize,
    move(x:number,y:number,velocityX:number,velocityY:number,strength=1){if(disposed||!enabled||!Number.isFinite(x)||!Number.isFinite(y))return;pendingX=x;pendingY=y;pendingVx=velocityX;pendingVy=velocityY;pendingStrength=Math.max(.12,Math.min(1,strength));pending=true;canvas.dataset.pointerInkActive='true';wake()},
    reset(){density.fill(0);nextDensity.fill(0);velocityX.fill(0);velocityY.fill(0);pending=false;pendingStrength=1;active=false;cancelAnimationFrame(frame);ctx.clearRect(0,0,width,height);canvas.dataset.pointerInkActive='false'},
    setPalette(next:InkPalette){ink=next.near},
    setMotion(next:boolean){enabled=next;if(!next){active=false;cancelAnimationFrame(frame);density.fill(0);nextDensity.fill(0);velocityX.fill(0);velocityY.fill(0);pending=false;pendingStrength=1;ctx.clearRect(0,0,width,height)}},
    dispose(){disposed=true;active=false;cancelAnimationFrame(frame);density=new Float32Array(0);nextDensity=new Float32Array(0);velocityX=new Float32Array(0);velocityY=new Float32Array(0);ctx.clearRect(0,0,width,height);canvas.dataset.pointerInkActive='false'},
  }
}
// A transient 2D surface stays above the scene background through the theme
// commit. It uses no terrain/brush textures and stops as soon as ink fills it.
export function createInkEntryRenderer(canvas:HTMLCanvasElement,palette:InkPalette,onFilled:()=>void){
  const context=canvas.getContext('2d',{alpha:true})
  if(!context)throw Error('Ink entrance canvas unavailable')
  const ctx=context
  let width=1,height=1,frame=0,started=0,last=0,elapsed=0,active=false,disposed=false,filled=false
  const phase=Math.random()*Math.PI*2
  const clamp=(value:number)=>Math.max(0,Math.min(1,value))
  const outline=(x:number,y:number,radius:number)=>{
    ctx.beginPath()
    for(let i=0;i<=144;i++){
      const angle=i/144*Math.PI*2
      const edge=1+Math.sin(angle*5+phase)*.045+Math.sin(angle*11-phase)*.022+Math.cos(angle*23+phase)*.008
      const px=x+Math.cos(angle)*radius*edge,py=y+Math.sin(angle)*radius*edge
      if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py)
    }
    ctx.closePath()
  }
  const draw=()=>{
    if(disposed)return
    ctx.clearRect(0,0,width,height)
    const x=width*.56,y=height*.41
    const impact=elapsed-inkEntryTiming.drop
    if(impact>=0){
      ctx.strokeStyle=palette.entryRipple
      for(let i=0;i<3;i++){
        const t=clamp((impact-i*135)/inkEntryTiming.ripple)
        if(t<=0||t>=1)continue
        const radius=(18+t*Math.min(width,height)*.38)
        ctx.globalAlpha=Math.pow(1-t,1.5)*.8;ctx.lineWidth=1.6-t*.8
        ctx.beginPath();ctx.ellipse(x,y,radius,radius*.46,0,0,Math.PI*2);ctx.stroke()
      }
    }
    ctx.globalAlpha=1;ctx.fillStyle=palette.entryInk
    if(elapsed<inkEntryTiming.drop){
      const t=clamp(elapsed/inkEntryTiming.drop),cy=-28+(y+28)*t*t
      ctx.beginPath();ctx.moveTo(x,cy-22)
      ctx.bezierCurveTo(x-3,cy-13,x-10,cy-5,x-10,cy+2)
      ctx.bezierCurveTo(x-10,cy+15,x+10,cy+15,x+10,cy+2)
      ctx.bezierCurveTo(x+10,cy-5,x+3,cy-13,x,cy-22);ctx.fill()
      ctx.strokeStyle=palette.entryRipple;ctx.lineWidth=1.2;ctx.globalAlpha=.5
      ctx.beginPath();ctx.moveTo(x-4,cy-5);ctx.quadraticCurveTo(x-7,cy,x-4,cy+6);ctx.stroke()
    }else{
      const t=clamp((elapsed-inkEntryTiming.spread)/(inkEntryTiming.filled-inkEntryTiming.spread))
      const reach=Math.max(Math.hypot(x,y),Math.hypot(width-x,y),Math.hypot(x,height-y),Math.hypot(width-x,height-y))*1.15
      const radius=9+reach*(t*t*(3-2*t))
      ctx.globalAlpha=.13;outline(x,y,radius*1.07);ctx.fill()
      ctx.globalAlpha=.28;outline(x,y,radius*1.025);ctx.fill()
      ctx.globalAlpha=1;outline(x,y,radius);ctx.fill()
      if(t===1)ctx.fillRect(0,0,width,height)
    }
    ctx.globalAlpha=1
    const stage=elapsed<inkEntryTiming.drop?'drop':elapsed<inkEntryTiming.spread?'ripple':elapsed<inkEntryTiming.filled?'spread':'filled'
    canvas.dataset.entryStage=stage;canvas.dataset.entryProgress=String(clamp(elapsed/inkEntryTiming.filled))
    if(stage==='filled'&&!filled){filled=true;active=false;cancelAnimationFrame(frame);onFilled()}
  }
  const tick=(now:number)=>{
    if(!active||disposed)return
    frame=requestAnimationFrame(tick)
    if(last&&now-last<1000/24-1)return
    last=now;elapsed=Math.max(0,now-started);draw()
  }
  return {
    resize(w:number,h:number){
      width=Math.max(1,Math.round(w));height=Math.max(1,Math.round(h))
      const ratio=Math.min(devicePixelRatio||1,1.25,Math.sqrt(720_000/(width*height)))
      const pw=Math.max(1,Math.round(width*ratio)),ph=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==pw)canvas.width=pw
      if(canvas.height!==ph)canvas.height=ph
      ctx.setTransform(pw/width,0,0,ph/height,0,0);draw()
    },
    start(offset=0){if(disposed||filled)return;started=performance.now()-offset;elapsed=offset;last=0;active=true;draw();if(active)frame=requestAnimationFrame(tick)},
    dispose(){disposed=true;active=false;cancelAnimationFrame(frame)},
  }
}

// The filled entry becomes two drifting banks of mist. A small cached noise
// field supplies the soft moving edge; the landscape below keeps its own cache.
export function createInkMistRenderer(canvas:HTMLCanvasElement,palette:InkPalette,onClear:()=>void,seed=Math.random()*1000){
  const context=canvas.getContext('2d',{alpha:true})
  const mask=document.createElement('canvas'),maskContext=mask.getContext('2d')
  if(!context||!maskContext)throw Error('Ink mist canvas unavailable')
  const ctx=context,maskCtx=maskContext
  const rgb=(hex:string)=>[0,2,4].map(index=>parseInt(hex.slice(index+1,index+3),16))
  const ink=rgb(palette.entryInk),paper=rgb(palette.paper),cloud=rgb(palette.cloud)
  const clamp=(value:number)=>Math.max(0,Math.min(1,value))
  const smooth=(a:number,b:number,value:number)=>{const t=clamp((value-a)/(b-a));return t*t*(3-2*t)}
  const hash=(x:number,y:number)=>{const value=Math.sin(x*127.1+y*311.7+seed)*43758.5453;return value-Math.floor(value)}
  const noise=(x:number,y:number)=>{
    const ix=Math.floor(x),iy=Math.floor(y),fx=smooth(0,1,x-ix),fy=smooth(0,1,y-iy)
    return (hash(ix,iy)*(1-fx)+hash(ix+1,iy)*fx)*(1-fy)+(hash(ix,iy+1)*(1-fx)+hash(ix+1,iy+1)*fx)*fy
  }
  let width=1,height=1,frame=0,started=0,last=0,elapsed=0,active=false,disposed=false,finished=false
  let pixels:ImageData|null=null,field=new Float32Array(0),curl=new Float32Array(0)
  const draw=()=>{
    if(disposed||!pixels)return
    const t=clamp(elapsed/inkEntryTiming.reveal)
    ctx.clearRect(0,0,width,height)
    if(t===1){
      canvas.dataset.mistProgress='1'
      if(!finished){finished=true;active=false;cancelAnimationFrame(frame);onClear()}
      return
    }
    // Resolve pure white/black into the package's paper before openings form.
    // This avoids a whole-window color step when the entry layer is removed.
    const settle=smooth(0,.22,t),front=-.22+smooth(.08,1,t)*1.65
    const roll=Math.sin(t*Math.PI*1.6)*.065
    const color=ink.map((channel,index)=>channel+(paper[index]-channel)*settle)
    const data=pixels.data
    for(let y=0;y<mask.height;y++){
      const sway=Math.sin(y/mask.height*9+t*4+seed)*.022*Math.sin(t*Math.PI)
      for(let x=0;x<mask.width;x++){
        const i=y*mask.width+x,j=i*4
        const alpha=smooth(front-.14,front+.14,field[i]+curl[i]*roll+sway)
        const vapor=curl[i]*.35*settle
        for(let channel=0;channel<3;channel++)data[j+channel]=color[channel]+(cloud[channel]-paper[channel])*vapor
        data[j+3]=Math.round(alpha*255)
      }
    }
    maskCtx.putImageData(pixels,0,0);ctx.drawImage(mask,0,0,width,height)
    canvas.dataset.mistProgress=String(t)
  }
  const tick=(now:number)=>{
    if(!active||disposed)return
    frame=requestAnimationFrame(tick)
    if(last&&now-last<1000/24-1)return
    last=now;elapsed=Math.max(0,now-started);draw()
  }
  return {
    resize(w:number,h:number){
      width=Math.max(1,Math.round(w));height=Math.max(1,Math.round(h))
      const ratio=Math.min(devicePixelRatio||1,1.25,Math.sqrt(720_000/(width*height)))
      const pw=Math.max(1,Math.round(width*ratio)),ph=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==pw)canvas.width=pw
      if(canvas.height!==ph)canvas.height=ph
      ctx.setTransform(pw/width,0,0,ph/height,0,0);ctx.imageSmoothingEnabled=true
      const sample=Math.min(.2,Math.sqrt(32_000/(width*height)))
      mask.width=Math.max(2,Math.round(width*sample));mask.height=Math.max(2,Math.round(height*sample))
      pixels=maskCtx.createImageData(mask.width,mask.height)
      field=new Float32Array(mask.width*mask.height);curl=new Float32Array(field.length)
      for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
        const u=(x+.5)/mask.width,v=(y+.5)/mask.height,i=y*mask.width+x
        const broad=noise(u*4,v*9),fine=noise(u*11+7,v*23+3)
        field[i]=Math.abs(u-.52)*1.8+Math.abs(v-.55)*.10+.08+broad*.20+fine*.06
        curl[i]=noise(u*6+17,v*16+11)*2-1
      }
      draw()
    },
    start(offset=0){if(disposed||finished)return;started=performance.now()-offset;elapsed=offset;last=0;active=true;draw();if(active)frame=requestAnimationFrame(tick)},
    dispose(){disposed=true;active=false;cancelAnimationFrame(frame);mask.width=mask.height=1;pixels=null},
  }
}

const vertexSource=`#version 300 es
layout(location=0) in vec2 position;
void main(){gl_Position=vec4(position,0.,1.);}`
const fragmentSource=`#version 300 es
precision highp float;
uniform sampler2D field,previousField;
uniform sampler2D mountainBrush,rockBrush,pineBrush,uprightPineBrush,mountainScene;
uniform sampler2D terrainMemory,terrainCache,cloudTexture;
uniform sampler2D sailBrush,fishingBrush;
uniform vec2 resolution,size;
uniform vec4 terrainBounds,captureBounds,sceneMountain;
uniform vec4 sceneSlice;
uniform float time,seed,fieldBlend,paintProgress,layoutMist,pineOcclusionFog,nightMode;
uniform vec3 companionPaint;
uniform int mountainCount,pineMask,boatCount;
uniform ivec2 pineKinds;
uniform vec3 pineSlots[2];
uniform vec4 mountainShape[3],mountainDetail[3],river,boatShape[2],boatDetail[2];
uniform vec3 paperColor,farColor,middleColor,nearColor,cloudColor,waterColor,sunlightColor;
out vec4 color;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,v=0.;for(int i=0;i<3;i++){v+=a*noise(p);p=mat2(.8,.6,-.6,.8)*p*2.03+17.1;a*=.5;}return v/.875;}
vec4 inkOver(vec4 under,vec3 pigment,float alpha){
  float a=alpha+under.a*(1.-alpha);
  return vec4((pigment*alpha+under.rgb*under.a*(1.-alpha))/max(a,.00001),a);
}
vec4 suppliedMountain(vec2 p){
  if(mountainCount==0)return vec4(0.);
  vec2 local=(p-sceneMountain.xy)/sceneMountain.zw;
  float inside=step(0.,local.x)*step(local.x,1.)*step(0.,local.y)*step(local.y,1.);
  vec2 uv=sceneSlice.xy+clamp(local,0.,1.)*sceneSlice.zw;
  vec4 brush=texture(mountainScene,uv);
  float luminance=dot(brush.rgb,vec3(.299,.587,.114));
  float density=smoothstep(.025,.92,1.-luminance);
  float feather=smoothstep(0.,.035,local.x)*(1.-smoothstep(.965,1.,local.x))*(1.-smoothstep(.82,1.,local.y));
  float alpha=brush.a*inside*(.07+density*.35)*feather;
  // Material weights keep this wash recolorable with the cached terrain.
  return vec4(0.,1.-density*.22,density*.22,alpha);
}
// Stroke memory stores paper/middle/near material weights, not display RGB.
// Existing and partially painted strokes can then change tone in place.
vec3 inkColor(vec3 material){return material.x*paperColor+material.y*middleColor+material.z*nearColor;}
float insideBrush(vec2 uv){return step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);}
float boatInk(vec2 local,vec2 dimensions,float kind){
  vec2 uv=local/dimensions+vec2(.5,.945);
  vec4 brush=kind<.5?texture(sailBrush,clamp(uv,0.,1.)):texture(fishingBrush,clamp(uv,0.,1.));
  return brush.a*(1.-brush.r)*insideBrush(uv);
}
float ridge(float x,float phase){
  // Uneven summits and small rock teeth avoid a flat, cropped upper edge.
  float peaks=.28*exp(-pow(abs((x-.24)/.12),1.2))+.39*exp(-pow(abs((x-.57)/.16),1.4))+.18*exp(-pow(abs((x-.82)/.095),1.15));
  float profile=.61-peaks+(noise(vec2(x*19.,phase))-.5)*.065+(noise(vec2(x*57.,phase))-.5)*.018;
  return mix(1.03,profile,smoothstep(0.,.12,x)*(1.-smoothstep(.86,1.,x)));
}
float cliffRim(float x,float phase){
  return .1+sin(x*14.+phase)*.025+sin(x*39.+phase*1.7)*.012-.025*exp(-pow((x-.38)/.08,2.));
}
float brushReveal(vec2 uv,float kind,float phase){
  if(paintProgress>=.999)return 1.;
  if(paintProgress<=.18)return 0.;
  float t=clamp((paintProgress-.18)/.82,0.,1.);
  // Ridges run across the paper, rock strokes travel down, and the pine
  // grows from its root toward the tips. The brush front has a dry edge.
  float path=kind<.5?uv.x*.73+uv.y*.27:kind<1.5?uv.y*.83+uv.x*.17:(1.-uv.x)*.8+uv.y*.2;
  path+=(noise(uv*vec2(41.,73.)+phase)-.5)*.055;
  float front=t*1.24-.12;
  return 1.-smoothstep(front-.035,front+.035,path);
}
vec4 paintTerrain(vec2 p){
  vec2 unit=p/size;
  // This is a snapshot of the visible ink alone, including an interrupted
  // stroke. It stays fixed on the paper while a soft, irregular wipe erases it.
  vec4 remembered=texture(terrainMemory,vec2(unit.x,1.-unit.y))*insideBrush(unit);
  vec4 ink=remembered;
  float erase=1.;
  if(paintProgress>=.999)erase=0.;
  else if(paintProgress>0.){
    float path=unit.x*.55+unit.y*.45+(fbm(p*.012+seed)-.5)*.15;
    float front=clamp(paintProgress/.72,0.,1.)*1.35-.17;
    erase=smoothstep(front-.08,front+.08,path);
  }
  ink.a*=erase;
  vec4 supplied=suppliedMountain(p);
  supplied.a*=brushReveal((p-sceneMountain.xy)/sceneMountain.zw,0.,seed+sceneSlice.x*100.);
  ink=inkOver(ink,supplied.rgb,supplied.a);
  for(int i=0;i<3;i++){
    if(i>=mountainCount)break;
    vec4 m=mountainShape[i],style=mountainDetail[i];
    float phase=style.y+seed,alpha=0.;vec3 pigment=vec3(0.,0.,1.);
    if(style.x>.8){
      vec2 local=vec2((p.x-m.x)*style.z/(m.z*.78)+.56,(p.y-m.y+m.w*.9)/(m.w*1.18));
      float rim=cliffRim(local.x,phase);
      vec2 brushUv=vec2(local.x,(local.y-rim)/(1.-rim));
      brushUv.x+=(noise(vec2(p.y*.009,phase))-.5)*.035;
      vec4 brush=texture(rockBrush,clamp(brushUv,0.,1.));
      alpha=brush.a*insideBrush(brushUv)*(1.-smoothstep(.68,1.,brushUv.y))*.9;
      alpha*=smoothstep(-.004,.005,local.y-rim)*brushReveal(local,1.,phase);
      pigment=vec3(brush.r*.78,0.,1.-brush.r*.78);
    }else{
      vec2 local=vec2((p.x-m.x)/m.z+.5,(p.y-m.y+m.w)/max(m.w*1.18,1.));
      float top=ridge(local.x,phase),v=(local.y-top)/max(1.-top,.1);
      vec2 brushUv=vec2(style.x>.1?1.-local.x:local.x,clamp(v,0.,1.));
      float brush=texture(mountainBrush,brushUv).a;
      float body=max(brush,(.17+noise(vec2(local.x*9.,v*4.)+phase)*.12)*pow(max(1.-v,0.),1.5));
      float crest=exp(-pow((local.y-top)/.012,2.))*.065;
      alpha=(body+crest)*insideBrush(local)*smoothstep(-.003,.008,local.y-top)*(1.-smoothstep(.65,1.,v));
      alpha*=.64+style.x*.42;alpha*=brushReveal(vec2(local.x,clamp(v,0.,1.)),0.,phase);
      pigment=vec3(0.,1.-style.x*.5,style.x*.5);
    }
    ink=inkOver(ink,pigment,clamp(alpha,0.,1.));
  }
  if(mountainCount==3)for(int i=0;i<2;i++){
    if(i==0&&(pineMask&1)==0)continue;
    vec4 m=mountainShape[2];float side=mountainDetail[2].z,phase=mountainDetail[2].y+seed;
    float offset=pineSlots[i].y,scale=pineSlots[i].x;
    float ledge=cliffRim(.56+offset/.78,phase);
    vec2 root=vec2(m.x+side*m.z*offset,m.y-m.w*.9+ledge*m.w*1.18+3.+pineSlots[i].z*m.w);
    bool upright=pineKinds[i]==1;
    float treeWidth=clamp(m.z*.61,125.,260.)*scale*(upright?.48*180./148.:1.);
    float treeHeight=treeWidth*(upright?230./180.:.625);
    vec2 treeUv=vec2((p.x-root.x)*side/treeWidth+(upright?.765:.98),(p.y-root.y)/treeHeight+(upright?.98:.52));
    float pine=(upright?texture(uprightPineBrush,clamp(treeUv,0.,1.)):texture(pineBrush,clamp(treeUv,0.,1.))).a*insideBrush(treeUv);
    float alpha=1.;
    if(i==1){
      float path=upright?(1.-treeUv.y)*.8+abs(treeUv.x-.765)*.2:(1.-treeUv.x)*.8+abs(treeUv.y-.52)*.2;
      path+=(noise(treeUv*vec2(43.,71.)+phase)-.5)*.045;
      float reveal=companionPaint.y>=.999?1.:1.-smoothstep(companionPaint.y*1.2-.11,companionPaint.y*1.2-.045,path);
      alpha=companionPaint.x*reveal;
    }
    ink=inkOver(ink,vec3(0.,0.,1.),pine*.93*alpha*brushReveal(treeUv,2.,phase));
  }
  return ink;
}
vec4 cachedTerrain(vec2 p){
  vec2 uv=(p-terrainBounds.xy)/terrainBounds.zw;
  vec4 ink=texture(terrainCache,vec2(uv.x,1.-uv.y));
  // Only this transient veil depends on time. Keep it outside the stable
  // material cache so an occluded pine can breathe without repainting rocks.
  float mist=max(companionPaint.z,pineOcclusionFog*.24*companionPaint.x);
  if(mountainCount==3&&mist>.00001){
    vec4 m=mountainShape[2];float side=mountainDetail[2].z,phase=mountainDetail[2].y+seed;
    float offset=pineSlots[1].y,scale=pineSlots[1].x;
    float ledge=cliffRim(.56+offset/.78,phase);
    vec2 root=vec2(m.x+side*m.z*offset,m.y-m.w*.9+ledge*m.w*1.18+3.+pineSlots[1].z*m.w);
    bool upright=pineKinds[1]==1;
    float treeWidth=clamp(m.z*.61,125.,260.)*scale*(upright?.48*180./148.:1.);
    float treeHeight=treeWidth*(upright?230./180.:.625);
    vec2 treeUv=vec2((p.x-root.x)*side/treeWidth+(upright?.765:.98),(p.y-root.y)/treeHeight+(upright?.98:.52));
    float distance=length((treeUv-vec2(.53,.5))/vec2(.68,.7));
    float fog=exp(-distance*distance*2.)*mist*(.7+fbm(p*.02+vec2(time*.015,seed))*.3);
    ink=inkOver(ink,vec3(1.,0.,0.),fog*.54);
  }
  return ink;
}
void main(){
  vec2 uv=vec2(gl_FragCoord.x/resolution.x,1.-gl_FragCoord.y/resolution.y);
#ifdef INK_TERRAIN_PASS
  color=paintTerrain(captureBounds.xy+uv*captureBounds.zw);
#elif defined(INK_CLOUD_PASS)
  // Three scales of horizontal wash are baked once. The extra paper margin
  // lets the compositor drift them without wrapping seams at window edges.
  vec2 p=uv*(size+64.)-32.;
  float broad=fbm(p*vec2(.004,.018)+vec2(seed,seed*.73));
  float wash=fbm(p*vec2(.006,.039)+vec2(broad*2.2,seed+7.));
  float fibers=fbm(p*vec2(.011,.11)+vec2(broad*3.1,seed+23.));
  color=vec4(broad,wash,fibers,1.);
#else
  vec2 p=uv*size;
  vec4 terrain=cachedTerrain(p);
  vec3 distances=(mix(texture(previousField,uv).rgb,texture(field,uv).rgb,fieldBlend)-.5)*320.;
  float d=distances.r,guard=distances.g,protectedArea=distances.b;
  // Leave holes in the wash instead of filling the panel's interior. Only
  // the cached pigment drifts; the control/text protection field stays fixed.
  vec2 drift=vec2(sin(time*.021+seed)*7.,sin(time*.017+seed*.8)*1.2);
  vec3 wash=texture(cloudTexture,(p+32.+drift)/(size+64.)).rgb;
  float vapor=wash.g;
  float edge=d+(wash.r-.5)*32.+(wash.b-.5)*7.;
  float reach=1.-smoothstep(0.,30.,edge);
  float rim=exp(-pow((edge-1.)/18.,2.));
  float openings=1.-smoothstep(.49,.66,wash.r);
  float density=smoothstep(.39,.67,wash.g);
  float wisps=smoothstep(.42,.70,wash.b)*smoothstep(.33,.63,wash.g);
  float cloud=reach*openings*(density*.11+wisps*.09);
  // A quiet underpainting continues beneath panels. Local cloud washes keep
  // text readable without cutting the scene at the sidebar/main boundary.
  float freeSpace=smoothstep(-2.,8.,protectedArea);
  float decorationSpace=freeSpace*smoothstep(0.,10.,guard);
  float depth=clamp((uv.y-river.z)/(1.-river.z),0.,1.);
  float riverCenter=river.x+river.y*sin(depth*2.4);
  float riverWidth=mix(.13,river.w,pow(depth,.65));
  float water=smoothstep(river.z-.025,river.z+.065,uv.y)*(1.-smoothstep(riverWidth-.04,riverWidth+.03,abs(uv.x-riverCenter)));
  vec2 reflectedPoint=vec2(p.x+sin(p.y*.12-time*.4)*2.,river.z*size.y*2.-p.y);
  vec3 result=mix(paperColor,inkColor(terrain.rgb),terrain.a*freeSpace*(1.-water*.94));
  vec4 reflected=cachedTerrain(reflectedPoint);
  vec3 reflection=mix(waterColor,inkColor(reflected.rgb),reflected.a*exp(-depth*3.)*.18);
  // Broad, quiet water is the principal negative space. Sparse horizontal
  // silk strokes and fragmented reflections give it a visible surface.
  result=mix(result,reflection,water*.87);
  float waveY=(p.y-river.z*size.y)/(10.+depth*15.);
  float waveRow=floor(waveY);
  float ripples=exp(-pow((fract(waveY)-.5)*27.,2.));
  float broken=smoothstep(.51,.76,noise(vec2(p.x*.012-time*.025,waveRow+seed)));
  float bank=exp(-pow((abs(uv.x-riverCenter)-riverWidth+.035)/.055,2.));
  result=mix(result,middleColor,water*(ripples*broken*(.07+depth*.07)+bank*.045)*decorationSpace);
  // Each reference silhouette floats independently. Reflections use the same
  // silhouette, mirrored through the waterline and broken by moving ripples.
  for(int i=0;i<2;i++){
    if(i>=boatCount)break;
    vec4 b=boatShape[i],detail=boatDetail[i];
    float roll=sin(time*.26+detail.y)*.014,c=cos(roll),s=sin(roll);
    vec2 q=mat2(c,-s,s,c)*(p-b.xy);q.x*=detail.z;
    vec2 reflectedQ=vec2(q.x+sin(q.y*.18-time*.7+detail.y)*1.8,-q.y/.7);
    float reflectedBoat=boatInk(reflectedQ,b.zw,detail.x);
    float bands=.2+.8*smoothstep(.25,.8,noise(vec2(detail.y,p.y*.21-time*.1)));
    float reflectedAlpha=reflectedBoat*exp(-max(q.y,0.)/(b.w*.55))*bands*.28*step(1.,q.y);
    result=mix(result,nearColor,reflectedAlpha*detail.w*water*decorationSpace);
    float rings=0.;
    for(int j=0;j<2;j++){
      float cycle=fract(time*.085+detail.y*.13+float(j)*.5),radius=.55+cycle*.85;
      float oval=length(vec2(q.x/(b.z*.62),(q.y-3.)/(b.z*.11)));
      rings+=exp(-pow((oval-radius)*27.,2.))*(1.-smoothstep(.55,1.,cycle))*.14;
    }
    float shadow=exp(-dot(q/vec2(b.z*.54,b.z*.07),q/vec2(b.z*.54,b.z*.07)))*.045;
    result=mix(result,middleColor,(rings+shadow)*detail.w*water*decorationSpace);
    float pigment=boatInk(q,b.zw,detail.x);
    result=mix(result,nearColor,pigment*.94*detail.w*decorationSpace);
  }
  float filaments=reach*openings*smoothstep(.51,.75,wash.b)*(.25+rim*.75);
  result=mix(result,paperColor,filaments*.095);
  vec3 cloudPigment=mix(cloudColor,middleColor,smoothstep(.25,.75,wash.b)*.24);
  result=mix(result,cloudPigment,cloud*(1.-water*.55));
  result=mix(result,paperColor,layoutMist*exp(-abs(d)/28.)*(.4+vapor*.6));
  // The red sun sits at the top right of the chrome. Its light catches only
  // the upper/right cloud edges; the underside retains a quiet ink wash.
  vec2 cloudNormal=normalize(vec2(dFdx(edge),-dFdy(edge))+vec2(.0001));
  // Light comes from the red sun in light mode and from a cooler, opposite
  // moon direction in dark mode. The direction change keeps night clouds from
  // looking like a flat inverted daytime scene.
  vec2 lightDirection=mix(vec2(.76,-.65),vec2(-.62,-.78),nightMode);
  float facing=max(dot(cloudNormal,normalize(lightDirection)),0.);
  float lightBreak=smoothstep(.37,.65,wash.g)*smoothstep(.32,.64,wash.b)*openings;
  float silver=rim*facing*lightBreak*.10;
  result=mix(result,sunlightColor,silver);
  // Broken deposits and dry flecks sit on the unlit side, never a full ring.
  float dry=smoothstep(.49,.72,wash.g)*smoothstep(.50,.78,wash.b)*smoothstep(.42,.64,wash.r);
  float deposit=reach*(rim*dry*.0325+(1.-rim)*wisps*openings*.019)*(1.-facing*.55);
  result=mix(result,nearColor,deposit);
  // Controls stay transparent. Only overly dark/light ink is compressed near
  // their glyphs; ordinary washes continue through without a paper-white tile.
  float contrast=dot(abs(result-paperColor),vec3(.299,.587,.114));
  float limit=.20+.045*(1.-exp(-max(contrast-.20,0.)*4.));
  float readable=min(1.,limit/max(contrast,.0001));
  vec3 readableInk=mix(paperColor,result,readable);
  result=mix(result,readableInk,1.-smoothstep(-2.,18.,guard));
  result=mix(paperColor,result,freeSpace);
  float grain=(hash(floor(p*1.25))-.5)*.006;
  color=vec4(result+grain,1.);
#endif
}`

// Geometry textures hold signed distances; local reference brushes add
// pigment detail. The composition, water and all transitions remain generated.
export function createInkRenderer(canvas:HTMLCanvasElement,palette:InkPalette){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:true})
  if(!gl)throw Error('WebGL2 unavailable')
  const shaders:WebGLShader[]=[],textures:WebGLTexture[]=[]
  let program:WebGLProgram|null=null,terrainProgram:WebGLProgram|null=null,cloudProgram:WebGLProgram|null=null,buffer:WebGLBuffer|null=null,vao:WebGLVertexArrayObject|null=null,terrainBuffer:WebGLFramebuffer|null=null
  let width=1,height=1,geometry='',fieldGeometry='',landscapeGeometry='',fieldReady=false,morphStarted=0,paintStarted=-10000,revision=0,mountainRevision=0,memoryIndex=5
  let lastLayoutKey:string|undefined,companionEligible=false,layoutMistStarted=-10000,occlusionFog=0
  let companionFrom:InkCompanionPaint={opacity:0,reveal:0,mist:0},companionVisible=false,companionStarted=-10000
  let silhouettes:InkPineSilhouettes|undefined
  const compositions=new Map<string,{geometry:string;mask:number}>()
  let fromField:InkField|null=null,toField:InkField|null=null
  let fromPlan:InkLandscapePlan|null=null,toPlan:InkLandscapePlan|null=null
  let frame=0,active=false,disposed=false,invalidated=false,last=0,elapsed=0,fps=24
  let brushesReady=false
  let terrainKey='',terrainRevision=0,terrainWidth=0,terrainHeight=0,sceneSeed=0
  let cloudKey='',cloudRevision=0
  const applyPalette=(next:InkPalette)=>{
    gl.useProgram(program)
    for(const key of ['paper','far','middle','near','cloud','water','sunlight'] as const){
      const color=next[key].slice(1)
      gl.uniform3f(gl.getUniformLocation(program!,`${key}Color`),...([0,2,4].map(i=>parseInt(color.slice(i,i+2),16)/255) as [number,number,number]))
    }
    const paper=next.paper.slice(1);const paperLuma=(parseInt(paper.slice(0,2),16)*.299+parseInt(paper.slice(2,4),16)*.587+parseInt(paper.slice(4,6),16)*.114)/255
    gl.uniform1f(gl.getUniformLocation(program!,'nightMode'),paperLuma<.5?1:0)
  }
  const release=()=>{
    cancelAnimationFrame(frame)
    // Context loss already released this generation's resources. Deleting
    // those old handles after restoration would target the new GL generation.
    if(invalidated)return
    textures.forEach(t=>gl.deleteTexture(t));shaders.forEach(s=>gl.deleteShader(s));gl.deleteProgram(program);gl.deleteProgram(terrainProgram);gl.deleteProgram(cloudProgram);gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);gl.deleteFramebuffer(terrainBuffer)
  }
  try{
    const compile=(type:number,source:string)=>{
      const shader=gl.createShader(type);if(!shader)throw Error('Ink shader unavailable')
      shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'Ink shader failed')
      return shader
    }
    program=gl.createProgram();if(!program)throw Error('Ink program unavailable')
    gl.attachShader(program,compile(gl.VERTEX_SHADER,vertexSource));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragmentSource));gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'Ink program failed')
    terrainProgram=gl.createProgram();if(!terrainProgram)throw Error('Ink terrain program unavailable')
    gl.attachShader(terrainProgram,shaders[0]);gl.attachShader(terrainProgram,compile(gl.FRAGMENT_SHADER,fragmentSource.replace('#version 300 es','#version 300 es\n#define INK_TERRAIN_PASS')));gl.linkProgram(terrainProgram)
    if(!gl.getProgramParameter(terrainProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(terrainProgram)||'Ink terrain program failed')
    cloudProgram=gl.createProgram();if(!cloudProgram)throw Error('Ink cloud program unavailable')
    gl.attachShader(cloudProgram,shaders[0]);gl.attachShader(cloudProgram,compile(gl.FRAGMENT_SHADER,fragmentSource.replace('#version 300 es','#version 300 es\n#define INK_CLOUD_PASS')));gl.linkProgram(cloudProgram)
    if(!gl.getProgramParameter(cloudProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(cloudProgram)||'Ink cloud program failed')
    gl.useProgram(program);vao=gl.createVertexArray();gl.bindVertexArray(vao);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
    terrainBuffer=gl.createFramebuffer();if(!terrainBuffer)throw Error('Ink stroke memory unavailable')
    for(let i=0;i<13;i++){
      const texture=gl.createTexture();if(!texture)throw Error('Ink field unavailable')
      textures.push(texture);gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      if(i>=5)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
    }
    for(const target of [program,terrainProgram]){
      gl.useProgram(target)
      for(const [unit,name] of ['field','previousField','mountainBrush','rockBrush','pineBrush','terrainMemory','','sailBrush','fishingBrush','uprightPineBrush','terrainCache','mountainScene','cloudTexture'].entries()){
        if(name)gl.uniform1i(gl.getUniformLocation(target,name),unit)
      }
    }
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,textures[memoryIndex])
    applyPalette(palette)
  }catch(error){release();throw error}
  const locate=(target:WebGLProgram)=>{
    const uniform=(name:string)=>gl.getUniformLocation(target,name)
    return {resolution:uniform('resolution'),size:uniform('size'),time:uniform('time'),seed:uniform('seed'),blend:uniform('fieldBlend'),paint:uniform('paintProgress'),pines:uniform('pineMask'),pineKinds:uniform('pineKinds'),companion:uniform('companionPaint'),mist:uniform('layoutMist'),occlusion:uniform('pineOcclusionFog'),count:uniform('mountainCount'),shape:uniform('mountainShape[0]'),detail:uniform('mountainDetail[0]'),river:uniform('river'),boats:uniform('boatShape[0]'),boatDetail:uniform('boatDetail[0]'),boatCount:uniform('boatCount'),slots:uniform('pineSlots[0]'),terrainBounds:uniform('terrainBounds'),captureBounds:uniform('captureBounds'),sceneMountain:uniform('sceneMountain'),sceneSlice:uniform('sceneSlice')}
  }
  const locations=locate(program!),terrainLocations=locate(terrainProgram!)
  const cloudLocations={resolution:gl.getUniformLocation(cloudProgram!,'resolution'),size:gl.getUniformLocation(cloudProgram!,'size'),seed:gl.getUniformLocation(cloudProgram!,'seed')}
  const shape=new Float32Array(12),detail=new Float32Array(12),boats=new Float32Array(8),boatDetails=new Float32Array(8)
  const transitionProgress=()=>{
    const t=active?Math.max(0,Math.min(1,(performance.now()-morphStarted)/1100)):1
    return t*t*(3-2*t)
  }
  const companionState=()=>paintInkCompanion(companionFrom,companionVisible,active?(performance.now()-companionStarted)/(companionVisible?1200:900):1)
  const frameState=()=>{
    const progress=transitionProgress()
    return {progress,plan:fromPlan&&toPlan?blendInkLandscape(fromPlan,toPlan,progress):null,
      paint:active?Math.max(0,Math.min(1,(performance.now()-paintStarted)/1700)):1,companion:companionState()}
  }
  const prepare=(target:WebGLProgram,locations:ReturnType<typeof locate>,state:ReturnType<typeof frameState>)=>{
    gl.useProgram(target);gl.bindVertexArray(vao)
    const {progress,plan,paint,companion}=state
    if(plan){
      plan.mountains.forEach((m,i)=>{shape.set([m.x,m.y,m.width,m.height],i*4);detail.set([m.depth,m.phase,m.direction,0],i*4)})
      gl.uniform1i(locations.count,plan.mountains.length);gl.uniform4fv(locations.shape,shape);gl.uniform4fv(locations.detail,detail)
      gl.uniform2iv(locations.pineKinds,new Int32Array(plan.pineKinds.map(k=>k==='upright'?1:0)))
      gl.uniform3fv(locations.slots,new Float32Array(plan.pineSlots.flatMap(s=>[s.scale,s.offset,s.level])))
      gl.uniform4f(locations.river,plan.river.center,plan.river.bend,plan.river.horizon,plan.river.width)
      const movingBoats=plan.boats.map(b=>({...b,...inkBoatPosition(b,elapsed)}))
      movingBoats.forEach((b,i)=>{boats.set([b.x,b.y,b.width,b.width*.6875],i*4);boatDetails.set([b.kind==='sail'?0:1,b.phase,b.direction,b.opacity],i*4)})
      gl.uniform1i(locations.boatCount,plan.boats.length);gl.uniform4fv(locations.boats,boats);gl.uniform4fv(locations.boatDetail,boatDetails)
      canvas.dataset.visibleBoatPlan=JSON.stringify(movingBoats)
      canvas.dataset.visibleMountainPlan=JSON.stringify(plan.mountains)
      const scene=inkMountainSceneBounds(plan,width,height)
      gl.uniform4f(locations.sceneMountain,...scene.bounds)
      gl.uniform4f(locations.sceneSlice,scene.slice[0],scene.slice[1],scene.slice[2],scene.slice[3])
    }
    gl.uniform3f(locations.companion,companion.opacity,companion.reveal,companion.mist)
    gl.uniform1i(locations.pines,toPlan?.pineMask??1)
    const mistProgress=active?Math.min(1,Math.max(0,(performance.now()-layoutMistStarted)/900)):1
    gl.uniform1f(locations.mist,Math.sin(mistProgress*Math.PI)*.075);gl.uniform1f(locations.occlusion,occlusionFog)
    canvas.dataset.companionPaint=JSON.stringify(companion)
    gl.uniform1f(locations.paint,paint);canvas.dataset.paintProgress=String(paint)
    gl.uniform2f(locations.resolution,canvas.width,canvas.height);gl.uniform2f(locations.size,width,height);gl.uniform1f(locations.time,elapsed)
    gl.uniform1f(locations.blend,progress);gl.uniform1f(locations.seed,sceneSeed)
  }
  const paintToTexture=(texture:WebGLTexture,pixelWidth:number,pixelHeight:number,bounds:number[],state:ReturnType<typeof frameState>)=>{
    prepare(terrainProgram!,terrainLocations,state)
    gl.bindFramebuffer(gl.FRAMEBUFFER,terrainBuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0)
    gl.viewport(0,0,pixelWidth,pixelHeight)
    gl.uniform2f(terrainLocations.resolution,pixelWidth,pixelHeight);gl.uniform4fv(terrainLocations.captureBounds,bounds)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  const draw=()=>{
    if(disposed||!fieldReady||!brushesReady||gl.isContextLost())return
    const nextCloudKey=JSON.stringify([width,height,sceneSeed])
    if(cloudKey!==nextCloudKey){
      // Keep the static wash below 120k pixels. Page geometry and tone changes
      // reuse it; only seed or paper-size changes need another noise pass.
      const scale=Math.min(.5,Math.sqrt(120_000/((width+64)*(height+64))))
      const cloudWidth=Math.max(1,Math.floor((width+64)*scale)),cloudHeight=Math.max(1,Math.floor((height+64)*scale))
      gl.activeTexture(gl.TEXTURE12);gl.bindTexture(gl.TEXTURE_2D,textures[12])
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cloudWidth,cloudHeight,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      gl.useProgram(cloudProgram);gl.bindVertexArray(vao)
      gl.bindFramebuffer(gl.FRAMEBUFFER,terrainBuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,textures[12],0)
      gl.viewport(0,0,cloudWidth,cloudHeight)
      gl.uniform2f(cloudLocations.resolution,cloudWidth,cloudHeight);gl.uniform2f(cloudLocations.size,width,height);gl.uniform1f(cloudLocations.seed,sceneSeed)
      gl.drawArrays(gl.TRIANGLES,0,3);gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      cloudKey=nextCloudKey;canvas.dataset.cloudRevision=String(++cloudRevision)
    }
    const state=frameState()
    // Include the mirrored coordinate range and a ripple/filter margin. A
    // padded texture prevents reflections from smearing at the canvas edge.
    const padX=3*width/canvas.width,padY=2*height/canvas.height
    const minHorizon=Math.min(fromPlan?.river.horizon??0,toPlan?.river.horizon??0)
    const maxHorizon=Math.max(fromPlan?.river.horizon??0,toPlan?.river.horizon??0)
    const top=Math.min(0,(2*minHorizon-1)*height)-padY,bottom=Math.max(height,2*maxHorizon*height)+padY
    const bounds=[-padX,top,width+2*padX,bottom-top]
    const pixelWidth=canvas.width+6,pixelHeight=Math.ceil(bounds[3]*canvas.height/height)
    // Palette, moving water, protection fields and transient fog do not alter
    // the stored material weights. Brush/companion transitions do, until done.
    const key=JSON.stringify([mountainRevision,sceneSeed,width,height,pixelWidth,pixelHeight,bounds,state.paint,state.companion.opacity,state.companion.reveal,toPlan?.pineMask])
    gl.activeTexture(gl.TEXTURE10);gl.bindTexture(gl.TEXTURE_2D,textures[10])
    if(key!==terrainKey){
      if(terrainWidth!==pixelWidth||terrainHeight!==pixelHeight){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,pixelWidth,pixelHeight,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        terrainWidth=pixelWidth;terrainHeight=pixelHeight
      }
      paintToTexture(textures[10],pixelWidth,pixelHeight,bounds,state)
      terrainKey=key;canvas.dataset.terrainRevision=String(++terrainRevision)
    }
    prepare(program!,locations,state);gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform4fv(locations.terrainBounds,bounds);gl.drawArrays(gl.TRIANGLES,0,3)
  }
  const rememberVisibleInk=()=>{
    if(!fieldReady||!brushesReady)return
    // Ping-pong GPU memory records the actual partially erased/drawn ink.
    // A second menu click therefore continues from the visible brush marks.
    const state=frameState()
    const next=memoryIndex===5?6:5
    gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,textures[next])
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,canvas.width,canvas.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    paintToTexture(textures[next],canvas.width,canvas.height,[0,0,width,height],state)
    memoryIndex=next;gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,textures[memoryIndex])
  }
  const tick=(now:number)=>{
    if(!active||disposed)return
    frame=requestAnimationFrame(tick)
    if(last&&now-last<1000/fps-1)return
    elapsed+=last?Math.min((now-last)/1000,.12):0;last=now;draw()
  }
  const ready=loadInkBrushes().then(images=>{
    if(disposed||invalidated)return
    images.forEach((image,index)=>{
      const unit=index<3?index+2:index<6?index+4:11
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[unit]);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
    })
    silhouettes=sampleInkPineSilhouettes(images);brushesReady=true;draw()
  })
  return {
    ready,
    setPalette(next:InkPalette){
      if(disposed||invalidated||gl.isContextLost())return
      applyPalette(next);draw()
    },
    resize(w:number,h:number,panels:InkRect[],guards:InkRect[],seed:number,layoutKey?:string,phase:'moving'|'settled'|'clear'='clear',interacted=true){
      if(disposed||invalidated||!w||!h)return
      const nextWidth=Math.round(w),nextHeight=Math.round(h)
      const ratio=Math.min(devicePixelRatio||1,1.25,Math.sqrt(720_000/(nextWidth*nextHeight)))
      const nextFieldGeometry=inkGeometryKey(nextWidth,nextHeight,panels,guards,seed)+ratio
      // Panel geometry identifies the page composition. Live clock glyphs and
      // status text may change their protection field without forgetting it.
      const compositionGeometry=inkGeometryKey(nextWidth,nextHeight,panels,[],seed)
      const key=JSON.stringify([nextFieldGeometry,layoutKey,phase])
      if(key===geometry)return
      geometry=key
      const candidate=toPlan&&width===nextWidth&&height===nextHeight?toPlan:planInkLandscape(nextWidth,nextHeight,panels,guards,seed,silhouettes)
      const layoutChanged=fieldReady&&layoutKey!==lastLayoutKey
      if(layoutChanged){companionEligible ||= interacted;layoutMistStarted=performance.now()}
      const cached=layoutKey?compositions.get(layoutKey):undefined
      const cacheMatches=cached?.geometry===compositionGeometry
      const reference=toPlan&&cacheMatches&&phase==='clear'?{...toPlan,pineMask:cached.mask}:toPlan
      let update=reference?continueInkLandscape(reference,candidate,nextWidth,nextHeight,guards,phase!=='moving',phase==='clear'&&companionEligible&&!(cacheMatches&&cached.mask===1),silhouettes):{plan:candidate,mode:'replace' as const}
      if(toPlan&&update.mode!=='replace'&&update.plan.pineMask!==toPlan.pineMask)update={...update,mode:update.plan.pineMask&2?'add':'prune'}
      if(phase==='settled'&&toPlan&&!(toPlan.pineMask&2)&&update.plan.pineMask&2)update={plan:toPlan,mode:'retain'}
      const plan={...update.plan,boats:planInkBoats(nextWidth,nextHeight,update.plan.river,guards,seed,width===nextWidth&&height===nextHeight?toPlan?.boats:undefined)}
      const nextLandscapeGeometry=JSON.stringify([plan.mountainVariant,plan.mountains,plan.pineKinds,plan.pineSlots])
      const progress=transitionProgress()
      const visiblePlan=fromPlan&&toPlan?blendInkLandscape(fromPlan,toPlan,progress):plan
      if(nextLandscapeGeometry!==landscapeGeometry){
        rememberVisibleInk();paintStarted=fieldReady?performance.now():-10000
      }
      if(!!(plan.pineMask&2)!==companionVisible){
        companionFrom=companionState();companionVisible=!!(plan.pineMask&2)
        // A fully hidden tree is drawn from the root again. Interrupted
        // strokes keep their visible progress instead of jumping backwards.
        if(companionVisible&&companionFrom.opacity<.001)companionFrom={...companionFrom,reveal:0}
        companionStarted=performance.now()
      }
      occlusionFog=plan.mountains.length?inkPineOcclusion(plan,1,guards,nextWidth,nextHeight,silhouettes).blocked:0
      if(phase==='clear'&&layoutKey){
        compositions.set(layoutKey,{geometry:compositionGeometry,mask:plan.pineMask})
        if(compositions.size>24)compositions.delete(compositions.keys().next().value!)
      }
      canvas.dataset.sceneUpdate=update.mode;canvas.dataset.layoutPhase=phase
      canvas.dataset.sceneLayoutKey=layoutKey??''
      canvas.dataset.pineMask=String(plan.pineMask);canvas.dataset.pineCount=String([0,1].filter(i=>plan.pineMask&(1<<i)).length)
      canvas.dataset.pineKinds=plan.pineKinds.join(',')
      canvas.dataset.basePine=JSON.stringify({mountain:plan.mountains[2],kind:plan.pineKinds[0],slot:plan.pineSlots[0]})
      canvas.dataset.pineSlots=JSON.stringify(plan.pineSlots)
      canvas.dataset.mountainVariant=String(plan.mountainVariant)
      canvas.dataset.boatPlan=JSON.stringify(plan.boats);canvas.dataset.boatCount=String(plan.boats.length);canvas.dataset.boatKinds=plan.boats.map(b=>b.kind).join(',')
      canvas.dataset.riverPlan=JSON.stringify(plan.river)
      lastLayoutKey=layoutKey
      width=nextWidth;height=nextHeight
      fromPlan=visiblePlan;toPlan=plan
      gl.useProgram(program)
      if(nextLandscapeGeometry!==landscapeGeometry){
        landscapeGeometry=nextLandscapeGeometry
        sceneSeed=seed*97
        canvas.dataset.mountainRevision=String(++mountainRevision);canvas.dataset.mountainPlan=JSON.stringify(plan.mountains)
      }
      const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==pixelWidth)canvas.width=pixelWidth
      if(canvas.height!==pixelHeight)canvas.height=pixelHeight
      if(fieldGeometry!==nextFieldGeometry){
        fieldGeometry=nextFieldGeometry
        const field=buildInkField(width,height,panels,guards)
        const visibleField=fromField&&toField?blendInkFields(fromField,toField,transitionProgress()):field
        fromField=blendInkFields(visibleField,field,0);toField=field
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[0]);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB8,field.columns,field.rows,0,gl.RGB,gl.UNSIGNED_BYTE,field.pixels)
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[1])
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB8,fromField.columns,fromField.rows,0,gl.RGB,gl.UNSIGNED_BYTE,fromField.pixels)
        morphStarted=fieldReady?performance.now():-1000;fieldReady=true
        canvas.dataset.fieldRevision=String(++revision)
      }
      canvas.dataset.sceneRegions=JSON.stringify(panels);canvas.dataset.sceneSeed=String(seed);draw()
    },
    setMotion(enabled:boolean,rate:number){
      if(invalidated)return
      fps=rate;if(active===enabled)return
      active=enabled;last=0;cancelAnimationFrame(frame)
      if(active)frame=requestAnimationFrame(tick)
      else{paintStarted=-10000;morphStarted=-10000;companionFrom=paintInkCompanion(companionFrom,companionVisible,1);companionStarted=-10000;draw()}
    },
    contextLost(){invalidated=true;active=false;cancelAnimationFrame(frame)},
    dispose(){disposed=true;active=false;release()},
  }
}

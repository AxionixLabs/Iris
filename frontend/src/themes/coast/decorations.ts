import {createDecorationAtlas} from './decoration-atlas.ts'
import type {CoastalPalette} from './palette'
import type {CoastRect} from './renderer'

type Kind='palm'|'boat'|'bird'
export type CoastDecoration={kind:Kind;x:number;y:number;width:number;height:number;phase:number;bounds:CoastRect;anchor?:CoastRect;anchorIndex?:number}
export type CoastDecorationPlan={items:CoastDecoration[];islands:CoastRect[]}
export type CoastPalmPlacement={panels:CoastRect[];guards:CoastRect[];seed:number}
const intersects=(a:CoastRect,b:CoastRect,pad=10)=>a.x<b.x+b.width+pad&&a.x+a.width>b.x-pad&&a.y<b.y+b.height+pad&&a.y+a.height>b.y-pad
const random=(x:number,y:number)=>{const value=Math.sin(x*12.9898+y*78.233)*43758.5453;return value-Math.floor(value)}
const decorationRanges={bird:[3,5],boat:[1,2],palm:[3,6]} as const
const maxDecorations=Object.values(decorationRanges).reduce((total,[,max])=>total+max,0)
const minPanelPalms=2,maxIslandPalms=2,maxPalmsPerPanel=2

// Reserve the complete motion envelope, not just the sprite's initial position.
// Planning only runs after layout changes; there is no per-frame DOM or field read.
export function planCoastalDecorations(width:number,height:number,excluded:CoastRect[],distance:(x:number,y:number)=>number,palms?:CoastPalmPlacement,previous?:CoastDecorationPlan):CoastDecorationPlan {
  const items:CoastDecoration[]=[],islands:CoastRect[]=[]
  const seed=palms?.seed||0
  const targets=Object.fromEntries(Object.entries(decorationRanges).map(([kind,[min,max]],index)=>
    [kind,min+Math.floor(random(seed*1597,index+83)*(max-min+1))])) as Record<Kind,number>
  const points:Array<{x:number;y:number;d:number;rank:number}>=[]
  for(let y=142;y<height-40;y+=44)for(let x=50;x<width-45;x+=54){
    const px=x+(random(x+seed*521,y+11)-.5)*16,py=y+(random(x+7,y+seed*733)-.5)*12
    points.push({x:px,y:py,d:distance(px,py),rank:random(x+seed*1237,y+seed*327)})
  }
  const fits=(bounds:CoastRect,barriers=excluded,clearance=10)=>bounds.x>=12&&bounds.y>=12&&bounds.x+bounds.width<=width-12&&bounds.y+bounds.height<=height-12&&
    !barriers.some(rect=>intersects(bounds,rect,clearance))&&!items.some(item=>intersects(bounds,item.bounds,20))
  const panelCandidates=(palms?.panels||[]).flatMap((panel,index)=>{
    if(panel.width<100||panel.height<68)return []
    return Array.from({length:32},(_,slot)=>{
      const rank=random(index+palms!.seed*100,slot+7)
      const along=.06+(Math.floor(slot/4)+rank)/8*.88,edge=slot%4
      const u=edge<2?along:edge-2,v=edge<2?edge:along
      return {panel,index,rank:random(index+31,palms!.seed*997+slot),bounds:{x:panel.x+4+u*(panel.width-66),y:panel.y+4+v*(panel.height-68),width:58,height:60}}
    })
  }).sort((a,b)=>a.rank-b.rank)
  const placePanelPalm=()=>{
    for(const candidate of panelCandidates){
      if(items.filter(item=>item.anchorIndex===candidate.index).length>=maxPalmsPerPanel||!fits(candidate.bounds,palms!.guards,4))continue
      items.push({kind:'palm',x:candidate.bounds.x+29,y:candidate.bounds.y+30,width:46,height:56,phase:candidate.rank*6.28,bounds:candidate.bounds,anchor:candidate.panel,anchorIndex:candidate.index})
      return true
    }
    return false
  }
  // Text changing elsewhere must not move a tree that still has a safe spot.
  for(const old of previous?.items||[]){
    if(items.length>=targets.palm)break
    if(!old.anchor||old.anchorIndex===undefined||!palms)continue
    const panelIndex=old.anchor.key?palms.panels.findIndex(panel=>panel.key===old.anchor!.key):old.anchorIndex
    if(items.filter(item=>item.anchorIndex===panelIndex).length>=maxPalmsPerPanel)continue
    const panel=palms.panels[panelIndex]
    if(!panel||panel.width<100||panel.height<68)continue
    const same=panel.x===old.anchor.x&&panel.y===old.anchor.y&&panel.width===old.anchor.width&&panel.height===old.anchor.height
    const bounds=same?old.bounds:{...old.bounds,
      x:panel.x+4+(old.bounds.x-old.anchor.x-4)/(old.anchor.width-66)*(panel.width-66),
      y:panel.y+4+(old.bounds.y-old.anchor.y-4)/Math.max(1,old.anchor.height-68)*(panel.height-68)}
    if(!fits(bounds,palms.guards,4)||bounds.x<panel.x||bounds.y<panel.y||bounds.x+bounds.width>panel.x+panel.width||bounds.y+bounds.height>panel.y+panel.height)continue
    items.push({...old,x:bounds.x+29,y:bounds.y+30,bounds,anchor:panel,anchorIndex:panelIndex})
  }
  // Reserve at least two safe control edges before considering offshore islands.
  while(items.length<Math.max(minPanelPalms,targets.palm-maxIslandPalms)&&placePanelPalm()){}
  for(const point of [...points].sort((a,b)=>Math.abs(a.d-75)+a.rank*35-Math.abs(b.d-75)-b.rank*35)){
    if(islands.length>=maxIslandPalms||items.length>=targets.palm)break
    const bounds={x:point.x-44,y:point.y-72,width:88,height:92}
    if(point.d<20||point.d>180||!fits(bounds)||items.some(item=>Math.hypot(item.x-point.x,item.y-point.y)<225))continue
    items.push({kind:'palm',x:point.x,y:point.y-27,width:66,height:80,phase:point.rank*6.28,bounds})
    islands.push({x:point.x-53,y:point.y-47,width:106,height:94})
  }
  while(items.filter(item=>item.kind==='palm').length<targets.palm&&placePanelPalm()){}
  for(const point of [...points].sort((a,b)=>a.rank-b.rank)){
    if(items.filter(item=>item.kind==='boat').length>=targets.boat)break
    const bounds={x:point.x-45,y:point.y-46,width:90,height:92}
    if(point.d<90||!fits(bounds)||islands.some(rect=>intersects(bounds,rect,26)))continue
    if([[bounds.x,bounds.y],[bounds.x+bounds.width,bounds.y],[bounds.x,bounds.y+bounds.height],[bounds.x+bounds.width,bounds.y+bounds.height]]
      .some(([x,y])=>distance(x,y)<35))continue
    items.push({kind:'boat',x:point.x,y:point.y,width:38,height:50,phase:point.rank*6.28,bounds})
  }
  for(const point of [...points].sort((a,b)=>b.rank-a.rank)){
    if(items.filter(item=>item.kind==='bird').length>=targets.bird)break
    const bounds={x:point.x-45,y:point.y-28,width:90,height:56}
    if(point.d<32||!fits(bounds)||islands.some(rect=>intersects(bounds,rect,12)))continue
    items.push({kind:'bird',x:point.x,y:point.y,width:27,height:23,phase:point.rank*6.28,bounds})
  }
  return {items,islands}
}

export function coastalDecorationPose(item:CoastDecoration,time:number){
  let x=item.x,y=item.y,angle=0,tile=1
  if(item.kind==='bird'){
    x+=Math.sin(time*.16+item.phase)*26;y+=Math.cos(time*.21+item.phase)*9
    angle=Math.sin(time*.12+item.phase)*.16;tile=2+Math.min(5,Math.floor((Math.sin(time*2.3+item.phase)+1)*3))
  }else if(item.kind==='boat'){
    x+=Math.sin(time*.09+item.phase)*9;y+=Math.cos(time*.12+item.phase)*6;angle=-.32+Math.sin(time*.16+item.phase)*.06;tile=0
  }else angle=Math.sin(time*.45+item.phase)*.014
  return {x,y,angle,tile}
}

const vertexSource=`#version 300 es
in vec2 corner;
in vec4 pose;
in vec4 detail;
uniform vec2 size;
out vec2 uv;
out float opacity;
void main(){
  float c=cos(detail.x),s=sin(detail.x);vec2 p=corner*pose.zw;
  p=mat2(c,-s,s,c)*p+pose.xy;
  gl_Position=vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0.,1.);
  uv=(vec2(mod(detail.y,4.),floor(detail.y/4.))+corner+.5)/vec2(4.,2.);
  opacity=detail.z;
}`
const fragmentSource=`#version 300 es
precision mediump float;
uniform sampler2D atlas;
in vec2 uv;
in float opacity;
out vec4 color;
void main(){vec4 paint=texture(atlas,uv);if(paint.a<.005)discard;color=vec4(paint.rgb,paint.a*opacity);}`

export function createCoastalDecorations(gl:WebGL2RenderingContext,palette:CoastalPalette){
  const shaders:WebGLShader[]=[],buffers:WebGLBuffer[]=[]
  let program:WebGLProgram|null=null,texture:WebGLTexture|null=null,vao:WebGLVertexArrayObject|null=null
  const dispose=()=>{
    shaders.forEach(shader=>gl.deleteShader(shader));buffers.forEach(buffer=>gl.deleteBuffer(buffer))
    if(program)gl.deleteProgram(program);if(texture)gl.deleteTexture(texture);if(vao)gl.deleteVertexArray(vao)
  }
  let dataBuffer:WebGLBuffer|null=null
  try{
    const compile=(type:number,source:string)=>{
      const shader=gl.createShader(type);if(!shader)throw new Error('Decoration shader unavailable')
      shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error('Decoration shader compilation failed')
      return shader
    }
    program=gl.createProgram();if(!program)throw new Error('Decoration program unavailable')
    gl.attachShader(program,compile(gl.VERTEX_SHADER,vertexSource));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragmentSource));gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('Decoration program linking failed')
    gl.useProgram(program);vao=gl.createVertexArray();gl.bindVertexArray(vao)
    const corners=gl.createBuffer();if(!corners)throw new Error('Decoration vertices unavailable');buffers.push(corners)
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.5,-.5,.5,-.5,-.5,.5,.5,.5]),gl.STATIC_DRAW)
    const corner=gl.getAttribLocation(program,'corner');gl.enableVertexAttribArray(corner);gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0)
    dataBuffer=gl.createBuffer();if(!dataBuffer)throw new Error('Decoration instances unavailable');buffers.push(dataBuffer)
    gl.bindBuffer(gl.ARRAY_BUFFER,dataBuffer);gl.bufferData(gl.ARRAY_BUFFER,maxDecorations*8*4,gl.DYNAMIC_DRAW)
    for(const [name,offset] of [['pose',0],['detail',16]] as const){
      const location=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,4,gl.FLOAT,false,32,offset);gl.vertexAttribDivisor(location,1)
    }
    texture=gl.createTexture();if(!texture)throw new Error('Decoration texture unavailable')
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,createDecorationAtlas(palette))
    gl.uniform1i(gl.getUniformLocation(program,'atlas'),2)
  }catch(error){dispose();throw error}
  const sizeLocation=gl.getUniformLocation(program!,'size'),instances=new Float32Array(maxDecorations*8)
  return {
    draw(items:CoastDecoration[],width:number,height:number,time:number,opacity:(item:CoastDecoration)=>number){
      if(!items.length)return
      items.forEach((item,index)=>{
        const {x,y,angle,tile}=coastalDecorationPose(item,time)
        instances.set([x,y,item.width,item.height,angle,tile,opacity(item),0],index*8)
      })
      gl.useProgram(program);gl.bindVertexArray(vao);gl.uniform2f(sizeLocation,width,height)
      gl.bindBuffer(gl.ARRAY_BUFFER,dataBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,instances.subarray(0,items.length*8))
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,items.length);gl.disable(gl.BLEND)
    },dispose,
  }
}



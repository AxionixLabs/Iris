import type {CoastalPalette} from './palette'
import {createCoastalDecorations,planCoastalDecorations,type CoastDecoration,type CoastDecorationPlan,type CoastPalmPlacement} from './decorations'

export type CoastRect = {x:number;y:number;width:number;height:number;key?:string}
const gridStep = 10
const distanceRange = 180
const maxScenePixels = 900_000

const vertexSource = `#version 300 es
in vec2 position;
void main(){gl_Position=vec4(position,0.,1.);}`
const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D field;
uniform sampler2D previousField;
uniform float fieldBlend;
uniform vec2 resolution;
uniform vec2 size;
uniform float time;
uniform vec3 deepColor,waterColor,shallowColor,sandColor,landColor,foamColor;
out vec4 color;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec2 uv=vec2(gl_FragCoord.x/resolution.x,1.-gl_FragCoord.y/resolution.y);
  vec2 p=uv*size;
  float d=(mix(texture(previousField,uv).r,texture(field,uv).r,fieldBlend)-.5)*360.;
  float drift=sin(p.x*.009+p.y*.004-time*.3)*2.+sin(p.y*.018-time*.4);
  float waterDepth=smoothstep(18.,170.,d);
  vec3 sea=mix(shallowColor,waterColor,smoothstep(8.,65.,d));
  sea=mix(sea,deepColor,waterDepth*.8);
  float swell=sin(p.x*.012+p.y*.024-time*.55)+sin(p.x*.019-p.y*.01+time*.34);
  sea+=swell*.012;
  float cycle=fract(time*.085);
  float waveDistance=12.+cycle*64.;
  float wave=exp(-pow((d+drift-waveDistance)/2.4,2.))*sin(cycle*3.14159);
  float secondCycle=fract(time*.085+.5);
  wave+=exp(-pow((d+drift-12.-secondCycle*64.)/2.1,2.))*sin(secondCycle*3.14159)*.55;
  float foam=exp(-pow((d+drift-8.)/3.5,2.))*.3+wave*.36;
  sea=mix(sea,foamColor,clamp(foam,0.,.65));
  vec3 beach=mix(landColor,sandColor,smoothstep(-30.,8.,d));
  float wet=exp(-pow((d-2.)/8.,2.));beach*=1.-wet*.09;
  vec3 result=mix(beach,sea,smoothstep(4.,15.,d+drift*.45));
  float grain=(hash(floor(p*.9))-.5)*.018;
  result+=grain;
  // A broad, quiet light patch gives the open water depth without extra layers.
  result+=vec3(.014,.021,.018)*exp(-dot((uv-vec2(.73,.78))*vec2(1.2,1.8),(uv-vec2(.73,.78))*vec2(1.2,1.8))*3.);
  color=vec4(result,1.);
}`

function noise(x:number,y:number) {
  return Math.sin(x*.013+y*.007)*7 + Math.sin(x*.031-y*.018)*3 + Math.cos(x*.009-y*.023)*4
}

function rectDistance(x:number,y:number,rect:CoastRect){
  const radius=Math.min(35,rect.width/3,rect.height/3)
  const dx=Math.abs(x-rect.x-rect.width/2)-(rect.width/2-radius)
  const dy=Math.abs(y-rect.y-rect.height/2)-(rect.height/2-radius)
  return Math.hypot(Math.max(dx,0),Math.max(dy,0))+Math.min(Math.max(dx,dy),0)-radius
}

function sceneDistance(x:number,y:number,width:number,height:number,rects:CoastRect[]){
  let distance=y-(height*.32-x*.1+Math.sin(x/width*5)*height*.035)
  for(const rect of rects)distance=Math.min(distance,rectDistance(x,y,rect)-9)
  return distance+noise(x,y)
}

function fieldPixels(width:number,height:number,rects:CoastRect[],islands:CoastRect[]) {
  const columns=Math.ceil(width/gridStep)+1,rows=Math.ceil(height/gridStep)+1
  const pixels=new Uint8Array(columns*rows)
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const x=column/(columns-1)*width,y=row/(rows-1)*height
    let distance=sceneDistance(x,y,width,height,rects)
    for(const island of islands){
      const local=rectDistance(x,y,island)+noise(x,y)*.35
      const blend=Math.max(36-Math.abs(distance-local),0)/36
      distance=Math.min(distance,local)-blend*blend*9
    }
    pixels[row*columns+column]=Math.round(Math.max(0,Math.min(1,.5+distance/(distanceRange*2)))*255)
  }
  return {columns,rows,pixels}
}

export function createCoastalRenderer(canvas:HTMLCanvasElement,palette:CoastalPalette) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'})
  if(!gl)throw new Error('WebGL2 unavailable')
  const shaders:WebGLShader[]=[]
  const textures:WebGLTexture[]=[]
  let program:WebGLProgram|null=null,buffer:WebGLBuffer|null=null,texture:WebGLTexture|null=null
  let vao:WebGLVertexArrayObject|null=null,decorations:ReturnType<typeof createCoastalDecorations>|null=null
  let decorationPlan:CoastDecorationPlan={items:[],islands:[]}
  let frame=0,active=false,disposed=false,last=0,elapsed=0,fps=30
  let width=1,height=1,geometry='',palmGeometry='',fieldGeometry='',rects:CoastRect[]=[]
  let currentTexture=0,fieldReady=false,morphStarted=0,lastSeed=-1
  let appearedAt=new Map<string,number>()
  const decorationKey=(item:CoastDecoration)=>[item.kind,item.x,item.y,item.width,item.height,item.phase].join(':')
  const release=()=>{
    window.cancelAnimationFrame(frame)
    decorations?.dispose()
    textures.forEach(item=>gl.deleteTexture(item))
    if(buffer)gl.deleteBuffer(buffer)
    if(program)gl.deleteProgram(program)
    if(vao)gl.deleteVertexArray(vao)
    shaders.forEach(shader=>gl.deleteShader(shader))
  }
  try{
    const compile=(type:number,source:string)=>{
      const shader=gl.createShader(type)
      if(!shader)throw new Error('Scene shader unavailable')
      shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error('Scene shader compilation failed')
      return shader
    }
    program=gl.createProgram()
    if(!program)throw new Error('Scene program unavailable')
    gl.attachShader(program,compile(gl.VERTEX_SHADER,vertexSource))
    gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragmentSource))
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('Scene program linking failed')
    gl.useProgram(program)
    vao=gl.createVertexArray();if(!vao)throw new Error('Scene vertices unavailable');gl.bindVertexArray(vao)
    buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const position=gl.getAttribLocation(program,'position')
    gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
    for(let index=0;index<2;index++){
      texture=gl.createTexture()
      if(!texture)throw new Error('Scene texture unavailable')
      textures.push(texture);gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    }
    gl.uniform1i(gl.getUniformLocation(program,'field'),0)
    gl.uniform1i(gl.getUniformLocation(program,'previousField'),1)
    for(const key of ['deep','water','shallow','sand','land','foam'] as const){
      const hex=palette[key].slice(1)
      gl.uniform3f(gl.getUniformLocation(program,`${key}Color`),parseInt(hex.slice(0,2),16)/255,parseInt(hex.slice(2,4),16)/255,parseInt(hex.slice(4,6),16)/255)
    }
  }catch(error){release();throw error}
  try{decorations=createCoastalDecorations(gl,palette)}catch{/* The coast remains available if optional sprites cannot initialize. */}
  const resolutionLocation=gl.getUniformLocation(program!,'resolution')
  const sizeLocation=gl.getUniformLocation(program!,'size')
  const timeLocation=gl.getUniformLocation(program!,'time')
  const blendLocation=gl.getUniformLocation(program!,'fieldBlend')
  const draw=()=>{
    if(disposed||gl.isContextLost())return
    gl.useProgram(program);gl.bindVertexArray(vao)
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform2f(resolutionLocation,canvas.width,canvas.height)
    gl.uniform2f(sizeLocation,width,height);gl.uniform1f(timeLocation,elapsed)
    const progress=active?Math.max(0,Math.min(1,(performance.now()-morphStarted)/650)):1
    const blend=progress*progress*(3-2*progress)
    gl.uniform1f(blendLocation,blend)
    gl.drawArrays(gl.TRIANGLES,0,3)
    const now=performance.now()
    decorations?.draw(decorationPlan.items,width,height,elapsed,item=>!active?1:Math.max(0,Math.min(1,(now-(appearedAt.get(decorationKey(item))||0))/250)))
  }
  const tick=(now:number)=>{
    if(!active||disposed)return
    frame=window.requestAnimationFrame(tick)
    if(last&&now-last<1000/fps-1)return
    elapsed+=last?Math.min((now-last)/1000,.12):0
    last=now;draw()
  }
  return {
    resize(nextWidth:number,nextHeight:number,nextRects:CoastRect[],protectedRects:CoastRect[],palms:CoastPalmPlacement){
      if(disposed)return
      width=Math.max(1,Math.round(nextWidth));height=Math.max(1,Math.round(nextHeight));rects=nextRects.slice(0,10)
      const ratio=Math.min(window.devicePixelRatio||1,1.25,Math.sqrt(maxScenePixels/(width*height)))
      const nextGeometry=JSON.stringify([width,height,ratio,...[rects,protectedRects].map(list=>list.map(rect=>[rect.x,rect.y,rect.width,rect.height].map(Math.round)))])
      const nextPalmGeometry=JSON.stringify([palms.seed,...[palms.panels,palms.guards].map(list=>list.map(rect=>[rect.key,...[rect.x,rect.y,rect.width,rect.height].map(Math.round)]))])
      if(nextGeometry===geometry&&nextPalmGeometry===palmGeometry)return
      palmGeometry=nextPalmGeometry
      const nextPlan=decorations?planCoastalDecorations(width,height,protectedRects,(x,y)=>sceneDistance(x,y,width,height,rects),palms,lastSeed===palms.seed?decorationPlan:undefined):{items:[],islands:[]}
      if(nextGeometry===geometry&&JSON.stringify(nextPlan)===JSON.stringify(decorationPlan))return
      geometry=nextGeometry
      decorationPlan=nextPlan
      const now=performance.now(),firstFrame=!fieldReady
      appearedAt=new Map(nextPlan.items.map(item=>{
        const key=decorationKey(item)
        return [key,lastSeed===palms.seed&&appearedAt.has(key)?appearedAt.get(key)!:firstFrame||!active?now-250:now+350]
      }))
      lastSeed=palms.seed
      canvas.dataset.sceneDecorations=JSON.stringify(decorationPlan.items)
      // Only land and offshore islands affect the distance field. Changes to
      // protected content, panel order or sprite metadata must not rebuild it.
      const normalized=(list:CoastRect[])=>list.map(rect=>[rect.x,rect.y,rect.width,rect.height].map(Math.round)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3])
      const nextFieldGeometry=JSON.stringify([width,height,ratio,normalized(rects),normalized(decorationPlan.islands)])
      if(fieldReady&&nextFieldGeometry===fieldGeometry){draw();return}
      fieldGeometry=nextFieldGeometry
      const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==pixelWidth)canvas.width=pixelWidth
      if(canvas.height!==pixelHeight)canvas.height=pixelHeight
      const field=fieldPixels(width,height,rects,decorationPlan.islands)
      currentTexture=1-currentTexture
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[currentTexture]);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,field.columns,field.rows,0,gl.RED,gl.UNSIGNED_BYTE,field.pixels)
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[1-currentTexture])
      if(!fieldReady)gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,field.columns,field.rows,0,gl.RED,gl.UNSIGNED_BYTE,field.pixels)
      morphStarted=fieldReady?performance.now():-1000;fieldReady=true
      draw()
    },
    setMotion(enabled:boolean,nextFps:number){
      fps=nextFps
      if(active===enabled)return
      active=enabled;last=0;window.cancelAnimationFrame(frame)
      if(active)frame=window.requestAnimationFrame(tick)
      else if(fieldReady)draw()
    },
    dispose(){disposed=true;active=false;release()},
  }
}


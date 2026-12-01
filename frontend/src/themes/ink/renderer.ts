import type {InkPalette} from './palette'
import {blendInkFields,buildInkField,inkGeometryKey,planInkMountains,type InkField,type InkRect} from './decorations'
export type {InkRect} from './decorations'

const vertexSource=`#version 300 es
in vec2 position;
void main(){gl_Position=vec4(position,0.,1.);}`
const fragmentSource=`#version 300 es
precision highp float;
uniform sampler2D field,previousField;
uniform vec2 resolution,size;
uniform float time,seed,fieldBlend;
uniform int mountainCount;
uniform vec4 mountainShape[9],mountainDetail[9],mountainBounds[9];
uniform vec3 paperColor,farColor,middleColor,nearColor,cloudColor;
out vec4 color;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,v=0.;for(int i=0;i<3;i++){v+=a*noise(p);p=mat2(.8,.6,-.6,.8)*p*2.03+17.1;a*=.5;}return v/.875;}
void main(){
  vec2 uv=vec2(gl_FragCoord.x/resolution.x,1.-gl_FragCoord.y/resolution.y),p=uv*size;
  vec2 distances=(mix(texture(previousField,uv).rg,texture(field,uv).rg,fieldBlend)-.5)*320.;
  float d=distances.r,guard=distances.g;
  // The same continuous field shapes every cloud bank. Elongated domain
  // noise breaks the edge into mist and dry ink instead of outlining a card.
  vec2 flow=vec2(p.x*.013-time*.009,p.y*.037+seed);
  float vapor=fbm(flow+vec2(fbm(flow*.48)*1.8,0));
  // Keep cloud banks close to their semantic panel edge. The panel remains
  // readable through a light wash instead of becoming a full white cloud.
  float edge=d+(vapor-.5)*12.;
  float cloudCore=1.-smoothstep(-3.,16.,edge);
  float cloudRim=exp(-pow(edge/10.,2.))*smoothstep(.34,.82,vapor);
  float cloud=clamp(cloudCore*.34+cloudRim*.24,0.,.56);
  // A quiet underpainting continues beneath panels. Local cloud washes keep
  // text readable without cutting the scene at the sidebar/main boundary.
  float freeSpace=mix(.22,1.,smoothstep(8.,30.,d))*smoothstep(0.,12.,guard);
  float fibres=fbm(vec2(p.x*.041+p.y*.018,p.y*.019)+vec2(seed,time*.006));
  float wash=fbm(p*.014+vec2(seed,time*.012));
  float mist=fbm(vec2(p.x*.008-time*.016,p.y*.027+seed));
  float edgeNoise=(noise(p*.095+seed)-.5)*3.;
  vec3 result=paperColor;
  if(freeSpace>.001)for(int i=0;i<9;i++){
    if(i>=mountainCount)break;
    vec4 m=mountainShape[i],style=mountainDetail[i],b=mountainBounds[i];
    float vignette=smoothstep(b.x,b.x+20.,p.x)*(1.-smoothstep(b.x+b.z-20.,b.x+b.z,p.x));
    vignette*=smoothstep(b.y,b.y+18.,p.y)*(1.-smoothstep(b.y+b.w-24.,b.y+b.w,p.y));
    if(vignette<.001)continue;
    float localSeed=style.y+seed;
    float u=(p.x-m.x)/max(m.z*.5,1.);
    float profile=max(exp(-pow(abs(u),1.45)*2.1),.67*exp(-pow(abs(u+.9),1.35)*3.3));
    float ridgeNoise=noise(vec2(p.x*.021+localSeed,time*.014+localSeed));
    float ridge=m.y-m.w*profile*(.91+ridgeNoise*.2);
    float body=smoothstep(-2.2,3.,p.y-ridge+edgeNoise);
    float toe=1.-smoothstep(m.y-m.w*.03,m.y+m.w*.34,p.y);
    // Mountain material is synthesized every frame: broken brush fibres,
    // pooled pigment and slow wet diffusion all share the generated ridge.
    float pooled=exp(-abs(p.y-ridge-4.)/max(10.,m.w*.25));
    float density=(.36+style.x*.35)*( .54+fibres*.38+pooled*.22);
    density*=1.-smoothstep(.38,.8,mist)*.65;
    float alpha=body*toe*vignette*freeSpace*density*(.78+wash*.22);
    vec3 ink=mix(farColor,middleColor,style.x);
    ink=mix(ink,nearColor,style.x*pooled*.78);
    result=mix(result,ink,alpha);
  }
  float filaments=smoothstep(.56,.84,vapor)*exp(-abs(d-17.)/34.);
  result=mix(result,paperColor,filaments*.38);
  result=mix(result,cloudColor,cloud);
  // A restrained deposit keeps the edge ink-like without a cartoon outline.
  float deposit=exp(-pow((edge-7.)/13.,2.))*(1.-cloud)*smoothstep(.35,.78,vapor);
  result=mix(result,nearColor,deposit*.075);
  result=mix(paperColor,result,smoothstep(-2.,8.,guard));
  float grain=(hash(floor(p*1.25))-.5)*.006;
  color=vec4(result+grain,1.);
}`

// Geometry textures contain only signed distances. No mountain/cloud bitmap,
// offscreen painting or pre-rendered scene is used by this renderer.
export function createInkRenderer(canvas:HTMLCanvasElement,palette:InkPalette){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:true})
  if(!gl)throw Error('WebGL2 unavailable')
  const shaders:WebGLShader[]=[],textures:WebGLTexture[]=[]
  let program:WebGLProgram|null=null,buffer:WebGLBuffer|null=null,vao:WebGLVertexArrayObject|null=null
  let width=1,height=1,geometry='',landscapeGeometry='',fieldReady=false,morphStarted=0,revision=0,mountainRevision=0
  let fromField:InkField|null=null,toField:InkField|null=null
  let frame=0,active=false,disposed=false,invalidated=false,last=0,elapsed=0,fps=24
  const release=()=>{
    cancelAnimationFrame(frame)
    // Context loss already released this generation's resources. Deleting
    // those old handles after restoration would target the new GL generation.
    if(invalidated)return
    textures.forEach(t=>gl.deleteTexture(t));shaders.forEach(s=>gl.deleteShader(s));gl.deleteProgram(program);gl.deleteBuffer(buffer);gl.deleteVertexArray(vao)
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
    gl.useProgram(program);vao=gl.createVertexArray();gl.bindVertexArray(vao);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
    for(let i=0;i<2;i++){
      const texture=gl.createTexture();if(!texture)throw Error('Ink field unavailable')
      textures.push(texture);gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    }
    gl.uniform1i(gl.getUniformLocation(program,'field'),0);gl.uniform1i(gl.getUniformLocation(program,'previousField'),1)
    for(const key of ['paper','far','middle','near','cloud'] as const){
      const color=palette[key].slice(1)
      gl.uniform3f(gl.getUniformLocation(program,`${key}Color`),...([0,2,4].map(i=>parseInt(color.slice(i,i+2),16)/255) as [number,number,number]))
    }
  }catch(error){release();throw error}
  const uniform=(name:string)=>gl.getUniformLocation(program!,name)
  const locations={resolution:uniform('resolution'),size:uniform('size'),time:uniform('time'),seed:uniform('seed'),blend:uniform('fieldBlend'),count:uniform('mountainCount'),shape:uniform('mountainShape[0]'),detail:uniform('mountainDetail[0]'),bounds:uniform('mountainBounds[0]')}
  const transitionProgress=()=>{
    const t=active?Math.max(0,Math.min(1,(performance.now()-morphStarted)/650)):1
    return t*t*(3-2*t)
  }
  const draw=()=>{
    if(disposed||!fieldReady||gl.isContextLost())return
    gl.useProgram(program);gl.bindVertexArray(vao);gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform2f(locations.resolution,canvas.width,canvas.height);gl.uniform2f(locations.size,width,height);gl.uniform1f(locations.time,elapsed)
    gl.uniform1f(locations.blend,transitionProgress());gl.drawArrays(gl.TRIANGLES,0,3)
  }
  const tick=(now:number)=>{
    if(!active||disposed)return
    frame=requestAnimationFrame(tick)
    if(last&&now-last<1000/fps-1)return
    elapsed+=last?Math.min((now-last)/1000,.12):0;last=now;draw()
  }
  return {
    resize(w:number,h:number,panels:InkRect[],guards:InkRect[],seed:number){
      if(disposed||invalidated||!w||!h)return
      width=Math.round(w);height=Math.round(h)
      const ratio=Math.min(devicePixelRatio||1,1.25,Math.sqrt(720_000/(width*height)))
      const key=inkGeometryKey(width,height,panels,guards,seed)+ratio
      if(key===geometry)return
      geometry=key
      const nextLandscapeGeometry=JSON.stringify([width,height,seed])
      gl.useProgram(program)
      if(nextLandscapeGeometry!==landscapeGeometry){
        landscapeGeometry=nextLandscapeGeometry
        const mountains=planInkMountains(width,height,seed)
        const shape=new Float32Array(36),detail=new Float32Array(36),bounds=new Float32Array(36)
        mountains.forEach((m,i)=>{shape.set([m.x,m.y,m.width,m.height],i*4);detail.set([m.depth,m.phase,0,0],i*4);bounds.set([m.bounds.x,m.bounds.y,m.bounds.width,m.bounds.height],i*4)})
        gl.uniform1i(locations.count,mountains.length);gl.uniform1f(locations.seed,seed*97)
        gl.uniform4fv(locations.shape,shape);gl.uniform4fv(locations.detail,detail);gl.uniform4fv(locations.bounds,bounds)
        canvas.dataset.mountainRevision=String(++mountainRevision);canvas.dataset.mountainPlan=JSON.stringify(mountains)
      }
      const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio))
      if(canvas.width!==pixelWidth)canvas.width=pixelWidth
      if(canvas.height!==pixelHeight)canvas.height=pixelHeight
      const field=buildInkField(width,height,panels,guards)
      const visibleField=fromField&&toField?blendInkFields(fromField,toField,transitionProgress()):field
      fromField=blendInkFields(visibleField,field,0);toField=field
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[0]);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,field.columns,field.rows,0,gl.RG,gl.UNSIGNED_BYTE,field.pixels)
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[1])
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,fromField.columns,fromField.rows,0,gl.RG,gl.UNSIGNED_BYTE,fromField.pixels)
      morphStarted=fieldReady?performance.now():-1000;fieldReady=true
      canvas.dataset.fieldRevision=String(++revision)
      canvas.dataset.sceneRegions=JSON.stringify(panels);canvas.dataset.sceneSeed=String(seed);draw()
    },
    setMotion(enabled:boolean,rate:number){if(invalidated)return;fps=rate;if(active===enabled)return;active=enabled;last=0;cancelAnimationFrame(frame);if(active)frame=requestAnimationFrame(tick);else draw()},
    contextLost(){invalidated=true;active=false;cancelAnimationFrame(frame)},
    dispose(){disposed=true;active=false;release()},
  }
}

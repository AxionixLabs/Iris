import { useEffect, useRef } from 'react'
import { useLiquidGlass } from './DisplayMode'

// React StrictMode replays effects on a connected canvas. Release its context
// after actual removal so replay can safely reuse the canvas and context.
const releaseCanvas = (canvas:HTMLCanvasElement, gl:WebGL2RenderingContext) => {
  canvas.width=1;canvas.height=1
  queueMicrotask(()=>{
    if(!canvas.isConnected)gl.getExtension('WEBGL_lose_context')?.loseContext()
  })
}

type Rgb = {r:number;g:number;b:number}
const parseHexColor = (value:string):Rgb|null => {
  const hex=String(value||'').trim().replace(/^#/,'')
  if(!/^[0-9a-f]{6}$/i.test(hex)) return null
  return {r:parseInt(hex.slice(0,2),16),g:parseInt(hex.slice(2,4),16),b:parseInt(hex.slice(4,6),16)}
}
const mixHexColor = (base:string, accent:string, amount:number) => {
  const baseRgb=parseHexColor(base)
  const accentRgb=parseHexColor(accent)
  if(!baseRgb||!accentRgb) return base
  const ratio=Math.max(0,Math.min(1,amount))
  const channel=(name:keyof Rgb)=>Math.round(baseRgb[name]+(accentRgb[name]-baseRgb[name])*ratio)
  return `rgb(${channel('r')},${channel('g')},${channel('b')})`
}

type GlobalLiquidGlassBackdropProps = { light:boolean; accent:string }
const GlobalLiquidGlassBackdropCanvas = ({light,accent}:GlobalLiquidGlassBackdropProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', {alpha:true, antialias:false, premultipliedAlpha:false})
    if (!gl) return
    const vertexSource = `#version 300 es
      in vec2 a_position;
      out vec2 v_uv;
      void main(){v_uv=a_position*.5+.5;gl_Position=vec4(a_position,0.,1.);}`
    const fragmentSource = `#version 300 es
      precision highp float;
      uniform sampler2D u_scene;
      uniform vec2 u_resolution;
      uniform float u_time;
      uniform vec3 u_tint;
      in vec2 v_uv;
      out vec4 outColor;
      vec3 sampleScene(vec2 uv){return texture(u_scene,clamp(uv,.001,.999)).rgb;}
      void main(){
        vec2 uv=vec2(v_uv.x,1.-v_uv.y);
        vec2 warp=vec2(sin(uv.y*16.+u_time*.34)*.006,cos(uv.x*14.-u_time*.28)*.005);
        vec2 dispersion=vec2(.0028+.0015*sin(u_time*.5),0.);
        vec2 bent=uv+warp;
        vec3 color=vec3(sampleScene(bent+dispersion).r,sampleScene(bent).g,sampleScene(bent-dispersion).b);
        color=mix(color,u_tint,.12);
        float vignette=1.-smoothstep(.2,.8,length(uv-.5));
        color+=vec3(.16,.20,.34)*vignette*.12;
        outColor=vec4(color,.86);
      }`
    const compile = (type:number, source:string) => {
      const shader=gl.createShader(type)
      if(!shader)return null
      gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);return null}
      return shader
    }
    const vertex=compile(gl.VERTEX_SHADER,vertexSource)
    const fragment=compile(gl.FRAGMENT_SHADER,fragmentSource)
    if(!vertex||!fragment){if(vertex)gl.deleteShader(vertex);if(fragment)gl.deleteShader(fragment);releaseCanvas(canvas,gl);return}
    const program=gl.createProgram()
    const buffer=gl.createBuffer()
    const texture=gl.createTexture()
    const sceneCanvas=document.createElement('canvas')
    const sceneContext=sceneCanvas.getContext('2d')
    const releaseResources=()=>{
      if(texture)gl.deleteTexture(texture)
      if(buffer)gl.deleteBuffer(buffer)
      if(program)gl.deleteProgram(program)
      gl.deleteShader(vertex);gl.deleteShader(fragment)
      sceneCanvas.width=1;sceneCanvas.height=1;releaseCanvas(canvas,gl)
    }
    if(!program||!buffer||!texture||!sceneContext){releaseResources();return}
    gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){releaseResources();return}
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    const positionLocation=gl.getAttribLocation(program,'a_position')
    const sceneLocation=gl.getUniformLocation(program,'u_scene')
    const resolutionLocation=gl.getUniformLocation(program,'u_resolution')
    const timeLocation=gl.getUniformLocation(program,'u_time')
    const tintLocation=gl.getUniformLocation(program,'u_tint')
    let width=1,height=1,frame=0,stopped=false
    const resize=()=>{
      const rect=canvas.getBoundingClientRect();const dpr=Math.min(window.devicePixelRatio||1,1.5)
      width=Math.max(1,Math.round(rect.width*dpr));height=Math.max(1,Math.round(rect.height*dpr))
      canvas.width=width;canvas.height=height;sceneCanvas.width=width;sceneCanvas.height=height;gl.viewport(0,0,width,height)
    }
    const drawTexture=(seconds:number)=>{
      const ctx=sceneContext;ctx.clearRect(0,0,width,height)
      const base=ctx.createLinearGradient(0,0,width,height)
      base.addColorStop(0,mixHexColor(light?'#d9e6fb':'#10182f',accent,light?.1:.12));base.addColorStop(.48,mixHexColor(light?'#cde8eb':'#172852',accent,light?.14:.18));base.addColorStop(1,light?'#eadcf7':'#291844')
      ctx.fillStyle=base;ctx.fillRect(0,0,width,height)
      const glow=(x:number,y:number,r:number,color:string)=>{const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,width,height)}
      glow(width*(.18+Math.sin(seconds*.18)*.03),height*.12,Math.min(width,height)*.68,light?'rgba(55,211,184,.26)':'rgba(55,226,198,.29)')
      glow(width*(.86+Math.cos(seconds*.16)*.04),height*.24,Math.min(width,height)*.72,light?'rgba(117,117,238,.23)':'rgba(122,105,255,.31)')
      glow(width*.5,height*(.96+Math.sin(seconds*.27)*.03),Math.min(width,height)*.58,light?'rgba(241,152,204,.15)':'rgba(235,92,177,.16)')
      ctx.save();ctx.globalAlpha=light?.12:.16;ctx.strokeStyle=light?'#fff':'#bfcbff';ctx.lineWidth=Math.max(1,width/1400)
      const gap=Math.max(30,Math.round(width/18));for(let x=0;x<=width;x+=gap){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke()}for(let y=0;y<=height;y+=gap){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke()}ctx.restore()
      ctx.save();ctx.globalAlpha=.35;ctx.lineCap='round'
      for(let i=0;i<9;i++){const y=height*(.18+i*.09)+Math.sin(seconds*.52+i)*height*.015;const x=width*(.02+i*.08)+Math.cos(seconds*.35+i)*width*.018;const len=width*(.24+(i%3)*.08);const g=ctx.createLinearGradient(x,y,x+len,y);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.5,i%2?'rgba(78,226,215,.7)':'rgba(155,128,255,.72)');g.addColorStop(1,'rgba(255,255,255,0)');ctx.strokeStyle=g;ctx.lineWidth=Math.max(2,width/260);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+len,y+Math.sin(i)*height*.03);ctx.stroke()}ctx.restore()
    }
    const observer=new ResizeObserver(resize);observer.observe(canvas);resize()
    const render=(now:number)=>{if(stopped||document.hidden){frame=0;return}const seconds=now/1000;drawTexture(seconds);gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sceneCanvas);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(positionLocation);gl.vertexAttribPointer(positionLocation,2,gl.FLOAT,false,0,0);gl.uniform1i(sceneLocation,0);gl.uniform2f(resolutionLocation,width,height);gl.uniform1f(timeLocation,seconds);gl.uniform3f(tintLocation,light?.76:.16,light?.86:.22,light?1:.5);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frame=window.requestAnimationFrame(render)}
    const onVisibility=()=>{if(document.hidden){window.cancelAnimationFrame(frame);frame=0}else if(!frame&&!stopped){frame=window.requestAnimationFrame(render)}}
    document.addEventListener('visibilitychange',onVisibility)
    onVisibility()
    return()=>{stopped=true;window.cancelAnimationFrame(frame);observer.disconnect();document.removeEventListener('visibilitychange',onVisibility);releaseResources()}
  },[light,accent])
  return <canvas ref={canvasRef} className="global-liquid-glass-canvas" aria-hidden="true"/>
}
type LiquidGlassSurfaceLayerProps = { light:boolean; accent:string }
type LiquidGlassSurfaceBuffer = { rects:Float32Array; radii:Float32Array; count:number }
const LiquidGlassSurfaceCanvas = ({light,accent}:LiquidGlassSurfaceLayerProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', {alpha:true, antialias:false, premultipliedAlpha:false})
    if (!gl) return
    const vertexSource = `#version 300 es
      in vec2 a_position;
      out vec2 v_uv;
      void main(){v_uv=a_position*.5+.5;gl_Position=vec4(a_position,0.,1.);}`
    const fragmentSource = `#version 300 es
      precision highp float;
      const int MAX_SURFACES=48;
      uniform sampler2D u_scene;
      uniform vec2 u_resolution;
      uniform float u_time;
      uniform vec3 u_tint;
      uniform int u_count;
      uniform vec4 u_rects[MAX_SURFACES];
      uniform float u_radii[MAX_SURFACES];
      in vec2 v_uv;
      out vec4 outColor;
      vec3 sampleScene(vec2 uv){return texture(u_scene,clamp(uv,.001,.999)).rgb;}
      float roundedBoxSdf(vec2 p,vec2 halfSize,float radius){
        vec2 q=abs(p)-halfSize+radius;
        return length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
      }
      void main(){
        vec2 pixel=vec2(v_uv.x*u_resolution.x,v_uv.y*u_resolution.y);
        float inside=0.;
        float edge=0.;
        float topEdge=0.;
        for(int i=0;i<MAX_SURFACES;i++){
          if(i>=u_count)break;
          vec4 rect=u_rects[i];
          vec2 halfSize=rect.zw*.5;
          vec2 center=rect.xy+halfSize;
          float radius=min(u_radii[i],min(halfSize.x,halfSize.y)-1.);
          float sdf=roundedBoxSdf(pixel-center,halfSize,radius);
          inside=max(inside,1.-step(0.,sdf));
          edge=max(edge,1.-smoothstep(0.,2.4,abs(sdf)));
          float top=smoothstep(-3.,0.,pixel.y-(rect.y+rect.w));
          topEdge=max(topEdge,top*edge);
        }
        if(inside<=0.){outColor=vec4(0.);return;}
        vec2 uv=vec2(v_uv.x,1.-v_uv.y);
        vec2 warp=vec2(sin(uv.y*22.+u_time*.42)*.004,cos(uv.x*18.-u_time*.32)*.003);
        vec2 dispersion=vec2(.0025+.0012*sin(u_time*.6),.0008);
        vec2 bent=uv+warp;
        vec3 color=vec3(sampleScene(bent+dispersion).r,sampleScene(bent).g,sampleScene(bent-dispersion).b);
        float shimmer=.5+.5*sin((uv.x+uv.y)*19.-u_time*.75);
        color=mix(color,u_tint,.24);
        color+=vec3(.25,.32,.58)*topEdge*.22;
        color+=vec3(.12,.18,.34)*edge*shimmer*.18;
        float alpha=clamp(inside*.022+edge*.34+topEdge*.12,0.,.42);
        outColor=vec4(color,alpha);
      }`
    const compile = (type:number, source:string) => {
      const shader=gl.createShader(type)
      if(!shader)return null
      gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);return null}
      return shader
    }
    const vertex=compile(gl.VERTEX_SHADER,vertexSource)
    const fragment=compile(gl.FRAGMENT_SHADER,fragmentSource)
    if(!vertex||!fragment){if(vertex)gl.deleteShader(vertex);if(fragment)gl.deleteShader(fragment);releaseCanvas(canvas,gl);return}
    const program=gl.createProgram()
    const buffer=gl.createBuffer()
    const texture=gl.createTexture()
    const sceneCanvas=document.createElement('canvas')
    const sceneContext=sceneCanvas.getContext('2d')
    const releaseResources=()=>{
      if(texture)gl.deleteTexture(texture)
      if(buffer)gl.deleteBuffer(buffer)
      if(program)gl.deleteProgram(program)
      gl.deleteShader(vertex);gl.deleteShader(fragment)
      sceneCanvas.width=1;sceneCanvas.height=1;releaseCanvas(canvas,gl)
    }
    if(!program||!buffer||!texture||!sceneContext){releaseResources();return}
    gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){releaseResources();return}
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    const positionLocation=gl.getAttribLocation(program,'a_position')
    const sceneLocation=gl.getUniformLocation(program,'u_scene')
    const resolutionLocation=gl.getUniformLocation(program,'u_resolution')
    const timeLocation=gl.getUniformLocation(program,'u_time')
    const tintLocation=gl.getUniformLocation(program,'u_tint')
    const countLocation=gl.getUniformLocation(program,'u_count')
    const rectsLocation=gl.getUniformLocation(program,'u_rects')
    const radiiLocation=gl.getUniformLocation(program,'u_radii')
    let width=1,height=1,frame=0,stopped=false,measureFrame=0
    let surfaces:LiquidGlassSurfaceBuffer={rects:new Float32Array(48*4),radii:new Float32Array(48),count:0}
    const dpr=()=>Math.min(window.devicePixelRatio||1,1.5)
    const resize=()=>{
      const rect=canvas.getBoundingClientRect();const scale=dpr()
      width=Math.max(1,Math.round(rect.width*scale));height=Math.max(1,Math.round(rect.height*scale))
      canvas.width=width;canvas.height=height;sceneCanvas.width=width;sceneCanvas.height=height;gl.viewport(0,0,width,height)
    }
    const measure=()=>{
      measureFrame=0
      const root=canvas.getBoundingClientRect();const scale=dpr()
      const rects=new Float32Array(48*4);const radii=new Float32Array(48);let count=0
      const selector='.global-liquid-glass-shell .topbar,.global-liquid-glass-shell .sidebar,.global-liquid-glass-shell>footer,.global-liquid-glass-shell .settings-group,.global-liquid-glass-shell .about-card,.global-liquid-glass-shell .searchbox,.global-liquid-glass-shell .clip-card,.global-liquid-glass-shell .result,.global-liquid-glass-shell .tip,.global-liquid-glass-shell .hotkey-card,.global-liquid-glass-shell .device-selector-bar,.global-liquid-glass-shell .device-info-grid>div,.global-liquid-glass-shell .device-action-panel,.global-liquid-glass-shell .device-operation-panel'
      document.querySelectorAll<HTMLElement>(selector).forEach(element=>{
        if(count>=48)return
        const rect=element.getBoundingClientRect()
        if(rect.width<8||rect.height<8||rect.bottom<root.top||rect.top>root.bottom||rect.right<root.left||rect.left>root.right)return
        const x=Math.max(0,(rect.left-root.left)*scale),y=Math.max(0,(root.bottom-rect.bottom)*scale)
        rects.set([x,y,rect.width*scale,rect.height*scale],count*4)
        const radius=parseFloat(getComputedStyle(element).borderTopLeftRadius)||8
        radii[count]=Math.min(28,radius*scale);count++
      })
      surfaces={rects,radii,count}
    }
    const requestMeasure=()=>{if(!measureFrame)measureFrame=window.requestAnimationFrame(measure)}
    const observer=new ResizeObserver(()=>{resize();requestMeasure()});observer.observe(canvas)
    const mutationObserver=new MutationObserver(requestMeasure);mutationObserver.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class','style']})
    const onScroll=()=>requestMeasure();window.addEventListener('resize',requestMeasure);document.addEventListener('scroll',onScroll,true);resize();measure()
    const drawTexture=(seconds:number)=>{
      const ctx=sceneContext;ctx.clearRect(0,0,width,height)
      const base=ctx.createLinearGradient(0,0,width,height)
      base.addColorStop(0,mixHexColor(light?'#dbe8fb':'#111a32',accent,light?.1:.12));base.addColorStop(.5,mixHexColor(light?'#cae6ec':'#172952',accent,light?.14:.18));base.addColorStop(1,light?'#eadcf7':'#291844')
      ctx.fillStyle=base;ctx.fillRect(0,0,width,height)
      const glow=(x:number,y:number,r:number,color:string)=>{const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,width,height)}
      glow(width*(.16+Math.sin(seconds*.2)*.03),height*.13,Math.min(width,height)*.62,light?'rgba(63,211,184,.26)':'rgba(50,226,202,.25)')
      glow(width*(.86+Math.cos(seconds*.17)*.04),height*.25,Math.min(width,height)*.7,light?'rgba(120,123,238,.22)':'rgba(124,102,255,.28)')
      ctx.save();ctx.globalAlpha=.32;ctx.lineCap='round'
      for(let i=0;i<8;i++){const y=height*(.18+i*.1)+Math.sin(seconds*.52+i)*height*.015;const x=width*(.04+i*.1)+Math.cos(seconds*.35+i)*width*.018;const len=width*(.22+(i%3)*.09);const g=ctx.createLinearGradient(x,y,x+len,y);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.5,i%2?'rgba(78,226,215,.7)':'rgba(155,128,255,.7)');g.addColorStop(1,'rgba(255,255,255,0)');ctx.strokeStyle=g;ctx.lineWidth=Math.max(2,width/280);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+len,y+Math.sin(i)*height*.03);ctx.stroke()}ctx.restore()
    }
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
    const render=(now:number)=>{if(stopped||document.hidden){frame=0;return}const seconds=now/1000;drawTexture(seconds);gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sceneCanvas);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(positionLocation);gl.vertexAttribPointer(positionLocation,2,gl.FLOAT,false,0,0);gl.uniform1i(sceneLocation,0);gl.uniform2f(resolutionLocation,width,height);gl.uniform1f(timeLocation,seconds);gl.uniform3f(tintLocation,light?.76:.16,light?.86:.22,light?1:.5);gl.uniform1i(countLocation,surfaces.count);gl.uniform4fv(rectsLocation,surfaces.rects);gl.uniform1fv(radiiLocation,surfaces.radii);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frame=window.requestAnimationFrame(render)}
    const onVisibility=()=>{if(document.hidden){window.cancelAnimationFrame(frame);frame=0}else if(!frame&&!stopped){frame=window.requestAnimationFrame(render)}}
    document.addEventListener('visibilitychange',onVisibility)
    onVisibility()
    return()=>{stopped=true;window.cancelAnimationFrame(frame);if(measureFrame)window.cancelAnimationFrame(measureFrame);observer.disconnect();mutationObserver.disconnect();window.removeEventListener('resize',requestMeasure);document.removeEventListener('scroll',onScroll,true);document.removeEventListener('visibilitychange',onVisibility);releaseResources()}
  },[light,accent])
  return <canvas ref={canvasRef} className="liquid-surface-gpu-canvas" aria-hidden="true"/>
}
const GlobalLiquidGlassBackdrop = (props:GlobalLiquidGlassBackdropProps) => useLiquidGlass()
  ? <GlobalLiquidGlassBackdropCanvas key={`${props.light}-${props.accent}`} {...props}/> : null
const LiquidGlassSurfaceLayer = (props:LiquidGlassSurfaceLayerProps) => useLiquidGlass()
  ? <LiquidGlassSurfaceCanvas key={`${props.light}-${props.accent}`} {...props}/> : null
export { GlobalLiquidGlassBackdrop, LiquidGlassSurfaceLayer }

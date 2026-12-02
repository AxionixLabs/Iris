import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5188'
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
try {
  for(const [width,height,dpr] of [[1325,828,1],[720,900,1.25]]) {
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr})
    const page=await context.newPage(),errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',message=>{if(message.type()==='warning'||message.type()==='error')console.log(message.text())})
    await page.route('**/__ink-renderer-test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>'}))
    await page.goto(base+'/__ink-renderer-test')
    const result=await page.evaluate(async({width,height})=>{
      const {createInkRenderer}=await import('/src/themes/ink/renderer.ts')
      const {inkPalettes}=await import('/src/themes/ink/palette.ts')
      let clock=10000,frame=0,draws=0,createdPrograms=0,deletedPrograms=0,createdTextures=0,deletedTextures=0
      const pending=new Map()
      performance.now=()=>clock
      window.requestAnimationFrame=callback=>{pending.set(++frame,callback);return frame}
      window.cancelAnimationFrame=id=>pending.delete(id)
      const step=ms=>{clock+=ms;const callbacks=[...pending.values()];pending.clear();callbacks.forEach(callback=>callback(clock))}
      const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:true})
      for(const [name,record] of Object.entries({drawArrays:()=>draws++,createProgram:()=>createdPrograms++,deleteProgram:()=>deletedPrograms++,createTexture:()=>createdTextures++,deleteTexture:()=>deletedTextures++})) {
        const original=gl[name].bind(gl);gl[name]=(...args)=>{record();return original(...args)}
      }
      let renderer=createInkRenderer(canvas,inkPalettes.dark)
      await renderer.ready
      const panels=[{x:width*.2,y:80,width:width*.6,height:80}]
      const resize=(w=width,h=height,guards=[],key='phone',phase='clear')=>renderer.resize(w,h,panels,guards,.2,key,phase)
      const revision=()=>Number(canvas.dataset.terrainRevision)
      const cloudRevision=()=>Number(canvas.dataset.cloudRevision)
      const check=(ok,message)=>{if(!ok)throw Error(message)}
      const pixels=()=>{const pixels=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels}
      resize();renderer.setMotion(true,24)
      const start=revision(),boats=canvas.dataset.visibleBoatPlan,before=draws
      const cloudStart=cloudRevision()
      for(let i=0;i<30;i++)step(50)
      check(revision()===start,'idle scenery must reuse its material cache')
      check(draws-before===30,'idle frames must only composite once')
      check(cloudRevision()===cloudStart,'drifting clouds must reuse their pigment texture')
      check(canvas.dataset.visibleBoatPlan!==boats,'boats must keep moving with a cached landscape')
      const dark=pixels()
      renderer.setPalette(inkPalettes.light)
      const light=pixels()
      check(light.some((value,i)=>value!==dark[i]),'palette changes must recolor cached material weights')
      check(revision()===start,'palette changes must not repaint terrain')
      check(cloudRevision()===cloudStart,'palette changes must recolor the same cloud texture')
      resize(width,height,[{x:width*.45,y:100,width:30,height:15}])
      check(revision()===start,'text/control protection changes must only refresh their field')
      check(cloudRevision()===cloudStart,'text/control changes must not regenerate the cloud texture')
      resize(width,height,[],'settings')
      check(canvas.dataset.pineMask==='3','fixture must reveal a companion pine')
      const transitionStart=revision()
      for(let i=0;i<30;i++)step(50)
      check(revision()>transitionStart,'growing companion strokes must refresh the cache')
      const settled=revision()
      for(let i=0;i<20;i++)step(50)
      check(revision()===settled,'completed companion strokes must stop repainting')
      check(cloudRevision()===cloudStart,'navigation must preserve the existing cloud pigment')
      resize(width-45,height-30,[],'narrow')
      step(400)
      check(Number(canvas.dataset.paintProgress)>0&&Number(canvas.dataset.paintProgress)<1,'resizing must retain brush transitions')
      check(cloudRevision()>cloudStart,'resizing must prepare cloud pigment for the new paper size')
      resize(width-80,height-45,[],'interrupted')
      step(350)
      check(gl.getError()===gl.NO_ERROR,'interrupted stroke snapshots must avoid framebuffer feedback')
      renderer.setMotion(false,24)
      check(canvas.dataset.paintProgress==='1','reduced motion must display completed strokes')
      const paused=revision(),pausedDraws=draws
      for(let i=0;i<10;i++)step(100)
      check(draws===pausedDraws&&pending.size===0,'paused/hidden scenes must stop drawing')
      renderer.setMotion(true,15)
      for(let i=0;i<10;i++)step(80)
      check(revision()===paused,'resuming motion must reuse completed terrain')
      // Transparent controls must preserve visible ink; only media may erase
      // a full rectangle. Sample the same cliff before/after adding a guard.
      renderer.setMotion(false,24)
      const cliff=JSON.parse(canvas.dataset.mountainPlan)[2]
      const sampleX=cliff.x-cliff.direction*cliff.width*.22,sampleY=cliff.y-cliff.height*.45
      const readBackdrop=()=>{
        const pixel=new Uint8Array(4)
        gl.readPixels(Math.round(sampleX/(width-80)*canvas.width),Math.round((1-sampleY/(height-45))*canvas.height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        return pixel[0]
      }
      const bareInk=readBackdrop(),control={x:sampleX-20,y:sampleY-12,width:40,height:24}
      resize(width-80,height-45,[control],'readability')
      const controlInk=readBackdrop()
      check(controlInk>=bareInk&&controlInk<237,'a text field must soften dark ink without becoming a paper-white tile')
      resize(width-80,height-45,[{...control,protection:'media'}],'readability')
      check(Math.abs(readBackdrop()-243)<=1,'media must retain complete background protection')
      renderer.dispose()
      check(createdPrograms===deletedPrograms&&createdTextures===deletedTextures,'disposing must release both programs and every texture')
      check(pending.size===0,'disposing must cancel the scheduled animation')
      // Recreate after a lost/restored context, as the React scene does.
      const lose=gl.getExtension('WEBGL_lose_context')
      if(lose){
        renderer=createInkRenderer(canvas,inkPalettes.dark);await renderer.ready;resize()
        const lost=new Promise(resolve=>canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();renderer.contextLost();resolve()},{once:true}))
        lose.loseContext();await lost
        renderer.dispose()
        const restored=new Promise(resolve=>canvas.addEventListener('webglcontextrestored',resolve,{once:true}))
        await new Promise(resolve=>setTimeout(resolve,100))
        lose.restoreContext();await Promise.race([restored,new Promise((_,reject)=>setTimeout(()=>reject(Error('WebGL context restoration timed out')),10000))])
        renderer=createInkRenderer(canvas,inkPalettes.light);await renderer.ready;resize()
        check(gl.getError()===gl.NO_ERROR&&revision()>0,'context restoration must rebuild a usable terrain cache')
        renderer.dispose()
      }
      return {width,height,terrainRevision:settled,draws,contextRestored:!!lose}
    },{width,height})
    assert.deepEqual(errors,[])
    results.push(result)
    await context.close()
  }
  console.log(JSON.stringify(results,null,2))
} finally {await browser.close()}

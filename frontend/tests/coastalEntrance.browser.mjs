import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5188'
const output='artifacts/coastal-entrance',results=[]
const browser=await chromium.launch({channel:'chrome',headless:true})
await mkdir(output,{recursive:true})

async function open({id='none',tone='dark',width=1325,separate=true,reducedMotion='no-preference',dialog='',failSave=false,nativeHost=false}={}){
  const context=await browser.newContext({viewport:{width,height:width===1325?828:900},reducedMotion})
  await context.addInitScript(({nativeHost})=>{
    if(nativeHost)document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'))
    const listeners=new Set()
    window.chrome=window.chrome||{}
    window.chrome.webview={postMessage(){},addEventListener(type,fn){if(type==='message')listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}}
    window.__themeConfig=config=>{for(const fn of listeners)fn({data:{kind:'config-updated',config}})}
    window.__failCoastSave=false
    // A synthetic hidden event is sufficient to exercise scene lifecycle.
    window.__sceneVisibility=state=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:state});document.dispatchEvent(new Event('visibilitychange'))}
    window.__coastFrames={}
    const draw=WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays=function(...args){
      draw.apply(this,args)
      const canvas=this.canvas,p=Number(canvas.dataset.entranceProgress)
      if(canvas.classList.contains('coastal-entry-flood')&&window.__coastPixelProbe){
        const probe=window.__coastPixelProbe,box=canvas.getBoundingClientRect(),pixel=new Uint8Array(4)
        const x=Math.floor((probe.x-box.left)*canvas.width/box.width),y=Math.floor((box.bottom-probe.y)*canvas.height/box.height)
        this.readPixels(x,y,1,1,this.RGBA,this.UNSIGNED_BYTE,pixel);probe.expected=[...pixel]
      }
      let key
      if(canvas.classList.contains('coastal-entry-flood')){
        if(p===1)key='full'
        else if(p>=.45&&p<.55)key='filling'
        else if(p===0)key='start'
      }else if(canvas.classList.contains('coastal-scene')&&p<.1)key='reveal'
      if(!key||window.__coastFrames[key])return
      if(key==='start')window.__coastCanvas=canvas
      const samples=[[1,canvas.height-2],[canvas.width-2,canvas.height-2],[1,1],[canvas.width-2,1]].map(([x,y])=>{
        const pixel=new Uint8Array(4);this.readPixels(x,y,1,1,this.RGBA,this.UNSIGNED_BYTE,pixel);return [...pixel]
      })
      window.__coastFrames[key]={p,samples,time:Number(canvas.dataset.waterTime),sameCanvas:canvas===window.__coastCanvas,theme:document.documentElement.dataset.themePackage,rain:!!document.querySelector('.coastal-entry-rain')}
    }
  },{nativeHost})
  await context.route('**/src/platform/browserMock.ts*',async route=>{
    const response=await route.fetch()
    let body=await response.text()
    body=body.replace(/let config = \{\s*\.\.\.initialConfig\s*\}/,`let config = {...initialConfig,...${JSON.stringify({scene_theme:id,theme:tone,separate_screen_mode:separate})}}`)
    body=body.replace('async save_config(patch) {',"async save_config(patch) { if(window.__failCoastSave && patch.scene_theme==='coast')return {ok:false,message:'entrance fixture save failed'};")
    await route.fulfill({response,body})
  })
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(base+(dialog?'/?dialog='+dialog+'&dialogId=entrance-test':''))
  await page.waitForFunction(id=>document.documentElement.dataset.themePackage===(id==='none'?'classic':id),id).catch(async error=>{
    throw Error(JSON.stringify({id,dialog,errors,state:await page.evaluate(()=>({theme:document.documentElement.dataset.themePackage,api:!!window.deskflowNative?.api,text:document.body.innerText.slice(-700)}))})+'\n'+error.message)
  })
  if(!dialog){
    await page.locator('.device-select-trigger:enabled').waitFor()
    await page.getByRole('button',{name:'设置',exact:true}).click()
    await page.locator('[data-scene-key="settings-appearance"]').waitFor()
  }
  if(failSave)await page.evaluate(()=>{window.__failCoastSave=true})
  return{context,page,errors}
}
const switchTo=async(page,name)=>{await page.getByRole('button',{name,exact:true}).click()}
const entryProgress=page=>page.locator('.coastal-scene').evaluate(canvas=>Number(canvas.dataset.entranceProgress))
const finished=page=>page.waitForFunction(()=>document.querySelector('.coastal-scene')?.dataset.entranceProgress==='1'&&!document.querySelector('.coastal-entry-rain'))
const waitScene=page=>page.locator('.coastal-scene').waitFor().catch(async error=>{
  throw Error(JSON.stringify(await page.evaluate(()=>({theme:document.documentElement.dataset.themePackage,rain:!!document.querySelector('.coastal-entry-rain'),text:document.body.innerText.slice(-900)})))+'\n'+error.message)
})
const compareControls=(page,before,after)=>page.evaluate(async({before,after})=>{
  const pixels=async(source)=>{
    const image=new Image();image.src='data:image/png;base64,'+source;await image.decode()
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height
    const context=canvas.getContext('2d');context.drawImage(image,0,0)
    return {width:image.width,height:image.height,data:context.getImageData(0,0,image.width,image.height).data}
  }
  const a=await pixels(before),b=await pixels(after)
  if(a.width!==b.width||a.height!==b.height)throw Error('foreground control geometry changed during entrance')
  let difference=0,changed=0
  for(let i=0;i<a.data.length;i+=4){
    const channels=[0,1,2].map(channel=>Math.abs(a.data[i+channel]-b.data[i+channel]))
    difference+=channels.reduce((sum,value)=>sum+value,0)
    if(Math.max(...channels)>20)changed++
  }
  return {mean:difference/(a.width*a.height*3),changed:changed/(a.width*a.height)}
},{before:before.toString('base64'),after:after.toString('base64')})
const foregroundLayers=page=>page.locator('.app-shell:has(>.coastal-scene-host .coastal-entry-rain)').evaluate(shell=>{
  const background=Number(getComputedStyle(shell.querySelector('.coastal-scene-host')).zIndex)
  return [...shell.children].filter(element=>element.matches('.topbar,.body,.app-footer')).map(element=>{
    const style=getComputedStyle(element)
    return {foreground:Number(style.zIndex)>background,visible:style.visibility==='visible'&&style.opacity==='1'}
  })
})

try{
  for(const id of ['none','ink'])for(const tone of ['light','dark']){
    const f=await open({id,tone,nativeHost:true})
    try{
      const originalBackground=await f.page.locator('.main').evaluate(element=>getComputedStyle(element).backgroundColor)
      const originalLayout=await f.page.locator('.app-shell:not(.dialog-shell)').evaluate(shell=>Object.fromEntries(['.topbar','.body','.sidebar','.main','.app-footer'].map(selector=>[selector,getComputedStyle(shell.querySelector(selector)).backgroundColor])))
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-entry-rain').waitFor()
      await f.page.waitForFunction(()=>Number(document.querySelector('.coastal-entry-flood')?.dataset.entranceProgress)>.74)
      const background=await f.page.locator('.main').evaluate(element=>getComputedStyle(element).backgroundColor)
      assert.equal(background,'rgba(0, 0, 0, 0)','native content tint must not veil the incoming sea: '+JSON.stringify({id,tone,originalBackground,background}))
      const layout=await f.page.locator('.app-shell:not(.dialog-shell)').evaluate(shell=>Object.fromEntries(['.topbar','.body','.sidebar','.main','.app-footer'].map(selector=>[selector,getComputedStyle(shell.querySelector(selector)).backgroundColor])))
      assert(Object.values(layout).every(color=>color==='rgba(0, 0, 0, 0)'),'native layout tints must not divide or wash out the incoming sea: '+JSON.stringify(layout))
      const probe=await f.page.locator('.main').evaluate(element=>{
        const box=element.getBoundingClientRect(),probe={x:Math.floor(box.right-60),y:Math.floor(box.bottom-52)}
        window.__coastPixelProbe=probe;return probe
      })
      await f.page.waitForFunction(()=>!!window.__coastPixelProbe.expected)
      const shot=await f.page.screenshot({clip:{...probe,width:1,height:1}})
      const pixels=await f.page.evaluate(async source=>{
        const image=new Image();image.src='data:image/png;base64,'+source;await image.decode()
        const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1
        const context=canvas.getContext('2d');context.drawImage(image,0,0)
        return {actual:[...context.getImageData(0,0,1,1).data],expected:window.__coastPixelProbe.expected}
      },shot.toString('base64'))
      const difference=Math.max(...pixels.actual.slice(0,3).map((value,channel)=>Math.abs(value-pixels.expected[channel])))
      assert(difference<=4,'composited native water must match the canvas without a white/dark tint: '+JSON.stringify({id,tone,...pixels,difference}))
      await f.page.screenshot({path:`${output}/native-${id}-${tone}-tide.png`})
      await finished(f.page)
      if(id==='none'){
        await switchTo(f.page,'经典')
        await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
        assert.equal(await f.page.locator('.main').evaluate(element=>getComputedStyle(element).backgroundColor),originalBackground,'classic material must return outside the coastal entrance')
        assert.deepEqual(await f.page.locator('.app-shell:not(.dialog-shell)').evaluate(shell=>Object.fromEntries(['.topbar','.body','.sidebar','.main','.app-footer'].map(selector=>[selector,getComputedStyle(shell.querySelector(selector)).backgroundColor]))),originalLayout)
      }
      assert.deepEqual(f.errors,[])
      results.push({case:'native layout tints are cleared only for coastal entry',id,tone,originalLayout,layout,originalBackground,background,pixels,difference})
    }finally{await f.context.close()}
  }
  if(process.env.DESKFLOW_ENTRANCE_STAGE!=='native'){
  for(const tone of process.env.DESKFLOW_ENTRANCE_STAGE==='lifecycle'?[]:['dark','light'])for(const width of [1325,720])for(const separate of [false,true]){
    const f=await open({tone,width,separate})
    try{
      const control=f.page.locator('.settings-category-tabs button').first()
      const before=await control.screenshot()
      await control.evaluate(element=>{window.__entranceControl=element})
      await switchTo(f.page,'海岛')
      await f.page.locator('.coastal-entry-rain').waitFor()
      assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic','rain must fall on the outgoing theme')
      assert.equal(await f.page.locator('.coastal-scene').count(),0,'the coastline must wait until water covers the outgoing theme')
      assert.equal(await f.page.locator('.coastal-entry-rain>i').count(),60)
      assert.equal(await f.page.locator('.coastal-entry-rain').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
      const prefix=`${output}/${tone}-${width}-${separate}`
      await f.page.waitForTimeout(240)
      await f.page.screenshot({path:prefix+'-rain.png'})
      await f.page.waitForFunction(()=>!!window.__coastFrames.filling)
      assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
      assert.equal(await f.page.locator('.coastal-entry-rain>i').first().evaluate(e=>getComputedStyle(e).animationIterationCount),'infinite')
      await f.page.screenshot({path:prefix+'-tide.png'})
      await f.page.waitForFunction(()=>Number(document.querySelector('.coastal-entry-flood')?.dataset.entranceProgress)>.74)
      const layers=await foregroundLayers(f.page)
      assert.equal(layers.length,3)
      assert(layers.every(layer=>layer.foreground&&layer.visible),'title bar, page and footer must stay above the rain and tide')
      const controlImage=await control.screenshot()
      await writeFile(prefix+'-control-before.png',before);await writeFile(prefix+'-control-tide.png',controlImage)
      const controlDifference=await compareControls(f.page,before,controlImage)
      // Moving into a stacking context can change glyph antialiasing slightly;
      // an opaque water layer over the control produces a much larger error.
      assert(controlDifference.mean<2&&controlDifference.changed<.05,'the foreground control must remain visible above the rising water: '+JSON.stringify(controlDifference))
      await control.focus()
      await f.page.locator('.coastal-scene').waitFor()
      const early=await entryProgress(f.page)
      assert(early<.5,'shore reveal must begin after the window is full of water')
      const frames=await f.page.evaluate(()=>window.__coastFrames)
      assert(frames.start.samples.every(pixel=>pixel[3]===0),'the old theme must remain visible before water arrives')
      assert(frames.filling.rain&&frames.filling.samples.slice(0,2).every(pixel=>pixel[3]===0)&&frames.filling.samples.slice(2).every(pixel=>pixel[3]===255),'rain must continue while a transparent tide covers only the lower page')
      assert.equal(frames.full.theme,'classic','water must cover the outgoing theme before switching')
      assert(frames.full.rain&&frames.full.samples.every(pixel=>pixel[3]===255),'rain must persist until water covers all four corners')
      const land=tone==='light'?[243,231,205]:[53,74,70]
      assert(frames.reveal&&frames.reveal.samples.every(pixel=>Math.max(...land.map((value,i)=>Math.abs(pixel[i]-value)))>15),'the new scene must start as water, without a flat land-colour backdrop')
      assert(frames.reveal.sameCanvas,'flood and coast must share the same canvas')
      assert(frames.reveal.time>=frames.full.time&&frames.reveal.time-frames.full.time<.1,'water motion must continue across the handoff')
      assert(frames.reveal.samples.every((pixel,index)=>pixel.slice(0,3).every((value,channel)=>Math.abs(value-frames.full.samples[index][channel])<=2)),'the last flood frame and first coast frame must use continuous water colours')
      assert(await control.evaluate(element=>element===window.__entranceControl),'theme entrance must preserve the live control')
      assert(await control.evaluate(element=>element===document.activeElement),'theme handoff must retain keyboard focus')
      await f.page.screenshot({path:prefix+'-water.png'})
      // Controls remain usable while the tide and decorations appear.
      await switchTo(f.page,'手机工具')
      await finished(f.page)
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0)
      const final=await f.page.locator('.coastal-scene').evaluate(canvas=>({progress:canvas.dataset.entranceProgress,glError:canvas.getContext('webgl2').getError(),decorations:JSON.parse(canvas.dataset.sceneDecorations||'[]').length}))
      assert.equal(final.glError,0);assert(final.decorations>0)
      await f.page.screenshot({path:prefix+'-finished.png'})
      await switchTo(f.page,'设置')
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0,'changing pages must not replay the entrance')
      await f.page.reload()
      await f.page.locator('.device-select-trigger:enabled').waitFor()
      // The browser mock is reset on reload; explicitly saved-start scenarios follow below.
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0)
      assert.deepEqual(f.errors,[])
      results.push({case:'background entrance preserves live foreground controls',tone,width,separate,early,layers,controlDifference,frames,final})
    }finally{await f.context.close()}
  }
  for(const options of [{id:'coast'},{reducedMotion:'reduce'}]){
    const f=await open(options)
    try{
      if(options.id!=='coast')await switchTo(f.page,'海岛')
      await finished(f.page)
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0)
      assert.deepEqual(f.errors,[])
      results.push({case:options.id?'saved theme starts without entrance':'reduced motion skips entrance'})
    }finally{await f.context.close()}
  }
  {
    const f=await open({id:'ink'})
    try{
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-entry-rain').waitFor()
      assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'ink')
      assert.equal(await f.page.locator('.ink-landscape').count(),1)
      assert.equal(await f.page.locator('.coastal-scene').count(),0)
      const layers=await foregroundLayers(f.page)
      assert(layers.every(layer=>layer.foreground&&layer.visible),'ink foreground must remain above the entrance background')
      await f.page.waitForFunction(()=>Number(document.querySelector('.coastal-entry-flood')?.dataset.entranceProgress)>.6)
      await f.page.screenshot({path:output+'/ink-background-tide.png'})
      await finished(f.page);assert.deepEqual(f.errors,[])
      results.push({case:'rain preserves the outgoing ink scene and theme'})
    }finally{await f.context.close()}
  }
  {
    const f=await open()
    try{
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-entry-rain').waitFor()
      await f.page.evaluate(()=>window.__sceneVisibility('hidden'))
      await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='coast'&&!document.querySelector('.coastal-entry-rain'))
      await f.page.evaluate(()=>window.__sceneVisibility('visible'))
      await finished(f.page);assert.deepEqual(f.errors,[])
      results.push({case:'hiding during the rain skips the later reveal'})
    }finally{await f.context.close()}
  }
  {
    const f=await open()
    try{
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-entry-flood').waitFor()
      await f.page.locator('.coastal-entry-flood').evaluate(canvas=>canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
      await finished(f.page)
      assert.equal(await f.page.locator('.coastal-entry-flood,.coastal-entry-rain').count(),0)
      assert.equal(await f.page.locator('.coastal-scene').evaluate(canvas=>canvas.getContext('webgl2').getError()),0)
      assert.deepEqual(f.errors,[]);results.push({case:'flood context loss skips the entry and cleans both layers'})
    }finally{await f.context.close()}
  }
  {
    const f=await open()
    try{
      await switchTo(f.page,'海岛');await waitScene(f.page)
      await switchTo(f.page,'经典')
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0)
      await switchTo(f.page,'海岛');await waitScene(f.page)
      await f.page.emulateMedia({reducedMotion:'reduce'});await finished(f.page)
      await f.page.emulateMedia({reducedMotion:'no-preference'})
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0)
      await switchTo(f.page,'亮色')
      await f.page.locator('.app-shell.theme-light:not(.dialog-shell)').waitFor()
      assert.equal(await f.page.locator('.coastal-entry-rain').count(),0,'tone changes must keep their own reveal')
      assert.deepEqual(f.errors,[])
      results.push({case:'rapid switch cleanup, re-entry, motion preference and tone change'})
    }finally{await f.context.close()}
  }
  for(const cancel of ['hidden','contrast','context']){
    const f=await open()
    try{
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-scene').waitFor()
      if(cancel==='hidden')await f.page.evaluate(()=>window.__sceneVisibility('hidden'))
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'active'})
      if(cancel==='context')await f.page.locator('.coastal-scene').evaluate(canvas=>{window.__coastLostContext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');window.__coastLostContext.loseContext()})
      await f.page.waitForFunction(()=>!document.querySelector('.coastal-entry-rain'))
      if(cancel==='hidden')await f.page.evaluate(()=>window.__sceneVisibility('visible'))
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'none'})
      if(cancel==='context'){
        await f.page.waitForTimeout(150)
        await f.page.evaluate(()=>window.__coastLostContext.restoreContext())
        await f.page.locator('.coastal-scene.is-ready').waitFor()
      }
      await finished(f.page)
      assert.equal(await f.page.locator('.coastal-scene').evaluate(canvas=>canvas.getContext('webgl2').getError()),0)
      assert.deepEqual(f.errors,[])
      results.push({case:'entrance cancellation and recovery',reason:cancel})
    }finally{await f.context.close()}
  }
  {
    const f=await open()
    let release
    const held=new Promise(resolve=>{release=resolve})
    await f.context.route('**/src/themes/ink/index.ts*',async route=>{await held;await route.continue()})
    try{
      await switchTo(f.page,'海岛');await f.page.locator('.coastal-scene').waitFor()
      await f.page.evaluate(()=>window.__themeConfig({scene_theme:'ink',theme:'dark'}))
      await finished(f.page)
      release()
      await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='ink')
      assert.equal(await f.page.locator('.coastal-entry-rain,.coastal-scene').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'entrance completion preserves a pending external theme load'})
    }finally{release();await f.context.close()}
  }
  {
    const f=await open({failSave:true})
    try{
      await switchTo(f.page,'海岛')
      await f.page.locator('.toast').filter({hasText:'entrance fixture save failed'}).waitFor()
      await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
      assert.equal(await f.page.locator('.coastal-entry-rain,.coastal-scene').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'save failure cancels entrance and restores previous theme'})
    }finally{await f.context.close()}
  }
  {
    const f=await open({id:'coast',dialog:'clipboard'})
    try{
      assert.equal(await f.page.locator('.coastal-entry-rain,.coastal-scene').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'independent window stays static'})
    }finally{await f.context.close()}
  }
  {
    const context=await browser.newContext(),page=await context.newPage()
    try{
      await page.route('**/__coast-progress',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><canvas width="320" height="240"></canvas>'}))
      await page.goto(base+'/__coast-progress')
      const sequence=await page.evaluate(async()=>{
        const {createCoastalRenderer}=await import('/src/themes/coast/renderer.ts')
        const {coastalPalettes}=await import('/src/themes/coast/palette.ts')
        let clock=10000,id=0;const callbacks=new Map()
        performance.now=()=>clock
        window.requestAnimationFrame=callback=>{callbacks.set(++id,callback);return id}
        window.cancelAnimationFrame=key=>callbacks.delete(key)
        const step=value=>{clock=value;const pending=[...callbacks.values()];callbacks.clear();pending.forEach(callback=>callback(clock))}
        const canvas=document.querySelector('canvas'),renderer=createCoastalRenderer(canvas,coastalPalettes.light,'flood')
        renderer.startEntrance();renderer.resize(320,240,[],[],{panels:[],guards:[],seed:.2});renderer.setMotion(true,30);step(11600)
        const gl=canvas.getContext('webgl2')
        const sample=()=>{
          const pixels=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          let land=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>pixels[i+2]+10)land++
          const point=(x,y)=>[...pixels.slice(((canvas.height-1-y)*canvas.width+x)*4,((canvas.height-1-y)*canvas.width+x)*4+3)]
          return {land,center:point(160,140),edge:point(84,140),image:canvas.toDataURL('image/png')}
        }
        renderer.revealCoast();renderer.startEntrance()
        renderer.resize(320,240,[{x:80,y:80,width:160,height:120}],[],{panels:[],guards:[],seed:.2})
        const start=clock,frames=[]
        for(const progress of [0,.2,.4,.55,.7,.85,1]){if(progress)step(start+progress*1200);frames.push({progress,...sample()})}
        renderer.dispose();return frames
      })
      assert.equal(sequence[0].land,0,'the coast must begin with the existing open water')
      const middle=sequence.find(frame=>frame.progress===.55)
      assert(middle.center[0]>middle.center[2]+10&&middle.edge[0]<middle.edge[2],'island centres must surface before their outer contours')
      assert(sequence.at(-1).edge[0]>sequence.at(-1).edge[2]+10,'the outer coast must emerge by the final frame')
      assert(sequence.slice(1).every((frame,index)=>frame.land>=sequence[index].land-20),'land must grow continuously through the water')
      for(const frame of sequence)await writeFile(`${output}/shore-${frame.progress}.png`,Buffer.from(frame.image.split(',')[1],'base64'))
      results.push({case:'islands surface from their centres to the coast',sequence:sequence.map(({image,...frame})=>frame)})
    }finally{await context.close()}
  }
  }
  await writeFile(output+'/results.json',JSON.stringify(results,null,2))
  console.log(`PASS coastal entrance: ${results.length} browser cases`)
}finally{await browser.close()}

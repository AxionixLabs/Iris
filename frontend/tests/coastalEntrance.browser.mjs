import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5188'
const output='artifacts/coastal-entrance',results=[]
const browser=await chromium.launch({channel:'chrome',headless:true})
await mkdir(output,{recursive:true})

async function open({id='none',tone='dark',width=1325,separate=true,reducedMotion='no-preference',dialog='',failSave=false}={}){
  const context=await browser.newContext({viewport:{width,height:width===1325?828:900},reducedMotion})
  await context.addInitScript(()=>{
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
      let key
      if(canvas.classList.contains('coastal-entry-flood')){
        if(p===1)key='full'
        else if(p>=.45&&p<.55)key='filling'
        else if(p===0)key='start'
      }else if(canvas.classList.contains('coastal-scene')&&p<.1)key='reveal'
      if(!key||window.__coastFrames[key])return
      const samples=[[1,canvas.height-2],[canvas.width-2,canvas.height-2],[1,1],[canvas.width-2,1]].map(([x,y])=>{
        const pixel=new Uint8Array(4);this.readPixels(x,y,1,1,this.RGBA,this.UNSIGNED_BYTE,pixel);return [...pixel]
      })
      window.__coastFrames[key]={p,samples,theme:document.documentElement.dataset.themePackage,rain:!!document.querySelector('.coastal-entry-rain')}
    }
  })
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
const foregroundLayers=page=>page.locator('.app-shell:has(>.coastal-entry-rain)').evaluate(shell=>{
  const background=Number(getComputedStyle(shell.querySelector('.coastal-entry-rain')).zIndex)
  return [...shell.children].filter(element=>element.matches('.topbar,.body,.app-footer')).map(element=>{
    const style=getComputedStyle(element)
    return {foreground:Number(style.zIndex)>background,visible:style.visibility==='visible'&&style.opacity==='1'}
  })
})

try{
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
  await writeFile(output+'/results.json',JSON.stringify(results,null,2))
  console.log(`PASS coastal entrance: ${results.length} browser cases`)
}finally{await browser.close()}

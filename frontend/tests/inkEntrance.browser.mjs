import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5188'
const output='artifacts/ink-entrance',results=[]
const browser=await chromium.launch({channel:'chrome',headless:true})
await mkdir(output,{recursive:true})
async function open({id='none',tone='light',width=1325,separate=true,native=true,reducedMotion='no-preference',dialog=''}={}){
  const context=await browser.newContext({viewport:{width,height:width===1325?828:900},reducedMotion})
  await context.addInitScript(({native})=>{
    if(native)document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'))
    const listeners=new Set();window.chrome=window.chrome||{}
    window.chrome.webview={postMessage(){},addEventListener(type,fn){if(type==='message')listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}}
    window.__themeConfig=config=>{for(const fn of listeners)fn({data:{kind:'config-updated',config}})}
    window.__failInkSave=false;window.__inkStages={};window.__inkMistStages={};window.__inkReveal=null
    window.__setEntryVisibility=state=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:state});document.dispatchEvent(new Event('visibilitychange'))}
    document.addEventListener('DOMContentLoaded',()=>{
      new MutationObserver(records=>{
        for(const {target:canvas} of records)if(canvas.classList?.contains('is-clearing')&&canvas.classList.contains('ink-entry-canvas')){
          window.__inkReveal={sameCanvas:canvas===window.__entryCanvas,scene:!!document.querySelector('.ink-landscape'),ready:document.querySelector('.app-shell')?.dataset.inkSceneReady==='true'}
        }
      }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']})
      new MutationObserver(records=>{
        for(const record of records){
          const canvas=record.target
          if(!(canvas instanceof HTMLCanvasElement)||!canvas.classList.contains('ink-entry-canvas'))continue
          if(record.attributeName==='data-mist-progress'){
            const p=Number(canvas.dataset.mistProgress),stage=p===1?'clear':p>=.8?'tail':p>=.48?'parting':p>=.26?'forming':null
            if(!stage||window.__inkMistStages[stage])continue
            const context=canvas.getContext('2d'),pixels=context.getImageData(0,0,canvas.width,canvas.height).data
            let clear=0,opaque=0,partial=0
            for(let i=3;i<pixels.length;i+=4){if(pixels[i]<5)clear++;else if(pixels[i]>250)opaque++;else partial++}
            const corner=[...context.getImageData(1,1,1,1).data]
            window.__inkMistStages[stage]={p,clear,opaque,partial,corner,opacity:getComputedStyle(canvas).opacity,sameCanvas:canvas===window.__entryCanvas}
            continue
          }
          const stage=canvas.dataset.entryStage,p=Number(canvas.dataset.entryProgress)
          if(!stage||window.__inkStages[stage]||stage==='drop'&&p<.15||stage==='spread'&&p<.6)continue
          window.__entryCanvas??=canvas
          const context=canvas.getContext('2d'),pixels=context.getImageData(0,0,canvas.width,canvas.height).data
          let covered=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>5)covered++
          const corners=[[1,1],[canvas.width-2,1],[1,canvas.height-2],[canvas.width-2,canvas.height-2]].map(([x,y])=>[...context.getImageData(x,y,1,1).data])
          window.__inkStages[stage]={p,theme:document.documentElement.dataset.themePackage,covered,corners,sameCanvas:canvas===window.__entryCanvas}
        }
      }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-entry-stage','data-entry-progress','data-mist-progress']})
    })
  },{native})
  await context.route('**/src/platform/browserMock.ts*',async route=>{
    const response=await route.fetch();let body=await response.text()
    body=body.replace(/let config = \{\s*\.\.\.initialConfig\s*\}/,`let config = {...initialConfig,...${JSON.stringify({scene_theme:id,theme:tone,separate_screen_mode:separate})}}`)
    body=body.replace('async save_config(patch) {',"async save_config(patch) { if(window.__failInkSave && patch.scene_theme==='ink')return {ok:false,message:'ink entrance fixture save failed'};")
    await route.fulfill({response,body})
  })
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(base+(dialog?'/?dialog='+dialog+'&dialogId=ink-entry-test':''))
  await page.waitForFunction(id=>document.documentElement.dataset.themePackage===(id==='none'?'classic':id),id)
  if(!dialog){await page.locator('.device-select-trigger:enabled').waitFor();await page.getByRole('button',{name:'设置',exact:true}).click()}
  return {page,context,errors}
}
const switchTo=(page,name)=>page.getByRole('button',{name,exact:true}).click()
const settled=page=>page.waitForFunction(()=>document.documentElement.dataset.themePackage==='ink'&&!document.querySelector('.ink-entry-canvas')&&document.querySelector('.ink-landscape'))
try{
  if(process.env.DESKFLOW_INK_ENTRY_STAGE!=='lifecycle'){
    for(const id of process.env.DESKFLOW_INK_ENTRY_STAGE==='one'?['none']:['none','coast'])for(const tone of process.env.DESKFLOW_INK_ENTRY_STAGE==='one'?['light']:['light','dark'])for(const width of process.env.DESKFLOW_INK_ENTRY_STAGE==='one'?[1325]:[1325,720])for(const separate of [false,true]){
      const f=await open({id,tone,width,separate})
      try{
        const control=f.page.locator('.settings-category-tabs button').first()
        await control.evaluate(element=>{window.__entryControl=element})
        await switchTo(f.page,'墨隐')
        await f.page.locator('.ink-entry-canvas').waitFor()
        await control.focus()
        const prefix=`${output}/${id}-${tone}-${width}-${separate}`
        await f.page.waitForFunction(()=>!!window.__inkStages.drop)
        if(width===1325&&tone==='light'&&separate)await f.page.screenshot({path:prefix+'-drop.png'})
        await f.page.waitForFunction(()=>!!window.__inkStages.ripple)
        if(width===1325&&tone==='light'&&separate)await f.page.screenshot({path:prefix+'-ripple.png'})
        await f.page.waitForFunction(()=>!!window.__inkStages.spread)
        await f.page.screenshot({path:prefix+'-spread.png'})
        if(width===1325&&separate){
          await f.page.waitForFunction(()=>!!window.__inkMistStages.parting)
          await f.page.screenshot({path:prefix+'-mist.png'})
        }
        await settled(f.page)
        const reveal=await f.page.evaluate(()=>window.__inkReveal)
        assert(reveal?.sameCanvas,'the filled stain must survive the theme commit')
        assert(reveal.scene&&reveal.ready,'the scene must be painted before the mist opens')
        const stages=await f.page.evaluate(()=>window.__inkStages)
        assert.deepEqual(Object.keys(stages),['drop','ripple','spread','filled'])
        assert(stages.drop.covered>0&&stages.drop.covered<1000,'one small drop must fall first')
        assert(stages.ripple.covered>stages.drop.covered,'ripples must expand around the impact')
        assert(stages.spread.covered>stages.ripple.covered,'the stain must spread through the background')
        assert(Object.values(stages).every(stage=>stage.theme===(id==='none'?'classic':id)),'the outgoing theme must stay applied until ink fills the surface')
        const pigment=tone==='light'?[255,255,255]:[17,18,20]
        assert(stages.filled.corners.every(pixel=>pixel[3]===255&&pigment.every((channel,index)=>pixel[index]===channel)),'the tone-specific pigment must fill every corner before applying the theme')
        const mist=await f.page.evaluate(()=>window.__inkMistStages),paper=tone==='light'?243:25
        assert.deepEqual(Object.keys(mist),['forming','parting','tail','clear'])
        assert(mist.forming.corner[3]===255&&mist.forming.corner.slice(0,3).every(channel=>Math.abs(channel-paper)<=2),'the covered mist must settle to the actual theme paper before parting')
        assert(mist.parting.clear>0&&mist.parting.opaque>0&&mist.parting.partial>0,'mist must expose some areas while keeping soft opaque banks elsewhere')
        assert(mist.tail.clear>mist.parting.clear,'the openings must spread toward the window edges')
        assert(mist.clear.opaque===0&&mist.clear.partial===0,'the final cloud frame must fully expose the scene')
        assert(Object.values(mist).every(stage=>stage.opacity==='1'&&stage.sameCanvas),'mist must disperse spatially on the same canvas instead of fading the whole layer')
        assert(await control.evaluate(element=>element===window.__entryControl&&element===document.activeElement),'controls and keyboard focus must survive the entry')
        const state=await f.page.locator('.ink-landscape').evaluate(canvas=>({error:canvas.dataset.sceneError,glError:canvas.getContext('webgl2').getError(),motion:canvas.dataset.sceneMotion}))
        assert.equal(state.error,undefined);assert.equal(state.glError,0);assert.deepEqual(f.errors,[])
        await f.page.screenshot({path:prefix+'-finished.png'})
        await switchTo(f.page,'手机工具')
        assert.equal(await f.page.locator('.ink-entry-canvas').count(),0,'page navigation must not replay entry')
        results.push({case:'drop, ripple, stain and mist dispersal',id,tone,width,separate,stages,mist,state})
      }finally{await f.context.close()}
    }
  }
  for(const setup of [{id:'ink'},{reducedMotion:'reduce'}]){
    const f=await open(setup)
    try{
      if(setup.id!=='ink')await switchTo(f.page,'墨隐')
      await settled(f.page)
      assert.equal(await f.page.locator('.ink-entry-canvas').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:setup.id?'saved ink theme stays still at launch':'reduced motion skips the ink entry'})
    }finally{await f.context.close()}
  }
  for(const phase of ['drop','mist'])for(const cancel of ['hidden','reduced','contrast']){
    const f=await open()
    try{
      await switchTo(f.page,'墨隐');await f.page.locator('.ink-entry-canvas').waitFor()
      if(phase==='mist')await f.page.waitForFunction(()=>Number(document.querySelector('.ink-entry-canvas')?.dataset.mistProgress)>.26)
      if(cancel==='hidden')await f.page.evaluate(()=>window.__setEntryVisibility('hidden'))
      if(cancel==='reduced')await f.page.emulateMedia({reducedMotion:'reduce'})
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'active'})
      await settled(f.page)
      if(cancel==='hidden')await f.page.evaluate(()=>window.__setEntryVisibility('visible'))
      if(cancel==='reduced')await f.page.emulateMedia({reducedMotion:'no-preference'})
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'none'})
      assert.equal(await f.page.locator('.ink-entry-canvas').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'entry cancellation and restore',phase,reason:cancel})
    }finally{await f.context.close()}
  }
  for(const change of ['resize','tone']){
    const f=await open()
    try{
      await switchTo(f.page,'墨隐')
      await f.page.waitForFunction(()=>Number(document.querySelector('.ink-entry-canvas')?.dataset.mistProgress)>.28)
      const before=await f.page.locator('.app-shell:not(.dialog-shell) .ink-entry-canvas').evaluate(canvas=>{window.__mistCanvas=canvas;return Number(canvas.dataset.mistProgress)})
      if(change==='resize')await f.page.setViewportSize({width:720,height:900})
      else await switchTo(f.page,'暗色')
      const continuation=await f.page.evaluate(()=>({same:window.__mistCanvas===document.querySelector('.ink-entry-canvas')&&window.__mistCanvas.isConnected,progress:Number(window.__mistCanvas.dataset.mistProgress)}))
      assert(continuation.same&&continuation.progress>=before,'resizing or changing tone must continue the existing mist clock and canvas')
      await settled(f.page)
      if(change==='tone')assert(await f.page.locator('#root .app-shell:not(.dialog-shell)').evaluate(shell=>shell.classList.contains('theme-dark')))
      assert.deepEqual(f.errors,[]);results.push({case:'mist continues through a window or tone change',change})
    }finally{await f.context.close()}
  }
  {
    const f=await open()
    try{
      await f.page.evaluate(()=>{window.__failInkSave=true})
      await switchTo(f.page,'墨隐')
      await f.page.locator('.toast').filter({hasText:'ink entrance fixture save failed'}).waitFor()
      await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
      assert.equal(await f.page.locator('.ink-entry-canvas,.ink-landscape').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'save failure restores the source theme'})
    }finally{await f.context.close()}
  }
  {
    const f=await open({id:'ink',dialog:'clipboard'})
    try{
      assert.equal(await f.page.locator('.ink-entry-canvas,.ink-landscape').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'independent windows retain static ink material'})
    }finally{await f.context.close()}
  }
  await writeFile(output+'/results.json',JSON.stringify(results,null,2))
  console.log(`PASS ink entrance: ${results.length} browser cases`)
}finally{await browser.close()}

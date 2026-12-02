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
    window.__failInkSave=false;window.__inkStages={};window.__inkReveal=null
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
          const stage=canvas.dataset.entryStage,p=Number(canvas.dataset.entryProgress)
          if(!stage||window.__inkStages[stage]||stage==='drop'&&p<.15||stage==='spread'&&p<.6)continue
          window.__entryCanvas??=canvas
          const context=canvas.getContext('2d'),pixels=context.getImageData(0,0,canvas.width,canvas.height).data
          let covered=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>5)covered++
          const corners=[[1,1],[canvas.width-2,1],[1,canvas.height-2],[canvas.width-2,canvas.height-2]].map(([x,y])=>[...context.getImageData(x,y,1,1).data])
          window.__inkStages[stage]={p,theme:document.documentElement.dataset.themePackage,covered,corners,sameCanvas:canvas===window.__entryCanvas}
        }
      }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-entry-stage','data-entry-progress']})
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
        await settled(f.page)
        const reveal=await f.page.evaluate(()=>window.__inkReveal)
        assert(reveal?.sameCanvas,'the filled stain must survive the theme commit')
        assert(reveal.scene&&reveal.ready,'the scene must be painted before the stain fades')
        const stages=await f.page.evaluate(()=>window.__inkStages)
        assert.deepEqual(Object.keys(stages),['drop','ripple','spread','filled'])
        assert(stages.drop.covered>0&&stages.drop.covered<1000,'one small drop must fall first')
        assert(stages.ripple.covered>stages.drop.covered,'ripples must expand around the impact')
        assert(stages.spread.covered>stages.ripple.covered,'the stain must spread through the background')
        assert(Object.values(stages).every(stage=>stage.theme===(id==='none'?'classic':id)),'the outgoing theme must stay applied until ink fills the surface')
        const pigment=tone==='light'?[255,255,255]:[17,18,20]
        assert(stages.filled.corners.every(pixel=>pixel[3]===255&&pigment.every((channel,index)=>pixel[index]===channel)),'the tone-specific pigment must fill every corner before applying the theme')
        assert(await control.evaluate(element=>element===window.__entryControl&&element===document.activeElement),'controls and keyboard focus must survive the entry')
        const state=await f.page.locator('.ink-landscape').evaluate(canvas=>({error:canvas.dataset.sceneError,glError:canvas.getContext('webgl2').getError(),motion:canvas.dataset.sceneMotion}))
        assert.equal(state.error,undefined);assert.equal(state.glError,0);assert.deepEqual(f.errors,[])
        await f.page.screenshot({path:prefix+'-finished.png'})
        await switchTo(f.page,'手机工具')
        assert.equal(await f.page.locator('.ink-entry-canvas').count(),0,'page navigation must not replay entry')
        results.push({case:'drop, ripple, stain and theme reveal',id,tone,width,separate,stages,state})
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
  for(const cancel of ['hidden','reduced','contrast']){
    const f=await open()
    try{
      await switchTo(f.page,'墨隐');await f.page.locator('.ink-entry-canvas').waitFor()
      if(cancel==='hidden')await f.page.evaluate(()=>window.__setEntryVisibility('hidden'))
      if(cancel==='reduced')await f.page.emulateMedia({reducedMotion:'reduce'})
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'active'})
      await settled(f.page)
      if(cancel==='hidden')await f.page.evaluate(()=>window.__setEntryVisibility('visible'))
      if(cancel==='reduced')await f.page.emulateMedia({reducedMotion:'no-preference'})
      if(cancel==='contrast')await f.page.emulateMedia({forcedColors:'none'})
      assert.equal(await f.page.locator('.ink-entry-canvas').count(),0)
      assert.deepEqual(f.errors,[]);results.push({case:'entry cancellation and restore',reason:cancel})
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

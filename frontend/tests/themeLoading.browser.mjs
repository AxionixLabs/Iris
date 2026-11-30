import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const baseUrl=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5186'
const output='artifacts/theme-loading'
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
await mkdir(output,{recursive:true})

async function fixture({id='classic',tone='dark',dialog='',setup}={}){
 const context=await browser.newContext({viewport:{width:960,height:760},reducedMotion:'reduce'})
 const requests=[],errors=[]
 await context.addInitScript(()=>{
  const listeners=new Set()
  window.chrome=window.chrome||{}
  window.chrome.webview={postMessage(){},addEventListener(type,fn){if(type==='message')listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}}
  window.__themeConfig=config=>{for(const fn of listeners)fn({data:{kind:'config-updated',config}})}
  window.__themeSaves=[];window.__themeSaveFail=false
 })
 await context.route('https://fonts.googleapis.com/**',route=>route.abort())
 await context.route('**/src/platform/browserMock.ts*',async route=>{
  const response=await route.fetch()
  let body=await response.text()
  body=body.replace(/scene_theme:\s*['"]none['"]/,`scene_theme:${JSON.stringify(id==='classic'?'none':id)}`)
   .replace(/theme:\s*['"]dark['"]/,`theme:${JSON.stringify(tone)}`)
   .replace('async save_config(patch) {',"async save_config(patch) { window.__themeSaves.push(patch); if(window.__themeSaveFail && 'scene_theme' in patch) return {ok:false,message:'fixture save failed'};")
  await route.fulfill({response,body})
 })
 const page=await context.newPage()
 page.on('request',request=>requests.push(request.url()))
 page.on('pageerror',error=>errors.push(error.message))
 if(setup)await setup({page,context,requests})
 await page.goto(baseUrl+(dialog?'/?dialog='+dialog+'&dialogId=load-test':''))
 return{page,context,requests,errors}
}
const root=(page,id)=>page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
const entryRequests=(requests,id)=>requests.filter(url=>url.includes('/themes/'+id+'/index.ts'))
const sceneRequests=requests=>requests.filter(url=>/\/themes\/coast\/(scene\.tsx|renderer\.ts|decorations\.ts|decoration-atlas\.ts)/.test(url))
const settings=async page=>{await page.locator('.device-select-trigger:enabled').waitFor();await page.getByRole('button',{name:'设置',exact:true}).click()}

try{
 // No default-theme tree is mounted while a saved package is still loading.
 {
  let release,entered
  const pending=new Promise(resolve=>{entered=resolve}),held=new Promise(resolve=>{release=resolve})
  const f=await fixture({id:'coast',setup:async({context})=>context.route('**/src/themes/coast/index.ts*',async route=>{entered();await held;await route.continue()})})
  try{
   await pending
   assert.equal(await f.page.locator('.app-shell').count(),0)
   assert.equal(entryRequests(f.requests,'classic').length,0)
   await f.page.evaluate(()=>window.__themeConfig({scene_theme:'none',theme:'light'}))
   release();await root(f.page,'classic')
   await f.page.locator('.app-shell.theme-light').first().waitFor()
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert.deepEqual(f.errors,[])
   results.push({case:'first app tree waits for the latest startup configuration',passed:true})
  }finally{release();await f.context.close()}
 }
 {
  let attempts=0
  const f=await fixture({id:'coast',setup:async({context})=>context.route('**/src/themes/coast/index.ts*',async route=>{
   if(++attempts===1)await route.fulfill({status:503,contentType:'text/javascript',body:'unavailable'})
   else await route.continue()
  })})
  try{
   await root(f.page,'classic');await settings(f.page)
   assert.equal(await f.page.getByRole('button',{name:'经典',exact:true}).getAttribute('aria-pressed'),'true')
   await f.page.getByRole('button',{name:'海岛',exact:true}).click();await root(f.page,'coast')
   assert.equal(attempts,2)
   results.push({case:'startup failure recovers classic and can retry the saved package',passed:true})
  }finally{await f.context.close()}
 }
 // Catalog and previews must not cause an inactive package to be imported.
 {
  const f=await fixture()
  try{
   await root(f.page,'classic');await settings(f.page)
   assert.equal(entryRequests(f.requests,'coast').length,0)
   assert.equal(sceneRequests(f.requests).length,0)
   assert((await f.page.locator('.scene-theme-swatch.is-coast').evaluate(e=>getComputedStyle(e).backgroundImage)).includes('radial-gradient'))
   assert.equal(entryRequests(f.requests,'classic').length,1)
   assert.deepEqual(f.errors,[])
   results.push({case:'classic startup and all previews',passed:true})
  }finally{await f.context.close()}
 }
 // Keep outgoing colors/selection while the next entry is still unavailable.
 {
  let release,entered
  const pending=new Promise(resolve=>{entered=resolve})
  const held=new Promise(resolve=>{release=resolve})
  const f=await fixture({setup:async({context})=>context.route('**/src/themes/coast/index.ts*',async route=>{entered();await held;await route.continue()})})
  try{
   await root(f.page,'classic');await settings(f.page)
   await f.page.getByRole('button',{name:'海岛',exact:true}).click();await pending
   assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert(await f.page.getByRole('button',{name:'经典',exact:true}).isDisabled())
   assert.equal(await f.page.evaluate(()=>window.__themeSaves.filter(p=>'scene_theme' in p).length),0)
   release();await root(f.page,'coast');await f.page.locator('.coastal-scene').waitFor()
   await f.page.waitForFunction(()=>!document.querySelector('.scene-theme-option').disabled)
   await f.page.getByRole('button',{name:'经典',exact:true}).click();await root(f.page,'classic')
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   await f.page.waitForFunction(()=>!document.querySelector('.scene-theme-option').disabled)
   await f.page.getByRole('button',{name:'海岛',exact:true}).click();await root(f.page,'coast')
   assert.equal(entryRequests(f.requests,'coast').length,1)
   assert.deepEqual(f.errors,[])
   results.push({case:'delayed switch, cleanup and module reuse',passed:true})
  }finally{release();await f.context.close()}
 }
 // Failed transport must preserve the old package and allow an explicit retry.
 {
  let attempts=0
  const f=await fixture({setup:async({context})=>context.route('**/src/themes/coast/index.ts*',async route=>{
   if(++attempts===1)await route.fulfill({status:503,contentType:'text/javascript',body:'unavailable'})
   else await route.continue()
  })})
  try{
   await root(f.page,'classic');await settings(f.page)
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.locator('.toast.error').waitFor();await root(f.page,'classic')
   assert.equal(await f.page.evaluate(()=>window.__themeSaves.filter(p=>'scene_theme' in p).length),0)
   await f.page.getByRole('button',{name:'海岛',exact:true}).click();await root(f.page,'coast')
   assert.equal(attempts,2)
   results.push({case:'failed chunk transport and explicit retry',passed:true})
  }finally{await f.context.close()}
 }
 // Saving a prepared package can fail independently of loading it.
 {
  const f=await fixture()
  try{
   await root(f.page,'classic');await settings(f.page)
   await f.page.evaluate(()=>{window.__themeSaveFail=true})
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.locator('.toast').filter({hasText:'fixture save failed'}).waitFor()
   await root(f.page,'classic')
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert.equal(await f.page.getByRole('button',{name:'经典',exact:true}).getAttribute('aria-pressed'),'true')
   await f.page.evaluate(()=>{window.__themeSaveFail=false})
   await f.page.getByRole('button',{name:'海岛',exact:true}).click();await root(f.page,'coast')
   assert.deepEqual(f.errors,[])
   results.push({case:'save rollback includes package runtime',passed:true})
  }finally{await f.context.close()}
 }
 // A late external package request must not replace a newer configuration.
 {
  let release,entered
  const pending=new Promise(resolve=>{entered=resolve}),held=new Promise(resolve=>{release=resolve})
  const f=await fixture({setup:async({context})=>context.route('**/src/themes/coast/index.ts*',async route=>{entered();await held;await route.continue()})})
  try{
   await root(f.page,'classic');await settings(f.page)
   await f.page.evaluate(()=>window.__themeConfig({scene_theme:'coast',theme:'dark'}));await pending
   assert.equal(await f.page.getByRole('button',{name:'经典',exact:true}).getAttribute('aria-pressed'),'true')
   await f.page.evaluate(()=>window.__themeConfig({scene_theme:'none',theme:'light'}))
   await f.page.locator('.app-shell.theme-light').first().waitFor()
   const responded=f.page.waitForResponse(response=>response.url().includes('/themes/coast/index.ts'))
   release();await responded
   await f.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert.deepEqual(f.errors,[])
   results.push({case:'external selection supersedes an old load',passed:true})
  }finally{release();await f.context.close()}
 }
 for(const tone of ['dark','light']){
  const f=await fixture({id:'coast',tone})
  try{
   await root(f.page,'coast');await f.page.locator('.coastal-scene').waitFor()
   assert.equal(entryRequests(f.requests,'classic').length,0)
   assert(sceneRequests(f.requests).length>0)
   assert.deepEqual(f.errors,[])
   results.push({case:'coast startup '+tone,passed:true})
  }finally{await f.context.close()}
 }
 for(const dialog of ['clipboard','screenshot','submission-records']){
  const f=await fixture({id:'coast',dialog})
  try{
   await root(f.page,'coast')
   assert.equal(entryRequests(f.requests,'classic').length,0)
   assert.equal(sceneRequests(f.requests).length,0)
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert.deepEqual(f.errors,[])
   results.push({case:'base-only independent window '+dialog,passed:true})
  }finally{await f.context.close()}
 }
 await writeFile(output+'/results.json',JSON.stringify(results,null,2))
 console.log('PASS theme loading: '+results.length+' cases, selected entry only, preview isolation, deferred scene, atomic switch, save rollback, external race and standalone base themes')
}finally{await browser.close()}

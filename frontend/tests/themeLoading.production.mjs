import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {resolve,extname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'vite'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const frontend=fileURLToPath(new URL('../',import.meta.url))
const dist=resolve(frontend,'dist')
const output=resolve(frontend,'../artifacts/theme-loading-production')
// Bundle the existing simulated API into memory, separately from production.
const mock=await build({configFile:false,root:frontend,logLevel:'silent',build:{write:false,reportCompressedSize:false,lib:{entry:resolve(frontend,'src/platform/browserMock.ts'),name:'DeskFlowFixture',formats:['iife']}}})
const fixtureCode=(Array.isArray(mock)?mock[0]:mock).output.find(item=>item.type==='chunk').code
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ico':'image/x-icon'}
const server=createServer(async(request,response)=>{
 try{
  const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
  const path=resolve(dist,'.'+(pathname==='/'?'/index.html':pathname))
  if(!path.startsWith(dist+sep)){response.writeHead(403).end();return}
  const data=await readFile(path)
  response.writeHead(200,{'content-type':mime[extname(path)]||'application/octet-stream'}).end(data)
 }catch{response.writeHead(404).end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const baseUrl='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
await mkdir(output,{recursive:true})

async function fixture(id,tone,dialog='',setup){
 const context=await browser.newContext({viewport:{width:dialog?720:960,height:dialog?520:760},reducedMotion:'reduce'})
 const requests=[],errors=[]
 await context.addInitScript({content:fixtureCode+`;(() => {
  const api=DeskFlowFixture.createBrowserMockApi();
  const pending=api.save_config(${JSON.stringify({scene_theme:id==='classic'?'none':id,theme:tone})});
  const getConfig=api.get_config;api.get_config=async()=>{await pending;return getConfig()};
  api.get_webview_dialog_context=async()=>({ok:true,selected_device:(await api.get_android_devices()).devices[0],session:{screenshot_only:true,session_id:'production-theme',duration_seconds:0,path:'',session_path:'',device:''}});
  window.deskflowNative={api};
  window.chrome=window.chrome||{};window.chrome.webview={postMessage(){},addEventListener(){},removeEventListener(){}};
 })();`})
 await context.route('https://fonts.googleapis.com/**',route=>route.abort())
 const page=await context.newPage()
 page.on('request',request=>requests.push(request.url()))
 page.on('pageerror',error=>errors.push(error.message))
 if(setup)await setup(context)
 await page.goto(baseUrl+(dialog?'/?dialog='+dialog+'&dialogId=production-theme':''))
 await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
 return{context,page,requests,errors}
}
const hasChunk=(requests,name)=>requests.some(url=>new RegExp('/assets/'+name+'-[^/]+\\.js(?:\\?|$)').test(url))

try{
 const scripts=await Promise.all((await readdir(resolve(dist,'assets'))).filter(name=>name.endsWith('.js')).map(async name=>({name,bytes:(await readFile(resolve(dist,'assets',name))).length})))
 for(const script of scripts)assert(script.bytes<500000,script.name+' exceeded the unchanged 500 kB budget')
 assert(scripts.some(script=>script.name.startsWith('react-vendor-')))
 const html=await readFile(resolve(dist,'index.html'),'utf8')
 assert(!/modulepreload[^>]+(?:coast|classic|scene)-/.test(html),'HTML must not preload every theme')
 for(const id of ['classic','coast'])for(const tone of ['dark','light']){
  const f=await fixture(id,tone)
  try{
   await f.page.locator('.device-select-trigger:enabled').waitFor()
   assert(hasChunk(f.requests,id),'selected package chunk is fetched')
   assert(!hasChunk(f.requests,id==='coast'?'classic':'coast'),'inactive package is absent')
   assert(f.requests.some(url=>new RegExp('/assets/'+id+'-[^/]+\\.css$').test(url)),'selected package CSS is fetched')
   assert(!f.requests.some(url=>new RegExp('/assets/'+(id==='coast'?'classic':'coast')+'-[^/]+\\.css$').test(url)),'inactive package CSS is absent')
   assert.equal(hasChunk(f.requests,'scene'),id==='coast')
   await f.page.getByRole('button',{name:'设置',exact:true}).click()
   assert(!hasChunk(f.requests,id==='coast'?'classic':'coast'),'previews never load the other package')
   if(id==='classic'&&tone==='dark'){
    await f.page.getByRole('button',{name:'海岛',exact:true}).click()
    await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='coast')
    await f.page.locator('.coastal-scene').waitFor()
    assert(hasChunk(f.requests,'scene'))
    await f.page.waitForFunction(()=>!document.querySelector('.scene-theme-option').disabled)
    await f.page.getByRole('button',{name:'经典',exact:true}).click()
    await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
    assert.equal(await f.page.locator('.coastal-scene').count(),0)
    assert.equal(f.requests.filter(url=>/\/assets\/classic-[^/]+\.js$/.test(url)).length,1)
   }
   assert.deepEqual(f.errors,[])
   await f.page.screenshot({path:output+'/'+id+'-'+tone+'.png'})
   results.push({case:id+' '+tone,passed:true,scripts:f.requests.filter(url=>/\.js(?:\?|$)/.test(url)).map(url=>new URL(url).pathname)})
  }finally{await f.context.close()}
 }
 for(const dialog of ['clipboard','screenshot','submission-records','device-logs','monitor-report']){
  const f=await fixture('coast','light',dialog)
  try{
   assert(hasChunk(f.requests,'coast'))
   assert(!hasChunk(f.requests,'classic'));assert(!hasChunk(f.requests,'scene'))
   assert.equal(await f.page.locator('.coastal-scene').count(),0)
   assert.deepEqual(f.errors,[])
   results.push({case:'independent '+dialog,passed:true})
  }finally{await f.context.close()}
 }
 {
  let attempts=0,unavailable=true
  const f=await fixture('classic','dark','',context=>context.route('**/assets/coast-*.js',async route=>{
   attempts++
   if(unavailable)await route.fulfill({status:503,contentType:'text/javascript',body:'unavailable'})
   else await route.continue()
  }))
  try{
   await f.page.locator('.device-select-trigger:enabled').waitFor()
   await f.page.getByRole('button',{name:'设置',exact:true}).click()
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.locator('.toast.error').waitFor({timeout:5000}).catch(async error=>{
    throw new Error(JSON.stringify({attempts,errors:f.errors,requests:f.requests,theme:await f.page.locator('html').getAttribute('data-theme-package'),toast:await f.page.locator('.toast').allTextContents()})+'\n'+error.message)
   })
   assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
   const failedAttempts=attempts
   unavailable=false
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='coast')
   assert(attempts>failedAttempts)
   results.push({case:'production chunk failure and retry',passed:true})
  }finally{await f.context.close()}
 }
 {
  let attempts=0,unavailable=true
  const f=await fixture('classic','dark','',context=>context.route('**/assets/coast-*.css',async route=>{
   attempts++
   if(unavailable)await route.fulfill({status:503,contentType:'text/css',body:''})
   else await route.continue()
  }))
  try{
   await f.page.locator('.device-select-trigger:enabled').waitFor()
   await f.page.getByRole('button',{name:'设置',exact:true}).click()
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.locator('.toast.error').waitFor()
   assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
   unavailable=false
   await f.page.getByRole('button',{name:'海岛',exact:true}).click()
   await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='coast')
   assert(attempts>1,JSON.stringify({attempts,css:f.requests.filter(url=>url.includes('.css')),links:await f.page.locator('link[rel=stylesheet]').evaluateAll(links=>links.map(l=>({href:l.href,hasSheet:!!l.sheet}))),toast:await f.page.locator('.toast').allTextContents()}))
   assert.equal(await f.page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-style-application-root-base-button-size-compact').trim()),'28px')
   results.push({case:'production stylesheet failure and retry',passed:true})
  }finally{await f.context.close()}
 }
 await writeFile(output+'/results.json',JSON.stringify({scripts,results},null,2))
 console.log('PASS production theme loading: '+results.length+' cases, all JS below 500 kB, selected chunks only, on-demand scene, 5 independent windows, switch/cache and failed-chunk retry')
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}

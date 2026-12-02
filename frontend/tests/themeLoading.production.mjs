import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,readdir,mkdir,writeFile,mkdtemp,rm,copyFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {resolve,extname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'vite'
import {createHash} from 'node:crypto'
import {verifyThemeBundle} from '../src/themes/themeBundle.mjs'
import {compileTheme} from '../scripts/compile-theme.mjs'
import {createTheme} from '../scripts/create-theme.mjs'
import {tmpdir} from 'node:os'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const frontend=fileURLToPath(new URL('../',import.meta.url))
const dist=resolve(frontend,'dist')
const output=resolve(frontend,'../artifacts/theme-loading-production')
// Bundle the existing simulated API into memory, separately from production.
const mock=await build({configFile:false,root:frontend,logLevel:'silent',build:{write:false,reportCompressedSize:false,lib:{entry:resolve(frontend,'src/platform/browserMock.ts'),name:'DeskFlowFixture',formats:['iife']}}})
const fixtureCode=(Array.isArray(mock)?mock[0]:mock).output.find(item=>item.type==='chunk').code
const bundles=[]
for(const id of ['classic','coast','ink']){
 const bytes=await readFile(resolve(dist,'themes',id+'.dftheme')),verified=verifyThemeBundle(bytes),hash=createHash('sha256').update(bytes).digest('hex')
 bundles.push({id,hash,...verified})
}
const catalog=()=>[...new Map(bundles.map(({id,hash,compiledManifest:theme,manifest})=>[id,{id,name:theme.name,description:theme.description,version:theme.version,preview:theme.window.background,bundle:{hash,entry:baseUrl+'/'+hash+'/runtime/index.js',styles:manifest.payload.styles.map(path=>baseUrl+'/'+hash+'/'+path)}}])).values()]
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ico':'image/x-icon'}
const server=createServer(async(request,response)=>{
 try{
  const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
  const bundle=bundles.find(bundle=>pathname.startsWith('/'+bundle.hash+'/runtime/'))
  if(bundle){const data=bundle.entries.get(pathname.split('/').slice(2).join('/'));if(!data)throw Error('missing bundle resource');response.writeHead(200,{'content-type':mime[extname(pathname)]||'application/octet-stream'}).end(data);return}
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
  api.get_theme_packages=async()=>({ok:true,items:${JSON.stringify(catalog())}});
  window.deskflowNative={api};
  const listeners=new Set();window.chrome=window.chrome||{};window.chrome.webview={postMessage(){},addEventListener(type,listener){listeners.add(listener)},removeEventListener(type,listener){listeners.delete(listener)}};
  window.__updateThemeCatalog=items=>{api.get_theme_packages=async()=>({ok:true,items});listeners.forEach(listener=>listener({data:{kind:'theme-packages-updated'}}))};
 })();`})
 const page=await context.newPage()
 page.on('request',request=>requests.push(request.url()))
 page.on('pageerror',error=>errors.push(error.message))
 if(setup)await setup(context)
 await page.goto(baseUrl+(dialog?'/?dialog='+dialog+'&dialogId=production-theme':''))
 await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
 return{context,page,requests,errors}
}
const hasChunk=(requests,name)=>requests.some(url=>name==='scene'?/\/runtime\/chunks\/scene-[^/]+\.js(?:\?|$)/.test(url):bundles.some(bundle=>bundle.id===name&&new URL(url).pathname.startsWith('/'+bundle.hash+'/'))&&new URL(url).pathname.endsWith('/runtime/index.js'))

try{
 const scripts=await Promise.all((await readdir(resolve(dist,'assets'))).filter(name=>name.endsWith('.js')).map(async name=>({name,bytes:(await readFile(resolve(dist,'assets',name))).length})))
 for(const script of scripts)assert(script.bytes<500000,script.name+' exceeded the unchanged 500 kB budget')
 assert(scripts.some(script=>script.name.startsWith('react-vendor-')))
 const html=await readFile(resolve(dist,'index.html'),'utf8')
 assert(!/modulepreload[^>]+(?:coast|classic|scene)-/.test(html),'HTML must not preload every theme')
 for(const id of ['classic','coast','ink'])for(const tone of ['dark','light']){
  const f=await fixture(id,tone)
  try{
   await f.page.locator('.device-select-trigger:enabled').waitFor()
   assert(hasChunk(f.requests,id),'selected package chunk is fetched')
   assert(!hasChunk(f.requests,id==='coast'?'classic':'coast'),'inactive package is absent')
   assert(f.requests.some(url=>bundles.some(bundle=>bundle.id===id&&url.includes('/'+bundle.hash+'/runtime/')&&url.endsWith('.css'))),'selected package CSS is fetched')
   assert(!f.requests.some(url=>bundles.some(bundle=>bundle.id===(id==='coast'?'classic':'coast')&&url.includes('/'+bundle.hash+'/runtime/')&&url.endsWith('.css'))),'inactive package CSS is absent')
   assert.equal(hasChunk(f.requests,'scene'),id!=='classic')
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
    assert.equal(f.requests.filter(url=>url===baseUrl+'/'+bundles.find(bundle=>bundle.id==='classic').hash+'/runtime/index.js').length,1)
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
  const f=await fixture('classic','dark','',context=>context.route(baseUrl+'/'+bundles.find(bundle=>bundle.id==='coast').hash+'/runtime/index.js*',async route=>{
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
  const f=await fixture('classic','dark','',context=>context.route(baseUrl+'/'+bundles.find(bundle=>bundle.id==='coast').hash+'/runtime/assets/*.css*',async route=>{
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
 for(const [id,resource]of [['coast','chunks/scene-*.js*'],['ink','assets/*.ttf*']]){
  let unavailable=true,attempts=0
  const hash=bundles.find(bundle=>bundle.id===id).hash
  const f=await fixture('classic','dark','',context=>context.route(baseUrl+'/'+hash+'/runtime/'+resource,async route=>{
   attempts++;if(unavailable)await route.fulfill({status:503,body:''});else await route.continue()
  }))
  try{
   await f.page.getByRole('button',{name:'设置',exact:true}).click()
   const name=id==='coast'?'海岛':'墨隐'
   await f.page.getByRole('button',{name,exact:true}).click();await f.page.locator('.toast.error').waitFor()
   assert.equal(await f.page.locator('html').getAttribute('data-theme-package'),'classic')
   const failedAttempts=attempts;unavailable=false
   await f.page.getByRole('button',{name,exact:true}).click()
   await f.page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
   assert(attempts>failedAttempts)
   assert.deepEqual(f.errors,[])
   results.push({case:'production '+id+' scene/font transport failure, rollback and retry',passed:true})
  }finally{await f.context.close()}
 }
 {
  const temporary=await mkdtemp(resolve(tmpdir(),'deskflow-runtime-probe-')),id='external-runtime-probe',directory=resolve(temporary,id)
  let f
  try{
   createTheme({id,name:'外部主题验证',out:directory,guide:resolve(frontend,'../theme-kit/standalone-guide.md')})
   await writeFile(resolve(directory,'fonts.json'),JSON.stringify({family:'External Sans',source:'./assets/external.ttf',weight:'400',style:'normal'}))
   await copyFile('C:/Windows/Fonts/arial.ttf',resolve(directory,'assets/external.ttf'))
   const icons=JSON.parse(await readFile(resolve(directory,'icons.json'),'utf8'));icons.phone='external-phone';await writeFile(resolve(directory,'icons.json'),JSON.stringify(icons))
   await writeFile(resolve(directory,'index.ts'),[
    "import {createElement,forwardRef} from 'react'",
    "import manifest from './theme.json?theme-config'", "import './theme.json?theme-styles.css'", "import './styles.css'",
    "const assets=import.meta.glob('./assets/*',{eager:true,import:'default',query:'?url'})",
    "const Icon=forwardRef((props,ref)=>createElement('svg',{...props,ref,'data-external-icon':true},createElement('path',{d:'M0 0L24 24'})))",
    "export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:assets[manifest.fonts.source]}},icons:{'external-phone':Icon},activate:()=>{document.documentElement.dataset.externalActive='yes';return()=>{delete document.documentElement.dataset.externalActive}},loadScene:()=>import('./scene').then(m=>m.Scene)}",
   ].join('\n'))
   await writeFile(resolve(directory,'scene.tsx'),"import {useState} from 'react';export function Scene(){const [count,setCount]=useState(0);return <button data-external-scene onClick={()=>setCount(value=>value+1)}>{count}</button>}")
   await writeFile(resolve(directory,'styles.css'),`html[data-theme-package="${id}"] .sidebar .nav{border-radius:23px}`)
   const add=async()=>{const {buffer}=await compileTheme(directory);const verified=verifyThemeBundle(buffer),hash=createHash('sha256').update(buffer).digest('hex');bundles.push({id,hash,...verified});return hash}
   await add()
   f=await fixture('classic','dark')
   await f.page.getByRole('button',{name:'设置',exact:true}).click()
   await f.page.getByRole('button',{name:'外部主题验证',exact:true}).click()
   await f.page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
   assert(await f.page.locator('[data-external-icon]').count())
   await f.page.locator('[data-external-scene]').dispatchEvent('click');await f.page.locator('[data-external-scene]').filter({hasText:'1'}).waitFor()
   assert.equal(await f.page.locator('.sidebar .nav').first().evaluate(e=>getComputedStyle(e).borderRadius),'23px')
   assert(await f.page.evaluate(()=>{const family=getComputedStyle(document.documentElement).getPropertyValue('--df-font-family-root').split(',')[0].trim().replace(/^"|"$/g,'');return [...document.fonts].some(face=>face.family===family&&face.status==='loaded')}))
   assert.equal(await f.page.locator('html').getAttribute('data-external-active'),'yes')
   await writeFile(resolve(directory,'styles.css'),`html[data-theme-package="${id}"] .sidebar .nav{border-radius:31px}`)
   await add();await f.page.evaluate(items=>window.__updateThemeCatalog(items),catalog())
   await f.page.waitForFunction(()=>getComputedStyle(document.querySelector('.sidebar .nav')).borderRadius==='31px')
   const activeSheets=await f.page.locator(`link[data-theme-bundle="${id}"]`).evaluateAll(links=>links.filter(link=>link.media==='all').length)
   assert.equal(activeSheets,1,'old CSS is disabled after replacing an active package')
   const previousFont=await f.page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-font-family-root'))
   await writeFile(resolve(directory,'styles.css'),`html[data-theme-package="${id}"] .sidebar .nav{border-radius:41px}`)
   const replacement=await add();let broken=true
   await f.context.route(baseUrl+'/'+replacement+'/runtime/chunks/scene-*.js*',async route=>{if(broken)await route.fulfill({status:503,body:''});else await route.continue()})
   await f.page.evaluate(items=>window.__updateThemeCatalog(items),catalog());await f.page.locator('.toast.error').waitFor()
   assert.equal(await f.page.locator('.sidebar .nav').first().evaluate(e=>getComputedStyle(e).borderRadius),'31px')
   assert.equal(await f.page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-font-family-root')),previousFont,'failed same-ID preparation preserves the active font alias')
   assert(await f.page.evaluate(hash=>[...document.fonts].some(face=>face.family.endsWith(hash)),replacement),'the replacement font was prepared without replacing the active face')
   broken=false;await f.page.evaluate(items=>window.__updateThemeCatalog(items),catalog())
   await f.page.waitForFunction(()=>getComputedStyle(document.querySelector('.sidebar .nav')).borderRadius==='41px')
   assert.notEqual(await f.page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-font-family-root')),previousFont)
   await f.page.getByRole('button',{name:'经典',exact:true}).click()
   await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
   assert.equal(await f.page.locator('[data-external-scene]').count(),0)
   assert.equal(await f.page.locator('html').getAttribute('data-external-active'),null)
   assert.deepEqual(f.errors,[])
   results.push({case:'external theme without application rebuild: icons, Hooks, custom font/CSS, same-ID replacement failure with font/CSS rollback, retry and lifecycle cleanup',passed:true})
  }finally{await f?.context.close();await rm(temporary,{recursive:true,force:true})}
 }
 await writeFile(output+'/results.json',JSON.stringify({scripts,results},null,2))
 console.log('PASS production theme loading: '+results.length+' cases, all JS below 500 kB, selected chunks only, on-demand scene, 5 independent windows, switch/cache and failed-chunk retry')
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}

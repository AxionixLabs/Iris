import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {resolve,extname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {build} from 'vite'
import {verifyThemeBundle} from '../src/themes/themeBundle.mjs'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const frontend=fileURLToPath(new URL('../',import.meta.url)),dist=resolve(frontend,'dist')
const output=resolve(frontend,'../artifacts/theme-entrance-production'),results=[]
await mkdir(output,{recursive:true})
const mock=await build({configFile:false,root:frontend,logLevel:'silent',build:{write:false,lib:{entry:resolve(frontend,'src/platform/browserMock.ts'),name:'DeskFlowFixture',formats:['iife']}}})
const fixtureCode=(Array.isArray(mock)?mock[0]:mock).output.find(item=>item.type==='chunk').code
const bundles=await Promise.all(['classic','coast','ink'].map(async id=>{
  const bytes=await readFile(resolve(dist,'themes',id+'.dftheme'))
  return{id,hash:createHash('sha256').update(bytes).digest('hex'),...verifyThemeBundle(bytes)}
}))
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ico':'image/x-icon'}
const server=createServer(async(request,response)=>{
  try{
    const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
    const bundle=bundles.find(item=>pathname.startsWith('/'+item.hash+'/runtime/'))
    if(bundle){
      const data=bundle.entries.get(pathname.split('/').slice(2).join('/'))
      if(!data)throw Error('missing bundle resource')
      response.writeHead(200,{'content-type':mime[extname(pathname)]||'application/octet-stream'}).end(data);return
    }
    const path=resolve(dist,'.'+(pathname==='/'?'/index.html':pathname))
    if(!path.startsWith(dist+sep))throw Error('invalid path')
    response.writeHead(200,{'content-type':mime[extname(path)]||'application/octet-stream'}).end(await readFile(path))
  }catch{response.writeHead(404).end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const base='http://127.0.0.1:'+server.address().port
const catalog=bundles.map(({id,hash,compiledManifest:theme,manifest})=>({id,name:theme.name,description:theme.description,version:theme.version,preview:theme.window.background,bundle:{hash,entry:base+'/'+hash+'/runtime/index.js',styles:manifest.payload.styles.map(path=>base+'/'+hash+'/'+path)}}))
const browser=await chromium.launch({channel:'chrome',headless:true})

async function open({id='classic',tone='light',width=1325,separate=true,reducedMotion='no-preference',fail=false}={}){
  const context=await browser.newContext({viewport:{width,height:width===1325?828:900},reducedMotion})
  await context.addInitScript({content:fixtureCode+`;(()=>{
    const api=DeskFlowFixture.createBrowserMockApi();
    const pending=api.save_config(${JSON.stringify({scene_theme:id==='classic'?'none':id,theme:tone,separate_screen_mode:separate})});
    const getConfig=api.get_config;api.get_config=async()=>{await pending;return getConfig()};
    api.get_theme_packages=async()=>({ok:true,items:${JSON.stringify(catalog)}});
    const save=api.save_config;api.save_config=async patch=>${fail}?{ok:false,message:'entrance save fixture failed'}:save(patch);
    window.deskflowNative={api};window.chrome=window.chrome||{};
    window.chrome.webview={postMessage(){},addEventListener(){},removeEventListener(){}};
    document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'));
  })();`})
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(base)
  await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
  await page.locator('.device-select-trigger:enabled').waitFor()
  await page.getByRole('button',{name:'设置',exact:true}).click()
  return{context,page,errors}
}

try{
  const flows=process.env.DESKFLOW_ENTRANCE_REPRO?[['classic',process.env.DESKFLOW_ENTRANCE_REPRO]]:[['classic','coast'],['classic','ink'],['ink','coast'],['coast','ink']]
  for(const [source,target]of flows)for(const tone of process.env.DESKFLOW_ENTRANCE_REPRO?['light']:['light','dark'])for(const width of process.env.DESKFLOW_ENTRANCE_REPRO?[1325]:[1325,720]){
    const f=await open({id:source,tone,width,separate:width===1325})
    try{
      await f.page.evaluate(({target,source})=>{
        const root=document.querySelector('.app-shell:not(.dialog-shell)'),control=document.querySelector('.settings-category-tabs button')
        window.__entranceControl=control;window.__entranceLayout=[];window.__entranceSource=source
        const original=Object.fromEntries(['.topbar','.body','.app-footer'].map(selector=>[selector,root.querySelector(selector).getBoundingClientRect().toJSON()]))
        const sample=()=>{
          const host=root.querySelector(target==='coast'?'.coastal-scene-host':'.ink-scene-host')
          if(host&&document.documentElement.dataset.themePackage===source){
            const hostStyle=getComputedStyle(host),r=host.getBoundingClientRect(),s=root.getBoundingClientRect()
            const shifted=Object.entries(original).some(([selector,b])=>{const a=root.querySelector(selector).getBoundingClientRect();return ['x','y','width','height'].some(key=>Math.abs(a[key]-b[key])>1)})
            const canvas=host.querySelector('canvas'),c=canvas.getBoundingClientRect()
            const layers=['.topbar','.body','.app-footer'].map(selector=>getComputedStyle(root.querySelector(selector)))
            const sheets=[...document.querySelectorAll('link[data-theme-bundle]')].filter(link=>link.dataset.themeBundle===target)
            const drop=host.querySelector('.coastal-entry-rain>i'),rain=drop?getComputedStyle(drop).animationName:null
            const tintsCleared=['.topbar','.body','.sidebar','.main','.app-footer'].every(selector=>getComputedStyle(root.querySelector(selector)).backgroundColor==='rgba(0, 0, 0, 0)')
            window.__entranceLayout.push({position:hostStyle.position,pointer:hostStyle.pointerEvents,shifted,full:['x','y','width','height'].every(key=>Math.abs(r[key]-s[key])<=1),canvasFull:['x','y','width','height'].every(key=>Math.abs(c[key]-s[key])<=1),foreground:layers.every(style=>Number(style.zIndex)>Number(hostStyle.zIndex)&&style.visibility==='visible'&&style.opacity==='1'),stylesPending:sheets.length>0&&sheets.every(link=>link.media==='not all'),rain,tintsCleared})
          }
          if(document.documentElement.dataset.themePackage===source)requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      },{target,source})
      await f.page.getByRole('button',{name:target==='coast'?'海岛':'墨隐',exact:true}).click()
      const host=f.page.locator(target==='coast'?'.coastal-scene-host':'.ink-scene-host')
      await host.waitFor({state:'attached'})
      await f.page.waitForFunction(()=>window.__entranceLayout.length>0)
      const first=await f.page.evaluate(()=>window.__entranceLayout[0])
      assert(first.position==='absolute'&&!first.shifted&&first.full&&first.canvasFull,JSON.stringify({source,target,tone,width,first}))
      await f.page.screenshot({path:output+'/'+source+'-'+target+'-'+tone+'-'+width+'-entry.png'})
      await f.page.locator('.settings-category-tabs button').first().focus()
      await f.page.waitForFunction(target=>document.documentElement.dataset.themePackage===target&&
        !document.querySelector('.coastal-entry-rain,.ink-entry-canvas')&&
        (target!=='coast'||document.querySelector('.coastal-scene')?.dataset.entranceProgress==='1'),target)
      const audit=await f.page.evaluate(()=>window.__entranceLayout)
      assert(audit.length>1)
      assert(audit.every(sample=>sample.position==='absolute'&&!sample.shifted&&sample.full&&sample.canvasFull&&sample.foreground&&sample.pointer==='none'&&sample.stylesPending&&sample.tintsCleared),'prelude must stay outside layout while the target stylesheet remains inactive: '+JSON.stringify(audit.find(sample=>sample.shifted||!sample.full||!sample.foreground||!sample.tintsCleared)))
      if(target==='coast')assert(audit.every(sample=>sample.rain==='coast-entry-rainfall'),'rain animation must exist before package activation')
      assert(await f.page.evaluate(()=>window.__entranceControl===document.activeElement),'keyboard focus must survive the package commit')
      await f.page.screenshot({path:output+'/'+source+'-'+target+'-'+tone+'-'+width+'-finished.png'})
      assert.deepEqual(f.errors,[])
      await f.page.getByRole('button',{name:'经典',exact:true}).click()
      await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
      assert.equal(await f.page.locator('style[data-scene-styles]').count(),0,'package scene styles must leave with the component')
      results.push({source,target,tone,width,samples:audit.length,first})
    }finally{await f.context.close()}
  }
  if(!process.env.DESKFLOW_ENTRANCE_REPRO)for(const target of ['coast','ink'])for(const mode of ['saved','reduced','failed','hidden']){
    const f=await open({id:mode==='saved'?target:'classic',reducedMotion:mode==='reduced'?'reduce':'no-preference',fail:mode==='failed'})
    try{
      if(mode!=='saved')await f.page.getByRole('button',{name:target==='coast'?'海岛':'墨隐',exact:true}).click()
      if(mode==='hidden'){
        await f.page.locator('.coastal-scene-host,.ink-scene-host').waitFor({state:'attached'})
        await f.page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))})
      }
      if(mode==='failed'){
        await f.page.locator('.toast.error').filter({hasText:'entrance save fixture failed'}).waitFor()
        await f.page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic'&&!document.querySelector('.coastal-scene-host,.ink-scene-host'))
        assert.equal(await f.page.locator('style[data-scene-styles]').count(),0)
        assert(await f.page.locator('link[data-theme-bundle]').evaluateAll(links=>links.every(link=>link.media===(link.dataset.themeBundle==='classic'?'all':'not all'))))
      }else{
        await f.page.waitForFunction(target=>document.documentElement.dataset.themePackage===target&&!document.querySelector('.coastal-entry-rain,.ink-entry-canvas'),target)
        assert.equal(await f.page.locator('.coastal-entry-rain,.ink-entry-canvas').count(),0)
      }
      assert.deepEqual(f.errors,[]);results.push({target,case:mode})
    }finally{await f.context.close()}
  }
  await writeFile(output+'/results.json',JSON.stringify(results,null,2))
  console.log('PASS packaged entrances: '+results.length+' real .dftheme transitions without layout shifts')
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}

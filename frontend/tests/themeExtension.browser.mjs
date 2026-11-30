import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile,rm,access} from 'node:fs/promises'
import {spawn,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join,resolve,dirname} from 'node:path'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const frontend=fileURLToPath(new URL('../',import.meta.url))
const themes=join(frontend,'src','themes')
const id='aurora-extension-probe'
const directory=join(themes,id)
const output=process.env.DESKFLOW_THEME_TEST_OUTPUT||resolve(frontend,'../artifacts/theme-extension')
const port=5187
let server,browser
try{await access(directory);throw new Error('Refusing to overwrite existing theme: '+directory)}catch(error){if(error.code!=='ENOENT')throw error}
const snapshot=await readFile(join(themes,'classic','theme.json'),'utf8')
const manifest=JSON.parse(snapshot)
manifest.id=id
manifest.name='极光扩展验证'
manifest.description='包内独立场景、样式、SVG 图标和品牌资源'
manifest.window={...manifest.window,material:'opaque',background:{dark:'#10203a',light:'#f0f5ff'}}
manifest.assets.logo='./assets/logo.svg'
manifest.icons.phone='aurora-phone'
for(const tone of ['dark','light'])Object.assign(manifest.regions[tone],{
  page:'linear-gradient(135deg,#10203a,#325068)',nativePage:'linear-gradient(135deg,#10203a,#325068)',
  chrome:'transparent',sidebar:'transparent',main:'transparent',nativeMain:'transparent',footer:'transparent',
})
try {
  await mkdir(join(directory,'assets'),{recursive:true})
  await writeFile(join(directory,'theme.json'),JSON.stringify(manifest,null,2))
  await writeFile(join(directory,'assets/logo.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#d8f7ff" d="m12 1 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"/></svg>')
  await writeFile(join(directory,'scene.tsx'),[
    "import type {ThemeSceneProps} from '../types'",
    "export function AuroraScene({visible}:ThemeSceneProps){return <div className='aurora-extension-scene' data-extension-scene data-active={String(visible)} aria-hidden='true'/>}",
  ].join('\n'))
  await writeFile(join(directory,'index.ts'),[
    "import {createElement,forwardRef} from 'react'",
    "import type {ThemeManifest,ThemePackageDefinition} from '../types'",
    "import type {LucideProps} from 'lucide-react'",
    "import manifest from './theme.json'",
    "import logo from './assets/logo.svg'",
    "import './styles.css'",
    "const AuroraPhone=forwardRef<SVGSVGElement,LucideProps>((props,ref)=>createElement('svg',{...props,ref,viewBox:'0 0 24 24','data-extension-icon':'phone'},createElement('path',{d:'M12 2 21 12 12 22 3 12Z',fill:'none',stroke:'currentColor'})))",
    "export default {manifest:{...manifest,assets:{logo}} as ThemeManifest,loadScene:()=>import('./scene').then(m=>m.AuroraScene),icons:{'aurora-phone':AuroraPhone}} satisfies ThemePackageDefinition",
  ].join('\n'))
  await writeFile(join(directory,'styles.css'),[
    'html[data-theme-package="'+id+'"] .app-shell .sidebar .nav {border-radius:20px}',
    'html[data-theme-package="'+id+'"] .app-shell:not(.dialog-shell) {position:relative;isolation:isolate}',
    'html[data-theme-package="'+id+'"] .aurora-extension-scene {position:absolute;inset:0;z-index:0;pointer-events:none;background:radial-gradient(ellipse at 40% 10%,#8bffc044,transparent 65%)}',
    'html[data-theme-package="'+id+'"] .screenshot-history-panel {border-radius:24px}',
  ].join('\n'))
  server=spawn(process.execPath,[join(frontend,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:frontend,stdio:'ignore',windowsHide:true})
  let ready=false
  for(let i=0;i<100;i++){try{ready=(await fetch('http://127.0.0.1:'+port)).ok;if(ready)break}catch{}await new Promise(resolve=>setTimeout(resolve,100))}
  assert(ready,'temporary Vite server did not start')
  browser=await chromium.launch({channel:'chrome',headless:true})
  await mkdir(output,{recursive:true})
  for(const tone of ['dark','light']) {
    const context=await browser.newContext({viewport:{width:960,height:760},reducedMotion:'reduce'})
    const errors=[]
    const page=await context.newPage()
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('https://fonts.googleapis.com/**',route=>route.abort())
    await page.route('**/src/platform/browserMock.ts*',async route=>{
      const response=await route.fetch()
      const body=(await response.text()).replace("scene_theme: \"none\"",'scene_theme:'+JSON.stringify(id)).replace("theme: \"dark\"",'theme:'+JSON.stringify(tone))
        .replace(/scene_theme:\s*'none'/,'scene_theme:'+JSON.stringify(id)).replace(/theme:\s*'dark'/,'theme:'+JSON.stringify(tone))
      await route.fulfill({response,body})
    })
    try {
      await page.goto('http://127.0.0.1:'+port)
      await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
      await page.locator('[data-extension-scene]').waitFor()
      assert(await page.locator('.sidebar [data-extension-icon="phone"]').count()>0,'custom icon is provided entirely by the package')
      const logo=page.locator('.topbar .brand-mark img')
      await logo.evaluate(image=>image.decode())
      assert(!(await logo.getAttribute('src')).includes('DeskFlow.ico'),'brand image comes from the added package')
      assert.equal(await page.locator('.sidebar .nav').first().evaluate(e=>getComputedStyle(e).borderRadius),'20px')
      await page.getByRole('button',{name:'设置',exact:true}).click()
      await page.getByRole('button',{name:manifest.name,exact:true}).waitFor()
      assert.equal(await page.getByRole('button',{name:manifest.name,exact:true}).getAttribute('aria-pressed'),'true')
      await page.screenshot({path:join(output,tone+'.png')})
      await page.getByRole('button',{name:'经典',exact:true}).click()
      await page.waitForFunction(()=>document.documentElement.dataset.themePackage==='classic')
      assert.equal(await page.locator('[data-extension-scene]').count(),0,'package scene is disposed on theme switch')
      assert.notEqual(await page.locator('.sidebar .nav').first().evaluate(e=>getComputedStyle(e).borderRadius),'20px','package styles stay scoped')
      await page.getByRole('button',{name:manifest.name,exact:true}).click()
      await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
      await page.reload()
      await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
      await page.waitForFunction(()=>typeof window.openScreenshot==='function')
      await page.evaluate(()=>{const c=document.createElement('canvas');c.width=960;c.height=600;window.openScreenshot(c.toDataURL())})
      await page.locator('.screenshot-history-panel').waitFor()
      assert.equal(await page.locator('.screenshot-history-panel').evaluate(e=>getComputedStyle(e).borderRadius),'24px')
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
  const build=spawnSync(process.execPath,[join(frontend,'node_modules/vite/bin/vite.js'),'build'],{cwd:frontend,encoding:'utf8',windowsHide:true})
  assert.equal(build.status,0,build.stdout+build.stderr)
  const emitted=JSON.parse(await readFile(join(frontend,'dist','themes',id,'theme.json'),'utf8'))
  assert.deepEqual(emitted.window,manifest.window,'native metadata is emitted from the added package')
  console.log('PASS new theme directory only: automatic discovery, settings, custom scene/icons/assets/CSS, both tones, switching/reload, screenshot styling and native metadata emission')
}finally{
  if(browser)await browser.close()
  if(server)server.kill()
  assert.equal(dirname(resolve(directory)),resolve(themes))
  assert.equal(resolve(directory),join(resolve(themes),id))
  await rm(directory,{recursive:true,force:true})
}

import {readThemeSource,writeThemeSource} from '../src/themes/theme-source.mjs'
import {createTheme} from '../scripts/create-theme.mjs'
import {verifyThemeBundle} from '../src/themes/themeBundle.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,readFile,writeFile,rm,access} from 'node:fs/promises'
import {copyFileSync} from 'node:fs'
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
const guide=fileURLToPath(new URL('../../theme-kit/standalone-guide.md',import.meta.url))
const manifest=readThemeSource(fileURLToPath(new URL('../../theme-kit/starter/',import.meta.url)))
manifest.id=id
manifest.name='极光扩展验证'
manifest.description='包内独立场景、样式、SVG 图标和品牌资源'
manifest.window={...manifest.window,material:'opaque',background:{dark:'#10203a',light:'#f0f5ff'}}
manifest.assets.logo='./assets/logo.svg'
manifest.fonts={family:'Extension Sans',source:'./assets/extension.ttf',weight:'400',style:'normal'}
manifest.icons.phone='aurora-phone'
manifest.controls.dark.button.variants.delete.states.hover.icon='#12abc3'
manifest.styles.capture.annotationSwatchSelected.base.shadow='0 0 0 7px rgb(12 210 180)'
for(const tone of ['dark','light'])Object.assign(manifest.regions[tone],{
  page:'linear-gradient(135deg,#10203a,#325068)',nativePage:'linear-gradient(135deg,#10203a,#325068)',
  chrome:'transparent',sidebar:'transparent',main:'transparent',nativeMain:'transparent',footer:'transparent',
})
try {
  createTheme({id,name:manifest.name,out:directory,guide})
  writeThemeSource(directory,manifest)
  await writeFile(join(directory,'assets/logo.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#d8f7ff" d="m12 1 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"/></svg>')
  copyFileSync('C:/Windows/Fonts/arial.ttf',join(directory,'assets/extension.ttf'))
  await writeFile(join(directory,'scene.tsx'),[
    "import type {ThemeSceneProps} from '../types'",
    "export function AuroraScene({visible}:ThemeSceneProps){return <div className='aurora-extension-scene' data-extension-scene data-active={String(visible)} aria-hidden='true'/>}",
  ].join('\n'))
  await writeFile(join(directory,'index.ts'),[
    "import {createElement,forwardRef} from 'react'",
    "import type {ThemeManifest,ThemePackageDefinition} from '../types'",
    "import type {LucideProps} from 'lucide-react'",
    "import manifest from './theme.json?theme-config'",
    "import './theme.json?theme-styles.css'",
    "const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})",
    "import './styles.css'",
    "const AuroraPhone=forwardRef<SVGSVGElement,LucideProps>((props,ref)=>createElement('svg',{...props,ref,viewBox:'0 0 24 24','data-extension-icon':'phone'},createElement('path',{d:'M12 2 21 12 12 22 3 12Z',fill:'none',stroke:'currentColor'})))",
    "export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,loadScene:()=>import('./scene').then(m=>m.AuroraScene),icons:{'aurora-phone':AuroraPhone}} satisfies ThemePackageDefinition",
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
    await page.route('**/src/platform/browserMock.ts*',async route=>{
      const response=await route.fetch()
      const body=(await response.text()).replace("scene_theme: \"none\"",'scene_theme:'+JSON.stringify(id)).replace("theme: \"dark\"",'theme:'+JSON.stringify(tone))
        .replace(/scene_theme:\s*'none'/,'scene_theme:'+JSON.stringify(id)).replace(/theme:\s*'dark'/,'theme:'+JSON.stringify(tone))
      await route.fulfill({response,body})
    })
    try {
      await page.goto('http://127.0.0.1:'+port)
      await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
      if(tone==='dark'){
        const family='DeskFlow-'+id+'-Extension-Sans'
        await page.waitForFunction(family=>document.fonts.check('14px "'+family+'"'),family)
        assert.match(await page.locator('html').evaluate(e=>getComputedStyle(e).fontFamily),/DeskFlow-aurora-extension-probe-Extension-Sans/)
      }
      await page.locator('[data-extension-scene]').waitFor()
      assert(await page.locator('.sidebar [data-extension-icon="phone"]').count()>0,'custom icon is provided entirely by the package')
      const logo=page.locator('.topbar .brand-mark img')
      await logo.evaluate(image=>image.decode())
      assert(!(await logo.getAttribute('src')).includes('DeskFlow.ico'),'brand image comes from the added package')
      assert.equal(await page.locator('.sidebar .nav').first().evaluate(e=>getComputedStyle(e).borderRadius),'20px')
      await page.getByRole('button',{name:'设置',exact:true}).click()
      await page.getByRole('button',{name:manifest.name,exact:true}).waitFor()
      if(tone==='dark')assert.equal(await page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-control-button-delete-hover-icon').trim()),'#12abc3','a newly added optional override reaches the running theme')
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
      await page.mouse.move(350,200);await page.mouse.down();await page.mouse.move(610,420);await page.mouse.up()
      await page.locator('button[title="画笔标注"]').click()
      assert.equal(await page.locator('.screenshot-color-palette button.selected').evaluate(e=>getComputedStyle(e).boxShadow),'rgb(12, 210, 180) 0px 0px 0px 7px','semantic package style is compiled and scoped on the selected swatch')
      if(tone==='dark'){
        const path=join(directory,'controls/button.json'),original=await readFile(path,'utf8'),button=JSON.parse(original)
        button.dark.radius='17px'
        await writeFile(path,JSON.stringify(button,null,2))
        await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--df-button-radius').trim()==='17px')
        await writeFile(path,original)
        await page.waitForFunction(radius=>getComputedStyle(document.documentElement).getPropertyValue('--df-button-radius').trim()===radius,JSON.parse(original).dark.radius)
        const stylePath=join(directory,'pages/shell/surfaces.json'),styleSource=await readFile(stylePath,'utf8'),surface=JSON.parse(styleSource)
        surface.root.base.buttonSizeCompact='31px'
        await writeFile(stylePath,JSON.stringify(surface,null,2))
        await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--df-style-application-root-base-button-size-compact').trim()==='31px')
        await writeFile(stylePath,styleSource)
        await page.waitForFunction(size=>getComputedStyle(document.documentElement).getPropertyValue('--df-style-application-root-base-button-size-compact').trim()===size,JSON.parse(styleSource).root.base.buttonSizeCompact)
      }
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
  const marginPath=join(directory,'pages/records/history.json'),marginSource=await readFile(marginPath,'utf8'),records=JSON.parse(marginSource)
  try{
    records.waitingMessage.base.margin='red'
    await writeFile(marginPath,JSON.stringify(records,null,2))
    const cli=spawnSync(process.execPath,[join(frontend,'scripts/validate-theme-packages.mjs')],{cwd:frontend,encoding:'utf8',windowsHide:true})
    assert.equal(cli.status,1);assert.match(cli.stderr,/pages\/records\/history.json.waitingMessage.base.margin CSS margin/)
    const invalidBuild=spawnSync(process.execPath,[join(frontend,'node_modules/vite/bin/vite.js'),'build'],{cwd:frontend,encoding:'utf8',windowsHide:true})
    assert.equal(invalidBuild.status,1);assert.match(invalidBuild.stdout+invalidBuild.stderr,/waitingMessage.base.margin CSS margin/)
  }finally{await writeFile(marginPath,marginSource)}
  const build=spawnSync(process.execPath,[join(frontend,'node_modules/vite/bin/vite.js'),'build'],{cwd:frontend,encoding:'utf8',windowsHide:true})
  assert.equal(build.status,0,build.stdout+build.stderr)
  const emitted=verifyThemeBundle(await readFile(join(frontend,'dist','themes',id+'.dftheme'))).compiledManifest
  assert.deepEqual(emitted.window,JSON.parse(JSON.stringify(manifest.window)),'native metadata is emitted from the added package')
  assert.equal(emitted.controls.dark.button.variants.delete.states.hover.icon,'#12abc3','optional state overrides survive production compilation')
  console.log('PASS new theme directory only: automatic discovery, settings, custom scene/icons/assets/CSS, both tones, switching/reload, screenshot styling and native metadata emission')
}finally{
  if(browser)await browser.close()
  if(server)server.kill()
  assert.equal(dirname(resolve(directory)),resolve(themes))
  assert.equal(resolve(directory),join(resolve(themes),id))
  await rm(directory,{recursive:true,force:true})
}

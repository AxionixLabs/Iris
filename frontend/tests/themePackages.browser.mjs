import {readManifest} from './themeSourceFixture.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,mkdir} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const baseUrl=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5186'
const output=process.env.DESKFLOW_THEME_TEST_OUTPUT||'artifacts/theme-packages'
const filter=process.env.DESKFLOW_THEME_TEST_CASE||''
const packages=Object.fromEntries(await Promise.all(['classic','coast'].map(async id=>
  [id,readManifest(new URL('../src/themes/'+id+'/theme.json',import.meta.url))])))
const browser=await chromium.launch({channel:'chrome',headless:true})
let checks=0
await mkdir(output,{recursive:true})

async function open(id,tone,{native=true,accent='#F596AA',width=960,dialog='',fixture}={}) {
  const context=await browser.newContext({viewport:{width,height:760},reducedMotion:'reduce'})
  const errors=[]
  await context.addInitScript(({native})=>{
    if(native)document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'))
    const listeners=new Set()
    window.chrome=window.chrome||{}
    window.chrome.webview={postMessage(){},addEventListener(type,fn){if(type==='message')listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}}
    window.__themeConfig=config=>{for(const fn of listeners)fn({data:{kind:'config-updated',config}})}
  },{native})
  await context.route('https://fonts.googleapis.com/**',route=>route.abort())
  await context.route('**/src/platform/browserMock.ts*',async route=>{
    const response=await route.fetch()
    let body=await response.text()
    const config={theme:tone,scene_theme:id==='coast'?'coast':'none',theme_accent:accent,window_opacity:.25,separate_screen_mode:true}
    for(const [name,value] of Object.entries(config))body=body.replace(new RegExp('\\b'+name+':\\s*(?:"[^"]*"|\x27[^\x27]*\x27|[\\d.]+|true|false)'),name+':'+JSON.stringify(value))
    body=body.replace('async get_config()',`async get_webview_dialog_context() { return {ok:true,selected_device:devices[0],session:{...deviceToolState().monitor,serial:devices[0].serial,has_video:false}} }, async get_config()`)
    body=body.replace('async save_config(patch) {','async save_config(patch) { await delay(200);')
    await route.fulfill({response,body})
  })
  if(fixture){
    await context.route(url=>url.href.includes('deskflow-theme-config:')&&url.href.includes('/themes/'+id+'/'),route=>route.fulfill({contentType:'text/javascript',body:'export default '+JSON.stringify(fixture)}))
    // Exercise the supported image-load fallback while keeping a valid manifest.
    await context.route('**/src/themes/'+id+'/assets/logo.ico*',route=>route.request().resourceType()==='image'
      ?route.fulfill({status:404,body:''}):route.continue())
  }
  const page=await context.newPage()
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(baseUrl+(dialog?'/?dialog='+dialog+'&dialogId=theme-test':''))
  await page.waitForFunction(({id,tone,dialog})=>document.documentElement.dataset.themePackage===id&&(dialog==='screenshot'||document.querySelector('.theme-'+tone)),{id,tone,dialog}).catch(async e=>{throw Error(JSON.stringify({id,tone,errors,body:(await page.locator('body').innerText()).slice(0,500)})+' '+e.message)})
  // Startup now seeds PC templates before applying the default start tool.
  // Wait for device initialization so a late startup response cannot undo clicks.
  if(!dialog)await page.locator('.device-select-trigger:enabled').waitFor()
  return {page,context,errors}
}
async function style(page,selector,property='backgroundColor') {
  return page.locator(selector).first().evaluate((element,property)=>getComputedStyle(element)[property],property)
}
async function screenshot(page) {
  await page.waitForFunction(()=>typeof window.openScreenshot==='function')
  await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=960;canvas.height=600;const ctx=canvas.getContext('2d');ctx.fillStyle='rgb(40 90 110)';ctx.fillRect(0,0,960,600);window.openScreenshot(canvas.toDataURL())})
  await page.locator('.screenshot-history-panel').waitFor()
  await page.waitForFunction(()=>document.querySelector('.screenshot-canvas')?.width>0)
  await page.mouse.move(350,200)
  await page.mouse.down()
  await page.mouse.move(610,420)
  await page.mouse.up()
  await page.locator('.screenshot-toolbar-float').waitFor()
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const pixel=await page.locator('.screenshot-canvas').evaluate(canvas=>{
    const rect=canvas.getBoundingClientRect();return [...canvas.getContext('2d').getImageData(Math.round((470-rect.x)*canvas.width/rect.width),Math.round((310-rect.y)*canvas.height/rect.height),1,1).data]
  })
  assert.deepEqual(pixel,[40,90,110,255],'selected screenshot pixels retain original colors')
}

try {
  // Existing styles, native material alpha, interaction states and reloading.
  for(const id of ['classic','coast'])for(const tone of ['dark','light'])for(const native of [false,true])for(const accent of ['#F596AA','#813C85']) {
    if(filter&&!('main-'+id+'-'+tone+'-'+native+'-'+accent).includes(filter))continue
    const {page,context,errors}=await open(id,tone,{native,accent,width:accent==='#813C85'?720:960})
    try {
      await page.getByRole('button',{name:'设置',exact:true}).click()
      assert.equal(await page.getByRole('radiogroup',{name:'主题色',exact:true}).count(),0)
      assert.equal(await page.locator('.app-shell:not(.dialog-shell)').evaluate(e=>getComputedStyle(e).getPropertyValue('--df-accent').trim()),packages[id].interaction[tone].accent)
      assert.equal(await page.locator('.sidebar [data-theme-icon="settings"]').getAttribute('class').then(value=>value.includes('lucide-sliders-horizontal')),true)
      const chrome=await style(page,'.topbar')
      if(id==='coast')assert.equal(chrome,'rgba(0, 0, 0, 0)')
      else assert(native?chrome.endsWith('0.6)'):chrome.startsWith('rgb('),JSON.stringify({id,tone,native,chrome}))
      const swatch=await style(page,'.scene-theme-swatch.is-coast','backgroundImage')
      assert(swatch.includes('radial-gradient'),'coast preview must work while classic is active')
      const option=page.getByRole('button',{name:packages[id].name,exact:true})
      await option.focus()
      assert.equal(await option.getAttribute('aria-pressed'),'true')
      await option.hover()
      const next=id==='coast'?'classic':'coast'
      await page.getByRole('button',{name:packages[next].name,exact:true}).click()
      assert(await page.locator('.scene-theme-option').first().isDisabled(),'switch remains disabled while saving')
      await page.waitForFunction(next=>document.documentElement.dataset.themePackage===next,next)
      await page.waitForFunction(()=>!document.querySelector('.scene-theme-option').disabled)
      await page.reload()
      await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,id)
      assert.equal(errors.length,0,errors.join('\n'))
      if(native&&accent==='#F596AA')await page.screenshot({path:output+'/'+id+'-'+tone+'.png'})
      checks++
    }finally{await context.close()}
  }

  // PC tools must coexist with packages and retain the remote startup setting.
  for(const id of ['classic','coast'])for(const tone of ['dark','light']) {
    if(filter&&!('pc-'+id+'-'+tone).includes(filter))continue
    const {page,context,errors}=await open(id,tone)
    try {
      await page.getByRole('button',{name:'桌面工具',exact:true}).click()
      await page.locator('.pc-file-row').first().waitFor()
      assert(await page.locator('.pc-desktop-page [data-theme-icon="info"]').count()>0)
      assert(await page.locator('.pc-desktop-page [data-theme-icon="time"]').count()>0)
      assert(await page.locator('.pc-locate-button [data-theme-icon="file-search"]').count()>0)
      await page.getByLabel('发生时间',{exact:true}).fill('2026-11-25T09:56:10')
      await page.getByRole('button',{name:'定位日志',exact:true}).click()
      await page.locator('.pc-submit-row button:enabled').waitFor()
      await page.locator('.pc-submit-row button').click()
      const dialog=page.getByRole('dialog',{name:'AI 一键提单',exact:true})
      await dialog.waitFor()
      assert(await dialog.locator('[data-theme-icon="close"]').count()>0)
      assert(await dialog.getByLabel('禅道产品',{exact:true}).count()>0)
      await page.getByRole('button',{name:'关闭 PC 提单窗口',exact:true}).click()
      await page.getByRole('button',{name:'设置',exact:true}).click()
      await page.getByRole('button',{name:'系统设置',exact:true}).click()
      await page.getByLabel('默认启动工具',{exact:true}).selectOption('pc-desktop')
      assert.equal(await page.getByLabel('默认启动工具',{exact:true}).inputValue(),'pc-desktop')
      assert.equal(await page.locator('html').getAttribute('data-theme-package'),id)
      assert.deepEqual(errors,[])
      checks++
    }finally{await context.close()}
  }

  // Change actual manifest data; verify that existing components consume it.
  for(const id of ['classic','coast'])for(const tone of ['dark','light']) {
    if(filter&&!('fixture-'+id+'-'+tone).includes(filter))continue
    const fixture=structuredClone(packages[id])
    Object.assign(fixture.regions[tone],{chrome:'#123456',sidebar:'#234567',footer:'#345678',settingsPanel:'#456789',devicePanel:'#56789a',dialog:'#6789ab',nativeDialog:'#6789ab',screenshotPanel:'#789abc',control:'#89abcd'})
    Object.assign(fixture.typography,{appTitle:'#d1d2d3',featureTitle:'#c1c2c3',featureBody:'#b1b2b3',description:'#a1a2a3'})
    Object.assign(fixture.icons,{phone:'bug',refresh:'clock',close:'check',scene:'wrench'})
    fixture.controls[tone].button.radius='18px';fixture.controls[tone].listItem.radius='18px';fixture.controls[tone].field.base.background='#89abcd'
    const {page,context,errors}=await open(id,tone,{fixture})
    try {
      assert.equal(await style(page,'.topbar'),'rgb(18, 52, 86)')
      assert.equal(await style(page,'.sidebar'),'rgb(35, 69, 103)')
      assert.equal(await style(page,'.app-footer'),'rgb(52, 86, 120)')
      assert.equal(await style(page,'.brand-copy>b','color'),'rgb(209, 210, 211)')
      assert.equal(await style(page,'.brand-copy>span','color'),'rgb(161, 162, 163)')
      assert.equal(await style(page,'.device-operation-heading .df-feature-title-text','color'),'rgb(193, 194, 195)')
      assert(await page.locator('.sidebar [data-theme-icon="phone"]').getAttribute('class').then(value=>value.includes('lucide-bug')))
      assert(await page.locator('.device-refresh [data-theme-icon="refresh"]').getAttribute('class').then(value=>value.includes('lucide-clock')))
      assert.equal(await style(page,'.device-selector-bar'),'rgb(86, 120, 154)')
      await page.getByRole('button',{name:'设置',exact:true}).click()
      assert.equal(await style(page,'.scene-theme-setting-group'),'rgb(69, 103, 137)')
      assert.equal(await style(page,'.scene-theme-option','borderRadius'),'18px')
      assert.equal(await style(page,'.font-setting-control input[type="number"]'),'rgb(137, 171, 205)')
      assert.equal(await style(page,'.scene-theme-option','color'),'rgb(177, 178, 179)')
      assert(await page.locator('.brand-mark [data-theme-icon="brand"]').count()>0)
      assert(await page.locator('[data-theme-icon="scene"]').getAttribute('class').then(value=>value.includes('lucide-wrench')))
      await screenshot(page)
      assert.equal(await style(page,'.screenshot-history-panel'),'rgb(120, 154, 188)')
      assert(await page.locator('.screenshot-overlay [data-theme-icon="close"]').first().getAttribute('class').then(value=>value.includes('lucide-check')))
      assert.equal(errors.length,0,errors.join('\n'))
      checks++
    }finally{await context.close()}
    for(const dialog of ['clipboard','submission-records','device-logs','monitor-confirm','monitor-report','screenshot']) {
      const {page,context,errors}=await open(id,tone,{fixture,dialog,width:720})
      try {
        if(dialog==='screenshot')await screenshot(page)
        const selector=dialog==='clipboard'?'.app-shell.clipboard-popup':dialog==='screenshot'?'.screenshot-overlay':dialog.startsWith('monitor')?'.monitor-dialog-window':'.records-window-backdrop .device-log-record-panel'
        await page.locator(selector).waitFor()
        if(!['clipboard','screenshot'].includes(dialog))assert.equal(await style(page,selector),'rgb(103, 137, 171)',JSON.stringify({id,tone,dialog}))
        if(dialog!=='clipboard')assert(await page.locator(selector+' [data-theme-icon="close"]').first().getAttribute('class').then(value=>value.includes('lucide-check')))
        assert.equal(errors.length,0,errors.join('\n'))
        checks++
      }finally{await context.close()}
    }
  }
  for(const id of ['classic','coast'])for(const tone of ['dark','light']) {
    if(filter&&!('accessibility-'+id+'-'+tone).includes(filter))continue
    const {page,context,errors}=await open(id,tone)
    try{
      await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'})
      await page.waitForFunction(()=>document.documentElement.dataset.themeContrast==='forced')
      const duration=await page.locator('.device-refresh').evaluate(e=>getComputedStyle(e).transitionDuration)
      assert(duration.split(',').every(value=>parseFloat(value)===0))
      await page.getByRole('button',{name:'设置',exact:true}).click()
      await page.keyboard.press('Tab')
      await page.locator('.scene-theme-option').first().focus()
      assert.equal(await page.locator('.scene-theme-option').first().evaluate(e=>getComputedStyle(e).outlineStyle),'solid',JSON.stringify({id,tone,focus:await page.locator('.scene-theme-option').first().evaluate(e=>e.matches(':focus-visible'))}))
      if(id==='coast')assert.equal(await style(page,'.coastal-scene','display'),'none')
      await page.emulateMedia({forcedColors:'none',reducedMotion:'no-preference'})
      await page.waitForFunction(()=>document.documentElement.dataset.themeContrast==='normal'&&document.documentElement.dataset.reducedMotion==='false')
      assert.deepEqual(errors,[]);checks++
    }finally{await context.close()}
  }
  console.log('PASS theme packages: '+checks+' browser cases (themes, tones, accents, native surfaces, manifest edits and standalone windows)')
}finally{await browser.close()}

import {readManifest} from './themeSourceFixture.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,mkdir} from 'node:fs/promises'
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const baseUrl=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5186'
const stage=process.env.DESKFLOW_CONTROL_STAGE||'all'
const browser=await chromium.launch({channel:'chrome',headless:true})
let checks=0
await mkdir('artifacts/theme-controls',{recursive:true})
async function open(id,tone,{fixture,dialog='',width=960,expected=id}={}){
 const context=await browser.newContext({viewport:{width,height:760},reducedMotion:'reduce'})
 const errors=[]
 await context.addInitScript(()=>{
  document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'))
  const listeners=new Set();window.chrome={webview:{postMessage(){},addEventListener(t,f){if(t==='message')listeners.add(f)},removeEventListener(t,f){listeners.delete(f)}}}
 })
 await context.route('https://fonts.googleapis.com/**',r=>r.abort())
 await context.route('**/src/platform/browserMock.ts*',async route=>{
  const response=await route.fetch();let body=await response.text()
  for(const [key,value]of Object.entries({theme:tone,scene_theme:id==='classic'?'none':id,separate_screen_mode:true}))body=body.replace(new RegExp('\\b'+key+':\\s*(?:"[^"]*"|\x27[^\x27]*\x27|[\\d.]+|true|false)'),key+':'+JSON.stringify(value))
  body=body.replace('async get_config()',`async get_webview_dialog_context() {return {ok:true,selected_device:devices[0],session:{...deviceToolState().monitor,serial:devices[0].serial,has_video:false}}}, async get_config()`)
  body=body.replace('async save_config(patch) {','async save_config(patch) { await delay(400);')
  await route.fulfill({response,body})
 })
 if(fixture)await context.route(url=>url.href.includes('deskflow-theme-config:')&&url.href.includes('/themes/'+id+'/'),r=>r.fulfill({contentType:'text/javascript',body:'export default '+JSON.stringify(fixture)}))
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message))
 await page.goto(baseUrl+(dialog?'/?dialog='+dialog+'&dialogId=control-test':''))
 await page.waitForFunction(id=>document.documentElement.dataset.themePackage===id,expected).catch(async e=>{throw Error(JSON.stringify({id,tone,errors,body:(await page.locator('body').innerText()).slice(0,500)})+' '+e.message)})
 if(!dialog)await page.locator('.device-select-trigger:enabled').waitFor()
 return {page,context,errors}
}
const style=(loc,property)=>loc.evaluate((e,p)=>getComputedStyle(e)[p],property)
const contrast=loc=>loc.evaluate(e=>{
 const ctx=document.createElement('canvas').getContext('2d'),s=getComputedStyle(e)
 const lum=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const c=[...ctx.getImageData(0,0,1,1).data].slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return c[0]*.2126+c[1]*.7152+c[2]*.0722}
 const a=lum(s.backgroundColor),b=lum(s.color);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
})
try{
 for(const id of ['classic','coast'])for(const tone of ['dark','light']){
  const manifest=readManifest(new URL('../src/themes/'+id+'/theme.json',import.meta.url))
  const fixture=structuredClone(manifest)
  fixture.controls[tone].button.variants.delete.states.hover={background:'#123456',icon:'#abcdef'}
  fixture.controls[tone].button.radius='13px';fixture.controls[tone].button.gap='9px'
  fixture.controls[tone].field.base.background='#223344'
  fixture.controls[tone].field.states.focus.background='#334455'
  fixture.controls[tone].field.states.readOnly.background='#445566'
  fixture.controls[tone].field.states.error.border='#cc3344'
  fixture.controls[tone].dropdown.base.background='#556677'
  fixture.controls[tone].dropdown.states.expanded.background='#667788'
  fixture.controls[tone].dropdown.popup.background='#778899'
  fixture.controls[tone].dropdown.option.states.selected.background='#8899aa'
  fixture.controls[tone].card.radius='17px'
  fixture.controls[tone].card.base.background='#192a3b'
  fixture.controls[tone].card.base.icon='#abc123'
  fixture.controls[tone].listItem.states.selected.background='#2a3b4c'
  fixture.controls[tone].listItem.states.selected.icon='#c1c2c3'
  const {page,context,errors}=await open(id,tone,{fixture})
  try{
   assert.equal(await page.locator('.device-monitor-panel .primary').getAttribute('data-variant'),'confirm')
   if(stage!=='buttons'){
    const trigger=page.locator('.device-select-trigger')
    assert.equal(await style(trigger,'backgroundColor'),'rgb(85, 102, 119)')
    await trigger.click()
    assert.equal(await style(trigger,'backgroundColor'),'rgb(102, 119, 136)')
    assert.equal(await style(page.locator('.device-select-menu'),'backgroundColor'),'rgb(119, 136, 153)')
    assert.equal(await style(page.locator('.device-select-menu [aria-selected="true"]'),'backgroundColor'),'rgb(136, 153, 170)')
    await trigger.click()
   }
   await page.getByRole('button',{name:'设置',exact:true}).click()
   if(stage==='all'){
    assert.equal(await style(page.locator('.scene-theme-setting-group'),'backgroundColor'),'rgb(25, 42, 59)')
    assert.equal(await style(page.locator('.scene-theme-setting-group'),'borderRadius'),'17px')
    assert.equal(await style(page.locator('.sidebar .nav.active'),'backgroundColor'),'rgb(42, 59, 76)')
    assert.equal(await style(page.locator('.sidebar .nav.active svg'),'color'),'rgb(193, 194, 195)')
    assert.equal(await style(page.locator('.scene-theme-setting-group [data-control-part="icon"] svg'),'color'),'rgb(171, 193, 35)')
   }
   await page.getByRole('button',{name:'提单配置',exact:true}).click()
   const remove=page.locator('button[title="删除提示词模板"]'),confirm=page.locator('button[title="保存提示词模板修改"]')
   await remove.hover();assert.equal(await style(remove,'backgroundColor'),'rgb(18, 52, 86)')
   assert.equal(await style(remove,'borderRadius'),'13px');assert.equal(await style(remove,'columnGap'),'9px')
   assert.notEqual(await style(confirm,'backgroundColor'),'rgb(18, 52, 86)')
   assert.equal(await style(remove.locator('svg'),'color'),'rgb(171, 205, 239)')
   await page.mouse.move(400,100)
   assert(await contrast(confirm)>=4.5,`${id}/${tone} primary default contrast`)
   await confirm.hover();assert(await contrast(confirm)>=4.5,`${id}/${tone} primary hover contrast`)
   await page.mouse.down();assert(await contrast(confirm)>=4.5,`${id}/${tone} primary pressed contrast`)
   await page.mouse.move(400,100);await page.mouse.up()
   if(stage!=='buttons'){
    const input=page.getByRole('textbox',{name:'模板名称',exact:true})
    assert.equal(await style(input,'backgroundColor'),'rgb(34, 51, 68)')
    await input.focus();assert.equal(await style(input,'backgroundColor'),'rgb(51, 68, 85)')
    await input.evaluate(e=>e.setAttribute('readonly',''))
    assert.equal(await style(input,'backgroundColor'),'rgb(68, 85, 102)')
    await input.evaluate(e=>e.setAttribute('aria-invalid','true'))
    assert.equal(await style(input,'borderTopColor'),'rgb(204, 51, 68)')
    await input.evaluate(e=>{e.removeAttribute('readonly');e.removeAttribute('aria-invalid')})
    await input.fill('控件状态自测')
    await confirm.click()
    await page.waitForFunction(()=>document.querySelector('button[title="保存提示词模板修改"]')?.getAttribute('aria-busy')==='true')
    assert.equal(await confirm.isDisabled(),true)
    await page.waitForFunction(()=>document.querySelector('button[title="保存提示词模板修改"]')?.getAttribute('aria-busy')!=='true')
   }
   await page.getByRole('button',{name:'系统设置',exact:true}).click()
   await page.getByRole('button',{name:'清空缓存',exact:true}).click()
   const dialog=page.getByRole('dialog',{name:'清空设备缓存'})
   assert.equal(await dialog.getByRole('button',{name:'确认清空'}).getAttribute('data-variant'),'deleteConfirm')
   assert.equal(await dialog.getByRole('button',{name:'取消',exact:true}).getAttribute('data-variant'),'cancel')
   assert.notEqual(await style(dialog.getByRole('button',{name:'确认清空'}),'backgroundColor'),await style(dialog.getByRole('button',{name:'取消',exact:true}),'backgroundColor'))
   await dialog.getByRole('button',{name:'取消',exact:true}).click()
   await page.screenshot({path:`artifacts/theme-controls/${id}-${tone}.png`})
   assert.deepEqual(errors,[]);checks++
  }finally{await context.close()}
 }
 if(stage==='all'){
  const fixture=readManifest(new URL('../src/themes/coast/theme.json',import.meta.url))
  fixture.controls.dark.field.base.background='invalid-css-color'
  const {page,context,errors}=await open('coast','dark',{fixture,expected:'classic'})
  try{await page.getByText(/主题控件 CSS 无效/).waitFor();assert.deepEqual(errors,[]);checks++}finally{await context.close()}
  for(const id of ['classic','coast'])for(const tone of ['dark','light']){
   const {page,context,errors}=await open(id,tone,{width:720})
   try{
    await page.getByRole('button',{name:'设置',exact:true}).click()
    const fonts=page.locator('.font-setting-control input[type="number"]')
    await fonts.nth(2).fill('24');await fonts.nth(2).press('Tab')
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--df-feature-body-size').trim()==='24px')
    const button=page.getByRole('button',{name:'提单配置',exact:true})
    assert(await button.evaluate(e=>e.getBoundingClientRect().height>=e.scrollHeight))
    await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'})
    await button.focus();assert.equal(await style(button,'outlineStyle'),'solid')
    await page.reload();await page.locator('.device-select-trigger').waitFor()
    assert.deepEqual(errors,[]);checks++
   }finally{await context.close()}
  }
  for(const id of ['classic','coast'])for(const tone of ['dark','light']){
   const fixture=readManifest(new URL('../src/themes/'+id+'/theme.json',import.meta.url))
   fixture.controls[tone].field.states.focus.background='#123456'
   const {page,context,errors}=await open(id,tone,{fixture,dialog:'clipboard',width:720})
   try{
    await page.locator('.clipboard-search-input').focus()
    assert.equal(await style(page.locator('.clipboard-search'),'backgroundColor'),'rgb(18, 52, 86)')
    assert.deepEqual(errors,[]);checks++
   }finally{await context.close()}
  }
 }
 console.log(`PASS control theme ${stage}: ${checks} browser cases`)
}finally{await browser.close()}

import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5186',output='artifacts/theme-authoring'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1900,height:1100}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
const state=[]
try{
 await page.goto(base+'/theme-kit.html')
 await page.waitForFunction(()=>document.querySelector('select')?.options.length>1)
 const fields=await (await page.request.get(base+'/__theme-kit/catalog')).json()
 assert(fields.authoring.fields.some(f=>f.file==='controls/delete.json'&&f.path.join('.')==='dark.states.hover.icon'&&f.optional))
 const preview=async(id,tone,view)=>{
  await page.getByLabel('起点',{exact:true}).selectOption(id)
  await page.waitForFunction(id=>document.querySelector('.tk-catalog')?.dataset.sourceId===id,id)
  await page.getByLabel('预览模式').selectOption(tone)
  await page.getByLabel('页面',{exact:true}).selectOption(view)
  const old=await page.locator('iframe').count()?await page.locator('iframe').getAttribute('data-revision'):null
  await page.getByRole('button',{name:'验证并预览',exact:true}).click()
  await page.waitForFunction(old=>{const frame=document.querySelector('iframe');return frame&&frame.dataset.revision!==old},old)
  const frame=page.frameLocator('iframe')
  await frame.locator('html[data-theme-package="'+(id==='starter'?'classic':id)+'"]').waitFor()
  await frame.locator('.theme-'+tone).first().waitFor()
  assert.equal(await page.getByRole('alert').count(),0)
  state.push({id,tone,view,passed:true,previous:!!old})
  return frame
 }
 for(const id of ['classic','coast'])for(const tone of ['dark','light']){
  const frame=await preview(id,tone,'phone')
  await frame.locator('.device-select-trigger').waitFor()
  await page.screenshot({path:`${output}/${id}-${tone}.png`,fullPage:true})
 }
 await preview('starter','dark','controls')
 await page.getByPlaceholder('搜索中文位置、文件或参数').fill('dark.states.hover.icon')
 await page.locator('.tk-fields button').filter({hasText:'controls/delete.json'}).click()
 await page.locator('.tk-editor textarea').first().fill('#12abc3')
 await page.getByRole('button',{name:'应用并验证'}).click()
 await page.waitForFunction(()=>{const root=document.querySelector('iframe')?.contentDocument?.documentElement;return root&&getComputedStyle(root).getPropertyValue('--df-control-button-delete-hover-icon').trim()==='#12abc3'})
 assert.equal(await page.getByRole('alert').count(),0)
 const optionalDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出完整主题 ZIP'}).click();await(await optionalDownload).saveAs(output+'/optional-state.zip')
 await page.getByPlaceholder('搜索中文位置、文件或参数').fill('')
 const selectors={settings:'.settings-page',desktop:'.pc-desktop-page',clipboard:'.clipboard-popup',capture:'.screenshot-overlay',records:'.submission-records-dialog',editor:'.monitor-dialog-window'}
 for(const [view,selector]of Object.entries(selectors))for(const tone of ['dark','light']){
  const frame=await preview('starter',tone,view)
  await frame.locator(selector).waitFor()
  if(view==='capture')await frame.locator('.screenshot-canvas').waitFor()
 }
 let frame=await preview('starter','dark','records')
 await page.getByPlaceholder('搜索中文位置、文件或参数').fill('等待提示')
 await page.locator('.tk-fields button').filter({hasText:'waitingMessage.base.margin'}).click()
 await page.getByRole('button',{name:'定位页面',exact:true}).click()
 await frame.locator('[data-theme-highlight]').waitFor()
 await page.locator('.tk-editor textarea').first().fill('13px')
 await page.getByRole('button',{name:'应用并验证'}).click()
 frame=page.frameLocator('iframe');await frame.locator('.submission-wait-message').first().waitFor()
 await page.waitForFunction(()=>document.querySelector('iframe')?.contentDocument?.querySelector('.submission-wait-message')&&getComputedStyle(document.querySelector('iframe').contentDocument.querySelector('.submission-wait-message')).marginTop==='13px')
 await page.locator('.tk-editor textarea').first().fill('red')
 await page.getByRole('button',{name:'应用并验证'}).click()
 await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/pages\/records\/history.json.waitingMessage.base.margin CSS margin/)
 assert.equal(await frame.locator('.submission-wait-message').first().evaluate(e=>getComputedStyle(e).marginTop),'13px')
 await page.getByRole('button',{name:'导出完整主题 ZIP'}).click();assert.match(await page.getByRole('alert').innerText(),/尚未应用/)
 await page.locator('.tk-editor textarea').first().fill('13px')
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出完整主题 ZIP'}).click();await(await download).saveAs(output+'/starter.zip')
 await page.locator('.tk-preview select').selectOption('narrow');assert.equal(await page.locator('iframe').evaluate(e=>e.getBoundingClientRect().width),520)
 await page.screenshot({path:output+'/waiting-message-narrow.png',fullPage:true})
 assert.deepEqual(errors,[])
 await writeFile(output+'/results.json',JSON.stringify(state,null,2))
 console.log('PASS theme authoring: '+state.length+' previews; field location, real margin change, invalid edit rollback, narrow view and full ZIP export')
}finally{await browser.close()}

// Legacy theme_accent fixture values intentionally verify they cannot override package colors.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const baseUrl=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5173'
const output=process.env.DESKFLOW_SUBMISSION_TEST_OUTPUT||'artifacts/submission-ui-regression'
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
await mkdir(output,{recursive:true})
try{
  for(const visualMode of ['normal','liquid-glass'])for(const theme of ['dark','light'])for(const accent of ['#F596AA','#813C85'])for(const bodySize of [12,16,48]){
    const key=`${visualMode}-${theme}-${accent.slice(1)}-${bodySize}`
    if(process.env.DESKFLOW_SUBMISSION_CASE&&!key.includes(process.env.DESKFLOW_SUBMISSION_CASE))continue
    const context=await browser.newContext({viewport:{width:bodySize===48?720:960,height:bodySize===48?520:979}})
    const page=await context.newPage()
    try{
      await page.route('https://fonts.googleapis.com/**',route=>route.abort())
      await page.route('**/src/platform/browserMock.ts*',async route=>{
        const response=await route.fetch()
        let body=await response.text()
        body=body.replace('const initialConfig = {',`const initialConfig = {visual_mode:${JSON.stringify(visualMode)},`)
        const values={visual_mode:visualMode,separate_screen_mode:true,theme,theme_accent:accent,
          font_feature_body_size:bodySize,font_description_size:bodySize===12?10:bodySize===16?14:48}
        for(const [name,value] of Object.entries(values))body=body.replace(new RegExp(`\\b${name}:\\s*(?:"[^"]*"|'[^']*'|\\d+|true|false)`),`${name}:${JSON.stringify(value)}`)
        body=body.replace('async get_config()',`async get_android_monitor_analysis(submissionId) {return {ok:true,submissionId,status:'analyzing',phaseStartedAt:new Date().toISOString()}}, async get_config()`)
        await route.fulfill({response,body})
      })
      await page.addInitScript(()=>{
        const listeners=new Set()
        window.chrome=window.chrome||{}
        window.chrome.webview={postMessage(){},addEventListener(type,fn){if(type==='message')listeners.add(fn)},removeEventListener(type,fn){listeners.delete(fn)}}
        window.__emitNativeMessage=data=>{for(const fn of listeners)fn({data})}
        window.__focusCalls=0
        window.focus=()=>{window.__focusCalls++}
      })
      await page.goto(baseUrl)
      await page.waitForFunction(({bodySize})=>{
        const root=document.querySelector('.app-shell:not(.dialog-shell)')
        return typeof window.focusSearch==='function'&&root&&!document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas')&&
          root.dataset.themeAccent==='#DE7622'&&
          parseFloat(getComputedStyle(root).getPropertyValue('--df-feature-body-size'))===bodySize
      },{bodySize,accent})
      await page.waitForFunction(()=>document.querySelector('.device-operation-latest-copy>p')?.textContent.includes('正在常驻抓取'))
      await page.evaluate(()=>window.focusSearch(false,'device'))
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      assert.equal(await page.evaluate(()=>window.__focusCalls),0,`${key}: WebView script reactivated its native window`)
      const sessionPath='C:\\DeskFlow\\DeviceTools\\PhoneMonitor\\Google Pixel 9\\2026-11-25-very-long-session-folder'
      await page.evaluate(sessionPath=>window.__emitNativeMessage({kind:'webview-dialog-progress',dialog_type:'monitor-report',result:{operation_id:'fixture-request',feature:'AI 一键提单',session_path:sessionPath,message:'正在提交日志与附件'}}),sessionPath)
      const card=page.locator('.device-operation-latest')
      await card.filter({hasText:'正在提交日志与附件'}).waitFor()
      await card.scrollIntoViewIfNeeded()
      const before=await card.evaluate(element=>{
        window.__uploadCard=element
        return{height:element.offsetHeight,headHeight:element.querySelector('.device-operation-latest-head').offsetHeight,
          pathOffset:element.querySelector('small').offsetTop-element.offsetTop}
      })
      await page.evaluate(sessionPath=>window.__emitNativeMessage({kind:'webview-dialog-result',dialog_type:'monitor-report',result:{action:'submitted',operation_id:'fixture-request',feature:'AI 一键提单',session_path:sessionPath,submission:{submissionId:'fixture-submission',status:'analyzing',receivedAt:new Date().toISOString(),phaseStartedAt:new Date().toISOString()}}}),sessionPath)
      await page.waitForFunction(()=>document.querySelector('.device-operation-latest .operation-state')?.textContent.includes('分析'))
      const after=await card.evaluate(element=>({sameNode:element===window.__uploadCard,height:element.offsetHeight,
        headHeight:element.querySelector('.device-operation-latest-head').offsetHeight,
        pathOffset:element.querySelector('small').offsetTop-element.offsetTop}))
      assert(after.sameNode,`${key}: upload-to-analysis replaced the operation card`)
      assert.equal(after.headHeight,before.headHeight,`${key}: status transition changed header geometry`)
      assert.equal(after.height,before.height,`${key}: upload-to-analysis changed card height`)
      assert.equal(after.pathOffset,before.pathOffset,`${key}: upload-to-analysis shifted path row`)
      assert.equal(await page.locator('.device-operation-list .submission-refresh-button').count(),0,`${key}: analysis refresh action still rendered`)
      await page.evaluate(()=>window.__emitNativeMessage({kind:'webview-dialog-progress',dialog_type:'monitor-report',result:{operation_id:'second-request',message:'正在提交日志与附件'}}))
      await page.locator('.device-operation-history').filter({hasText:'AI 一键提单'}).waitFor()
      assert.equal(await page.locator('.device-operation-list .submission-refresh-button').count(),0,`${key}: history analysis refresh action still rendered`)

      await page.goto(baseUrl+'/?dialog=screenshot')
      await page.waitForFunction(()=>typeof window.openScreenshot==='function')
      await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=960;canvas.height=979
        const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,960,979)
        window.openScreenshot(canvas.toDataURL('image/png'),'submission-ui-fixture')
      })
      await page.waitForSelector('.screenshot-overlay canvas')
      await page.waitForFunction(bodySize=>parseFloat(getComputedStyle(document.querySelector('.screenshot-overlay')).getPropertyValue('--df-feature-body-size'))===bodySize,bodySize)
      const width=page.viewportSize().width
      await page.mouse.move(width*.55,90);await page.mouse.down();await page.mouse.move(width*.85,220,{steps:5});await page.mouse.up()
      const quick=page.getByRole('button',{name:'一键提单',exact:true})
      await quick.waitFor();await quick.scrollIntoViewIfNeeded()
      const appearance=()=>quick.evaluate(element=>{
        const s=getComputedStyle(element)
        const opacity=Number(s.opacity)*[...function*(node){while(node){yield node;node=node.parentElement}}(element.parentElement)].reduce((value,node)=>value*Number(getComputedStyle(node).opacity),1)
        return{background:s.backgroundColor,color:s.color,foreground:s.getPropertyValue('--df-accent-foreground'),opacity,bounds:element.getBoundingClientRect().toJSON()}
      })
      const normal=await appearance()
      const opaque=color=>color.startsWith('rgb(')||color.startsWith('color(srgb')&&!color.includes(' / ')
      assert(opaque(normal.background)&&normal.opacity===1,`${key}: translucent quick submit: ${JSON.stringify(normal)}`)
      await quick.hover();await page.waitForTimeout(180)
      const hovered=await appearance()
      assert(opaque(hovered.background)&&hovered.opacity===1,`${key}: translucent hover`)
      assert(Math.abs(normal.bounds.x-hovered.bounds.x)<1&&Math.abs(normal.bounds.y-hovered.bounds.y)<1,`${key}: hover moved button`)
      await quick.focus()
      await quick.evaluate(element=>element.disabled=true)
      const disabled=await appearance()
      assert(opaque(disabled.background)&&disabled.opacity===1,`${key}: translucent disabled button: ${JSON.stringify(disabled)}`)
      await quick.evaluate(element=>element.disabled=false)
      if(bodySize===16)await page.screenshot({path:`${output}/${key}.png`})
      results.push({key,before,after,normal,hovered,disabled,passed:true})
    }catch(error){await page.screenshot({path:`${output}/FAILED-${key}.png`}).catch(()=>{});throw error}
    finally{await context.close()}
  }
  await writeFile(`${output}/results.json`,JSON.stringify(results,null,2))
  console.log(`PASS: ${results.length} submission UI combinations; stable upload/analysis card, no operation refresh, native focus protected, opaque screenshot action and hover/disabled states`)
}finally{await browser.close()}

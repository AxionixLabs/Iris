// Legacy theme_accent fixture values intentionally verify they cannot override package colors.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

// Run against `npm run dev`; use an installed Playwright module or provide its
// absolute path through DESKFLOW_PLAYWRIGHT_MODULE. All device data is simulated.
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const baseUrl=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5173'
const output=process.env.DESKFLOW_FONT_TEST_OUTPUT||'artifacts/font-layout-regression'
const defaults={app:14,title:25,body:12,description:10}
const cases=[defaults,{...defaults,body:16,description:14},{...defaults,body:20,description:18},
  {...defaults,body:32,description:28},{app:48,title:48,body:48,description:48},
  {...defaults,app:48},{...defaults,title:48},{...defaults,body:48},{...defaults,description:48},
  {app:8,title:8,body:8,description:8}]
const results=[]
const browser=await chromium.launch({channel:'chrome',headless:true})
await mkdir(output,{recursive:true})
try{
  for(const visualMode of ['normal','liquid-glass'])for(const separate of [true,false])for(const theme of ['dark','light'])for(const width of [960,720])for(const fonts of cases){
    const key=`${visualMode}-${separate?'separate':'embedded'}-${theme}-${width}-${fonts.app}-${fonts.title}-${fonts.body}-${fonts.description}`
    if(process.env.DESKFLOW_FONT_CASE&&!key.includes(process.env.DESKFLOW_FONT_CASE))continue
    const context=await browser.newContext({viewport:{width,height:width===720?520:979}})
    const page=await context.newPage()
    try{
      await page.route('https://fonts.googleapis.com/**',route=>route.abort())
      await page.route('**/src/platform/browserMock.ts*',async route=>{
        const response=await route.fetch()
        let body=await response.text()
        body=body.replace('const initialConfig = {',`const initialConfig = {visual_mode:${JSON.stringify(visualMode)},`)
        const values={visual_mode:visualMode,separate_screen_mode:separate,theme,theme_accent:theme==='dark'?'#F596AA':'#813C85',
          font_app_title_size:fonts.app,font_feature_title_size:fonts.title,
          font_feature_body_size:fonts.body,font_description_size:fonts.description,
          font_feature_body_bold:fonts.body>=32,font_description_bold:fonts.description>=28}
        for(const [name,value] of Object.entries(values))body=body.replace(new RegExp(`\\b${name}:\\s*(?:"[^"]*"|'[^']*'|\\d+|true|false)`),`${name}:${JSON.stringify(value)}`)
        await route.fulfill({response,body})
      })
      await page.addInitScript(({longTitle})=>{
        const now=Date.now()
        localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify({audit:{feature:longTitle?'人工提交（日志与视频附件）':'人工提交',operationId:'font-layout-test',updatedAt:now+60000,
          sessionPath:'C:\\Users\\admin\\Documents\\DeskFlow\\DeviceTools\\PhoneMonitor\\Google Pixel 9\\2026-11-25-very-long-session-folder',
          response:{submissionId:'audit',status:'creating_bug',phaseStartedAt:new Date(now-900000).toISOString(),product:{name:'NEEWER Studio'}}}}))
      },{longTitle:fonts.body>=32})
      await page.goto(baseUrl)
      await page.waitForSelector('.device-operation-latest-copy>small')
      await page.waitForFunction(({fonts})=>{
        const root=document.querySelector('.app-shell:not(.dialog-shell)')
        if(!root||root.dataset.themeAccent!=='#DE7622'||document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas'))return false
        const s=getComputedStyle(root)
        return[['app-title',fonts.app],['feature-title',fonts.title],['feature-body',fonts.body],['description',fonts.description]]
          .every(([role,size])=>parseFloat(s.getPropertyValue(`--df-${role}-size`))===size)
      },{fonts:{...fonts,theme}})
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      const card=page.locator('.device-operation-latest')
      const geometry=await card.evaluate(card=>{
        const copy=card.querySelector('.device-operation-latest-copy')
        const parts=[...copy.children].map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return{
          tag:e.tagName,height:r.height,lineHeight:parseFloat(s.lineHeight),top:r.top,bottom:r.bottom,
          scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,overflow:s.overflow,
        }})
        return{height:card.getBoundingClientRect().height,bottom:card.getBoundingClientRect().bottom,
          copyBottom:copy.getBoundingClientRect().bottom,parts}
      })
      for(const p of geometry.parts.filter(p=>p.tag==='P'||p.tag==='SMALL'))assert(p.height>=p.lineHeight-.6,`${key}: clipped ${p.tag}: ${JSON.stringify(p)}`)
      const paragraph=geometry.parts.find(p=>p.tag==='P')
      assert(paragraph.scrollHeight<=paragraph.clientHeight+1,`${key}: important status explanation was clipped`)
      assert(geometry.parts.every(p=>p.bottom<=geometry.copyBottom+.6),`${key}: content escaped its text container`)
      assert(geometry.copyBottom<=geometry.bottom+.6,`${key}: content escaped its card`)
      for(const selector of ['.device-tools-page','.device-operation-list']){
        const target=page.locator(selector)
        assert(await target.evaluate(e=>e.scrollWidth<=e.clientWidth+2),`${key}: horizontal overflow in ${selector}`)
      }
      await page.getByRole('button',{name:'设置',exact:true}).click()
      const controls=await page.locator('.theme-option,.font-setting-control>input').evaluateAll(elements=>elements.filter(e=>e.getClientRects().length).map(e=>{
        const s=getComputedStyle(e);return{tag:e.tagName,height:e.getBoundingClientRect().height,
          needed:parseFloat(s.lineHeight)+parseFloat(s.paddingTop)+parseFloat(s.paddingBottom)+parseFloat(s.borderTopWidth)+parseFloat(s.borderBottomWidth)}
      }))
      for(const control of controls)assert(control.height>=control.needed-.6,`${key}: clipped control ${JSON.stringify(control)}`)
      assert(await page.locator('.main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),`${key}: horizontal settings overflow`)
      if(fonts.body>=32){
        await page.getByRole('button',{name:'提单配置',exact:true}).click()
        if(!await page.locator('.zentao-form').count())await page.getByRole('button',{name:'展开禅道配置',exact:true}).click()
        for(const input of await page.locator('.zentao-input').all())assert(await input.evaluate(e=>e.clientHeight>=parseFloat(getComputedStyle(e).fontSize)),`${key}: clipped account input`)
        await page.getByRole('button',{name:'外观与字体',exact:true}).click()
      }
      if(key==='normal-separate-dark-960-14-25-12-10'){
        for(const [body,description] of [[20,18],[48,48],[16,14],[12,10]]){
          await page.getByRole('button',{name:'设置',exact:true}).click()
          for(const [label,value] of [['功能正文',body],['描述文本',description]]){
            await page.locator('.font-setting-row').filter({has:page.getByText(label,{exact:true})}).locator('input[type=number]').fill(String(value))
          }
          await page.getByRole('button',{name:'手机工具',exact:true}).click()
          await page.waitForFunction(body=>parseFloat(getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--df-feature-body-size'))===body,body)
          assert(await page.locator('.device-operation-latest-copy>p').evaluate(e=>e.getBoundingClientRect().height>=parseFloat(getComputedStyle(e).lineHeight)-.6),`${key}: live font change clipped a status line`)
        }
      }
      if(fonts.body===16||fonts.body===48&&fonts.description===48){
        await page.getByRole('button',{name:'手机工具',exact:true}).click()
        await card.scrollIntoViewIfNeeded()
        await page.screenshot({path:`${output}/${key}.png`})
      }
      if(separate&&theme==='dark'&&(fonts.body===16||fonts.body===48&&fonts.description===48)){
        await page.getByRole('button',{name:'手机工具',exact:true}).click()
        await page.locator('.device-operation-log-button').click()
        const logHeading=page.locator('.device-log-record-dialog .device-log-record-heading')
        await logHeading.waitFor()
        assert(await logHeading.evaluate(e=>e.scrollHeight<=e.clientHeight+1),`${key}: clipped log dialog title`)
        assert(await logHeading.evaluate(e=>e.scrollWidth<=e.clientWidth+1),`${key}: overflowing log dialog title`)
        await page.getByRole('button',{name:'关闭日志记录',exact:true}).click()
        await page.getByRole('button',{name:'设置',exact:true}).click()
        await page.getByRole('button',{name:'系统设置',exact:true}).click()
        await page.getByRole('button',{name:'检测环境',exact:true}).click()
        const environmentHeading=page.locator('.environment-dialog>header')
        await environmentHeading.waitFor()
        assert(await environmentHeading.evaluate(e=>e.scrollHeight<=e.clientHeight+1),`${key}: clipped environment dialog title`)
        await page.locator('.environment-dialog>header>button').click()
        await page.goto(baseUrl+'/?dialog=clipboard')
        await page.waitForSelector('.clipboard-search')
        assert(await page.locator('.clipboard-search').evaluate(e=>e.scrollHeight<=e.clientHeight+1),`${key}: clipped clipboard search`)
        await page.goto(baseUrl+'/?dialog=screenshot')
        await page.waitForFunction(()=>typeof window.openScreenshot==='function')
        await page.evaluate(()=>{
          const canvas=document.createElement('canvas');canvas.width=960;canvas.height=979
          const context=canvas.getContext('2d');context.fillStyle='#365278';context.fillRect(0,0,960,979)
          window.openScreenshot(canvas.toDataURL('image/png'),'font-layout-fixture')
        })
        await page.waitForSelector('.screenshot-overlay canvas')
        await page.waitForFunction(fonts=>{
          const root=document.querySelector('.screenshot-overlay')
          return root&&parseFloat(getComputedStyle(root).getPropertyValue('--df-feature-body-size'))===fonts.body
        },fonts)
        await page.mouse.move(width*.55,110);await page.mouse.down()
        await page.mouse.move(width*.85,240,{steps:5});await page.mouse.up()
        const toolbar=page.locator('.screenshot-toolbar-stack')
        await toolbar.waitFor()
        const box=await toolbar.boundingBox()
        assert(box.x>=-1&&box.x+box.width<=width+1,`${key}: screenshot toolbar outside horizontal viewport: ${JSON.stringify(box)}`)
        assert(box.y>=-1&&box.y+box.height<=(width===720?520:979)+1,`${key}: screenshot toolbar outside vertical viewport: ${JSON.stringify(box)}`)
        const quickSubmit=page.getByRole('button',{name:'一键提单',exact:true})
        await quickSubmit.scrollIntoViewIfNeeded()
        const before=await quickSubmit.boundingBox()
        await quickSubmit.hover()
        await page.waitForTimeout(200)
        const after=await quickSubmit.boundingBox()
        assert(Math.abs(before.x-after.x)<1&&Math.abs(before.y-after.y)<1,`${key}: screenshot action moved on hover`)
        await page.getByTitle('文字标注',{exact:true}).click()
        await page.waitForTimeout(200)
        const expanded=await toolbar.boundingBox()
        assert(expanded.x>=-1&&expanded.x+expanded.width<=width+1&&expanded.y>=-1&&expanded.y+expanded.height<=(width===720?520:979)+1,`${key}: expanded annotation toolbar escaped viewport`)
        await page.screenshot({path:`${output}/screenshot-${key}.png`})
      }
      results.push({key,fonts,cardHeight:geometry.height,passed:true})
    }catch(error){
      await page.screenshot({path:`${output}/FAILED-${key}.png`}).catch(()=>{})
      await writeFile(`${output}/FAILED-${key}.json`,JSON.stringify(await page.locator('.main').evaluate(main=>{
        const bounds=main.getBoundingClientRect()
        return{main:{clientWidth:main.clientWidth,scrollWidth:main.scrollWidth,offsetWidth:main.offsetWidth,scrollLeft:main.scrollLeft,bounds:bounds.toJSON()},overflows:[...main.querySelectorAll('*')].filter(e=>e.getClientRects().length&&(e.scrollWidth>e.clientWidth+2||e.getBoundingClientRect().right>bounds.right+2)).map(e=>({tag:e.tagName,class:e.className,text:e.textContent.slice(0,70),clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right,mainRight:bounds.right}))}
      }).catch(()=>[]),null,2))
      throw error
    }finally{await context.close()}
  }
  assert(results.length>0,'No font/layout cases matched DESKFLOW_FONT_CASE')
  await writeFile(`${output}/results.json`,JSON.stringify(results,null,2))
  console.log(`PASS: ${results.length} font/layout combinations, complete status lines, auto-height cards and text controls, both themes, device modes and legacy display configurations, 960/720px windows; log/environment/clipboard dialogs and screenshot toolbar bounds/hover/annotation expansion`)
}finally{await browser.close()}

import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5188'
const output='artifacts/settings-appearance'
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
await mkdir(output,{recursive:true})

try {
  for(const id of ['classic','coast'])for(const tone of ['dark','light'])for(const width of [1200,720]) {
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'})
    const page=await context.newPage(),errors=[],saves=[],saved={}
    page.on('pageerror',error=>errors.push(error.message))
    await page.exposeFunction('recordSettingsSave',patch=>{saves.push(patch);Object.assign(saved,patch)})
    await context.addInitScript(()=>{
      localStorage.setItem('deskflow.main-view.v1',JSON.stringify({tab:'settings',settingsSection:'appearance'}))
      document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('native-host'))
    })
    await context.route('**/src/platform/browserMock.ts*',async route=>{
      const response=await route.fetch()
      let source=await response.text()
      const config={theme:tone,scene_theme:id==='classic'?'none':id,font_app_title_bold:false,font_feature_title_bold:false,font_feature_body_bold:true,font_description_bold:true,...saved}
      assert.match(source,/let config = \{\s*\.\.\.initialConfig\s*\}/)
      source=source.replace(/let config = \{\s*\.\.\.initialConfig\s*\}/,`let config = {...initialConfig,...${JSON.stringify(config)}}`)
      source=source.replace('async save_config(patch) {','async save_config(patch) { await window.recordSettingsSave(patch); Object.assign(window.__settingsSaved ??= {},patch);')
      await route.fulfill({response,body:source})
    })
    try {
      await page.goto(base)
      await page.locator('.device-select-trigger').waitFor()
      await page.getByRole('button',{name:'设置',exact:true}).click()
      const appearance=page.locator('[data-scene-key="settings-appearance"]'),fonts=page.locator('[data-scene-key="settings-fonts"]')
      await fonts.waitFor()
      assert.equal(await fonts.locator('input[type=checkbox]').count(),0)
      assert.equal(await page.getByText('毛玻璃透明度',{exact:true}).count(),0)
      assert.equal(await page.getByText('剪贴板历史栏宽度',{exact:true}).count(),0)
      assert.equal(await page.getByText('截图历史栏高度',{exact:true}).count(),0)
      assert.equal(await appearance.getByRole('group',{name:'界面风格',exact:true}).count(),1)
      const modeBox=await appearance.getByRole('group',{name:'主题',exact:true}).boundingBox()
      const themeBox=await appearance.getByRole('group',{name:'界面风格',exact:true}).boundingBox()
      assert(themeBox.y>modeBox.y+modeBox.height,'interface styles follow light/dark mode')

      for(const [label,key,role] of [
        ['应用标题','font_app_title_size','app-title'],['功能标题','font_feature_title_size','feature-title'],
        ['功能正文','font_feature_body_size','feature-body'],['描述文本','font_description_size','description'],
      ]) {
        const field=page.getByRole('spinbutton',{name:label+'字号',exact:true})
        await field.fill('')
        const before=saves.filter(p=>key in p).length
        await field.pressSequentially('2')
        assert.equal(await field.inputValue(),'2','partial numbers remain editable')
        await field.pressSequentially('0')
        assert.equal(await field.inputValue(),'20')
        assert.equal(saves.filter(p=>key in p).length,before,'typing does not save partial numbers')
        await field.press('Enter')
        await page.waitForFunction(({key,role})=>getComputedStyle(document.documentElement).getPropertyValue('--df-'+role+'-size').trim()==='20px',{key,role})
        await page.waitForFunction(key=>window.__settingsSaved?.[key]===20,key)
        assert.equal(saves.filter(p=>key in p).length,before+1,'Enter saves exactly once')
      }

      const field=page.getByRole('spinbutton',{name:'功能正文字号',exact:true})
      for(const [draft,expected] of [['2','8'],['200','48'],['20.4','20']]) {
        await field.fill(draft);assert.equal(await field.inputValue(),draft)
        await field.press('Tab')
        assert.equal(await field.inputValue(),expected)
        await page.waitForFunction(expected=>getComputedStyle(document.documentElement).getPropertyValue('--df-feature-body-size').trim()===expected+'px',expected)
        await page.waitForFunction(expected=>window.__settingsSaved?.font_feature_body_size===Number(expected),expected)
      }
      let before=saves.length
      await field.fill('');await field.press('Tab');assert.equal(await field.inputValue(),'20')
      await field.fill('35');await field.press('Escape');assert.equal(await field.inputValue(),'20')
      assert.equal(saves.length,before,'empty values and Escape restore the saved size')
      const weights=await page.evaluate(()=>Object.fromEntries(['app-title','feature-title','feature-body','description'].map(role=>[role,getComputedStyle(document.documentElement).getPropertyValue('--df-'+role+'-weight').trim()])))
      assert.deepEqual(weights,{'app-title':'700','feature-title':'700','feature-body':'400',description:'400'})

      await page.reload()
      await page.locator('.device-select-trigger').waitFor()
      await page.getByRole('button',{name:'设置',exact:true}).click()
      await fonts.waitFor()
      assert.equal(await field.inputValue(),'20','saved font size is restored after reload')
      const fontBounds=await fonts.boundingBox(),appearanceBounds=await appearance.boundingBox()
      const added=await appearance.locator('.scene-theme-options').evaluate(container=>{
        const first=container.querySelector('button')
        for(let i=0;i<18;i++){const clone=first.cloneNode(true);clone.setAttribute('data-test-theme','true');clone.lastChild.textContent='新增主题 '+(i+1);container.appendChild(clone)}
        return container.children.length
      })
      assert(added>18)
      const grown=await appearance.boundingBox(),after=await fonts.boundingBox()
      assert(grown.height>appearanceBounds.height,'additional themes expand the appearance card')
      if(Math.abs(fontBounds.y-appearanceBounds.y)<2) {
        assert(Math.abs(after.y-fontBounds.y)<2&&Math.abs(after.x-fontBounds.x)<2&&Math.abs(after.width-fontBounds.width)<2,'font card stays in its own column')
      } else assert(after.y>=grown.y+grown.height,'narrow layout keeps both cards reachable')
      assert(await page.locator('.main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),'settings have no horizontal overflow')
      await page.locator('.scene-theme-options [data-test-theme]').evaluateAll(elements=>elements.forEach(e=>e.remove()))
      await page.screenshot({path:`${output}/${id}-${tone}-${width}.png`})

      // Keep independent roots on the same four font roles after removing bold preferences.
      for(const dialog of ['clipboard','submission-records','monitor-report','screenshot']) {
        await page.goto(base+'/?dialog='+dialog+'&dialogId=appearance-test')
        await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--df-feature-body-size').trim()==='20px')
        assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--df-feature-body-weight').trim()),'400')
      }
      assert.deepEqual(errors,[])
      results.push({id,tone,width,passed:true})
    } catch(error) {
      await page.screenshot({path:`${output}/FAILED-${id}-${tone}-${width}.png`}).catch(()=>{})
      throw error
    } finally {await context.close()}
  }
  await writeFile(output+'/results.json',JSON.stringify(results,null,2))
  console.log('PASS settings appearance: '+results.length+' theme/mode/width combinations; sequential typing, deferred saves, bounds, cancellation, legacy bold, theme growth and independent roots')
} finally {await browser.close()}

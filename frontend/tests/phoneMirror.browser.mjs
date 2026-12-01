import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  for (const [theme,accent] of [['dark','#F596AA'],['light','#813C85']]) {
    const page=await browser.newPage({viewport:{width:1100,height:900}})
    await page.addInitScript(()=>{
      const listeners=new Set()
      window.chrome=window.chrome||{}
      window.chrome.webview={postMessage(){},addEventListener(t,f){listeners.add(f)},removeEventListener(t,f){listeners.delete(f)}}
      window.__emit=data=>{for(const f of listeners)f({data})}
      window.__calls=[];window.__offline=false;window.__discoveryDelay=0
    })
    await page.route('https://fonts.googleapis.com/**',route=>route.abort())
    await page.route('**/src/platform/browserMock.ts*',async route=>{
      const response=await route.fetch()
      let body=await response.text()
      body=body.replace('const initialConfig = {','const initialConfig = {platform:"macos",')
      body=body.replace(/theme:\s*"dark"/,`theme:${JSON.stringify(theme)}`).replace(/theme_accent:\s*"#[^"]+"/,`theme_accent:${JSON.stringify(accent)}`)
      body=body.replace('async get_config()',`async get_connected_devices(serial) {
        const wait=window.__discoveryDelay; await delay(wait);
        return {ok:true,devices:[devices[0],...window.__offline?[]:[{serial:'TEST-IPHONE',state:'device',platform:'ios',model:'Test iPhone',manufacturer:'Apple',resolution:'1170 x 2532'}]]};
      },
      async start_ios_screen_mirror(serial,mode,generation) {window.__calls.push(['start',serial,mode,generation]);return {ok:false,active:false,ready:false,serial,backend:mode==='wda'?'ios-wda':'ios-native-window',error:mode==='wda'?'WDA 测试连接失败':'未找到 iPhone 镜像窗口'}},
      async reconnect_ios_screen_mirror(serial,mode,generation) {window.__calls.push(['retry',serial,mode,generation]);return {ok:false,active:false,ready:false,serial,backend:'ios-wda',error:'WDA 重试连接失败'}},
      async stop_ios_screen_mirror(...args) {window.__calls.push(['stop',...args]);return {ok:true}},
      async get_config()`)
      await route.fulfill({response,body})
    })
    await page.goto(process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5173')
    const select=async name=>{await page.getByRole('button',{name:'选择设备',exact:true}).click();await page.getByRole('option',{name:new RegExp(name)}).click()}
    await page.getByRole('button',{name:'选择设备',exact:true}).waitFor()
    await select('Test iPhone')
    await page.waitForFunction(()=>window.__calls.some(c=>c[0]==='start'&&c[2]==='wda'))
    assert.equal(await page.getByRole('button',{name:'独立控制模式',exact:true}).getAttribute('aria-pressed'),'true')
    await page.locator('.device-screen-placeholder').filter({hasText:'WDA 测试连接失败'}).waitFor()
    await page.getByRole('button',{name:'重试连接',exact:true}).click()
    await page.waitForFunction(()=>window.__calls.some(c=>c[0]==='retry'))
    await page.locator('.device-screen-placeholder').filter({hasText:'WDA 重试连接失败'}).waitFor()
    // Leaving after retry must stop the retry generation, not the original start.
    await select('Pixel')
    await page.waitForFunction(()=>window.__calls.some(c=>c[0]==='stop'&&c[3]===window.__calls.find(c=>c[0]==='retry')[3]))
    await select('Test iPhone')
    await page.getByRole('button',{name:'原生镜像模式',exact:true}).click()
    await page.locator('.device-screen-placeholder').filter({hasText:'原生镜像暂不可用'}).waitFor()
    // Slow discovery from the previous selection must not revert the latest selection.
    await page.evaluate(()=>window.__discoveryDelay=650)
    await select('Pixel');await select('Test iPhone')
    await page.waitForTimeout(1500)
    assert.match(await page.locator('.device-select-trigger').innerText(),/Test iPhone/)
    assert.equal(await page.getByRole('button',{name:'独立控制模式',exact:true}).getAttribute('aria-pressed'),'true')
    await page.evaluate(()=>{window.__offline=true;window.__discoveryDelay=0;window.__emit({kind:'macos-android-connections-changed'})})
    await page.locator('.device-screen-placeholder').filter({hasText:'USB 连接已断开'}).waitFor()
    assert.match(await page.locator('.device-select-trigger').innerText(),/Test iPhone/)
    await page.evaluate(()=>window.__offline=false)
    await page.getByRole('button',{name:'重试连接',exact:true}).click()
    await page.waitForFunction(()=>document.querySelector('.device-select-trigger')?.textContent.includes('已连接'))
    console.log(`PASS ${theme}: default WDA, retry/stop generation, native error, rapid switch, USB recovery`)
    await page.close()
  }
} finally {await browser.close()}

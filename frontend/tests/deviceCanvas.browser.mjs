import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  for (const theme of ['dark','light']) {
    const page=await browser.newPage({viewport:{width:1120,height:800}})
    await page.addInitScript(()=>{
      const listeners=new Set()
      window.chrome=window.chrome||{}
      window.chrome.webview={postMessage(){},addEventListener(type,listener){listeners.add(listener)},removeEventListener(type,listener){listeners.delete(listener)}}
      window.__calls=[]
      window.__emit=message=>{for(const listener of listeners)listener({data:message})}
      window.__frames=()=>{
        const source=document.createElement('canvas');source.width=60;source.height=120
        const painter=source.getContext('2d')
        for(const [serial,color] of [['TEST-A','#ff0000'],['TEST-B','#0000ff']]){
          painter.fillStyle=color;painter.fillRect(0,0,60,120)
          window.__emit({kind:'device-screen-image',serial,backend:'ios-wda',session_id:`session-${serial}`,
            data:source.toDataURL('image/jpeg').split(',')[1],received_at_ms:Date.now()})
        }
      }
    })
    await page.route('https://fonts.googleapis.com/**',route=>route.abort())
    await page.route('**/src/platform/browserMock.ts*',async route=>{
      const response=await route.fetch()
      let body=await response.text()
      body=body.replace('const initialConfig = {','const initialConfig = {platform:"macos",')
      body=body.replace(/theme:\s*"dark"/,`theme:${JSON.stringify(theme)}`)
        .replace(/theme_accent:\s*"[^"]+"/,`theme_accent:${JSON.stringify(theme==='dark'?'#F596AA':'#813C85')}`)
        .replace('async get_config()',`async get_connected_devices(){return {ok:true,devices:[{serial:'TEST-A',platform:'ios',state:'device',model:'左侧样机'},{serial:'TEST-B',platform:'ios',state:'device',model:'右侧样机'}]}},
          async subscribe_canvas_device(serial,platform){window.__calls.push(['subscribe',serial,platform]);return {ok:true,ready:true,input_ready:true,serial,session_id:'session-'+serial}},
          async unsubscribe_canvas_device(serial){window.__calls.push(['release',serial]);return {ok:true}},
          async canvas_screen_control(serial,platform,payload){window.__calls.push(['control',serial,platform,payload]);return {ok:true}},
          async stage_canvas_logs(devices){window.__calls.push(['logs',devices]);return {ok:true,items:devices.map((_,index)=>({path:'/virtual/'+index+'.txt',name:index+'.txt'}))}},
          async stage_submission_image(data,name){window.__calls.push(['image',data,name]);return {ok:true,item:{path:'/virtual/'+name,name,preview_data:data,width:120,height:184,size:200,role:'defect_screenshot'}}},
          async open_webview_dialog(kind,context){window.__calls.push(['dialog',kind,context]);return {ok:true}},
          async get_config()`)
      await route.fulfill({response,body})
    })
    await page.goto(process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5173')
    await page.getByRole('button',{name:'Canvas',exact:true}).click()
    await page.waitForFunction(()=>window.__calls.filter(call=>call[0]==='subscribe').length===2)
    await page.evaluate(()=>window.__frames())
    const cards=page.locator('.canvas-device')
    await cards.nth(0).locator('canvas').waitFor()
    await page.waitForFunction(()=>[...document.querySelectorAll('.canvas-device canvas')].every(canvas=>canvas.width===60))
    const left=await cards.nth(0).boundingBox(), right=await cards.nth(1).boundingBox()
    assert.ok(left&&right&&Math.abs(left.width-right.width)<=1&&left.height===right.height)
    await cards.nth(1).locator('canvas').click()
    assert.deepEqual(await page.evaluate(()=>window.__calls.filter(call=>call[0]==='control').map(call=>call[1])),['TEST-B','TEST-B'])
    await cards.nth(1).getByRole('button',{name:'右侧样机',exact:true}).press('Alt+Home')
    await page.waitForFunction(()=>document.querySelector('.canvas-device')?.getAttribute('data-canvas-device')==='ios:TEST-B')
    assert.equal(await page.evaluate(()=>window.__calls.filter(call=>call[0]==='subscribe').length),2)
    await page.evaluate(()=>window.__frames())
    assert.equal(await page.getByRole('button',{name:'AI 一键提单',exact:true}).count(),1)
    await page.getByRole('button',{name:'AI 一键提单',exact:true}).click()
    await page.waitForFunction(()=>window.__calls.some(call=>call[0]==='dialog'&&call[1]==='monitor-report'))
    const staged=await page.evaluate(async()=>{
      const image=new Image();image.src=window.__calls.find(call=>call[0]==='image')[1];await image.decode()
      const preview=document.createElement('canvas');preview.width=image.width;preview.height=image.height
      const painter=preview.getContext('2d');painter.drawImage(image,0,0)
      const receipt=window.__calls.find(call=>call[0]==='dialog')[2]
      return {left:[...painter.getImageData(30,100,1,1).data],right:[...painter.getImageData(90,100,1,1).data],
        order:window.__calls.find(call=>call[0]==='logs')[1].map(device=>device.serial),images:receipt.supplemental_images.length,logs:receipt.session.canvas_log_paths.length}
    })
    assert.ok(staged.left[2]>240&&staged.right[0]>240)
    assert.deepEqual(staged.order,['TEST-B','TEST-A'])
    assert.equal(staged.images,1)
    assert.equal(staged.logs,2)
    await cards.nth(0).hover()
    await cards.nth(0).getByRole('button',{name:'暂停投屏'}).click()
    await cards.nth(0).getByRole('button',{name:'恢复投屏'}).waitFor()
    await cards.nth(0).getByRole('button',{name:'关闭投屏'}).click()
    await page.waitForFunction(()=>window.__calls.some(call=>call[0]==='release'&&call[1]==='TEST-B'))
    assert.equal(await cards.count(),1)
    await page.setViewportSize({width:760,height:540})
    assert.equal(await page.evaluate(()=>document.querySelector('.canvas-viewport').scrollWidth<=document.querySelector('.canvas-viewport').clientWidth),true)
    await page.close()
  }
  console.log('PASS Canvas dual capture, device isolation, ordering, release and light/dark layout')
} finally {await browser.close()}

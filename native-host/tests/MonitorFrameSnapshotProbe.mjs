// Run after the frontend build. Exercises the real <video>/canvas pipeline in an
// isolated headless Edge profile, with generated media and an intercepted API.
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:http'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const temporary=await mkdtemp(join(tmpdir(),'deskflow-frame-snapshot-'))
const frontend=join(root,'frontend/dist')
const edge=process.env.DESKFLOW_TEST_BROWSER||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const defaultConfig=JSON.parse(await readFile(join(root,'config.json'),'utf8'))
const evidence=join(root,'.runtime/actual-result-images')
await mkdir(evidence,{recursive:true})
let browser,socket,server,evaluate
const requests=[],networkErrors=[]
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
try{
  for(const [name,filter] of [['first',"testsrc2=size=720x1600:rate=10:duration=4,select='eq(n,0)+eq(n,7)+eq(n,21)+eq(n,39)'"],['second','color=c=purple:size=1600x720:rate=10:duration=4']]){
    const generated=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',filter,
      '-fps_mode','vfr','-c:v','libx264','-preset','ultrafast','-crf','30','-pix_fmt','yuv420p',join(temporary,`${name}.mp4`)],{windowsHide:true,encoding:'utf8'})
    assert.equal(generated.status,0,generated.stderr||generated.error?.message)
  }
  server=createServer(async(request,response)=>{
    requests.push({url:request.url,range:request.headers.range})
    try{
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
      const media=/^\/(first|second)\.mp4$/.test(pathname)
      const file=media?join(temporary,pathname.slice(1)):resolve(frontend,`.${pathname==='/'?'/index.html':pathname}`)
      if(!media&&!file.startsWith(frontend+sep)){response.writeHead(403).end();return}
      const content=await readFile(file)
      const type=media?'video/mp4':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'
      const headers={'Content-Type':type,'Access-Control-Allow-Origin':'*','Accept-Ranges':'bytes'}
      const range=request.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
      if(range){
        const start=Number(range[1]),end=range[2]?Number(range[2]):content.length-1
        response.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${content.length}`,'Content-Length':end-start+1})
        response.end(content.subarray(start,end+1))
      }else{response.writeHead(200,{...headers,'Content-Length':content.length});response.end(content)}
    }catch{response.writeHead(404).end()}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const port=server.address().port
  browser=spawn(edge,['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
    `--user-data-dir=${join(temporary,'profile')}`,'about:blank'],{windowsHide:true,stdio:'ignore'})
  let debugPort
  for(let attempt=0;attempt<100;attempt++){
    try{debugPort=Number((await readFile(join(temporary,'profile/DevToolsActivePort'),'utf8')).split('\n')[0]);break}catch{}
    await delay(100)
  }
  assert.ok(debugPort,'Headless browser did not start')
  const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  const target=targets.find(item=>item.type==='page')
  socket=new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let sequence=0
  const pending=new Map()
  const exceptions=[]
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data)
    if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails)
    if(message.method==='Network.loadingFailed')networkErrors.push(message.params)
    const task=pending.get(message.id)
    if(!task)return
    pending.delete(message.id)
    clearTimeout(task.timer)
    message.error?task.reject(new Error(message.error.message)):task.resolve(message.result)
  })
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Timed out: ${method}`))},15000)
    pending.set(id,{resolve,reject,timer})
    socket.send(JSON.stringify({id,method,params}))
  })
  evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text)
    return result.result.value
  }
  const waitFor=async(expression,message)=>{
    for(let attempt=0;attempt<400;attempt++){
      if(await evaluate(expression))return
      await delay(50)
    }
    throw new Error(message)
  }
  const setup=`(()=>{
    ${process.argv.includes('--without-frame-callback')?"HTMLVideoElement.prototype.requestVideoFrameCallback=undefined;HTMLVideoElement.prototype.cancelVideoFrameCallback=undefined;":''}
    window.__encodes={dataUrl:0,blob:0};window.__submissions=[];window.__frameCanvases=[];window.__dialogMessages=[];window.__dialogLifecycle=[];
    window.__viewedFrames=[];window.__viewedImages=[];window.__imageChoices=[];window.__stagedImages=[];
    window.chrome={webview:{postMessage:message=>window.__dialogMessages.push({message,hasContent:!!document.querySelector('.monitor-dialog-window'),configReady:!!window.__configReady}),addEventListener:()=>{},removeEventListener:()=>{}}};
    const originalDataUrl=HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL=function(...args){window.__encodes.dataUrl++;return originalDataUrl.apply(this,args)};
    const originalBlob=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(...args){window.__encodes.blob++;return originalBlob.apply(this,args)};
    const originalDraw=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(source,...args){if(source instanceof HTMLVideoElement)window.__frameCanvases.push(this.canvas);return originalDraw.call(this,source,...args)};
    window.__setRange=value=>{const input=document.querySelector('.monitor-timeline-field input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(value));input.dispatchEvent(new Event('input',{bubbles:true}))};
    window.__fingerprint=()=>{const canvas=document.querySelector('.monitor-defect-frame canvas');if(!canvas)return null;const bytes=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let hash=0;for(let i=0;i<bytes.length;i++)hash=(hash*31+bytes[i])>>>0;return {second:Number(canvas.dataset.frameSecond),key:canvas.dataset.frameKey,hash,width:canvas.width,height:canvas.height}};
    const methods={
      get_config:async()=>{await new Promise(resolve=>setTimeout(resolve,160));window.__configReady=true;return {...${JSON.stringify(defaultConfig)},...JSON.parse(localStorage.getItem('frame-test-config')||'{}')}},get_update_state:async()=>({status:'idle'}),get_clipboard_history:async()=>[],
      check_zentao_session:async()=>({configured:false}),get_screenshot_history:async()=>[],
      get_webview_dialog_context:async()=>({ok:true,analysis_record_id:'snapshot-test',defect_second:1,include_defect_frame:localStorage.getItem('frame-test-excluded')!=='true',
        session:{session_id:'snapshot-test',session_path:'snapshot-test',duration_seconds:8,preview_segments:[
          {url:'http://localhost:${port}/first.mp4',start_second:0,duration_seconds:4},
          {url:'http://localhost:${port}/second.mp4',start_second:4,duration_seconds:4}]}}),
      open_monitor_frame:async(...args)=>{window.__viewedFrames.push(args);return {ok:true}},
      choose_submission_images:async()=>({ok:true,items:window.__imageChoices.shift()||[]}),
      stage_submission_image:async(data,name)=>{window.__stagedImages.push([data,name]);return {ok:true,item:{path:'pasted/'+name,name,size:100,width:1,height:1,preview_data:data}}},
      open_submission_image:async path=>{window.__viewedImages.push(path);return {ok:true}},
      submit_android_log_record_ai_analysis:async(...args)=>{window.__submissions.push(args);return {ok:false,message:'Submission intercepted by test'}},
      hide_webview_dialog:async()=>{window.__dialogLifecycle.push({action:'hide-request',hasContent:!!document.querySelector('.monitor-dialog-window')});await new Promise(resolve=>window.__resolveHide=resolve);window.__dialogLifecycle.push({action:'hidden',hasContent:!!document.querySelector('.monitor-dialog-window')});return {ok:true}},
      close_webview_dialog:async()=>{window.__dialogLifecycle.push({action:'closed'});return {ok:true}},save_config:async patch=>{const config={...${JSON.stringify(defaultConfig)},...JSON.parse(localStorage.getItem('frame-test-config')||'{}'),...patch};localStorage.setItem('frame-test-config',JSON.stringify(config));return config},
      get_android_log_records:async()=>({ok:true,records:[]}),get_android_device_tool_state:async()=>null,
    };
    window.deskflowNative={api:methods};
  })()`
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Page.addScriptToEvaluateOnNewDocument',{source:setup})
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:960,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/index.html?dialog=monitor-report&dialogId=snapshot-test`})
  await waitFor(`window.__fingerprint?.()?.second===1`,'Initial actual-result snapshot did not appear')
  await waitFor(`window.__dialogMessages.some(item=>item.message.kind==='webview-dialog-ready')`,'Dialog readiness handshake missing')
  assert.equal(await evaluate(`window.__dialogMessages.filter(item=>item.message.kind==='webview-dialog-ready').every(item=>item.hasContent&&item.configReady)`),true,'Dialog was revealed before its DOM and theme were ready')
  const previewGeometry=()=>evaluate(`(()=>{const stage=document.querySelector('.monitor-preview-stage'),video=stage.querySelector('video');return {stage:stage.getBoundingClientRect().toJSON(),video:video.getBoundingClientRect().toJSON(),fit:getComputedStyle(video).objectFit,width:video.videoWidth,height:video.videoHeight}})()`)
  const portraitGeometry=await previewGeometry()
  assert.equal(portraitGeometry.fit,'contain')
  assert.deepEqual([portraitGeometry.width,portraitGeometry.height],[720,1600])
  const initial=await evaluate('window.__fingerprint()')
  assert.ok(initial.width<720&&initial.height<=176,'Thumbnail must be downscaled')
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:0})
  assert.equal(await evaluate('window.__frameCanvases.length'),1,'Dragging must not copy full-resolution frames')
  const range=await evaluate(`(()=>{const r=document.querySelector('.monitor-timeline-field input').getBoundingClientRect();return {x:r.left+r.width/8,y:r.top+r.height/2}})()`)
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:range.x,y:range.y,button:'left',clickCount:1})
  await evaluate(`(async()=>{for(const second of [1.4,6.2,.6,5.2]){window.__setRange(second);await new Promise(resolve=>setTimeout(resolve,45))}})()`)
  await waitFor(`(()=>{const v=document.querySelector('.monitor-preview-stage video');return v?.currentSrc.endsWith('/second.mp4')&&!v.seeking&&Math.abs(v.currentTime-1.2)<.05})()`,'Preview did not follow the drag across video segments')
  assert.deepEqual(await evaluate('window.__fingerprint()'),initial,'Actual result changed before pointer release')
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:0})
  assert.equal(await evaluate('window.__frameCanvases.length'),1,'Dragging copied full-resolution frames')
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:range.x,y:range.y,button:'left',clickCount:1})
  await waitFor(`window.__fingerprint()?.second===5.2`,'Actual result did not update after pointer release')
  const landscapeGeometry=await previewGeometry()
  assert.deepEqual([landscapeGeometry.width,landscapeGeometry.height],[1600,720])
  assert.equal(landscapeGeometry.fit,'contain')
  for(const field of ['x','y','width','height'])assert.ok(Math.abs(landscapeGeometry.stage[field]-portraitGeometry.stage[field])<1,`Rotation changed the preview container ${field}`)
  for(const field of ['width','height'])assert.ok(Math.abs(landscapeGeometry.video[field]-landscapeGeometry.stage[field])<1,`Video box escaped its stage ${field}`)
  const final=await evaluate('window.__fingerprint()')
  await writeFile(join(evidence,'landscape-preview.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  assert.notEqual(final.hash,initial.hash,'Actual result must reflect the new video segment')
  await evaluate(`document.querySelector('[aria-label="预览缺陷节点实际结果"]').click()`)
  await waitFor('window.__viewedFrames.length===1','Actual result did not open in the system image viewer')
  assert.deepEqual(await evaluate(`(async()=>{const bitmap=await createImageBitmap(await(await fetch(window.__viewedFrames[0][0])).blob());const size=[bitmap.width,bitmap.height];bitmap.close();return size})()`),[1600,720])
  assert.equal(await evaluate('window.__viewedFrames[0][1]'),5.2)
  assert.equal(await evaluate(`!!document.querySelector('.submission-image-preview-backdrop')`),false,'An internal image preview was opened')
  assert.equal(await evaluate(`document.querySelector('.monitor-defect-frame>span')`),null,'The node-frame badge is still visible')
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:1})
  await evaluate(`document.querySelector('[aria-label="预览缺陷节点实际结果"]').click()`)
  await waitFor('window.__viewedFrames.length===2','Repeated system viewer call was not sent')
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:1},'Reopening the same snapshot must reuse the encoded PNG')
  await evaluate('window.__setRange(2.3)')
  await waitFor(`window.__fingerprint()?.second===2.3`,'Variable-frame-rate snapshot did not settle')
  await evaluate(`document.querySelector('[aria-label="预览缺陷节点实际结果"]').click()`)
  await waitFor('window.__viewedFrames.length===3','Variable-frame-rate snapshot did not open in the system viewer')
  const frameDifference=await evaluate(`(async()=>{const bitmap=await createImageBitmap(await(await fetch(window.__viewedFrames[2][0])).blob());const actual=document.createElement('canvas');actual.width=bitmap.width;actual.height=bitmap.height;actual.getContext('2d').drawImage(bitmap,0,0);bitmap.close();const video=document.querySelector('.monitor-preview-stage video');const expected=document.createElement('canvas');expected.width=video.videoWidth;expected.height=video.videoHeight;expected.getContext('2d').drawImage(video,0,0);const a=actual.getContext('2d').getImageData(0,0,actual.width,actual.height).data;const b=expected.getContext('2d').getImageData(0,0,expected.width,expected.height).data;window.__expectedPixels=a;let difference=0;for(let i=0;i<a.length;i++)difference+=Math.abs(a[i]-b[i]);actual.width=0;expected.width=0;return difference/a.length})()`)
  assert.ok(frameDifference<2,`Actual-result pixels differ from the displayed video: ${frameDifference}`)
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:2})
  for(const [role,path] of [['预期','expected.png'],['实际','actual.jpg']]){
    await evaluate(`window.__imageChoices.push([{path:${JSON.stringify(path)},name:${JSON.stringify(path)},size:100,width:10,height:10,preview_data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5E0AAAAASUVORK5CYII='}]);document.querySelector('[aria-label="添加${role}结果图片"]').click()`)
    await waitFor(`!!document.querySelector('[aria-label="预览 ${path}"]')`,'Uploaded '+role+' image did not appear')
    await evaluate(`document.querySelector('[aria-label="预览 ${path}"]').click()`)
    await waitFor(`window.__viewedImages.includes(${JSON.stringify(path)})`,'Uploaded '+role+' image did not open in the system viewer')
  }
  assert.deepEqual(await evaluate('window.__viewedImages'),['expected.png','actual.jpg'])
  assert.equal(await evaluate(`!!document.querySelector('.submission-image-preview-backdrop')`),false)
  assert.equal(await evaluate(`!!document.querySelector('.monitor-preview-heading time')`),false,'Preview heading still displays the timeline node')
  for(const [selector,name] of [['[aria-label="实际结果，可粘贴图片"]','actual-paste.png'],['.monitor-ai-supplement','expected-paste.png']]){
    await evaluate(`(async()=>{const bytes=await(await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5E0AAAAASUVORK5CYII=')).blob();const clipboard=new DataTransfer();clipboard.items.add(new File([bytes],${JSON.stringify(name)},{type:'image/png'}));const target=document.querySelector(${JSON.stringify(selector)});target.focus();target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}))})()`)
    await waitFor(`!!document.querySelector('[aria-label="预览 ${name}"]')`,'Pasted image did not appear in its result group')
  }
  assert.equal(await evaluate(`document.querySelector('[aria-label="实际结果，可粘贴图片"]').contains(document.querySelector('[aria-label="预览 actual-paste.png"]'))`),true,'Pasted actual image was classified as expected')
  assert.equal(await evaluate(`document.querySelector('[aria-label="预期结果，可粘贴图片"]').contains(document.querySelector('[aria-label="预览 expected-paste.png"]'))`),true,'Pasting into the description changed its expected-image role')
  await evaluate(`document.querySelector('.monitor-timeline-field input').focus()`)
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35})
  assert.equal((await evaluate('window.__fingerprint()')).second,2.3,'Actual result changed before key release')
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35})
  await waitFor(`window.__fingerprint()?.second===8`,'End-of-video frame did not settle after key release')
  assert.deepEqual(await evaluate('window.__encodes'),{dataUrl:0,blob:2})
  await evaluate('window.__setRange(2.3)')
  await waitFor(`window.__fingerprint()?.second===2.3`,'Returning to a variable-rate frame did not settle')
  await evaluate(`document.querySelector('.monitor-dialog-actions .primary').click()`)
  await waitFor(`typeof window.__resolveHide==='function'`,'Submission did not request native hiding')
  assert.equal(await evaluate(`!!document.querySelector('.monitor-dialog-window')`),true,'Submission cleared its content before native hiding finished')
  assert.equal(await evaluate('window.__submissions.length'),0,'Upload started before native hiding finished')
  await evaluate(`window.__resolveHide()`)
  await waitFor(`window.__submissions.length===1`,'Submission did not export the confirmed frame')
  const pastedAttachments=await evaluate(`window.__submissions[0][8].filter(item=>item.path.startsWith('pasted/')).map(item=>({path:item.path,role:item.role}))`)
  assert.deepEqual(pastedAttachments,[{path:'pasted/actual-paste.png',role:'defect_screenshot'},{path:'pasted/expected-paste.png',role:'expected_screenshot'}],'Pasted image roles were lost during submission')
  const submitted=await evaluate(`(async()=>{const args=window.__submissions[0];const bitmap=await createImageBitmap(await(await fetch(args[9])).blob());const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const bytes=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let difference=0,maxDifference=0;for(let i=0;i<bytes.length;i++){const delta=Math.abs(bytes[i]-window.__expectedPixels[i]);difference+=delta;maxDifference=Math.max(maxDifference,delta)}const result={second:args[2],width:bitmap.width,height:bitmap.height,meanDifference:difference/bytes.length,maxDifference,encodes:window.__encodes,liveCanvases:window.__frameCanvases.filter(c=>c.width>0).length};bitmap.close();return result})()`)
  assert.equal(submitted.second,2.3)
  assert.equal(submitted.meanDifference,0,'Uploaded PNG does not match the full-resolution actual-result snapshot')
  assert.deepEqual([submitted.width,submitted.height],[720,1600],'Submission must preserve source resolution')
  assert.deepEqual(submitted.encodes,{dataUrl:0,blob:3},'Only opening a new snapshot or submitting should encode a PNG')
  await waitFor(`window.__frameCanvases.every(canvas=>canvas.width===0)`,'Snapshot resources were not released after closing')
  assert.deepEqual(await evaluate('window.__dialogLifecycle.map(item=>item.action)'),['hide-request','hidden','closed'])
  for(const theme of ['dark','light'])for(const accent of ['#F596AA','#813C85']){
    await evaluate(`localStorage.setItem('frame-test-config',JSON.stringify({theme:${JSON.stringify(theme)},theme_accent:${JSON.stringify(accent)}}))`)
    await send('Page.reload')
    await waitFor(`window.__fingerprint?.()?.second===1`,'Actual-image fixture did not reopen')
    const submitButton='.monitor-dialog-actions .primary'
    const beforeDeletion=await evaluate(`document.querySelector('.monitor-timeline-field').getBoundingClientRect().top`)
    await evaluate(`document.querySelector('[aria-label="移除当前帧"]').click()`)
    await waitFor(`!window.__fingerprint()&&document.querySelector(${JSON.stringify(submitButton)}).disabled`,'Deleted frame still counted as an actual image')
    assert.ok(await evaluate(`document.querySelector('.monitor-actual-image-required').textContent.includes('请添加至少一张实际结果图片')`))
    const hintLayout=await evaluate(`(()=>{const hint=document.querySelector('.monitor-actual-image-required'),plus=document.querySelector('[aria-label="添加实际结果图片"]');return {inline:hint.parentElement===plus.parentElement,afterPlus:plus.nextElementSibling===hint,hint:hint.getBoundingClientRect().toJSON(),plus:plus.getBoundingClientRect().toJSON(),timeline:document.querySelector('.monitor-timeline-field').getBoundingClientRect().top}})()`)
    assert.ok(hintLayout.inline&&hintLayout.afterPlus,'Required hint must follow + in the image strip')
    assert.ok(Math.abs(hintLayout.timeline-beforeDeletion)<1,'Required hint shifted the timeline below it')
    assert.ok(hintLayout.hint.y>=hintLayout.plus.y&&hintLayout.hint.bottom<=hintLayout.plus.bottom,'Required hint escaped the attachment row')
    const before=await evaluate('window.__frameCanvases.length')
    await evaluate(`window.__setRange(5.2)`)
    await waitFor(`(()=>{const v=document.querySelector('video');return v?.currentSrc.endsWith('second.mp4')&&!v.seeking&&Math.abs(v.currentTime-1.2)<.05})()`,'Preview stopped following timeline after deletion')
    assert.equal(await evaluate('window.__frameCanvases.length'),before,'Seeking recreated the removed actual-image snapshot')
    assert.equal(await evaluate('window.__fingerprint()'),null)
    await evaluate(`document.querySelector('.monitor-preview-stage').click()`)
    await waitFor(`window.__viewedFrames.length===1`,'Viewing the current video frame stopped working after deleting its attachment')
    assert.equal(await evaluate('window.__fingerprint()'),null,'Viewing a frame silently restored its attachment')
    assert.equal(await evaluate('window.__frameCanvases.filter(c=>c.width>0).length'),0,'Temporary viewer frame was retained after deletion')
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(submitButton)}).disabled`),true)
    // Guard remains effective if the disabled button handler is invoked directly.
    await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(submitButton)});b[Object.keys(b).find(k=>k.startsWith('__reactProps$'))].onClick()})()`)
    assert.equal(await evaluate('window.__submissions.length'),0)
    assert.equal(await evaluate('window.__dialogLifecycle.length'),0)
    const typography=await evaluate(`(()=>{const p=document.querySelector('.monitor-actual-image-required');const s=getComputedStyle(p);return {size:s.fontSize,description:s.getPropertyValue('--df-description-size')}})()`)
    assert.equal(parseFloat(typography.size),parseFloat(typography.description))
    await send('Emulation.setDeviceMetricsOverride',{width:720,height:740,deviceScaleFactor:1,mobile:false})
    await evaluate(`document.querySelector('.monitor-actual-image-required').scrollIntoView({block:'center'})`)
    await delay(80)
    await writeFile(join(evidence,`${theme}-${accent.slice(1)}-deleted.png`),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await send('Emulation.setDeviceMetricsOverride',{width:1280,height:960,deviceScaleFactor:1,mobile:false})
    await evaluate(`document.querySelector('[aria-label="恢复当前帧"]').click()`)
    await waitFor(`window.__fingerprint()?.second===5.2`,'Restore reused the deleted frame instead of the new position')
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(submitButton)}).disabled`),false)
    await evaluate(`document.querySelector('[aria-label="移除当前帧"]').click()`)
    // Expected images cannot satisfy the actual-image requirement.
    for(const [role,path] of [['预期','only-expected.png'],['实际','replacement.png']]){
      await evaluate(`window.__imageChoices.push([{path:${JSON.stringify(path)},name:${JSON.stringify(path)},size:100,width:10,height:10}]);document.querySelector('[aria-label="添加${role}结果图片"]').click()`)
      await waitFor(`!!document.querySelector('[aria-label="预览 ${path}"]')`,'Replacement image did not appear')
      assert.equal(await evaluate(`document.querySelector(${JSON.stringify(submitButton)}).disabled`),role==='预期')
      assert.equal(await evaluate(`!!document.querySelector('[aria-label="恢复当前帧"]')`),role==='预期','Uploaded actual image did not hide the frame restore area')
    }
    await evaluate(`window.__setRange(2.3)`)
    await waitFor(`(()=>{const v=document.querySelector('video');return v?.currentSrc.endsWith('first.mp4')&&!v.seeking})()`,'Uploaded-image fixture did not seek')
    assert.equal(await evaluate(`!!document.querySelector('[aria-label="恢复当前帧"]')`),false,'Seeking brought the restore area back while actual images exist')
    await evaluate(`document.querySelector('[aria-label="移除 replacement.png"]').click()`)
    await waitFor(`!!document.querySelector('[aria-label="恢复当前帧"]')&&!!document.querySelector('.monitor-actual-image-required')`,'Removing the last upload did not restore the empty-state controls')
    assert.equal(await evaluate('window.__fingerprint()'),null,'Removing the upload silently restored a frame')
    // Restored drafts keep an explicit false; reloading alone must not add a frame.
    await evaluate(`localStorage.setItem('frame-test-excluded','true')`)
    await send('Page.reload')
    await waitFor(`!!document.querySelector('[aria-label="恢复当前帧"]')`,'Restored deletion choice was lost')
    assert.equal(await evaluate(`!!document.querySelector('.monitor-defect-frame')`),false)
    await evaluate(`window.__imageChoices.push([{path:'replacement.png',name:'replacement.png',size:100,width:10,height:10}]);document.querySelector('[aria-label="添加实际结果图片"]').click()`)
    await waitFor(`!!document.querySelector('[aria-label="预览 replacement.png"]')`,'Draft actual image did not load')
    assert.equal(await evaluate(`!!document.querySelector('[aria-label="恢复当前帧"]')`),false,'Draft upload left the restore area visible')
    await evaluate(`window.__setRange(2.3);document.querySelector(${JSON.stringify(submitButton)}).click()`)
    await waitFor(`typeof window.__resolveHide==='function'`,'Replacement-only submission was blocked by frame generation')
    await evaluate(`window.__resolveHide()`)
    await waitFor(`window.__submissions.length===1`,'Replacement-only submission was not sent')
    const replacement=await evaluate('window.__submissions[0]')
    assert.equal(replacement[9],'','Deleted frame was encoded or submitted')
    assert.equal(replacement[10],false,'Native host was not told to omit the deleted frame')
    assert.deepEqual(replacement[8],[{path:'replacement.png',role:'defect_screenshot'}])
    await evaluate(`localStorage.removeItem('frame-test-excluded')`)
  }
  await send('Page.reload')
  await waitFor(`window.__fingerprint?.()?.second===1`,'Cancel fixture did not reopen')
  await evaluate(`document.querySelector('.monitor-dialog-actions .tool').click()`)
  await waitFor(`typeof window.__resolveHide==='function'`,'Cancel did not hide its native window')
  assert.equal(await evaluate(`!!document.querySelector('.monitor-dialog-window')`),true,'Cancel exposed a blank surface before native hiding')
  await evaluate(`window.__resolveHide()`)
  await waitFor(`window.__dialogLifecycle.some(item=>item.action==='closed')`,'Cancel did not finish closing')
  assert.deepEqual(await evaluate('window.__dialogLifecycle.map(item=>item.action)'),['hide-request','hidden','closed'])
  assert.equal(await evaluate('window.__submissions.length'),0,'Cancel unexpectedly submitted data')

  await send('Page.navigate',{url:`http://127.0.0.1:${port}/index.html?dialog=monitor-confirm&dialogId=snapshot-test`})
  await waitFor(`document.querySelector('#monitor-dialog-title')?.textContent.includes('本次监听是否发现 Bug')`,'Confirmation fixture did not open')
  await evaluate(`document.querySelector('.monitor-dialog-actions .tool').click()`)
  await waitFor(`typeof window.__resolveHide==='function'`,'No-BUG confirmation did not hide its native window')
  assert.equal(await evaluate(`!!document.querySelector('.monitor-dialog-window')`),true,'No-BUG confirmation exposed a blank surface')
  await evaluate(`window.__resolveHide()`)
  await waitFor(`window.__dialogLifecycle.some(item=>item.action==='closed')`,'No-BUG confirmation did not finish closing')
  assert.deepEqual(await evaluate('window.__dialogLifecycle.map(item=>item.action)'),['hide-request','hidden','closed'])
  assert.equal(exceptions.length,0,JSON.stringify(exceptions))
  const result={result:'passed',frameCallback:!process.argv.includes('--without-frame-callback'),checks:['portrait/landscape keep preview container and contain fit','inline required hint does not shift timeline','upload hides frame restore until last actual is removed','painted dialog readiness','native hide before React unmount','background submit lifecycle','cancel hides before unmount','no-BUG confirmation hides before unmount','cross-origin video capture','preview follows rapid dragging across segments','actual result stays unchanged during dragging','actual result updates on release','full-resolution system viewer','snapshot encoding reused','expected and actual uploads open original files','no node-frame badge','paste actual and expected images','pasted roles retained on submission','preview heading without timestamp','variable-frame-rate pixels match preview','paused end frame','lazy asynchronous PNG export','source resolution retained','snapshot resources released','default-frame deletion persists across seek','temporary viewer frame does not restore attachment','restore captures the newly selected position','missing actual image blocks UI and direct handler','expected-only images remain insufficient','replacement-only submission omits frame and passes explicit false','restored deletion choice retained','dark/light x two accents and narrow viewport'],frameDifference,initial,final,submitted}
  await writeFile(join(evidence,result.frameCallback?'result.json':'result-without-frame-callback.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result))
}catch(error){
  console.error(JSON.stringify({requests,networkErrors}))
  if(evaluate)try{console.error(JSON.stringify(await evaluate(`({text:document.body.innerText.slice(-1500),video:(()=>{const v=document.querySelector('video');return v?{src:v.currentSrc,time:v.currentTime,ready:v.readyState,seeking:v.seeking,error:v.error?.message}:null})(),frame:window.__fingerprint?.(),encodes:window.__encodes})`)))}catch{}
  throw error
}finally{
  socket?.close()
  if(browser&&!browser.killed){browser.kill();await delay(500)}
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
  await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{})
}

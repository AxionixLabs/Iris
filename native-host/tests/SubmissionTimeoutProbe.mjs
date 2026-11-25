// Runs the built client against an isolated fake native API. No phone, server
// submission, notification or production browser profile is touched.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const temporary=await mkdtemp(join(tmpdir(),'deskflow-timeout-'))
const output=join(root,'artifacts/submission-timeout')
const frontend=join(root,'frontend/dist')
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let browser,socket,server,evaluate
try {
  await mkdir(output,{recursive:true})
  server=createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
      const file=resolve(frontend,`.${pathname==='/'?'/index.html':pathname}`)
      if(!file.startsWith(frontend+sep)){response.writeHead(403).end();return}
      const content=await readFile(file)
      response.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'}).end(content)
    } catch {response.writeHead(404).end()}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  browser=spawn(process.env.DESKFLOW_TEST_BROWSER||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
      `--user-data-dir=${join(temporary,'profile')}`,'about:blank'],{windowsHide:true,stdio:'ignore'})
  let port
  for(let attempt=0;attempt<100;attempt++){
    try {port=Number((await readFile(join(temporary,'profile/DevToolsActivePort'),'utf8')).split('\n')[0]);break} catch {}
    await delay(100)
  }
  assert.ok(port,'Test browser did not start')
  const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  socket=new WebSocket(targets.find(item=>item.type==='page').webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  const requests=new Map(),exceptions=[]
  let sequence=0
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data)
    if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails)
    const request=requests.get(message.id)
    if(!request)return
    requests.delete(message.id);clearTimeout(request.timer)
    message.error?request.reject(new Error(message.error.message)):request.resolve(message.result)
  })
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{requests.delete(id);reject(new Error(`Timeout: ${method}`))},15000)
    requests.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}))
  })
  evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text)
    return result.result.value
  }
  const waitFor=async(expression,message)=>{
    for(let attempt=0;attempt<100;attempt++){if(await evaluate(`Boolean(${expression})`))return;await delay(50)}
    throw new Error(message)
  }
  const setup=`(()=>{
    const base=Number(localStorage.getItem('probe-base'))||Date.now();localStorage.setItem('probe-base',String(base));
    const iso=ms=>new Date(ms).toISOString();window.__testNow=base;
    const OriginalDate=Date;window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:[window.__testNow]))}static now(){return window.__testNow}};
    window.__lookups={};window.__writes=[];window.__captureActions=[];window.__notifications=[];
    window.__responses={
      'old-queued':{ok:true,submissionId:'old-queued',status:'queued',receivedAt:iso(base-86400000)},
      'network-old':{ok:false,message:'模拟网络异常'},
      'analysis-slow':{ok:true,submissionId:'analysis-slow',status:'analyzing',receivedAt:iso(base-300000),startedAt:iso(base-240000)},
      'create-old':{ok:true,submissionId:'create-old',status:'creating_bug',receivedAt:iso(base-86400000)},
      'new-reanalysis':{ok:true,submissionId:'new-reanalysis',status:'reanalyzing',receivedAt:iso(base-86400000)},
      'server-timeout':{ok:true,submissionId:'server-timeout',status:'failed',failure:{code:'QUEUE_TIMEOUT',message:'服务端确认排队超时',retryable:true}}
    };
    if(!localStorage.getItem('deskflow.submission-tasks.v1')){
      const tasks={};for(const id of Object.keys(window.__responses)){
        tasks[id]={response:id==='network-old'?{submissionId:id,status:'queued',receivedAt:iso(base-86400000)}:window.__responses[id],
          feature:'AI 一键提单',sessionPath:id==='old-queued'?'C:\\\\probe\\\\old':'',operationId:'submission:'+id,updatedAt:base-1000};
      }
      tasks['create-old'].pendingDecision={action:'create_bug',requestId:'create',analysisRevision:1,startedAt:base-180000};
      tasks['new-reanalysis'].pendingDecision={action:'reanalyze',requestId:'reanalysis',analysisRevision:1,startedAt:base};
      localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify(tasks));
    }
    const listeners=new Set(),inactive={active:false,device:'',path:'',started_at:''};
    const methods={
      get_config:async()=>({theme:'dark',theme_accent:'#DE7622',separate_screen_mode:true,...JSON.parse(localStorage.getItem('probe-config')||'{}')}),
      save_config:async patch=>{const config={...JSON.parse(localStorage.getItem('probe-config')||'{}'),...patch};localStorage.setItem('probe-config',JSON.stringify(config));return config},
      get_update_state:async()=>({status:'idle'}),get_clipboard_history:async()=>[],get_screenshot_history:async()=>[],
      check_zentao_session:async()=>({configured:true,status:'online',display_name:'测试账号'}),get_android_log_apps:async()=>({ok:true,apps:[]}),
      get_android_devices:async()=>({ok:true,devices:[{serial:'probe-device',state:'device',model:'Pixel',manufacturer:'Google',connection:'USB'}]}),
      get_device_tool_state:async()=>({ok:true,adb_available:true,output_dir:'',log:inactive,recording:inactive,
        monitor:{...inactive,active:true,capture_healthy:true,session_id:'live-capture',session_path:'C:\\\\probe\\\\live',device:'probe-device',duration_seconds:50}}),
      get_android_log_records:async()=>({ok:true,records:[{id:'old-log',kind:'monitor',device:'probe-device',device_name:'Pixel',application:'all',
        path:'C:\\\\probe\\\\old\\\\logs\\\\all.log',session_path:'C:\\\\probe\\\\old',started_at:'2026-11-19 21:40:00',duration_seconds:20,size_bytes:10,has_video:true,active:false}]}),
      get_android_monitor_analysis:async id=>{window.__lookups[id]=(window.__lookups[id]||0)+1;
        if(window.__holdId===id)return new Promise(resolve=>window.__releaseLookup=resolve);
        return window.__responses[id]},
      notify_submission_feedback:async(...args)=>{window.__notifications.push(args);return {ok:true}},
      start_android_monitor:async()=>{window.__captureActions.push('start');return {ok:true}},
      stop_android_monitor:async()=>{window.__captureActions.push('stop');return {ok:true}},
      submit_monitor_ai_analysis:async()=>{window.__writes.push('submit');throw new Error('Unexpected submission')},
      confirm_android_monitor_analysis:async()=>{window.__writes.push('confirm');throw new Error('Unexpected confirmation')}
    };
    window.chrome={webview:{postMessage:()=>{},addEventListener:(type,fn)=>listeners.add(fn),removeEventListener:(type,fn)=>listeners.delete(fn)}};
    window.deskflowNative={api:new Proxy(methods,{get:(target,name)=>name==='then'?undefined:target[name]||(async()=>({ok:true}))})};
  })()`
  await send('Page.enable');await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument',{source:setup})
  const navigate=async()=>{
    await send('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/index.html`})
    await waitFor(`document.querySelector('.device-operation-list')&&window.__lookups['old-queued']===1`,'Restored task was not queried')
    await waitFor(`document.body.innerText.includes('排队等待超时')`,'Client timeout was not displayed')
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1325,height:979,deviceScaleFactor:1,mobile:false})
  await navigate()
  await delay(300)
  assert.equal(await evaluate(`window.__lookups['old-queued']`),1,'An expired task kept polling')
  assert.equal(await evaluate(`window.__lookups['network-old']`),1,'Expired network failure kept polling')
  const stored=await evaluate(`JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))`)
  assert.equal(stored['old-queued'].response.status,'queued')
  assert.ok(stored['network-old'].clientWait.syncError)
  assert.equal(stored['network-old'].response.status,'queued')
  assert.ok(stored['new-reanalysis'].clientWait.deadlineAt>await evaluate('Date.now()'),'New reanalysis inherited an old deadline')
  const reanalysisDeadline=stored['new-reanalysis'].clientWait.deadlineAt
  assert.equal(await evaluate(`window.__captureActions.length+window.__writes.length`),0,'Status handling affected capture or submitted a task')

  for(const [theme,accent,width,height] of [['dark','#DE7622',1325,979],['light','#F596AA',900,800],['dark','#F2A900',900,800],['light','#813C85',1325,979]]){
    await evaluate(`localStorage.setItem('probe-config',JSON.stringify({theme:${JSON.stringify(theme)},theme_accent:${JSON.stringify(accent)}}))`)
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await navigate()
    await evaluate(`document.querySelector('.topbar-submission-records').click()`)
    await waitFor(`document.querySelector('.submission-records-dialog')`,'Submission records did not open')
    assert.ok(await evaluate(`document.querySelector('.submission-records-dialog').textContent.includes('暂时无法同步状态')`))
    assert.ok(await evaluate(`document.querySelector('.submission-records-dialog').textContent.includes('服务端确认排队超时')`))
    assert.equal(await evaluate(`!!document.querySelector('.submission-records-dialog [data-submission-id="old-queued"]')`),true)
    const fits=await evaluate(`(()=>{const d=document.querySelector('.submission-records-dialog').getBoundingClientRect();return d.left>=0&&d.right<=innerWidth+1&&d.top>=0&&d.bottom<=innerHeight+1})()`)
    assert.ok(fits,`Dialog escaped ${theme} ${width}px viewport`)
    const shot=await send('Page.captureScreenshot',{format:'png'})
    await writeFile(join(output,`${theme}-${accent.slice(1)}-${width}.png`),Buffer.from(shot.data,'base64'))
  }
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))['new-reanalysis'].clientWait.deadlineAt`),reanalysisDeadline,'Restart reset the deadline')
  await evaluate(`window.__holdId='old-queued';document.querySelector('.submission-records-dialog [data-submission-id="old-queued"]').click()`)
  await waitFor(`typeof window.__releaseLookup==='function'`,'Manual refresh did not query the server')
  await evaluate(`document.querySelector('.submission-records-dialog [data-submission-id="old-queued"]').click()`)
  assert.equal(await evaluate(`window.__lookups['old-queued']`),2,'Double click issued duplicate requests')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Refresh opened the feedback dialog')
  await evaluate(`window.__holdId='';window.__releaseLookup({ok:true,submissionId:'old-queued',status:'analyzed',analysisRevision:1,echo:true,decisionStatus:'awaiting_confirmation',analysis:{title:'迟到的分析结果',steps:[],confidence:1}})`)
  await waitFor(`document.querySelector('.submission-records-dialog').textContent.includes('迟到的分析结果')`,'Late success did not replace timeout')
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))['old-queued'].clientWait`),undefined)
  assert.equal(await evaluate(`window.__captureActions.length+window.__writes.length`),0)
  assert.equal(exceptions.length,0,JSON.stringify(exceptions))
  console.log(JSON.stringify({result:'passed',checks:['old tasks query once','network failure preserves server state','separate phase deadlines',
    'reload preserves deadlines','manual refresh deduplication','late completion recovers','server failure details','capture unaffected',
    'no automatic submissions','four theme/width layouts'],screenshots:output}))
} catch(error) {
  if(evaluate)try {console.error(JSON.stringify(await evaluate(`({text:document.body.innerText.slice(-2000),lookups:window.__lookups})`)))} catch {}
  throw error
} finally {
  socket?.close()
  if(browser&&!browser.killed){browser.kill();await delay(300)}
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
  await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{})
}

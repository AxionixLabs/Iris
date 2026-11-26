// Isolated browser integration: no real submissions, notifications or user data.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const temporary=await mkdtemp(join(tmpdir(),'deskflow-feedback-'))
const frontend=join(root,'frontend/dist')
const edge=process.env.DESKFLOW_TEST_BROWSER||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const confirmationOnly=process.argv.includes('--confirmation-validation')
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let browser,socket,server,evaluate
try{
  server=createServer(async(request,response)=>{
    try{
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname)
      const file=resolve(frontend,`.${pathname==='/'?'/index.html':pathname}`)
      if(!file.startsWith(frontend+sep)){response.writeHead(403).end();return}
      const content=await readFile(file)
      response.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'}).end(content)
    }catch{response.writeHead(404).end()}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  browser=spawn(edge,['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
    `--user-data-dir=${join(temporary,'profile')}`,'about:blank'],{windowsHide:true,stdio:'ignore'})
  let port
  for(let attempt=0;attempt<100;attempt++){
    try{port=Number((await readFile(join(temporary,'profile/DevToolsActivePort'),'utf8')).split('\n')[0]);break}catch{}
    await delay(100)
  }
  assert.ok(port,'Headless browser did not start')
  const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  socket=new WebSocket(targets.find(item=>item.type==='page').webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let sequence=0
  const pending=new Map(),exceptions=[]
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data)
    if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails)
    const task=pending.get(message.id)
    if(!task)return
    pending.delete(message.id);clearTimeout(task.timer)
    message.error?task.reject(new Error(message.error.message)):task.resolve(message.result)
  })
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Timed out: ${method}`))},15000)
    pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}))
  })
  evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text)
    return result.result.value
  }
  const waitFor=async(expression,message)=>{
    for(let attempt=0;attempt<100;attempt++){if(await evaluate(expression))return;await delay(50)}
    throw new Error(message)
  }
  const setup=`(()=>{
    window.__notifications=[];window.__openedUrls=[];window.__lookups=[];window.__decisionRequests=[];
    window.__decisionResolvers={};window.__lookupResolvers={};window.__pollPlans={};window.__configSaves=[];
    window.__makeResponse=(id,revision=1,created=false)=>({ok:true,submissionId:id,status:'analyzed',analysisRevision:revision,
      decisionStatus:created?'created':'awaiting_confirmation',analysis:{title:id+' 第'+revision+'版',summary:'不应展示的摘要',
      steps:['步骤一','步骤二'],expectedResult:'预期结果正文',actualResult:'实际结果正文',assignedTo:'测试人员',confidence:.95},
      ...(created?{outcome:{action:'create_bug',title:id+'缺陷',bugId:42,bugUrl:'https://example.invalid/bug/42'}}:{})});
    if(!localStorage.getItem('deskflow.submission-tasks.v1'))localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify({
      cached:{response:window.__makeResponse('cached'),feature:'AI 一键提单',sessionPath:'cached',operationId:'submission:cached',updatedAt:1}}));
    const listeners=new Set(),responses={};
    window.chrome={webview:{postMessage:()=>{},addEventListener:(type,fn)=>listeners.add(fn),removeEventListener:(type,fn)=>listeners.delete(fn)}};
    window.__emit=response=>{responses[response.submissionId]=response;listeners.forEach(fn=>fn({data:{kind:'webview-dialog-result',dialog_type:'monitor-report',
      result:{feature:'AI 一键提单',session_path:response.submissionId,submission:response}}}))};
    const task={active:false,device:'',path:'',started_at:''};
    const methods={get_config:async()=>JSON.parse(localStorage.getItem('probe-config')||'null'),
      save_config:async patch=>{
        window.__configSaves.push(patch);
        if(window.__failConfigSave)return {ok:false,message:'模拟配置保存失败'};
        const config={...JSON.parse(localStorage.getItem('probe-config')||'{}'),...patch};
        localStorage.setItem('probe-config',JSON.stringify(config));return {...config,ok:true}
      },
      get_update_state:async()=>({status:'idle'}),get_clipboard_history:async()=>[],
      check_zentao_session:async()=>({configured:false}),get_screenshot_history:async()=>[],
      get_android_devices:async()=>({ok:true,devices:[{serial:'probe-device',state:'device',model:'Pixel 9',manufacturer:'Google',brand:'google',connection:'USB'}]}),get_android_log_records:async()=>({ok:true,records:[]}),
      get_device_tool_state:async()=>({ok:true,adb_available:true,output_dir:'',log:task,recording:task,monitor:{...task,active:true,device:'probe-device',capture_healthy:true,pending:false}}),
      notify_submission_feedback:async(...args)=>{window.__notifications.push(args);return {ok:true}},
      get_android_monitor_analysis:async(id,endpoint)=>{
        window.__lookups.push([id,endpoint]);
        if(window.__holdNextLookupId===id){window.__holdNextLookupId='';return new Promise(resolve=>window.__lookupResolvers[id]=resolve)}
        const next=window.__pollPlans[id]?.shift();
        if(next)responses[id]=next;
        return responses[id]||window.__makeResponse(id,id==='resume-test'?2:1)
      },
      confirm_android_monitor_analysis:async(...args)=>{
        window.__decisionRequests.push(args);
        return new Promise(resolve=>window.__decisionResolvers[args[0]]=resolve)
      },
      open_url:async url=>{window.__openedUrls.push(url);return {ok:true}}};
    window.deskflowNative={api:new Proxy(methods,{get:(target,name)=>name==='then'?undefined:target[name]|| (async()=>({ok:true}))})};
  })()`
  await send('Page.enable');await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument',{source:setup})
  await send('Emulation.setDeviceMetricsOverride',{width:1325,height:979,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/index.html`})
  await waitFor(`typeof window.openSubmissionFeedback==='function'&&!!document.querySelector('.device-operation-list')`,'Application did not mount')
  const click=async selector=>{await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await delay(80)}
  const setRemark=async text=>evaluate(`(()=>{const input=document.querySelector('.submission-decision-remark textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const stored=id=>`(JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1')||'{}')[${JSON.stringify(id)}]||{response:{}})`
  if(!confirmationOnly){
  assert.equal(await evaluate('window.__notifications.length'),0,'Cached results must not notify again at startup')
  await evaluate(`window.__emit({ok:true,submissionId:'first',status:'queued'})`)
  await delay(80)
  assert.equal(await evaluate('window.__notifications.length'),0,'Pending tasks must not notify')
  await evaluate(`window.__emit(window.__makeResponse('first'))`)
  await waitFor('window.__notifications.length===1','Ready result did not notify')
  await evaluate(`window.__emit(window.__makeResponse('first'))`)
  await delay(80)
  assert.equal(await evaluate('window.__notifications.length'),1,'Repeated polls emitted duplicate notifications')
  await evaluate(`window.__emit(window.__makeResponse('second',1,true))`)
  await waitFor('window.__notifications.length===2','Created BUG did not notify')
  await click('.device-operation-history.has-submission-feedback')
  assert.equal(await evaluate(`document.querySelector('#submission-decision-title')?.textContent`),'first 第1版','History opened another submission')
  const labels=await evaluate(`Array.from(document.querySelectorAll('.submission-decision-dialog header>div>span,.submission-decision-field-title>span,.submission-decision-facts>div>span')).map(x=>x.textContent)`)
  assert.deepEqual(labels,['缺陷标题','操作步骤','预期结果','实际结果'])
  assert.equal(await evaluate(`document.querySelector('.submission-decision-field-title>small').textContent`),'指派给：测试人员')
  assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog').textContent.includes('不应展示的摘要')`),false)
  const rect=await evaluate(`(()=>{const r=document.querySelector('.submission-decision-dialog').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  assert.ok(Math.abs(rect.x-1325/2)<1&&Math.abs(rect.y-979/2)<1,'Feedback dialog must be centered')
  await click('[aria-label="关闭分析结果"]')
  await click('.device-operation-latest .device-operation-link')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'BUG link also triggered row feedback')
  assert.deepEqual(await evaluate('window.__openedUrls'),['https://example.invalid/bug/42'])
  await click('.device-operation-latest.has-submission-feedback')
  assert.equal(await evaluate(`document.querySelector('#submission-decision-title').textContent`),'second 第1版')
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.submission-decision-dialog textarea')).every(x=>x.disabled)`),true)
  assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog footer button:last-child').disabled`),false,'Created BUG details must remain accessible')
  await click('[aria-label="关闭分析结果"]')
  await evaluate(`window.openSubmissionFeedback('first')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='first 第1版'`,'Notification callback did not open its own result')
  await evaluate(`window.__emit(window.__makeResponse('first',2))`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='first 第2版'`,'Open feedback did not refresh with latest revision')
  assert.equal(await evaluate('window.__notifications.length'),3,'New analysis revision must notify once')
  await click('[aria-label="关闭分析结果"]')
  await click('.device-operation-clear-button')
  await evaluate(`window.openSubmissionFeedback('first')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='first 第2版'`,'Clearing operations broke notification lookup')
  await click('[aria-label="关闭分析结果"]')
  await evaluate(`window.openSubmissionFeedback('older-evicted','http://example.invalid')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='older-evicted 第1版'`,'Evicted task did not fetch feedback')
  assert.deepEqual(await evaluate(`window.__lookups.filter(x=>x[0]==='older-evicted')`),[['older-evicted','http://example.invalid']])
  assert.equal(await evaluate('window.__notifications.length'),3,'Opening an old result must not emit another notification')
  await click('[aria-label="关闭分析结果"]')

  // Hold an older request across the decision to reproduce stale-poll races.
  await evaluate(`window.__holdNextLookupId='reanalysis-test';window.__emit({ok:true,submissionId:'reanalysis-test',status:'queued'})`)
  await waitFor(`!!window.__lookupResolvers['reanalysis-test']`,'Initial poll did not begin')
  await evaluate(`window.__emit(window.__makeResponse('reanalysis-test'));window.openSubmissionFeedback('reanalysis-test')`)
  await waitFor(`!!document.querySelector('.submission-decision-dialog')`,'Reanalysis feedback did not open')
  await click('.submission-decision-dialog footer button:first-child')
  assert.ok(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),'Validation closed an unsubmitted dialog')
  assert.equal(await evaluate('window.__decisionRequests.length'),0,'Blank reanalysis remark was submitted')
  await setRemark('重新检查设备连接后的实际结果')
  await click('.submission-decision-dialog footer button:first-child')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Reanalysis waited for HTTP completion before closing')
  assert.equal(await evaluate(`${stored('reanalysis-test')}.response.status`),'reanalyzing')
  assert.equal(await evaluate(`${stored('reanalysis-test')}.pendingDecision.action`),'reanalyze')
  assert.ok(await evaluate(`document.querySelector('.device-operation-latest').textContent.includes('正在根据补充说明重新分析')`))
  const request=await evaluate('window.__decisionRequests.at(-1)')
  assert.equal(request[0],'reanalysis-test');assert.equal(request[1],'reanalyze');assert.equal(request[3],1)
  assert.equal(request[4],'重新检查设备连接后的实际结果')
  const beforeReanalysis=await evaluate('window.__notifications.length')
  await evaluate(`window.__pollPlans['reanalysis-test']=[window.__makeResponse('reanalysis-test')];
    window.__decisionResolvers['reanalysis-test']({...window.__makeResponse('reanalysis-test'),http_status:202,decisionStatus:'reanalyzing'});
    window.__lookupResolvers['reanalysis-test'](window.__makeResponse('reanalysis-test'))`)
  await delay(1200)
  assert.equal(await evaluate(`${stored('reanalysis-test')}.response.status`),'reanalyzing','Stale first-revision poll ended reanalysis')
  assert.equal(await evaluate('window.__notifications.length'),beforeReanalysis,'Old revision emitted another notification')
  await evaluate(`window.__pollPlans['reanalysis-test']=[window.__makeResponse('reanalysis-test',2)]`)
  await waitFor(`${stored('reanalysis-test')}.response.analysisRevision===2&&${stored('reanalysis-test')}.response.status==='analyzed'`,'Polling did not reach the new analysis revision')
  assert.equal(await evaluate('window.__notifications.length'),beforeReanalysis+1)
  assert.equal(await evaluate(`${stored('reanalysis-test')}.pendingDecision===undefined`),true)
  await click('.device-operation-latest.has-submission-feedback')
  assert.equal(await evaluate(`document.querySelector('#submission-decision-title').textContent`),'reanalysis-test 第2版','Latest feedback still showed the old analysis')
  await click('[aria-label="关闭分析结果"]')

  await evaluate(`window.__emit(window.__makeResponse('confirmation-test'));window.openSubmissionFeedback('confirmation-test')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='confirmation-test 第1版'`,'Confirmation feedback did not open')
  await click('.submission-decision-dialog footer button:last-child')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Confirmation waited for HTTP completion before closing')
  assert.equal(await evaluate(`${stored('confirmation-test')}.response.status`),'creating_bug')
  assert.ok(await evaluate(`document.querySelector('.device-operation-latest').textContent.includes('正在创建禅道 BUG')`))
  await evaluate(`window.__pollPlans['confirmation-test']=[window.__makeResponse('confirmation-test')];
    window.__decisionResolvers['confirmation-test']({ok:true,submissionId:'confirmation-test',http_status:202,status:'queued'})`)
  await delay(1200)
  assert.equal(await evaluate(`${stored('confirmation-test')}.response.status`),'creating_bug','Awaiting-confirmation snapshot stopped BUG creation tracking')
  await evaluate(`window.__pollPlans['confirmation-test']=[window.__makeResponse('confirmation-test',1,true)]`)
  await waitFor(`${stored('confirmation-test')}.response.decisionStatus==='created'`,'BUG creation did not complete in operations')
  assert.ok(await evaluate(`document.querySelector('.device-operation-latest').textContent.includes('BUG #42 已创建')`))

  await evaluate(`window.__emit(window.__makeResponse('retry-test'));window.openSubmissionFeedback('retry-test')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='retry-test 第1版'`,'Retry feedback did not open')
  await setRemark('请求失败后保留的补充说明')
  await click('.submission-decision-dialog footer button:first-child')
  await evaluate(`window.__decisionResolvers['retry-test']({ok:false,http_status:503,message:'模拟重新分析服务不可用'})`)
  await waitFor(`document.querySelector('.device-operation-latest.error')?.textContent.includes('模拟重新分析服务不可用')`,'Failure did not appear in operations')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Failure reopened the dialog')
  await click('.device-operation-latest.has-submission-feedback')
  assert.equal(await evaluate(`document.querySelector('.submission-decision-remark textarea').value`),'请求失败后保留的补充说明')
  await click('.submission-decision-dialog footer button:first-child')
  const retries=await evaluate(`window.__decisionRequests.filter(x=>x[0]==='retry-test')`)
  assert.equal(retries.length,2);assert.equal(retries[0][2],retries[1][2],'Retry changed the idempotency key')
  await evaluate(`window.__decisionResolvers['retry-test'](window.__makeResponse('retry-test',2))`)
  await waitFor(`${stored('retry-test')}.response.analysisRevision===2&&${stored('retry-test')}.response.status==='analyzed'`,'Synchronous reanalysis result was not accepted')

  await evaluate(`window.__emit(window.__makeResponse('resume-test'));window.openSubmissionFeedback('resume-test')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='resume-test 第1版'`,'Resume feedback did not open')
  await setRemark('测试重启后继续查询新版本')
  await click('.submission-decision-dialog footer button:first-child')
  await evaluate(`window.__decisionResolvers['resume-test']({ok:true,submissionId:'resume-test',status:'analyzed',analysisRevision:1,decisionStatus:'reanalyzing'})`)
  await waitFor(`${stored('resume-test')}.pendingDecision?.action==='reanalyze'`,'Pending reanalysis was not persisted')
  await send('Page.reload')
  await waitFor(`${stored('resume-test')}.response.analysisRevision===2&&${stored('resume-test')}.response.status==='analyzed'`,'Reanalysis did not resume after reload')
  assert.equal(await evaluate('window.__notifications.length'),1,'Reload repeated old notifications or missed the resumed result')

  const openEchoSettings=async()=>{
    await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(x=>x.textContent.includes('设置')).click()`)
    await waitFor(`!!document.querySelector('.settings-category-tabs')`,'Settings did not open')
    await evaluate(`Array.from(document.querySelectorAll('.settings-category-tabs button')).find(x=>x.textContent==='提单配置').click()`)
    await waitFor(`!!document.querySelector('[aria-label="提单回显"]')?.getClientRects().length`,'Echo switch is not visible in submission settings')
    assert.ok(await evaluate(`!!document.querySelector('.ai-template-settings-group').getClientRects().length`),'Template settings were hidden by the new group')
  }
  const echoSwitch='[aria-label="提单回显"]'
  await openEchoSettings()
  assert.equal(await evaluate(`document.querySelector('${echoSwitch}').checked`),true,'Echo must default to enabled')
  await click(echoSwitch)
  await waitFor(`window.__configSaves.at(-1)?.submission_echo===false&&!document.querySelector('${echoSwitch}').disabled`,'Echo toggle did not save false')
  await send('Page.reload')
  await waitFor(`typeof window.openSubmissionFeedback==='function'`,'Reload did not mount')
  await openEchoSettings()
  assert.equal(await evaluate(`document.querySelector('${echoSwitch}').checked`),false,'Restart lost the disabled echo preference')
  await evaluate(`window.__failConfigSave=true`)
  await click(echoSwitch)
  assert.equal(await evaluate(`document.querySelector('${echoSwitch}').checked`),false,'Failed echo save did not revert the switch')
  await evaluate(`window.__failConfigSave=false`)
  await evaluate(`Array.from(document.querySelectorAll('.settings-category-tabs button')).find(x=>x.textContent==='系统设置').click()`)
  assert.equal(await evaluate(`document.querySelector('.submission-echo-settings-group').getClientRects().length`),0,'Echo switch leaked into system settings')
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('.settings-layout>.settings-group')).some(x=>x.getClientRects().length&&x.textContent.includes('开机时启动'))`),'System settings were hidden by the new group')
  await evaluate(`Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(x=>x.textContent.includes('手机工具')).click()`)
  await waitFor(`!!document.querySelector('.device-operation-list')`,'Device page did not open')
  await evaluate(`window.openSubmissionFeedback('first')`)
  await waitFor(`document.querySelector('#submission-decision-title')?.textContent==='first 第2版'`,'Changing the setting broke an earlier echo task')
  assert.ok(await evaluate(`!document.querySelector('.submission-decision-dialog footer button:last-child').disabled`),'Old echo task lost confirmation controls')
  await click('[aria-label="关闭分析结果"]')

  const notificationsBeforeAuto=await evaluate('window.__notifications.length')
  const decisionsBeforeAuto=await evaluate('window.__decisionRequests.length')
  await evaluate(`window.__pollPlans['auto-no-echo']=[window.__makeResponse('auto-no-echo',1,true)];
    window.__emit({ok:true,submissionId:'auto-no-echo',status:'queued',echo:false})`)
  await waitFor(`${stored('auto-no-echo')}.response.outcome?.action==='create_bug'`,'Automatic submission did not finish polling')
  assert.equal(await evaluate(`${stored('auto-no-echo')}.response.echo`),false,'Polling lost per-task echo=false')
  assert.equal(await evaluate('window.__notifications.length'),notificationsBeforeAuto,'Automatic result emitted echo feedback')
  assert.ok(await evaluate(`document.querySelector('.device-operation-latest').textContent.includes('BUG #42 已创建')`),'Automatic BUG result is missing from operations')
  assert.equal(await evaluate(`document.querySelector('.device-operation-latest').classList.contains('has-submission-feedback')`),false,'Automatic result exposed a feedback entry')
  await evaluate(`window.openSubmissionFeedback('auto-no-echo')`)
  await delay(80)
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Automatic task opened confirmation')
  assert.equal(await evaluate('window.__decisionRequests.length'),decisionsBeforeAuto,'Automatic task called confirm')
  await evaluate(`window.__emit({...window.__makeResponse('auto-notify'),echo:false,decisionStatus:undefined,
    outcome:{action:'notify_dingtalk',reason:'自动流程未达到提单阈值'}})`)
  assert.equal(await evaluate('window.__notifications.length'),notificationsBeforeAuto,'Automatic DingTalk result emitted echo feedback')
  assert.ok(await evaluate(`document.querySelector('.device-operation-latest').textContent.includes('自动流程未达到提单阈值')`))

  await evaluate(`window.__emit({...window.__makeResponse('echo-new-status'),echo:true,status:'awaiting_confirmation',decisionStatus:undefined})`)
  await waitFor(`${stored('echo-new-status')}.response.status==='awaiting_confirmation'`,'New awaiting_confirmation status was not retained')
  await delay(1200)
  assert.equal(await evaluate(`window.__lookups.filter(x=>x[0]==='echo-new-status').length`),0,'Awaiting confirmation incorrectly continued polling')
  await click('.device-operation-latest.has-submission-feedback')
  assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog footer button:last-child').disabled`),false,'New status did not enable confirmation')
  await setRemark('新协议重新分析')
  await click('.submission-decision-dialog footer button:first-child')
  await evaluate(`window.__decisionResolvers['echo-new-status']({...window.__makeResponse('echo-new-status',2),status:'awaiting_confirmation',decisionStatus:undefined})`)
  await waitFor(`${stored('echo-new-status')}.response.analysisRevision===2&&!${stored('echo-new-status')}.pendingDecision`,'Reanalysis did not complete at the new status')
  await click('.device-operation-latest.has-submission-feedback')
  await click('.submission-decision-dialog footer button:last-child')
  await evaluate(`window.__decisionResolvers['echo-new-status']({ok:false,http_status:410,message:'analysis_expired'})`)
  await waitFor(`${stored('echo-new-status')}.response.status==='expired'`,'Expired confirmation did not stop the flow')
  assert.equal(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),false,'Expired confirmation reopened the modal')
  }

  for(const theme of ['dark','light'])for(const accent of ['#F596AA','#813C85']){
    await evaluate(`window.deskflowNative.api.save_config({theme:${JSON.stringify(theme)},theme_accent:${JSON.stringify(accent)}})`)
    await evaluate(`localStorage.removeItem('deskflow.submission-tasks.v1')`)
    await send('Page.reload')
    await waitFor(`typeof window.openSubmissionFeedback==='function'`,'Reload did not mount')
    await evaluate(`(()=>{const result=window.__makeResponse('missing-assignee');delete result.analysis.assignedTo;window.__emit(result)})();window.openSubmissionFeedback('missing-assignee')`)
    await waitFor(`document.querySelector('.submission-decision-validation')?.textContent.includes('指派人')`,'Missing assignee was not explained')
    assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog footer button:last-child').disabled`),true)
    assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog footer button:first-child').disabled`),false,'Missing assignee blocked reanalysis')
    assert.equal(await evaluate(`document.querySelector('[aria-label="操作步骤"]').disabled`),false,'Missing assignee blocked content edits')
    const appearance=await evaluate(`(()=>{const p=document.querySelector('.submission-decision-validation p');const s=getComputedStyle(p);return {color:s.color,size:parseFloat(s.fontSize),description:parseFloat(getComputedStyle(p.closest('.themed-dialog-root')).getPropertyValue('--df-description-size'))}})()`)
    assert.equal(appearance.size,appearance.description,'Validation must use the description text category')
    assert.equal(appearance.color,theme==='light'?'rgb(188, 78, 88)':'rgb(240, 139, 145)')
    // Invoke the action directly to verify the guard independently of disabled UI.
    await evaluate(`(()=>{const button=document.querySelector('.submission-decision-dialog footer button:last-child');button[Object.keys(button).find(key=>key.startsWith('__reactProps$'))].onClick()})()`)
    await delay(80)
    assert.equal(await evaluate('window.__decisionRequests.length'),0,'Incomplete analysis reached the confirm API')
    assert.equal(await evaluate(`${stored('missing-assignee')}.response.status`),'analyzed','Validation changed task state')
    assert.ok(await evaluate(`!!document.querySelector('.submission-decision-dialog')`),'Validation closed the dialog')
    await setRemark('请重新确定缺陷指派人')
    await click('.submission-decision-dialog footer button:first-child')
    assert.equal(await evaluate('window.__decisionRequests.at(-1)[1]'),'reanalyze')
    await evaluate(`window.__decisionResolvers['missing-assignee'](window.__makeResponse('missing-assignee',2))`)
    await waitFor(`${stored('missing-assignee')}.response.analysisRevision===2&&!${stored('missing-assignee')}.pendingDecision`,'Reanalysis did not restore the assignee')
    await evaluate(`window.openSubmissionFeedback('missing-assignee')`)
    await waitFor(`!!document.querySelector('.submission-decision-dialog')`,'Updated analysis did not open')
    assert.equal(await evaluate(`document.querySelector('.submission-decision-dialog footer button:last-child').disabled`),false,'Complete reanalysis did not enable confirmation')
    // Clearing and then restoring editable required content updates the button live.
    for(const selector of ['[aria-label="操作步骤"]','[aria-label="预期结果"]','.submission-decision-edit-field textarea']){
      await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});window.__originalValue=input.value;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'   ');input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await waitFor(`document.querySelector('.submission-decision-dialog footer button:last-child').disabled`,'Blank edited content did not block confirmation')
      await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,window.__originalValue);input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await waitFor(`!document.querySelector('.submission-decision-dialog footer button:last-child').disabled`,'Restoring required content did not enable confirmation')
    }
    await click('[aria-label="关闭分析结果"]')
  }
  assert.equal(exceptions.length,0,JSON.stringify(exceptions))
  console.log(JSON.stringify({result:'passed',checks:confirmationOnly?[
    'missing assignee blocks confirmation and API calls','incomplete analysis can be reanalyzed',
    'required edits update validation live','validation follows dark/light themes and description typography',
  ]:['cached results stay silent','pending results stay silent','poll deduplication',
    'latest and history row feedback','five result fields','dialog centered','BUG link propagation isolated','created result read-only',
    'notification ID routes to matching feedback','live revision refresh','new revision notification','lookup after operations cleared','evicted result fetch',
    'reanalysis closes before HTTP response','decisionStatus-only reanalysis','stale in-flight polls ignored','wait for newer revision',
    'confirmation closes before HTTP response','asynchronous BUG creation progress','request failure in operations','failed remark and idempotency key retained',
    'missing assignee blocks confirmation and API calls','incomplete analysis can be reanalyzed','required edits update validation live','validation follows dark/light themes and description typography',
    'synchronous result handling','reanalysis resumes after reload','echo defaults enabled','echo setting survives reload',
    'failed save rolls back','settings categories stay isolated','old tasks retain their mode','echo=false polls to automatic outcome',
    'automatic flow has no confirmation or echo notification','awaiting_confirmation stops polling',
    'new status supports reanalysis and confirmation','expired confirmation handled']}))
}catch(error){
  if(evaluate)try{console.error(JSON.stringify(await evaluate(`({text:document.body.innerText.slice(-1800),notifications:window.__notifications})`)))}catch{}
  throw error
}finally{
  socket?.close()
  if(browser&&!browser.killed){browser.kill();await delay(500)}
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
  await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{})
}

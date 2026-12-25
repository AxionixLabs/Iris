/**
 * 浏览器开发预览模式下的原生 API Mock 实现。
 * 模拟设备连接、剪贴板、PC 日志、测试包下载及 AI 提单流程，便于无原生宿主时调试界面。
 */
import {version as frontendVersion} from '../../package.json'
import { defaultAiPromptTemplate, defaultPcAiPromptTemplate } from '../app/config'
import type { AndroidDevice, AndroidLogApp, Clip, DeviceLogRecord, DeviceToolState, ReleaseArtifact, ReleaseDownloadState, UpdateState } from '../domain/types'

const delay = (milliseconds = 90) => new Promise(resolve => window.setTimeout(resolve, milliseconds))

const devices:AndroidDevice[] = [
  {
    serial:'MOCK-PIXEL-9-PRO', connection_revision:1,state:'device', manufacturer:'Google', brand:'google',
    model:'Pixel 9 Pro', product:'caiman', android_version:'16', system_version:'BP2A.250605.031',hardware_serial:'MOCK-PIXEL-9-PRO', sdk:'36',
    resolution:'1344 x 2992', battery:'87%', storage:'92.4 GB / 128 GB', connection:'USB 3.2',
  },
  {
    serial:'192.168.50.28:5555', connection_revision:2,state:'device', manufacturer:'Xiaomi', brand:'xiaomi',
    model:'Xiaomi 15', product:'dada', android_version:'15', system_version:'OS2.0.105.0',hardware_serial:'MOCK-XIAOMI', sdk:'35',
    resolution:'1200 x 2670', battery:'64%', storage:'176.8 GB / 256 GB', connection:'无线调试',
  },
]

const applications:AndroidLogApp[] = [
  {name:'Neewer Home', package:'com.neewer.home'},
  {name:'抖音', package:'com.ss.android.ugc.aweme'},
  {name:'系统桌面', package:'com.google.android.apps.nexuslauncher'},
]

const clips:Clip[] = [
  {id:'mock-clip-1',type:'text',text:'测试账号：qa.preview@example.com',time:'刚刚'},
  {id:'mock-clip-2',type:'text',text:'Pixel 9 Pro · Android 16 · MOCK-PIXEL-9-PRO',time:'2 分钟前'},
  {id:'mock-clip-3',type:'text',text:'复现步骤：进入设备页，连接手机后点击 AI 一键提单。',time:'8 分钟前'},
]

const logRecords:DeviceLogRecord[] = [
  {
    id:'mock-monitor-active',kind:'monitor',device:devices[0].serial,device_name:'Google Pixel 9 Pro',
    application:'all',path:'D:\\Iris Demo\\monitor-current',session_path:'D:\\Iris Demo\\monitor-current',
    started_at:'今天 10:36',ended_at:'',duration_seconds:764,size_bytes:18_642_944,has_video:true,active:true,
  },
  {
    id:'mock-monitor-previous',kind:'monitor',device:devices[0].serial,device_name:'Google Pixel 9 Pro',
    application:'com.neewer.home',path:'D:\\Iris Demo\\monitor-20261105-0952',session_path:'D:\\Iris Demo\\monitor-20261105-0952',
    started_at:'今天 09:52',ended_at:'今天 10:18',duration_seconds:1564,size_bytes:42_781_696,has_video:true,active:false,
  },
  {
    id:'mock-log-previous',kind:'log',device:devices[0].serial,device_name:'Google Pixel 9 Pro',
    application:'com.ss.android.ugc.aweme',path:'D:\\Iris Demo\\logcat-20261104-1728.txt',
    started_at:'昨天 17:28',ended_at:'昨天 17:35',duration_seconds:427,size_bytes:3_428_192,has_video:false,active:false,
  },
]

const releaseArtifacts:ReleaseArtifact[] = ['neewer-home','neewer-studio','neewer-flash','neewer-teleprompter','neewer-mic'].flatMap(project=>
  (['android','ios-test','ios-release'] as const).flatMap(channel=>['0.2.4','0.2.3'].map((version,index)=>({
    id:`mock-${project}-${channel}-${version.replace(/\./g,'')}`,project,channel,
    fileName:`${project}-${version}.${channel==='android'?'apk':'ipa'}`,version,build:20261126-index,
    packageName:channel==='android'?`com.${project.replace(/-/g,'.')}`:undefined,
    size:48*1024*1024,sha256:'a'.repeat(64),releaseNotes:'演示更新说明\n修复设备连接问题，优化使用体验。',
    uploadedAt:index===0?'2026-11-26T10:20:00+08:00':'2026-11-20T16:08:00+08:00',
  }))))
const pcLogFiles = [
  {id:'ncc-20261125',name:'log20261125.txt',date:'2026-11-25',size_bytes:5_699_915,modified_at:'2026-11-25T09:56:18'},
  {id:'ncc-20261124',name:'log20261124.txt',date:'2026-11-24',size_bytes:82_059_248,modified_at:'2026-11-24T17:46:39'},
  {id:'ncc-20261123',name:'log20261123.txt',date:'2026-11-23',size_bytes:124_062_807,modified_at:'2026-11-23T18:17:08'},
]
const teleprompterLogFiles = [
  {id:'neewer_error_log.txt',name:'neewer_error_log.txt',date:'2026-11-27',size_bytes:159_639_694,modified_at:'2026-11-27T18:21:45'},
]

const initialConfig = {
  hotkey:'ctrl+shift+space', ai_submission_hotkey:'ctrl+shift+b', screenshot_hotkey:'ctrl+`',
  clipboard_hotkey:'ctrl+shift+v', startup_enabled:false, clipboard_history_limit:100,
  clipboard_history_width:100, screenshot_history_height:100, window_opacity:0, ui_scale:'auto', effective_ui_scale:1, theme:'dark', scene_theme:'none',
  floating_ball_enabled:true, floating_ball_side:'right', floating_ball_y_ratio:0.46, floating_ball_screen:'',
  screenshot_output_dir:'D:\\Iris Demo\\Screenshots',
  default_start_tab:'device',
  separate_screen_mode:false,
  analysis_endpoint_mode:'local', analysis_endpoint_effective_mode:'local',
  analysis_endpoint:'http://127.0.0.1:8011/submissions', submitter_stats_endpoints:['*'] as string[], submitter_stats_enabled:true, packaged_application:false,
    current_version:frontendVersion, debug_version_editable:true,
  android_log_apps:applications, ai_prompt_templates:[defaultAiPromptTemplate, defaultPcAiPromptTemplate],
  ai_last_prompt_template_id:defaultAiPromptTemplate.id,
  submission_recording_radius_seconds:15,
  submission_echo:true,
  font_app_title_size:15, font_app_title_bold:true, font_feature_title_size:28,
  font_feature_title_bold:true, font_feature_body_size:13, font_feature_body_bold:false,
  font_description_size:11, font_description_bold:false,
}

/** 创建模拟 `window.irisNative.api` 的异步方法集合。 */
export const createBrowserMockApi = ():Record<string,(...args:any[])=>Promise<any>> => {
  let config = {...initialConfig}
  const pcAnalysis = new Map<string, {createdAt:number; response:any}>()
  const monitorStartedAt = Date.now() - 764_000
  let monitorActive = false
  let monitorSerial=devices[0].serial
  let externalSerial=""
  let updateDownloadStartedAt = 0
  let releaseDownloadStartedAt = 0
  let releaseTokenConfigured = false
  let releaseDownloadState:ReleaseDownloadState = {ok:true,status:'idle',message:'',operation_id:'',operation:'download',artifact_id:'',serial:'',bytes_received:0,total_bytes:0,progress:0,path:''}
  const currentReleaseDownloadState = () => {
    if (releaseDownloadState.status==='downloading' || releaseDownloadState.status==='installing') {
      const progress = Math.min(100,Math.floor((Date.now()-releaseDownloadStartedAt)/18))
      if (progress>=100) releaseDownloadState = {...releaseDownloadState,status:'success',message:releaseDownloadState.operation==='install'?'演示测试包已安装到设备':'演示测试包已下载到电脑',bytes_received:releaseDownloadState.total_bytes,progress:100,path:`D:\\Iris Demo\\TestPackages\\${releaseDownloadState.artifact?.fileName||'test.apk'}`}
      else releaseDownloadState = {...releaseDownloadState,bytes_received:Math.floor(releaseDownloadState.total_bytes*progress/100),progress}
    }
    return {...releaseDownloadState}
  }
  let updateState:UpdateState = {ok:true,status:'idle',message:'尚未检查更新',current_version:frontendVersion,available_version:'',release_notes:[],mandatory:false,bytes_received:0,total_bytes:0,progress:0,update_endpoint:''}
  const currentUpdateState = () => {
    if (updateState.status==='downloading') {
      const progress = Math.min(100,Math.floor((Date.now()-updateDownloadStartedAt)/12))
      updateState = progress>=100
        ? {...updateState,status:'ready',message:'版本 0.3.0 已准备完成',bytes_received:updateState.total_bytes,progress:100}
        : {...updateState,bytes_received:Math.floor(updateState.total_bytes*progress/100),progress}
    }
    return {...updateState,update_endpoint:new URL('/deskflow/Version',config.analysis_endpoint).toString()}
  }

  const deviceToolState = ():DeviceToolState & {ok:true} => ({
    external_scrcpy:{active:!!externalSerial,serial:externalSerial,ok:true},
    ok:true,
    adb_available:true,
    output_dir:'D:\\Iris Demo',
    log:{active:false,device:'',path:'',started_at:''},
    recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},
    monitor:{
      active:monitorActive,pending:false,capture_healthy:true,device:monitorSerial,
      device_name:'Google Pixel 9 Pro',path:'D:\\Iris Demo\\monitor-current',
      session_path:'D:\\Iris Demo\\monitor-current',session_id:'mock-session-current',
      started_at:new Date(monitorStartedAt).toISOString(),
      duration_seconds:Math.floor((Date.now()-monitorStartedAt)/1000),segment_seconds:300,segment_count:3,
    },
  })

  return {
    async get_pc_app_status(appId:string) {
      await delay()
      const apps:Record<string,{name:string;install_dir:string}> = {
        'neewer-control-center':{name:'NEEWER Control Center',install_dir:'C:\\Neewer Control Center\\Neewer'},
        'neewer-teleprompter':{name:'NEEWER Teleprompter',install_dir:'C:\\Neewer Teleprompter'},
      }
      const item=apps[appId]
      if (!item) return {ok:false,state:'not_installed',name:'',install_dir:'',log_dir:'',message:'未找到应用'}
      return {ok:true,state:'found',name:item.name,install_dir:item.install_dir,
        log_dir:item.install_dir+'\\log',message:'日志目录可用 · 演示数据'}
    },
    async get_pc_app_details(appId:string) {
      await delay()
      const item=appId==='neewer-teleprompter'
        ? {name:'NEEWER Teleprompter',install_dir:'C:\\Neewer Teleprompter',exe:'NEEWER Teleprompter.exe',version:'2.3'}
        : appId==='neewer-control-center'
          ? {name:'NEEWER Control Center',install_dir:'C:\\Neewer Control Center\\Neewer',exe:'NEEWER Control Center.exe',version:'1.11'} : null
      if (!item) return {ok:false,state:'not_installed',app_id:appId,name:'',install_dir:'',executable_path:'',process_id:0,process_state:'unknown',product_name:'',display_version:'',file_version:'',product_version:'',windows_version:'',windows_build:'',architecture:'',message:'未找到应用'}
      return {ok:true,state:'found',app_id:appId,name:item.name,install_dir:item.install_dir,executable_path:item.install_dir+'\\'+item.exe,process_id:18420,process_state:'running',product_name:item.name,display_version:item.version,file_version:item.version+'.0.0',product_version:item.version+'.0',windows_version:'Windows 11 Pro',windows_build:'26100',architecture:'x64',message:'应用信息可用 · 演示数据'}
    },
    async get_iris_projects() {
      await delay(140)
      return {ok:true,demo:true,items:['Neewer Home','Neewer Studio','Neewer Flash','Neewer Teleprompter','Neewer Mic','Neewer Control Center','Neewer Studio Tablet']}
    },
    async get_pc_zentao_products() {
      await delay()
      return {ok:true,demo:true,products:[
        {id:'20',name:'NEEWER Home'},
        {id:'21',name:'NEEWER Control Center'},
        {id:'22',name:'NEEWER Studio'},
      ]}
    },
    async get_pc_zentao_users() {
      await delay()
      return {ok:true,users:[{account:'tester',name:'测试用户'},{account:'dev1',name:'开发一号'}]}
    },
    async get_pc_log_files(appId:string) {
      await delay()
      return appId==='neewer-control-center' ? {ok:true,files:[...pcLogFiles]}
        : appId==='neewer-teleprompter' ? {ok:true,files:[...teleprompterLogFiles]}
        : {ok:false,files:[],message:'未找到应用'}
    },
    async stage_submission_image(dataUrl:string,name:string) {
      await delay()
      return {ok:true,item:{path:'D:\\Iris Demo\\submission_images\\'+crypto.randomUUID()+'.png',
        name,size:1024,width:220,height:160,preview_data:dataUrl}}
    },
    async discard_staged_submission_image(_path:string) {
      return {ok:true}
    },
    async preview_pc_log_excerpt(options:{app_id:string;file_id:string;occurred_at:string;keyword:string}) {
      await delay(280)
      const files=options.app_id==='neewer-teleprompter'?teleprompterLogFiles:pcLogFiles
      if (!files.some(file=>file.id===options.file_id)) return {ok:false,message:'日志文件不存在'}
      const time=options.occurred_at.replace('T',' ')
      return {ok:true,message:'演示片段',snapshot_id:'demo-preview',from:time,to:time,
        source_bytes:files.find(file=>file.id===options.file_id)?.size_bytes||0,excerpt_bytes:1260,
        record_count:4,collapsed_count:12,lines:[
          {time:time.slice(11),level:'Debug',message:'CSysBluetooth::write: [BLE] write before writeCharacteristic'},
          {time:time.slice(11),level:'Debug',message:'CSysBluetooth::write: [BLE] write after writeCharacteristic'},
          {time:time.slice(11),level:'Debug',message:'onCharacteristicChanged: Characteristic Changed'},
          {time:time.slice(11),level:'Debug',message:options.keyword ? '匹配关键词：'+options.keyword : '连续事件已按时间窗口整理'},
        ]}
    },
    async submit_pc_log_analysis(options:{app_id:string;file_id:string;snapshot_id:string;template_name:string;project_name:string;system_prompt:string;additional_context:string;supplemental_images:Array<{path:string;role:string}>}) {
      await delay(180)
      if (!options.snapshot_id) return {ok:false,message:'日志快照不存在'}
      if (options.supplemental_images.length > 5) return {ok:false,message:'补充图片不能超过 5 张'}
      const submissionId='iris-pc-demo-'+Date.now()
      const attachments=[{category:'log',role:'source_log',fileName:options.file_id,mediaType:'text/plain',size:1260,sha256:''},
        ...options.supplemental_images.map((image,index)=>({category:'screenshot',role:image.role,
          fileName:`${image.role==='expected_screenshot'?'expected':'actual'}_${index+1}.png`,mediaType:'image/png',size:0,sha256:''}))]
      pcAnalysis.set(submissionId,{createdAt:Date.now(),response:{ok:true,submissionId,status:'queued',analysis_status:'queued',echo:true,
        product:{id:1,name:options.project_name},attachments,message:'日志已进入分析队列',analysis_endpoint:'mock'}})
      return pcAnalysis.get(submissionId)!.response
    },
    async get_pc_log_analysis(submissionId:string) {
      await delay(80)
      const entry=pcAnalysis.get(submissionId)
      if (!entry) return {ok:false,message:'分析任务不存在'}
      if (Date.now()-entry.createdAt<650) return entry.response
      entry.response={...entry.response,status:'awaiting_confirmation',analysis_status:'awaiting_confirmation',decisionStatus:'awaiting_confirmation',message:'分析完成，请人工确认是否提单',analysis:{analysisType:'ai',title:'[Test] NCC 日志中的异常事件',summary:'根据所选时间范围的 Windows 日志生成的演示分析结果。',actualResult:'日志中出现异常事件，具体影响需人工确认。',expectedResult:'应用应保持正常运行并完成对应操作。',suspectedCause:'日志证据显示相关模块调用异常，根因待人工结合现场复核。',steps:['复现问题并记录发生时间','查看 NEEWER Control Center 对应日志片段'],confidence:.82,assignedTo:'待人工确认'}}
      return entry.response
    },
    async get_config() { await delay(); return {...config} },
    async set_debug_version(version:string) {
      await delay()
      config = {...config,current_version:String(version||'').trim()}
      updateState = {...updateState,current_version:config.current_version,status:'idle',message:'尚未检查更新'}
      return {ok:true,current_version:config.current_version}
    },
    async enable_debug_mode() {
      config = {...config,debug_version_editable:true}
      return {...config,ok:true,message:'调试模式已开启'}
    },
    async disable_debug_mode() {
      config = {...config,debug_version_editable:false}
      return {...config,ok:true,message:'调试模式已关闭'}
    },
    async save_config(patch:Record<string,unknown>) {
      if(patch.device_assets_enabled){monitorActive=false;externalSerial=""}
      config = {...config,...patch}
      if ('ui_scale' in patch) {
        const raw = String(patch.ui_scale ?? 'auto').trim().toLowerCase()
        config.effective_ui_scale = raw === 'auto' ? 1 : (Number(raw) || 1)
      }
      return {...config,ok:true}
    },
    async get_clipboard_history(query='') {
      await delay(50)
      const normalized = String(query).trim().toLowerCase()
      return normalized ? clips.filter(item=>item.text.toLowerCase().includes(normalized)) : [...clips]
    },
    async copy_clipboard_item() { return {ok:true,message:'演示记录已复制'} },
    async paste_clipboard_item() { return {ok:true,pasted:false,message:'演示记录已复制'} },
    async delete_clipboard_item(id:string) {
      const idx = clips.findIndex(item => item.id === id)
      if (idx >= 0) clips.splice(idx, 1)
      return {ok:idx >= 0, message:idx >= 0 ? '已删除记录' : '记录不存在'}
    },
    async hide_clipboard_popup() { return {ok:true} },
    async clear_clipboard_history() { return {ok:true,message:'演示记录已清空'} },
    async get_android_devices() { await delay(); return {ok:true,devices:[...devices],output_dir:'D:\\Iris Demo'} },
    async get_android_device_info(serial:string) {
      await delay()
      return {ok:true as const,foreground_app:serial===devices[0].serial?{package:'com.neewer.home',version:'3.2.1'}:null}
    },
    async get_android_submission_precondition(serial:string,templateName:string) {
      await delay(50)
      const name = String(templateName||'').trim().toLowerCase()
      if (!serial || !name.includes('home')) return {ok:true,matched:false}
      const device = devices.find(item=>item.serial===serial)
      if (!device?.android_version) return {ok:true,matched:false}
      const model = String(device.model||'').trim()
      const osLabel = `Android ${device.android_version}`
      return {ok:true,matched:true,packageName:'com.neewer.home',testVersion:'3.2.1',osVersion:model?`${model} / ${osLabel}`:osLabel}
    },
    async get_android_device_imeis(serial:string) {
      await delay()
      return {ok:true as const,imeis:serial===devices[0].serial?['490154203237518','123456789012347']:[]}
    },
    async copy_device_identifier(value:string) { await navigator.clipboard.writeText(value); return {ok:true} },
    async get_android_log_apps() { await delay(70); return {ok:true,apps:[...applications]} },
    async get_android_log_records(serial:string) {
      await delay(70)
      const records = serial===devices[0].serial ? logRecords : logRecords.slice(1).map(item=>({...item,device:serial,device_name:'Xiaomi 15'}))
      return {ok:true,records}
    },
    async get_release_latest(project:string,channel:string) { await delay(120); const artifact=releaseArtifacts.find(item=>item.project===project&&item.channel===channel)||null; return {ok:true,artifact} },
    async get_release_token_settings() { await delay(50); return config.debug_version_editable?{ok:true,configured:releaseTokenConfigured,source:releaseTokenConfigured?'saved':'none'}:{ok:false,message:'仅调试模式可查看或修改测试包令牌配置'} },
    async save_release_token(token:string) {
      await delay(80)
      if(!config.debug_version_editable) return {ok:false,message:'仅调试模式可修改测试包令牌配置'}
      if(/\s/.test(token.trim())) return {ok:false,message:'令牌不能包含空白字符'}
      releaseTokenConfigured=!!token.trim()
      return {ok:true,configured:releaseTokenConfigured,source:releaseTokenConfigured?'saved':'none',message:releaseTokenConfigured?'测试包读取令牌已保存并立即生效':'已清除本地令牌配置'}
    },
    async get_release_history(project:string,channel:string) { await delay(120); return {ok:true,items:releaseArtifacts.filter(item=>item.project===project&&item.channel===channel)} },
    async get_release_detail(id:string) { await delay(60); const artifact=releaseArtifacts.find(item=>item.id===id); return artifact?{ok:true,artifact}:{ok:false,message:'演示测试包不存在'} },
    async get_release_download_state() { return currentReleaseDownloadState() },
    async download_release(id:string) { const artifact=releaseArtifacts.find(item=>item.id===id); if(!artifact)return {ok:false,message:'演示测试包不存在'}; releaseDownloadStartedAt=Date.now(); releaseDownloadState={ok:true,status:'downloading',message:'正在下载测试包',operation_id:crypto.randomUUID(),operation:'download',artifact_id:artifact.id,artifact,serial:'',bytes_received:0,total_bytes:Number(artifact.size||1),progress:0,path:''}; return currentReleaseDownloadState() },
    async install_release(id:string,serial:string) { const artifact=releaseArtifacts.find(item=>item.id===id); if(!artifact||!serial)return {ok:false,message:'请先选择测试包和设备'}; releaseDownloadStartedAt=Date.now(); releaseDownloadState={ok:true,status:'installing',message:'正在安装测试包',operation_id:crypto.randomUUID(),operation:'install',artifact_id:artifact.id,artifact,serial,bytes_received:0,total_bytes:Number(artifact.size||1),progress:0,path:''}; return currentReleaseDownloadState() },
    async open_release_download_dir() { return {ok:true,message:'演示下载目录'} },
    async get_device_tool_state() { return deviceToolState() },
    async get_window_visibility() { return {ok:true,visible:document.visibilityState!=='hidden'} },
    async start_android_monitor(serial:string) { monitorSerial=serial;monitorActive=true; return {...deviceToolState(),message:'演示监听已启动'} },
    async stop_android_monitor() { await delay(900); monitorActive=false; return {...deviceToolState(),session_id:'mock-session-current'} },
    async confirm_android_monitor_bug() { await delay(30); return {ok:true,message:'演示监听记录已确认'} },
    async confirm_android_monitor_analysis(submissionId:string, action:'create_bug'|'reanalyze', _requestId:string, analysisRevision:number, remark='', _analysisEndpoint='', editedSteps:string[]|null=null, editedActualResult:string|null=null, editedExpectedResult:string|null=null) {
      await delay(180)
      return {
        ok:true, submissionId, submission_id:submissionId, status:'analyzed', analysis_status:'analyzed',
        decisionStatus:action==='create_bug'?'created':'awaiting_confirmation', analysisRevision:action==='create_bug'?analysisRevision:analysisRevision+1,
        analysis:{title:'演示分析结果',summary:remark||'演示模式分析结果',steps:['打开设备页','点击连接'],actualResult:'演示实际结果',expectedResult:'演示预期结果'},
        ...(action==='create_bug' && editedSteps!==null ? {editedSteps:[...editedSteps]} : {}),
        ...(action==='create_bug' && editedExpectedResult!==null ? {editedExpectedResult} : {}),
        ...(action==='create_bug' && editedActualResult!==null ? {editedActualResult} : {}),
        ...(action==='create_bug'?{outcome:{action:'create_bug',title:'演示缺陷',bugId:4638,bugUrl:'https://zentao.example.test/bug-view-4638.html'}}:{}),
      }
    },
    async discard_android_monitor() { return {ok:true,message:'演示监听数据已清理'} },
    async start_android_screen_mirror(serial:string) {
      return {ok:false,active:false,ready:false,serial,backend:'browser-mock',error:'浏览器演示模式不提供实时手机画面'}
    },
    async stop_android_screen_mirror(serial:string) { return {ok:true,active:false,ready:false,serial} },
    async start_external_scrcpy(serial:string) { externalSerial=serial;return {ok:true,active:true,serial,pid:0,message:'演示分离画面已打开'} },
    async get_external_scrcpy_state() { return {ok:true,active:false,serial:'',pid:0,message:'演示分离画面'} },
    async stop_external_scrcpy() { externalSerial="";return {ok:true,active:false,message:'演示分离画面已停止'} },
    async toggle_android_screen_power() { return {ok:true,message:'演示模式：已切换屏幕电源'} },
    async get_screenshot_history() { return [] },
    async open_submission_image() { return {ok:false,message:'请在 Windows 桌面应用中使用系统图片查看器'} },
    async open_monitor_frame() { return {ok:false,message:'请在 Windows 桌面应用中使用系统图片查看器'} },
    async check_zentao_session() { return {configured:false,status:'unconfigured',message:'演示模式未配置禅道'} },
    async reconnect_zentao_session() { return {configured:false,status:'unconfigured'} },
    async get_zentao_config() { return {ok:true,address:'https://zentao.example.test',username:'demo.qa',password:''} },
    async validate_zentao_config() { await delay(300); return {ok:true,message:'演示连接验证成功'} },
    async save_zentao_config() { await delay(200); return {ok:true,message:'演示配置已保存'} },
    async get_environment_status() {
      await delay(180)
      return {ok:true,winget_available:true,ios_patch_installed:false,tools:[
        {key:'adb',name:'Android Debug Bridge',available:true,path:'C:\\Android\\adb.exe',installing:false,error:''},
        {key:'scrcpy',name:'scrcpy',available:true,path:'v5.0.1 · %LOCALAPPDATA%\\Iris\\Tools\\scrcpy\\scrcpy.exe',installing:false,error:'',uninstallable:true,version:'5.0.1'},
        {key:'ffmpeg',name:'FFmpeg',available:false,path:'',installing:false,error:'演示：尚未安装',uninstallable:false,version:''},
        {key:'ios_patch',name:'iOS 扩展补丁包',available:false,path:'',installing:false,error:'未安装',uninstallable:false,version:''},
      ]}
    },
    async uninstall_environment_tool(tool:string) {
      await delay(200)
      return {ok:true,key:tool,message:`演示模式：已卸载 ${tool}`}
    },
    async get_ios_patch_status() {
      await delay(120)
      return {ok:true,installed:false,installed_version:'',install_dir:'',executable_path:'',apple_service_available:false,apple_service_detail:'',apple_service_error:'',remote_available:true,remote_version:'0.2.9',remote_size:128000,remote_source:'z-drive',remote_description:'演示：iOS 扩展补丁包',remote_error:'',update_available:false,busy:false}
    },
    async install_ios_patch() {
      await delay(300)
      return {ok:true,installed:true,installed_version:'0.2.9',install_dir:'%LOCALAPPDATA%\\Iris\\Tools\\ios-pack',executable_path:'Iris.AirPlay.exe',apple_service_available:true,apple_service_detail:'演示服务可用',apple_service_error:'',remote_available:true,remote_version:'0.2.9',remote_size:128000,remote_source:'z-drive',remote_description:'',remote_error:'',update_available:false,busy:false,message:'演示模式：已安装 iOS 补丁包'}
    },
    async uninstall_ios_patch() {
      await delay(200)
      return {ok:true,installed:false,installed_version:'',install_dir:'',executable_path:'',apple_service_available:false,apple_service_detail:'',apple_service_error:'',remote_available:true,remote_version:'0.2.9',remote_size:128000,remote_source:'z-drive',remote_description:'',remote_error:'',update_available:false,busy:false,message:'演示模式：已卸载 iOS 补丁包'}
    },
    async get_ios_hotspot_status(serial:string) {
      await delay(120)
      return {ok:true,supported:true,active:true,ssid:'Iris-Hotspot-Demo',band:'2.4GHz',wifi_qr:'WIFI:T:WPA;S:Iris-Hotspot-Demo;P:12345678;;',client_count:0,ios_client_count:0,matched:false,match_reason:'not_connected',matched_ip:'',serial,log_only:false,mirror_ready:false,message:'',error:''}
    },
    async set_ios_log_only_mode(serial:string,enabled=true) {
      await delay(100)
      monitorSerial=enabled?serial:''
      monitorActive=enabled
      return {ok:true,serial,log_only:enabled,message:enabled?'演示模式：已进入仅抓日志模式':'演示模式：已切换回屏幕镜像引导',monitor:deviceToolState().monitor}
    },
    async get_update_state() { return currentUpdateState() },
    async check_for_update() { await delay(320); updateState={ok:true,status:'available',message:'发现新版本 0.3.0',current_version:'0.2.0',available_version:'0.3.0',release_notes:['优化后台更新流程','修复已知问题'],mandatory:false,bytes_received:0,total_bytes:18*1024*1024,progress:0,update_endpoint:''}; return currentUpdateState() },
    async download_update() { updateDownloadStartedAt=Date.now(); updateState={...updateState,status:'downloading',message:'正在下载更新',bytes_received:0,progress:0}; return currentUpdateState() },
    async schedule_update() { updateState={...updateState,status:'scheduled',message:'更新将在下次启动时生效',bytes_received:updateState.total_bytes,progress:100}; return currentUpdateState() },
    async apply_update() { return {ok:true,message:'演示模式不会重启'} },
    async open_device_output_dir() { return {ok:true,message:'演示目录'} },
    async open_url() { return {ok:true} },
    async get_online_themes() {
      await delay(140)
      return {
        ok:true,
        items:[
          {id:'classic',name:'经典',description:'简洁面板与 Windows 原生毛玻璃',version:'4.0.0',size:73648,sha256:'4'.repeat(64),downloadUrl:'/iris/themes/classic.iristheme',previewUrl:'/src/themes/classic/assets/preview-light.svg',previewUrls:{dark:'/src/themes/classic/assets/preview-dark.svg',light:'/src/themes/classic/assets/preview-light.svg'}},
          {id:'coast',name:'海岛',description:'海浪、岸线、鸟、船、树的动态场景',version:'4.0.0',size:2988950,sha256:'1'.repeat(64),downloadUrl:'/iris/themes/coast.iristheme',previewUrl:'/src/themes/coast/assets/preview-light.svg',previewUrls:{dark:'/src/themes/coast/assets/preview-dark.svg',light:'/src/themes/coast/assets/preview-light.svg'}},
          {id:'lotus',name:'莲',description:'莲影为底，墨青与藕粉的静色主题',version:'1.0.0',size:275190,sha256:'2'.repeat(64),downloadUrl:'/iris/themes/lotus.iristheme',previewUrl:'/src/themes/lotus/assets/preview-light.webp',previewUrls:{dark:'/src/themes/lotus/assets/preview-dark.webp',light:'/src/themes/lotus/assets/preview-light.webp'}},
        ],
      }
    },
    async install_online_theme(id:string) {
      await delay(280)
      return {ok:true,id,version:'1.0.0',hash:'0'.repeat(64)}
    },
    async minimize_window() { return {ok:true} },
    async close_window() { return {ok:true} },
    async toggle_fullscreen() { return {ok:true,fullscreen:false} },
    async complete_window_transition() { return {ok:true} },
    async set_separate_screen_mode(enabled:boolean) { return {ok:true,separate_screen:enabled,duration:0} },
  }
}

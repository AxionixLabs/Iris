import {version as frontendVersion} from '../../package.json'
import { defaultAiPromptTemplate } from '../app/config'
import type { AndroidDevice, AndroidLogApp, Clip, DeviceLogRecord, DeviceToolState, ReleaseArtifact, ReleaseDownloadState, UpdateState } from '../domain/types'

const delay = (milliseconds = 90) => new Promise(resolve => window.setTimeout(resolve, milliseconds))

const devices:AndroidDevice[] = [
  {
    serial:'MOCK-PIXEL-9-PRO', state:'device', manufacturer:'Google', brand:'google',
    model:'Pixel 9 Pro', product:'caiman', android_version:'16', sdk:'36',
    resolution:'1344 x 2992', battery:'87%', storage:'92.4 GB / 128 GB', connection:'USB 3.2',
  },
  {
    serial:'192.168.50.28:5555', state:'device', manufacturer:'Xiaomi', brand:'xiaomi',
    model:'Xiaomi 15', product:'dada', android_version:'15', sdk:'35',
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
    application:'all',path:'D:\\DeskFlow Demo\\monitor-current',session_path:'D:\\DeskFlow Demo\\monitor-current',
    started_at:'今天 10:36',ended_at:'',duration_seconds:764,size_bytes:18_642_944,has_video:true,active:true,
  },
  {
    id:'mock-monitor-previous',kind:'monitor',device:devices[0].serial,device_name:'Google Pixel 9 Pro',
    application:'com.neewer.home',path:'D:\\DeskFlow Demo\\monitor-20261105-0952',session_path:'D:\\DeskFlow Demo\\monitor-20261105-0952',
    started_at:'今天 09:52',ended_at:'今天 10:18',duration_seconds:1564,size_bytes:42_781_696,has_video:true,active:false,
  },
  {
    id:'mock-log-previous',kind:'log',device:devices[0].serial,device_name:'Google Pixel 9 Pro',
    application:'com.ss.android.ugc.aweme',path:'D:\\DeskFlow Demo\\logcat-20261104-1728.txt',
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

const initialConfig = {
  hotkey:'ctrl+shift+space', ai_submission_hotkey:'ctrl+shift+b', screenshot_hotkey:'ctrl+`',
  clipboard_hotkey:'ctrl+shift+v', startup_enabled:false, clipboard_history_limit:100,
  clipboard_history_width:100, screenshot_history_height:100, window_opacity:0, theme:'dark', theme_accent:'#DE7622', screenshot_output_dir:'D:\\DeskFlow Demo\\Screenshots',
  separate_screen_mode:false,
  analysis_endpoint_mode:'local', analysis_endpoint_effective_mode:'local',
  analysis_endpoint:'http://127.0.0.1:8011/submissions', packaged_application:false,
    current_version:frontendVersion, debug_version_editable:true,
  android_log_apps:applications, ai_prompt_templates:[defaultAiPromptTemplate],
  ai_last_prompt_template_id:defaultAiPromptTemplate.id,
  submission_recording_radius_seconds:15,
  submission_echo:true,
  font_app_title_size:14, font_app_title_bold:true, font_feature_title_size:25,
  font_feature_title_bold:true, font_feature_body_size:12, font_feature_body_bold:false,
  font_description_size:10, font_description_bold:false,
}

export const createBrowserMockApi = ():Record<string,(...args:any[])=>Promise<any>> => {
  let config = {...initialConfig}
  const monitorStartedAt = Date.now() - 764_000
  let monitorActive = false
  let updateDownloadStartedAt = 0
  let releaseDownloadStartedAt = 0
  let releaseTokenConfigured = false
  let releaseDownloadState:ReleaseDownloadState = {ok:true,status:'idle',message:'',operation_id:'',operation:'download',artifact_id:'',serial:'',bytes_received:0,total_bytes:0,progress:0,path:''}
  const currentReleaseDownloadState = () => {
    if (releaseDownloadState.status==='downloading' || releaseDownloadState.status==='installing') {
      const progress = Math.min(100,Math.floor((Date.now()-releaseDownloadStartedAt)/18))
      if (progress>=100) releaseDownloadState = {...releaseDownloadState,status:'success',message:releaseDownloadState.operation==='install'?'演示测试包已安装到设备':'演示测试包已下载到电脑',bytes_received:releaseDownloadState.total_bytes,progress:100,path:`D:\\DeskFlow Demo\\TestPackages\\${releaseDownloadState.artifact?.fileName||'test.apk'}`}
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
    ok:true,
    adb_available:true,
    output_dir:'D:\\DeskFlow Demo',
    log:{active:false,device:'',path:'',started_at:''},
    recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},
    monitor:{
      active:monitorActive,pending:false,capture_healthy:true,device:devices[0].serial,
      device_name:'Google Pixel 9 Pro',path:'D:\\DeskFlow Demo\\monitor-current',
      session_path:'D:\\DeskFlow Demo\\monitor-current',session_id:'mock-session-current',
      started_at:new Date(monitorStartedAt).toISOString(),
      duration_seconds:Math.floor((Date.now()-monitorStartedAt)/1000),segment_seconds:300,segment_count:3,
    },
  })

  return {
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
      config = {...config,...patch}
      return {...config,ok:true}
    },
    async get_clipboard_history(query='') {
      await delay(50)
      const normalized = String(query).trim().toLowerCase()
      return normalized ? clips.filter(item=>item.text.toLowerCase().includes(normalized)) : [...clips]
    },
    async copy_clipboard_item() { return {ok:true,message:'演示记录已复制'} },
    async clear_clipboard_history() { return {ok:true,message:'演示记录已清空'} },
    async get_android_devices() { await delay(); return {ok:true,devices:[...devices],output_dir:'D:\\DeskFlow Demo'} },
    async get_android_log_apps() { await delay(70); return {ok:true,apps:[...applications]} },
    async get_android_log_records(serial:string) {
      await delay(70)
      const records = serial===devices[0].serial ? logRecords : logRecords.slice(1).map(item=>({...item,device:serial,device_name:'Xiaomi 15'}))
      return {ok:true,records}
    },
    async get_release_latest(project:string,channel:string) { await delay(120); const artifact=releaseArtifacts.find(item=>item.project===project&&item.channel===channel); return artifact?{ok:true,artifact}:{ok:false,message:'暂无可用测试包'} },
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
    async start_android_monitor() { monitorActive=true; return {...deviceToolState(),message:'演示监听已启动'} },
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
    async start_external_scrcpy(serial:string) { return {ok:true,active:true,serial,pid:0,message:'演示分离画面已打开'} },
    async get_external_scrcpy_state() { return {ok:true,active:false,serial:'',pid:0,message:'演示分离画面'} },
    async stop_external_scrcpy() { return {ok:true,active:false,message:'演示分离画面已停止'} },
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
      return {ok:true,winget_available:true,tools:[
        {key:'adb',name:'Android Debug Bridge',available:true,path:'C:\\Android\\adb.exe',installing:false,error:''},
        {key:'scrcpy',name:'scrcpy',available:true,path:'C:\\Tools\\scrcpy.exe',installing:false,error:''},
        {key:'ffmpeg',name:'FFmpeg',available:false,path:'',installing:false,error:'演示：尚未安装'},
      ]}
    },
    async get_update_state() { return currentUpdateState() },
    async check_for_update() { await delay(320); updateState={ok:true,status:'available',message:'发现新版本 0.3.0',current_version:'0.2.0',available_version:'0.3.0',release_notes:['优化后台更新流程','修复已知问题'],mandatory:false,bytes_received:0,total_bytes:18*1024*1024,progress:0,update_endpoint:''}; return currentUpdateState() },
    async download_update() { updateDownloadStartedAt=Date.now(); updateState={...updateState,status:'downloading',message:'正在下载更新',bytes_received:0,progress:0}; return currentUpdateState() },
    async schedule_update() { updateState={...updateState,status:'scheduled',message:'更新将在下次启动时生效',bytes_received:updateState.total_bytes,progress:100}; return currentUpdateState() },
    async apply_update() { return {ok:true,message:'演示模式不会重启'} },
    async open_device_output_dir() { return {ok:true,message:'演示目录'} },
    async open_url() { return {ok:true} },
    async minimize_window() { return {ok:true} },
    async close_window() { return {ok:true} },
    async toggle_fullscreen() { return {ok:true,fullscreen:false} },
    async complete_window_transition() { return {ok:true} },
    async set_separate_screen_mode(enabled:boolean) { return {ok:true,separate_screen:enabled,duration:0} },
  }
}

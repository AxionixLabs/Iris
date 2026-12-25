/**
 * 原生宿主 RPC 桥与全局窗口回调类型声明及等待封装。
 * 生产环境通过 window.irisNative.api 与 WinForms/WebView2 通信，开发模式回退到 browserMock。
 */
import { createBrowserMockApi } from './browserMock'
import type { Annotation, Selection, MainTab, SubmissionTask, ReleaseArtifact, ReleaseChannel, ReleaseDownloadState, ReleaseProject } from '../domain/types'

type ReleaseFailure = {ok:false;message:string}
export type ThemeBundleApi={
 get_theme_packages:()=>Promise<{ok:boolean;items?:import('../themes/types').ThemePackageSummary[];message?:string}>
 get_online_themes:()=>Promise<{ok:boolean;items?:import('../themes/types').OnlineThemeItem[];message?:string}>
 install_online_theme:(id:string)=>Promise<{ok:boolean;id?:string;version?:string;hash?:string;items?:import('../themes/types').ThemePackageSummary[];message?:string}>
 import_theme_package:()=>Promise<{ok:boolean;cancelled?:boolean;message?:string}>
 export_theme_package:(id:string)=>Promise<{ok:boolean;cancelled?:boolean;message?:string}>
 delete_theme_package:(id:string)=>Promise<{ok:boolean;items?:import('../themes/types').ThemePackageSummary[];fallback_to_classic?:boolean;message?:string}>
}
export type ReleaseTokenSettings = {ok:boolean;configured?:boolean;source?:'saved'|'environment'|'none';message?:string}
export type ReleaseNativeApi = {
  get_release_token_settings:()=>Promise<ReleaseTokenSettings>
  save_release_token:(token:string)=>Promise<ReleaseTokenSettings>
  get_release_latest:(project:ReleaseProject,channel:ReleaseChannel)=>Promise<{ok:true;artifact:ReleaseArtifact|null}|ReleaseFailure>
  get_release_history:(project:ReleaseProject,channel:ReleaseChannel,limit:number)=>Promise<{ok:true;items:ReleaseArtifact[]}|ReleaseFailure>
  get_release_detail:(id:string)=>Promise<{ok:true;artifact:ReleaseArtifact}|ReleaseFailure>
  get_release_download_state:()=>Promise<ReleaseDownloadState>
  download_release:(id:string)=>Promise<ReleaseDownloadState|ReleaseFailure>
  install_release:(id:string,serial:string)=>Promise<ReleaseDownloadState|ReleaseFailure>
  open_release_download_dir:()=>Promise<{ok:boolean;message?:string}>
}
export type WindowTransitionOptions = {background:string;reducedMotion:boolean}
export type WindowFullscreenResult = {ok:boolean;fullscreen:boolean;scale?:number;transition_id?:string;width?:number;height?:number;message?:string}
export type WindowTransitionNativeApi = {
  toggle_fullscreen:(options?:WindowTransitionOptions)=>Promise<WindowFullscreenResult>
  complete_window_transition:(transitionId:string)=>Promise<{ok:boolean;message?:string}>
}
export type IrisProjectsApi = {
  get_iris_projects:()=>Promise<{ok:boolean;items?:string[];demo?:boolean;message?:string}>
}
export type ScreenshotNativeApi = {
  /** png 为空时由宿主核对本次截图 ID，并直接裁剪原图。 */
  copy_screenshot:(png:string,historyId:string,annotations:Annotation[],selection:Selection,captureId:string)=>Promise<{ok:boolean;message?:string;history_id?:string}>
  /** 选区位置和宽度相对于整个截图窗口的比例，原生端换算为虚拟桌面坐标。 */
  pin_screenshot:(png:string,left:number,top:number,width:number)=>Promise<{ok:boolean;message?:string}>
}
export type AndroidDeviceInfo = {
  foreground_app?:{package:string;version:string} | null
}
export type DeviceAsset = {
  id:string; systemAssetId:string; version:number; category:string; createdAt:string
  brand?:string;model?:string;osVersion?:string;internalUse?:string
  userId?:string;userName?:string;borrowType?:string;borrowedAt?:string;dueDate?:string;overdueDays?:number;isOverdue?:boolean
}
export type AssetAction =
  | {action:'lookup';imei:string}
  | {action:'report';serial:string;imei:string;brand?:string;model?:string;osVersion?:string;internalUse:string}
  | {action:'return';id:string;version:number}
export type AssetResponse = {ok:false;message:string;status?:number}
  | {ok:true;data:DeviceAsset|{count:number;matches:DeviceAsset[]}}
type DeviceInfoApi = {
  // 手动操作传入点击时的连接编号，防止重连后执行旧请求。
  start_android_screen_mirror:(serial:string,manualRevision?:number)=>Promise<import('../domain/types').ScreenMirrorState>
  start_external_scrcpy:(serial:string,name:string,manualRevision?:number)=>Promise<import('../domain/externalScrcpy').ExternalScrcpyState>
  start_android_monitor:(serial:string,name:string,packages:string[],manualRevision?:number)=>Promise<{ok:boolean;message?:string}>
  stop_android_monitor:(serial?:string,manualRevision?:number)=>Promise<{ok:boolean;message?:string;session_id?:string}>
  device_asset_request:(serial:string,revision:number,action:AssetAction)=>Promise<AssetResponse>
  get_android_device_imeis:(serial:string)=>Promise<{ok:true;imeis:string[]}|{ok:false;message:string}>
  get_android_device_info:(serial:string)=>Promise<({ok:true}&AndroidDeviceInfo)|{ok:false;message:string}>
  get_android_submission_precondition:(serial:string,templateName:string)=>Promise<{ok:boolean;matched:boolean;packageName?:string;testVersion?:string;osVersion?:string}>
  get_ios_patch_status:(checkRemote?:boolean)=>Promise<import('../domain/types').IosPatchStatus>
  install_ios_patch:()=>Promise<import('../domain/types').IosPatchStatus>
  uninstall_ios_patch:()=>Promise<import('../domain/types').IosPatchStatus>
  uninstall_environment_tool:(tool:string)=>Promise<{ok:boolean;key?:string;message?:string}>
  get_ios_hotspot_status:(serial:string,autoStart?:boolean)=>Promise<import('../domain/types').IosHotspotStatus>
  set_ios_log_only_mode:(serial:string,enabled?:boolean)=>Promise<{ok:boolean;serial?:string;log_only?:boolean;message?:string;monitor?:import('../domain/types').MonitorTask}>
  copy_device_identifier:(value:string)=>Promise<{ok:boolean}>
  paste_clipboard_item:(id:string)=>Promise<{ok:boolean;pasted?:boolean;message?:string}>
  delete_clipboard_item:(id:string)=>Promise<{ok:boolean;message?:string}>
  hide_clipboard_popup:()=>Promise<{ok:boolean}>
}
export type NativeApi = Record<string, (...args:any[]) => Promise<any>> & Partial<DeviceInfoApi & ScreenshotNativeApi & ReleaseNativeApi & WindowTransitionNativeApi & ThemeBundleApi & IrisProjectsApi>
// 设备提单 RPC 末尾可选布尔参数：传入 false 表示明确忽略默认视频抽帧，原生宿主不得自动补帧兜底。
export type DeviceSubmissionFrameChoice = boolean
export type RecordsDialogMode = 'submission-records' | 'device-logs'
export type WorkflowEvent =
  | {kind:'submission-task-changed';task:SubmissionTask;replace_submission_id?:string}
  | {kind:'submission-refresh-requested';submission_id:string}
  | {kind:'submission-refresh-state';submission_ids:string[]}
  | {kind:'submission-retry-requested';submission_id:string}
  | {kind:'submission-retry-state';submission_ids:string[]}
  | {kind:'submission-status-summary';analyzing_count:number;pending_confirmation_count:number}
  | {kind:'device-log-records-changed';device_serial:string}
export type HostVisibilityState = {visible:boolean;app_focused?:boolean;resizing?:boolean;revision?:number}
export type DeviceTasksChangedMessage = {kind:'device-tools-changed';state?:import('../domain/types').DeviceToolState;external_scrcpy?:import('../domain/externalScrcpy').ExternalScrcpyState}

type ScreenshotBufferEvent = {
  getBuffer:()=>ArrayBuffer
  additionalData:{capture_id:string;width:number;height:number}
}

export function listenForScreenshotFrames() {
  const webview = window.chrome?.webview
  if (!webview) return
  const receive = (event:ScreenshotBufferEvent) => {
    const pixels = event.getBuffer()
    try {
      const frame = event.additionalData
      if (!frame?.capture_id || !window.openScreenshot) return
      const url = URL.createObjectURL(new Blob([pixels], {type:'image/bmp'}))
      window.openScreenshot(url, '', frame)
    } finally {
      webview.releaseBuffer(pixels)
    }
  }
  webview.addEventListener('sharedbufferreceived', receive)
  return () => webview.removeEventListener('sharedbufferreceived', receive)
}

declare global {
  interface Window {
    irisNative?: { api:NativeApi }
    chrome?: { webview?: {
      postMessage:(message:unknown)=>void
      addEventListener(type:'message',listener:(event:MessageEvent)=>void):void
      removeEventListener(type:'message',listener:(event:MessageEvent)=>void):void
      addEventListener(type:'sharedbufferreceived',listener:(event:ScreenshotBufferEvent)=>void):void
      removeEventListener(type:'sharedbufferreceived',listener:(event:ScreenshotBufferEvent)=>void):void
      releaseBuffer:(buffer:ArrayBuffer)=>void
    } }
    openScreenshot?:(url?:string,path?:string,frame?:ScreenshotBufferEvent["additionalData"])=>void
    applyScreenshotStartupSelection?:(captureId:string,selection:{x:number;y:number;w:number;h:number})=>void
    openAiSubmission?:()=>void
    openSubmissionFeedback?:(submissionId:string,analysisEndpoint?:string)=>void
    focusSearch?:(reconnectDevice?:boolean,targetView?:MainTab)=>void
    restoreMain?:()=>void
  }
}

/** 开发模式下启用浏览器 Mock 接口，便于脱离原生宿主独立调试界面。 */
const browserMockApi = import.meta.env.DEV ? createBrowserMockApi() : undefined

/** 获取当前可用的原生或 Mock API 实例。 */
export const api = ():NativeApi|undefined => window.irisNative?.api ?? browserMockApi
export const hasApiMethod = (candidate:NativeApi|null|undefined,name:string):candidate is NativeApi =>
  !!candidate && typeof candidate[name] === 'function'

/** 等待原生宿主注入 irisNative 桥（监听 irisready 事件并轮询兜底）。 */
export const waitForApi = (timeoutMs=3000):Promise<NativeApi|null> => new Promise(resolve => {
  if (!window.irisNative && !browserMockApi) {
    resolve(null)
    return
  }
  const started = Date.now()
  let timer = 0
  let settled = false
  const finish = () => {
    if (settled) return
    const candidate = api()
    if (hasApiMethod(candidate,'get_config')) {
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('irisready',finish)
      resolve(candidate)
      return
    }
    if (Date.now()-started>=timeoutMs) {
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('irisready',finish)
      resolve(null)
      return
    }
    timer = window.setTimeout(finish,25)
  }
  window.addEventListener('irisready',finish,{once:false})
  finish()
})

/** 调用测试包管理相关原生 RPC，若宿主版本过旧则抛出中文提示。 */
export async function callReleaseApi<K extends keyof ReleaseNativeApi>(method:K,...args:Parameters<ReleaseNativeApi[K]>):Promise<Awaited<ReturnType<ReleaseNativeApi[K]>>> {
  const nativeApi = await waitForApi(3000)
  if (!hasApiMethod(nativeApi,method)) throw new Error('当前宿主不支持测试包功能，请重启更新后的 Iris')
  const invoke = nativeApi[method] as (...values:Parameters<ReleaseNativeApi[K]>)=>ReturnType<ReleaseNativeApi[K]>
  return await invoke(...args) as Awaited<ReturnType<ReleaseNativeApi[K]>>
}

import { createBrowserMockApi } from './browserMock'
import type { MainTab, SubmissionTask, ReleaseArtifact, ReleaseChannel, ReleaseDownloadState, ReleaseProject } from '../domain/types'

type ReleaseFailure = {ok:false;message:string}
export type ReleaseTokenSettings = {ok:boolean;configured?:boolean;source?:'saved'|'environment'|'none';message?:string}
export type ReleaseNativeApi = {
  get_release_token_settings:()=>Promise<ReleaseTokenSettings>
  save_release_token:(token:string)=>Promise<ReleaseTokenSettings>
  get_release_latest:(project:ReleaseProject,channel:ReleaseChannel)=>Promise<{ok:true;artifact:ReleaseArtifact}|ReleaseFailure>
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
export type StorageFile = {
  path:string
  name:string
  category:string
  size:number
  protected:boolean
  reason:string
}
export type StorageOverview = {
  ok:boolean
  message:string
  files:StorageFile[]
  total_bytes:number
  protected_bytes:number
  reclaimable_bytes:number
}
export type StorageCleanupResult = StorageOverview & {deleted_count:number}
export type StorageNativeApi = {
  get_storage_overview:()=>Promise<StorageOverview>
  cleanup_storage:()=>Promise<StorageCleanupResult>
}
export type IosMirrorMode = 'native' | 'wda'
export const iosMirrorBackend = (mode:IosMirrorMode) => mode === 'wda' ? 'ios-wda' : 'ios-native-window'

export type NativeApi = Record<string, (...args:any[]) => Promise<any>> & Partial<ReleaseNativeApi & WindowTransitionNativeApi & StorageNativeApi> & {
  phone_screenshot_pending?: () => Promise<any>
  phone_screenshot_history?:(device:string)=>Promise<import("../domain/types").ScreenshotHistoryItem[]>
  phone_screenshot_edit?:(id:string,annotations:unknown[],selection:unknown)=>Promise<{ok:boolean;message?:string}>
  phone_screenshot_select?:(device:string,ids:string[])=>Promise<{ok:boolean;message?:string}>
  phone_screenshot_stage?:(id:string,data:string,name:string)=>Promise<any>
  import_screenshot?:(data:string,device?:string)=>Promise<{ok:boolean; data?:string; width?:number; height?:number; history_id?:string; message?:string}>
  take_ios_mirror_screenshot?:(serial:string)=>Promise<{ok:boolean; data?:string; width?:number; height?:number; history_id?:string; error?:string}>
  renew_ios_wda_signing?:(serial:string)=>Promise<{ok:boolean; message?:string}>
  subscribe_canvas_device?:(serial:string,platform:'ios'|'android',lease:string)=>Promise<import('../domain/types').ScreenMirrorState>
  capture_canvas_device?:(serial:string,platform:'ios'|'android',lease:string)=>Promise<{ok:boolean;serial:string;data:string;timestamp:number}>
  unsubscribe_canvas_device?:(serial:string,platform:'ios'|'android',lease:string)=>Promise<{ok:boolean}>
  canvas_screen_control?:(serial:string,platform:'ios'|'android',payload:Record<string,unknown>,lease:string)=>Promise<{ok:boolean;message?:string}>
}
// Optional final boolean for device submission RPCs. False explicitly omits the
// default video frame; the native host must not regenerate it as a fallback.
export type DeviceSubmissionFrameChoice = boolean
export type RecordsDialogMode = 'submission-records' | 'device-logs'
export type WorkflowEvent =
  | {kind:'submission-task-changed';task:SubmissionTask}
  | {kind:'submission-refresh-requested';submission_id:string}
  | {kind:'submission-refresh-state';submission_ids:string[]}
  | {kind:'device-log-records-changed';device_serial:string}
export type HostVisibilityState = {visible:boolean;revision?:number}
export type DeviceTasksChangedMessage = {kind:'device-tools-changed';state?:import('../domain/types').DeviceToolState;external_scrcpy?:import('../domain/externalScrcpy').ExternalScrcpyState}

declare global {
  interface Window {
    __deskflowDialogParams?:string
    deskflowNative?: { api:NativeApi; platform?:'macos'|'windows' }
    chrome?: { webview?: {
      postMessage:(message:unknown)=>void
      addEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void
      removeEventListener:(type:'message',listener:(event:MessageEvent)=>void)=>void
    } }
    openScreenshot?:(url?:string,path?:string)=>void
    openClipboard?:()=>void
    openAiSubmission?:()=>void
    openSubmissionFeedback?:(submissionId:string,analysisEndpoint?:string)=>void
    focusSearch?:(reconnectDevice?:boolean,targetView?:MainTab)=>void
    restoreMain?:()=>void
    exitSeparateScreenMode?:()=>void
  }
}

const browserMockApi = import.meta.env.DEV ? createBrowserMockApi() : undefined

export const api = ():NativeApi|undefined => window.deskflowNative?.api ?? browserMockApi
export const hasApiMethod = (candidate:NativeApi|null|undefined,name:string):candidate is NativeApi =>
  !!candidate && typeof candidate[name] === 'function'

export const waitForApi = (timeoutMs=3000):Promise<NativeApi|null> => new Promise(resolve => {
  if (!window.deskflowNative && !browserMockApi) {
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
      window.removeEventListener('deskflowready',finish)
      resolve(candidate)
      return
    }
    if (Date.now()-started>=timeoutMs) {
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('deskflowready',finish)
      resolve(null)
      return
    }
    timer = window.setTimeout(finish,25)
  }
  window.addEventListener('deskflowready',finish,{once:false})
  finish()
})

export async function callReleaseApi<K extends keyof ReleaseNativeApi>(method:K,...args:Parameters<ReleaseNativeApi[K]>):Promise<Awaited<ReturnType<ReleaseNativeApi[K]>>> {
  const nativeApi = await waitForApi(3000)
  if (!hasApiMethod(nativeApi,method)) throw new Error('当前宿主不支持测试包功能，请重启更新后的 DeskFlow')
  const invoke = nativeApi[method] as (...values:Parameters<ReleaseNativeApi[K]>)=>ReturnType<ReleaseNativeApi[K]>
  return await invoke(...args) as Awaited<ReturnType<ReleaseNativeApi[K]>>
}

export async function callStorageApi<K extends keyof StorageNativeApi>(method:K):Promise<Awaited<ReturnType<StorageNativeApi[K]>>> {
  const nativeApi = await waitForApi(3000)
  if (!hasApiMethod(nativeApi,method)) throw new Error('当前宿主不支持存储管理，请更新并重启 DeskFlow')
  const invoke = nativeApi[method] as StorageNativeApi[K]
  return await invoke() as Awaited<ReturnType<StorageNativeApi[K]>>
}

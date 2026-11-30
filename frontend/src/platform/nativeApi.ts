import { createBrowserMockApi } from './browserMock'

export type IosMirrorMode = 'native' | 'wda'
export const iosMirrorBackend = (mode:IosMirrorMode) => mode === 'wda' ? 'ios-wda' : 'ios-native-window'

export type NativeApi = Record<string, (...args:any[]) => Promise<any>> & {
  phone_screenshot_pending?: () => Promise<any>
  phone_screenshot_history?:(device:string)=>Promise<import("../domain/types").ScreenshotHistoryItem[]>
  phone_screenshot_edit?:(id:string,annotations:unknown[],selection:unknown)=>Promise<{ok:boolean;message?:string}>
  phone_screenshot_select?:(device:string,ids:string[])=>Promise<{ok:boolean;message?:string}>
  phone_screenshot_stage?:(id:string,data:string,name:string)=>Promise<any>
  import_screenshot?:(data:string,device?:string)=>Promise<{ok:boolean; data?:string; width?:number; height?:number; history_id?:string; message?:string}>
  take_ios_mirror_screenshot?:(serial:string)=>Promise<{ok:boolean; data?:string; width?:number; height?:number; history_id?:string; error?:string}>
}

declare global {
  interface Window {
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
    focusSearch?:(reconnectDevice?:boolean)=>void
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

import { createBrowserMockApi } from './browserMock'
import type { MainTab, SubmissionTask } from '../domain/types'

export type NativeApi = Record<string, (...args:any[]) => Promise<any>>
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
    deskflowNative?: { api:NativeApi }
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

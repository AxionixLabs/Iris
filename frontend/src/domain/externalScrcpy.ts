/**
 * 外部独立 scrcpy 分离画面状态模型与失败提示解析规则。
 */

/** 原生宿主上报的外部 scrcpy 会话状态。 */
export type ExternalScrcpyState = {
  ok?:boolean
  active?:boolean
  serial?:string
  retrying?:boolean
  retry_exhausted?:boolean
  retry_attempt?:number
  message?:string
  error?:string
}

// 在上报连接异常前先等待原生宿主完成重试恢复；
// 已激活的会话优先于先前失败启动残留的错误信息。
export const externalScrcpyFailureMessage = (state:ExternalScrcpyState|null|undefined) => {
  if (state?.active) return ''
  if (state?.retrying) return ''
  if (state?.ok) return ''
  return String(state?.message||state?.error||'分离画面启动失败')
}

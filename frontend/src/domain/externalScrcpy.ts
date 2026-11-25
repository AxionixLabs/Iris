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

// Give native recovery a chance before reporting a connection problem. An active
// session takes precedence over any details left from a failed startup attempt.
export const externalScrcpyFailureMessage = (state:ExternalScrcpyState|null|undefined) => {
  if (state?.active) return ''
  if (state?.retrying) return ''
  if (state?.ok) return ''
  return String(state?.message||state?.error||'分离画面启动失败')
}

/**
 * 顶层渲染错误边界：捕获未处理的 React 渲染异常或懒加载分包失效错误。
 * 遇到动态模块加载失败时自动尝试单次重载以恢复最新构建资源；其余异常展示可操作的恢复界面。
 */
import {Component,type ErrorInfo,type ReactNode} from 'react'

type AppErrorBoundaryProps = {children:ReactNode}
type AppErrorBoundaryState = {error:Error|null}

const CHUNK_RELOAD_KEY = 'iris.chunkReloadAt'
const CHUNK_RELOAD_COOLDOWN_MS = 15000

function isChunkLoadError(error:unknown):boolean{
  const candidate = error as {name?:unknown;message?:unknown}|null
  const text = `${String(candidate?.name||'')} ${String(candidate?.message||error||'')}`
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk/i.test(text)
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps,AppErrorBoundaryState>{
  state:AppErrorBoundaryState = {error:null}

  static getDerivedStateFromError(error:Error):AppErrorBoundaryState{
    return {error}
  }

  componentDidCatch(error:Error,info:ErrorInfo){
    console.error('[Iris] Uncaught render error:',error,info)
    if(isChunkLoadError(error)){
      try{
        const now = Date.now()
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY)||'0')
        if(!Number.isFinite(last)||now-last>CHUNK_RELOAD_COOLDOWN_MS){
          sessionStorage.setItem(CHUNK_RELOAD_KEY,String(now))
          window.location.reload()
        }
      }catch{}
    }
  }

  private handleReload = ()=>{
    try{sessionStorage.removeItem(CHUNK_RELOAD_KEY)}catch{}
    window.location.reload()
  }

  private handleClose = ()=>{
    const api = window.irisNative?.api
    const dialogId = new URLSearchParams(window.location.search).get('dialogId')
    if(dialogId&&api?.close_webview_dialog){
      void api.close_webview_dialog(dialogId,{action:'closed'})
      return
    }
    if(api?.close_window)void api.close_window()
  }

  render(){
    if(!this.state.error)return this.props.children
    const message = this.state.error.message || '发生了未知的界面异常'
    return <div className="app-error-boundary" role="alert">
      <section className="app-error-boundary-card">
        <h2>页面渲染异常</h2>
        <p>{message}</p>
        <div className="app-error-boundary-actions">
          <button type="button" className="app-error-boundary-primary" onClick={this.handleReload}>重新加载</button>
          <button type="button" onClick={this.handleClose}>关闭窗口</button>
        </div>
      </section>
    </div>
  }
}

/** 系统级确认与状态弹窗集合：清空设备缓存、清空剪贴板、环境依赖检测及应用更新弹窗。 */
import {useEffect,useState} from 'react'
import {Loading,Progress} from '../controls/Loading'
import {Button} from '../controls/Button'
import { ArrowUpRight, CircleAlert, Download, HardDrive, PackageSearch, RefreshCw, Rocket, ShieldCheck, Smartphone, Terminal, Trash2, Video, X } from '../../themes/icons'

type SystemDialogsModel = Record<string, any>

export function SystemDialogs({model}:{model:SystemDialogsModel}) {
  const { cacheClearDialog, cacheClearBusy, setCacheClearDialog, clearDeviceCache, clipboardClearDialog, clipboardClearBusy, setClipboardClearDialog, clearClipboardHistory, clipboardClearStandalone, beginDialogDrag, closeClipboardClear, environmentDialog, activeTheme, activeThemeAccent, styleVariables, setEnvironmentDialog, environmentStatus, environmentLoading, environmentInstallBusy, environmentInstallProgress, installEnvironmentTool, uninstallEnvironmentTool, refreshEnvironmentStatus, updateDialog, updateState, formatFileSize, updateDialogBusy, setUpdateDialog, confirmUpdateDownload, deferPreparedUpdate, applyPreparedUpdate, confirmPreviewRestart } = model as any
  const [confirmUninstallKey, setConfirmUninstallKey] = useState('')
  useEffect(() => { if (!environmentDialog) setConfirmUninstallKey('') }, [environmentDialog])
  const dismissClipboardClear = () => { if (closeClipboardClear) closeClipboardClear(); else setClipboardClearDialog(false) }
  const previewRestart = updateDialog==='preview-restart-confirm'
  const restartConfirmation = previewRestart || updateDialog==='restart-confirm'
  const postponeRestart = () => {
    if (updateDialogBusy) return
    if (!previewRestart && updateState.status==='ready') void deferPreparedUpdate()
    else setUpdateDialog(null)
  }
  return <>
    {cacheClearDialog&&<div className="cache-clear-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!cacheClearBusy)setCacheClearDialog(false)}}>
      <section className="cache-clear-dialog" data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="cache-clear-dialog-title">
        <header><span className="cache-clear-dialog-icon"><Trash2 size={20}/></span><div><h2 id="cache-clear-dialog-title">清空设备缓存</h2><p>将删除本机设备工具目录中的日志、录屏和监听数据。</p></div><Button variant="icon" type="button" title="关闭" aria-label="关闭清空设备缓存" disabled={cacheClearBusy} onClick={()=>setCacheClearDialog(false)}><X size={17}/></Button></header>
        <div className="cache-clear-dialog-body"><b>删除位置</b><code>Documents\Iris\DeviceTools</code><span>配置、截图历史、WebView 数据和应用文件不会受到影响。</span></div>
        <footer><Button autoFocus variant="cancel" type="button" className="tool" disabled={cacheClearBusy} onClick={()=>setCacheClearDialog(false)}>取消</Button><Button busy={cacheClearBusy} variant="deleteConfirm" type="button" className="tool" disabled={cacheClearBusy} onClick={()=>void clearDeviceCache()} icon={<Trash2 size={15}/>}>确认清空</Button></footer>
      </section>
    </div>}
    {clipboardClearDialog&&<div className={`cache-clear-dialog-backdrop${clipboardClearStandalone?' cache-clear-dialog-window-backdrop':''}`} role="presentation" onMouseDown={event=>{if(!clipboardClearStandalone&&event.target===event.currentTarget&&!clipboardClearBusy)dismissClipboardClear()}}>
      <section className={`cache-clear-dialog${clipboardClearStandalone?' cache-clear-dialog-window':''}`} data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="clipboard-clear-dialog-title">
        <header className={clipboardClearStandalone?'dialog-drag-region':undefined} onMouseDown={event=>{if(clipboardClearStandalone&&event.button===0&&!((event.target as HTMLElement).closest('button,input,label')))beginDialogDrag()}}><span className="cache-clear-dialog-icon"><Trash2 size={20}/></span><div><h2 id="clipboard-clear-dialog-title">清空剪贴板历史</h2><p>将删除本地保存的所有文本与图片记录，且无法恢复。</p></div><Button variant="icon" type="button" title="关闭" aria-label="关闭清空剪贴板历史" disabled={clipboardClearBusy} onClick={dismissClipboardClear}><X size={17}/></Button></header>
        <div className="cache-clear-dialog-body"><b>清理范围</b><code>剪贴板文本与图片历史</code><span>应用配置、截图历史和设备缓存不会受到影响。</span></div>
        <footer><Button autoFocus variant="cancel" type="button" className="tool" disabled={clipboardClearBusy} onClick={dismissClipboardClear}>取消</Button><Button busy={clipboardClearBusy} variant="deleteConfirm" type="button" className="tool danger-action" disabled={clipboardClearBusy} onClick={()=>void clearClipboardHistory()} icon={<Trash2 size={15}/>}>确认清空</Button></footer>
      </section>
    </div>}
    {environmentDialog&&<div className={`environment-dialog-backdrop themed-dialog-root workflow-dialog-root embedded-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!environmentInstallBusy)setEnvironmentDialog(false)}}>
      <section className="environment-dialog" data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="environment-dialog-title">
        <header><div><PackageSearch size={18}/><div><h2 id="environment-dialog-title">环境检测</h2><span>手机工具运行依赖</span></div></div><Button variant="icon" type="button" title={environmentInstallBusy?'正在处理，请稍候':'关闭'} aria-label="关闭环境检测" disabled={!!environmentInstallBusy} onClick={()=>setEnvironmentDialog(false)}><X size={17}/></Button></header>
        <div className="environment-tool-list">
          {!environmentStatus.tools.length?<div className="environment-loading">{environmentLoading?<Loading size="panel" label="正在检测环境"/>:<><CircleAlert size={20}/>环境检测不可用</>}</div>:environmentStatus.tools.map((tool:any)=>{
            const isInstalling = environmentInstallBusy===tool.key
            const isUninstalling = environmentInstallBusy===`${tool.key}:uninstall`
            const activeProgress = isInstalling && environmentInstallProgress?.key===tool.key ? environmentInstallProgress : null
            const progressText = activeProgress
              ? (activeProgress.phase==='downloading' && activeProgress.total_bytes>0
                ? `下载中 ${formatFileSize(activeProgress.bytes_received)} / ${formatFileSize(activeProgress.total_bytes)}${activeProgress.progress>=0?` · ${activeProgress.progress}%`:''}`
                : (activeProgress.message || '正在处理...'))
              : (isUninstalling ? '正在卸载...' : (tool.available ? tool.path : (tool.error || '未检测到')))
            const statusText = isInstalling
              ? (activeProgress?.phase==='downloading' && activeProgress.progress>=0 ? `${activeProgress.progress}%` : '安装中')
              : isUninstalling ? '卸载中'
              : tool.available ? '已安装'
              : tool.key==='ios_patch' ? '未安装' : '缺失'
            const statusClass = (isInstalling||isUninstalling) ? 'installing' : (tool.available ? 'available' : 'missing')
            return <div className="environment-tool-item" key={tool.key}>
              <span className="environment-tool-icon">{tool.key==='adb'?<Terminal size={18}/>:tool.key==='scrcpy'||tool.key==='apple_mobile_device'||tool.key==='ios_patch'?<Smartphone size={18}/>:<Video size={18}/>}</span>
              <div>
                <b>{tool.name}</b>
                <span title={progressText}>{progressText}</span>
                {isInstalling&&<Progress label={`${tool.name} 下载进度`} value={activeProgress?.phase==='downloading'&&activeProgress.total_bytes>0?activeProgress.progress:undefined}/>}
              </div>
              <em className={statusClass}>{statusText}</em>
              {!tool.available&&tool.key!=='adb'&&<Button busy={isInstalling} variant="confirm" type="button" className="primary environment-install-button" disabled={!!environmentInstallBusy} onClick={()=>void installEnvironmentTool(tool)} icon={tool.key==='ios_patch'||tool.key==='scrcpy'||tool.key==='ffmpeg'||tool.key==='apple_mobile_device'?<Download size={14}/>:<Terminal size={14}/>}>下载</Button>}
              {tool.available&&tool.uninstallable&&<Button busy={isUninstalling} variant={confirmUninstallKey===tool.key?'deleteConfirm':'delete'} type="button" className="tool danger-action environment-install-button" title={confirmUninstallKey===tool.key?`再次点击确认卸载 ${tool.name}`:`卸载 ${tool.name}`} disabled={!!environmentInstallBusy} onClick={async()=>{if(confirmUninstallKey!==tool.key){setConfirmUninstallKey(tool.key);return}await uninstallEnvironmentTool(tool);setConfirmUninstallKey('')}} icon={<Trash2 size={14}/>}>{confirmUninstallKey===tool.key?'确认':'卸载'}</Button>}
            </div>
          })}
        </div>
        <footer><span className={environmentInstallBusy?'installing':'available'} title="统一通过内网资源服务获取工具包与驱动"><i/>{environmentInstallBusy?'正在处理，请勿关闭窗口':'内网资源服务'}</span><div><Button busy={environmentLoading} variant="normal" type="button" className="tool" disabled={environmentLoading||!!environmentInstallBusy} onClick={()=>void refreshEnvironmentStatus()} icon={<RefreshCw size={14}/>}>重新检测</Button><Button autoFocus variant="confirm" type="button" className="primary" disabled={!!environmentInstallBusy} onClick={()=>setEnvironmentDialog(false)}>完成</Button></div></footer>
      </section>
    </div>}
    {restartConfirmation&&<div className="update-dialog-backdrop" role="presentation">
      <section className="update-dialog" data-scene-region="overlay" role="alertdialog" aria-modal="true"
        aria-labelledby="restart-confirm-title" aria-describedby="restart-confirm-description">
        <header>
          <span className="update-dialog-icon"><CircleAlert size={21}/></span>
          <div><h2 id="restart-confirm-title">{previewRestart?'模拟采集期间重启':'采集任务仍在进行'}</h2>
            <p id="restart-confirm-description">{previewRestart?'这是调试预览。可体验稍后重启和立即重启，当前应用会继续运行。':'重启会结束正在进行的日志或录屏采集。可以稍后重启，继续当前任务。'}</p>
          </div>
        </header>
        <footer>
          <Button autoFocus variant="cancel" className="tool" disabled={updateDialogBusy} onClick={postponeRestart}>稍后重启</Button>
          <Button busy={!!updateDialogBusy} variant="confirm" className="primary" onClick={()=>previewRestart ? confirmPreviewRestart() : void applyPreparedUpdate(true)} icon={<Rocket size={15}/>}>立即重启
          </Button>
        </footer>
      </section>
    </div>}
    {updateDialog&&!restartConfirmation&&<div className="update-dialog-backdrop" role="presentation" onMouseDown={event=>{if(updateDialog==='available'&&event.target===event.currentTarget&&!updateDialogBusy)setUpdateDialog(null)}}>
      <section className="update-dialog" data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="update-dialog-title">
        <header>
          <span className="update-dialog-icon">{updateDialog==='available'?<Download size={21}/>:<ShieldCheck size={21}/>}</span>
          <div><h2 id="update-dialog-title">{updateDialog==='available'?'发现新版本':'更新包已下载'}</h2><p>{updateDialog==='available'?'确认后将在后台下载，不影响当前操作':'完整性校验和包结构验证均已通过'}</p></div>
        </header>
        <div className="update-dialog-body">
          <div className="update-version-flow"><span><small>当前版本</small><b>{updateState.current_version}</b></span><i><ArrowUpRight size={15}/></i><span><small>可用版本</small><strong>{updateState.available_version}</strong></span><em><HardDrive size={13}/>{updateState.total_bytes>0?formatFileSize(updateState.total_bytes):'大小未知'}</em></div>
          {updateDialog==='available'?<div className="update-release-notes"><b>更新内容</b>{updateState.release_notes.length?<ul>{updateState.release_notes.map((note:any,index:number)=><li key={`${index}-${note}`}>{note}</li>)}</ul>:<p>服务端未提供更新说明</p>}</div>:<div className="update-verification"><ShieldCheck size={17}/><div><b>更新包完整</b><span>版本、SHA-256 和必要文件均验证成功</span></div></div>}
        </div>
        <footer>{updateDialog==='available'?<><Button autoFocus variant="cancel" type="button" className="tool" disabled={updateDialogBusy} onClick={()=>setUpdateDialog(null)}>否</Button><Button busy={updateDialogBusy} variant="confirm" type="button" className="primary" disabled={updateDialogBusy} onClick={()=>void confirmUpdateDownload()} icon={<Download size={15}/>}>是</Button></>:<><Button autoFocus variant="cancel" type="button" className="tool" disabled={updateDialogBusy} onClick={()=>void deferPreparedUpdate()}>等一会</Button><Button busy={updateDialogBusy} variant="confirm" type="button" className="primary" disabled={updateDialogBusy} onClick={()=>void applyPreparedUpdate()} icon={<Rocket size={15}/>}>立即更新</Button></>}</footer>
      </section>
    </div>}
  </>
}

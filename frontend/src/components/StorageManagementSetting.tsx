import {useEffect, useRef, useState} from 'react'
import {callStorageApi, type StorageOverview} from '../platform/nativeApi'
import {formatFileSize} from '../shared/format'
import {LoaderCircle, RefreshCw, ShieldCheck, Trash2} from '../themes/icons'
import '../styles/storage-management-setting.css'

const categoryLabels:Record<string,string> = {
  log:'日志', logs:'日志', recording:'录屏', video:'视频', screenshot:'截图',
  attachment:'附件', cache:'缓存', temporary:'临时文件',
}

export function StorageManagementSetting() {
  const [overview,setOverview] = useState<StorageOverview|null>(null)
  const [busy,setBusy] = useState<'refresh'|'cleanup'|null>('refresh')
  const [message,setMessage] = useState('')
  const [error,setError] = useState(false)
  const busyRef = useRef(false)
  const mountedRef = useRef(false)
  const requestRef = useRef(0)

  async function load(cleanup=false) {
    if(busyRef.current) return
    busyRef.current=true
    const request=++requestRef.current
    const current=()=>mountedRef.current&&requestRef.current===request
    setBusy(cleanup?'cleanup':'refresh')
    setMessage('')
    setError(false)
    try {
      const result=cleanup?await callStorageApi('cleanup_storage'):await callStorageApi('get_storage_overview')
      if(!current()) return
      // A failed/uncertain request invalidates the preview; require a fresh read.
      setOverview(result.ok?result:null)
      setError(!result.ok)
      setMessage(cleanup&&result.ok&&'deleted_count' in result
        ?`已清理 ${result.deleted_count} 个文件。${result.message||'存储统计已更新。'}`
        :result.message||(result.ok?'存储统计已更新':'无法读取存储信息，请刷新后重试'))
    } catch(exception) {
      if(!current()) return
      setOverview(null)
      setError(true)
      setMessage(cleanup?'清理结果未确认，请刷新存储统计后核对。':exception instanceof Error?exception.message:'无法读取存储信息，请刷新后重试')
    } finally {
      if(current()){busyRef.current=false;setBusy(null)}
    }
  }

  useEffect(()=>{
    mountedRef.current=true
    void load()
    return()=>{mountedRef.current=false;requestRef.current++;busyRef.current=false}
  },[])

  const reclaimableFiles=overview?.files.filter(file=>!file.protected)??[]
  return <section className="settings-group storage-management-setting" aria-labelledby="storage-management-title" aria-busy={busy!==null}>
    <div className="settings-category"><ShieldCheck size={16}/><div><b id="storage-management-title" className="df-feature-title-text">存储管理中心</b></div></div>
    <p className="df-description-text">查看日志、录屏及临时附件的占用和清理预览。执行清理时由服务重新检查保护状态。</p>
    <dl className="storage-management-stats">
      {([
        ['总占用',overview?.total_bytes],['受保护',overview?.protected_bytes],['可回收',overview?.reclaimable_bytes],
      ] as const).map(([label,value])=><div key={label}><dt className="df-description-text">{label}</dt><dd className="df-feature-body-text">{value===undefined?'—':formatFileSize(value)}</dd></div>)}
    </dl>
    <div className="storage-management-actions">
      <button type="button" className="tool df-feature-body-text" disabled={busy!==null} onClick={()=>void load()}>{busy==='refresh'?<LoaderCircle size={15} className="spinning"/>:<RefreshCw size={15}/>}刷新统计与预览</button>
      <button type="button" className="tool danger-action df-feature-body-text" disabled={busy!==null||!overview||reclaimableFiles.length===0} onClick={()=>void load(true)}>{busy==='cleanup'?<LoaderCircle size={15} className="spinning"/>:<Trash2 size={15}/>}清理可回收文件</button>
    </div>
    <p className={`storage-management-message df-description-text${error?' is-error':''}`} role="status">{busy==='cleanup'?'正在清理，请稍候…':busy==='refresh'?'正在读取存储信息…':message}</p>
    {overview&&<details className="storage-management-preview" open>
      <summary className="df-feature-body-text">清理预览 · {overview.files.length} 个文件，其中 {reclaimableFiles.length} 个可回收</summary>
      {overview.files.length===0?<p className="df-description-text">暂无可管理的文件。</p>:<ul className="storage-management-files">
        {overview.files.map((file,index)=><li key={`${file.path}:${index}`}>
          <div className="storage-management-file-heading"><span className="df-feature-body-text">{file.name||file.path}</span><span className="df-description-text">{categoryLabels[file.category]||file.category||'其他'} · {formatFileSize(file.size)}</span></div>
          <p className="df-description-text">{file.path}</p>
          <p className="storage-management-file-status df-description-text">{file.protected&&<ShieldCheck size={14}/>}<span>{file.protected?'受保护，不清理':'可回收'} · {file.reason||(file.protected?'原生服务未提供保护原因':'原生服务判定可清理')}</span></p>
        </li>)}
      </ul>}
    </details>}
  </section>
}

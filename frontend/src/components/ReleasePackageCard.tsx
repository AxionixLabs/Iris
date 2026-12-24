/** 测试包展示与下载/安装卡片组件：支持切换项目与渠道、查看历史版本及触发下载/ADB 安装。 */
import {Loading,Skeleton,Progress} from './controls/Loading'
import {Button} from './controls/Button'
import {ChevronDown, Download, FolderOpen, History, PackageOpen, RefreshCw, Smartphone} from '../themes/icons'
import type {AndroidDevice, ReleaseArtifact, ReleaseChannel, ReleaseProject} from '../domain/types'
import type {useReleasePackages} from '../features/releases/useReleasePackages'
import {formatFileSize} from '../shared/format'
import '../styles/release-packages.css'

type Props = {
  model:ReturnType<typeof useReleasePackages>
  selectedDevice:AndroidDevice|null
  deviceReady:boolean
}

const projects:Array<{value:ReleaseProject;label:string}> = [
  {value:'neewer-home',label:'Neewer Home'}, {value:'neewer-studio',label:'Neewer Studio'},
  {value:'neewer-flash',label:'Neewer Flash'}, {value:'neewer-teleprompter',label:'Neewer Teleprompter'},
  {value:'neewer-mic',label:'Neewer Mic'},
]
const channels:Array<{value:ReleaseChannel;label:string}> = [
  {value:'android',label:'Android APK'}, {value:'ios-test',label:'iOS 测试 IPA'},
  {value:'ios-release',label:'iOS 预发布 IPA'},
]
/** 拼接制品展示标签（文件名 + 版本号 + 构建号）。 */
const labelForArtifact = (artifact:ReleaseArtifact) => [artifact.fileName||'测试包',
  artifact.version&&`v${artifact.version}`,artifact.build&&`#${artifact.build}`].filter(Boolean).join(' · ')
const formatUploadTime = (value?:string) => {
  if(!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN',{hour12:false})
}

/** 渲染测试包操作卡片。 */
export function ReleasePackageCard({model,selectedDevice,deviceReady}:Props) {
  const {project,channel,latest,selected,history,historyOpen,loading,historyLoading,detailLoading,error,downloadState,busy,
    setProject,setChannel,setHistoryOpen,refresh,loadHistory,selectArtifact,download,install,openDownloadDirectory}=model
  const unavailable=busy||loading||detailLoading
  const androidDeviceReady=deviceReady&&selectedDevice?.platform!=='ios'
  const installHint=channel!=='android' ? 'iOS 安装包支持下载到电脑，暂不支持直接安装'
    : !androidDeviceReady ? '连接并授权 Android 设备后可直接安装' : `安装到 ${selectedDevice?.model||selectedDevice?.serial}`
  const active=downloadState.status==='downloading'||downloadState.status==='installing'

  return <section data-control="card" className="release-package-card" aria-label="测试包" data-scene-region="panel" data-scene-key="phone-packages" data-scene-decoration="edge">
    <div className="release-package-heading">
      <span data-control-part="icon" className="release-package-icon"><PackageOpen size={18}/></span>
      <b className="df-feature-title-text">测试包</b>
      <Button variant="icon" type="button" className="icon-btn" aria-label="刷新测试包" title="刷新测试包" disabled={unavailable} onClick={refresh} busy={loading} icon={<RefreshCw size={15}/>}/>
    </div>
    <div className="release-package-filters">
      <label><span className="df-feature-body-text">项目</span><select data-control="dropdown" className="df-feature-body-text" aria-label="测试包项目" value={project} onChange={event=>setProject(event.target.value as ReleaseProject)} disabled={busy}>{projects.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <label><span className="df-feature-body-text">渠道</span><select data-control="dropdown" className="df-feature-body-text" aria-label="测试包渠道" value={channel} onChange={event=>setChannel(event.target.value as ReleaseChannel)} disabled={busy}>{channels.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
    </div>
    {error&&<p className="release-package-error df-description-text" role="alert">{error}</p>}
    {loading ? <p className="release-package-empty df-description-text"><Loading label="正在获取最新测试包"/></p> : selected ? <>
      <div className="release-package-latest">
        <div className="release-package-latest-copy">
          <b className="df-feature-body-text" title={labelForArtifact(selected)}>{labelForArtifact(selected)}</b>
          <span className="df-description-text">{Number(selected.size)>0?formatFileSize(Number(selected.size)):'大小未知'}{selected.uploadedAt?` · ${formatUploadTime(selected.uploadedAt)}`:''}</span>
        </div>
        <span className="release-package-tag df-description-text">{selected.id===latest?.id?'最新':'历史版本'}</span>
      </div>
      <details className="release-package-details" key={selected.id}>
        <summary className="df-description-text">版本详情{detailLoading?' · 正在读取':''}</summary>
        <div className="df-description-text">
          <span>制品：{selected.id}</span>
          <span>文件：{selected.fileName||'服务端未提供文件名'}</span>
          {(selected.packageName||selected.bundleId)&&<span>应用：{selected.packageName||selected.bundleId}</span>}
          {selected.sha256&&<span>SHA-256：{selected.sha256}</span>}
          <p>{selected.releaseNotes||'暂无更新说明'}</p>
        </div>
      </details>
      <div className="release-package-actions">
        <Button variant="normal" type="button" className="tool" disabled={unavailable} onClick={()=>void download()} busy={model.operation==='download'} icon={<Download size={15}/>}><span>下载到电脑</span></Button>
        <Button variant="confirm" type="button" className="primary" disabled={unavailable||channel!=='android'||!androidDeviceReady} title={installHint} onClick={()=>void install(selectedDevice!.serial)} busy={model.operation==='install'} icon={<Smartphone size={15}/>}><span>安装到设备</span></Button>
      </div>
      <p className="release-package-hint df-description-text">{installHint}</p>
    </> : !error&&<p className="release-package-empty df-description-text">当前项目与渠道暂无可用测试包</p>}
    {downloadState.status!=='idle'&&(active||downloadState.artifact_id===selected?.id)&&<div className={`release-package-status ${downloadState.status}`} role="status">
      <p className="df-description-text"><span>{downloadState.message}</span></p>
      {downloadState.status==='downloading'&&<><Progress label="测试包下载进度" value={downloadState.total_bytes>0?downloadState.progress:undefined}/><span className="df-description-text">{formatFileSize(downloadState.bytes_received)}{downloadState.total_bytes>0?` / ${formatFileSize(downloadState.total_bytes)} · ${downloadState.progress}%`:''}</span></>}
      {downloadState.status==='success'&&downloadState.operation==='download'&&<Button variant="normal" type="button" className="release-package-folder df-description-text" onClick={()=>void openDownloadDirectory()} title={downloadState.path}><FolderOpen size={14}/>打开下载目录</Button>}
    </div>}
    <Button variant="normal" type="button" className="release-package-history-toggle df-description-text" disabled={busy||loading} aria-expanded={historyOpen} onClick={()=>{setHistoryOpen(!historyOpen);if(!historyOpen)void loadHistory()}}><History size={14}/><span>历史版本{history.length?` · ${history.length}`:''}</span><ChevronDown size={14}/></Button>
    {historyOpen&&<ul className="release-package-history" aria-label="测试包历史版本">{historyLoading?<li className="release-package-empty df-description-text"><Skeleton label="正在获取历史版本"/></li>:history.length?history.map(artifact=><li key={artifact.id}><Button variant="normal" type="button" disabled={unavailable} aria-pressed={artifact.id===selected?.id} className={artifact.id===selected?.id?'selected':''} onClick={()=>void selectArtifact(artifact)}><span className="df-feature-body-text">{labelForArtifact(artifact)}</span><small className="df-description-text">{formatUploadTime(artifact.uploadedAt)||'上传时间未知'}</small></Button></li>):<li className="release-package-empty df-description-text">暂无历史版本</li>}</ul>}
  </section>
}

/**
 * 测试包制品列表、详情查询与下载/安装进度轮询 Hook。
 * 通过作用域与请求序号隔离切换项目/渠道后的并发响应，并在 WebView 重载后恢复运行中任务状态。
 */
import {useEffect, useRef, useState} from 'react'
import type {DeviceOperation, ReleaseArtifact, ReleaseChannel, ReleaseDownloadState, ReleaseProject} from '../../domain/types'
import {callReleaseApi} from '../../platform/nativeApi'

const idleState:ReleaseDownloadState = {ok:true,status:'idle',message:'',operation_id:'',operation:'download',artifact_id:'',serial:'',bytes_received:0,total_bytes:0,progress:0,path:''}
const isActive = (state:ReleaseDownloadState) => state.status==='downloading'||state.status==='installing'
const isNoAvailableReleaseMessage = (message?:string) => !!message && (message.includes('没有可用测试包') || message.includes('暂无可用测试包'))
const messageOf = (error:unknown) => error instanceof Error ? error.message : '测试包请求失败，请重试'

export function useReleasePackages(enabled:boolean, onResult:(feature:string,message:string,status:DeviceOperation['status'],path:string)=>void) {
  const [project,setProject] = useState<ReleaseProject>('neewer-home')
  const [channel,setChannel] = useState<ReleaseChannel>('android')
  const [latest,setLatest] = useState<ReleaseArtifact|null>(null)
  const [selected,setSelected] = useState<ReleaseArtifact|null>(null)
  const [history,setHistory] = useState<ReleaseArtifact[]>([])
  const [historyOpen,setHistoryOpen] = useState(false)
  const [loading,setLoading] = useState(true)
  const [historyLoading,setHistoryLoading] = useState(false)
  const [detailLoading,setDetailLoading] = useState(false)
  const [error,setError] = useState('')
  const [refreshKey,setRefreshKey] = useState(0)
  const [downloadState,setDownloadState] = useState<ReleaseDownloadState>(idleState)
  const [starting,setStarting] = useState<'download'|'install'|null>(null)
  const [pollKey,setPollKey] = useState(0)
  const scopeRef = useRef(0)
  const detailRequestRef = useRef(0)
  const historyRequestRef = useRef(0)
  const actionRef = useRef(false)
  const operationGenerationRef = useRef(0)
  const onResultRef = useRef(onResult)
  onResultRef.current = onResult
  const reportedRef = useRef(new Set<string>())
  const mountedRef = useRef(true)
  useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false}},[])

  const acceptState = (state:ReleaseDownloadState, report:boolean) => {
    if (!mountedRef.current) return
    setDownloadState(state)
    if (report && (state.status==='success'||state.status==='error') && state.operation_id && !reportedRef.current.has(state.operation_id)) {
      reportedRef.current.add(state.operation_id)
      onResultRef.current('测试包',state.message,state.status==='success'?'success':'error',state.path)
    }
  }

  useEffect(()=>{
    if (!enabled) return
    const scope=++scopeRef.current
    detailRequestRef.current++
    historyRequestRef.current++
    setLoading(true)
    setDetailLoading(false)
    setHistoryLoading(false)
    setError('')
    setLatest(null)
    setSelected(null)
    setHistory([])
    setHistoryOpen(false)
    void callReleaseApi('get_release_latest',project,channel).then(result=>{
      if(scope!==scopeRef.current) return
      if(!result.ok) {if(!isNoAvailableReleaseMessage(result.message))setError(result.message);return}
      if(!result.artifact) return
      if(!result.artifact.id) {setError('测试包元数据缺少制品 ID');return}
      setLatest(result.artifact)
      setSelected(result.artifact)
    }).catch(error=>{if(scope===scopeRef.current)setError(messageOf(error))})
      .finally(()=>{if(scope===scopeRef.current)setLoading(false)})
    return ()=>{scopeRef.current++}
  },[enabled,project,channel,refreshKey])

  // WebView 重载后恢复宿主侧正在进行的下载/安装任务；每个活跃页面仅上报一次完成结果，启动时不补报历史完成记录。
  useEffect(()=>{
    if(!enabled) return
    let cancelled=false
    const generation=operationGenerationRef.current
    void callReleaseApi('get_release_download_state').then(state=>{
      if(cancelled||generation!==operationGenerationRef.current) return
      if(!isActive(state)&&state.operation_id)reportedRef.current.add(state.operation_id)
      acceptState(state,false)
    }).catch(()=>{})
    return()=>{cancelled=true}
  },[enabled])

  const active=isActive(downloadState)
  useEffect(()=>{
    if(!enabled||!active) return
    let cancelled=false
    let timer=0
    const poll=async()=>{
      try {
        const state=await callReleaseApi('get_release_download_state')
        if(cancelled) return
        setError('')
        acceptState(state,true)
        if(isActive(state)) timer=window.setTimeout(()=>void poll(),400)
      } catch(error) {
        if(cancelled) return
        setError(messageOf(error))
        // 发生瞬时桥接通信异常时保持轮询，继续跟踪宿主后台任务。
        timer=window.setTimeout(()=>void poll(),1500)
      }
    }
    timer=window.setTimeout(()=>void poll(),150)
    return()=>{cancelled=true;window.clearTimeout(timer)}
  },[enabled,active,pollKey])

  const loadHistory=async()=>{
    const scope=scopeRef.current
    const request=++historyRequestRef.current
    setHistoryLoading(true)
    try {
      const result=await callReleaseApi('get_release_history',project,channel,150)
      if(scope!==scopeRef.current||request!==historyRequestRef.current) return
      if(!result.ok) {
        if(isNoAvailableReleaseMessage(result.message)) {setHistory([]);return}
        setError(result.message)
        return
      }
      setHistory(result.items)
    } catch(error) {if(scope===scopeRef.current&&request===historyRequestRef.current)setError(messageOf(error))}
    finally {if(scope===scopeRef.current&&request===historyRequestRef.current)setHistoryLoading(false)}
  }
  const selectArtifact=async(artifact:ReleaseArtifact)=>{
    if(active||starting) return
    const scope=scopeRef.current
    const request=++detailRequestRef.current
    setDetailLoading(true)
    setError('')
    try {
      const result=await callReleaseApi('get_release_detail',artifact.id)
      if(scope!==scopeRef.current||request!==detailRequestRef.current) return
      if(!result.ok) {setError(result.message);return}
      setSelected(result.artifact)
    } catch(error) {if(scope===scopeRef.current&&request===detailRequestRef.current)setError(messageOf(error))}
    finally {if(scope===scopeRef.current&&request===detailRequestRef.current)setDetailLoading(false)}
  }
  const start=async(operation:'download'|'install',serial='')=>{
    if(!selected||actionRef.current||active||loading||detailLoading) return
    actionRef.current=true
    operationGenerationRef.current++
    setStarting(operation)
    setError('')
    try {
      const result=operation==='install'
        ? await callReleaseApi('install_release',selected.id,serial)
        : await callReleaseApi('download_release',selected.id)
      if(!mountedRef.current) return
      if(!('status' in result)) {setError(result.message);return}
      acceptState(result,true)
      setPollKey(value=>value+1)
    } catch(error) {if(mountedRef.current)setError(messageOf(error))}
    finally {actionRef.current=false;if(mountedRef.current)setStarting(null)}
  }
  const openDownloadDirectory=async()=>{
    try {const result=await callReleaseApi('open_release_download_dir');if(!result.ok)setError(result.message||'无法打开下载目录')}
    catch(error) {setError(messageOf(error))}
  }

  return {project,channel,latest,selected,history,historyOpen,loading,historyLoading,detailLoading,error,downloadState,
    busy:active||!!starting,operation:starting||(active?downloadState.operation:null),setProject,setChannel,setHistoryOpen,refresh:()=>setRefreshKey(value=>value+1),
    loadHistory,selectArtifact,download:()=>start('download'),install:(serial:string)=>start('install',serial),openDownloadDirectory}
}

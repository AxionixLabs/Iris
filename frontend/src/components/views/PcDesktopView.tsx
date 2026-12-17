/** 桌面工具页面：检测本地支持软件的日志目录与应用详情，定位时间窗口片段并发起 PC 端 AI 提单。 */
import {Button} from '../controls/Button'
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, Clock3, FileSearch, FileText, LoaderCircle, Monitor, RefreshCw, Sparkles } from '../../themes/icons'
import { useThemePackage } from '../../themes/ThemePackageProvider'
import { themeStyleValue } from '../../themes/themeStyleTokens'
import { pcSoftwareCatalog } from '../../app/config'
import type { AiPromptTemplate, PcAppDetails, PcAppStatus, PcLogFile, PcLogPreview, PcSubmissionOptions } from '../../domain/types'
import { api, hasApiMethod, waitForApi } from '../../platform/nativeApi'
import { focusPcLogLines, pcPreviewPageSize } from '../../shared/pcLogPreview'
import { PcSubmissionDialog } from '../dialogs/PcSubmissionDialog'

const windowOptions = [15, 30, 60, 120]
const formatBytes = (bytes:number) => bytes >= 1024 * 1024
  ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(0, Math.round(bytes / 1024)) + ' KB'

export function PcDesktopView({templates,activeTheme,accent,styleVariables,onSubmitPcAnalysis}:{templates:AiPromptTemplate[];activeTheme:string;accent:string;styleVariables:CSSProperties;onSubmitPcAnalysis:(options:PcSubmissionOptions)=>Promise<void>}) {
  const {styles} = useThemePackage()
  // 已编译的旧主题包仅将这些变量绑定到手机工具选择器，桌面工具从同一份清单补足。
  const spacing = (role:string, property:string) => themeStyleValue(styles, ['devices',role,'base',property])
  const pageSpacing = {
    '--df-pc-page-padding':spacing('appShellMainDevicePage','padding'),
    '--df-pc-section-gap':spacing('mainDevicePageDeviceDetailsColumn','gap'),
  } as CSSProperties
  const panelSpacing = {'--df-pc-panel-padding':spacing('mainDevicePageReleasePackageCard','padding')} as CSSProperties
  const headerSpacing = {...panelSpacing,'--df-pc-selector-gap':spacing('mainDevicePageDeviceSelectorBar','gap')} as CSSProperties
  const workspaceSpacing = {'--df-pc-workspace-gap':spacing('mainDevicePageDeviceWorkspace','gap')} as CSSProperties
  const fieldSpacing = {'--df-pc-field-padding-block':spacing('deviceSelectTrigger','paddingBlock')} as CSSProperties
  const [softwareId, setSoftwareId] = useState(pcSoftwareCatalog[0].id)
  const software = pcSoftwareCatalog.find(item => item.id === softwareId) || pcSoftwareCatalog[0]
  const [status, setStatus] = useState<PcAppStatus|null>(null)
  const [appDetails, setAppDetails] = useState<PcAppDetails|null>(null)
  const [appDetailsExpanded, setAppDetailsExpanded] = useState(false)
  const [files, setFiles] = useState<PcLogFile[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [occurredAt, setOccurredAt] = useState('')
  const [keyword, setKeyword] = useState('')
  const [description, setDescription] = useState('')
  const [seconds, setSeconds] = useState(30)
  const [preview, setPreview] = useState<PcLogPreview|null>(null)
  const [previewMode, setPreviewMode] = useState<'focus'|'all'>('focus')
  const [previewPage, setPreviewPage] = useState(0)
  const [expandedLines, setExpandedLines] = useState<number[]>([])
  const [loading, setLoading] = useState(true)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const refreshRequestRef = useRef(0)
  const locateRequestRef = useRef(0)
  const previewLinesRef = useRef<HTMLDivElement>(null)

  /** 刷新当前选中软件的安装状态、详情与日志文件列表（通过 requestId 丢弃过期响应）。 */
  const refresh = async () => {
    const requestId = ++refreshRequestRef.current
    locateRequestRef.current += 1
    setLoading(true)
    setLocating(false)
    setError('')
    setPreview(null)
    setAppDetails(null)
    setAppDetailsExpanded(false)
    try {
      const native = await waitForApi(1200)
      if (requestId !== refreshRequestRef.current) return
      if (!hasApiMethod(native, 'get_pc_app_status') || !hasApiMethod(native, 'get_pc_log_files')) {
        setStatus({ok:false,state:'unavailable',name:software.name,install_dir:'',log_dir:'',message:'本地日志服务尚未接入'})
        setFiles([])
        return
      }
      const nextStatus = await native.get_pc_app_status(software.id) as PcAppStatus
      if (requestId !== refreshRequestRef.current) return
      setStatus(nextStatus)
      if (!nextStatus.ok) { setFiles([]); return }
      if (hasApiMethod(native, 'get_pc_app_details')) {
        const nextDetails = await native.get_pc_app_details(software.id) as PcAppDetails
        if (requestId !== refreshRequestRef.current) return
        setAppDetails(nextDetails)
      }
      const result = await native.get_pc_log_files(software.id) as {ok:boolean; files:PcLogFile[]; message?:string}
      if (requestId !== refreshRequestRef.current) return
      if (!result.ok) throw new Error(result.message || '无法读取日志列表')
      const nextFiles = Array.isArray(result.files) ? result.files : []
      setFiles(nextFiles)
      setSelectedId(current => nextFiles.some(file => file.id === current) ? current : nextFiles[0]?.id || '')
    } catch (cause) {
      if (requestId !== refreshRequestRef.current) return
      const message = cause instanceof Error ? cause.message : '无法读取 PC 日志'
      if (message.includes('Unknown API method'))
        setStatus({ok:false,state:'unavailable',name:software.name,install_dir:'',log_dir:'',message:'本地日志服务尚未接入'})
      else setError(message)
      setFiles([])
    } finally { if (requestId === refreshRequestRef.current) setLoading(false) }
  }

  useEffect(() => { void refresh(); return () => { refreshRequestRef.current += 1; locateRequestRef.current += 1 } }, [software.id])
  const selected = files.find(file => file.id === selectedId)
  const allPreviewLines = preview?.lines.map((line, index) => ({line, index})) || []
  const focusedLines = focusPcLogLines(preview?.lines || [], keyword)
  const effectivePreviewMode = previewMode === 'focus' && focusedLines.length ? 'focus' : 'all'
  const displayedLines = effectivePreviewMode === 'focus' ? focusedLines : allPreviewLines
  const pageCount = Math.max(1, Math.ceil(displayedLines.length / pcPreviewPageSize))
  const currentPage = Math.min(previewPage, pageCount - 1)
  const pageLines = displayedLines.slice(currentPage * pcPreviewPageSize, (currentPage + 1) * pcPreviewPageSize)
  useEffect(() => { if (previewLinesRef.current) previewLinesRef.current.scrollTop = 0 }, [currentPage, effectivePreviewMode, preview])
  /** 按发生时间、前后窗口与关键词定位日志片段，并生成只读快照用于后续提单。 */
  const locate = async (event:FormEvent) => {
    event.preventDefault()
    if (!selected || !occurredAt || locating) return
    const requestId = ++locateRequestRef.current
    setLocating(true)
    setError('')
    setPreview(null)
    setPreviewMode('focus')
    setPreviewPage(0)
    setExpandedLines([])
    try {
      const native = api()
      if (!hasApiMethod(native, 'preview_pc_log_excerpt')) throw new Error('本地日志定位服务尚未接入')
      const result = await native.preview_pc_log_excerpt({app_id:software.id,file_id:selected.id,occurred_at:occurredAt,
        before_seconds:seconds,after_seconds:seconds,keyword:keyword.trim()}) as PcLogPreview
      if (requestId !== locateRequestRef.current) return
      if (!result.ok) throw new Error(result.message || '没有找到匹配的日志')
      setPreview(result)
    } catch (cause) { if (requestId === locateRequestRef.current) setError(cause instanceof Error ? cause.message : '无法定位日志') }
    finally { if (requestId === locateRequestRef.current) setLocating(false) }
  }

  return <><section className="view pc-desktop-page" aria-label="桌面工具" style={pageSpacing}>
    <section className="pc-page-heading" data-control="card" data-scene-region="panel" data-scene-key="pc-heading" data-scene-decoration="none" aria-labelledby="pc-software-title" style={headerSpacing}>
      <div className="pc-app-selector">
        <div className="device-selector-identity">
          <span className="device-selector-icon" aria-hidden="true"><Monitor size={18}/><i className={'pc-state-dot' + (status?.ok ? ' is-ready' : '')}/></span>
          <div>
            <b id="pc-software-title">本地软件</b>
            <span className="pc-app-status" role="status">{loading ? '正在读取本地状态' : status?.message || (status?.ok ? '日志目录可用' : '无法获取应用状态')}</span>
          </div>
        </div>
        <div className="pc-software-select">
          <select data-control="dropdown" aria-labelledby="pc-software-title" title={software.name} value={softwareId} style={fieldSpacing} onChange={event => {
            refreshRequestRef.current += 1
            locateRequestRef.current += 1
            setLocating(false); setSoftwareId(event.target.value); setStatus(null); setFiles([]); setSelectedId(''); setOccurredAt(''); setKeyword('')
            setDescription(''); setSeconds(30); setError(''); setPreview(null); setAppDetails(null); setAppDetailsExpanded(false); setDialogOpen(false)
          }}>{pcSoftwareCatalog.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <Button variant="icon" type="button" className="pc-icon-button" title="刷新应用与日志" aria-label="刷新应用与日志" disabled={loading} onClick={() => void refresh()}><RefreshCw size={17}/></Button>
        </div>
      </div>
      {status?.ok && <div className="pc-info-section" aria-label="应用信息">
        <div className="pc-info-heading">
          <div className="pc-info-brief">
            {appDetails && <span>版本 {appDetails.display_version || '未知'} · {appDetails.process_state === 'running' ? '运行中' : appDetails.process_state === 'not_running' ? '未运行' : '状态未知'} · {appDetails.windows_version || '系统未知'}</span>}
            <span className="pc-path-row">日志目录 <code title={status.log_dir}>{status.log_dir}</code></span>
          </div>
          {appDetails && <Button variant="normal" type="button" className="pc-info-toggle" aria-expanded={appDetailsExpanded} onClick={() => setAppDetailsExpanded(value => !value)}>{appDetailsExpanded ? '收起详情' : '查看详情'}<ChevronDown size={14}/></Button>}
        </div>
      {appDetails && appDetailsExpanded && <div id="pc-info-details"><div className="pc-info-summary" data-scene-decoration="none">
        <div><span>版本</span><b>{appDetails.display_version || '未知'}</b></div>
        <div><span>运行状态</span><b>{appDetails.process_state === 'running' ? `运行中 · PID ${appDetails.process_id}` : appDetails.process_state === 'not_running' ? '未运行' : '未知'}</b></div>
        <div><span>系统</span><b>{appDetails.windows_version || '未知'}{appDetails.windows_build ? ` · Build ${appDetails.windows_build}` : ''}</b></div>
        <div><span>架构</span><b>{appDetails.architecture || '未知'}</b></div>
      </div>
      <div className="pc-info-grid" data-scene-decoration="none">
        {appDetails.file_version && appDetails.file_version !== appDetails.display_version && <div><span>文件版本</span><b>{appDetails.file_version}</b></div>}
        {appDetails.product_version && appDetails.product_version !== appDetails.display_version && appDetails.product_version !== appDetails.file_version && <div><span>产品版本</span><b>{appDetails.product_version}</b></div>}
        <div className="pc-info-wide"><span>安装目录</span><code title={appDetails.install_dir || '未知'}>{appDetails.install_dir || '未知'}</code></div>
        <div className="pc-info-wide"><span>可执行文件</span><code title={appDetails.executable_path || '未知'}>{appDetails.executable_path || '未知'}</code></div>
      </div></div>}
      </div>}
    </section>

    <div className="pc-workspace" style={workspaceSpacing}>
      <section className="pc-file-section" data-control="card" data-scene-region="panel" data-scene-key="pc-files" data-scene-decoration="none" aria-labelledby="pc-files-title" style={panelSpacing}>
        <div className="pc-section-heading">
          <h2 id="pc-files-title"><span className="device-selector-icon" aria-hidden="true"><FileText size={17}/></span>日志文件</h2><span>{files.length} 份</span>
        </div>
        {loading ? <div className="pc-empty"><LoaderCircle className="spinning" size={20}/><span>正在读取日志</span></div>
          : files.length ? <div className="pc-file-list" role="radiogroup" aria-label="选择日志文件">{files.map(file =>
            <button data-control="listItem" type="button" role="radio" aria-checked={selectedId === file.id} className={'pc-file-row' + (selectedId === file.id ? ' is-selected' : '')}
              key={file.id} onClick={() => { locateRequestRef.current += 1; setLocating(false); setSelectedId(file.id); setPreview(null); setDialogOpen(false) }}>
              <FileText size={17} aria-hidden="true"/><span><b>{file.name}</b><small>{file.date} · {formatBytes(file.size_bytes)}</small></span>
            </button>)}</div>
          : <div className="pc-empty"><FileText size={20}/><span>{status?.ok ? '日志目录中暂无文件' : status?.message || '暂无可用日志'}</span></div>}
      </section>

      <form className="pc-locate-section" data-control="card" data-scene-region="panel" data-scene-key="pc-locate" data-scene-decoration="none" aria-labelledby="pc-locate-title" style={panelSpacing} onSubmit={event => void locate(event)}>
        <div className="pc-section-heading"><h2 id="pc-locate-title"><span className="device-selector-icon" aria-hidden="true"><Clock3 size={17}/></span>定位缺陷</h2></div>
        <div className="pc-form-fields">
        <label className="pc-field"><span>发生时间</span><input data-control="field" type="datetime-local" step="1" required style={fieldSpacing} disabled={!selected || loading} value={occurredAt} onChange={event => { locateRequestRef.current += 1; setLocating(false); setOccurredAt(event.target.value); setPreview(null) }}/></label>
        <label className="pc-field"><span>前后范围</span><select data-control="dropdown" value={seconds} style={fieldSpacing} disabled={!selected || loading} onChange={event => { locateRequestRef.current += 1; setLocating(false); setSeconds(Number(event.target.value)); setPreview(null) }}>{windowOptions.map(value => <option key={value} value={value}>前后 {value} 秒</option>)}</select></label>
        <label className="pc-field pc-field-wide"><span>关键词</span><input data-control="field" type="text" maxLength={120} placeholder="可选" style={fieldSpacing} disabled={!selected || loading} value={keyword} onChange={event => { locateRequestRef.current += 1; setLocating(false); setKeyword(event.target.value); setPreview(null) }}/></label>
        <label className="pc-field pc-field-wide"><span>问题现象</span><textarea data-control="field" rows={3} maxLength={2000} placeholder="描述当时的操作和异常" style={fieldSpacing} disabled={!selected || loading} value={description} onChange={event => setDescription(event.target.value)}/></label>
        <Button busy={!!(locating)} variant="normal" className="pc-locate-button pc-field-wide" type="submit" disabled={!selected || !occurredAt || locating || loading}>{locating ? <LoaderCircle className="spinning" size={16}/> : <FileSearch size={16}/>}定位日志</Button>
        </div>
      </form>
    </div>

    {error && <div className="pc-error" data-scene-region="toolbar" data-scene-key="pc-error" role="alert"><CircleAlert size={16}/><span>{error}</span></div>}
    <section className="pc-preview-section" data-control="card" data-scene-region="panel" data-scene-key="pc-preview" data-scene-decoration="none" aria-labelledby="pc-preview-title" style={panelSpacing}>
      <div className="pc-section-heading"><h2 id="pc-preview-title"><span className="device-selector-icon" aria-hidden="true"><FileSearch size={17}/></span>片段预览</h2>{preview && <span>{preview.record_count} 条 · 展示 {preview.lines.length} 条 · {formatBytes(preview.excerpt_bytes)}</span>}</div>
      {preview ? <><div className="pc-preview-meta"><span>{preview.from} - {preview.to}</span>{preview.collapsed_count > 0 && <span>省略 {preview.collapsed_count} 条 Debug，保留关键记录及抽样</span>}</div>
        <div className="pc-preview-toolbar" data-scene-region="toolbar" data-scene-key="pc-preview-tools"><div className="pc-preview-modes" role="group" aria-label="日志显示范围">
          <Button variant="normal" type="button" aria-pressed={effectivePreviewMode === 'focus'} disabled={!focusedLines.length} onClick={() => { setPreviewMode('focus'); setPreviewPage(0); setExpandedLines([]) }}>重点</Button>
          <Button variant="normal" type="button" aria-pressed={effectivePreviewMode === 'all'} onClick={() => { setPreviewMode('all'); setPreviewPage(0); setExpandedLines([]) }}>全部</Button>
        </div><span>{effectivePreviewMode === 'focus' ? focusedLines.length : allPreviewLines.length} 条</span></div>
        <div className="pc-preview-lines" ref={previewLinesRef}>{pageLines.map(({line, index}) => {
          const longMessage = line.message.length > 360
          const expanded = expandedLines.includes(index)
          const message = longMessage && !expanded
            ? line.message.slice(0, 280) + ' … ' + line.message.slice(-60) : line.message
          return <div className="pc-preview-line" key={index}><time>{line.time}</time><span>{line.level}</span>
            <div className="pc-preview-message"><code>{message}</code>{longMessage && <Button variant="cancel" type="button" className="pc-preview-expand" aria-expanded={expanded}
              onClick={() => setExpandedLines(current => expanded ? current.filter(value => value !== index) : [...current, index])}>
              {expanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>} {expanded ? '收起' : '展开全文'}</Button>}</div></div>
        })}</div>
        {pageCount > 1 && <nav className="pc-preview-pagination" aria-label="日志分页"><span>{currentPage * pcPreviewPageSize + 1}–{Math.min((currentPage + 1) * pcPreviewPageSize, displayedLines.length)} / {displayedLines.length}</span>
          <Button variant="icon" type="button" title="上一页" aria-label="上一页" disabled={currentPage === 0} onClick={() => setPreviewPage(currentPage - 1)}><ChevronLeft size={17}/></Button>
          <span>{currentPage + 1} / {pageCount}</span>
          <Button variant="icon" type="button" title="下一页" aria-label="下一页" disabled={currentPage >= pageCount - 1} onClick={() => setPreviewPage(currentPage + 1)}><ChevronRight size={17}/></Button></nav>}</>
        : <div className="pc-empty pc-preview-empty"><FileSearch size={20}/><span>选择日志和发生时间后定位片段</span></div>}
      <div className="pc-submit-row" data-scene-region="toolbar" data-scene-key="pc-submit"><span>{preview ? (preview.snapshot_id ? '已生成日志片段' : preview.message) : '提交前需确认日志片段'}</span><Button variant="confirm" type="button" disabled={!preview?.snapshot_id} onClick={() => setDialogOpen(true)}><Sparkles size={16}/>AI 一键提单</Button></div>
    </section>
  </section>
  {dialogOpen && preview && selected && <PcSubmissionDialog software={software} file={selected} preview={preview}
    templates={templates} description={description} activeTheme={activeTheme} accent={accent} styleVariables={styleVariables}
    onClose={() => setDialogOpen(false)} onSubmit={onSubmitPcAnalysis}/>}
  </>
}

import { useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type CSSProperties } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Search, Clipboard, Camera, Copy, ClipboardCopy, Trash2, Eraser, Save, Image as ImageIcon, PencilLine, Square, Type, Check, Command, Moon, Sun, Scan, RotateCcw, Undo2, Redo2, X, Minus, Maximize2, Minimize2, History as HistoryIcon, ChevronLeft, ChevronRight, ChevronDown, ArrowUpRight, FolderOpen, Smartphone, RefreshCw, Terminal, Video, CircleAlert, Monitor, HardDrive, Settings2, Radio, Bug, Globe2, Eye, EyeOff, ShieldCheck, LoaderCircle, PackageSearch, FileText, Sparkles, Plus, Power, Network, Download, Rocket } from 'lucide-react'
import { defaultAiPromptTemplate, loadMainViewState, normalizeAiPromptTemplates, saveMainViewState, themeAccents } from './app/config'
import type {
  AiPromptTemplate, AndroidDevice, AndroidLogApp, Annotation, AppTab, Clip, DeviceLogRecord, DeviceOperation,
  DeviceToolState, EditorInteraction, EnvironmentStatus, EnvironmentTool, HotkeyFieldKey, MainTab, MainViewState,
  MonitorTask, NoTicketDetail, Point, ScreenMirrorState, ScreenRenderFrame, ScreenshotHistoryItem,
  Selection, SettingsSection, PendingSubmissionDecision, SubmissionDraft, SubmissionResponse, SubmissionStatus, SubmissionTask,
  SupplementalImage, SupplementalImageRole, UpdateState, ZentaoConnection,
} from './domain/types'
import {
  loadSubmissionDrafts, loadSubmissionTasks, normalizeSubmissionResponse, normalizeSupplementalImage,
  normalizedFilePath, pendingSubmissionStatuses, persistSubmissionDrafts, persistSubmissionTasks,
  submissionDraftKey, submissionStatusLabel, submissionFeedbackKey, reconcileSubmissionResponse,
  requiresSubmissionConfirmation,
} from './domain/submissions'
import { api, hasApiMethod, waitForApi, type NativeApi } from './platform/nativeApi'
import { clampPanelPercent, decodeBase64, formatElapsed, formatFileSize, formatPreciseElapsed, joinBytes, rangeProgressStyle } from './shared/format'
import {encodeFrameSnapshot} from './features/monitor/frameSnapshot'
import {MonitorSnapshotCanvas} from './features/monitor/MonitorSnapshotCanvas'
import {useMonitorFramePreview} from './features/monitor/useMonitorFramePreview'
const readFileDataUrl = (file:File) => new Promise<string>((resolve,reject) => {
  const reader = new FileReader()
  reader.onload = () => typeof reader.result==='string' ? resolve(reader.result) : reject(new Error('无法读取粘贴图片'))
  reader.onerror = () => reject(reader.error || new Error('无法读取粘贴图片'))
  reader.readAsDataURL(file)
})
const formatEndpointHost = (value:string) => {
  try { return new URL(value).host }
  catch { return String(value||'').replace(/^https?:\/\//i,'').split('/')[0] }
}
const deviceOperationStatusLabel = (status:DeviceOperation['status']) =>
  status === 'success' ? '已完成' : status === 'error' ? '失败' : '进行中'
const monitorPreviewDuration = (task:MonitorTask|null|undefined) => {
  const sessionDuration = Math.max(0,Number(task?.duration_seconds)||0)
  const segments = Array.isArray(task?.preview_segments) ? task.preview_segments : []
  const previewEnd = segments.reduce((latest,segment) => Math.max(latest,
    Math.max(0,Number(segment.start_second)||0)+Math.max(0,Number(segment.duration_seconds)||0)),0)
  return previewEnd>0 ? Math.min(sessionDuration||previewEnd,previewEnd) : sessionDuration
}
const normalizeMonitorSecond = (value:number) => Math.max(0,Math.round(((Number(value)||0)+1e-8)*10)/10)
const submissionRecordingRadiusOptions = [5,10,15,30] as const
type SubmissionRecordingRadius = typeof submissionRecordingRadiusOptions[number]
type SubmissionDecisionDialog = { recordId:string; title:string; startedAt:string; response:SubmissionResponse }
const normalizeSubmissionRecordingRadius = (value:unknown):SubmissionRecordingRadius => {
  const seconds = Number(value) as SubmissionRecordingRadius
  return submissionRecordingRadiusOptions.includes(seconds) ? seconds : 15
}
type NativeDialogMode = ''|'monitor-confirm'|'monitor-report'
export default function App() {
  const dialogParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const dialogMode = (dialogParams.get('dialog') || '') as NativeDialogMode
  const dialogId = dialogParams.get('dialogId') || ''
  const [dialogConfigReady, setDialogConfigReady] = useState(!dialogMode)
  const initialMainView = useMemo<MainViewState>(() => ({...loadMainViewState(),tab:'device'}),[])
  const [tab, setTab] = useState<AppTab>(initialMainView.tab)
  const previousMainTabRef = useRef<MainTab>(initialMainView.tab)
  const [windowFullscreen, setWindowFullscreen] = useState(false)
  const [windowScale, setWindowScale] = useState(1)
  const [windowLayoutTransition, setWindowLayoutTransition] = useState(false)
  const [separateScreenBusy, setSeparateScreenBusy] = useState(false)
  const [submissionEchoBusy, setSubmissionEchoBusy] = useState(false)
  const windowLayoutTransitionRef = useRef(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(initialMainView.settingsSection)
  const [clipboardPopup, setClipboardPopup] = useState(false)
  const [hotkeyEditing, setHotkeyEditing] = useState<HotkeyFieldKey|null>(null)
  const [hotkeyDraft, setHotkeyDraft] = useState('')
  const hotkeyOriginalRef = useRef('')
  const debugUnlockClicksRef = useRef<number[]>([])
  const themeTransitionActiveRef = useRef(false)
  const [clips, setClips] = useState<Clip[]>([])
  const [clipQuery, setClipQuery] = useState('')
  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([])
  const [selectedDeviceSerial, setSelectedDeviceSerial] = useState('')
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [deviceLoading, setDeviceLoading] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [deviceToolState, setDeviceToolState] = useState<DeviceToolState>({adb_available:false,output_dir:'',log:{active:false,device:'',path:'',started_at:''},recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},monitor:{active:false,pending:false,stopping:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}})
  const [deviceOperations, setDeviceOperations] = useState<DeviceOperation[]>([])
  const [submissionTasks, setSubmissionTasks] = useState<Record<string,SubmissionTask>>(loadSubmissionTasks)
  const [submissionRecordsOpen, setSubmissionRecordsOpen] = useState(false)
  const [submissionDrafts, setSubmissionDrafts] = useState<Record<string,SubmissionDraft>>(loadSubmissionDrafts)
  const [deviceLogRecords, setDeviceLogRecords] = useState<DeviceLogRecord[]>([])
  const [selectedLogRecordIds, setSelectedLogRecordIds] = useState<string[]>([])
  const [logRecordsLoading, setLogRecordsLoading] = useState(false)
  const [logRecordsBusy, setLogRecordsBusy] = useState<'delete'|'prepare'|null>(null)
  const [logRecordsDialog, setLogRecordsDialog] = useState(false)
  const [noTicketDetail, setNoTicketDetail] = useState<NoTicketDetail|null>(null)
  const [submissionDecisionDialog, setSubmissionDecisionDialog] = useState<SubmissionDecisionDialog|null>(null)
  const [submissionDecisionRemark, setSubmissionDecisionRemark] = useState('')
  const [submissionDecisionSteps, setSubmissionDecisionSteps] = useState<string[]>([])
  const [submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult] = useState('')
  const [submissionDecisionActualResult, setSubmissionDecisionActualResult] = useState('')
  const [submissionDecisionBusy, setSubmissionDecisionBusy] = useState<'create_bug'|'reanalyze'|null>(null)
  const [monitorDialog, setMonitorDialog] = useState<'confirm'|'ai-report'|null>(null)
  const [monitorSession, setMonitorSession] = useState<MonitorTask|null>(null)
  const [monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs] = useState(false)
  const [monitorAiSupplement, setMonitorAiSupplement] = useState('')
  const [monitorSupplementalImages, setMonitorSupplementalImages] = useState<SupplementalImage[]>([])
  const [monitorAiTemplateId, setMonitorAiTemplateId] = useState(defaultAiPromptTemplate.id)
  const [monitorTemplateMenuOpen, setMonitorTemplateMenuOpen] = useState(false)
  const [monitorSystemPromptDraft, setMonitorSystemPromptDraft] = useState('')
  const [monitorImagePasting, setMonitorImagePasting] = useState(false)
  const [monitorDefectSecond, setMonitorDefectSecond] = useState(0)
  const [monitorConfirmedSecond, setMonitorConfirmedSecond] = useState(0)
  const [monitorTimelineInteracting, setMonitorTimelineInteracting] = useState(false)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [monitorPreparingReport, setMonitorPreparingReport] = useState(false)
  const [submissionNotice, setSubmissionNotice] = useState('')
  const [monitorAnalysisRecordId, setMonitorAnalysisRecordId] = useState('')
  const [monitorPreviousSubmissionId, setMonitorPreviousSubmissionId] = useState('')
  const [monitorPreviewMounted, setMonitorPreviewMounted] = useState(false)
  const [monitorPreviewWidth, setMonitorPreviewWidth] = useState(320)
  const [dialogDeviceName, setDialogDeviceName] = useState('')
  const [deviceTaskBusy, setDeviceTaskBusy] = useState<'log'|'recording'|null>(null)
  const [screenPowerBusy, setScreenPowerBusy] = useState(false)
  const [screenMirrorReconnectKey, setScreenMirrorReconnectKey] = useState(0)
  const [screenMirror, setScreenMirror] = useState<ScreenMirrorState>({ok:true,active:false,ready:false,serial:'',backend:'scrcpy-stream',error:''})
  const [screenRevealState, setScreenRevealState] = useState<'waiting'|'revealing'|'revealed'>('waiting')
  const [screenViewportFrame, setScreenViewportFrame] = useState<ScreenRenderFrame|null>(null)
  const [config, setConfig] = useState({ hotkey: 'ctrl+shift+space', ai_submission_hotkey: 'ctrl+shift+b', screenshot_hotkey: 'ctrl+`', clipboard_hotkey: 'ctrl+shift+v', startup_enabled: false, clipboard_history_limit: 100, clipboard_history_width: 100, screenshot_history_height: 100, window_opacity: 0, theme: 'dark', theme_accent: '#DE7622', screenshot_output_dir: '', separate_screen_mode: true, analysis_endpoint_mode: 'auto', analysis_endpoint_effective_mode: 'local', analysis_endpoint: 'http://127.0.0.1:8011/submissions', packaged_application: false, current_version: '0.0.0', debug_version_editable: false, android_log_apps: [] as AndroidLogApp[], ai_prompt_templates: [{...defaultAiPromptTemplate}] as AiPromptTemplate[], ai_last_prompt_template_id: defaultAiPromptTemplate.id, submission_recording_radius_seconds: 15, submission_echo: true, font_app_title_size: 14, font_app_title_bold: true, font_feature_title_size: 25, font_feature_title_bold: true, font_feature_body_size: 12, font_feature_body_bold: false, font_description_size: 10, font_description_bold: false })
  const [debugVersionDraft, setDebugVersionDraft] = useState('0.0.0')
  const [updateState, setUpdateState] = useState<UpdateState>({ok:true,status:'idle',message:'尚未检查更新',current_version:'0.0.0',available_version:'',release_notes:[],mandatory:false,bytes_received:0,total_bytes:0,progress:0,update_endpoint:''})
  const [updateDialog, setUpdateDialog] = useState<'available'|'ready'|null>(null)
  const [updateDialogBusy, setUpdateDialogBusy] = useState(false)
  const [aiTemplateEditorId, setAiTemplateEditorId] = useState(defaultAiPromptTemplate.id)
  const [aiTemplateDraftName, setAiTemplateDraftName] = useState(defaultAiPromptTemplate.name)
  const [aiTemplateDraftPrompt, setAiTemplateDraftPrompt] = useState(defaultAiPromptTemplate.prompt)
  const [aiTemplateBusy, setAiTemplateBusy] = useState(false)
  const [zentaoConfig, setZentaoConfig] = useState({address:'', username:'', password:''})
  const [zentaoPasswordVisible, setZentaoPasswordVisible] = useState(false)
  const [zentaoLoading, setZentaoLoading] = useState(false)
  const [zentaoBusy, setZentaoBusy] = useState<'validate'|'save'|null>(null)
  const [zentaoStatus, setZentaoStatus] = useState<{kind:'success'|'error'; message:string}|null>(null)
  const [zentaoConnection, setZentaoConnection] = useState<ZentaoConnection>({visible:false,status:'expired',username:'',message:''})
  const [zentaoConfigExpanded, setZentaoConfigExpanded] = useState(true)
  const [environmentDialog, setEnvironmentDialog] = useState(false)
  const [environmentLoading, setEnvironmentLoading] = useState(false)
  const [environmentInstallBusy, setEnvironmentInstallBusy] = useState('')
  const [environmentStatus, setEnvironmentStatus] = useState<EnvironmentStatus>({ok:true,winget_available:false,tools:[]})
  const [cacheClearDialog, setCacheClearDialog] = useState(false)
  const [cacheClearBusy, setCacheClearBusy] = useState(false)
  const [clipboardClearDialog, setClipboardClearDialog] = useState(false)
  const [clipboardClearBusy, setClipboardClearBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [toastKind, setToastKind] = useState<'default'|'error'>('default')
  const [shot, setShot] = useState('')
  const [screenshotActive, setScreenshotActive] = useState(false)
  const [imageSize, setImageSize] = useState({width:0,height:0})
  const [viewport, setViewport] = useState({width:window.innerWidth,height:window.innerHeight})
  const [canvasFrame, setCanvasFrame] = useState({left:0,top:0,width:window.innerWidth,height:window.innerHeight})
  const [selection, setSelection] = useState<Selection|null>(null)
  const [selectionDraft, setSelectionDraft] = useState<Selection|null>(null)
  const [screenshotHistory, setScreenshotHistory] = useState<ScreenshotHistoryItem[]>([])
  const [screenshotHistoryId, setScreenshotHistoryId] = useState('')
  const [screenshotHistoryLoading, setScreenshotHistoryLoading] = useState(false)
  const [screenshotHistoryCollapsed, setScreenshotHistoryCollapsed] = useState(false)
  const [mode, setMode] = useState<'select'|'pen'|'arrow'|'rect'|'text'>('select')
  const [ink, setInk] = useState('#ef4444')
  const [strokeWidth, setStrokeWidth] = useState(4)
  const [textFontSize, setTextFontSize] = useState(32)
  const [draft, setDraft] = useState<Annotation|null>(null)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [screenshotActionBusy, setScreenshotActionBusy] = useState<'save'|'copy'|'submit'|null>(null)
  const [textInput, setTextInput] = useState('')
  const [textEditorPoint, setTextEditorPoint] = useState<Point|null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement|null>(null)
  const imageSourceRef = useRef('')
  const annotationsRef = useRef<Annotation[]>([])
  const annotationUndoRef = useRef<Annotation[][]>([])
  const annotationRedoRef = useRef<Annotation[][]>([])
  const interactionRef = useRef<EditorInteraction|null>(null)
  const screenshotActiveRef = useRef(false)
  const screenshotClosingRef = useRef(false)
  const clipSearchRef = useRef<HTMLInputElement>(null)
  const clipGridRef = useRef<HTMLDivElement>(null)
  const clipQueryRef = useRef('')
  const clipRequestRef = useRef(0)
  const clipSearchTimerRef = useRef<number | null>(null)
  const textEditorRef = useRef<HTMLTextAreaElement>(null)
  const screenCanvasRef = useRef<HTMLCanvasElement>(null)
  const screenKeyboardRef = useRef<HTMLTextAreaElement>(null)
  const screenDecoderRef = useRef<any>(null)
  const screenDecoderCodecRef = useRef('')
  const screenConfigRef = useRef<Uint8Array|null>(null)
  const screenNeedsKeyFrameRef = useRef(true)
  const screenSerialRef = useRef('')
  const screenSourceCanvasRef = useRef<HTMLCanvasElement|null>(null)
  const screenRenderFrameRef = useRef<ScreenRenderFrame|null>(null)
  const screenPointerIdsRef = useRef(new Set<number>())
  const screenFirstFrameSerialRef = useRef('')
  const screenRevealFrameRef = useRef(0)
  const screenRevealTimerRef = useRef(0)
  const screenMirrorStopTimersRef = useRef(new Map<string,number>())
  const externalScrcpyErrorRef = useRef('')
  const monitorPreviewRef = useRef<HTMLVideoElement>(null)
  const monitorTimelineInteractingRef = useRef(false)
  const monitorRestoredSystemPromptRef = useRef<string|null>(null)
  const deviceSelectRef = useRef<HTMLDivElement>(null)
  const selectedDeviceSerialRef = useRef('')
  const monitorTemplateSelectRef = useRef<HTMLDivElement>(null)
  const logAppsRequestRef = useRef(0)
  const logAppsLoadedSerialRef = useRef('')
  const deviceRefreshPromiseRef = useRef<Promise<void>|null>(null)
  const deviceRefreshCompletedAtRef = useRef(0)
  const monitorAutoStartAttemptRef = useRef('')
  const zentaoSessionRequestRef = useRef(0)
  const submissionPollsRef = useRef(new Map<string,object>())
  const submissionTasksRef = useRef(submissionTasks)
  const notifiedSubmissionFeedbackRef = useRef<Set<string>|null>(null)
  const submissionFeedbackOpenRequestRef = useRef(0)
  const submissionDecisionRemarksRef = useRef<Record<string,string>>({})
  const submissionRecordsRestoreRef = useRef(false)
  if (!notifiedSubmissionFeedbackRef.current)
    notifiedSubmissionFeedbackRef.current = new Set(Object.values(submissionTasks)
      .map(task=>submissionFeedbackKey(task.response)).filter(Boolean))
  const submissionDecisionRequestIdsRef = useRef<Record<string,string>>({})
  const resumedSubmissionTasksRef = useRef(false)
  const textInputRef = useRef('')
  const toastTimerRef = useRef<number|null>(null)
  const previousUpdateStatusRef = useRef<UpdateState['status']>('idle')
  const updateAnnotations = (next:Annotation[]|((current:Annotation[])=>Annotation[]), record=true) => {
    const current = annotationsRef.current
    const resolved = typeof next === 'function' ? next(current) : next
    if (JSON.stringify(resolved)===JSON.stringify(current)) return
    if (record) {
      annotationUndoRef.current = [...annotationUndoRef.current,current].slice(-50)
      annotationRedoRef.current = []
    }
    annotationsRef.current = resolved
    setAnnotations(resolved)
  }
  const replaceAnnotations = (next:Annotation[]) => {
    annotationsRef.current = next
    annotationUndoRef.current = []
    annotationRedoRef.current = []
    setAnnotations(next)
  }
  const undoAnnotations = () => {
    const previous = annotationUndoRef.current.pop()
    if (!previous) return
    annotationRedoRef.current = [...annotationRedoRef.current,annotationsRef.current].slice(-50)
    annotationsRef.current = previous
    setAnnotations(previous)
  }
  const redoAnnotations = () => {
    const next = annotationRedoRef.current.pop()
    if (!next) return
    annotationUndoRef.current = [...annotationUndoRef.current,annotationsRef.current].slice(-50)
    annotationsRef.current = next
    setAnnotations(next)
  }
  const beginMonitorTimelineInteraction = () => {
    monitorTimelineInteractingRef.current=true
    setMonitorTimelineInteracting(true)
  }
  const setMonitorTimelinePosition = (value:number) => {
    const second=normalizeMonitorSecond(value)
    monitorTimelineInteractingRef.current=false
    setMonitorTimelineInteracting(false)
    setMonitorDefectSecond(second)
    setMonitorConfirmedSecond(second)
  }
  const updateMonitorTimelinePreview = (value:number) => {
    const second=normalizeMonitorSecond(value)
    setMonitorDefectSecond(second)
    if(!monitorTimelineInteractingRef.current)setMonitorConfirmedSecond(second)
  }
  const annotationColors = ['#ef4444','#f97316','#eab308','#22c55e','#06b6d4','#3b82f6','#8b5cf6']
  const showToast = (s:string,kind:'default'|'error'='default') => {
    if (toastTimerRef.current!==null) window.clearTimeout(toastTimerRef.current)
    setToastKind(kind)
    setToast(s)
    toastTimerRef.current=window.setTimeout(()=>{setToast('');toastTimerRef.current=null},3200)
  }
  const refreshUpdateState = async (providedApi?:NativeApi) => {
    const nativeApi = providedApi || await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'get_update_state')) return
    try {
      const next = await nativeApi.get_update_state()
      if (next?.status) setUpdateState(next as UpdateState)
    } catch {}
  }
  const checkForUpdate = async (silent=false) => {
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'check_for_update')) {
      if (!silent) showToast('更新服务不可用','error')
      return
    }
    setUpdateState(value=>({...value,status:'checking',message:'正在检查更新'}))
    try {
      const next = await nativeApi.check_for_update()
      if (next?.status) {
        setUpdateState(next as UpdateState)
        if (!silent && next.status==='up_to_date') showToast('当前已是最新版本')
        else if (next.status==='available') setUpdateDialog('available')
        else if (!silent && next.status==='failed') showToast(next.message||'检查更新失败','error')
      }
    } catch (error) {
      if (!silent) showToast(error instanceof Error?error.message:'检查更新失败','error')
      await refreshUpdateState(nativeApi)
    }
  }
  const runUpdateAction = async () => {
    const nativeApi = await waitForApi(3000)
    if (!nativeApi) return
    if (updateState.status==='available') {
      setUpdateDialog('available')
      return
    }
    if (updateState.status==='ready') {
      setUpdateDialog('ready')
      return
    }
    if (updateState.status==='scheduled') {
      showToast('更新将在下次启动时生效')
      return
    }
    await checkForUpdate(false)
  }
  const confirmUpdateDownload = async () => {
    if (updateDialogBusy) return
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'download_update')) {
      showToast('更新下载服务不可用','error')
      return
    }
    setUpdateDialogBusy(true)
    try {
      const next = await nativeApi.download_update()
      if (!next?.status) throw new Error('更新服务未返回下载状态')
      setUpdateState(next as UpdateState)
      if (next.status==='failed') showToast(next.message||'下载更新失败','error')
      else {
        setUpdateDialog(null)
        showToast('更新包正在后台下载')
      }
    } catch (error) {
      showToast(error instanceof Error?error.message:'下载更新失败','error')
    } finally {
      setUpdateDialogBusy(false)
    }
  }
  const deferPreparedUpdate = async () => {
    if (updateDialogBusy) return
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'schedule_update')) {
      showToast('无法安排下次启动更新','error')
      return
    }
    setUpdateDialogBusy(true)
    try {
      const next = await nativeApi.schedule_update()
      if (!next?.ok || next.status!=='scheduled') throw new Error(next?.message||'无法安排下次启动更新')
      setUpdateState(next as UpdateState)
      setUpdateDialog(null)
      showToast('已准备更新，关闭并重新打开应用后生效')
    } catch (error) {
      showToast(error instanceof Error?error.message:'无法安排下次启动更新','error')
    } finally {
      setUpdateDialogBusy(false)
    }
  }
  const applyPreparedUpdate = async () => {
    if (updateDialogBusy) return
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'apply_update')) {
      showToast('更新助手不可用','error')
      return
    }
    setUpdateDialogBusy(true)
    setUpdateDialog(null)
    setUpdateState(value=>({...value,status:'applying',message:'正在重启并应用更新'}))
    try {
      const result = await nativeApi.apply_update()
      if (!result?.ok) throw new Error(result?.message||'无法立即更新')
    } catch (error) {
      setUpdateDialogBusy(false)
      showToast(error instanceof Error?error.message:'无法立即更新','error')
      await refreshUpdateState(nativeApi)
    }
  }
  const refreshZentaoSession = async (providedApi?: NativeApi):Promise<boolean|null> => {
    const requestId = ++zentaoSessionRequestRef.current
    const nativeApi = providedApi || await waitForApi(3000)
    if (!nativeApi || !hasApiMethod(nativeApi, 'check_zentao_session') ||
      !hasApiMethod(nativeApi, 'reconnect_zentao_session')) return false
    let checked:any
    try { checked = await nativeApi.check_zentao_session() } catch { return false }
    if (requestId !== zentaoSessionRequestRef.current || !checked) return null
    if (!checked.configured || checked.status === 'unconfigured') {
      setZentaoConnection({visible:false,status:'expired',username:'',message:String(checked.message || '')})
      return false
    }
    const checkedName = String(checked.display_name || checked.username || '')
    if (checked.status === 'online') {
      setZentaoConnection({visible:true,status:'online',username:checkedName,message:String(checked.message || '')})
      return true
    }
    setZentaoConnection({visible:true,status:'expired',username:checkedName,message:String(checked.message || 'Token 已过期')})
    await new Promise(resolve => window.setTimeout(resolve, 500))
    if (requestId !== zentaoSessionRequestRef.current) return null
    setZentaoConnection({visible:true,status:'reconnecting',username:checkedName,message:'正在重新登录禅道'})
    let reconnected:any
    try { reconnected = await nativeApi.reconnect_zentao_session() } catch {
      reconnected = {configured:true,status:'expired',username:checkedName,message:'禅道重新登录失败'}
    }
    if (requestId !== zentaoSessionRequestRef.current) return null
    const nextName = String(reconnected?.display_name || reconnected?.username || checkedName)
    const online = reconnected?.status === 'online'
    setZentaoConnection({
      visible: reconnected?.configured !== false,
      status: online ? 'online' : 'expired',
      username: nextName,
      message: String(reconnected?.message || (online ? '禅道已连接' : '禅道登录已过期')),
    })
    return online
  }
  const addDeviceOperation = (feature:string, message:string, status:DeviceOperation['status']='success', path='') => {
    const now = new Date()
    const entry: DeviceOperation = {
      id: `${now.getTime()}-${Math.random().toString(16).slice(2)}`,
      feature,
      message,
      status,
      path: path || undefined,
      time: now.toLocaleTimeString('zh-CN', {hour12:false}),
    }
    setDeviceOperations(current => [entry, ...current].slice(0, 30))
  }
  const upsertDeviceOperation = (entry:DeviceOperation) => {
    setDeviceOperations(current => {
      const existing = current.find(item=>item.id===entry.id)
      if (!existing) return [entry,...current].slice(0,30)
      return [entry,...current.filter(item=>item.id!==entry.id)].slice(0,30)
    })
  }
  const submissionPresentation = (response:SubmissionResponse, sessionPath:string) => {
    const duplicatePrefix = response.duplicate ? '已复用相同提交，' : ''
    if (response.status === 'queued')
      return {message:`${duplicatePrefix}已进入分析队列`,status:'info' as const,path:sessionPath}
    if (response.status === 'analyzing')
      return {message:'AI 正在分析日志',status:'info' as const,path:sessionPath}
    if (response.status === 'reanalyzing' || response.decisionStatus === 'reanalyzing')
      return {message:'正在根据补充说明重新分析',status:'info' as const,path:sessionPath}
    if (response.status === 'creating_bug')
      return {message:`分析完成，正在创建禅道 BUG${response.product?.name?` · ${response.product.name}`:''}`,status:'info' as const,path:sessionPath}
    if (response.status === 'expired' || response.decisionStatus === 'expired')
      return {message:'禅道分析数据已过期，请重新发起提单',status:'error' as const,path:sessionPath}
    if (response.status === 'failed')
      return {message:response.error || response.message || '日志分析失败',status:'error' as const,path:sessionPath}
    if (response.outcome?.action === 'create_bug')
      return {
        message:`BUG #${response.outcome.bugId} 已创建 · ${response.outcome.title || response.analysis?.title || '查看详情'}`,
        status:'success' as const,
        url:response.outcome.bugUrl,
        linkLabel:`打开 BUG #${response.outcome.bugId}`,
      }
    if (response.outcome?.action === 'notify_dingtalk')
      return {message:`未自动提单：${response.outcome.reason}`,status:'info' as const,path:sessionPath}
    if (requiresSubmissionConfirmation(response))
      return {message:response.analysis?.title?`分析完成，请确认提单 · ${response.analysis.title}`:'分析完成，请确认是否提单',status:'info' as const,path:sessionPath}
    return {message:response.analysis?.title?`分析完成 · ${response.analysis.title}`:'日志分析完成',status:'success' as const,path:sessionPath}
  }
  const updateSubmissionTask = (raw:any, feature:string, sessionPath:string,
    pendingDecision?:PendingSubmissionDecision|null) => {
    const submissionId = normalizeSubmissionResponse(raw).submissionId
    if (!submissionId) return normalizeSubmissionResponse(raw)
    const previous = submissionTasksRef.current[submissionId]
    const reconciled = reconcileSubmissionResponse(previous?.response,raw,
      pendingDecision===undefined?previous?.pendingDecision:pendingDecision||undefined)
    if (reconciled.stale) return reconciled.response
    const response = reconciled.response
    const operationId = `submission:${response.submissionId}`
    const presentation = submissionPresentation(response,sessionPath)
    const now = new Date()
    upsertDeviceOperation({
      id:operationId,
      feature,
      message:presentation.message,
      status:presentation.status,
      path:presentation.path,
      url:presentation.url,
      linkLabel:presentation.linkLabel,
      submissionId:response.echo!==false&&response.analysis?response.submissionId:undefined,
      analysisEndpoint:response.analysis_endpoint,
      time:now.toLocaleTimeString('zh-CN',{hour12:false}),
    })
    const entries = Object.entries({...submissionTasksRef.current,[response.submissionId]:{
      response,feature,sessionPath:sessionPath||previous?.sessionPath||'',operationId,updatedAt:Date.now(),
      pendingDecision:reconciled.pendingDecision,
    }}).sort((left,right)=>right[1].updatedAt-left[1].updatedAt)
    submissionTasksRef.current = Object.fromEntries(entries)
    setSubmissionTasks(submissionTasksRef.current)
    return response
  }
  useEffect(() => {
    try { persistSubmissionTasks(submissionTasks) } catch {}
  },[submissionTasks])
  useEffect(() => {
    if (dialogMode) return
    for (const task of Object.values(submissionTasks)) {
      const response = task.response
      const key = submissionFeedbackKey(response)
      if (!key || notifiedSubmissionFeedbackRef.current!.has(key)) continue
      notifiedSubmissionFeedbackRef.current!.add(key)
      const bugOutcome = response.outcome?.action==='create_bug' ? response.outcome : null
      const title = bugOutcome ? `禅道 BUG #${bugOutcome.bugId} 已创建` : '禅道分析结果已返回'
      void waitForApi(1200).then(nativeApi=>{
        if (hasApiMethod(nativeApi,'notify_submission_feedback'))
          return nativeApi.notify_submission_feedback(response.submissionId,key,title,
            `${response.analysis?.title||'点击查看回显结果'}${requiresSubmissionConfirmation(response)?' · 请确认提单':''}`,
            response.analysis_endpoint||'')
      }).catch(()=>{})
    }
  },[submissionTasks,dialogMode])
  useEffect(() => {
    try { persistSubmissionDrafts(submissionDrafts) } catch {}
  },[submissionDrafts])
  const resetClipboardScroll = () => {
    const grid = clipGridRef.current
    if (!grid) return
    grid.scrollLeft = 0
    grid.scrollTop = 0
  }
  const updateCanvasFrame = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) setCanvasFrame({left:rect.left,top:rect.top,width:rect.width,height:rect.height})
  }
  useEffect(() => {
    document.body.classList.toggle('clipboard-popup-active', clipboardPopup)
    return () => document.body.classList.remove('clipboard-popup-active')
  }, [clipboardPopup])
  useEffect(() => {
    clipQueryRef.current = clipQuery
  }, [clipQuery])
  useEffect(() => () => {
    if (clipSearchTimerRef.current !== null) window.clearTimeout(clipSearchTimerRef.current)
  }, [])
  useEffect(() => {
    if (!deviceMenuOpen && !monitorTemplateMenuOpen) return
    const closeMenu = (event:PointerEvent) => {
      if (!deviceSelectRef.current?.contains(event.target as Node)) setDeviceMenuOpen(false)
      if (!monitorTemplateSelectRef.current?.contains(event.target as Node)) setMonitorTemplateMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeMenu)
    return () => document.removeEventListener('pointerdown', closeMenu)
  }, [deviceMenuOpen, monitorTemplateMenuOpen])
  useEffect(() => {
    if (!logRecordsDialog) setNoTicketDetail(null)
  },[logRecordsDialog])
  useEffect(() => {
    if (monitorDialog!=='ai-report') setMonitorTemplateMenuOpen(false)
  },[monitorDialog])
  useEffect(() => {
    if (!clipboardPopup) return
    resetClipboardScroll()
    let firstFrame = 0
    let secondFrame = 0
    firstFrame = window.requestAnimationFrame(() => {
      resetClipboardScroll()
      secondFrame = window.requestAnimationFrame(resetClipboardScroll)
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [clipboardPopup])
  useEffect(() => {
    document.body.classList.toggle('theme-light', config.theme === 'light')
    return () => document.body.classList.remove('theme-light')
  }, [config.theme])
  useEffect(() => {
    document.body.classList.toggle('webview-dialog-window', !!dialogMode)
    return () => document.body.classList.remove('webview-dialog-window')
  }, [dialogMode])
  useEffect(() => {
    const publishView = () => {
      const main = document.querySelector<HTMLElement>('.main')
      const rect = main?.getBoundingClientRect()
      window.chrome?.webview?.postMessage({
        kind:'app-view',
        view:tab,
        bounds:rect ? {x:rect.x,y:rect.y,width:rect.width,height:rect.height} : null,
      })
    }
    const frame = window.requestAnimationFrame(publishView)
    window.addEventListener('resize',publishView)
    if (tab === 'settings' || tab === 'device' || tab === 'devicemesh') previousMainTabRef.current = tab
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize',publishView)
    }
  }, [tab,windowFullscreen,windowScale])
  useEffect(() => {
    if (tab !== 'settings' && tab !== 'device' && tab !== 'devicemesh') return
    try { saveMainViewState({tab,settingsSection}) } catch {}
  },[tab,settingsSection])
  useEffect(() => {
    window.focusSearch = (reconnectDevice=false) => {
      setClipboardPopup(false)
      setTab(previousMainTabRef.current)
      if (reconnectDevice && previousMainTabRef.current === 'device')
        setScreenMirrorReconnectKey(value=>value+1)
      window.requestAnimationFrame(() => window.focus())
    }
    window.restoreMain = () => {
      document.body.classList.remove('screenshot-active', 'screenshot-closing')
      setScreenshotActive(false)
      setClipboardPopup(false)
      setTab(previousMainTabRef.current)
    }
    window.openScreenshot = (url='', path='') => {
      // Hide the previous page before the pending capture request resolves.
      document.body.classList.remove('screenshot-closing')
      document.body.classList.add('screenshot-active')
      const activate = (capture:any) => {
        const data = typeof capture === 'string' ? capture : capture?.data || ''
        if (!data) {
          document.body.classList.remove('screenshot-active')
          return
        }
        setClipboardPopup(false)
        setShot(data)
        replaceAnnotations([])
        setDraft(null)
        setSelection(null)
        setSelectionDraft(null)
        setMode('select')
        setScreenshotHistoryId(typeof capture === 'string' ? '' : capture?.history_id || '')
        setScreenshotActive(true)
        setTab('screenshot')
        void refreshScreenshotHistory()
      }
      if (url) activate({data:url, history_id:path})
      else void (async () => {
        const a = await waitForApi(3000)
        if (!hasApiMethod(a, 'get_pending_screenshot')) {
          document.body.classList.remove('screenshot-active')
          return
        }
        try {
          const pending = await a.get_pending_screenshot()
          activate(pending)
        } catch {
          document.body.classList.remove('screenshot-active')
        }
      })()
    }
    window.openClipboard = () => {
      setClipboardPopup(true)
      setClipQuery('')
      clipQueryRef.current = ''
      setTab('clipboard')
      void refreshClips('')
      resetClipboardScroll()
      window.requestAnimationFrame(() => {
        resetClipboardScroll()
        window.requestAnimationFrame(() => {
          resetClipboardScroll()
          clipSearchRef.current?.focus()
        })
      })
    }
    let active = true
    const loadInitialData = async () => {
      const a = await waitForApi()
      if (!active || !a) return
      try {
        const nextConfig = await a.get_config()
        if (active && nextConfig) {
          setConfig(nextConfig)
          setDebugVersionDraft(String(nextConfig.current_version||'0.0.0'))
        }
      } catch {}
      if (active) setDialogConfigReady(true)
      if (active) await refreshUpdateState(a)
      try {
        const history = await a.get_clipboard_history('')
        if (active && history) setClips(history)
      } catch {}
      if (active) {
        const online = await refreshZentaoSession(a)
        if (active && online !== null) setZentaoConfigExpanded(!online)
      }
    }
    loadInitialData()
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (updateState.status!=='downloading') return
    const timer = window.setInterval(()=>void refreshUpdateState(),500)
    return () => window.clearInterval(timer)
  },[updateState.status])
  useEffect(() => {
    const previous = previousUpdateStatusRef.current
    previousUpdateStatusRef.current = updateState.status
    if (updateState.status==='ready' && previous!=='ready') setUpdateDialog('ready')
    if (updateState.status==='failed' && previous==='downloading')
      showToast(updateState.message||'下载或校验更新包失败','error')
  },[updateState.status,updateState.message])
  useEffect(() => {
    screenshotActiveRef.current = screenshotActive
    document.body.classList.toggle('screenshot-active', screenshotActive)
    return () => document.body.classList.remove('screenshot-active')
  }, [screenshotActive])
  useEffect(() => {
    if (!screenshotActive) return
    const onResize = () => {
      setViewport({width:window.innerWidth,height:window.innerHeight})
      window.requestAnimationFrame(updateCanvasFrame)
    }
    const onKeyDown = (event:KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finishScreenshot()
      }
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('keydown', onKeyDown)
    onResize()
    window.requestAnimationFrame(updateCanvasFrame)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [screenshotActive])
  useEffect(() => {
    if (!screenshotActive) return
    const onAnnotationShortcut = (event:KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !['z','y'].includes(event.key.toLowerCase())) return
      if (event.target===textEditorRef.current) return
      event.preventDefault()
      if (event.key.toLowerCase()==='z' && event.shiftKey) redoAnnotations()
      else if (event.key.toLowerCase()==='z') undoAnnotations()
      else redoAnnotations()
    }
    window.addEventListener('keydown',onAnnotationShortcut)
    return () => window.removeEventListener('keydown',onAnnotationShortcut)
  },[screenshotActive])
  useEffect(() => {
    if (!logRecordsDialog) return
    const closeLogRecords = (event:KeyboardEvent) => {
      if (event.key !== 'Escape' || logRecordsBusy) return
      event.preventDefault()
      setLogRecordsDialog(false)
    }
    window.addEventListener('keydown',closeLogRecords)
    return () => window.removeEventListener('keydown',closeLogRecords)
  },[logRecordsDialog,logRecordsBusy])
  useEffect(() => {
    if (!textEditorPoint) return
    window.requestAnimationFrame(() => {
      const editor = textEditorRef.current
      if (!editor) return
      editor.focus()
      editor.setSelectionRange(editor.value.length, editor.value.length)
      editor.style.height = 'auto'
      editor.style.height = `${editor.scrollHeight}px`
    })
  }, [textEditorPoint])
  useEffect(() => {
    const editor = textEditorRef.current
    if (!editor) return
    editor.style.height = 'auto'
    editor.style.height = `${editor.scrollHeight}px`
  }, [textInput, textFontSize])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !shot) return
    const drawRoundedRect = (ctx:CanvasRenderingContext2D, x:number, y:number, w:number, h:number, radius:number) => {
      const left = Math.min(x, x + w)
      const top = Math.min(y, y + h)
      const right = Math.max(x, x + w)
      const bottom = Math.max(y, y + h)
      const r = Math.min(radius, (right - left) / 2, (bottom - top) / 2)
      ctx.beginPath()
      ctx.moveTo(left + r, top)
      ctx.lineTo(right - r, top)
      ctx.quadraticCurveTo(right, top, right, top + r)
      ctx.lineTo(right, bottom - r)
      ctx.quadraticCurveTo(right, bottom, right - r, bottom)
      ctx.lineTo(left + r, bottom)
      ctx.quadraticCurveTo(left, bottom, left, bottom - r)
      ctx.lineTo(left, top + r)
      ctx.quadraticCurveTo(left, top, left + r, top)
      ctx.closePath()
      ctx.stroke()
    }
    const drawArrow = (ctx:CanvasRenderingContext2D, x:number, y:number, w:number, h:number) => {
      const endX = x + w
      const endY = y + h
      const angle = Math.atan2(h, w)
      const head = Math.max(10, (ctx.lineWidth || 3) * 4)
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(endX, endY)
      ctx.moveTo(endX, endY)
      ctx.lineTo(endX - head * Math.cos(angle - Math.PI / 6), endY - head * Math.sin(angle - Math.PI / 6))
      ctx.moveTo(endX, endY)
      ctx.lineTo(endX - head * Math.cos(angle + Math.PI / 6), endY - head * Math.sin(angle + Math.PI / 6))
      ctx.stroke()
    }
    const drawWrappedText = (ctx:CanvasRenderingContext2D, text:string, x:number, y:number, fontSize:number, maxWidth:number) => {
      const lines:string[] = []
      const safeWidth = Number.isFinite(maxWidth) ? Math.max(1, maxWidth) : Number.POSITIVE_INFINITY
      text.split('\n').forEach(paragraph => {
        if (!paragraph) {
          lines.push('')
          return
        }
        let line = ''
        Array.from(paragraph).forEach(character => {
          const candidate = line + character
          if (line && ctx.measureText(candidate).width > safeWidth) {
            lines.push(line)
            line = character
          } else {
            line = candidate
          }
        })
        lines.push(line)
      })
      const lineHeight = Math.round(fontSize * 1.25)
      lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight))
    }
    const drawAnnotation = (ctx:CanvasRenderingContext2D, annotation:Annotation, maxTextWidth=Number.POSITIVE_INFINITY) => {
      ctx.strokeStyle = annotation.color
      ctx.fillStyle = annotation.color
      ctx.lineWidth = annotation.width || Math.max(3, Math.round((imageSize.width || 1920) / 480))
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      if (annotation.type === 'rect') drawRoundedRect(ctx, annotation.x, annotation.y, annotation.w, annotation.h, 8)
      if (annotation.type === 'arrow') drawArrow(ctx, annotation.x, annotation.y, annotation.w, annotation.h)
      if (annotation.type === 'pen') {
        const points = annotation.points || []
        if (points.length > 1) {
          ctx.beginPath()
          ctx.moveTo(points[0].x, points[0].y)
          points.slice(1).forEach(point => ctx.lineTo(point.x, point.y))
          ctx.stroke()
        }
      }
      if (annotation.type === 'text') {
        const fontSize = Math.max(12, annotation.fontSize || Math.max(22, Math.round((imageSize.width || 1920) / 68)))
        ctx.font = `${fontSize}px sans-serif`
        ctx.textBaseline = 'top'
        drawWrappedText(ctx, annotation.text || '', annotation.x, annotation.y, fontSize, maxTextWidth)
        ctx.textBaseline = 'alphabetic'
      }
    }
    const render = () => {
      const image = imageRef.current
      const ctx = canvas.getContext('2d')
      if (!image || !ctx) return
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0)
      ctx.fillStyle = 'rgba(10, 13, 22, .56)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const activeSelection = selectionDraft || selection
      if (activeSelection) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(activeSelection.x, activeSelection.y, activeSelection.w, activeSelection.h)
        ctx.clip()
        ctx.drawImage(image, 0, 0)
        annotations.forEach(annotation => drawAnnotation(ctx, annotation, activeSelection.x + activeSelection.w - annotation.x))
        if (draft) drawAnnotation(ctx, draft)
        ctx.restore()
      }
      if (!activeSelection && draft) drawAnnotation(ctx, draft)
    }
    if (imageSourceRef.current !== shot || !imageRef.current) {
      const image = new Image()
      imageSourceRef.current = shot
      imageRef.current = null
      image.onload = () => {
        if (imageSourceRef.current === shot) {
          imageRef.current = image
          setImageSize({width:image.naturalWidth,height:image.naturalHeight})
          render()
          window.requestAnimationFrame(updateCanvasFrame)
        }
      }
      image.src = shot
    } else {
      render()
    }
  }, [shot, annotations, draft, selection, selectionDraft, imageSize])
  const filteredClips = useMemo(()=>clips.filter(c=>{
    const query = clipQuery.toLowerCase().trim()
    if (!query) return true
    if (c.type === 'image') return `${c.width || ''}x${c.height || ''} 图片 image`.toLowerCase().includes(query)
    return c.text.toLowerCase().includes(query)
  }),[clips,clipQuery])
  const selectedDevice = androidDevices.find(device => device.serial === selectedDeviceSerial) || null
  const selectedDeviceName = selectedDevice?.model?.trim() || selectedDevice?.product?.trim() ||
    selectedDevice?.serial || dialogDeviceName || '当前设备'
  const deviceReady = selectedDevice?.state === 'device'
  const androidLogApps = useMemo<AndroidLogApp[]>(() => {
    const seen = new Set<string>()
    return (Array.isArray(config.android_log_apps) ? config.android_log_apps : []).flatMap(item => {
      const packageName = typeof item?.package === 'string' ? item.package.trim() : ''
      if (!packageName || seen.has(packageName)) return []
      seen.add(packageName)
      return [{name: typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : packageName, package: packageName}]
    })
  }, [config.android_log_apps])
  const aiPromptTemplates = useMemo(
    ()=>normalizeAiPromptTemplates(config.ai_prompt_templates),
    [config.ai_prompt_templates],
  )
  const monitorAiTemplate = aiPromptTemplates.find(item=>item.id===monitorAiTemplateId) || aiPromptTemplates[0]
  useEffect(() => {
    if (monitorDialog!=='ai-report') return
    if (monitorRestoredSystemPromptRef.current!==null) {
      setMonitorSystemPromptDraft(monitorRestoredSystemPromptRef.current)
      monitorRestoredSystemPromptRef.current=null
      return
    }
    setMonitorSystemPromptDraft(monitorAiTemplate?.prompt||'')
  },[monitorDialog,monitorAiTemplateId])
  useEffect(() => {
    const first = aiPromptTemplates[0]
    const configuredId = String(config.ai_last_prompt_template_id||'')
    setMonitorAiTemplateId(current=>aiPromptTemplates.some(item=>item.id===configuredId)
      ? configuredId
      : aiPromptTemplates.some(item=>item.id===current)?current:first.id)
    setAiTemplateEditorId(current=>{
      const selected = aiPromptTemplates.find(item=>item.id===current) || first
      setAiTemplateDraftName(selected.name)
      setAiTemplateDraftPrompt(selected.prompt)
      return selected.id
    })
  },[aiPromptTemplates,config.ai_last_prompt_template_id])
  const selectableLogRecords = deviceLogRecords.filter(item=>!item.active)
  const allLogRecordsSelected = selectableLogRecords.length > 0 &&
    selectableLogRecords.every(item=>selectedLogRecordIds.includes(item.id))
  const submissionTaskByRecordId = useMemo(() => {
    const tasks = Object.values(submissionTasks).sort((left,right)=>right.updatedAt-left.updatedAt)
    return Object.fromEntries(deviceLogRecords.flatMap(record => {
      const recordPaths = [record.session_path,record.path].filter(Boolean).map(value=>normalizedFilePath(value!))
      const task = tasks.find(candidate => {
        const taskPath = normalizedFilePath(candidate.sessionPath)
        if (!taskPath) return false
        return recordPaths.some(recordPath=>recordPath===taskPath||recordPath.startsWith(`${taskPath}\\`)||taskPath.startsWith(`${recordPath}\\`))
      })
      return task ? [[record.id,task]] : []
    })) as Record<string,SubmissionTask>
  },[deviceLogRecords,submissionTasks])
  const reusableAiSubmissionByRecordId = useMemo(() => {
    const tasks = Object.values(submissionTasks)
      .filter(task=>task.response.submissionSource==='ai_one_click' &&
        task.response.status==='analyzed' && task.response.outcome?.action==='notify_dingtalk')
      .sort((left,right)=>right.updatedAt-left.updatedAt)
    return Object.fromEntries(deviceLogRecords.flatMap(record => {
      const recordPaths = [record.session_path,record.path].filter(Boolean).map(value=>normalizedFilePath(value!))
      const task = tasks.find(candidate => {
        const taskPath = normalizedFilePath(candidate.sessionPath)
        if (!taskPath) return false
        return recordPaths.some(recordPath=>recordPath===taskPath||recordPath.startsWith(`${taskPath}\\`)||taskPath.startsWith(`${recordPath}\\`))
      })
      return task ? [[record.id,task]] : []
    })) as Record<string,SubmissionTask>
  },[deviceLogRecords,submissionTasks])
  const submissionHistory = useMemo(() => Object.values(submissionTasks)
    .sort((left,right)=>right.updatedAt-left.updatedAt), [submissionTasks])
  const monitorState = deviceToolState.monitor || {active:false,pending:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}
  const monitorTimelineDuration = useMemo(()=>monitorPreviewDuration(monitorSession),[monitorSession])
  const monitorTimelineMax = Math.max(.1,normalizeMonitorSecond(monitorTimelineDuration))
  const monitorPreviewSegment = useMemo(() => {
    const segments = Array.isArray(monitorSession?.preview_segments)
      ? [...monitorSession.preview_segments].sort((left, right) => left.start_second - right.start_second)
      : []
    if (!segments.length) return null
    const exact = segments.find(segment => monitorDefectSecond >= segment.start_second &&
      monitorDefectSecond <= segment.start_second + segment.duration_seconds)
    if (exact) return exact
    return segments.reduce((nearest, segment) => {
      const nearestDistance = Math.min(
        Math.abs(monitorDefectSecond - nearest.start_second),
        Math.abs(monitorDefectSecond - nearest.start_second - nearest.duration_seconds),
      )
      const distance = Math.min(
        Math.abs(monitorDefectSecond - segment.start_second),
        Math.abs(monitorDefectSecond - segment.start_second - segment.duration_seconds),
      )
      return distance < nearestDistance ? segment : nearest
    })
  }, [monitorSession, monitorDefectSecond])
  const monitorFrameSessionKey = monitorSession
    ? `${monitorSession.session_id||''}|${monitorSession.session_path||monitorSession.path||''}`
    : ''
  const monitorFrameKey = monitorPreviewSegment&&monitorFrameSessionKey
    ? `${monitorFrameSessionKey}|${Math.round(monitorConfirmedSecond*10)}`
    : ''
  const monitorFrames = useMonitorFramePreview({
    videoRef:monitorPreviewRef,
    enabled:monitorDialog==='ai-report'&&monitorPreviewMounted&&!monitorPreparingReport,
    sessionKey:monitorFrameSessionKey,segment:monitorPreviewSegment,
    second:monitorDefectSecond,confirmedSecond:monitorConfirmedSecond,
    interacting:monitorTimelineInteracting,
  })
  const monitorPreviewState=monitorFrames.state
  const currentMonitorDefectFrame=monitorFrames.snapshot?.key.startsWith(`${monitorFrameSessionKey}|`)
    ? monitorFrames.snapshot : null
  const monitorActualImages = monitorSupplementalImages.filter(item=>item.role==='defect_screenshot')
  const monitorExpectedImages = monitorSupplementalImages.filter(item=>item.role==='expected_screenshot')
  const monitorScreenshotPreview = monitorActualImages.find(item=>item.path===monitorSession?.screenshot_path) || monitorActualImages[0] || null
  const updateMonitorPreviewWidth = (video: HTMLVideoElement) => {
    if (!video.videoWidth || !video.videoHeight) return
    const stageHeight = video.parentElement?.clientHeight || video.clientHeight || 600
    const naturalWidth = stageHeight * video.videoWidth / video.videoHeight
    setMonitorPreviewWidth(Math.round(Math.max(260, Math.min(520, naturalWidth))))
  }
  const openMonitorFrameInViewer = async () => {
    const snapshot=currentMonitorDefectFrame
    if(!snapshot||snapshot.key!==monitorFrameKey||monitorTimelineInteracting){
      showToast('当前帧仍在定位，请稍后重试')
      return
    }
    try{
      const data=await encodeFrameSnapshot(snapshot)
      const result=await call('open_monitor_frame',data,snapshot.second)
      if(result&&result.ok===false)showToast(result.message||'无法用系统图片查看器打开当前帧','error')
    }catch(error){showToast(error instanceof Error?error.message:'无法生成当前帧','error')}
  }
  useEffect(() => {
    if (monitorDialog !== 'ai-report') {
      setMonitorPreviewMounted(false)
      return
    }
    setMonitorPreviewMounted(false)
    let frame = 0
    const timer = window.setTimeout(() => {
      frame = window.requestAnimationFrame(() => setMonitorPreviewMounted(true))
    }, 80)
    return () => {
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
    }
  }, [monitorDialog, monitorFrameSessionKey])
  useEffect(() => {
    if (!submissionNotice) return
    const timer = window.setTimeout(()=>setSubmissionNotice(''),6000)
    return () => window.clearTimeout(timer)
  },[submissionNotice])
  const call = async (name:string,...args:any[]) => {
    const a = await waitForApi(1200)
    if (!hasApiMethod(a, name)) { showToast('请在 Windows 桌面应用中运行此功能'); return null }
    try { return await a[name](...args) } catch(e) { showToast(String(e)); return null }
  }
  const closeNativeDialog = async (result:Record<string,any> = {}) => {
    if (!dialogId) return null
    return await call('close_webview_dialog', dialogId, result)
  }
  const hideNativeDialog = async (progress:Record<string,any> = {}) => {
    if (!dialogMode || !dialogId) return true
    const nativeApi = await waitForApi(1200)
    if (!hasApiMethod(nativeApi,'hide_webview_dialog')) return true
    try {
      const result = await nativeApi.hide_webview_dialog(dialogId,progress)
      if (result?.ok) return true
      showToast(result?.message||'无法收起提单窗口','error')
    } catch (error) { showToast(String(error),'error') }
    return false
  }
  useEffect(() => {
    if (!dialogMode || !dialogConfigReady || !monitorDialog || !monitorSession) return
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(()=>{
      secondFrame = window.requestAnimationFrame(()=>{
        if (document.querySelector('.monitor-dialog-window'))
          window.chrome?.webview?.postMessage({kind:'webview-dialog-ready',dialog_id:dialogId})
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  },[dialogMode,dialogId,dialogConfigReady,monitorDialog,!!monitorSession])
  const beginDialogDrag = () => {
    if (!dialogMode || !dialogId) return
    if (window.chrome?.webview) {
      window.chrome.webview.postMessage('window:drag')
      return
    }
    void call('begin_webview_dialog_drag', dialogId)
  }
  useEffect(() => {
    if (!dialogMode || !dialogId) return
    let active = true
    void (async () => {
      const nativeApi = await waitForApi(3000)
      if (!active || !hasApiMethod(nativeApi, 'get_webview_dialog_context')) return
      try {
        const context = await nativeApi.get_webview_dialog_context(dialogId)
        if (!active || !context?.ok) return
        const device = context.selected_device as AndroidDevice | undefined
        if (device?.serial) {
          setAndroidDevices([device])
          selectedDeviceSerialRef.current = device.serial
          setSelectedDeviceSerial(device.serial)
        }
        setDialogDeviceName(String(context.device_name || device?.model || device?.product || ''))
        if (Array.isArray(context.android_log_apps))
          setConfig(current => ({...current,android_log_apps:context.android_log_apps}))
        if (context.session) setMonitorSession(context.session as MonitorTask)
        if (context.analysis_record_id !== undefined)
          setMonitorAnalysisRecordId(String(context.analysis_record_id || ''))
        if (context.previous_submission_id !== undefined)
          setMonitorPreviousSubmissionId(String(context.previous_submission_id || ''))
        if (context.template_id) setMonitorAiTemplateId(String(context.template_id))
        if (context.system_prompt) monitorRestoredSystemPromptRef.current = String(context.system_prompt)
        if (context.additional_context !== undefined) setMonitorAiSupplement(String(context.additional_context || ''))
        if (Array.isArray(context.supplemental_images)) {
          setMonitorSupplementalImages(context.supplemental_images
            .map((item:any) => normalizeSupplementalImage(item))
            .filter((item:SupplementalImage|null):item is SupplementalImage => item !== null))
        }
        if (context.defect_second !== undefined)
          setMonitorTimelinePosition(normalizeMonitorSecond(Number(context.defect_second) || 0))
        if (dialogMode === 'monitor-confirm') {
          setMonitorDeleteUnusedLogs(false)
          setMonitorDialog('confirm')
        } else if (dialogMode === 'monitor-report') {
          setMonitorDeleteUnusedLogs(false)
          setMonitorDialog('ai-report')
        }
      } catch (error) {
        if (active) showToast(error instanceof Error ? error.message : '无法加载弹窗内容', 'error')
      }
    })()
    return () => { active = false }
  }, [dialogMode, dialogId])
  useEffect(() => {
    const nativeWebView = window.chrome?.webview
    if (!nativeWebView) return
    const onMessage = (event:MessageEvent) => {
      const message:any = event.data || {}
      if (message.kind !== 'webview-dialog-result' && message.kind !== 'webview-dialog-progress') return
      const result = message.result || {}
      if (dialogMode) return
      if (message.dialog_type === 'monitor-confirm' || message.dialog_type === 'monitor-report') {
        if (message.kind==='webview-dialog-progress') {
          if (result.operation_id) upsertDeviceOperation({
            id:String(result.operation_id),feature:String(result.feature||'AI 一键提单'),
            message:String(result.message||'正在提交日志与附件'),status:'info',path:String(result.session_path||''),
            time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
          })
          return
        }
        if (result.operation_id) setDeviceOperations(current=>current.filter(item=>item.id!==result.operation_id))
        const submission = result.submission
        const submissionId = String(submission?.submissionId || submission?.submission_id || result.submission_id || '')
        if (submissionId) {
          const feature = String(result.feature || 'AI 一键提单')
          const sessionPath = String(result.session_path || submission?.session_path || submission?.path || '')
          const response = updateSubmissionTask(submission || result, feature, sessionPath)
          if (response.status === 'failed')
            setSubmissionNotice(submissionPresentation(response, sessionPath).message)
          if (pendingSubmissionStatuses.has(response.status))
            void pollPhoneMonitorAnalysis(response.submissionId, sessionPath, feature, response.analysis_endpoint)
        } else if (result.action === 'error' && result.message) {
          const feature = String(result.feature || 'AI 一键提单')
          const sessionPath = String(result.session_path || '')
          upsertDeviceOperation({
            id:`submission-error:${Date.now()}`,
            feature,
            message:String(result.message),
            status:'error',
            path:sessionPath || undefined,
            time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
          })
          setSubmissionNotice(String(result.message))
        }
        void refreshDeviceToolState()
        void refreshDeviceLogRecords(selectedDeviceSerial)
      }
    }
    nativeWebView.addEventListener('message', onMessage)
    return () => nativeWebView.removeEventListener('message', onMessage)
  }, [dialogMode, dialogId, selectedDeviceSerial])
  const liveScreenTransitionBounds = () => {
    const canvas=screenCanvasRef.current
    const frame=screenRenderFrameRef.current
    if(!canvas||!frame||frame.width<=1||frame.height<=1)return {x:0,y:0,width:0,height:0}
    const bounds=canvas.getBoundingClientRect()
    return {
      x:Math.round(bounds.left+frame.x),
      y:Math.round(bounds.top+frame.y),
      width:Math.round(frame.width),
      height:Math.round(frame.height),
    }
  }
  const toggleWindowFullscreen = async () => {
    const result = await call('toggle_fullscreen')
    if (typeof result?.fullscreen!=='boolean') {
      if (result?.message) showToast(result.message)
      return
    }
    setWindowScale(result.fullscreen?Math.max(1,Number(result.scale)||1):1)
    setWindowFullscreen(result.fullscreen)
  }
  const changeSeparateScreenMode = async (enabled:boolean) => {
    if (separateScreenBusy || enabled===!!config.separate_screen_mode) return
    setSeparateScreenBusy(true)
    try {
      if (windowFullscreen) await toggleWindowFullscreen()
      if(!enabled){
        windowLayoutTransitionRef.current=true
        setWindowLayoutTransition(true)
      }
      const screenBounds=liveScreenTransitionBounds()
      const layout = await call('set_separate_screen_mode',enabled,
        screenBounds.x,screenBounds.y,screenBounds.width,screenBounds.height)
      if (!layout?.ok) {
        showToast(layout?.message||'无法切换分离模式','error')
        return
      }
      const saved = await call('save_config',{separate_screen_mode:enabled})
      if (!saved) {
        await call('set_separate_screen_mode',!enabled)
        showToast('分离模式保存失败','error')
        return
      }
      const duration=Math.max(0,Number(layout.duration)||0)
      if(duration>0) await new Promise(resolve=>window.setTimeout(resolve,duration+40))
      setConfig(current=>({...current,...saved,separate_screen_mode:enabled}))
      showToast(enabled?'已开启分离模式':'已关闭分离模式')
    } finally {
      if(!enabled){
        windowLayoutTransitionRef.current=false
        setWindowLayoutTransition(false)
      }
      setSeparateScreenBusy(false)
    }
  }
  useEffect(() => {
    window.exitSeparateScreenMode = () => {
      showToast('分离投屏已关闭，主页面保持隐藏')
    }
    return () => {
      window.exitSeparateScreenMode = undefined
    }
  },[])
  useEffect(() => {
    if (dialogMode) return
    let active = true
    void (async () => {
      const nativeApi = await waitForApi(1600)
      if (!active || !hasApiMethod(nativeApi,'set_separate_screen_mode')) return
      try {
        const result = await nativeApi.set_separate_screen_mode(!!config.separate_screen_mode)
        if (active && result?.ok===false) showToast(result.message||'分离模式布局应用失败','error')
      } catch (error) {
        if (active) showToast(String(error),'error')
      }
    })()
    return () => { active=false }
  },[dialogMode,config.separate_screen_mode])
  const callSubmission = async (name:string,...args:any[]) => {
    const a = await waitForApi(1200)
    if (!hasApiMethod(a,name)) return {ok:false,message:'请在 Windows 桌面应用中运行此功能'}
    try { return await a[name](...args) }
    catch (error) { return {ok:false,message:String(error)} }
  }
  const setSubmissionDecisionDraft = (response:SubmissionResponse) => {
    setSubmissionDecisionSteps(Array.isArray(response.editedSteps)
      ? response.editedSteps.map(step=>String(step ?? ''))
      : (response.analysis?.steps||[]).map(step=>String(step ?? '')))
    setSubmissionDecisionExpectedResult(response.editedExpectedResult!==undefined
      ? String(response.editedExpectedResult||'') : String(response.analysis?.expectedResult||''))
    setSubmissionDecisionActualResult(response.editedActualResult!==undefined
      ? String(response.editedActualResult||'') : String(response.analysis?.actualResult||''))
  }
  const closeSubmissionDecision = () => {
    const restoreRecords = submissionRecordsRestoreRef.current
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionDialog(null)
    if (restoreRecords) setSubmissionRecordsOpen(true)
  }
  const openSubmissionDecision = (record:DeviceLogRecord, response:SubmissionResponse) => {
    if (response.echo===false) return
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[response.submissionId]||'')
    setSubmissionDecisionDraft(response)
    setSubmissionDecisionDialog({
      recordId:record.id,
      title:record.kind==='monitor'?'手机监听':androidLogApps.find(item=>item.package===record.application)?.name||record.application||'日志记录',
      startedAt:record.started_at,
      response,
    })
  }
  const openSubmissionFeedback = async (submissionId:string,analysisEndpoint='') => {
    if (!submissionId || submissionDecisionBusy) return
    const request = ++submissionFeedbackOpenRequestRef.current
    const task = submissionTasks[submissionId] || loadSubmissionTasks()[submissionId]
    let response = task?.response
    if (response?.echo===false) return
    if (!response?.analysis) {
      const result = await callSubmission('get_android_monitor_analysis',submissionId,
        analysisEndpoint||response?.analysis_endpoint||'')
      if (request!==submissionFeedbackOpenRequestRef.current) return
      if (!result?.ok) {
        showToast(result?.message||'无法读取这条禅道回显记录','error')
        return
      }
      const feedbackKey = submissionFeedbackKey(normalizeSubmissionResponse(result))
      if (feedbackKey) notifiedSubmissionFeedbackRef.current!.add(feedbackKey)
      response = updateSubmissionTask(result,task?.feature||'AI 一键提单',task?.sessionPath||'')
    }
    if (response?.echo===false) return
    if (!response?.analysis) {
      showToast('这条任务暂未返回分析结果','error')
      return
    }
    setClipboardPopup(false)
    setTab('device')
    setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[submissionId]||'')
    setSubmissionDecisionDraft(response)
    setSubmissionDecisionDialog({
      recordId:submissionId,title:task?.feature||'AI 一键提单',
      startedAt:response.receivedAt||'',
      response:{...response,path:response.path||task?.sessionPath||''},
    })
  }
  useEffect(() => {
    if (dialogMode) return
    const open = (submissionId:string,analysisEndpoint='') => {
      void openSubmissionFeedback(submissionId,analysisEndpoint)
    }
    window.openSubmissionFeedback = open
    return () => {
      if (window.openSubmissionFeedback===open) delete window.openSubmissionFeedback
    }
  },[dialogMode,submissionTasks,submissionDecisionBusy])
  useEffect(() => {
    setSubmissionDecisionDialog(current=>{
      const latest = current && submissionTasks[current.response.submissionId]?.response
      return current && latest ? {...current,response:{...latest,path:latest.path||current.response.path}} : current
    })
  },[submissionTasks])
  const confirmSubmissionDecision = async (action:'create_bug'|'reanalyze') => {
    const current = submissionDecisionDialog
    if (!current || submissionDecisionBusy) return
    const response = current.response
    if (!requiresSubmissionConfirmation(response)) return
    const analysisRevision = Math.max(0,Number(response.analysisRevision)||0)
    if (!response.submissionId || analysisRevision<=0) {
      showToast('分析结果缺少有效版本，无法确认提单','error')
      return
    }
    const remark = submissionDecisionRemark.trim()
    if (action==='reanalyze' && !remark) {
      showToast('请先填写补充说明','error')
      return
    }
    const requestKey = `${response.submissionId}:${action}:${analysisRevision}`
    const requestId = submissionDecisionRequestIdsRef.current[requestKey] ||
      `deskflow-${action}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    let editedSteps:string[]|null = null
    let editedExpectedResult:string|null = null
    let editedActualResult:string|null = null
    if (action==='create_bug') {
      const originalSteps = (response.analysis?.steps||[]).map(step=>String(step ?? ''))
      const draftSteps = submissionDecisionSteps.map(step=>String(step ?? ''))
      const normalizedSteps = draftSteps.map(step=>step.trim())
      while (normalizedSteps.length>0 && !normalizedSteps[normalizedSteps.length-1]) normalizedSteps.pop()
      if (normalizedSteps.length>8) {
        showToast('操作步骤最多只能保留 8 项','error')
        return
      }
      if (normalizedSteps.some(step=>!step)) {
        showToast('操作步骤不能为空','error')
        return
      }
      if (normalizedSteps.some(step=>step.length>300)) {
        showToast('每项操作步骤最多 300 个字符','error')
        return
      }
      const normalizedActualResult = String(submissionDecisionActualResult||'')
      if (normalizedActualResult.length>800) {
        showToast('实际结果最多 800 个字符','error')
        return
      }
      const normalizedExpectedResult = String(submissionDecisionExpectedResult||'')
      if (normalizedExpectedResult.length>800) {
        showToast('预期结果最多 800 个字符','error')
        return
      }
      // Compare the untouched draft first. Trimming before this comparison
      // would turn harmless AI whitespace into a false manual edit and add
      // editedSteps to an otherwise original confirmation request.
      const stepsChanged = JSON.stringify(draftSteps)!==JSON.stringify(originalSteps)
      const expectedResultChanged = normalizedExpectedResult!==String(response.analysis?.expectedResult||'')
      const actualResultChanged = normalizedActualResult!==String(response.analysis?.actualResult||'')
      editedSteps = stepsChanged ? normalizedSteps : null
      editedExpectedResult = expectedResultChanged ? normalizedExpectedResult : null
      // Step count/order changes must carry the current actual result so the
      // service can synchronize any "第 N 步" references.
      editedActualResult = stepsChanged||actualResultChanged ? normalizedActualResult : null
    }
    submissionDecisionRequestIdsRef.current[requestKey] = requestId
    if (action==='reanalyze') submissionDecisionRemarksRef.current[response.submissionId] = remark
    setSubmissionDecisionBusy(action)
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionDialog(null)
    setSubmissionDecisionRemark('')
    // Invalidate an older in-flight poll before starting the next decision.
    // Its response must not overwrite the optimistic progress or a new revision.
    submissionPollsRef.current.delete(response.submissionId)
    const sessionPath = response.path||submissionTasksRef.current[response.submissionId]?.sessionPath||''
    const pendingStatus = action==='reanalyze'?'reanalyzing':'creating_bug'
    updateSubmissionTask({...response,status:pendingStatus,analysis_status:pendingStatus,
      decisionStatus:pendingStatus,outcome:undefined},current.title,sessionPath,
      {action,analysisRevision,requestId})
    const reportFailure = (message:string,latest:SubmissionResponse=response) => {
      const restored = updateSubmissionTask(latest,current.title,sessionPath,null)
      upsertDeviceOperation({
        id:`submission:${response.submissionId}`,feature:current.title,message,status:'error',path:sessionPath||undefined,
        submissionId:restored.analysis?response.submissionId:undefined,analysisEndpoint:restored.analysis_endpoint,
        time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
      })
      setSubmissionNotice(message)
      showToast(message,'error')
      if (pendingSubmissionStatuses.has(restored.status))
        void pollPhoneMonitorAnalysis(restored.submissionId,sessionPath,current.title,restored.analysis_endpoint)
    }
    try {
      const result = await callSubmission(
        'confirm_android_monitor_analysis', response.submissionId, action, requestId,
        analysisRevision, action==='reanalyze'?remark:'', response.analysis_endpoint||'',
        editedSteps, editedActualResult, editedExpectedResult,
      )
      if (!result?.ok) {
        if (Number(result?.http_status)===409) {
          const refreshed = await callSubmission('get_android_monitor_analysis', response.submissionId, response.analysis_endpoint)
          if (refreshed?.ok) {
            const latest = normalizeSubmissionResponse(refreshed)
            reportFailure('分析版本已更新，请打开最新回显后重新确认',latest)
            setSubmissionDecisionDraft(latest)
            setSubmissionDecisionDialog({...current,response:{...latest,path:latest.path||sessionPath}})
            return
          }
        }
        if (Number(result?.http_status)===410) {
          reportFailure('禅道分析数据已过期，需要重新发起提单',
            normalizeSubmissionResponse({...response,...result,status:'expired',analysis_status:'expired',decisionStatus:'expired'}))
          return
        }
        const failure = result?.failure?.message || result?.message || result?.error ||
          (action==='reanalyze'?'重新分析失败':'确认提单失败')
        reportFailure(failure)
        return
      }
      const next = updateSubmissionTask({...result,submissionId:result.submissionId||result.submission_id||response.submissionId},current.title,sessionPath)
      if (action==='reanalyze') {
        showToast(requiresSubmissionConfirmation(next)?'已完成重新分析，请确认最新结果':'正在重新分析')
      } else {
        const presentation = submissionPresentation(next,sessionPath)
        showToast(presentation.message,presentation.status==='error'?'error':'default')
      }
      if (pendingSubmissionStatuses.has(next.status))
        void pollPhoneMonitorAnalysis(next.submissionId,sessionPath,current.title,next.analysis_endpoint)
      delete submissionDecisionRequestIdsRef.current[requestKey]
      delete submissionDecisionRemarksRef.current[response.submissionId]
    } finally {
      setSubmissionDecisionBusy(null)
    }
  }
  const rememberLastAiTemplate = (templateId:string) => {
    if (!templateId || templateId===config.ai_last_prompt_template_id) return
    setConfig(current=>({...current,ai_last_prompt_template_id:templateId}))
    void call('save_config',{ai_last_prompt_template_id:templateId}).then(result=>{
      if (result) setConfig(current=>({...current,...result}))
    })
  }
  const loadZentaoConfig = async () => {
    setZentaoLoading(true)
    setZentaoStatus(null)
    const result = await call('get_zentao_config')
    setZentaoLoading(false)
    if (!result) return
    setZentaoConfig({
      address: String(result.address || ''),
      username: String(result.username || ''),
      password: String(result.password || ''),
    })
    if (result.ok === false && result.message) setZentaoStatus({kind:'error', message:String(result.message)})
  }
  const updateZentaoConfig = (key:'address'|'username'|'password', value:string) => {
    setZentaoConfig(current => ({...current, [key]:value}))
    setZentaoStatus(null)
  }
  const zentaoFieldsReady = () => {
    if (zentaoConfig.address.trim() && zentaoConfig.username.trim() && zentaoConfig.password) return true
    setZentaoStatus({kind:'error', message:'禅道地址、用户名和密码均为必填项'})
    return false
  }
  const validateZentaoConfig = async () => {
    if (!zentaoFieldsReady()) return
    setZentaoBusy('validate')
    setZentaoStatus(null)
    const result = await call('validate_zentao_config', zentaoConfig.address, zentaoConfig.username, zentaoConfig.password)
    setZentaoBusy(null)
    if (!result) {
      setZentaoStatus({kind:'error', message:'验证请求未完成'})
      return
    }
    setZentaoStatus({kind:result.ok?'success':'error', message:String(result.message || (result.ok?'连接验证成功':'连接验证失败'))})
  }
  const saveZentaoConfig = async () => {
    if (!zentaoFieldsReady()) return
    setZentaoBusy('save')
    setZentaoStatus(null)
    const result = await call('save_zentao_config', zentaoConfig.address, zentaoConfig.username, zentaoConfig.password)
    setZentaoBusy(null)
    if (!result) {
      setZentaoStatus({kind:'error', message:'保存请求未完成'})
      return
    }
    setZentaoStatus({kind:result.ok?'success':'error', message:String(result.message || (result.ok?'禅道配置已保存':'保存失败'))})
    if (result.ok) {
      showToast('禅道配置已加密保存')
      await refreshZentaoSession()
    }
  }
  useEffect(() => {
    if (tab !== 'settings' || settingsSection !== 'zentao') return
    let active = true
    void Promise.all([loadZentaoConfig(),refreshZentaoSession()]).then(([,online])=>{
      if (active && online!==null) setZentaoConfigExpanded(!online)
    })
    return () => { active = false }
  }, [tab, settingsSection])
  const refreshClips = async (q=clipQueryRef.current) => {
    const requestId = ++clipRequestRef.current
    const r = await call('get_clipboard_history',q)
    if (requestId === clipRequestRef.current && Array.isArray(r)) setClips(r)
  }
  const scheduleClipSearch = (query:string) => {
    if (clipSearchTimerRef.current !== null) window.clearTimeout(clipSearchTimerRef.current)
    clipSearchTimerRef.current = window.setTimeout(() => {
      clipSearchTimerRef.current = null
      void refreshClips(query)
    }, 180)
  }
  const clearClipboardHistory = async () => {
    if (clipboardClearBusy) return
    setClipboardClearBusy(true)
    try {
      const result = await call('clear_clipboard_history')
      if (result?.ok) {
        setClips([])
        setClipboardClearDialog(false)
        showToast('剪贴板历史已清空')
      } else if (result?.message) showToast(result.message, 'error')
    } finally {
      setClipboardClearBusy(false)
    }
  }
  useEffect(() => {
    if (tab !== 'clipboard') return
    const webview = window.chrome?.webview
    if (!webview) return
    const handleMessage = (event:MessageEvent) => {
      if (event.data?.kind === 'clipboard-updated') void refreshClips(clipQueryRef.current)
    }
    webview.addEventListener('message',handleMessage)
    return () => webview.removeEventListener('message',handleMessage)
  }, [tab,clipboardPopup])
  const refreshScreenshotHistory = async () => {
    setScreenshotHistoryLoading(true)
    const r = await call('get_screenshot_history')
    if (Array.isArray(r)) setScreenshotHistory(r)
    setScreenshotHistoryLoading(false)
  }
  const refreshDeviceToolState = async () => {
    const result = await call('get_device_tool_state')
    if (result?.ok) setDeviceToolState(result as DeviceToolState)
  }
  const refreshDeviceLogRecords = async (serial=selectedDeviceSerial) => {
    if (!serial) {
      setDeviceLogRecords([])
      setSelectedLogRecordIds([])
      return
    }
    setLogRecordsLoading(true)
    const result = await call('get_android_log_records',serial)
    setLogRecordsLoading(false)
    if (!result?.ok || !Array.isArray(result.records)) {
      setDeviceLogRecords([])
      setSelectedLogRecordIds([])
      if (result?.message) showToast(result.message)
      return
    }
    const records = result.records as DeviceLogRecord[]
    setDeviceLogRecords(records)
    setSelectedLogRecordIds(current=>current.filter(id=>records.some(item=>item.id===id&&!item.active)))
  }
  const openDeviceLogRecords = async () => {
    const serial = selectedDeviceSerial || selectedDeviceSerialRef.current || selectedDevice?.serial || ''
    setNoTicketDetail(null)
    setSelectedLogRecordIds([])
    setDeviceLogRecords([])
    setLogRecordsDialog(true)
    if (!serial) {
      showToast('当前没有可用的设备')
      return
    }
    void refreshDeviceLogRecords(serial)
  }
  const refreshAndroidDevices = async (silent=false) => {
    if (deviceRefreshPromiseRef.current) return deviceRefreshPromiseRef.current
    if (silent && Date.now()-deviceRefreshCompletedAtRef.current < 1200) return
    const request = (async () => {
      if (!silent) setDeviceLoading(true)
      const requestedSerial = selectedDeviceSerialRef.current
      const result = await call('get_android_devices',requestedSerial,!silent)
      if (!silent) setDeviceLoading(false)
      deviceRefreshCompletedAtRef.current = Date.now()
      if (!result?.ok) {
        setAndroidDevices([])
        setDeviceError(result?.message || '无法读取 Android 设备')
        if (!silent) showToast(result?.message || '无法读取 Android 设备')
        return
      }
      const nextDevices = Array.isArray(result.devices) ? result.devices as AndroidDevice[] : []
      setAndroidDevices(nextDevices)
      setDeviceError('')
      setDeviceToolState(current => ({...current,adb_available:true,output_dir:result.output_dir || current.output_dir}))
      const nextSerial = nextDevices.some(device => device.serial === requestedSerial && device.state === 'device')
        ? requestedSerial
        : nextDevices.find(device => device.state === 'device')?.serial || nextDevices[0]?.serial || ''
      selectedDeviceSerialRef.current = nextSerial
      setSelectedDeviceSerial(nextSerial)
    })()
    deviceRefreshPromiseRef.current = request
    try { await request }
    finally {
      if (deviceRefreshPromiseRef.current === request) deviceRefreshPromiseRef.current = null
    }
  }
  const refreshAndroidLogApps = async (serial:string) => {
    const requestId = ++logAppsRequestRef.current
    const result = await call('get_android_log_apps', serial)
    if (requestId !== logAppsRequestRef.current) return
    if (!result?.ok || !Array.isArray(result.apps)) {
      setConfig(current => ({...current, android_log_apps:[]}))
      if (result?.message) showToast(result.message)
      return
    }
    const applications = result.apps as AndroidLogApp[]
    logAppsLoadedSerialRef.current = serial
    setConfig(current => ({...current, android_log_apps:applications}))
  }
  useEffect(() => {
    if (dialogMode || tab !== 'device') return
    let pollTimer = 0
    let devicePollTimer = 0
    const activationTimer = window.setTimeout(() => {
      void refreshAndroidDevices(true)
      void refreshDeviceToolState()
      pollTimer = window.setInterval(() => void refreshDeviceToolState(), 1200)
      devicePollTimer = window.setInterval(() => void refreshAndroidDevices(true), 3000)
    }, 140)
    return () => {
      window.clearTimeout(activationTimer)
      window.clearInterval(pollTimer)
      window.clearInterval(devicePollTimer)
    }
  }, [dialogMode,tab])
  useEffect(() => {
    if (dialogMode || tab !== 'device') return
    if (!selectedDeviceSerial || !deviceReady) {
      logAppsRequestRef.current += 1
      logAppsLoadedSerialRef.current = ''
      setConfig(current => ({...current, android_log_apps:[]}))
      return
    }
    if (logAppsLoadedSerialRef.current === selectedDeviceSerial) return
    const timer = window.setTimeout(() => void refreshAndroidLogApps(selectedDeviceSerial), 180)
    return () => window.clearTimeout(timer)
  }, [dialogMode,tab, selectedDeviceSerial, deviceReady])
  useEffect(() => {
    if (dialogMode || tab !== 'device') return
    const timer = window.setTimeout(() => void refreshDeviceLogRecords(selectedDeviceSerial), 180)
    return () => window.clearTimeout(timer)
  },[dialogMode,tab,selectedDeviceSerial])
  const closeScreenDecoder = () => {
    const decoder = screenDecoderRef.current
    screenDecoderRef.current = null
    screenDecoderCodecRef.current = ''
    screenConfigRef.current = null
    screenNeedsKeyFrameRef.current = true
    screenSourceCanvasRef.current = null
    screenRenderFrameRef.current = null
    screenFirstFrameSerialRef.current = ''
    window.cancelAnimationFrame(screenRevealFrameRef.current)
    screenRevealFrameRef.current = 0
    window.clearTimeout(screenRevealTimerRef.current)
    screenRevealTimerRef.current = 0
    setScreenRevealState('waiting')
    setScreenViewportFrame(null)
    screenPointerIdsRef.current.clear()
    try { if (decoder && decoder.state !== 'closed') decoder.close() } catch {}
    const canvas = screenCanvasRef.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.clearRect(0,0,canvas.width,canvas.height)
  }
  const renderScreenSource = (source:CanvasImageSource, sourceWidth:number, sourceHeight:number) => {
    if (windowLayoutTransitionRef.current) return
    const canvas = screenCanvasRef.current
    if (!canvas) return
    const cssWidth = Math.max(1,canvas.clientWidth)
    const cssHeight = Math.max(1,canvas.clientHeight)
    const pixelRatio = Math.max(1,window.devicePixelRatio || 1)
    const canvasBounds = canvas.getBoundingClientRect()
    const displayScale = Math.max(1,canvasBounds.width/cssWidth)
    const renderRatio = pixelRatio*displayScale
    const backingWidth = Math.round(cssWidth*renderRatio)
    const backingHeight = Math.round(cssHeight*renderRatio)
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth
      canvas.height = backingHeight
    }
    const scale = Math.min(cssWidth/sourceWidth,cssHeight/sourceHeight)
    const width = sourceWidth*scale
    const height = sourceHeight*scale
    const x = (cssWidth-width)/2
    const y = (cssHeight-height)/2
    const context = canvas.getContext('2d',{alpha:true,desynchronized:true})
    if (!context) return
    context.setTransform(renderRatio,0,0,renderRatio,0,0)
    context.clearRect(0,0,cssWidth,cssHeight)
    const radius = Math.min(12,width/2,height/2)
    context.save()
    context.beginPath()
    context.moveTo(x+radius,y)
    context.lineTo(x+width-radius,y)
    context.quadraticCurveTo(x+width,y,x+width,y+radius)
    context.lineTo(x+width,y+height-radius)
    context.quadraticCurveTo(x+width,y+height,x+width-radius,y+height)
    context.lineTo(x+radius,y+height)
    context.quadraticCurveTo(x,y+height,x,y+height-radius)
    context.lineTo(x,y+radius)
    context.quadraticCurveTo(x,y,x+radius,y)
    context.closePath()
    context.clip()
    context.drawImage(source,x,y,width,height)
    context.restore()
    const nextFrame = {x,y,width,height,sourceWidth,sourceHeight}
    const previousFrame = screenRenderFrameRef.current
    screenRenderFrameRef.current = nextFrame
    if (!previousFrame || Math.abs(previousFrame.x-x)>.25 || Math.abs(previousFrame.y-y)>.25 ||
      Math.abs(previousFrame.width-width)>.25 || Math.abs(previousFrame.height-height)>.25 ||
      previousFrame.sourceWidth!==sourceWidth || previousFrame.sourceHeight!==sourceHeight) {
      setScreenViewportFrame(nextFrame)
    }
  }
  const renderCachedScreenFrame = () => {
    const source = screenSourceCanvasRef.current
    if (!source || !source.width || !source.height) return
    renderScreenSource(source,source.width,source.height)
  }
  const drawScreenFrame = (frame:any, serial:string) => {
    try {
      if (screenSerialRef.current !== serial) return
      const sourceWidth = Number(frame.displayWidth || frame.codedWidth || screenMirror.width || 1)
      const sourceHeight = Number(frame.displayHeight || frame.codedHeight || screenMirror.height || 1)
      let source = screenSourceCanvasRef.current
      if (!source) {
        source = document.createElement('canvas')
        screenSourceCanvasRef.current = source
      }
      if (source.width !== sourceWidth || source.height !== sourceHeight) {
        source.width = sourceWidth
        source.height = sourceHeight
      }
      const sourceContext = source.getContext('2d',{alpha:false,desynchronized:true})
      if (!sourceContext) return
      sourceContext.drawImage(frame,0,0,sourceWidth,sourceHeight)
      renderScreenSource(source,sourceWidth,sourceHeight)
      if (screenFirstFrameSerialRef.current !== serial) {
        screenFirstFrameSerialRef.current = serial
        screenRevealFrameRef.current = window.requestAnimationFrame(() => {
          screenRevealFrameRef.current = window.requestAnimationFrame(() => {
            if (screenSerialRef.current !== serial || screenFirstFrameSerialRef.current !== serial) return
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
              setScreenRevealState('revealed')
              return
            }
            setScreenRevealState('revealing')
            window.clearTimeout(screenRevealTimerRef.current)
            screenRevealTimerRef.current = window.setTimeout(() => {
              if (screenSerialRef.current === serial) setScreenRevealState('revealed')
              screenRevealTimerRef.current = 0
            },800)
          })
        })
      }
    } finally {
      try { frame.close() } catch {}
    }
  }
  const createScreenDecoder = (codec:string, width:number, height:number, serial:string) => {
    const VideoDecoderConstructor = (window as any).VideoDecoder
    if (!VideoDecoderConstructor) throw new Error('当前 WebView2 不支持实时视频解码，请更新 WebView2 Runtime')
    const previous = screenDecoderRef.current
    try { if (previous && previous.state !== 'closed') previous.close() } catch {}
    const decoder = new VideoDecoderConstructor({
      output:(frame:any)=>drawScreenFrame(frame,serial),
      error:(error:unknown)=>setScreenMirror(current=>current.serial===serial
        ? {...current,ok:false,ready:false,error:`视频解码失败：${String(error)}`}
        : current),
    })
    decoder.configure({
      codec:codec || 'avc1.42E01E',
      codedWidth:Math.max(1,width),
      codedHeight:Math.max(1,height),
      optimizeForLatency:true,
      hardwareAcceleration:'prefer-hardware',
    })
    screenDecoderRef.current = decoder
    screenDecoderCodecRef.current = `${codec}:${width}x${height}`
    screenNeedsKeyFrameRef.current = true
    return decoder
  }
  useEffect(() => {
    if (dialogMode) return
    const nativeWebView = window.chrome?.webview
    screenSerialRef.current = selectedDeviceSerial
    closeScreenDecoder()
    if (!nativeWebView || !selectedDeviceSerial) return
    const onMessage = (event:MessageEvent) => {
      const message = event.data || {}
      if (message.kind !== 'device-screen-state' && message.kind !== 'device-screen-packet') return
      if (message.serial && message.serial !== screenSerialRef.current) return
      if (message.kind === 'device-screen-state') {
        setScreenMirror({
          ok:message.ok !== false,
          active:!!message.active,
          ready:!!message.ready,
          serial:String(message.serial || selectedDeviceSerial),
          backend:String(message.backend || 'scrcpy-stream'),
          error:String(message.error || ''),
          width:Number(message.width || 0),
          height:Number(message.height || 0),
          codec:String(message.codec || ''),
        })
        return
      }
      try {
        const packet = decodeBase64(String(message.data || ''))
        if (!packet.length) return
        if (message.config) {
          screenConfigRef.current = packet
          return
        }
        const codec = String(message.codec || 'avc1.42E01E')
        const width = Math.max(1,Number(message.width || screenMirror.width || 1))
        const height = Math.max(1,Number(message.height || screenMirror.height || 1))
        const decoderKey = `${codec}:${width}x${height}`
        let decoder = screenDecoderRef.current
        if (!decoder || decoder.state !== 'configured' || screenDecoderCodecRef.current !== decoderKey) {
          decoder = createScreenDecoder(codec,width,height,screenSerialRef.current)
        }
        if (decoder.decodeQueueSize > 10) {
          decoder = createScreenDecoder(codec,width,height,screenSerialRef.current)
        }
        const keyFrame = !!message.key_frame
        if (screenNeedsKeyFrameRef.current && !keyFrame) return
        let data = packet
        if (keyFrame && screenConfigRef.current) data = joinBytes(screenConfigRef.current,packet)
        const EncodedVideoChunkConstructor = (window as any).EncodedVideoChunk
        if (!EncodedVideoChunkConstructor) throw new Error('当前 WebView2 缺少 EncodedVideoChunk 支持')
        decoder.decode(new EncodedVideoChunkConstructor({
          type:keyFrame?'key':'delta',
          timestamp:Math.max(0,Number(message.pts || 0)),
          data,
        }))
        if (keyFrame) screenNeedsKeyFrameRef.current = false
      } catch (error) {
        const failedDecoder = screenDecoderRef.current
        screenDecoderRef.current = null
        screenDecoderCodecRef.current = ''
        screenNeedsKeyFrameRef.current = true
        try { if (failedDecoder && failedDecoder.state !== 'closed') failedDecoder.close() } catch {}
        setScreenMirror(current=>current.serial===selectedDeviceSerial
          ? {...current,ok:false,ready:false,error:String(error)}
          : current)
      }
    }
    nativeWebView.addEventListener('message',onMessage)
    return () => {
      nativeWebView.removeEventListener('message',onMessage)
      closeScreenDecoder()
    }
  },[dialogMode,selectedDeviceSerial])
  useEffect(() => {
    if (dialogMode) return
    const enabled = tab === 'device' && !config.separate_screen_mode && !!selectedDeviceSerial && deviceReady
    let cancelled = false
    if (!enabled) return

    const pendingStopTimer = screenMirrorStopTimersRef.current.get(selectedDeviceSerial)
    if (pendingStopTimer) {
      window.clearTimeout(pendingStopTimer)
      screenMirrorStopTimersRef.current.delete(selectedDeviceSerial)
    }
    const reusedSession = !!pendingStopTimer

    const updateState = (value:any) => {
      if (cancelled || !value) return
      setScreenMirror({
        ok: value.ok !== false,
        active: !!value.active,
        ready: !!value.ready,
        serial: value.serial || selectedDeviceSerial,
        backend: value.backend || 'scrcpy-stream',
        error: value.error || value.message || '',
        width:Number(value.width || 0),
        height:Number(value.height || 0),
        codec:String(value.codec || ''),
      })
    }
    const start = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !hasApiMethod(nativeApi, 'start_android_screen_mirror')) return
      try {
        if (!reusedSession) closeScreenDecoder()
        setScreenMirror(current => reusedSession && current.serial === selectedDeviceSerial
          ? {...current,ok:true,active:true,error:''}
          : {ok:true,active:true,ready:false,serial:selectedDeviceSerial,backend:'scrcpy-stream',error:''})
        updateState(await nativeApi.start_android_screen_mirror(selectedDeviceSerial))
      } catch (error) {
        updateState({ok:false,active:false,ready:false,error:String(error)})
      }
    }
    void start()
    return () => {
      cancelled = true
      const serial = selectedDeviceSerial
      const previousTimer = screenMirrorStopTimersRef.current.get(serial)
      if (previousTimer) window.clearTimeout(previousTimer)
      const timer = window.setTimeout(async () => {
        if (screenMirrorStopTimersRef.current.get(serial) !== timer) return
        screenMirrorStopTimersRef.current.delete(serial)
        const nativeApi = api()
        if (hasApiMethod(nativeApi, 'stop_android_screen_mirror')) {
          try { await nativeApi.stop_android_screen_mirror(serial) } catch {}
        }
        setScreenMirror(current => current.serial === serial
          ? {ok:true,active:false,ready:false,serial,backend:'scrcpy-stream',error:''}
          : current)
      }, 900)
      screenMirrorStopTimersRef.current.set(serial,timer)
    }
  }, [dialogMode,tab, selectedDeviceSerial, deviceReady, screenMirrorReconnectKey, config.separate_screen_mode])
  useEffect(() => {
    if (dialogMode) return
    let cancelled = false
    const syncExternalScrcpy = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !nativeApi) return
      if (!config.separate_screen_mode || !selectedDeviceSerial || !deviceReady) {
        if (hasApiMethod(nativeApi,'stop_external_scrcpy')) {
          try { await nativeApi.stop_external_scrcpy() } catch {}
        }
        externalScrcpyErrorRef.current=''
        return
      }
      if (!hasApiMethod(nativeApi,'start_external_scrcpy')) return
      try {
        const result = await nativeApi.start_external_scrcpy(selectedDeviceSerial,selectedDeviceName)
        if (cancelled) return
        if (result?.ok) {
          externalScrcpyErrorRef.current=''
          return
        }
        const message=String(result?.message||result?.error||'分离画面启动失败')
        if (externalScrcpyErrorRef.current!==message) {
          externalScrcpyErrorRef.current=message
          showToast(message,'error')
        }
      } catch (error) {
        if (cancelled) return
        const message=String(error)
        if (externalScrcpyErrorRef.current!==message) {
          externalScrcpyErrorRef.current=message
          showToast(message,'error')
        }
      }
    }
    void syncExternalScrcpy()
    return () => { cancelled=true }
  },[dialogMode,config.separate_screen_mode,selectedDeviceSerial,selectedDeviceName,deviceReady])
  useEffect(() => {
    // Detached WebView dialogs have no live device-state polling. They must
    // never overwrite the separate-mode floating status with their initial
    // inactive snapshot; the main window is the single overlay owner.
    if (dialogMode || !config.separate_screen_mode) return
    let cancelled=false
    void (async()=>{
      const nativeApi=await waitForApi(1200)
      if(cancelled||!hasApiMethod(nativeApi,'update_separate_screen_overlay'))return
      const connected=!!selectedDevice&&deviceReady
      const overlayDeviceName=connected&&selectedDevice
        ? [selectedDevice.manufacturer,selectedDevice.model].filter(value=>String(value||'').trim()).join(' ')||selectedDeviceName
        : '等待设备连接'
      const active=connected&&monitorState.active&&monitorState.device===selectedDeviceSerial
      const status=connected?(active?'正在抓取':'等待开始抓取'):'未连接设备'
      try { await nativeApi.update_separate_screen_overlay(active&&monitorState.device?monitorState.device:selectedDeviceSerial,
        overlayDeviceName,status,config.theme_accent||'#DE7622') } catch {}
    })()
    return()=>{cancelled=true}
  },[config.separate_screen_mode,selectedDeviceSerial,selectedDeviceName,selectedDevice?.manufacturer,
    selectedDevice?.model,deviceReady,monitorState.active,monitorState.device,config.theme_accent])
  useEffect(() => {
    if (tab !== 'device') return
    const canvas = screenCanvasRef.current
    if (!canvas) return
    let frame = 0
    const updateGeometry = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!canvas.isConnected || windowLayoutTransitionRef.current) return
        renderCachedScreenFrame()
      })
    }
    const observer = new ResizeObserver(updateGeometry)
    observer.observe(canvas)
    window.addEventListener('resize',updateGeometry)
    updateGeometry()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize',updateGeometry)
      window.cancelAnimationFrame(frame)
    }
  },[tab,selectedDeviceSerial,windowFullscreen,windowScale])
  useEffect(() => {
    if (windowLayoutTransition || tab!=='device') return
    const frame=window.requestAnimationFrame(()=>renderCachedScreenFrame())
    return()=>window.cancelAnimationFrame(frame)
  },[windowLayoutTransition,tab,config.separate_screen_mode])
  const postScreenControl = (message:Record<string,unknown>) => {
    window.chrome?.webview?.postMessage({kind:'device-screen-control',...message})
  }
  const toggleDeviceScreenPower = async () => {
    if (!selectedDeviceSerial || screenPowerBusy) return
    setScreenPowerBusy(true)
    try {
      const result = await call('toggle_android_screen_power', selectedDeviceSerial)
      showToast(result?.message || '切换屏幕电源失败')
    } finally {
      setScreenPowerBusy(false)
    }
  }
  const screenPointFromEvent = (event:React.PointerEvent<HTMLCanvasElement>, clampToFrame:boolean) => {
    const frame = screenRenderFrameRef.current
    const canvas = screenCanvasRef.current
    if (!frame || !canvas || frame.width <= 0 || frame.height <= 0) return null
    const bounds = canvas.getBoundingClientRect()
    const displayScale = Math.max(.001,bounds.width/Math.max(1,canvas.clientWidth))
    let localX = (event.clientX-bounds.left)/displayScale
    let localY = (event.clientY-bounds.top)/displayScale
    const inside = localX >= frame.x && localX <= frame.x+frame.width &&
      localY >= frame.y && localY <= frame.y+frame.height
    if (!inside && !clampToFrame) return null
    localX = Math.max(frame.x,Math.min(frame.x+frame.width,localX))
    localY = Math.max(frame.y,Math.min(frame.y+frame.height,localY))
    return {
      x:Math.max(0,Math.min(frame.sourceWidth-1,Math.round((localX-frame.x)/frame.width*frame.sourceWidth))),
      y:Math.max(0,Math.min(frame.sourceHeight-1,Math.round((localY-frame.y)/frame.height*frame.sourceHeight))),
      width:Math.round(frame.sourceWidth),
      height:Math.round(frame.sourceHeight),
    }
  }
  const sendScreenTouch = (event:React.PointerEvent<HTMLCanvasElement>, touchAction:0|1|2|3, clampToFrame=false) => {
    const point = screenPointFromEvent(event,clampToFrame)
    if (!point) return false
    postScreenControl({
      action:'touch',touch_action:touchAction,pointer_id:Math.max(1,event.pointerId),
      x:point.x,y:point.y,screen_width:point.width,screen_height:point.height,
      pressure:touchAction===1||touchAction===3?0:(event.pressure>0?event.pressure:1),buttons:1,
    })
    return true
  }
  const handleScreenPointerDown = (event:React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault()
    if (event.pointerType === 'mouse' && event.button === 2) {
      postScreenControl({action:'back'})
      return
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!sendScreenTouch(event,0)) return
    screenPointerIdsRef.current.add(event.pointerId)
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
    screenKeyboardRef.current?.focus({preventScroll:true})
  }
  const handleScreenPointerMove = (event:React.PointerEvent<HTMLCanvasElement>) => {
    if (!screenPointerIdsRef.current.has(event.pointerId)) return
    event.preventDefault()
    sendScreenTouch(event,2,true)
  }
  const finishScreenPointer = (event:React.PointerEvent<HTMLCanvasElement>, cancelled=false) => {
    if (!screenPointerIdsRef.current.has(event.pointerId)) return
    event.preventDefault()
    sendScreenTouch(event,cancelled?3:1,true)
    screenPointerIdsRef.current.delete(event.pointerId)
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
  }
  const sendScreenText = (text:string) => {
    const encoder = new TextEncoder()
    let chunk = ''
    for (const character of text) {
      if (encoder.encode(chunk+character).length > 280) {
        if (chunk) postScreenControl({action:'text',text:chunk})
        chunk = character
      } else chunk += character
    }
    if (chunk) postScreenControl({action:'text',text:chunk})
  }
  const handleScreenTextInput = (event:React.FormEvent<HTMLTextAreaElement>) => {
    const inputEvent = event.nativeEvent as InputEvent
    if (inputEvent.isComposing) return
    const value = event.currentTarget.value
    if (value) sendScreenText(value)
    event.currentTarget.value = ''
  }
  const handleScreenKeyDown = (event:React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      postScreenControl({action:'back'})
      return
    }
    const keyCodes:Record<string,number> = {
      Backspace:67,Enter:66,Tab:61,Delete:112,ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,
      Home:122,End:123,PageUp:92,PageDown:93,
    }
    let keyCode = keyCodes[event.key]
    if ((event.ctrlKey || event.metaKey) && /^[a-z]$/i.test(event.key)) keyCode = 29+event.key.toUpperCase().charCodeAt(0)-65
    if (!keyCode && /^F(?:[1-9]|1[0-2])$/.test(event.key)) keyCode = 130+Number(event.key.slice(1))
    if (!keyCode) return
    event.preventDefault()
    const metaState = (event.shiftKey?1:0)|(event.altKey?2:0)|(event.ctrlKey?4096:0)|(event.metaKey?65536:0)
    postScreenControl({action:'key',key_action:0,key_code:keyCode,repeat:event.repeat?1:0,meta_state:metaState})
    postScreenControl({action:'key',key_action:1,key_code:keyCode,repeat:0,meta_state:metaState})
  }
  const startDeviceRecording = async () => {
    setDeviceTaskBusy('recording')
    try {
      const result = await call('start_android_recording', selectedDeviceSerial)
      showToast(result?.message || '录屏启动失败')
      addDeviceOperation('屏幕录制', result?.ok ? '已开始录屏' : (result?.message || '启动失败'), result?.ok ? 'info' : 'error')
      await refreshDeviceToolState()
    } finally { setDeviceTaskBusy(null) }
  }
  const stopDeviceRecording = async () => {
    setDeviceTaskBusy('recording')
    try {
      const result = await call('stop_android_recording')
      showToast(result?.message || '录屏保存失败')
      addDeviceOperation('屏幕录制', result?.ok ? '录屏保存完成' : (result?.message || '保存失败'), result?.ok ? 'success' : 'error', result?.ok ? String(result.path || '') : '')
      await refreshDeviceToolState()
    } finally { setDeviceTaskBusy(null) }
  }
  const startPhoneMonitor = async (message='', manageBusy=true) => {
    if (!selectedDevice) return null
    // A manual restart supersedes any auto-start timeout that was scheduled
    // while the confirmation/report window was being opened or closed.
    monitorAutoStartAttemptRef.current = `manual:${Date.now()}`
    if (manageBusy) setMonitorBusy(true)
    try {
      const result = await call(
        'start_android_monitor',
        selectedDevice.serial,
        [selectedDevice.manufacturer, selectedDevice.model].filter(Boolean).join(' ') || selectedDevice.product || selectedDevice.serial,
        androidLogApps.map(item => item.package),
      )
      const startMessage = String(result?.message || '')
      const deferredByPendingSession = !result?.ok && startMessage.includes('待处理的监听会话')
      if (!result?.ok && !deferredByPendingSession) showToast(result?.message || '常驻采集启动失败')
      addDeviceOperation('手机监听', result?.ok
        ? (message || `${selectedDeviceName} 已连接，常驻采集已启动`)
        : deferredByPendingSession ? `${selectedDeviceName}：等待当前监听会话处理完成`
        : `${selectedDeviceName}：${result?.message || '常驻采集启动失败'}`, result?.ok || deferredByPendingSession ? 'info' : 'error')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
      return result
    } finally { if (manageBusy) setMonitorBusy(false) }
  }
  useEffect(() => {
    if (dialogMode) return
    if (tab !== 'device' || !selectedDevice || !deviceReady) {
      monitorAutoStartAttemptRef.current = ''
      return
    }
    if (monitorState.stopping) return
    if (monitorState.active && monitorState.device===selectedDevice.serial && monitorState.capture_healthy!==false) {
      monitorAutoStartAttemptRef.current = ''
      return
    }
    if (monitorState.active) {
      if (monitorBusy || monitorState.pending || monitorAutoStartAttemptRef.current===`switch:${selectedDevice.serial}`) return
      const switchTimer = window.setTimeout(()=>void (async()=>{
        if (monitorAutoStartAttemptRef.current===`switch:${selectedDevice.serial}`) return
        monitorAutoStartAttemptRef.current = `switch:${selectedDevice.serial}`
        setMonitorBusy(true)
        try {
          const stopped = await call('stop_android_monitor')
          if (!stopped?.ok) {
            showToast(stopped?.message||'无法切换常驻采集设备')
            return
          }
          const discarded = await call('discard_android_monitor',String(stopped.session_id||''))
          if (!discarded?.ok && !String(discarded?.message || '').includes('未找到待处理')) {
            showToast(discarded?.message||'无法清理上一段监听数据')
            return
          }
          await startPhoneMonitor(monitorState.device===selectedDevice.serial
            ? `${selectedDeviceName} 已恢复连接，重新开始常驻采集`
            : `已切换到 ${selectedDeviceName}，继续常驻采集`,false)
        } finally { setMonitorBusy(false) }
      })(),250)
      return () => window.clearTimeout(switchTimer)
    }
    if (monitorState.stopping || monitorState.pending || monitorBusy || deviceTaskBusy!==null ||
      deviceToolState.log.active || deviceToolState.recording.active) return
    if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
    const timer = window.setTimeout(()=>{
      if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
      monitorAutoStartAttemptRef.current = selectedDevice.serial
      void startPhoneMonitor()
    },250)
    return () => window.clearTimeout(timer)
  },[dialogMode,tab,selectedDeviceSerial,deviceReady,monitorState.active,monitorState.pending,monitorState.stopping,monitorState.capture_healthy,monitorState.device,monitorBusy,deviceTaskBusy,deviceToolState.log.active,deviceToolState.recording.active])
  const requestPhoneMonitorSubmission = async () => {
    if (!monitorState.active) {
      showToast('当前设备尚未开始监听')
      return
    }
    monitorAutoStartAttemptRef.current = `dialog:${Date.now()}`
    const snapshot = {...monitorState}
    const result = await call('open_webview_dialog', 'monitor-confirm', {
      session: snapshot,
      selected_device: selectedDevice,
      selected_device_serial: selectedDeviceSerial,
      device_name: selectedDeviceName,
      android_log_apps: androidLogApps,
      defect_second: normalizeMonitorSecond(Number(snapshot.duration_seconds) || 0),
      recording_radius: normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
    })
    if (!result?.ok) showToast(result?.message || '无法打开监听提单窗口', 'error')
  }
  const requestScreenshotAiSubmission = async () => {
    if (monitorBusy||screenshotActionBusy) return
    const currentAnnotations = editorAnnotations()
    const data = renderOutput(currentAnnotations)
    if (!data) {
      showToast('请先框选截图区域')
      return
    }
    setMonitorBusy(true)
    setScreenshotActionBusy('submit')
    try {
      const staged = await call('stage_submission_image', data, `截图提单-${Date.now()}.png`)
      const image = staged?.ok ? normalizeSupplementalImage(staged.item, 'defect_screenshot') : null
      if (!image) {
        showToast(staged?.message || '无法准备框选截图', 'error')
        return
      }
      await finishScreenshot(true)
      const snapshot: MonitorTask = {
        active: false,
        pending: false,
        screenshot_only: true,
        screenshot_path: image.path,
        device: '',
        device_name: '截图提单',
        path: '',
        session_path: '',
        session_id: `screenshot-${Date.now()}`,
        started_at: new Date().toISOString(),
        duration_seconds: 0,
        segment_seconds: 0,
        segment_count: 0,
      }
      const opened = await call('open_webview_dialog', 'monitor-report', {
        session: snapshot,
        selected_device: undefined,
        selected_device_serial: '',
        device_name: '截图提单',
        android_log_apps: [],
        defect_second: 0,
        recording_radius: normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
        template_id: monitorAiTemplate?.id || aiPromptTemplates[0]?.id || defaultAiPromptTemplate.id,
        system_prompt: monitorAiTemplate?.prompt || aiPromptTemplates[0]?.prompt || defaultAiPromptTemplate.prompt,
        additional_context: '',
        supplemental_images: [image],
      })
      if (opened?.ok) {
        return
      }
      setMonitorSession(snapshot)
      setMonitorAnalysisRecordId('')
      setMonitorPreviousSubmissionId('')
      setMonitorTimelinePosition(0)
      setMonitorDeleteUnusedLogs(false)
      setMonitorAiSupplement('')
      setMonitorSupplementalImages([image])
      setMonitorAiTemplateId(current => aiPromptTemplates.some(item => item.id === current) ? current : aiPromptTemplates[0].id)
      monitorRestoredSystemPromptRef.current = monitorAiTemplate?.prompt || aiPromptTemplates[0]?.prompt || defaultAiPromptTemplate.prompt
      setMonitorDialog('ai-report')
      showToast(opened?.message || '无法打开一键提单窗口', 'error')
    } finally {
      setMonitorBusy(false)
      setScreenshotActionBusy(null)
    }
  }
  useEffect(() => {
    window.openAiSubmission = () => {
      setClipboardPopup(false)
      previousMainTabRef.current = 'device'
      setTab('device')
      window.requestAnimationFrame(requestPhoneMonitorSubmission)
    }
    return () => { window.openAiSubmission = undefined }
  },[monitorState])
  const confirmPhoneMonitorBug = async () => {
    if (monitorBusy) return
    monitorAutoStartAttemptRef.current = `dialog-confirm:${Date.now()}`
    setMonitorPreparingReport(true)
    setMonitorBusy(true)
    // Keep the existing top-level dialog and switch its body immediately.
    // The recording stop/finalization can take a moment; showing the report
    // shell with its loading state avoids creating a second WebView2 window.
    if (dialogMode) void call('resize_webview_dialog',dialogId,'monitor-report')
    setMonitorDialog('ai-report')
    try {
      const result = await call('stop_android_monitor')
      if (!result?.ok) {
        if (dialogMode) void call('resize_webview_dialog',dialogId,'monitor-confirm')
        showToast(result?.message || '手机监听停止失败')
        addDeviceOperation('手机监听', `${selectedDeviceName}：${result?.message || '停止失败'}`, 'error')
        setMonitorDialog('confirm')
        return
      }
      const snapshot = result as MonitorTask
      const confirmed = await call('confirm_android_monitor_bug',String(snapshot.session_id||''))
      if (!confirmed?.ok) showToast(confirmed?.message||'无法标记缺陷监听记录')
      addDeviceOperation('手机监听', `${selectedDeviceName} 已冻结当前采集段，正在整理提单数据`, 'success', snapshot.session_path || snapshot.path || '')
      const duration = Math.max(0, Number(snapshot.duration_seconds) || 0)
      const previewDuration = monitorPreviewDuration(snapshot)
      setMonitorSession(snapshot)
      setMonitorAnalysisRecordId('')
      setMonitorPreviousSubmissionId('')
      setMonitorTimelinePosition(normalizeMonitorSecond(previewDuration||duration))
      setMonitorDeleteUnusedLogs(false)
      setMonitorAiSupplement('')
      setMonitorSupplementalImages([])
      setMonitorAiTemplateId(current=>aiPromptTemplates.some(item=>item.id===current)?current:aiPromptTemplates[0].id)
      monitorRestoredSystemPromptRef.current=null
      void Promise.all([refreshDeviceToolState(),refreshDeviceLogRecords()])
    } finally {
      setMonitorPreparingReport(false)
      setMonitorBusy(false)
    }
  }
  const toggleLogRecord = (recordId:string, checked:boolean) => {
    setSelectedLogRecordIds(current=>checked
      ? Array.from(new Set([...current,recordId]))
      : current.filter(id=>id!==recordId))
  }
  const toggleAllLogRecords = (checked:boolean) => {
    setSelectedLogRecordIds(checked?selectableLogRecords.map(item=>item.id):[])
  }
  const deleteSelectedLogRecords = async () => {
    if (!selectedDeviceSerial||!selectedLogRecordIds.length) return
    setLogRecordsBusy('delete')
    const result = await call('delete_android_log_records',selectedDeviceSerial,selectedLogRecordIds)
    setLogRecordsBusy(null)
    showToast(result?.message||'删除日志记录失败')
    addDeviceOperation('日志记录',result?.message||'删除日志记录失败',result?.ok?'success':'error')
    if (result?.ok) setSelectedLogRecordIds([])
    await refreshDeviceLogRecords()
  }
  const findSubmissionDraft = (record:DeviceLogRecord) => {
    const direct = submissionDrafts[submissionDraftKey(record.id,'')]
    if (direct) return direct
    const recordPaths = [record.session_path,record.path].filter(Boolean).map(value=>normalizedFilePath(value!))
    return Object.values(submissionDrafts)
      .sort((left,right)=>right.updatedAt-left.updatedAt)
      .find(draft=>{
        const draftPath = normalizedFilePath(draft.sessionPath)
        return draftPath && recordPaths.some(recordPath=>recordPath===draftPath||
          recordPath.startsWith(`${draftPath}\\`)||draftPath.startsWith(`${recordPath}\\`))
      })
  }
  const rememberSubmissionDraft = (recordId:string,sessionPath:string,systemPrompt:string,
    additionalContext:string,supplementalImages:SupplementalImage[]) => {
    const key = submissionDraftKey(recordId,sessionPath)
    if (!recordId&&!normalizedFilePath(sessionPath)) return
    const draft:SubmissionDraft = {
      recordId,sessionPath,defectSecond:monitorConfirmedSecond,
      radius:normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
      templateId:monitorAiTemplate.id,systemPrompt,additionalContext,
      supplementalImages:supplementalImages.map(item=>({...item})),updatedAt:Date.now(),
    }
    setSubmissionDrafts(current=>Object.fromEntries(
      Object.entries({...current,[key]:draft})
        .sort((left,right)=>right[1].updatedAt-left[1].updatedAt).slice(0,20),
    ))
  }
  const analyzeDeviceLogRecord = async (record:DeviceLogRecord) => {
    if (!selectedDeviceSerial||record.active) return
    setLogRecordsBusy('prepare')
    const result = await call('prepare_android_log_record_analysis',selectedDeviceSerial,record.id)
    setLogRecordsBusy(null)
    if (!result?.ok) {
      showToast(result?.message||'无法读取日志记录')
      addDeviceOperation('日志记录',result?.message||'无法读取日志记录','error')
      return
    }
    const snapshot = result as MonitorTask
    const reusableSubmission = reusableAiSubmissionByRecordId[record.id]?.response
    const savedDraft = findSubmissionDraft(record)
    const duration = monitorPreviewDuration(snapshot)
    const restoredImages = (savedDraft?.supplementalImages||[])
      .map(item=>normalizeSupplementalImage(item))
      .filter((item):item is SupplementalImage=>item!==null)
      .slice(0,5)
    const previousSubmissionId =
      reusableSubmission?.submissionSource==='ai_one_click' &&
      reusableSubmission.status==='analyzed' &&
      reusableSubmission.outcome?.action==='notify_dingtalk'
        ? reusableSubmission.submissionId : ''
    const defectSecond = normalizeMonitorSecond(savedDraft
      ? Math.max(0,Math.min(duration,Number(savedDraft.defectSecond)||0))
      : duration)
    const templateId = savedDraft&&aiPromptTemplates.some(item=>item.id===savedDraft.templateId)
      ? savedDraft.templateId
      : aiPromptTemplates[0].id
    const opened = await call('open_webview_dialog','monitor-report',{
      session:snapshot,
      selected_device:selectedDevice,
      selected_device_serial:selectedDeviceSerial,
      device_name:selectedDeviceName,
      android_log_apps:androidLogApps,
      analysis_record_id:record.id,
      previous_submission_id:previousSubmissionId,
      defect_second:defectSecond,
      recording_radius:normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
      template_id:templateId,
      system_prompt:savedDraft?.systemPrompt||'',
      additional_context:savedDraft?.additionalContext||'',
      supplemental_images:restoredImages,
    })
    setLogRecordsDialog(false)
    if (!opened?.ok) {
      monitorRestoredSystemPromptRef.current=savedDraft?.systemPrompt||null
      setMonitorSession(snapshot)
      setMonitorAnalysisRecordId(record.id)
      setMonitorPreviousSubmissionId(previousSubmissionId)
      setMonitorTimelinePosition(defectSecond)
      setMonitorDeleteUnusedLogs(false)
      setMonitorAiSupplement(savedDraft?.additionalContext||'')
      setMonitorSupplementalImages(restoredImages)
      setMonitorAiTemplateId(templateId)
      setMonitorDialog('ai-report')
      showToast(opened?.message||'无法打开一键提单窗口','error')
    }
    if (savedDraft) showToast('已恢复上次提交内容')
  }
  const chooseMonitorSupplementalImages = async (role:SupplementalImageRole) => {
    const result = await call('choose_submission_images')
    if (result?.cancelled) return
    if (!result?.ok) {
      showToast(result?.message || '无法添加补充图片')
      return
    }
    const rawItems:any[] = Array.isArray(result.items) ? result.items : []
    const incoming:SupplementalImage[] = rawItems.map((item:any)=>normalizeSupplementalImage(item,role))
      .filter((item:SupplementalImage|null):item is SupplementalImage=>item!==null)
    const merged = [...monitorSupplementalImages]
    incoming.forEach(item=>{
      if (merged.length>=5) return
      if (!merged.some(current=>normalizedFilePath(current.path)===normalizedFilePath(item.path))) merged.push(item)
    })
    setMonitorSupplementalImages(merged)
    if (merged.length<monitorSupplementalImages.length+incoming.length) showToast('补充图片最多保留 5 张，重复图片已忽略')
  }
  const pasteMonitorSupplementalImages = async (event:ReactClipboardEvent<HTMLElement>,role:SupplementalImageRole='expected_screenshot') => {
    const files = Array.from(event.clipboardData.items).flatMap(item=>{
      if (item.kind!=='file'||!item.type.toLowerCase().startsWith('image/')) return []
      const file = item.getAsFile()
      return file ? [file] : []
    })
    if (!files.length) return
    event.preventDefault()
    if (monitorBusy||monitorImagePasting) return
    const available = Math.max(0,5-monitorSupplementalImages.length)
    if (!available) {
      showToast('补充图片最多保留 5 张')
      return
    }
    const selected = files.slice(0,available)
    const incoming:SupplementalImage[] = []
    let failure = ''
    setMonitorImagePasting(true)
    try {
      for (const file of selected) {
        if (file.size>10*1024*1024) {
          failure = '粘贴图片不能超过 10 MiB'
          continue
        }
        try {
          const result = await call('stage_submission_image',await readFileDataUrl(file),file.name)
          const image = result?.ok ? normalizeSupplementalImage(result.item,role) : null
          if (image) incoming.push(image)
          else failure = result?.message||'无法粘贴补充图片'
        } catch (error:any) { failure = error?.message||'无法粘贴补充图片' }
      }
      if (incoming.length) setMonitorSupplementalImages(current=>[...current,...incoming].slice(0,5))
      if (files.length>available) failure = '补充图片最多保留 5 张'
      showToast(failure || `已粘贴 ${incoming.length} 张补充图片`)
    } finally { setMonitorImagePasting(false) }
  }
  const openSupplementalImagePreview = async (item:SupplementalImage) => {
    const result = await call('open_submission_image',item.path)
    if (!result?.ok) showToast(result?.message||'无法用系统图片查看器打开图片','error')
  }
  const finishPhoneMonitorWithoutBug = async () => {
    if (!monitorSession) return
    if (monitorBusy) return
    monitorAutoStartAttemptRef.current = `dialog-no-bug:${Date.now()}`
    if (!monitorDeleteUnusedLogs) {
      if (!await hideNativeDialog()) return
      setMonitorDialog(null)
      setMonitorSession(null)
      addDeviceOperation('手机监听',`${selectedDeviceName} 未发现 Bug，继续常驻采集`,'info')
      if (dialogMode) await closeNativeDialog({action:'no-bug'})
      return
    }
    setMonitorBusy(true)
    try {
      const stopped = await call('stop_android_monitor')
      if (!stopped?.ok) {
        showToast(stopped?.message || '无法重置常驻采集')
        addDeviceOperation('手机监听', `${selectedDeviceName}：${stopped?.message || '无法重置常驻采集'}`, 'error')
        return
      }
      const discarded = await call('discard_android_monitor',String(stopped.session_id||''))
      if (!discarded?.ok && !String(discarded?.message || '').includes('未找到待处理')) {
        showToast(discarded?.message || '无法删除当前采集段')
        addDeviceOperation('手机监听', `${selectedDeviceName}：${discarded?.message || '无法删除当前采集段'}`, 'error')
        return
      }
      if (!await hideNativeDialog()) return
      setMonitorDialog(null)
      setMonitorSession(null)
      addDeviceOperation('手机监听',`${selectedDeviceName} 未发现 Bug，本次数据已丢弃`,'info')
      await startPhoneMonitor(`${selectedDeviceName} 未发现 Bug，已从当前时间重新采集`,false)
      if (dialogMode) await closeNativeDialog({action:'no-bug',discarded:true})
    } finally {
      setMonitorBusy(false)
    }
  }
  const cancelPhoneMonitorAiReport = async () => {
    if (!monitorSession) return
    if (monitorBusy) return
    if (monitorAnalysisRecordId) {
      if (!await hideNativeDialog()) return
      setMonitorDialog(null)
      setMonitorSession(null)
      setMonitorAnalysisRecordId('')
      setMonitorPreviousSubmissionId('')
      if (dialogMode) await closeNativeDialog({action:'cancel'})
      return
    }
    if (monitorSession.screenshot_only) {
      setMonitorBusy(true)
      try {
        if (!await hideNativeDialog()) return
        setMonitorDialog(null)
        setMonitorSession(null)
        setMonitorSupplementalImages([])
        if (dialogMode) await closeNativeDialog({action:'cancel'})
      } finally { setMonitorBusy(false) }
      return
    }
    monitorAutoStartAttemptRef.current = `dialog-cancel:${Date.now()}`
    setMonitorBusy(true)
    try {
      const kept = await call('keep_android_monitor',monitorSession.session_id)
      const keepMessage = String(kept?.message || '')
      if (!kept?.ok && !keepMessage.includes('未找到待处理')) {
        showToast(keepMessage || '无法保留当前监听数据')
        return
      }
      if (!await hideNativeDialog()) return
      setMonitorDialog(null)
      setMonitorSession(null)
      setMonitorSupplementalImages([])
      await startPhoneMonitor(`${selectedDeviceName} 已取消提单，并从当前时间继续常驻采集`,false)
      if (dialogMode) await closeNativeDialog({action:'cancel'})
    } finally { setMonitorBusy(false) }
  }
  const submitPhoneMonitorAiAnalysis = async () => {
    if (!monitorSession||monitorBusy) return
    if (!monitorAiTemplate) {
      setSubmissionNotice('请选择提示词模板')
      return
    }
    const systemPrompt = monitorSystemPromptDraft.trim()
    if (!systemPrompt) {
      setSubmissionNotice('系统提示词不能为空')
      return
    }
    const supplementalPrompt = monitorAiSupplement.trim()
    rememberLastAiTemplate(monitorAiTemplate.id)
    const analysisFeature = supplementalPrompt ? '人工提交' : 'AI 一键提单'
    const session = monitorSession
    const screenshotOnly = !!session.screenshot_only
    const analysisRecordId = monitorAnalysisRecordId
    const previousSubmissionId = monitorPreviousSubmissionId
    const supplementalImages = monitorSupplementalImages.map(item=>({path:item.path,role:item.role}))
    const snapshot=currentMonitorDefectFrame
    if(!screenshotOnly&&monitorPreviewSegment&&(monitorTimelineInteracting||!snapshot||snapshot.key!==monitorFrameKey)){
      setSubmissionNotice(monitorFrames.snapshotError||'缺陷节点画面正在更新，请等待实际结果更新后再提交')
      return
    }
    const defectSecond=monitorConfirmedSecond
    let defectFrameData=''
    setMonitorBusy(true)
    try{
      if(!screenshotOnly&&monitorPreviewSegment&&snapshot)defectFrameData=await encodeFrameSnapshot(snapshot)
    }catch(error){
      setMonitorBusy(false)
      setSubmissionNotice(error instanceof Error?error.message:'无法生成缺陷截图')
      return
    }
    const recordingRadius = normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds)
    const pendingOperationId = `submission-request:${Date.now()}-${Math.random().toString(16).slice(2)}`
    const sessionPath = session.session_path || session.path || ''
    if(!screenshotOnly) rememberSubmissionDraft(analysisRecordId,sessionPath,systemPrompt,supplementalPrompt,
      monitorSupplementalImages)
    if (!await hideNativeDialog({operation_id:pendingOperationId,feature:analysisFeature,
      session_path:sessionPath,message:screenshotOnly?'正在提交截图':'正在提交日志与附件'})) {
      setMonitorBusy(false)
      return
    }
    setSubmissionNotice('')
    setMonitorDialog(null)
    upsertDeviceOperation({
      id:pendingOperationId,feature:analysisFeature,message:screenshotOnly?'正在提交截图':'正在提交日志与附件',status:'info',
      path:sessionPath,time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
    })
    if (!analysisRecordId&&!screenshotOnly) {
      await startPhoneMonitor(`${selectedDeviceName} 提单数据已冻结，已从当前时间继续常驻采集`,false)
    }
    const result = screenshotOnly
      ? await callSubmission(
          'submit_screenshot_ai_analysis', session.screenshot_path || '',
          monitorAiTemplate.name, systemPrompt, supplementalPrompt,
          supplementalImages.filter(item=>item.path!==session.screenshot_path),
        )
      : analysisRecordId
      ? await callSubmission(
          'submit_android_log_record_ai_analysis', selectedDeviceSerial, analysisRecordId,
          defectSecond, recordingRadius, monitorAiTemplate.name, systemPrompt,
          supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData,
        )
      : await callSubmission(
          'submit_android_monitor_ai_analysis', session.session_id,
          defectSecond, recordingRadius, monitorAiTemplate.name, systemPrompt,
          supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData,
        )
    if (!result?.ok && !analysisRecordId && !screenshotOnly) {
      await call('keep_android_monitor',session.session_id)
    }
    setMonitorBusy(false)
    await handlePhoneMonitorSubmission(result, analysisFeature, pendingOperationId)
  }
  const handlePhoneMonitorSubmission = async (result:any, analysisFeature:string, pendingOperationId:string) => {
    const screenshotOnly = !!monitorSession?.screenshot_only
    if (!result?.ok) {
      const message = result?.message || '日志提交失败'
      setSubmissionNotice(message)
      upsertDeviceOperation({
        id:pendingOperationId,feature:analysisFeature,message,status:'error',
        time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
      })
      setMonitorSession(null)
      setMonitorAnalysisRecordId('')
      setMonitorPreviousSubmissionId('')
      setMonitorSupplementalImages([])
      if (!screenshotOnly) {
        await refreshDeviceToolState()
        await refreshDeviceLogRecords()
      }
      if (dialogMode) await closeNativeDialog({
        action:'error',
        operation_id:pendingOperationId,
        message,
        feature:analysisFeature,
        session_path:String(result?.session_path || result?.path || monitorSession?.session_path || monitorSession?.path || ''),
      })
      return
    }
    const submissionId = String(result.submissionId || result.submission_id || '')
    const sessionPath = String(result.session_path || result.path || '')
    const screenshotPath = String(result.screenshot_path || '')
    const videoPath = String(result.video_path || '')
    setDeviceOperations(current=>current.filter(item=>item.id!==pendingOperationId))
    setMonitorDialog(null)
    setMonitorSession(null)
    setMonitorAnalysisRecordId('')
    setMonitorPreviousSubmissionId('')
    setMonitorSupplementalImages([])
    if (screenshotPath) {
      addDeviceOperation(analysisFeature, '缺陷截图已保存并上传', 'success', screenshotPath)
    }
    if (videoPath) {
      addDeviceOperation(analysisFeature, '缺陷录屏已裁剪并上传', 'success', videoPath)
    } else if (!screenshotOnly) {
      addDeviceOperation(analysisFeature, '缺陷节点没有可上传的录屏片段', 'info', sessionPath)
    }
    const response = updateSubmissionTask(result,analysisFeature,sessionPath)
    if (response.status==='failed') setSubmissionNotice(submissionPresentation(response,sessionPath).message)
    // A native dialog reports the complete response back to the main page;
    // let the main page own polling after the dialog is closed so there is
    // only one operation record and one status poller.
    if (pendingSubmissionStatuses.has(response.status) && !dialogMode) {
      void pollPhoneMonitorAnalysis(submissionId, sessionPath, analysisFeature, response.analysis_endpoint)
    }
    await refreshDeviceToolState()
    await refreshDeviceLogRecords()
    if (dialogMode) await closeNativeDialog({
      action:'submitted',
      operation_id:pendingOperationId,
      submission_id:submissionId,
      status:response.status,
      submission:result,
      feature:analysisFeature,
      session_path:sessionPath,
    })
  }
  const pollPhoneMonitorAnalysis = async (submissionId:string, sessionPath:string, feature='手机监听', analysisEndpoint='') => {
    if (!submissionId) {
      addDeviceOperation(feature, '日志分析任务缺少任务标识', 'error', sessionPath)
      return
    }
    if (submissionPollsRef.current.has(submissionId)) return
    const poll = {}
    submissionPollsRef.current.set(submissionId,poll)
    try {
      for (let attempt=0;attempt<120;attempt++) {
        const delay = attempt<15 ? 1000 : attempt<60 ? 2000 : 5000
        await new Promise(resolve=>window.setTimeout(resolve,delay))
        if (submissionPollsRef.current.get(submissionId)!==poll) return
        const result = await call('get_android_monitor_analysis', submissionId, analysisEndpoint)
        if (submissionPollsRef.current.get(submissionId)!==poll) return
        if (!result?.ok) {
          const statusCode = Number(result?.http_status)
          if (statusCode===404 || statusCode===410 || (statusCode>=400 && statusCode<500)) {
            const failure = updateSubmissionTask({
              ...result,submissionId,
              status:statusCode===410?'expired':'failed',
              analysis_status:statusCode===410?'expired':'failed',
              error:statusCode===404?'分析任务不存在或已过期':result?.failure?.message||result?.message||'日志分析失败',
            },feature,sessionPath)
            setSubmissionNotice(submissionPresentation(failure,sessionPath).message)
            return
          }
          continue
        }
        const response = updateSubmissionTask(result,feature,sessionPath)
        if (!pendingSubmissionStatuses.has(response.status)) {
          if (response.status==='failed') setSubmissionNotice(submissionPresentation(response,sessionPath).message)
          return
        }
      }
      upsertDeviceOperation({
        id:`submission:${submissionId}`,feature,message:'分析仍在后台运行，可在日志记录中继续查看',
        status:'info',path:sessionPath,time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
      })
    } finally {
      if (submissionPollsRef.current.get(submissionId)===poll) submissionPollsRef.current.delete(submissionId)
    }
  }
  useEffect(() => {
    if (dialogMode) return
    if (resumedSubmissionTasksRef.current) return
    resumedSubmissionTasksRef.current = true
    Object.values(submissionTasks).forEach(task => {
      if (!task?.response?.submissionId) return
      if (!pendingSubmissionStatuses.has(task.response.status)) return
      updateSubmissionTask(task.response,task.feature,task.sessionPath)
      void pollPhoneMonitorAnalysis(task.response.submissionId,task.sessionPath,task.feature,task.response.analysis_endpoint)
    })
  },[])
  const openDeviceOutputDirectory = async () => {
    const result = await call('open_device_output_dir')
    if (!result?.ok) showToast(result?.message || '无法打开保存目录')
    addDeviceOperation('保存目录', result?.ok ? '已打开保存目录' : (result?.message || '打开失败'), result?.ok ? 'success' : 'error', result?.ok ? String(result.path || deviceToolState.output_dir || '') : '')
  }
  const openScreenshotHistory = async (item:ScreenshotHistoryItem) => {
    const r = await call('get_screenshot_history_item', item.id)
    if (!r?.ok || !r.data) {
      showToast(r?.message || '无法打开截图历史')
      return
    }
    imageSourceRef.current = ''
    imageRef.current = null
    setShot(r.data)
    setImageSize({width:r.width || item.width || 0,height:r.height || item.height || 0})
    setScreenshotHistoryId(item.id)
    replaceAnnotations(Array.isArray(r.annotations) ? r.annotations : [])
    setDraft(null)
    setSelection(r.selection || null)
    setSelectionDraft(null)
    setMode('select')
  }
  const deleteScreenshotHistory = async (item:ScreenshotHistoryItem) => {
    const result = await call('delete_screenshot_history', item.id)
    if (!result?.ok) {
      showToast(result?.message || '删除截图历史失败')
      return
    }
    setScreenshotHistory(items => items.filter(entry => entry.id !== item.id))
    setScreenshotHistoryId(current => current === item.id ? '' : current)
    showToast('截图历史已删除')
  }
  const handleClipWheel = (e:React.WheelEvent<HTMLDivElement>) => {
    const grid = e.currentTarget
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (!delta || grid.scrollWidth <= grid.clientWidth) return
    e.preventDefault()
    grid.scrollLeft += delta
  }
  const activeSelection = selectionDraft || selection
  const canvasPoint = (e:React.PointerEvent<HTMLCanvasElement>):Point => {
    const c=canvasRef.current!
    const r=c.getBoundingClientRect()
    return {x:Math.max(0,Math.min(c.width,(e.clientX-r.left)*c.width/r.width)),y:Math.max(0,Math.min(c.height,(e.clientY-r.top)*c.height/r.height))}
  }
  const normalizeSelection = (a:Point,b:Point):Selection => ({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
  const selectionContains = (box:Selection,p:Point) => p.x>=box.x&&p.x<=box.x+box.w&&p.y>=box.y&&p.y<=box.y+box.h
  const handlePositions = (box:Selection) => ({nw:{x:box.x,y:box.y},n:{x:box.x+box.w/2,y:box.y},ne:{x:box.x+box.w,y:box.y},w:{x:box.x,y:box.y+box.h/2},e:{x:box.x+box.w,y:box.y+box.h/2},sw:{x:box.x,y:box.y+box.h},s:{x:box.x+box.w/2,y:box.y+box.h},se:{x:box.x+box.w,y:box.y+box.h}})
  const hitHandle = (box:Selection,p:Point) => Object.entries(handlePositions(box)).find(([,point])=>Math.abs(point.x-p.x)<=Math.max(12,imageSize.width/150)&&Math.abs(point.y-p.y)<=Math.max(12,imageSize.height/150))?.[0]
  const updateSelectionFromInteraction = (interaction:EditorInteraction,p:Point):Selection => {
    const original=interaction.selection
    if (!original) return normalizeSelection(interaction.origin,p)
    if (interaction.kind==='move') {
      return {x:Math.max(0,Math.min(imageSize.width-original.w,original.x+p.x-interaction.origin.x)),y:Math.max(0,Math.min(imageSize.height-original.h,original.y+p.y-interaction.origin.y)),w:original.w,h:original.h}
    }
    if (interaction.kind!=='resize') return normalizeSelection(interaction.origin,p)
    let left=original.x,top=original.y,right=original.x+original.w,bottom=original.y+original.h
    const handle=interaction.handle||''
    if(handle.includes('w')) left=Math.max(0,Math.min(right-4,p.x))
    if(handle.includes('e')) right=Math.min(imageSize.width,Math.max(left+4,p.x))
    if(handle.includes('n')) top=Math.max(0,Math.min(bottom-4,p.y))
    if(handle.includes('s')) bottom=Math.min(imageSize.height,Math.max(top+4,p.y))
    return {x:left,y:top,w:right-left,h:bottom-top}
  }
  const commitTextAnnotation = () => {
    const point = textEditorPoint
    const text = (textInputRef.current || textInput).trim()
    if (point && text) {
      updateAnnotations(items => [...items, {type:'text',x:point.x,y:point.y,w:0,h:0,color:ink,fontSize:textFontSize,text}])
    }
    setTextEditorPoint(null)
    textInputRef.current = ''
    setTextInput('')
  }
  const pendingTextAnnotation = ():Annotation|null => textEditorPoint && (textInputRef.current || textInput).trim()
    ? {type:'text',x:textEditorPoint.x,y:textEditorPoint.y,w:0,h:0,color:ink,fontSize:textFontSize,text:(textInputRef.current || textInput).trim()}
    : null
  const editorAnnotations = () => {
    const pending = pendingTextAnnotation()
    return pending ? [...annotations, pending] : annotations
  }
  const pointerDown = (e:React.PointerEvent<HTMLCanvasElement>) => {
    if(!imageSize.width||!imageSize.height) return
    const p=canvasPoint(e); e.currentTarget.setPointerCapture(e.pointerId)
    const current=selection
    if(mode==='select') {
      if(current) {
        const handle=hitHandle(current,p)
        if(handle) { interactionRef.current={kind:'resize',handle,origin:p,selection:current}; return }
        if(selectionContains(current,p)) { interactionRef.current={kind:'move',origin:p,selection:current}; return }
        // A completed selection stays active until the user explicitly chooses "重选".
        return
      }
      interactionRef.current={kind:'select',origin:p,selection:null}
      setSelectionDraft({x:p.x,y:p.y,w:0,h:0})
      replaceAnnotations([])
      return
    }
    if(!current || !selectionContains(current,p)) return
    if(mode==='text') {
      if (textEditorPoint) commitTextAnnotation()
      textInputRef.current = ''
      setTextInput('')
      setTextEditorPoint(p)
      return
    }
    interactionRef.current={kind:'draw',origin:p,selection:current}
    setDraft(mode==='pen'
      ? {type:'pen',x:p.x,y:p.y,w:0,h:0,color:ink,width:strokeWidth,points:[p]}
      : {type:mode==='arrow'?'arrow':'rect',x:p.x,y:p.y,w:0,h:0,color:ink,width:strokeWidth})
  }
  const pointerMove = (e:React.PointerEvent<HTMLCanvasElement>) => {
    const interaction=interactionRef.current
    if(!interaction) return
    const rawPoint=canvasPoint(e)
    const p=interaction.selection&&interaction.kind==='draw' ? {x:Math.max(interaction.selection.x,Math.min(interaction.selection.x+interaction.selection.w,rawPoint.x)),y:Math.max(interaction.selection.y,Math.min(interaction.selection.y+interaction.selection.h,rawPoint.y))} : rawPoint
    if(interaction.kind==='select'||interaction.kind==='move'||interaction.kind==='resize') { setSelectionDraft(updateSelectionFromInteraction(interaction,p)); return }
    if(interaction.kind!=='draw') return
    const current=draft
    if(!current) return
    if(current.type==='pen') setDraft({...current,points:[...(current.points||[]),p]})
    else setDraft({...current,w:p.x-interaction.origin.x,h:p.y-interaction.origin.y})
  }
  const pointerUp = (e:React.PointerEvent<HTMLCanvasElement>) => {
    const interaction=interactionRef.current
    if(!interaction) return
    const p=canvasPoint(e)
    if(interaction.kind==='select'||interaction.kind==='move'||interaction.kind==='resize') {
      const next=updateSelectionFromInteraction(interaction,p)
      if(next.w>=4&&next.h>=4) setSelection(next)
      setSelectionDraft(null); setMode('select'); interactionRef.current=null; return
    }
    if(interaction.kind==='draw'&&draft) {
      if((draft.type==='pen'&&(draft.points||[]).length>1)||((draft.type==='rect'||draft.type==='arrow')&&(Math.abs(draft.w)>=4||Math.abs(draft.h)>=4))) updateAnnotations(items=>[...items,draft])
    }
    setDraft(null); interactionRef.current=null
  }
  const renderOutput = (outputAnnotations = editorAnnotations()) => {
    const image=imageRef.current
    if(!image||!selection) return ''
    const output=document.createElement('canvas'); output.width=Math.max(1,Math.round(selection.w)); output.height=Math.max(1,Math.round(selection.h))
    const ctx=output.getContext('2d'); if(!ctx)return ''
    ctx.drawImage(image,selection.x,selection.y,selection.w,selection.h,0,0,output.width,output.height)
    const drawRoundedRect=(x:number,y:number,w:number,h:number,radius:number)=>{const left=Math.min(x,x+w),top=Math.min(y,y+h),right=Math.max(x,x+w),bottom=Math.max(y,y+h),r=Math.min(radius,(right-left)/2,(bottom-top)/2);ctx.beginPath();ctx.moveTo(left+r,top);ctx.lineTo(right-r,top);ctx.quadraticCurveTo(right,top,right,top+r);ctx.lineTo(right,bottom-r);ctx.quadraticCurveTo(right,bottom,right-r,bottom);ctx.lineTo(left+r,bottom);ctx.quadraticCurveTo(left,bottom,left,bottom-r);ctx.lineTo(left,top+r);ctx.quadraticCurveTo(left,top,left+r,top);ctx.closePath();ctx.stroke()}
    const drawArrow=(x:number,y:number,w:number,h:number)=>{const endX=x+w,endY=y+h,angle=Math.atan2(h,w),head=Math.max(10,(ctx.lineWidth||3)*4);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(endX,endY);ctx.moveTo(endX,endY);ctx.lineTo(endX-head*Math.cos(angle-Math.PI/6),endY-head*Math.sin(angle-Math.PI/6));ctx.moveTo(endX,endY);ctx.lineTo(endX-head*Math.cos(angle+Math.PI/6),endY-head*Math.sin(angle+Math.PI/6));ctx.stroke()}
    const drawWrappedText=(text:string,x:number,y:number,fontSize:number,maxWidth:number) => {const lines:string[]=[];const safeWidth=Math.max(1,maxWidth);text.split('\n').forEach(paragraph=>{if(!paragraph){lines.push('');return}let line='';Array.from(paragraph).forEach(character=>{const candidate=line+character;if(line&&ctx.measureText(candidate).width>safeWidth){lines.push(line);line=character}else line=candidate});lines.push(line)});const lineHeight=Math.round(fontSize*1.25);lines.forEach((line,index)=>ctx.fillText(line,x,y+index*lineHeight))}
    const draw=(annotation:Annotation) => {
      ctx.strokeStyle=annotation.color;ctx.fillStyle=annotation.color;ctx.lineWidth=annotation.width||Math.max(3,Math.round(image.naturalWidth/480));ctx.lineCap='round';ctx.lineJoin='round'
      if(annotation.type==='rect')drawRoundedRect(annotation.x-selection.x,annotation.y-selection.y,annotation.w,annotation.h,8)
      if(annotation.type==='arrow')drawArrow(annotation.x-selection.x,annotation.y-selection.y,annotation.w,annotation.h)
      if(annotation.type==='pen'){const points=annotation.points||[];if(points.length>1){ctx.beginPath();ctx.moveTo(points[0].x-selection.x,points[0].y-selection.y);points.slice(1).forEach(point=>ctx.lineTo(point.x-selection.x,point.y-selection.y));ctx.stroke()}}
      if(annotation.type==='text'){const fontSize=Math.max(12,annotation.fontSize||Math.max(22,Math.round(image.naturalWidth/68)));ctx.font=`${fontSize}px sans-serif`;ctx.textBaseline='top';drawWrappedText(annotation.text||'',annotation.x-selection.x,annotation.y-selection.y,fontSize,output.width-(annotation.x-selection.x));ctx.textBaseline='alphabetic'}
    }
    outputAnnotations.forEach(draw); if(draft)draw(draft)
    return output.toDataURL('image/png')
  }
  const finishScreenshot = async (force=false) => {
    if (screenshotClosingRef.current) return
    screenshotClosingRef.current = true
    document.body.classList.add('screenshot-closing')
    try { await call('close_screenshot', force) } finally {
      // Keep the captured canvas mounted until the native fullscreen window is
      // hidden. Unmounting it first exposes the hidden app shell for one frame.
      setScreenshotActive(false)
      setSelection(null)
      setSelectionDraft(null)
      setDraft(null)
      setTextEditorPoint(null)
      textInputRef.current = ''
      setTextInput('')
      screenshotClosingRef.current = false
      document.body.classList.remove('screenshot-closing')
    }
  }
  const takeShot = async () => { if(screenshotActionBusy)return; const r=await call('take_screenshot'); if(r?.ok){setShot(r.data||'');setImageSize({width:r.width||0,height:r.height||0});setScreenshotHistoryId(r.history_id||'');replaceAnnotations([]);setSelection(null);setSelectionDraft(null);setMode('select');setScreenshotActive(true);setTab('screenshot');void refreshScreenshotHistory()} else if(r?.message) showToast(r.message) }
  const saveShot = async () => {
    if (screenshotActionBusy) return
    const currentAnnotations=editorAnnotations()
    const data=renderOutput(currentAnnotations)
    if(!data){showToast('请先框选截图区域');return}
    setScreenshotActionBusy('save')
    try {
      commitTextAnnotation()
      const result=await call('save_screenshot',data,screenshotHistoryId,currentAnnotations,selection)
      showToast(result?.message||'截图保存失败')
      if(result?.ok) await finishScreenshot(true)
    } finally { setScreenshotActionBusy(null) }
  }
  const copyShot = async () => {
    if (screenshotActionBusy) return
    const currentAnnotations=editorAnnotations()
    const data=renderOutput(currentAnnotations)
    if(!data){showToast('请先框选截图区域');return}
    setScreenshotActionBusy('copy')
    try {
      commitTextAnnotation()
      const result=await call('copy_screenshot',data,screenshotHistoryId,currentAnnotations,selection)
      showToast(result?.message||'复制失败')
      if(result?.ok){
        if(result.history_id)setScreenshotHistoryId(result.history_id)
        void refreshScreenshotHistory()
        await finishScreenshot(true)
      }
    } finally { setScreenshotActionBusy(null) }
  }
  const saveConfig = async (patch:Record<string,any>) => {setConfig(current=>({...current,...patch}));const r=await call('save_config',patch);if(r){setConfig(current=>({...current,...r}));showToast('配置已保存')}}
  const changeSubmissionEcho = async (enabled:boolean) => {
    if (submissionEchoBusy) return
    const previous = config.submission_echo!==false
    setSubmissionEchoBusy(true)
    setConfig(current=>({...current,submission_echo:enabled}))
    try {
      const result = await call('save_config',{submission_echo:enabled})
      if (!result || result.ok===false) {
        setConfig(current=>({...current,submission_echo:previous}))
        showToast(result?.message||'提单回显设置保存失败','error')
        return
      }
      setConfig(current=>({...current,...result}))
      showToast(enabled?'已开启提单回显':'已关闭提单回显')
    } finally { setSubmissionEchoBusy(false) }
  }
  const changeTheme = async (nextTheme:'dark'|'light') => {
    const currentTheme = config.theme === 'light' ? 'light' : 'dark'
    if (nextTheme===currentTheme||themeTransitionActiveRef.current) return
    themeTransitionActiveRef.current=true
    const root = document.documentElement
    let transitionLayer:HTMLDivElement|null=null
    try {
      const direction = nextTheme==='light' ? 'dark-to-light' : 'light-to-dark'
      const applyTheme = () => {
        document.body.classList.toggle('theme-light',nextTheme==='light')
        flushSync(()=>setConfig(current=>({...current,theme:nextTheme})))
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const sourceShell = document.querySelector<HTMLElement>('.app-shell')
      if (sourceShell&&!reduceMotion) {
        root.dataset.themeTransition=direction
        const mirrorShell=sourceShell.cloneNode(true) as HTMLElement
        mirrorShell.setAttribute('aria-hidden','true')
        mirrorShell.querySelectorAll<HTMLElement>('[id]').forEach(element=>element.removeAttribute('id'))
        mirrorShell.querySelectorAll<HTMLElement>('button,input,textarea,select,a').forEach(element=>element.tabIndex=-1)
        const sourceScrollNodes=[sourceShell,...Array.from(sourceShell.querySelectorAll<HTMLElement>('*'))]
        const mirrorScrollNodes=[mirrorShell,...Array.from(mirrorShell.querySelectorAll<HTMLElement>('*'))]
        sourceScrollNodes.forEach((node,index)=>{
          const mirror=mirrorScrollNodes[index]
          if (mirror) { mirror.scrollTop=node.scrollTop; mirror.scrollLeft=node.scrollLeft }
        })
        transitionLayer=document.createElement('div')
        transitionLayer.className=`theme-transition-layer theme-transition-${direction} theme-transition-from-${currentTheme}`
        transitionLayer.setAttribute('aria-hidden','true')
        transitionLayer.appendChild(mirrorShell)
        document.body.appendChild(transitionLayer)
        applyTheme()
        const saveTheme=call('save_config',{theme:nextTheme})
        await new Promise<void>(resolve=>{
          let settled=false
          const finish=()=>{if(settled)return;settled=true;resolve()}
          transitionLayer?.addEventListener('animationend',finish,{once:true})
          window.setTimeout(finish,850)
        })
        transitionLayer.remove()
        transitionLayer=null
        void saveTheme.then(result=>{
          if (result) setConfig(current=>({...current,...result}))
        })
      } else applyTheme()
      if (!sourceShell||reduceMotion) {
        const result = await call('save_config',{theme:nextTheme})
        if (result) setConfig(current=>({...current,...result}))
      }
    } finally {
      transitionLayer?.remove()
      delete root.dataset.themeTransition
      themeTransitionActiveRef.current=false
    }
  }
  const saveDebugVersion = async () => {
    const version = debugVersionDraft.trim()
    if (!version) { showToast('请输入版本号','error'); return }
    const result = await call('set_debug_version',version)
    if (!result?.ok) return
    const currentVersion = String(result.current_version||version)
    setDebugVersionDraft(currentVersion)
    setConfig(current=>({...current,current_version:currentVersion}))
    setUpdateState(current=>({...current,current_version:currentVersion,status:'idle',message:'尚未检查更新',available_version:'',release_notes:[]}))
    showToast(`调试版本已切换为 ${currentVersion}`)
  }
  const disableDebugMode = async () => {
    const result = await call('disable_debug_mode')
    if (!result?.ok) {
      showToast(result?.message || '无法关闭调试模式', 'error')
      return
    }
    setConfig(current => ({...current, ...result, debug_version_editable:false}))
    showToast('调试模式已关闭')
  }
  const refreshEnvironmentStatus = async (showLoading=true) => {
    if (showLoading) setEnvironmentLoading(true)
    try {
      const result = await call('get_environment_status')
      if (result?.ok) setEnvironmentStatus({
        ok:true,
        winget_available:!!result.winget_available,
        tools:(Array.isArray(result.tools)?result.tools:[]).map((item:any)=>({
          key:String(item?.key||'') as EnvironmentTool['key'],name:String(item?.name||''),
          available:!!item?.available,path:String(item?.path||''),installing:!!item?.installing,error:String(item?.error||''),
        })).filter((item:EnvironmentTool)=>['adb','scrcpy','ffmpeg'].includes(item.key)),
      })
      else showToast(result?.message||'环境检测失败')
    } catch (error:any) { showToast(error?.message||'环境检测失败') }
    finally { if (showLoading) setEnvironmentLoading(false) }
  }
  const openEnvironmentDialog = () => {
    setEnvironmentDialog(true)
    void refreshEnvironmentStatus()
  }
  const installEnvironmentTool = async (tool:EnvironmentTool) => {
    if (tool.available||environmentInstallBusy) return
    setEnvironmentInstallBusy(tool.key)
    try {
      const result = await call('install_environment_tool',tool.key)
      showToast(result?.message||'无法启动安装')
    } finally { setEnvironmentInstallBusy('') }
  }
  const clearDeviceCache = async () => {
    if (cacheClearBusy) return
    setCacheClearBusy(true)
    try {
      const result = await call('clear_device_cache')
      if (!result?.ok) {
        showToast(result?.message || '清空设备缓存失败', 'error')
        return
      }
      setCacheClearDialog(false)
      setSelectedLogRecordIds([])
      await Promise.all([refreshDeviceToolState(), refreshDeviceLogRecords()])
      showToast(result.message || '设备日志和录屏缓存已清空')
    } catch (error:any) {
      showToast(error?.message || '清空设备缓存失败', 'error')
    } finally { setCacheClearBusy(false) }
  }
  useEffect(() => {
    if (!environmentDialog&&!cacheClearDialog&&!submissionRecordsOpen) return
    const closeDialog = (event:KeyboardEvent) => {
      if (event.key!=='Escape') return
      if (environmentDialog) setEnvironmentDialog(false)
      else if (!cacheClearBusy) setCacheClearDialog(false)
      if (submissionRecordsOpen) setSubmissionRecordsOpen(false)
    }
    window.addEventListener('keydown',closeDialog)
    return () => window.removeEventListener('keydown',closeDialog)
  },[environmentDialog,cacheClearDialog,cacheClearBusy,submissionRecordsOpen])
  const selectAiTemplateEditor = (template:AiPromptTemplate) => {
    setAiTemplateEditorId(template.id)
    setAiTemplateDraftName(template.name)
    setAiTemplateDraftPrompt(template.prompt)
  }
  const persistAiPromptTemplates = async (templates:AiPromptTemplate[], message:string) => {
    const previous = aiPromptTemplates
    const next = normalizeAiPromptTemplates(templates)
    setAiTemplateBusy(true)
    setConfig(current=>({...current,ai_prompt_templates:next}))
    const result = await call('save_config',{ai_prompt_templates:next})
    setAiTemplateBusy(false)
    if (!result) {
      setConfig(current=>({...current,ai_prompt_templates:previous}))
      return null
    }
    const saved = normalizeAiPromptTemplates(result.ai_prompt_templates)
    setConfig(current=>({...current,ai_prompt_templates:saved}))
    const savedById = new Map(saved.map(item=>[item.id,item]))
    const changedPrompts = previous.flatMap(before => {
      const after = savedById.get(before.id)
      if (!after || after.prompt.trim()===before.prompt.trim()) return []
      return [{before,after}]
    })
    if (changedPrompts.length) {
      setMonitorSystemPromptDraft(current => {
        let updated = current
        changedPrompts.forEach(({before,after}) => {
          if (monitorAiTemplateId===after.id && current.trim()===before.prompt.trim()) updated = after.prompt
          if (monitorRestoredSystemPromptRef.current?.trim()===before.prompt.trim() && monitorAiTemplateId===after.id)
            monitorRestoredSystemPromptRef.current = after.prompt
        })
        return updated
      })
      setSubmissionDrafts(current => {
        let changed = false
        const nextDrafts = Object.fromEntries(Object.entries(current).map(([key,draft]) => {
          const update = changedPrompts.find(({before,after}) => draft.templateId===after.id && String(draft.systemPrompt||'').trim()===before.prompt.trim())
          if (!update) return [key,draft]
          changed = true
          return [key,{...draft,systemPrompt:update.after.prompt,updatedAt:Date.now()}]
        }))
        return changed ? nextDrafts : current
      })
    }
    showToast(message)
    return saved
  }
  const addAiPromptTemplate = async () => {
    if (aiPromptTemplates.length >= 20 || aiTemplateBusy) return
    const template:AiPromptTemplate = {
      id:`prompt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`,
      name:`新建模板 ${aiPromptTemplates.length+1}`,
      prompt:defaultAiPromptTemplate.prompt,
    }
    const saved = await persistAiPromptTemplates([...aiPromptTemplates,template],'提示词模板已新增')
    const selected = saved?.find(item=>item.id===template.id)
    if (selected) selectAiTemplateEditor(selected)
  }
  const saveAiPromptTemplate = async () => {
    const name = aiTemplateDraftName.trim()
    const prompt = aiTemplateDraftPrompt.trim()
    if (!name || !prompt) {
      showToast('模板名称和系统提示词不能为空')
      return
    }
    const next = aiPromptTemplates.map(item=>item.id===aiTemplateEditorId
      ? {...item,name:name.slice(0,80),prompt:prompt.slice(0,12000)} : item)
    const saved = await persistAiPromptTemplates(next,'提示词模板已保存')
    const selected = saved?.find(item=>item.id===aiTemplateEditorId)
    if (selected) selectAiTemplateEditor(selected)
  }
  const saveMonitorSystemPrompt = async () => {
    if (!monitorAiTemplate||aiTemplateBusy) return
    const prompt = monitorSystemPromptDraft.trim()
    if (!prompt) {
      showToast('系统提示词不能为空')
      return
    }
    const next = aiPromptTemplates.map(item=>item.id===monitorAiTemplate.id
      ? {...item,prompt:prompt.slice(0,12000)} : item)
    const saved = await persistAiPromptTemplates(next,'系统提示词已保存')
    const selected = saved?.find(item=>item.id===monitorAiTemplate.id)
    if (selected) setMonitorSystemPromptDraft(selected.prompt)
  }
  const deleteAiPromptTemplate = async () => {
    if (aiPromptTemplates.length<=1) {
      showToast('至少需要保留一个提示词模板')
      return
    }
    const next = aiPromptTemplates.filter(item=>item.id!==aiTemplateEditorId)
    const saved = await persistAiPromptTemplates(next,'提示词模板已删除')
    if (saved?.length) selectAiTemplateEditor(saved[0])
  }
  const chooseScreenshotOutputDir = async () => {
    const result = await call('choose_screenshot_output_dir')
    if (result?.ok && result.path) {
      setConfig(current => ({...current, screenshot_output_dir:result.path}))
      showToast('截图保存路径已更新')
    } else if (result?.message && !result.cancelled) {
      showToast(result.message)
    }
  }
  const formatHotkey = (value:string) => value.split('+').filter(Boolean).map(part => {
    const key = part.trim().toLowerCase()
    const labels:Record<string,string> = {ctrl:'Ctrl',control:'Ctrl',shift:'Shift',alt:'Alt',meta:'Win',win:'Win',space:'Space',grave:'`',backquote:'`',esc:'Esc',escape:'Esc'}
    return labels[key] || (key.length === 1 ? key.toUpperCase() : `${key.charAt(0).toUpperCase()}${key.slice(1)}`)
  }).join(' + ')
  const hotkeyKeyFromEvent = (event:React.KeyboardEvent<HTMLInputElement>) => {
    if (event.code === 'Backquote') return '`'
    if (event.code === 'Space') return 'space'
    if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase()
    if (/^Digit[0-9]$/.test(event.code)) return event.code.slice(5)
    const names:Record<string,string> = {Escape:'esc',Tab:'tab',Enter:'enter',Backspace:'backspace',Delete:'delete',Insert:'insert',Home:'home',End:'end',PageUp:'pageup',PageDown:'pagedown',ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right'}
    const key = names[event.key] || event.key
    return key && key.length ? key.toLowerCase() : ''
  }
  const beginHotkeyEdit = (key:HotkeyFieldKey) => {
    const value = String(config[key] || '')
    hotkeyOriginalRef.current = value
    setHotkeyDraft(value)
    setHotkeyEditing(key)
  }
  const captureHotkey = (event:React.KeyboardEvent<HTMLInputElement>) => {
    if (!hotkeyEditing) return
    event.preventDefault()
    event.stopPropagation()
    if (['Control','Shift','Alt','Meta'].includes(event.key)) return
    const modifiers:string[] = []
    if (event.ctrlKey) modifiers.push('ctrl')
    if (event.altKey) modifiers.push('alt')
    if (event.shiftKey) modifiers.push('shift')
    if (event.metaKey) modifiers.push('win')
    const key = hotkeyKeyFromEvent(event)
    if (key && !['ctrl','control','shift','alt','meta','win'].includes(key)) setHotkeyDraft([...modifiers,key].join('+'))
  }
  const cancelHotkeyEdit = () => {
    setHotkeyDraft(hotkeyOriginalRef.current)
    setHotkeyEditing(null)
  }
  const commitHotkey = async (key:HotkeyFieldKey) => {
    if (hotkeyEditing !== key) return
    const value = hotkeyDraft.trim()
    if (!value) {
      showToast('请先按下快捷键组合')
      return
    }
    const previous = String(config[key] || '')
    setConfig(current => ({...current, [key]:value}))
    const result = await call('save_config', {[key]:value})
    if (!result) {
      setConfig(current => ({...current, [key]:previous}))
      return
    }
    setHotkeyEditing(null)
    hotkeyOriginalRef.current = value
    showToast('快捷键已保存')
  }
  const hotkeyField = (key:HotkeyFieldKey, label:string, description:string) => {
    const editing = hotkeyEditing === key
    const value = editing ? hotkeyDraft : String(config[key] || '')
    return <label className="setting-row hotkey-setting-row" key={key}><div><b>{label}</b><span>{description}</span></div><div className={`hotkey-capture${editing?' is-editing':''}`}><input className="text-field hotkey-capture-input" readOnly value={value ? formatHotkey(value) : ''} placeholder="点击后按下快捷键" onClick={()=>beginHotkeyEdit(key)} onFocus={()=>{if(!editing)beginHotkeyEdit(key)}} onKeyDown={captureHotkey} aria-label={`${label}快捷键`}/>{editing&&<div className="hotkey-capture-actions"><button type="button" className="hotkey-capture-confirm" title="保存快捷键" aria-label="保存快捷键" onMouseDown={e=>e.preventDefault()} onClick={()=>void commitHotkey(key)}><Check size={15}/></button><button type="button" className="hotkey-capture-cancel" title="取消修改" aria-label="取消修改" onMouseDown={e=>e.preventDefault()} onClick={cancelHotkeyEdit}><X size={15}/></button></div>}</div></label>
  }
  const updateFontSetting = (key:string, value:number|boolean) => {
    setConfig(current => ({...current, [key]:value}))
    void call('save_config', {[key]:value})
  }
  const updatePanelPercent = (key:'clipboard_history_width'|'screenshot_history_height', value:number) => {
    const nextValue = clampPanelPercent(value)
    setConfig(current => ({...current, [key]:nextValue}))
    void call('save_config', {[key]:nextValue})
  }
  const activeTheme = config.theme === 'light' ? 'light' : 'dark'
  const requestedThemeAccent = String(config.theme_accent||'').toUpperCase()
  const normalizedThemeAccent = requestedThemeAccent==='#EC2D7A' ? '#C65D7B' : requestedThemeAccent
  const activeThemeAccent = themeAccents.find(item=>item.color===normalizedThemeAccent) || themeAccents[0]
  const screenMirrorMessage = (screenMirror.error || '').split(/\r?\n/).filter(Boolean).pop() || ''
  const openSettings = () => {
    setClipboardPopup(false)
    setSettingsSection('appearance')
    setTab('settings')
  }
  const fontVariables = {
    '--df-app-title-size': `${config.font_app_title_size || 14}px`,
    '--df-app-title-weight': config.font_app_title_bold ? '700' : '400',
    '--df-feature-title-size': `${config.font_feature_title_size || 25}px`,
    '--df-feature-title-weight': config.font_feature_title_bold ? '700' : '400',
    '--df-feature-body-size': `${config.font_feature_body_size || 12}px`,
    '--df-feature-body-weight': config.font_feature_body_bold ? '700' : '400',
    '--df-description-size': `${config.font_description_size || 10}px`,
    '--df-description-weight': config.font_description_bold ? '700' : '400',
  } as React.CSSProperties
  const panelVariables = {
    '--df-screenshot-history-height': `${clampPanelPercent(config.screenshot_history_height)}%`,
    '--df-glass-shell-alpha': '0.6',
    '--df-glass-panel-alpha': String(Math.max(0,Math.min(1,Number(config.window_opacity??0)))),
    '--df-accent': activeThemeAccent.color,
    '--df-accent-foreground': activeThemeAccent.foreground,
  } as React.CSSProperties
  const styleVariables = {...fontVariables, ...panelVariables, '--df-window-scale':String(windowScale)} as React.CSSProperties
  const submissionDialogBug = submissionDecisionDialog?.response.outcome?.action === 'create_bug'
    ? submissionDecisionDialog.response.outcome
    : null
  const selectionView = activeSelection && imageSize.width ? {left:canvasFrame.left+activeSelection.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+activeSelection.y*canvasFrame.height/imageSize.height,width:activeSelection.w*canvasFrame.width/imageSize.width,height:activeSelection.h*canvasFrame.height/imageSize.height} : null
  const annotationMode = mode !== 'select'
  const toolbarHeight = annotationMode ? 166 : 114
  const toolbarTop = selectionView ? (selectionView.top+selectionView.height+toolbarHeight<viewport.height ? selectionView.top+selectionView.height+12 : Math.max(12,selectionView.top-toolbarHeight)) : 24
  // Leave room for the right-side quick submission action when the selection
  // is close to a screen edge, so the centered toolbar stays fully visible.
  const toolbarMinCenter = canvasFrame.left + Math.min(360, canvasFrame.width / 2)
  const toolbarMaxCenter = Math.max(toolbarMinCenter, canvasFrame.left + canvasFrame.width - 360)
  const toolbarLeft = selectionView ? Math.max(toolbarMinCenter,Math.min(toolbarMaxCenter,(selectionView.left+selectionView.width/2))) : canvasFrame.left + canvasFrame.width/2
  const resetSelection = () => {
    interactionRef.current = null
    setSelection(null)
    setSelectionDraft(null)
    setDraft(null)
    replaceAnnotations([])
    setTextEditorPoint(null)
    textInputRef.current = ''
    setTextInput('')
    setMode('select')
  }
  const toolbarAction = (next:'select'|'pen'|'arrow'|'rect'|'text') => { commitTextAnnotation(); setMode(next); setDraft(null); setTextEditorPoint(null); textInputRef.current = ''; if(next==='text') setTextInput('') }
  const textEditorView = textEditorPoint && imageSize.width ? {left:canvasFrame.left+textEditorPoint.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+textEditorPoint.y*canvasFrame.height/imageSize.height} : null
  const textEditorFontSize = imageSize.width ? Math.max(12, textFontSize * canvasFrame.width / imageSize.width) : textFontSize
  const textEditorWidth = textEditorView && imageSize.width && activeSelection ? Math.max(40, Math.min((activeSelection.x + activeSelection.w - textEditorPoint!.x) * canvasFrame.width / imageSize.width, viewport.width - textEditorView.left - 14)) : 180
  const handleCancelScreenshot = (event:React.PointerEvent<HTMLButtonElement>) => { event.preventDefault(); event.stopPropagation(); void finishScreenshot(true) }
  return <>
    {screenshotActive&&<div className={`screenshot-overlay theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
      <div className="screenshot-editor-stage"><canvas ref={canvasRef} className="screenshot-canvas" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}/></div>
      <aside className={`screenshot-history-panel${screenshotHistoryCollapsed?' collapsed':''}`} onPointerDown={e=>e.stopPropagation()}>
        {screenshotHistoryCollapsed?<button className="screenshot-history-expand" title="展开截图历史" aria-label="展开截图历史" onClick={()=>setScreenshotHistoryCollapsed(false)}><HistoryIcon size={17}/><ChevronRight size={14}/></button>:<>
          <div className="screenshot-history-heading"><div><HistoryIcon size={16}/><div><b>截图历史</b><span>选择原图重新标注</span></div></div><div className="screenshot-history-actions"><em>{screenshotHistory.length}</em><button title="收起截图历史" aria-label="收起截图历史" onClick={()=>setScreenshotHistoryCollapsed(true)}><ChevronLeft size={15}/></button></div></div>
          <div className="screenshot-history-list">
            {screenshotHistoryLoading&&<div className="screenshot-history-empty">正在读取历史…</div>}
            {!screenshotHistoryLoading&&!screenshotHistory.length&&<div className="screenshot-history-empty"><ImageIcon size={22}/><span>还没有截图历史</span></div>}
            {!screenshotHistoryLoading&&screenshotHistory.map(item=>{const preview=item.annotated_preview_data||item.original_preview_data;return <div key={item.id} className={`screenshot-history-item${screenshotHistoryId===item.id?' active':''}`} role="button" tabIndex={0} title="打开原图并重新标注" onClick={()=>void openScreenshotHistory(item)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();void openScreenshotHistory(item)}}}><div className="screenshot-history-thumb">{preview?<img src={preview} alt="截图历史预览"/>:<ImageIcon size={22}/>}</div><div className="screenshot-history-copy"><b>{item.time}</b><span>{item.width} × {item.height}</span></div><button className="screenshot-history-delete" title="删除截图历史" aria-label="删除截图历史" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void deleteScreenshotHistory(item)}}><X size={13}/></button></div>})}
          </div>
        </>}
      </aside>
      {!selectionView&&<div className="screenshot-hint">拖动鼠标框选区域 · Esc 取消</div>}
      {selectionView&&<div className="screenshot-selection" style={{left:selectionView.left,top:selectionView.top,width:selectionView.width,height:selectionView.height}}>{Object.entries(handlePositions(activeSelection!)).map(([name])=><i key={name} className={`selection-handle handle-${name}`}/>)}</div>}
      {selectionView&&<div className="screenshot-toolbar-stack" style={{left:toolbarLeft,top:toolbarTop}} onPointerDown={e=>e.stopPropagation()}>
        <div className="screenshot-toolbar-main-row">
          <div className="screenshot-toolbar-float">
            <button className={mode==='select'?'active':''} title="调整选区" onClick={()=>toolbarAction('select')}><Scan size={17}/><span>调整</span></button>
            <button title="重新框选" onClick={resetSelection}><RotateCcw size={17}/><span>重选</span></button>
            <button className={mode==='pen'?'active':''} title="画笔标注" disabled={!selection} onClick={()=>toolbarAction('pen')}><PencilLine size={17}/><span>画笔</span></button>
            <button className={mode==='arrow'?'active':''} title="箭头标注" disabled={!selection} onClick={()=>toolbarAction('arrow')}><ArrowUpRight size={17}/><span>箭头</span></button>
            <button className={mode==='rect'?'active':''} title="矩形标注" disabled={!selection} onClick={()=>toolbarAction('rect')}><Square size={17}/><span>矩形</span></button>
            <button className={mode==='text'?'active':''} title="文字标注" disabled={!selection} onClick={()=>toolbarAction('text')}><Type size={17}/><span>文字</span></button>
            <button title="清除标注" disabled={!selection||!annotations.length||!!screenshotActionBusy} onClick={()=>updateAnnotations([])}><Eraser size={17}/><span>清除</span></button>
            <button title="撤销标注" disabled={!annotationUndoRef.current.length||!!screenshotActionBusy} onClick={undoAnnotations}><Undo2 size={17}/><span>撤销</span></button>
            <button title="重做标注" disabled={!annotationRedoRef.current.length||!!screenshotActionBusy} onClick={redoAnnotations}><Redo2 size={17}/><span>重做</span></button>
            <button className="save" title="保存到本地" disabled={!selection||!!screenshotActionBusy} onClick={saveShot}>{screenshotActionBusy==='save'?<LoaderCircle className="spinning" size={17}/>:<Save size={17}/>}<span>保存</span></button>
            <button title="直接复制" disabled={!selection||!!screenshotActionBusy} onClick={copyShot}>{screenshotActionBusy==='copy'?<LoaderCircle className="spinning" size={17}/>:<ClipboardCopy size={17}/>}<span>复制</span></button>
            <button className="cancel" type="button" title="取消截图" disabled={!!screenshotActionBusy} onPointerDown={handleCancelScreenshot}><X size={18}/><span>取消</span></button>
          </div>
          <button className="screenshot-quick-submit" type="button" title="带入当前框选截图并打开 AI 一键提单" aria-label="一键提单" disabled={monitorBusy||!!screenshotActionBusy} onClick={()=>void requestScreenshotAiSubmission()}>{screenshotActionBusy==='submit'?<LoaderCircle className="spinning" size={16}/>:<Sparkles size={16}/>}<span>一键提单</span></button>
        </div>
        {annotationMode&&<div className="screenshot-annotation-subtoolbar">
          <div className="screenshot-color-palette" aria-label="标注颜色">{annotationColors.map(color=><button key={color} type="button" className={ink===color?'selected':''} title={color} aria-label={`选择颜色 ${color}`} style={{'--swatch':color} as React.CSSProperties} onClick={()=>setInk(color)} />)}</div>
          {mode==='text'
            ? <label className="screenshot-width-control"><span>字号</span><input type="range" min="12" max="96" step="1" value={textFontSize} style={rangeProgressStyle(textFontSize,12,96)} onChange={e=>setTextFontSize(Number(e.target.value))}/><output>{textFontSize}px</output></label>
            : <label className="screenshot-width-control"><span>粗细</span><input type="range" min="1" max="12" step="1" value={strokeWidth} style={rangeProgressStyle(strokeWidth,1,12)} onChange={e=>setStrokeWidth(Number(e.target.value))}/><output>{strokeWidth}</output></label>}
        </div>}
      </div>}
      {textEditorView&&<textarea ref={textEditorRef} rows={1} wrap="soft" className="screenshot-inline-text" value={textInput} onChange={e=>{textInputRef.current=e.target.value;setTextInput(e.target.value)}} onCompositionEnd={e=>{textInputRef.current=e.currentTarget.value;setTextInput(e.currentTarget.value)}} onKeyDown={e=>{if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();commitTextAnnotation()}else if(e.key==='Escape'){e.preventDefault();textInputRef.current='';setTextEditorPoint(null);setTextInput('')}}} onPointerDown={e=>e.stopPropagation()} style={{left:textEditorView.left,top:textEditorView.top,width:textEditorWidth,fontSize:textEditorFontSize,color:ink}} />}
      {toast&&<div className={`screenshot-toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    </div>}
    {!dialogMode&&<div className={`app-shell theme-${activeTheme}${clipboardPopup ? ' clipboard-popup' : ''}${windowFullscreen&&!clipboardPopup ? ' window-fullscreen' : ''}${config.separate_screen_mode&&!clipboardPopup ? ' separate-screen-mode' : ''}${windowLayoutTransition ? ' window-layout-transition' : ''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
    <header className="topbar native-drag-region"><div className="brand-mark"><img src="./DeskFlow.ico" alt="" aria-hidden="true"/></div><div className="brand-copy"><b>DeskFlow</b><span>桌面效率工具箱</span></div><div className="drag-hint"> 轻量 · 快捷 </div>{zentaoConnection.visible&&<div className={`zentao-account-status ${zentaoConnection.status}`} title={zentaoConnection.message} aria-live="polite"><span className="zentao-account-name">{zentaoConnection.username}</span><span className="zentao-account-state"><i/>{zentaoConnection.status==='online'?'在线':zentaoConnection.status==='reconnecting'?'重连中':'已过期'}</span></div>}{zentaoConnection.visible&&zentaoConnection.status==='online'&&<button className={`topbar-submission-records${submissionRecordsOpen?' active':''}`} type="button" title="查看所有提单记录" aria-label="提单记录" onClick={()=>setSubmissionRecordsOpen(open=>!open)}>提单记录</button>}<div className="window-actions"><button className="icon-btn" type="button" title="最小化" aria-label="最小化" onClick={()=>void call('minimize_window')}><Minus size={17}/></button><button className="icon-btn" type="button" title={windowFullscreen?'退出全屏':'全屏'} aria-label={windowFullscreen?'退出全屏':'全屏'} onClick={()=>void toggleWindowFullscreen()}>{windowFullscreen?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button><button className="icon-btn window-close" type="button" title="关闭" aria-label="关闭" onClick={()=>void call('close_window')}><X size={17}/></button></div></header>
    {zentaoConnection.visible&&zentaoConnection.status==='online'&&submissionRecordsOpen&&createPortal(<div className={`device-log-dialog-backdrop themed-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setSubmissionRecordsOpen(false)}}>
      <section className="device-log-record-panel device-log-record-dialog submission-records-dialog" role="dialog" aria-modal="true" aria-labelledby="submission-records-dialog-title" onMouseDown={event=>event.stopPropagation()}>
        <div className="device-log-record-heading submission-records-heading">
          <span><FileText size={17}/><b id="submission-records-dialog-title">提单记录</b><small>所有已发起的 AI 分析和禅道提单 · {submissionHistory.length} 条</small></span>
          <button type="button" className="device-log-close" title="关闭提单记录" aria-label="关闭提单记录" onClick={()=>setSubmissionRecordsOpen(false)}><X size={16}/></button>
        </div>
        <div className="device-log-record-list submission-records-list">
          {!submissionHistory.length&&<div className="submission-records-empty"><b>还没有提单记录</b><span>完成一次 AI 一键提单后，记录会显示在这里。</span></div>}
          {submissionHistory.map(task=>{
            const response=task.response
            const canOpen=response.echo!==false
            const source=task.sessionPath?'设备提单':'截图提单'
            const title=response.analysis?.title||task.feature||'AI 一键提单'
            const time=response.receivedAt||response.startedAt||new Date(task.updatedAt).toLocaleString('zh-CN',{hour12:false})
            const outcome=response.outcome?.action==='create_bug'?`BUG #${response.outcome.bugId}`:submissionStatusLabel(response)
            const bugOutcome=response.outcome?.action==='create_bug'?response.outcome:null
            const open=()=>{if(!canOpen)return;submissionRecordsRestoreRef.current=true;setSubmissionRecordsOpen(false);void openSubmissionFeedback(response.submissionId,response.analysis_endpoint)}
            return <article className={`submission-record-item${canOpen?' clickable':''}`} key={response.submissionId||task.operationId} role={canOpen?'button':undefined} tabIndex={canOpen?0:-1} onClick={open} onKeyDown={event=>{if(canOpen&&(event.key==='Enter'||event.key===' ')){event.preventDefault();open()}}}>
              <div className="submission-record-copy"><div><b>{title}</b><em>{source}</em><em className={`status-${response.status}`}>{outcome}</em></div><p>{response.analysis?.summary||response.message||'等待分析服务处理'}</p><small>{time} · {response.submissionId}</small></div>
              {bugOutcome&&<button type="button" className="submission-record-link" title="打开禅道 Bug" onClick={event=>{event.stopPropagation();void call('open_url',bugOutcome.bugUrl)}}><ArrowUpRight size={14}/></button>}
            </article>
          })}
        </div>
      </section>
    </div>, document.body)}
    <div className="body">
      <aside className="sidebar">
        <nav className="settings-nav-list sidebar-primary-nav" aria-label="主功能">
          <button className={`nav settings-nav-item${tab==='device'?' active':''}`} onClick={()=>{setClipboardPopup(false);setTab('device')}}><Smartphone size={16}/><span>手机工具</span></button>
          <button className={`nav settings-nav-item${tab==='devicemesh'?' active':''}`} onClick={()=>{setClipboardPopup(false);setTab('devicemesh')}}><Network size={16}/><span>DeviceMesh</span></button>
          <button className={`nav settings-nav-item${tab==='settings'?' active':''}`} onClick={openSettings}><Settings2 size={16}/><span>设置</span></button>
        </nav>
      </aside>
      <main className="main">
        {tab==='clipboard'&&<section className="view clipboard-view">
          <div className="clipboard-heading"><div><div className="eyebrow">CLIPBOARD SPACE</div><h1>剪贴板</h1><p className="subheading">最近复制的文本与图片</p></div><div className="clipboard-summary"><span>{filteredClips.length} 条记录</span><button className="bare-btn" title="清空历史" onClick={()=>setClipboardClearDialog(true)}><Trash2 size={16}/></button></div></div>
          <div className="searchbox clipboard-search"><Search size={18}/><input ref={clipSearchRef} value={clipQuery} onChange={e=>{const value=e.target.value;setClipQuery(value);clipQueryRef.current=value;scheduleClipSearch(value)}} placeholder="搜索文本或图片尺寸…"/><button className="clipboard-search-clear" type="button" title="清空搜索" aria-label="清空搜索" disabled={!clipQuery} onClick={()=>{setClipQuery('');clipQueryRef.current='';void refreshClips('')}}><X size={16}/></button></div>
          <div className="clipboard-list-head"><span>最近复制</span><span className="muted">点击记录即可复制</span></div>
          <div ref={clipGridRef} className="clip-grid" onWheel={handleClipWheel}>
            {filteredClips.map(c => c.type === 'image' ? (
              <div className="clip-card image-clip" key={c.id} role="button" tabIndex={0}
                onClick={async () => { const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') }}
                onKeyDown={async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') } }}>
                <div className="clip-card-meta image-clip-category"><span><small className="clip-category">图片</small></span></div>
                <div className="clip-preview">{(c.image_url || c.image_data) ? <img src={c.image_url || c.image_data} loading="lazy" decoding="async" alt="剪贴板图片"/> : <ImageIcon size={25}/>}</div>
                <div className="clip-card-meta image-clip-description"><span><small className="clip-description image-resolution">{c.width} × {c.height}</small><small className="clip-description image-time">{c.time}</small></span></div>
                <button className="clip-copy-float" type="button" title="复制图片" aria-label="复制图片" onClick={async e => { e.stopPropagation(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') }}><Copy size={14}/></button>
              </div>
            ) : (
              <div className="clip-card text-clip" key={c.id} role="button" tabIndex={0}
                onClick={async () => { const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') }}
                onKeyDown={async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') } }}>
                <div className="clip-card-meta"><span><small className="clip-category">文本</small><b>{c.text || '空文本'}</b><small className="clip-description">{c.time}</small></span></div>
                <button className="clip-copy-float" type="button" title="复制文本" aria-label="复制文本" onClick={async e => { e.stopPropagation(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') }}><Copy size={14}/></button>
              </div>
            ))}
          </div>
          {!filteredClips.length&&<div className="empty"><Clipboard size={28}/><b>还没有匹配的记录</b><span>复制文本或图片后，它会出现在这里。</span></div>}
        </section>}
        {tab==='screenshot'&&<section className="view screenshot-view"><div className="eyebrow">CAPTURE STUDIO</div><h1>截图</h1><p className="subheading">使用快捷键或按钮进入全屏截图模式。</p><button className="primary" onClick={takeShot}><Camera size={16}/>立即截图</button></section>}
        {tab==='devicemesh'&&<section className="view devicemesh-page" aria-label="DeviceMesh"/>}
        {tab==='device'&&<section className="view device-tools-page">
          <div className={`device-workspace${selectedDevice?'':' no-device'}${config.separate_screen_mode?' separate-screen':''}`}>
            {!config.separate_screen_mode&&selectedDevice&&<section className="device-screen-panel">
              <div className="device-screen-native">
                <button className="device-screen-power" type="button" title="切换手机屏幕电源" aria-label="切换手机屏幕电源" disabled={screenPowerBusy||!deviceReady} style={screenViewportFrame?{top:screenViewportFrame.y+7,left:screenViewportFrame.x+7}:undefined} onClick={()=>void toggleDeviceScreenPower()}>{screenPowerBusy?<LoaderCircle className="spinning" size={14}/>:<Power size={14}/>}</button>
                <div className={`device-screen-status${screenMirror.ready&&screenRevealState!=='waiting'?' ready':screenMirror.error?' error':''}`} style={screenViewportFrame?{top:screenViewportFrame.y+9,right:screenViewportFrame.x+7}:undefined}>
                  <span>{screenMirror.ready&&screenRevealState!=='waiting'?'在线':screenMirror.error?'离线':'连接中'}</span>
                </div>
                <div className={`device-screen-viewport screen-${screenRevealState}`}>
                  <canvas ref={screenCanvasRef} className={`device-screen-canvas screen-${screenRevealState}`} tabIndex={0} aria-label="手机实时屏幕，可点击、滑动和输入"
                    onPointerDown={handleScreenPointerDown} onPointerMove={handleScreenPointerMove}
                    onPointerUp={event=>finishScreenPointer(event)} onPointerCancel={event=>finishScreenPointer(event,true)}
                    onFocus={()=>screenKeyboardRef.current?.focus({preventScroll:true})}
                    onAnimationEnd={event=>{if(event.animationName==='device-screen-reveal'){window.clearTimeout(screenRevealTimerRef.current);screenRevealTimerRef.current=0;setScreenRevealState('revealed')}}}
                    onContextMenu={event=>event.preventDefault()}/>
                  <textarea ref={screenKeyboardRef} className="device-screen-keyboard" aria-label="手机键盘输入"
                    autoCapitalize="off" autoCorrect="off" spellCheck={false}
                    onInput={handleScreenTextInput} onKeyDown={handleScreenKeyDown}/>
                  {(screenRevealState==='waiting'||!!screenMirror.error)&&<div className={`device-screen-placeholder${screenMirror.error?' error':''}`}>
                    {screenMirror.error?<Monitor size={28}/>:<RefreshCw size={25} className="spinning"/>}
                    <b>{!selectedDevice?'等待设备连接':screenMirror.error?'实时画面连接失败':'正在连接手机画面'}</b>
                    <span title={screenMirrorMessage}>{!selectedDevice?'连接 Android 设备后将自动显示实时画面':screenMirrorMessage||'请保持手机解锁并允许 USB 调试'}</span>
                  </div>}
                </div>
              </div>
            </section>}
            <div className="device-details-column">
              <div className="device-selector-bar">
                <div className="device-selector-identity">
                  <span className="device-selector-icon"><Smartphone size={18}/><i className={`device-state-dot ${deviceReady?'online':'offline'}`}/></span>
                  <div>
                    <span>当前设备 · {androidDevices.length ? `${androidDevices.length} 台设备` : '未检测到设备'}</span>
                    <b>{selectedDevice ? ([selectedDevice.manufacturer,selectedDevice.model].filter(Boolean).join(' ')||selectedDevice.serial) : '等待设备连接'}</b>
                  </div>
                </div>
                <div ref={deviceSelectRef} className={`device-select${deviceMenuOpen?' open':''}`}>
                  <button type="button" className="device-select-trigger" disabled={deviceLoading||!androidDevices.length||monitorBusy} aria-label="选择 Android 设备" aria-haspopup="listbox" aria-expanded={deviceMenuOpen} onClick={()=>setDeviceMenuOpen(open=>!open)}><span>{selectedDevice ? `${selectedDevice.model||selectedDevice.serial} · ${selectedDevice.state==='device'?'已连接':selectedDevice.state}` : '暂无设备'}</span><ChevronDown size={15}/></button>
                  {deviceMenuOpen&&<div className="device-select-menu" role="listbox" aria-label="Android 设备列表">{androidDevices.map(device=><button type="button" role="option" aria-selected={device.serial===selectedDeviceSerial} className={device.serial===selectedDeviceSerial?'selected':''} key={device.serial} onClick={()=>{setDeviceMenuOpen(false);selectedDeviceSerialRef.current=device.serial;setSelectedDeviceSerial(device.serial);void refreshAndroidDevices(true)}}><span><b>{device.model||device.serial}</b><small>{device.serial}</small></span>{device.serial===selectedDeviceSerial?<Check size={15}/>:<i className={device.state==='device'?'online':''}/>}</button>)}</div>}
                </div>
                <button className="icon-btn device-refresh" type="button" title="刷新设备" aria-label="刷新设备" disabled={deviceLoading} onClick={()=>void refreshAndroidDevices()}><RefreshCw size={16} className={deviceLoading?'spinning':''}/></button>
              </div>
              {deviceError&&<div className="device-alert"><Terminal size={17}/><span>{deviceError}</span></div>}
              {!deviceError&&!selectedDevice&&<div className="device-empty"><Smartphone size={30}/><b>未发现 Android 设备</b><span>连接手机并开启 USB 调试后刷新</span></div>}
            {selectedDevice&&<>
            <div className="device-action-grid">
              <section className={`device-action-panel device-monitor-panel${monitorState.active?' active':''}`}>
                <div className="device-action-compact">
                  <div className="device-action-label"><span><Radio size={18}/></span><div className="device-action-copy"><b>手机监听</b><small>{monitorState.active?`常驻抓取 ${formatElapsed(monitorState.duration_seconds)}`:'设备连接后自动开始常驻抓取'}</small></div></div>
                  <button className="primary" type="button" aria-busy={monitorBusy} disabled={monitorBusy||deviceTaskBusy!==null||!monitorState.active} onClick={requestPhoneMonitorSubmission}>{monitorBusy?<><LoaderCircle className="spinning" size={15}/>处理中</>:<><Sparkles size={15}/>AI 一键提单</>}</button>
                </div>
              </section>
              <section className="device-operation-panel" aria-label="操作记录">
                <div className="device-operation-heading">
                  <span><HistoryIcon size={15}/><b>操作记录</b></span>
                  <div className="device-operation-heading-actions">
                    <button className="device-operation-log-button" type="button" onClick={()=>void openDeviceLogRecords()}><FileText size={14}/>日志记录</button>
                    <span className="device-operation-clear-slot">
                      <small>{deviceOperations.length}条</small>
                      <button className="device-operation-clear-button" type="button" title="清空操作记录" aria-label="清空操作记录" disabled={!deviceOperations.length} onClick={()=>{setDeviceOperations([]);showToast('操作记录已清空')}}><Trash2 size={14}/></button>
                    </span>
                  </div>
                </div>
                <div className="device-operation-list" role="log" aria-live="polite">
                  {deviceOperations.length ? deviceOperations.map((item,index)=>{
                    const hasFeedback = !!item.submissionId
                    const feedbackProps = hasFeedback ? {
                      role:'button',tabIndex:0,'aria-label':`${item.feature}，${item.message}，查看禅道回显`,
                      onClick:()=>void openSubmissionFeedback(item.submissionId!,item.analysisEndpoint),
                      onKeyDown:(event:ReactKeyboardEvent<HTMLDivElement>)=>{
                        if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){
                          event.preventDefault()
                          void openSubmissionFeedback(item.submissionId!,item.analysisEndpoint)
                        }
                      },
                    } : {}
                    return index===0
                    ? <div className={`device-operation-item device-operation-latest ${item.status}${hasFeedback?' has-submission-feedback':''}`} key={item.id} title={hasFeedback?'点击查看禅道回显':undefined} {...feedbackProps}>
                        <i className="device-operation-latest-status" aria-hidden="true"/>
                        <div className="device-operation-latest-copy">
                          <span className="device-operation-latest-head"><span><b>{item.feature}</b><em>最近任务</em><em className={`operation-state ${item.status}`}>{deviceOperationStatusLabel(item.status)}</em></span><time>{item.time}</time></span>
                          <p>{item.message}</p>
                          {item.url?<button type="button" className="device-operation-link" title={item.url} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}>{item.linkLabel||item.url}<ArrowUpRight size={12}/></button>:item.path&&<small title={item.path}>位置：{item.path}</small>}
                        </div>
                      </div>
                    : <div className={`device-operation-item device-operation-history ${item.status}${hasFeedback?' has-submission-feedback':''}`} key={item.id} aria-label={`${item.feature}，${item.message}，${item.time}`} title={hasFeedback?`${item.message} · 点击查看禅道回显`:item.message} {...feedbackProps}>
                        <i aria-hidden="true"/>
                        <div className="device-operation-history-copy"><b>{item.feature}</b><em>{item.message}</em></div>
                        <span className="device-operation-history-tail">{item.url&&<button type="button" title={item.linkLabel||item.url} aria-label={item.linkLabel||'打开相关链接'} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}><ArrowUpRight size={12}/></button>}<time>{item.time}</time></span>
                      </div>
                  }) : <div className="device-operation-empty">操作功能后，结果会显示在这里</div>}
                </div>
              </section>
            </div>
            </>}
            </div>
          </div>
        </section>}
        {tab==='settings'&&<section className={`view settings-page settings-section-${settingsSection}`}>
          <div className="eyebrow">设置</div>
          <nav className="settings-category-tabs" aria-label="设置分类">
            <button type="button" className={settingsSection==='appearance'?'active':''} onClick={()=>setSettingsSection('appearance')}><Moon size={15}/><span>外观与字体</span></button>
            <button type="button" className={settingsSection==='hotkeys'?'active':''} onClick={()=>setSettingsSection('hotkeys')}><Command size={15}/><span>快捷与截图</span></button>
            <button type="button" className={settingsSection==='zentao'?'active':''} onClick={()=>setSettingsSection('zentao')}><Sparkles size={15}/><span>提单配置</span></button>
            <button type="button" className={settingsSection==='system'?'active':''} onClick={()=>setSettingsSection('system')}><Settings2 size={15}/><span>系统设置</span></button>
          </nav>
          {settingsSection==='appearance'&&config.debug_version_editable&&<section className="settings-group separate-screen-setting-group"><label className="setting-row"><div><b>分离模式</b><span>主页面隐藏实时屏幕，并为当前设备单独打开 scrcpy</span></div><input type="checkbox" checked={!!config.separate_screen_mode} disabled={separateScreenBusy} onChange={event=>void changeSeparateScreenMode(event.target.checked)}/></label></section>}
          <div className={`settings-layout settings-section-${settingsSection}`}>
            <section className="settings-group"><div className="settings-category"><Moon size={16}/><div><b>外观</b><span>{config.debug_version_editable?'主题、主题色、透明度与历史栏布局':'主题与主题色'}</span></div></div><label className="setting-row"><div><b>主题</b><span>切换后立即应用</span></div><div className="theme-switch" role="group" aria-label="主题"><button type="button" className={config.theme==='dark'?'theme-option active':'theme-option'} onClick={()=>void changeTheme('dark')}><Moon size={14}/>暗色</button><button type="button" className={config.theme==='light'?'theme-option active':'theme-option'} onClick={()=>void changeTheme('light')}><Sun size={14}/>亮色</button></div></label><div className="setting-row"><div><b>主题色</b><span>{activeThemeAccent.name} · {activeThemeAccent.color}</span></div><div className="theme-accent-picker" role="radiogroup" aria-label="主题色">{themeAccents.map(item=><button type="button" role="radio" aria-checked={activeThemeAccent.color===item.color} className={activeThemeAccent.color===item.color?'active':''} key={item.color} title={`${item.name} ${item.color}`} aria-label={`${item.name} ${item.color}`} style={{'--theme-accent-swatch':item.color} as React.CSSProperties} onClick={()=>saveConfig({theme_accent:item.color})}><span aria-hidden="true"/></button>)}</div></div>{config.debug_version_editable&&<><label className="setting-row"><div><b>毛玻璃透明度</b><span>调整毛玻璃前景面板的着色强度</span></div><div className="range-control"><input type="range" min="0" max="100" step="1" value={Math.round((config.window_opacity ?? 0) * 100)} style={rangeProgressStyle(Math.round((config.window_opacity??0)*100),0,100)} onChange={e=>saveConfig({window_opacity:Number(e.target.value)/100})}/><output>{Math.round((config.window_opacity ?? 0) * 100)}%</output></div></label><label className="setting-row"><div><b>剪贴板历史栏宽度</b><span>调整快捷弹出页的显示宽度</span></div><div className="range-control"><input type="range" min="60" max="100" step="1" value={clampPanelPercent(config.clipboard_history_width)} style={rangeProgressStyle(clampPanelPercent(config.clipboard_history_width),60,100)} onChange={e=>updatePanelPercent('clipboard_history_width',Number(e.target.value))}/><output>{clampPanelPercent(config.clipboard_history_width)}%</output></div></label><label className="setting-row"><div><b>截图历史栏高度</b><span>调整截图标注时历史栏的屏幕高度</span></div><div className="range-control"><input type="range" min="60" max="100" step="1" value={clampPanelPercent(config.screenshot_history_height)} style={rangeProgressStyle(clampPanelPercent(config.screenshot_history_height),60,100)} onChange={e=>updatePanelPercent('screenshot_history_height',Number(e.target.value))}/><output>{clampPanelPercent(config.screenshot_history_height)}%</output></div></label></>}</section>
            <section className="settings-group font-settings-group"><div className="settings-category"><Type size={16}/><div><b>字体</b><span>统一应用内文字层级，修改后立即生效</span></div></div><div className="setting-row font-setting-row"><div><b>应用标题</b><span>品牌名称与应用标识</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_app_title_size} onChange={e=>updateFontSetting('font_app_title_size',Math.max(8,Math.min(48,Number(e.target.value)||14)))}/><label><input type="checkbox" checked={!!config.font_app_title_bold} onChange={e=>updateFontSetting('font_app_title_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>功能标题</b><span>页面和功能区标题</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_feature_title_size} onChange={e=>updateFontSetting('font_feature_title_size',Math.max(8,Math.min(48,Number(e.target.value)||25)))}/><label><input type="checkbox" checked={!!config.font_feature_title_bold} onChange={e=>updateFontSetting('font_feature_title_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>功能正文</b><span>按钮、记录和设置项文字</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_feature_body_size} onChange={e=>updateFontSetting('font_feature_body_size',Math.max(8,Math.min(48,Number(e.target.value)||12)))}/><label><input type="checkbox" checked={!!config.font_feature_body_bold} onChange={e=>updateFontSetting('font_feature_body_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>描述文本</b><span>辅助说明、状态和提示信息</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_description_size} onChange={e=>updateFontSetting('font_description_size',Math.max(8,Math.min(48,Number(e.target.value)||10)))}/><label><input type="checkbox" checked={!!config.font_description_bold} onChange={e=>updateFontSetting('font_description_bold',e.target.checked)}/><span>加粗</span></label></div></div></section>
            <section className="settings-group"><div className="settings-category"><Command size={16}/><div><b>快捷键</b><span>点击输入区后按下组合键，再确认或取消</span></div></div>{hotkeyField('hotkey','打开前台','显示主窗口并置于前台')}{hotkeyField('ai_submission_hotkey','AI 一键提单','打开手机工具并进入提单流程')}{hotkeyField('screenshot_hotkey','区域截图','启动全屏截图工具')}{hotkeyField('clipboard_hotkey','剪贴板历史','打开剪贴板弹出页')}</section>
            <section className="settings-group"><div className="settings-category"><Camera size={16}/><div><b>截图</b><span>截图文件的保存位置</span></div></div><div className="setting-row screenshot-path-row"><div><b>保存路径</b><span>保存按钮会直接写入此文件夹</span></div><div className="screenshot-path-control"><input className="text-field path-field" readOnly value={config.screenshot_output_dir} placeholder="请选择截图保存文件夹"/><button type="button" className="tool screenshot-path-button" onClick={()=>void chooseScreenshotOutputDir()}><FolderOpen size={15}/>选择文件夹</button></div></div></section>
            <section className={`settings-group zentao-settings-group${zentaoConfigExpanded?'':' is-collapsed'}`}><div className="settings-category zentao-category-toggle" role="button" tabIndex={0} title={zentaoConfigExpanded?'收起禅道配置':'展开禅道配置'} aria-label={zentaoConfigExpanded?'收起禅道配置':'展开禅道配置'} aria-expanded={zentaoConfigExpanded} aria-controls="zentao-config-form" onClick={()=>setZentaoConfigExpanded(value=>!value)} onKeyDown={event=>{if(event.key!=='Enter'&&event.key!==' ')return;event.preventDefault();setZentaoConfigExpanded(value=>!value)}}><Globe2 className="settings-feature-icon" size={16}/><div><b>禅道配置</b><span>{!zentaoConfigExpanded&&zentaoConnection.status==='online'?`已连接${zentaoConnection.username?` · ${zentaoConnection.username}`:''}`:'连接地址、登录凭据与会话'}</span></div>{zentaoLoading&&<LoaderCircle className="spinning zentao-loading" size={16}/>}<span className="zentao-collapse-indicator" aria-hidden="true">{zentaoConfigExpanded?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span></div>{zentaoConfigExpanded&&<form id="zentao-config-form" className="zentao-form" onSubmit={e=>{e.preventDefault();void saveZentaoConfig()}}><label className="setting-row zentao-setting-row"><div><b>禅道地址</b><span>禅道站点根地址</span></div><input className="text-field zentao-input" type="url" required autoComplete="url" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.address} onChange={e=>updateZentaoConfig('address',e.target.value)} placeholder="https://zentao.example.com"/></label><label className="setting-row zentao-setting-row"><div><b>用户名</b><span>用于登录禅道的账号</span></div><input className="text-field zentao-input" type="text" required autoComplete="username" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.username} onChange={e=>updateZentaoConfig('username',e.target.value)}/></label><label className="setting-row zentao-setting-row"><div><b>密码</b><span>使用 Windows 当前用户密钥加密保存</span></div><div className="zentao-password-control"><input className="text-field zentao-input" type={zentaoPasswordVisible?'text':'password'} required autoComplete="current-password" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.password} onChange={e=>updateZentaoConfig('password',e.target.value)}/><button type="button" className="zentao-password-toggle" title={zentaoPasswordVisible?'隐藏密码':'显示密码'} aria-label={zentaoPasswordVisible?'隐藏密码':'显示密码'} disabled={zentaoLoading||!!zentaoBusy} onClick={()=>setZentaoPasswordVisible(value=>!value)}>{zentaoPasswordVisible?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label><div className="zentao-config-footer"><div className={`zentao-status${zentaoStatus?` ${zentaoStatus.kind}`:''}`} role="status" aria-live="polite">{zentaoStatus?.message||(zentaoConfig.address?'已读取本地配置':'尚未配置')}</div><div className="zentao-actions"><button type="button" className="tool" disabled={zentaoLoading||!!zentaoBusy} onClick={()=>void validateZentaoConfig()}>{zentaoBusy==='validate'?<LoaderCircle className="spinning" size={15}/>:<ShieldCheck size={15}/>}验证连接</button><button type="submit" className="primary" disabled={zentaoLoading||!!zentaoBusy}>{zentaoBusy==='save'?<LoaderCircle className="spinning" size={15}/>:<Save size={15}/>}保存配置</button></div></div></form>}</section>
            <section className="settings-group recording-attachment-settings-group"><div className="setting-row"><div><b className="setting-title-with-icon"><Video className="settings-feature-icon" size={16}/>录屏范围</b></div><div className="theme-switch" role="group" aria-label="录屏保留范围">{submissionRecordingRadiusOptions.map(seconds=><button type="button" key={seconds} className={normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds)===seconds?'theme-option active':'theme-option'} onClick={()=>void saveConfig({submission_recording_radius_seconds:seconds})}>{seconds} 秒</button>)}</div></div></section>
            <section className="settings-group submission-echo-settings-group">
              <label className="setting-row"><div><b className="setting-title-with-icon"><Eye className="settings-feature-icon" size={16}/>提单回显</b></div><input type="checkbox" role="switch" aria-label="提单回显" checked={config.submission_echo!==false} disabled={submissionEchoBusy} onChange={event=>void changeSubmissionEcho(event.target.checked)}/></label>
            </section>
            <section className="settings-group ai-template-settings-group">
              <div className="settings-category"><Sparkles className="settings-feature-icon" size={16}/><div><b>提示词模板</b><span>管理 AI 一键提单使用的系统提示词</span></div></div>
              <div className="ai-template-manager">
                <div className="ai-template-list-panel">
                  <div className="ai-template-list-heading"><span>模板列表</span><button type="button" title="新增提示词模板" aria-label="新增提示词模板" disabled={aiTemplateBusy||aiPromptTemplates.length>=20} onClick={()=>void addAiPromptTemplate()}><Plus size={15}/></button></div>
                  <div className="ai-template-list">{aiPromptTemplates.map(template=><button type="button" key={template.id} className={template.id===aiTemplateEditorId?'active':''} onClick={()=>selectAiTemplateEditor(template)}><Sparkles size={14}/><span>{template.name}</span></button>)}</div>
                </div>
                <div className="ai-template-editor">
                  <label><span>模板名称</span><input type="text" maxLength={80} disabled={aiTemplateBusy} value={aiTemplateDraftName} onChange={event=>setAiTemplateDraftName(event.target.value)}/></label>
                  <label><span>系统提示词</span><textarea maxLength={12000} disabled={aiTemplateBusy} value={aiTemplateDraftPrompt} onChange={event=>setAiTemplateDraftPrompt(event.target.value)} rows={10}/></label>
                  <div className="ai-template-editor-footer"><span>至少保留一个模板，最多 20 个</span><div><button type="button" className="tool danger-action" title="删除提示词模板" disabled={aiTemplateBusy||aiPromptTemplates.length<=1} onClick={()=>void deleteAiPromptTemplate()}><Trash2 size={15}/><span>删除</span></button><button type="button" className="primary" title="保存提示词模板修改" disabled={aiTemplateBusy||!aiTemplateDraftName.trim()||!aiTemplateDraftPrompt.trim()} onClick={()=>void saveAiPromptTemplate()}>{aiTemplateBusy?<LoaderCircle className="spinning" size={15}/>:<Save size={15}/>}<span>保存修改</span></button></div></div>
                </div>
              </div>
            </section>
            <section className="settings-group"><div className="settings-category"><Clipboard size={16}/><div><b>启动与记录</b><span>{config.debug_version_editable?'后台运行、环境切换与历史容量':'后台运行与历史容量'}</span></div></div><label className="setting-row"><div><b>开机时启动</b><span>登录 Windows 后自动运行</span></div><input type="checkbox" checked={!!config.startup_enabled} onChange={async e=>{const r=await call('set_startup',e.target.checked);if(r?.ok){setConfig({...config,startup_enabled:e.target.checked});showToast(e.target.checked?'已启用开机启动':'已关闭开机启动')}else showToast(r?.message||'设置失败')}}/></label>{config.debug_version_editable&&<div className="setting-row analysis-endpoint-row"><div><b>环境切换</b><span>切换本地调试与线上服务</span></div><div className="analysis-endpoint-control"><div className="theme-switch" role="group" aria-label="运行环境"><button type="button" className={config.analysis_endpoint_effective_mode==='local'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({analysis_endpoint_mode:'local'})}>本地调试</button><button type="button" className={config.analysis_endpoint_effective_mode==='online'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({analysis_endpoint_mode:'online'})}>线上服务</button></div><code title={formatEndpointHost(config.analysis_endpoint)}>{formatEndpointHost(config.analysis_endpoint)}</code></div></div>}{config.debug_version_editable&&<div className="setting-row"><div><b>调试版本号</b><span>修改后用于验证应用更新的版本比较逻辑</span></div><div className="debug-version-control"><input className="text-field" type="text" maxLength={32} value={debugVersionDraft} onChange={event=>setDebugVersionDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')void saveDebugVersion()}}/><button type="button" className="primary" disabled={!debugVersionDraft.trim()||debugVersionDraft.trim()===config.current_version} onClick={()=>void saveDebugVersion()}><Check size={15}/>应用</button></div></div>}{config.debug_version_editable&&<div className="setting-row"><div><b>调试模式</b><span>关闭后隐藏调试配置</span></div><button type="button" className="tool" onClick={()=>void disableDebugMode()}><Power size={15}/>关闭调试模式</button></div>}<div className="setting-row"><div><b>环境检测</b><span>检测 ADB、scrcpy 与 FFmpeg</span></div><button type="button" className="tool environment-check-entry" onClick={openEnvironmentDialog}><PackageSearch size={15}/>检测环境</button></div>{config.debug_version_editable&&<label className="setting-row clipboard-history-limit-setting"><div><b>剪贴板历史上限</b><span>控制本地保留的最大数量</span></div><select value={config.clipboard_history_limit} onChange={e=>saveConfig({clipboard_history_limit:Number(e.target.value)})}><option value={50}>50 条</option><option value={100}>100 条</option><option value={200}>200 条</option><option value={500}>500 条</option></select></label>}<div className="setting-row device-cache-setting"><div><b>设备缓存</b><span>清空 Documents\DeskFlow\DeviceTools 中的日志、录屏及监听数据</span></div><button type="button" className="tool danger-action" onClick={()=>setCacheClearDialog(true)}><Trash2 size={15}/>清空缓存</button></div></section>
          </div>
          <div className="about-card"><button type="button" className="brand-mark about-debug-unlock" aria-label="DeskFlow" onClick={()=>{if(config.debug_version_editable)return;const now=Date.now();const clicks=[...debugUnlockClicksRef.current.filter(value=>now-value<3000),now];debugUnlockClicksRef.current=clicks;if(clicks.length<5)return;debugUnlockClicksRef.current=[];void call('enable_debug_mode').then(result=>{if(!result?.ok){showToast(result?.message||'无法开启调试模式');return}setConfig(previous=>({...previous,...result,debug_version_editable:true}));showToast('调试模式已开启')})}}><img src="./DeskFlow.ico" alt="" aria-hidden="true"/></button><div><b>DeskFlow</b><span className="about-version">版本：{config.current_version}</span></div><button type="button" className="about-update-button tool" title={updateState.status==='downloading'?`${updateState.progress}% · ${formatFileSize(updateState.bytes_received)} / ${formatFileSize(updateState.total_bytes)}`:updateState.message} disabled={updateState.status==='checking'||updateState.status==='downloading'||updateState.status==='applying'} onClick={()=>void runUpdateAction()}>{updateState.status==='checking'||updateState.status==='downloading'||updateState.status==='applying'?<LoaderCircle className="spinning" size={14}/>:<RefreshCw size={14}/>}<span>{updateState.status==='checking'?'检查中':'检查更新'}</span></button></div>
        </section>}
       </main>
       </div>
       <footer className="app-footer"><span><i className="status-dot"/> 后台服务可用</span><span className="app-footer-meta"><span className="app-footer-feedback"><button type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true">问题反馈</button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span></footer>
    </div>}
    <div className={`app-shell dialog-shell theme-${activeTheme}${dialogMode?' dialog-window':''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
    {logRecordsDialog&&createPortal(<div className={`device-log-dialog-backdrop themed-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!logRecordsBusy)setLogRecordsDialog(false)}}>
      <section className="device-log-record-panel device-log-record-dialog" role="dialog" aria-modal="true" aria-labelledby="device-log-dialog-title">
        <div className="device-log-record-heading">
          <label className="device-log-select-all" title="选择全部可操作记录"><input type="checkbox" aria-label="选择全部日志" checked={allLogRecordsSelected} disabled={!selectableLogRecords.length||!!logRecordsBusy} onChange={event=>toggleAllLogRecords(event.target.checked)}/><span aria-hidden="true"><Check size={11}/></span></label>
          <span><FileText size={17}/><b id="device-log-dialog-title">日志记录</b><small>{selectedDevice?.model||selectedDeviceSerial} · {deviceLogRecords.length} 条</small></span>
          <button type="button" className="device-log-delete" title="删除已选择的日志" aria-label="删除已选择的日志" disabled={!selectedLogRecordIds.length||!!logRecordsBusy} onClick={()=>void deleteSelectedLogRecords()}>{logRecordsBusy==='delete'?<LoaderCircle className="spinning" size={15}/>:<Trash2 size={15}/>}</button>
          <button type="button" className="device-log-close" title="关闭" aria-label="关闭日志记录" disabled={!!logRecordsBusy} onClick={()=>setLogRecordsDialog(false)}><X size={16}/></button>
        </div>
        <div className="device-log-record-list">
          {logRecordsLoading?<div className="device-operation-empty"><LoaderCircle className="spinning" size={18}/>正在读取日志记录</div>:deviceLogRecords.length?deviceLogRecords.map(record=>{
            const application = record.application&&record.application!=='all'
              ? androidLogApps.find(item=>item.package===record.application)?.name||record.application
              : '全部日志'
            const submissionTask = submissionTaskByRecordId[record.id]
            const submission = submissionTask?.response
            const bugOutcome = submission?.outcome?.action==='create_bug' ? submission.outcome : null
            const noTicketOutcome = submission?.outcome?.action==='notify_dingtalk' ? submission.outcome : null
            const awaitingConfirmation = !!submission&&requiresSubmissionConfirmation(submission)
            const recordTitle = record.kind==='monitor'?'手机监听':application
            return <div className={`device-log-record-item${record.active?' active':''}`} key={record.id}>
              <label className="device-log-record-check" title={record.active?'当前日志不可选择':'选择日志'}><input type="checkbox" aria-label={`选择${recordTitle}`} checked={selectedLogRecordIds.includes(record.id)} disabled={record.active||!!logRecordsBusy} onChange={event=>toggleLogRecord(record.id,event.target.checked)}/><span aria-hidden="true"><Check size={11}/></span></label>
              <div className="device-log-record-copy">
                <span>{noTicketOutcome?<button type="button" className="device-log-title-button" title="查看未提单原因" onClick={()=>setNoTicketDetail({recordId:record.id,title:recordTitle,startedAt:record.started_at,response:submission})}><span>{recordTitle}</span><ChevronRight size={12}/></button>:<b>{recordTitle}</b>}{record.active&&<em>进行中</em>}{submission&&<em className={`analysis-status ${submission.status}`}>{submissionStatusLabel(submission)}</em>}{record.has_video&&<Video size={13}/>}</span>
                <small title={record.path}>{record.started_at} · {formatElapsed(record.duration_seconds)} · {formatFileSize(record.size_bytes)}</small>
                {submission&&<small className={`device-log-analysis-result ${submission.status}`}>{bugOutcome?<button type="button" title={bugOutcome.bugUrl} onClick={()=>void call('open_url',bugOutcome.bugUrl)}>BUG #{bugOutcome.bugId} · {bugOutcome.title}<ArrowUpRight size={11}/></button>:awaitingConfirmation?<button type="button" title="查看分析结果并确认提单" onClick={()=>openSubmissionDecision(record,submission)}>查看分析结果并确认提单<ArrowUpRight size={11}/></button>:submission.outcome?.action==='notify_dingtalk'?submission.outcome.reason:submission.status==='failed'?(submission.failure?.message||submission.error||submission.message||'分析失败'):submission.status==='expired'?'禅道分析数据已过期，请重新发起提单':submission.status==='creating_bug'?'分析完成，正在创建禅道 BUG':submission.status==='analyzing'||submission.status==='reanalyzing'?'AI 正在分析日志':'等待分析服务处理'}</small>}
              </div>
              <button type="button" className="device-log-analyze" disabled={record.active||!!logRecordsBusy} onClick={()=>void analyzeDeviceLogRecord(record)}>{logRecordsBusy==='prepare'?<LoaderCircle className="spinning" size={13}/>:<Sparkles size={13}/>}<span>AI 一键提单</span></button>
            </div>
          }):<div className="device-operation-empty">当前设备还没有日志记录</div>}
        </div>
      </section>
    </div>, document.body)}
    {logRecordsDialog&&noTicketDetail&&noTicketDetail.response.outcome?.action==='notify_dingtalk'&&createPortal(<div className={`device-log-reason-backdrop themed-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setNoTicketDetail(null)}}>
      <section className="device-log-reason-dialog" role="dialog" aria-modal="true" aria-labelledby="device-log-reason-title">
        <header><div><span><Bug size={15}/>未自动提单</span><h2 id="device-log-reason-title">{noTicketDetail.title}</h2><small>{noTicketDetail.startedAt}</small></div><button type="button" className="device-log-close" title="关闭" aria-label="关闭未提单原因" onClick={()=>setNoTicketDetail(null)}><X size={16}/></button></header>
        <div className="device-log-reason-content"><span>接口返回原因</span><p>{noTicketDetail.response.outcome.reason||noTicketDetail.response.analysis?.routing?.reason||'接口未返回具体原因'}</p>{Array.isArray(noTicketDetail.response.outcome.steps)&&noTicketDetail.response.outcome.steps.length>0&&<div className="device-log-reason-steps"><span>识别到的操作步骤</span><ol>{noTicketDetail.response.outcome.steps.map((step,index)=><li key={`${noTicketDetail.recordId}-${index}`}>{step}</li>)}</ol></div>}</div>
        <footer><small title={noTicketDetail.response.submissionId}>{noTicketDetail.response.submissionId}</small><button type="button" className="primary" onClick={()=>setNoTicketDetail(null)}>知道了</button></footer>
      </section>
    </div>, document.body)}
    {submissionDecisionDialog&&createPortal(<div className={`submission-decision-backdrop themed-dialog-root theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!submissionDecisionBusy)closeSubmissionDecision()}}>
      <section className="submission-decision-dialog" role="dialog" aria-modal="true" aria-labelledby="submission-decision-title">
        <header><div><span><Sparkles size={15}/>缺陷标题</span><h2 id="submission-decision-title">{submissionDecisionDialog.response.analysis?.title||'接口未返回缺陷标题'}</h2></div><button type="button" className="device-log-close" title="关闭" aria-label="关闭分析结果" disabled={!!submissionDecisionBusy} onClick={closeSubmissionDecision}><X size={16}/></button></header>
        <div className="submission-decision-content">
          <div className="submission-decision-facts">
            <div className="submission-decision-field submission-decision-steps-field"><div className="submission-decision-field-title"><span>操作步骤</span><small>指派给：{submissionDecisionDialog.response.analysis?.assignedTo?.trim()||'未指派'}</small></div><textarea className="submission-decision-steps-input" value={submissionDecisionSteps.join('\n')} maxLength={2470} rows={7} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionSteps(event.target.value.replace(/\r/g,'').split('\n'))} placeholder="每行填写一项操作步骤" aria-label="操作步骤"/><small className="submission-decision-steps-hint">每项最多 300 个字符</small></div>
            <div className="submission-decision-field"><span>预期结果</span><textarea value={submissionDecisionExpectedResult} maxLength={800} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionExpectedResult(event.target.value)} placeholder="接口未返回预期结果" aria-label="预期结果"/></div>
            <div className="submission-decision-field submission-decision-edit-field"><span>实际结果</span><textarea value={submissionDecisionActualResult} maxLength={800} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionActualResult(event.target.value)} placeholder="接口未返回实际结果"/><small>{submissionDecisionActualResult.length}/800</small></div>
          </div>
          <div className="submission-decision-field submission-decision-remark"><span>补充说明（重新分析时必填）</span><textarea value={submissionDecisionRemark} maxLength={4000} rows={4} disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onChange={event=>setSubmissionDecisionRemark(event.target.value)} placeholder="补充复现条件、实际表现或优先级"/></div>
        </div>
        <footer><div>{requiresSubmissionConfirmation(submissionDecisionDialog.response)&&<button type="button" className="tool" disabled={!!submissionDecisionBusy} onClick={()=>void confirmSubmissionDecision('reanalyze')}>{submissionDecisionBusy==='reanalyze'?<LoaderCircle className="spinning" size={14}/>:<RotateCcw size={14}/>}重新分析</button>}{submissionDialogBug?<button type="button" className="primary" disabled={!!submissionDecisionBusy||!submissionDialogBug.bugUrl} title="打开禅道对应的缺陷单" onClick={()=>void call('open_url',submissionDialogBug.bugUrl)}><ArrowUpRight size={14}/>缺陷详情</button>:<button type="button" className="primary" disabled={!!submissionDecisionBusy||!requiresSubmissionConfirmation(submissionDecisionDialog.response)} onClick={()=>void confirmSubmissionDecision('create_bug')}>{submissionDecisionBusy==='create_bug'?<LoaderCircle className="spinning" size={14}/>:<Check size={14}/>}确认提单</button>}</div></footer>
      </section>
    </div>, document.body)}
    {(!dialogMode||dialogMode==='monitor-confirm'||dialogMode==='monitor-report')&&monitorDialog&&monitorSession&&<div className={`monitor-dialog-backdrop${dialogMode?' monitor-dialog-window-backdrop':''}`} role="presentation">
      <section className={`monitor-dialog${monitorDialog==='ai-report'?' monitor-dialog-report':''}${dialogMode?' monitor-dialog-window':''}`} role="dialog" aria-modal="true" aria-labelledby="monitor-dialog-title">
        {dialogMode&&<header className="monitor-window-titlebar dialog-drag-region" onMouseDown={event=>{if(event.button===0)beginDialogDrag()}}>
          <div><span>{monitorDialog==='confirm'?<Bug size={16}/>:<Sparkles size={16}/>}</span><b id="monitor-dialog-title">{monitorDialog==='confirm'?'本次监听是否发现 Bug？':monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</b></div>
          <button type="button" title="关闭窗口" aria-label="关闭窗口" disabled={!!monitorBusy} onMouseDown={event=>event.stopPropagation()} onClick={()=>void (monitorDialog==='confirm'?closeNativeDialog({action:'closed'}):cancelPhoneMonitorAiReport())}><X size={17}/></button>
        </header>}
        {monitorDialog==='confirm'?<>
          {!dialogMode&&<><div className="monitor-dialog-icon"><Bug size={22}/></div><div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">本次监听是否发现 Bug？</h2><p>选择“是”后保留当前数据并进入提单，选择“否”将继续当前采集。</p></div></>}
          <div className={dialogMode?'monitor-dialog-window-body':''}>
            <label className="monitor-cleanup-option"><input type="checkbox" checked={monitorDeleteUnusedLogs} disabled={monitorBusy} onChange={event=>setMonitorDeleteUnusedLogs(event.target.checked)}/><span>删除之前日志并重新录制</span></label>
            <div className="monitor-dialog-actions"><button type="button" className={monitorDeleteUnusedLogs?'tool danger-action':'tool'} disabled={monitorBusy} onClick={()=>void finishPhoneMonitorWithoutBug()}>否</button><button type="button" className="primary" disabled={monitorBusy} onClick={()=>void confirmPhoneMonitorBug()}>是</button></div>
          </div>
        </>:<>
          {!dialogMode&&<><div className="monitor-dialog-icon"><Sparkles size={22}/></div><div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">{monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</h2><p>{monitorPreparingReport?'正在停止录屏并整理提单数据，其他内容可以先填写。':monitorSession.screenshot_only?'当前框选截图已作为实际结果带入，可直接补充预期结果和说明。':'缺陷节点截图、实际结果和预期结果图片将与日志、录屏一并提交。'}</p></div></>}
          <div className="monitor-report-layout" style={{'--monitor-preview-width':`${monitorPreviewWidth}px`} as CSSProperties}>
            <div className={`monitor-preview-panel${monitorSession.screenshot_only?' screenshot-preview-panel':''}`}>
              {monitorSession.screenshot_only?<>
                <div className="monitor-preview-heading"><span><ImageIcon size={15}/>截图预览</span></div>
                <div className={`monitor-preview-stage screenshot-preview-stage${monitorScreenshotPreview&&!monitorBusy?' clickable':''}`}
                  role={monitorScreenshotPreview&&!monitorBusy?'button':undefined}
                  tabIndex={monitorScreenshotPreview&&!monitorBusy?0:undefined}
                  title={monitorScreenshotPreview&&!monitorBusy?'点击用系统图片查看器查看当前截图':undefined}
                  onClick={()=>{if(monitorScreenshotPreview&&!monitorBusy)void openSupplementalImagePreview(monitorScreenshotPreview)}}
                  onKeyDown={event=>{if(monitorScreenshotPreview&&!monitorBusy&&(event.key==='Enter'||event.key===' ')){event.preventDefault();void openSupplementalImagePreview(monitorScreenshotPreview)}}}>
                  {monitorScreenshotPreview?.preview_data?<img src={monitorScreenshotPreview.preview_data} alt="当前提单截图"/>:<div className="monitor-preview-empty"><ImageIcon size={25}/><span>截图预览不可用</span></div>}
                </div>
              </>:<>
                <div className="monitor-preview-heading"><span><Video size={15}/>录屏预览</span></div>
                <div className={`monitor-preview-stage${!monitorPreparingReport&&monitorPreviewSegment?' clickable':''}`} role={!monitorPreparingReport&&monitorPreviewSegment?'button':undefined} tabIndex={!monitorPreparingReport&&monitorPreviewSegment?0:undefined} title={!monitorPreparingReport&&monitorPreviewSegment?'点击用系统图片查看器查看当前帧':undefined} onClick={()=>{if(!monitorPreparingReport)void openMonitorFrameInViewer()}} onKeyDown={event=>{if(!monitorPreparingReport&&monitorPreviewSegment&&(event.key==='Enter'||event.key===' ')){event.preventDefault();void openMonitorFrameInViewer()}}}>
                  {monitorPreparingReport?<div className="monitor-preview-empty"><LoaderCircle className="spinning" size={25}/><span>正在停止录屏并整理预览</span></div>:monitorPreviewSegment?<>
                    {monitorPreviewMounted&&<video key={monitorPreviewSegment.url} ref={monitorPreviewRef} src={monitorPreviewSegment.url} crossOrigin="anonymous" muted playsInline preload="metadata" onLoadStart={monitorFrames.onLoadStart} onLoadedMetadata={event=>{updateMonitorPreviewWidth(event.currentTarget);monitorFrames.queueSeek(event.currentTarget)}} onSeeked={event=>monitorFrames.onSeeked(event.currentTarget)} onLoadedData={event=>{updateMonitorPreviewWidth(event.currentTarget);monitorFrames.queueSeek(event.currentTarget)}} onError={monitorFrames.onError}/>}
                    {monitorPreviewState!=='ready'&&monitorPreviewState!=='error'&&<div className="monitor-preview-overlay"><LoaderCircle className="spinning" size={20}/><span>{monitorPreviewMounted?'正在定位画面':'正在准备录屏预览'}</span></div>}
                    {monitorPreviewState==='error'&&<div className="monitor-preview-overlay error"><Video size={20}/><span>录屏预览加载失败</span></div>}
                  </>:<div className="monitor-preview-empty"><Video size={25}/><span>本次监听没有可用录屏</span></div>}
                </div>
              </>}
            </div>
            <div className="monitor-report-fields monitor-submission-fields monitor-ai-fields">
              <div className="monitor-form-field"><span>提示词模板</span><div ref={monitorTemplateSelectRef} className={`monitor-template-select${monitorTemplateMenuOpen?' open':''}`}>
                <button type="button" className="monitor-template-trigger" aria-haspopup="listbox" aria-expanded={monitorTemplateMenuOpen} aria-controls="monitor-template-menu" onClick={()=>setMonitorTemplateMenuOpen(open=>!open)} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setMonitorTemplateMenuOpen(true)}else if(event.key==='Escape'){event.preventDefault();setMonitorTemplateMenuOpen(false)}}}><span>{monitorAiTemplate?.name||'请选择提示词模板'}</span><ChevronDown size={15}/></button>
                {monitorTemplateMenuOpen&&<div id="monitor-template-menu" className="monitor-template-menu" role="listbox" aria-label="提示词模板">{aiPromptTemplates.map(template=><button type="button" role="option" aria-selected={template.id===monitorAiTemplate?.id} className={template.id===monitorAiTemplate?.id?'selected':''} key={template.id} onClick={()=>{setMonitorAiTemplateId(template.id);setMonitorSystemPromptDraft(template.prompt);monitorRestoredSystemPromptRef.current=null;rememberLastAiTemplate(template.id);setMonitorTemplateMenuOpen(false)}}><span>{template.name}</span>{template.id===monitorAiTemplate?.id&&<Check size={14}/>}</button>)}</div>}
              </div></div>
              <div className="monitor-form-field monitor-system-prompt-field"><div className="monitor-form-field-heading"><span>系统提示词</span><button type="button" className="monitor-prompt-save" disabled={monitorBusy||aiTemplateBusy||!monitorSystemPromptDraft.trim()||monitorSystemPromptDraft.trim()===(monitorAiTemplate?.prompt||'').trim()} onClick={()=>void saveMonitorSystemPrompt()}>{aiTemplateBusy?<LoaderCircle className="spinning" size={13}/>:<Save size={13}/>}<span>保存</span></button></div><textarea className="monitor-ai-prompt" value={monitorSystemPromptDraft} onChange={event=>setMonitorSystemPromptDraft(event.target.value)} maxLength={12000} rows={5}/></div>
              <div className="monitor-composer">
                <label className="monitor-composer-input"><span>补充说明</span><textarea className="monitor-ai-supplement" value={monitorAiSupplement} onChange={event=>setMonitorAiSupplement(event.target.value)} onPaste={event=>void pasteMonitorSupplementalImages(event)} maxLength={4000} rows={5} placeholder="试试说，优先级调整为P2"/></label>
                <div className="monitor-composer-media">
                  <div className="monitor-composer-image-group" role="group" aria-label="预期结果，可粘贴图片" tabIndex={monitorBusy?-1:0} onPaste={event=>void pasteMonitorSupplementalImages(event,'expected_screenshot')}>
                    <div className="monitor-composer-image-heading"><span>预期结果</span><small>{monitorExpectedImages.length} 张</small></div>
                    <div className="monitor-composer-attachments" aria-label={`预期结果图片，已添加 ${monitorExpectedImages.length} 张，全部图片最多 5 张`}>
                      {monitorExpectedImages.map(item=><div key={item.path} className="monitor-composer-image" title={`${item.name} · ${item.width} × ${item.height}`}><button type="button" className="monitor-composer-image-preview" aria-label={`预览 ${item.name}`} onClick={()=>void openSupplementalImagePreview(item)}>{item.preview_data?<img src={item.preview_data} alt={item.name}/>:<ImageIcon size={18}/>}</button><button type="button" className="monitor-supplemental-remove" title="移除图片" aria-label={`移除 ${item.name}`} disabled={monitorBusy} onClick={()=>setMonitorSupplementalImages(current=>current.filter(image=>image.path!==item.path))}><X size={11}/></button></div>)}
                      {monitorSupplementalImages.length<5&&<button type="button" className="monitor-composer-add" title="添加预期结果图片" aria-label="添加预期结果图片" disabled={monitorBusy||monitorImagePasting} onClick={()=>void chooseMonitorSupplementalImages('expected_screenshot')}>{monitorImagePasting?<LoaderCircle className="spinning" size={16}/>:<Plus size={17}/>}</button>}
                    </div>
                  </div>
                  <div className="monitor-composer-image-group" role="group" aria-label="实际结果，可粘贴图片" tabIndex={monitorBusy?-1:0} onPaste={event=>void pasteMonitorSupplementalImages(event,'defect_screenshot')}>
                    <div className="monitor-composer-image-heading"><span>实际结果</span><small>{monitorActualImages.length+(monitorPreviewSegment?1:0)} 张</small></div>
                    <div className="monitor-composer-attachments" aria-label={`实际结果图片，包含缺陷节点默认帧和 ${monitorActualImages.length} 张补充图片`}>
                      {currentMonitorDefectFrame?<div className="monitor-composer-image monitor-defect-frame" title={`缺陷节点 +${formatPreciseElapsed(currentMonitorDefectFrame.second)} · ${currentMonitorDefectFrame.width} × ${currentMonitorDefectFrame.height}`}><button type="button" className="monitor-composer-image-preview" aria-label="预览缺陷节点实际结果" onClick={()=>void openMonitorFrameInViewer()}><MonitorSnapshotCanvas snapshot={currentMonitorDefectFrame} thumbnail/></button></div>:monitorPreviewSegment?<div className="monitor-composer-image monitor-defect-frame pending" title={monitorFrames.snapshotError||"正在生成缺陷节点实际结果"}>{monitorFrames.snapshotError?<CircleAlert size={16}/>:<LoaderCircle className="spinning" size={16}/>}</div>:null}
                      {monitorActualImages.map(item=><div key={item.path} className="monitor-composer-image" title={`${item.name} · ${item.width} × ${item.height}`}><button type="button" className="monitor-composer-image-preview" aria-label={`预览 ${item.name}`} onClick={()=>void openSupplementalImagePreview(item)}>{item.preview_data?<img src={item.preview_data} alt={item.name}/>:<ImageIcon size={18}/>}</button><button type="button" className="monitor-supplemental-remove" title="移除图片" aria-label={`移除 ${item.name}`} disabled={monitorBusy} onClick={()=>setMonitorSupplementalImages(current=>current.filter(image=>image.path!==item.path))}><X size={11}/></button></div>)}
                      {monitorSupplementalImages.length<5&&<button type="button" className="monitor-composer-add" title="添加实际结果图片" aria-label="添加实际结果图片" disabled={monitorBusy||monitorImagePasting} onClick={()=>void chooseMonitorSupplementalImages('defect_screenshot')}>{monitorImagePasting?<LoaderCircle className="spinning" size={16}/>:<Plus size={17}/>}</button>}
                    </div>
                  </div>
                </div>
              </div>
              {!monitorSession.screenshot_only&&<div className="monitor-timeline-field">
                <div><span>缺陷发生节点</span><output>+{formatPreciseElapsed(monitorDefectSecond)}</output></div>
                <input type="range" min="0" max={monitorTimelineMax} step="0.1" disabled={monitorBusy||monitorPreparingReport}
                  value={Math.min(monitorDefectSecond,monitorTimelineMax)} style={rangeProgressStyle(Math.min(monitorDefectSecond,monitorTimelineMax),0,monitorTimelineMax)}
                  onPointerDown={event=>{beginMonitorTimelineInteraction();event.currentTarget.setPointerCapture(event.pointerId)}}
                  onPointerUp={event=>setMonitorTimelinePosition(Number(event.currentTarget.value))}
                  onPointerCancel={event=>setMonitorTimelinePosition(Number(event.currentTarget.value))}
                  onLostPointerCapture={event=>{if(monitorTimelineInteractingRef.current)setMonitorTimelinePosition(Number(event.currentTarget.value))}}
                  onChange={event=>updateMonitorTimelinePreview(Number(event.currentTarget.value))}
                  onKeyDown={event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))beginMonitorTimelineInteraction()}}
                  onKeyUp={event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))setMonitorTimelinePosition(Number(event.currentTarget.value))}}
                  onBlur={event=>{if(monitorTimelineInteractingRef.current)setMonitorTimelinePosition(Number(event.currentTarget.value))}}/>
                <div className="monitor-timeline-labels"><span>开始</span><span>{formatPreciseElapsed(monitorTimelineMax)}</span></div>
              </div>}
            </div>
          </div>
          <div className="monitor-dialog-actions"><button type="button" className="tool" disabled={monitorBusy} onClick={()=>void cancelPhoneMonitorAiReport()}>{monitorAnalysisRecordId?'关闭':'取消'}</button><button type="button" className="primary" disabled={monitorBusy||!monitorAiTemplate||!monitorSystemPromptDraft.trim()} onClick={()=>void submitPhoneMonitorAiAnalysis()}>{monitorPreparingReport?'正在整理':monitorBusy?'正在提交':monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</button></div>
        </>}
      </section>
    </div>}
    {cacheClearDialog&&<div className="cache-clear-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!cacheClearBusy)setCacheClearDialog(false)}}>
      <section className="cache-clear-dialog" role="dialog" aria-modal="true" aria-labelledby="cache-clear-dialog-title">
        <header><span className="cache-clear-dialog-icon"><Trash2 size={20}/></span><div><h2 id="cache-clear-dialog-title">清空设备缓存</h2><p>将删除本机设备工具目录中的日志、录屏和监听数据。</p></div><button type="button" title="关闭" aria-label="关闭清空设备缓存" disabled={cacheClearBusy} onClick={()=>setCacheClearDialog(false)}><X size={17}/></button></header>
        <div className="cache-clear-dialog-body"><b>删除位置</b><code>Documents\DeskFlow\DeviceTools</code><span>配置、截图历史、WebView 数据和应用文件不会受到影响。</span></div>
        <footer><button type="button" className="tool" disabled={cacheClearBusy} onClick={()=>setCacheClearDialog(false)}>取消</button><button type="button" className="tool" disabled={cacheClearBusy} onClick={()=>void clearDeviceCache()}>{cacheClearBusy?<LoaderCircle className="spinning" size={15}/>:<Trash2 size={15}/>}确认清空</button></footer>
      </section>
    </div>}
    {clipboardClearDialog&&<div className="cache-clear-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!clipboardClearBusy)setClipboardClearDialog(false)}}>
      <section className="cache-clear-dialog" role="dialog" aria-modal="true" aria-labelledby="clipboard-clear-dialog-title">
        <header><span className="cache-clear-dialog-icon"><Trash2 size={20}/></span><div><h2 id="clipboard-clear-dialog-title">清空剪贴板历史</h2><p>将删除本地保存的所有文本与图片记录，且无法恢复。</p></div><button type="button" title="关闭" aria-label="关闭清空剪贴板历史" disabled={clipboardClearBusy} onClick={()=>setClipboardClearDialog(false)}><X size={17}/></button></header>
        <div className="cache-clear-dialog-body"><b>清理范围</b><code>剪贴板文本与图片历史</code><span>应用配置、截图历史和设备缓存不会受到影响。</span></div>
        <footer><button type="button" className="tool" disabled={clipboardClearBusy} onClick={()=>setClipboardClearDialog(false)}>取消</button><button type="button" className="tool danger-action" disabled={clipboardClearBusy} onClick={()=>void clearClipboardHistory()}>{clipboardClearBusy?<LoaderCircle className="spinning" size={15}/>:<Trash2 size={15}/>}确认清空</button></footer>
      </section>
    </div>}
    {environmentDialog&&<div className="environment-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setEnvironmentDialog(false)}}>
      <section className="environment-dialog" role="dialog" aria-modal="true" aria-labelledby="environment-dialog-title">
        <header><div><PackageSearch size={18}/><div><h2 id="environment-dialog-title">环境检测</h2><span>手机工具运行依赖</span></div></div><button type="button" title="关闭" aria-label="关闭环境检测" onClick={()=>setEnvironmentDialog(false)}><X size={17}/></button></header>
        <div className="environment-tool-list">
          {!environmentStatus.tools.length?<div className="environment-loading">{environmentLoading?<><LoaderCircle className="spinning" size={20}/>正在检测环境</>:<><CircleAlert size={20}/>环境检测不可用</>}</div>:environmentStatus.tools.map(tool=><div className="environment-tool-item" key={tool.key}>
            <span className="environment-tool-icon">{tool.key==='adb'?<Terminal size={18}/>:tool.key==='scrcpy'?<Smartphone size={18}/>:<Video size={18}/>}</span>
            <div><b>{tool.name}</b><span title={tool.path||tool.error}>{tool.available?tool.path:(tool.error||'未检测到')}</span></div>
            <em className={tool.available?'available':'missing'}>{tool.available?'已安装':'缺失'}</em>
            {!tool.available&&<button type="button" className="primary environment-install-button" disabled={environmentInstallBusy===tool.key} onClick={()=>void installEnvironmentTool(tool)}>{environmentInstallBusy===tool.key?<LoaderCircle className="spinning" size={14}/>:<Terminal size={14}/>}安装</button>}
          </div>)}
        </div>
        <footer><span className={environmentStatus.winget_available?'available':'missing'}><i/>{environmentStatus.winget_available?'WinGet 可用':'WinGet 不可用'}</span><div><button type="button" className="tool" disabled={environmentLoading} onClick={()=>void refreshEnvironmentStatus()}>{environmentLoading?<LoaderCircle className="spinning" size={14}/>:<RefreshCw size={14}/>}重新检测</button><button type="button" className="primary" onClick={()=>setEnvironmentDialog(false)}>完成</button></div></footer>
      </section>
    </div>}
    {updateDialog&&<div className="update-dialog-backdrop" role="presentation">
      <section className="update-dialog" role="dialog" aria-modal="true" aria-labelledby="update-dialog-title">
        <header>
          <span className="update-dialog-icon">{updateDialog==='available'?<Download size={21}/>:<ShieldCheck size={21}/>}</span>
          <div><h2 id="update-dialog-title">{updateDialog==='available'?'发现新版本':'更新包已下载'}</h2><p>{updateDialog==='available'?'确认后将在后台下载，不影响当前操作':'完整性校验和包结构验证均已通过'}</p></div>
        </header>
        <div className="update-dialog-body">
          <div className="update-version-flow"><span><small>当前版本</small><b>{updateState.current_version}</b></span><i><ArrowUpRight size={15}/></i><span><small>可用版本</small><strong>{updateState.available_version}</strong></span><em><HardDrive size={13}/>{updateState.total_bytes>0?formatFileSize(updateState.total_bytes):'大小未知'}</em></div>
          {updateDialog==='available'?<div className="update-release-notes"><b>更新内容</b>{updateState.release_notes.length?<ul>{updateState.release_notes.map((note,index)=><li key={`${index}-${note}`}>{note}</li>)}</ul>:<p>服务端未提供更新说明</p>}</div>:<div className="update-verification"><ShieldCheck size={17}/><div><b>更新包完整</b><span>版本、SHA-256 和必要文件均验证成功</span></div></div>}
        </div>
        {updateDialog==='ready'&&<div className="update-restart-warning"><CircleAlert size={16}/><span>立即更新会重启当前应用，可能导致正在抓取的日志丢失。建议先结束当前采集任务。</span></div>}
        <footer>{updateDialog==='available'?<><button type="button" className="tool" disabled={updateDialogBusy} onClick={()=>setUpdateDialog(null)}>否</button><button type="button" className="primary" disabled={updateDialogBusy} onClick={()=>void confirmUpdateDownload()}>{updateDialogBusy?<LoaderCircle className="spinning" size={15}/>:<Download size={15}/>}是</button></>:<><button type="button" className="tool" disabled={updateDialogBusy} onClick={()=>void deferPreparedUpdate()}>等一会</button><button type="button" className="primary" disabled={updateDialogBusy} onClick={()=>void applyPreparedUpdate()}>{updateDialogBusy?<LoaderCircle className="spinning" size={15}/>:<Rocket size={15}/>}立即更新</button></>}</footer>
      </section>
    </div>}
    {submissionNotice&&<div className="submission-front-notice" role="alert" aria-live="assertive">
      <CircleAlert size={18}/><div><b>提单失败</b><span>{submissionNotice}</span></div><button type="button" title="关闭提示" aria-label="关闭提单失败提示" onClick={()=>setSubmissionNotice('')}><X size={15}/></button>
    </div>}
    {toast&&<div className={`toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    <footer className="app-footer"><span><i className="status-dot"/> 后台服务可用</span><span className="app-footer-meta"><span className="app-footer-feedback"><button type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true"><span>问题反馈</span><svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M371.2 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM512 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM652.8 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM377.6 896c-6.4 0-6.4 0-12.8 0-12.8-6.4-19.2-19.2-19.2-32V736C211.2 684.8 128 569.6 128 448c0-179.2 172.8-320 384-320s384 140.8 384 320c0 172.8-166.4 313.6-371.2 320l-128 121.6C390.4 896 384 896 377.6 896ZM512 192C332.8 192 192 307.2 192 448c0 102.4 76.8 192 192 236.8 12.8 6.4 19.2 19.2 19.2 32v76.8l83.2-76.8C492.8 704 505.6 704 512 704c179.2 0 320-115.2 320-256S691.2 192 512 192Z"/></svg></button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span></footer>
    </div>
  </>
}

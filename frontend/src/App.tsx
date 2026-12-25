/**
 * Iris 主应用编排组件：
 * 负责主窗口与各类独立宿主页弹窗（剪贴板、全屏截图、监听提单、记录/审核窗口）的路由分流、
 * 跨页面状态同步、原生宿主事件桥接、WebCodecs 实时投屏解码、全屏截图标注及 AI 缺陷提单流水线编排。
 */
import {paintScreenshot, type PaintedFrame} from './components/screenshot/paintScreenshot'
import {useAnnotationEditing} from './components/screenshot/useAnnotationEditing'
import {drawAnnotation,handlePositions} from './components/screenshot/annotationGeometry'
import {Loading,usePendingAction} from './components/controls/Loading'
import {Button} from './components/controls/Button'
import {PageLoading} from './components/controls/PageLoading'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { ArrowUpRight, Camera, Check, ChevronDown, CircleAlert, FileText, History as HistoryIcon, Monitor, Power, Radio, RefreshCw, Smartphone, Sparkles, Terminal, Trash2, X } from './themes/icons'
import { defaultAiPromptTemplate, defaultPcAiPromptTemplate, defaultPcTeleprompterAiPromptTemplate, includePcAiPromptTemplate, loadMainViewState, loadUpdatePreviewPreference, normalizeAiPromptTemplates, resolveFooterUpdate, saveMainViewState, saveUpdatePreviewPreference, uiFeatureVisibility } from './app/config'
import type {
  AiPromptTemplate, AndroidDevice, AndroidLogApp, Annotation, AppTab, Clip, DeviceLogRecord, DeviceOperation,
  DeviceToolState, EditorInteraction, EnvironmentStatus, EnvironmentTool, HotkeyFieldKey, IosHotspotStatus, MainTab, MainViewState,
  MonitorTask, NoTicketDetail, Point, ScreenMirrorState, ScreenRenderFrame, ScreenshotHistoryItem,
  Selection, SettingsSection, PendingSubmissionDecision, SubmissionDraft, SubmissionPrecondition, SubmissionResponse, SubmissionRetryPayload, SubmissionTask,
  SupplementalImage, SupplementalImageRole, PcSubmissionOptions, UpdateState, ZentaoConnection,
} from './domain/types'
import {
  canRetrySubmissionTask, loadSubmissionDrafts, loadSubmissionTasks, normalizeSubmissionPrecondition, normalizeSubmissionResponse, normalizeSupplementalImage,
  normalizedFilePath, pendingSubmissionStatuses, persistSubmissionDrafts, persistSubmissionTasks,
  submissionDraftKey, submissionStatusLabel, submissionFailureMessage, submissionFeedbackKey, reconcileSubmissionResponse,
  requiresSubmissionConfirmation, submissionConfirmationErrors, submissionTaskStorageKey, submissionDraftStorageKey,
  preparePcConfirmationReview,
} from './domain/submissions'
import { api, hasApiMethod, listenForScreenshotFrames, waitForApi, type NativeApi, type DeviceSubmissionFrameChoice, type RecordsDialogMode, type WorkflowEvent } from './platform/nativeApi'
import { clampPanelPercent, decodeBase64, formatElapsed, formatFileSize, formatPreciseElapsed, joinBytes, rangeProgressStyle } from './shared/format'
import {captureFrameSnapshot,encodeFrameSnapshot,releaseFrameSnapshot} from './features/monitor/frameSnapshot'
import {useMonitorFramePreview} from './features/monitor/useMonitorFramePreview'
import {MonitorElapsed} from './features/monitor/MonitorElapsed'
import {ReleasePackageCard} from './components/ReleasePackageCard'
import {useReleasePackages} from './features/releases/useReleasePackages'
import {useDeviceToolStateSync} from './features/devices/useDeviceToolStateSync'
import {deviceDiscoveryMessage} from './features/devices/deviceDiscovery'
import {waitForWindowViewport} from './features/window/windowTransition'
import {mergeDeviceOperation} from './domain/deviceOperations'
import {externalScrcpyFailureMessage, type ExternalScrcpyState} from './domain/externalScrcpy'
import {actualResultImageCount,actualResultImageRequiredMessage} from './domain/submissionImages'
import {submissionActivityTime} from './domain/submissions'
import {reconcileSubmissionWait,submissionWaitView} from './domain/submissionWait'
import {runSubmissionPolling,withSubmissionQueryTimeout} from './features/submissions/pollSubmission'
import {AppHeader} from './components/layout/AppHeader'
import {UpdateRestartButton} from './components/layout/UpdateRestartButton'
import {AppSidebar} from './components/layout/AppSidebar'
import {useAssetQueue} from './components/dialogs/DeviceAssetDialog'
import {DeviceInfo} from './components/views/DeviceInfo'
import {DeviceToolsView} from './components/views/DeviceToolsView'
import {IosMirrorGuide} from './components/devices/IosMirrorGuide'
const loadScreenshotEditor = () => import('./components/screenshot/ScreenshotEditor')
const loadClipboardView = () => import('./components/views/ClipboardView')
const loadSubmissionDecisionDialog = () => import('./components/dialogs/SubmissionDecisionDialog')
const loadSubmissionRecordsDialog = () => import('./components/dialogs/SubmissionRecordsDialog')
const loadDeviceLogDialogs = () => import('./components/dialogs/DeviceLogDialogs')
const loadMonitorDialog = () => import('./components/dialogs/MonitorDialog')
const loadSystemDialogs = () => import('./components/dialogs/SystemDialogs')
const loadIosScreenWindow = () => import('./components/dialogs/IosScreenWindow')
const ScreenshotEditor = lazy(() => loadScreenshotEditor().then(m => ({default: m.ScreenshotEditor})))
const ClipboardView = lazy(() => loadClipboardView().then(m => ({default: m.ClipboardView})))
const SettingsView = lazy(() => import('./components/views/SettingsView').then(m => ({default: m.SettingsView})))
const PcDesktopView = lazy(() => import('./components/views/PcDesktopView').then(m => ({default: m.PcDesktopView})))
const SystemDialogs = lazy(() => loadSystemDialogs().then(m => ({default: m.SystemDialogs})))
const SubmissionDecisionDialog = lazy(() => loadSubmissionDecisionDialog().then(m => ({default: m.SubmissionDecisionDialog})))
const SubmissionRecordsDialog = lazy(() => loadSubmissionRecordsDialog().then(m => ({default: m.SubmissionRecordsDialog})))
const DeviceLogDialogs = lazy(() => loadDeviceLogDialogs().then(m => ({default: m.DeviceLogDialogs})))
const MonitorDialog = lazy(() => loadMonitorDialog().then(m => ({default: m.MonitorDialog})))
const IosScreenWindow = lazy(() => loadIosScreenWindow().then(m => ({default: m.IosScreenWindow})))
import {normalizeThemePackage,sceneThemeValue,themePackages,type SceneTheme} from './themes/themePackages'
import {refreshThemeCatalog} from './themes/themePackageRegistry'
import {useOnlineThemes} from './themes/useOnlineThemes'
import {useThemeManager} from './themes/useThemeManager'
import {ThemePackageProvider} from './themes/ThemePackageProvider'
import {useInitialTheme} from './themes/ThemeBootstrap'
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
  status === 'success' ? '已完成' : status === 'error' ? '失败' : status === 'warning' ? '等待确认' : '进行中'
const androidDeviceStateLabel:Record<AndroidDevice['state'],string> = {
  disconnected:'未连接', unauthorized:'未授权', connecting:'正在连接', device:'已连接', offline:'设备离线', error:'设备异常',
}
const monitorPreviewDuration = (task:MonitorTask|null|undefined) => {
  const sessionDuration = Math.max(0,Number(task?.duration_seconds)||0)
  const segments = Array.isArray(task?.preview_segments) ? task.preview_segments : []
  const previewEnd = segments.reduce((latest,segment) => Math.max(latest,
    Math.max(0,Number(segment.start_second)||0)+Math.max(0,Number(segment.duration_seconds)||0)),0)
  return previewEnd>0 ? Math.max(sessionDuration,previewEnd) : sessionDuration
}
const normalizeMonitorSecond = (value:number) => Math.max(0,Math.round(((Number(value)||0)+1e-8)*10)/10)
const submissionRecordingRadiusOptions = [5,10,15,30] as const
type SubmissionRecordingRadius = typeof submissionRecordingRadiusOptions[number]
type SubmissionDecisionDialog = { recordId:string; title:string; startedAt:string; response:SubmissionResponse }
const normalizeSubmissionRecordingRadius = (value:unknown):SubmissionRecordingRadius => {
  const seconds = Number(value) as SubmissionRecordingRadius
  return submissionRecordingRadiusOptions.includes(seconds) ? seconds : 15
}
type NativeDialogMode = ''|'clipboard'|'clipboard-clear'|'screenshot'|'monitor-confirm'|'monitor-report'|'submission-decision'|'ios-screen'|RecordsDialogMode

export default function App() {
  const initialTheme=useInitialTheme()
  const dialogParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const dialogMode = (dialogParams.get('dialog') || '') as NativeDialogMode
  const launchUpdatePreview = !dialogMode && dialogParams.has('previewUpdate')
  const clipboardDialog = dialogMode === 'clipboard'
  const clipboardClearWindow = dialogMode === 'clipboard-clear'
  const screenshotDialog = dialogMode === 'screenshot'
  const submissionRecordsWindow = dialogMode === 'submission-records'
  const deviceLogsWindow = dialogMode === 'device-logs'
  const submissionDecisionWindow = dialogMode === 'submission-decision'
  const iosScreenWindow = dialogMode === 'ios-screen'
  const recordsWindow = submissionRecordsWindow || deviceLogsWindow
  const nativeRecordsAvailable = !!window.irisNative && hasApiMethod(api(),'open_webview_dialog')
  const dialogId = dialogParams.get('dialogId') || ''
  const [configReady, setConfigReady] = useState(false)
  const [phoneToolsActivated, setPhoneToolsActivated] = useState(false)
  const initialMainView = useMemo<MainViewState>(() => ({...loadMainViewState(),tab:'device'}),[])
  const [tab, setTab] = useState<AppTab>(clipboardDialog ? 'clipboard' : launchUpdatePreview ? 'pc-desktop' : initialMainView.tab)
  const previousMainTabRef = useRef<MainTab>(initialMainView.tab)
  const [windowFullscreen, setWindowFullscreen] = useState(false)
  const [windowScale, setWindowScale] = useState(1)
  const [windowLayoutTransition, setWindowLayoutTransition] = useState(false)
  const [windowResizing, setWindowResizing] = useState(false)
  const [separateScreenBusy, setSeparateScreenBusy] = useState(false)
  const [submissionEchoBusy, setSubmissionEchoBusy] = useState(false)
  const windowLayoutTransitionRef = useRef(false)
  const windowResizingRef = useRef(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(initialMainView.settingsSection)
  const [clipboardPopup, setClipboardPopup] = useState(clipboardDialog)
  const [hotkeyEditing, setHotkeyEditing] = useState<HotkeyFieldKey|null>(null)
  const [hotkeyDraft, setHotkeyDraft] = useState('')
  const hotkeyOriginalRef = useRef('')
  const debugUnlockClicksRef = useRef<number[]>([])
  const [clips, setClips] = useState<Clip[]>([])
  const [clipStatus,setClipStatus] = useState<'loading'|'ready'|'error'>('loading')
  const [clipQuery, setClipQuery] = useState('')
  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([])
  const [selectedDeviceSerial, setSelectedDeviceSerial] = useState('')
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [deviceLoading, setDeviceLoading] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [deviceDiscoveryReady, setDeviceDiscoveryReady] = useState(false)
  const [deviceToolState, setDeviceToolState] = useState<DeviceToolState>({adb_available:false,output_dir:'',log:{active:false,device:'',path:'',started_at:''},recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},monitor:{active:false,pending:false,stopping:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}})
  const [deviceOperations, setDeviceOperations] = useState<DeviceOperation[]>([])
  const [submissionTasks, setSubmissionTasks] = useState<Record<string,SubmissionTask>>(loadSubmissionTasks)
  const [submissionRefreshBusy,setSubmissionRefreshBusy] = useState<Set<string>>(()=>new Set())
  const [submissionRetryBusy,setSubmissionRetryBusy] = useState<Set<string>>(()=>new Set())
  const submissionRetryBusyRef = useRef<Set<string>>(new Set())
  const monitorRetrySourceSubmissionIdRef = useRef('')
  const [submissionRecordsOpen, setSubmissionRecordsOpen] = useState(false)
  const [submissionDrafts, setSubmissionDrafts] = useState<Record<string,SubmissionDraft>>(loadSubmissionDrafts)
  const [deviceLogRecords, setDeviceLogRecords] = useState<DeviceLogRecord[]>([])
  const [selectedLogRecordIds, setSelectedLogRecordIds] = useState<string[]>([])
  const [logRecordsLoading, setLogRecordsLoading] = useState(false)
  const [logRecordsBusy, setLogRecordsBusy] = useState<'delete'|{recordId:string}|null>(null)
  const [logRecordsDialog, setLogRecordsDialog] = useState(false)
  const [noTicketDetail, setNoTicketDetail] = useState<NoTicketDetail|null>(null)
  const [submissionDecisionDialog, setSubmissionDecisionDialog] = useState<SubmissionDecisionDialog|null>(null)
  const [submissionDecisionRemark, setSubmissionDecisionRemark] = useState('')
  const [submissionDecisionSteps, setSubmissionDecisionSteps] = useState<string[]>([])
  const [submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult] = useState('')
  const [submissionDecisionActualResult, setSubmissionDecisionActualResult] = useState('')
  const [submissionDecisionPreconditionVisible, setSubmissionDecisionPreconditionVisible] = useState(false)
  const [submissionDecisionTestVersion, setSubmissionDecisionTestVersion] = useState('')
  const [submissionDecisionOsVersion, setSubmissionDecisionOsVersion] = useState('')
  const [submissionDecisionBusy, setSubmissionDecisionBusy] = useState<'create_bug'|'reanalyze'|null>(null)
  const [monitorDialog, setMonitorDialog] = useState<'confirm'|'ai-report'|null>(null)
  const [monitorSession, setMonitorSession] = useState<MonitorTask|null>(null)
  const [monitorPreconditionVisible, setMonitorPreconditionVisible] = useState(false)
  const [monitorPreconditionTestVersion, setMonitorPreconditionTestVersion] = useState('')
  const [monitorPreconditionOsVersion, setMonitorPreconditionOsVersion] = useState('')
  const monitorPreconditionRequestRef = useRef(0)
  const monitorRestoredPreconditionRef = useRef<SubmissionPrecondition|null>(null)
  const [monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs] = useState(false)
  const [monitorAiSupplement, setMonitorAiSupplement] = useState('')
  const [monitorSupplementalImages, setMonitorSupplementalImages] = useState<SupplementalImage[]>([])
  const [monitorIncludeDefectFrame,setMonitorIncludeDefectFrame]=useState<DeviceSubmissionFrameChoice>(true)
  const [monitorAiTemplateId, setMonitorAiTemplateId] = useState(defaultAiPromptTemplate.id)
  const [monitorTemplateMenuOpen, setMonitorTemplateMenuOpen] = useState(false)
  const [monitorSystemPromptDraft, setMonitorSystemPromptDraft] = useState('')
  const [monitorImageRole,setMonitorImageRole] = useState<SupplementalImageRole|null>(null)
  const monitorImagePasting = monitorImageRole!==null
  const [monitorDefectSecond, setMonitorDefectSecond] = useState(0)
  const [monitorConfirmedSecond, setMonitorConfirmedSecond] = useState(0)
  const [monitorTimelineInteracting, setMonitorTimelineInteracting] = useState(false)
  const [monitorAction,setMonitorAction] = useState<'start'|'capture'|'prepare'|'discard'|'cancel'|'submit'|null>(null)
  const monitorBusy = monitorAction!==null
  const [monitorPreparingReport, setMonitorPreparingReport] = useState(false)
  const [submissionNotice, setSubmissionNotice] = useState('')
  const [monitorAnalysisRecordId, setMonitorAnalysisRecordId] = useState('')
  const [monitorPreviousSubmissionId, setMonitorPreviousSubmissionId] = useState('')
  const [monitorPreviewMounted, setMonitorPreviewMounted] = useState(false)
  const [dialogDeviceName, setDialogDeviceName] = useState('')
  const [screenPowerBusy, setScreenPowerBusy] = useState(false)
  const [screenMirrorReconnectKey, setScreenMirrorReconnectKey] = useState(0)
  const [screenMirror, setScreenMirror] = useState<ScreenMirrorState>({ok:true,active:false,ready:false,serial:'',backend:'scrcpy-stream',error:''})
  const [screenRevealState, setScreenRevealState] = useState<'waiting'|'revealing'|'revealed'>('waiting')
  const [screenViewportFrame, setScreenViewportFrame] = useState<ScreenRenderFrame|null>(null)
  const [config, setConfig] = useState(()=>({ hotkey: 'ctrl+shift+space', ai_submission_hotkey: 'ctrl+shift+b', screenshot_hotkey: 'ctrl+`', clipboard_hotkey: 'ctrl+shift+v', startup_enabled: false, default_start_tab: 'device' as MainTab, clipboard_history_limit: 100, clipboard_history_width: 100, screenshot_history_height: 100, window_opacity: 0, ui_scale: 'auto', effective_ui_scale: 1, theme: 'dark', scene_theme: 'none', screenshot_output_dir: '', separate_screen_mode: true, analysis_endpoint_mode: 'auto', analysis_endpoint_effective_mode: 'local', analysis_endpoint: 'http://127.0.0.1:8011/submissions', packaged_application: false, current_version: '0.0.0', debug_version_editable: false, android_log_apps: [] as AndroidLogApp[], ai_prompt_templates: [{...defaultAiPromptTemplate}] as AiPromptTemplate[], ai_last_prompt_template_id: defaultAiPromptTemplate.id, submission_recording_radius_seconds: 15, submission_echo: true, device_assets_enabled:false, font_app_title_size: 15, font_app_title_bold: true, font_feature_title_size: 28, font_feature_title_bold: true, font_feature_body_size: 13, font_feature_body_bold: false, font_description_size: 11, font_description_bold: false, ...initialTheme.config }))
  const [debugVersionDraft, setDebugVersionDraft] = useState('0.0.0')
  const [updatePreviewEnabled, setUpdatePreviewEnabled] = useState(()=>launchUpdatePreview || loadUpdatePreviewPreference())
  const updatePreview = !dialogMode && updatePreviewEnabled && (launchUpdatePreview || config.debug_version_editable)
  const [updateState, setUpdateState] = useState<UpdateState>({ok:true,status:'idle',message:'尚未检查更新',current_version:'0.0.0',available_version:'',release_notes:[],mandatory:false,bytes_received:0,total_bytes:0,progress:0,update_endpoint:''})
  const [updateDialog, setUpdateDialog] = useState<'available'|'ready'|'restart-confirm'|'preview-restart-confirm'|null>(null)
  const [updateDialogBusy, setUpdateDialogBusy] = useState(false)
  const [aiTemplateEditorId, setAiTemplateEditorId] = useState(defaultAiPromptTemplate.id)
  const [aiTemplateDraftName, setAiTemplateDraftName] = useState(defaultAiPromptTemplate.name)
  const [aiTemplateDraftPrompt, setAiTemplateDraftPrompt] = useState(defaultAiPromptTemplate.prompt)
  const [aiTemplateAction,setAiTemplateAction] = useState<'add'|'save'|'delete'|null>(null)
  const aiTemplateBusy = aiTemplateAction!==null
  const [applyingThemeId,setApplyingThemeId] = useState('')
  const [deletingThemeId,setDeletingThemeId] = useState('')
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
  const [environmentInstallProgress, setEnvironmentInstallProgress] = useState<{key:string;phase:string;bytes_received:number;total_bytes:number;progress:number;message:string}|null>(null)
  const [environmentStatus, setEnvironmentStatus] = useState<EnvironmentStatus>({ok:true,winget_available:false,tools:[]})
  const [iosPatchInstalled, setIosPatchInstalled] = useState(false)
  const [cacheClearDialog, setCacheClearDialog] = useState(false)
  const [cacheClearBusy, setCacheClearBusy] = useState(false)
  const [clipboardClearDialog, setClipboardClearDialog] = useState(false)
  const [clipboardClearBusy, setClipboardClearBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [toastKind, setToastKind] = useState<'default'|'error'>('default')
  const [shot, setShot] = useState('')
  const [screenshotActive, setScreenshotActive] = useState(false)
  const [screenshotCaptureId, setScreenshotCaptureId] = useState('')
  const screenshotPaintedId = useRef('')
  const screenshotStartupSelectionRef = useRef('')
  const screenshotRequestSerialRef = useRef(0)
  const [imageSize, setImageSize] = useState({width:0,height:0})
  const [viewport, setViewport] = useState({width:window.innerWidth,height:window.innerHeight})
  const screenshotToolbarRef = useRef<HTMLDivElement>(null)
  const [screenshotToolbarSize, setScreenshotToolbarSize] = useState({width:0,height:0})
  const [canvasFrame, setCanvasFrame] = useState({left:0,top:0,width:window.innerWidth,height:window.innerHeight})
  const [selection, setSelection] = useState<Selection|null>(null)
  const [selectionDraft, setSelectionDraft] = useState<Selection|null>(null)
  const [hoverSelection, setHoverSelection] = useState<Selection|null>(null)
  const [screenshotHistory, setScreenshotHistory] = useState<ScreenshotHistoryItem[]>([])
  const [screenshotHistoryId, setScreenshotHistoryId] = useState('')
  const [historyStatus,setHistoryStatus] = useState<'loading'|'ready'|'error'>('loading')
  const [captureBusy,setCaptureBusy] = useState(false)
  const [historyAction,setHistoryAction] = useState<{id:string;kind:'open'|'delete'}|null>(null)
  const historyRequest = useRef(0)
  const historyListRequest = useRef(0)
  const resetHistoryAction = () => {
    ++historyRequest.current
    ++historyListRequest.current
    setHistoryStatus('loading')
    setHistoryAction(null)
  }
  const [screenshotHistoryCollapsed, setScreenshotHistoryCollapsed] = useState(false)
  const [mode, setMode] = useState<'select'|'pen'|'arrow'|'rect'|'text'>('select')
  const [ink, setInk] = useState('#ef4444')
  const [strokeWidth, setStrokeWidth] = useState(4)
  const [textFontSize, setTextFontSize] = useState(32)
  const [draft, setDraft] = useState<Annotation|null>(null)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [screenshotActionBusy, setScreenshotActionBusy] = useState<'save'|'copy'|'pin'|'submit'|null>(null)
  const [textInput, setTextInput] = useState('')
  const [textEditorPoint, setTextEditorPoint] = useState<Point|null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // 编辑器懒加载可能晚于截图到达，画布挂载后需重新触发首帧绘制。
  const [canvasReady,setCanvasReady] = useState(false)
  const attachCanvas = useCallback((canvas:HTMLCanvasElement|null)=>{
    canvasRef.current = canvas
    setCanvasReady(!!canvas)
  },[])
  const imageRef = useRef<HTMLImageElement|null>(null)
  const paintedFrame = useRef<PaintedFrame|null>(null)
  const imageSourceRef = useRef('')
  const annotationsRef = useRef<Annotation[]>([])
  const annotationUndoRef = useRef<Annotation[][]>([])
  const annotationRedoRef = useRef<Annotation[][]>([])
  const interactionRef = useRef<EditorInteraction|null>(null)
  const selectionRef = useRef<Selection|null>(null)
  const modeRef = useRef<'select'|'pen'|'arrow'|'rect'|'text'>('select')
  const pointerDownAutoSelectionRef = useRef<Selection|null>(null)
  const pointerMovedRef = useRef(false)
  const hoverLookupTimerRef = useRef<number|null>(null)
  const hoverLookupBusyRef = useRef(false)
  const hoverPointRef = useRef<Point|null>(null)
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
  const screenBackendRef = useRef('scrcpy-stream')
  const screenSourceCanvasRef = useRef<HTMLCanvasElement|null>(null)
  const screenRenderFrameRef = useRef<ScreenRenderFrame|null>(null)
  const screenPointerIdsRef = useRef(new Set<number>())
  const screenFirstFrameSerialRef = useRef('')
  const screenRevealFrameRef = useRef(0)
  const screenRevealTimerRef = useRef(0)
  const screenMirrorStopTimersRef = useRef(new Map<string,number>())
  const iosScreenWindowIdRef = useRef('')
  const [iosScreenWindowId, setIosScreenWindowId] = useState('')
  const setIosScreenWindow = useCallback((id: string) => {
    iosScreenWindowIdRef.current = id
    setIosScreenWindowId(id)
  }, [])
  const iosScreenClosedByUserRef = useRef('')
  const [iosScreenInitialState, setIosScreenInitialState] = useState<Partial<ScreenMirrorState>|null>(null)
  const [iosHotspot, setIosHotspot] = useState<IosHotspotStatus|null>(null)
  const [iosHotspotLoading, setIosHotspotLoading] = useState(false)
  const [iosLogOnlyBusy, setIosLogOnlyBusy] = useState(false)
  const [iosShowQrOverride, setIosShowQrOverride] = useState(false)
  const [iosSkipQrToMirror, setIosSkipQrToMirror] = useState(false)
  const iosLastMatchedRef = useRef(false)
  const externalScrcpyErrorRef = useRef('')
  const monitorPreviewRef = useRef<HTMLVideoElement>(null)
  const monitorTimelineInteractingRef = useRef(false)
  const monitorRestoredSystemPromptRef = useRef<string|null>(null)
  const deviceSelectRef = useRef<HTMLDivElement>(null)
  const selectedDeviceSerialRef = useRef('')
  const monitorTemplateSelectRef = useRef<HTMLDivElement>(null)
  const logAppsRequestRef = useRef(0)
  const logAppsLoadedSerialRef = useRef('')
  const logRecordsRequestRef = useRef(0)
  const deviceRefreshPromiseRef = useRef<Promise<void>|null>(null)
  const deviceSnapshotRevisionRef = useRef(-1)
  const deviceRefreshPendingRef = useRef<'discovery'|'silent'|'manual'|null>(null)
  const monitorAutoStartAttemptRef = useRef('')
  const monitorOperationRef = useRef<{id:string;path:string}|null>(null)
  const zentaoSessionRequestRef = useRef(0)
  const submissionPollsRef = useRef(new Map<string,object>())
  const submissionQueryCountsRef = useRef(new Map<string,number>())
  const submissionTasksRef = useRef(submissionTasks)
  const lastSyncedSubmissionSummaryRef = useRef<{analyzing:number;pending:number}|null>(null)
  const notifiedSubmissionFeedbackRef = useRef<Set<string>|null>(null)
  const submissionFeedbackOpenRequestRef = useRef(0)
  const feedbackPendingRef = useRef('')
  const [feedbackPending,setFeedbackPending] = useState('')
  const submissionDecisionRemarksRef = useRef<Record<string,string>>({})
  const submissionRecordsRestoreRef = useRef(false)
  const submissionRecordsWindowIdRef = useRef('')
  if (!notifiedSubmissionFeedbackRef.current)
    notifiedSubmissionFeedbackRef.current = new Set(Object.values(submissionTasks)
      .map(task=>submissionFeedbackKey(task.response)).filter(Boolean))
  const submissionDecisionRequestIdsRef = useRef<Record<string,string>>({})
  const resumedSubmissionTasksRef = useRef(false)
  const textInputRef = useRef('')
  const toastTimerRef = useRef<number|null>(null)
  const manualUpdateDownloadRef = useRef(false)
  const updateStateRequestRef = useRef(0)
  const lastScreenshotDimRef = useRef('')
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
  const edit = useAnnotationEditing({items:annotations,area:selection,canvas:canvasRef,editingText:!!textEditorPoint,commit:updateAnnotations})
  const cancelText = () => {
    setTextEditorPoint(null)
    textInputRef.current = ''
    setTextInput('')
  }
  const resetAnnotationEdit = () => {
    edit.reset()
    cancelText()
    interactionRef.current=null
    setDraft(null)
  }
  const replaceAnnotations = (next:Annotation[]) => {
    resetAnnotationEdit()
    annotationsRef.current = next
    annotationUndoRef.current = []
    annotationRedoRef.current = []
    setAnnotations(next)
  }
  const undoAnnotations = () => {
    resetAnnotationEdit()
    const previous = annotationUndoRef.current.pop()
    if (!previous) return
    annotationRedoRef.current = [...annotationRedoRef.current,annotationsRef.current].slice(-50)
    annotationsRef.current = previous
    setAnnotations(previous)
  }
  const redoAnnotations = () => {
    resetAnnotationEdit()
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
    const request = ++updateStateRequestRef.current
    const nativeApi = providedApi || await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'get_update_state')) return
    try {
      const next = await nativeApi.get_update_state()
      if (next?.status && request===updateStateRequestRef.current) setUpdateState(next as UpdateState)
    } catch {}
  }
  const acceptUpdateState = (next:UpdateState) => {
    updateStateRequestRef.current++
    setUpdateState(next)
  }
  const checkForUpdate = async () => {
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'check_for_update')) {
      showToast('更新服务不可用','error')
      return
    }
    updateStateRequestRef.current++
    setUpdateState(value=>({...value,status:'checking',message:'正在检查更新'}))
    try {
      const next = await nativeApi.check_for_update()
      if (!next?.status) throw new Error('更新服务未返回检查状态')
      acceptUpdateState(next as UpdateState)
      if (next.status==='up_to_date') showToast('当前已是最新版本')
      else if (next.status==='available') setUpdateDialog('available')
      else if (next.status==='ready' || next.status==='scheduled') setUpdateDialog('ready')
      else if (next.status==='failed') showToast(next.message||'检查更新失败','error')
    } catch (error) {
      showToast(error instanceof Error?error.message:'检查更新失败','error')
      await refreshUpdateState(nativeApi)
    }
  }
  const runUpdateAction = async () => {
    if (updateState.status==='ready' || updateState.status==='scheduled') {
      setUpdateDialog('ready')
      return
    }
    await checkForUpdate()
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
      manualUpdateDownloadRef.current = next.status==='downloading'
      acceptUpdateState(next as UpdateState)
      if (next.status==='failed') showToast(next.message||'下载更新失败','error')
      else if (next.status==='ready' || next.status==='scheduled') setUpdateDialog('ready')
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
      acceptUpdateState(next as UpdateState)
      setUpdateDialog(null)
      showToast('更新已就绪，从托盘退出 Iris 后下次启动生效')
    } catch (error) {
      showToast(error instanceof Error?error.message:'无法安排下次启动更新','error')
    } finally {
      setUpdateDialogBusy(false)
    }
  }
  const applyPreparedUpdate = async (interruptCapture=false) => {
    if (updateDialogBusy) return
    setUpdateDialogBusy(true)
    const nativeApi = await waitForApi(3000)
    if (!hasApiMethod(nativeApi,'apply_update')) {
      setUpdateDialogBusy(false)
      showToast('更新助手不可用','error')
      return
    }
    try {
      const result = await nativeApi.apply_update(interruptCapture)
      if (result?.requires_restart_confirmation) {
        setUpdateDialogBusy(false)
        setUpdateDialog('restart-confirm')
        return
      }
      if (!result?.ok) throw new Error(result?.message||'无法立即更新')
      setUpdateDialog(null)
      updateStateRequestRef.current++
      setUpdateState(value=>({...value,status:'applying',message:'正在重启并应用更新'}))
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
      timestamp: now.getTime(),
    }
    setDeviceOperations(current => mergeDeviceOperation(current,entry))
  }
  const releasePackages = useReleasePackages(!dialogMode&&configReady,addDeviceOperation)
  const upsertDeviceOperation = (entry:DeviceOperation) => {
    setDeviceOperations(current => mergeDeviceOperation(current,entry))
  }
  const submissionPresentation = (response:SubmissionResponse, sessionPath:string) => {
    const duplicatePrefix = response.duplicate ? '已复用相同提交，' : ''
    if (response.submissionSource === 'pc_log' && response.status === 'failed')
      return {message:submissionFailureMessage(response),status:'error' as const,path:sessionPath}
    if (response.submissionSource === 'pc_log' && response.status === 'expired')
      return {message:'禅道分析数据已过期，请重新发起提单',status:'error' as const,path:sessionPath}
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
      return {message:response.failure?.message || response.error || response.message || '日志分析失败',status:'error' as const,path:sessionPath}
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
  const presentSubmissionTask = (task:SubmissionTask) => {
    const response = task.response
    const view = submissionWaitView(task)
    const presentation = submissionPresentation(response,task.sessionPath)
    const waitingNotice = view && view.kind!=='waiting'
    const time = new Date(task.updatedAt)
    upsertDeviceOperation({id:task.operationId,feature:task.feature,
      message:waitingNotice ? view.message : presentation.message,
      status:waitingNotice ? 'warning' : presentation.status,
      statusLabel:view?.label || (response.status==='failed'?submissionStatusLabel(response):undefined),
      path:presentation.path,url:presentation.url,linkLabel:presentation.linkLabel,
      submissionId:response.echo!==false&&response.analysis?response.submissionId:undefined,
      analysisEndpoint:response.analysis_endpoint,
      time:time.toLocaleTimeString('zh-CN',{hour12:false}),timestamp:task.updatedAt})
  }
  const syncSubmissionStatusSummary = (tasks:Record<string,SubmissionTask>, force=false) => {
    if (dialogMode || !hasApiMethod(api(),'publish_workflow_event')) return
    const now = Date.now()
    let analyzing = 0
    let pending = 0
    for (const item of Object.values(tasks)) {
      if (!item?.response?.submissionId) continue
      if (requiresSubmissionConfirmation(item.response)) {
        pending++
      } else if (pendingSubmissionStatuses.has(item.response.status)) {
        const wait = submissionWaitView(item, now)
        if (wait && wait.kind !== 'overdue') analyzing++
      }
    }
    const prev = lastSyncedSubmissionSummaryRef.current
    if (!force && prev && prev.analyzing === analyzing && prev.pending === pending) return
    lastSyncedSubmissionSummaryRef.current = {analyzing, pending}
    void call('publish_workflow_event',{kind:'submission-status-summary',analyzing_count:analyzing,pending_confirmation_count:pending} satisfies WorkflowEvent)
  }
  const commitSubmissionTask = (task:SubmissionTask, replaceSubmissionId?:string) => {
    const replacing = replaceSubmissionId && replaceSubmissionId!==task.response.submissionId ? replaceSubmissionId : ''
    // 主 WebView 是共享任务存储的唯一写入方；子窗口将更新发回主页面，防止后台轮询与用户确认写入发生竞态冲突。
    if (dialogMode&&hasApiMethod(api(),'publish_workflow_event')) {
      const next = {...submissionTasksRef.current,[task.response.submissionId]:task}
      if (replacing) delete next[replacing]
      submissionTasksRef.current=next
      setSubmissionTasks(submissionTasksRef.current)
      void call('publish_workflow_event',{kind:'submission-task-changed',task,replace_submission_id:replacing||undefined} satisfies WorkflowEvent)
      return
    }
    const merged:Record<string,SubmissionTask>={...submissionTasksRef.current,...loadSubmissionTasks(),[task.response.submissionId]:task}
    if (replacing) {
      delete merged[replacing]
      submissionPollsRef.current.delete(replacing)
    }
    const entries=Object.entries(merged)
      .sort((left,right)=>right[1].updatedAt-left[1].updatedAt)
    submissionTasksRef.current=Object.fromEntries(entries)
    syncSubmissionStatusSummary(submissionTasksRef.current)
    setSubmissionTasks(submissionTasksRef.current)
    try {persistSubmissionTasks(submissionTasksRef.current)} catch {}
  }
  const updateSubmissionTask = (raw:any, feature:string, sessionPath:string,
    pendingDecision?:PendingSubmissionDecision|null, observation?:{checked?:boolean;serverNow?:string;operationId?:string;retryPayload?:SubmissionRetryPayload;replaceSubmissionId?:string}) => {
    const submissionId = normalizeSubmissionResponse(raw).submissionId
    if (!submissionId) return normalizeSubmissionResponse(raw)
    const previous = loadSubmissionTasks()[submissionId] || submissionTasksRef.current[submissionId]
    const reconciled = reconcileSubmissionResponse(previous?.response,raw,
      pendingDecision===undefined?previous?.pendingDecision:pendingDecision||undefined)
    if (reconciled.stale) {
      if (observation?.operationId && observation.operationId!==previous?.operationId)
        setDeviceOperations(current=>current.filter(item=>item.id!==observation.operationId))
      return reconciled.response
    }
    const response = reconciled.response
    const operationId = previous?.operationId || observation?.operationId || `submission:${response.submissionId}`
    const updatedAt = Math.max(submissionActivityTime(previous,response,feature,sessionPath),
      observation?.operationId ? Date.now() : 0)
    const task:SubmissionTask = {
      response,feature,sessionPath:sessionPath||previous?.sessionPath||'',operationId,updatedAt,
      pendingDecision:reconciled.pendingDecision,
      retryPayload:observation?.retryPayload ?? previous?.retryPayload,
    }
    const serverPhase = normalizeSubmissionResponse(raw).status
    const serverDeadlineAt = serverPhase==='queued' ? raw?.queueDeadlineAt
      : serverPhase==='creating_bug' ? raw?.creationDeadlineAt : raw?.runDeadlineAt
    task.clientWait = reconcileSubmissionWait(previous,task,Date.now(),{...observation,
      serverNow:observation?.serverNow??raw?.serverNow,serverPhase,serverDeadlineAt:serverDeadlineAt||null})
    presentSubmissionTask(task)
    if (observation?.operationId && observation.operationId!==operationId)
      setDeviceOperations(current=>current.filter(item=>item.id!==observation.operationId))
    commitSubmissionTask(task,observation?.replaceSubmissionId)
    return response
  }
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
  useEffect(() => () => {
    ++clipRequestRef.current
    if (clipSearchTimerRef.current !== null) window.clearTimeout(clipSearchTimerRef.current)
  }, [])
  useEffect(() => {
    if (screenshotDialog) return listenForScreenshotFrames()
  }, [screenshotDialog])
  useEffect(() => () => {
    if (shot.startsWith('blob:')) URL.revokeObjectURL(shot)
  }, [shot])
  useEffect(() => {
    window.applyScreenshotStartupSelection = (captureId, rectangle) => {
      if (captureId !== screenshotCaptureId || !screenshotActive) return
      screenshotStartupSelectionRef.current = captureId
      setSelection(rectangle)
    }
    return () => { window.applyScreenshotStartupSelection = undefined }
  }, [screenshotCaptureId,screenshotActive])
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
      secondFrame = window.requestAnimationFrame(() => {
        resetClipboardScroll()
        if (clipboardDialog) clipSearchRef.current?.focus()
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [clipboardPopup,clipboardDialog])
  useEffect(() => {
    document.body.classList.toggle('webview-dialog-window', !!dialogMode)
    return () => document.body.classList.remove('webview-dialog-window')
  }, [dialogMode])
  const assetsEnabled=!dialogMode&&configReady&&config.device_assets_enabled===true
  const assets=useAssetQueue(assetsEnabled,androidDevices)
  const assetDialogOpen=!!assets.dialog&&!screenshotActive
  // 向原生宿主同步当前主视图标签与内容区/Aether 视口边界及圆角，驱动独立 WebView2 裁剪与定位。
  useEffect(() => {
    if (windowResizingRef.current) return
    const publishView = () => {
      if (windowResizingRef.current) return
      const main = document.querySelector<HTMLElement>(tab==='aether'?'.aether-viewport':'.main')
      const rect = main?.getBoundingClientRect()
      const cornerRadius=main&&rect&&tab==='aether'?(parseFloat(getComputedStyle(main).borderTopLeftRadius)||0)*rect.width/Math.max(1,main.offsetWidth):0
      window.chrome?.webview?.postMessage({
        kind:'app-view',
        view:assetDialogOpen?'device-assets':tab,
        bounds:rect ? {x:rect.x,y:rect.y,width:rect.width,height:rect.height} : null,
        cornerRadius,
      })
    }
    // 最小化或托盘状态下 requestAnimationFrame 可能暂停，直接通知宿主。
    if(assetDialogOpen)publishView()
    const frame = window.requestAnimationFrame(publishView)
    const viewport=document.querySelector('.aether-viewport')
    const observer=viewport?new ResizeObserver(publishView):null
    if(viewport)observer?.observe(viewport)
    window.addEventListener('resize',publishView)
    if (tab === 'settings' || tab === 'device' || tab === 'aether' || tab === 'pc-desktop') previousMainTabRef.current = tab
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize',publishView)
    }
  }, [tab,windowFullscreen,windowScale,windowResizing,config.theme,config.scene_theme,assetDialogOpen])
  useEffect(() => {
    if (tab !== 'settings' && tab !== 'device' && tab !== 'aether' && tab !== 'pc-desktop') return
    try { saveMainViewState({tab,settingsSection}) } catch {}
  },[tab,settingsSection])
  useEffect(() => {
    if (configReady && tab === 'device') setPhoneToolsActivated(true)
  },[configReady,tab])
  useEffect(() => {
    window.focusSearch = (reconnectDevice=false,targetView?:MainTab) => {
      const nextTab = targetView || previousMainTabRef.current
      setClipboardPopup(false)
      previousMainTabRef.current = nextTab
      setTab(nextTab)
      if (reconnectDevice && nextTab === 'device')
        setScreenMirrorReconnectKey(value=>value+1)
      if (!window.chrome?.webview) window.requestAnimationFrame(() => window.focus())
    }
    window.restoreMain = () => {
      document.body.classList.remove('screenshot-active', 'screenshot-closing')
      resetHistoryAction()
      setScreenshotActive(false)
      setHoverSelection(null)
      setClipboardPopup(false)
      setTab(previousMainTabRef.current)
    }
    window.openScreenshot = (url='', path='', frame) => {
      resetHistoryAction()
      const requestSerial = ++screenshotRequestSerialRef.current
      // 在异步抓取截图返回前先隐藏上一页画面，避免闪烁。
      document.body.classList.remove('screenshot-closing')
      document.body.classList.add('screenshot-active')
      const activate = (capture:any) => {
        if (requestSerial !== screenshotRequestSerialRef.current) return
        const data = typeof capture === 'string' ? capture : capture?.data || ''
        if (!data) {
          document.body.classList.remove('screenshot-active')
          return
        }
        setClipboardPopup(false)
        setScreenshotCaptureId(String(capture?.capture_id || ''))
        screenshotPaintedId.current = ''
        screenshotStartupSelectionRef.current = ''
        if (capture?.width && capture?.height)
          setImageSize({width:capture.width,height:capture.height})
        setShot(data)
        replaceAnnotations([])
        setDraft(null)
        setSelection(null)
        setSelectionDraft(null)
        setHoverSelection(null)
        setMode('select')
        setScreenshotHistoryId(typeof capture === 'string' ? '' : capture?.history_id || '')
        setScreenshotActive(true)
        setTab('screenshot')
        if (!screenshotDialog) void refreshScreenshotHistory()
      }
      if (url) activate({...frame, data:url, history_id:path})
      else void (async () => {
        const a = await waitForApi(3000)
        if (requestSerial !== screenshotRequestSerialRef.current) return
        if (!hasApiMethod(a, 'get_pending_screenshot')) {
          document.body.classList.remove('screenshot-active')
          return
        }
        try {
          const pending = await a.get_pending_screenshot()
          activate(pending)
        } catch {
          if (requestSerial === screenshotRequestSerialRef.current)
            document.body.classList.remove('screenshot-active')
        }
      })()
    }
    let active = true
    // 应用启动时补种桌面端默认 AI 提示词模板、拉取剪贴板与禅道连接状态。
    const loadInitialData = async () => {
      const a = await waitForApi()
      if (!active || !a) return
      try {
        let nextConfig = initialTheme.config as typeof config
        if (active && nextConfig && !dialogMode) {
          try {
            const seedKey = 'iris.pc-templates-seeded.v2'
            if (!window.localStorage.getItem(seedKey)) {
              const templates = normalizeAiPromptTemplates(nextConfig.ai_prompt_templates)
              const withPcTemplate = includePcAiPromptTemplate(templates)
              const hasBothTemplates = (items:AiPromptTemplate[]) =>
                [defaultPcAiPromptTemplate,defaultPcTeleprompterAiPromptTemplate].every(template =>
                  items.some(item => item.id===template.id || item.name===template.name))
              if (hasBothTemplates(templates))
                window.localStorage.setItem(seedKey, '1')
              else if (withPcTemplate !== templates && hasApiMethod(a, 'save_config')) {
                const saved = await a.save_config({ai_prompt_templates:withPcTemplate})
                if (Array.isArray(saved?.ai_prompt_templates)) {
                  nextConfig = {...nextConfig,ai_prompt_templates:saved.ai_prompt_templates}
                  if (hasBothTemplates(saved.ai_prompt_templates)) window.localStorage.setItem(seedKey, '1')
                }
              }
            }
          } catch {}
        }
        if (active && nextConfig) {
          setConfig(nextConfig)
          if (!dialogMode && !launchUpdatePreview) setTab(nextConfig.default_start_tab === 'pc-desktop' ? 'pc-desktop' : 'device')
          setDebugVersionDraft(String(nextConfig.current_version||'0.0.0'))
        }
      } catch {}
      if (active) setConfigReady(true)
      if (screenshotDialog) return
      if (clipboardDialog) return refreshClips()
      if (dialogMode) return
      await Promise.all([
        refreshUpdateState(a),
        refreshClips(),
        (async () => {
          const online = await refreshZentaoSession(a)
          if (active && online !== null) setZentaoConfigExpanded(!online)
        })(),
      ])
    }
    loadInitialData()
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (dialogMode) return
    const webview = window.chrome?.webview
    if (!webview) return
    const onMessage = (event:MessageEvent) => {
      const message = event.data as {kind?:string;state?:UpdateState} | undefined
      if (message?.kind === 'update-state-changed' && message.state?.status)
        acceptUpdateState(message.state)
    }
    webview.addEventListener('message', onMessage)
    return () => webview.removeEventListener('message', onMessage)
  }, [dialogMode])
  useEffect(() => {
    if (dialogMode) return
    let pending = false
    const refresh = async () => {
      if (pending) return
      pending = true
      try { await refreshUpdateState() }
      finally { pending = false }
    }
    void refresh()
    const active = updateState.status==='checking' || updateState.status==='downloading' || updateState.status==='applying' || manualUpdateDownloadRef.current
    if (!active) return
    const timer = window.setInterval(()=>void refresh(),updateState.status==='downloading'?500:1500)
    return () => window.clearInterval(timer)
  },[dialogMode,tab,updateState.status])
  useEffect(() => {
    if (!manualUpdateDownloadRef.current || updateState.status==='downloading') return
    manualUpdateDownloadRef.current = false
    if (updateState.status==='ready') setUpdateDialog('ready')
    if (updateState.status==='failed')
      showToast(updateState.message||'下载或校验更新包失败','error')
  },[updateState.status,updateState.message])
  useEffect(() => {
    if (updateDialog==='available' && updateState.status!=='available' && updateState.status!=='failed')
      setUpdateDialog(null)
  },[updateDialog,updateState.status])
  useEffect(() => {
    screenshotActiveRef.current = screenshotActive
    document.body.classList.toggle('screenshot-active', screenshotActive)
    return () => document.body.classList.remove('screenshot-active')
  }, [screenshotActive])
  useEffect(() => {
    if (screenshotActive) return
    if (hoverLookupTimerRef.current !== null) {
      window.clearTimeout(hoverLookupTimerRef.current)
      hoverLookupTimerRef.current = null
    }
    hoverPointRef.current = null
    hoverLookupBusyRef.current = false
    interactionRef.current = null
    pointerDownAutoSelectionRef.current = null
    pointerMovedRef.current = false
  }, [screenshotActive])
  useEffect(() => {
    if (!screenshotActive) return
    const onResize = () => {
      setViewport({width:window.innerWidth,height:window.innerHeight})
      window.requestAnimationFrame(updateCanvasFrame)
    }
    window.addEventListener('resize', onResize)
    onResize()
    window.requestAnimationFrame(updateCanvasFrame)
    return () => {
      window.removeEventListener('resize', onResize)
    }
  }, [screenshotActive])
  useEffect(() => {
    if (!screenshotActive) return
    const onAnnotationShortcut = (event:KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || screenshotActionBusy) return
      if (event.key==='Escape') {
        event.preventDefault()
        if(event.repeat) return
        if (textEditorPoint || edit.index>=0) resetAnnotationEdit()
        else void finishScreenshot()
        return
      }
      if (event.target===textEditorRef.current || historyAction) return
      if (event.key==='Delete' && edit.index>=0) {
        event.preventDefault()
        edit.remove()
        cancelText()
        return
      }
      if (!(event.ctrlKey || event.metaKey) || !['z','y'].includes(event.key.toLowerCase())) return
      event.preventDefault()
      if (event.key.toLowerCase()==='z' && event.shiftKey) redoAnnotations()
      else if (event.key.toLowerCase()==='z') undoAnnotations()
      else redoAnnotations()
    }
    window.addEventListener('keydown',onAnnotationShortcut)
    return () => window.removeEventListener('keydown',onAnnotationShortcut)
  },[screenshotActive,edit.index,annotations,textEditorPoint,historyAction,screenshotActionBusy])
  useEffect(() => {
    if (!logRecordsDialog || recordsWindow) return
    const closeLogRecords = (event:KeyboardEvent) => {
      if (event.key !== 'Escape' || logRecordsBusy || submissionDecisionDialog || noTicketDetail) return
      event.preventDefault()
      setLogRecordsDialog(false)
    }
    window.addEventListener('keydown',closeLogRecords)
    return () => window.removeEventListener('keydown',closeLogRecords)
  },[logRecordsDialog,logRecordsBusy,recordsWindow,submissionDecisionDialog,noTicketDetail])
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
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvasReady || !canvas) return
    if (!shot) {
      paintedFrame.current = null
      // 独立窗口预先挂载编辑器，关闭后丢弃画布像素，不保留上一张桌面。
      if (screenshotDialog) {
        canvas.width = canvas.height = 1
        canvas.getContext('2d', {alpha:false})
      }
      return
    }
    const render = () => {
      const image = imageRef.current
      const ctx = canvas.getContext('2d', {alpha:false})
      if (!image || !ctx) return
      paintedFrame.current = paintScreenshot(ctx, image, selectionDraft || selection, edit.visible, draft, paintedFrame.current)
      if (screenshotDialog && screenshotActive && screenshotCaptureId && screenshotPaintedId.current !== screenshotCaptureId) {
        // 直接从首次绘制安排交接，避免为通知宿主再渲染一次整个应用。
        screenshotPaintedId.current = screenshotCaptureId
        window.requestAnimationFrame(() => window.setTimeout(() => {
          if (screenshotPaintedId.current !== screenshotCaptureId || imageSourceRef.current !== shot) return
          window.chrome?.webview?.postMessage({
            kind:'screenshot-frame-ready',dialog_id:dialogId,capture_id:screenshotCaptureId,
          })
          void refreshScreenshotHistory()
        }))
      }
      if (screenshotStartupSelectionRef.current === screenshotCaptureId && screenshotCaptureId) {
        screenshotStartupSelectionRef.current = ''
        const captureId = screenshotCaptureId
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          window.chrome?.webview?.postMessage({kind:'screenshot-preview-selection-ready',dialog_id:dialogId,capture_id:captureId})
        }))
      }
    }
    if (imageSourceRef.current !== shot || !imageRef.current) {
      const image = new Image()
      imageSourceRef.current = shot
      imageRef.current = null
      image.onload = () => {
        if (imageSourceRef.current === shot) {
          imageRef.current = image
          if (image.naturalWidth !== imageSize.width || image.naturalHeight !== imageSize.height)
            setImageSize({width:image.naturalWidth,height:image.naturalHeight})
          render()
          window.requestAnimationFrame(updateCanvasFrame)
        }
      }
      image.onerror = () => {
        if (imageSourceRef.current !== shot) return
        if (shot.startsWith('blob:')) {
          window.openScreenshot?.()
          return
        }
        window.chrome?.webview?.postMessage({
          kind:'screenshot-frame-failed',dialog_id:dialogId,capture_id:screenshotCaptureId,
        })
        resetHistoryAction()
        setScreenshotActive(false)
      }
      image.src = shot
    } else {
      render()
    }
  }, [canvasReady, shot, edit.visible, draft, selection, selectionDraft, imageSize, screenshotActive, screenshotCaptureId])
  const selectedDevice = androidDevices.find(device => device.serial === selectedDeviceSerial) || null
  const isIosDevice = selectedDevice?.platform === 'ios'
  const selectedDeviceName = selectedDevice?.model?.trim() || selectedDevice?.product?.trim() ||
    selectedDevice?.serial || dialogDeviceName || '当前设备'
  const deviceReady = selectedDevice?.state === 'device'
  const manualRevision=selectedDevice?.connection_revision??0
  const [embeddedRequest,setEmbeddedRequest]=useState('')
  const [manualScreenBusy,setManualScreenBusy]=useState(false)
  const manualKey=assetsEnabled&&deviceReady&&tab==='device'&&!config.separate_screen_mode
    ?JSON.stringify([selectedDeviceSerial,manualRevision]):''
  const embeddedRequested=!!manualKey&&embeddedRequest===manualKey
  const allowMirror=!assetsEnabled||embeddedRequested
  useEffect(()=>{if(embeddedRequest!==manualKey)setEmbeddedRequest('')},[manualKey,embeddedRequest])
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
  const linkedReview = !!monitorPreviousSubmissionId && !!monitorAiSupplement.trim()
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
    const requestId = ++monitorPreconditionRequestRef.current
    if (monitorDialog!=='ai-report' || !monitorSession || monitorSession.screenshot_only || linkedReview) {
      monitorRestoredPreconditionRef.current = null
      setMonitorPreconditionVisible(false)
      setMonitorPreconditionTestVersion('')
      setMonitorPreconditionOsVersion('')
      return
    }
    const restored = monitorRestoredPreconditionRef.current
    if (restored) {
      monitorRestoredPreconditionRef.current = null
      setMonitorPreconditionVisible(true)
      setMonitorPreconditionTestVersion(restored.testVersion)
      setMonitorPreconditionOsVersion(restored.osVersion)
      return
    }
    const templateName = String(monitorAiTemplate?.name||'').trim()
    const serial = selectedDeviceSerial
    if (!serial || !templateName) {
      setMonitorPreconditionVisible(false)
      setMonitorPreconditionTestVersion('')
      setMonitorPreconditionOsVersion('')
      return
    }
    setMonitorPreconditionVisible(false)
    setMonitorPreconditionTestVersion('')
    setMonitorPreconditionOsVersion('')
    let cancelled = false
    void call('get_android_submission_precondition', serial, templateName).then((result:any) => {
      if (cancelled || requestId !== monitorPreconditionRequestRef.current) return
      const normalized = result?.ok && result?.matched ? normalizeSubmissionPrecondition(result) : null
      if (!normalized) {
        setMonitorPreconditionVisible(false)
        setMonitorPreconditionTestVersion('')
        setMonitorPreconditionOsVersion('')
        return
      }
      setMonitorPreconditionVisible(true)
      setMonitorPreconditionTestVersion(normalized.testVersion)
      setMonitorPreconditionOsVersion(normalized.osVersion)
    }).catch(() => {
      if (cancelled || requestId !== monitorPreconditionRequestRef.current) return
      setMonitorPreconditionVisible(false)
      setMonitorPreconditionTestVersion('')
      setMonitorPreconditionOsVersion('')
    })
    return () => { cancelled = true }
  },[monitorDialog, monitorSession?.screenshot_only, monitorSession?.session_id, linkedReview, selectedDeviceSerial, monitorAiTemplateId, monitorAiTemplate?.name])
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
    snapshotEnabled:monitorIncludeDefectFrame,
    sessionKey:monitorFrameSessionKey,segment:monitorPreviewSegment,
    second:monitorDefectSecond,confirmedSecond:monitorConfirmedSecond,
    interacting:monitorTimelineInteracting,
  })
  const monitorPreviewState=monitorFrames.state
  const currentMonitorDefectFrame=monitorFrames.snapshot?.key.startsWith(`${monitorFrameSessionKey}|`)
    ? monitorFrames.snapshot : null
  const monitorActualImages = monitorSupplementalImages.filter(item=>item.role==='defect_screenshot')
  const monitorActualImageCount=actualResultImageCount(monitorSupplementalImages,
    monitorIncludeDefectFrame&&!monitorSession?.screenshot_only,!!monitorPreviewSegment)
  const monitorActualImagesMissing=monitorActualImageCount===0
  const monitorExpectedImages = monitorSupplementalImages.filter(item=>item.role==='expected_screenshot')
  const monitorScreenshotPreview = monitorActualImages.find(item=>item.path===monitorSession?.screenshot_path) || monitorActualImages[0] || null
  const openMonitorFrameInViewer = async () => {
    const video=monitorPreviewRef.current
    if(monitorTimelineInteracting||monitorPreviewState!=='ready'||
      (monitorIncludeDefectFrame?(!currentMonitorDefectFrame||currentMonitorDefectFrame.key!==monitorFrameKey):
        (!video||video.seeking||video.readyState<2))){
      showToast('当前帧仍在定位，请稍后重试')
      return
    }
    let temporary:ReturnType<typeof captureFrameSnapshot>|null=null
    try{
      // 临时查看已移除的默认缺陷帧，不将其重新加入提单附件列表。
      const snapshot=monitorIncludeDefectFrame?currentMonitorDefectFrame!:
        (temporary=captureFrameSnapshot(video!,monitorFrameKey,monitorConfirmedSecond,video!.currentTime))
      const data=await encodeFrameSnapshot(snapshot)
      const result=await call('open_monitor_frame',data,snapshot.second)
      if(result&&result.ok===false)showToast(result.message||'无法用系统图片查看器打开当前帧','error')
    }catch(error){showToast(error instanceof Error?error.message:'无法生成当前帧','error')}
    finally{releaseFrameSnapshot(temporary)}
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
    if (!dialogMode || !configReady || !dialogId || screenshotDialog) return
    let selector = ''
    if (clipboardDialog) selector = '.app-shell.clipboard-popup .clipboard-view'
    else if (clipboardClearWindow) selector = '.cache-clear-dialog-window'
    else if (iosScreenWindow) selector = '.ios-screen-window'
    else if (submissionDecisionWindow) {
      if (!submissionDecisionDialog) return
      selector = '.submission-decision-window'
    } else if (recordsWindow) {
      if (!(submissionRecordsWindow ? submissionRecordsOpen : logRecordsDialog)) return
      selector = '.records-window-backdrop .device-log-record-panel'
    } else if (monitorDialog && monitorSession) {
      selector = '.monitor-dialog-window'
    } else return

    let disposed = false
    let firstFrame = 0
    let secondFrame = 0
    let fallbackTimer = 0
    let observer: MutationObserver | null = null
    const notifyWhenReady = () => {
      if (disposed || !document.querySelector(selector)) return false
      observer?.disconnect()
      observer = null
      let sent = false
      const sendReady = () => {
        if (disposed || sent) return
        sent = true
        window.cancelAnimationFrame(firstFrame)
        window.cancelAnimationFrame(secondFrame)
        window.clearTimeout(fallbackTimer)
        if (document.querySelector(selector))
          window.chrome?.webview?.postMessage({kind:'webview-dialog-ready',dialog_id:dialogId})
      }
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(sendReady)
      })
      // 窗口在后台或被遮挡时 Chromium 可能暂停 rAF；兜底定时器确保仍按时通知宿主取消遮罩并置前。
      fallbackTimer = window.setTimeout(sendReady, 180)
      return true
    }
    if (!notifyWhenReady()) {
      observer = new MutationObserver(() => {
        void notifyWhenReady()
      })
      observer.observe(document.body, {childList:true, subtree:true})
    }
    return () => {
      disposed = true
      observer?.disconnect()
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
      window.clearTimeout(fallbackTimer)
    }
  },[dialogMode,clipboardDialog,clipboardClearWindow,iosScreenWindow,screenshotDialog,submissionDecisionWindow,dialogId,configReady,monitorDialog,!!monitorSession,recordsWindow,submissionRecordsWindow,submissionRecordsOpen,logRecordsDialog,!!submissionDecisionDialog])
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
        } else if (context.selected_device_serial) {
          selectedDeviceSerialRef.current=String(context.selected_device_serial)
          setSelectedDeviceSerial(String(context.selected_device_serial))
        }
        setDialogDeviceName(String(context.device_name || device?.model || device?.product || ''))
        if (iosScreenWindow && context.screen_state) {
          setIosScreenInitialState(context.screen_state as Partial<ScreenMirrorState>)
        }
        if (Array.isArray(context.android_log_apps))
          setConfig(current => ({...current,android_log_apps:context.android_log_apps}))
        if (context.session) {
          setMonitorSession(context.session as MonitorTask)
          setMonitorIncludeDefectFrame(context.include_defect_frame!==false)
        }
        if (context.analysis_record_id !== undefined)
          setMonitorAnalysisRecordId(String(context.analysis_record_id || ''))
        if (context.previous_submission_id !== undefined)
          setMonitorPreviousSubmissionId(String(context.previous_submission_id || ''))
        if (context.retry_source_submission_id !== undefined)
          monitorRetrySourceSubmissionIdRef.current = String(context.retry_source_submission_id || '')
        if (context.template_id) setMonitorAiTemplateId(String(context.template_id))
        if (context.system_prompt) monitorRestoredSystemPromptRef.current = String(context.system_prompt)
        if (context.precondition) monitorRestoredPreconditionRef.current = normalizeSubmissionPrecondition(context.precondition)
        if (context.additional_context !== undefined) setMonitorAiSupplement(String(context.additional_context || ''))
        if (Array.isArray(context.supplemental_images)) {
          setMonitorSupplementalImages(context.supplemental_images
            .map((item:any) => normalizeSupplementalImage(item))
            .filter((item:SupplementalImage|null):item is SupplementalImage => item !== null))
        }
        if (submissionDecisionWindow && context.response) {
          const response = normalizeSubmissionResponse(context.response)
          const decision:SubmissionDecisionDialog = {
            recordId:String(context.record_id||response.submissionId||''),
            title:String(context.title||'AI 一键提单'),
            startedAt:String(context.started_at||response.receivedAt||''),
            response,
          }
          setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[response.submissionId]||'')
          setSubmissionDecisionDraft(response)
          setSubmissionDecisionDialog(decision)
          return
        }
        if (context.defect_second !== undefined)
          setMonitorTimelinePosition(normalizeMonitorSecond(Number(context.defect_second) || 0))
        if (submissionRecordsWindow) {
          setSubmissionRecordsOpen(true)
        } else if (deviceLogsWindow) {
          setLogRecordsDialog(true)
        } else if (dialogMode === 'monitor-confirm') {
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
      if (message.dialog_type === 'submission-records'&&message.dialog_id===submissionRecordsWindowIdRef.current) setSubmissionRecordsOpen(false)
      if (message.dialog_type === 'ios-screen') {
        if (message.dialog_id === iosScreenWindowIdRef.current) setIosScreenWindow('')
        if (result.action === 'closed' || result.action === 'cancel') {
          iosScreenClosedByUserRef.current = selectedDeviceSerialRef.current
        }
      }
      if (message.dialog_type === 'monitor-confirm' || message.dialog_type === 'monitor-report') {
        if (message.kind==='webview-dialog-progress') {
          if (result.operation_id) upsertDeviceOperation({
            id:String(result.operation_id),feature:String(result.feature||'AI 一键提单'),
            message:String(result.message||'正在提交日志与附件'),status:'info',path:String(result.session_path||''),
            time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
          })
          return
        }
        const submission = result.submission
        const submissionId = String(submission?.submissionId || submission?.submission_id || result.submission_id || '')
        if (submissionId) {
          const feature = String(result.feature || 'AI 一键提单')
          const sessionPath = String(result.session_path || submission?.session_path || submission?.path || '')
          const response = updateSubmissionTask(submission || result, feature, sessionPath,undefined,
            {
              operationId:String(result.operation_id||''),
              retryPayload:result.retry_payload as SubmissionRetryPayload|undefined,
              replaceSubmissionId:String(result.retry_source_submission_id||'')||undefined,
            })
          if (response.status === 'failed')
            setSubmissionNotice(submissionPresentation(response, sessionPath).message)
          if (pendingSubmissionStatuses.has(response.status))
            void pollPhoneMonitorAnalysis(response.submissionId, sessionPath, feature, response.analysis_endpoint)
        } else if (result.action === 'error' && result.message) {
          const feature = String(result.feature || 'AI 一键提单')
          const sessionPath = String(result.session_path || '')
          upsertDeviceOperation({
            id:String(result.operation_id||`submission-error:${Date.now()}`),
            feature,
            message:String(result.message),
            status:'error',
            path:sessionPath || undefined,
            time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
          })
          setSubmissionNotice(String(result.message))
        } else if (result.operation_id) {
          setDeviceOperations(current=>current.filter(item=>item.id!==result.operation_id))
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
    if (windowLayoutTransitionRef.current) return
    windowLayoutTransitionRef.current = true
    setWindowLayoutTransition(true)
    let transitionId = ''
    try {
      const shell = document.querySelector<HTMLElement>('.app-shell:not(.dialog-shell)')
      const background = getComputedStyle(shell || document.documentElement).getPropertyValue('--df-color-page').trim()
      const result = await call('toggle_fullscreen', {
        background,
        reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      })
      if (!result?.ok || typeof result.fullscreen!=='boolean') {
        if (result?.message) showToast(result.message)
        return
      }
      transitionId = String(result.transition_id || '')
      flushSync(() => {
        setWindowScale(result.fullscreen?Math.max(1,Number(result.scale)||1):1)
        setWindowFullscreen(result.fullscreen)
      })
      await waitForWindowViewport(result.width,result.height)
    } catch (error) {
      showToast(error instanceof Error ? error.message : '窗口切换失败','error')
    } finally {
      if (transitionId) await call('complete_window_transition', transitionId)
      windowLayoutTransitionRef.current = false
      setWindowLayoutTransition(false)
    }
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
    if (dialogMode || !configReady || !phoneToolsActivated) return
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
  },[dialogMode,configReady,phoneToolsActivated,config.separate_screen_mode])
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
    const precondition = response.submissionSource !== 'pc_log'
      ? normalizeSubmissionPrecondition(response.editedPrecondition ?? response.precondition)
      : null
    setSubmissionDecisionPreconditionVisible(!!precondition)
    setSubmissionDecisionTestVersion(precondition?.testVersion || '')
    setSubmissionDecisionOsVersion(precondition?.osVersion || '')
  }
  const closeSubmissionDecision = () => {
    if (submissionDecisionWindow) {
      void closeNativeDialog({action:'closed'})
      return
    }
    const restoreRecords = submissionRecordsRestoreRef.current
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionDialog(null)
    if (restoreRecords) setSubmissionRecordsOpen(true)
  }
  const closeEmbeddedRecords = () => {
    ++submissionFeedbackOpenRequestRef.current
    feedbackPendingRef.current = ''
    setFeedbackPending('')
    setSubmissionRecordsOpen(false)
  }
  const [openingRecords,openSubmissionRecords] = usePendingAction(async () => {
    if (!nativeRecordsAvailable) {setSubmissionRecordsOpen(current=>!current);return}
    const opened=await call('open_webview_dialog','submission-records',{})
    if (opened?.ok) {
      submissionRecordsWindowIdRef.current=String(opened.dialog_id||'')
      setSubmissionRecordsOpen(true)
    }
    else showToast(opened?.message||'无法打开提单记录','error')
  })
  const openStandaloneSubmissionDecision = async (dialog:SubmissionDecisionDialog) => {
    if (!nativeRecordsAvailable) return false
    const opened = await call('open_webview_dialog','submission-decision',{
      record_id:dialog.recordId,
      title:dialog.title,
      started_at:dialog.startedAt,
      response:dialog.response,
    })
    if (opened?.ok) return true
    showToast(opened?.message||'无法打开禅道回显窗口','error')
    return false
  }
  const openSubmissionDecision = async (record:DeviceLogRecord, response:SubmissionResponse) => {
    if (response.echo===false) return
    const dialog:SubmissionDecisionDialog = {
      recordId:record.id,
      title:record.kind==='monitor'?'手机监听':androidLogApps.find(item=>item.package===record.application)?.name||record.application||'日志记录',
      startedAt:record.started_at,
      response,
    }
    if (await openStandaloneSubmissionDecision(dialog)) return
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[response.submissionId]||'')
    setSubmissionDecisionDraft(response)
    setSubmissionDecisionDialog(dialog)
  }
  const openSubmissionFeedback = async (submissionId:string,analysisEndpoint='',targetTab:MainTab='device',queryMethod='get_android_monitor_analysis') => {
    if (!submissionId || submissionDecisionBusy || feedbackPendingRef.current===submissionId) return
    const request = ++submissionFeedbackOpenRequestRef.current
    feedbackPendingRef.current = submissionId
    setFeedbackPending(submissionId)
    try {
      await loadSubmissionFeedback(request,submissionId,analysisEndpoint,targetTab,queryMethod)
    } finally {
      if (request===submissionFeedbackOpenRequestRef.current) {
        feedbackPendingRef.current = ''
        setFeedbackPending('')
      }
    }
  }
  const loadSubmissionFeedback = async (request:number,submissionId:string,analysisEndpoint:string,targetTab:MainTab,queryMethod:string) => {
    const task = submissionTasks[submissionId] || loadSubmissionTasks()[submissionId]
    let response = task?.response
    if (response?.submissionSource === 'pc_log') {
      targetTab = 'pc-desktop'
      queryMethod = 'get_pc_log_analysis'
    }
    if (response?.echo===false) return
    const needsPcAttachments = response?.submissionSource === 'pc_log' && !Array.isArray(response.attachments)
    if (!response?.analysis || needsPcAttachments) {
      const result = await callSubmission(queryMethod,submissionId,
        analysisEndpoint||response?.analysis_endpoint||'')
      if (request!==submissionFeedbackOpenRequestRef.current) return
      if (!result?.ok) {
        if (!response?.analysis) {
          showToast(result?.message||'无法读取这条禅道回显记录','error')
          return
        }
        showToast('暂时无法核对服务端附件清单','error')
      } else {
        const feedbackKey = submissionFeedbackKey(normalizeSubmissionResponse(result))
        if (feedbackKey) notifiedSubmissionFeedbackRef.current!.add(feedbackKey)
        response = updateSubmissionTask(result,task?.feature||'AI 一键提单',task?.sessionPath||'',undefined,{checked:true,serverNow:result.serverNow})
      }
    }
    if (response?.echo===false) return
    if (!response?.analysis) {
      showToast('这条任务暂未返回分析结果','error')
      return
    }
    setClipboardPopup(false)
    setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[submissionId]||'')
    const dialog:SubmissionDecisionDialog = {
      recordId:submissionId,title:task?.feature||'AI 一键提单',
      startedAt:response.receivedAt||'',
      response:{...response,path:response.path||task?.sessionPath||''},
    }
    if (await openStandaloneSubmissionDecision(dialog) || request!==submissionFeedbackOpenRequestRef.current) return
    setTab(targetTab)
    if (!nativeRecordsAvailable && submissionRecordsOpen) {
      submissionRecordsRestoreRef.current = true
      setSubmissionRecordsOpen(false)
    }
    setSubmissionDecisionDraft(dialog.response)
    setSubmissionDecisionDialog(dialog)
  }
  const submitPcLogAnalysis = async (options:PcSubmissionOptions, replaceSubmissionId?:string) => {
    const result = await callSubmission('submit_pc_log_analysis',options)
    const sessionPath = `pc-log:${String(options.snapshot_id || '')}`
    const feature = 'PC 日志 AI 提单'
    const operationId = `submission-request:${Date.now()}-${Math.random().toString(16).slice(2)}`
    const retryPayload:SubmissionRetryPayload = {kind:'pc_log',options}
    if (!result?.ok) {
      const message = String(result?.message || '提交 AI 分析失败')
      const failedSubmissionId = String(result?.submissionId || result?.submission_id || operationId)
      updateSubmissionTask({
        ...(result && typeof result === 'object' ? result : {}),
        submissionId:failedSubmissionId,submission_id:failedSubmissionId,
        submission_source:'pc_log',submissionSource:'pc_log',
        status:'failed',analysis_status:'failed',
        error:String(result?.error || message),message,
        requestedProduct:{name:options.project_name},
      },feature,sessionPath,undefined,{operationId,retryPayload,replaceSubmissionId})
      throw new Error(message)
    }
    const submissionId = String(result.submissionId || result.submission_id || '')
    if (!submissionId) throw new Error('AI 分析接口未返回任务标识')
    const response = updateSubmissionTask({...result,submissionId,submission_source:'pc_log',submissionSource:'pc_log',
      requestedProduct:{name:options.project_name}},feature,sessionPath,undefined,{operationId,retryPayload,replaceSubmissionId})
    if (requiresSubmissionConfirmation(response)) {
      await openSubmissionFeedback(submissionId,response.analysis_endpoint||'', 'pc-desktop', 'get_pc_log_analysis')
      return
    }
    if (pendingSubmissionStatuses.has(response.status))
      void pollPhoneMonitorAnalysis(submissionId,sessionPath,feature,response.analysis_endpoint||'', 'get_pc_log_analysis', next => {
        if (requiresSubmissionConfirmation(next))
          void openSubmissionFeedback(submissionId,next.analysis_endpoint||'', 'pc-desktop', 'get_pc_log_analysis')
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
  const confirmSubmissionDecision = async (action:'create_bug'|'reanalyze',pcReview?:ReturnType<typeof preparePcConfirmationReview>|null) => {
    const current = submissionDecisionDialog
    if (!current || submissionDecisionBusy) return
    const response = current.response
    const isPcSubmission = response.submissionSource === 'pc_log'
    if (isPcSubmission && action === 'create_bug' && (!pcReview?.ok || pcReview.productId!==response.product?.id)) {
      showToast(pcReview?.ok?'禅道产品校验失败':pcReview?.reason||'请先核对 PC 提单草稿','error')
      return
    }
    if (!requiresSubmissionConfirmation(response)) return
    if (action==='create_bug' && !isPcSubmission) {
      const errors = submissionConfirmationErrors(response, {
        steps:submissionDecisionSteps, expectedResult:submissionDecisionExpectedResult,
        actualResult:submissionDecisionActualResult,
        precondition:submissionDecisionPreconditionVisible
          ? {visible:true, testVersion:submissionDecisionTestVersion, osVersion:submissionDecisionOsVersion}
          : undefined,
      })
      if (errors.length) {
        showToast(`无法确认提单：${errors.join('；')}`,'error')
        return
      }
    }
    const analysisRevision = Number(response.analysisRevision)
    if (!response.submissionId || !Number.isInteger(analysisRevision) || analysisRevision<=0) {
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
      `iris-${action}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    let editedSteps:string[]|null = null
    let editedExpectedResult:string|null = null
    let editedActualResult:string|null = null
    let editedPrecondition:SubmissionPrecondition|null = null
    if (action==='create_bug' && isPcSubmission && pcReview?.ok) {
      editedSteps = pcReview.editedSteps
      editedActualResult = pcReview.editedActualResult
      editedExpectedResult = pcReview.editedExpectedResult
    }
    if (action==='create_bug' && !isPcSubmission) {
      const originalSteps = (response.analysis?.steps||[]).map(step=>String(step ?? ''))
      const draftSteps = submissionDecisionSteps.map(step=>String(step ?? ''))
      const normalizedSteps = draftSteps.map(step=>step.trim())
      while (normalizedSteps.length>0 && !normalizedSteps[normalizedSteps.length-1]) normalizedSteps.pop()
      const normalizedActualResult = String(submissionDecisionActualResult||'')
      const normalizedExpectedResult = String(submissionDecisionExpectedResult||'')
      // 先比较未 trim 的原始草稿：提前 trim 会把 AI 返回的无害空白误判为人工修改，从而给未改动确认请求附加 editedSteps。
      const stepsChanged = JSON.stringify(draftSteps)!==JSON.stringify(originalSteps)
      const expectedResultChanged = normalizedExpectedResult!==String(response.analysis?.expectedResult||'')
      const actualResultChanged = normalizedActualResult!==String(response.analysis?.actualResult||'')
      editedSteps = stepsChanged ? normalizedSteps : null
      editedExpectedResult = expectedResultChanged ? normalizedExpectedResult : null
      // 当操作步骤数量或顺序发生变化时，必须同步携带当前实际结果，便于服务端对齐“第 N 步”等引用。
      editedActualResult = stepsChanged||actualResultChanged ? normalizedActualResult : null
      if (submissionDecisionPreconditionVisible) {
        const draftPrecondition = normalizeSubmissionPrecondition({
          testVersion:submissionDecisionTestVersion,
          osVersion:submissionDecisionOsVersion,
        })
        const originalPrecondition = normalizeSubmissionPrecondition(
          response.editedPrecondition ?? response.precondition,
        )
        const preconditionChanged = draftPrecondition && (
          !originalPrecondition ||
          draftPrecondition.testVersion !== originalPrecondition.testVersion ||
          draftPrecondition.osVersion !== originalPrecondition.osVersion
        )
        editedPrecondition = preconditionChanged ? draftPrecondition : null
      }
    }
    submissionDecisionRequestIdsRef.current[requestKey] = requestId
    if (action==='reanalyze') submissionDecisionRemarksRef.current[response.submissionId] = remark
    setSubmissionDecisionBusy(action)
    submissionRecordsRestoreRef.current = false
    if (!submissionDecisionWindow) setSubmissionDecisionDialog(null)
    setSubmissionDecisionRemark('')
    // 发起下一次决策请求前先使旧的在途轮询失效，避免旧响应覆盖乐观进度或新 revision。
    submissionPollsRef.current.delete(response.submissionId)
    const sessionPath = response.path||submissionTasksRef.current[response.submissionId]?.sessionPath||''
    const pendingStatus = action==='reanalyze'?'reanalyzing':'creating_bug'
    updateSubmissionTask({...response,status:pendingStatus,analysis_status:pendingStatus,
      decisionStatus:pendingStatus,outcome:undefined,serverNow:undefined,runDeadlineAt:undefined,
      creationDeadlineAt:undefined,phaseStartedAt:undefined,startedAt:undefined},current.title,sessionPath,
      {action,analysisRevision,requestId,startedAt:Date.now()})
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
      const result = isPcSubmission
        ? action==='reanalyze'
          ? await callSubmission('reanalyze_pc_log_analysis', response.submissionId, requestId,
              analysisRevision, remark, response.analysis_endpoint||'')
          : await callSubmission('confirm_pc_log_analysis', response.submissionId, requestId,
              analysisRevision, response.analysis_endpoint||'', editedSteps, editedActualResult,
              editedExpectedResult, pcReview!.ok && pcReview!.productId, pcReview!.ok && pcReview!.assigneeAccount)
        : await callSubmission('confirm_android_monitor_analysis', response.submissionId, action, requestId,
            analysisRevision, action==='reanalyze'?remark:'', response.analysis_endpoint||'',
            editedSteps, editedActualResult, editedExpectedResult, editedPrecondition)
      if (!result?.ok) {
        if (Number(result?.http_status)===409) {
          const refreshed = await callSubmission(isPcSubmission?'get_pc_log_analysis':'get_android_monitor_analysis',
            response.submissionId, response.analysis_endpoint)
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
        if (requiresSubmissionConfirmation(next)) {
          setSubmissionDecisionDraft(next)
          setSubmissionDecisionDialog({...current,response:{...next,path:next.path||sessionPath}})
        } else if (submissionDecisionWindow) {
          await closeNativeDialog({action:'reanalyzed'})
        }
      } else {
        const presentation = submissionPresentation(next,sessionPath)
        showToast(presentation.message,presentation.status==='error'?'error':'default')
        if (submissionDecisionWindow && presentation.status!=='error')
          await closeNativeDialog({action:'submitted',decision:action})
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
  const cancelClipQuery = () => {
    ++clipRequestRef.current
    if (clipSearchTimerRef.current !== null) window.clearTimeout(clipSearchTimerRef.current)
    clipSearchTimerRef.current = null
  }
  const refreshClips = async () => {
    cancelClipQuery()
    const requestId = clipRequestRef.current
    setClipStatus('loading')
    const result = await call('get_clipboard_history',clipQueryRef.current)
    if (requestId !== clipRequestRef.current) return
    if (!Array.isArray(result)) {
      setClipStatus('error')
      return
    }
    setClips(result)
    setClipStatus('ready')
  }
  const scheduleClipSearch = (query:string) => {
    cancelClipQuery()
    clipQueryRef.current = query
    setClipQuery(query)
    setClipStatus('loading')
    if (!query) return void refreshClips()
    clipSearchTimerRef.current = window.setTimeout(refreshClips,180)
  }
  const openClipboardClearConfirm = () => {
    if (clipboardDialog && nativeRecordsAvailable) {
      void call('open_webview_dialog', 'clipboard-clear', {})
      return
    }
    setClipboardClearDialog(true)
  }
  const closeClipboardClear = () => {
    if (clipboardClearWindow) {
      void closeNativeDialog({ action: 'closed' })
      return
    }
    setClipboardClearDialog(false)
  }
  const clearClipboardHistory = async () => {
    if (clipboardClearBusy) return
    setClipboardClearBusy(true)
    try {
      const result = await call('clear_clipboard_history')
      if (result?.ok) {
        if (clipboardClearWindow) {
          void closeNativeDialog({ action: 'cleared' })
          return
        }
        cancelClipQuery()
        setClips([])
        setClipStatus('ready')
        setClipboardClearDialog(false)
        showToast('剪贴板历史已清空')
      } else if (result?.message) showToast(result.message, 'error')
    } finally {
      setClipboardClearBusy(false)
    }
  }
  useEffect(() => {
    const webview = window.chrome?.webview
    if (!webview) return
    const handleMessage = (event:MessageEvent) => {
      const message = event.data || {}
      if (message.kind === 'clipboard-updated' && tab === 'clipboard') void refreshClips()
      if (message.kind === 'config-updated' && message.config && typeof message.config === 'object') {
        themeManager.receiveExternal(message.config)
        setConfig(current => ({...current, ...message.config}))
      }
    }
    webview.addEventListener('message',handleMessage)
    return () => webview.removeEventListener('message',handleMessage)
  }, [tab,clipboardPopup])
  const refreshScreenshotHistory = async () => {
    const request = ++historyListRequest.current
    setHistoryStatus('loading')
    const r = await call('get_screenshot_history')
    if (request!==historyListRequest.current) return
    if (Array.isArray(r)) setScreenshotHistory(r)
    setHistoryStatus(Array.isArray(r)?'ready':'error')
  }
  const {refresh:refreshDeviceToolState,visible:devicePageVisible,appFocused:irisAppFocused,resizing:hostWindowResizing}=useDeviceToolStateSync({
    enabled:!dialogMode&&configReady&&tab==='device',
    read:async()=>{
      if(!dialogMode)void refreshAndroidDevices(true)
      return await call('get_device_tool_state') as DeviceToolState|null
    },
    apply:state=>{
      setDeviceToolState(state)
      if(state.external_scrcpy)applyExternalScrcpyState(state.external_scrcpy)
    },
  })
  windowResizingRef.current = hostWindowResizing
  useEffect(() => {
    setWindowResizing(hostWindowResizing)
  }, [hostWindowResizing])
  const refreshDeviceLogRecords = async (serial=selectedDeviceSerial) => {
    const request=++logRecordsRequestRef.current
    if (!serial) {
      setDeviceLogRecords([])
      setSelectedLogRecordIds([])
      setLogRecordsLoading(false)
      return
    }
    setLogRecordsLoading(true)
    const result = await call('get_android_log_records',serial)
    if(request!==logRecordsRequestRef.current||serial!==selectedDeviceSerialRef.current) return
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
  const [openingLogs,openDeviceLogRecords] = usePendingAction(async () => {
    const serial = selectedDeviceSerial || selectedDeviceSerialRef.current || selectedDevice?.serial || ''
    if (!serial) {showToast('当前没有可用的设备');return}
    if (nativeRecordsAvailable) {
      const opened=await call('open_webview_dialog','device-logs',{
        selected_device:selectedDevice,selected_device_serial:serial,
        device_name:selectedDeviceName,android_log_apps:androidLogApps,
      })
      if(!opened?.ok)showToast(opened?.message||'无法打开日志记录','error')
      return
    }
    setNoTicketDetail(null)
    setSelectedLogRecordIds([])
    setDeviceLogRecords([])
    setLogRecordsDialog(true)
    void refreshDeviceLogRecords(serial)
  })
  useEffect(()=>{
    if(!deviceLogsWindow||!selectedDeviceSerial) return
    void refreshDeviceLogRecords(selectedDeviceSerial)
    const refresh=()=>void refreshDeviceLogRecords(selectedDeviceSerial)
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[deviceLogsWindow,selectedDeviceSerial])
  const clearExternalScrcpyError = () => {
    const previous = externalScrcpyErrorRef.current
    externalScrcpyErrorRef.current = ''
    if (previous) setToast(current => current === previous ? '' : current)
  }
  const applyExternalScrcpyState = (result:ExternalScrcpyState|null|undefined) => {
    if (result?.serial && result.serial !== selectedDeviceSerialRef.current) return
    const message = externalScrcpyFailureMessage(result)
    if (!message) {
      clearExternalScrcpyError()
      return
    }
    if (externalScrcpyErrorRef.current !== message) {
      externalScrcpyErrorRef.current = message
      showToast(message,'error')
    }
  }
  const applyAndroidDeviceSnapshot = (result:any) => {
    if (!result || !Array.isArray(result.devices)) return
    const revision = Number(result.revision)
    if (Number.isFinite(revision)) {
      if (revision < deviceSnapshotRevisionRef.current) return
      deviceSnapshotRevisionRef.current = revision
    }
    const nextDevices = result.devices as AndroidDevice[]
    const requestedSerial = selectedDeviceSerialRef.current
    const nextSerial = nextDevices.some(device => device.serial === requestedSerial)
      ? requestedSerial
      : nextDevices.find(device => device.state === 'device')?.serial || nextDevices[0]?.serial || ''
    const selected = nextDevices.find(device => device.serial === nextSerial)
    setAndroidDevices(nextDevices)
    setDeviceDiscoveryReady(result.initialized!==false)
    setDeviceError(deviceDiscoveryMessage(result,selected))
    setDeviceToolState(current => ({...current,adb_available:result.adb_available !== false,output_dir:result.output_dir || current.output_dir}))
    selectedDeviceSerialRef.current = nextSerial
    setSelectedDeviceSerial(nextSerial)
  }
  const refreshAndroidDevices = async (silent=false,discoveryOnly=false) => {
    if (deviceRefreshPromiseRef.current) {
      if (!silent) deviceRefreshPendingRef.current='manual'
      else if (!deviceRefreshPendingRef.current || (!discoveryOnly && deviceRefreshPendingRef.current==='discovery'))
        deviceRefreshPendingRef.current=discoveryOnly?'discovery':'silent'
      return deviceRefreshPromiseRef.current
    }
    const request = (async () => {
      if (!silent) setDeviceLoading(true)
      const requestedSerial = selectedDeviceSerialRef.current
      const result = await call('get_android_devices',requestedSerial,!silent,discoveryOnly)
      if (!silent) setDeviceLoading(false)
      if (!result || !Array.isArray(result.devices)) {
        setDeviceError(result?.message || '无法读取 Android 设备')
        if (!silent) showToast(result?.message || '无法读取 Android 设备')
        return
      }
      applyAndroidDeviceSnapshot(result)
      if (!silent && !result.ok) showToast(result.message || '无法读取 Android 设备')
    })()
    deviceRefreshPromiseRef.current = request
    try { await request }
    finally {
      if (deviceRefreshPromiseRef.current === request) deviceRefreshPromiseRef.current = null
      if (deviceRefreshPendingRef.current) {
        const pending = deviceRefreshPendingRef.current
        deviceRefreshPendingRef.current = null
        void refreshAndroidDevices(pending !== 'manual',pending === 'discovery')
      }
    }
  }
  useEffect(() => {
    if (dialogMode) return
    const webview = window.chrome?.webview
    if (!webview) return
    const onDevicesChanged = (event:MessageEvent) => {
      const message = event.data || {}
      if (message.kind === 'android-devices-changed') {
        applyAndroidDeviceSnapshot(message)
        // 为新连接或新选中的设备拉取缓存详情；此 RPC 仅读取管理器快照，不会阻塞拉起 adb devices。
        void refreshAndroidDevices(true,true)
      }
      if (message.kind === 'device-tools-changed' && !message.state) {
        if (message.external_scrcpy) applyExternalScrcpyState(message.external_scrcpy)
      }
      if (message.kind === 'environment-install-progress') {
        setEnvironmentInstallProgress({
          key: String(message.key || ''),
          phase: String(message.phase || ''),
          bytes_received: Number(message.bytes_received || 0),
          total_bytes: Number(message.total_bytes || 0),
          progress: Number.isFinite(Number(message.progress)) ? Number(message.progress) : -1,
          message: String(message.message || ''),
        })
      }
    }
    webview.addEventListener('message',onDevicesChanged)
    return () => webview.removeEventListener('message',onDevicesChanged)
  }, [dialogMode])
  useEffect(()=>{
    if(assetsEnabled)void refreshAndroidDevices(true,true)
  },[assetsEnabled])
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
  /** 销毁 WebCodecs 视频解码器并重置投屏画布状态。 */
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
    if (windowLayoutTransitionRef.current || windowResizingRef.current) return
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
        const backend = String(message.backend || 'scrcpy-stream')
        const ready = !!message.ready
        screenBackendRef.current = backend
        if (backend === 'airplay-stream' && !ready && (screenDecoderRef.current || screenFirstFrameSerialRef.current || screenConfigRef.current)) {
          closeScreenDecoder()
        }
        setScreenMirror({
          ok:message.ok !== false,
          active:!!message.active,
          ready,
          serial:String(message.serial || selectedDeviceSerial),
          device_name:String(message.device_name || ''),
          backend,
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
        if (screenBackendRef.current !== 'airplay-stream' && decoder.decodeQueueSize > 10) {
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
  const screenMirrorEnabled = !dialogMode && configReady && !!selectedDeviceSerial && deviceReady && (
    isIosDevice
      ? allowMirror
      : (allowMirror && tab === 'device' && !config.separate_screen_mode)
  )
  useEffect(() => {
    if (!screenMirrorEnabled) return
    let cancelled = false

    const pendingStopTimer = screenMirrorStopTimersRef.current.get(selectedDeviceSerial)
    if (pendingStopTimer) {
      window.clearTimeout(pendingStopTimer)
      screenMirrorStopTimersRef.current.delete(selectedDeviceSerial)
    }
    const reusedSession = !!pendingStopTimer

    const updateState = (value:any) => {
      if (cancelled || !value) return
      const backend = value.backend || 'scrcpy-stream'
      screenBackendRef.current = backend
      setScreenMirror({
        ok: value.ok !== false,
        active: !!value.active,
        ready: !!value.ready,
        serial: value.serial || selectedDeviceSerial,
        device_name: String(value.device_name || ''),
        backend,
        error: value.error || value.message || '',
        width:Number(value.width || 0),
        height:Number(value.height || 0),
        codec:String(value.codec || ''),
      })
    }
    const start = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !nativeApi?.start_android_screen_mirror) return
      try {
        if (!reusedSession) closeScreenDecoder()
        setScreenMirror(current => reusedSession && current.serial === selectedDeviceSerial
          ? {...current,ok:true,active:true,error:''}
          : {ok:true,active:true,ready:false,serial:selectedDeviceSerial,backend:isIosDevice?'airplay-stream':'scrcpy-stream',error:''})
        updateState(await nativeApi.start_android_screen_mirror(selectedDeviceSerial,embeddedRequested?manualRevision:0))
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
      }, embeddedRequested?0:900)
      screenMirrorStopTimersRef.current.set(serial,timer)
    }
  }, [screenMirrorEnabled, selectedDeviceSerial, isIosDevice, screenMirrorReconnectKey, embeddedRequested, manualRevision])
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated || assetsEnabled) return
    let cancelled = false
    const syncExternalScrcpy = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !nativeApi) return
      if (!config.separate_screen_mode || !selectedDeviceSerial || !deviceReady || isIosDevice) {
        if (hasApiMethod(nativeApi,'stop_external_scrcpy')) {
          try { await nativeApi.stop_external_scrcpy() } catch {}
        }
        clearExternalScrcpyError()
        return
      }
      if (!nativeApi.start_external_scrcpy) return
      try {
        const result = await nativeApi.start_external_scrcpy(selectedDeviceSerial,selectedDeviceName)
        if (cancelled) return
        applyExternalScrcpyState(result)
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
  },[dialogMode,phoneToolsActivated,config.separate_screen_mode,selectedDeviceSerial,selectedDeviceName,deviceReady,isIosDevice,assetsEnabled])
  const iosLogOnlyActive = isIosDevice && !!selectedDeviceSerial &&
    String(deviceToolState.ios_log_only_serial || '').toLowerCase() === selectedDeviceSerial.toLowerCase()
  const refreshIosHotspotStatus = useCallback(async (serial: string, autoStart: boolean) => {
    if (!serial) return
    const nativeApi = await waitForApi(1600)
    if (!nativeApi?.get_ios_hotspot_status) return
    if (autoStart) setIosHotspotLoading(true)
    try {
      const result = await nativeApi.get_ios_hotspot_status(serial, autoStart)
      if (!result || selectedDeviceSerialRef.current !== serial) return
      const nextMatched = !!result.matched
      const wasMatched = iosLastMatchedRef.current
      iosLastMatchedRef.current = nextMatched
      setIosHotspot(prev => {
        if (
          prev &&
          prev.active === result.active &&
          prev.matched === result.matched &&
          prev.match_reason === result.match_reason &&
          prev.ssid === result.ssid &&
          prev.band === result.band &&
          prev.wifi_qr === result.wifi_qr &&
          prev.client_count === result.client_count &&
          prev.error === result.error
        ) return prev
        return result
      })
      if (!wasMatched && nextMatched) setIosShowQrOverride(false)
    } catch {
      // 忽略瞬时轮询异常
    } finally {
      if (autoStart && selectedDeviceSerialRef.current === serial) setIosHotspotLoading(false)
    }
  }, [])
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated || assetsEnabled || !isIosDevice || !deviceReady || !selectedDeviceSerial) {
      iosLastMatchedRef.current = false
      setIosHotspot(null)
      setIosShowQrOverride(false)
      setIosSkipQrToMirror(false)
      return
    }
    iosLastMatchedRef.current = false
    setIosShowQrOverride(false)
    setIosSkipQrToMirror(false)
    void refreshIosHotspotStatus(selectedDeviceSerial, true)
  }, [dialogMode, phoneToolsActivated, assetsEnabled, isIosDevice, deviceReady, selectedDeviceSerial, refreshIosHotspotStatus])
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated || assetsEnabled || config.separate_screen_mode ||
      !isIosDevice || !deviceReady || !selectedDeviceSerial || screenMirror.ready || iosLogOnlyActive) return
    const timer = window.setInterval(() => {
      void refreshIosHotspotStatus(selectedDeviceSerial, false)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [dialogMode, phoneToolsActivated, assetsEnabled, config.separate_screen_mode, isIosDevice, deviceReady, selectedDeviceSerial, screenMirror.ready, iosLogOnlyActive, refreshIosHotspotStatus])
  const setIosLogOnlyMode = useCallback(async (enabled: boolean) => {
    if (!selectedDeviceSerial || iosLogOnlyBusy) return
    const nativeApi = await waitForApi(1600)
    if (!nativeApi?.set_ios_log_only_mode) return
    setIosLogOnlyBusy(true)
    try {
      const result = await nativeApi.set_ios_log_only_mode(selectedDeviceSerial, enabled)
      if (result?.ok) {
        showToast(result.message || (enabled ? '已进入仅抓日志模式' : '已切换回屏幕镜像引导'))
        await refreshDeviceToolState()
        if (!enabled) void refreshIosHotspotStatus(selectedDeviceSerial, false)
      } else {
        showToast(result?.message || '切换仅抓日志模式失败', 'error')
      }
    } catch (error) {
      showToast(String(error), 'error')
    } finally {
      setIosLogOnlyBusy(false)
    }
  }, [selectedDeviceSerial, iosLogOnlyBusy, refreshDeviceToolState, refreshIosHotspotStatus])
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated || assetsEnabled) return
    let cancelled = false
    const syncIosSeparateWindow = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !nativeApi) return
      const shouldOpen = !!config.separate_screen_mode && isIosDevice && !!selectedDeviceSerial && deviceReady
      if (!shouldOpen) {
        iosScreenClosedByUserRef.current = ''
        const existing = iosScreenWindowIdRef.current
        if (existing && hasApiMethod(nativeApi, 'close_webview_dialog')) {
          setIosScreenWindow('')
          try { await nativeApi.close_webview_dialog(existing, { action: 'auto-closed' }) } catch {}
        }
        return
      }
      if (iosScreenClosedByUserRef.current === selectedDeviceSerial) return
      if (!hasApiMethod(nativeApi, 'open_webview_dialog')) return
      try {
        const opened = await nativeApi.open_webview_dialog('ios-screen', {
          selected_device_serial: selectedDeviceSerial,
          device_name: selectedDeviceName,
        })
        if (!cancelled && opened?.ok && opened.dialog_id) {
          setIosScreenWindow(String(opened.dialog_id))
        }
      } catch {}
    }
    void syncIosSeparateWindow()
    return () => { cancelled = true }
  }, [dialogMode, phoneToolsActivated, config.separate_screen_mode, selectedDeviceSerial, selectedDeviceName, deviceReady, isIosDevice, assetsEnabled])
  useEffect(() => {
    if (tab !== 'device') return
    const canvas = screenCanvasRef.current
    if (!canvas) return
    let frame = 0
    const updateGeometry = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!canvas.isConnected || windowLayoutTransitionRef.current || windowResizingRef.current) return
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
  },[tab,selectedDeviceSerial,windowFullscreen,windowScale,allowMirror])
  useEffect(() => {
    if (windowLayoutTransition || windowResizing || tab!=='device') return
    const frame=window.requestAnimationFrame(()=>renderCachedScreenFrame())
    return()=>window.cancelAnimationFrame(frame)
  },[windowLayoutTransition,windowResizing,tab,config.separate_screen_mode])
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
  useEffect(() => {
    if (dialogMode || monitorState.stopping) return
    const id = monitorState.active && monitorState.session_id ? `capture:${monitorState.session_id}` : ''
    const previous = monitorOperationRef.current
    const now = new Date()
    if (previous && previous.id!==id) {
      upsertDeviceOperation({id:previous.id,feature:'手机监听',message:'本段常驻抓取已结束',
        status:'success',path:previous.path,time:now.toLocaleTimeString('zh-CN',{hour12:false}),timestamp:now.getTime()})
      monitorOperationRef.current = null
    }
    if (!id || monitorState.capture_healthy===false) return
    const path = monitorState.session_path || monitorState.path || ''
    upsertDeviceOperation({id,feature:'手机监听',message:'正在常驻抓取日志和录屏',status:'info',path,
      time:now.toLocaleTimeString('zh-CN',{hour12:false}),timestamp:now.getTime()})
    monitorOperationRef.current = {id,path}
  },[dialogMode,monitorState.active,monitorState.stopping,monitorState.capture_healthy,monitorState.session_id,monitorState.session_path])
  const manualExternalActive=!!deviceToolState.external_scrcpy?.active&&deviceToolState.external_scrcpy.serial===selectedDeviceSerial
  const canReopenSeparateScreen = !assetsEnabled && !!config.separate_screen_mode && !!selectedDeviceSerial && deviceReady && (
    isIosDevice ? !iosScreenWindowId : !manualExternalActive
  )
  const reopenSeparateScreen = async () => {
    if (!selectedDeviceSerial || !deviceReady || manualScreenBusy) return
    setManualScreenBusy(true)
    try {
      if (isIosDevice) {
        iosScreenClosedByUserRef.current = ''
        const opened = await call('open_webview_dialog', 'ios-screen', {
          selected_device_serial: selectedDeviceSerial,
          device_name: selectedDeviceName,
        })
        if (opened?.ok && opened.dialog_id) setIosScreenWindow(String(opened.dialog_id))
        else showToast(opened?.message || '无法打开 iPhone 实时画面', 'error')
        return
      }
      const result = await call('start_external_scrcpy', selectedDeviceSerial, selectedDeviceName)
      applyExternalScrcpyState(result)
      if (result?.ok === false) showToast(result.message || '无法打开分离画面', 'error')
      await refreshDeviceToolState()
    } finally {
      setManualScreenBusy(false)
    }
  }
  const toggleManualScreen=async()=>{
    if(!deviceReady||!manualRevision||manualScreenBusy)return
    if(!config.separate_screen_mode){
      setEmbeddedRequest(embeddedRequested?'':manualKey)
      return
    }
    if(isIosDevice){
      const existing = iosScreenWindowIdRef.current
      if (existing) {
        setIosScreenWindow('')
        await call('close_webview_dialog', existing, { action: 'closed' })
        return
      }
      iosScreenClosedByUserRef.current = ''
      const opened = await call('open_webview_dialog', 'ios-screen', {
        selected_device_serial: selectedDeviceSerial,
        device_name: selectedDeviceName,
      })
      if (opened?.ok && opened.dialog_id) setIosScreenWindow(String(opened.dialog_id))
      return
    }
    setManualScreenBusy(true)
    try {
      const result=manualExternalActive?await call('stop_external_scrcpy'):
        await call('start_external_scrcpy',selectedDeviceSerial,selectedDeviceName,manualRevision)
      if(!result?.ok)showToast(result?.message||'投屏操作失败','error')
      await refreshDeviceToolState()
    } finally {setManualScreenBusy(false)}
  }
  const toggleManualMonitor=async()=>{
    if(!deviceReady||!manualRevision||monitorBusy)return
    if(!monitorState.active){await startPhoneMonitor('',true,manualRevision);return}
    if(monitorState.device!==selectedDeviceSerial)return
    setMonitorAction('capture')
    try {
      const result=await call('stop_android_monitor',selectedDeviceSerial,manualRevision)
      if(!result?.ok)showToast(result?.message||'停止监听失败','error')
      else showToast('监听已停止，记录已保存')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
    } finally {setMonitorAction(null)}
  }
  const startPhoneMonitor = async (message='', manageBusy=true,revision=0) => {
    if ((assetsEnabled&&!revision) || !selectedDevice) return null
    // 原生侧启动具有幂等性；保留自动尝试标记 key，以便依赖缺失时等待原生恢复，而不是每次重渲染重复重试。
    if (manageBusy) setMonitorAction('start')
    try {
      const result = await call(
        'start_android_monitor',
        selectedDevice.serial,
        [selectedDevice.manufacturer, selectedDevice.model].filter(Boolean).join(' ') || selectedDevice.product || selectedDevice.serial,
        androidLogApps.map(item => item.package),revision,
      )
      if (!result?.ok) showToast(result?.message || '常驻采集启动失败')
      addDeviceOperation('手机监听', result?.ok
        ? (message || `${selectedDeviceName} 已连接，常驻采集已启动`)
        : `${selectedDeviceName}：${result?.message || '常驻采集启动失败'}`, result?.ok ? 'info' : 'error')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
      return result
    } finally { if (manageBusy) setMonitorAction(null) }
  }
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated) return
    if (assetsEnabled || !selectedDevice || !deviceReady || (isIosDevice && !screenMirror.ready)) {
      monitorAutoStartAttemptRef.current = ''
      return
    }
    if (monitorState.stopping) return
    if (monitorState.active && monitorState.device===selectedDevice.serial && monitorState.capture_healthy!==false) {
      monitorAutoStartAttemptRef.current = ''
      return
    }
    // 原生设备服务负责自动采集与故障恢复；此处仅根据用户选中的手机同步监听目标，独立于当前打开页面。
    if (monitorBusy ||
      deviceToolState.log.active || deviceToolState.recording.active) return
    if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
    const timer = window.setTimeout(()=>{
      if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
      monitorAutoStartAttemptRef.current = selectedDevice.serial
      void startPhoneMonitor()
    },250)
    return () => window.clearTimeout(timer)
  },[dialogMode,phoneToolsActivated,assetsEnabled,selectedDeviceSerial,deviceReady,isIosDevice,screenMirror.ready,monitorState.active,monitorState.stopping,monitorState.capture_healthy,monitorState.device,monitorBusy,deviceToolState.log.active,deviceToolState.recording.active])
  const [openingMonitor,requestPhoneMonitorSubmission] = usePendingAction(async () => {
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
  })
  const requestScreenshotAiSubmission = async () => {
    if (monitorBusy||screenshotActionBusy||historyAction) return
    const currentAnnotations = editorAnnotations()
    const data = renderOutput(currentAnnotations)
    if (!data) {
      showToast('请先框选截图区域')
      return
    }
    setMonitorAction('capture')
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
      setMonitorAction(null)
      setScreenshotActionBusy(null)
    }
  }
  useEffect(() => {
    window.openAiSubmission = () => {
      setClipboardPopup(false)
      window.setTimeout(() => { void requestPhoneMonitorSubmission() }, 0)
    }
    return () => { window.openAiSubmission = undefined }
  },[monitorState])
  const confirmPhoneMonitorBug = async () => {
    if (monitorBusy) return
    monitorAutoStartAttemptRef.current = `dialog-confirm:${Date.now()}`
    setMonitorPreparingReport(true)
    setMonitorAction('prepare')
    // 复用当前顶层弹窗并立即切换为提单报告骨架：停止与封装录屏可能需要片刻，直接展示加载态可避免再创建第二个 WebView2 窗口。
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
      setMonitorIncludeDefectFrame(true)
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
      setMonitorAction(null)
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
    if (!deviceLogsWindow) await refreshDeviceLogRecords()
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
    additionalContext:string,supplementalImages:SupplementalImage[],precondition?:SubmissionPrecondition|null) => {
    const key = submissionDraftKey(recordId,sessionPath)
    if (!recordId&&!normalizedFilePath(sessionPath)) return
    const draft:SubmissionDraft = {
      recordId,sessionPath,defectSecond:monitorConfirmedSecond,
      radius:normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
      templateId:monitorAiTemplate.id,systemPrompt,additionalContext,
      supplementalImages:supplementalImages.map(item=>({...item})),includeDefectFrame:monitorIncludeDefectFrame,
      ...(precondition ? {precondition} : {}),updatedAt:Date.now(),
    }
    const next=Object.fromEntries(Object.entries({...loadSubmissionDrafts(),[key]:draft})
      .sort((left,right)=>right[1].updatedAt-left[1].updatedAt).slice(0,20))
    setSubmissionDrafts(next)
    try {persistSubmissionDrafts(next)} catch {}
  }
  const analyzeDeviceLogRecord = async (record:DeviceLogRecord) => {
    if (!selectedDeviceSerial||record.active||logRecordsBusy) return
    setLogRecordsBusy({recordId:record.id})
    try { await prepareDeviceLogRecord(record) }
    finally { setLogRecordsBusy(null) }
  }
  const prepareDeviceLogRecord = async (record:DeviceLogRecord) => {
    const result = await call('prepare_android_log_record_analysis',selectedDeviceSerial,record.id)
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
      include_defect_frame:savedDraft?.includeDefectFrame!==false,
      precondition:savedDraft?.precondition||undefined,
    })
    if (deviceLogsWindow&&!opened?.ok) {
      showToast(opened?.message||'无法打开一键提单窗口','error')
      return
    }
    if(!deviceLogsWindow) setLogRecordsDialog(false)
    if (!opened?.ok) {
      monitorRestoredSystemPromptRef.current=savedDraft?.systemPrompt||null
      monitorRestoredPreconditionRef.current=normalizeSubmissionPrecondition(savedDraft?.precondition)
      setMonitorSession(snapshot)
      setMonitorIncludeDefectFrame(savedDraft?.includeDefectFrame!==false)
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
    if (monitorBusy||monitorImagePasting) return
    setMonitorImageRole(role)
    const result = await call('choose_submission_images').finally(()=>setMonitorImageRole(null))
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
    setMonitorImageRole(role)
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
    } finally { setMonitorImageRole(null) }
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
    setMonitorAction('discard')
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
      setMonitorAction(null)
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
      monitorRetrySourceSubmissionIdRef.current=''
      if (dialogMode) await closeNativeDialog({action:'cancel'})
      return
    }
    if (monitorSession.screenshot_only) {
      setMonitorAction('cancel')
      try {
        if (!await hideNativeDialog()) return
        setMonitorDialog(null)
        setMonitorSession(null)
        setMonitorSupplementalImages([])
        monitorRetrySourceSubmissionIdRef.current=''
        if (dialogMode) await closeNativeDialog({action:'cancel'})
      } finally { setMonitorAction(null) }
      return
    }
    monitorAutoStartAttemptRef.current = `dialog-cancel:${Date.now()}`
    setMonitorAction('cancel')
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
    } finally { setMonitorAction(null) }
  }
  const submitPhoneMonitorAiAnalysis = async () => {
    if (!monitorSession||monitorBusy||monitorImagePasting) return
    if (monitorActualImagesMissing) {
      setSubmissionNotice(actualResultImageRequiredMessage)
      showToast(actualResultImageRequiredMessage,'error')
      return
    }
    if (!linkedReview && !monitorAiTemplate) {
      setSubmissionNotice('请选择提示词模板')
      return
    }
    const systemPrompt = !linkedReview ? monitorSystemPromptDraft.trim() : ''
    if (!linkedReview && !systemPrompt) {
      setSubmissionNotice('系统提示词不能为空')
      return
    }
    const supplementalPrompt = monitorAiSupplement.trim()
    if (!linkedReview) rememberLastAiTemplate(monitorAiTemplate.id)
    const analysisFeature = supplementalPrompt ? '人工提交' : 'AI 一键提单'
    const session = monitorSession
    const screenshotOnly = !!session.screenshot_only
    if (!screenshotOnly && monitorPreconditionVisible) {
      const testVer = monitorPreconditionTestVersion.trim()
      const osVer = monitorPreconditionOsVersion.trim()
      if ((testVer && !osVer) || (!testVer && osVer)) {
        setSubmissionNotice('前置条件的测试版本和系统版本需同时填写或同时清空')
        showToast('前置条件的测试版本和系统版本需同时填写或同时清空','error')
        return
      }
    }
    const submissionPrecondition = !screenshotOnly && monitorPreconditionVisible
      ? normalizeSubmissionPrecondition({
          testVersion:monitorPreconditionTestVersion,
          osVersion:monitorPreconditionOsVersion,
        })
      : null
    const screenshotPath=screenshotOnly
      ? (monitorActualImages.find(item=>item.path===session.screenshot_path)||monitorActualImages[0])?.path||''
      : ''
    const analysisRecordId = monitorAnalysisRecordId
    const previousSubmissionId = linkedReview ? monitorPreviousSubmissionId : ''
    const supplementalImages = monitorSupplementalImages.map(item=>({path:item.path,role:item.role}))
    const snapshot=currentMonitorDefectFrame
    if(!screenshotOnly&&monitorTimelineInteracting){
      setSubmissionNotice('请先完成缺陷发生节点的选择')
      return
    }
    if(!screenshotOnly&&monitorIncludeDefectFrame&&monitorPreviewSegment&&(monitorTimelineInteracting||!snapshot||snapshot.key!==monitorFrameKey)){
      setSubmissionNotice(monitorFrames.snapshotError||'缺陷节点画面正在更新，请等待实际结果更新后再提交')
      return
    }
    const defectSecond=monitorConfirmedSecond
    let defectFrameData=''
    setMonitorAction('submit')
    try{
      if(!screenshotOnly&&monitorIncludeDefectFrame&&monitorPreviewSegment&&snapshot)defectFrameData=await encodeFrameSnapshot(snapshot)
    }catch(error){
      setMonitorAction(null)
      setSubmissionNotice(error instanceof Error?error.message:'无法生成缺陷截图')
      return
    }
    const recordingRadius = normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds)
    const pendingOperationId = `submission-request:${Date.now()}-${Math.random().toString(16).slice(2)}`
    const sessionPath = session.session_path || session.path || ''
    if(!screenshotOnly) rememberSubmissionDraft(analysisRecordId,sessionPath,monitorSystemPromptDraft.trim(),supplementalPrompt,
      monitorSupplementalImages,submissionPrecondition)
    if (!await hideNativeDialog({operation_id:pendingOperationId,feature:analysisFeature,
      session_path:sessionPath,message:screenshotOnly?'正在提交截图':'正在提交日志与附件'})) {
      setMonitorAction(null)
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
    const promptTitle = !linkedReview ? monitorAiTemplate.name : ''
    const retrySourceSubmissionId = monitorRetrySourceSubmissionIdRef.current
    const retryPayload:SubmissionRetryPayload = screenshotOnly
      ? {
          kind:'screenshot',
          screenshotPath,
          templateId:monitorAiTemplate?.id||'',
          promptTitle,
          systemPrompt,
          additionalContext:supplementalPrompt,
          supplementalImages:monitorSupplementalImages.map(item=>({...item})),
        }
      : {
          kind:'device_log',
          deviceSerial:selectedDeviceSerial,
          deviceName:selectedDeviceName,
          recordId:analysisRecordId,
          sessionId:session.session_id||'',
          sessionPath,
          defectSecond,
          recordingRadius,
          templateId:monitorAiTemplate?.id||'',
          promptTitle,
          systemPrompt,
          additionalContext:supplementalPrompt,
          previousSubmissionId,
          supplementalImages:monitorSupplementalImages.map(item=>({...item})),
          includeDefectFrame:monitorIncludeDefectFrame,
          precondition:submissionPrecondition,
        }
    const result = screenshotOnly
      ? await callSubmission(
          'submit_screenshot_ai_analysis', screenshotPath,
          promptTitle, systemPrompt, supplementalPrompt,
          supplementalImages.filter(item=>item.path!==screenshotPath),
        )
      : analysisRecordId
      ? await callSubmission(
          'submit_android_log_record_ai_analysis', selectedDeviceSerial, analysisRecordId,
          defectSecond, recordingRadius, promptTitle, systemPrompt,
          supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData, monitorIncludeDefectFrame,
          submissionPrecondition?.testVersion || '', submissionPrecondition?.osVersion || '',
        )
      : await callSubmission(
          'submit_android_monitor_ai_analysis', session.session_id,
          defectSecond, recordingRadius, promptTitle, systemPrompt,
          supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData, monitorIncludeDefectFrame,
          submissionPrecondition?.testVersion || '', submissionPrecondition?.osVersion || '',
        )
    if (!result?.ok && !analysisRecordId && !screenshotOnly) {
      await call('keep_android_monitor',session.session_id)
    }
    setMonitorAction(null)
    await handlePhoneMonitorSubmission(result, analysisFeature, pendingOperationId, retryPayload, retrySourceSubmissionId)
  }
  const handlePhoneMonitorSubmission = async (result:any, analysisFeature:string, pendingOperationId:string,
    retryPayload?:SubmissionRetryPayload, retrySourceSubmissionId='') => {
    const screenshotOnly = !!monitorSession?.screenshot_only
    if (!result?.ok) {
      const message = result?.message || '日志提交失败'
      const failedSubmissionId = String(result?.submissionId || result?.submission_id || pendingOperationId || `submission-failed:${Date.now()}`)
      const failedSessionPath = String(result?.session_path || result?.path || monitorSession?.session_path || monitorSession?.path || '')
      const failedPayload = {
        ...(result && typeof result === 'object' ? result : {}),
        submissionId:failedSubmissionId,
        submission_id:failedSubmissionId,
        status:'failed',
        analysis_status:'failed',
        error:String(result?.error || message),
        message,
      }
      setSubmissionNotice(message)
      updateSubmissionTask(failedPayload,analysisFeature,failedSessionPath,undefined,{
        operationId:pendingOperationId,
        retryPayload,
        replaceSubmissionId:retrySourceSubmissionId||undefined,
      })
      monitorRetrySourceSubmissionIdRef.current=''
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
        submission_id:failedSubmissionId,
        submission:failedPayload,
        retry_payload:retryPayload,
        retry_source_submission_id:retrySourceSubmissionId||undefined,
        message,
        feature:analysisFeature,
        session_path:failedSessionPath,
      })
      return
    }
    const submissionId = String(result.submissionId || result.submission_id || '')
    const sessionPath = String(result.session_path || result.path || monitorSession?.session_path || monitorSession?.path || '')
    const screenshotPath = String(result.screenshot_path || '')
    const videoPath = String(result.video_path || '')
    monitorRetrySourceSubmissionIdRef.current=''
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
    const response = updateSubmissionTask(result,analysisFeature,sessionPath,undefined,{
      operationId:pendingOperationId,
      retryPayload,
      replaceSubmissionId:retrySourceSubmissionId||undefined,
    })
    if (response.status==='failed') setSubmissionNotice(submissionPresentation(response,sessionPath).message)
    // 原生独立弹窗将完整响应回传给主页面；关闭弹窗后统一由主页面接管状态轮询，保证仅存在一条操作记录与一个轮询器。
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
      retry_payload:retryPayload,
      retry_source_submission_id:retrySourceSubmissionId||undefined,
      feature:analysisFeature,
      session_path:sessionPath,
    })
  }
  const pollPhoneMonitorAnalysis = async (submissionId:string, sessionPath:string, feature='手机监听', analysisEndpoint='', queryMethod='get_android_monitor_analysis', onResponse?:(response:SubmissionResponse)=>void) => {
    if (dialogMode) {
      await call('publish_workflow_event',{kind:'submission-refresh-requested',submission_id:submissionId} satisfies WorkflowEvent)
      return
    }
    if (!submissionId) {
      addDeviceOperation(feature, '日志分析任务缺少任务标识', 'error', sessionPath)
      return
    }
    if (submissionPollsRef.current.has(submissionId)) return
    if (submissionTasksRef.current[submissionId]?.response.submissionSource === 'pc_log')
      queryMethod = 'get_pc_log_analysis'
    const poll = {}
    submissionPollsRef.current.set(submissionId,poll)
    const current = () => submissionPollsRef.current.get(submissionId)===poll
    const syncFailed = (message:string) => {
      const task = submissionTasksRef.current[submissionId]
      if (!task) return
      const clientWait = task.clientWait||reconcileSubmissionWait(undefined,task)
      if (!clientWait) return
      const next = {...task,clientWait:{...clientWait,syncError:message}}
      commitSubmissionTask(next)
      presentSubmissionTask(next)
    }
    try {
      await runSubmissionPolling({current,task:()=>submissionTasksRef.current[submissionId],
        changed:()=>{
          const task = submissionTasksRef.current[submissionId]
          if (task) presentSubmissionTask(task)
          syncSubmissionStatusSummary(submissionTasksRef.current)
        },sleep:ms=>new Promise(resolve=>window.setTimeout(resolve,ms)),
        query:async()=>{
          const counts = submissionQueryCountsRef.current
          counts.set(submissionId,(counts.get(submissionId)||0)+1)
          setSubmissionRefreshBusy(new Set(counts.keys()))
          try {
            const result = await withSubmissionQueryTimeout(()=>call(queryMethod,submissionId,analysisEndpoint))
            if (!current()) return
            if (!result?.ok) {
              const statusCode = Number(result?.http_status)
              if (statusCode===404 || statusCode===410) {
                const failure = updateSubmissionTask({...result,submissionId,
                  status:statusCode===410?'expired':'failed',analysis_status:statusCode===410?'expired':'failed',
                  error:statusCode===404?'分析任务不存在或已过期':result?.failure?.message||result?.message||'日志分析失败',
                },feature,sessionPath,undefined,{checked:true,serverNow:result?.serverNow})
                setSubmissionNotice(submissionPresentation(failure,sessionPath).message)
              } else syncFailed(String(result?.message||'暂时无法查询分析状态'))
              return
            }
            const response = updateSubmissionTask(result,feature,sessionPath,undefined,{checked:true,serverNow:result.serverNow})
            onResponse?.(response)
            if (response.status==='failed') setSubmissionNotice(submissionPresentation(response,sessionPath).message)
          } catch (error) {
            if (current()) syncFailed(error instanceof Error?error.message:'暂时无法查询分析状态')
          } finally {
            const remaining = (counts.get(submissionId)||1)-1
            if (remaining>0) counts.set(submissionId,remaining)
            else counts.delete(submissionId)
            setSubmissionRefreshBusy(new Set(counts.keys()))
          }
        },
      })
    } finally {
      if (submissionPollsRef.current.get(submissionId)===poll) submissionPollsRef.current.delete(submissionId)
      syncSubmissionStatusSummary(submissionTasksRef.current)
    }
  }
  const refreshSubmissionTask = (submissionId:string) => {
    const task = submissionTasksRef.current[submissionId]
    if (!task || submissionQueryCountsRef.current.has(submissionId)) return
    // 替换正在休眠的轮询任务；其令牌可防止延迟到达的旧响应覆盖本次显式刷新或后续用户决策。
    submissionPollsRef.current.delete(submissionId)
    void pollPhoneMonitorAnalysis(submissionId,task.sessionPath,task.feature,task.response.analysis_endpoint)
  }
  const setRetryBusyState = (submissionId:string, busy:boolean) => {
    const next = new Set(submissionRetryBusyRef.current)
    if (busy) next.add(submissionId)
    else next.delete(submissionId)
    submissionRetryBusyRef.current = next
    setSubmissionRetryBusy(next)
    if (!dialogMode && hasApiMethod(api(),'publish_workflow_event'))
      void call('publish_workflow_event',{kind:'submission-retry-state',submission_ids:[...next]} satisfies WorkflowEvent)
  }
  const retrySubmissionTask = async (submissionId:string) => {
    if (!submissionId) return
    if (dialogMode) {
      const published = await call('publish_workflow_event',{kind:'submission-retry-requested',submission_id:submissionId} satisfies WorkflowEvent)
      if (published && published.ok===false) showToast(published.message||'无法发起重新提交','error')
      return
    }
    const task = submissionTasksRef.current[submissionId] || loadSubmissionTasks()[submissionId]
    if (!task || !canRetrySubmissionTask(task) || submissionRetryBusyRef.current.has(submissionId)) return
    setRetryBusyState(submissionId,true)
    try {
      const payload = task.retryPayload
      if (payload?.kind==='pc_log') {
        try {
          await submitPcLogAnalysis(payload.options, submissionId)
          showToast('已重新提交 AI 分析')
        } catch (error) {
          showToast(error instanceof Error ? error.message : '重新提交失败','error')
        }
        return
      }
      const isScreenshot = payload?.kind==='screenshot' ||
        (!payload && !task.sessionPath && task.response.submissionSource!=='pc_log' && !!task.response.screenshot_path)
      if (isScreenshot) {
        const screenshotPayload = payload?.kind==='screenshot' ? payload : undefined
        const screenshotPath = screenshotPayload?.screenshotPath || task.response.screenshot_path || ''
        if (!screenshotPath) {
          showToast('找不到原截图文件，无法重新提交','error')
          return
        }
        const images = (screenshotPayload?.supplementalImages || [])
          .map(item=>normalizeSupplementalImage(item))
          .filter((item):item is SupplementalImage=>item!==null)
          .slice(0,5)
        if (!images.some(item=>normalizedFilePath(item.path)===normalizedFilePath(screenshotPath))) {
          images.unshift({
            path:screenshotPath,name:'截图提单.png',size:0,width:0,height:0,preview_data:'',role:'defect_screenshot',
          })
        }
        const template = (screenshotPayload?.templateId && aiPromptTemplates.find(item=>item.id===screenshotPayload.templateId)) ||
          (screenshotPayload?.promptTitle && aiPromptTemplates.find(item=>item.name===screenshotPayload.promptTitle)) ||
          monitorAiTemplate || aiPromptTemplates[0]
        const templateId = template?.id || defaultAiPromptTemplate.id
        const systemPrompt = screenshotPayload?.systemPrompt || template?.prompt || defaultAiPromptTemplate.prompt
        const additionalContext = screenshotPayload?.additionalContext || ''
        const snapshot:MonitorTask = {
          active:false,pending:false,screenshot_only:true,screenshot_path:screenshotPath,
          device:'',device_name:'截图提单',path:'',session_path:'',
          session_id:`screenshot-${Date.now()}`,started_at:new Date().toISOString(),
          duration_seconds:0,segment_seconds:0,segment_count:0,
        }
        const opened = await call('open_webview_dialog','monitor-report',{
          session:snapshot,selected_device:undefined,selected_device_serial:'',device_name:'截图提单',
          android_log_apps:[],defect_second:0,
          recording_radius:normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
          template_id:templateId,system_prompt:systemPrompt,additional_context:additionalContext,
          supplemental_images:images,retry_source_submission_id:submissionId,
        })
        if (opened?.ok) return
        monitorRetrySourceSubmissionIdRef.current = submissionId
        setMonitorSession(snapshot)
        setMonitorAnalysisRecordId('')
        setMonitorPreviousSubmissionId('')
        setMonitorTimelinePosition(0)
        setMonitorDeleteUnusedLogs(false)
        setMonitorAiSupplement(additionalContext)
        setMonitorSupplementalImages(images)
        setMonitorAiTemplateId(templateId)
        monitorRestoredSystemPromptRef.current = systemPrompt
        setMonitorDialog('ai-report')
        showToast(opened?.message || '无法打开一键提单窗口','error')
        return
      }
      const devicePayload = payload?.kind==='device_log' ? payload : undefined
      const serial = devicePayload?.deviceSerial || selectedDeviceSerialRef.current || androidDevices[0]?.serial || ''
      const targetPath = normalizedFilePath(devicePayload?.sessionPath || task.sessionPath)
      const matchRecord = (records:DeviceLogRecord[]) => records.find(item=>
        (devicePayload?.recordId && item.id===devicePayload.recordId) ||
        (!!targetPath && [item.session_path,item.path].filter(Boolean).some(value=>{
          const currentPath = normalizedFilePath(value!)
          return currentPath===targetPath || currentPath.startsWith(`${targetPath}\\`) || targetPath.startsWith(`${currentPath}\\`)
        })))
      let record = matchRecord(deviceLogRecords)
      if (!record && serial) {
        const fetched = await call('get_android_log_records',serial)
        const list:DeviceLogRecord[] = Array.isArray(fetched?.records) ? fetched.records : []
        if (list.length) record = matchRecord(list)
      }
      if (!record || !serial) {
        showToast('该提单对应的本地日志记录已不存在，无法重新提交','error')
        return
      }
      const prepared = await call('prepare_android_log_record_analysis',serial,record.id)
      if (!prepared?.ok) {
        showToast(prepared?.message || '无法读取日志记录','error')
        return
      }
      const snapshot = prepared as MonitorTask
      const savedDraft = findSubmissionDraft(record)
      const duration = monitorPreviewDuration(snapshot)
      const defectSecond = normalizeMonitorSecond(Math.max(0,Math.min(duration,
        Number(devicePayload?.defectSecond ?? savedDraft?.defectSecond ?? duration) || 0)))
      const recordingRadius = normalizeSubmissionRecordingRadius(
        devicePayload?.recordingRadius ?? savedDraft?.radius ?? config.submission_recording_radius_seconds)
      const templateId = (devicePayload?.templateId && aiPromptTemplates.some(item=>item.id===devicePayload.templateId)
        ? devicePayload.templateId
        : (devicePayload?.promptTitle && aiPromptTemplates.find(item=>item.name===devicePayload.promptTitle)?.id) ||
          (savedDraft && aiPromptTemplates.some(item=>item.id===savedDraft.templateId) ? savedDraft.templateId : aiPromptTemplates[0].id))
      const systemPrompt = devicePayload?.systemPrompt || savedDraft?.systemPrompt || ''
      const additionalContext = devicePayload?.additionalContext ?? savedDraft?.additionalContext ?? ''
      const previousSubmissionId = devicePayload?.previousSubmissionId || ''
      const restoredImages = (devicePayload?.supplementalImages || savedDraft?.supplementalImages || [])
        .map(item=>normalizeSupplementalImage(item))
        .filter((item):item is SupplementalImage=>item!==null)
        .slice(0,5)
      const includeDefectFrame = devicePayload ? devicePayload.includeDefectFrame : savedDraft?.includeDefectFrame!==false
      const device = androidDevices.find(item=>item.serial===serial)
      const deviceName = devicePayload?.deviceName || (device ? `${device.brand||device.manufacturer||''} ${device.model||''}`.trim() : '') || selectedDeviceName
      const opened = await call('open_webview_dialog','monitor-report',{
        session:snapshot,selected_device:device,selected_device_serial:serial,device_name:deviceName,
        android_log_apps:androidLogApps,analysis_record_id:record.id,previous_submission_id:previousSubmissionId,
        defect_second:defectSecond,recording_radius:recordingRadius,template_id:templateId,
        system_prompt:systemPrompt,additional_context:additionalContext,supplemental_images:restoredImages,
        include_defect_frame:includeDefectFrame,precondition:devicePayload?.precondition??savedDraft?.precondition??undefined,
        retry_source_submission_id:submissionId,
      })
      if (opened?.ok) return
      monitorRetrySourceSubmissionIdRef.current = submissionId
      monitorRestoredSystemPromptRef.current = systemPrompt || null
      monitorRestoredPreconditionRef.current = normalizeSubmissionPrecondition(devicePayload?.precondition ?? savedDraft?.precondition)
      setMonitorSession(snapshot)
      setMonitorIncludeDefectFrame(includeDefectFrame)
      setMonitorAnalysisRecordId(record.id)
      setMonitorPreviousSubmissionId(previousSubmissionId)
      setMonitorTimelinePosition(defectSecond)
      setMonitorDeleteUnusedLogs(false)
      setMonitorAiSupplement(additionalContext)
      setMonitorSupplementalImages(restoredImages)
      setMonitorAiTemplateId(templateId)
      setMonitorDialog('ai-report')
      showToast(opened?.message || '无法打开一键提单窗口','error')
    } finally {
      setRetryBusyState(submissionId,false)
    }
  }
  const retrySubmissionTaskRef = useRef(retrySubmissionTask)
  retrySubmissionTaskRef.current = retrySubmissionTask
  useEffect(()=>{
    let recordsRefreshTimer=0
    const receiveTasks=()=>{
      const next=loadSubmissionTasks(),previous=submissionTasksRef.current
      submissionTasksRef.current=next
      setSubmissionTasks(next)
      if (dialogMode) return
      syncSubmissionStatusSummary(next)
      for (const task of Object.values(next)) {
        const id=task.response.submissionId
        if (previous[id]?.pendingDecision?.requestId!==task.pendingDecision?.requestId ||
            !pendingSubmissionStatuses.has(task.response.status)) submissionPollsRef.current.delete(id)
        presentSubmissionTask(task)
        if (pendingSubmissionStatuses.has(task.response.status))
          void pollPhoneMonitorAnalysis(id,task.sessionPath,task.feature,task.response.analysis_endpoint)
      }
    }
    const onStorage=(event:StorageEvent)=>{
      if (event.key===submissionTaskStorageKey) receiveTasks()
      if (event.key===submissionDraftStorageKey) setSubmissionDrafts(loadSubmissionDrafts())
    }
    const onWorkflow=(event:MessageEvent)=>{
      const message=(event.data||{}) as WorkflowEvent
      if (message.kind==='submission-task-changed'&&!dialogMode&&message.task?.response?.submissionId) {
        const task=message.task,id=task.response.submissionId
        submissionPollsRef.current.delete(id)
        const response=updateSubmissionTask(task.response,task.feature,task.sessionPath,task.pendingDecision||null,
          {operationId:task.operationId,retryPayload:task.retryPayload,replaceSubmissionId:message.replace_submission_id})
        if(pendingSubmissionStatuses.has(response.status))
          void pollPhoneMonitorAnalysis(id,task.sessionPath,task.feature,response.analysis_endpoint)
      }
      if (message.kind==='submission-refresh-requested'&&!dialogMode) {
        refreshSubmissionTask(message.submission_id)
        void call('publish_workflow_event',{kind:'submission-refresh-state',submission_ids:[...submissionQueryCountsRef.current.keys()]} satisfies WorkflowEvent)
      }
      if (message.kind==='submission-refresh-state'&&recordsWindow) setSubmissionRefreshBusy(new Set(message.submission_ids))
      if (message.kind==='submission-retry-requested'&&!dialogMode) {
        void retrySubmissionTaskRef.current(message.submission_id)
      }
      if (message.kind==='submission-retry-state'&&recordsWindow) setSubmissionRetryBusy(new Set(message.submission_ids))
      if (message.kind==='device-log-records-changed'&&(deviceLogsWindow||!dialogMode) &&
          selectedDeviceSerialRef.current&&(!message.device_serial||message.device_serial===selectedDeviceSerialRef.current))
        {
          window.clearTimeout(recordsRefreshTimer)
          recordsRefreshTimer=window.setTimeout(()=>void refreshDeviceLogRecords(selectedDeviceSerialRef.current),100)
        }
    }
    window.addEventListener('storage',onStorage)
    window.chrome?.webview?.addEventListener('message',onWorkflow)
    return ()=>{
      window.clearTimeout(recordsRefreshTimer)
      window.removeEventListener('storage',onStorage)
      window.chrome?.webview?.removeEventListener('message',onWorkflow)
    }
  },[dialogMode,recordsWindow,deviceLogsWindow])
  useEffect(()=>{
    if (!dialogMode&&hasApiMethod(api(),'publish_workflow_event'))
      void call('publish_workflow_event',{kind:'submission-refresh-state',submission_ids:[...submissionRefreshBusy]} satisfies WorkflowEvent)
  },[dialogMode,submissionRefreshBusy])
  useEffect(() => {
    if (dialogMode) return
    if (resumedSubmissionTasksRef.current) return
    resumedSubmissionTasksRef.current = true
    Object.values(submissionTasks).forEach(task => {
      if (!task?.response?.submissionId) return
      if (!pendingSubmissionStatuses.has(task.response.status)) return
      presentSubmissionTask(task)
      void pollPhoneMonitorAnalysis(task.response.submissionId,task.sessionPath,task.feature,task.response.analysis_endpoint)
    })
  },[])
  useEffect(() => {
    if (dialogMode || !configReady) return
    syncSubmissionStatusSummary(submissionTasksRef.current, true)
  }, [dialogMode, configReady])
  const openScreenshotHistory = async (item:ScreenshotHistoryItem) => {
    if (screenshotClosingRef.current || screenshotActionBusy || historyAction?.kind==='delete' || historyAction?.id===item.id) return
    const request = ++historyRequest.current
    setHistoryAction({kind:'open',id:item.id})
    const r = await call('get_screenshot_history_item', item.id)
    if (request!==historyRequest.current) return
    setHistoryAction(null)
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
    if (screenshotClosingRef.current || screenshotActionBusy || historyAction) return
    const request = ++historyRequest.current
    setHistoryAction({kind:'delete',id:item.id})
    const result = await call('delete_screenshot_history', item.id)
    if (request!==historyRequest.current) return
    setHistoryAction(null)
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
  selectionRef.current = selection
  modeRef.current = mode
  const activeSelection = selectionDraft || selection || (mode === 'select' ? hoverSelection : null)
  const canvasPoint = (e:React.MouseEvent<HTMLCanvasElement>):Point => {
    const c=canvasRef.current!
    const r=c.getBoundingClientRect()
    return {x:Math.max(0,Math.min(c.width,(e.clientX-r.left)*c.width/r.width)),y:Math.max(0,Math.min(c.height,(e.clientY-r.top)*c.height/r.height))}
  }
  const scheduleHoverLookup = (point:Point) => {
    hoverPointRef.current = point
    if (hoverLookupBusyRef.current || hoverLookupTimerRef.current !== null) return
    hoverLookupTimerRef.current = window.setTimeout(async () => {
      hoverLookupTimerRef.current = null
      const query = hoverPointRef.current
      if (!query || !screenshotActiveRef.current || selectionRef.current || interactionRef.current || modeRef.current !== 'select') return
      const nativeApi = api()
      if (!hasApiMethod(nativeApi, 'get_screenshot_target_window')) return
      hoverLookupBusyRef.current = true
      try {
        const result = await nativeApi.get_screenshot_target_window(
          Math.round(query.x), Math.round(query.y))
        const latest = hoverPointRef.current
        const stale = !latest || Math.abs(latest.x - query.x) > 2 || Math.abs(latest.y - query.y) > 2
        if (!stale && screenshotActiveRef.current && !selectionRef.current &&
            !interactionRef.current && modeRef.current === 'select') {
          const next = result?.ok && Number(result.width) >= 8 && Number(result.height) >= 8
            ? {x:Number(result.x)||0,y:Number(result.y)||0,w:Number(result.width)||0,h:Number(result.height)||0}
            : null
          setHoverSelection(next)
        }
      } catch {}
      finally {
        hoverLookupBusyRef.current = false
        const latest = hoverPointRef.current
        if (latest && (Math.abs(latest.x - query.x) > 2 || Math.abs(latest.y - query.y) > 2))
          scheduleHoverLookup(latest)
      }
    }, 45)
  }
  const normalizeSelection = (a:Point,b:Point):Selection => ({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
  const selectionContains = (box:Selection,p:Point) => p.x>=box.x&&p.x<=box.x+box.w&&p.y>=box.y&&p.y<=box.y+box.h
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
  const editorAnnotations = ():Annotation[] => {
    const text=textInputRef.current.trim()
    if(!textEditorPoint||!text) return annotations
    const pending:Annotation={type:'text',...textEditorPoint,w:0,h:0,color:ink,fontSize:textFontSize,text}
    return edit.index<0?[...annotations,pending]:annotations.map((a,i)=>i===edit.index?pending:a)
  }
  const commitTextAnnotation = () => {
    if(!textEditorPoint) return
    const next=editorAnnotations()
    updateAnnotations(next)
    if(next.length>annotations.length) edit.select(annotations.length)
    cancelText()
  }
  const editText = (event:React.MouseEvent<HTMLCanvasElement>) => {
    if(historyAction||screenshotActionBusy||textEditorPoint) return
    const hit=edit.hit(canvasPoint(event))
    if(!hit) return
    const item=annotations[hit.index]
    if(item.type!=='text') return
    edit.select(hit.index)
    setInk(item.color)
    setTextFontSize(item.fontSize||32)
    textInputRef.current=item.text||''
    setTextInput(textInputRef.current)
    setTextEditorPoint({x:item.x,y:item.y})
  }
  const cancelPointer = () => {
    interactionRef.current=null
    edit.reset()
    setSelectionDraft(null)
    setDraft(null)
  }
  const pointerDown = (e:React.PointerEvent<HTMLCanvasElement>) => {
    if(!imageSize.width||!imageSize.height||historyAction||screenshotActionBusy||!e.isPrimary||e.button!==0) return
    const p=canvasPoint(e); e.currentTarget.setPointerCapture(e.pointerId)
    const current=selection
    if(textEditorPoint) { commitTextAnnotation();return }
    // Shift 允许在已有标注的笔画上起笔，也可优先拖动重合的截图选区手柄。
    if(current&&!e.shiftKey&&edit.begin(p)) return
    if(edit.index>=0) {
      edit.reset()
      if(mode==='text'&&!e.shiftKey) return
    }
    if(mode==='select') {
      if(current) {
        const handle=hitHandle(current,p)
        if(handle) { interactionRef.current={kind:'resize',handle,origin:p,selection:current}; return }
        if(selectionContains(current,p)) { interactionRef.current={kind:'move',origin:p,selection:current}; return }
        // 已完成的选区保持激活状态，直到用户显式点击“重新框选”。
        return
      }
      const autoSelection = hoverSelection && selectionContains(hoverSelection,p) ? hoverSelection : null
      pointerDownAutoSelectionRef.current = autoSelection
      pointerMovedRef.current = false
      replaceAnnotations([])
      interactionRef.current={kind:'select',origin:p,selection:null}
      setSelectionDraft(autoSelection || {x:p.x,y:p.y,w:0,h:0})
      return
    }
    if(!current || !selectionContains(current,p)) return
    if(mode==='text') {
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
    if(!e.isPrimary) return
    const rawPoint=canvasPoint(e)
    if(edit.move(rawPoint)) return
    if(!interaction) {
      if(selection&&annotations.length&&!textEditorPoint) edit.hover(rawPoint)
      if(mode==='select'&&!selection) scheduleHoverLookup(rawPoint)
      return
    }
    const p=interaction.selection&&interaction.kind==='draw' ? {x:Math.max(interaction.selection.x,Math.min(interaction.selection.x+interaction.selection.w,rawPoint.x)),y:Math.max(interaction.selection.y,Math.min(interaction.selection.y+interaction.selection.h,rawPoint.y))} : rawPoint
    if(interaction.kind==='select'&&!interaction.selection) {
      const moved = Math.abs(p.x-interaction.origin.x)>=4 || Math.abs(p.y-interaction.origin.y)>=4
      if (moved) {
        pointerMovedRef.current = true
        pointerDownAutoSelectionRef.current = null
        setHoverSelection(null)
        setSelectionDraft(updateSelectionFromInteraction(interaction,p))
      } else if (pointerDownAutoSelectionRef.current) {
        setSelectionDraft(pointerDownAutoSelectionRef.current)
      }
      return
    }
    if(interaction.kind==='select'||interaction.kind==='move'||interaction.kind==='resize') { setSelectionDraft(updateSelectionFromInteraction(interaction,p)); return }
    if(interaction.kind!=='draw') return
    const current=draft
    if(!current) return
    if(current.type==='pen') setDraft({...current,points:[...(current.points||[]),p]})
    else setDraft({...current,w:p.x-interaction.origin.x,h:p.y-interaction.origin.y})
  }
  const pointerUp = (e:React.PointerEvent<HTMLCanvasElement>) => {
    const interaction=interactionRef.current
    if(!e.isPrimary) return
    const p=canvasPoint(e)
    if(edit.move(p,true)||!interaction) return
    if(interaction.kind==='select'||interaction.kind==='move'||interaction.kind==='resize') {
      const next = interaction.kind === 'select' && !interaction.selection &&
          pointerDownAutoSelectionRef.current && !pointerMovedRef.current
        ? pointerDownAutoSelectionRef.current
        : updateSelectionFromInteraction(interaction,p)
      if(next.w>=4&&next.h>=4) setSelection(next)
      setSelectionDraft(null)
      setHoverSelection(null)
      setMode('select')
      pointerDownAutoSelectionRef.current = null
      pointerMovedRef.current = false
      interactionRef.current=null
      return
    }
    if(interaction.kind==='draw'&&draft&&interaction.selection) {
      const box=interaction.selection
      const end={x:Math.max(box.x,Math.min(box.x+box.w,p.x)),y:Math.max(box.y,Math.min(box.y+box.h,p.y))}
      const next=draft.type==='pen'?draft:{...draft,w:end.x-draft.x,h:end.y-draft.y}
      const valid=next.type==='pen'?(next.points||[]).length>1:
        next.type==='rect'?Math.min(Math.abs(next.w),Math.abs(next.h))>=4:Math.hypot(next.w,next.h)>=4
      if(valid) {
        edit.select(annotations.length)
        updateAnnotations(items=>[...items,next])
      }
    }
    setDraft(null); interactionRef.current=null
  }
  const renderOutput = (outputAnnotations = editorAnnotations()) => {
    const image=imageRef.current
    if(!image||!selection) return ''
    const output=document.createElement('canvas'); output.width=Math.max(1,Math.round(selection.w)); output.height=Math.max(1,Math.round(selection.h))
    const ctx=output.getContext('2d'); if(!ctx)return ''
    ctx.drawImage(image,selection.x,selection.y,selection.w,selection.h,0,0,output.width,output.height)
    ctx.translate(-selection.x,-selection.y)
    for (const item of outputAnnotations) drawAnnotation(ctx,item,selection.x+selection.w-item.x,image.naturalWidth)
    return output.toDataURL('image/png')
  }
  const finishScreenshot = async (force=false) => {
    if (screenshotClosingRef.current) return
    screenshotClosingRef.current = true
    resetHistoryAction()
    document.body.classList.add('screenshot-closing')
    try { await call('close_screenshot', force) } finally {
      // 在原生全屏窗口隐藏前保持已捕获画布挂载；若提前卸载会让隐藏的主窗口壳在切出时闪露一帧。
      setScreenshotActive(false)
      setShot('')
      screenshotPaintedId.current = ''
      imageSourceRef.current = ''
      imageRef.current = null
      paintedFrame.current = null
      setSelection(null)
      setSelectionDraft(null)
      setHoverSelection(null)
      setDraft(null)
      setTextEditorPoint(null)
      textInputRef.current = ''
      setTextInput('')
      screenshotClosingRef.current = false
      document.body.classList.remove('screenshot-closing')
    }
  }
  const takeShot = async () => {
    if (captureBusy||screenshotActionBusy) return
    setCaptureBusy(true)
    try {
      const result = await call('take_screenshot')
      if (result?.ok && result.dialog_id) return
      if (!result?.ok) {
        if (result?.message) showToast(result.message)
        return
      }
      resetHistoryAction()
      setShot(result.data||'')
      setImageSize({width:result.width||0,height:result.height||0})
      setScreenshotHistoryId(result.history_id||'')
      replaceAnnotations([])
      setSelection(null)
      setSelectionDraft(null)
      setMode('select')
      setScreenshotActive(true)
      setTab('screenshot')
      void refreshScreenshotHistory()
    } finally { setCaptureBusy(false) }
  }
  const pinShot = async () => {
    if (screenshotActionBusy||historyAction||!selectionView||screenshotClosingRef.current) return
    setScreenshotActionBusy('pin')
    try {
      const png=renderOutput()
      if(!png) { showToast('请先框选截图区域');return }
      const result=await call('pin_screenshot',png,selectionView.left/window.innerWidth,
        selectionView.top/window.innerHeight,selectionView.width/window.innerWidth)
      if(result?.ok) await finishScreenshot(true)
      else if(result) showToast(result.message||'无法钉到屏幕','error')
    } catch(error) {
      showToast(error instanceof Error?error.message:'无法钉到屏幕','error')
    } finally { setScreenshotActionBusy(null) }
  }
  const saveShot = async () => {
    if (screenshotActionBusy||historyAction) return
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
    if (screenshotActionBusy||historyAction) return
    const currentAnnotations=editorAnnotations()
    // 整像素、无标注的新截图可直接从冻结位图裁剪；小数选区沿用 Canvas 的采样规则。
    const nativeCrop = screenshotCaptureId && !screenshotHistoryId && !currentAnnotations.length &&
      selection && [selection.x,selection.y,selection.w,selection.h].every(Number.isInteger)
    const data=nativeCrop ? '' : renderOutput(currentAnnotations)
    if(!nativeCrop&&!data){showToast('请先框选截图区域');return}
    setScreenshotActionBusy('copy')
    try {
      commitTextAnnotation()
      const result=await call('copy_screenshot',data,screenshotHistoryId,currentAnnotations,selection,screenshotCaptureId)
      showToast(result?.message||'复制失败')
      if(result?.ok){
        if(result.history_id)setScreenshotHistoryId(result.history_id)
        await finishScreenshot(true)
      }
    } finally { setScreenshotActionBusy(null) }
  }
  const saveConfig = async (patch:Record<string,any>) => {
    if(Object.keys(patch).length>0&&Object.keys(patch).every(key=>key==='window_opacity'||key.startsWith('font_'))){
      try{await themeManager.change(patch);showToast('配置已保存')}catch(error){showToast(error instanceof Error?error.message:'配置保存失败','error')}
      return
    }
    setConfig(current=>({...current,...patch}));const r=await call('save_config',patch);if(r){setConfig(current=>({...current,...r}));showToast('配置已保存')}
  }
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
    try{await themeManager.change({theme:nextTheme},true)}catch(error){showToast(error instanceof Error?error.message:'主题保存失败','error')}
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
    changeUpdatePreview(false)
    showToast('调试模式已关闭')
  }
  const changeUpdatePreview = (enabled:boolean) => {
    setUpdatePreviewEnabled(enabled)
    saveUpdatePreviewPreference(enabled)
    if (!enabled) setUpdateDialog(current=>current==='preview-restart-confirm' ? null : current)
  }
  const confirmPreviewRestart = () => {
    setUpdateDialog(null)
    showToast('已模拟点击立即重启')
  }
  const refreshIosPatchInstalled = async () => {
    try {
      const result = await call('get_ios_patch_status', false)
      if (result && typeof result.installed === 'boolean') setIosPatchInstalled(result.installed)
    } catch {}
  }
  useEffect(() => {
    if (dialogMode) return
    void refreshIosPatchInstalled()
  }, [dialogMode])
  const refreshEnvironmentStatus = async (showLoading=true) => {
    if (showLoading) setEnvironmentLoading(true)
    try {
      const result = await call('get_environment_status')
      if (result?.ok) {
        if (typeof result.ios_patch_installed === 'boolean') setIosPatchInstalled(result.ios_patch_installed)
        setEnvironmentStatus({
          ok:true,
          winget_available:!!result.winget_available,
          ios_patch_installed:!!result.ios_patch_installed,
          tools:(Array.isArray(result.tools)?result.tools:[]).map((item:any)=>({
            key:String(item?.key||'') as EnvironmentTool['key'],name:String(item?.name||''),
            available:!!item?.available,path:String(item?.path||''),installing:!!item?.installing,error:String(item?.error||''),
            uninstallable:!!item?.uninstallable,version:String(item?.version||''),
          })).filter((item:EnvironmentTool)=>['adb','scrcpy','ffmpeg','ios_patch','apple_mobile_device'].includes(item.key)),
        })
      }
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
    setEnvironmentInstallProgress({key:tool.key,phase:'resolving',bytes_received:0,total_bytes:0,progress:-1,message:'正在连接内网资源服务...'})
    try {
      const result = await call('install_environment_tool',tool.key)
      showToast(result?.message||'无法启动安装', result?.ok === false ? 'error' : 'default')
      if (result?.ok && (tool.key === 'ios_patch' || tool.key === 'scrcpy' || tool.key === 'ffmpeg' || tool.key === 'apple_mobile_device')) {
        await Promise.all([refreshEnvironmentStatus(false), refreshAndroidDevices(true), refreshDeviceToolState()])
      }
    } finally {
      setEnvironmentInstallBusy('')
      setEnvironmentInstallProgress(null)
    }
  }
  const uninstallEnvironmentTool = async (tool:EnvironmentTool) => {
    if (environmentInstallBusy || !tool.uninstallable) return
    setEnvironmentInstallBusy(`${tool.key}:uninstall`)
    setEnvironmentInstallProgress(null)
    try {
      const result = tool.key === 'ios_patch'
        ? await call('uninstall_ios_patch')
        : await call('uninstall_environment_tool', tool.key)
      showToast(result?.message || (result?.ok ? `已卸载 ${tool.name}` : '卸载失败'), result?.ok ? 'default' : 'error')
      if (result?.ok) {
        await Promise.all([refreshEnvironmentStatus(false), refreshAndroidDevices(true), refreshDeviceToolState()])
      }
    } finally {
      setEnvironmentInstallBusy('')
      setEnvironmentInstallProgress(null)
    }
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
    if (!recordsWindow && !submissionDecisionWindow) return
    const closeRecordSurface=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||logRecordsBusy||submissionDecisionBusy) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if(submissionDecisionDialog) closeSubmissionDecision()
      else if(noTicketDetail) setNoTicketDetail(null)
      else void closeNativeDialog({action:'closed'})
    }
    window.addEventListener('keydown',closeRecordSurface)
    return ()=>window.removeEventListener('keydown',closeRecordSurface)
  },[recordsWindow,submissionDecisionWindow,logRecordsBusy,submissionDecisionBusy,submissionDecisionDialog,noTicketDetail])
  useEffect(() => {
    if (recordsWindow) return
    if (!environmentDialog && !clipboardClearDialog && !clipboardClearWindow && !cacheClearDialog && !updateDialog && !noTicketDetail && !(submissionRecordsOpen && !nativeRecordsAvailable)) return
    const closeDialog = (event:KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (environmentDialog) {
        event.preventDefault()
        if (!environmentInstallBusy) setEnvironmentDialog(false)
      } else if (clipboardClearDialog || clipboardClearWindow) {
        event.preventDefault()
        if (!clipboardClearBusy) closeClipboardClear()
      } else if (cacheClearDialog) {
        event.preventDefault()
        if (!cacheClearBusy) setCacheClearDialog(false)
      } else if (updateDialog) {
        event.preventDefault()
        if (!updateDialogBusy) {
          if (updateDialog === 'preview-restart-confirm') setUpdateDialog(null)
          else if (updateDialog === 'ready' || (updateDialog === 'restart-confirm' && updateState.status === 'ready')) void deferPreparedUpdate()
          else setUpdateDialog(null)
        }
      } else if (noTicketDetail) {
        event.preventDefault()
        setNoTicketDetail(null)
      } else if (submissionRecordsOpen && !nativeRecordsAvailable) {
        event.preventDefault()
        closeEmbeddedRecords()
      }
    }
    window.addEventListener('keydown',closeDialog)
    return () => window.removeEventListener('keydown',closeDialog)
  },[environmentDialog,environmentInstallBusy,clipboardClearDialog,clipboardClearWindow,clipboardClearBusy,cacheClearDialog,cacheClearBusy,updateDialog,updateDialogBusy,updateState.status,noTicketDetail,submissionRecordsOpen,recordsWindow,nativeRecordsAvailable])
  const selectAiTemplateEditor = (template:AiPromptTemplate) => {
    setAiTemplateEditorId(template.id)
    setAiTemplateDraftName(template.name)
    setAiTemplateDraftPrompt(template.prompt)
  }
  const persistAiPromptTemplates = async (templates:AiPromptTemplate[], message:string, action:'add'|'save'|'delete'='save') => {
    const previous = aiPromptTemplates
    const next = normalizeAiPromptTemplates(templates)
    setAiTemplateAction(action)
    setConfig(current=>({...current,ai_prompt_templates:next}))
    const result = await call('save_config',{ai_prompt_templates:next})
    setAiTemplateAction(null)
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
    let index = 1
    while (aiPromptTemplates.some(item => item.name === `自定义模板 ${index}`)) index++
    const template:AiPromptTemplate = {
      id:`prompt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`,
      name:`自定义模板 ${index}`,
      prompt:defaultAiPromptTemplate.prompt,
    }
    const saved = await persistAiPromptTemplates([...aiPromptTemplates,template],'提示词模板已新增','add')
    const selected = saved?.find(item=>item.id===template.id)
    if (selected) selectAiTemplateEditor(selected)
  }
  const saveAiPromptTemplate = async () => {
    const name = aiTemplateDraftName.trim()
    const prompt = aiTemplateDraftPrompt.trim()
    if (!name || !prompt) {
      showToast('请填写模板名称和系统提示词')
      return
    }
    if (aiPromptTemplates.some(item=>item.id!==aiTemplateEditorId && item.name===name)) {
      showToast('已存在同名提示词模板')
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
    const saved = await persistAiPromptTemplates(next,'提示词模板已删除','delete')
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
    return <label className="setting-row hotkey-setting-row" key={key}><div><b>{label}</b><span>{description}</span></div><div className={`hotkey-capture${editing?' is-editing':''}`}><input data-control="field" className="text-field hotkey-capture-input" readOnly value={value ? formatHotkey(value) : ''} placeholder="点击后按下快捷键" onClick={()=>beginHotkeyEdit(key)} onFocus={()=>{if(!editing)beginHotkeyEdit(key)}} onKeyDown={captureHotkey} aria-label={`${label}快捷键`}/>{editing&&<div className="hotkey-capture-actions"><Button variant="icon" type="button" className="hotkey-capture-confirm" title="保存快捷键" aria-label="保存快捷键" onMouseDown={e=>e.preventDefault()} onClick={()=>void commitHotkey(key)}><Check size={15}/></Button><Button variant="icon" type="button" className="hotkey-capture-cancel" title="取消修改" aria-label="取消修改" onMouseDown={e=>e.preventDefault()} onClick={cancelHotkeyEdit}><X size={15}/></Button></div>}</div></label>
  }
  const updateFontSetting = (key:string, value:number) => {
    void themeManager.change({[key]:value}).catch(error=>showToast(error instanceof Error?error.message:'字体设置保存失败','error'))
  }

  const themeManager=useThemeManager(config,setConfig,patch=>call('save_config',patch))
  const onlineThemes=useOnlineThemes(!dialogMode&&tab==='settings'&&settingsSection==='appearance')
  useEffect(()=>{if(themeManager.error)showToast(themeManager.error,'error')},[themeManager.error])
  const activeTheme=themeManager.tone
  const sceneTheme=themeManager.scene
  const activeThemePackage=themeManager.manifest
  const ThemeScene=themeManager.Scene
  const ThemeEntrance=themeManager.prelude?.Component
  const sceneThemeBusy=themeManager.busy
  const changeSceneTheme = async (next:SceneTheme) => {
    if(next===sceneTheme)return
    try{
      await themeManager.change({scene_theme:next})
      showToast('已切换到'+themePackages[normalizeThemePackage(next)].name+'主题')
    }catch(error){showToast(error instanceof Error?error.message:'界面风格保存失败','error')}
  }
  const selectSceneThemeCard = async (id:string, needsDownload:boolean, needsUpdate:boolean) => {
    if(needsDownload||needsUpdate){
      try{
        await onlineThemes.install(id)
        const label=themePackages[id]?.name||onlineThemes.items.find(item=>item.id===id)?.name||id
        showToast((needsUpdate?'已更新':'已下载')+label+'主题')
      }catch(error){showToast(error instanceof Error?error.message:'主题下载安装失败','error')}
      return
    }
    setApplyingThemeId(id)
    try { await changeSceneTheme(sceneThemeValue(id)) }
    finally { setApplyingThemeId('') }
  }
  const deleteImportedTheme = async (id:string) => {
    if (!id || deletingThemeId) return
    const label = themePackages[id]?.name || id
    setDeletingThemeId(id)
    try {
      const native = api()
      if (!native?.delete_theme_package) {
        showToast('当前宿主不支持删除主题','error')
        return
      }
      const result = await native.delete_theme_package(id)
      if (!result?.ok) {
        showToast(result?.message || '删除主题失败','error')
        return
      }
      await refreshThemeCatalog(true)
      if (result.fallback_to_classic) {
        themeManager.receiveExternal({...config, scene_theme:'none'})
        setConfig(current => ({...current, scene_theme:'none'}))
        showToast(`已删除「${label}」，并切回经典主题`)
      } else {
        showToast(`已删除「${label}」主题`)
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '删除主题失败','error')
    } finally {
      setDeletingThemeId('')
    }
  }
  const activeThemeAccent = {color:activeThemePackage.interaction[activeTheme].accent,foreground:activeThemePackage.interaction[activeTheme].foreground}
  const screenMirrorMessage = (screenMirror.error || '').split(/\r?\n/).filter(Boolean).pop() || ''
  const openSettings = () => {
    setClipboardPopup(false)
    setSettingsSection('appearance')
    setTab('settings')
  }
  const styleVariables = {...themeManager.variables,'--df-screenshot-history-height':`${clampPanelPercent(config.screenshot_history_height)}%`,'--df-window-scale':String(windowScale)} as React.CSSProperties
  useEffect(() => {
    if (clipboardDialog) void loadClipboardView()
    else if (clipboardClearWindow) void loadSystemDialogs()
    else if (submissionRecordsWindow) void loadSubmissionRecordsDialog()
    else if (deviceLogsWindow) void loadDeviceLogDialogs()
    else if (submissionDecisionWindow) void loadSubmissionDecisionDialog()
    else if (iosScreenWindow) void loadIosScreenWindow()
    else if (dialogMode === 'monitor-confirm' || dialogMode === 'monitor-report') void loadMonitorDialog()
  }, [dialogMode, clipboardDialog, clipboardClearWindow, iosScreenWindow, submissionRecordsWindow, deviceLogsWindow, submissionDecisionWindow])
  useEffect(() => {
    if (!screenshotDialog || !configReady) return
    // 通过浏览器计算包含 CSS 变量在内的主题遮罩底色 RGBA，供原生位图预览使用完全一致的半透明遮罩通道。
    const probe = document.createElement('canvas')
    probe.width = probe.height = 1
    probe.hidden = true
    Object.entries(themeManager.variables).forEach(([key,value]) => probe.style.setProperty(key,String(value)))
    probe.style.color = 'var(--df-capture-dim)'
    document.body.appendChild(probe)
    const context = probe.getContext('2d')
    if (context) {
      context.fillStyle = getComputedStyle(probe).color
      context.fillRect(0,0,1,1)
    }
    const dim = context ? Array.from(context.getImageData(0,0,1,1).data) : [0,0,0,0]
    probe.remove()
    const dimKey = dim.join(',')
    if (lastScreenshotDimRef.current === dimKey) return
    lastScreenshotDimRef.current = dimKey
    window.chrome?.webview?.postMessage({kind:'screenshot-renderer-ready',dialog_id:dialogId,capture_dim:dim})
  }, [screenshotDialog,configReady,themeManager.variables])
  const submissionDialogBug = submissionDecisionDialog?.response.outcome?.action === 'create_bug'
    ? submissionDecisionDialog.response.outcome
    : null
  const selectionView = activeSelection && imageSize.width ? {left:canvasFrame.left+activeSelection.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+activeSelection.y*canvasFrame.height/imageSize.height,width:activeSelection.w*canvasFrame.width/imageSize.width,height:activeSelection.h*canvasFrame.height/imageSize.height} : null
  const selectedAnnotation = textEditorPoint?undefined:edit.selected
  const annotationMode = mode !== 'select'||!!selectedAnnotation||!!textEditorPoint
  useLayoutEffect(() => {
    const toolbar = screenshotToolbarRef.current
    if (!screenshotActive || !selection || !toolbar) return
    const measure = () => {
      const width = toolbar.offsetWidth
      const height = toolbar.offsetHeight
      setScreenshotToolbarSize(current => Math.abs(current.width-width)<.5 && Math.abs(current.height-height)<.5
        ? current : {width,height})
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(toolbar)
    return () => observer.disconnect()
  },[screenshotActive,!!selection])
  const toolbarHeight = Math.min(screenshotToolbarSize.height || (annotationMode ? 166 : 114),viewport.height-24)
  const toolbarBelow = selectionView ? selectionView.top+selectionView.height+12 : 24
  const toolbarTop = selectionView ? Math.max(12,Math.min(viewport.height-toolbarHeight-12,
    toolbarBelow+toolbarHeight<=viewport.height-12 ? toolbarBelow : selectionView.top-toolbarHeight-12)) : 24
  const toolbarHalfWidth = Math.min(screenshotToolbarSize.width || 720,viewport.width-24)/2
  const toolbarMinCenter = 12+toolbarHalfWidth
  const toolbarMaxCenter = Math.max(toolbarMinCenter,viewport.width-12-toolbarHalfWidth)
  const toolbarLeft = selectionView ? Math.max(toolbarMinCenter,Math.min(toolbarMaxCenter,(selectionView.left+selectionView.width/2))) : canvasFrame.left + canvasFrame.width/2
  const resetSelection = () => {
    interactionRef.current = null
    pointerDownAutoSelectionRef.current = null
    pointerMovedRef.current = false
    setSelection(null)
    setSelectionDraft(null)
    setHoverSelection(null)
    replaceAnnotations([])
    setMode('select')
  }
  const toolbarAction = (next:typeof mode) => {
    commitTextAnnotation()
    edit.reset()
    setMode(next)
    setDraft(null)
  }
  const textEditorView = textEditorPoint && imageSize.width ? {left:canvasFrame.left+textEditorPoint.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+textEditorPoint.y*canvasFrame.height/imageSize.height} : null
  const textEditorFontSize = imageSize.width ? Math.max(12, textFontSize * canvasFrame.width / imageSize.width) : textFontSize
  const textEditorWidth = textEditorView && imageSize.width && activeSelection ? Math.max(40, Math.min((activeSelection.x + activeSelection.w - textEditorPoint!.x) * canvasFrame.width / imageSize.width, viewport.width - textEditorView.left - 14)) : 180
  const handleCancelScreenshot = (event:React.PointerEvent<HTMLButtonElement>) => { event.preventDefault(); event.stopPropagation(); void finishScreenshot(true) }
  const footerUpdate = clipboardPopup ? null : resolveFooterUpdate(updatePreview, updateState)
  return <ThemePackageProvider value={activeThemePackage} runtime={themeManager.runtime}>
    <Suspense fallback={null}>{(screenshotDialog||screenshotActive)&&<ScreenshotEditor model={{
      activeTheme, activeThemeAccent, styleVariables, screenshotActive:screenshotDialog||screenshotActive, canvasRef:attachCanvas, pointerDown, pointerMove, pointerUp, cancelPointer, editText,
      overlay:edit.overlay, canvasFrame, imageSize, sliderProps:edit.sliderProps, deleteSelected:edit.remove,
      screenshotHistoryCollapsed, setScreenshotHistoryCollapsed, screenshotHistory, historyStatus, refreshScreenshotHistory, screenshotHistoryId,
      historyAction, openScreenshotHistory, deleteScreenshotHistory, selection, selectionView, activeSelection, handlePositions, toolbarLeft, toolbarTop, screenshotToolbarRef,
      mode, toolbarAction, resetSelection, annotationColors, rangeProgressStyle, screenshotActionBusy,
      styleType:textEditorPoint?'text':selectedAnnotation?.type||mode,
      ink:selectedAnnotation?.color??ink, strokeWidth:selectedAnnotation?.width??strokeWidth, textFontSize:selectedAnnotation?.fontSize??textFontSize,
      setInk:(color:string)=>selectedAnnotation?edit.style({color}):setInk(color),
      setStrokeWidth:(width:number)=>selectedAnnotation?edit.style({width}):setStrokeWidth(width),
      setTextFontSize:(fontSize:number)=>selectedAnnotation?edit.style({fontSize}):setTextFontSize(fontSize),
      clearAnnotations:()=>{resetAnnotationEdit();updateAnnotations([])}, annotations, annotationUndoRef, annotationRedoRef, undoAnnotations, redoAnnotations, saveShot, copyShot, pinShot, handleCancelScreenshot,
      requestScreenshotAiSubmission, monitorBusy, annotationMode, textEditorView, textEditorRef, textInput, setTextInput, textInputRef,
      commitTextAnnotation, resetAnnotationEdit, textEditorWidth, textEditorFontSize, toast, toastKind
    }} />}</Suspense>    {(!dialogMode||clipboardDialog)&&<div className={`app-shell theme-${activeTheme}${clipboardPopup ? ' clipboard-popup' : ''}${windowFullscreen&&!clipboardPopup ? ' window-fullscreen' : ''}${config.separate_screen_mode&&!clipboardPopup ? ' separate-screen-mode' : ''}${windowLayoutTransition ? ' window-layout-transition' : ''}${windowResizing&&!clipboardPopup ? ' window-resizing' : ''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>

    {ThemeScene&&!clipboardPopup&&<ThemeScene key={themeManager.id} tone={activeTheme}
      entrance={themeManager.entrance}
      visible={devicePageVisible&&!screenshotActive&&!windowLayoutTransition&&!themeManager.contrast}
      appFocused={irisAppFocused}
      resizing={windowResizing}
      videoActive={tab==='device'&&allowMirror&&!config.separate_screen_mode&&screenMirror.active}
      layoutKey={`${tab}:${settingsSection}:${config.separate_screen_mode}:${selectedDeviceSerial}:${!!selectedDevice}`}/>}
    {ThemeEntrance&&!clipboardPopup&&<ThemeEntrance key={themeManager.prelude!.id} tone={themeManager.prelude!.tone}
      visible={devicePageVisible&&!screenshotActive&&!windowLayoutTransition&&!themeManager.contrast}
      complete={themeManager.prelude!.complete}/>}
    <AppHeader model={{openingRecords,zentaoConnection, submissionRecordsOpen, openSubmissionRecords, call, windowFullscreen, toggleWindowFullscreen}} />

    <div className="body">
      <AppSidebar model={{tab, setClipboardPopup, setTab, openSettings}} />
      <main className="main">
        <Suspense fallback={<PageLoading/>}>{tab==='clipboard'&&<ClipboardView model={{filteredClips:clips, clipStatus, clipboardPopup, clipboardDialog, beginDialogDrag, setClipboardClearDialog:(open:boolean)=>{if(open)openClipboardClearConfirm();else setClipboardClearDialog(false)}, clipSearchRef, clipQuery, scheduleClipSearch, refreshClips, clipGridRef, handleClipWheel, call, showToast}} />}
        {tab==='screenshot'&&<section className="view screenshot-view" data-scene-region="panel" data-scene-key="screenshot-entry" data-scene-decoration="none"><div className="eyebrow">CAPTURE STUDIO</div><h1>截图</h1><p className="subheading">使用快捷键或按钮进入全屏截图模式。</p><Button variant="confirm" className="primary" onClick={takeShot} busy={captureBusy} icon={<Camera size={16}/>}>立即截图</Button></section>}
        {tab==='aether'&&<section className="view aether-page" aria-label="Aether"><div className="aether-viewport" data-scene-region="media" data-scene-key="aether-host"/></section>}
        {tab==='pc-desktop'&&<PcDesktopView templates={aiPromptTemplates} activeTheme={activeTheme} accent={activeThemeAccent.color} styleVariables={styleVariables} onSubmitPcAnalysis={submitPcLogAnalysis} />}</Suspense>
        {tab==='device'&&<DeviceToolsView separate={!allowMirror||!!config.separate_screen_mode} hasDevice={!!selectedDevice}
          resolution={selectedDevice?.resolution} previewWidth={screenMirror.width} previewHeight={screenMirror.height}
          screen={allowMirror&&!config.separate_screen_mode&&selectedDevice&&<section className="device-screen-panel" data-scene-region="media" data-scene-key="phone-screen">
              <div className="device-screen-native">
                {!isIosDevice&&<Button busy={screenPowerBusy} variant="icon" className="device-screen-power" type="button" title="切换手机屏幕电源" aria-label="切换手机屏幕电源" disabled={screenPowerBusy||!deviceReady} style={screenViewportFrame?{top:screenViewportFrame.y+7,left:screenViewportFrame.x+7}:undefined} onClick={()=>void toggleDeviceScreenPower()} icon={<Power size={14}/>}/>}
                <div className={`device-screen-status${screenMirror.ready&&screenRevealState!=='waiting'?' ready':screenMirror.error?' error':''}`} style={screenViewportFrame?{top:screenViewportFrame.y+9,right:screenViewportFrame.x+7}:undefined}>
                  <span>{screenMirror.ready&&screenRevealState!=='waiting'?'在线':iosLogOnlyActive?'仅抓日志':screenMirror.error?'离线':isIosDevice?(deviceReady?(((iosHotspot?.matched||iosSkipQrToMirror)&&!iosShowQrOverride)||screenMirror.ready?'等待镜像':'连接热点'):'等待信任'):'连接中'}</span>
                </div>
                <div className={`device-screen-viewport screen-${screenRevealState}`}>
                  <canvas ref={screenCanvasRef} className={`device-screen-canvas screen-${screenRevealState}`} tabIndex={isIosDevice?-1:0} aria-label={isIosDevice?'iPhone 实时屏幕镜像':'手机实时屏幕，可点击、滑动和输入'}
                    onPointerDown={isIosDevice?undefined:handleScreenPointerDown} onPointerMove={isIosDevice?undefined:handleScreenPointerMove}
                    onPointerUp={isIosDevice?undefined:event=>finishScreenPointer(event)} onPointerCancel={isIosDevice?undefined:event=>finishScreenPointer(event,true)}
                    onFocus={isIosDevice?undefined:()=>screenKeyboardRef.current?.focus({preventScroll:true})}
                    onAnimationEnd={event=>{if(event.animationName==='device-screen-reveal'){window.clearTimeout(screenRevealTimerRef.current);screenRevealTimerRef.current=0;setScreenRevealState('revealed')}}}
                    onContextMenu={event=>event.preventDefault()}/>
                  {!isIosDevice&&<textarea ref={screenKeyboardRef} className="device-screen-keyboard" aria-label="手机键盘输入"
                    autoCapitalize="off" autoCorrect="off" spellCheck={false}
                    onInput={handleScreenTextInput} onKeyDown={handleScreenKeyDown}/>}
                  {(screenRevealState==='waiting'||!!screenMirror.error)&&(isIosDevice&&selectedDevice
                    ? <IosMirrorGuide
                        deviceReady={deviceReady}
                        deviceStateMessage={selectedDevice.state_message}
                        mirrorError={screenMirror.error?screenMirrorMessage:''}
                        mirrorReady={screenMirror.ready}
                        mirrorDeviceName={screenMirror.device_name||'Iris'}
                        hotspot={iosHotspot}
                        hotspotLoading={iosHotspotLoading}
                        logOnlyActive={iosLogOnlyActive}
                        logOnlyBusy={iosLogOnlyBusy}
                        showQrOverride={iosShowQrOverride}
                        skipQrToMirror={iosSkipQrToMirror}
                        onEnableLogOnly={()=>void setIosLogOnlyMode(true)}
                        onDisableLogOnly={()=>void setIosLogOnlyMode(false)}
                        onRefreshHotspot={()=>void refreshIosHotspotStatus(selectedDeviceSerial,true)}
                        onShowQr={()=>{setIosShowQrOverride(true);setIosSkipQrToMirror(false)}}
                        onSkipQrToMirror={()=>{setIosSkipQrToMirror(true);setIosShowQrOverride(false)}}
                      />
                    : <div className={`device-screen-placeholder${screenMirror.error?' error':''}`}>
                        {screenMirror.error?<Monitor size={28}/>:<Loading size="panel"/>}
                        <b>{!selectedDevice?'等待设备连接':screenMirror.error?'实时画面连接失败':'正在连接手机画面'}</b>
                        <span title={screenMirrorMessage}>{!selectedDevice?'连接 Android 或 iPhone 设备后显示':screenMirror.error?screenMirrorMessage:screenMirrorMessage||'请保持手机解锁并允许 USB 调试'}</span>
                      </div>)}
                </div>
              </div>
            </section>}
          selector={<div data-control="card" className="device-selector-bar" data-scene-region="panel" data-scene-key="phone-device" data-scene-decoration="edge">
                <div className="device-selector-identity">
                  <span className="device-selector-icon"><Smartphone size={18}/><i className={`device-state-dot ${deviceReady?'online':'offline'}`}/></span>
                  <div>
                    <span>当前设备 · {androidDevices.length ? `${androidDevices.length} 台设备` : !deviceDiscoveryReady?'正在检测':'未检测到设备'}</span>
                    <div className="device-name"><b>{selectedDevice ? ([selectedDevice.manufacturer,selectedDevice.model].filter(Boolean).join(' ')||selectedDevice.serial) : deviceError?'设备检测异常':!deviceDiscoveryReady?'正在检测设备':'等待设备连接'}</b>
                      {deviceReady&&<DeviceInfo key={JSON.stringify([selectedDevice.serial,selectedDevice.connection_revision])} device={selectedDevice} apps={androidLogApps} openAssets={assets.open}/>}
                    </div>
                  </div>
                </div>
                <div ref={deviceSelectRef} className={`device-select${deviceMenuOpen?' open':''}`}>
                  <button data-control="dropdown" type="button" className="device-select-trigger" disabled={deviceLoading||!androidDevices.length||monitorBusy} aria-label="选择设备" aria-haspopup="listbox" aria-expanded={deviceMenuOpen} onClick={()=>setDeviceMenuOpen(open=>!open)}><span>{selectedDevice ? `${selectedDevice.model||selectedDevice.serial} · ${androidDeviceStateLabel[selectedDevice.state] || '设备异常'}` : deviceError?'设备检测异常':!deviceDiscoveryReady?'正在检测设备':'暂无设备'}</span><ChevronDown size={15}/></button>
                  {deviceMenuOpen&&<div data-control="dropdownPopup" className="device-select-menu" data-scene-region="overlay" data-scene-key="phone-device-menu" role="listbox" aria-label="设备列表">{androidDevices.map(device=><button data-control="dropdownOption" type="button" role="option" aria-selected={device.serial===selectedDeviceSerial} className={device.serial===selectedDeviceSerial?'selected':''} key={device.serial} onClick={()=>{setDeviceMenuOpen(false);selectedDeviceSerialRef.current=device.serial;setSelectedDeviceSerial(device.serial);void refreshAndroidDevices(true)}}><span><b>{device.model||device.serial}</b><small>{device.platform==='ios'?'[iOS] ':'[Android] '}{device.serial}</small></span>{device.serial===selectedDeviceSerial?<Check size={15}/>:<i className={device.state==='device'?'online':''}/>}</button>)}</div>}
                </div>
                <div className="device-selector-actions">
                  {canReopenSeparateScreen&&<Button variant="normal" className="device-reopen-screen" type="button" title={isIosDevice?'重新展开 iPhone 实时镜像窗口':'重新打开手机实时画面窗口'} disabled={manualScreenBusy} busy={manualScreenBusy} onClick={()=>void reopenSeparateScreen()} icon={<Monitor size={14}/>}>打开画面</Button>}
                  <Button variant="icon" className="icon-btn device-refresh" type="button" title="刷新设备" aria-label="刷新设备" disabled={deviceLoading} onClick={()=>void refreshAndroidDevices()} busy={deviceLoading} icon={<RefreshCw size={16}/>}/>
                </div>
              </div>}
          packages={<ReleasePackageCard model={releasePackages} selectedDevice={selectedDevice} deviceReady={deviceReady}/>}
          notice={<>{deviceError&&<div className="device-alert" data-scene-region="toolbar" data-scene-key="phone-alert"><Terminal size={17}/><span>{deviceError}</span></div>}
              {!deviceError&&!selectedDevice&&<div className="device-empty" data-scene-region="panel" data-scene-key="phone-empty" data-scene-decoration="edge"><Smartphone size={30}/><b>{deviceDiscoveryReady?'未发现手机设备':'正在检测手机设备'}</b><span>{deviceDiscoveryReady?(iosPatchInstalled?'连接 Android（开启 USB 调试）或 iPhone（信任此电脑）后刷新':'连接 Android 设备（开启 USB 调试）后刷新'):'正在读取已连接的手机，请稍候'}</span></div>}
            </>}
          monitor={selectedDevice&&<section data-control="card" className={`device-action-panel device-monitor-panel${monitorState.active?' active':''}`} data-scene-region="panel" data-scene-key="phone-monitor" data-scene-decoration="edge">
                <div className={assetsEnabled?'device-manual-tools':'device-action-compact'}>
                  {assetsEnabled?<>
                  <Button busy={manualScreenBusy} disabled={!deviceReady||!manualRevision} onClick={toggleManualScreen}
                    icon={<Smartphone size={15}/>}>{(config.separate_screen_mode?(isIosDevice?!!iosScreenWindowId:manualExternalActive):embeddedRequested)?'停止投屏':'开始投屏'}</Button>
                  <Button busy={monitorBusy} disabled={!deviceReady||!manualRevision||monitorState.stopping||(monitorState.active&&monitorState.device!==selectedDeviceSerial)}
                    aria-label={monitorState.active?'停止监听':'开始监听'} onClick={toggleManualMonitor} icon={<Radio size={15}/>}>
                    {!monitorState.active?'开始监听':monitorState.device!==selectedDeviceSerial?'其他设备监听中':
                      <>停止监听 <MonitorElapsed monitor={monitorState} visible={devicePageVisible}/></>}
                  </Button>
                  </>:<div className="device-action-label"><span><Radio size={18}/></span><div className="device-action-copy"><b className="df-feature-title-text">手机监听</b><small>{monitorState.active?<>{iosLogOnlyActive&&!screenMirror.ready?'仅抓日志 · ':''}常驻抓取 <MonitorElapsed monitor={monitorState} visible={devicePageVisible}/></>:isIosDevice?(deviceReady?(screenMirror.ready?'正在同步启动日志与录屏...':'等待屏幕镜像，可在投屏引导中选择「仅抓日志」'):'请先在 iPhone 上信任此电脑'):'设备连接后自动开始常驻抓取'}</small></div></div>}
                  {(!assetsEnabled||monitorState.active)&&<Button busy={monitorBusy||openingMonitor} variant="confirm" className="primary" type="button" disabled={monitorBusy||!monitorState.active||(assetsEnabled&&monitorState.device!==selectedDeviceSerial)} onClick={requestPhoneMonitorSubmission} icon={<Sparkles size={15}/>}>{monitorBusy?'处理中':'AI 一键提单'}</Button>}
                </div>
              </section>}
          records={selectedDevice&&<section data-control="card" className="device-operation-panel" aria-label="操作记录" data-scene-region="panel" data-scene-key="phone-activity" data-scene-decoration="none">
                <div className="device-operation-heading">
                  <span><HistoryIcon size={15}/><b className="df-feature-title-text">操作记录</b></span>
                  <div className="device-operation-heading-actions">
                    <Button variant="normal" className="device-operation-log-button" type="button" onClick={()=>void openDeviceLogRecords()} busy={openingLogs} icon={<FileText size={14}/>}>日志记录</Button>
                    <span className="device-operation-clear-slot">
                      <small>{deviceOperations.length}条</small>
                      <Button iconOnly variant="delete" className="device-operation-clear-button" type="button" title="清空操作记录" aria-label="清空操作记录" disabled={!deviceOperations.length} onClick={()=>{setDeviceOperations([]);showToast('操作记录已清空')}}><Trash2 size={14}/></Button>
                    </span>
                  </div>
                </div>
                <div className="device-operation-list" role="log" aria-live="polite">
                  {deviceOperations.length ? deviceOperations.map((item,index)=>{
                    const hasFeedback = !!item.submissionId
                    const pending = hasFeedback && feedbackPending===item.submissionId
                    const message = pending?'正在读取禅道回显':item.message
                    const feedbackProps = hasFeedback ? {
                      'aria-busy':pending,
                      role:'button',tabIndex:0,'aria-label':`${item.feature}，${message}，查看禅道回显`,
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
                          <span className="device-operation-latest-head"><span><b>{item.feature}</b><em>最近任务</em><em className={`operation-state ${item.status}`}>{item.statusLabel||deviceOperationStatusLabel(item.status)}</em></span><span className="device-operation-latest-actions"><time>{item.time}</time></span></span>
                          <p>{message}</p>
                          {item.url?<Button variant="normal" type="button" className="device-operation-link" title={item.url} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}>{item.linkLabel||item.url}<ArrowUpRight size={12}/></Button>:item.path&&<small title={item.path}>位置：{item.path}</small>}
                        </div>
                      </div>
                    : <div className={`device-operation-item device-operation-history ${item.status}${hasFeedback?' has-submission-feedback':''}`} key={item.id} aria-label={`${item.feature}，${item.message}，${item.time}`} title={hasFeedback?`${item.message} · 点击查看禅道回显`:item.message} {...feedbackProps}>
                        <i aria-hidden="true"/>
                        <div className="device-operation-history-copy"><b>{item.feature}</b><em>{message}</em></div>
                        <span className="device-operation-history-tail"> {item.url&&<Button variant="icon" type="button" title={item.linkLabel||item.url} aria-label={item.linkLabel||'打开相关链接'} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}><ArrowUpRight size={12}/></Button>}<time>{item.time}</time></span>
                      </div>
                  }) : <div className="device-operation-empty">操作功能后，结果会显示在这里</div>}
                </div>
              </section>}
        />}

                    <Suspense fallback={<PageLoading/>}>{tab==='settings'&&<SettingsView model={{applyingThemeId,deletingThemeId,deleteImportedTheme,aiTemplateAction,sceneThemeBusy,onlineThemes,selectSceneThemeCard,appliedTheme:activeTheme,appliedScene:sceneTheme,settingsSection, setSettingsSection, config, separateScreenBusy, changeSeparateScreenMode, changeTheme, updateFontSetting, formatFileSize, saveConfig, hotkeyField, chooseScreenshotOutputDir, zentaoConfigExpanded, setZentaoConfigExpanded, zentaoConnection, zentaoLoading, zentaoPasswordVisible, setZentaoPasswordVisible, zentaoConfig, zentaoBusy, updateZentaoConfig, zentaoStatus, validateZentaoConfig, saveZentaoConfig, submissionRecordingRadiusOptions, normalizeSubmissionRecordingRadius, submissionEchoBusy, changeSubmissionEcho, aiTemplateBusy, aiPromptTemplates, aiTemplateEditorId, addAiPromptTemplate, selectAiTemplateEditor, aiTemplateDraftName, setAiTemplateDraftName, aiTemplateDraftPrompt, setAiTemplateDraftPrompt, deleteAiPromptTemplate, saveAiPromptTemplate, call, setConfig, showToast, formatEndpointHost, debugVersionDraft, setDebugVersionDraft, saveDebugVersion, disableDebugMode, updatePreviewEnabled, changeUpdatePreview, openEnvironmentDialog, setCacheClearDialog, updateState, runUpdateAction, debugUnlockClicksRef, refreshReleasePackages:releasePackages.refresh}} />}</Suspense>

       </main>
       </div>
       {assetDialogOpen&&assets.dialog}
       <footer className="app-footer" data-scene-region="chrome" data-scene-key="window-footer">
         <div className="footer-status-slot">
           {/* 状态文本保留底栏原有的行盒高度，更新操作覆盖在同一区域。 */}
           <span aria-hidden={!!footerUpdate}><i className="status-dot"/> 后台服务可用</span>
           {footerUpdate && <UpdateRestartButton
             version={footerUpdate.version}
             simulated={footerUpdate.simulated}
             restarting={!footerUpdate.simulated && (updateDialogBusy || updateState.status==='applying')}
             onRestart={()=>footerUpdate.simulated ? setUpdateDialog('preview-restart-confirm') : void applyPreparedUpdate()}
           />}
         </div>
         {uiFeatureVisibility.issueFeedback&&<span className="app-footer-meta"><span className="app-footer-feedback"><Button variant="normal" type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true">问题反馈</Button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button data-control="listItem" type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button data-control="listItem" type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span>}</footer>
    </div>}
    {!clipboardDialog&&!screenshotDialog&&<div className={`app-shell dialog-shell theme-${activeTheme}${dialogMode?' dialog-window':''}${dialogMode==='monitor-confirm'||dialogMode==='monitor-report'?' monitor-workflow-window':''}${recordsWindow||submissionDecisionWindow?' records-workflow-window':''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
    <Suspense fallback={null}>
    {(!nativeRecordsAvailable||submissionRecordsWindow)&&submissionRecordsOpen&&<SubmissionRecordsDialog model={{submissionRecordsOpen, submissionHistory, closeEmbeddedRecords, feedbackPending, openSubmissionFeedback, refreshSubmissionTask, submissionRefreshBusy, retrySubmissionTask, submissionRetryBusy, call, activeTheme, activeThemeAccent, styleVariables, standalone:submissionRecordsWindow, beginDialogDrag, closeRecordsWindow:()=>void closeNativeDialog({action:'closed'}), minimizeRecordsWindow:()=>void call('minimize_webview_dialog',dialogId)}} />}
    {(logRecordsDialog||!!noTicketDetail)&&<DeviceLogDialogs model={{logRecordsDialog, activeTheme, activeThemeAccent, styleVariables, logRecordsBusy, setLogRecordsDialog, allLogRecordsSelected, selectableLogRecords, toggleAllLogRecords, selectedLogRecordIds, deleteSelectedLogRecords, selectedDevice, selectedDeviceSerial, deviceLogRecords, logRecordsLoading, androidLogApps, submissionTaskByRecordId, toggleLogRecord, noTicketDetail, setNoTicketDetail, call, analyzeDeviceLogRecord, formatElapsed, formatFileSize, openSubmissionDecision, refreshSubmissionTask, submissionRefreshBusy, standalone:deviceLogsWindow, beginDialogDrag, closeRecordsWindow:()=>void closeNativeDialog({action:'closed'}), minimizeRecordsWindow:()=>void call('minimize_webview_dialog',dialogId)}} />}
    {submissionDecisionDialog&&<SubmissionDecisionDialog model={{submissionDecisionDialog, submissionDecisionBusy, closeSubmissionDecision, submissionDecisionSteps, setSubmissionDecisionSteps, submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult, submissionDecisionActualResult, setSubmissionDecisionActualResult, submissionDecisionPreconditionVisible, submissionDecisionTestVersion, setSubmissionDecisionTestVersion, submissionDecisionOsVersion, setSubmissionDecisionOsVersion, submissionDecisionRemark, setSubmissionDecisionRemark, requiresSubmissionConfirmation, submissionDialogBug, confirmSubmissionDecision, call, activeTheme, activeThemeAccent, styleVariables, standalone:submissionDecisionWindow, beginDialogDrag, closeDecisionWindow:()=>void closeNativeDialog({action:'closed'}), minimizeDecisionWindow:()=>void call('minimize_webview_dialog',dialogId)}} />}
    {(!dialogMode||dialogMode==='monitor-confirm'||dialogMode==='monitor-report')&&monitorDialog&&monitorSession&&<MonitorDialog model={{monitorAction,monitorImageRole,dialogMode, monitorDialog, monitorSession, activeTheme, beginDialogDrag, monitorBusy, closeNativeDialog, cancelPhoneMonitorAiReport, monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs, finishPhoneMonitorWithoutBug, confirmPhoneMonitorBug, monitorPreparingReport, monitorAiSupplement, setMonitorAiSupplement, monitorScreenshotPreview, openSupplementalImagePreview, monitorPreviewSegment, monitorPreviewMounted, monitorPreviewRef, monitorFrames, monitorPreviewState, monitorTemplateSelectRef, monitorTemplateMenuOpen, setMonitorTemplateMenuOpen, linkedReview, monitorAiTemplate, aiPromptTemplates, setMonitorAiTemplateId, setMonitorSystemPromptDraft, monitorRestoredSystemPromptRef, rememberLastAiTemplate, aiTemplateBusy, monitorSystemPromptDraft, saveMonitorSystemPrompt, pasteMonitorSupplementalImages, monitorExpectedImages, monitorImagePasting, chooseMonitorSupplementalImages, monitorSupplementalImages, setMonitorSupplementalImages, monitorActualImages, monitorIncludeDefectFrame, setMonitorIncludeDefectFrame, monitorActualImageCount, monitorActualImagesMissing, currentMonitorDefectFrame, formatPreciseElapsed, openMonitorFrameInViewer, monitorTimelineMax, monitorDefectSecond, rangeProgressStyle, beginMonitorTimelineInteraction, setMonitorTimelinePosition, updateMonitorTimelinePreview, monitorTimelineInteractingRef, monitorAnalysisRecordId, submitPhoneMonitorAiAnalysis, monitorPreconditionVisible, monitorPreconditionTestVersion, setMonitorPreconditionTestVersion, monitorPreconditionOsVersion, setMonitorPreconditionOsVersion}} />}
    {iosScreenWindow&&<IosScreenWindow model={{serial:selectedDeviceSerial, deviceName:dialogDeviceName, initialState:iosScreenInitialState, beginDialogDrag, minimizeWindow:()=>void call('minimize_webview_dialog',dialogId), closeWindow:()=>void closeNativeDialog({action:'closed'}), showToast}} />}
    {(cacheClearDialog||clipboardClearDialog||clipboardClearWindow||environmentDialog||!!updateDialog)&&<SystemDialogs model={{cacheClearDialog, cacheClearBusy, setCacheClearDialog, clearDeviceCache, clipboardClearDialog:clipboardClearDialog||clipboardClearWindow, clipboardClearBusy, setClipboardClearDialog, clearClipboardHistory, clipboardClearStandalone:clipboardClearWindow, beginDialogDrag, closeClipboardClear, environmentDialog, activeTheme, activeThemeAccent, styleVariables, setEnvironmentDialog, environmentStatus, environmentLoading, environmentInstallBusy, environmentInstallProgress, installEnvironmentTool, uninstallEnvironmentTool, refreshEnvironmentStatus, updateDialog, updateState, formatFileSize, updateDialogBusy, setUpdateDialog, confirmUpdateDownload, deferPreparedUpdate, applyPreparedUpdate, confirmPreviewRestart}} />}
    </Suspense>
    {submissionNotice&&<div className="submission-front-notice" role="alert" aria-live="assertive">
      <CircleAlert size={18}/><div><b>提单失败</b><span>{submissionNotice}</span></div><Button variant="icon" type="button" title="关闭提示" aria-label="关闭提单失败提示" onClick={()=>setSubmissionNotice('')}><X size={15}/></Button>
    </div>}
    {toast&&<div className={`toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    <footer className="app-footer" data-scene-region="chrome" data-scene-key="window-dialog-footer"><span><i className="status-dot"/> 后台服务可用</span>{uiFeatureVisibility.issueFeedback&&<span className="app-footer-meta"><span className="app-footer-feedback"><Button variant="normal" type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true"><span>问题反馈</span><svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M371.2 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM512 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM652.8 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM377.6 896c-6.4 0-6.4 0-12.8 0-12.8-6.4-19.2-19.2-19.2-32V736C211.2 684.8 128 569.6 128 448c0-179.2 172.8-320 384-320s384 140.8 384 320c0 172.8-166.4 313.6-371.2 320l-128 121.6C390.4 896 384 896 377.6 896ZM512 192C332.8 192 192 307.2 192 448c0 102.4 76.8 192 192 236.8 12.8 6.4 19.2 19.2 19.2 32v76.8l83.2-76.8C492.8 704 505.6 704 512 704c179.2 0 320-115.2 320-256S691.2 192 512 192Z"/></svg></Button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button data-control="listItem" type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button data-control="listItem" type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span>}</footer>
    </div>}
  </ThemePackageProvider>
}

import {resolveScreenshotSubmissionIds, SCREENSHOT_SUBMISSION_LIMIT} from './domain/screenshotSubmission'
import {renderScreenshot} from './shared/renderScreenshot'
import {selectConnectedDeviceSerial, androidAuthorizationHint} from './domain/deviceConnectionPolicy'
import {mirrorModeForDevice, retainDisconnectedIphone, phoneMirrorHint, type MirrorSelection} from './domain/phoneMirrorPolicy'
import { AndroidScreenActions } from './components/AndroidScreenActions'
import { IosMirrorModeControl } from './components/IosMirrorModeControl'
import { pendingMonitorBlocksStart } from './domain/phoneMonitorPolicy'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { ArrowUpRight, Camera, Check, ChevronDown, CircleAlert, FileText, History as HistoryIcon, LoaderCircle, Monitor, Power, Radio, RefreshCw, Smartphone, Sparkles, Terminal, Trash2, X } from './themes/icons'
import { defaultAiPromptTemplate, defaultPcAiPromptTemplate, defaultPcTeleprompterAiPromptTemplate, includePcAiPromptTemplate, loadMainViewState, normalizeAiPromptTemplates, saveMainViewState, themeAccents, uiFeatureVisibility } from './app/config'
import type {
  AiPromptTemplate, AndroidDevice, AndroidLogApp, Annotation, AppTab, Clip, DeviceLogRecord, DeviceOperation,
  DeviceToolState, EditorInteraction, EnvironmentStatus, EnvironmentTool, HotkeyFieldKey, MainTab, MainViewState,
  MonitorTask, NoTicketDetail, Point, ScreenMirrorState, ScreenRenderFrame, ScreenshotHistoryItem,
  Selection, SettingsSection, PendingSubmissionDecision, SubmissionDraft, SubmissionResponse, SubmissionTask,
  SupplementalImage, SupplementalImageRole, PcSubmissionOptions, UpdateState, ZentaoConnection,
} from './domain/types'
import {
  loadSubmissionDrafts, loadSubmissionTasks, normalizeSubmissionResponse, normalizeSupplementalImage,
  normalizedFilePath, pendingSubmissionStatuses, persistSubmissionDrafts, persistSubmissionTasks,
  submissionDraftKey, submissionStatusLabel, submissionFailureMessage, verifiedBugOutcome, submissionFeedbackKey, reconcileSubmissionResponse,
  requiresSubmissionConfirmation, submissionConfirmationErrors, submissionTaskStorageKey, submissionDraftStorageKey,
  preparePcConfirmationReview,
} from './domain/submissions'
import { iosMirrorBackend, type IosMirrorMode, api, hasApiMethod, waitForApi, type NativeApi, type DeviceSubmissionFrameChoice, type RecordsDialogMode, type WorkflowEvent } from './platform/nativeApi'
import { clampPanelPercent, decodeBase64, formatElapsed, formatFileSize, formatPreciseElapsed, joinBytes, rangeProgressStyle } from './shared/format'
import {captureFrameSnapshot,encodeFrameSnapshot,releaseFrameSnapshot} from './features/monitor/frameSnapshot'
import {useMonitorFramePreview} from './features/monitor/useMonitorFramePreview'
import {MonitorElapsed} from './features/monitor/MonitorElapsed'
import {ReleasePackageCard} from './components/ReleasePackageCard'
import {useReleasePackages} from './features/releases/useReleasePackages'
import {useDeviceToolStateSync} from './features/devices/useDeviceToolStateSync'
import {deviceDiscoveryMessage} from './features/devices/deviceDiscovery'
import {transitionTheme} from './features/theme/themeTransition'
import {waitForWindowViewport} from './features/window/windowTransition'
import {mergeDeviceOperation} from './domain/deviceOperations'
import {externalScrcpyFailureMessage, type ExternalScrcpyState} from './domain/externalScrcpy'
import {actualResultImageCount,actualResultImageRequiredMessage} from './domain/submissionImages'
import {submissionActivityTime} from './domain/submissions'
import {reconcileSubmissionWait,submissionWaitView} from './domain/submissionWait'
import {runSubmissionPolling,withSubmissionQueryTimeout} from './features/submissions/pollSubmission'
import {ScreenshotEditor} from './components/screenshot/ScreenshotEditor'
import {AppHeader} from './components/layout/AppHeader'
import {AppSidebar} from './components/layout/AppSidebar'
import {ClipboardView} from './components/views/ClipboardView'
import {SettingsView} from './components/views/SettingsView'
import {DeviceToolsView} from './components/views/DeviceToolsView'
import {DeviceCanvasView} from './components/views/DeviceCanvasView'
import {joinCanvasEvidence,type CanvasCapture} from './features/deviceCanvas/evidence'
import {PcDesktopView} from './components/views/PcDesktopView'
import {SystemDialogs} from './components/dialogs/SystemDialogs'
import {SubmissionDecisionDialog} from './components/dialogs/SubmissionDecisionDialog'
import {SubmissionRecordsDialog} from './components/dialogs/SubmissionRecordsDialog'
import {DeviceLogDialogs} from './components/dialogs/DeviceLogDialogs'
import {MonitorDialog} from './components/dialogs/MonitorDialog'
import {normalizeSceneTheme,type SceneTheme,normalizeThemePackage,themePackageVariables,themePackages,themeBundles} from './themes/themePackages'
import {ThemePackageProvider} from './themes/ThemePackageProvider'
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
type NativeDialogMode = ''|'clipboard'|'screenshot'|'monitor-confirm'|'monitor-report'|'device-canvas'|RecordsDialogMode

export default function App() {
  const isMacPlatform = window.deskflowNative?.platform === 'macos'
  const dialogParams = useMemo(() => new URLSearchParams(window.__deskflowDialogParams || window.location.search), [])
  const dialogMode = (dialogParams.get('dialog') || '') as NativeDialogMode
  const clipboardDialog = dialogMode === 'clipboard'
  const screenshotDialog = dialogMode === 'screenshot'
  const submissionRecordsWindow = dialogMode === 'submission-records'
  const deviceLogsWindow = dialogMode === 'device-logs'
  const recordsWindow = submissionRecordsWindow || deviceLogsWindow
  const nativeRecordsAvailable = !!window.deskflowNative && hasApiMethod(api(),'open_webview_dialog')
  const dialogId = dialogParams.get('dialogId') || ''
  const [configReady, setConfigReady] = useState(false)
  const [phoneToolsActivated, setPhoneToolsActivated] = useState(false)
  const initialMainView = useMemo<MainViewState>(() => ({...loadMainViewState(),tab:'device'}),[])
  const [tab, setTab] = useState<AppTab>(clipboardDialog ? 'clipboard' : initialMainView.tab)
  const previousMainTabRef = useRef<MainTab>(initialMainView.tab)
  const [windowFullscreen, setWindowFullscreen] = useState(false)
  const [windowScale, setWindowScale] = useState(1)
  const [windowLayoutTransition, setWindowLayoutTransition] = useState(false)
  const [separateScreenBusy, setSeparateScreenBusy] = useState(false)
  const [sceneThemeBusy,setSceneThemeBusy] = useState(false)
  const [submissionEchoBusy, setSubmissionEchoBusy] = useState(false)
  const windowLayoutTransitionRef = useRef(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(initialMainView.settingsSection)
  const [clipboardPopup, setClipboardPopup] = useState(clipboardDialog)
  const [hotkeyEditing, setHotkeyEditing] = useState<HotkeyFieldKey|null>(null)
  const [hotkeyDraft, setHotkeyDraft] = useState('')
  const hotkeyOriginalRef = useRef('')
  const debugUnlockClicksRef = useRef<number[]>([])
  const themeSaveBusyRef = useRef(false)
  const [clips, setClips] = useState<Clip[]>([])
  const [clipQuery, setClipQuery] = useState('')
  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([])
  const [selectedDeviceSerial, setSelectedDeviceSerial] = useState('')
  const [deviceReconnectHint, setDeviceReconnectHint] = useState('')
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [deviceLoading, setDeviceLoading] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [deviceDiscoveryReady, setDeviceDiscoveryReady] = useState(false)
  const [deviceToolState, setDeviceToolState] = useState<DeviceToolState>({adb_available:false,ios_available:false,output_dir:'',log:{active:false,device:'',path:'',started_at:''},recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},monitor:{active:false,pending:false,stopping:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}})
  const [deviceOperations, setDeviceOperations] = useState<DeviceOperation[]>([])
  const [submissionTasks, setSubmissionTasks] = useState<Record<string,SubmissionTask>>(loadSubmissionTasks)
  const [submissionRefreshBusy,setSubmissionRefreshBusy] = useState<Set<string>>(()=>new Set())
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
  const [monitorIncludeDefectFrame,setMonitorIncludeDefectFrame]=useState<DeviceSubmissionFrameChoice>(true)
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
  const [dialogDeviceName, setDialogDeviceName] = useState('')
  const [screenPowerBusy, setScreenPowerBusy] = useState(false)
  const [iosMirrorSelection, setIosMirrorSelection] = useState<MirrorSelection>({serial:'',mode:'wda'})
  const iosMirrorMode = mirrorModeForDevice(iosMirrorSelection, selectedDeviceSerial)
  const [iosReconnectBusy, setIosReconnectBusy] = useState(false)
  const iosReconnectRef = useRef(false)
  const androidDevicesRef = useRef(androidDevices)
  androidDevicesRef.current = androidDevices
  useEffect(() => {
    setIosMirrorSelection(current => current.serial === selectedDeviceSerial ? current : {serial:selectedDeviceSerial,mode:'wda'})
    setIosInputError('')
  }, [selectedDeviceSerial])
  const [iosModeBusy, setIosModeBusy] = useState(false)
  const [iosInputError, setIosInputError] = useState('')
  const [screenMirrorReconnectKey, setScreenMirrorReconnectKey] = useState(0)
  const [wdaSigningBusy, setWdaSigningBusy] = useState(false)
  const [screenMirror, setScreenMirror] = useState<ScreenMirrorState>({ok:true,active:false,ready:false,serial:'',backend:'scrcpy-stream',error:''})
  const [screenRevealState, setScreenRevealState] = useState<'waiting'|'revealing'|'revealed'>('waiting')
  const [screenViewportFrame, setScreenViewportFrame] = useState<ScreenRenderFrame|null>(null)
  const [config, setConfig] = useState({ platform: 'unknown', hotkey: isMacPlatform ? 'cmd+shift+space' : 'ctrl+shift+space', ai_submission_hotkey: isMacPlatform ? '' : 'ctrl+shift+b', screenshot_hotkey: isMacPlatform ? 'cmd+shift+2' : 'ctrl+`', clipboard_hotkey: isMacPlatform ? 'cmd+shift+v' : 'ctrl+shift+v', startup_enabled: false, default_start_tab: 'device' as MainTab, scene_theme: 'none', clipboard_history_limit: 100, clipboard_history_width: 100, screenshot_history_height: 100, window_opacity: 0, visual_mode: 'normal', theme: 'dark', theme_accent: '#DE7622', screenshot_output_dir: '', separate_screen_mode: true, analysis_endpoint_mode: 'auto', analysis_endpoint_effective_mode: 'local', analysis_endpoint: 'http://127.0.0.1:8011/submissions', packaged_application: false, current_version: '0.0.0', debug_version_editable: false, android_log_apps: [] as AndroidLogApp[], ai_prompt_templates: [{...defaultAiPromptTemplate}] as AiPromptTemplate[], ai_last_prompt_template_id: defaultAiPromptTemplate.id, submission_recording_radius_seconds: 15, submission_echo: true, font_app_title_size: 14, font_app_title_bold: true, font_feature_title_size: 25, font_feature_title_bold: true, font_feature_body_size: 12, font_feature_body_bold: false, font_description_size: 10, font_description_bold: false })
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
  const [deviceScreenshot, setDeviceScreenshot] = useState(false)
  const [phoneCaptureBusy, setPhoneCaptureBusy] = useState(false)
  const phoneCaptureBusyRef = useRef(false)
  const [screenshotCaptureId, setScreenshotCaptureId] = useState('')
  const [screenshotPaintedCaptureId, setScreenshotPaintedCaptureId] = useState('')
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
  const [screenshotSubmissionIds, setScreenshotSubmissionIds] = useState<string[]>([])
  const screenshotDeviceRef = useRef('')
  const screenshotSelectionWriteRef = useRef(Promise.resolve())
  const screenshotHistoryEditsRef = useRef(new Map<string, {data:string; annotations:Annotation[]; selection:Selection|null}>())
  const screenshotSubmissionBusyRef = useRef(false)
  const screenshotHistoryOpenRef = useRef(0)
  const screenshotHistoryRefreshRef = useRef(0)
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
  const screenCompositionRef = useRef(false)
  const screenTextTimerRef = useRef(0)
  const screenDecoderRef = useRef<any>(null)
  const screenDecoderCodecRef = useRef('')
  const screenConfigRef = useRef<Uint8Array|null>(null)
  const screenNeedsKeyFrameRef = useRef(true)
  const screenSerialRef = useRef('')
  const screenSourceCanvasRef = useRef<HTMLCanvasElement|null>(null)
  const screenRenderFrameRef = useRef<ScreenRenderFrame|null>(null)
  const screenPointerIdsRef = useRef(new Set<number>())
  const screenFirstFrameSerialRef = useRef('')
  const screenImageSequenceRef = useRef(0)
  const screenImageSessionRef = useRef('')
  const screenRevealFrameRef = useRef(0)
  const screenRevealTimerRef = useRef(0)
  const screenMirrorStopTimersRef = useRef(new Map<string,number>())
  const screenMirrorGenerationRef = useRef(0)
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
  const deviceRefreshCompletedAtRef = useRef(0)
  const deviceConnectionRef = useRef<{connected:boolean;serial:string}|null>(null)
  const deviceSnapshotRevisionRef = useRef(-1)
  const deviceRefreshPendingRef = useRef<'silent'|'manual'|null>(null)
  const monitorAutoStartAttemptRef = useRef('')
  const iosMonitorStopRef = useRef<Promise<any> | null>(null)
  const iosMonitorRetryRef = useRef({serial:'', attempts:0, nextAt:0})
  const [iosMonitorRetryTick, setIosMonitorRetryTick] = useState(0)
  const monitorOperationRef = useRef<{id:string;path:string}|null>(null)
  const zentaoSessionRequestRef = useRef(0)
  const submissionPollsRef = useRef(new Map<string,object>())
  const submissionQueryCountsRef = useRef(new Map<string,number>())
  const submissionTasksRef = useRef(submissionTasks)
  const notifiedSubmissionFeedbackRef = useRef<Set<string>|null>(null)
  const submissionFeedbackOpenRequestRef = useRef(0)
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
    const bugOutcome = verifiedBugOutcome(response)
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
    if (response.status === 'failed')
      return {message:response.failure?.message || response.error || response.message || '日志分析失败',status:'error' as const,path:sessionPath}
    if (response.status === 'expired' || response.decisionStatus === 'expired')
      return {message:'禅道分析数据已过期，请重新发起提单',status:'error' as const,path:sessionPath}
    if (bugOutcome)
      return {
        message:`BUG #${bugOutcome.bugId} 已创建 · ${bugOutcome.title || response.analysis?.title || '查看详情'}`,
        status:'success' as const,
        url:bugOutcome.bugUrl,
        linkLabel:`打开 BUG #${bugOutcome.bugId}`,
      }
    if (response.outcome?.action === 'notify_dingtalk')
      return {message:`未自动提单：${response.outcome.reason}`,status:'info' as const,path:sessionPath}
    if (response.outcome?.action === 'create_bug' || response.decisionStatus === 'created')
      return {message:'提单接口未返回有效 Bug ID，请核对禅道后再操作',status:'error' as const,path:sessionPath}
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
  const commitSubmissionTask = (task:SubmissionTask) => {
    // The main WebView is the only shared task-store writer. Child windows send
    // their updates to it so an in-flight poll cannot race a confirmation write.
    if (dialogMode&&hasApiMethod(api(),'publish_workflow_event')) {
      submissionTasksRef.current={...submissionTasksRef.current,[task.response.submissionId]:task}
      setSubmissionTasks(submissionTasksRef.current)
      void call('publish_workflow_event',{kind:'submission-task-changed',task} satisfies WorkflowEvent)
      return
    }
    const entries=Object.entries({...submissionTasksRef.current,...loadSubmissionTasks(),[task.response.submissionId]:task})
      .sort((left,right)=>right[1].updatedAt-left[1].updatedAt)
    submissionTasksRef.current=Object.fromEntries(entries)
    setSubmissionTasks(submissionTasksRef.current)
    try {persistSubmissionTasks(submissionTasksRef.current)} catch {}
  }
  const updateSubmissionTask = (raw:any, feature:string, sessionPath:string,
    pendingDecision?:PendingSubmissionDecision|null, observation?:{checked?:boolean;serverNow?:string;operationId?:string}) => {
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
    if (response.outcome?.action === 'create_bug') void refreshScreenshotHistory()
    const operationId = previous?.operationId || observation?.operationId || `submission:${response.submissionId}`
    const updatedAt = Math.max(submissionActivityTime(previous,response,feature,sessionPath),
      observation?.operationId ? Date.now() : 0)
    const task:SubmissionTask = {
      response,feature,sessionPath:sessionPath||previous?.sessionPath||'',operationId,updatedAt,
      pendingDecision:reconciled.pendingDecision,
    }
    const serverPhase = normalizeSubmissionResponse(raw).status
    const serverDeadlineAt = serverPhase==='queued' ? raw?.queueDeadlineAt
      : serverPhase==='creating_bug' ? raw?.creationDeadlineAt : raw?.runDeadlineAt
    task.clientWait = reconcileSubmissionWait(previous,task,Date.now(),{...observation,
      serverNow:observation?.serverNow??raw?.serverNow,serverPhase,serverDeadlineAt:serverDeadlineAt||null})
    presentSubmissionTask(task)
    if (observation?.operationId && observation.operationId!==operationId)
      setDeviceOperations(current=>current.filter(item=>item.id!==observation.operationId))
    commitSubmissionTask(task)
    return response
  }
  useEffect(() => {
    if (dialogMode) return
    for (const task of Object.values(submissionTasks)) {
      const response = task.response
      const key = submissionFeedbackKey(response)
      if (!key || notifiedSubmissionFeedbackRef.current!.has(key)) continue
      notifiedSubmissionFeedbackRef.current!.add(key)
      const bugOutcome = verifiedBugOutcome(response)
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
    if (dialogMode) return
    let disposed = false
    void waitForApi(5000).then(async api => {
      if (!hasApiMethod(api,'phone_screenshot_pending')) return
      const pending = await api.phone_screenshot_pending!()
      if (disposed || !Array.isArray(pending)) return
      for (const job of pending) {
        if (!submissionTasksRef.current[job.submission_id]) updateSubmissionTask(job,'恢复任务','')
        void pollPhoneMonitorAnalysis(job.submission_id,'','恢复任务',job.analysis_endpoint)
      }
    }).catch(() => {})
    return () => { disposed = true }
  },[dialogMode])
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
    if (!screenshotDialog || !configReady) return
    // Preload the renderer while its native window is hidden. The host starts
    // each capture explicitly after the desktop image is available.
    window.chrome?.webview?.postMessage({kind:'screenshot-renderer-ready',dialog_id:dialogId})
  }, [screenshotDialog, configReady])
  useEffect(() => {
    if (!screenshotDialog || !screenshotActive || !screenshotCaptureId ||
        screenshotPaintedCaptureId !== screenshotCaptureId) return
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        window.chrome?.webview?.postMessage({
          kind:'screenshot-frame-ready',dialog_id:dialogId,capture_id:screenshotCaptureId,
        })
        // Loading history can serialize many thumbnails. Let the current
        // screenshot become visible before starting that work.
        void refreshScreenshotHistory()
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [screenshotDialog,screenshotActive,screenshotCaptureId,screenshotPaintedCaptureId])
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
    document.body.classList.toggle('theme-light', config.theme === 'light')
    return () => document.body.classList.remove('theme-light')
  }, [config.theme])
  useEffect(() => {
    document.body.classList.toggle('webview-dialog-window', !!dialogMode)
    return () => document.body.classList.remove('webview-dialog-window')
  }, [dialogMode])
  useEffect(() => {
    const webView = window.chrome?.webview
    if (dialogMode || !webView || config.platform !== 'macos') return
    const onReminder = (event:MessageEvent) => {
      if (event.data?.kind !== 'wda-signing-expiring') return
      const count = Number(event.data.device_count)
      showToast(`有 ${count} 台 iPhone 的 WDA 签名将在 24 小时内到期，可在手机工具中更新。`)
    }
    webView.addEventListener('message',onReminder)
    return () => webView.removeEventListener('message',onReminder)
  }, [dialogMode,config.platform])
  useEffect(() => {
    const webView = window.chrome?.webview
    if (!webView) return
    const onCleanup = (event:MessageEvent) => {
      const message = event.data
      if (message?.kind !== 'submission-history-cleanup' || !document.hasFocus()) return
      const bug = Number(message.bug_id)
      if (!Number.isSafeInteger(bug) || bug <= 0) return
      if (!message.ok) showToast(`提单成功 · Bug #${bug} · 历史日志清理未完成`)
      else if (Number(message.retained) > 0) showToast('提单成功 · 历史日志已清理，未完成任务附件已保留')
      else showToast(`提单成功 · Bug #${bug} · 历史日志已清理`)
    }
    webView.addEventListener('message',onCleanup)
    return () => webView.removeEventListener('message',onCleanup)
  }, [])
  useEffect(() => {
    if (dialogMode || !configReady) return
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
    if (tab === 'settings' || tab === 'device' || tab === 'devicemesh' || tab === 'pc-desktop' || tab === 'device-canvas') previousMainTabRef.current = tab
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize',publishView)
    }
  }, [tab,windowFullscreen,windowScale,dialogMode,configReady])
  useEffect(() => {
    if (tab !== 'settings' && tab !== 'device' && tab !== 'devicemesh' && tab !== 'pc-desktop' && tab !== 'device-canvas') return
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
      setScreenshotActive(false)
      setHoverSelection(null)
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
        setScreenshotCaptureId(String(capture?.capture_id || ''))
        setScreenshotPaintedCaptureId('')
        if (capture?.width && capture?.height)
          setImageSize({width:capture.width,height:capture.height})
        screenshotDeviceRef.current = ''
        setDeviceScreenshot(false)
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
      if (url) activate({data:url, history_id:path})
      else void (async () => {
        const a = await waitForApi(3000)
        const method = window.deskflowNative?.platform === 'macos' ? 'take_screenshot' : 'get_pending_screenshot'
        if (!hasApiMethod(a, method)) {
          document.body.classList.remove('screenshot-active')
          return
        }
        try {
          const pending = await a[method]()
          activate(pending)
        } catch (error) {
          document.body.classList.remove('screenshot-active')
          showToast(String(error))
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
        let nextConfig = await a.get_config()
        if (active && nextConfig && !dialogMode) {
          try {
            const seedKey = 'deskflow.pc-templates-seeded.v2'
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
                  nextConfig = saved
                  if (hasBothTemplates(saved.ai_prompt_templates)) window.localStorage.setItem(seedKey, '1')
                }
              }
            }
          } catch {}
        }
        if (active && nextConfig) {
          setConfig(current => ({...current, ...nextConfig}))
          if (!dialogMode) setTab(nextConfig.default_start_tab === 'pc-desktop' ? 'pc-desktop' : 'device')
          setDebugVersionDraft(String(nextConfig.current_version||'0.0.0'))
        }
      } catch {}
      if (active) setConfigReady(true)
      if (screenshotDialog) return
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
      const ctx = canvas.getContext('2d', {alpha:false})
      if (!image || !ctx) return
      // Resizing a visible canvas clears its backing surface. Pointer moves
      // only repaint; a new capture is the only reason to change dimensions.
      if (canvas.width !== image.naturalWidth) canvas.width = image.naturalWidth
      if (canvas.height !== image.naturalHeight) canvas.height = image.naturalHeight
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
      if (screenshotActive && screenshotCaptureId)
        setScreenshotPaintedCaptureId(screenshotCaptureId)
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
      image.onerror = () => {
        if (imageSourceRef.current !== shot) return
        window.chrome?.webview?.postMessage({
          kind:'screenshot-frame-failed',dialog_id:dialogId,capture_id:screenshotCaptureId,
        })
        setScreenshotActive(false)
      }
      image.src = shot
    } else {
      render()
    }
  }, [shot, annotations, draft, selection, selectionDraft, imageSize, screenshotActive, screenshotCaptureId])
  const filteredClips = useMemo(()=>clips.filter(c=>{
    const query = clipQuery.toLowerCase().trim()
    if (!query) return true
    if (c.type === 'image') return `${c.width || ''}x${c.height || ''} 图片 image`.toLowerCase().includes(query)
    return c.text.toLowerCase().includes(query)
  }),[clips,clipQuery])
  const selectedDevice = androidDevices.find(device => device.serial === selectedDeviceSerial) || null
  const selectedDevicePlatform = selectedDevice?.platform === 'ios' ? 'ios' : 'android'
  const selectedDeviceIsIos = selectedDevicePlatform === 'ios'
  const selectedDeviceName = selectedDevice?.model?.trim() || selectedDevice?.product?.trim() ||
    selectedDevice?.serial || dialogDeviceName || '当前设备'
  const deviceReady = selectedDevice?.state === 'device'
  const authorizationHint = androidAuthorizationHint(androidDevices, selectedDeviceSerial)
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
  // Canvas submissions already have a staged screenshot path in the session.
  // Keep the submit path usable if an independent window drops the image role
  // while restoring its serialized context.
  const canvasScreenshotReady=!!monitorSession?.screenshot_only&&!!String(monitorSession.screenshot_path||'').trim()
  const monitorActualImagesMissing=monitorActualImageCount===0&&!canvasScreenshotReady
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
      // Viewing a deleted frame is temporary and never adds it to attachments.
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
    if (!hasApiMethod(a, name)) {
      const message = config.platform === 'macos'
        ? '当前 macOS 版本暂不支持此功能'
        : '当前平台暂不支持此功能'
      showToast(message)
      return null
    }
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
    if (!dialogMode || !configReady || !dialogId) return
    if (clipboardDialog) {
      let frame = 0
      const firstFrame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => {
          if (document.querySelector('.app-shell.clipboard-popup'))
            window.chrome?.webview?.postMessage({kind:'webview-dialog-ready',dialog_id:dialogId})
        })
      })
      return () => {
        window.cancelAnimationFrame(firstFrame)
        window.cancelAnimationFrame(frame)
      }
    }
    if (screenshotDialog) return
    if (recordsWindow) {
      if (!(submissionRecordsWindow?submissionRecordsOpen:logRecordsDialog)) return
      let paintedFrame=0
      const frame=window.requestAnimationFrame(()=>{
        paintedFrame=window.requestAnimationFrame(()=>{
          if(document.querySelector('.records-window-backdrop .device-log-record-panel'))
            window.chrome?.webview?.postMessage({kind:'webview-dialog-ready',dialog_id:dialogId})
        })
      })
      return ()=>{window.cancelAnimationFrame(frame);window.cancelAnimationFrame(paintedFrame)}
    }
    if (!monitorDialog || !monitorSession) return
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
  },[dialogMode,clipboardDialog,screenshotDialog,dialogId,configReady,monitorDialog,!!monitorSession,recordsWindow,submissionRecordsWindow,submissionRecordsOpen,logRecordsDialog])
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
            {operationId:String(result.operation_id||'')})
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
    window.exitSeparateScreenMode = () => {
      showToast('分离投屏已关闭，主页面保持隐藏')
    }
    return () => {
      window.exitSeparateScreenMode = undefined
    }
  },[])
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
  }
  const closeSubmissionDecision = () => {
    const restoreRecords = submissionRecordsRestoreRef.current
    submissionRecordsRestoreRef.current = false
    setSubmissionDecisionDialog(null)
    if (restoreRecords) setSubmissionRecordsOpen(true)
  }
  const openSubmissionRecords = async () => {
    if (!nativeRecordsAvailable) {setSubmissionRecordsOpen(current=>!current);return}
    const opened=await call('open_webview_dialog','submission-records',{})
    if (opened?.ok) {
      submissionRecordsWindowIdRef.current=String(opened.dialog_id||'')
      setSubmissionRecordsOpen(true)
    }
    else showToast(opened?.message||'无法打开提单记录','error')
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
  const openSubmissionFeedback = async (submissionId:string,analysisEndpoint='',targetTab:MainTab='device',queryMethod='get_android_monitor_analysis') => {
    if (!submissionId || submissionDecisionBusy) return
    const request = ++submissionFeedbackOpenRequestRef.current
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
    setTab(targetTab)
    setSubmissionDecisionRemark(submissionDecisionRemarksRef.current[submissionId]||'')
    setSubmissionDecisionDraft(response)
    setSubmissionDecisionDialog({
      recordId:submissionId,title:task?.feature||'AI 一键提单',
      startedAt:response.receivedAt||'',
      response:{...response,path:response.path||task?.sessionPath||''},
    })
  }
  const submitPcLogAnalysis = async (options:PcSubmissionOptions) => {
    const result = await callSubmission('submit_pc_log_analysis',options)
    if (!result?.ok) throw new Error(result?.message || '提交 AI 分析失败')
    const submissionId = String(result.submissionId || result.submission_id || '')
    if (!submissionId) throw new Error('AI 分析接口未返回任务标识')
    const sessionPath = `pc-log:${String(options.snapshot_id || '')}`
    const feature = 'PC 日志 AI 提单'
    const operationId = `submission-request:${Date.now()}-${Math.random().toString(16).slice(2)}`
    const response = updateSubmissionTask({...result,submissionId,submission_source:'pc_log',submissionSource:'pc_log',
      requestedProduct:{id:Number(options.product_id),name:options.project_name}},feature,sessionPath,undefined,{operationId})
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
      `deskflow-${action}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    let editedSteps:string[]|null = null
    let editedExpectedResult:string|null = null
    let editedActualResult:string|null = null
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
            editedSteps, editedActualResult, editedExpectedResult)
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
        reportFailure(failure,normalizeSubmissionResponse({...response,...result,
          status:'failed',analysis_status:'failed',error:failure,outcome:undefined}))
        return
      }
      const next = updateSubmissionTask({...result,submissionId:result.submissionId||result.submission_id||response.submissionId},current.title,sessionPath)
      if (action==='reanalyze') {
        showToast(requiresSubmissionConfirmation(next)?'已完成重新分析，请确认最新结果':'正在重新分析')
        if (isPcSubmission && requiresSubmissionConfirmation(next)) {
          setSubmissionDecisionDraft(next)
          setSubmissionDecisionDialog({...current,response:{...next,path:next.path||sessionPath}})
        }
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
    const webview = window.chrome?.webview
    if (!webview) return
    const handleMessage = (event:MessageEvent) => {
      const message = event.data || {}
      if (message.kind === 'clipboard-updated' && tab === 'clipboard') void refreshClips(clipQueryRef.current)
      if (message.kind === 'config-updated' && message.config && typeof message.config === 'object') {
        setConfig(current => ({...current, ...message.config}))
      }
    }
    webview.addEventListener('message',handleMessage)
    return () => webview.removeEventListener('message',handleMessage)
  }, [tab,clipboardPopup])
  useEffect(() => {
    if (!screenshotActive) {
      screenshotHistoryOpenRef.current += 1
    }
  }, [screenshotActive])
  const toggleScreenshotSubmission = (id:string) => {
    if (screenshotSubmissionBusyRef.current) return
    if (!screenshotSubmissionIds.includes(id) && screenshotSubmissionIds.length >= SCREENSHOT_SUBMISSION_LIMIT) {
      showToast(`一次最多选择 ${SCREENSHOT_SUBMISSION_LIMIT} 张截图`)
      return
    }
    const ids = screenshotSubmissionIds.includes(id) ? screenshotSubmissionIds.filter(value => value !== id) : [...screenshotSubmissionIds, id]
    setScreenshotSubmissionIds(ids)
    const device = screenshotDeviceRef.current
    if (device) screenshotSelectionWriteRef.current = screenshotSelectionWriteRef.current.then(async () => {
      const result = await call('phone_screenshot_select',device,ids)
      if (!result?.ok) showToast(result?.message || '截图勾选保存失败','error')
    }).catch(() => showToast('截图勾选保存失败','error'))
  }
  const refreshScreenshotHistory = async () => {
    const request = ++screenshotHistoryRefreshRef.current
    setScreenshotHistoryLoading(true)
    const device = screenshotDeviceRef.current
    await screenshotSelectionWriteRef.current
    const r = await call(device ? 'phone_screenshot_history' : 'get_screenshot_history',device)
    if (request !== screenshotHistoryRefreshRef.current) return
    if (device === screenshotDeviceRef.current && Array.isArray(r)) {
      setScreenshotHistory(r)
      if (device) setScreenshotHistoryId(current => current.startsWith('phone-') && !r.some(item => item.id === current) ? '' : current)
      if (device) setScreenshotSubmissionIds(r.filter(item => item.selected).map(item => item.id))
      else setScreenshotSubmissionIds(ids => ids.filter(id => r.some(item => item.id === id)))
      for (const id of screenshotHistoryEditsRef.current.keys()) {
        if (id.startsWith('phone-') && !r.some(item => item.id === id)) screenshotHistoryEditsRef.current.delete(id)
      }
    }
    setScreenshotHistoryLoading(false)
  }
  const {refresh:refreshDeviceToolState,visible:devicePageVisible}=useDeviceToolStateSync({
    enabled:!dialogMode&&configReady&&tab==='device',
    read:async()=>{
      if(!dialogMode&&config.platform!=='macos')void refreshAndroidDevices(true)
      return await call('get_device_tool_state') as DeviceToolState|null
    },
    apply:state=>{
      setDeviceToolState(state)
      if(state.external_scrcpy)applyExternalScrcpyState(state.external_scrcpy)
    },
  })
  const refreshDeviceLogRecords = async (serial=selectedDeviceSerial) => {
    const request=++logRecordsRequestRef.current
    if (!serial) {
      setDeviceLogRecords([])
      setSelectedLogRecordIds([])
      setLogRecordsLoading(false)
      return
    }
    setLogRecordsLoading(true)
    const result = await call(selectedDeviceIsIos ? 'get_ios_log_records' : 'get_android_log_records',serial)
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
  const openDeviceLogRecords = async () => {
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
    if (!serial) {
      showToast('当前没有可用的设备')
      return
    }
    void refreshDeviceLogRecords(serial)
  }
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
  const refreshAndroidDevices = async (silent=false) => {
    if (deviceRefreshPromiseRef.current) {
      if (!silent || deviceRefreshPendingRef.current !== 'manual') deviceRefreshPendingRef.current = silent ? 'silent' : 'manual'
      return deviceRefreshPromiseRef.current
    }
    const request = (async () => {
      if (!silent) setDeviceLoading(true)
      const requestedSerial = selectedDeviceSerialRef.current
      const result = await call(config.platform === 'macos' ? 'get_connected_devices' : 'get_android_devices',requestedSerial,!silent)
      if (!silent) setDeviceLoading(false)
      if (config.platform === 'macos') {
        deviceRefreshCompletedAtRef.current = Date.now()
        if (!result?.ok) {
          if (deviceConnectionRef.current?.connected) {
            deviceConnectionRef.current = {connected:false,serial:deviceConnectionRef.current.serial}
            setDeviceReconnectHint('设备状态暂时不可用，可以重新插入 USB 线；Android 插入并授权后将自动连接，iPhone 可点击刷新设备。')
            showToast('设备状态暂时不可用，可以重新插入 USB 线；Android 插入并授权后将自动连接，iPhone 可点击刷新设备')
            closeScreenDecoder()
            setScreenMirror(current => ({...current,ok:false,active:false,ready:false,error:'设备状态暂时不可用，请重新插入 USB 线后刷新设备'}))
          }
          setAndroidDevices([])
          setDeviceError(result?.message || '无法读取设备')
          if (!silent) showToast(result?.message || '无法读取设备')
          return
        }
        // Resolve against the latest selection: discovery may finish after a user switches phones.
        const currentSerial = selectedDeviceSerialRef.current
        const previousDevice = androidDevicesRef.current.find(device => device.serial === currentSerial)
        const nextDevices = retainDisconnectedIphone(Array.isArray(result.devices) ? result.devices as AndroidDevice[] : [], previousDevice)
        const nextSerial = selectConnectedDeviceSerial(nextDevices, currentSerial)
        const connectedDevice = nextDevices.find(device => device.serial === nextSerial && device.state === 'device')
        const nextConnected = !!connectedDevice
        const previousConnection = deviceConnectionRef.current
        if (previousConnection?.serial === nextSerial && !previousConnection.connected && nextConnected) {
          setDeviceReconnectHint('')
          showToast(`${connectedDevice?.model || connectedDevice?.serial || '设备'} 已重新连接，可以继续操作`)
          setScreenMirrorReconnectKey(value => value + 1)
        } else if (previousConnection?.serial === nextSerial && previousConnection.connected && !nextConnected) {
          setDeviceReconnectHint('设备已断开，可以重新插入 USB 线；Android 插入并授权后将自动连接，iPhone 可点击刷新设备。')
          showToast('设备已断开，可以重新插入 USB 线；Android 插入并授权后将自动连接，iPhone 可点击刷新设备')
          closeScreenDecoder()
          setScreenMirror(current => ({...current,ok:false,active:false,ready:false,error:'设备已断开，请重新插入 USB 线后刷新设备'}))
          void call(previousDevice?.platform === 'ios' ? 'stop_ios_screen_mirror' : 'stop_android_screen_mirror', previousConnection.serial).catch(() => {})
          void call(previousDevice?.platform === 'ios' ? 'stop_ios_monitor' : 'stop_android_monitor').catch(() => {})
        } else if (nextConnected && !previousConnection) {
          showToast('设备已连接，需要更换设备时可以拔出 USB 线；Android 重新插入并授权后将自动连接，iPhone 可点击刷新设备')
        }
        deviceConnectionRef.current = {connected:nextConnected,serial:nextSerial}
        setAndroidDevices(nextDevices)
        const firstError = Array.isArray(result.errors) && result.errors.length && !nextDevices.length ? String(result.errors[0].message || '') : ''
        setDeviceError(firstError)
        setDeviceToolState(current => ({...current,adb_available:result.android_available ?? true,ios_available:result.ios_available ?? current.ios_available,output_dir:result.output_dir || current.output_dir}))
        selectedDeviceSerialRef.current = nextSerial
        setSelectedDeviceSerial(nextSerial)
      } else if (!result || !Array.isArray(result.devices)) {
        setDeviceError(result?.message || '无法读取 Android 设备')
        if (!silent) showToast(result?.message || '无法读取 Android 设备')
        return
      } else {
        applyAndroidDeviceSnapshot(result)
        if (!silent && !result.ok) showToast(result.message || '无法读取 Android 设备')
      }
    })()
    deviceRefreshPromiseRef.current = request
    try { await request }
    finally {
      if (deviceRefreshPromiseRef.current === request) deviceRefreshPromiseRef.current = null
      if (deviceRefreshPendingRef.current) {
        const pending = deviceRefreshPendingRef.current
        deviceRefreshPendingRef.current = null
        void refreshAndroidDevices(pending === 'silent')
      }
    }
  }
  const refreshDevicesFromEventRef = useRef(refreshAndroidDevices)
  refreshDevicesFromEventRef.current = refreshAndroidDevices
  const renewWdaSigning = async () => {
    const nativeApi = api()
    if (wdaSigningBusy || !selectedDeviceSerial || !nativeApi?.renew_ios_wda_signing) return
    setWdaSigningBusy(true)
    try {
      const result = await nativeApi.renew_ios_wda_signing(selectedDeviceSerial)
      showToast(result.message || (result.ok?'WDA 签名已更新':'WDA 签名更新失败'))
    } catch (error) { showToast(String(error)) }
    finally { setWdaSigningBusy(false) }
  }
  const refreshSelectedDevice = async () => {
    void refreshAndroidDevices()
    if (iosReconnectRef.current || iosModeBusy) return
    if (!selectedDeviceIsIos || !selectedDeviceSerial || !deviceReady ||
        selectedDeviceSerialRef.current !== selectedDeviceSerial) return
    const nativeApi = api()
    if (!hasApiMethod(nativeApi,'reconnect_ios_screen_mirror')) return
    iosReconnectRef.current = true
    setIosReconnectBusy(true)
    const mirrorGeneration = ++screenMirrorGenerationRef.current
    screenImageSequenceRef.current = 0
    screenImageSessionRef.current = ''
    closeScreenDecoder()
    setScreenMirror({ok:true,active:true,ready:false,serial:selectedDeviceSerial,
      backend:iosMirrorBackend(iosMirrorMode),error:''})
    try {
      const result = await nativeApi.reconnect_ios_screen_mirror(selectedDeviceSerial,iosMirrorMode,mirrorGeneration)
      if (screenMirrorGenerationRef.current !== mirrorGeneration || selectedDeviceSerialRef.current !== selectedDeviceSerial) return
      setScreenMirror(current => current.serial === selectedDeviceSerial && current.backend === iosMirrorBackend(iosMirrorMode)
        ? {...current,...result,ok:current.ready || result.ok !== false,
          active:current.ready || !!result.active,ready:current.ready || !!result.ready,
          error:current.ready ? '' : String(result.error || '')}
        : current)
    } catch (error) {
      if (screenMirrorGenerationRef.current !== mirrorGeneration || selectedDeviceSerialRef.current !== selectedDeviceSerial) return
      setScreenMirror(current => current.serial === selectedDeviceSerial && current.backend === iosMirrorBackend(iosMirrorMode) && !current.ready
        ? {...current,ok:false,active:false,error:String(error)} : current)
    } finally {
      iosReconnectRef.current = false
      setIosReconnectBusy(false)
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
        // Fetch cached details for newly connected/selected devices. This RPC
        // reads the manager snapshot and does not launch adb devices.
        void refreshAndroidDevices(true)
      }
      if (message.kind === 'macos-android-connections-changed') void refreshDevicesFromEventRef.current(true)
      if (message.kind === 'device-tools-changed' && !message.state) {
        if (config.platform === 'macos') void refreshDeviceToolState()
        if (message.external_scrcpy) applyExternalScrcpyState(message.external_scrcpy)
      }
    }
    webview.addEventListener('message',onDevicesChanged)
    return () => webview.removeEventListener('message',onDevicesChanged)
  }, [dialogMode,config.platform])
  const refreshAndroidLogApps = async (serial:string) => {
    if (selectedDeviceIsIos) {
      logAppsRequestRef.current += 1
      logAppsLoadedSerialRef.current = ''
      setConfig(current => ({...current, android_log_apps:[]}))
      return
    }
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
    if (dialogMode || !configReady || tab !== 'device' || !devicePageVisible) return
    if (config.platform !== 'macos') return
    let devicePollTimer = 0
    const activationTimer = window.setTimeout(() => {
      void refreshAndroidDevices(true)
      void refreshDeviceToolState()
      // Events handle Android transport changes on both hosts; this is a UI/iOS fallback.
      devicePollTimer = window.setInterval(() => void refreshAndroidDevices(true), 60000)
    }, 140)
    return () => {
      window.clearTimeout(activationTimer)
      window.clearInterval(devicePollTimer)
    }
  }, [dialogMode,tab,config.platform,configReady,devicePageVisible])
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
      const sourceWidth = Number(frame.displayWidth || frame.codedWidth || frame.width || screenMirror.width || 1)
      const sourceHeight = Number(frame.displayHeight || frame.codedHeight || frame.height || screenMirror.height || 1)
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
      try { if (typeof frame.close === 'function') frame.close() } catch {}
    }
  }
  const createScreenDecoder = (codec:string, width:number, height:number, serial:string) => {
    const VideoDecoderConstructor = (window as any).VideoDecoder
    if (!VideoDecoderConstructor) throw new Error(config.platform === 'macos' ? '当前 macOS 的 WebKit 不支持实时视频解码，请更新 macOS 或使用独立投屏窗口' : '当前 WebView2 不支持实时视频解码，请更新 WebView2 Runtime')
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
    screenImageSequenceRef.current = 0
    screenImageSessionRef.current = ''
    closeScreenDecoder()
    if (!deviceReady) setScreenMirror({ok:false,active:false,ready:false,serial:selectedDeviceSerial,backend:selectedDeviceIsIos ? iosMirrorBackend(iosMirrorMode) : 'scrcpy-stream',error:selectedDeviceSerial ? 'USB 连接已断开或设备尚未就绪' : ''})
    if (!nativeWebView || !selectedDeviceSerial || !deviceReady) return
    let disposed = false
    // One WDA decode in flight and one newest waiting frame; stale previews never queue.
    let decodingWda = false
    let pendingWda: Record<string, any> | null = null
    let metricsAt = performance.now(), renderedFrames = 0
    let decodeTotal = 0, drawTotal = 0, receiveTotal = 0
    const decodeImage = async (message:Record<string, any>) => {
      const session = String(message.session_id || '')
      const isWda = message.backend === 'ios-wda'
      const isCurrent = () => !disposed && (!['ios-native-window','ios-wda'].includes(message.backend) || session === screenImageSessionRef.current)
      try {
        const sequence = Number(message.sequence || 0)
        if (!isCurrent() || (sequence && sequence <= screenImageSequenceRef.current)) return
        const started = performance.now()
        const bytes = decodeBase64(String(message.data || ''))
        if (!bytes.length) return
        const image = await createImageBitmap(new Blob([bytes], {type:String(message.mime_type || 'image/png')}))
        if (!isCurrent() || (sequence && sequence <= screenImageSequenceRef.current)) { image.close(); return }
        if (sequence) screenImageSequenceRef.current = sequence
        // drawScreenFrame closes the bitmap; retain dimensions first.
        const width = image.width, height = image.height, decodedAt = performance.now()
        drawScreenFrame(image,screenSerialRef.current)
        const drawnAt = performance.now()
        setScreenMirror(current => {
          if (current.serial !== screenSerialRef.current) return current
          const backend = String(message.backend || 'ios-screenshot')
          if (current.ok && current.active && current.ready && current.backend === backend && !current.error && current.width === width && current.height === height) return current
          return {...current,ok:true,active:true,ready:true,backend,error:'',width,height}
        })
        if (isWda) {
          renderedFrames++; decodeTotal += decodedAt - started; drawTotal += drawnAt - decodedAt
          receiveTotal += Math.max(0, Date.now() - Number(message.received_at_ms || Date.now()))
          if (drawnAt - metricsAt >= 10000) {
            nativeWebView.postMessage({kind:'wda-preview-performance',serial:selectedDeviceSerial,session_id:session,
              decode_ms:decodeTotal/renderedFrames,draw_ms:drawTotal/renderedFrames,
              receive_to_draw_ms:receiveTotal/renderedFrames,render_fps:renderedFrames*1000/(drawnAt-metricsAt)})
            metricsAt=drawnAt; renderedFrames=0; decodeTotal=0; drawTotal=0; receiveTotal=0
          }
        }
      } catch (error) {
        if (isCurrent()) setScreenMirror(current => current.serial === screenSerialRef.current
          ? {...current,ok:false,ready:false,error:`iOS 屏幕截图解码失败：${String(error)}`} : current)
      }
    }
    const drainWda = async () => {
      decodingWda = true
      try {
        while (!disposed && pendingWda) {
          const frame = pendingWda; pendingWda = null
          await decodeImage(frame)
        }
      } finally { decodingWda = false }
    }
    const expectedBackend = config.platform === 'macos' && selectedDeviceIsIos ? iosMirrorBackend(iosMirrorMode) : null
    const onMessage = (event:MessageEvent) => {
      const message = event.data || {}
      if (message.serial && message.serial !== selectedDeviceSerial) return
      if (expectedBackend && message.backend && message.backend !== expectedBackend) return
      if (message.kind === 'device-screen-control-error') {
        setIosInputError(String(message.error || 'iPhone 输入操作失败'))
        showToast(String(message.error || 'iPhone 输入操作失败'))
        return
      }
      if (message.kind !== 'device-screen-state' && message.kind !== 'device-screen-packet' && message.kind !== 'device-screen-image') return
      if (message.serial && message.serial !== screenSerialRef.current) return
      if (message.kind === 'device-screen-state') {
        if ((message.backend === 'ios-native-window' || message.backend === 'ios-wda')) {
          const session = String(message.session_id || '')
          if (session !== screenImageSessionRef.current) {
            screenImageSessionRef.current = session
            screenImageSequenceRef.current = 0
          }
        }
        if (message.backend === 'ios-wda' && message.ready && message.error) setIosInputError(String(message.error))
        if (!message.active || !message.ready) screenImageSequenceRef.current = 0
        if (message.input_ready) setIosInputError('')
        setScreenMirror({
          ok:message.ok !== false,
          active:!!message.active,
          ready:!!message.ready,
          serial:String(message.serial || selectedDeviceSerial),
          backend:String(message.backend || 'scrcpy-stream'),
          error:message.backend === 'ios-wda' && message.ready ? '' : String(message.error || ''),
          input_ready:message.input_ready, phase:message.phase,
          signing:message.signing,
          width:Number(message.width || 0),
          height:Number(message.height || 0),
          codec:String(message.codec || ''),
        })
        return
      }
      if (message.kind === 'device-screen-image') {
        if ((message.backend === 'ios-native-window' || message.backend === 'ios-wda') &&
            String(message.session_id || '') !== screenImageSessionRef.current) return
        if (message.backend === 'ios-wda') {
          pendingWda = message
          if (!decodingWda) void drainWda()
        } else { void decodeImage(message) }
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
      disposed = true
      pendingWda = null
      nativeWebView.removeEventListener('message',onMessage)
      closeScreenDecoder()
    }
  },[dialogMode,selectedDeviceSerial,selectedDeviceIsIos,iosMirrorMode,config.platform,deviceReady])
  // Preview switching and monitor switching may both need to finalize the same
  // iOS recording. Share the in-flight operation instead of stopping it twice.
  const stopIosMonitorForSwitch = () => {
    if (iosMonitorStopRef.current) return iosMonitorStopRef.current
    const stopping = call('stop_ios_monitor').finally(() => {
      if (iosMonitorStopRef.current === stopping) iosMonitorStopRef.current = null
    })
    iosMonitorStopRef.current = stopping
    return stopping
  }
  useEffect(() => {
    if (dialogMode) return
    const enabled = configReady && tab === 'device' && !config.separate_screen_mode && !!selectedDeviceSerial && deviceReady
    let cancelled = false
    if (!enabled) return
    const macIos = config.platform === 'macos' && selectedDeviceIsIos
    const backend = selectedDeviceIsIos ? (macIos ? iosMirrorBackend(iosMirrorMode) : 'ios-screenshot') : 'scrcpy-stream'
    const stopMethod = selectedDeviceIsIos ? 'stop_ios_screen_mirror' : 'stop_android_screen_mirror'
    const mirrorGeneration = ++screenMirrorGenerationRef.current

    const pendingStopTimer = screenMirrorStopTimersRef.current.get(selectedDeviceSerial)
    if (pendingStopTimer) {
      window.clearTimeout(pendingStopTimer)
      screenMirrorStopTimersRef.current.delete(selectedDeviceSerial)
    }
    const reusedSession = !!pendingStopTimer

    const updateState = (value:any) => {
      if (cancelled || !value || screenMirrorGenerationRef.current !== mirrorGeneration) return
      setScreenMirror(current => {
        const firstFrameArrived = selectedDeviceIsIos && current.serial === selectedDeviceSerial && current.backend === backend && current.ready
        return {
        ok: firstFrameArrived || value.ok !== false,
        active: firstFrameArrived || !!value.active,
        ready: firstFrameArrived || !!value.ready,
        serial: value.serial || selectedDeviceSerial,
        backend: value.backend || 'scrcpy-stream',
        error: firstFrameArrived ? '' : value.error || value.message || '',
        width:Number(value.width || 0),
        height:Number(value.height || 0),
        codec:String(value.codec || ''), input_ready:value.input_ready, phase:value.phase, signing:value.signing,
        }
      })
    }
    const start = async () => {
      const nativeApi = await waitForApi(1600)
      const startMethod = selectedDeviceIsIos ? 'start_ios_screen_mirror' : 'start_android_screen_mirror'
      if (cancelled || selectedDeviceSerialRef.current !== selectedDeviceSerial || !hasApiMethod(nativeApi, startMethod)) return
      try {
        if (config.platform === 'macos' && monitorState.active && monitorState.platform === 'ios' && monitorState.device !== selectedDeviceSerial) {
          const stopped = await stopIosMonitorForSwitch()
          if (!stopped?.ok) throw new Error(stopped?.message || '上一台 iPhone 的录屏尚未保存')
          await refreshDeviceToolState()
          await refreshDeviceLogRecords()
          if (cancelled) return
        }
        if (cancelled || selectedDeviceSerialRef.current !== selectedDeviceSerial) return
        if (!reusedSession) closeScreenDecoder()
        setScreenMirror(current => reusedSession && current.serial === selectedDeviceSerial && (!selectedDeviceIsIos || current.backend === backend)
          ? {...current,ok:true,active:true,error:''}
          : {ok:true,active:true,ready:false,serial:selectedDeviceSerial,backend:backend,error:''})
        const startArgs = macIos ? [selectedDeviceSerial, iosMirrorMode, mirrorGeneration] : [selectedDeviceSerial]
        updateState(await nativeApi[startMethod](...startArgs))
      } catch (error) {
        updateState({ok:false,active:false,ready:false,error:String(error)})
      }
    }
    void start()
    return () => {
      cancelled = true
      // A manual retry belongs to this lifecycle but may have advanced its generation.
      const stopGeneration = screenMirrorGenerationRef.current
      const serial = selectedDeviceSerial
      const previousTimer = screenMirrorStopTimersRef.current.get(serial)
      if (previousTimer) window.clearTimeout(previousTimer)
      const timer = window.setTimeout(async () => {
        if (screenMirrorStopTimersRef.current.get(serial) !== timer) return
        screenMirrorStopTimersRef.current.delete(serial)
        const nativeApi = api()
        if (hasApiMethod(nativeApi, stopMethod)) {
          try {
            const stopArgs = macIos ? [serial, iosMirrorMode, stopGeneration] : [serial]
            await nativeApi[stopMethod](...stopArgs)
          } catch {}
        }
        setScreenMirror(current => screenMirrorGenerationRef.current === stopGeneration && current.serial === serial && current.backend === backend
          ? {ok:true,active:false,ready:false,serial,backend:backend,error:''}
          : current)
      }, 900)
      screenMirrorStopTimersRef.current.set(serial,timer)
    }
  }, [dialogMode,configReady,tab, selectedDeviceSerial, selectedDeviceIsIos, deviceReady, screenMirrorReconnectKey, config.separate_screen_mode, iosMirrorMode, config.platform])
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated) return
    let cancelled = false
    const syncExternalScrcpy = async () => {
      const nativeApi = await waitForApi(1600)
      if (cancelled || !nativeApi) return
      if (selectedDeviceIsIos || !config.separate_screen_mode || !selectedDeviceSerial || !deviceReady) {
        if (hasApiMethod(nativeApi,'stop_external_scrcpy')) {
          try { await nativeApi.stop_external_scrcpy() } catch {}
        }
        clearExternalScrcpyError()
        return
      }
      if (!hasApiMethod(nativeApi,'start_external_scrcpy')) return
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
  },[dialogMode,phoneToolsActivated,config.separate_screen_mode,selectedDeviceSerial,selectedDeviceName,selectedDeviceIsIos,deviceReady])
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
  const postScreenControl = (message:Record<string,unknown>, eventTime?:number) => {
    if (selectedDeviceIsIos && (screenMirror.backend !== iosMirrorBackend(iosMirrorMode) || !screenMirror.ready)) return false
    if (selectedDeviceIsIos && iosMirrorMode === 'wda' && !screenMirror.input_ready) {
      showToast('WDA 输入连接正在恢复，画面可继续查看'); return false
    }
    if (!window.chrome?.webview) return false
    window.chrome.webview.postMessage({kind:'device-screen-control',
      ...(selectedDeviceIsIos && iosMirrorMode === 'wda' ? {sent_at_ms:Date.now(),event_dispatch_ms:eventTime === undefined ? undefined : Math.max(0,performance.now()-eventTime)} : {}),
      ...(selectedDeviceIsIos?{backend:iosMirrorBackend(iosMirrorMode),serial:selectedDeviceSerial}:{}),...message})
    return true
  }
  const toggleDeviceScreenPower = async () => {
    if (selectedDeviceIsIos) {
      showToast('iOS 设备暂不支持远程电源控制')
      return
    }
    if (!selectedDeviceSerial || screenPowerBusy) return
    setScreenPowerBusy(true)
    try {
      const result = await call('toggle_android_screen_power', selectedDeviceSerial)
      showToast(result?.message || '切换屏幕电源失败')
    } finally {
      setScreenPowerBusy(false)
    }
  }
  const screenPointFromEvent = (event:{clientX:number;clientY:number}, clampToFrame:boolean) => {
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
    return postScreenControl({
      action:'touch',touch_action:touchAction,pointer_id:Math.max(1,event.pointerId),
      x:point.x,y:point.y,screen_width:point.width,screen_height:point.height,
      pressure:touchAction===1||touchAction===3?0:(event.pressure>0?event.pressure:1),buttons:1,
    },event.timeStamp)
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
  const handleScreenWheel = (event:React.WheelEvent<HTMLCanvasElement>) => {
    if (!selectedDeviceIsIos || screenMirror.backend !== iosMirrorBackend(iosMirrorMode)) return
    const point = screenPointFromEvent(event,false)
    if (!point) return
    event.preventDefault()
    postScreenControl({action:'scroll',...point,screen_width:point.width,screen_height:point.height,
      delta_x:event.deltaX,delta_y:event.deltaY},event.timeStamp)
  }
  const finishScreenPointer = (event:React.PointerEvent<HTMLCanvasElement>, cancelled=false) => {
    if (!screenPointerIdsRef.current.has(event.pointerId)) return
    event.preventDefault()
    sendScreenTouch(event,cancelled?3:1,true)
    screenPointerIdsRef.current.delete(event.pointerId)
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
  }
  const sendScreenText = (text:string,eventTime?:number) => {
    const encoder = new TextEncoder()
    let chunk = ''
    for (const character of text) {
      if (encoder.encode(chunk+character).length > 280) {
        if (chunk && !postScreenControl({action:'text',text:chunk},eventTime)) return false
        chunk = character
      } else chunk += character
    }
    if (chunk && !postScreenControl({action:'text',text:chunk},eventTime)) return false
  }
  useEffect(() => () => {
    window.clearTimeout(screenTextTimerRef.current)
    screenCompositionRef.current = false
    if (screenKeyboardRef.current) screenKeyboardRef.current.value = ''
  },[selectedDeviceSerial,iosMirrorMode])
  const commitScreenText = (input:HTMLTextAreaElement,eventTime?:number) => {
    // WebKit may deliver the final input before or after compositionend.
    // Coalesce both events, then read and clear the committed value once.
    window.clearTimeout(screenTextTimerRef.current)
    screenTextTimerRef.current = window.setTimeout(() => {
      if (screenCompositionRef.current) return
      const value = input.value
      if (value && sendScreenText(value,eventTime) !== false) input.value = ''
    },0)
  }
  const handleScreenTextInput = (event:React.FormEvent<HTMLTextAreaElement>) => {
    if ((event.nativeEvent as InputEvent).isComposing || screenCompositionRef.current) return
    commitScreenText(event.currentTarget,event.timeStamp)
  }
  const handleScreenKeyDown = (event:React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (selectedDeviceIsIos && iosMirrorMode === 'wda' && (event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='v') return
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
    postScreenControl({action:'key',key_name:event.key,key_action:0,key_code:keyCode,repeat:event.repeat?1:0,meta_state:metaState},event.timeStamp)
    postScreenControl({action:'key',key_name:event.key,key_action:1,key_code:keyCode,repeat:0,meta_state:metaState})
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
    upsertDeviceOperation({id,feature:'手机监听',message:monitorState.platform==='ios'?'正在采集 iPhone 日志和镜像录屏':'正在常驻抓取日志和录屏',status:'info',path,
      time:now.toLocaleTimeString('zh-CN',{hour12:false}),timestamp:now.getTime()})
    monitorOperationRef.current = {id,path}
  },[dialogMode,monitorState.active,monitorState.stopping,monitorState.capture_healthy,monitorState.session_id,monitorState.session_path])
  const switchIosMirrorMode = async (mode:IosMirrorMode) => {
    if (mode === iosMirrorMode || iosModeBusy || monitorBusy || iosReconnectRef.current) return
    const serial = selectedDeviceSerial
    setIosModeBusy(true)
    try {
      if (monitorState.active && monitorState.platform === 'ios') {
        const stopped = await call('stop_ios_monitor')
        if (!stopped?.ok) throw new Error(stopped?.message || '当前录屏尚未完成保存')
        await refreshDeviceToolState()
        await refreshDeviceLogRecords()
        if (stopped.video_error) throw new Error(stopped.video_error)
      }
      if (selectedDeviceSerialRef.current !== serial) return
      monitorAutoStartAttemptRef.current = ''
      setIosInputError('')
      setScreenMirror({ok:true,active:true,ready:false,serial:selectedDeviceSerial,backend:iosMirrorBackend(mode),error:''})
      setIosMirrorSelection({serial,mode})
    } catch (error) { showToast(String(error)) }
    finally { setIosModeBusy(false) }
  }
  const startPhoneMonitor = async (message='', manageBusy=true) => {
    if (!selectedDevice || selectedDeviceSerialRef.current !== selectedDevice.serial) return null
    const serial = selectedDevice.serial
    const recordRetry = (ok:boolean, message:string) => {
      if (config.platform !== 'macos' || !selectedDeviceIsIos || selectedDeviceSerialRef.current !== serial) return
      const previous = iosMonitorRetryRef.current
      const attempts = previous.serial === serial ? previous.attempts : 0
      const transient = /not found|disconnected|connection|timed? out|超时|断开|尚未连接|等待视频/i.test(message)
      iosMonitorRetryRef.current = ok
        ? {serial, attempts:0, nextAt:0}
        : {serial, attempts:attempts + 1, nextAt:transient && attempts < 5 ? Date.now() + Math.min(30000, 5000 * 2 ** attempts) : 0}
    }
    if (manageBusy) setMonitorBusy(true)
    try {
      const deviceName = [selectedDevice.manufacturer, selectedDevice.model].filter(Boolean).join(' ') || selectedDevice.product || selectedDevice.serial
      const result = config.platform === 'macos' && selectedDeviceIsIos
        ? await call('start_ios_monitor',selectedDevice.serial,deviceName)
        : await call('start_android_monitor',selectedDevice.serial,deviceName,androidLogApps.map(item => item.package))
      const startMessage = String(result?.message || '')
      recordRetry(Boolean(result?.ok), startMessage)
      const deferredByPendingSession = !result?.ok && startMessage.includes('待处理的监听会话')
      if (!result?.ok && !deferredByPendingSession) showToast(result?.message || '常驻采集启动失败')
      addDeviceOperation('手机监听', result?.ok
        ? (message || `${selectedDeviceName} 已连接，常驻采集已启动`)
        : `${selectedDeviceName}：${result?.message || '常驻采集启动失败'}`, result?.ok ? 'info' : 'error')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
      return result
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      recordRetry(false, detail)
      addDeviceOperation('手机监听', `${selectedDeviceName}：${detail}`, 'error')
      showToast(detail)
      return null
    } finally { if (manageBusy) setMonitorBusy(false) }
  }
  useEffect(() => {
    if (dialogMode || !phoneToolsActivated) return
    if (!selectedDevice || !deviceReady) {
      monitorAutoStartAttemptRef.current = ''
      iosMonitorRetryRef.current = {serial:'', attempts:0, nextAt:0}
      return
    }
    if (iosModeBusy || monitorState.stopping || monitorDialog) return
    const pendingBlocksStart = pendingMonitorBlocksStart(config.platform, selectedDeviceIsIos, monitorState.platform, Boolean(monitorState.pending))
    if (config.platform === 'macos' && selectedDeviceIsIos &&
        (!screenMirror.ready || screenMirror.serial !== selectedDevice.serial || screenMirror.backend !== iosMirrorBackend(iosMirrorMode))) return
    if (monitorState.active && monitorState.device===selectedDevice.serial && monitorState.capture_healthy!==false) {
      monitorAutoStartAttemptRef.current = ''
      return
    }
    if (config.platform === 'macos' && monitorState.active) {
      if (monitorBusy || pendingBlocksStart || monitorAutoStartAttemptRef.current===`switch:${selectedDevice.serial}`) return
      const switchTimer = window.setTimeout(()=>void (async()=>{
        if (monitorAutoStartAttemptRef.current===`switch:${selectedDevice.serial}`) return
        monitorAutoStartAttemptRef.current = `switch:${selectedDevice.serial}`
        setMonitorBusy(true)
        try {
          const activeMonitorIsIos = monitorState.platform === 'ios'
          const stopped = await (activeMonitorIsIos ? stopIosMonitorForSwitch() : call('stop_android_monitor'))
          if (!stopped?.ok) {
            showToast(stopped?.message||'无法切换常驻采集设备')
            return
          }
          const discarded = activeMonitorIsIos ? {ok:true} : await call('keep_android_monitor',String(stopped.session_id||''))
          if (!discarded?.ok && !String(discarded?.message || '').includes('未找到待处理')) {
            showToast(discarded?.message||'无法清理上一段监听数据')
            return
          }
          if (selectedDeviceSerialRef.current !== selectedDevice.serial) return
          await startPhoneMonitor(monitorState.device===selectedDevice.serial
            ? `${selectedDeviceName} 已恢复连接，重新开始常驻采集`
            : `已切换到 ${selectedDeviceName}，继续常驻采集`,false)
        } finally { setMonitorBusy(false) }
      })(),250)
      return () => window.clearTimeout(switchTimer)
    }
    // The native device service owns automatic capture and recovery. This only
    // synchronizes the user's selected phone, independently of the open page.
    if (pendingBlocksStart || monitorBusy ||
      deviceToolState.log.active || deviceToolState.recording.active) return
    const retry = iosMonitorRetryRef.current
    if (selectedDeviceIsIos && retry.serial === selectedDevice.serial && retry.nextAt > 0) {
      const retryTimer = window.setTimeout(() => {
        if (iosMonitorRetryRef.current !== retry) return
        monitorAutoStartAttemptRef.current = ''
        iosMonitorRetryRef.current.nextAt = 0
        setIosMonitorRetryTick(value => value + 1)
      }, Math.max(0, retry.nextAt - Date.now()))
      return () => window.clearTimeout(retryTimer)
    }
    if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
    const timer = window.setTimeout(()=>{
      if (monitorAutoStartAttemptRef.current===selectedDevice.serial) return
      monitorAutoStartAttemptRef.current = selectedDevice.serial
      void startPhoneMonitor()
    },250)
    return () => window.clearTimeout(timer)
  },[phoneToolsActivated,iosMonitorRetryTick,dialogMode,monitorDialog,tab,config.platform,monitorState.platform,selectedDeviceSerial,selectedDeviceIsIos,deviceReady,monitorState.active,monitorState.pending,monitorState.stopping,monitorState.capture_healthy,monitorState.device,monitorBusy,deviceToolState.log.active,deviceToolState.recording.active,iosModeBusy,iosMirrorMode,screenMirror.ready,screenMirror.serial,screenMirror.backend])
  const requestPhoneMonitorSubmission = async () => {
    const belongsToSelection = (session:MonitorTask|undefined) =>
      !!session?.active && session.device === selectedDeviceSerial && session.capture_healthy !== false
    let session:MonitorTask|undefined = monitorState
    if (!belongsToSelection(session) && config.platform === 'macos') {
      const state = await call('get_device_tool_state')
      if (!state || selectedDeviceSerialRef.current !== selectedDeviceSerial) return
      session = state.monitor
    }
    if (!belongsToSelection(session) || !session) {
      showToast('当前设备的日志监听尚未就绪，请检查手机工具中的监听状态', 'error')
      return
    }
    monitorAutoStartAttemptRef.current = `dialog:${Date.now()}`
    const snapshot = {...session}
    if (config.platform === 'macos') {
      setMonitorSession(snapshot)
      setMonitorTimelinePosition(normalizeMonitorSecond(Number(snapshot.duration_seconds) || 0))
      setMonitorDialog('confirm')
      return
    }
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
    if (monitorBusy || screenshotActionBusy || screenshotHistoryLoading || screenshotSubmissionBusyRef.current) return
    screenshotSubmissionBusyRef.current = true
    setMonitorBusy(true)
    setScreenshotActionBusy('submit')
    // Freeze the current edit before any async read; navigation must not alter the batch.
    const current = {data:shot, annotations:editorAnnotations(), selection, draft}
    const currentId = screenshotHistoryId
    try {
      if (!await persistScreenshotEdit()) return
      const ids = resolveScreenshotSubmissionIds(screenshotHistory, screenshotSubmissionIds)
      if (screenshotDeviceRef.current && !ids.length) throw new Error('没有可提交的手机截图，请重新截图')
      const images:SupplementalImage[] = []
      const batchId = Date.now()
      for (const [index, id] of (ids.length ? ids : ['']).entries()) {
        let data = ''
        if (!id || id === currentId) {
          const image = new Image()
          image.src = current.data
          await image.decode()
          const area = current.selection || (deviceScreenshot ? {x:0,y:0,w:image.naturalWidth,h:image.naturalHeight} : null)
          if (!area) throw new Error('请先框选截图区域')
          data = renderScreenshot(image, area, current.annotations, current.draft)
        } else {
          const saved = screenshotHistoryEditsRef.current.get(id) || await call('get_screenshot_history_item', id)
          if (!saved?.data) throw new Error(saved?.message || '所选截图已不可用，请重新选择')
          const image = new Image()
          image.src = saved.data
          await image.decode()
          data = renderScreenshot(image, saved.selection || {x:0,y:0,w:image.naturalWidth,h:image.naturalHeight}, saved.annotations || [])
        }
        if (!data) throw new Error('无法生成截图附件')
        const name = `截图提单-${batchId}-${index + 1}.png`
        const staged = id.startsWith('phone-') ? await call('phone_screenshot_stage',id,data,name) : await call('stage_submission_image',data,name)
        const image = staged?.ok ? normalizeSupplementalImage(staged.item, 'defect_screenshot') : null
        if (!image) throw new Error(staged?.message || `第 ${index + 1} 张截图准备失败，请重试`)
        images.push(image)
      }
      await finishScreenshot(true)
      const snapshot: MonitorTask = {
        active: false,
        pending: false,
        screenshot_only: true,
        screenshot_path: images[0].path,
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
      const opened = config.platform === 'macos' ? null : await call('open_webview_dialog', 'monitor-report', {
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
        supplemental_images: images,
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
      setMonitorSupplementalImages(images)
      setMonitorAiTemplateId(current => aiPromptTemplates.some(item => item.id === current) ? current : aiPromptTemplates[0].id)
      monitorRestoredSystemPromptRef.current = monitorAiTemplate?.prompt || aiPromptTemplates[0]?.prompt || defaultAiPromptTemplate.prompt
      setMonitorDialog('ai-report')
      if (config.platform !== 'macos') showToast(opened?.message || '无法打开一键提单窗口', 'error')
    } catch (error) {
      showToast(error instanceof Error ? error.message : '截图附件准备失败，请重试', 'error')
    } finally {
      screenshotSubmissionBusyRef.current = false
      setMonitorBusy(false)
      setScreenshotActionBusy(null)
    }
  }
  const openCanvasSubmission = async (frames:CanvasCapture[],includeOriginals:boolean) => {
    const native=await waitForApi(1200)
    if (!native?.stage_submission_image || !native.open_webview_dialog) throw new Error('当前宿主无法打开公共提单')
    const batch=Date.now()
    const stage=async(data:string,name:string)=>{
      const result=await native.stage_submission_image(data,name)
      const item=result?.ok?normalizeSupplementalImage(result.item,'defect_screenshot'):null
      if (!item) throw new Error(result?.message||'截图附件准备失败')
      return item
    }
    const composite=await stage(joinCanvasEvidence(frames),`双端对比-${batch}.png`)
    const originals=includeOriginals?await Promise.all(frames.map((frame,index)=>
      stage(frame.image.toDataURL('image/jpeg',0.96),`${frame.platform}-${index+1}-${batch}.jpg`))):[]
    const logs=await native.stage_canvas_logs(frames.map(frame=>({serial:frame.serial,platform:frame.platform,timestamp:frame.timestamp})))
    const comparisons=frames.map((frame,index)=>{
      const side=frames.length===1?'设备':index===0?'左侧':'右侧'
      const log=logs?.items?.[index]
      return `${side}：${frame.platform==='ios'?'iOS':'Android'} · ${frame.label}，画面时间 ${new Date(frame.timestamp).toISOString()}，${log?.name?`日志 ${log.name}`:'无可用采集日志'}`
    })
    const session:MonitorTask={active:false,pending:false,screenshot_only:true,screenshot_path:composite.path,
      canvas_log_paths:(logs?.items||[]).flatMap((item:{path?:string})=>item.path?[item.path]:[]),
      device:'',device_name:'DeskFlow Canvas',path:'',session_path:'',session_id:`canvas-${batch}`,
      started_at:new Date(batch).toISOString(),duration_seconds:0,segment_seconds:0,segment_count:0}
    const template=monitorAiTemplate||aiPromptTemplates[0]||defaultAiPromptTemplate
    const opened=await native.open_webview_dialog('monitor-report',{
      session,analysis_record_id:session.session_id,device_name:session.device_name,
      template_id:template.id,system_prompt:template.prompt,defect_second:0,
      additional_context:[frames.length>1?'请对比双端 UI，分别标明两端现象及共同点。':'请分析设备截图与对应日志。',...comparisons].join('\n'),
      supplemental_images:[composite,...originals],
    })
    if (!opened?.ok) throw new Error(opened?.message||'无法打开公共提单窗口')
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
      const result = await call(selectedDeviceIsIos ? 'stop_ios_monitor' : 'stop_android_monitor')
      if (!result?.ok) {
        if (dialogMode) void call('resize_webview_dialog',dialogId,'monitor-confirm')
        showToast(result?.message || '手机监听停止失败')
        addDeviceOperation('手机监听', `${selectedDeviceName}：${result?.message || '停止失败'}`, 'error')
        setMonitorDialog('confirm')
        return
      }
      const snapshot = result as MonitorTask
      if (!selectedDeviceIsIos) {
        const confirmed = await call('confirm_android_monitor_bug',String(snapshot.session_id||''))
        if (!confirmed?.ok) showToast(confirmed?.message||'无法标记缺陷监听记录')
      }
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
    const result = await call(selectedDeviceIsIos ? 'delete_ios_log_records' : 'delete_android_log_records',selectedDeviceSerial,selectedLogRecordIds)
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
    additionalContext:string,supplementalImages:SupplementalImage[]) => {
    const key = submissionDraftKey(recordId,sessionPath)
    if (!recordId&&!normalizedFilePath(sessionPath)) return
    const draft:SubmissionDraft = {
      recordId,sessionPath,defectSecond:monitorConfirmedSecond,
      radius:normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds),
      templateId:monitorAiTemplate.id,systemPrompt,additionalContext,
      supplementalImages:supplementalImages.map(item=>({...item})),includeDefectFrame:monitorIncludeDefectFrame,updatedAt:Date.now(),
    }
    const next=Object.fromEntries(Object.entries({...loadSubmissionDrafts(),[key]:draft})
      .sort((left,right)=>right[1].updatedAt-left[1].updatedAt).slice(0,20))
    setSubmissionDrafts(next)
    try {persistSubmissionDrafts(next)} catch {}
  }
  const analyzeDeviceLogRecord = async (record:DeviceLogRecord) => {
    if (!selectedDeviceSerial||record.active) return
    setLogRecordsBusy('prepare')
    const result = selectedDeviceIsIos
      ? {ok:true, ...record, session_path:record.session_path || record.path, path:record.path,
        device:record.device, device_name:record.device_name, active:record.active,
        pending:false, duration_seconds:record.duration_seconds}
      : await call('prepare_android_log_record_analysis',selectedDeviceSerial,record.id)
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
    const opened = config.platform === 'macos' && !deviceLogsWindow ? null : await call('open_webview_dialog','monitor-report',{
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
    })
    if (deviceLogsWindow&&!opened?.ok) {
      showToast(opened?.message||'无法打开一键提单窗口','error')
      return
    }
    if(!deviceLogsWindow) setLogRecordsDialog(false)
    if (!opened?.ok) {
      monitorRestoredSystemPromptRef.current=savedDraft?.systemPrompt||null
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
      if (config.platform !== 'macos') showToast(opened?.message||'无法打开一键提单窗口','error')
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
      const stopped = monitorSession.platform === 'ios'
        ? await call('stop_ios_monitor',true)
        : await call('stop_android_monitor')
      if (!stopped?.ok) {
        showToast(stopped?.message || '无法重置常驻采集')
        addDeviceOperation('手机监听', `${selectedDeviceName}：${stopped?.message || '无法重置常驻采集'}`, 'error')
        return
      }
      const discarded = monitorSession.platform === 'ios'
        ? {ok:true}
        : await call('discard_android_monitor',String(stopped.session_id||''))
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
      const kept = monitorSession.platform === 'ios'
        ? {ok:true}
        : await call('keep_android_monitor',monitorSession.session_id)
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
    if (monitorActualImagesMissing) {
      setSubmissionNotice(actualResultImageRequiredMessage)
      showToast(actualResultImageRequiredMessage,'error')
      return
    }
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
    const sessionIsIos = session.platform ? session.platform === 'ios' : selectedDeviceIsIos
    const sessionDevice = session.device || selectedDeviceSerial
    const screenshotPath=screenshotOnly
      ? (monitorActualImages.find(item=>item.path===session.screenshot_path)||monitorActualImages[0])?.path||String(session.screenshot_path||'')
      : ''
    const analysisRecordId = monitorAnalysisRecordId
    const previousSubmissionId = monitorPreviousSubmissionId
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
    setMonitorBusy(true)
    try{
      if(!screenshotOnly&&monitorIncludeDefectFrame&&monitorPreviewSegment&&snapshot)defectFrameData=await encodeFrameSnapshot(snapshot)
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
          'submit_screenshot_ai_analysis', screenshotPath,
          monitorAiTemplate.name, systemPrompt, supplementalPrompt,
          supplementalImages.filter(item=>item.path!==screenshotPath),
          ...(session.canvas_log_paths ? [session.canvas_log_paths] : []),
        )
      : analysisRecordId
      ? await callSubmission(
          sessionIsIos ? 'submit_ios_log_ai_analysis' : 'submit_android_log_record_ai_analysis',
          ...(sessionIsIos
            ? [sessionDevice, session.path, defectSecond, monitorAiTemplate.name, systemPrompt,
              supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData, session.video_path||'', monitorIncludeDefectFrame]
            : [sessionDevice, analysisRecordId, defectSecond, recordingRadius, monitorAiTemplate.name,
              systemPrompt, supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData, monitorIncludeDefectFrame]),
        )
      : session.platform === 'ios'
      ? await callSubmission(
          'submit_ios_log_ai_analysis', sessionDevice, session.path,
          defectSecond, monitorAiTemplate.name, systemPrompt, supplementalPrompt,
          previousSubmissionId, supplementalImages, defectFrameData, session.video_path||'', monitorIncludeDefectFrame,
        )
      : await callSubmission(
          'submit_android_monitor_ai_analysis', session.session_id,
          defectSecond, recordingRadius, monitorAiTemplate.name, systemPrompt,
          supplementalPrompt, previousSubmissionId, supplementalImages, defectFrameData, monitorIncludeDefectFrame,
        )
    if (!result?.ok && !analysisRecordId && !screenshotOnly) {
      if (session.platform !== 'ios') await call('keep_android_monitor',session.session_id)
    }
    setMonitorBusy(false)
    await handlePhoneMonitorSubmission(result, analysisFeature, pendingOperationId)
  }
  const handlePhoneMonitorSubmission = async (result:any, analysisFeature:string, pendingOperationId:string) => {
    const screenshotOnly = !!monitorSession?.screenshot_only
    if (!result?.ok) {
      // A failed transport is not proof the server rejected creation. Persist the ID
      // so the existing task can be queried after closing the dialog or restarting.
      if (result?.submission_id || result?.submissionId) updateSubmissionTask(result,analysisFeature,'')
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
    const sessionPath = String(result.session_path || result.path || monitorSession?.session_path || monitorSession?.path || '')
    const screenshotPath = String(result.screenshot_path || '')
    const videoPath = String(result.video_path || '')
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
    const response = updateSubmissionTask(result,analysisFeature,sessionPath,undefined,{operationId:pendingOperationId})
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
    }
  }
  const refreshSubmissionTask = (submissionId:string) => {
    const task = submissionTasksRef.current[submissionId]
    if (!task || submissionQueryCountsRef.current.has(submissionId)) return
    // Replace a sleeping poll; its token prevents a delayed response from
    // overwriting this explicit refresh or a later user decision.
    submissionPollsRef.current.delete(submissionId)
    void pollPhoneMonitorAnalysis(submissionId,task.sessionPath,task.feature,task.response.analysis_endpoint)
  }
  useEffect(()=>{
    let recordsRefreshTimer=0
    const receiveTasks=()=>{
      const next=loadSubmissionTasks(),previous=submissionTasksRef.current
      submissionTasksRef.current=next
      setSubmissionTasks(next)
      if (dialogMode) return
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
          {operationId:task.operationId})
        if(pendingSubmissionStatuses.has(response.status))
          void pollPhoneMonitorAnalysis(id,task.sessionPath,task.feature,response.analysis_endpoint)
      }
      if (message.kind==='submission-refresh-requested'&&!dialogMode) {
        refreshSubmissionTask(message.submission_id)
        void call('publish_workflow_event',{kind:'submission-refresh-state',submission_ids:[...submissionQueryCountsRef.current.keys()]} satisfies WorkflowEvent)
      }
      if (message.kind==='submission-refresh-state'&&recordsWindow) setSubmissionRefreshBusy(new Set(message.submission_ids))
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
  const openScreenshotHistory = async (item:ScreenshotHistoryItem) => {
    if (screenshotSubmissionBusyRef.current || screenshotActionBusy) return
    const request = ++screenshotHistoryOpenRef.current
    if (!await persistScreenshotEdit() || request !== screenshotHistoryOpenRef.current) return
    const cached = screenshotHistoryEditsRef.current.get(item.id)
    const r = cached || await call('get_screenshot_history_item', item.id)
    if (request !== screenshotHistoryOpenRef.current || screenshotSubmissionBusyRef.current) return
    if (!r?.data) {
      showToast(r?.message || '无法打开截图历史')
      return
    }
    imageSourceRef.current = ''
    imageRef.current = null
    setShot(r.data)
    setImageSize({width:item.width || 0,height:item.height || 0})
    setScreenshotHistoryId(item.id)
    replaceAnnotations(Array.isArray(r.annotations) ? r.annotations : [])
    setDraft(null)
    setTextEditorPoint(null)
    textInputRef.current = ''
    setTextInput('')
    setSelection(r.selection || (deviceScreenshot ? {x:0,y:0,w:item.width,h:item.height} : null))
    setSelectionDraft(null)
    setMode('select')
  }
  const deleteScreenshotHistory = async (item:ScreenshotHistoryItem) => {
    if (screenshotSubmissionBusyRef.current || screenshotActionBusy) return
    await screenshotSelectionWriteRef.current
    const result = await call('delete_screenshot_history', item.id)
    if (!result?.ok) {
      showToast(result?.message || '删除截图历史失败')
      return
    }
    screenshotHistoryOpenRef.current += 1
    screenshotHistoryRefreshRef.current += 1
    setScreenshotHistoryLoading(false)
    screenshotHistoryEditsRef.current.delete(item.id)
    setScreenshotSubmissionIds(ids => ids.filter(id => id !== item.id))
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
  const canvasPoint = (e:React.PointerEvent<HTMLCanvasElement>):Point => {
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
      if (deviceScreenshot || !query || !screenshotActiveRef.current || selectionRef.current || interactionRef.current || modeRef.current !== 'select') return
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
      const autoSelection = hoverSelection && selectionContains(hoverSelection,p) ? hoverSelection : null
      pointerDownAutoSelectionRef.current = autoSelection
      pointerMovedRef.current = false
      interactionRef.current={kind:'select',origin:p,selection:null}
      setSelectionDraft(autoSelection || {x:p.x,y:p.y,w:0,h:0})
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
    const rawPoint=canvasPoint(e)
    if(!interaction) {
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
    if(!interaction) return
    const p=canvasPoint(e)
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
    if(interaction.kind==='draw'&&draft) {
      if((draft.type==='pen'&&(draft.points||[]).length>1)||((draft.type==='rect'||draft.type==='arrow')&&(Math.abs(draft.w)>=4||Math.abs(draft.h)>=4))) updateAnnotations(items=>[...items,draft])
    }
    setDraft(null); interactionRef.current=null
  }
  const renderOutput = (outputAnnotations = editorAnnotations()) => {
    const image = imageRef.current
    return image && selection ? renderScreenshot(image, selection, outputAnnotations, draft) : ''
  }
  const persistScreenshotEdit = async () => {
    if (!screenshotActive || !screenshotHistoryId) return true
    const annotations = editorAnnotations()
    screenshotHistoryEditsRef.current.set(screenshotHistoryId,{data:shot,annotations,selection})
    if (screenshotHistoryId.startsWith('phone-')) {
      try {
        const result = await call('phone_screenshot_edit',screenshotHistoryId,annotations,selection)
        if (!result?.ok) throw new Error(result?.message || '截图编辑状态保存失败')
      } catch (error) { showToast(error instanceof Error ? error.message : '截图编辑状态保存失败','error'); return false }
    }
    return true
  }
  const finishScreenshot = async (force=false) => {
    if (screenshotClosingRef.current) return
    screenshotClosingRef.current = true
    if (!await persistScreenshotEdit()) { screenshotClosingRef.current = false; return }
    document.body.classList.add('screenshot-closing')
    try { if (!deviceScreenshot) await call('close_screenshot', force) } finally {
      setDeviceScreenshot(false)
      // Keep the captured canvas mounted until the native fullscreen window is
      // hidden. Unmounting it first exposes the hidden app shell for one frame.
      setScreenshotActive(false)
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
  const takePhoneMirrorShot = async () => {
    if (screenshotActionBusy || phoneCaptureBusyRef.current) return
    const serial = selectedDeviceSerial
    const generation = screenMirrorGenerationRef.current
    if (!deviceReady || !screenMirror.ready || screenMirror.serial !== serial) {
      showToast('请等待手机实时画面连接后再截图'); return
    }
    phoneCaptureBusyRef.current = true
    setPhoneCaptureBusy(true)
    try {
      let result
      if (selectedDeviceIsIos) {
        result = await call('take_ios_mirror_screenshot', serial)
      } else {
        // Capture the unscaled decoded phone frame, without preview borders or desktop UI.
        const source = screenSourceCanvasRef.current
        if (!source?.width || !source.height || screenFirstFrameSerialRef.current !== serial) {
          showToast('手机画面尚未就绪，请稍后再试'); return
        }
        result = await call('import_screenshot', source.toDataURL('image/png'),`android:${serial}`)
      }
      // A capture finishing after a device switch must not cover the new device.
      if (selectedDeviceSerialRef.current !== serial || screenMirrorGenerationRef.current !== generation) return
      if (!result?.ok || !result.data || !result.width || !result.height) {
        showToast(result?.error||result?.message||'手机截图失败','error'); return
      }
      screenshotDeviceRef.current = `${selectedDeviceIsIos ? 'ios' : 'android'}:${serial}`
      setDeviceScreenshot(true)
      imageSourceRef.current = ''; imageRef.current = null
      setShot(result.data); setImageSize({width:result.width,height:result.height})
      setScreenshotHistoryId(result.history_id||''); replaceAnnotations([])
      setSelection({x:0,y:0,w:result.width,h:result.height}); setSelectionDraft(null); setMode('select'); setScreenshotActive(true)
      void refreshScreenshotHistory()
    } catch (error) {
      showToast(error instanceof Error ? error.message : '手机截图失败','error')
    } finally {
      phoneCaptureBusyRef.current = false
      setPhoneCaptureBusy(false)
    }
  }
  const sendAndroidHome = () => {
    if (!deviceReady || !screenMirror.ready || screenMirror.serial !== selectedDeviceSerial) return
    // Use the same scrcpy key channel as the keyboard: KEYCODE_HOME down, then up.
    postScreenControl({action:'key',key_action:0,key_code:3,repeat:0,meta_state:0})
    postScreenControl({action:'key',key_action:1,key_code:3,repeat:0,meta_state:0})
  }
  const takeShot = async () => { if(screenshotActionBusy)return; screenshotDeviceRef.current = '';  const r=await call('take_screenshot'); if(r?.ok&&r.dialog_id)return; if(r?.ok){setShot(r.data||'');setImageSize({width:r.width||0,height:r.height||0});setScreenshotHistoryId(r.history_id||'');replaceAnnotations([]);setSelection(null);setSelectionDraft(null);setMode('select');setScreenshotActive(true);setTab('screenshot');void refreshScreenshotHistory()} else if(r?.message) showToast(r.message) }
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
  const saveConfig = async (patch:Record<string,any>) => {const r=await call('save_config',patch);if(r && r.ok!==false){setConfig(current=>({...current,...r}));showToast(r.startup_requires_approval?'请在系统设置的登录项中允许 DeskFlow':'配置已保存')}}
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
    if (nextTheme===config.theme||themeSaveBusyRef.current) return
    themeSaveBusyRef.current=true
    try {
      await Promise.all([
        transitionTheme(nextTheme,()=>{
          document.body.classList.toggle('theme-light',nextTheme==='light')
          flushSync(()=>setConfig(current=>({...current,theme:nextTheme})))
        }),
        call('save_config',{theme:nextTheme}).then(result=>{
          if (result) setConfig(current=>({...current,...result}))
        }),
      ])
    } finally { themeSaveBusyRef.current=false }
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
    if (!recordsWindow) return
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
  },[recordsWindow,logRecordsBusy,submissionDecisionBusy,submissionDecisionDialog,noTicketDetail])
  useEffect(() => {
    if (recordsWindow) return
    if (!environmentDialog&&!cacheClearDialog&&!submissionRecordsOpen) return
    const closeDialog = (event:KeyboardEvent) => {
      if (event.key!=='Escape') return
      if (environmentDialog) setEnvironmentDialog(false)
      else if (!cacheClearBusy) setCacheClearDialog(false)
      if (submissionRecordsOpen&&!nativeRecordsAvailable) setSubmissionRecordsOpen(false)
    }
    window.addEventListener('keydown',closeDialog)
    return () => window.removeEventListener('keydown',closeDialog)
  },[environmentDialog,cacheClearDialog,cacheClearBusy,submissionRecordsOpen,recordsWindow,nativeRecordsAvailable])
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
    if (config.platform==='macos') Object.assign(labels,{cmd:'⌘ Cmd',command:'⌘ Cmd',meta:'⌘ Cmd',win:'⌘ Cmd',alt:'⌥ Option',option:'⌥ Option',ctrl:'⌃ Control',shift:'⇧ Shift'})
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
    if (event.metaKey) modifiers.push(config.platform==='macos'?'cmd':'win')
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
    void saveConfig({[key]:value})
  }
  const updatePanelPercent = (key:'clipboard_history_width'|'screenshot_history_height', value:number) => {
    const nextValue = clampPanelPercent(value)
    void saveConfig({[key]:nextValue})
  }
  const activeTheme = config.theme === 'light' ? 'light' : 'dark'
  const sceneTheme = normalizeSceneTheme(config.scene_theme)
  const themePackageId = normalizeThemePackage(sceneTheme)
  const activeThemePackage = themePackages[themePackageId]
  const ThemeScene = themeBundles[themePackageId].Scene
  useLayoutEffect(()=>{
    document.documentElement.dataset.sceneTheme=sceneTheme
    document.documentElement.dataset.themePackage=themePackageId
    return()=>{delete document.documentElement.dataset.sceneTheme;delete document.documentElement.dataset.themePackage}
  },[sceneTheme,themePackageId])
  const changeSceneTheme = async (next:SceneTheme) => {
    if(sceneThemeBusy||next===sceneTheme)return
    const previous=sceneTheme
    setSceneThemeBusy(true)
    setConfig(current=>({...current,scene_theme:next}))
    try{
      const saved=await call('save_config',{scene_theme:next})
      if(!saved)throw new Error('界面风格保存失败')
      setConfig(current=>({...current,...saved}))
      showToast('已切换到'+themePackages[normalizeThemePackage(next)].name+'主题')
    }catch(error){
      setConfig(current=>({...current,scene_theme:previous}))
      showToast(error instanceof Error?error.message:'界面风格保存失败')
    }finally{setSceneThemeBusy(false)}
  }
  const requestedThemeAccent = String(config.theme_accent||'').toUpperCase()
  const normalizedThemeAccent = requestedThemeAccent==='#EC2D7A' ? '#C65D7B' : requestedThemeAccent
  const activeThemeAccent = themeAccents.find(item=>item.color===normalizedThemeAccent) || themeAccents[0]
  const wdaSignatureExpired = screenMirror.backend === 'ios-wda' && screenMirror.phase === 'signature-expired'
  const wdaSignatureUpdating = screenMirror.backend === 'ios-wda' && screenMirror.phase === 'signature-updating'
  const wdaSignatureIssue = wdaSignatureExpired || screenMirror.phase === 'signature-untrusted'
  const screenMirrorMessage = wdaSignatureUpdating ? '安装完成后将自动恢复独立控制。' : wdaSignatureIssue ? screenMirror.error
    : phoneMirrorHint(selectedDeviceIsIos,iosMirrorMode,deviceReady,(screenMirror.error || '').trim())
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
    '--df-native-shell-alpha': '0.6',
    '--df-native-panel-alpha': String(Math.max(0,Math.min(1,Number(config.window_opacity??0)))),
    '--df-accent': activeThemeAccent.color,
    '--df-accent-foreground': activeThemeAccent.foreground,
  } as React.CSSProperties
  const styleVariables = {...fontVariables, ...panelVariables,...themePackageVariables(themePackageId,activeTheme), '--df-window-scale':String(windowScale)} as React.CSSProperties
  const submissionDialogBug = submissionDecisionDialog?.response.outcome?.action === 'create_bug'
    ? submissionDecisionDialog.response.outcome
    : null
  const selectionView = activeSelection && imageSize.width ? {left:canvasFrame.left+activeSelection.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+activeSelection.y*canvasFrame.height/imageSize.height,width:activeSelection.w*canvasFrame.width/imageSize.width,height:activeSelection.h*canvasFrame.height/imageSize.height} : null
  const annotationMode = mode !== 'select'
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
  return <ThemePackageProvider value={activeThemePackage}>
    {screenshotActive&&<ScreenshotEditor model={{
      activeTheme, activeThemeAccent, styleVariables, screenshotActive, deviceScreenshot, imageSize, viewport, canvasRef, pointerDown, pointerMove, pointerUp,
      screenshotHistoryCollapsed, setScreenshotHistoryCollapsed, screenshotHistory, screenshotHistoryLoading, screenshotHistoryId,
      screenshotSubmissionIds, toggleScreenshotSubmission,
      openScreenshotHistory, deleteScreenshotHistory, selection, selectionView, activeSelection, handlePositions, toolbarLeft, screenshotToolbarRef, toolbarTop,
      mode, toolbarAction, resetSelection, annotationColors, ink, setInk, textFontSize, setTextFontSize, rangeProgressStyle, strokeWidth, setStrokeWidth, screenshotActionBusy,
      updateAnnotations, annotations, annotationUndoRef, annotationRedoRef, undoAnnotations, redoAnnotations, saveShot, copyShot, handleCancelScreenshot,
      requestScreenshotAiSubmission, monitorBusy, annotationMode, textEditorView, textEditorRef, textInput, setTextInput, textInputRef,
      commitTextAnnotation, setTextEditorPoint, textEditorWidth, textEditorFontSize, toast, toastKind
    }} />}    {(!dialogMode||clipboardDialog)&&<div className={`app-shell theme-${activeTheme}${clipboardPopup ? ' clipboard-popup' : ''}${windowFullscreen&&!clipboardPopup ? ' window-fullscreen' : ''}${config.separate_screen_mode&&!clipboardPopup ? ' separate-screen-mode' : ''}${windowLayoutTransition ? ' window-layout-transition' : ''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>

    {ThemeScene&&!clipboardPopup&&<ThemeScene tone={activeTheme}
      visible={devicePageVisible&&!screenshotActive&&!windowLayoutTransition}
      videoActive={tab==='device'&&!config.separate_screen_mode&&screenMirror.active}
      layoutKey={`${tab}:${settingsSection}:${config.separate_screen_mode}:${selectedDeviceSerial}:${!!selectedDevice}`}/>}
    <AppHeader nativeWindowControls={config.platform==='macos'} model={{zentaoConnection, submissionRecordsOpen, openSubmissionRecords, call, windowFullscreen, toggleWindowFullscreen}} />

    <div className="body">
      <AppSidebar model={{tab, setClipboardPopup, setTab, openSettings, platform:config.platform,canvasAvailable:configReady&&hasApiMethod(api(),'subscribe_canvas_device')}} />
      <main className={`main${tab==='device-canvas'?' canvas-main':''}`}>
        {tab==='clipboard'&&<ClipboardView model={{filteredClips, setClipboardClearDialog, clipSearchRef, clipQuery, setClipQuery, clipQueryRef, scheduleClipSearch, refreshClips, clipGridRef, handleClipWheel, call, showToast}} />}
        {tab==='screenshot'&&<section className="view screenshot-view"><div className="eyebrow">CAPTURE STUDIO</div><h1>截图</h1><p className="subheading">使用快捷键或按钮进入全屏截图模式。</p><button className="primary" onClick={takeShot}><Camera size={16}/>立即截图</button></section>}
        {tab==='devicemesh'&&<section className="view devicemesh-page" aria-label="DeviceMesh"/>}
        {tab==='pc-desktop'&&<PcDesktopView templates={aiPromptTemplates} activeTheme={activeTheme} accent={activeThemeAccent.color} styleVariables={styleVariables} onSubmitPcAnalysis={submitPcLogAnalysis} />}
        {tab==='device-canvas'&&<DeviceCanvasView onOpenWindow={()=>void call('open_webview_dialog','device-canvas',{})}
          onFullscreen={()=>void toggleWindowFullscreen()} onSubmit={openCanvasSubmission} onError={error=>showToast(error,'error')}/>}
        {tab==='device'&&<DeviceToolsView separate={!!config.separate_screen_mode} hasDevice={!!selectedDevice}
          resolution={selectedDevice?.resolution} previewWidth={screenMirror.width} previewHeight={screenMirror.height}
          screen={!config.separate_screen_mode&&selectedDevice&&<section className="device-screen-panel" data-coast-landmark>
              <div className="device-screen-native">
                <button className="device-screen-power" type="button" title="切换手机屏幕电源" aria-label="切换手机屏幕电源" disabled={screenPowerBusy||!deviceReady||selectedDeviceIsIos} style={screenViewportFrame?{top:screenViewportFrame.y+7,left:screenViewportFrame.x+7}:undefined} onClick={()=>void toggleDeviceScreenPower()}>{screenPowerBusy?<LoaderCircle className="spinning" size={14}/>:<Power size={14}/>}</button>
                <div className={`device-screen-status${screenMirror.ready&&screenRevealState!=='waiting'?' ready':screenMirror.error?' error':''}`} style={screenViewportFrame?{top:screenViewportFrame.y+9,right:screenViewportFrame.x+7}:undefined}>
                  <span>{screenMirror.ready&&screenRevealState!=='waiting'?'在线':screenMirror.error?'离线':'连接中'}</span>
                </div>
                <div className={`device-screen-viewport screen-${screenRevealState}`}>
                  <canvas ref={screenCanvasRef} className={`device-screen-canvas screen-${screenRevealState}`} tabIndex={0} aria-label="手机实时屏幕，可点击、滑动和输入"
                    onPointerDown={handleScreenPointerDown} onPointerMove={handleScreenPointerMove} onWheel={handleScreenWheel}
                    onPointerUp={event=>finishScreenPointer(event)} onPointerCancel={event=>finishScreenPointer(event,true)}
                    onFocus={()=>screenKeyboardRef.current?.focus({preventScroll:true})}
                    onAnimationEnd={event=>{if(event.animationName==='device-screen-reveal'){window.clearTimeout(screenRevealTimerRef.current);screenRevealTimerRef.current=0;setScreenRevealState('revealed')}}}
                    onContextMenu={event=>event.preventDefault()}/>
                  <textarea ref={screenKeyboardRef} className="device-screen-keyboard" aria-label="手机键盘输入"
                    autoCapitalize="off" autoCorrect="off" spellCheck={false}
                    onCompositionStart={()=>{screenCompositionRef.current=true}}
                    onCompositionEnd={event=>{screenCompositionRef.current=false;commitScreenText(event.currentTarget)}}
                    onInput={handleScreenTextInput} onKeyDown={handleScreenKeyDown}/>
                  {(screenRevealState==='waiting'||!!screenMirror.error)&&<div className={`device-screen-placeholder${screenMirror.error?' error':''}`}>
                    {screenMirror.error?<Monitor size={28}/>:<RefreshCw size={25} className="spinning"/>}
                    <b>{wdaSignatureUpdating?'正在更新 WDA 签名':wdaSignatureExpired?'WDA 签名已过期':wdaSignatureIssue?'WDA 签名未受信任':screenMirror.error?'实时画面连接失败':'正在连接手机画面'}</b>
                    <span title={screenMirrorMessage}>{!selectedDevice?'连接设备后将自动显示实时画面':screenMirrorMessage}</span>
                    {config.platform==='macos'&&selectedDeviceIsIos&&!wdaSignatureExpired&&!wdaSignatureUpdating&&<button type="button" className="secondary" disabled={iosReconnectBusy||iosModeBusy||monitorBusy||wdaSigningBusy} onClick={()=>void refreshSelectedDevice()}><RefreshCw size={15}/> {iosReconnectBusy?'正在重试…':'重试连接'}</button>}
                  </div>}
                </div>
              </div>
            </section>}
          selector={<>
              {config.platform==='macos'&&selectedDeviceIsIos&&<IosMirrorModeControl
                mode={iosMirrorMode} busy={iosModeBusy||monitorBusy||phoneCaptureBusy||iosReconnectBusy||wdaSigningBusy||wdaSignatureUpdating}
                connected={screenMirror.ready&&screenMirror.backend===iosMirrorBackend(iosMirrorMode)}
                inputReady={!!screenMirror.input_ready} inputError={iosInputError}
                signing={screenMirror.backend==='ios-wda'?screenMirror.signing:undefined}
                signingBusy={wdaSigningBusy||wdaSignatureUpdating} onRenewSigning={()=>void renewWdaSigning()}
                onChange={mode=>void switchIosMirrorMode(mode)} onHome={()=>postScreenControl({action:'home'})} onScreenshot={()=>void takePhoneMirrorShot()}/>}
              {selectedDevice&&!selectedDeviceIsIos&&!config.separate_screen_mode&&<AndroidScreenActions
                connected={deviceReady&&screenMirror.ready&&screenMirror.serial===selectedDeviceSerial&&screenRevealState!=='waiting'}
                captureBusy={phoneCaptureBusy||!!screenshotActionBusy}
                onHome={sendAndroidHome} onScreenshot={()=>void takePhoneMirrorShot()}/>}
<div className="device-selector-bar" data-coast-landmark>
                <div className="device-selector-identity">
                  <span className="device-selector-icon"><Smartphone size={18}/><i className={`device-state-dot ${deviceReady?'online':'offline'}`}/></span>
                  <div>
                    <span>当前设备 · {androidDevices.length ? `${androidDevices.length} 台设备` : !deviceDiscoveryReady?'正在检测':'未检测到设备'}</span>
                    <b>{selectedDevice ? ([selectedDevice.manufacturer,selectedDevice.model].filter(Boolean).join(' ')||selectedDevice.serial) : deviceError?'设备检测异常':!deviceDiscoveryReady?'正在检测设备':'等待设备连接'}</b>
                  </div>
                </div>
                <div ref={deviceSelectRef} className={`device-select${deviceMenuOpen?' open':''}`}>
                  <button type="button" className="device-select-trigger" disabled={deviceLoading||!androidDevices.length||monitorBusy} aria-label="选择设备" aria-haspopup="listbox" aria-expanded={deviceMenuOpen} onClick={()=>setDeviceMenuOpen(open=>!open)}><span>{selectedDevice ? `${selectedDevice.model||selectedDevice.serial} · ${androidDeviceStateLabel[selectedDevice.state] || '设备异常'}` : deviceError?'设备检测异常':!deviceDiscoveryReady?'正在检测设备':'暂无设备'}</span><ChevronDown size={15}/></button>
                  {deviceMenuOpen&&<div className="device-select-menu" role="listbox" aria-label="设备列表">{androidDevices.map(device=><button type="button" role="option" aria-selected={device.serial===selectedDeviceSerial} className={device.serial===selectedDeviceSerial?'selected':''} key={device.serial} onClick={()=>{setDeviceMenuOpen(false);selectedDeviceSerialRef.current=device.serial;setSelectedDeviceSerial(device.serial);void refreshAndroidDevices(true)}}><span><b>{device.model||device.serial}</b><small>{device.serial}</small></span>{device.serial===selectedDeviceSerial?<Check size={15}/>:<i className={device.state==='device'?'online':''}/>}</button>)}</div>}
                </div>
                <button className="icon-btn device-refresh" type="button" title="刷新设备" aria-label="刷新设备" disabled={deviceLoading} onClick={()=>void refreshSelectedDevice()}><RefreshCw size={16} className={deviceLoading?'spinning':''}/></button>
              </div></>}
          packages={<ReleasePackageCard model={releasePackages} selectedDevice={selectedDevice} deviceReady={deviceReady}/>}
          notice={<>{authorizationHint&&<div className="device-alert" role="status"><Smartphone size={17}/><span>{authorizationHint}</span></div>}{deviceReconnectHint&&<div className="device-reconnect-hint" role="status"><RefreshCw size={17}/><span>{deviceReconnectHint}</span></div>}{deviceError&&<div className="device-alert"><Terminal size={17}/><span>{deviceError}</span></div>}
              {!deviceError&&!selectedDevice&&<div className="device-empty" data-coast-landmark><Smartphone size={30}/><b>{deviceDiscoveryReady?'未发现设备':'正在检测设备'}</b><span>{deviceDiscoveryReady?'连接 Android 后自动检测；iPhone 可点击刷新':'正在读取已连接的手机，请稍候'}</span></div>}
            </>}
          monitor={selectedDevice&&<section className={`device-action-panel device-monitor-panel${monitorState.active?' active':''}`} data-coast-landmark>
                <div className="device-action-compact">
                  <div className="device-action-label"><span><Radio size={18}/></span><div className="device-action-copy"><b className="df-feature-title-text">{selectedDeviceIsIos?'日志监听':'手机监听'}</b><small>{monitorState.active?<>常驻抓取 <MonitorElapsed monitor={monitorState} visible={devicePageVisible}/></>:'设备连接后自动开始常驻抓取'}</small></div></div>
                  <button className="primary" type="button" aria-busy={monitorBusy} disabled={monitorBusy} onClick={requestPhoneMonitorSubmission}>{monitorBusy?<><LoaderCircle className="spinning" size={15}/>处理中</>:<><Sparkles size={15}/>AI 一键提单</>}</button>
                </div>
              </section>}
          records={selectedDevice&&<section className="device-operation-panel" aria-label="操作记录" data-coast-landmark>
                <div className="device-operation-heading">
                  <span><HistoryIcon size={15}/><b className="df-feature-title-text">操作记录</b></span>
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
                          <span className="device-operation-latest-head"><span><b>{item.feature}</b><em>最近任务</em><em className={`operation-state ${item.status}`}>{item.statusLabel||deviceOperationStatusLabel(item.status)}</em></span><span className="device-operation-latest-actions"><time>{item.time}</time></span></span>
                          <p>{item.message}</p>
                          {item.url?<button type="button" className="device-operation-link" title={item.url} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}>{item.linkLabel||item.url}<ArrowUpRight size={12}/></button>:item.path&&<small title={item.path}>位置：{item.path}</small>}
                        </div>
                      </div>
                    : <div className={`device-operation-item device-operation-history ${item.status}${hasFeedback?' has-submission-feedback':''}`} key={item.id} aria-label={`${item.feature}，${item.message}，${item.time}`} title={hasFeedback?`${item.message} · 点击查看禅道回显`:item.message} {...feedbackProps}>
                        <i aria-hidden="true"/>
                        <div className="device-operation-history-copy"><b>{item.feature}</b><em>{item.message}</em></div>
                        <span className="device-operation-history-tail"> {item.url&&<button type="button" title={item.linkLabel||item.url} aria-label={item.linkLabel||'打开相关链接'} onClick={event=>{event.stopPropagation();void call('open_url',item.url)}}><ArrowUpRight size={12}/></button>}<time>{item.time}</time></span>
                      </div>
                  }) : <div className="device-operation-empty">操作功能后，结果会显示在这里</div>}
                </div>
              </section>}
        />}

                    {tab==='settings'&&<SettingsView model={{sceneThemeBusy,changeSceneTheme,settingsSection, setSettingsSection, config, separateScreenBusy, changeSeparateScreenMode, changeTheme, updateFontSetting, formatFileSize, activeThemeAccent, themeAccents, saveConfig, rangeProgressStyle, clampPanelPercent, updatePanelPercent, hotkeyField, chooseScreenshotOutputDir, zentaoConfigExpanded, setZentaoConfigExpanded, zentaoConnection, zentaoLoading, zentaoPasswordVisible, setZentaoPasswordVisible, zentaoConfig, zentaoBusy, updateZentaoConfig, zentaoStatus, validateZentaoConfig, saveZentaoConfig, submissionRecordingRadiusOptions, normalizeSubmissionRecordingRadius, submissionEchoBusy, changeSubmissionEcho, aiTemplateBusy, aiPromptTemplates, aiTemplateEditorId, addAiPromptTemplate, selectAiTemplateEditor, aiTemplateDraftName, setAiTemplateDraftName, aiTemplateDraftPrompt, setAiTemplateDraftPrompt, deleteAiPromptTemplate, saveAiPromptTemplate, call, setConfig, showToast, formatEndpointHost, debugVersionDraft, setDebugVersionDraft, saveDebugVersion, disableDebugMode, openEnvironmentDialog, setCacheClearDialog, updateState, runUpdateAction, debugUnlockClicksRef, refreshReleasePackages:releasePackages.refresh}} />}

       </main>
       </div>
       <footer className="app-footer"><span><i className="status-dot"/> 后台服务可用</span>{uiFeatureVisibility.issueFeedback&&<span className="app-footer-meta"><span className="app-footer-feedback"><button type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true">问题反馈</button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span>}</footer>
    </div>}
    {dialogMode==='device-canvas'&&<div className={`app-shell canvas-standalone theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
      <DeviceCanvasView standalone onOpenWindow={()=>{}} onFullscreen={()=>void call('toggle_fullscreen')} onSubmit={openCanvasSubmission} onError={error=>showToast(error,'error')}/>
      {toast&&<div className={`toast ${toastKind==='error'?'error':''}`} role="status">{toast}</div>}
    </div>}
    {!clipboardDialog&&!screenshotDialog&&dialogMode!=='device-canvas'&&<div className={`app-shell dialog-shell theme-${activeTheme}${dialogMode?' dialog-window':''}${dialogMode==='monitor-confirm'||dialogMode==='monitor-report'?' monitor-workflow-window':''}${recordsWindow?' records-workflow-window':''}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
    {(!nativeRecordsAvailable||submissionRecordsWindow)&&<SubmissionRecordsDialog model={{submissionRecordsOpen, submissionHistory, setSubmissionRecordsOpen, submissionRecordsRestoreRef, openSubmissionFeedback, refreshSubmissionTask, submissionRefreshBusy, call, activeTheme, activeThemeAccent, styleVariables, standalone:submissionRecordsWindow, beginDialogDrag, closeRecordsWindow:()=>void closeNativeDialog({action:'closed'}), minimizeRecordsWindow:()=>void call('minimize_webview_dialog',dialogId)}} />}
    <DeviceLogDialogs model={{logRecordsDialog, activeTheme, activeThemeAccent, styleVariables, logRecordsBusy, setLogRecordsDialog, allLogRecordsSelected, selectableLogRecords, toggleAllLogRecords, selectedLogRecordIds, deleteSelectedLogRecords, selectedDevice, selectedDeviceSerial, selectedDeviceIsIos, deviceLogRecords, logRecordsLoading, androidLogApps, submissionTaskByRecordId, toggleLogRecord, noTicketDetail, setNoTicketDetail, call, analyzeDeviceLogRecord, formatElapsed, formatFileSize, openSubmissionDecision, refreshSubmissionTask, submissionRefreshBusy, standalone:deviceLogsWindow, beginDialogDrag, closeRecordsWindow:()=>void closeNativeDialog({action:'closed'}), minimizeRecordsWindow:()=>void call('minimize_webview_dialog',dialogId)}} />
    {submissionDecisionDialog&&<SubmissionDecisionDialog model={{submissionDecisionDialog, submissionDecisionBusy, closeSubmissionDecision, submissionDecisionSteps, setSubmissionDecisionSteps, submissionDecisionExpectedResult, setSubmissionDecisionExpectedResult, submissionDecisionActualResult, setSubmissionDecisionActualResult, submissionDecisionRemark, setSubmissionDecisionRemark, requiresSubmissionConfirmation, submissionDialogBug, confirmSubmissionDecision, call, activeTheme, activeThemeAccent, styleVariables}} />}
    <MonitorDialog model={{dialogMode, monitorDialog, monitorSession, activeTheme, activeThemeAccent, styleVariables, beginDialogDrag, monitorBusy, closeNativeDialog, cancelPhoneMonitorAiReport, monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs, finishPhoneMonitorWithoutBug, confirmPhoneMonitorBug, monitorPreparingReport, monitorAiSupplement, setMonitorAiSupplement, monitorScreenshotPreview, openSupplementalImagePreview, monitorPreviewSegment, monitorPreviewMounted, monitorPreviewRef, monitorFrames, monitorPreviewState, monitorTemplateSelectRef, monitorTemplateMenuOpen, setMonitorTemplateMenuOpen, monitorAiTemplate, aiPromptTemplates, setMonitorAiTemplateId, setMonitorSystemPromptDraft, monitorRestoredSystemPromptRef, rememberLastAiTemplate, aiTemplateBusy, monitorSystemPromptDraft, saveMonitorSystemPrompt, pasteMonitorSupplementalImages, monitorExpectedImages, monitorImagePasting, chooseMonitorSupplementalImages, monitorSupplementalImages, setMonitorSupplementalImages, monitorActualImages, monitorIncludeDefectFrame, setMonitorIncludeDefectFrame, monitorActualImageCount, monitorActualImagesMissing, currentMonitorDefectFrame, formatPreciseElapsed, openMonitorFrameInViewer, monitorTimelineMax, monitorDefectSecond, rangeProgressStyle, beginMonitorTimelineInteraction, setMonitorTimelinePosition, updateMonitorTimelinePreview, monitorTimelineInteractingRef, monitorAnalysisRecordId, submitPhoneMonitorAiAnalysis}} />
    <SystemDialogs model={{platform:config.platform, cacheClearDialog, cacheClearBusy, setCacheClearDialog, clearDeviceCache, clipboardClearDialog, clipboardClearBusy, setClipboardClearDialog, clearClipboardHistory, environmentDialog, activeTheme, activeThemeAccent, styleVariables, setEnvironmentDialog, environmentStatus, environmentLoading, environmentInstallBusy, installEnvironmentTool, refreshEnvironmentStatus, updateDialog, updateState, formatFileSize, updateDialogBusy, setUpdateDialog, confirmUpdateDownload, deferPreparedUpdate, applyPreparedUpdate}} />
    {submissionNotice&&<div className="submission-front-notice" role="alert" aria-live="assertive">
      <CircleAlert size={18}/><div><b>提单失败</b><span>{submissionNotice}</span></div><button type="button" title="关闭提示" aria-label="关闭提单失败提示" onClick={()=>setSubmissionNotice('')}><X size={15}/></button>
    </div>}
    {toast&&<div className={`toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    <footer className="app-footer"><span><i className="status-dot"/> 后台服务可用</span>{uiFeatureVisibility.issueFeedback&&<span className="app-footer-meta"><span className="app-footer-feedback"><button type="button" className="app-footer-feedback-trigger" aria-label="问题反馈联系人" aria-haspopup="true"><span>问题反馈</span><svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M371.2 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM512 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM652.8 454.4m-51.2 0a0.8 0.8 0 1 0 102.4 0 0.8 0.8 0 1 0-102.4 0ZM377.6 896c-6.4 0-6.4 0-12.8 0-12.8-6.4-19.2-19.2-19.2-32V736C211.2 684.8 128 569.6 128 448c0-179.2 172.8-320 384-320s384 140.8 384 320c0 172.8-166.4 313.6-371.2 320l-128 121.6C390.4 896 384 896 377.6 896ZM512 192C332.8 192 192 307.2 192 448c0 102.4 76.8 192 192 236.8 12.8 6.4 19.2 19.2 19.2 32v76.8l83.2-76.8C492.8 704 505.6 704 512 704c179.2 0 320-115.2 320-256S691.2 192 512 192Z"/></svg></button><span className="app-footer-feedback-popover" role="menu" aria-label="问题反馈联系人"><span className="app-footer-feedback-title">反馈人员</span><button type="button" role="menuitem" title="在钉钉中联系蒋芊" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj')}>蒋芊</button><button type="button" role="menuitem" title="在钉钉中联系陈仕奇" onClick={()=>void call('open_dingtalk_contact','dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9')}>陈仕奇</button></span></span></span>}</footer>
    </div>}
  </ThemePackageProvider>
}

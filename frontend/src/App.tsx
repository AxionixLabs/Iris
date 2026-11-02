import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Search, Clipboard, Camera, Copy, ClipboardCopy, Trash2, Eraser, Save, Image as ImageIcon, PencilLine, Square, Type, Check, Command, Moon, Sun, Scan, RotateCcw, X, Minus, History as HistoryIcon, ChevronLeft, ChevronRight, ChevronDown, ArrowUpRight, FolderOpen, Smartphone, RefreshCw, Terminal, Video, CircleStop, Monitor, HardDrive, Usb, Settings2, Radio, Bug, Archive, Globe2, Eye, EyeOff, ShieldCheck, LoaderCircle, PackageSearch, FileText, CornerUpLeft } from 'lucide-react'

declare global {
  interface Window {
    pywebview?: { api: any }
    chrome?: { webview?: {
      postMessage: (message: unknown) => void
      addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void
      removeEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void
    } }
    openScreenshot?: (url?: string, path?: string) => void
    openClipboard?: () => void
    focusSearch?: () => void
    restoreMain?: () => void
  }
}
type Clip = { id: string; type?: 'text'|'image'; text: string; time: string; image_data?: string; width?: number; height?: number }
type Point = { x: number; y: number }
type Selection = { x: number; y: number; w: number; h: number }
type Annotation = { type: 'pen'|'arrow'|'rect'|'text'; x: number; y: number; w: number; h: number; color: string; width?: number; fontSize?: number; text?: string; points?: Point[] }
type ScreenshotHistoryItem = { id: string; time: string; width: number; height: number; copied?: boolean; saved?: boolean; original_preview_data?: string; annotated_preview_data?: string }
type AndroidDevice = { serial: string; state: string; manufacturer: string; brand: string; model: string; product: string; android_version: string; sdk: string; resolution: string; battery: string; storage: string; connection: string }
type AndroidLogApp = { name: string; package: string }
type DeviceTask = { active: boolean; device: string; path: string; started_at: string; running?: boolean; awaiting_save?: boolean; backend?: string; target_package?: string }
type MonitorPreviewSegment = { url: string; start_second: number; duration_seconds: number }
type MonitorTask = { active: boolean; pending: boolean; device: string; device_name: string; path: string; session_path: string; session_id: string; started_at: string; duration_seconds: number; segment_seconds: number; segment_count: number; video_error?: string; preview_segments?: MonitorPreviewSegment[] }
type DeviceToolState = { adb_available: boolean; output_dir: string; log: DeviceTask; recording: DeviceTask; monitor: MonitorTask }
type DeviceOperation = { id: string; feature: string; message: string; time: string; path?: string; status: 'success'|'error'|'info' }
type DeviceLogRecord = { id: string; kind: 'monitor'|'log'; device: string; device_name: string; application: string; path: string; started_at: string; ended_at: string; duration_seconds: number; size_bytes: number; has_video: boolean; active: boolean }
type ScreenMirrorState = { ok: boolean; active: boolean; ready: boolean; serial: string; backend: string; error: string; width?: number; height?: number; codec?: string }
type ScreenRenderFrame = { x: number; y: number; width: number; height: number; sourceWidth: number; sourceHeight: number }
type ZentaoConnection = { visible: boolean; status: 'online'|'expired'|'reconnecting'; username: string; message: string }
type ZentaoProduct = { id: string; name: string; status?: string }
type ZentaoUser = { account: string; name: string; role?: string }
type ZentaoBugType = 'codeerror'|'config'|'install'|'security'|'performance'|'standard'|'automation'|'designdefect'|'others'
type EditorInteraction = { kind: 'select'|'move'|'resize'|'draw'; origin: Point; selection: Selection|null; handle?: string }
type HotkeyFieldKey = 'hotkey'|'screenshot_hotkey'|'clipboard_hotkey'
type PywebviewApi = Record<string, (...args: any[]) => Promise<any>>
const zentaoBugTypes: {value:ZentaoBugType; label:string}[] = [
  {value:'codeerror',label:'代码错误'},
  {value:'config',label:'配置相关'},
  {value:'install',label:'安装部署'},
  {value:'security',label:'安全相关'},
  {value:'performance',label:'性能问题'},
  {value:'standard',label:'标准规范'},
  {value:'automation',label:'测试脚本'},
  {value:'designdefect',label:'设计缺陷'},
  {value:'others',label:'其他'},
]
const clampPanelPercent = (value: unknown) => {
  const numeric = Number(value)
  return Math.max(60, Math.min(100, Number.isFinite(numeric) ? numeric : 100))
}
const formatElapsed = (value:number) => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const tail = seconds % 60
  return hours > 0
    ? `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}`
    : `${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}`
}
const formatPreciseElapsed = (value:number) => {
  const tenths = Math.max(0, Math.round((Number(value) || 0) * 10))
  const seconds = Math.floor(tenths / 10)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const tail = seconds % 60
  const fraction = tenths % 10
  return hours > 0
    ? `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}.${fraction}`
    : `${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}.${fraction}`
}
const formatZentaoSyncTime = (value:string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', {hour12:false})
}
const formatFileSize = (value:number) => {
  const bytes = Math.max(0,Number(value)||0)
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024*1024) return `${(bytes/1024).toFixed(bytes<10*1024?1:0)} KB`
  return `${(bytes/1024/1024).toFixed(1)} MB`
}
const decodeBase64 = (value:string) => {
  const decoded = window.atob(value)
  const bytes = new Uint8Array(decoded.length)
  for (let index=0;index<decoded.length;index+=1) bytes[index] = decoded.charCodeAt(index)
  return bytes
}
const joinBytes = (prefix:Uint8Array, value:Uint8Array) => {
  const result = new Uint8Array(prefix.length + value.length)
  result.set(prefix)
  result.set(value, prefix.length)
  return result
}
const api = (): PywebviewApi | undefined => window.pywebview?.api
const hasApiMethod = (candidate: PywebviewApi | null | undefined, name: string): candidate is PywebviewApi =>
  !!candidate && typeof candidate[name] === 'function'
const waitForApi = (timeoutMs = 3000): Promise<PywebviewApi | null> => new Promise(resolve => {
  if (!window.pywebview) {
    resolve(null)
    return
  }
  const started = Date.now()
  let timer = 0
  let settled = false
  const finish = () => {
    if (settled) return
    const candidate = api()
    if (hasApiMethod(candidate, 'get_config')) {
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('pywebviewready', finish)
      resolve(candidate)
      return
    }
    if (Date.now() - started >= timeoutMs) {
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('pywebviewready', finish)
      resolve(null)
      return
    }
    timer = window.setTimeout(finish, 25)
  }
  window.addEventListener('pywebviewready', finish, { once: false })
  finish()
})
export default function App() {
  const [tab, setTab] = useState<'clipboard'|'screenshot'|'settings'|'device'>('settings')
  const previousMainTabRef = useRef<'settings'|'device'>('settings')
  const [settingsSection, setSettingsSection] = useState<'appearance'|'font'|'hotkeys'|'screenshot'|'zentao'|'system'>('appearance')
  const [clipboardPopup, setClipboardPopup] = useState(false)
  const [hotkeyEditing, setHotkeyEditing] = useState<HotkeyFieldKey|null>(null)
  const [hotkeyDraft, setHotkeyDraft] = useState('')
  const hotkeyOriginalRef = useRef('')
  const [clips, setClips] = useState<Clip[]>([])
  const [clipQuery, setClipQuery] = useState('')
  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([])
  const [selectedDeviceSerial, setSelectedDeviceSerial] = useState('')
  const [selectedLogPackage, setSelectedLogPackage] = useState('')
  const [logAppsLoading, setLogAppsLoading] = useState(false)
  const [logAppMenuOpen, setLogAppMenuOpen] = useState(false)
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [deviceLoading, setDeviceLoading] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [deviceToolState, setDeviceToolState] = useState<DeviceToolState>({adb_available:false,output_dir:'',log:{active:false,device:'',path:'',started_at:''},recording:{active:false,device:'',path:'',started_at:'',running:false,awaiting_save:false},monitor:{active:false,pending:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}})
  const [deviceOperations, setDeviceOperations] = useState<DeviceOperation[]>([])
  const [deviceLogRecords, setDeviceLogRecords] = useState<DeviceLogRecord[]>([])
  const [selectedLogRecordIds, setSelectedLogRecordIds] = useState<string[]>([])
  const [logRecordsLoading, setLogRecordsLoading] = useState(false)
  const [logRecordsBusy, setLogRecordsBusy] = useState<'delete'|'prepare'|null>(null)
  const [logRecordsDialog, setLogRecordsDialog] = useState(false)
  const [monitorDialog, setMonitorDialog] = useState<'confirm'|'report'|null>(null)
  const [monitorSession, setMonitorSession] = useState<MonitorTask|null>(null)
  const [monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs] = useState(false)
  const [monitorUploadVideo, setMonitorUploadVideo] = useState(true)
  const [monitorDefectSecond, setMonitorDefectSecond] = useState(0)
  const [monitorRadius, setMonitorRadius] = useState<5|10|15|30>(15)
  const [monitorBugPackage, setMonitorBugPackage] = useState('')
  const [monitorBugType, setMonitorBugType] = useState<ZentaoBugType>('codeerror')
  const [monitorZentaoProducts, setMonitorZentaoProducts] = useState<ZentaoProduct[]>([])
  const [monitorZentaoProduct, setMonitorZentaoProduct] = useState('')
  const [monitorZentaoUsers, setMonitorZentaoUsers] = useState<ZentaoUser[]>([])
  const [monitorZentaoAssignee, setMonitorZentaoAssignee] = useState('')
  const [monitorAssigneeQuery, setMonitorAssigneeQuery] = useState('')
  const [monitorAssigneeOpen, setMonitorAssigneeOpen] = useState(false)
  const [monitorZentaoBusy, setMonitorZentaoBusy] = useState<'products'|null>(null)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [monitorAnalysisRecordId, setMonitorAnalysisRecordId] = useState('')
  const [monitorRecordApplication, setMonitorRecordApplication] = useState('')
  const [monitorPreviewState, setMonitorPreviewState] = useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [monitorPreviewWidth, setMonitorPreviewWidth] = useState(320)
  const [deviceTaskBusy, setDeviceTaskBusy] = useState<'log'|'recording'|null>(null)
  const [screenMirror, setScreenMirror] = useState<ScreenMirrorState>({ok:true,active:false,ready:false,serial:'',backend:'scrcpy-stream',error:''})
  const [config, setConfig] = useState({ hotkey: 'ctrl+shift+space', screenshot_hotkey: 'ctrl+`', clipboard_hotkey: 'ctrl+shift+v', startup_enabled: false, clipboard_history_limit: 100, clipboard_history_width: 100, screenshot_history_height: 100, window_opacity: 1, theme: 'dark', screenshot_output_dir: '', android_log_apps: [] as AndroidLogApp[], font_app_title_size: 14, font_app_title_bold: true, font_feature_title_size: 25, font_feature_title_bold: true, font_feature_body_size: 12, font_feature_body_bold: false, font_description_size: 10, font_description_bold: false })
  const [zentaoConfig, setZentaoConfig] = useState({address:'', username:'', password:''})
  const [zentaoPasswordVisible, setZentaoPasswordVisible] = useState(false)
  const [zentaoLoading, setZentaoLoading] = useState(false)
  const [zentaoBusy, setZentaoBusy] = useState<'validate'|'save'|null>(null)
  const [zentaoSyncBusy, setZentaoSyncBusy] = useState(false)
  const [zentaoStatus, setZentaoStatus] = useState<{kind:'success'|'error'; message:string}|null>(null)
  const [zentaoCatalogInfo, setZentaoCatalogInfo] = useState({syncedAt:'', stale:true})
  const [zentaoConnection, setZentaoConnection] = useState<ZentaoConnection>({visible:false,status:'expired',username:'',message:''})
  const [toast, setToast] = useState('')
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
  const [textInput, setTextInput] = useState('')
  const [textEditorPoint, setTextEditorPoint] = useState<Point|null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement|null>(null)
  const imageSourceRef = useRef('')
  const interactionRef = useRef<EditorInteraction|null>(null)
  const screenshotActiveRef = useRef(false)
  const screenshotClosingRef = useRef(false)
  const clipSearchRef = useRef<HTMLInputElement>(null)
  const clipGridRef = useRef<HTMLDivElement>(null)
  const textEditorRef = useRef<HTMLTextAreaElement>(null)
  const screenCanvasRef = useRef<HTMLCanvasElement>(null)
  const screenKeyboardRef = useRef<HTMLTextAreaElement>(null)
  const screenDecoderRef = useRef<any>(null)
  const screenDecoderCodecRef = useRef('')
  const screenConfigRef = useRef<Uint8Array|null>(null)
  const screenNeedsKeyFrameRef = useRef(true)
  const screenSerialRef = useRef('')
  const screenRenderFrameRef = useRef<ScreenRenderFrame|null>(null)
  const screenPointerIdsRef = useRef(new Set<number>())
  const monitorPreviewRef = useRef<HTMLVideoElement>(null)
  const monitorPreviewTargetRef = useRef(0)
  const monitorPreviewSeekFrameRef = useRef(0)
  const deviceSelectRef = useRef<HTMLDivElement>(null)
  const logAppSelectRef = useRef<HTMLDivElement>(null)
  const monitorAssigneeRef = useRef<HTMLDivElement>(null)
  const logAppsRequestRef = useRef(0)
  const zentaoSessionRequestRef = useRef(0)
  const zentaoCatalogRequestRef = useRef(0)
  const textInputRef = useRef('')
  const annotationColors = ['#ef4444','#f97316','#eab308','#22c55e','#06b6d4','#3b82f6','#8b5cf6']
  const showToast = (s:string) => { setToast(s); window.setTimeout(()=>setToast(''), 2200) }
  const refreshZentaoSession = async (providedApi?: PywebviewApi) => {
    const requestId = ++zentaoSessionRequestRef.current
    const nativeApi = providedApi || await waitForApi(3000)
    if (!nativeApi || !hasApiMethod(nativeApi, 'check_zentao_session') ||
      !hasApiMethod(nativeApi, 'reconnect_zentao_session')) return
    let checked:any
    try { checked = await nativeApi.check_zentao_session() } catch { return }
    if (requestId !== zentaoSessionRequestRef.current || !checked) return
    if (!checked.configured || checked.status === 'unconfigured') {
      setZentaoConnection({visible:false,status:'expired',username:'',message:String(checked.message || '')})
      return
    }
    const checkedName = String(checked.display_name || checked.username || '')
    if (checked.status === 'online') {
      setZentaoConnection({visible:true,status:'online',username:checkedName,message:String(checked.message || '')})
      return
    }
    setZentaoConnection({visible:true,status:'expired',username:checkedName,message:String(checked.message || 'Token 已过期')})
    await new Promise(resolve => window.setTimeout(resolve, 500))
    if (requestId !== zentaoSessionRequestRef.current) return
    setZentaoConnection({visible:true,status:'reconnecting',username:checkedName,message:'正在重新登录禅道'})
    let reconnected:any
    try { reconnected = await nativeApi.reconnect_zentao_session() } catch {
      reconnected = {configured:true,status:'expired',username:checkedName,message:'禅道重新登录失败'}
    }
    if (requestId !== zentaoSessionRequestRef.current) return
    const nextName = String(reconnected?.display_name || reconnected?.username || checkedName)
    setZentaoConnection({
      visible: reconnected?.configured !== false,
      status: reconnected?.status === 'online' ? 'online' : 'expired',
      username: nextName,
      message: String(reconnected?.message || (reconnected?.status === 'online' ? '禅道已连接' : '禅道登录已过期')),
    })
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
    if (!deviceMenuOpen && !logAppMenuOpen && !monitorAssigneeOpen) return
    const closeMenu = (event:PointerEvent) => {
      if (!deviceSelectRef.current?.contains(event.target as Node)) setDeviceMenuOpen(false)
      if (!logAppSelectRef.current?.contains(event.target as Node)) setLogAppMenuOpen(false)
      if (!monitorAssigneeRef.current?.contains(event.target as Node)) setMonitorAssigneeOpen(false)
    }
    document.addEventListener('pointerdown', closeMenu)
    return () => document.removeEventListener('pointerdown', closeMenu)
  }, [deviceMenuOpen, logAppMenuOpen, monitorAssigneeOpen])
  useEffect(() => {
    if (deviceToolState.log.active || logAppsLoading) setLogAppMenuOpen(false)
  }, [deviceToolState.log.active, logAppsLoading])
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
    window.chrome?.webview?.postMessage({kind:'app-view', view:tab})
    if (tab === 'settings' || tab === 'device') previousMainTabRef.current = tab
  }, [tab])
  useEffect(() => {
    window.focusSearch = () => {
      setClipboardPopup(false)
      setTab('settings')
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
        setAnnotations([])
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
      setTab('clipboard')
      void refreshClips()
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
        if (active && nextConfig) setConfig(nextConfig)
      } catch {}
      try {
        const history = await a.get_clipboard_history('')
        if (active && history) setClips(history)
      } catch {}
      if (active) {
        await refreshZentaoSession(a)
        try {
          const catalog = await a.get_zentao_catalog()
          if (active && (!catalog?.ok || catalog?.stale)) await a.sync_zentao_catalog()
        } catch {}
      }
    }
    loadInitialData()
    return () => {
      active = false
    }
  }, [])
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
  const activeLogPackage = deviceToolState.log.target_package || ''
  const displayedLogPackage = deviceToolState.log.active ? activeLogPackage : selectedLogPackage
  const displayedLogAppName = displayedLogPackage
    ? androidLogApps.find(item => item.package === displayedLogPackage)?.name || displayedLogPackage
    : '全部'
  const monitorAnalysisApps = useMemo<AndroidLogApp[]>(() => {
    if (!monitorRecordApplication || monitorRecordApplication === 'all' ||
      androidLogApps.some(item => item.package === monitorRecordApplication)) return androidLogApps
    return [{name:monitorRecordApplication,package:monitorRecordApplication},...androidLogApps]
  },[androidLogApps,monitorRecordApplication])
  const selectableLogRecords = deviceLogRecords.filter(item=>!item.active)
  const allLogRecordsSelected = selectableLogRecords.length > 0 &&
    selectableLogRecords.every(item=>selectedLogRecordIds.includes(item.id))
  const filteredMonitorZentaoUsers = useMemo(() => {
    const query = monitorAssigneeQuery.trim().toLocaleLowerCase('zh-CN')
    const selected = monitorZentaoUsers.find(user => user.account === monitorZentaoAssignee)
    if (!query || selected?.name.toLocaleLowerCase('zh-CN') === query) return monitorZentaoUsers
    return monitorZentaoUsers.filter(user =>
      `${user.name} ${user.account} ${user.role || ''}`.toLocaleLowerCase('zh-CN').includes(query))
  }, [monitorZentaoUsers, monitorZentaoAssignee, monitorAssigneeQuery])
  const monitorState = deviceToolState.monitor || {active:false,pending:false,device:'',device_name:'',path:'',session_path:'',session_id:'',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}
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
  const monitorPreviewOffset = monitorPreviewSegment
    ? Math.max(0, Math.min(Math.max(0, monitorPreviewSegment.duration_seconds - .05), monitorDefectSecond - monitorPreviewSegment.start_second))
    : 0
  const updateMonitorPreviewWidth = (video: HTMLVideoElement) => {
    if (!video.videoWidth || !video.videoHeight) return
    const stageHeight = video.parentElement?.clientHeight || video.clientHeight || 600
    const naturalWidth = stageHeight * video.videoWidth / video.videoHeight
    setMonitorPreviewWidth(Math.round(Math.max(260, Math.min(520, naturalWidth))))
  }
  const queueMonitorPreviewSeek = (video: HTMLVideoElement) => {
    window.cancelAnimationFrame(monitorPreviewSeekFrameRef.current)
    monitorPreviewSeekFrameRef.current = window.requestAnimationFrame(() => {
      monitorPreviewSeekFrameRef.current = 0
      if (video !== monitorPreviewRef.current || video.readyState < 1 || video.seeking) return
      const duration = Number.isFinite(video.duration) ? video.duration : Number.POSITIVE_INFINITY
      const target = Math.max(0, Math.min(Math.max(0, duration - .05), monitorPreviewTargetRef.current))
      video.pause()
      if (Math.abs(video.currentTime - target) < .015) {
        setMonitorPreviewState('ready')
        return
      }
      try { video.currentTime = target } catch { setMonitorPreviewState('error') }
    })
  }
  const handleMonitorPreviewSeeked = (video: HTMLVideoElement) => {
    if (video !== monitorPreviewRef.current) return
    setMonitorPreviewState('ready')
    // While the decoder was seeking, the slider may have moved again. Decode the
    // newest requested frame next instead of repeatedly cancelling active seeks.
    queueMonitorPreviewSeek(video)
  }
  useEffect(() => {
    if (monitorDialog !== 'report' || !monitorPreviewSegment) {
      window.cancelAnimationFrame(monitorPreviewSeekFrameRef.current)
      monitorPreviewSeekFrameRef.current = 0
      setMonitorPreviewState('idle')
      return
    }
    const video = monitorPreviewRef.current
    if (!video) return
    monitorPreviewTargetRef.current = monitorPreviewOffset
    if (video.readyState >= 1 && !video.seeking) queueMonitorPreviewSeek(video)
    return () => window.cancelAnimationFrame(monitorPreviewSeekFrameRef.current)
  }, [monitorDialog, monitorPreviewSegment, monitorPreviewOffset])
  const call = async (name:string,...args:any[]) => {
    const a = await waitForApi(1200)
    if (!hasApiMethod(a, name)) { showToast('请在 Windows 桌面应用中运行此功能'); return null }
    try { return await a[name](...args) } catch(e) { showToast(String(e)); return null }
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
    const catalog = await call('get_zentao_catalog')
    if (catalog) setZentaoCatalogInfo({syncedAt:String(catalog.synced_at || ''),stale:catalog.stale !== false})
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
  const syncZentaoCatalog = async (silent=false) => {
    setZentaoSyncBusy(true)
    if (!silent) setZentaoStatus(null)
    const result = await call('sync_zentao_catalog')
    setZentaoSyncBusy(false)
    if (!result) {
      if (!silent) setZentaoStatus({kind:'error',message:'禅道数据同步请求未完成'})
      return null
    }
    if (result.ok) {
      setZentaoCatalogInfo({syncedAt:String(result.synced_at || ''),stale:false})
      if (!silent) setZentaoStatus({kind:'success',message:String(result.message || '禅道数据同步完成')})
    } else if (!silent) {
      setZentaoStatus({kind:'error',message:String(result.message || '禅道数据同步失败')})
    }
    return result
  }
  const manualSyncZentaoCatalog = async () => {
    await refreshZentaoSession()
    await syncZentaoCatalog(false)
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
      const synced = await syncZentaoCatalog(true)
      setZentaoStatus({
        kind:synced?.ok?'success':'error',
        message:String(synced?.message || (synced?.ok?'禅道配置已保存并完成数据同步':'禅道配置已保存，但数据同步失败')),
      })
    }
  }
  useEffect(() => {
    if (tab === 'settings' && settingsSection === 'zentao') void loadZentaoConfig()
  }, [tab, settingsSection])
  const refreshClips = async (q='') => { const r=await call('get_clipboard_history',q); if(r) setClips(r) }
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
    if (!selectedDeviceSerial) return
    setLogRecordsDialog(true)
    await refreshDeviceLogRecords(selectedDeviceSerial)
  }
  const refreshAndroidDevices = async (silent=false) => {
    setDeviceLoading(true)
    const result = await call('get_android_devices')
    setDeviceLoading(false)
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
    setSelectedDeviceSerial(current => {
      if (nextDevices.some(device => device.serial === current)) return current
      return nextDevices.find(device => device.state === 'device')?.serial || nextDevices[0]?.serial || ''
    })
  }
  const refreshAndroidLogApps = async (serial:string) => {
    const requestId = ++logAppsRequestRef.current
    setLogAppsLoading(true)
    const result = await call('get_android_log_apps', serial)
    if (requestId !== logAppsRequestRef.current) return
    setLogAppsLoading(false)
    if (!result?.ok || !Array.isArray(result.apps)) {
      setConfig(current => ({...current, android_log_apps:[]}))
      setSelectedLogPackage('')
      if (result?.message) showToast(result.message)
      return
    }
    const applications = result.apps as AndroidLogApp[]
    setConfig(current => ({...current, android_log_apps:applications}))
    setSelectedLogPackage(current => applications.some(app => app.package === current) ? current : '')
  }
  useEffect(() => {
    if (tab !== 'device') return
    void refreshAndroidDevices(true)
    void refreshDeviceToolState()
    const timer = window.setInterval(() => void refreshDeviceToolState(), 1200)
    return () => window.clearInterval(timer)
  }, [tab])
  useEffect(() => {
    if (tab !== 'device') return
    if (!selectedDeviceSerial || !deviceReady) {
      logAppsRequestRef.current += 1
      setLogAppsLoading(false)
      setConfig(current => ({...current, android_log_apps:[]}))
      setSelectedLogPackage('')
      return
    }
    void refreshAndroidLogApps(selectedDeviceSerial)
  }, [tab, selectedDeviceSerial, deviceReady])
  useEffect(() => {
    if (tab !== 'device') return
    void refreshDeviceLogRecords(selectedDeviceSerial)
  },[tab,selectedDeviceSerial])
  const closeScreenDecoder = () => {
    const decoder = screenDecoderRef.current
    screenDecoderRef.current = null
    screenDecoderCodecRef.current = ''
    screenConfigRef.current = null
    screenNeedsKeyFrameRef.current = true
    screenRenderFrameRef.current = null
    screenPointerIdsRef.current.clear()
    try { if (decoder && decoder.state !== 'closed') decoder.close() } catch {}
    const canvas = screenCanvasRef.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.clearRect(0,0,canvas.width,canvas.height)
  }
  const drawScreenFrame = (frame:any, serial:string) => {
    try {
      if (screenSerialRef.current !== serial) return
      const canvas = screenCanvasRef.current
      if (!canvas) return
      const cssWidth = Math.max(1,canvas.clientWidth)
      const cssHeight = Math.max(1,canvas.clientHeight)
      const pixelRatio = Math.max(1,window.devicePixelRatio || 1)
      const backingWidth = Math.round(cssWidth * pixelRatio)
      const backingHeight = Math.round(cssHeight * pixelRatio)
      if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
        canvas.width = backingWidth
        canvas.height = backingHeight
      }
      const sourceWidth = Number(frame.displayWidth || frame.codedWidth || screenMirror.width || 1)
      const sourceHeight = Number(frame.displayHeight || frame.codedHeight || screenMirror.height || 1)
      const scale = Math.min(cssWidth/sourceWidth,cssHeight/sourceHeight)
      const width = sourceWidth * scale
      const height = sourceHeight * scale
      const x = (cssWidth-width)/2
      const y = (cssHeight-height)/2
      const context = canvas.getContext('2d',{alpha:true,desynchronized:true})
      if (!context) return
      context.setTransform(pixelRatio,0,0,pixelRatio,0,0)
      context.clearRect(0,0,cssWidth,cssHeight)
      context.drawImage(frame,x,y,width,height)
      screenRenderFrameRef.current = {x,y,width,height,sourceWidth,sourceHeight}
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
        if (!decoder || decoder.state === 'closed' || screenDecoderCodecRef.current !== decoderKey) {
          decoder = createScreenDecoder(codec,width,height,screenSerialRef.current)
        }
        if (decoder.decodeQueueSize > 10) {
          decoder.reset()
          screenNeedsKeyFrameRef.current = true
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
  },[selectedDeviceSerial])
  useEffect(() => {
    const enabled = tab === 'device' && !!selectedDeviceSerial && deviceReady
    let cancelled = false
    if (!enabled) {
      setScreenMirror({ok:true,active:false,ready:false,serial:selectedDeviceSerial,backend:'scrcpy-stream',error:''})
      return
    }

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
      setScreenMirror({ok:true,active:true,ready:false,serial:selectedDeviceSerial,backend:'scrcpy-stream',error:''})
      try {
        updateState(await nativeApi.start_android_screen_mirror(selectedDeviceSerial))
      } catch (error) {
        updateState({ok:false,active:false,ready:false,error:String(error)})
      }
    }
    void start()
    return () => {
      cancelled = true
      const nativeApi = api()
      if (hasApiMethod(nativeApi, 'stop_android_screen_mirror')) void nativeApi.stop_android_screen_mirror(selectedDeviceSerial)
    }
  }, [tab, selectedDeviceSerial, deviceReady])
  const postScreenControl = (message:Record<string,unknown>) => {
    window.chrome?.webview?.postMessage({kind:'device-screen-control',...message})
  }
  const screenPointFromEvent = (event:React.PointerEvent<HTMLCanvasElement>, clampToFrame:boolean) => {
    const frame = screenRenderFrameRef.current
    const canvas = screenCanvasRef.current
    if (!frame || !canvas || frame.width <= 0 || frame.height <= 0) return null
    const bounds = canvas.getBoundingClientRect()
    let localX = event.clientX-bounds.left
    let localY = event.clientY-bounds.top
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
  const startDeviceLog = async () => {
    setDeviceTaskBusy('log')
    try {
      const result = await call('start_android_log', selectedDeviceSerial, selectedLogPackage)
      showToast(result?.message || '日志任务启动失败')
      addDeviceOperation('日志抓取', result?.ok ? `已开始抓取${displayedLogAppName === '全部' ? '全部日志' : displayedLogAppName}` : (result?.message || '启动失败'), result?.ok ? 'info' : 'error')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
    } finally { setDeviceTaskBusy(null) }
  }
  const stopDeviceLog = async () => {
    setDeviceTaskBusy('log')
    try {
      const result = await call('stop_android_log')
      showToast(result?.message || '日志任务停止失败')
      addDeviceOperation('日志抓取', result?.ok ? '日志抓取完成' : (result?.message || '保存失败'), result?.ok ? 'success' : 'error', result?.ok ? String(result.path || '') : '')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
    } finally { setDeviceTaskBusy(null) }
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
  const startPhoneMonitor = async () => {
    if (!selectedDevice) return
    setMonitorBusy(true)
    try {
      const result = await call(
        'start_android_monitor',
        selectedDevice.serial,
        [selectedDevice.manufacturer, selectedDevice.model].filter(Boolean).join(' ') || selectedDevice.product || selectedDevice.serial,
        androidLogApps.map(item => item.package),
      )
      showToast(result?.message || '手机监听启动失败')
      addDeviceOperation('手机监听', result?.ok ? '已开始监听' : (result?.message || '启动失败'), result?.ok ? 'info' : 'error')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
    } finally { setMonitorBusy(false) }
  }
  const stopPhoneMonitor = async () => {
    setMonitorBusy(true)
    try {
      const result = await call('stop_android_monitor')
      if (!result?.ok) {
        showToast(result?.message || '手机监听停止失败')
        addDeviceOperation('手机监听', result?.message || '停止失败', 'error')
        return
      }
      const snapshot = result as MonitorTask
      addDeviceOperation('手机监听', '监听已停止，等待确认结果', 'success', snapshot.session_path || snapshot.path || '')
      const duration = Math.max(0, Number(snapshot.duration_seconds) || 0)
      setMonitorSession(snapshot)
      setMonitorAnalysisRecordId('')
      setMonitorRecordApplication('')
      setMonitorDefectSecond(duration)
      setMonitorRadius(15)
      setMonitorBugPackage(androidLogApps.some(item => item.package === selectedLogPackage) ? selectedLogPackage : '')
      setMonitorBugType('codeerror')
      setMonitorDeleteUnusedLogs(false)
      setMonitorUploadVideo(true)
      setMonitorZentaoProducts([])
      setMonitorZentaoProduct('')
      setMonitorZentaoUsers([])
      setMonitorZentaoAssignee('')
      setMonitorAssigneeQuery('')
      setMonitorAssigneeOpen(false)
      setMonitorDialog('confirm')
      await refreshDeviceToolState()
      await refreshDeviceLogRecords()
    } finally { setMonitorBusy(false) }
  }
  const loadMonitorZentaoProducts = async () => {
    const requestId = ++zentaoCatalogRequestRef.current
    setMonitorZentaoBusy('products')
    const result = await call('get_zentao_catalog')
    if (requestId !== zentaoCatalogRequestRef.current) return
    setMonitorZentaoBusy(null)
    if (!result?.ok) {
      setMonitorZentaoProducts([])
      setMonitorZentaoUsers([])
      showToast(result?.message || '尚未同步禅道数据，请先到设置中同步')
      return
    }
    const products = (Array.isArray(result.products) ? result.products : []).flatMap((item:any) => {
      const id = String(item?.id || '').trim()
      const name = String(item?.name || '').trim()
      return id && name ? [{id,name,status:String(item?.status || '')}] : []
    })
    const users = (Array.isArray(result.users) ? result.users : []).flatMap((item:any) => {
      const account = String(item?.account || '').trim()
      const name = String(item?.name || account).trim()
      return account ? [{account,name,role:String(item?.role || '')}] : []
    })
    setMonitorZentaoProducts(products)
    setMonitorZentaoUsers(users)
    if (!products.length) showToast('禅道缓存中没有可用产品')
  }
  const openMonitorReport = () => {
    setMonitorDialog('report')
    setMonitorZentaoProduct('')
    setMonitorZentaoUsers([])
    setMonitorZentaoAssignee('')
    setMonitorAssigneeQuery('')
    setMonitorAssigneeOpen(false)
    setMonitorBugType('codeerror')
    setMonitorUploadVideo(true)
    void loadMonitorZentaoProducts()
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
    const sourceApplication = String(result.application||record.application||'')
    const preferredPackage = sourceApplication&&sourceApplication!=='all'
      ? sourceApplication
      : (androidLogApps.some(item=>item.package===selectedLogPackage)?selectedLogPackage:'')
    setMonitorSession(snapshot)
    setMonitorAnalysisRecordId(record.id)
    setMonitorRecordApplication(sourceApplication&&sourceApplication!=='all'?sourceApplication:'')
    setMonitorDefectSecond(Math.max(0,Number(snapshot.duration_seconds)||0))
    setMonitorRadius(15)
    setMonitorBugPackage(preferredPackage)
    setMonitorBugType('codeerror')
    setMonitorDeleteUnusedLogs(false)
    setMonitorUploadVideo(!!record.has_video)
    setMonitorZentaoProduct('')
    setMonitorZentaoUsers([])
    setMonitorZentaoAssignee('')
    setMonitorAssigneeQuery('')
    setMonitorAssigneeOpen(false)
    setLogRecordsDialog(false)
    setMonitorDialog('report')
    void loadMonitorZentaoProducts()
  }
  const selectMonitorZentaoProduct = (productId:string) => {
    setMonitorZentaoProduct(productId)
  }
  const selectMonitorZentaoAssignee = (user:ZentaoUser) => {
    setMonitorZentaoAssignee(user.account)
    setMonitorAssigneeQuery(user.name)
    setMonitorAssigneeOpen(false)
  }
  const finishPhoneMonitorWithoutBug = async () => {
    if (!monitorSession) return
    setMonitorBusy(true)
    try {
      const result = await call(
        monitorDeleteUnusedLogs ? 'discard_android_monitor' : 'keep_android_monitor',
        monitorSession.session_id,
      )
      if (!result?.ok) {
        showToast(result?.message || '监听结果处理失败')
        addDeviceOperation('手机监听', result?.message || '监听结果处理失败', 'error')
        return
      }
      setMonitorDialog(null)
      setMonitorSession(null)
      showToast(result.message || (monitorDeleteUnusedLogs ? '本次监听数据已删除' : '本次监听数据已保留'))
      addDeviceOperation(
        '手机监听',
        monitorDeleteUnusedLogs ? '本次监听数据已删除' : '未发现 Bug，本次监听数据已保留',
        'success',
        monitorDeleteUnusedLogs ? '' : String(result.path || ''),
      )
      await refreshDeviceToolState()
    } finally {
      setMonitorBusy(false)
    }
  }
  const submitPhoneMonitorAnalysis = async () => {
    if (!monitorSession || !monitorBugPackage || !monitorZentaoProduct || !monitorZentaoAssignee) {
      showToast('请选择导出应用、禅道产品和指派人')
      return
    }
    const app = monitorAnalysisApps.find(item => item.package === monitorBugPackage)
    const product = monitorZentaoProducts.find(item => item.id === monitorZentaoProduct)
    const assignee = monitorZentaoUsers.find(item => item.account === monitorZentaoAssignee)
    const analysisFeature = monitorAnalysisRecordId ? '日志记录' : '手机监听'
    setMonitorBusy(true)
    const result = monitorAnalysisRecordId
      ? await call(
          'submit_android_log_record_analysis', selectedDeviceSerial, monitorAnalysisRecordId,
          monitorDefectSecond, monitorBugPackage, app?.name || monitorBugPackage,
          monitorZentaoProduct, product?.name || monitorZentaoProduct,
          monitorBugType, monitorZentaoAssignee, assignee?.name || monitorZentaoAssignee,
          monitorUploadVideo, monitorRadius, 'manual_review',
        )
      : await call(
          'submit_android_monitor_analysis', monitorSession.session_id,
          monitorDefectSecond, monitorBugPackage, app?.name || monitorBugPackage,
          monitorZentaoProduct, product?.name || monitorZentaoProduct,
          monitorBugType, monitorZentaoAssignee, assignee?.name || monitorZentaoAssignee,
          monitorUploadVideo, monitorRadius, 'manual_review',
        )
    setMonitorBusy(false)
    if (!result?.ok) {
      showToast(result?.message || '日志提交失败')
      addDeviceOperation(analysisFeature, result?.message || '日志提交失败', 'error')
      return
    }
    const submissionId = String(result.submission_id || '')
    const sessionPath = String(result.path || '')
    const screenshotPath = String(result.screenshot_path || '')
    const videoPath = String(result.video_path || '')
    const analysisStatus = String(result.analysis_status || '')
    setMonitorDialog(null)
    setMonitorSession(null)
    setMonitorAnalysisRecordId('')
    setMonitorRecordApplication('')
    if (screenshotPath) {
      addDeviceOperation(analysisFeature, '缺陷截图已保存并上传', 'success', screenshotPath)
    }
    if (videoPath) {
      addDeviceOperation(analysisFeature, '缺陷录屏已裁剪并上传', 'success', videoPath)
    } else if (monitorUploadVideo) {
      addDeviceOperation(analysisFeature, '缺陷节点没有可上传的录屏片段', 'info', sessionPath)
    }
    if (analysisStatus === 'failed') {
      showToast(result.message || '日志分析失败')
      addDeviceOperation(analysisFeature, result.message || '日志分析失败', 'error', sessionPath)
    } else if (analysisStatus === 'queued' || analysisStatus === 'analyzing') {
      showToast(result.message || '日志已进入分析队列')
      addDeviceOperation(analysisFeature, result.message || '日志已进入分析队列', 'info', sessionPath)
      void pollPhoneMonitorAnalysis(submissionId, sessionPath, analysisFeature)
    } else {
      showToast(result.message || '日志分析完成')
      addDeviceOperation(analysisFeature, result.message || '日志分析完成', 'success', sessionPath)
    }
    await refreshDeviceToolState()
    await refreshDeviceLogRecords()
  }
  const pollPhoneMonitorAnalysis = async (submissionId:string, sessionPath:string, feature='手机监听') => {
    if (!submissionId) {
      addDeviceOperation(feature, '日志分析任务缺少任务标识', 'error', sessionPath)
      return
    }
    for (let attempt=0;attempt<90;attempt++) {
      await new Promise(resolve=>window.setTimeout(resolve,1000))
      const result = await call('get_android_monitor_analysis', submissionId)
      if (!result?.ok) continue
      const status = String(result.analysis_status || '')
      if (status === 'analyzed') {
        showToast(result.message || '日志分析完成')
        addDeviceOperation(feature, result.message || '日志分析完成', 'success', sessionPath)
        return
      }
      if (status === 'failed') {
        showToast(result.message || '日志分析失败')
        addDeviceOperation(feature, result.message || '日志分析失败', 'error', sessionPath)
        return
      }
    }
    addDeviceOperation(feature, '日志分析仍在后台运行，请稍后查看', 'info', sessionPath)
  }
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
    setAnnotations(Array.isArray(r.annotations) ? r.annotations : [])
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
      setAnnotations(items => [...items, {type:'text',x:point.x,y:point.y,w:0,h:0,color:ink,fontSize:textFontSize,text}])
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
      setAnnotations([])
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
      if((draft.type==='pen'&&(draft.points||[]).length>1)||((draft.type==='rect'||draft.type==='arrow')&&(Math.abs(draft.w)>=4||Math.abs(draft.h)>=4))) setAnnotations(items=>[...items,draft])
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
  const takeShot = async () => { const r=await call('take_screenshot'); if(r?.ok){setShot(r.data||'');setImageSize({width:r.width||0,height:r.height||0});setScreenshotHistoryId(r.history_id||'');setAnnotations([]);setSelection(null);setSelectionDraft(null);setMode('select');setScreenshotActive(true);setTab('screenshot');void refreshScreenshotHistory()} else if(r?.message) showToast(r.message) }
  const saveShot = async () => { const currentAnnotations=editorAnnotations(); const data=renderOutput(currentAnnotations);if(!data){showToast('请先框选截图区域');return}commitTextAnnotation();const result=await call('save_screenshot',data,screenshotHistoryId,currentAnnotations,selection);showToast(result?.message||'截图保存失败');if(result?.ok){void finishScreenshot(true)} }
  const copyShot = async () => { const currentAnnotations=editorAnnotations(); const data=renderOutput(currentAnnotations);if(!data){showToast('请先框选截图区域');return}commitTextAnnotation();const result=await call('copy_screenshot',data,screenshotHistoryId,currentAnnotations,selection);showToast(result?.message||'复制失败');if(result?.ok){if(result.history_id)setScreenshotHistoryId(result.history_id);void refreshScreenshotHistory();void finishScreenshot(true)} }
  const saveConfig = async (patch:Record<string,any>) => {const next={...config,...patch};setConfig(next);const r=await call('save_config',patch);if(r)showToast('配置已保存')}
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
  const screenMirrorMessage = (screenMirror.error || '').split(/\r?\n/).filter(Boolean).pop() || ''
  const openSettingsSection = (section: typeof settingsSection) => {
    setClipboardPopup(false)
    setTab('settings')
    setSettingsSection(section)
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
    '--df-glass-shell-alpha': String(0.16 + (Math.max(0.6, Math.min(1, Number(config.window_opacity) || 1)) - 0.6) * 0.4),
    '--df-glass-panel-alpha': String(0.24 + (Math.max(0.6, Math.min(1, Number(config.window_opacity) || 1)) - 0.6) * 0.4),
  } as React.CSSProperties
  const styleVariables = {...fontVariables, ...panelVariables}
  const selectionView = activeSelection && imageSize.width ? {left:canvasFrame.left+activeSelection.x*canvasFrame.width/imageSize.width,top:canvasFrame.top+activeSelection.y*canvasFrame.height/imageSize.height,width:activeSelection.w*canvasFrame.width/imageSize.width,height:activeSelection.h*canvasFrame.height/imageSize.height} : null
  const annotationMode = mode !== 'select'
  const toolbarHeight = annotationMode ? 126 : 74
  const toolbarTop = selectionView ? (selectionView.top+selectionView.height+toolbarHeight<viewport.height ? selectionView.top+selectionView.height+12 : Math.max(12,selectionView.top-toolbarHeight)) : 24
  const toolbarMinCenter = canvasFrame.left + Math.min(290, canvasFrame.width / 2)
  const toolbarMaxCenter = Math.max(toolbarMinCenter, canvasFrame.left + canvasFrame.width - 290)
  const toolbarLeft = selectionView ? Math.max(toolbarMinCenter,Math.min(toolbarMaxCenter,(selectionView.left+selectionView.width/2))) : canvasFrame.left + canvasFrame.width/2
  const resetSelection = () => {
    interactionRef.current = null
    setSelection(null)
    setSelectionDraft(null)
    setDraft(null)
    setAnnotations([])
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
    {screenshotActive&&<div className={`screenshot-overlay theme-${activeTheme}`} style={styleVariables}>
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
        <div className="screenshot-toolbar-float">
          <button className={mode==='select'?'active':''} title="调整选区" onClick={()=>toolbarAction('select')}><Scan size={17}/><span>调整</span></button>
          <button title="重新框选" onClick={resetSelection}><RotateCcw size={17}/><span>重选</span></button>
          <button className={mode==='pen'?'active':''} title="画笔标注" disabled={!selection} onClick={()=>toolbarAction('pen')}><PencilLine size={17}/><span>画笔</span></button>
          <button className={mode==='arrow'?'active':''} title="箭头标注" disabled={!selection} onClick={()=>toolbarAction('arrow')}><ArrowUpRight size={17}/><span>箭头</span></button>
          <button className={mode==='rect'?'active':''} title="矩形标注" disabled={!selection} onClick={()=>toolbarAction('rect')}><Square size={17}/><span>矩形</span></button>
          <button className={mode==='text'?'active':''} title="文字标注" disabled={!selection} onClick={()=>toolbarAction('text')}><Type size={17}/><span>文字</span></button>
          <button title="清除标注" disabled={!selection||!annotations.length} onClick={()=>setAnnotations([])}><Eraser size={17}/><span>清除</span></button>
          <button title="直接复制" disabled={!selection} onClick={copyShot}><ClipboardCopy size={17}/><span>复制</span></button>
          <button className="save" title="保存到本地" disabled={!selection} onClick={saveShot}><Save size={17}/><span>保存</span></button>
          <button className="cancel" type="button" title="取消截图" onPointerDown={handleCancelScreenshot}><X size={18}/><span>取消</span></button>
        </div>
        {annotationMode&&<div className="screenshot-annotation-subtoolbar">
          <div className="screenshot-color-palette" aria-label="标注颜色">{annotationColors.map(color=><button key={color} type="button" className={ink===color?'selected':''} title={color} aria-label={`选择颜色 ${color}`} style={{'--swatch':color} as React.CSSProperties} onClick={()=>setInk(color)} />)}</div>
          {mode==='text'
            ? <label className="screenshot-width-control"><span>字号</span><input type="range" min="12" max="96" step="1" value={textFontSize} onChange={e=>setTextFontSize(Number(e.target.value))}/><output>{textFontSize}px</output></label>
            : <label className="screenshot-width-control"><span>粗细</span><input type="range" min="1" max="12" step="1" value={strokeWidth} onChange={e=>setStrokeWidth(Number(e.target.value))}/><output>{strokeWidth}</output></label>}
        </div>}
      </div>}
      {textEditorView&&<textarea ref={textEditorRef} rows={1} wrap="soft" className="screenshot-inline-text" value={textInput} onChange={e=>{textInputRef.current=e.target.value;setTextInput(e.target.value)}} onCompositionEnd={e=>{textInputRef.current=e.currentTarget.value;setTextInput(e.currentTarget.value)}} onKeyDown={e=>{if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();commitTextAnnotation()}else if(e.key==='Escape'){e.preventDefault();textInputRef.current='';setTextEditorPoint(null);setTextInput('')}}} onPointerDown={e=>e.stopPropagation()} style={{left:textEditorView.left,top:textEditorView.top,width:textEditorWidth,fontSize:textEditorFontSize,color:ink}} />}
      {toast&&<div className="screenshot-toast"><Check size={16}/>{toast}</div>}
    </div>}
    <div className={`app-shell theme-${activeTheme}${clipboardPopup ? ' clipboard-popup' : ''}`} style={styleVariables}>
    <header className="topbar pywebview-drag-region"><div className="brand-mark"><img src="./DeskFlow.ico" alt="" aria-hidden="true"/></div><div className="brand-copy"><b>DeskFlow</b><span>桌面效率工具箱</span></div><div className="drag-hint"> 轻量 · 快捷 </div>{zentaoConnection.visible&&<div className={`zentao-account-status ${zentaoConnection.status}`} title={zentaoConnection.message} aria-live="polite"><span className="zentao-account-name">{zentaoConnection.username}</span><span className="zentao-account-state"><i/>{zentaoConnection.status==='online'?'在线':zentaoConnection.status==='reconnecting'?'重连中':'已过期'}</span></div>}<div className="window-actions"><button className="icon-btn" type="button" title="最小化" aria-label="最小化" onClick={()=>void call('minimize_window')}><Minus size={17}/></button><button className="icon-btn window-close" type="button" title="关闭" aria-label="关闭" onClick={()=>void call('close_window')}><X size={17}/></button></div></header>
    <div className="body">
      <aside className="sidebar">
        <nav className="settings-nav-list sidebar-primary-nav" aria-label="主功能">
          <button className={`nav settings-nav-item${tab==='device'?' active':''}`} onClick={()=>{setClipboardPopup(false);setTab('device')}}><Smartphone size={16}/><span>手机工具</span></button>
          <button className={`nav settings-nav-item${tab==='settings'?' active':''}`} onClick={()=>openSettingsSection(settingsSection)}><Settings2 size={16}/><span>设置</span></button>
        </nav>
      </aside>
      <main className="main">
        {tab==='clipboard'&&<section className="view clipboard-view">
          <div className="clipboard-heading"><div><div className="eyebrow">CLIPBOARD SPACE</div><h1>剪贴板</h1><p className="subheading">最近复制的文本与图片</p></div><div className="clipboard-summary"><span>{filteredClips.length} 条记录</span><button className="bare-btn" title="清空历史" onClick={()=>call('clear_clipboard_history').then(()=>{setClips([]);showToast('历史已清空')})}><Trash2 size={16}/></button></div></div>
          <div className="searchbox clipboard-search"><Search size={18}/><input ref={clipSearchRef} value={clipQuery} onChange={e=>{setClipQuery(e.target.value);refreshClips(e.target.value)}} placeholder="搜索文本或图片尺寸…"/><button className="clipboard-search-clear" type="button" title="清空搜索" aria-label="清空搜索" disabled={!clipQuery} onClick={()=>{setClipQuery('');void refreshClips('')}}><X size={16}/></button></div>
          <div className="clipboard-list-head"><span>最近复制</span><span className="muted">点击记录即可复制</span></div>
          <div ref={clipGridRef} className="clip-grid" onWheel={handleClipWheel}>
            {filteredClips.map(c => c.type === 'image' ? (
              <div className="clip-card image-clip" key={c.id} role="button" tabIndex={0}
                onClick={async () => { const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') }}
                onKeyDown={async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') } }}>
                <div className="clip-card-meta image-clip-category"><span><small className="clip-category">图片</small></span></div>
                <div className="clip-preview">{c.image_data ? <img src={c.image_data} alt="剪贴板图片"/> : <ImageIcon size={25}/>}</div>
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
        {tab==='device'&&<section className="view device-tools-page">
          <div className="device-page-heading">
            <div className="eyebrow">手机工具</div>
            <div className="device-page-actions">
              <button className="tool device-log-record-button" type="button" disabled={!selectedDeviceSerial} onClick={()=>void openDeviceLogRecords()}><FileText size={15}/>日志记录</button>
              <button className="tool device-folder-button" type="button" onClick={()=>void openDeviceOutputDirectory()}><FolderOpen size={15}/>保存目录</button>
            </div>
          </div>
          <div className={`device-workspace${selectedDevice?'':' no-device'}`}>
            {selectedDevice&&<section className="device-screen-panel">
              <div className="device-screen-native">
                <div className={`device-screen-status${screenMirror.ready?' ready':screenMirror.error?' error':''}`}>
                  <span>{screenMirror.ready?'在线':screenMirror.error?'离线':'连接中'}</span>
                </div>
                <div className="device-screen-viewport">
                  <canvas ref={screenCanvasRef} className="device-screen-canvas" tabIndex={0} aria-label="手机实时屏幕，可点击、滑动和输入"
                    onPointerDown={handleScreenPointerDown} onPointerMove={handleScreenPointerMove}
                    onPointerUp={event=>finishScreenPointer(event)} onPointerCancel={event=>finishScreenPointer(event,true)}
                    onFocus={()=>screenKeyboardRef.current?.focus({preventScroll:true})}
                    onContextMenu={event=>event.preventDefault()}/>
                  <textarea ref={screenKeyboardRef} className="device-screen-keyboard" aria-label="手机键盘输入"
                    autoCapitalize="off" autoCorrect="off" spellCheck={false}
                    onInput={handleScreenTextInput} onKeyDown={handleScreenKeyDown}/>
                  {screenMirror.ready&&<button className="device-screen-back" type="button" title="返回" aria-label="手机返回键"
                    onClick={()=>{postScreenControl({action:'back'});screenKeyboardRef.current?.focus({preventScroll:true})}}><CornerUpLeft size={15}/></button>}
                  {!screenMirror.ready&&<div className="device-screen-placeholder">
                    {screenMirror.error?<Monitor size={28}/>:<RefreshCw size={25} className="spinning"/>}
                    <b>{screenMirror.error?'实时画面连接失败':'正在连接手机画面'}</b>
                    <span title={screenMirrorMessage}>{screenMirrorMessage||'请保持手机解锁并允许 USB 调试'}</span>
                  </div>}
                </div>
              </div>
            </section>}
            <div className="device-details-column">
              <div className="device-selector-bar">
                <div className="device-selector-copy"><Smartphone size={18}/><div><b>当前设备</b><span>{androidDevices.length ? `${androidDevices.length} 台设备` : '未检测到设备'}</span></div></div>
                <div ref={deviceSelectRef} className={`device-select${deviceMenuOpen?' open':''}`}>
                  <button type="button" className="device-select-trigger" disabled={deviceLoading||!androidDevices.length||monitorState.active} aria-label="选择 Android 设备" aria-haspopup="listbox" aria-expanded={deviceMenuOpen} onClick={()=>setDeviceMenuOpen(open=>!open)}><span>{selectedDevice ? `${selectedDevice.model||selectedDevice.serial} · ${selectedDevice.state==='device'?'已连接':selectedDevice.state}` : '暂无设备'}</span><ChevronDown size={15}/></button>
                  {deviceMenuOpen&&<div className="device-select-menu" role="listbox" aria-label="Android 设备列表">{androidDevices.map(device=><button type="button" role="option" aria-selected={device.serial===selectedDeviceSerial} className={device.serial===selectedDeviceSerial?'selected':''} key={device.serial} onClick={()=>{setDeviceMenuOpen(false);setSelectedDeviceSerial(device.serial)}}><span><b>{device.model||device.serial}</b><small>{device.serial}</small></span>{device.serial===selectedDeviceSerial?<Check size={15}/>:<i className={device.state==='device'?'online':''}/>}</button>)}</div>}
                </div>
                <button className="icon-btn device-refresh" type="button" title="刷新设备" aria-label="刷新设备" disabled={deviceLoading} onClick={()=>void refreshAndroidDevices()}><RefreshCw size={16} className={deviceLoading?'spinning':''}/></button>
              </div>
              {deviceError&&<div className="device-alert"><Terminal size={17}/><span>{deviceError}</span></div>}
              {!deviceError&&!selectedDevice&&<div className="device-empty"><Smartphone size={30}/><b>未发现 Android 设备</b><span>连接手机并开启 USB 调试后刷新</span></div>}
            {selectedDevice&&<><div className="device-overview">
              <div className="device-identity"><span className={`device-state-dot ${deviceReady?'online':'offline'}`}/><div><b>{selectedDevice.manufacturer} {selectedDevice.model}</b><span>{selectedDevice.serial}</span></div><em>{deviceReady?'已连接':selectedDevice.state}</em></div>
              <div className="device-info-grid">
                <div><Usb size={16}/><span>连接方式</span><b title={selectedDevice.connection||'-'}>{selectedDevice.connection||'-'}</b></div>
                <div><Smartphone size={16}/><span>系统版本</span><b title={selectedDevice.android_version ? `Android ${selectedDevice.android_version}` : '-'}>{selectedDevice.android_version ? `Android ${selectedDevice.android_version}` : '-'}</b></div>
                <div><Monitor size={16}/><span>屏幕分辨率</span><b title={selectedDevice.resolution||'-'}>{selectedDevice.resolution||'-'}</b></div>
                <div><HardDrive size={16}/><span>存储空间</span><b title={selectedDevice.storage||'-'}>{selectedDevice.storage||'-'}</b></div>
              </div>
            </div>
            <div className="device-action-grid">
              <section className="device-action-panel device-target-app-panel">
                <div className="device-action-label"><span><PackageSearch size={18}/></span><b>目标应用</b></div>
                <div ref={logAppSelectRef} className={`device-log-app-select${logAppMenuOpen?' open':''}`}>
                  <span>应用</span>
                  <button type="button" className="device-log-app-trigger" title={displayedLogAppName} aria-label="选择目标应用" aria-haspopup="listbox" aria-expanded={logAppMenuOpen} disabled={deviceToolState.log.active||deviceTaskBusy==='log'||monitorBusy||logAppsLoading} onClick={()=>setLogAppMenuOpen(open=>!open)}><span>{logAppsLoading?'读取应用中':displayedLogAppName}</span><ChevronDown size={14}/></button>
                  {logAppMenuOpen&&<div className="device-log-app-menu" role="listbox" aria-label="目标应用列表"><button type="button" role="option" aria-selected={!selectedLogPackage} className={!selectedLogPackage?'selected':''} onClick={()=>{setSelectedLogPackage('');setLogAppMenuOpen(false)}}><span><b>全部</b></span>{!selectedLogPackage&&<Check size={14}/>}</button>{androidLogApps.map(app=><button type="button" role="option" aria-selected={app.package===selectedLogPackage} className={app.package===selectedLogPackage?'selected':''} key={app.package} onClick={()=>{setSelectedLogPackage(app.package);setLogAppMenuOpen(false)}}><span><b>{app.name}</b></span>{app.package===selectedLogPackage&&<Check size={14}/>}</button>)}</div>}
                </div>
              </section>
              <section className={`device-action-panel device-monitor-panel${monitorState.active?' active':''}`}>
                <div className="device-action-compact">
                  <div className="device-action-label"><span><Radio size={18}/></span><div className="device-action-copy"><b>手机监听</b><small>支持缺陷一键同步禅道</small></div></div>
                  <button className={monitorState.active?'tool danger-action':'primary'} type="button" aria-busy={monitorBusy} disabled={monitorBusy||deviceTaskBusy!==null||(!monitorState.active&&(!deviceReady||deviceToolState.log.active||deviceToolState.recording.active))} onClick={()=>void (monitorState.active?stopPhoneMonitor():startPhoneMonitor())}>{monitorBusy?<><LoaderCircle className="spinning" size={15}/>处理中</>:monitorState.active?<><CircleStop size={15}/>停止监听</>:<><Radio size={15}/>开始监听</>}</button>
                </div>
              </section>
              <section className="device-operation-panel" aria-label="操作记录">
                <div className="device-operation-heading"><span><HistoryIcon size={15}/><b>操作记录</b></span><small>{deviceOperations.length ? `最近 ${deviceOperations.length} 条` : '等待操作'}</small></div>
                <div className="device-operation-list" role="log" aria-live="polite">
                  {deviceOperations.length ? deviceOperations.map(item=><div className={`device-operation-item ${item.status}`} key={item.id}>
                    <i aria-hidden="true"/>
                    <div><span><b>{item.feature}</b><em>{item.message}</em></span>{item.path&&<small title={item.path}>{item.path}</small>}</div>
                    <time>{item.time}</time>
                  </div>) : <div className="device-operation-empty">操作功能后，结果会显示在这里</div>}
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
            <button type="button" className={settingsSection==='appearance'?'active':''} onClick={()=>setSettingsSection('appearance')}><Moon size={15}/><span>外观</span></button>
            <button type="button" className={settingsSection==='font'?'active':''} onClick={()=>setSettingsSection('font')}><Type size={15}/><span>字体</span></button>
            <button type="button" className={settingsSection==='hotkeys'?'active':''} onClick={()=>setSettingsSection('hotkeys')}><Command size={15}/><span>快捷键</span></button>
            <button type="button" className={settingsSection==='screenshot'?'active':''} onClick={()=>setSettingsSection('screenshot')}><Camera size={15}/><span>截图</span></button>
            <button type="button" className={settingsSection==='zentao'?'active':''} onClick={()=>setSettingsSection('zentao')}><Globe2 size={15}/><span>禅道配置</span></button>
            <button type="button" className={settingsSection==='system'?'active':''} onClick={()=>setSettingsSection('system')}><Clipboard size={15}/><span>启动与记录</span></button>
          </nav>
          <div className={`settings-layout settings-section-${settingsSection}`}>
            <section className="settings-group"><div className="settings-category"><Moon size={16}/><div><b>外观</b><span>主题、毛玻璃透明度与历史栏布局</span></div></div><label className="setting-row"><div><b>主题色</b><span>切换后立即应用</span></div><div className="theme-switch" role="group" aria-label="主题色"><button type="button" className={config.theme==='dark'?'theme-option active':'theme-option'} onClick={()=>saveConfig({theme:'dark'})}><Moon size={14}/>暗色</button><button type="button" className={config.theme==='light'?'theme-option active':'theme-option'} onClick={()=>saveConfig({theme:'light'})}><Sun size={14}/>亮色</button></div></label><label className="setting-row"><div><b>毛玻璃透明度</b><span>调整毛玻璃前景面板的着色强度</span></div><div className="range-control"><input type="range" min="60" max="100" step="1" value={Math.round((config.window_opacity ?? 1) * 100)} onChange={e=>saveConfig({window_opacity:Number(e.target.value)/100})}/><output>{Math.round((config.window_opacity ?? 1) * 100)}%</output></div></label><label className="setting-row"><div><b>剪贴板历史栏宽度</b><span>调整快捷弹出页的显示宽度</span></div><div className="range-control"><input type="range" min="60" max="100" step="1" value={clampPanelPercent(config.clipboard_history_width)} onChange={e=>updatePanelPercent('clipboard_history_width',Number(e.target.value))}/><output>{clampPanelPercent(config.clipboard_history_width)}%</output></div></label><label className="setting-row"><div><b>截图历史栏高度</b><span>调整截图标注时历史栏的屏幕高度</span></div><div className="range-control"><input type="range" min="60" max="100" step="1" value={clampPanelPercent(config.screenshot_history_height)} onChange={e=>updatePanelPercent('screenshot_history_height',Number(e.target.value))}/><output>{clampPanelPercent(config.screenshot_history_height)}%</output></div></label></section>
            <section className="settings-group font-settings-group"><div className="settings-category"><Type size={16}/><div><b>字体</b><span>统一应用内文字层级，修改后立即生效</span></div></div><div className="setting-row font-setting-row"><div><b>应用标题</b><span>品牌名称与应用标识</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_app_title_size} onChange={e=>updateFontSetting('font_app_title_size',Math.max(8,Math.min(48,Number(e.target.value)||14)))}/><label><input type="checkbox" checked={!!config.font_app_title_bold} onChange={e=>updateFontSetting('font_app_title_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>功能标题</b><span>页面和功能区标题</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_feature_title_size} onChange={e=>updateFontSetting('font_feature_title_size',Math.max(8,Math.min(48,Number(e.target.value)||25)))}/><label><input type="checkbox" checked={!!config.font_feature_title_bold} onChange={e=>updateFontSetting('font_feature_title_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>功能正文</b><span>按钮、记录和设置项文字</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_feature_body_size} onChange={e=>updateFontSetting('font_feature_body_size',Math.max(8,Math.min(48,Number(e.target.value)||12)))}/><label><input type="checkbox" checked={!!config.font_feature_body_bold} onChange={e=>updateFontSetting('font_feature_body_bold',e.target.checked)}/><span>加粗</span></label></div></div><div className="setting-row font-setting-row"><div><b>描述文本</b><span>辅助说明、状态和提示信息</span></div><div className="font-setting-control"><input type="number" min="8" max="48" value={config.font_description_size} onChange={e=>updateFontSetting('font_description_size',Math.max(8,Math.min(48,Number(e.target.value)||10)))}/><label><input type="checkbox" checked={!!config.font_description_bold} onChange={e=>updateFontSetting('font_description_bold',e.target.checked)}/><span>加粗</span></label></div></div></section>
            <section className="settings-group"><div className="settings-category"><Command size={16}/><div><b>快捷键</b><span>点击输入区后按下组合键，再确认或取消</span></div></div>{hotkeyField('hotkey','设置窗口','显示或隐藏设置窗口')}{hotkeyField('screenshot_hotkey','区域截图','启动全屏截图工具')}{hotkeyField('clipboard_hotkey','剪贴板历史','打开剪贴板弹出页')}</section>
            <section className="settings-group"><div className="settings-category"><Camera size={16}/><div><b>截图</b><span>截图文件的保存位置</span></div></div><div className="setting-row screenshot-path-row"><div><b>保存路径</b><span>保存按钮会直接写入此文件夹</span></div><div className="screenshot-path-control"><input className="text-field path-field" readOnly value={config.screenshot_output_dir} placeholder="请选择截图保存文件夹"/><button type="button" className="tool screenshot-path-button" onClick={()=>void chooseScreenshotOutputDir()}><FolderOpen size={15}/>选择文件夹</button></div></div></section>
            <section className="settings-group zentao-settings-group"><div className="settings-category"><Globe2 size={16}/><div><b>禅道配置</b><span>连接地址、登录凭据与本地数据</span></div>{(zentaoLoading||zentaoSyncBusy)&&<LoaderCircle className="spinning zentao-loading" size={16}/>}</div><form className="zentao-form" onSubmit={e=>{e.preventDefault();void saveZentaoConfig()}}><label className="setting-row zentao-setting-row"><div><b>禅道地址</b><span>禅道站点根地址</span></div><input className="text-field zentao-input" type="url" required autoComplete="url" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy} value={zentaoConfig.address} onChange={e=>updateZentaoConfig('address',e.target.value)} placeholder="https://zentao.example.com"/></label><label className="setting-row zentao-setting-row"><div><b>用户名</b><span>用于登录禅道的账号</span></div><input className="text-field zentao-input" type="text" required autoComplete="username" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy} value={zentaoConfig.username} onChange={e=>updateZentaoConfig('username',e.target.value)}/></label><label className="setting-row zentao-setting-row"><div><b>密码</b><span>使用 Windows 当前用户密钥加密保存</span></div><div className="zentao-password-control"><input className="text-field zentao-input" type={zentaoPasswordVisible?'text':'password'} required autoComplete="current-password" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy} value={zentaoConfig.password} onChange={e=>updateZentaoConfig('password',e.target.value)}/><button type="button" className="zentao-password-toggle" title={zentaoPasswordVisible?'隐藏密码':'显示密码'} aria-label={zentaoPasswordVisible?'隐藏密码':'显示密码'} disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy} onClick={()=>setZentaoPasswordVisible(value=>!value)}>{zentaoPasswordVisible?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label><div className="zentao-config-footer"><div className={`zentao-status${zentaoStatus?` ${zentaoStatus.kind}`:''}`} role="status" aria-live="polite">{zentaoStatus?.message||(zentaoCatalogInfo.syncedAt?`上次同步：${formatZentaoSyncTime(zentaoCatalogInfo.syncedAt)}${zentaoCatalogInfo.stale?' · 已超过一个月':''}`:'尚未同步禅道数据')}</div><div className="zentao-actions"><button type="button" className="tool" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy} onClick={()=>void validateZentaoConfig()}>{zentaoBusy==='validate'?<LoaderCircle className="spinning" size={15}/>:<ShieldCheck size={15}/>}验证连接</button><button type="button" className="tool" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy||!zentaoConfig.address||!zentaoConfig.username||!zentaoConfig.password} onClick={()=>void manualSyncZentaoCatalog()}>{zentaoSyncBusy?<LoaderCircle className="spinning" size={15}/>:<RefreshCw size={15}/>}禅道数据同步</button><button type="submit" className="primary" disabled={zentaoLoading||!!zentaoBusy||zentaoSyncBusy}>{zentaoBusy==='save'?<LoaderCircle className="spinning" size={15}/>:<Save size={15}/>}保存配置</button></div></div></form></section>
            <section className="settings-group"><div className="settings-category"><Clipboard size={16}/><div><b>启动与记录</b><span>后台运行与历史容量</span></div></div><label className="setting-row"><div><b>开机时启动</b><span>登录 Windows 后自动运行</span></div><input type="checkbox" checked={!!config.startup_enabled} onChange={async e=>{const r=await call('set_startup',e.target.checked);if(r?.ok){setConfig({...config,startup_enabled:e.target.checked});showToast(e.target.checked?'已启用开机启动':'已关闭开机启动')}else showToast(r?.message||'设置失败')}}/></label><label className="setting-row"><div><b>剪贴板历史上限</b><span>控制本地保留的最大数量</span></div><select value={config.clipboard_history_limit} onChange={e=>saveConfig({clipboard_history_limit:Number(e.target.value)})}><option value={50}>50 条</option><option value={100}>100 条</option><option value={200}>200 条</option><option value={500}>500 条</option></select></label></section>
          </div>
          <div className="about-card"><div className="brand-mark"><img src="./DeskFlow.ico" alt="" aria-hidden="true"/></div><div><b>DeskFlow MVP</b><span>Python + React + pywebview · 0.1.0</span></div><span className="version-pill">MVP</span></div>
        </section>}
      </main>
    </div>
    {logRecordsDialog&&<div className="device-log-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!logRecordsBusy)setLogRecordsDialog(false)}}>
      <section className="device-log-record-panel device-log-record-dialog" role="dialog" aria-modal="true" aria-labelledby="device-log-dialog-title">
        <div className="device-log-record-heading">
          <label className="device-log-select-all" title="选择全部可操作记录"><input type="checkbox" checked={allLogRecordsSelected} disabled={!selectableLogRecords.length||!!logRecordsBusy} onChange={event=>toggleAllLogRecords(event.target.checked)}/><span aria-hidden="true"/></label>
          <span><FileText size={17}/><b id="device-log-dialog-title">日志记录</b><small>{selectedDevice?.model||selectedDeviceSerial} · {deviceLogRecords.length} 条</small></span>
          <button type="button" className="device-log-delete" title="删除已选择的日志" aria-label="删除已选择的日志" disabled={!selectedLogRecordIds.length||!!logRecordsBusy} onClick={()=>void deleteSelectedLogRecords()}>{logRecordsBusy==='delete'?<LoaderCircle className="spinning" size={15}/>:<Trash2 size={15}/>}</button>
          <button type="button" className="device-log-close" title="关闭" aria-label="关闭日志记录" disabled={!!logRecordsBusy} onClick={()=>setLogRecordsDialog(false)}><X size={16}/></button>
        </div>
        <div className="device-log-record-list">
          {logRecordsLoading?<div className="device-operation-empty"><LoaderCircle className="spinning" size={18}/>正在读取日志记录</div>:deviceLogRecords.length?deviceLogRecords.map(record=>{
            const application = record.application&&record.application!=='all'
              ? androidLogApps.find(item=>item.package===record.application)?.name||record.application
              : '全部日志'
            return <div className={`device-log-record-item${record.active?' active':''}`} key={record.id}>
              <label className="device-log-record-check" title={record.active?'当前日志不可选择':'选择日志'}><input type="checkbox" checked={selectedLogRecordIds.includes(record.id)} disabled={record.active||!!logRecordsBusy} onChange={event=>toggleLogRecord(record.id,event.target.checked)}/><span aria-hidden="true"/></label>
              <div className="device-log-record-copy">
                <span><b>{record.kind==='monitor'?'手机监听':application}</b>{record.active&&<em>进行中</em>}{record.has_video&&<Video size={13}/>}</span>
                <small title={record.path}>{record.started_at} · {formatElapsed(record.duration_seconds)} · {formatFileSize(record.size_bytes)}</small>
              </div>
              <button type="button" className="device-log-analyze" disabled={record.active||!!logRecordsBusy} onClick={()=>void analyzeDeviceLogRecord(record)}>{logRecordsBusy==='prepare'?<LoaderCircle className="spinning" size={13}/>:<Bug size={13}/>}<span>缺陷分析</span></button>
            </div>
          }):<div className="device-operation-empty">当前设备还没有日志记录</div>}
        </div>
      </section>
    </div>}
    {monitorDialog&&monitorSession&&<div className="monitor-dialog-backdrop" role="presentation">
      <section className={`monitor-dialog${monitorDialog==='report'?' monitor-dialog-report':''}`} role="dialog" aria-modal="true" aria-labelledby="monitor-dialog-title">
        {monitorDialog==='confirm'?<>
          <div className="monitor-dialog-icon"><Bug size={22}/></div>
          <div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">本次监听是否发现 Bug？</h2><p>监听数据已停止写入，请确认本次监听结果。</p></div>
          <div className="monitor-session-summary"><span>监听时长 <b>{formatElapsed(monitorSession.duration_seconds)}</b></span><span>录屏分片 <b>{monitorSession.segment_count || 0}</b></span></div>
          <label className="monitor-cleanup-option"><input type="checkbox" checked={monitorDeleteUnusedLogs} disabled={monitorBusy} onChange={event=>setMonitorDeleteUnusedLogs(event.target.checked)}/><span>同时删除无用日志</span></label>
          <div className="monitor-dialog-actions"><button type="button" className={monitorDeleteUnusedLogs?'tool danger-action':'tool'} disabled={monitorBusy} onClick={()=>void finishPhoneMonitorWithoutBug()}>否</button><button type="button" className="primary" disabled={monitorBusy} onClick={openMonitorReport}>是</button></div>
        </>:<>
          <div className="monitor-dialog-icon"><Archive size={22}/></div>
          <div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">整理缺陷数据</h2><p>选择导出应用和大概发生节点，日志会按应用筛选，录屏会围绕节点裁剪。</p></div>
          <div className="monitor-report-layout" style={{'--monitor-preview-width':`${monitorPreviewWidth}px`} as CSSProperties}>
            <div className="monitor-preview-panel">
              <div className="monitor-preview-heading"><span><Video size={15}/>录屏预览</span><time>+{formatPreciseElapsed(monitorDefectSecond)}</time></div>
              <div className="monitor-preview-stage">
                {monitorPreviewSegment?<>
                  <video key={monitorPreviewSegment.url} ref={monitorPreviewRef} src={monitorPreviewSegment.url} muted playsInline preload="auto" onLoadStart={()=>setMonitorPreviewState('loading')} onLoadedMetadata={event=>{updateMonitorPreviewWidth(event.currentTarget);queueMonitorPreviewSeek(event.currentTarget)}} onSeeked={event=>handleMonitorPreviewSeeked(event.currentTarget)} onLoadedData={event=>{setMonitorPreviewState('ready');queueMonitorPreviewSeek(event.currentTarget)}} onError={()=>setMonitorPreviewState('error')}/>
                  {monitorPreviewState==='loading'&&<div className="monitor-preview-overlay"><LoaderCircle className="spinning" size={20}/><span>正在定位画面</span></div>}
                  {monitorPreviewState==='error'&&<div className="monitor-preview-overlay error"><Video size={20}/><span>录屏预览加载失败</span></div>}
                </>:<div className="monitor-preview-empty"><Video size={25}/><span>本次监听没有可用录屏</span></div>}
              </div>
            </div>
            <div className="monitor-report-fields">
              <div className="monitor-zentao-fields">
                <label className="monitor-form-field"><span>禅道产品</span><select value={monitorZentaoProduct} disabled={monitorZentaoBusy==='products'} onChange={event=>selectMonitorZentaoProduct(event.target.value)}><option value="">{monitorZentaoBusy==='products'?'正在读取缓存':'请选择产品'}</option>{monitorZentaoProducts.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
                <div className="monitor-form-field"><span>指派给</span><div ref={monitorAssigneeRef} className={`monitor-assignee-select${monitorAssigneeOpen?' open':''}`}><input type="text" role="combobox" aria-label="搜索并选择指派人" aria-autocomplete="list" aria-expanded={monitorAssigneeOpen} autoComplete="off" disabled={monitorZentaoBusy==='products'||!monitorZentaoUsers.length} value={monitorAssigneeQuery} placeholder={monitorZentaoBusy==='products'?'正在读取用户':'输入姓名或账号搜索'} onFocus={event=>{event.currentTarget.select();setMonitorAssigneeOpen(true)}} onChange={event=>{setMonitorAssigneeQuery(event.target.value);setMonitorZentaoAssignee('');setMonitorAssigneeOpen(true)}} onKeyDown={event=>{if(event.key==='Escape')setMonitorAssigneeOpen(false);if(event.key==='Enter'&&filteredMonitorZentaoUsers.length){event.preventDefault();selectMonitorZentaoAssignee(filteredMonitorZentaoUsers[0])}}}/><button type="button" tabIndex={-1} disabled={monitorZentaoBusy==='products'||!monitorZentaoUsers.length} aria-label={monitorAssigneeOpen?'收起用户列表':'展开用户列表'} onPointerDown={event=>event.preventDefault()} onClick={()=>setMonitorAssigneeOpen(open=>!open)}><ChevronDown size={15}/></button>{monitorAssigneeOpen&&<div className="monitor-assignee-menu" role="listbox" aria-label="禅道用户列表">{filteredMonitorZentaoUsers.length?filteredMonitorZentaoUsers.map(user=><button type="button" role="option" aria-selected={user.account===monitorZentaoAssignee} className={user.account===monitorZentaoAssignee?'selected':''} key={user.account} onPointerDown={event=>event.preventDefault()} onClick={()=>selectMonitorZentaoAssignee(user)}><span><b>{user.name}</b><small>{user.account}{user.role?` · ${user.role}`:''}</small></span>{user.account===monitorZentaoAssignee&&<Check size={14}/>}</button>):<div className="monitor-assignee-empty">没有匹配的用户</div>}</div>}</div></div>
              </div>
              <div className="monitor-defect-fields">
                <label className="monitor-form-field"><span>Bug 类型</span><select value={monitorBugType} onChange={event=>setMonitorBugType(event.target.value as ZentaoBugType)}>{zentaoBugTypes.map(type=><option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
                <label className="monitor-form-field"><span>导出应用</span><select value={monitorBugPackage} onChange={event=>setMonitorBugPackage(event.target.value)}><option value="" disabled>请选择导出应用</option>{monitorAnalysisApps.map(app=><option key={app.package} value={app.package}>{app.name}</option>)}</select></label>
              </div>
              <label className="monitor-upload-option"><span>是否上传录屏</span><input type="checkbox" role="switch" checked={monitorUploadVideo} disabled={monitorBusy} onChange={event=>setMonitorUploadVideo(event.target.checked)}/><i aria-hidden="true"/></label>
              <div className="monitor-timeline-field"><div><span>缺陷发生节点</span><output>+{formatPreciseElapsed(monitorDefectSecond)}</output></div><input type="range" min="0" max={Math.max(.1,monitorSession.duration_seconds)} step="0.1" value={Math.min(monitorDefectSecond,Math.max(.1,monitorSession.duration_seconds))} onChange={event=>setMonitorDefectSecond(Math.round(Number(event.target.value)*10)/10)}/><div className="monitor-timeline-labels"><span>开始</span><span>{formatPreciseElapsed(monitorSession.duration_seconds)}</span></div></div>
              <div className={`monitor-radius-field${monitorUploadVideo?'':' disabled'}`}><span>录屏保留范围</span><div role="group" aria-label="录屏保留范围">{([5,10,15,30] as const).map(seconds=><button key={seconds} type="button" disabled={!monitorUploadVideo} className={monitorRadius===seconds?'active':''} onClick={()=>setMonitorRadius(seconds)}>±{seconds} 秒</button>)}</div></div>
            </div>
          </div>
          <div className="monitor-dialog-actions"><button type="button" className="tool" disabled={monitorBusy} onClick={()=>{if(monitorAnalysisRecordId){setMonitorDialog(null);setMonitorSession(null);setMonitorAnalysisRecordId('');setMonitorRecordApplication('')}else setMonitorDialog('confirm')}}>{monitorAnalysisRecordId?'关闭':'返回'}</button><button type="button" className="primary" disabled={monitorBusy||!!monitorZentaoBusy||!monitorBugPackage||!monitorZentaoProduct||!monitorZentaoAssignee} onClick={()=>void submitPhoneMonitorAnalysis()}>{monitorBusy?'正在提交':'提交分析'}</button></div>
        </>}
      </section>
    </div>}
    {toast&&<div className="toast"><Check size={16}/>{toast}</div>}
    <footer><span><i className="status-dot"/> 后台服务可用</span><span>DeskFlow <b>0.1.0</b></span></footer>
    </div>
  </>
}

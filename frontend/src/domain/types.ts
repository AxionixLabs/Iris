/** 前端业务领域类型定义：剪贴板、截图、Android 设备、监听任务、提单流水线与 PC 日志等。 */

/** 剪贴板历史条目 */
export type Clip = { id:string; type?:'text'|'image'; text:string; time:string; image_data?:string; image_url?:string; full_image_url?:string; width?:number; height?:number }
export type Point = { x:number; y:number }
export type Selection = { x:number; y:number; w:number; h:number }
/** 截图画布上的标注图形 */
export type Annotation = { type:'pen'|'arrow'|'rect'|'text'; x:number; y:number; w:number; h:number; color:string; width?:number; fontSize?:number; text?:string; points?:Point[] }
export type ScreenshotHistoryItem = { id:string; time:string; width:number; height:number; copied?:boolean; saved?:boolean; original_preview_data?:string; annotated_preview_data?:string }
/** 移动设备连接状态与描述（兼容 Android 与 iOS） */
export type AndroidDeviceState = 'disconnected'|'unauthorized'|'connecting'|'device'|'offline'|'error'
export type AndroidDevice = { platform?:'android'|'ios'; serial:string; connection_revision?:number; system_version?:string; hardware_serial?:string; state:AndroidDeviceState; adb_state?:string; state_message?:string; manufacturer:string; brand:string; model:string; product:string; android_version:string; sdk:string; resolution:string; battery:string; storage:string; connection:string }
export type AndroidLogApp = { name:string; package:string }
export type DeviceTask = { active:boolean; device:string; path:string; started_at:string; running?:boolean; awaiting_save?:boolean; backend?:string; target_package?:string }
/** 手机监听录屏分段预览元信息 */
export type MonitorPreviewSegment = { url:string; start_second:number; duration_seconds:number }
export type MonitorTask = { active:boolean; pending:boolean; stopping?:boolean; capture_healthy?:boolean; screenshot_only?:boolean; screenshot_path?:string; device:string; device_name:string; path:string; session_path:string; session_id:string; started_at:string; duration_seconds:number; segment_seconds:number; segment_count:number; max_recording_seconds?:number; max_log_bytes?:number; video_error?:string; log_error?:string; preview_segments?:MonitorPreviewSegment[] }
export type DeviceToolState = { revision?:number; external_scrcpy?:import('./externalScrcpy').ExternalScrcpyState; adb_available:boolean; output_dir:string; log:DeviceTask; recording:DeviceTask; monitor:MonitorTask; ios_log_only_serial?:string }
/** 手机工具区操作与提单状态记录 */
export type DeviceOperation = { id:string; feature:string; message:string; time:string; timestamp?:number; path?:string; url?:string; linkLabel?:string; submissionId?:string; statusLabel?:string; analysisEndpoint?:string; status:'success'|'error'|'info'|'warning' }
export type DeviceLogRecord = { id:string; kind:'monitor'|'log'; device:string; device_name:string; application:string; path:string; session_path?:string; started_at:string; ended_at:string; duration_seconds:number; size_bytes:number; has_video:boolean; active:boolean }
export type ScreenMirrorState = { ok:boolean; active:boolean; ready:boolean; serial:string; device_name?:string; backend:string; error:string; width?:number; height?:number; codec?:string }
export type ScreenRenderFrame = { x:number; y:number; width:number; height:number; sourceWidth:number; sourceHeight:number }
/** 禅道会话连接状态 */
export type ZentaoConnection = { visible:boolean; status:'online'|'expired'|'reconnecting'; username:string; message:string }
export type AiPromptTemplate = { id:string; name:string; prompt:string; project_name?:string }
export type SupplementalImageRole = 'defect_screenshot'|'expected_screenshot'
export type SupplementalImage = { path:string; name:string; size:number; width:number; height:number; preview_data:string; role:SupplementalImageRole }
export type EnvironmentTool = { key:'adb'|'scrcpy'|'ffmpeg'|'apple_mobile_device'|'ios_patch'; name:string; available:boolean; path:string; installing:boolean; error:string; uninstallable?:boolean; version?:string }
export type EnvironmentStatus = { ok:boolean; winget_available:boolean; ios_patch_installed?:boolean; tools:EnvironmentTool[] }
export type IosPatchStatus = {
  ok:boolean; installed:boolean; installed_version:string; install_dir:string; executable_path:string;
  apple_service_available:boolean; apple_service_detail:string; apple_service_error:string;
  remote_available:boolean; remote_version:string; remote_size:number; remote_source:string; remote_description:string; remote_error:string;
  update_available:boolean; busy:boolean; message?:string;
}
export type IosHotspotStatus = {
  ok:boolean; supported:boolean; active:boolean; ssid:string; band:string; wifi_qr:string;
  client_count:number; ios_client_count:number; matched:boolean; match_reason:string; matched_ip:string;
  serial?:string; log_only?:boolean; mirror_ready?:boolean; message?:string; error?:string;
}
/** 测试包所属项目与分发渠道 */
export type ReleaseProject = 'neewer-home'|'neewer-studio'|'neewer-flash'|'neewer-teleprompter'|'neewer-mic'
export type ReleaseChannel = 'android'|'ios-test'|'ios-release'
export type ReleaseArtifact = {
  id:string; project?:string; channel?:ReleaseChannel; fileName?:string; version?:string; build?:string|number;
  packageName?:string; bundleId?:string; size?:number; sha256?:string; releaseNotes?:string;
  uploadedAt?:string; uploadedBy?:string; [key:string]:unknown
}
export type ReleaseDownloadStatus = 'idle'|'downloading'|'installing'|'success'|'error'
export type ReleaseDownloadState = {
  ok:boolean; status:ReleaseDownloadStatus; message:string; artifact_id:string; serial:string;
  operation_id:string; operation:'download'|'install';
  bytes_received:number; total_bytes:number; progress:number; path:string; error?:string;
  artifact?:ReleaseArtifact
}
export type UpdateStatus = 'idle'|'checking'|'up_to_date'|'available'|'downloading'|'ready'|'scheduled'|'applying'|'failed'
export type UpdateState = {
  ok:boolean; status:UpdateStatus; message:string; current_version:string; available_version:string
  release_notes:string[]; mandatory:boolean; bytes_received:number; total_bytes:number; progress:number; update_endpoint:string
}
/** AI 缺陷提单流水线状态及服务端分析/路由结果 */
export type SubmissionStatus = 'queued'|'analyzing'|'reanalyzing'|'creating_bug'|'awaiting_confirmation'|'analyzed'|'expired'|'failed'
export type SubmissionOutcome =
  | { action:'create_bug'; title:string; bugId:number; bugUrl:string; attachments?:Array<{attached:true;fileName:string;fileId?:number}>; richText?:{embedded:boolean;screenshotFileIds:number[]} }
  | { action:'notify_dingtalk'; reason:string; steps?:string[] }
export type SubmissionAnalysis = {
  analysisType:'deterministic'|'ai'; title:string; summary:string; steps:string[]; confidence:number
  actualResult?:string; expectedResult?:string; suspectedCause?:string; assignedTo?:string
  applicationAttribution?:{packageName?:string;probability:number;reason:string}
  routing?:{action:'create_bug'|'notify_dingtalk';threshold:number;reason:string}
}
export type SubmissionPrecondition = { testVersion:string; osVersion:string }
export type SubmissionResponse = {
  submissionId:string; submissionSource?:'manual_review'|'ai_one_click'|'pc_log'; status:SubmissionStatus
  echo?:boolean
  precondition?:SubmissionPrecondition|null
  editedPrecondition?:SubmissionPrecondition|null
  decisionStatus?:'awaiting_confirmation'|'reanalyzing'|'created'|'expired'|string
  analysisRevision?:number; analysisExpiresAt?:string
  duplicate?:boolean; sha256?:string; product?:{id:number;name:string}
  requestedProduct?:{id?:number;name:string}
  attachments?:Array<{category:'log'|'screen_recording'|'screenshot'|'other';role?:string;fileName:string;mediaType:string;size:number;sha256:string}>
  receivedAt?:string; startedAt?:string; completedAt?:string; analysis?:SubmissionAnalysis
  queuedAt?:string; phaseStartedAt?:string; queueDeadlineAt?:string; runDeadlineAt?:string; creationDeadlineAt?:string; serverNow?:string
  attempt?:number; stateVersion?:number
  editedSteps?:string[]; editedExpectedResult?:string; editedActualResult?:string
  outcome?:SubmissionOutcome; failure?:{code?:string;message?:string;retryable?:boolean}
  error?:string; message?:string; http_status?:number
  submission_id?:string; analysis_status?:SubmissionStatus; path?:string; screenshot_path?:string; video_path?:string
  analysis_endpoint?:string
}
export type PendingSubmissionDecision = { action:'create_bug'|'reanalyze'; analysisRevision:number; requestId:string; startedAt?:number }
export type SubmissionClientWait = {
  phase:SubmissionStatus; phaseKey:string; startedAt:number; deadlineAt:number; clockOffsetMs:number
  lastCheckedAt?:number; syncError?:string
}
export type SubmissionRetryPayload =
  | {
      kind:'screenshot'
      screenshotPath:string
      templateId:string
      promptTitle:string
      systemPrompt:string
      additionalContext:string
      supplementalImages:SupplementalImage[]
    }
  | {
      kind:'device_log'
      deviceSerial:string
      deviceName:string
      recordId:string
      sessionId:string
      sessionPath:string
      defectSecond:number
      recordingRadius:5|10|15|30
      templateId:string
      promptTitle:string
      systemPrompt:string
      additionalContext:string
      previousSubmissionId:string
      supplementalImages:SupplementalImage[]
      includeDefectFrame:boolean
      precondition?:SubmissionPrecondition|null
    }
  | {
      kind:'pc_log'
      options:PcSubmissionOptions
    }
export type SubmissionTask = { response:SubmissionResponse; feature:string; sessionPath:string; operationId:string; updatedAt:number; pendingDecision?:PendingSubmissionDecision; clientWait?:SubmissionClientWait; retryPayload?:SubmissionRetryPayload }
export type SubmissionDraft = {
  recordId:string; sessionPath:string; defectSecond:number; radius:5|10|15|30
  templateId:string; systemPrompt:string; additionalContext:string
  supplementalImages:SupplementalImage[]; includeDefectFrame?:boolean
  precondition?:SubmissionPrecondition|null; updatedAt:number
}
export type NoTicketDetail = { recordId:string; title:string; startedAt:string; response:SubmissionResponse }
export type EditorInteraction = { kind:'select'|'move'|'resize'|'draw'; origin:Point; selection:Selection|null; handle?:string }
export type HotkeyFieldKey = 'hotkey'|'ai_submission_hotkey'|'screenshot_hotkey'|'clipboard_hotkey'
/** 桌面端日志分析与提单相关类型 */
export type PcAppStatus = {ok:boolean; state:'found'|'not_installed'|'log_missing'|'unavailable'; name:string; install_dir:string; log_dir:string; message:string}
export type PcAppDetails = {ok:boolean; state:'found'|'not_installed'|'unavailable'; app_id:string; name:string; install_dir:string; executable_path:string; process_id:number; process_state:'running'|'not_running'|'unknown'; product_name:string; display_version:string; file_version:string; product_version:string; windows_version:string; windows_build:string; architecture:string; message:string}
export type PcSoftware = {id:string; name:string; target_name:string; prompt_template_id?:string}
export type PcZentaoProduct = {id:string; name:string}
export type PcZentaoUser = {account:string; name:string}
export type PcLogFile = {id:string; name:string; date:string; size_bytes:number; modified_at:string}
export type PcLogPreviewLine = {time:string; level:string; message:string}
export type PcLogPreview = {ok:boolean; message:string; snapshot_id:string; from:string; to:string; source_bytes:number; excerpt_bytes:number; record_count:number; collapsed_count:number; lines:PcLogPreviewLine[]}
export type PcSubmissionOptions = {app_id:string; file_id:string; snapshot_id:string; template_name:string; project_name:string; system_prompt:string; additional_context:string; supplemental_images:Array<{path:string;role:SupplementalImageRole}>}
/** 主窗口一级导航与设置分区 */
export type MainTab = 'settings'|'device'|'aether'|'pc-desktop'
export type AppTab = MainTab|'clipboard'|'screenshot'
export type SettingsSection = 'appearance'|'hotkeys'|'zentao'|'system'
export type MainViewState = { tab:MainTab; settingsSection:SettingsSection }

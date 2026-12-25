using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Iris.Native
{
    /// <summary>
    /// Iris 原生主窗体：负责托管主 WebView2 与注入 JS 桥、无边框窗口缩放与 Acrylic 材质、
    /// 全局热键/托盘/剪贴板监听、Aether 独立 WebView、独立弹窗生命周期以及跨服务通知协调。
    /// </summary>
    internal sealed class MainForm : Form
    {
        private const int HotkeyMain = 100;
        private const int HotkeyScreenshot = 101;
        private const int HotkeyClipboard = 102;
        private const int HotkeyAiSubmission = 103;
        private const int OriginalMainWindowWidth = 920;
        private const int OriginalMainWindowHeight = 680;
        private const int PreviousMainWindowWidth = 1104;
        private const int PreviousMainWindowHeight = 816;
        private const int DefaultMainWindowWidth = MainWindowGeometry.DefaultWidth;
        private static readonly int DefaultMainWindowHeight = MainWindowGeometry.HeightForWidth(DefaultMainWindowWidth);
        private const int WmPowerBroadcast = 0x0218;
        private const int WmClipboardUpdate = 0x031D;
        private const int PowerResumeAutomatic = 0x0012;
        private const int WmSysCommand = 0x0112;
        private const int ScMinimize = 0xF020;
        private const int AetherPreferredViewportWidth = 1280;
        private const string AetherUrl = "http://192.168.2.85/#jobs";
        // 提单请求已将缺陷帧上传至服务端；一旦请求被受理，供系统查看器使用的本地快照即可删除。
        private static readonly HashSet<string> BackgroundRpcMethods = new HashSet<string>(new[]
        {
            "validate_zentao_config", "save_zentao_config", "install_environment_tool",
            "uninstall_environment_tool", "get_ios_patch_status", "install_ios_patch", "uninstall_ios_patch",
            "get_ios_hotspot_status", "set_ios_log_only_mode",
            "stage_submission_image", "discard_staged_submission_image",
            "save_screenshot", "copy_screenshot", "get_android_devices", "get_device_tool_state",
            "get_environment_status", "start_external_scrcpy", "stop_external_scrcpy",
            "get_screenshot_history", "get_screenshot_history_item", "delete_screenshot_history",
            "get_pc_app_status", "get_pc_app_details", "get_pc_log_files", "preview_pc_log_excerpt",
            "submit_pc_log_analysis", "get_pc_log_analysis", "get_iris_projects",
            "get_pc_zentao_products", "get_pc_zentao_users", "reanalyze_pc_log_analysis",
            "confirm_pc_log_analysis", "start_android_monitor", "get_theme_packages",
            "get_online_themes", "install_online_theme", "check_for_update",
            "get_release_latest", "get_release_history", "get_release_detail",
            "get_release_download_state", "download_release", "install_release",
            "check_zentao_session", "reconnect_zentao_session", "device_asset_request",
            "get_android_device_info", "get_android_device_imeis", "get_android_submission_precondition",
            "get_android_log_apps", "get_android_log_records", "delete_android_log_records",
            "clear_device_cache", "open_monitor_frame", "open_submission_image",
            "prepare_android_log_record_analysis", "toggle_android_screen_power",
            "submit_android_monitor_ai_analysis", "submit_android_log_record_ai_analysis",
            "submit_screenshot_ai_analysis", "get_android_monitor_analysis",
            "confirm_android_monitor_analysis", "confirm_android_monitor_bug", "stop_android_monitor"
        }, StringComparer.Ordinal);
        private static readonly HashSet<string> SubmissionMethods = new HashSet<string>(StringComparer.Ordinal)
        {
            "submit_android_monitor_ai_analysis",
            "submit_android_log_record_ai_analysis",
            "submit_screenshot_ai_analysis"
        };

        private const string BridgeScript = @"(function(){
if(window.irisNative&&window.irisNative.api)return;
var pending={},sequence=0;
function invoke(method,args){return new Promise(function(resolve,reject){var id=String(++sequence);pending[id]={resolve:resolve,reject:reject};window.chrome.webview.postMessage({kind:'rpc',id:id,method:method,args:args});});}
var api=new Proxy({}, {get:function(target,method){if(method==='then')return undefined;return function(){return invoke(String(method),Array.prototype.slice.call(arguments));};}});
window.irisNative={api:api};
window.chrome.webview.addEventListener('message',function(event){var message=event.data||{};if(message.kind!=='rpc-result')return;var task=pending[String(message.id)];if(!task)return;delete pending[String(message.id)];if(message.ok)task.resolve(message.result);else task.reject(new Error(message.error||'Native API error'));});
function markNative(){if(document.documentElement)document.documentElement.classList.add('native-host');}
markNative();document.addEventListener('DOMContentLoaded',markNative,{once:true});
var isMainWindow=!/[?&]dialog=/.test(location.search||'');
var resizeCursors={1:'ew-resize',2:'ew-resize',3:'ns-resize',4:'nwse-resize',5:'nesw-resize',6:'ns-resize',7:'nesw-resize',8:'nwse-resize'};
function canResizeMain(){if(!isMainWindow)return false;var shell=document.querySelector('.app-shell');if(!shell)return false;if(shell.classList.contains('window-fullscreen')||shell.classList.contains('clipboard-popup')||shell.classList.contains('dialog-shell'))return false;if(document.querySelector('.screenshot-overlay'))return false;return true;}
function hitResizeEdge(x,y,target){if(!canResizeMain())return 0;var w=window.innerWidth||0,h=window.innerHeight||0;if(w<=0||h<=0)return 0;var b=6,c=14;var nearLeft=x>=0&&x<b,nearRight=x<=w&&x>=w-b,nearTop=y>=0&&y<b,nearBottom=y<=h&&y>=h-b;if(!nearLeft&&!nearRight&&!nearTop&&!nearBottom)return 0;var interactive=target&&target.closest&&target.closest('button,input,select,textarea,a,[role=button]');if(interactive){var tight=3;if(!(x<tight||x>=w-tight||y<tight||y>=h-tight))return 0;}var left=nearLeft||(x<c&&(nearTop||nearBottom));var right=nearRight||(x>=w-c&&(nearTop||nearBottom));var top=nearTop||(y<c&&(nearLeft||nearRight));var bottom=nearBottom||(y>=h-c&&(nearLeft||nearRight));if(top&&left)return 4;if(top&&right)return 5;if(bottom&&left)return 7;if(bottom&&right)return 8;if(left)return 1;if(right)return 2;if(top)return 3;if(bottom)return 6;return 0;}
function setResizeCursor(edge){var root=document.documentElement;if(!root)return;var next=edge?resizeCursors[edge]||'':'';if(next){if(root.dataset.resizeCursor!==next)root.dataset.resizeCursor=next;}else if(root.dataset.resizeCursor){delete root.dataset.resizeCursor;}}
if(isMainWindow){
document.addEventListener('pointermove',function(event){if(event.buttons&1){if(!document.querySelector('.app-shell.window-resizing'))setResizeCursor(0);return;}setResizeCursor(hitResizeEdge(event.clientX,event.clientY,event.target));},{passive:true,capture:true});
document.addEventListener('pointerleave',function(){setResizeCursor(0);},{passive:true});
window.addEventListener('blur',function(){setResizeCursor(0);});
document.addEventListener('pointerdown',function(event){if(event.button!==0||event.isPrimary===false)return;var edge=hitResizeEdge(event.clientX,event.clientY,event.target);if(!edge)return;setResizeCursor(edge);event.preventDefault();event.stopPropagation();window.chrome.webview.postMessage({kind:'window:resize',edge:edge});},true);
}
document.addEventListener('pointerdown',function(event){var region=event.target&&event.target.closest?event.target.closest('.native-drag-region'):null;if(!region||event.target.closest('button,input,select,textarea,a,[role=button]'))return;event.preventDefault();event.stopPropagation();window.chrome.webview.postMessage('window:drag');});
setTimeout(function(){window.dispatchEvent(new Event('irisready'));},0);
})();";

        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly WebView2 browser;
        private WebView2 aetherBrowser;
        private CoreWebView2Environment webViewEnvironment;
        private WebViewDiagnostics webViewDiagnostics;
        private ChromiumGpuLog chromiumGpuLog;
        private string frontendDirectory;
        private readonly Dictionary<string, WebViewDialogForm> webViewDialogs =
            new Dictionary<string, WebViewDialogForm>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, Dictionary<string, object>> webViewDialogContexts =
            new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, string> webViewDialogParents =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private readonly HashSet<string> webViewDialogResultSent =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private readonly ConfigStore config;
        private readonly ClipboardService clipboard;
        private readonly ScreenshotService screenshot;
        private readonly LauncherService launcher;
        private readonly AndroidDeviceService devices;
        private readonly UpdateService updates;
        private readonly ReleaseArtifactService releases;
        private readonly PcLogService pcLogs;
        private readonly ApiRouter router;
        private readonly IPlatformServices platform;
        private readonly System.Windows.Forms.Timer clipboardTimer;
        private readonly System.Windows.Forms.Timer updateRestartTimer;
        private int themeWarmupQueued;
        private System.Windows.Forms.Timer themeWarmupTimer;
        private System.Windows.Forms.Timer screenshotPreloadTimer;
        private int activeRpcCalls;
        private DateTime processRecoveryWindowStart = DateTime.MinValue;
        private int processRecoveryCount;
        private readonly System.Windows.Forms.Timer deviceNotificationTimer;
        private readonly WindowsAcrylicBackdrop backdrop = new WindowsAcrylicBackdrop();
        private readonly System.Windows.Forms.Timer aetherDisposeTimer;
        private readonly bool showOnReady;
        private readonly bool selfTest;
        private readonly bool packagedApplication;
        private NotifyIcon trayIcon;
        private FloatingCapsuleForm floatingCapsule;
        private bool deviceMonitorActive;
        private bool deviceRecordingActive;
        private int trackedAnalyzingCount;
        private int trackedPendingConfirmationCount;
        private IDesktopNotificationService feedbackNotifications;
        private IDesktopNotificationService deviceNotifications;
        private bool notificationServiceUnavailable;
        private DeviceConnectionNotifications deviceConnectionNotifications;
        private bool ready;
        private static readonly uint CurrentProcessId = (uint)Process.GetCurrentProcess().Id;
        private bool? reportedWindowVisibility;
        private bool? reportedAppFocused;
        private bool? reportedWindowResizing;
        private long windowVisibilityRevision;
        private bool quitting;
        private bool clipboardListenerRegistered;
        private IntPtr clipboardReturnWindow = IntPtr.Zero;
        private bool screenshotActive;
        private Dictionary<string, object> pendingScreenshot;
        private ScreenshotCapture pendingScreenshotCapture;
        private Stopwatch screenshotStartupTimer;
        private string activeView = "settings";
        private bool mainWindowShown;
        private bool fullScreen;
        private bool separateScreenMode;
        private int phoneToolsActivated;
        private bool nativeBackdropActive;
        private bool nativeWindowMoveActive;
        private bool startupActivationRequested;
        private bool deviceToolsActivationRequested;
        private double fullScreenScale = 1.0;
        private double currentAppliedTotalScale = 1.0;
        private double currentUiZoomFactor = 1.0;
        private Rectangle windowedBounds;
        private Rectangle fullScreenBounds;
        private Rectangle minimizedMainBounds;
        private WindowTransitionForm windowTransition;
        private string windowTransitionId = "";
        private int mainResizeEdge;
        private Point mainResizeStartPoint;
        private Rectangle mainResizeStartBounds;
        private bool mainWindowResizing;
        private int mainResizeLastTick;
        private Rectangle mainResizePendingBounds;
        private bool mainResizeHasPendingBounds;
        private bool mainResizeBackdropSuspended;
        private Rectangle aetherResizeStartBounds;
        private double aetherResizeStartZoom;
        private Size sizeMoveStartSize;

        internal bool DialogDevToolsEnabled { get { return ConfigBool("dev_mode", false); } }
        internal string DialogDeviceOutputDirectory { get { return devices.OutputDirectory; } }
        internal string DialogClipboardImageDirectory { get { return clipboard.ImageDirectory; } }
        internal string DialogScreenshotOutputDirectory { get { return screenshot.OutputDirectory; } }

        private Func<bool> confirmUpdateStartup;
        private bool awaitingUpdateStartup;
        private readonly bool previewUpdate;

        internal MainForm(bool showAfterLoad, bool runSelfTest, bool isPackagedApplication,
            IPlatformServices platformServices, Func<bool> confirmUpdate = null, bool previewUpdateBanner = false)
        {
            if (platformServices == null) throw new ArgumentNullException("platformServices");
            platform = platformServices;
            showOnReady = showAfterLoad;
            selfTest = runSelfTest;
            packagedApplication = isPackagedApplication;
            confirmUpdateStartup = confirmUpdate;
            awaitingUpdateStartup = confirmUpdate != null;
            previewUpdate = previewUpdateBanner && !runSelfTest && !awaitingUpdateStartup;
            string root = AppDomain.CurrentDomain.BaseDirectory;
            config = new ConfigStore(Path.Combine(root, "config.json"),
                previewUpdate ? Path.Combine(root, "preview-data") : platform.Paths.UserDataDirectory);
            config.RemoveKeys("update_endpoint", "update_manifest_url", "auto_check_updates");
            Dictionary<string, object> startupConfig = config.Get();
            object rawSceneTheme;
            string startupSceneTheme = JsonUtil.StringValue(
                startupConfig.TryGetValue("scene_theme", out rawSceneTheme) ? rawSceneTheme : null, "none");
            themePackages = new ThemePackageCatalog(
                Path.Combine(root, "frontend", "dist"),
                Path.Combine(config.UserDirectory, "themes"),
                startupSceneTheme);
            onlineThemes = new OnlineThemeService(themePackages.Bundles, NotifyThemePackagesChanged);
            object rawStartTab;
            phoneToolsActivated = previewUpdate || String.Equals(
                JsonUtil.StringValue(startupConfig.TryGetValue("default_start_tab", out rawStartTab) ? rawStartTab : null, "device"),
                "pc-desktop", StringComparison.OrdinalIgnoreCase) ? 0 : 1;
            MigrateMainWindowSize();
            MigrateDefaultFontSizes();
            clipboard = new ClipboardService(config);
            screenshot = new ScreenshotService(config, platform.Paths.DefaultScreenshotDirectory);
            launcher = new LauncherService(platform);
            devices = new AndroidDeviceService(ResolveAnalysisEndpoint(), platform, phoneToolsActivated != 0);
            devices.ExternalScrcpyExited += OnExternalScrcpyExited;
            devices.RecordingInterrupted += OnRecordingInterrupted;
            devices.DeviceConnectionChanged += NotifyDeviceConnectionState;
            devices.DeviceRecordingStarted += OnDeviceRecordingStarted;
            devices.EnvironmentInstallProgress += delegate(Dictionary<string, object> progress)
            {
                if (progress == null) return;
                Dictionary<string, object> payload = new Dictionary<string, object>(progress);
                payload["kind"] = "environment-install-progress";
                PostScreenMirrorMessage(payload);
            };
            devices.DevicesChanged += delegate(Dictionary<string, object> message)
            {
                message["kind"] = "android-devices-changed";
                PostScreenMirrorMessage(message);
            };
            devices.DeviceTasksChanged += delegate(Dictionary<string, object> state)
            {
                bool monitorActive = false;
                bool recordingActive = false;
                if (state != null)
                {
                    Dictionary<string, object> monitor = Get(state, "monitor") as Dictionary<string, object>;
                    Dictionary<string, object> recording = Get(state, "recording") as Dictionary<string, object>;
                    monitorActive = monitor != null && JsonUtil.BoolValue(Get(monitor, "active"), false);
                    recordingActive = recording != null && JsonUtil.BoolValue(Get(recording, "active"), false);
                }
                UpdateDeviceActivityIndicators(monitorActive, recordingActive);
                PostRawScreenMirrorJson(serializer.Serialize(new Dictionary<string, object>
                {
                    { "kind", "device-tools-changed" },
                    { "state", state }, { "external_scrcpy", state["external_scrcpy"] }
                }), true);
                PublishWorkflowEvent(new Dictionary<string, object> {
                    { "kind", "device-log-records-changed" }, { "device_serial", "" }
                });
            };
            updates = new UpdateService(platform.Paths, ResolveUpdateEndpoint);
            updates.StateChanged += OnUpdateStateChanged;
            updateRestartTimer = new System.Windows.Forms.Timer { Interval = 30000 };
            updateRestartTimer.Tick += delegate { TryRestartForIdleUpdate(); };
            releases = new ReleaseArtifactService(platform.Paths, devices);
            pcLogs = new PcLogService(new WindowsInstalledAppLocator(),
                Path.Combine(platform.Paths.LocalDataDirectory, "PcLogSnapshots"),
                Path.Combine(config.UserDirectory, "submission_images"));
            router = new ApiRouter(this, config, clipboard, screenshot, launcher, devices, updates,
                releases, platform.Desktop, pcLogs);

            Text = previewUpdate ? "Iris - 更新预览" : "Iris";
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            // 按主屏 DPI 与当前界面缩放档位将逻辑窗口尺寸换算为物理像素。
            Screen initialScreen = Screen.PrimaryScreen;
            double initialDpi = DisplayScale.GetDpiScaleForScreen(initialScreen);
            double initialZoom = ResolveUiZoomForScreen(initialScreen, initialDpi);
            double initialTotalScale = DisplayScale.TotalScale(initialDpi, initialZoom);
            currentAppliedTotalScale = initialTotalScale;
            int initialLogicalWidth = JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth);
            Size initialSize = MainWindowGeometry.FitLogicalSize(initialLogicalWidth, initialScreen.WorkingArea, initialTotalScale);
            Size = initialSize;
            currentUiZoomFactor = MainWindowGeometry.ResolveProportionalZoom(initialSize.Width, initialDpi);
            MinimumSize = MainWindowGeometry.MinimumFor(initialScreen.WorkingArea, initialTotalScale);
            BackColor = Color.FromArgb(20, 23, 34);
            Opacity = 0;
            ShowInTaskbar = false;
            KeyPreview = true;

            browser = new WebView2();
            browser.Dock = DockStyle.Fill;
            browser.DefaultBackgroundColor = Color.Transparent;
            Controls.Add(browser);

            clipboardTimer = new System.Windows.Forms.Timer();
            clipboardTimer.Interval = 650;
            clipboardTimer.Tick += delegate { PollClipboard(); };
            deviceNotificationTimer = new System.Windows.Forms.Timer { Interval = 250 };
            deviceNotificationTimer.Tick += delegate
            {
                if (deviceConnectionNotifications != null) deviceConnectionNotifications.Tick();
                SyncDeviceNotificationTimer();
            };

            aetherDisposeTimer = new System.Windows.Forms.Timer();
            aetherDisposeTimer.Interval = 30000;
            aetherDisposeTimer.Tick += delegate
            {
                aetherDisposeTimer.Stop();
                if (quitting || String.Equals(activeView, "aether", StringComparison.Ordinal)) return;
                DisposeAetherBrowser();
            };

            Shown += async delegate { await InitializeWebViewAsync(); };
            VisibleChanged += delegate
            {
                NotifyWindowVisibility();
            };
            Resize += delegate { NotifyWindowVisibility(); };
            FormClosing += OnFormClosing;
            SystemEvents.PowerModeChanged += OnPowerModeChanged;
        }

        protected override void OnPaintBackground(PaintEventArgs args)
        {
            if (nativeBackdropActive)
            {
                args.Graphics.Clear(Color.Transparent);
                return;
            }
            base.OnPaintBackground(args);
        }

        internal bool PackagedApplication { get { return packagedApplication; } }
        internal bool ScreenshotActive { get { return screenshotActive; } }
        private IntPtr mainWindowHandle;
        internal IntPtr MainWindowHandle { get { return mainWindowHandle; } }

        internal bool IsIrisAppForeground()
        {
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            if (foreground == IntPtr.Zero) return false;
            if (IsHandleCreated && foreground == Handle) return true;
            uint pid;
            NativeMethods.GetWindowThreadProcessId(foreground, out pid);
            return pid == CurrentProcessId;
        }

        internal Dictionary<string, object> GetWindowVisibility()
        {
            return GetWindowVisibility(null);
        }

        private Dictionary<string, object> GetWindowVisibility(bool? appFocusedOverride)
        {
            bool visible = Visible && WindowState != FormWindowState.Minimized;
            bool appFocused = appFocusedOverride.HasValue ? appFocusedOverride.Value : IsIrisAppForeground();
            bool resizing = mainWindowResizing;
            if (reportedWindowVisibility != visible || reportedAppFocused != appFocused || reportedWindowResizing != resizing)
            {
                reportedWindowVisibility = visible;
                reportedAppFocused = appFocused;
                reportedWindowResizing = resizing;
                windowVisibilityRevision++;
            }
            return new Dictionary<string, object>
            {
                { "ok", true }, { "visible", visible }, { "app_focused", appFocused }, { "resizing", resizing }, { "revision", windowVisibilityRevision }
            };
        }

        private void NotifyWindowVisibility(bool? appFocusedOverride = null)
        {
            if (!IsHandleCreated || quitting) return;
            long previous = windowVisibilityRevision;
            Dictionary<string, object> state = GetWindowVisibility(appFocusedOverride);
            if (previous == windowVisibilityRevision) return;
            state["kind"] = "host-visibility-changed";
            PostScreenMirrorMessage(state);
        }

        internal void NotifyAppActivationChanged(bool active)
        {
            if (quitting || IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { NotifyWindowVisibility(active); })); }
                catch { }
                return;
            }
            NotifyWindowVisibility(active);
        }

        internal string AnalysisEndpointSelection
        {
            get
            {
                object raw;
                Dictionary<string, object> value = config.Get();
                string mode = value.TryGetValue("analysis_endpoint_mode", out raw)
                    ? JsonUtil.StringValue(raw, "auto").Trim().ToLowerInvariant()
                    : "auto";
                return mode == "local" || mode == "online" ? mode : "auto";
            }
        }

        internal string AnalysisEndpointEffectiveMode
        {
            get
            {
                string selected = AnalysisEndpointSelection;
                return selected == "auto" ? (packagedApplication ? "online" : "local") : selected;
            }
        }

        internal string AnalysisEndpoint { get { return devices.AnalysisEndpoint; } }

        internal void ReloadAnalysisEndpoint()
        {
            devices.SetAnalysisEndpoint(ResolveAnalysisEndpoint());
            updates.RescheduleBackgroundCheck();
        }

        private string ResolveAnalysisEndpoint()
        {
            return AnalysisEndpointEffectiveMode == "online"
                ? PhoneMonitorService.OnlineSubmissionEndpoint
                : PhoneMonitorService.LocalSubmissionEndpoint;
        }

        internal string UiScaleSetting
        {
            get
            {
                return DisplayScale.NormalizeUiScaleSetting(
                    JsonUtil.StringValue(ConfigValue("ui_scale"), DisplayScale.DefaultUiScale));
            }
        }

        internal double ResolveUiZoomForScreen(Screen screen, double dpiScale)
        {
            Screen target = screen ?? Screen.PrimaryScreen;
            return DisplayScale.ResolveZoomFactor(UiScaleSetting, target.WorkingArea, dpiScale);
        }

        internal double ResolveUiZoomForWindow(IntPtr hwnd, Screen fallbackScreen)
        {
            Screen target = fallbackScreen ?? Screen.PrimaryScreen;
            double dpi = hwnd != IntPtr.Zero
                ? DisplayScale.GetDpiScaleForWindow(hwnd)
                : DisplayScale.GetDpiScaleForScreen(target);
            return ResolveUiZoomForScreen(target, dpi);
        }

        internal double EffectiveUiScale
        {
            get
            {
                return ResolveUiZoomForWindow(
                    IsHandleCreated ? Handle : IntPtr.Zero,
                    IsHandleCreated ? Screen.FromControl(this) : Screen.PrimaryScreen);
            }
        }

        private double ResolveTotalScaleForScreen(Screen screen)
        {
            Screen target = screen ?? Screen.PrimaryScreen;
            double dpi = DisplayScale.GetDpiScaleForScreen(target);
            double zoom = ResolveUiZoomForScreen(target, dpi);
            return DisplayScale.TotalScale(dpi, zoom);
        }

        private double CurrentViewToPhysicalScale()
        {
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(Screen.PrimaryScreen);
            double zoom = currentUiZoomFactor > 0 ? currentUiZoomFactor : 1.0;
            if (browser != null && !browser.IsDisposed && browser.CoreWebView2 != null && browser.ZoomFactor > 0)
                zoom = browser.ZoomFactor;
            return DisplayScale.TotalScale(dpi, zoom);
        }

        private void ApplyMainUiZoom(double zoom)
        {
            currentUiZoomFactor = Math.Max(0.5, zoom);
            if (browser != null && !browser.IsDisposed && browser.CoreWebView2 != null &&
                Math.Abs(browser.ZoomFactor - currentUiZoomFactor) > 0.001)
            {
                try { browser.ZoomFactor = currentUiZoomFactor; }
                catch { }
            }
        }

        private double ResolveMainWindowZoom(int physicalWidth, Screen screen, double dpiScale)
        {
            if (fullScreen)
                return ResolveUiZoomForScreen(screen, dpiScale);
            if (physicalWidth > 0)
                return MainWindowGeometry.ResolveProportionalZoom(physicalWidth, dpiScale);
            return ResolveUiZoomForScreen(screen, dpiScale);
        }

        private void ApplyMainWindowProportionalZoom(int physicalWidth, Screen screen, double dpiScale)
        {
            ApplyMainUiZoom(ResolveMainWindowZoom(physicalWidth, screen, dpiScale));
        }

        private void ApplyMainWindowProportionalZoom()
        {
            Screen screen = IsHandleCreated ? Screen.FromControl(this) : Screen.PrimaryScreen;
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(screen);
            ApplyMainWindowProportionalZoom(Width, screen, dpi);
        }

        internal void ReloadUiScale()
        {
            if (quitting || IsDisposed) return;
            Screen screen = IsHandleCreated ? Screen.FromControl(this) : Screen.PrimaryScreen;
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(screen);
            double nextZoom = ResolveUiZoomForScreen(screen, dpi);
            double nextTotalScale = DisplayScale.TotalScale(dpi, nextZoom);
            if (!fullScreen && !IsMainWindowIconic() && WindowState == FormWindowState.Normal && IsHandleCreated)
            {
                int logicalWidth = JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth);
                Size nextSize = MainWindowGeometry.FitLogicalSize(logicalWidth, screen.WorkingArea, nextTotalScale);
                Point center = new Point(Left + Width / 2, Top + Height / 2);
                Rectangle area = screen.WorkingArea;
                Rectangle nextBounds = new Rectangle(
                    Math.Max(area.Left, Math.Min(center.X - nextSize.Width / 2, area.Right - nextSize.Width)),
                    Math.Max(area.Top, Math.Min(center.Y - nextSize.Height / 2, area.Bottom - nextSize.Height)),
                    nextSize.Width, nextSize.Height);
                currentAppliedTotalScale = nextTotalScale;
                MinimumSize = MainWindowGeometry.MinimumFor(area, nextTotalScale);
                Bounds = nextBounds;
                if (CanRecordWindowedBounds(Bounds)) windowedBounds = Bounds;
                SyncBrowserBounds();
                ApplyMainWindowProportionalZoom(Bounds.Width, screen, dpi);
            }
            else
            {
                currentAppliedTotalScale = nextTotalScale;
                ApplyMainUiZoom(nextZoom);
            }
            foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
            {
                try { dialog.ReloadUiScale(); }
                catch { }
            }
            NativeLog.Write("ui scale applied setting=" + UiScaleSetting +
                " dpi=" + dpi.ToString("0.##") + " zoom=" + currentUiZoomFactor.ToString("0.##"));
        }

        private string ResolveUpdateEndpoint()
        {
            if (AnalysisEndpointEffectiveMode == "online")
            {
                string configuredEndpoint = UpdateService.ResolveEndpoint(
                    Environment.GetEnvironmentVariable("IRIS_UPDATE_SERVICE_URL"));
                if (configuredEndpoint.StartsWith("https://", StringComparison.Ordinal))
                    return configuredEndpoint;
            }
            return UpdateService.ResolveEndpoint(AnalysisEndpoint);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            backdrop.Reset();
            base.OnHandleCreated(e);
            mainWindowHandle = Handle;
            try { clipboardListenerRegistered = NativeMethods.AddClipboardFormatListener(Handle); }
            catch { clipboardListenerRegistered = false; }
            SyncClipboardTimer();
            // 原生窗口创建后立即注册全局热键；WebView2 初始化耗时较长，避免冷启动加载期间丢失首次快捷键唤醒。
            ReloadHotkeys();
            ApplyCurrentBackdrop();
            if (WindowsAcrylicBackdrop.WindowsBuild >= 22000)
            {
                // 主页面自行提供圆角表面；同步抑制 Windows 11 残留的 1 像素 DWM 默认边框。
                int noBorder = -2; // 对应 DWMWA_COLOR_NONE
                NativeMethods.DwmSetWindowAttribute(Handle, 34, ref noBorder, sizeof(int));
            }
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (clipboardListenerRegistered)
            {
                try { NativeMethods.RemoveClipboardFormatListener(Handle); } catch { }
                clipboardListenerRegistered = false;
            }
            backdrop.Reset();
            nativeBackdropActive = false;
            nativeWindowMoveActive = false;
            mainResizeEdge = 0;
            mainWindowResizing = false;
            mainResizeHasPendingBounds = false;
            mainResizeBackdropSuspended = false;
            mainWindowHandle = IntPtr.Zero;
            base.OnHandleDestroyed(e);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            SyncBrowserBounds();
        }

        private void SyncBrowserBounds()
        {
            if (browser == null || browser.IsDisposed || browser.Disposing || IsDisposed || Disposing ||
                WindowState == FormWindowState.Minimized) return;
            // 无边框自绘窗口改变客户区时不会触发原生最大化布局过程；全屏 RPC 返回前先手动同步子控件边界。
            if (browser.Bounds != ClientRectangle) browser.Bounds = ClientRectangle;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                // 保留自定义标题栏的同时，允许资源管理器通过任务栏按钮最小化和恢复主窗口。
                const int WsSysMenu = 0x00080000;
                const int WsMinimizeBox = 0x00020000;
                // 即使处理了 WM_NCCALCSIZE，WS_THICKFRAME 仍会在 Acrylic 上绘制 7px DWM 边框；改由下方自定义边缘命中完成缩放。
                value.Style |= WsSysMenu | WsMinimizeBox;
                return value;
            }
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == 0x007E && !quitting) // WM_DISPLAYCHANGE
            {
                long dimensions = message.LParam.ToInt64();
                NativeLog.Event("webview.display.changed", new {
                    width = dimensions & 0xFFFF, height = (dimensions >> 16) & 0xFFFF,
                    bitsPerPixel = message.WParam.ToInt32()
                });
            }
            if (message.Msg == NativeMethods.WM_DPICHANGED && IsHandleCreated && !quitting)
            {
                int newDpi = message.WParam.ToInt32() & 0xFFFF;
                NativeLog.Event("webview.dpi.changed", new { newDpi });
                double newDpiScale = newDpi > 0
                    ? Math.Max(1.0, newDpi / 96.0)
                    : DisplayScale.GetDpiScaleForWindow(Handle);
                NativeMethods.NativeRect suggested = (NativeMethods.NativeRect)Marshal.PtrToStructure(
                    message.LParam, typeof(NativeMethods.NativeRect));
                Rectangle suggestedRect = Rectangle.FromLTRB(
                    suggested.Left, suggested.Top, suggested.Right, suggested.Bottom);
                Screen screen = Screen.FromRectangle(suggestedRect);
                double newZoom = ResolveUiZoomForScreen(screen, newDpiScale);
                double newTotalScale = DisplayScale.TotalScale(newDpiScale, newZoom);
                double previousTotalScale = currentAppliedTotalScale > 0 ? currentAppliedTotalScale : newTotalScale;
                currentAppliedTotalScale = newTotalScale;
                if (!fullScreen && !IsMainWindowIconic() && WindowState == FormWindowState.Normal)
                {
                    int logicalWidth = MainWindowGeometry.UnscaleWidth(Width, previousTotalScale);
                    Rectangle area = screen.WorkingArea;
                    Size targetSize = MainWindowGeometry.FitLogicalSize(logicalWidth, area, newTotalScale);
                    Point center = new Point(
                        suggestedRect.Left + suggestedRect.Width / 2,
                        suggestedRect.Top + suggestedRect.Height / 2);
                    Rectangle targetBounds = new Rectangle(
                        Math.Max(area.Left, Math.Min(center.X - targetSize.Width / 2, area.Right - targetSize.Width)),
                        Math.Max(area.Top, Math.Min(center.Y - targetSize.Height / 2, area.Bottom - targetSize.Height)),
                        targetSize.Width, targetSize.Height);
                    MinimumSize = MainWindowGeometry.MinimumFor(area, newTotalScale);
                    Bounds = targetBounds;
                    if (CanRecordWindowedBounds(Bounds)) windowedBounds = Bounds;
                    SyncBrowserBounds();
                    ApplyMainWindowProportionalZoom(Bounds.Width, screen, newDpiScale);
                    ApplyCurrentBackdrop();
                }
                else
                {
                    ApplyMainUiZoom(newZoom);
                }
                message.Result = IntPtr.Zero;
                return;
            }
            if (message.Msg == NativeMethods.WM_ACTIVATEAPP && IsHandleCreated && !quitting)
                NotifyAppActivationChanged(message.WParam != IntPtr.Zero);
            if(message.Msg==0x001A && ready && !quitting) // WM_SETTINGCHANGE：监听系统无障碍/对比度偏好变化
            {
                BeginInvoke(new Action(delegate {
                    if(quitting)return;
                    ApplyCurrentBackdrop();
                    foreach(WebViewDialogForm dialog in webViewDialogs.Values.ToArray())dialog.ApplyNativeWindowChrome();
                }));
            }
            if (message.Msg == 0x0020 && !fullScreen && WindowState == FormWindowState.Normal) // WM_SETCURSOR
            {
                int edge = mainResizeEdge != 0 ? mainResizeEdge : (message.LParam.ToInt32() & 0xffff) - 9;
                if (edge >= 1 && edge <= 8)
                {
                    ApplyResizeCursor(edge);
                    message.Result = new IntPtr(1);
                    return;
                }
            }
            if (message.Msg == 0x00A1 && !fullScreen && WindowState == FormWindowState.Normal) // WM_NCLBUTTONDOWN
            {
                int edge = message.WParam.ToInt32() - 9;
                if (edge >= 1 && edge <= 8)
                {
                    BeginMainResize(edge, MessagePoint(message.LParam));
                    message.Result = IntPtr.Zero;
                    return;
                }
            }
            if (mainResizeEdge != 0)
            {
                if (message.Msg == 0x0200) // WM_MOUSEMOVE, including outside the window while captured
                {
                    ApplyResizeCursor(mainResizeEdge);
                    UpdateMainResize(Cursor.Position, false);
                    message.Result = IntPtr.Zero;
                    return;
                }
                if (message.Msg == 0x0202 || message.Msg == 0x0215 || message.Msg == 0x001F) // button up / capture lost / cancel mode
                {
                    FinishMainResize(message.Msg == 0x001F);
                    message.Result = IntPtr.Zero;
                    return;
                }
            }
            if (message.Msg == WmSysCommand && (message.WParam.ToInt64() & 0xFFF0L) == 0xF120)
            {
                Rectangle expected = !minimizedMainBounds.IsEmpty ? minimizedMainBounds
                    : (fullScreen ? fullScreenBounds : windowedBounds);
                base.WndProc(ref message);
                FinishMainWindowRestore(expected);
                return;
            }
            if (message.Msg == 0x0083) // WM_NCCALCSIZE, including initial HWND creation: keep custom chrome
            {
                message.Result = IntPtr.Zero;
                return;
            }
            if (message.Msg == 0x0084 && !fullScreen && WindowState == FormWindowState.Normal) // WM_NCHITTEST
            {
                long point = message.LParam.ToInt64();
                Point local = PointToClient(new Point((short)(point & 0xffff), (short)((point >> 16) & 0xffff)));
                const int border = 6;
                bool left = local.X >= 0 && local.X < border;
                bool right = local.X < ClientSize.Width && local.X >= ClientSize.Width - border;
                bool top = local.Y >= 0 && local.Y < border;
                bool bottom = local.Y < ClientSize.Height && local.Y >= ClientSize.Height - border;
                int hit = top && left ? 13 : top && right ? 14 : bottom && left ? 16 : bottom && right ? 17 :
                    left ? 10 : right ? 11 : top ? 12 : bottom ? 15 : 0;
                if (hit != 0) { message.Result = new IntPtr(hit); return; }
            }
            if (message.Msg == 0x0214 && !fullScreen) // WM_SIZING: anchor the opposite edge
            {
                NativeMethods.NativeRect proposed = (NativeMethods.NativeRect)Marshal.PtrToStructure(message.LParam, typeof(NativeMethods.NativeRect));
                Rectangle bounds = Rectangle.FromLTRB(proposed.Left, proposed.Top, proposed.Right, proposed.Bottom);
                Rectangle area = Screen.FromRectangle(bounds).WorkingArea;
                double totalScale = ResolveTotalScaleForScreen(Screen.FromRectangle(bounds));
                MinimumSize = MainWindowGeometry.MinimumFor(area, totalScale);
                bounds = MainWindowGeometry.Resize(bounds, message.WParam.ToInt32(), area, totalScale);
                proposed.Left = bounds.Left; proposed.Top = bounds.Top;
                proposed.Right = bounds.Right; proposed.Bottom = bounds.Bottom;
                Marshal.StructureToPtr(proposed, message.LParam, false);
                message.Result = new IntPtr(1);
                return;
            }
            if (message.Msg == NativeMethods.WM_ENTERSIZEMOVE)
            {
                sizeMoveStartSize = Size;
                SetNativeWindowMoveMode(true);
            }
            else if (message.Msg == NativeMethods.WM_EXITSIZEMOVE)
            {
                SetNativeWindowMoveMode(false);
            }
            else if (message.Msg == NativeMethods.WM_HOTKEY)
            {
                int id = message.WParam.ToInt32();
                if (awaitingUpdateStartup && id != HotkeyMain) return;
                if (id == HotkeyMain) RequestMainWindowActivation();
                else if (id == HotkeyScreenshot) CaptureScreenshot(true);
                else if (id == HotkeyClipboard) ShowClipboardWindow();
                else if (id == HotkeyAiSubmission) ShowAiSubmissionWindow();
            }
            else if (message.Msg == WmPowerBroadcast && message.WParam.ToInt32() == PowerResumeAutomatic)
            {
                ScheduleHotkeyRecovery();
            }
            else if (message.Msg == WmClipboardUpdate)
            {
                PollClipboard();
                message.Result = IntPtr.Zero;
                return;
            }
            else if (message.Msg == WmSysCommand &&
                (message.WParam.ToInt64() & 0xFFF0L) == ScMinimize)
            {
                MinimizeIris();
                message.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref message);
        }

        private static Point MessagePoint(IntPtr value)
        {
            long point = value.ToInt64();
            return new Point((short)(point & 0xffff), (short)((point >> 16) & 0xffff));
        }

        private static void ApplyResizeCursor(int edge)
        {
            Cursor.Current = edge <= 2 ? Cursors.SizeWE : edge == 3 || edge == 6 ? Cursors.SizeNS :
                edge == 4 || edge == 8 ? Cursors.SizeNWSE : Cursors.SizeNESW;
        }

        private void BeginMainResize(int edge, Point screenStartPoint)
        {
            if (quitting || IsDisposed || fullScreen || screenshotActive ||
                WindowState != FormWindowState.Normal || IsMainWindowIconic()) return;
            if (edge < 1 || edge > 8) return;
            if (mainResizeEdge != 0) FinishMainResize(false);

            NativeMethods.ReleaseCapture();
            mainResizeEdge = edge;
            mainResizeStartPoint = screenStartPoint;
            mainResizeStartBounds = Bounds;
            sizeMoveStartSize = Size;
            mainResizePendingBounds = Bounds;
            mainResizeHasPendingBounds = false;
            mainResizeLastTick = Environment.TickCount - 16;

            Screen startScreen = Screen.FromRectangle(Bounds);
            double startTotalScale = ResolveTotalScaleForScreen(startScreen);
            currentAppliedTotalScale = startTotalScale;
            MinimumSize = MainWindowGeometry.MinimumFor(startScreen.WorkingArea, startTotalScale);

            if (aetherBrowser != null && !aetherBrowser.IsDisposed && aetherBrowser.Visible)
            {
                aetherResizeStartBounds = aetherBrowser.Bounds;
                aetherResizeStartZoom = aetherBrowser.ZoomFactor > 0 ? aetherBrowser.ZoomFactor : currentUiZoomFactor;
            }
            else
            {
                aetherResizeStartBounds = Rectangle.Empty;
                aetherResizeStartZoom = 1.0;
            }

            mainWindowResizing = true;
            if (nativeBackdropActive && browser != null && !browser.IsDisposed)
            {
                Color solidBackground = ThemeWindowColor;
                BackColor = solidBackground;
                if (browser.DefaultBackgroundColor != solidBackground)
                    browser.DefaultBackgroundColor = solidBackground;
                mainResizeBackdropSuspended = true;
            }
            Capture = true;
            ApplyResizeCursor(edge);
            SetNativeWindowMoveMode(true);
            NotifyWindowVisibility();
        }

        private void UpdateMainResize(Point currentScreenPoint, bool forceImmediate)
        {
            if (mainResizeEdge == 0) return;
            Rectangle proposed = MainWindowGeometry.Drag(mainResizeStartBounds, mainResizeEdge,
                currentScreenPoint.X - mainResizeStartPoint.X, currentScreenPoint.Y - mainResizeStartPoint.Y);
            Screen targetScreen = Screen.FromRectangle(proposed);
            Rectangle area = targetScreen.WorkingArea;
            double totalScale = ResolveTotalScaleForScreen(targetScreen);
            Rectangle target = MainWindowGeometry.Resize(proposed, mainResizeEdge, area, totalScale);
            mainResizePendingBounds = target;
            mainResizeHasPendingBounds = true;

            int now = Environment.TickCount;
            if (!forceImmediate && unchecked(now - mainResizeLastTick) < 16) return;
            mainResizeLastTick = now;
            mainResizeHasPendingBounds = false;
            ApplyMainResizeBounds(target, targetScreen);
        }

        private void ApplyMainResizeBounds(Rectangle target, Screen targetScreen)
        {
            if (target.Width <= 0 || target.Height <= 0) return;
            Screen effectiveScreen = targetScreen ?? Screen.FromRectangle(target);
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(effectiveScreen);
            bool expanding = target.Width > Bounds.Width;
            // 放大先调高 ZoomFactor 再扩窗，缩小先缩窗再调低 ZoomFactor，避免 WebView2 瞬时算出超大 CSS 视口导致动态主题元素越界。
            if (expanding) ApplyMainWindowProportionalZoom(target.Width, effectiveScreen, dpi);
            if (target != Bounds)
            {
                NativeMethods.SetWindowPos(Handle, IntPtr.Zero, target.X, target.Y, target.Width, target.Height,
                    NativeMethods.SWP_NOZORDER | NativeMethods.SWP_NOACTIVATE);
                SyncBrowserBounds();
            }
            if (!expanding) ApplyMainWindowProportionalZoom(target.Width, effectiveScreen, dpi);

            if (aetherBrowser != null && !aetherBrowser.IsDisposed && aetherBrowser.Visible &&
                !aetherResizeStartBounds.IsEmpty && mainResizeStartBounds.Width > 0)
            {
                double ratio = (double)target.Width / mainResizeStartBounds.Width;
                Rectangle nextAether = NormalizeAetherBounds(new Rectangle(
                    (int)Math.Round(aetherResizeStartBounds.X * ratio),
                    (int)Math.Round(aetherResizeStartBounds.Y * ratio),
                    (int)Math.Round(aetherResizeStartBounds.Width * ratio),
                    (int)Math.Round(aetherResizeStartBounds.Height * ratio)));
                if (aetherBrowser.Bounds != nextAether) aetherBrowser.Bounds = nextAether;
                if (aetherBrowser.CoreWebView2 != null)
                {
                    double nextAetherZoom = Math.Max(MainWindowGeometry.MinProportionalZoom,
                        Math.Min(MainWindowGeometry.MaxProportionalZoom, aetherResizeStartZoom * ratio));
                    if (Math.Abs(aetherBrowser.ZoomFactor - nextAetherZoom) > 0.002)
                    {
                        try { aetherBrowser.ZoomFactor = nextAetherZoom; }
                        catch { }
                    }
                }
            }
        }

        private void FinishMainResize(bool cancel)
        {
            if (mainResizeEdge == 0) return;
            Rectangle finalBounds = cancel
                ? mainResizeStartBounds
                : (mainResizeHasPendingBounds ? mainResizePendingBounds : Bounds);
            mainResizeEdge = 0;
            mainResizeHasPendingBounds = false;
            Capture = false;

            Screen finalScreen = Screen.FromRectangle(finalBounds);
            double finalTotalScale = ResolveTotalScaleForScreen(finalScreen);
            currentAppliedTotalScale = finalTotalScale;
            MinimumSize = MainWindowGeometry.MinimumFor(finalScreen.WorkingArea, finalTotalScale);
            ApplyMainResizeBounds(finalBounds, finalScreen);

            SetNativeWindowMoveMode(false);
            mainWindowResizing = false;
            if (mainResizeBackdropSuspended)
            {
                mainResizeBackdropSuspended = false;
                BeginInvoke(new Action(delegate
                {
                    if (!quitting && !IsDisposed && !mainWindowResizing)
                        ApplyCurrentBackdrop();
                }));
            }
            if (browser != null && !browser.IsDisposed && browser.CoreWebView2 != null)
            {
                try { browser.CoreWebView2.ExecuteScriptAsync("if(document.documentElement)delete document.documentElement.dataset.resizeCursor;"); }
                catch { }
            }
            OnResizeEnd(EventArgs.Empty);
            NotifyWindowVisibility();
        }

        protected override bool ProcessCmdKey(ref Message message, Keys keyData)
        {
            if (mainResizeEdge != 0 && keyData == Keys.Escape)
            {
                FinishMainResize(true);
                return true;
            }
            return base.ProcessCmdKey(ref message, keyData);
        }

        internal bool IsMainWindowIconic()
        {
            return WindowState == FormWindowState.Minimized ||
                (IsHandleCreated && NativeMethods.IsIconic(Handle));
        }

        private bool CanRecordWindowedBounds(Rectangle bounds)
        {
            if (fullScreen || IsMainWindowIconic() || bounds.Width <= 0 || bounds.Height <= 0) return false;
            Rectangle area = Screen.FromRectangle(bounds).WorkingArea;
            double totalScale = ResolveTotalScaleForScreen(Screen.FromRectangle(bounds));
            Size minimum = MainWindowGeometry.MinimumFor(area, totalScale);
            return bounds.Width >= minimum.Width && bounds.Height >= minimum.Height;
        }

        protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified specified)
        {
            if (!fullScreen && !IsMainWindowIconic() && WindowState == FormWindowState.Normal && (specified & BoundsSpecified.Size) != 0)
            {
                bool heightOnly = (specified & BoundsSpecified.Width) == 0 || (width == Width && height != Height);
                int requestedWidth = heightOnly ? (int)Math.Round(height * 8.0 / 5.0) : width;
                Rectangle area = Screen.FromRectangle(new Rectangle(x, y, Math.Max(1, width), Math.Max(1, height))).WorkingArea;
                double totalScale = currentAppliedTotalScale > 0
                    ? currentAppliedTotalScale
                    : ResolveTotalScaleForScreen(Screen.FromRectangle(area));
                Size size = MainWindowGeometry.FitPhysicalSize(requestedWidth, area, totalScale);
                width = size.Width; height = size.Height;
                specified |= BoundsSpecified.Size;
            }
            base.SetBoundsCore(x, y, width, height, specified);
            if (ready && minimizedMainBounds.IsEmpty && CanRecordWindowedBounds(Bounds))
                windowedBounds = Bounds;
        }

        protected override void OnResizeEnd(EventArgs args)
        {
            base.OnResizeEnd(args);
            Size previousSize = sizeMoveStartSize;
            sizeMoveStartSize = Size.Empty;
            if (!ready || !Visible || !CanRecordWindowedBounds(Bounds)) return;
            windowedBounds = Bounds;
            if (previousSize.IsEmpty || Width != previousSize.Width || Height != previousSize.Height)
            {
                double totalScale = currentAppliedTotalScale > 0
                    ? currentAppliedTotalScale
                    : ResolveTotalScaleForScreen(Screen.FromControl(this));
                int logicalWidth = MainWindowGeometry.UnscaleWidth(Width, totalScale);
                int logicalHeight = MainWindowGeometry.HeightForWidth(logicalWidth);
                config.Update(new Dictionary<string, object> { { "window_width", logicalWidth }, { "window_height", logicalHeight } });
            }
        }

        private void RestoreMainWindowState()
        {
            if (!Visible) return;
            Rectangle expected = !minimizedMainBounds.IsEmpty ? minimizedMainBounds
                : (fullScreen ? fullScreenBounds : windowedBounds);
            WindowState = FormWindowState.Normal;
            if (IsHandleCreated && NativeMethods.IsIconic(Handle))
                NativeMethods.ShowWindow(Handle, NativeMethods.SW_RESTORE);
            FinishMainWindowRestore(expected);
        }

        private void FinishMainWindowRestore(Rectangle expected)
        {
            if (!Visible || IsMainWindowIconic() || WindowState != FormWindowState.Normal) return;
            // WinForms 恢复窗口时会补偿不可见的缩放边框；保留最小化前边界直至原生恢复过程完成。
            if (!expected.IsEmpty)
                Bounds = fullScreen ? expected : NormalizeWindowBounds(expected);
            minimizedMainBounds = Rectangle.Empty;
            if (CanRecordWindowedBounds(Bounds)) windowedBounds = Bounds;
        }

        private void SetNativeWindowMoveMode(bool moving)
        {
            if (nativeWindowMoveActive == moving) return;
            nativeWindowMoveActive = moving;
            backdrop.SetMoving(Handle, moving);
            // 页面级模糊强调层在 Windows 10 透明 WebView 表面开销较高；拖动期间仅移除该大面积滤镜层，保持布局与颜色不变。
            if (WindowsAcrylicBackdrop.WindowsBuild < 22000 &&
                browser.CoreWebView2 != null)
            {
                try
                {
                    browser.CoreWebView2.ExecuteScriptAsync(
                        "document.documentElement.classList.toggle('native-window-moving-w10'," +
                        (moving ? "true" : "false") + ");");
                }
                catch { }
            }
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                NativeLog.Write("initializing WebView2");
                string userData = previewUpdate ? Path.Combine(config.UserDirectory, "WebView2") : platform.Paths.WebViewDataDirectory;
                Directory.CreateDirectory(userData);
                // Edge 157 默认启用 Fluent 叠加滚动条，其原生箭头绘于页面外且无法通过 ::-webkit-scrollbar-button 隐藏；
                // 改用经典 WebView2 滚动条实现，使页面级滚动条样式在所有滚动区域一致生效。
                CoreWebView2EnvironmentOptions environmentOptions = new CoreWebView2EnvironmentOptions();
                List<string> browserArguments = new List<string>
                {
                    "--disable-features=msEdgeFluentOverlayScrollbar",
                    // 降低动态画布触发 Skia 上下文丢失时主窗口闪烁的风险，保留 GPU 合成和视频加速。
                    "--disable-accelerated-2d-canvas"
                };
                int debugPort;
                if (Int32.TryParse(Environment.GetEnvironmentVariable("IRIS_WEBVIEW_DEBUG_PORT"), out debugPort) &&
                    debugPort > 0 && debugPort <= UInt16.MaxValue)
                {
                    browserArguments.Add("--remote-debugging-port=" + debugPort);
                }
                chromiumGpuLog = ChromiumGpuLog.Configure(userData, browserArguments);
                environmentOptions.AdditionalBrowserArguments = String.Join(" ", browserArguments.ToArray());
                string bundledWebViewRuntime = ResolveBundledWebViewRuntime();
                NativeLog.Write("WebView2 runtime=" + (String.IsNullOrWhiteSpace(bundledWebViewRuntime) ? "system" : bundledWebViewRuntime));
                webViewEnvironment = await CoreWebView2Environment.CreateAsync(
                    bundledWebViewRuntime,
                    userData,
                    environmentOptions
                );
                await browser.EnsureCoreWebView2Async(webViewEnvironment);
                ApplyMainWindowProportionalZoom();
                browser.DefaultBackgroundColor = Color.Transparent;
                browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                browser.CoreWebView2.Settings.AreDevToolsEnabled = ConfigBool("dev_mode", false);
                browser.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(BridgeScript);
                browser.CoreWebView2.NavigationCompleted += OnNavigationCompleted;
                browser.CoreWebView2.ProcessFailed += OnWebViewProcessFailed;
                webViewDiagnostics = new WebViewDiagnostics(webViewEnvironment, CaptureWebViewState);

                string page = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "frontend", "dist", "index.html");
                if (!File.Exists(page)) throw new FileNotFoundException("未找到前端构建文件", page);
                frontendDirectory = Path.GetDirectoryName(page);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris.local",
                    frontendDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping("iris-themes.local",ThemeCacheDirectory,CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-device.local",
                    devices.OutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-clipboard.local",
                    clipboard.ImageDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-screenshot.local",
                    screenshot.OutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.Source = new Uri(previewUpdate ? "https://iris.local/index.html?previewUpdate=1" : "https://iris.local/index.html");
            }
            catch (Exception exception)
            {
                NativeLog.Write("WebView2 initialization failed: " + exception);
                if (!awaitingUpdateStartup)
                    MessageBox.Show(exception.ToString(), "Iris 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                QuitApplication();
            }
        }

        private static string ResolveBundledWebViewRuntime()
        {
            string candidate = Path.Combine(
                AppDomain.CurrentDomain.BaseDirectory,
                "WebView2Runtime",
                "msedgewebview2.exe"
            );
            return File.Exists(candidate) ? Path.GetDirectoryName(candidate) : null;
        }

        private object CaptureWebViewState()
        {
            var settings = config.Get();
            object scene, tone;
            settings.TryGetValue("scene_theme", out scene);
            settings.TryGetValue("theme", out tone);
            return new {
                activeView, scene = JsonUtil.StringValue(scene, "none"), tone = JsonUtil.StringValue(tone, "dark"),
                visible = Visible, focused = ContainsFocus, state = WindowState.ToString(),
                width = ClientSize.Width, height = ClientSize.Height, scale = currentAppliedTotalScale,
                fullScreen, separateScreenMode, nativeBackdropActive, screenshotActive, activeRpcCalls,
                visibleDialogs = webViewDialogs.Values.Where(d => !d.IsDisposed && d.Visible).Select(d => d.DialogType).ToArray()
            };
        }

        internal void RecordWebViewFailure(string source, CoreWebView2ProcessFailedEventArgs args)
        {
            if (webViewDiagnostics != null) webViewDiagnostics.Failed(source, args);
            if (chromiumGpuLog != null) chromiumGpuLog.OnFailure();
        }

        private void OnWebViewProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs args)
        {
            NativeLog.Write("main WebView2 process failed kind=" + args.ProcessFailedKind +
                " reason=" + args.Reason + " exitCode=" + args.ExitCode);
            RecordWebViewFailure("main", args);
            if (quitting || IsDisposed) return;
            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive ||
                args.ProcessFailedKind == CoreWebView2ProcessFailedKind.FrameRenderProcessExited)
            {
                DateTime now = DateTime.UtcNow;
                if ((now - processRecoveryWindowStart).TotalSeconds > 60)
                {
                    processRecoveryWindowStart = now;
                    processRecoveryCount = 0;
                }
                processRecoveryCount++;
                if (processRecoveryCount <= 3)
                {
                    NativeLog.Write("main WebView2 reloading after process failure attempt=" + processRecoveryCount);
                    try { browser.CoreWebView2.Reload(); }
                    catch (Exception exception) { NativeLog.Write("main WebView2 reload failed: " + exception.Message); }
                }
                else
                {
                    NativeLog.Write("main WebView2 auto-reload suppressed after repeated failures");
                }
            }
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (!args.IsSuccess)
            {
                if (awaitingUpdateStartup) QuitApplication();
                else MessageBox.Show("前端页面加载失败：" + args.WebErrorStatus, "Iris", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            ready = true;
            ApplyMainWindowProportionalZoom();
            Hide();
            Opacity = 1.0;
            IntPtr handleBeforeTaskbar = Handle;
            ShowInTaskbar = true;
            if (Handle == handleBeforeTaskbar)
            {
                ApplyCurrentBackdrop();
                ReloadHotkeys();
            }
            if (!previewUpdate) SetupTray();
            if (!previewUpdate && !selfTest) EnsureFloatingCapsule();
            if (awaitingUpdateStartup)
            {
                Execute(@"(function(){
                    async function check(){
                        if (!document.querySelector('.app-shell:not(.dialog-shell)') ||
                            typeof window.focusSearch !== 'function') { setTimeout(check, 100); return; }
                        try {
                            const config = await window.irisNative.api.get_config();
                            if (config && typeof config.current_version === 'string')
                                window.chrome.webview.postMessage({kind:'update-startup-ready'});
                        } catch (_) {}
                    }
                    check();
                })();");
                return;
            }
            FinishStartup();
        }

        private void FinishStartup()
        {
            if (phoneToolsActivated != 0)
            {
                QueueInitialDeviceNotification();
            }
            SyncClipboardTimer();
            NativeLog.Write("navigation completed; native API ready");
            if (selfTest)
            {
                Show();
                Opacity = 0;
                Execute("(function(){var attempts=0;function run(){var reactReady=!!document.querySelector('.app-shell')&&typeof window.focusSearch==='function';if(!reactReady&&attempts++<60){setTimeout(run,50);return;}if(!reactReady){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:'React application did not mount'});return;}var api=window.irisNative.api;var devices=api.get_android_devices();var logApps=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_apps(list[0].serial):{ok:true,apps:[]};});var logRecords=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_records(list[0].serial):{ok:true,records:[]};});Promise.all([api.get_config(),api.get_clipboard_history(''),api.get_screenshot_history(),api.search_items(''),api.get_device_tool_state(),logApps,api.get_zentao_config(),logRecords]).then(function(v){window.chrome.webview.postMessage({kind:'self-test',ok:true,result:{react:true,webCodecs:typeof window.VideoDecoder==='function'&&typeof window.EncodedVideoChunk==='function',config:!!v[0],analysisEndpoint:v[0]&&v[0].analysis_endpoint,analysisEndpointMode:v[0]&&v[0].analysis_endpoint_effective_mode,packagedApplication:!!(v[0]&&v[0].packaged_application),clipboard:Array.isArray(v[1]),screenshots:Array.isArray(v[2]),launcher:Array.isArray(v[3]),deviceTools:!!v[4],logApps:!!v[5]&&Array.isArray(v[5].apps),zentaoConfig:!!v[6]&&typeof v[6].address==='string',logRecords:!!v[7]&&Array.isArray(v[7].records)}});}).catch(function(e){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:String(e)});});}run();})();");
            }
            else
            {
                RestoreStartupWindow();
                if (!previewUpdate && packagedApplication &&
                    File.Exists(platform.Paths.StableLauncherPath))
                {
                    updates.StartBackgroundChecks();
                    if (!ApplicationVersion.DebugVersionEditable) updateRestartTimer.Start();
                }
            }
            if (!selfTest)
            {
                themeWarmupTimer = new System.Windows.Forms.Timer { Interval = 400 };
                themeWarmupTimer.Tick += delegate
                {
                    System.Windows.Forms.Timer timer = themeWarmupTimer;
                    themeWarmupTimer = null;
                    if (timer != null)
                    {
                        timer.Stop();
                        timer.Dispose();
                    }
                    if (!quitting) QueueBackgroundThemeWarmup();
                };
                themeWarmupTimer.Start();

                screenshotPreloadTimer = new System.Windows.Forms.Timer { Interval = 1500 };
                screenshotPreloadTimer.Tick += delegate
                {
                    System.Windows.Forms.Timer timer = screenshotPreloadTimer;
                    screenshotPreloadTimer = null;
                    if (timer != null)
                    {
                        timer.Stop();
                        timer.Dispose();
                    }
                    if (!quitting && !screenshotActive) PreloadScreenshotWindow();
                };
                screenshotPreloadTimer.Start();
            }
        }

        private void QueueInitialDeviceNotification()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    NotifyDeviceConnectionState(devices.CurrentDeviceSnapshot);
                    Dictionary<string, object> state = devices.GetState() as Dictionary<string, object>;
                    Dictionary<string, object> monitor = state == null ? null : Get(state, "monitor") as Dictionary<string, object>;
                    if (monitor != null && JsonUtil.BoolValue(Get(monitor, "recording_ready"), false))
                        OnDeviceRecordingStarted(JsonUtil.StringValue(Get(monitor, "device"), ""),
                            JsonUtil.StringValue(Get(monitor, "device_name"), ""),
                            Convert.ToInt64(Get(monitor, "connection_revision") ?? 0));
                }
                catch (Exception exception) { NativeLog.Write("initial device notification failed: " + exception.Message); }
            });
        }

        internal void ActivatePhoneTools()
        {
            if (Interlocked.Exchange(ref phoneToolsActivated, 1) != 0) return;
            if (!IsHandleCreated || quitting) return;
            BeginInvoke(new Action(delegate
            {
                if (quitting) return;
                QueueInitialDeviceNotification();
            }));
        }

        private void RestoreStartupWindow()
        {
            // 根据已保存的原生配置决定启动时显露哪类窗口：React 异步恢复设置较晚，先显示主窗口再切分离模式会导致闪烁；显式热键/二次唤醒仍优先。
            bool activateMain = startupActivationRequested;
            startupActivationRequested = false;
            if (phoneToolsActivated != 0 && ConfigBool("separate_screen_mode", true))
            {
                if (!separateScreenMode) PositionMainWindow();
                SetSeparateScreenMode(true);
            }
            if (activateMain || (showOnReady && !separateScreenMode)) ShowMainWindow();
            NativeLog.Write("startup window restored separate=" + separateScreenMode +
                " explicit_activation=" + activateMain + " main_visible=" + Visible);
        }

        private async void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            await HandleWebMessageAsync(browser.CoreWebView2, this, args, "");
        }

        internal async void OnDialogWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            CoreWebView2 source = sender as CoreWebView2;
            WebViewDialogForm dialog = FindWebViewDialog(source);
            if (dialog == null || source == null) return;
            await HandleWebMessageAsync(source, dialog, args, dialog.DialogId);
        }

        private async Task HandleWebMessageAsync(CoreWebView2 source, Form dragOwner,
            CoreWebView2WebMessageReceivedEventArgs args, string dialogId)
        {
            object payload;
            try { payload = serializer.DeserializeObject(args.WebMessageAsJson); }
            catch { return; }

            string command = payload as string;
            if (command == "window:drag")
            {
                NativeMethods.ReleaseCapture();
                IntPtr caption = new IntPtr(NativeMethods.HTCAPTION);
                // 使用异步 PostMessage 避免 Windows 模态拖动循环阻塞 WebView2 消息回调，失败时再同步 SendMessage 兜底。
                if (!NativeMethods.PostMessage(dragOwner.Handle, NativeMethods.WM_NCLBUTTONDOWN,
                    caption, IntPtr.Zero))
                {
                    NativeMethods.SendMessage(dragOwner.Handle, NativeMethods.WM_NCLBUTTONDOWN,
                        caption, IntPtr.Zero);
                }
                return;
            }

            Dictionary<string, object> request = payload as Dictionary<string, object>;
            if (request == null) return;
            string kind = JsonUtil.StringValue(Get(request, "kind"), "");
            if (kind == "window:resize")
            {
                if (dragOwner == this && String.IsNullOrWhiteSpace(dialogId))
                {
                    int edge = JsonUtil.IntValue(Get(request, "edge"), 0);
                    BeginMainResize(edge, Cursor.Position);
                }
                return;
            }
            if (kind == "update-startup-ready")
            {
                if (!String.IsNullOrWhiteSpace(dialogId) || confirmUpdateStartup == null ||
                    !String.Equals(args.Source, "https://iris.local/index.html", StringComparison.Ordinal)) return;
                Func<bool> confirm = confirmUpdateStartup;
                confirmUpdateStartup = null;
                bool accepted = false;
                try { accepted = await Task.Run(confirm); }
                catch (Exception exception) { NativeLog.Write("update.startup.confirm_failed " + exception.Message); }
                if (IsDisposed || quitting) return;
                if (!accepted) { QuitApplication(); return; }
                awaitingUpdateStartup = false;
                FinishStartup();
                return;
            }
            if (kind == "screenshot-renderer-ready")
            {
                WebViewDialogForm dialog = FindWebViewDialog(source);
                if (dialog != null) dialog.NotifyScreenshotPageReady(Get(request, "capture_dim") as object[]);
                return;
            }
            if (kind == "screenshot-preview-selection-ready")
            {
                WebViewDialogForm dialog = FindWebViewDialog(source);
                if (dialog != null) dialog.NotifyScreenshotPreviewSelectionReady(
                    JsonUtil.StringValue(Get(request, "capture_id"), ""));
                return;
            }
            if (kind == "screenshot-frame-ready")
            {
                WebViewDialogForm dialog = FindWebViewDialog(source);
                if (dialog != null) dialog.NotifyScreenshotFrameReady(
                    JsonUtil.StringValue(Get(request, "capture_id"), ""));
                return;
            }
            if (kind == "screenshot-frame-failed")
            {
                if (screenshotActive && pendingScreenshot != null &&
                    JsonUtil.StringValue(Get(request, "capture_id"), "") ==
                    JsonUtil.StringValue(Get(pendingScreenshot, "capture_id"), ""))
                {
                    NativeLog.Write("screenshot frame failed to decode");
                    CloseScreenshot(true);
                }
                return;
            }
            if (kind == "webview-dialog-ready")
            {
                WebViewDialogForm dialog = FindWebViewDialog(source);
                if (dialog != null) dialog.NotifyContentReady();
                return;
            }
            if (kind == "app-view")
            {
                if (!String.IsNullOrWhiteSpace(dialogId)) return;
                bool wasAssetDialog = activeView == "device-assets";
                activeView = JsonUtil.StringValue(Get(request, "view"), "settings");
                if (activeView == "device-assets" && !wasAssetDialog && (!Visible || IsMainWindowIconic()) &&
                    ConfigBool("device_assets_enabled", false)) ShowMainWindow();
                if (string.Equals(activeView, "aether", StringComparison.Ordinal))
                    ShowAetherAsync(ReadViewBounds(Get(request, "bounds")),
                        Math.Max(0, (int)Math.Ceiling(JsonUtil.DoubleValue(Get(request, "cornerRadius"), 0) * CurrentViewToPhysicalScale())));
                else HideAether();
                return;
            }
            if (kind == "device-screen-control")
            {
                HandleScreenMirrorControl(request);
                return;
            }
            if (kind == "self-test")
            {
                if (!String.IsNullOrWhiteSpace(dialogId)) return;
                try
                {
                    string path = Path.Combine(Path.GetTempPath(), "Iris.Native.selftest.json");
                    File.WriteAllText(path, serializer.Serialize(request));
                }
                finally { QuitApplication(); }
                return;
            }
            if (kind != "rpc") return;
            object requestId = Get(request, "id");
            string method = JsonUtil.StringValue(Get(request, "method"), "");
            object[] callArgs = ToArray(Get(request, "args"));
            Stopwatch rpcTimer = Stopwatch.StartNew();
            NativeLog.Event("rpc.start", new Dictionary<string, object>
            {
                { "id", requestId }, { "method", method }, { "args", LogRedactor.RpcArguments(method, callArgs) }
            });
            Dictionary<string, object> response = new Dictionary<string, object>
            {
                { "kind", "rpc-result" }, { "id", requestId }
            };
            activeRpcCalls++;
            try
            {
                response["ok"] = true;
                bool runInBackground = BackgroundRpcMethods.Contains(method);
                object result = runInBackground
                    ? await Task.Run(() => router.Invoke(method, callArgs, dragOwner))
                    : router.Invoke(method, callArgs, dragOwner);
                Task<Dictionary<string, object>> asyncResult = result as Task<Dictionary<string, object>>;
                response["result"] = asyncResult == null ? result : await asyncResult;
                Dictionary<string, object> savedConfig = response["result"] as Dictionary<string, object>;
                if (String.Equals(method, "save_config", StringComparison.Ordinal) && savedConfig != null)
                    PostConfigChanged(savedConfig, HasVisualConfigPatch(callArgs));
                if (SubmissionMethods.Contains(method) && ResponseSucceeded(response["result"]))
                    router.ClearMonitorFrames();
                if ((String.Equals(method, "clear_clipboard_history", StringComparison.Ordinal) ||
                    String.Equals(method, "delete_clipboard_item", StringComparison.Ordinal)) &&
                    ResponseSucceeded(response["result"]))
                    PostClipboardChangedMessage();
            }
            catch (Exception exception)
            {
                NativeLog.Write("RPC " + method + " failed: " + exception);
                response["ok"] = false;
                response["error"] = exception.InnerException != null ? exception.InnerException.Message : exception.Message;
            }
            finally { activeRpcCalls--; }
            NativeLog.Event("rpc.complete", new Dictionary<string, object>
            {
                { "id", requestId }, { "method", method }, { "elapsed_ms", rpcTimer.ElapsedMilliseconds },
                { "response", SummarizeRpcResponseForLog(method, response) }
            });
            try { source.PostWebMessageAsJson(serializer.Serialize(response)); }
            catch (Exception exception) { NativeLog.Write("rpc.response.delivery_failed method=" + method + " error=" + exception); }
        }

        internal Dictionary<string, object> OpenWebViewDialog(string type, Dictionary<string, object> context)
        {
            if (String.IsNullOrWhiteSpace(type))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗类型不能为空" } };
            if (webViewEnvironment == null || String.IsNullOrWhiteSpace(frontendDirectory))
                return new Dictionary<string, object> { { "ok", false }, { "message", "WebView2 尚未完成初始化" } };
            if (String.Equals(type, "screenshot", StringComparison.OrdinalIgnoreCase) && pendingScreenshot == null)
                return new Dictionary<string, object> { { "ok", false }, { "message", "没有待编辑的截图" } };

            string existingId = webViewDialogs.Values
                .Where(item => item.CanReuse && String.Equals(item.DialogType, type, StringComparison.OrdinalIgnoreCase))
                .Select(item => item.DialogId)
                .FirstOrDefault();
            if (!String.IsNullOrWhiteSpace(existingId))
            {
                WebViewDialogForm existing = webViewDialogs[existingId];
                if (String.Equals(type, "screenshot", StringComparison.OrdinalIgnoreCase))
                {
                    existing.PrepareScreenshot(JsonUtil.StringValue(Get(pendingScreenshot, "capture_id"), ""), pendingScreenshotCapture);
                    return new Dictionary<string, object> { { "ok", true }, { "dialog_id", existingId } };
                }
                else if (context == null || context.Count == 0 || type == "submission-records" ||
                    ((type == "device-logs" || type == "ios-screen") && JsonUtil.StringValue(Get(context, "selected_device_serial"), "") ==
                        JsonUtil.StringValue(Get(webViewDialogContexts[existingId], "selected_device_serial"), "")))
                {
                    existing.ShowAndActivate();
                    if (type == "ios-screen") ReplayAirPlayToDialogAsync(existing, JsonUtil.StringValue(Get(context, "selected_device_serial"), ""));
                    if (IsMonitorDialogType(type)) RefreshFloatingCapsuleStatus();
                    return new Dictionary<string, object> { { "ok", true }, { "dialog_id", existingId } };
                }
                else
                {
                    // 监听报告弹窗在 WebView 生命周期内绑定当前会话上下文；直接重显旧窗口会让 React 读到过期路径导致预览转圈，须先关闭再重建新窗口。
                    CloseWebViewDialog(existingId, new Dictionary<string, object>
                    {
                        { "action", "replaced" }
                    });
                    NativeLog.Write("replaced stale WebView dialog type=" + type + " id=" + existingId);
                }
            }

            WebViewDialogForm dialog = CreateWebViewDialog(type, context);
            if (String.Equals(type, "screenshot", StringComparison.OrdinalIgnoreCase))
                dialog.PrepareScreenshot(JsonUtil.StringValue(Get(pendingScreenshot, "capture_id"), ""), pendingScreenshotCapture);
            else dialog.ShowAndActivate();
            if (IsMonitorDialogType(type)) RefreshFloatingCapsuleStatus();
            return new Dictionary<string, object> { { "ok", true }, { "dialog_id", dialog.DialogId } };
        }

        private WebViewDialogForm CreateWebViewDialog(string type, Dictionary<string, object> context)
        {
            string id = Guid.NewGuid().ToString("N");
            Dictionary<string, object> safeContext = context ?? new Dictionary<string, object>();
            object parentValue;
            string parentId = safeContext.TryGetValue("parent_dialog_id", out parentValue)
                ? JsonUtil.StringValue(parentValue, "") : "";
            WebViewDialogForm dialog = new WebViewDialogForm(
                this, webViewEnvironment, frontendDirectory, BridgeScript, id, type);
            webViewDialogs[id] = dialog;
            webViewDialogContexts[id] = safeContext;
            webViewDialogParents[id] = parentId;
            webViewDialogResultSent.Remove(id);
            // parentId 仅用于结果回传与级联关闭子窗口，不建立 Win32 Owner 关系，以免子窗口始终压在被激活的主窗口之上。
            return dialog;
        }

        private async void PreloadScreenshotWindow()
        {
            if (quitting || webViewEnvironment == null || String.IsNullOrEmpty(frontendDirectory)) return;
            try
            {
                WebViewDialogForm dialog = webViewDialogs.Values.FirstOrDefault(item =>
                    String.Equals(item.DialogType, "screenshot", StringComparison.OrdinalIgnoreCase));
                if (dialog == null) dialog = CreateWebViewDialog("screenshot", null);
                await dialog.PreloadAsync();
            }
            catch (Exception exception) { NativeLog.Write("screenshot preload failed: " + exception.Message); }
        }

        internal Dictionary<string, object> GetWebViewDialogContext(string id)
        {
            Dictionary<string, object> context;
            if (String.IsNullOrWhiteSpace(id) || !webViewDialogContexts.TryGetValue(id, out context))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗上下文不存在" } };
            Dictionary<string, object> result = new Dictionary<string, object>(context);
            result["ok"] = true;
            WebViewDialogForm dialog;
            if (webViewDialogs.TryGetValue(id, out dialog) &&
                String.Equals(dialog.DialogType, "ios-screen", StringComparison.OrdinalIgnoreCase))
            {
                string targetSerial = JsonUtil.StringValue(Get(context, "selected_device_serial"), "");
                ScrcpyStreamState airPlayState = devices.GetActiveAirPlayState(targetSerial);
                if (airPlayState != null) result["screen_state"] = airPlayState.ToDictionary(String.IsNullOrWhiteSpace(airPlayState.Error));
                ReplayAirPlayToDialogAsync(dialog, targetSerial);
            }
            return result;
        }

        private void ReplayAirPlayToDialogAsync(WebViewDialogForm dialog, string targetSerial)
        {
            if (dialog == null || dialog.IsDisposed || String.IsNullOrWhiteSpace(targetSerial)) return;
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    System.Threading.Thread.Sleep(120);
                    ScrcpyStreamState state = devices.GetActiveAirPlayState(targetSerial);
                    List<ScrcpyVideoPacket> replay = devices.GetActiveAirPlayReplayPackets(targetSerial);
                    List<string> payloads = new List<string>();
                    if (state != null)
                    {
                        Dictionary<string, object> stateMsg = state.ToDictionary(String.IsNullOrWhiteSpace(state.Error));
                        stateMsg["kind"] = "device-screen-state";
                        payloads.Add(serializer.Serialize(stateMsg));
                    }
                    foreach (ScrcpyVideoPacket packet in replay)
                    {
                        payloads.Add(BuildScreenPacketJson(targetSerial, packet));
                    }
                    if (payloads.Count == 0 || quitting || IsDisposed || dialog.IsDisposed) return;
                    BeginInvoke((Action)delegate
                    {
                        if (quitting || dialog.IsDisposed || dialog.CoreWebView == null) return;
                        foreach (string json in payloads)
                        {
                            try { dialog.CoreWebView.PostWebMessageAsJson(json); }
                            catch { break; }
                        }
                    });
                }
                catch { }
            });
        }

        internal Dictionary<string, object> MinimizeWebViewDialog(string id)
        {
            WebViewDialogForm dialog;
            if (!webViewDialogs.TryGetValue(id ?? "", out dialog))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗不存在" } };
            dialog.WindowState = FormWindowState.Minimized;
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> PublishWorkflowEvent(Dictionary<string, object> value)
        {
            if (quitting || IsDisposed) return new Dictionary<string, object> { { "ok", false } };
            string kind = JsonUtil.StringValue(Get(value, "kind"), "");
            Dictionary<string, object> message = new Dictionary<string, object> { { "kind", kind } };
            if (kind == "submission-task-changed")
            {
                object taskObj = Get(value, "task");
                message["task"] = taskObj;
                string replaceId = JsonUtil.StringValue(Get(value, "replace_submission_id"), "");
                if (replaceId.Length > 0) message["replace_submission_id"] = replaceId;
            }
            else if (kind == "submission-status-summary")
            {
                UpdateSubmissionStatusSummary(
                    JsonUtil.IntValue(Get(value, "analyzing_count"), 0),
                    JsonUtil.IntValue(Get(value, "pending_confirmation_count"), 0));
                return new Dictionary<string, object> { { "ok", true } };
            }
            else if (kind == "submission-refresh-requested")
                message["submission_id"] = JsonUtil.StringValue(Get(value, "submission_id"), "");
            else if (kind == "submission-refresh-state")
                message["submission_ids"] = Get(value, "submission_ids") ?? new string[0];
            else if (kind == "submission-retry-requested")
                message["submission_id"] = JsonUtil.StringValue(Get(value, "submission_id"), "");
            else if (kind == "submission-retry-state")
                message["submission_ids"] = Get(value, "submission_ids") ?? new string[0];
            else if (kind == "device-log-records-changed")
                message["device_serial"] = JsonUtil.StringValue(Get(value, "device_serial"), "");
            else return new Dictionary<string, object> { { "ok", false }, { "message", "不支持的窗口事件" } };
            Action publish = delegate
            {
                if (quitting) return;
                string json = serializer.Serialize(message);
                try { if (browser.CoreWebView2 != null) browser.CoreWebView2.PostWebMessageAsJson(json); } catch { }
                foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
                    try { if (dialog.CoreWebView != null) dialog.CoreWebView.PostWebMessageAsJson(json); } catch { }
            };
            if (IsHandleCreated && InvokeRequired)
            {
                try { BeginInvoke(publish); } catch (InvalidOperationException) { }
            }
            else publish();
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> CloseWebViewDialog(string id, Dictionary<string, object> result)
        {
            WebViewDialogForm dialog;
            if (String.IsNullOrWhiteSpace(id) || !webViewDialogs.TryGetValue(id, out dialog))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗不存在" } };
            foreach (WebViewDialogForm child in webViewDialogs.Values
                .Where(item => String.Equals(
                    webViewDialogParents.ContainsKey(item.DialogId) ? webViewDialogParents[item.DialogId] : "",
                    id, StringComparison.OrdinalIgnoreCase)).ToArray())
            {
                CloseWebViewDialog(child.DialogId, new Dictionary<string, object> { { "action", "parent-closed" } });
            }
            // 同步隐藏弹窗表面；若等待下一条 UI 消息再隐藏，React 卸载内容时会暴露原生深色底。
            dialog.HideForBackgroundWork();
            PostWebViewDialogResult(dialog, result ?? new Dictionary<string, object>());
            try
            {
                dialog.CloseFromHost();
            }
            catch { }
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> HideWebViewDialog(string id, Dictionary<string, object> progress)
        {
            WebViewDialogForm dialog;
            if (String.IsNullOrWhiteSpace(id) || !webViewDialogs.TryGetValue(id, out dialog))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗不存在" } };
            dialog.HideForBackgroundWork();
            if (progress != null && progress.Count > 0)
                PostWebViewDialogResult(dialog, progress, false);
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> BeginWebViewDialogDrag(string id)
        {
            WebViewDialogForm dialog;
            if (String.IsNullOrWhiteSpace(id) || !webViewDialogs.TryGetValue(id, out dialog))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗不存在" } };
            dialog.BeginNativeDrag();
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> ResizeWebViewDialog(string id, string type)
        {
            WebViewDialogForm dialog;
            if (String.IsNullOrWhiteSpace(id) || !webViewDialogs.TryGetValue(id, out dialog))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗不存在" } };
            if (String.IsNullOrWhiteSpace(type))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗尺寸类型不能为空" } };
            dialog.ResizeForType(type);
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal void HandleWebViewDialogFailure(WebViewDialogForm dialog, Exception exception)
        {
            NativeLog.Write("WebView dialog failed: " + exception);
            if (String.Equals(dialog.DialogType, "screenshot", StringComparison.OrdinalIgnoreCase))
                CloseScreenshot(true);
            PostWebViewDialogResult(dialog, new Dictionary<string, object>
            {
                { "action", "error" }, { "message", exception.Message }
            });
            try { dialog.CloseFromHost(); } catch { }
        }

        internal bool HasOpenDialogOfType(string type)
        {
            return webViewDialogs.Values.Any(item =>
                item.CanReuse && String.Equals(item.DialogType, type, StringComparison.OrdinalIgnoreCase));
        }

        internal void OnWebViewDialogClosed(WebViewDialogForm dialog)
        {
            if (dialog == null) return;
            if (webViewDialogs.ContainsKey(dialog.DialogId))
            {
                if (!webViewDialogResultSent.Contains(dialog.DialogId))
                    PostWebViewDialogResult(dialog, new Dictionary<string, object> { { "action", "closed" } });
                webViewDialogs.Remove(dialog.DialogId);
                webViewDialogContexts.Remove(dialog.DialogId);
                webViewDialogParents.Remove(dialog.DialogId);
                webViewDialogResultSent.Remove(dialog.DialogId);
            }
            if (IsMonitorDialogType(dialog.DialogType))
                RefreshFloatingCapsuleStatus();
            if (dialog.DialogType == "screenshot" && pendingScreenshotCapture != null &&
                pendingScreenshotCapture.Id == dialog.ScreenshotCaptureId)
                CloseScreenshot(true);
            if (String.Equals(dialog.DialogType, "clipboard-clear", StringComparison.OrdinalIgnoreCase) && !quitting)
            {
                WebViewDialogForm clipboardBar = webViewDialogs.Values.FirstOrDefault(item =>
                    item.CanReuse && item.Visible && String.Equals(item.DialogType, "clipboard", StringComparison.OrdinalIgnoreCase));
                if (clipboardBar != null && IsHandleCreated)
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (!quitting && clipboardBar.CanReuse && clipboardBar.Visible)
                            clipboardBar.ShowAndActivate();
                    }));
                }
            }
        }

        private void PostWebViewDialogResult(WebViewDialogForm dialog, Dictionary<string, object> result, bool completed = true)
        {
            if (dialog == null || !webViewDialogs.ContainsKey(dialog.DialogId)) return;
            if (completed) webViewDialogResultSent.Add(dialog.DialogId);
            string parentId = webViewDialogParents.ContainsKey(dialog.DialogId)
                ? webViewDialogParents[dialog.DialogId] : "";
            CoreWebView2 target = browser.CoreWebView2;
            if (!String.IsNullOrWhiteSpace(parentId))
            {
                WebViewDialogForm parent;
                if (webViewDialogs.TryGetValue(parentId, out parent) && parent.CoreWebView != null)
                    target = parent.CoreWebView;
            }
            if (target == null) return;
            Dictionary<string, object> message = new Dictionary<string, object>
            {
                { "kind", completed ? "webview-dialog-result" : "webview-dialog-progress" },
                { "dialog_id", dialog.DialogId },
                { "dialog_type", dialog.DialogType },
                { "result", result ?? new Dictionary<string, object>() },
            };
            try { target.PostWebMessageAsJson(serializer.Serialize(message)); }
            catch { }
        }

        private WebViewDialogForm FindWebViewDialog(CoreWebView2 source)
        {
            if (source == null) return null;
            return webViewDialogs.Values.FirstOrDefault(item =>
                item.CoreWebView != null && Object.ReferenceEquals(item.CoreWebView, source));
        }

        internal void ShowDeviceTools()
        {
            if (quitting || IsDisposed) return;
            deviceToolsActivationRequested = true;
            ShowMainWindow();
        }

        internal void ShowMainWindow()
        {
            if (!ready || awaitingUpdateStartup)
            {
                // WebView2 启动期间可能提前收到全局热键；暂存激活请求待导航完成后兑现，避免冷启动首次唤醒被丢弃。
                startupActivationRequested = true;
                NativeLog.Write("main window activation deferred; WebView2 not ready");
                return;
            }
            if (screenshotActive) return;
            HideClipboardWindows();
            bool wasVisible = Visible;
            bool wasIconic = IsMainWindowIconic();
            Rectangle restoreBounds = !minimizedMainBounds.IsEmpty ? minimizedMainBounds
                : (fullScreen ? fullScreenBounds : windowedBounds);
            bool reconnectDevice = mainWindowShown && !Visible;
            mainWindowShown = true;
            NativeLog.Write("show main window visible=" + wasVisible + " state=" + WindowState +
                " iconic=" + wasIconic + " bounds=" + Bounds);
            string focusScript = "window.focusSearch&&window.focusSearch(" +
                (reconnectDevice ? "true" : "false") + ")";
            if (deviceToolsActivationRequested)
            {
                deviceToolsActivationRequested = false;
                HideAether();
                // 冷启动点击通知激活时，React 可能尚未完成挂载，轮询等待 window.focusSearch 就绪。
                focusScript = "(function(){var attempts=0;function open(){" +
                    "if(typeof window.focusSearch==='function'){window.focusSearch(" +
                    (reconnectDevice ? "true" : "false") + ",'device');return;}" +
                    "if(attempts++<100)setTimeout(open,50);}open();})();";
            }
            if (wasVisible)
            {
                RestoreMainWindowState();
                TopMost = false;
                Execute(focusScript);
                ActivateWindow(false);
                return;
            }
            if (wasIconic)
            {
                // 隐藏且处于最小化状态时，Win32 会拒绝在 Show() 前设置 Bounds；先显示并解除最小化再恢复窗口边界，防止 160x28 污染 windowedBounds。
                ShowView(focusScript, false, false);
                RestoreMainWindowState();
                if (!fullScreen)
                {
                    if (!restoreBounds.IsEmpty)
                    {
                        Rectangle targetBounds = NormalizeWindowBounds(restoreBounds);
                        if (Bounds != targetBounds) Bounds = targetBounds;
                        if (CanRecordWindowedBounds(Bounds)) windowedBounds = Bounds;
                    }
                    else if (!CanRecordWindowedBounds(Bounds))
                    {
                        PositionMainWindow();
                    }
                }
                else if (!restoreBounds.IsEmpty && Bounds != restoreBounds)
                {
                    Bounds = restoreBounds;
                }
                ActivateWindow(false);
                return;
            }
            PositionMainWindow();
            ShowView(focusScript, true, false);
        }

        internal void RequestMainWindowActivation()
        {
            if (quitting) return;
            if (!ready)
            {
                startupActivationRequested = true;
                return;
            }
            ShowMainWindow();
        }

        internal object NotifySubmissionFeedback(string submissionId, string key, string title,
            string message, string analysisEndpoint)
        {
            if (quitting || String.IsNullOrWhiteSpace(submissionId) || String.IsNullOrWhiteSpace(key))
                return new Dictionary<string, object> { { "ok", false } };
            if (feedbackNotifications == null) feedbackNotifications = platform.CreateNotificationService();
            bool shown = feedbackNotifications.Show(key, title, message, delegate
            {
                try
                {
                    if (!IsDisposed && !quitting)
                        BeginInvoke(new Action(delegate { OpenSubmissionFeedback(submissionId, analysisEndpoint); }));
                }
                catch (InvalidOperationException) { }
            });
            return new Dictionary<string, object> { { "ok", shown } };
        }

        private IDesktopNotificationService EnsureDeviceNotifications()
        {
            if (deviceNotifications != null || notificationServiceUnavailable) return deviceNotifications;
            try
            {
                deviceNotifications = platform.CreateNotificationService();
            }
            catch (Exception exception)
            {
                notificationServiceUnavailable = true;
                NativeLog.Write("device notification unavailable: " + exception.Message);
            }
            return deviceNotifications;
        }

        private void NotifyDeviceConnectionState(AdbDeviceSnapshot snapshot)
        {
            if (quitting || IsDisposed || !IsHandleCreated || snapshot == null) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { NotifyDeviceConnectionState(snapshot); })); }
                catch (InvalidOperationException) { }
                return;
            }
            // 录屏封尾期间排队的旧连接状态通知，绝不能在更新的连接状态已到达后才弹出。
            if (snapshot.Revision < devices.CurrentDeviceSnapshotRevision) return;
            if (deviceConnectionNotifications == null)
            {
                IDesktopNotificationService notifications = EnsureDeviceNotifications();
                if (notifications == null) return;
                deviceConnectionNotifications = new DeviceConnectionNotifications(notifications, delegate
                {
                    try { BeginInvoke(new Action(ShowDeviceTools)); } catch (InvalidOperationException) { }
                });
            }
            deviceConnectionNotifications.Update(snapshot);
            SyncDeviceNotificationTimer();
        }

        private void OnDeviceRecordingStarted(string serial, string name, long connectionRevision)
        {
            if (quitting || IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { OnDeviceRecordingStarted(serial, name, connectionRevision); })); }
                catch (InvalidOperationException) { }
                return;
            }
            NotifyDeviceConnectionState(devices.CurrentDeviceSnapshot);
            if (deviceConnectionNotifications != null)
                deviceConnectionNotifications.RecordingStarted(serial, name, connectionRevision);
            SyncDeviceNotificationTimer();
        }

        private void SyncDeviceNotificationTimer()
        {
            if (quitting || IsDisposed || deviceConnectionNotifications == null || !deviceConnectionNotifications.HasPendingDeadlines)
            {
                if (deviceNotificationTimer.Enabled) deviceNotificationTimer.Stop();
                return;
            }
            if (!deviceNotificationTimer.Enabled) deviceNotificationTimer.Start();
        }

        private void SyncClipboardTimer()
        {
            if (quitting || IsDisposed || previewUpdate || !ready || clipboardListenerRegistered)
            {
                if (clipboardTimer.Enabled) clipboardTimer.Stop();
                return;
            }
            if (!clipboardTimer.Enabled) clipboardTimer.Start();
        }

        internal void RefreshScreenshotVirtualHostMapping()
        {
            if (quitting || IsDisposed) return;
            if (IsHandleCreated && InvokeRequired)
            {
                try { BeginInvoke(new Action(RefreshScreenshotVirtualHostMapping)); }
                catch (InvalidOperationException) { }
                return;
            }
            string directory = screenshot.OutputDirectory;
            if (browser.CoreWebView2 != null && !String.IsNullOrWhiteSpace(directory))
            {
                try
                {
                    browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                        "iris-screenshot.local", directory, CoreWebView2HostResourceAccessKind.Allow);
                }
                catch { }
            }
            foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
                dialog.UpdateScreenshotOutputMapping(directory);
        }

        private void OnRecordingInterrupted(Dictionary<string, object> state)
        {
            if (quitting || state == null) return;
            if (IsHandleCreated && InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { OnRecordingInterrupted(state); })); }
                catch (InvalidOperationException) { }
                return;
            }
            IDesktopNotificationService notifications = EnsureDeviceNotifications();
            if (notifications == null) return;
            string serial = JsonUtil.StringValue(state.ContainsKey("serial") ? state["serial"] : null, "");
            string title = JsonUtil.StringValue(state.ContainsKey("title") ? state["title"] : null, "录屏已中断");
            string message = JsonUtil.StringValue(state.ContainsKey("message") ? state["message"] : null,
                "录屏任务异常结束，请选择后续操作");
            bool canSave = JsonUtil.BoolValue(state.ContainsKey("can_save") ? state["can_save"] : null, true);
            List<DesktopNotificationAction> actions = new List<DesktopNotificationAction>();
            if (canSave) actions.Add(new DesktopNotificationAction("保留已录制视频", "recording-keep"));
            actions.Add(new DesktopNotificationAction("重新开始录屏", "recording-restart"));
            string key = "recording-interrupted-" + serial + "-" + Guid.NewGuid().ToString("N");
            notifications.ShowActions(key, title, message, actions,
                delegate(string argument)
                {
                    try
                    {
                        BeginInvoke(new Action(delegate { HandleRecordingNotificationAction(serial, argument); }));
                    }
                    catch (InvalidOperationException) { }
                });
        }

        private void HandleRecordingNotificationAction(string serial, string argument)
        {
            if (quitting) return;
            Dictionary<string, object> result;
            if (String.Equals(argument, "recording-keep", StringComparison.Ordinal))
                result = devices.StopRecording();
            else if (String.Equals(argument, "recording-restart", StringComparison.Ordinal))
                result = devices.RestartRecording(serial);
            else return;
            PostScreenMirrorMessage(new Dictionary<string, object> { { "kind", "device-tools-changed" } });
            IDesktopNotificationService notifications = EnsureDeviceNotifications();
            if (notifications == null) return;
            bool ok = JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false);
            string message = JsonUtil.StringValue(result.ContainsKey("message") ? result["message"] : null,
                ok ? "录屏任务已更新" : "录屏任务处理失败");
            notifications.ShowActions("recording-result-" + Guid.NewGuid().ToString("N"),
                ok ? "录屏任务已更新" : "录屏处理失败", message, null, null);
        }

        private void OpenSubmissionFeedback(string submissionId, string analysisEndpoint)
        {
            if (quitting || !ready) return;
            NativeLog.Write("feedback notification activated: " + submissionId);
            if (screenshotActive)
            {
                CloseScreenshot(false);
                Execute("window.restoreMain&&window.restoreMain();");
            }
            HideClipboardWindows();
            // 禅道回显窗口是独立顶层 WebView2 窗口；点击系统通知时保持主窗口当前可见状态，不强行拉起主窗口。
            Execute("(function(){var attempts=0;function open(){if(typeof window.openSubmissionFeedback==='function'){" +
                "window.openSubmissionFeedback(" + serializer.Serialize(submissionId) + "," +
                serializer.Serialize(analysisEndpoint) + ");return;}if(attempts++<100)setTimeout(open,50);}open();})();");
        }

        private void ShowAiSubmissionWindow()
        {
            if (!ready || screenshotActive) return;
            NativeLog.Write("show AI submission window");
            HideClipboardWindows();
            // 提单报告窗口刻意与隐藏的主 WebView 解耦；再次按下 AI 提单热键时优先复用已有弹窗，保留未完成草稿。
            foreach (string dialogType in new[] { "monitor-report", "monitor-confirm" })
            {
                WebViewDialogForm existing = webViewDialogs.Values.FirstOrDefault(item =>
                    String.Equals(item.DialogType, dialogType, StringComparison.OrdinalIgnoreCase));
                if (existing == null) continue;
                existing.ShowAndActivate();
                return;
            }
            // 确认弹窗是独立顶层 WebView2 窗口；在分离或隐藏模式下按下热键时保持主窗口当前可见状态，不强行拉起主窗口。
            Execute("window.openAiSubmission&&window.openAiSubmission()");
        }

        /// <summary>按前端上报的 Aether 视口坐标与主题圆角创建/定位独立 WebView2，并应用原生圆角 Region。</summary>
        private async void ShowAetherAsync(Rectangle bounds, int cornerRadius)
        {
            if (webViewEnvironment == null || quitting) return;
            try
            {
                aetherDisposeTimer.Stop();
                if (aetherBrowser == null)
                {
                    aetherBrowser = new WebView2
                    {
                        Visible = false,
                        DefaultBackgroundColor = Color.FromArgb(255, 16, 19, 30)
                    };
                    Controls.Add(aetherBrowser);
                    await aetherBrowser.EnsureCoreWebView2Async(webViewEnvironment);
                    aetherBrowser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                    aetherBrowser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                    aetherBrowser.CoreWebView2.Settings.AreDevToolsEnabled = ConfigBool("dev_mode", false);
                    aetherBrowser.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args)
                    {
                        NativeLog.Write("Aether navigation completed success=" + args.IsSuccess +
                            " status=" + args.WebErrorStatus);
                    };
                    aetherBrowser.Source = new Uri(AetherUrl);
                }

                Rectangle normalizedBounds = NormalizeAetherBounds(bounds);
                double zoom = Math.Max(0.8, Math.Min(
                    1.0,
                    normalizedBounds.Width / (double)AetherPreferredViewportWidth));
                aetherBrowser.Bounds = normalizedBounds;
                ApplyAetherClip(aetherBrowser, cornerRadius);
                aetherBrowser.ZoomFactor = zoom;
                if (!string.Equals(activeView, "aether", StringComparison.Ordinal))
                {
                    HideAether();
                    return;
                }
                aetherBrowser.Visible = true;
                aetherBrowser.BringToFront();
                aetherBrowser.Focus();
                NativeLog.Write("Aether viewport bounds=" + normalizedBounds.Width + "x" +
                    normalizedBounds.Height + " zoom=" + zoom.ToString("0.###"));
            }
            catch (Exception exception)
            {
                NativeLog.Write("Aether WebView2 failed: " + exception);
                HideAether();
            }
        }

        private void HideAether()
        {
            if (aetherBrowser == null) return;
            if (aetherBrowser.Visible)
            {
                aetherBrowser.Visible = false;
                browser.BringToFront();
            }
            if (!quitting) aetherDisposeTimer.Start();
        }

        internal static void ApplyAetherClip(Control viewport, int radius)
        {
            Region previous = viewport.Region;
            int diameter = Math.Min(Math.Max(0, radius) * 2,
                Math.Min(viewport.ClientSize.Width, viewport.ClientSize.Height));
            if (diameter <= 0) viewport.Region = null;
            else
            {
                int width = viewport.ClientSize.Width, height = viewport.ClientSize.Height;
                using (GraphicsPath outline = new GraphicsPath())
                {
                    outline.AddArc(0, 0, diameter, diameter, 180, 90);
                    outline.AddArc(width - diameter, 0, diameter, diameter, 270, 90);
                    outline.AddArc(width - diameter, height - diameter, diameter, diameter, 0, 90);
                    outline.AddArc(0, height - diameter, diameter, diameter, 90, 90);
                    outline.CloseFigure();
                    viewport.Region = new Region(outline);
                }
            }
            if (previous != null) previous.Dispose();
        }

        private void DisposeAetherBrowser()
        {
            aetherDisposeTimer.Stop();
            WebView2 browserToDispose = aetherBrowser;
            aetherBrowser = null;
            if (browserToDispose == null) return;
            try { Controls.Remove(browserToDispose); } catch { }
            try { browserToDispose.Dispose(); } catch { }
            NativeLog.Write("Aether WebView2 disposed after inactivity");
        }

        private Rectangle ReadViewBounds(object raw)
        {
            Dictionary<string, object> value = raw as Dictionary<string, object>;
            if (value == null) return ClientRectangle;
            double scale = CurrentViewToPhysicalScale();
            return new Rectangle(
                (int)Math.Round(JsonUtil.DoubleValue(Get(value, "x"), 0) * scale),
                (int)Math.Round(JsonUtil.DoubleValue(Get(value, "y"), 0) * scale),
                (int)Math.Round(JsonUtil.DoubleValue(Get(value, "width"), ClientSize.Width / scale) * scale),
                (int)Math.Round(JsonUtil.DoubleValue(Get(value, "height"), ClientSize.Height / scale) * scale));
        }

        private Rectangle NormalizeAetherBounds(Rectangle bounds)
        {
            int x = Math.Max(0, Math.Min(ClientSize.Width, bounds.X));
            int y = Math.Max(0, Math.Min(ClientSize.Height, bounds.Y));
            int width = Math.Max(1, Math.Min(ClientSize.Width - x, bounds.Width));
            int height = Math.Max(1, Math.Min(ClientSize.Height - y, bounds.Height));
            return new Rectangle(x, y, width, height);
        }

        internal void ShowClipboardWindow()
        {
            if (!ready || screenshotActive) return;
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            if (foreground != IntPtr.Zero && NativeMethods.IsWindowVisible(foreground))
            {
                uint pid = 0;
                NativeMethods.GetWindowThreadProcessId(foreground, out pid);
                if (pid != 0 && pid != (uint)Process.GetCurrentProcess().Id)
                    clipboardReturnWindow = foreground;
            }
            NativeLog.Write("show clipboard window return_hwnd=" + clipboardReturnWindow);
            // 剪贴板历史使用独立置顶 WebView2 窗口，直接浮在当前页面上方，不隐藏主窗口或中断投屏。
            OpenWebViewDialog("clipboard", new Dictionary<string, object>());
        }

        internal Dictionary<string, object> HideClipboardPopup()
        {
            IntPtr target = clipboardReturnWindow;
            clipboardReturnWindow = IntPtr.Zero;
            HideClipboardWindows();
            RestoreExternalForegroundWindow(target);
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal Dictionary<string, object> PasteClipboardItem(string itemId)
        {
            Dictionary<string, object> copied = clipboard.Copy(itemId);
            if (!ResponseSucceeded(copied)) return copied;
            IntPtr target = clipboardReturnWindow;
            clipboardReturnWindow = IntPtr.Zero;
            HideClipboardWindows();
            bool hasExternalTarget = target != IntPtr.Zero &&
                NativeMethods.IsWindow(target) &&
                NativeMethods.IsWindowVisible(target);
            if (!hasExternalTarget)
            {
                copied["pasted"] = false;
                return copied;
            }
            RestoreExternalForegroundWindow(target);
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    // 等待目标窗口完成前台切换，并等热键修饰键释放后再发送标准 Ctrl+V，避免变成 Ctrl+Shift+V。
                    for (int i = 0; i < 12; i++)
                    {
                        bool modHeld = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_SHIFT) & 0x8000) != 0 ||
                            (NativeMethods.GetAsyncKeyState(NativeMethods.VK_MENU) & 0x8000) != 0 ||
                            (NativeMethods.GetAsyncKeyState(NativeMethods.VK_LWIN) & 0x8000) != 0 ||
                            (NativeMethods.GetAsyncKeyState(NativeMethods.VK_RWIN) & 0x8000) != 0;
                        if (!modHeld && i >= 2) break;
                        System.Threading.Thread.Sleep(25);
                    }
                    SendPasteShortcut();
                }
                catch (Exception ex)
                {
                    NativeLog.Write("clipboard auto-paste failed: " + ex.Message);
                }
            });
            copied["pasted"] = true;
            copied["message"] = "已粘贴";
            return copied;
        }

        private static void RestoreExternalForegroundWindow(IntPtr target)
        {
            if (target == IntPtr.Zero || !NativeMethods.IsWindow(target) || !NativeMethods.IsWindowVisible(target))
                return;
            uint targetPid = 0;
            uint targetThread = NativeMethods.GetWindowThreadProcessId(target, out targetPid);
            if (targetPid == 0 || targetPid == (uint)Process.GetCurrentProcess().Id) return;
            uint currentThread = NativeMethods.GetCurrentThreadId();
            bool attached = targetThread != 0 && targetThread != currentThread &&
                NativeMethods.AttachThreadInput(currentThread, targetThread, true);
            try
            {
                if (NativeMethods.IsIconic(target))
                    NativeMethods.ShowWindow(target, NativeMethods.SW_RESTORE);
                NativeMethods.BringWindowToTop(target);
                NativeMethods.SetForegroundWindow(target);
            }
            finally
            {
                if (attached) NativeMethods.AttachThreadInput(currentThread, targetThread, false);
            }
        }

        private static void SendPasteShortcut()
        {
            NativeMethods.Input[] inputs = new NativeMethods.Input[4];
            inputs[0].Type = NativeMethods.INPUT_KEYBOARD;
            inputs[0].U.Ki.WVk = NativeMethods.VK_CONTROL;
            inputs[1].Type = NativeMethods.INPUT_KEYBOARD;
            inputs[1].U.Ki.WVk = NativeMethods.VK_V;
            inputs[2].Type = NativeMethods.INPUT_KEYBOARD;
            inputs[2].U.Ki.WVk = NativeMethods.VK_V;
            inputs[2].U.Ki.DwFlags = NativeMethods.KEYEVENTF_KEYUP;
            inputs[3].Type = NativeMethods.INPUT_KEYBOARD;
            inputs[3].U.Ki.WVk = NativeMethods.VK_CONTROL;
            inputs[3].U.Ki.DwFlags = NativeMethods.KEYEVENTF_KEYUP;
            uint sent = NativeMethods.SendInput((uint)inputs.Length, inputs,
                System.Runtime.InteropServices.Marshal.SizeOf(typeof(NativeMethods.Input)));
            NativeLog.Write("clipboard auto-paste SendInput sent=" + sent);
        }

        private void HideClipboardWindows()
        {
            foreach (WebViewDialogForm dialog in webViewDialogs.Values
                .Where(item => String.Equals(item.DialogType, "clipboard-clear", StringComparison.OrdinalIgnoreCase))
                .ToArray())
                CloseWebViewDialog(dialog.DialogId, new Dictionary<string, object> { { "action", "closed" } });
            foreach (WebViewDialogForm dialog in webViewDialogs.Values
                .Where(item => String.Equals(item.DialogType, "clipboard", StringComparison.OrdinalIgnoreCase))
                .ToArray())
                dialog.HideForUserSwitch();
        }

        private void HideScreenshotWindows()
        {
            foreach (WebViewDialogForm dialog in webViewDialogs.Values
                .Where(item => String.Equals(item.DialogType, "screenshot", StringComparison.OrdinalIgnoreCase))
                .ToArray())
                dialog.HideForUserSwitch();
        }

        private void ShowView(string script, bool activate, bool keepTopMost)
        {
            TopMost = keepTopMost;
            Opacity = 1.0;
            ApplyCurrentBackdrop();
            if (!Visible) Show();
            Execute(script);
            // 静态页面立即就绪，不触发延迟激活，以免抢走用户随后打开的编辑器焦点。
            if (activate) ActivateWindow(keepTopMost);
        }

        internal Dictionary<string, object> CaptureScreenshot(bool notify)
        {
            if (!ready || screenshotActive)
                return new Dictionary<string, object> { { "ok", false }, { "message", "截图编辑器已打开" } };
            try
            {
                screenshotStartupTimer = Stopwatch.StartNew();
                NativeLog.Write("capture screenshot");
                screenshotActive = true;
                if (floatingCapsule != null) floatingCapsule.SetScreenshotHidden(true);
                pendingScreenshotCapture = screenshot.CaptureDesktop();
                pendingScreenshot = pendingScreenshotCapture.Metadata();
                NativeLog.Write("screenshot captured elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
                Dictionary<string, object> dialog = OpenWebViewDialog(
                    "screenshot", new Dictionary<string, object>());
                if (!JsonUtil.BoolValue(Get(dialog, "ok"), false))
                    throw new InvalidOperationException(JsonUtil.StringValue(Get(dialog, "message"), "无法打开截图窗口"));
                return new Dictionary<string, object> { { "ok", true }, { "dialog_id", Get(dialog, "dialog_id") } };
            }
            catch (Exception exception)
            {
                NativeLog.Write("capture screenshot failed: " + exception);
                screenshotActive = false;
                if (floatingCapsule != null) floatingCapsule.SetScreenshotHidden(false);
                pendingScreenshot = null;
                HideScreenshotWindows();
                ReleaseScreenshotCapture();
                if (screenshotStartupTimer != null) screenshotStartupTimer.Stop();
                return new Dictionary<string, object> { { "ok", false }, { "message", exception.Message } };
            }
        }

        internal ScreenshotCapture CurrentScreenshot { get { return pendingScreenshotCapture; } }

        internal async Task<Dictionary<string, object>> GetPendingScreenshotAsync()
        {
            ScreenshotCapture capture = pendingScreenshotCapture;
            if (capture == null) throw new InvalidOperationException("没有待编辑的截图");
            try
            {
                Dictionary<string, object> result = await capture.EncodePngAsync();
                if (!screenshotActive || capture != pendingScreenshotCapture)
                    throw new OperationCanceledException("截图已关闭");
                pendingScreenshot = result;
                NativeLog.Write("screenshot PNG ready elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
                return result;
            }
            catch (Exception exception)
            {
                if (capture == pendingScreenshotCapture)
                {
                    NativeLog.Write("screenshot PNG encoding failed: " + exception);
                    CloseScreenshot(true);
                }
                throw;
            }
        }

        private void ReleaseScreenshotCapture()
        {
            ScreenshotCapture capture = pendingScreenshotCapture;
            pendingScreenshotCapture = null;
            if (capture != null) capture.Dispose();
        }

        internal void OnScreenshotPreviewShown(string captureId)
        {
            if (pendingScreenshotCapture != null && pendingScreenshotCapture.Id == captureId)
                NativeLog.Write("screenshot bitmap shown elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
        }

        internal void OnScreenshotFrameShown(string captureId)
        {
            if (!screenshotActive || pendingScreenshot == null || screenshotStartupTimer == null ||
                !screenshotStartupTimer.IsRunning ||
                JsonUtil.StringValue(Get(pendingScreenshot, "capture_id"), "") != captureId) return;
            screenshotStartupTimer.Stop();
            NativeLog.Write("screenshot shown elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
        }

        internal Dictionary<string, object> GetScreenshotTargetWindow(int imageX, int imageY)
        {
            Rectangle screen = SystemInformation.VirtualScreen;
            Point point = new Point(
                Math.Max(screen.Left, Math.Min(screen.Right - 1, screen.Left + imageX)),
                Math.Max(screen.Top, Math.Min(screen.Bottom - 1, screen.Top + imageY)));
            HashSet<IntPtr> excludedHandles = new HashSet<IntPtr>();
            foreach (WebViewDialogForm item in webViewDialogs.Values)
            {
                if (item.IsHandleCreated && String.Equals(item.DialogType, "screenshot", StringComparison.OrdinalIgnoreCase))
                    excludedHandles.Add(item.Handle);
            }
            if (windowTransition != null && windowTransition.IsHandleCreated)
                excludedHandles.Add(windowTransition.Handle);
            if (IsHandleCreated && (!Visible || Opacity <= 0.01))
                excludedHandles.Add(Handle);
            IntPtr target = IntPtr.Zero;
            NativeMethods.EnumWindowsProc callback = delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (hwnd == IntPtr.Zero || !NativeMethods.IsWindowVisible(hwnd) || NativeMethods.IsIconic(hwnd))
                    return true;
                if (excludedHandles.Contains(hwnd))
                    return true;
                if ((NativeMethods.GetWindowLong(hwnd, NativeMethods.GWL_EXSTYLE) &
                    NativeMethods.WS_EX_TOOLWINDOW) != 0)
                    return true;
                if (IsShellWindow(hwnd))
                    return true;
                NativeMethods.NativeRect nativeRect;
                if (!NativeMethods.GetWindowRect(hwnd, out nativeRect))
                    return true;
                Rectangle bounds = Rectangle.FromLTRB(
                    nativeRect.Left, nativeRect.Top, nativeRect.Right, nativeRect.Bottom);
                if (bounds.Width < 8 || bounds.Height < 8 || !bounds.Contains(point))
                    return true;
                target = hwnd;
                return false;
            };
            NativeMethods.EnumWindows(callback, IntPtr.Zero);
            if (target == IntPtr.Zero)
                return new Dictionary<string, object> { { "ok", false } };

            NativeMethods.NativeRect targetRect;
            if (!NativeMethods.GetWindowRect(target, out targetRect))
                return new Dictionary<string, object> { { "ok", false } };
            Rectangle clipped = Rectangle.FromLTRB(
                Math.Max(screen.Left, targetRect.Left),
                Math.Max(screen.Top, targetRect.Top),
                Math.Min(screen.Right, targetRect.Right),
                Math.Min(screen.Bottom, targetRect.Bottom));
            if (clipped.Width < 8 || clipped.Height < 8)
                return new Dictionary<string, object> { { "ok", false } };
            StringBuilder className = new StringBuilder(128);
            NativeMethods.GetClassName(target, className, className.Capacity);
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "x", clipped.Left - screen.Left },
                { "y", clipped.Top - screen.Top },
                { "width", clipped.Width },
                { "height", clipped.Height },
                { "class_name", className.ToString() }
            };
        }

        private static bool IsShellWindow(IntPtr hwnd)
        {
            StringBuilder className = new StringBuilder(128);
            NativeMethods.GetClassName(hwnd, className, className.Capacity);
            string value = className.ToString();
            return String.Equals(value, "Progman", StringComparison.Ordinal) ||
                String.Equals(value, "WorkerW", StringComparison.Ordinal) ||
                String.Equals(value, "Shell_TrayWnd", StringComparison.Ordinal) ||
                String.Equals(value, "Shell_SecondaryTrayWnd", StringComparison.Ordinal);
        }

        internal Dictionary<string, object> CloseScreenshot(bool force)
        {
            if (!screenshotActive) return new Dictionary<string, object> { { "ok", true } };
            HideScreenshotWindows();
            screenshotActive = false;
            if (floatingCapsule != null) floatingCapsule.SetScreenshotHidden(false);
            pendingScreenshot = null;
            ReleaseScreenshotCapture();
            if (screenshotStartupTimer != null) screenshotStartupTimer.Stop();
            if (deviceToolsActivationRequested && !quitting)
                BeginInvoke(new Action(ShowMainWindow));
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal void HideIris()
        {
            if (previewUpdate)
            {
                QuitApplication();
                return;
            }
            if (screenshotActive) return;
            CancelWindowTransition();
            Hide();
            if (separateScreenMode)
            {
                // 分离模式使用外置 scrcpy；隐藏主窗时仅停止 Android 残留内嵌投屏，保持 iOS AirPlay 后台录屏不断流。
                System.Threading.ThreadPool.QueueUserWorkItem(delegate
                {
                    try { devices.StopMirror("", true); }
                    catch (Exception exception) { NativeLog.Write("deferred mirror stop failed: " + exception.Message); }
                });
                return;
            }
            devices.StopMirror("", true);
        }

        internal void MinimizeIris()
        {
            if (screenshotActive || !Visible) return;
            CancelWindowTransition();
            TopMost = false;
            if (WindowState != FormWindowState.Minimized) minimizedMainBounds = Bounds;
            WindowState = FormWindowState.Minimized;
        }

        private void ShowTrayWindow()
        {
            if (!ready || quitting || screenshotActive) return;
            // 设备等待与录制恢复状态均通过 Windows Toast 提示；托盘点击直接打开主详情窗口，而非恢复旧浮动状态窗。
            ShowMainWindow();
        }

        private void OnExternalScrcpyExited(string serial, bool deviceOnline, long connectionRevision)
        {
            if (quitting || IsDisposed) return;
            if (!deviceOnline)
            {
                NativeLog.Write("external scrcpy stopped after device disconnect; keeping separate mode serial=" +
                    (serial ?? ""));
                return;
            }
            // 关闭外置 scrcpy 窗口并不意味着退出分离模式；保持主窗口隐藏与设置不变，便于用户后续用热键呼出或在设置关闭。
            NativeLog.Write("external scrcpy closed; keeping separate mode and main window hidden serial=" +
                (serial ?? ""));
            NotifyExternalScreenClosed(serial, connectionRevision);
        }

        private void NotifyExternalScreenClosed(string serial, long connectionRevision)
        {
            if (quitting || IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { NotifyExternalScreenClosed(serial, connectionRevision); })); }
                catch (InvalidOperationException) { }
                return;
            }
            AdbDeviceSnapshot snapshot = devices.CurrentDeviceSnapshot;
            if (!snapshot.IsOnline(serial) || snapshot.ConnectionRevisionOf(serial) != connectionRevision) return;
            bool recording = devices.IsRecording(serial);
            if (!recording) return;
            NotifyDeviceConnectionState(snapshot);
            if (deviceConnectionNotifications != null)
                deviceConnectionNotifications.ExternalScreenClosed(serial, connectionRevision, recording);
            SyncDeviceNotificationTimer();
        }

        internal Dictionary<string, object> SetSeparateScreenMode(bool enabled)
        {
            return SetSeparateScreenMode(enabled, 0, 0, 0, 0);
        }

        internal Dictionary<string, object> SetSeparateScreenMode(bool enabled,
            int screenX, int screenY, int screenWidth, int screenHeight)
        {
            if (screenshotActive)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "截图编辑器已打开" }
                };
            if (!enabled)
            {
                startupActivationRequested = false;
            }
            if (enabled == separateScreenMode)
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "separate_screen", separateScreenMode },
                    { "width", Width }, { "height", Height }, { "duration", 0 }
                };
            if (fullScreen)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "请先退出全屏模式" }
                };
            Rectangle target;
            if (enabled)
            {
                target = NormalizeWindowBounds(Bounds);
                separateScreenMode = true;
                // 由 Windows Toast 统一接管设备等待与录制恢复通知。
                QueueInitialDeviceNotification();
            }
            else
            {
                separateScreenMode = false;
                target = NormalizeWindowBounds(Bounds);
            }

            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            if (enabled)
            {
                bool preserveStartupActivation = startupActivationRequested;
                Bounds = target;
                double targetScale = ResolveTotalScaleForScreen(Screen.FromRectangle(target));
                currentAppliedTotalScale = targetScale;
                MinimumSize = MainWindowGeometry.MinimumFor(Screen.FromRectangle(target).WorkingArea, targetScale);
                ApplyMainWindowProportionalZoom();
                ApplyCurrentBackdrop();
                HideIris();
                if (preserveStartupActivation)
                {
                    startupActivationRequested = false;
                    ShowMainWindow();
                }
                NativeLog.Write("separate screen enabled without visible resize bounds=" + Bounds);
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "separate_screen", true },
                    { "width", target.Width }, { "height", target.Height }, { "duration", 0 }
                };
            }
            Bounds = target;
            double restoredScale = ResolveTotalScaleForScreen(Screen.FromRectangle(target));
            currentAppliedTotalScale = restoredScale;
            MinimumSize = MainWindowGeometry.MinimumFor(Screen.FromRectangle(target).WorkingArea, restoredScale);
            ApplyMainWindowProportionalZoom();
            ApplyCurrentBackdrop();
            NativeLog.Write("separate_screen=" + separateScreenMode + " target=" + target);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "separate_screen", separateScreenMode },
                { "width", target.Width }, { "height", target.Height },
                { "duration", 0 }
            };
        }

        internal Dictionary<string, object> ApplyUpdate(bool interruptCapture)
        {
            if (!interruptCapture && devices.HasCaptureInProgress())
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "requires_restart_confirmation", true }
                };
            return RestartForUpdate(false);
        }

        private void TryRestartForIdleUpdate()
        {
            if (quitting || !updates.AutomaticRestartReady || activeRpcCalls != 0 ||
                screenshotActive || windowTransition != null || releases.HasTransferInProgress ||
                webViewDialogs.Values.Any(dialog => dialog.Visible)) return;

            var input = new NativeMethods.LastInputInfo { Size = (uint)Marshal.SizeOf(typeof(NativeMethods.LastInputInfo)) };
            if (!NativeMethods.GetLastInputInfo(ref input) ||
                !UpdateStartup.IsIdleForAutomaticRestart(unchecked((uint)Environment.TickCount), input.Tick) ||
                devices.HasCaptureInProgress()) return;

            // 采集状态检查可能等待设备锁，真正发起重启前重读当前会话的最后输入。
            if (!NativeMethods.GetLastInputInfo(ref input) ||
                !UpdateStartup.IsIdleForAutomaticRestart(unchecked((uint)Environment.TickCount), input.Tick)) return;
            RestartForUpdate(true);
        }

        private Dictionary<string, object> RestartForUpdate(bool automatic)
        {
            Dictionary<string, object> result = updates.BeginApply(Process.GetCurrentProcess().Id, automatic);
            object raw;
            if (result.TryGetValue("ok", out raw) && JsonUtil.BoolValue(raw, false))
                BeginInvoke(new Action(QuitApplication));
            return result;
        }

        internal Dictionary<string, object> ScheduleUpdate()
        {
            return updates.ScheduleApply();
        }

        internal Dictionary<string, object> ToggleFullscreen(Dictionary<string, object> transitionOptions)
        {
            if (screenshotActive)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "fullscreen", fullScreen },
                    { "message", "截图编辑器已打开" }
                };

            if (windowTransition != null)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "fullscreen", fullScreen }, { "message", "窗口正在切换" }
                };

            if (transitionOptions != null && transitionOptions.Count > 0 && Visible && browser.CoreWebView2 != null)
            {
                Color background;
                try { background = ColorTranslator.FromHtml(JsonUtil.StringValue(Get(transitionOptions, "background"), "")); }
                catch { background = BackColor; }
                background = Color.FromArgb(255, background.R, background.G, background.B);
                Rectangle target = fullScreen ? NormalizeWindowBounds(windowedBounds) : Screen.FromControl(this).Bounds;
                WindowTransitionForm cover = new WindowTransitionForm(target, background,
                    JsonUtil.BoolValue(Get(transitionOptions, "reducedMotion"), false));
                windowTransition = cover;
                windowTransitionId = Guid.NewGuid().ToString("N");
                cover.FormClosed += delegate
                {
                    if (!Object.ReferenceEquals(windowTransition, cover)) return;
                    windowTransition = null;
                    windowTransitionId = "";
                };
                try
                {
                    cover.Cover(this);
                    NativeLog.Write("window.transition.cover_ready id=" + windowTransitionId + " bounds=" + cover.Bounds);
                }
                catch
                {
                    CancelWindowTransition();
                    throw;
                }
            }

            try
            {
                if (!fullScreen)
                {
                    if (mainResizeEdge != 0) FinishMainResize(false);
                    windowedBounds = Bounds;
                    Screen fsScreen = Screen.FromControl(this);
                    double fsDpi = IsHandleCreated
                        ? DisplayScale.GetDpiScaleForWindow(Handle)
                        : DisplayScale.GetDpiScaleForScreen(fsScreen);
                    double fsBaseZoom = ResolveUiZoomForScreen(fsScreen, fsDpi);
                    double fsBaseTotalScale = DisplayScale.TotalScale(fsDpi, fsBaseZoom);
                    Size baseWindowedSize = MainWindowGeometry.FitLogicalSize(
                        DefaultMainWindowWidth, fsScreen.WorkingArea, fsBaseTotalScale);
                    fullScreenBounds = fsScreen.Bounds;
                    fullScreenScale = Math.Max(1.0, Math.Min(
                        (double)fullScreenBounds.Width / Math.Max(1, baseWindowedSize.Width),
                        (double)fullScreenBounds.Height / Math.Max(1, baseWindowedSize.Height)));
                    fullScreen = true;
                    MinimumSize = Size.Empty;
                    WindowState = FormWindowState.Normal;
                    ApplyMainUiZoom(fsBaseZoom);
                    Bounds = fullScreenBounds;
                    SyncBrowserBounds();
                }
                else
                {
                    fullScreen = false;
                    fullScreenScale = 1.0;
                    Screen restoredScreen = Screen.FromRectangle(windowedBounds);
                    double restoredDpi = DisplayScale.GetDpiScaleForScreen(restoredScreen);
                    double restoredScale = ResolveTotalScaleForScreen(restoredScreen);
                    currentAppliedTotalScale = restoredScale;
                    MinimumSize = MainWindowGeometry.MinimumFor(restoredScreen.WorkingArea, restoredScale);
                    WindowState = FormWindowState.Normal;
                    RestoreWindowedBounds();
                    SyncBrowserBounds();
                    ApplyMainWindowProportionalZoom(Bounds.Width, restoredScreen, restoredDpi);
                }

                ApplyCurrentBackdrop();
            }
            catch
            {
                CancelWindowTransition();
                throw;
            }
            NativeLog.Write("fullscreen=" + fullScreen + " bounds=" + Bounds);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "fullscreen", fullScreen }, { "scale", fullScreenScale },
                { "transition_id", windowTransitionId }, { "width", browser.ClientSize.Width }, { "height", browser.ClientSize.Height }
            };
        }

        internal async Task<Dictionary<string, object>> CompleteWindowTransitionAsync(string id)
        {
            WindowTransitionForm cover = windowTransition;
            if (cover == null || String.IsNullOrEmpty(id) || id != windowTransitionId)
                return new Dictionary<string, object> { { "ok", false }, { "message", "窗口过渡已结束" } };
            MemoryStream image = new MemoryStream();
            try
            {
                // 即使 React 已提交 DOM 布局，仍通过真实帧截图确认渲染器已完成绘制，DOM 尺寸本身不足以证明首帧上屏。
                Task capture = browser.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
                if (await Task.WhenAny(capture, Task.Delay(1500)) != capture)
                {
                    MemoryStream lateImage = image;
                    Task cleanup = capture.ContinueWith(delegate(Task completed)
                    {
                        lateImage.Dispose();
                        if (completed.IsFaulted) NativeLog.Write("late transition capture failed: " + completed.Exception.Message);
                    }, TaskScheduler.Default);
                    image = null;
                    throw new TimeoutException("WebView transition frame timed out");
                }
                await capture;
                image.Position = 0;
                using (Image frame = Image.FromStream(image))
                {
                    if (frame.Size != browser.ClientSize)
                        throw new InvalidOperationException("WebView transition frame has stale dimensions: " + frame.Size);
                    NativeLog.Write("window.transition.frame_ready id=" + id + " size=" + frame.Size);
                }
                NativeMethods.DwmFlush();
                bool revealed = await cover.RevealAsync();
                NativeLog.Write("window.transition.completed id=" + id + " revealed=" + revealed);
                return new Dictionary<string, object> { { "ok", revealed } };
            }
            catch (Exception exception)
            {
                NativeLog.Write("window.transition.failed id=" + id + " error=" + exception.Message);
                if (Object.ReferenceEquals(windowTransition, cover)) CancelWindowTransition();
                return new Dictionary<string, object> { { "ok", false }, { "message", "窗口过渡未完成" } };
            }
            finally { if (image != null) image.Dispose(); }
        }

        private void CancelWindowTransition()
        {
            WindowTransitionForm cover = windowTransition;
            windowTransition = null;
            windowTransitionId = "";
            if (cover != null && !cover.IsDisposed) cover.Close();
        }

        internal Dictionary<string, object> StartAndroidScreenMirror(string serial, long manualRevision)
        {
            return devices.StartMirror(serial,
                delegate(ScrcpyVideoPacket packet)
                {
                    // 在后台线程手工构造视频帧 JSON，避免主 UI 线程高频执行反射序列化。
                    PostRawScreenMirrorJson(BuildScreenPacketJson(serial, packet), true);
                },
                delegate(ScrcpyStreamState state)
                {
                    Dictionary<string, object> message = state.ToDictionary(String.IsNullOrWhiteSpace(state.Error));
                    message["kind"] = "device-screen-state";
                    PostRawScreenMirrorJson(serializer.Serialize(message), true);
                }, manualRevision);
        }

        private static string BuildScreenPacketJson(string serial, ScrcpyVideoPacket packet)
        {
            StringBuilder sb = new StringBuilder((packet.Data == null ? 0 : packet.Data.Length * 4 / 3) + 192);
            sb.Append("{\"kind\":\"device-screen-packet\",\"serial\":\"");
            AppendJsonEscaped(sb, serial ?? "");
            sb.Append("\",\"data\":\"");
            if (packet.Data != null && packet.Data.Length > 0)
                sb.Append(Convert.ToBase64String(packet.Data));
            sb.Append("\",\"pts\":");
            sb.Append(packet.PresentationTimeUs.ToString(System.Globalization.CultureInfo.InvariantCulture));
            sb.Append(",\"config\":");
            sb.Append(packet.IsConfig ? "true" : "false");
            sb.Append(",\"key_frame\":");
            sb.Append(packet.IsKeyFrame ? "true" : "false");
            sb.Append(",\"width\":");
            sb.Append(packet.Width.ToString(System.Globalization.CultureInfo.InvariantCulture));
            sb.Append(",\"height\":");
            sb.Append(packet.Height.ToString(System.Globalization.CultureInfo.InvariantCulture));
            sb.Append(",\"codec\":\"");
            AppendJsonEscaped(sb, packet.Codec ?? "");
            sb.Append("\"}");
            return sb.ToString();
        }

        private static void AppendJsonEscaped(StringBuilder sb, string value)
        {
            if (String.IsNullOrEmpty(value)) return;
            for (int i = 0; i < value.Length; i++)
            {
                char ch = value[i];
                if (ch == '\\' || ch == '"') { sb.Append('\\'); sb.Append(ch); }
                else if (ch >= 0x20) sb.Append(ch);
            }
        }

        internal Dictionary<string, object> StopAndroidScreenMirror(string serial)
        {
            return devices.StopMirror(serial);
        }

        internal Dictionary<string, object> StartAndroidRecording(string serial)
        {
            return RunDeviceRecordingAction(delegate { return devices.StartRecording(serial); });
        }

        internal Dictionary<string, object> StopAndroidRecording()
        {
            return RunDeviceRecordingAction(delegate { return devices.StopRecording(); });
        }

        private Dictionary<string, object> RunDeviceRecordingAction(Func<Dictionary<string, object>> action)
        {
            try { return action(); }
            finally
            {
                if (Form.ActiveForm == this) ActivateWindow(false);
                System.Windows.Forms.Timer release = new System.Windows.Forms.Timer();
                release.Interval = 500;
                release.Tick += delegate
                {
                    release.Stop();
                    release.Dispose();
                    if (Visible && Form.ActiveForm == this) ActivateWindow(false);
                };
                release.Start();
            }
        }

        internal double SetWindowOpacity(object value, bool persist)
        {
            double opacity = Math.Round(Math.Max(0.0, Math.Min(1.0, JsonUtil.DoubleValue(value, 0.0))), 2);
            if (persist) config.Update(new Dictionary<string, object> { { "window_opacity", opacity } });
            return opacity;
        }

        internal DialogResult ShowPlatformDialog(CommonDialog dialog, Form requestOwner)
        {
            return dialog.ShowDialog(requestOwner != null && !requestOwner.IsDisposed ? requestOwner : this);
        }

        internal Dictionary<string, object> ChooseScreenshotOutputDirectory(Form requestOwner = null)
        {
            try
            {
                using (FolderBrowserDialog dialog = new FolderBrowserDialog())
                {
                    dialog.Description = "选择截图保存文件夹";
                    dialog.SelectedPath = screenshot.OutputDirectory;
                    dialog.ShowNewFolderButton = true;
                    if (ShowPlatformDialog(dialog, requestOwner) != DialogResult.OK)
                        return new Dictionary<string, object> { { "ok", false }, { "cancelled", true } };
                    string path = screenshot.SetOutputDirectory(dialog.SelectedPath);
                    config.Update(new Dictionary<string, object> { { "screenshot_output_dir", path } });
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "path", path }, { "message", "截图保存路径已更新为 " + path }
                    };
                }
            }
            catch (Exception exception)
            {
                return new Dictionary<string, object> { { "ok", false }, { "message", exception.Message } };
            }
        }

        internal Dictionary<string, object> ChooseSubmissionImages(Form requestOwner = null)
        {
            try
            {
                using (OpenFileDialog dialog = new OpenFileDialog())
                {
                    dialog.Title = "选择补充图片";
                    dialog.Filter = "图片文件 (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg";
                    dialog.Multiselect = true;
                    dialog.CheckFileExists = true;
                    dialog.RestoreDirectory = true;
                    if (ShowPlatformDialog(dialog, requestOwner) != DialogResult.OK)
                        return new Dictionary<string, object> { { "ok", false }, { "cancelled", true } };
                    if (dialog.FileNames.Length > 5)
                        return new Dictionary<string, object>
                        {
                            { "ok", false }, { "message", "补充图片最多选择 5 张" }
                        };

                    List<Dictionary<string, object>> items = new List<Dictionary<string, object>>();
                    foreach (string selectedPath in dialog.FileNames.Distinct(StringComparer.OrdinalIgnoreCase))
                    {
                        string path = Path.GetFullPath(selectedPath);
                        items.Add(SubmissionImageItem(path, Path.GetFileName(path)));
                    }
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "items", items.ToArray() }
                    };
                }
            }
            catch (Exception exception)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "message", "无法添加补充图片：" + exception.Message }
                };
            }
        }

        internal Dictionary<string, object> StageSubmissionImage(string dataUrl, string suggestedName)
        {
            string stagedPath = "";
            try
            {
                dataUrl = (dataUrl ?? "").Trim();
                int separator = dataUrl.IndexOf(',');
                if (separator <= 0 || separator > 128 ||
                    !dataUrl.Substring(0, separator).StartsWith("data:image/", StringComparison.OrdinalIgnoreCase) ||
                    dataUrl.Substring(0, separator).IndexOf(";base64", StringComparison.OrdinalIgnoreCase) < 0)
                    throw new InvalidOperationException("剪贴板中没有可用的图片数据");
                if (dataUrl.Length > 15 * 1024 * 1024)
                    throw new InvalidOperationException("粘贴图片不能超过 10 MiB");
                byte[] encoded = Convert.FromBase64String(dataUrl.Substring(separator + 1));
                if (encoded.Length == 0 || encoded.Length > 10L * 1024L * 1024L)
                    throw new InvalidOperationException("粘贴图片不能超过 10 MiB");

                string directory = Path.Combine(config.UserDirectory, "submission_images");
                Directory.CreateDirectory(directory);
                CleanupStagedSubmissionImages(directory);
                stagedPath = Path.Combine(directory, "pasted_" + DateTime.Now.ToString("yyyyMMdd_HHmmss_fff") +
                    "_" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".png");
                using (MemoryStream input = new MemoryStream(encoded, false))
                using (Image source = Image.FromStream(input, true, true))
                using (Bitmap normalized = new Bitmap(source))
                    normalized.Save(stagedPath, System.Drawing.Imaging.ImageFormat.Png);
                FileInfo staged = new FileInfo(stagedPath);
                if (staged.Length > 10L * 1024L * 1024L)
                    throw new InvalidOperationException("转换后的粘贴图片超过 10 MiB");
                Dictionary<string, object> item = SubmissionImageItem(stagedPath,
                    String.IsNullOrWhiteSpace(suggestedName) ? "粘贴图片.png" : Path.GetFileName(suggestedName));
                return new Dictionary<string, object> { { "ok", true }, { "item", item } };
            }
            catch (Exception exception)
            {
                if (stagedPath.Length > 0) try { File.Delete(stagedPath); } catch { }
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "message", "无法粘贴补充图片：" + exception.Message }
                };
            }
        }

        internal Dictionary<string, object> DiscardStagedSubmissionImage(string requestedPath)
        {
            try
            {
                string directory = Path.GetFullPath(Path.Combine(config.UserDirectory, "submission_images"));
                string path = Path.GetFullPath((requestedPath ?? "").Trim());
                if (!String.Equals(Path.GetDirectoryName(path), directory, StringComparison.OrdinalIgnoreCase) ||
                    !System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(path),
                        @"^pasted_\d{8}_\d{6}_\d{3}_[0-9a-f]{8}\.png$",
                        System.Text.RegularExpressions.RegexOptions.IgnoreCase |
                        System.Text.RegularExpressions.RegexOptions.CultureInvariant))
                    throw new InvalidOperationException("暂存图片路径无效");
                if (Directory.Exists(directory) &&
                    (new DirectoryInfo(directory).Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("暂存图片目录不可用");
                if (File.Exists(path))
                {
                    FileInfo file = new FileInfo(path);
                    if ((file.Attributes & FileAttributes.ReparsePoint) != 0)
                        throw new InvalidOperationException("暂存图片路径不可用");
                    file.Delete();
                }
                return new Dictionary<string, object> { { "ok", true } };
            }
            catch (Exception exception)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "message", "无法清理暂存图片：" + exception.Message }
                };
            }
        }

        private static Dictionary<string, object> SubmissionImageItem(string path, string displayName)
        {
            FileInfo file = new FileInfo(path);
            if (!file.Exists) throw new FileNotFoundException("补充图片不存在", path);
            if (file.Length > 10L * 1024L * 1024L)
                throw new InvalidOperationException("补充图片不能超过 10 MiB：" + file.Name);
            using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (Image source = Image.FromStream(input, true, true))
            {
                int maximum = 220;
                double scale = Math.Min(1.0, Math.Min((double)maximum / source.Width,
                    (double)maximum / source.Height));
                int width = Math.Max(1, (int)Math.Round(source.Width * scale));
                int height = Math.Max(1, (int)Math.Round(source.Height * scale));
                using (Bitmap preview = new Bitmap(width, height))
                using (Graphics graphics = Graphics.FromImage(preview))
                using (MemoryStream output = new MemoryStream())
                {
                    graphics.Clear(Color.FromArgb(24, 28, 40));
                    graphics.DrawImage(source, 0, 0, width, height);
                    preview.Save(output, System.Drawing.Imaging.ImageFormat.Jpeg);
                    return new Dictionary<string, object>
                    {
                        { "path", path }, { "name", displayName }, { "size", file.Length },
                        { "width", source.Width }, { "height", source.Height },
                        { "preview_data", "data:image/jpeg;base64," + Convert.ToBase64String(output.ToArray()) }
                    };
                }
            }
        }

        private static void CleanupStagedSubmissionImages(string directory)
        {
            try
            {
                DateTime threshold = DateTime.UtcNow.AddDays(-7);
                foreach (string path in Directory.GetFiles(directory, "pasted_*.png"))
                    try { if (File.GetLastWriteTimeUtc(path) < threshold) File.Delete(path); } catch { }
            }
            catch { }
        }

        internal void ReloadHotkeys()
        {
            if (previewUpdate || !IsHandleCreated) return;
            foreach (int id in new[] { HotkeyMain, HotkeyScreenshot, HotkeyClipboard, HotkeyAiSubmission })
                platform.Hotkeys.Unregister(Handle, id);
            RegisterHotkey(HotkeyMain, JsonUtil.StringValue(ConfigValue("hotkey"), "ctrl+shift+space"));
            RegisterHotkey(HotkeyScreenshot, JsonUtil.StringValue(ConfigValue("screenshot_hotkey"), "ctrl+`"));
            RegisterHotkey(HotkeyClipboard, JsonUtil.StringValue(ConfigValue("clipboard_hotkey"), "ctrl+shift+v"));
            RegisterHotkey(HotkeyAiSubmission,
                JsonUtil.StringValue(ConfigValue("ai_submission_hotkey"), "ctrl+shift+b"));
        }

        private void RegisterHotkey(int id, string expression)
        {
            bool registered = platform.Hotkeys.Register(Handle, id, expression);
            NativeLog.Write("hotkey " + id + " " + expression + " registered=" + registered);
        }

        internal void ApplyCurrentBackdrop()
        {
            if (!IsHandleCreated) return;
            ApplyCurrentBackdropCore();
            RefreshBackdropSurface();
            UpdateFloatingCapsuleTheme();
        }

        private void RefreshBackdropSurface()
        {
            Color background = nativeBackdropActive ? Color.Transparent : BackColor;
            if (browser.DefaultBackgroundColor != background) browser.DefaultBackgroundColor = background;
        }

        private void ApplyCurrentBackdropCore()
        {
            if (!IsHandleCreated) return;
            ApplyThemeMode(Handle,ThemeDarkMode);
            if(SystemInformation.HighContrast){nativeBackdropActive=false;backdrop.Disable(Handle);BackColor=SystemColors.Window;return;}
            if (UsesOpaqueTheme)
            {
                nativeBackdropActive = false;
                backdrop.Disable(Handle);
                BackColor = ThemeWindowColor;
                ApplyOpaqueWindowCorners(Handle, !fullScreen);
                return;
            }
            BackColor = ThemeWindowColor;
            // 仅由原生圆角窗口承担唯一外圆角；页面根容器填满该裁剪区域，避免内部再绘制一层不同半径的圆角。
            nativeBackdropActive = backdrop.Apply(Handle, !fullScreen, ThemeAcrylicTint, ThemeDarkMode);
        }

        private readonly ThemePackageCatalog themePackages;
        private readonly OnlineThemeService onlineThemes;
        internal string ThemeCacheDirectory {get{return themePackages.Bundles.CacheRoot;}}
        internal object GetThemePackages()
        {
            if (!themePackages.Bundles.FullRefreshCompleted)
            {
                QueueBackgroundThemeWarmup();
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "items", themePackages.Bundles.GetLoadedSummaries() }
                };
            }
            return new Dictionary<string, object> { { "ok", true }, { "items", themePackages.Bundles.Refresh() } };
        }
        private void QueueBackgroundThemeWarmup()
        {
            if (Interlocked.Exchange(ref themeWarmupQueued, 1) != 0) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    if (quitting) return;
                    int beforeCount = themePackages.Bundles.GetLoadedSummaries().Length;
                    object[] all = themePackages.Bundles.Refresh();
                    if (!quitting && all.Length != beforeCount)
                        NotifyThemePackagesChanged(false);
                }
                catch (Exception exception)
                {
                    NativeLog.Write("background theme warmup failed: " + exception.Message);
                }
            });
        }
        internal object GetOnlineThemes(){return onlineThemes.GetThemes();}
        internal object InstallOnlineTheme(string id){return onlineThemes.InstallTheme(id);}
        internal object ImportThemePackage(Form owner,bool debugMode)
        {
            if(InvokeRequired)return Invoke(new Func<object>(()=>ImportThemePackage(owner,debugMode)));
            if(!debugMode)return new Dictionary<string,object>{{"ok",false},{"message","请在调试模式中导入可信来源的主题包，主题包含可执行场景脚本"}};
            using(var dialog=new OpenFileDialog{Filter="Iris 主题包 (*.iristheme)|*.iristheme",Title="导入可信主题包"})
            {
                if(dialog.ShowDialog(owner??this)!=DialogResult.OK)return new Dictionary<string,object>{{"ok",true},{"cancelled",true}};
                try{
                    themePackages.Bundles.Import(dialog.FileName,true);
                    NotifyThemePackagesChanged();
                    return new Dictionary<string,object>{{"ok",true}};
                }
                catch(Exception error){return new Dictionary<string,object>{{"ok",false},{"message",error.Message}};}
            }
        }
        internal void NotifyThemePackagesChanged()
        {
            NotifyThemePackagesChanged(true);
        }
        internal void NotifyThemePackagesChanged(bool reapplyBackdrop)
        {
            if(IsDisposed||!IsHandleCreated)return;
            if(InvokeRequired){BeginInvoke(new Action(delegate { NotifyThemePackagesChanged(reapplyBackdrop); }));return;}
            const string updated="{\"kind\":\"theme-packages-updated\"}";
            if(browser.CoreWebView2!=null)browser.CoreWebView2.PostWebMessageAsJson(updated);
            foreach(var window in webViewDialogs.Values.ToArray())if(window.CoreWebView!=null)window.CoreWebView.PostWebMessageAsJson(updated);
            if(!reapplyBackdrop)return;
            ApplyCurrentBackdrop();
            UpdateFloatingCapsuleTheme();
            foreach(var window in webViewDialogs.Values.ToArray())window.ApplyNativeWindowChrome();
        }

        internal object DeleteThemePackage(string id)
        {
            if (InvokeRequired) return Invoke(new Func<object>(() => DeleteThemePackage(id)));
            try
            {
                object[] items = themePackages.Bundles.DeleteImported(id);
                string currentScene = JsonUtil.StringValue(ConfigValue("scene_theme"), "none");
                bool fallbackToClassic = false;
                if (!String.Equals(currentScene, "none", StringComparison.Ordinal) &&
                    !String.Equals(currentScene, "classic", StringComparison.Ordinal) &&
                    !themePackages.IsAvailable(currentScene))
                {
                    fallbackToClassic = true;
                    config.Update(new Dictionary<string, object> { { "scene_theme", "none" } });
                    PostConfigChanged(router.GetDecoratedConfig(), true);
                }
                NotifyThemePackagesChanged();
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "items", items },
                    { "fallback_to_classic", fallbackToClassic }
                };
            }
            catch (Exception error)
            {
                return new Dictionary<string, object> { { "ok", false }, { "message", error.Message } };
            }
        }

        internal object ExportThemePackage(Form owner,string id,bool debugMode)
        {
            if(InvokeRequired)return Invoke(new Func<object>(()=>ExportThemePackage(owner,id,debugMode)));
            if(!debugMode)return new Dictionary<string,object>{{"ok",false},{"message","仅调试模式可导出主题包"}};
            try{
                byte[] bytes=themePackages.Bundles.Export(id,true);
                using(var dialog=new SaveFileDialog{Filter="Iris 主题包 (*.iristheme)|*.iristheme",FileName=id+".iristheme",DefaultExt="iristheme",Title="导出当前主题包"}){
                    if(dialog.ShowDialog(owner??this)!=DialogResult.OK)return new Dictionary<string,object>{{"ok",true},{"cancelled",true}};
                    File.WriteAllBytes(dialog.FileName,bytes);return new Dictionary<string,object>{{"ok",true}};
                }
            }catch(Exception error){return new Dictionary<string,object>{{"ok",false},{"message",error.Message}};}
        }

        internal string NormalizeThemeSelection(string selection) { return themePackages.NormalizeSelection(selection); }
        internal bool IsThemeAvailable(string selection) { return themePackages.IsAvailable(selection); }

        internal bool UsesOpaqueTheme
        {
            get { return themePackages.UsesOpaqueWindow(JsonUtil.StringValue(ConfigValue("scene_theme"), "none")); }
        }

        internal Color ThemeWindowColor
        {
            get { return themePackages.WindowColor(JsonUtil.StringValue(ConfigValue("scene_theme"), "none"),
                JsonUtil.StringValue(ConfigValue("theme"), "dark")); }
        }

        internal Color ThemeAccentColor
        {
            get { return themePackages.AccentColor(JsonUtil.StringValue(ConfigValue("scene_theme"), "none"),
                JsonUtil.StringValue(ConfigValue("theme"), "dark")); }
        }

        internal uint ThemeAcrylicTint { get { return themePackages.AcrylicTint(JsonUtil.StringValue(ConfigValue("scene_theme"),"none"),JsonUtil.StringValue(ConfigValue("theme"),"dark")); } }
        internal bool ThemeDarkMode { get { return themePackages.DarkMode(JsonUtil.StringValue(ConfigValue("scene_theme"),"none"),JsonUtil.StringValue(ConfigValue("theme"),"dark")); } }

        internal static void ApplyOpaqueWindowCorners(IntPtr window, bool rounded)
        {
            if (WindowsAcrylicBackdrop.WindowsBuild < 22000) return;
            int corner = rounded ? 2 : 1;
            NativeMethods.DwmSetWindowAttribute(window, 33, ref corner, sizeof(int));
        }

        internal static void ApplyThemeMode(IntPtr window,bool darkMode)
        {
            if(WindowsAcrylicBackdrop.WindowsBuild<22000)return;
            int value=darkMode?1:0;NativeMethods.DwmSetWindowAttribute(window,20,ref value,sizeof(int));
        }

        private void PositionMainWindow()
        {
            if (fullScreen)
            {
                MinimumSize = Size.Empty;
                Rectangle target = fullScreenBounds.Width > 0 && fullScreenBounds.Height > 0
                    ? fullScreenBounds
                    : Screen.PrimaryScreen.Bounds;
                Bounds = target;
                Screen fsScreen = Screen.FromRectangle(target);
                ApplyMainUiZoom(ResolveUiZoomForScreen(fsScreen, DisplayScale.GetDpiScaleForScreen(fsScreen)));
                return;
            }
            Screen screen = Screen.PrimaryScreen;
            Rectangle area = screen.WorkingArea;
            if (windowedBounds.Width > 0)
            {
                screen = Screen.FromRectangle(windowedBounds);
                area = screen.WorkingArea;
                double totalScale = ResolveTotalScaleForScreen(screen);
                currentAppliedTotalScale = totalScale;
                MinimumSize = MainWindowGeometry.MinimumFor(area, totalScale);
                Bounds = MainWindowGeometry.FitBounds(windowedBounds, area, totalScale);
                ApplyMainWindowProportionalZoom(Bounds.Width, screen, DisplayScale.GetDpiScaleForScreen(screen));
                return;
            }
            double primaryScale = ResolveTotalScaleForScreen(screen);
            currentAppliedTotalScale = primaryScale;
            MinimumSize = MainWindowGeometry.MinimumFor(area, primaryScale);
            Size size = MainWindowGeometry.FitLogicalSize(JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth), area, primaryScale);
            Bounds = new Rectangle(area.Left + (area.Width - size.Width) / 2,
                area.Top + (area.Height - size.Height) / 2, size.Width, size.Height);
            ApplyMainWindowProportionalZoom(Bounds.Width, screen, DisplayScale.GetDpiScaleForScreen(screen));
        }

        private Rectangle NormalizeWindowBounds(Rectangle source)
        {
            if (source.Width <= 0 || source.Height <= 0)
            {
                Screen primaryScreen = Screen.PrimaryScreen;
                Rectangle primary = primaryScreen.WorkingArea;
                double primaryScale = ResolveTotalScaleForScreen(primaryScreen);
                Size size = MainWindowGeometry.FitLogicalSize(JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth), primary, primaryScale);
                return new Rectangle(primary.Left + (primary.Width - size.Width) / 2,
                    primary.Top + (primary.Height - size.Height) / 2, size.Width, size.Height);
            }
            Screen sourceScreen = Screen.FromRectangle(source);
            Rectangle area = sourceScreen.WorkingArea;
            double totalScale = ResolveTotalScaleForScreen(sourceScreen);
            return MainWindowGeometry.FitBounds(source, area, totalScale);
        }

        private void RestoreWindowedBounds()
        {
            if (windowedBounds.Width <= 0 || windowedBounds.Height <= 0)
            {
                PositionMainWindow();
                return;
            }

            Bounds = NormalizeWindowBounds(windowedBounds);
        }

        private void MigrateMainWindowSize()
        {
            Dictionary<string, object> current = config.Get();
            object widthValue;
            object heightValue;
            int width = current.TryGetValue("window_width", out widthValue)
                ? JsonUtil.IntValue(widthValue, OriginalMainWindowWidth)
                : OriginalMainWindowWidth;
            int height = current.TryGetValue("window_height", out heightValue)
                ? JsonUtil.IntValue(heightValue, OriginalMainWindowHeight)
                : OriginalMainWindowHeight;
            bool originalSize = width == OriginalMainWindowWidth && height == OriginalMainWindowHeight;
            bool previousSize = width == PreviousMainWindowWidth && height == PreviousMainWindowHeight;
            if (!originalSize && !previousSize) return;
            config.Update(new Dictionary<string, object>
            {
                { "window_width", DefaultMainWindowWidth },
                { "window_height", DefaultMainWindowHeight }
            });
            NativeLog.Write("main window size migrated to " + DefaultMainWindowWidth + "x" + DefaultMainWindowHeight);
        }

        private void MigrateDefaultFontSizes()
        {
            Dictionary<string, object> current = config.Get();
            object rawAppTitle;
            object rawFeatureTitle;
            object rawFeatureBody;
            object rawDescription;
            int appTitle = current.TryGetValue("font_app_title_size", out rawAppTitle)
                ? JsonUtil.IntValue(rawAppTitle, 14) : 14;
            int featureTitle = current.TryGetValue("font_feature_title_size", out rawFeatureTitle)
                ? JsonUtil.IntValue(rawFeatureTitle, 25) : 25;
            int featureBody = current.TryGetValue("font_feature_body_size", out rawFeatureBody)
                ? JsonUtil.IntValue(rawFeatureBody, 12) : 12;
            int description = current.TryGetValue("font_description_size", out rawDescription)
                ? JsonUtil.IntValue(rawDescription, 10) : 10;
            if (appTitle != 14 || featureTitle != 25 || featureBody != 12 || description != 10) return;
            config.Update(new Dictionary<string, object>
            {
                { "font_app_title_size", 15 },
                { "font_feature_title_size", 28 },
                { "font_feature_body_size", 13 },
                { "font_description_size", 11 }
            });
            NativeLog.Write("default font sizes migrated to 15/28/13/11");
        }

        internal Rectangle GetClipboardWindowBounds(Screen targetScreen = null)
        {
            Screen screen = targetScreen ?? Screen.FromPoint(Cursor.Position);
            Rectangle area = screen.WorkingArea;
            Rectangle screenBounds = screen.Bounds;
            int percent = Math.Max(60, Math.Min(100, JsonUtil.IntValue(ConfigValue("clipboard_history_width"), 100)));
            double totalScale = ResolveTotalScaleForScreen(screen);
            int minWidth = (int)Math.Round(640 * totalScale);
            int preferredHeight = (int)Math.Round(296 * totalScale);
            int minHeight = (int)Math.Round(260 * totalScale);
            int maxHeight = (int)Math.Round(340 * totalScale);
            int maxAllowedHeight = Math.Max(minHeight, Math.Min(area.Height, (int)Math.Round(screenBounds.Height * 0.42)));
            int width = Math.Min(area.Width, Math.Max(minWidth, area.Width * percent / 100));
            int rawHeight = Math.Max(preferredHeight, Math.Min(maxHeight, area.Height / 4));
            int height = Math.Min(area.Height, Math.Min(maxAllowedHeight, Math.Max(minHeight, rawHeight)));
            // 使用显示器物理底边定位，使剪贴板弹窗紧贴屏幕底缘展示，同时约束宽度与高度在各分辨率下保持稳定不溢出。
            int left = Math.Max(area.Left, Math.Min(area.Left + (area.Width - width) / 2, area.Right - width));
            int top = Math.Max(screenBounds.Top, screenBounds.Bottom - height);
            Rectangle bounds = new Rectangle(left, top, width, height);
            NativeLog.Write("clipboard bounds=" + bounds + " workArea=" + area + " scale=" + totalScale.ToString("0.##"));
            return bounds;
        }

        internal Rectangle GetScreenshotWindowBounds()
        {
            return SystemInformation.VirtualScreen;
        }

        private void ActivateWindow(bool keepTopMost)
        {
            if (!Visible) return;
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            uint foregroundProcess = 0;
            uint foregroundThread = foreground == IntPtr.Zero
                ? 0 : NativeMethods.GetWindowThreadProcessId(foreground, out foregroundProcess);
            uint currentThread = NativeMethods.GetCurrentThreadId();
            bool attached = foregroundThread != 0 && foregroundThread != currentThread &&
                NativeMethods.AttachThreadInput(currentThread, foregroundThread, true);
            bool activated = false;
            bool isForeground = false;
            try
            {
                if (IsMainWindowIconic())
                {
                    WindowState = FormWindowState.Normal;
                    NativeMethods.ShowWindow(Handle, NativeMethods.SW_RESTORE);
                }
                TopMost = keepTopMost;
                // 点击通知或热键激活时，前台输入队列可能属于其他应用；先读取真实前台句柄再短时附加输入线程，避免过早 Activate 导致绕过置前兜底。
                NativeMethods.BringWindowToTop(Handle);
                NativeMethods.SetActiveWindow(Handle);
                activated = NativeMethods.SetForegroundWindow(Handle);
                isForeground = activated && NativeMethods.GetForegroundWindow() == Handle;
                if (!isForeground && !keepTopMost)
                {
                    // 部分 Windows 构建版本仍会拒绝通知或后台激活后的首次置前请求；通过一次瞬时 TopMost 脉冲建立合法 Z 序切换，随后立即恢复。
                    TopMost = true;
                    NativeMethods.BringWindowToTop(Handle);
                    NativeMethods.SetActiveWindow(Handle);
                    activated = NativeMethods.SetForegroundWindow(Handle);
                    isForeground = activated && NativeMethods.GetForegroundWindow() == Handle;
                }
                Activate();
                BringToFront();
                browser.Focus();
            }
            finally
            {
                if (attached) NativeMethods.AttachThreadInput(currentThread, foregroundThread, false);
                TopMost = keepTopMost;
            }
            NativeLog.Write("main window activation foreground=" + isForeground +
                " attached_input=" + attached + " previous=" + foreground + " bounds=" + Bounds);
        }

        private void HandleScreenMirrorControl(Dictionary<string, object> request)
        {
            string action = JsonUtil.StringValue(Get(request, "action"), "");
            if (action == "back")
            {
                devices.SendMirrorBack();
                return;
            }
            if (action == "text")
            {
                devices.SendMirrorText(JsonUtil.StringValue(Get(request, "text"), ""));
                return;
            }
            if (action == "key")
            {
                devices.SendMirrorKey(
                    JsonUtil.IntValue(Get(request, "key_action"), 0),
                    JsonUtil.IntValue(Get(request, "key_code"), 0),
                    JsonUtil.IntValue(Get(request, "repeat"), 0),
                    JsonUtil.IntValue(Get(request, "meta_state"), 0));
                return;
            }
            if (action == "touch")
            {
                ulong pointerId = 1;
                try { pointerId = Convert.ToUInt64(Get(request, "pointer_id")); } catch { }
                devices.SendMirrorTouch(
                    JsonUtil.IntValue(Get(request, "touch_action"), 0),
                    pointerId,
                    JsonUtil.IntValue(Get(request, "x"), 0),
                    JsonUtil.IntValue(Get(request, "y"), 0),
                    JsonUtil.IntValue(Get(request, "screen_width"), 0),
                    JsonUtil.IntValue(Get(request, "screen_height"), 0),
                    JsonUtil.DoubleValue(Get(request, "pressure"), 1),
                    JsonUtil.IntValue(Get(request, "buttons"), 1));
            }
        }

        private void OnUpdateStateChanged(Dictionary<string, object> state)
        {
            if (state == null) return;
            PostScreenMirrorMessage(new Dictionary<string, object>
            {
                { "kind", "update-state-changed" },
                { "state", state }
            });
        }

        private void PostRawScreenMirrorJson(string json, bool forwardToIosScreen)
        {
            if (quitting || IsDisposed || Disposing || String.IsNullOrEmpty(json)) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    if (quitting || !ready || browser.CoreWebView2 == null) return;
                    try { browser.CoreWebView2.PostWebMessageAsJson(json); }
                    catch { }
                    if (!forwardToIosScreen) return;
                    foreach (WebViewDialogForm dialog in webViewDialogs.Values)
                    {
                        if (dialog == null || dialog.IsDisposed || dialog.CoreWebView == null) continue;
                        if (!String.Equals(dialog.DialogType, "ios-screen", StringComparison.OrdinalIgnoreCase)) continue;
                        try { dialog.CoreWebView.PostWebMessageAsJson(json); }
                        catch { }
                    }
                });
            }
            catch { }
        }

        private void PostScreenMirrorMessage(Dictionary<string, object> message)
        {
            if (quitting || IsDisposed || Disposing) return;
            try
            {
                string json = serializer.Serialize(message);
                PostRawScreenMirrorJson(json, false);
            }
            catch { }
        }

        private void Execute(string script)
        {
            if (!ready || browser.CoreWebView2 == null) return;
            try { browser.CoreWebView2.ExecuteScriptAsync(script); }
            catch { }
        }

        private void PollClipboard()
        {
            if (screenshotActive || quitting) return;
            try
            {
                if (clipboard.Poll(NotifyClipboardUpdatedAsync)) PostClipboardChangedMessage();
            }
            catch { }
        }

        private void NotifyClipboardUpdatedAsync()
        {
            if (quitting || IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(new Action(PostClipboardChangedMessage)); }
            catch { }
        }

        private void PostClipboardChangedMessage()
        {
            if (!ready || browser.CoreWebView2 == null || quitting) return;
            try { browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"clipboard-updated\"}"); }
            catch { }
            foreach (WebViewDialogForm dialog in webViewDialogs.Values
                .Where(item => String.Equals(item.DialogType, "clipboard", StringComparison.OrdinalIgnoreCase))
                .ToArray())
            {
                try
                {
                    if (dialog.CoreWebView != null)
                        dialog.CoreWebView.PostWebMessageAsJson("{\"kind\":\"clipboard-updated\"}");
                }
                catch { }
            }
        }

        private static bool HasVisualConfigPatch(object[] callArgs)
        {
            if (callArgs == null || callArgs.Length == 0) return false;
            Dictionary<string, object> patch = callArgs[0] as Dictionary<string, object>;
            if (patch == null) return false;
            return patch.ContainsKey("theme") || patch.ContainsKey("scene_theme") ||
                patch.ContainsKey("visual_mode") || patch.ContainsKey("window_opacity");
        }

        private static object SummarizeRpcResponseForLog(string method, Dictionary<string, object> response)
        {
            if (response == null) return null;
            if (method == "device_asset_request" || method == "get_android_device_info" || method == "get_android_device_imeis") return new { ok = Get(response, "ok") };
            bool isClipboard = method.IndexOf("clipboard", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!JsonUtil.BoolValue(Get(response, "ok"), false))
                return isClipboard ? LogRedactor.Sanitize(response, true) : response;
            object result = Get(response, "result");
            Dictionary<string, object> resultMap = result as Dictionary<string, object>;
            if (resultMap != null && resultMap.ContainsKey("ok") && !JsonUtil.BoolValue(Get(resultMap, "ok"), true))
                return isClipboard ? LogRedactor.Sanitize(response, true) : response;
            if (String.Equals(method, "get_clipboard_history", StringComparison.Ordinal) ||
                String.Equals(method, "get_screenshot_history", StringComparison.Ordinal))
            {
                Array items = result as Array;
                ICollection collection = result as ICollection;
                int count = items != null ? items.Length : (collection != null ? collection.Count : -1);
                return new Dictionary<string, object>
                {
                    { "kind", "rpc-result" }, { "id", Get(response, "id") }, { "ok", true },
                    { "summary", count >= 0 ? "items=" + count : "summarized" }
                };
            }
            if (String.Equals(method, "get_theme_packages", StringComparison.Ordinal) ||
                String.Equals(method, "get_online_themes", StringComparison.Ordinal))
            {
                Array items = resultMap != null ? Get(resultMap, "items") as Array : null;
                return new Dictionary<string, object>
                {
                    { "kind", "rpc-result" }, { "id", Get(response, "id") }, { "ok", true },
                    { "summary", "themes=" + (items != null ? items.Length : 0) }
                };
            }
            if (String.Equals(method, "get_config", StringComparison.Ordinal) ||
                String.Equals(method, "save_config", StringComparison.Ordinal) ||
                String.Equals(method, "get_webview_dialog_context", StringComparison.Ordinal) ||
                String.Equals(method, "get_pending_screenshot", StringComparison.Ordinal) ||
                String.Equals(method, "get_screenshot_history_item", StringComparison.Ordinal))
            {
                return new Dictionary<string, object>
                {
                    { "kind", "rpc-result" }, { "id", Get(response, "id") }, { "ok", true },
                    { "summary", resultMap != null ? "keys=" + resultMap.Count : "summarized" }
                };
            }
            return isClipboard ? LogRedactor.Sanitize(response, true) : response;
        }

        private void PostConfigChanged(Dictionary<string, object> configValue, bool refreshWindowChrome)
        {
            if (configValue == null || quitting) return;
            string message = serializer.Serialize(new Dictionary<string, object>
            {
                { "kind", "config-updated" },
                { "config", configValue }
            });
            if (browser.CoreWebView2 != null) browser.CoreWebView2.PostWebMessageAsJson(message);
            foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
            {
                try
                {
                    if (refreshWindowChrome) dialog.ApplyNativeWindowChrome();
                    if (dialog.CoreWebView != null)
                        dialog.CoreWebView.PostWebMessageAsJson(message);
                }
                catch { }
            }
        }

        private void SetupTray()
        {
            if (trayIcon != null) return;
            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("打开 Iris", null, delegate { ShowMainWindow(); });
            menu.Items.Add("剪贴板历史", null, delegate { ShowClipboardWindow(); });
            ToolStripMenuItem capsuleMenuItem = new ToolStripMenuItem("桌面悬浮球");
            capsuleMenuItem.Click += delegate
            {
                bool currentEnabled = ConfigBool("floating_ball_enabled", true);
                SetFloatingCapsuleEnabled(!currentEnabled);
            };
            menu.Items.Add(capsuleMenuItem);
            menu.Opening += delegate
            {
                capsuleMenuItem.Checked = ConfigBool("floating_ball_enabled", true);
            };
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, delegate { QuitApplication(); });
            trayIcon = new NotifyIcon();
            trayIcon.Icon = Icon ?? SystemIcons.Application;
            trayIcon.Text = "Iris";
            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.MouseClick += delegate(object sender, MouseEventArgs args)
            {
                if (args.Button == MouseButtons.Left) ShowTrayWindow();
            };
        }

        private void OnPowerModeChanged(object sender, PowerModeChangedEventArgs args)
        {
            if (args.Mode == PowerModes.Resume) ScheduleHotkeyRecovery();
        }

        private void ScheduleHotkeyRecovery()
        {
            System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
            timer.Interval = 1200;
            timer.Tick += delegate
            {
                timer.Stop();
                timer.Dispose();
                ReloadHotkeys();
            };
            timer.Start();
        }

        private FloatingCapsuleTheme BuildFloatingCapsuleTheme()
        {
            if (SystemInformation.HighContrast)
            {
                return new FloatingCapsuleTheme
                {
                    DarkMode = SystemColors.Window.GetBrightness() < 0.5f,
                    Surface = SystemColors.Window,
                    Border = SystemColors.WindowText,
                    Text = SystemColors.WindowText,
                    MutedText = SystemColors.GrayText,
                    HoverBg = Color.FromArgb(48, SystemColors.Highlight.R, SystemColors.Highlight.G, SystemColors.Highlight.B),
                    Accent = SystemColors.Highlight
                };
            }
            bool dark = String.Equals(JsonUtil.StringValue(ConfigValue("theme"), "dark"), "dark", StringComparison.OrdinalIgnoreCase);
            Color baseColor = ThemeWindowColor;
            Color accent = ThemeAccentColor;
            return new FloatingCapsuleTheme
            {
                DarkMode = dark,
                Surface = Color.FromArgb(dark ? 232 : 242, baseColor.R, baseColor.G, baseColor.B),
                Border = dark ? Color.FromArgb(52, 255, 255, 255) : Color.FromArgb(38, 15, 23, 42),
                Text = dark ? Color.FromArgb(245, 232, 236, 248) : Color.FromArgb(245, 31, 41, 55),
                MutedText = dark ? Color.FromArgb(210, 154, 167, 194) : Color.FromArgb(210, 100, 116, 139),
                HoverBg = dark ? Color.FromArgb(28, 255, 255, 255) : Color.FromArgb(18, 15, 23, 42),
                Accent = accent
            };
        }

        private void EnsureFloatingCapsule()
        {
            if (quitting || IsDisposed || previewUpdate || selfTest) return;
            if (floatingCapsule == null)
            {
                floatingCapsule = new FloatingCapsuleForm(
                    delegate { if (!awaitingUpdateStartup) CaptureScreenshot(true); },
                    delegate { if (!awaitingUpdateStartup) ShowClipboardWindow(); },
                    delegate { if (!awaitingUpdateStartup) ShowAiSubmissionWindow(); },
                    ToggleMainWindowFromCapsule,
                    UpdateFloatingCapsuleDock,
                    delegate { SetFloatingCapsuleEnabled(false); },
                    QuitApplication,
                    delegate
                    {
                        if (!awaitingUpdateStartup && ready && !screenshotActive)
                            OpenWebViewDialog("submission-records", new Dictionary<string, object>());
                    });
            }
            Dictionary<string, object> initialToolState = devices.GetState() as Dictionary<string, object>;
            if (initialToolState != null)
            {
                Dictionary<string, object> monitor = Get(initialToolState, "monitor") as Dictionary<string, object>;
                Dictionary<string, object> recording = Get(initialToolState, "recording") as Dictionary<string, object>;
                deviceMonitorActive = monitor != null && JsonUtil.BoolValue(Get(monitor, "active"), false);
                deviceRecordingActive = recording != null && JsonUtil.BoolValue(Get(recording, "active"), false);
            }
            floatingCapsule.ApplyTheme(BuildFloatingCapsuleTheme());
            ApplyFloatingCapsuleConfig();
            RefreshFloatingCapsuleStatus();
        }

        internal void ApplyFloatingCapsuleConfig()
        {
            if (quitting || IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(ApplyFloatingCapsuleConfig)); } catch { }
                return;
            }
            if (floatingCapsule == null)
            {
                if (!ready || previewUpdate || selfTest) return;
                EnsureFloatingCapsule();
                return;
            }
            bool enabled = ConfigBool("floating_ball_enabled", true);
            string side = JsonUtil.StringValue(ConfigValue("floating_ball_side"), "right");
            double ratio = 0.46;
            object rawRatio = ConfigValue("floating_ball_y_ratio");
            if (rawRatio != null)
            {
                double parsed;
                if (Double.TryParse(Convert.ToString(rawRatio, System.Globalization.CultureInfo.InvariantCulture),
                    System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out parsed) &&
                    !Double.IsNaN(parsed) && !Double.IsInfinity(parsed))
                {
                    ratio = parsed;
                }
            }
            string screenName = JsonUtil.StringValue(ConfigValue("floating_ball_screen"), "");
            floatingCapsule.ApplyConfig(enabled, side, ratio, screenName);
        }

        private void UpdateFloatingCapsuleTheme()
        {
            if (floatingCapsule == null || quitting || IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(UpdateFloatingCapsuleTheme)); } catch { }
                return;
            }
            floatingCapsule.ApplyTheme(BuildFloatingCapsuleTheme());
        }

        private void ToggleMainWindowFromCapsule()
        {
            if (quitting || IsDisposed) return;
            if (Visible && WindowState != FormWindowState.Minimized && NativeMethods.GetForegroundWindow() == Handle)
                HideIris();
            else
                ShowMainWindow();
        }

        private void UpdateFloatingCapsuleDock(string side, double ratio, string screenName)
        {
            if (quitting || IsDisposed) return;
            string safeSide = String.Equals(side, "left", StringComparison.OrdinalIgnoreCase) ? "left" : "right";
            double safeRatio = Math.Round(Math.Max(0.08, Math.Min(0.88, ratio)), 4);
            string safeScreen = (screenName ?? "").Trim();
            if (safeScreen.Length > 128) safeScreen = safeScreen.Substring(0, 128);
            config.Update(new Dictionary<string, object>
            {
                { "floating_ball_side", safeSide },
                { "floating_ball_y_ratio", safeRatio },
                { "floating_ball_screen", safeScreen }
            });
            PostConfigChanged(router.GetDecoratedConfig(), false);
        }

        private void SetFloatingCapsuleEnabled(bool enabled)
        {
            if (quitting || IsDisposed) return;
            config.Update(new Dictionary<string, object> { { "floating_ball_enabled", enabled } });
            ApplyFloatingCapsuleConfig();
            PostConfigChanged(router.GetDecoratedConfig(), false);
        }

        private void UpdateDeviceActivityIndicators(bool monitorActive, bool recordingActive)
        {
            if (quitting || IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { UpdateDeviceActivityIndicators(monitorActive, recordingActive); })); } catch { }
                return;
            }
            if (deviceMonitorActive == monitorActive && deviceRecordingActive == recordingActive) return;
            deviceMonitorActive = monitorActive;
            deviceRecordingActive = recordingActive;
            RefreshFloatingCapsuleStatus();
        }

        private static bool IsMonitorDialogType(string dialogType)
        {
            return String.Equals(dialogType, "monitor-report", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(dialogType, "monitor-confirm", StringComparison.OrdinalIgnoreCase);
        }

        private bool HasOpenMonitorDialog()
        {
            foreach (WebViewDialogForm dialog in webViewDialogs.Values)
            {
                if (dialog == null || dialog.IsDisposed) continue;
                if (IsMonitorDialogType(dialog.DialogType))
                    return true;
            }
            return false;
        }

        private void UpdateSubmissionStatusSummary(int analyzingCount, int pendingConfirmationCount)
        {
            if (quitting || IsDisposed) return;
            int nextAnalyzing = Math.Max(0, analyzingCount);
            int nextPending = Math.Max(0, pendingConfirmationCount);
            Action update = delegate
            {
                if (quitting || IsDisposed) return;
                if (trackedAnalyzingCount == nextAnalyzing && trackedPendingConfirmationCount == nextPending) return;
                trackedAnalyzingCount = nextAnalyzing;
                trackedPendingConfirmationCount = nextPending;
                RefreshFloatingCapsuleStatus();
            };
            if (IsHandleCreated && InvokeRequired)
            {
                try { BeginInvoke(update); } catch { }
            }
            else
            {
                update();
            }
        }

        private void RefreshFloatingCapsuleStatus()
        {
            if (floatingCapsule == null || quitting || IsDisposed) return;
            int pendingCount = trackedPendingConfirmationCount;
            bool analyzing = trackedAnalyzingCount > 0;
            bool aiAvailable = deviceMonitorActive || HasOpenMonitorDialog();
            if (pendingCount > 0)
            {
                floatingCapsule.ApplyStatus(FloatingCapsuleStatusKind.PendingConfirmation, "待回显 (" + pendingCount + ")", aiAvailable);
            }
            else if (analyzing)
            {
                floatingCapsule.ApplyStatus(FloatingCapsuleStatusKind.Analyzing, "AI 分析中", aiAvailable);
            }
            else if (deviceMonitorActive || deviceRecordingActive)
            {
                floatingCapsule.ApplyStatus(FloatingCapsuleStatusKind.Recording, "录屏进行中", aiAvailable);
            }
            else
            {
                floatingCapsule.ApplyStatus(FloatingCapsuleStatusKind.Idle, "Iris 就绪", aiAvailable);
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs args)
        {
            if (quitting) return;
            args.Cancel = true;
            HideIris();
        }

        internal void QuitApplication()
        {
            if (quitting) return;
            quitting = true;
            if (webViewDiagnostics != null) webViewDiagnostics.Dispose();
            if (chromiumGpuLog != null) chromiumGpuLog.Dispose();
            updateRestartTimer.Dispose();
            updates.StateChanged -= OnUpdateStateChanged;
            updates.StopBackgroundChecks();
            CancelWindowTransition();
            Stopwatch shutdown = Stopwatch.StartNew();
            NativeLog.Write("shutdown requested");
            HideScreenshotWindows();
            ReleaseScreenshotCapture();
            screenshot.WaitForHistory();
            clipboard.WaitForPendingWork(1500);
            clipboardTimer.Stop();
            clipboardTimer.Dispose();
            if (themeWarmupTimer != null)
            {
                themeWarmupTimer.Stop();
                themeWarmupTimer.Dispose();
                themeWarmupTimer = null;
            }
            if (screenshotPreloadTimer != null)
            {
                screenshotPreloadTimer.Stop();
                screenshotPreloadTimer.Dispose();
                screenshotPreloadTimer = null;
            }
            deviceNotificationTimer.Stop();
            deviceNotificationTimer.Dispose();
            aetherDisposeTimer.Stop();
            aetherDisposeTimer.Dispose();
            ShowInTaskbar = false;
            Hide();
            try { if (onlineThemes != null) onlineThemes.Dispose(); } catch { }
            try { releases.Dispose(); } catch { }
            try { clipboard.Dispose(); } catch { }
            try { pcLogs.Dispose(); } catch { }
            foreach (int id in new[] { HotkeyMain, HotkeyScreenshot, HotkeyClipboard, HotkeyAiSubmission })
                platform.Hotkeys.Unregister(Handle, id);
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            if (feedbackNotifications != null)
            {
                feedbackNotifications.Dispose();
                feedbackNotifications = null;
            }
            if (deviceNotifications != null)
            {
                deviceNotifications.Dispose();
                deviceNotifications = null;
            }
            if (trayIcon != null)
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }
            if (floatingCapsule != null)
            {
                try { floatingCapsule.Dispose(); } catch { }
                floatingCapsule = null;
            }
            DisposeAetherBrowser();
            foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
            {
                try { dialog.CloseFromHost(); } catch { }
            }
            webViewDialogs.Clear();
            webViewDialogContexts.Clear();
            webViewDialogParents.Clear();
            webViewDialogResultSent.Clear();
            devices.RecordingInterrupted -= OnRecordingInterrupted;
            devices.DeviceConnectionChanged -= NotifyDeviceConnectionState;
            devices.DeviceRecordingStarted -= OnDeviceRecordingStarted;
            devices.Dispose();
            NativeLog.Write("shutdown cleanup completed ms=" + shutdown.ElapsedMilliseconds);
            Close();
            Application.Exit();
        }

        private object ConfigValue(string key) { object value; return config.Get().TryGetValue(key, out value) ? value : null; }
        private static bool ResponseSucceeded(object result)
        {
            Dictionary<string, object> payload = result as Dictionary<string, object>;
            object ok;
            return payload != null && payload.TryGetValue("ok", out ok) && JsonUtil.BoolValue(ok, false);
        }
        private bool ConfigBool(string key, bool fallback) { return JsonUtil.BoolValue(ConfigValue(key), fallback); }
        private static object Get(Dictionary<string, object> dictionary, string key) { object value; return dictionary.TryGetValue(key, out value) ? value : null; }
        private static object[] ToArray(object value)
        {
            object[] array = value as object[];
            if (array != null) return array;
            IEnumerable sequence = value as IEnumerable;
            if (sequence == null || value is string) return new object[0];
            return sequence.Cast<object>().ToArray();
        }
    }
}

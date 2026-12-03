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

namespace DeskFlow.Native
{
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
        private const int DeviceMeshPreferredViewportWidth = 1280;
        private const string DeviceMeshUrl = "http://192.168.2.85/#jobs";
        // Submissions carry the defect frame to the server, so the local
        // snapshots kept for the system viewer are removed once accepted.
        private static readonly HashSet<string> SubmissionMethods = new HashSet<string>(StringComparer.Ordinal)
        {
            "submit_android_monitor_ai_analysis",
            "submit_android_log_record_ai_analysis",
            "submit_screenshot_ai_analysis"
        };

        private const string BridgeScript = @"(function(){
if(window.deskflowNative&&window.deskflowNative.api)return;
var pending={},sequence=0;
function invoke(method,args){return new Promise(function(resolve,reject){var id=String(++sequence);pending[id]={resolve:resolve,reject:reject};window.chrome.webview.postMessage({kind:'rpc',id:id,method:method,args:args});});}
var api=new Proxy({}, {get:function(target,method){if(method==='then')return undefined;return function(){return invoke(String(method),Array.prototype.slice.call(arguments));};}});
window.deskflowNative={api:api};
window.chrome.webview.addEventListener('message',function(event){var message=event.data||{};if(message.kind!=='rpc-result')return;var task=pending[String(message.id)];if(!task)return;delete pending[String(message.id)];if(message.ok)task.resolve(message.result);else task.reject(new Error(message.error||'Native API error'));});
function markNative(){if(document.documentElement)document.documentElement.classList.add('native-host');}
markNative();document.addEventListener('DOMContentLoaded',markNative,{once:true});
 document.addEventListener('pointerdown',function(event){var region=event.target&&event.target.closest?event.target.closest('.native-drag-region'):null;if(!region||event.target.closest('button,input,select,textarea,a,[role=button]'))return;event.preventDefault();event.stopPropagation();window.chrome.webview.postMessage('window:drag');});
setTimeout(function(){window.dispatchEvent(new Event('deskflowready'));},0);
})();";

        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly WebView2 browser;
        private WebView2 deviceMeshBrowser;
        private CoreWebView2Environment webViewEnvironment;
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
        private readonly ApiRouter router;
        private readonly IPlatformServices platform;
        private readonly System.Windows.Forms.Timer clipboardTimer;
        private readonly System.Windows.Forms.Timer deviceNotificationTimer;
        private readonly WindowsAcrylicBackdrop backdrop = new WindowsAcrylicBackdrop();
        private readonly System.Windows.Forms.Timer deviceMeshDisposeTimer;
        private readonly bool showOnReady;
        private readonly bool selfTest;
        private readonly bool packagedApplication;
        private NotifyIcon trayIcon;
        private IDesktopNotificationService feedbackNotifications;
        private IDesktopNotificationService deviceNotifications;
        private bool notificationServiceUnavailable;
        private DeviceConnectionNotifications deviceConnectionNotifications;
        private bool ready;
        private bool? reportedWindowVisibility;
        private long windowVisibilityRevision;
        private bool quitting;
        private bool clipboardListenerRegistered;
        private bool screenshotActive;
        private bool suspendAutoHide;
        private bool autoHideOnDeactivate;
        private Dictionary<string, object> pendingScreenshot;
        private ScreenshotCapture pendingScreenshotCapture;
        private Task<Dictionary<string, object>> pendingScreenshotEncoding;
        private Stopwatch screenshotStartupTimer;
        private DateTime focusGraceUntil = DateTime.MinValue;
        private string activeView = "settings";
        private bool mainWindowShown;
        private bool fullScreen;
        private bool separateScreenMode;
        private int phoneToolsActivated;
        private bool nativeBackdropActive;
        private bool nativeWindowMoveActive;
        private bool externalActivationRequested;
        private bool startupActivationRequested;
        private bool deviceToolsActivationRequested;
        private double fullScreenScale = 1.0;
        private Rectangle windowedBounds;
        private Rectangle fullScreenBounds;
        private Rectangle minimizedMainBounds;
        private WindowTransitionForm windowTransition;
        private string windowTransitionId = "";
        private int mainResizeEdge;
        private Point mainResizeStartPoint;
        private Rectangle mainResizeStartBounds;

        internal bool DialogDevToolsEnabled { get { return ConfigBool("dev_mode", false); } }
        internal string DialogDeviceOutputDirectory { get { return devices.OutputDirectory; } }
        internal string DialogClipboardImageDirectory { get { return clipboard.ImageDirectory; } }

        internal MainForm(bool showAfterLoad, bool runSelfTest, bool isPackagedApplication)
            : this(showAfterLoad, runSelfTest, isPackagedApplication, new WindowsPlatformServices())
        {
        }

        internal MainForm(bool showAfterLoad, bool runSelfTest, bool isPackagedApplication,
            IPlatformServices platformServices)
        {
            if (platformServices == null) throw new ArgumentNullException("platformServices");
            platform = platformServices;
            showOnReady = showAfterLoad;
            selfTest = runSelfTest;
            packagedApplication = isPackagedApplication;
            string root = AppDomain.CurrentDomain.BaseDirectory;
            config = new ConfigStore(Path.Combine(root, "config.json"), platform.Paths.UserDataDirectory);
            themePackages = new ThemePackageCatalog(Path.Combine(root,"frontend","dist"),Path.Combine(config.UserDirectory,"themes"));
            config.RemoveKeys("update_endpoint", "update_manifest_url", "auto_check_updates");
            Dictionary<string, object> startupConfig = config.Get();
            object rawStartTab;
            phoneToolsActivated = String.Equals(
                JsonUtil.StringValue(startupConfig.TryGetValue("default_start_tab", out rawStartTab) ? rawStartTab : null, "device"),
                "pc-desktop", StringComparison.OrdinalIgnoreCase) ? 0 : 1;
            MigrateMainWindowSize();
            clipboard = new ClipboardService(config);
            screenshot = new ScreenshotService(config, platform.Paths.DefaultScreenshotDirectory);
            launcher = new LauncherService(platform);
            devices = new AndroidDeviceService(ResolveAnalysisEndpoint(), platform, phoneToolsActivated != 0);
            devices.ExternalScrcpyExited += OnExternalScrcpyExited;
            devices.RecordingInterrupted += OnRecordingInterrupted;
            devices.DeviceConnectionChanged += NotifyDeviceConnectionState;
            devices.DeviceRecordingStarted += OnDeviceRecordingStarted;
            devices.DevicesChanged += delegate(Dictionary<string, object> message)
            {
                message["kind"] = "android-devices-changed";
                PostScreenMirrorMessage(message);
            };
            devices.DeviceTasksChanged += delegate(Dictionary<string, object> state)
            {
                PostScreenMirrorMessage(new Dictionary<string, object>
                {
                    { "kind", "device-tools-changed" },
                    { "state", state }, { "external_scrcpy", state["external_scrcpy"] }
                });
                PublishWorkflowEvent(new Dictionary<string, object> {
                    { "kind", "device-log-records-changed" }, { "device_serial", "" }
                });
            };
            updates = new UpdateService(platform.Paths, ResolveUpdateEndpoint);
            releases = new ReleaseArtifactService(platform.Paths, devices);
            router = new ApiRouter(this, config, clipboard, screenshot, launcher, devices, updates,
                releases, platform.Desktop, new PcLogService(new WindowsInstalledAppLocator(),
                    Path.Combine(platform.Paths.LocalDataDirectory, "PcLogSnapshots"),
                    Path.Combine(config.UserDirectory, "submission_images")));

            Text = "DeskFlow";
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            // Keep outer Size as the geometry source before HWND creation;
            // custom non-client calculation makes it equal to ClientSize.
            Size = new Size(DefaultMainWindowWidth, DefaultMainWindowHeight);
            MinimumSize = MainWindowGeometry.MinimumFor(Screen.PrimaryScreen.WorkingArea);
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
                NotifyDeviceConnectionState(devices.CurrentDeviceSnapshot);
                if (deviceConnectionNotifications != null) deviceConnectionNotifications.Tick();
            };

            deviceMeshDisposeTimer = new System.Windows.Forms.Timer();
            deviceMeshDisposeTimer.Interval = 30000;
            deviceMeshDisposeTimer.Tick += delegate
            {
                deviceMeshDisposeTimer.Stop();
                if (quitting || String.Equals(activeView, "devicemesh", StringComparison.Ordinal)) return;
                DisposeDeviceMeshBrowser();
            };

            Shown += async delegate { await InitializeWebViewAsync(); };
            VisibleChanged += delegate
            {
                NotifyWindowVisibility();
            };
            Resize += delegate { NotifyWindowVisibility(); };
            Deactivate += OnWindowDeactivated;
            FormClosing += OnFormClosing;
            SystemEvents.PowerModeChanged += OnPowerModeChanged;
        }

        protected override void OnPaintBackground(PaintEventArgs args)
        {
            if (nativeBackdropActive && !screenshotActive)
            {
                args.Graphics.Clear(Color.Transparent);
                return;
            }
            base.OnPaintBackground(args);
        }

        internal bool PackagedApplication { get { return packagedApplication; } }

        internal Dictionary<string, object> GetWindowVisibility()
        {
            bool visible = Visible && WindowState != FormWindowState.Minimized;
            if (reportedWindowVisibility != visible)
            {
                reportedWindowVisibility = visible;
                windowVisibilityRevision++;
            }
            return new Dictionary<string, object>
            {
                { "ok", true }, { "visible", visible }, { "revision", windowVisibilityRevision }
            };
        }

        private void NotifyWindowVisibility()
        {
            if (!IsHandleCreated || quitting) return;
            long previous = windowVisibilityRevision;
            Dictionary<string, object> state = GetWindowVisibility();
            if (previous == windowVisibilityRevision) return;
            state["kind"] = "host-visibility-changed";
            PostScreenMirrorMessage(state);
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
        }

        private string ResolveAnalysisEndpoint()
        {
            return AnalysisEndpointEffectiveMode == "online"
                ? PhoneMonitorService.OnlineSubmissionEndpoint
                : PhoneMonitorService.LocalSubmissionEndpoint;
        }

        private string ResolveUpdateEndpoint()
        {
            return UpdateService.ResolveEndpoint(AnalysisEndpoint);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            backdrop.Reset();
            base.OnHandleCreated(e);
            try { clipboardListenerRegistered = NativeMethods.AddClipboardFormatListener(Handle); }
            catch { clipboardListenerRegistered = false; }
            // Register global hotkeys as soon as the native window exists. WebView2
            // can take a while to initialize, and a first-launch activation must
            // not be lost while the page is still loading.
            ReloadHotkeys();
            ApplyCurrentBackdrop();
            if (WindowsAcrylicBackdrop.WindowsBuild >= 22000)
            {
                // The main page supplies its own rounded surface. Suppress
                // the remaining one-pixel DWM outline on Windows 11 as well.
                int noBorder = -2; // DWMWA_COLOR_NONE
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
            // Custom chrome changes the client area without a native maximize
            // layout pass. Size the child before returning the fullscreen RPC.
            if (browser.Bounds != ClientRectangle) browser.Bounds = ClientRectangle;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                // Keep the custom title bar while allowing Explorer to minimize
                // and restore this main window through its taskbar button.
                const int WsSysMenu = 0x00080000;
                const int WsMinimizeBox = 0x00020000;
                // WS_THICKFRAME paints a seven-pixel DWM rim over Acrylic even
                // with WM_NCCALCSIZE handled. Resize the custom edges below.
                value.Style |= WsSysMenu | WsMinimizeBox;
                return value;
            }
        }

        protected override void WndProc(ref Message message)
        {
            if(message.Msg==0x001A && ready && !quitting) // WM_SETTINGCHANGE: accessibility preferences.
            {
                BeginInvoke(new Action(delegate {
                    if(quitting)return;
                    ApplyCurrentBackdrop();
                    foreach(WebViewDialogForm dialog in webViewDialogs.Values.ToArray())dialog.ApplyNativeWindowChrome();
                }));
            }
            if (message.Msg == 0x0020 && !fullScreen && WindowState == FormWindowState.Normal) // WM_SETCURSOR
            {
                int edge = (message.LParam.ToInt32() & 0xffff) - 9;
                if (edge >= 1 && edge <= 8)
                {
                    Cursor.Current = edge <= 2 ? Cursors.SizeWE : edge == 3 || edge == 6 ? Cursors.SizeNS :
                        edge == 4 || edge == 8 ? Cursors.SizeNWSE : Cursors.SizeNESW;
                    message.Result = new IntPtr(1);
                    return;
                }
            }
            if (message.Msg == 0x00A1 && !fullScreen && WindowState == FormWindowState.Normal) // WM_NCLBUTTONDOWN
            {
                int edge = message.WParam.ToInt32() - 9;
                if (edge >= 1 && edge <= 8)
                {
                    mainResizeEdge = edge;
                    mainResizeStartPoint = MessagePoint(message.LParam);
                    mainResizeStartBounds = Bounds;
                    Capture = true;
                    SetNativeWindowMoveMode(true);
                    message.Result = IntPtr.Zero;
                    return;
                }
            }
            if (mainResizeEdge != 0)
            {
                if (message.Msg == 0x0200) // WM_MOUSEMOVE, including outside the window while captured
                {
                    Point current = PointToScreen(MessagePoint(message.LParam));
                    Rectangle proposed = MainWindowGeometry.Drag(mainResizeStartBounds, mainResizeEdge,
                        current.X - mainResizeStartPoint.X, current.Y - mainResizeStartPoint.Y);
                    Rectangle area = Screen.FromRectangle(proposed).WorkingArea;
                    MinimumSize = MainWindowGeometry.MinimumFor(area);
                    Bounds = MainWindowGeometry.Resize(proposed, mainResizeEdge, area);
                    message.Result = IntPtr.Zero;
                    return;
                }
                if (message.Msg == 0x0202 || message.Msg == 0x0215 || message.Msg == 0x001F) // button up / capture lost / cancel mode
                    FinishMainResize(false);
            }
            if (message.Msg == WmSysCommand && (message.WParam.ToInt64() & 0xFFF0L) == 0xF120)
            {
                Rectangle expected = minimizedMainBounds;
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
                MinimumSize = MainWindowGeometry.MinimumFor(area);
                bounds = MainWindowGeometry.Resize(bounds, message.WParam.ToInt32(), area);
                proposed.Left = bounds.Left; proposed.Top = bounds.Top;
                proposed.Right = bounds.Right; proposed.Bottom = bounds.Bottom;
                Marshal.StructureToPtr(proposed, message.LParam, false);
                message.Result = new IntPtr(1);
                return;
            }
            if (message.Msg == NativeMethods.WM_ENTERSIZEMOVE)
            {
                SetNativeWindowMoveMode(true);
            }
            else if (message.Msg == NativeMethods.WM_EXITSIZEMOVE)
            {
                SetNativeWindowMoveMode(false);
            }
            else if (message.Msg == NativeMethods.WM_HOTKEY)
            {
                int id = message.WParam.ToInt32();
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
                MinimizeDeskFlow();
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

        private void FinishMainResize(bool cancel)
        {
            if (mainResizeEdge == 0) return;
            mainResizeEdge = 0;
            if (cancel) Bounds = mainResizeStartBounds;
            Capture = false;
            SetNativeWindowMoveMode(false);
            OnResizeEnd(EventArgs.Empty);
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

        protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified specified)
        {
            if (!fullScreen && WindowState == FormWindowState.Normal && (specified & BoundsSpecified.Size) != 0)
            {
                bool heightOnly = (specified & BoundsSpecified.Width) == 0 || (width == Width && height != Height);
                int requestedWidth = heightOnly ? (int)Math.Round(height * 8.0 / 5.0) : width;
                Rectangle area = Screen.FromRectangle(new Rectangle(x, y, Math.Max(1, width), Math.Max(1, height))).WorkingArea;
                Size size = MainWindowGeometry.FitSize(requestedWidth, area);
                width = size.Width; height = size.Height;
                specified |= BoundsSpecified.Size;
            }
            base.SetBoundsCore(x, y, width, height, specified);
            if (ready && !fullScreen && minimizedMainBounds.IsEmpty && WindowState == FormWindowState.Normal && Width > 0 && Height > 0)
                windowedBounds = Bounds;
        }

        protected override void OnResizeEnd(EventArgs args)
        {
            base.OnResizeEnd(args);
            if (fullScreen || WindowState != FormWindowState.Normal || !ready) return;
            windowedBounds = Bounds;
            config.Update(new Dictionary<string, object> { { "window_width", Width }, { "window_height", Height } });
        }

        private void RestoreMainWindowState()
        {
            Rectangle expected = minimizedMainBounds;
            WindowState = FormWindowState.Normal;
            FinishMainWindowRestore(expected);
        }

        private void FinishMainWindowRestore(Rectangle expected)
        {
            if (WindowState != FormWindowState.Normal || expected.IsEmpty) return;
            // WinForms compensates for the invisible resize frame on restore.
            // Keep the pre-minimize bounds until the native restore has ended.
            Bounds = fullScreen ? expected : NormalizeWindowBounds(expected);
            minimizedMainBounds = Rectangle.Empty;
            if (!fullScreen) windowedBounds = Bounds;
        }

        private void SetNativeWindowMoveMode(bool moving)
        {
            if (nativeWindowMoveActive == moving) return;
            nativeWindowMoveActive = moving;
            backdrop.SetMoving(Handle, moving);
            // The page-level blurred accent layer is also expensive on the
            // Windows 10 transparent WebView surface. Keep layout and colors
            // intact while removing only that large filtered layer.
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
                string userData = platform.Paths.WebViewDataDirectory;
                Directory.CreateDirectory(userData);
                // Edge 157 enables Fluent Overlay Scrollbars by default. Its
                // native arrow buttons are painted outside the page and cannot
                // be removed with ::-webkit-scrollbar-button CSS. Use the
                // classic WebView2 scrollbar implementation so the page-level
                // scrollbar rules apply consistently to every scroll surface.
                CoreWebView2EnvironmentOptions environmentOptions = new CoreWebView2EnvironmentOptions();
                List<string> browserArguments = new List<string>
                {
                    "--disable-features=msEdgeFluentOverlayScrollbar"
                };
                int debugPort;
                if (Int32.TryParse(Environment.GetEnvironmentVariable("DESKFLOW_WEBVIEW_DEBUG_PORT"), out debugPort) &&
                    debugPort > 0 && debugPort <= UInt16.MaxValue)
                {
                    browserArguments.Add("--remote-debugging-port=" + debugPort);
                }
                environmentOptions.AdditionalBrowserArguments = String.Join(" ", browserArguments.ToArray());
                string bundledWebViewRuntime = ResolveBundledWebViewRuntime();
                NativeLog.Write("WebView2 runtime=" + (String.IsNullOrWhiteSpace(bundledWebViewRuntime) ? "system" : bundledWebViewRuntime));
                webViewEnvironment = await CoreWebView2Environment.CreateAsync(
                    bundledWebViewRuntime,
                    userData,
                    environmentOptions
                );
                await browser.EnsureCoreWebView2Async(webViewEnvironment);
                browser.DefaultBackgroundColor = Color.Transparent;
                browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                browser.CoreWebView2.Settings.AreDevToolsEnabled = ConfigBool("dev_mode", false);
                browser.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(BridgeScript);
                browser.CoreWebView2.NavigationCompleted += OnNavigationCompleted;

                string page = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "frontend", "dist", "index.html");
                if (!File.Exists(page)) throw new FileNotFoundException("未找到前端构建文件", page);
                frontendDirectory = Path.GetDirectoryName(page);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow.local",
                    frontendDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping("deskflow-themes.local",ThemeCacheDirectory,CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-device.local",
                    devices.OutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-clipboard.local",
                    clipboard.ImageDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.Source = new Uri("https://deskflow.local/index.html");
            }
            catch (Exception exception)
            {
                NativeLog.Write("WebView2 initialization failed: " + exception);
                MessageBox.Show(exception.ToString(), "DeskFlow 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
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

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (!args.IsSuccess)
            {
                MessageBox.Show("前端页面加载失败：" + args.WebErrorStatus, "DeskFlow", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            ready = true;
            Hide();
            ShowInTaskbar = true;
            SetWindowOpacity(ConfigValue("window_opacity"), false);
            Opacity = 1.0;
            ApplyCurrentBackdrop();
            ReloadHotkeys();
            SetupTray();
            if (phoneToolsActivated != 0)
            {
                QueueInitialDeviceNotification();
                deviceNotificationTimer.Start();
            }
            clipboardTimer.Start();
            NativeLog.Write("navigation completed; native API ready");
            if (selfTest)
            {
                Show();
                Opacity = 0;
                Execute("(function(){var attempts=0;function run(){var reactReady=!!document.querySelector('.app-shell')&&typeof window.focusSearch==='function';if(!reactReady&&attempts++<60){setTimeout(run,50);return;}if(!reactReady){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:'React application did not mount'});return;}var api=window.deskflowNative.api;var devices=api.get_android_devices();var logApps=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_apps(list[0].serial):{ok:true,apps:[]};});var logRecords=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_records(list[0].serial):{ok:true,records:[]};});Promise.all([api.get_config(),api.get_clipboard_history(''),api.get_screenshot_history(),api.search_items(''),api.get_device_tool_state(),logApps,api.get_zentao_config(),logRecords]).then(function(v){window.chrome.webview.postMessage({kind:'self-test',ok:true,result:{react:true,webCodecs:typeof window.VideoDecoder==='function'&&typeof window.EncodedVideoChunk==='function',config:!!v[0],analysisEndpoint:v[0]&&v[0].analysis_endpoint,analysisEndpointMode:v[0]&&v[0].analysis_endpoint_effective_mode,packagedApplication:!!(v[0]&&v[0].packaged_application),clipboard:Array.isArray(v[1]),screenshots:Array.isArray(v[2]),launcher:Array.isArray(v[3]),deviceTools:!!v[4],logApps:!!v[5]&&Array.isArray(v[5].apps),zentaoConfig:!!v[6]&&typeof v[6].address==='string',logRecords:!!v[7]&&Array.isArray(v[7].records)}});}).catch(function(e){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:String(e)});});}run();})();");
            }
            else RestoreStartupWindow();
            if (!selfTest) BeginInvoke(new Action(PreloadScreenshotWindow));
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
                deviceNotificationTimer.Start();
            }));
        }

        private void RestoreStartupWindow()
        {
            // Decide which surface to reveal from the saved native config. React
            // restores this setting asynchronously, after navigation completes;
            // showing the main window first would flash it before separate mode
            // hides it again. Explicit hotkey/second-instance requests still win.
            bool activateMain = externalActivationRequested || startupActivationRequested;
            externalActivationRequested = false;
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
                // Do not block the WebView2 callback during the modal Windows
                // move loop. Keep a synchronous fallback for rare failures.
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
                activeView = JsonUtil.StringValue(Get(request, "view"), "settings");
                if (string.Equals(activeView, "devicemesh", StringComparison.Ordinal))
                    ShowDeviceMeshAsync(ReadViewBounds(Get(request, "bounds")),
                        Math.Max(0, (int)Math.Ceiling(JsonUtil.DoubleValue(Get(request, "cornerRadius"), 0))));
                else HideDeviceMesh();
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
                    string path = Path.Combine(Path.GetTempPath(), "DeskFlow.Native.selftest.json");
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
            try
            {
                response["ok"] = true;
                bool runInBackground = String.Equals(method, "validate_zentao_config", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_devices", StringComparison.Ordinal) ||
                    String.Equals(method, "get_device_tool_state", StringComparison.Ordinal) ||
                    String.Equals(method, "get_environment_status", StringComparison.Ordinal) ||
                    String.Equals(method, "start_external_scrcpy", StringComparison.Ordinal) ||
                    String.Equals(method, "stop_external_scrcpy", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_app_status", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_app_details", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_log_files", StringComparison.Ordinal) ||
                    String.Equals(method, "preview_pc_log_excerpt", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_pc_log_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_log_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_zentao_products", StringComparison.Ordinal) ||
                    String.Equals(method, "get_pc_zentao_users", StringComparison.Ordinal) ||
                    String.Equals(method, "reanalyze_pc_log_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_pc_log_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "start_android_monitor", StringComparison.Ordinal) ||
                    String.Equals(method, "check_for_update", StringComparison.Ordinal) ||
                    String.Equals(method, "get_release_latest", StringComparison.Ordinal) ||
                    String.Equals(method, "get_release_history", StringComparison.Ordinal) ||
                    String.Equals(method, "get_release_detail", StringComparison.Ordinal) ||
                    String.Equals(method, "get_release_download_state", StringComparison.Ordinal) ||
                    String.Equals(method, "download_release", StringComparison.Ordinal) ||
                    String.Equals(method, "install_release", StringComparison.Ordinal) ||
                    String.Equals(method, "check_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "reconnect_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_apps", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "delete_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "clear_device_cache", StringComparison.Ordinal) ||
                    String.Equals(method, "open_monitor_frame", StringComparison.Ordinal) ||
                    String.Equals(method, "open_submission_image", StringComparison.Ordinal) ||
                    String.Equals(method, "prepare_android_log_record_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "toggle_android_screen_power", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_monitor_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_log_record_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_screenshot_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_android_monitor_bug", StringComparison.Ordinal) ||
                    String.Equals(method, "stop_android_monitor", StringComparison.Ordinal);
                object result = runInBackground
                    ? await Task.Run(() => router.Invoke(method, callArgs, dragOwner))
                    : router.Invoke(method, callArgs, dragOwner);
                Task<Dictionary<string, object>> asyncResult = result as Task<Dictionary<string, object>>;
                response["result"] = asyncResult == null ? result : await asyncResult;
                Dictionary<string, object> savedConfig = response["result"] as Dictionary<string, object>;
                if (String.Equals(method, "save_config", StringComparison.Ordinal) && savedConfig != null)
                    PostConfigChanged(savedConfig);
                if (SubmissionMethods.Contains(method) && ResponseSucceeded(response["result"]))
                    router.ClearMonitorFrames();
            }
            catch (Exception exception)
            {
                NativeLog.Write("RPC " + method + " failed: " + exception);
                response["ok"] = false;
                response["error"] = exception.InnerException != null ? exception.InnerException.Message : exception.Message;
            }
            NativeLog.Event("rpc.complete", new Dictionary<string, object>
            {
                { "id", requestId }, { "method", method }, { "elapsed_ms", rpcTimer.ElapsedMilliseconds },
                { "response", LogRedactor.Sanitize(response, method.IndexOf("clipboard", StringComparison.OrdinalIgnoreCase) >= 0) }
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
                    (type == "device-logs" && JsonUtil.StringValue(Get(context, "selected_device_serial"), "") ==
                        JsonUtil.StringValue(Get(webViewDialogContexts[existingId], "selected_device_serial"), "")))
                {
                    existing.ShowAndActivate();
                    return new Dictionary<string, object> { { "ok", true }, { "dialog_id", existingId } };
                }
                else
                {
                    // A monitor dialog owns its context for the lifetime of
                    // the WebView. Re-showing an existing report window here
                    // would leave React reading the previous session, which
                    // makes the video/frame preview spin against stale paths.
                    // Close the old surface first and create a fresh dialog
                    // with the context supplied by the current operation.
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
            // The parent ID routes results and closes child dialogs; it must
            // not establish Win32 ownership, which pins dialogs above the main
            // window even when the user activates that window.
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
            return result;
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
                message["task"] = Get(value, "task");
            else if (kind == "submission-refresh-requested")
                message["submission_id"] = JsonUtil.StringValue(Get(value, "submission_id"), "");
            else if (kind == "submission-refresh-state")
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
            // Hide synchronously; waiting for another UI message lets a React
            // unmount expose the native dark background in the meantime.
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
            if (dialog.DialogType == "screenshot" && pendingScreenshotCapture != null &&
                pendingScreenshotCapture.Id == dialog.ScreenshotCaptureId)
                CloseScreenshot(true);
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
            if (!ready)
            {
                // The global hotkey can fire while WebView2 is still starting.
                // Keep the request until navigation has completed instead of
                // silently dropping the first activation after a cold start.
                externalActivationRequested = true;
                startupActivationRequested = true;
                NativeLog.Write("main window activation deferred; WebView2 not ready");
                return;
            }
            if (screenshotActive) return;
            HideClipboardWindows();
            bool wasVisible = Visible;
            bool reconnectDevice = mainWindowShown && !Visible;
            mainWindowShown = true;
            NativeLog.Write("show main window");
            autoHideOnDeactivate = false;
            RestoreMainWindowState();
            string focusScript = "window.focusSearch&&window.focusSearch(" +
                (reconnectDevice ? "true" : "false") + ")";
            if (deviceToolsActivationRequested)
            {
                deviceToolsActivationRequested = false;
                HideDeviceMesh();
                // Toast activation can precede React mounting on a cold start.
                focusScript = "(function(){var attempts=0;function open(){" +
                    "if(typeof window.focusSearch==='function'){window.focusSearch(" +
                    (reconnectDevice ? "true" : "false") + ",'device');return;}" +
                    "if(attempts++<100)setTimeout(open,50);}open();})();";
            }
            if (wasVisible)
            {
                TopMost = false;
                Execute(focusScript);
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
                externalActivationRequested = true;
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
            // A notification queued during capture finalization must never be
            // shown after a newer connection state has already arrived.
            if (snapshot.Revision < devices.CurrentDeviceSnapshot.Revision) return;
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
            if (quitting) return;
            NativeLog.Write("feedback notification activated: " + submissionId);
            if (screenshotActive)
            {
                CloseScreenshot(false);
                Execute("window.restoreMain&&window.restoreMain();");
            }
            HideDeviceMesh();
            ShowMainWindow();
            Execute("(function(){var attempts=0;function open(){if(typeof window.openSubmissionFeedback==='function'){" +
                "window.openSubmissionFeedback(" + serializer.Serialize(submissionId) + "," +
                serializer.Serialize(analysisEndpoint) + ");return;}if(attempts++<100)setTimeout(open,50);}open();})();");
        }

        private void ShowAiSubmissionWindow()
        {
            if (!ready || screenshotActive) return;
            NativeLog.Write("show AI submission window");
            HideClipboardWindows();
            // The report window is intentionally independent from the hidden
            // main WebView. Reusing it keeps an unfinished submission intact
            // when the AI hotkey is pressed again.
            foreach (string dialogType in new[] { "monitor-frame-editor", "monitor-report", "monitor-confirm" })
            {
                WebViewDialogForm existing = webViewDialogs.Values.FirstOrDefault(item =>
                    String.Equals(item.DialogType, dialogType, StringComparison.OrdinalIgnoreCase));
                if (existing == null) continue;
                existing.ShowAndActivate();
                return;
            }
            // The confirmation dialog is a separate top-level WebView2 window.
            // Keep the main window's current visibility instead of restoring it
            // when the hotkey is pressed from separate/hidden mode.
            Execute("window.openAiSubmission&&window.openAiSubmission()");
        }

        private async void ShowDeviceMeshAsync(Rectangle bounds, int cornerRadius)
        {
            if (webViewEnvironment == null || quitting) return;
            try
            {
                deviceMeshDisposeTimer.Stop();
                if (deviceMeshBrowser == null)
                {
                    deviceMeshBrowser = new WebView2
                    {
                        Visible = false,
                        DefaultBackgroundColor = Color.FromArgb(255, 16, 19, 30)
                    };
                    Controls.Add(deviceMeshBrowser);
                    await deviceMeshBrowser.EnsureCoreWebView2Async(webViewEnvironment);
                    deviceMeshBrowser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                    deviceMeshBrowser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                    deviceMeshBrowser.CoreWebView2.Settings.AreDevToolsEnabled = ConfigBool("dev_mode", false);
                    deviceMeshBrowser.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args)
                    {
                        NativeLog.Write("DeviceMesh navigation completed success=" + args.IsSuccess +
                            " status=" + args.WebErrorStatus);
                    };
                    deviceMeshBrowser.Source = new Uri(DeviceMeshUrl);
                }

                Rectangle normalizedBounds = NormalizeDeviceMeshBounds(bounds);
                double zoom = Math.Max(0.8, Math.Min(
                    1.0,
                    normalizedBounds.Width / (double)DeviceMeshPreferredViewportWidth));
                deviceMeshBrowser.Bounds = normalizedBounds;
                ApplyDeviceMeshClip(deviceMeshBrowser, cornerRadius);
                deviceMeshBrowser.ZoomFactor = zoom;
                if (!string.Equals(activeView, "devicemesh", StringComparison.Ordinal))
                {
                    HideDeviceMesh();
                    return;
                }
                deviceMeshBrowser.Visible = true;
                deviceMeshBrowser.BringToFront();
                deviceMeshBrowser.Focus();
                NativeLog.Write("DeviceMesh viewport bounds=" + normalizedBounds.Width + "x" +
                    normalizedBounds.Height + " zoom=" + zoom.ToString("0.###"));
            }
            catch (Exception exception)
            {
                NativeLog.Write("DeviceMesh WebView2 failed: " + exception);
                HideDeviceMesh();
            }
        }

        private void HideDeviceMesh()
        {
            if (deviceMeshBrowser == null) return;
            if (deviceMeshBrowser.Visible)
            {
                deviceMeshBrowser.Visible = false;
                browser.BringToFront();
            }
            if (!quitting) deviceMeshDisposeTimer.Start();
        }

        internal static void ApplyDeviceMeshClip(Control viewport, int radius)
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

        private void DisposeDeviceMeshBrowser()
        {
            deviceMeshDisposeTimer.Stop();
            WebView2 browserToDispose = deviceMeshBrowser;
            deviceMeshBrowser = null;
            if (browserToDispose == null) return;
            try { Controls.Remove(browserToDispose); } catch { }
            try { browserToDispose.Dispose(); } catch { }
            NativeLog.Write("DeviceMesh WebView2 disposed after inactivity");
        }

        private Rectangle ReadViewBounds(object raw)
        {
            Dictionary<string, object> value = raw as Dictionary<string, object>;
            if (value == null) return ClientRectangle;
            return new Rectangle(
                JsonUtil.IntValue(Get(value, "x"), 0),
                JsonUtil.IntValue(Get(value, "y"), 0),
                JsonUtil.IntValue(Get(value, "width"), ClientSize.Width),
                JsonUtil.IntValue(Get(value, "height"), ClientSize.Height));
        }

        private Rectangle NormalizeDeviceMeshBounds(Rectangle bounds)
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
            NativeLog.Write("show clipboard window");
            StopAndroidScreenMirror("");
            // Clipboard history has its own native WebView2 surface. Hide the
            // main surface while it is open, but keep the main window bounds
            // untouched so the foreground hotkey can restore it independently.
            if (Visible) Hide();
            OpenWebViewDialog("clipboard", new Dictionary<string, object>());
        }

        private void HideClipboardWindows()
        {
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
            focusGraceUntil = DateTime.UtcNow.AddMilliseconds(900);
            TopMost = keepTopMost;
            Opacity = 1.0;
            ApplyCurrentBackdrop();
            if (!Visible) Show();
            Execute(script);
            // The static surface is ready immediately; no delayed activation may
            // take focus back from an editor opened after this request.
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
                HideClipboardWindows();
                Hide();
                // Wait for the desktop compositor to remove hidden surfaces,
                // without a fixed sleep or changing the main window's alpha.
                NativeMethods.DwmFlush();
                System.Threading.ThreadPool.QueueUserWorkItem(delegate
                {
                    try { devices.StopMirror(""); }
                    catch (Exception exception) { NativeLog.Write("screenshot mirror stop failed: " + exception.Message); }
                });
                pendingScreenshotCapture = screenshot.CaptureDesktop();
                pendingScreenshot = pendingScreenshotCapture.Metadata();
                NativeLog.Write("screenshot captured elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
                Dictionary<string, object> dialog = OpenWebViewDialog(
                    "screenshot", new Dictionary<string, object>());
                if (!JsonUtil.BoolValue(Get(dialog, "ok"), false))
                    throw new InvalidOperationException(JsonUtil.StringValue(Get(dialog, "message"), "无法打开截图窗口"));
                // The native bitmap is already painted and visible. Encoding
                // starts only now; the renderer awaits it without blocking UI.
                pendingScreenshotEncoding = pendingScreenshotCapture.EncodePngAsync();
                NativeLog.Write("screenshot PNG encoding started elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
                // The screenshot WebView fetches the image once. Sending the
                // same multi-megabyte payload to the main WebView wastes time.
                return new Dictionary<string, object> { { "ok", true }, { "dialog_id", Get(dialog, "dialog_id") } };
            }
            catch (Exception exception)
            {
                NativeLog.Write("capture screenshot failed: " + exception);
                screenshotActive = false;
                pendingScreenshot = null;
                HideScreenshotWindows();
                ReleaseScreenshotCapture();
                Hide();
                if (screenshotStartupTimer != null) screenshotStartupTimer.Stop();
                return new Dictionary<string, object> { { "ok", false }, { "message", exception.Message } };
            }
        }

        internal Dictionary<string, object> GetPendingScreenshot()
        {
            return pendingScreenshot;
        }

        internal async Task<Dictionary<string, object>> GetPendingScreenshotAsync()
        {
            ScreenshotCapture capture = pendingScreenshotCapture;
            Task<Dictionary<string, object>> encoding = pendingScreenshotEncoding;
            if (capture == null || encoding == null) throw new InvalidOperationException("没有待编辑的截图");
            try
            {
                Dictionary<string, object> result = await encoding;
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
            pendingScreenshotEncoding = null;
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
            if (pendingScreenshotCapture != null) pendingScreenshotCapture.ReleaseBitmap();
            NativeLog.Write("screenshot shown elapsed_ms=" + screenshotStartupTimer.ElapsedMilliseconds);
        }

        internal Dictionary<string, object> GetScreenshotTargetWindow(int imageX, int imageY)
        {
            Rectangle screen = SystemInformation.VirtualScreen;
            Point point = new Point(
                Math.Max(screen.Left, Math.Min(screen.Right - 1, screen.Left + imageX)),
                Math.Max(screen.Top, Math.Min(screen.Bottom - 1, screen.Top + imageY)));
            int currentProcessId = Process.GetCurrentProcess().Id;
            IntPtr target = IntPtr.Zero;
            NativeMethods.EnumWindowsProc callback = delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (hwnd == IntPtr.Zero || !NativeMethods.IsWindowVisible(hwnd) || NativeMethods.IsIconic(hwnd))
                    return true;
                uint processId;
                NativeMethods.GetWindowThreadProcessId(hwnd, out processId);
                if (processId == (uint)currentProcessId)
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
            Hide();
            screenshotActive = false;
            pendingScreenshot = null;
            ReleaseScreenshotCapture();
            if (screenshotStartupTimer != null) screenshotStartupTimer.Stop();
            if (deviceToolsActivationRequested && !quitting)
                BeginInvoke(new Action(ShowMainWindow));
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal void HideDeskFlow()
        {
            if (screenshotActive) return;
            CancelWindowTransition();
            if (updates.IsScheduled)
            {
                BeginInvoke(new Action(QuitApplication));
                return;
            }
            Hide();
            if (separateScreenMode)
            {
                // The separate window uses external scrcpy. Keep this close action
                // responsive and clean up any stale embedded mirror off the UI thread.
                System.Threading.ThreadPool.QueueUserWorkItem(delegate
                {
                    try { devices.StopMirror(""); }
                    catch (Exception exception) { NativeLog.Write("deferred mirror stop failed: " + exception.Message); }
                });
                return;
            }
            StopAndroidScreenMirror("");
        }

        internal void MinimizeDeskFlow()
        {
            if (screenshotActive || !Visible) return;
            CancelWindowTransition();
            autoHideOnDeactivate = false;
            TopMost = false;
            if (WindowState != FormWindowState.Minimized) minimizedMainBounds = Bounds;
            WindowState = FormWindowState.Minimized;
        }

        private void ShowTrayWindow()
        {
            if (!ready || quitting || screenshotActive) return;
            if (separateScreenMode)
            {
                // Device status and recovery are delivered through Windows Toasts.
                // The tray therefore opens the details window instead of reviving
                // the old custom floating status surface.
                ShowMainWindow();
                return;
            }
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
            // Closing the external scrcpy window is not a request to leave
            // separate mode. Keep DeskFlow hidden and preserve the setting so
            // the user can bring the main window back with the foreground hotkey
            // or explicitly disable separate mode from Settings.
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
                externalActivationRequested = false;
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
                // Windows Toast owns device waiting and recording recovery.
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
                MinimumSize = MainWindowGeometry.MinimumFor(Screen.FromRectangle(target).WorkingArea);
                ApplyCurrentBackdrop();
                HideDeskFlow();
                if (preserveStartupActivation)
                {
                    startupActivationRequested = false;
                    externalActivationRequested = false;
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
            MinimumSize = MainWindowGeometry.MinimumFor(Screen.FromRectangle(target).WorkingArea);
            ApplyCurrentBackdrop();
            NativeLog.Write("separate_screen=" + separateScreenMode + " target=" + target);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "separate_screen", separateScreenMode },
                { "width", target.Width }, { "height", target.Height },
                { "duration", 0 }
            };
        }

        internal Dictionary<string, object> ApplyUpdate()
        {
            Dictionary<string, object> result = updates.BeginApply(Process.GetCurrentProcess().Id);
            object raw;
            if (result.TryGetValue("ok", out raw) && JsonUtil.BoolValue(raw, false))
                BeginInvoke(new Action(QuitApplication));
            return result;
        }

        internal Dictionary<string, object> ScheduleUpdate()
        {
            return updates.ScheduleApply();
        }

        internal Dictionary<string, object> ToggleFullscreen()
        {
            return ToggleFullscreen(null);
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
                    windowedBounds = Bounds;
                    fullScreenBounds = Screen.FromControl(this).Bounds;
                    fullScreenScale = Math.Max(1.0, Math.Min(
                        (double)fullScreenBounds.Width / Math.Max(1, windowedBounds.Width),
                        (double)fullScreenBounds.Height / Math.Max(1, windowedBounds.Height)));
                    fullScreen = true;
                    MinimumSize = Size.Empty;
                    WindowState = FormWindowState.Normal;
                    Bounds = fullScreenBounds;
                    SyncBrowserBounds();
                }
                else
                {
                    fullScreen = false;
                    fullScreenScale = 1.0;
                    MinimumSize = MainWindowGeometry.MinimumFor(Screen.FromRectangle(windowedBounds).WorkingArea);
                    WindowState = FormWindowState.Normal;
                    RestoreWindowedBounds();
                    SyncBrowserBounds();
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
                // React has committed its layout. Ask the renderer for a real
                // frame as well; DOM dimensions alone do not prove it painted.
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

        internal Dictionary<string, object> StartAndroidScreenMirror(string serial)
        {
            return devices.StartMirror(serial,
                delegate(ScrcpyVideoPacket packet)
                {
                    PostScreenMirrorMessage(new Dictionary<string, object>
                    {
                        { "kind", "device-screen-packet" },
                        { "serial", serial },
                        { "data", Convert.ToBase64String(packet.Data) },
                        { "pts", packet.PresentationTimeUs },
                        { "config", packet.IsConfig },
                        { "key_frame", packet.IsKeyFrame },
                        { "width", packet.Width },
                        { "height", packet.Height },
                        { "codec", packet.Codec }
                    });
                },
                delegate(ScrcpyStreamState state)
                {
                    Dictionary<string, object> message = state.ToDictionary(String.IsNullOrWhiteSpace(state.Error));
                    message["kind"] = "device-screen-state";
                    PostScreenMirrorMessage(message);
                });
        }

        internal Dictionary<string, object> GetAndroidScreenMirrorState(string serial)
        {
            return devices.GetMirrorState(serial);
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
            suspendAutoHide = true;
            try { return action(); }
            finally
            {
                focusGraceUntil = DateTime.UtcNow.AddMilliseconds(900);
                if (Form.ActiveForm == this) ActivateWindow(false);
                System.Windows.Forms.Timer release = new System.Windows.Forms.Timer();
                release.Interval = 500;
                release.Tick += delegate
                {
                    release.Stop();
                    release.Dispose();
                    suspendAutoHide = false;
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
            bool previousSuspend = suspendAutoHide;
            suspendAutoHide = true;
            try { return dialog.ShowDialog(requestOwner != null && !requestOwner.IsDisposed ? requestOwner : this); }
            finally
            {
                suspendAutoHide = previousSuspend;
                focusGraceUntil = DateTime.UtcNow.AddMilliseconds(500);
            }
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

        internal Dictionary<string, object> GetSubmissionImageData(string requestedPath)
        {
            try
            {
                string path = Path.GetFullPath((requestedPath ?? "").Trim());
                FileInfo file = new FileInfo(path);
                if (!file.Exists) throw new FileNotFoundException("补充图片不存在", path);
                if (file.Length > 10L * 1024L * 1024L)
                    throw new InvalidOperationException("补充图片不能超过 10 MiB");
                string extension = Path.GetExtension(path).ToLowerInvariant();
                string mediaType = extension == ".png" ? "image/png" :
                    extension == ".jpg" || extension == ".jpeg" ? "image/jpeg" : "";
                if (mediaType.Length == 0) throw new InvalidOperationException("补充图片格式不受支持");
                using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (Image ignored = Image.FromStream(input, true, true)) { }
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "data", "data:" + mediaType + ";base64," + Convert.ToBase64String(File.ReadAllBytes(path)) }
                };
            }
            catch (Exception exception)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "message", "无法预览补充图片：" + exception.Message }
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
            if (!IsHandleCreated) return;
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
            if (!IsHandleCreated || screenshotActive) return;
            ApplyCurrentBackdropCore();
            RefreshBackdropSurface();
        }

        private void RefreshBackdropSurface()
        {
            Color background = nativeBackdropActive ? Color.Transparent : BackColor;
            if (browser.DefaultBackgroundColor != background) browser.DefaultBackgroundColor = background;
        }

        private void ApplyCurrentBackdropCore()
        {
            if (!IsHandleCreated || screenshotActive) return;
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
            // Keep the native rounded window as the single outer corner. The
            // page root fills that clipped surface instead of drawing a second,
            // differently-sized corner inside it.
            nativeBackdropActive = backdrop.Apply(Handle, !fullScreen, ThemeAcrylicTint, ThemeDarkMode);
        }

        private readonly ThemePackageCatalog themePackages;
        internal string ThemeCacheDirectory {get{return themePackages.Bundles.CacheRoot;}}
        internal object GetThemePackages(){return new Dictionary<string,object>{{"ok",true},{"items",themePackages.Bundles.Refresh()}};}
        internal object ImportThemePackage(Form owner,bool debugMode)
        {
            if(InvokeRequired)return Invoke(new Func<object>(()=>ImportThemePackage(owner,debugMode)));
            if(!debugMode)return new Dictionary<string,object>{{"ok",false},{"message","请在调试模式中导入可信来源的主题包，主题包含可执行场景脚本"}};
            using(var dialog=new OpenFileDialog{Filter="DeskFlow 主题包 (*.dftheme)|*.dftheme",Title="导入可信主题包"})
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
            const string updated="{\"kind\":\"theme-packages-updated\"}";
            if(browser.CoreWebView2!=null)browser.CoreWebView2.PostWebMessageAsJson(updated);
            foreach(var window in webViewDialogs.Values.ToArray())if(window.CoreWebView!=null)window.CoreWebView.PostWebMessageAsJson(updated);
            ApplyCurrentBackdrop();
            foreach(var window in webViewDialogs.Values.ToArray())window.ApplyNativeWindowChrome();
        }

        internal object ExportThemePackage(Form owner,string id,bool debugMode)
        {
            if(InvokeRequired)return Invoke(new Func<object>(()=>ExportThemePackage(owner,id,debugMode)));
            if(!debugMode)return new Dictionary<string,object>{{"ok",false},{"message","仅调试模式可导出主题包"}};
            try{
                byte[] bytes=themePackages.Bundles.Export(id,true);
                using(var dialog=new SaveFileDialog{Filter="DeskFlow 主题包 (*.dftheme)|*.dftheme",FileName=id+".dftheme",DefaultExt="dftheme",Title="导出当前主题包"}){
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
                return;
            }
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            if (windowedBounds.Width > 0)
            {
                area = Screen.FromRectangle(windowedBounds).WorkingArea;
                MinimumSize = MainWindowGeometry.MinimumFor(area);
                Bounds = MainWindowGeometry.FitBounds(windowedBounds, area);
                return;
            }
            MinimumSize = MainWindowGeometry.MinimumFor(area);
            Size size = MainWindowGeometry.FitSize(JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth), area);
            Bounds = new Rectangle(area.Left + (area.Width - size.Width) / 2,
                area.Top + (area.Height - size.Height) / 2, size.Width, size.Height);
        }

        private Rectangle NormalizeWindowBounds(Rectangle source)
        {
            if (source.Width <= 0 || source.Height <= 0)
            {
                Rectangle primary = Screen.PrimaryScreen.WorkingArea;
                Size size = MainWindowGeometry.FitSize(JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth), primary);
                return new Rectangle(primary.Left + (primary.Width - size.Width) / 2,
                    primary.Top + (primary.Height - size.Height) / 2, size.Width, size.Height);
            }
            Rectangle area = Screen.FromRectangle(source).WorkingArea;
            return MainWindowGeometry.FitBounds(source, area);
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

        internal Rectangle GetClipboardWindowBounds()
        {
            Screen screen = Screen.FromPoint(Cursor.Position);
            Rectangle area = screen.WorkingArea;
            Rectangle screenBounds = screen.Bounds;
            int percent = Math.Max(60, Math.Min(100, JsonUtil.IntValue(ConfigValue("clipboard_history_width"), 100)));
            int width = Math.Min(area.Width, Math.Max(720, area.Width * percent / 100));
            int height = Math.Min(area.Height, Math.Max(260, area.Height / 4));
            // Use the physical monitor bottom so the popup is flush with the
            // screen edge instead of stopping at the taskbar working area.
            int bottom = screenBounds.Bottom;
            Rectangle bounds = new Rectangle(area.Left + (area.Width - width) / 2, bottom - height, width, height);
            NativeLog.Write("clipboard bounds=" + bounds + " workArea=" + area);
            return bounds;
        }

        internal Rectangle GetScreenshotWindowBounds()
        {
            return SystemInformation.VirtualScreen;
        }

        private void ActivateWindow(bool keepTopMost)
        {
            if (!Visible) return;
            TopMost = keepTopMost;
            WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
            browser.Focus();
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            uint foregroundProcess = 0;
            uint foregroundThread = foreground == IntPtr.Zero
                ? 0 : NativeMethods.GetWindowThreadProcessId(foreground, out foregroundProcess);
            uint currentThread = NativeMethods.GetCurrentThreadId();
            bool attached = foregroundThread != 0 && foregroundThread != currentThread &&
                NativeMethods.AttachThreadInput(currentThread, foregroundThread, true);
            bool activated;
            try
            {
                // A toast activation can arrive while Explorer or another app owns
                // the foreground input queue. Connecting the queues for this short
                // activation lets Windows accept the foreground request instead of
                // only flashing DeskFlow's taskbar button.
                NativeMethods.ShowWindow(Handle, NativeMethods.SW_RESTORE);
                NativeMethods.BringWindowToTop(Handle);
                NativeMethods.SetActiveWindow(Handle);
                activated = NativeMethods.SetForegroundWindow(Handle);
                if (!activated && !keepTopMost)
                {
                    // Some Windows builds still reject the first request after a
                    // toast activation. A single topmost pulse gives the window a
                    // valid Z-order transition; it is cleared immediately below.
                    TopMost = true;
                    NativeMethods.BringWindowToTop(Handle);
                    activated = NativeMethods.SetForegroundWindow(Handle);
                }
            }
            finally
            {
                if (attached) NativeMethods.AttachThreadInput(currentThread, foregroundThread, false);
            }
            NativeLog.Write("main window activation foreground=" + activated +
                " attached_input=" + attached + " previous=" + foreground);
            TopMost = keepTopMost;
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

        private void PostScreenMirrorMessage(Dictionary<string, object> message)
        {
            if (quitting || IsDisposed || Disposing) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    if (quitting || !ready || browser.CoreWebView2 == null) return;
                    try { browser.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(message)); }
                    catch { }
                });
            }
            catch { }
        }

        private bool HasDeskFlowFocus()
        {
            if (ContainsFocus) return true;
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            return foreground == Handle || (foreground != IntPtr.Zero &&
                NativeMethods.IsChild(Handle, foreground));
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
                if (clipboard.Poll()) PostClipboardChangedMessage();
            }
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

        private void PostConfigChanged(Dictionary<string, object> configValue)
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
                    dialog.ApplyNativeWindowChrome();
                    if (dialog.CoreWebView != null)
                        dialog.CoreWebView.PostWebMessageAsJson(message);
                }
                catch { }
            }
        }

        private void OnWindowDeactivated(object sender, EventArgs args)
        {
            if (!ready || screenshotActive || suspendAutoHide || !autoHideOnDeactivate || !Visible) return;
            int delay = DateTime.UtcNow < focusGraceUntil
                ? Math.Max(30, (int)(focusGraceUntil - DateTime.UtcNow).TotalMilliseconds + 30)
                : 30;
            System.Windows.Forms.Timer check = new System.Windows.Forms.Timer();
            check.Interval = Math.Min(1000, delay);
            check.Tick += delegate
            {
                check.Stop();
                check.Dispose();
                if (!screenshotActive && !suspendAutoHide && autoHideOnDeactivate && Visible && !HasDeskFlowFocus())
                {
                    IntPtr foreground = NativeMethods.GetForegroundWindow();
                    NativeLog.Write("auto hide after deactivate foreground=" + foreground);
                    StopAndroidScreenMirror("");
                    Hide();
                }
            };
            check.Start();
        }

        private void SetupTray()
        {
            if (trayIcon != null) return;
            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("打开 DeskFlow", null, delegate { ShowMainWindow(); });
            menu.Items.Add("剪贴板历史", null, delegate { ShowClipboardWindow(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, delegate { QuitApplication(); });
            trayIcon = new NotifyIcon();
            trayIcon.Icon = Icon ?? SystemIcons.Application;
            trayIcon.Text = "DeskFlow";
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

        private void OnFormClosing(object sender, FormClosingEventArgs args)
        {
            if (quitting) return;
            args.Cancel = true;
            HideDeskFlow();
        }

        internal void QuitApplication()
        {
            if (quitting) return;
            quitting = true;
            CancelWindowTransition();
            Stopwatch shutdown = Stopwatch.StartNew();
            NativeLog.Write("shutdown requested");
            HideScreenshotWindows();
            ReleaseScreenshotCapture();
            clipboardTimer.Stop();
            deviceNotificationTimer.Stop();
            deviceNotificationTimer.Dispose();
            deviceMeshDisposeTimer.Stop();
            ShowInTaskbar = false;
            Hide();
            try { releases.Dispose(); } catch { }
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
            DisposeDeviceMeshBrowser();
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

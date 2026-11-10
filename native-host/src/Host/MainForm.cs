using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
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
        private const int DefaultMainWindowWidth = 1325;
        private const int DefaultMainWindowHeight = 979;
        private const int WmPowerBroadcast = 0x0218;
        private const int PowerResumeAutomatic = 0x0012;
        private const int DwmDarkMode = 20;
        private const int DwmCornerPreference = 33;
        private const int DwmSystemBackdrop = 38;
        private const int DwmRedirectionBitmapAlpha = 39;
        private const int DwmDoNotRound = 1;
        private const int DwmRound = 2;
        private const int DwmBackdropNone = 1;
        private const int DwmBackdropTransient = 3;
        private const int CompactAnimationDurationMs = 280;
        private const int DeviceMeshPreferredViewportWidth = 1280;
        private const string DeviceMeshUrl = "http://192.168.2.85/#jobs";

        private const string BridgeScript = @"(function(){
if(window.deskflowNative&&window.deskflowNative.api)return;
var pending={},sequence=0;
function invoke(method,args){return new Promise(function(resolve,reject){var id=String(++sequence);pending[id]={resolve:resolve,reject:reject};window.chrome.webview.postMessage({kind:'rpc',id:id,method:method,args:args});});}
var api=new Proxy({}, {get:function(target,method){if(method==='then')return undefined;return function(){return invoke(String(method),Array.prototype.slice.call(arguments));};}});
window.deskflowNative={api:api};
window.chrome.webview.addEventListener('message',function(event){var message=event.data||{};if(message.kind!=='rpc-result')return;var task=pending[String(message.id)];if(!task)return;delete pending[String(message.id)];if(message.ok)task.resolve(message.result);else task.reject(new Error(message.error||'Native API error'));});
function markNative(){if(document.documentElement)document.documentElement.classList.add('native-host');}
markNative();document.addEventListener('DOMContentLoaded',markNative,{once:true});
document.addEventListener('pointerdown',function(event){var region=event.target&&event.target.closest?event.target.closest('.native-drag-region'):null;if(!region||event.target.closest('button,input,select,textarea,a,[role=button]'))return;window.chrome.webview.postMessage('window:drag');});
setTimeout(function(){window.dispatchEvent(new Event('deskflowready'));},0);
})();";

        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly WebView2 browser;
        private WebView2 deviceMeshBrowser;
        private CoreWebView2Environment webViewEnvironment;
        private readonly ConfigStore config;
        private readonly ClipboardService clipboard;
        private readonly ScreenshotService screenshot;
        private readonly LauncherService launcher;
        private readonly AndroidDeviceService devices;
        private readonly UpdateService updates;
        private readonly ApiRouter router;
        private readonly SeparateModeFloatingForm separateModeFloatingWindow;
        private readonly IPlatformServices platform;
        private readonly System.Windows.Forms.Timer clipboardTimer;
        private readonly System.Windows.Forms.Timer backdropRefreshTimer;
        private System.Windows.Forms.Timer compactAnimationTimer;
        private readonly bool showOnReady;
        private readonly bool selfTest;
        private readonly bool packagedApplication;
        private NotifyIcon trayIcon;
        private bool ready;
        private bool quitting;
        private bool screenshotActive;
        private bool suspendAutoHide;
        private bool autoHideOnDeactivate;
        private Dictionary<string, object> pendingScreenshot;
        private DateTime focusGraceUntil = DateTime.MinValue;
        private string activeView = "settings";
        private bool mainWindowShown;
        private bool fullScreen;
        private bool compactMode;
        private bool separateScreenMode;
        private bool minimizedToTaskbar;
        private bool separateOverlayWasVisibleBeforeScreenshot;
        private bool nativeBackdropActive = Environment.OSVersion.Version.Build >= 17763;
        private bool externalActivationRequested;
        private double fullScreenScale = 1.0;
        private int backdropRefreshPasses;
        private Rectangle windowedBounds;
        private Rectangle fullScreenBounds;
        private Rectangle compactRestoreBounds;
        private Rectangle separateScreenRestoreBounds;
        private double compactScreenAspect = 9.0 / 19.5;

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
            config.RemoveKeys("update_endpoint", "update_manifest_url", "auto_check_updates");
            MigrateMainWindowSize();
            clipboard = new ClipboardService(config);
            screenshot = new ScreenshotService(config, platform.Paths.DefaultScreenshotDirectory);
            launcher = new LauncherService(platform);
            devices = new AndroidDeviceService(ResolveAnalysisEndpoint(), platform);
            updates = new UpdateService(platform.Paths, ResolveUpdateEndpoint);
            router = new ApiRouter(this, config, clipboard, screenshot, launcher, devices, updates, platform.Desktop);
            separateModeFloatingWindow = new SeparateModeFloatingForm(delegate { ShowMainWindow(); });

            Text = "DeskFlow";
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ClientSize = new Size(DefaultMainWindowWidth, DefaultMainWindowHeight);
            MinimumSize = new Size(720, 520);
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
            clipboardTimer.Tick += delegate { if (!screenshotActive) clipboard.Poll(); };

            // React applies the new theme after the save RPC returns. Reapply the
            // native backdrop on the following composed frame so WebView2 cannot
            // keep the pre-theme acrylic surface cached until the window is hidden.
            backdropRefreshTimer = new System.Windows.Forms.Timer();
            backdropRefreshTimer.Interval = 120;
            backdropRefreshTimer.Tick += delegate
            {
                if (!IsHandleCreated || screenshotActive || quitting || !Visible)
                {
                    backdropRefreshTimer.Stop();
                    backdropRefreshPasses = 0;
                    return;
                }
                ApplyCurrentBackdropCore();
                RefreshBackdropSurface();
                backdropRefreshPasses--;
                if (backdropRefreshPasses <= 0) backdropRefreshTimer.Stop();
            };

            Shown += async delegate { await InitializeWebViewAsync(); };
            VisibleChanged += delegate
            {
                if (!Visible || !ready || screenshotActive || quitting) return;
                BeginInvoke(new Action(ApplyCurrentBackdrop));
            };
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
            base.OnHandleCreated(e);
            ApplyCurrentBackdrop();
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == NativeMethods.WM_HOTKEY)
            {
                int id = message.WParam.ToInt32();
                if (id == HotkeyMain) ShowMainWindow();
                else if (id == HotkeyScreenshot) CaptureScreenshot(true);
                else if (id == HotkeyClipboard) ShowClipboardWindow();
                else if (id == HotkeyAiSubmission) ShowAiSubmissionWindow();
            }
            else if (message.Msg == WmPowerBroadcast && message.WParam.ToInt32() == PowerResumeAutomatic)
            {
                ScheduleHotkeyRecovery();
            }
            base.WndProc(ref message);
            if (message.Msg == NativeMethods.WM_SIZE &&
                message.WParam.ToInt32() == NativeMethods.SIZE_RESTORED &&
                minimizedToTaskbar && separateScreenMode)
            {
                minimizedToTaskbar = false;
                ShowSeparateModeFloatingWindow();
            }
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                NativeLog.Write("initializing WebView2");
                string userData = platform.Paths.WebViewDataDirectory;
                Directory.CreateDirectory(userData);
                CoreWebView2EnvironmentOptions environmentOptions = null;
                int debugPort;
                if (Int32.TryParse(Environment.GetEnvironmentVariable("DESKFLOW_WEBVIEW_DEBUG_PORT"), out debugPort) &&
                    debugPort > 0 && debugPort <= UInt16.MaxValue)
                {
                    environmentOptions = new CoreWebView2EnvironmentOptions();
                    environmentOptions.AdditionalBrowserArguments = "--remote-debugging-port=" + debugPort;
                }
                webViewEnvironment = await CoreWebView2Environment.CreateAsync(null, userData, environmentOptions);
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
                string frontendDirectory = Path.GetDirectoryName(page);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow.local",
                    frontendDirectory,
                    CoreWebView2HostResourceAccessKind.Allow
                );
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-device.local",
                    devices.OutputDirectory,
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
            clipboardTimer.Start();
            NativeLog.Write("navigation completed; native API ready");
            if (selfTest)
            {
                Show();
                Opacity = 0;
                Execute("(function(){var attempts=0;function run(){var reactReady=!!document.querySelector('.app-shell')&&typeof window.focusSearch==='function';if(!reactReady&&attempts++<60){setTimeout(run,50);return;}if(!reactReady){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:'React application did not mount'});return;}var api=window.deskflowNative.api;var devices=api.get_android_devices();var logApps=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_apps(list[0].serial):{ok:true,apps:[]};});var logRecords=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?api.get_android_log_records(list[0].serial):{ok:true,records:[]};});Promise.all([api.get_config(),api.get_clipboard_history(''),api.get_screenshot_history(),api.search_items(''),api.get_device_tool_state(),logApps,api.get_zentao_config(),logRecords]).then(function(v){window.chrome.webview.postMessage({kind:'self-test',ok:true,result:{react:true,webCodecs:typeof window.VideoDecoder==='function'&&typeof window.EncodedVideoChunk==='function',config:!!v[0],analysisEndpoint:v[0]&&v[0].analysis_endpoint,analysisEndpointMode:v[0]&&v[0].analysis_endpoint_effective_mode,packagedApplication:!!(v[0]&&v[0].packaged_application),clipboard:Array.isArray(v[1]),screenshots:Array.isArray(v[2]),launcher:Array.isArray(v[3]),deviceTools:!!v[4],logApps:!!v[5]&&Array.isArray(v[5].apps),zentaoConfig:!!v[6]&&typeof v[6].address==='string',logRecords:!!v[7]&&Array.isArray(v[7].records)}});}).catch(function(e){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:String(e)});});}run();})();");
            }
            else if (showOnReady || externalActivationRequested) ShowMainWindow();
        }

        private async void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            object payload;
            try { payload = serializer.DeserializeObject(args.WebMessageAsJson); }
            catch { return; }

            string command = payload as string;
            if (command == "window:drag")
            {
                NativeMethods.ReleaseCapture();
                NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
                return;
            }

            Dictionary<string, object> request = payload as Dictionary<string, object>;
            if (request == null) return;
            string kind = JsonUtil.StringValue(Get(request, "kind"), "");
            if (kind == "app-view")
            {
                activeView = JsonUtil.StringValue(Get(request, "view"), "settings");
                if (string.Equals(activeView, "devicemesh", StringComparison.Ordinal))
                    ShowDeviceMeshAsync(ReadViewBounds(Get(request, "bounds")));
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
            NativeLog.Write("RPC " + method);
            object[] callArgs = ToArray(Get(request, "args"));
            Dictionary<string, object> response = new Dictionary<string, object>
            {
                { "kind", "rpc-result" }, { "id", requestId }
            };
            try
            {
                response["ok"] = true;
                bool runInBackground = String.Equals(method, "validate_zentao_config", StringComparison.Ordinal) ||
                    String.Equals(method, "check_for_update", StringComparison.Ordinal) ||
                    String.Equals(method, "check_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "reconnect_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_apps", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "delete_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "prepare_android_log_record_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "toggle_android_screen_power", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_monitor_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_log_record_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_android_monitor_bug", StringComparison.Ordinal) ||
                    String.Equals(method, "stop_android_monitor", StringComparison.Ordinal);
                response["result"] = runInBackground
                    ? await Task.Run(() => router.Invoke(method, callArgs))
                    : router.Invoke(method, callArgs);
            }
            catch (Exception exception)
            {
                NativeLog.Write("RPC " + method + " failed: " + exception);
                response["ok"] = false;
                response["error"] = exception.InnerException != null ? exception.InnerException.Message : exception.Message;
            }
            try { browser.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(response)); }
            catch { }
        }

        internal void ShowMainWindow()
        {
            if (!ready || screenshotActive) return;
            bool wasVisible = Visible;
            minimizedToTaskbar = false;
            bool reconnectDevice = mainWindowShown && !Visible;
            mainWindowShown = true;
            NativeLog.Write("show main window");
            autoHideOnDeactivate = false;
            WindowState = FormWindowState.Normal;
            string focusScript = "window.focusSearch&&window.focusSearch(" +
                (reconnectDevice ? "true" : "false") + ")";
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
            externalActivationRequested = true;
            if (ready) ShowMainWindow();
        }

        private void ShowAiSubmissionWindow()
        {
            if (!ready || screenshotActive) return;
            mainWindowShown = true;
            NativeLog.Write("show AI submission window");
            autoHideOnDeactivate = false;
            WindowState = FormWindowState.Normal;
            bool restoreCompactView = compactMode;
            if (restoreCompactView) ExitCompactMode();
            PositionMainWindow();
            ShowView((restoreCompactView ? "window.exitCompactMode&&window.exitCompactMode();" : "") +
                "window.openAiSubmission&&window.openAiSubmission()", true, false);
        }

        private async void ShowDeviceMeshAsync(Rectangle bounds)
        {
            if (webViewEnvironment == null || quitting) return;
            try
            {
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
                deviceMeshBrowser.ZoomFactor = zoom;
                if (!string.Equals(activeView, "devicemesh", StringComparison.Ordinal)) return;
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
            if (deviceMeshBrowser == null || !deviceMeshBrowser.Visible) return;
            deviceMeshBrowser.Visible = false;
            browser.BringToFront();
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
            autoHideOnDeactivate = true;
            WindowState = FormWindowState.Normal;
            StopAndroidScreenMirror("");
            PositionClipboardWindow();
            ShowView("window.openClipboard&&window.openClipboard()", true, true);
        }

        private void ShowView(string script, bool activate, bool keepTopMost)
        {
            focusGraceUntil = DateTime.UtcNow.AddMilliseconds(900);
            TopMost = keepTopMost;
            Opacity = 0;
            if (!Visible) Show();
            Execute(script);
            System.Windows.Forms.Timer reveal = new System.Windows.Forms.Timer();
            reveal.Interval = 70;
            reveal.Tick += delegate
            {
                reveal.Stop();
                reveal.Dispose();
                if (!Visible || screenshotActive) return;
                Opacity = 1.0;
                ApplyCurrentBackdrop();
                if (activate) ActivateWindow(keepTopMost);
                else TopMost = keepTopMost;
            };
            reveal.Start();
        }

        internal Dictionary<string, object> CaptureScreenshot(bool notify)
        {
            if (!ready || screenshotActive)
                return new Dictionary<string, object> { { "ok", false }, { "message", "截图编辑器已打开" } };
            try
            {
                NativeLog.Write("capture screenshot");
                StopAndroidScreenMirror("");
                separateOverlayWasVisibleBeforeScreenshot = separateModeFloatingWindow.SuspendForScreenshot();
                Opacity = 0;
                Hide();
                Application.DoEvents();
                System.Threading.Thread.Sleep(90);
                pendingScreenshot = screenshot.CapturePrimaryScreen();
                screenshotActive = true;
                ApplyScreenshotBackdrop();
                Rectangle bounds = Screen.PrimaryScreen.Bounds;
                WindowState = FormWindowState.Normal;
                Bounds = bounds;
                TopMost = true;
                Opacity = 0;
                Show();
                if (notify) Execute("window.openScreenshot&&window.openScreenshot()");
                focusGraceUntil = DateTime.UtcNow.AddMilliseconds(900);
                System.Windows.Forms.Timer reveal = new System.Windows.Forms.Timer();
                reveal.Interval = 90;
                reveal.Tick += delegate
                {
                    reveal.Stop();
                    reveal.Dispose();
                    if (!screenshotActive) return;
                    Opacity = 1.0;
                    ActivateWindow(true);
                };
                reveal.Start();
                return pendingScreenshot;
            }
            catch (Exception exception)
            {
                NativeLog.Write("capture screenshot failed: " + exception);
                screenshotActive = false;
                pendingScreenshot = null;
                Hide();
                ApplyCurrentBackdrop();
                separateModeFloatingWindow.ResumeAfterScreenshot(
                    separateOverlayWasVisibleBeforeScreenshot, this);
                separateOverlayWasVisibleBeforeScreenshot = false;
                return new Dictionary<string, object> { { "ok", false }, { "message", exception.Message } };
            }
        }

        internal Dictionary<string, object> GetPendingScreenshot()
        {
            return pendingScreenshot;
        }

        internal Dictionary<string, object> CloseScreenshot(bool force)
        {
            if (!screenshotActive) return new Dictionary<string, object> { { "ok", true } };
            Opacity = 1.0;
            Hide();
            Application.DoEvents();
            screenshotActive = false;
            pendingScreenshot = null;
            PositionMainWindow();
            ApplyCurrentBackdrop();
            Opacity = 1.0;
            separateModeFloatingWindow.ResumeAfterScreenshot(
                separateOverlayWasVisibleBeforeScreenshot, this);
            separateOverlayWasVisibleBeforeScreenshot = false;
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal void HideDeskFlow()
        {
            if (screenshotActive) return;
            if (updates.IsScheduled)
            {
                BeginInvoke(new Action(QuitApplication));
                return;
            }
            StopAndroidScreenMirror("");
            Hide();
        }

        internal void MinimizeDeskFlow()
        {
            if (screenshotActive || !Visible) return;
            autoHideOnDeactivate = false;
            minimizedToTaskbar = true;
            TopMost = false;
            WindowState = FormWindowState.Minimized;
        }

        private void ShowSeparateModeFloatingWindow()
        {
            if (!ready || screenshotActive || !separateScreenMode) return;
            mainWindowShown = false;
            autoHideOnDeactivate = false;
            Hide();
            separateModeFloatingWindow.ShowFromTaskbar(this);
        }

        private void ShowTaskbarWindow()
        {
            if (separateScreenMode)
            {
                ShowSeparateModeFloatingWindow();
                return;
            }
            ShowMainWindow();
        }

        internal Dictionary<string, object> SetCompactMode(bool enabled, double screenAspect)
        {
            if (screenshotActive)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "compact", compactMode }, { "message", "截图编辑器已打开" }
                };
            if (enabled && fullScreen)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "compact", compactMode }, { "message", "请先退出全屏模式" }
                };
            if (enabled && separateScreenMode)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "compact", compactMode }, { "message", "分离模式下不支持极简模式" }
                };
            if (compactAnimationTimer != null)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "compact", compactMode }, { "message", "窗口正在切换，请稍候" }
                };

            Rectangle target;
            if (enabled)
            {
                if (!compactMode) compactRestoreBounds = Bounds;
                compactMode = true;
                if (!Double.IsNaN(screenAspect) && !Double.IsInfinity(screenAspect) && screenAspect > 0.1)
                    compactScreenAspect = Math.Max(0.25, Math.Min(3.0, screenAspect));
                target = CompactWindowBounds();
            }
            else
            {
                compactMode = false;
                target = NormalizeWindowBounds(compactRestoreBounds);
            }

            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            AnimateWindowBounds(target, delegate
            {
                if (!compactMode) MinimumSize = new Size(720, 520);
                ApplyCurrentBackdrop();
                NativeLog.Write("compact animation completed bounds=" + Bounds);
            });
            NativeLog.Write("compact=" + compactMode + " target=" + target + " aspect=" +
                compactScreenAspect.ToString("0.###"));
            return new Dictionary<string, object>
            {
                { "ok", true }, { "compact", compactMode }, { "width", target.Width }, { "height", target.Height },
                { "duration", CompactAnimationDurationMs }
            };
        }

        internal Dictionary<string, object> GetWindowModeState()
        {
            return new Dictionary<string, object>
            {
                { "ok", true }, { "compact", compactMode }, { "fullscreen", fullScreen },
                { "separate_screen", separateScreenMode },
                { "animating", compactAnimationTimer != null }, { "width", Width }, { "height", Height }
            };
        }

        internal Dictionary<string, object> SetSeparateScreenMode(bool enabled)
        {
            if (screenshotActive)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "截图编辑器已打开" }
                };
            if (enabled == separateScreenMode)
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "separate_screen", separateScreenMode },
                    { "width", Width }, { "height", Height }, { "duration", 0 }
                };
            if (enabled && compactMode)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "请先退出极简模式" }
                };
            if (fullScreen)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "请先退出全屏模式" }
                };
            if (compactAnimationTimer != null)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "separate_screen", separateScreenMode },
                    { "message", "窗口正在切换，请稍候" }
                };
            Rectangle target;
            if (enabled)
            {
                separateScreenRestoreBounds = Bounds;
                separateScreenMode = true;
                target = SeparateScreenWindowBounds(separateScreenRestoreBounds);
                separateModeFloatingWindow.EnableMode(this);
            }
            else
            {
                separateScreenMode = false;
                target = NormalizeWindowBounds(separateScreenRestoreBounds);
                separateModeFloatingWindow.DisableMode();
            }

            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            AnimateWindowBounds(target, delegate
            {
                MinimumSize = new Size(720, 520);
                ApplyCurrentBackdrop();
                NativeLog.Write("separate screen animation completed bounds=" + Bounds);
            });
            NativeLog.Write("separate_screen=" + separateScreenMode + " target=" + target);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "separate_screen", separateScreenMode },
                { "width", target.Width }, { "height", target.Height },
                { "duration", CompactAnimationDurationMs }
            };
        }

        internal Dictionary<string, object> UpdateSeparateScreenOverlay(string serial, string deviceName,
            string captureDuration, string accent)
        {
            separateModeFloatingWindow.UpdateDevice(deviceName, captureDuration, accent);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "visible", separateModeFloatingWindow.Visible },
                { "serial", serial ?? "" }
            };
        }

        private void ExitCompactMode()
        {
            if (!compactMode) return;
            StopCompactAnimation();
            compactMode = false;
            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            RestoreDeskFlowBounds(compactRestoreBounds);
            MinimumSize = new Size(720, 520);
        }

        private void AnimateWindowBounds(Rectangle target, Action completed)
        {
            StopCompactAnimation();
            Rectangle start = Bounds;
            Stopwatch clock = Stopwatch.StartNew();
            compactAnimationTimer = new System.Windows.Forms.Timer();
            compactAnimationTimer.Interval = 15;
            compactAnimationTimer.Tick += delegate
            {
                double progress = Math.Min(1.0, clock.Elapsed.TotalMilliseconds / CompactAnimationDurationMs);
                double eased = 1.0 - Math.Pow(1.0 - progress, 3.0);
                int left = start.Left + (int)Math.Round((target.Left - start.Left) * eased);
                int top = start.Top + (int)Math.Round((target.Top - start.Top) * eased);
                int width = start.Width + (int)Math.Round((target.Width - start.Width) * eased);
                int height = start.Height + (int)Math.Round((target.Height - start.Height) * eased);
                Bounds = new Rectangle(left, top, Math.Max(1, width), Math.Max(1, height));
                if (progress < 1.0) return;
                Bounds = target;
                StopCompactAnimation();
                if (completed != null) completed();
            };
            compactAnimationTimer.Start();
        }

        private void StopCompactAnimation()
        {
            if (compactAnimationTimer == null) return;
            compactAnimationTimer.Stop();
            compactAnimationTimer.Dispose();
            compactAnimationTimer = null;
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
            if (screenshotActive || compactMode)
                return new Dictionary<string, object>
                {
                    { "ok", false }, { "fullscreen", fullScreen },
                    { "message", compactMode ? "请先退出极简模式" : "截图编辑器已打开" }
                };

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
            }
            else
            {
                fullScreen = false;
                fullScreenScale = 1.0;
                MinimumSize = new Size(720, 520);
                WindowState = FormWindowState.Normal;
                RestoreWindowedBounds();
            }

            ApplyCurrentBackdrop();
            NativeLog.Write("fullscreen=" + fullScreen + " bounds=" + Bounds);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "fullscreen", fullScreen }, { "scale", fullScreenScale }
            };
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
                ActivateWindow(false);
                System.Windows.Forms.Timer release = new System.Windows.Forms.Timer();
                release.Interval = 500;
                release.Tick += delegate
                {
                    release.Stop();
                    release.Dispose();
                    suspendAutoHide = false;
                    if (Visible) ActivateWindow(false);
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

        internal Dictionary<string, object> ChooseScreenshotOutputDirectory()
        {
            suspendAutoHide = true;
            try
            {
                using (FolderBrowserDialog dialog = new FolderBrowserDialog())
                {
                    dialog.Description = "选择截图保存文件夹";
                    dialog.SelectedPath = screenshot.OutputDirectory;
                    dialog.ShowNewFolderButton = true;
                    if (dialog.ShowDialog(this) != DialogResult.OK)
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
            finally
            {
                suspendAutoHide = false;
                focusGraceUntil = DateTime.UtcNow.AddMilliseconds(500);
                ActivateWindow(false);
            }
        }

        internal Dictionary<string, object> ChooseSubmissionImages()
        {
            suspendAutoHide = true;
            try
            {
                using (OpenFileDialog dialog = new OpenFileDialog())
                {
                    dialog.Title = "选择补充图片";
                    dialog.Filter = "图片文件 (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg";
                    dialog.Multiselect = true;
                    dialog.CheckFileExists = true;
                    dialog.RestoreDirectory = true;
                    if (dialog.ShowDialog(this) != DialogResult.OK)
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
            finally
            {
                suspendAutoHide = false;
                focusGraceUntil = DateTime.UtcNow.AddMilliseconds(500);
                ActivateWindow(false);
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
            backdropRefreshTimer.Stop();
            backdropRefreshPasses = 0;
            ApplyCurrentBackdropCore();
            RefreshBackdropSurface();
            if (ready && Visible)
            {
                // WebView2 and DWM commit on different compositor frames. Reapply across
                // two frames so light-theme surfaces cannot retain the previous opaque bitmap.
                backdropRefreshPasses = 2;
                backdropRefreshTimer.Start();
            }
        }

        private void RefreshBackdropSurface()
        {
            browser.DefaultBackgroundColor = Color.Transparent;
            browser.Invalidate(true);
            Invalidate(true);
        }

        private void ApplyCurrentBackdropCore()
        {
            if (!IsHandleCreated || screenshotActive) return;
            // Keep the native acrylic surface stable across web theme changes. The
            // WebView applies light/dark tinting; rebuilding DWM here exposes an
            // intermediate compositor frame through transparent controls.
            BackColor = Color.FromArgb(44, 46, 52);
            NativeMethods.Margins margins = new NativeMethods.Margins
            {
                Left = -1,
                Right = -1,
                Top = -1,
                Bottom = -1
            };
            int dark = 1;
            int corner = fullScreen ? DwmDoNotRound : DwmRound;
            int resetBackdrop = DwmBackdropNone;
            int disableRedirectionAlpha = 0;
            int frameResult = NativeMethods.DwmExtendFrameIntoClientArea(Handle, ref margins);
            int darkResult = NativeMethods.DwmSetWindowAttribute(Handle, DwmDarkMode, ref dark, sizeof(int));
            int cornerResult = NativeMethods.DwmSetWindowAttribute(Handle, DwmCornerPreference, ref corner, sizeof(int));
            int alphaResult = NativeMethods.DwmSetWindowAttribute(
                Handle, DwmRedirectionBitmapAlpha, ref disableRedirectionAlpha, sizeof(int));
            // Keep one compositor path active. Combining AccentPolicy Acrylic with
            // DWMWA_SYSTEMBACKDROP_TYPE leaves a solid light fallback after theme changes
            // on some Windows 11/LTSC builds.
            SetAccent(NativeMethods.AccentState.Disabled, 0);
            NativeMethods.DwmSetWindowAttribute(Handle, DwmSystemBackdrop, ref resetBackdrop, sizeof(int));
            int accentResult = SetAccent(
                NativeMethods.AccentState.Acrylic,
                0x664A4642u);
            int backdropResult = 0;
            if (accentResult == 0)
            {
                int backdrop = DwmBackdropTransient;
                backdropResult = NativeMethods.DwmSetWindowAttribute(
                    Handle, DwmSystemBackdrop, ref backdrop, sizeof(int));
            }
            nativeBackdropActive = accentResult != 0 || backdropResult == 0;
            int flushResult = NativeMethods.DwmFlush();
            NativeLog.Write("backdrop theme=neutral" +
                " frame=" + frameResult + " dark=" + darkResult + " corner=" + cornerResult +
                " alpha=" + alphaResult + " accent=" + accentResult + " fallback=" + backdropResult +
                " flush=" + flushResult);
        }

        private void ApplyScreenshotBackdrop()
        {
            nativeBackdropActive = false;
            BackColor = Color.Black;
            NativeMethods.Margins margins = new NativeMethods.Margins();
            NativeMethods.DwmExtendFrameIntoClientArea(Handle, ref margins);
            int backdrop = DwmBackdropNone;
            NativeMethods.DwmSetWindowAttribute(Handle, DwmSystemBackdrop, ref backdrop, sizeof(int));
            SetAccent(NativeMethods.AccentState.Disabled, 0);
        }

        private int SetAccent(NativeMethods.AccentState state, uint tint)
        {
            NativeMethods.AccentPolicy policy = new NativeMethods.AccentPolicy();
            policy.State = state;
            policy.Flags = 2;
            policy.GradientColor = tint;
            int size = Marshal.SizeOf(policy);
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(policy, pointer, false);
                NativeMethods.WindowCompositionAttributeData data = new NativeMethods.WindowCompositionAttributeData();
                data.Attribute = NativeMethods.WindowCompositionAttribute.AccentPolicy;
                data.Data = pointer;
                data.SizeOfData = size;
                return NativeMethods.SetWindowCompositionAttribute(Handle, ref data);
            }
            finally { Marshal.FreeHGlobal(pointer); }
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
            if (compactMode)
            {
                PositionCompactWindow();
                return;
            }
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            MinimumSize = new Size(720, 520);
            int width = Math.Min(area.Width, Math.Max(720,
                JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth)));
            int height = Math.Min(area.Height, Math.Max(520,
                JsonUtil.IntValue(ConfigValue("window_height"), DefaultMainWindowHeight)));
            Rectangle normalBounds = new Rectangle(area.Left + (area.Width - width) / 2,
                area.Top + (area.Height - height) / 2, width, height);
            Bounds = separateScreenMode ? SeparateScreenWindowBounds(
                separateScreenRestoreBounds.Width >= 720 ? separateScreenRestoreBounds : normalBounds) : normalBounds;
        }

        private void PositionCompactWindow()
        {
            Rectangle target = CompactWindowBounds();
            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            Bounds = target;
        }

        private Rectangle CompactWindowBounds()
        {
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            const int titleHeight = 52;
            int width;
            int height;
            if (compactScreenAspect > 1.0)
            {
                width = Math.Max(520, Math.Min(960, area.Width - 32));
                height = Math.Min(area.Height - 32,
                    titleHeight + (int)Math.Round(width / compactScreenAspect));
            }
            else
            {
                height = Math.Max(560, Math.Min(940, area.Height - 32));
                width = Math.Max(320, Math.Min(560,
                    (int)Math.Round((height - titleHeight) * compactScreenAspect)));
            }
            width = Math.Min(area.Width, width);
            height = Math.Min(area.Height, height);
            return new Rectangle(area.Left + (area.Width - width) / 2,
                area.Top + (area.Height - height) / 2, width, height);
        }

        private Rectangle SeparateScreenWindowBounds(Rectangle source)
        {
            Rectangle normalized = NormalizeWindowBounds(source);
            Rectangle area = Screen.FromRectangle(normalized).WorkingArea;
            int width = Math.Min(area.Width, Math.Max(820, Math.Min(960, normalized.Width - 320)));
            int height = Math.Min(area.Height, Math.Max(520, normalized.Height));
            int centerX = normalized.Left + normalized.Width / 2;
            int left = Math.Max(area.Left, Math.Min(centerX - width / 2, area.Right - width));
            int top = Math.Max(area.Top, Math.Min(normalized.Top, area.Bottom - height));
            return new Rectangle(left, top, width, height);
        }

        private void RestoreDeskFlowBounds(Rectangle source)
        {
            Bounds = NormalizeWindowBounds(source);
        }

        private Rectangle NormalizeWindowBounds(Rectangle source)
        {
            if (source.Width < 720 || source.Height < 520)
            {
                Rectangle primary = Screen.PrimaryScreen.WorkingArea;
                int defaultWidth = Math.Min(primary.Width, Math.Max(720,
                    JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth)));
                int defaultHeight = Math.Min(primary.Height, Math.Max(520,
                    JsonUtil.IntValue(ConfigValue("window_height"), DefaultMainWindowHeight)));
                return new Rectangle(primary.Left + (primary.Width - defaultWidth) / 2,
                    primary.Top + (primary.Height - defaultHeight) / 2, defaultWidth, defaultHeight);
            }
            Rectangle area = Screen.FromRectangle(source).WorkingArea;
            int width = Math.Min(area.Width, source.Width);
            int height = Math.Min(area.Height, source.Height);
            int left = Math.Max(area.Left, Math.Min(source.Left, area.Right - width));
            int top = Math.Max(area.Top, Math.Min(source.Top, area.Bottom - height));
            return new Rectangle(left, top, width, height);
        }

        private void RestoreWindowedBounds()
        {
            if (windowedBounds.Width < 720 || windowedBounds.Height < 520)
            {
                PositionMainWindow();
                return;
            }

            Rectangle area = Screen.FromRectangle(windowedBounds).WorkingArea;
            int width = Math.Min(area.Width, windowedBounds.Width);
            int height = Math.Min(area.Height, windowedBounds.Height);
            int left = Math.Max(area.Left, Math.Min(windowedBounds.Left, area.Right - width));
            int top = Math.Max(area.Top, Math.Min(windowedBounds.Top, area.Bottom - height));
            Bounds = new Rectangle(left, top, width, height);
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

        private void PositionClipboardWindow()
        {
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            MinimumSize = Size.Empty;
            int percent = Math.Max(60, Math.Min(100, JsonUtil.IntValue(ConfigValue("clipboard_history_width"), 100)));
            int width = Math.Min(area.Width, Math.Max(720, area.Width * percent / 100));
            int height = Math.Min(area.Height, Math.Max(260, area.Height / 4));
            Bounds = new Rectangle(area.Left + (area.Width - width) / 2, area.Bottom - height, width, height);
            NativeLog.Write("clipboard bounds=" + Bounds + " workArea=" + area);
        }

        private void ActivateWindow(bool keepTopMost)
        {
            if (!Visible) return;
            TopMost = keepTopMost;
            Activate();
            BringToFront();
            NativeMethods.SetForegroundWindow(Handle);
            browser.Focus();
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
            menu.Items.Add("打开 DeskFlow", null, delegate { ShowTaskbarWindow(); });
            menu.Items.Add("剪贴板历史", null, delegate { ShowClipboardWindow(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, delegate { QuitApplication(); });
            trayIcon = new NotifyIcon();
            trayIcon.Icon = Icon ?? SystemIcons.Application;
            trayIcon.Text = "DeskFlow";
            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += delegate { ShowTaskbarWindow(); };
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
            if (!screenshotActive)
            {
                StopAndroidScreenMirror("");
                Hide();
            }
        }

        internal void QuitApplication()
        {
            if (quitting) return;
            quitting = true;
            Stopwatch shutdown = Stopwatch.StartNew();
            NativeLog.Write("shutdown requested");
            clipboardTimer.Stop();
            StopCompactAnimation();
            ShowInTaskbar = false;
            Hide();
            foreach (int id in new[] { HotkeyMain, HotkeyScreenshot, HotkeyClipboard, HotkeyAiSubmission })
                platform.Hotkeys.Unregister(Handle, id);
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            if (trayIcon != null)
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }
            if (deviceMeshBrowser != null)
            {
                try { deviceMeshBrowser.Dispose(); } catch { }
                deviceMeshBrowser = null;
            }
            separateModeFloatingWindow.DisableMode();
            separateModeFloatingWindow.Dispose();
            devices.Dispose();
            NativeLog.Write("shutdown cleanup completed ms=" + shutdown.ElapsedMilliseconds);
            Close();
            Application.Exit();
        }

        private object ConfigValue(string key) { object value; return config.Get().TryGetValue(key, out value) ? value : null; }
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

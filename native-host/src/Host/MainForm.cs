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
        private const int WmEnterSizeMove = 0x0231;
        private const int WmExitSizeMove = 0x0232;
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
        // Submissions carry the defect frame to the server, so the local
        // snapshots kept for the system viewer are removed once accepted.
        private static readonly HashSet<string> SubmissionMethods = new HashSet<string>(StringComparer.Ordinal)
        {
            "submit_android_monitor_ai_analysis",
            "submit_android_log_record_ai_analysis"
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
        private readonly ApiRouter router;
        private readonly SeparateModeFloatingForm separateModeFloatingWindow;
        private readonly IPlatformServices platform;
        private readonly System.Windows.Forms.Timer clipboardTimer;
        private readonly System.Windows.Forms.Timer backdropRefreshTimer;
        private readonly System.Windows.Forms.Timer deviceMeshDisposeTimer;
        private readonly System.Windows.Forms.Timer windowMoveVisualTimer;
        private System.Windows.Forms.Timer compactAnimationTimer;
        private WindowTransitionForm windowTransitionForm;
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
        private RectangleF compactRestoreScreenBounds;
        private Rectangle separateScreenRestoreBounds;
        private double compactScreenAspect = 9.0 / 19.5;

        internal bool DialogDevToolsEnabled { get { return ConfigBool("dev_mode", false); } }
        internal string DialogDeviceOutputDirectory { get { return devices.OutputDirectory; } }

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
            devices.ExternalScrcpyExited += OnExternalScrcpyExited;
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

            deviceMeshDisposeTimer = new System.Windows.Forms.Timer();
            deviceMeshDisposeTimer.Interval = 30000;
            deviceMeshDisposeTimer.Tick += delegate
            {
                deviceMeshDisposeTimer.Stop();
                if (quitting || String.Equals(activeView, "devicemesh", StringComparison.Ordinal)) return;
                DisposeDeviceMeshBrowser();
            };

            windowMoveVisualTimer = new System.Windows.Forms.Timer();
            windowMoveVisualTimer.Interval = 120;
            windowMoveVisualTimer.Tick += delegate
            {
                windowMoveVisualTimer.Stop();
                SetWindowMovePerformanceMode(false);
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
            if (message.Msg == WmEnterSizeMove)
            {
                windowMoveVisualTimer.Stop();
                SetWindowMovePerformanceMode(true);
            }
            else if (message.Msg == WmExitSizeMove)
            {
                // Restore the more expensive acrylic and animated surfaces only
                // after the final native move frame has settled.
                windowMoveVisualTimer.Stop();
                windowMoveVisualTimer.Start();
            }
            else if (message.Msg == NativeMethods.WM_HOTKEY)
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
                frontendDirectory = Path.GetDirectoryName(page);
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
            if (kind == "app-view")
            {
                if (!String.IsNullOrWhiteSpace(dialogId)) return;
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
                    String.Equals(method, "start_android_monitor", StringComparison.Ordinal) ||
                    String.Equals(method, "check_for_update", StringComparison.Ordinal) ||
                    String.Equals(method, "check_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "reconnect_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_apps", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "delete_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "clear_device_cache", StringComparison.Ordinal) ||
                    String.Equals(method, "open_monitor_frame", StringComparison.Ordinal) ||
                    String.Equals(method, "prepare_android_log_record_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "toggle_android_screen_power", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_monitor_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_log_record_ai_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "confirm_android_monitor_bug", StringComparison.Ordinal) ||
                    String.Equals(method, "stop_android_monitor", StringComparison.Ordinal);
                response["result"] = runInBackground
                    ? await Task.Run(() => router.Invoke(method, callArgs))
                    : router.Invoke(method, callArgs);
                if (SubmissionMethods.Contains(method) && ResponseSucceeded(response["result"]))
                    router.ClearMonitorFrames();
            }
            catch (Exception exception)
            {
                NativeLog.Write("RPC " + method + " failed: " + exception);
                response["ok"] = false;
                response["error"] = exception.InnerException != null ? exception.InnerException.Message : exception.Message;
            }
            try { source.PostWebMessageAsJson(serializer.Serialize(response)); }
            catch { }
        }

        internal Dictionary<string, object> OpenWebViewDialog(string type, Dictionary<string, object> context)
        {
            if (String.IsNullOrWhiteSpace(type))
                return new Dictionary<string, object> { { "ok", false }, { "message", "弹窗类型不能为空" } };
            if (webViewEnvironment == null || String.IsNullOrWhiteSpace(frontendDirectory))
                return new Dictionary<string, object> { { "ok", false }, { "message", "WebView2 尚未完成初始化" } };

            string existingId = webViewDialogs.Values
                .Where(item => String.Equals(item.DialogType, type, StringComparison.OrdinalIgnoreCase))
                .Select(item => item.DialogId)
                .FirstOrDefault();
            if (!String.IsNullOrWhiteSpace(existingId))
            {
                WebViewDialogForm existing = webViewDialogs[existingId];
                if (!existing.Visible) existing.Show(this);
                existing.WindowState = FormWindowState.Normal;
                existing.Activate();
                existing.BringToFront();
                return new Dictionary<string, object> { { "ok", true }, { "dialog_id", existingId } };
            }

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
            Form parent = null;
            if (!String.IsNullOrWhiteSpace(parentId))
            {
                WebViewDialogForm parentDialog;
                if (webViewDialogs.TryGetValue(parentId, out parentDialog)) parent = parentDialog;
            }
            if (parent == null && Visible) parent = this;
            if (parent == null) dialog.Show();
            else dialog.Show(parent);
            dialog.Activate();
            return new Dictionary<string, object> { { "ok", true }, { "dialog_id", id } };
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
            PostWebViewDialogResult(dialog, result ?? new Dictionary<string, object>());
            try
            {
                if (dialog.IsHandleCreated)
                    dialog.BeginInvoke(new Action(dialog.CloseFromHost));
                else dialog.CloseFromHost();
            }
            catch { }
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
        }

        private void PostWebViewDialogResult(WebViewDialogForm dialog, Dictionary<string, object> result)
        {
            if (dialog == null || !webViewDialogs.ContainsKey(dialog.DialogId)) return;
            webViewDialogResultSent.Add(dialog.DialogId);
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
                { "kind", "webview-dialog-result" },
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
            NativeLog.Write("show AI submission window");
            // The report window is intentionally independent from the hidden
            // main WebView. Reusing it keeps an unfinished submission intact
            // when the AI hotkey is pressed again.
            foreach (string dialogType in new[] { "monitor-frame-editor", "monitor-report", "monitor-confirm" })
            {
                WebViewDialogForm existing = webViewDialogs.Values.FirstOrDefault(item =>
                    String.Equals(item.DialogType, dialogType, StringComparison.OrdinalIgnoreCase));
                if (existing == null) continue;
                if (!existing.Visible) existing.Show(this);
                existing.WindowState = FormWindowState.Normal;
                existing.Activate();
                existing.BringToFront();
                return;
            }
            bool restoreCompactView = Visible && compactMode;
            if (restoreCompactView) ExitCompactMode();
            // The confirmation dialog is a separate top-level WebView2 window.
            // Keep the main window's current visibility instead of restoring it
            // when the hotkey is pressed from separate/hidden mode.
            Execute((restoreCompactView ? "window.exitCompactMode&&window.exitCompactMode();" : "") +
                "window.openAiSubmission&&window.openAiSubmission()");
        }

        private async void ShowDeviceMeshAsync(Rectangle bounds)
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

        private void OnExternalScrcpyExited(string serial, bool deviceOnline)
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
        }

        internal Dictionary<string, object> SetCompactMode(bool enabled, double screenAspect,
            int screenX, int screenY, int screenWidth, int screenHeight)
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
            RectangleF sourceScreen = NormalizeTransitionFocus(
                new RectangleF(screenX, screenY, screenWidth, screenHeight), ClientSize);
            RectangleF targetScreen;
            if (enabled)
            {
                if (!compactMode) compactRestoreBounds = Bounds;
                compactMode = true;
                if (!Double.IsNaN(screenAspect) && !Double.IsInfinity(screenAspect) && screenAspect > 0.1)
                    compactScreenAspect = Math.Max(0.25, Math.Min(3.0, screenAspect));
                target = CompactWindowBounds();
                if (sourceScreen.Width > 1 && sourceScreen.Height > 1)
                    compactRestoreScreenBounds = sourceScreen;
                targetScreen = FitScreenBounds(target.Size, compactScreenAspect, 52);
            }
            else
            {
                compactMode = false;
                target = NormalizeWindowBounds(compactRestoreBounds);
                targetScreen = compactRestoreScreenBounds;
            }

            MinimumSize = Size.Empty;
            WindowState = FormWindowState.Normal;
            AnimateWindowBounds(target, delegate
            {
                if (!compactMode) MinimumSize = new Size(720, 520);
                ApplyCurrentBackdrop();
                NativeLog.Write("compact animation completed bounds=" + Bounds);
            }, sourceScreen, targetScreen);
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
            RectangleF sourceScreen = NormalizeTransitionFocus(
                new RectangleF(screenX, screenY, screenWidth, screenHeight), ClientSize);
            RectangleF targetScreen = RectangleF.Empty;
            if (enabled)
            {
                separateScreenRestoreBounds = Bounds;
                separateScreenMode = true;
                target = SeparateScreenWindowBounds(separateScreenRestoreBounds);
                targetScreen = ScaleScreenBounds(sourceScreen, ClientSize, target.Size);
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
            if (enabled)
            {
                Bounds = target;
                MinimumSize = new Size(720, 520);
                ApplyCurrentBackdrop();
                HideDeskFlow();
                NativeLog.Write("separate screen enabled without visible resize bounds=" + Bounds);
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "separate_screen", true },
                    { "width", target.Width }, { "height", target.Height }, { "duration", 0 }
                };
            }
            AnimateWindowBounds(target, delegate
            {
                MinimumSize = new Size(720, 520);
                ApplyCurrentBackdrop();
                NativeLog.Write("separate screen animation completed bounds=" + Bounds);
            }, sourceScreen, targetScreen);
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
            AnimateWindowBounds(target, completed, RectangleF.Empty, RectangleF.Empty);
        }

        private void AnimateWindowBounds(Rectangle target, Action completed,
            RectangleF sourceFocus, RectangleF targetFocus)
        {
            StopCompactAnimation();
            Rectangle start = Bounds;
            if (start == target || !Visible || WindowState == FormWindowState.Minimized)
            {
                Bounds = target;
                if (completed != null) completed();
                return;
            }
            Bitmap snapshot = CaptureWindowSnapshot(start);
            if (snapshot == null)
            {
                Bounds = target;
                if (completed != null) completed();
                return;
            }
            windowTransitionForm = new WindowTransitionForm(snapshot, start, TopMost, sourceFocus, targetFocus);
            windowTransitionForm.Show(this);
            windowTransitionForm.BringToFront();
            Opacity = 0;
            Bounds = target;
            Stopwatch clock = Stopwatch.StartNew();
            compactAnimationTimer = new System.Windows.Forms.Timer();
            compactAnimationTimer.Interval = 16;
            compactAnimationTimer.Tick += delegate
            {
                double progress = Math.Min(1.0, clock.Elapsed.TotalMilliseconds / CompactAnimationDurationMs);
                double eased = 1.0 - Math.Pow(1.0 - progress, 3.0);
                int left = start.Left + (int)Math.Round((target.Left - start.Left) * eased);
                int top = start.Top + (int)Math.Round((target.Top - start.Top) * eased);
                int width = start.Width + (int)Math.Round((target.Width - start.Width) * eased);
                int height = start.Height + (int)Math.Round((target.Height - start.Height) * eased);
                Rectangle next = new Rectangle(left, top, Math.Max(1, width), Math.Max(1, height));
                if (windowTransitionForm != null && next != windowTransitionForm.Bounds)
                    windowTransitionForm.Bounds = next;
                if (windowTransitionForm != null) windowTransitionForm.SetProgress(progress);
                if (progress < 1.0) return;
                Bounds = target;
                StopCompactAnimation();
                if (completed != null) completed();
            };
            compactAnimationTimer.Start();
        }

        private void StopCompactAnimation()
        {
            if (compactAnimationTimer != null)
            {
                compactAnimationTimer.Stop();
                compactAnimationTimer.Dispose();
                compactAnimationTimer = null;
            }
            if (windowTransitionForm != null)
            {
                WindowTransitionForm transition = windowTransitionForm;
                windowTransitionForm = null;
                Opacity = 1.0;
                Invalidate(true);
                transition.Close();
                transition.Dispose();
            }
        }

        private static Bitmap CaptureWindowSnapshot(Rectangle bounds)
        {
            if (bounds.Width <= 0 || bounds.Height <= 0) return null;
            try
            {
                Bitmap image = new Bitmap(bounds.Width, bounds.Height,
                    System.Drawing.Imaging.PixelFormat.Format32bppArgb);
                using (Graphics graphics = Graphics.FromImage(image))
                    graphics.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size, CopyPixelOperation.SourceCopy);
                return image;
            }
            catch (Exception exception)
            {
                NativeLog.Write("window transition snapshot failed: " + exception.Message);
                return null;
            }
        }

        private static RectangleF NormalizeTransitionFocus(RectangleF value, Size clientSize)
        {
            if (value.Width <= 1 || value.Height <= 1 || clientSize.Width <= 1 || clientSize.Height <= 1)
                return RectangleF.Empty;
            RectangleF client = new RectangleF(0, 0, clientSize.Width, clientSize.Height);
            RectangleF clipped = RectangleF.Intersect(client, value);
            return clipped.Width > 1 && clipped.Height > 1 ? clipped : RectangleF.Empty;
        }

        private static RectangleF FitScreenBounds(Size windowSize, double aspect, int topInset)
        {
            float availableWidth = Math.Max(1, windowSize.Width);
            float availableHeight = Math.Max(1, windowSize.Height - topInset);
            double safeAspect = Math.Max(0.1, Math.Min(10.0, aspect));
            float width = availableWidth;
            float height = (float)(width / safeAspect);
            if (height > availableHeight)
            {
                height = availableHeight;
                width = (float)(height * safeAspect);
            }
            return new RectangleF((availableWidth - width) / 2f,
                topInset + (availableHeight - height) / 2f, width, height);
        }

        private static RectangleF ScaleScreenBounds(RectangleF source, Size sourceSize, Size targetSize)
        {
            if (source.Width <= 1 || source.Height <= 1 || sourceSize.Width <= 1 || sourceSize.Height <= 1)
                return RectangleF.Empty;
            float scale = Math.Min((float)targetSize.Width / sourceSize.Width,
                (float)targetSize.Height / sourceSize.Height);
            float centerX = (source.X + source.Width / 2f) * targetSize.Width / sourceSize.Width;
            float centerY = (source.Y + source.Height / 2f) * targetSize.Height / sourceSize.Height;
            float width = source.Width * scale;
            float height = source.Height * scale;
            return new RectangleF(centerX - width / 2f, centerY - height / 2f, width, height);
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

        private void SetWindowMovePerformanceMode(bool moving)
        {
            if (!ready || browser == null || browser.CoreWebView2 == null) return;
            Execute("(function(){var root=document.documentElement; if(root) root.classList.toggle('native-window-moving'," +
                (moving ? "true" : "false") + ");})();");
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
            deviceMeshDisposeTimer.Stop();
            windowMoveVisualTimer.Stop();
            windowMoveVisualTimer.Dispose();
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
            DisposeDeviceMeshBrowser();
            foreach (WebViewDialogForm dialog in webViewDialogs.Values.ToArray())
            {
                try { dialog.CloseFromHost(); } catch { }
            }
            webViewDialogs.Clear();
            webViewDialogContexts.Clear();
            webViewDialogParents.Clear();
            webViewDialogResultSent.Clear();
            separateModeFloatingWindow.DisableMode();
            separateModeFloatingWindow.Dispose();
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

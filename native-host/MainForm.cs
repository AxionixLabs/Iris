using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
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
        private const int DwmRound = 2;
        private const int DwmBackdropNone = 1;
        private const int DwmBackdropTransient = 3;

        private const string BridgeScript = @"(function(){
if(window.pywebview&&window.pywebview.__deskflowNative)return;
var pending={},sequence=0;
function invoke(method,args){return new Promise(function(resolve,reject){var id=String(++sequence);pending[id]={resolve:resolve,reject:reject};window.chrome.webview.postMessage({kind:'rpc',id:id,method:method,args:args});});}
var api=new Proxy({}, {get:function(target,method){if(method==='then')return undefined;return function(){return invoke(String(method),Array.prototype.slice.call(arguments));};}});
window.pywebview={api:api,__deskflowNative:true};
window.chrome.webview.addEventListener('message',function(event){var message=event.data||{};if(message.kind!=='rpc-result')return;var task=pending[String(message.id)];if(!task)return;delete pending[String(message.id)];if(message.ok)task.resolve(message.result);else task.reject(new Error(message.error||'Native API error'));});
function markNative(){if(document.documentElement)document.documentElement.classList.add('native-host');}
markNative();document.addEventListener('DOMContentLoaded',markNative,{once:true});
document.addEventListener('pointerdown',function(event){var region=event.target&&event.target.closest?event.target.closest('.pywebview-drag-region'):null;if(!region||event.target.closest('button,input,select,textarea,a,[role=button]'))return;window.chrome.webview.postMessage('window:drag');});
setTimeout(function(){window.dispatchEvent(new Event('pywebviewready'));},0);
})();";

        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly WebView2 browser;
        private readonly ScreenMirrorHostForm screenMirrorHost;
        private readonly Label screenMirrorStatus;
        private readonly ConfigStore config;
        private readonly ClipboardService clipboard;
        private readonly ScreenshotService screenshot;
        private readonly LauncherService launcher;
        private readonly AndroidDeviceService devices;
        private readonly ApiRouter router;
        private readonly System.Windows.Forms.Timer clipboardTimer;
        private readonly bool showOnReady;
        private readonly bool selfTest;
        private NotifyIcon trayIcon;
        private bool ready;
        private bool quitting;
        private bool screenshotActive;
        private bool suspendAutoHide;
        private bool autoHideOnDeactivate;
        private Dictionary<string, object> pendingScreenshot;
        private DateTime focusGraceUntil = DateTime.MinValue;
        private Rectangle screenMirrorBounds = Rectangle.Empty;
        private bool screenMirrorSlotVisible;
        private bool screenMirrorReady;
        private string activeView = "settings";
        private bool restoreMainAfterTransient;

        internal MainForm(bool showAfterLoad, bool runSelfTest)
        {
            showOnReady = showAfterLoad;
            selfTest = runSelfTest;
            string root = AppDomain.CurrentDomain.BaseDirectory;
            config = new ConfigStore(Path.Combine(root, "config.json"));
            MigrateMainWindowSize();
            clipboard = new ClipboardService(config);
            screenshot = new ScreenshotService(config);
            launcher = new LauncherService();
            devices = new AndroidDeviceService();
            router = new ApiRouter(this, config, clipboard, screenshot, launcher, devices);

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

            screenMirrorHost = new ScreenMirrorHostForm();
            screenMirrorHost.FormBorderStyle = FormBorderStyle.None;
            screenMirrorHost.StartPosition = FormStartPosition.Manual;
            screenMirrorHost.ShowInTaskbar = false;
            screenMirrorHost.TransparencyKey = Color.FromArgb(1, 2, 3);
            screenMirrorHost.BackColor = screenMirrorHost.TransparencyKey;
            screenMirrorHost.Visible = false;
            screenMirrorHost.TabStop = false;
            screenMirrorStatus = new Label();
            screenMirrorStatus.AutoSize = false;
            screenMirrorStatus.Size = new Size(50, 20);
            screenMirrorStatus.Text = "● 在线";
            screenMirrorStatus.TextAlign = ContentAlignment.MiddleCenter;
            screenMirrorStatus.Font = new Font("Microsoft YaHei UI", 7.5f, FontStyle.Bold, GraphicsUnit.Point);
            ApplyScreenMirrorStatusTheme(false);
            using (GraphicsPath statusPath = new GraphicsPath())
            {
                int diameter = 10;
                Rectangle bounds = new Rectangle(0, 0, screenMirrorStatus.Width - 1, screenMirrorStatus.Height - 1);
                statusPath.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
                statusPath.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
                statusPath.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
                statusPath.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
                statusPath.CloseFigure();
                screenMirrorStatus.Region = new Region(statusPath);
            }
            screenMirrorStatus.Visible = false;
            screenMirrorHost.Controls.Add(screenMirrorStatus);
            AddOwnedForm(screenMirrorHost);

            clipboardTimer = new System.Windows.Forms.Timer();
            clipboardTimer.Interval = 650;
            clipboardTimer.Tick += delegate { if (!screenshotActive) clipboard.Poll(); };

            Shown += async delegate { await InitializeWebViewAsync(); };
            Deactivate += OnWindowDeactivated;
            LocationChanged += delegate { PositionScreenMirrorHost(); };
            FormClosing += OnFormClosing;
            SystemEvents.PowerModeChanged += OnPowerModeChanged;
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
            }
            else if (message.Msg == WmPowerBroadcast && message.WParam.ToInt32() == PowerResumeAutomatic)
            {
                ScheduleHotkeyRecovery();
            }
            base.WndProc(ref message);
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                NativeLog.Write("initializing WebView2");
                string userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeskFlow", "WebView2Native");
                Directory.CreateDirectory(userData);
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, userData);
                await browser.EnsureCoreWebView2Async(environment);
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
                Execute("(function(){var attempts=0;function run(){var reactReady=!!document.querySelector('.app-shell')&&typeof window.focusSearch==='function';if(!reactReady&&attempts++<60){setTimeout(run,50);return;}if(!reactReady){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:'React application did not mount'});return;}var devices=window.pywebview.api.get_android_devices();var logApps=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?window.pywebview.api.get_android_log_apps(list[0].serial):{ok:true,apps:[]};});var logRecords=devices.then(function(result){var list=result&&Array.isArray(result.devices)?result.devices:[];return list.length?window.pywebview.api.get_android_log_records(list[0].serial):{ok:true,records:[]};});Promise.all([window.pywebview.api.get_config(),window.pywebview.api.get_clipboard_history(''),window.pywebview.api.get_screenshot_history(),window.pywebview.api.search_items(''),window.pywebview.api.get_device_tool_state(),logApps,window.pywebview.api.get_zentao_config(),window.pywebview.api.get_zentao_catalog(),logRecords]).then(function(v){window.chrome.webview.postMessage({kind:'self-test',ok:true,result:{react:true,config:!!v[0],clipboard:Array.isArray(v[1]),screenshots:Array.isArray(v[2]),launcher:Array.isArray(v[3]),deviceTools:!!v[4],logApps:!!v[5]&&Array.isArray(v[5].apps),zentaoConfig:!!v[6]&&typeof v[6].address==='string',zentaoCatalog:!!v[7]&&Array.isArray(v[7].products),logRecords:!!v[8]&&Array.isArray(v[8].records)}});}).catch(function(e){window.chrome.webview.postMessage({kind:'self-test',ok:false,error:String(e)});});}run();})();");
            }
            else if (showOnReady) ShowMainWindow();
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
                string previousView = activeView;
                activeView = JsonUtil.StringValue(Get(request, "view"), "settings");
                if (!string.Equals(activeView, "device", StringComparison.Ordinal))
                {
                    HideScreenMirrorSlot();
                    if (string.Equals(previousView, "device", StringComparison.Ordinal))
                    {
                        StopAndroidScreenMirror("");
                    }
                }
                return;
            }
            if (kind == "device-screen-bounds")
            {
                UpdateScreenMirrorBounds(request);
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
                    String.Equals(method, "check_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "reconnect_zentao_session", StringComparison.Ordinal) ||
                    String.Equals(method, "sync_zentao_catalog", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "delete_android_log_records", StringComparison.Ordinal) ||
                    String.Equals(method, "prepare_android_log_record_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_monitor_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "submit_android_log_record_analysis", StringComparison.Ordinal) ||
                    String.Equals(method, "get_android_monitor_analysis", StringComparison.Ordinal) ||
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
            restoreMainAfterTransient = false;
            NativeLog.Write("show main window");
            autoHideOnDeactivate = false;
            WindowState = FormWindowState.Normal;
            StopAndroidScreenMirror("");
            PositionMainWindow();
            ShowView("window.focusSearch&&window.focusSearch()", true, false);
        }

        private void RestoreMainWindow(bool activate)
        {
            if (!ready || screenshotActive) return;
            NativeLog.Write("restore main window activate=" + activate);
            autoHideOnDeactivate = false;
            WindowState = FormWindowState.Normal;
            PositionMainWindow();
            ShowView("window.restoreMain&&window.restoreMain()", activate, false);
        }

        internal void ShowClipboardWindow()
        {
            if (!ready || screenshotActive) return;
            restoreMainAfterTransient = Visible &&
                (string.Equals(activeView, "settings", StringComparison.Ordinal) ||
                 string.Equals(activeView, "device", StringComparison.Ordinal));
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
            restoreMainAfterTransient = restoreMainAfterTransient || (Visible &&
                (string.Equals(activeView, "settings", StringComparison.Ordinal) ||
                 string.Equals(activeView, "device", StringComparison.Ordinal)));
            try
            {
                NativeLog.Write("capture screenshot");
                StopAndroidScreenMirror("");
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
                bool restore = restoreMainAfterTransient;
                restoreMainAfterTransient = false;
                if (restore) RestoreMainWindow(true);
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
            bool restore = restoreMainAfterTransient;
            restoreMainAfterTransient = false;
            Opacity = 1.0;
            Hide();
            Application.DoEvents();
            screenshotActive = false;
            pendingScreenshot = null;
            PositionMainWindow();
            ApplyCurrentBackdrop();
            Opacity = 1.0;
            if (restore) RestoreMainWindow(true);
            return new Dictionary<string, object> { { "ok", true } };
        }

        internal void HideDeskFlow()
        {
            if (screenshotActive) return;
            restoreMainAfterTransient = false;
            StopAndroidScreenMirror("");
            Hide();
        }

        internal void MinimizeDeskFlow()
        {
            if (screenshotActive || !Visible) return;
            autoHideOnDeactivate = false;
            TopMost = false;
            WindowState = FormWindowState.Minimized;
        }

        internal Dictionary<string, object> StartAndroidScreenMirror(string serial, double width, double height,
            double viewportWidth, double viewportHeight, double sourceWidth, double sourceHeight)
        {
            screenMirrorReady = false;
            screenMirrorStatus.Visible = false;
            screenMirrorHost.Visible = false;
            if (width > 1 && height > 1 && viewportWidth > 0 && viewportHeight > 0)
            {
                int targetWidth = Math.Max(1, (int)Math.Round(width * browser.ClientSize.Width / viewportWidth));
                int targetHeight = Math.Max(1, (int)Math.Round(height * browser.ClientSize.Height / viewportHeight));
                if (sourceWidth > 0 && sourceHeight > 0)
                {
                    double fitScale = Math.Min(targetWidth / sourceWidth, targetHeight / sourceHeight);
                    targetWidth = Math.Max(1, (int)Math.Round(sourceWidth * fitScale));
                    targetHeight = Math.Max(1, (int)Math.Round(sourceHeight * fitScale));
                }
                devices.ResizeMirror(targetWidth, targetHeight);
            }
            return devices.StartMirror(serial, screenMirrorHost.Handle, delegate(bool available)
            {
                if (IsDisposed || Disposing) return;
                try
                {
                    BeginInvoke((Action)delegate
                    {
                        Dictionary<string, object> state = devices.GetMirrorState(serial);
                        object readyValue;
                        screenMirrorReady = available && state.TryGetValue("ready", out readyValue) &&
                            JsonUtil.BoolValue(readyValue, false);
                        ApplyScreenMirrorVisibility();
                        if (screenMirrorReady && Visible)
                        {
                            focusGraceUntil = DateTime.UtcNow.AddMilliseconds(700);
                            TopMost = false;
                            Activate();
                            BringToFront();
                            NativeMethods.SetForegroundWindow(Handle);
                        }
                    });
                }
                catch { }
            });
        }

        internal Dictionary<string, object> GetAndroidScreenMirrorState(string serial)
        {
            Dictionary<string, object> state = devices.GetMirrorState(serial);
            object readyValue;
            bool available = state.TryGetValue("ready", out readyValue) && JsonUtil.BoolValue(readyValue, false);
            if (screenMirrorReady != available)
            {
                screenMirrorReady = available;
            }
            ApplyScreenMirrorVisibility();
            return state;
        }

        internal Dictionary<string, object> StopAndroidScreenMirror(string serial)
        {
            screenMirrorReady = false;
            screenMirrorStatus.Visible = false;
            screenMirrorHost.Visible = false;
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
            double opacity = Math.Round(Math.Max(0.6, Math.Min(1.0, JsonUtil.DoubleValue(value, 0.92))), 2);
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

        internal void ReloadHotkeys()
        {
            if (!IsHandleCreated) return;
            foreach (int id in new[] { HotkeyMain, HotkeyScreenshot, HotkeyClipboard })
                NativeMethods.UnregisterHotKey(Handle, id);
            RegisterHotkey(HotkeyMain, JsonUtil.StringValue(ConfigValue("hotkey"), "ctrl+shift+space"));
            RegisterHotkey(HotkeyScreenshot, JsonUtil.StringValue(ConfigValue("screenshot_hotkey"), "ctrl+`"));
            RegisterHotkey(HotkeyClipboard, JsonUtil.StringValue(ConfigValue("clipboard_hotkey"), "ctrl+shift+v"));
        }

        private void RegisterHotkey(int id, string expression)
        {
            uint modifiers;
            uint key;
            if (!TryParseHotkey(expression, out modifiers, out key))
            {
                NativeLog.Write("hotkey parse failed: " + expression);
                return;
            }
            bool registered = NativeMethods.RegisterHotKey(Handle, id, modifiers | NativeMethods.MOD_NOREPEAT, key);
            NativeLog.Write("hotkey " + id + " " + expression + " registered=" + registered);
        }

        private static bool TryParseHotkey(string expression, out uint modifiers, out uint key)
        {
            modifiers = 0;
            key = 0;
            foreach (string raw in (expression ?? "").ToLowerInvariant().Split('+'))
            {
                string part = raw.Trim();
                if (part == "ctrl" || part == "control") modifiers |= NativeMethods.MOD_CONTROL;
                else if (part == "shift") modifiers |= NativeMethods.MOD_SHIFT;
                else if (part == "alt") modifiers |= NativeMethods.MOD_ALT;
                else if (part == "win" || part == "meta") modifiers |= NativeMethods.MOD_WIN;
                else if (part == "`" || part == "grave" || part == "backquote") key = (uint)Keys.Oem3;
                else if (part == "space") key = (uint)Keys.Space;
                else if (part.Length == 1 && Char.IsLetterOrDigit(part[0])) key = (uint)Char.ToUpperInvariant(part[0]);
                else
                {
                    Keys parsed;
                    if (Enum.TryParse<Keys>(part, true, out parsed)) key = (uint)parsed;
                }
            }
            return key != 0;
        }

        internal void ApplyCurrentBackdrop()
        {
            if (!IsHandleCreated || screenshotActive) return;
            bool light = JsonUtil.StringValue(ConfigValue("theme"), "dark") == "light";
            ApplyScreenMirrorStatusTheme(light);
            BackColor = light ? Color.FromArgb(242, 245, 249) : Color.FromArgb(20, 23, 34);
            int dark = light ? 0 : 1;
            int corner = DwmRound;
            int backdrop = DwmBackdropTransient;
            NativeMethods.DwmSetWindowAttribute(Handle, DwmDarkMode, ref dark, sizeof(int));
            NativeMethods.DwmSetWindowAttribute(Handle, DwmCornerPreference, ref corner, sizeof(int));
            NativeMethods.DwmSetWindowAttribute(Handle, DwmSystemBackdrop, ref backdrop, sizeof(int));
            SetAccent(NativeMethods.AccentState.Acrylic, light ? 0x99F4F2EFu : 0x99241F1Bu);
        }

        private void ApplyScreenMirrorStatusTheme(bool light)
        {
            screenMirrorStatus.ForeColor = light
                ? Color.FromArgb(43, 126, 91)
                : Color.FromArgb(126, 225, 175);
            screenMirrorStatus.BackColor = light
                ? Color.FromArgb(226, 243, 235)
                : Color.FromArgb(27, 55, 45);
        }

        private void ApplyScreenshotBackdrop()
        {
            BackColor = Color.Black;
            int backdrop = DwmBackdropNone;
            NativeMethods.DwmSetWindowAttribute(Handle, DwmSystemBackdrop, ref backdrop, sizeof(int));
            SetAccent(NativeMethods.AccentState.Disabled, 0);
        }

        private void SetAccent(NativeMethods.AccentState state, uint tint)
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
                NativeMethods.SetWindowCompositionAttribute(Handle, ref data);
            }
            finally { Marshal.FreeHGlobal(pointer); }
        }

        private void PositionMainWindow()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            MinimumSize = new Size(720, 520);
            int width = Math.Min(area.Width, Math.Max(720,
                JsonUtil.IntValue(ConfigValue("window_width"), DefaultMainWindowWidth)));
            int height = Math.Min(area.Height, Math.Max(520,
                JsonUtil.IntValue(ConfigValue("window_height"), DefaultMainWindowHeight)));
            Bounds = new Rectangle(area.Left + (area.Width - width) / 2, area.Top + (area.Height - height) / 2, width, height);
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

        private void UpdateScreenMirrorBounds(Dictionary<string, object> request)
        {
            screenMirrorSlotVisible = string.Equals(activeView, "device", StringComparison.Ordinal) &&
                JsonUtil.BoolValue(Get(request, "visible"), false);
            double viewportWidth = JsonUtil.DoubleValue(Get(request, "viewport_width"), 0);
            double viewportHeight = JsonUtil.DoubleValue(Get(request, "viewport_height"), 0);
            double width = JsonUtil.DoubleValue(Get(request, "width"), 0);
            double height = JsonUtil.DoubleValue(Get(request, "height"), 0);
            double sourceWidth = JsonUtil.DoubleValue(Get(request, "screen_width"), 0);
            double sourceHeight = JsonUtil.DoubleValue(Get(request, "screen_height"), 0);
            if (!screenMirrorSlotVisible || viewportWidth <= 0 || viewportHeight <= 0 || width <= 1 || height <= 1)
            {
                HideScreenMirrorSlot();
                return;
            }

            double scaleX = browser.ClientSize.Width / viewportWidth;
            double scaleY = browser.ClientSize.Height / viewportHeight;
            int x = browser.Left + (int)Math.Round(JsonUtil.DoubleValue(Get(request, "x"), 0) * scaleX);
            int y = browser.Top + (int)Math.Round(JsonUtil.DoubleValue(Get(request, "y"), 0) * scaleY);
            int scaledWidth = Math.Max(1, (int)Math.Round(width * scaleX));
            int scaledHeight = Math.Max(1, (int)Math.Round(height * scaleY));
            if (sourceWidth > 0 && sourceHeight > 0)
            {
                double fitScale = Math.Min(scaledWidth / sourceWidth, scaledHeight / sourceHeight);
                int fittedWidth = Math.Max(1, (int)Math.Round(sourceWidth * fitScale));
                int fittedHeight = Math.Max(1, (int)Math.Round(sourceHeight * fitScale));
                x += (scaledWidth - fittedWidth) / 2;
                y += (scaledHeight - fittedHeight) / 2;
                scaledWidth = fittedWidth;
                scaledHeight = fittedHeight;
            }
            Rectangle nextBounds = new Rectangle(x, y, scaledWidth, scaledHeight);
            if (screenMirrorHost.Visible && screenMirrorBounds != nextBounds)
            {
                screenMirrorStatus.Visible = false;
                screenMirrorHost.Visible = false;
                browser.Invalidate();
            }
            screenMirrorBounds = nextBounds;
            PositionScreenMirrorHost();
            devices.ResizeMirror(screenMirrorHost.ClientSize.Width, screenMirrorHost.ClientSize.Height);
            ApplyScreenMirrorVisibility();
        }

        private void HideScreenMirrorSlot()
        {
            Rectangle previousBounds = screenMirrorBounds;
            screenMirrorSlotVisible = false;
            screenMirrorBounds = Rectangle.Empty;
            screenMirrorStatus.Visible = false;
            screenMirrorHost.Visible = false;
            browser.BringToFront();
            if (!previousBounds.IsEmpty)
            {
                browser.Invalidate(true);
                browser.Update();
            }
        }

        private void PositionScreenMirrorHost()
        {
            if (screenMirrorBounds.IsEmpty || !IsHandleCreated) return;
            Point location = PointToScreen(screenMirrorBounds.Location);
            screenMirrorHost.Bounds = new Rectangle(location, screenMirrorBounds.Size);
        }

        private void ApplyScreenMirrorVisibility()
        {
            bool show = string.Equals(activeView, "device", StringComparison.Ordinal) &&
                screenMirrorReady && screenMirrorSlotVisible && !screenMirrorBounds.IsEmpty &&
                Visible && !screenshotActive;
            if (!show)
            {
                screenMirrorStatus.Visible = false;
                screenMirrorHost.Visible = false;
                return;
            }
            PositionScreenMirrorHost();
            screenMirrorStatus.Visible = true;
            screenMirrorHost.Visible = true;
            screenMirrorHost.BringToFront();
            devices.ResizeMirror(screenMirrorHost.ClientSize.Width, screenMirrorHost.ClientSize.Height);
            screenMirrorStatus.Location = new Point(Math.Max(0, screenMirrorHost.ClientSize.Width - screenMirrorStatus.Width - 5), 5);
            screenMirrorStatus.BringToFront();
            NativeMethods.SetWindowPos(screenMirrorStatus.Handle, IntPtr.Zero, 0, 0, 0, 0,
                NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE);
        }

        private bool HasDeskFlowFocus()
        {
            if (ContainsFocus) return true;
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            return foreground == Handle || (foreground != IntPtr.Zero &&
                (NativeMethods.IsChild(Handle, foreground) || foreground == screenMirrorHost.Handle ||
                 NativeMethods.IsChild(screenMirrorHost.Handle, foreground) || devices.OwnsMirrorWindow(foreground)));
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
                    bool restore = restoreMainAfterTransient &&
                        string.Equals(activeView, "clipboard", StringComparison.Ordinal);
                    restoreMainAfterTransient = false;
                    if (restore) RestoreMainWindow(false);
                    else Hide();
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
            trayIcon.DoubleClick += delegate { ShowMainWindow(); };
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
            clipboardTimer.Stop();
            devices.Dispose();
            foreach (int id in new[] { HotkeyMain, HotkeyScreenshot, HotkeyClipboard })
                NativeMethods.UnregisterHotKey(Handle, id);
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            if (trayIcon != null)
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }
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

    internal sealed class ScreenMirrorHostForm : Form
    {
        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams parameters = base.CreateParams;
                parameters.ExStyle |= 0x08000000;
                return parameters;
            }
        }
    }
}

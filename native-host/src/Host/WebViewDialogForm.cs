using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DeskFlow.Native
{
    internal sealed class WebViewDialogForm : Form
    {
        private readonly MainForm owner;
        private readonly CoreWebView2Environment environment;
        private readonly string frontendDirectory;
        private readonly string bridgeScript;
        private readonly WebView2 browser;
        private readonly ScreenshotPreviewControl screenshotPreview;
        private bool screenshotSelectionPending;
        private readonly WindowsAcrylicBackdrop backdrop = new WindowsAcrylicBackdrop();
        private bool nativeBackdropActive;
        private bool initialized;
        private bool closing;
        private bool navigationCompleted;
        private bool contentReady;
        private bool backgroundWork;
        private Task initializationTask;
        private bool screenshotPageReady;
        private bool screenshotRequested;
        private string screenshotRequestId = "";

        internal WebViewDialogForm(MainForm ownerForm, CoreWebView2Environment webViewEnvironment,
            string frontendRoot, string script, string id, string type)
        {
            if (ownerForm == null) throw new ArgumentNullException("ownerForm");
            if (webViewEnvironment == null) throw new ArgumentNullException("webViewEnvironment");
            if (frontendRoot == null) throw new ArgumentNullException("frontendRoot");
            owner = ownerForm;
            environment = webViewEnvironment;
            frontendDirectory = frontendRoot;
            bridgeScript = script ?? "";
            DialogId = id ?? "";
            DialogType = type ?? "";

            Text = WindowTitleFor(DialogType);
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = (String.Equals(DialogType, "clipboard", StringComparison.Ordinal) ||
                String.Equals(DialogType, "screenshot", StringComparison.Ordinal))
                ? FormStartPosition.Manual : FormStartPosition.CenterScreen;
            // Workflow windows share the main process's Windows application
            // identity, so Explorer groups their previews under DeskFlow.
            // Keep them unowned for independent focus and minimize behavior.
            ShowInTaskbar = IsWorkflowWindow;
            if (IsWorkflowWindow) Icon = owner.Icon;
            TopMost = IsClipboardWindow;
            KeyPreview = true;
            BackColor = Color.FromArgb(16, 19, 30);
            MinimumSize = MinimumSizeFor(type);
            if (IsClipboardWindow)
                Bounds = owner.GetClipboardWindowBounds();
            else if (IsScreenshotWindow)
                Bounds = owner.GetScreenshotWindowBounds();
            else
                ClientSize = SizeFor(type);
            // Keep the native composition mode stable for every dialog. DWM
            // cloaking hides preparation without switching WS_EX_LAYERED when
            // the first frame is revealed.
            Opacity = 1.0;

            browser = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.Transparent,
            };
            browser.NavigationCompleted += delegate
            {
                if (closing || IsDisposed) return;
                navigationCompleted = true;
                RevealContent();
            };
            Controls.Add(browser);
            if (IsScreenshotWindow)
            {
                screenshotPreview = new ScreenshotPreviewControl();
                screenshotPreview.Cancelled += delegate { owner.CloseScreenshot(true); };
                screenshotPreview.SelectionFinished += RevealContent;
                Controls.Add(screenshotPreview);
            }
            Shown += async delegate { await PreloadAsync(); };
            Deactivate += delegate
            {
                if (!IsClipboardWindow || closing || backgroundWork) return;
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (!closing && !IsDisposed && Form.ActiveForm != this) Hide();
                    }));
                }
                catch { }
            };
            FormClosing += delegate { closing = true; };
            FormClosed += delegate { owner.OnWebViewDialogClosed(this); };
        }

        internal string DialogId { get; private set; }
        internal string DialogType { get; private set; }
        internal string ScreenshotCaptureId { get { return screenshotRequestId; } }
        internal CoreWebView2 CoreWebView { get { return browser.CoreWebView2; } }
        internal bool CanReuse { get { return !closing && !backgroundWork && !IsDisposed; } }
        private bool IsClipboardWindow { get { return String.Equals(DialogType, "clipboard", StringComparison.Ordinal); } }
        private bool IsScreenshotWindow { get { return String.Equals(DialogType, "screenshot", StringComparison.Ordinal); } }
        private bool IsWorkflowWindow { get { return DialogType == "monitor-confirm" || DialogType == "monitor-report" ||
            DialogType == "submission-records" || DialogType == "device-logs" || DialogType == "submission-decision"; } }
        private bool UsesNativeBackdrop { get { return IsWorkflowWindow || IsClipboardWindow; } }

        protected override void OnPaintBackground(PaintEventArgs args)
        {
            if (nativeBackdropActive)
            {
                args.Graphics.Clear(Color.Transparent);
                return;
            }
            base.OnPaintBackground(args);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                if (IsWorkflowWindow)
                    value.Style |= 0x00080000 | 0x00020000; // WS_SYSMENU | WS_MINIMIZEBOX
                if (IsScreenshotWindow && String.IsNullOrEmpty(screenshotRequestId))
                    value.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE during preload
                return value;
            }
        }

        protected override bool ShowWithoutActivation
        {
            get { return IsScreenshotWindow && !contentReady; }
        }

        internal void NotifyContentReady()
        {
            if (closing || IsDisposed || backgroundWork) return;
            if (IsScreenshotWindow) return;
            contentReady = true;
            RevealContent();
        }

        internal Task PreloadAsync()
        {
            if (initializationTask == null)
            {
                // A hidden HWND is enough to initialize WebView2. Do not show
                // or activate the fullscreen surface while warming it up.
                IntPtr handle = Handle;
                initializationTask = InitializeAsync();
            }
            return initializationTask;
        }

        internal void PrepareScreenshot(string requestId, ScreenshotCapture capture)
        {
            if (capture == null) throw new ArgumentNullException("capture");
            screenshotRequestId = requestId;
            screenshotRequested = true;
            contentReady = false;
            screenshotSelectionPending = false;
            SetContentCloaked(true);
            // Remove the previous browser surface from the first native frame.
            // It is restored underneath the painted bitmap after presentation.
            browser.Visible = false;
            screenshotPreview.Attach(capture);
            ShowAndActivate();
            RemoveScreenshotNoActivateStyle();
            screenshotPreview.BringToFront();
            screenshotPreview.Refresh();
            try { NativeMethods.DwmFlush(); } catch { }
            SetContentCloaked(false);
            try { NativeMethods.DwmFlush(); } catch { }
            browser.Visible = true;
            screenshotPreview.BringToFront();
            Activate();
            BringToFront();
            screenshotPreview.Focus();
            owner.OnScreenshotPreviewShown(requestId);
            RequestScreenshotFrame();
        }

        internal void NotifyScreenshotPageReady(object[] dim = null)
        {
            if (!IsScreenshotWindow || closing || IsDisposed) return;
            if (dim != null && dim.Length == 4)
            {
                int[] channels = Array.ConvertAll(dim, value => Math.Max(0, Math.Min(255, Convert.ToInt32(value))));
                screenshotPreview.Dim = Color.FromArgb(channels[3], channels[0], channels[1], channels[2]);
                screenshotPreview.Invalidate();
            }
            screenshotPageReady = true;
            NativeLog.Write("screenshot renderer preloaded");
            RequestScreenshotFrame();
        }

        private void RequestScreenshotFrame()
        {
            if (!screenshotPageReady || !screenshotRequested || closing || IsDisposed) return;
            screenshotRequested = false;
            ExecuteScript("window.openScreenshot&&window.openScreenshot();");
        }

        internal void NotifyScreenshotFrameReady(string requestId)
        {
            if (!IsScreenshotWindow || closing || IsDisposed || !Visible ||
                String.IsNullOrEmpty(screenshotRequestId) || screenshotRequestId != requestId) return;
            contentReady = true;
            RevealContent();
        }

        internal void NotifyScreenshotPreviewSelectionReady(string requestId)
        {
            if (!screenshotSelectionPending || requestId != screenshotRequestId || !Visible || closing) return;
            screenshotSelectionPending = false;
            screenshotPreview.Detach();
            RevealContent();
        }

        private void RevealContent()
        {
            if (!navigationCompleted || !contentReady || closing || backgroundWork || IsDisposed) return;
            if (IsScreenshotWindow && !Visible) return;
            if (IsScreenshotWindow)
            {
                if (screenshotPreview.Visible)
                {
                    if (screenshotPreview.Dragging || screenshotSelectionPending) return;
                    Rectangle selection = screenshotPreview.Selection;
                    if (!selection.IsEmpty)
                    {
                        screenshotSelectionPending = true;
                        screenshotPreview.Enabled = false;
                        ExecuteScript("window.applyScreenshotStartupSelection&&window.applyScreenshotStartupSelection('" +
                            screenshotRequestId + "',{x:" + selection.X + ",y:" + selection.Y +
                            ",w:" + selection.Width + ",h:" + selection.Height + "});");
                        return;
                    }
                }
                // Finish composition-affecting style changes while cloaked.
                // Calling ShowAndActivate here reapplies native chrome after
                // revealing the frame and can flash the fullscreen surface.
                RemoveScreenshotNoActivateStyle();
                try { NativeMethods.DwmFlush(); } catch { }
                SetContentCloaked(false);
                screenshotPreview.Detach();
                Activate();
                BringToFront();
                browser.Focus();
            }
            else
            {
                bool hadFocus = Form.ActiveForm == this;
                ApplyNativeWindowChrome();
                SetContentCloaked(false);
                // React has mounted the dialog and applied its theme, not just
                // loaded index.html. Respect focus changes made during that work.
                if (hadFocus && Form.ActiveForm == this) browser.Focus();
            }
            NativeLog.Write("WebView dialog content ready type=" + DialogType);
            if (IsScreenshotWindow) owner.OnScreenshotFrameShown(screenshotRequestId);
        }

        internal void HideForBackgroundWork()
        {
            if (closing || IsDisposed) return;
            backgroundWork = true;
            HideSurface();
        }

        internal void HideForUserSwitch()
        {
            if (closing || IsDisposed) return;
            Hide();
            if (IsScreenshotWindow)
            {
                SetContentCloaked(true);
                contentReady = false;
                screenshotRequested = false;
                screenshotRequestId = "";
                screenshotSelectionPending = false;
                screenshotPreview.Detach();
            }
        }

        private void HideSurface()
        {
            // Remove the top-level surface before React clears its contents or
            // WebView2 is disposed. Keep JS alive for the pending upload RPC.
            bool wasVisible = Visible;
            Hide();
            if (screenshotPreview != null) screenshotPreview.Detach();
            browser.Visible = false;
            if (wasVisible) try { NativeMethods.DwmFlush(); } catch { }
        }

        internal void ShowAndActivate()
        {
            if (closing || IsDisposed || backgroundWork) return;
            // Keep workflow windows independent in the normal Z-order. Show()
            // does not clear ownership left by an earlier Show(owner) call.
            Owner = null;
            TopMost = IsClipboardWindow || IsScreenshotWindow;
            if (IsClipboardWindow) Bounds = owner.GetClipboardWindowBounds();
            else if (IsScreenshotWindow) Bounds = owner.GetScreenshotWindowBounds();
            if (!Visible) Show();
            WindowState = FormWindowState.Normal;
            ApplyNativeWindowChrome();
            if (IsScreenshotWindow && !contentReady) return;
            Activate();
            BringToFront();
        }

        private void RemoveScreenshotNoActivateStyle()
        {
            if (!IsScreenshotWindow || !IsHandleCreated) return;
            int style = NativeMethods.GetWindowLong(Handle, NativeMethods.GWL_EXSTYLE);
            if ((style & 0x08000000) == 0) return;
            NativeMethods.SetWindowLong(Handle, NativeMethods.GWL_EXSTYLE, style & ~0x08000000);
        }

        private void SetContentCloaked(bool cloaked)
        {
            if (!IsHandleCreated) return;
            try
            {
                int value = cloaked ? 1 : 0;
                NativeMethods.DwmSetWindowAttribute(
                    Handle, NativeMethods.DWMWA_CLOAK, ref value, sizeof(int));
            }
            catch { }
        }

        internal void BeginNativeDrag()
        {
            if (!IsHandleCreated) return;
            NativeMethods.ReleaseCapture();
            NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN,
                new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
        }

        internal void ExecuteScript(string script)
        {
            if (closing || IsDisposed || browser.CoreWebView2 == null || String.IsNullOrWhiteSpace(script)) return;
            try { browser.ExecuteScriptAsync(script); }
            catch { }
        }

        internal void ResizeForType(string type)
        {
            if (IsDisposed || String.IsNullOrWhiteSpace(type)) return;
            Text = WindowTitleFor(type);
            Point center = new Point(Left + Width / 2, Top + Height / 2);
            Screen screen = Screen.FromControl(this);
            Rectangle area = screen.WorkingArea;
            Size size = SizeFor(type);
            SuspendLayout();
            try
            {
                MinimumSize = MinimumSizeFor(type);
                Bounds = new Rectangle(
                    Math.Max(area.Left, Math.Min(center.X - size.Width / 2, area.Right - size.Width)),
                    Math.Max(area.Top, Math.Min(center.Y - size.Height / 2, area.Bottom - size.Height)), size.Width, size.Height);
                browser.Bounds = ClientRectangle;
            }
            finally { ResumeLayout(true); }
            NativeLog.Write("WebView dialog resized type=" + type + " size=" + Width + "x" + Height);
        }

        internal void CloseFromHost()
        {
            if (closing || IsDisposed) return;
            // Hide immediately so a dialog close never blocks the caller on
            // WebView2 disposal; release the native surface on the next UI
            // turn after the compositor has removed it from view.
            closing = true;
            HideSurface();
            try
            {
                BeginInvoke(new Action(delegate
                {
                    if (!IsDisposed) Close();
                }));
            }
            catch { Close(); }
        }

        internal void ApplyNativeWindowChrome()
        {
            ApplyNativeWindowChromeCore();
        }

        private void ApplyNativeWindowChromeCore()
        {
            if (!IsHandleCreated || closing || IsDisposed) return;
            if (IsScreenshotWindow)
            {
                // This window replaces an already captured desktop. A native
                // show/activation fade would expose intermediate surfaces.
                try
                {
                    int disabled = 1;
                    int result = NativeMethods.DwmSetWindowAttribute(Handle,
                        NativeMethods.DWMWA_TRANSITIONS_FORCEDISABLED, ref disabled, sizeof(int));
                    if (result < 0) NativeLog.Write("screenshot transition control unavailable status=" + result.ToString("X"));
                }
                catch { }
            }
            MainForm.ApplyThemeMode(Handle,owner.ThemeDarkMode);
            if(SystemInformation.HighContrast){nativeBackdropActive=false;backdrop.Disable(Handle);BackColor=SystemColors.Window;browser.DefaultBackgroundColor=BackColor;return;}
            try
            {
                // Prepare the backdrop while the HWND is still cloaked. Its
                // state survives hide/show, CSS theme changes and activation.
                if (UsesNativeBackdrop)
                {
                    if (owner.UsesOpaqueTheme)
                    {
                        nativeBackdropActive = false;
                        backdrop.Disable(Handle);
                        BackColor = owner.ThemeWindowColor;
                        browser.DefaultBackgroundColor = BackColor;
                        MainForm.ApplyOpaqueWindowCorners(Handle, true);
                        return;
                    }
                    BackColor = owner.ThemeWindowColor;
                    nativeBackdropActive = backdrop.Apply(Handle, true, owner.ThemeAcrylicTint, owner.ThemeDarkMode);
                    Color background = nativeBackdropActive ? Color.Transparent : BackColor;
                    if (browser.DefaultBackgroundColor != background) browser.DefaultBackgroundColor = background;
                    return;
                }
                if (WindowsAcrylicBackdrop.WindowsBuild < 22000) return;
                int dark = owner.ThemeDarkMode?1:0;
                int round = IsScreenshotWindow ? 1 : 2;
                NativeMethods.DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
                NativeMethods.DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
            }
            catch { }
        }

        private async Task InitializeAsync()
        {
            if (initialized || closing || IsDisposed) return;
            try
            {
                await browser.EnsureCoreWebView2Async(environment);
                if (closing || IsDisposed) return;
                browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                browser.CoreWebView2.Settings.AreDevToolsEnabled = owner.DialogDevToolsEnabled;
                browser.CoreWebView2.WebMessageReceived += owner.OnDialogWebMessageReceived;
                if (!String.IsNullOrWhiteSpace(bridgeScript))
                    await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
                if (closing || IsDisposed) return;
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow.local", frontendDirectory, CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping("deskflow-themes.local",owner.ThemeCacheDirectory,CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-device.local", owner.DialogDeviceOutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-clipboard.local", owner.DialogClipboardImageDirectory,
                    CoreWebView2HostResourceAccessKind.Allow);
                browser.Source = new Uri("https://deskflow.local/index.html?dialog=" +
                    Uri.EscapeDataString(DialogType) + "&dialogId=" + Uri.EscapeDataString(DialogId));
                initialized = true;
                ApplyNativeWindowChrome();
            }
            catch (Exception exception)
            {
                if (closing || IsDisposed) return;
                owner.HandleWebViewDialogFailure(this, exception);
            }
        }

        protected override void OnHandleCreated(EventArgs eventArgs)
        {
            backdrop.Reset();
            base.OnHandleCreated(eventArgs);
            SetContentCloaked(!contentReady);
            ApplyNativeWindowChrome();
        }

        protected override void OnHandleDestroyed(EventArgs eventArgs)
        {
            backdrop.Reset();
            nativeBackdropActive = false;
            base.OnHandleDestroyed(eventArgs);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && browser != null)
            {
                try
                {
                    if (browser.CoreWebView2 != null)
                        browser.CoreWebView2.WebMessageReceived -= owner.OnDialogWebMessageReceived;
                }
                catch { }
                try { browser.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }

        private static string WindowTitleFor(string type)
        {
            if (type == "monitor-confirm") return "DeskFlow - 是否发现 Bug";
            if (type == "monitor-report") return "DeskFlow - 一键提单";
            if (type == "submission-records") return "DeskFlow - 提单记录";
            if (type == "device-logs") return "DeskFlow - 日志记录";
            if (type == "submission-decision") return "DeskFlow - 禅道回显";
            return "DeskFlow";
        }

        private static Size SizeFor(string type)
        {
            if (type == "submission-records" || type == "device-logs") return new Size(630, 544);
            if (type == "submission-decision") return new Size(760, 720);
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(520, 168);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(1180, 900);
            if (String.Equals(type, "monitor-frame-editor", StringComparison.Ordinal))
                return new Size(1120, 820);
            return new Size(760, 560);
        }

        private static Size MinimumSizeFor(string type)
        {
            if (type == "submission-records" || type == "device-logs") return new Size(620, 420);
            if (type == "submission-decision") return new Size(620, 500);
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(420, 147);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(760, 620);
            if (String.Equals(type, "monitor-frame-editor", StringComparison.Ordinal))
                return new Size(760, 560);
            return new Size(520, 360);
        }
    }
}

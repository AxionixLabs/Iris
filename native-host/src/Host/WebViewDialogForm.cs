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
        private bool initialized;
        private bool closing;
        private bool navigationCompleted;
        private bool contentReady;
        private bool backgroundWork;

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

            Text = "DeskFlow";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ShowInTaskbar = false;
            TopMost = false;
            KeyPreview = true;
            BackColor = Color.FromArgb(16, 19, 30);
            MinimumSize = MinimumSizeFor(type);
            ClientSize = SizeFor(type);
            // Do not expose the uninitialized WebView2 surface as a black flash.
            // The form becomes visible after the first navigation completes.
            Opacity = 0.0;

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
            Shown += async delegate { await InitializeAsync(); };
            FormClosing += delegate { closing = true; };
            FormClosed += delegate { owner.OnWebViewDialogClosed(this); };
        }

        internal string DialogId { get; private set; }
        internal string DialogType { get; private set; }
        internal CoreWebView2 CoreWebView { get { return browser.CoreWebView2; } }

        internal void NotifyContentReady()
        {
            if (closing || IsDisposed || backgroundWork) return;
            contentReady = true;
            RevealContent();
        }

        private void RevealContent()
        {
            if (!navigationCompleted || !contentReady || closing || backgroundWork || IsDisposed) return;
            bool hadFocus = Form.ActiveForm == this;
            Opacity = 1.0;
            // React has mounted the dialog and applied its theme, not just
            // loaded index.html. Respect focus changes made during that work.
            if (hadFocus && Form.ActiveForm == this) browser.Focus();
            NativeLog.Write("WebView dialog content ready type=" + DialogType);
        }

        internal void HideForBackgroundWork()
        {
            if (closing || IsDisposed) return;
            backgroundWork = true;
            HideSurface();
        }

        private void HideSurface()
        {
            // Remove the top-level surface before React clears its contents or
            // WebView2 is disposed. Keep JS alive for the pending upload RPC.
            bool wasVisible = Visible;
            Hide();
            browser.Visible = false;
            if (wasVisible) try { NativeMethods.DwmFlush(); } catch { }
        }

        internal void ShowAndActivate()
        {
            if (closing || IsDisposed || backgroundWork) return;
            // Keep workflow windows independent in the normal Z-order. Show()
            // does not clear ownership left by an earlier Show(owner) call.
            Owner = null;
            TopMost = false;
            if (!Visible) Show();
            WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
        }

        internal void BeginNativeDrag()
        {
            if (!IsHandleCreated) return;
            NativeMethods.ReleaseCapture();
            NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN,
                new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
        }

        internal void ResizeForType(string type)
        {
            if (IsDisposed || String.IsNullOrWhiteSpace(type)) return;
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
            if (!IsHandleCreated) return;
            try
            {
                int dark = 1;
                int round = 2;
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
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "deskflow-device.local", owner.DialogDeviceOutputDirectory,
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
            base.OnHandleCreated(eventArgs);
            ApplyNativeWindowChrome();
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

        private static Size SizeFor(string type)
        {
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(520, 240);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(1180, 900);
            if (String.Equals(type, "monitor-frame-editor", StringComparison.Ordinal))
                return new Size(1120, 820);
            return new Size(760, 560);
        }

        private static Size MinimumSizeFor(string type)
        {
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(420, 210);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(760, 620);
            if (String.Equals(type, "monitor-frame-editor", StringComparison.Ordinal))
                return new Size(760, 560);
            return new Size(520, 360);
        }
    }
}

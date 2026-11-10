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
                Opacity = 1.0;
                Activate();
                NativeLog.Write("WebView dialog ready type=" + DialogType);
            };
            Controls.Add(browser);
            Shown += async delegate { await InitializeAsync(); };
            FormClosing += delegate { closing = true; };
            FormClosed += delegate { owner.OnWebViewDialogClosed(this); };
        }

        internal string DialogId { get; private set; }
        internal string DialogType { get; private set; }
        internal CoreWebView2 CoreWebView { get { return browser.CoreWebView2; } }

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
            MinimumSize = MinimumSizeFor(type);
            ClientSize = SizeFor(type);
            Screen screen = Screen.FromControl(this);
            Rectangle area = screen.WorkingArea;
            Left = Math.Max(area.Left, Math.Min(center.X - Width / 2, area.Right - Width));
            Top = Math.Max(area.Top, Math.Min(center.Y - Height / 2, area.Bottom - Height));
            NativeLog.Write("WebView dialog resized type=" + type + " size=" + Width + "x" + Height);
        }

        internal void CloseFromHost()
        {
            if (closing || IsDisposed) return;
            Close();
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
                browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                browser.CoreWebView2.Settings.AreDevToolsEnabled = owner.DialogDevToolsEnabled;
                browser.CoreWebView2.WebMessageReceived += owner.OnDialogWebMessageReceived;
                if (!String.IsNullOrWhiteSpace(bridgeScript))
                    await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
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
                Opacity = 1.0;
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

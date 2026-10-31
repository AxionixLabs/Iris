using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DeskFlowGlassDemo
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new GlassWindow());
        }
    }

    internal sealed class GlassWindow : Form
    {
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_SYSTEMBACKDROP_TYPE = 38;
        private const int DWMWCP_ROUND = 2;
        private const int DWMSBT_AUTO = 0;
        private const int DWMSBT_NONE = 1;
        private const int DWMSBT_MAINWINDOW = 2;
        private const int DWMSBT_TRANSIENTWINDOW = 3;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;

        private readonly WebView2 browser;
        private BackdropMode mode = BackdropMode.Acrylic;

        internal GlassWindow()
        {
            Text = "DeskFlow Native Glass Demo";
            ClientSize = new Size(980, 640);
            MinimumSize = new Size(760, 520);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.None;
            BackColor = Color.FromArgb(24, 27, 36);
            KeyPreview = true;

            browser = new WebView2();
            browser.Dock = DockStyle.Fill;
            browser.DefaultBackgroundColor = Color.Transparent;
            Controls.Add(browser);

            Shown += async delegate { await InitializeWebViewAsync(); };
            KeyDown += delegate(object sender, KeyEventArgs args)
            {
                if (args.KeyCode == Keys.Escape) Close();
            };
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyBackdrop(mode);
        }

        private async Task InitializeWebViewAsync()
        {
            string userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeskFlow",
                "NativeGlassDemo"
            );
            Directory.CreateDirectory(userData);

            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await browser.EnsureCoreWebView2Async(environment);
            browser.DefaultBackgroundColor = Color.Transparent;
            browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            browser.CoreWebView2.Settings.AreDevToolsEnabled = true;
            browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
            browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
            browser.CoreWebView2.WebMessageReceived += OnWebMessageReceived;

            string page = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "demo.html");
            if (!File.Exists(page))
            {
                MessageBox.Show("demo.html was not found.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }

            browser.Source = new Uri(page);
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            string message;
            try
            {
                message = args.TryGetWebMessageAsString();
            }
            catch
            {
                return;
            }

            if (message == "window:minimize")
            {
                WindowState = FormWindowState.Minimized;
            }
            else if (message == "window:close")
            {
                Close();
            }
            else if (message == "window:drag")
            {
                ReleaseCapture();
                SendMessage(Handle, WM_NCLBUTTONDOWN, new IntPtr(HTCAPTION), IntPtr.Zero);
            }
            else if (message == "backdrop:acrylic")
            {
                mode = BackdropMode.Acrylic;
                ApplyBackdrop(mode);
            }
            else if (message == "backdrop:mica")
            {
                mode = BackdropMode.Mica;
                ApplyBackdrop(mode);
            }
            else if (message == "backdrop:solid")
            {
                mode = BackdropMode.Solid;
                ApplyBackdrop(mode);
            }
        }

        private void ApplyBackdrop(BackdropMode nextMode)
        {
            if (!IsHandleCreated) return;

            int dark = 1;
            int corner = DWMWCP_ROUND;
            DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
            DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, sizeof(int));

            if (nextMode == BackdropMode.Acrylic)
            {
                int backdrop = DWMSBT_TRANSIENTWINDOW;
                DwmSetWindowAttribute(Handle, DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
                SetAccent(AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND, 0x99241F1B);
            }
            else if (nextMode == BackdropMode.Mica)
            {
                SetAccent(AccentState.ACCENT_DISABLED, 0);
                int backdrop = DWMSBT_MAINWINDOW;
                DwmSetWindowAttribute(Handle, DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
            }
            else
            {
                SetAccent(AccentState.ACCENT_DISABLED, 0);
                int backdrop = DWMSBT_NONE;
                DwmSetWindowAttribute(Handle, DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
                Invalidate(true);
            }
        }

        private void SetAccent(AccentState state, uint tint)
        {
            AccentPolicy policy = new AccentPolicy();
            policy.AccentState = state;
            policy.AccentFlags = 2;
            policy.GradientColor = tint;

            int size = Marshal.SizeOf(policy);
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(policy, pointer, false);
                WindowCompositionAttributeData data = new WindowCompositionAttributeData();
                data.Attribute = WindowCompositionAttribute.WCA_ACCENT_POLICY;
                data.Data = pointer;
                data.SizeOfData = size;
                SetWindowCompositionAttribute(Handle, ref data);
            }
            finally
            {
                Marshal.FreeHGlobal(pointer);
            }
        }

        private enum BackdropMode
        {
            Acrylic,
            Mica,
            Solid
        }

        private enum AccentState
        {
            ACCENT_DISABLED = 0,
            ACCENT_ENABLE_GRADIENT = 1,
            ACCENT_ENABLE_TRANSPARENTGRADIENT = 2,
            ACCENT_ENABLE_BLURBEHIND = 3,
            ACCENT_ENABLE_ACRYLICBLURBEHIND = 4
        }

        private enum WindowCompositionAttribute
        {
            WCA_ACCENT_POLICY = 19
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct AccentPolicy
        {
            public AccentState AccentState;
            public int AccentFlags;
            public uint GradientColor;
            public int AnimationId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct WindowCompositionAttributeData
        {
            public WindowCompositionAttribute Attribute;
            public IntPtr Data;
            public int SizeOfData;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(
            IntPtr hwnd,
            int attribute,
            ref int attributeValue,
            int attributeSize
        );

        [DllImport("user32.dll")]
        private static extern int SetWindowCompositionAttribute(
            IntPtr hwnd,
            ref WindowCompositionAttributeData data
        );

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wparam, IntPtr lparam);
    }
}

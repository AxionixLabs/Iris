using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Iris.Native
{
    /// <summary>
    /// 独立宿主页 WebView2 弹窗容器：托管剪贴板弹出窗、全屏截图窗以及提单/记录/日志工作流独立窗口。
    /// </summary>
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
        private bool pendingForegroundActivation;
        private Timer revealFallbackTimer;
        private bool backgroundWork;
        private Task initializationTask;
        private bool screenshotPageReady;
        private bool screenshotRequested;
        private string screenshotRequestId = "";
        private int processRecoveryCount;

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
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            // 工作流独立窗口共享主进程的 Windows 应用身份，使资源管理器将其聚合在 Iris 预览下；同时保持无 Owner，以支持独立焦点与最小化。
            ShowInTaskbar = IsWorkflowWindow;
            if (IsWorkflowWindow) Icon = owner.Icon;
            TopMost = IsClipboardWindow || IsClipboardClearWindow;
            KeyPreview = true;
            BackColor = Color.FromArgb(16, 19, 30);
            if (IsClipboardWindow)
            {
                MinimumSize = Size.Empty;
                Bounds = owner.GetClipboardWindowBounds();
            }
            else if (IsScreenshotWindow)
            {
                MinimumSize = Size.Empty;
                Bounds = owner.GetScreenshotWindowBounds();
            }
            else
            {
                bool ownerVisibleOnScreen = owner.IsHandleCreated && owner.Visible && !owner.IsMainWindowIconic();
                Screen screen = IsClipboardClearWindow || !ownerVisibleOnScreen
                    ? Screen.FromPoint(Cursor.Position)
                    : Screen.FromControl(owner);
                double dpiScale = DisplayScale.GetDpiScaleForScreen(screen);
                double zoomFactor = owner.ResolveUiZoomForScreen(screen, dpiScale);
                double totalScale = DisplayScale.TotalScale(dpiScale, zoomFactor);
                Rectangle area = screen.WorkingArea;
                int maxWidth = Math.Max(320, area.Width - 40);
                int maxHeight = Math.Max(200, area.Height - 40);
                Size minimum = DisplayScale.ScaleLogicalSize(MinimumSizeFor(type), totalScale);
                MinimumSize = new Size(Math.Min(minimum.Width, maxWidth), Math.Min(minimum.Height, maxHeight));
                Size size = DisplayScale.ScaleLogicalSize(SizeFor(type), totalScale);
                ClientSize = new Size(
                    Math.Min(size.Width, Math.Max(MinimumSize.Width, maxWidth)),
                    Math.Min(size.Height, Math.Max(MinimumSize.Height, maxHeight)));
                if (String.Equals(type, "ios-screen", StringComparison.Ordinal) && ownerVisibleOnScreen)
                {
                    int gap = Math.Max(8, (int)Math.Round(14 * dpiScale));
                    int leftX = owner.Left - Width - gap;
                    int rightX = owner.Right + gap;
                    int posX = leftX >= area.Left && leftX + Width <= area.Right ? leftX
                        : (rightX >= area.Left && rightX + Width <= area.Right ? rightX
                            : area.Left + (area.Width - Width) / 2);
                    int posY = Math.Max(area.Top, Math.Min(owner.Top, area.Bottom - Height));
                    Location = new Point(
                        Math.Max(area.Left, Math.Min(posX, area.Right - Width)),
                        posY);
                }
                else
                {
                    Location = new Point(
                        area.Left + (area.Width - Width) / 2,
                        area.Top + (area.Height - Height) / 2);
                }
            }
            // 所有弹窗保持固定的原生合成模式（Opacity = 1.0），通过 DWM Cloaking 隐藏加载过程，避免首帧显露时切换 WS_EX_LAYERED 闪烁。
            Opacity = 1.0;

            browser = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.Transparent,
            };
            browser.NavigationCompleted += delegate
            {
                if (closing || IsDisposed) return;
                ApplyUiZoom();
                navigationCompleted = true;
                if (!IsScreenshotWindow && !contentReady) ArmRevealFallback();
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
                        if (!closing && !IsDisposed && Form.ActiveForm != this && !owner.HasOpenDialogOfType("clipboard-clear") && !owner.ScreenshotActive) Hide();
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
        private bool IsClipboardClearWindow { get { return String.Equals(DialogType, "clipboard-clear", StringComparison.Ordinal); } }
        private bool IsScreenshotWindow { get { return String.Equals(DialogType, "screenshot", StringComparison.Ordinal); } }
        private bool IsWorkflowWindow { get { return DialogType == "monitor-confirm" || DialogType == "monitor-report" ||
            DialogType == "submission-records" || DialogType == "device-logs" || DialogType == "submission-decision" ||
            DialogType == "ios-screen"; } }
        private bool UsesNativeBackdrop { get { return IsWorkflowWindow || IsClipboardWindow || IsClipboardClearWindow; } }

        protected override void OnPaintBackground(PaintEventArgs args)
        {
            if (nativeBackdropActive)
            {
                args.Graphics.Clear(Color.Transparent);
                return;
            }
            base.OnPaintBackground(args);
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == NativeMethods.WM_DPICHANGED && IsHandleCreated && !closing && !IsDisposed && !IsScreenshotWindow)
            {
                int newDpi = message.WParam.ToInt32() & 0xFFFF;
                double newDpiScale = newDpi > 0
                    ? Math.Max(1.0, newDpi / 96.0)
                    : DisplayScale.GetDpiScaleForWindow(Handle);
                NativeMethods.NativeRect suggested = (NativeMethods.NativeRect)System.Runtime.InteropServices.Marshal.PtrToStructure(
                    message.LParam, typeof(NativeMethods.NativeRect));
                Rectangle suggestedRect = Rectangle.FromLTRB(
                    suggested.Left, suggested.Top, suggested.Right, suggested.Bottom);
                Screen screen = Screen.FromRectangle(suggestedRect);
                double newZoom = owner.ResolveUiZoomForScreen(screen, newDpiScale);
                double newTotalScale = DisplayScale.TotalScale(newDpiScale, newZoom);
                ApplyUiZoom(newZoom);
                if (IsClipboardWindow)
                {
                    Bounds = owner.GetClipboardWindowBounds(screen);
                    browser.Bounds = ClientRectangle;
                }
                else
                {
                    Rectangle area = screen.WorkingArea;
                    int maxWidth = Math.Max(320, area.Width - 40);
                    int maxHeight = Math.Max(200, area.Height - 40);
                    Size minimum = DisplayScale.ScaleLogicalSize(MinimumSizeFor(DialogType), newTotalScale);
                    Size scaled = DisplayScale.ScaleLogicalSize(SizeFor(DialogType), newTotalScale);
                    MinimumSize = new Size(Math.Min(minimum.Width, maxWidth), Math.Min(minimum.Height, maxHeight));
                    Size targetSize = new Size(
                        Math.Min(scaled.Width, Math.Max(MinimumSize.Width, maxWidth)),
                        Math.Min(scaled.Height, Math.Max(MinimumSize.Height, maxHeight)));
                    Point center = new Point(
                        suggestedRect.Left + suggestedRect.Width / 2,
                        suggestedRect.Top + suggestedRect.Height / 2);
                    Bounds = new Rectangle(
                        Math.Max(area.Left, Math.Min(center.X - targetSize.Width / 2, area.Right - targetSize.Width)),
                        Math.Max(area.Top, Math.Min(center.Y - targetSize.Height / 2, area.Bottom - targetSize.Height)),
                        targetSize.Width, targetSize.Height);
                    browser.Bounds = ClientRectangle;
                }
                ApplyNativeWindowChrome();
                message.Result = IntPtr.Zero;
                return;
            }
            if (message.Msg == NativeMethods.WM_ACTIVATEAPP && !closing && !IsDisposed)
                owner.NotifyAppActivationChanged(message.WParam != IntPtr.Zero);
            if (message.Msg == NativeMethods.WM_ENTERSIZEMOVE && UsesNativeBackdrop && IsHandleCreated)
                backdrop.SetMoving(Handle, true);
            else if (message.Msg == NativeMethods.WM_EXITSIZEMOVE && UsesNativeBackdrop && IsHandleCreated)
                backdrop.SetMoving(Handle, false);
            base.WndProc(ref message);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                if (IsWorkflowWindow)
                    value.Style |= 0x00080000 | 0x00020000; // 添加系统菜单与最小化按钮样式（WS_SYSMENU | WS_MINIMIZEBOX）
                if (IsScreenshotWindow && String.IsNullOrEmpty(screenshotRequestId))
                    value.ExStyle |= 0x08000000; // 预热阶段启用 WS_EX_NOACTIVATE，避免抢占当前前台焦点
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
                // 仅创建隐藏句柄即可预热初始化 WebView2；预热阶段绝不显示或激活全屏表面。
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
            // 原生预览遮住上一帧，同时让 WebView2 在下层准备本次截图。
            browser.Visible = false;
            screenshotPreview.Attach(capture);
            RequestScreenshotFrame();
            ShowAndActivate();
            RemoveScreenshotNoActivateStyle();
            screenshotPreview.BringToFront();
            // 只提交尚未绘制的区域，避免 Show 已完成首帧时再次全屏重绘。
            screenshotPreview.Update();
            SetContentCloaked(false);
            browser.Visible = true;
            screenshotPreview.BringToFront();
            Activate();
            BringToFront();
            screenshotPreview.Focus();
            owner.OnScreenshotPreviewShown(requestId);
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
            ScreenshotCapture capture = owner.CurrentScreenshot;
            if (capture == null || capture.Id != screenshotRequestId) return;
            if (browser.Source == null || browser.Source.GetLeftPart(UriPartial.Authority) != "https://iris.local") return;
            try
            {
                ulong size = (ulong)capture.BitmapByteCount;
                using (var buffer = environment.CreateSharedBuffer(size))
                {
                    capture.WriteBitmap(buffer.Buffer, buffer.Size);
                    browser.CoreWebView2.PostSharedBufferToScript(buffer, CoreWebView2SharedBufferAccess.ReadOnly,
                        JsonUtil.CreateSerializer().Serialize(capture.Metadata()));
                }
                return;
            }
            catch (Exception ex)
            {
                // 不支持共享内存的运行时保留原有 PNG RPC。
                NativeLog.Write("screenshot shared buffer unavailable: " + ex.Message);
            }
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
                // 页面绘制就绪后只移除原生预览，避免重复显示顶层窗口引起闪烁。
                screenshotPreview.Detach();
                browser.Focus();
            }
            else
            {
                StopRevealFallback();
                bool shouldActivateForeground = pendingForegroundActivation;
                pendingForegroundActivation = false;
                bool hadFocus = Form.ActiveForm == this;
                ApplyNativeWindowChrome();
                SetContentCloaked(false);
                if (shouldActivateForeground)
                {
                    BringToForeground(IsClipboardWindow || IsClipboardClearWindow);
                    browser.Focus();
                }
                else if (hadFocus && Form.ActiveForm == this)
                {
                    // 此时 React 已完成弹窗挂载并应用主题（不仅是 index.html 加载完毕）；仅当窗口仍保持焦点时才把焦点转入浏览器，尊重期间的焦点切换。
                    browser.Focus();
                }
            }
            NativeLog.Write("WebView dialog content ready type=" + DialogType);
            if (IsScreenshotWindow) owner.OnScreenshotFrameShown(screenshotRequestId);
        }

        internal void HideForBackgroundWork()
        {
            if (closing || IsDisposed) return;
            StopRevealFallback();
            pendingForegroundActivation = false;
            backgroundWork = true;
            HideSurface();
        }

        internal void UpdateScreenshotOutputMapping(string directory)
        {
            if (closing || IsDisposed || browser.CoreWebView2 == null || String.IsNullOrWhiteSpace(directory)) return;
            try
            {
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-screenshot.local", directory, CoreWebView2HostResourceAccessKind.Allow);
            }
            catch { }
        }

        internal void HideForUserSwitch()
        {
            if (closing || IsDisposed) return;
            StopRevealFallback();
            pendingForegroundActivation = false;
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
            // 在 React 清空内容或销毁 WebView2 前先隐藏顶层表面，同时保持 JS 存活以完成在途上传 RPC。
            bool wasVisible = Visible;
            Hide();
            if (screenshotPreview != null) screenshotPreview.Detach();
            browser.Visible = false;
            if (wasVisible) try { NativeMethods.DwmFlush(); } catch { }
        }

        internal void ShowAndActivate()
        {
            if (closing || IsDisposed || backgroundWork) return;
            // 保证工作流窗口在正常 Z 序中独立存在；单独调用 Show() 不会清除此前 Show(owner) 遗留的宿主归属关系，需显式置空 Owner。
            Owner = null;
            bool keepTopMost = IsClipboardWindow || IsClipboardClearWindow || IsScreenshotWindow;
            TopMost = keepTopMost;
            if (IsClipboardWindow)
            {
                Bounds = owner.GetClipboardWindowBounds();
                ApplyUiZoom();
                browser.Bounds = ClientRectangle;
            }
            else if (IsScreenshotWindow) Bounds = owner.GetScreenshotWindowBounds();
            else EnsureBoundsOnScreen();
            if (!Visible) Show();
            WindowState = FormWindowState.Normal;
            ApplyNativeWindowChrome();
            if (IsScreenshotWindow && !contentReady) return;
            pendingForegroundActivation = !IsScreenshotWindow && !contentReady;
            BringToForeground(keepTopMost);
            if (!IsScreenshotWindow && contentReady) browser.Focus();
        }

        private void EnsureBoundsOnScreen()
        {
            if (IsClipboardWindow || IsScreenshotWindow) return;
            Rectangle current = Bounds;
            foreach (Screen candidate in Screen.AllScreens)
            {
                Rectangle intersect = Rectangle.Intersect(current, candidate.WorkingArea);
                if (intersect.Width >= Math.Min(120, Math.Max(1, current.Width)) &&
                    intersect.Height >= Math.Min(80, Math.Max(1, current.Height)))
                    return;
            }
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            int width = Math.Min(Math.Max(MinimumSize.Width, Width), Math.Max(320, area.Width - 40));
            int height = Math.Min(Math.Max(MinimumSize.Height, Height), Math.Max(200, area.Height - 40));
            Bounds = new Rectangle(
                area.Left + (area.Width - width) / 2,
                area.Top + (area.Height - height) / 2,
                width,
                height);
        }

        private void BringToForeground(bool keepTopMost)
        {
            if (closing || IsDisposed || !Visible || !IsHandleCreated) return;
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            uint foregroundProcess = 0;
            uint foregroundThread = foreground == IntPtr.Zero
                ? 0 : NativeMethods.GetWindowThreadProcessId(foreground, out foregroundProcess);
            uint currentThread = NativeMethods.GetCurrentThreadId();
            bool attached = foregroundThread != 0 && foregroundThread != currentThread &&
                NativeMethods.AttachThreadInput(currentThread, foregroundThread, true);
            bool activated = false;
            bool isForeground = false;
            bool pulsedTopMost = false;
            try
            {
                if (WindowState == FormWindowState.Minimized || NativeMethods.IsIconic(Handle))
                {
                    WindowState = FormWindowState.Normal;
                    NativeMethods.ShowWindow(Handle, NativeMethods.SW_RESTORE);
                }
                TopMost = keepTopMost;
                NativeMethods.BringWindowToTop(Handle);
                NativeMethods.SetActiveWindow(Handle);
                activated = NativeMethods.SetForegroundWindow(Handle);
                isForeground = activated && NativeMethods.GetForegroundWindow() == Handle;
                if (!isForeground && !keepTopMost)
                {
                    // 主窗口不在前台时，Windows 前台锁会拦截后台进程拉起的新窗口；通过瞬时 TopMost 脉冲提升 Z 序，随后恢复普通层级。
                    pulsedTopMost = true;
                    TopMost = true;
                    NativeMethods.SetWindowPos(Handle, NativeMethods.HWND_TOPMOST, 0, 0, 0, 0,
                        NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_SHOWWINDOW);
                    NativeMethods.BringWindowToTop(Handle);
                    NativeMethods.SetActiveWindow(Handle);
                    activated = NativeMethods.SetForegroundWindow(Handle);
                    isForeground = activated && NativeMethods.GetForegroundWindow() == Handle;
                }
                Activate();
                BringToFront();
            }
            finally
            {
                if (attached) NativeMethods.AttachThreadInput(currentThread, foregroundThread, false);
                if (pulsedTopMost && !keepTopMost)
                {
                    TopMost = false;
                    NativeMethods.SetWindowPos(Handle, NativeMethods.HWND_NOTOPMOST, 0, 0, 0, 0,
                        NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE);
                }
                else
                {
                    TopMost = keepTopMost;
                }
            }
            NativeLog.Write("dialog foreground activation type=" + DialogType +
                " foreground=" + isForeground + " attached_input=" + attached +
                " pulsed_topmost=" + pulsedTopMost + " bounds=" + Bounds);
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

        internal void ApplyUiZoom()
        {
            if (closing || IsDisposed || browser == null || browser.IsDisposed || browser.CoreWebView2 == null) return;
            if (IsScreenshotWindow)
            {
                ApplyUiZoom(1.0);
                return;
            }
            Screen screen = IsHandleCreated ? Screen.FromControl(this) : Screen.PrimaryScreen;
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(screen);
            ApplyUiZoom(owner.ResolveUiZoomForScreen(screen, dpi));
        }

        private void ApplyUiZoom(double zoom)
        {
            double target = Math.Max(0.5, zoom);
            if (closing || IsDisposed || browser == null || browser.IsDisposed || browser.CoreWebView2 == null) return;
            if (Math.Abs(browser.ZoomFactor - target) > 0.001)
            {
                try { browser.ZoomFactor = target; }
                catch { }
            }
        }

        internal void ReloadUiScale()
        {
            if (closing || IsDisposed) return;
            if (IsScreenshotWindow)
            {
                ApplyUiZoom(1.0);
                return;
            }
            ApplyUiZoom();
            if (IsClipboardWindow)
            {
                if (Visible)
                {
                    Bounds = owner.GetClipboardWindowBounds();
                    browser.Bounds = ClientRectangle;
                }
                return;
            }
            ResizeForType(DialogType);
        }

        internal void ResizeForType(string type)
        {
            if (IsDisposed || String.IsNullOrWhiteSpace(type)) return;
            DialogType = type;
            Text = WindowTitleFor(type);
            Point center = new Point(Left + Width / 2, Top + Height / 2);
            Screen screen = IsHandleCreated ? Screen.FromControl(this) : Screen.PrimaryScreen;
            double dpi = IsHandleCreated
                ? DisplayScale.GetDpiScaleForWindow(Handle)
                : DisplayScale.GetDpiScaleForScreen(screen);
            double zoom = owner.ResolveUiZoomForScreen(screen, dpi);
            double totalScale = DisplayScale.TotalScale(dpi, zoom);
            Rectangle area = screen.WorkingArea;
            int maxWidth = Math.Max(320, area.Width - 40);
            int maxHeight = Math.Max(200, area.Height - 40);
            Size scaledMinimum = DisplayScale.ScaleLogicalSize(MinimumSizeFor(type), totalScale);
            Size scaledSize = DisplayScale.ScaleLogicalSize(SizeFor(type), totalScale);
            Size minimum = new Size(Math.Min(scaledMinimum.Width, maxWidth), Math.Min(scaledMinimum.Height, maxHeight));
            Size size = new Size(
                Math.Min(scaledSize.Width, Math.Max(minimum.Width, maxWidth)),
                Math.Min(scaledSize.Height, Math.Max(minimum.Height, maxHeight)));
            SuspendLayout();
            try
            {
                MinimumSize = minimum;
                Bounds = new Rectangle(
                    Math.Max(area.Left, Math.Min(center.X - size.Width / 2, area.Right - size.Width)),
                    Math.Max(area.Top, Math.Min(center.Y - size.Height / 2, area.Bottom - size.Height)), size.Width, size.Height);
                browser.Bounds = ClientRectangle;
            }
            finally { ResumeLayout(true); }
            ApplyUiZoom(zoom);
            NativeLog.Write("WebView dialog resized type=" + type + " size=" + Width + "x" + Height + " scale=" + totalScale.ToString("0.##"));
        }

        internal void CloseFromHost()
        {
            if (closing || IsDisposed) return;
            // 立即隐藏表面避免阻塞调用方等待 WebView2 释放；待合成器移出画面后在下一轮 UI 消息中执行 Close。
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
                // 截图窗口用于无缝接管已捕获的桌面画面，禁用系统显隐淡入淡出动画以防暴露中间层表面。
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
                // 在句柄仍被 DWM Cloaking 遮罩时完成背景材质初始化；其状态可跨隐藏/显示、CSS 主题切换与激活保留。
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

        private void OnWebViewProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs args)
        {
            NativeLog.Write("dialog WebView2 process failed type=" + DialogType + " id=" + DialogId +
                " kind=" + args.ProcessFailedKind + " reason=" + args.Reason + " exitCode=" + args.ExitCode);
            owner.RecordWebViewFailure(DialogType + ":" + DialogId, args);
            if (closing || IsDisposed) return;
            if ((args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive ||
                args.ProcessFailedKind == CoreWebView2ProcessFailedKind.FrameRenderProcessExited) &&
                processRecoveryCount < 2)
            {
                processRecoveryCount++;
                try { browser.CoreWebView2.Reload(); }
                catch (Exception exception) { NativeLog.Write("dialog WebView2 reload failed: " + exception.Message); }
            }
        }

        private async Task InitializeAsync()
        {
            if (initialized || closing || IsDisposed) return;
            try
            {
                await browser.EnsureCoreWebView2Async(environment);
                if (closing || IsDisposed) return;
                ApplyUiZoom();
                browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                browser.CoreWebView2.Settings.IsZoomControlEnabled = false;
                browser.CoreWebView2.Settings.AreDevToolsEnabled = owner.DialogDevToolsEnabled;
                browser.CoreWebView2.WebMessageReceived += owner.OnDialogWebMessageReceived;
                browser.CoreWebView2.ProcessFailed += OnWebViewProcessFailed;
                if (!String.IsNullOrWhiteSpace(bridgeScript))
                    await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
                if (closing || IsDisposed) return;
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris.local", frontendDirectory, CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping("iris-themes.local",owner.ThemeCacheDirectory,CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-device.local", owner.DialogDeviceOutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-clipboard.local", owner.DialogClipboardImageDirectory,
                    CoreWebView2HostResourceAccessKind.Allow);
                browser.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "iris-screenshot.local", owner.DialogScreenshotOutputDirectory,
                    CoreWebView2HostResourceAccessKind.Allow);
                browser.Source = new Uri("https://iris.local/index.html?dialog=" +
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

        private void ArmRevealFallback()
        {
            StopRevealFallback();
            revealFallbackTimer = new Timer { Interval = 1200 };
            revealFallbackTimer.Tick += delegate
            {
                StopRevealFallback();
                if (closing || IsDisposed || backgroundWork || contentReady || IsScreenshotWindow) return;
                NativeLog.Write("WebView dialog reveal fallback triggered type=" + DialogType);
                contentReady = true;
                RevealContent();
            };
            revealFallbackTimer.Start();
        }

        private void StopRevealFallback()
        {
            if (revealFallbackTimer == null) return;
            try
            {
                revealFallbackTimer.Stop();
                revealFallbackTimer.Dispose();
            }
            catch { }
            revealFallbackTimer = null;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) StopRevealFallback();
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
            if (type == "monitor-confirm") return "Iris - 是否发现 Bug";
            if (type == "monitor-report") return "Iris - 一键提单";
            if (type == "submission-records") return "Iris - 提单记录";
            if (type == "device-logs") return "Iris - 日志记录";
            if (type == "submission-decision") return "Iris - 禅道回显";
            if (type == "clipboard-clear") return "Iris - 清空剪贴板历史";
            if (type == "ios-screen") return "Iris - iPhone 实时画面";
            return "Iris";
        }

        private static Size SizeFor(string type)
        {
            if (type == "submission-records" || type == "device-logs") return new Size(630, 544);
            if (type == "submission-decision") return new Size(680, 760);
            if (type == "clipboard-clear") return new Size(520, 320);
            if (type == "ios-screen") return new Size(376, 760);
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(520, 180);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(1040, 800);
            return new Size(760, 560);
        }

        private static Size MinimumSizeFor(string type)
        {
            if (type == "submission-records" || type == "device-logs") return new Size(560, 420);
            if (type == "submission-decision") return new Size(560, 480);
            if (type == "clipboard-clear") return new Size(440, 280);
            if (type == "ios-screen") return new Size(260, 460);
            if (String.Equals(type, "monitor-confirm", StringComparison.Ordinal))
                return new Size(420, 156);
            if (String.Equals(type, "monitor-report", StringComparison.Ordinal))
                return new Size(680, 560);
            return new Size(520, 360);
        }
    }
}

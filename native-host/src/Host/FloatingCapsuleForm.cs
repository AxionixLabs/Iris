using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Iris.Native
{
    internal enum FloatingCapsuleStatusKind
    {
        Idle = 0,
        Recording = 1,
        Analyzing = 2,
        PendingConfirmation = 3
    }

    internal sealed class FloatingCapsuleTheme
    {
        internal Color Surface = Color.FromArgb(232, 23, 28, 42);
        internal Color Border = Color.FromArgb(52, 255, 255, 255);
        internal Color Text = Color.FromArgb(240, 232, 236, 248);
        internal Color MutedText = Color.FromArgb(210, 154, 167, 194);
        internal Color HoverBg = Color.FromArgb(30, 255, 255, 255);
        internal Color Accent = Color.FromArgb(0xDE, 0x76, 0x22);
        internal bool DarkMode = true;
    }

    /// <summary>
    /// 纯原生 Win32 分层窗口实现的“贴边磁吸胶囊”桌面悬浮球：
    /// 零 WebView2 开销、不抢占前台焦点、截图与全屏应用自动避让，并实时同步主题强调色与业务状态。
    /// </summary>
    internal sealed class FloatingCapsuleForm : Form
    {
        private const int CollapsedLogicalWidth = 12;
        private const int CollapsedLogicalHeight = 64;
        private const int ExpandedLogicalWidth = 168;
        private const int HeaderLogicalHeight = 36;
        private const int RowLogicalHeight = 36;
        private const int RowsTopLogical = 42;
        private const int BottomPaddingLogical = 12;
        private const double ExpandDurationMs = 200.0;
        private const double CollapseDurationMs = 175.0;
        private const double MinYRatio = 0.08;
        private const double MaxYRatio = 0.88;
        private const int DragThresholdPixels = 5;

        private sealed class CapsuleAction
        {
            internal int Id;
            internal string Label;
        }

        private static readonly CapsuleAction ActionScreenshot = new CapsuleAction { Id = 0, Label = "截图" };
        private static readonly CapsuleAction ActionClipboard = new CapsuleAction { Id = 1, Label = "剪贴板" };
        private static readonly CapsuleAction ActionAiSubmission = new CapsuleAction { Id = 2, Label = "AI 提单" };
        private static readonly CapsuleAction ActionMainWindow = new CapsuleAction { Id = 3, Label = "主窗口" };
        private static readonly CapsuleAction[] BaseActions = new[] { ActionScreenshot, ActionClipboard, ActionMainWindow };
        private static readonly CapsuleAction[] FullActions = new[] { ActionScreenshot, ActionClipboard, ActionAiSubmission, ActionMainWindow };

        private readonly Action onScreenshot;
        private readonly Action onClipboard;
        private readonly Action onAiSubmission;
        private readonly Action onToggleMainWindow;
        private readonly Action<string, double, string> onDockChanged;
        private readonly Action onHideRequested;
        private readonly Action onQuitRequested;
        private readonly Action onOpenSubmissionRecords;

        private readonly ContextMenuStrip menu = new ContextMenuStrip();
        private readonly ToolStripMenuItem switchSideMenuItem = new ToolStripMenuItem();
        private readonly Timer expandTimer = new Timer();
        private readonly Timer collapseTimer = new Timer();
        private readonly Timer pulseTimer = new Timer();
        private readonly Timer fullscreenTimer = new Timer();
        private readonly Timer animTimer = new Timer();
        private readonly Stopwatch animClock = new Stopwatch();

        private FloatingCapsuleTheme theme = new FloatingCapsuleTheme();
        private FloatingCapsuleStatusKind statusKind = FloatingCapsuleStatusKind.Idle;
        private string statusLabel = "Iris 就绪";

        private bool enabled = true;
        private bool screenshotHidden;
        private bool fullscreenHidden;
        private bool expanded;
        private bool aiSubmissionAvailable;
        private double expandProgress;
        private double animStartProgress;
        private double animTargetProgress;
        private double animDurationMs = ExpandDurationMs;
        private bool contextMenuOpen;
        private string dockSide = "right";
        private double yRatio = 0.46;
        private string screenDeviceName = "";

        private int hoverRow = -1;
        private bool hoverClose;
        private bool hoverStrip;
        private double pulsePhase;

        private bool pointerDown;
        private bool dragging;
        private bool pointerDownOnHeader;
        private Point dragStartCursor;
        private int dragOffsetX;
        private int dragOffsetY;
        private Rectangle dragCurrentBounds;
        private Rectangle currentBounds;
        private Rectangle activeVisualBounds;
        private bool highResTimerActive;

        private IntPtr surfaceScreenDc;
        private IntPtr surfaceMemDc;
        private IntPtr surfaceHBitmap;
        private IntPtr surfaceOldBitmap;
        private Bitmap surfaceBitmap;
        private Graphics surfaceGraphics;
        private int surfaceWidth;
        private int surfaceHeight;

        private Font cachedHeaderFont;
        private Font cachedRowFont;
        private double cachedFontScale = -1.0;

        private bool displayEventsSubscribed;
        private bool disposed;

        internal FloatingCapsuleForm(
            Action onScreenshot,
            Action onClipboard,
            Action onAiSubmission,
            Action onToggleMainWindow,
            Action<string, double, string> onDockChanged,
            Action onHideRequested,
            Action onQuitRequested,
            Action onOpenSubmissionRecords = null)
        {
            this.onScreenshot = onScreenshot;
            this.onClipboard = onClipboard;
            this.onAiSubmission = onAiSubmission;
            this.onToggleMainWindow = onToggleMainWindow;
            this.onDockChanged = onDockChanged;
            this.onHideRequested = onHideRequested;
            this.onQuitRequested = onQuitRequested;
            this.onOpenSubmissionRecords = onOpenSubmissionRecords;

            Text = "Iris 悬浮球";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            TopMost = true;
            Cursor = Cursors.Hand;

            switchSideMenuItem.Click += delegate
            {
                string nextSide = dockSide == "left" ? "right" : "left";
                dockSide = nextSide;
                if (onDockChanged != null) onDockChanged(dockSide, yRatio, CurrentScreen().DeviceName);
                RenderLayered();
            };
            menu.Items.Add(switchSideMenuItem);
            menu.Items.Add("打开主窗口", null, delegate
            {
                if (this.onToggleMainWindow != null) this.onToggleMainWindow();
            });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("隐藏桌面悬浮球", null, delegate
            {
                if (this.onHideRequested != null) this.onHideRequested();
            });
            menu.Items.Add("退出 Iris", null, delegate
            {
                if (this.onQuitRequested != null) this.onQuitRequested();
            });
            menu.Opening += delegate
            {
                contextMenuOpen = true;
                collapseTimer.Stop();
                expandTimer.Stop();
                switchSideMenuItem.Text = dockSide == "left" ? "切换到右侧贴边" : "切换到左侧贴边";
            };
            menu.Closed += delegate
            {
                contextMenuOpen = false;
                if (expanded && !CursorInsideWindow()) collapseTimer.Start();
            };

            expandTimer.Interval = 80;
            expandTimer.Tick += delegate
            {
                expandTimer.Stop();
                if (dragging || !ShouldBeVisible()) return;
                if (!expanded) SetExpanded(true);
            };

            collapseTimer.Interval = 260;
            collapseTimer.Tick += delegate
            {
                collapseTimer.Stop();
                if (contextMenuOpen || dragging) return;
                if (expanded && !CursorInsideWindow()) SetExpanded(false);
            };

            pulseTimer.Interval = 120;
            pulseTimer.Tick += delegate
            {
                if (!ShouldBeVisible()) return;
                pulsePhase += 0.24;
                if (pulsePhase > Math.PI * 20.0) pulsePhase -= Math.PI * 20.0;
                RenderLayered();
            };

            fullscreenTimer.Interval = 1000;
            fullscreenTimer.Tick += delegate { CheckFullscreenOcclusion(); };
            fullscreenTimer.Start();

            animTimer.Interval = 10;
            animTimer.Tick += delegate { OnAnimationTick(); };

            SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
            displayEventsSubscribed = true;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                value.ExStyle |= NativeMethods.WS_EX_LAYERED |
                    NativeMethods.WS_EX_TOOLWINDOW |
                    NativeMethods.WS_EX_TOPMOST |
                    NativeMethods.WS_EX_NOACTIVATE;
                return value;
            }
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try { NativeMethods.SetWindowDisplayAffinity(Handle, NativeMethods.WDA_EXCLUDEFROMCAPTURE); }
            catch { }
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == NativeMethods.WM_MOUSEACTIVATE)
            {
                message.Result = new IntPtr(NativeMethods.MA_NOACTIVATE);
                return;
            }
            if (message.Msg == NativeMethods.WM_DPICHANGED && IsHandleCreated && !disposed)
            {
                message.Result = IntPtr.Zero;
                RenderLayered();
                return;
            }
            base.WndProc(ref message);
        }

        internal void ApplyConfig(bool isEnabled, string side, double ratio, string deviceName)
        {
            enabled = isEnabled;
            dockSide = String.Equals(side, "left", StringComparison.OrdinalIgnoreCase) ? "left" : "right";
            yRatio = Clamp(ratio, MinYRatio, MaxYRatio);
            screenDeviceName = deviceName ?? "";
            if (!enabled)
            {
                expandTimer.Stop();
                collapseTimer.Stop();
                SetExpanded(false, true);
            }
            SyncVisibilityAndRender();
        }

        internal void ApplyTheme(FloatingCapsuleTheme nextTheme)
        {
            if (nextTheme == null) return;
            theme = nextTheme;
            if (ShouldBeVisible()) RenderLayered();
        }

        internal void ApplyStatus(FloatingCapsuleStatusKind kind, string label, bool aiAvailable)
        {
            string nextLabel = String.IsNullOrWhiteSpace(label) ? DefaultLabelFor(kind) : label.Trim();
            bool changed = statusKind != kind ||
                !String.Equals(statusLabel, nextLabel, StringComparison.Ordinal) ||
                aiSubmissionAvailable != aiAvailable;
            statusKind = kind;
            statusLabel = nextLabel;
            aiSubmissionAvailable = aiAvailable;
            SyncPulseTimer();
            if (changed && ShouldBeVisible()) RenderLayered();
        }

        internal void SetScreenshotHidden(bool hidden)
        {
            if (screenshotHidden == hidden) return;
            screenshotHidden = hidden;
            if (hidden)
            {
                expandTimer.Stop();
                collapseTimer.Stop();
                SetExpanded(false, true);
                hoverRow = -1;
                hoverClose = false;
                hoverStrip = false;
                SyncPulseTimer();
                if (IsHandleCreated && Visible)
                {
                    Hide();
                    try { NativeMethods.DwmFlush(); } catch { }
                }
            }
            else
            {
                SyncVisibilityAndRender();
            }
        }

        private bool ShouldBeVisible()
        {
            return !disposed && enabled && !screenshotHidden && !fullscreenHidden;
        }

        private void EnsureTopMost(bool showWindow)
        {
            if (disposed || !IsHandleCreated) return;
            uint flags = NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE;
            if (showWindow) flags |= NativeMethods.SWP_SHOWWINDOW;
            NativeMethods.SetWindowPos(Handle, NativeMethods.HWND_TOPMOST, 0, 0, 0, 0, flags);
        }

        private void SyncVisibilityAndRender()
        {
            if (disposed) return;
            if (ShouldBeVisible())
            {
                if (!IsHandleCreated) CreateHandle();
                if (!Visible) Show();
                RenderLayered();
                EnsureTopMost(true);
            }
            else if (IsHandleCreated && Visible)
            {
                Hide();
            }
            SyncPulseTimer();
        }

        private void SyncPulseTimer()
        {
            bool needsPulse = ShouldBeVisible() &&
                (statusKind == FloatingCapsuleStatusKind.Recording || statusKind == FloatingCapsuleStatusKind.Analyzing);
            if (needsPulse && !pulseTimer.Enabled) pulseTimer.Start();
            else if (!needsPulse && pulseTimer.Enabled) pulseTimer.Stop();
        }

        private CapsuleAction[] GetActiveActions()
        {
            return aiSubmissionAvailable ? FullActions : BaseActions;
        }

        private int ExpandedHeightLogical()
        {
            return RowsTopLogical + GetActiveActions().Length * RowLogicalHeight + BottomPaddingLogical;
        }

        private void SetHighResTimer(bool active)
        {
            if (highResTimerActive == active) return;
            highResTimerActive = active;
            try
            {
                if (active) NativeMethods.timeBeginPeriod(1);
                else NativeMethods.timeEndPeriod(1);
            }
            catch { }
        }

        private void EnsureFonts(double scale)
        {
            if (cachedHeaderFont != null && cachedRowFont != null && Math.Abs(cachedFontScale - scale) < 0.001)
                return;
            DisposeFonts();
            cachedFontScale = scale;
            cachedHeaderFont = new Font("Microsoft YaHei UI", Math.Max(11f, 12f * (float)scale), FontStyle.Bold, GraphicsUnit.Pixel);
            cachedRowFont = new Font("Microsoft YaHei UI", Math.Max(11.5f, 12.5f * (float)scale), FontStyle.Regular, GraphicsUnit.Pixel);
        }

        private void DisposeFonts()
        {
            if (cachedHeaderFont != null)
            {
                cachedHeaderFont.Dispose();
                cachedHeaderFont = null;
            }
            if (cachedRowFont != null)
            {
                cachedRowFont.Dispose();
                cachedRowFont = null;
            }
            cachedFontScale = -1.0;
        }

        private bool EnsureSurface(int width, int height)
        {
            if (surfaceGraphics != null && surfaceBitmap != null && surfaceMemDc != IntPtr.Zero &&
                surfaceScreenDc != IntPtr.Zero && surfaceWidth == width && surfaceHeight == height)
            {
                return true;
            }
            ReleaseSurface();
            IntPtr screenDc = IntPtr.Zero;
            IntPtr memDc = IntPtr.Zero;
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;
            Bitmap bitmap = null;
            Graphics graphics = null;
            try
            {
                screenDc = NativeMethods.GetDC(IntPtr.Zero);
                if (screenDc == IntPtr.Zero) return false;
                memDc = NativeMethods.CreateCompatibleDC(screenDc);
                if (memDc == IntPtr.Zero) return false;

                NativeMethods.BitmapInfoHeader header = new NativeMethods.BitmapInfoHeader();
                header.Size = (uint)System.Runtime.InteropServices.Marshal.SizeOf(typeof(NativeMethods.BitmapInfoHeader));
                header.Width = width;
                header.Height = -height; // top-down DIB
                header.Planes = 1;
                header.BitCount = 32;
                header.Compression = 0;

                IntPtr pixels;
                hBitmap = NativeMethods.CreateDIBSection(screenDc, ref header, 0, out pixels, IntPtr.Zero, 0);
                if (hBitmap == IntPtr.Zero || pixels == IntPtr.Zero) return false;
                oldBitmap = NativeMethods.SelectObject(memDc, hBitmap);

                bitmap = new Bitmap(width, height, width * 4, PixelFormat.Format32bppPArgb, pixels);
                graphics = Graphics.FromImage(bitmap);
                graphics.SmoothingMode = SmoothingMode.AntiAlias;
                graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

                surfaceScreenDc = screenDc;
                surfaceMemDc = memDc;
                surfaceHBitmap = hBitmap;
                surfaceOldBitmap = oldBitmap;
                surfaceBitmap = bitmap;
                surfaceGraphics = graphics;
                surfaceWidth = width;
                surfaceHeight = height;
                return true;
            }
            catch
            {
                if (graphics != null) graphics.Dispose();
                if (bitmap != null) bitmap.Dispose();
                if (oldBitmap != IntPtr.Zero && memDc != IntPtr.Zero) NativeMethods.SelectObject(memDc, oldBitmap);
                if (hBitmap != IntPtr.Zero) NativeMethods.DeleteObject(hBitmap);
                if (memDc != IntPtr.Zero) NativeMethods.DeleteDC(memDc);
                if (screenDc != IntPtr.Zero) NativeMethods.ReleaseDC(IntPtr.Zero, screenDc);
                return false;
            }
        }

        private void ReleaseSurface()
        {
            if (surfaceGraphics != null)
            {
                surfaceGraphics.Dispose();
                surfaceGraphics = null;
            }
            if (surfaceBitmap != null)
            {
                surfaceBitmap.Dispose();
                surfaceBitmap = null;
            }
            if (surfaceOldBitmap != IntPtr.Zero && surfaceMemDc != IntPtr.Zero)
            {
                NativeMethods.SelectObject(surfaceMemDc, surfaceOldBitmap);
                surfaceOldBitmap = IntPtr.Zero;
            }
            if (surfaceHBitmap != IntPtr.Zero)
            {
                NativeMethods.DeleteObject(surfaceHBitmap);
                surfaceHBitmap = IntPtr.Zero;
            }
            if (surfaceMemDc != IntPtr.Zero)
            {
                NativeMethods.DeleteDC(surfaceMemDc);
                surfaceMemDc = IntPtr.Zero;
            }
            if (surfaceScreenDc != IntPtr.Zero)
            {
                NativeMethods.ReleaseDC(IntPtr.Zero, surfaceScreenDc);
                surfaceScreenDc = IntPtr.Zero;
            }
            surfaceWidth = 0;
            surfaceHeight = 0;
        }

        private static bool AreAnimationsEnabled()
        {
            try
            {
                bool enabled = true;
                if (NativeMethods.SystemParametersInfo(NativeMethods.SPI_GETCLIENTAREAANIMATION, 0, ref enabled, 0))
                    return enabled;
            }
            catch { }
            return true;
        }

        private void SetExpanded(bool value, bool immediate = false)
        {
            if (!immediate && expanded == value) return;
            expanded = value;
            hoverRow = -1;
            hoverClose = false;
            hoverStrip = false;
            double target = value ? 1.0 : 0.0;
            if (immediate || !ShouldBeVisible() || !AreAnimationsEnabled())
            {
                animTimer.Stop();
                animClock.Stop();
                SetHighResTimer(false);
                expandProgress = target;
                animStartProgress = target;
                animTargetProgress = target;
                if (ShouldBeVisible())
                {
                    RenderLayered();
                    if (value) EnsureTopMost(false);
                }
                return;
            }
            animStartProgress = expandProgress;
            animTargetProgress = target;
            animDurationMs = value ? ExpandDurationMs : CollapseDurationMs;
            animClock.Restart();
            SetHighResTimer(true);
            if (!animTimer.Enabled) animTimer.Start();
            if (value) EnsureTopMost(false);
        }

        private void OnAnimationTick()
        {
            if (!ShouldBeVisible())
            {
                animTimer.Stop();
                animClock.Stop();
                SetHighResTimer(false);
                expandProgress = animTargetProgress;
                return;
            }
            double elapsed = animClock.Elapsed.TotalMilliseconds;
            double t = animDurationMs > 0 ? Math.Min(1.0, Math.Max(0.0, elapsed / animDurationMs)) : 1.0;
            double easedT = EaseOutCubic(t);
            expandProgress = animStartProgress + (animTargetProgress - animStartProgress) * easedT;
            if (t >= 1.0)
            {
                expandProgress = animTargetProgress;
                animTimer.Stop();
                animClock.Stop();
                SetHighResTimer(false);
            }
            RenderLayered();
        }

        private static double EaseOutCubic(double t)
        {
            double clamped = Math.Max(0.0, Math.Min(1.0, t));
            double inv = 1.0 - clamped;
            return 1.0 - inv * inv * inv;
        }

        private Screen CurrentScreen()
        {
            if (!String.IsNullOrEmpty(screenDeviceName))
            {
                foreach (Screen screen in Screen.AllScreens)
                {
                    if (String.Equals(screen.DeviceName, screenDeviceName, StringComparison.OrdinalIgnoreCase))
                        return screen;
                }
            }
            return Screen.PrimaryScreen;
        }

        private double CurrentDpiScale()
        {
            return DisplayScale.GetDpiScaleForScreen(CurrentScreen());
        }

        private int Px(int logical, double scale)
        {
            return Math.Max(1, (int)Math.Round(logical * scale));
        }

        private int CurrentHitWidth()
        {
            return activeVisualBounds.Width > 0
                ? activeVisualBounds.Width
                : (currentBounds.Width > 0
                    ? currentBounds.Width
                    : Px(expanded ? ExpandedLogicalWidth : CollapsedLogicalWidth, CurrentDpiScale()));
        }

        private bool CursorInsideWindow()
        {
            if (activeVisualBounds.Width > 0 && activeVisualBounds.Height > 0)
                return activeVisualBounds.Contains(Cursor.Position);
            return currentBounds.Width > 0 && currentBounds.Height > 0
                ? currentBounds.Contains(Cursor.Position)
                : Bounds.Contains(Cursor.Position);
        }

        private Rectangle ComputeTargetBounds(double scale, bool useExpandedCanvas)
        {
            if (dragging && dragCurrentBounds.Width > 0 && dragCurrentBounds.Height > 0)
                return dragCurrentBounds;
            Rectangle area = CurrentScreen().WorkingArea;
            int width = Px(useExpandedCanvas ? ExpandedLogicalWidth : CollapsedLogicalWidth, scale);
            int height = Px(useExpandedCanvas ? ExpandedHeightLogical() : CollapsedLogicalHeight, scale);
            int x = dockSide == "left" ? area.Left : area.Right - width;
            int availableY = Math.Max(0, area.Height - height);
            int centerOffset = (int)Math.Round(Clamp(yRatio, MinYRatio, MaxYRatio) * area.Height) - height / 2;
            int y = area.Top + Math.Max(0, Math.Min(availableY, centerOffset));
            return new Rectangle(x, y, width, height);
        }

        private void RenderLayered()
        {
            if (disposed || !IsHandleCreated) return;
            double scale = CurrentDpiScale();
            double progress = dragging ? 0.0 : Math.Max(0.0, Math.Min(1.0, expandProgress));
            bool useExpandedCanvas = !dragging && (animTimer.Enabled || progress > 0.0);
            Rectangle targetBounds = ComputeTargetBounds(scale, useExpandedCanvas);
            if (targetBounds.Width <= 0 || targetBounds.Height <= 0) return;

            int expandedHLogical = ExpandedHeightLogical();
            int visW;
            int visH;
            int visX;
            int visY;
            if (useExpandedCanvas)
            {
                visW = Math.Max(1, (int)Math.Round((CollapsedLogicalWidth + (ExpandedLogicalWidth - CollapsedLogicalWidth) * progress) * scale));
                visH = Math.Max(1, (int)Math.Round((CollapsedLogicalHeight + (expandedHLogical - CollapsedLogicalHeight) * progress) * scale));
                visW = Math.Min(targetBounds.Width, visW);
                visH = Math.Min(targetBounds.Height, visH);
                visX = dockSide == "left" ? 0 : targetBounds.Width - visW;
                visY = (targetBounds.Height - visH) / 2;
            }
            else
            {
                visW = targetBounds.Width;
                visH = targetBounds.Height;
                visX = 0;
                visY = 0;
            }

            if (!EnsureSurface(targetBounds.Width, targetBounds.Height)) return;
            EnsureFonts(scale);

            Graphics g = surfaceGraphics;
            g.ResetTransform();
            g.ResetClip();
            g.Clear(Color.Transparent);
            DrawAnimatedCapsule(g, targetBounds.Width, targetBounds.Height, visX, visY, visW, visH, scale, progress);
            NativeMethods.GdiFlush();

            NativeMethods.NativePoint dstPoint = new NativeMethods.NativePoint { X = targetBounds.Left, Y = targetBounds.Top };
            NativeMethods.NativeSize size = new NativeMethods.NativeSize { Width = targetBounds.Width, Height = targetBounds.Height };
            NativeMethods.NativePoint srcPoint = new NativeMethods.NativePoint { X = 0, Y = 0 };
            NativeMethods.BlendFunction blend = new NativeMethods.BlendFunction
            {
                BlendOp = NativeMethods.AC_SRC_OVER,
                BlendFlags = 0,
                SourceConstantAlpha = 255,
                AlphaFormat = NativeMethods.AC_SRC_ALPHA
            };
            if (NativeMethods.UpdateLayeredWindow(Handle, surfaceScreenDc, ref dstPoint, ref size, surfaceMemDc, ref srcPoint, 0, ref blend, NativeMethods.ULW_ALPHA))
            {
                currentBounds = targetBounds;
                activeVisualBounds = new Rectangle(targetBounds.Left + visX, targetBounds.Top + visY, visW, visH);
            }
        }

        private void DrawAnimatedCapsule(Graphics g, int canvasW, int canvasH, int visX, int visY, int visW, int visH, double scale, double progress)
        {
            float radius = (float)((6.0 + 8.0 * progress) * scale);
            RectangleF bodyRect = new RectangleF(
                visX + (dockSide == "left" ? -1f : 0.5f),
                visY + 0.5f,
                Math.Max(1f, visW - 0.5f),
                Math.Max(1f, visH - 1f));
            using (GraphicsPath path = CreateEdgeRoundedPath(bodyRect, radius, dockSide == "left"))
            {
                Color bgBase = BlendAlpha(theme.Surface, (int)Math.Round((hoverStrip && progress < 0.05 ? 18 : 0) + 12 * progress));
                using (SolidBrush brush = new SolidBrush(bgBase))
                    g.FillPath(brush, path);

                Color stripBorder = statusKind == FloatingCapsuleStatusKind.Recording
                    ? Color.FromArgb(165, 239, 68, 68)
                    : Color.FromArgb(150, theme.Accent.R, theme.Accent.G, theme.Accent.B);
                Color border = LerpColor(stripBorder, theme.Border, progress);
                using (Pen pen = new Pen(border, Math.Max(1f, (float)scale)))
                    g.DrawPath(pen, path);

                Region previousClip = g.Clip;
                g.SetClip(path);
                try
                {
                    if (progress < 0.30)
                    {
                        double stripAlpha = 1.0 - progress / 0.30;
                        g.TranslateTransform(visX, visY);
                        try { DrawCollapsedStripContent(g, visW, visH, scale, stripAlpha); }
                        finally { g.TranslateTransform(-visX, -visY); }
                    }
                    if (progress > 0.16)
                    {
                        double contentAlpha = Math.Min(1.0, (progress - 0.16) / 0.84);
                        float slideMag = (float)((1.0 - contentAlpha) * 10.0 * scale);
                        float slideX = dockSide == "left" ? -slideMag : slideMag;
                        int cardW = canvasW;
                        int cardOriginX = dockSide == "left" ? 0 : canvasW - cardW;
                        float cardOriginY = (canvasH - Px(ExpandedHeightLogical(), scale)) * 0.5f;
                        g.TranslateTransform(cardOriginX + slideX, cardOriginY);
                        try { DrawExpandedCardContent(g, cardW, scale, contentAlpha); }
                        finally { g.TranslateTransform(-(cardOriginX + slideX), -cardOriginY); }
                    }
                }
                finally
                {
                    g.Clip = previousClip;
                }
            }
        }

        private void DrawCollapsedStripContent(Graphics g, int width, int height, double scale, double opacity)
        {
            float dotSize = Math.Max(5f, 6f * (float)scale);
            float dotX = (width - dotSize) * 0.5f + (dockSide == "left" ? -0.5f : 0.5f);
            float dotY = 10f * (float)scale;
            Color dotColor = StatusColor();
            int baseDotAlpha = statusKind == FloatingCapsuleStatusKind.Recording
                ? (int)Math.Round(120 + 135 * (0.5 + 0.5 * Math.Sin(pulsePhase)))
                : statusKind == FloatingCapsuleStatusKind.Analyzing
                    ? (int)Math.Round(140 + 115 * (0.5 + 0.5 * Math.Sin(pulsePhase * 1.15)))
                    : 255;
            using (SolidBrush dotBrush = new SolidBrush(WithAlpha(dotColor, baseDotAlpha / 255.0 * opacity)))
                g.FillEllipse(dotBrush, dotX, dotY, dotSize, dotSize);

            float barW = Math.Max(2.5f, 3f * (float)scale);
            float barH = Math.Max(18f, 28f * (float)scale);
            float barX = (width - barW) * 0.5f + (dockSide == "left" ? -0.5f : 0.5f);
            float barY = height - barH - 11f * (float)scale;
            RectangleF barRect = new RectangleF(barX, barY, barW, barH);
            using (GraphicsPath barPath = CreateRoundedPath(barRect, barW * 0.5f))
            {
                double baseBarAlpha = (statusKind == FloatingCapsuleStatusKind.Idle ? 215.0 : 245.0) / 255.0;
                using (SolidBrush barBrush = new SolidBrush(WithAlpha(theme.Accent, baseBarAlpha * opacity)))
                    g.FillPath(barBrush, barPath);
            }
        }

        private void DrawExpandedCardContent(Graphics g, int width, double scale, double opacity)
        {
            float padX = 12f * (float)scale;
            float headerH = HeaderLogicalHeight * (float)scale;

            // 顶部状态点
            float dotSize = 7f * (float)scale;
            float dotY = (headerH - dotSize) * 0.5f;
            Color dotColor = StatusColor();
            double baseDotAlpha = statusKind == FloatingCapsuleStatusKind.Recording
                ? (120 + 135 * (0.5 + 0.5 * Math.Sin(pulsePhase))) / 255.0
                : statusKind == FloatingCapsuleStatusKind.Analyzing
                    ? (140 + 115 * (0.5 + 0.5 * Math.Sin(pulsePhase * 1.15))) / 255.0
                    : 1.0;
            using (SolidBrush dotBrush = new SolidBrush(WithAlpha(dotColor, baseDotAlpha * opacity)))
                g.FillEllipse(dotBrush, padX, dotY, dotSize, dotSize);

            // 状态文本
            using (SolidBrush textBrush = new SolidBrush(WithAlpha(theme.Text, opacity)))
            using (StringFormat format = new StringFormat { LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            {
                RectangleF labelRect = new RectangleF(padX + dotSize + 7f * (float)scale, 0, Math.Max(1f, width - padX * 2f - dotSize - 30f * (float)scale), headerH);
                g.DrawString(statusLabel, cachedHeaderFont, textBrush, labelRect, format);
            }

            // 右上角收起按钮 ×
            RectangleF closeRect = CloseButtonRect(width, scale);
            if (hoverClose)
            {
                using (GraphicsPath closeBg = CreateRoundedPath(closeRect, 6f * (float)scale))
                using (SolidBrush brush = new SolidBrush(WithAlpha(theme.HoverBg, opacity)))
                    g.FillPath(brush, closeBg);
            }
            float cx = closeRect.Left + closeRect.Width * 0.5f;
            float cy = closeRect.Top + closeRect.Height * 0.5f;
            float arm = 3.8f * (float)scale;
            using (Pen closePen = new Pen(WithAlpha(hoverClose ? theme.Text : theme.MutedText, opacity), Math.Max(1.3f, 1.4f * (float)scale)))
            {
                closePen.StartCap = LineCap.Round;
                closePen.EndCap = LineCap.Round;
                g.DrawLine(closePen, cx - arm, cy - arm, cx + arm, cy + arm);
                g.DrawLine(closePen, cx - arm, cy + arm, cx + arm, cy - arm);
            }

            // 分隔线
            float dividerY = headerH + 0.5f;
            using (Pen divider = new Pen(WithAlpha(theme.Border, opacity), Math.Max(1f, (float)scale)))
                g.DrawLine(divider, padX - 2f * (float)scale, dividerY, width - padX + 2f * (float)scale, dividerY);

            // 动态快捷入口行
            CapsuleAction[] actions = GetActiveActions();
            using (SolidBrush rowText = new SolidBrush(WithAlpha(theme.Text, opacity)))
            using (StringFormat format = new StringFormat { LineAlignment = StringAlignment.Center, FormatFlags = StringFormatFlags.NoWrap })
            {
                for (int i = 0; i < actions.Length; i++)
                {
                    RectangleF rowRect = ActionRowRect(i, width, scale);
                    if (hoverRow == i)
                    {
                        using (GraphicsPath hoverPath = CreateRoundedPath(rowRect, 8f * (float)scale))
                        using (SolidBrush hoverBrush = new SolidBrush(WithAlpha(theme.HoverBg, opacity)))
                            g.FillPath(hoverBrush, hoverPath);
                    }
                    float iconSize = 15f * (float)scale;
                    float iconX = rowRect.Left + 10f * (float)scale;
                    float iconY = rowRect.Top + (rowRect.Height - iconSize) * 0.5f;
                    DrawActionIcon(g, actions[i].Id, new RectangleF(iconX, iconY, iconSize, iconSize), WithAlpha(theme.Accent, opacity), (float)scale);

                    RectangleF textRect = new RectangleF(iconX + iconSize + 10f * (float)scale, rowRect.Top, Math.Max(1f, rowRect.Width - iconSize - 26f * (float)scale), rowRect.Height);
                    g.DrawString(actions[i].Label, cachedRowFont, rowText, textRect, format);
                }
            }
        }

        private RectangleF CloseButtonRect(int width, double scale)
        {
            float size = 22f * (float)scale;
            float top = (HeaderLogicalHeight * (float)scale - size) * 0.5f;
            float left = width - size - 8f * (float)scale;
            return new RectangleF(left, top, size, size);
        }

        private RectangleF ActionRowRect(int index, int width, double scale)
        {
            float padX = 8f * (float)scale;
            float top = (RowsTopLogical + index * RowLogicalHeight) * (float)scale;
            float h = (RowLogicalHeight - 2) * (float)scale;
            return new RectangleF(padX, top, width - padX * 2f, h);
        }

        private static void DrawActionIcon(Graphics g, int index, RectangleF r, Color color, float scale)
        {
            float stroke = Math.Max(1.3f, 1.5f * scale);
            using (Pen pen = new Pen(color, stroke))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                pen.LineJoin = LineJoin.Round;

                if (index == 0)
                {
                    // 截图框 + 中心圆
                    float c = r.Width * 0.25f;
                    g.DrawLines(pen, new[] { new PointF(r.Left, r.Top + c), new PointF(r.Left, r.Top), new PointF(r.Left + c, r.Top) });
                    g.DrawLines(pen, new[] { new PointF(r.Right - c, r.Top), new PointF(r.Right, r.Top), new PointF(r.Right, r.Top + c) });
                    g.DrawLines(pen, new[] { new PointF(r.Right, r.Bottom - c), new PointF(r.Right, r.Bottom), new PointF(r.Right - c, r.Bottom) });
                    g.DrawLines(pen, new[] { new PointF(r.Left + c, r.Bottom), new PointF(r.Left, r.Bottom), new PointF(r.Left, r.Bottom - c) });
                    float cr = r.Width * 0.22f;
                    g.DrawEllipse(pen, r.Left + r.Width * 0.5f - cr, r.Top + r.Height * 0.5f - cr, cr * 2f, cr * 2f);
                }
                else if (index == 1)
                {
                    // 剪贴板
                    RectangleF board = new RectangleF(r.Left + r.Width * 0.14f, r.Top + r.Height * 0.18f, r.Width * 0.72f, r.Height * 0.76f);
                    using (GraphicsPath bp = CreateRoundedPath(board, 2f * scale))
                        g.DrawPath(pen, bp);
                    RectangleF clip = new RectangleF(r.Left + r.Width * 0.30f, r.Top + r.Height * 0.06f, r.Width * 0.40f, r.Height * 0.22f);
                    using (GraphicsPath cp = CreateRoundedPath(clip, 1.5f * scale))
                        g.DrawPath(pen, cp);
                    g.DrawLine(pen, r.Left + r.Width * 0.32f, r.Top + r.Height * 0.52f, r.Right - r.Width * 0.32f, r.Top + r.Height * 0.52f);
                    g.DrawLine(pen, r.Left + r.Width * 0.32f, r.Top + r.Height * 0.72f, r.Right - r.Width * 0.42f, r.Top + r.Height * 0.72f);
                }
                else if (index == 2)
                {
                    // AI 星芒
                    float cx = r.Left + r.Width * 0.5f;
                    float cy = r.Top + r.Height * 0.5f;
                    float outer = r.Width * 0.48f;
                    float inner = r.Width * 0.16f;
                    PointF[] star = new[]
                    {
                        new PointF(cx, cy - outer),
                        new PointF(cx + inner, cy - inner),
                        new PointF(cx + outer, cy),
                        new PointF(cx + inner, cy + inner),
                        new PointF(cx, cy + outer),
                        new PointF(cx - inner, cy + inner),
                        new PointF(cx - outer, cy),
                        new PointF(cx - inner, cy - inner)
                    };
                    g.DrawPolygon(pen, star);
                }
                else
                {
                    // 主窗口
                    RectangleF frame = new RectangleF(r.Left + r.Width * 0.08f, r.Top + r.Height * 0.14f, r.Width * 0.84f, r.Height * 0.72f);
                    using (GraphicsPath fp = CreateRoundedPath(frame, 2.2f * scale))
                        g.DrawPath(pen, fp);
                    g.DrawLine(pen, frame.Left, frame.Top + frame.Height * 0.32f, frame.Right, frame.Top + frame.Height * 0.32f);
                    g.DrawLine(pen, frame.Left + frame.Width * 0.30f, frame.Top + frame.Height * 0.65f, frame.Right - frame.Width * 0.25f, frame.Top + frame.Height * 0.65f);
                }
            }
        }

        private Color StatusColor()
        {
            switch (statusKind)
            {
                case FloatingCapsuleStatusKind.Recording: return Color.FromArgb(239, 68, 68);
                case FloatingCapsuleStatusKind.Analyzing: return theme.Accent;
                case FloatingCapsuleStatusKind.PendingConfirmation: return Color.FromArgb(245, 158, 11);
                default: return Color.FromArgb(34, 197, 94);
            }
        }

        private static string DefaultLabelFor(FloatingCapsuleStatusKind kind)
        {
            switch (kind)
            {
                case FloatingCapsuleStatusKind.Recording: return "录屏进行中";
                case FloatingCapsuleStatusKind.Analyzing: return "AI 分析中";
                case FloatingCapsuleStatusKind.PendingConfirmation: return "待回显";
                default: return "Iris 就绪";
            }
        }

        private int HitTestRow(Point local, double scale)
        {
            CapsuleAction[] actions = GetActiveActions();
            int hitWidth = CurrentHitWidth();
            for (int i = 0; i < actions.Length; i++)
            {
                if (ActionRowRect(i, hitWidth, scale).Contains(local)) return i;
            }
            return -1;
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            collapseTimer.Stop();
            if (!expanded && !dragging && !contextMenuOpen)
            {
                hoverStrip = true;
                RenderLayered();
                expandTimer.Stop();
                expandTimer.Start();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            expandTimer.Stop();
            hoverStrip = false;
            hoverRow = -1;
            hoverClose = false;
            if (!expanded)
            {
                if (ShouldBeVisible()) RenderLayered();
            }
            else if (!contextMenuOpen && !dragging)
            {
                collapseTimer.Stop();
                collapseTimer.Start();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Right)
            {
                menu.Show(Cursor.Position);
                return;
            }
            if (e.Button != MouseButtons.Left) return;

            double scale = CurrentDpiScale();
            if (expanded && expandProgress >= 0.75)
            {
                if (CloseButtonRect(CurrentHitWidth(), scale).Contains(e.Location))
                {
                    SetExpanded(false);
                    return;
                }
                int row = HitTestRow(e.Location, scale);
                if (row >= 0)
                {
                    CapsuleAction[] actions = GetActiveActions();
                    if (row < actions.Length)
                    {
                        pointerDown = false;
                        TriggerAction(actions[row].Id);
                        return;
                    }
                }
                pointerDownOnHeader = e.Y <= HeaderLogicalHeight * scale;
            }
            else if (expanded)
            {
                pointerDownOnHeader = false;
            }
            else
            {
                pointerDownOnHeader = true;
            }

            if (pointerDownOnHeader)
            {
                pointerDown = true;
                dragging = false;
                dragStartCursor = Cursor.Position;
                dragOffsetX = e.X;
                dragOffsetY = e.Y;
                Capture = true;
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            double scale = CurrentDpiScale();

            if (pointerDown)
            {
                Point cursor = Cursor.Position;
                if (!dragging)
                {
                    int dx = cursor.X - dragStartCursor.X;
                    int dy = cursor.Y - dragStartCursor.Y;
                    if (dx * dx + dy * dy >= DragThresholdPixels * DragThresholdPixels)
                    {
                        dragging = true;
                        expandTimer.Stop();
                        collapseTimer.Stop();
                        SetExpanded(false, true);
                        dragOffsetX = Px(CollapsedLogicalWidth, scale) / 2;
                        dragOffsetY = Px(CollapsedLogicalHeight, scale) / 2;
                    }
                }
                if (dragging)
                {
                    int w = Px(CollapsedLogicalWidth, scale);
                    int h = Px(CollapsedLogicalHeight, scale);
                    dragCurrentBounds = new Rectangle(cursor.X - dragOffsetX, cursor.Y - dragOffsetY, w, h);
                    RenderLayered();
                }
                return;
            }

            if (expanded && expandProgress >= 0.75)
            {
                int nextRow = HitTestRow(e.Location, scale);
                bool nextClose = CloseButtonRect(CurrentHitWidth(), scale).Contains(e.Location);
                if (nextRow != hoverRow || nextClose != hoverClose)
                {
                    hoverRow = nextRow;
                    hoverClose = nextClose;
                    RenderLayered();
                }
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (!pointerDown) return;
            pointerDown = false;
            Capture = false;
            if (dragging)
            {
                Point cursor = Cursor.Position;
                dragging = false;
                dragCurrentBounds = Rectangle.Empty;
                Screen targetScreen = Screen.FromPoint(cursor);
                Rectangle area = targetScreen.WorkingArea;
                dockSide = cursor.X < area.Left + area.Width / 2 ? "left" : "right";
                screenDeviceName = targetScreen.DeviceName;
                double ratio = area.Height > 0 ? (cursor.Y - area.Top) / (double)area.Height : 0.46;
                yRatio = Clamp(ratio, MinYRatio, MaxYRatio);
                if (onDockChanged != null) onDockChanged(dockSide, yRatio, screenDeviceName);
                RenderLayered();
                EnsureTopMost(false);
            }
            else if (!expanded)
            {
                expandTimer.Stop();
                SetExpanded(true);
            }
            else if (pointerDownOnHeader &&
                statusKind == FloatingCapsuleStatusKind.PendingConfirmation &&
                onOpenSubmissionRecords != null)
            {
                SetExpanded(false);
                if (IsHandleCreated && !disposed)
                {
                    try { BeginInvoke(new Action(delegate { if (!disposed) onOpenSubmissionRecords(); })); }
                    catch { }
                }
                else
                {
                    onOpenSubmissionRecords();
                }
            }
        }

        private void TriggerAction(int actionId)
        {
            pointerDown = false;
            dragging = false;
            Capture = false;
            SetExpanded(false);
            Action target = null;
            if (actionId == 0) target = onScreenshot;
            else if (actionId == 1) target = onClipboard;
            else if (actionId == 2) target = onAiSubmission;
            else if (actionId == 3) target = onToggleMainWindow;
            if (target == null) return;
            if (IsHandleCreated && !disposed)
            {
                try { BeginInvoke(new Action(delegate { if (!disposed) target(); })); }
                catch { }
            }
            else
            {
                target();
            }
        }

        private void CheckFullscreenOcclusion()
        {
            if (disposed || !enabled || screenshotHidden || dragging) return;
            bool shouldHide = IsOtherAppFullscreen();
            if (shouldHide != fullscreenHidden)
            {
                fullscreenHidden = shouldHide;
                if (shouldHide)
                {
                    expandTimer.Stop();
                    collapseTimer.Stop();
                    SetExpanded(false, true);
                }
                SyncVisibilityAndRender();
                return;
            }
            if (ShouldBeVisible() && Visible && !contextMenuOpen) EnsureTopMost(false);
        }

        private static bool IsOtherAppFullscreen()
        {
            try
            {
                int state;
                if (NativeMethods.SHQueryUserNotificationState(out state) == 0 &&
                    (state == NativeMethods.QUNS_RUNNING_D3D_FULL_SCREEN ||
                     state == NativeMethods.QUNS_PRESENTATION_MODE))
                {
                    return true;
                }
            }
            catch { }
            return false;
        }

        private void OnDisplaySettingsChanged(object sender, EventArgs e)
        {
            if (disposed) return;
            Action refresh = delegate { if (!disposed && ShouldBeVisible()) RenderLayered(); };
            if (IsHandleCreated && InvokeRequired)
            {
                try { BeginInvoke(refresh); } catch { }
            }
            else
            {
                refresh();
            }
        }

        private static GraphicsPath CreateRoundedPath(RectangleF rect, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(Math.Min(rect.Width, rect.Height), radius * 2f);
            if (d <= 0.1f)
            {
                path.AddRectangle(rect);
                return path;
            }
            path.AddArc(rect.Left, rect.Top, d, d, 180, 90);
            path.AddArc(rect.Right - d, rect.Top, d, d, 270, 90);
            path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
            path.AddArc(rect.Left, rect.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static GraphicsPath CreateEdgeRoundedPath(RectangleF rect, float radius, bool dockLeft)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(Math.Min(rect.Width, rect.Height), radius * 2f);
            if (d <= 0.1f)
            {
                path.AddRectangle(rect);
                return path;
            }
            if (dockLeft)
            {
                path.AddLine(rect.Left, rect.Top, rect.Right - d * 0.5f, rect.Top);
                path.AddArc(rect.Right - d, rect.Top, d, d, 270, 90);
                path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
                path.AddLine(rect.Right - d * 0.5f, rect.Bottom, rect.Left, rect.Bottom);
            }
            else
            {
                path.AddArc(rect.Left, rect.Top, d, d, 180, 90);
                path.AddLine(rect.Left + d * 0.5f, rect.Top, rect.Right, rect.Top);
                path.AddLine(rect.Right, rect.Top, rect.Right, rect.Bottom);
                path.AddLine(rect.Right, rect.Bottom, rect.Left + d * 0.5f, rect.Bottom);
                path.AddArc(rect.Left, rect.Bottom - d, d, d, 90, 90);
            }
            path.CloseFigure();
            return path;
        }

        private static Color WithAlpha(Color color, double opacity)
        {
            int a = (int)Math.Round(color.A * Math.Max(0.0, Math.Min(1.0, opacity)));
            return Color.FromArgb(a, color.R, color.G, color.B);
        }

        private static Color LerpColor(Color from, Color to, double t)
        {
            double c = Math.Max(0.0, Math.Min(1.0, t));
            return Color.FromArgb(
                (int)Math.Round(from.A + (to.A - from.A) * c),
                (int)Math.Round(from.R + (to.R - from.R) * c),
                (int)Math.Round(from.G + (to.G - from.G) * c),
                (int)Math.Round(from.B + (to.B - from.B) * c));
        }

        private static Color BlendAlpha(Color color, int delta)
        {
            int a = Math.Max(0, Math.Min(255, color.A + delta));
            return Color.FromArgb(a, color.R, color.G, color.B);
        }

        private static double Clamp(double value, double min, double max)
        {
            if (Double.IsNaN(value) || Double.IsInfinity(value)) return min;
            return Math.Max(min, Math.Min(max, value));
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed)
            {
                disposed = true;
                if (displayEventsSubscribed)
                {
                    SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
                    displayEventsSubscribed = false;
                }
                expandTimer.Stop();
                expandTimer.Dispose();
                collapseTimer.Stop();
                collapseTimer.Dispose();
                pulseTimer.Stop();
                pulseTimer.Dispose();
                fullscreenTimer.Stop();
                fullscreenTimer.Dispose();
                animTimer.Stop();
                animTimer.Dispose();
                animClock.Stop();
                SetHighResTimer(false);
                ReleaseSurface();
                DisposeFonts();
                menu.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}

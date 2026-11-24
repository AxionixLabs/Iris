using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    internal sealed class SeparateModeFloatingForm : Form
    {
        private readonly Action showDetails;
        private readonly Font titleFont;
        private readonly Font bodyFont;
        private readonly Font detailFont;
        private readonly Timer autoHideTimer;
        private string deviceName = "等待设备连接";
        private string captureStatus = "未连接设备";
        private Color accent = Color.FromArgb(222, 118, 34);
        private bool modeEnabled;
        private bool hiddenByUser;
        private bool closeHovered;
        private bool detailHovered;

        internal SeparateModeFloatingForm(Action detailsAction)
        {
            showDetails = detailsAction;
            Text = "DeskFlow 分离模式";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ClientSize = new Size(336, 104);
            MinimumSize = ClientSize;
            MaximumSize = ClientSize;
            ShowInTaskbar = false;
            TopMost = true;
            BackColor = Color.FromArgb(21, 22, 24);
            ForeColor = Color.White;
            Opacity = 0.97;
            AutoScaleMode = AutoScaleMode.Dpi;
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            titleFont = new Font("Microsoft YaHei UI", 11.5f, FontStyle.Bold, GraphicsUnit.Point);
            bodyFont = new Font("Microsoft YaHei UI", 9.0f, FontStyle.Regular, GraphicsUnit.Point);
            detailFont = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Underline, GraphicsUnit.Point);
            autoHideTimer = new Timer { Interval = 5000 };
            autoHideTimer.Tick += AutoHideTimerTick;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                const int DropShadow = 0x00020000;
                CreateParams value = base.CreateParams;
                value.ClassStyle |= DropShadow;
                return value;
            }
        }

        internal void EnableMode(Form anchor)
        {
            modeEnabled = true;
            hiddenByUser = false;
            PositionNearTopRight(anchor);
            if (!Visible) Show();
            BringToFront();
            RestartAutoHideTimer();
            Invalidate();
        }

        internal void DisableMode()
        {
            modeEnabled = false;
            hiddenByUser = false;
            autoHideTimer.Stop();
            Hide();
        }

        internal void ShowFromTray(Form anchor)
        {
            if (!modeEnabled) return;
            hiddenByUser = false;
            PositionNearTopRight(anchor);
            if (!Visible) Show();
            BringToFront();
            RestartAutoHideTimer();
            Invalidate();
        }

        internal void Dismiss()
        {
            hiddenByUser = true;
            autoHideTimer.Stop();
            Hide();
        }

        internal void UpdateDevice(string name, string durationText, string accentColor)
        {
            deviceName = String.IsNullOrWhiteSpace(name) ? "等待设备连接" : name.Trim();
            captureStatus = String.IsNullOrWhiteSpace(durationText) ? "未连接设备" : durationText.Trim();
            try
            {
                if (!String.IsNullOrWhiteSpace(accentColor)) accent = ColorTranslator.FromHtml(accentColor);
            }
            catch { }
            if (modeEnabled && !hiddenByUser && !Visible) Show();
            if (modeEnabled && !hiddenByUser) RestartAutoHideTimer();
            Invalidate();
        }

        internal bool SuspendForScreenshot()
        {
            bool wasVisible = Visible;
            autoHideTimer.Stop();
            if (wasVisible) Hide();
            return wasVisible;
        }

        internal void ResumeAfterScreenshot(bool wasVisible, Form anchor)
        {
            if (!wasVisible || !modeEnabled || hiddenByUser) return;
            PositionNearTopRight(anchor);
            Show();
            BringToFront();
            RestartAutoHideTimer();
        }

        protected override void OnResize(EventArgs eventArgs)
        {
            base.OnResize(eventArgs);
            using (GraphicsPath path = RoundedRectangle(new Rectangle(0, 0, Width, Height), 9))
                Region = new Region(path);
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            Graphics graphics = args.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.Clear(BackColor);

            using (Pen border = new Pen(Color.FromArgb(83, 88, 94)))
            using (GraphicsPath outline = RoundedRectangle(new Rectangle(0, 0, Width - 1, Height - 1), 9))
                graphics.DrawPath(border, outline);

            Rectangle titleBounds = new Rectangle(15, 12, Width - 60, 27);
            TextRenderer.DrawText(graphics, deviceName, titleFont, titleBounds, Color.FromArgb(245, 246, 248),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis |
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);

            DrawCaptureIcon(graphics, new Point(22, 61), true);
            TextRenderer.DrawText(graphics, captureStatus, bodyFont,
                new Rectangle(40, 49, Width - 56, 25), Color.FromArgb(238, 239, 242),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis |
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);

            Rectangle close = CloseBounds();
            if (closeHovered)
            {
                using (SolidBrush hover = new SolidBrush(Color.FromArgb(50, 255, 255, 255)))
                    graphics.FillEllipse(hover, close);
            }
            using (Pen closePen = new Pen(closeHovered ? Color.White : Color.FromArgb(148, 157, 170), 1.2f))
            {
                graphics.DrawLine(closePen, close.Left + 9, close.Top + 9, close.Right - 9, close.Bottom - 9);
                graphics.DrawLine(closePen, close.Right - 9, close.Top + 9, close.Left + 9, close.Bottom - 9);
            }

            Rectangle detail = DetailBounds();
            Color detailColor = detailHovered ? Color.White : Color.FromArgb(235, 237, 242);
            TextRenderer.DrawText(graphics, "查看详情 >", detailFont, detail, detailColor,
                TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding |
                TextFormatFlags.SingleLine);
        }

        protected override void OnMouseMove(MouseEventArgs args)
        {
            autoHideTimer.Stop();
            bool nextClose = CloseBounds().Contains(args.Location);
            bool nextDetail = DetailBounds().Contains(args.Location);
            if (nextClose != closeHovered || nextDetail != detailHovered)
            {
                closeHovered = nextClose;
                detailHovered = nextDetail;
                Cursor = nextClose || nextDetail ? Cursors.Hand : Cursors.Default;
                Invalidate();
            }
            base.OnMouseMove(args);
        }

        protected override void OnMouseEnter(EventArgs eventArgs)
        {
            autoHideTimer.Stop();
            base.OnMouseEnter(eventArgs);
        }

        protected override void OnMouseLeave(EventArgs eventArgs)
        {
            closeHovered = false;
            detailHovered = false;
            Cursor = Cursors.Default;
            RestartAutoHideTimer();
            Invalidate();
            base.OnMouseLeave(eventArgs);
        }

        protected override void OnMouseDown(MouseEventArgs args)
        {
            if (args.Button == MouseButtons.Left && !CloseBounds().Contains(args.Location) &&
                !DetailBounds().Contains(args.Location))
            {
                NativeMethods.ReleaseCapture();
                NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN,
                    new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
            }
            base.OnMouseDown(args);
        }

        protected override void OnMouseUp(MouseEventArgs args)
        {
            if (args.Button == MouseButtons.Left && CloseBounds().Contains(args.Location))
            {
                Dismiss();
            }
            else if (args.Button == MouseButtons.Left && DetailBounds().Contains(args.Location) && showDetails != null)
            {
                showDetails();
            }
            base.OnMouseUp(args);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                autoHideTimer.Stop();
                autoHideTimer.Dispose();
                titleFont.Dispose();
                bodyFont.Dispose();
                detailFont.Dispose();
            }
            base.Dispose(disposing);
        }

        private void DrawCaptureIcon(Graphics graphics, Point center, bool video)
        {
            using (Pen pen = new Pen(Color.FromArgb(160, 169, 180), 1.2f))
            using (SolidBrush fill = new SolidBrush(Color.FromArgb(78, 84, 91)))
            using (SolidBrush accentFill = new SolidBrush(accent))
            {
                graphics.FillEllipse(fill, center.X - 6, center.Y - 6, 12, 12);
                graphics.DrawEllipse(pen, center.X - 6, center.Y - 6, 12, 12);
                if (video)
                {
                    graphics.FillRectangle(accentFill, center.X - 3, center.Y - 2, 5, 4);
                    Point[] triangle =
                    {
                        new Point(center.X + 2, center.Y - 3), new Point(center.X + 5, center.Y),
                        new Point(center.X + 2, center.Y + 3)
                    };
                    graphics.FillPolygon(accentFill, triangle);
                }
                else graphics.FillEllipse(accentFill, center.X - 2, center.Y - 2, 4, 4);
            }
        }

        private void RestartAutoHideTimer()
        {
            if (!modeEnabled || hiddenByUser) return;
            if (IsPointerInside())
            {
                autoHideTimer.Stop();
                return;
            }
            autoHideTimer.Stop();
            autoHideTimer.Start();
        }

        private void AutoHideTimerTick(object sender, EventArgs eventArgs)
        {
            autoHideTimer.Stop();
            if (!modeEnabled || hiddenByUser) return;
            if (IsPointerInside()) return;
            Hide();
        }

        private bool IsPointerInside()
        {
            return IsHandleCreated && Bounds.Contains(Cursor.Position);
        }

        private void PositionNearTopRight(Form anchor)
        {
            Screen screen = anchor == null ? Screen.PrimaryScreen :
                anchor.WindowState == FormWindowState.Minimized
                    ? Screen.FromRectangle(anchor.RestoreBounds) : Screen.FromControl(anchor);
            Rectangle area = screen.WorkingArea;
            Location = new Point(area.Right - Width - 24, area.Bottom - Height - 24);
        }

        private Rectangle CloseBounds() { return new Rectangle(Width - 40, 8, 30, 30); }
        private Rectangle DetailBounds() { return new Rectangle(Width - 112, Height - 29, 103, 22); }

        private static GraphicsPath RoundedRectangle(Rectangle bounds, int radius)
        {
            int diameter = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
            path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
            path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static Color Lighten(Color color, int amount)
        {
            return Color.FromArgb(Math.Min(255, color.R + amount), Math.Min(255, color.G + amount),
                Math.Min(255, color.B + amount));
        }
    }
}

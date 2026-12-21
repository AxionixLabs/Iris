using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Iris.Native
{
    /// <summary>每张贴图独立持有选区位图，不依赖截图编辑器或主窗口的可见状态。</summary>
    internal sealed class PinnedScreenshotForm : Form
    {
        private readonly Bitmap image;
        private readonly ContextMenuStrip menu = new ContextMenuStrip();
        private readonly Button closeButton = new Button();
        private readonly Func<Color> themeSurface;
        private Point dragOffset;
        private bool dragging;
        private double zoom;

        internal static void ShowImage(string png, Rectangle desktop, double left, double top, double width,
            Func<Color> themeSurface)
        {
            if (!(width > 0 && width <= 1.001 && left >= -0.001 && left < 1 && top >= -0.001 && top < 1))
                throw new ArgumentException("选区位置无效");
            Bitmap bitmap = ScreenshotService.BitmapFromDataUrl(png);
            PinnedScreenshotForm pin = null;
            try
            {
                // WebView 中的历史截图可能被等比缩小，虚拟桌面左上角也可能是负坐标。
                Point position = new Point(desktop.Left + (int)Math.Round(left * desktop.Width),
                    desktop.Top + (int)Math.Round(top * desktop.Height));
                pin = new PinnedScreenshotForm(bitmap, position, desktop.Width * width / bitmap.Width, themeSurface);
                pin.Show();
            }
            catch
            {
                if (pin != null) pin.Dispose();
                else bitmap.Dispose();
                throw;
            }
        }

        private PinnedScreenshotForm(Bitmap bitmap, Point position, double initialZoom, Func<Color> themeSurface)
        {
            image = bitmap;
            this.themeSurface = themeSurface;
            Text = "Iris 贴图";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            TopMost = true;
            DoubleBuffered = true;
            Cursor = Cursors.SizeAll;
            zoom = initialZoom;
            Bounds = VisibleBounds(new Rectangle(position, ScaledSize()));
            menu.Items.Add("恢复原始大小", null, delegate { SetZoom(1, new Point(Width / 2, Height / 2)); });
            menu.Items.Add("关闭贴图", null, delegate { Close(); });
            ContextMenuStrip = menu;

            closeButton.Visible = false;
            closeButton.AccessibleName = "关闭贴图";
            closeButton.Cursor = Cursors.Hand;
            closeButton.FlatStyle = FlatStyle.Flat;
            closeButton.FlatAppearance.MouseOverBackColor = SystemColors.Highlight;
            closeButton.FlatAppearance.MouseDownBackColor = SystemColors.Highlight;
            closeButton.Paint += DrawCloseIcon;
            closeButton.Click += delegate { Close(); };
            closeButton.MouseLeave += HideCloseButtonOutside;
            Controls.Add(closeButton);
            MouseLeave += HideCloseButtonOutside;
            ClientSizeChanged += delegate { PositionCloseButton(); };
            PositionCloseButton();
        }

        private void PositionCloseButton()
        {
            int edge = Math.Min(ClientSize.Width, ClientSize.Height);
            int size = Math.Min(Math.Max(24, SystemInformation.CaptionButtonSize.Height), Math.Max(1, edge * 2 / 3));
            int inset = Math.Min(6, edge / 10);
            closeButton.Bounds = new Rectangle(ClientSize.Width - size - inset, inset, size, size);
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            if (closeButton.Visible) return;
            Color surface = SystemInformation.HighContrast ? SystemColors.Window : themeSurface();
            closeButton.BackColor = surface;
            closeButton.ForeColor = SystemInformation.HighContrast ? SystemColors.WindowText :
                (surface.GetBrightness() < 0.5f ? Color.White : Color.Black);
            closeButton.Visible = true;
        }

        private void HideCloseButtonOutside(object sender, EventArgs e)
        {
            // 鼠标从图片进入子按钮时，父窗口也会收到 MouseLeave。
            if (!ClientRectangle.Contains(PointToClient(Cursor.Position))) closeButton.Visible = false;
        }

        private void DrawCloseIcon(object sender, PaintEventArgs e)
        {
            int side = closeButton.ClientSize.Width;
            float near = side * 0.3f, far = side - near - 1;
            Color ink = closeButton.ClientRectangle.Contains(closeButton.PointToClient(Cursor.Position))
                ? SystemColors.HighlightText : closeButton.ForeColor;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (Pen pen = new Pen(ink, Math.Max(1.5f, side / 12f)))
            {
                e.Graphics.DrawLine(pen, near, near, far, far);
                e.Graphics.DrawLine(pen, near, far, far, near);
            }
        }

        private Size ScaledSize()
        {
            return new Size(Math.Max(1, (int)Math.Round(image.Width * zoom)),
                Math.Max(1, (int)Math.Round(image.Height * zoom)));
        }

        private static Rectangle VisibleBounds(Rectangle bounds)
        {
            Rectangle screen = Screen.FromRectangle(bounds).Bounds;
            int x = Math.Min(bounds.Width, 24), y = Math.Min(bounds.Height, 24);
            bounds.X = Math.Max(screen.Left + x - bounds.Width, Math.Min(bounds.X, screen.Right - x));
            bounds.Y = Math.Max(screen.Top + y - bounds.Height, Math.Min(bounds.Y, screen.Bottom - y));
            return bounds;
        }

        private void SetZoom(double value, Point anchor)
        {
            zoom = value;
            Size size = ScaledSize();
            Bounds = VisibleBounds(new Rectangle(
                Left + anchor.X - (int)Math.Round(anchor.X * (double)size.Width / Width),
                Top + anchor.Y - (int)Math.Round(anchor.Y * (double)size.Height / Height),
                size.Width, size.Height));
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            if (ClientSize == image.Size) e.Graphics.DrawImageUnscaled(image, Point.Empty);
            else
            {
                e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                e.Graphics.DrawImage(image, ClientRectangle);
            }
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            if (!dragging) SetZoom(Math.Max(0.05, Math.Min(8, zoom * Math.Pow(1.15, e.Delta / 120.0))), e.Location);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            dragOffset = e.Location;
            dragging = Capture = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (!dragging) return;
            Point position = PointToScreen(e.Location);
            position.Offset(-dragOffset.X, -dragOffset.Y);
            Location = VisibleBounds(new Rectangle(position, Size)).Location;
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            dragging = Capture = false;
            base.OnMouseUp(e);
        }

        protected override void OnMouseCaptureChanged(EventArgs e)
        {
            if (!Capture) dragging = false;
            base.OnMouseCaptureChanged(e);
        }

        protected override void OnMouseDoubleClick(MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left) Close();
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData != Keys.Escape) return base.ProcessCmdKey(ref msg, keyData);
            Close();
            return true;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                menu.Dispose();
                image.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}

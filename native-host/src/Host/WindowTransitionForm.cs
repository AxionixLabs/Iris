using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    internal sealed class WindowTransitionForm : Form
    {
        private Bitmap snapshot;
        private Bitmap backgroundSnapshot;
        private readonly RectangleF sourceFocus;
        private readonly RectangleF targetFocus;
        private double progress;

        internal WindowTransitionForm(Bitmap image, Rectangle bounds, bool topMost,
            RectangleF sourceFocusBounds, RectangleF targetFocusBounds)
        {
            if (image == null) throw new ArgumentNullException("image");
            snapshot = image;
            sourceFocus = sourceFocusBounds;
            targetFocus = targetFocusBounds;
            if (HasFocusBounds(sourceFocus) && HasFocusBounds(targetFocus))
            {
                backgroundSnapshot = (Bitmap)snapshot.Clone();
                using (Graphics graphics = Graphics.FromImage(backgroundSnapshot))
                using (SolidBrush fill = new SolidBrush(Color.FromArgb(16, 20, 28)))
                    graphics.FillRectangle(fill, Rectangle.Round(sourceFocus));
            }
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            Bounds = bounds;
            ShowInTaskbar = false;
            TopMost = topMost;
            BackColor = Color.FromArgb(20, 23, 34);
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        internal void SetProgress(double value)
        {
            progress = Math.Max(0, Math.Min(1, value));
            Invalidate();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                const int ToolWindow = 0x00000080;
                const int NoActivate = 0x08000000;
                CreateParams value = base.CreateParams;
                value.ExStyle |= ToolWindow | NoActivate;
                return value;
            }
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            if (snapshot == null) return;
            args.Graphics.CompositingMode = CompositingMode.SourceCopy;
            args.Graphics.CompositingQuality = CompositingQuality.HighSpeed;
            args.Graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
            args.Graphics.PixelOffsetMode = PixelOffsetMode.HighSpeed;
            args.Graphics.DrawImage(backgroundSnapshot ?? snapshot, ClientRectangle);
            if (backgroundSnapshot != null)
            {
                float eased = (float)(1.0 - Math.Pow(1.0 - progress, 3.0));
                RectangleF destination = new RectangleF(
                    Lerp(sourceFocus.X, targetFocus.X, eased),
                    Lerp(sourceFocus.Y, targetFocus.Y, eased),
                    Lerp(sourceFocus.Width, targetFocus.Width, eased),
                    Lerp(sourceFocus.Height, targetFocus.Height, eased));
                args.Graphics.CompositingMode = CompositingMode.SourceOver;
                args.Graphics.DrawImage(snapshot, destination, sourceFocus, GraphicsUnit.Pixel);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && snapshot != null)
            {
                snapshot.Dispose();
                snapshot = null;
            }
            if (disposing && backgroundSnapshot != null)
            {
                backgroundSnapshot.Dispose();
                backgroundSnapshot = null;
            }
            base.Dispose(disposing);
        }

        private static bool HasFocusBounds(RectangleF value)
        {
            return value.Width > 1 && value.Height > 1;
        }

        private static float Lerp(float start, float end, float progress)
        {
            return start + (end - start) * progress;
        }
    }
}

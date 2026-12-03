using System;
using System.Drawing;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    // A native child surface keeps the frozen desktop visible while WebView2
    // decodes the PNG below it. The parent HWND never needs another reveal.
    internal sealed class ScreenshotPreviewControl : Control
    {
        private ScreenshotCapture capture;
        private Bitmap surface;
        private Color dim;
        private Point anchor;
        internal Rectangle Selection { get; private set; }
        internal bool Dragging { get; private set; }
        internal Color Dim
        {
            get { return dim; }
            set
            {
                if (dim.ToArgb() == value.ToArgb()) return;
                dim = value;
                BuildSurface();
                Invalidate();
            }
        }
        internal event Action SelectionFinished;
        internal event Action Cancelled;

        internal ScreenshotPreviewControl()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque | ControlStyles.Selectable, true);
            Dock = DockStyle.Fill;
            Cursor = Cursors.Cross;
            Visible = false;
        }

        internal void Attach(ScreenshotCapture value)
        {
            capture = value;
            BuildSurface();
            Selection = Rectangle.Empty;
            Dragging = false;
            Enabled = true;
            Visible = true;
            BringToFront();
        }

        internal void Detach()
        {
            Dragging = false;
            Capture = false;
            Visible = false;
            capture = null;
            if (surface != null) { surface.Dispose(); surface = null; }
        }

        private void BuildSurface()
        {
            if (capture == null) return;
            Bitmap next = new Bitmap(capture.Bounds.Width, capture.Bounds.Height);
            try
            {
                using (Graphics graphics = Graphics.FromImage(next))
                    capture.DrawPreview(graphics, dim);
            }
            catch { next.Dispose(); throw; }
            Bitmap previous = surface;
            surface = next;
            if (previous != null) previous.Dispose();
        }

        protected override void OnPaintBackground(PaintEventArgs args) { }
        protected override void OnPaint(PaintEventArgs args)
        {
            if (surface != null) args.Graphics.DrawImageUnscaled(surface, 0, 0);
            if (capture != null) capture.DrawSelection(args.Graphics, Selection);
        }

        private Point ImagePoint(Point point)
        {
            return new Point(Math.Max(0, Math.Min(Width, point.X)), Math.Max(0, Math.Min(Height, point.Y)));
        }

        protected override void OnMouseDown(MouseEventArgs args)
        {
            if (args.Button == MouseButtons.Right) { if (Cancelled != null) Cancelled(); return; }
            if (args.Button != MouseButtons.Left) return;
            anchor = ImagePoint(args.Location);
            Selection = Rectangle.Empty;
            Dragging = true;
            Capture = true;
            Focus();
        }

        protected override void OnMouseMove(MouseEventArgs args)
        {
            if (!Dragging) return;
            Point point = ImagePoint(args.Location);
            Selection = Rectangle.FromLTRB(Math.Min(anchor.X, point.X), Math.Min(anchor.Y, point.Y),
                Math.Max(anchor.X, point.X), Math.Max(anchor.Y, point.Y));
            Invalidate();
        }

        protected override void OnMouseUp(MouseEventArgs args)
        {
            if (!Dragging || args.Button != MouseButtons.Left) return;
            OnMouseMove(args);
            Dragging = false;
            Capture = false;
            if (Selection.Width < 2 || Selection.Height < 2) Selection = Rectangle.Empty;
            Invalidate();
            if (SelectionFinished != null) SelectionFinished();
        }

        protected override bool ProcessCmdKey(ref Message message, Keys keys)
        {
            if (keys == Keys.Escape) { if (Cancelled != null) Cancelled(); return true; }
            return base.ProcessCmdKey(ref message, keys);
        }

        protected override void OnMouseCaptureChanged(EventArgs args)
        {
            base.OnMouseCaptureChanged(args);
            if (Capture || !Dragging) return;
            Dragging = false;
            if (SelectionFinished != null) SelectionFinished();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && surface != null) { surface.Dispose(); surface = null; }
            base.Dispose(disposing);
        }
    }
}

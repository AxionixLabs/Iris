using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace DeskFlow.Native
{
    // Owns the frozen desktop independently of PNG encoding and the WebView.
    internal sealed class ScreenshotCapture : IDisposable
    {
        private readonly object gate = new object();
        private readonly CancellationTokenSource cancellation = new CancellationTokenSource();
        private Bitmap bitmap;
        private Task<Dictionary<string, object>> encoding;
        private bool disposed;
        internal readonly string Id;
        internal readonly Rectangle Bounds;
        private readonly int screenCount;

        internal ScreenshotCapture(Bitmap image, Rectangle bounds, int count, string id = null)
        {
            if (image == null) throw new ArgumentNullException("image");
            bitmap = image;
            Bounds = bounds;
            screenCount = count;
            Id = id ?? Guid.NewGuid().ToString("N");
        }

        internal Dictionary<string, object> Metadata()
        {
            return new Dictionary<string, object> {
                { "ok", true }, { "capture_id", Id }, { "left", Bounds.Left }, { "top", Bounds.Top },
                { "width", Bounds.Width }, { "height", Bounds.Height }, { "screen_count", screenCount }
            };
        }

        internal void DrawPreview(Graphics graphics, Color dim)
        {
            lock (gate)
            {
                if (bitmap == null) return;
                // The caller composes into an offscreen preview bitmap once.
                // A visible surface only receives the completed result.
                graphics.DrawImageUnscaled(bitmap, 0, 0);
                using (Brush brush = new SolidBrush(dim))
                    graphics.FillRectangle(brush, new Rectangle(Point.Empty, bitmap.Size));
            }
        }

        internal void DrawSelection(Graphics graphics, Rectangle selection)
        {
            lock (gate)
                if (bitmap != null && !selection.IsEmpty)
                    graphics.DrawImage(bitmap, selection, selection, GraphicsUnit.Pixel);
        }

        internal Task<Dictionary<string, object>> EncodePngAsync()
        {
            lock (gate)
            {
                if (disposed) throw new ObjectDisposedException("ScreenshotCapture");
                if (encoding != null) return encoding;
                CancellationToken token = cancellation.Token;
                encoding = Task.Run(delegate
                {
                    Bitmap copy;
                    lock (gate)
                    {
                        token.ThrowIfCancellationRequested();
                        if (bitmap == null) throw new ObjectDisposedException("ScreenshotCapture");
                        // GDI+ does not allow concurrent access to one Bitmap.
                        // Only the short clone shares the preview's lock.
                        copy = (Bitmap)bitmap.Clone();
                    }
                    using (copy)
                    using (MemoryStream stream = new MemoryStream())
                    {
                        token.ThrowIfCancellationRequested();
                        copy.Save(stream, ImageFormat.Png);
                        token.ThrowIfCancellationRequested();
                        Dictionary<string, object> result = Metadata();
                        result["data"] = "data:image/png;base64," + Convert.ToBase64String(stream.GetBuffer(), 0, (int)stream.Length);
                        token.ThrowIfCancellationRequested();
                        return result;
                    }
                }, token);
                return encoding;
            }
        }

        internal void ReleaseBitmap()
        {
            lock (gate)
            {
                if (bitmap == null) return;
                bitmap.Dispose();
                bitmap = null;
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                cancellation.Cancel();
                ReleaseBitmap();
                cancellation.Dispose();
            }
        }
    }
}

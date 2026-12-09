using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace DeskFlow.Native
{
    /// <summary>
    /// 持有单次桌面冻结截图的位图与边界信息，其生命周期独立于后台 PNG 编码及 WebView 窗口。
    /// </summary>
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

        /// <summary>
        /// 生成返回给前端或状态记录的本次截图元数据。
        /// </summary>
        internal Dictionary<string, object> Metadata()
        {
            return new Dictionary<string, object> {
                { "ok", true }, { "capture_id", Id }, { "left", Bounds.Left }, { "top", Bounds.Top },
                { "width", Bounds.Width }, { "height", Bounds.Height }, { "screen_count", screenCount }
            };
        }

        /// <summary>
        /// 将冻结桌面与暗色遮罩一次性合成到离屏预览表面，防止直接绘制到可见窗口时产生闪烁。
        /// </summary>
        internal void DrawPreview(Graphics graphics, Color dim)
        {
            lock (gate)
            {
                if (bitmap == null) return;
                // 调用方仅在离屏预览位图上合成一次，可见窗口表面只接收最终完成的图像。
                graphics.DrawImageUnscaled(bitmap, 0, 0);
                using (Brush brush = new SolidBrush(dim))
                    graphics.FillRectangle(brush, new Rectangle(Point.Empty, bitmap.Size));
            }
        }

        /// <summary>
        /// 在选区范围内按原始像素绘制未加遮罩的清晰桌面画面。
        /// </summary>
        internal void DrawSelection(Graphics graphics, Rectangle selection)
        {
            lock (gate)
                if (bitmap != null && !selection.IsEmpty)
                    graphics.DrawImage(bitmap, selection, selection, GraphicsUnit.Pixel);
        }

        /// <summary>
        /// 在后台线程将冻结位图异步编码为 Base64 PNG Data URL（复用同一编码任务且支持取消）。
        /// </summary>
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
                        // GDI+ 不允许对同一个 Bitmap 并发访问，因此仅在短暂的克隆阶段持有预览锁。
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

        /// <summary>
        /// 显式释放底层冻结桌面位图以尽早回收 GDI+/内存资源。
        /// </summary>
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

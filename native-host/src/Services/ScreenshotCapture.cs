using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace Iris.Native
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
                // 在控件的双缓冲区内合成，避免再分配一张全屏位图。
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

        // BMP 的 32 位像素无需压缩；WebView2 按只读方式映射这一帧。
        internal int BitmapByteCount { get { return checked(54 + Bounds.Width * Bounds.Height * 4); } }

        internal void WriteBitmap(IntPtr target, ulong capacity)
        {
            lock (gate)
            {
                if (bitmap == null) throw new ObjectDisposedException("ScreenshotCapture");
                // 负高度的 BI_RGB 直接复用桌面从上到下的行顺序。
                int bytes = checked(bitmap.Width * bitmap.Height * 4);
                if (target == IntPtr.Zero || capacity < (ulong)bytes + 54)
                    throw new ArgumentException("截图共享缓冲区容量不足");
                var header = new byte[54];
                using (var writer = new BinaryWriter(new MemoryStream(header)))
                {
                    writer.Write((ushort)0x4D42);
                    writer.Write(checked(bytes + header.Length));
                    writer.Write(0);
                    writer.Write(header.Length);
                    writer.Write(40);
                    writer.Write(bitmap.Width);
                    writer.Write(-bitmap.Height);
                    writer.Write((ushort)1);
                    writer.Write((ushort)32);
                }
                System.Runtime.InteropServices.Marshal.Copy(header, 0, target, header.Length);
                BitmapData data = bitmap.LockBits(new Rectangle(Point.Empty, bitmap.Size), ImageLockMode.ReadOnly,
                    PixelFormat.Format32bppRgb);
                try
                {
                    if (data.Stride != bitmap.Width * 4) throw new InvalidOperationException("截图行跨度不可用");
                    NativeMethods.CopyMemory(IntPtr.Add(target, header.Length), data.Scan0, (UIntPtr)bytes);
                }
                finally { bitmap.UnlockBits(data); }
            }
        }

        internal Bitmap Crop(Rectangle area)
        {
            lock (gate)
            {
                if (bitmap == null || area.Width <= 0 || area.Height <= 0 ||
                    area.X < 0 || area.Y < 0 || area.Width > bitmap.Width - area.X ||
                    area.Height > bitmap.Height - area.Y) throw new ArgumentException("截图选区无效");
                return bitmap.Clone(area, PixelFormat.Format32bppArgb);
            }
        }

        internal Bitmap TakeBitmap()
        {
            lock (gate)
            {
                Bitmap original = bitmap;
                bitmap = null;
                return original;
            }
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

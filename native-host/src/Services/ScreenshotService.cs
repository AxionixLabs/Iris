using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 桌面全屏截屏、本地截图历史持久化（最多 60 条）、图片保存与剪贴板写入服务。
    /// </summary>
    internal sealed class ScreenshotService
    {
        private readonly object gate = new object();
        private readonly ConfigStore config;
        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly string historyPath;
        private readonly string defaultOutputDirectory;
        private List<Dictionary<string, object>> history;
        private string outputDirectory;
        private volatile Task historyWrite = Task.FromResult(true);

        internal void WaitForHistory() { historyWrite.GetAwaiter().GetResult(); }

        internal ScreenshotService(ConfigStore configStore, string defaultDirectory)
        {
            config = configStore;
            defaultOutputDirectory = defaultDirectory;
            historyPath = Path.Combine(config.UserDirectory, "screenshot_history.json");
            Dictionary<string, object> settings = config.Get();
            object configured;
            string initial = settings.TryGetValue("screenshot_output_dir", out configured)
                ? JsonUtil.StringValue(configured, "") : "";
            outputDirectory = NormalizeOutputDirectory(initial);
            Directory.CreateDirectory(outputDirectory);
            history = LoadHistory();
        }

        internal string OutputDirectory { get { return outputDirectory; } }

        internal string SetOutputDirectory(string value)
        {
            string normalized = NormalizeOutputDirectory(value);
            Directory.CreateDirectory(normalized);
            outputDirectory = normalized;
            return normalized;
        }

        /// <summary>截取当前跨屏虚拟桌面图像及屏幕边界信息。</summary>
        internal ScreenshotCapture CaptureDesktop()
        {
            try { return CaptureDesktopFrame(); }
            catch (System.ComponentModel.Win32Exception error)
            {
                if (error.NativeErrorCode != 6) throw;
                // 远程桌面重连或显示模式切换时，首个屏幕 DC 可能已经失效。
                NativeMethods.DwmFlush();
                return CaptureDesktopFrame();
            }
        }

        private static ScreenshotCapture CaptureDesktopFrame()
        {
            Rectangle bounds = SystemInformation.VirtualScreen;
            Bitmap image = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppRgb);
            try
            {
                if (!TryCapturePixels(image, bounds))
                {
                    using (Graphics graphics = Graphics.FromImage(image))
                        graphics.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                }
                return new ScreenshotCapture(image, bounds, Screen.AllScreens.Length);
            }
            catch { image.Dispose(); throw; }
        }

        private static bool TryCapturePixels(Bitmap image, Rectangle bounds)
        {
            var header = new NativeMethods.BitmapInfoHeader {
                Size = 40, Width = bounds.Width, Height = -bounds.Height, Planes = 1, BitCount = 32
            };
            IntPtr screen = NativeMethods.GetDC(IntPtr.Zero);
            IntPtr memory = IntPtr.Zero, surface = IntPtr.Zero, previous = IntPtr.Zero, pixels;
            try
            {
                if (screen == IntPtr.Zero ||
                    (memory = NativeMethods.CreateCompatibleDC(screen)) == IntPtr.Zero ||
                    (surface = NativeMethods.CreateDIBSection(screen, ref header, 0, out pixels, IntPtr.Zero, 0)) == IntPtr.Zero ||
                    (previous = NativeMethods.SelectObject(memory, surface)) == IntPtr.Zero ||
                    !NativeMethods.BitBlt(memory, 0, 0, bounds.Width, bounds.Height, screen, bounds.Left, bounds.Top,
                        (int)CopyPixelOperation.SourceCopy) || !NativeMethods.GdiFlush())
                    return false;
                // GDI 位图只负责采集。复制到独立位图后才交给预览、异步历史写入。
                var data = image.LockBits(new Rectangle(Point.Empty, bounds.Size), ImageLockMode.WriteOnly, image.PixelFormat);
                try
                {
                    if (data.Stride != checked(bounds.Width * 4)) return false;
                    NativeMethods.CopyMemory(data.Scan0, pixels, (UIntPtr)checked(data.Stride * bounds.Height));
                }
                finally { image.UnlockBits(data); }
                return true;
            }
            finally
            {
                if (previous != IntPtr.Zero) NativeMethods.SelectObject(memory, previous);
                if (memory != IntPtr.Zero) NativeMethods.DeleteDC(memory);
                if (surface != IntPtr.Zero) NativeMethods.DeleteObject(surface);
                if (screen != IntPtr.Zero) NativeMethods.ReleaseDC(IntPtr.Zero, screen);
            }
        }

        internal object GetHistory()
        {
            WaitForHistory();
            lock (gate) return history.Where(HasUsableImage).Select(PublicItem).ToArray();
        }

        internal Dictionary<string, object> GetHistoryItem(string itemId)
        {
            WaitForHistory();
            lock (gate)
            {
                Dictionary<string, object> item = Find(itemId);
                if (item == null) return Result(false, "截图历史不存在");
                try
                {
                    string sourcePath = FirstExistingPath(item, "original_path", "annotated_path");
                    if (sourcePath.Length == 0) return Result(false, "截图原图文件已不存在");
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "history_id", itemId },
                        { "data", DataUrlFromPath(sourcePath) },
                        { "width", Number(item, "width") }, { "height", Number(item, "height") },
                        { "annotations", item.ContainsKey("annotations") ? item["annotations"] : new object[0] },
                        { "selection", item.ContainsKey("selection") ? item["selection"] : null }
                    };
                }
                catch (Exception exception) { return Result(false, exception.Message); }
            }
        }

        internal Dictionary<string, object> DeleteHistory(string itemId)
        {
            WaitForHistory();
            lock (gate)
            {
                Dictionary<string, object> item = Find(itemId);
                if (item == null) return Result(false, "截图历史不存在");
                history.Remove(item);
                DeleteOwnedFiles(item);
                SaveHistory();
            }
            return Result(true, "截图历史已删除");
        }

        // 复制成功后交接两张位图的所有权。按复制顺序落盘，完整记录一次性加入历史。
        private void QueueHistory(Bitmap original, Bitmap image, string id, object annotations, object selection)
        {
            string directory = outputDirectory;
            DateTime time = DateTime.Now;
            historyWrite = historyWrite.ContinueWith(delegate(Task previous)
            {
                using (original)
                using (image)
                try
                {
                    string prefix = null;
                    if (original != null)
                    {
                        prefix = Path.Combine(directory, "screenshot_" + time.ToString("yyyyMMdd_HHmmss_ffffff") + "_" + id.Substring(0, 8));
                        original.Save(prefix + "_original.png", ImageFormat.Png);
                        WritePreview(original, prefix + "_original_preview.png");
                    }
                    lock (gate)
                    {
                        Dictionary<string, object> item = Find(id);
                        if (original != null)
                        {
                            item = new Dictionary<string, object> {
                                { "id", id }, { "time", time.ToString("HH:mm:ss") }, { "created_at", time.ToString("s") },
                                { "width", original.Width }, { "height", original.Height },
                                { "original_path", prefix + "_original.png" },
                                { "original_preview_path", prefix + "_original_preview.png" }
                            };
                        }
                        if (item == null) return;
                        string path = Path.Combine(directory, "screenshot_" + id.Substring(0, Math.Min(12, id.Length)));
                        image.Save(path + "_annotated.png", ImageFormat.Png);
                        WritePreview(image, path + "_annotated_preview.png");
                        item["annotated_path"] = path + "_annotated.png";
                        item["annotated_preview_path"] = path + "_annotated_preview.png";
                        item["annotations"] = CloneJson(annotations, new object[0]);
                        item["selection"] = CloneJson(selection, null);
                        item["copied_at"] = time.ToString("s");
                        if (original != null) history.Insert(0, item);
                        TrimHistory();
                        SaveHistory();
                    }
                }
                catch (Exception error) { NativeLog.Write("screenshot history failed: " + error.Message); }
            }, TaskScheduler.Default);
        }

        internal Dictionary<string, object> SaveImageData(string dataUrl)
        {
            try
            {
                using (Bitmap image = BitmapFromDataUrl(dataUrl))
                {
                    string path = Path.Combine(outputDirectory, "screenshot_" + DateTime.Now.ToString("yyyyMMdd_HHmmss_ffffff") + ".png");
                    image.Save(path, ImageFormat.Png);
                    return new Dictionary<string, object>
                    {
                        { "ok", true }, { "path", path }, { "message", "截图已保存到 " + path }
                    };
                }
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        // CF_DIB 使用从底向上的 BGR 行，每行按四字节对齐。填充字节由 GlobalAlloc 清零。
        private static void WriteDib(Bitmap image, IntPtr address, int stride, int length)
        {
            int width = image.Width, height = image.Height;
            var header = new NativeMethods.BitmapInfoHeader {
                Size = 40, Width = width, Height = height,
                Planes = 1, BitCount = 24, SizeImage = (uint)length
            };
            Marshal.StructureToPtr(header, address, false);
            var bits = image.LockBits(new Rectangle(Point.Empty, image.Size),
                ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                for (int y = 0; y < height; y++)
                    NativeMethods.CopyMemory(IntPtr.Add(address, 40 + (height - 1 - y) * stride),
                        IntPtr.Add(bits.Scan0, y * bits.Stride), (UIntPtr)(width * 3));
            }
            finally { image.UnlockBits(bits); }
        }

        // 直接交给系统管理 CF_DIB，避免 OLE 延迟渲染及二次打开剪贴板。
        private static void PutImage(IntPtr owner, Bitmap image)
        {
            const uint movableZeroed = 0x42, dib = 8;
            int stride = checked((image.Width * 3 + 3) & ~3);
            int length = checked(stride * image.Height);
            IntPtr handle = NativeMethods.GlobalAlloc(movableZeroed, (UIntPtr)checked(40 + length));
            if (handle == IntPtr.Zero) throw new OutOfMemoryException();
            try
            {
                IntPtr address = NativeMethods.GlobalLock(handle);
                if (address == IntPtr.Zero) throw new OutOfMemoryException();
                try
                {
                    WriteDib(image, address, stride, length);
                }
                finally { NativeMethods.GlobalUnlock(handle); }
                for (int attempt = 0; !NativeMethods.OpenClipboard(owner); attempt++)
                {
                    if (attempt >= 10) throw new InvalidOperationException("剪贴板正忙，请重试");
                    System.Threading.Thread.Sleep(10);
                }
                try
                {
                    if (!NativeMethods.EmptyClipboard() || NativeMethods.SetClipboardData(dib, handle) == IntPtr.Zero)
                        throw new InvalidOperationException("无法写入剪贴板");
                    handle = IntPtr.Zero;
                }
                finally { NativeMethods.CloseClipboard(); }
            }
            finally { if (handle != IntPtr.Zero) NativeMethods.GlobalFree(handle); }
        }

        internal Dictionary<string, object> CopyImage(IntPtr owner, ScreenshotCapture capture, string captureId, string source,
            string historyId, object annotations, object selection)
        {
            Bitmap image = null;
            try
            {
                bool fresh = String.IsNullOrEmpty(historyId);
                if (fresh && (capture == null || capture.Id != captureId)) return Result(false, "截图已关闭");
                if (fresh && String.IsNullOrEmpty(source))
                {
                    Dictionary<string, object> box = JsonUtil.AsDictionary(selection);
                    image = capture.Crop(new Rectangle(Number(box, "x"), Number(box, "y"), Number(box, "w"), Number(box, "h")));
                }
                else image = BitmapFromDataUrl(source);
                PutImage(owner, image);
                if (fresh) historyId = Guid.NewGuid().ToString("N");
                QueueHistory(fresh ? capture.TakeBitmap() : null, image, historyId, annotations, selection);
                image = null;
                return new Dictionary<string, object> { { "ok", true }, { "message", "图片已复制" }, { "history_id", historyId } };
            }
            catch (Exception exception) { return Result(false, exception.Message); }
            finally { if (image != null) image.Dispose(); }
        }

        private string NormalizeOutputDirectory(string value)
        {
            string path = String.IsNullOrWhiteSpace(value)
                ? defaultOutputDirectory
                : Environment.ExpandEnvironmentVariables(value.Trim());
            return Path.GetFullPath(path);
        }

        private List<Dictionary<string, object>> LoadHistory()
        {
            try
            {
                object raw = serializer.DeserializeObject(File.ReadAllText(historyPath));
                IEnumerable sequence = raw as IEnumerable;
                if (sequence == null) return new List<Dictionary<string, object>>();
                List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
                foreach (object entry in sequence)
                {
                    Dictionary<string, object> item = JsonUtil.AsDictionary(entry);
                    if (item.Count > 0) result.Add(item);
                    if (result.Count >= 60) break;
                }
                return result;
            }
            catch { return new List<Dictionary<string, object>>(); }
        }

        private void SaveHistory()
        {
            string temporary = historyPath + ".tmp";
            try
            {
                File.WriteAllText(temporary, serializer.Serialize(history), Encoding.UTF8);
                if (File.Exists(historyPath))
                {
                    try { File.Replace(temporary, historyPath, null); }
                    catch
                    {
                        File.Copy(temporary, historyPath, true);
                        File.Delete(temporary);
                    }
                }
                else File.Move(temporary, historyPath);
            }
            catch
            {
                try { if (File.Exists(temporary)) File.Delete(temporary); } catch { }
            }
        }

        private void TrimHistory()
        {
            while (history.Count > 60)
            {
                Dictionary<string, object> stale = history[history.Count - 1];
                history.RemoveAt(history.Count - 1);
                DeleteOwnedFiles(stale);
            }
        }

        private Dictionary<string, object> PublicItem(Dictionary<string, object> item)
        {
            return new Dictionary<string, object>
            {
                { "id", Value(item, "id", "") }, { "time", Value(item, "time", "") },
                { "width", Number(item, "width") }, { "height", Number(item, "height") },
                { "copied", !String.IsNullOrWhiteSpace(Value(item, "copied_at", "")) },
                { "saved", !String.IsNullOrWhiteSpace(Value(item, "saved_at", "")) },
                { "original_preview_data", PreviewData(item, "original_preview_path", "original_path") },
                { "annotated_preview_data", PreviewData(item, "annotated_preview_path", "annotated_path") }
            };
        }

        private static bool HasUsableImage(Dictionary<string, object> item)
        {
            return FirstExistingPath(item,
                "annotated_preview_path", "annotated_path",
                "original_preview_path", "original_path").Length > 0;
        }

        private static string FirstExistingPath(Dictionary<string, object> item, params string[] keys)
        {
            foreach (string key in keys)
            {
                string path = Value(item, key, "");
                if (path.Length > 0 && File.Exists(path)) return path;
            }
            return "";
        }

        private string PreviewData(Dictionary<string, object> item, string previewKey, string sourceKey)
        {
            string previewPath = FirstExistingPath(item, previewKey);
            if (previewPath.Length > 0)
            {
                try
                {
                    string directory = Path.GetFullPath(Path.GetDirectoryName(previewPath) ?? "");
                    string current = Path.GetFullPath(outputDirectory);
                    if (String.Equals(directory.TrimEnd(Path.DirectorySeparatorChar), current.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
                        return "https://iris-screenshot.local/" + Uri.EscapeDataString(Path.GetFileName(previewPath)) +
                            "?v=" + File.GetLastWriteTimeUtc(previewPath).Ticks;
                }
                catch { }
                return DataUrlFromPath(previewPath);
            }
            string sourcePath = FirstExistingPath(item, sourceKey);
            if (sourcePath.Length == 0) return "";
            try
            {
                using (Image source = Image.FromFile(sourcePath))
                using (Bitmap preview = ClipboardService.MakePreview(source, 280, 170))
                    return ToDataUrl(preview);
            }
            catch { return ""; }
        }

        private Dictionary<string, object> Find(string id)
        {
            return history.FirstOrDefault(item => Value(item, "id", "") == (id ?? ""));
        }

        private object CloneJson(object value, object fallback)
        {
            if (value == null) return fallback;
            try { return serializer.DeserializeObject(serializer.Serialize(value)); }
            catch { return fallback; }
        }

        private static void WritePreview(Image image, string path)
        {
            double scale = Math.Min(1.0, Math.Min(280.0 / image.Width, 170.0 / image.Height));
            int width = Math.Max(1, (int)Math.Round(image.Width * scale));
            int height = Math.Max(1, (int)Math.Round(image.Height * scale));
            using (Bitmap preview = new Bitmap(width, height, PixelFormat.Format32bppArgb))
            using (Graphics graphics = Graphics.FromImage(preview))
            {
                graphics.CompositingQuality = CompositingQuality.HighQuality;
                graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(image, 0, 0, width, height);
                preview.Save(path, ImageFormat.Png);
            }
        }

        internal static Bitmap BitmapFromDataUrl(string dataUrl)
        {
            if (String.IsNullOrWhiteSpace(dataUrl) || !dataUrl.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("无效的截图数据");
            int comma = dataUrl.IndexOf(',');
            if (comma < 0) throw new ArgumentException("无效的截图数据");
            byte[] bytes = Convert.FromBase64String(dataUrl.Substring(comma + 1));
            using (MemoryStream stream = new MemoryStream(bytes))
            using (Image image = Image.FromStream(stream))
                return new Bitmap(image);
        }

        private static string ToDataUrl(Image image)
        {
            using (MemoryStream stream = new MemoryStream())
            {
                image.Save(stream, ImageFormat.Png);
                return "data:image/png;base64," + Convert.ToBase64String(stream.ToArray());
            }
        }

        private static string DataUrlFromPath(string path)
        {
            try { return "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(path)); }
            catch { return ""; }
        }

        private static string Value(Dictionary<string, object> item, string key, string fallback)
        {
            object value;
            return item.TryGetValue(key, out value) ? JsonUtil.StringValue(value, fallback) : fallback;
        }

        private static int Number(Dictionary<string, object> item, string key)
        {
            object value;
            return item.TryGetValue(key, out value) ? JsonUtil.IntValue(value, 0) : 0;
        }

        private static void DeleteOwnedFiles(Dictionary<string, object> item)
        {
            foreach (string key in new[] { "original_path", "original_preview_path", "annotated_path", "annotated_preview_path" })
            {
                string path = Value(item, key, "");
                try { if (path.Length > 0 && File.Exists(path)) File.Delete(path); }
                catch { }
            }
        }

        private static Dictionary<string, object> Result(bool ok, string message)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message } };
        }
    }
}

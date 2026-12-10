using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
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

        internal ScreenshotService(ConfigStore configStore)
            : this(configStore, new WindowsPlatformPaths().DefaultScreenshotDirectory)
        {
        }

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
            Rectangle bounds = SystemInformation.VirtualScreen;
            Bitmap image = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppArgb);
            try
            {
                using (Graphics graphics = Graphics.FromImage(image))
                    graphics.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                return new ScreenshotCapture(image, bounds, Screen.AllScreens.Length);
            }
            catch { image.Dispose(); throw; }
        }

        internal Dictionary<string, object> ImportScreenshot(string dataUrl)
        {
            using (Bitmap image = BitmapFromDataUrl(dataUrl))
            {
                string id = EnsureHistory(null, dataUrl);
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "data", dataUrl }, { "width", image.Width },
                    { "height", image.Height }, { "history_id", id }
                };
            }
        }

        internal Dictionary<string, object> ImportScreenshot(string dataUrl)
        {
            using (Bitmap image = BitmapFromDataUrl(dataUrl))
            {
                string id = EnsureHistory(null, dataUrl);
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "data", dataUrl }, { "width", image.Width },
                    { "height", image.Height }, { "history_id", id }
                };
            }
        }

        internal object GetHistory()
        {
            lock (gate) return history.Where(HasUsableImage).Select(PublicItem).ToArray();
        }

        internal Dictionary<string, object> GetHistoryItem(string itemId)
        {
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

        /// <summary>为新截屏生成原图与缩略图并写入历史记录（幂等确保每条仅建一次）。</summary>
        internal string EnsureHistory(string itemId, string originalDataUrl)
        {
            lock (gate)
                if (!String.IsNullOrWhiteSpace(itemId) && Find(itemId) != null) return itemId;
            if (String.IsNullOrWhiteSpace(originalDataUrl)) return itemId ?? "";

            using (Bitmap image = BitmapFromDataUrl(originalDataUrl))
            {
                string id = Guid.NewGuid().ToString("N");
                string stamp = DateTime.Now.ToString("yyyyMMdd_HHmmss_ffffff");
                string original = Path.Combine(outputDirectory, "screenshot_" + stamp + "_" + id.Substring(0, 8) + "_original.png");
                string preview = Path.Combine(outputDirectory, "screenshot_" + stamp + "_" + id.Substring(0, 8) + "_original_preview.png");
                image.Save(original, ImageFormat.Png);
                WritePreview(image, preview);
                Dictionary<string, object> item = new Dictionary<string, object>
                {
                    { "id", id }, { "time", DateTime.Now.ToString("HH:mm:ss") },
                    { "created_at", DateTime.Now.ToString("s") },
                    { "width", image.Width }, { "height", image.Height },
                    { "original_path", original }, { "original_preview_path", preview }
                };
                lock (gate)
                {
                    history.Insert(0, item);
                    TrimHistory();
                    SaveHistory();
                }
                return id;
            }
        }

        /// <summary>在历史条目上记录已标注图片路径、矢量标注数据及框选区域。</summary>
        internal void MarkCopied(string itemId, string annotatedDataUrl, object annotations, object selection)
        {
            if (String.IsNullOrWhiteSpace(itemId)) return;
            using (Bitmap image = BitmapFromDataUrl(annotatedDataUrl))
            {
                lock (gate)
                {
                    Dictionary<string, object> item = Find(itemId);
                    if (item == null) return;
                    string annotated = Path.Combine(outputDirectory, "screenshot_" + itemId.Substring(0, Math.Min(12, itemId.Length)) + "_annotated.png");
                    string preview = Path.Combine(outputDirectory, "screenshot_" + itemId.Substring(0, Math.Min(12, itemId.Length)) + "_annotated_preview.png");
                    image.Save(annotated, ImageFormat.Png);
                    WritePreview(image, preview);
                    item["annotated_path"] = annotated;
                    item["annotated_preview_path"] = preview;
                    item["annotations"] = CloneJson(annotations, new object[0]);
                    item["selection"] = CloneJson(selection, null);
                    item["copied_at"] = DateTime.Now.ToString("s");
                    SaveHistory();
                }
            }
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

        internal Dictionary<string, object> CopyImage(string source)
        {
            try
            {
                using (Bitmap image = source != null && source.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase)
                    ? BitmapFromDataUrl(source) : new Bitmap(source))
                    Clipboard.SetImage(new Bitmap(image));
                return Result(true, "图片已复制");
            }
            catch (Exception exception) { return Result(false, exception.Message); }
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
            try { File.WriteAllText(historyPath, serializer.Serialize(history)); }
            catch { }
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

        private static string PreviewData(Dictionary<string, object> item, string previewKey, string sourceKey)
        {
            string previewPath = FirstExistingPath(item, previewKey);
            if (previewPath.Length > 0) return DataUrlFromPath(previewPath);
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

        private static Bitmap BitmapFromDataUrl(string dataUrl)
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

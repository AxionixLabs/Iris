using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 剪贴板历史监控、检索、持久化与回写服务，支持文本与图片条目。
    /// </summary>
    internal sealed class ClipboardService : IDisposable
    {
        private readonly object gate = new object();
        private readonly ConfigStore config;
        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly string storePath;
        private readonly string imageDirectory;
        private readonly object saveGate = new object();
        private readonly object imageQueueGate = new object();
        private readonly ManualResetEventSlim saveIdle = new ManualResetEventSlim(true);
        private List<Dictionary<string, object>> items;
        private uint lastSequence;
        private bool savePending;
        private bool saveRunning;
        private Task imageWrite = Task.FromResult(true);
        private long clearGeneration;

        internal ClipboardService(ConfigStore configStore)
        {
            config = configStore;
            storePath = Path.Combine(config.UserDirectory, "clipboard_history.json");
            imageDirectory = Path.Combine(config.UserDirectory, "clipboard_images");
            Directory.CreateDirectory(imageDirectory);
            items = LoadItems();
            lastSequence = NativeMethods.GetClipboardSequenceNumber();
        }

        /// <summary>
        /// 获取保存剪贴板原图与预览图的本地目录路径。
        /// </summary>
        internal string ImageDirectory { get { return imageDirectory; } }

        private int Limit
        {
            get
            {
                Dictionary<string, object> settings = config.Get();
                object value;
                int limit = settings.TryGetValue("clipboard_history_limit", out value)
                    ? JsonUtil.IntValue(value, 100)
                    : 100;
                // 限制历史上限区间，防止配置异常导致磁盘与渲染开销失控。
                return Math.Max(10, Math.Min(500, limit));
            }
        }

        /// <summary>
        /// 轮询系统剪贴板变化；仅当序列号变更时才读取内容，避免重复采集。
        /// </summary>
        internal bool Poll(Action onAsyncImageAdded = null)
        {
            uint sequence = NativeMethods.GetClipboardSequenceNumber();
            if (sequence == 0 || sequence == lastSequence) return false;
            lastSequence = sequence;
            try
            {
                if (Clipboard.ContainsImage())
                {
                    using (Image clipboardImage = Clipboard.GetImage())
                    {
                        if (clipboardImage == null) return false;
                        QueueAddImage(new Bitmap(clipboardImage), onAsyncImageAdded);
                        return false;
                    }
                }
                else if (Clipboard.ContainsText())
                {
                    return AddText(Clipboard.GetText());
                }
            }
            catch { }
            return false;
        }

        /// <summary>
        /// 按关键词过滤剪贴板历史，并返回剥离本地敏感路径后的公开条目列表。
        /// </summary>
        internal object Search(string query)
        {
            query = (query ?? "").Trim().ToLowerInvariant();
            lock (gate)
            {
                List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
                foreach (Dictionary<string, object> item in items)
                {
                    string type = Value(item, "type", "text");
                    string searchable = type == "image"
                        ? "图片 image " + Value(item, "width", "") + "x" + Value(item, "height", "")
                        : Value(item, "text", "");
                    if (query.Length == 0 || searchable.ToLowerInvariant().Contains(query))
                        result.Add(PublicItem(item));
                }
                return result.ToArray();
            }
        }

        internal Dictionary<string, object> CopyDeviceIdentifier(string value)
        {
            if (String.IsNullOrWhiteSpace(value) || value.Length > 256) return Result(false, "无效设备标识");
            try
            {
                Clipboard.SetText(value);
                lastSequence = NativeMethods.GetClipboardSequenceNumber();
                return Result(true, "已复制");
            }
            catch (Exception) { return Result(false, "复制失败"); }
        }

        /// <summary>
        /// 将指定历史条目重新写入系统剪贴板。
        /// </summary>
        internal Dictionary<string, object> Copy(string itemId)
        {
            Dictionary<string, object> item;
            lock (gate)
                item = items.FirstOrDefault(candidate => Value(candidate, "id", "") == itemId);
            if (item == null) return Result(false, "记录不存在");

            try
            {
                if (Value(item, "type", "text") == "image")
                {
                    using (Image image = Image.FromFile(Value(item, "image_path", "")))
                    using (Bitmap copy = new Bitmap(image))
                        Clipboard.SetImage(copy);
                    // 同步最新序列号，防止自身回写被下一次 Poll() 再次识别为外部新复制内容。
                    lastSequence = NativeMethods.GetClipboardSequenceNumber();
                    return Result(true, "图片已复制到剪贴板");
                }
                Clipboard.SetText(Value(item, "text", ""));
                lastSequence = NativeMethods.GetClipboardSequenceNumber();
                return Result(true, "已复制到剪贴板");
            }
            catch (Exception exception)
            {
                return Result(false, exception.Message);
            }
        }

        /// <summary>
        /// 删除单条剪贴板历史记录并清理对应的本地图片文件。
        /// </summary>
        internal Dictionary<string, object> Delete(string itemId)
        {
            if (String.IsNullOrWhiteSpace(itemId)) return Result(false, "记录不存在");
            lock (gate)
            {
                int index = items.FindIndex(candidate => Value(candidate, "id", "") == itemId);
                if (index < 0) return Result(false, "记录不存在");
                Dictionary<string, object> target = items[index];
                items.RemoveAt(index);
                DeleteImageFiles(target);
                Save();
            }
            return Result(true, "已删除记录");
        }

        /// <summary>
        /// 清空全部剪贴板历史记录并删除本地缓存的图片文件。
        /// </summary>
        internal Dictionary<string, object> Clear()
        {
            lock (gate)
            {
                clearGeneration++;
                foreach (Dictionary<string, object> item in items)
                    DeleteImageFiles(item);
                items.Clear();
                Save();
            }
            return new Dictionary<string, object> { { "ok", true } };
        }

        private bool AddText(string text)
        {
            text = text ?? "";
            if (String.IsNullOrWhiteSpace(text)) return false;
            // 截断超长文本，避免单条记录过大拖慢 JSON 持久化与前端列表渲染。
            if (text.Length > 20000) text = text.Substring(0, 20000);
            lock (gate)
            {
                items.RemoveAll(item => Value(item, "type", "text") == "text" && Value(item, "text", "") == text);
                items.Insert(0, new Dictionary<string, object>
                {
                    { "id", Guid.NewGuid().ToString("N") },
                    { "type", "text" },
                    { "text", text },
                    { "time", DateTime.Now.ToString("HH:mm:ss") }
                });
                TrimAndSave();
            }
            return true;
        }

        private void QueueAddImage(Bitmap image, Action onAsyncImageAdded)
        {
            long generation;
            lock (gate) generation = clearGeneration;
            lock (imageQueueGate)
            {
                imageWrite = imageWrite.ContinueWith(delegate
                {
                    bool added = AddImageCore(image, generation);
                    if (added && onAsyncImageAdded != null)
                    {
                        try { onAsyncImageAdded(); } catch { }
                    }
                }, TaskScheduler.Default);
            }
        }

        /// <summary>
        /// 在后台线程完成单次 PNG 编码、签名计算、落盘与缩略预览生成，基于内容签名去重并在结束时释放传入位图。
        /// </summary>
        private bool AddImageCore(Bitmap image, long generation)
        {
            string imagePath = "";
            string previewPath = "";
            bool committed = false;
            try
            {
                byte[] pngBytes;
                using (MemoryStream stream = new MemoryStream())
                {
                    image.Save(stream, ImageFormat.Png);
                    pngBytes = stream.ToArray();
                }
                string signature;
                using (SHA1 sha = SHA1.Create())
                    signature = BitConverter.ToString(sha.ComputeHash(pngBytes)).Replace("-", "").ToLowerInvariant();
                string id = Guid.NewGuid().ToString("N");
                imagePath = Path.Combine(imageDirectory, id + ".png");
                previewPath = Path.Combine(imageDirectory, id + "_preview.png");
                File.WriteAllBytes(imagePath, pngBytes);
                using (Bitmap preview = MakePreview(image, 420, 220))
                    preview.Save(previewPath, ImageFormat.Png);

                lock (gate)
                {
                    if (generation != clearGeneration)
                        return false;
                    List<Dictionary<string, object>> duplicates = items
                        .Where(item => Value(item, "image_signature", "") == signature).ToList();
                    foreach (Dictionary<string, object> duplicate in duplicates)
                    {
                        items.Remove(duplicate);
                        DeleteImageFiles(duplicate);
                    }
                    items.Insert(0, new Dictionary<string, object>
                    {
                        { "id", id }, { "type", "image" }, { "text", "" },
                        { "image_path", imagePath }, { "preview_path", previewPath },
                        { "image_signature", signature }, { "width", image.Width },
                        { "height", image.Height }, { "time", DateTime.Now.ToString("HH:mm:ss") }
                    });
                    TrimAndSave();
                    committed = true;
                }
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (!committed)
                {
                    try { if (imagePath.Length > 0 && File.Exists(imagePath)) File.Delete(imagePath); } catch { }
                    try { if (previewPath.Length > 0 && File.Exists(previewPath)) File.Delete(previewPath); } catch { }
                }
                image.Dispose();
            }
        }

        /// <summary>
        /// 剥离本地文件系统路径和图片哈希签名，仅向前端暴露虚拟主机映射后的预览地址。
        /// </summary>
        private Dictionary<string, object> PublicItem(Dictionary<string, object> item)
        {
            Dictionary<string, object> result = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> pair in item)
                if (pair.Key != "image_path" && pair.Key != "preview_path" && pair.Key != "image_signature")
                    result[pair.Key] = pair.Value;
            if (Value(item, "type", "text") == "image")
            {
                string previewPath = Value(item, "preview_path", "");
                if (File.Exists(previewPath))
                    result["image_url"] = "https://iris-clipboard.local/" +
                        Uri.EscapeDataString(Path.GetFileName(previewPath));
                string imagePath = Value(item, "image_path", "");
                if (File.Exists(imagePath))
                    result["full_image_url"] = "https://iris-clipboard.local/" +
                        Uri.EscapeDataString(Path.GetFileName(imagePath));
            }
            return result;
        }

        private List<Dictionary<string, object>> LoadItems()
        {
            try
            {
                object[] raw = serializer.DeserializeObject(File.ReadAllText(storePath)) as object[];
                if (raw == null) return new List<Dictionary<string, object>>();
                return raw.Select(JsonUtil.AsDictionary).Where(item => item.Count > 0).Take(Limit).ToList();
            }
            catch { return new List<Dictionary<string, object>>(); }
        }

        private void TrimAndSave()
        {
            while (items.Count > Limit)
            {
                Dictionary<string, object> stale = items[items.Count - 1];
                items.RemoveAt(items.Count - 1);
                DeleteImageFiles(stale);
            }
            Save();
        }

        /// <summary>
        /// 合并触发后台持久化任务，避免高频剪贴板写入并发写文件。
        /// </summary>
        private void Save()
        {
            lock (saveGate)
            {
                savePending = true;
                if (saveRunning) return;
                saveRunning = true;
                saveIdle.Reset();
            }
            ThreadPool.QueueUserWorkItem(delegate { SaveLoop(); });
        }

        private void SaveLoop()
        {
            try
            {
                while (true)
                {
                    lock (saveGate)
                    {
                        if (!savePending)
                        {
                            saveRunning = false;
                            saveIdle.Set();
                            return;
                        }
                        savePending = false;
                    }

                    List<Dictionary<string, object>> snapshot;
                    lock (gate)
                        snapshot = items.Select(item => new Dictionary<string, object>(item)).ToList();

                    string temporary = storePath + ".tmp";
                    try
                    {
                        File.WriteAllText(temporary, serializer.Serialize(snapshot), Encoding.UTF8);
                        if (File.Exists(storePath))
                        {
                            try { File.Replace(temporary, storePath, null); }
                            catch
                            {
                                File.Copy(temporary, storePath, true);
                                File.Delete(temporary);
                            }
                        }
                        else File.Move(temporary, storePath);
                    }
                    catch
                    {
                        try { if (File.Exists(temporary)) File.Delete(temporary); } catch { }
                    }
                }
            }
            catch
            {
                lock (saveGate)
                {
                    saveRunning = false;
                    saveIdle.Set();
                }
            }
        }

        internal void WaitForPendingWork(int timeoutMs = 1500)
        {
            Task pendingImage;
            lock (imageQueueGate) pendingImage = imageWrite;
            try { pendingImage.Wait(timeoutMs); } catch { }
            try { saveIdle.Wait(timeoutMs); } catch { }
        }

        public void Dispose()
        {
            WaitForPendingWork(1500);
            try { saveIdle.Dispose(); } catch { }
        }

        private static string Value(Dictionary<string, object> item, string key, string fallback)
        {
            object value;
            return item.TryGetValue(key, out value) ? JsonUtil.StringValue(value, fallback) : fallback;
        }

        private static void DeleteImageFiles(Dictionary<string, object> item)
        {
            foreach (string key in new[] { "image_path", "preview_path" })
            {
                string path = Value(item, key, "");
                try { if (path.Length > 0 && File.Exists(path)) File.Delete(path); }
                catch { }
            }
        }

        /// <summary>
        /// 按最大宽高约束等比生成缩略预览图。
        /// </summary>
        internal static Bitmap MakePreview(Image image, int maxWidth, int maxHeight)
        {
            double scale = Math.Min(1.0, Math.Min((double)maxWidth / image.Width, (double)maxHeight / image.Height));
            int width = Math.Max(1, (int)Math.Round(image.Width * scale));
            int height = Math.Max(1, (int)Math.Round(image.Height * scale));
            Bitmap result = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (Graphics graphics = Graphics.FromImage(result))
            {
                graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(image, 0, 0, width, height);
            }
            return result;
        }

        private static Dictionary<string, object> Result(bool ok, string message)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message } };
        }
    }
}

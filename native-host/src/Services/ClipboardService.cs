using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    internal sealed class ClipboardService
    {
        private readonly object gate = new object();
        private readonly ConfigStore config;
        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly string storePath;
        private readonly string imageDirectory;
        private readonly object saveGate = new object();
        private List<Dictionary<string, object>> items;
        private uint lastSequence;
        private bool savePending;
        private bool saveRunning;

        internal ClipboardService(ConfigStore configStore)
        {
            config = configStore;
            storePath = Path.Combine(config.UserDirectory, "clipboard_history.json");
            imageDirectory = Path.Combine(config.UserDirectory, "clipboard_images");
            Directory.CreateDirectory(imageDirectory);
            items = LoadItems();
            lastSequence = NativeMethods.GetClipboardSequenceNumber();
        }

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
                return Math.Max(10, Math.Min(500, limit));
            }
        }

        internal bool Poll()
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
                        return clipboardImage != null && AddImage(new Bitmap(clipboardImage));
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
                        Clipboard.SetImage(new Bitmap(image));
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

        internal Dictionary<string, object> Clear()
        {
            lock (gate)
            {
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

        private bool AddImage(Bitmap image)
        {
            bool added = false;
            try
            {
                string signature = ImageSignature(image);
                string id = Guid.NewGuid().ToString("N");
                string imagePath = Path.Combine(imageDirectory, id + ".png");
                string previewPath = Path.Combine(imageDirectory, id + "_preview.png");
                image.Save(imagePath, ImageFormat.Png);
                using (Bitmap preview = MakePreview(image, 420, 220))
                    preview.Save(previewPath, ImageFormat.Png);

                lock (gate)
                {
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
                    added = true;
                }
            }
            finally
            {
                image.Dispose();
            }
            return added;
        }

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
                    result["image_url"] = "https://deskflow-clipboard.local/" +
                        Uri.EscapeDataString(Path.GetFileName(previewPath));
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

        private void Save()
        {
            lock (saveGate)
            {
                savePending = true;
                if (saveRunning) return;
                saveRunning = true;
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
                lock (saveGate) saveRunning = false;
            }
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

        private static string ImageSignature(Image image)
        {
            using (MemoryStream stream = new MemoryStream())
            using (SHA1 sha = SHA1.Create())
            {
                image.Save(stream, ImageFormat.Png);
                return BitConverter.ToString(sha.ComputeHash(stream.ToArray())).Replace("-", "").ToLowerInvariant();
            }
        }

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

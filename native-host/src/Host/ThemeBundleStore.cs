using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    // ZIP 仅作为传输容器而非脚本沙箱；只有随应用打包或开发者模式下显式导入的主题包允许执行场景脚本。
    internal sealed class ThemeBundleStore
    {
        private sealed class CachedBundleEntry
        {
            internal long FileLength;
            internal long FileLastWriteUtcTicks;
            internal long SidecarLength;
            internal long SidecarLastWriteUtcTicks;
            internal string CacheDirectory;
            internal Dictionary<string, object> Item;
        }
        private static readonly byte[] EmptyBytes = new byte[0];
        private static readonly Regex JsonTokenPattern = new Regex("\"(?:\\\\.|[^\"\\\\])*\"|[{}\\[\\]]", RegexOptions.Compiled);
        private readonly object refreshGate = new object();
        private readonly string bundledDirectory, userDirectory;
        internal readonly string CacheRoot;
        private readonly Dictionary<string, Dictionary<string, object>> items = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
        private readonly Dictionary<string, CachedBundleEntry> fileCache = new Dictionary<string, CachedBundleEntry>(StringComparer.OrdinalIgnoreCase);
        private volatile bool fullRefreshCompleted;
        internal bool FullRefreshCompleted { get { return fullRefreshCompleted; } }
        internal ThemeBundleStore(string frontendDirectory, string userRoot = null)
        {
            bundledDirectory = Path.Combine(frontendDirectory, "themes");
            userDirectory = userRoot ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Iris", "themes");
            CacheRoot = Path.Combine(userDirectory, "cache");
            Directory.CreateDirectory(CacheRoot);
        }
        private static Dictionary<string, object> Map(object value) { return value as Dictionary<string, object> ?? new Dictionary<string, object>(); }
        private static string Text(Dictionary<string, object> value, string key) { object result; return value.TryGetValue(key, out result) ? JsonUtil.StringValue(result, "") : ""; }
        private static string Hash(byte[] bytes) { using (SHA256 sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant(); }
        private static string HashFile(string path)
        {
            using (FileStream stream = File.OpenRead(path))
            using (SHA256 sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
        private static void Fields(Dictionary<string,object> value,params string[] fields)
        {
            if(value==null||value.Count!=fields.Length||fields.Any(field=>!value.ContainsKey(field)))throw new InvalidDataException("主题包清单字段不兼容");
        }
        private static byte[] Bytes(string file)
        {
            if(new FileInfo(file).Length>64*1024*1024)throw new InvalidDataException("主题包超过 64 MB");
            return File.ReadAllBytes(file);
        }
        private static Dictionary<string,object> Parse(byte[] bytes)
        {
            string text=new UTF8Encoding(false,true).GetString(bytes);var stack=new Stack<HashSet<string>>();
            JavaScriptSerializer serializer=JsonUtil.CreateSerializer();
            foreach(Match token in JsonTokenPattern.Matches(text)){
                if(token.Value=="{")stack.Push(new HashSet<string>(StringComparer.Ordinal));
                else if(token.Value=="[")stack.Push(null);
                else if(token.Value=="}"||token.Value=="]"){if(stack.Count>0)stack.Pop();}
                else{int next=token.Index+token.Length;while(next<text.Length&&Char.IsWhiteSpace(text[next]))next++;
                    if(next<text.Length&&text[next]==':'&&stack.Count>0&&stack.Peek()!=null){
                        string key=token.Value.IndexOf('\\')<0?token.Value.Substring(1,token.Value.Length-2):serializer.Deserialize<string>(token.Value);
                        if(!stack.Peek().Add(key))throw new InvalidDataException("主题包 JSON 存在重复字段");
                    }
                }
            }
            return serializer.Deserialize<Dictionary<string,object>>(text);
        }
        private static bool Safe(string path)
        {
            if (String.IsNullOrEmpty(path) || path.Length > 240 || path.StartsWith("/") || Regex.IsMatch(path, @"[\\\x00-\x1f:]")) return false;
            return path.Split('/').All(part => part != "" && part != "." && part != ".." && !part.EndsWith(".") && !part.EndsWith(" ") && !Regex.IsMatch(part, @"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)", RegexOptions.IgnoreCase));
        }
        private static Dictionary<string, object> BuildPreview(Dictionary<string, object> background, Dictionary<string, object> interaction, string logo, IEnumerable<string> paths, string baseUrl)
        {
            string[] fileList = paths as string[] ?? paths.ToArray();
            var preview = new Dictionary<string, object>();
            string[] coverExtensions = { "webp", "png", "jpg", "jpeg", "avif", "svg" };
            foreach (string tone in new[] { "dark", "light" })
            {
                string coverPath = null;
                foreach (string stem in new[] { "preview-" + tone, "preview" })
                {
                    foreach (string ext in coverExtensions)
                    {
                        string pattern = "^runtime/assets/" + Regex.Escape(stem) + "(-[a-z0-9_-]+)?\\." + ext + "$";
                        coverPath = fileList.FirstOrDefault(file => Regex.IsMatch(file, pattern, RegexOptions.IgnoreCase));
                        if (coverPath != null) break;
                    }
                    if (coverPath != null) break;
                }
                if (coverPath != null)
                    preview[tone] = "url(\"" + baseUrl + "runtime/assets/" + Uri.EscapeDataString(Path.GetFileName(coverPath)) + "\") center / cover no-repeat, " + Text(background, tone);
            }
            if (preview.Count == 2) return preview;

            string logoName = logo.StartsWith("./assets/", StringComparison.Ordinal) ? logo.Substring("./assets/".Length) : "";
            string[] images = { "mark.svg", logoName };
            foreach (string name in images)
            {
                if (!Regex.IsMatch(name, @"^[a-z0-9_.-]+\.(svg|ico|png|jpg|jpeg|webp|avif|gif)$", RegexOptions.IgnoreCase)) continue;
                string extension = Path.GetExtension(name);
                string stem = Path.GetFileNameWithoutExtension(name);
                string path = fileList.FirstOrDefault(file => Regex.IsMatch(file, "^runtime/assets/" + Regex.Escape(stem) + "(-[a-z0-9_-]+)?" + Regex.Escape(extension) + "$", RegexOptions.IgnoreCase));
                if (path == null) continue;
                string image = "url(\"" + baseUrl + "runtime/assets/" + Uri.EscapeDataString(Path.GetFileName(path)) + "\") center / 28px 28px no-repeat, ";
                foreach (string tone in new[] { "dark", "light" })
                {
                    if (preview.ContainsKey(tone)) continue;
                    object colors;
                    string accent = interaction.TryGetValue(tone, out colors) ? Text(Map(colors), "accent") : "";
                    string plate = extension.Equals(".ico", StringComparison.OrdinalIgnoreCase) && Regex.IsMatch(accent, "^#[0-9a-f]{6}$", RegexOptions.IgnoreCase)
                        ? "linear-gradient(" + accent + ", " + accent + ") center / 34px 30px no-repeat, " : "";
                    string glow = Regex.IsMatch(accent, "^#[0-9a-f]{6}$", RegexOptions.IgnoreCase)
                        ? "radial-gradient(ellipse at 82% 18%, color-mix(in srgb, " + accent + " 34%, transparent), transparent 64%), " : "";
                    preview[tone] = image + plate + glow + Text(background, tone);
                }
                return preview;
            }
            foreach (string tone in new[] { "dark", "light" })
                if (!preview.ContainsKey(tone)) preview[tone] = Text(background, tone);
            return preview;
        }
        private Dictionary<string, object> Read(string file, byte[] snapshot = null, string knownArchiveHash = null)
        {
            byte[] bytes = snapshot ?? Bytes(file);
            if (bytes.Length > 64 * 1024 * 1024) throw new InvalidDataException("主题包超过 64 MB");
            string archiveHash = !String.IsNullOrEmpty(knownArchiveHash) ? knownArchiveHash : Hash(bytes);
            using (ZipArchive zip = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read))
            {
                if (zip.Entries.Count > 1024) throw new InvalidDataException("主题包文件过多");
                var entries = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
                var entrySizes = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                var entryHashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var buffer = new byte[65536];
                long total = 0;
                using (SHA256 entrySha = SHA256.Create())
                {
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        if (!Safe(entry.FullName) || entrySizes.ContainsKey(entry.FullName) || ((entry.ExternalAttributes >> 16) & 0xf000) == 0xa000) throw new InvalidDataException("主题包路径不安全或重复：" + entry.FullName);
                        total += entry.Length;
                        if (entry.Length > 32 * 1024 * 1024 || total > 128 * 1024 * 1024) throw new InvalidDataException("主题包解压大小超限");
                        bool keepBytes = String.Equals(entry.FullName, "manifest.json", StringComparison.OrdinalIgnoreCase) ||
                            String.Equals(entry.FullName, "compiled/theme.json", StringComparison.OrdinalIgnoreCase) ||
                            entry.FullName.StartsWith("runtime/", StringComparison.Ordinal);
                        entrySha.Initialize();
                        long actualLength = 0;
                        using (Stream input = entry.Open())
                        {
                            if (keepBytes)
                            {
                                using (MemoryStream output = new MemoryStream((int)Math.Min(entry.Length, int.MaxValue)))
                                {
                                    int count;
                                    while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                                    {
                                        if (actualLength + count > entry.Length) throw new InvalidDataException("主题包文件长度不匹配");
                                        actualLength += count;
                                        output.Write(buffer, 0, count);
                                        entrySha.TransformBlock(buffer, 0, count, null, 0);
                                    }
                                    if (actualLength != entry.Length) throw new InvalidDataException("主题包文件不完整");
                                    entrySha.TransformFinalBlock(EmptyBytes, 0, 0);
                                    entries.Add(entry.FullName, output.ToArray());
                                }
                            }
                            else
                            {
                                int count;
                                while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    if (actualLength + count > entry.Length) throw new InvalidDataException("主题包文件长度不匹配");
                                    actualLength += count;
                                    entrySha.TransformBlock(buffer, 0, count, null, 0);
                                }
                                if (actualLength != entry.Length) throw new InvalidDataException("主题包文件不完整");
                                entrySha.TransformFinalBlock(EmptyBytes, 0, 0);
                            }
                        }
                        entrySizes.Add(entry.FullName, (int)actualLength);
                        entryHashes.Add(entry.FullName, BitConverter.ToString(entrySha.Hash).Replace("-", "").ToLowerInvariant());
                    }
                }
                byte[] raw;
                if (!entries.TryGetValue("manifest.json", out raw)) throw new InvalidDataException("缺少主题包清单");
                var manifest = Parse(raw);
                Fields(manifest,"format","schemaVersion","bundleKind","sdkVersion","theme","payload","contentSha256","files");
                object value;
                if (Text(manifest, "format") != "iris-theme-bundle" || !(manifest["schemaVersion"] is int) || (int)manifest["schemaVersion"] != 1 || Text(manifest, "bundleKind") != "runtime" || !(manifest["sdkVersion"] is int) || (int)manifest["sdkVersion"] != 1) throw new InvalidDataException("主题包格式或 SDK 不兼容，请重新打包");
                var identity = Map(manifest["theme"]); string id = Text(identity, "id");
                Fields(identity,"schemaVersion","id","name","description","version","format");
                if (!Regex.IsMatch(id, "^[a-z][a-z0-9-]{0,63}$") || id == "none") throw new InvalidDataException("主题包 ID 无效");
                var payload = Map(manifest["payload"]);
                Fields(payload,"manifest","sourceRoot","entry","styles");
                if(payload["sourceRoot"]!=null&&Text(payload,"sourceRoot")!="source")throw new InvalidDataException("主题源码目录不兼容");
                if (Text(payload, "entry") != "runtime/index.js" || Text(payload, "manifest") != "compiled/theme.json") throw new InvalidDataException("主题包入口不兼容");
                var declared = manifest["files"] as IList;
                if (declared == null) throw new InvalidDataException("主题包文件清单无效");
                var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var records = new SortedDictionary<string, string>(StringComparer.Ordinal);
                foreach (object item in declared)
                {
                    var record = Map(item); string path = Text(record, "path"), expected = Text(record, "sha256");
                    Fields(record,"path","size","sha256");
                    int actualSize;
                    string actualEntryHash;
                    if (!Safe(path) || !names.Add(path) || path == "manifest.json" || !entrySizes.TryGetValue(path, out actualSize) || !entryHashes.TryGetValue(path, out actualEntryHash) || !Regex.IsMatch(expected, "^[a-f0-9]{64}$") || !(record["size"] is int) || (int)record["size"] != actualSize || actualEntryHash != expected) throw new InvalidDataException("主题文件摘要不匹配：" + path);
                    if (!path.StartsWith("runtime/", StringComparison.Ordinal) && !path.StartsWith("source/", StringComparison.Ordinal) && path != "compiled/theme.json") throw new InvalidDataException("主题包包含未声明区域");
                    records.Add(path, path + "\0" + expected + "\0" + actualSize.ToString(System.Globalization.CultureInfo.InvariantCulture) + "\0");
                }
                if (entrySizes.Count != names.Count + 1 || Hash(Encoding.UTF8.GetBytes(String.Concat(records.Values))) != Text(manifest, "contentSha256")) throw new InvalidDataException("主题包内容摘要不匹配");
                if (!entries.TryGetValue("compiled/theme.json", out raw) || !entries.ContainsKey("runtime/index.js")) throw new InvalidDataException("主题包缺少运行入口");
                var theme = Parse(raw);
                if(identity.Any(pair=>!theme.ContainsKey(pair.Key)||!Object.Equals(pair.Value,theme[pair.Key])))throw new InvalidDataException("主题包编译清单身份不匹配");
                if (Text(theme, "id") != id || Text(theme, "version") != Text(identity, "version") || Text(theme, "format") != "iris-theme" || !theme.TryGetValue("schemaVersion", out value) || JsonUtil.IntValue(value, 0) != 5) throw new InvalidDataException("主题包身份不匹配");
                var window = Map(theme["window"]);
                if (Text(window, "material") != "opaque" && Text(window, "material") != "acrylic") throw new InvalidDataException("主题窗口材质不兼容");
                var styles = new List<string>(); var stylePaths = payload["styles"] as IList;
                if (stylePaths == null) throw new InvalidDataException("主题样式清单无效");
                foreach (object style in stylePaths) { string path = style as string; if (!Safe(path) || !path.StartsWith("runtime/",StringComparison.Ordinal) || !path.EndsWith(".css",StringComparison.Ordinal) || !entries.ContainsKey(path)) throw new InvalidDataException("主题样式缺失"); styles.Add(path); }
                string relative = archiveHash, directory = Path.Combine(CacheRoot, archiveHash);
                // 读取缓存目录时仍复核内容哈希，不把以哈希命名的目录直接视作可信。
                foreach (var pair in entries.Where(pair=>pair.Key.StartsWith("runtime/",StringComparison.Ordinal)))
                {
                    string target = Path.Combine(directory, pair.Key.Replace('/', Path.DirectorySeparatorChar));
                    if(target.Length>=260||Path.GetDirectoryName(target).Length>=248)throw new InvalidDataException("主题运行资源的缓存路径超过 Windows 限制，请缩短资源文件名或用户目录");
                    if (!File.Exists(target) || new FileInfo(target).Length != pair.Value.Length || !String.Equals(HashFile(target), entryHashes[pair.Key], StringComparison.OrdinalIgnoreCase)) { Directory.CreateDirectory(Path.GetDirectoryName(target)); File.WriteAllBytes(target, pair.Value); }
                }
                string baseUrl = "https://iris-themes.local/" + relative + "/";
                string logo = theme.TryGetValue("assets", out value) ? Text(Map(value), "logo") : "";
                var interaction = theme.TryGetValue("interaction", out value) ? Map(value) : new Dictionary<string, object>();
                return new Dictionary<string, object> {
                    {"id", id}, {"name", Text(theme,"name")}, {"description",Text(theme,"description")}, {"version",Text(theme,"version")},
                    {"preview", BuildPreview(Map(window["background"]), interaction, logo, entries.Keys, baseUrl)}, {"bundle",new Dictionary<string,object>{{"hash",archiveHash},{"entry",baseUrl+"runtime/index.js"},{"styles",styles.Select(path=>baseUrl+path).ToArray()}}},
                    {"theme",theme},{"bundleFile",file}
                };
            }
        }
        internal object[] GetLoadedSummaries()
        {
            lock (items)
                return items.Values.Select(item => (object)Summary(item)).ToArray();
        }
        internal void RefreshPriority(string activeThemeId)
        {
            string normalized = String.IsNullOrEmpty(activeThemeId) || activeThemeId == "none" ? "classic" : activeThemeId;
            var priorityNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "classic", normalized };
            lock (refreshGate)
            {
                Dictionary<string, CachedBundleEntry> cacheSnapshot;
                lock (items) cacheSnapshot = new Dictionary<string, CachedBundleEntry>(fileCache, StringComparer.OrdinalIgnoreCase);
                var loadedItems = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
                var loadedCache = new Dictionary<string, CachedBundleEntry>(StringComparer.OrdinalIgnoreCase);
                if (Directory.Exists(bundledDirectory))
                    foreach (string file in Directory.GetFiles(bundledDirectory, "*.iristheme"))
                        if (priorityNames.Contains(Path.GetFileNameWithoutExtension(file)))
                            AddBundledTo(file, cacheSnapshot, loadedItems, loadedCache, null);
                LoadVerifiedDirectoryTo(Path.Combine(userDirectory, "online"), "online", cacheSnapshot, loadedItems, loadedCache, null, priorityNames);
                LoadVerifiedDirectoryTo(Path.Combine(userDirectory, "approved"), "imported", cacheSnapshot, loadedItems, loadedCache, null, priorityNames);
                lock (items)
                {
                    foreach (var pair in loadedItems) items[pair.Key] = pair.Value;
                    foreach (var pair in loadedCache) fileCache[pair.Key] = pair.Value;
                }
                if (!fullRefreshCompleted && !String.Equals(normalized, "classic", StringComparison.Ordinal) && Theme(normalized) == null)
                    Refresh();
            }
        }
        internal bool EnsureThemeLoaded(string id)
        {
            if (Theme(id) != null) return true;
            if (fullRefreshCompleted) return false;
            RefreshPriority(id);
            if (Theme(id) != null) return true;
            Refresh();
            return Theme(id) != null;
        }
        internal object[] Refresh()
        {
            lock (refreshGate)
            {
                Dictionary<string, CachedBundleEntry> cacheSnapshot;
                lock (items) cacheSnapshot = new Dictionary<string, CachedBundleEntry>(fileCache, StringComparer.OrdinalIgnoreCase);
                var newItems = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
                var newCache = new Dictionary<string, CachedBundleEntry>(StringComparer.OrdinalIgnoreCase);
                var seenFiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if (Directory.Exists(bundledDirectory))
                    foreach (string file in Directory.GetFiles(bundledDirectory, "*.iristheme"))
                        AddBundledTo(file, cacheSnapshot, newItems, newCache, seenFiles);
                LoadVerifiedDirectoryTo(Path.Combine(userDirectory, "online"), "online", cacheSnapshot, newItems, newCache, seenFiles, null);
                LoadVerifiedDirectoryTo(Path.Combine(userDirectory, "approved"), "imported", cacheSnapshot, newItems, newCache, seenFiles, null);
                lock (items)
                {
                    items.Clear();
                    foreach (var pair in newItems) items[pair.Key] = pair.Value;
                    fileCache.Clear();
                    foreach (var pair in newCache) fileCache[pair.Key] = pair.Value;
                    fullRefreshCompleted = true;
                    return items.Values.Select(item => (object)Summary(item)).ToArray();
                }
            }
        }
        private void AddBundledTo(string file, Dictionary<string, CachedBundleEntry> cacheSnapshot, Dictionary<string, Dictionary<string, object>> targetItems, Dictionary<string, CachedBundleEntry> targetCache, HashSet<string> seenFiles)
        {
            try
            {
                var info = new FileInfo(file);
                CachedBundleEntry cached;
                if (cacheSnapshot.TryGetValue(file, out cached) &&
                    cached.SidecarLength == -1 &&
                    cached.FileLength == info.Length &&
                    cached.FileLastWriteUtcTicks == info.LastWriteTimeUtc.Ticks &&
                    Directory.Exists(cached.CacheDirectory))
                {
                    cached.Item["source"] = "bundled";
                    targetItems[Text(cached.Item, "id")] = cached.Item;
                    targetCache[file] = cached;
                    if (seenFiles != null) seenFiles.Add(file);
                    return;
                }
                var item = Read(file);
                item["source"] = "bundled";
                string archiveHash = Text(Map(item["bundle"]), "hash");
                targetItems[Text(item, "id")] = item;
                targetCache[file] = new CachedBundleEntry
                {
                    FileLength = info.Length,
                    FileLastWriteUtcTicks = info.LastWriteTimeUtc.Ticks,
                    SidecarLength = -1,
                    SidecarLastWriteUtcTicks = 0,
                    CacheDirectory = Path.Combine(CacheRoot, archiveHash),
                    Item = item
                };
                if (seenFiles != null) seenFiles.Add(file);
            }
            catch (Exception error) { NativeLog.Write("Theme bundle rejected: " + Path.GetFileName(file) + " " + error.Message); }
        }
        private void LoadVerifiedDirectoryTo(string directory, string source, Dictionary<string, CachedBundleEntry> cacheSnapshot, Dictionary<string, Dictionary<string, object>> targetItems, Dictionary<string, CachedBundleEntry> targetCache, HashSet<string> seenFiles, HashSet<string> nameFilter)
        {
            if (!Directory.Exists(directory)) return;
            foreach (string file in Directory.GetFiles(directory, "*.iristheme"))
                try
                {
                    if (nameFilter != null && !nameFilter.Contains(Path.GetFileNameWithoutExtension(file))) continue;
                    string sidecar = file + ".sha256";
                    if (!File.Exists(sidecar)) continue;
                    var info = new FileInfo(file);
                    var sidecarInfo = new FileInfo(sidecar);
                    CachedBundleEntry cached;
                    if (cacheSnapshot.TryGetValue(file, out cached) &&
                        cached.FileLength == info.Length &&
                        cached.FileLastWriteUtcTicks == info.LastWriteTimeUtc.Ticks &&
                        cached.SidecarLength == sidecarInfo.Length &&
                        cached.SidecarLastWriteUtcTicks == sidecarInfo.LastWriteTimeUtc.Ticks &&
                        Directory.Exists(cached.CacheDirectory))
                    {
                        cached.Item["source"] = source;
                        targetItems[Text(cached.Item, "id")] = cached.Item;
                        targetCache[file] = cached;
                        if (seenFiles != null) seenFiles.Add(file);
                        continue;
                    }
                    byte[] snapshot = Bytes(file);
                    string snapshotHash = Hash(snapshot);
                    if (String.Equals(File.ReadAllText(sidecar).Trim(), snapshotHash, StringComparison.OrdinalIgnoreCase))
                    {
                        var item = Read(file, snapshot, snapshotHash);
                        item["source"] = source;
                        string archiveHash = Text(Map(item["bundle"]), "hash");
                        targetItems[Text(item, "id")] = item;
                        targetCache[file] = new CachedBundleEntry
                        {
                            FileLength = info.Length,
                            FileLastWriteUtcTicks = info.LastWriteTimeUtc.Ticks,
                            SidecarLength = sidecarInfo.Length,
                            SidecarLastWriteUtcTicks = sidecarInfo.LastWriteTimeUtc.Ticks,
                            CacheDirectory = Path.Combine(CacheRoot, archiveHash),
                            Item = item
                        };
                        if (seenFiles != null) seenFiles.Add(file);
                    }
                }
                catch (Exception error) { NativeLog.Write("Theme approval rejected: " + error.Message); }
        }
        private static Dictionary<string, object> Summary(Dictionary<string, object> item)
        {
            return new Dictionary<string, object>(item.Where(pair => pair.Key != "theme" && pair.Key != "bundleFile").ToDictionary(pair => pair.Key, pair => pair.Value));
        }
        internal Dictionary<string, object> Theme(string id)
        {
            lock(items) { Dictionary<string,object> item; return items.TryGetValue(id,out item) ? Map(item["theme"]) : null; }
        }
        internal object[] InstallOnline(string expectedId, string expectedVersion, long expectedSize, string expectedSha256, byte[] snapshot)
        {
            if (String.IsNullOrEmpty(expectedId) || !Regex.IsMatch(expectedId, "^[a-z][a-z0-9-]{0,63}$") || expectedId == "none")
                throw new InvalidDataException("线上主题 ID 无效");
            if (expectedSize <= 0 || expectedSize > 64L * 1024L * 1024L)
                throw new InvalidDataException("线上主题包大小超出限制");
            if (String.IsNullOrEmpty(expectedSha256) || !Regex.IsMatch(expectedSha256, "^[a-f0-9]{64}$", RegexOptions.IgnoreCase))
                throw new InvalidDataException("线上主题包 SHA-256 无效");
            if (snapshot == null || snapshot.LongLength != expectedSize)
                throw new InvalidDataException("主题包文件大小校验失败");
            string actualHash = Hash(snapshot);
            if (!String.Equals(actualHash, expectedSha256, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("主题包 SHA-256 校验失败");
            var item = Read(expectedId + ".iristheme", snapshot, actualHash);
            if (!String.Equals(Text(item, "id"), expectedId, StringComparison.Ordinal) ||
                !String.Equals(Text(item, "version"), expectedVersion, StringComparison.Ordinal))
                throw new InvalidDataException("主题包元数据与线上列表不匹配");
            lock (refreshGate)
            {
                string root = Path.Combine(userDirectory, "online");
                Directory.CreateDirectory(root);
                string target = Path.Combine(root, expectedId + ".iristheme");
                string temporary = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    File.WriteAllBytes(temporary, snapshot);
                    if (File.Exists(target)) File.Replace(temporary, target, null); else File.Move(temporary, target);
                }
                finally
                {
                    if (File.Exists(temporary)) try { File.Delete(temporary); } catch { }
                }
                File.WriteAllText(target + ".sha256", actualHash);
                string approvedBundle = Path.Combine(userDirectory, "approved", expectedId + ".iristheme");
                if (File.Exists(approvedBundle)) try { File.Delete(approvedBundle); } catch { }
                string approvedHash = approvedBundle + ".sha256";
                if (File.Exists(approvedHash)) try { File.Delete(approvedHash); } catch { }
                lock (items)
                {
                    fileCache.Remove(target);
                    fileCache.Remove(approvedBundle);
                }
                return Refresh();
            }
        }
        internal void Import(string file, bool developerMode)
        {
            if (!developerMode) throw new InvalidOperationException("自定义主题包含可执行脚本，请在调试模式中导入可信来源的主题包");
            byte[] snapshot=Bytes(file); string snapshotHash = Hash(snapshot); var item = Read(file, snapshot, snapshotHash); string id = Text(item,"id");
            if (id == "classic") throw new InvalidOperationException("classic 为启动恢复主题，不能被导入包替换");
            lock (refreshGate)
            {
                string root = Path.Combine(userDirectory,"approved"); Directory.CreateDirectory(root);
                string target = Path.Combine(root,id+".iristheme"),temporary=target+".tmp"; File.WriteAllBytes(temporary,snapshot);
                if (File.Exists(target)) File.Replace(temporary,target,null); else File.Move(temporary,target);
                File.WriteAllText(target+".sha256", snapshotHash);
                lock (items) fileCache.Remove(target);
                Refresh();
            }
        }
        internal object[] DeleteImported(string id)
        {
            string normalized = (id ?? "").Trim();
            if (!Regex.IsMatch(normalized, "^[a-z][a-z0-9-]{0,63}$") || normalized == "none" || normalized == "classic")
                throw new InvalidOperationException("仅支持删除手动导入的主题");
            lock (refreshGate)
            {
                string approvedBundle = Path.Combine(userDirectory, "approved", normalized + ".iristheme");
                if (!File.Exists(approvedBundle))
                    throw new InvalidOperationException("仅支持删除手动导入的主题");
                string oldHash = "";
                Dictionary<string, object> existing;
                lock (items)
                {
                    if (items.TryGetValue(normalized, out existing) &&
                        String.Equals(Text(existing, "source"), "imported", StringComparison.Ordinal))
                    {
                        oldHash = Text(Map(existing["bundle"]), "hash");
                    }
                }
                File.Delete(approvedBundle);
                string approvedHash = approvedBundle + ".sha256";
                if (File.Exists(approvedHash)) try { File.Delete(approvedHash); } catch { }
                lock (items) fileCache.Remove(approvedBundle);
                object[] refreshed = Refresh();
                if (!String.IsNullOrEmpty(oldHash))
                {
                    bool stillReferenced;
                    lock (items)
                    {
                        stillReferenced = items.Values.Any(entry =>
                            String.Equals(Text(Map(entry["bundle"]), "hash"), oldHash, StringComparison.OrdinalIgnoreCase));
                    }
                    if (!stillReferenced)
                    {
                        string cacheDir = Path.Combine(CacheRoot, oldHash);
                        if (Directory.Exists(cacheDir)) try { Directory.Delete(cacheDir, true); } catch { }
                    }
                }
                return refreshed;
            }
        }
        internal byte[] Export(string id,bool developerMode)
        {
            if(!developerMode)throw new InvalidOperationException("仅调试模式可导出主题包");
            lock(refreshGate){
                Refresh();Dictionary<string,object> item;
                lock(items){
                    if(!items.TryGetValue(id,out item))throw new InvalidOperationException("当前主题包不可用");
                }
                byte[] bytes=Bytes(Text(item,"bundleFile"));
                if(Hash(bytes)!=Text(Map(item["bundle"]),"hash"))throw new InvalidDataException("主题包在导出时已变化，请重试");
                return bytes;
            }
        }
    }
}

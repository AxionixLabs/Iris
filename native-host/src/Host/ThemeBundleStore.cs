using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Iris.Native
{
    // ZIP 仅作为传输容器而非脚本沙箱；只有随应用打包或开发者模式下显式导入的主题包允许执行场景脚本。
    internal sealed class ThemeBundleStore
    {
        private readonly string bundledDirectory, userDirectory;
        internal readonly string CacheRoot;
        private readonly Dictionary<string, Dictionary<string, object>> items = new Dictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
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
            foreach(Match token in Regex.Matches(text,"\"(?:\\\\.|[^\"\\\\])*\"|[{}\\[\\]]")){
                if(token.Value=="{")stack.Push(new HashSet<string>(StringComparer.Ordinal));
                else if(token.Value=="[")stack.Push(null);
                else if(token.Value=="}"||token.Value=="]"){if(stack.Count>0)stack.Pop();}
                else{int next=token.Index+token.Length;while(next<text.Length&&Char.IsWhiteSpace(text[next]))next++;
                    if(next<text.Length&&text[next]==':'&&stack.Count>0&&stack.Peek()!=null&&!stack.Peek().Add(JsonUtil.CreateSerializer().Deserialize<string>(token.Value)))throw new InvalidDataException("主题包 JSON 存在重复字段");}
            }
            return JsonUtil.CreateSerializer().Deserialize<Dictionary<string,object>>(text);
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
        private Dictionary<string, object> Read(string file,byte[] snapshot=null)
        {
            byte[] bytes = snapshot??Bytes(file);
            if (bytes.Length > 64 * 1024 * 1024) throw new InvalidDataException("主题包超过 64 MB");
            string archiveHash = Hash(bytes);
            using (ZipArchive zip = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read))
            {
                if (zip.Entries.Count > 1024) throw new InvalidDataException("主题包文件过多");
                var entries = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
                long total = 0;
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (!Safe(entry.FullName) || entries.ContainsKey(entry.FullName) || ((entry.ExternalAttributes >> 16) & 0xf000) == 0xa000) throw new InvalidDataException("主题包路径不安全或重复：" + entry.FullName);
                    total += entry.Length;
                    if (entry.Length > 32 * 1024 * 1024 || total > 128 * 1024 * 1024) throw new InvalidDataException("主题包解压大小超限");
                    using (Stream input = entry.Open()) using (MemoryStream output = new MemoryStream())
                    {
                        var buffer = new byte[8192]; int count;
                        while ((count = input.Read(buffer, 0, buffer.Length)) > 0) { if (output.Length + count > entry.Length) throw new InvalidDataException("主题包文件长度不匹配"); output.Write(buffer, 0, count); }
                        if (output.Length != entry.Length) throw new InvalidDataException("主题包文件不完整");
                        entries.Add(entry.FullName, output.ToArray());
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
                    if (!Safe(path) || !names.Add(path) || path == "manifest.json" || !entries.TryGetValue(path, out raw) || !Regex.IsMatch(expected, "^[a-f0-9]{64}$") || !(record["size"] is int) || (int)record["size"] != raw.Length || Hash(raw) != expected) throw new InvalidDataException("主题文件摘要不匹配：" + path);
                    if (!path.StartsWith("runtime/", StringComparison.Ordinal) && !path.StartsWith("source/", StringComparison.Ordinal) && path != "compiled/theme.json") throw new InvalidDataException("主题包包含未声明区域");
                    records.Add(path, path + "\0" + expected + "\0" + raw.Length.ToString(System.Globalization.CultureInfo.InvariantCulture) + "\0");
                }
                if (entries.Count != names.Count + 1 || Hash(Encoding.UTF8.GetBytes(String.Concat(records.Values))) != Text(manifest, "contentSha256")) throw new InvalidDataException("主题包内容摘要不匹配");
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
                    if (!File.Exists(target) || Hash(File.ReadAllBytes(target)) != Hash(pair.Value)) { Directory.CreateDirectory(Path.GetDirectoryName(target)); File.WriteAllBytes(target, pair.Value); }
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
        internal object[] Refresh()
        {
            lock (items)
            {
                items.Clear();
                if (Directory.Exists(bundledDirectory)) foreach (string file in Directory.GetFiles(bundledDirectory, "*.iristheme")) Add(file);
                LoadVerifiedDirectory(Path.Combine(userDirectory, "online"));
                LoadVerifiedDirectory(Path.Combine(userDirectory, "approved"));
                return items.Values.Select(item => (object)Summary(item)).ToArray();
            }
        }
        private void LoadVerifiedDirectory(string directory)
        {
            if (!Directory.Exists(directory)) return;
            foreach (string file in Directory.GetFiles(directory, "*.iristheme"))
                try
                {
                    string sidecar = file + ".sha256";
                    if (File.Exists(sidecar) && String.Equals(File.ReadAllText(sidecar).Trim(), Hash(Bytes(file)), StringComparison.OrdinalIgnoreCase)) Add(file);
                }
                catch (Exception error) { NativeLog.Write("Theme approval rejected: " + error.Message); }
        }
        private static Dictionary<string, object> Summary(Dictionary<string, object> item)
        {
            return new Dictionary<string, object>(item.Where(pair => pair.Key != "theme" && pair.Key != "bundleFile").ToDictionary(pair => pair.Key, pair => pair.Value));
        }
        private void Add(string file) { try { var item = Read(file); items[Text(item, "id")] = item; } catch (Exception error) { NativeLog.Write("Theme bundle rejected: " + Path.GetFileName(file) + " " + error.Message); } }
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
            var item = Read(expectedId + ".iristheme", snapshot);
            if (!String.Equals(Text(item, "id"), expectedId, StringComparison.Ordinal) ||
                !String.Equals(Text(item, "version"), expectedVersion, StringComparison.Ordinal))
                throw new InvalidDataException("主题包元数据与线上列表不匹配");
            lock (items)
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
                return Refresh();
            }
        }
        internal void Import(string file, bool developerMode)
        {
            if (!developerMode) throw new InvalidOperationException("自定义主题包含可执行脚本，请在调试模式中导入可信来源的主题包");
            byte[] snapshot=Bytes(file);var item = Read(file,snapshot); string id = Text(item,"id");
            if (id == "classic") throw new InvalidOperationException("classic 为启动恢复主题，不能被导入包替换");
            string root = Path.Combine(userDirectory,"approved"); Directory.CreateDirectory(root);
            string target = Path.Combine(root,id+".iristheme"),temporary=target+".tmp"; File.WriteAllBytes(temporary,snapshot);
            if (File.Exists(target)) File.Replace(temporary,target,null); else File.Move(temporary,target);
            File.WriteAllText(target+".sha256",Hash(File.ReadAllBytes(target)));
            Refresh();
        }
        internal byte[] Export(string id,bool developerMode)
        {
            if(!developerMode)throw new InvalidOperationException("仅调试模式可导出主题包");
            lock(items){
                Refresh();Dictionary<string,object> item;
                if(!items.TryGetValue(id,out item))throw new InvalidOperationException("当前主题包不可用");
                byte[] bytes=Bytes(Text(item,"bundleFile"));
                if(Hash(bytes)!=Text(Map(item["bundle"]),"hash"))throw new InvalidDataException("主题包在导出时已变化，请重试");
                return bytes;
            }
        }
    }
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace DeskFlow.Native
{
    // Session-scoped evidence, with a durable manifest only for in-flight submissions.
    // Both desktop hosts use this same store. All paths are generated here, never by callers.
    internal sealed class PhoneScreenshotCache
    {
        internal static PhoneScreenshotCache Current;
        private readonly object gate = new object();
        private readonly string root;
        private readonly string manifest;
        private List<Dictionary<string, object>> items = new List<Dictionary<string, object>>();
        private List<Dictionary<string, object>> stages = new List<Dictionary<string, object>>();
        private List<Dictionary<string, object>> jobs = new List<Dictionary<string, object>>();
        private bool readable = true;

        internal PhoneScreenshotCache(string userDirectory)
        {
            root = Path.GetFullPath(Path.Combine(userDirectory, "TemporaryPhoneScreenshots"));
            manifest = Path.Combine(root, "pending-evidence.json");
            Directory.CreateDirectory(root);
            if ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidDataException("截图缓存目录不能是符号链接");
            if (File.Exists(manifest))
            {
                try
                {
                    var data = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(manifest));
                    items = RequiredRows(data, "items"); stages = RequiredRows(data, "stages"); jobs = RequiredRows(data, "jobs");
                    if (items.Any(row => !Text(row,"id").StartsWith("phone-") || Text(row,"device") == "" || !Owns(Text(row,"path"))) ||
                        items.Select(row => Text(row,"id")).Distinct().Count() != items.Count ||
                        items.Select(row => Text(row,"path")).Distinct().Count() != items.Count ||
                        stages.Any(row => !Owns(Text(row,"path")) ||
                            (!items.Any(item => Text(item,"id") == Text(row,"source")) && !LegacyPins(Text(row,"path")))) ||
                        jobs.Select(row => Text(row,"id")).Distinct().Count() != jobs.Count)
                        throw new InvalidDataException("Invalid evidence manifest");
                    foreach (var job in jobs)
                    {
                        var files = RequiredRows(job,"files");
                        if (Text(job,"id") == "" || Text(job,"endpoint") == "" || !files.Any(file => Text(file,"source") != "") ||
                            files.Any(file => Text(file,"path") == "" || Text(file,"name") == "" ||
                                (Text(file,"source") != "" && !stages.Any(stage => Text(stage,"source") == Text(file,"source") && Text(stage,"path") == Text(file,"path"))) ||
                                (Owns(Text(file,"path")) && Text(file,"source") == "")))
                            throw new InvalidDataException("Invalid pending evidence references");
                    }
                }
                catch { readable = false; } // Never erase evidence if its ownership cannot be read.
            }
            Collect();
        }
        private static object Value(Dictionary<string, object> row, string key) { object value; return row.TryGetValue(key, out value) ? value : null; }
        private static string Text(Dictionary<string, object> row, string key) { return Convert.ToString(Value(row, key)) ?? ""; }
        private static List<Dictionary<string, object>> Rows(object value)
        {
            var sequence = value as IEnumerable;
            return sequence == null ? new List<Dictionary<string, object>>() : sequence.Cast<object>().OfType<Dictionary<string, object>>().ToList();
        }
        private static List<Dictionary<string, object>> RequiredRows(Dictionary<string, object> data, string key)
        {
            var sequence = Value(data,key) as IEnumerable;
            if (sequence == null || sequence is string || sequence.Cast<object>().Any(row => !(row is Dictionary<string,object>)))
                throw new InvalidDataException("Invalid evidence manifest field: " + key);
            return Rows(sequence);
        }
        internal object Pending()
        {
            lock (gate) return jobs.Select(job => new Dictionary<string,object> {
                {"submission_id",Text(job,"id")}, {"analysis_endpoint",Text(job,"endpoint")},
                {"status","queued"}, {"message","截图任务结果待确认，证据已保留"}
            }).ToArray();
        }
        private void Save()
        {
            if (!readable) throw new InvalidOperationException("截图缓存索引损坏，已保留文件；请先恢复缓存索引");
            string pending = manifest + ".tmp";
            File.WriteAllText(pending, JsonUtil.CreateSerializer().Serialize(new Dictionary<string, object> {
                {"items", items}, {"stages", stages}, {"jobs", jobs} }));
            if (File.Exists(manifest)) File.Replace(pending, manifest, null); else File.Move(pending, manifest);
        }
        internal bool Owns(string path)
        {
            if (String.IsNullOrWhiteSpace(path)) return false;
            try { return Path.GetDirectoryName(Path.GetFullPath(path)) == root && Path.GetExtension(path) == ".png" &&
                (!File.Exists(path) || (File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0); }
            catch { return false; }
        }
        private static byte[] Decode(string data)
        {
            const string prefix = "data:image/png;base64,";
            if (data == null || !data.StartsWith(prefix, StringComparison.Ordinal) || data.Length > 28 * 1024 * 1024)
                throw new InvalidOperationException("截图必须为 PNG，且不能超过 20 MiB");
            byte[] bytes = Convert.FromBase64String(data.Substring(prefix.Length));
            if (bytes.Length < 24 || !bytes.Take(8).SequenceEqual(new byte[] {137,80,78,71,13,10,26,10}))
                throw new InvalidOperationException("无效的 PNG 截图");
            return bytes;
        }
        private static int Dimension(byte[] bytes, int offset) { return (bytes[offset] << 24) | (bytes[offset+1] << 16) | (bytes[offset+2] << 8) | bytes[offset+3]; }
        private string Data(string path) { return File.Exists(path) ? "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(path)) : ""; }
        internal bool Contains(string id) { lock (gate) return items.Any(item => Text(item,"id") == id); }
        internal object Import(string data, string device)
        {
            lock (gate)
            {
                if (String.IsNullOrWhiteSpace(device)) throw new InvalidOperationException("缺少截图设备标识");
                byte[] bytes = Decode(data);
                string id = "phone-" + Guid.NewGuid().ToString("N");
                string path = Path.Combine(root, id + ".png");
                File.WriteAllBytes(path, bytes);
                items.Insert(0, new Dictionary<string, object> { {"id",id}, {"device",device}, {"path",path},
                    {"time",DateTime.Now.ToString("HH:mm:ss")}, {"width",Dimension(bytes,16)}, {"height",Dimension(bytes,20)},
                    {"annotations",new object[0]}, {"selection",null}, {"selected",false} });
                Save(); return Get(id);
            }
        }
        internal object History(string device)
        {
            lock (gate) return items.Where(item => Text(item,"device") == device && File.Exists(Text(item,"path")))
                .Select(item => new Dictionary<string, object> { {"id",Text(item,"id")}, {"device",device},
                    {"time",Value(item,"time")}, {"width",Value(item,"width")}, {"height",Value(item,"height")},
                    {"selected",Value(item,"selected")}, {"original_preview_data",Data(Text(item,"path"))} }).ToArray();
        }
        internal object Get(string id)
        {
            lock (gate)
            {
                var item = items.FirstOrDefault(row => Text(row,"id") == id);
                if (item == null) return new Dictionary<string, object> {{"ok",false},{"message","截图不存在"}};
                var result = new Dictionary<string, object>(item); result.Remove("path");
                result["history_id"] = id; result["data"] = Data(Text(item,"path")); result["ok"] = true;
                return result;
            }
        }
        internal object Edit(string id, object annotations, object selection)
        {
            lock (gate)
            {
                var item = items.FirstOrDefault(row => Text(row,"id") == id);
                if (item == null) throw new InvalidOperationException("截图不存在");
                item["annotations"] = annotations; item["selection"] = selection; Save();
                return new Dictionary<string, object> {{"ok",true}};
            }
        }
        internal object Select(string device, IEnumerable<string> ids)
        {
            lock (gate)
            {
                var selected = new HashSet<string>(ids);
                if (selected.Count > 5 || selected.Any(id => !items.Any(item => Text(item,"id") == id && Text(item,"device") == device)))
                    throw new InvalidOperationException("截图选择无效，一次最多 5 张");
                foreach (var item in items.Where(row => Text(row,"device") == device)) item["selected"] = selected.Contains(Text(item,"id"));
                Save(); return new Dictionary<string, object> {{"ok",true}};
            }
        }
        private bool LegacyPins(string path)
        {
            return jobs.Any(job => Rows(Value(job,"files")).Any(file => Text(file,"path") == path));
        }
        internal object Delete(string id)
        {
            lock (gate)
            {
                if (!readable) return new Dictionary<string, object> {{"ok",false},{"message","截图历史索引无法读取"}};
                var removed = items.Where(item => Text(item,"id") == id).ToArray();
                var unused = stages.Where(stage => Text(stage,"source") == id && !LegacyPins(Text(stage,"path"))).ToArray();
                items.RemoveAll(item => Text(item,"id") == id);
                foreach (var stage in unused) stages.Remove(stage);
                try { Save(); }
                catch { items.AddRange(removed); stages.AddRange(unused); throw; }
                foreach (var row in removed.Concat(unused)) DeleteFile(Text(row,"path"));
                return new Dictionary<string, object> {{"ok",true}};
            }
        }
        private void DeleteFile(string path)
        {
            if (!Owns(path) || LegacyPins(path)) return;
            try
            {
                if (SubmissionTaskStore.Current == null) File.Delete(path);
                else SubmissionTaskStore.Current.DeleteUnprotected(path);
            }
            catch (IOException failure) { NativeLog.Write("Screenshot cleanup deferred: " + failure.Message); }
            catch (UnauthorizedAccessException failure) { NativeLog.Write("Screenshot cleanup deferred: " + failure.Message); }
        }
        internal object Stage(string id, string data, string name)
        {
            lock (gate)
            {
                if (!Contains(id)) throw new InvalidOperationException("截图不存在");
                byte[] bytes = Decode(data);
                if (bytes.Length > 10 * 1024 * 1024) throw new InvalidOperationException("提单截图不能超过 10 MiB");
                // Reuse an identical staged edit so a timeout retry finds the original job.
                var stage = stages.FirstOrDefault(row => Text(row,"source") == id && File.Exists(Text(row,"path")) && File.ReadAllBytes(Text(row,"path")).SequenceEqual(bytes));
                if (stage == null)
                {
                    stage = new Dictionary<string, object> {{"source",id},{"path",Path.Combine(root,"attachment-" + Guid.NewGuid().ToString("N") + ".png")}};
                    File.WriteAllBytes(Text(stage,"path"),bytes); stages.Add(stage); Save();
                }
                return new Dictionary<string, object> {{"ok",true},{"item",new Dictionary<string,object> {
                    {"path",Text(stage,"path")},{"name",Path.GetFileName(name)},{"size",bytes.Length},{"preview_data",data}}}};
            }
        }
        // Lookup and registration share one lock: concurrent clicks cannot POST twice.
        internal string Begin(string id, IEnumerable<KeyValuePair<string,string>> files, string endpoint)
        {
            lock (gate)
            {
                var rows = files.Select(file => new Dictionary<string,object> {{"path",file.Key},{"name",file.Value},
                    {"source",stages.Where(stage => Text(stage,"path") == file.Key).Select(stage => Text(stage,"source")).FirstOrDefault() ?? ""}}).ToList();
                var sources = rows.Select(row => Text(row,"source")).Where(source => source != "").ToArray();
                if (sources.Length == 0) return "";
                var existing = jobs.FirstOrDefault(job => Rows(Value(job,"files")).Any(file => sources.Contains(Text(file,"source"))));
                if (existing != null) return Text(existing,"id");
                jobs.Add(new Dictionary<string,object> {{"id",id},{"endpoint",endpoint},{"files",rows}}); Save();
                return "";
            }
        }
        internal string Endpoint(string id)
        {
            lock (gate) { var job = jobs.FirstOrDefault(row => Text(row,"id") == id); return job == null ? "" : Text(job,"endpoint"); }
        }
        internal string FindPending(IEnumerable<string> paths)
        {
            lock (gate)
            {
                var selected = new HashSet<string>(paths);
                var sources = new HashSet<string>(stages.Where(stage => selected.Contains(Text(stage,"path"))).Select(stage => Text(stage,"source")));
                var job = jobs.FirstOrDefault(row => Rows(Value(row,"files")).Any(file =>
                    selected.Contains(Text(file,"path")) || sources.Contains(Text(file,"source"))));
                return job == null ? "" : Text(job,"id");
            }
        }
        internal void Observe(string id, Dictionary<string,object> response)
        {
            lock (gate)
            {
                var job = jobs.FirstOrDefault(row => Text(row,"id") == id);
                if (!readable || job == null || !(Value(response,"ok") is bool) || !(bool)Value(response,"ok") ||
                    (Text(response,"submissionId") != "" && Text(response,"submissionId") != id) ||
                    (Text(response,"submission_id") != "" && Text(response,"submission_id") != id) ||
                    !SubmissionTaskStore.CanReleaseAttachments(response, Rows(Value(job,"files")))) return;
                var paths = new HashSet<string>(Rows(Value(job,"files")).Select(file => Text(file,"path")));
                jobs.Remove(job);
                var removed = stages.Where(stage => paths.Contains(Text(stage,"path")) && !LegacyPins(Text(stage,"path"))).ToArray();
                foreach (var stage in removed) stages.Remove(stage);
                try { Save(); }
                catch { jobs.Add(job); stages.AddRange(removed); throw; }
                foreach (var stage in removed) DeleteFile(Text(stage,"path"));
            }
        }
        internal void Collect()
        {
            lock (gate)
            {
                if (!readable) return;
                items.RemoveAll(item => !File.Exists(Text(item,"path")));
                stages.RemoveAll(stage => !LegacyPins(Text(stage,"path")) &&
                    (!File.Exists(Text(stage,"path")) || !items.Any(item => Text(item,"id") == Text(stage,"source"))));
                var keep = new HashSet<string>(items.Select(item => Text(item,"path")).Concat(stages.Select(stage => Text(stage,"path"))));
                Save();
                foreach (string file in Directory.GetFiles(root,"*.png")) if (!keep.Contains(file)) DeleteFile(file);
            }
        }
    }
}

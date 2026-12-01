using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace DeskFlow.Native
{
    // A durable client journal. Server-side idempotency remains a separate contract.
    internal sealed class SubmissionTaskStore : IDisposable
    {
        internal static SubmissionTaskStore Current;
        private static readonly StringComparer PathComparer = Path.DirectorySeparatorChar == '\\' ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        private static readonly StringComparison PathComparison = Path.DirectorySeparatorChar == '\\' ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        private readonly object gate = new object();
        private readonly string root, manifest;
        private List<Dictionary<string, object>> tasks = new List<Dictionary<string, object>>();
        private HashSet<string> evidence = new HashSet<string>(PathComparer);
        private HashSet<string> released = new HashSet<string>(PathComparer);
        private bool readable = true;
        private FileStream writerLock;
        private System.Threading.Timer cleanupTimer;
        public void Dispose() { lock(gate) { readable = false; if (cleanupTimer != null) cleanupTimer.Dispose(); if (writerLock != null) { writerLock.Dispose(); writerLock = null; } } }
        internal SubmissionTaskStore(string directory)
        {
            root = Path.GetFullPath(directory); Directory.CreateDirectory(root);
            manifest = Path.Combine(root, "submission-tasks.json");
            try
            {
                string lockPath = manifest + ".lock";
                if (HasLink(lockPath)) throw new IOException("Linked lock");
                writerLock = new FileStream(lockPath, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            }
            catch { readable = false; return; }
            if (!File.Exists(manifest)) { StartCleanup(); return; }
            try
            {
                if (HasLink(manifest)) throw new IOException("Linked journal");
                var data = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(manifest));
                tasks = RequiredRows(data, "tasks");
                evidence = Paths(data, "evidence"); released = Paths(data, "released");
                if (tasks.Any(t => Text(t,"id") == "" || Text(t,"endpoint") == "" || Text(t,"source") == "" ||
                    RequiredRows(t,"files").Any(f => Text(f,"path") == "" || Text(f,"name") == "")) ||
                    tasks.Select(t => Text(t,"id")).Distinct().Count() != tasks.Count) throw new IOException("Invalid journal");
            }
            catch { readable = false; }
            if (readable) StartCleanup();
        }
        private void StartCleanup()
        {
            // Only explicitly released files age out; task pins and active evidence still win.
            cleanupTimer = new System.Threading.Timer(_ => {
                try { CollectReleased(DateTime.UtcNow.AddHours(-24)); } catch { /* Fail closed; retry next interval. */ }
            }, null, TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(15));
        }
        internal int CollectReleased(DateTime olderThanUtc)
        {
            lock(gate)
            {
                if (!readable) return 0;
                int count = 0;
                foreach(string path in released.ToArray())
                {
                    if (!CanDelete(path) || !File.Exists(path) || File.GetLastWriteTimeUtc(path) > olderThanUtc) continue;
                    try { File.Delete(path); released.Remove(path); count++; }
                    catch(IOException) {} catch(UnauthorizedAccessException) {}
                }
                if(count > 0) Save();
                return count;
            }
        }
        private static object Value(Dictionary<string,object> row, string key) { object v; return row.TryGetValue(key,out v) ? v : null; }
        private static string Text(Dictionary<string,object> row, string key) { return Convert.ToString(Value(row,key)) ?? ""; }
        private static List<Dictionary<string,object>> RequiredRows(Dictionary<string,object> row,string key)
        {
            var values = Value(row,key) as IEnumerable;
            if (values == null || values is string || values.Cast<object>().Any(v => !(v is Dictionary<string,object>))) throw new IOException("Invalid journal rows");
            return values.Cast<Dictionary<string,object>>().ToList();
        }
        private static HashSet<string> Paths(Dictionary<string,object> row,string key)
        {
            var values = Value(row,key) as IEnumerable;
            if (values == null || values is string || values.Cast<object>().Any(v => !(v is string) || !Path.IsPathRooted((string)v))) throw new IOException("Invalid paths");
            return new HashSet<string>(values.Cast<string>().Select(Path.GetFullPath), PathComparer);
        }
        private void Save()
        {
            if (!readable) throw new IOException("任务索引无法读取，已禁止提交和清理，请恢复 submission-tasks.json");
            if (HasLink(manifest) || HasLink(root)) throw new IOException("任务索引路径不能是符号链接");
            string temp = manifest + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(JsonUtil.CreateSerializer().Serialize(new Dictionary<string,object> {
                    {"tasks",tasks},{"evidence",evidence.ToArray()},{"released",released.ToArray()} }));
                using (var stream = new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) { stream.Write(bytes,0,bytes.Length); stream.Flush(true); }
                if (File.Exists(manifest)) File.Replace(temp,manifest,null); else File.Move(temp,manifest);
            }
            catch { readable = false; throw; }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        private static bool Within(string path,string directory) { return String.Equals(path,directory,PathComparison) || path.StartsWith(directory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, PathComparison); }
        private static bool HasLink(string path)
        {
            for (string current = path; !String.IsNullOrEmpty(current); current = Path.GetDirectoryName(current))
                if ((File.Exists(current) || Directory.Exists(current)) && (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) return true;
            return false;
        }
        private bool Pinned(string path)
        {
            return tasks.Any(t => Text(t,"state") != "completed" && RequiredRows(t,"files").Any(f => Within(Text(f,"path"),path) || Within(path,Text(f,"path"))));
        }
        internal bool IsProtected(string path)
        {
            lock(gate) { path = Path.GetFullPath(path); return !readable || HasLink(path) || Pinned(path) || evidence.Any(e => Within(e,path) || Within(path,e)); }
        }
        internal bool CanDelete(string path)
        {
            lock(gate) { path = Path.GetFullPath(path); return Within(path,root) && path != root && released.Contains(path) && !IsProtected(path); }
        }
        internal void RegisterEvidence(IEnumerable<string> paths)
        {
            lock(gate) { foreach(string path in paths.Where(p => !String.IsNullOrWhiteSpace(p))) { string p = Path.GetFullPath(path); evidence.Add(p); released.Remove(p); } Save(); }
        }
        internal void ReleaseEvidence(IEnumerable<string> paths)
        {
            lock(gate)
            {
                foreach(string path in paths.Where(p => !String.IsNullOrWhiteSpace(p)))
                {
                    string p = Path.GetFullPath(path);
                    if (Pinned(p)) continue;
                    foreach(string e in evidence.Where(e => Within(e,p)).ToArray()) evidence.Remove(e);
                    if (File.Exists(p)) released.Add(p);
                }
                Save();
            }
        }
        // Returns an existing task ID; empty means the new attempt was durably registered.
        internal string Begin(string id,string endpoint,string source,IEnumerable<KeyValuePair<string,string>> files)
        {
            lock(gate)
            {
                if (!readable) throw new IOException("任务索引无法读取，禁止重复提交");
                var paths = files.Select(f => new Dictionary<string,object>{{"path",Path.GetFullPath(f.Key)},{"name",f.Value}}).ToList();
                var existing = tasks.FirstOrDefault(t => Text(t,"id") == id || String.Equals(Text(t,"source"),source,PathComparison) ||
                    (Text(t,"state") != "completed" && RequiredRows(t,"files").Any(f => paths.Any(p => String.Equals(Text(p,"path"),Text(f,"path"),PathComparison)))));
                if (existing != null) return Text(existing,"id");
                tasks.Add(new Dictionary<string,object>{{"id",id},{"endpoint",endpoint},{"source",source},{"files",paths},{"state","unknown"},{"confirmation",""}});
                Save(); return "";
            }
        }
        internal string Endpoint(string id) { lock(gate) { var t = tasks.FirstOrDefault(x=>Text(x,"id")==id); return t == null ? "" : Text(t,"endpoint"); } }
        internal bool BeginConfirmation(string id,string endpoint,string action,int revision,string requestId)
        {
            lock(gate)
            {
                if (!readable) throw new IOException("任务索引无法读取，禁止重复确认");
                var task = tasks.FirstOrDefault(t=>Text(t,"id")==id);
                if(task == null) { task = new Dictionary<string,object>{{"id",id},{"endpoint",endpoint},{"source","restored:"+id},{"files",new List<Dictionary<string,object>>()},{"state","unknown"},{"confirmation",""}}; tasks.Add(task); }
                string key = action == "create_bug" ? action : action + ":" + revision;
                if(Text(task,"state")=="completed" || Text(task,"confirmation").Split('|').Contains("create_bug") || Text(task,"confirmation").Split('|').Contains(key)) return false;
                task["confirmation"] = Text(task,"confirmation") + "|" + key; task["request_id"] = requestId; Save(); return true;
            }
        }
        internal void Observe(string id,Dictionary<string,object> response)
        {
            lock(gate)
            {
                var task = tasks.FirstOrDefault(t=>Text(t,"id")==id);
                if(task == null || Text(task,"state")=="completed" || !Object.Equals(Value(response,"ok"),true) || (Text(response,"submissionId")!="" && Text(response,"submissionId")!=id) || (Text(response,"submission_id")!="" && Text(response,"submission_id")!=id)) return;
                string status = Text(response,"analysis_status"); if(status=="") status=Text(response,"status");
                task["state"] = status;
                var outcome = Value(response,"outcome") as Dictionary<string,object>; long bugId;
                if (status=="analyzed" && outcome != null && Text(outcome,"action")=="create_bug" && Int64.TryParse(Text(outcome,"bugId"),out bugId) && bugId>0)
                {
                    var receipts = Value(outcome,"attachments") == null ? new List<Dictionary<string,object>>() : RequiredRows(outcome,"attachments");
                    bool complete = true;
                    foreach(var file in RequiredRows(task,"files"))
                    {
                        var receipt = receipts.FirstOrDefault(r=>Text(r,"fileName")==Text(file,"name") && Object.Equals(Value(r,"attached"),true));
                        if(receipt==null) { complete=false; break; } receipts.Remove(receipt);
                    }
                    if(complete) { task["state"]="completed"; foreach(var file in RequiredRows(task,"files")) { string p=Text(file,"path"); evidence.Remove(p); released.Add(p); } }
                }
                Save();
            }
        }
        internal object Pending(object previous)
        {
            lock(gate)
            {
                var rows = ((previous as IEnumerable) ?? new object[0]).Cast<object>().OfType<Dictionary<string,object>>().ToList();
                foreach(var t in tasks.Where(t=>Text(t,"state")!="completed"))
                    if(!rows.Any(r=>Text(r,"submission_id")==Text(t,"id"))) rows.Add(new Dictionary<string,object>{{"submission_id",Text(t,"id")},{"analysis_endpoint",Text(t,"endpoint")},{"status","queued"},{"message","已恢复持久化任务；结果未知时仅查询原任务，附件受保护"}});
                return rows.ToArray();
            }
        }
        internal Dictionary<string,object> Overview(bool cleanup = false)
        {
            lock(gate)
            {
                int deleted=0; var rows=new List<Dictionary<string,object>>();
                var candidates = new HashSet<string>(evidence.Concat(released).Concat(tasks.SelectMany(t=>RequiredRows(t,"files").Select(f=>Text(f,"path")))),StringComparer.Ordinal);
                foreach(string folder in new[]{"DeviceTools","submission_images","TemporaryPhoneScreenshots","PcLogSnapshots"})
                {
                    string directory=Path.Combine(root,folder);
                    if(Directory.Exists(directory) && !HasLink(directory)) Inventory(directory,candidates);
                }
                foreach(string p in candidates.OrderBy(p=>p))
                {
                    if(!File.Exists(p) || !Within(p,root) || HasLink(p)) continue;
                    bool canDelete=CanDelete(p);
                    if(cleanup && canDelete) { try { File.Delete(p); released.Remove(p); deleted++; continue; } catch(IOException){} catch(UnauthorizedAccessException){} }
                    long size; try { size=new FileInfo(p).Length; } catch { continue; }
                    rows.Add(new Dictionary<string,object>{{"path",p},{"name",Path.GetFileName(p)},{"category",Path.GetExtension(p).TrimStart('.')},{"size",size},{"protected",!canDelete},{"reason",canDelete?"提单已确认且附件回执完整，或已明确丢弃":(!readable?"任务索引损坏，禁止清理":IsProtected(p)?"采集中、待提交或结果尚未确认":"未登记释放，保守保留")}});
                }
                if(cleanup && deleted>0) Save();
                return new Dictionary<string,object>{{"ok",readable},{"message",readable?"仅清理已明确释放的附件；未确认任务和未知文件保留":"任务索引无法读取，清理已禁用"},{"files",rows},{"total_bytes",rows.Sum(r=>(long)r["size"])},{"protected_bytes",rows.Where(r=>(bool)r["protected"]).Sum(r=>(long)r["size"])},{"reclaimable_bytes",rows.Where(r=>!(bool)r["protected"]).Sum(r=>(long)r["size"])},{"deleted_count",deleted}};
            }
        }
        private static void Inventory(string directory,HashSet<string> paths)
        {
            try { foreach(string file in Directory.GetFiles(directory)) if(!HasLink(file)) paths.Add(file); foreach(string child in Directory.GetDirectories(directory)) if(!HasLink(child)) Inventory(child,paths); }
            catch(IOException){} catch(UnauthorizedAccessException){}
        }
    }
}

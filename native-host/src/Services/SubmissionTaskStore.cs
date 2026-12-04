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
        internal bool HasWriter { get { lock (gate) return writerLock != null; } }
        private FileStream writerLock;
        private System.Threading.Timer cleanupTimer;
        private Func<long, DateTime, bool> successfulSubmission;
        private readonly object successGate = new object();
        private readonly HashSet<string> uploading = new HashSet<string>(StringComparer.Ordinal);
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
            catch (Exception failure) { readable = false; NativeLog.Write("Cannot acquire submission journal lock: " + failure); return; }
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
            catch (Exception failure) { readable = false; NativeLog.Write("Cannot read submission journal: " + failure); }
            if (readable) StartCleanup();
        }
        private void StartCleanup()
        {
            // Only explicitly released files age out; task pins and active evidence still win.
            cleanupTimer = new System.Threading.Timer(_ => {
                try { CollectReleased(DateTime.UtcNow.AddHours(-24)); QueuePendingCleanups(); }
                catch (Exception failure) { NativeLog.Write("Submission cleanup deferred: " + failure.Message); }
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
                int missing = released.RemoveWhere(path => !File.Exists(path));
                if (count > 0 || missing > 0) Save();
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
            return tasks.Any(t => (Text(t,"state") != "completed" || uploading.Contains(Text(t,"id"))) &&
                RequiredRows(t,"files").Any(f => Within(Text(f,"path"),path) || Within(path,Text(f,"path"))));
        }
        internal bool IsProtected(string path)
        {
            lock(gate) { path = Path.GetFullPath(path); return !readable || HasLink(path) || Pinned(path) || evidence.Any(e => Within(e,path) || Within(path,e)); }
        }
        internal bool CanDelete(string path)
        {
            lock (gate)
            {
                path = Path.GetFullPath(path);
                if (!readable || !Within(path,root) || path == root || !released.Contains(path) || HasLink(path) || Pinned(path))
                    return false;
                if (Path.GetDirectoryName(path) == Path.Combine(root, "TemporaryPhoneScreenshots"))
                    return IsTemporaryAttachment(path);
                return IsTemporaryAttachment(path) || !evidence.Any(e => Within(e,path) || Within(path,e));
            }
        }
        internal void DeleteUnprotected(string path)
        {
            lock (gate)
            {
                if (Within(path, root) && !IsProtected(path)) File.Delete(path);
            }
        }
        internal void RegisterEvidence(IEnumerable<string> paths)
        {
            lock(gate) { foreach(string path in paths.Where(p => !String.IsNullOrWhiteSpace(p))) { string p = Path.GetFullPath(path); evidence.Add(p); released.Remove(p); } Save(); }
        }
        internal void RegisterCapture(IEnumerable<string> paths)
        {
            try { RegisterEvidence(paths); }
            catch (IOException failure) { NativeLog.Write("Capture journal unavailable; capture files will be retained: " + failure.Message); }
            catch (UnauthorizedAccessException failure) { NativeLog.Write("Capture journal unavailable; capture files will be retained: " + failure.Message); }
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
        internal string FindAttempt(string id, string source)
        {
            lock (gate)
            {
                var task = tasks.FirstOrDefault(t => Text(t,"id") == id || String.Equals(Text(t,"source"),source,PathComparison));
                return task == null ? "" : Text(task,"id");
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
                if (paths.Any(p => !File.Exists(Text(p, "path"))))
                    throw new FileNotFoundException("提单附件已不存在，请重新准备附件");
                tasks.Add(new Dictionary<string,object>{{"id",id},{"endpoint",endpoint},{"source",source},{"files",paths},{"state","unknown"},{"confirmation",""}});
                Save(); uploading.Add(id); return "";
            }
        }
        internal void EndUpload(string id)
        {
            lock (gate)
            {
                uploading.Remove(id);
                var task = tasks.FirstOrDefault(t => Text(t, "id") == id);
                if (task != null && Text(task, "state") == "completed") CollectTemporaryFiles(task);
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
            long confirmedBug = 0;
            DateTime confirmedAt = default(DateTime);
            lock(gate)
            {
                var task = tasks.FirstOrDefault(t=>Text(t,"id")==id);
                if(!readable || task == null || Text(task,"state")=="completed" || !Object.Equals(Value(response,"ok"),true) || (Text(response,"submissionId")!="" && Text(response,"submissionId")!=id) || (Text(response,"submission_id")!="" && Text(response,"submission_id")!=id)) return;
                string status = Text(response,"analysis_status"); if(status=="") status=Text(response,"status");
                if (status == "" || status == "completed") return;
                task["state"] = status;
                var outcome = Value(response,"outcome") as Dictionary<string,object>; long bugId;
                if (status=="analyzed" && outcome != null && Text(outcome,"action")=="create_bug" && Int64.TryParse(Text(outcome,"bugId"),out bugId) && bugId>0)
                {
                    if (Text(task,"confirmed_bug_id") == "")
                    {
                        confirmedBug = bugId;
                        confirmedAt = DateTime.UtcNow;
                        task["confirmed_bug_id"] = bugId;
                        task["history_cleanup_boundary"] = confirmedAt.Ticks;
                    }
                }
                if (CanReleaseAttachments(response, RequiredRows(task,"files")))
                {
                    task["state"]="completed";
                    foreach(var file in RequiredRows(task,"files")) { string p=Text(file,"path"); evidence.Remove(p); released.Add(p); }
                }
                Save();
                if (Text(task, "state") == "completed" && !uploading.Contains(id)) CollectTemporaryFiles(task);
            }
            if (confirmedBug > 0) QueueSuccessCleanup(id, confirmedBug, confirmedAt);
        }

        private readonly HashSet<string> queuedCleanup = new HashSet<string>(StringComparer.Ordinal);

        internal static bool CanReleaseAttachments(Dictionary<string,object> response, IEnumerable<Dictionary<string,object>> files)
        {
            string status = Text(response, "analysis_status");
            if (status == "") status = Text(response, "status");
            var outcome = Value(response, "outcome") as Dictionary<string,object>;
            if (status == "canceled" || status == "cancelled" ||
                status == "analyzed" && outcome != null && Text(outcome, "action") == "notify_dingtalk")
                return true;
            long bug;
            if (status != "analyzed" || outcome == null || Text(outcome, "action") != "create_bug" ||
                !Int64.TryParse(Text(outcome, "bugId"), out bug) || bug <= 0) return false;
            var receipts = OptionalRows(Value(outcome, "attachments"));
            foreach (var file in files)
            {
                var receipt = receipts.FirstOrDefault(row => Text(row, "fileName") == Text(file, "name") && Object.Equals(Value(row, "attached"), true));
                if (receipt == null) return false;
                receipts.Remove(receipt);
            }
            return true;
        }

        private void CollectTemporaryFiles(Dictionary<string,object> task)
        {
            foreach (var file in RequiredRows(task, "files"))
            {
                string path = Text(file, "path");
                if (!IsTemporaryAttachment(path) || !CanDelete(path)) continue;
                try { File.Delete(path); }
                catch (IOException failure) { NativeLog.Write("Attachment cleanup deferred: " + failure.Message); }
                catch (UnauthorizedAccessException failure) { NativeLog.Write("Attachment cleanup deferred: " + failure.Message); }
            }
        }

        private bool IsTemporaryAttachment(string path)
        {
            if (!IsSubmissionArtifact(path)) return false;
            string directory = Path.GetDirectoryName(path);
            string name = Path.GetFileName(path);
            if (directory == Path.Combine(root, "TemporaryPhoneScreenshots"))
                return name.StartsWith("attachment-", StringComparison.Ordinal);
            if (!Within(path, Path.Combine(root, "DeviceTools"))) return true;
            return (Path.GetFileName(directory).StartsWith("deskflow-", StringComparison.Ordinal) &&
                Path.GetFileName(Path.GetDirectoryName(directory)) == "submissions") ||
                (Path.GetFileName(directory) == "screenshots" && name.StartsWith("defect_", StringComparison.Ordinal));
        }

        private void QueueSuccessCleanup(string id, long bug, DateTime boundary)
        {
            lock (gate)
            {
                if (!readable || successfulSubmission == null || !queuedCleanup.Add(id)) return;
            }
            System.Threading.ThreadPool.QueueUserWorkItem(_ => {
                lock (successGate)
                {
                    bool cleaned = successfulSubmission(bug, boundary);
                    lock (gate)
                    {
                        queuedCleanup.Remove(id);
                        if (!readable || !cleaned) return;
                        var task = tasks.FirstOrDefault(t => Text(t, "id") == id);
                        if (task == null) return;
                        task.Remove("history_cleanup_boundary");
                        try { Save(); } catch (Exception failure) { NativeLog.Write("Submission cleanup journal: " + failure.Message); }
                    }
                }
            });
        }

        private static List<Dictionary<string,object>> OptionalRows(object value)
        {
            return (value as IEnumerable ?? new object[0]).Cast<object>().OfType<Dictionary<string,object>>().ToList();
        }

        internal void ConfigureSuccessCleanup(Func<DateTime, IEnumerable<string>> prepare,
            Action<Dictionary<string,object>> publish, Action<string> log)
        {
            successfulSubmission = (bug, boundary) => {
                var result = new Dictionary<string,object>{{"kind","submission-history-cleanup"},{"bug_id",bug}};
                try
                {
                    int retained;
                    result["deleted"] = CollectSuccessfulHistory(boundary, prepare(boundary), out retained);
                    result["retained"] = retained;
                    result["ok"] = true;
                }
                catch (Exception failure) { result["ok"] = false; log(failure.ToString()); }
                try { publish(result); } catch (Exception failure) { log(failure.Message); }
                return (bool)result["ok"];
            };
            QueuePendingCleanups();
        }

        private void QueuePendingCleanups()
        {
            lock (gate)
            {
                foreach (var task in tasks)
                {
                    long id, ticks;
                    if (Int64.TryParse(Text(task, "confirmed_bug_id"), out id) && id > 0 &&
                        Int64.TryParse(Text(task, "history_cleanup_boundary"), out ticks) && ticks > 0 && ticks <= DateTime.MaxValue.Ticks)
                        QueueSuccessCleanup(Text(task,"id"), id, new DateTime(ticks, DateTimeKind.Utc));
                }
            }
        }

        internal bool IsTaskPinned(string path)
        {
            lock (gate) return !readable || Pinned(Path.GetFullPath(path));
        }

        internal int CollectSuccessfulHistory(DateTime boundary, IEnumerable<string> protectedPaths, out int retained)
        {
            var protectedRoots = protectedPaths.Where(p => !String.IsNullOrWhiteSpace(p)).Select(Path.GetFullPath).ToArray();
            lock (gate)
            {
                if (!readable) throw new IOException("任务索引无法读取，历史日志保留");
                int expiredIndexEntries = released.RemoveWhere(path => IsSubmissionArtifact(path) && !File.Exists(path) && !Directory.Exists(path));
                var candidates = new HashSet<string>(released.Where(IsSubmissionArtifact), PathComparer);
                string deviceRoot = Path.Combine(root, "DeviceTools");
                if (Directory.Exists(deviceRoot) && !HasLink(deviceRoot))
                {
                    foreach (string path in Directory.GetFiles(deviceRoot))
                    {
                        string name = Path.GetFileName(path);
                        if (System.Text.RegularExpressions.Regex.IsMatch(name,
                            @"^(android|ios)_log_[A-Za-z0-9_.-]+_\d{8}_\d{6}(?:_\d{3}_[0-9a-f]{32})?\.txt(?:\.device)?$")) candidates.Add(path);
                    }
                    string monitor = Path.Combine(deviceRoot, "PhoneMonitor");
                    if (Directory.Exists(monitor) && !HasLink(monitor))
                    {
                        var files = new HashSet<string>(PathComparer);
                        Inventory(monitor, files);
                        foreach (string path in files)
                        {
                            string name = Path.GetFileName(path);
                            string folder = Path.GetDirectoryName(path);
                            string session = Path.GetDirectoryName(folder);
                            bool archivedCycle = name.StartsWith("cycle-", StringComparison.Ordinal) && name.EndsWith(".log", StringComparison.Ordinal);
                            if (Path.GetFileName(folder) != "logs") continue;
                            if (archivedCycle || ((name == "all.log" || name == "all.previous.log" || name == "processes.tsv") &&
                                File.Exists(Path.Combine(session, "session.txt")))) candidates.Add(path);
                        }
                    }
                }
                string pcSnapshots = Path.Combine(root, "PcLogSnapshots");
                if (Directory.Exists(pcSnapshots) && !HasLink(pcSnapshots))
                {
                    foreach (string path in Directory.GetFiles(pcSnapshots, "*.txt"))
                    {
                        if (System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileNameWithoutExtension(path), @"^[0-9a-f]{32}$"))
                            candidates.Add(path);
                    }
                }
                var deviceLogPaths = new HashSet<string>(candidates.Except(released, PathComparer), PathComparer);
                int deleted = 0;
                retained = 0;
                foreach (string path in candidates.OrderBy(p => p.EndsWith(".device", StringComparison.Ordinal)))
                {
                    if (!Within(path, root) || !File.Exists(path) || HasLink(path) || File.GetLastWriteTimeUtc(path) > boundary) continue;
                    string logicalPath = path.EndsWith(".device", StringComparison.Ordinal) ? path.Substring(0, path.Length - 7) : path;
                    if (protectedRoots.Any(p => Within(path, p) || Within(logicalPath, p))) continue;
                    if (File.Exists(logicalPath + ".submitted") && !released.Contains(path)) { retained++; continue; }
                    if (path != logicalPath && File.Exists(logicalPath)) { retained++; continue; }
                    if (deviceLogPaths.Contains(path) && Pinned(path) && FreezeHistoryAttachment(path)) retained++;
                    if (Pinned(logicalPath) || Pinned(path) ||
                        (!deviceLogPaths.Contains(path) && !CanDelete(path))) { retained++; continue; }
                    // Keep recordings in the recording lifecycle, including cross-process native iOS pins.
                    if (String.Equals(Path.GetExtension(path), ".mp4", StringComparison.OrdinalIgnoreCase)) continue;
                    File.Delete(path);
                    evidence.Remove(path);
                    released.Remove(path);
                    deleted++;
                }
                if (deleted > 0 || expiredIndexEntries > 0) Save();
                return deleted;
            }
        }

        private bool IsSubmissionArtifact(string path)
        {
            var extensions = new[] { ".log", ".txt", ".tsv", ".png", ".jpg", ".jpeg", ".device" };
            if (!extensions.Contains(Path.GetExtension(path), StringComparer.OrdinalIgnoreCase)) return false;
            return new[] { "DeviceTools", "PcLogSnapshots", "submission_images", "TemporaryPhoneScreenshots", "CanvasLogAttachments", "FrozenTaskLogs" }
                .Any(folder => Within(path, Path.Combine(root, folder)));
        }

        private bool FreezeHistoryAttachment(string path)
        {
            var owners = tasks.Where(t => Text(t,"state") != "completed" && RequiredRows(t,"files").Any(f => Text(f,"path") == path)).ToList();
            if (owners.Count == 0 || owners.Any(t => uploading.Contains(Text(t,"id")))) return false;
            string directory = Path.Combine(root,"FrozenTaskLogs");
            if (HasLink(directory)) return false;
            Directory.CreateDirectory(directory);
            string copy = Path.Combine(directory, Guid.NewGuid().ToString("N") + Path.GetExtension(path));
            File.Copy(path, copy, false);
            foreach (var owner in owners)
                foreach (var file in RequiredRows(owner,"files").Where(f => Text(f,"path") == path)) file["path"] = copy;
            evidence.Add(copy);
            // Commit the replacement path before touching the public copy.
            Save();
            return true;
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

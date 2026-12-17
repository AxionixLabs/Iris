using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    internal static class UpdateStartup
    {
        internal const string ProbeArgument = "--update-startup-probe";
        private const string TransitionMutex = "Local\\Iris.Native.UpdateStartup";
        private const int StartupTimeoutMilliseconds = 30000;
        private const uint AutomaticRestartIdleMilliseconds = 3 * 60 * 60 * 1000;

        internal static bool IsIdleForAutomaticRestart(uint now, uint lastInput)
        {
            uint elapsed = unchecked(now - lastInput);
            return elapsed >= AutomaticRestartIdleMilliseconds && elapsed <= Int32.MaxValue;
        }

        internal static void Schedule(string root, string version, string target, string currentPath)
        {
            string currentFile = Path.Combine(root, "current.json");
            Dictionary<string, object> current = Read(currentFile);
            if (!SamePath(Value(current, "path"), currentPath) || !IsVersionDirectory(root, target))
                throw new InvalidOperationException("请从已安装的 Iris 启动后再应用更新");

            string path = Path.Combine(root, "pending-update.json");
            if (WasRejected(root, target))
                throw new InvalidOperationException("该更新包启动验收失败，已保留当前版本");

            WriteAtomic(path, new Dictionary<string, object>
            {
                { "version", version }, { "path", target }, { "state", "pending" }
            });
        }

        internal static bool WasRejected(string root, string target)
        {
            string marker = RejectionMarker(root, target);
            if (marker != null && File.Exists(marker)) return true;
            Dictionary<string, object> pending = Read(Path.Combine(root, "pending-update.json"));
            return Value(pending, "state") == "failed" && SamePath(Value(pending, "path"), target);
        }

        // 已安装宿主在持有应用单实例锁之前试启动候选，失败时由原宿主继续正常初始化。
        internal static bool TryLaunchPending(string root, string currentPath, string[] args, string instanceMutex)
        {
            string pendingFile = Path.Combine(root, "pending-update.json");
            using (Mutex gate = new Mutex(false, TransitionMutex))
            {
                try { gate.WaitOne(); } catch (AbandonedMutexException) { }
                try
                {
                    if (InstanceRunning(instanceMutex)) return false;
                    string currentFile = Path.Combine(root, "current.json");
                    Dictionary<string, object> current = Read(currentFile);
                    string active = Value(current, "path");
                    if (!SamePath(active, currentPath))
                    {
                        // 另一个启动进程可能已提交新版。
                        if (!IsVersionDirectory(root, active)) return false;
                        using (Process process = Start(active, args)) return process != null;
                    }

                    Dictionary<string, object> pending = Read(pendingFile);
                    string target = Value(pending, "path");
                    string state = Value(pending, "state");
                    if (state != "pending" && state != "testing") return false;
                    if (SamePath(target, active))
                    {
                        File.Delete(pendingFile);
                        return false;
                    }
                    if (WasRejected(root, target)) return false;
                    if (state == "testing" || !IsVersionDirectory(root, target))
                    {
                        Fail(pendingFile, pending, "中断的验收或候选版本文件缺失");
                        return false;
                    }

                    pending["state"] = "testing";
                    WriteAtomic(pendingFile, pending);
                    return Trial(currentFile, current, pendingFile, pending, args);
                }
                finally { gate.ReleaseMutex(); }
            }
        }

        internal static bool ReportReady(string probe)
        {
            using (EventWaitHandle ready = EventWaitHandle.OpenExisting(EventName(probe, "Ready")))
            using (EventWaitHandle accepted = EventWaitHandle.OpenExisting(EventName(probe, "Accepted")))
            {
                ready.Set();
                return accepted.WaitOne(10000);
            }
        }

        private static bool Trial(string currentFile, Dictionary<string, object> current,
            string pendingFile, Dictionary<string, object> pending, string[] args)
        {
            string probe = Guid.NewGuid().ToString("N");
            string target = Value(pending, "path");
            Process candidate = null;
            bool committed = false;
            try
            {
                using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, EventName(probe, "Ready")))
                using (var accepted = new EventWaitHandle(false, EventResetMode.ManualReset, EventName(probe, "Accepted")))
                {
                    candidate = Start(target, args.Concat(new[] { ProbeArgument, probe }));
                    if (candidate == null) throw new InvalidOperationException("无法启动候选版本");
                    Stopwatch elapsed = Stopwatch.StartNew();
                    while (!candidate.HasExited)
                    {
                        long remaining = StartupTimeoutMilliseconds - elapsed.ElapsedMilliseconds;
                        if (remaining <= 0) break;
                        if (!ready.WaitOne((int)Math.Min(100, remaining))) continue;
                        if (candidate.HasExited) break;
                        WriteAtomic(currentFile, new Dictionary<string, object>
                        {
                            { "version", Value(pending, "version") }, { "path", target },
                            { "previousVersion", Value(current, "version") }, { "previousPath", Value(current, "path") },
                            { "updatedAt", DateTime.UtcNow.ToString("o") }
                        });
                        committed = true;
                        accepted.Set();
                        NativeLog.Write("update.startup.accepted version=" + Value(pending, "version"));
                        File.Delete(pendingFile);
                        return true;
                    }
                    if (candidate.HasExited)
                        throw new InvalidOperationException("候选版本提前退出，退出码 " + candidate.ExitCode);
                    throw new TimeoutException("候选版本未在 " + StartupTimeoutMilliseconds + " 毫秒内完成启动验收");
                }
            }
            catch (Exception exception)
            {
                if (committed)
                {
                    NativeLog.Write("update.startup.post_commit " + exception.Message);
                    return true;
                }
                if (candidate != null && !candidate.HasExited)
                {
                    try
                    {
                        candidate.Kill();
                        if (!candidate.WaitForExit(5000)) NativeLog.Write("update.startup.candidate_exit_timeout");
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception cleanupError)
                    {
                        NativeLog.Write("update.startup.candidate_stop_failed " + cleanupError.Message);
                    }
                }
                Fail(pendingFile, pending, exception.Message);
                return false;
            }
            finally { if (candidate != null) candidate.Dispose(); }
        }

        private static bool InstanceRunning(string name)
        {
            Mutex existing;
            if (!Mutex.TryOpenExisting(name, out existing)) return false;
            using (existing) return true;
        }

        private static Process Start(string path, IEnumerable<string> args)
        {
            return Process.Start(new ProcessStartInfo
            {
                FileName = Path.Combine(path, "Iris.Native.exe"), WorkingDirectory = path,
                Arguments = String.Join(" ", args.Select(Quote)), UseShellExecute = false
            });
        }

        private static string Quote(string value)
        {
            return "\"" + System.Text.RegularExpressions.Regex.Replace(value, @"(\\*)(""|$)",
                match => match.Groups[1].Value + match.Groups[1].Value +
                    (match.Groups[2].Value == "\"" ? "\\\"" : "")) + "\"";
        }

        private static string EventName(string probe, string phase)
        {
            return "Local\\Iris.Native.Update." + probe + "." + phase;
        }

        private static bool IsVersionDirectory(string root, string path)
        {
            if (String.IsNullOrEmpty(path) || !Path.IsPathRooted(path)) return false;
            string versionPath = Path.GetFullPath(path);
            string app = Path.Combine(root, "App");
            return SamePath(Path.GetDirectoryName(versionPath), app) &&
                File.Exists(Path.Combine(versionPath, "Iris.Native.exe")) &&
                (File.GetAttributes(app) & FileAttributes.ReparsePoint) == 0 &&
                (File.GetAttributes(versionPath) & FileAttributes.ReparsePoint) == 0 &&
                (File.GetAttributes(Path.Combine(versionPath, "Iris.Native.exe")) & FileAttributes.ReparsePoint) == 0;
        }

        private static bool SamePath(string first, string second)
        {
            return !String.IsNullOrEmpty(first) && !String.IsNullOrEmpty(second) &&
                String.Equals(Path.GetFullPath(first).TrimEnd(Path.DirectorySeparatorChar),
                    Path.GetFullPath(second).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase);
        }

        private static string Value(Dictionary<string, object> data, string name)
        {
            object value;
            return data.TryGetValue(name, out value) ? value as string ?? "" : "";
        }

        private static Dictionary<string, object> Read(string path)
        {
            return File.Exists(path)
                ? new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path))
                    ?? new Dictionary<string, object>()
                : new Dictionary<string, object>();
        }

        private static void Fail(string file, Dictionary<string, object> pending, string reason)
        {
            pending["state"] = "failed";
            pending["reason"] = reason;
            pending["failedAt"] = DateTime.UtcNow.ToString("o");
            WriteAtomic(file, pending);
            string marker = RejectionMarker(Path.GetDirectoryName(file), Value(pending, "path"));
            if (marker != null)
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(marker));
                    WriteAtomic(marker, pending);
                }
                catch (IOException exception) { NativeLog.Write("update.startup.rejection_record_failed " + exception.Message); }
                catch (UnauthorizedAccessException exception) { NativeLog.Write("update.startup.rejection_record_failed " + exception.Message); }
            }
            NativeLog.Write("update.startup.rolled_back version=" + Value(pending, "version") + " reason=" + reason);
        }

        private static string RejectionMarker(string root, string target)
        {
            if (String.IsNullOrEmpty(target) || !Path.IsPathRooted(target)) return null;
            string fullPath = Path.GetFullPath(target).TrimEnd(Path.DirectorySeparatorChar);
            if (!SamePath(Path.GetDirectoryName(fullPath), Path.Combine(root, "App"))) return null;
            return Path.Combine(root, "rejected-updates", Path.GetFileName(fullPath) + ".json");
        }

        private static void WriteAtomic(string path, Dictionary<string, object> value)
        {
            string temporary = path + ".new-" + Guid.NewGuid().ToString("N");
            try
            {
                using (var stream = new FileStream(temporary, FileMode.CreateNew))
                {
                    byte[] bytes = System.Text.Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(value));
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush(true);
                }
                if (File.Exists(path)) File.Replace(temporary, path, null);
                else File.Move(temporary, path);
            }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }
    }
}

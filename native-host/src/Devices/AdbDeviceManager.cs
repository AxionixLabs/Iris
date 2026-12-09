using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace DeskFlow.Native
{
    /// <summary>
    /// 表示某一时刻的 ADB 设备列表不可变快照，供各业务模块安全读取或广播通知。
    /// </summary>
    internal sealed class AdbDeviceSnapshot
    {
        internal readonly long Revision;
        internal readonly bool Initialized;
        internal readonly bool Available;
        internal readonly bool Tracking;
        internal readonly string AdbPath;
        internal readonly string Error;
        internal readonly string TrackingError;
        private readonly Dictionary<string, object>[] devices;
        private readonly Dictionary<string, object>[] changes;

        internal AdbDeviceSnapshot(long revision, bool initialized, bool available, bool tracking,
            string adbPath, string error, string trackingError, IEnumerable<Dictionary<string, object>> devices,
            IEnumerable<Dictionary<string, object>> changes)
        {
            Revision = revision;
            Initialized = initialized;
            Available = available;
            Tracking = tracking;
            AdbPath = adbPath;
            Error = error;
            TrackingError = trackingError;
            this.devices = Copy(devices);
            this.changes = Copy(changes);
        }

        internal Dictionary<string, object>[] Devices { get { return Copy(devices); } }
        internal bool IsOnline(string serial) { return StateOf(serial) == "device"; }
        /// <summary>
        /// 返回指定设备本次保持在线（<c>device</c>）状态的起始连接修订号；
        /// 用于区分设备拔插重连前后的不同连接会话，避免旧会话误复用。
        /// </summary>
        internal long ConnectionRevisionOf(string serial)
        {
            Dictionary<string, object> device = devices.FirstOrDefault(item =>
                String.Equals((string)item["serial"], serial, StringComparison.OrdinalIgnoreCase));
            if (device == null || (string)device["state"] != "device") return 0;
            object value;
            return device.TryGetValue("connection_revision", out value) ? Convert.ToInt64(value) : Revision;
        }
        internal string StateOf(string serial)
        {
            Dictionary<string, object> device = devices.FirstOrDefault(item =>
                String.Equals((string)item["serial"], serial, StringComparison.OrdinalIgnoreCase));
            return device == null ? "disconnected" : (string)device["state"];
        }

        internal Dictionary<string, object> ToDictionary()
        {
            return new Dictionary<string, object>
            {
                { "ok", Initialized && Error.Length == 0 }, { "initialized", Initialized },
                { "adb_available", Available }, { "adb_path", AdbPath },
                { "revision", Revision }, { "tracking", Tracking },
                { "message", Error }, { "tracking_error", TrackingError },
                { "devices", Devices }, { "changes", Copy(changes) }
            };
        }

        private static Dictionary<string, object>[] Copy(IEnumerable<Dictionary<string, object>> source)
        {
            return source.Select(item => new Dictionary<string, object>(item)).ToArray();
        }
    }

    // 统一接管所有业务模块的 ADB 设备发现与状态追踪。
    // 监听流在无设备变化时保持静默属于正常行为，仅当设备列表变更时才会发送带长度前缀的完整快照。
    internal sealed class AdbDeviceManager : IDisposable
    {
        private readonly object gate = new object();
        private readonly object refreshGate = new object();
        private readonly object serverGate = new object();
        private readonly Func<string> adbProvider;
        private readonly Action<Process> processTracker;
        private readonly ManualResetEvent stop = new ManualResetEvent(false);
        private readonly AutoResetEvent refreshRequested = new AutoResetEvent(false);
        private readonly int validationIntervalMs;
        private readonly int retryIntervalMs;
        private Thread trackingThread;
        private Thread validationThread;
        private Process trackingProcess;
        private Process validationProcess;
        private Process preparationProcess;
        private string preparedAdbPath = "";
        private bool started;
        private bool disposed;
        private bool initialized;
        private bool available;
        private bool tracking;
        private string adbPath = "";
        private string error = "";
        private string trackingError = "";
        private long revision;
        private long streamEpoch;
        private Dictionary<string, object>[] devices = new Dictionary<string, object>[0];
        private AdbDeviceSnapshot snapshot = new AdbDeviceSnapshot(0, false, false, false, "", "", "",
            new Dictionary<string, object>[0], new Dictionary<string, object>[0]);

        internal event Action<AdbDeviceSnapshot> Changed;

        internal AdbDeviceManager(Func<string> adbProvider, Action<Process> processTracker,
            int validationIntervalMs = 60000, int retryIntervalMs = 1000)
        {
            this.adbProvider = adbProvider;
            this.processTracker = processTracker;
            this.validationIntervalMs = Math.Max(100, validationIntervalMs);
            this.retryIntervalMs = Math.Max(50, retryIntervalMs);
        }

        internal AdbDeviceSnapshot Current { get { lock (gate) return snapshot; } }

        internal void Start()
        {
            lock (gate)
            {
                if (started || disposed) return;
                started = true;
                trackingThread = new Thread(TrackLoop) { IsBackground = true, Name = "DeskFlow ADB events" };
                validationThread = new Thread(ValidateLoop) { IsBackground = true, Name = "DeskFlow ADB validation" };
                trackingThread.Start();
                validationThread.Start();
            }
        }

        internal AdbDeviceSnapshot GetSnapshot(bool forceRefresh = false)
        {
            Start();
            if (forceRefresh) Refresh(false);
            else if (!Current.Initialized) Refresh(true);
            return Current;
        }

        /// <summary>
        /// 后台低频兜底校验循环：在监听流异常或初始化阶段定时探测设备列表，出错时采用指数退避（上限 30 秒）避免高频空转。
        /// </summary>
        private void ValidateLoop()
        {
            WaitHandle[] waits = { stop, refreshRequested };
            int retry = retryIntervalMs;
            do
            {
                Refresh(false);
                bool failed = Current.Error.Length > 0;
                int delay = failed ? retry : validationIntervalMs;
                retry = failed ? Math.Min(retry * 2, 30000) : retryIntervalMs;
                if (WaitHandle.WaitAny(waits, delay) == 0) return;
            } while (!stop.WaitOne(0));
        }

        private void Refresh(bool onlyIfUninitialized)
        {
            lock (refreshGate)
            {
                long epoch;
                lock (gate)
                {
                    if (disposed) return;
                    // 将初次并发读取请求与等待单一校验命令期间刚到达的监听快照合并，避免重复执行探测。
                    if (onlyIfUninitialized && initialized) return;
                    epoch = streamEpoch;
                }
                string executable = "";
                string failure = "";
                string output = "";
                try
                {
                    executable = adbProvider() ?? "";
                    if (executable.Length == 0) failure = "未找到 adb，请先安装 Android Platform Tools";
                    else
                    {
                        failure = EnsureServerReady(executable);
                        if (failure.Length == 0) failure = ReadCommand(executable, "devices -l", out output);
                    }
                }
                catch (Exception exception) { failure = "adb 设备校验失败：" + exception.Message; }
                finally { lock (gate) validationProcess = null; }

                AdbDeviceSnapshot update;
                lock (gate)
                {
                    // 较晚返回的轮询结果绝不能覆盖更新的 USB 监听事件快照（通过 streamEpoch 校验代数）。
                    if (disposed || epoch != streamEpoch) return;
                    adbPath = executable;
                    available = executable.Length > 0;
                    initialized = true;
                    error = failure;
                    Dictionary<string, object>[] next = failure.Length == 0 ? ParseDevices(output) : devices.Select(item =>
                    {
                        Dictionary<string, object> failed = new Dictionary<string, object>(item);
                        failed["state"] = "error";
                        failed["state_message"] = failure;
                        return failed;
                    }).ToArray();
                    update = UpdateLocked(next);
                }
                Publish(update);
            }
        }

        /// <summary>
        /// 维持 <c>adb track-devices -l</c> 长连接监听循环，以实时感知设备热插拔与状态变更。
        /// </summary>
        private void TrackLoop()
        {
            int retry = retryIntervalMs;
            while (!stop.WaitOne(0))
            {
                Process process = null;
                string failure = "ADB 设备监听已中断，正在重连";
                StringBuilder diagnostics = new StringBuilder();
                try
                {
                    string executable = adbProvider() ?? "";
                    if (executable.Length == 0) throw new FileNotFoundException("未找到 adb");
                    string preparationError = EnsureServerReady(executable);
                    if (preparationError.Length > 0) throw new IOException(preparationError);
                    process = CreateProcess(executable, "track-devices -l");
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    { if (args.Data != null) lock (diagnostics) { if (diagnostics.Length < 4096) diagnostics.AppendLine(args.Data); } };
                    lock (gate)
                    {
                        if (disposed) return;
                        if (!process.Start()) throw new IOException("无法启动 ADB 设备监听");
                        trackingProcess = process;
                        if (processTracker != null) processTracker(process);
                    }
                    process.BeginErrorReadLine();
                    NativeLog.Event("device.tracking.started", new { adb_path = executable });
                    using (Stream stream = new AdbTrackingStream(process.StandardOutput.BaseStream))
                    while (!stop.WaitOne(0))
                    {
                        string payload = ReadSnapshot(stream);
                        AdbDeviceSnapshot update;
                        lock (gate)
                        {
                            if (disposed) return;
                            streamEpoch++;
                            adbPath = executable;
                            available = initialized = tracking = true;
                            error = trackingError = "";
                            update = UpdateLocked(ParseDevices(payload));
                        }
                        retry = retryIntervalMs;
                        Publish(update);
                    }
                }
                catch (Exception exception)
                {
                    lock (diagnostics) failure += "：" + (diagnostics.Length > 0 ? diagnostics.ToString().Trim() : exception.Message);
                }
                finally
                {
                    Kill(process);
                    lock (gate) trackingProcess = null;
                    try { if (process != null) process.Dispose(); } catch { }
                }
                lock (gate) if (disposed) return;
                lock (serverGate) preparedAdbPath = "";
                NativeLog.Event("device.tracking.failed", new { message = failure });
                AdbDeviceSnapshot interrupted;
                lock (gate)
                {
                    if (disposed) return;
                    tracking = false;
                    trackingError = failure;
                    interrupted = UpdateLocked(devices);
                }
                Publish(interrupted);
                // 监听连接中断时触发一次兜底查询；绝不强行终止或重启 ADB server，因为该守护进程可能正由其他应用共享。
                refreshRequested.Set();
                if (stop.WaitOne(retry)) return;
                retry = Math.Min(retry * 2, 30000);
            }
        }

        private string EnsureServerReady(string executable)
        {
            lock (serverGate)
            {
                lock (gate) if (disposed) return "设备服务已关闭";
                if (String.Equals(preparedAdbPath, executable, StringComparison.OrdinalIgnoreCase)) return "";
                string output;
                string failure = ReadCommand(executable, "start-server", out output);
                if (failure.Length == 0) preparedAdbPath = executable;
                return failure;
            }
        }

        private string ReadCommand(string executable, string arguments, out string output)
        {
            output = "";
            Stopwatch elapsed = Stopwatch.StartNew();
            using (Process process = CreateProcess(executable, arguments))
            {
                StringBuilder stdout = new StringBuilder(), stderr = new StringBuilder();
                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                { if (args.Data != null) lock (stdout) { if (stdout.Length < 1024 * 1024) stdout.AppendLine(args.Data); } };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                { if (args.Data != null) lock (stderr) { if (stderr.Length < 4096) stderr.AppendLine(args.Data); } };
                try
                {
                    lock (gate)
                    {
                        if (disposed) return "设备服务已关闭";
                        if (!process.Start()) throw new IOException("无法启动 adb 设备检测");
                        if (arguments == "start-server") preparationProcess = process;
                        else validationProcess = process;
                        // 冷启动 start-server 时可能拉起全局共享的 ADB 守护进程。
                        // 不将其纳入随宿主关闭而强杀的子进程作业对象；本管理器仅持有短生命周期的准备命令客户端。
                        if (processTracker != null && arguments != "start-server") processTracker(process);
                    }
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    if (!process.WaitForExit(6000))
                    {
                        Kill(process);
                        NativeLog.Event("device.discovery.command_failed", new { command = arguments, elapsed_ms = elapsed.ElapsedMilliseconds, message = "连接 adb 超时" });
                        return "连接 adb 超时，正在重试";
                    }
                    process.WaitForExit();
                    lock (stdout) output = stdout.ToString();
                    string diagnostics;
                    lock (stderr) diagnostics = stderr.ToString().Trim();
                    string failure = process.ExitCode == 0 ? "" : diagnostics.Length > 0 ? diagnostics : "adb 设备检测失败，正在重试";
                    NativeLog.Event("device.discovery.command_complete", new { command = arguments, exit_code = process.ExitCode,
                        elapsed_ms = elapsed.ElapsedMilliseconds, output = output, stderr = diagnostics, error = failure });
                    return failure;
                }
                finally
                {
                    lock (gate)
                    {
                        if (preparationProcess == process) preparationProcess = null;
                        if (validationProcess == process) validationProcess = null;
                    }
                }
            }
        }

        // 在持锁状态下比对前后设备集合与元数据；若无任何变化则返回 null，跳过无意义的快照重建与事件广播。
        private AdbDeviceSnapshot UpdateLocked(Dictionary<string, object>[] next)
        {
            Dictionary<string, Dictionary<string, object>> before = devices.ToDictionary(item => (string)item["serial"], StringComparer.OrdinalIgnoreCase);
            Dictionary<string, Dictionary<string, object>> after = next.ToDictionary(item => (string)item["serial"], StringComparer.OrdinalIgnoreCase);
            List<Dictionary<string, object>> changes = new List<Dictionary<string, object>>();
            foreach (string serial in before.Keys.Union(after.Keys, StringComparer.OrdinalIgnoreCase))
            {
                string previous = before.ContainsKey(serial) ? (string)before[serial]["state"] : "disconnected";
                string current = after.ContainsKey(serial) ? (string)after[serial]["state"] : "disconnected";
                if (after.ContainsKey(serial))
                {
                    object connectedRevision;
                    after[serial]["connection_revision"] = current != "device" ? 0L :
                        previous == "device" && before[serial].TryGetValue("connection_revision", out connectedRevision)
                            ? Convert.ToInt64(connectedRevision) : revision + 1;
                }
                if (previous != current) changes.Add(new Dictionary<string, object>
                { { "serial", serial }, { "previous_state", previous }, { "state", current } });
            }
            bool sameDevices = devices.Length == next.Length && devices.Zip(next, (left, right) =>
                left.Count == right.Count && left.All(pair => right.ContainsKey(pair.Key) && Equals(pair.Value, right[pair.Key]))).All(equal => equal);
            if (sameDevices && snapshot.Initialized == initialized && snapshot.Available == available &&
                snapshot.Tracking == tracking && snapshot.AdbPath == adbPath && snapshot.Error == error && snapshot.TrackingError == trackingError)
                return null;
            devices = next;
            snapshot = new AdbDeviceSnapshot(++revision, initialized, available, tracking, adbPath, error, trackingError, next, changes);
            return snapshot;
        }

        // 广播快照变更并隔离各订阅者异常，防止单个业务模块的回调失败影响其余模块接收设备更新。
        private void Publish(AdbDeviceSnapshot update)
        {
            if (update == null) return;
            lock (gate) if (disposed) return;
            NativeLog.Event("device.discovery.changed", update.ToDictionary());
            Action<AdbDeviceSnapshot> handler = Changed;
            if (handler == null) return;
            foreach (Action<AdbDeviceSnapshot> subscriber in handler.GetInvocationList())
            {
                try { subscriber(update); }
                catch (Exception exception) { NativeLog.Write("device state subscriber failed: " + exception.Message); }
            }
        }

        internal static Dictionary<string, object>[] ParseDevices(string output)
        {
            Dictionary<string, Dictionary<string, object>> parsed = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            foreach (string raw in (output ?? "").Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string line = raw.Trim();
                if (line.StartsWith("List of devices", StringComparison.OrdinalIgnoreCase) || line.StartsWith("*")) continue;
                string[] parts = Regex.Split(line, @"\s+");
                if (parts.Length < 2) continue;
                string state = NormalizeState(parts[1]);
                Dictionary<string, object> item = new Dictionary<string, object>
                {
                    { "serial", parts[0] }, { "state", state }, { "adb_state", parts[1] },
                    { "state_message", StateMessage(state) },
                    { "model", "" }, { "product", "" }, { "device", "" },
                    { "manufacturer", "" }, { "brand", "" }, { "android_version", "" },
                    { "sdk", "" }, { "resolution", "-" }, { "battery", "-" }, { "storage", "-" },
                    { "connection", parts[0].Contains(":") ? "Wi-Fi" : "USB" }
                };
                for (int index = 2; index < parts.Length; index++)
                {
                    int separator = parts[index].IndexOf(':');
                    if (separator <= 0) continue;
                    string key = parts[index].Substring(0, separator);
                    if (key == "model" || key == "product" || key == "device") item[key] = parts[index].Substring(separator + 1);
                }
                parsed[parts[0]] = item;
            }
            return parsed.Values.OrderBy(item => (string)item["serial"], StringComparer.OrdinalIgnoreCase).ToArray();
        }

        internal static string NormalizeState(string state)
        {
            switch ((state ?? "").ToLowerInvariant())
            {
                case "device": return "device";
                case "unauthorized": return "unauthorized";
                case "offline": return "offline";
                case "connecting": case "authorizing": return "connecting";
                case "disconnected": return "disconnected";
                default: return "error";
            }
        }

        internal static string StateMessage(string state)
        {
            switch (state)
            {
                case "device": return "设备已连接";
                case "unauthorized": return "请在手机上确认 USB 调试授权";
                case "connecting": return "正在连接设备，请等待 ADB 初始化";
                case "offline": return "设备离线，请检查 USB 连接或重新连接设备";
                case "disconnected": return "设备已断开，等待重新连接";
                default: return "设备异常，请检查调试权限及设备运行模式";
            }
        }

        // 按 ADB 协议读取 4 字节十六进制长度前缀及对应 UTF-8 载荷，同时限制最大帧长以防止异常流导致内存暴涨。
        internal static string ReadSnapshot(Stream stream)
        {
            byte[] header = ReadExact(stream, 4);
            int length;
            if (!Int32.TryParse(Encoding.ASCII.GetString(header), NumberStyles.AllowHexSpecifier,
                CultureInfo.InvariantCulture, out length) || length < 0 || length > 65535)
                throw new InvalidDataException("ADB 设备监听帧长度无效");
            return Encoding.UTF8.GetString(ReadExact(stream, length));
        }

        private static byte[] ReadExact(Stream stream, int length)
        {
            byte[] buffer = new byte[length];
            for (int offset = 0; offset < length; )
            {
                int read = stream.Read(buffer, offset, length - offset);
                if (read == 0) throw new EndOfStreamException("ADB 设备监听连接已关闭");
                offset += read;
            }
            return buffer;
        }

        private static Process CreateProcess(string executable, string arguments)
        {
            return new Process { StartInfo = new ProcessStartInfo(executable, arguments)
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true } };
        }

        private static void Kill(Process process)
        {
            try { if (process != null && !process.HasExited) { process.Kill(); process.WaitForExit(1000); } } catch { }
        }

        /// <summary>
        /// 停止设备监听与校验线程并终止活跃子进程；仅在确认后台线程已退出后才释放同步句柄，防止并发访问已销毁对象。
        /// </summary>
        public void Dispose()
        {
            Process tracker;
            Process validation;
            Process preparation;
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                stop.Set();
                tracker = trackingProcess;
                validation = validationProcess;
                preparation = preparationProcess;
            }
            Kill(tracker);
            Kill(validation);
            Kill(preparation);
            if (trackingThread != null && trackingThread != Thread.CurrentThread) trackingThread.Join(2500);
            if (validationThread != null && validationThread != Thread.CurrentThread) validationThread.Join(2500);
            if ((trackingThread == null || !trackingThread.IsAlive) &&
                (validationThread == null || !validationThread.IsAlive))
            {
                stop.Dispose();
                refreshRequested.Dispose();
            }
        }
    }
}

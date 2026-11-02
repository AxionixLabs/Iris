using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace DeskFlow.Native
{
    internal sealed class AndroidDeviceService : IDisposable
    {
        private sealed class CommandResult
        {
            internal int ExitCode;
            internal string Output = "";
            internal string Error = "";
            internal bool TimedOut;
        }

        private readonly object gate = new object();
        private readonly string outputDirectory;
        private string adbPath;
        private string scrcpyPath;
        private Process logProcess;
        private StreamWriter logWriter;
        private string logSerial = "";
        private string logTargetPackage = "";
        private string logPath = "";
        private string lastLogPath = "";
        private DateTime logStartedAt;
        private Process recordingProcess;
        private string recordingSerial = "";
        private string recordingRemotePath = "";
        private string recordingLocalPath = "";
        private string lastRecordingPath = "";
        private DateTime recordingStartedAt;
        private bool recordingUsesScrcpy;
        private IntPtr recordingWindowHandle = IntPtr.Zero;
        private StringBuilder recordingDiagnostics = new StringBuilder();
        private Process mirrorProcess;
        private string mirrorSerial = "";
        private string mirrorError = "";
        private IntPtr mirrorWindowHandle = IntPtr.Zero;
        private IntPtr mirrorParentHandle = IntPtr.Zero;
        private int mirrorTargetWidth;
        private int mirrorTargetHeight;
        private int mirrorGeneration;
        private StringBuilder mirrorDiagnostics = new StringBuilder();
        private readonly ChildProcessJob childProcesses;
        private readonly PhoneMonitorService phoneMonitor;

        internal AndroidDeviceService()
        {
            outputDirectory = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "DeskFlow", "DeviceTools");
            Directory.CreateDirectory(outputDirectory);
            adbPath = FindAdb();
            scrcpyPath = FindScrcpy();
            childProcesses = new ChildProcessJob();
            phoneMonitor = new PhoneMonitorService(
                delegate { return EnsureAdb(); },
                delegate { return EnsureScrcpy(); },
                outputDirectory,
                TrackChildProcess);
        }

        internal string OutputDirectory { get { return outputDirectory; } }

        internal object GetDevices()
        {
            string executable = EnsureAdb();
            if (String.IsNullOrWhiteSpace(executable))
                return Result(false, "未找到 adb，请安装 Android Platform Tools 并加入 PATH");

            CommandResult result = Run(executable, "devices -l", 6000);
            if (result.TimedOut) return Result(false, "连接 adb 超时");
            if (result.ExitCode != 0) return Result(false, Message(result, "adb 无法读取设备"));

            List<Dictionary<string, object>> devices = ParseDevices(result.Output);
            foreach (Dictionary<string, object> device in devices)
            {
                if (Value(device, "state") == "device") EnrichDevice(executable, device);
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "adb_available", true },
                { "adb_path", executable },
                { "output_dir", outputDirectory },
                { "devices", devices.ToArray() }
            };
        }

        internal Dictionary<string, object> GetLogApplications(string serial)
        {
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;

            CommandResult result = Run(executable,
                DeviceArgs(serial, "shell pm list packages -3"), 15000);
            if (result.TimedOut) return Result(false, "读取手机应用列表超时");
            if (result.ExitCode != 0) return Result(false, Message(result, "无法读取手机应用列表"));

            Dictionary<string, object>[] applications = Regex.Matches(result.Output ?? "", @"(?m)^package:([^\s]+)\s*$")
                .Cast<Match>()
                .Select(match => match.Groups[1].Value.Trim())
                .Where(packageName => Regex.IsMatch(packageName, @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$"))
                .Where(packageName => packageName.IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(packageName => packageName, StringComparer.OrdinalIgnoreCase)
                .Select(packageName => new Dictionary<string, object>
                {
                    { "name", packageName },
                    { "package", packageName }
                })
                .ToArray();

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "apps", applications }
            };
        }

        internal object GetState()
        {
            Dictionary<string, object> monitorState = phoneMonitor.GetState();
            lock (gate)
            {
                RefreshLogState();
                bool recordingRunning = recordingProcess != null && !HasExited(recordingProcess);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "adb_available", !String.IsNullOrWhiteSpace(EnsureAdb()) },
                    { "output_dir", outputDirectory },
                    { "log", new Dictionary<string, object>
                        {
                            { "active", logProcess != null },
                            { "device", logSerial },
                            { "target_package", logTargetPackage },
                            { "path", logProcess != null ? logPath : lastLogPath },
                            { "started_at", logProcess != null ? logStartedAt.ToString("HH:mm:ss") : "" }
                        }
                    },
                    { "recording", new Dictionary<string, object>
                        {
                            { "active", recordingSerial.Length > 0 },
                            { "running", recordingRunning },
                            { "awaiting_save", recordingSerial.Length > 0 && !recordingRunning },
                            { "device", recordingSerial },
                            { "backend", recordingSerial.Length > 0 ? (recordingUsesScrcpy ? "scrcpy" : "screenrecord") : "" },
                            { "path", recordingSerial.Length > 0 ? recordingLocalPath : lastRecordingPath },
                            { "started_at", recordingSerial.Length > 0 ? recordingStartedAt.ToString("HH:mm:ss") : "" }
                        }
                    },
                    { "monitor", monitorState }
                };
            }
        }

        internal Dictionary<string, object> StartMonitor(string serial, string deviceName, IEnumerable<string> packages)
        {
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            lock (gate)
            {
                RefreshLogState();
                if (logProcess != null || recordingSerial.Length > 0)
                    return Result(false, "请先停止当前日志抓取或屏幕录制任务");
            }
            return phoneMonitor.Start(serial, deviceName, packages);
        }

        internal Dictionary<string, object> StopMonitor() { return phoneMonitor.Stop(); }
        internal Dictionary<string, object> DiscardMonitor(string sessionId) { return phoneMonitor.Discard(sessionId); }
        internal Dictionary<string, object> KeepMonitor(string sessionId) { return phoneMonitor.Keep(sessionId); }
        internal Dictionary<string, object> SubmitMonitorAnalysis(string sessionId, double defectSecond,
            string packageName, string applicationName, string productId, string productName,
            string bugType, string assigneeAccount, string assigneeName, bool uploadVideo, int videoRadius,
            string submissionSource, string zentaoToken)
        {
            return phoneMonitor.SubmitAnalysis(sessionId, defectSecond, packageName, applicationName,
                productId, productName, bugType, assigneeAccount, assigneeName, uploadVideo, videoRadius,
                submissionSource, zentaoToken);
        }

        internal Dictionary<string, object> GetMonitorAnalysis(string submissionId)
        {
            return phoneMonitor.GetAnalysisStatus(submissionId);
        }

        internal Dictionary<string, object> GetLogRecords(string serial)
        {
            return phoneMonitor.GetLogRecords(serial, ActiveLogPath());
        }

        internal Dictionary<string, object> DeleteLogRecords(string serial, IEnumerable<string> recordIds)
        {
            return phoneMonitor.DeleteLogRecords(serial, recordIds, ActiveLogPath());
        }

        internal Dictionary<string, object> PrepareLogRecordAnalysis(string serial, string recordId)
        {
            return phoneMonitor.PrepareLogRecordAnalysis(serial, recordId, ActiveLogPath());
        }

        internal Dictionary<string, object> SubmitLogRecordAnalysis(string serial, string recordId,
            double defectSecond, string packageName, string applicationName, string productId,
            string productName, string bugType, string assigneeAccount, string assigneeName,
            bool uploadVideo, int videoRadius, string submissionSource, string zentaoToken)
        {
            return phoneMonitor.SubmitLogRecordAnalysis(serial, recordId, ActiveLogPath(), defectSecond,
                packageName, applicationName, productId, productName, bugType, assigneeAccount,
                assigneeName, uploadVideo, videoRadius, submissionSource, zentaoToken);
        }

        internal Dictionary<string, object> StartMirror(string serial, IntPtr parentHandle, Action<bool> availabilityChanged)
        {
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            string recorder = EnsureScrcpy();
            if (String.IsNullOrWhiteSpace(recorder))
                return Result(false, "未找到 scrcpy，请安装 scrcpy 并加入 PATH");

            lock (gate)
            {
                RefreshMirrorState();
                if (mirrorProcess != null && mirrorSerial == serial && !HasExited(mirrorProcess))
                    return MirrorState();

                int requestedWidth = mirrorTargetWidth;
                int requestedHeight = mirrorTargetHeight;
                StopMirrorLocked();
                mirrorTargetWidth = requestedWidth;
                mirrorTargetHeight = requestedHeight;
                Process process = null;
                StringBuilder diagnostics = new StringBuilder();
                try
                {
                    process = CreateProcess(recorder,
                        ScrcpyMirrorArgs(serial, mirrorTargetWidth, mirrorTargetHeight), true);
                    process.EnableRaisingEvents = true;
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    if (!process.Start()) throw new InvalidOperationException("scrcpy 实时画面启动失败");
                    TrackChildProcess(process);
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();

                    mirrorGeneration++;
                    int generation = mirrorGeneration;
                    mirrorProcess = process;
                    mirrorSerial = serial;
                    mirrorError = "";
                    mirrorWindowHandle = IntPtr.Zero;
                    mirrorParentHandle = parentHandle;
                    mirrorDiagnostics = diagnostics;
                    NativeLog.Write("mirror process started serial=" + serial + " pid=" + process.Id);

                    Thread attachThread = new Thread(new ThreadStart(delegate
                    {
                        AttachMirrorWindow(process, serial, generation, parentHandle, diagnostics, availabilityChanged);
                    }));
                    attachThread.IsBackground = true;
                    attachThread.Name = "DeskFlow scrcpy window host";
                    attachThread.Start();
                    return MirrorState();
                }
                catch (Exception exception)
                {
                    try { if (process != null && !HasExited(process)) process.Kill(); } catch { }
                    try { if (process != null) process.Dispose(); } catch { }
                    mirrorProcess = null;
                    mirrorSerial = serial;
                    mirrorError = exception.Message;
                    mirrorWindowHandle = IntPtr.Zero;
                    mirrorParentHandle = IntPtr.Zero;
                    return MirrorState(false);
                }
            }
        }

        internal Dictionary<string, object> GetMirrorState(string serial)
        {
            lock (gate)
            {
                RefreshMirrorState();
                ApplyMirrorBoundsLocked(false);
                if (!String.IsNullOrWhiteSpace(serial) && mirrorSerial != serial)
                    return MirrorState(false, serial, "等待切换设备");
                return MirrorState();
            }
        }

        internal Dictionary<string, object> StopMirror(string serial)
        {
            lock (gate)
            {
                if (!String.IsNullOrWhiteSpace(serial) && mirrorSerial != serial)
                    return Result(true, "实时画面已停止");
                StopMirrorLocked();
                return Result(true, "实时画面已停止");
            }
        }

        internal void ResizeMirror(int width, int height)
        {
            lock (gate)
            {
                mirrorTargetWidth = Math.Max(0, width);
                mirrorTargetHeight = Math.Max(0, height);
                ApplyMirrorBoundsLocked(true);
            }
        }

        private void ApplyMirrorBoundsLocked(bool updateClip)
        {
            if (mirrorWindowHandle == IntPtr.Zero || mirrorTargetWidth <= 0 || mirrorTargetHeight <= 0) return;
            NativeMethods.SetWindowPos(mirrorWindowHandle, IntPtr.Zero, 0, 0, mirrorTargetWidth, mirrorTargetHeight,
                NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_NOZORDER | NativeMethods.SWP_FRAMECHANGED);
        }

        internal bool OwnsMirrorWindow(IntPtr windowHandle)
        {
            if (windowHandle == IntPtr.Zero) return false;
            lock (gate)
            {
                if (mirrorProcess == null || HasExited(mirrorProcess)) return false;
                try
                {
                    uint processId;
                    NativeMethods.GetWindowThreadProcessId(windowHandle, out processId);
                    return processId != 0 && processId == (uint)mirrorProcess.Id;
                }
                catch { return false; }
            }
        }

        internal Dictionary<string, object> StartLog(string serial, string targetPackage)
        {
            DateTime captureStartedAt = LogcatTimeFilter.Normalize(DateTime.Now);
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            if (phoneMonitor.IsActive) return Result(false, "请先停止手机监听");
            targetPackage = (targetPackage ?? "").Trim();
            if (targetPackage.Length > 0 && !Regex.IsMatch(targetPackage, @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$"))
                return Result(false, "应用包名格式不正确");
            lock (gate)
            {
                RefreshLogState();
                if (logProcess != null) return Result(false, "已有日志抓取任务正在运行");
                string processId = "";
                if (targetPackage.Length > 0)
                {
                    CommandResult processIds = Run(executable,
                        DeviceArgs(serial, "shell pidof " + targetPackage), 5000);
                    processId = Regex.Split((processIds.Output ?? "").Trim(), @"\s+")
                        .FirstOrDefault(value => Regex.IsMatch(value, @"^\d+$")) ?? "";
                    if (processId.Length == 0)
                        return Result(false, "指定应用未运行，无法开始抓取日志");
                }
                string logcatCommand = LogcatTimeFilter.BuildCommand(captureStartedAt, processId);
                string timestamp = DateTime.Now.ToString("yyyyMMdd_HHmmss");
                string path = Path.Combine(outputDirectory, "android_log_" + SafePart(serial) + "_" + timestamp + ".txt");
                StreamWriter writer = null;
                Process process = null;
                try
                {
                    writer = new StreamWriter(path, false, new UTF8Encoding(false));
                    writer.AutoFlush = true;
                    writer.WriteLine("# DeskFlow Android log");
                    writer.WriteLine("# Device: " + serial);
                    writer.WriteLine("# Application: " + (targetPackage.Length > 0 ? targetPackage : "all"));
                    writer.WriteLine("# Started: " + captureStartedAt.ToString("yyyy-MM-dd HH:mm:ss.fff"));
                    writer.WriteLine();
                    process = CreateProcess(executable, DeviceArgs(serial, logcatCommand), true);
                    process.EnableRaisingEvents = true;
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (!LogcatTimeFilter.IsAtOrAfter(args.Data, captureStartedAt)) return;
                        lock (gate) { if (logProcess == process && logWriter != null) logWriter.WriteLine(args.Data); }
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data == null) return;
                        lock (gate) { if (logProcess == process && logWriter != null) logWriter.WriteLine("[adb] " + args.Data); }
                    };
                    if (!process.Start()) throw new InvalidOperationException("adb 日志进程启动失败");
                    TrackChildProcess(process);
                    logProcess = process;
                    logWriter = writer;
                    logSerial = serial;
                    logTargetPackage = targetPackage;
                    logPath = path;
                    logStartedAt = captureStartedAt;
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    return Result(true, "已开始抓取日志", path);
                }
                catch (Exception exception)
                {
                    if (process != null) process.Dispose();
                    if (writer != null) writer.Dispose();
                    return Result(false, exception.Message);
                }
            }
        }

        internal Dictionary<string, object> StopLog()
        {
            lock (gate)
            {
                RefreshLogState();
                if (logProcess == null)
                    return lastLogPath.Length > 0 ? Result(true, "日志已保存", lastLogPath) : Result(false, "当前没有日志抓取任务");
                string path = logPath;
                try { if (!logProcess.HasExited) logProcess.Kill(); }
                catch { }
                CleanupLog();
                lastLogPath = path;
                return Result(true, "日志已保存", path);
            }
        }

        internal Dictionary<string, object> StartRecording(string serial)
        {
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            if (phoneMonitor.IsActive) return Result(false, "请先停止手机监听");
            lock (gate)
            {
                if (recordingSerial.Length > 0) return Result(false, "已有录屏任务尚未保存");
                string timestamp = DateTime.Now.ToString("yyyyMMdd_HHmmss");
                string fileName = "android_record_" + SafePart(serial) + "_" + timestamp + ".mp4";
                string remotePath = "/sdcard/" + fileName;
                string localPath = Path.Combine(outputDirectory, fileName);
                string recorder = EnsureScrcpy();
                try
                {
                    bool useScrcpy = !String.IsNullOrWhiteSpace(recorder);
                    if (!useScrcpy) Run(executable, DeviceArgs(serial, "shell rm -f " + Quote(remotePath)), 5000);
                    StringBuilder diagnostics = new StringBuilder();
                    Process process = CreateProcess(
                        useScrcpy ? recorder : executable,
                        useScrcpy
                            ? ScrcpyRecordingArgs(serial, localPath)
                            : DeviceArgs(serial, "shell screenrecord --bit-rate 8000000 --time-limit 180 " + Quote(remotePath)),
                        true);
                    process.EnableRaisingEvents = true;
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    if (!process.Start()) throw new InvalidOperationException("adb 录屏进程启动失败");
                    TrackChildProcess(process);
                    recordingProcess = process;
                    recordingSerial = serial;
                    recordingRemotePath = useScrcpy ? "" : remotePath;
                    recordingLocalPath = localPath;
                    recordingStartedAt = DateTime.Now;
                    recordingUsesScrcpy = useScrcpy;
                    recordingDiagnostics = diagnostics;
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    if (useScrcpy)
                    {
                        recordingWindowHandle = WaitForMainWindow(process, 3000);
                        if (recordingWindowHandle != IntPtr.Zero)
                            NativeMethods.ShowWindow(recordingWindowHandle, NativeMethods.SW_HIDE);
                        if (HasExited(process))
                        {
                            string detail = Diagnostics(diagnostics);
                            ClearRecordingState(false, "");
                            return Result(false, detail.Length > 0 ? detail : "scrcpy 录屏启动失败");
                        }
                    }
                    return Result(true, useScrcpy ? "已使用 scrcpy 开始录屏，最长 3 分钟" : "已开始录屏，最长 3 分钟", localPath);
                }
                catch (Exception exception)
                {
                    ClearRecordingState(false, "");
                    return Result(false, exception.Message);
                }
            }
        }

        internal Dictionary<string, object> StopRecording()
        {
            string serial;
            string remotePath;
            string localPath;
            Process process;
            bool useScrcpy;
            IntPtr windowHandle;
            StringBuilder diagnostics;
            string executable = EnsureAdb();
            lock (gate)
            {
                if (recordingSerial.Length == 0) return Result(false, "当前没有录屏任务");
                serial = recordingSerial;
                remotePath = recordingRemotePath;
                localPath = recordingLocalPath;
                process = recordingProcess;
                useScrcpy = recordingUsesScrcpy;
                windowHandle = recordingWindowHandle;
                diagnostics = recordingDiagnostics;
            }

            if (useScrcpy)
            {
                if (process != null && !HasExited(process))
                {
                    bool closeSent = windowHandle != IntPtr.Zero &&
                        NativeMethods.PostMessage(windowHandle, NativeMethods.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                    if (!closeSent) closeSent = process.CloseMainWindow();
                    try
                    {
                        if (!closeSent || !process.WaitForExit(10000))
                        {
                            try { process.Kill(); } catch { }
                            try { process.WaitForExit(1500); } catch { }
                            string detail = Diagnostics(diagnostics);
                            lock (gate) ClearRecordingState(false, "");
                            return Result(false, detail.Length > 0
                                ? "scrcpy 未能正常完成视频封装：" + detail
                                : "scrcpy 未能正常完成视频封装，请重试");
                        }
                    }
                    catch (Exception exception)
                    {
                        try { process.Kill(); } catch { }
                        lock (gate) ClearRecordingState(false, "");
                        return Result(false, "结束 scrcpy 录屏失败：" + exception.Message);
                    }
                }

                string validationError;
                bool valid = IsPlayableMp4(localPath, out validationError);
                lock (gate) ClearRecordingState(valid, localPath);
                return valid
                    ? Result(true, "录屏已保存", localPath)
                    : Result(false, validationError, localPath);
            }

            if (String.IsNullOrWhiteSpace(executable)) return Result(false, "未找到 adb，无法保存录屏");

            if (process != null && !HasExited(process))
            {
                CommandResult pids = Run(executable, DeviceArgs(serial, "shell pidof screenrecord"), 4000);
                string[] activePids = Regex.Split((pids.Output ?? "").Trim(), @"\s+").Where(value => Regex.IsMatch(value, @"^\d+$")).ToArray();
                foreach (string pid in activePids)
                    Run(executable, DeviceArgs(serial, "shell kill -2 " + pid), 4000);
                if (activePids.Length == 0)
                    Run(executable, DeviceArgs(serial, "shell pkill -2 screenrecord"), 4000);
                try
                {
                    if (!process.WaitForExit(4500)) process.Kill();
                }
                catch { try { process.Kill(); } catch { } }
            }

            CommandResult pull = Run(executable,
                DeviceArgs(serial, "pull " + Quote(remotePath) + " " + Quote(localPath)), 120000);
            if (pull.TimedOut) return Result(false, "拉取录屏文件超时，请保持手机连接后重试");
            if (pull.ExitCode != 0 || !File.Exists(localPath))
                return Result(false, Message(pull, "录屏文件拉取失败，请保持手机连接后重试"));
            Run(executable, DeviceArgs(serial, "shell rm -f " + Quote(remotePath)), 5000);

            string fallbackValidationError;
            bool fallbackValid = IsPlayableMp4(localPath, out fallbackValidationError);
            lock (gate)
            {
                ClearRecordingState(fallbackValid, localPath);
            }
            return fallbackValid
                ? Result(true, "录屏已保存", localPath)
                : Result(false, fallbackValidationError, localPath);
        }

        internal Dictionary<string, object> OpenOutputDirectory()
        {
            try
            {
                Directory.CreateDirectory(outputDirectory);
                Process.Start(new ProcessStartInfo(outputDirectory) { UseShellExecute = true });
                return Result(true, "已打开保存目录", outputDirectory);
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        public void Dispose()
        {
            try { StopMirror(""); } catch { }
            try { phoneMonitor.Dispose(); } catch { }
            try { StopLog(); } catch { }
            try { if (recordingSerial.Length > 0) StopRecording(); } catch { }
            try { childProcesses.Dispose(); } catch { }
        }

        private void TrackChildProcess(Process process)
        {
            if (!childProcesses.Add(process))
                NativeLog.Write("child process job assignment failed pid=" + (process == null ? 0 : process.Id));
        }

        private Dictionary<string, object> ValidateDevice(string serial, out string executable)
        {
            executable = EnsureAdb();
            if (String.IsNullOrWhiteSpace(executable)) return Result(false, "未找到 adb，请安装 Android Platform Tools 并加入 PATH");
            if (String.IsNullOrWhiteSpace(serial)) return Result(false, "请先选择手机");
            CommandResult state = Run(executable, DeviceArgs(serial, "get-state"), 5000);
            if (state.ExitCode != 0 || !String.Equals(state.Output.Trim(), "device", StringComparison.OrdinalIgnoreCase))
                return Result(false, Message(state, "手机未连接或尚未授权调试"));
            return null;
        }

        private void EnrichDevice(string executable, Dictionary<string, object> device)
        {
            string serial = Value(device, "serial");
            CommandResult properties = Run(executable, DeviceArgs(serial, "shell getprop"), 6000);
            Dictionary<string, string> props = ParseProperties(properties.Output);
            device["manufacturer"] = Property(props, "ro.product.manufacturer");
            device["brand"] = Property(props, "ro.product.brand");
            device["model"] = First(Property(props, "ro.product.model"), Value(device, "model"), serial);
            device["product"] = First(Property(props, "ro.product.name"), Value(device, "product"));
            device["android_version"] = Property(props, "ro.build.version.release");
            device["sdk"] = Property(props, "ro.build.version.sdk");
            device["connection"] = serial.Contains(":") ? "Wi-Fi" : "USB";

            CommandResult resolution = Run(executable, DeviceArgs(serial, "shell wm size"), 5000);
            Match size = Regex.Match(resolution.Output ?? "", @"Physical size:\s*(\d+x\d+)", RegexOptions.IgnoreCase);
            if (!size.Success) size = Regex.Match(resolution.Output ?? "", @"(\d+x\d+)");
            device["resolution"] = size.Success ? size.Groups[1].Value : "-";

            CommandResult battery = Run(executable, DeviceArgs(serial, "shell dumpsys battery"), 5000);
            string level = MatchValue(battery.Output, @"(?m)^\s*level:\s*(\d+)");
            string temperature = MatchValue(battery.Output, @"(?m)^\s*temperature:\s*(\d+)");
            string batteryText = level.Length > 0 ? level + "%" : "-";
            int rawTemperature;
            if (Int32.TryParse(temperature, out rawTemperature)) batteryText += " · " + (rawTemperature / 10.0).ToString("0.#") + "°C";
            device["battery"] = batteryText;

            CommandResult storage = Run(executable, DeviceArgs(serial, "shell df -h /data"), 5000);
            string[] lines = (storage.Output ?? "").Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            string[] columns = lines.Length > 1 ? Regex.Split(lines[lines.Length - 1].Trim(), @"\s+") : new string[0];
            device["storage"] = columns.Length >= 4 ? columns[2] + " / " + columns[1] : "-";
        }

        private static List<Dictionary<string, object>> ParseDevices(string output)
        {
            List<Dictionary<string, object>> devices = new List<Dictionary<string, object>>();
            foreach (string rawLine in (output ?? "").Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string line = rawLine.Trim();
                if (line.Length == 0 || line.StartsWith("List of devices", StringComparison.OrdinalIgnoreCase) || line.StartsWith("* daemon")) continue;
                string[] parts = Regex.Split(line, @"\s+");
                if (parts.Length < 2) continue;
                Dictionary<string, object> item = new Dictionary<string, object>
                {
                    { "serial", parts[0] }, { "state", parts[1] },
                    { "model", "" }, { "product", "" }, { "device", "" },
                    { "manufacturer", "" }, { "brand", "" }, { "android_version", "" },
                    { "sdk", "" }, { "resolution", "-" }, { "battery", "-" },
                    { "storage", "-" }, { "connection", parts[0].Contains(":") ? "Wi-Fi" : "USB" }
                };
                for (int index = 2; index < parts.Length; index++)
                {
                    int separator = parts[index].IndexOf(':');
                    if (separator <= 0) continue;
                    string key = parts[index].Substring(0, separator);
                    if (item.ContainsKey(key)) item[key] = parts[index].Substring(separator + 1);
                }
                devices.Add(item);
            }
            return devices;
        }

        private static Dictionary<string, string> ParseProperties(string output)
        {
            Dictionary<string, string> result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (Match match in Regex.Matches(output ?? "", @"(?m)^\[([^\]]+)\]:\s*\[(.*)\]\s*$"))
                result[match.Groups[1].Value] = match.Groups[2].Value;
            return result;
        }

        private string ActiveLogPath()
        {
            lock (gate)
            {
                RefreshLogState();
                return logProcess != null ? logPath : "";
            }
        }

        private void RefreshLogState()
        {
            if (logProcess != null && HasExited(logProcess))
            {
                lastLogPath = logPath;
                CleanupLog();
            }
        }

        private void CleanupLog()
        {
            Process process = logProcess;
            logProcess = null;
            logSerial = "";
            logTargetPackage = "";
            logPath = "";
            try { if (process != null) process.Dispose(); } catch { }
            try { if (logWriter != null) logWriter.Dispose(); } catch { }
            logWriter = null;
        }

        private void AttachMirrorWindow(Process process, string serial, int generation, IntPtr parentHandle,
            StringBuilder diagnostics, Action<bool> availabilityChanged)
        {
            bool current = false;
            bool attached = false;
            try
            {
                IntPtr windowHandle = WaitForMainWindow(process, 10000);
                string failure = "";
                if (windowHandle == IntPtr.Zero)
                {
                    failure = Diagnostics(diagnostics);
                    if (failure.Length == 0) failure = "scrcpy 未能创建实时画面窗口";
                }
                else
                {
                    int targetWidth;
                    int targetHeight;
                    lock (gate)
                    {
                        targetWidth = mirrorTargetWidth;
                        targetHeight = mirrorTargetHeight;
                    }
                    attached = EmbedMirrorWindow(windowHandle, parentHandle, targetWidth, targetHeight);
                    if (!attached) failure = "无法将 scrcpy 实时画面嵌入手机工具页";
                }

                lock (gate)
                {
                    current = generation == mirrorGeneration && mirrorProcess == process && mirrorSerial == serial;
                    if (current)
                    {
                        if (attached && !HasExited(process))
                        {
                            mirrorWindowHandle = windowHandle;
                            mirrorParentHandle = parentHandle;
                            mirrorError = "";
                        }
                        else
                        {
                            mirrorWindowHandle = IntPtr.Zero;
                            mirrorError = failure.Length > 0 ? failure : Diagnostics(diagnostics);
                        }
                    }
                }

                if (!current) return;
                if (attached) NativeLog.Write("mirror window attached serial=" + serial + " hwnd=" + windowHandle);
                else NativeLog.Write("mirror window attach failed serial=" + serial + " error=" + failure);
                try { if (availabilityChanged != null) availabilityChanged(attached); } catch { }
                if (!attached)
                {
                    try { if (!HasExited(process)) process.Kill(); } catch { }
                    lock (gate)
                    {
                        if (generation == mirrorGeneration && mirrorProcess == process) mirrorProcess = null;
                    }
                    return;
                }

                try { process.WaitForExit(); } catch { }
                lock (gate)
                {
                    current = generation == mirrorGeneration && mirrorProcess == process;
                    if (current)
                    {
                        string detail = Diagnostics(diagnostics);
                        mirrorError = detail.Length > 0 ? detail : "scrcpy 实时画面已结束";
                        mirrorProcess = null;
                        mirrorWindowHandle = IntPtr.Zero;
                        mirrorParentHandle = IntPtr.Zero;
                    }
                }
                if (current) try { if (availabilityChanged != null) availabilityChanged(false); } catch { }
            }
            catch (Exception exception)
            {
                NativeLog.Write("mirror host thread failed serial=" + serial + ": " + exception);
                try { if (!HasExited(process)) process.Kill(); } catch { }
                lock (gate)
                {
                    current = generation == mirrorGeneration && mirrorProcess == process;
                    if (current)
                    {
                        mirrorError = "实时画面宿主异常：" + exception.Message;
                        mirrorProcess = null;
                        mirrorWindowHandle = IntPtr.Zero;
                        mirrorParentHandle = IntPtr.Zero;
                    }
                }
                if (current) try { if (availabilityChanged != null) availabilityChanged(false); } catch { }
            }
            finally
            {
                try { process.Dispose(); } catch { }
            }
        }

        private static bool EmbedMirrorWindow(IntPtr windowHandle, IntPtr parentHandle, int targetWidth, int targetHeight)
        {
            if (windowHandle == IntPtr.Zero || parentHandle == IntPtr.Zero) return false;
            long style = NativeMethods.GetWindowLongPtr(windowHandle, NativeMethods.GWL_STYLE).ToInt64();
            style &= ~(NativeMethods.WS_POPUP | NativeMethods.WS_CAPTION | NativeMethods.WS_THICKFRAME |
                NativeMethods.WS_MINIMIZEBOX | NativeMethods.WS_MAXIMIZEBOX | NativeMethods.WS_SYSMENU);
            style |= NativeMethods.WS_CHILD | NativeMethods.WS_VISIBLE | NativeMethods.WS_CLIPSIBLINGS | NativeMethods.WS_CLIPCHILDREN;
            NativeMethods.SetWindowLongPtr(windowHandle, NativeMethods.GWL_STYLE, new IntPtr(style));
            NativeMethods.SetParent(windowHandle, parentHandle);
            if (NativeMethods.GetParent(windowHandle) != parentHandle) return false;
            NativeMethods.SetWindowPos(windowHandle, IntPtr.Zero, 0, 0,
                Math.Max(1, targetWidth), Math.Max(1, targetHeight),
                NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_NOZORDER | NativeMethods.SWP_FRAMECHANGED);
            NativeMethods.ShowWindow(windowHandle, NativeMethods.SW_SHOW);
            return true;
        }

        private void RefreshMirrorState()
        {
            if (mirrorProcess == null || !HasExited(mirrorProcess)) return;
            string detail = Diagnostics(mirrorDiagnostics);
            mirrorError = detail.Length > 0 ? detail : "scrcpy 实时画面已结束";
            mirrorWindowHandle = IntPtr.Zero;
            mirrorParentHandle = IntPtr.Zero;
        }

        private Dictionary<string, object> MirrorState(bool ok = true, string serial = null, string error = null)
        {
            bool active = mirrorProcess != null && !HasExited(mirrorProcess);
            bool ready = active && mirrorWindowHandle != IntPtr.Zero && NativeMethods.IsWindow(mirrorWindowHandle);
            return new Dictionary<string, object>
            {
                { "ok", ok },
                { "active", active },
                { "ready", ready },
                { "serial", serial ?? mirrorSerial },
                { "backend", "scrcpy" },
                { "error", error ?? mirrorError }
            };
        }

        private void StopMirrorLocked()
        {
            mirrorGeneration++;
            Process process = mirrorProcess;
            IntPtr windowHandle = mirrorWindowHandle;
            mirrorProcess = null;
            mirrorSerial = "";
            mirrorError = "";
            mirrorWindowHandle = IntPtr.Zero;
            mirrorParentHandle = IntPtr.Zero;
            mirrorTargetWidth = 0;
            mirrorTargetHeight = 0;
            mirrorDiagnostics = new StringBuilder();
            try
            {
                if (windowHandle != IntPtr.Zero) NativeMethods.PostMessage(windowHandle, NativeMethods.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                if (process != null && !HasExited(process) && !process.WaitForExit(750))
                {
                    process.Kill();
                    process.WaitForExit(1500);
                }
            }
            catch { try { if (process != null && !HasExited(process)) process.Kill(); } catch { } }
            if (process != null) NativeLog.Write("mirror stop requested");
        }

        private void ClearRecordingState(bool keepLastPath, string path)
        {
            Process process = recordingProcess;
            recordingProcess = null;
            recordingSerial = "";
            recordingRemotePath = "";
            recordingLocalPath = "";
            recordingUsesScrcpy = false;
            recordingWindowHandle = IntPtr.Zero;
            recordingDiagnostics = new StringBuilder();
            if (keepLastPath) lastRecordingPath = path;
            try { if (process != null) process.Dispose(); } catch { }
        }

        private static IntPtr WaitForMainWindow(Process process, int timeout)
        {
            Stopwatch watch = Stopwatch.StartNew();
            while (watch.ElapsedMilliseconds < timeout)
            {
                try
                {
                    if (HasExited(process)) return IntPtr.Zero;
                    process.Refresh();
                    if (process.MainWindowHandle != IntPtr.Zero) return process.MainWindowHandle;
                }
                catch { return IntPtr.Zero; }
                System.Threading.Thread.Sleep(50);
            }
            return IntPtr.Zero;
        }

        private static string ScrcpyRecordingArgs(string serial, string localPath)
        {
            return "--serial=" + Quote(serial) +
                " --no-audio --no-control --window-title=" + Quote("DeskFlow Recording") +
                " --window-x=-10000 --window-y=-10000 --window-width=64 --window-height=64 --window-borderless" +
                " --max-size=1280 --video-bit-rate=4M --max-fps=30 --time-limit=180 --record=" + Quote(localPath);
        }

        private static string ScrcpyMirrorArgs(string serial, int targetWidth, int targetHeight)
        {
            int width = targetWidth > 1 ? targetWidth : 288;
            int height = targetHeight > 1 ? targetHeight : 640;
            return "--serial=" + Quote(serial) +
                " --no-audio --window-title=" + Quote("DeskFlow Live " + serial) +
                " --window-x=-32000 --window-y=-32000 --window-width=" + width +
                " --window-height=" + height + " --window-borderless" +
                " --video-bit-rate=8M --max-fps=60 --stay-awake";
        }

        private static string Diagnostics(StringBuilder diagnostics)
        {
            if (diagnostics == null) return "";
            lock (diagnostics)
            {
                string value = diagnostics.ToString().Trim();
                return value.Length <= 500 ? value : value.Substring(value.Length - 500);
            }
        }

        private static bool IsPlayableMp4(string path, out string error)
        {
            error = "";
            if (!File.Exists(path))
            {
                error = "录屏文件未生成，请重试";
                return false;
            }
            FileInfo file = new FileInfo(path);
            if (file.Length < 1024)
            {
                error = "录屏文件为空或录制时间过短，请至少录制 1 秒后再停止";
                return false;
            }
            try
            {
                using (FileStream stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    if (!ContainsAscii(stream, "ftyp", 0, Math.Min(stream.Length, 128)))
                    {
                        error = "录屏文件不是有效的 MP4";
                        return false;
                    }
                    long tailStart = Math.Max(0, stream.Length - 4L * 1024 * 1024);
                    if (!ContainsAscii(stream, "moov", tailStart, stream.Length - tailStart))
                    {
                        error = "录屏文件封装未完成，请重试";
                        return false;
                    }
                }
            }
            catch (Exception exception)
            {
                error = "校验录屏文件失败：" + exception.Message;
                return false;
            }
            return true;
        }

        private static bool ContainsAscii(Stream stream, string needle, long start, long count)
        {
            byte[] target = Encoding.ASCII.GetBytes(needle);
            byte[] buffer = new byte[64 * 1024];
            int matched = 0;
            stream.Position = start;
            long remaining = count;
            while (remaining > 0)
            {
                int read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, remaining));
                if (read <= 0) break;
                remaining -= read;
                for (int index = 0; index < read; index++)
                {
                    matched = buffer[index] == target[matched] ? matched + 1 : (buffer[index] == target[0] ? 1 : 0);
                    if (matched == target.Length) return true;
                }
            }
            return false;
        }

        private string EnsureAdb()
        {
            if (!String.IsNullOrWhiteSpace(adbPath) && File.Exists(adbPath)) return adbPath;
            adbPath = FindAdb();
            return adbPath;
        }

        private string EnsureScrcpy()
        {
            if (!String.IsNullOrWhiteSpace(scrcpyPath) && File.Exists(scrcpyPath)) return scrcpyPath;
            scrcpyPath = FindScrcpy();
            return scrcpyPath;
        }

        private static string FindAdb()
        {
            List<string> candidates = new List<string>();
            string executableDirectory = AppDomain.CurrentDomain.BaseDirectory;
            candidates.Add(Path.Combine(executableDirectory, "adb.exe"));
            foreach (string variable in new[] { "ANDROID_HOME", "ANDROID_SDK_ROOT" })
            {
                string root = Environment.GetEnvironmentVariable(variable);
                if (!String.IsNullOrWhiteSpace(root)) candidates.Add(Path.Combine(root, "platform-tools", "adb.exe"));
            }
            candidates.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Android", "Sdk", "platform-tools", "adb.exe"));
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string folder in path.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                try { candidates.Add(Path.Combine(folder.Trim().Trim('"'), "adb.exe")); }
                catch { }
            }
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }

        private static string FindScrcpy()
        {
            List<string> candidates = new List<string>();
            string executableDirectory = AppDomain.CurrentDomain.BaseDirectory;
            candidates.Add(Path.Combine(executableDirectory, "scrcpy.exe"));
            string configured = Environment.GetEnvironmentVariable("SCRCPY_PATH");
            if (!String.IsNullOrWhiteSpace(configured))
                candidates.Add(Directory.Exists(configured) ? Path.Combine(configured, "scrcpy.exe") : configured);
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string folder in path.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                try { candidates.Add(Path.Combine(folder.Trim().Trim('"'), "scrcpy.exe")); }
                catch { }
            }
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }

        private static Process CreateProcess(string executable, string arguments, bool redirect)
        {
            ProcessStartInfo info = new ProcessStartInfo(executable, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = redirect,
                RedirectStandardError = redirect,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            return new Process { StartInfo = info };
        }

        private static CommandResult Run(string executable, string arguments, int timeout)
        {
            CommandResult result = new CommandResult();
            try
            {
                using (Process process = CreateProcess(executable, arguments, true))
                {
                    StringBuilder output = new StringBuilder();
                    StringBuilder error = new StringBuilder();
                    object outputGate = new object();
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (outputGate) output.AppendLine(args.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (outputGate) error.AppendLine(args.Data);
                    };
                    process.Start();
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    if (!process.WaitForExit(timeout))
                    {
                        result.TimedOut = true;
                        try { process.Kill(); } catch { }
                        try { process.WaitForExit(1000); } catch { }
                        result.ExitCode = -1;
                    }
                    else
                    {
                        process.WaitForExit();
                        result.ExitCode = process.ExitCode;
                    }
                    lock (outputGate)
                    {
                        result.Output = output.ToString().Trim();
                        result.Error = error.ToString().Trim();
                    }
                }
            }
            catch (Exception exception)
            {
                result.ExitCode = -1;
                result.Error = exception.Message;
            }
            return result;
        }

        private static string DeviceArgs(string serial, string command) { return "-s " + Quote(serial) + " " + command; }
        private static string Quote(string value) { return "\"" + (value ?? "").Replace("\"", "\\\"") + "\""; }
        private static bool HasExited(Process process) { try { return process.HasExited; } catch { return true; } }
        private static string SafePart(string value) { return Regex.Replace(value ?? "device", @"[^A-Za-z0-9._-]", "_"); }
        private static string Value(Dictionary<string, object> source, string key) { object value; return source.TryGetValue(key, out value) ? Convert.ToString(value) ?? "" : ""; }
        private static string Property(Dictionary<string, string> source, string key) { string value; return source.TryGetValue(key, out value) ? value : ""; }
        private static string First(params string[] values) { return values.FirstOrDefault(value => !String.IsNullOrWhiteSpace(value)) ?? ""; }
        private static string MatchValue(string source, string pattern) { Match match = Regex.Match(source ?? "", pattern); return match.Success ? match.Groups[1].Value : ""; }
        private static string Message(CommandResult result, string fallback) { return !String.IsNullOrWhiteSpace(result.Error) ? result.Error : (!String.IsNullOrWhiteSpace(result.Output) ? result.Output : fallback); }
        private static Dictionary<string, object> Result(bool ok, string message, string path = "")
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message }, { "path", path } };
        }
    }
}

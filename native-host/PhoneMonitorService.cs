using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Windows.Media.Editing;
using Windows.Media.Transcoding;
using Windows.Storage;

namespace DeskFlow.Native
{
    internal sealed class PhoneMonitorService : IDisposable
    {
        private const int SegmentSeconds = 300;

        private sealed class CommandResult
        {
            internal int ExitCode;
            internal string Output = "";
            internal string Error = "";
            internal bool TimedOut;
        }

        private sealed class VideoSegment
        {
            internal string Path = "";
            internal DateTime StartedAt;
            internal DateTime EndedAt;
        }

        private readonly object gate = new object();
        private readonly Func<string> adbProvider;
        private readonly Func<string> scrcpyProvider;
        private readonly Action<Process> trackChildProcess;
        private readonly string outputRoot;
        private readonly string monitorRoot;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly List<VideoSegment> segments = new List<VideoSegment>();
        private readonly List<string> trackedPackages = new List<string>();
        private Process logProcess;
        private StreamWriter logWriter;
        private Process videoProcess;
        private IntPtr videoWindowHandle = IntPtr.Zero;
        private Thread recordingThread;
        private Thread processMapThread;
        private int generation;
        private bool active;
        private string serial = "";
        private string deviceName = "";
        private string sessionId = "";
        private string sessionDirectory = "";
        private string logsDirectory = "";
        private string videosDirectory = "";
        private string rawLogPath = "";
        private string processMapPath = "";
        private DateTime startedAt;
        private DateTime stoppedAt;
        private string videoError = "";
        private string pendingSessionId = "";
        private string pendingSessionDirectory = "";
        private DateTime pendingStartedAt;
        private DateTime pendingStoppedAt;
        private List<VideoSegment> pendingSegments = new List<VideoSegment>();

        internal PhoneMonitorService(Func<string> getAdb, Func<string> getScrcpy, string outputDirectory,
            Action<Process> registerChildProcess)
        {
            adbProvider = getAdb;
            scrcpyProvider = getScrcpy;
            trackChildProcess = registerChildProcess;
            outputRoot = Path.GetFullPath(outputDirectory);
            monitorRoot = Path.Combine(outputDirectory, "PhoneMonitor");
        }

        internal bool IsActive
        {
            get { lock (gate) return active; }
        }

        internal Dictionary<string, object> Start(string targetSerial, string targetDeviceName, IEnumerable<string> packages)
        {
            string adb = adbProvider();
            string scrcpy = scrcpyProvider();
            if (String.IsNullOrWhiteSpace(adb) || !File.Exists(adb)) return Result(false, "未找到 adb，无法开始手机监听");
            if (String.IsNullOrWhiteSpace(scrcpy) || !File.Exists(scrcpy)) return Result(false, "未找到 scrcpy，无法开始监听录屏");

            lock (gate)
            {
                if (active) return Result(false, "手机监听已在运行");
                if (pendingSessionId.Length > 0) return Result(false, "请先处理上一次手机监听结果");

                serial = targetSerial;
                deviceName = SafePart(String.IsNullOrWhiteSpace(targetDeviceName) ? targetSerial : targetDeviceName);
                startedAt = LogcatTimeFilter.Normalize(DateTime.Now);
                stoppedAt = DateTime.MinValue;
                sessionId = startedAt.ToString("yyyy-MM-dd_HH-mm-ss");
                sessionDirectory = Path.Combine(monitorRoot, deviceName, sessionId);
                logsDirectory = Path.Combine(sessionDirectory, "logs");
                videosDirectory = Path.Combine(sessionDirectory, "videos");
                rawLogPath = Path.Combine(logsDirectory, "all.log");
                processMapPath = Path.Combine(logsDirectory, "processes.tsv");
                videoError = "";
                segments.Clear();
                trackedPackages.Clear();
                if (packages != null)
                {
                    trackedPackages.AddRange(packages
                        .Where(value => Regex.IsMatch(value ?? "", @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$"))
                        .Distinct(StringComparer.OrdinalIgnoreCase));
                }
                Directory.CreateDirectory(logsDirectory);
                Directory.CreateDirectory(videosDirectory);
                WriteSessionInfo();

                try
                {
                    StartLogProcess(adb);
                    active = true;
                    generation++;
                    stopEvent.Reset();
                    int currentGeneration = generation;
                    recordingThread = new Thread(new ThreadStart(delegate { RecordingLoop(currentGeneration); }));
                    recordingThread.IsBackground = true;
                    recordingThread.Name = "DeskFlow phone monitor recorder";
                    recordingThread.Start();
                    processMapThread = new Thread(new ThreadStart(delegate { ProcessMapLoop(currentGeneration); }));
                    processMapThread.IsBackground = true;
                    processMapThread.Name = "DeskFlow phone monitor process map";
                    processMapThread.Start();
                    NativeLog.Write("phone monitor started serial=" + serial + " path=" + sessionDirectory);
                    return State(true, "手机监听已开始");
                }
                catch (Exception exception)
                {
                    active = false;
                    stopEvent.Set();
                    CleanupLogProcess();
                    TryDeleteDirectory(sessionDirectory);
                    ClearCurrentSession();
                    return Result(false, "手机监听启动失败：" + exception.Message);
                }
            }
        }

        internal Dictionary<string, object> GetState()
        {
            lock (gate) return State(true, "");
        }

        internal Dictionary<string, object> Stop()
        {
            Process currentLog;
            Process currentVideo;
            IntPtr currentVideoWindow;
            Thread recorder;
            Thread mapper;
            lock (gate)
            {
                if (!active) return Result(false, "手机监听当前未运行");
                active = false;
                stoppedAt = DateTime.Now;
                stopEvent.Set();
                currentLog = logProcess;
                currentVideo = videoProcess;
                currentVideoWindow = videoWindowHandle;
                recorder = recordingThread;
                mapper = processMapThread;
            }

            try { if (currentLog != null && !HasExited(currentLog)) currentLog.Kill(); } catch { }
            CloseRecorder(currentVideo, currentVideoWindow);
            try { if (recorder != null && recorder != Thread.CurrentThread) recorder.Join(15000); } catch { }
            try { if (mapper != null && mapper != Thread.CurrentThread) mapper.Join(5000); } catch { }

            lock (gate)
            {
                CleanupLogProcess();
                pendingSessionId = sessionId;
                pendingSessionDirectory = sessionDirectory;
                pendingStartedAt = startedAt;
                pendingStoppedAt = stoppedAt;
                pendingSegments = segments
                    .Where(item => IsUsableVideo(item.Path))
                    .Select(item => new VideoSegment { Path = item.Path, StartedAt = item.StartedAt, EndedAt = item.EndedAt })
                    .ToList();
                int duration = Math.Max(0, (int)Math.Ceiling((stoppedAt - startedAt).TotalSeconds));
                Dictionary<string, object> result = State(true, "监听已停止，请确认本次是否发现 Bug");
                result["duration_seconds"] = duration;
                result["session_id"] = pendingSessionId;
                result["session_path"] = pendingSessionDirectory;
                result["preview_segments"] = BuildPreviewSegments(pendingSegments, pendingStartedAt);
                ClearCurrentSession();
                NativeLog.Write("phone monitor stopped pending=" + pendingSessionDirectory);
                return result;
            }
        }

        internal Dictionary<string, object> Discard(string requestedSessionId)
        {
            string path;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待处理的监听会话");
                path = pendingSessionDirectory;
            }
            try
            {
                if (!IsWithinMonitorRoot(path)) throw new InvalidOperationException("监听目录范围无效");
                if (Directory.Exists(path)) Directory.Delete(path, true);
                lock (gate) ClearPendingSession();
                return Result(true, "本次监听数据已删除");
            }
            catch (Exception exception) { return Result(false, "删除监听数据失败：" + exception.Message); }
        }

        internal Dictionary<string, object> CreateBugPackage(string requestedSessionId, int defectSecond,
            int radiusSeconds, string packageName, string applicationName)
        {
            string sessionPath;
            DateTime sessionStart;
            DateTime sessionEnd;
            List<VideoSegment> snapshot;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待处理的监听会话");
                sessionPath = pendingSessionDirectory;
                sessionStart = pendingStartedAt;
                sessionEnd = pendingStoppedAt;
                snapshot = pendingSegments.Select(item => new VideoSegment
                {
                    Path = item.Path, StartedAt = item.StartedAt, EndedAt = item.EndedAt
                }).ToList();
            }
            if (!Regex.IsMatch(packageName ?? "", @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$"))
                return Result(false, "请选择导出应用");
            if (radiusSeconds != 5 && radiusSeconds != 10 && radiusSeconds != 15 && radiusSeconds != 30)
                radiusSeconds = 15;
            int totalSeconds = Math.Max(0, (int)Math.Ceiling((sessionEnd - sessionStart).TotalSeconds));
            defectSecond = Math.Max(0, Math.Min(totalSeconds, defectSecond));

            try
            {
                string reportName = "bug_" + DateTime.Now.ToString("yyyyMMdd_HHmmss");
                string reportDirectory = Path.Combine(sessionPath, reportName);
                string reportLogs = Path.Combine(reportDirectory, "logs");
                string reportVideos = Path.Combine(reportDirectory, "videos");
                Directory.CreateDirectory(reportLogs);
                Directory.CreateDirectory(reportVideos);

                string filteredLog = Path.Combine(reportLogs, "filtered_" + SafePart(packageName) + ".log");
                FilterApplicationLog(Path.Combine(sessionPath, "logs", "all.log"),
                    Path.Combine(sessionPath, "logs", "processes.tsv"), filteredLog, packageName, applicationName);

                DateTime defectTime = sessionStart.AddSeconds(defectSecond);
                DateTime clipStart = defectTime.AddSeconds(-radiusSeconds);
                if (clipStart < sessionStart) clipStart = sessionStart;
                DateTime clipEnd = defectTime.AddSeconds(radiusSeconds);
                if (clipEnd > sessionEnd) clipEnd = sessionEnd;
                bool preciseVideo = CreateVideoClip(snapshot, reportVideos, clipStart, clipEnd);

                File.WriteAllText(Path.Combine(reportDirectory, "defect.txt"),
                    "DeskFlow 手机监听缺陷包" + Environment.NewLine +
                    "设备：" + deviceName + Environment.NewLine +
                    "监听开始：" + sessionStart.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine +
                    "缺陷节点：+" + defectSecond + "s（" + defectTime.ToString("HH:mm:ss") + "）" + Environment.NewLine +
                    "录屏范围：±" + radiusSeconds + "s" + Environment.NewLine +
                    "应用：" + applicationName + "（" + packageName + "）" + Environment.NewLine +
                    "视频处理：" + (preciseVideo ? "已精确裁剪并拼接" : "未找到 ffmpeg，已保留覆盖时间点的完整原始分片") + Environment.NewLine,
                    new UTF8Encoding(false));

                string archivePath = Path.Combine(sessionPath, reportName + ".zip");
                ZipFile.CreateFromDirectory(reportDirectory, archivePath, CompressionLevel.Optimal, false, Encoding.UTF8);
                lock (gate) ClearPendingSession();
                NativeLog.Write("phone monitor report created path=" + archivePath);
                Dictionary<string, object> result = Result(true,
                    preciseVideo ? "缺陷包已生成" : "缺陷包已生成；未检测到 ffmpeg，视频保留为原始分片", archivePath);
                result["precise_video"] = preciseVideo;
                result["session_path"] = sessionPath;
                return result;
            }
            catch (Exception exception) { return Result(false, "生成缺陷包失败：" + exception.Message); }
        }

        public void Dispose()
        {
            try { if (IsActive) Stop(); } catch { }
            try { stopEvent.Dispose(); } catch { }
        }

        private void StartLogProcess(string adb)
        {
            StreamWriter writer = new StreamWriter(rawLogPath, false, new UTF8Encoding(false));
            writer.AutoFlush = true;
            writer.WriteLine("# DeskFlow phone monitor log");
            writer.WriteLine("# Device: " + serial);
            writer.WriteLine("# Started: " + startedAt.ToString("yyyy-MM-dd HH:mm:ss.fff"));
            writer.WriteLine();
            Process process = CreateProcess(adb,
                DeviceArgs(serial, LogcatTimeFilter.BuildCommand(startedAt, "")), true);
            process.EnableRaisingEvents = true;
            process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (!LogcatTimeFilter.IsAtOrAfter(args.Data, startedAt)) return;
                lock (gate) { if (logProcess == process && logWriter != null) logWriter.WriteLine(args.Data); }
            };
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data == null) return;
                lock (gate) { if (logProcess == process && logWriter != null) logWriter.WriteLine("[adb] " + args.Data); }
            };
            if (!process.Start())
            {
                writer.Dispose();
                throw new InvalidOperationException("adb 日志进程启动失败");
            }
            if (trackChildProcess != null) trackChildProcess(process);
            logProcess = process;
            logWriter = writer;
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
        }

        private void RecordingLoop(int currentGeneration)
        {
            int sequence = 0;
            while (true)
            {
                string currentSerial;
                string path;
                DateTime segmentStart;
                lock (gate)
                {
                    if (!active || currentGeneration != generation) return;
                    currentSerial = serial;
                    segmentStart = DateTime.Now;
                    sequence++;
                    path = Path.Combine(videosDirectory,
                        "segment_" + sequence.ToString("000") + "_" + segmentStart.ToString("yyyyMMdd_HHmmss") + ".mp4");
                }

                Process process = null;
                StringBuilder diagnostics = new StringBuilder();
                VideoSegment segment = new VideoSegment { Path = path, StartedAt = segmentStart, EndedAt = segmentStart };
                bool segmentCompleted = false;
                try
                {
                    process = CreateProcess(scrcpyProvider(), ScrcpyRecordingArgs(currentSerial, path), true);
                    process.EnableRaisingEvents = true;
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    if (!process.Start()) throw new InvalidOperationException("scrcpy 监听录屏启动失败");
                    if (trackChildProcess != null) trackChildProcess(process);
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    IntPtr windowHandle = WaitForMainWindow(process, 5000);
                    if (windowHandle != IntPtr.Zero) NativeMethods.ShowWindow(windowHandle, NativeMethods.SW_HIDE);
                    lock (gate)
                    {
                        if (!active || currentGeneration != generation)
                        {
                            CloseRecorder(process, windowHandle);
                            return;
                        }
                        videoProcess = process;
                        videoWindowHandle = windowHandle;
                        segments.Add(segment);
                    }
                    process.WaitForExit();
                    segment.EndedAt = DateTime.Now;
                    lock (gate)
                    {
                        if (videoProcess == process)
                        {
                            videoProcess = null;
                            videoWindowHandle = IntPtr.Zero;
                        }
                    }
                    segmentCompleted = IsUsableVideo(path);
                    if (!segmentCompleted) TryDeleteFile(path);
                }
                catch (Exception exception)
                {
                    segment.EndedAt = DateTime.Now;
                    lock (gate)
                    {
                        videoError = Diagnostics(diagnostics);
                        if (videoError.Length == 0) videoError = exception.Message;
                        if (videoProcess == process)
                        {
                            videoProcess = null;
                            videoWindowHandle = IntPtr.Zero;
                        }
                    }
                    TryDeleteFile(path);
                }
                finally
                {
                    try { if (process != null) process.Dispose(); } catch { }
                }
                if (stopEvent.WaitOne(segmentCompleted ? 0 : 750)) return;
            }
        }

        private void ProcessMapLoop(int currentGeneration)
        {
            while (true)
            {
                string adb;
                string currentSerial;
                string[] packages;
                lock (gate)
                {
                    if (!active || currentGeneration != generation) return;
                    adb = adbProvider();
                    currentSerial = serial;
                    packages = trackedPackages.ToArray();
                }
                foreach (string packageName in packages)
                {
                    CommandResult result = Run(adb, DeviceArgs(currentSerial, "shell pidof " + packageName), 3500);
                    string pids = String.Join(",", Regex.Matches(result.Output ?? "", @"\b\d+\b")
                        .Cast<Match>().Select(match => match.Value).Distinct().ToArray());
                    try
                    {
                        File.AppendAllText(processMapPath,
                            DateTime.Now.ToString("o") + "\t" + packageName + "\t" + pids + Environment.NewLine,
                            new UTF8Encoding(false));
                    }
                    catch { }
                }
                if (stopEvent.WaitOne(2000)) return;
            }
        }

        private bool CreateVideoClip(List<VideoSegment> sourceSegments, string destination,
            DateTime clipStart, DateTime clipEnd)
        {
            List<VideoSegment> selected = sourceSegments
                .Where(item => item.StartedAt < clipEnd && EffectiveEnd(item) > clipStart && IsUsableVideo(item.Path))
                .OrderBy(item => item.StartedAt).ToList();
            if (selected.Count == 0)
            {
                File.WriteAllText(Path.Combine(destination, "video_unavailable.txt"), "监听期间未生成可用录屏。", new UTF8Encoding(false));
                return false;
            }

            if (TryWindowsMediaClip(selected, destination, clipStart, clipEnd)) return true;

            string ffmpeg = FindFfmpeg();
            if (ffmpeg.Length == 0)
            {
                CopySegments(selected, destination);
                return false;
            }

            List<string> parts = new List<string>();
            for (int index = 0; index < selected.Count; index++)
            {
                VideoSegment segment = selected[index];
                DateTime partStart = segment.StartedAt > clipStart ? segment.StartedAt : clipStart;
                DateTime partEnd = EffectiveEnd(segment) < clipEnd ? EffectiveEnd(segment) : clipEnd;
                double offset = Math.Max(0, (partStart - segment.StartedAt).TotalSeconds);
                double duration = Math.Max(0.1, (partEnd - partStart).TotalSeconds);
                string part = Path.Combine(destination, "part_" + (index + 1).ToString("000") + ".mp4");
                string arguments = "-hide_banner -loglevel error -y -ss " + Number(offset) +
                    " -i " + Quote(segment.Path) + " -t " + Number(duration) +
                    " -map 0:v:0 -an -c:v libx264 -preset veryfast -crf 20 " + Quote(part);
                CommandResult cut = Run(ffmpeg, arguments, 180000);
                if (cut.ExitCode != 0 || !IsUsableVideo(part))
                {
                    foreach (string created in parts) TryDeleteFile(created);
                    TryDeleteFile(part);
                    CopySegments(selected, destination);
                    return false;
                }
                parts.Add(part);
            }

            string output = Path.Combine(destination, "defect_clip.mp4");
            if (parts.Count == 1)
            {
                File.Move(parts[0], output);
                return true;
            }
            string concatPath = Path.Combine(destination, "concat.txt");
            File.WriteAllLines(concatPath, parts.Select(path => "file '" + path.Replace("'", "'\\''") + "'").ToArray(), new UTF8Encoding(false));
            CommandResult concat = Run(ffmpeg,
                "-hide_banner -loglevel error -y -f concat -safe 0 -i " + Quote(concatPath) + " -c copy " + Quote(output), 180000);
            foreach (string part in parts) TryDeleteFile(part);
            TryDeleteFile(concatPath);
            if (concat.ExitCode == 0 && IsUsableVideo(output)) return true;
            TryDeleteFile(output);
            CopySegments(selected, destination);
            return false;
        }

        private static bool TryWindowsMediaClip(List<VideoSegment> selected, string destination,
            DateTime clipStart, DateTime clipEnd)
        {
            string output = Path.Combine(destination, "defect_clip.mp4");
            try
            {
                MediaComposition composition = new MediaComposition();
                foreach (VideoSegment segment in selected)
                {
                    DateTime partStart = segment.StartedAt > clipStart ? segment.StartedAt : clipStart;
                    DateTime partEnd = EffectiveEnd(segment) < clipEnd ? EffectiveEnd(segment) : clipEnd;
                    double offset = Math.Max(0, (partStart - segment.StartedAt).TotalSeconds);
                    double duration = Math.Max(0.1, (partEnd - partStart).TotalSeconds);
                    var sourceOperation = StorageFile.GetFileFromPathAsync(segment.Path);
                    WaitForWinRt(delegate { return sourceOperation.Status; }, 30000);
                    StorageFile source = sourceOperation.GetResults();
                    var clipOperation = MediaClip.CreateFromFileAsync(source);
                    WaitForWinRt(delegate { return clipOperation.Status; }, 30000);
                    MediaClip clip = clipOperation.GetResults();
                    clip.TrimTimeFromStart = TimeSpan.FromSeconds(offset);
                    TimeSpan endTrim = clip.OriginalDuration - clip.TrimTimeFromStart - TimeSpan.FromSeconds(duration);
                    if (endTrim > TimeSpan.Zero) clip.TrimTimeFromEnd = endTrim;
                    composition.Clips.Add(clip);
                }
                var folderOperation = StorageFolder.GetFolderFromPathAsync(destination);
                WaitForWinRt(delegate { return folderOperation.Status; }, 30000);
                StorageFolder folder = folderOperation.GetResults();
                var outputOperation = folder.CreateFileAsync(Path.GetFileName(output), CreationCollisionOption.ReplaceExisting);
                WaitForWinRt(delegate { return outputOperation.Status; }, 30000);
                StorageFile outputFile = outputOperation.GetResults();
                var renderOperation = composition.RenderToFileAsync(outputFile, MediaTrimmingPreference.Precise);
                WaitForWinRt(delegate { return renderOperation.Status; }, 600000);
                TranscodeFailureReason result = renderOperation.GetResults();
                if (result == TranscodeFailureReason.None && IsUsableVideo(output)) return true;
                NativeLog.Write("Windows media clip failed: " + result);
                TryDeleteFile(output);
                return false;
            }
            catch (Exception exception)
            {
                NativeLog.Write("Windows media clip exception: " + exception.Message);
                TryDeleteFile(output);
                return false;
            }
        }

        private static void WaitForWinRt(Func<Windows.Foundation.AsyncStatus> status, int timeout)
        {
            Stopwatch watch = Stopwatch.StartNew();
            while (status() == Windows.Foundation.AsyncStatus.Started && watch.ElapsedMilliseconds < timeout)
                Thread.Sleep(20);
            Windows.Foundation.AsyncStatus finalStatus = status();
            if (finalStatus == Windows.Foundation.AsyncStatus.Started) throw new TimeoutException("Windows 媒体处理超时");
            if (finalStatus != Windows.Foundation.AsyncStatus.Completed)
                throw new InvalidOperationException("Windows 媒体处理未完成：" + finalStatus);
        }

        private static void CopySegments(IEnumerable<VideoSegment> selected, string destination)
        {
            int index = 0;
            foreach (VideoSegment segment in selected)
            {
                index++;
                File.Copy(segment.Path, Path.Combine(destination, "source_segment_" + index.ToString("000") + ".mp4"), true);
            }
        }

        private static void FilterApplicationLog(string source, string processMap, string destination,
            string packageName, string applicationName)
        {
            HashSet<string> pids = new HashSet<string>();
            if (File.Exists(processMap))
            {
                foreach (string line in File.ReadLines(processMap))
                {
                    string[] columns = line.Split('\t');
                    if (columns.Length < 3 || !String.Equals(columns[1], packageName, StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (string pid in columns[2].Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) pids.Add(pid.Trim());
                }
            }
            using (StreamWriter writer = new StreamWriter(destination, false, new UTF8Encoding(false)))
            {
                writer.WriteLine("# Application: " + applicationName + " (" + packageName + ")");
                writer.WriteLine("# Observed PIDs: " + (pids.Count > 0 ? String.Join(", ", pids.ToArray()) : "none"));
                writer.WriteLine();
                if (!File.Exists(source))
                {
                    writer.WriteLine("# Raw log is unavailable.");
                    return;
                }
                int count = 0;
                foreach (string line in File.ReadLines(source))
                {
                    Match match = Regex.Match(line, @"^\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3}\s+(\d+)\s+\d+");
                    if ((match.Success && pids.Contains(match.Groups[1].Value)) ||
                        line.IndexOf(packageName, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        writer.WriteLine(line);
                        count++;
                    }
                }
                if (count == 0) writer.WriteLine("# 未在监听日志中匹配到该应用的进程记录。");
            }
        }

        private void WriteSessionInfo()
        {
            File.WriteAllText(Path.Combine(sessionDirectory, "session.txt"),
                "Device: " + deviceName + Environment.NewLine +
                "Serial: " + serial + Environment.NewLine +
                "Started: " + startedAt.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine +
                "Video segment: " + SegmentSeconds + " seconds" + Environment.NewLine,
                new UTF8Encoding(false));
        }

        private Dictionary<string, object> State(bool ok, string message)
        {
            DateTime end = active ? DateTime.Now : (stoppedAt == DateTime.MinValue ? startedAt : stoppedAt);
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "message", message }, { "active", active },
                { "pending", pendingSessionId.Length > 0 }, { "device", serial }, { "device_name", deviceName },
                { "path", sessionDirectory }, { "started_at", startedAt == DateTime.MinValue ? "" : startedAt.ToString("HH:mm:ss") },
                { "duration_seconds", startedAt == DateTime.MinValue ? 0 : Math.Max(0, (int)Math.Ceiling((end - startedAt).TotalSeconds)) },
                { "segment_seconds", SegmentSeconds }, { "segment_count", segments.Count(item => IsUsableVideo(item.Path)) },
                { "video_error", videoError }, { "session_id", active ? sessionId : pendingSessionId },
                { "session_path", active ? sessionDirectory : pendingSessionDirectory }
            };
        }

        private bool MatchesPending(string requestedSessionId)
        {
            return pendingSessionId.Length > 0 && String.Equals(pendingSessionId, requestedSessionId, StringComparison.Ordinal);
        }

        private void ClearCurrentSession()
        {
            logProcess = null;
            logWriter = null;
            videoProcess = null;
            videoWindowHandle = IntPtr.Zero;
            recordingThread = null;
            processMapThread = null;
            serial = "";
            sessionId = "";
            sessionDirectory = "";
            logsDirectory = "";
            videosDirectory = "";
            rawLogPath = "";
            processMapPath = "";
            segments.Clear();
            trackedPackages.Clear();
            videoError = "";
            startedAt = DateTime.MinValue;
            stoppedAt = DateTime.MinValue;
        }

        private void ClearPendingSession()
        {
            pendingSessionId = "";
            pendingSessionDirectory = "";
            pendingStartedAt = DateTime.MinValue;
            pendingStoppedAt = DateTime.MinValue;
            pendingSegments.Clear();
        }

        private void CleanupLogProcess()
        {
            Process process = logProcess;
            StreamWriter writer = logWriter;
            logProcess = null;
            logWriter = null;
            try { if (process != null && !HasExited(process)) process.Kill(); } catch { }
            try { if (process != null) process.Dispose(); } catch { }
            try { if (writer != null) writer.Dispose(); } catch { }
        }

        private static void CloseRecorder(Process process, IntPtr windowHandle)
        {
            if (process == null || HasExited(process)) return;
            try
            {
                bool sent = windowHandle != IntPtr.Zero && NativeMethods.PostMessage(
                    windowHandle, NativeMethods.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                if (!sent) sent = process.CloseMainWindow();
                if (!sent || !process.WaitForExit(12000))
                {
                    try { process.Kill(); } catch { }
                    try { process.WaitForExit(1500); } catch { }
                }
            }
            catch { try { if (!HasExited(process)) process.Kill(); } catch { } }
        }

        private string FindFfmpeg()
        {
            List<string> candidates = new List<string>();
            string configured = Environment.GetEnvironmentVariable("FFMPEG_PATH");
            if (!String.IsNullOrWhiteSpace(configured))
                candidates.Add(Directory.Exists(configured) ? Path.Combine(configured, "ffmpeg.exe") : configured);
            candidates.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ffmpeg.exe"));
            string scrcpy = scrcpyProvider();
            if (!String.IsNullOrWhiteSpace(scrcpy)) candidates.Add(Path.Combine(Path.GetDirectoryName(scrcpy), "ffmpeg.exe"));
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string folder in path.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                try { candidates.Add(Path.Combine(folder.Trim().Trim('"'), "ffmpeg.exe")); } catch { }
            }
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }

        private bool IsWithinMonitorRoot(string path)
        {
            if (String.IsNullOrWhiteSpace(path)) return false;
            string root = Path.GetFullPath(monitorRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string target = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            return target.StartsWith(root, StringComparison.OrdinalIgnoreCase);
        }

        private static DateTime EffectiveEnd(VideoSegment segment)
        {
            return segment.EndedAt > segment.StartedAt ? segment.EndedAt : segment.StartedAt.AddSeconds(SegmentSeconds);
        }

        private Dictionary<string, object>[] BuildPreviewSegments(IEnumerable<VideoSegment> source, DateTime sessionStart)
        {
            string root = outputRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) +
                Path.DirectorySeparatorChar;
            return source
                .Where(item => item != null && IsUsableVideo(item.Path))
                .OrderBy(item => item.StartedAt)
                .Select(item =>
                {
                    string fullPath = Path.GetFullPath(item.Path);
                    if (!fullPath.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
                    string relativePath = fullPath.Substring(root.Length);
                    string url = "https://deskflow-device.local/" + String.Join("/",
                        relativePath.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar },
                            StringSplitOptions.RemoveEmptyEntries).Select(Uri.EscapeDataString));
                    int startSecond = Math.Max(0, (int)Math.Floor((item.StartedAt - sessionStart).TotalSeconds));
                    int duration = Math.Max(1, (int)Math.Ceiling((EffectiveEnd(item) - item.StartedAt).TotalSeconds));
                    return new Dictionary<string, object>
                    {
                        { "url", url },
                        { "start_second", startSecond },
                        { "duration_seconds", duration }
                    };
                })
                .Where(item => item != null)
                .ToArray();
        }

        private static string ScrcpyRecordingArgs(string targetSerial, string localPath)
        {
            return "--serial=" + Quote(targetSerial) +
                " --no-audio --no-control --window-title=" + Quote("DeskFlow Phone Monitor") +
                " --window-x=-10000 --window-y=-10000 --window-width=64 --window-height=64 --window-borderless" +
                " --video-bit-rate=8M --max-fps=30 --time-limit=" + SegmentSeconds + " --record=" + Quote(localPath);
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
                Thread.Sleep(50);
            }
            return IntPtr.Zero;
        }

        private static bool IsUsableVideo(string path)
        {
            try { return File.Exists(path) && new FileInfo(path).Length >= 1024; }
            catch { return false; }
        }

        private static void TryDeleteFile(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static void TryDeleteDirectory(string path)
        {
            try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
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

        private static string DeviceArgs(string targetSerial, string command)
        {
            return "-s " + Quote(targetSerial) + " " + command;
        }

        private static string Quote(string value) { return "\"" + (value ?? "").Replace("\"", "\\\"") + "\""; }
        private static string SafePart(string value)
        {
            string safe = Regex.Replace(value ?? "device", "[\\\\/:*?\"<>|\\x00-\\x1F]", "_").Trim().Trim('.');
            return safe.Length > 0 ? safe : "device";
        }
        private static string Number(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }
        private static bool HasExited(Process process) { try { return process.HasExited; } catch { return true; } }
        private static Dictionary<string, object> Result(bool ok, string message, string path = "")
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message }, { "path", path } };
        }
    }
}

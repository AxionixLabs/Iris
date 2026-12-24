using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Windows.Media.Editing;
using Windows.Media.Transcoding;
using Windows.Storage;
using Windows.Storage.Streams;

namespace Iris.Native
{
    /// <summary>
    /// 手机常驻监听与 AI 缺陷提单核心服务：
    /// 负责同步采集 logcat、进程映射、分段 scrcpy 录屏，以及提单时的日志脱敏压缩、视频裁剪、抽帧与禅道分析接口交互。
    /// </summary>
    internal sealed class PhoneMonitorService : IDisposable
    {
        private const int SegmentSeconds = 300;
        private const int MaxRecordingSeconds = 30 * 60;
        private const int MaxRecordingSegments = MaxRecordingSeconds / SegmentSeconds;
        private const long MaxMonitorLogBytes = 32L * 1024L * 1024L;
        private const long MonitorLogChunkBytes = MaxMonitorLogBytes / 2;
        private const long MaxSubmissionBytes = 10L * 1024L * 1024L;
        private const int SubmissionLogWindowSeconds = 30;
        private const int SubmissionLogAfterSeconds = 10;
        private const int SubmissionLogMaximumLines = 10000;
        private const long MaxAttachmentBytes = 50L * 1024L * 1024L;
        private const long MaxTotalAttachmentBytes = 64L * 1024L * 1024L;
        private const int SubmissionTimeoutMilliseconds = 60000;
        private const int ReferenceScreenshotMaxLongEdge = 1600;
        private const long MaxReferenceScreenshotBytes = 2L * 1024L * 1024L;
        private const string ReferenceScreenshotFileName = "actual_reference.jpg";
        internal const string LocalSubmissionEndpoint = "http://127.0.0.1:8011/submissions";
        internal const string OnlineSubmissionEndpoint = "http://192.168.2.82/submissions";
        private const int HttpPreviewCharacters = 256;
        private const int BluetoothHeadBytes = 16;
        private const int BluetoothTailBytes = 8;
        private const string ConfirmedBugMarkerFileName = "confirmed-bug.txt";
        private static readonly Regex HttpLogPattern = new Regex(
            @"(?i)(okhttp|retrofit|https?://|\brequest\b|\bresponse\b|接口)", RegexOptions.Compiled);
        private static readonly Regex BluetoothLogPattern = new Regex(
            @"(?i)(bluetooth|\bble\b|gatt|characteristic|notify|蓝牙)", RegexOptions.Compiled);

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
            internal double MediaDurationSeconds;
        }

        private sealed class PendingSession
        {
            internal string Id;
            internal string Directory;
            internal string DeviceName;
            internal DateTime StartedAt;
            internal DateTime StoppedAt;
            internal List<VideoSegment> Videos;
        }

        private sealed class MediaDurationCacheEntry
        {
            internal long Length;
            internal long LastWriteTicks;
            internal double DurationSeconds;
        }

        private sealed class SubmissionAttachment
        {
            internal string Path = "";
            internal string FileName = "";
            internal string Category = "";
            internal string Role = "";
            internal string ContentType = "application/octet-stream";
        }

        private sealed class HttpHeaderEntry
        {
            internal string Name = "";
            internal string Value = "";
            internal string Original = "";
        }

        private sealed class CapturedLogRecord
        {
            internal string Id = "";
            internal string Kind = "";
            internal string DeviceSerial = "";
            internal string DeviceName = "";
            internal string Application = "";
            internal string LogPath = "";
            internal string SessionPath = "";
            internal string SessionId = "";
            internal DateTime StartedAt;
            internal DateTime EndedAt;
            internal long Size;
            internal bool Active;
            internal List<VideoSegment> Videos = new List<VideoSegment>();
        }

        private readonly object gate = new object();
        private readonly object mediaDurationGate = new object();
        private readonly Func<string> adbProvider;
        private readonly Func<string> scrcpyProvider;
        private readonly Func<string> ffmpegProvider;
        private readonly Action<Process> trackChildProcess;
        private Func<string, string, string, DateTime, DateTime, IosDiagnosticsBundle> iosDiagnosticsProvider;
        private readonly string outputRoot;
        private readonly string monitorRoot;
        private string submissionEndpoint;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly List<VideoSegment> segments = new List<VideoSegment>();
        private readonly Dictionary<string, MediaDurationCacheEntry> mediaDurationCache =
            new Dictionary<string, MediaDurationCacheEntry>(StringComparer.OrdinalIgnoreCase);
        private readonly List<string> trackedPackages = new List<string>();
        private Process logProcess;
        private StreamWriter logWriter;
        private Process videoProcess;
        private IntPtr videoWindowHandle = IntPtr.Zero;
        private Thread recordingThread;
        private Thread processMapThread;
        private Thread iosLogThread;
        private bool isIosSession;
        private readonly object iosVideoGate = new object();
        private readonly Queue<ScrcpyVideoPacket> iosVideoQueue = new Queue<ScrcpyVideoPacket>();
        private readonly AutoResetEvent iosVideoWake = new AutoResetEvent(false);
        private string iosRingSerial = "";
        private string iosRingDirectory = "";
        private DateTime iosRingRunOrigin = DateTime.MinValue;
        private byte[] iosVideoConfig;
        private Process iosFfmpegProcess;
        private Stream iosFfmpegInput;
        private Thread iosVideoWriterThread;
        private volatile bool iosVideoWriterStop;
        private volatile bool iosRingFlushRequested;
        private int iosRingFlushPendingPackets;
        private readonly ManualResetEventSlim iosRingFlushDone = new ManualResetEventSlim(true);
        private readonly ManualResetEventSlim iosRingExportReleased = new ManualResetEventSlim(true);
        private int generation;
        private long deviceConnectionRevision;
        private bool active;
        private bool stopping;
        private string serial = "";
        private string deviceName = "";
        private string sessionId = "";
        private string sessionDirectory = "";
        private string logsDirectory = "";
        private string videosDirectory = "";
        private string sessionOsVersion = "";
        private string rawLogPath = "";
        private string previousLogPath = "";
        private string processMapPath = "";
        private DateTime startedAt;
        private DateTime stoppedAt;
        private string videoError = "";
        private string logError = "";
        private readonly Dictionary<string, PendingSession> pendingSessions =
            new Dictionary<string, PendingSession>(StringComparer.Ordinal);
        private int disposed;
        internal event Action<string, string, long> RecordingStarted;
        internal event Action StateChanged;

        private void NotifyStateChanged()
        {
            Action handler = StateChanged;
            if (handler != null)
                try { handler(); }
                catch (Exception exception) { NativeLog.Write("monitor state notification failed: " + exception.Message); }
        }

        internal PhoneMonitorService(Func<string> getAdb, Func<string> getScrcpy, Func<string> getFfmpeg,
            string outputDirectory, Action<Process> registerChildProcess,
            string analysisEndpoint = LocalSubmissionEndpoint)
        {
            adbProvider = getAdb;
            scrcpyProvider = getScrcpy;
            ffmpegProvider = getFfmpeg;
            trackChildProcess = registerChildProcess;
            outputRoot = Path.GetFullPath(outputDirectory);
            monitorRoot = Path.Combine(outputDirectory, "PhoneMonitor");
            submissionEndpoint = String.IsNullOrWhiteSpace(analysisEndpoint)
                ? LocalSubmissionEndpoint : analysisEndpoint.Trim();
        }

        internal string SubmissionEndpoint
        {
            get { lock (gate) return submissionEndpoint; }
        }

        internal void SetSubmissionEndpoint(string endpoint)
        {
            endpoint = (endpoint ?? "").Trim();
            if (!String.Equals(endpoint, LocalSubmissionEndpoint, StringComparison.OrdinalIgnoreCase) &&
                !String.Equals(endpoint, OnlineSubmissionEndpoint, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("不支持的日志分析请求地址", "endpoint");
            lock (gate) submissionEndpoint = endpoint;
        }

        internal void SetIosDiagnosticsProvider(
            Func<string, string, string, DateTime, DateTime, IosDiagnosticsBundle> provider)
        {
            iosDiagnosticsProvider = provider;
        }

        internal bool IsActive
        {
            get { lock (gate) return active; }
        }

        private bool IsIosRingRecordingLocked(string targetSerial)
        {
            if (String.IsNullOrWhiteSpace(targetSerial)) return false;
            lock (iosVideoGate)
            {
                return String.Equals(iosRingSerial, targetSerial, StringComparison.OrdinalIgnoreCase) &&
                    iosFfmpegProcess != null && !HasExited(iosFfmpegProcess);
            }
        }

        private string IosRingDirectory(string targetSerial)
        {
            return Path.Combine(monitorRoot, "_airplay_ring", SafePart(targetSerial));
        }

        private void PruneExpiredIosRingChunks(string ringDir)
        {
            try
            {
                if (String.IsNullOrWhiteSpace(ringDir) || !Directory.Exists(ringDir)) return;
                DateTime cutoff = DateTime.UtcNow.AddSeconds(-(MaxRecordingSeconds + 300));
                foreach (FileInfo file in new DirectoryInfo(ringDir).GetFiles("seg_*.ts"))
                {
                    if (file.LastWriteTimeUtc < cutoff) TryDeleteFile(file.FullName);
                }
            }
            catch { }
        }

        internal bool IsRecording(string targetSerial)
        {
            lock (gate)
            {
                if (!active || stopping || !String.Equals(serial, targetSerial, StringComparison.OrdinalIgnoreCase))
                    return false;
                return isIosSession
                    ? IsIosRingRecordingLocked(targetSerial)
                    : (videoProcess != null && !HasExited(videoProcess));
            }
        }

        internal Dictionary<string, object> ClearStoredData()
        {
            lock (gate)
            {
                if (active || stopping)
                    return Result(false, "手机监听正在运行，请先停止后再清空缓存");
                // 已停止的会话可能仍保留在内存中等待用户确认是否发现 Bug；清空缓存前须一并清除该内存引用。
                pendingSessions.Clear();
                NotifyStateChanged();
            }
            return Result(true, "可以清空手机监听数据");
        }

        internal Dictionary<string, object> StartIos(string targetSerial, string targetDeviceName,
            long connectionRevision,
            Func<Action<string>, Action<string>, ManualResetEvent, Thread> startSyslog,
            IEnumerable<IosInstalledApp> installedApps = null,
            string deviceOsVersion = "")
        {
            if (startSyslog == null) throw new ArgumentNullException("startSyslog");
            lock (gate)
            {
                while (stopping)
                {
                    try
                    {
                        if (!Monitor.Wait(gate, 30000))
                            return Result(false, "手机监听仍在整理上一段录屏，请稍后重试");
                    }
                    catch (SynchronizationLockException) { return Result(false, "手机监听状态切换失败，请稍后重试"); }
                }
                if (active) return Result(false, "手机监听已在运行");

                serial = targetSerial;
                deviceConnectionRevision = connectionRevision;
                deviceName = SafePart(String.IsNullOrWhiteSpace(targetDeviceName) ? targetSerial : targetDeviceName);
                startedAt = LogcatTimeFilter.Normalize(DateTime.Now);
                stoppedAt = DateTime.MinValue;
                sessionId = startedAt.ToString("yyyy-MM-dd_HH-mm-ss-fff") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8);
                sessionDirectory = Path.Combine(monitorRoot, deviceName, sessionId);
                logsDirectory = Path.Combine(sessionDirectory, "logs");
                videosDirectory = Path.Combine(sessionDirectory, "videos");
                rawLogPath = Path.Combine(logsDirectory, "all.log");
                previousLogPath = Path.Combine(logsDirectory, "all.previous.log");
                processMapPath = Path.Combine(logsDirectory, "processes.tsv");
                videoError = "";
                logError = "";
                isIosSession = true;
                sessionOsVersion = (deviceOsVersion ?? "").Trim();
                segments.Clear();
                trackedPackages.Clear();
                Directory.CreateDirectory(logsDirectory);
                Directory.CreateDirectory(videosDirectory);
                WriteSessionInfo();
                WriteIosInstalledAppsMap(processMapPath, installedApps);

                StreamWriter writer = null;
                try
                {
                    writer = OpenMonitorLogWriter(rawLogPath, false, startedAt);
                    logWriter = writer;
                    active = true;
                    generation++;
                    stopEvent.Reset();
                    int currentGeneration = generation;
                    iosLogThread = startSyslog(
                        delegate(string line) { WriteIosMonitorLogLine(currentGeneration, line); },
                        delegate(string err) { SetIosMonitorLogError(currentGeneration, err); },
                        stopEvent);
                    NativeLog.Write("ios phone monitor started serial=" + serial + " path=" + sessionDirectory);
                    NotifyStateChanged();
                    return State(true, "iOS 日志监听已开始");
                }
                catch (Exception exception)
                {
                    active = false;
                    isIosSession = false;
                    stopEvent.Set();
                    try { if (writer != null) writer.Dispose(); } catch { }
                    logWriter = null;
                    iosLogThread = null;
                    TryDeleteDirectory(sessionDirectory);
                    ClearCurrentSession();
                    return Result(false, "iOS 监听启动失败：" + exception.Message);
                }
            }
        }

        private static void WriteIosInstalledAppsMap(string path, IEnumerable<IosInstalledApp> apps)
        {
            if (String.IsNullOrWhiteSpace(path) || apps == null) return;
            try
            {
                List<string> lines = new List<string>();
                foreach (IosInstalledApp app in apps)
                {
                    if (app == null || String.IsNullOrWhiteSpace(app.BundleId)) continue;
                    lines.Add("ios_app\t" + app.BundleId.Trim() + "\t" + (app.Executable ?? "").Trim() +
                        "\t" + (app.Name ?? "").Trim() + "\t" + (app.Version ?? "").Trim());
                }
                if (lines.Count > 0)
                    File.WriteAllLines(path, lines.ToArray(), new UTF8Encoding(false));
            }
            catch { }
        }

        private static bool ResolveIosAppFromProcessMap(string processMapPath, string promptTitle,
            out string bundleId, out string executable, out string appName, out string appVersion)
        {
            bundleId = "";
            executable = "";
            appName = "";
            appVersion = "";
            if (String.IsNullOrWhiteSpace(processMapPath) || !File.Exists(processMapPath)) return false;
            List<string[]> rows = new List<string[]>();
            try
            {
                foreach (string line in File.ReadLines(processMapPath))
                {
                    string[] cols = line.Split('\t');
                    if (cols.Length >= 4 && String.Equals(cols[0], "ios_app", StringComparison.OrdinalIgnoreCase))
                        rows.Add(cols);
                }
            }
            catch { return false; }
            if (rows.Count == 0) return false;

            string[] picked = null;
            string normalizedTitle = (promptTitle ?? "").Trim();
            if (normalizedTitle.Length > 0)
            {
                // 1. 名称精确匹配
                picked = rows.FirstOrDefault(r => String.Equals(r[3], normalizedTitle, StringComparison.OrdinalIgnoreCase));
                // 2. 去掉 neewer 后的核心词匹配
                if (picked == null)
                {
                    string core = Regex.Replace(normalizedTitle.ToLowerInvariant(), @"[^a-z0-9]", "");
                    if (core.StartsWith("neewer", StringComparison.Ordinal)) core = core.Substring(6);
                    if (core.Length >= 2)
                    {
                        picked = rows.FirstOrDefault(r =>
                        {
                            string hay = Regex.Replace((r[1] + " " + r[2] + " " + r[3]).ToLowerInvariant(), @"[^a-z0-9]", "");
                            return hay.IndexOf(core, StringComparison.Ordinal) >= 0;
                        });
                    }
                }
            }
            if (picked == null)
            {
                picked = rows.FirstOrDefault(r => r[1].IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0);
            }
            if (picked == null) return false;
            bundleId = picked[1];
            executable = picked[2];
            appName = picked[3];
            appVersion = picked.Length >= 5 ? picked[4] : "";
            return true;
        }

        private void WriteIosMonitorLogLine(int expectedGeneration, string line)
        {
            if (line == null) return;
            lock (gate)
            {
                if (!active || !isIosSession || generation != expectedGeneration || logWriter == null) return;
                try
                {
                    if (logWriter.BaseStream.Length >= MonitorLogChunkBytes) RotateMonitorLogLocked();
                    logWriter.WriteLine(line);
                    if (logError.Length > 0)
                    {
                        logError = "";
                        NotifyStateChanged();
                    }
                }
                catch (Exception exception)
                {
                    if (logError != exception.Message)
                    {
                        logError = exception.Message;
                        NotifyStateChanged();
                    }
                    NativeLog.Write("ios phone monitor log write failed: " + exception.Message);
                }
            }
        }

        private void SetIosMonitorLogError(int expectedGeneration, string message)
        {
            lock (gate)
            {
                if (!active || !isIosSession || generation != expectedGeneration) return;
                logError = message ?? "iOS 日志采集异常";
                NotifyStateChanged();
            }
        }

        internal void PushExternalVideoPacket(string targetSerial, ScrcpyVideoPacket packet)
        {
            if (packet == null || packet.Data == null || packet.Data.Length == 0 || String.IsNullOrWhiteSpace(targetSerial)) return;
            Thread oldWriter = null;
            Stream oldInput = null;
            Process oldProc = null;
            lock (iosVideoGate)
            {
                bool needStart = !String.Equals(iosRingSerial, targetSerial, StringComparison.OrdinalIgnoreCase) ||
                    iosVideoWriterThread == null || !iosVideoWriterThread.IsAlive;
                if (needStart)
                {
                    DetachExternalVideoRingLocked(out oldWriter, out oldInput, out oldProc);
                    iosRingSerial = targetSerial;
                    iosRingDirectory = IosRingDirectory(targetSerial);
                    Directory.CreateDirectory(iosRingDirectory);
                    PruneExpiredIosRingChunks(iosRingDirectory);
                    iosVideoWriterStop = false;
                    iosVideoWriterThread = new Thread(IosVideoRingWriterLoop)
                    {
                        IsBackground = true,
                        Name = "Iris iOS AirPlay ring recorder"
                    };
                    iosVideoWriterThread.Start();
                }
                if (packet.IsConfig)
                {
                    iosVideoConfig = (byte[])packet.Data.Clone();
                }
                if (iosVideoQueue.Count >= 240)
                {
                    // 有界队列防积压，绝不阻塞 AirPlay 实时投屏桥接线程
                    iosVideoQueue.Dequeue();
                }
                iosVideoQueue.Enqueue(packet);
                iosVideoWake.Set();
            }
            if (oldWriter != null || oldInput != null || oldProc != null)
                FinalizeDetachedRingProcess(oldWriter, oldInput, oldProc);
        }

        internal void StopExternalVideoRing(string targetSerial = "")
        {
            Thread writer = null;
            Stream input = null;
            Process proc = null;
            lock (iosVideoGate)
            {
                if (!String.IsNullOrWhiteSpace(targetSerial) &&
                    !String.Equals(iosRingSerial, targetSerial, StringComparison.OrdinalIgnoreCase))
                    return;
                DetachExternalVideoRingLocked(out writer, out input, out proc);
            }
            FinalizeDetachedRingProcess(writer, input, proc);
            if (proc != null) NotifyStateChanged();
        }

        private void DetachExternalVideoRingLocked(out Thread writer, out Stream input, out Process proc)
        {
            iosVideoWriterStop = true;
            iosRingFlushRequested = false;
            iosRingFlushPendingPackets = 0;
            iosRingFlushDone.Set();
            iosRingExportReleased.Set();
            iosVideoQueue.Clear();
            iosVideoConfig = null;
            iosRingSerial = "";
            iosRingRunOrigin = DateTime.MinValue;
            iosVideoWake.Set();
            input = iosFfmpegInput;
            proc = iosFfmpegProcess;
            writer = iosVideoWriterThread;
            iosFfmpegInput = null;
            iosFfmpegProcess = null;
            iosVideoWriterThread = null;
        }

        private static void FinalizeDetachedRingProcess(Thread writer, Stream input, Process proc)
        {
            if (writer != null && writer != Thread.CurrentThread)
                try { writer.Join(1500); } catch { }
            if (input != null)
            {
                try { input.Flush(); } catch { }
                try { input.Close(); } catch { }
            }
            if (proc != null)
            {
                try { if (!proc.HasExited && !proc.WaitForExit(1200)) proc.Kill(); } catch { }
                try { proc.Dispose(); } catch { }
            }
        }

        private const int IosRingChunkSeconds = 2;

        private sealed class IosRingChunkItem
        {
            public FileInfo File;
            public DateTime Origin;
            public DateTime Start;
            public DateTime End;
        }

        private static IosRingChunkItem ParseIosRingChunk(FileInfo file)
        {
            Match m = Regex.Match(file.Name, @"^seg_(?<origin>\d{17})_(?<idx>\d+)\.ts$", RegexOptions.IgnoreCase);
            if (m.Success)
            {
                DateTime origin;
                int idx;
                if (DateTime.TryParseExact(m.Groups["origin"].Value, "yyyyMMddHHmmssfff",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out origin) &&
                    Int32.TryParse(m.Groups["idx"].Value, out idx))
                {
                    int step = m.Groups["idx"].Value.Length >= 6 ? IosRingChunkSeconds : 4;
                    DateTime start = origin.AddSeconds(idx * (double)step);
                    return new IosRingChunkItem { File = file, Origin = origin, Start = start, End = start.AddSeconds(step) };
                }
            }
            DateTime fallbackStart = file.CreationTime;
            DateTime fallbackEnd = file.LastWriteTime > fallbackStart ? file.LastWriteTime : fallbackStart.AddSeconds(IosRingChunkSeconds);
            return new IosRingChunkItem { File = file, Origin = DateTime.MinValue, Start = fallbackStart, End = fallbackEnd };
        }

        private DateTime FlushIosRingForExport(string targetSerial)
        {
            DateTime flushedOrigin = DateTime.MinValue;
            bool shouldWait = false;
            lock (iosVideoGate)
            {
                if (!String.IsNullOrWhiteSpace(targetSerial) &&
                    String.Equals(iosRingSerial, targetSerial, StringComparison.OrdinalIgnoreCase) &&
                    iosVideoWriterThread != null && iosVideoWriterThread.IsAlive &&
                    !iosVideoWriterStop)
                {
                    flushedOrigin = iosRingRunOrigin;
                    iosRingExportReleased.Reset();
                    iosRingFlushDone.Reset();
                    iosRingFlushPendingPackets = iosVideoQueue.Count;
                    iosRingFlushRequested = true;
                    iosVideoWake.Set();
                    shouldWait = true;
                }
            }
            if (shouldWait)
            {
                if (!iosRingFlushDone.Wait(3500))
                {
                    NativeLog.Write("ios ring flush timed out waiting for ffmpeg EOF");
                }
                lock (iosVideoGate)
                {
                    if (flushedOrigin == DateTime.MinValue && iosRingRunOrigin != DateTime.MinValue)
                        flushedOrigin = iosRingRunOrigin;
                }
            }
            return flushedOrigin;
        }

        private void ResumeIosRingAfterExport()
        {
            lock (iosVideoGate)
            {
                iosRingExportReleased.Set();
                iosVideoWake.Set();
            }
        }

        private Process StartIosRingFfmpeg(string ffmpeg, string ringDir, out DateTime runOrigin, out Stream activeInput)
        {
            Directory.CreateDirectory(ringDir);
            runOrigin = DateTime.Now;
            string segPattern = Path.Combine(ringDir,
                "seg_" + runOrigin.ToString("yyyyMMddHHmmssfff", CultureInfo.InvariantCulture) + "_%06d.ts");
            // 按真实挂钟时间生成固定 30fps 时间戳并持续输出 MPEG-TS 环形分片（每 2 秒一块、每 1 秒一个关键帧），
            // 开启低延迟无缓冲探测参数，避免首帧与尾部缓冲滞留。
            ProcessStartInfo info = new ProcessStartInfo
            {
                FileName = ffmpeg,
                Arguments = "-y -hide_banner -loglevel error -use_wallclock_as_timestamps 1 " +
                    "-fflags +genpts+discardcorrupt -flags low_delay -probesize 65536 -analyzeduration 200000 " +
                    "-f h264 -i pipe:0 " +
                    "-vf \"scale='min(720,iw)':-2\" -fps_mode cfr -r 30 -c:v libx264 -preset ultrafast -tune zerolatency -crf 25 " +
                    "-g 30 -keyint_min 30 -sc_threshold 0 -f segment -segment_time " + IosRingChunkSeconds + " -segment_format mpegts " +
                    "-reset_timestamps 1 -flush_packets 1 " +
                    Quote(segPattern),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardError = true
            };
            Process proc = new Process { StartInfo = info };
            proc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
            {
                if (!String.IsNullOrWhiteSpace(e.Data)) NativeLog.Write("ios ffmpeg ring stderr: " + e.Data);
            };
            if (!proc.Start())
            {
                activeInput = null;
                return null;
            }
            if (trackChildProcess != null) trackChildProcess(proc);
            proc.BeginErrorReadLine();
            activeInput = proc.StandardInput.BaseStream;
            return proc;
        }

        private void IosVideoRingWriterLoop()
        {
            byte[] pendingConfig = null;
            byte[] cachedGopConfig = null;
            List<byte[]> cachedGopFrames = new List<byte[]>();
            int cachedGopBytes = 0;
            bool cachedGopOverflow = false;
            bool needReseedAfterFlush = false;
            DateTime lastPruneUtc = DateTime.UtcNow;

            while (true)
            {
                ScrcpyVideoPacket packet = null;
                bool shouldStop = false;
                bool flushNow = false;
                string ringDir = "";
                byte[] configBytes = null;
                lock (iosVideoGate)
                {
                    if (iosVideoWriterStop) shouldStop = true;
                    else if (iosRingFlushRequested)
                    {
                        if (iosRingFlushPendingPackets > 0 && iosVideoQueue.Count > 0)
                        {
                            packet = iosVideoQueue.Dequeue();
                            iosRingFlushPendingPackets--;
                            ringDir = iosRingDirectory;
                            configBytes = iosVideoConfig;
                        }
                        else
                        {
                            flushNow = true;
                            iosRingFlushRequested = false;
                            iosRingFlushPendingPackets = 0;
                        }
                    }
                    else if (iosVideoQueue.Count > 0)
                    {
                        packet = iosVideoQueue.Dequeue();
                        ringDir = iosRingDirectory;
                        configBytes = iosVideoConfig;
                    }
                }
                if (shouldStop) break;

                if (flushNow)
                {
                    // 队列已全部排空到当前 ffmpeg，立即发送 EOF 并等待退出，将内存缓冲中临近点击前的帧完整刷入尾部 .ts 分片。
                    Stream flushInput = null;
                    Process flushProc = null;
                    lock (iosVideoGate)
                    {
                        flushInput = iosFfmpegInput;
                        flushProc = iosFfmpegProcess;
                        iosFfmpegInput = null;
                        iosFfmpegProcess = null;
                    }
                    if (flushInput != null)
                    {
                        try { flushInput.Flush(); } catch { }
                        try { flushInput.Close(); } catch { }
                    }
                    if (flushProc != null)
                    {
                        try
                        {
                            if (!flushProc.HasExited && !flushProc.WaitForExit(2500))
                                flushProc.Kill();
                        }
                        catch { }
                        try { flushProc.Dispose(); } catch { }
                    }
                    needReseedAfterFlush = true;
                    iosRingFlushDone.Set();
                    // 短暂等待导出端完成 .ts 拷贝（通常 15-40ms），避免新轮次分片与导出扫描并发竞争。
                    iosRingExportReleased.Wait(4000);
                    continue;
                }

                if (packet == null)
                {
                    iosVideoWake.WaitOne(120);
                    continue;
                }

                try
                {
                    if (packet.IsConfig)
                    {
                        // 缓存最新 SPS/PPS，与下一帧真实图像数据合并写入，避免 raw h264 出现空 access unit 告警。
                        pendingConfig = packet.Data;
                        cachedGopConfig = packet.Data;
                        continue;
                    }

                    Stream activeInput;
                    lock (iosVideoGate) activeInput = iosFfmpegInput;
                    if (activeInput == null)
                    {
                        bool canReseed = needReseedAfterFlush && !packet.IsKeyFrame && !cachedGopOverflow && cachedGopFrames.Count > 0;
                        if (!packet.IsKeyFrame && !canReseed) continue;
                        string ffmpeg = ffmpegProvider();
                        if (String.IsNullOrWhiteSpace(ffmpeg) || !File.Exists(ffmpeg) || String.IsNullOrWhiteSpace(ringDir)) continue;
                        DateTime runOrigin;
                        Process proc = StartIosRingFfmpeg(ffmpeg, ringDir, out runOrigin, out activeInput);
                        if (proc == null || activeInput == null) continue;
                        lock (iosVideoGate)
                        {
                            if (iosVideoWriterStop)
                            {
                                try { activeInput.Close(); } catch { }
                                try { proc.Kill(); proc.Dispose(); } catch { }
                                break;
                            }
                            iosFfmpegProcess = proc;
                            iosFfmpegInput = activeInput;
                            iosRingRunOrigin = runOrigin;
                        }
                        byte[] initConfig = pendingConfig ?? cachedGopConfig ?? configBytes;
                        if (initConfig != null && initConfig.Length > 0)
                            activeInput.Write(initConfig, 0, initConfig.Length);
                        pendingConfig = null;
                        if (canReseed)
                        {
                            // 用上一轮完整 GOP 立刻恢复解码器参考帧状态，避免提单后等待下一个 IDR 关键帧导致开头漏录。
                            for (int i = 0; i < cachedGopFrames.Count; i++)
                                activeInput.Write(cachedGopFrames[i], 0, cachedGopFrames[i].Length);
                        }
                        needReseedAfterFlush = false;
                        NotifyStateChanged();
                    }
                    else if (pendingConfig != null && pendingConfig.Length > 0)
                    {
                        activeInput.Write(pendingConfig, 0, pendingConfig.Length);
                        pendingConfig = null;
                    }

                    activeInput.Write(packet.Data, 0, packet.Data.Length);
                    activeInput.Flush();

                    // 同步维护最新完整 GOP（从最近 IDR 关键帧起）供下次提单冲刷后无缝续接录制。
                    if (packet.IsKeyFrame)
                    {
                        cachedGopFrames.Clear();
                        cachedGopFrames.Add(packet.Data);
                        cachedGopBytes = packet.Data.Length;
                        cachedGopOverflow = false;
                    }
                    else if (!cachedGopOverflow && cachedGopFrames.Count > 0)
                    {
                        if (cachedGopFrames.Count >= 180 || cachedGopBytes + packet.Data.Length > 12 * 1024 * 1024)
                        {
                            cachedGopFrames.Clear();
                            cachedGopBytes = 0;
                            cachedGopOverflow = true;
                        }
                        else
                        {
                            cachedGopFrames.Add(packet.Data);
                            cachedGopBytes += packet.Data.Length;
                        }
                    }

                    if ((DateTime.UtcNow - lastPruneUtc).TotalSeconds >= 60)
                    {
                        lastPruneUtc = DateTime.UtcNow;
                        PruneExpiredIosRingChunks(ringDir);
                    }
                }
                catch (Exception exception)
                {
                    NativeLog.Write("ios video ring write failed: " + exception.Message);
                    lock (iosVideoGate)
                    {
                        Stream failedInput = iosFfmpegInput;
                        Process failedProc = iosFfmpegProcess;
                        iosFfmpegInput = null;
                        iosFfmpegProcess = null;
                        if (failedInput != null) { try { failedInput.Close(); } catch { } }
                        if (failedProc != null) { try { if (!failedProc.HasExited) failedProc.Kill(); failedProc.Dispose(); } catch { } }
                    }
                }
            }
        }

        private void ExportIosRingVideoToSession(string targetSerial, string targetSessionDir, DateTime sessionStart, DateTime sessionEnd)
        {
            if (String.IsNullOrWhiteSpace(targetSerial)) return;
            string ringDir = IosRingDirectory(targetSerial);
            if (String.IsNullOrWhiteSpace(ringDir) || !Directory.Exists(ringDir)) return;
            string ffmpeg = ffmpegProvider();
            if (String.IsNullOrWhiteSpace(ffmpeg) || !File.Exists(ffmpeg)) return;

            // 先排空帧队列并让当前 ffmpeg 优雅退出，强制把临近点击提单前的全部内存缓冲帧刷盘到尾部 .ts。
            DateTime flushedOrigin = FlushIosRingForExport(targetSerial);
            string tempDir = "";
            List<string> lines = new List<string>();
            List<IosRingChunkItem> copiedChunks = new List<IosRingChunkItem>();
            string targetVideosDir = Path.Combine(targetSessionDir, "videos");
            try
            {
                try
                {
                    // 基于真实媒体时间轴（runOrigin + index * chunkSeconds）匹配本次监听区间，
                    // 并无条件收录刚刚在 sessionEnd 冲刷完成的当前批次尾部切片，避免时间漂移裁掉最后一片。
                    IosRingChunkItem[] chunks = new DirectoryInfo(ringDir).GetFiles("seg_*.ts")
                        .Select(ParseIosRingChunk)
                        .Where(c => c.End >= sessionStart &&
                            ((flushedOrigin != DateTime.MinValue && c.Origin == flushedOrigin) ||
                             c.Start <= sessionEnd.AddSeconds(2.0)))
                        .OrderBy(c => c.Start)
                        .ThenBy(c => c.File.Name, StringComparer.OrdinalIgnoreCase)
                        .ToArray();
                    if (chunks.Length == 0)
                    {
                        NativeLog.Write("ios ring video export skipped: no chunks in window " +
                            sessionStart.ToString("HH:mm:ss") + ".." + sessionEnd.ToString("HH:mm:ss"));
                        return;
                    }

                    Directory.CreateDirectory(targetVideosDir);
                    tempDir = Path.Combine(targetVideosDir, "_remux");
                    Directory.CreateDirectory(tempDir);
                    int copiedIndex = 0;
                    foreach (IosRingChunkItem chunk in chunks)
                    {
                        try
                        {
                            string copyPath = Path.Combine(tempDir, "c_" + (++copiedIndex).ToString("0000") + ".ts");
                            using (FileStream src = new FileStream(chunk.File.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                            using (FileStream dst = new FileStream(copyPath, FileMode.Create, FileAccess.Write, FileShare.None))
                            {
                                src.CopyTo(dst);
                            }
                            if (new FileInfo(copyPath).Length > 0)
                            {
                                string concatPath = copyPath.Replace('\\', '/').Replace("'", "'\\''");
                                lines.Add("file '" + concatPath + "'");
                                copiedChunks.Add(chunk);
                            }
                        }
                        catch { }
                    }
                }
                finally
                {
                    // .ts 拷贝完成后立即释放写入线程，后台恢复下一轮录屏，不等待 concat 封装耗时。
                    ResumeIosRingAfterExport();
                }

                if (lines.Count == 0) { TryDeleteDirectory(tempDir); return; }
                string listPath = Path.Combine(tempDir, "concat.txt");
                File.WriteAllLines(listPath, lines.ToArray(), new UTF8Encoding(false));

                DateTime firstChunkStart = copiedChunks[0].Start;
                double headOverlap = Math.Max(0, (sessionStart - firstChunkStart).TotalSeconds);
                int headTrimSeconds = headOverlap >= 1.0 ? (int)Math.Floor(headOverlap) : 0;
                DateTime videoStart = firstChunkStart.AddSeconds(headTrimSeconds);
                if (videoStart < sessionStart || videoStart > sessionEnd) videoStart = sessionStart;
                string trimArgs = headTrimSeconds > 0
                    ? " -ss " + headTrimSeconds.ToString(CultureInfo.InvariantCulture)
                    : "";
                string outputMp4 = Path.Combine(targetVideosDir,
                    "segment_001_" + videoStart.ToString("yyyyMMdd_HHmmss", CultureInfo.InvariantCulture) + ".mp4");
                CommandResult concatResult = Run(ffmpeg,
                    "-y -hide_banner -loglevel error -f concat -safe 0 -i " + Quote(listPath) +
                    trimArgs + " -c copy -movflags +faststart " + Quote(outputMp4),
                    15000);
                if (concatResult.ExitCode != 0 || !IsUsableVideo(outputMp4))
                {
                    NativeLog.Write("ios ring concat copy failed exit=" + concatResult.ExitCode + " err=" + concatResult.Error);
                    TryDeleteFile(outputMp4);
                    CommandResult reencodeResult = Run(ffmpeg,
                        "-y -hide_banner -loglevel error -f concat -safe 0 -i " + Quote(listPath) +
                        trimArgs + " -c:v libx264 -preset ultrafast -crf 24 -fps_mode cfr -r 30 -movflags +faststart " + Quote(outputMp4),
                        30000);
                    if (reencodeResult.ExitCode != 0)
                        NativeLog.Write("ios ring concat reencode failed exit=" + reencodeResult.ExitCode + " err=" + reencodeResult.Error);
                }
                TryDeleteDirectory(tempDir);
                bool usable = IsUsableVideo(outputMp4);
                NativeLog.Write("ios ring video exported chunks=" + lines.Count + " start=" +
                    videoStart.ToString("HH:mm:ss") + " usable=" + usable + " path=" + outputMp4);
                if (usable)
                {
                    VideoSegment segment = new VideoSegment
                    {
                        Path = outputMp4,
                        StartedAt = videoStart,
                        EndedAt = sessionEnd > videoStart ? sessionEnd : videoStart.AddSeconds(1)
                    };
                    segment.MediaDurationSeconds = ResolveMediaDurationSeconds(segment);
                    lock (gate) segments.Add(segment);
                }
            }
            catch (Exception exception)
            {
                if (tempDir.Length > 0) TryDeleteDirectory(tempDir);
                NativeLog.Write("ios ring video export failed: " + exception.Message);
            }
        }

        internal Dictionary<string, object> Start(string targetSerial, string targetDeviceName, IEnumerable<string> packages,
            long connectionRevision = 0)
        {
            string adb = adbProvider();
            string scrcpy = scrcpyProvider();
            if (String.IsNullOrWhiteSpace(adb) || !File.Exists(adb)) return Result(false, "未找到 adb，无法开始手机监听");
            if (String.IsNullOrWhiteSpace(scrcpy) || !File.Exists(scrcpy)) return Result(false, "未找到 scrcpy，无法开始监听录屏");

            lock (gate)
            {
                while (stopping)
                {
                    try
                    {
                        if (!Monitor.Wait(gate, 30000))
                            return Result(false, "手机监听仍在整理上一段录屏，请稍后重试");
                    }
                    catch (SynchronizationLockException) { return Result(false, "手机监听状态切换失败，请稍后重试"); }
                }
                // 已冻结的提单会话拥有独立目录路径，与实时采集解耦，因此提单过程不会中断后台监控。
                if (active) return Result(false, "手机监听已在运行");

                serial = targetSerial;
                deviceConnectionRevision = connectionRevision;
                deviceName = SafePart(String.IsNullOrWhiteSpace(targetDeviceName) ? targetSerial : targetDeviceName);
                startedAt = LogcatTimeFilter.Normalize(DateTime.Now);
                stoppedAt = DateTime.MinValue;
                sessionId = startedAt.ToString("yyyy-MM-dd_HH-mm-ss-fff") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8);
                sessionDirectory = Path.Combine(monitorRoot, deviceName, sessionId);
                logsDirectory = Path.Combine(sessionDirectory, "logs");
                videosDirectory = Path.Combine(sessionDirectory, "videos");
                rawLogPath = Path.Combine(logsDirectory, "all.log");
                previousLogPath = Path.Combine(logsDirectory, "all.previous.log");
                processMapPath = Path.Combine(logsDirectory, "processes.tsv");
                videoError = "";
                logError = "";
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
                    recordingThread.Name = "Iris phone monitor recorder";
                    recordingThread.Start();
                    processMapThread = new Thread(new ThreadStart(delegate { ProcessMapLoop(currentGeneration); }));
                    processMapThread.IsBackground = true;
                    processMapThread.Name = "Iris phone monitor process map";
                    processMapThread.Start();
                    NativeLog.Write("phone monitor started serial=" + serial + " path=" + sessionDirectory);
                    NotifyStateChanged();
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

        internal Dictionary<string, object> GetLogRecords(string targetSerial, string activeLogPath)
        {
            targetSerial = (targetSerial ?? "").Trim();
            if (targetSerial.Length == 0) return Result(false, "请选择设备");
            try
            {
                object[] records = DiscoverLogRecords(targetSerial, activeLogPath)
                    .Where(item => item.Kind == "monitor")
                    .OrderByDescending(item => item.StartedAt)
                    .Select(LogRecordResult).Cast<object>().ToArray();
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "records", records }
                };
            }
            catch (Exception exception)
            {
                return Result(false, "读取日志记录失败：" + exception.Message);
            }
        }

        internal Dictionary<string, object> DeleteLogRecords(string targetSerial, IEnumerable<string> recordIds,
            string activeLogPath)
        {
            HashSet<string> requested = new HashSet<string>((recordIds ?? Enumerable.Empty<string>())
                .Where(value => !String.IsNullOrWhiteSpace(value)), StringComparer.Ordinal);
            if (requested.Count == 0) return Result(false, "请选择需要删除的日志记录");
            try
            {
                List<CapturedLogRecord> records = DiscoverLogRecords((targetSerial ?? "").Trim(), activeLogPath)
                    .Where(item => requested.Contains(item.Id)).ToList();
                int deleted = 0;
                int protectedCount = 0;
                foreach (CapturedLogRecord record in records)
                {
                    if (record.Active)
                    {
                        protectedCount++;
                        continue;
                    }
                    if (record.Kind == "monitor")
                    {
                        if (!IsWithinMonitorRoot(record.SessionPath)) continue;
                        if (Directory.Exists(record.SessionPath)) Directory.Delete(record.SessionPath, true);
                    }
                    else
                    {
                        if (!IsWithinOutputRoot(record.LogPath) || !File.Exists(record.LogPath)) continue;
                        File.Delete(record.LogPath);
                    }
                    deleted++;
                }
                string message = deleted > 0 ? "已删除 " + deleted + " 条日志记录" : "没有可删除的日志记录";
                if (protectedCount > 0) message += "，" + protectedCount + " 条正在使用中";
                Dictionary<string, object> result = Result(deleted > 0, message);
                result["deleted"] = deleted;
                result["protected"] = protectedCount;
                return result;
            }
            catch (Exception exception)
            {
                return Result(false, "删除日志记录失败：" + exception.Message);
            }
        }

        internal Dictionary<string, object> PrepareLogRecordAnalysis(string targetSerial, string recordId,
            string activeLogPath)
        {
            CapturedLogRecord record = FindLogRecord(targetSerial, recordId, activeLogPath);
            if (record == null) return Result(false, "日志记录不存在或已被删除");
            if (record.Active) return Result(false, "日志仍在抓取或等待确认，暂时无法分析");
            Dictionary<string, object> result = Result(true, "已读取日志记录", record.SessionPath);
            result["record_id"] = record.Id;
            result["source_kind"] = record.Kind;
            result["application"] = record.Application;
            result["device"] = record.DeviceSerial;
            result["device_name"] = record.DeviceName;
            result["session_id"] = record.SessionId;
            result["session_path"] = record.SessionPath;
            result["started_at"] = record.StartedAt.ToString("HH:mm:ss");
            result["duration_seconds"] = PreciseDuration(record.EndedAt - record.StartedAt);
            result["segment_seconds"] = SegmentSeconds;
            result["segment_count"] = record.Videos.Count;
            result["preview_segments"] = BuildPreviewSegments(record.Videos, record.StartedAt);
            result["active"] = false;
            result["pending"] = false;
            result["video_error"] = "";
            return result;
        }

        internal Dictionary<string, object> Stop()
        {
            Process currentLog;
            Process currentVideo;
            IntPtr currentVideoWindow;
            Thread recorder;
            Thread mapper;
            Thread iosReader;
            string stoppedSessionId;
            string stoppedSessionDirectory;
            string stoppedSerial;
            bool stoppedIsIos;
            DateTime stoppedSessionStartedAt;
            DateTime stoppedSessionEndedAt;
            lock (gate)
            {
                if (!active) return Result(false, "手机监听当前未运行");
                active = false;
                stopping = true;
                NotifyStateChanged();
                stoppedAt = DateTime.Now;
                stoppedSessionEndedAt = stoppedAt;
                stoppedSessionId = sessionId;
                stoppedSessionDirectory = sessionDirectory;
                stoppedSerial = serial;
                stoppedIsIos = isIosSession;
                stoppedSessionStartedAt = startedAt;
                stopEvent.Set();
                currentLog = logProcess;
                currentVideo = videoProcess;
                currentVideoWindow = videoWindowHandle;
                recorder = recordingThread;
                mapper = processMapThread;
                iosReader = iosLogThread;
            }

            try
            {
                try { if (currentLog != null && !HasExited(currentLog)) currentLog.Kill(); } catch { }
                CloseRecorder(currentVideo, currentVideoWindow);
                try { if (recorder != null && recorder != Thread.CurrentThread) recorder.Join(15000); } catch { }
                try { if (mapper != null && mapper != Thread.CurrentThread) mapper.Join(5000); } catch { }
                try { if (iosReader != null && iosReader != Thread.CurrentThread) iosReader.Join(5000); } catch { }
                if (stoppedIsIos) ExportIosRingVideoToSession(stoppedSerial, stoppedSessionDirectory, stoppedSessionStartedAt, stoppedSessionEndedAt);
                CleanupLogProcess();
                ConsolidateMonitorLog();
                // 在短时间启停竞态下，录屏进程可能在内存分段状态被移除后才完成 MP4 封尾写入；重扫会话目录以确保完整分段仍可提单。
                List<VideoSegment> finalizedSegments = HistoricalVideos(stoppedSessionDirectory, stoppedSessionStartedAt);

                lock (gate)
                {
                    List<VideoSegment> availableSegments = finalizedSegments.Count > 0
                        ? finalizedSegments
                        : segments
                        .Where(item => IsUsableVideo(item.Path))
                        .Select(item => new VideoSegment
                        {
                            Path = item.Path,
                            StartedAt = item.StartedAt,
                            EndedAt = item.EndedAt,
                            MediaDurationSeconds = item.MediaDurationSeconds
                        })
                        .ToList();
                    pendingSessions[stoppedSessionId] = new PendingSession
                    {
                        Id = stoppedSessionId, Directory = stoppedSessionDirectory, DeviceName = deviceName,
                        StartedAt = stoppedSessionStartedAt, StoppedAt = stoppedAt, Videos = availableSegments
                    };
                    double duration = PreciseDuration(stoppedAt - stoppedSessionStartedAt);
                    Dictionary<string, object> result = State(true, "监听已停止，请确认本次是否发现 Bug");
                    result["stopping"] = false;
                    result["duration_seconds"] = duration;
                    result["session_id"] = stoppedSessionId;
                    result["session_path"] = stoppedSessionDirectory;
                    result["segment_count"] = availableSegments.Count;
                    result["preview_segments"] = BuildPreviewSegments(availableSegments, stoppedSessionStartedAt);
                    ClearCurrentSession();
                    NativeLog.Write("phone monitor stopped pending=" + stoppedSessionDirectory +
                        " videos=" + availableSegments.Count);
                    return result;
                }
            }
            finally
            {
                lock (gate)
                {
                    stopping = false;
                    Monitor.PulseAll(gate);
                    NotifyStateChanged();
                }
            }
        }

        internal Dictionary<string, object> StopForDisconnect()
        {
            Dictionary<string, object> stopped = Stop();
            if (!JsonUtil.BoolValue(stopped["ok"], false)) return stopped;
            string stoppedSessionId = Convert.ToString(stopped["session_id"]);
            // 仅归档本次断连自动停止的会话，其余已冻结待提单报告保持可用。
            Dictionary<string, object> kept = Keep(stoppedSessionId);
            NativeLog.Write("phone monitor disconnect archive session=" + stoppedSessionId +
                " ok=" + JsonUtil.BoolValue(kept["ok"], false));
            return kept;
        }

        internal Dictionary<string, object> Discard(string requestedSessionId)
        {
            string path;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待处理的监听会话");
                path = pendingSessions[requestedSessionId].Directory;
            }
            try
            {
                if (!IsWithinMonitorRoot(path)) throw new InvalidOperationException("监听目录范围无效");
                if (Directory.Exists(path)) Directory.Delete(path, true);
                lock (gate) pendingSessions.Remove(requestedSessionId);
                NotifyStateChanged();
                return Result(true, "本次监听数据已删除");
            }
            catch (Exception exception) { return Result(false, "删除监听数据失败：" + exception.Message); }
        }

        internal Dictionary<string, object> ConfirmBug(string requestedSessionId)
        {
            string path;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待确认的监听会话");
                path = pendingSessions[requestedSessionId].Directory;
            }
            try
            {
                MarkBugConfirmed(path);
                return Result(true, "缺陷监听记录已确认", path);
            }
            catch (Exception exception) { return Result(false, "确认监听记录失败：" + exception.Message); }
        }

        internal Dictionary<string, object> Keep(string requestedSessionId)
        {
            string path;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待处理的监听会话");
                path = pendingSessions[requestedSessionId].Directory;
            }
            try
            {
                if (!IsWithinMonitorRoot(path))
                    throw new InvalidOperationException("监听目录范围无效");
                bool exists = Directory.Exists(path);
                if (exists)
                {
                    MarkBugConfirmed(path);
                }
                lock (gate)
                {
                    pendingSessions.Remove(requestedSessionId);
                    NotifyStateChanged();
                }
                return exists
                    ? Result(true, "本次监听数据已保留", path)
                    : Result(true, "监听目录已不存在，已清理待处理状态");
            }
            catch (Exception exception) { return Result(false, "保留监听数据失败：" + exception.Message); }
        }

        internal Dictionary<string, object> SubmitAiAnalysis(string requestedSessionId, double defectSecond,
            int videoRadius, string promptTitle, string systemPrompt, string additionalContext,
            string previousSubmissionId, IEnumerable<Dictionary<string, object>> supplementalImages,
            string annotatedScreenshotData, string zentaoToken, bool echo = true, bool includeDefectFrame = true,
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            string sessionPath;
            DateTime sessionStart;
            DateTime sessionEnd;
            string sessionDeviceName;
            List<VideoSegment> sourceVideos;
            lock (gate)
            {
                if (!MatchesPending(requestedSessionId)) return Result(false, "未找到待处理的监听会话");
                PendingSession pending = pendingSessions[requestedSessionId];
                sessionPath = pending.Directory;
                sessionStart = pending.StartedAt;
                sessionEnd = pending.StoppedAt;
                sessionDeviceName = pending.DeviceName;
                sourceVideos = pending.Videos.Select(item => new VideoSegment
                {
                    Path = item.Path,
                    StartedAt = item.StartedAt,
                    EndedAt = item.EndedAt,
                    MediaDurationSeconds = item.MediaDurationSeconds
                }).ToList();
            }
            try { MarkBugConfirmed(sessionPath); }
            catch (Exception exception) { return Result(false, "确认监听记录失败：" + exception.Message); }
            // 每次新提交独立建档，避免同一监听会话切换本地模板后复用旧快照。
            string requestId = Guid.NewGuid().ToString("N");
            string submissionSource = ResolveSubmissionSource(additionalContext);
            string submissionPrefix = submissionSource == "manual_review" ? "iris-manual-" : "iris-ai-";
            return SubmitAnalysisCore(submissionPrefix + requestId, requestedSessionId, sessionPath,
                Path.Combine(sessionPath, "logs", "all.log"), Path.Combine(sessionPath, "logs", "processes.tsv"),
                Path.Combine(sessionPath, "logs"), sessionStart, sessionEnd, sessionDeviceName, sourceVideos, true,
                defectSecond, videoRadius, submissionSource, previousSubmissionId, zentaoToken,
                promptTitle, systemPrompt, additionalContext, supplementalImages, annotatedScreenshotData, echo, includeDefectFrame,
                testVersion, osVersion, submitter, submitterStatsEndpoints);
        }

        internal Dictionary<string, object> SubmitLogRecordAiAnalysis(string targetSerial, string recordId,
            string activeLogPath, double defectSecond, int videoRadius, string promptTitle,
            string systemPrompt, string additionalContext, string previousSubmissionId,
            IEnumerable<Dictionary<string, object>> supplementalImages, string annotatedScreenshotData,
            string zentaoToken, bool echo = true, bool includeDefectFrame = true,
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            CapturedLogRecord record = FindLogRecord(targetSerial, recordId, activeLogPath);
            if (record == null) return Result(false, "日志记录不存在或已被删除");
            if (record.Active) return Result(false, "日志仍在抓取或等待确认，暂时无法分析");
            string submissionSource = ResolveSubmissionSource(additionalContext);
            string submissionPrefix = submissionSource == "manual_review" ? "iris-manual-log-" : "iris-ai-log-";
            string submissionId = submissionPrefix + record.Id + "-" + DateTime.Now.ToString("yyyyMMddHHmmssfff");
            string outputDirectory = record.Kind == "monitor"
                ? Path.Combine(record.SessionPath, "logs")
                : Path.Combine(outputRoot, "LogAnalysis", record.Id);
            string processMap = record.Kind == "monitor"
                ? Path.Combine(record.SessionPath, "logs", "processes.tsv") : "";
            return SubmitAnalysisCore(submissionId, record.SessionId, record.SessionPath, record.LogPath,
                processMap, outputDirectory, record.StartedAt, record.EndedAt, record.DeviceName,
                record.Videos, false, defectSecond, videoRadius, submissionSource,
                previousSubmissionId, zentaoToken, promptTitle, systemPrompt, additionalContext,
                supplementalImages, annotatedScreenshotData, echo, includeDefectFrame,
                testVersion, osVersion, submitter, submitterStatsEndpoints);
        }

        internal Dictionary<string, object> SubmitScreenshotAiAnalysis(string screenshotPath,
            string promptTitle, string systemPrompt, string additionalContext,
            IEnumerable<Dictionary<string, object>> supplementalImages, string zentaoToken,
            bool echo = true,
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            string path = (screenshotPath ?? "").Trim();
            try { path = Path.GetFullPath(path); }
            catch { return Result(false, "截图路径无效"); }
            if (path.Length == 0 || !File.Exists(path)) return Result(false, "截图不存在，请重新框选后再试");

            promptTitle = (promptTitle ?? "").Trim();
            if (promptTitle.Length == 0) return Result(false, "提示词模板名称不能为空");
            if (promptTitle.Length > 80) return Result(false, "提示词模板标题过长");
            systemPrompt = (systemPrompt ?? "").Trim();
            if (systemPrompt.Length == 0) return Result(false, "系统提示词不能为空");
            if (systemPrompt.Length > 12000) return Result(false, "系统提示词过长");
            additionalContext = (additionalContext ?? "").Trim();
            if (additionalContext.Length > 4000) return Result(false, "补充说明不能超过 4000 个字符");
            zentaoToken = (zentaoToken ?? "").Trim();
            if (zentaoToken.Length == 0) return Result(false, "本地没有可用的禅道 Token，请重新登录后再提交");
            if (zentaoToken.Length > 8192 || zentaoToken.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                return Result(false, "本地禅道 Token 格式无效，请重新登录后再提交");

            string extension = Path.GetExtension(path).ToLowerInvariant();
            if (extension != ".png" && extension != ".jpg" && extension != ".jpeg")
                return Result(false, "截图只支持 PNG、JPG 或 JPEG");
            try
            {
                using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (Image source = Image.FromStream(input, true, true))
                {
                    if (source.Width <= 0 || source.Height <= 0) return Result(false, "截图内容无效");
                }
            }
            catch { return Result(false, "无法读取截图，请重新框选后再试"); }

            string submissionSource = ResolveSubmissionSource(additionalContext);
            string submissionPrefix = submissionSource == "manual_review" ? "iris-manual-screenshot-" :
                "iris-ai-screenshot-";
            string submissionId = submissionPrefix + DateTime.Now.ToString("yyyyMMddHHmmssfff") + "-" +
                Guid.NewGuid().ToString("N").Substring(0, 8);
            List<SubmissionAttachment> attachments = new List<SubmissionAttachment>
            {
                new SubmissionAttachment
                {
                    Path = path,
                    FileName = "defect_screenshot" + (extension == ".jpeg" ? ".jpg" : extension),
                    Category = "screenshot",
                    Role = "defect_screenshot",
                    ContentType = extension == ".png" ? "image/png" : "image/jpeg"
                }
            };
            string supplementalError = AddSupplementalImages(attachments, supplementalImages);
            if (supplementalError.Length > 0) return Result(false, supplementalError);

            try
            {
                string referenceScreenshotPath = WriteReferenceScreenshot(path,
                    Path.Combine(outputRoot, "ScreenshotSubmissions", submissionId, ReferenceScreenshotFileName));
                if (referenceScreenshotPath.Length == 0)
                    return Result(false, "未能生成 AI 分析参考截图，请重试");

                attachments.Add(new SubmissionAttachment
                {
                    Path = referenceScreenshotPath,
                    FileName = ReferenceScreenshotFileName,
                    Category = "screenshot",
                    Role = "reference_image",
                    ContentType = "image/jpeg"
                });
                string attachmentError = ValidateScreenshotSubmissionAttachments(attachments);
                if (attachmentError.Length > 0) return Result(false, attachmentError);

                string prompt = BuildAiPrompt(DateTime.Now, "截图提单", "Desktop",
                    systemPrompt, additionalContext);
                NativeLog.Write("submitting screenshot attachment id=" + submissionId + " source=" +
                    submissionSource + " files=" + String.Join(",", attachments.Select(item =>
                        item.Category + ":" + item.Role + ":" + item.FileName + ":" +
                        new FileInfo(item.Path).Length.ToString(CultureInfo.InvariantCulture))));
                Dictionary<string, object> result = PostSubmission(attachments, submissionId,
                    submissionSource, "", zentaoToken, prompt, echo, promptTitle,
                    "", "", submitter, submitterStatsEndpoints, "");
                if (!JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
                    return result;
                result["path"] = "";
                result["session_path"] = "";
                result["log_path"] = "";
                result["submission_id"] = submissionId;
                result["submission_source"] = submissionSource;
                result["screenshot_path"] = path;
                result["screenshot_available"] = true;
                result["reference_screenshot_path"] = referenceScreenshotPath;
                result["video_path"] = "";
                result["video_available"] = false;
                result["attachment_count"] = attachments.Count;
                result["supplemental_image_count"] = attachments.Count(item =>
                    item.Role == "expected_screenshot" || item.Role == "reference_image");
                return result;
            }
            catch (Exception exception) { return Result(false, "提交截图分析失败：" + exception.Message); }
        }

        private static string ResolveSubmissionSource(string additionalContext)
        {
            return String.IsNullOrWhiteSpace(additionalContext) ? "ai_one_click" : "manual_review";
        }

        /// <summary>执行提单核心流水线：按缺陷时间点过滤与精简日志、裁剪前后视频片段、抽帧或携带用户截图并发起 AI 分析。</summary>
        private Dictionary<string, object> SubmitAnalysisCore(string submissionId, string requestedSessionId,
            string sessionPath, string sourceLog, string processMap, string outputDirectory,
            DateTime sessionStart, DateTime sessionEnd, string sourceDeviceName, List<VideoSegment> sourceVideos,
            bool clearPending, double defectSecond, int videoRadius, string submissionSource,
            string previousSubmissionId, string zentaoToken, string promptTitle, string systemPrompt,
            string additionalContext, IEnumerable<Dictionary<string, object>> supplementalImages,
            string annotatedScreenshotData, bool echo, bool includeDefectFrame = true,
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            submissionSource = (submissionSource ?? "").Trim().ToLowerInvariant();
            if (submissionSource != "manual_review" && submissionSource != "ai_one_click")
                return Result(false, "提交来源无效");
            previousSubmissionId = (previousSubmissionId ?? "").Trim();
            if (previousSubmissionId.Length > 0 &&
                !Regex.IsMatch(previousSubmissionId, @"^[A-Za-z0-9._:-]{1,128}$"))
                return Result(false, "上一次 AI 提交标识无效");
            if (submissionSource != "manual_review") previousSubmissionId = "";
            bool linkedReview = previousSubmissionId.Length > 0;
            if (linkedReview)
            {
                promptTitle = systemPrompt = "";
            }
            promptTitle = (promptTitle ?? "").Trim();
            if (!linkedReview && promptTitle.Length == 0) return Result(false, "提示词模板名称不能为空");
            if (promptTitle.Length > 80) return Result(false, "提示词模板标题过长");
            systemPrompt = (systemPrompt ?? "").Trim();
            additionalContext = (additionalContext ?? "").Trim();
            if (!linkedReview && systemPrompt.Length == 0) return Result(false, "系统提示词不能为空");
            if (systemPrompt.Length > 12000) return Result(false, "系统提示词过长");
            if (additionalContext.Length > 4000) return Result(false, "补充说明不能超过 4000 个字符");
            zentaoToken = (zentaoToken ?? "").Trim();
            if (zentaoToken.Length == 0) return Result(false, "本地没有可用的禅道 Token，请重新登录后再提交");
            if (zentaoToken.Length > 8192 || zentaoToken.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                return Result(false, "本地禅道 Token 格式无效，请重新登录后再提交");
            double totalSeconds = Math.Max(0, (sessionEnd - sessionStart).TotalSeconds);
            defectSecond = Math.Round(Math.Max(0, Math.Min(totalSeconds, defectSecond)), 1,
                MidpointRounding.AwayFromZero);
            if (!new[] { 5, 10, 15, 30 }.Contains(videoRadius)) videoRadius = 15;

            try
            {
                DateTime defectTime = sessionStart.AddSeconds(defectSecond);
                Dictionary<string, string> sessionMetadata = ReadLogMetadata(Path.Combine(sessionPath, "session.txt"));
                bool sessionIsIos = String.Equals(Metadata(sessionMetadata, "Platform"), "iOS", StringComparison.OrdinalIgnoreCase);
                string sessionSerial = Metadata(sessionMetadata, "Serial");
                string prompt = BuildAiPrompt(defectTime, sourceDeviceName, sessionIsIos ? "iOS" : "Android",
                    systemPrompt, additionalContext);
                List<SubmissionAttachment> supplementalAttachments = new List<SubmissionAttachment>();
                string supplementalError = AddSupplementalImages(supplementalAttachments, supplementalImages);
                if (supplementalError.Length > 0) return Result(false, supplementalError, sessionPath);
                string defaultScreenshotPath = "";
                if (includeDefectFrame)
                {
                    defaultScreenshotPath = SaveAnnotatedDefectScreenshot(annotatedScreenshotData, sessionPath,
                        defectTime, submissionId);
                    if (defaultScreenshotPath.Length == 0)
                        defaultScreenshotPath = SaveDefectScreenshot(sourceVideos, sessionPath, defectTime, submissionId);
                }
                SubmissionAttachment firstActual = supplementalAttachments.FirstOrDefault(item => item.Role == "defect_screenshot");
                string screenshotPath = defaultScreenshotPath.Length > 0 ? defaultScreenshotPath :
                    firstActual == null ? "" : firstActual.Path;
                if (screenshotPath.Length == 0)
                    return Result(false, "请添加至少一张实际结果图片", sessionPath);
                string referenceScreenshotPath = WriteReferenceScreenshot(screenshotPath,
                    Path.Combine(sessionPath, "submissions", SafePart(submissionId), ReferenceScreenshotFileName));
                if (screenshotPath.Length > 0 && referenceScreenshotPath.Length == 0)
                    return Result(false, "未能生成 AI 分析参考截图，请重试", sessionPath);
                string videoPath = "";
                if (sourceVideos != null && sourceVideos.Count > 0)
                {
                    string submissionDirectory = Path.Combine(sessionPath, "submissions", SafePart(submissionId));
                    Directory.CreateDirectory(submissionDirectory);
                    DateTime clipStart = defectTime.AddSeconds(-videoRadius);
                    DateTime clipEnd = defectTime.AddSeconds(videoRadius);
                    if (clipStart < sessionStart) clipStart = sessionStart;
                    if (clipEnd > sessionEnd) clipEnd = sessionEnd;
                    if (clipEnd > clipStart && CreateVideoClip(sourceVideos, submissionDirectory, clipStart, clipEnd))
                        videoPath = Path.Combine(submissionDirectory, "defect_clip.mp4");
                }
                if (submissionSource == "ai_one_click" && videoPath.Length == 0)
                    return Result(false, "未能生成缺陷录屏，请确认该日志记录包含录屏后重试", sessionPath);
                string fileName = "phone_log_" + sessionStart.ToString("yyyyMMdd_HHmmss") + "_all.log";
                Directory.CreateDirectory(outputDirectory);
                string filteredLog = Path.Combine(outputDirectory, fileName);
                List<string> metadata = new List<string>
                {
                    "Iris captured log submission",
                    "Submission ID: " + submissionId,
                    "Submission source: " + submissionSource,
                    "Device: " + sourceDeviceName,
                    "Session started: " + sessionStart.ToString("yyyy-MM-dd HH:mm:ss.fff"),
                    "Defect position: +" + defectSecond.ToString("0.0", CultureInfo.InvariantCulture) +
                        "s (" + defectTime.ToString("yyyy-MM-dd HH:mm:ss.f") + ")"
                };
                if (sessionIsIos)
                {
                    string targetBundleId;
                    string targetExecutable;
                    string targetAppName;
                    string targetAppVersion;
                    ResolveIosAppFromProcessMap(processMap, promptTitle,
                        out targetBundleId, out targetExecutable, out targetAppName, out targetAppVersion);
                    IosDiagnosticsBundle iosDiag = null;
                    if (iosDiagnosticsProvider != null && sessionSerial.Length > 0)
                    {
                        try
                        {
                            iosDiag = iosDiagnosticsProvider(sessionSerial, promptTitle, targetBundleId,
                                sessionStart, sessionEnd);
                        }
                        catch (Exception ex) { NativeLog.Write("ios diagnostics provider failed: " + ex.Message); }
                    }
                    string sessionOs = Metadata(sessionMetadata, "OSVersion");
                    string effectiveOsVersion = !String.IsNullOrWhiteSpace(osVersion) ? osVersion : sessionOs;
                    metadata.Add("iOS AI log structuring: 4 sections (profile, action timeline, deduplicated errors/crashes, focused window)");
                    metadata.Add("Sensitive request values are redacted; the original local log is unchanged");
                    IosLogProcessor.BuildIosAiAnalysisLogWithProcessMap(
                        sourceLog,
                        filteredLog,
                        metadata,
                        sourceDeviceName,
                        effectiveOsVersion,
                        targetBundleId,
                        targetAppName,
                        targetExecutable,
                        targetAppVersion.Length > 0 ? targetAppVersion : testVersion,
                        sessionStart,
                        sessionEnd,
                        defectTime,
                        videoRadius,
                        iosDiag,
                        processMap);
                    NativeLog.Write("ios structured AI log built id=" + submissionId +
                        " app=" + (targetBundleId.Length > 0 ? targetBundleId : (iosDiag == null ? "" : iosDiag.TargetBundleId)) +
                        " sandbox=" + (iosDiag == null ? 0 : iosDiag.SandboxLogs.Count) +
                        " crashes=" + (iosDiag == null ? 0 : iosDiag.CrashDigests.Count) +
                        " bytes=" + new FileInfo(filteredLog).Length);
                }
                else
                {
                    metadata.Add("Analysis compaction: HTTP headers and Fragment visibility events are grouped; HTTP bodies are summarized; Bluetooth payloads keep the first 16 and last 8 bytes");
                    metadata.Add("Log excerpt: " + SubmissionLogWindowSeconds +
                        " seconds before and " + SubmissionLogAfterSeconds +
                        " seconds after the defect position; at most " + SubmissionLogMaximumLines +
                        " source lines");
                    metadata.Add("Sensitive request values are redacted; the original local log is unchanged");
                    FilterApplicationLog(sourceLog, processMap, filteredLog, "", "全部应用", metadata, true,
                        defectTime.AddSeconds(-SubmissionLogWindowSeconds),
                        defectTime.AddSeconds(SubmissionLogAfterSeconds),
                        SubmissionLogMaximumLines);
                }
                FileInfo logInfo = new FileInfo(filteredLog);
                if (logInfo.Length > MaxSubmissionBytes)
                    return Result(false, "筛选后的日志超过 10 MiB，请缩短监听时间后重试", filteredLog);

                List<SubmissionAttachment> attachments = new List<SubmissionAttachment>
                {
                    new SubmissionAttachment
                    {
                        Path = filteredLog,
                        FileName = fileName,
                        Category = "log",
                        Role = "source_log",
                        ContentType = "text/plain"
                    }
                };
                if (defaultScreenshotPath.Length > 0)
                {
                    attachments.Add(new SubmissionAttachment
                    {
                        Path = defaultScreenshotPath,
                        FileName = Path.GetFileName(defaultScreenshotPath),
                        Category = "screenshot",
                        Role = "defect_screenshot",
                        ContentType = String.Equals(Path.GetExtension(defaultScreenshotPath), ".png",
                            StringComparison.OrdinalIgnoreCase) ? "image/png" : "image/jpeg"
                    });
                }
                if (referenceScreenshotPath.Length > 0)
                {
                    attachments.Add(new SubmissionAttachment
                    {
                        Path = referenceScreenshotPath,
                        FileName = Path.GetFileName(referenceScreenshotPath),
                        Category = "screenshot",
                        Role = "reference_image",
                        ContentType = "image/jpeg"
                    });
                }
                if (videoPath.Length > 0)
                    attachments.Add(new SubmissionAttachment
                    {
                        Path = videoPath,
                        FileName = Path.GetFileName(videoPath),
                        Category = "screen_recording",
                        Role = "defect_recording",
                        ContentType = "video/mp4"
                    });
                attachments.AddRange(supplementalAttachments);
                string attachmentError = ValidateSubmissionAttachments(attachments);
                if (attachmentError.Length > 0) return Result(false, attachmentError, sessionPath);

                NativeLog.Write("submitting attachments id=" + submissionId + " source=" + submissionSource +
                    " files=" + String.Join(",", attachments.Select(item => item.Category + ":" + item.Role + ":" +
                        item.FileName + ":" + new FileInfo(item.Path).Length.ToString(CultureInfo.InvariantCulture))));
                Dictionary<string, object> result = PostSubmission(attachments, submissionId,
                    submissionSource, previousSubmissionId, zentaoToken, prompt, echo, promptTitle,
                    testVersion, osVersion, submitter, submitterStatsEndpoints, sessionIsIos ? "ios" : "android");
                if (!JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
                {
                    NativeLog.Write("submission rejected id=" + submissionId + " message=" +
                        JsonUtil.StringValue(result.ContainsKey("message") ? result["message"] : null, ""));
                    return result;
                }
                if (clearPending) lock (gate)
                {
                    pendingSessions.Remove(requestedSessionId);
                }
                NativeLog.Write("captured log submitted id=" + submissionId);
                result["path"] = sessionPath;
                result["session_path"] = sessionPath;
                result["log_path"] = filteredLog;
                result["submission_id"] = submissionId;
                result["submission_source"] = submissionSource;
                result["screenshot_path"] = screenshotPath;
                result["screenshot_available"] = screenshotPath.Length > 0;
                result["reference_screenshot_path"] = referenceScreenshotPath;
                result["video_path"] = videoPath;
                result["video_available"] = videoPath.Length > 0;
                result["attachment_count"] = attachments.Count;
                result["supplemental_image_count"] = attachments.Count(item =>
                    item.Role == "expected_screenshot" || item.Role == "reference_image");
                return result;
            }
            catch (Exception exception) { return Result(false, "提交日志分析失败：" + exception.Message); }
        }

        private CapturedLogRecord FindLogRecord(string targetSerial, string recordId, string activeLogPath)
        {
            recordId = (recordId ?? "").Trim();
            if (!Regex.IsMatch(recordId, @"^(?:monitor|log)-[0-9a-f]{24}$")) return null;
            return DiscoverLogRecords((targetSerial ?? "").Trim(), activeLogPath)
                .FirstOrDefault(item => String.Equals(item.Id, recordId, StringComparison.Ordinal));
        }

        private List<CapturedLogRecord> DiscoverLogRecords(string targetSerial, string activeLogPath)
        {
            List<CapturedLogRecord> records = new List<CapturedLogRecord>();
            if (targetSerial.Length == 0) return records;
            string activeSession;
            HashSet<string> frozenSessions;
            lock (gate)
            {
                activeSession = active ? sessionDirectory : "";
                frozenSessions = new HashSet<string>(pendingSessions.Values.Select(item => item.Directory), StringComparer.OrdinalIgnoreCase);
            }

            if (Directory.Exists(outputRoot))
            {
                foreach (string path in Directory.GetFiles(outputRoot, "android_log_*.txt", SearchOption.TopDirectoryOnly))
                {
                    Dictionary<string, string> metadata = ReadLogMetadata(path);
                    string recordSerial = Metadata(metadata, "Device");
                    if (!String.Equals(recordSerial, targetSerial, StringComparison.OrdinalIgnoreCase)) continue;
                    FileInfo file = new FileInfo(path);
                    DateTime started = MetadataDate(metadata, "Started", file.CreationTime);
                    DateTime ended = file.LastWriteTime > started ? file.LastWriteTime : started;
                    records.Add(new CapturedLogRecord
                    {
                        Id = LogRecordId("log", path),
                        Kind = "log",
                        DeviceSerial = recordSerial,
                        DeviceName = recordSerial,
                        Application = Metadata(metadata, "Application", "all"),
                        LogPath = file.FullName,
                        SessionPath = file.DirectoryName ?? outputRoot,
                        SessionId = Path.GetFileNameWithoutExtension(file.Name),
                        StartedAt = started,
                        EndedAt = ended,
                        Size = file.Exists ? file.Length : 0,
                        Active = PathEquals(file.FullName, activeLogPath)
                    });
                }
            }

            if (!Directory.Exists(monitorRoot)) return records;
            foreach (string infoPath in Directory.GetFiles(monitorRoot, "session.txt", SearchOption.AllDirectories))
            {
                Dictionary<string, string> metadata = ReadLogMetadata(infoPath);
                string recordSerial = Metadata(metadata, "Serial");
                if (!String.Equals(recordSerial, targetSerial, StringComparison.OrdinalIgnoreCase)) continue;
                string sessionPath = Path.GetDirectoryName(infoPath) ?? "";
                if (!IsConfirmedBugSession(sessionPath)) continue;
                string logPath = Path.Combine(sessionPath, "logs", "all.log");
                if (!File.Exists(logPath)) continue;
                DateTime started = MetadataDate(metadata, "Started", new FileInfo(infoPath).CreationTime);
                List<VideoSegment> videos = HistoricalVideos(sessionPath, started);
                FileInfo log = new FileInfo(logPath);
                DateTime ended = log.LastWriteTime > started ? log.LastWriteTime : started;
                if (videos.Count > 0)
                {
                    DateTime videoEnd = videos.Max(item => item.EndedAt);
                    if (videoEnd > ended) ended = videoEnd;
                }
                records.Add(new CapturedLogRecord
                {
                    Id = LogRecordId("monitor", sessionPath),
                    Kind = "monitor",
                    DeviceSerial = recordSerial,
                    DeviceName = Metadata(metadata, "Device", recordSerial),
                    Application = "all",
                    LogPath = log.FullName,
                    SessionPath = sessionPath,
                    SessionId = new DirectoryInfo(sessionPath).Name,
                    StartedAt = started,
                    EndedAt = ended,
                    Size = log.Length,
                    Active = PathEquals(sessionPath, activeSession) || frozenSessions.Contains(sessionPath),
                    Videos = videos
                });
            }
            return records;
        }

        private List<VideoSegment> HistoricalVideos(string sessionPath, DateTime sessionStart)
        {
            string videosPath = Path.Combine(sessionPath, "videos");
            if (!Directory.Exists(videosPath)) return new List<VideoSegment>();
            List<VideoSegment> result = new List<VideoSegment>();
            foreach (string path in Directory.GetFiles(videosPath, "*.mp4", SearchOption.TopDirectoryOnly))
            {
                if (!IsUsableVideo(path)) continue;
                FileInfo file = new FileInfo(path);
                Match timestamp = Regex.Match(file.Name, @"_(?<time>\d{8}_\d{6})\.mp4$", RegexOptions.IgnoreCase);
                DateTime started;
                if (!timestamp.Success || !DateTime.TryParseExact(timestamp.Groups["time"].Value, "yyyyMMdd_HHmmss",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out started)) started = file.CreationTime;
                if (started < sessionStart) started = sessionStart;
                DateTime ended = file.LastWriteTime > started ? file.LastWriteTime : started.AddSeconds(1);
                VideoSegment segment = new VideoSegment
                {
                    Path = file.FullName,
                    StartedAt = started,
                    EndedAt = ended
                };
                segment.MediaDurationSeconds = ResolveMediaDurationSeconds(segment);
                result.Add(segment);
            }
            return result.OrderBy(item => item.StartedAt).ToList();
        }

        private Dictionary<string, object> LogRecordResult(CapturedLogRecord record)
        {
            return new Dictionary<string, object>
            {
                { "id", record.Id }, { "kind", record.Kind },
                { "device", record.DeviceSerial }, { "device_name", record.DeviceName },
                { "application", record.Application }, { "path", record.LogPath },
                { "session_path", record.SessionPath },
                { "started_at", record.StartedAt.ToString("yyyy-MM-dd HH:mm:ss") },
                { "ended_at", record.EndedAt.ToString("yyyy-MM-dd HH:mm:ss") },
                { "duration_seconds", PreciseDuration(record.EndedAt - record.StartedAt) },
                { "size_bytes", record.Size }, { "has_video", record.Videos.Count > 0 },
                { "active", record.Active }
            };
        }

        private string LogRecordId(string kind, string path)
        {
            string normalized = Path.GetFullPath(path).ToLowerInvariant();
            using (SHA256 algorithm = SHA256.Create())
            {
                byte[] hash = algorithm.ComputeHash(Encoding.UTF8.GetBytes(normalized));
                return kind + "-" + String.Concat(hash.Take(12).Select(item => item.ToString("x2")).ToArray());
            }
        }

        private static Dictionary<string, string> ReadLogMetadata(string path)
        {
            Dictionary<string, string> result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                foreach (string line in File.ReadLines(path).Take(20))
                {
                    string value = (line ?? "").Trim();
                    if (value.StartsWith("#", StringComparison.Ordinal)) value = value.Substring(1).Trim();
                    int separator = value.IndexOf(':');
                    if (separator <= 0) continue;
                    string key = value.Substring(0, separator).Trim();
                    if (!result.ContainsKey(key)) result[key] = value.Substring(separator + 1).Trim();
                }
            }
            catch { }
            return result;
        }

        private static string Metadata(Dictionary<string, string> metadata, string key, string fallback = "")
        {
            string value;
            return metadata != null && metadata.TryGetValue(key, out value) && !String.IsNullOrWhiteSpace(value)
                ? value.Trim() : fallback;
        }

        private static DateTime MetadataDate(Dictionary<string, string> metadata, string key, DateTime fallback)
        {
            DateTime value;
            return DateTime.TryParse(Metadata(metadata, key), CultureInfo.InvariantCulture,
                DateTimeStyles.AllowWhiteSpaces, out value) ? value : fallback;
        }

        private static bool PathEquals(string left, string right)
        {
            if (String.IsNullOrWhiteSpace(left) || String.IsNullOrWhiteSpace(right)) return false;
            try { return String.Equals(Path.GetFullPath(left).TrimEnd(Path.DirectorySeparatorChar),
                Path.GetFullPath(right).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        private bool IsWithinOutputRoot(string path)
        {
            if (String.IsNullOrWhiteSpace(path)) return false;
            string root = Path.GetFullPath(outputRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string target = Path.GetFullPath(path);
            return target.StartsWith(root, StringComparison.OrdinalIgnoreCase);
        }

        private bool IsConfirmedBugSession(string path)
        {
            if (!IsWithinMonitorRoot(path)) return false;
            try
            {
                if (File.Exists(Path.Combine(path, ConfirmedBugMarkerFileName))) return true;
                if (Directory.Exists(Path.Combine(path, "submissions"))) return true;
                string logs = Path.Combine(path, "logs");
                return Directory.Exists(logs) &&
                    Directory.GetFiles(logs, "phone_log_*_all.log", SearchOption.TopDirectoryOnly).Length > 0;
            }
            catch { return true; }
        }

        private void MarkBugConfirmed(string path)
        {
            if (!IsWithinMonitorRoot(path))
                throw new InvalidOperationException("监听目录范围无效");
            if (!Directory.Exists(path))
                throw new InvalidOperationException("监听目录不存在或已被删除");
            File.WriteAllText(Path.Combine(path, ConfirmedBugMarkerFileName),
                "Confirmed: " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + Environment.NewLine,
                new UTF8Encoding(false));
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref disposed, 1) != 0) return;
            Shutdown();
        }

        internal void RequestShutdown()
        {
            lock (gate)
            {
                if (active)
                {
                    active = false;
                    stoppedAt = DateTime.Now;
                    generation++;
                }
                stopEvent.Set();
            }
        }

        private void Shutdown()
        {
            Process currentLog;
            Process currentVideo;
            IntPtr currentVideoWindow;
            Thread recorder;
            Thread mapper;
            Thread iosReader;
            string abandonedSession;
            lock (gate) abandonedSession = active ? sessionDirectory : "";
            RequestShutdown();
            lock (gate)
            {
                currentLog = logProcess;
                currentVideo = videoProcess;
                currentVideoWindow = videoWindowHandle;
                recorder = recordingThread;
                mapper = processMapThread;
                iosReader = iosLogThread;
            }

            try { if (currentLog != null && !HasExited(currentLog)) currentLog.Kill(); } catch { }
            CloseRecorderForShutdown(currentVideo, currentVideoWindow);
            bool recorderStopped = recorder == null;
            bool mapperStopped = mapper == null;
            bool iosStopped = iosReader == null;
            try
            {
                if (!recorderStopped && recorder != Thread.CurrentThread) recorderStopped = recorder.Join(1200);
            }
            catch { }
            try
            {
                if (!mapperStopped && mapper != Thread.CurrentThread) mapperStopped = mapper.Join(150);
            }
            catch { }
            try
            {
                if (!iosStopped && iosReader != Thread.CurrentThread) iosStopped = iosReader.Join(1200);
            }
            catch { }
            StopExternalVideoRing();
            CleanupLogProcess();
            try { ConsolidateMonitorLog(); } catch { }
            lock (gate) ClearCurrentSession();
            if (abandonedSession.Length > 0 && !IsConfirmedBugSession(abandonedSession))
                TryDeleteDirectory(abandonedSession);
            if (recorderStopped && mapperStopped && iosStopped)
            {
                try { stopEvent.Dispose(); } catch { }
            }
        }

        private void StartLogProcess(string adb)
        {
            StreamWriter writer = OpenMonitorLogWriter(rawLogPath, false, startedAt);
            Process process = CreateProcess(adb,
                DeviceArgs(serial, LogcatTimeFilter.BuildCommand(startedAt, "")), true);
            process.EnableRaisingEvents = true;
            process.Exited += delegate { NotifyStateChanged(); };
            process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (!LogcatTimeFilter.IsAtOrAfter(args.Data, startedAt)) return;
                WriteMonitorLogLine(process, args.Data);
            };
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data == null) return;
                WriteMonitorLogLine(process, "[adb] " + args.Data);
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

        private StreamWriter OpenMonitorLogWriter(string targetPath, bool append, DateTime boundary)
        {
            StreamWriter writer = new StreamWriter(targetPath, append, new UTF8Encoding(false));
            writer.AutoFlush = true;
            if (!append || new FileInfo(targetPath).Length == 0)
            {
                writer.WriteLine("# Iris phone monitor log");
                writer.WriteLine("# Device: " + serial);
                writer.WriteLine("# Started: " + boundary.ToString("yyyy-MM-dd HH:mm:ss.fff"));
                writer.WriteLine();
            }
            return writer;
        }

        private void WriteMonitorLogLine(Process process, string line)
        {
            if (line == null) return;
            lock (gate)
            {
                if (logProcess != process || logWriter == null) return;
                try
                {
                    if (logWriter.BaseStream.Length >= MonitorLogChunkBytes) RotateMonitorLogLocked();
                    logWriter.WriteLine(line);
                    if (logError.Length > 0)
                    {
                        logError = "";
                        NotifyStateChanged();
                    }
                }
                catch (Exception exception)
                {
                    if (logError != exception.Message)
                    {
                        logError = exception.Message;
                        NotifyStateChanged();
                    }
                    NativeLog.Write("phone monitor log write failed: " + exception.Message);
                }
            }
        }

        private void RotateMonitorLogLocked()
        {
            StreamWriter current = logWriter;
            logWriter = null;
            try { if (current != null) current.Dispose(); } catch { }
            TryDeleteFile(previousLogPath);
            if (File.Exists(rawLogPath)) File.Move(rawLogPath, previousLogPath);
            logWriter = OpenMonitorLogWriter(rawLogPath, false, DateTime.Now);
        }

        private void ConsolidateMonitorLog()
        {
            if (String.IsNullOrWhiteSpace(rawLogPath) || !File.Exists(previousLogPath)) return;
            string combinedPath = rawLogPath + ".combined";
            try
            {
                using (FileStream output = new FileStream(combinedPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    using (FileStream previous = new FileStream(previousLogPath, FileMode.Open, FileAccess.Read, FileShare.Read))
                        previous.CopyTo(output);
                    using (FileStream current = new FileStream(rawLogPath, FileMode.Open, FileAccess.Read, FileShare.Read))
                        current.CopyTo(output);
                }
                if (new FileInfo(combinedPath).Length > MaxMonitorLogBytes)
                    TrimLogFileToMaximum(combinedPath, MaxMonitorLogBytes);
                TryDeleteFile(rawLogPath);
                File.Move(combinedPath, rawLogPath);
                TryDeleteFile(previousLogPath);
            }
            catch (Exception exception)
            {
                NativeLog.Write("phone monitor log consolidation failed: " + exception.Message);
                TryDeleteFile(combinedPath);
            }
        }

        private static void TrimLogFileToMaximum(string path, long maximumBytes)
        {
            string trimmedPath = path + ".trimmed";
            try
            {
                using (FileStream source = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    if (source.Length <= maximumBytes) return;
                    source.Seek(source.Length - maximumBytes, SeekOrigin.Begin);
                    while (source.Position < source.Length)
                    {
                        int value = source.ReadByte();
                        if (value == '\n') break;
                    }
                    using (FileStream target = new FileStream(trimmedPath, FileMode.Create, FileAccess.Write, FileShare.None))
                        source.CopyTo(target);
                }
                TryDeleteFile(path);
                File.Move(trimmedPath, path);
            }
            finally { TryDeleteFile(trimmedPath); }
        }

        private void RecordingLoop(int currentGeneration)
        {
            int sequence = 0;
            bool recordingReadyNotified = false;
            while (true)
            {
                string currentSerial;
                string currentDeviceName;
                long currentConnectionRevision;
                string path;
                DateTime segmentStart;
                lock (gate)
                {
                    if (!active || currentGeneration != generation) return;
                    currentSerial = serial;
                    currentDeviceName = deviceName;
                    currentConnectionRevision = deviceConnectionRevision;
                    segmentStart = DateTime.Now;
                    sequence++;
                    path = Path.Combine(videosDirectory,
                        "segment_" + sequence.ToString("000") + "_" + segmentStart.ToString("yyyyMMdd_HHmmss") + ".mp4");
                }

                Process process = null;
                StringBuilder diagnostics = new StringBuilder();
                VideoSegment segment = new VideoSegment { Path = path, StartedAt = segmentStart, EndedAt = segmentStart };
                bool segmentCompleted = false;
                List<string> expiredSegments = new List<string>();
                try
                {
                    process = CreateProcess(scrcpyProvider(), ScrcpyRecordingArgs(currentSerial, path), true);
                    process.EnableRaisingEvents = true;
                    process.Exited += delegate { NotifyStateChanged(); };
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data != null) lock (diagnostics) diagnostics.AppendLine(args.Data);
                    };
                    ScrcpyProcessStarter.Start(process, currentSerial, trackChildProcess);
                    IntPtr recorderWindow = WaitForMainWindow(process, 3000);
                    if (recorderWindow != IntPtr.Zero)
                        NativeMethods.ShowWindow(recorderWindow, NativeMethods.SW_HIDE);
                    bool cancelledBeforeWindow;
                    lock (gate)
                    {
                        cancelledBeforeWindow = !active || currentGeneration != generation;
                        if (!cancelledBeforeWindow)
                        {
                            videoProcess = process;
                            videoWindowHandle = recorderWindow;
                            videoError = "";
                        }
                    }
                    if (cancelledBeforeWindow)
                    {
                        CloseRecorderForShutdown(process, recorderWindow);
                        return;
                    }
                    bool cancelledAfterWindow;
                    lock (gate)
                    {
                        cancelledAfterWindow = !active || currentGeneration != generation;
                        if (!cancelledAfterWindow)
                        {
                            segments.RemoveAll(item => !IsUsableVideo(item.Path));
                            while (segments.Count >= MaxRecordingSegments)
                            {
                                VideoSegment expired = segments.OrderBy(item => item.StartedAt).First();
                                segments.Remove(expired);
                                expiredSegments.Add(expired.Path);
                            }
                            segments.Add(segment);
                        }
                    }
                    if (cancelledAfterWindow)
                    {
                        CloseRecorderForShutdown(process, recorderWindow);
                        return;
                    }
                    NotifyStateChanged();
                    if (!HasExited(process) && !recordingReadyNotified)
                    {
                        recordingReadyNotified = true;
                        Action<string, string, long> handler = RecordingStarted;
                        if (handler != null) handler(currentSerial, currentDeviceName, currentConnectionRevision);
                    }
                    foreach (string expiredPath in expiredSegments) TryDeleteFile(expiredPath);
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
                    if (segmentCompleted) segment.MediaDurationSeconds = ResolveMediaDurationSeconds(segment);
                    if (!segmentCompleted) TryDeleteFile(path);
                    lock (gate)
                    {
                        if (active && currentGeneration == generation && !segmentCompleted)
                        {
                            videoError = Diagnostics(diagnostics);
                            if (videoError.Length == 0) videoError = "录屏进程已退出，尚未生成可用片段";
                        }
                    }
                }
                catch (Exception exception)
                {
                    segment.EndedAt = DateTime.Now;
                    lock (gate)
                    {
                        if (currentGeneration == generation)
                        {
                            videoError = Diagnostics(diagnostics);
                            if (videoError.Length == 0) videoError = exception.Message;
                        }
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
                    NotifyStateChanged();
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

        private string SaveAnnotatedDefectScreenshot(string imageData, string sessionPath,
            DateTime defectTime, string submissionId)
        {
            imageData = (imageData ?? "").Trim();
            if (imageData.Length == 0) return "";
            const string prefix = "data:image/png;base64,";
            if (!imageData.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("标注帧格式无效");

            string output = "";
            try
            {
                byte[] bytes = Convert.FromBase64String(imageData.Substring(prefix.Length));
                if (bytes.Length == 0 || bytes.LongLength > MaxAttachmentBytes)
                    throw new InvalidOperationException("标注帧大小无效");
                string root = outputRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) +
                    Path.DirectorySeparatorChar;
                string trustedSession = Path.GetFullPath(sessionPath).TrimEnd(
                    Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
                if (!trustedSession.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("监听会话目录范围无效");
                string screenshotDirectory = Path.Combine(sessionPath, "screenshots");
                Directory.CreateDirectory(screenshotDirectory);
                output = Path.Combine(screenshotDirectory, "defect_" +
                    defectTime.ToString("yyyyMMdd_HHmmss_fff") + "_" + SafePart(submissionId) + "_annotated.png");
                TryDeleteFile(output);
                File.WriteAllBytes(output, bytes);
                using (Image image = Image.FromFile(output))
                {
                    if (image.Width < 1 || image.Height < 1 || image.Width > 8192 || image.Height > 8192)
                        throw new InvalidOperationException("标注帧分辨率无效");
                }
                NativeLog.Write("using annotated defect screenshot " + Path.GetFileName(output));
                return output;
            }
            catch
            {
                if (output.Length > 0) TryDeleteFile(output);
                throw;
            }
        }

        private string SaveDefectScreenshot(IEnumerable<VideoSegment> sourceSegments, string sessionPath,
            DateTime defectTime, string submissionId)
        {
            VideoSegment segment = SelectScreenshotSegment(sourceSegments, defectTime);
            if (segment == null)
            {
                NativeLog.Write("defect screenshot unavailable: no usable video segment at " +
                    defectTime.ToString("yyyy-MM-dd HH:mm:ss.fff"));
                return "";
            }

            try
            {
                string root = outputRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) +
                    Path.DirectorySeparatorChar;
                string trustedSession = Path.GetFullPath(sessionPath).TrimEnd(
                    Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
                if (!trustedSession.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("监听会话目录范围无效");

                double segmentDuration = Math.Max(.001, (EffectiveEnd(segment) - segment.StartedAt).TotalSeconds);
                double offset = Math.Max(0, Math.Min(segmentDuration - .001,
                    (defectTime - segment.StartedAt).TotalSeconds));
                string screenshotDirectory = Path.Combine(sessionPath, "screenshots");
                Directory.CreateDirectory(screenshotDirectory);
                string baseName = "defect_" + defectTime.ToString("yyyyMMdd_HHmmss_fff") + "_" +
                    SafePart(submissionId);
                string output = Path.Combine(screenshotDirectory, baseName + ".jpg");
                TryDeleteFile(output);
                if (TryWindowsMediaFrameWithFallback(segment.Path, output, offset)) return output;

                output = Path.Combine(screenshotDirectory, baseName + ".png");
                TryDeleteFile(output);
                foreach (double candidate in ScreenshotFrameOffsets(offset))
                    if (TryFfmpegFrame(segment.Path, output, candidate)) return output;
                TryDeleteFile(output);
            }
            catch (Exception exception)
            {
                NativeLog.Write("defect screenshot failed: " + exception.Message);
            }
            return "";
        }

        private static string WriteReferenceScreenshot(string sourcePath, string destination)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
                TryDeleteFile(destination);
                int sourceWidth;
                int sourceHeight;
                int width;
                int height;
                long byteLength;
                using (Image source = Image.FromFile(sourcePath))
                {
                    sourceWidth = source.Width;
                    sourceHeight = source.Height;
                    int maxEdge = Math.Max(sourceWidth, sourceHeight);
                    double scale = maxEdge > ReferenceScreenshotMaxLongEdge
                        ? (double)ReferenceScreenshotMaxLongEdge / maxEdge
                        : 1.0;
                    width = Math.Max(1, (int)Math.Round(sourceWidth * scale));
                    height = Math.Max(1, (int)Math.Round(sourceHeight * scale));
                    using (Bitmap output = new Bitmap(width, height, PixelFormat.Format24bppRgb))
                    {
                        output.SetResolution(96, 96);
                        using (Graphics graphics = Graphics.FromImage(output))
                        {
                            graphics.Clear(Color.White);
                            graphics.CompositingMode = CompositingMode.SourceOver;
                            graphics.CompositingQuality = CompositingQuality.HighQuality;
                            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            graphics.SmoothingMode = SmoothingMode.HighQuality;
                            graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                            graphics.DrawImage(source, new Rectangle(0, 0, width, height),
                                0, 0, sourceWidth, sourceHeight, GraphicsUnit.Pixel);
                        }

                        ImageCodecInfo jpeg = ImageCodecInfo.GetImageEncoders()
                            .FirstOrDefault(item => item.MimeType == "image/jpeg");
                        if (jpeg == null)
                        {
                            output.Save(destination, ImageFormat.Jpeg);
                            byteLength = new FileInfo(destination).Length;
                        }
                        else
                        {
                            using (EncoderParameters parameters = new EncoderParameters(1))
                            {
                                parameters.Param[0] = new EncoderParameter(
                                    System.Drawing.Imaging.Encoder.Quality, 90L);
                                output.Save(destination, jpeg, parameters);
                            }
                            byteLength = new FileInfo(destination).Length;
                            if (byteLength > MaxReferenceScreenshotBytes)
                            {
                                using (EncoderParameters parameters = new EncoderParameters(1))
                                {
                                    parameters.Param[0] = new EncoderParameter(
                                        System.Drawing.Imaging.Encoder.Quality, 82L);
                                    output.Save(destination, jpeg, parameters);
                                }
                                byteLength = new FileInfo(destination).Length;
                            }
                        }
                    }
                }
                using (Image check = Image.FromFile(destination))
                {
                    if (check.Width != width || check.Height != height ||
                        check.Width <= 0 || check.Height <= 0 ||
                        Math.Max(check.Width, check.Height) > ReferenceScreenshotMaxLongEdge)
                        throw new InvalidOperationException("参考截图尺寸不正确");
                }
                NativeLog.Write("reference screenshot written " + sourceWidth + "x" + sourceHeight +
                    " -> " + width + "x" + height + " bytes=" + byteLength);
                return destination;
            }
            catch (Exception exception)
            {
                NativeLog.Write("reference screenshot failed: " + exception.Message);
                TryDeleteFile(destination);
                return "";
            }
        }

        private static bool TryWindowsMediaFrameWithFallback(string sourcePath, string destination,
            double offset)
        {
            foreach (double candidate in ScreenshotFrameOffsets(offset))
                if (TryWindowsMediaFrame(sourcePath, destination, candidate)) return true;
            return false;
        }

        private static double[] ScreenshotFrameOffsets(double offset)
        {
            return new[]
            {
                offset,
                Math.Max(0, offset - .25),
                Math.Max(0, offset - 1),
                Math.Max(0, offset - 2),
                Math.Max(0, offset - 5),
                Math.Min(Math.Max(0, offset), 1),
                0
            }
            .Select(value => Math.Round(value, 3, MidpointRounding.AwayFromZero))
            .Distinct()
            .ToArray();
        }

        private static VideoSegment SelectScreenshotSegment(IEnumerable<VideoSegment> sourceSegments,
            DateTime defectTime)
        {
            List<VideoSegment> usable = (sourceSegments ?? Enumerable.Empty<VideoSegment>())
                .Where(item => item != null && IsUsableVideo(item.Path))
                .ToList();
            VideoSegment covering = usable
                .Where(item => item.StartedAt <= defectTime && EffectiveEnd(item) >= defectTime)
                .OrderByDescending(item => item.StartedAt)
                .FirstOrDefault();
            if (covering != null) return covering;
            return usable
                .OrderBy(item => defectTime < item.StartedAt
                    ? (item.StartedAt - defectTime).TotalSeconds
                    : (defectTime - EffectiveEnd(item)).TotalSeconds)
                .ThenByDescending(item => item.StartedAt)
                .FirstOrDefault();
        }

        private static bool TryWindowsMediaFrame(string sourcePath, string destination, double offset)
        {
            try
            {
                var sourceOperation = StorageFile.GetFileFromPathAsync(sourcePath);
                WaitForWinRt(delegate { return sourceOperation.Status; }, 30000);
                StorageFile source = sourceOperation.GetResults();
                var clipOperation = MediaClip.CreateFromFileAsync(source);
                WaitForWinRt(delegate { return clipOperation.Status; }, 30000);
                MediaClip clip = clipOperation.GetResults();
                TimeSpan position = TimeSpan.FromSeconds(Math.Max(0,
                    Math.Min(Math.Max(0, clip.OriginalDuration.TotalSeconds - .001), offset)));
                MediaComposition composition = new MediaComposition();
                composition.Clips.Add(clip);
                var thumbnailOperation = composition.GetThumbnailAsync(position, 0, 0,
                    VideoFramePrecision.NearestFrame);
                WaitForWinRt(delegate { return thumbnailOperation.Status; }, 30000);
                var thumbnail = thumbnailOperation.GetResults();

                var folderOperation = StorageFolder.GetFolderFromPathAsync(Path.GetDirectoryName(destination));
                WaitForWinRt(delegate { return folderOperation.Status; }, 30000);
                StorageFolder folder = folderOperation.GetResults();
                var outputOperation = folder.CreateFileAsync(Path.GetFileName(destination),
                    CreationCollisionOption.ReplaceExisting);
                WaitForWinRt(delegate { return outputOperation.Status; }, 30000);
                StorageFile output = outputOperation.GetResults();
                var openOperation = output.OpenAsync(FileAccessMode.ReadWrite);
                WaitForWinRt(delegate { return openOperation.Status; }, 30000);
                IRandomAccessStream target = openOperation.GetResults();
                var copyOperation = RandomAccessStream.CopyAsync(thumbnail, target);
                WaitForWinRt(delegate { return copyOperation.Status; }, 30000);
                copyOperation.GetResults();
                var flushOperation = target.FlushAsync();
                WaitForWinRt(delegate { return flushOperation.Status; }, 30000);
                flushOperation.GetResults();
                target.Dispose();
                thumbnail.Dispose();
                if (File.Exists(destination) && new FileInfo(destination).Length > 128) return true;
            }
            catch (Exception exception)
            {
                NativeLog.Write("Windows media frame exception: " + exception.Message);
            }
            TryDeleteFile(destination);
            return false;
        }

        private bool TryFfmpegFrame(string sourcePath, string destination, double offset)
        {
            string ffmpeg = FindFfmpeg();
            if (ffmpeg.Length == 0) return false;
            CommandResult frame = Run(ffmpeg,
                // 将 -ss 放在 -i 之前执行输入端关键帧预定位，避免稀疏录屏每次抽取缺陷帧都从零秒重解码整段视频。
                "-hide_banner -loglevel error -y -ss " + Number(offset) + " -i " + Quote(sourcePath) +
                " -map 0:v:0 -frames:v 1 " + Quote(destination), 60000);
            if (frame.ExitCode == 0 && File.Exists(destination) && new FileInfo(destination).Length > 128)
                return true;
            NativeLog.Write("ffmpeg frame failed: " + (frame.Error ?? ""));
            TryDeleteFile(destination);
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
            string packageName, string applicationName, IEnumerable<string> metadata, bool includeAll = false,
            DateTime? windowStart = null, DateTime? windowEnd = null, int maximumSourceLines = 0)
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
                foreach (string line in metadata ?? Enumerable.Empty<string>()) writer.WriteLine("# " + line);
                writer.WriteLine();
                writer.WriteLine("# Application: " + applicationName + " (" + packageName + ")");
                writer.WriteLine("# Observed PIDs: " + (pids.Count > 0 ? String.Join(", ", pids.ToArray()) : "none"));
                writer.WriteLine();
                if (!File.Exists(source))
                {
                    writer.WriteLine("# Raw log is unavailable.");
                    return;
                }
                int count = 0;
                List<HttpHeaderEntry> httpHeaders = new List<HttpHeaderEntry>();
                List<string> fragmentChanges = new List<string>();
                string httpPrefix = "";
                string fragmentPrefix = "";
                IEnumerable<string> sourceLines = File.ReadLines(source);
                if (windowStart.HasValue && windowEnd.HasValue && maximumSourceLines > 0)
                    sourceLines = SelectSubmissionLogWindow(sourceLines, windowStart.Value, windowEnd.Value,
                        maximumSourceLines);
                foreach (string line in sourceLines)
                {
                    Match match = Regex.Match(line, @"^\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3}\s+(\d+)\s+\d+");
                    if (includeAll || (match.Success && pids.Contains(match.Groups[1].Value)) ||
                        line.IndexOf(packageName, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        string prefix;
                        string name;
                        string value;
                        if (TryParseHttpHeader(line, out prefix, out name, out value))
                        {
                            FlushFragmentChanges(writer, fragmentChanges, ref fragmentPrefix);
                            if (httpHeaders.Count == 0) httpPrefix = prefix;
                            httpHeaders.Add(new HttpHeaderEntry { Name = name, Value = value, Original = line });
                            count++;
                            continue;
                        }
                        string change;
                        if (TryParseFragmentVisibility(line, out prefix, out change))
                        {
                            FlushHttpHeaders(writer, httpHeaders, ref httpPrefix);
                            if (fragmentChanges.Count == 0) fragmentPrefix = prefix;
                            fragmentChanges.Add(change);
                            count++;
                            continue;
                        }
                        FlushHttpHeaders(writer, httpHeaders, ref httpPrefix);
                        FlushFragmentChanges(writer, fragmentChanges, ref fragmentPrefix);
                        writer.WriteLine(CompactAnalysisLine(line));
                        count++;
                    }
                }
                FlushHttpHeaders(writer, httpHeaders, ref httpPrefix);
                FlushFragmentChanges(writer, fragmentChanges, ref fragmentPrefix);
                if (count == 0) writer.WriteLine("# 未在监听日志中匹配到该应用的进程记录。");
            }
        }

        private static List<string> SelectSubmissionLogWindow(IEnumerable<string> source,
            DateTime windowStart, DateTime windowEnd, int maximumLines)
        {
            DateTime start = LogcatTimeFilter.Normalize(windowStart);
            DateTime end = LogcatTimeFilter.Normalize(windowEnd);
            if (end < start)
            {
                DateTime swap = start;
                start = end;
                end = swap;
            }
            maximumLines = Math.Max(1, maximumLines);
            Queue<string> selected = new Queue<string>(maximumLines);
            DateTime currentTimestamp = DateTime.MinValue;
            bool currentInWindow = false;
            foreach (string line in source ?? Enumerable.Empty<string>())
            {
                DateTime timestamp;
                if (LogcatTimeFilter.TryParse(line, end, out timestamp))
                {
                    currentTimestamp = timestamp;
                    currentInWindow = timestamp >= start && timestamp <= end;
                }
                else if (currentTimestamp == DateTime.MinValue)
                {
                    currentInWindow = false;
                }
                if (!currentInWindow) continue;
                selected.Enqueue(line);
                if (selected.Count > maximumLines) selected.Dequeue();
            }
            return selected.ToList();
        }

        private static string CompactAnalysisLine(string line)
        {
            string value = line ?? "";
            if (HttpLogPattern.IsMatch(value)) return CompactHttpLine(value);
            if (BluetoothLogPattern.IsMatch(value)) return CompactBluetoothLine(value);
            return value;
        }

        private static bool TryParseHttpHeader(string line, out string prefix, out string name, out string value)
        {
            prefix = "";
            name = "";
            value = "";
            string source = line ?? "";
            int okhttp = source.IndexOf("okhttp", StringComparison.OrdinalIgnoreCase);
            if (okhttp < 0) return false;
            int separator = source.IndexOf(": ", okhttp, StringComparison.Ordinal);
            if (separator < 0) return false;
            string payload = source.Substring(separator + 2).Trim();
            Match match = Regex.Match(payload,
                @"^(?:(?:data)?[-<>]+:?)?(?<name>[A-Za-z][A-Za-z0-9-]{1,63}):\s*(?<value>.*)$",
                RegexOptions.IgnoreCase);
            if (!match.Success) return false;
            prefix = source.Substring(0, separator + 2);
            name = match.Groups["name"].Value;
            value = RedactSensitiveValues(match.Groups["value"].Value.Trim());
            return true;
        }

        private static bool TryParseFragmentVisibility(string line, out string prefix, out string change)
        {
            Match match = Regex.Match(line ?? "",
                @"^(?<prefix>.*?)onFragmentVisible-(?<fragment>[A-Za-z0-9_.$]+)-isVisibleToUser:(?<visible>true|false)\s*$",
                RegexOptions.IgnoreCase);
            prefix = match.Success ? match.Groups["prefix"].Value : "";
            change = match.Success ? match.Groups["fragment"].Value + "=" +
                match.Groups["visible"].Value.ToLowerInvariant() : "";
            return match.Success;
        }

        private static void FlushHttpHeaders(StreamWriter writer, List<HttpHeaderEntry> headers, ref string prefix)
        {
            if (headers.Count == 0) return;
            string[] names = headers.Select(item => item.Name).Distinct(StringComparer.OrdinalIgnoreCase).Take(24).ToArray();
            string[] important = headers.Where(item => Regex.IsMatch(item.Name,
                    @"^(content-length|content-type|transfer-encoding|connection|server|date|x-request-id|request-id)$",
                    RegexOptions.IgnoreCase))
                .Take(8).Select(item => item.Name + "=" + Preview(item.Value, 80)).ToArray();
            int sensitive = headers.Count(item => Regex.IsMatch(item.Name,
                @"(authorization|cookie|token|password|secret|session)", RegexOptions.IgnoreCase));
            writer.WriteLine(prefix + "<HTTP headers count=" + headers.Count + " names=[" +
                String.Join(",", names) + "]" +
                (important.Length > 0 ? " important=[" + String.Join(",", important) + "]" : "") +
                (sensitive > 0 ? " sensitive=" + sensitive : "") +
                " sha256=" + ShortHash(String.Join("\n", headers.Select(item => item.Original).ToArray())) + ">");
            headers.Clear();
            prefix = "";
        }

        private static void FlushFragmentChanges(StreamWriter writer, List<string> changes, ref string prefix)
        {
            if (changes.Count == 0) return;
            string[] visible = changes.Take(16).ToArray();
            writer.WriteLine(prefix + "<Fragment visibility changes count=" + changes.Count + " [" +
                String.Join(",", visible) + "]" + (changes.Count > visible.Length ? " omitted=" +
                (changes.Count - visible.Length) : "") + ">");
            changes.Clear();
            prefix = "";
        }

        private static string Preview(string value, int maximum)
        {
            string normalized = Regex.Replace(value ?? "", @"\s+", " ").Trim();
            return normalized.Length <= maximum ? normalized : normalized.Substring(0, maximum) + "...";
        }

        private static string CompactHttpLine(string line)
        {
            string sanitized = RedactSensitiveValues(line);
            string summarizedJson;
            if (TrySummarizeJson(sanitized, out summarizedJson)) return summarizedJson;
            if (sanitized.Length <= HttpPreviewCharacters + 64) return sanitized;
            return sanitized.Substring(0, HttpPreviewCharacters) +
                " ... [HTTP content omitted chars=" + sanitized.Length + " sha256=" + ShortHash(sanitized) + "]";
        }

        private static bool TrySummarizeJson(string line, out string summary)
        {
            summary = "";
            int objectIndex = line.IndexOf('{');
            int arrayIndex = line.IndexOf('[');
            int start = objectIndex < 0 ? arrayIndex : (arrayIndex < 0 ? objectIndex : Math.Min(objectIndex, arrayIndex));
            if (start < 0) return false;
            char opening = line[start];
            char closing = opening == '{' ? '}' : ']';
            int end = line.LastIndexOf(closing);
            if (end <= start) return false;
            string json = line.Substring(start, end - start + 1);
            string[] keys = Regex.Matches(json, @"""(?<key>(?:\\.|[^""\\])+)""\s*:")
                .Cast<Match>().Select(match => match.Groups["key"].Value)
                .Distinct(StringComparer.OrdinalIgnoreCase).Take(32).ToArray();
            List<string> important = new List<string>();
            MatchCollection importantFields = Regex.Matches(json,
                @"(?i)""(?<key>code|status|error|errorCode|message|msg|success)""\s*:\s*(?:""(?<text>(?:\\.|[^""\\])*)""|(?<scalar>-?\d+(?:\.\d+)?|true|false|null))");
            foreach (Match field in importantFields)
            {
                string text = field.Groups["text"].Success ? field.Groups["text"].Value : field.Groups["scalar"].Value;
                text = RedactSensitiveValues(text);
                if (text.Length > 120) text = text.Substring(0, 120) + "...";
                important.Add(field.Groups["key"].Value + "=" + text);
            }
            string description = (opening == '[' ? "array " : "") + "keys=[" + String.Join(",", keys) + "]" +
                (important.Count > 0 ? " important=[" + String.Join(",", important.ToArray()) + "]" : "");
            summary = line.Substring(0, start) + "<JSON omitted chars=" + json.Length + " " + description +
                " sha256=" + ShortHash(json) + ">" + line.Substring(end + 1);
            return true;
        }

        private static string CompactBluetoothLine(string line)
        {
            bool compacted = false;
            string value = Regex.Replace(line,
                @"(?i)(?:\b[0-9a-f]{2}[\s,:-]+){24,}[0-9a-f]{2}\b",
                delegate(Match match)
                {
                    compacted = true;
                    string[] bytes = Regex.Matches(match.Value, @"(?i)\b[0-9a-f]{2}\b")
                        .Cast<Match>().Select(item => item.Value.ToUpperInvariant()).ToArray();
                    return CompactPayload(bytes, match.Value);
                });
            value = Regex.Replace(value, @"(?i)\b[0-9a-f]{64,}\b", delegate(Match match)
            {
                compacted = true;
                string[] bytes = Enumerable.Range(0, match.Value.Length / 2)
                    .Select(index => match.Value.Substring(index * 2, 2).ToUpperInvariant()).ToArray();
                return CompactPayload(bytes, match.Value);
            });
            value = Regex.Replace(value, @"\[(?:\s*\d{1,3}\s*,){24,}\s*\d{1,3}\s*\]", delegate(Match match)
            {
                compacted = true;
                string[] bytes = Regex.Matches(match.Value, @"\d{1,3}").Cast<Match>()
                    .Select(item => item.Value).ToArray();
                return CompactPayload(bytes, match.Value);
            });
            if (!compacted && value.Length > HttpPreviewCharacters + 64)
                return value.Substring(0, HttpPreviewCharacters) +
                    " ... [Bluetooth content omitted chars=" + value.Length + " sha256=" + ShortHash(value) + "]";
            return value;
        }

        private static string CompactPayload(string[] bytes, string original)
        {
            string head = String.Join(" ", bytes.Take(BluetoothHeadBytes).ToArray());
            string tail = String.Join(" ", bytes.Skip(Math.Max(BluetoothHeadBytes, bytes.Length - BluetoothTailBytes)).ToArray());
            return head + " ... " + tail + " [omitted " + bytes.Length + "B" +
                " sha256=" + ShortHash(original) + "]";
        }

        private static string RedactSensitiveValues(string value)
        {
            string redacted = Regex.Replace(value ?? "",
                @"(?i)(\b(?:authorization|cookie|set-cookie)\b\s*[:=]\s*)([^\r\n]+)", "$1<redacted>");
            return Regex.Replace(redacted,
                "(?i)([\\\"']?(?:access_?token|refresh_?token|token|password|passwd|secret|session)[\\\"']?\\s*[:=]\\s*[\\\"']?)([^\\\"'\\s,;}]+)",
                "$1<redacted>");
        }

        private static string ShortHash(string value)
        {
            using (SHA256 algorithm = SHA256.Create())
            {
                byte[] hash = algorithm.ComputeHash(Encoding.UTF8.GetBytes(value ?? ""));
                return String.Concat(hash.Take(6).Select(item => item.ToString("x2")).ToArray());
            }
        }

        private static string AddSupplementalImages(List<SubmissionAttachment> attachments,
            IEnumerable<Dictionary<string, object>> supplementalImages)
        {
            List<Dictionary<string, object>> images = (supplementalImages ??
                Enumerable.Empty<Dictionary<string, object>>()).Where(item => item != null).ToList();
            if (images.Count > 5) return "补充图片不能超过 5 张";
            HashSet<string> paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int index = 0;
            foreach (Dictionary<string, object> image in images)
            {
                object rawPath;
                string path = image.TryGetValue("path", out rawPath)
                    ? JsonUtil.StringValue(rawPath, "").Trim() : "";
                if (path.Length == 0) return "补充图片路径无效";
                try { path = Path.GetFullPath(path); }
                catch { return "补充图片路径无效"; }
                if (!paths.Add(path)) continue;
                if (!File.Exists(path)) return "补充图片不存在：" + Path.GetFileName(path);

                string extension = Path.GetExtension(path).ToLowerInvariant();
                if (extension != ".png" && extension != ".jpg" && extension != ".jpeg")
                    return "补充图片只支持 PNG、JPG 或 JPEG：" + Path.GetFileName(path);
                if (new FileInfo(path).Length > 10L * 1024L * 1024L)
                    return "补充图片不能超过 10 MiB：" + Path.GetFileName(path);
                try
                {
                    using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                    using (Image source = Image.FromStream(input, true, true))
                    {
                        if (source.Width <= 0 || source.Height <= 0)
                            return "补充图片内容无效：" + Path.GetFileName(path);
                    }
                }
                catch { return "无法读取补充图片：" + Path.GetFileName(path); }

                object rawRole;
                string role = image.TryGetValue("role", out rawRole)
                    ? JsonUtil.StringValue(rawRole, "").Trim().ToLowerInvariant()
                    : "expected_screenshot";
                if (role != "defect_screenshot" && role != "expected_screenshot" && role != "reference_image")
                    return "补充图片用途无效：" + Path.GetFileName(path);

                index++;
                string originalName = Regex.Replace(Path.GetFileNameWithoutExtension(path),
                    @"[^A-Za-z0-9._-]+", "-").Trim('-');
                if (originalName.Length == 0) originalName = "image";
                if (originalName.Length > 48) originalName = originalName.Substring(0, 48);
                string normalizedExtension = extension == ".jpeg" ? ".jpg" : extension;
                string prefix = role == "defect_screenshot" ? "actual" :
                    role == "expected_screenshot" ? "expected" : "reference";
                attachments.Add(new SubmissionAttachment
                {
                    Path = path,
                    FileName = prefix + "_" + index.ToString("00", CultureInfo.InvariantCulture) +
                        "_" + originalName + normalizedExtension,
                    Category = "screenshot",
                    Role = role,
                    ContentType = normalizedExtension == ".png" ? "image/png" : "image/jpeg"
                });
            }
            return "";
        }

        private static string ValidateSubmissionAttachments(IList<SubmissionAttachment> attachments)
        {
            return ValidateSubmissionAttachmentsCore(attachments, true);
        }

        private static string ValidateScreenshotSubmissionAttachments(IList<SubmissionAttachment> attachments)
        {
            return ValidateSubmissionAttachmentsCore(attachments, false);
        }

        private static string ValidateSubmissionAttachmentsCore(IList<SubmissionAttachment> attachments,
            bool requireLog)
        {
            if (attachments == null || attachments.Count == 0)
                return requireLog ? "提交内容至少需要包含一个日志文件" : "提交内容至少需要包含一个附件";
            if (attachments.Count > 10) return "提交附件不能超过 10 个";
            if (requireLog && !attachments.Any(item => item.Category == "log"))
                return "提交内容至少需要包含一个日志文件";
            HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            HashSet<string> categories = new HashSet<string>(new[]
            {
                "log", "screen_recording", "screenshot", "other"
            }, StringComparer.Ordinal);
            long totalBytes = 0;
            foreach (SubmissionAttachment attachment in attachments)
            {
                if (attachment == null || !File.Exists(attachment.Path)) return "提交附件不存在";
                attachment.FileName = Path.GetFileName(attachment.FileName ?? "");
                if (attachment.FileName.Length == 0) return "提交附件名称无效";
                if (!names.Add(attachment.FileName)) return "提交附件文件名不能重复：" + attachment.FileName;
                if (!categories.Contains(attachment.Category ?? "")) return "提交附件类别无效";
                if (String.IsNullOrWhiteSpace(attachment.Role))
                    attachment.Role = DefaultAttachmentRole(attachment.Category);
                if (!ValidAttachmentRole(attachment.Category, attachment.Role))
                    return "提交附件用途与类别不匹配：" + attachment.FileName;
                long bytes = new FileInfo(attachment.Path).Length;
                long maximum = attachment.Category == "log" ? MaxSubmissionBytes : MaxAttachmentBytes;
                if (bytes > maximum)
                    return attachment.Category == "log"
                        ? "日志附件超过 10 MiB，请缩短监听时间后重试"
                        : "附件超过 50 MiB，请缩短录屏保留范围后重试：" + attachment.FileName;
                totalBytes += bytes;
                if (totalBytes > MaxTotalAttachmentBytes)
                    return "所有附件总大小超过 64 MiB，请缩短录屏保留范围后重试";
            }
            return "";
        }

        private static string DefaultAttachmentRole(string category)
        {
            if (category == "log") return "source_log";
            if (category == "screen_recording") return "defect_recording";
            if (category == "screenshot") return "defect_screenshot";
            return "other";
        }

        private static bool ValidAttachmentRole(string category, string role)
        {
            if (category == "log") return role == "source_log";
            if (category == "screen_recording") return role == "defect_recording";
            if (category == "screenshot")
                return role == "defect_screenshot" || role == "expected_screenshot" ||
                    role == "reference_image";
            return category == "other" && role == "other";
        }

        private static string BuildAiPrompt(DateTime defectTime, string sourceDeviceName, string platform,
            string systemPrompt, string additionalContext)
        {
            string device = String.IsNullOrWhiteSpace(sourceDeviceName) ? "未知设备" : sourceDeviceName.Trim();
            string devicePlatform = String.IsNullOrWhiteSpace(platform) ? "未知" : platform.Trim();
            StringBuilder prompt = new StringBuilder();
            prompt.Append("缺陷发生时间：").Append(defectTime.ToString("yyyy-MM-dd HH:mm:ss"));
            prompt.AppendLine().Append("设备名称：").Append(device);
            prompt.AppendLine().Append("平台：").Append(devicePlatform);
            prompt.AppendLine().Append("影响版本：trunk");
            if (!String.IsNullOrWhiteSpace(systemPrompt)) prompt.AppendLine().Append(systemPrompt.Trim());
            if (!String.IsNullOrWhiteSpace(additionalContext))
                prompt.AppendLine().Append("补充说明：").Append(additionalContext.Trim());
            return prompt.ToString();
        }

        private static string NormalizePreconditionField(string value)
        {
            string normalized = (value ?? "").Replace("\r", "").Replace("\n", "").Replace("\0", "").Trim();
            if (normalized.Length > 64) normalized = normalized.Substring(0, 64).Trim();
            return normalized;
        }

        private Dictionary<string, object> PostSubmission(IList<SubmissionAttachment> attachments,
            string submissionId, string submissionSource, string previousSubmissionId,
            string zentaoToken, string prompt, bool echo = true, string templateName = "",
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null,
            string os = "")
        {
            string normalizedTestVersion = NormalizePreconditionField(testVersion);
            string normalizedOsVersion = NormalizePreconditionField(osVersion);
            bool hasPrecondition = normalizedTestVersion.Length > 0 && normalizedOsVersion.Length > 0;
            string endpoint = SubmissionEndpoint;
            SubmissionSubmitterSnapshot submitterSnapshot = SubmissionSubmitter.ResolveForSubmission(
                submissionId, endpoint, submitter, submitterStatsEndpoints, os);
            NativeLog.Write("submission.submitter id=" + submissionId +
                " enabled=" + submitterSnapshot.ReportEnabled +
                " has_name=" + (submitterSnapshot.Name.Length > 0) +
                " has_account=" + (submitterSnapshot.Account.Length > 0) +
                " os=" + (submitterSnapshot.Os.Length > 0 ? submitterSnapshot.Os : "none"));
            try
            {
                using (HttpClientHandler handler = new HttpClientHandler
                {
                    AllowAutoRedirect = true,
                    UseProxy = false
                })
                using (HttpClient client = new HttpClient(handler))
                using (MultipartFormDataContent form = CreateSubmissionForm(attachments, submissionId,
                    submissionSource, previousSubmissionId, zentaoToken, prompt, echo, templateName,
                    normalizedTestVersion, normalizedOsVersion, submitterSnapshot))
                {
                    client.Timeout = TimeSpan.FromMilliseconds(SubmissionTimeoutMilliseconds);
                    client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    client.DefaultRequestHeaders.UserAgent.ParseAdd("Iris/1.0");

                    using (HttpResponseMessage response = client.PostAsync(endpoint, form)
                        .GetAwaiter().GetResult())
                    {
                        string body = response.Content == null ? "" : response.Content.ReadAsStringAsync()
                            .GetAwaiter().GetResult();
                        Dictionary<string, object> result = SubmissionResponse(response.StatusCode, body, submissionId);
                        // 即使服务端后续响应省略了 echo 字段，也保留提交时选择的回显模式，由客户端随任务一并持久化。
                        result["echo"] = echo;
                        result["analysis_endpoint"] = endpoint;
                        if (hasPrecondition && (!result.ContainsKey("precondition") || result["precondition"] == null))
                        {
                            result["precondition"] = new Dictionary<string, object>
                            {
                                { "testVersion", normalizedTestVersion },
                                { "osVersion", normalizedOsVersion }
                            };
                        }
                        return result;
                    }
                }
            }
            catch (System.Threading.Tasks.TaskCanceledException)
            {
                return EndpointResult(false, "日志分析接口请求超时", endpoint);
            }
            catch (HttpRequestException exception) { return EndpointResult(false, "无法连接日志分析接口：" + exception.Message, endpoint); }
            catch (Exception exception) { return EndpointResult(false, "提交附件失败：" + exception.Message, endpoint); }
        }

        private static MultipartFormDataContent CreateSubmissionForm(IEnumerable<SubmissionAttachment> attachments,
            string submissionId, string submissionSource, string previousSubmissionId,
            string zentaoToken, string prompt, bool echo, string templateName,
            string normalizedTestVersion, string normalizedOsVersion, SubmissionSubmitterSnapshot submitter)
        {
            MultipartFormDataContent form = new MultipartFormDataContent();
            try
            {
                form.Add(new StringContent(submissionId ?? "", Encoding.UTF8), "submissionId");
                form.Add(new StringContent(submissionSource ?? "", Encoding.UTF8), "submissionSource");
                SubmissionSubmitter.AddFields(form, submitter);
                form.Add(new StringContent(echo ? "true" : "false", Encoding.UTF8), "echo");
                SubmissionTemplate.AddSelection(form, templateName, previousSubmissionId);
                form.Add(new StringContent(zentaoToken ?? "", Encoding.UTF8), "token");
                form.Add(new StringContent(prompt ?? "", Encoding.UTF8), "prompt");
                if (!String.IsNullOrEmpty(normalizedTestVersion) && !String.IsNullOrEmpty(normalizedOsVersion))
                {
                    form.Add(new StringContent(normalizedTestVersion, Encoding.UTF8), "testVersion");
                    form.Add(new StringContent(normalizedOsVersion, Encoding.UTF8), "osVersion");
                }

                if (attachments != null)
                {
                    foreach (SubmissionAttachment attachment in attachments)
                    {
                        if (String.IsNullOrWhiteSpace(attachment.Role))
                            attachment.Role = DefaultAttachmentRole(attachment.Category);
                        StreamContent file = new StreamContent(File.OpenRead(attachment.Path));
                        file.Headers.ContentType = new MediaTypeHeaderValue(attachment.ContentType);
                        form.Add(file, "files[]", attachment.FileName);
                        form.Add(new StringContent(attachment.Category, Encoding.UTF8), "categories[]");
                        form.Add(new StringContent(attachment.Role, Encoding.UTF8), "attachmentRoles[]");
                    }
                }
                return form;
            }
            catch
            {
                form.Dispose();
                throw;
            }
        }

        internal Dictionary<string, object> GetAnalysisStatus(string submissionId, string requestedEndpoint = "")
        {
            submissionId = (submissionId ?? "").Trim();
            if (!Regex.IsMatch(submissionId, @"^[A-Za-z0-9._:-]{1,128}$"))
                return Result(false, "日志分析任务标识无效");
            string endpoint = SubmissionEndpoint;
            requestedEndpoint = (requestedEndpoint ?? "").Trim();
            if (String.Equals(requestedEndpoint, LocalSubmissionEndpoint, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(requestedEndpoint, OnlineSubmissionEndpoint, StringComparison.OrdinalIgnoreCase))
                endpoint = requestedEndpoint;
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(
                    endpoint.TrimEnd('/') + "/" + Uri.EscapeDataString(submissionId));
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "Iris/1.0";
                request.Timeout = 10000;
                request.ReadWriteTimeout = 10000;
                request.AllowAutoRedirect = false;
                request.KeepAlive = false;
                request.Proxy = null;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    Dictionary<string, object> result = SubmissionResponse(
                        response.StatusCode, ReadResponseBody(response), submissionId);
                    result["analysis_endpoint"] = endpoint;
                    return result;
                }
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    using (response)
                    {
                        Dictionary<string, object> result = SubmissionResponse(
                            response.StatusCode, ReadResponseBody(response), submissionId);
                        result["analysis_endpoint"] = endpoint;
                        return result;
                    }
                }
                return EndpointResult(false, exception.Status == WebExceptionStatus.Timeout
                    ? "查询日志分析状态超时" : "无法查询日志分析状态：" + exception.Message, endpoint);
            }
        }

        internal Dictionary<string, object> ConfirmAnalysis(string submissionId, string action,
            string requestId, int analysisRevision, string remark, string zentaoToken,
            string requestedEndpoint = "", IEnumerable<string> editedSteps = null,
            string editedActualResult = null, string editedExpectedResult = null,
            Dictionary<string, object> editedPrecondition = null)
        {
            submissionId = (submissionId ?? "").Trim();
            if (!Regex.IsMatch(submissionId, @"^[A-Za-z0-9._:-]{1,128}$"))
                return Result(false, "日志分析任务标识无效");
            action = (action ?? "").Trim().ToLowerInvariant();
            if (action != "create_bug" && action != "reanalyze")
                return Result(false, "确认操作无效");
            requestId = (requestId ?? "").Trim();
            if (!Regex.IsMatch(requestId, @"^[A-Za-z0-9._:-]{1,128}$"))
                return Result(false, "请求标识无效");
            if (analysisRevision <= 0)
                return Result(false, "分析版本无效");
            remark = (remark ?? "").Trim();
            if (action == "reanalyze" && remark.Length == 0)
                return Result(false, "重新分析时补充说明不能为空");
            zentaoToken = (zentaoToken ?? "").Trim();
            if (action == "create_bug" && zentaoToken.Length == 0)
                return Result(false, "本地没有可用的禅道 Token，请重新登录后再提单");
            if (zentaoToken.Length > 8192 || zentaoToken.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                return Result(false, "本地禅道 Token 格式无效，请重新登录后再提单");

            List<string> normalizedEditedSteps = null;
            if (action == "create_bug" && editedSteps != null)
            {
                normalizedEditedSteps = editedSteps.Select(step => (step ?? "").Trim()).ToList();
                if (normalizedEditedSteps.Count > 8)
                    return Result(false, "操作步骤最多只能保留 8 项");
                if (normalizedEditedSteps.Any(step => step.Length > 300))
                    return Result(false, "每项操作步骤最多 300 个字符");
            }
            string normalizedEditedActualResult = null;
            if (action == "create_bug" && editedActualResult != null)
            {
                normalizedEditedActualResult = editedActualResult;
                if (normalizedEditedActualResult.Length > 800)
                    return Result(false, "实际结果最多 800 个字符");
            }
            string normalizedEditedExpectedResult = null;
            if (action == "create_bug" && editedExpectedResult != null)
            {
                normalizedEditedExpectedResult = editedExpectedResult;
                if (normalizedEditedExpectedResult.Length > 800)
                    return Result(false, "预期结果最多 800 个字符");
            }
            Dictionary<string, object> normalizedEditedPrecondition = null;
            if (action == "create_bug" && editedPrecondition != null)
            {
                object rawTestVersion;
                object rawOsVersion;
                string editedTest = editedPrecondition.TryGetValue("testVersion", out rawTestVersion)
                    ? JsonUtil.StringValue(rawTestVersion, "").Trim() : "";
                string editedOs = editedPrecondition.TryGetValue("osVersion", out rawOsVersion)
                    ? JsonUtil.StringValue(rawOsVersion, "").Trim() : "";
                if (editedTest.Length == 0 || editedOs.Length == 0)
                    return Result(false, "前置条件的测试版本和系统版本需同时填写");
                if (editedTest.Length > 64 || editedOs.Length > 64)
                    return Result(false, "前置条件每项最多 64 个字符");
                if (editedTest.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0 ||
                    editedOs.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                    return Result(false, "前置条件不能包含换行符");
                normalizedEditedPrecondition = new Dictionary<string, object>
                {
                    { "testVersion", editedTest },
                    { "osVersion", editedOs }
                };
            }

            string endpointRoot = SubmissionEndpoint;
            requestedEndpoint = (requestedEndpoint ?? "").Trim();
            if (String.Equals(requestedEndpoint, LocalSubmissionEndpoint, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(requestedEndpoint, OnlineSubmissionEndpoint, StringComparison.OrdinalIgnoreCase))
                endpointRoot = requestedEndpoint;
            string endpoint = endpointRoot.TrimEnd('/') + "/" + Uri.EscapeDataString(submissionId) + "/confirm";
            try
            {
                using (HttpClientHandler handler = new HttpClientHandler
                {
                    AllowAutoRedirect = true,
                    UseProxy = false
                })
                using (HttpClient client = new HttpClient(handler))
                {
                    client.Timeout = TimeSpan.FromMilliseconds(SubmissionTimeoutMilliseconds);
                    client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    client.DefaultRequestHeaders.UserAgent.ParseAdd("Iris/1.0");
                    Dictionary<string, object> payload = new Dictionary<string, object>
                    {
                        { "action", action },
                        { "requestId", requestId },
                        { "analysisRevision", analysisRevision }
                    };
                    if (action == "create_bug")
                    {
                        payload["token"] = zentaoToken;
                        if (normalizedEditedSteps != null) payload["editedSteps"] = normalizedEditedSteps;
                        if (normalizedEditedActualResult != null) payload["editedActualResult"] = normalizedEditedActualResult;
                        if (normalizedEditedExpectedResult != null) payload["editedExpectedResult"] = normalizedEditedExpectedResult;
                        if (normalizedEditedPrecondition != null) payload["editedPrecondition"] = normalizedEditedPrecondition;
                    }
                    else payload["remark"] = remark;
                    string json = JsonUtil.CreateSerializer().Serialize(payload);
                    using (StringContent content = new StringContent(json, Encoding.UTF8, "application/json"))
                    using (HttpResponseMessage response = client.PostAsync(endpoint, content)
                        .GetAwaiter().GetResult())
                    {
                        string body = response.Content == null ? "" : response.Content.ReadAsStringAsync()
                            .GetAwaiter().GetResult();
                        Dictionary<string, object> result = SubmissionResponse(response.StatusCode, body, submissionId);
                        result["analysis_endpoint"] = endpointRoot;
                        return result;
                    }
                }
            }
            catch (System.Threading.Tasks.TaskCanceledException)
            {
                return EndpointResult(false, "提单确认请求超时", endpointRoot);
            }
            catch (HttpRequestException exception)
            {
                return EndpointResult(false, "无法连接日志分析接口：" + exception.Message, endpointRoot);
            }
            catch (Exception exception)
            {
                return EndpointResult(false, "提单确认失败：" + exception.Message, endpointRoot);
            }
        }

        private static Dictionary<string, object> EndpointResult(bool ok, string message, string endpoint)
        {
            Dictionary<string, object> result = Result(ok, message);
            result["analysis_endpoint"] = endpoint ?? "";
            return result;
        }

        private static Dictionary<string, object> SubmissionResponse(HttpStatusCode statusCode, string body,
            string submissionId)
        {
            int code = (int)statusCode;
            bool ok = code >= 200 && code < 300;
            Dictionary<string, object> parsed = new Dictionary<string, object>();
            try { parsed = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(body ?? ""); }
            catch { }
            object responseOk;
            if (parsed.TryGetValue("ok", out responseOk) && !JsonUtil.BoolValue(responseOk, true)) ok = false;
            string detail = "";
            foreach (string key in new[] { "message", "error", "detail", "reason", "msg" })
            {
                object raw;
                if (!parsed.TryGetValue(key, out raw) || raw == null) continue;
                detail = Convert.ToString(raw) ?? "";
                if (!String.IsNullOrWhiteSpace(detail)) break;
            }
            if (String.IsNullOrWhiteSpace(detail) && !ok && !String.IsNullOrWhiteSpace(body))
            {
                detail = body.Trim();
                if (detail.Length > 400) detail = detail.Substring(0, 400) + "...";
            }
            object rawStatus;
            string analysisStatus = parsed.TryGetValue("status", out rawStatus)
                ? (Convert.ToString(rawStatus) ?? "").Trim().ToLowerInvariant() : "";
            if (analysisStatus == "processing") analysisStatus = "analyzing";
            if (!new[] { "queued", "analyzing", "reanalyzing", "creating_bug", "awaiting_confirmation", "analyzed", "expired", "failed" }
                .Contains(analysisStatus))
                analysisStatus = code == (int)HttpStatusCode.Accepted ? "queued" : analysisStatus;
            if (String.IsNullOrWhiteSpace(analysisStatus) && !ok)
                analysisStatus = code == (int)HttpStatusCode.Gone ? "expired" : "failed";
            string defaultMessage = analysisStatus == "queued" ? "日志已进入分析队列" :
                analysisStatus == "analyzing" ? "日志分析中" :
                analysisStatus == "reanalyzing" ? "正在根据补充说明重新分析" :
                analysisStatus == "creating_bug" ? "分析完成，正在创建禅道 BUG" :
                analysisStatus == "awaiting_confirmation" ? "分析完成，请确认是否提单" :
                analysisStatus == "analyzed" ? "日志分析完成" :
                analysisStatus == "expired" ? "禅道分析数据已过期" :
                analysisStatus == "failed" ? "日志分析失败" : "日志已提交分析";
            Dictionary<string, object> result = Result(ok,
                ok ? (String.IsNullOrWhiteSpace(detail) ? defaultMessage : detail)
                    : (String.IsNullOrWhiteSpace(detail) ? "日志分析接口返回 HTTP " + code : detail));
            foreach (KeyValuePair<string, object> item in parsed)
                if (!result.ContainsKey(item.Key)) result[item.Key] = item.Value;
            result["http_status"] = code;
            result["submission_id"] = submissionId;
            result["analysis_status"] = analysisStatus;
            if (analysisStatus == "awaiting_confirmation") result["decisionStatus"] = "awaiting_confirmation";
            return result;
        }

        private static string ReadResponseBody(HttpWebResponse response)
        {
            using (Stream stream = response.GetResponseStream())
            using (StreamReader reader = new StreamReader(stream ?? Stream.Null, Encoding.UTF8))
                return reader.ReadToEnd();
        }

        private void WriteSessionInfo()
        {
            string osLine = !String.IsNullOrWhiteSpace(sessionOsVersion)
                ? ("OSVersion: " + sessionOsVersion + Environment.NewLine) : "";
            File.WriteAllText(Path.Combine(sessionDirectory, "session.txt"),
                "Platform: " + (isIosSession ? "iOS" : "Android") + Environment.NewLine +
                "Device: " + deviceName + Environment.NewLine +
                osLine +
                "Serial: " + serial + Environment.NewLine +
                "Started: " + startedAt.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine +
                "Video segment: " + SegmentSeconds + " seconds" + Environment.NewLine +
                "Video retention: " + MaxRecordingSeconds + " seconds" + Environment.NewLine +
                "Log retention: " + MaxMonitorLogBytes + " bytes" + Environment.NewLine,
                new UTF8Encoding(false));
        }

        private Dictionary<string, object> State(bool ok, string message)
        {
            PendingSession pending = pendingSessions.Values.OrderByDescending(item => item.StoppedAt).FirstOrDefault();
            DateTime end = active ? DateTime.Now : (stoppedAt == DateTime.MinValue ? startedAt : stoppedAt);
            bool captureHealthy = active && logError.Length == 0 && (isIosSession
                ? (iosLogThread != null && iosLogThread.IsAlive)
                : (logProcess != null && !HasExited(logProcess) && recordingThread != null && recordingThread.IsAlive));
            bool recordingReady = active && (isIosSession
                ? IsIosRingRecordingLocked(serial)
                : (videoProcess != null && !HasExited(videoProcess)));
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "message", message }, { "active", active },
                { "stopping", stopping },
                { "capture_healthy", captureHealthy },
                { "recording_ready", recordingReady },
                { "connection_revision", deviceConnectionRevision },
                { "pending", pendingSessions.Count > 0 }, { "device", serial }, { "device_name", deviceName },
                { "path", sessionDirectory }, { "started_at", startedAt == DateTime.MinValue ? "" : startedAt.ToString("HH:mm:ss") },
                { "duration_seconds", startedAt == DateTime.MinValue ? 0 : PreciseDuration(end - startedAt) },
                { "segment_seconds", SegmentSeconds }, { "segment_count", segments.Count(item => IsUsableVideo(item.Path)) },
                { "max_recording_seconds", MaxRecordingSeconds }, { "max_log_bytes", MaxMonitorLogBytes },
                { "video_error", videoError }, { "log_error", logError }, { "session_id", active ? sessionId : pending == null ? "" : pending.Id },
                { "session_path", active ? sessionDirectory : pending == null ? "" : pending.Directory }
            };
        }

        private bool MatchesPending(string requestedSessionId)
        {
            return requestedSessionId != null && pendingSessions.ContainsKey(requestedSessionId);
        }

        private void ClearCurrentSession()
        {
            logProcess = null;
            logWriter = null;
            videoProcess = null;
            videoWindowHandle = IntPtr.Zero;
            recordingThread = null;
            processMapThread = null;
            iosLogThread = null;
            isIosSession = false;
            sessionOsVersion = "";
            serial = "";
            sessionId = "";
            sessionDirectory = "";
            logsDirectory = "";
            videosDirectory = "";
            rawLogPath = "";
            previousLogPath = "";
            processMapPath = "";
            segments.Clear();
            trackedPackages.Clear();
            videoError = "";
            startedAt = DateTime.MinValue;
            logError = "";
            stoppedAt = DateTime.MinValue;
            NotifyStateChanged();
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
                bool sent = RequestRecorderExit(process, windowHandle);
                if (!sent || !process.WaitForExit(12000))
                {
                    try { process.Kill(); } catch { }
                    try { process.WaitForExit(1500); } catch { }
                }
            }
            catch { try { if (!HasExited(process)) process.Kill(); } catch { } }
        }

        private static void CloseRecorderForShutdown(Process process, IntPtr windowHandle)
        {
            if (process == null || HasExited(process)) return;
            try
            {
                bool sent = RequestRecorderExit(process, windowHandle);
                if (!sent || !process.WaitForExit(600))
                {
                    try { process.Kill(); } catch { }
                }
            }
            catch { try { if (!HasExited(process)) process.Kill(); } catch { } }
        }

        private static bool RequestRecorderExit(Process process, IntPtr windowHandle)
        {
            bool sent = windowHandle != IntPtr.Zero && NativeMethods.PostMessage(
                windowHandle, NativeMethods.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            if (!sent)
            {
                try { sent = process.CloseMainWindow(); } catch { sent = false; }
            }
            if (!sent)
            {
                try
                {
                    if (process.StartInfo.RedirectStandardInput)
                    {
                        process.StandardInput.Write('\u0003');
                        process.StandardInput.Flush();
                        sent = true;
                    }
                }
                catch { sent = false; }
            }
            return sent;
        }

        internal string FindFfmpeg()
        {
            return ffmpegProvider == null ? "" : ffmpegProvider();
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

        private static double PreciseDuration(TimeSpan duration)
        {
            return Math.Max(0, Math.Ceiling(duration.TotalSeconds * 10) / 10);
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
                    string previewPath = PreparePreviewVideo(item.Path);
                    string fullPath = Path.GetFullPath(previewPath);
                    if (!fullPath.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
                    string relativePath = fullPath.Substring(root.Length);
                    string url = "https://iris-device.local/" + String.Join("/",
                        relativePath.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar },
                            StringSplitOptions.RemoveEmptyEntries).Select(Uri.EscapeDataString));
                    double startSecond = Math.Max(0, Math.Round(
                        (item.StartedAt - sessionStart).TotalSeconds, 3, MidpointRounding.AwayFromZero));
                    double duration = Math.Max(.001, Math.Round(
                        ResolveMediaDurationSeconds(item), 3, MidpointRounding.AwayFromZero));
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

        private string PreparePreviewVideo(string sourcePath)
        {
            if (!IsUsableVideo(sourcePath)) return sourcePath;
            string ffmpeg = FindFfmpeg();
            if (String.IsNullOrWhiteSpace(ffmpeg)) return sourcePath;
            string sourceFullPath = Path.GetFullPath(sourcePath);
            string sourceDirectory = Path.GetDirectoryName(sourceFullPath);
            if (String.IsNullOrWhiteSpace(sourceDirectory)) return sourcePath;
            string previewDirectory = Path.Combine(sourceDirectory, "preview");
            string previewPath = Path.Combine(previewDirectory,
                Path.GetFileNameWithoutExtension(sourceFullPath) + ".contain.mp4");
            FileInfo sourceInfo = new FileInfo(sourceFullPath);
            FileInfo previewInfo = new FileInfo(previewPath);
            if (previewInfo.Exists && previewInfo.Length > 1024 &&
                previewInfo.LastWriteTimeUtc >= sourceInfo.LastWriteTimeUtc &&
                IsUsableVideo(previewPath))
                return previewPath;

            Size previewSize = ProbePreviewSize(sourceFullPath);
            // 若未能探测到可靠目标尺寸则保留原视频：FFmpeg 隐式自动缩放会把后续旋转屏幕的帧拉伸到首帧尺寸。
            if (previewSize.IsEmpty) return sourcePath;
            string width = previewSize.Width.ToString(CultureInfo.InvariantCulture);
            string height = previewSize.Height.ToString(CultureInfo.InvariantCulture);
            string fit = "scale=w='max(2,trunc(min(" + width + "," + height + "*dar)/2)*2)'" +
                ":h='max(2,trunc(min(" + height + "," + width + "/dar)/2)*2)':eval=frame," +
                "setsar=1,pad=" + width + ":" + height + ":(ow-iw)/2:(oh-ih)/2";

            string temporary = previewPath + ".tmp." + Guid.NewGuid().ToString("N") + ".mp4";
            try
            {
                Directory.CreateDirectory(previewDirectory);
                TryDeleteFile(temporary);
                CommandResult result = Run(ffmpeg,
                    "-hide_banner -loglevel error -y -i " + Quote(sourceFullPath) +
                    " -map 0:v:0 -an -vf " + Quote(fit) + " -c:v libx264 -preset ultrafast -crf 20" +
                    " -force_key_frames " + Quote("expr:gte(t,n_forced*1)") +
                    " -movflags +faststart " + Quote(temporary),
                    180000);
                if (result.ExitCode != 0 || !IsUsableVideo(temporary))
                {
                    TryDeleteFile(temporary);
                    return sourcePath;
                }
                TryDeleteFile(previewPath);
                File.Move(temporary, previewPath);
                return previewPath;
            }
            catch (Exception exception)
            {
                NativeLog.Write("prepare preview video failed: " + exception.Message);
                TryDeleteFile(temporary);
            }
            return IsUsableVideo(previewPath) ? previewPath : sourcePath;
        }

        private Size ProbePreviewSize(string path)
        {
            string ffprobe = FindFfprobe();
            if (ffprobe.Length == 0) return Size.Empty;
            CommandResult result = Run(ffprobe,
                "-v error -select_streams v:0 -show_entries stream=width,height:stream_side_data=rotation" +
                " -of default=noprint_wrappers=1 " + Quote(path), 15000);
            if (result.ExitCode != 0) return Size.Empty;
            int width = 0, height = 0, rotation = 0;
            foreach (Match entry in Regex.Matches(result.Output ?? "", @"(?m)^(width|height|rotation)=(-?\d+)"))
            {
                int value;
                if (!Int32.TryParse(entry.Groups[2].Value, out value)) continue;
                if (entry.Groups[1].Value == "width") width = value;
                else if (entry.Groups[1].Value == "height") height = value;
                else rotation = value;
            }
            if (width < 2 || height < 2) return Size.Empty;
            if (Math.Abs(rotation % 180) == 90) { int swap = width; width = height; height = swap; }
            return new Size((width + 1) / 2 * 2, (height + 1) / 2 * 2);
        }

        private double ResolveMediaDurationSeconds(VideoSegment segment)
        {
            if (segment == null) return .001;
            if (segment.MediaDurationSeconds > 0) return segment.MediaDurationSeconds;
            double fallback = Math.Max(.001, (EffectiveEnd(segment) - segment.StartedAt).TotalSeconds);
            try
            {
                FileInfo file = new FileInfo(segment.Path);
                if (!file.Exists) return fallback;
                string fullPath = file.FullName;
                lock (mediaDurationGate)
                {
                    MediaDurationCacheEntry cached;
                    if (mediaDurationCache.TryGetValue(fullPath, out cached) &&
                        cached.Length == file.Length && cached.LastWriteTicks == file.LastWriteTimeUtc.Ticks)
                    {
                        segment.MediaDurationSeconds = cached.DurationSeconds;
                        return cached.DurationSeconds;
                    }
                }

                double duration = ProbeMediaDurationSeconds(fullPath);
                if (duration <= 0 || Double.IsNaN(duration) || Double.IsInfinity(duration)) duration = fallback;
                segment.MediaDurationSeconds = duration;
                lock (mediaDurationGate)
                {
                    mediaDurationCache[fullPath] = new MediaDurationCacheEntry
                    {
                        Length = file.Length,
                        LastWriteTicks = file.LastWriteTimeUtc.Ticks,
                        DurationSeconds = duration
                    };
                }
                return duration;
            }
            catch { return fallback; }
        }

        private double ProbeMediaDurationSeconds(string path)
        {
            string ffprobe = FindFfprobe();
            if (ffprobe.Length > 0)
            {
                CommandResult result = Run(ffprobe,
                    "-v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 " + Quote(path),
                    15000);
                double duration;
                if (result.ExitCode == 0 && Double.TryParse((result.Output ?? "").Trim(),
                    NumberStyles.Float, CultureInfo.InvariantCulture, out duration) && duration > 0)
                    return duration;
            }
            return ProbeWindowsMediaDurationSeconds(path);
        }

        private static double ProbeWindowsMediaDurationSeconds(string path)
        {
            try
            {
                var sourceOperation = StorageFile.GetFileFromPathAsync(path);
                WaitForWinRt(delegate { return sourceOperation.Status; }, 15000);
                StorageFile source = sourceOperation.GetResults();
                var clipOperation = MediaClip.CreateFromFileAsync(source);
                WaitForWinRt(delegate { return clipOperation.Status; }, 15000);
                MediaClip clip = clipOperation.GetResults();
                return clip.OriginalDuration.TotalSeconds;
            }
            catch { return 0; }
        }

        private string FindFfprobe()
        {
            string ffmpeg = FindFfmpeg();
            if (!String.IsNullOrWhiteSpace(ffmpeg))
            {
                try
                {
                    string directory = Path.GetDirectoryName(ffmpeg);
                    if (!String.IsNullOrWhiteSpace(directory))
                    {
                        string sibling = Path.Combine(directory, "ffprobe.exe");
                        if (File.Exists(sibling)) return sibling;
                    }
                }
                catch { }
            }
            CommandResult probe = Run("ffprobe.exe", "-version", 5000);
            return probe.ExitCode == 0 ? "ffprobe.exe" : "";
        }

        private static string ScrcpyRecordingArgs(string targetSerial, string localPath)
        {
            // 录屏采用可变帧率且 scrcpy 默认关键帧极少，拖动到缺陷节点会触发从段首解码并转圈数秒；强制每秒输出一个关键帧以大幅降低定位延迟。
            return "--serial=" + Quote(targetSerial) +
                " --no-audio --no-control --no-playback --window-title=" +
                Quote("Iris Monitor Recording") +
                " --window-x=-10000 --window-y=-10000 --window-width=64 --window-height=64 --window-borderless" +
                " --max-size=1280 --video-bit-rate=4M --max-fps=30 --time-limit=" + SegmentSeconds +
                " --video-codec-options=i-frame-interval:int=1" +
                " --record=" + Quote(localPath);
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
            if (!File.Exists(path)) return false;
            try
            {
                FileInfo file = new FileInfo(path);
                if (file.Length < 1024) return false;
                // scrcpy 仅在录制进程退出后才写入 MP4 索引原子（moov）；仅检查文件大小会让未封尾的半成品进入 WebView 并引发解码误报。
                using (FileStream stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    if (!ContainsAscii(stream, "ftyp", 0, Math.Min(stream.Length, 128))) return false;
                    if (ContainsAscii(stream, "moov", 0, Math.Min(stream.Length, 4L * 1024 * 1024))) return true;
                    long tailStart = Math.Max(0, stream.Length - 4L * 1024 * 1024);
                    return ContainsAscii(stream, "moov", tailStart, stream.Length - tailStart);
                }
            }
            catch { return false; }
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
                    matched = buffer[index] == target[matched]
                        ? matched + 1
                        : (buffer[index] == target[0] ? 1 : 0);
                    if (matched == target.Length) return true;
                }
            }
            return false;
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
                RedirectStandardInput = redirect,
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

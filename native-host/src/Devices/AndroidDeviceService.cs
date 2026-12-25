using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Iris.Native
{
    /// <summary>
    /// Android 设备统一协调服务：聚合 ADB 设备发现、属性抓取、内嵌投屏、外置 scrcpy、日志录制与手机监听调度。
    /// </summary>
    internal sealed partial class AndroidDeviceService : IDisposable
    {
        private const int ExternalScrcpyRetryLimit = 3;
        private sealed class CommandResult
        {
            internal int ExitCode;
            internal string Output = "";
            internal string Error = "";
            internal bool TimedOut;
        }

        private sealed class DeviceDetails
        {
            internal long Revision;
            internal bool Refreshing;
            internal bool StaticLoaded;
            internal string SystemVersion = "";
            internal string HardwareSerial = "";
            internal readonly object ImeiGate = new object();
            internal string[] Imeis;
            internal DateTime RetryImeiAt;
            internal Dictionary<string, CachedAppVersion> Versions = new Dictionary<string, CachedAppVersion>();
            internal string[] InstalledNeewerPackages;
            internal DateTime InstalledPackagesExpires;
            internal string Manufacturer = "";
            internal string Brand = "";
            internal string Model = "";
            internal string Product = "";
            internal string AndroidVersion = "";
            internal string Sdk = "";
            internal string Resolution = "-";
            internal string Battery = "-";
            internal string Storage = "-";
            internal DateTime TelemetryAt = DateTime.MinValue;
        }

        private readonly object gate = new object();
        private readonly object toolPathGate = new object();
        private readonly object deviceLifecycleGate = new object();
        private readonly string outputDirectory;
        private readonly string localDataDirectory;
        private readonly Dictionary<string, string> applicationLabelCache =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, DeviceDetails> deviceDetailsCache =
            new Dictionary<string, DeviceDetails>(StringComparer.OrdinalIgnoreCase);
        private string adbPath;
        private string aaptPath;
        private string scrcpyPath;
        private Process logProcess;
        private Thread iosLogThread;
        private ManualResetEvent iosLogStopEvent;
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
        private bool recordingStopRequested;
        private bool recordingInterruptionNotified;
        private ScrcpyStreamSession mirrorSession;
        private AirPlayMirrorSession airPlaySession;
        private ExternalScrcpySession externalScrcpySession;
        private string requestedExternalScrcpySerial = "";
        private string requestedExternalScrcpyName = "";
        private bool externalScrcpyClosedByUser;
        private Timer externalScrcpyRetryTimer;
        private int externalScrcpyRetryAttempt;
        private bool externalScrcpyRetryExhausted;
        private DateTime externalScrcpyRetryAt = DateTime.MinValue;
        private DateTime externalScrcpyStartedAt;
        private string externalScrcpyError = "";
        private readonly IProcessSupervisor childProcesses;
        private readonly IDeviceToolProvider toolProvider;
        private readonly IDesktopIntegration desktop;
        private readonly PhoneMonitorService phoneMonitor;
        private readonly AdbDeviceManager deviceManager;
        private readonly IosDeviceManager iosDeviceManager;
        private readonly IosPatchService iosPatchService;
        private readonly ManagedToolPackService managedTools;
        private readonly WindowsHotspotService hotspotService = new WindowsHotspotService();
        private readonly DeviceTaskStatePublisher taskStatePublisher;
        private string iosLogOnlySerial = "";
        private volatile bool deviceTrackingStarted;
        private long combinedSnapshotRevision;
        private int deviceReconciliationQueued;
        private long deviceReconciliationGeneration;
        private Timer monitorRecoveryTimer;
        private bool automaticMonitorEnabled;
        private volatile bool assetMode;
        private string preferredMonitorSerial = "";
        private string preferredMonitorName = "";
        private string[] monitorPackages = new string[0];
        private string automaticMonitorError = "";
        private bool deviceToolCacheClearing;
        private int disposed;

        internal event Action<string, bool, long> ExternalScrcpyExited;
        internal event Action<Dictionary<string, object>> RecordingInterrupted;
        internal event Action<Dictionary<string, object>> DevicesChanged;
        internal event Action<AdbDeviceSnapshot> DeviceConnectionChanged;
        internal event Action<string, string, long> DeviceRecordingStarted;
        internal event Action<Dictionary<string, object>> DeviceTasksChanged;
        internal event Action<Dictionary<string, object>> EnvironmentInstallProgress;

        private void PublishEnvironmentInstallProgress(string key, string phase, long bytesReceived, long totalBytes, int progress, string message)
        {
            Action<Dictionary<string, object>> handler = EnvironmentInstallProgress;
            if (handler == null) return;
            try
            {
                handler(new Dictionary<string, object>
                {
                    { "key", key ?? "" },
                    { "phase", phase ?? "" },
                    { "bytes_received", bytesReceived },
                    { "total_bytes", totalBytes },
                    { "progress", progress },
                    { "message", message ?? "" }
                });
            }
            catch { }
        }

        internal AndroidDeviceService(string analysisEndpoint, IPlatformServices platform, bool startTracking = true)
        {
            if (platform == null) throw new ArgumentNullException("platform");
            outputDirectory = platform.Paths.DeviceToolsDirectory;
            localDataDirectory = platform.Paths.LocalDataDirectory;
            Directory.CreateDirectory(outputDirectory);
            toolProvider = platform.DeviceTools;
            desktop = platform.Desktop;
            adbPath = "";
            aaptPath = "";
            scrcpyPath = "";
            childProcesses = platform.CreateProcessSupervisor();
            phoneMonitor = new PhoneMonitorService(
                delegate { return EnsureAdb(); },
                delegate { return EnsureScrcpy(); },
                delegate { return toolProvider.FindFfmpeg(); },
                outputDirectory,
                TrackChildProcess,
                analysisEndpoint);
            phoneMonitor.SetIosDiagnosticsProvider(delegate(string serial, string promptTitle,
                string fallbackBundleId, DateTime windowStart, DateTime windowEnd)
            {
                return iosDeviceManager.CollectDiagnosticsForSubmission(
                    serial, promptTitle, fallbackBundleId, windowStart, windowEnd);
            });
            phoneMonitor.RecordingStarted += PublishDeviceRecordingStarted;
            phoneMonitor.StateChanged += QueueTaskStateChanged;
            deviceManager = new AdbDeviceManager(EnsureAdb, TrackChildProcess);
            iosPatchService = new IosPatchService(localDataDirectory);
            managedTools = new ManagedToolPackService(localDataDirectory);
            iosDeviceManager = new IosDeviceManager();
            taskStatePublisher = new DeviceTaskStatePublisher(ReadTaskState, delegate(Dictionary<string, object> state)
            {
                Action<Dictionary<string, object>> handler = DeviceTasksChanged;
                if (handler != null) handler(state);
            });
            deviceManager.Changed += OnDeviceSnapshotChanged;
            iosDeviceManager.Changed += OnIosDevicesChanged;
            if (startTracking)
            {
                StartDeviceTracking();
            }
        }

        internal void StartDeviceTracking()
        {
            deviceTrackingStarted = true;
            deviceManager.Start();
            if (iosPatchService.IsInstalled)
                iosDeviceManager.Start();
        }

        internal string OutputDirectory { get { return outputDirectory; } }
        internal string AnalysisEndpoint { get { return phoneMonitor.SubmissionEndpoint; } }
        internal AdbDeviceSnapshot CurrentDeviceSnapshot { get { return BuildCombinedSnapshot(deviceManager.Current, false); } }
        internal long CurrentDeviceSnapshotRevision
        {
            get { return Math.Max(Interlocked.Read(ref combinedSnapshotRevision), deviceManager.Current.Revision); }
        }

        private bool IsIosDevice(string serial)
        {
            return iosPatchService.IsInstalled && iosDeviceManager != null && iosDeviceManager.HasDevice(serial);
        }

        private bool IsAnyDeviceOnline(string serial)
        {
            return deviceManager.Current.IsOnline(serial) ||
                (iosPatchService.IsInstalled && iosDeviceManager != null && iosDeviceManager.IsOnline(serial));
        }

        private long AnyConnectionRevisionOf(string serial)
        {
            long rev = deviceManager.Current.ConnectionRevisionOf(serial);
            if (rev > 0) return rev;
            return iosPatchService.IsInstalled && iosDeviceManager != null ? iosDeviceManager.ConnectionRevisionOf(serial) : 0;
        }

        private long AdvanceCombinedSnapshotRevision(long adbRevision)
        {
            while (true)
            {
                long current = Interlocked.Read(ref combinedSnapshotRevision);
                long next = Math.Max(current + 1, adbRevision);
                if (Interlocked.CompareExchange(ref combinedSnapshotRevision, next, current) == current)
                    return next;
            }
        }

        private AdbDeviceSnapshot BuildCombinedSnapshot(AdbDeviceSnapshot adbSnapshot, bool advanceRevision = false)
        {
            if (adbSnapshot == null) return null;
            List<Dictionary<string, object>> combined = new List<Dictionary<string, object>>();
            foreach (Dictionary<string, object> device in adbSnapshot.Devices)
            {
                if (!device.ContainsKey("platform")) device["platform"] = "android";
                combined.Add(device);
            }
            if (iosPatchService.IsInstalled && iosDeviceManager != null)
            {
                foreach (Dictionary<string, object> iosDevice in iosDeviceManager.GetDevices())
                {
                    combined.Add(iosDevice);
                }
            }
            long revision = advanceRevision
                ? AdvanceCombinedSnapshotRevision(adbSnapshot.Revision)
                : Math.Max(Interlocked.Read(ref combinedSnapshotRevision), adbSnapshot.Revision);
            return new AdbDeviceSnapshot(
                revision,
                adbSnapshot.Initialized,
                adbSnapshot.Available,
                adbSnapshot.Tracking,
                adbSnapshot.AdbPath,
                adbSnapshot.Error,
                adbSnapshot.TrackingError,
                combined,
                new Dictionary<string, object>[0]);
        }

        internal void SetAnalysisEndpoint(string endpoint)
        {
            phoneMonitor.SetSubmissionEndpoint(endpoint);
        }

        // 资产模式保留 ADB 设备发现。关闭画面和归档已有监听在后台完成，避免阻塞设置窗口。
        internal void SetAssetMode(bool enabled)
        {
            if (assetMode == enabled) return;
            assetMode = enabled;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    lock (deviceLifecycleGate)
                    {
                        if (Volatile.Read(ref disposed) != 0 || assetMode != enabled) return;
                        if (enabled)
                        {
                            StopExternalScrcpyCore();
                            StopMirror("");
                            var state = phoneMonitor.GetState();
                            if (JsonUtil.BoolValue(state["active"], false))
                            {
                                var saved = phoneMonitor.StopForDisconnect();
                                if (!JsonUtil.BoolValue(saved["ok"], false))
                                    NativeLog.Write("asset mode monitor archive failed: " + Value(saved, "message"));
                            }
                        }
                        else EnsureAutomaticMonitor();
                    }
                    QueueTaskStateChanged();
                }
                catch (Exception error) { NativeLog.Write("asset mode transition failed: " + error.Message); }
            });
        }

        internal void ConfigureAutomaticMonitor(IEnumerable<string> packages)
        {
            lock (deviceLifecycleGate)
            {
                if (Volatile.Read(ref disposed) != 0) return;
                monitorPackages = (packages ?? new string[0]).ToArray();
                automaticMonitorEnabled = true;
                if (monitorRecoveryTimer == null)
                    monitorRecoveryTimer = new Timer(delegate { QueueDeviceReconciliation(); }, null, 10000, 10000);
            }
            QueueDeviceReconciliation();
        }

        internal object GetDevices(string selectedSerial = "", bool forceDetails = false)
        {
            if (forceDetails && iosDeviceManager != null) iosDeviceManager.RefreshNow();
            AdbDeviceSnapshot snapshot = deviceManager.GetSnapshot(forceDetails);
            string executable = snapshot.AdbPath;
            Dictionary<string, object>[] devices = snapshot.Devices;
            HashSet<string> onlineSerials = new HashSet<string>(devices
                .Where(device => Value(device, "state") == "device")
                .Select(device => Value(device, "serial")), StringComparer.OrdinalIgnoreCase);
            string detailSerial = onlineSerials.Contains((selectedSerial ?? "").Trim())
                ? selectedSerial.Trim()
                : devices.Where(device => Value(device, "state") == "device")
                    .Select(device => Value(device, "serial")).FirstOrDefault() ?? "";
            foreach (Dictionary<string, object> device in devices)
            {
                if (Value(device, "state") != "device") continue;
                if (String.Equals(Value(device, "platform"), "ios", StringComparison.OrdinalIgnoreCase)) continue;
                ApplyCachedDeviceDetails(device);
                if (String.Equals(Value(device, "serial"), detailSerial, StringComparison.OrdinalIgnoreCase))
                {
                    if (forceDetails) RefreshSelectedDeviceDetails(executable, device, true);
                    else QueueDeviceDetails(executable, device);
                }
            }
            // 详情采集可能耗时数秒；若 getprop 运行期间手机被拔出，需保留最新的连接快照状态。
            AdbDeviceSnapshot latest = deviceManager.Current;
            Dictionary<string, object> response = DeviceSnapshotPayload(latest);
            return response;
        }

        private DeviceDetails DetailsForConnection(string serial, long revision)
        {
            lock (gate)
            {
                if (revision == 0 || deviceManager.Current.ConnectionRevisionOf(serial) != revision) return null;
                DeviceDetails details;
                if (!deviceDetailsCache.TryGetValue(serial, out details) || details.Revision != revision)
                    deviceDetailsCache[serial] = details = new DeviceDetails { Revision = revision };
                return details;
            }
        }

        private void QueueDeviceDetails(string executable, Dictionary<string, object> device)
        {
            string serial = Value(device, "serial");
            var cached = DetailsForConnection(serial, Convert.ToInt64(device["connection_revision"]));
            if (cached == null) return;
            lock (gate)
            {
                if (cached.Refreshing || (cached.StaticLoaded && cached.TelemetryAt != DateTime.MinValue)) return;
                cached.Refreshing = true;
            }
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    if (Volatile.Read(ref disposed) != 0 || !deviceManager.Current.IsOnline(serial)) return;
                    RefreshSelectedDeviceDetails(executable, device, false);
                    Action<Dictionary<string, object>> handler = DevicesChanged;
                    if (Volatile.Read(ref disposed) == 0 && handler != null) handler(DeviceSnapshotPayload(deviceManager.Current));
                }
                catch (Exception exception) { NativeLog.Write("device details refresh failed: " + exception.Message); }
                finally { lock (gate) cached.Refreshing = false; }
            });
        }

        private Dictionary<string, object> DeviceSnapshotPayload(AdbDeviceSnapshot snapshot)
        {
            AdbDeviceSnapshot combined = BuildCombinedSnapshot(snapshot);
            Dictionary<string, object> response = combined.ToDictionary();
            Dictionary<string, object>[] devices = combined.Devices;
            foreach (Dictionary<string, object> device in devices)
            {
                if (!String.Equals(Value(device, "platform"), "ios", StringComparison.OrdinalIgnoreCase))
                    ApplyCachedDeviceDetails(device);
            }
            response["devices"] = devices;
            response["output_dir"] = outputDirectory;
            response["ios_patch_installed"] = iosPatchService.IsInstalled;
            response["ios_service_available"] = iosPatchService.IsInstalled && iosDeviceManager != null && iosDeviceManager.ServiceAvailable;
            return response;
        }

        private void OnIosDevicesChanged()
        {
            if (Volatile.Read(ref disposed) != 0) return;
            OnDeviceSnapshotChanged(deviceManager.Current);
        }

        private void OnDeviceSnapshotChanged(AdbDeviceSnapshot snapshot)
        {
            if (Volatile.Read(ref disposed) != 0) return;
            AdbDeviceSnapshot combined = BuildCombinedSnapshot(snapshot, true);
            // 在获取任何任务或详情锁前先通知宿主，避免 USB 拔出事件被 MP4 封尾或 getprop 命令阻塞。
            Action<AdbDeviceSnapshot> connectionHandler = DeviceConnectionChanged;
            if (connectionHandler != null)
                try { connectionHandler(combined); }
                catch (Exception exception) { NativeLog.Write("device connection notification failed: " + exception.Message); }
            QueueDeviceReconciliation();
            // 设备详情锁与任务锁可能被慢速业务 RPC 持有；将 UI 通知投递到线程池，绝不阻塞 ADB 跟踪流读取线程。
            ThreadPool.QueueUserWorkItem(delegate
            {
                if (Volatile.Read(ref disposed) != 0 || snapshot.Revision < deviceManager.Current.Revision) return;
                try
                {
                    Action<Dictionary<string, object>> handler = DevicesChanged;
                    if (handler != null) handler(DeviceSnapshotPayload(snapshot));
                }
                catch (Exception exception) { NativeLog.Write("device notification failed: " + exception.Message); }
            });
        }

        private void QueueDeviceReconciliation()
        {
            if (Volatile.Read(ref disposed) != 0) return;
            Interlocked.Increment(ref deviceReconciliationGeneration);
            if (Interlocked.CompareExchange(ref deviceReconciliationQueued, 1, 0) != 0) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                long checkedRevision = -1;
                long checkedGeneration = 0;
                try
                {
                    lock (deviceLifecycleGate)
                    {
                        if (Volatile.Read(ref disposed) != 0) return;
                        checkedRevision = deviceManager.Current.Revision;
                        checkedGeneration = Interlocked.Read(ref deviceReconciliationGeneration);
                        StopUnavailableDeviceTasks();
                        EnsureAutomaticMonitor();
                        EnsureExternalScrcpy();
                    }
                    QueueTaskStateChanged();
                }
                catch (Exception exception) { NativeLog.Write("device task reconciliation failed: " + exception); }
                finally
                {
                    Interlocked.Exchange(ref deviceReconciliationQueued, 0);
                    if (Volatile.Read(ref disposed) == 0 &&
                        (deviceManager.Current.Revision != checkedRevision ||
                         Interlocked.Read(ref deviceReconciliationGeneration) != checkedGeneration))
                        QueueDeviceReconciliation();
                }
            });
        }

        /// <summary>断连后在生命周期锁内停止失效任务（启动逻辑同锁，可同步清理启动途中拔出的任务）。</summary>
        private void StopUnavailableDeviceTasks()
        {
            string mirrorSerial;
            string externalSerial;
            string currentLogSerial;
            string currentRecordingSerial;
            bool scrcpyRecording;
            string currentIosLogOnly;
            lock (gate)
            {
                mirrorSerial = mirrorSession != null ? mirrorSession.State.Serial
                    : (airPlaySession != null ? airPlaySession.State.Serial : "");
                externalSerial = externalScrcpySession == null ? "" : externalScrcpySession.Serial;
                currentLogSerial = logSerial;
                currentRecordingSerial = recordingSerial;
                scrcpyRecording = recordingUsesScrcpy;
                currentIosLogOnly = iosLogOnlySerial;
                foreach (string serial in deviceDetailsCache.Keys.Where(serial => deviceManager.Current.ConnectionRevisionOf(serial) != deviceDetailsCache[serial].Revision).ToArray())
                    deviceDetailsCache.Remove(serial);
            }
            if (currentIosLogOnly.Length > 0 && !IsAnyDeviceOnline(currentIosLogOnly))
            {
                lock (gate)
                {
                    if (String.Equals(iosLogOnlySerial, currentIosLogOnly, StringComparison.OrdinalIgnoreCase))
                        iosLogOnlySerial = "";
                }
            }
            if (mirrorSerial.Length > 0 && !IsAnyDeviceOnline(mirrorSerial)) StopMirror(mirrorSerial);
            if (externalSerial.Length > 0 && !deviceManager.Current.IsOnline(externalSerial))
                StopExternalScrcpyCore(false);
            if (requestedExternalScrcpySerial.Length > 0 && !deviceManager.Current.IsOnline(requestedExternalScrcpySerial))
            {
                externalScrcpyClosedByUser = false;
                ResetExternalScrcpyRetry();
            }
            if (currentLogSerial.Length > 0 && !IsAnyDeviceOnline(currentLogSerial)) StopLog();
            if (currentRecordingSerial.Length > 0 && !deviceManager.Current.IsOnline(currentRecordingSerial))
            {
                if (scrcpyRecording)
                {
                    Dictionary<string, object> stopped = StopRecording();
                    if (!JsonUtil.BoolValue(stopped.ContainsKey("ok") ? stopped["ok"] : null, false))
                        NotifyRecordingInterrupted(currentRecordingSerial, "录屏已中断",
                            Value(stopped, "message", "设备已断开，录屏未能完成封装"), false);
                }
                else
                {
                    lock (gate)
                    {
                        // adb screenrecord 录制的视频文件仍在手机端；停止本地拉流传输并保留路径，待设备重连后支持保存。
                        try { if (recordingProcess != null && !HasExited(recordingProcess)) recordingProcess.Kill(); } catch { }
                    }
                    NotifyRecordingInterrupted(currentRecordingSerial, "录屏已中断",
                        "设备已断开，重新连接后可以保留已录制视频", true);
                }
            }
            Dictionary<string, object> monitor = phoneMonitor.GetState();
            if (JsonUtil.BoolValue(monitor["active"], false) && !IsAnyDeviceOnline(Value(monitor, "device")))
            {
                Dictionary<string, object> saved = phoneMonitor.StopForDisconnect();
                if (!JsonUtil.BoolValue(saved["ok"], false))
                    NativeLog.Write("phone monitor disconnect archive failed: " + Value(saved, "message"));
            }
        }

        private bool IsAirPlayMirrorReady(string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return false;
            lock (gate)
            {
                return airPlaySession != null && airPlaySession.State.Active && airPlaySession.State.Ready &&
                    String.Equals(airPlaySession.State.Serial, serial, StringComparison.OrdinalIgnoreCase);
            }
        }

        private bool IsIosLogOnlyActive(string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return false;
            lock (gate)
            {
                return String.Equals(iosLogOnlySerial, serial, StringComparison.OrdinalIgnoreCase);
            }
        }

        private void ClearIosLogOnly(string serial)
        {
            lock (gate)
            {
                if (String.IsNullOrWhiteSpace(serial) ||
                    String.Equals(iosLogOnlySerial, serial, StringComparison.OrdinalIgnoreCase))
                {
                    iosLogOnlySerial = "";
                }
            }
        }

        internal Dictionary<string, object> GetIosHotspotStatus(string serial, bool autoStart)
        {
            serial = (serial ?? "").Trim();
            if (!IsIosDevice(serial) || !iosDeviceManager.IsOnline(serial))
            {
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "supported", true },
                    { "active", false },
                    { "ssid", "" },
                    { "band", "" },
                    { "wifi_qr", "" },
                    { "client_count", 0 },
                    { "ios_client_count", 0 },
                    { "matched", false },
                    { "match_reason", "device_offline" },
                    { "matched_ip", "" },
                    { "serial", serial },
                    { "log_only", false },
                    { "mirror_ready", false },
                    { "message", "iOS 设备未连接或尚未信任此电脑" },
                    { "error", "" }
                };
            }
            string wifiMac;
            string deviceName;
            iosDeviceManager.GetDeviceNetworkIdentity(serial, out wifiMac, out deviceName);
            List<string> networkIps = IosUsbmuxClient.ListNetworkDeviceIpv4s(serial, 1200);
            Dictionary<string, object> status = hotspotService.GetStatus(wifiMac, deviceName, autoStart, networkIps);
            status["serial"] = serial;
            status["log_only"] = IsIosLogOnlyActive(serial);
            status["mirror_ready"] = IsAirPlayMirrorReady(serial);
            return status;
        }

        internal Dictionary<string, object> SetIosLogOnlyMode(string serial, bool enabled)
        {
            serial = (serial ?? "").Trim();
            try
            {
                lock (deviceLifecycleGate)
                {
                    if (!enabled)
                    {
                        ClearIosLogOnly(serial);
                        Dictionary<string, object> currentMonitor = phoneMonitor.GetState();
                        if (JsonUtil.BoolValue(currentMonitor["active"], false) &&
                            String.Equals(Value(currentMonitor, "device"), serial, StringComparison.OrdinalIgnoreCase) &&
                            !IsAirPlayMirrorReady(serial))
                        {
                            phoneMonitor.StopForDisconnect();
                        }
                        return new Dictionary<string, object>
                        {
                            { "ok", true },
                            { "serial", serial },
                            { "log_only", false },
                            { "message", "已切换回屏幕镜像引导" },
                            { "monitor", phoneMonitor.GetState() }
                        };
                    }

                    if (!IsIosDevice(serial) || !iosDeviceManager.IsOnline(serial))
                        return Result(false, "iOS 设备未连接或尚未信任此电脑");

                    lock (gate) { iosLogOnlySerial = serial; }

                    string displayName = String.Equals(serial, preferredMonitorSerial, StringComparison.OrdinalIgnoreCase)
                        ? preferredMonitorName : "";
                    if (String.IsNullOrWhiteSpace(displayName))
                    {
                        AdbDeviceSnapshot snapshot = BuildCombinedSnapshot(deviceManager.Current);
                        Dictionary<string, object> matched = snapshot.Devices.FirstOrDefault(
                            item => String.Equals(Value(item, "serial"), serial, StringComparison.OrdinalIgnoreCase));
                        if (matched != null)
                            displayName = (Value(matched, "manufacturer") + " " + Value(matched, "model").Replace('_', ' ')).Trim();
                    }
                    if (String.IsNullOrWhiteSpace(displayName))
                    {
                        string unusedMac;
                        string usbName;
                        if (iosDeviceManager.GetDeviceNetworkIdentity(serial, out unusedMac, out usbName) && !String.IsNullOrWhiteSpace(usbName))
                            displayName = usbName;
                        else
                            displayName = "iPhone";
                    }

                    preferredMonitorSerial = serial;
                    preferredMonitorName = displayName;
                    Dictionary<string, object> monitor = phoneMonitor.GetState();
                    bool alreadyRunningForDevice = JsonUtil.BoolValue(monitor["active"], false) &&
                        String.Equals(Value(monitor, "device"), serial, StringComparison.OrdinalIgnoreCase) &&
                        JsonUtil.BoolValue(monitor["capture_healthy"], false);
                    if (!alreadyRunningForDevice)
                    {
                        if (JsonUtil.BoolValue(monitor["active"], false))
                        {
                            Dictionary<string, object> stopped = phoneMonitor.StopForDisconnect();
                            if (!JsonUtil.BoolValue(stopped["ok"], false))
                            {
                                ClearIosLogOnly(serial);
                                return stopped;
                            }
                        }
                        Dictionary<string, object> started = StartMonitorCore(serial, displayName, monitorPackages);
                        if (!JsonUtil.BoolValue(started["ok"], false))
                        {
                            ClearIosLogOnly(serial);
                            return started;
                        }
                    }

                    return new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "serial", serial },
                        { "log_only", true },
                        { "message", "已进入仅抓日志模式，正在通过 USB 抓取 iOS 日志" },
                        { "monitor", phoneMonitor.GetState() }
                    };
                }
            }
            finally { QueueTaskStateChanged(); }
        }

        private void EnsureAutomaticMonitor()
        {
            if (assetMode || !automaticMonitorEnabled) return;
            Dictionary<string, object> monitor = phoneMonitor.GetState();
            if (JsonUtil.BoolValue(monitor["stopping"], false)) return;
            if (JsonUtil.BoolValue(monitor["active"], false))
            {
                if (JsonUtil.BoolValue(monitor["capture_healthy"], false)) return;
                Dictionary<string, object> saved = phoneMonitor.StopForDisconnect();
                if (!JsonUtil.BoolValue(saved["ok"], false)) return;
            }
            AdbDeviceSnapshot snapshot = BuildCombinedSnapshot(deviceManager.Current);
            Dictionary<string, object> target = snapshot.Devices
                .Where(device => Value(device, "state") == "device")
                .OrderByDescending(device => String.Equals(Value(device, "serial"), preferredMonitorSerial, StringComparison.OrdinalIgnoreCase))
                .FirstOrDefault();
            if (target == null) return;
            string targetSerial = Value(target, "serial");
            bool isIos = String.Equals(Value(target, "platform"), "ios", StringComparison.OrdinalIgnoreCase);
            // iOS 监听默认与屏幕镜像就绪时机对齐；若用户主动开启了「仅抓日志」模式，则直接启动纯 USB syslog 采集。
            if (isIos && !IsAirPlayMirrorReady(targetSerial) && !IsIosLogOnlyActive(targetSerial))
            {
                automaticMonitorError = "";
                return;
            }
            if (!isIos)
                ApplyCachedDeviceDetails(target);
            string name = String.Equals(targetSerial, preferredMonitorSerial, StringComparison.OrdinalIgnoreCase)
                ? preferredMonitorName : "";
            if (String.IsNullOrWhiteSpace(name))
                name = (Value(target, "manufacturer") + " " + Value(target, "model").Replace('_', ' ')).Trim();
            Dictionary<string, object> result = StartMonitorCore(targetSerial, name, monitorPackages);
            string error = JsonUtil.BoolValue(result["ok"], false) ? "" : Value(result, "message");
            if (error.Length > 0 && error != automaticMonitorError)
                NativeLog.Write("automatic phone monitor deferred serial=" + targetSerial + " reason=" + error);
            automaticMonitorError = error;
        }

        internal Dictionary<string, object> GetLogApplications(string serial,
            IDictionary<string, string> configuredNames)
        {
            if (IsIosDevice(serial)) return iosDeviceManager.GetLogApplications(serial, configuredNames);
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;

            CommandResult result = Run(executable,
                DeviceArgs(serial, "shell pm list packages -3"), 15000);
            if (result.TimedOut) return Result(false, "读取手机应用列表超时");
            if (result.ExitCode != 0) return Result(false, Message(result, "无法读取手机应用列表"));

            string[] packages = Regex.Matches(result.Output ?? "", @"(?m)^package:([^\s]+)\s*$")
                .Cast<Match>()
                .Select(match => match.Groups[1].Value.Trim())
                .Where(packageName => Regex.IsMatch(packageName, @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$"))
                .Where(IsTestPackage)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(packageName => packageName, StringComparer.OrdinalIgnoreCase)
                .ToArray();
            CommandResult launcherResult = Run(executable, DeviceArgs(serial,
                "shell cmd package query-activities --brief --components -a android.intent.action.MAIN " +
                "-c android.intent.category.LAUNCHER"), 10000);
            if (!launcherResult.TimedOut && launcherResult.ExitCode == 0)
            {
                HashSet<string> launcherPackages = new HashSet<string>(Regex.Matches(
                    launcherResult.Output ?? "", @"(?m)^([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)/")
                    .Cast<Match>()
                    .Select(match => match.Groups[1].Value), StringComparer.OrdinalIgnoreCase);
                if (launcherPackages.Count > 0)
                    packages = packages.Where(launcherPackages.Contains).ToArray();
            }
            Dictionary<string, object>[] applications = new Dictionary<string, object>[packages.Length];
            Parallel.For(0, packages.Length, new ParallelOptions { MaxDegreeOfParallelism = 3 }, index =>
            {
                string packageName = packages[index];
                string name = "";
                bool configured = configuredNames != null &&
                    configuredNames.TryGetValue(packageName, out name) &&
                    !String.IsNullOrWhiteSpace(name);
                if (!configured) name = ResolveApplicationLabel(executable, serial, packageName);
                bool resolved = !String.IsNullOrWhiteSpace(name) &&
                    !String.Equals(name, packageName, StringComparison.OrdinalIgnoreCase);
                applications[index] = new Dictionary<string, object>
                {
                    { "name", resolved ? name : packageName },
                    { "package", packageName },
                    { "name_resolved", resolved }
                };
            });

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "apps", applications }
            };
        }

        private string ResolveApplicationLabel(string executable, string serial, string packageName)
        {
            string cacheKey = serial + "|" + packageName;
            lock (gate)
            {
                string cached;
                if (applicationLabelCache.TryGetValue(cacheKey, out cached)) return cached;
            }

            string label = packageName;
            try
            {
                string aapt = EnsureAapt();
                if (!String.IsNullOrWhiteSpace(aapt))
                {
                    CommandResult paths = Run(executable,
                        DeviceArgs(serial, "shell pm path " + Quote(packageName)), 5000);
                    string remoteApk = Regex.Matches(paths.Output ?? "", @"(?m)^package:(/[^\r\n]+\.apk)\s*$")
                        .Cast<Match>()
                        .Select(match => match.Groups[1].Value.Trim())
                        .FirstOrDefault(path => path.EndsWith("/base.apk", StringComparison.OrdinalIgnoreCase)) ?? "";
                    if (remoteApk.Length > 0 && !Regex.IsMatch(remoteApk, @"\s"))
                        label = ReadApplicationLabel(executable, aapt, serial, remoteApk, packageName);
                }
            }
            catch (Exception exception)
            {
                NativeLog.Write("application label lookup failed package=" + packageName + " error=" + exception.Message);
            }
            if (String.IsNullOrWhiteSpace(label)) label = packageName;
            lock (gate) applicationLabelCache[cacheKey] = label;
            return label;
        }

        private string ReadApplicationLabel(string executable, string aaptExecutable, string serial, string remoteApk,
            string fallback)
        {
            string temporaryDirectory = Path.Combine(Path.GetTempPath(), "Iris", "AppLabels",
                Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temporaryDirectory);
            try
            {
                string manifest = Path.Combine(temporaryDirectory, "AndroidManifest.xml");
                string resources = Path.Combine(temporaryDirectory, "resources.arsc");
                if (!ExtractRemoteApkEntry(executable, serial, remoteApk, "AndroidManifest.xml", manifest) ||
                    !ExtractRemoteApkEntry(executable, serial, remoteApk, "resources.arsc", resources))
                    return fallback;

                string minimalApk = Path.Combine(temporaryDirectory, "package.apk");
                using (ZipArchive archive = ZipFile.Open(minimalApk, ZipArchiveMode.Create))
                {
                    archive.CreateEntryFromFile(manifest, "AndroidManifest.xml", CompressionLevel.NoCompression);
                    archive.CreateEntryFromFile(resources, "resources.arsc", CompressionLevel.NoCompression);
                }
                CommandResult badging = Run(aaptExecutable, "dump badging " + Quote(minimalApk), 10000);
                if (badging.TimedOut || badging.ExitCode != 0) return fallback;
                Match match = Regex.Match(badging.Output ?? "", @"(?m)^application-label:'(.*)'\s*$");
                if (!match.Success) return fallback;
                string label = match.Groups[1].Value.Replace("\\'", "'").Trim();
                return label.Length > 0 && label.Length <= 120 && !Regex.IsMatch(label, @"[\r\n\t]")
                    ? label
                    : fallback;
            }
            finally
            {
                try { Directory.Delete(temporaryDirectory, true); } catch { }
            }
        }

        private static bool ExtractRemoteApkEntry(string executable, string serial, string remoteApk,
            string entryName, string destination)
        {
            ProcessStartInfo info = new ProcessStartInfo(executable,
                DeviceArgs(serial, "exec-out unzip -p " + remoteApk + " " + entryName))
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            using (Process process = new Process { StartInfo = info })
            {
                process.Start();
                using (FileStream output = File.Create(destination))
                    process.StandardOutput.BaseStream.CopyTo(output);
                string error = process.StandardError.ReadToEnd();
                if (!process.WaitForExit(10000))
                {
                    try { process.Kill(); } catch { }
                    return false;
                }
                if (process.ExitCode != 0 && error.Length > 0)
                    NativeLog.Write("APK resource extraction failed: " + error.Trim());
                return process.ExitCode == 0 && new FileInfo(destination).Length > 0;
            }
        }

        internal bool IsRecording(string serial)
        {
            if (Volatile.Read(ref disposed) != 0 || String.IsNullOrWhiteSpace(serial) ||
                !deviceManager.Current.IsOnline(serial)) return false;
            lock (gate)
            {
                if (!recordingStopRequested && String.Equals(recordingSerial, serial, StringComparison.OrdinalIgnoreCase) &&
                    recordingProcess != null && !HasExited(recordingProcess)) return true;
            }
            return phoneMonitor.IsRecording(serial);
        }

        private void QueueTaskStateChanged()
        {
            if (Volatile.Read(ref disposed) == 0 && taskStatePublisher != null) taskStatePublisher.Request();
        }

        internal object GetState() { return taskStatePublisher.Read(); }

        internal bool HasCaptureInProgress()
        {
            Dictionary<string, object> monitor = phoneMonitor.GetState();
            lock (gate)
            {
                RefreshLogState();
                return logProcess != null || iosLogThread != null || recordingSerial.Length > 0 ||
                    new[] { "active", "pending", "stopping" }.Any(key =>
                    {
                        object value;
                        return monitor.TryGetValue(key, out value) && JsonUtil.BoolValue(value, false);
                    });
            }
        }

        private Dictionary<string, object> ReadTaskState()
        {
            Dictionary<string, object> external = GetExternalScrcpyState();
            Dictionary<string, object> monitorState = phoneMonitor.GetState();
            lock (gate)
            {
                RefreshLogState();
                bool recordingRunning = recordingProcess != null && !HasExited(recordingProcess);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "external_scrcpy", external },
                    { "adb_available", !String.IsNullOrWhiteSpace(EnsureAdb()) },
                    { "output_dir", outputDirectory },
                    { "log", new Dictionary<string, object>
                        {
                            { "active", logProcess != null || iosLogThread != null },
                            { "device", logSerial },
                            { "target_package", logTargetPackage },
                            { "path", (logProcess != null || iosLogThread != null) ? logPath : lastLogPath },
                            { "started_at", (logProcess != null || iosLogThread != null) ? logStartedAt.ToString("HH:mm:ss") : "" }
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
                    { "monitor", monitorState },
                    { "ios_log_only_serial", iosLogOnlySerial }
                };
            }
        }

        internal Dictionary<string, object> GetEnvironmentStatus()
        {
            string currentAdb = toolProvider.FindAdb();
            string currentScrcpy = toolProvider.FindScrcpy();
            lock (toolPathGate)
            {
                adbPath = currentAdb;
                scrcpyPath = currentScrcpy;
            }
            string ffmpeg = phoneMonitor.FindFfmpeg();
            bool scrcpyManaged = managedTools.IsManagedPath("scrcpy", currentScrcpy);
            string scrcpyVersion = scrcpyManaged ? managedTools.ReadInstalledVersion("scrcpy") : "";
            bool ffmpegManaged = managedTools.IsManagedPath("ffmpeg", ffmpeg);
            string ffmpegVersion = ffmpegManaged ? managedTools.ReadInstalledVersion("ffmpeg") : "";
            bool iosPatchInstalled = iosPatchService.IsInstalled;
            string iosPatchExe = iosPatchService.FindExecutable();
            string iosPatchVersion = iosPatchInstalled ? iosPatchService.ReadInstalledVersion() : "";
            List<object> tools = new List<object>
            {
                EnvironmentToolState("adb", "ADB", currentAdb),
                EnvironmentToolState("scrcpy", "scrcpy", currentScrcpy, scrcpyManaged, scrcpyVersion),
                EnvironmentToolState("ffmpeg", "FFmpeg", ffmpeg, ffmpegManaged, ffmpegVersion),
                new Dictionary<string, object>
                {
                    { "key", "ios_patch" },
                    { "name", "iOS 扩展补丁包" },
                    { "available", iosPatchInstalled },
                    { "path", iosPatchInstalled ? ((iosPatchVersion.Length > 0 ? "v" + iosPatchVersion + " · " : "") + iosPatchExe) : "" },
                    { "installing", false },
                    { "error", iosPatchInstalled ? "" : "未安装" },
                    { "uninstallable", iosPatchInstalled },
                    { "version", iosPatchVersion }
                }
            };
            if (iosPatchInstalled)
            {
                string iosDetail;
                string iosError;
                bool iosAvailable = IosUsbmuxClient.IsServiceAvailable(out iosDetail, out iosError);
                tools.Add(new Dictionary<string, object>
                {
                    { "key", "apple_mobile_device" },
                    { "name", "Apple USB 驱动服务" },
                    { "available", iosAvailable },
                    { "path", iosDetail ?? "" },
                    { "installing", false },
                    { "error", iosError ?? "" }
                });
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "winget_available", toolProvider.InstallerAvailable },
                { "installer_available", toolProvider.InstallerAvailable },
                { "ios_patch_installed", iosPatchInstalled },
                { "tools", tools.ToArray() }
            };
        }

        internal Dictionary<string, object> GetIosPatchStatus(bool checkRemote = true)
        {
            return iosPatchService.GetStatus(checkRemote);
        }

        internal Dictionary<string, object> InstallIosPatch()
        {
            Dictionary<string, object> result = iosPatchService.Install(delegate
            {
                // 若正在升级旧版补丁，先停掉运行中的 AirPlay 进程以解除文件占用
                StopActiveAirPlaySession();
            }, PublishEnvironmentInstallProgress);
            if (JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
            {
                if (deviceTrackingStarted)
                {
                    iosDeviceManager.Start();
                    iosDeviceManager.RefreshNow();
                }
                OnDeviceSnapshotChanged(deviceManager.Current);
                QueueDeviceReconciliation();
            }
            return result;
        }

        internal Dictionary<string, object> UninstallIosPatch()
        {
            Dictionary<string, object> result = iosPatchService.Uninstall(delegate
            {
                StopAllIosRuntimeTasks();
            });
            if (JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
            {
                OnDeviceSnapshotChanged(deviceManager.Current);
                QueueTaskStateChanged();
            }
            return result;
        }

        private void StopActiveAirPlaySession()
        {
            AirPlayMirrorSession active = null;
            lock (gate)
            {
                active = airPlaySession;
                airPlaySession = null;
            }
            if (active != null)
            {
                try { active.Dispose(); } catch { }
            }
            phoneMonitor.StopExternalVideoRing();
        }

        private void StopAllIosRuntimeTasks()
        {
            lock (deviceLifecycleGate)
            {
                Dictionary<string, object> monitor = phoneMonitor.GetState();
                string monitorSerial = Value(monitor, "device");
                if (JsonUtil.BoolValue(monitor["active"], false) &&
                    iosDeviceManager != null && iosDeviceManager.HasDevice(monitorSerial))
                {
                    try { phoneMonitor.StopForDisconnect(); } catch { }
                }
                bool stopIosLog = false;
                lock (gate)
                {
                    stopIosLog = iosLogThread != null;
                }
                if (stopIosLog)
                {
                    try { StopLog(); } catch { }
                }
                StopActiveAirPlaySession();
                ClearIosLogOnly("");
                if (iosDeviceManager != null)
                {
                    iosDeviceManager.Stop();
                }
            }
        }

        internal Dictionary<string, object> InstallEnvironmentTool(string tool)
        {
            tool = (tool ?? "").Trim().ToLowerInvariant();
            if (tool == "adb")
                return Result(false, "ADB 不支持单独安装，请安装 scrcpy 或配置本机 ADB");
            if (tool == "ios_patch" || tool == "ios_airplay")
            {
                return InstallIosPatch();
            }
            if (tool == "apple_mobile_device")
            {
                string detail;
                string error;
                if (IosUsbmuxClient.IsServiceAvailable(out detail, out error))
                    return Result(true, "Apple USB 驱动服务已就绪", detail);

                bool driverSourceUnavailable;
                Dictionary<string, object> driverResult = managedTools.InstallAppleMobileDeviceDriver(
                    out driverSourceUnavailable, PublishEnvironmentInstallProgress);
                if (JsonUtil.BoolValue(driverResult.ContainsKey("ok") ? driverResult["ok"] : null, false))
                {
                    if (iosPatchService.IsInstalled && deviceTrackingStarted)
                    {
                        iosDeviceManager.Start();
                        iosDeviceManager.RefreshNow();
                    }
                    OnDeviceSnapshotChanged(deviceManager.Current);
                    QueueDeviceReconciliation();
                    QueueTaskStateChanged();
                    return driverResult;
                }
                if (!driverSourceUnavailable)
                    return driverResult;

                try
                {
                    desktop.OpenTarget("ms-windows-store://pdp/?productid=9NP83LWLPZ9K");
                    return Result(true, "内网驱动服务暂不可达，已打开 Microsoft Store「Apple 设备」安装页");
                }
                catch (Exception exception)
                {
                    return Result(false, Value(driverResult, "message", "无法打开 Microsoft Store：" + exception.Message));
                }
            }
            string packageId = toolProvider.PackageName(tool);
            if (packageId.Length == 0) return Result(false, "不支持的环境工具");

            string existing = tool == "scrcpy" ? toolProvider.FindScrcpy() : toolProvider.FindFfmpeg();
            if (existing.Length > 0) return Result(true, "工具已经安装", existing);

            if (ManagedToolPackService.IsSupportedTool(tool))
            {
                bool sourceUnavailable;
                Dictionary<string, object> managedResult = managedTools.Install(tool, delegate
                {
                    StopTasksUsingManagedTool(tool);
                }, out sourceUnavailable, PublishEnvironmentInstallProgress);
                if (JsonUtil.BoolValue(managedResult.ContainsKey("ok") ? managedResult["ok"] : null, false))
                {
                    InvalidateToolPathCache();
                    OnDeviceSnapshotChanged(deviceManager.Current);
                    QueueDeviceReconciliation();
                    QueueTaskStateChanged();
                    return managedResult;
                }
                if (!sourceUnavailable || !toolProvider.InstallerAvailable)
                    return managedResult;
            }

            lock (gate)
            {
                string recheck = tool == "scrcpy" ? toolProvider.FindScrcpy() : toolProvider.FindFfmpeg();
                if (recheck.Length > 0) return Result(true, "工具已经安装", recheck);
                if (!toolProvider.InstallerAvailable)
                    return Result(false, toolProvider.InstallerUnavailableMessage);
                try
                {
                    Process process = toolProvider.LaunchInstaller(tool, outputDirectory);
                    if (process == null) return Result(false, "无法打开安装命令行");
                    NativeLog.Write("environment install started tool=" + tool + " pid=" + process.Id);
                    return Result(true, "已打开 " + packageId + " 安装命令行");
                }
                catch (Exception exception)
                {
                    return Result(false, "无法打开安装命令行：" + exception.Message);
                }
            }
        }

        internal Dictionary<string, object> UninstallEnvironmentTool(string tool)
        {
            tool = (tool ?? "").Trim().ToLowerInvariant();
            if (tool == "ios_patch" || tool == "ios_airplay")
                return UninstallIosPatch();
            if (!ManagedToolPackService.IsSupportedTool(tool))
                return Result(false, "不支持卸载该环境工具");
            if (!managedTools.IsInstalled(tool))
                return Result(false, "当前工具为系统已有安装，不支持从 Iris 卸载");

            Dictionary<string, object> result = managedTools.Uninstall(tool, delegate
            {
                StopTasksUsingManagedTool(tool);
            });
            if (JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
            {
                InvalidateToolPathCache();
                OnDeviceSnapshotChanged(deviceManager.Current);
                QueueTaskStateChanged();
            }
            return result;
        }

        private void InvalidateToolPathCache()
        {
            lock (toolPathGate)
            {
                adbPath = "";
                scrcpyPath = "";
            }
        }

        private void StopTasksUsingManagedTool(string tool)
        {
            lock (deviceLifecycleGate)
            {
                if (String.Equals(tool, "scrcpy", StringComparison.OrdinalIgnoreCase))
                {
                    StopMirrorCore("", true);
                    StopExternalScrcpyCore(true);
                    bool stopRec = false;
                    lock (gate) { stopRec = recordingSerial.Length > 0 && recordingUsesScrcpy; }
                    if (stopRec)
                    {
                        try { StopRecordingCore(); } catch { }
                    }
                    Dictionary<string, object> monitor = phoneMonitor.GetState();
                    string monitorSerial = Value(monitor, "device");
                    if (JsonUtil.BoolValue(monitor["active"], false) && !IsIosDevice(monitorSerial))
                    {
                        try { phoneMonitor.StopForDisconnect(); } catch { }
                    }
                }
                else if (String.Equals(tool, "ffmpeg", StringComparison.OrdinalIgnoreCase))
                {
                    Dictionary<string, object> monitor = phoneMonitor.GetState();
                    if (JsonUtil.BoolValue(monitor["active"], false))
                    {
                        try { phoneMonitor.StopForDisconnect(); } catch { }
                    }
                    try { phoneMonitor.StopExternalVideoRing(); } catch { }
                }
            }
        }

        internal Dictionary<string, object> InstallApk(string serial, string apkPath)
        {
            if (IsIosDevice(serial)) return Result(false, "iOS 设备暂不支持安装测试包");
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            if (String.IsNullOrWhiteSpace(apkPath) || !File.Exists(apkPath))
                return Result(false, "测试包文件不存在");
            if (!String.Equals(Path.GetExtension(apkPath), ".apk", StringComparison.OrdinalIgnoreCase))
                return Result(false, "仅支持安装 APK 文件");
            CommandResult result = Run(executable, DeviceArgs(serial, "install -r -d " + Quote(apkPath)), 120000);
            if (result.TimedOut) return Result(false, "安装测试包超时");
            if (result.ExitCode != 0 || !Regex.IsMatch(result.Output ?? "", @"(?m)^Success\s*$"))
                return Result(false, Message(result, "安装测试包失败，请检查设备连接和安装授权"));
            lock (gate)
            {
                DeviceDetails cached;
                if (deviceDetailsCache.TryGetValue(serial, out cached))
                {
                    cached.Versions = new Dictionary<string, CachedAppVersion>();
                    cached.InstalledNeewerPackages = null;
                    cached.InstalledPackagesExpires = DateTime.MinValue;
                }
            }
            return Result(true, "测试包安装成功", apkPath);
        }

        private static Dictionary<string, object> EnvironmentToolState(string key, string name, string path,
            bool uninstallable = false, string version = "")
        {
            bool available = !String.IsNullOrWhiteSpace(path);
            string displayPath = available && !String.IsNullOrWhiteSpace(version)
                ? "v" + version.Trim() + " · " + path
                : (path ?? "");
            return new Dictionary<string, object>
            {
                { "key", key }, { "name", name }, { "available", available },
                { "path", displayPath }, { "installing", false }, { "error", "" },
                { "uninstallable", available && uninstallable },
                { "version", version ?? "" }
            };
        }

        // 自动操作不携带连接编号。资产模式只接受用户点击时对应的同一次连接。
        private bool CanStartDeviceTool(string serial, long manualRevision)
        {
            return manualRevision == 0 ? !assetMode :
                assetMode && manualRevision > 0 && AnyConnectionRevisionOf(serial) == manualRevision;
        }

        internal Dictionary<string, object> StartMonitor(string serial, string deviceName, IEnumerable<string> packages, long manualRevision = 0)
        {
            lock (deviceLifecycleGate)
            {
                if (!IsIosDevice(serial))
                {
                    string executable;
                    Dictionary<string, object> validation = ValidateDevice(serial, out executable);
                    if (validation != null) return validation;
                }
                else if (!iosDeviceManager.IsOnline(serial))
                {
                    return Result(false, "iOS 设备未连接或尚未信任此电脑");
                }
                if (!CanStartDeviceTool(serial, manualRevision)) return Result(false, "设备连接或监听模式已变化");
                preferredMonitorSerial = serial;
                preferredMonitorName = deviceName;
                monitorPackages = (packages ?? new string[0]).ToArray();
                Dictionary<string, object> monitor = phoneMonitor.GetState();
                if (JsonUtil.BoolValue(monitor["active"], false))
                {
                    if (Value(monitor, "device") == serial && JsonUtil.BoolValue(monitor["capture_healthy"], false))
                        return monitor;
                    Dictionary<string, object> saved = phoneMonitor.StopForDisconnect();
                    if (!JsonUtil.BoolValue(saved["ok"], false)) return saved;
                }
                if (manualRevision <= 0 && IsIosDevice(serial) && !IsAirPlayMirrorReady(serial) && !IsIosLogOnlyActive(serial))
                    return Result(false, "等待 iPhone 屏幕镜像连接后自动开始监听");
                return StartMonitorCore(serial, deviceName, monitorPackages);
            }
        }

        private Dictionary<string, object> StartMonitorCore(string serial, string deviceName, IEnumerable<string> packages)
        {
            if (IsIosDevice(serial))
            {
                if (!iosDeviceManager.IsOnline(serial))
                    return Result(false, "iOS 设备未连接或尚未信任此电脑");
                lock (gate)
                {
                    if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
                    RefreshLogState();
                    if (logProcess != null || iosLogThread != null || recordingSerial.Length > 0)
                        return Result(false, "请先停止当前日志抓取或屏幕录制任务");
                }
                string targetSerial = serial;
                List<IosInstalledApp> iosApps = iosDeviceManager.GetInstalledAppsSnapshot(targetSerial);
                string iosOsVersion = iosDeviceManager.GetDeviceOsVersion(targetSerial);
                return phoneMonitor.StartIos(serial, deviceName, iosDeviceManager.ConnectionRevisionOf(serial),
                    delegate(Action<string> onLine, Action<string> onErr, ManualResetEvent stopEvt)
                    {
                        return iosDeviceManager.StartSyslogCapture(targetSerial, onLine, onErr, stopEvt);
                    }, iosApps, iosOsVersion);
            }
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            lock (gate)
            {
                if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
                RefreshLogState();
                if (logProcess != null || iosLogThread != null || recordingSerial.Length > 0)
                    return Result(false, "请先停止当前日志抓取或屏幕录制任务");
            }
            return phoneMonitor.Start(serial, deviceName, packages, deviceManager.Current.ConnectionRevisionOf(serial));
        }

        internal Dictionary<string, object> StopMonitor(string serial = "", long manualRevision = 0)
        {
            lock (deviceLifecycleGate)
            {
                if (serial.Length > 0)
                {
                    if (manualRevision <= 0 || !CanStartDeviceTool(serial, manualRevision) ||
                        Value(phoneMonitor.GetState(), "device") != serial) return Result(false, "监听设备已变化");
                    return phoneMonitor.StopForDisconnect();
                }
                Dictionary<string, object> stopped = phoneMonitor.Stop();
                // 返回的会话快照归本次提单报告独占，同时立即为已连接设备重启新一轮后台监听采集。
                EnsureAutomaticMonitor();
                return stopped;
            }
        }
        internal Dictionary<string, object> DiscardMonitor(string sessionId) { return phoneMonitor.Discard(sessionId); }
        internal Dictionary<string, object> ConfirmMonitorBug(string sessionId) { return phoneMonitor.ConfirmBug(sessionId); }
        internal Dictionary<string, object> KeepMonitor(string sessionId) { return phoneMonitor.Keep(sessionId); }
        internal Dictionary<string, object> SubmitMonitorAiAnalysis(string sessionId, double defectSecond,
            int videoRadius, string promptTitle, string systemPrompt, string additionalContext,
            string previousSubmissionId, IEnumerable<Dictionary<string, object>> supplementalImages,
            string annotatedScreenshotData, string zentaoToken, bool echo = true, bool includeDefectFrame = true,
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            return phoneMonitor.SubmitAiAnalysis(sessionId, defectSecond, videoRadius, promptTitle,
                systemPrompt, additionalContext, previousSubmissionId, supplementalImages,
                annotatedScreenshotData, zentaoToken, echo, includeDefectFrame, testVersion, osVersion,
                submitter, submitterStatsEndpoints);
        }

        internal Dictionary<string, object> GetMonitorAnalysis(string submissionId, string analysisEndpoint = "")
        {
            return phoneMonitor.GetAnalysisStatus(submissionId, analysisEndpoint);
        }

        internal Dictionary<string, object> ConfirmMonitorAnalysis(string submissionId, string action,
            string requestId, int analysisRevision, string remark, string zentaoToken,
            string analysisEndpoint = "", IEnumerable<string> editedSteps = null,
            string editedActualResult = null, string editedExpectedResult = null,
            Dictionary<string, object> editedPrecondition = null)
        {
            return phoneMonitor.ConfirmAnalysis(submissionId, action, requestId, analysisRevision,
                remark, zentaoToken, requestedEndpoint: analysisEndpoint,
                editedSteps: editedSteps, editedActualResult: editedActualResult,
                editedExpectedResult: editedExpectedResult, editedPrecondition: editedPrecondition);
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

        internal Dictionary<string, object> SubmitLogRecordAiAnalysis(string serial, string recordId,
            double defectSecond, int videoRadius, string promptTitle, string systemPrompt,
            string additionalContext, string previousSubmissionId,
            IEnumerable<Dictionary<string, object>> supplementalImages, string annotatedScreenshotData,
            string zentaoToken, bool echo = true, bool includeDefectFrame = true,
            string testVersion = "", string osVersion = "",
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            return phoneMonitor.SubmitLogRecordAiAnalysis(serial, recordId, ActiveLogPath(), defectSecond,
                videoRadius, promptTitle, systemPrompt, additionalContext, previousSubmissionId,
                supplementalImages, annotatedScreenshotData, zentaoToken, echo, includeDefectFrame,
                testVersion, osVersion, submitter, submitterStatsEndpoints);
        }

        internal Dictionary<string, object> SubmitScreenshotAiAnalysis(string screenshotPath,
            string promptTitle, string systemPrompt, string additionalContext,
            IEnumerable<Dictionary<string, object>> supplementalImages, string zentaoToken,
            bool echo = true,
            SubmissionSubmitterProfile submitter = null, IEnumerable<string> submitterStatsEndpoints = null)
        {
            return phoneMonitor.SubmitScreenshotAiAnalysis(screenshotPath, promptTitle, systemPrompt,
                additionalContext, supplementalImages, zentaoToken, echo, submitter, submitterStatsEndpoints);
        }

        internal Dictionary<string, object> StartMirror(string serial, Action<ScrcpyVideoPacket> packetReceived,
            Action<ScrcpyStreamState> stateChanged, long manualRevision = 0)
        {
            lock (deviceLifecycleGate)
            {
                if (!CanStartDeviceTool(serial, manualRevision)) return Result(false, "设备连接或投屏模式已变化");
                return StartMirrorCore(serial, packetReceived, stateChanged);
            }
        }

        private Dictionary<string, object> StartMirrorCore(string serial, Action<ScrcpyVideoPacket> packetReceived,
            Action<ScrcpyStreamState> stateChanged)
        {
            if (IsIosDevice(serial))
            {
                if (!iosDeviceManager.IsOnline(serial))
                    return Result(false, "iOS 设备未连接或尚未信任此电脑");
                StopExternalScrcpy();
                lock (gate)
                {
                    if (airPlaySession != null && airPlaySession.State.Active &&
                        String.Equals(airPlaySession.State.Serial, serial, StringComparison.OrdinalIgnoreCase))
                        return airPlaySession.State.ToDictionary(true);
                }
                string airPlayExe = AirPlayMirrorSession.FindExecutable(localDataDirectory);
                if (String.IsNullOrWhiteSpace(airPlayExe))
                    return Result(false, "未安装 iOS 扩展补丁包，请前往「设置 → 环境检测」下载安装");

                ScrcpyStreamSession oldAndroid = null;
                AirPlayMirrorSession oldAirPlay = null;
                AirPlayMirrorSession nextAirPlay;
                string targetSerial = serial;
                bool lastMirrorReady = false;
                lock (gate)
                {
                    oldAndroid = mirrorSession;
                    mirrorSession = null;
                    oldAirPlay = airPlaySession;
                    nextAirPlay = new AirPlayMirrorSession(airPlayExe, serial,
                        "Iris (" + Environment.MachineName + ")",
                        TrackChildProcess,
                        delegate(ScrcpyVideoPacket packet)
                        {
                            phoneMonitor.PushExternalVideoPacket(targetSerial, packet);
                            if (packetReceived != null) packetReceived(packet);
                        },
                        delegate(ScrcpyStreamState nextState)
                        {
                            bool isReady = nextState != null && nextState.Ready;
                            if (!isReady)
                                phoneMonitor.StopExternalVideoRing(targetSerial);
                            if (stateChanged != null) stateChanged(nextState);
                            if (isReady && !lastMirrorReady)
                            {
                                ClearIosLogOnly(targetSerial);
                                QueueDeviceReconciliation();
                                QueueTaskStateChanged();
                            }
                            lastMirrorReady = isReady;
                        });
                    airPlaySession = nextAirPlay;
                }
                if (oldAndroid != null) oldAndroid.Dispose();
                if (oldAirPlay != null) oldAirPlay.Dispose();
                try
                {
                    nextAirPlay.Start();
                    return nextAirPlay.State.ToDictionary(true);
                }
                catch (Exception exception)
                {
                    lock (gate) { if (airPlaySession == nextAirPlay) airPlaySession = null; }
                    try { nextAirPlay.Dispose(); } catch { }
                    return Result(false, "启动 AirPlay 投屏失败：" + exception.Message);
                }
            }
            StopExternalScrcpy();
            AirPlayMirrorSession previousAirPlay = null;
            lock (gate)
            {
                if (airPlaySession != null)
                {
                    previousAirPlay = airPlaySession;
                    airPlaySession = null;
                }
            }
            if (previousAirPlay != null)
            {
                previousAirPlay.Dispose();
                phoneMonitor.StopExternalVideoRing();
            }
            lock (gate)
            {
                if (mirrorSession != null && mirrorSession.State.Active && mirrorSession.State.Serial == serial)
                    return mirrorSession.State.ToDictionary(true);
            }

            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            string recorder = EnsureScrcpy();
            if (String.IsNullOrWhiteSpace(recorder))
                return Result(false, "未找到 scrcpy，请安装 scrcpy 并加入 PATH");

            ScrcpyStreamSession previous = null;
            ScrcpyStreamSession current;
            lock (gate)
            {
                if (mirrorSession != null && mirrorSession.State.Active && mirrorSession.State.Serial == serial)
                    return mirrorSession.State.ToDictionary(true);
                previous = mirrorSession;
                current = new ScrcpyStreamSession(executable, recorder, serial, TrackChildProcess,
                    packetReceived, stateChanged);
                mirrorSession = current;
            }
            if (previous != null) previous.Dispose();
            current.Start();
            return current.State.ToDictionary(true);
        }

        internal Dictionary<string, object> StopMirror(string serial, bool keepIosAirPlay = false)
        {
            lock (deviceLifecycleGate) return StopMirrorCore(serial, keepIosAirPlay);
        }

        internal ScrcpyStreamState GetActiveAirPlayState(string serial)
        {
            lock (gate)
            {
                if (airPlaySession == null) return null;
                ScrcpyStreamState current = airPlaySession.State;
                if (!String.IsNullOrWhiteSpace(serial) &&
                    !String.Equals(current.Serial, serial, StringComparison.OrdinalIgnoreCase))
                    return null;
                return current;
            }
        }

        internal List<ScrcpyVideoPacket> GetActiveAirPlayReplayPackets(string serial)
        {
            AirPlayMirrorSession active;
            lock (gate)
            {
                active = airPlaySession;
                if (active != null && !String.IsNullOrWhiteSpace(serial) &&
                    !String.Equals(active.State.Serial, serial, StringComparison.OrdinalIgnoreCase))
                    active = null;
            }
            return active == null ? new List<ScrcpyVideoPacket>() : active.GetReplayPackets();
        }

        private Dictionary<string, object> StopMirrorCore(string serial, bool keepIosAirPlay = false)
        {
            ScrcpyStreamSession session = null;
            AirPlayMirrorSession airPlay = null;
            lock (gate)
            {
                if (mirrorSession != null &&
                    (String.IsNullOrWhiteSpace(serial) || String.Equals(mirrorSession.State.Serial, serial, StringComparison.OrdinalIgnoreCase)))
                {
                    session = mirrorSession;
                    mirrorSession = null;
                }
                if (!keepIosAirPlay && airPlaySession != null &&
                    (String.IsNullOrWhiteSpace(serial) || String.Equals(airPlaySession.State.Serial, serial, StringComparison.OrdinalIgnoreCase)))
                {
                    airPlay = airPlaySession;
                    airPlaySession = null;
                }
            }
            if (session != null) session.Dispose();
            if (airPlay != null)
            {
                airPlay.Dispose();
                phoneMonitor.StopExternalVideoRing(serial);
            }
            return Result(true, "实时画面已停止");
        }

        internal Dictionary<string, object> StartExternalScrcpy(string serial, string deviceName, long manualRevision = 0)
        {
            try
            {
                lock (deviceLifecycleGate)
                {
                    if (!CanStartDeviceTool(serial, manualRevision)) return Result(false, "设备连接或投屏模式已变化");
                    if (manualRevision > 0)
                    {
                        ResetExternalScrcpyRetry();
                        requestedExternalScrcpySerial = "";
                        requestedExternalScrcpyName = "";
                        return StartExternalScrcpyCore(serial, deviceName);
                    }
                    if (!String.Equals(requestedExternalScrcpySerial, serial, StringComparison.OrdinalIgnoreCase))
                        ResetExternalScrcpyRetry();
                    requestedExternalScrcpySerial = serial ?? "";
                    requestedExternalScrcpyName = deviceName ?? "";
                    externalScrcpyClosedByUser = false;
                    if (externalScrcpyRetryExhausted || externalScrcpyRetryAt > DateTime.UtcNow)
                        return GetExternalScrcpyState();
                    return StartExternalScrcpyCore(serial, deviceName);
                }
            }
            finally { QueueTaskStateChanged(); }
        }

        private Dictionary<string, object> StartExternalScrcpyCore(string serial, string deviceName)
        {
            if (IsIosDevice(serial)) return Result(false, "iOS 设备暂不支持有线投屏");
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            string recorder = EnsureScrcpy();
            if (String.IsNullOrWhiteSpace(recorder))
            {
                ScheduleExternalScrcpyRetry("未找到 scrcpy，请安装 scrcpy 并加入 PATH");
                return Result(false, "未找到 scrcpy，请安装 scrcpy 并加入 PATH");
            }

            StopMirror("");
            ExternalScrcpySession previous = null;
            ExternalScrcpySession current;
            lock (gate)
            {
                if (externalScrcpySession != null && externalScrcpySession.Active &&
                    String.Equals(externalScrcpySession.Serial, serial, StringComparison.OrdinalIgnoreCase))
                    return externalScrcpySession.GetState();
                previous = externalScrcpySession;
                current = new ExternalScrcpySession(recorder, serial, deviceName, TrackChildProcess,
                    OnExternalScrcpyExited);
                externalScrcpySession = current;
            }
            if (previous != null) previous.Dispose();
            externalScrcpyStartedAt = DateTime.UtcNow;
            Dictionary<string, object> result = current.Start();
            object rawOk;
            if (!result.TryGetValue("ok", out rawOk) || !JsonUtil.BoolValue(rawOk, false))
            {
                lock (gate)
                {
                    if (ReferenceEquals(externalScrcpySession, current)) externalScrcpySession = null;
                }
                current.Dispose();
                if (assetMode) return result;
                ScheduleExternalScrcpyRetry(Value(result, "message"));
                return GetExternalScrcpyState();
            }
            return result;
        }

        internal Dictionary<string, object> GetExternalScrcpyState()
        {
            lock (deviceLifecycleGate)
            {
                Dictionary<string, object> result;
                lock (gate) result = externalScrcpySession == null
                    ? new Dictionary<string, object>
                    {
                        { "ok", true }, { "active", false }, { "serial", "" },
                        { "pid", 0 }, { "message", "分离画面未启动" }, { "error", "" }
                    }
                    : externalScrcpySession.GetState();
                bool retrying = !JsonUtil.BoolValue(result["active"], false) &&
                    requestedExternalScrcpySerial.Length > 0 && !externalScrcpyClosedByUser &&
                    externalScrcpyRetryAt != DateTime.MinValue;
                bool exhausted = !JsonUtil.BoolValue(result["active"], false) && externalScrcpyRetryExhausted;
                result["retrying"] = retrying;
                result["retry_exhausted"] = exhausted;
                result["retry_attempt"] = retrying || exhausted ? externalScrcpyRetryAttempt : 0;
                if (retrying || exhausted)
                {
                    result["ok"] = false;
                    result["serial"] = requestedExternalScrcpySerial;
                    result["message"] = exhausted
                        ? "分离画面连接失败，已停止重试，请重新连接设备后再试"
                        : "分离画面连接中，正在重试";
                    result["error"] = externalScrcpyError;
                }
                return result;
            }
        }

        internal Dictionary<string, object> StopExternalScrcpy()
        {
            try { lock (deviceLifecycleGate) return StopExternalScrcpyCore(); }
            finally { QueueTaskStateChanged(); }
        }

        private Dictionary<string, object> StopExternalScrcpyCore(bool clearRequested = true)
        {
            ResetExternalScrcpyRetry();
            if (clearRequested)
            {
                requestedExternalScrcpySerial = "";
                requestedExternalScrcpyName = "";
            }
            externalScrcpyClosedByUser = false;
            ExternalScrcpySession session;
            lock (gate)
            {
                session = externalScrcpySession;
                externalScrcpySession = null;
            }
            if (session != null) session.Dispose();
            return Result(true, "分离画面已停止");
        }

        private void EnsureExternalScrcpy()
        {
            if (assetMode || requestedExternalScrcpySerial.Length == 0 || externalScrcpyClosedByUser || externalScrcpyRetryExhausted ||
                !deviceManager.Current.IsOnline(requestedExternalScrcpySerial)) return;
            if (externalScrcpySession != null && externalScrcpySession.Active)
            {
                if ((DateTime.UtcNow - externalScrcpyStartedAt).TotalSeconds >= 10)
                    ResetExternalScrcpyRetry();
                return;
            }
            // 先等待已退出会话完成自身退出码分类（保留用户主动关闭退出码 0），再决定是否重拉新会话。
            if (externalScrcpySession != null || externalScrcpyRetryAt > DateTime.UtcNow) return;
            StartExternalScrcpyCore(requestedExternalScrcpySerial, requestedExternalScrcpyName);
        }

        private void ResetExternalScrcpyRetry()
        {
            if (externalScrcpyRetryTimer != null)
                externalScrcpyRetryTimer.Change(Timeout.Infinite, Timeout.Infinite);
            externalScrcpyRetryAt = DateTime.MinValue;
            externalScrcpyRetryAttempt = 0;
            externalScrcpyRetryExhausted = false;
            externalScrcpyError = "";
        }

        private void ScheduleExternalScrcpyRetry(string error)
        {
            if (assetMode || Volatile.Read(ref disposed) != 0 || requestedExternalScrcpySerial.Length == 0 ||
                externalScrcpyClosedByUser) return;
            externalScrcpyError = error ?? "";
            if (externalScrcpyRetryAttempt >= ExternalScrcpyRetryLimit)
            {
                externalScrcpyRetryExhausted = true;
                externalScrcpyRetryAt = DateTime.MinValue;
                if (externalScrcpyRetryTimer != null)
                    externalScrcpyRetryTimer.Change(Timeout.Infinite, Timeout.Infinite);
                NativeLog.Write("external scrcpy retry exhausted serial=" + requestedExternalScrcpySerial +
                    " retry_count=" + externalScrcpyRetryAttempt + " error=" + externalScrcpyError);
                return;
            }
            int delay = 1000 * (1 << externalScrcpyRetryAttempt++);
            externalScrcpyRetryAt = DateTime.UtcNow.AddMilliseconds(delay);
            if (externalScrcpyRetryTimer == null)
                externalScrcpyRetryTimer = new Timer(delegate { QueueDeviceReconciliation(); }, null,
                    Timeout.Infinite, Timeout.Infinite);
            externalScrcpyRetryTimer.Change(delay, Timeout.Infinite);
            NativeLog.Write("external scrcpy retry scheduled serial=" + requestedExternalScrcpySerial +
                " delay_ms=" + delay + " error=" + externalScrcpyError);
        }

        private void OnExternalScrcpyExited(ExternalScrcpySession exited, int exitCode)
        {
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                string serial = exited.Serial;
                bool deviceOnline;
                long connectionRevision;
                lock (deviceLifecycleGate)
                {
                    if (Volatile.Read(ref disposed) != 0) return;
                    // 重连后可能已为同一序列号启动了新会话，忽略迟到退出的旧进程回调。
                    lock (gate)
                    {
                        if (!ReferenceEquals(externalScrcpySession, exited)) return;
                        externalScrcpySession = null;
                    }
                    Dictionary<string, object> state = exited.GetState();
                    exited.Dispose();
                    AdbDeviceSnapshot snapshot = deviceManager.Current;
                    deviceOnline = snapshot.IsOnline(serial);
                    connectionRevision = snapshot.ConnectionRevisionOf(serial);
                    if (exitCode == 0 && deviceOnline)
                    {
                        externalScrcpyClosedByUser = true;
                        ResetExternalScrcpyRetry();
                    }
                    else ScheduleExternalScrcpyRetry(Value(state, "message"));
                }
                NativeLog.Write("external scrcpy exit classified serial=" + serial +
                    " exit_code=" + exitCode + " device_online=" + deviceOnline);
                QueueTaskStateChanged();
                if (exitCode != 0) return;
                Action<string, bool, long> handler = ExternalScrcpyExited;
                if (handler != null) handler(serial, deviceOnline, connectionRevision);
            });
        }

        /// <summary>向投屏设备发送触摸事件（按坐标缩放映射）。</summary>
        internal bool SendMirrorTouch(int action, ulong pointerId, int x, int y, int width, int height,
            double pressure, int buttons)
        {
            lock (gate)
            {
                return mirrorSession != null && mirrorSession.SendTouch(action, pointerId, x, y, width, height,
                    pressure, buttons);
            }
        }

        internal bool SendMirrorKey(int action, int keyCode, int repeat, int metaState)
        {
            lock (gate)
            {
                return mirrorSession != null && mirrorSession.SendKey(action, keyCode, repeat, metaState);
            }
        }

        internal bool SendMirrorText(string text)
        {
            lock (gate) return mirrorSession != null && mirrorSession.SendText(text);
        }

        internal bool SendMirrorBack()
        {
            lock (gate) return mirrorSession != null && mirrorSession.SendBack();
        }

        internal Dictionary<string, object> ToggleMirrorPower(string serial)
        {
            if (IsIosDevice(serial)) return Result(false, "iOS 设备暂不支持远程控制屏幕电源");
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;

            CommandResult powerState = Run(executable, DeviceArgs(serial, "shell dumpsys power"), 5000);
            bool? screenOn = ParseDisplayPowerState(powerState.Output);
            if (!screenOn.HasValue)
            {
                CommandResult toggle = Run(executable, DeviceArgs(serial, "shell input keyevent 26"), 5000);
                return !toggle.TimedOut && toggle.ExitCode == 0
                    ? Result(true, "已切换屏幕电源")
                    : Result(false, Message(toggle, "无法切换手机屏幕电源"));
            }

            bool turnOn = !screenOn.Value;
            bool controlSent;
            lock (gate)
            {
                controlSent = mirrorSession != null && mirrorSession.State.Serial == serial &&
                    mirrorSession.SetDisplayPower(turnOn);
            }
            CommandResult keyEvent = Run(executable,
                DeviceArgs(serial, "shell input keyevent " + (turnOn ? "224" : "223")), 5000);
            if (controlSent || (!keyEvent.TimedOut && keyEvent.ExitCode == 0))
            {
                Dictionary<string, object> result = Result(true, turnOn ? "手机屏幕已点亮" : "手机屏幕已关闭");
                result["screen_on"] = turnOn;
                return result;
            }
            return Result(false, Message(keyEvent, turnOn ? "无法点亮手机屏幕" : "无法关闭手机屏幕"));
        }

        private static bool? ParseDisplayPowerState(string output)
        {
            Match wakefulness = Regex.Match(output ?? "", @"(?im)^\s*mWakefulness=(Awake|Dreaming|Dozing|Asleep)\s*$");
            if (wakefulness.Success)
            {
                string value = wakefulness.Groups[1].Value;
                return String.Equals(value, "Awake", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(value, "Dreaming", StringComparison.OrdinalIgnoreCase);
            }
            Match display = Regex.Match(output ?? "", @"(?im)Display Power:\s*state=(ON|OFF|DOZE|DOZE_SUSPEND)\b");
            if (!display.Success) return null;
            return String.Equals(display.Groups[1].Value, "ON", StringComparison.OrdinalIgnoreCase);
        }

        internal Dictionary<string, object> StartLog(string serial, string targetPackage)
        {
            try { lock (deviceLifecycleGate) return StartLogCore(serial, targetPackage); }
            finally { QueueTaskStateChanged(); }
        }

        private Dictionary<string, object> StartLogCore(string serial, string targetPackage)
        {
            if (IsIosDevice(serial))
            {
                if (!iosDeviceManager.IsOnline(serial))
                    return Result(false, "iOS 设备未连接或尚未信任此电脑");
                if (phoneMonitor.IsActive) return Result(false, "请先停止手机监听");
                DateTime iosStartedAt = LogcatTimeFilter.Normalize(DateTime.Now);
                lock (gate)
                {
                    if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
                    RefreshLogState();
                    if (logProcess != null || iosLogThread != null) return Result(false, "已有日志抓取任务正在运行");
                    string timestamp = DateTime.Now.ToString("yyyyMMdd_HHmmss");
                    string path = Path.Combine(outputDirectory, "ios_log_" + SafePart(serial) + "_" + timestamp + ".txt");
                    StreamWriter writer = null;
                    ManualResetEvent stopEvt = new ManualResetEvent(false);
                    try
                    {
                        writer = new StreamWriter(path, false, new UTF8Encoding(false));
                        writer.AutoFlush = true;
                        writer.WriteLine("# Iris iOS syslog");
                        writer.WriteLine("# Device: " + serial);
                        writer.WriteLine("# Started: " + iosStartedAt.ToString("yyyy-MM-dd HH:mm:ss.fff"));
                        writer.WriteLine();
                        logWriter = writer;
                        iosLogStopEvent = stopEvt;
                        logSerial = serial;
                        logTargetPackage = targetPackage ?? "";
                        logPath = path;
                        logStartedAt = iosStartedAt;
                        iosLogThread = iosDeviceManager.StartSyslogCapture(serial,
                            delegate(string line)
                            {
                                lock (gate) { if (iosLogStopEvent == stopEvt && logWriter != null) logWriter.WriteLine(line); }
                            },
                            delegate(string err)
                            {
                                lock (gate) { if (iosLogStopEvent == stopEvt && logWriter != null) logWriter.WriteLine("[ios] " + err); }
                                QueueTaskStateChanged();
                            },
                            stopEvt);
                        return Result(true, "已开始抓取 iOS 日志", path);
                    }
                    catch (Exception exception)
                    {
                        try { stopEvt.Set(); stopEvt.Dispose(); } catch { }
                        try { if (writer != null) writer.Dispose(); } catch { }
                        iosLogStopEvent = null;
                        iosLogThread = null;
                        logWriter = null;
                        logSerial = "";
                        logTargetPackage = "";
                        logPath = "";
                        return Result(false, exception.Message);
                    }
                }
            }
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
                if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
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
                    writer.WriteLine("# Iris Android log");
                    writer.WriteLine("# Device: " + serial);
                    writer.WriteLine("# Application: " + (targetPackage.Length > 0 ? targetPackage : "all"));
                    writer.WriteLine("# Started: " + captureStartedAt.ToString("yyyy-MM-dd HH:mm:ss.fff"));
                    writer.WriteLine();
                    process = CreateProcess(executable, DeviceArgs(serial, logcatCommand), true);
                    process.EnableRaisingEvents = true;
                    process.Exited += delegate { QueueTaskStateChanged(); };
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
            try { lock (deviceLifecycleGate) return StopLogCore(); }
            finally { QueueTaskStateChanged(); }
        }

        private Dictionary<string, object> StopLogCore()
        {
            Thread reader = null;
            ManualResetEvent stopEvt = null;
            string path;
            lock (gate)
            {
                RefreshLogState();
                if (logProcess == null && iosLogThread == null)
                    return lastLogPath.Length > 0 ? Result(true, "日志已保存", lastLogPath) : Result(false, "当前没有日志抓取任务");
                path = logPath;
                try { if (logProcess != null && !logProcess.HasExited) logProcess.Kill(); }
                catch { }
                stopEvt = iosLogStopEvent;
                reader = iosLogThread;
                if (stopEvt != null)
                {
                    try { stopEvt.Set(); } catch { }
                }
            }
            if (reader != null && reader != Thread.CurrentThread)
                try { reader.Join(2000); } catch { }
            lock (gate)
            {
                CleanupLog();
                lastLogPath = path;
                return Result(true, "日志已保存", path);
            }
        }

        internal Dictionary<string, object> StartRecording(string serial)
        {
            lock (deviceLifecycleGate)
            {
                long connectionRevision = deviceManager.Current.ConnectionRevisionOf(serial);
                Dictionary<string, object> result = StartRecordingCore(serial);
                if (JsonUtil.BoolValue(result["ok"], false))
                    PublishDeviceRecordingStarted(serial, serial, connectionRevision);
                QueueTaskStateChanged();
                return result;
            }
        }

        private void PublishDeviceRecordingStarted(string serial, string name, long connectionRevision)
        {
            if (Volatile.Read(ref disposed) != 0 || !deviceManager.Current.IsOnline(serial)) return;
            Dictionary<string, object> device = deviceManager.Current.Devices.FirstOrDefault(
                item => String.Equals(Value(item, "serial"), serial, StringComparison.OrdinalIgnoreCase));
            if (device != null)
            {
                ApplyCachedDeviceDetails(device);
                string displayName = (Value(device, "manufacturer") + " " + Value(device, "model").Replace('_', ' ')).Trim();
                if (displayName.Length > 0) name = displayName;
            }
            Action<string, string, long> handler = DeviceRecordingStarted;
            if (handler != null)
                try { handler(serial, name, connectionRevision); }
                catch (Exception exception) { NativeLog.Write("device recording notification failed: " + exception.Message); }
        }

        private Dictionary<string, object> StartRecordingCore(string serial)
        {
            if (IsIosDevice(serial)) return Result(false, "iOS 设备暂不支持有线录屏");
            string executable;
            Dictionary<string, object> validation = ValidateDevice(serial, out executable);
            if (validation != null) return validation;
            if (phoneMonitor.IsActive) return Result(false, "请先停止手机监听");
            lock (gate)
            {
                if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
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
                    process.Exited += delegate { OnRecordingProcessExited(process); };
                    if (useScrcpy) ScrcpyProcessStarter.Start(process, serial, TrackChildProcess);
                    else
                    {
                        if (!process.Start()) throw new InvalidOperationException("adb 录屏进程启动失败");
                        TrackChildProcess(process);
                        process.BeginOutputReadLine();
                        process.BeginErrorReadLine();
                    }
                    recordingProcess = process;
                    recordingSerial = serial;
                    recordingRemotePath = useScrcpy ? "" : remotePath;
                    recordingLocalPath = localPath;
                    recordingStartedAt = DateTime.Now;
                    recordingUsesScrcpy = useScrcpy;
                    recordingDiagnostics = diagnostics;
                    recordingStopRequested = false;
                    recordingInterruptionNotified = false;
                    if (useScrcpy)
                    {
                        recordingWindowHandle = WaitForMainWindow(process, 3000);
                        if (recordingWindowHandle != IntPtr.Zero)
                            NativeMethods.ShowWindow(recordingWindowHandle, NativeMethods.SW_HIDE);
                        if (HasExited(process))
                        {
                            string detail = Diagnostics(diagnostics);
                            recordingStopRequested = true;
                            ClearRecordingState(false, "");
                            QueueRecordingInterrupted(serial, "录屏启动失败",
                                detail.Length > 0 ? detail : "录屏进程启动后立即退出", false);
                            return Result(false, detail.Length > 0 ? detail : "scrcpy 录屏启动失败");
                        }
                    }
                    return Result(true, useScrcpy ? "已使用 scrcpy 开始录屏，最长 3 分钟" : "已开始录屏，最长 3 分钟", localPath);
                }
                catch (Exception exception)
                {
                    recordingStopRequested = true;
                    ClearRecordingState(false, "");
                    QueueRecordingInterrupted(serial, "录屏启动失败", exception.Message, false);
                    return Result(false, exception.Message);
                }
            }
        }

        internal Dictionary<string, object> StopRecording()
        {
            string serial;
            lock (gate) serial = recordingSerial;
            Dictionary<string, object> result;
            lock (deviceLifecycleGate) result = StopRecordingCore();
            QueueTaskStateChanged();
            if (!JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
                NotifyRecordingInterrupted(
                    serial, "录屏保存失败", Value(result, "message", "录屏未能保存"), false);
            return result;
        }

        internal Dictionary<string, object> RestartRecording(string serial)
        {
            lock (deviceLifecycleGate)
            {
                string current;
                lock (gate) current = recordingSerial;
                if (!String.IsNullOrWhiteSpace(current) &&
                    !String.Equals(current, serial, StringComparison.OrdinalIgnoreCase))
                    return Result(false, "另一台设备仍有录屏任务待处理");
                if (current.Length > 0) lock (gate) ClearRecordingState(false, "");
                try { return StartRecordingCore(serial); }
                finally { QueueTaskStateChanged(); }
            }
        }

        private Dictionary<string, object> StopRecordingCore()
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
                recordingStopRequested = true;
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
                desktop.OpenTarget(outputDirectory);
                return Result(true, "已打开保存目录", outputDirectory);
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        /// <summary>清空本机设备工具缓存目录，期间暂停自动监听并在结束后恢复。</summary>
        internal Dictionary<string, object> ClearDeviceToolCache()
        {
            lock (gate)
            {
                if (deviceToolCacheClearing) return Result(false, "正在清空设备缓存，请稍候");
                RefreshLogState();
                if (logProcess != null || recordingSerial.Length > 0)
                    return Result(false, "日志或录屏正在运行，请先停止后再清空缓存");
                deviceToolCacheClearing = true;
            }

            try
            {
                Dictionary<string, object> monitorCheck = phoneMonitor.ClearStoredData();
                if (!JsonUtil.BoolValue(monitorCheck.ContainsKey("ok") ? monitorCheck["ok"] : null, false))
                    return monitorCheck;

                int deleted = 0;
                List<string> failures = new List<string>();
                Directory.CreateDirectory(outputDirectory);
                foreach (string entry in Directory.GetFileSystemEntries(outputDirectory))
                {
                    try
                    {
                        if (Directory.Exists(entry)) Directory.Delete(entry, true);
                        else if (File.Exists(entry)) File.Delete(entry);
                        deleted++;
                    }
                    catch (Exception exception)
                    {
                        failures.Add(Path.GetFileName(entry) + "：" + exception.Message);
                    }
                }

                lock (gate)
                {
                    lastLogPath = "";
                    lastRecordingPath = "";
                }
                if (failures.Count > 0)
                {
                    Dictionary<string, object> result = Result(false,
                        "部分设备缓存无法删除：" + String.Join("；", failures.Take(3)));
                    result["deleted"] = deleted;
                    result["path"] = outputDirectory;
                    return result;
                }
                Dictionary<string, object> success = Result(true,
                    deleted > 0 ? "设备日志和录屏缓存已清空" : "设备缓存已经为空");
                success["deleted"] = deleted;
                success["path"] = outputDirectory;
                return success;
            }
            catch (Exception exception)
            {
                return Result(false, "清空设备缓存失败：" + exception.Message);
            }
            finally
            {
                lock (gate) deviceToolCacheClearing = false;
                QueueTaskStateChanged();
            }
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref disposed, 1) != 0) return;
            taskStatePublisher.Dispose();
            phoneMonitor.StateChanged -= QueueTaskStateChanged;
            if (monitorRecoveryTimer != null) monitorRecoveryTimer.Dispose();
            deviceManager.Changed -= OnDeviceSnapshotChanged;
            deviceManager.Dispose();
            if (iosDeviceManager != null)
            {
                iosDeviceManager.Changed -= OnIosDevicesChanged;
                iosDeviceManager.Dispose();
            }
            lock (deviceLifecycleGate)
            {
                if (externalScrcpyRetryTimer != null) externalScrcpyRetryTimer.Dispose();
                DisposeDeviceTasks();
            }
        }

        private void DisposeDeviceTasks()
        {
            ScrcpyStreamSession mirror = null;
            AirPlayMirrorSession airPlay = null;
            ExternalScrcpySession external = null;
            phoneMonitor.RequestShutdown();
            lock (gate)
            {
                mirror = mirrorSession;
                mirrorSession = null;
                airPlay = airPlaySession;
                airPlaySession = null;
                external = externalScrcpySession;
                externalScrcpySession = null;
            }
            try { if (external != null) external.Dispose(); } catch { }
            try { if (mirror != null) mirror.Shutdown(); } catch { }
            try { if (airPlay != null) airPlay.Shutdown(); } catch { }
            try { phoneMonitor.Dispose(); } catch { }
            try { childProcesses.Dispose(); } catch { }
            lock (gate)
            {
                try { CleanupLog(); } catch { }
                try { ClearRecordingState(false, ""); } catch { }
            }
        }

        private void TrackChildProcess(Process process)
        {
            if (!childProcesses.Track(process))
                NativeLog.Write("child process job assignment failed pid=" + (process == null ? 0 : process.Id));
        }

        private Dictionary<string, object> ValidateDevice(string serial, out string executable)
        {
            executable = EnsureAdb();
            if (Volatile.Read(ref disposed) != 0) return Result(false, "设备服务已关闭");
            if (String.IsNullOrWhiteSpace(executable)) return Result(false, "未找到 adb，请安装 Android Platform Tools 并加入 PATH");
            if (String.IsNullOrWhiteSpace(serial)) return Result(false, "请先选择手机");
            AdbDeviceSnapshot snapshot = deviceManager.GetSnapshot();
            string state = snapshot.StateOf(serial);
            if (state != "device") return Result(false, snapshot.Error.Length > 0
                ? snapshot.Error : AdbDeviceManager.StateMessage(state));
            return null;
        }

        private void RefreshSelectedDeviceDetails(string executable, Dictionary<string, object> device,
            bool forceDetails)
        {
            string serial = Value(device, "serial");
            var details = DetailsForConnection(serial, Convert.ToInt64(device["connection_revision"]));
            if (details == null) return;

            if (forceDetails || !details.StaticLoaded)
            {
                CommandResult properties = Run(executable, DeviceArgs(serial, "shell getprop"), 6000);
                Dictionary<string, string> props = ParseProperties(properties.Output);
                lock (gate)
                {
                    details.Manufacturer = Property(props, "ro.product.manufacturer");
                    details.Brand = Property(props, "ro.product.brand");
                    details.Model = First(Property(props, "ro.product.model"), Value(device, "model"), serial);
                    details.Product = First(Property(props, "ro.product.name"), Value(device, "product"));
                    details.AndroidVersion = Property(props, "ro.build.version.release");
                    details.Sdk = Property(props, "ro.build.version.sdk");
                    details.SystemVersion = First(Property(props, "ro.build.version.opporom"), Property(props, "ro.vivo.os.version"),
                        Property(props, "ro.build.version.emui"), Property(props, "ro.mi.os.version.incremental"),
                        Property(props, "ro.build.display.id"), Property(props, "ro.build.version.incremental"));
                    details.HardwareSerial = First(Property(props, "ro.serialno"), Property(props, "ro.boot.serialno"));
                    details.StaticLoaded = true;
                }
                // 基础信息先到达界面，无需等待分辨率、电量和存储查询。
                var handler = DevicesChanged;
                if (!forceDetails && handler != null && deviceManager.Current.ConnectionRevisionOf(serial) == details.Revision)
                    handler(DeviceSnapshotPayload(deviceManager.Current));
                CommandResult resolution = Run(executable, DeviceArgs(serial, "shell wm size"), 5000);
                Match size = Regex.Match(resolution.Output ?? "", @"Physical size:\s*(\d+x\d+)",
                    RegexOptions.IgnoreCase);
                if (!size.Success) size = Regex.Match(resolution.Output ?? "", @"(\d+x\d+)");
                lock (gate) details.Resolution = size.Success ? size.Groups[1].Value : "-";
            }

            bool refreshTelemetry;
            lock (gate)
                refreshTelemetry = forceDetails || details.TelemetryAt == DateTime.MinValue;
            if (refreshTelemetry)
            {
                CommandResult battery = Run(executable, DeviceArgs(serial, "shell dumpsys battery"), 5000);
                string level = MatchValue(battery.Output, @"(?m)^\s*level:\s*(\d+)");
                string temperature = MatchValue(battery.Output, @"(?m)^\s*temperature:\s*(\d+)");
                string batteryText = level.Length > 0 ? level + "%" : "-";
                int rawTemperature;
                if (Int32.TryParse(temperature, out rawTemperature))
                    batteryText += " · " + (rawTemperature / 10.0).ToString("0.#") + "°C";

                CommandResult storage = Run(executable, DeviceArgs(serial, "shell df -h /data"), 5000);
                string[] lines = (storage.Output ?? "").Split(new[] { '\r', '\n' },
                    StringSplitOptions.RemoveEmptyEntries);
                string[] columns = lines.Length > 1
                    ? Regex.Split(lines[lines.Length - 1].Trim(), @"\s+") : new string[0];
                lock (gate)
                {
                    details.Battery = batteryText;
                    details.Storage = columns.Length >= 4 ? columns[2] + " / " + columns[1] : "-";
                    details.TelemetryAt = DateTime.UtcNow;
                }
            }
            ApplyCachedDeviceDetails(device);
        }

        private void ApplyCachedDeviceDetails(Dictionary<string, object> device)
        {
            string serial = Value(device, "serial");
            DeviceDetails details;
            lock (gate)
            {
                if (!deviceDetailsCache.TryGetValue(serial, out details) ||
                    details.Revision != Convert.ToInt64(device["connection_revision"])) return;
                if (details.StaticLoaded)
                {
                    device["system_version"] = details.SystemVersion;
                    device["hardware_serial"] = details.HardwareSerial;
                }
                device["manufacturer"] = details.Manufacturer;
                device["brand"] = details.Brand;
                device["model"] = First(details.Model, Value(device, "model"), serial);
                device["product"] = First(details.Product, Value(device, "product"));
                device["android_version"] = details.AndroidVersion;
                device["sdk"] = details.Sdk;
                device["resolution"] = details.Resolution;
                device["battery"] = details.Battery;
                device["storage"] = details.Storage;
            }
            device["connection"] = serial.Contains(":") ? "Wi-Fi" : "USB";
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
                return (logProcess != null || iosLogThread != null) ? logPath : "";
            }
        }

        private void RefreshLogState()
        {
            if (logProcess != null && HasExited(logProcess))
            {
                lastLogPath = logPath;
                CleanupLog();
            }
            if (iosLogThread != null && !iosLogThread.IsAlive)
            {
                lastLogPath = logPath;
                CleanupLog();
            }
        }

        private void CleanupLog()
        {
            Process process = logProcess;
            ManualResetEvent stopEvt = iosLogStopEvent;
            logProcess = null;
            iosLogThread = null;
            iosLogStopEvent = null;
            logSerial = "";
            logTargetPackage = "";
            logPath = "";
            try { if (stopEvt != null) { stopEvt.Set(); stopEvt.Dispose(); } } catch { }
            try { if (process != null) process.Dispose(); } catch { }
            try { if (logWriter != null) logWriter.Dispose(); } catch { }
            logWriter = null;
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
            recordingStopRequested = false;
            recordingInterruptionNotified = false;
            if (keepLastPath) lastRecordingPath = path;
            try { if (process != null) process.Dispose(); } catch { }
        }

        private void OnRecordingProcessExited(Process process)
        {
            QueueTaskStateChanged();
            string serial;
            string detail;
            lock (gate)
            {
                if (!ReferenceEquals(recordingProcess, process) || recordingStopRequested ||
                    String.IsNullOrWhiteSpace(recordingSerial)) return;
                serial = recordingSerial;
                detail = Diagnostics(recordingDiagnostics);
            }
            NotifyRecordingInterrupted(serial, "录屏已中断",
                detail.Length > 0 ? detail : "录屏进程意外退出，可选择重新开始录屏", true);
        }

        private void NotifyRecordingInterrupted(string serial, string title, string message, bool canSave)
        {
            Action<Dictionary<string, object>> handler;
            lock (gate)
            {
                if (String.IsNullOrWhiteSpace(serial) || recordingInterruptionNotified) return;
                recordingInterruptionNotified = true;
                handler = RecordingInterrupted;
            }
            if (handler == null) return;
            Dictionary<string, object> state = new Dictionary<string, object>
            {
                { "serial", serial }, { "title", title ?? "录屏已中断" },
                { "message", message ?? "录屏任务异常结束" }, { "can_save", canSave }
            };
            foreach (Action<Dictionary<string, object>> subscriber in handler.GetInvocationList())
            {
                try { subscriber(state); }
                catch (Exception exception) { NativeLog.Write("recording interruption subscriber failed: " + exception.Message); }
            }
        }

        private void QueueRecordingInterrupted(string serial, string title, string message, bool canSave)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                NotifyRecordingInterrupted(serial, title, message, canSave);
            });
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
                " --no-audio --no-control --window-title=" + Quote("Iris Recording") +
                " --window-x=-10000 --window-y=-10000 --window-width=64 --window-height=64 --window-borderless" +
                " --max-size=1280 --video-bit-rate=4M --max-fps=30 --time-limit=180 --record=" + Quote(localPath);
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
            lock (toolPathGate)
            {
                if (!String.IsNullOrWhiteSpace(adbPath) && File.Exists(adbPath)) return adbPath;
                adbPath = toolProvider.FindAdb();
                return adbPath;
            }
        }

        private string EnsureAapt()
        {
            lock (toolPathGate)
            {
                if (!String.IsNullOrWhiteSpace(aaptPath) && File.Exists(aaptPath)) return aaptPath;
                aaptPath = toolProvider.FindAapt();
                return aaptPath;
            }
        }

        private string EnsureScrcpy()
        {
            lock (toolPathGate)
            {
                if (!String.IsNullOrWhiteSpace(scrcpyPath) && File.Exists(scrcpyPath)) return scrcpyPath;
                scrcpyPath = toolProvider.FindScrcpy();
                return scrcpyPath;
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

        private static string DeviceArgs(string serial, string command) { return "-s " + Quote(serial) + " " + command; }
        private static string Quote(string value) { return "\"" + (value ?? "").Replace("\"", "\\\"") + "\""; }
        private static bool HasExited(Process process) { try { return process.HasExited; } catch { return true; } }
        private static string SafePart(string value) { return Regex.Replace(value ?? "device", @"[^A-Za-z0-9._-]", "_"); }
        private static string Value(Dictionary<string, object> source, string key)
        {
            object value;
            return source != null && source.TryGetValue(key, out value) ? Convert.ToString(value) ?? "" : "";
        }
        private static string Value(Dictionary<string, object> source, string key, string fallback)
        {
            string value = Value(source, key);
            return value.Length > 0 ? value : (fallback ?? "");
        }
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

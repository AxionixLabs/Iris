using System.Diagnostics;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using DeskFlow.Native;

namespace DeskFlow.Worker;

internal static class Program
{
    [DllImport("libc")]
    private static extern int getppid();

    public static async Task<int> Main(string[] args)
    {
        var socketPath = ReadSocketPath(args);
        if (string.IsNullOrWhiteSpace(socketPath))
        {
            Console.Error.WriteLine("DeskFlowWorker requires --socket <path>.");
            return 2;
        }

        using var shutdown = new CancellationTokenSource();
        using var parentWatch = int.TryParse(ReadOption(args, "--parent-pid"), out var parent) && parent > 1
            ? new Timer(_ => { if (getppid() != parent) shutdown.Cancel(); }, null, TimeSpan.Zero, TimeSpan.FromSeconds(1))
            : null;
        Console.CancelKeyPress += (_, eventArgs) =>
        {
            eventArgs.Cancel = true;
            shutdown.Cancel();
        };
        using var termination = PosixSignalRegistration.Create(PosixSignal.SIGTERM, context =>
        {
            context.Cancel = true;
            shutdown.Cancel();
        });
        DeskFlowService? service = null;
        IpcServer? server = null;
        try
        {
            service = new DeskFlowService();
            server = new IpcServer(socketPath, service);
            await server.RunAsync(shutdown.Token);
            return 0;
        }
        catch (OperationCanceledException) when (shutdown.IsCancellationRequested)
        {
            return 0;
        }
        catch (Exception exception)
        {
            NativeLog.Write($"Worker stopped: {exception}");
            Console.Error.WriteLine($"DeskFlowWorker stopped: {exception}");
            return 1;
        }
        finally
        {
            service?.Dispose();
            server?.Dispose();
        }
    }

    private static string ReadSocketPath(string[] args) => ReadOption(args, "--socket");

    private static string ReadOption(string[] args, string option)
    {
        for (var index = 0; index < args.Length - 1; index++)
        {
            if (string.Equals(args[index], option, StringComparison.Ordinal))
                return args[index + 1];
        }
        return string.Empty;
    }
}

internal sealed class IpcServer : IDisposable
{
    private readonly string _socketPath;
    private readonly DeskFlowService _service;
    private Socket? _listener;
    private readonly object _writerGate = new();

    public IpcServer(string socketPath, DeskFlowService service)
    {
        _socketPath = socketPath;
        _service = service;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_socketPath) ?? Path.GetTempPath());
        if (File.Exists(_socketPath)) File.Delete(_socketPath);
        _listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        _listener.Bind(new UnixDomainSocketEndPoint(_socketPath));
        _listener.Listen(1);
        File.SetUnixFileMode(_socketPath, UnixFileMode.UserRead | UnixFileMode.UserWrite);

        while (!cancellationToken.IsCancellationRequested)
        {
            Socket connection;
            try
            {
                connection = await _listener.AcceptAsync(cancellationToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            using var stream = new NetworkStream(connection, ownsSocket: false);
            using var reader = new StreamReader(stream, Encoding.UTF8, leaveOpen: true);
            await using var writer = new StreamWriter(stream, new UTF8Encoding(false), leaveOpen: true)
            {
                AutoFlush = true,
            };
            _service.SetEventSink(line =>
            {
                lock (_writerGate)
                {
                    try { writer.WriteLine(line); } catch { }
                }
            });

            // Remote analysis can take minutes. Keep local device/window queries responsive,
            // but serialize remote operations and bound the number queued per connection.
            using var remoteGate = new SemaphoreSlim(1);
            var pending = new List<Task>();
            async Task RespondAsync(string request, bool remote)
            {
                if (remote) await remoteGate.WaitAsync();
                try
                {
                    var response = await HandleAsync(request);
                    lock (_writerGate)
                    {
                        try { writer.WriteLine(response); }
                        catch (Exception ex) when (ex is IOException or ObjectDisposedException) { }
                    }
                }
                finally { if (remote) remoteGate.Release(); }
            }
            string? line;
            try
            {
                while ((line = await reader.ReadLineAsync(cancellationToken)) is not null)
                {
                    pending.RemoveAll(task => task.IsCompletedSuccessfully);
                    if (IsRemoteRequest(line))
                    {
                        if (pending.Count >= 4) await Task.WhenAny(pending);
                        var request = line;
                        pending.Add(Task.Run(() => RespondAsync(request, true)));
                    }
                    else await RespondAsync(line, false);
                }
            }
            finally
            {
                _service.SetEventSink(null);
                await Task.WhenAll(pending);
            }
        }
    }

    private static bool IsRemoteRequest(string line)
    {
        try
        {
            using var document = JsonDocument.Parse(line);
            return document.RootElement.ValueKind == JsonValueKind.Object &&
                document.RootElement.TryGetProperty("method", out var method) &&
                method.ValueKind == JsonValueKind.String && method.GetString() is
                "submit_android_monitor_ai_analysis" or "submit_android_log_record_ai_analysis" or
                "submit_screenshot_ai_analysis" or "submit_ios_log_ai_analysis" or "get_android_monitor_analysis" or
                "confirm_android_monitor_analysis" or "validate_zentao_config" or
                "check_zentao_session" or "reconnect_zentao_session";
        }
        catch (JsonException) { return false; }
    }

    private async Task<string> HandleAsync(string line)
    {
        JsonDocument? document = null;
        string requestId = string.Empty;
        try
        {
            document = JsonDocument.Parse(line);
            var root = document.RootElement;
            requestId = root.TryGetProperty("id", out var id) ? id.ToString() : string.Empty;
            var method = root.TryGetProperty("method", out var methodElement)
                ? methodElement.GetString() ?? string.Empty
                : string.Empty;
            _service.Log($"RPC request id={requestId} method={method}");
            var args = root.TryGetProperty("args", out var argsElement)
                ? argsElement
                : default;
            var result = await _service.InvokeAsync(method, args);
            var response = JsonSerializer.Serialize(new
            {
                id = requestId,
                ok = true,
                result,
            }, JsonDefaults.Options);
            _service.Log($"RPC response id={requestId} method={method} ok=true");
            return response;
        }
        catch (WorkerException exception)
        {
            _service.Log($"RPC response id={requestId} ok=false code={exception.Code}");
            return JsonSerializer.Serialize(new
            {
                id = requestId,
                ok = false,
                error_code = exception.Code,
                error = exception.Message,
            }, JsonDefaults.Options);
        }
        catch (Exception exception)
        {
            _service.Log($"RPC {requestId} failed: {exception}");
            Console.Error.WriteLine($"RPC {requestId} failed: {exception}");
            return JsonSerializer.Serialize(new
            {
                id = requestId,
                ok = false,
                error_code = "INTERNAL_ERROR",
                error = "Worker 内部错误",
            }, JsonDefaults.Options);
        }
        finally
        {
            document?.Dispose();
        }
    }

    public void Dispose()
    {
        try { _listener?.Dispose(); } catch { }
        try { if (File.Exists(_socketPath)) File.Delete(_socketPath); } catch { }
    }
}

internal static class JsonDefaults
{
    internal static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DictionaryKeyPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
    };
}

internal sealed class WorkerException : Exception
{
    public WorkerException(string code, string message) : base(message) => Code = code;
    public string Code { get; }
}

internal sealed partial class DeskFlowService : IDisposable
{
    private static readonly HashSet<string> AllowedConfigKeys = new(StringComparer.Ordinal)
    {
        "hotkey", "screenshot_hotkey", "clipboard_hotkey",
        "startup_enabled", "clipboard_history_limit", "clipboard_history_width",
        "screenshot_history_height", "window_opacity", "theme", "theme_accent",
        "scene_theme", "visual_mode", "default_start_tab",
        "screenshot_output_dir", "android_log_apps",
        "adb_path", "ai_prompt_templates", "ai_last_prompt_template_id", "analysis_endpoint_mode",
        "submission_recording_radius_seconds", "submission_echo",
        "font_app_title_size", "font_app_title_bold", "font_feature_title_size", "font_feature_title_bold",
        "font_feature_body_size", "font_feature_body_bold", "font_description_size", "font_description_bold",
    };

    private readonly object _gate = new();
    private readonly HashSet<string> _stoppingLogPaths = new(StringComparer.Ordinal);
    private readonly string _dataDirectory;
    private readonly string _deviceToolsDirectory;
    private readonly string _configPath;
    private readonly string _clipboardPath;
    private readonly string _clipboardImageDirectory;
    private readonly string _screenshotHistoryPath;
    private readonly string _screenshotDirectory;
    private readonly Dictionary<string, object?> _config;
    private Process? _logProcess;
    private RollingDeviceLog.Sink? _logFile;
    private Task? _logCopyTask;
    private string _logSerial = string.Empty;
    private string _logTargetPackage = string.Empty;
    private string _logPath = string.Empty;
    private DateTimeOffset _logStartedAt;
    private Process? _iosLogProcess;
    private RollingDeviceLog.Sink? _iosLogFile;
    private Task? _iosLogCopyTask;
    private string _iosLogUdid = string.Empty;
    private string _iosLogPath = string.Empty;
    private DateTimeOffset _iosLogStartedAt;
    private bool _monitorActive;
    private string _monitorSerial = string.Empty;
    private string _monitorDeviceName = string.Empty;
    private string _monitorSessionId = string.Empty;
    private DateTimeOffset _monitorStartedAt;
    private bool _iosMonitorActive;
    private string _iosMonitorUdid = string.Empty;
    private string _iosMonitorDeviceName = string.Empty;
    private string _iosMonitorSessionId = string.Empty;
    private DateTimeOffset _iosMonitorStartedAt;
    private sealed record MirrorSubscription(ScrcpyStreamSession Session, HashSet<string> Owners);
    private readonly Dictionary<string, MirrorSubscription> _mirrors = new(StringComparer.Ordinal);
    private string _mirrorSerial = string.Empty;
    private CancellationTokenSource? _iosMirrorCancellation;
    private Task? _iosMirrorTask;
    private string _iosMirrorSerial = string.Empty;
    private Process? _externalScrcpyProcess;
    private string _externalScrcpySerial = string.Empty;
    private Action<string>? _eventSink;
    private readonly CancellationTokenSource _deviceDiscoveryCancellation = new();
    private Task? _deviceDiscoveryTask;
    private int _eventSinkGeneration;
    private int _disposed;

    internal string LogPath => Path.Combine(_dataDirectory, "worker.log");

    public DeskFlowService()
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        _dataDirectory = Environment.GetEnvironmentVariable("DESKFLOW_DATA_DIR") ?? Path.Combine(home, "Library", "Application Support", "DeskFlow");
        _deviceToolsDirectory = Path.Combine(_dataDirectory, "DeviceTools");
        _configPath = Path.Combine(_dataDirectory, "config.json");
        _clipboardPath = Path.Combine(_dataDirectory, "clipboard_history.json");
        _clipboardImageDirectory = Path.Combine(_dataDirectory, "clipboard_images");
        _screenshotHistoryPath = Path.Combine(_dataDirectory, "screenshot_history.json");
        _screenshotDirectory = Path.Combine(_dataDirectory, "Screenshots");
        Directory.CreateDirectory(_dataDirectory);
        Directory.CreateDirectory(_deviceToolsDirectory);
        Directory.CreateDirectory(_clipboardImageDirectory);
        Directory.CreateDirectory(_screenshotDirectory);
        SubmissionTaskStore.Current = new SubmissionTaskStore(_dataDirectory);
        if (!SubmissionTaskStore.Current.HasWriter)
            throw new IOException("无法取得提单索引写入锁。请退出占用此数据目录的旧 DeskFlow 进程后重试。");
        PhoneScreenshotCache.Current = new PhoneScreenshotCache(_dataDirectory);
        _config = LoadConfig();
        _zentao = new ZentaoConfigService(_dataDirectory);
        MacMedia.FindTool = FindTool;
        _phoneMonitor = new PhoneMonitorService(RequireAdb, () => PrepareScrcpyTool() ?? "", () => FindTool("ffmpeg"), _deviceToolsDirectory, _ => { }, AnalysisEndpoint());
        _phoneMonitor.StateChanged += WakeDeviceStateObserver;
        _phoneMonitor.PreviewUrl = path => _submissionMedia.Value.Register(path);
        SubmissionTaskStore.Current.ConfigureSuccessCleanup(RotateLogsAfterSubmission, message => {
            EmitEvent("submission-history-cleanup", message.ToDictionary(pair => pair.Key, pair => (object?)pair.Value));
            EmitEvent("device-log-records-changed", new() { ["device_serial"] = "" });
        }, Log);
    }

    public Task<object?> InvokeAsync(string method, JsonElement args)
    {
        ThrowIfDisposed();
        if (SubmissionMethods.Contains(method)) return Task.Run<object?>(() => SubmissionRpc(method, args));
        return method switch
        {
            "get_config" => Task.FromResult<object?>(GetConfig()),
            "save_config" => Task.FromResult<object?>(SaveConfig(GetObjectArg(args, 0))),
            "get_clipboard_history" => throw new WorkerException("HOST_REQUIRED", "此操作由 macOS AppKit 宿主执行"),
            "copy_clipboard_item" => throw new WorkerException("HOST_REQUIRED", "此操作由 macOS AppKit 宿主执行"),
            "clear_clipboard_history" => throw new WorkerException("HOST_REQUIRED", "此操作由 macOS AppKit 宿主执行"),
            "import_screenshot" => Task.FromResult<object?>(string.IsNullOrEmpty(GetStringArg(args, 1)) ? ImportScreenshot(GetStringArg(args, 0)) : PhoneScreenshotCache.Current.Import(GetStringArg(args, 0), GetStringArg(args, 1))),
            "phone_screenshot_pending" => Task.FromResult(SubmissionTaskStore.Current.Pending(PhoneScreenshotCache.Current.Pending())),
            "get_storage_overview" => Task.FromResult<object?>(SubmissionTaskStore.Current.Overview()),
            "cleanup_storage" => Task.FromResult<object?>(SubmissionTaskStore.Current.Overview(true)),
            "phone_screenshot_history" => Task.FromResult(PhoneScreenshotCache.Current.History(GetStringArg(args, 0))),
            "phone_screenshot_edit" => Task.FromResult(PhoneScreenshotCache.Current.Edit(GetStringArg(args, 0), JavaScriptSerializer.Convert(args[1]), JavaScriptSerializer.Convert(args[2]))),
            "phone_screenshot_select" => Task.FromResult(PhoneScreenshotCache.Current.Select(GetStringArg(args, 0), GetStringArrayArg(args, 1))),
            "phone_screenshot_stage" => Task.FromResult(PhoneScreenshotCache.Current.Stage(GetStringArg(args, 0), GetStringArg(args, 1), GetStringArg(args, 2))),
            "mark_screenshot_copied" => Task.FromResult<object?>(MarkScreenshotCopied(GetStringArg(args, 0), GetStringArg(args, 1), GetOptionalJsonArg(args, 2), GetOptionalJsonArg(args, 3))),
            "start_android_recording" => Task.FromResult<object?>(StartRecording(GetStringArg(args, 0))),
            "stop_android_recording" => Task.FromResult<object?>(StopRecording()),
            "get_screenshot_history" => Task.FromResult<object?>(GetScreenshotHistory()),
            "get_screenshot_history_item" => Task.FromResult<object?>(GetStringArg(args, 0).StartsWith("phone-") ? PhoneScreenshotCache.Current.Get(GetStringArg(args, 0)) : GetScreenshotHistoryItem(GetStringArg(args, 0))),
            "delete_screenshot_history" => Task.FromResult<object?>(GetStringArg(args, 0).StartsWith("phone-") ? PhoneScreenshotCache.Current.Delete(GetStringArg(args, 0)) : DeleteScreenshotHistory(GetStringArg(args, 0))),
            "save_screenshot" => Task.FromResult<object?>(SaveScreenshot(GetStringArg(args, 0), GetStringArg(args, 1), GetOptionalJsonArg(args, 2), GetOptionalJsonArg(args, 3))),
            "copy_screenshot" => throw new WorkerException("HOST_REQUIRED", "此操作由 macOS AppKit 宿主执行"),
            "open_url" => Task.FromResult<object?>(OpenExternal("open", GetStringArg(args, 0), "无法打开链接")),
            "open_device_output_dir" => Task.FromResult<object?>(OpenExternal("open", _deviceToolsDirectory, "无法打开设备输出目录")),
            "set_device_observation" => Task.FromResult<object?>(SetDeviceObservation(GetBoolArg(args, 0), GetBoolArg(args, 1))),
            "get_device_tool_state" => Task.FromResult<object?>(GetDeviceToolState()),
            "get_android_devices" => Task.FromResult<object?>(GetAndroidDevices(GetStringArg(args, 0))),
            "get_ios_devices" => Task.FromResult<object?>(GetIosDevices(GetStringArg(args, 0))),
            "get_connected_devices" => Task.FromResult<object?>(GetConnectedDevices()),
            "get_android_log_apps" => Task.FromResult<object?>(GetAndroidLogApps(GetStringArg(args, 0))),
            "start_android_log" => Task.FromResult<object?>(StartAndroidLog(GetStringArg(args, 0), GetStringArg(args, 1))),
            "stop_android_log" => Task.FromResult<object?>(StopAndroidLog()),
            "start_android_monitor" => Task.FromResult<object?>(StartAndroidMonitor(GetStringArg(args, 0), GetStringArg(args, 1), GetStringArrayArg(args, 2))),
            "stop_android_monitor" => Task.FromResult<object?>(StopAndroidMonitor()),
            "get_android_log_records" => Task.FromResult<object?>(GetAndroidLogRecords(GetStringArg(args, 0))),
            "delete_android_log_records" => Task.FromResult<object?>(DeleteAndroidLogRecords(GetStringArg(args, 0), GetStringArrayArg(args, 1))),
            "start_ios_log" => Task.FromResult<object?>(StartIosLog(GetStringArg(args, 0))),
            "stop_ios_log" => Task.FromResult<object?>(StopIosLog()),
            "start_ios_monitor" => Task.FromResult<object?>(StartIosMonitor(GetStringArg(args, 0), GetStringArg(args, 1))),
            "stop_ios_monitor" => Task.FromResult<object?>(StopIosMonitor(args.GetArrayLength() > 0 && args[0].ValueKind == JsonValueKind.True)),
            "register_ios_monitor_video" => Task.FromResult<object?>(RegisterIosMonitorVideo(GetStringArg(args, 0))),
            "get_ios_log_records" => Task.FromResult<object?>(GetIosLogRecords(GetStringArg(args, 0))),
            "delete_ios_log_records" => Task.FromResult<object?>(DeleteIosLogRecords(GetStringArg(args, 0), GetStringArrayArg(args, 1))),
            "start_android_screen_mirror" => Task.FromResult<object?>(StartAndroidScreenMirror(GetStringArg(args, 0), GetStringArg(args, 1))),
            "get_android_screen_mirror_state" => Task.FromResult<object?>(GetAndroidScreenMirrorState(GetStringArg(args, 0))),
            "stop_android_screen_mirror" => Task.FromResult<object?>(StopAndroidScreenMirror(GetStringArg(args, 0), GetStringArg(args, 1))),
            "start_ios_screen_mirror" => Task.FromResult<object?>(StartIosScreenMirror(GetStringArg(args, 0))),
            "get_ios_screen_mirror_state" => Task.FromResult<object?>(GetIosScreenMirrorState(GetStringArg(args, 0))),
            "stop_ios_screen_mirror" => Task.FromResult<object?>(StopIosScreenMirror(GetStringArg(args, 0))),
            "send_android_screen_control" => Task.FromResult<object?>(SendAndroidScreenControl(GetObjectArg(args, 0))),
            "toggle_android_screen_power" => Task.FromResult<object?>(ToggleAndroidScreenPower(GetStringArg(args, 0))),
            "start_external_scrcpy" => Task.FromResult<object?>(StartExternalScrcpy(GetStringArg(args, 0), GetStringArg(args, 1))),
            "get_external_scrcpy_state" => Task.FromResult<object?>(GetExternalScrcpyState()),
            "stop_external_scrcpy" => Task.FromResult<object?>(StopExternalScrcpy()),
            "set_separate_screen_mode" => Task.FromResult<object?>(SetSeparateScreenMode(GetBoolArg(args, 0))),
            "update_separate_screen_overlay" => throw new WorkerException("NOT_SUPPORTED", "macOS 尚未实现分离浮窗"),
            "get_update_state" => Task.FromResult<object?>(new Dictionary<string, object?> { ["ok"] = true, ["status"] = "idle", ["message"] = "macOS 客户端暂不支持自动更新" }),
            "get_environment_status" => Task.FromResult<object?>(GetEnvironmentStatus()),
            _ => throw new WorkerException("METHOD_NOT_FOUND", $"macOS 尚未实现 RPC: {method}"),
        };
    }

    internal void Log(string message)
    {
        try
        {
            lock (_gate)
            {
                File.AppendAllText(LogPath, $"{DateTimeOffset.UtcNow:O} {message}{Environment.NewLine}", Encoding.UTF8);
            }
        }
        catch { }
    }

    internal void SetEventSink(Action<string>? sink)
    {
        lock (_gate)
        {
            _eventSink = sink;
            _eventSinkGeneration++;
            if (sink is not null && _deviceStateTask is null)
                _deviceStateTask = Task.Run(() => ObserveDeviceStateAsync(_deviceDiscoveryCancellation.Token));
            if (sink is not null && _deviceDiscoveryTask is null)
                _deviceDiscoveryTask = Task.Run(() => ObserveAndroidConnectionsAsync(_deviceDiscoveryCancellation.Token));
            if (sink is not null && _iosLogDiscoveryTask is null)
                _iosLogDiscoveryTask = Task.Run(() => ObserveIosLogConnectionsAsync(_deviceDiscoveryCancellation.Token));
        }
    }

    // macOS has no Windows AdbDeviceManager event source. Poll only the cheap
    // transport list; fetch properties/iOS details only after an actual change.
    private async Task ObserveAndroidConnectionsAsync(CancellationToken cancellationToken)
    {
        string? previous = null;
        string? lastError = null;
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                bool connected;
                int generation;
                lock (_gate) { connected = _eventSink is not null; generation = _eventSinkGeneration; }
                if (connected && _deviceObservationEnabled)
                {
                    var adb = FindTool("adb");
                    if (!string.IsNullOrEmpty(adb))
                    {
                        var result = RunTool(adb, new[] { "devices", "-l" }, TimeSpan.FromSeconds(6));
                        EnsureCommandSucceeded(result, "ADB_DISCOVERY_FAILED", "无法检测 Android 设备变化");
                        var devices = ParseDevices(result.Stdout);
                        ReconcileConnectedLogs("android", adb, devices.Where(item => item["state"]?.ToString() == "device")
                            .Select(item => item["serial"]!.ToString()!));
                        var signature = generation + ":" + string.Join("|", devices
                            .Select(item => $"{item["serial"]}:{item["state"]}").OrderBy(item => item, StringComparer.Ordinal));
                        if (signature != previous)
                        {
                            previous = signature;
                            Log($"Android connection changed: {signature}");
                            EmitEvent("macos-android-connections-changed", new Dictionary<string, object?>());
                        }
                        lastError = null;
                    }
                }
            }
            catch (Exception exception)
            {
                // A failed query is not evidence of device removal. Keep the last
                // snapshot and retry without interrupting video or recording.
                if (lastError != exception.Message) Log($"Android discovery retry: {exception.Message}");
                lastError = exception.Message;
            }
            try { await Task.Delay(TimeSpan.FromSeconds(_deviceObservationVisible ? 2 : 8), cancellationToken); }
            catch (OperationCanceledException) { break; }
        }
    }

    private void EmitEvent(string eventName, Dictionary<string, object?> payload)
    {
        payload["kind"] = eventName;
        var line = JsonSerializer.Serialize(new { kind = "event", @event = eventName, payload }, JsonDefaults.Options);
        Action<string>? sink;
        lock (_gate) sink = _eventSink;
        try { sink?.Invoke(line); } catch { }
    }

    private Dictionary<string, object?> StartAndroidScreenMirror(string serial, string owner = "")
    {
        var adb = RequireAdb();
        RequireDevice(adb, serial);
        var scrcpy = PrepareScrcpyTool();
        if (string.IsNullOrWhiteSpace(scrcpy))
            throw new WorkerException("SCRCPY_NOT_FOUND", "未找到 scrcpy，请安装 scrcpy 并加入 PATH");
        if (owner.Length == 0)
        {
            string previous;
            lock (_gate) previous = _mirrorSerial;
            if (previous.Length > 0 && previous != serial) StopAndroidScreenMirror(previous);
        }

        ScrcpyStreamSession? replaced = null;
        ScrcpyStreamSession session;
        lock (_gate)
        {
            if (_externalScrcpySerial == serial && _externalScrcpyProcess is { HasExited: false })
                throw new WorkerException("SCRCPY_EXTERNAL_ACTIVE", "请先关闭该设备的外部 scrcpy 窗口");
            if (owner.Length == 0) _mirrorSerial = serial;
            if (_mirrors.TryGetValue(serial, out var existing) && existing.Session.State.Active)
            {
                existing.Owners.Add(owner);
                return GetAndroidScreenMirrorState(serial);
            }
            replaced = existing?.Session;
            var owners = existing?.Owners ?? new HashSet<string>(StringComparer.Ordinal);
            owners.Add(owner);
            string? configuration = null;
            session = new ScrcpyStreamSession(adb, scrcpy, serial, _ => { }, packet =>
            {
                var data = Convert.ToBase64String(packet.Data);
                if (packet.IsConfig) configuration = data;
                EmitEvent("device-screen-packet", new Dictionary<string, object?>
                {
                    ["serial"] = serial, ["data"] = data,
                    ["pts"] = packet.PresentationTimeUs, ["config"] = packet.IsConfig,
                    ["key_frame"] = packet.IsKeyFrame, ["width"] = packet.Width,
                    ["height"] = packet.Height, ["codec"] = packet.Codec,
                    ["codec_config"] = packet.IsKeyFrame ? configuration : null,
                });
            }, state => EmitEvent("device-screen-state", state.ToDictionary(string.IsNullOrWhiteSpace(state.Error))
                .ToDictionary(pair => pair.Key, pair => (object?)pair.Value)));
            _mirrors[serial] = new MirrorSubscription(session, owners);
        }
        replaced?.Dispose();
        lock (_gate)
        {
            if (_mirrors.TryGetValue(serial, out var current) && current.Session == session) session.Start();
        }
        return GetAndroidScreenMirrorState(serial);
    }

    private Dictionary<string, object?> GetAndroidScreenMirrorState(string serial)
    {
        lock (_gate)
        {
            if (serial.Length == 0) serial = _mirrorSerial;
            var state = _mirrors.TryGetValue(serial, out var mirror) ? mirror.Session.State : new ScrcpyStreamState { Serial = serial };
            return state.ToDictionary(string.IsNullOrWhiteSpace(state.Error)).ToDictionary(pair => pair.Key, pair => (object?)pair.Value);
        }
    }

    private Dictionary<string, object?> StopAndroidScreenMirror(string serial, string owner = "")
    {
        ScrcpyStreamSession? session = null;
        lock (_gate)
        {
            if (serial.Length == 0 && owner.Length == 0) serial = _mirrorSerial;
            if (owner.Length == 0 && _mirrorSerial == serial) _mirrorSerial = string.Empty;
            if (_mirrors.TryGetValue(serial, out var mirror) && mirror.Owners.Remove(owner) && mirror.Owners.Count == 0)
            {
                _mirrors.Remove(serial);
                session = mirror.Session;
            }
        }
        session?.Dispose();
        return new() { ["ok"] = true, ["message"] = "已关闭当前视图的投屏" };
    }

    private Dictionary<string, object?> StartIosScreenMirror(string udid)
    {
        RequireIosDevice(udid);
        var screenshot = RequireTool("idevicescreenshot", "IOS_SCREENSHOT_TOOL_NOT_FOUND", "未找到 idevicescreenshot，请安装 libimobiledevice");
        StopIosScreenMirror(udid);
        lock (_gate)
        {
            _iosMirrorSerial = udid;
            _iosMirrorCancellation = new CancellationTokenSource();
            var cancellation = _iosMirrorCancellation;
            _iosMirrorTask = Task.Run(() => RunIosScreenMirrorAsync(screenshot, udid, cancellation.Token));
        }
        EmitEvent("device-screen-state", new Dictionary<string, object?>
        {
            ["ok"] = true, ["active"] = true, ["ready"] = false, ["serial"] = udid,
            ["backend"] = "ios-screenshot", ["error"] = string.Empty,
        });
        return new Dictionary<string, object?>
        {
            ["ok"] = true, ["active"] = true, ["ready"] = false, ["serial"] = udid,
            ["backend"] = "ios-screenshot", ["error"] = string.Empty,
        };
    }

    private Dictionary<string, object?> GetIosScreenMirrorState(string udid)
    {
        lock (_gate)
        {
            var active = _iosMirrorCancellation is { IsCancellationRequested: false } &&
                         string.Equals(_iosMirrorSerial, udid, StringComparison.OrdinalIgnoreCase);
            return new Dictionary<string, object?>
            {
                ["ok"] = active, ["active"] = active, ["ready"] = false,
                ["serial"] = udid, ["backend"] = "ios-screenshot", ["error"] = string.Empty,
            };
        }
    }

    private Dictionary<string, object?> StopIosScreenMirror(string udid)
    {
        CancellationTokenSource? cancellation;
        lock (_gate)
        {
            if (_iosMirrorCancellation is null ||
                (!string.IsNullOrWhiteSpace(udid) && !string.Equals(_iosMirrorSerial, udid, StringComparison.OrdinalIgnoreCase)))
                return new Dictionary<string, object?> { ["ok"] = true, ["active"] = false, ["ready"] = false, ["serial"] = udid, ["backend"] = "ios-screenshot" };
            cancellation = _iosMirrorCancellation;
            _iosMirrorCancellation = null;
            _iosMirrorSerial = string.Empty;
        }
        try { cancellation.Cancel(); } catch { }
        cancellation.Dispose();
        EmitEvent("device-screen-state", new Dictionary<string, object?>
        {
            ["ok"] = true, ["active"] = false, ["ready"] = false, ["serial"] = udid,
            ["backend"] = "ios-screenshot", ["error"] = string.Empty,
        });
        return new Dictionary<string, object?> { ["ok"] = true, ["active"] = false, ["ready"] = false, ["serial"] = udid, ["backend"] = "ios-screenshot" };
    }

    private async Task RunIosScreenMirrorAsync(string screenshotTool, string udid, CancellationToken cancellation)
    {
        var path = Path.Combine(_deviceToolsDirectory, $"ios-screen-{SanitizeFilePart(udid)}.png");
        var failures = 0;
        try
        {
            while (!cancellation.IsCancellationRequested)
            {
                try
                {
                    var result = RunTool(screenshotTool, new[] { "-u", udid, path }, TimeSpan.FromSeconds(8));
                    if (result.ExitCode == 0 && File.Exists(path))
                    {
                        failures = 0;
                        var data = await File.ReadAllBytesAsync(path, cancellation);
                        if (data.Length > 0)
                        {
                            EmitEvent("device-screen-image", new Dictionary<string, object?>
                            {
                                ["serial"] = udid, ["data"] = Convert.ToBase64String(data),
                                ["backend"] = "ios-screenshot",
                            });
                        }
                    }
                    else
                    {
                        failures++;
                        var detail = string.IsNullOrWhiteSpace(result.Stderr)
                            ? $"idevicescreenshot 失败（退出码 {result.ExitCode}）"
                            : result.Stderr.Trim();
                        Log($"ios screen capture failed udid={udid} code={result.ExitCode} stderr={detail}");
                        if (failures >= 3)
                        {
                            EmitEvent("device-screen-state", new Dictionary<string, object?>
                            {
                                ["ok"] = false, ["active"] = false, ["ready"] = false, ["serial"] = udid,
                                ["backend"] = "ios-screenshot",
                                ["error"] = $"iOS 屏幕服务不可用：{detail}。请安装支持当前 iOS 的镜像工具，或挂载匹配的 Developer Disk Image 后重试。",
                            });
                            lock (_gate)
                            {
                                if (string.Equals(_iosMirrorSerial, udid, StringComparison.OrdinalIgnoreCase))
                                {
                                    _iosMirrorCancellation = null;
                                    _iosMirrorSerial = string.Empty;
                                }
                            }
                            break;
                        }
                    }
                }
                catch (OperationCanceledException) when (cancellation.IsCancellationRequested) { break; }
                catch (Exception exception)
                {
                    failures++;
                    Log($"ios screen capture failed udid={udid}: {exception.Message}");
                    if (failures >= 3)
                    {
                        EmitEvent("device-screen-state", new Dictionary<string, object?>
                        {
                            ["ok"] = false, ["active"] = false, ["ready"] = false, ["serial"] = udid,
                            ["backend"] = "ios-screenshot", ["error"] = $"iOS 屏幕服务不可用：{exception.Message}",
                        });
                        break;
                    }
                }
                try { await Task.Delay(500, cancellation); } catch (OperationCanceledException) { break; }
            }
        }
        finally
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }
    }

    private Dictionary<string, object?> SendAndroidScreenControl(Dictionary<string, JsonElement> message)
    {
        ScrcpyStreamSession? session;
        lock (_gate)
        {
            var serial = message.TryGetValue("serial", out var target) ? target.GetString() : _mirrorSerial;
            session = serial != null && _mirrors.TryGetValue(serial, out var mirror) ? mirror.Session : null;
        }
        if (session is null || !session.State.Ready)
            return new() { ["ok"] = false, ["message"] = "实时画面尚未连接" };
        var action = message.TryGetValue("action", out var actionValue) ? actionValue.GetString() ?? string.Empty : string.Empty;
        var success = action switch
        {
            "touch" => session.SendTouch(GetInt(message, "touch_action"), GetULong(message, "pointer_id"),
                GetInt(message, "x"), GetInt(message, "y"), GetInt(message, "screen_width"),
                GetInt(message, "screen_height"), GetDouble(message, "pressure", 1), GetInt(message, "buttons", 1)),
            "key" => session.SendKey(GetInt(message, "key_action"), GetInt(message, "key_code"),
                GetInt(message, "repeat"), GetInt(message, "meta_state")),
            "text" => session.SendText(message.TryGetValue("text", out var text) ? text.GetString() ?? string.Empty : string.Empty),
            "back" => session.SendBack(),
            _ => false,
        };
        return new() { ["ok"] = success, ["message"] = success ? "已发送设备操作" : "设备操作发送失败" };
    }

    private Dictionary<string, object?> ToggleAndroidScreenPower(string serial)
    {
        var adb = RequireAdb();
        RequireDevice(adb, serial);
        var result = RunTool(adb, new[] { "-s", serial, "shell", "input", "keyevent", "26" }, TimeSpan.FromSeconds(5));
        EnsureCommandSucceeded(result, "ADB_SCREEN_POWER_FAILED", "无法切换 Android 屏幕电源");
        return new()
        {
            ["ok"] = true,
            ["device"] = serial,
            ["message"] = "已发送屏幕电源切换操作",
        };
    }

    private Dictionary<string, object?> StartExternalScrcpy(string serial, string deviceName)
    {
        var adb = RequireAdb();
        RequireDevice(adb, serial);
        var scrcpy = PrepareScrcpyTool();
        if (string.IsNullOrWhiteSpace(scrcpy)) throw new WorkerException("SCRCPY_NOT_FOUND", "未找到 scrcpy，请安装 scrcpy 并加入 PATH");
        lock (_gate)
        {
            if (_mirrors.TryGetValue(serial, out var mirror) && mirror.Owners.Any(owner => owner.Length > 0))
                throw new WorkerException("CANVAS_MIRROR_ACTIVE", "此设备正在 DeskFlow Canvas 投屏");
        }
        StopAndroidScreenMirror(serial);
        StopExternalScrcpy();
        var process = CreateProcess(scrcpy, new[] { "-s", serial, "--window-title", string.IsNullOrWhiteSpace(deviceName) ? serial : deviceName }, false);
        if (!process.Start()) throw new WorkerException("SCRCPY_START_FAILED", "外部 scrcpy 启动失败");
        lock (_gate)
        {
            _externalScrcpyProcess = process;
            _externalScrcpySerial = serial;
        }
        Log($"external scrcpy started pid={process.Id} serial={serial}");
        return new() { ["ok"] = true, ["active"] = true, ["serial"] = serial, ["message"] = "外部 scrcpy 已启动" };
    }

    private Dictionary<string, object?> GetExternalScrcpyState()
    {
        lock (_gate)
        {
            var active = _externalScrcpyProcess is { HasExited: false };
            return new() { ["ok"] = true, ["active"] = active, ["serial"] = active ? _externalScrcpySerial : string.Empty };
        }
    }

    private Dictionary<string, object?> StopExternalScrcpy()
    {
        Process? process;
        lock (_gate)
        {
            process = _externalScrcpyProcess;
            _externalScrcpyProcess = null;
            _externalScrcpySerial = string.Empty;
        }
        if (process is not null)
        {
            try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch { }
            try { process.Dispose(); } catch { }
        }
        return new() { ["ok"] = true, ["active"] = false, ["message"] = "外部 scrcpy 已停止" };
    }

    private Dictionary<string, object?> SetSeparateScreenMode(bool enabled)
    {
        if (enabled) throw new WorkerException("NOT_SUPPORTED", "macOS 尚未实现分离浮窗");
        lock (_gate)
        {
            _config["separate_screen_mode"] = false;
            PersistConfig();
        }
        return new() { ["ok"] = true, ["separate_screen_mode"] = enabled };
    }

    private string? PrepareScrcpyTool()
    {
        var executable = FindTool("scrcpy");
        if (string.IsNullOrWhiteSpace(executable)) return null;
        var candidates = new[]
        {
            Path.Combine(Path.GetDirectoryName(executable) ?? string.Empty, "scrcpy-server"),
            Path.Combine(Path.GetDirectoryName(executable) ?? string.Empty, "..", "share", "scrcpy", "scrcpy-server"),
            "/opt/homebrew/share/scrcpy/scrcpy-server",
            "/usr/local/share/scrcpy/scrcpy-server",
        };
        var server = candidates.Select(Path.GetFullPath).FirstOrDefault(File.Exists);
        if (server is null) return executable;
        var directory = Path.Combine(_deviceToolsDirectory, "scrcpy-runtime");
        var localExecutable = Path.Combine(directory, "scrcpy");
        var localServer = Path.Combine(directory, "scrcpy-server");
        try
        {
            Directory.CreateDirectory(directory);
            if (!File.Exists(localExecutable)) File.CreateSymbolicLink(localExecutable, executable);
            if (!File.Exists(localServer)) File.CreateSymbolicLink(localServer, server);
            return localExecutable;
        }
        catch (Exception exception)
        {
            Log($"scrcpy runtime link failed: {exception.Message}");
            return executable;
        }
    }

    private object[] GetScreenshotHistory() => LoadJsonArray(_screenshotHistoryPath)
        .Where(item => File.Exists(item.GetValueOrDefault("original_path")?.ToString() ?? string.Empty) || File.Exists(item.GetValueOrDefault("annotated_path")?.ToString() ?? string.Empty))
        .Select(item => new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["id"] = item.GetValueOrDefault("id", ""), ["time"] = item.GetValueOrDefault("time", ""),
            ["width"] = item.GetValueOrDefault("width", 0), ["height"] = item.GetValueOrDefault("height", 0),
            ["copied"] = item.ContainsKey("copied_at"), ["saved"] = item.ContainsKey("saved_at"),
            ["original_preview_data"] = ReadDataUrl(item.GetValueOrDefault("original_path")?.ToString()),
            ["annotated_preview_data"] = ReadDataUrl(item.GetValueOrDefault("annotated_path")?.ToString()),
        }).ToArray();

    private Dictionary<string, object?> GetScreenshotHistoryItem(string id)
    {
        var item = LoadJsonArray(_screenshotHistoryPath).FirstOrDefault(value => string.Equals(value.GetValueOrDefault("id")?.ToString(), id, StringComparison.Ordinal));
        // Reopen the original plus editable annotations; never draw annotations twice.
        var path = item?.GetValueOrDefault("original_path")?.ToString() ?? item?.GetValueOrDefault("annotated_path")?.ToString();
        if (item is null || string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return new() { ["ok"] = false, ["message"] = "截图历史不存在" };
        return new() { ["ok"] = true, ["history_id"] = id, ["data"] = DataUrlFromFile(path), ["width"] = item.GetValueOrDefault("width", 0), ["height"] = item.GetValueOrDefault("height", 0), ["annotations"] = item.GetValueOrDefault("annotations", Array.Empty<object>()), ["selection"] = item.GetValueOrDefault("selection") };
    }

    private Dictionary<string, object?> DeleteScreenshotHistory(string id)
    {
        var items = LoadJsonArray(_screenshotHistoryPath);
        var item = items.FirstOrDefault(value => string.Equals(value.GetValueOrDefault("id")?.ToString(), id, StringComparison.Ordinal));
        if (item is null) return new() { ["ok"] = false, ["message"] = "截图历史不存在" };
        foreach (var key in new[] { "original_path", "annotated_path" }) TryDelete(item.GetValueOrDefault(key)?.ToString());
        items.Remove(item);
        SaveJsonArray(_screenshotHistoryPath, items);
        return new() { ["ok"] = true, ["message"] = "截图历史已删除" };
    }

    private Dictionary<string, object?> SaveScreenshot(string dataUrl, string historyId, JsonElement? annotations, JsonElement? selection)
    {
        var path = SaveScreenshotData(dataUrl, historyId, annotations, selection, "saved_at");
        return new() { ["ok"] = true, ["path"] = path, ["message"] = $"截图已保存到 {path}" };
    }

    private string SaveScreenshotData(string dataUrl, string historyId, JsonElement? annotations, JsonElement? selection, string marker)
    {
        var bytes = DecodeDataUrl(dataUrl);
        var dimensions = ReadPngDimensions(bytes);
        var path = Path.Combine(GetScreenshotOutputDirectory(), $"screenshot_{DateTime.Now:yyyyMMdd_HHmmss_ffffff}.png");
        File.WriteAllBytes(path, bytes);
        if (historyId.StartsWith("phone-", StringComparison.Ordinal))
        {
            PhoneScreenshotCache.Current.Edit(historyId, annotations.HasValue ? JavaScriptSerializer.Convert(annotations.Value) : null, selection.HasValue ? JavaScriptSerializer.Convert(selection.Value) : null);
            return path;
        }
        var id = FindScreenshotHistory(historyId) ? historyId : EnsureScreenshotHistory(dataUrl, dimensions.Width, dimensions.Height);
        UpdateScreenshotHistory(id, dataUrl, annotations, selection, marker);
        return path;
    }

    private string EnsureScreenshotHistory(string dataUrl, int width, int height)
    {
        var items = LoadJsonArray(_screenshotHistoryPath);
        var id = Guid.NewGuid().ToString("N");
        var path = Path.Combine(_screenshotDirectory, $"screenshot_{DateTime.Now:yyyyMMdd_HHmmss_ffffff}_{id[..8]}_original.png");
        File.WriteAllBytes(path, DecodeDataUrl(dataUrl));
        items.Insert(0, new Dictionary<string, object?> { ["id"] = id, ["time"] = DateTime.Now.ToString("HH:mm:ss"), ["width"] = width, ["height"] = height, ["original_path"] = path });
        SaveJsonArray(_screenshotHistoryPath, items.Take(60).ToList());
        foreach (var expired in items.Skip(60))
            foreach (var key in new[] { "original_path", "annotated_path" }) TryDelete(expired.GetValueOrDefault(key)?.ToString());
        return id;
    }

    private bool FindScreenshotHistory(string id) => !string.IsNullOrWhiteSpace(id) &&
        LoadJsonArray(_screenshotHistoryPath).Any(item => string.Equals(item.GetValueOrDefault("id")?.ToString(), id, StringComparison.Ordinal));

    private void UpdateScreenshotHistory(string id, string dataUrl, JsonElement? annotations, JsonElement? selection, string marker)
    {
        var items = LoadJsonArray(_screenshotHistoryPath);
        var item = items.FirstOrDefault(value => string.Equals(value.GetValueOrDefault("id")?.ToString(), id, StringComparison.Ordinal));
        if (item is null) return;
        var annotatedPath = Path.Combine(_screenshotDirectory, $"screenshot_{id[..Math.Min(12, id.Length)]}_annotated.png");
        File.WriteAllBytes(annotatedPath, DecodeDataUrl(dataUrl));
        item["annotated_path"] = annotatedPath;
        item[marker] = DateTime.Now.ToString("O");
        if (annotations.HasValue) item["annotations"] = annotations.Value;
        if (selection.HasValue) item["selection"] = selection.Value;
        SaveJsonArray(_screenshotHistoryPath, items);
    }

    private Dictionary<string, object?> ImportScreenshot(string dataUrl)
    {
        var dimensions = ReadPngDimensions(DecodeDataUrl(dataUrl));
        var id = EnsureScreenshotHistory(dataUrl, dimensions.Width, dimensions.Height);
        return new() { ["ok"] = true, ["data"] = dataUrl, ["width"] = dimensions.Width, ["height"] = dimensions.Height, ["history_id"] = id };
    }

    private Dictionary<string, object?> MarkScreenshotCopied(string dataUrl, string historyId, JsonElement? annotations, JsonElement? selection)
    {
        if (historyId.StartsWith("phone-", StringComparison.Ordinal))
        {
            PhoneScreenshotCache.Current.Edit(historyId, annotations.HasValue ? JavaScriptSerializer.Convert(annotations.Value) : null, selection.HasValue ? JavaScriptSerializer.Convert(selection.Value) : null);
            return new() { ["ok"] = true, ["history_id"] = historyId, ["message"] = "截图已复制到剪贴板" };
        }
        var dimensions = ReadPngDimensions(DecodeDataUrl(dataUrl));
        var id = FindScreenshotHistory(historyId) ? historyId : EnsureScreenshotHistory(dataUrl, dimensions.Width, dimensions.Height);
        UpdateScreenshotHistory(id, dataUrl, annotations, selection, "copied_at");
        return new() { ["ok"] = true, ["history_id"] = id, ["message"] = "截图已复制到剪贴板" };
    }

    private string GetScreenshotOutputDirectory()
    {
        lock (_gate)
        {
            var configured = _config.GetValueOrDefault("screenshot_output_dir")?.ToString();
            var path = string.IsNullOrWhiteSpace(configured) ? _screenshotDirectory : Path.GetFullPath(Environment.ExpandEnvironmentVariables(configured));
            Directory.CreateDirectory(path);
            return path;
        }
    }

    private static string ReadDataUrl(string? path) => !string.IsNullOrWhiteSpace(path) && File.Exists(path)
        ? "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(path)) : string.Empty;
    private static string DataUrlFromFile(string path) => ReadDataUrl(path);
    private static byte[] DecodeDataUrl(string dataUrl)
    {
        var comma = dataUrl.IndexOf(',');
        if (comma < 0 || dataUrl.Length > 56 * 1024 * 1024 || !dataUrl.StartsWith("data:image/png;base64,", StringComparison.OrdinalIgnoreCase)) throw new WorkerException("INVALID_IMAGE", "无效的图片数据");
        try { return Convert.FromBase64String(dataUrl[(comma + 1)..]); } catch { throw new WorkerException("INVALID_IMAGE", "图片数据无法解码"); }
    }
    private static (int Width, int Height) ReadPngDimensions(byte[] bytes)
    {
        if (bytes.Length < 45 || !bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ||
            !bytes.AsSpan(12, 4).SequenceEqual("IHDR"u8)) throw new WorkerException("INVALID_IMAGE", "不是有效的 PNG 图片");
        var width = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(16, 4));
        var height = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(20, 4));
        if (width <= 0 || height <= 0 || width > 32768 || height > 32768 || (long)width * height > 200_000_000)
            throw new WorkerException("INVALID_IMAGE", "PNG 图片尺寸无效或过大");
        return (width, height);
    }
    private static List<Dictionary<string, object?>> LoadJsonArray(string path)
    {
        try { return JsonSerializer.Deserialize<List<Dictionary<string, object?>>>(File.ReadAllText(path), JsonDefaults.Options) ?? new(); } catch { return new(); }
    }
    private static void SaveJsonArray(string path, List<Dictionary<string, object?>> items)
    {
        var temporary = path + ".tmp";
        File.WriteAllText(temporary, JsonSerializer.Serialize(items, JsonDefaults.Options), new UTF8Encoding(false));
        File.Move(temporary, path, overwrite: true);
    }
    private static void TryDelete(string? path) { try { if (!string.IsNullOrWhiteSpace(path) && File.Exists(path) && !(SubmissionTaskStore.Current?.IsProtected(path) ?? true)) File.Delete(path); } catch { } }
    private static Dictionary<string, object?> OpenExternal(string executable, string path, string message)
    {
        if (string.IsNullOrWhiteSpace(path)) return new() { ["ok"] = false, ["message"] = message };
        var info = new ProcessStartInfo { FileName = executable, UseShellExecute = false, CreateNoWindow = true };
        info.ArgumentList.Add(path);
        using var process = Process.Start(info);
        return process is null ? new() { ["ok"] = false, ["message"] = message } : new() { ["ok"] = true, ["path"] = path };
    }
    private Dictionary<string, object?> GetConfig()
    {
        lock (_gate)
        {
            var result = new Dictionary<string, object?>(_config, StringComparer.Ordinal)
            {
                ["packaged_application"] = true,
                ["platform"] = "macos",
                ["current_version"] = "0.2.3",
                ["debug_version_editable"] = false,
                ["separate_screen_mode"] = false,
                ["analysis_endpoint"] = AnalysisEndpoint(),
                ["analysis_endpoint_effective_mode"] = AnalysisEndpoint() == PhoneMonitorService.LocalSubmissionEndpoint ? "local" : "online",
                ["device_tools_directory"] = _deviceToolsDirectory,
            };
            return result;
        }
    }

    private Dictionary<string, object?> SaveConfig(Dictionary<string, JsonElement> patch)
    {
        lock (_gate)
        {
            foreach (var item in patch)
                if (!AllowedConfigKeys.Contains(item.Key))
                    throw new WorkerException("UNSUPPORTED_SETTING", $"macOS 尚不支持此设置：{item.Key}");
            if (patch.TryGetValue("default_start_tab", out var startTab) &&
                (startTab.ValueKind != JsonValueKind.String || startTab.GetString() is not ("device" or "pc-desktop")))
                throw new WorkerException("INVALID_SETTING", "启动页面必须为手机工具或桌面工具");
            if (patch.TryGetValue("scene_theme", out var scene) &&
                (scene.ValueKind != JsonValueKind.String || string.IsNullOrEmpty(scene.GetString()) ||
                 scene.GetString()!.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')))
                throw new WorkerException("INVALID_SETTING", "无效的主题包名称");
            if (patch.TryGetValue("visual_mode", out var visual) &&
                (visual.ValueKind != JsonValueKind.String || visual.GetString() is not ("normal" or "transparent")))
                throw new WorkerException("INVALID_SETTING", "无效的窗口显示模式");
            if (patch.TryGetValue("clipboard_history_limit", out var limit) && (!limit.TryGetInt32(out var count) || count < 10 || count > 500))
                throw new WorkerException("INVALID_SETTING", "剪贴板历史条数必须在 10–500 之间");
            if (patch.TryGetValue("analysis_endpoint_mode", out var mode) &&
                (mode.ValueKind != JsonValueKind.String || mode.GetString() is not ("auto" or "local" or "online")))
                throw new WorkerException("INVALID_SETTING", "分析环境必须为自动、本地或线上");
            if (patch.TryGetValue("submission_recording_radius_seconds", out var radius) &&
                (radius.ValueKind != JsonValueKind.Number || !radius.TryGetInt32(out var seconds) || seconds is not (5 or 10 or 15 or 30)))
                throw new WorkerException("INVALID_SETTING", "录屏截取范围必须为 5、10、15 或 30 秒");
            if (patch.TryGetValue("submission_echo", out var echo) && echo.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw new WorkerException("INVALID_SETTING", "回显设置必须为布尔值");
            if (patch.TryGetValue("ai_prompt_templates", out var templates) &&
                (templates.ValueKind != JsonValueKind.Array || templates.EnumerateArray().Any(t =>
                    t.ValueKind != JsonValueKind.Object || !t.TryGetProperty("id", out var id) || id.ValueKind != JsonValueKind.String ||
                    !t.TryGetProperty("name", out var name) || name.ValueKind != JsonValueKind.String ||
                    !t.TryGetProperty("prompt", out var prompt) || prompt.ValueKind != JsonValueKind.String)))
                throw new WorkerException("INVALID_SETTING", "提示词模板格式无效");
            var previous = new Dictionary<string, object?>(_config);
            try
            {
                foreach (var item in patch) _config[item.Key] = JsonElementToObject(item.Value);
                PersistConfig();
                _phoneMonitor.SetSubmissionEndpoint(AnalysisEndpoint());
            }
            catch
            {
                _config.Clear();
                foreach (var item in previous) _config[item.Key] = item.Value;
                throw;
            }
            return GetConfig();
        }
    }

    private Dictionary<string, object?> GetDeviceToolState()
    {
        var adb = FindTool("adb");
        var ideviceId = FindTool("idevice_id");
        var ideviceInfo = FindTool("ideviceinfo");
        var idevicesyslog = FindTool("idevicesyslog");
        var idevicepair = FindTool("idevicepair");
        lock (_gate)
        {
            var logActive = _logProcess is { HasExited: false };
            var iosLogActive = _iosLogProcess is { HasExited: false };
            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["adb_available"] = !string.IsNullOrEmpty(adb),
                ["ios_available"] = !string.IsNullOrEmpty(ideviceId) && !string.IsNullOrEmpty(ideviceInfo) && !string.IsNullOrEmpty(idevicesyslog),
                ["ios_pairing_tool_available"] = !string.IsNullOrEmpty(idevicepair),
                ["output_dir"] = _deviceToolsDirectory,
                ["revision"] = Interlocked.Increment(ref _deviceStateRevision),
                ["log"] = new Dictionary<string, object?>
                {
                    ["active"] = logActive,
                    ["device"] = _logSerial,
                    ["target_package"] = _logTargetPackage,
                    ["path"] = logActive ? _logPath : string.Empty,
                    ["started_at"] = logActive ? _logStartedAt.ToLocalTime().ToString("HH:mm:ss") : string.Empty,
                    ["running"] = logActive,
                    ["awaiting_save"] = false,
                },
                ["recording"] = RecordingState(),
                ["monitor"] = !_iosMonitorActive ? _phoneMonitor.GetState() : new Dictionary<string, object?>
                {
                    ["active"] = (_monitorActive && logActive) || (_iosMonitorActive && iosLogActive),
                    ["pending"] = false,
                    ["capture_healthy"] = (_monitorActive && logActive) || (_iosMonitorActive && iosLogActive),
                    ["platform"] = _iosMonitorActive ? "ios" : "android",
                    ["device"] = _iosMonitorActive ? _iosMonitorUdid : _monitorSerial,
                    ["device_name"] = _iosMonitorActive ? _iosMonitorDeviceName : _monitorDeviceName,
                    ["path"] = _iosMonitorActive ? _iosLogPath : (_monitorActive ? _logPath : string.Empty),
                    ["session_path"] = _iosMonitorActive ? _iosLogPath : (_monitorActive ? _logPath : string.Empty),
                    ["session_id"] = _iosMonitorActive ? _iosMonitorSessionId : _monitorSessionId,
                    ["started_at"] = _iosMonitorActive ? _iosMonitorStartedAt.ToLocalTime().ToString("HH:mm:ss") : (_monitorActive ? _monitorStartedAt.ToLocalTime().ToString("HH:mm:ss") : string.Empty),
                    ["duration_seconds"] = _iosMonitorActive
                        ? Math.Max(0, (int)(DateTimeOffset.UtcNow - _iosMonitorStartedAt).TotalSeconds)
                        : (_monitorActive ? Math.Max(0, (int)(DateTimeOffset.UtcNow - _monitorStartedAt).TotalSeconds) : 0),
                    ["segment_seconds"] = 0,
                    ["segment_count"] = 0,
                },
            };
        }
    }

    private Dictionary<string, object?> GetAndroidDevices(string selectedSerial)
    {
        var adb = RequireAdb();
        var command = RunTool(adb, new[] { "devices", "-l" }, TimeSpan.FromSeconds(6));
        EnsureCommandSucceeded(command, "ADB_DEVICES_FAILED", "adb 无法读取设备");
        var devices = ParseDevices(command.Stdout);
        var detail = devices.FirstOrDefault(item =>
            string.Equals(item["serial"]?.ToString(), selectedSerial, StringComparison.OrdinalIgnoreCase))
            ?? devices.FirstOrDefault(item => string.Equals(item["state"]?.ToString(), "device", StringComparison.Ordinal));
        if (detail is not null && detail["state"]?.ToString() == "device")
            AddDeviceDetails(adb, detail);
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["adb_available"] = true,
            ["adb_path"] = adb,
            ["output_dir"] = _deviceToolsDirectory,
            ["devices"] = devices,
        };
    }

    private Dictionary<string, object?> GetIosDevices(string selectedUdid)
    {
        var ideviceId = RequireTool("idevice_id", "IOS_DEVICE_TOOL_NOT_FOUND", "未找到 idevice_id，请安装 libimobiledevice");
        var ideviceInfo = RequireTool("ideviceinfo", "IOS_DEVICE_TOOL_NOT_FOUND", "未找到 ideviceinfo，请安装 libimobiledevice");
        var command = RunTool(ideviceId, new[] { "-l" }, TimeSpan.FromSeconds(8));
        EnsureCommandSucceeded(command, "IOS_DEVICES_FAILED", "无法读取 iOS 设备列表");
        var pairing = GetIosPairingStatus();
        var devices = new List<Dictionary<string, object?>>();
        foreach (var udid in command.Stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(udid)) continue;
            var device = ParseIosDevice(udid);
            if (device is null) continue;
            devices.Add(device);
        }
        var selected = devices.FirstOrDefault(item => string.Equals(item["serial"]?.ToString(), selectedUdid, StringComparison.OrdinalIgnoreCase));
        if (selected is not null)
            selected["selected"] = true;
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["ios_available"] = true,
            ["idevice_id_path"] = ideviceId,
            ["ideviceinfo_path"] = ideviceInfo,
            ["idevicepair_path"] = pairing.Path,
            ["pairing_status"] = pairing.Status,
            ["pairing_message"] = pairing.Message,
            ["output_dir"] = _deviceToolsDirectory,
            ["devices"] = devices,
        };
    }

    private Dictionary<string, object?> GetConnectedDevices()
    {
        var devices = new List<Dictionary<string, object?>>();
        var errors = new List<Dictionary<string, object?>>();
        var androidAvailable = !string.IsNullOrEmpty(FindTool("adb"));
        var iosAvailable = !string.IsNullOrEmpty(FindTool("idevice_id"))
            && !string.IsNullOrEmpty(FindTool("ideviceinfo"));

        try
        {
            var android = GetAndroidDevices(string.Empty);
            if (android["devices"] is IEnumerable<Dictionary<string, object?>> androidDevices)
                devices.AddRange(androidDevices);
        }
        catch (WorkerException exception)
        {
            errors.Add(new Dictionary<string, object?> { ["platform"] = "android", ["code"] = exception.Code, ["message"] = exception.Message });
        }

        try
        {
            var ios = GetIosDevices(string.Empty);
            if (ios["devices"] is IEnumerable<Dictionary<string, object?>> iosDevices)
                devices.AddRange(iosDevices);
        }
        catch (WorkerException exception)
        {
            errors.Add(new Dictionary<string, object?> { ["platform"] = "ios", ["code"] = exception.Code, ["message"] = exception.Message });
        }

        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["devices"] = devices,
            ["android_available"] = androidAvailable,
            ["ios_available"] = iosAvailable,
            ["errors"] = errors,
            ["output_dir"] = _deviceToolsDirectory,
        };
    }

    private Dictionary<string, object?>? ParseIosDevice(string udid)
    {
        var ideviceInfo = RequireTool("ideviceinfo", "IOS_DEVICE_TOOL_NOT_FOUND", "未找到 ideviceinfo，请安装 libimobiledevice");
        var info = RunTool(ideviceInfo, new[] { "-u", udid, "-s" }, TimeSpan.FromSeconds(10));
        if (info.ExitCode != 0)
        {
            Log($"iOS device info unavailable udid={udid} stderr={info.Stderr.Trim()}");
            return null;
        }
        var values = ParseKeyValues(info.Stdout);
        var productType = values.GetValueOrDefault("ProductType", string.Empty);
        var deviceName = values.GetValueOrDefault("DeviceName", string.Empty);
        var productVersion = values.GetValueOrDefault("ProductVersion", string.Empty);
        return new Dictionary<string, object?>
        {
            ["platform"] = "ios",
            ["serial"] = udid,
            ["state"] = "device",
            ["manufacturer"] = "Apple",
            ["brand"] = "Apple",
            ["model"] = string.IsNullOrWhiteSpace(deviceName) ? productType : deviceName,
            ["product"] = productType,
            ["ios_version"] = productVersion,
            ["android_version"] = string.Empty,
            ["sdk"] = string.Empty,
            ["resolution"] = "-",
            ["battery"] = "-",
            ["storage"] = "-",
            ["connection"] = "USB",
        };
    }

    private Dictionary<string, object?> GetAndroidLogApps(string serial)
    {
        var adb = RequireAdb();
        RequireDevice(adb, serial);
        var command = RunTool(adb, new[] { "-s", serial, "shell", "pm", "list", "packages", "-3" }, TimeSpan.FromSeconds(15));
        EnsureCommandSucceeded(command, "ADB_APPS_FAILED", "无法读取手机应用列表");
        var apps = command.Stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(line => line.Trim())
            .Where(line => line.StartsWith("package:", StringComparison.Ordinal))
            .Select(line => line["package:".Length..].Trim())
            .Where(IsPackageName)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(value => value, StringComparer.OrdinalIgnoreCase)
            .Select(value => new Dictionary<string, object?> { ["name"] = value, ["package"] = value })
            .ToArray();
        return new Dictionary<string, object?> { ["ok"] = true, ["apps"] = apps, ["source"] = "device" };
    }

    private Dictionary<string, object?> StartAndroidLog(string serial, string targetPackage)
    {
        var adb = RequireAdb();
        RequireDevice(adb, serial);
        targetPackage = targetPackage.Trim();
        if (targetPackage.Length > 0 && !IsPackageName(targetPackage))
            throw new WorkerException("INVALID_PACKAGE", "应用包名格式不正确");
        var arguments = new List<string> { "-s", serial, "logcat", "-v", "threadtime", "-T", "1" };
        if (targetPackage.Length > 0)
        {
            var ids = RunTool(adb, new[] { "-s", serial, "shell", "pidof", targetPackage }, TimeSpan.FromSeconds(5));
            var pid = ids.Stdout.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault(value => int.TryParse(value, out var number) && number > 0);
            if (pid is null) throw new WorkerException("APP_NOT_RUNNING", "指定应用未运行，无法开始抓取日志");
            arguments.Add("--pid=" + pid);
        }
        lock (_gate)
        {
            if (_logProcess is { HasExited: false })
                throw new WorkerException("LOG_ALREADY_ACTIVE", "当前已有日志采集任务");
            _logProcess?.Dispose();
            _logFile?.Dispose();

            var safeSerial = SanitizeFilePart(serial);
            var fileName = $"android_log_{safeSerial}_{DateTime.Now:yyyyMMdd_HHmmss_fff}_{Guid.NewGuid():N}.txt";
            var path = Path.Combine(_deviceToolsDirectory, fileName);
            var process = CreateProcess(adb, arguments, redirectOutput: true);
            try
            {
                if (!process.Start()) throw new InvalidOperationException("adb logcat 进程启动失败");
                _logFile = new RollingDeviceLog.Sink(new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read));
                DeviceLogFiles.RegisterOwner(path, serial);
                SubmissionTaskStore.Current.RegisterCapture(new[] { path, path + ".device" });
                ObserveLogProcess(process, "android", serial);
                _logCopyTask = CopyOutputAsync(process, _logFile);
                _logProcess = process;
                _logSerial = serial;
                _logTargetPackage = targetPackage;
                _logPath = path;
                _logStartedAt = DateTimeOffset.UtcNow;
            }
            catch
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                process.Dispose();
                _logFile?.Dispose();
                _logFile = null;
                throw;
            }
            return new Dictionary<string, object?>
            {
                ["ok"] = true, ["message"] = "已开始采集 Android 日志", ["path"] = path,
                ["device"] = serial, ["target_package"] = targetPackage,
            };
        }
    }

    private Dictionary<string, object?> StopAndroidLog()
    {
        Process? process;
        RollingDeviceLog.Sink? file;
        string path;
        string serial;
        DateTimeOffset started;
        Task? copyTask;
        lock (_gate)
        {
            process = _logProcess;
            file = _logFile;
            path = _logPath;
            serial = _logSerial;
            started = _logStartedAt;
            copyTask = _logCopyTask;
            if (process is null) throw new WorkerException("LOG_NOT_ACTIVE", "当前没有日志采集任务");
            SubmissionTaskStore.Current.RegisterCapture(new[] { path, path + ".device" });
            _stoppingLogPaths.Add(path);
            _logProcess = null;
            _logFile = null;
            _logCopyTask = null;
            _logPath = string.Empty;
            _logSerial = string.Empty;
            _logTargetPackage = string.Empty;
        }

        try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch { }
        try { process.WaitForExit(2000); } catch { }
        try { copyTask?.Wait(TimeSpan.FromSeconds(2)); } catch { }
        try { file?.Flush(true); } catch { }
        file?.Dispose();
        process.Dispose();
        lock (_gate) _stoppingLogPaths.Remove(path);

        var size = File.Exists(path) ? new FileInfo(path).Length : 0;
        var duration = Math.Max(0, (int)(DateTimeOffset.UtcNow - started).TotalSeconds);
        _monitorActive = false;
        _monitorSerial = string.Empty;
        _monitorDeviceName = string.Empty;
        _monitorSessionId = string.Empty;
        _monitorStartedAt = default;
        return new Dictionary<string, object?>
        {
            ["ok"] = true, ["message"] = "日志采集已停止", ["path"] = path,
            ["device"] = serial, ["duration_seconds"] = duration,
            ["size_bytes"] = size,
        };
    }

    private Dictionary<string, object?> StartAndroidMonitor(string serial, string name, string[] packages)
    {
        RequireDevice(RequireAdb(), serial);
        if (string.IsNullOrEmpty(FindTool("ffmpeg")) || string.IsNullOrEmpty(FindTool("ffprobe")))
            throw new WorkerException("FFMPEG_NOT_FOUND", "手机监听和 AI 提单需要 FFmpeg，请先安装 FFmpeg");
        if (_iosMonitorActive) throw new WorkerException("MONITOR_ACTIVE", "请先停止 iOS 监听");
        return _phoneMonitor.Start(serial, name, packages).ToDictionary(p => p.Key, p => (object?)p.Value);
    }

    private Dictionary<string, object?> StopAndroidMonitor() => _phoneMonitor.Stop().ToDictionary(p => p.Key, p => (object?)p.Value);

    private IEnumerable<string> RotateLogsAfterSubmission(DateTime boundary)
    {
        var protectedPaths = _phoneMonitor.RotateForSuccessfulSubmission(boundary).ToList();
        lock (_gate)
        {
            RotateDeviceLog(_logFile, _logPath, _logSerial, "android", boundary);
            RotateDeviceLog(_iosLogFile, _iosLogPath, _iosLogUdid, "ios", boundary);
            foreach (var (key, capture) in _connectedLogs)
                RotateDeviceLog(capture.Sink, capture.Path, key.Serial, key.Platform, boundary);
            protectedPaths.AddRange(ActiveLogPaths());
        }
        WakeDeviceStateObserver();
        return protectedPaths;
    }

    private void RotateDeviceLog(RollingDeviceLog.Sink? sink, string path, string serial, string platform, DateTime boundary)
    {
        if (sink is null || path.Length == 0 || SubmissionTaskStore.Current.IsTaskPinned(path)) return;
        var name = $"{platform}_log_{SanitizeFilePart(serial)}_{boundary.ToLocalTime():yyyyMMdd_HHmmss_fff}_{Guid.NewGuid():N}.txt";
        var archived = Path.Combine(_deviceToolsDirectory, name);
        if (!DeviceLogFiles.IsPlainPath(path)) return;
        if (!sink.Rotate(path, archived, boundary)) return;
        DeviceLogFiles.RegisterOwner(archived, serial);
        // Ownership sidecars are covered by their log's cutoff, including freshly archived copies.
        File.SetLastWriteTimeUtc(archived + ".device", File.GetLastWriteTimeUtc(archived));
    }

    private async Task CopyOutputAsync(Process process, RollingDeviceLog.Sink file)
    {
        try
        {
            if (process.StandardOutput.BaseStream is { } output)
                await RollingDeviceLog.CopyAsync(output, file);
        }
        catch (ObjectDisposedException) { }
        catch (IOException failure) { Log($"Log capture output interrupted: {failure}"); }
    }

    private Dictionary<string, object?> GetAndroidLogRecords(string serial)
    {
        var manualRecords = Directory.EnumerateFiles(_deviceToolsDirectory, "android_log_*.txt")
            .Select(path => CreateLogRecord(path, serial))
            .Where(record => record is not null)
            .Cast<Dictionary<string, object?>>()
            .OrderByDescending(record => record["started_at"]?.ToString(), StringComparer.Ordinal)
            .ToArray();
        var monitored = _phoneMonitor.GetLogRecords(serial, _logPath);
        var records = manualRecords.Cast<object>().Concat(monitored.TryGetValue("records", out var rows) && rows is object[] items ? items : Array.Empty<object>()).ToArray();
        return new Dictionary<string, object?> { ["ok"] = true, ["records"] = records };
    }

    private Dictionary<string, object?> DeleteAndroidLogRecords(string serial, string[] recordIds)
    {
        var result = _phoneMonitor.DeleteLogRecords(serial, recordIds, _logPath);
        var deleted = result.TryGetValue("deleted", out var count) ? Convert.ToInt32(count) : 0;
        foreach (var recordId in recordIds)
        {
            if (string.IsNullOrWhiteSpace(recordId)) continue;
            lock (_gate)
            {
                var path = DeviceLogFiles.Resolve(_deviceToolsDirectory, recordId, "android", serial);
                if (path is null || !DeviceLogFiles.CanDelete(path, ActiveLogPaths(), _ => true)) continue;
                SubmissionTaskStore.Current.ReleaseEvidence(new[] { path, path + ".device" });
                if (!DeviceLogFiles.CanDelete(path, ActiveLogPaths(), SubmissionTaskStore.Current.CanDelete)) continue;
                File.Delete(path);
                File.Delete(path + ".device");
                deleted++;
            }
        }
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["deleted"] = deleted,
            ["device"] = serial,
            ["message"] = deleted > 0 ? $"已删除 {deleted} 条日志记录" : "没有可删除的日志记录",
        };
    }

    private Dictionary<string, object?> StartIosLog(string udid)
    {
        var syslog = RequireTool("idevicesyslog", "IOS_DEVICE_TOOL_NOT_FOUND", "未找到 idevicesyslog，请安装 libimobiledevice");
        RequireIosDevice(udid);
        lock (_gate)
        {
            if (_iosLogProcess is { HasExited: false })
                throw new WorkerException("IOS_LOG_ALREADY_ACTIVE", "当前已有 iOS 日志采集任务");
            _iosLogProcess?.Dispose();
            _iosLogFile?.Dispose();

            var safeUdid = SanitizeFilePart(udid);
            var path = Path.Combine(_deviceToolsDirectory, $"ios_log_{safeUdid}_{DateTime.Now:yyyyMMdd_HHmmss_fff}_{Guid.NewGuid():N}.txt");
            var process = CreateProcess(syslog, new[] { "-u", udid, "--no-colors", "-x" }, redirectOutput: true);
            try
            {
                if (!process.Start()) throw new InvalidOperationException("idevicesyslog 进程启动失败");
                _iosLogFile = new RollingDeviceLog.Sink(new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read));
                DeviceLogFiles.RegisterOwner(path, udid);
                SubmissionTaskStore.Current.RegisterCapture(new[] { path, path + ".device" });
                ObserveLogProcess(process, "ios", udid);
                _iosLogCopyTask = CopyOutputAsync(process, _iosLogFile);
                _iosLogProcess = process;
                _iosLogUdid = udid;
                _iosLogPath = path;
                _iosLogStartedAt = DateTimeOffset.UtcNow;
            }
            catch
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                process.Dispose();
                _iosLogFile?.Dispose();
                _iosLogFile = null;
                throw;
            }
            return new Dictionary<string, object?>
            {
                ["ok"] = true, ["message"] = "已开始采集 iOS 日志", ["path"] = path,
                ["device"] = udid, ["platform"] = "ios",
            };
        }
    }

    internal static async Task CopyRollingIosLogAsync(Stream input, FileStream file, long maximumBytes = 32L * 1024 * 1024)
    {
        try { await RollingDeviceLog.CopyAsync(input, file, maximumBytes); }
        catch (ObjectDisposedException) { }
        catch (IOException exception) { NativeLog.Write("iOS log capture stopped: " + exception.Message); }
    }

    private Dictionary<string, object?> StopIosLog()
    {
        Process? process;
        RollingDeviceLog.Sink? file;
        string path;
        string udid;
        DateTimeOffset started;
        Task? copyTask;
        lock (_gate)
        {
            process = _iosLogProcess;
            file = _iosLogFile;
            path = _iosLogPath;
            udid = _iosLogUdid;
            started = _iosLogStartedAt;
            copyTask = _iosLogCopyTask;
            if (process is null) throw new WorkerException("IOS_LOG_NOT_ACTIVE", "当前没有 iOS 日志采集任务");
            SubmissionTaskStore.Current.RegisterCapture(new[] { path, path + ".device" });
            _stoppingLogPaths.Add(path);
            _iosLogProcess = null;
            _iosLogFile = null;
            _iosLogCopyTask = null;
            _iosLogPath = string.Empty;
            _iosLogUdid = string.Empty;
        }

        try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch { }
        try { process.WaitForExit(2000); } catch { }
        try { copyTask?.Wait(TimeSpan.FromSeconds(2)); } catch { }
        try { file?.Flush(true); } catch { }
        file?.Dispose();
        process.Dispose();
        lock (_gate) _stoppingLogPaths.Remove(path);

        var size = File.Exists(path) ? new FileInfo(path).Length : 0;
        var duration = Math.Max(0, (int)(DateTimeOffset.UtcNow - started).TotalSeconds);
        _iosMonitorActive = false;
        _iosMonitorUdid = string.Empty;
        _iosMonitorDeviceName = string.Empty;
        _iosMonitorSessionId = string.Empty;
        _iosMonitorStartedAt = default;
        return new Dictionary<string, object?>
        {
            ["ok"] = true, ["message"] = "iOS 日志采集已停止", ["path"] = path,
            ["device"] = udid, ["platform"] = "ios", ["duration_seconds"] = duration,
            ["size_bytes"] = size,
        };
    }

    private Dictionary<string, object?> StartIosMonitor(string udid, string deviceName)
    {
        lock (_gate)
        {
            if (_iosMonitorActive && _iosLogProcess is { HasExited: false })
                throw new WorkerException("IOS_MONITOR_ALREADY_ACTIVE", "当前已有 iOS 监听任务");
            var result = StartIosLog(udid);
            _iosMonitorActive = true;
            _iosMonitorUdid = udid;
            _iosMonitorDeviceName = string.IsNullOrWhiteSpace(deviceName) ? udid : deviceName;
            _iosMonitorSessionId = Guid.NewGuid().ToString("N");
            _iosMonitorStartedAt = _iosLogStartedAt;
            result["active"] = true;
            result["capture_healthy"] = true;
            result["device_name"] = _iosMonitorDeviceName;
            result["session_id"] = _iosMonitorSessionId;
            result["session_path"] = _iosLogPath;
            result["message"] = "已开始 iOS 系统日志监听（不含投屏和录屏）";
            return result;
        }
    }

    private Dictionary<string, object?> StopIosMonitor(bool discard)
    {
        lock (_gate)
        {
            if (!_iosMonitorActive)
                throw new WorkerException("IOS_MONITOR_NOT_ACTIVE", "当前没有 iOS 监听任务");
            var sessionId = _iosMonitorSessionId;
            var deviceName = _iosMonitorDeviceName;
            var result = StopIosLog();
            var discarded = false;
            if (discard && result["path"] is string path)
            {
                SubmissionTaskStore.Current.ReleaseEvidence(new[] { path, path + ".device" });
                if (DeviceLogFiles.CanDelete(path, ActiveLogPaths(), SubmissionTaskStore.Current.CanDelete))
                {
                    File.Delete(path);
                    File.Delete(path + ".device");
                    discarded = true;
                }
            }
            result["active"] = false;
            result["capture_healthy"] = false;
            result["device_name"] = deviceName;
            result["session_id"] = sessionId;
            result["session_path"] = result["path"];
            result["message"] = discarded ? "本次 iOS 监听日志已丢弃" : discard ? "iOS 监听已停止，附件仍受任务保护，未删除" : "iOS 日志监听已停止";
            return result;
        }
    }

    private Dictionary<string, object?> RegisterIosMonitorVideo(string path)
    {
        var root = Path.GetFullPath(_deviceToolsDirectory).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        var full = Path.GetFullPath(path);
        var info = new FileInfo(full);
        if (!full.StartsWith(root, StringComparison.Ordinal) ||
            !info.Name.StartsWith("ios_monitor_", StringComparison.Ordinal) ||
            !string.Equals(info.Extension, ".mp4", StringComparison.OrdinalIgnoreCase) ||
            !info.Exists || info.Length < 1024 || info.LinkTarget is not null)
            throw new WorkerException("IOS_MONITOR_VIDEO_INVALID", "iPhone 录屏文件不存在或无效");
        return new Dictionary<string, object?> { ["ok"] = true, ["url"] = _submissionMedia.Value.Register(full),
            ["path"] = full, ["size_bytes"] = info.Length };
    }

    private Dictionary<string, object?> GetIosLogRecords(string udid)
    {
        var records = Directory.EnumerateFiles(_deviceToolsDirectory, "ios_log_*.txt")
            .Select(path => CreateLogRecord(path, udid, "ios"))
            .Where(record => record is not null)
            .Cast<Dictionary<string, object?>>()
            .OrderByDescending(record => record["started_at"]?.ToString(), StringComparer.Ordinal)
            .ToArray();
        return new Dictionary<string, object?> { ["ok"] = true, ["records"] = records, ["platform"] = "ios" };
    }

    private Dictionary<string, object?> DeleteIosLogRecords(string udid, string[] recordIds)
    {
        var deleted = 0;
        foreach (var recordId in recordIds)
        {
            if (string.IsNullOrWhiteSpace(recordId)) continue;
            lock (_gate)
            {
                var path = DeviceLogFiles.Resolve(_deviceToolsDirectory, recordId, "ios", udid);
                if (path is null || !DeviceLogFiles.CanDelete(path, ActiveLogPaths(), _ => true)) continue;
                SubmissionTaskStore.Current.ReleaseEvidence(new[] { path, path + ".device" });
                if (!DeviceLogFiles.CanDelete(path, ActiveLogPaths(), SubmissionTaskStore.Current.CanDelete)) continue;
                File.Delete(path);
                File.Delete(path + ".device");
                deleted++;
            }
        }
        return new Dictionary<string, object?>
        {
            ["ok"] = true, ["deleted"] = deleted, ["device"] = udid, ["platform"] = "ios",
            ["message"] = deleted > 0 ? $"已删除 {deleted} 条 iOS 日志记录" : "没有可删除的 iOS 日志记录",
        };
    }

    private Dictionary<string, object?> GetEnvironmentStatus()
    {
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["winget_available"] = false,
            ["tools"] = new[]
            {
                ToolState("adb", "Android Debug Bridge"),
                ToolState("scrcpy", "scrcpy"),
                ToolState("ffmpeg", "FFmpeg"),
                ToolState("idevice_id", "libimobiledevice device discovery"),
                ToolState("ideviceinfo", "libimobiledevice device info"),
                ToolState("idevicesyslog", "libimobiledevice syslog"),
                ToolState("idevicescreenshot", "libimobiledevice screen preview"),
                ToolState("idevicepair", "libimobiledevice pairing check"),
            },
        };
    }

    private (string Path, string Status, string Message) GetIosPairingStatus()
    {
        var tool = FindTool("idevicepair");
        if (string.IsNullOrWhiteSpace(tool))
            return (string.Empty, "tool_unavailable", "未找到 idevicepair");
        try
        {
            var result = RunTool(tool, new[] { "validate" }, TimeSpan.FromSeconds(8));
            var output = (result.Stdout + "\n" + result.Stderr).Trim();
            if (result.ExitCode == 0)
                return (tool, "paired", string.IsNullOrWhiteSpace(output) ? "iOS 设备已配对" : output);
            if (output.Contains("No device found", StringComparison.OrdinalIgnoreCase))
                return (tool, "no_device", output);
            return (tool, "unpaired_or_untrusted", string.IsNullOrWhiteSpace(output) ? "iOS 设备未配对或未信任" : output);
        }
        catch (WorkerException exception)
        {
            return (tool, "error", exception.Message);
        }
    }

    private Dictionary<string, object?> ToolState(string key, string name)
    {
        var path = FindTool(key);
        return new Dictionary<string, object?>
        {
            ["key"] = key, ["name"] = name, ["available"] = !string.IsNullOrEmpty(path),
            ["path"] = path, ["installing"] = false,
            ["error"] = string.IsNullOrEmpty(path) ? $"未找到 {name}，请安装后加入 PATH 或配置环境变量" : string.Empty,
        };
    }

    private string RequireAdb()
    {
        var adb = FindTool("adb");
        if (string.IsNullOrEmpty(adb))
            throw new WorkerException("ADB_NOT_FOUND", "未找到 adb，请安装 Android Platform Tools 并加入 PATH");
        return adb;
    }

    private void RequireDevice(string adb, string serial)
    {
        if (string.IsNullOrWhiteSpace(serial)) throw new WorkerException("INVALID_DEVICE", "设备序列号不能为空");
        var result = RunTool(adb, new[] { "-s", serial, "get-state" }, TimeSpan.FromSeconds(5));
        EnsureCommandSucceeded(result, "DEVICE_UNAVAILABLE", "设备不可用或已断开");
        if (!result.Stdout.Trim().Equals("device", StringComparison.OrdinalIgnoreCase))
            throw new WorkerException("DEVICE_UNAVAILABLE", "设备未处于可用状态");
    }

    private static List<Dictionary<string, object?>> ParseDevices(string output)
    {
        var devices = new List<Dictionary<string, object?>>();
        foreach (var rawLine in output.Split('\n'))
        {
            var line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith("List of devices", StringComparison.Ordinal)) continue;
            var parts = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2) continue;
            var item = new Dictionary<string, object?>
            {
                ["platform"] = "android",
                ["serial"] = parts[0], ["state"] = parts[1],
                ["manufacturer"] = "", ["brand"] = "", ["model"] = "", ["product"] = "",
                ["android_version"] = "", ["sdk"] = "", ["resolution"] = "-",
                ["battery"] = "-", ["storage"] = "-", ["connection"] = parts[0].Contains(':') ? "无线调试" : "USB",
            };
            foreach (var part in parts.Skip(2))
            {
                var separator = part.IndexOf(':');
                if (separator <= 0) continue;
                var key = part[..separator];
                var value = part[(separator + 1)..];
                if (key.Equals("model", StringComparison.Ordinal)) item["model"] = value.Replace('_', ' ');
                if (key.Equals("product", StringComparison.Ordinal)) item["product"] = value;
                if (key.Equals("device", StringComparison.Ordinal)) item["brand"] = value;
            }
            devices.Add(item);
        }
        return devices;
    }

    private void AddDeviceDetails(string adb, Dictionary<string, object?> device)
    {
        var serial = device["serial"]?.ToString() ?? string.Empty;
        var properties = RunTool(adb, new[] { "-s", serial, "shell", "getprop" }, TimeSpan.FromSeconds(6));
        if (properties.ExitCode == 0)
        {
            device["manufacturer"] = Property(properties.Stdout, "ro.product.manufacturer");
            device["brand"] = Property(properties.Stdout, "ro.product.brand");
            device["model"] = Property(properties.Stdout, "ro.product.model").Replace('_', ' ');
            device["product"] = Property(properties.Stdout, "ro.product.name");
            device["android_version"] = Property(properties.Stdout, "ro.build.version.release");
            device["sdk"] = Property(properties.Stdout, "ro.build.version.sdk");
        }
        var size = RunTool(adb, new[] { "-s", serial, "shell", "wm", "size" }, TimeSpan.FromSeconds(5));
        var sizeMatch = System.Text.RegularExpressions.Regex.Match(size.Stdout, @"Physical size:\s*(.+)");
        if (sizeMatch.Success) device["resolution"] = sizeMatch.Groups[1].Value.Trim();
        var battery = RunTool(adb, new[] { "-s", serial, "shell", "dumpsys", "battery" }, TimeSpan.FromSeconds(5));
        var levelMatch = System.Text.RegularExpressions.Regex.Match(battery.Stdout, @"(?m)^\s*level:\s*(\d+)");
        if (levelMatch.Success) device["battery"] = levelMatch.Groups[1].Value + "%";
    }

    private static string Property(string output, string key)
    {
        var match = System.Text.RegularExpressions.Regex.Match(output ?? string.Empty, $@"\[{System.Text.RegularExpressions.Regex.Escape(key)}\]:\s*\[(.*?)\]");
        return match.Success ? match.Groups[1].Value.Trim() : string.Empty;
    }

    private Dictionary<string, object?>? CreateLogRecord(string path, string serial, string platform = "android")
    {
        try
        {
            if (DeviceLogFiles.Resolve(_deviceToolsDirectory, Path.GetFileName(path), platform, serial) is null)
                return null;
            var info = new FileInfo(path);
            bool active;
            lock (_gate) active = ActiveLogPaths().Contains(path, StringComparer.Ordinal);
            return new Dictionary<string, object?>
            {
                ["id"] = info.Name, ["kind"] = "log", ["platform"] = platform,
                ["device"] = serial,
                ["device_name"] = "", ["application"] = "all", ["path"] = path,
                ["session_path"] = path, ["started_at"] = info.CreationTime.ToString("yyyy-MM-dd HH:mm:ss"),
                ["ended_at"] = active ? string.Empty : info.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"),
                ["duration_seconds"] = Math.Max(0, (int)(info.LastWriteTime - info.CreationTime).TotalSeconds),
                ["size_bytes"] = info.Length, ["has_video"] = false, ["active"] = active,
            };
        }
        catch { return null; }
    }

    private string? ResolveRecordPath(string recordId)
    {
        var candidate = Path.GetFullPath(Path.Combine(_deviceToolsDirectory, Path.GetFileName(recordId)));
        return candidate.StartsWith(Path.GetFullPath(_deviceToolsDirectory) + Path.DirectorySeparatorChar, StringComparison.Ordinal)
            ? candidate : null;
    }

    private string FindTool(string tool)
    {
        var envName = tool switch
        {
            "adb" => "DESKFLOW_ADB_PATH",
            "scrcpy" => "DESKFLOW_SCRCPY_PATH",
            "ffmpeg" => "DESKFLOW_FFMPEG_PATH",
            "idevice_id" => "DESKFLOW_IDEVICE_ID_PATH",
            "ideviceinfo" => "DESKFLOW_IDEVICEINFO_PATH",
            "idevicesyslog" => "DESKFLOW_IDEVICESYSLOG_PATH",
            "idevicescreenshot" => "DESKFLOW_IDEVICESCREENSHOT_PATH",
            "idevicepair" => "DESKFLOW_IDEVICEPAIR_PATH",
            _ => string.Empty,
        };
        var configured = Environment.GetEnvironmentVariable(envName);
        if (tool == "adb")
        {
            lock (_gate)
            {
                if (_config.TryGetValue("adb_path", out var configuredValue) && configuredValue is string configuredPath && !string.IsNullOrWhiteSpace(configuredPath))
                    if (string.IsNullOrWhiteSpace(configured)) configured = configuredPath;
            }
        }
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(configured)) candidates.Add(configured);
        if (tool == "adb")
        {
            foreach (var variable in new[] { "ANDROID_HOME", "ANDROID_SDK_ROOT" })
            {
                var root = Environment.GetEnvironmentVariable(variable);
                if (!string.IsNullOrWhiteSpace(root)) candidates.Add(Path.Combine(root, "platform-tools", "adb"));
            }
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            candidates.Add(Path.Combine(home, "Library", "Android", "sdk", "platform-tools", "adb"));
            candidates.Add("/opt/homebrew/bin/adb");
            candidates.Add("/usr/local/bin/adb");
        }
        if (tool == "scrcpy")
        {
            candidates.Add("/opt/homebrew/bin/scrcpy");
            candidates.Add("/usr/local/bin/scrcpy");
        }
        if (tool is "ffmpeg" or "ffprobe")
        {
            candidates.Add(Path.Combine("/opt/homebrew/bin", tool));
            candidates.Add(Path.Combine("/usr/local/bin", tool));
        }
        if (tool is "idevice_id" or "ideviceinfo" or "idevicesyslog" or "idevicescreenshot" or "idevicepair")
        {
            candidates.Add(Path.Combine("/opt/homebrew/bin", tool));
            candidates.Add(Path.Combine("/usr/local/bin", tool));
        }
        foreach (var folder in (Environment.GetEnvironmentVariable("PATH") ?? string.Empty).Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            candidates.Add(Path.Combine(folder, tool));
        return candidates.Select(Path.GetFullPath).FirstOrDefault(File.Exists) ?? string.Empty;
    }

    private string RequireTool(string tool, string errorCode, string message)
    {
        var path = FindTool(tool);
        if (string.IsNullOrEmpty(path)) throw new WorkerException(errorCode, message);
        return path;
    }

    private void RequireIosDevice(string udid)
    {
        if (string.IsNullOrWhiteSpace(udid)) throw new WorkerException("INVALID_DEVICE", "iOS 设备 UDID 不能为空");
        var ideviceInfo = RequireTool("ideviceinfo", "IOS_DEVICE_TOOL_NOT_FOUND", "未找到 ideviceinfo，请安装 libimobiledevice");
        var result = RunTool(ideviceInfo, new[] { "-u", udid, "-k", "UniqueDeviceID" }, TimeSpan.FromSeconds(8));
        EnsureCommandSucceeded(result, "IOS_DEVICE_UNAVAILABLE", "iOS 设备不可用或已断开");
        if (!result.Stdout.Trim().Equals(udid, StringComparison.OrdinalIgnoreCase))
            throw new WorkerException("IOS_DEVICE_UNAVAILABLE", "iOS 设备未处于可用状态");
    }

    private static Dictionary<string, string> ParseKeyValues(string output)
    {
        var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var rawLine in output.Split('\n'))
        {
            var line = rawLine.TrimEnd('\r');
            var separator = line.IndexOf(':');
            if (separator <= 0) continue;
            var key = line[..separator].Trim();
            if (key.Length == 0) continue;
            values[key] = line[(separator + 1)..].Trim();
        }
        return values;
    }

    private ProcessResult RunTool(string executable, IEnumerable<string> args, TimeSpan timeout)
    {
        var arguments = args.ToArray();
        Log($"tool start name={Path.GetFileName(executable)} args={string.Join(' ', arguments)} timeout_ms={(int)timeout.TotalMilliseconds}");
        using var process = CreateProcess(executable, arguments, redirectOutput: true);
        try
        {
            if (!process.Start()) throw new WorkerException("PROCESS_START_FAILED", $"无法启动 {Path.GetFileName(executable)}");
            Log($"tool started name={Path.GetFileName(executable)} pid={process.Id}");
            var stdoutTask = process.StandardOutput.ReadToEndAsync();
            var stderrTask = process.StandardError.ReadToEndAsync();
            if (!process.WaitForExit((int)timeout.TotalMilliseconds))
            {
                Log($"tool timeout name={Path.GetFileName(executable)} pid={process.Id}");
                try { process.Kill(entireProcessTree: true); } catch { }
                try { process.WaitForExit(1000); } catch { }
                throw new WorkerException("PROCESS_TIMEOUT", $"{Path.GetFileName(executable)} 执行超时");
            }
            if (!Task.WaitAll(new[] { stdoutTask, stderrTask }, 1000))
            {
                Log($"tool output timeout name={Path.GetFileName(executable)} pid={process.Id}");
                try { process.Kill(entireProcessTree: true); } catch { }
                throw new WorkerException("PROCESS_OUTPUT_TIMEOUT", $"{Path.GetFileName(executable)} 输出读取超时");
            }
            Log($"tool exit name={Path.GetFileName(executable)} pid={process.Id} code={process.ExitCode}");
            return new ProcessResult(process.ExitCode, stdoutTask.Result, stderrTask.Result);
        }
        catch (WorkerException) { throw; }
        catch (Exception exception)
        {
            throw new WorkerException("PROCESS_FAILED", exception.Message);
        }
    }

    private static Process CreateProcess(string executable, IEnumerable<string> args, bool redirectOutput)
    {
        var info = new ProcessStartInfo
        {
            FileName = executable,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = redirectOutput,
            RedirectStandardError = redirectOutput,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        foreach (var arg in args) info.ArgumentList.Add(arg);
        return new Process { StartInfo = info };
    }

    private static void EnsureCommandSucceeded(ProcessResult result, string code, string message)
    {
        if (result.ExitCode != 0)
            throw new WorkerException(code, string.IsNullOrWhiteSpace(result.Stderr) ? message : result.Stderr.Trim());
    }

    private Dictionary<string, object?> LoadConfig()
    {
        var defaults = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["hotkey"] = "cmd+shift+space", ["ai_submission_hotkey"] = "",
            ["screenshot_hotkey"] = "cmd+shift+2", ["clipboard_hotkey"] = "cmd+shift+v",
            ["startup_enabled"] = false, ["clipboard_history_limit"] = 100,
            ["clipboard_history_width"] = 100, ["screenshot_history_height"] = 100,
            ["window_opacity"] = 0, ["theme"] = "dark", ["theme_accent"] = "#DE7622",
            ["screenshot_output_dir"] = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Pictures", "DeskFlow"),
            ["separate_screen_mode"] = false,
            ["default_start_tab"] = "device", ["scene_theme"] = "none", ["visual_mode"] = "normal",
            ["submission_echo"] = true,
            ["analysis_endpoint_mode"] = "auto",
            ["submission_recording_radius_seconds"] = 15,
            ["ai_prompt_templates"] = Array.Empty<object>(),
            ["ai_last_prompt_template_id"] = "",
            ["font_app_title_size"] = 14, ["font_app_title_bold"] = true,
            ["font_feature_title_size"] = 25, ["font_feature_title_bold"] = true,
            ["font_feature_body_size"] = 12, ["font_feature_body_bold"] = false,
            ["font_description_size"] = 10, ["font_description_bold"] = false,
            ["android_log_apps"] = Array.Empty<object>(),
        };
        try
        {
            if (File.Exists(_configPath))
            {
                var existing = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(File.ReadAllText(_configPath), JsonDefaults.Options);
                if (existing is not null)
                    foreach (var item in existing) defaults[item.Key] = JsonElementToObject(item.Value);
            }
        }
        catch (Exception exception) { Console.Error.WriteLine($"Config load failed: {exception.Message}"); }
        // Existing macOS installs may still contain the Windows defaults from the
        // shared configuration schema. Migrate only those untouched defaults so
        // user-customized shortcuts remain unchanged.
        var migrations = new Dictionary<string, (string Windows, string Mac)>(StringComparer.Ordinal)
        {
            ["hotkey"] = ("ctrl+shift+space", "cmd+shift+space"),
            ["screenshot_hotkey"] = ("ctrl+`", "cmd+shift+2"),
            ["clipboard_hotkey"] = ("ctrl+shift+v", "cmd+shift+v"),
        };
        foreach (var migration in migrations)
        {
            if (defaults.TryGetValue(migration.Key, out var value) &&
                string.Equals(value?.ToString(), migration.Value.Windows, StringComparison.OrdinalIgnoreCase))
                defaults[migration.Key] = migration.Value.Mac;
        }
        return defaults;
    }

    private void PersistConfig()
    {
        var temporaryPath = _configPath + ".tmp";
        File.WriteAllText(temporaryPath, JsonSerializer.Serialize(_config, JsonDefaults.Options), new UTF8Encoding(false));
        File.Move(temporaryPath, _configPath, overwrite: true);
    }

    private static object? JsonElementToObject(JsonElement element)
    {
        return element.ValueKind switch
        {
            JsonValueKind.Object => element.EnumerateObject().ToDictionary(item => item.Name, item => JsonElementToObject(item.Value)),
            JsonValueKind.Array => element.EnumerateArray().Select(JsonElementToObject).ToArray(),
            JsonValueKind.String => element.GetString(),
            JsonValueKind.Number when element.TryGetInt64(out var integer) => integer,
            JsonValueKind.Number => element.GetDouble(),
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => null,
        };
    }

    private static Dictionary<string, JsonElement> GetObjectArg(JsonElement args, int index)
    {
        if (args.ValueKind != JsonValueKind.Array || args.GetArrayLength() <= index || args[index].ValueKind != JsonValueKind.Object)
            return new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        return args[index].EnumerateObject().ToDictionary(item => item.Name, item => item.Value, StringComparer.Ordinal);
    }

    private static int GetInt(Dictionary<string, JsonElement> values, string key, int fallback = 0)
        => values.TryGetValue(key, out var value) && value.TryGetInt32(out var result) ? result : fallback;
    private static ulong GetULong(Dictionary<string, JsonElement> values, string key)
        => values.TryGetValue(key, out var value) && value.TryGetUInt64(out var result) ? result : 1;
    private static double GetDouble(Dictionary<string, JsonElement> values, string key, double fallback)
        => values.TryGetValue(key, out var value) && value.TryGetDouble(out var result) ? result : fallback;

    private static string GetStringArg(JsonElement args, int index)
    {
        if (args.ValueKind != JsonValueKind.Array || args.GetArrayLength() <= index) return string.Empty;
        return args[index].ValueKind == JsonValueKind.String ? args[index].GetString() ?? string.Empty : args[index].ToString();
    }

    private static JsonElement? GetOptionalJsonArg(JsonElement args, int index)
    {
        if (args.ValueKind != JsonValueKind.Array || args.GetArrayLength() <= index || args[index].ValueKind == JsonValueKind.Null)
            return null;
        return args[index].Clone();
    }

    private static bool GetBoolArg(JsonElement args, int index)
    {
        if (args.ValueKind != JsonValueKind.Array || args.GetArrayLength() <= index) return false;
        return args[index].ValueKind == JsonValueKind.True ||
            (args[index].ValueKind == JsonValueKind.String && bool.TryParse(args[index].GetString(), out var value) && value);
    }

    private static string[] GetStringArrayArg(JsonElement args, int index)
    {
        if (args.ValueKind != JsonValueKind.Array || args.GetArrayLength() <= index || args[index].ValueKind != JsonValueKind.Array)
            return Array.Empty<string>();
        return args[index].EnumerateArray().Where(value => value.ValueKind == JsonValueKind.String).Select(value => value.GetString() ?? string.Empty).ToArray();
    }

    private static bool IsPackageName(string value) => System.Text.RegularExpressions.Regex.IsMatch(value, @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$");
    private static string SanitizeFilePart(string value) => string.IsNullOrWhiteSpace(value) ? "device" : string.Concat(value.Select(character => char.IsLetterOrDigit(character) || character is '.' or '-' or '_' ? character : '_'));
    private void ThrowIfDisposed() { if (Volatile.Read(ref _disposed) != 0) throw new WorkerException("WORKER_STOPPED", "Worker 已停止"); }

    public void Dispose()
    {
        try { StopRecording(); } catch { }
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _phoneMonitor.StateChanged -= WakeDeviceStateObserver;
        _deviceDiscoveryCancellation.Cancel();
        try { _deviceStateTask?.Wait(TimeSpan.FromSeconds(3)); } catch { }
        try { _deviceDiscoveryTask?.Wait(TimeSpan.FromSeconds(7)); } catch { }
        try { _iosLogDiscoveryTask?.Wait(TimeSpan.FromSeconds(5)); } catch { }
        lock (_gate)
        {
            foreach (var capture in _connectedLogs.Values)
            {
                try { StopConnectedLog(capture); }
                catch (Exception failure) { Log($"Background log shutdown failed: {failure}"); }
            }
            _connectedLogs.Clear();
        }
        _deviceDiscoveryCancellation.Dispose();
        try { _phoneMonitor.Dispose(); } catch { }
        if (_submissionMedia.IsValueCreated) _submissionMedia.Value.Dispose();
        try { if (_logProcess is { HasExited: false }) _logProcess.Kill(entireProcessTree: true); } catch { }
        try { if (_iosLogProcess is { HasExited: false }) _iosLogProcess.Kill(entireProcessTree: true); } catch { }
        foreach (var mirror in _mirrors.Values.ToArray()) try { mirror.Session.Shutdown(); } catch { }
        _mirrors.Clear();
        try { StopIosScreenMirror(_iosMirrorSerial); } catch { }
        try { StopExternalScrcpy(); } catch { }
        try { _logFile?.Dispose(); } catch { }
        try { _iosLogFile?.Dispose(); } catch { }
        try { _logProcess?.Dispose(); } catch { }
        try { _iosLogProcess?.Dispose(); } catch { }
        try { PhoneScreenshotCache.Current.Collect(); } catch (Exception ex) { Log("Screenshot cache cleanup: " + ex.Message); }
        SubmissionTaskStore.Current?.Dispose();
    }
}

internal readonly record struct ProcessResult(int ExitCode, string Stdout, string Stderr);

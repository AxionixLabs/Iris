using System.Diagnostics;

namespace DeskFlow.Worker;

internal sealed partial class DeskFlowService
{
    private Process? _recordingProcess;
    private string _recordingSerial = "";
    private string _recordingPath = "";
    private DateTimeOffset _recordingStarted;
    private Task<string>? _recordingErrors;
    private Task<string>? _recordingOutput;

    private Dictionary<string, object?> RecordingState() => new()
    {
        ["active"] = _recordingProcess is not null,
        ["running"] = _recordingProcess is { HasExited: false },
        ["awaiting_save"] = _recordingProcess is { HasExited: true },
        ["device"] = _recordingSerial,
        ["path"] = _recordingPath,
        ["started_at"] = _recordingProcess is null ? "" : _recordingStarted.ToLocalTime().ToString("HH:mm:ss"),
        ["message"] = _recordingProcess is { HasExited: true } ? "录屏进程已结束，请点击停止以检查文件" : "",
    };

    private Dictionary<string, object?> StartRecording(string serial)
    {
        lock (_gate)
        {
            if (_recordingProcess is { HasExited: false })
                throw new WorkerException("RECORDING_ACTIVE", "已有录屏正在运行，请先停止并保存");
            if (_recordingProcess is not null) StopRecording();
            var adb = RequireAdb();
            RequireDevice(adb, serial);
            var scrcpy = PrepareScrcpyTool();
            if (string.IsNullOrEmpty(scrcpy)) throw new WorkerException("SCRCPY_NOT_FOUND", "未找到 scrcpy，请先安装后重试");
            Directory.CreateDirectory(_deviceToolsDirectory);
            var path = Path.Combine(_deviceToolsDirectory, $"recording-{DateTime.Now:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}.mp4");
            // A distinct scrcpy session records video without opening another playback window.
            var process = CreateProcess(scrcpy, new[] { "--serial", serial, "--no-window", "--no-audio", "--no-control", "--record", path }, true);
            process.StartInfo.Environment["ADB"] = adb;
            process.StartInfo.Environment["SDL_VIDEODRIVER"] = "dummy";
            if (!process.Start()) throw new WorkerException("RECORDING_START_FAILED", "无法启动录屏");
            _recordingProcess = process;
            _recordingSerial = serial;
            _recordingPath = path;
            _recordingStarted = DateTimeOffset.Now;
            _recordingErrors = process.StandardError.ReadToEndAsync();
            _recordingOutput = process.StandardOutput.ReadToEndAsync();
            // Require actual recorder output, not merely a successfully spawned process.
            var deadline = Stopwatch.StartNew();
            while (!process.HasExited && deadline.Elapsed < TimeSpan.FromSeconds(8))
            {
                if (File.Exists(path) && new FileInfo(path).Length > 0)
                    return new() { ["ok"] = true, ["path"] = path, ["message"] = "已开始录制 Android 屏幕（不含音频）" };
                Thread.Sleep(100);
            }
            var details = process.HasExited ? _recordingErrors.GetAwaiter().GetResult().Trim() : "等待设备视频超时";
            try { StopRecording(); } catch { }
            throw new WorkerException("RECORDING_START_FAILED", "录屏启动失败：" + details);
        }
    }

    private Dictionary<string, object?> StopRecording()
    {
        lock (_gate)
        {
            var process = _recordingProcess;
            if (process is null) return new() { ["ok"] = false, ["message"] = "当前没有待保存的录屏" };
            try
            {
                if (!process.HasExited)
                {
                    // In no-window mode scrcpy handles SIGINT and flushes the MP4 trailer.
                    // A forced kill is never reported as a saved video.
                    using var signal = Process.Start(new ProcessStartInfo("/bin/kill") { UseShellExecute = false, ArgumentList = { "-INT", process.Id.ToString() } });
                    signal?.WaitForExit(1000);
                    if (!process.WaitForExit(5000))
                    {
                        process.Kill(entireProcessTree: true);
                        process.WaitForExit(1000);
                        throw new WorkerException("RECORDING_STOP_FAILED", "录屏进程未正常结束，文件可能不完整：" + _recordingPath);
                    }
                }
                var error = _recordingErrors?.GetAwaiter().GetResult().Trim() ?? "";
                _recordingOutput?.GetAwaiter().GetResult();
                if (process.ExitCode != 0 || !File.Exists(_recordingPath) || new FileInfo(_recordingPath).Length < 32)
                    throw new WorkerException("RECORDING_FAILED", "录屏未正常保存：" + error);
                return new() { ["ok"] = true, ["path"] = _recordingPath, ["message"] = "录屏已保存（不含音频）" };
            }
            finally
            {
                process.Dispose();
                _recordingProcess = null;
                _recordingErrors = null;
                _recordingOutput = null;
                _recordingSerial = "";
            }
        }
    }
}

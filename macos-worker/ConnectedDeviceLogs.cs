using System.Diagnostics;
using DeskFlow.Native;

namespace DeskFlow.Worker;

internal sealed partial class DeskFlowService
{
    private sealed record ConnectedLog(string Path, Process Process, RollingDeviceLog.Sink Sink, Task Copy);
    private readonly Dictionary<(string Platform, string Serial), ConnectedLog> _connectedLogs = new();
    private Task? _iosLogDiscoveryTask;

    private void ReconcileConnectedLogs(string platform, string executable, IEnumerable<string> serials)
    {
        var connected = serials.ToHashSet(StringComparer.Ordinal);
        lock (_gate)
        {
            foreach (var (key, capture) in _connectedLogs.ToArray())
            {
                if (key.Platform != platform || connected.Contains(key.Serial) && !capture.Process.HasExited && !capture.Copy.IsCompleted) continue;
                try { StopConnectedLog(capture); }
                catch (Exception failure)
                {
                    Log($"Background {platform} log stop failed device={key.Serial}: {failure}");
                    continue;
                }
                _connectedLogs.Remove(key);
            }
            foreach (var serial in connected)
            {
                var key = (platform, serial);
                if (_connectedLogs.ContainsKey(key)) continue;
                try { _connectedLogs.Add(key, StartConnectedLog(platform, executable, serial)); }
                catch (Exception failure) { Log($"Background {platform} log start failed device={serial}: {failure}"); }
            }
        }
    }

    private ConnectedLog StartConnectedLog(string platform, string executable, string serial)
    {
        var path = Path.Combine(_deviceToolsDirectory,
            $"{platform}_log_{SanitizeFilePart(serial)}_{DateTime.Now:yyyyMMdd_HHmmss_fff}_{Guid.NewGuid():N}.txt");
        var args = platform == "ios" ? new[] { "-u", serial, "--no-colors", "-x" }
            : new[] { "-s", serial, "logcat", "-v", "threadtime", "-T", "1" };
        var process = CreateProcess(executable, args, redirectOutput: true);
        RollingDeviceLog.Sink? sink = null;
        try
        {
            sink = new RollingDeviceLog.Sink(new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read));
            DeviceLogFiles.RegisterOwner(path, serial);
            if (!process.Start()) throw new IOException("Log collector process failed to start");
            ObserveLogProcess(process, platform, serial);
            return new ConnectedLog(path, process, sink, CopyOutputAsync(process, sink));
        }
        catch
        {
            try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            process.Dispose();
            sink?.Dispose();
            File.Delete(path);
            File.Delete(path + ".device");
            throw;
        }
    }

    private void ObserveLogProcess(Process process, string platform, string serial)
    {
        var executable = Path.GetFileName(process.StartInfo.FileName);
        process.ErrorDataReceived += (_, entry) =>
        {
            if (!string.IsNullOrWhiteSpace(entry.Data)) NativeLog.Write($"{executable} stderr device={serial}: {entry.Data}");
        };
        process.Exited += (_, _) =>
        {
            try { NativeLog.Write($"{platform} log collector exited device={serial} code={process.ExitCode}"); }
            catch (InvalidOperationException) { }
            WakeDeviceStateObserver();
        };
        process.EnableRaisingEvents = true;
        process.BeginErrorReadLine();
    }

    private static void StopConnectedLog(ConnectedLog capture)
    {
        try { if (!capture.Process.HasExited) capture.Process.Kill(entireProcessTree: true); }
        catch (InvalidOperationException) { }
        capture.Process.Dispose();
        capture.Sink.Dispose();
    }

    private async Task ObserveIosLogConnectionsAsync(CancellationToken token)
    {
        string? lastFailure = null;
        while (!token.IsCancellationRequested)
        {
            if (_deviceObservationEnabled)
            {
                try
                {
                    var discovery = FindTool("idevice_id");
                    var syslog = FindTool("idevicesyslog");
                    if (discovery.Length > 0 && syslog.Length > 0)
                    {
                        var devices = RunTool(discovery, new[] { "-l" }, TimeSpan.FromSeconds(4));
                        EnsureCommandSucceeded(devices, "IOS_LOG_DISCOVERY_FAILED", "无法检测 iOS 日志设备");
                        ReconcileConnectedLogs("ios", syslog, devices.Stdout.Split('\n',
                            StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
                        lastFailure = null;
                    }
                }
                catch (Exception failure)
                {
                    if (lastFailure != failure.Message) Log($"iOS log discovery retry: {failure}");
                    lastFailure = failure.Message;
                }
            }
            try { await Task.Delay(TimeSpan.FromSeconds(_deviceObservationVisible ? 2 : 8), token); }
            catch (OperationCanceledException) { break; }
        }
    }

    // Call under the Worker gate so rotation and deletion see the same writer paths.
    private IEnumerable<string> ActiveLogPaths() =>
        new[] { _logPath, _iosLogPath }.Concat(_stoppingLogPaths).Concat(_connectedLogs.Values.Select(capture => capture.Path));
}

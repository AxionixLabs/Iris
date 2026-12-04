using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using DeskFlow.Native;

namespace DeskFlow.Worker;

internal sealed partial class DeskFlowService
{
    private string CanvasLogDirectory => Path.Combine(_dataDirectory, "CanvasLogAttachments");

    private object CaptureCanvasAndroid(string serial)
    {
        if (serial.Length is < 1 or > 128 || serial.Any(char.IsControl))
            throw new WorkerException("INVALID_CANVAS_DEVICE", "Android 设备标识无效");
        var adb = RequireAdb();
        // Encode on the device so the existing timed text runner keeps PNG bytes intact.
        var result = RunTool(adb, new[] { "-s", serial, "exec-out", "screencap -p | base64" }, TimeSpan.FromSeconds(5));
        EnsureCommandSucceeded(result, "ANDROID_SCREENSHOT_FAILED", "Android 原始截图失败");
        var png = string.Concat(result.Stdout.Where(character => !char.IsWhiteSpace(character)));
        if (!png.StartsWith("iVBORw0KGgo", StringComparison.Ordinal))
            throw new WorkerException("ANDROID_SCREENSHOT_INVALID", string.IsNullOrWhiteSpace(result.Stderr)
                ? "ADB 未返回有效的 PNG 截图" : result.Stderr.Trim());
        return new { ok = true, serial, data = "data:image/png;base64," + png,
            timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
    }

    private object StageCanvasLogs(JsonElement devices)
    {
        if (devices.ValueKind != JsonValueKind.Array || devices.GetArrayLength() is < 1 or > 2)
            throw new WorkerException("INVALID_CANVAS_GROUP", "请选择一到两台设备");
        var items = new List<Dictionary<string, object?>>();
        foreach (var device in devices.EnumerateArray())
        {
            var serial = device.GetProperty("serial").GetString() ?? "";
            var platform = device.GetProperty("platform").GetString() ?? "";
            var stamp = DateTimeOffset.FromUnixTimeMilliseconds(device.GetProperty("timestamp").GetInt64());
            if (serial.Length is < 1 or > 128 || platform is not ("android" or "ios") || serial.Any(char.IsControl))
                throw new WorkerException("INVALID_CANVAS_DEVICE", "画布设备标识无效");
            var content = GetCanvasLog(serial, platform);
            if (content.Length == 0)
            {
                items.Add(new() { ["available"] = false });
                continue;
            }
            Directory.CreateDirectory(CanvasLogDirectory);
            if (!DeviceLogFiles.IsPlainPath(CanvasLogDirectory))
                throw new WorkerException("INVALID_CANVAS_LOG_DIRECTORY", "画布日志附件目录无效");
            var name = $"{platform}-{items.Count + 1}-{Guid.NewGuid():N}.txt";
            var path = Path.Combine(CanvasLogDirectory, name);
            using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                file.Write(Encoding.UTF8.GetBytes($"Platform: {platform}\nDevice: {serial}\nFrame received: {stamp.ToString("O", CultureInfo.InvariantCulture)}\n\n"));
                file.Write(Encoding.UTF8.GetBytes(PhoneMonitorService.RedactSensitiveValues(Encoding.UTF8.GetString(content))));
            }
            items.Add(new() { ["available"] = true, ["path"] = path, ["name"] = name });
        }
        var paths = items.Where(item => item.ContainsKey("path")).Select(item => (string)item["path"]!).ToArray();
        try { if (paths.Length > 0) SubmissionTaskStore.Current.RegisterEvidence(paths); }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException)
        {
            Log($"Cannot register new Canvas log attachments: {failure}");
            throw new WorkerException("SUBMISSION_JOURNAL_UNAVAILABLE", "无法保存提单附件索引，请正常退出 DeskFlow 后重新打开新版");
        }
        return new Dictionary<string, object?> { ["ok"] = true, ["items"] = items };
    }

    private byte[] GetCanvasLog(string serial, string platform)
    {
        const int maximum = 256 * 1024;
        lock (_gate)
        {
            var active = platform == "ios" && _iosLogUdid == serial ? _iosLogPath
                : platform == "android" && _logSerial == serial ? _logPath : "";
            if (active.Length > 0 && DeviceLogFiles.IsPlainPath(active)) return PhoneMonitorService.ReadTail(active, maximum);
        }
        if (platform == "android")
        {
            var captured = _phoneMonitor.ReadCanvasLogTail(serial, maximum);
            if (captured.Length > 0) return captured;
        }
        var path = Directory.EnumerateFiles(_deviceToolsDirectory, platform + "_log_*.txt")
            .Where(path => DeviceLogFiles.IsPlainPath(path) && DeviceLogFiles.IsOwned(path, platform, serial))
            .OrderByDescending(File.GetLastWriteTimeUtc)
            .FirstOrDefault();
        return path == null ? Array.Empty<byte>() : PhoneMonitorService.ReadTail(path, maximum);
    }

    private IEnumerable<KeyValuePair<string, string>> ResolveCanvasLogs(JsonElement args)
    {
        if (args.GetArrayLength() <= 5 || args[5].ValueKind == JsonValueKind.Null)
            return Array.Empty<KeyValuePair<string, string>>();
        if (args[5].ValueKind != JsonValueKind.Array || args[5].EnumerateArray().Any(item => item.ValueKind != JsonValueKind.String))
            throw new WorkerException("INVALID_CANVAS_LOGS", "双端日志附件格式无效");
        var paths = GetStringArrayArg(args, 5);
        if (paths.Length > 2 || paths.Distinct(StringComparer.Ordinal).Count() != paths.Length)
            throw new WorkerException("INVALID_CANVAS_LOGS", "双端日志附件数量无效");
        return paths.Select(path =>
        {
            var full = Path.GetFullPath(path);
            var name = Path.GetFileName(full);
            if (Path.GetDirectoryName(full) != CanvasLogDirectory || !Regex.IsMatch(name, @"^(android|ios)-[12]-[a-f0-9]{32}\.txt$") ||
                !DeviceLogFiles.IsPlainPath(full) || new FileInfo(full).Length > 257 * 1024)
                throw new WorkerException("INVALID_CANVAS_LOG", "双端日志快照不存在或无效，请重新准备提单附件");
            return new KeyValuePair<string, string>(full, name);
        }).ToArray();
    }

    private object DiscardCanvasDraft(string[] paths)
    {
        var candidates = paths.Take(6).Where(path => !string.IsNullOrWhiteSpace(path))
            .Select(Path.GetFullPath).Where(path => DeviceLogFiles.IsPlainPath(path) &&
                (Path.GetDirectoryName(path) == CanvasLogDirectory || Path.GetDirectoryName(path) == SubmissionImageDirectory))
            .ToArray();
        SubmissionTaskStore.Current.ReleaseEvidence(candidates);
        return new { ok = true };
    }
}

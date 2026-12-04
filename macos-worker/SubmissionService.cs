using System.Text.Json;
using DeskFlow.Native;

namespace DeskFlow.Worker;

internal sealed partial class DeskFlowService
{
    private readonly PhoneMonitorService _phoneMonitor;
    private readonly ZentaoConfigService _zentao;
    private readonly object _iosSubmissionGate = new();
    private readonly Lazy<SubmissionMediaServer> _submissionMedia = new(() => new SubmissionMediaServer());
    private static readonly HashSet<string> SubmissionMethods = new(StringComparer.Ordinal)
    {
        "import_submission_images", "get_zentao_config", "save_zentao_config", "validate_zentao_config", "check_zentao_session", "reconnect_zentao_session",
        "discard_android_monitor", "confirm_android_monitor_bug", "keep_android_monitor", "prepare_android_log_record_analysis",
        "submit_android_monitor_ai_analysis", "submit_android_log_record_ai_analysis", "submit_screenshot_ai_analysis",
        "submit_ios_log_ai_analysis",
        "get_android_monitor_analysis", "confirm_android_monitor_analysis", "stage_submission_image", "get_submission_image_data",
        "stage_canvas_logs", "discard_canvas_draft", "capture_canvas_android",
    };
    private object SubmissionRpc(string method, JsonElement args)
    {
        string S(int index) => GetStringArg(args, index);
        int I(int index) => args.GetArrayLength() > index && args[index].TryGetInt32(out var value) ? value : 0;
        double D(int index) => args.GetArrayLength() > index && args[index].TryGetDouble(out var value) ? value : 0;
        bool IncludeFrame(int index) => args.GetArrayLength() <= index || args[index].ValueKind != JsonValueKind.False;
        string? Optional(int index) => args.GetArrayLength() > index && args[index].ValueKind == JsonValueKind.String ? args[index].GetString() : null;
        IEnumerable<Dictionary<string, object>> Images(int index) => args.GetArrayLength() > index && args[index].ValueKind == JsonValueKind.Array
            ? args[index].EnumerateArray().Where(e => e.ValueKind == JsonValueKind.Object).Select(e => (Dictionary<string, object>)JavaScriptSerializer.Convert(e)!).ToArray()
            : Array.Empty<Dictionary<string, object>>();
        string submissionToken = "";
        bool needsSubmitter = method is "submit_android_monitor_ai_analysis" or
            "submit_android_log_record_ai_analysis" or "submit_ios_log_ai_analysis" or
            "submit_screenshot_ai_analysis" ||
            (method == "confirm_android_monitor_analysis" && S(1).Trim().Equals("create_bug", StringComparison.OrdinalIgnoreCase));
        if (needsSubmitter)
        {
            var identity = _zentao.GetSubmissionAccessToken(out submissionToken);
            if (!JsonUtil.BoolValue(identity["ok"], false)) return identity;
        }
        bool echo;
        lock (_gate) echo = !_config.TryGetValue("submission_echo", out var value) || value is not false;
        if ((method is "prepare_android_log_record_analysis" or "submit_android_log_record_ai_analysis") &&
            Path.GetFileName(S(1)) == S(1))
        {
            lock (_gate)
                if (ActiveLogPaths().Any(path => Path.GetFileName(path) == S(1)))
                    return new Dictionary<string, object> { ["ok"] = false, ["message"] = "此日志仍在采集，请选择已归档的记录" };
        }
        return method switch
        {
            "get_zentao_config" => _zentao.Get(),
            "save_zentao_config" => _zentao.Save(S(0), S(1), S(2)),
            "validate_zentao_config" => _zentao.Validate(S(0), S(1), S(2)),
            "check_zentao_session" => _zentao.CheckSession(),
            "reconnect_zentao_session" => _zentao.ReconnectSession(),
            "discard_android_monitor" => _phoneMonitor.Discard(S(0)),
            "confirm_android_monitor_bug" => _phoneMonitor.ConfirmBug(S(0)),
            "keep_android_monitor" => _phoneMonitor.Keep(S(0)),
            "prepare_android_log_record_analysis" => _phoneMonitor.PrepareLogRecordAnalysis(S(0), S(1), _logPath),
            "submit_android_monitor_ai_analysis" => _phoneMonitor.SubmitAiAnalysis(S(0), D(1), I(2), S(3), S(4), S(5), S(6), Images(7), S(8), submissionToken, echo, IncludeFrame(9)),
            "submit_android_log_record_ai_analysis" => _phoneMonitor.SubmitLogRecordAiAnalysis(S(0), S(1), _logPath, D(2), I(3), S(4), S(5), S(6), S(7), Images(8), S(9), submissionToken, echo, IncludeFrame(10)),
            "submit_ios_log_ai_analysis" => SubmitIosLogWithCleanup(S(0), S(1), () =>
                _phoneMonitor.SubmitIosLogAiAnalysis(S(0), S(1), D(2), S(3), S(4), S(5), S(6), Images(7), S(8),
                    submissionToken, echo, Optional(9) ?? "", IncludeFrame(10))),
            "submit_screenshot_ai_analysis" => _phoneMonitor.SubmitScreenshotAiAnalysis(ResolveSubmissionImage(S(0)), S(1), S(2), S(3), Images(4), submissionToken, echo, ResolveCanvasLogs(args)),
            "stage_canvas_logs" => StageCanvasLogs(args[0]),
            "capture_canvas_android" => CaptureCanvasAndroid(S(0)),
            "discard_canvas_draft" => DiscardCanvasDraft(GetStringArrayArg(args, 0)),
            "get_android_monitor_analysis" => _phoneMonitor.GetAnalysisStatus(S(0), S(1)),
            "confirm_android_monitor_analysis" => _phoneMonitor.ConfirmAnalysis(S(0), S(1), S(2), I(3), S(4), submissionToken, S(5), args.GetArrayLength() > 6 && args[6].ValueKind == JsonValueKind.Array ? GetStringArrayArg(args, 6) : null, Optional(7), Optional(8)),
            "stage_submission_image" => StageSubmissionImage(S(0), S(1)),
            "import_submission_images" => ImportSubmissionImages(GetStringArrayArg(args, 0)),
            "get_submission_image_data" => SubmissionImageData(S(0)),
            _ => throw new WorkerException("METHOD_NOT_FOUND", "未知提单操作"),
        };
    }

    private Dictionary<string, object> SubmitIosLogWithCleanup(string udid, string path, Func<Dictionary<string, object>> submit)
    {
        lock (_iosSubmissionGate)
        {
            string source = Path.GetFullPath(path);
            if (DeviceLogFiles.Resolve(_deviceToolsDirectory, Path.GetFileName(source), "ios", udid) != source)
                throw new WorkerException("INVALID_IOS_LOG", "找不到当前 iPhone 的日志记录");
            lock (_gate)
                if (ActiveLogPaths().Contains(source, StringComparer.Ordinal))
                    throw new WorkerException("IOS_LOG_ALREADY_ACTIVE", "请先停止本次 iOS 日志采集后再提单");
            SubmissionTaskStore.Current.RegisterEvidence(new[] { source });
            // Analysis acceptance is not confirmation of a Zentao ticket or its attachments.
            return submit();
        }
    }

    private string AnalysisEndpoint()
    {
        lock (_gate) return _config.TryGetValue("analysis_endpoint_mode", out var mode) && mode?.ToString() == "local"
            ? PhoneMonitorService.LocalSubmissionEndpoint : PhoneMonitorService.OnlineSubmissionEndpoint;
    }
    private string SubmissionImageDirectory => Path.Combine(_dataDirectory, "submission_images");
    private string ResolveSubmissionImage(string path)
    {
        var full = Path.GetFullPath(path);
        if ((!full.StartsWith(SubmissionImageDirectory + Path.DirectorySeparatorChar, StringComparison.Ordinal) && !PhoneScreenshotCache.Current.Owns(full)) || !File.Exists(full) || new FileInfo(full).LinkTarget is not null)
            throw new WorkerException("INVALID_IMAGE", "提单图片不存在，请重新添加");
        return full;
    }
    private Dictionary<string, object?> StageSubmissionImage(string data, string name)
    {
        const int max = 10 * 1024 * 1024;
        var comma = data.IndexOf(',');
        if (comma < 0 || comma > 40 || data.Length > max * 4 / 3 + 100) throw new WorkerException("INVALID_IMAGE", "图片格式无效或超过 10 MiB");
        var prefix = data[..comma];
        var extension = prefix switch { "data:image/png;base64" => ".png", "data:image/jpeg;base64" => ".jpg", _ => throw new WorkerException("INVALID_IMAGE", "只支持 PNG/JPEG 图片") };
        byte[] bytes;
        try { bytes = Convert.FromBase64String(data[(comma + 1)..]); }
        catch (FormatException) { throw new WorkerException("INVALID_IMAGE", "图片编码无效"); }
        if (bytes.Length > max) throw new WorkerException("INVALID_IMAGE", "图片超过 10 MiB");
        Directory.CreateDirectory(SubmissionImageDirectory);
        var path = Path.Combine(SubmissionImageDirectory, Guid.NewGuid().ToString("N") + extension);
        File.WriteAllBytes(path, bytes);
        try { MacMedia.ValidateImage(path); }
        catch (IOException ex) { File.Delete(path); throw new WorkerException("INVALID_IMAGE", ex.Message); }
        return new Dictionary<string, object?> { ["ok"] = true, ["item"] = new Dictionary<string, object?> {
            ["path"] = path, ["name"] = Path.GetFileName(name), ["size"] = bytes.Length, ["preview_data"] = _submissionMedia.Value.Register(path)
        } };
    }
    private object ImportSubmissionImages(string[] paths)
    {
        var items = new List<object>();
        foreach (var path in paths.Take(5))
        {
            var info = new FileInfo(path);
            if (!info.Exists || info.Length > 10 * 1024 * 1024) throw new WorkerException("INVALID_IMAGE", "图片不存在或超过 10 MiB");
            var mime = info.Extension.ToLowerInvariant() switch { ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", _ => throw new WorkerException("INVALID_IMAGE", "只支持 PNG/JPEG 图片") };
            var staged = StageSubmissionImage($"data:{mime};base64," + Convert.ToBase64String(File.ReadAllBytes(path)), info.Name);
            items.Add(staged["item"]!);
        }
        return new Dictionary<string, object?> { ["ok"] = true, ["items"] = items };
    }
    private object SubmissionImageData(string path)
    {
        path = ResolveSubmissionImage(path);
        var mime = Path.GetExtension(path) == ".png" ? "image/png" : "image/jpeg";
        return new Dictionary<string, object?> { ["ok"] = true, ["data"] = $"data:{mime};base64," + Convert.ToBase64String(File.ReadAllBytes(path)) };
    }
}

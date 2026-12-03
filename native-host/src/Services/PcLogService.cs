using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace DeskFlow.Native
{
    /// <summary>
    /// PC 桌面软件日志扫描、时间窗口定位、敏感信息脱敏快照生成及 AI 分析提单服务。
    /// </summary>
    internal sealed class PcLogService
    {
        private const string NccId = "neewer-control-center";
        private const string NccName = "NEEWER Control Center";
        private const string TeleprompterId = "neewer-teleprompter";
        private const string TeleprompterName = "NEEWER Teleprompter";
        private const string TeleprompterLogName = "neewer_error_log.txt";
        private static readonly Regex LogName = new Regex(@"^log(?<date>\d{8})\.txt$",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex RecordStart = new Regex(@"^(?<stamp>\d{4}/\d{2}/\d{2} \d{2}:\d{2}:\d{2}\.\d{3})",
            RegexOptions.CultureInvariant);
        private static readonly Regex TeleprompterRecordStart = new Regex(@"^\[(?<stamp>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\]",
            RegexOptions.CultureInvariant);
        private static readonly Regex LogLevel = new Regex(@"\b(Debug|Info|Warn|Warning|Error|Critical|Fatal)\b",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex SensitiveValue = new Regex(
            @"\b(?:token|password|passwd|secret|api[_-]?key|authorization|cookie|session[_-]?id|serial(?:number)?|device[_-]?id)\b\s*[:=]\s*(?:Bearer\s+)?(?:""[^""]*""|'[^']*'|[^\s&,;]+)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex Email = new Regex(@"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex MacAddress = new Regex(@"\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex IpAddress = new Regex(@"\b(?:\d{1,3}\.){3}\d{1,3}\b",
            RegexOptions.CultureInvariant);
        private static readonly Regex PhoneNumber = new Regex(@"(?<!\d)1[3-9]\d{9}(?!\d)",
            RegexOptions.CultureInvariant);
        private static readonly Regex UserPath = new Regex(@"\b([A-Z]:\\Users\\)[^\\\s]+",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex LongHex = new Regex(@"(?<![0-9A-F])[0-9A-F]{128,}(?![0-9A-F])",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private const int MaxPreviewRecords = 50000;
        private const int MaxDisplayRecords = 300;
        private const int MaxRecordCharacters = 16384;
        private const int MaxPreviewCharacters = 12000000;
        private const long MaxScanBytes = 512L * 1024 * 1024;
        private readonly IInstalledAppLocator locator;
        private readonly string snapshotDirectory;
        private readonly string imageDirectory;

        internal PcLogService(IInstalledAppLocator appLocator, string cacheDirectory, string stagedImageDirectory)
        {
            if (appLocator == null) throw new ArgumentNullException("appLocator");
            if (String.IsNullOrWhiteSpace(cacheDirectory)) throw new ArgumentException("Snapshot directory is required", "cacheDirectory");
            if (String.IsNullOrWhiteSpace(stagedImageDirectory)) throw new ArgumentException("Image directory is required", "stagedImageDirectory");
            locator = appLocator;
            snapshotDirectory = Path.GetFullPath(cacheDirectory);
            imageDirectory = Path.GetFullPath(stagedImageDirectory);
        }

        /// <summary>检查目标桌面软件安装状态及日志目录安全性（拒绝符号链接/重解析点）。</summary>
        internal Dictionary<string, object> GetAppStatus(string appId)
        {
            string appName;
            InstalledAppLocation installed;
            if (String.Equals(appId, NccId, StringComparison.Ordinal))
            {
                appName = NccName;
                installed = locator.Locate("Neewer", NccName);
            }
            else if (String.Equals(appId, TeleprompterId, StringComparison.Ordinal))
            {
                appName = TeleprompterName;
                installed = locator.Locate("NeewerTeleprompter", TeleprompterName);
            }
            else return Status(false, "unavailable", "", "", "不支持的软件", "");
            if (installed.State != "found")
                return Status(false, installed.State, "", "", installed.Message, appName);
            string logDirectory = Path.GetFullPath(Path.Combine(installed.Directory, "log"));
            if (!Directory.Exists(logDirectory))
                return Status(false, "log_missing", installed.Directory, logDirectory, "未找到日志目录", appName);
            try
            {
                if ((new DirectoryInfo(logDirectory).Attributes & FileAttributes.ReparsePoint) != 0)
                    return Status(false, "unavailable", installed.Directory, logDirectory, "日志目录不受支持", appName);
                return Status(true, "found", installed.Directory, logDirectory, "日志目录可用", appName);
            }
            catch (UnauthorizedAccessException)
            {
                return Status(false, "unavailable", installed.Directory, logDirectory, "无法访问日志目录", appName);
            }
            catch (IOException)
            {
                return Status(false, "unavailable", installed.Directory, logDirectory, "无法读取日志目录", appName);
            }
        }

        /// <summary>枚举目标软件日志目录下的日志文件列表（最多保留最近 365 份）。</summary>
        internal Dictionary<string, object> GetLogFiles(string appId)
        {
            Dictionary<string, object> status = GetAppStatus(appId);
            if (!(bool)status["ok"])
                return Files(false, new object[0], (string)status["message"]);
            string directory = (string)status["log_dir"];
            bool teleprompter = String.Equals(appId, TeleprompterId, StringComparison.Ordinal);
            try
            {
                var files = new List<LogFile>();
                foreach (string path in Directory.EnumerateFiles(directory, "*.txt", SearchOption.TopDirectoryOnly))
                {
                    string name = Path.GetFileName(path);
                    if (teleprompter && !String.Equals(name, TeleprompterLogName, StringComparison.OrdinalIgnoreCase)) continue;
                    Match match = LogName.Match(name);
                    DateTime date = DateTime.MinValue;
                    if (!teleprompter && (!match.Success || !DateTime.TryParseExact(match.Groups["date"].Value, "yyyyMMdd",
                        CultureInfo.InvariantCulture, DateTimeStyles.None, out date))) continue;
                    try
                    {
                        FileInfo file = new FileInfo(path);
                        if ((file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                        if (teleprompter) date = file.LastWriteTime.Date;
                        files.Add(new LogFile(name, date, file.Length, file.LastWriteTime));
                    }
                    catch (FileNotFoundException) { }
                }
                object[] result = files.OrderByDescending(item => item.Date)
                    .ThenByDescending(item => item.Modified).Take(365)
                    .Select(item => (object)new Dictionary<string, object>
                    {
                        { "id", item.Name }, { "name", item.Name },
                        { "date", item.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) },
                        { "size_bytes", item.Bytes },
                        { "modified_at", new DateTimeOffset(item.Modified).ToString("o") }
                    }).ToArray();
                return Files(true, result, "");
            }
            catch (UnauthorizedAccessException) { return Files(false, new object[0], "没有读取日志的权限"); }
            catch (IOException) { return Files(false, new object[0], "日志目录读取失败，请刷新重试"); }
        }

        /// <summary>按发生时间前后窗口及关键词扫描日志（支持跨日），脱敏并生成只读快照文件供预览与提单。</summary>
        internal Dictionary<string, object> Preview(string appId, string fileId, string occurredAt,
            int beforeSeconds, int afterSeconds, string keyword)
        {
            Dictionary<string, object> status = GetAppStatus(appId);
            if (!(bool)status["ok"]) return PreviewError((string)status["message"]);
            bool teleprompter = String.Equals(appId, TeleprompterId, StringComparison.Ordinal);
            Match selected = LogName.Match(fileId ?? "");
            DateTime fileDate = DateTime.MinValue;
            if (teleprompter ? !String.Equals(fileId, TeleprompterLogName, StringComparison.OrdinalIgnoreCase) :
                !selected.Success || !DateTime.TryParseExact(selected.Groups["date"].Value, "yyyyMMdd",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out fileDate) ||
                !String.Equals(fileId, "log" + fileDate.ToString("yyyyMMdd") + ".txt", StringComparison.OrdinalIgnoreCase))
                return PreviewError("日志文件标识无效");
            DateTime occurred;
            if (!DateTime.TryParseExact(occurredAt, new[] { "yyyy-MM-ddTHH:mm", "yyyy-MM-ddTHH:mm:ss" },
                CultureInfo.InvariantCulture, DateTimeStyles.None, out occurred) ||
                (!teleprompter && occurred.Date != fileDate))
                return PreviewError(teleprompter ? "发生时间无效" : "发生时间须与选中日志的日期一致");
            if (occurred.Year < 2000 || occurred.Year > 2099)
                return PreviewError("日志日期超出支持范围");
            if (beforeSeconds < 1 || beforeSeconds > 120 || afterSeconds < 1 || afterSeconds > 120 ||
                (keyword ?? "").Length > 120)
                return PreviewError("时间范围或关键词无效");

            DateTime start = occurred.AddSeconds(-beforeSeconds);
            DateTime end = occurred.AddSeconds(afterSeconds);
            string directory = (string)status["log_dir"];
            var records = new List<PreviewRecord>();
            long sourceBytes = 0;
            int characters = 0;
            bool keywordFound = String.IsNullOrWhiteSpace(keyword);
            Stopwatch clock = Stopwatch.StartNew();
            try
            {
                for (DateTime date = start.Date; date <= end.Date; date = date.AddDays(1))
                {
                    string name = teleprompter ? TeleprompterLogName :
                        "log" + date.ToString("yyyyMMdd", CultureInfo.InvariantCulture) + ".txt";
                    string path = Path.Combine(directory, name);
                    if (!File.Exists(path))
                        return PreviewError(teleprompter || date == fileDate ? "选中的日志文件已不存在，请刷新列表" :
                            "时间范围跨日，缺少 " + name + "，请调整范围");
                    FileInfo info = new FileInfo(path);
                    if ((info.Attributes & FileAttributes.ReparsePoint) != 0)
                        return PreviewError("不支持读取链接日志文件");
                    using (FileStream file = new FileStream(path, FileMode.Open, FileAccess.Read,
                        FileShare.ReadWrite | FileShare.Delete))
                    {
                        long length = file.Length;
                        sourceBytes += length;
                        if (sourceBytes > MaxScanBytes) return PreviewError("日志扫描超过 512 MiB，请选择更小的日志文件");
                        using (var bounded = new BoundedReadStream(file, length))
                        using (var reader = new StreamReader(bounded, new UTF8Encoding(false, true), true, 65536))
                        {
                            PreviewRecord current = null;
                            string line;
                            int physicalLines = 0;
                            while ((line = reader.ReadLine()) != null)
                            {
                                if (++physicalLines % 512 == 0 && clock.Elapsed > TimeSpan.FromSeconds(15))
                                    return PreviewError("扫描日志超时，请稍后重试");
                                if (line.Length > MaxRecordCharacters)
                                    return PreviewError("日志存在过长的单行记录，无法安全预览");
                                Match match = (teleprompter ? TeleprompterRecordStart : RecordStart).Match(line);
                                DateTime timestamp;
                                if (match.Success && DateTime.TryParseExact(match.Groups["stamp"].Value,
                                    teleprompter ? "yyyy-MM-dd HH:mm:ss.fff" : "yyyy/MM/dd HH:mm:ss.fff", CultureInfo.InvariantCulture,
                                    DateTimeStyles.None, out timestamp))
                                {
                                    current = null;
                                    if (timestamp < start || timestamp > end) continue;
                                    if (records.Count >= MaxPreviewRecords)
                                        return PreviewError("时间范围内日志超过 50000 条，请缩小前后范围");
                                    string text = line.Substring(match.Length).Trim();
                                    current = new PreviewRecord(timestamp, Level(text), text);
                                    records.Add(current);
                                    characters += text.Length;
                                }
                                else if (match.Success) current = null;
                                else if (current != null)
                                {
                                    if (current.Message.Length + line.Length + 1 > MaxRecordCharacters)
                                        return PreviewError("日志存在过长的多行记录，无法安全预览");
                                    current.Message += "\n" + line;
                                    characters += line.Length + 1;
                                }
                                if (characters > MaxPreviewCharacters)
                                    return PreviewError("预览内容超过大小限制，请缩小前后范围");
                                if (current != null && !keywordFound &&
                                    current.Message.IndexOf(keyword.Trim(), StringComparison.OrdinalIgnoreCase) >= 0)
                                    keywordFound = true;
                            }
                        }
                    }
                    if (teleprompter) break;
                }
                if (records.Count == 0) return PreviewError("该时间范围内没有日志，请调整发生时间");
                if (!keywordFound) return PreviewError("该时间范围内未找到关键词，请调整条件");
                List<PreviewRecord> displayed = SelectPreviewRecords(records, keyword);
                if (displayed == null) return PreviewError("关键记录过多，请缩小前后范围");
                List<PreviewRecord> sanitized = displayed.Select(item =>
                    new PreviewRecord(item.Time, item.Level, Redact(item.Message))).ToList();
                string content = String.Join("\n", sanitized.Select(item =>
                    item.Time.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) + " " +
                    item.Level + " " + item.Message));
                int excerptBytes = Encoding.UTF8.GetByteCount(content);
                if (excerptBytes > 1024 * 1024)
                    return PreviewError("预览片段超过 1 MiB，请缩小前后范围");
                string snapshotId;
                try { snapshotId = WriteSnapshot(content); }
                catch (UnauthorizedAccessException) { return PreviewError("无法写入 DeskFlow 日志快照目录"); }
                catch (IOException) { return PreviewError("生成日志快照失败，请重试"); }
                object[] lines = sanitized.Select(item => (object)new Dictionary<string, object>
                {
                    { "time", item.Time.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) },
                    { "level", item.Level }, { "message", item.Message }
                }).ToArray();
                return new Dictionary<string, object>
                {
                    { "ok", true }, { "message", "已生成脱敏日志快照" },
                    { "snapshot_id", snapshotId },
                    { "from", records[0].Time.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) },
                    { "to", records[records.Count - 1].Time.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) },
                    { "source_bytes", sourceBytes },
                    { "excerpt_bytes", excerptBytes },
                    { "record_count", records.Count }, { "collapsed_count", records.Count - displayed.Count }, { "lines", lines }
                };
            }
            catch (DecoderFallbackException) { return PreviewError("日志不是有效的 UTF-8 编码，暂无法预览"); }
            catch (UnauthorizedAccessException) { return PreviewError("没有读取日志文件的权限"); }
            catch (IOException) { return PreviewError("日志文件读取失败，请刷新重试"); }
        }

        /// <summary>校验快照与补充截图后向服务端提交 PC 日志 AI 分析请求（强制要求开启回显）。</summary>
        internal Dictionary<string, object> SubmitAnalysis(string appId, string fileId, string snapshotId,
            string projectName, string systemPrompt, string additionalContext,
            IEnumerable<Dictionary<string, object>> supplementalImages, string zentaoToken,
            string endpoint, bool echo)
        {
            if (!echo) return Result(false, "PC 提单联调必须开启提单回显");
            string appName = String.Equals(appId, NccId, StringComparison.Ordinal) ? NccName :
                String.Equals(appId, TeleprompterId, StringComparison.Ordinal) ? TeleprompterName : "";
            if (appName.Length == 0) return Result(false, "不支持的软件");
            if (String.Equals(appId, TeleprompterId, StringComparison.Ordinal) &&
                !String.Equals(fileId, TeleprompterLogName, StringComparison.OrdinalIgnoreCase))
                return Result(false, "日志文件标识无效");
            if (!Regex.IsMatch(snapshotId ?? "", @"^[0-9a-f]{32}$", RegexOptions.IgnoreCase))
                return Result(false, "日志快照标识无效，请重新定位日志");
            string snapshotPath = Path.Combine(snapshotDirectory, snapshotId + ".txt");
            try
            {
                snapshotPath = Path.GetFullPath(snapshotPath);
                string root = snapshotDirectory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                if (!snapshotPath.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(snapshotPath))
                    return Result(false, "日志快照不存在，请重新定位日志");
            }
            catch { return Result(false, "日志快照路径无效"); }
            projectName = (projectName ?? "").Trim();
            systemPrompt = (systemPrompt ?? "").Trim();
            additionalContext = (additionalContext ?? "").Trim();
            zentaoToken = (zentaoToken ?? "").Trim();
            List<Dictionary<string, object>> images = (supplementalImages ??
                Enumerable.Empty<Dictionary<string, object>>()).ToList();
            string imageError = ValidateSupplementalImages(images);
            if (imageError.Length > 0) return Result(false, imageError);
            if (projectName.Length == 0) return Result(false, "禅道项目不能为空");
            if (systemPrompt.Length == 0) return Result(false, "系统提示词不能为空");
            if (systemPrompt.Length > 12000) return Result(false, "系统提示词过长");
            if (additionalContext.Length > 4000) return Result(false, "补充说明不能超过 4000 个字符");
            if (zentaoToken.Length == 0) return Result(false, "本地没有可用的禅道 Token，请重新登录后再提交");
            if (zentaoToken.Length > 8192 || zentaoToken.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                return Result(false, "本地禅道 Token 格式无效，请重新登录后再提交");
            if (!IsAllowedEndpoint(endpoint)) return Result(false, "分析服务地址无效");
            string submissionId = "deskflow-pc-" + DateTime.Now.ToString("yyyyMMddHHmmssfff") + "-" +
                Guid.NewGuid().ToString("N").Substring(0, 8);
            string prompt = "产品名称：" + projectName + "\r\n影响版本：Windows 桌面端\r\n" +
                "日志来源：" + appName + "（PC）\r\n" + systemPrompt;
            if (additionalContext.Length > 0) prompt += "\r\n补充说明：" + additionalContext;
            return PostSnapshot(snapshotPath, submissionId, zentaoToken, prompt, endpoint, images);
        }

        internal string ValidateSupplementalImages(IEnumerable<Dictionary<string, object>> supplementalImages)
        {
            List<Dictionary<string, object>> images = (supplementalImages ??
                Enumerable.Empty<Dictionary<string, object>>()).ToList();
            if (images.Count > 5) return "补充图片不能超过 5 张";
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (Dictionary<string, object> image in images)
            {
                object rawPath, rawRole;
                if (image == null || !image.TryGetValue("path", out rawPath) ||
                    !image.TryGetValue("role", out rawRole)) return "补充图片信息无效";
                string path = JsonUtil.StringValue(rawPath, "").Trim();
                string role = JsonUtil.StringValue(rawRole, "").Trim();
                if (role != "expected_screenshot" && role != "defect_screenshot")
                    return "补充图片用途无效";
                try
                {
                    path = Path.GetFullPath(path);
                    if (!String.Equals(Path.GetDirectoryName(path), imageDirectory, StringComparison.OrdinalIgnoreCase) ||
                        !Regex.IsMatch(Path.GetFileName(path), @"^pasted_\d{8}_\d{6}_\d{3}_[0-9a-f]{8}\.png$",
                            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant) || !paths.Add(path))
                        return "补充图片路径无效或重复";
                    if (!File.Exists(path) || (new DirectoryInfo(imageDirectory).Attributes & FileAttributes.ReparsePoint) != 0)
                        return "补充图片不存在或路径不可用";
                    FileInfo info = new FileInfo(path);
                    if ((info.Attributes & FileAttributes.ReparsePoint) != 0 || info.Length == 0 ||
                        info.Length > 10L * 1024L * 1024L) return "补充图片无效或超过 10 MiB";
                    using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                    using (Image source = Image.FromStream(input, true, true))
                        if (source.RawFormat.Guid != ImageFormat.Png.Guid || source.Width <= 0 || source.Height <= 0)
                            return "补充图片不是有效的 PNG";
                }
                catch
                { return "无法读取补充图片"; }
            }
            return "";
        }

        internal Dictionary<string, object> GetAnalysisStatus(string submissionId, string endpoint)
        {
            if (!Regex.IsMatch(submissionId ?? "", @"^deskflow-pc-[A-Za-z0-9._:-]{1,128}$"))
                return Result(false, "日志分析任务标识无效");
            if (!IsAllowedEndpoint(endpoint)) return Result(false, "分析服务地址无效");
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(endpoint.TrimEnd('/') + "/" + Uri.EscapeDataString(submissionId));
                request.Method = "GET"; request.Accept = "application/json"; request.UserAgent = "DeskFlow/1.0";
                request.Timeout = 10000; request.ReadWriteTimeout = 10000; request.AllowAutoRedirect = false; request.Proxy = null;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    Dictionary<string, object> result = SubmissionResponse(response.StatusCode, ReadResponseBody(response), submissionId);
                    result["analysis_endpoint"] = endpoint;
                    return result;
                }
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null) using (response)
                {
                    Dictionary<string, object> result = SubmissionResponse(response.StatusCode, ReadResponseBody(response), submissionId);
                    result["analysis_endpoint"] = endpoint;
                    return result;
                }
                return Result(false, "无法读取日志分析状态：" + exception.Message);
            }
            catch (Exception exception) { return Result(false, "读取日志分析状态失败：" + exception.Message); }
        }

        /// <summary>校验二次确认提单参数，当前仅允许使用与 AI 建议姓名唯一匹配的禅道账号。</summary>
        internal static string ValidateConfirmation(Dictionary<string, object> task,
            IEnumerable<Dictionary<string, object>> users, int productId, string selectedAccount, int revision)
        {
            if (task == null || !JsonUtil.BoolValue(task.ContainsKey("ok") ? task["ok"] : null, false) ||
                !String.Equals(JsonUtil.StringValue(task.ContainsKey("decisionStatus") ? task["decisionStatus"] : null, ""),
                    "awaiting_confirmation", StringComparison.Ordinal) ||
                !new[] { "analyzed", "awaiting_confirmation" }.Contains(
                    JsonUtil.StringValue(task.ContainsKey("status") ? task["status"] : null, "")))
                return "分析任务不处于人工确认状态";
            if (revision <= 0 || JsonUtil.IntValue(task.ContainsKey("analysisRevision") ? task["analysisRevision"] : null, 0) != revision)
                return "分析版本已变化，请重新打开回显";
            DateTimeOffset expiresAt;
            if (DateTimeOffset.TryParse(JsonUtil.StringValue(task.ContainsKey("analysisExpiresAt") ? task["analysisExpiresAt"] : null, ""),
                CultureInfo.InvariantCulture, DateTimeStyles.None, out expiresAt) && expiresAt <= DateTimeOffset.UtcNow)
                return "分析结果已过期，请重新发起分析";
            Dictionary<string, object> product = JsonUtil.AsDictionary(task.ContainsKey("product") ? task["product"] : null);
            if (productId <= 0 || JsonUtil.IntValue(product.ContainsKey("id") ? product["id"] : null, 0) != productId)
                return "禅道产品与分析结果不一致";
            Dictionary<string, object> analysis = JsonUtil.AsDictionary(task.ContainsKey("analysis") ? task["analysis"] : null);
            string suggestion = JsonUtil.StringValue(analysis.ContainsKey("assignedTo") ? analysis["assignedTo"] : null, "").Trim();
            selectedAccount = (selectedAccount ?? "").Trim();
            if (suggestion.Length == 0 || selectedAccount.Length == 0)
                return "分析结果或人工选择缺少指派账号";
            List<Dictionary<string, object>> matches = (users ?? Enumerable.Empty<Dictionary<string, object>>())
                .Where(user => user != null &&
                    (String.Equals(JsonUtil.StringValue(user.ContainsKey("name") ? user["name"] : null, "").Trim(),
                        suggestion, StringComparison.OrdinalIgnoreCase) ||
                     String.Equals(JsonUtil.StringValue(user.ContainsKey("account") ? user["account"] : null, "").Trim(),
                        suggestion, StringComparison.OrdinalIgnoreCase)))
                .ToList();
            if (matches.Count != 1 || !String.Equals(
                JsonUtil.StringValue(matches[0].ContainsKey("account") ? matches[0]["account"] : null, ""),
                selectedAccount, StringComparison.OrdinalIgnoreCase))
                return "当前仅支持 AI 建议姓名唯一匹配的账号，改选指派暂不能提交";
            return "";
        }

        private Dictionary<string, object> PostSnapshot(string snapshotPath, string submissionId,
            string token, string prompt, string endpoint, IList<Dictionary<string, object>> images)
        {
            try
            {
                if (SubmissionTaskStore.Current != null)
                {
                    var files = new List<KeyValuePair<string,string>> { new KeyValuePair<string,string>(snapshotPath, "ncc-log-" + submissionId + ".txt") };
                    for (int index = 0; index < images.Count; index++)
                    {
                        string path = JsonUtil.StringValue(images[index]["path"], "");
                        string role = JsonUtil.StringValue(images[index]["role"], "");
                        string extension = Path.GetExtension(path).ToLowerInvariant();
                        files.Add(new KeyValuePair<string,string>(path, (role == "expected_screenshot" ? "expected_" : "actual_") +
                            (index + 1).ToString("00", CultureInfo.InvariantCulture) + (extension == ".jpg" || extension == ".jpeg" ? ".jpg" : ".png")));
                    }
                    string existing = SubmissionTaskStore.Current.Begin(submissionId, endpoint, "pc:" + snapshotPath, files);
                    if (existing.Length > 0) return GetAnalysisStatus(existing, SubmissionTaskStore.Current.Endpoint(existing));
                }
                using (HttpClientHandler handler = new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false })
                using (HttpClient client = new HttpClient(handler))
                using (MultipartFormDataContent form = CreateAnalysisForm(snapshotPath, submissionId, token, prompt, images))
                {
                    client.Timeout = TimeSpan.FromSeconds(30);
                    client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    client.DefaultRequestHeaders.UserAgent.ParseAdd("DeskFlow/1.0");
                    using (HttpResponseMessage response = client.PostAsync(endpoint, form).GetAwaiter().GetResult())
                    {
                        Dictionary<string, object> result = SubmissionResponse(response.StatusCode, response.Content.ReadAsStringAsync().GetAwaiter().GetResult(), submissionId);
                        result["analysis_endpoint"] = endpoint;
                        result["submission_source"] = "pc_log";
                        result["submissionSource"] = "pc_log";
                        return result;
                    }
                }
            }
            catch (TaskCanceledException) { return SubmissionFailure(submissionId, endpoint, "日志分析接口请求超时"); }
            catch (HttpRequestException exception) { return SubmissionFailure(submissionId, endpoint, "无法连接日志分析接口：" + exception.Message); }
            catch (Exception exception) { return SubmissionFailure(submissionId, endpoint, "提交脱敏日志失败：" + exception.Message); }
            finally { if (SubmissionTaskStore.Current != null) SubmissionTaskStore.Current.EndUpload(submissionId); }
        }

        private static Dictionary<string, object> SubmissionFailure(string id, string endpoint, string message)
        {
            var result = Result(false, message);
            if (SubmissionTaskStore.Current != null && SubmissionTaskStore.Current.Endpoint(id).Length > 0)
            {
                result["submission_id"] = id;
                result["analysis_endpoint"] = endpoint;
                result["analysis_status"] = "queued";
                result["message"] = message + "；任务已保留，请查询原任务状态，不要重复提交";
            }
            return result;
        }

        internal static MultipartFormDataContent CreateAnalysisForm(string snapshotPath, string submissionId,
            string token, string prompt, IList<Dictionary<string, object>> images)
        {
            var form = new MultipartFormDataContent();
            try
            {
                form.Add(new StringContent(submissionId, Encoding.UTF8), "submissionId");
                form.Add(new StringContent("manual_review", Encoding.UTF8), "submissionSource");
                form.Add(new StringContent("true", Encoding.UTF8), "echo");
                form.Add(new StringContent(token, Encoding.UTF8), "token");
                form.Add(new StringContent(prompt, Encoding.UTF8), "prompt");
                StreamContent file = new StreamContent(File.OpenRead(snapshotPath));
                file.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
                form.Add(file, "files[]", "ncc-log-" + submissionId + ".txt");
                form.Add(new StringContent("log", Encoding.UTF8), "categories[]");
                form.Add(new StringContent("source_log", Encoding.UTF8), "attachmentRoles[]");
                for (int index = 0; index < images.Count; index++)
                {
                    string path = Path.GetFullPath(JsonUtil.StringValue(images[index]["path"], ""));
                    string role = JsonUtil.StringValue(images[index]["role"], "");
                    StreamContent attachment = new StreamContent(File.OpenRead(path));
                    string extension = Path.GetExtension(path).ToLowerInvariant();
                    bool jpeg = extension == ".jpg" || extension == ".jpeg";
                    attachment.Headers.ContentType = new MediaTypeHeaderValue(jpeg ? "image/jpeg" : "image/png");
                    form.Add(attachment, "files[]", (role == "expected_screenshot" ? "expected_" : "actual_") +
                        (index + 1).ToString("00", CultureInfo.InvariantCulture) + (jpeg ? ".jpg" : ".png"));
                    form.Add(new StringContent("screenshot", Encoding.UTF8), "categories[]");
                    form.Add(new StringContent(role, Encoding.UTF8), "attachmentRoles[]");
                }
                return form;
            }
            catch { form.Dispose(); throw; }
        }

        private static bool IsAllowedEndpoint(string endpoint)
        {
            return String.Equals(endpoint, "http://127.0.0.1:8011/submissions", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(endpoint, "http://192.168.2.82/submissions", StringComparison.OrdinalIgnoreCase);
        }

        private static Dictionary<string, object> SubmissionResponse(HttpStatusCode statusCode, string body, string submissionId)
        {
            int code = (int)statusCode; bool ok = code >= 200 && code < 300;
            Dictionary<string, object> parsed = new Dictionary<string, object>();
            try { parsed = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(body ?? ""); } catch { }
            object rawOk; if (parsed.TryGetValue("ok", out rawOk) && !JsonUtil.BoolValue(rawOk, true)) ok = false;
            string status = parsed.ContainsKey("status") ? (Convert.ToString(parsed["status"]) ?? "").Trim().ToLowerInvariant() : "";
            if (status == "processing") status = "analyzing";
            if (String.IsNullOrWhiteSpace(status) && !ok) status = code == 410 ? "expired" : "failed";
            string message = "";
            foreach (string key in new[] { "message", "error", "detail", "reason", "msg" })
            {
                if (!parsed.ContainsKey(key) || parsed[key] == null) continue;
                message = Convert.ToString(parsed[key]) ?? "";
                if (!String.IsNullOrWhiteSpace(message)) break;
            }
            if (!ok && String.IsNullOrWhiteSpace(message)) message = "分析服务返回 HTTP " + code;
            Dictionary<string, object> result = new Dictionary<string, object> { { "ok", ok }, { "message", message },
                { "submission_id", submissionId }, { "submissionId", submissionId }, { "analysis_status", status },
                { "status", status }, { "echo", true }, { "analysis_endpoint", "" }, { "http_status", code } };
            foreach (KeyValuePair<string, object> item in parsed) result[item.Key] = item.Value;
            object returnedId;
            if ((parsed.TryGetValue("submissionId", out returnedId) || parsed.TryGetValue("submission_id", out returnedId)) && Convert.ToString(returnedId) != submissionId) result["ok"] = false;
            result["submission_id"] = submissionId; result["submissionId"] = submissionId; result["echo"] = true;
            result["analysis_status"] = status; result["status"] = status;
            result["submission_source"] = "pc_log"; result["submissionSource"] = "pc_log";
            if (status == "awaiting_confirmation") result["decisionStatus"] = "awaiting_confirmation";
            try { if (SubmissionTaskStore.Current != null) SubmissionTaskStore.Current.Observe(submissionId, result); } catch (Exception exception) { NativeLog.Write("PC task journal: " + exception.Message); }
            return result;
        }

        private static string ReadResponseBody(HttpWebResponse response)
        {
            using (Stream stream = response.GetResponseStream())
            using (StreamReader reader = new StreamReader(stream ?? Stream.Null, Encoding.UTF8)) return reader.ReadToEnd();
        }

        private static Dictionary<string, object> Result(bool ok, string message)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message } };
        }

        private static string Level(string text)
        {
            Match match = LogLevel.Match(text);
            return match.Success ? match.Value : "Info";
        }

        /// <summary>对密钥、邮箱、MAC、IP、手机号、用户目录名与超长十六进制串执行脱敏替换。</summary>
        private static string Redact(string message)
        {
            string value = SensitiveValue.Replace(message, match =>
                match.Value.Substring(0, match.Value.IndexOfAny(new[] { ':', '=' }) + 1) + "[已脱敏]");
            value = Email.Replace(value, "[邮箱已脱敏]");
            value = MacAddress.Replace(value, "[设备地址已脱敏]");
            value = IpAddress.Replace(value, "[IP已脱敏]");
            value = PhoneNumber.Replace(value, "[电话已脱敏]");
            value = UserPath.Replace(value, "$1[用户已脱敏]");
            return LongHex.Replace(value, "[长数据已省略]");
        }

        private string WriteSnapshot(string content)
        {
            Directory.CreateDirectory(snapshotDirectory);
            if ((new DirectoryInfo(snapshotDirectory).Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Snapshot directory is a link");
            foreach (string oldPath in Directory.EnumerateFiles(snapshotDirectory, "*.txt", SearchOption.TopDirectoryOnly))
            {
                FileInfo old = new FileInfo(oldPath);
                if (!Regex.IsMatch(Path.GetFileNameWithoutExtension(oldPath), @"^[0-9a-f]{32}$")) continue;
                if ((old.Attributes & FileAttributes.ReparsePoint) == 0 &&
                    old.LastWriteTimeUtc < DateTime.UtcNow.AddHours(-24) &&
                    SubmissionTaskStore.Current != null && SubmissionTaskStore.Current.CanDelete(oldPath))
                {
                    try { old.Delete(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
            }
            string id = Guid.NewGuid().ToString("N");
            string path = Path.Combine(snapshotDirectory, id + ".txt");
            try
            {
                using (FileStream file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (StreamWriter writer = new StreamWriter(file, new UTF8Encoding(false)))
                    writer.Write(content);
            }
            catch
            {
                try { File.Delete(path); } catch { }
                throw;
            }
            if (SubmissionTaskStore.Current != null) SubmissionTaskStore.Current.RegisterEvidence(new[] { path });
            return id;
        }

        private static List<PreviewRecord> SelectPreviewRecords(List<PreviewRecord> records, string keyword)
        {
            if (records.Count <= MaxDisplayRecords) return records;
            var selected = new SortedSet<int> { 0, records.Count - 1 };
            for (int index = 0; index < records.Count; index++)
            {
                PreviewRecord record = records[index];
                if (String.Equals(record.Level, "Debug", StringComparison.OrdinalIgnoreCase) &&
                    (String.IsNullOrWhiteSpace(keyword) ||
                     record.Message.IndexOf(keyword.Trim(), StringComparison.OrdinalIgnoreCase) < 0)) continue;
                for (int neighbor = Math.Max(0, index - 1); neighbor <= Math.Min(records.Count - 1, index + 1); neighbor++)
                    selected.Add(neighbor);
                if (selected.Count > MaxDisplayRecords) return null;
            }
            int remaining = MaxDisplayRecords - selected.Count;
            if (remaining > 0)
            {
                for (int sample = 0; sample < remaining; sample++)
                    selected.Add((int)((long)(sample + 1) * (records.Count - 1) / (remaining + 1)));
            }
            return selected.Select(index => records[index]).ToList();
        }

        private static Dictionary<string, object> PreviewError(string message)
        {
            return new Dictionary<string, object> { { "ok", false }, { "message", message } };
        }

        private sealed class PreviewRecord
        {
            internal readonly DateTime Time;
            internal readonly string Level;
            internal string Message;
            internal PreviewRecord(DateTime time, string level, string message)
            { Time = time; Level = level; Message = message; }
        }

        // 限制读取字节不超过初始文件长度，防止正在持续写入的日志文件导致扫描无限延长。
        private sealed class BoundedReadStream : Stream
        {
            private readonly FileStream source;
            private long remaining;
            internal BoundedReadStream(FileStream file, long length) { source = file; remaining = length; }
            public override int Read(byte[] buffer, int offset, int count)
            {
                int read = source.Read(buffer, offset, (int)Math.Min(count, remaining));
                remaining -= read;
                return read;
            }
            public override bool CanRead { get { return true; } }
            public override bool CanSeek { get { return false; } }
            public override bool CanWrite { get { return false; } }
            public override long Length { get { throw new NotSupportedException(); } }
            public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
            public override void Flush() { }
            public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
            public override void SetLength(long value) { throw new NotSupportedException(); }
            public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
        }

        private static Dictionary<string, object> Status(bool ok, string state, string installDirectory,
            string logDirectory, string message, string name)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "state", state }, { "name", name ?? "" },
                { "install_dir", installDirectory }, { "log_dir", logDirectory }, { "message", message }
            };
        }

        private static Dictionary<string, object> Files(bool ok, object[] files, string message)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "files", files }, { "message", message }
            };
        }

        private sealed class LogFile
        {
            internal readonly string Name;
            internal readonly DateTime Date;
            internal readonly long Bytes;
            internal readonly DateTime Modified;

            internal LogFile(string name, DateTime date, long bytes, DateTime modified)
            {
                Name = name; Date = date; Bytes = bytes; Modified = modified;
            }
        }
    }
}

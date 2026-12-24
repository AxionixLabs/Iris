using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    internal sealed class IosSandboxLogChunk
    {
        internal string RemotePath = "";
        internal DateTime ModifiedDeviceLocal = DateTime.MinValue;
        internal string Content = "";
    }

    internal sealed class IosCrashDigest
    {
        internal string FileName = "";
        internal DateTime ModifiedDeviceLocal = DateTime.MinValue;
        internal string Summary = "";
    }

    internal sealed class IosDiagnosticsBundle
    {
        internal string DeviceOsVersion = "";
        internal string TargetBundleId = "";
        internal string TargetExecutable = "";
        internal string TargetAppName = "";
        internal string TargetAppVersion = "";
        internal TimeSpan DeviceUtcOffsetFromPc = TimeSpan.Zero;
        internal TimeSpan DeviceTimezoneOffset = TimeSpan.FromHours(8);
        internal bool HasDeviceClock;
        internal List<IosSandboxLogChunk> SandboxLogs = new List<IosSandboxLogChunk>();
        internal List<IosCrashDigest> CrashDigests = new List<IosCrashDigest>();
        internal List<string> Notes = new List<string>();
    }

    /// <summary>
    /// iOS 日志智能降噪与面向 AI 的四段式结构化提单日志生成器：
    /// 1) 采集期过滤苹果高频后台守护进程噪音（压缩 ~85% 体积）；
    /// 2) 解析 syslog、App 沙盒业务日志（CocoaLumberjack 等）及 .ips 崩溃报告；
    /// 3) 输出画像 + 用户操作时间线 + 报错聚合 + 缺陷窗精简流水，控制在 AI 最优阅读体量内。
    /// </summary>
    internal static class IosLogProcessor
    {
        private const int MaxTimelineEvents = 140;
        private const int MaxErrorGroups = 60;
        private const int MaxFocusedSandboxLines = 650;
        private const int MaxFocusedSyslogLines = 550;
        private const int MaxTotalOutputChars = 140 * 1024;

        // 苹果高噪音系统后台进程黑名单（占实测 iOS 26 syslog 体积 80%+，对第三方 App 缺陷定位无价值）
        private static readonly HashSet<string> NoisyDaemons = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "featureaccessd", "generativeexperiencesd", "modelmanagerd", "modelcatalogd",
            "audiomxd", "powerexperienced", "appleh16camerad", "mobileactivationd",
            "akd", "PerfPowerServices", "adid", "itunescloudd", "biomesyncd",
            "photoanalysisd", "chronod", "WidgetRenderer_Default", "StocksWidget",
            "searchpartyd", "audioanalyticsd", "rtcreportingd", "contextstored",
            "biomed", "parsecd", "familycircled", "amsaccountsd", "accountsd",
            "audioclocksyncd", "filecoordinationd", "assistantd", "analyticsd",
            "mobiletimerd", "duetexpertd", "suggestd", "proactiveeventtrackerd",
            "Spotlight", "cloudd", "bird", "calaccessd", "remindd", "WeatherWidget"
        };

        // 解析由 IosDeviceManager 写入的 syslog 行：MM-dd HH:mm:ss.fff Jan 20 21:54:15 iPhone Proc(Sub)[123] <Level>: msg
        private static readonly Regex PrefixedSyslogPattern = new Regex(
            @"^(?<pc>\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+[A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\S+\s+(?<proc>[^\[\(\s]+)(?:\((?<subsys>[^\)]+)\))?\[(?<pid>\d+)\]\s+<(?<level>[^>]+)>:\s*(?<msg>.*)$",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        // 解析由 IosDeviceManager 写入的 syslog 多行续行（含异常调用栈等）：MM-dd HH:mm:ss.fff <continuation>
        private static readonly Regex PrefixedContinuationPattern = new Regex(
            @"^(?<pc>\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+(?<rest>.*)$",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        // 解析原始 syslog_relay 行（采集期过滤用）
        private static readonly Regex RawSyslogPattern = new Regex(
            @"^[A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\S+\s+(?<proc>[^\[\(\s]+)(?:\((?<subsys>[^\)]+)\))?\[(?<pid>\d+)\]\s+<(?<level>[^>]+)>:\s*(?<msg>.*)$",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        // 解析 CocoaLumberjack 等 App 沙盒日志时间戳：2027/01/20 14:07:22:102 或 2027-01-20 14:07:22.102
        private static readonly Regex SandboxTimestampPattern = new Regex(
            @"^(?<y>\d{4})[/-](?<mo>\d{2})[/-](?<d>\d{2})\s+(?<h>\d{2}):(?<mi>\d{2}):(?<s>\d{2})(?:[:.](?<ms>\d{1,3}))?\s+(?<rest>.*)$",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex ErrorSignalPattern = new Regex(
            @"(?i)\b(error|err|fail|failed|failure|exception|assert|assertion|crash|fatal|fault|timeout|timed\s*out|disconnect(?:ed)?\s+with\s+error|invalid|denied|refused|unreachable|cancelled|canceled|jetsam|sigabrt|sigsegv|sigbus|exc_bad_access|watchdog|terminating\s+app|nserror|cberror)\b|errorCode\s*=\s*[1-9]|""code""\s*:\s*""?(?!0""?[,}\s])[^"",}\s]+|超时|失败|异常|错误|断开",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex HexPayloadPattern = new Regex(
            @"(?:(?:0x)?[0-9A-Fa-f]{2}[\s,:-]+){16,}(?:0x)?[0-9A-Fa-f]{2}",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex SensitiveFieldPattern = new Regex(
            @"(?i)(""?(?:authorization|token|access_token|refresh_token|password|passwd|secret|cookie|session_id|sessionid|x-api-key|api_key|email|phone|mobile)""?\s*[:=]\s*""?)([^"",\s;}\]]+)(""?)",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private sealed class SyslogEntry
        {
            internal DateTime PcTime;
            internal string Process = "";
            internal string Subsystem = "";
            internal string Pid = "";
            internal string Level = "";
            internal string Message = "";
            internal string RawLine = "";
        }

        private sealed class SandboxEntry
        {
            internal DateTime PcTime;
            internal bool HasTime;
            internal string Category = "";
            internal string Message = "";
        }

        private sealed class ErrorGroup
        {
            internal string Signature = "";
            internal string Source = "";
            internal DateTime FirstTime;
            internal DateTime LastTime;
            internal int Count;
            internal string Sample = "";
        }

        private static readonly Regex SpringBoardKeepPattern = new Regex(
            @"(?i)\b(foreground|background|launch(?:ed|ing)?|exit(?:ed|ing)?|terminat(?:ed|ing)|killed|jetsam|crash(?:ed)?|frontmost|running-active|memorystatus)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex BluetoothKeepPattern = new Regex(
            @"(?i)\b(connect(?:ed|ing|ion)?|disconnect(?:ed|ing)?|discover(?:ed|ing)?|peripheral|gatt|characteristic|timeout|timed\s*out|fail(?:ed|ure)?|error|cancel(?:led|ed)?|neewer)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex TccKeepPattern = new Regex(
            @"(?i)\b(grant(?:ed)?|den(?:y|ied)|permission|prompt|tccaccess|bluetooth|camera|photo|location|microphone|error|fail(?:ed)?)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex BackboardKeepPattern = new Regex(
            @"(?i)\b(screen\s+(?:on|off|locked|unlocked|dimmed)|display\s+(?:on|off|sleep|wake)|device\s+(?:locked|unlocked)|lock\s+state|orientation\s+changed|backlight\s+(?:on|off|level\s*=\s*0))\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex WifiKeepPattern = new Regex(
            @"(?i)\b(associated|disassociated|link\s+(?:up|down)|joined\s+network|left\s+network)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex KernelKeepPattern = new Regex(
            @"(?i)\b(panic|crash|oom|memorystatus:\s*killing|exc_|watchdog|sandbox.*deny)\b|\bjetsam\b.*\b(kill(?:ed|ing)?|terminat|oom|evict|exceeded|limit)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex RealJetsamOrCrashPattern = new Regex(
            @"(?i)\b(exc_[a-z0-9_]+|sigabrt|sigsegv|sigbus|watchdog|terminating\s+app|memorystatus:\s*killing)\b|\bjetsam\b.*\b(kill(?:ed|ing)?|terminat|oom|evict|exceeded|limit)\b",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly string[] BackboardNoiseTokens = new[]
        {
            "backlightd.peer", "ScheduleSetBrightness", "WaitUntil late", "activating connection:",
            "BKDigitizerTouchStreamClient", "canceling paths contacts"
        };

        private static readonly string[] BluetoothNoiseTokens = new[]
        {
            "sharingd", "locationd", "rapportd", "CBDaemon", "WPDaemon", "FindMyNotOptedIn",
            "ObjectDiscovery", "ScanParams:", "Returning scan parameters:", "fShouldRetainDupsNextUpdate",
            "clear dup filter cache", "CBMsgIdClearDuplicateFilterCache", "enableObjectDiscoveryADVBuffersIfNeeded",
            "updateAgentScanUseCaseEntry", "advertisingAddressDidChange", "Trying to remove scan filters",
            "Waiting for scan state to settle", "handleScanStoppedEvent", "ShouldScan=",
            "Starting passive scan", "Scanning stopped successfully", "minRSSILevelForConnection",
            "clientBundleID NoClientBundleID", "activating connection:"
        };

        private static readonly string[] SpringBoardNoiseTokens = new[]
        {
            "AVHapticPlayer", "CHHapticEngine", "UINotificationFeedbackGenerator", "activate generator",
            "deactivate generator", "AWAttentionAwarenessConfiguration", "attention client SUSPEND",
            "ControlCenterUI", "sceneOfRecord", "SuperHighLevelSystemAperture", "com.apple.chrono",
            "WidgetRenderer", "com.apple.dmd", "com.apple.lsd", "com.apple.mediaremoted",
            "com.apple.MediaRemoteUI", "com.apple.replaykitangel", "Set jetsam priority",
            "Ignoring jetsam update", "is not RunningBoard jetsam managed", "activating connection:"
        };

        private static bool ContainsAnyIgnoreCase(string text, string[] tokens)
        {
            if (String.IsNullOrEmpty(text) || tokens == null) return false;
            for (int i = 0; i < tokens.Length; i++)
            {
                if (text.IndexOf(tokens[i], StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            return false;
        }

        private static bool IsRealJetsamOrCrash(string proc, string level, string msg)
        {
            if (String.Equals(proc, "ReportCrash", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "osanalyticshelper", StringComparison.OrdinalIgnoreCase))
                return true;
            if (String.Equals(level, "Fault", StringComparison.OrdinalIgnoreCase))
                return true;
            if (String.IsNullOrWhiteSpace(msg)) return false;
            // 排除正常的 RunningBoard 优先级设置与 ANE 统计字段（JetsamTriggeredColdStarts: 0）
            if (msg.IndexOf("Set jetsam priority", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("Ignoring jetsam update", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("is not RunningBoard jetsam managed", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("JetsamTriggeredColdStarts: 0", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("ANE_Init:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("ANE_deInit:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("AVHapticPlayer", StringComparison.OrdinalIgnoreCase) >= 0 ||
                msg.IndexOf("CHHapticEngine", StringComparison.OrdinalIgnoreCase) >= 0)
                return false;
            return RealJetsamOrCrashPattern.IsMatch(msg);
        }

        private static bool IsSystemNoiseLine(string proc, string subsys, string level, string msg)
        {
            if (String.IsNullOrWhiteSpace(proc)) return true;
            if (NoisyDaemons.Contains(proc) && !String.Equals(level, "Fault", StringComparison.OrdinalIgnoreCase))
                return true;
            if (String.Equals(proc, "backboardd", StringComparison.OrdinalIgnoreCase))
            {
                if (String.Equals(subsys, "libxpc.dylib", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(subsys, "CoreBrightness", StringComparison.OrdinalIgnoreCase) ||
                    ContainsAnyIgnoreCase(msg, BackboardNoiseTokens))
                    return true;
                return !BackboardKeepPattern.IsMatch(msg);
            }
            if (String.Equals(proc, "bluetoothd", StringComparison.OrdinalIgnoreCase))
            {
                bool isErr = String.Equals(level, "Error", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(level, "Fault", StringComparison.OrdinalIgnoreCase);
                if (!isErr && (String.Equals(subsys, "WPDaemon", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(subsys, "libxpc.dylib", StringComparison.OrdinalIgnoreCase) ||
                    ContainsAnyIgnoreCase(msg, BluetoothNoiseTokens)))
                    return true;
                return !isErr && !BluetoothKeepPattern.IsMatch(msg);
            }
            if (String.Equals(proc, "SpringBoard", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "runningboardd", StringComparison.OrdinalIgnoreCase))
            {
                if (String.Equals(subsys, "CoreHaptics", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(subsys, "ControlCenterUI", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(subsys, "libxpc.dylib", StringComparison.OrdinalIgnoreCase) ||
                    ContainsAnyIgnoreCase(msg, SpringBoardNoiseTokens))
                    return true;
                if (msg.IndexOf("app<com.apple.", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    msg.IndexOf("osservice<com.apple.", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    return !IsRealJetsamOrCrash(proc, level, msg);
                }
                return !IsRealJetsamOrCrash(proc, level, msg) && !SpringBoardKeepPattern.IsMatch(msg);
            }
            if (String.Equals(proc, "wifid", StringComparison.OrdinalIgnoreCase))
            {
                if (msg.IndexOf("LQM-WiFi:", StringComparison.Ordinal) >= 0 ||
                    msg.IndexOf("WiFiRoam", StringComparison.Ordinal) >= 0 ||
                    msg.IndexOf("LQAMgr", StringComparison.Ordinal) >= 0)
                    return true;
                return !WifiKeepPattern.IsMatch(msg);
            }
            if (String.Equals(proc, "kernel", StringComparison.OrdinalIgnoreCase))
            {
                if (msg.IndexOf("ANE_Init:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    msg.IndexOf("ANE_deInit:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    msg.IndexOf("com.apple.p2p:", StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
                return !IsRealJetsamOrCrash(proc, level, msg) && !KernelKeepPattern.IsMatch(msg);
            }
            return false;
        }

        /// <summary>
        /// 采集期三层精准保留判断（带跨行续行状态联动）：
        /// 1) 100% 保留所有已装第三方用户 App 进程 + 真实 Fault/Crash/OOM/neewer 行；
        /// 2) 对 SpringBoard/runningboardd/bluetoothd/tccd/backboardd/wifid/kernel 剔除系统高频噪音后仅保留高语义事件；
        /// 3) 丢弃其余纯苹果系统后台守护进程及其跨行续行残片（实测压缩 98%+）。
        /// </summary>
        internal static bool ShouldKeepSyslogLine(string rawLine, HashSet<string> userAppExecutables, ref bool lastLineDropped)
        {
            if (String.IsNullOrWhiteSpace(rawLine))
            {
                lastLineDropped = true;
                return false;
            }

            Match m = RawSyslogPattern.Match(rawLine);
            if (!m.Success)
            {
                // 多行日志续行：跟随上一条首行的保留/丢弃决策，彻底清除被丢弃守护进程的孤立续行残片
                if (rawLine.IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    rawLine.IndexOf("EXC_", StringComparison.Ordinal) >= 0 ||
                    rawLine.IndexOf("SIGABRT", StringComparison.Ordinal) >= 0 ||
                    rawLine.IndexOf("SIGSEGV", StringComparison.Ordinal) >= 0)
                {
                    lastLineDropped = false;
                    return true;
                }
                return !lastLineDropped;
            }

            string proc = m.Groups["proc"].Value;
            string subsys = m.Groups["subsys"].Value;
            string level = m.Groups["level"].Value;
            string msg = m.Groups["msg"].Value;

            // 第 1 层：用户 App 进程、真实崩溃/Fault/OOM、或包含 neewer 关键词 -> 100% 保留
            if (rawLine.IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0 ||
                IsRealJetsamOrCrash(proc, level, msg))
            {
                lastLineDropped = false;
                return true;
            }

            if (userAppExecutables != null && userAppExecutables.Count > 0 && userAppExecutables.Contains(proc))
            {
                lastLineDropped = false;
                return true;
            }

            // 第 2 层：7 个关键系统服务先剔除已知苹果高频后台噪音，仅保留高语义事件
            bool keep = false;
            if (String.Equals(proc, "SpringBoard", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "runningboardd", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "bluetoothd", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "backboardd", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "wifid", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(proc, "kernel", StringComparison.OrdinalIgnoreCase))
            {
                keep = !IsSystemNoiseLine(proc, subsys, level, msg);
            }
            else if (String.Equals(proc, "tccd", StringComparison.OrdinalIgnoreCase))
            {
                keep = String.Equals(level, "Error", StringComparison.OrdinalIgnoreCase) || TccKeepPattern.IsMatch(msg);
            }
            else if (userAppExecutables == null || userAppExecutables.Count == 0)
            {
                // 未能获取用户应用白名单时退回黑名单兜底
                keep = !NoisyDaemons.Contains(proc) &&
                    !String.Equals(proc, "networkserviceproxy", StringComparison.OrdinalIgnoreCase) &&
                    !String.Equals(proc, "CommCenter", StringComparison.OrdinalIgnoreCase) &&
                    !String.Equals(proc, "ctkd", StringComparison.OrdinalIgnoreCase) &&
                    !String.Equals(proc, "symptomsd", StringComparison.OrdinalIgnoreCase) &&
                    !String.Equals(proc, "trustd", StringComparison.OrdinalIgnoreCase);
            }

            lastLineDropped = !keep;
            return keep;
        }

        internal static bool ShouldDropNoisySyslogLine(string rawLine)
        {
            bool dummy = false;
            return !ShouldKeepSyslogLine(rawLine, null, ref dummy);
        }

        /// <summary>
        /// 解析 .ips（Apple JSON 崩溃报告）或文本 .crash 报告，提取异常类型、终止原因与崩溃线程顶部堆栈。
        /// </summary>
        internal static string SummarizeCrashReport(string fileName, string content)
        {
            if (String.IsNullOrWhiteSpace(content)) return "";
            StringBuilder sb = new StringBuilder();
            string trimmed = content.Trim();
            int firstNewline = trimmed.IndexOf('\n');
            if (trimmed.StartsWith("{", StringComparison.Ordinal) && firstNewline > 0)
            {
                string headerJson = trimmed.Substring(0, firstNewline).Trim();
                string bodyJson = trimmed.Substring(firstNewline + 1).Trim();
                try
                {
                    JavaScriptSerializer ser = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
                    Dictionary<string, object> hdr = ser.DeserializeObject(headerJson) as Dictionary<string, object>;
                    Dictionary<string, object> body = ser.DeserializeObject(bodyJson) as Dictionary<string, object>;
                    string appName = GetStr(hdr, "app_name");
                    if (appName.Length == 0) appName = GetStr(body, "procName");
                    string bundleId = GetStr(hdr, "bundleID");
                    string appVer = GetStr(hdr, "app_version");
                    string timestamp = GetStr(hdr, "timestamp");
                    string bugType = GetStr(hdr, "bug_type");

                    sb.AppendLine("  文件: " + fileName + (timestamp.Length > 0 ? " (" + timestamp + ")" : "") +
                        (bugType.Length > 0 ? " bug_type=" + bugType : ""));
                    if (appName.Length > 0 || bundleId.Length > 0)
                        sb.AppendLine("  进程: " + appName + (bundleId.Length > 0 ? " (" + bundleId + ")" : "") +
                            (appVer.Length > 0 ? " v" + appVer : ""));

                    Dictionary<string, object> exc = GetDict(body, "exception");
                    if (exc != null)
                    {
                        string type = GetStr(exc, "type");
                        string signal = GetStr(exc, "signal");
                        string subtype = GetStr(exc, "subtype");
                        sb.AppendLine("  异常: " + type + (signal.Length > 0 ? " / " + signal : "") +
                            (subtype.Length > 0 ? " - " + Preview(subtype, 160) : ""));
                    }
                    Dictionary<string, object> term = GetDict(body, "termination");
                    if (term != null)
                    {
                        string indicator = GetStr(term, "indicator");
                        string reason = GetStr(term, "reason");
                        string ns = GetStr(term, "namespace");
                        sb.AppendLine("  终止原因: " + ns + (indicator.Length > 0 ? " " + indicator : "") +
                            (reason.Length > 0 ? " - " + Preview(reason, 160) : ""));
                    }
                    string asi = GetStr(body, "asi");
                    if (asi.Length > 0) sb.AppendLine("  ASI: " + Preview(asi, 200));

                    // 提取崩溃线程顶部 15 帧
                    object faultingObj;
                    int faultingIdx = -1;
                    if (body != null && body.TryGetValue("faultingThread", out faultingObj))
                        Int32.TryParse(Convert.ToString(faultingObj), out faultingIdx);
                    object[] threads = GetArr(body, "threads");
                    object[] usedImages = GetArr(body, "usedImages");
                    if (threads != null && faultingIdx >= 0 && faultingIdx < threads.Length)
                    {
                        Dictionary<string, object> thread = threads[faultingIdx] as Dictionary<string, object>;
                        object[] frames = GetArr(thread, "frames");
                        if (frames != null && frames.Length > 0)
                        {
                            sb.AppendLine("  崩溃线程 #" + faultingIdx + " 顶部堆栈:");
                            int limit = Math.Min(15, frames.Length);
                            for (int i = 0; i < limit; i++)
                            {
                                Dictionary<string, object> fr = frames[i] as Dictionary<string, object>;
                                if (fr == null) continue;
                                int imgIdx = GetInt(fr, "imageIndex", -1);
                                string imgName = "";
                                if (usedImages != null && imgIdx >= 0 && imgIdx < usedImages.Length)
                                {
                                    Dictionary<string, object> img = usedImages[imgIdx] as Dictionary<string, object>;
                                    imgName = GetStr(img, "name");
                                }
                                string symbol = GetStr(fr, "symbol");
                                long offset = GetLong(fr, "imageOffset", 0);
                                sb.AppendLine("    #" + i + " " + (imgName.Length > 0 ? imgName : "?") + " " +
                                    (symbol.Length > 0 ? symbol : ("+0x" + offset.ToString("X"))));
                            }
                        }
                    }
                    if (sb.Length > 0) return sb.ToString().TrimEnd();
                }
                catch { }
            }

            // 回退文本摘要
            string[] lines = content.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            sb.AppendLine("  文件: " + fileName);
            int picked = 0;
            foreach (string line in lines)
            {
                if (line.StartsWith("Process:", StringComparison.OrdinalIgnoreCase) ||
                    line.StartsWith("Identifier:", StringComparison.OrdinalIgnoreCase) ||
                    line.StartsWith("Exception Type:", StringComparison.OrdinalIgnoreCase) ||
                    line.StartsWith("Termination Reason:", StringComparison.OrdinalIgnoreCase) ||
                    line.StartsWith("Triggered by Thread:", StringComparison.OrdinalIgnoreCase))
                {
                    sb.AppendLine("  " + Preview(line, 180));
                    if (++picked >= 8) break;
                }
            }
            return sb.ToString().TrimEnd();
        }

        /// <summary>
        /// 构建面向 AI 的四段式 iOS 缺陷分析日志文件（兼容现有提单上传协议）。
        /// </summary>
        internal static void BuildIosAiAnalysisLog(
            string sourceSyslogPath,
            string destinationPath,
            IEnumerable<string> headerMetadata,
            string deviceName,
            string osVersion,
            string targetBundleId,
            string targetAppName,
            string targetExecutable,
            string targetAppVersion,
            DateTime sessionStart,
            DateTime sessionEnd,
            DateTime defectTime,
            int radiusSeconds,
            IosDiagnosticsBundle diagnostics)
        {
            string autoProcessMap = "";
            if (!String.IsNullOrWhiteSpace(sourceSyslogPath))
            {
                try
                {
                    string dir = Path.GetDirectoryName(sourceSyslogPath);
                    if (!String.IsNullOrWhiteSpace(dir))
                    {
                        string candidate = Path.Combine(dir, "processes.tsv");
                        if (File.Exists(candidate)) autoProcessMap = candidate;
                    }
                }
                catch { }
            }
            BuildIosAiAnalysisLogWithProcessMap(
                sourceSyslogPath, destinationPath, headerMetadata, deviceName, osVersion,
                targetBundleId, targetAppName, targetExecutable, targetAppVersion,
                sessionStart, sessionEnd, defectTime, radiusSeconds, diagnostics, autoProcessMap);
        }

        private sealed class KnownUserApp
        {
            internal string BundleId = "";
            internal string Executable = "";
            internal string Name = "";
            internal string Version = "";
        }

        private static List<KnownUserApp> ReadKnownUserApps(string processMapPath)
        {
            List<KnownUserApp> list = new List<KnownUserApp>();
            if (String.IsNullOrWhiteSpace(processMapPath) || !File.Exists(processMapPath)) return list;
            try
            {
                foreach (string line in File.ReadLines(processMapPath))
                {
                    string[] cols = (line ?? "").Split('\t');
                    if (cols.Length >= 4 && String.Equals(cols[0], "ios_app", StringComparison.OrdinalIgnoreCase))
                    {
                        list.Add(new KnownUserApp
                        {
                            BundleId = cols[1].Trim(),
                            Executable = cols[2].Trim(),
                            Name = cols[3].Trim(),
                            Version = cols.Length >= 5 ? cols[4].Trim() : ""
                        });
                    }
                }
            }
            catch { }
            return list;
        }

        internal static void BuildIosAiAnalysisLogWithProcessMap(
            string sourceSyslogPath,
            string destinationPath,
            IEnumerable<string> headerMetadata,
            string deviceName,
            string osVersion,
            string targetBundleId,
            string targetAppName,
            string targetExecutable,
            string targetAppVersion,
            DateTime sessionStart,
            DateTime sessionEnd,
            DateTime defectTime,
            int radiusSeconds,
            IosDiagnosticsBundle diagnostics,
            string processMapPath)
        {
            string bundleId = (targetBundleId ?? "").Trim();
            string appName = (targetAppName ?? "").Trim();
            string executable = (targetExecutable ?? "").Trim();
            string appVersion = (targetAppVersion ?? "").Trim();
            string resolvedOsVersion = (osVersion ?? "").Trim();

            if (diagnostics != null)
            {
                if (resolvedOsVersion.Length == 0 && !String.IsNullOrWhiteSpace(diagnostics.DeviceOsVersion))
                    resolvedOsVersion = diagnostics.DeviceOsVersion.Trim();
                if (bundleId.Length == 0) bundleId = diagnostics.TargetBundleId ?? "";
                if (executable.Length == 0) executable = diagnostics.TargetExecutable ?? "";
                if (appName.Length == 0) appName = diagnostics.TargetAppName ?? "";
                if (appVersion.Length == 0) appVersion = diagnostics.TargetAppVersion ?? "";
            }

            List<KnownUserApp> knownUserApps = ReadKnownUserApps(processMapPath);
            HashSet<string> knownUserExecs = new HashSet<string>(
                knownUserApps.Select(a => a.Executable).Where(e => e.Length > 0),
                StringComparer.OrdinalIgnoreCase);

            // 操作前置窗口向前看 60s（帮助 AI 还原完整操作路径），缺陷聚焦窗为 [defect - radius, defect + radius]
            DateTime timelineStart = defectTime.AddSeconds(-Math.Max(60, radiusSeconds * 2));
            if (timelineStart < sessionStart) timelineStart = sessionStart;
            DateTime timelineEnd = defectTime.AddSeconds(Math.Max(15, radiusSeconds));
            if (timelineEnd > sessionEnd.AddSeconds(2)) timelineEnd = sessionEnd.AddSeconds(2);

            DateTime focusStart = defectTime.AddSeconds(-Math.Max(15, radiusSeconds));
            if (focusStart < sessionStart) focusStart = sessionStart;
            DateTime focusEnd = defectTime.AddSeconds(Math.Max(10, radiusSeconds));
            if (focusEnd > sessionEnd.AddSeconds(2)) focusEnd = sessionEnd.AddSeconds(2);

            // 1. 解析 syslog（按时间窗读取、拼接多行续行/堆栈、清除历史漏网系统噪音并识别目标应用 PID）
            List<SyslogEntry> syslogEntries = new List<SyslogEntry>();
            HashSet<string> targetPids = new HashSet<string>(StringComparer.Ordinal);
            int totalSyslogScanned = 0;
            int noisySkipped = 0;

            if (!String.IsNullOrWhiteSpace(sourceSyslogPath) && File.Exists(sourceSyslogPath))
            {
                SyslogEntry lastKeptEntry = null;
                foreach (string rawLine in File.ReadLines(sourceSyslogPath))
                {
                    if (String.IsNullOrWhiteSpace(rawLine) || rawLine.StartsWith("#", StringComparison.Ordinal)) continue;
                    totalSyslogScanned++;
                    Match m = PrefixedSyslogPattern.Match(rawLine);
                    if (!m.Success)
                    {
                        // 保留多行 syslog 续行（例如 NSException 堆栈、多行报错详情），拼接到上一条有效条目
                        if (lastKeptEntry != null)
                        {
                            Match cont = PrefixedContinuationPattern.Match(rawLine);
                            string text = cont.Success ? cont.Groups["rest"].Value.Trim() : rawLine.Trim();
                            if (text.Length > 0 && lastKeptEntry.Message.Length < 2400)
                                lastKeptEntry.Message += " " + text;
                        }
                        continue;
                    }
                    DateTime pcTime;
                    if (!LogcatTimeFilter.TryParse(m.Groups["pc"].Value + " ", sessionEnd, out pcTime))
                    {
                        lastKeptEntry = null;
                        continue;
                    }
                    if (pcTime < timelineStart || pcTime > timelineEnd)
                    {
                        lastKeptEntry = null;
                        continue;
                    }

                    string proc = m.Groups["proc"].Value;
                    string subsys = m.Groups["subsys"].Value;
                    string pid = m.Groups["pid"].Value;
                    string level = m.Groups["level"].Value;
                    string msg = m.Groups["msg"].Value;

                    bool isTargetProc = MatchesTargetProcess(proc, executable, bundleId, appName);
                    bool isKnownUserProc = knownUserExecs.Contains(proc);
                    if (isTargetProc && pid.Length > 0) targetPids.Add(pid);

                    if (!isTargetProc && !isKnownUserProc &&
                        msg.IndexOf("neewer", StringComparison.OrdinalIgnoreCase) < 0 &&
                        IsSystemNoiseLine(proc, subsys, level, msg))
                    {
                        noisySkipped++;
                        lastKeptEntry = null;
                        continue;
                    }

                    lastKeptEntry = new SyslogEntry
                    {
                        PcTime = pcTime,
                        Process = proc,
                        Subsystem = subsys,
                        Pid = pid,
                        Level = level,
                        Message = msg,
                        RawLine = rawLine
                    };
                    syslogEntries.Add(lastKeptEntry);
                }
            }

            // 若模板名未匹配到目标 App，尝试从本段会话中活跃出现的第三方用户 App 自动推断
            bool targetAutoInferred = false;
            if (bundleId.Length == 0 && executable.Length == 0 && knownUserApps.Count > 0)
            {
                KnownUserApp best = null;
                int bestScore = 0;
                foreach (KnownUserApp candidate in knownUserApps)
                {
                    if (String.Equals(candidate.BundleId, "com.apple.TestFlight", StringComparison.OrdinalIgnoreCase)) continue;
                    int score = 0;
                    foreach (SyslogEntry e in syslogEntries)
                    {
                        if (MatchesTargetProcess(e.Process, candidate.Executable, candidate.BundleId, candidate.Name)) score += 3;
                        else if (MentionsTarget(e.Message, candidate.Executable, candidate.BundleId, null)) score += 1;
                    }
                    if (score > bestScore)
                    {
                        bestScore = score;
                        best = candidate;
                    }
                }
                if (best != null && bestScore > 0)
                {
                    bundleId = best.BundleId;
                    executable = best.Executable;
                    appName = best.Name;
                    if (appVersion.Length == 0) appVersion = best.Version;
                    targetAutoInferred = true;
                    foreach (SyslogEntry e in syslogEntries)
                    {
                        if (MatchesTargetProcess(e.Process, executable, bundleId, appName) && e.Pid.Length > 0)
                            targetPids.Add(e.Pid);
                    }
                }
            }

            // 2. 解析 App 沙盒业务日志（CocoaLumberjack 等未脱敏日志，并自动对齐设备时区/时钟偏差到 PC 时间）
            List<SandboxEntry> sandboxEntries = ParseSandboxLogs(diagnostics, timelineStart, timelineEnd);

            // 3. 构造【用户操作与状态时间线】
            List<string> timelineLines = BuildActionTimeline(
                sandboxEntries, syslogEntries, executable, bundleId, appName, targetPids, knownUserApps);

            // 4. 构造【指定应用报错与崩溃聚合】
            List<ErrorGroup> errorGroups = AggregateErrors(
                sandboxEntries, syslogEntries, executable, bundleId, appName, targetPids, knownUserApps);

            // 5. 构造【缺陷时间窗精简日志】
            List<string> focusedSandboxLines = BuildFocusedSandboxLines(sandboxEntries, focusStart, focusEnd);
            List<string> focusedSyslogLines = BuildFocusedSyslogLines(
                syslogEntries, executable, bundleId, appName, targetPids, knownUserApps, focusStart, focusEnd);

            // 6. 写出四段式 AI 分析日志
            StringBuilder doc = new StringBuilder(32768);
            foreach (string meta in headerMetadata ?? Enumerable.Empty<string>())
                doc.AppendLine("# " + meta);
            doc.AppendLine();

            doc.AppendLine("=== [1] iOS 设备与目标应用画像 ===");
            doc.AppendLine("Platform: iOS");
            if (!String.IsNullOrWhiteSpace(deviceName)) doc.AppendLine("Device: " + deviceName);
            if (!String.IsNullOrWhiteSpace(resolvedOsVersion)) doc.AppendLine("OS: " + resolvedOsVersion);
            doc.AppendLine("Target App: " + (appName.Length > 0 ? appName : "未锁定单一应用（按已装第三方应用聚合）") +
                (targetAutoInferred ? " [auto-inferred]" : "") +
                (bundleId.Length > 0 ? " | BundleID=" + bundleId : "") +
                (executable.Length > 0 ? " | Process=" + executable : "") +
                (appVersion.Length > 0 ? " | Version=" + appVersion : ""));
            doc.AppendLine("Observed Target PIDs: " + (targetPids.Count > 0 ? String.Join(", ", targetPids.ToArray()) : "none"));
            doc.AppendLine("Defect Time: " + defectTime.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) +
                " | Timeline Window: " + timelineStart.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + ".." +
                timelineEnd.ToString("HH:mm:ss", CultureInfo.InvariantCulture) +
                " | Focus Window: " + focusStart.ToString("HH:mm:ss", CultureInfo.InvariantCulture) + ".." +
                focusEnd.ToString("HH:mm:ss", CultureInfo.InvariantCulture));
            int sandboxCount = diagnostics == null ? 0 : diagnostics.SandboxLogs.Count;
            int crashCount = diagnostics == null ? 0 : diagnostics.CrashDigests.Count;
            int totalErrors = errorGroups.Sum(g => g.Count);
            doc.AppendLine("Sources: syslog(scanned=" + totalSyslogScanned + ", denoised=" + noisySkipped + ", kept=" + syslogEntries.Count + ")" +
                " | app_sandbox_logs=" + sandboxCount + " (matched_entries=" + sandboxEntries.Count + ")" +
                " | crash_reports=" + crashCount +
                " | aggregated_errors=" + totalErrors + " (" + errorGroups.Count + " unique)");
            if (diagnostics != null && diagnostics.Notes.Count > 0)
            {
                foreach (string note in diagnostics.Notes) doc.AppendLine("Note: " + note);
            }
            doc.AppendLine();

            doc.AppendLine("=== [2] 用户操作与系统状态时间线（按时间顺序，便于结合录屏还原操作步骤） ===");
            if (timelineLines.Count == 0)
            {
                doc.AppendLine("(本时间窗内未捕获到显著操作或状态变更事件，请重点结合缺陷录屏画面判断操作路径)");
            }
            else
            {
                foreach (string line in timelineLines) doc.AppendLine(line);
            }
            doc.AppendLine();

            doc.AppendLine("=== [3] 目标应用报错与崩溃聚合 ===");
            if (diagnostics != null && diagnostics.CrashDigests.Count > 0)
            {
                doc.AppendLine("-- 设备崩溃/OOM报告 (.ips) --");
                foreach (IosCrashDigest crash in diagnostics.CrashDigests)
                {
                    doc.AppendLine(crash.Summary);
                    doc.AppendLine();
                }
            }
            if (errorGroups.Count == 0)
            {
                doc.AppendLine("(在目标应用及关联系统进程中未发现显式 Error/Fault/超时/异常日志)");
            }
            else
            {
                foreach (ErrorGroup g in errorGroups)
                {
                    string range = g.Count > 1
                        ? g.FirstTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) + ".." +
                          g.LastTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture)
                        : g.FirstTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture);
                    doc.AppendLine(String.Format(CultureInfo.InvariantCulture,
                        "[x{0} | {1} | {2}] {3}", g.Count, range, g.Source, g.Sample));
                }
            }
            doc.AppendLine();

            doc.AppendLine("=== [4] 缺陷时间窗目标应用精简日志 ===");
            if (focusedSandboxLines.Count > 0)
            {
                doc.AppendLine("-- [4A] App 沙盒业务日志（无 <private> 脱敏，含接口/蓝牙/业务状态） --");
                foreach (string line in focusedSandboxLines)
                {
                    if (doc.Length + line.Length + 4 > MaxTotalOutputChars) break;
                    doc.AppendLine(line);
                }
                doc.AppendLine();
            }
            if (focusedSyslogLines.Count > 0)
            {
                doc.AppendLine("-- [4B] iOS Syslog 目标应用及关联系统事件 --");
                foreach (string line in focusedSyslogLines)
                {
                    if (doc.Length + line.Length + 4 > MaxTotalOutputChars) break;
                    doc.AppendLine(line);
                }
            }
            if (focusedSandboxLines.Count == 0 && focusedSyslogLines.Count == 0)
            {
                doc.AppendLine("(缺陷聚焦时间窗内未匹配到目标应用日志；可能是 App 未在前台运行或全部参数被系统脱敏)");
            }

            File.WriteAllText(destinationPath, doc.ToString(), new UTF8Encoding(false));
        }

        private static List<SandboxEntry> ParseSandboxLogs(IosDiagnosticsBundle diagnostics,
            DateTime timelineStart, DateTime timelineEnd)
        {
            List<SandboxEntry> result = new List<SandboxEntry>();
            if (diagnostics == null || diagnostics.SandboxLogs == null || diagnostics.SandboxLogs.Count == 0)
                return result;

            // CocoaLumberjack 日志内部时间通常是设备 UTC 时间（文件名也是 UTC），而 st_mtime 是设备本地时间。
            // 通过比较每份文件末行时间与 st_mtime 的小时差自动判断文件是 UTC 还是设备本地时间，再映射到 PC 本地时间！
            TimeSpan offsetFromPc = diagnostics.HasDeviceClock ? diagnostics.DeviceUtcOffsetFromPc : TimeSpan.Zero;
            TimeSpan devTz = diagnostics.DeviceTimezoneOffset;

            foreach (IosSandboxLogChunk chunk in diagnostics.SandboxLogs)
            {
                if (String.IsNullOrWhiteSpace(chunk.Content)) continue;
                string[] rawLines = chunk.Content.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                List<SandboxEntry> fileEntries = new List<SandboxEntry>();
                SandboxEntry current = null;
                DateTime lastParsedRaw = DateTime.MinValue;

                foreach (string rawLine in rawLines)
                {
                    Match m = SandboxTimestampPattern.Match(rawLine);
                    if (m.Success)
                    {
                        DateTime parsed;
                        int y = Int32.Parse(m.Groups["y"].Value, CultureInfo.InvariantCulture);
                        int mo = Int32.Parse(m.Groups["mo"].Value, CultureInfo.InvariantCulture);
                        int d = Int32.Parse(m.Groups["d"].Value, CultureInfo.InvariantCulture);
                        int h = Int32.Parse(m.Groups["h"].Value, CultureInfo.InvariantCulture);
                        int mi = Int32.Parse(m.Groups["mi"].Value, CultureInfo.InvariantCulture);
                        int s = Int32.Parse(m.Groups["s"].Value, CultureInfo.InvariantCulture);
                        int ms = 0;
                        if (m.Groups["ms"].Success) Int32.TryParse(m.Groups["ms"].Value.PadRight(3, '0'), out ms);
                        try { parsed = new DateTime(y, mo, d, h, mi, s, ms, DateTimeKind.Unspecified); }
                        catch { continue; }
                        lastParsedRaw = parsed;
                        string rest = m.Groups["rest"].Value.Trim();
                        string category = "";
                        string body = rest;
                        int dash = rest.IndexOf(" - ", StringComparison.Ordinal);
                        if (dash > 0 && dash <= 32)
                        {
                            category = rest.Substring(0, dash).Trim();
                            body = rest.Substring(dash + 3).Trim();
                        }
                        current = new SandboxEntry
                        {
                            PcTime = parsed,
                            HasTime = true,
                            Category = category,
                            Message = body
                        };
                        fileEntries.Add(current);
                    }
                    else if (current != null)
                    {
                        string cont = rawLine.Trim();
                        if (cont.StartsWith("log.net", StringComparison.OrdinalIgnoreCase))
                            cont = cont.Substring(7).Trim();
                        if (cont.Length > 0)
                        {
                            if (current.Message.Length < 4000)
                                current.Message += " " + cont;
                        }
                    }
                }

                // 自动判定该文件内部时间戳是设备 UTC 还是设备本地时间，然后换算为 PC 本地时间
                bool fileIsUtc = false;
                if (lastParsedRaw != DateTime.MinValue && chunk.ModifiedDeviceLocal != DateTime.MinValue)
                {
                    double diffAsLocal = Math.Abs((chunk.ModifiedDeviceLocal - lastParsedRaw).TotalMinutes);
                    double diffAsUtc = Math.Abs((chunk.ModifiedDeviceLocal - (lastParsedRaw + devTz)).TotalMinutes);
                    fileIsUtc = diffAsUtc < diffAsLocal;
                }

                foreach (SandboxEntry entry in fileEntries)
                {
                    DateTime entryDeviceUtc = fileIsUtc
                        ? DateTime.SpecifyKind(entry.PcTime, DateTimeKind.Utc)
                        : DateTime.SpecifyKind(entry.PcTime - devTz, DateTimeKind.Utc);
                    DateTime pcLocal = (entryDeviceUtc - offsetFromPc).ToLocalTime();
                    entry.PcTime = pcLocal;
                    if (pcLocal >= timelineStart.AddSeconds(-10) && pcLocal <= timelineEnd.AddSeconds(10))
                    {
                        result.Add(entry);
                    }
                }
            }

            return result.OrderBy(item => item.PcTime).ToList();
        }

        private static bool MatchesAnyKnownUserApp(string proc, List<KnownUserApp> knownUserApps)
        {
            if (knownUserApps == null || knownUserApps.Count == 0 || String.IsNullOrWhiteSpace(proc)) return false;
            foreach (KnownUserApp app in knownUserApps)
            {
                if (MatchesTargetProcess(proc, app.Executable, app.BundleId, app.Name))
                    return true;
            }
            return false;
        }

        private static bool MentionsAnyKnownUserApp(string message, List<KnownUserApp> knownUserApps)
        {
            if (knownUserApps == null || knownUserApps.Count == 0 || String.IsNullOrWhiteSpace(message)) return false;
            foreach (KnownUserApp app in knownUserApps)
            {
                if (MentionsTarget(message, app.Executable, app.BundleId, null))
                    return true;
            }
            return false;
        }

        private static List<string> BuildActionTimeline(
            List<SandboxEntry> sandboxEntries,
            List<SyslogEntry> syslogEntries,
            string executable,
            string bundleId,
            string appName,
            HashSet<string> targetPids,
            List<KnownUserApp> knownUserApps)
        {
            List<KeyValuePair<DateTime, string>> events = new List<KeyValuePair<DateTime, string>>();
            bool hasSingleTarget = executable.Length > 0 || bundleId.Length > 0 || targetPids.Count > 0;

            // A) 来自 App 沙盒业务日志的高语义事件（接口请求/结果、BLE 发现/连接/失败、设备状态、页面/点击）
            foreach (SandboxEntry entry in sandboxEntries)
            {
                string compact = CompactSandboxMessage(entry.Category, entry.Message);
                if (String.IsNullOrWhiteSpace(compact)) continue;
                bool isInteresting =
                    entry.Category.IndexOf("net", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    entry.Category.IndexOf("ble", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    entry.Category.IndexOf("dev", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    entry.Category.IndexOf("ui", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    entry.Category.IndexOf("page", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    entry.Category.IndexOf("action", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    ErrorSignalPattern.IsMatch(entry.Message);
                if (!isInteresting) continue;
                string tag = entry.Category.Length > 0 ? "App/" + entry.Category : "App";
                events.Add(new KeyValuePair<DateTime, string>(
                    entry.PcTime,
                    entry.PcTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) + " [" + tag + "] " + compact));
            }

            // B) 来自 syslog 的应用生命周期、权限、蓝牙、网络和目标应用关键动作
            foreach (SyslogEntry entry in syslogEntries)
            {
                bool isTarget = hasSingleTarget
                    ? (MatchesTargetProcess(entry.Process, executable, bundleId, appName) ||
                       (entry.Pid.Length > 0 && targetPids.Contains(entry.Pid)))
                    : MatchesAnyKnownUserApp(entry.Process, knownUserApps);
                bool mentionsTarget = hasSingleTarget
                    ? MentionsTarget(entry.Message, executable, bundleId, targetPids)
                    : MentionsAnyKnownUserApp(entry.Message, knownUserApps);

                string label = null;
                if (isTarget)
                {
                    if (entry.Level == "Error" || entry.Level == "Fault" ||
                        ErrorSignalPattern.IsMatch(entry.Message) ||
                        Regex.IsMatch(entry.Message, @"(?i)(viewDidAppear|viewWillAppear|didFinishLaunching|applicationDidBecomeActive|applicationWillResignActive|sceneDidActivate|CentralManager|Peripheral|connect|disconnect|click|tap|button|pushViewController|present|URLSession|request|response)"))
                    {
                        label = "Syslog/" + entry.Process;
                    }
                }
                else if (mentionsTarget &&
                    (String.Equals(entry.Process, "SpringBoard", StringComparison.OrdinalIgnoreCase) ||
                     String.Equals(entry.Process, "runningboardd", StringComparison.OrdinalIgnoreCase) ||
                     String.Equals(entry.Process, "bluetoothd", StringComparison.OrdinalIgnoreCase) ||
                     String.Equals(entry.Process, "tccd", StringComparison.OrdinalIgnoreCase) ||
                     String.Equals(entry.Process, "ReportCrash", StringComparison.OrdinalIgnoreCase)))
                {
                    if (SpringBoardKeepPattern.IsMatch(entry.Message) ||
                        TccKeepPattern.IsMatch(entry.Message) ||
                        BluetoothKeepPattern.IsMatch(entry.Message) ||
                        IsRealJetsamOrCrash(entry.Process, entry.Level, entry.Message))
                    {
                        label = "System/" + entry.Process;
                    }
                }
                else if (String.Equals(entry.Process, "backboardd", StringComparison.OrdinalIgnoreCase) &&
                    !IsSystemNoiseLine(entry.Process, entry.Subsystem, entry.Level, entry.Message))
                {
                    label = "Device/Screen";
                }
                else if (String.Equals(entry.Process, "wifid", StringComparison.OrdinalIgnoreCase) &&
                    !IsSystemNoiseLine(entry.Process, entry.Subsystem, entry.Level, entry.Message))
                {
                    label = "Device/WiFi";
                }

                if (label != null)
                {
                    string text = CompactGenericMessage(entry.Message, 220);
                    events.Add(new KeyValuePair<DateTime, string>(
                        entry.PcTime,
                        entry.PcTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) + " [" + label + "] " + text));
                }
            }

            // 稳定按时间排序（保留同毫秒事件的原始顺序）并按规范化签名折叠连续重复项
            events = events.OrderBy(item => item.Key).ToList();

            List<string> collapsed = new List<string>();
            string lastSig = "";
            int repeatCount = 0;
            foreach (KeyValuePair<DateTime, string> item in events)
            {
                string body = item.Value.Length > 13 ? item.Value.Substring(13) : item.Value;
                string sig = body.StartsWith("[App/", StringComparison.Ordinal) ? body : NormalizeErrorSignature(body);
                if (String.Equals(sig, lastSig, StringComparison.Ordinal))
                {
                    repeatCount++;
                    continue;
                }
                if (repeatCount > 0 && collapsed.Count > 0)
                {
                    collapsed[collapsed.Count - 1] += " (连续重复 x" + (repeatCount + 1) + ")";
                    repeatCount = 0;
                }
                collapsed.Add(item.Value);
                lastSig = sig;
            }
            if (repeatCount > 0 && collapsed.Count > 0)
                collapsed[collapsed.Count - 1] += " (连续重复 x" + (repeatCount + 1) + ")";

            if (collapsed.Count > MaxTimelineEvents)
                return collapsed.Skip(collapsed.Count - MaxTimelineEvents).ToList();
            return collapsed;
        }

        private static List<ErrorGroup> AggregateErrors(
            List<SandboxEntry> sandboxEntries,
            List<SyslogEntry> syslogEntries,
            string executable,
            string bundleId,
            string appName,
            HashSet<string> targetPids,
            List<KnownUserApp> knownUserApps)
        {
            Dictionary<string, ErrorGroup> map = new Dictionary<string, ErrorGroup>(StringComparer.Ordinal);
            bool hasSingleTarget = executable.Length > 0 || bundleId.Length > 0 || targetPids.Count > 0;

            Action<string, DateTime, string> record = delegate(string source, DateTime time, string text)
            {
                string cleaned = CompactGenericMessage(text, 260);
                if (cleaned.Length == 0) return;
                string sig = source + "|" + NormalizeErrorSignature(cleaned);
                ErrorGroup group;
                if (!map.TryGetValue(sig, out group))
                {
                    group = new ErrorGroup
                    {
                        Signature = sig,
                        Source = source,
                        FirstTime = time,
                        LastTime = time,
                        Count = 1,
                        Sample = cleaned
                    };
                    map[sig] = group;
                }
                else
                {
                    group.Count++;
                    if (time < group.FirstTime) group.FirstTime = time;
                    if (time > group.LastTime) group.LastTime = time;
                }
            };

            foreach (SandboxEntry entry in sandboxEntries)
            {
                if (!IsSandboxError(entry.Message)) continue;
                string src = entry.Category.Length > 0 ? "App/" + entry.Category : "App";
                record(src, entry.PcTime, CompactSandboxMessage(entry.Category, entry.Message));
            }

            foreach (SyslogEntry entry in syslogEntries)
            {
                bool isTarget = hasSingleTarget
                    ? (MatchesTargetProcess(entry.Process, executable, bundleId, appName) ||
                       (entry.Pid.Length > 0 && targetPids.Contains(entry.Pid)))
                    : MatchesAnyKnownUserApp(entry.Process, knownUserApps);
                bool mentionsTarget = hasSingleTarget
                    ? MentionsTarget(entry.Message, executable, bundleId, targetPids)
                    : MentionsAnyKnownUserApp(entry.Message, knownUserApps);
                bool isCrash = IsRealJetsamOrCrash(entry.Process, entry.Level, entry.Message);
                if (!isTarget && !mentionsTarget && !isCrash) continue;
                bool isErr = isCrash ||
                    String.Equals(entry.Level, "Error", StringComparison.OrdinalIgnoreCase) ||
                    ErrorSignalPattern.IsMatch(entry.Message);
                if (!isErr) continue;
                string src = entry.Process + (entry.Subsystem.Length > 0 ? "(" + entry.Subsystem + ")" : "") + "<" + entry.Level + ">";
                record(src, entry.PcTime, entry.Message);
            }

            return map.Values
                .OrderByDescending(g => g.Source.StartsWith("App/", StringComparison.Ordinal) ? 1 : 0)
                .ThenByDescending(g => g.Count)
                .ThenByDescending(g => g.LastTime)
                .Take(MaxErrorGroups)
                .ToList();
        }

        private static List<string> BuildFocusedSandboxLines(List<SandboxEntry> entries, DateTime focusStart, DateTime focusEnd)
        {
            List<string> raw = new List<string>();
            foreach (SandboxEntry entry in entries)
            {
                if (entry.PcTime < focusStart || entry.PcTime > focusEnd) continue;
                string compact = CompactSandboxMessage(entry.Category, entry.Message);
                if (compact.Length == 0) continue;
                string line = entry.PcTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) + " " +
                    (entry.Category.Length > 0 ? "[" + entry.Category + "] " : "") + compact;
                raw.Add(line);
            }
            return FoldAndCapLines(raw, MaxFocusedSandboxLines);
        }

        private static List<string> BuildFocusedSyslogLines(
            List<SyslogEntry> entries,
            string executable,
            string bundleId,
            string appName,
            HashSet<string> targetPids,
            List<KnownUserApp> knownUserApps,
            DateTime focusStart,
            DateTime focusEnd)
        {
            List<string> raw = new List<string>();
            bool hasSingleTarget = executable.Length > 0 || bundleId.Length > 0 || targetPids.Count > 0;
            bool hasKnownUsers = knownUserApps != null && knownUserApps.Count > 0;
            foreach (SyslogEntry entry in entries)
            {
                if (entry.PcTime < focusStart || entry.PcTime > focusEnd) continue;
                bool isTarget = hasSingleTarget
                    ? (MatchesTargetProcess(entry.Process, executable, bundleId, appName) ||
                       (entry.Pid.Length > 0 && targetPids.Contains(entry.Pid)))
                    : MatchesAnyKnownUserApp(entry.Process, knownUserApps);
                bool mentionsTarget = hasSingleTarget
                    ? MentionsTarget(entry.Message, executable, bundleId, targetPids)
                    : MentionsAnyKnownUserApp(entry.Message, knownUserApps);
                bool isCriticalSystem = IsRealJetsamOrCrash(entry.Process, entry.Level, entry.Message);

                if ((hasSingleTarget || hasKnownUsers) && !isTarget && !mentionsTarget && !isCriticalSystem) continue;
                if (!isTarget && !isCriticalSystem && IsSystemNoiseLine(entry.Process, entry.Subsystem, entry.Level, entry.Message)) continue;

                string compact = CompactGenericMessage(entry.Message, 280);
                string line = entry.PcTime.ToString("HH:mm:ss.fff", CultureInfo.InvariantCulture) + " " +
                    entry.Process + (entry.Subsystem.Length > 0 ? "(" + entry.Subsystem + ")" : "") +
                    "[" + entry.Pid + "] <" + entry.Level + ">: " + compact;
                raw.Add(line);
            }
            return FoldAndCapLines(raw, MaxFocusedSyslogLines);
        }

        private static List<string> FoldAndCapLines(List<string> lines, int maxLines)
        {
            List<string> folded = new List<string>();
            string prevBody = "";
            int dup = 0;
            foreach (string line in lines)
            {
                string body = line.Length > 13 ? line.Substring(13) : line;
                if (String.Equals(body, prevBody, StringComparison.Ordinal))
                {
                    dup++;
                    continue;
                }
                if (dup > 0 && folded.Count > 0)
                {
                    folded[folded.Count - 1] += " (重复 x" + (dup + 1) + ")";
                    dup = 0;
                }
                folded.Add(line);
                prevBody = body;
            }
            if (dup > 0 && folded.Count > 0)
                folded[folded.Count - 1] += " (重复 x" + (dup + 1) + ")";
            if (folded.Count > maxLines)
                return folded.Skip(folded.Count - maxLines).ToList();
            return folded;
        }

        private static bool IsSandboxError(string message)
        {
            if (String.IsNullOrWhiteSpace(message)) return false;
            if (message.IndexOf("error=(null)", StringComparison.OrdinalIgnoreCase) >= 0 &&
                !Regex.IsMatch(message, @"(?i)(failed|errorCode\s*=\s*[1-9]|超时|失败|异常)"))
                return false;
            if (message.IndexOf("\"code\":\"0\"", StringComparison.Ordinal) >= 0 &&
                message.IndexOf("failed", StringComparison.OrdinalIgnoreCase) < 0 &&
                message.IndexOf("error", StringComparison.OrdinalIgnoreCase) < 0)
                return false;
            return ErrorSignalPattern.IsMatch(message);
        }

        private static string CompactSandboxMessage(string category, string message)
        {
            string text = RedactSensitive(message ?? "");
            if (text.Length == 0) return "";
            if (String.Equals(category, "log.net", StringComparison.OrdinalIgnoreCase) ||
                text.IndexOf("返回值{", StringComparison.Ordinal) >= 0 ||
                text.IndexOf("http://", StringComparison.OrdinalIgnoreCase) >= 0 ||
                text.IndexOf("https://", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                text = CompactEmbeddedJson(text);
            }
            return CompactGenericMessage(text, 340);
        }

        private static string CompactEmbeddedJson(string line)
        {
            int retIdx = line.IndexOf("返回值", StringComparison.Ordinal);
            if (retIdx < 0) return line;
            int jsonStart = line.IndexOf('{', retIdx);
            if (jsonStart < 0) return line;
            string json = line.Substring(jsonStart);
            if (json.Length <= 220) return line;

            List<string> important = new List<string>();
            foreach (Match f in Regex.Matches(json,
                @"(?i)""(?<k>traceId|code|status|error|errorCode|message|msg|success)""\s*:\s*(?:""(?<v>(?:\\.|[^""\\])*)""|(?<s>-?\d+(?:\.\d+)?|true|false|null))"))
            {
                string val = f.Groups["v"].Success ? f.Groups["v"].Value : f.Groups["s"].Value;
                if (val.Length > 80) val = val.Substring(0, 80) + "...";
                important.Add(f.Groups["k"].Value + "=" + val);
                if (important.Count >= 8) break;
            }
            string summary = "<JSON len=" + json.Length +
                (important.Count > 0 ? " " + String.Join(", ", important.ToArray()) : "") +
                " sha256=" + ShortHash(json) + ">";
            return line.Substring(0, jsonStart) + summary;
        }

        private static string CompactGenericMessage(string message, int maxLength)
        {
            string text = Regex.Replace(RedactSensitive(message ?? ""), @"\s+", " ").Trim();
            if (text.Length == 0) return "";
            text = HexPayloadPattern.Replace(text, delegate(Match m)
            {
                return "<HEX len=" + m.Value.Length + " sha256=" + ShortHash(m.Value) + ">";
            });
            return text.Length <= maxLength ? text : text.Substring(0, maxLength) + "...";
        }

        private static string RedactSensitive(string value)
        {
            return SensitiveFieldPattern.Replace(value ?? "", "$1[REDACTED]$3");
        }

        private static string NormalizeErrorSignature(string message)
        {
            string s = Regex.Replace(message ?? "", @"0x[0-9A-Fa-f]+", "0x*");
            s = Regex.Replace(s, @"[0-9A-Fa-f]{8,}", "*");
            s = Regex.Replace(s, @"\b\d+\b", "#");
            return s.Length <= 140 ? s : s.Substring(0, 140);
        }

        private static bool MatchesTargetProcess(string proc, string executable, string bundleId, string appName)
        {
            if (String.IsNullOrWhiteSpace(proc)) return false;
            if (!String.IsNullOrWhiteSpace(executable) &&
                String.Equals(proc, executable, StringComparison.OrdinalIgnoreCase))
                return true;
            if (!String.IsNullOrWhiteSpace(executable) &&
                proc.StartsWith(executable + ".", StringComparison.OrdinalIgnoreCase))
                return true;
            if (!String.IsNullOrWhiteSpace(bundleId))
            {
                string[] parts = bundleId.Split('.');
                string tail = parts.Length > 0 ? parts[parts.Length - 1] : "";
                if (tail.Length >= 4 && proc.IndexOf(tail, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            if (!String.IsNullOrWhiteSpace(appName))
            {
                string compactName = Regex.Replace(appName, @"\s+", "");
                if (compactName.Length >= 4 && proc.IndexOf(compactName, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            return false;
        }

        private static bool MentionsTarget(string message, string executable, string bundleId, HashSet<string> targetPids)
        {
            if (String.IsNullOrWhiteSpace(message)) return false;
            if (!String.IsNullOrWhiteSpace(bundleId) && message.IndexOf(bundleId, StringComparison.OrdinalIgnoreCase) >= 0)
                return true;
            if (!String.IsNullOrWhiteSpace(executable) && executable.Length >= 4 &&
                message.IndexOf(executable, StringComparison.OrdinalIgnoreCase) >= 0)
                return true;
            if (targetPids != null && targetPids.Count > 0)
            {
                foreach (string pid in targetPids)
                {
                    if (pid.Length >= 2 &&
                        (message.IndexOf("pid " + pid, StringComparison.OrdinalIgnoreCase) >= 0 ||
                         message.IndexOf("pid=" + pid, StringComparison.OrdinalIgnoreCase) >= 0 ||
                         message.IndexOf(":" + pid + "]", StringComparison.Ordinal) >= 0 ||
                         message.IndexOf("[" + pid + "]", StringComparison.Ordinal) >= 0))
                        return true;
                }
            }
            return false;
        }

        private static string ShortHash(string value)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(value ?? ""));
                return String.Concat(bytes.Take(4).Select(b => b.ToString("x2")).ToArray());
            }
        }

        private static string Preview(string text, int max)
        {
            string s = Regex.Replace(text ?? "", @"\s+", " ").Trim();
            return s.Length <= max ? s : s.Substring(0, max) + "...";
        }

        private static string GetStr(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToString(v) ?? "" : "";
        }

        private static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as Dictionary<string, object> : null;
        }

        private static object[] GetArr(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as object[] : null;
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            object v;
            int n;
            return d != null && d.TryGetValue(key, out v) && Int32.TryParse(Convert.ToString(v), out n) ? n : fallback;
        }

        private static long GetLong(Dictionary<string, object> d, string key, long fallback)
        {
            object v;
            long n;
            return d != null && d.TryGetValue(key, out v) && Int64.TryParse(Convert.ToString(v), out n) ? n : fallback;
        }
    }
}

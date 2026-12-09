using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace DeskFlow.Native
{
    /// <summary>
    /// 提供 logcat 日志时间过滤相关的命令构造与时间戳解析能力，确保仅采集任务开始后的日志。
    /// </summary>
    internal static class LogcatTimeFilter
    {
        private static readonly Regex TimestampPattern = new Regex(
            @"^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s+",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        // 将时间截断至毫秒精度，以匹配 logcat threadtime 输出格式，避免亚毫秒尾数导致边界比较误判。
        internal static DateTime Normalize(DateTime value)
        {
            return new DateTime(value.Ticks - value.Ticks % TimeSpan.TicksPerMillisecond, value.Kind);
        }

        /// <summary>
        /// 构造带 <c>-T</c> 起始时间过滤及可选 <c>--pid</c> 过滤的 logcat 命令，由设备端先做一轮过滤以减少无效历史日志传输。
        /// </summary>
        internal static string BuildCommand(DateTime startedAt, string processId)
        {
            string command = "logcat";
            if (!String.IsNullOrWhiteSpace(processId)) command += " --pid=" + processId;
            return command + " -v threadtime -T \"" +
                Normalize(startedAt).ToString("MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) + "\"";
        }

        internal static bool IsAtOrAfter(string line, DateTime startedAt)
        {
            DateTime timestamp;
            return TryParse(line, startedAt, out timestamp) && timestamp >= Normalize(startedAt);
        }

        /// <summary>
        /// 解析 logcat threadtime 行首时间戳（MM-dd HH:mm:ss.fff）；
        /// 由于日志行不含年份，需以参考时间的年份为基准并在时间差超过半年时自动修正跨年边界。
        /// </summary>
        internal static bool TryParse(string line, DateTime reference, out DateTime timestamp)
        {
            timestamp = DateTime.MinValue;
            Match match = TimestampPattern.Match(line ?? "");
            if (!match.Success) return false;
            try
            {
                DateTime boundary = Normalize(reference);
                timestamp = new DateTime(boundary.Year,
                    Int32.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture),
                    Int32.Parse(match.Groups[2].Value, CultureInfo.InvariantCulture),
                    Int32.Parse(match.Groups[3].Value, CultureInfo.InvariantCulture),
                    Int32.Parse(match.Groups[4].Value, CultureInfo.InvariantCulture),
                    Int32.Parse(match.Groups[5].Value, CultureInfo.InvariantCulture),
                    Int32.Parse(match.Groups[6].Value, CultureInfo.InvariantCulture), boundary.Kind);
                if (timestamp < boundary.AddMonths(-6)) timestamp = timestamp.AddYears(1);
                else if (timestamp > boundary.AddMonths(6)) timestamp = timestamp.AddYears(-1);
                return true;
            }
            catch
            {
                timestamp = DateTime.MinValue;
                return false;
            }
        }
    }
}

using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace DeskFlow.Native
{
    internal static class LogcatTimeFilter
    {
        private static readonly Regex TimestampPattern = new Regex(
            @"^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s+",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        internal static DateTime Normalize(DateTime value)
        {
            return new DateTime(value.Ticks - value.Ticks % TimeSpan.TicksPerMillisecond, value.Kind);
        }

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

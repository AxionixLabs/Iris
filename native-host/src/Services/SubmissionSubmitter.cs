using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;

namespace Iris.Native
{
    /// <summary>
    /// 提单发起人资料（仅来源于本地已缓存的禅道登录信息，不回退到设备名、指派人或系统用户名）。
    /// </summary>
    internal sealed class SubmissionSubmitterProfile
    {
        internal static readonly SubmissionSubmitterProfile Empty = new SubmissionSubmitterProfile("", "");

        internal string Name { get; private set; }
        internal string Account { get; private set; }

        internal SubmissionSubmitterProfile(string name, string account)
        {
            Name = SubmissionSubmitter.NormalizeField(name);
            Account = SubmissionSubmitter.NormalizeField(account);
        }
    }

    /// <summary>
    /// 单次提交任务冻结的发起人快照：用于同一 submissionId 网络超时重发时复用首次值（含省略状态）。
    /// </summary>
    internal sealed class SubmissionSubmitterSnapshot
    {
        internal static readonly SubmissionSubmitterSnapshot Disabled = new SubmissionSubmitterSnapshot(false, "", "", "");

        internal bool ReportEnabled { get; private set; }
        internal string Name { get; private set; }
        internal string Account { get; private set; }
        internal string Os { get; private set; }

        internal SubmissionSubmitterSnapshot(bool reportEnabled, string name, string account, string os = "")
        {
            ReportEnabled = reportEnabled;
            Name = reportEnabled ? SubmissionSubmitter.NormalizeField(name) : "";
            Account = reportEnabled ? SubmissionSubmitter.NormalizeField(account) : "";
            Os = reportEnabled ? SubmissionSubmitter.NormalizeOs(os) : "";
        }
    }

    /// <summary>
    /// 负责 AI 分析新建任务的发起人统计字段（submitterName / submitterAccount）标准化、按服务地址开关判定、
    /// 同 submissionId 重发快照复用及 multipart 表单写入。
    /// </summary>
    internal static class SubmissionSubmitter
    {
        internal const string NameField = "submitterName";
        internal const string AccountField = "submitterAccount";
        internal const string OsField = "os";
        private static readonly HashSet<string> AllowedOsValues = new HashSet<string>(
            new[] { "android", "ios", "windows", "macos", "linux", "other" },
            StringComparer.Ordinal);
        private const int MaxFieldLength = 128;
        private const int MaxCachedSubmissions = 512;

        private static readonly object CacheGate = new object();
        private static readonly Dictionary<string, SubmissionSubmitterSnapshot> SnapshotCache =
            new Dictionary<string, SubmissionSubmitterSnapshot>(StringComparer.Ordinal);
        private static readonly Queue<string> SnapshotOrder = new Queue<string>();

        internal static string NormalizeField(string value)
        {
            string trimmed = (value ?? "").Trim();
            if (trimmed.Length == 0) return "";
            if (trimmed.Length > MaxFieldLength) trimmed = trimmed.Substring(0, MaxFieldLength).Trim();
            if (trimmed.Length == 0) return "";
            if (trimmed.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0) return "";
            if (String.Equals(trimmed, "null", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(trimmed, "undefined", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(trimmed, "未知用户", StringComparison.Ordinal))
                return "";
            return trimmed;
        }

        internal static string NormalizeOs(string value)
        {
            string trimmed = (value ?? "").Trim().ToLowerInvariant();
            if (trimmed.Length == 0) return "";
            if (trimmed.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0) return "";
            if (AllowedOsValues.Contains(trimmed)) return trimmed;
            if (trimmed == "osx" || trimmed == "mac" || trimmed == "darwin") return "macos";
            if (trimmed == "win" || trimmed == "win32" || trimmed == "win64") return "windows";
            return "other";
        }

        internal static string NormalizeEndpointKey(string endpoint)
        {
            string trimmed = (endpoint ?? "").Trim();
            if (trimmed.Length == 0) return "";
            Uri uri;
            if (!Uri.TryCreate(trimmed, UriKind.Absolute, out uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                return "";
            return uri.GetLeftPart(UriPartial.Path).TrimEnd('/').ToLowerInvariant();
        }

        internal static string[] NormalizeEndpointList(object raw)
        {
            IEnumerable sequence = raw as IEnumerable;
            if (sequence == null || raw is string) return new string[0];
            List<string> result = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (object item in sequence)
            {
                string rawText = item == null ? "" : Convert.ToString(item).Trim();
                string normalized = String.Equals(rawText, "*", StringComparison.Ordinal)
                    ? "*"
                    : NormalizeEndpointKey(rawText);
                if (normalized.Length == 0 || !seen.Add(normalized)) continue;
                result.Add(normalized);
                if (result.Count >= 20) break;
            }
            return result.ToArray();
        }

        internal static bool ShouldReportForEndpoint(string endpoint, IEnumerable<string> configuredEndpoints)
        {
            string normalizedTarget = NormalizeEndpointKey(endpoint);
            if (normalizedTarget.Length == 0) return false;

            string envOverride = (Environment.GetEnvironmentVariable("IRIS_SUBMITTER_STATS_ENDPOINTS") ?? "").Trim();
            if (envOverride.Length > 0)
            {
                if (String.Equals(envOverride, "*", StringComparison.Ordinal) ||
                    String.Equals(envOverride, "all", StringComparison.OrdinalIgnoreCase))
                    return true;
                if (String.Equals(envOverride, "none", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(envOverride, "off", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(envOverride, "false", StringComparison.OrdinalIgnoreCase))
                    return false;
                string[] envItems = envOverride.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries);
                return MatchesAnyEndpoint(normalizedTarget, envItems);
            }

            if (configuredEndpoints == null) return false;
            return MatchesAnyEndpoint(normalizedTarget, configuredEndpoints);
        }

        internal static SubmissionSubmitterSnapshot ResolveForSubmission(string submissionId, string endpoint,
            SubmissionSubmitterProfile currentProfile, IEnumerable<string> configuredEndpoints)
        {
            return ResolveForSubmission(submissionId, endpoint, currentProfile, configuredEndpoints, "");
        }

        internal static SubmissionSubmitterSnapshot ResolveForSubmission(string submissionId, string endpoint,
            SubmissionSubmitterProfile currentProfile, IEnumerable<string> configuredEndpoints, string os)
        {
            string id = (submissionId ?? "").Trim();
            if (id.Length > 0)
            {
                lock (CacheGate)
                {
                    SubmissionSubmitterSnapshot cached;
                    if (SnapshotCache.TryGetValue(id, out cached))
                        return cached;
                }
            }

            bool enabled = ShouldReportForEndpoint(endpoint, configuredEndpoints);
            SubmissionSubmitterProfile safeProfile = currentProfile ?? SubmissionSubmitterProfile.Empty;
            SubmissionSubmitterSnapshot snapshot = enabled
                ? new SubmissionSubmitterSnapshot(true, safeProfile.Name, safeProfile.Account, os)
                : SubmissionSubmitterSnapshot.Disabled;

            if (id.Length > 0)
            {
                lock (CacheGate)
                {
                    SubmissionSubmitterSnapshot existing;
                    if (SnapshotCache.TryGetValue(id, out existing))
                        return existing;
                    SnapshotCache[id] = snapshot;
                    SnapshotOrder.Enqueue(id);
                    while (SnapshotOrder.Count > MaxCachedSubmissions)
                    {
                        string oldest = SnapshotOrder.Dequeue();
                        SnapshotCache.Remove(oldest);
                    }
                }
            }
            return snapshot;
        }

        internal static void AddFields(MultipartFormDataContent form, SubmissionSubmitterSnapshot snapshot)
        {
            if (form == null || snapshot == null || !snapshot.ReportEnabled) return;
            if (snapshot.Name.Length > 0 && !HasField(form, NameField))
                form.Add(new StringContent(snapshot.Name, Encoding.UTF8), NameField);
            if (snapshot.Account.Length > 0 && !HasField(form, AccountField))
                form.Add(new StringContent(snapshot.Account, Encoding.UTF8), AccountField);
            if (snapshot.Os.Length > 0 && !HasField(form, OsField))
                form.Add(new StringContent(snapshot.Os, Encoding.UTF8), OsField);
        }

        internal static void ClearCacheForTests()
        {
            lock (CacheGate)
            {
                SnapshotCache.Clear();
                SnapshotOrder.Clear();
            }
        }

        private static bool MatchesAnyEndpoint(string normalizedTarget, IEnumerable<string> candidates)
        {
            Uri targetUri;
            string targetOrigin = Uri.TryCreate(normalizedTarget, UriKind.Absolute, out targetUri)
                ? targetUri.GetLeftPart(UriPartial.Authority).ToLowerInvariant()
                : "";
            foreach (string rawCandidate in candidates)
            {
                string trimmed = (rawCandidate ?? "").Trim();
                if (trimmed.Length == 0) continue;
                if (String.Equals(trimmed, "*", StringComparison.Ordinal)) return true;
                string normalized = NormalizeEndpointKey(trimmed);
                if (normalized.Length == 0) continue;
                if (String.Equals(normalized, normalizedTarget, StringComparison.OrdinalIgnoreCase))
                    return true;
                // 若配置仅填写了服务源（如 http://192.168.2.82），也允许匹配其下的 /submissions 地址
                Uri candidateUri;
                if (targetOrigin.Length > 0 && Uri.TryCreate(normalized, UriKind.Absolute, out candidateUri) &&
                    String.IsNullOrEmpty(candidateUri.AbsolutePath.Trim('/')) &&
                    String.Equals(candidateUri.GetLeftPart(UriPartial.Authority), targetOrigin, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        private static bool HasField(MultipartFormDataContent form, string fieldName)
        {
            foreach (HttpContent part in form)
            {
                if (part == null || part.Headers == null || part.Headers.ContentDisposition == null) continue;
                string name = (part.Headers.ContentDisposition.Name ?? "").Trim().Trim('"');
                if (String.Equals(name, fieldName, StringComparison.Ordinal))
                    return true;
            }
            return false;
        }
    }
}

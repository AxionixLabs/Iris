using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    // 与独立更新器共享；所有日志落盘前必须先经过脱敏处理。
    /// <summary>
    /// 日志脱敏器：在诊断信息写入磁盘前移除口令、令牌、Cookie、私钥、JWT 及图片 Base64 等敏感内容。
    /// </summary>
    internal static class LogRedactor
    {
        private const string Hidden = "[REDACTED]";
        private const string SecretNames = @"(?:password|passwd|pwd|[\w-]*token|[\w-]*secret|[\w-]*credential|authorization|proxy-authorization|[\w-]*api[_-]?key|private[_-]?key|cookie|set-cookie|session[_-]?id|signature|sig|account|username|dingtalk_id)";
        private static readonly Regex Assignments = Pattern(
            @"(?<prefix>(?<![\w-])(?:[""']?" + SecretNames + @"[""']?)\s*[:=]\s*)(?<value>""(?:\\.|[^""\\])*""|'(?:\\.|[^'\\])*'|[^\s,;&}\]]+)");
        private static readonly Regex Arguments = Pattern(@"(?<prefix>--?" + SecretNames + @"\s+)(?:""[^""]*""|'[^']*'|\S+)");
        private static readonly Regex Authentication = Pattern(@"\b(Bearer|Basic)\s+[A-Za-z0-9+/=._~%-]+");
        private static readonly Regex Cookies = Pattern(@"(?m)(\b(?:Set-Cookie|Cookie)\s*:\s*)[^\r\n]*");
        private static readonly Regex XmlSecrets = Pattern(@"(?<open><(?<name>" + SecretNames + @")(?:\s[^>]*)?>)[\s\S]*?(?<close></\k<name>\s*>)");
        private static readonly Regex Urls = Pattern(@"\b(?:https?|wss?)://[^\s<>""']+");
        private static readonly Regex Query = Pattern(@"([?&])([^=&#]+)=([^&#]*)");
        private static readonly Regex Images = Pattern(@"data:[^\s;,""']*;base64,[A-Za-z0-9+/=\r\n]+");
        private static readonly Regex PrivateKeys = Pattern(@"-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----");
        private static readonly Regex Jwt = Pattern(@"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b");

        private static Regex Pattern(string value)
        {
            return new Regex(value, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromSeconds(1));
        }

        /// <summary>
        /// 判断字段名是否属于敏感键（如密码、令牌、鉴权头、账号或 Base64 图像数据）。
        /// </summary>
        internal static bool SensitiveKey(string key)
        {
            string name = Regex.Replace(key ?? "", "[^a-zA-Z0-9]", "").ToLowerInvariant();
            return name == "hardwareserial" || name == "imeis" || name.Contains("password") || name.Contains("passwd") || name == "pwd" ||
                name.Contains("token") || name.Contains("secret") || name.Contains("credential") ||
                name.Contains("authorization") || name.Contains("cookie") || name.EndsWith("apikey") ||
                name == "key" || name == "privatekey" || name == "sessionid" || name.EndsWith("signature") ||
                name == "sig" || name == "account" || name == "username" || name == "dingtalkid" ||
                name == "base64" || name.EndsWith("base64") || name == "imagedata";
        }

        /// <summary>
        /// 递归清洗字典、集合、异常与字符串中的敏感字段；剪贴板场景下同时屏蔽正文内容。
        /// </summary>
        internal static object Sanitize(object value, bool clipboard = false)
        {
            if (value == null) return null;
            string text = value as string;
            if (text != null) return Redact(text);
            Exception exception = value as Exception;
            if (exception != null) return Redact(exception.ToString());
            IDictionary dictionary = value as IDictionary;
            if (dictionary != null)
            {
                Dictionary<string, object> result = new Dictionary<string, object>();
                foreach (DictionaryEntry item in dictionary)
                {
                    string key = Convert.ToString(item.Key);
                    bool privateContent = clipboard && (key == "text" || key == "content" || key == "preview" || key == "html");
                    result[key] = SensitiveKey(key) || privateContent ? Hidden : Sanitize(item.Value, clipboard);
                }
                return result;
            }
            IEnumerable values = value as IEnumerable;
            if (values != null)
            {
                List<object> result = new List<object>();
                foreach (object item in values) result.Add(Sanitize(item, clipboard));
                return result;
            }
            return value;
        }

        /// <summary>
        /// 按 RPC 方法名屏蔽敏感参数（如凭据配置、剪贴板与截图数据），避免原始负载进入日志。
        /// </summary>
        internal static object RpcArguments(string method, object[] args)
        {
            object[] values = (object[])(args ?? new object[0]).Clone();
            if (method == "device_asset_request" || method == "save_release_token" || method == "copy_device_identifier")
                for (int index = 0; index < values.Length; index++) values[index] = Hidden;
            if (method == "validate_zentao_config" || method == "save_zentao_config")
                for (int index = 1; index < values.Length; index++) values[index] = Hidden;
            if (method == "get_clipboard_history" || method == "save_screenshot" || method == "copy_screenshot" || method == "pin_screenshot" || method == "stage_submission_image")
                for (int index = 0; index < values.Length; index++) values[index] = Hidden;
            return Sanitize(values);
        }

        /// <summary>
        /// 先脱敏再序列化为 JSON 字符串，序列化异常时返回安全的占位文本。
        /// </summary>
        internal static string Serialize(object value)
        {
            try { return new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue }.Serialize(Sanitize(value)); }
            catch { return "\"[REDACTED: unable to safely format diagnostic data]\""; }
        }

        /// <summary>
        /// 对任意文本中的内嵌 JSON、私钥、URL 凭据与查询参数、Cookie、Authorization 头及 JWT 进行脱敏。
        /// </summary>
        internal static string Redact(string value)
        {
            try
            {
                string text = value ?? "";
                string trimmed = text.Trim();
                if (trimmed.StartsWith("data:", StringComparison.OrdinalIgnoreCase) &&
                    trimmed.IndexOf(";base64,", StringComparison.OrdinalIgnoreCase) >= 0)
                    return "[REDACTED: image data]";
                int jsonStart = trimmed.IndexOf('{');
                if (jsonStart > 0 && trimmed.EndsWith("}"))
                {
                    try
                    {
                        object parsed = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue }
                            .DeserializeObject(trimmed.Substring(jsonStart));
                        return Redact(trimmed.Substring(0, jsonStart)) + Serialize(parsed);
                    }
                    catch (ArgumentException) { }
                    catch (InvalidOperationException) { }
                }
                if ((trimmed.StartsWith("{") && trimmed.EndsWith("}")) ||
                    (trimmed.StartsWith("[") && trimmed.EndsWith("]")))
                {
                    try
                    {
                        object parsed = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue }.DeserializeObject(trimmed);
                        return Serialize(parsed);
                    }
                    catch (ArgumentException) { }
                    catch (InvalidOperationException) { }
                }
                text = PrivateKeys.Replace(text, Hidden);
                text = XmlSecrets.Replace(text, "${open}" + Hidden + "${close}");
                text = Images.Replace(text, "[REDACTED: image data]");
                text = Urls.Replace(text, delegate(Match match)
                {
                    string url = Regex.Replace(match.Value, @"(?<=://)[^/@]+@", "[REDACTED]@");
                    return Query.Replace(url, delegate(Match part)
                    {
                        string key = Uri.UnescapeDataString(part.Groups[2].Value.Replace("+", " "));
                        return SensitiveKey(key) ? part.Groups[1].Value + part.Groups[2].Value + "=" + Hidden : part.Value;
                    });
                });
                text = Cookies.Replace(text, "$1" + Hidden);
                text = Authentication.Replace(text, "$1 " + Hidden);
                text = Arguments.Replace(text, "${prefix}" + Hidden);
                text = Assignments.Replace(text, delegate(Match match)
                {
                    string item = match.Groups["value"].Value;
                    string quote = item.StartsWith("\"") ? "\"" : item.StartsWith("'") ? "'" : "";
                    return match.Groups["prefix"].Value + quote + Hidden + quote;
                });
                return Jwt.Replace(text, Hidden);
            }
            catch { return "[REDACTED: unable to safely sanitize diagnostic text]"; }
        }
    }

    /// <summary>
    /// 诊断日志写入器：负责跨进程互斥写入、按体积自动归档及不可写路径下的临时目录兜底。
    /// </summary>
    internal static class DiagnosticLog
    {
        internal const long ArchiveBytes = 10L * 1024L * 1024L;
        internal const int MaxArchiveFiles = 5;
        private static readonly int ProcessId = Process.GetCurrentProcess().Id;
        private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);
        private static readonly object MutexNameGate = new object();
        private static readonly Dictionary<string, string> MutexNames =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        private static string GetMutexName(string fullPath)
        {
            lock (MutexNameGate)
            {
                string cached;
                if (MutexNames.TryGetValue(fullPath, out cached)) return cached;
                // 按目标路径哈希生成跨进程命名 Mutex，避免多进程（如宿主与更新器）并发追加或归档时发生竞争。
                using (SHA256 hash = SHA256.Create())
                {
                    cached = "Local\\Iris.Log." + BitConverter.ToString(hash.ComputeHash(
                        Encoding.UTF8.GetBytes(fullPath.ToUpperInvariant()))).Replace("-", "");
                }
                MutexNames[fullPath] = cached;
                return cached;
            }
        }

        private static void PruneArchives(string archiveDirectory, string prefix)
        {
            try
            {
                FileInfo[] archives = new DirectoryInfo(archiveDirectory).GetFiles(prefix + "-*.log");
                if (archives.Length <= MaxArchiveFiles) return;
                Array.Sort(archives, delegate(FileInfo left, FileInfo right)
                {
                    return right.LastWriteTimeUtc.CompareTo(left.LastWriteTimeUtc);
                });
                for (int index = MaxArchiveFiles; index < archives.Length; index++)
                {
                    try { archives[index].Delete(); } catch { }
                }
            }
            catch { }
        }

        /// <summary>
        /// 将脱敏后的日志记录追加到指定文件，达到归档阈值时按时间戳与 GUID 轮转至 Logs 子目录并保留最近归档。
        /// </summary>
        internal static void Write(string path, string message)
        {
            WriteSanitized(path, LogRedactor.Redact(message));
        }

        /// <summary>
        /// 直接写入已完成脱敏的日志文本，避免调用方二次序列化解析。
        /// </summary>
        internal static void WriteSanitized(string path, string safeMessage)
        {
            string safe = safeMessage ?? "";
            string record = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff zzz") + " pid=" + ProcessId +
                " tid=" + Thread.CurrentThread.ManagedThreadId + " " + safe + Environment.NewLine;
            try
            {
                string fullPath = Path.GetFullPath(path);
                string mutexName = GetMutexName(fullPath);
                using (Mutex mutex = new Mutex(false, mutexName))
                {
                    try { mutex.WaitOne(); } catch (AbandonedMutexException) { }
                    try
                    {
                        string directory = Path.GetDirectoryName(fullPath);
                        Directory.CreateDirectory(directory);
                        if (File.Exists(fullPath) && new FileInfo(fullPath).Length >= ArchiveBytes)
                        {
                            string archives = Path.Combine(directory, "Logs");
                            string prefix = Path.GetFileNameWithoutExtension(fullPath);
                            Directory.CreateDirectory(archives);
                            File.Move(fullPath, Path.Combine(archives, prefix + "-" +
                                DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + "-" + Guid.NewGuid().ToString("N") + ".log"));
                            PruneArchives(archives, prefix);
                        }
                        File.AppendAllText(fullPath, record, Utf8NoBom);
                    }
                    finally { mutex.ReleaseMutex(); }
                }
            }
            catch (Exception exception)
            {
                // 若配置路径不可写（权限不足或路径损坏），降级写入系统临时目录以保留诊断线索。
                try
                {
                    string fallback = Path.Combine(Path.GetTempPath(), "IrisLogs");
                    Directory.CreateDirectory(fallback);
                    File.AppendAllText(Path.Combine(fallback, "diagnostic-" + ProcessId + ".log"),
                        "log write failed: " + LogRedactor.Redact(exception.Message) + Environment.NewLine + record, Utf8NoBom);
                }
                catch { Debug.WriteLine("Iris diagnostic log could not be written"); }
            }
        }
    }
}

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

namespace DeskFlow.Native
{
    // Shared with the standalone updater. Redaction always precedes disk writes.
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

        internal static bool SensitiveKey(string key)
        {
            string name = Regex.Replace(key ?? "", "[^a-zA-Z0-9]", "").ToLowerInvariant();
            return name.Contains("password") || name.Contains("passwd") || name == "pwd" ||
                name.Contains("token") || name.Contains("secret") || name.Contains("credential") ||
                name.Contains("authorization") || name.Contains("cookie") || name.EndsWith("apikey") ||
                name == "key" || name == "privatekey" || name == "sessionid" || name.EndsWith("signature") ||
                name == "sig" || name == "account" || name == "username" || name == "dingtalkid" ||
                name == "base64" || name.EndsWith("base64") || name == "imagedata";
        }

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

        internal static object RpcArguments(string method, object[] args)
        {
            object[] values = (object[])(args ?? new object[0]).Clone();
            if (method == "save_release_token")
                for (int index = 0; index < values.Length; index++) values[index] = Hidden;
            if (method == "validate_zentao_config" || method == "save_zentao_config")
                for (int index = 1; index < values.Length; index++) values[index] = Hidden;
            if (method == "get_clipboard_history" || method == "save_screenshot" || method == "copy_screenshot" || method == "stage_submission_image")
                for (int index = 0; index < values.Length; index++) values[index] = Hidden;
            return Sanitize(values);
        }

        internal static string Serialize(object value)
        {
            try { return new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue }.Serialize(Sanitize(value)); }
            catch { return "\"[REDACTED: unable to safely format diagnostic data]\""; }
        }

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

    internal static class DiagnosticLog
    {
        internal const long ArchiveBytes = 10L * 1024L * 1024L;
        private static readonly int ProcessId = Process.GetCurrentProcess().Id;

        internal static void Write(string path, string message)
        {
            string safe = LogRedactor.Redact(message);
            string record = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff zzz") + " pid=" + ProcessId +
                " tid=" + Thread.CurrentThread.ManagedThreadId + " " + safe + Environment.NewLine;
            try
            {
                string fullPath = Path.GetFullPath(path);
                string mutexName;
                using (SHA256 hash = SHA256.Create())
                    mutexName = "Local\\DeskFlow.Log." + BitConverter.ToString(hash.ComputeHash(
                        Encoding.UTF8.GetBytes(fullPath.ToUpperInvariant()))).Replace("-", "");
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
                            Directory.CreateDirectory(archives);
                            File.Move(fullPath, Path.Combine(archives, Path.GetFileNameWithoutExtension(fullPath) + "-" +
                                DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + "-" + Guid.NewGuid().ToString("N") + ".log"));
                        }
                        File.AppendAllText(fullPath, record, new UTF8Encoding(false));
                    }
                    finally { mutex.ReleaseMutex(); }
                }
            }
            catch (Exception exception)
            {
                // Keep diagnostics available if the configured location is unwritable.
                try
                {
                    string fallback = Path.Combine(Path.GetTempPath(), "DeskFlowLogs");
                    Directory.CreateDirectory(fallback);
                    File.AppendAllText(Path.Combine(fallback, "diagnostic-" + ProcessId + ".log"),
                        "log write failed: " + LogRedactor.Redact(exception.Message) + Environment.NewLine + record, new UTF8Encoding(false));
                }
                catch { Debug.WriteLine("DeskFlow diagnostic log could not be written"); }
            }
        }
    }
}

using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    internal sealed class ZentaoConfigService
    {
        private const int RequestTimeoutMilliseconds = 10000;
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("DeskFlow.ZentaoConfig.v1");
        private readonly object gate = new object();
        private readonly JavaScriptSerializer storageSerializer = JsonUtil.CreateSerializer();
        private readonly string path;

        internal ZentaoConfigService(string userDirectory)
        {
            Directory.CreateDirectory(userDirectory);
            path = Path.Combine(userDirectory, "zentao_config.json");
        }

        internal Dictionary<string, object> Get()
        {
            lock (gate)
            {
                Dictionary<string, object> stored = Read();
                string encrypted = Value(stored, "password_protected");
                string password = "";
                string message = "";
                bool ok = true;
                if (!String.IsNullOrWhiteSpace(encrypted))
                {
                    try { password = Decrypt(encrypted); }
                    catch
                    {
                        ok = false;
                        message = "已保存的禅道密码无法解密，请重新输入并保存";
                    }
                }
                return new Dictionary<string, object>
                {
                    { "ok", ok },
                    { "address", Value(stored, "address") },
                    { "username", Value(stored, "username") },
                    { "password", password },
                    { "has_password", !String.IsNullOrEmpty(password) },
                    { "message", message }
                };
            }
        }

        internal Dictionary<string, object> Save(string address, string username, string password)
        {
            string normalized;
            Dictionary<string, object> invalid = ValidateFields(address, username, password, out normalized);
            if (invalid != null) return invalid;

            Dictionary<string, object> value = new Dictionary<string, object>
            {
                { "address", normalized },
                { "username", username.Trim() },
                { "password_protected", Encrypt(password) }
            };
            lock (gate) Write(value);
            return Result(true, "禅道配置已保存", "");
        }

        internal Dictionary<string, object> Validate(string address, string username, string password)
        {
            string normalized;
            Dictionary<string, object> invalid = ValidateFields(address, username, password, out normalized);
            if (invalid != null) return invalid;

            LoginAttempt attempt = RequestLogin(normalized + "/api.php/v2/users/login", username.Trim(), password, "v2");
            if (attempt.Unsupported)
                attempt = RequestLogin(normalized + "/api.php/v1/tokens", username.Trim(), password, "v1");

            return Result(attempt.Success, attempt.Message, attempt.ApiVersion);
        }

        private LoginAttempt RequestLogin(string endpoint, string username, string password, string apiVersion)
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(endpoint);
                request.Method = "POST";
                request.ContentType = "application/json; charset=utf-8";
                request.Accept = "application/json";
                request.UserAgent = "DeskFlow/1.0";
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = true;
                JavaScriptSerializer requestSerializer = JsonUtil.CreateSerializer();
                byte[] payload = Encoding.UTF8.GetBytes(requestSerializer.Serialize(new Dictionary<string, object>
                {
                    { "account", username }, { "password", password }
                }));
                request.ContentLength = payload.Length;
                using (Stream stream = request.GetRequestStream()) stream.Write(payload, 0, payload.Length);
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    string body = ReadBody(response);
                    return Interpret(response.StatusCode, body, apiVersion);
                }
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    using (response)
                        return Interpret(response.StatusCode, ReadBody(response), apiVersion);
                }
                string reason = exception.Status == WebExceptionStatus.Timeout
                    ? "连接禅道超时，请检查地址和网络"
                    : "无法连接禅道：" + exception.Message;
                return new LoginAttempt(false, false, reason, apiVersion);
            }
            catch (Exception exception)
            {
                return new LoginAttempt(false, false, "验证失败：" + exception.Message, apiVersion);
            }
        }

        private LoginAttempt Interpret(HttpStatusCode statusCode, string body, string apiVersion)
        {
            Dictionary<string, object> parsed = Parse(body);
            string token = Value(parsed, "token");
            string status = Value(parsed, "status");
            if (!String.IsNullOrWhiteSpace(token) && !String.Equals(status, "fail", StringComparison.OrdinalIgnoreCase))
                return new LoginAttempt(true, false, "连接验证成功（API " + apiVersion + "）", apiVersion);

            bool unsupported = statusCode == HttpStatusCode.NotFound || statusCode == HttpStatusCode.MethodNotAllowed ||
                statusCode == HttpStatusCode.NotImplemented || IsUnsupportedBody(body);
            if (unsupported)
            {
                string message = apiVersion == "v2" ? "API v2 不可用，正在尝试 API v1" : "禅道登录接口不存在，请检查禅道地址";
                return new LoginAttempt(false, true, message, apiVersion);
            }

            string detail = FirstValue(parsed, "message", "error", "reason", "msg");
            if (String.IsNullOrWhiteSpace(detail))
            {
                detail = (int)statusCode >= 200 && (int)statusCode < 300
                    ? "接口已响应，但没有返回有效的登录凭证"
                    : "接口返回 HTTP " + (int)statusCode;
            }
            return new LoginAttempt(false, false, "连接验证失败：" + detail, apiVersion);
        }

        private Dictionary<string, object> ValidateFields(string address, string username, string password, out string normalized)
        {
            normalized = "";
            if (String.IsNullOrWhiteSpace(address) || String.IsNullOrWhiteSpace(username) || String.IsNullOrWhiteSpace(password))
                return Result(false, "禅道地址、用户名和密码均为必填项", "");

            Uri uri;
            if (!Uri.TryCreate(address.Trim(), UriKind.Absolute, out uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                return Result(false, "请输入以 http:// 或 https:// 开头的有效禅道地址", "");

            normalized = address.Trim().TrimEnd('/');
            int apiIndex = normalized.IndexOf("/api.php", StringComparison.OrdinalIgnoreCase);
            if (apiIndex >= 0) normalized = normalized.Substring(0, apiIndex).TrimEnd('/');
            return null;
        }

        private Dictionary<string, object> Read()
        {
            try
            {
                if (!File.Exists(path)) return new Dictionary<string, object>();
                return storageSerializer.Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Encoding.UTF8));
            }
            catch { return new Dictionary<string, object>(); }
        }

        private void Write(Dictionary<string, object> value)
        {
            string temporaryPath = path + ".tmp";
            File.WriteAllText(temporaryPath, storageSerializer.Serialize(value), new UTF8Encoding(false));
            File.Copy(temporaryPath, path, true);
            File.Delete(temporaryPath);
        }

        private static string Encrypt(string value)
        {
            byte[] protectedValue = ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser);
            return Convert.ToBase64String(protectedValue);
        }

        private static string Decrypt(string value)
        {
            byte[] clearValue = ProtectedData.Unprotect(Convert.FromBase64String(value), Entropy, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(clearValue);
        }

        private static string ReadBody(HttpWebResponse response)
        {
            using (Stream stream = response.GetResponseStream())
            using (StreamReader reader = new StreamReader(stream ?? Stream.Null, Encoding.UTF8))
                return reader.ReadToEnd();
        }

        private Dictionary<string, object> Parse(string body)
        {
            try { return JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(body ?? ""); }
            catch { return new Dictionary<string, object>(); }
        }

        private static bool IsUnsupportedBody(string body)
        {
            string value = (body ?? "").ToLowerInvariant();
            return value.Contains("not found") || value.Contains("route not found") || value.Contains("接口不存在");
        }

        private static string FirstValue(Dictionary<string, object> value, params string[] keys)
        {
            foreach (string key in keys)
            {
                string current = Value(value, key);
                if (!String.IsNullOrWhiteSpace(current)) return current;
            }
            return "";
        }

        private static string Value(Dictionary<string, object> value, string key)
        {
            object raw;
            return value != null && value.TryGetValue(key, out raw) ? JsonUtil.StringValue(raw, "") : "";
        }

        private static Dictionary<string, object> Result(bool ok, string message, string apiVersion)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "message", message }, { "api_version", apiVersion }
            };
        }

        private sealed class LoginAttempt
        {
            internal readonly bool Success;
            internal readonly bool Unsupported;
            internal readonly string Message;
            internal readonly string ApiVersion;

            internal LoginAttempt(bool success, bool unsupported, string message, string apiVersion)
            {
                Success = success;
                Unsupported = unsupported;
                Message = message;
                ApiVersion = apiVersion;
            }
        }
    }
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 禅道配置与会话凭证服务：使用 Windows DPAPI 加密保存密码与 Token，支持 v2/v1 登录校验、自动重连及产品/用户查询。
    /// </summary>
    internal sealed class ZentaoConfigService
    {
        private const int RequestTimeoutMilliseconds = 10000;
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("Iris.ZentaoConfig.v1");
        private static readonly byte[] TokenEntropy = Encoding.UTF8.GetBytes("Iris.ZentaoToken.v1");
        private readonly object gate = new object();
        private readonly JavaScriptSerializer storageSerializer = JsonUtil.CreateSerializer();
        private readonly string path;

        internal ZentaoConfigService(string userDirectory)
        {
            Directory.CreateDirectory(userDirectory);
            path = Path.Combine(userDirectory, "zentao_config.json");
            try
            {
                string obsoleteCatalogPath = Path.Combine(userDirectory, "zentao_catalog.json");
                if (File.Exists(obsoleteCatalogPath)) File.Delete(obsoleteCatalogPath);
            }
            catch { }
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

        internal string ClientAccount()
        {
            lock (gate) return Value(Read(), "username").Trim();
        }

        /// <summary>仅读取本地已保存/缓存的禅道登录资料，不额外查询禅道接口，也不回退到本机系统用户名。</summary>
        internal SubmissionSubmitterProfile GetSubmitterProfile()
        {
            lock (gate)
            {
                Dictionary<string, object> stored = Read();
                string address = Value(stored, "address").Trim();
                string account = Value(stored, "username").Trim();
                if (address.Length == 0 || account.Length == 0)
                    return SubmissionSubmitterProfile.Empty;
                string displayName = Value(stored, "display_name").Trim();
                return new SubmissionSubmitterProfile(displayName, account);
            }
        }

        internal string GetAccessToken()
        {
            return LoadStoredSession().Token;
        }

        internal Dictionary<string, object> GetProducts()
        {
            StoredSession stored = LoadStoredSession();
            if (!stored.Configured || String.IsNullOrWhiteSpace(stored.Token))
                return ProductResult(false, "禅道登录已失效，请在设置中重新连接", new object[0]);
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(stored.Address.TrimEnd('/') +
                    "/api.php/v2/products?orderBy=id_asc&recPerPage=1000&pageID=1");
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "Iris/1.0";
                request.Headers["Token"] = stored.Token;
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = false;
                request.Proxy = null;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                    return ParseProducts(ReadBody(response));
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    using (response) { ReadBody(response); }
                    return ProductResult(false, code == 401 || code == 403
                        ? "禅道登录已失效，请在设置中重新连接"
                        : "禅道产品列表返回 HTTP " + code, new object[0]);
                }
                return ProductResult(false, "无法读取禅道产品列表：" + exception.Message, new object[0]);
            }
            catch (Exception exception)
            {
                return ProductResult(false, "读取禅道产品列表失败：" + exception.Message, new object[0]);
            }
        }

        internal Dictionary<string, object> GetIrisProjects(string analysisEndpoint)
        {
            StoredSession stored = LoadStoredSession();
            if (!stored.Configured || String.IsNullOrWhiteSpace(stored.Token))
                return IrisProjectsResult(false, "禅道登录已失效，请在设置中重新连接", new string[0]);

            string url = "http://192.168.2.82/api/v1/iris/projects";
            Uri baseUri;
            if (Uri.TryCreate((analysisEndpoint ?? "").Trim(), UriKind.Absolute, out baseUri) &&
                (baseUri.Scheme == Uri.UriSchemeHttp || baseUri.Scheme == Uri.UriSchemeHttps))
                url = baseUri.GetLeftPart(UriPartial.Authority) + "/api/v1/iris/projects";

            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "Iris/1.0";
                request.Headers["X-Zentao-Token"] = stored.Token;
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = false;
                request.Proxy = null;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                    return ParseIrisProjects(ReadBody(response));
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    string body = "";
                    using (response) { body = ReadBody(response); }
                    if (code == 401 || code == 403)
                        return IrisProjectsResult(false, "禅道登录已失效，请在设置中重新连接", new string[0]);
                    Dictionary<string, object> errorRoot = ParseObject(body) as Dictionary<string, object>;
                    string detail = FirstValue(errorRoot, "message", "error", "detail", "reason", "msg");
                    return IrisProjectsResult(false,
                        String.IsNullOrWhiteSpace(detail) ? "项目列表接口返回 HTTP " + code : detail,
                        new string[0]);
                }
                return IrisProjectsResult(false, "无法读取项目列表：" + exception.Message, new string[0]);
            }
            catch (Exception exception)
            {
                return IrisProjectsResult(false, "读取项目列表失败：" + exception.Message, new string[0]);
            }
        }

        private Dictionary<string, object> ParseIrisProjects(string body)
        {
            object parsed = ParseObject(body);
            Dictionary<string, object> root = parsed as Dictionary<string, object>;
            if (root == null)
                return IrisProjectsResult(false, "项目列表接口未返回有效 JSON", new string[0]);

            object rawItems;
            IEnumerable sequence = root.TryGetValue("items", out rawItems) ? rawItems as IEnumerable : null;
            if (sequence == null || rawItems is string)
                return IrisProjectsResult(false, "项目列表接口缺少 items 字段", new string[0]);

            List<string> items = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (object rawItem in sequence)
            {
                string name = rawItem == null ? "" : Convert.ToString(rawItem).Trim();
                if (name.Length == 0 || !seen.Add(name)) continue;
                items.Add(name);
            }
            return IrisProjectsResult(true, "", items.ToArray());
        }

        private static Dictionary<string, object> IrisProjectsResult(bool ok, string message, string[] items)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok },
                { "message", message ?? "" },
                { "items", items ?? new string[0] }
            };
        }

        internal Dictionary<string, object> GetUsers()
        {
            StoredSession stored = LoadStoredSession();
            if (!stored.Configured || String.IsNullOrWhiteSpace(stored.Token))
                return UserListResult(false, "禅道登录已失效，请在设置中重新连接", new object[0]);
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(stored.Address.TrimEnd('/') +
                    "/api.php/v2/users?orderBy=realname_asc&recPerPage=1000&pageID=1");
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "Iris/1.0";
                request.Headers["Token"] = stored.Token;
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = false;
                request.Proxy = null;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                    return ParseUsers(ReadBody(response));
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    using (response) { ReadBody(response); }
                    return UserListResult(false, code == 401 || code == 403
                        ? "禅道登录已失效，请在设置中重新连接"
                        : "禅道用户列表返回 HTTP " + code, new object[0]);
                }
                return UserListResult(false, "无法读取禅道用户列表：" + exception.Message, new object[0]);
            }
            catch (Exception exception)
            {
                return UserListResult(false, "读取禅道用户列表失败：" + exception.Message, new object[0]);
            }
        }

        private Dictionary<string, object> ParseUsers(string body)
        {
            Dictionary<string, object> root = Parse(body);
            if (String.Equals(Value(root, "status"), "fail", StringComparison.OrdinalIgnoreCase))
                return UserListResult(false, FirstValue(root, "message", "error"), new object[0]);
            object data;
            Dictionary<string, object> container = root.TryGetValue("data", out data)
                ? JsonUtil.AsDictionary(data) : root;
            object rawUsers;
            if (!container.TryGetValue("users", out rawUsers))
                return UserListResult(false, "禅道用户列表格式无效", new object[0]);
            IEnumerable values = rawUsers as IEnumerable;
            if (values == null || rawUsers is string)
                return UserListResult(false, "禅道用户列表格式无效", new object[0]);
            var users = new List<object>();
            var accounts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int count = 0;
            foreach (object value in values)
            {
                if (++count >= 1000)
                    return UserListResult(false, "禅道用户超过 1000 个，暂无法完整列出", new object[0]);
                Dictionary<string, object> user = JsonUtil.AsDictionary(value);
                string account = Value(user, "account").Trim();
                if (account.Length == 0 || !accounts.Add(account) || Value(user, "deleted") == "1") continue;
                users.Add(new Dictionary<string, object>
                {
                    { "account", account },
                    { "name", String.IsNullOrWhiteSpace(Value(user, "realname")) ? account : Value(user, "realname").Trim() }
                });
            }
            return UserListResult(true, "", users.ToArray());
        }

        private static Dictionary<string, object> UserListResult(bool ok, string message, object[] users)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message }, { "users", users } };
        }

        private Dictionary<string, object> ParseProducts(string body)
        {
            Dictionary<string, object> root = Parse(body);
            if (String.Equals(Value(root, "status"), "fail", StringComparison.OrdinalIgnoreCase))
                return ProductResult(false, FirstValue(root, "message", "error"), new object[0]);
            object data;
            Dictionary<string, object> container = root.TryGetValue("data", out data)
                ? JsonUtil.AsDictionary(data) : root;
            object rawProducts;
            if (!container.TryGetValue("products", out rawProducts))
                return ProductResult(false, "禅道产品列表格式无效", new object[0]);
            IEnumerable values = rawProducts as IEnumerable;
            if (values == null || rawProducts is string)
                return ProductResult(false, "禅道产品列表格式无效", new object[0]);
            var products = new List<object>();
            var identifiers = new HashSet<int>();
            foreach (object value in values)
            {
                Dictionary<string, object> product = JsonUtil.AsDictionary(value);
                int identifier;
                if (!Int32.TryParse(Value(product, "id"), out identifier) || identifier <= 0 ||
                    !identifiers.Add(identifier) || String.IsNullOrWhiteSpace(Value(product, "name"))) continue;
                products.Add(new Dictionary<string, object>
                {
                    { "id", identifier.ToString() }, { "name", Value(product, "name").Trim() }
                });
            }
            if (products.Count >= 1000)
                return ProductResult(false, "禅道产品超过 1000 个，暂无法完整列出", new object[0]);
            return ProductResult(true, "", products.ToArray());
        }

        private static Dictionary<string, object> ProductResult(bool ok, string message, object[] products)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message }, { "products", products } };
        }

        /// <summary>保存禅道地址、用户名及 DPAPI 加密后的密码；若地址与用户名未变则保留已有会话 Token。</summary>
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
            lock (gate)
            {
                Dictionary<string, object> previous = Read();
                bool sameIdentity = String.Equals(Value(previous, "address"), normalized, StringComparison.OrdinalIgnoreCase) &&
                    String.Equals(Value(previous, "username"), username.Trim(), StringComparison.OrdinalIgnoreCase);
                if (sameIdentity && !String.IsNullOrWhiteSpace(Value(previous, "token_protected")))
                    value["token_protected"] = Value(previous, "token_protected");
                if (sameIdentity && !String.IsNullOrWhiteSpace(Value(previous, "display_name")))
                    value["display_name"] = Value(previous, "display_name").Trim();
                Write(value);
            }
            return Result(true, "禅道配置已保存", "");
        }

        internal Dictionary<string, object> CheckSession()
        {
            StoredSession stored = LoadStoredSession();
            if (!stored.Configured)
                return SessionResult("unconfigured", false, "", "", "尚未配置禅道账号");
            if (String.IsNullOrWhiteSpace(stored.Token))
                return SessionResult("expired", true, stored.Username, stored.Username, "本地没有可用 Token");
            return RequestUser(stored.Address, stored.Token, stored.Username);
        }

        /// <summary>使用已保存凭据重新登录（优先 API v2，不支持时回退 API v1）并刷新本地加密 Token。</summary>
        internal Dictionary<string, object> ReconnectSession()
        {
            StoredSession stored = LoadStoredSession();
            if (!stored.Configured || String.IsNullOrWhiteSpace(stored.Password))
                return SessionResult("expired", stored.Configured, stored.Username, stored.Username,
                    "已保存的禅道配置不完整，请重新保存");

            LoginAttempt attempt = RequestLogin(stored.Address + "/api.php/v2/users/login",
                stored.Username, stored.Password, "v2");
            if (attempt.Unsupported)
                attempt = RequestLogin(stored.Address + "/api.php/v1/tokens",
                    stored.Username, stored.Password, "v1");
            if (!attempt.Success || String.IsNullOrWhiteSpace(attempt.Token))
                return SessionResult("expired", true, stored.Username, stored.Username, attempt.Message);

            lock (gate)
            {
                Dictionary<string, object> current = Read();
                if (String.Equals(Value(current, "address"), stored.Address, StringComparison.OrdinalIgnoreCase) &&
                    String.Equals(Value(current, "username"), stored.Username, StringComparison.OrdinalIgnoreCase))
                {
                    current["token_protected"] = EncryptToken(attempt.Token);
                    Write(current);
                }
            }
            return RequestUser(stored.Address, attempt.Token, stored.Username);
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
                request.UserAgent = "Iris/1.0";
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
                return new LoginAttempt(false, false, reason, apiVersion, "");
            }
            catch (Exception exception)
            {
                return new LoginAttempt(false, false, "验证失败：" + exception.Message, apiVersion, "");
            }
        }

        private LoginAttempt Interpret(HttpStatusCode statusCode, string body, string apiVersion)
        {
            Dictionary<string, object> parsed = Parse(body);
            string token = Value(parsed, "token");
            string status = Value(parsed, "status");
            if (!String.IsNullOrWhiteSpace(token) && !String.Equals(status, "fail", StringComparison.OrdinalIgnoreCase))
                return new LoginAttempt(true, false, "连接验证成功（API " + apiVersion + "）", apiVersion, token);

            bool unsupported = statusCode == HttpStatusCode.NotFound || statusCode == HttpStatusCode.MethodNotAllowed ||
                statusCode == HttpStatusCode.NotImplemented || IsUnsupportedBody(body);
            if (unsupported)
            {
                string message = apiVersion == "v2" ? "API v2 不可用，正在尝试 API v1" : "禅道登录接口不存在，请检查禅道地址";
                return new LoginAttempt(false, true, message, apiVersion, "");
            }

            string detail = FirstValue(parsed, "message", "error", "reason", "msg");
            if (String.IsNullOrWhiteSpace(detail))
            {
                detail = (int)statusCode >= 200 && (int)statusCode < 300
                    ? "接口已响应，但没有返回有效的登录凭证"
                    : "接口返回 HTTP " + (int)statusCode;
            }
            return new LoginAttempt(false, false, "连接验证失败：" + detail, apiVersion, "");
        }

        private Dictionary<string, object> RequestUser(string address, string token, string username)
        {
            string endpoint = address + "/api.php/v2/users?orderBy=account_asc&recPerPage=1000&pageID=1";
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(endpoint);
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "Iris/1.0";
                request.Headers["Token"] = token;
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = true;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    string body = ReadBody(response);
                    if ((int)response.StatusCode < 200 || (int)response.StatusCode >= 300)
                        return SessionResult("expired", true, username, username,
                            "用户接口返回 HTTP " + (int)response.StatusCode);
                    object parsed = ParseObject(body);
                    if (parsed == null)
                        return SessionResult("expired", true, username, username, "用户接口没有返回有效 JSON");
                    Dictionary<string, object> root = parsed as Dictionary<string, object>;
                    if (root != null && String.Equals(Value(root, "status"), "fail", StringComparison.OrdinalIgnoreCase))
                        return SessionResult("expired", true, username, username,
                            FirstValue(root, "message", "error", "reason", "msg"));
                    Dictionary<string, object> user = FindUser(parsed, username);
                    string realName = FirstValue(user, "realname", "name").Trim();
                    string displayName = realName.Length > 0 ? realName : FirstValue(user, "account");
                    if (String.IsNullOrWhiteSpace(displayName)) displayName = username;
                    SaveCachedDisplayName(address, username, realName);
                    return SessionResult("online", true, username, displayName, "禅道 Token 有效");
                }
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    using (response) { ReadBody(response); }
                    return SessionResult("expired", true, username, username,
                        code == 401 || code == 403 ? "禅道 Token 已过期" : "用户接口返回 HTTP " + code);
                }
                string reason = exception.Status == WebExceptionStatus.Timeout
                    ? "获取禅道用户信息超时" : "无法获取禅道用户信息：" + exception.Message;
                return SessionResult("expired", true, username, username, reason);
            }
            catch (Exception exception)
            {
                return SessionResult("expired", true, username, username,
                    "获取禅道用户信息失败：" + exception.Message);
            }
        }

        private void SaveCachedDisplayName(string address, string username, string realName)
        {
            string normalizedName = SubmissionSubmitter.NormalizeField(realName);
            try
            {
                lock (gate)
                {
                    Dictionary<string, object> current = Read();
                    if (!String.Equals(Value(current, "address"), address, StringComparison.OrdinalIgnoreCase) ||
                        !String.Equals(Value(current, "username"), username, StringComparison.OrdinalIgnoreCase))
                        return;
                    string previous = Value(current, "display_name").Trim();
                    if (String.Equals(previous, normalizedName, StringComparison.Ordinal)) return;
                    if (normalizedName.Length > 0) current["display_name"] = normalizedName;
                    else current.Remove("display_name");
                    Write(current);
                }
            }
            catch { }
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

        private static string EncryptToken(string value)
        {
            byte[] protectedValue = ProtectedData.Protect(Encoding.UTF8.GetBytes(value), TokenEntropy,
                DataProtectionScope.CurrentUser);
            return Convert.ToBase64String(protectedValue);
        }

        private static string DecryptToken(string value)
        {
            byte[] clearValue = ProtectedData.Unprotect(Convert.FromBase64String(value), TokenEntropy,
                DataProtectionScope.CurrentUser);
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

        private object ParseObject(string body)
        {
            try { return JsonUtil.CreateSerializer().DeserializeObject(body ?? ""); }
            catch { return null; }
        }

        private StoredSession LoadStoredSession()
        {
            lock (gate)
            {
                Dictionary<string, object> stored = Read();
                StoredSession result = new StoredSession
                {
                    Address = Value(stored, "address"),
                    Username = Value(stored, "username")
                };
                string password = Value(stored, "password_protected");
                string token = Value(stored, "token_protected");
                try { if (!String.IsNullOrWhiteSpace(password)) result.Password = Decrypt(password); }
                catch { result.Password = ""; }
                try { if (!String.IsNullOrWhiteSpace(token)) result.Token = DecryptToken(token); }
                catch { result.Token = ""; }
                result.Configured = !String.IsNullOrWhiteSpace(result.Address) &&
                    !String.IsNullOrWhiteSpace(result.Username);
                return result;
            }
        }

        private static Dictionary<string, object> FindUser(object value, string username)
        {
            Dictionary<string, object> dictionary = value as Dictionary<string, object>;
            if (dictionary != null)
            {
                string account = Value(dictionary, "account");
                if (String.Equals(account, username, StringComparison.OrdinalIgnoreCase)) return dictionary;
                foreach (object child in dictionary.Values)
                {
                    Dictionary<string, object> found = FindUser(child, username);
                    if (found != null) return found;
                }
                return null;
            }
            IEnumerable sequence = value as IEnumerable;
            if (sequence == null || value is string) return null;
            foreach (object child in sequence)
            {
                Dictionary<string, object> found = FindUser(child, username);
                if (found != null) return found;
            }
            return null;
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

        private static Dictionary<string, object> SessionResult(string status, bool configured,
            string username, string displayName, string message)
        {
            return new Dictionary<string, object>
            {
                { "ok", String.Equals(status, "online", StringComparison.Ordinal) },
                { "configured", configured }, { "status", status }, { "username", username ?? "" },
                { "display_name", displayName ?? "" }, { "message", message ?? "" }
            };
        }

        private sealed class StoredSession
        {
            internal bool Configured;
            internal string Address = "";
            internal string Username = "";
            internal string Password = "";
            internal string Token = "";
        }

        private sealed class LoginAttempt
        {
            internal readonly bool Success;
            internal readonly bool Unsupported;
            internal readonly string Message;
            internal readonly string ApiVersion;
            internal readonly string Token;

            internal LoginAttempt(bool success, bool unsupported, string message, string apiVersion, string token)
            {
                Success = success;
                Unsupported = unsupported;
                Message = message;
                ApiVersion = apiVersion;
                Token = token;
            }
        }
    }
}

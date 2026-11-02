using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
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
        private const int CatalogCacheMonths = 1;
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("DeskFlow.ZentaoConfig.v1");
        private static readonly byte[] TokenEntropy = Encoding.UTF8.GetBytes("DeskFlow.ZentaoToken.v1");
        private readonly object gate = new object();
        private readonly JavaScriptSerializer storageSerializer = JsonUtil.CreateSerializer();
        private readonly string path;
        private readonly string catalogPath;

        internal ZentaoConfigService(string userDirectory)
        {
            Directory.CreateDirectory(userDirectory);
            path = Path.Combine(userDirectory, "zentao_config.json");
            catalogPath = Path.Combine(userDirectory, "zentao_catalog.json");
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

        internal string GetAccessToken()
        {
            return LoadStoredSession().Token;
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
            lock (gate)
            {
                Dictionary<string, object> previous = Read();
                if (String.Equals(Value(previous, "address"), normalized, StringComparison.OrdinalIgnoreCase) &&
                    String.Equals(Value(previous, "username"), username.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    !String.IsNullOrWhiteSpace(Value(previous, "token_protected")))
                    value["token_protected"] = Value(previous, "token_protected");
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

        internal Dictionary<string, object> GetCatalog()
        {
            StoredSession stored = LoadStoredSession();
            Dictionary<string, object> catalog;
            lock (gate) catalog = ReadCatalog();
            if (catalog.Count == 0 ||
                !String.Equals(Value(catalog, "address"), stored.Address, StringComparison.OrdinalIgnoreCase) ||
                !String.Equals(Value(catalog, "username"), stored.Username, StringComparison.OrdinalIgnoreCase))
                return CatalogResult(false, "missing", "尚未同步禅道数据", "", new object[0], true);

            object rawProducts;
            object[] products = catalog.TryGetValue("products", out rawProducts)
                ? ToObjectArray(rawProducts)
                : new object[0];
            object rawUsers;
            object[] users = catalog.TryGetValue("users", out rawUsers)
                ? ToObjectArray(rawUsers)
                : new object[0];
            DateTime syncedAt;
            bool parsed = DateTime.TryParse(Value(catalog, "synced_at"), CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out syncedAt);
            bool needsUpgrade = Value(catalog, "schema_version") != "2" || users.Length == 0;
            bool stale = needsUpgrade || !parsed || DateTime.UtcNow >= syncedAt.AddMonths(CatalogCacheMonths);
            string synced = parsed ? syncedAt.ToString("o", CultureInfo.InvariantCulture) : "";
            Dictionary<string, object> result = CatalogResult(true, stale ? "stale" : "fresh",
                needsUpgrade ? "禅道用户缓存需要更新，正在等待同步" :
                stale ? "禅道缓存已超过一个月，正在等待同步" : "禅道缓存可用", synced, products, stale);
            result["users"] = users;
            result["expires_at"] = parsed
                ? syncedAt.AddMonths(CatalogCacheMonths).ToString("o", CultureInfo.InvariantCulture)
                : "";
            result["cache_months"] = CatalogCacheMonths;
            return result;
        }

        internal Dictionary<string, object> SyncCatalog()
        {
            StoredSession stored = LoadStoredSession();
            Dictionary<string, object> unavailable = RequireSession(stored, "products");
            if (unavailable != null)
                return CatalogResult(false, Value(unavailable, "status"), Value(unavailable, "message"),
                    "", new object[0], true);

            string error;
            bool expired;
            object productResponse = RequestApi(stored,
                "/api.php/v2/products?recPerPage=1000&pageID=1",
                out error, out expired);
            if (productResponse == null)
                return CatalogResult(false, expired ? "expired" : "error", error, "", new object[0], true);

            List<Dictionary<string, object>> products = NormalizeProducts(productResponse);
            object usersResponse = RequestApi(stored,
                "/api.php/v2/users?browseType=inside&orderBy=realname_asc&recPerPage=1000&pageID=1",
                out error, out expired);
            if (usersResponse == null)
                return CatalogResult(false, expired ? "expired" : "error", error, "", new object[0], true);
            Dictionary<string, Dictionary<string, object>> users = NormalizeUsers(usersResponse);

            List<object> catalogUsers = new List<object>();
            foreach (KeyValuePair<string, Dictionary<string, object>> pair in users)
                catalogUsers.Add(NormalizeCatalogUser(pair.Value, users));
            catalogUsers.Sort(delegate(object left, object right)
            {
                return StringComparer.CurrentCultureIgnoreCase.Compare(
                    Value(left as Dictionary<string, object>, "name"),
                    Value(right as Dictionary<string, object>, "name"));
            });

            List<object> catalogProducts = new List<object>();
            foreach (Dictionary<string, object> product in products)
            {
                catalogProducts.Add(new Dictionary<string, object>
                {
                    { "id", Value(product, "id") }, { "name", Value(product, "name") },
                    { "status", Value(product, "status") }
                });
            }

            DateTime syncedAt = DateTime.UtcNow;
            Dictionary<string, object> catalog = new Dictionary<string, object>
            {
                { "schema_version", 2 }, { "address", stored.Address }, { "username", stored.Username },
                { "synced_at", syncedAt.ToString("o", CultureInfo.InvariantCulture) },
                { "products", catalogProducts.ToArray() }, { "users", catalogUsers.ToArray() }
            };
            lock (gate) WriteCatalog(catalog);

            string message = "禅道数据同步完成：" + catalogProducts.Count + " 个产品，" +
                catalogUsers.Count + " 名用户";
            Dictionary<string, object> result = CatalogResult(true, "fresh", message,
                syncedAt.ToString("o", CultureInfo.InvariantCulture), catalogProducts.ToArray(), false);
            result["users"] = catalogUsers.ToArray();
            result["expires_at"] = syncedAt.AddMonths(CatalogCacheMonths).ToString("o", CultureInfo.InvariantCulture);
            result["cache_months"] = CatalogCacheMonths;
            result["product_count"] = catalogProducts.Count;
            result["user_count"] = catalogUsers.Count;
            return result;
        }

        internal Dictionary<string, object> GetProducts()
        {
            StoredSession stored = LoadStoredSession();
            Dictionary<string, object> unavailable = RequireSession(stored, "products");
            if (unavailable != null) return unavailable;

            string error;
            bool expired;
            object response = RequestApi(stored, "/api.php/v2/products?recPerPage=1000&pageID=1",
                out error, out expired);
            if (response == null) return ApiListResult(false, expired ? "expired" : "error", error, "products", new object[0]);

            List<object> products = new List<object>();
            Dictionary<string, object> root = response as Dictionary<string, object>;
            foreach (object item in Items(root, "products"))
            {
                Dictionary<string, object> product = item as Dictionary<string, object>;
                string id = Value(product, "id");
                string name = Value(product, "name");
                if (String.IsNullOrWhiteSpace(id) || String.IsNullOrWhiteSpace(name)) continue;
                products.Add(new Dictionary<string, object>
                {
                    { "id", id }, { "name", name }, { "status", Value(product, "status") }
                });
            }
            return ApiListResult(true, "online", products.Count > 0 ? "产品列表已更新" : "禅道没有返回可用产品",
                "products", products.ToArray());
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
                request.UserAgent = "DeskFlow/1.0";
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
                    string displayName = FirstValue(user, "realname", "name", "account");
                    if (String.IsNullOrWhiteSpace(displayName)) displayName = username;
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

        private Dictionary<string, object> ReadCatalog()
        {
            try
            {
                if (!File.Exists(catalogPath)) return new Dictionary<string, object>();
                return storageSerializer.Deserialize<Dictionary<string, object>>(
                    File.ReadAllText(catalogPath, Encoding.UTF8));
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

        private void WriteCatalog(Dictionary<string, object> value)
        {
            string temporaryPath = catalogPath + ".tmp";
            File.WriteAllText(temporaryPath, storageSerializer.Serialize(value), new UTF8Encoding(false));
            File.Copy(temporaryPath, catalogPath, true);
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

        private object RequestApi(StoredSession stored, string relativeUrl, out string error, out bool expired)
        {
            error = "";
            expired = false;
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(stored.Address + relativeUrl);
                request.Method = "GET";
                request.Accept = "application/json";
                request.UserAgent = "DeskFlow/1.0";
                request.Headers["Token"] = stored.Token;
                request.Timeout = RequestTimeoutMilliseconds;
                request.ReadWriteTimeout = RequestTimeoutMilliseconds;
                request.AllowAutoRedirect = true;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    string body = ReadBody(response);
                    object parsed = ParseObject(body);
                    Dictionary<string, object> root = parsed as Dictionary<string, object>;
                    if (parsed == null)
                    {
                        string detail = String.IsNullOrWhiteSpace(body)
                            ? "响应为空"
                            : LooksLikeHtml(body, response.ContentType) ? "返回了网页内容" : "响应格式不正确";
                        error = ApiDisplayName(relativeUrl) + "接口未返回有效 JSON（" + detail + "）";
                        NativeLog.Write("Zentao API invalid JSON endpoint=" + ApiDisplayName(relativeUrl) +
                            " status=" + (int)response.StatusCode + " contentType=" + (response.ContentType ?? "") +
                            " bytes=" + Encoding.UTF8.GetByteCount(body ?? ""));
                        return null;
                    }
                    if (root != null && String.Equals(Value(root, "status"), "fail", StringComparison.OrdinalIgnoreCase))
                    {
                        error = FirstValue(root, "message", "error", "reason", "msg");
                        if (String.IsNullOrWhiteSpace(error)) error = "禅道接口返回失败";
                        return null;
                    }
                    return parsed;
                }
            }
            catch (WebException exception)
            {
                HttpWebResponse response = exception.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    using (response) { ReadBody(response); }
                    expired = code == 401 || code == 403;
                    error = expired ? "禅道 Token 已过期" : ApiDisplayName(relativeUrl) + "接口返回 HTTP " + code;
                }
                else error = exception.Status == WebExceptionStatus.Timeout
                    ? "请求" + ApiDisplayName(relativeUrl) + "接口超时" : "无法连接禅道：" + exception.Message;
                return null;
            }
            catch (Exception exception)
            {
                error = "请求禅道接口失败：" + exception.Message;
                return null;
            }
        }

        private static bool LooksLikeHtml(string body, string contentType)
        {
            if (!String.IsNullOrWhiteSpace(contentType) &&
                contentType.IndexOf("text/html", StringComparison.OrdinalIgnoreCase) >= 0)
                return true;
            return (body ?? "").TrimStart().StartsWith("<", StringComparison.Ordinal);
        }

        private static string ApiDisplayName(string relativeUrl)
        {
            string value = relativeUrl ?? "";
            if (value.IndexOf("/members", StringComparison.OrdinalIgnoreCase) >= 0) return "执行成员";
            if (value.IndexOf("/executions", StringComparison.OrdinalIgnoreCase) >= 0) return "执行列表";
            if (value.IndexOf("/products", StringComparison.OrdinalIgnoreCase) >= 0) return "产品列表";
            if (value.IndexOf("/users", StringComparison.OrdinalIgnoreCase) >= 0) return "用户列表";
            return "禅道";
        }

        private static Dictionary<string, object> RequireSession(StoredSession stored, string listKey)
        {
            if (!stored.Configured)
                return ApiListResult(false, "unconfigured", "请先在设置中完成禅道配置", listKey, new object[0]);
            if (String.IsNullOrWhiteSpace(stored.Token))
                return ApiListResult(false, "expired", "本地没有可用的禅道 Token", listKey, new object[0]);
            return null;
        }

        private static Dictionary<string, object> ApiListResult(bool ok, string status, string message,
            string listKey, object[] values)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "status", status }, { "message", message ?? "" },
                { listKey, values ?? new object[0] }
            };
        }

        private static List<Dictionary<string, object>> NormalizeProducts(object response)
        {
            List<Dictionary<string, object>> products = new List<Dictionary<string, object>>();
            Dictionary<string, object> root = response as Dictionary<string, object>;
            foreach (object item in Items(root, "products"))
            {
                Dictionary<string, object> product = item as Dictionary<string, object>;
                string id = Value(product, "id");
                string name = Value(product, "name");
                if (id.Length == 0 || name.Length == 0) continue;
                products.Add(new Dictionary<string, object>
                {
                    { "id", id }, { "name", name }, { "status", Value(product, "status") }
                });
            }
            return products;
        }

        private static Dictionary<string, Dictionary<string, object>> NormalizeUsers(object response)
        {
            Dictionary<string, Dictionary<string, object>> users =
                new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            Dictionary<string, object> root = response as Dictionary<string, object>;
            foreach (object item in Items(root, "users"))
            {
                Dictionary<string, object> user = item as Dictionary<string, object>;
                string account = Value(user, "account");
                if (account.Length > 0 && !users.ContainsKey(account)) users.Add(account, user);
            }
            return users;
        }

        private static object[] ToObjectArray(object value)
        {
            IEnumerable sequence = value as IEnumerable;
            if (sequence == null || value is string) return new object[0];
            List<object> values = new List<object>();
            foreach (object item in sequence) values.Add(item);
            return values.ToArray();
        }

        private static IEnumerable<object> Items(Dictionary<string, object> value, string key)
        {
            object raw = null;
            IEnumerable sequence = value != null && value.TryGetValue(key, out raw) ? raw as IEnumerable : null;
            if (sequence == null || raw is string) yield break;
            foreach (object item in sequence) yield return item;
        }

        private static Dictionary<string, object> NormalizeCatalogUser(Dictionary<string, object> value,
            Dictionary<string, Dictionary<string, object>> users)
        {
            string account = Value(value, "account");
            Dictionary<string, object> user;
            users.TryGetValue(account, out user);
            string name = FirstValue(value, "realname", "name");
            if (String.IsNullOrWhiteSpace(name)) name = FirstValue(user, "realname", "name", "account");
            if (String.IsNullOrWhiteSpace(name)) name = account;
            string role = FirstValue(value, "role", "position");
            if (String.IsNullOrWhiteSpace(role)) role = Value(user, "role");
            return new Dictionary<string, object>
            {
                { "account", account }, { "name", name }, { "role", role }
            };
        }

        private static Dictionary<string, object> CatalogResult(bool ok, string status, string message,
            string syncedAt, object[] products, bool stale)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "status", status ?? "" }, { "message", message ?? "" },
                { "synced_at", syncedAt ?? "" }, { "stale", stale },
                { "products", products ?? new object[0] }, { "users", new object[0] }
            };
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

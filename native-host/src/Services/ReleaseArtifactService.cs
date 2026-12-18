using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Iris.Native
{
    // 测试包读取令牌仅保存在原生宿主本地加密存储中；WebView 仅接收制品元数据与下载/安装进度。
    internal sealed class ReleaseArtifactService : IDisposable
    {
        private static readonly string[] Projects = { "neewer-home", "neewer-studio", "neewer-flash", "neewer-teleprompter", "neewer-mic" };
        private static readonly string[] Channels = { "android", "ios-test", "ios-release" };
        private readonly object gate = new object();
        private readonly IPlatformPaths paths;
        private readonly Func<string, string, Dictionary<string, object>> installApk;
        private readonly string endpoint;
        private static readonly byte[] TokenEntropy = Encoding.UTF8.GetBytes("Iris.ReleaseReadToken.v1");
        private readonly string tokenPath;
        private readonly string environmentToken;
        private string token;
        private string tokenError = "";
        private bool hasSavedToken;
        private readonly HashSet<HttpWebRequest> requests = new HashSet<HttpWebRequest>();
        private Dictionary<string, object> state = new Dictionary<string, object> {
            { "ok", true }, { "status", "idle" }, { "message", "" }, { "operation_id", "" },
            { "operation", "download" }, { "artifact_id", "" }, { "serial", "" },
            { "bytes_received", 0L }, { "total_bytes", 0L }, { "progress", 0 }, { "path", "" }
        };
        private bool disposed;

        internal ReleaseArtifactService(IPlatformPaths platformPaths, AndroidDeviceService devices)
            : this(platformPaths, devices.InstallApk,
                ReadEnvironment("IRIS_RELEASE_ENDPOINT", "", "http://192.168.2.82"),
                ReadEnvironment("IRIS_RELEASE_READ_TOKEN", "RELEASE_READ_TOKEN", "")) { }

        internal ReleaseArtifactService(IPlatformPaths platformPaths,
            Func<string, string, Dictionary<string, object>> installer, string address, string accessToken)
        {
            if (platformPaths == null) throw new ArgumentNullException("platformPaths");
            if (installer == null) throw new ArgumentNullException("installer");
            paths = platformPaths;
            installApk = installer;
            endpoint = (address ?? "").Trim().TrimEnd('/');
            environmentToken = (accessToken ?? "").Trim();
            token = environmentToken;
            tokenPath = Path.Combine(paths.UserDataDirectory, "release_token.dat");
            try
            {
                if (File.Exists(tokenPath))
                {
                    token = Encoding.UTF8.GetString(ProtectedData.Unprotect(
                        File.ReadAllBytes(tokenPath), TokenEntropy, DataProtectionScope.CurrentUser));
                    hasSavedToken = token.Length > 0;
                }
            }
            catch
            {
                token = "";
                tokenError = "已保存的测试包读取令牌无法读取，请重新配置";
            }
        }

        internal string DownloadDirectory { get { return Path.Combine(paths.DownloadsDirectory, "Iris", "TestPackages"); } }
        internal bool HasTransferInProgress { get { lock (gate) return IsBusy(); } }

        internal Dictionary<string, object> GetTokenSettings()
        {
            lock (gate) return new Dictionary<string, object> {
                { "ok", tokenError.Length == 0 }, { "configured", token.Length > 0 },
                { "source", hasSavedToken ? "saved" : token.Length > 0 ? "environment" : "none" },
                { "message", tokenError }
            };
        }

        internal Dictionary<string, object> SaveToken(string value)
        {
            string next = (value ?? "").Trim();
            if (next.Length > 8192 || next.Any(character => Char.IsControl(character) || Char.IsWhiteSpace(character)))
                return Fail("请输入有效的读取令牌，不包含 Bearer 前缀或空白字符");
            lock (gate)
            {
                if (disposed) return Fail("测试包服务已关闭");
                if (IsBusy()) return Fail("测试包任务正在进行，请等待完成后修改令牌");
                string temporary = tokenPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    Directory.CreateDirectory(paths.UserDataDirectory);
                    if (next.Length == 0)
                    {
                        if (File.Exists(tokenPath)) File.Delete(tokenPath);
                    }
                    else
                    {
                        File.WriteAllBytes(temporary, ProtectedData.Protect(
                            Encoding.UTF8.GetBytes(next), TokenEntropy, DataProtectionScope.CurrentUser));
                        if (File.Exists(tokenPath)) File.Replace(temporary, tokenPath, null);
                        else File.Move(temporary, tokenPath);
                    }
                    hasSavedToken = next.Length > 0;
                    token = hasSavedToken ? next : environmentToken;
                    tokenError = "";
                    Dictionary<string, object> result = GetTokenSettings();
                    result["message"] = hasSavedToken ? "测试包读取令牌已保存并立即生效" : "已清除本地令牌配置";
                    return result;
                }
                catch { return Fail("无法保存测试包读取令牌，请检查用户配置目录权限"); }
                finally { try { if (File.Exists(temporary)) File.Delete(temporary); } catch { } }
            }
        }

        private string GetToken()
        {
            lock (gate)
            {
                if (tokenError.Length > 0) throw new InvalidOperationException(tokenError);
                if (token.Length == 0) throw new InvalidOperationException("未配置测试包读取令牌，请在调试模式的系统设置中配置");
                return token;
            }
        }

        internal Dictionary<string, object> GetLatest(string project, string channel)
        {
            try
            {
                Dictionary<string, object> artifact = GetJson("/api/v1/releases/latest" + Filter(project, channel)) as Dictionary<string, object>;
                if (artifact == null) return new Dictionary<string, object> { { "ok", true }, { "artifact", null } };
                ValidateArtifact(artifact, "");
                return new Dictionary<string, object> { { "ok", true }, { "artifact", artifact } };
            }
            catch (Exception error)
            {
                if (IsNotFound(error)) return new Dictionary<string, object> { { "ok", true }, { "artifact", null } };
                return Fail(ErrorMessage(error));
            }
        }

        internal Dictionary<string, object> GetDetail(string id)
        {
            if (!ValidId(id)) return Fail("测试包制品 ID 无效");
            return ReadArtifact("/api/v1/releases/" + Uri.EscapeDataString(id), id);
        }

        internal Dictionary<string, object> GetHistory(string project, string channel, int limit)
        {
            try
            {
                object parsed = GetJson("/api/v1/releases" + Filter(project, channel) +
                    "&limit=" + (limit <= 0 ? 150 : Math.Min(150, limit)).ToString(CultureInfo.InvariantCulture));
                object[] items = parsed as object[];
                if (items == null) throw new InvalidDataException("历史版本响应应为数组");
                foreach (object item in items) ValidateArtifact(item as Dictionary<string, object>, "");
                return new Dictionary<string, object> { { "ok", true }, { "items", items } };
            }
            catch (Exception error)
            {
                if (IsNotFound(error)) return new Dictionary<string, object> { { "ok", true }, { "items", new object[0] } };
                return Fail(ErrorMessage(error));
            }
        }

        internal Dictionary<string, object> GetDownloadState()
        {
            lock (gate) return new Dictionary<string, object>(state);
        }

        internal Dictionary<string, object> StartDownload(string id) { return Start(id, "download", ""); }
        internal Dictionary<string, object> StartInstall(string id, string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return Fail("请先选择已连接的 Android 设备");
            return Start(id, "install", serial);
        }

        private Dictionary<string, object> Start(string id, string operation, string serial)
        {
            if (!ValidId(id)) return Fail("测试包制品 ID 无效");
            lock (gate)
            {
                if (disposed) return Fail("测试包服务已关闭");
                try { GetToken(); } catch (Exception error) { return Fail(error.Message); }
                if (IsBusy()) return Fail("另一个测试包任务正在进行，请等待完成");
                state = new Dictionary<string, object> {
                    { "ok", true }, { "status", "downloading" }, { "operation", operation },
                    { "operation_id", Guid.NewGuid().ToString("N") }, { "message", "正在准备下载测试包" },
                    { "artifact_id", id }, { "serial", serial ?? "" }, { "bytes_received", 0L },
                    { "total_bytes", 0L }, { "progress", 0 }, { "path", "" }
                };
            }
            ThreadPool.QueueUserWorkItem(delegate { DownloadAndMaybeInstall(id, operation, serial); });
            return GetDownloadState();
        }

        private void DownloadAndMaybeInstall(string id, string operation, string serial)
        {
            string partial = "";
            try
            {
                Dictionary<string, object> detail = GetDetail(id);
                if (!JsonUtil.BoolValue(Get(detail, "ok"), false))
                    throw new InvalidOperationException(Text(detail, "message"));
                Dictionary<string, object> artifact = detail["artifact"] as Dictionary<string, object>;
                string channel = Text(artifact, "channel");
                string fileName = SafeFileName(Text(artifact, "fileName"), id, channel);
                if (operation == "install" &&
                    ((channel.Length > 0 && channel != "android") || !fileName.EndsWith(".apk", StringComparison.OrdinalIgnoreCase)))
                    throw new InvalidOperationException("当前仅支持向 Android 设备安装 APK，IPA 请下载到电脑");
                long expectedSize;
                Int64.TryParse(Text(artifact, "size"), out expectedSize);
                string expectedHash = Text(artifact, "sha256");
                if (expectedHash.Length > 0 && !Regex.IsMatch(expectedHash, "^[a-fA-F0-9]{64}$"))
                    throw new InvalidDataException("服务端返回的测试包 SHA-256 无效");
                string directory = Path.Combine(paths.LocalDataDirectory, "ReleasePackages", id);
                Directory.CreateDirectory(directory);
                string cachedPath = Path.Combine(directory, fileName);
                // 仅当服务端提供了 SHA-256 且本地缓存文件大小与哈希均匹配时才复用缓存。
                bool cached = expectedHash.Length > 0 && File.Exists(cachedPath) &&
                    (expectedSize <= 0 || new FileInfo(cachedPath).Length == expectedSize) &&
                    String.Equals(HashFile(cachedPath), expectedHash, StringComparison.OrdinalIgnoreCase);
                if (!cached)
                {
                    partial = cachedPath + ".partial";
                    DownloadFile(id, partial, expectedSize);
                    SetMessage("正在校验测试包");
                    if (expectedHash.Length > 0 && !String.Equals(HashFile(partial), expectedHash, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("测试包 SHA-256 校验失败，请重新下载");
                    ThrowIfDisposed();
                    if (File.Exists(cachedPath)) File.Delete(cachedPath);
                    File.Move(partial, cachedPath);
                    partial = "";
                }
                ThrowIfDisposed();
                if (operation == "download")
                {
                    // 按制品 ID 分目录存放，防止同名历史构建互相覆盖。
                    string destinationDirectory = Path.Combine(DownloadDirectory, id);
                    Directory.CreateDirectory(destinationDirectory);
                    string destination = Path.Combine(destinationDirectory, fileName);
                    File.Copy(cachedPath, destination, true);
                    Finish(true, "测试包已下载到电脑", destination, artifact);
                    return;
                }
                lock (gate) { state["status"] = "installing"; state["message"] = "正在安装到设备，请保持连接"; state["progress"] = 100; }
                Dictionary<string, object> result = installApk(serial, cachedPath);
                if (!JsonUtil.BoolValue(Get(result, "ok"), false))
                    throw new InvalidOperationException(Text(result, "message"));
                Finish(true, "测试包已安装到设备", cachedPath, artifact);
            }
            catch (Exception error)
            {
                string message = ErrorMessage(error);
                Finish(false, message, "", null);
                NativeLog.Event("release-artifact.failed", new Dictionary<string, object> {
                    { "artifact_id", id }, { "operation", operation }, { "error", message }
                });
            }
            finally
            {
                if (partial.Length > 0) try { File.Delete(partial); } catch { }
            }
        }

        private void DownloadFile(string id, string destination, long expectedSize)
        {
            HttpWebRequest request = CreateRequest("/api/v1/releases/" + Uri.EscapeDataString(id) + "/download", 30000);
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (Stream input = response.GetResponseStream())
                using (FileStream output = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    RequireSuccess(response);
                    long total = response.ContentLength > 0 ? response.ContentLength : expectedSize;
                    long received = 0;
                    lock (gate) { state["total_bytes"] = total; state["message"] = "正在下载测试包"; }
                    byte[] buffer = new byte[128 * 1024];
                    int count;
                    while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        ThrowIfDisposed();
                        received += count;
                        output.Write(buffer, 0, count);
                        lock (gate) {
                            state["bytes_received"] = received;
                            state["progress"] = total > 0 ? (int)Math.Min(99, received * 100L / total) : 0;
                        }
                    }
                    if (received == 0 || (total > 0 && received != total) || (expectedSize > 0 && received != expectedSize))
                        throw new InvalidDataException("测试包下载不完整，请重新下载");
                    output.Flush(true);
                }
            }
            finally { lock (gate) requests.Remove(request); }
        }

        private Dictionary<string, object> ReadArtifact(string path, string id)
        {
            try
            {
                Dictionary<string, object> artifact = GetJson(path) as Dictionary<string, object>;
                ValidateArtifact(artifact, id);
                return new Dictionary<string, object> { { "ok", true }, { "artifact", artifact } };
            }
            catch (Exception error) { return Fail(ErrorMessage(error)); }
        }

        private object GetJson(string path)
        {
            HttpWebRequest request = CreateRequest(path, 15000);
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    RequireSuccess(response);
                    return JsonUtil.CreateSerializer().DeserializeObject(reader.ReadToEnd());
                }
            }
            finally { lock (gate) requests.Remove(request); }
        }

        private HttpWebRequest CreateRequest(string path, int timeout)
        {
            string requestToken = GetToken();
            Uri address;
            if (!Uri.TryCreate(endpoint, UriKind.Absolute, out address) ||
                (address.Scheme != "http" && address.Scheme != "https") || address.UserInfo.Length > 0)
                throw new InvalidOperationException("测试包服务地址无效");
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(endpoint + path);
            request.Method = "GET";
            request.Timeout = timeout;
            request.ReadWriteTimeout = timeout;
            request.AllowAutoRedirect = false;
            request.Headers[HttpRequestHeader.Authorization] = "Bearer " + requestToken;
            lock (gate) { ThrowIfDisposed(); requests.Add(request); }
            return request;
        }

        private static void RequireSuccess(HttpWebResponse response)
        {
            if (response.StatusCode != HttpStatusCode.OK)
                throw new InvalidOperationException("测试包服务返回 HTTP " + (int)response.StatusCode);
        }

        private static string Filter(string project, string channel)
        {
            // 前端请求必须始终限定在合法的测试项目与发布渠道白名单内。
            if (!Projects.Contains(project) || !Channels.Contains(channel))
                throw new ArgumentException("请选择有效的测试项目和发布渠道");
            return "?project=" + Uri.EscapeDataString(project) + "&channel=" + Uri.EscapeDataString(channel);
        }

        private static void ValidateArtifact(Dictionary<string, object> artifact, string id)
        {
            string actualId = Text(artifact, "id");
            if (!ValidId(actualId) || (id.Length > 0 && id != actualId))
                throw new InvalidDataException("测试包元数据缺少有效的制品 ID 或与请求不一致");
        }

        private static bool ValidId(string id) { return id != null && Regex.IsMatch(id, "^[A-Za-z0-9_-]{1,160}$"); }
        private bool IsBusy() { return Text(state, "status") == "downloading" || Text(state, "status") == "installing"; }
        private void ThrowIfDisposed() { lock (gate) { if (disposed) throw new OperationCanceledException("测试包任务已取消"); } }
        private void SetMessage(string message) { lock (gate) state["message"] = message; }
        private void Finish(bool ok, string message, string path, Dictionary<string, object> artifact)
        {
            lock (gate) {
                state["ok"] = ok; state["status"] = ok ? "success" : "error";
                state["message"] = message; state["path"] = path; state["artifact"] = artifact;
                if (ok) state["progress"] = 100;
            }
        }

        private static Dictionary<string, object> Fail(string message) { return new Dictionary<string, object> { { "ok", false }, { "message", message } }; }
        private static object Get(Dictionary<string, object> value, string key) { object result; return value != null && value.TryGetValue(key, out result) ? result : null; }
        private static string Text(Dictionary<string, object> value, string key) { return JsonUtil.StringValue(Get(value, key), ""); }
        private static string ReadEnvironment(string name, string fallback, string defaultValue)
        {
            string value = Environment.GetEnvironmentVariable(name);
            if (String.IsNullOrWhiteSpace(value) && fallback.Length > 0) value = Environment.GetEnvironmentVariable(fallback);
            return String.IsNullOrWhiteSpace(value) ? defaultValue : value.Trim();
        }
        private static bool IsNotFound(Exception error)
        {
            WebException web = error as WebException;
            HttpWebResponse response = web != null ? web.Response as HttpWebResponse : null;
            if (response == null || response.StatusCode != HttpStatusCode.NotFound) return false;
            response.Dispose();
            return true;
        }
        private static string ErrorMessage(Exception error)
        {
            WebException web = error as WebException;
            if (web != null)
            {
                HttpWebResponse response = web.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    response.Dispose();
                    if (code == 401 || code == 403) return "测试包读取令牌无效或没有访问权限";
                    if (code == 404) return "当前没有可用测试包，或该版本已被移除";
                    return "测试包服务返回 HTTP " + code;
                }
                return web.Status == WebExceptionStatus.Timeout ? "测试包服务请求超时，请重试" : "无法连接测试包服务，请检查网络后重试";
            }
            if (error is ArgumentException) return "测试包服务响应或请求参数无效";
            return error.Message;
        }
        private static string HashFile(string path)
        {
            using (SHA256 sha = SHA256.Create()) using (FileStream stream = File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
        private static string SafeFileName(string name, string id, string channel)
        {
            if (String.IsNullOrWhiteSpace(name)) name = id + (channel == "android" ? ".apk" : channel.StartsWith("ios-") ? ".ipa" : "");
            name = Path.GetFileName(name).Trim().TrimEnd('.');
            foreach (char invalid in Path.GetInvalidFileNameChars()) name = name.Replace(invalid, '_');
            if (String.IsNullOrWhiteSpace(name) || name.Length > 180 ||
                Regex.IsMatch(name, "^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\\.|$)", RegexOptions.IgnoreCase))
                throw new InvalidDataException("测试包文件名无效");
            return name;
        }

        public void Dispose()
        {
            HttpWebRequest[] pending;
            lock (gate) { disposed = true; pending = requests.ToArray(); }
            foreach (HttpWebRequest request in pending) try { request.Abort(); } catch { }
        }
    }
}

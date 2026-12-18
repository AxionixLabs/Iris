using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace Iris.Native
{
    /// <summary>
    /// 线上主题查询与按需下载安装服务：
    /// 从内网主题索引接口获取主题清单，下载 .iristheme 包后严格校验文件大小与 SHA-256，
    /// 再交由 <see cref="ThemeBundleStore"/> 验证运行包完整性并安装到本地在线主题目录。
    /// </summary>
    internal sealed class OnlineThemeService : IDisposable
    {
        private const string DefaultIndexEndpoint = "http://192.168.2.82/iris/themes/index.json";
        private const int MaxIndexBytes = 2 * 1024 * 1024;
        private const int MaxBundleBytes = 64 * 1024 * 1024;
        private const int MaxPreviewBytes = 4 * 1024 * 1024;

        private sealed class OnlineThemeEntry
        {
            internal string Id;
            internal string Name;
            internal string Description;
            internal string Version;
            internal long Size;
            internal string Sha256;
            internal string DownloadUrl;
            internal Uri ResolvedUri;
            internal Uri PreviewUri;
            internal Uri PreviewDarkUri;
            internal Uri PreviewLightUri;
            internal string PreviewUrl;
            internal string PreviewDarkUrl;
            internal string PreviewLightUrl;

            internal Dictionary<string, object> ToDictionary()
            {
                var result = new Dictionary<string, object>
                {
                    { "id", Id },
                    { "name", Name },
                    { "description", Description },
                    { "version", Version },
                    { "size", Size },
                    { "sha256", Sha256 },
                    { "downloadUrl", DownloadUrl }
                };
                if (!String.IsNullOrEmpty(PreviewUrl)) result["previewUrl"] = PreviewUrl;
                var urls = new Dictionary<string, object>();
                if (!String.IsNullOrEmpty(PreviewDarkUrl)) urls["dark"] = PreviewDarkUrl;
                if (!String.IsNullOrEmpty(PreviewLightUrl)) urls["light"] = PreviewLightUrl;
                if (urls.Count > 0) result["previewUrls"] = urls;
                return result;
            }
        }

        private readonly object gate = new object();
        private readonly ThemeBundleStore bundles;
        private readonly Action onInstalled;
        private readonly string endpoint;
        private readonly HashSet<HttpWebRequest> requests = new HashSet<HttpWebRequest>();
        private readonly HashSet<string> installing = new HashSet<string>(StringComparer.Ordinal);
        private Dictionary<string, OnlineThemeEntry> cachedById = new Dictionary<string, OnlineThemeEntry>(StringComparer.Ordinal);
        private bool disposed;

        internal OnlineThemeService(ThemeBundleStore bundleStore, Action onThemeInstalled, string indexEndpoint = null)
        {
            if (bundleStore == null) throw new ArgumentNullException("bundleStore");
            bundles = bundleStore;
            onInstalled = onThemeInstalled;
            string configured = indexEndpoint == null
                ? ReadEnvironment("IRIS_THEME_ENDPOINT", DefaultIndexEndpoint)
                : indexEndpoint.Trim();
            endpoint = String.IsNullOrWhiteSpace(configured) ? DefaultIndexEndpoint : configured.Trim();
        }

        internal Dictionary<string, object> GetThemes()
        {
            try
            {
                List<OnlineThemeEntry> entries = FetchIndex();
                CachePreviews(entries);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "items", entries.Select(item => (object)item.ToDictionary()).ToArray() },
                    { "endpoint", endpoint }
                };
            }
            catch (Exception error)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "message", ErrorMessage(error, "线上主题列表加载失败") },
                    { "items", new object[0] }
                };
            }
        }

        internal Dictionary<string, object> InstallTheme(string id)
        {
            string normalizedId = (id ?? "").Trim();
            if (!Regex.IsMatch(normalizedId, "^[a-z][a-z0-9-]{0,63}$") || normalizedId == "none")
                return Fail("主题标识无效");

            OnlineThemeEntry entry = null;
            bool lockTaken = false;
            try
            {
                lock (gate)
                {
                    ThrowIfDisposed();
                    cachedById.TryGetValue(normalizedId, out entry);
                }
                if (entry == null)
                {
                    FetchIndex();
                    lock (gate)
                    {
                        ThrowIfDisposed();
                        cachedById.TryGetValue(normalizedId, out entry);
                    }
                }
                if (entry == null) return Fail("线上主题列表中未找到主题：" + normalizedId);

                lock (gate)
                {
                    ThrowIfDisposed();
                    if (!installing.Add(normalizedId)) return Fail("该主题正在下载中，请稍候");
                    lockTaken = true;
                }

                byte[] bytes = DownloadBundle(entry);
                object[] refreshed = bundles.InstallOnline(entry.Id, entry.Version, entry.Size, entry.Sha256, bytes);
                if (onInstalled != null) onInstalled();
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "id", entry.Id },
                    { "version", entry.Version },
                    { "hash", entry.Sha256 },
                    { "items", refreshed }
                };
            }
            catch (Exception error)
            {
                return Fail(ErrorMessage(error, "主题下载安装失败"));
            }
            finally
            {
                if (lockTaken)
                {
                    lock (gate) installing.Remove(normalizedId);
                }
            }
        }

        public void Dispose()
        {
            HttpWebRequest[] active;
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                active = requests.ToArray();
                requests.Clear();
            }
            foreach (HttpWebRequest request in active)
            {
                try { request.Abort(); } catch { }
            }
        }

        private List<OnlineThemeEntry> FetchIndex()
        {
            Uri indexUri = ValidateEndpoint(endpoint);
            HttpWebRequest request = CreateRequest(indexUri, 8000);
            string body;
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    RequireSuccess(response);
                    byte[] raw = ReadStreamBytes(response, MaxIndexBytes, -1);
                    body = Encoding.UTF8.GetString(raw);
                }
            }
            finally
            {
                lock (gate) requests.Remove(request);
            }

            Dictionary<string, object> payload = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(body);
            if (payload == null) throw new InvalidDataException("线上主题清单格式无效");
            object rawSchema;
            if (!payload.TryGetValue("schemaVersion", out rawSchema) || JsonUtil.IntValue(rawSchema, 0) != 1)
                throw new InvalidDataException("线上主题清单版本不受支持");
            object rawThemes;
            IList themes = payload.TryGetValue("themes", out rawThemes) ? rawThemes as IList : null;
            if (themes == null) throw new InvalidDataException("线上主题清单缺少 themes 列表");

            var list = new List<OnlineThemeEntry>();
            var map = new Dictionary<string, OnlineThemeEntry>(StringComparer.Ordinal);
            foreach (object itemObj in themes)
            {
                Dictionary<string, object> item = itemObj as Dictionary<string, object>;
                if (item == null) continue;
                OnlineThemeEntry entry = ParseEntry(item, indexUri);
                if (entry == null || map.ContainsKey(entry.Id)) continue;
                map[entry.Id] = entry;
                list.Add(entry);
            }
            lock (gate)
            {
                ThrowIfDisposed();
                cachedById = map;
            }
            return list;
        }

        private byte[] DownloadBundle(OnlineThemeEntry entry)
        {
            HttpWebRequest request = CreateRequest(entry.ResolvedUri, 30000);
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    RequireSuccess(response);
                    return ReadStreamBytes(response, MaxBundleBytes, entry.Size);
                }
            }
            finally
            {
                lock (gate) requests.Remove(request);
            }
        }

        private byte[] ReadStreamBytes(HttpWebResponse response, int maxBytes, long expectedSize)
        {
            if (expectedSize > 0 && response.ContentLength > 0 && response.ContentLength != expectedSize)
                throw new InvalidDataException("主题包响应大小与清单不一致");
            if (response.ContentLength > maxBytes)
                throw new InvalidDataException("响应内容超过允许的大小上限");

            using (Stream input = response.GetResponseStream())
            using (MemoryStream output = new MemoryStream())
            {
                if (input == null) throw new InvalidDataException("服务端未返回内容");
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    ThrowIfDisposed();
                    if (output.Length + read > maxBytes)
                        throw new InvalidDataException("主题内容超过大小限制");
                    output.Write(buffer, 0, read);
                }
                if (expectedSize > 0 && output.Length != expectedSize)
                    throw new InvalidDataException("主题包文件大小校验失败");
                return output.ToArray();
            }
        }

        private HttpWebRequest CreateRequest(Uri uri, int timeoutMs)
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(uri);
            request.Method = "GET";
            request.Timeout = timeoutMs;
            request.ReadWriteTimeout = timeoutMs;
            request.AllowAutoRedirect = false;
            lock (gate)
            {
                ThrowIfDisposed();
                requests.Add(request);
            }
            return request;
        }

        private static OnlineThemeEntry ParseEntry(Dictionary<string, object> item, Uri indexUri)
        {
            string id = Text(item, "id").Trim();
            string name = Text(item, "name").Trim();
            string description = Text(item, "description").Trim();
            string version = Text(item, "version").Trim();
            string sha256 = Text(item, "sha256").Trim().ToLowerInvariant();
            string downloadUrl = Text(item, "downloadUrl").Trim();
            long size = LongValue(item, "size");

            if (!Regex.IsMatch(id, "^[a-z][a-z0-9-]{0,63}$") || id == "none") return null;
            if (String.IsNullOrEmpty(name) || name.Length > 64) return null;
            if (description.Length > 300) description = description.Substring(0, 300);
            if (!Regex.IsMatch(version, "^[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.-]+)?$")) return null;
            if (size <= 0 || size > MaxBundleBytes) return null;
            if (!Regex.IsMatch(sha256, "^[a-f0-9]{64}$")) return null;
            if (String.IsNullOrEmpty(downloadUrl) || downloadUrl.Contains("..")) return null;

            Uri resolved;
            if (!Uri.TryCreate(indexUri, downloadUrl, out resolved)) return null;
            if (!String.Equals(resolved.Scheme, indexUri.Scheme, StringComparison.OrdinalIgnoreCase) ||
                !String.Equals(resolved.Host, indexUri.Host, StringComparison.OrdinalIgnoreCase) ||
                resolved.Port != indexUri.Port ||
                resolved.UserInfo.Length > 0)
                return null;

            Uri darkPreviewUri;
            Uri lightPreviewUri;
            Uri previewUri = ResolveEntryPreviewUris(item, indexUri, out darkPreviewUri, out lightPreviewUri);
            return new OnlineThemeEntry
            {
                Id = id,
                Name = name,
                Description = description,
                Version = version,
                Size = size,
                Sha256 = sha256,
                DownloadUrl = downloadUrl,
                ResolvedUri = resolved,
                PreviewUri = previewUri,
                PreviewDarkUri = darkPreviewUri,
                PreviewLightUri = lightPreviewUri
            };
        }

        private static Uri ResolveEntryPreviewUris(Dictionary<string, object> item, Uri indexUri, out Uri darkUri, out Uri lightUri)
        {
            Uri previewUri = ResolvePreviewUri(Text(item, "previewUrl"), indexUri);
            darkUri = null;
            lightUri = null;
            object rawUrls;
            Dictionary<string, object> map = item.TryGetValue("previewUrls", out rawUrls) ? rawUrls as Dictionary<string, object> : null;
            if (map != null)
            {
                darkUri = ResolvePreviewUri(Text(map, "dark"), indexUri);
                lightUri = ResolvePreviewUri(Text(map, "light"), indexUri);
            }
            if (darkUri == null) darkUri = previewUri;
            if (lightUri == null) lightUri = previewUri;
            if (previewUri == null) previewUri = lightUri ?? darkUri;
            return previewUri;
        }

        private static Uri ResolvePreviewUri(string rawUrl, Uri indexUri)
        {
            string trimmed = (rawUrl ?? "").Trim();
            if (String.IsNullOrEmpty(trimmed) || trimmed.Contains("..")) return null;
            Uri resolved;
            if (!Uri.TryCreate(indexUri, trimmed, out resolved)) return null;
            if (!String.Equals(resolved.Scheme, indexUri.Scheme, StringComparison.OrdinalIgnoreCase) ||
                !String.Equals(resolved.Host, indexUri.Host, StringComparison.OrdinalIgnoreCase) ||
                resolved.Port != indexUri.Port ||
                resolved.UserInfo.Length > 0)
                return null;
            if (!Regex.IsMatch(resolved.AbsolutePath, "\\.(svg|webp|png|jpg|jpeg|avif|gif)$", RegexOptions.IgnoreCase))
                return null;
            return resolved;
        }

        private void CachePreviews(List<OnlineThemeEntry> entries)
        {
            var unique = new Dictionary<string, Uri>(StringComparer.Ordinal);
            foreach (OnlineThemeEntry entry in entries)
            {
                foreach (Uri uri in new[] { entry.PreviewUri, entry.PreviewDarkUri, entry.PreviewLightUri })
                {
                    if (uri != null && !unique.ContainsKey(uri.AbsoluteUri))
                        unique[uri.AbsoluteUri] = uri;
                }
            }
            if (unique.Count == 0) return;

            string previewDir = Path.Combine(bundles.CacheRoot, "previews");
            try { Directory.CreateDirectory(previewDir); }
            catch (Exception error)
            {
                NativeLog.Write("Online theme preview dir create failed: " + error.Message);
                AssignFallbackPreviewUrls(entries);
                return;
            }

            var resolvedUrls = new Dictionary<string, string>(StringComparer.Ordinal);
            var mapGate = new object();
            Parallel.ForEach(unique.Values, new ParallelOptions { MaxDegreeOfParallelism = 6 }, uri =>
            {
                string served = uri.AbsoluteUri;
                try
                {
                    string fileName = SafePreviewFileName(uri);
                    string target = Path.Combine(previewDir, fileName);
                    FileInfo existing = new FileInfo(target);
                    if (!existing.Exists || existing.Length <= 0)
                    {
                        byte[] bytes = DownloadPreviewBytes(uri);
                        if (bytes.Length > 0)
                        {
                            string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
                            try
                            {
                                File.WriteAllBytes(temp, bytes);
                                if (File.Exists(target)) File.Replace(temp, target, null); else File.Move(temp, target);
                            }
                            finally
                            {
                                if (File.Exists(temp)) try { File.Delete(temp); } catch { }
                            }
                        }
                    }
                    if (File.Exists(target))
                        served = "https://iris-themes.local/previews/" + Uri.EscapeDataString(fileName);
                }
                catch (Exception error)
                {
                    NativeLog.Write("Online theme preview cache failed (" + uri.AbsolutePath + "): " + error.Message);
                }
                lock (mapGate) resolvedUrls[uri.AbsoluteUri] = served;
            });

            foreach (OnlineThemeEntry entry in entries)
            {
                entry.PreviewUrl = LookupPreviewUrl(entry.PreviewUri, resolvedUrls);
                entry.PreviewDarkUrl = LookupPreviewUrl(entry.PreviewDarkUri, resolvedUrls);
                entry.PreviewLightUrl = LookupPreviewUrl(entry.PreviewLightUri, resolvedUrls);
            }
        }

        private static void AssignFallbackPreviewUrls(List<OnlineThemeEntry> entries)
        {
            foreach (OnlineThemeEntry entry in entries)
            {
                entry.PreviewUrl = entry.PreviewUri == null ? "" : entry.PreviewUri.AbsoluteUri;
                entry.PreviewDarkUrl = entry.PreviewDarkUri == null ? "" : entry.PreviewDarkUri.AbsoluteUri;
                entry.PreviewLightUrl = entry.PreviewLightUri == null ? "" : entry.PreviewLightUri.AbsoluteUri;
            }
        }

        private static string LookupPreviewUrl(Uri uri, Dictionary<string, string> resolvedUrls)
        {
            if (uri == null) return "";
            string served;
            return resolvedUrls.TryGetValue(uri.AbsoluteUri, out served) ? served : uri.AbsoluteUri;
        }

        private byte[] DownloadPreviewBytes(Uri uri)
        {
            HttpWebRequest request = CreateRequest(uri, 5000);
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    RequireSuccess(response);
                    return ReadStreamBytes(response, MaxPreviewBytes, -1);
                }
            }
            finally
            {
                lock (gate) requests.Remove(request);
            }
        }

        private static string SafePreviewFileName(Uri uri)
        {
            string baseName = Path.GetFileName(uri.AbsolutePath) ?? "";
            if (Regex.IsMatch(baseName, "^[a-z0-9][a-z0-9._-]{0,127}\\.(svg|webp|png|jpg|jpeg|avif|gif)$", RegexOptions.IgnoreCase))
                return baseName;
            string ext = Path.GetExtension(uri.AbsolutePath);
            if (!Regex.IsMatch(ext, "^\\.(svg|webp|png|jpg|jpeg|avif|gif)$", RegexOptions.IgnoreCase)) ext = ".png";
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(uri.AbsoluteUri));
                return "preview-" + BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant().Substring(0, 16) + ext.ToLowerInvariant();
            }
        }

        private static Uri ValidateEndpoint(string address)
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri) ||
                (uri.Scheme != "http" && uri.Scheme != "https") ||
                uri.UserInfo.Length > 0)
                throw new InvalidOperationException("线上主题服务地址无效");
            return uri;
        }

        private static void RequireSuccess(HttpWebResponse response)
        {
            if (response.StatusCode != HttpStatusCode.OK)
                throw new InvalidOperationException("线上主题服务返回 HTTP " + (int)response.StatusCode);
        }

        private void ThrowIfDisposed()
        {
            if (disposed) throw new OperationCanceledException("线上主题服务已关闭");
        }

        private static Dictionary<string, object> Fail(string message)
        {
            return new Dictionary<string, object> { { "ok", false }, { "message", message } };
        }

        private static string Text(Dictionary<string, object> map, string key)
        {
            object value;
            return map != null && map.TryGetValue(key, out value) ? JsonUtil.StringValue(value, "") : "";
        }

        private static long LongValue(Dictionary<string, object> map, string key)
        {
            object value;
            if (map == null || !map.TryGetValue(key, out value) || value == null) return 0;
            try { return Convert.ToInt64(value); }
            catch { return 0; }
        }

        private static string ReadEnvironment(string name, string fallback)
        {
            string value = Environment.GetEnvironmentVariable(name);
            return String.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
        }

        private static string ErrorMessage(Exception error, string fallback)
        {
            WebException web = error as WebException;
            if (web != null)
            {
                HttpWebResponse response = web.Response as HttpWebResponse;
                if (response != null) return "线上主题服务返回 HTTP " + (int)response.StatusCode;
                if (web.Status == WebExceptionStatus.Timeout) return "连接线上主题服务超时";
                return "无法连接线上主题服务";
            }
            return String.IsNullOrWhiteSpace(error.Message) ? fallback : error.Message;
        }
    }
}

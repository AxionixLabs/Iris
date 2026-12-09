using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    /// <summary>
    /// 应用在线自动更新服务：负责版本清单检查、更新包下载与 SHA-256 校验、解压暂存及拉起 DeskFlow.Updater 助手。
    /// </summary>
    internal sealed class UpdateService
    {
        private const long MaximumPackageBytes = 512L * 1024L * 1024L;
        private readonly object sync = new object();
        private readonly IPlatformPaths paths;
        private readonly Func<string> endpointProvider;
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
        private string status = "idle";
        private string message = "尚未检查更新";
        private string availableVersion = "";
        private string packageUrl = "";
        private string packageSha256 = "";
        private string readyDirectory = "";
        private string[] releaseNotes = new string[0];
        private bool mandatory;
        private long bytesReceived;
        private long totalBytes;
        private bool downloadRunning;

        internal UpdateService(IPlatformPaths platformPaths, Func<string> updateEndpointProvider)
        {
            if (platformPaths == null) throw new ArgumentNullException("platformPaths");
            if (updateEndpointProvider == null) throw new ArgumentNullException("updateEndpointProvider");
            paths = platformPaths;
            endpointProvider = updateEndpointProvider;
        }

        internal static string ResolveEndpoint(string serviceEndpoint)
        {
            Uri serviceUri;
            if (!Uri.TryCreate((serviceEndpoint ?? "").Trim(), UriKind.Absolute, out serviceUri) ||
                (serviceUri.Scheme != Uri.UriSchemeHttp && serviceUri.Scheme != Uri.UriSchemeHttps))
                return "";
            return new Uri(serviceUri.GetLeftPart(UriPartial.Authority) + "/deskflow/Version").ToString();
        }

        internal Dictionary<string, object> GetState()
        {
            lock (sync) return Snapshot();
        }

        internal bool IsScheduled
        {
            get { lock (sync) return status == "scheduled"; }
        }

        /// <summary>向更新接口拉取版本清单并校验必要字段（更新包 URL、SHA-256、大小）与版本号大小关系。</summary>
        internal Dictionary<string, object> CheckForUpdate()
        {
            string endpoint = UpdateEndpoint();
            string checkId = Guid.NewGuid().ToString("N");
            Stopwatch timer = Stopwatch.StartNew();
            NativeLog.Event("update.check.start", new Dictionary<string, object>
            {
                { "check_id", checkId }, { "endpoint", endpoint }, { "current_version", ApplicationVersion.Current }
            });
            lock (sync)
            {
                if (downloadRunning)
                {
                    NativeLog.Write("update.check.skipped check_id=" + checkId + " reason=download_running");
                    return Snapshot();
                }
                status = "checking";
                message = "正在检查更新";
                bytesReceived = 0;
                totalBytes = 0;
            }

            try
            {
                if (String.IsNullOrWhiteSpace(endpoint))
                    throw new InvalidOperationException("尚未配置更新服务地址");
                string json = ReadText(BuildCheckSource(endpoint), checkId);
                Dictionary<string, object> response = serializer.Deserialize<Dictionary<string, object>>(json);
                if (response == null) throw new InvalidDataException("更新接口返回格式无效");
                object dataRaw;
                Dictionary<string, object> payload = response.TryGetValue("data", out dataRaw)
                    ? dataRaw as Dictionary<string, object>
                    : null;
                if (payload == null) payload = response;
                object updateRaw;
                bool updateAvailable = payload.TryGetValue("updateAvailable", out updateRaw) &&
                    JsonUtil.BoolValue(updateRaw, false);
                string nextVersion = OptionalString(payload, "latestVersion");
                if (!updateAvailable)
                {
                    lock (sync)
                    {
                        availableVersion = nextVersion;
                        packageUrl = "";
                        packageSha256 = "";
                        releaseNotes = new string[0];
                        mandatory = false;
                        readyDirectory = "";
                        status = "up_to_date";
                        message = "当前已是最新版本";
                        LogCheckResult(checkId, timer);
                        return Snapshot();
                    }
                }
                if (String.IsNullOrWhiteSpace(nextVersion))
                    throw new InvalidDataException("更新接口缺少 latestVersion");
                string nextPackageUrl = ResolveUrl(endpoint, RequiredString(payload, "downloadUrl"));
                string nextSha256 = RequiredString(payload, "sha256").ToLowerInvariant();
                if (!Regex.IsMatch(nextSha256, "^[0-9a-f]{64}$"))
                    throw new InvalidDataException("更新包 SHA-256 无效");
                long expectedSize = LongValue(payload, "size");
                if (expectedSize < 0 || expectedSize > MaximumPackageBytes)
                    throw new InvalidDataException("更新包大小无效");
                string[] notes = StringArray(payload, "releaseNotes");
                bool forced = BoolValue(payload, "mandatory");
                int comparison = CompareVersions(nextVersion, ApplicationVersion.Current);

                lock (sync)
                {
                    availableVersion = nextVersion;
                    packageUrl = nextPackageUrl;
                    packageSha256 = nextSha256;
                    totalBytes = expectedSize;
                    releaseNotes = notes;
                    mandatory = forced;
                    readyDirectory = "";
                    status = comparison > 0 ? "available" : "up_to_date";
                    message = comparison > 0 ? "发现新版本 " + nextVersion : "当前已是最新版本";
                    LogCheckResult(checkId, timer);
                    return Snapshot();
                }
            }
            catch (Exception exception)
            {
                NativeLog.Event("update.check.failed", new Dictionary<string, object>
                {
                    { "check_id", checkId }, { "elapsed_ms", timer.ElapsedMilliseconds }, { "endpoint", endpoint },
                    { "exception", exception.ToString() }
                });
                return Fail("检查更新失败：" + exception.Message);
            }
        }

        private void LogCheckResult(string checkId, Stopwatch timer)
        {
            NativeLog.Event("update.check.complete", new Dictionary<string, object>
            {
                { "check_id", checkId }, { "elapsed_ms", timer.ElapsedMilliseconds }, { "state", Snapshot() },
                { "download_url", packageUrl }, { "sha256", packageSha256 }
            });
        }

        internal Dictionary<string, object> StartDownload()
        {
            NativeLog.Write("update.download.requested");
            lock (sync)
            {
                if (downloadRunning)
                {
                    NativeLog.Write("update.download.skipped reason=already_running");
                    return Snapshot();
                }
                if (status != "available" && status != "failed")
                {
                    message = "当前没有可下载的更新";
                    NativeLog.Event("update.download.skipped", Snapshot());
                    return Snapshot();
                }
                if (String.IsNullOrWhiteSpace(availableVersion) || String.IsNullOrWhiteSpace(packageUrl))
                {
                    status = "failed";
                    message = "更新包信息不完整，请重新检查";
                    NativeLog.Event("update.download.skipped", Snapshot());
                    return Snapshot();
                }
                downloadRunning = true;
                status = "downloading";
                message = "正在下载更新";
                bytesReceived = 0;
            }
            ThreadPool.QueueUserWorkItem(delegate { DownloadAndStage(); });
            return GetState();
        }

        /// <summary>启动后台更新助手进程，待当前宿主退出后切换版本指针并重启。</summary>
        internal Dictionary<string, object> BeginApply(int processId)
        {
            NativeLog.Write("update.apply.requested pid=" + processId);
            string target;
            string version;
            lock (sync)
            {
                if (status != "ready" || !Directory.Exists(readyDirectory))
                {
                    NativeLog.Write("update.apply.skipped reason=not_ready");
                    return Result(false, "更新尚未准备完成");
                }
                target = readyDirectory;
                version = availableVersion;
                status = "applying";
                message = "正在重启并应用更新";
            }

            try
            {
                string helper = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "DeskFlow.Updater.exe");
                if (!File.Exists(helper)) throw new FileNotFoundException("缺少更新助手", helper);
                string currentFile = Path.Combine(paths.ApplicationInstallDirectory, "current.json");
                Directory.CreateDirectory(paths.ApplicationInstallDirectory);
                string arguments = "--pid " + processId +
                    " --target " + Quote(target) +
                    " --version " + Quote(version) +
                    " --current " + Quote(currentFile) +
                    " --launcher " + Quote(paths.StableLauncherPath) +
                    " --previous-version " + Quote(ApplicationVersion.Current) +
                    " --previous-path " + Quote(AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar));
                NativeLog.Write("update.apply.launch helper=" + helper + " args=" + arguments);
                Process.Start(new ProcessStartInfo
                {
                    FileName = helper,
                    Arguments = arguments,
                    WorkingDirectory = Path.GetDirectoryName(helper),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
                NativeLog.Write("update.apply.helper_started version=" + version);
                return Result(true, "更新助手已启动");
            }
            catch (Exception exception)
            {
                NativeLog.Write("update.apply.failed " + exception);
                return Fail("无法应用更新：" + exception.Message);
            }
        }

        /// <summary>将更新版本指针写入 current.json，安排在下次启动时自动生效。</summary>
        internal Dictionary<string, object> ScheduleApply()
        {
            NativeLog.Write("update.schedule.requested");
            string target;
            string version;
            lock (sync)
            {
                if (status != "ready" || !Directory.Exists(readyDirectory))
                {
                    NativeLog.Write("update.schedule.skipped reason=not_ready");
                    return Result(false, "更新尚未准备完成");
                }
                target = readyDirectory;
                version = availableVersion;
            }

            try
            {
                string currentFile = Path.Combine(paths.ApplicationInstallDirectory, "current.json");
                Directory.CreateDirectory(paths.ApplicationInstallDirectory);
                Dictionary<string, object> pointer = new Dictionary<string, object>
                {
                    { "version", version },
                    { "path", target },
                    { "previousVersion", ApplicationVersion.Current },
                    { "previousPath", AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar) },
                    { "updatedAt", DateTime.UtcNow.ToString("o") }
                };
                WriteAtomic(currentFile, serializer.Serialize(pointer));
                NativeLog.Event("update.schedule.saved", pointer);
                lock (sync)
                {
                    status = "scheduled";
                    message = "更新将在下次启动时生效";
                    return Snapshot();
                }
            }
            catch (Exception exception)
            {
                NativeLog.Write("update.schedule.failed " + exception);
                return Fail("无法安排更新：" + exception.Message);
            }
        }

        private void DownloadAndStage()
        {
            string partial = "";
            Stopwatch timer = Stopwatch.StartNew();
            NativeLog.Event("update.download.start", new Dictionary<string, object>
            {
                { "version", availableVersion }, { "source", packageUrl }, { "expected_sha256", packageSha256 },
                { "expected_bytes", totalBytes }, { "cache_dir", paths.UpdateCacheDirectory }
            });
            try
            {
                Directory.CreateDirectory(paths.UpdateCacheDirectory);
                string safeVersion = SafeVersion(availableVersion);
                partial = Path.Combine(paths.UpdateCacheDirectory, "DeskFlow-" + safeVersion + ".zip.partial");
                DownloadFile(packageUrl, partial);
                string actualHash = HashFile(partial);
                NativeLog.Event("update.download.hash", new Dictionary<string, object>
                {
                    { "actual_sha256", actualHash }, { "expected_sha256", packageSha256 },
                    { "bytes", new FileInfo(partial).Length }
                });
                if (!String.Equals(actualHash, packageSha256, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("更新包校验失败");
                string staged = ExtractPackage(partial, safeVersion, actualHash.Substring(0, 8));
                lock (sync)
                {
                    readyDirectory = staged;
                    status = "ready";
                    message = "版本 " + availableVersion + " 已准备完成";
                    downloadRunning = false;
                    NativeLog.Event("update.download.ready", new Dictionary<string, object>
                    {
                        { "elapsed_ms", timer.ElapsedMilliseconds }, { "directory", staged }, { "state", Snapshot() }
                    });
                }
            }
            catch (Exception exception)
            {
                NativeLog.Write("update.download.failed elapsed_ms=" + timer.ElapsedMilliseconds + " error=" + exception);
                lock (sync) downloadRunning = false;
                Fail("下载更新失败：" + exception.Message);
            }
            finally
            {
                if (partial.Length > 0 && File.Exists(partial))
                {
                    try { File.Delete(partial); NativeLog.Write("update.download.partial_removed path=" + partial); }
                    catch (Exception exception) { NativeLog.Write("update.download.cleanup_failed " + exception); }
                }
            }
        }

        private void DownloadFile(string source, string destination)
        {
            NativeLog.Write("update.download.transfer source=" + source + " destination=" + destination);
            Uri uri;
            if (Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile)
            {
                using (FileStream input = File.OpenRead(uri.LocalPath))
                {
                    lock (sync) totalBytes = input.Length;
                    CopyWithProgress(input, destination, input.Length);
                }
                return;
            }
            if (Path.IsPathRooted(source))
            {
                using (FileStream input = File.OpenRead(source))
                {
                    lock (sync) totalBytes = input.Length;
                    CopyWithProgress(input, destination, input.Length);
                }
                return;
            }

            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(source);
            request.UserAgent = "DeskFlow/" + ApplicationVersion.Current;
            request.Timeout = 30000;
            request.ReadWriteTimeout = 30000;
            Stopwatch timer = Stopwatch.StartNew();
            LogRequest("download", request);
            try
            {
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (Stream input = response.GetResponseStream())
                {
                    LogResponse("download", response, timer);
                    long length = response.ContentLength;
                    if (length > MaximumPackageBytes) throw new InvalidDataException("更新包超过 512 MiB 限制");
                    lock (sync) if (length > 0) totalBytes = length;
                    CopyWithProgress(input, destination, length);
                }
            }
            catch (WebException exception)
            {
                LogHttpFailure("download", source, exception, timer);
                throw;
            }
        }

        private void CopyWithProgress(Stream input, string destination, long expectedLength)
        {
            byte[] buffer = new byte[128 * 1024];
            long received = 0;
            int lastProgress = -1;
            using (FileStream output = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                int count;
                while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    received += count;
                    if (received > MaximumPackageBytes) throw new InvalidDataException("更新包超过 512 MiB 限制");
                    output.Write(buffer, 0, count);
                    lock (sync)
                    {
                        bytesReceived = received;
                        if (expectedLength > 0) totalBytes = expectedLength;
                    }
                    int progress = expectedLength > 0 ? (int)Math.Min(100, received * 100L / expectedLength) : -1;
                    if (progress != lastProgress)
                    {
                        NativeLog.Write("update.download.progress bytes=" + received + " total_bytes=" + expectedLength + " percent=" + progress);
                        lastProgress = progress;
                    }
                }
                output.Flush(true);
                NativeLog.Write("update.download.transfer_complete bytes=" + received + " expected_bytes=" + expectedLength);
            }
        }

        /// <summary>安全解压更新 ZIP 到独立版本目录，校验防目录穿越、核心文件存在性与 version.json 一致性。</summary>
        private string ExtractPackage(string archivePath, string safeVersion, string hashPrefix)
        {
            string applications = Path.Combine(paths.ApplicationInstallDirectory, "App");
            Directory.CreateDirectory(applications);
            string target = Path.Combine(applications, safeVersion + "-" + hashPrefix);
            NativeLog.Write("update.extract.start archive=" + archivePath + " target=" + target);
            if (File.Exists(Path.Combine(target, "DeskFlow.Native.exe")))
            {
                NativeLog.Write("update.extract.reused target=" + target);
                return target;
            }
            string temporary = Path.Combine(applications, ".install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temporary);
            try
            {
                string prefix = Path.GetFullPath(temporary).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                using (ZipArchive archive = ZipFile.OpenRead(archivePath))
                {
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        NativeLog.Write("update.extract.entry name=" + entry.FullName + " bytes=" + entry.Length);
                        string relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        string destination = Path.GetFullPath(Path.Combine(temporary, relative));
                        if (!destination.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("更新包包含无效路径");
                        if (String.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destination);
                            continue;
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(destination));
                        using (Stream input = entry.Open())
                        using (FileStream output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            input.CopyTo(output);
                    }
                }
                if (!File.Exists(Path.Combine(temporary, "DeskFlow.Native.exe")) ||
                    !File.Exists(Path.Combine(temporary, "version.json")))
                    throw new InvalidDataException("更新包缺少必要文件");
                string stagedVersion = ReadVersion(Path.Combine(temporary, "version.json"));
                if (!String.Equals(stagedVersion, availableVersion, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("更新包版本与清单不一致");
                try { Directory.Move(temporary, target); }
                catch (IOException)
                {
                    if (!File.Exists(Path.Combine(target, "DeskFlow.Native.exe"))) throw;
                }
                NativeLog.Write("update.extract.complete target=" + target);
                return target;
            }
            finally
            {
                if (Directory.Exists(temporary))
                {
                    try { Directory.Delete(temporary, true); }
                    catch (Exception exception) { NativeLog.Write("update.extract.cleanup_failed " + exception); }
                }
            }
        }

        private Dictionary<string, object> Snapshot()
        {
            int progress = totalBytes > 0 ? (int)Math.Min(100, bytesReceived * 100L / totalBytes) : 0;
            return new Dictionary<string, object>
            {
                { "ok", status != "failed" },
                { "status", status },
                { "message", message },
                { "current_version", ApplicationVersion.Current },
                { "available_version", availableVersion },
                { "release_notes", releaseNotes },
                { "mandatory", mandatory },
                { "bytes_received", bytesReceived },
                { "total_bytes", totalBytes },
                { "progress", progress },
                { "update_endpoint", UpdateEndpoint() }
            };
        }

        private Dictionary<string, object> Fail(string value)
        {
            lock (sync)
            {
                status = "failed";
                message = value;
                NativeLog.Event("update.state.failed", Snapshot());
                return Snapshot();
            }
        }

        private string UpdateEndpoint()
        {
            return (endpointProvider() ?? "").Trim();
        }

        private string BuildCheckSource(string endpoint)
        {
            Uri uri;
            if (Path.IsPathRooted(endpoint) ||
                (Uri.TryCreate(endpoint, UriKind.Absolute, out uri) && uri.IsFile))
                return endpoint;
            string separator = endpoint.IndexOf('?') >= 0 ? "&" : "?";
            return endpoint + separator + "currentVersion=" + Uri.EscapeDataString(ApplicationVersion.Current);
        }

        private static string ReadText(string source, string checkId)
        {
            Stopwatch timer = Stopwatch.StartNew();
            NativeLog.Write("update.manifest.read check_id=" + checkId + " source=" + source);
            Uri uri;
            string body;
            if (Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile)
                body = File.ReadAllText(uri.LocalPath);
            else if (Path.IsPathRooted(source)) body = File.ReadAllText(source);
            else using (WebClient client = new UpdateWebClient(checkId))
            {
                client.Headers[HttpRequestHeader.UserAgent] = "DeskFlow Update Client";
                client.Encoding = Encoding.UTF8;
                body = client.DownloadString(source);
            }
            NativeLog.Event("update.manifest.body", new Dictionary<string, object>
            {
                { "check_id", checkId }, { "elapsed_ms", timer.ElapsedMilliseconds }, { "characters", body.Length }, { "body", body }
            });
            return body;
        }

        private sealed class UpdateWebClient : WebClient
        {
            private readonly string checkId;
            internal UpdateWebClient(string id) { checkId = id; }
            protected override WebResponse GetWebResponse(WebRequest request)
            {
                Stopwatch timer = Stopwatch.StartNew();
                LogRequest(checkId, request);
                try
                {
                    WebResponse response = base.GetWebResponse(request);
                    LogResponse(checkId, response, timer);
                    return response;
                }
                catch (WebException exception)
                {
                    LogHttpFailure(checkId, request.RequestUri.ToString(), exception, timer);
                    throw;
                }
            }
        }

        private static void LogRequest(string operation, WebRequest request)
        {
            NativeLog.Event("update.http.request", new Dictionary<string, object>
            {
                { "operation", operation }, { "method", request.Method }, { "url", request.RequestUri.ToString() },
                { "timeout_ms", request.Timeout }, { "headers", HeaderValues(request.Headers) }
            });
        }

        private static void LogResponse(string operation, WebResponse response, Stopwatch timer)
        {
            HttpWebResponse http = response as HttpWebResponse;
            NativeLog.Event("update.http.response", new Dictionary<string, object>
            {
                { "operation", operation }, { "url", response.ResponseUri.ToString() },
                { "status", http == null ? 0 : (int)http.StatusCode }, { "elapsed_ms", timer.ElapsedMilliseconds },
                { "content_length", response.ContentLength }, { "headers", HeaderValues(response.Headers) }
            });
        }

        private static Dictionary<string, object> HeaderValues(WebHeaderCollection headers)
        {
            Dictionary<string, object> values = new Dictionary<string, object>();
            if (headers != null) foreach (string key in headers.AllKeys) values[key] = headers[key];
            return values;
        }

        private static void LogHttpFailure(string operation, string source, WebException exception, Stopwatch timer)
        {
            string body = "";
            try
            {
                if (exception.Response != null)
                {
                    LogResponse(operation, exception.Response, timer);
                    using (WebResponse response = exception.Response)
                    using (Stream stream = response.GetResponseStream())
                    using (StreamReader reader = new StreamReader(stream, Encoding.UTF8)) body = reader.ReadToEnd();
                }
            }
            catch (Exception readError) { body = "Unable to read error response: " + readError; }
            NativeLog.Event("update.http.failed", new Dictionary<string, object>
            {
                { "operation", operation }, { "url", source }, { "elapsed_ms", timer.ElapsedMilliseconds },
                { "web_status", exception.Status.ToString() }, { "body", body }, { "exception", exception.ToString() }
            });
        }

        private static string ResolveUrl(string manifestUrl, string package)
        {
            Uri packageUri;
            if (Uri.TryCreate(package, UriKind.Absolute, out packageUri)) return packageUri.ToString();
            if (Path.IsPathRooted(package)) return package;
            Uri manifestUri;
            if (Uri.TryCreate(manifestUrl, UriKind.Absolute, out manifestUri))
            {
                if (manifestUri.IsFile) return Path.Combine(Path.GetDirectoryName(manifestUri.LocalPath), package);
                return new Uri(manifestUri, package).ToString();
            }
            return Path.Combine(Path.GetDirectoryName(manifestUrl), package);
        }

        private static string HashFile(string path)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream stream = File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }

        private static string ReadVersion(string path)
        {
            Dictionary<string, object> value = new JavaScriptSerializer()
                .Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
            return RequiredString(value, "version");
        }

        private static void WriteAtomic(string path, string content)
        {
            string temporary = path + ".new-" + Guid.NewGuid().ToString("N");
            File.WriteAllText(temporary, content);
            try
            {
                if (File.Exists(path))
                {
                    string backup = path + ".bak";
                    File.Replace(temporary, path, backup, true);
                    try { File.Delete(backup); } catch { }
                }
                else File.Move(temporary, path);
            }
            finally
            {
                if (File.Exists(temporary)) try { File.Delete(temporary); } catch { }
            }
        }

        /// <summary>对比语义化版本号（支持预发布后缀比较）。</summary>
        internal static int CompareVersions(string left, string right)
        {
            Version leftVersion;
            Version rightVersion;
            string leftCore = (left ?? "").Split('-')[0];
            string rightCore = (right ?? "").Split('-')[0];
            if (!Version.TryParse(NormalizeVersion(leftCore), out leftVersion)) return -1;
            if (!Version.TryParse(NormalizeVersion(rightCore), out rightVersion)) return 1;
            int comparison = leftVersion.CompareTo(rightVersion);
            if (comparison != 0) return comparison;
            bool leftPrerelease = (left ?? "").Contains("-");
            bool rightPrerelease = (right ?? "").Contains("-");
            if (leftPrerelease == rightPrerelease) return String.Compare(left, right, StringComparison.OrdinalIgnoreCase);
            return leftPrerelease ? -1 : 1;
        }

        private static string NormalizeVersion(string value)
        {
            string[] values = value.Split('.');
            if (values.Length == 1) return value + ".0.0";
            if (values.Length == 2) return value + ".0";
            return value;
        }

        private static string SafeVersion(string value)
        {
            string safe = Regex.Replace(value ?? "", "[^A-Za-z0-9._-]", "-");
            if (String.IsNullOrWhiteSpace(safe)) throw new InvalidDataException("更新版本号无效");
            return safe;
        }

        private static string RequiredString(Dictionary<string, object> value, string key)
        {
            object raw;
            string result = value != null && value.TryGetValue(key, out raw) ? Convert.ToString(raw).Trim() : "";
            if (String.IsNullOrWhiteSpace(result)) throw new InvalidDataException("更新清单缺少 " + key);
            return result;
        }

        private static string OptionalString(Dictionary<string, object> value, string key)
        {
            object raw;
            return value != null && value.TryGetValue(key, out raw) && raw != null
                ? Convert.ToString(raw).Trim()
                : "";
        }

        private static long LongValue(Dictionary<string, object> value, string key)
        {
            object raw;
            if (value == null || !value.TryGetValue(key, out raw) || raw == null) return 0;
            long result;
            return Int64.TryParse(Convert.ToString(raw), out result) ? result : 0;
        }

        private static bool BoolValue(Dictionary<string, object> value, string key)
        {
            object raw;
            return value != null && value.TryGetValue(key, out raw) && JsonUtil.BoolValue(raw, false);
        }

        private static string[] StringArray(Dictionary<string, object> value, string key)
        {
            object raw = null;
            System.Collections.IEnumerable items = value != null && value.TryGetValue(key, out raw)
                ? raw as System.Collections.IEnumerable
                : null;
            if (items == null || raw is string) return new string[0];
            List<string> result = new List<string>();
            foreach (object item in items)
            {
                string text = Convert.ToString(item).Trim();
                if (text.Length > 0) result.Add(text);
            }
            return result.ToArray();
        }

        private static Dictionary<string, object> Result(bool ok, string value)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", value } };
        }

        private static string Quote(string value)
        {
            return "\"" + (value ?? "").Replace("\"", "\\\"") + "\"";
        }
    }
}

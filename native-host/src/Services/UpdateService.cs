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

        internal Dictionary<string, object> CheckForUpdate()
        {
            string endpoint = UpdateEndpoint();
            lock (sync)
            {
                if (downloadRunning) return Snapshot();
                status = "checking";
                message = "正在检查更新";
                bytesReceived = 0;
                totalBytes = 0;
            }

            try
            {
                if (String.IsNullOrWhiteSpace(endpoint))
                    throw new InvalidOperationException("尚未配置更新服务地址");
                string json = ReadText(BuildCheckSource(endpoint));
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
                    return Snapshot();
                }
            }
            catch (Exception exception)
            {
                return Fail("检查更新失败：" + exception.Message);
            }
        }

        internal Dictionary<string, object> StartDownload()
        {
            lock (sync)
            {
                if (downloadRunning) return Snapshot();
                if (status != "available" && status != "failed")
                {
                    message = "当前没有可下载的更新";
                    return Snapshot();
                }
                if (String.IsNullOrWhiteSpace(availableVersion) || String.IsNullOrWhiteSpace(packageUrl))
                {
                    status = "failed";
                    message = "更新包信息不完整，请重新检查";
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

        internal Dictionary<string, object> BeginApply(int processId)
        {
            string target;
            string version;
            lock (sync)
            {
                if (status != "ready" || !Directory.Exists(readyDirectory))
                    return Result(false, "更新尚未准备完成");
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
                Process.Start(new ProcessStartInfo
                {
                    FileName = helper,
                    Arguments = arguments,
                    WorkingDirectory = Path.GetDirectoryName(helper),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
                return Result(true, "更新助手已启动");
            }
            catch (Exception exception)
            {
                return Fail("无法应用更新：" + exception.Message);
            }
        }

        internal Dictionary<string, object> ScheduleApply()
        {
            string target;
            string version;
            lock (sync)
            {
                if (status != "ready" || !Directory.Exists(readyDirectory))
                    return Result(false, "更新尚未准备完成");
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
                lock (sync)
                {
                    status = "scheduled";
                    message = "更新将在下次启动时生效";
                    return Snapshot();
                }
            }
            catch (Exception exception)
            {
                return Fail("无法安排更新：" + exception.Message);
            }
        }

        private void DownloadAndStage()
        {
            string partial = "";
            try
            {
                Directory.CreateDirectory(paths.UpdateCacheDirectory);
                string safeVersion = SafeVersion(availableVersion);
                partial = Path.Combine(paths.UpdateCacheDirectory, "DeskFlow-" + safeVersion + ".zip.partial");
                DownloadFile(packageUrl, partial);
                string actualHash = HashFile(partial);
                if (!String.Equals(actualHash, packageSha256, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("更新包校验失败");
                string staged = ExtractPackage(partial, safeVersion, actualHash.Substring(0, 8));
                lock (sync)
                {
                    readyDirectory = staged;
                    status = "ready";
                    message = "版本 " + availableVersion + " 已准备完成";
                    downloadRunning = false;
                }
            }
            catch (Exception exception)
            {
                lock (sync) downloadRunning = false;
                Fail("下载更新失败：" + exception.Message);
            }
            finally
            {
                if (partial.Length > 0 && File.Exists(partial))
                {
                    try { File.Delete(partial); } catch { }
                }
            }
        }

        private void DownloadFile(string source, string destination)
        {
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
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            using (Stream input = response.GetResponseStream())
            {
                long length = response.ContentLength;
                if (length > MaximumPackageBytes) throw new InvalidDataException("更新包超过 512 MiB 限制");
                lock (sync) if (length > 0) totalBytes = length;
                CopyWithProgress(input, destination, length);
            }
        }

        private void CopyWithProgress(Stream input, string destination, long expectedLength)
        {
            byte[] buffer = new byte[128 * 1024];
            long received = 0;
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
                }
                output.Flush(true);
            }
        }

        private string ExtractPackage(string archivePath, string safeVersion, string hashPrefix)
        {
            string applications = Path.Combine(paths.ApplicationInstallDirectory, "App");
            Directory.CreateDirectory(applications);
            string target = Path.Combine(applications, safeVersion + "-" + hashPrefix);
            if (File.Exists(Path.Combine(target, "DeskFlow.Native.exe"))) return target;
            string temporary = Path.Combine(applications, ".install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temporary);
            try
            {
                string prefix = Path.GetFullPath(temporary).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                using (ZipArchive archive = ZipFile.OpenRead(archivePath))
                {
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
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
                return target;
            }
            finally
            {
                if (Directory.Exists(temporary))
                {
                    try { Directory.Delete(temporary, true); } catch { }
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

        private static string ReadText(string source)
        {
            Uri uri;
            if (Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile)
                return File.ReadAllText(uri.LocalPath);
            if (Path.IsPathRooted(source)) return File.ReadAllText(source);
            using (WebClient client = new WebClient())
            {
                client.Headers[HttpRequestHeader.UserAgent] = "DeskFlow Update Client";
                client.Encoding = Encoding.UTF8;
                return client.DownloadString(source);
            }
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

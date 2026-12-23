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

namespace Iris.Native
{
    /// <summary>
    /// 应用在线自动更新服务：负责版本清单检查、更新包下载与 SHA-256 校验、解压暂存及拉起 Iris.Updater 助手。
    /// </summary>
    internal sealed class UpdateService
    {
        private const long MaximumPackageBytes = 512L * 1024L * 1024L;
        private const int InitialCheckDelay = 60 * 1000;
        private const int RegularCheckDelay = 6 * 60 * 60 * 1000;
        private const int FirstRetryDelay = 5 * 60 * 1000;
        private const int MaximumRetryDelay = 60 * 60 * 1000;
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
        private Timer backgroundTimer;
        private bool backgroundRunning;
        private bool backgroundNetworkFailure;
        private string automaticRestartEndpoint = "";
        private int retryDelay = FirstRetryDelay;

        internal event Action<Dictionary<string, object>> StateChanged;

        private void NotifyStateChanged(Dictionary<string, object> snapshot)
        {
            Action<Dictionary<string, object>> handler = StateChanged;
            if (handler == null || snapshot == null) return;
            try { handler(snapshot); }
            catch { }
        }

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

        internal void StartBackgroundChecks()
        {
            lock (sync)
            {
                if (backgroundTimer == null)
                    backgroundTimer = new Timer(RunBackgroundCheck, null, InitialCheckDelay, Timeout.Infinite);
            }
        }

        internal void RescheduleBackgroundCheck()
        {
            lock (sync)
            {
                if (!backgroundRunning && backgroundTimer != null)
                    backgroundTimer.Change(InitialCheckDelay, Timeout.Infinite);
            }
        }

        internal void StopBackgroundChecks()
        {
            lock (sync)
            {
                if (backgroundTimer != null) backgroundTimer.Dispose();
                backgroundTimer = null;
            }
        }

        private void RunBackgroundCheck(object ignored)
        {
            string endpoint = UpdateEndpoint();
            lock (sync)
            {
                if (backgroundTimer == null || backgroundRunning) return;
                if (!CanCheckInBackground(endpoint, ApplicationVersion.DebugVersionEditable))
                {
                    NativeLog.Write("update.background.skipped reason=endpoint_not_allowed endpoint=" + endpoint +
                        " debug=" + ApplicationVersion.DebugVersionEditable);
                    return;
                }
                if (status == "scheduled" || status == "applying") return;
                if (downloadRunning || status == "checking" || status == "ready")
                {
                    backgroundTimer.Change(InitialCheckDelay, Timeout.Infinite);
                    return;
                }
                backgroundRunning = true;
                backgroundNetworkFailure = false;
            }
            try
            {
                Dictionary<string, object> result = CheckForUpdate(endpoint, true);
                if (String.Equals(result["status"] as string, "downloading", StringComparison.Ordinal))
                    DownloadAndStage(endpoint);
            }
            catch (Exception exception)
            {
                NativeLog.Write("update.background.failed " + exception.Message);
            }
            finally
            {
                lock (sync)
                {
                    backgroundRunning = false;
                    int delay = backgroundNetworkFailure ? retryDelay : RegularCheckDelay;
                    retryDelay = backgroundNetworkFailure ? Math.Min(retryDelay * 2, MaximumRetryDelay) : FirstRetryDelay;
                    if (!String.Equals(endpoint, UpdateEndpoint(), StringComparison.Ordinal))
                        delay = InitialCheckDelay;
                    if (backgroundTimer != null && status != "scheduled")
                        backgroundTimer.Change(delay, Timeout.Infinite);
                }
            }
        }

        /// <summary>向更新接口拉取版本清单并校验必要字段（更新包 URL、SHA-256、大小）与版本号大小关系。</summary>
        internal Dictionary<string, object> CheckForUpdate()
        {
            return CheckForUpdate(UpdateEndpoint(), false);
        }

        private Dictionary<string, object> CheckForUpdate(string endpoint, bool background)
        {
            string checkId = Guid.NewGuid().ToString("N");
            Stopwatch timer = Stopwatch.StartNew();
            NativeLog.Event("update.check.start", new Dictionary<string, object>
            {
                { "check_id", checkId }, { "endpoint", endpoint }, { "current_version", ApplicationVersion.Current }
            });
            Dictionary<string, object> checkingSnapshot;
            lock (sync)
            {
                if ((!background && backgroundRunning) || downloadRunning || status == "checking" ||
                    status == "ready" || status == "scheduled" || status == "applying")
                {
                    NativeLog.Write("update.check.reused check_id=" + checkId + " status=" + status);
                    return Snapshot();
                }
                status = "checking";
                message = "正在检查更新";
                bytesReceived = 0;
                totalBytes = 0;
                packageUrl = "";
                checkingSnapshot = Snapshot();
            }
            NotifyStateChanged(checkingSnapshot);

            try
            {
                if (String.IsNullOrWhiteSpace(endpoint))
                    throw new InvalidOperationException("尚未配置更新服务地址");
                string json = ReadText(BuildCheckSource(endpoint), checkId, background);
                Dictionary<string, object> response = serializer.Deserialize<Dictionary<string, object>>(json);
                if (response == null) throw new InvalidDataException("更新接口返回格式无效");
                object dataRaw;
                Dictionary<string, object> payload = response.TryGetValue("data", out dataRaw)
                    ? dataRaw as Dictionary<string, object>
                    : null;
                if (payload == null) payload = response;
                object updateRaw;
                bool hasUpdateFlag = payload.TryGetValue("updateAvailable", out updateRaw);
                if (background && (!hasUpdateFlag || !(updateRaw is bool)))
                    throw new InvalidDataException("更新接口未返回有效的 updateAvailable");
                bool updateAvailable = hasUpdateFlag && JsonUtil.BoolValue(updateRaw, false);
                string nextVersion = OptionalString(payload, "latestVersion");
                if (!updateAvailable)
                {
                    Dictionary<string, object> result;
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
                        result = Snapshot();
                    }
                    NotifyStateChanged(result);
                    return result;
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
                if (background && comparison > 0)
                {
                    ValidateBackgroundRelease(nextVersion, nextPackageUrl, expectedSize, ApplicationVersion.DebugVersionEditable);
                    string target = VersionDirectory(SafeVersion(nextVersion), nextSha256);
                    if (UpdateStartup.WasRejected(paths.ApplicationInstallDirectory, target))
                        throw new InvalidDataException("该更新包启动验收失败，已保留当前版本");
                }

                Dictionary<string, object> finalResult;
                bool notifyFinal = true;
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
                    if (background && comparison > 0)
                    {
                        if (backgroundTimer == null || !String.Equals(endpoint, UpdateEndpoint(), StringComparison.Ordinal))
                        {
                            notifyFinal = false;
                            return Snapshot();
                        }
                        MarkDownloading();
                    }
                    LogCheckResult(checkId, timer);
                    finalResult = Snapshot();
                }
                if (notifyFinal) NotifyStateChanged(finalResult);
                return finalResult;
            }
            catch (Exception exception)
            {
                if (background) backgroundNetworkFailure = exception is WebException;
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
            Dictionary<string, object> snapshot;
            Dictionary<string, object> failedSnapshot = null;
            lock (sync)
            {
                if (downloadRunning || backgroundRunning)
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
                    failedSnapshot = Snapshot();
                    NativeLog.Event("update.download.skipped", failedSnapshot);
                }
                else
                {
                    MarkDownloading();
                    snapshot = Snapshot();
                    goto Started;
                }
            }
            NotifyStateChanged(failedSnapshot);
            return failedSnapshot;
        Started:
            NotifyStateChanged(snapshot);
            ThreadPool.QueueUserWorkItem(delegate { DownloadAndStage(); });
            return GetState();
        }

        private void MarkDownloading()
        {
            downloadRunning = true;
            status = "downloading";
            message = "正在下载更新";
            bytesReceived = 0;
        }

        /// <summary>安排候选版启动验收，并让更新助手在当前宿主退出后重启 Iris。</summary>
        internal bool AutomaticRestartReady
        {
            get
            {
                lock (sync) return status == "scheduled" && automaticRestartEndpoint.Length != 0 &&
                    String.Equals(automaticRestartEndpoint, UpdateEndpoint(), StringComparison.Ordinal);
            }
        }

        internal Dictionary<string, object> BeginApply(int processId, bool automatic = false)
        {
            NativeLog.Write("update.apply.requested pid=" + processId);
            string target;
            string version;
            bool scheduled;
            Dictionary<string, object> applyingSnapshot;
            lock (sync)
            {
                if (automatic && !AutomaticRestartReady)
                    return Result(false, "暂无可自动重启的更新");
                scheduled = status == "scheduled";
                if ((!scheduled && status != "ready") || !Directory.Exists(readyDirectory))
                {
                    NativeLog.Write("update.apply.skipped reason=not_ready");
                    return Result(false, "更新尚未准备完成");
                }
                target = readyDirectory;
                version = availableVersion;
                status = "applying";
                message = "正在重启并应用更新";
                applyingSnapshot = Snapshot();
            }
            NotifyStateChanged(applyingSnapshot);

            try
            {
                string helper = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Iris.Updater.exe");
                if (!File.Exists(helper)) throw new FileNotFoundException("缺少更新助手", helper);
                if (!File.Exists(paths.StableLauncherPath))
                    throw new FileNotFoundException("缺少 Iris 启动器", paths.StableLauncherPath);
                if (!scheduled)
                {
                    UpdateStartup.Schedule(paths.ApplicationInstallDirectory, version, target,
                        AppDomain.CurrentDomain.BaseDirectory);
                    scheduled = true;
                }
                string arguments = "--pid " + processId +
                    " --launcher " + Quote(paths.StableLauncherPath) + (automatic ? " --background true" : "");
                NativeLog.Write("update.apply.launch helper=" + helper + " args=" + arguments);
                using (Process updater = Process.Start(new ProcessStartInfo
                {
                    FileName = helper,
                    Arguments = arguments,
                    WorkingDirectory = Path.GetDirectoryName(helper),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                }))
                {
                    if (updater == null) throw new InvalidOperationException("无法启动更新助手");
                }
                NativeLog.Write("update.apply.helper_started version=" + version);
                return Result(true, "更新助手已启动");
            }
            catch (Exception exception)
            {
                NativeLog.Write("update.apply.failed " + exception);
                if (scheduled)
                {
                    Dictionary<string, object> rollbackSnapshot;
                    lock (sync)
                    {
                        status = "scheduled";
                        message = "更新将在下次启动时生效";
                        rollbackSnapshot = Snapshot();
                    }
                    NotifyStateChanged(rollbackSnapshot);
                    return Result(false, "无法立即重启：" + exception.Message);
                }
                return Fail("无法应用更新：" + exception.Message);
            }
        }

        /// <summary>记录待验收版本，下次启动成功后再更新 current.json。</summary>
        internal Dictionary<string, object> ScheduleApply()
        {
            NativeLog.Write("update.schedule.requested");
            Dictionary<string, object> scheduledSnapshot;
            lock (sync)
            {
                if (status == "scheduled") return Snapshot();
                if (status != "ready" || !Directory.Exists(readyDirectory))
                {
                    NativeLog.Write("update.schedule.skipped reason=not_ready");
                    return Result(false, "更新尚未准备完成");
                }
                try
                {
                    SchedulePreparedVersion();
                    scheduledSnapshot = Snapshot();
                }
                catch (Exception exception)
                {
                    NativeLog.Write("update.schedule.failed " + exception);
                    return Fail("无法安排更新：" + exception.Message);
                }
            }
            NotifyStateChanged(scheduledSnapshot);
            return scheduledSnapshot;
        }

        private void SchedulePreparedVersion()
        {
            UpdateStartup.Schedule(paths.ApplicationInstallDirectory, availableVersion, readyDirectory,
                AppDomain.CurrentDomain.BaseDirectory);
            status = "scheduled";
            message = "更新将在下次启动时生效";
            NativeLog.Write("update.schedule.saved version=" + availableVersion);
        }

        private void DownloadAndStage(string backgroundEndpoint = null)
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
                long expectedSize = totalBytes;
                Directory.CreateDirectory(paths.UpdateCacheDirectory);
                string safeVersion = SafeVersion(availableVersion);
                string target = VersionDirectory(safeVersion, packageSha256);
                if (UpdateStartup.WasRejected(paths.ApplicationInstallDirectory, target))
                    throw new InvalidDataException("该更新包启动验收失败，已保留当前版本");
                partial = Path.Combine(paths.UpdateCacheDirectory, "Iris-" + safeVersion + ".zip.partial");
                DownloadFile(packageUrl, partial, expectedSize, backgroundEndpoint != null);
                long actualSize = new FileInfo(partial).Length;
                if (expectedSize > 0 && actualSize != expectedSize)
                    throw new InvalidDataException("更新包大小与清单不一致");
                string actualHash = HashFile(partial);
                NativeLog.Event("update.download.hash", new Dictionary<string, object>
                {
                    { "actual_sha256", actualHash }, { "expected_sha256", packageSha256 },
                    { "bytes", actualSize }
                });
                if (!String.Equals(actualHash, packageSha256, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("更新包校验失败");
                string staged = ExtractPackage(partial, target);
                Dictionary<string, object> stageSnapshot;
                lock (sync)
                {
                    readyDirectory = staged;
                    if (backgroundEndpoint == null)
                    {
                        status = "ready";
                        message = "版本 " + availableVersion + " 已准备完成";
                    }
                    else if (backgroundTimer != null && String.Equals(backgroundEndpoint, UpdateEndpoint(), StringComparison.Ordinal))
                    {
                        SchedulePreparedVersion();
                        if (!ApplicationVersion.DebugVersionEditable) automaticRestartEndpoint = backgroundEndpoint;
                    }
                    else
                    {
                        readyDirectory = "";
                        status = "idle";
                        message = "后台更新已取消";
                    }
                    stageSnapshot = Snapshot();
                    NativeLog.Event("update.download.ready", new Dictionary<string, object>
                    {
                        { "elapsed_ms", timer.ElapsedMilliseconds }, { "directory", staged }, { "state", stageSnapshot }
                    });
                }
                NotifyStateChanged(stageSnapshot);
            }
            catch (Exception exception)
            {
                if (backgroundEndpoint != null) backgroundNetworkFailure = exception is WebException;
                NativeLog.Write("update.download.failed elapsed_ms=" + timer.ElapsedMilliseconds + " error=" + exception);
                Fail("下载更新失败：" + exception.Message);
            }
            finally
            {
                if (partial.Length > 0 && File.Exists(partial))
                {
                    try { File.Delete(partial); NativeLog.Write("update.download.partial_removed path=" + partial); }
                    catch (Exception exception) { NativeLog.Write("update.download.cleanup_failed " + exception); }
                }
                lock (sync) downloadRunning = false;
            }
        }

        private void DownloadFile(string source, string destination, long expectedSize, bool background)
        {
            NativeLog.Write("update.download.transfer source=" + source + " destination=" + destination);
            Uri uri;
            if (Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile)
            {
                using (FileStream input = File.OpenRead(uri.LocalPath))
                {
                    CopyWithProgress(input, destination, expectedSize > 0 ? expectedSize : input.Length);
                }
                return;
            }
            if (Path.IsPathRooted(source))
            {
                using (FileStream input = File.OpenRead(source))
                {
                    CopyWithProgress(input, destination, expectedSize > 0 ? expectedSize : input.Length);
                }
                return;
            }

            var request = (HttpWebRequest)WebRequest.Create(source);
            request.UserAgent = "Iris/" + ApplicationVersion.Current;
            request.Timeout = 30000;
            request.ReadWriteTimeout = 30000;
            request.AllowAutoRedirect = !background;
            if (background && ApplicationVersion.DebugVersionEditable) request.Proxy = null;
            Stopwatch timer = Stopwatch.StartNew();
            LogRequest("download", request);
            try
            {
                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    LogResponse("download", response, timer);
                    if (background && response.StatusCode != HttpStatusCode.OK)
                        throw new InvalidDataException("后台更新包返回了意外的 HTTP 状态");
                    long length = response.ContentLength;
                    if (length > MaximumPackageBytes) throw new InvalidDataException("更新包超过 512 MiB 限制");
                    using (Stream input = response.GetResponseStream())
                        CopyWithProgress(input, destination, expectedSize > 0 ? expectedSize : length);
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
                    if (expectedLength > 0 && received > expectedLength)
                        throw new InvalidDataException("更新包大小与清单不一致");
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
        private string VersionDirectory(string safeVersion, string hash)
        {
            return Path.Combine(paths.ApplicationInstallDirectory, "App", safeVersion + "-" + hash);
        }

        private string ExtractPackage(string archivePath, string target)
        {
            string applications = Path.GetDirectoryName(target);
            Directory.CreateDirectory(applications);
            NativeLog.Write("update.extract.start archive=" + archivePath + " target=" + target);
            if (File.Exists(Path.Combine(target, "Iris.Native.exe")))
            {
                ValidateStagedVersion(target);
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
                ValidateStagedVersion(temporary);
                try { Directory.Move(temporary, target); }
                catch (IOException)
                {
                    if (!Directory.Exists(target)) throw;
                    ValidateStagedVersion(target);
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

        private void ValidateStagedVersion(string directory)
        {
            foreach (string relative in new[] { "Iris.Native.exe", "Iris.Updater.exe", "version.json", "frontend/dist/index.html" })
            {
                if (!File.Exists(Path.Combine(directory, relative)))
                    throw new InvalidDataException("更新包缺少必要文件：" + relative);
            }
            string stagedVersion = ReadVersion(Path.Combine(directory, "version.json"));
            if (!String.Equals(stagedVersion, availableVersion, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("更新包版本与清单不一致");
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
            Dictionary<string, object> snapshot;
            lock (sync)
            {
                status = "failed";
                message = value;
                snapshot = Snapshot();
                NativeLog.Event("update.state.failed", snapshot);
            }
            NotifyStateChanged(snapshot);
            return snapshot;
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

        private static bool CanCheckInBackground(string source, bool debugBuild)
        {
            Uri uri;
            if (!Uri.TryCreate(source, UriKind.Absolute, out uri) || uri.UserInfo.Length != 0 ||
                uri.Fragment.Length != 0) return false;
            if (!debugBuild) return uri.Scheme == Uri.UriSchemeHttps || IsTrustedIntranetUpdateUri(uri);
            return uri.IsLoopback && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
        }

        private static bool IsTrustedIntranetUpdateUri(Uri uri)
        {
            Uri onlineUri;
            if (uri == null || uri.Scheme != Uri.UriSchemeHttp) return false;
            if (!Uri.TryCreate(PhoneMonitorService.OnlineSubmissionEndpoint, UriKind.Absolute, out onlineUri))
                return false;
            return String.Equals(uri.Host, onlineUri.Host, StringComparison.OrdinalIgnoreCase) &&
                uri.Port == onlineUri.Port;
        }

        private static void ValidateBackgroundRelease(string version, string packageUrl, long size, bool debugBuild)
        {
            if (size <= 0 || size > MaximumPackageBytes) throw new InvalidDataException("后台更新必须提供有效的包大小");
            if (debugBuild)
            {
                if (!CanCheckInBackground(packageUrl, true) || !version.EndsWith("-debug", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("后台联调仅接受本机调试更新包");
                return;
            }
            if (!CanCheckInBackground(packageUrl, false) ||
                !Regex.IsMatch(version, @"\A(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}\z"))
                throw new InvalidDataException("正式版后台更新需要 HTTPS 或受信内网更新源地址和正式版本号");
        }

        private static string ReadText(string source, string checkId, bool background)
        {
            Stopwatch timer = Stopwatch.StartNew();
            NativeLog.Write("update.manifest.read check_id=" + checkId + " source=" + source);
            Uri uri;
            string body;
            if (Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile)
                body = File.ReadAllText(uri.LocalPath);
            else if (Path.IsPathRooted(source)) body = File.ReadAllText(source);
            else using (WebClient client = new UpdateWebClient(checkId, background))
            {
                client.Headers[HttpRequestHeader.UserAgent] = "Iris Update Client";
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
            private readonly bool background;
            internal UpdateWebClient(string id, bool backgroundCheck)
            {
                checkId = id;
                background = backgroundCheck;
                if (background && ApplicationVersion.DebugVersionEditable) Proxy = null;
            }

            protected override WebRequest GetWebRequest(Uri address)
            {
                WebRequest request = base.GetWebRequest(address);
                if (background)
                {
                    HttpWebRequest http = (HttpWebRequest)request;
                    http.AllowAutoRedirect = false;
                    http.Timeout = 30000;
                    http.ReadWriteTimeout = 30000;
                }
                return request;
            }

            protected override WebResponse GetWebResponse(WebRequest request)
            {
                Stopwatch timer = Stopwatch.StartNew();
                LogRequest(checkId, request);
                try
                {
                    WebResponse response = base.GetWebResponse(request);
                    LogResponse(checkId, response, timer);
                    if (background && ((HttpWebResponse)response).StatusCode != HttpStatusCode.OK)
                    {
                        response.Dispose();
                        throw new InvalidDataException("后台更新清单返回了意外的 HTTP 状态");
                    }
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

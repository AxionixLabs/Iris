using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 管理从内网服务器（http://192.168.2.82/iris/tools/index.json）下载安装的
    /// 托管设备工具（scrcpy、ffmpeg），支持流式 SHA-256 校验、原子目录替换与一键卸载，且不触碰系统已有安装。
    /// </summary>
    internal sealed class ManagedToolPackService
    {
        private const string DefaultHttpIndexEndpoint = "http://192.168.2.82/iris/tools/index.json";
        private const int MaxIndexBytes = 1024 * 1024;
        private const long MaxPackageBytes = 256L * 1024L * 1024L;

        private sealed class ToolSpec
        {
            internal string Key;
            internal string DisplayName;
            internal string FolderName;
            internal string EntryFileName;
            internal string[] RequiredFiles;
        }

        private sealed class RemoteToolInfo
        {
            internal string Key = "";
            internal string Name = "";
            internal string Version = "";
            internal long Size;
            internal string Sha256 = "";
            internal string FileName = "";
            internal string SourceKind = "http";
            internal Uri DownloadUri;
        }

        private static readonly Dictionary<string, ToolSpec> Specs = new Dictionary<string, ToolSpec>(StringComparer.OrdinalIgnoreCase)
        {
            {
                "scrcpy",
                new ToolSpec
                {
                    Key = "scrcpy",
                    DisplayName = "scrcpy",
                    FolderName = "scrcpy",
                    EntryFileName = "scrcpy.exe",
                    RequiredFiles = new[] { "scrcpy.exe", "scrcpy-server" }
                }
            },
            {
                "ffmpeg",
                new ToolSpec
                {
                    Key = "ffmpeg",
                    DisplayName = "FFmpeg",
                    FolderName = "ffmpeg",
                    EntryFileName = "ffmpeg.exe",
                    RequiredFiles = new[] { "ffmpeg.exe" }
                }
            }
        };

        private static readonly ToolSpec AppleDriverSpec = new ToolSpec
        {
            Key = "apple_mobile_device",
            DisplayName = "Apple USB 驱动服务",
            FolderName = "apple-mobile-device",
            EntryFileName = "AppleMobileDeviceSupport64.msi",
            RequiredFiles = new string[0]
        };

        private readonly object gate = new object();
        private readonly string localDataDirectory;
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
        private readonly HashSet<string> busyTools = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        internal ManagedToolPackService(string localDataDirectory)
        {
            this.localDataDirectory = localDataDirectory ?? "";
        }

        internal static bool IsSupportedTool(string tool)
        {
            return !String.IsNullOrWhiteSpace(tool) && Specs.ContainsKey(tool.Trim());
        }

        internal string InstallDirectory(string tool)
        {
            ToolSpec spec;
            if (!TryGetSpec(tool, out spec) || String.IsNullOrWhiteSpace(localDataDirectory)) return "";
            return Path.Combine(localDataDirectory, "Tools", spec.FolderName);
        }

        internal string ExecutablePath(string tool)
        {
            ToolSpec spec;
            if (!TryGetSpec(tool, out spec)) return "";
            string dir = InstallDirectory(tool);
            return dir.Length > 0 ? Path.Combine(dir, spec.EntryFileName) : "";
        }

        internal bool IsInstalled(string tool)
        {
            ToolSpec spec;
            if (!TryGetSpec(tool, out spec)) return false;
            string dir = InstallDirectory(tool);
            if (String.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return false;
            try
            {
                for (int i = 0; i < spec.RequiredFiles.Length; i++)
                {
                    if (!File.Exists(Path.Combine(dir, spec.RequiredFiles[i]))) return false;
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        internal bool IsManagedPath(string tool, string candidatePath)
        {
            if (String.IsNullOrWhiteSpace(candidatePath) || !IsInstalled(tool)) return false;
            string dir = InstallDirectory(tool);
            if (String.IsNullOrWhiteSpace(dir)) return false;
            try
            {
                string fullDir = Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
                string fullCandidate = Path.GetFullPath(candidatePath);
                return fullCandidate.StartsWith(fullDir, StringComparison.OrdinalIgnoreCase);
            }
            catch
            {
                return false;
            }
        }

        internal string ReadInstalledVersion(string tool)
        {
            if (!IsInstalled(tool)) return "";
            string manifestPath = Path.Combine(InstallDirectory(tool), "manifest.json");
            if (!File.Exists(manifestPath)) return "";
            try
            {
                Dictionary<string, object> dict = serializer.DeserializeObject(File.ReadAllText(manifestPath, Encoding.UTF8)) as Dictionary<string, object>;
                if (dict != null && dict.ContainsKey("version"))
                    return (Convert.ToString(dict["version"]) ?? "").Trim();
            }
            catch { }
            return "";
        }

        internal Dictionary<string, object> Install(string tool, Action beforeReplace, out bool sourceUnavailable,
            Action<string, string, long, long, int, string> onProgress = null)
        {
            sourceUnavailable = false;
            ToolSpec spec;
            if (!TryGetSpec(tool, out spec)) return Fail("不支持的工具：" + tool);

            lock (gate)
            {
                if (!busyTools.Add(spec.Key))
                    return Fail(spec.DisplayName + " 正在安装或卸载中，请稍候");
            }

            string tempZipPath = "";
            string stagingDir = "";
            string backupDir = "";
            try
            {
                ReportProgress(onProgress, spec.Key, "resolving", 0, 0, -1, "正在获取内网工具索引...");
                RemoteToolInfo remote;
                string resolveError;
                bool httpUnreachable;
                if (!TryResolveRemote(spec, out remote, out resolveError, out httpUnreachable))
                {
                    sourceUnavailable = httpUnreachable;
                    return Fail(resolveError.Length > 0 ? resolveError : "无法从内网服务获取 " + spec.DisplayName + " 工具包");
                }

                string toolsRoot = Path.Combine(localDataDirectory, "Tools");
                Directory.CreateDirectory(toolsRoot);
                tempZipPath = Path.Combine(toolsRoot, spec.FolderName + ".download." + Guid.NewGuid().ToString("N") + ".zip");

                long actualSize;
                string actualSha256;
                DownloadToFileAndHash(remote, tempZipPath, out actualSize, out actualSha256, onProgress);

                ReportProgress(onProgress, spec.Key, "verifying", actualSize, actualSize, 100, "正在校验文件完整性...");
                if (actualSize <= 0)
                    return Fail("下载的 " + spec.DisplayName + " 工具包为空");
                if (actualSize > MaxPackageBytes)
                    return Fail(spec.DisplayName + " 工具包体积超过限制");
                if (remote.Size > 0 && actualSize != remote.Size)
                    return Fail(spec.DisplayName + " 工具包大小校验失败（期望 " + remote.Size + " 字节，实际 " + actualSize + " 字节）");
                if (!String.IsNullOrWhiteSpace(remote.Sha256) &&
                    !String.Equals(actualSha256, remote.Sha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    return Fail(spec.DisplayName + " 工具包 SHA-256 校验失败，请确认文件完整后重试");

                ReportProgress(onProgress, spec.Key, "extracting", actualSize, actualSize, 100, "正在解压并部署...");
                stagingDir = Path.Combine(toolsRoot, spec.FolderName + ".staging." + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(stagingDir);
                ExtractZipSafely(tempZipPath, stagingDir);

                string payloadRoot = ResolvePayloadRoot(stagingDir, spec);
                if (String.IsNullOrWhiteSpace(payloadRoot))
                    return Fail(spec.DisplayName + " 工具包内容无效：缺少 " + String.Join(" / ", spec.RequiredFiles));

                WriteManifest(payloadRoot, spec, remote);

                if (beforeReplace != null) beforeReplace();

                string targetDir = InstallDirectory(spec.Key);
                if (Directory.Exists(targetDir))
                {
                    backupDir = Path.Combine(toolsRoot, spec.FolderName + ".backup." + Guid.NewGuid().ToString("N"));
                    MoveDirectoryWithRetry(targetDir, backupDir);
                }

                try
                {
                    if (String.Equals(payloadRoot, stagingDir, StringComparison.OrdinalIgnoreCase))
                    {
                        Directory.Move(stagingDir, targetDir);
                        stagingDir = "";
                    }
                    else
                    {
                        Directory.Move(payloadRoot, targetDir);
                    }
                }
                catch
                {
                    if (backupDir.Length > 0 && Directory.Exists(backupDir) && !Directory.Exists(targetDir))
                    {
                        try { Directory.Move(backupDir, targetDir); backupDir = ""; } catch { }
                    }
                    throw;
                }

                if (backupDir.Length > 0) TryDeleteDirectoryWithRetry(backupDir);

                string installedExe = ExecutablePath(spec.Key);
                string version = ReadInstalledVersion(spec.Key);
                NativeLog.Write("managed tool installed key=" + spec.Key + " version=" + version + " source=" + remote.SourceKind + " path=" + installedExe);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "key", spec.Key },
                    { "path", installedExe },
                    { "version", version },
                    { "managed", true },
                    { "message", "已安装 " + spec.DisplayName + (version.Length > 0 ? " v" + version : "") }
                };
            }
            catch (Exception ex)
            {
                NativeLog.Write("managed tool install failed key=" + spec.Key + " err=" + ex);
                return Fail("安装 " + spec.DisplayName + " 失败：" + ex.Message);
            }
            finally
            {
                TryDeleteFile(tempZipPath);
                if (stagingDir.Length > 0) TryDeleteDirectoryWithRetry(stagingDir);
                lock (gate) busyTools.Remove(spec.Key);
            }
        }

        /// <summary>
        /// 从内网服务器下载带苹果官方签名的 AppleMobileDeviceSupport64.msi，校验大小、SHA-256 与签名后以被动模式调用 msiexec 安装。
        /// </summary>
        internal Dictionary<string, object> InstallAppleMobileDeviceDriver(out bool sourceUnavailable,
            Action<string, string, long, long, int, string> onProgress = null)
        {
            sourceUnavailable = false;
            lock (gate)
            {
                if (!busyTools.Add(AppleDriverSpec.Key))
                    return Fail("Apple USB 驱动服务正在安装中，请稍候");
            }

            string tempMsiPath = "";
            try
            {
                ReportProgress(onProgress, AppleDriverSpec.Key, "resolving", 0, 0, -1, "正在获取内网驱动索引...");
                RemoteToolInfo remote;
                string resolveError;
                bool httpUnreachable;
                if (!TryResolveRemote(AppleDriverSpec, out remote, out resolveError, out httpUnreachable))
                {
                    sourceUnavailable = httpUnreachable;
                    return Fail(resolveError.Length > 0 ? resolveError : "无法从内网服务获取 Apple USB 驱动安装包");
                }

                string toolsRoot = Path.Combine(localDataDirectory, "Tools");
                Directory.CreateDirectory(toolsRoot);
                tempMsiPath = Path.Combine(toolsRoot, "AppleMobileDeviceSupport64." + Guid.NewGuid().ToString("N") + ".msi");

                long actualSize;
                string actualSha256;
                DownloadToFileAndHash(remote, tempMsiPath, out actualSize, out actualSha256, onProgress);

                ReportProgress(onProgress, AppleDriverSpec.Key, "verifying", actualSize, actualSize, 100, "正在校验苹果数字签名与完整性...");
                if (actualSize <= 0)
                    return Fail("下载的 Apple USB 驱动安装包为空");
                if (actualSize > MaxPackageBytes)
                    return Fail("Apple USB 驱动安装包体积超过限制");
                if (remote.Size > 0 && actualSize != remote.Size)
                    return Fail("Apple USB 驱动安装包大小校验失败（期望 " + remote.Size + " 字节，实际 " + actualSize + " 字节）");
                if (!String.IsNullOrWhiteSpace(remote.Sha256) &&
                    !String.Equals(actualSha256, remote.Sha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    return Fail("Apple USB 驱动安装包 SHA-256 校验失败，请确认文件完整后重试");

                string signerError;
                if (!VerifyAppleCodeSignature(tempMsiPath, out signerError))
                    return Fail("Apple USB 驱动数字签名校验未通过：" + signerError);

                ReportProgress(onProgress, AppleDriverSpec.Key, "installing", actualSize, actualSize, 100, "正在调用 Windows 安装程序（请在弹框确认权限）...");
                NativeLog.Write("apple driver msi verified version=" + remote.Version + " size=" + actualSize + " launching msiexec");
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = "msiexec.exe",
                    Arguments = "/i \"" + tempMsiPath + "\" /passive /norestart",
                    UseShellExecute = true
                };
                int exitCode;
                try
                {
                    using (Process proc = Process.Start(psi))
                    {
                        if (proc == null) return Fail("无法启动 Windows 安装程序（msiexec）");
                        if (!proc.WaitForExit(180000))
                            return Fail("安装 Apple USB 驱动服务超时，请稍后点击「重新检测」确认结果");
                        exitCode = proc.ExitCode;
                    }
                }
                catch (Win32Exception ex)
                {
                    if (ex.NativeErrorCode == 1223)
                        return Fail("已取消 Apple USB 驱动服务安装（需要管理员权限确认）");
                    return Fail("启动 Apple USB 驱动安装程序失败：" + ex.Message);
                }

                // 0 = 成功，3010 = 安装成功（系统建议重启），1641 = 成功并触发重启
                if (exitCode == 1602)
                    return Fail("已取消 Apple USB 驱动服务安装");
                if (exitCode != 0 && exitCode != 3010 && exitCode != 1641)
                    return Fail("Apple USB 驱动安装失败（msiexec 退出码 " + exitCode + "）");

                string detail;
                string serviceError;
                bool ready = false;
                for (int attempt = 0; attempt < 6; attempt++)
                {
                    if (IosUsbmuxClient.IsServiceAvailable(out detail, out serviceError))
                    {
                        ready = true;
                        break;
                    }
                    Thread.Sleep(500);
                }
                NativeLog.Write("apple driver msi installed exit_code=" + exitCode + " service_ready=" + ready);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "key", AppleDriverSpec.Key },
                    { "version", remote.Version ?? "" },
                    { "message", ready
                        ? "已安装并启动 Apple USB 驱动服务" + (remote.Version.Length > 0 ? " v" + remote.Version : "")
                        : "Apple USB 驱动已安装" + (exitCode == 3010 ? "，如未识别 iPhone 请重启电脑后再试" : "，请重新插拔 iPhone 后点击「重新检测」") }
                };
            }
            catch (Exception ex)
            {
                NativeLog.Write("apple driver install failed: " + ex);
                return Fail("安装 Apple USB 驱动服务失败：" + ex.Message);
            }
            finally
            {
                TryDeleteFile(tempMsiPath);
                lock (gate) busyTools.Remove(AppleDriverSpec.Key);
            }
        }

        internal static bool VerifyAppleCodeSignature(string filePath, out string error)
        {
            error = "";
            try
            {
                X509Certificate rawCert = X509Certificate.CreateFromSignedFile(filePath);
                if (rawCert == null) { error = "文件未包含数字签名"; return false; }
                using (X509Certificate2 cert = new X509Certificate2(rawCert))
                {
                    string subject = cert.Subject ?? "";
                    if (subject.IndexOf("Apple Inc.", StringComparison.OrdinalIgnoreCase) < 0)
                    {
                        error = "签名主体非 Apple Inc.（" + subject + "）";
                        return false;
                    }
                    return true;
                }
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        internal Dictionary<string, object> Uninstall(string tool, Action beforeDelete)
        {
            ToolSpec spec;
            if (!TryGetSpec(tool, out spec)) return Fail("不支持卸载的工具：" + tool);

            lock (gate)
            {
                if (!busyTools.Add(spec.Key))
                    return Fail(spec.DisplayName + " 正在处理中，请稍候");
            }

            try
            {
                string targetDir = InstallDirectory(spec.Key);
                if (String.IsNullOrWhiteSpace(targetDir) || !Directory.Exists(targetDir))
                {
                    return new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "key", spec.Key },
                        { "message", spec.DisplayName + " 当前未通过 Iris 托管安装" }
                    };
                }

                if (beforeDelete != null) beforeDelete();

                if (!TryDeleteDirectoryWithRetry(targetDir))
                    return Fail("无法删除 " + spec.DisplayName + " 文件，请确认没有投屏或录屏任务占用后重试");

                NativeLog.Write("managed tool uninstalled key=" + spec.Key + " dir=" + targetDir);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "key", spec.Key },
                    { "message", "已卸载 Iris 托管的 " + spec.DisplayName }
                };
            }
            catch (Exception ex)
            {
                NativeLog.Write("managed tool uninstall failed key=" + spec.Key + " err=" + ex);
                return Fail("卸载 " + spec.DisplayName + " 失败：" + ex.Message);
            }
            finally
            {
                lock (gate) busyTools.Remove(spec.Key);
            }
        }

        private bool TryGetSpec(string tool, out ToolSpec spec)
        {
            spec = null;
            if (String.IsNullOrWhiteSpace(tool)) return false;
            return Specs.TryGetValue(tool.Trim(), out spec);
        }

        private bool TryResolveRemote(ToolSpec spec, out RemoteToolInfo info, out string error, out bool networkUnreachable)
        {
            info = null;
            error = "";
            networkUnreachable = false;

            string envSource = (Environment.GetEnvironmentVariable("IRIS_TOOLS_PACK_ENDPOINT") ?? "").Trim();
            if (envSource.Length == 0)
                envSource = (Environment.GetEnvironmentVariable("IRIS_TOOLS_PACK_SOURCE") ?? "").Trim();
            string indexUrl = DefaultHttpIndexEndpoint;
            if (envSource.Length > 0)
            {
                if (!envSource.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                    !envSource.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    error = "工具包服务地址必须为 http:// 或 https://";
                    return false;
                }
                indexUrl = envSource.EndsWith(".json", StringComparison.OrdinalIgnoreCase)
                    ? envSource
                    : envSource.TrimEnd('/') + "/index.json";
            }

            return TryResolveFromHttp(indexUrl, spec, out info, out error, out networkUnreachable);
        }

        private bool TryResolveFromHttp(string indexUrl, ToolSpec spec, out RemoteToolInfo info, out string error, out bool networkUnreachable)
        {
            info = null;
            error = "";
            networkUnreachable = false;
            try
            {
                Uri indexUri = new Uri(indexUrl, UriKind.Absolute);
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(indexUri);
                req.Method = "GET";
                req.Timeout = 3000;
                req.ReadWriteTimeout = 5000;
                req.Proxy = null;
                req.UserAgent = "Iris/1.0";
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream stream = resp.GetResponseStream())
                {
                    if (stream == null) { error = "内网工具索引响应为空"; return false; }
                    byte[] raw = ReadStreamLimited(stream, MaxIndexBytes);
                    string json = Encoding.UTF8.GetString(raw);
                    return TryParseIndexJson(json, spec, indexUri, out info, out error);
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse httpResp = ex.Response as HttpWebResponse;
                if (httpResp != null)
                {
                    error = "内网工具服务返回 HTTP " + (int)httpResp.StatusCode + "（" + indexUrl + "）";
                    try { httpResp.Close(); } catch { }
                    return false;
                }
                networkUnreachable = true;
                error = "内网工具服务不可达（" + ex.Message + "）";
                return false;
            }
            catch (Exception ex)
            {
                networkUnreachable = true;
                error = "内网工具服务不可达（" + ex.Message + "）";
                return false;
            }
        }

        private bool TryParseIndexJson(string json, ToolSpec spec, Uri baseUri,
            out RemoteToolInfo info, out string error)
        {
            info = null;
            error = "";
            Dictionary<string, object> root = serializer.DeserializeObject(json) as Dictionary<string, object>;
            if (root == null) { error = "工具索引 JSON 格式无效"; return false; }

            Dictionary<string, object> entry = null;
            object rawTools;
            if (root.TryGetValue("tools", out rawTools))
            {
                Dictionary<string, object> toolsMap = rawTools as Dictionary<string, object>;
                if (toolsMap != null)
                {
                    foreach (KeyValuePair<string, object> pair in toolsMap)
                    {
                        if (String.Equals(pair.Key, spec.Key, StringComparison.OrdinalIgnoreCase))
                        {
                            entry = pair.Value as Dictionary<string, object>;
                            break;
                        }
                    }
                }
                else
                {
                    object[] toolsArr = rawTools as object[];
                    if (toolsArr != null)
                    {
                        for (int i = 0; i < toolsArr.Length; i++)
                        {
                            Dictionary<string, object> candidate = toolsArr[i] as Dictionary<string, object>;
                            if (candidate == null) continue;
                            string id = Str(candidate, "id");
                            if (id.Length == 0) id = Str(candidate, "key");
                            if (String.Equals(id, spec.Key, StringComparison.OrdinalIgnoreCase))
                            {
                                entry = candidate;
                                break;
                            }
                        }
                    }
                }
            }
            if (entry == null)
            {
                error = "工具索引中缺少 " + spec.Key + " 配置";
                return false;
            }

            string fileName = Str(entry, "fileName");
            string downloadUrl = Str(entry, "downloadUrl");
            string version = Str(entry, "version");
            string sha256 = Str(entry, "sha256");
            long size = Long(entry, "size");

            string rawTarget = downloadUrl.Length > 0 ? downloadUrl : fileName;
            if (rawTarget.Length == 0) { error = "工具索引缺少下载链接"; return false; }
            Uri resolved;
            if (!Uri.TryCreate(baseUri, rawTarget, out resolved) ||
                (resolved.Scheme != Uri.UriSchemeHttp && resolved.Scheme != Uri.UriSchemeHttps))
            {
                error = "工具下载链接格式无效";
                return false;
            }
            info = new RemoteToolInfo
            {
                Key = spec.Key,
                Name = Str(entry, "name").Length > 0 ? Str(entry, "name") : spec.DisplayName,
                Version = version,
                Size = size,
                Sha256 = sha256,
                FileName = fileName.Length > 0 ? fileName : Path.GetFileName(resolved.LocalPath),
                SourceKind = "http",
                DownloadUri = resolved
            };
            return true;
        }

        private static void ReportProgress(Action<string, string, long, long, int, string> onProgress,
            string key, string phase, long bytesReceived, long totalBytes, int percent, string message)
        {
            if (onProgress == null) return;
            try { onProgress(key, phase, bytesReceived, totalBytes, percent, message ?? ""); }
            catch { }
        }

        private static void DownloadToFileAndHash(RemoteToolInfo remote, string destinationPath, out long totalBytes, out string sha256Hex,
            Action<string, string, long, long, int, string> onProgress = null)
        {
            totalBytes = 0;
            using (SHA256 sha = SHA256.Create())
            using (FileStream output = new FileStream(destinationPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                byte[] buffer = new byte[64 * 1024];
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(remote.DownloadUri);
                req.Method = "GET";
                req.Timeout = 10000;
                req.ReadWriteTimeout = 120000;
                req.Proxy = null;
                req.UserAgent = "Iris/1.0";
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream input = resp.GetResponseStream())
                {
                    if (input == null) throw new IOException("下载响应流为空");
                    long expectedTotal = resp.ContentLength > 0 ? resp.ContentLength : remote.Size;
                    ReportProgress(onProgress, remote.Key, "downloading", 0, expectedTotal, expectedTotal > 0 ? 0 : -1, "正在下载...");
                    CopyAndHash(input, output, sha, buffer, out totalBytes, expectedTotal, remote.Key, onProgress);
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                sha256Hex = BytesToLowerHex(sha.Hash);
            }
        }

        private static void CopyAndHash(Stream input, Stream output, SHA256 sha, byte[] buffer, out long totalBytes,
            long expectedTotal, string toolKey, Action<string, string, long, long, int, string> onProgress)
        {
            totalBytes = 0;
            int read;
            Stopwatch throttle = Stopwatch.StartNew();
            int lastPercent = -2;
            while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                totalBytes += read;
                if (totalBytes > MaxPackageBytes)
                    throw new InvalidDataException("工具包大小超过限制");
                sha.TransformBlock(buffer, 0, read, null, 0);
                output.Write(buffer, 0, read);
                if (onProgress != null && throttle.ElapsedMilliseconds >= 100)
                {
                    int percent = expectedTotal > 0 ? (int)Math.Min(100, (totalBytes * 100L) / expectedTotal) : -1;
                    if (percent != lastPercent || throttle.ElapsedMilliseconds >= 250)
                    {
                        lastPercent = percent;
                        throttle.Restart();
                        ReportProgress(onProgress, toolKey, "downloading", totalBytes, expectedTotal, percent, "正在下载...");
                    }
                }
            }
            output.Flush();
            if (onProgress != null)
            {
                long finalTotal = expectedTotal > 0 ? expectedTotal : totalBytes;
                ReportProgress(onProgress, toolKey, "downloading", totalBytes, finalTotal, 100, "下载完成");
            }
        }

        private static void ExtractZipSafely(string zipPath, string destinationDir)
        {
            string fullRoot = Path.GetFullPath(destinationDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string rel = (entry.FullName ?? "").Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
                    if (rel.Length == 0) continue;
                    string destPath = Path.GetFullPath(Path.Combine(destinationDir, rel));
                    if (!destPath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("压缩包包含非法路径：" + entry.FullName);
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal) || entry.FullName.EndsWith("\\", StringComparison.Ordinal))
                    {
                        Directory.CreateDirectory(destPath);
                        continue;
                    }
                    string parent = Path.GetDirectoryName(destPath);
                    if (!String.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    using (Stream src = entry.Open())
                    using (FileStream dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        src.CopyTo(dst);
                    }
                }
            }
        }

        private static string ResolvePayloadRoot(string stagingDir, ToolSpec spec)
        {
            if (HasAllRequiredFiles(stagingDir, spec)) return stagingDir;
            // 兼容 ZIP 外层包了一层目录（例如 scrcpy-win64-v5.0.1/ 或 ffmpeg-9.0.2/bin/）
            string[] entryMatches = Directory.GetFiles(stagingDir, spec.EntryFileName, SearchOption.AllDirectories);
            for (int i = 0; i < entryMatches.Length; i++)
            {
                string dir = Path.GetDirectoryName(entryMatches[i]);
                if (!String.IsNullOrEmpty(dir) && HasAllRequiredFiles(dir, spec))
                    return dir;
            }
            return "";
        }

        private static bool HasAllRequiredFiles(string dir, ToolSpec spec)
        {
            for (int i = 0; i < spec.RequiredFiles.Length; i++)
            {
                if (!File.Exists(Path.Combine(dir, spec.RequiredFiles[i]))) return false;
            }
            return true;
        }

        private void WriteManifest(string payloadRoot, ToolSpec spec, RemoteToolInfo remote)
        {
            Dictionary<string, object> manifest = new Dictionary<string, object>
            {
                { "id", spec.Key },
                { "name", spec.DisplayName },
                { "version", remote.Version ?? "" },
                { "entry", spec.EntryFileName },
                { "source", remote.SourceKind ?? "" },
                { "installed_at", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") }
            };
            string json = serializer.Serialize(manifest);
            File.WriteAllText(Path.Combine(payloadRoot, "manifest.json"), json, new UTF8Encoding(false));
        }

        private static void MoveDirectoryWithRetry(string sourceDir, string destDir)
        {
            Exception last = null;
            for (int i = 0; i < 6; i++)
            {
                try
                {
                    Directory.Move(sourceDir, destDir);
                    return;
                }
                catch (Exception ex)
                {
                    last = ex;
                    Thread.Sleep(200);
                }
            }
            throw last ?? new IOException("无法移动目录：" + sourceDir);
        }

        private static bool TryDeleteDirectoryWithRetry(string dir)
        {
            for (int i = 0; i < 8; i++)
            {
                try
                {
                    if (!Directory.Exists(dir)) return true;
                    Directory.Delete(dir, true);
                    if (!Directory.Exists(dir)) return true;
                }
                catch
                {
                    Thread.Sleep(200);
                }
            }
            return !Directory.Exists(dir);
        }

        private static void TryDeleteFile(string path)
        {
            if (String.IsNullOrWhiteSpace(path)) return;
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static byte[] ReadStreamLimited(Stream stream, int maxBytes)
        {
            using (MemoryStream ms = new MemoryStream())
            {
                byte[] buf = new byte[8192];
                int read;
                while ((read = stream.Read(buf, 0, buf.Length)) > 0)
                {
                    if (ms.Length + read > maxBytes)
                        throw new InvalidDataException("索引文件体积超限");
                    ms.Write(buf, 0, read);
                }
                return ms.ToArray();
            }
        }

        private static string BytesToLowerHex(byte[] bytes)
        {
            StringBuilder sb = new StringBuilder(bytes.Length * 2);
            for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2"));
            return sb.ToString();
        }

        private static string Str(Dictionary<string, object> dict, string key)
        {
            object val;
            return dict != null && dict.TryGetValue(key, out val) && val != null
                ? (Convert.ToString(val) ?? "").Trim()
                : "";
        }

        private static long Long(Dictionary<string, object> dict, string key)
        {
            object val;
            if (dict == null || !dict.TryGetValue(key, out val) || val == null) return 0;
            try { return Convert.ToInt64(val); } catch { return 0; }
        }

        private static Dictionary<string, object> Fail(string message)
        {
            return new Dictionary<string, object> { { "ok", false }, { "message", message ?? "操作失败" } };
        }
    }
}

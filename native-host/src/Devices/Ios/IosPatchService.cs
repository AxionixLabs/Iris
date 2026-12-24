using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 管理 iOS 独立扩展补丁包（安装目录：%LOCALAPPDATA%\Iris\Tools\ios-pack）：
    /// 支持从内网 Z 盘映射服务（http://192.168.2.82/iris/ios-pack/index.json）或本机 Z:\iris\ios-pack\ 下载校验安装与一键卸载。
    /// </summary>
    internal sealed class IosPatchService
    {
        private const string DefaultHttpIndexEndpoint = "http://192.168.2.82/iris/ios-pack/index.json";
        private const string DefaultLocalPackDir = @"Z:\iris\ios-pack";
        private const string DefaultLocalIrisDir = @"Z:\iris";
        private const int MaxIndexBytes = 1024 * 1024;
        private const int MaxPackageBytes = 64 * 1024 * 1024;

        private sealed class RemotePatchInfo
        {
            internal string Id = "iris-ios-patch";
            internal string Name = "iOS 设备支持补丁包";
            internal string Description = "";
            internal string Version = "";
            internal long Size;
            internal string Sha256 = "";
            internal string FileName = "";
            internal string SourceKind = "";
            internal Uri DownloadUri;
            internal string LocalZipPath = "";
        }

        private readonly object gate = new object();
        private readonly string localDataDirectory;
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
        private bool busy;

        internal IosPatchService(string localDataDirectory)
        {
            this.localDataDirectory = localDataDirectory ?? "";
        }

        internal string InstallDirectory
        {
            get { return Path.Combine(localDataDirectory, "Tools", "ios-pack"); }
        }

        internal string LegacyInstallDirectory
        {
            get { return Path.Combine(localDataDirectory, "Tools", "ios-airplay"); }
        }

        internal string ExecutablePath
        {
            get { return Path.Combine(InstallDirectory, "Iris.AirPlay.exe"); }
        }

        internal string ManifestPath
        {
            get { return Path.Combine(InstallDirectory, "manifest.json"); }
        }

        internal bool IsInstalled
        {
            get
            {
                try
                {
                    return !String.IsNullOrWhiteSpace(localDataDirectory) &&
                        File.Exists(ExecutablePath) &&
                        File.Exists(ManifestPath);
                }
                catch
                {
                    return false;
                }
            }
        }

        internal string FindExecutable()
        {
            return IsInstalled ? ExecutablePath : "";
        }

        internal string ReadInstalledVersion()
        {
            if (!IsInstalled) return "";
            try
            {
                string raw = File.ReadAllText(ManifestPath, Encoding.UTF8);
                Dictionary<string, object> dict = serializer.DeserializeObject(raw) as Dictionary<string, object>;
                if (dict != null && dict.ContainsKey("version"))
                    return (Convert.ToString(dict["version"]) ?? "").Trim();
            }
            catch { }
            return "";
        }

        internal Dictionary<string, object> GetStatus(bool checkRemote)
        {
            bool installed = IsInstalled;
            string installedVersion = installed ? ReadInstalledVersion() : "";
            bool currentBusy;
            lock (gate) currentBusy = busy;

            bool appleAvailable = false;
            string appleDetail = "";
            string appleError = "";
            if (installed)
            {
                appleAvailable = IosUsbmuxClient.IsServiceAvailable(out appleDetail, out appleError);
            }

            bool remoteAvailable = false;
            string remoteVersion = "";
            long remoteSize = 0;
            string remoteSource = "";
            string remoteError = "";
            string remoteDescription = "";
            if (checkRemote)
            {
                RemotePatchInfo remote;
                string err;
                if (TryResolveRemote(out remote, out err))
                {
                    remoteAvailable = true;
                    remoteVersion = remote.Version;
                    remoteSize = remote.Size;
                    remoteSource = remote.SourceKind;
                    remoteDescription = remote.Description;
                }
                else
                {
                    remoteError = err;
                }
            }

            bool updateAvailable = installed && remoteAvailable &&
                !String.IsNullOrWhiteSpace(remoteVersion) &&
                !String.Equals(installedVersion, remoteVersion, StringComparison.OrdinalIgnoreCase);

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "installed", installed },
                { "installed_version", installedVersion },
                { "install_dir", InstallDirectory },
                { "executable_path", installed ? ExecutablePath : "" },
                { "apple_service_available", appleAvailable },
                { "apple_service_detail", appleDetail ?? "" },
                { "apple_service_error", appleError ?? "" },
                { "remote_available", remoteAvailable },
                { "remote_version", remoteVersion },
                { "remote_size", remoteSize },
                { "remote_source", remoteSource },
                { "remote_description", remoteDescription },
                { "remote_error", remoteError },
                { "update_available", updateAvailable },
                { "busy", currentBusy }
            };
        }

        internal Dictionary<string, object> Install(Action beforeReplace)
        {
            lock (gate)
            {
                if (busy) return Fail("iOS 补丁包正在处理中，请稍候");
                busy = true;
            }
            string stagingDir = "";
            string backupDir = "";
            try
            {
                RemotePatchInfo remote;
                string resolveError;
                if (!TryResolveRemote(out remote, out resolveError))
                    return Fail(resolveError.Length > 0 ? resolveError : "未在 Z 盘或内网服务中找到 iOS 补丁包");

                byte[] zipBytes = DownloadPackageBytes(remote);
                if (zipBytes == null || zipBytes.Length == 0)
                    return Fail("下载的 iOS 补丁包为空");
                if (zipBytes.Length > MaxPackageBytes)
                    return Fail("iOS 补丁包体积超过限制");
                if (remote.Size > 0 && zipBytes.Length != remote.Size)
                    return Fail("iOS 补丁包大小校验失败（期望 " + remote.Size + " 字节，实际 " + zipBytes.Length + " 字节）");
                if (!String.IsNullOrWhiteSpace(remote.Sha256))
                {
                    string actualHash = ComputeSha256Hex(zipBytes);
                    if (!String.Equals(actualHash, remote.Sha256.Trim(), StringComparison.OrdinalIgnoreCase))
                        return Fail("iOS 补丁包 SHA-256 校验失败，请确认文件完整后重试");
                }

                string toolsRoot = Path.Combine(localDataDirectory, "Tools");
                Directory.CreateDirectory(toolsRoot);
                stagingDir = Path.Combine(toolsRoot, "ios-pack.staging." + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(stagingDir);

                ExtractZipSafely(zipBytes, stagingDir);
                string payloadRoot = ResolveExtractedRoot(stagingDir);
                string stagedExe = Path.Combine(payloadRoot, "Iris.AirPlay.exe");
                if (!File.Exists(stagedExe))
                    return Fail("补丁包内容无效：缺少 Iris.AirPlay.exe");

                EnsureManifestExists(payloadRoot, remote);

                if (beforeReplace != null) beforeReplace();

                string targetDir = InstallDirectory;
                if (Directory.Exists(targetDir))
                {
                    backupDir = Path.Combine(toolsRoot, "ios-pack.backup." + Guid.NewGuid().ToString("N"));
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
                // 清理旧目录名遗留，避免重复占用空间
                if (Directory.Exists(LegacyInstallDirectory)) TryDeleteDirectoryWithRetry(LegacyInstallDirectory);

                string version = ReadInstalledVersion();
                string sourceLabel = remote.SourceKind == "z-drive" ? "Z 盘" : "内网服务";
                NativeLog.Write("ios patch installed version=" + version + " source=" + remote.SourceKind + " dir=" + targetDir);
                lock (gate) busy = false;
                Dictionary<string, object> status = GetStatus(false);
                status["ok"] = true;
                status["busy"] = false;
                status["message"] = "已从" + sourceLabel + "安装 iOS 补丁包" + (version.Length > 0 ? " v" + version : "");
                return status;
            }
            catch (Exception ex)
            {
                NativeLog.Write("ios patch install failed: " + ex);
                return Fail("安装 iOS 补丁包失败：" + ex.Message);
            }
            finally
            {
                if (stagingDir.Length > 0) TryDeleteDirectoryWithRetry(stagingDir);
                lock (gate) busy = false;
            }
        }

        internal Dictionary<string, object> Uninstall(Action beforeDelete)
        {
            lock (gate)
            {
                if (busy) return Fail("iOS 补丁包正在处理中，请稍候");
                busy = true;
            }
            try
            {
                if (beforeDelete != null) beforeDelete();

                bool removedAny = false;
                if (Directory.Exists(InstallDirectory))
                {
                    if (!TryDeleteDirectoryWithRetry(InstallDirectory))
                        return Fail("无法删除补丁包文件，请确认没有进程占用后重试");
                    removedAny = true;
                }
                if (Directory.Exists(LegacyInstallDirectory))
                {
                    if (TryDeleteDirectoryWithRetry(LegacyInstallDirectory))
                        removedAny = true;
                }
                NativeLog.Write("ios patch uninstalled removed=" + removedAny);
                lock (gate) busy = false;
                Dictionary<string, object> status = GetStatus(false);
                status["ok"] = true;
                status["busy"] = false;
                status["message"] = removedAny ? "已卸载 iOS 扩展补丁包" : "iOS 扩展补丁包当前未安装";
                return status;
            }
            catch (Exception ex)
            {
                NativeLog.Write("ios patch uninstall failed: " + ex);
                return Fail("卸载 iOS 补丁包失败：" + ex.Message);
            }
            finally
            {
                lock (gate) busy = false;
            }
        }

        private bool TryResolveRemote(out RemotePatchInfo info, out string error)
        {
            info = null;
            error = "";
            string overrideEndpoint = (Environment.GetEnvironmentVariable("IRIS_IOS_PATCH_ENDPOINT") ?? "").Trim();
            if (overrideEndpoint.Length > 0)
            {
                if (overrideEndpoint.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                    overrideEndpoint.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    return TryResolveHttpIndex(overrideEndpoint, out info, out error);
                }
                return TryResolveLocalPath(overrideEndpoint, out info, out error);
            }

            string httpError;
            if (TryResolveHttpIndex(DefaultHttpIndexEndpoint, out info, out httpError))
                return true;

            string localError;
            if (TryResolveLocalPath(DefaultLocalPackDir, out info, out localError))
                return true;

            if (TryResolveLocalZipInDir(DefaultLocalIrisDir, out info))
                return true;

            error = "未在 Z:\\iris\\ios-pack 或内网服务中找到 iOS 补丁包（" +
                (localError.Length > 0 ? localError : httpError) + "）";
            return false;
        }

        private bool TryResolveHttpIndex(string indexUrl, out RemotePatchInfo info, out string error)
        {
            info = null;
            error = "";
            try
            {
                Uri indexUri = new Uri(indexUrl);
                byte[] raw = DownloadHttpBytes(indexUri, MaxIndexBytes, 4000);
                string text = Encoding.UTF8.GetString(raw);
                Dictionary<string, object> dict = serializer.DeserializeObject(text) as Dictionary<string, object>;
                if (dict == null) { error = "索引 JSON 格式无效"; return false; }

                RemotePatchInfo parsed = ParseIndexDictionary(dict);
                string downloadUrl = ReadString(dict, "downloadUrl");
                if (String.IsNullOrWhiteSpace(downloadUrl))
                    downloadUrl = ReadString(dict, "fileName");
                if (String.IsNullOrWhiteSpace(downloadUrl))
                {
                    error = "索引缺少 downloadUrl";
                    return false;
                }
                parsed.DownloadUri = new Uri(indexUri, downloadUrl);
                parsed.SourceKind = "http";
                info = parsed;
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private bool TryResolveLocalPath(string path, out RemotePatchInfo info, out string error)
        {
            info = null;
            error = "";
            try
            {
                if (File.Exists(path))
                {
                    if (path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
                    {
                        info = BuildInfoFromLocalZip(path);
                        return true;
                    }
                    return TryParseLocalIndexFile(path, out info, out error);
                }
                if (!Directory.Exists(path))
                {
                    error = "目录不存在：" + path;
                    return false;
                }
                string indexPath = Path.Combine(path, "index.json");
                if (File.Exists(indexPath))
                {
                    if (TryParseLocalIndexFile(indexPath, out info, out error))
                        return true;
                }
                if (TryResolveLocalZipInDir(path, out info))
                    return true;
                error = "未找到 index.json 或补丁压缩包：" + path;
                return false;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private bool TryParseLocalIndexFile(string indexFile, out RemotePatchInfo info, out string error)
        {
            info = null;
            error = "";
            try
            {
                string raw = File.ReadAllText(indexFile, Encoding.UTF8);
                Dictionary<string, object> dict = serializer.DeserializeObject(raw) as Dictionary<string, object>;
                if (dict == null) { error = "Z 盘索引格式无效"; return false; }
                RemotePatchInfo parsed = ParseIndexDictionary(dict);
                string baseDir = Path.GetDirectoryName(indexFile) ?? DefaultLocalPackDir;
                string fileName = parsed.FileName;
                if (String.IsNullOrWhiteSpace(fileName))
                {
                    string dl = ReadString(dict, "downloadUrl");
                    if (!String.IsNullOrWhiteSpace(dl))
                    {
                        int slash = dl.LastIndexOf('/');
                        fileName = slash >= 0 ? dl.Substring(slash + 1) : dl;
                    }
                }
                if (String.IsNullOrWhiteSpace(fileName))
                {
                    error = "Z 盘索引缺少 fileName";
                    return false;
                }
                string zipPath = Path.Combine(baseDir, fileName);
                if (!File.Exists(zipPath))
                {
                    error = "Z 盘缺少补丁文件：" + zipPath;
                    return false;
                }
                parsed.LocalZipPath = zipPath;
                parsed.SourceKind = "z-drive";
                info = parsed;
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private bool TryResolveLocalZipInDir(string dir, out RemotePatchInfo info)
        {
            info = null;
            try
            {
                if (!Directory.Exists(dir)) return false;
                FileInfo match = new DirectoryInfo(dir)
                    .GetFiles("Iris-iOS-*.zip", SearchOption.TopDirectoryOnly)
                    .OrderByDescending(f => f.LastWriteTimeUtc)
                    .FirstOrDefault();
                if (match == null) return false;
                info = BuildInfoFromLocalZip(match.FullName);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static RemotePatchInfo BuildInfoFromLocalZip(string zipPath)
        {
            FileInfo fi = new FileInfo(zipPath);
            string version = "";
            Match m = Regex.Match(fi.Name, @"(\d+\.\d+\.\d+(?:-[0-9A-Za-z._-]+)?)\.zip$", RegexOptions.IgnoreCase);
            if (m.Success) version = m.Groups[1].Value;
            return new RemotePatchInfo
            {
                Id = "iris-ios-patch",
                Name = "iOS 设备支持补丁包",
                Description = "提供 iPhone USB 识别、智能日志抓取及 AirPlay 实时投屏录屏能力",
                Version = version,
                Size = fi.Length,
                Sha256 = "",
                FileName = fi.Name,
                LocalZipPath = fi.FullName,
                SourceKind = "z-drive"
            };
        }

        private static RemotePatchInfo ParseIndexDictionary(Dictionary<string, object> dict)
        {
            long size = 0;
            object rawSize;
            if (dict.TryGetValue("size", out rawSize) && rawSize != null)
            {
                try { size = Convert.ToInt64(rawSize); } catch { size = 0; }
            }
            return new RemotePatchInfo
            {
                Id = ReadString(dict, "id", "iris-ios-patch"),
                Name = ReadString(dict, "name", "iOS 设备支持补丁包"),
                Description = ReadString(dict, "description"),
                Version = ReadString(dict, "version"),
                Size = size,
                Sha256 = ReadString(dict, "sha256"),
                FileName = ReadString(dict, "fileName")
            };
        }

        private static byte[] DownloadPackageBytes(RemotePatchInfo remote)
        {
            if (remote.SourceKind == "z-drive" && !String.IsNullOrWhiteSpace(remote.LocalZipPath))
                return File.ReadAllBytes(remote.LocalZipPath);
            if (remote.DownloadUri != null)
                return DownloadHttpBytes(remote.DownloadUri, MaxPackageBytes, 30000);
            throw new InvalidOperationException("缺少有效的补丁包下载地址");
        }

        private static byte[] DownloadHttpBytes(Uri uri, int maxBytes, int timeoutMs)
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(uri);
            request.Method = "GET";
            request.Timeout = timeoutMs;
            request.ReadWriteTimeout = timeoutMs;
            request.Proxy = null;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                if ((int)response.StatusCode < 200 || (int)response.StatusCode >= 300)
                    throw new IOException("HTTP " + (int)response.StatusCode);
                if (response.ContentLength > maxBytes)
                    throw new IOException("远端文件超过大小上限");
                using (Stream stream = response.GetResponseStream())
                using (MemoryStream ms = new MemoryStream())
                {
                    byte[] buf = new byte[32768];
                    int read;
                    while ((read = stream.Read(buf, 0, buf.Length)) > 0)
                    {
                        if (ms.Length + read > maxBytes)
                            throw new IOException("下载内容超过大小上限");
                        ms.Write(buf, 0, read);
                    }
                    return ms.ToArray();
                }
            }
        }

        private static void ExtractZipSafely(byte[] zipBytes, string targetDir)
        {
            string fullRoot = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) +
                Path.DirectorySeparatorChar;
            using (MemoryStream ms = new MemoryStream(zipBytes, false))
            using (ZipArchive archive = new ZipArchive(ms, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string rel = (entry.FullName ?? "").Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
                    if (String.IsNullOrWhiteSpace(rel)) continue;
                    string destPath = Path.GetFullPath(Path.Combine(targetDir, rel));
                    if (!destPath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("补丁包包含非法路径：" + entry.FullName);
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal) ||
                        entry.FullName.EndsWith("\\", StringComparison.Ordinal))
                    {
                        Directory.CreateDirectory(destPath);
                        continue;
                    }
                    string parent = Path.GetDirectoryName(destPath);
                    if (!String.IsNullOrWhiteSpace(parent)) Directory.CreateDirectory(parent);
                    using (Stream src = entry.Open())
                    using (FileStream dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        src.CopyTo(dst);
                    }
                }
            }
        }

        private static string ResolveExtractedRoot(string stagingDir)
        {
            if (File.Exists(Path.Combine(stagingDir, "Iris.AirPlay.exe")))
                return stagingDir;
            string[] subDirs = Directory.GetDirectories(stagingDir);
            if (subDirs.Length == 1 && File.Exists(Path.Combine(subDirs[0], "Iris.AirPlay.exe")))
                return subDirs[0];
            return stagingDir;
        }

        private void EnsureManifestExists(string rootDir, RemotePatchInfo remote)
        {
            string path = Path.Combine(rootDir, "manifest.json");
            if (File.Exists(path)) return;
            Dictionary<string, object> manifest = new Dictionary<string, object>
            {
                { "id", "iris-ios-patch" },
                { "name", String.IsNullOrWhiteSpace(remote.Name) ? "iOS 设备支持补丁包" : remote.Name },
                { "version", remote.Version ?? "" },
                { "entry", "Iris.AirPlay.exe" }
            };
            File.WriteAllText(path, serializer.Serialize(manifest), new UTF8Encoding(false));
        }

        private static void MoveDirectoryWithRetry(string sourceDir, string destDir)
        {
            for (int i = 0; i < 6; i++)
            {
                try
                {
                    Directory.Move(sourceDir, destDir);
                    return;
                }
                catch (IOException)
                {
                    if (i == 5) throw;
                    Thread.Sleep(150);
                }
                catch (UnauthorizedAccessException)
                {
                    if (i == 5) throw;
                    Thread.Sleep(150);
                }
            }
        }

        private static bool TryDeleteDirectoryWithRetry(string dir)
        {
            if (String.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return true;
            for (int i = 0; i < 6; i++)
            {
                try
                {
                    Directory.Delete(dir, true);
                    return true;
                }
                catch (DirectoryNotFoundException)
                {
                    return true;
                }
                catch
                {
                    if (i < 5) Thread.Sleep(150);
                }
            }
            return !Directory.Exists(dir);
        }

        private static string ComputeSha256Hex(byte[] data)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(data);
                StringBuilder sb = new StringBuilder(hash.Length * 2);
                for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private static string ReadString(Dictionary<string, object> dict, string key, string fallback = "")
        {
            object raw;
            if (dict == null || !dict.TryGetValue(key, out raw) || raw == null) return fallback;
            string s = Convert.ToString(raw);
            return String.IsNullOrWhiteSpace(s) ? fallback : s.Trim();
        }

        private Dictionary<string, object> Fail(string message)
        {
            Dictionary<string, object> status = GetStatus(false);
            status["ok"] = false;
            status["busy"] = false;
            status["message"] = message ?? "操作失败";
            return status;
        }
    }
}

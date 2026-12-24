using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 管理从内网 HTTP（http://192.168.2.82/iris/tools/index.json）或本机 Z 盘（Z:\iris\tools\）下载安装的
    /// 托管设备工具（scrcpy、ffmpeg），支持流式 SHA-256 校验、原子目录替换与一键卸载，且不触碰系统已有安装。
    /// </summary>
    internal sealed class ManagedToolPackService
    {
        private const string DefaultHttpIndexEndpoint = "http://192.168.2.82/iris/tools/index.json";
        private const string DefaultLocalToolsDir = @"Z:\iris\tools";
        private const int MaxIndexBytes = 1024 * 1024;
        private const long MaxPackageBytes = 256L * 1024L * 1024L;

        private sealed class ToolSpec
        {
            internal string Key;
            internal string DisplayName;
            internal string FolderName;
            internal string EntryFileName;
            internal string[] RequiredFiles;
            internal string ZipPrefix;
        }

        private sealed class RemoteToolInfo
        {
            internal string Key = "";
            internal string Name = "";
            internal string Version = "";
            internal long Size;
            internal string Sha256 = "";
            internal string FileName = "";
            internal string SourceKind = "";
            internal Uri DownloadUri;
            internal string LocalZipPath = "";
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
                    RequiredFiles = new[] { "scrcpy.exe", "scrcpy-server" },
                    ZipPrefix = "scrcpy"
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
                    RequiredFiles = new[] { "ffmpeg.exe" },
                    ZipPrefix = "ffmpeg"
                }
            }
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

        internal Dictionary<string, object> Install(string tool, Action beforeReplace, out bool sourceUnavailable)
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
                RemoteToolInfo remote;
                string resolveError;
                if (!TryResolveRemote(spec, out remote, out resolveError))
                {
                    sourceUnavailable = true;
                    return Fail(resolveError.Length > 0 ? resolveError : "未在 Z 盘或内网服务中找到 " + spec.DisplayName + " 工具包");
                }

                string toolsRoot = Path.Combine(localDataDirectory, "Tools");
                Directory.CreateDirectory(toolsRoot);
                tempZipPath = Path.Combine(toolsRoot, spec.FolderName + ".download." + Guid.NewGuid().ToString("N") + ".zip");

                long actualSize;
                string actualSha256;
                DownloadToFileAndHash(remote, tempZipPath, out actualSize, out actualSha256);

                if (actualSize <= 0)
                    return Fail("下载的 " + spec.DisplayName + " 工具包为空");
                if (actualSize > MaxPackageBytes)
                    return Fail(spec.DisplayName + " 工具包体积超过限制");
                if (remote.Size > 0 && actualSize != remote.Size)
                    return Fail(spec.DisplayName + " 工具包大小校验失败（期望 " + remote.Size + " 字节，实际 " + actualSize + " 字节）");
                if (!String.IsNullOrWhiteSpace(remote.Sha256) &&
                    !String.Equals(actualSha256, remote.Sha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    return Fail(spec.DisplayName + " 工具包 SHA-256 校验失败，请确认文件完整后重试");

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
                string sourceLabel = remote.SourceKind == "z-drive" ? "Z 盘" : "内网服务";
                NativeLog.Write("managed tool installed key=" + spec.Key + " version=" + version + " source=" + remote.SourceKind + " path=" + installedExe);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "key", spec.Key },
                    { "path", installedExe },
                    { "version", version },
                    { "managed", true },
                    { "message", "已从" + sourceLabel + "安装 " + spec.DisplayName + (version.Length > 0 ? " v" + version : "") }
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

        private bool TryResolveRemote(ToolSpec spec, out RemoteToolInfo info, out string error)
        {
            info = null;
            error = "";
            List<string> errors = new List<string>();

            string envSource = (Environment.GetEnvironmentVariable("IRIS_TOOLS_PACK_SOURCE") ?? "").Trim();
            if (envSource.Length > 0)
            {
                if (TryResolveFromConfiguredSource(envSource, spec, out info, out error))
                    return true;
                if (error.Length > 0) errors.Add(error);
            }

            if (TryResolveFromHttp(DefaultHttpIndexEndpoint, spec, out info, out error))
                return true;
            if (error.Length > 0) errors.Add(error);

            if (TryResolveFromLocalDirectory(DefaultLocalToolsDir, spec, out info, out error))
                return true;
            if (error.Length > 0) errors.Add(error);

            error = errors.Count > 0 ? String.Join("；", errors.Distinct()) : "未在 Z 盘或内网服务中找到 " + spec.DisplayName + " 工具包";
            return false;
        }

        private bool TryResolveFromConfiguredSource(string source, ToolSpec spec, out RemoteToolInfo info, out string error)
        {
            info = null;
            error = "";
            if (source.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                source.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                string indexUrl = source.EndsWith(".json", StringComparison.OrdinalIgnoreCase)
                    ? source
                    : source.TrimEnd('/') + "/index.json";
                return TryResolveFromHttp(indexUrl, spec, out info, out error);
            }
            return TryResolveFromLocalDirectory(source, spec, out info, out error);
        }

        private bool TryResolveFromHttp(string indexUrl, ToolSpec spec, out RemoteToolInfo info, out string error)
        {
            info = null;
            error = "";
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
                    return TryParseIndexJson(json, spec, "http", indexUri, null, out info, out error);
                }
            }
            catch (Exception ex)
            {
                error = "内网工具服务不可达（" + ex.Message + "）";
                return false;
            }
        }

        private bool TryResolveFromLocalDirectory(string dir, ToolSpec spec, out RemoteToolInfo info, out string error)
        {
            info = null;
            error = "";
            if (String.IsNullOrWhiteSpace(dir)) return false;
            try
            {
                if (!Directory.Exists(dir))
                {
                    error = "目录不存在：" + dir;
                    return false;
                }
                string indexPath = Path.Combine(dir, "index.json");
                if (File.Exists(indexPath))
                {
                    string json = File.ReadAllText(indexPath, Encoding.UTF8);
                    if (TryParseIndexJson(json, spec, "z-drive", null, dir, out info, out error))
                        return true;
                }

                // 兼容直接放 ZIP 文件（无 index.json）的场景
                string[] searchDirs = new[] { dir, Path.Combine(dir, spec.FolderName) };
                for (int i = 0; i < searchDirs.Length; i++)
                {
                    if (!Directory.Exists(searchDirs[i])) continue;
                    FileInfo zip = new DirectoryInfo(searchDirs[i])
                        .GetFiles(spec.ZipPrefix + "*.zip")
                        .OrderByDescending(f => f.LastWriteTimeUtc)
                        .FirstOrDefault();
                    if (zip != null && zip.Length > 0)
                    {
                        info = new RemoteToolInfo
                        {
                            Key = spec.Key,
                            Name = spec.DisplayName,
                            Version = ExtractVersionFromFileName(zip.Name),
                            Size = zip.Length,
                            FileName = zip.Name,
                            SourceKind = "z-drive",
                            LocalZipPath = zip.FullName
                        };
                        return true;
                    }
                }
                if (error.Length == 0) error = "未在 " + dir + " 中找到 " + spec.DisplayName + " 压缩包";
                return false;
            }
            catch (Exception ex)
            {
                error = "读取 Z 盘工具目录失败：" + ex.Message;
                return false;
            }
        }

        private bool TryParseIndexJson(string json, ToolSpec spec, string sourceKind, Uri baseUri, string localBaseDir,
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

            if (sourceKind == "http")
            {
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
            else
            {
                string zipName = fileName.Length > 0 ? fileName : Path.GetFileName(downloadUrl);
                if (zipName.Length == 0) { error = "工具索引缺少文件名"; return false; }
                string localPath = Path.Combine(localBaseDir ?? "", zipName);
                if (!File.Exists(localPath))
                {
                    string nested = Path.Combine(localBaseDir ?? "", spec.FolderName, zipName);
                    if (File.Exists(nested)) localPath = nested;
                }
                if (!File.Exists(localPath))
                {
                    error = "Z 盘缺少工具文件：" + zipName;
                    return false;
                }
                info = new RemoteToolInfo
                {
                    Key = spec.Key,
                    Name = Str(entry, "name").Length > 0 ? Str(entry, "name") : spec.DisplayName,
                    Version = version,
                    Size = size,
                    Sha256 = sha256,
                    FileName = zipName,
                    SourceKind = "z-drive",
                    LocalZipPath = localPath
                };
                return true;
            }
        }

        private static void DownloadToFileAndHash(RemoteToolInfo remote, string destinationPath, out long totalBytes, out string sha256Hex)
        {
            totalBytes = 0;
            using (SHA256 sha = SHA256.Create())
            using (FileStream output = new FileStream(destinationPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                byte[] buffer = new byte[64 * 1024];
                if (remote.SourceKind == "z-drive")
                {
                    using (FileStream input = new FileStream(remote.LocalZipPath, FileMode.Open, FileAccess.Read, FileShare.Read))
                    {
                        CopyAndHash(input, output, sha, buffer, out totalBytes);
                    }
                }
                else
                {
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
                        CopyAndHash(input, output, sha, buffer, out totalBytes);
                    }
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                sha256Hex = BytesToLowerHex(sha.Hash);
            }
        }

        private static void CopyAndHash(Stream input, Stream output, SHA256 sha, byte[] buffer, out long totalBytes)
        {
            totalBytes = 0;
            int read;
            while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                totalBytes += read;
                if (totalBytes > MaxPackageBytes)
                    throw new InvalidDataException("工具包大小超过限制");
                sha.TransformBlock(buffer, 0, read, null, 0);
                output.Write(buffer, 0, read);
            }
            output.Flush();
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

        private static string ExtractVersionFromFileName(string fileName)
        {
            if (String.IsNullOrWhiteSpace(fileName)) return "";
            string stem = Path.GetFileNameWithoutExtension(fileName);
            int idx = stem.LastIndexOf('-');
            if (idx >= 0 && idx + 1 < stem.Length)
            {
                string tail = stem.Substring(idx + 1).TrimStart('v', 'V');
                if (tail.Length > 0 && Char.IsDigit(tail[0])) return tail;
            }
            return "";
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

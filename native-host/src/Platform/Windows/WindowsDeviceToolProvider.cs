using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace Iris.Native
{
    /// <summary>
    /// Windows 平台设备工具（ADB、AAPT、scrcpy、FFmpeg）路径探测与 WinGet 安装启动器。
    /// </summary>
    internal sealed class WindowsDeviceToolProvider : IDeviceToolProvider
    {
        private readonly IPlatformPaths paths;
        private readonly Func<EnvironmentVariableTarget, string> pathProvider;

        internal WindowsDeviceToolProvider(IPlatformPaths platformPaths)
            : this(platformPaths, target => Environment.GetEnvironmentVariable("PATH", target))
        {
        }

        internal WindowsDeviceToolProvider(IPlatformPaths platformPaths,
            Func<EnvironmentVariableTarget, string> getPath)
        {
            paths = platformPaths;
            pathProvider = getPath;
        }

        public string FindAdb()
        {
            List<string> candidates = new List<string>();
            candidates.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "adb.exe"));
            foreach (string variable in new[] { "ANDROID_HOME", "ANDROID_SDK_ROOT" })
            {
                string root = Environment.GetEnvironmentVariable(variable);
                if (!String.IsNullOrWhiteSpace(root))
                    candidates.Add(Path.Combine(root, "platform-tools", "adb.exe"));
            }
            candidates.Add(Path.Combine(LocalApplicationData(), "Android", "Sdk", "platform-tools", "adb.exe"));
            candidates.Add(Path.Combine(LocalApplicationData(), "Microsoft", "WinGet", "Links", "adb.exe"));
            AddWinGetToolCandidates(candidates, "Google.PlatformTools", "adb.exe");
            AddPathCandidates(candidates, "adb.exe");
            string localAdb = candidates.FirstOrDefault(File.Exists);
            if (!String.IsNullOrWhiteSpace(localAdb)) return localAdb;

            // scrcpy 发行包常自带 adb.exe，此处优先使用前面找到的独立配置/本地 adb，找不到时再回退到随包副本。
            string scrcpy = FindScrcpy();
            if (!String.IsNullOrWhiteSpace(scrcpy))
            {
                string scrcpyDirectory = Path.GetDirectoryName(scrcpy);
                string bundledAdb = Path.Combine(scrcpyDirectory ?? "", "adb.exe");
                if (File.Exists(bundledAdb)) return bundledAdb;
            }
            return "";
        }

        public string FindAapt()
        {
            List<string> candidates = new List<string>();
            string configured = Environment.GetEnvironmentVariable("AAPT_PATH");
            if (!String.IsNullOrWhiteSpace(configured))
                candidates.Add(Directory.Exists(configured) ? Path.Combine(configured, "aapt.exe") : configured);
            candidates.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "aapt.exe"));
            foreach (string variable in new[] { "ANDROID_HOME", "ANDROID_SDK_ROOT" })
                AddBuildToolsCandidates(candidates, Environment.GetEnvironmentVariable(variable));
            AddBuildToolsCandidates(candidates, Path.Combine(LocalApplicationData(), "Android", "Sdk"));
            foreach (DriveInfo drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (!drive.IsReady) continue;
                    AddBuildToolsCandidates(candidates, Path.Combine(drive.RootDirectory.FullName,
                        "devicemesh-node-windows-amd64", "tools", "runtime", "android-sdk"));
                }
                catch { }
            }
            AddPathCandidates(candidates, "aapt.exe");
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }

        public string FindScrcpy()
        {
            List<string> candidates = new List<string>();
            candidates.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "scrcpy.exe"));
            candidates.Add(Path.Combine(LocalApplicationData(), "Microsoft", "WinGet", "Links", "scrcpy.exe"));
            AddWinGetToolCandidates(candidates, "Genymobile.scrcpy", "scrcpy.exe");
            string configured = Environment.GetEnvironmentVariable("SCRCPY_PATH");
            if (!String.IsNullOrWhiteSpace(configured))
                candidates.Add(Directory.Exists(configured) ? Path.Combine(configured, "scrcpy.exe") : configured);
            AddPathCandidates(candidates, "scrcpy.exe");
            // 优先使用电脑已有版本；未检测到时再回退到 Iris 从 Z 盘/内网托管下载的副本。
            if (paths != null && !String.IsNullOrWhiteSpace(paths.LocalDataDirectory))
                candidates.Add(Path.Combine(paths.LocalDataDirectory, "Tools", "scrcpy", "scrcpy.exe"));
            return candidates.FirstOrDefault(candidate => File.Exists(candidate) &&
                File.Exists(Path.Combine(Path.GetDirectoryName(candidate), "scrcpy-server"))) ?? "";
        }

        public string FindFfmpeg()
        {
            List<string> candidates = new List<string>();
            string configured = Environment.GetEnvironmentVariable("FFMPEG_PATH");
            if (!String.IsNullOrWhiteSpace(configured))
                candidates.Add(Directory.Exists(configured) ? Path.Combine(configured, "ffmpeg.exe") : configured);
            candidates.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ffmpeg.exe"));
            candidates.Add(Path.Combine(LocalApplicationData(), "Microsoft", "WinGet", "Links", "ffmpeg.exe"));
            AddWinGetToolCandidates(candidates, "Gyan.FFmpeg", "ffmpeg.exe");
            string scrcpy = FindScrcpy();
            if (!String.IsNullOrWhiteSpace(scrcpy))
                candidates.Add(Path.Combine(Path.GetDirectoryName(scrcpy), "ffmpeg.exe"));
            AddPathCandidates(candidates, "ffmpeg.exe");
            // 优先使用电脑已有版本；未检测到时再回退到 Iris 从 Z 盘/内网托管下载的副本。
            if (paths != null && !String.IsNullOrWhiteSpace(paths.LocalDataDirectory))
                candidates.Add(Path.Combine(paths.LocalDataDirectory, "Tools", "ffmpeg", "ffmpeg.exe"));
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }

        public bool InstallerAvailable { get { return FindWinget().Length > 0; } }
        public string InstallerUnavailableMessage { get { return "未找到 WinGet，请先从 Microsoft Store 安装“应用安装程序”"; } }

        public string PackageName(string tool)
        {
            tool = (tool ?? "").Trim().ToLowerInvariant();
            return tool == "adb" ? "Google.PlatformTools" :
                tool == "scrcpy" ? "Genymobile.scrcpy" :
                tool == "ffmpeg" ? "Gyan.FFmpeg" : "";
        }

        internal string PackageVersion(string tool)
        {
            tool = (tool ?? "").Trim().ToLowerInvariant();
            return tool == "scrcpy" ? "5.0.1" :
                tool == "ffmpeg" ? "9.0.2" : "";
        }

        public Process LaunchInstaller(string tool, string workingDirectory)
        {
            string packageId = PackageName(tool);
            if (packageId.Length == 0) throw new NotSupportedException("不支持的环境工具");
            string winget = FindWinget();
            if (winget.Length == 0) throw new InvalidOperationException(InstallerUnavailableMessage);
            return Process.Start(new ProcessStartInfo("cmd.exe", BuildInstallCommand(
                winget, packageId, PackageVersion(tool)))
            {
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Normal,
                WorkingDirectory = workingDirectory
            });
        }

        internal static string BuildInstallCommand(string winget, string packageId, string version)
        {
            string versionArgument = String.IsNullOrWhiteSpace(version)
                ? ""
                : " --version " + version.Trim();
            return "/d /s /c \"\"" + (winget ?? "").Replace("\"", "") + "\" install --id " +
                (packageId ?? "").Replace("\"", "") +
                " --exact" + versionArgument +
                " --source winget --accept-package-agreements --accept-source-agreements" +
                " --disable-interactivity & echo. & pause\"";
        }

        private string LocalApplicationData()
        {
            return Path.GetDirectoryName(paths.LocalDataDirectory.TrimEnd(Path.DirectorySeparatorChar));
        }

        private void AddWinGetToolCandidates(List<string> candidates, string packageId, string executable)
        {
            string root = Path.Combine(LocalApplicationData(), "Microsoft", "WinGet", "Packages");
            if (!Directory.Exists(root)) return;
            try
            {
                foreach (string directory in Directory.GetDirectories(root, packageId + "_*"))
                    candidates.AddRange(Directory.GetFiles(directory, executable, SearchOption.AllDirectories));
            }
            catch { }
        }

        private static void AddBuildToolsCandidates(List<string> candidates, string sdkRoot)
        {
            if (String.IsNullOrWhiteSpace(sdkRoot)) return;
            string buildTools = Path.Combine(sdkRoot, "build-tools");
            if (!Directory.Exists(buildTools)) return;
            try
            {
                foreach (string directory in Directory.GetDirectories(buildTools)
                    .OrderByDescending(value => Path.GetFileName(value), StringComparer.OrdinalIgnoreCase))
                    candidates.Add(Path.Combine(directory, "aapt.exe"));
            }
            catch { }
        }

        private void AddPathCandidates(List<string> candidates, string executable)
        {
            // 启动器拉起宿主后可能仍持有旧环境变量；每次检测同步读取用户/系统持久化 PATH，但不改动当前进程及子进程环境。
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (EnvironmentVariableTarget target in new[] { EnvironmentVariableTarget.Process,
                EnvironmentVariableTarget.User, EnvironmentVariableTarget.Machine })
            {
                string path;
                try { path = pathProvider(target) ?? ""; }
                catch { continue; }
                foreach (string folder in path.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    try
                    {
                        string expanded = Environment.ExpandEnvironmentVariables(folder.Trim().Trim('"'));
                        if (String.IsNullOrWhiteSpace(expanded)) continue;
                        string candidate = Path.Combine(expanded, executable);
                        if (seen.Add(candidate)) candidates.Add(candidate);
                    }
                    catch { }
                }
            }
        }

        private string FindWinget()
        {
            List<string> candidates = new List<string>
            {
                Path.Combine(LocalApplicationData(), "Microsoft", "WindowsApps", "winget.exe")
            };
            AddPathCandidates(candidates, "winget.exe");
            return candidates.FirstOrDefault(File.Exists) ?? "";
        }
    }
}

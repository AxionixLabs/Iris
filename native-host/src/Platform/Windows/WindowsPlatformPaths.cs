using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    /// <summary>
    /// Windows 平台标准目录与路径提供器（配置、缓存、日志、截图与安装根目录）。
    /// </summary>
    internal sealed class WindowsPlatformPaths : IPlatformPaths
    {
        private readonly string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        private readonly string applicationInstallDirectory;

        internal WindowsPlatformPaths()
        {
            applicationInstallDirectory = ResolveApplicationInstallDirectory(
                AppDomain.CurrentDomain.BaseDirectory,
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
        }

        public string UserDataDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DeskFlow"); }
        }

        public string LocalDataDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeskFlow"); }
        }

        public string DeviceToolsDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "DeskFlow", "DeviceTools"); }
        }

        public string DefaultScreenshotDirectory
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "DeskFlow"); }
        }

        public string WebViewDataDirectory { get { return Path.Combine(LocalDataDirectory, "WebView2Native"); } }
        public string PackagedApplicationDirectory { get { return Path.Combine(ApplicationInstallDirectory, "App"); } }
        public string ApplicationInstallDirectory { get { return applicationInstallDirectory; } }
        public string UpdateCacheDirectory { get { return Path.Combine(LocalDataDirectory, "Updates"); } }
        public string StableLauncherPath { get { return Path.Combine(ApplicationInstallDirectory, "DeskFlow.exe"); } }
        public string ExecutablePath { get { return Application.ExecutablePath; } }
        public string DownloadsDirectory { get { return Path.Combine(userProfile, "Downloads"); } }
        public string DesktopDirectory { get { return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory); } }

        /// <summary>识别是否为“安装目录/App/版本号”结构，若是则回溯返回顶层安装目录。</summary>
        internal static string ResolveApplicationInstallDirectory(string baseDirectory, string localApplicationData)
        {
            try
            {
                DirectoryInfo versionDirectory = new DirectoryInfo(Path.GetFullPath(baseDirectory));
                DirectoryInfo appDirectory = versionDirectory.Parent;
                DirectoryInfo installDirectory = appDirectory == null ? null : appDirectory.Parent;
                if (appDirectory != null && installDirectory != null &&
                    String.Equals(appDirectory.Name, "App", StringComparison.OrdinalIgnoreCase) &&
                    File.Exists(Path.Combine(installDirectory.FullName, "DeskFlow.exe")) &&
                    File.Exists(Path.Combine(installDirectory.FullName, "current.json")))
                    return installDirectory.FullName;
            }
            catch { }
            return Path.Combine(localApplicationData, "Programs", "DeskFlow");
        }

        public IEnumerable<string> LauncherRoots
        {
            get
            {
                return new[]
                {
                    DesktopDirectory,
                    Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                    Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu),
                    Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                    DownloadsDirectory
                };
            }
        }
    }
}

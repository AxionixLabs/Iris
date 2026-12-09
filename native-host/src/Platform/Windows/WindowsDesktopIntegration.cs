using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Microsoft.Win32;

namespace DeskFlow.Native
{
    /// <summary>
    /// Windows 桌面集成实现：负责开机自启注册表管理、文件/URI 启动及可执行扩展名判断。
    /// </summary>
    internal sealed class WindowsDesktopIntegration : IDesktopIntegration
    {
        private readonly IPlatformPaths paths;

        internal WindowsDesktopIntegration(IPlatformPaths platformPaths)
        {
            paths = platformPaths;
        }

        public bool IsStartupEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\Run"))
                    return key != null && key.GetValue("DeskFlow") != null;
            }
            catch { return false; }
        }

        public void SetStartupEnabled(bool enabled)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(
                "Software\\Microsoft\\Windows\\CurrentVersion\\Run", true))
            {
                if (key == null) throw new InvalidOperationException("无法打开开机启动注册表项");
                if (enabled)
                {
                    string executable = File.Exists(paths.StableLauncherPath)
                        ? paths.StableLauncherPath
                        : paths.ExecutablePath;
                    key.SetValue("DeskFlow", "\"" + executable + "\"");
                }
                else key.DeleteValue("DeskFlow", false);
            }
        }

        public void OpenTarget(string target)
        {
            Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
        }

        public void OpenCustomUri(string uri)
        {
            Process.Start(new ProcessStartInfo("cmd.exe", "/d /s /c start \"\" \"" + uri + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            });
        }

        public bool IsLaunchableFile(string path)
        {
            string extension = Path.GetExtension(path).ToLowerInvariant();
            return new[] { ".lnk", ".url", ".exe", ".bat", ".cmd", ".ps1" }.Contains(extension);
        }
    }
}

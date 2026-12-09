using System;
using System.IO;
using System.Security;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace DeskFlow.Native
{
    /// <summary>
    /// 通过 Windows 注册表卸载项（32/64 位 HKLM 与 HKCU）定位已安装桌面软件的安装目录。
    /// </summary>
    internal sealed class WindowsInstalledAppLocator : IInstalledAppLocator
    {
        private const string UninstallRoot = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\";

        internal static string ResolveDirectoryFromValues(string installLocation, string displayIcon,
            string uninstallString)
        {
            string directory = ExistingDirectory(installLocation);
            if (directory.Length > 0) return directory;

            foreach (string value in new[] { displayIcon, uninstallString })
            {
                string executable = ExecutablePath(value);
                if (executable.Length == 0 || !File.Exists(executable)) continue;
                directory = Path.GetDirectoryName(executable);
                if (Directory.Exists(directory)) return directory;
            }
            return "";
        }

        public InstalledAppLocation Locate(string uninstallKeyName, string expectedDisplayName)
        {
            bool matched = false;
            bool accessDenied = false;
            var locations = new[]
            {
                Tuple.Create(RegistryHive.LocalMachine, RegistryView.Registry32),
                Tuple.Create(RegistryHive.LocalMachine, RegistryView.Registry64),
                Tuple.Create(RegistryHive.CurrentUser, RegistryView.Registry32),
                Tuple.Create(RegistryHive.CurrentUser, RegistryView.Registry64)
            };
            foreach (var location in locations)
            {
                try
                {
                    using (RegistryKey root = RegistryKey.OpenBaseKey(location.Item1, location.Item2))
                    using (RegistryKey key = root.OpenSubKey(UninstallRoot + uninstallKeyName))
                    {
                        if (key == null || !String.Equals(Convert.ToString(key.GetValue("DisplayName")),
                            expectedDisplayName, StringComparison.OrdinalIgnoreCase)) continue;
                        matched = true;
                        string directory = ResolveDirectoryFromValues(
                            Convert.ToString(key.GetValue("InstallLocation")),
                            Convert.ToString(key.GetValue("DisplayIcon")),
                            Convert.ToString(key.GetValue("UninstallString")));
                        if (directory.Length > 0)
                            return new InstalledAppLocation("found", directory, "已找到安装目录");
                    }
                }
                catch (SecurityException) { accessDenied = true; }
                catch (UnauthorizedAccessException) { accessDenied = true; }
                catch (IOException) { }
            }
            if (!matched)
            {
                foreach (var location in locations)
                {
                    try
                    {
                        using (RegistryKey root = RegistryKey.OpenBaseKey(location.Item1, location.Item2))
                        using (RegistryKey uninstall = root.OpenSubKey(UninstallRoot))
                        {
                            if (uninstall == null) continue;
                            foreach (string keyName in uninstall.GetSubKeyNames())
                            using (RegistryKey key = uninstall.OpenSubKey(keyName))
                            {
                                if (key == null || !String.Equals(Convert.ToString(key.GetValue("DisplayName")),
                                    expectedDisplayName, StringComparison.OrdinalIgnoreCase)) continue;
                                matched = true;
                                string directory = ResolveDirectoryFromValues(
                                    Convert.ToString(key.GetValue("InstallLocation")),
                                    Convert.ToString(key.GetValue("DisplayIcon")),
                                    Convert.ToString(key.GetValue("UninstallString")));
                                if (directory.Length > 0)
                                    return new InstalledAppLocation("found", directory, "已找到安装目录");
                            }
                        }
                    }
                    catch (SecurityException) { accessDenied = true; }
                    catch (UnauthorizedAccessException) { accessDenied = true; }
                    catch (IOException) { }
                }
            }
            if (matched) return new InstalledAppLocation("unavailable", "", "注册表安装路径无效或目录不存在");
            return accessDenied
                ? new InstalledAppLocation("unavailable", "", "无法读取应用安装信息")
                : new InstalledAppLocation("not_installed", "", "未找到应用安装信息");
        }

        private static string ExistingDirectory(string value)
        {
            if (String.IsNullOrWhiteSpace(value)) return "";
            try
            {
                string candidate = Environment.ExpandEnvironmentVariables(value.Trim().Trim('"'));
                if (!Path.IsPathRooted(candidate)) return "";
                string fullPath = Path.GetFullPath(candidate);
                return Directory.Exists(fullPath) ? fullPath : "";
            }
            catch (ArgumentException) { return ""; }
            catch (NotSupportedException) { return ""; }
            catch (PathTooLongException) { return ""; }
        }

        private static string ExecutablePath(string value)
        {
            if (String.IsNullOrWhiteSpace(value)) return "";
            Match match = Regex.Match(value, @"^\s*(?:""(?<path>[^""]+\.exe)""|(?<path>.*?\.exe)(?=,|\s|$))",
                RegexOptions.IgnoreCase);
            if (!match.Success) return "";
            try
            {
                string candidate = Environment.ExpandEnvironmentVariables(match.Groups["path"].Value);
                return Path.IsPathRooted(candidate) ? Path.GetFullPath(candidate) : "";
            }
            catch (ArgumentException) { return ""; }
            catch (NotSupportedException) { return ""; }
            catch (PathTooLongException) { return ""; }
        }
    }
}

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace DeskFlow.Native
{
    internal sealed class PcEnvironmentService
    {
        private const string NccId = "neewer-control-center";
        private const string NccName = "NEEWER Control Center";
        private const string TeleprompterId = "neewer-teleprompter";
        private const string TeleprompterName = "NEEWER Teleprompter";
        private readonly IInstalledAppLocator locator;

        internal PcEnvironmentService(IInstalledAppLocator appLocator)
        {
            if (appLocator == null) throw new ArgumentNullException("appLocator");
            locator = appLocator;
        }

        internal Dictionary<string, object> GetAppDetails(string appId)
        {
            string appName;
            string uninstallKey;
            if (String.Equals(appId, NccId, StringComparison.Ordinal))
            {
                appName = NccName;
                uninstallKey = "Neewer";
            }
            else if (String.Equals(appId, TeleprompterId, StringComparison.Ordinal))
            {
                appName = TeleprompterName;
                uninstallKey = "NeewerTeleprompter";
            }
            else return Details(false, "unavailable", "", "", "不支持的软件", appId, "");

            InstalledAppLocation installed = locator.Locate(uninstallKey, appName);
            if (installed.State != "found")
                return Details(false, installed.State, "", installed.Directory, installed.Message, appId, appName);

            string executablePath = FindInstalledExecutable(installed.Directory, appName);
            int processId = 0;
            string processState = "not_running";
            if (executablePath.Length > 0)
            {
                Process process = FindRunningProcess(executablePath);
                if (process != null)
                {
                    processId = process.Id;
                    processState = "running";
                    process.Dispose();
                }
            }

            Dictionary<string, object> result = Details(true, "found", appName, installed.Directory,
                processState == "running" ? "应用已安装并正在运行" : "应用已安装，当前未运行", appId, appName);
            result["executable_path"] = executablePath;
            result["process_id"] = processId;
            result["process_state"] = processState;
            AddWindowsVersion(result);
            result["architecture"] = Environment.Is64BitOperatingSystem ? "x64" : "x86";

            if (executablePath.Length > 0)
            {
                try
                {
                    FileVersionInfo version = FileVersionInfo.GetVersionInfo(executablePath);
                    result["display_version"] = FirstValue(version.ProductVersion, version.FileVersion);
                    result["file_version"] = version.FileVersion ?? "";
                    result["product_version"] = version.ProductVersion ?? "";
                    result["product_name"] = version.ProductName ?? "";
                }
                catch (FileNotFoundException) { }
                catch (UnauthorizedAccessException) { }
                catch (IOException) { }
            }
            return result;
        }

        private static Dictionary<string, object> Details(bool ok, string state, string name,
            string installDirectory, string message, string appId, string productName)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "state", state }, { "app_id", appId ?? "" }, { "name", name },
                { "install_dir", installDirectory ?? "" }, { "executable_path", "" },
                { "process_id", 0 }, { "process_state", "unknown" }, { "product_name", productName ?? "" },
                { "display_version", "" }, { "file_version", "" }, { "product_version", "" },
                { "windows_version", "" }, { "windows_build", "" }, { "architecture", "" },
                { "message", message ?? "" }
            };
        }

        private static string FindInstalledExecutable(string installDirectory, string appName)
        {
            string directory = NormalizeDirectory(installDirectory);
            if (directory.Length == 0) return "";
            try
            {
                string expected = Path.Combine(directory, appName + ".exe");
                if (File.Exists(expected) && (File.GetAttributes(expected) & FileAttributes.ReparsePoint) == 0)
                    return Path.GetFullPath(expected);
                foreach (string path in Directory.EnumerateFiles(directory, "*.exe", SearchOption.TopDirectoryOnly))
                {
                    try
                    {
                        FileVersionInfo version = FileVersionInfo.GetVersionInfo(path);
                        if (String.Equals(version.ProductName, appName, StringComparison.OrdinalIgnoreCase) &&
                            (File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0)
                            return Path.GetFullPath(path);
                    }
                    catch (FileNotFoundException) { }
                    catch (UnauthorizedAccessException) { }
                    catch (IOException) { }
                }
            }
            catch (DirectoryNotFoundException) { }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
            return "";
        }

        private static Process FindRunningProcess(string executablePath)
        {
            try
            {
                foreach (Process process in Process.GetProcesses())
                {
                    try
                    {
                        string path = process.MainModule == null ? "" : process.MainModule.FileName;
                        if (String.Equals(Path.GetFullPath(path), Path.GetFullPath(executablePath),
                            StringComparison.OrdinalIgnoreCase)) return process;
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                    process.Dispose();
                }
            }
            catch (NotSupportedException) { }
            return null;
        }

        private static string NormalizeDirectory(string directory)
        {
            try { return String.IsNullOrWhiteSpace(directory) ? "" : Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar); }
            catch (ArgumentException) { return ""; }
            catch (NotSupportedException) { return ""; }
        }

        private static string FirstValue(string first, string second)
        {
            return !String.IsNullOrWhiteSpace(first) ? first : (second ?? "");
        }

        private static void AddWindowsVersion(Dictionary<string, object> result)
        {
            string version = Environment.OSVersion.VersionString;
            string build = Environment.OSVersion.Version.Build.ToString();
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(
                    @"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
                {
                    if (key != null)
                    {
                        string product = Convert.ToString(key.GetValue("ProductName"));
                        string display = Convert.ToString(key.GetValue("DisplayVersion"));
                        string currentBuild = Convert.ToString(key.GetValue("CurrentBuildNumber"));
                        if (String.IsNullOrWhiteSpace(currentBuild))
                            currentBuild = Convert.ToString(key.GetValue("CurrentBuild"));
                        int buildNumber;
                        if (Int32.TryParse(currentBuild, out buildNumber) && buildNumber >= 22000 &&
                            product.StartsWith("Windows 10 ", StringComparison.OrdinalIgnoreCase))
                            product = "Windows 11 " + product.Substring("Windows 10 ".Length);
                        version = product;
                        if (!String.IsNullOrWhiteSpace(display)) version += " " + display;
                        if (!String.IsNullOrWhiteSpace(currentBuild)) build = currentBuild;
                    }
                }
            }
            catch (System.Security.SecurityException) { }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
            result["windows_version"] = String.IsNullOrWhiteSpace(version) ? "未知" : version;
            result["windows_build"] = String.IsNullOrWhiteSpace(build) ? "未知" : build;
        }
    }
}

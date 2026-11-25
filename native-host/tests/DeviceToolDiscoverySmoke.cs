using System;
using System.Collections.Generic;
using System.IO;
using DeskFlow.Native;

internal static class DeviceToolDiscoverySmoke
{
    private static int Main()
    {
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.ToolDiscovery." + Guid.NewGuid().ToString("N"));
        string originalConfigured = Environment.GetEnvironmentVariable("SCRCPY_PATH");
        Directory.CreateDirectory(root);
        try
        {
            Environment.SetEnvironmentVariable("SCRCPY_PATH", null);
            string userTools = Path.Combine(root, "User Tools");
            string machineTools = Path.Combine(root, "Machine Tools");
            string processTools = Path.Combine(root, "Process Tools");
            foreach (string directory in new[] { userTools, machineTools, processTools })
                Directory.CreateDirectory(directory);

            Dictionary<EnvironmentVariableTarget, string> environment = new Dictionary<EnvironmentVariableTarget, string>
            {
                { EnvironmentVariableTarget.Process, Path.Combine(root, "removed-old-version") },
                { EnvironmentVariableTarget.User, "" },
                { EnvironmentVariableTarget.Machine, "" }
            };
            WindowsDeviceToolProvider provider = new WindowsDeviceToolProvider(new TestPaths(root), target => environment[target]);
            Require(provider.FindScrcpy() == "", "Missing scrcpy must remain unavailable");

            // Simulate upgrading scrcpy while the application and its launcher
            // retain the old PATH. No registry or real tool files are modified.
            File.WriteAllText(Path.Combine(machineTools, "scrcpy.exe"), "fixture");
            File.WriteAllText(Path.Combine(machineTools, "scrcpy-server"), "fixture");
            environment[EnvironmentVariableTarget.Machine] = machineTools;
            Require(provider.FindScrcpy() == Path.Combine(machineTools, "scrcpy.exe"),
                "Live system PATH did not repair a stale inherited PATH");

            File.WriteAllText(Path.Combine(userTools, "scrcpy.exe"), "fixture");
            environment[EnvironmentVariableTarget.User] = " \"" + userTools + "\" ;" + machineTools;
            Require(provider.FindScrcpy() == Path.Combine(machineTools, "scrcpy.exe"),
                "A scrcpy executable without its server masked a complete installation");
            File.WriteAllText(Path.Combine(userTools, "scrcpy-server"), "fixture");
            Require(provider.FindScrcpy() == Path.Combine(userTools, "scrcpy.exe"),
                "Quoted user PATH with spaces was not detected during refresh");

            File.WriteAllText(Path.Combine(processTools, "scrcpy.exe"), "fixture");
            File.WriteAllText(Path.Combine(processTools, "scrcpy-server"), "fixture");
            environment[EnvironmentVariableTarget.Process] = processTools;
            Require(provider.FindScrcpy() == Path.Combine(processTools, "scrcpy.exe"),
                "An explicitly inherited tool path lost priority");

            File.WriteAllText(Path.Combine(machineTools, "adb.exe"), "fixture");
            File.WriteAllText(Path.Combine(userTools, "ffmpeg.exe"), "fixture");
            Require(provider.FindAdb() == Path.Combine(machineTools, "adb.exe"), "ADB did not use live system PATH");
            Require(provider.FindFfmpeg() == Path.Combine(userTools, "ffmpeg.exe"), "FFmpeg did not use live user PATH");
            environment[EnvironmentVariableTarget.Process] = Path.Combine(root, "removed-old-version");
            environment[EnvironmentVariableTarget.Machine] = "";
            WindowsDeviceToolProvider inaccessibleUser = new WindowsDeviceToolProvider(new TestPaths(root), target =>
            {
                if (target == EnvironmentVariableTarget.User) throw new UnauthorizedAccessException();
                return target == EnvironmentVariableTarget.Machine ? machineTools : environment[target];
            });
            Require(inaccessibleUser.FindScrcpy() == Path.Combine(machineTools, "scrcpy.exe"),
                "An unreadable environment scope prevented other paths from being checked");
            Console.WriteLine("PASS: stale process PATH, live system/user PATH refresh, quoted paths, incomplete scrcpy rejected, process priority, ADB/FFmpeg discovery, unavailable environment scope");
            return 0;
        }
        catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
        finally
        {
            Environment.SetEnvironmentVariable("SCRCPY_PATH", originalConfigured);
            Directory.Delete(root, true);
        }
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }

    private sealed class TestPaths : IPlatformPaths
    {
        private readonly string root;
        internal TestPaths(string root) { this.root = root; }
        public string UserDataDirectory { get { return root; } }
        public string LocalDataDirectory { get { return Path.Combine(root, "Local", "DeskFlow"); } }
        public string DeviceToolsDirectory { get { return root; } }
        public string DefaultScreenshotDirectory { get { return root; } }
        public string WebViewDataDirectory { get { return root; } }
        public string PackagedApplicationDirectory { get { return root; } }
        public string ApplicationInstallDirectory { get { return root; } }
        public string UpdateCacheDirectory { get { return root; } }
        public string StableLauncherPath { get { return ""; } }
        public string ExecutablePath { get { return ""; } }
        public IEnumerable<string> LauncherRoots { get { return new string[0]; } }
        public string DownloadsDirectory { get { return root; } }
        public string DesktopDirectory { get { return root; } }
    }
}

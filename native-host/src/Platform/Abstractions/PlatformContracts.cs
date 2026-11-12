using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace DeskFlow.Native
{
    internal interface IPlatformServices
    {
        IPlatformPaths Paths { get; }
        IDesktopIntegration Desktop { get; }
        IGlobalHotkeyService Hotkeys { get; }
        IDeviceToolProvider DeviceTools { get; }
        IProcessSupervisor CreateProcessSupervisor();
        IDesktopNotificationService CreateNotificationService();
    }

    internal interface IDesktopNotificationService : IDisposable
    {
        bool Show(string key, string title, string message, Action activated);
    }

    internal interface IPlatformPaths
    {
        string UserDataDirectory { get; }
        string LocalDataDirectory { get; }
        string DeviceToolsDirectory { get; }
        string DefaultScreenshotDirectory { get; }
        string WebViewDataDirectory { get; }
        string PackagedApplicationDirectory { get; }
        string ApplicationInstallDirectory { get; }
        string UpdateCacheDirectory { get; }
        string StableLauncherPath { get; }
        string ExecutablePath { get; }
        IEnumerable<string> LauncherRoots { get; }
        string DownloadsDirectory { get; }
        string DesktopDirectory { get; }
    }

    internal interface IDesktopIntegration
    {
        bool IsStartupEnabled();
        void SetStartupEnabled(bool enabled);
        void OpenTarget(string target);
        void OpenCustomUri(string uri);
        bool IsLaunchableFile(string path);
    }

    internal interface IGlobalHotkeyService
    {
        bool Register(IntPtr windowHandle, int id, string expression);
        void Unregister(IntPtr windowHandle, int id);
    }

    internal interface IDeviceToolProvider
    {
        string FindAdb();
        string FindAapt();
        string FindScrcpy();
        string FindFfmpeg();
        bool InstallerAvailable { get; }
        string InstallerUnavailableMessage { get; }
        string PackageName(string tool);
        Process LaunchInstaller(string tool, string workingDirectory);
    }

    internal interface IProcessSupervisor : IDisposable
    {
        bool Track(Process process);
    }
}

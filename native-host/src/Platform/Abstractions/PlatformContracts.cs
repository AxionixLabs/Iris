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

    internal sealed class DesktopNotificationAction
    {
        internal readonly string Content;
        internal readonly string Argument;

        internal DesktopNotificationAction(string content, string argument)
        {
            Content = content ?? "";
            Argument = argument ?? "";
        }
    }

    internal interface IDesktopNotificationService : IDisposable
    {
        bool Show(string key, string title, string message, Action activated);
        bool ShowActions(string key, string title, string message,
            IEnumerable<DesktopNotificationAction> actions, Action<string> activated);
        void Hide(string key);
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

    internal sealed class InstalledAppLocation
    {
        internal readonly string State;
        internal readonly string Directory;
        internal readonly string Message;

        internal InstalledAppLocation(string state, string directory, string message)
        {
            State = state;
            Directory = directory;
            Message = message;
        }
    }

    internal interface IInstalledAppLocator
    {
        InstalledAppLocation Locate(string uninstallKeyName, string expectedDisplayName);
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

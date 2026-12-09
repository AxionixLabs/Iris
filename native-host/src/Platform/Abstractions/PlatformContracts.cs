using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace DeskFlow.Native
{
    /// <summary>
    /// 原生宿主平台能力抽象根契约，聚合路径、桌面集成、热键、设备工具、进程托管与系统通知服务。
    /// </summary>
    internal interface IPlatformServices
    {
        IPlatformPaths Paths { get; }
        IDesktopIntegration Desktop { get; }
        IGlobalHotkeyService Hotkeys { get; }
        IDeviceToolProvider DeviceTools { get; }
        IProcessSupervisor CreateProcessSupervisor();
        IDesktopNotificationService CreateNotificationService();
    }

    /// <summary>
    /// 桌面通知交互按钮定义。
    /// </summary>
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

    /// <summary>
    /// 操作系统桌面通知（Toast）服务契约。
    /// </summary>
    internal interface IDesktopNotificationService : IDisposable
    {
        /// <summary>
        /// 显示带默认点击回调的通知；相同 key 已存在时避免重复弹出。
        /// </summary>
        bool Show(string key, string title, string message, Action activated);

        /// <summary>
        /// 显示包含自定义操作按钮的通知，点击按钮时回传对应的参数字符串。
        /// </summary>
        bool ShowActions(string key, string title, string message,
            IEnumerable<DesktopNotificationAction> actions, Action<string> activated);

        /// <summary>
        /// 隐藏并从系统通知中心移除指定 key 的通知。
        /// </summary>
        void Hide(string key);
    }

    /// <summary>
    /// 平台标准目录与可执行文件路径契约。
    /// </summary>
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

    /// <summary>
    /// 桌面环境集成契约：开机自启管理、目标打开及启动文件校验。
    /// </summary>
    internal interface IDesktopIntegration
    {
        /// <summary>
        /// 查询当前是否已启用开机自启动。
        /// </summary>
        bool IsStartupEnabled();

        /// <summary>
        /// 设置开机自启动开关状态。
        /// </summary>
        void SetStartupEnabled(bool enabled);

        /// <summary>
        /// 使用系统默认方式打开文件、目录或 URL。
        /// </summary>
        void OpenTarget(string target);

        /// <summary>
        /// 通过桌面壳层拉起自定义协议 URI。
        /// </summary>
        void OpenCustomUri(string uri);

        /// <summary>
        /// 判断指定路径是否属于可直接启动的快捷方式或可执行文件。
        /// </summary>
        bool IsLaunchableFile(string path);
    }

    /// <summary>
    /// 已安装桌面应用的定位结果（状态码、安装目录及提示信息）。
    /// </summary>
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

    /// <summary>
    /// 已安装桌面应用定位契约，用于从系统注册信息探测指定软件目录。
    /// </summary>
    internal interface IInstalledAppLocator
    {
        /// <summary>
        /// 根据卸载键名与预期显示名称定位应用安装目录。
        /// </summary>
        InstalledAppLocation Locate(string uninstallKeyName, string expectedDisplayName);
    }

    /// <summary>
    /// 全局快捷键注册与注销契约。
    /// </summary>
    internal interface IGlobalHotkeyService
    {
        /// <summary>
        /// 将快捷键表达式绑定到指定窗口句柄与热键 ID。
        /// </summary>
        bool Register(IntPtr windowHandle, int id, string expression);

        /// <summary>
        /// 注销指定窗口句柄下绑定的热键 ID。
        /// </summary>
        void Unregister(IntPtr windowHandle, int id);
    }

    /// <summary>
    /// 移动设备调试与录屏依赖工具（adb/aapt/scrcpy/ffmpeg）的探测与安装契约。
    /// </summary>
    internal interface IDeviceToolProvider
    {
        /// <summary>
        /// 查找可用的 adb 可执行文件路径。
        /// </summary>
        string FindAdb();

        /// <summary>
        /// 查找可用的 aapt 可执行文件路径。
        /// </summary>
        string FindAapt();

        /// <summary>
        /// 查找可用的 scrcpy 可执行文件路径。
        /// </summary>
        string FindScrcpy();

        /// <summary>
        /// 查找可用的 ffmpeg 可执行文件路径。
        /// </summary>
        string FindFfmpeg();

        /// <summary>
        /// 当前平台是否具备自动安装工具的包管理器能力。
        /// </summary>
        bool InstallerAvailable { get; }

        /// <summary>
        /// 安装器不可用时的中文提示信息。
        /// </summary>
        string InstallerUnavailableMessage { get; }

        /// <summary>
        /// 获取指定工具对应的包管理器包标识。
        /// </summary>
        string PackageName(string tool);

        /// <summary>
        /// 启动外部终端执行指定工具的安装流程。
        /// </summary>
        Process LaunchInstaller(string tool, string workingDirectory);
    }

    /// <summary>
    /// 子进程生命周期监管契约：确保宿主异常退出或释放时自动清理受管子进程。
    /// </summary>
    internal interface IProcessSupervisor : IDisposable
    {
        /// <summary>
        /// 将已启动的子进程纳入当前监管容器。
        /// </summary>
        bool Track(Process process);
    }
}

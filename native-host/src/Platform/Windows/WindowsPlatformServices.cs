namespace DeskFlow.Native
{
    /// <summary>
    /// Windows 平台服务聚合实现，装配各平台具体适配器实例。
    /// </summary>
    internal sealed class WindowsPlatformServices : IPlatformServices
    {
        private readonly IPlatformPaths paths;
        private readonly IDesktopIntegration desktop;
        private readonly IGlobalHotkeyService hotkeys;
        private readonly IDeviceToolProvider deviceTools;

        internal WindowsPlatformServices()
        {
            paths = new WindowsPlatformPaths();
            desktop = new WindowsDesktopIntegration(paths);
            hotkeys = new WindowsGlobalHotkeyService();
            deviceTools = new WindowsDeviceToolProvider(paths);
        }

        public IPlatformPaths Paths { get { return paths; } }
        public IDesktopIntegration Desktop { get { return desktop; } }
        public IGlobalHotkeyService Hotkeys { get { return hotkeys; } }
        public IDeviceToolProvider DeviceTools { get { return deviceTools; } }
        public IProcessSupervisor CreateProcessSupervisor() { return new WindowsProcessSupervisor(); }
        public IDesktopNotificationService CreateNotificationService()
        {
            return new WindowsDesktopNotificationService(paths.ExecutablePath);
        }
    }
}

// Compile with the native host sources and /main:MainWindowVisibilitySmoke.
// Exercises real WinForms state without devices or user data. Pass --webview
// [standard|separate|cold-hotkey] from bin/ to include the actual React startup.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.WinForms;

internal static class MainWindowVisibilitySmoke
{
    [STAThread]
    private static int Main(string[] args)
    {
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs resolveArgs)
        {
            string path = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,
                "..", "bin", new AssemblyName(resolveArgs.Name).Name + ".dll"));
            return File.Exists(path) ? Assembly.LoadFrom(path) : null;
        };
        try { return args.Length > 0 && args[0] == "--webview" ? RunWebView(args) : Run(); }
        catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
    }

    private static int Run()
    {
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.WindowVisibility." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        NativeLog.Configure(root);
        Application.EnableVisualStyles();
        try
        {
            CheckStartup(root, "separate", true, true, "");
            CheckStartup(root, "standard", false, true, "");
            CheckStartup(root, "hidden-separate", true, false, "");
            CheckStartup(root, "hidden-standard", false, false, "");
            CheckStartup(root, "cold-hotkey", true, true, "hotkey");
            CheckStartup(root, "cold-second-instance", true, false, "second-instance");
            using (MainForm form = new MainForm(false, false, false, new IsolatedPlatform(root)))
            {
                // The state tests need window handles but no browser process or page.
                DisableBrowserStartup(form);
                SeparateModeFloatingForm overlay = (SeparateModeFloatingForm)Field("separateModeFloatingWindow").GetValue(form);
                overlay.Opacity = 0;
                Set(form, "separateScreenMode", true);
                try
                {
                    Set(form, "ready", true);
                    form.ShowInTaskbar = true;
                    form.Show();
                    int windowStyle = NativeMethods.GetWindowLong(form.Handle, -16);
                    Require((windowStyle & 0x000A0000) == 0x000A0000,
                        "Borderless main window lacks taskbar minimize/system-menu styles");
                    Invoke(form, "SetupTray");
                    form.MinimizeDeskFlow();
                    Require(form.Visible && form.ShowInTaskbar && NativeMethods.IsIconic(form.Handle) &&
                        form.WindowState == FormWindowState.Minimized && !overlay.Visible,
                        "Separate-mode minimize removed the main taskbar window or revived the legacy overlay");

                    SendSystemCommand(form, 0xF120);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal && !NativeMethods.IsIconic(form.Handle),
                        "Taskbar restore failed in separate mode");
                    SendSystemCommand(form, 0xF020);
                    Require(form.Visible && form.WindowState == FormWindowState.Minimized && NativeMethods.IsIconic(form.Handle),
                        "Taskbar minimize hid the main window instead of minimizing it");

                    ClickTray(form, MouseButtons.Right);
                    Require(!overlay.Visible, "Right-clicking the tray revived the legacy overlay");
                    ClickTray(form, MouseButtons.Left);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal && !overlay.Visible,
                        "Tray click did not restore the main window for native notifications");

                    SendSystemCommand(form, 0xF120);
                    System.Drawing.Rectangle detailsBounds = form.Bounds;
                    ClickTray(form, MouseButtons.Left);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal && !overlay.Visible &&
                        form.Bounds == detailsBounds,
                        "Opening the details window changed the existing main window");
                    ClickTray(form, MouseButtons.Left);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal && !overlay.Visible &&
                        form.Bounds == detailsBounds,
                        "Repeated tray click changed the open details window");

                    form.HideDeskFlow();
                    ClickTray(form, MouseButtons.Left);
                    Require(form.Visible && !overlay.Visible,
                        "Tray click did not restore a hidden main window in separate mode");
                    ((NotifyIcon)Field("trayIcon").GetValue(form)).ContextMenuStrip.Items[0].PerformClick();
                    Require(form.Visible && form.WindowState == FormWindowState.Normal,
                        "Open DeskFlow tray menu item did not open the main page");

                    Set(form, "screenshotActive", true);
                    ClickTray(form, MouseButtons.Left);
                    SendSystemCommand(form, 0xF020);
                    Require(!overlay.Visible && form.Visible && form.WindowState == FormWindowState.Normal,
                        "Tray click or minimize interrupted an active screenshot");
                    Set(form, "screenshotActive", false);
                    form.Close();
                    Require(!form.Visible && !form.IsDisposed && form.WindowState == FormWindowState.Normal,
                        "Native close no longer hides the main window");

                    Set(form, "separateScreenMode", false);
                    overlay.DisableMode();
                    form.ShowMainWindow();
                    SendSystemCommand(form, 0xF020);
                    Require(form.Visible && form.WindowState == FormWindowState.Minimized,
                        "Standard mode no longer minimizes to the taskbar");
                    SendSystemCommand(form, 0xF120);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal && !overlay.Visible,
                        "Taskbar restore opened the overlay in standard mode");
                    ClickTray(form, MouseButtons.Left);
                    Require(form.Visible && form.WindowState == FormWindowState.Normal,
                        "Tray click unexpectedly minimized the application in standard mode");
                    Console.WriteLine("PASS=taskbar minimizes/restores main page; tray restores the main page; legacy floating overlay stays hidden; screenshot protected");
                    return 0;
                }
                finally { form.QuitApplication(); }
            }
        }
        finally { try { Directory.Delete(root, true); } catch { } }
    }

    private static void CheckStartup(string root, string name, bool separated, bool show, string activation)
    {
        string directory = Path.Combine(root, name);
        Directory.CreateDirectory(Path.Combine(directory, "user"));
        File.WriteAllText(Path.Combine(directory, "user", "config.json"),
            "{\"separate_screen_mode\":" + (separated ? "true" : "false") + "}");
        using (MainForm form = new MainForm(show, false, false, new IsolatedPlatform(directory)))
        {
            DisableBrowserStartup(form);
            SeparateModeFloatingForm overlay = (SeparateModeFloatingForm)Field("separateModeFloatingWindow").GetValue(form);
            overlay.Opacity = 0;
            int mainReveals = 0;
            form.VisibleChanged += delegate { if (form.Visible) mainReveals++; };
            try
            {
                if (activation == "hotkey") form.ShowMainWindow();
                if (activation == "second-instance") form.RequestMainWindowActivation();
                Require(!form.Visible, name + ": activation showed an unready main window");
                Set(form, "ready", true);
                Invoke(form, "RestoreStartupWindow");
                bool expectedMain = activation.Length > 0 || (show && !separated);
                Require(form.Visible == expectedMain, name + ": wrong startup surface");
                Require(mainReveals == (expectedMain ? 1 : 0), name + ": main window flashed during startup");
                Require(!overlay.Visible, name + ": legacy floating window must stay hidden");
                Require((bool)Field("separateScreenMode").GetValue(form) == separated,
                    name + ": native layout did not restore the saved mode");
                Require(form.WindowState == FormWindowState.Normal, name + ": startup minimized the main window");
                Require(!(bool)Field("externalActivationRequested").GetValue(form) &&
                    !(bool)Field("startupActivationRequested").GetValue(form), name + ": activation was not consumed");

                // React synchronizes the same config later. It must not hide an
                // explicit activation or briefly reveal the hidden main window.
                Dictionary<string, object> sync = form.SetSeparateScreenMode(separated);
                Require(Convert.ToInt32(sync["duration"]) == 0 && form.Visible == expectedMain &&
                    mainReveals == (expectedMain ? 1 : 0), name + ": late config synchronization changed visibility");
                Console.WriteLine("PASS startup=" + name + " main_reveals=" + mainReveals +
                    " floating_visible=" + overlay.Visible);
            }
            finally { form.QuitApplication(); }
        }
    }

    private static void DisableBrowserStartup(MainForm form)
    {
        FieldInfo shownKey = typeof(Form).GetField("EVENT_SHOWN", BindingFlags.Static | BindingFlags.NonPublic);
        if (shownKey == null) throw new MissingFieldException("Form.EVENT_SHOWN");
        EventHandlerList events = (EventHandlerList)typeof(Component).GetProperty("Events",
            BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form, null);
        object key = shownKey.GetValue(null);
        events.RemoveHandler(key, events[key]);
    }

    private static int RunWebView(string[] args)
    {
        string name = args.Length > 1 ? args[1] : "separate";
        bool separated = name != "standard";
        bool earlyActivation = name == "cold-hotkey";
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.StartupWebView." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(root, "user"));
        File.WriteAllText(Path.Combine(root, "user", "config.json"),
            "{\"separate_screen_mode\":" + (separated ? "true" : "false") + "}");
        NativeLog.Configure(root);
        Application.EnableVisualStyles();
        int result = 1;
        using (MainForm form = new MainForm(true, false, false, new IsolatedPlatform(root)))
        using (Timer timer = new Timer { Interval = 40 })
        {
            SeparateModeFloatingForm overlay = (SeparateModeFloatingForm)Field("separateModeFloatingWindow").GetValue(form);
            overlay.Opacity = 0;
            int mainReveals = 0;
            int overlayReveals = 0;
            form.VisibleChanged += delegate
            {
                if (form.Visible && (bool)Field("ready").GetValue(form)) mainReveals++;
            };
            overlay.VisibleChanged += delegate { if (overlay.Visible) overlayReveals++; };
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            DateTime settled = DateTime.MaxValue;
            form.Shown += delegate
            {
                if (earlyActivation) form.ShowMainWindow();
                timer.Start();
            };
            timer.Tick += async delegate
            {
                try
                {
                    if (DateTime.UtcNow > deadline) throw new TimeoutException("WebView startup timed out: " + name);
                    if (!(bool)Field("ready").GetValue(form)) return;
                    if (settled == DateTime.MaxValue) settled = DateTime.UtcNow.AddSeconds(2);
                    if (DateTime.UtcNow < settled) return;
                    timer.Stop();
                    bool expectedMain = !separated || earlyActivation;
                    Require(form.Visible == expectedMain && mainReveals == (expectedMain ? 1 : 0),
                        name + ": navigation or React config flashed/re-hid the main window (reveals=" + mainReveals + ")");
                    Require(overlayReveals == 0, name + ": React briefly enabled the legacy floating window");
                    Require((bool)Field("separateScreenMode").GetValue(form) == separated,
                        name + ": wrong mode after React synchronization");
                    WebView2 browser = (WebView2)Field("browser").GetValue(form);
                    string mounted = await browser.CoreWebView2.ExecuteScriptAsync(
                        "!!document.querySelector('.sidebar-primary-nav')&&!!document.querySelector('.app-shell.separate-screen-mode')===" +
                        (separated ? "true" : "false"));
                    Require(mounted == "true", name + ": React did not mount the matching layout");
                    if (!expectedMain)
                    {
                        form.RequestMainWindowActivation();
                        await Task.Delay(150);
                        Require(form.Visible && form.Opacity > 0, name + ": main activation failed after separate startup");
                    }
                    System.Drawing.Rectangle restoredBounds = form.Bounds;
                    form.MinimizeDeskFlow();
                    await Task.Delay(80);
                    Require(form.Visible && form.ShowInTaskbar && NativeMethods.IsIconic(form.Handle),
                        name + ": WebView main window disappeared from the taskbar on minimize");
                    SendSystemCommand(form, 0xF120);
                    await Task.Delay(150);
                    Require(form.Visible && !NativeMethods.IsIconic(form.Handle) && form.Bounds == restoredBounds,
                        name + ": WebView main window did not restore its previous bounds");
                    if (separated)
                    {
                        form.HideDeskFlow();
                        ClickTray(form, MouseButtons.Left);
                        Require(form.Visible && !overlay.Visible && form.Bounds == restoredBounds,
                            name + ": tray did not restore the main window for native notifications");
                    }
                    Console.WriteLine("PASS real-webview=" + name + " startup_main_reveals=" +
                        (expectedMain ? 1 : 0) + " activation_ok=True taskbar_minimize_restore=True tray_show_only=True");
                    result = 0;
                    form.QuitApplication();
                }
                catch (Exception exception)
                {
                    timer.Stop();
                    Console.Error.WriteLine(exception);
                    form.QuitApplication();
                }
            };
            Application.Run(form);
        }
        try { Directory.Delete(root, true); } catch { }
        return result;
    }

    private static FieldInfo Field(string name) { return typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic); }
    private static void SendSystemCommand(MainForm form, int command)
    {
        NativeMethods.SendMessage(form.Handle, 0x0112, new IntPtr(command), IntPtr.Zero);
    }
    private static void ClickTray(MainForm form, MouseButtons button)
    {
        typeof(NotifyIcon).GetMethod("OnMouseClick", BindingFlags.Instance | BindingFlags.NonPublic)
            .Invoke(Field("trayIcon").GetValue(form), new object[] { new MouseEventArgs(button, 1, 0, 0, 0) });
    }
    private static void Set(MainForm form, string name, object value) { Field(name).SetValue(form, value); }
    private static void Invoke(MainForm form, string name) { typeof(MainForm).GetMethod(name, BindingFlags.Instance | BindingFlags.NonPublic).Invoke(form, null); }
    private static void Require(bool valid, string message) { if (!valid) throw new InvalidOperationException(message); }

    private sealed class IsolatedPlatform : IPlatformServices, IPlatformPaths, IDesktopIntegration,
        IGlobalHotkeyService, IDeviceToolProvider, IProcessSupervisor
    {
        private readonly string root;
        internal IsolatedPlatform(string directory) { root = directory; }
        public IPlatformPaths Paths { get { return this; } }
        public IDesktopIntegration Desktop { get { return this; } }
        public IGlobalHotkeyService Hotkeys { get { return this; } }
        public IDeviceToolProvider DeviceTools { get { return this; } }
        public IProcessSupervisor CreateProcessSupervisor() { return this; }
        public IDesktopNotificationService CreateNotificationService() { throw new NotSupportedException(); }
        public string UserDataDirectory { get { return Path.Combine(root, "user"); } }
        public string LocalDataDirectory { get { return root; } }
        public string DeviceToolsDirectory { get { return Path.Combine(root, "devices"); } }
        public string DefaultScreenshotDirectory { get { return Path.Combine(root, "screenshots"); } }
        public string WebViewDataDirectory { get { return Path.Combine(root, "webview"); } }
        public string PackagedApplicationDirectory { get { return root; } }
        public string ApplicationInstallDirectory { get { return root; } }
        public string UpdateCacheDirectory { get { return Path.Combine(root, "updates"); } }
        public string StableLauncherPath { get { return ""; } }
        public string ExecutablePath { get { return Application.ExecutablePath; } }
        public IEnumerable<string> LauncherRoots { get { return new string[0]; } }
        public string DownloadsDirectory { get { return root; } }
        public string DesktopDirectory { get { return root; } }
        public bool IsStartupEnabled() { return false; }
        public void SetStartupEnabled(bool enabled) { }
        public void OpenTarget(string target) { throw new NotSupportedException(); }
        public void OpenCustomUri(string uri) { throw new NotSupportedException(); }
        public bool IsLaunchableFile(string path) { return false; }
        public bool Register(IntPtr window, int id, string expression) { return true; }
        public void Unregister(IntPtr window, int id) { }
        public string FindAdb() { return ""; }
        public string FindAapt() { return ""; }
        public string FindScrcpy() { return ""; }
        public string FindFfmpeg() { return ""; }
        public bool InstallerAvailable { get { return false; } }
        public string InstallerUnavailableMessage { get { return "isolated test"; } }
        public string PackageName(string tool) { return ""; }
        public Process LaunchInstaller(string tool, string workingDirectory) { throw new NotSupportedException(); }
        public bool Track(Process process) { throw new NotSupportedException(); }
        public void Dispose() { }
    }
}

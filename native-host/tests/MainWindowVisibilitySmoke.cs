// Compile with the native host sources and /main:MainWindowVisibilitySmoke.
// Exercises real WinForms state without WebView startup, devices or user data.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using DeskFlow.Native;

internal static class MainWindowVisibilitySmoke
{
    [STAThread]
    private static int Main()
    {
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
        {
            string path = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,
                "..", "bin", new AssemblyName(args.Name).Name + ".dll"));
            return File.Exists(path) ? Assembly.LoadFrom(path) : null;
        };
        try { return Run(); }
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
            using (MainForm form = new MainForm(false, false, false, new IsolatedPlatform(root)))
            {
                // The state tests need window handles but no browser process or page.
                FieldInfo shownKey = typeof(Form).GetField("EVENT_SHOWN", BindingFlags.Static | BindingFlags.NonPublic);
                if (shownKey == null) throw new MissingFieldException("Form.EVENT_SHOWN");
                EventHandlerList events = (EventHandlerList)typeof(Component).GetProperty("Events",
                    BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form, null);
                object key = shownKey.GetValue(null);
                events.RemoveHandler(key, events[key]);
                SeparateModeFloatingForm overlay = (SeparateModeFloatingForm)Field("separateModeFloatingWindow").GetValue(form);
                overlay.Opacity = 0;
                Set(form, "separateScreenMode", true);
                try
                {
                    form.Show();
                    form.MinimizeDeskFlow();
                    Require(!form.Visible && form.WindowState == FormWindowState.Normal,
                        "Separated minimize left a minimized taskbar window to restore");
                    form.Show();
                    form.HideDeskFlow();
                    Require(!form.Visible && form.WindowState == FormWindowState.Normal,
                        "Separated close and minimize have different window states");

                    form.Show();
                    Message minimize = Message.Create(form.Handle, 0x0112, new IntPtr(0xF020), IntPtr.Zero);
                    typeof(MainForm).GetMethod("WndProc", BindingFlags.Instance | BindingFlags.NonPublic)
                        .Invoke(form, new object[] { minimize });
                    Require(!form.Visible && form.WindowState == FormWindowState.Normal,
                        "System minimize bypassed separated hide behavior");

                    overlay.EnableMode(form);
                    overlay.Hide();
                    Set(form, "ready", true);
                    Invoke(form, "ShowTaskbarWindow");
                    Require(!form.Visible && overlay.Visible && form.WindowState == FormWindowState.Normal,
                        "Taskbar activation restored the main window instead of the overlay");
                    overlay.Hide();
                    Set(form, "ready", false);
                    form.Show();
                    form.Close();
                    Require(!form.Visible && !form.IsDisposed && form.WindowState == FormWindowState.Normal,
                        "Native close bypassed the shared hide path");

                    Set(form, "separateScreenMode", false);
                    form.Show();
                    form.MinimizeDeskFlow();
                    Require(form.Visible && form.WindowState == FormWindowState.Minimized,
                        "Standard mode no longer minimizes to the taskbar");
                    Console.WriteLine("PASS=separated minimize/close/system minimize hide without minimization; taskbar opens only overlay; standard mode minimizes normally");
                    return 0;
                }
                finally { form.QuitApplication(); }
            }
        }
        finally { try { Directory.Delete(root, true); } catch { } }
    }

    private static FieldInfo Field(string name) { return typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic); }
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

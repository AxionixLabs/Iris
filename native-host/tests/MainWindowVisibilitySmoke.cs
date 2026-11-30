// Compile with the native host sources and /main:MainWindowVisibilitySmoke.
// Exercises real WinForms state without devices or user data. Pass --webview
// [standard|separate|cold-hotkey] from bin/ to include the actual React startup.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.WinForms;

internal static partial class MainWindowVisibilitySmoke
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
        try
        {
            if (args.Length > 0 && args[0] == "--hotkey-stress") return RunHotkeyStress(args);
            return args.Length > 0 && args[0] == "--webview" ? RunWebView(args) : Run();
        }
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
            CheckStartup(root, "cold-notification", true, true, "notification");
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
                    CheckMainWindowGeometry(form);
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
                    typeof(MainForm).GetMethod("OnExternalScrcpyExited", BindingFlags.Instance | BindingFlags.NonPublic)
                        .Invoke(form, new object[] { "alpha", true, 1L });
                    Require(!form.Visible && !overlay.Visible && (bool)Field("separateScreenMode").GetValue(form),
                        "Closing the external projection revealed the main window or changed separate mode");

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
                    CheckSubmissionFocus(form);
                    Console.WriteLine("PASS=taskbar minimizes/restores main page; tray restores the main page; legacy floating overlay stays hidden; screenshot protected");
                    return 0;
                }
                finally { form.QuitApplication(); }
            }
        }
        finally { try { Directory.Delete(root, true); } catch { } }
    }

    private static void CheckSubmissionFocus(MainForm form)
    {
        using (Form editor = new Form())
        using (OwnerProbeDialog dialog = new OwnerProbeDialog())
        {
            Pump(200);
            editor.ShowInTaskbar = false;
            editor.Show();
            editor.Activate();
            NativeMethods.SetForegroundWindow(editor.Handle);
            Pump(100);
            Require(Form.ActiveForm == editor, "Submission editor fixture could not activate");
            Require(form.ShowPlatformDialog(dialog, editor) == DialogResult.Cancel && dialog.OwnerHandle == editor.Handle,
                "Supplemental image picker was not owned by the requesting editor");
            Require(Form.ActiveForm == editor && !(bool)Field("suspendAutoHide").GetValue(form),
                "Closing the picker activated the main window or left auto-hide suspended");

            form.HideDeskFlow();
            typeof(MainForm).GetMethod("ShowView", BindingFlags.Instance | BindingFlags.NonPublic)
                .Invoke(form, new object[] { "", true, false });
            editor.Activate();
            NativeMethods.SetForegroundWindow(editor.Handle);
            Pump(200);
            Require(Form.ActiveForm == editor && !form.TopMost,
                "Delayed main-window reveal took focus from the submission editor: active=" +
                (Form.ActiveForm == null ? "null" : Form.ActiveForm.GetType().Name) + " foreground=" + NativeMethods.GetForegroundWindow());

            typeof(MainForm).GetMethod("RunDeviceRecordingAction", BindingFlags.Instance | BindingFlags.NonPublic)
                .Invoke(form, new object[] { new Func<Dictionary<string, object>>(delegate
                {
                    editor.Activate();
                    return new Dictionary<string, object> { { "ok", true } };
                }) });
            Pump(650);
            Require(Form.ActiveForm == editor && !(bool)Field("suspendAutoHide").GetValue(form),
                "Delayed recording cleanup took focus from the submission editor");
            Console.WriteLine("PASS submission focus=picker owner/close, delayed reveal, recording cleanup preserve editor focus");
        }
    }

    private static void Pump(int milliseconds)
    {
        Stopwatch timer = Stopwatch.StartNew();
        while (timer.ElapsedMilliseconds < milliseconds)
        {
            Application.DoEvents();
            System.Threading.Thread.Sleep(5);
        }
    }

    private sealed class OwnerProbeDialog : CommonDialog
    {
        internal IntPtr OwnerHandle;
        public override void Reset() { }
        protected override bool RunDialog(IntPtr owner) { OwnerHandle = owner; return false; }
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
                if (activation == "notification") form.ShowDeviceTools();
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
                RequireMainRatio(form.Size,name+": startup");
                Require(!(bool)Field("externalActivationRequested").GetValue(form) &&
                    !(bool)Field("startupActivationRequested").GetValue(form) &&
                    !(bool)Field("deviceToolsActivationRequested").GetValue(form), name + ": activation was not consumed");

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
        bool earlyDetails = name == "cold-notification";
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.StartupWebView." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(root, "user"));
        File.WriteAllText(Path.Combine(root, "user", "config.json"),
            "{\"separate_screen_mode\":" + (separated ? "true" : "false") + "}");
        NativeLog.Configure(root);
        Application.EnableVisualStyles();
        int result = 1;
        IsolatedPlatform platform = new IsolatedPlatform(root);
        using (MainForm form = new MainForm(true, false, false, platform))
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
                if (earlyDetails) form.ShowDeviceTools();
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
                    bool expectedMain = !separated || earlyActivation || earlyDetails;
                    Require(form.Visible == expectedMain && mainReveals == (expectedMain ? 1 : 0),
                        name + ": navigation or React config flashed/re-hid the main window (reveals=" + mainReveals + ")");
                    Require(overlayReveals == 0, name + ": React briefly enabled the legacy floating window");
                    Require((bool)Field("separateScreenMode").GetValue(form) == separated,
                        name + ": wrong mode after React synchronization");
                    WebView2 browser = (WebView2)Field("browser").GetValue(form);
                    string mounted = await browser.CoreWebView2.ExecuteScriptAsync(
                        "!!document.querySelector('.sidebar-primary-nav')&&!!document.querySelector('.app-shell.separate-screen-mode')===" +
                        (separated ? "true" : "false"));
                    Require(mounted == "true", name + ": React did not mount the matching layout: " +
                        await browser.CoreWebView2.ExecuteScriptAsync("JSON.stringify({shell:document.querySelector('.app-shell')?.className,sidebar:!!document.querySelector('.sidebar-primary-nav'),text:document.body.innerText.slice(0,200),url:location.href})"));
                    if (name == "standard") await CheckExternalScrcpyFeedback(browser);
                    if (!expectedMain)
                    {
                        form.RequestMainWindowActivation();
                        await Task.Delay(150);
                        Require(form.Visible && form.Opacity > 0, name + ": main activation failed after separate startup");
                    }
                    System.Drawing.Rectangle restoredBounds = form.Bounds;
                    string backdropMarker = "backdrop initialized theme=neutral window=" + form.Handle + " ";
                    Func<int> backdropInitializations = delegate
                    {
                        return File.ReadAllLines(Path.Combine(root, "native.log")).Count(line => line.Contains(backdropMarker));
                    };
                    Require(backdropInitializations() == 1, name + ": main HWND initialized its backdrop more than once");
                    for (int pass = 0; pass < 4; pass++) form.ApplyCurrentBackdrop();
                    if (name == "standard") await CheckBackdropThemes(browser);
                    if (name == "standard") await CheckFullscreenTransition(form, browser);
                    form.MinimizeDeskFlow();
                    await Task.Delay(80);
                    Require(form.Visible && form.ShowInTaskbar && NativeMethods.IsIconic(form.Handle),
                        name + ": WebView main window disappeared from the taskbar on minimize");
                    SendSystemCommand(form, 0xF120);
                    await Task.Delay(150);
                    Require(form.Visible && !NativeMethods.IsIconic(form.Handle) && form.Bounds == restoredBounds,
                        name + ": WebView main window did not restore its previous bounds: expected="+restoredBounds+
                        " actual="+form.Bounds+" state="+form.WindowState);
                    if (separated)
                    {
                        form.HideDeskFlow();
                        ClickTray(form, MouseButtons.Left);
                        Require(form.Visible && !overlay.Visible && form.Bounds == restoredBounds,
                            name + ": tray did not restore the main window for native notifications");
                    }
                    await Task.Delay(350);
                    Require(backdropInitializations() == 1, name + ": showing/restoring the main window rebuilt its backdrop");
                    await CheckDeviceNotificationDetails(form, browser, platform);
                    await CheckRpcDiagnosticLog(browser);
                    if (name == "standard")
                    {
                        await CheckDeviceDiscoveryFeedback(form, browser);
                        await CheckDeviceTaskSynchronization(form, browser);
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

    private static async Task CheckFullscreenTransition(MainForm form, WebView2 browser)
    {
        System.Drawing.Rectangle original = form.Bounds;
        foreach (string theme in new[] { "dark", "light" })
        {
            await browser.CoreWebView2.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "'})");
            for (int attempt = 0; attempt < 100; attempt++)
            {
                if (await browser.CoreWebView2.ExecuteScriptAsync("!!document.querySelector('.app-shell.theme-" + theme + "')") == "true") break;
                await Task.Delay(30);
            }
            foreach (bool fullscreen in new[] { true, false })
            {
                string expected = fullscreen ? "true" : "false";
                WindowTransitionForm observedCover = null;
                string coverFailure = "";
                int coveredResizes = 0;
                bool centeredRippleSeen = false;
                System.Drawing.Rectangle expectedCoverBounds = fullscreen ? Screen.FromControl(form).Bounds : original;
                EventHandler inspectCover = delegate
                {
                    try
                    {
                        WindowTransitionForm cover = (WindowTransitionForm)Field("windowTransition").GetValue(form);
                        if (cover == null || !cover.Visible || cover.Bounds != expectedCoverBounds || !cover.Bounds.Contains(form.Bounds))
                            throw new Exception("Native cover was not visible over the full destination before resize");
                        if (NativeMethods.GetForegroundWindow() == cover.Handle || cover.ShowInTaskbar || cover.TopMost)
                            throw new Exception("Native transition cover took focus or became a global topmost/taskbar window");
                        observedCover = cover;
                        coveredResizes++;
                        // Read the actual desktop at the destination's edge;
                        // maximization must cover pixels beyond the old viewport.
                        System.Drawing.Point point = new System.Drawing.Point(cover.Right - 30, cover.Top + cover.Height / 2);
                        using (System.Drawing.Bitmap pixel = new System.Drawing.Bitmap(1, 1))
                        using (System.Drawing.Graphics graphics = System.Drawing.Graphics.FromImage(pixel))
                        {
                            graphics.CopyFromScreen(point, System.Drawing.Point.Empty, pixel.Size);
                            if (pixel.GetPixel(0, 0).ToArgb() != cover.BackColor.ToArgb())
                                throw new Exception("Desktop outside the old WebView still showed through the cover");
                        }
                    }
                    catch (Exception exception) { coverFailure = exception.Message; }
                };
                form.SizeChanged += inspectCover;
                try
                {
                await browser.CoreWebView2.ExecuteScriptAsync(@"(()=>{
                  window.__fullscreenFrames=[];
                  const sample=()=>{
                    const shell=document.querySelector('.app-shell:not(.dialog-shell)'),box=shell.getBoundingClientRect();
                    const cover=getComputedStyle(document.body,'::after');
                    window.__fullscreenFrames.push({width:innerWidth,height:innerHeight,shellWidth:box.width,shellHeight:box.height,
                      transitioning:shell.classList.contains('window-layout-transition'),domCover:cover.content});
                    if(performance.now()<window.__fullscreenSampleUntil)requestAnimationFrame(sample);
                  };
                  window.__fullscreenSampleUntil=performance.now()+2500;requestAnimationFrame(sample);
                  document.querySelector('.window-actions button:nth-child(2)').click();
                })()");
                bool settled = false;
                for (int attempt = 0; attempt < 100; attempt++)
                {
                    await Task.Delay(30);
                    Require(browser.Bounds == form.ClientRectangle, "Full-screen transition left stale native WebView bounds");
                    if (observedCover != null && !observedCover.IsDisposed && observedCover.Region != null &&
                        !observedCover.Region.IsVisible(observedCover.ClientSize.Width / 2f, observedCover.ClientSize.Height / 2f) &&
                        observedCover.Region.IsVisible(1, 1)) centeredRippleSeen = true;
                    string expression = @"(()=>{const shell=document.querySelector('.app-shell:not(.dialog-shell)'),r=shell.getBoundingClientRect();
                      return shell.classList.contains('window-fullscreen')===" + expected + @"&&!shell.classList.contains('window-layout-transition')&&
                        Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2&&window.__fullscreenFrames.some(f=>f.transitioning);
                    })()";
                    if (await browser.CoreWebView2.ExecuteScriptAsync(expression) == "true") { settled = true; break; }
                }
                Require(settled, "Full-screen ripple did not settle in theme " + theme + ": " +
                    await browser.CoreWebView2.ExecuteScriptAsync("JSON.stringify(window.__fullscreenFrames.slice(-6))"));
                Require(coveredResizes > 0 && String.IsNullOrEmpty(coverFailure), "Native transition cover: " + coverFailure);
                Require(centeredRippleSeen, "Transition did not reveal the destination center before its edges");
                Require(observedCover != null && observedCover.IsDisposed && Field("windowTransition").GetValue(form) == null,
                    "Native ripple left a cover window behind");
                Require(await browser.CoreWebView2.ExecuteScriptAsync(@"window.__fullscreenFrames.every(f=>f.domCover==='none')") == "true",
                    "Old-size DOM cover still participates in the transition");
                Require(fullscreen ? form.Bounds == Screen.FromControl(form).Bounds : form.Bounds == original,
                    "Full-screen transition changed native restore geometry");
                Console.WriteLine("PASS real-webview=native cover matches destination; center reveals before edges; ripple removed; theme=" + theme + " fullscreen=" + expected +
                    " native=" + form.ClientSize + " viewport=" +
                    await browser.CoreWebView2.ExecuteScriptAsync("JSON.stringify({width:innerWidth,height:innerHeight})"));
                }
                finally { form.SizeChanged -= inspectCover; }
            }
        }
        form.ToggleFullscreen(new Dictionary<string, object> {
            { "background", "#10131e" }, { "reducedMotion", true }
        });
        WindowTransitionForm interrupted = (WindowTransitionForm)Field("windowTransition").GetValue(form);
        Require(interrupted != null, "Interrupted transition did not create a native cover");
        Require(!(bool)(await form.CompleteWindowTransitionAsync("stale-transition"))["ok"] &&
            Object.ReferenceEquals(Field("windowTransition").GetValue(form), interrupted),
            "A stale transition acknowledgement dismissed the current cover");
        form.HideDeskFlow();
        Require(interrupted.IsDisposed && Field("windowTransition").GetValue(form) == null,
            "Hiding the application left a transition cover on the desktop");
        form.ToggleFullscreen();
        form.ShowMainWindow();
        Require(form.Bounds == original, "Transition interruption changed restore geometry");
        using (WindowTransitionForm abandoned = new WindowTransitionForm(original, System.Drawing.Color.Black, true))
        {
            abandoned.Cover(form);
            await Task.Delay(4300);
            Require(abandoned.IsDisposed, "A transition without a frontend acknowledgement never timed out");
        }
        Console.WriteLine("PASS native transition recovery=stale acknowledgement ignored; hide cancels cover; missing acknowledgement times out");
    }

    private static async Task CheckBackdropThemes(WebView2 browser)
    {
        await browser.CoreWebView2.ExecuteScriptAsync("Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(b=>b.textContent.trim()==='设置').click()");
        await Task.Delay(150);
        foreach (string theme in new[] { "light", "dark" })
        {
            await browser.CoreWebView2.ExecuteScriptAsync("Array.from(document.querySelectorAll('.theme-switch button')).find(b=>b.textContent.trim()==='" +
                (theme == "light" ? "亮色" : "暗色") + "').click()");
            await Task.Delay(350);
            foreach (string accent in new[] { "#F596AA", "#813C85" })
            {
                await browser.CoreWebView2.ExecuteScriptAsync("Array.from(document.querySelectorAll('.theme-accent-picker button')).find(b=>b.title.endsWith('" + accent + "')).click()");
                await Task.Delay(150);
                Require(await browser.CoreWebView2.ExecuteScriptAsync("document.querySelector('.app-shell').classList.contains('theme-" + theme +
                    "')&&document.querySelector('.app-shell').dataset.themeAccent==='" + accent + "'") == "true", "Theme/accent did not update on the stable native backdrop");
                Require(browser.DefaultBackgroundColor.A == 0, "Theme change made the native WebView background opaque");
            }
        }
        Console.WriteLine("PASS real-webview=dark/light and contrasting accents keep the same native backdrop");
    }

    private static async Task CheckDeviceNotificationDetails(MainForm form, WebView2 browser, IsolatedPlatform platform)
    {
        Require(platform.DeviceDetails != null, "Device notification activation callback missing");
        const string settings = "Array.from(document.querySelectorAll('.sidebar-primary-nav button')).find(b=>b.textContent.trim()==='设置').click()";
        const string selectedSettings = "document.querySelector('.sidebar-primary-nav .active')?.textContent.trim()==='设置'";
        const string selectedDevice = "document.querySelector('.sidebar-primary-nav .active')?.textContent.trim()==='手机工具'";
        foreach (string visibility in new[] { "visible", "hidden", "minimized" })
        {
            await browser.CoreWebView2.ExecuteScriptAsync(settings);
            await Task.Delay(200);
            Require(await browser.CoreWebView2.ExecuteScriptAsync(selectedSettings) == "true", "Settings navigation did not settle");
            if (visibility == "hidden") form.HideDeskFlow();
            if (visibility == "minimized") form.MinimizeDeskFlow();
            platform.DeviceDetails(visibility == "hidden" ? "" : "device-details");
            await Task.Delay(250);
            Require(form.Visible && !NativeMethods.IsIconic(form.Handle) &&
                await browser.CoreWebView2.ExecuteScriptAsync(selectedDevice) == "true",
                "Notification did not open the phone tools page from " + visibility);
        }

        await browser.CoreWebView2.ExecuteScriptAsync(settings);
        await Task.Delay(200);
        form.HideDeskFlow();
        ClickTray(form, MouseButtons.Left);
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync(selectedSettings) == "true",
            "Ordinary tray activation stopped restoring the previous page");

        form.HideDeskFlow();
        Set(form, "screenshotActive", true);
        platform.DeviceDetails("device-details");
        await Task.Delay(100);
        Require(!form.Visible && (bool)Field("deviceToolsActivationRequested").GetValue(form),
            "Device notification interrupted an active screenshot or lost its target");
        form.CloseScreenshot(false);
        await Task.Delay(250);
        Require(form.Visible && await browser.CoreWebView2.ExecuteScriptAsync(selectedDevice) == "true",
            "Deferred device details did not open after closing the screenshot");
        Console.WriteLine("PASS real-webview=notification opens phone tools from visible/hidden/minimized settings; tray restores previous page; screenshot defers details");
    }

    private static async Task CheckExternalScrcpyFeedback(WebView2 browser)
    {
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"device-tools-changed\",\"external_scrcpy\":{\"ok\":false,\"retrying\":true,\"retry_attempt\":1,\"error\":\"scrcpy 服务连接失败\"}}");
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync("!document.querySelector('.toast.error')") == "true",
            "Transient scrcpy failure displayed an error before native retry");
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"device-tools-changed\",\"external_scrcpy\":{\"ok\":false,\"retrying\":true,\"retry_attempt\":3}}");
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync("!document.querySelector('.toast.error')") == "true",
            "Pending final scrcpy retry displayed a premature failure");
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"device-tools-changed\",\"external_scrcpy\":{\"ok\":false,\"retrying\":false,\"retry_exhausted\":true,\"retry_attempt\":3,\"message\":\"分离画面连接失败，已停止重试，请重新连接设备后再试\"}}");
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync("document.querySelector('.toast.error')?.textContent.includes('已停止重试')===true") == "true",
            "Exhausted scrcpy retries did not display the final failure");
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"device-tools-changed\",\"external_scrcpy\":{\"ok\":true,\"active\":true,\"serial\":\"another-device\"}}");
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync("!!document.querySelector('.toast.error')") == "true",
            "An unrelated device cleared the current scrcpy warning");
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"device-tools-changed\",\"external_scrcpy\":{\"ok\":true,\"active\":true,\"retrying\":false}}");
        await Task.Delay(200);
        Require(await browser.CoreWebView2.ExecuteScriptAsync("!document.querySelector('.toast.error')") == "true",
            "Recovered scrcpy retained the previous error toast");
        Console.WriteLine("PASS real-webview=scrcpy pending retries/exhausted failure/device isolation/recovery clears toast");
    }

    private static FieldInfo Field(string name) { return typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic); }
    private static async Task CheckDeviceDiscoveryFeedback(MainForm form, WebView2 browser)
    {
        var web = browser.CoreWebView2;
        System.Drawing.Rectangle original = form.Bounds;
        await web.ExecuteScriptAsync("window.focusSearch(false,'device')");
        long revision = 900000;
        foreach (string theme in new[] { "dark", "light" })
        foreach (string accent in new[] { "#F596AA", "#813C85" })
        {
            if (theme == "light" && accent == "#813C85") form.Size = new System.Drawing.Size(832, 520);
            await web.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "',theme_accent:'" + accent + "'})");
            Action<bool, bool, string, bool> emit = delegate(bool initialized, bool tracking, string error, bool phone)
            {
                web.PostWebMessageAsJson(JsonUtil.CreateSerializer().Serialize(new Dictionary<string, object> {
                    { "kind", "android-devices-changed" }, { "revision", ++revision }, { "initialized", initialized },
                    { "tracking", tracking }, { "tracking_error", error }, { "adb_available", true },
                    { "devices", phone ? new object[] { new Dictionary<string, object> {
                        { "serial", "fixture-preconnected" }, { "model", "Preconnected Phone" },
                        { "state", "unauthorized" }, { "state_message", "请在手机上确认 USB 调试授权" } } } : new object[0] }
                }));
            };
            emit(false, false, "", false);
            await Task.Delay(100);
            Require(await web.ExecuteScriptAsync("document.querySelector('.device-empty b')?.textContent==='正在检测 Android 设备'") == "true",
                "Startup was presented as an empty device list");
            emit(true, false, "ADB connection interrupted; retrying after startup failure", false);
            await Task.Delay(100);
            Require(await web.ExecuteScriptAsync("document.querySelector('.device-alert')?.textContent.includes('正在自动重连')&&!document.querySelector('.device-empty')") == "true",
                "Tracking failure was hidden by the empty state");
            Require(await web.ExecuteScriptAsync("document.querySelector('.main').scrollWidth<=document.querySelector('.main').clientWidth+1") == "true",
                "Discovery error overflowed the narrow main page");
            Require(await web.ExecuteScriptAsync("(()=>{const button=document.querySelector('[aria-label=\"刷新设备\"]');button.focus({preventScroll:true});return !button.disabled&&document.activeElement===button})()") == "true",
                "Discovery failure made the refresh control inaccessible");
            emit(true, true, "", false);
            await Task.Delay(100);
            Require(await web.ExecuteScriptAsync("!document.querySelector('.device-alert')&&document.querySelector('.device-empty b')?.textContent==='未发现 Android 设备'") == "true",
                "Recovered empty list retained a stale tracking error");
            emit(true, true, "", true);
            await Task.Delay(100);
            Require(await web.ExecuteScriptAsync("document.querySelector('.device-selector-identity b')?.textContent.includes('Preconnected Phone')&&document.querySelector('.device-alert')?.textContent.includes('USB 调试授权')") == "true",
                "Late device snapshot did not select the preconnected phone or preserve authorization feedback");
            web.PostWebMessageAsJson("{\"kind\":\"android-devices-changed\",\"revision\":1,\"initialized\":true,\"devices\":[]}");
            await Task.Delay(50);
            Require(await web.ExecuteScriptAsync("document.querySelector('.device-selector-identity b')?.textContent.includes('Preconnected Phone')") == "true",
                "Stale startup response erased the phone");
        }
        form.Bounds = original;
        Console.WriteLine("PASS real-webview=device startup pending, tracking failure/recovery, late snapshot, authorization and stale-response protection; 2 themes x 2 accents");
    }

    private static async Task CheckDeviceTaskSynchronization(MainForm form, WebView2 browser)
    {
        await browser.CoreWebView2.ExecuteScriptAsync("window.focusSearch(false,'device')");
        await Task.Delay(250);
        AndroidDeviceService service = (AndroidDeviceService)Field("devices").GetValue(form);
        Dictionary<string, object> state = (Dictionary<string, object>)service.GetState();
        state["revision"] = 1000000L;
        Dictionary<string, object> monitor = (Dictionary<string, object>)state["monitor"];
        monitor["active"] = true;
        monitor["capture_healthy"] = true;
        monitor["duration_seconds"] = 10;
        monitor["session_id"] = "fixture-live";
        monitor["device"] = "fixture-clock";
        // The action panel is mounted only when a device is selected. An offline
        // fixture exercises the display without starting ADB or scrcpy clients.
        browser.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"android-devices-changed\",\"revision\":1000000,\"adb_available\":true,\"devices\":[{\"serial\":\"fixture-clock\",\"state\":\"offline\",\"model\":\"Fixture\",\"manufacturer\":\"Fixture\",\"state_message\":\"fixture\"}]}");
        Action emit = delegate
        {
            browser.CoreWebView2.PostWebMessageAsJson(JsonUtil.CreateSerializer().Serialize(new Dictionary<string, object>
                { { "kind", "device-tools-changed" }, { "state", state } }));
        };
        emit();
        await Task.Delay(150);
        const string label = "document.querySelector('.device-monitor-panel .device-action-copy small')?.textContent";
        Func<Task<string>> readLabel = async () => JsonUtil.CreateSerializer().Deserialize<string>(await browser.CoreWebView2.ExecuteScriptAsync(label)) ?? "";
        string first = await readLabel();
        Require(first.StartsWith("常驻抓取 "), "Pushed monitor state did not render: " + first);
        int before = StateQueryCount();
        await Task.Delay(2600);
        Require(await readLabel() != first && StateQueryCount() == before,
            "Monitor duration did not advance locally or the old 1.2-second RPC polling remains");
        form.HideDeskFlow();
        await Task.Delay(150);
        Require(!(bool)form.GetWindowVisibility()["visible"], "Hidden main window was reported visible");
        first = await readLabel();
        before = StateQueryCount();
        await Task.Delay(2200);
        Require(await readLabel() == first && StateQueryCount() == before,
            "Hidden window retained its local display timer or queried device state");
        state["revision"] = 999999L;
        monitor["active"] = false;
        emit();
        await Task.Delay(100);
        Require((await readLabel()).StartsWith("常驻抓取 "), "A stale task event replaced a newer state");
        form.ShowMainWindow();
        await Task.Delay(250);
        Require((bool)form.GetWindowVisibility()["visible"] && StateQueryCount() > before,
            "Restoring the main window did not immediately synchronize device state");
        state["revision"] = 1000001L;
        monitor["active"] = false;
        emit();
        await Task.Delay(100);
        Require(await readLabel() == "设备连接后自动开始常驻抓取", "A newer stopped state was not applied");
        Console.WriteLine("PASS real-webview=task push, local duration, no 1.2-second RPC polling, hidden pause, immediate restore sync, stale-event rejection");
    }

    private static int StateQueryCount()
    {
        return File.ReadLines(NativeLog.PathName).Count(line => line.Contains("rpc.start") && line.Contains("\"method\":\"get_device_tool_state\""));
    }

    private static async Task CheckRpcDiagnosticLog(WebView2 browser)
    {
        // Empty address fails local validation without a login request or save.
        await browser.CoreWebView2.ExecuteScriptAsync("window.__rpcLogProbe=false;window.deskflowNative.api.validate_zentao_config('', 'rpc-log-private-account', 'rpc-log-private-password').then(function(){window.__rpcLogProbe=true;});");
        for (int index = 0; index < 100; index++)
        {
            if (await browser.CoreWebView2.ExecuteScriptAsync("window.__rpcLogProbe===true") == "true") break;
            await Task.Delay(30);
        }
        Require(await browser.CoreWebView2.ExecuteScriptAsync("window.__rpcLogProbe===true") == "true", "RPC logging probe did not finish");
        string log = File.ReadAllText(NativeLog.PathName);
        Require(log.Contains("rpc.start") && log.Contains("rpc.complete") && log.Contains("validate_zentao_config") &&
            log.Contains("elapsed_ms") && !log.Contains("rpc-log-private-account") && !log.Contains("rpc-log-private-password"),
            "Actual WebView RPC diagnostics were incomplete or leaked credentials");
        Console.WriteLine("PASS real-webview=RPC start/result/timing with credential redaction");
    }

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
        IGlobalHotkeyService, IDeviceToolProvider, IProcessSupervisor, IDesktopNotificationService
    {
        private readonly string root;
        internal IsolatedPlatform(string directory) { root = directory; }
        public IPlatformPaths Paths { get { return this; } }
        public IDesktopIntegration Desktop { get { return this; } }
        public IGlobalHotkeyService Hotkeys { get { return this; } }
        public IDeviceToolProvider DeviceTools { get { return this; } }
        public IProcessSupervisor CreateProcessSupervisor() { return this; }
        internal Action<string> DeviceDetails;
        public IDesktopNotificationService CreateNotificationService() { return this; }
        public bool Show(string key, string title, string message, Action activated) { return true; }
        public bool ShowActions(string key, string title, string message,
            IEnumerable<DesktopNotificationAction> actions, Action<string> activated)
        {
            if (actions != null)
                foreach (DesktopNotificationAction action in actions)
                    if (action.Argument == "device-details") DeviceDetails = activated;
            return true;
        }
        public void Hide(string key) { }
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

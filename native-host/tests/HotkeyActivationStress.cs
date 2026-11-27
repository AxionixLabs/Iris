// White-box stress: post WM_HOTKEY to the real host and load the built React UI.
// Uses isolated device services/data; it does not send keys to the user's apps.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.WinForms;

internal static partial class MainWindowVisibilitySmoke
{
    private static readonly List<string> HotkeySamples = new List<string>();

    private static int RunHotkeyStress(string[] args)
    {
        string root = Path.GetFullPath(args.Length > 1 ? args[1] : Path.Combine(
            AppDomain.CurrentDomain.BaseDirectory, "stress-" + DateTime.Now.ToString("yyyyMMdd-HHmmss")));
        Directory.CreateDirectory(Path.Combine(root, "user"));
        File.WriteAllText(Path.Combine(root, "user", "config.json"), "{\"separate_screen_mode\":true}");
        NativeLog.Configure(root);
        HotkeySamples.Clear();
        HotkeySamples.Add("scenario,round,success,elapsed_ms,detail");
        Application.EnableVisualStyles();
        int result = 1;
        using (MainForm form = new MainForm(false, false, false, new IsolatedPlatform(root)))
        {
            form.Shown += async delegate
            {
                try
                {
                    WebView2 browser = (WebView2)Field("browser").GetValue(form);
                    Require(await Until(async delegate
                    {
                        return browser.CoreWebView2 != null && (bool)Field("ready").GetValue(form) &&
                            await browser.CoreWebView2.ExecuteScriptAsync("typeof window.openAiSubmission==='function'&&!!document.querySelector('.sidebar-primary-nav')") == "true";
                    }, 15000), "Main React startup timed out");
                    await Task.Delay(400);

                    for (int pass = 1; pass <= 20; pass++)
                    {
                        form.HideDeskFlow();
                        Stopwatch elapsed = Stopwatch.StartNew();
                        PostHotkey(form, 100);
                        bool ok = await Until(delegate { return Task.FromResult(form.Visible && !NativeMethods.IsIconic(form.Handle)); }, 1500);
                        Sample("main", pass, ok, elapsed, "");

                        form.HideDeskFlow();
                        elapsed.Restart();
                        PostHotkey(form, 102);
                        ok = await Until(delegate { return Task.FromResult(DialogShown(form, "clipboard")); }, 1500);
                        elapsed.Stop();
                        Sample("clipboard", pass, ok, elapsed, await DialogDiagnostic(form, "clipboard"));
                        WebViewDialogForm clipboard = Dialogs(form).FirstOrDefault(d => d.DialogType == "clipboard");
                        if (clipboard != null) clipboard.HideForUserSwitch();
                        if (!ok && pass >= 3) break;
                    }

                    // A real native task event makes the main React handler open
                    // a confirmation with a fixture session, without ADB/network.
                    AndroidDeviceService service = (AndroidDeviceService)Field("devices").GetValue(form);
                    Dictionary<string, object> state = (Dictionary<string, object>)service.GetState();
                    state["revision"] = 1000000L;
                    Dictionary<string, object> monitor = (Dictionary<string, object>)state["monitor"];
                    monitor["active"] = true;
                    monitor["device"] = "fixture-hotkey";
                    monitor["device_name"] = "Shortcut fixture";
                    monitor["session_id"] = "fixture-hotkey-session";
                    monitor["duration_seconds"] = 10;
                    monitor["capture_healthy"] = true;
                    browser.CoreWebView2.PostWebMessageAsJson(JsonUtil.CreateSerializer().Serialize(
                        new Dictionary<string, object> { { "kind", "device-tools-changed" }, { "state", state } }));
                    await Task.Delay(100);
                    for (int pass = 1; pass <= 10; pass++)
                    {
                        await CloseWorkflowDialogs(form);
                        form.HideDeskFlow();
                        await Task.Delay(pass == 1 ? 6000 : 50);
                        Stopwatch elapsed = Stopwatch.StartNew();
                        PostHotkey(form, 103);
                        bool ok = await Until(delegate { return Task.FromResult(DialogShown(form, "monitor-confirm")); }, 2000);
                        elapsed.Stop();
                        Sample("ai-hidden-main", pass, ok, elapsed, await DialogDiagnostic(form, "monitor-confirm"));
                        if (!ok)
                        {
                            // Observe whether restoring the main window releases
                            // a callback that was stuck on a hidden animation frame.
                            form.ShowMainWindow();
                            bool released = await Until(delegate { return Task.FromResult(DialogShown(form, "monitor-confirm")); }, 1000);
                            Console.WriteLine("AI pending request released by main restore=" + released);
                            if (pass >= 3) break;
                        }
                    }

                    await CloseWorkflowDialogs(form);
                    // A burst reaches the WM_HOTKEY handler before the main
                    // WebView has answered the first open-dialog request.
                    form.HideDeskFlow();
                    Stopwatch burstElapsed = Stopwatch.StartNew();
                    for (int press = 0; press < 30; press++)
                    {
                        PostHotkey(form, 103);
                        await Task.Delay(10);
                    }
                    bool burstOk = await Until(delegate { return Task.FromResult(DialogShown(form, "monitor-confirm")); }, 2000);
                    await Task.Delay(200);
                    Sample("ai-burst-30", 1, burstOk, burstElapsed, "workflow_windows=" + Dialogs(form).Count(d => d.DialogType.StartsWith("monitor-")));
                    for (int pass = 1; pass <= 10; pass++)
                    {
                        WebViewDialogForm report = Dialogs(form).FirstOrDefault(d => d.DialogType == "monitor-confirm");
                        if (report == null) break;
                        // Native close schedules WebView disposal for the next
                        // UI turn. A shortcut can already be in the queue.
                        form.CloseWebViewDialog(report.DialogId, new Dictionary<string, object> { { "action", "cancel" } });
                        Stopwatch elapsed = Stopwatch.StartNew();
                        NativeMethods.SendMessage(form.Handle, NativeMethods.WM_HOTKEY, new IntPtr(103), IntPtr.Zero);
                        bool reopened = await Until(delegate { return Task.FromResult(DialogShown(form, "monitor-confirm")); }, 1500);
                        Sample("ai-close-reopen", pass, reopened, elapsed, "");
                        if (!reopened) break;
                    }

                    await CloseWorkflowDialogs(form);
                    // Hidden upload windows must not swallow the next AI shortcut.
                    Dictionary<string, object> context = new Dictionary<string, object> { { "session", monitor } };
                    Dictionary<string, object> opened = form.OpenWebViewDialog("monitor-report", context);
                    string reportId = Convert.ToString(opened["dialog_id"]);
                    await Until(delegate { return Task.FromResult(DialogShown(form, "monitor-report")); }, 2000);
                    form.HideWebViewDialog(reportId, new Dictionary<string, object> { { "action", "uploading" } });
                    Stopwatch backgroundElapsed = Stopwatch.StartNew();
                    PostHotkey(form, 103);
                    bool backgroundOk = await Until(delegate
                    {
                        return Task.FromResult(Dialogs(form).Any(d => d.DialogId != reportId &&
                            (d.DialogType == "monitor-confirm" || d.DialogType == "monitor-report") && IsPresented(d)));
                    }, 2000);
                    Sample("ai-background-upload", 1, backgroundOk, backgroundElapsed, "upload window retained");
                    await CloseWorkflowDialogs(form);

                    for (int pass = 1; pass <= 10; pass++)
                    {
                        form.HideDeskFlow();
                        Stopwatch elapsed = Stopwatch.StartNew();
                        for (int press = 0; press < 10; press++)
                        {
                            PostHotkey(form, 102);
                            PostHotkey(form, 100);
                            await Task.Delay(10);
                        }
                        bool ok = await Until(delegate { return Task.FromResult(form.Visible && !NativeMethods.IsIconic(form.Handle)); }, 1000);
                        Sample("clipboard-main-burst-20", pass, ok, elapsed, "foreground=" + (NativeMethods.GetForegroundWindow() == form.Handle));
                    }

                    for (int pass = 1; pass <= 15; pass++)
                    {
                        form.CloseScreenshot(true);
                        Stopwatch elapsed = Stopwatch.StartNew();
                        PostHotkey(form, 101);
                        bool ok = await Until(delegate { return Task.FromResult(DialogShown(form, "screenshot")); }, 2500);
                        elapsed.Stop();
                        Sample("screenshot", pass, ok, elapsed, await DialogDiagnostic(form, "screenshot"));
                        if (ok)
                        {
                            WebViewDialogForm editor = Dialogs(form).First(d => d.DialogType == "screenshot");
                            editor.WindowState = FormWindowState.Minimized;
                            Stopwatch recoveryElapsed = Stopwatch.StartNew();
                            PostHotkey(form, 101);
                            bool recovered = await Until(delegate { return Task.FromResult(DialogShown(form, "screenshot")); }, 500);
                            Sample("screenshot-recover-minimized", pass, recovered, recoveryElapsed, "active flag retained");
                        }
                        form.CloseScreenshot(true);
                        if (!ok && pass >= 3) break;
                        await Task.Delay(30);
                    }

                    // Exercise mixed shortcuts while the editor is active.
                    PostHotkey(form, 101);
                    await Until(delegate { return Task.FromResult(DialogShown(form, "screenshot")); }, 2500);
                    foreach (int id in new[] { 100, 102, 103 })
                    {
                        Stopwatch elapsed = Stopwatch.StartNew();
                        PostHotkey(form, id);
                        bool ok = await Until(delegate { return Task.FromResult(id == 100 ? form.Visible : DialogShown(form, id == 102 ? "clipboard" : "monitor-confirm")); }, 500);
                        Sample("during-screenshot-" + id, 1, ok, elapsed, "screenshot_active=" + Field("screenshotActive").GetValue(form));
                    }
                    form.CloseScreenshot(true);
                    await CheckHotkeyDeviceLockContention(form);
                    result = 0;
                }
                catch (Exception exception) { Console.Error.WriteLine(exception); }
                finally
                {
                    File.WriteAllLines(Path.Combine(root, "hotkeys.csv"), HotkeySamples);
                    Console.WriteLine("REPORT " + root);
                    form.QuitApplication();
                }
            };
            Application.Run(form);
        }
        return result;
    }

    private static IEnumerable<WebViewDialogForm> Dialogs(MainForm form)
    {
        return ((Dictionary<string, WebViewDialogForm>)Field("webViewDialogs").GetValue(form)).Values.ToArray();
    }

    private static bool IsPresented(WebViewDialogForm dialog)
    {
        if (dialog.IsDisposed || !dialog.IsHandleCreated || !dialog.Visible || NativeMethods.IsIconic(dialog.Handle)) return false;
        int cloaked;
        return NativeMethods.DwmGetWindowAttribute(dialog.Handle, NativeMethods.DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && (cloaked & 1) == 0;
    }

    private static bool DialogShown(MainForm form, string type)
    {
        return Dialogs(form).Any(dialog => dialog.DialogType == type && IsPresented(dialog));
    }

    private static async Task<string> DialogDiagnostic(MainForm form, string type)
    {
        WebViewDialogForm dialog = Dialogs(form).FirstOrDefault(d => d.DialogType == type);
        if (dialog == null) return "no-window";
        if (dialog.CoreWebView == null) return "no-webview";
        return await dialog.CoreWebView.ExecuteScriptAsync("JSON.stringify({visibility:document.visibilityState,ready:document.readyState,dialog:!!document.querySelector('.monitor-dialog-window'),clipboard:!!document.querySelector('.clipboard-popup')})");
    }

    private static async Task CheckHotkeyDeviceLockContention(MainForm form)
    {
        AndroidDeviceService devices = (AndroidDeviceService)Field("devices").GetValue(form);
        object gate = typeof(AndroidDeviceService).GetField("deviceLifecycleGate",
            System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(devices);
        for (int pass = 1; pass <= 3; pass++)
        {
            form.HideDeskFlow();
            TaskCompletionSource<bool> acquired = new TaskCompletionSource<bool>();
            Task held = Task.Run(delegate
            {
                lock (gate)
                {
                    acquired.SetResult(true);
                    System.Threading.Thread.Sleep(1000);
                }
            });
            await acquired.Task;
            Stopwatch elapsed = Stopwatch.StartNew();
            Stopwatch heartbeat = Stopwatch.StartNew();
            long lastTick = 0, maximumGap = 0;
            using (Timer timer = new Timer { Interval = 15 })
            {
                timer.Tick += delegate
                {
                    long now = heartbeat.ElapsedMilliseconds;
                    maximumGap = Math.Max(maximumGap, now - lastTick);
                    lastTick = now;
                };
                timer.Start();
                PostHotkey(form, 102);
                PostHotkey(form, 100);
                bool ok = await Until(delegate { return Task.FromResult(form.Visible); }, 2000);
                Sample("clipboard-device-lock-1000ms", pass, ok, elapsed,
                    "injected device lifecycle lock; ui_timer_max_gap_ms=" + Math.Max(maximumGap, heartbeat.ElapsedMilliseconds - lastTick));
                timer.Stop();
            }
            await held;
        }
    }

    private static async Task CloseWorkflowDialogs(MainForm form)
    {
        foreach (WebViewDialogForm dialog in Dialogs(form).Where(d => d.DialogType.StartsWith("monitor-")))
            form.CloseWebViewDialog(dialog.DialogId, new Dictionary<string, object> { { "action", "cancel" } });
        await Until(delegate { return Task.FromResult(!Dialogs(form).Any(d => d.DialogType.StartsWith("monitor-"))); }, 2000);
    }

    private static void PostHotkey(MainForm form, int id)
    {
        Require(NativeMethods.PostMessage(form.Handle, NativeMethods.WM_HOTKEY, new IntPtr(id), IntPtr.Zero), "Posting hotkey failed");
    }

    private static async Task<bool> Until(Func<Task<bool>> predicate, int milliseconds)
    {
        Stopwatch elapsed = Stopwatch.StartNew();
        while (elapsed.ElapsedMilliseconds < milliseconds)
        {
            if (await predicate()) return true;
            await Task.Delay(10);
        }
        return false;
    }

    private static void Sample(string scenario, int round, bool ok, Stopwatch elapsed, string detail)
    {
        long milliseconds = elapsed.ElapsedMilliseconds;
        HotkeySamples.Add(scenario + "," + round + "," + ok + "," + milliseconds + ",\"" + detail.Replace("\"", "\"\"") + "\"");
        Console.WriteLine(scenario + " round=" + round + " success=" + ok + " elapsed_ms=" + milliseconds + (ok ? "" : " " + detail));
    }
}

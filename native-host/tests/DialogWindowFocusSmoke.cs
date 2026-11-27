// Compile with the production WebViewDialogForm.cs, WindowsAcrylicBackdrop.cs and NativeMethods.cs.
// The lightweight host fixture avoids starting device capture or touching user data.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;

internal static class DialogWindowFocusSmoke
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetTopWindow(IntPtr parent);
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int length);

    private static int exitCode = 1;

    [STAThread]
    private static int Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.DialogFocus." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        File.WriteAllText(Path.Combine(root, "index.html"), "<!doctype html><title>Dialog focus probe</title><button>Probe</button>" +
            "<script>setTimeout(function(){requestAnimationFrame(function(){requestAnimationFrame(function(){window.chrome.webview.postMessage('fixture-ready')})})},180)</script>");
        using (MainForm host = new MainForm(root))
        {
            host.Shown += async delegate
            {
                try
                {
                    await Run(host, root);
                    exitCode = 0;
                }
                catch (Exception exception) { Console.Error.WriteLine(exception); }
                finally { host.Close(); }
            };
            Application.Run(host);
        }
        // WebView2 releases its profile asynchronously; only remove this probe's data.
        try { Directory.Delete(root, true); } catch { }
        return exitCode;
    }

    private static async Task Run(MainForm host, string root)
    {
        // Establish the fixture's input queue before testing ordinary focus
        // changes. Another application may own foreground at test startup.
        IntPtr foreground = NativeMethods.GetForegroundWindow();
        uint process;
        uint foregroundThread = NativeMethods.GetWindowThreadProcessId(foreground, out process);
        uint currentThread = NativeMethods.GetCurrentThreadId();
        bool attached = foregroundThread != 0 && foregroundThread != currentThread &&
            NativeMethods.AttachThreadInput(currentThread, foregroundThread, true);
        try
        {
            host.Activate();
            host.BringToFront();
            NativeMethods.SetForegroundWindow(host.Handle);
        }
        finally { if (attached) NativeMethods.AttachThreadInput(currentThread, foregroundThread, false); }
        Require(Form.ActiveForm == host, "Dialog focus fixture could not activate");
        CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "profile"));
        foreach (string type in new[] { "clipboard", "screenshot", "monitor-frame-editor" })
        {
            using (WebViewDialogForm utility = new WebViewDialogForm(host, environment, root, "", type, type))
                Require(!utility.ShowInTaskbar, type + " unexpectedly gained a taskbar preview");
        }
        foreach (string type in new[] { "monitor-confirm", "monitor-report" })
        {
            using (WebViewDialogForm dialog = new WebViewDialogForm(host, environment, root, "", type, type))
            {
                host.Dialogs.Add(dialog);
                dialog.ShowAndActivate();
                Require(IsCloaked(dialog) && dialog.Opacity == 1, type + " exposed an unpainted native background");
                Require((NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE) & 0x00080000) == 0,
                    type + " uses layered-window opacity during preparation");
                int backdropInitializations = NativeLog.BackdropInitializations;
                Require(dialog.Owner == null && !dialog.TopMost, type + " was created as an owned/topmost window");
                Require(dialog.ShowInTaskbar && dialog.Icon != null && dialog.Icon.Handle == host.Icon.Handle,
                    type + " did not share the main window's icon or expose its own preview");
                Require((NativeMethods.GetWindowLong(dialog.Handle, -16) & 0x000A0000) == 0x000A0000 &&
                    (NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE) & 0x00040000) != 0,
                    type + " lacks taskbar/minimize styles");
                uint hostProcess, dialogProcess;
                NativeMethods.GetWindowThreadProcessId(host.Handle, out hostProcess);
                NativeMethods.GetWindowThreadProcessId(dialog.Handle, out dialogProcess);
                Require(hostProcess == dialogProcess, type + " does not inherit the main process's shell identity");
                string expectedTitle = type == "monitor-confirm" ? "DeskFlow - 是否发现 Bug" : "DeskFlow - 一键提单";
                Require(Caption(dialog) == expectedTitle, type + " has an ambiguous native preview caption");
                host.Activate();
                host.BringToFront();
                int unsolicitedActivations = 0;
                EventHandler trackActivation = delegate { unsolicitedActivations++; };
                dialog.Activated += trackActivation;
                await WaitFor(delegate { return !IsCloaked(dialog) || host.Failure != null; });
                await Task.Delay(350);
                if (host.Failure != null) throw host.Failure;
                dialog.Activated -= trackActivation;
                Require(unsolicitedActivations == 0, type + " stole focus when WebView2 finished loading");
                Require(host.HiddenBeforeReady.Contains(type), type + " revealed before frontend content was ready");
                Require(dialog.Opacity == 1 && NativeLog.BackdropInitializations == backdropInitializations,
                    type + " rebuilt its background while revealing the first frame");
                for (int pass = 0; pass < 4; pass++) dialog.ApplyNativeWindowChrome();
                Require(NativeLog.BackdropInitializations == backdropInitializations,
                    type + " reinitialized Acrylic on an unchanged window");
                Require(IsAbove(host, dialog), type + " remained above the focused main window");

                dialog.ShowAndActivate();
                await Task.Delay(80);
                Require(Form.ActiveForm == dialog && IsAbove(dialog, host), type + " did not activate on explicit reopening" +
                    " active=" + (Form.ActiveForm == null ? "null" : Form.ActiveForm.Text) + " foreground=" + NativeMethods.GetForegroundWindow() +
                    " dialog=" + dialog.Handle + " above=" + IsAbove(dialog, host) + " cloaked=" + IsCloaked(dialog));
                host.Activate();
                host.BringToFront();
                await Task.Delay(80);
                Require(Form.ActiveForm == host && IsAbove(host, dialog), type + " remained pinned above the main window");

                NativeMethods.SendMessage(dialog.Handle, 0x0112, new IntPtr(0xF020), IntPtr.Zero);
                await Task.Delay(80);
                Require(dialog.Visible && dialog.WindowState == FormWindowState.Minimized &&
                    NativeMethods.IsIconic(dialog.Handle) && host.WindowState == FormWindowState.Normal,
                    type + " did not minimize independently from the main window");
                NativeMethods.SendMessage(dialog.Handle, 0x0112, new IntPtr(0xF120), IntPtr.Zero);
                await Task.Delay(80);
                Require(!NativeMethods.IsIconic(dialog.Handle) && dialog.WindowState == FormWindowState.Normal,
                    type + " did not restore from its taskbar preview");
                host.WindowState = FormWindowState.Minimized;
                await Task.Delay(80);
                Require(dialog.Visible && !NativeMethods.IsIconic(dialog.Handle),
                    type + " minimized together with the main window");
                host.WindowState = FormWindowState.Normal;
                string changedType = type == "monitor-confirm" ? "monitor-report" : "monitor-confirm";
                dialog.ResizeForType(changedType);
                Require(Caption(dialog) == (changedType == "monitor-report" ? "DeskFlow - 一键提单" : "DeskFlow - 是否发现 Bug"),
                    type + " retained its old preview title after switching workflow steps");
                dialog.ResizeForType(type);

                host.Hide();
                Require(dialog.Visible, type + " hid together with the main window");
                host.Show();
                dialog.Hide();
                dialog.Owner = host;
                dialog.TopMost = true;
                dialog.ShowAndActivate();
                Require(dialog.Owner == null && !dialog.TopMost, type + " reuse retained stale ownership/topmost state");
                host.Activate();
                host.BringToFront();
                await Task.Delay(350);
                Require(Form.ActiveForm == host && IsAbove(host, dialog), type + " reuse did not restore normal focus order");
                Require(NativeLog.BackdropInitializations == backdropInitializations && !IsCloaked(dialog) &&
                    (NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE) & 0x00080000) == 0,
                    type + " changed its composition mode while reopening");
                dialog.HideForBackgroundWork();
                Require(!dialog.Visible && dialog.CoreWebView != null, type + " did not hide while keeping its background worker alive");
                await dialog.CoreWebView.ExecuteScriptAsync("setTimeout(function(){window.chrome.webview.postMessage('fixture-background-done')},20)");
                await WaitFor(delegate { return host.BackgroundCompleted.Contains(type); });
                dialog.NotifyContentReady();
                dialog.ShowAndActivate();
                Require(!dialog.Visible, type + " reopened a background submission as an empty window");
                dialog.CloseFromHost();
                Require(!dialog.Visible, type + " close did not synchronously hide the window");
                await WaitFor(delegate { return host.ClosedDialogs.Contains(type); });
                Console.WriteLine("PASS=" + type + ": shared process/icon, distinct preview caption, independent minimize/restore and focus, background hide, no late reopen, synchronous close");
            }
        }
    }

    private static async Task WaitFor(Func<bool> condition)
    {
        for (int attempt = 0; attempt < 200; attempt++)
        {
            if (condition()) return;
            await Task.Delay(50);
        }
        throw new TimeoutException("Dialog lifecycle check timed out");
    }

    private static bool IsAbove(Form upper, Form lower)
    {
        for (IntPtr window = GetTopWindow(IntPtr.Zero); window != IntPtr.Zero; window = GetWindow(window, 2))
        {
            if (window == upper.Handle) return true;
            if (window == lower.Handle) return false;
        }
        return false;
    }

    private static string Caption(Form form)
    {
        System.Text.StringBuilder text = new System.Text.StringBuilder(128);
        GetWindowText(form.Handle, text, text.Capacity);
        return text.ToString();
    }

    private static bool IsCloaked(Form form)
    {
        int cloaked;
        return NativeMethods.DwmGetWindowAttribute(form.Handle, NativeMethods.DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 &&
            (cloaked & 1) != 0;
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
}

namespace DeskFlow.Native
{
    internal sealed class MainForm : Form
    {
        internal readonly HashSet<string> ClosedDialogs = new HashSet<string>();
        internal readonly HashSet<string> HiddenBeforeReady = new HashSet<string>();
        internal readonly HashSet<string> BackgroundCompleted = new HashSet<string>();
        internal readonly List<WebViewDialogForm> Dialogs = new List<WebViewDialogForm>();
        internal Exception Failure;
        private readonly string outputDirectory;
        internal MainForm(string directory)
        {
            outputDirectory = directory;
            Text = "DeskFlow dialog focus test";
            Icon = SystemIcons.Application;
            ClientSize = new Size(600, 420);
        }
        internal bool DialogDevToolsEnabled { get { return false; } }
        internal string DialogDeviceOutputDirectory { get { return outputDirectory; } }
        internal string DialogClipboardImageDirectory { get { return outputDirectory; } }
        internal Rectangle GetClipboardWindowBounds() { return new Rectangle(0, 600, 900, 360); }
        internal Rectangle GetScreenshotWindowBounds() { return SystemInformation.VirtualScreen; }
        internal void OnScreenshotFrameShown(string captureId) { }
        internal void OnDialogWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            string message = args.TryGetWebMessageAsString();
            foreach (WebViewDialogForm dialog in Dialogs)
                if (!dialog.IsDisposed && Object.ReferenceEquals(dialog.CoreWebView, sender))
                {
                    if (message == "fixture-background-done")
                    {
                        BackgroundCompleted.Add(dialog.DialogId);
                        continue;
                    }
                    if (message != "fixture-ready") continue;
                    int cloaked;
                    if (NativeMethods.DwmGetWindowAttribute(dialog.Handle, NativeMethods.DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 &&
                        (cloaked & 1) != 0) HiddenBeforeReady.Add(dialog.DialogId);
                    dialog.NotifyContentReady();
                }
        }
        internal void OnWebViewDialogClosed(WebViewDialogForm dialog) { ClosedDialogs.Add(dialog.DialogId); }
        internal void HandleWebViewDialogFailure(WebViewDialogForm dialog, Exception exception) { Failure = exception; }
    }
    internal static class NativeLog
    {
        internal static int BackdropInitializations;
        internal static void Write(string message)
        {
            if (message.StartsWith("backdrop initialized ")) BackdropInitializations++;
            Console.WriteLine(message);
        }
    }
}

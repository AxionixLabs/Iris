// Compile with WebViewDialogForm.cs, WindowsAcrylicBackdrop.cs and NativeMethods.cs, then pass frontend/dist.
// Uses the real React editor with a synthetic screenshot and an isolated profile.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;

internal static class ScreenshotStartupSmoke
{
    private static int exitCode = 1;

    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (MainForm host = new MainForm())
        {
            host.Shown += async delegate
            {
                try
                {
                    await Run(host, Path.GetFullPath(args[0]));
                    exitCode = 0;
                }
                catch (Exception exception) { Console.Error.WriteLine(exception); }
                finally { host.Close(); }
            };
            Application.Run(host);
        }
        return exitCode;
    }

    private static async Task Run(MainForm host, string frontend)
    {
        CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(
            null, Path.Combine(host.Directory, "profile"));
        using (WebViewDialogForm dialog = new WebViewDialogForm(
            host, environment, frontend, MainForm.Bridge, "screenshot-test", "screenshot"))
        {
            host.Dialog = dialog;
            await dialog.PreloadAsync();
            await WaitFor(host, delegate { return host.RendererReady; });
            Require(!dialog.Visible && dialog.Opacity == 1, "Preload changed the opaque screenshot surface");
            Require(IsCloaked(dialog), "Preload left the screenshot surface uncloaked");
            Require(!IsLayered(dialog), "Preload created a layered screenshot surface");
            IntPtr foregroundAfter = NativeMethods.GetForegroundWindow();
            Require(foregroundAfter != dialog.Handle, "Preload stole foreground focus");
            Require(host.PendingReads == 0, "Preload requested a desktop capture");
            Require(host.HistoryReads == 0, "Preload loaded screenshot history");

            string previous = "";
            foreach (string captureId in new[] { "first", "second", "same-image" })
            {
                host.Pending = MakeCapture(captureId, captureId == "first" ? Color.OrangeRed : Color.DodgerBlue);
                host.Timer.Restart();
                dialog.PrepareScreenshot(captureId);
                int beforeStyle = NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE);
                Require(dialog.Opacity == 1 && IsCloaked(dialog), "Capture exposed an old frame before drawing " + captureId);
                dialog.NotifyContentReady();
                dialog.NotifyScreenshotFrameReady(previous);
                Require(IsCloaked(dialog), "A generic/stale ready notification revealed " + captureId);
                await WaitFor(host, delegate { return host.ShownCapture == captureId; });
                Require(dialog.Visible && dialog.Opacity == 1 && !IsCloaked(dialog), "Painted capture was not revealed");
                Console.WriteLine("layered before=" + ((beforeStyle & 0x00080000) != 0) +
                    " after=" + IsLayered(dialog));
                Require(!IsLayered(dialog), "Screenshot reveal changed the layered window style");
                Require(host.LastCanvasWidth == 1280 && host.LastPixelAlpha == 255,
                    "Window revealed an empty canvas");
                Console.WriteLine("PASS capture=" + captureId + " elapsed_ms=" + host.Timer.ElapsedMilliseconds);
                if (captureId == "first") await CheckSelectionPainting(dialog.CoreWebView);
                dialog.HideForUserSwitch();
                Require(!dialog.Visible && dialog.Opacity == 1 && IsCloaked(dialog), "Closing retained a visible screenshot");
                previous = captureId;
            }
            Require(host.PendingReads == 3 && host.HistoryReads == 3,
                "Capture/history was fetched more than once per screenshot");
            Require(!host.HistoryBeforeFrame, "History work blocked the first frame");
        }

        host.RendererReady = false;
        host.ShownCapture = "";
        using (WebViewDialogForm cold = new WebViewDialogForm(
            host, environment, frontend, MainForm.Bridge, "screenshot-cold-test", "screenshot"))
        {
            host.Dialog = cold;
            host.Pending = MakeCapture("cold", Color.ForestGreen);
            host.Timer.Restart();
            cold.PrepareScreenshot("cold");
            Require(cold.Opacity == 1 && IsCloaked(cold), "Cold capture revealed before loading React");
            await WaitFor(host, delegate { return host.ShownCapture == "cold"; });
            Console.WriteLine("PASS capture-before-preload elapsed_ms=" + host.Timer.ElapsedMilliseconds);
            cold.HideForUserSwitch();
        }
    }

    private static async Task CheckSelectionPainting(CoreWebView2 web)
    {
        await web.ExecuteScriptAsync(@"(()=>{
          window.selectionCanvasResizes=0;
          const canvas=document.querySelector('.screenshot-canvas');
          window.selectionCanvasObserver=new MutationObserver(records=>selectionCanvasResizes+=records.length);
          selectionCanvasObserver.observe(canvas,{attributes:true,attributeFilter:['width','height']});
        })()");
        await Mouse(web, "mouseMoved", 520, 120, false);
        await Mouse(web, "mousePressed", 520, 120, true);
        for (int step = 1; step <= 24; step++)
            await Mouse(web, "mouseMoved", 520 + step * 12, 120 + step * 8, true);
        await Mouse(web, "mouseReleased", 808, 312, false);
        await Task.Delay(100);
        string result = await web.ExecuteScriptAsync(@"(()=>{
          selectionCanvasObserver.disconnect();
          const canvas=document.querySelector('.screenshot-canvas');
          const box=document.querySelector('.screenshot-selection');
          return !!box&&box.getBoundingClientRect().width>200&&selectionCanvasResizes===0&&
            canvas.getContext('2d').getImageData(600,200,1,1).data[3]===255;
        })()");
        Require(result == "true", "Dragging selection resized/cleared the visible canvas or lost its outline");
        Console.WriteLine("PASS selection drag=24 moves, persistent canvas backing surface, opaque painted pixels and outline");
    }

    private static async Task Mouse(CoreWebView2 web, string type, int x, int y, bool pressed)
    {
        await web.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", "{\"type\":\"" + type +
            "\",\"x\":" + x + ",\"y\":" + y + ",\"button\":\"" +
            (type == "mouseMoved" ? "none" : "left") + "\",\"buttons\":" + (pressed ? 1 : 0) +
            ",\"clickCount\":" + (type == "mouseMoved" ? 0 : 1) + "}");
    }

    private static Dictionary<string, object> MakeCapture(string captureId, Color color)
    {
        using (Bitmap image = new Bitmap(1280, 720))
        using (Graphics graphics = Graphics.FromImage(image))
        using (MemoryStream stream = new MemoryStream())
        {
            graphics.Clear(color);
            image.Save(stream, ImageFormat.Png);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "capture_id", captureId }, { "width", 1280 }, { "height", 720 },
                { "data", "data:image/png;base64," + Convert.ToBase64String(stream.ToArray()) }
            };
        }
    }

    private static async Task WaitFor(MainForm host, Func<bool> condition)
    {
        for (int attempt = 0; attempt < 200; attempt++)
        {
            if (host.Failure != null) throw host.Failure;
            if (condition()) return;
            await Task.Delay(50);
        }
        throw new TimeoutException("Screenshot startup check timed out");
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }

    internal static bool IsLayered(WebViewDialogForm dialog)
    {
        return (NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE) & 0x00080000) != 0;
    }

    internal static bool IsCloaked(WebViewDialogForm dialog)
    {
        int value;
        return NativeMethods.DwmGetWindowAttribute(dialog.Handle, NativeMethods.DWMWA_CLOAKED,
            out value, sizeof(int)) == 0 && value != 0;
    }
}

namespace DeskFlow.Native
{
    internal sealed class MainForm : Form
    {
        internal const string Bridge = @"(function(){
var sequence=0,pending={};
window.deskflowNative={api:new Proxy({}, {get:function(_,method){if(method==='then')return undefined;return function(){
return new Promise(function(resolve){var id=String(++sequence);pending[id]=resolve;
window.chrome.webview.postMessage({kind:'rpc',id:id,method:String(method)});});};}})};
window.chrome.webview.addEventListener('message',function(e){var m=e.data;if(pending[m.id]){pending[m.id](m.result);delete pending[m.id];}});
})();";
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };
        internal readonly string Directory = Path.Combine(Path.GetTempPath(), "DeskFlow.ScreenshotStartup." + Guid.NewGuid().ToString("N"));
        internal readonly Stopwatch Timer = new Stopwatch();
        internal WebViewDialogForm Dialog;
        internal Dictionary<string, object> Pending;
        internal bool RendererReady;
        internal string ShownCapture = "";
        internal int PendingReads;
        internal int HistoryReads;
        internal bool HistoryBeforeFrame;
        private string receivedFrameId = "";
        internal int LastCanvasWidth;
        internal int LastPixelAlpha;
        internal Exception Failure;
        internal MainForm() { Text = "DeskFlow screenshot startup test"; ClientSize = new Size(500, 300); System.IO.Directory.CreateDirectory(Directory); }
        internal bool DialogDevToolsEnabled { get { return false; } }
        internal string DialogDeviceOutputDirectory { get { return Directory; } }
        internal string DialogClipboardImageDirectory { get { return Directory; } }
        internal Rectangle GetScreenshotWindowBounds() { return new Rectangle(0, 0, 1280, 720); }
        internal Rectangle GetClipboardWindowBounds() { return new Rectangle(0, 0, 800, 360); }
        internal void OnScreenshotFrameShown(string captureId) { ShownCapture = captureId; Timer.Stop(); }
        internal void OnWebViewDialogClosed(WebViewDialogForm dialog) { }
        internal void HandleWebViewDialogFailure(WebViewDialogForm dialog, Exception exception) { Failure = exception; }

        internal async void OnDialogWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                Dictionary<string, object> message = serializer.DeserializeObject(args.WebMessageAsJson) as Dictionary<string, object>;
                if (message == null) return;
                string kind = Convert.ToString(message["kind"]);
                if (kind == "screenshot-renderer-ready")
                {
                    RendererReady = true;
                    Dialog.NotifyScreenshotPageReady();
                }
                else if (kind == "screenshot-frame-ready")
                {
                    receivedFrameId = Convert.ToString(message["capture_id"]);
                    if (!ScreenshotStartupSmoke.IsCloaked(Dialog)) throw new Exception("Native window revealed before the painted-frame handshake");
                    CoreWebView2 source = (CoreWebView2)sender;
                    string value = await source.ExecuteScriptAsync("(()=>{const c=document.querySelector('canvas.screenshot-canvas');return {width:c?.width,alpha:c?.getContext('2d').getImageData(40,40,1,1).data[3]}})()");
                    Dictionary<string, object> canvas = (Dictionary<string, object>)serializer.DeserializeObject(value);
                    LastCanvasWidth = Convert.ToInt32(canvas["width"]);
                    LastPixelAlpha = Convert.ToInt32(canvas["alpha"]);
                    Dialog.NotifyScreenshotFrameReady(Convert.ToString(message["capture_id"]));
                }
                else if (kind == "screenshot-frame-failed") throw new Exception("Synthetic screenshot failed to decode");
                else if (kind == "rpc")
                {
                    string method = Convert.ToString(message["method"]);
                    object result = null;
                    if (method == "get_pending_screenshot") { PendingReads++; result = Pending; }
                    else if (method == "get_screenshot_history")
                    {
                        HistoryReads++;
                        if (receivedFrameId != Convert.ToString(Pending["capture_id"])) HistoryBeforeFrame = true;
                        result = new object[0];
                    }
                    else if (method == "get_webview_dialog_context") result = new Dictionary<string, object> { { "ok", true } };
                    ((CoreWebView2)sender).PostWebMessageAsJson(serializer.Serialize(new Dictionary<string, object>
                    { { "id", message["id"] }, { "result", result } }));
                }
            }
            catch (Exception exception) { Failure = exception; }
        }
    }
    internal static class NativeLog
    {
        internal static void Write(string message) { Console.WriteLine(message); }
    }
}

// Compile with WebViewDialogForm.cs, WindowsAcrylicBackdrop.cs and NativeMethods.cs, then pass frontend/dist.
// Uses the real React editor with a synthetic screenshot and an isolated profile.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Linq;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;

internal static class ScreenshotStartupSmoke
{
    private static int exitCode = 1;
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window,IntPtr dc);
    [DllImport("gdi32.dll")] private static extern uint GetPixel(IntPtr dc,int x,int y);

    [STAThread]
    private static int Main(string[] args)
    {
        NativeMethods.SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (MainForm host = new MainForm(Path.GetFullPath(args[1]),args.Length>2?args[2]:"classic",args.Length>3?args[3]:"dark"))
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
            using (var audit = new ScreenshotWindowAudit(dialog))
            {

                string previous = "";
                foreach (string captureId in new[] { "first", "second", "same-image" })
                {
                    using (ScreenshotCapture capture = MakeCapture(captureId, captureId == "first" ? Color.OrangeRed : Color.DodgerBlue))
                    {
                        host.Pending = capture.Metadata();
                        host.PendingEncoding = new TaskCompletionSource<Dictionary<string, object>>();
                        host.Timer.Restart();
                        dialog.PrepareScreenshot(captureId, capture);
                        int beforeStyle = NativeMethods.GetWindowLong(dialog.Handle, NativeMethods.GWL_EXSTYLE);
                        Require(dialog.Opacity == 1 && !IsCloaked(dialog), "Native bitmap was not revealed before encoding " + captureId);
                        ScreenshotPreviewControl preview = dialog.Controls.OfType<ScreenshotPreviewControl>().Single();
                        Require(preview.Visible && !host.Pending.ContainsKey("data"), "PNG was required for the native first frame");
                        using (var frames = new ScreenshotFrameAudit(preview, captureId == "first" ? Color.OrangeRed : Color.DodgerBlue))
                        {
                            await CheckBitmapPreview(preview, captureId == "first" ? Color.OrangeRed : Color.DodgerBlue);
                            dialog.NotifyContentReady();
                            dialog.NotifyScreenshotFrameReady(previous);
                            Require(preview.Visible, "A generic/stale notification removed the bitmap preview " + captureId);
                            if (captureId == "first")
                            {
                                frames.Phase = "native selection";
                                PreviewMouse(preview, "OnMouseDown", 400, 180);
                                PreviewMouse(preview, "OnMouseMove", 700, 390);
                            }
                            frames.Phase = "PNG/browser rendering";
                            host.PendingEncoding.SetResult(await capture.EncodePngAsync());
                            if (captureId == "first")
                            {
                                await WaitFor(host, delegate { return host.FrameReceived == captureId; });
                                Require(preview.Visible && preview.Dragging, "Renderer interrupted a native selection drag");
                                frames.Phase = "selection handoff";
                                PreviewMouse(preview, "OnMouseUp", 700, 390);
                            }
                            await WaitFor(host, delegate { return host.ShownCapture == captureId; });
                            Require(!preview.Visible, "Bitmap preview covered the ready editor");
                            frames.Phase = "editor";
                            Require(dialog.Visible && dialog.Opacity == 1 && !IsCloaked(dialog), "Painted capture was not revealed");
                            Console.WriteLine("layered before=" + ((beforeStyle & 0x00080000) != 0) +
                                " after=" + IsLayered(dialog));
                            Require(!IsLayered(dialog), "Screenshot reveal changed the layered window style");
                            Require(audit.LateStyleChanges == 0, "Screenshot composition style changed after uncloaking: " + audit.LastChange);
                            Require(host.LastCanvasWidth == 1280 && host.LastPixelAlpha == 255,
                                "Window revealed an empty canvas");
                            await CheckPresentedPixels(host,dialog);
                            frames.Verify();
                            Console.WriteLine("PASS capture=" + captureId + " elapsed_ms=" + host.Timer.ElapsedMilliseconds);
                            if (captureId == "first") await CheckSelectionPainting(dialog.CoreWebView);
                            dialog.HideForUserSwitch();
                            Require(!dialog.Visible && dialog.Opacity == 1 && IsCloaked(dialog), "Closing retained a visible screenshot");
                            previous = captureId;
                        }
                    }
                }
                Require(host.PendingReads == 3 && host.HistoryReads == 3,
                    "Capture/history was fetched more than once per screenshot");
                Require(!host.HistoryBeforeFrame, "History work blocked the first frame");
            }
        }

        host.RendererReady = false;
        host.ShownCapture = "";
        using (WebViewDialogForm cold = new WebViewDialogForm(
            host, environment, frontend, MainForm.Bridge, "screenshot-cold-test", "screenshot"))
        {
            host.Dialog = cold;
            using (ScreenshotCapture capture = MakeCapture("cold", Color.ForestGreen))
            {
                host.Pending = capture.Metadata();
                host.PendingEncoding = new TaskCompletionSource<Dictionary<string, object>>();
                host.Timer.Restart();
                cold.PrepareScreenshot("cold", capture);
                Require(cold.Opacity == 1 && !IsCloaked(cold), "Cold bitmap waited for React initialization");
                Require(cold.Controls.OfType<ScreenshotPreviewControl>().Single().Visible, "Cold capture has no native bitmap");
                host.PendingEncoding.SetResult(await capture.EncodePngAsync());
                await WaitFor(host, delegate { return host.ShownCapture == "cold"; });
                await CheckPresentedPixels(host,cold);
                Console.WriteLine("PASS capture-before-preload elapsed_ms=" + host.Timer.ElapsedMilliseconds);
                cold.HideForUserSwitch();
            }
        }
    }

    private static void PreviewMouse(ScreenshotPreviewControl preview, string method, int x, int y)
    {
        typeof(ScreenshotPreviewControl).GetMethod(method, BindingFlags.Instance | BindingFlags.NonPublic)
            .Invoke(preview, new object[] { new MouseEventArgs(MouseButtons.Left, 1, x, y, 0) });
    }

    private sealed class ScreenshotFrameAudit : IDisposable
    {
        private readonly System.Threading.Thread worker;
        private volatile bool finished;
        private string failure;
        private int samples;
        internal volatile string Phase = "native bitmap";
        internal ScreenshotFrameAudit(Control preview, Color source)
        {
            Point sample = preview.PointToScreen(new Point(1100, 500));
            Color dim = ((ScreenshotPreviewControl)preview).Dim;
            int[] expected = { (source.R*(255-dim.A)+dim.R*dim.A)/255,
                (source.G*(255-dim.A)+dim.G*dim.A)/255, (source.B*(255-dim.A)+dim.B*dim.A)/255 };
            worker = new System.Threading.Thread(delegate()
            {
                try
                {
                    while (!finished)
                    {
                        IntPtr dc = GetDC(IntPtr.Zero);
                        uint pixel;
                        try { pixel = GetPixel(dc,sample.X,sample.Y); } finally { ReleaseDC(IntPtr.Zero,dc); }
                        if (Math.Abs((int)(pixel&255)-expected[0])>4 || Math.Abs((int)((pixel>>8)&255)-expected[1])>4 ||
                            Math.Abs((int)((pixel>>16)&255)-expected[2])>4)
                            if (failure == null) failure = "Unexpected screen pixel through " + Phase + ": " + pixel.ToString("X") +
                                " sample=" + samples + " expected=" + String.Join(",",expected);
                        samples++;
                        System.Threading.Thread.Sleep(2);
                    }
                }
                catch (Exception exception) { failure = exception.ToString(); }
            });
            worker.IsBackground = true;
            worker.Start();
        }
        public void Dispose() { finished = true; worker.Join(1000); }
        internal void Verify()
        {
            Dispose();
            Require(failure == null && samples > 0, failure ?? "No handoff screen samples were recorded");
            Console.WriteLine("PASS continuous bitmap/PNG/selection/browser handoff: " + samples + " screen samples");
        }
    }

    private static async Task CheckBitmapPreview(ScreenshotPreviewControl preview, Color source)
    {
        Point sample = preview.PointToScreen(new Point(1100, 500));
        for (int frame = 0; frame < 6; frame++)
        {
            IntPtr dc = GetDC(IntPtr.Zero);
            uint pixel;
            try { pixel = GetPixel(dc, sample.X, sample.Y); } finally { ReleaseDC(IntPtr.Zero, dc); }
            Color dim = preview.Dim;
            int[] expected = { (source.R * (255-dim.A) + dim.R*dim.A)/255,
                (source.G * (255-dim.A) + dim.G*dim.A)/255, (source.B * (255-dim.A) + dim.B*dim.A)/255 };
            Require(Math.Abs((int)(pixel&255)-expected[0])<=4 && Math.Abs((int)((pixel>>8)&255)-expected[1])<=4 &&
                Math.Abs((int)((pixel>>16)&255)-expected[2])<=4, "Native bitmap preview differs before PNG delivery: " + pixel.ToString("X"));
            await Task.Delay(8);
        }
        Console.WriteLine("PASS native first frame: bitmap visible before PNG delivery, sampled immediately and during encoding wait");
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

    private static async Task CheckPresentedPixels(MainForm host,WebViewDialogForm dialog)
    {
        // The history panel covers the top-left corner. Sample bare canvas
        // away from history, hints and selection tools on this solid fixture.
        Point sample=dialog.PointToScreen(new Point(1100,500));
        for(int frame=0;frame<6;frame++)
        {
            IntPtr dc=GetDC(IntPtr.Zero);
            uint actual;
            try{actual=GetPixel(dc,sample.X,sample.Y);}finally{ReleaseDC(IntPtr.Zero,dc);}
            int red=(int)(actual&255),green=(int)((actual>>8)&255),blue=(int)((actual>>16)&255);
            Require(Math.Abs(red-host.LastPixelRed)<=4&&Math.Abs(green-host.LastPixelGreen)<=4&&Math.Abs(blue-host.LastPixelBlue)<=4,
                "Presented screenshot differs from the painted canvas: "+red+","+green+","+blue+
                " expected "+host.LastPixelRed+","+host.LastPixelGreen+","+host.LastPixelBlue);
            await Task.Delay(16);
        }
        Console.WriteLine("PASS native presentation: six screen pixel samples match the painted screenshot");
    }

    private static async Task Mouse(CoreWebView2 web, string type, int x, int y, bool pressed)
    {
        await web.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", "{\"type\":\"" + type +
            "\",\"x\":" + x + ",\"y\":" + y + ",\"button\":\"" +
            (type == "mouseMoved" ? "none" : "left") + "\",\"buttons\":" + (pressed ? 1 : 0) +
            ",\"clickCount\":" + (type == "mouseMoved" ? 0 : 1) + "}");
    }

    private static ScreenshotCapture MakeCapture(string captureId, Color color)
    {
        Bitmap image = new Bitmap(1280, 720);
        using (Graphics graphics = Graphics.FromImage(image))
        {
            graphics.Clear(color);
        }
        return new ScreenshotCapture(image, new Rectangle(0, 0, 1280, 720), 1, captureId);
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

    private sealed class ScreenshotWindowAudit : NativeWindow, IDisposable
    {
        private readonly WebViewDialogForm dialog;
        internal int LateStyleChanges;
        internal string LastChange;
        [StructLayout(LayoutKind.Sequential)] private struct Styles { internal int Old; internal int New; }
        internal ScreenshotWindowAudit(WebViewDialogForm value) { dialog=value;AssignHandle(value.Handle); }
        protected override void WndProc(ref Message message)
        {
            if(message.Msg==0x007D && message.WParam.ToInt32()==NativeMethods.GWL_EXSTYLE &&
                dialog.Visible && !IsCloaked(dialog))
            {
                Styles styles=(Styles)Marshal.PtrToStructure(message.LParam,typeof(Styles));
                if(((styles.Old^styles.New)&(0x08000000|0x00080000|0x02000000))!=0)
                {LateStyleChanges++;LastChange=styles.Old.ToString("X")+" -> "+styles.New.ToString("X");}
            }
            base.WndProc(ref message);
        }
        public void Dispose(){ReleaseHandle();}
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
        internal TaskCompletionSource<Dictionary<string, object>> PendingEncoding;
        internal string FrameReceived = "";
        internal bool RendererReady;
        internal string ShownCapture = "";
        internal int PendingReads;
        internal int HistoryReads;
        internal bool HistoryBeforeFrame;
        private string receivedFrameId = "";
        internal int LastCanvasWidth;
        internal int LastPixelAlpha;
        internal int LastPixelRed,LastPixelGreen,LastPixelBlue;
        internal Exception Failure;
        private readonly object themeCatalog;
        private readonly string themeId;
        private readonly string themeTone;
        internal MainForm(string cache,string theme,string tone) { ThemeCacheDirectory=cache;themeId=theme;themeTone=tone;themeCatalog=serializer.DeserializeObject(File.ReadAllText(Path.Combine(cache,"catalog.json")));Text = "DeskFlow screenshot startup test"; ClientSize = new Size(500, 300); System.IO.Directory.CreateDirectory(Directory); }
        internal string ThemeCacheDirectory {get;private set;}
        internal bool ThemeDarkMode {get{return themeTone=="dark";}}
        internal bool UsesOpaqueTheme {get{return false;}}
        internal Color ThemeWindowColor {get{return Color.FromArgb(16,19,30);}}
        internal uint ThemeAcrylicTint {get{return 0x9910131e;}}
        internal static void ApplyThemeMode(IntPtr window,bool dark){}
        internal static void ApplyOpaqueWindowCorners(IntPtr window,bool rounded){}
        internal bool DialogDevToolsEnabled { get { return false; } }
        internal string DialogDeviceOutputDirectory { get { return Directory; } }
        internal string DialogClipboardImageDirectory { get { return Directory; } }
        internal Rectangle GetScreenshotWindowBounds() { return new Rectangle(0, 0, 1280, 720); }
        internal Rectangle GetClipboardWindowBounds() { return new Rectangle(0, 0, 800, 360); }
        internal void OnScreenshotFrameShown(string captureId) { ShownCapture = captureId; Timer.Stop(); }
        internal void OnScreenshotPreviewShown(string captureId) { Console.WriteLine("Native bitmap shown " + captureId); }
        internal object CloseScreenshot(bool force) { Dialog.HideForUserSwitch(); return null; }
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
                    Dialog.NotifyScreenshotPageReady(message.ContainsKey("capture_dim") ? message["capture_dim"] as object[] : null);
                }
                else if (kind == "screenshot-frame-ready")
                {
                    receivedFrameId = Convert.ToString(message["capture_id"]);
                    FrameReceived = receivedFrameId;
                    if (!Dialog.Controls.OfType<ScreenshotPreviewControl>().Single().Visible)
                        throw new Exception("Native bitmap disappeared before the painted-frame handshake");
                    CoreWebView2 source = (CoreWebView2)sender;
                    string value = await source.ExecuteScriptAsync("(()=>{const c=document.querySelector('canvas.screenshot-canvas'),pixel=c?.getContext('2d').getImageData(40,40,1,1).data;return {width:c?.width,alpha:pixel?.[3],red:pixel?.[0],green:pixel?.[1],blue:pixel?.[2]}})()");
                    Dictionary<string, object> canvas = (Dictionary<string, object>)serializer.DeserializeObject(value);
                    LastCanvasWidth = Convert.ToInt32(canvas["width"]);
                    LastPixelAlpha = Convert.ToInt32(canvas["alpha"]);
                    LastPixelRed=Convert.ToInt32(canvas["red"]);LastPixelGreen=Convert.ToInt32(canvas["green"]);LastPixelBlue=Convert.ToInt32(canvas["blue"]);
                    Dialog.NotifyScreenshotFrameReady(Convert.ToString(message["capture_id"]));
                }
                else if (kind == "screenshot-preview-selection-ready")
                    Dialog.NotifyScreenshotPreviewSelectionReady(Convert.ToString(message["capture_id"]));
                else if (kind == "screenshot-frame-failed") throw new Exception("Synthetic screenshot failed to decode");
                else if (kind == "rpc")
                {
                    string method = Convert.ToString(message["method"]);
                    object result = null;
                    if (method == "get_pending_screenshot") { PendingReads++; result = await PendingEncoding.Task; }
                    else if (method == "get_theme_packages") result=themeCatalog;
                    else if (method == "get_config") result=new Dictionary<string,object>{{"theme",themeTone},{"scene_theme",themeId=="classic"?"none":themeId}};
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

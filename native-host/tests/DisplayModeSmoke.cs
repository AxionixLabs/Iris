// Compile alongside native host sources; uses a temporary profile and no devices.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")]
    private static extern bool BitBlt(IntPtr destination, int x, int y, int width, int height, IntPtr source, int sourceX, int sourceY, uint operation);
    [STAThread]
    private static int Main(string[] args)
    {
        if(args.Contains("--theme-catalog-only")) { ThemePackageCatalogSmoke.Run(); return 0; }
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.DisplayMode." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(root, "user"));
        File.WriteAllText(Path.Combine(root, "user", "config.json"), "{\"separate_screen_mode\":false,\"visual_mode\":\"liquid-glass\",\"window_opacity\":0.7,\"scene_theme\":\"" +
            (args.Contains("--coastal-only") ? "coast" : "none") + "\"}");
        NativeLog.Configure(root);
        Application.EnableVisualStyles();
        int result = 1;
        using (MainForm form = new MainForm(true, false, false, new IsolatedPlatform(root)))
        using (Timer timer = new Timer { Interval = 100 })
        {
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            form.Shown += delegate { timer.Start(); };
            timer.Tick += async delegate
            {
                if (!(bool)Get(form, "ready"))
                {
                    if (DateTime.UtcNow < deadline) return;
                    timer.Stop(); Console.Error.WriteLine("WebView startup timed out"); form.QuitApplication(); return;
                }
                timer.Stop();
                try
                {
                    ThemePackageCatalogSmoke.Run();
                    if (args.Contains("--screenshot-startup-only")) await CheckScreenshotReuse(form);
                    else if (args.Contains("--theme-system-only")) await RunThemeSystem(form);
                    else if (args.Contains("--coastal-only")) await RunCoastalTheme(form);
                    else if (args.Contains("--screenshot-toolbar-only")) await RunScreenshotToolbarTheme(form);
                    else if (args.Contains("--records-only")) await RunRecordWindows(form);
                    else await Run(form, !args.Contains("--skip-screen-capture"));
                    result = 0;
                }
                catch (Exception exception) { Console.Error.WriteLine(exception); }
                finally { form.QuitApplication(); }
            };
            Application.Run(form);
        }
        if (result == 0) { try { Directory.Delete(root, true); } catch { } }
        else Console.Error.WriteLine("Failure logs: " + root);
        return result;
    }

    private static async Task Run(MainForm form, bool captureScreen)
    {
        WebView2 view = (WebView2)Get(form, "browser");
        CoreWebView2 web = view.CoreWebView2;
        await Task.Delay(1200);
        await Click(web, "设置");
        await Click(web, "外观与字体");
        await CheckNormal(web, view, form);
        await RequireJs(web, @"(async()=>{
          const api=deskflowNative.api,original=await api.get_config();
          if(original.visual_mode!=='normal'||original.window_opacity!==0.7)throw Error('Legacy settings not migrated');
          const apply=async patch=>{
            const expected=await api.save_config(patch);
            if(expected.visual_mode!=='normal'||expected.window_opacity!==(patch.window_opacity??0.8))throw Error('Legacy mode accepted');
            for(let attempt=0;attempt<100;attempt++){
              const shell=document.querySelector('.app-shell');
              if(shell?.classList.contains('theme-'+expected.theme)&&shell.dataset.themeAccent==='#DE7622'){
                await new Promise(resolve=>setTimeout(resolve,200));return;
              }
              await new Promise(resolve=>setTimeout(resolve,50));
            }
            throw Error('Config did not reach rendered UI');
          };
          const colors=()=>[...document.querySelectorAll('.app-shell *')]
            .filter(e=>!e.closest('svg,.primary,.toast,script,style')&&[...e.childNodes].some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()))
            .map(e=>{const s=getComputedStyle(e);return [e.tagName,e.className,s.color,s.webkitTextFillColor]});
          try{
            for(const theme of ['dark','light']){
              await apply({visual_mode:'liquid-glass',window_opacity:0.8,theme,theme_accent:'#813C85'});
              const first=colors(),icon=getComputedStyle(document.querySelector('.settings-category>svg')).color;
              await apply({theme_accent:'#F596AA'});
              const second=colors(),nextIcon=getComputedStyle(document.querySelector('.settings-category>svg')).color;
              if(JSON.stringify(first)!==JSON.stringify(second))throw Error('Text color changed with accent: '+theme);
              if(icon!==nextIcon)throw Error('Obsolete accent changed package icon color: '+theme);
              if(document.querySelector('.theme-transition-layer'))throw Error('Config synchronization unexpectedly animated the theme');
            }
            return true;
          }finally{await apply({theme:original.theme,theme_accent:original.theme_accent,window_opacity:original.window_opacity})}
        })()", "legacy config maps to static mode; text stays neutral and icons use accents in both themes");
        await CheckThemeTransition(web, form);
        await CheckNormal(web, view, form);
        await Capture(web, "appearance-static-dark.png");
        await CaptureNativeWindow(form, "native-acrylic-dark.png");
        System.Drawing.Size originalSize = form.Size;
        form.Size = new System.Drawing.Size(740, 700);
        await Task.Delay(150);
        await RequireJs(web, "(()=>{const e=document.querySelector('.main');return e.scrollWidth<=e.clientWidth+1})()", "static appearance fits a narrow window");
        form.Size = originalSize;

        form.ShowClipboardWindow();
        form.OpenWebViewDialog("monitor-report", new Dictionary<string, object> { { "session", new Dictionary<string, object> {
            { "screenshot_only", true }, { "active", false }, { "pending", false }, { "device", "" },
            { "device_name", "" }, { "path", "" }, { "session_path", "" }, { "session_id", "smoke" },
            { "started_at", "" }, { "duration_seconds", 0 }, { "segment_seconds", 0 }, { "segment_count", 0 }
        } } });
        await Task.Delay(1800);
        WebViewDialogForm[] dialogs = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.ToArray();
        Require(dialogs.Length >= 2, "independent dialogs did not open");
        foreach (WebViewDialogForm dialog in dialogs)
            if (dialog.CoreWebView != null && dialog.DialogType != "screenshot") await RequireJs(dialog.CoreWebView,
                "!document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas')&&[...document.querySelectorAll('*')].every(e=>getComputedStyle(e).backdropFilter==='none')",
                "independent " + dialog.DialogType + " uses static surfaces");
        await web.ExecuteScriptAsync("deskflowNative.api.save_config({visual_mode:'liquid-glass',theme:'light'})");
        await Task.Delay(300);
        await CheckNormal(web, view, form);
        await CaptureNativeWindow(form, "native-acrylic-light.png");
        foreach (WebViewDialogForm dialog in dialogs)
            if (dialog.CoreWebView != null) await RequireJs(dialog.CoreWebView,
                "!document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas')", "legacy mode cannot enable glass in " + dialog.DialogType);
        foreach (WebViewDialogForm dialog in dialogs.Where(dialog => dialog.DialogType != "screenshot"))
            form.CloseWebViewDialog(dialog.DialogId, new Dictionary<string, object> { { "action", "cancelled" } });
        if (captureScreen)
            await CheckScreenshotReuse(form);
        else Console.WriteLine("SKIP actual desktop capture (explicit --skip-screen-capture)");
        web.Reload();
        await Task.Delay(1500);
        await CheckNormal(web, view, form);
        await RequireJs(web, "document.querySelector('.app-shell.theme-light')", "theme survives reload after legacy mode migration");
        await CheckWorkflowDialogs(form, web);
        await RunScreenshotToolbarTheme(form);
        Console.WriteLine("PASS native Acrylic with transparent WebView and shell; no liquid renderer; legacy config migration; themes/accents; narrow layout; clipboard/submission/screenshot windows; reload");
    }

    private static async Task CheckThemeTransition(CoreWebView2 web, MainForm form)
    {
        foreach (string accent in new[] { "#F596AA", "#813C85" })
        {
            await web.ExecuteScriptAsync("deskflowNative.api.save_config({theme_accent:'" + accent + "'})");
            await Task.Delay(100);
            foreach (string theme in new[] { "light", "dark" })
            {
                await RequireJs(web, @"(async()=>{
                  const next='" + theme + @"',previous=next==='light'?'dark':'light';
                  const root=document.querySelector('.app-shell:not(.dialog-shell)');
                  const buttons=[...root.querySelectorAll('.theme-switch[aria-label=主题] button')];
                  const current=buttons.find(e=>e.classList.contains('active'));
                  current.click();
                  if(document.querySelector('.theme-transition-layer'))throw Error('Same theme animated');
                  const main=root.querySelector('.main');main.scrollTop=64;
                  const scroll=main.scrollTop;
                  const button=buttons.find(e=>e.textContent.trim()===(next==='light'?'亮色':'暗色'));
                  button.focus();button.click();
                  const layer=document.querySelector('.theme-transition-layer');
                  if(!layer||!layer.inert||layer.getAttribute('aria-hidden')!=='true')throw Error('Missing inert outgoing theme');
                  const mirror=layer.querySelector('.app-shell');
                  if(!root.classList.contains('theme-'+next)||!mirror.classList.contains('theme-'+previous))throw Error('Wrong theme in live/copy roots');
                  if(mirror.dataset.themeAccent!=='#DE7622')throw Error('Lost accent');
                  if(layer.querySelector('[id]'))throw Error('Duplicate IDs in transition copy');
                  if(mirror.querySelector('.main').scrollTop!==scroll||main.scrollTop!==scroll)throw Error('Scroll position changed');
                  const rect=root.getBoundingClientRect(),copyRect=mirror.getBoundingClientRect();
                  if(Math.abs(rect.width-copyRect.width)>1||Math.abs(rect.height-copyRect.height)>1)throw Error('Copy changed shell geometry');
                  if(document.activeElement!==button)throw Error('Transition stole keyboard focus');
                  const animation=layer.getAnimations().find(a=>a.animationName==='deskflow-theme-reveal');
                  if(!animation||animation.effect.getTiming().duration!==700)throw Error('Missing 700ms circular animation');
                  animation.pause();animation.currentTime=180;
                  const style=getComputedStyle(layer),radius=parseFloat(style.getPropertyValue('--df-theme-reveal-radius'));
                  if(!(radius>0)||style.maskImage==='none')throw Error('Reveal mask did not progress');
                  const origin=next==='light'?'100%':'0%';
                  if(style.getPropertyValue('--df-theme-reveal-x').trim()!==origin)throw Error('Wrong reveal origin');
                  buttons.find(e=>e!==button).click();
                  if(document.querySelectorAll('.theme-transition-layer').length!==1||!root.classList.contains('theme-'+next))throw Error('Rapid click overlapped transitions');
                  layer.dispatchEvent(new AnimationEvent('animationend',{animationName:'unrelated'}));
                  mirror.dispatchEvent(new AnimationEvent('animationend',{animationName:'deskflow-theme-reveal',bubbles:true}));
                  await Promise.resolve();
                  if(!layer.isConnected)throw Error('Unrelated animation removed the transition');
                  window.__themeSmoke={layer,animation,button,root,scroll};
                  return true;
                })()", "theme transition start, geometry, scroll, focus, mask and repeated click in " + theme + "/" + accent);
                await Capture(web, "theme-transition-" + theme + "-" + accent.Substring(1) + ".png");
                await RequireJs(web, @"(async()=>{
                  const {animation,root,scroll}=window.__themeSmoke;animation.play();
                  const deadline=Date.now()+2000;
                  while(document.querySelector('.theme-transition-layer')&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
                  if(document.querySelector('.theme-transition-layer'))throw Error('Transition leaked');
                  if(root.querySelector('.main').scrollTop!==scroll)throw Error('Scroll jumped after transition');
                  const config=await deskflowNative.api.get_config();
                  if(config.theme!=='" + theme + @"')throw Error('Theme was not saved');
                  delete window.__themeSmoke;
                  return true;
                })()", "theme transition finishes and persists in " + theme + "/" + accent);
            }
        }
        System.Drawing.Size originalSize = form.Size;
        form.Size = new System.Drawing.Size(740, 700);
        await Task.Delay(100);
        await RequireJs(web, @"(async()=>{
          for(const mode of ['cancel','timeout']){
            const root=document.querySelector('.app-shell:not(.dialog-shell)'),main=root.querySelector('.main');
            main.scrollTop=64;
            const scroll=main.scrollTop;if(!scroll)throw Error('Narrow fixture did not scroll');
            const next=mode==='cancel'?'light':'dark';
            [...root.querySelectorAll('.theme-switch[aria-label=主题] button')].find(e=>e.textContent.trim()===(next==='light'?'亮色':'暗色')).click();
            const layer=document.querySelector('.theme-transition-layer'),copy=layer?.querySelector('.main');
            if(!copy||copy.scrollTop!==scroll)throw Error('Narrow transition lost scroll');
            const animation=layer.getAnimations().find(a=>a.animationName==='deskflow-theme-reveal');
            animation.pause();animation.currentTime=180;
            if(mode==='cancel')animation.cancel();
            const start=performance.now();
            while(document.querySelector('.theme-transition-layer')&&performance.now()-start<1800)await new Promise(r=>setTimeout(r,20));
            if(document.querySelector('.theme-transition-layer')||main.scrollTop!==scroll)throw Error(mode+' failed to clean up or preserve scroll');
            if(mode==='timeout'&&performance.now()-start<600)throw Error('Paused transition did not exercise timeout');
            await new Promise(r=>setTimeout(r,50));
          }
          return true;
        })()", "narrow window retains nonzero scroll and cleans up cancelled and timed-out transitions");
        form.Size = originalSize;
        await web.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia", "{\"features\":[{\"name\":\"prefers-reduced-motion\",\"value\":\"reduce\"}]}");
        await RequireJs(web, @"(async()=>{
              if(!matchMedia('(prefers-reduced-motion: reduce)').matches)throw Error('Reduced motion not emulated');
              for(const theme of ['light','dark']){
                const root=document.querySelector('.app-shell:not(.dialog-shell)');
                [...root.querySelectorAll('.theme-switch[aria-label=主题] button')].find(e=>e.textContent.trim()===(theme==='light'?'亮色':'暗色')).click();
                if(document.querySelector('.theme-transition-layer')||!root.classList.contains('theme-'+theme))throw Error('Reduced motion did not switch immediately');
                for(let i=0;i<50;i++){if((await deskflowNative.api.get_config()).theme===theme)break;await new Promise(r=>setTimeout(r,20))}
                await new Promise(r=>setTimeout(r,50));
              }
              return true;
            })()", "reduced motion switches immediately without a transition layer");
        await web.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia", "{\"features\":[]}");
        Console.WriteLine("PASS theme animation: 2 directions x 2 accents, 700ms circular mask, geometry, nonzero narrow scroll, focus, repeated click, finish/cancel/timeout cleanup, persisted config and reduced motion");
    }

    private static async Task CheckScreenshotReuse(MainForm form)
    {
        WebViewDialogForm screenshot = null;
        string previousCaptureId = "";
        for (int capture = 1; capture <= 3; capture++)
        {
            int logStart = File.ReadAllLines(NativeLog.PathName).Length;
            NativeMethods.SendMessage(form.Handle, NativeMethods.WM_HOTKEY, new IntPtr(101), IntPtr.Zero);
            WebViewDialogForm[] windows = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs"))
                .Values.Where(dialog => dialog.DialogType == "screenshot").ToArray();
            Require(windows.Length == 1, "Screenshot hotkey created " + windows.Length + " windows on capture " + capture);
            Require(screenshot == null || ReferenceEquals(screenshot, windows[0]), "Screenshot hotkey replaced the cached window");
            screenshot = windows[0];
            string captureId = Convert.ToString(form.GetPendingScreenshot()["capture_id"]);
            Require(captureId != previousCaptureId, "Screenshot hotkey reused a stale capture");
            Stopwatch startup = (Stopwatch)Get(form, "screenshotStartupTimer");
            DateTime deadline = DateTime.UtcNow.AddSeconds(10);
            while (startup.IsRunning && DateTime.UtcNow < deadline) await Task.Delay(50);
            Require(!startup.IsRunning && screenshot.Visible && screenshot.Opacity == 1,
                "Screenshot hotkey did not reveal its painted surface");
            await Task.Delay(400);
            Require(((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs"))
                .Values.Count(dialog => dialog.DialogType == "screenshot") == 1, "A second screenshot window appeared after rendering");
            string[] log = File.ReadAllLines(NativeLog.PathName).Skip(logStart).ToArray();
            Require(log.Count(line => line.Contains("RPC get_pending_screenshot") ||
                (line.Contains("rpc.start ") && line.Contains("\"method\":\"get_pending_screenshot\""))) == 1,
                "A hotkey capture was fetched by multiple screenshot renderers");
            Require(log.Count(line => line.Contains("WebView dialog content ready type=screenshot")) == 1,
                "A hotkey capture revealed more than one screenshot surface");
            int bitmapShown = Array.FindIndex(log, line => line.Contains("screenshot bitmap shown elapsed_ms="));
            int encodingStarted = Array.FindIndex(log, line => line.Contains("screenshot PNG encoding started elapsed_ms="));
            int pngReady = Array.FindIndex(log, line => line.Contains("screenshot PNG ready elapsed_ms="));
            int editorShown = Array.FindIndex(log, line => line.Contains("screenshot shown elapsed_ms="));
            Require(bitmapShown >= 0 && encodingStarted > bitmapShown && pngReady > encodingStarted && editorShown > pngReady,
                "Screenshot PNG encoding blocked the native first frame or handoff order changed");
            foreach (string phase in log.Where(line => line.Contains("screenshot bitmap shown elapsed_ms=") ||
                line.Contains("screenshot PNG ready elapsed_ms=") || line.Contains("screenshot shown elapsed_ms=")))
                Console.WriteLine(phase);
            await RequireJs(screenshot.CoreWebView,
                "!!document.querySelector('.screenshot-overlay')&&!document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas')&&getComputedStyle(document.querySelector('.screenshot-canvas')).filter==='none'&&getComputedStyle(document.querySelector('.screenshot-history-panel')).backdropFilter.includes('blur(')",
                "Screenshot pixels stay clear while controls retain their glass material");
            form.CloseScreenshot(true);
            Require(!screenshot.Visible, "Screenshot close left its surface visible");
            previousCaptureId = captureId;
            Console.WriteLine("PASS screenshot hotkey capture=" + capture + ": one cached window, one image read and one reveal");
        }
        form.CaptureScreenshot(true);
        var delayed = new TaskCompletionSource<Dictionary<string, object>>();
        Set(form, "pendingScreenshotEncoding", delayed.Task);
        Task<Dictionary<string, object>> staleRead = form.GetPendingScreenshotAsync();
        ScreenshotPreviewControl preview = screenshot.Controls.OfType<ScreenshotPreviewControl>().Single();
        Require(preview.Visible, "Native preview was not visible for early Escape");
        object[] escape = { Message.Create(preview.Handle, 0, IntPtr.Zero, IntPtr.Zero), Keys.Escape };
        typeof(ScreenshotPreviewControl).GetMethod("ProcessCmdKey", BindingFlags.Instance | BindingFlags.NonPublic)
            .Invoke(preview, escape);
        Require(!screenshot.Visible && Get(form, "pendingScreenshotCapture") == null,
            "Escape during encoding retained the preview or raw bitmap");
        form.CaptureScreenshot(true);
        string replacementId = Convert.ToString(form.GetPendingScreenshot()["capture_id"]);
        delayed.SetResult(new Dictionary<string, object> { { "capture_id", "stale" }, { "data", "stale" } });
        bool cancelled = false;
        try { await staleRead; } catch (OperationCanceledException) { cancelled = true; }
        Require(cancelled && Convert.ToString(form.GetPendingScreenshot()["capture_id"]) == replacementId && screenshot.Visible,
            "Cancelled encoding overwrote or closed the replacement capture");
        DateTime replacementDeadline = DateTime.UtcNow.AddSeconds(10);
        while (((Stopwatch)Get(form,"screenshotStartupTimer")).IsRunning && DateTime.UtcNow < replacementDeadline)
            await Task.Delay(25);
        Require(!((Stopwatch)Get(form,"screenshotStartupTimer")).IsRunning, "Replacement editor did not complete");
        await RequireJs(screenshot.CoreWebView, "document.body.classList.contains('screenshot-active')&&!!document.querySelector('canvas.screenshot-canvas')",
            "An old cancelled RPC cleared the new screenshot page");
        form.CloseScreenshot(true);
        Require(Get(form,"pendingScreenshotCapture") == null && Get(form,"pendingScreenshotEncoding") == null,
            "Closing retained a bitmap or encoding task");
        Console.WriteLine("PASS screenshot early Escape, replacement capture, stale encoding isolation and release");
        form.CaptureScreenshot(true);
        screenshot.Close();
        Require(Get(form,"pendingScreenshotCapture") == null && Get(form,"pendingScreenshotEncoding") == null &&
            !(bool)Get(form,"screenshotActive"), "Native screenshot window close retained the capture session");
        Console.WriteLine("PASS screenshot native window close releases the capture session");
    }

    private static async Task CheckWorkflowDialogs(MainForm form, CoreWebView2 mainWeb)
    {
        foreach (string type in new[] { "monitor-confirm", "monitor-report", "clipboard" })
        {
            Dictionary<string, object> result = form.OpenWebViewDialog(type, new Dictionary<string, object>
            {
                { "session", new Dictionary<string, object>
                    { { "screenshot_only", true }, { "session_id", "acrylic-smoke" }, { "device", "" } } }
            });
            string id = Convert.ToString(result["dialog_id"]);
            WebViewDialogForm dialog = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs"))[id];
            try
            {
                for (int attempt = 0; attempt < 100 && (dialog.CoreWebView == null || dialog.Opacity != 1); attempt++)
                    await Task.Delay(100);
                Require(dialog.Opacity == 1 && dialog.CoreWebView != null, type + " did not finish rendering");
                Require((bool)typeof(WebViewDialogForm).GetField("nativeBackdropActive", BindingFlags.Instance | BindingFlags.NonPublic)
                    .GetValue(dialog), type + " native Acrylic was not enabled");
                WebView2 dialogView = (WebView2)typeof(WebViewDialogForm).GetField("browser", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(dialog);
                Require(dialogView.DefaultBackgroundColor.A == 0, type + " WebView hides the native backdrop");
                foreach (string theme in new[] { "dark", "light" })
                foreach (string accent in new[] { "#813C85", "#F596AA" })
                {
                    await mainWeb.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "',theme_accent:'" + accent + "'})");
                    await Task.Delay(300);
                    await RequireJs(dialog.CoreWebView, @"(()=>{
                      const root=document.querySelector('" + (type == "clipboard" ? ".app-shell.clipboard-popup" : ".monitor-workflow-window") + @".theme-" + theme + @"');
                      if(!root||root.dataset.themeAccent!=='#DE7622')return false;
                      const alpha=element=>{
                        const value=getComputedStyle(element).backgroundColor;
                        return value.startsWith('rgba(')?Number(value.match(/,\s*([\d.]+)\)$/)[1]):1;
                      };
                      const panel=root.querySelector('.monitor-dialog-window');
                      return (panel?alpha(root)===0&&Math.abs(alpha(panel)-.6)<.01&&
                        alpha(panel.querySelector('.monitor-window-titlebar'))<1:alpha(root)>0&&alpha(root)<1)&&
                        !document.querySelector('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas');
                    })()", type + " theme/alpha layers in " + theme + "/" + accent);
                    if (accent == "#813C85")
                    {
                        form.ShowMainWindow();
                        dialog.ShowAndActivate();
                        await Task.Delay(300);
                        await Capture(dialog.CoreWebView, "web-" + type + "-" + theme + ".png");
                        CaptureWindow(dialog, "native-" + type + "-" + theme + ".png");
                    }
                }
                dialog.HideForUserSwitch();
                dialog.ShowAndActivate();
                await Task.Delay(350);
                Require(Form.ActiveForm == dialog && dialog.Owner == null && dialog.TopMost == (type == "clipboard"),
                    type + " reopen or backdrop refresh changed focus/ownership");
                dialog.CoreWebView.Reload();
                await Task.Delay(1200);
                await RequireJs(dialog.CoreWebView, "!!document.querySelector('" + (type == "clipboard" ? ".app-shell.clipboard-popup.theme-light" : ".monitor-workflow-window.theme-light .monitor-dialog-window") + "')", type + " retains theme and surface on reload");
                Console.WriteLine("PASS workflow Acrylic=" + type + " native/WebView/CSS alpha, 2 themes x 2 accents, reopen, reload, focus");
            }
            finally
            {
                form.CloseWebViewDialog(id, new Dictionary<string, object> { { "action", "cancelled" } });
            }
        }
    }

    private static async Task CheckNormal(CoreWebView2 web, WebView2 view, MainForm form)
    {
        await RequireJs(web, "!document.querySelector('.display-mode-setting,.global-liquid-glass-canvas,.liquid-surface-gpu-canvas')&&document.getAnimations().length===0", "glass setting/renderers and decorative animations are removed");
        await RequireJs(web, "[...document.querySelectorAll('*')].every(e=>getComputedStyle(e).backdropFilter==='none')", "no backdrop blur");
        Require((bool)Get(form, "nativeBackdropActive"), "Windows Acrylic did not activate");
        Require(view.DefaultBackgroundColor.A == 0, "Opaque WebView background hides Windows Acrylic");
        await RequireJs(web, @"(()=>{
          const alpha=element=>{
            const color=getComputedStyle(typeof element==='string'?document.querySelector(element):element).backgroundColor;
            return color.startsWith('rgba(')?Number(color.match(/,\s*([\d.]+)\)$/)[1]):1;
          };
          return ['.app-shell:not(.dialog-shell)','.topbar','.sidebar','.app-shell>footer']
            .every(selector=>alpha(selector)<1)&&Math.abs(alpha('.topbar')-alpha('.sidebar'))<0.01&&
            [...document.querySelectorAll('.settings-group,.device-selector-bar')].every(element=>alpha(element)<1);
        })()", "native shell, chrome and panels remain translucent in both themes");
    }
    private static async Task CaptureNativeWindow(MainForm form, string name)
    {
        form.ShowMainWindow();
        await Task.Delay(250);
        CaptureWindow(form, name);
    }
    private static void CaptureWindow(Form form, string name)
    {
        bool originalTopMost = form.TopMost;
        IntPtr foreground = NativeMethods.GetForegroundWindow();
        uint process;
        uint foregroundThread = NativeMethods.GetWindowThreadProcessId(foreground, out process);
        uint currentThread = NativeMethods.GetCurrentThreadId();
        bool attached = foregroundThread != 0 && foregroundThread != currentThread &&
            NativeMethods.AttachThreadInput(currentThread, foregroundThread, true);
        try
        {
            // Screenshot editors are intentionally topmost. Lift only the
            // isolated probe while taking its image, then restore normal order.
            form.TopMost = true;
            form.Activate();
            form.BringToFront();
            NativeMethods.SetForegroundWindow(form.Handle);
            NativeMethods.DwmFlush();
            System.Drawing.Rectangle bounds = System.Drawing.Rectangle.Intersect(form.Bounds, SystemInformation.VirtualScreen);
            using (System.Drawing.Bitmap image = new System.Drawing.Bitmap(bounds.Width, bounds.Height))
            using (System.Drawing.Graphics graphics = System.Drawing.Graphics.FromImage(image))
            {
                IntPtr screen = GetDC(IntPtr.Zero);
                IntPtr destination = graphics.GetHdc();
                try { Require(BitBlt(destination, 0, 0, bounds.Width, bounds.Height, screen, bounds.Left, bounds.Top, 0x40CC0020), "native surface capture failed"); }
                finally { graphics.ReleaseHdc(destination); ReleaseDC(IntPtr.Zero, screen); }
                image.Save(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name), System.Drawing.Imaging.ImageFormat.Png);
            }
        }
        finally
        {
            form.TopMost = originalTopMost;
            if (attached) NativeMethods.AttachThreadInput(currentThread, foregroundThread, false);
        }
    }
    private static async Task Click(CoreWebView2 web, string text, bool required = true)
    {
        string expression = "(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===" + JsonUtil.CreateSerializer().Serialize(text) + ");if(!b)return false;b.click();return true})()";
        string clicked = await web.ExecuteScriptAsync(expression);
        if (required && clicked != "true") Console.Error.WriteLine(await web.ExecuteScriptAsync("JSON.stringify({errors:window.smokeErrors,body:document.body.innerText.slice(0,1800),html:document.body.innerHTML.slice(0,500)})"));
        if (required) Require(clicked == "true", "Button missing: " + text);
        await Task.Delay(180);
    }
    private static async Task RequireJs(CoreWebView2 web, string expression, string message)
    {
        // ExecuteScriptAsync does not await promises; use the DevTools runtime for async checks.
        var parameters = new Dictionary<string, object> { { "expression", "(async()=>!!(await (" + expression + ")))()" }, { "awaitPromise", true }, { "returnByValue", true } };
        string evaluated = await web.CallDevToolsProtocolMethodAsync("Runtime.evaluate", JsonUtil.CreateSerializer().Serialize(parameters));
        Require(evaluated.Contains("\"value\":true"), message + ": " + evaluated);
    }
    private static async Task Capture(CoreWebView2 web, string name)
    {
        using (FileStream output = File.Create(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name)))
            await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, output);
    }
    private static object Get(MainForm form, string name) { return typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form); }
    private static void Set(MainForm form, string name, object value) { typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic).SetValue(form, value); }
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

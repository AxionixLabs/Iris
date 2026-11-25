// Compile alongside native host sources; uses a temporary profile and no devices.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class DisplayModeSmoke
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.DisplayMode." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(root, "user"));
        File.WriteAllText(Path.Combine(root, "user", "config.json"), "{\"separate_screen_mode\":false}");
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
                    await Run(form, !args.Contains("--skip-screen-capture"));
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
        await Task.Delay(1500);
        await RequireJs(web, "document.documentElement.dataset.visualMode==='normal'", "normal is the default");
        await Click(web, "设置");
        await Click(web, "外观与字体");
        await RequireJs(web, "!!document.querySelector('.display-mode-setting')", "display mode setting is visible");
        await RequireJs(web, @"(async()=>{
          const api=deskflowNative.api,original=await api.get_config();
          const settle=()=>new Promise(resolve=>setTimeout(resolve,200));
          const apply=async patch=>{
            const expected=await api.save_config(patch);
            for(let attempt=0;attempt<100;attempt++){
              const shell=document.querySelector('.app-shell');
              if(shell?.classList.contains('theme-'+expected.theme)&&shell.dataset.themeAccent===expected.theme_accent&&document.documentElement.dataset.visualMode===expected.visual_mode){
                getComputedStyle(shell).color;await settle();
                await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished));
                return;
              }
              await new Promise(resolve=>setTimeout(resolve,50));
            }
            throw Error('Config did not reach the rendered UI');
          };
          const colors=()=>[...document.querySelectorAll('.app-shell *')]
            .filter(e=>!e.closest('svg,.primary,.toast,script,style')&&[...e.childNodes].some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()))
            .map(e=>{const s=getComputedStyle(e);return [e.tagName,e.className,s.color,s.webkitTextFillColor,s.backgroundClip==='text'?s.backgroundImage:'']});
          try{
            for(const visual_mode of ['normal','liquid-glass'])for(const theme of ['dark','light']){
              await apply({visual_mode,theme,theme_accent:'#813C85'});
              const first=colors(),icon=getComputedStyle(document.querySelector('.settings-category>svg')).color;
              await apply({theme_accent:'#F2A900'});
              const second=colors(),nextIcon=getComputedStyle(document.querySelector('.settings-category>svg')).color;
              if(JSON.stringify(first)!==JSON.stringify(second))throw Error('Text color changed with accent: '+visual_mode+'/'+theme+' '+JSON.stringify(first.map((a,i)=>JSON.stringify(a)===JSON.stringify(second[i])?null:{before:a,after:second[i]}).filter(Boolean).slice(0,8)));
              if(icon===nextIcon)throw Error('Icon accent stopped following palette: '+visual_mode+'/'+theme);
            }
            return true;
          }finally{await apply({visual_mode:original.visual_mode,theme:original.theme,theme_accent:original.theme_accent})}
        })()", "text colors stay neutral across accents, themes and display modes");
        Console.WriteLine("PASS neutral text colors and accented icons in both themes and display modes");
        await web.ExecuteScriptAsync(@"window.smokeErrors=[];window.glContexts=[];addEventListener('error',e=>smokeErrors.push(String(e.error||e.message)));window.glStats={draws:0,programs:0,textures:0,buffers:0,shaders:0};
          for(const [create,remove,key] of [['createProgram','deleteProgram','programs'],['createTexture','deleteTexture','textures'],['createBuffer','deleteBuffer','buffers'],['createShader','deleteShader','shaders']]){
            const originalCreate=WebGL2RenderingContext.prototype[create],originalRemove=WebGL2RenderingContext.prototype[remove];
            WebGL2RenderingContext.prototype[create]=function(...args){if(!glContexts.includes(this))glContexts.push(this);const value=originalCreate.apply(this,args);if(value)glStats[key]++;return value};
            WebGL2RenderingContext.prototype[remove]=function(value){if(value)glStats[key]--;return originalRemove.call(this,value)};
          }
          const draw=WebGL2RenderingContext.prototype.drawArrays;
          WebGL2RenderingContext.prototype.drawArrays=function(...args){glStats.draws++;return draw.apply(this,args)};");
        await CheckNormal(web, form);
        await Capture(web, "display-normal-dark.png");
        await Measure(form, web, "normal-before");
        await Click(web, "液态玻璃");
        await Task.Delay(500);
        await RequireJs(web, "document.documentElement.dataset.visualMode==='liquid-glass'&&document.querySelectorAll('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas').length===2&&glStats.programs===2", "glass rendering starts");
        Require((bool)Get(form, "nativeBackdropActive"), "glass native backdrop did not start");
        await Capture(web, "display-glass-dark.png");
        await Measure(form, web, "liquid-glass");
        await Click(web, "普通模式");
        await Task.Delay(300);
        await CheckNormal(web, form);
        await RequireJs(web, "glStats.programs===0&&glStats.textures===0&&glStats.buffers===0&&glStats.shaders===0", "all GL resources were released");
        await RequireJs(web, "glContexts.every(gl=>gl.isContextLost())", "detached GL contexts were released");
        await Measure(form, web, "normal-after");
        await Click(web, "亮色");
        await RequireJs(web, "!document.querySelector('.theme-transition-layer')", "normal theme switch has no animation overlay");
        await web.ExecuteScriptAsync("document.querySelector('[aria-label=\"桔梗紫 #813C85\"]').click()");
        await Task.Delay(250);
        await Capture(web, "display-normal-light.png");
        await web.ExecuteScriptAsync("document.querySelector('[aria-label=\"北瓜黄 #F2A900\"]').click()");
        await Task.Delay(150);
        await RequireJs(web, "document.querySelector('.app-shell').dataset.themeAccent==='#F2A900'", "light accent is applied in normal mode");
        System.Drawing.Size originalSize = form.Size;
        form.Size = new System.Drawing.Size(740, 700);
        await Task.Delay(150);
        await RequireJs(web, "(()=>{const e=document.querySelector('.display-mode-setting');return e.scrollWidth<=e.clientWidth+1})()", "mode control fits a narrow window");
        form.Size = originalSize;
        await Click(web, "液态玻璃");
        await Click(web, "暗色");
        await Task.Delay(1000);
        await RequireJs(web, "document.querySelector('.app-shell.theme-dark')&&glStats.programs===2", "glass theme rebuild releases old programs");
        await Click(web, "普通模式");
        await CheckNormal(web, form);
        await Click(web, "暗色");
        await RequireJs(web, "!document.querySelector('.theme-transition-layer')", "normal theme switch has no animation overlay");
        await Task.Delay(150);
        await RequireJs(web, "(async()=>{const c=await deskflowNative.api.get_config();return c.visual_mode==='normal'&&c.theme==='dark'})()", "mode and theme persisted");
        await RequireJs(web, "(async()=>{const c=await deskflowNative.api.save_config({visual_mode:'invalid'});return c.visual_mode==='normal'})()", "invalid modes are rejected");
        await Click(web, "系统设置");
        await Click(web, "检测环境");
        await RequireJs(web, "!!document.querySelector('.environment-dialog')&&!document.querySelector('.global-liquid-glass-canvas')", "embedded dialog has no glass canvas");
        await RequireJs(web, "[...document.querySelectorAll('.environment-dialog,.liquid-glass-dialog-root')].every(e=>getComputedStyle(e).backdropFilter==='none')", "embedded dialog has no backdrop blur");
        // Independent clipboard and submission windows inherit and receive the same mode.
        form.OpenWebViewDialog("clipboard", new Dictionary<string, object>());
        form.OpenWebViewDialog("monitor-report", new Dictionary<string, object> { { "session", new Dictionary<string, object> {
            { "screenshot_only", true }, { "active", false }, { "pending", false }, { "device", "" },
            { "device_name", "" }, { "path", "" }, { "session_path", "" }, { "session_id", "smoke" },
            { "started_at", "" }, { "duration_seconds", 0 }, { "segment_seconds", 0 }, { "segment_count", 0 }
        } } });
        await Task.Delay(1800);
        WebViewDialogForm[] dialogs = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.ToArray();
        Require(dialogs.Length >= 2, "independent dialogs did not open");
        foreach (WebViewDialogForm dialog in dialogs)
            if (dialog.CoreWebView != null) await RequireJs(dialog.CoreWebView, "document.documentElement.dataset.visualMode==='normal'&&!document.querySelector('.global-liquid-glass-canvas')", "independent " + dialog.DialogType + " starts in normal mode");
        await web.ExecuteScriptAsync("deskflowNative.api.save_config({visual_mode:'liquid-glass'})");
        await Task.Delay(500);
        foreach (WebViewDialogForm dialog in dialogs)
            if (dialog.CoreWebView != null) await RequireJs(dialog.CoreWebView, "document.documentElement.dataset.visualMode==='liquid-glass'" + (dialog.DialogType == "screenshot" ? "" : "&&!!document.querySelector('.global-liquid-glass-canvas')"), "independent " + dialog.DialogType + " receives glass mode");
        await web.ExecuteScriptAsync("deskflowNative.api.save_config({visual_mode:'normal'})");
        await Task.Delay(300);
        foreach (WebViewDialogForm dialog in dialogs)
            if (dialog.CoreWebView != null) await RequireJs(dialog.CoreWebView, "document.documentElement.dataset.visualMode==='normal'&&!document.querySelector('.global-liquid-glass-canvas')", "independent " + dialog.DialogType + " releases glass");
        foreach (WebViewDialogForm dialog in dialogs.Where(dialog => dialog.DialogType != "screenshot"))
            form.CloseWebViewDialog(dialog.DialogId, new Dictionary<string, object> { { "action", "cancelled" } });
        if (captureScreen)
        {
            Dictionary<string, object> capture = form.CaptureScreenshot(true);
            Require(capture.ContainsKey("ok") && Convert.ToBoolean(capture["ok"]), "screenshot capture failed: " + JsonUtil.CreateSerializer().Serialize(capture));
            await Task.Delay(800);
            WebViewDialogForm screenshot = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.First(dialog => dialog.DialogType == "screenshot");
            await RequireJs(screenshot.CoreWebView, "document.documentElement.dataset.visualMode==='normal'&&!!document.querySelector('.screenshot-overlay')&&[...document.querySelectorAll('*')].every(e=>getComputedStyle(e).backdropFilter==='none')", "actual screenshot uses normal surfaces");
            form.CloseWebViewDialog(screenshot.DialogId, new Dictionary<string, object> { { "action", "cancelled" } });
        }
        else Console.WriteLine("SKIP actual desktop capture (explicit --skip-screen-capture)");
        await RequireJs(web, "smokeErrors.length===0", "no JavaScript errors during mode switching");
        web.Reload();
        await Task.Delay(1500);
        await RequireJs(web, "document.documentElement.dataset.visualMode==='normal'&&!document.querySelector('.global-liquid-glass-canvas')", "saved mode survives reload");
        Console.WriteLine("PASS display modes, themes, persistence, native backdrop, GL cleanup, narrow layout, clipboard and submission windows; desktop_capture=" + captureScreen);
    }

    private static async Task CheckNormal(CoreWebView2 web, MainForm form)
    {
        await RequireJs(web, "document.querySelectorAll('.global-liquid-glass-canvas,.liquid-surface-gpu-canvas').length===0&&document.getAnimations().length===0", "normal has no glass canvases or active CSS animations");
        await RequireJs(web, "[...document.querySelectorAll('*')].every(e=>getComputedStyle(e).backdropFilter==='none')", "normal has no CSS backdrop blur");
        Require(!(bool)Get(form, "nativeBackdropActive"), "normal native backdrop is active");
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
    private static Dictionary<int, double> CpuTimes(MainForm form)
    {
        CoreWebView2Environment environment = (CoreWebView2Environment)Get(form, "webViewEnvironment");
        var times = new Dictionary<int, double>();
        foreach (int id in environment.GetProcessInfos().Select(info => info.ProcessId).Concat(new[] { Process.GetCurrentProcess().Id }).Distinct())
        {
            try { using (Process process = Process.GetProcessById(id)) times[id] = process.TotalProcessorTime.TotalMilliseconds; }
            catch (ArgumentException) { }
        }
        return times;
    }
    private static async Task Measure(MainForm form, CoreWebView2 web, string label)
    {
        await Task.Delay(700);
        Dictionary<int, double> before = CpuTimes(form);
        double draws = Convert.ToDouble(await web.ExecuteScriptAsync("glStats.draws"));
        Stopwatch elapsed = Stopwatch.StartNew();
        await Task.Delay(6000);
        Dictionary<int, double> after = CpuTimes(form);
        double cpu = after.Where(pair => before.ContainsKey(pair.Key)).Sum(pair => pair.Value - before[pair.Key]) / elapsed.Elapsed.TotalMilliseconds * 100;
        long working = 0, privateBytes = 0;
        foreach (int id in after.Keys)
        {
            try { using (Process process = Process.GetProcessById(id)) { working += process.WorkingSet64; privateBytes += process.PrivateMemorySize64; } }
            catch (ArgumentException) { }
        }
        double newDraws = Convert.ToDouble(await web.ExecuteScriptAsync("glStats.draws")) - draws;
        Console.WriteLine("MEASURE " + label + " cpu_one_core_percent=" + cpu.ToString("F2") + " working_set_mb=" + (working / 1048576.0).ToString("F1") + " private_mb=" + (privateBytes / 1048576.0).ToString("F1") + " webgl_draws=" + newDraws);
    }
    private static object Get(MainForm form, string name) { return typeof(MainForm).GetField(name, BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form); }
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

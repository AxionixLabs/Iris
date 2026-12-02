using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using DeskFlow.Native;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    private static async Task RunThemeSystem(MainForm form)
    {
        var web=((WebView2)Get(form,"browser")).CoreWebView2;
        await WaitRecordUi(web,"document.documentElement.dataset.themePackage&&window.deskflowNative?.api","theme runtime initialized");
        await RequireJs(web,"(async()=>{await deskflowNative.api.disable_debug_mode();const a=await deskflowNative.api.import_theme_package(),b=await deskflowNative.api.export_theme_package('classic');return !a.ok&&!b.ok})()","import/export RPC requires session debug mode");
        foreach(string id in new[]{"none","coast","ink"})foreach(string tone in new[]{"dark","light"})
        {
            string package=id=="none"?"classic":id;
            await RequireJs(web,"(async()=>{await deskflowNative.api.save_config({scene_theme:'"+id+"',theme:'"+tone+"'});return true})()","save theme package");
            await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='"+package+"'&&document.querySelector('.app-shell.theme-"+tone+"')","theme reaches main window");
            Require(form.UsesOpaqueTheme==(id!="none"),"native material follows package");
            Require(form.ThemeDarkMode==(tone=="dark"),"native mode follows tone");
            if(id=="none")Require(form.ThemeAcrylicTint==(tone=="dark"?0x664A4642u:0xbbf8f3efu),"native tint follows package");
            foreach(string type in new[]{"submission-records","device-logs","clipboard","monitor-report"})
            {
                var session=new Dictionary<string,object>{{"screenshot_only",true},{"session_id","theme-smoke"},{"duration_seconds",0},{"path",""},{"session_path",""},{"device",""}};
                var opened=form.OpenWebViewDialog(type,new Dictionary<string,object>{{"session",session}});
                var dialog=((Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs"))[(string)opened["dialog_id"]];
                for(int i=0;dialog.CoreWebView==null&&i<100;i++)await Task.Delay(40);
                await WaitRecordUi(dialog.CoreWebView,"document.documentElement.dataset.themePackage==='"+package+"'&&document.querySelector('.theme-"+tone+"')","theme reaches "+type);
                await RequireJs(dialog.CoreWebView,"getComputedStyle(document.querySelector('.theme-"+tone+"')).getPropertyValue('--df-accent').trim().length>0","dialog resolves package colors");
                await RequireJs(dialog.CoreWebView,"!performance.getEntriesByType('resource').some(r=>/runtime\\/chunks\\/scene-.*\\.js/.test(r.name))","independent window does not load scene code");
                dialog.Close();
            }
            typeof(MainForm).GetField("pendingScreenshot",System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic).SetValue(form,ToolbarCapture(System.Drawing.Color.FromArgb(40,90,110)));
            var shot=form.OpenWebViewDialog("screenshot",new Dictionary<string,object>());
            var shotDialog=((Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs"))[(string)shot["dialog_id"]];
            for(int i=0;shotDialog.CoreWebView==null&&i<100;i++)await Task.Delay(40);
            await WaitRecordUi(shotDialog.CoreWebView,"document.querySelector('.screenshot-overlay.theme-"+tone+" .screenshot-canvas')","screenshot initializes with theme");
            await RequireJs(shotDialog.CoreWebView,"!performance.getEntriesByType('resource').some(r=>/runtime\\/chunks\\/scene-.*\\.js/.test(r.name))","screenshot does not load scene code");
            form.CloseScreenshot(true);
        }
        web.Reload();
        await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='ink'&&document.querySelector('.theme-light')","theme restores after WebView reload");
        var catalog=(ThemePackageCatalog)Get(form,"themePackages");
        catalog.Bundles.Import(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"external-probe.dftheme"),true);form.NotifyThemePackagesChanged();
        await RequireJs(web,"(async()=>{await deskflowNative.api.save_config({scene_theme:'native-external-probe',theme:'dark'});return true})()","select newly installed external theme");
        await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='native-external-probe'&&document.querySelector('[data-native-bundle-scene]')","external runtime without app rebuild");
        await RequireJs(web,"(async()=>{document.querySelector('[data-native-bundle-scene]').click();return true})()","external shared React hook action");
        await WaitRecordUi(web,"document.querySelector('[data-native-bundle-scene]').textContent==='1'","external shared React hook update");
        await RequireJs(web,"(()=>{const family=getComputedStyle(document.documentElement).getPropertyValue('--df-font-family-root').split(',')[0].trim().replace(/^\"|\"$/g,'');return [...document.fonts].some(face=>face.family===family&&face.status==='loaded')&&!!document.querySelector('.lucide-flame')})()","external font and custom icon loaded");
        web.Reload();await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='native-external-probe'","installed theme persists after reload");
        Console.WriteLine("PASS theme system: new host, 3 packages x 2 tones, debug RPC guards, native mode/tint/material, 5 independent window types, screenshot fixture, close/reopen and reload");
        Console.WriteLine("PASS external native theme: installed after application build, SDK React Hooks, custom Lucide icon/font and reload persistence");
    }
}

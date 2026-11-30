using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using DeskFlow.Native;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    private static async Task RunThemeSystem(MainForm form)
    {
        var web=((WebView2)Get(form,"browser")).CoreWebView2;
        await WaitRecordUi(web,"document.documentElement.dataset.themePackage&&window.deskflowNative?.api","theme runtime initialized");
        foreach(string id in new[]{"none","coast"})foreach(string tone in new[]{"dark","light"})
        {
            string package=id=="none"?"classic":id;
            await RequireJs(web,"(async()=>{await deskflowNative.api.save_config({scene_theme:'"+id+"',theme:'"+tone+"'});return true})()","save theme package");
            await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='"+package+"'&&document.querySelector('.app-shell.theme-"+tone+"')","theme reaches main window");
            Require(form.UsesOpaqueTheme==(id=="coast"),"native material follows package");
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
                await RequireJs(dialog.CoreWebView,"!performance.getEntriesByType('resource').some(r=>/assets\\/scene-.*\\.js/.test(r.name))","independent window does not load scene code");
                dialog.Close();
            }
            typeof(MainForm).GetField("pendingScreenshot",System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic).SetValue(form,ToolbarCapture(System.Drawing.Color.FromArgb(40,90,110)));
            var shot=form.OpenWebViewDialog("screenshot",new Dictionary<string,object>());
            var shotDialog=((Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs"))[(string)shot["dialog_id"]];
            for(int i=0;shotDialog.CoreWebView==null&&i<100;i++)await Task.Delay(40);
            await WaitRecordUi(shotDialog.CoreWebView,"document.querySelector('.screenshot-overlay.theme-"+tone+" .screenshot-canvas')","screenshot initializes with theme");
            await RequireJs(shotDialog.CoreWebView,"!performance.getEntriesByType('resource').some(r=>/assets\\/scene-.*\\.js/.test(r.name))","screenshot does not load scene code");
            form.CloseScreenshot(true);
        }
        web.Reload();
        await WaitRecordUi(web,"document.documentElement.dataset.themePackage==='coast'&&document.querySelector('.theme-light')","theme restores after WebView reload");
        Console.WriteLine("PASS theme system: new host, 2 packages x 2 tones, native mode/tint/material, 5 independent window types, screenshot fixture, close/reopen and reload");
    }
}

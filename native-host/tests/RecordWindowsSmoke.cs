using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    private static async Task WaitRecordUi(CoreWebView2 web, string expression, string description)
    {
        for (int attempt = 0; attempt < 160; attempt++)
        {
            if (await web.ExecuteScriptAsync("!!(" + expression + ")") == "true") return;
            await Task.Delay(50);
        }
        Console.Error.WriteLine(description + " diagnostics: " + await web.ExecuteScriptAsync("JSON.stringify({text:document.body.innerText.slice(-600),tasks:Object.values(JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1')||'{}')).slice(0,2),queries:window.__recordQueries})"));
        await RequireJs(web, expression, description);
    }

    private static async Task<WebViewDialogForm> OpenRecordWindow(MainForm form, string type, Dictionary<string, object> context)
    {
        Dictionary<string, object> opened = form.OpenWebViewDialog(type, context);
        string id = (string)opened["dialog_id"];
        WebViewDialogForm dialog = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs"))[id];
        for (int attempt = 0; dialog.CoreWebView == null && attempt < 160; attempt++) await Task.Delay(50);
        Require(dialog.CoreWebView != null, type + " WebView did not initialize");
        await WaitRecordUi(dialog.CoreWebView, "document.querySelector('.records-window-backdrop .device-log-record-panel')", type + " content");
        for (int attempt = 0; !(bool)typeof(WebViewDialogForm).GetField("contentReady", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(dialog) && attempt < 160; attempt++) await Task.Delay(50);
        Require((bool)typeof(WebViewDialogForm).GetField("contentReady", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(dialog), type + " first painted frame did not become ready");
        await Task.Delay(100);
        Require(dialog.Owner == null && !dialog.TopMost && dialog.ShowInTaskbar, type + " is not an independent taskbar window");
        return dialog;
    }

    private static async Task CheckRecordGlass(WebViewDialogForm dialog)
    {
        Require((bool)typeof(WebViewDialogForm).GetField("nativeBackdropActive", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(dialog), dialog.DialogType + " native Acrylic is disabled");
        WebView2 view = (WebView2)typeof(WebViewDialogForm).GetField("browser", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(dialog);
        Require(view.DefaultBackgroundColor.A == 0, dialog.DialogType + " WebView hides Acrylic");
        await RequireJs(dialog.CoreWebView, @"(()=>{
          const selectors=['html','body','#root','.records-workflow-window','.records-window-backdrop','.device-log-record-panel','.device-log-record-heading','.device-log-record-list'];
          const layers=selectors.map(selector=>{const e=document.querySelector(selector),s=getComputedStyle(e),color=s.backgroundColor;
            return {selector,color,alpha:color.startsWith('rgba(')?Number(color.match(/,\s*([\d.]+)\)$/)[1]):1}});
          const good=layers.slice(0,5).every(layer=>layer.alpha===0)&&Math.abs(layers[5].alpha-.6)<.01&&layers[6].alpha<1&&layers[7].alpha<1;
          if(!good)throw Error(JSON.stringify({native:document.documentElement.className,layers}));
          return true;
        })()", dialog.DialogType + " transparent root and translucent panel/header/list");
    }

    private const string RecordFixtureScript = @"(()=>{
      window.__recordFixture=(id='record-test',title='独立窗口测试')=>({feature:'设备提单',sessionPath:'C:\\RecordsFixture',operationId:'operation-'+id,updatedAt:Date.now(),
        response:{ok:true,submissionId:id,status:'awaiting_confirmation',analysis_status:'awaiting_confirmation',decisionStatus:'awaiting_confirmation',echo:true,analysisRevision:1,
          receivedAt:new Date().toISOString(),analysis:{title,assignedTo:'dev-test',steps:['打开页面'],expectedResult:'显示页面',actualResult:'页面异常'}}});
      const original=deskflowNative.api;window.__recordQueries=0;window.__recordConfirms=0;
      deskflowNative.api=new Proxy(original,{get(target,method){
        if(method==='check_zentao_session')return async()=>({configured:true,status:'online',username:'record-fixture'});
        if(method==='get_android_monitor_analysis')return async id=>{window.__recordQueries++;await new Promise(r=>setTimeout(r,250));return {...window.__recordFixture(id).response,status:'analyzed',analysis_status:'analyzed'}};
        if(method==='confirm_android_monitor_analysis')return async id=>{window.__recordConfirms++;return {...window.__recordFixture(id).response,status:'analyzed',analysis_status:'analyzed',decisionStatus:'confirmed',outcome:{action:'create_bug',bugId:123,bugUrl:'https://example.invalid/bug/123',title:'测试缺陷'}}};
        return target[method];
      }});
      return true;
    })()";

    private static async Task CheckRecordHeaderHover(MainForm form, CoreWebView2 main)
    {
        System.Drawing.Rectangle original = form.Bounds;
        await Click(main, "设置");
        await Click(main, "提单配置");
        await WaitRecordUi(main, "document.querySelector('.topbar-submission-records')", "record header entry");
        foreach (string theme in new[] { "dark", "light" })
        foreach (string accent in new[] { "#F596AA", "#813C85" })
        {
            if (theme == "light" && accent == "#813C85") form.Size = new System.Drawing.Size(832, 520);
            await main.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "',theme_accent:'" + accent + "'})");
            await WaitRecordUi(main, "document.querySelector('.app-shell:not(.dialog-shell).theme-" + theme + "')?.dataset.themeAccent==='" + accent + "'", "header theme");
            await main.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", "{\"type\":\"mouseMoved\",\"x\":0,\"y\":0}");
            await main.ExecuteScriptAsync(@"(()=>{const button=document.querySelector('.topbar-submission-records');
              window.__recordHeaderColor=getComputedStyle(button).color;window.__recordHeaderBounds=button.getBoundingClientRect().toJSON();})()");
            await main.ExecuteScriptAsync("document.querySelector('.topbar-submission-records').click()");
            await WaitRecordUi(main, "document.querySelector('.topbar-submission-records.active')", "header reflects actual independent records window");
            WebViewDialogForm records = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.Single(dialog => dialog.DialogType == "submission-records");
            for (int attempt = 0; (records.CoreWebView == null || !records.Visible) && attempt < 160; attempt++) await Task.Delay(50);
            Require(records.CoreWebView != null && records.Visible, "Click did not reveal the independent records window");
            string position = await main.ExecuteScriptAsync("JSON.stringify((()=>{const r=document.querySelector('.topbar-submission-records').getBoundingClientRect();return {type:'mouseMoved',x:r.x+r.width/2,y:r.y+r.height/2}})())");
            await main.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", JsonUtil.CreateSerializer().Deserialize<string>(position));
            await RequireJs(main, @"(()=>{const button=document.querySelector('.topbar-submission-records'),style=getComputedStyle(button);
              return button.matches(':hover')&&button.classList.contains('active')&&style.color===window.__recordHeaderColor&&style.webkitTextFillColor===window.__recordHeaderColor;
            })()", "record header color remains unchanged on active hover in " + theme + "/" + accent);
            await Capture(main, "record-header-hover-" + theme + "-" + accent.Substring(1) + ".png");
            await main.ExecuteScriptAsync("document.querySelector('.topbar-submission-records').focus()");
            await RequireJs(main, @"(()=>{const b=document.querySelector('.topbar-submission-records'),s=getComputedStyle(b),r=b.getBoundingClientRect(),old=window.__recordHeaderBounds;
              return s.color===window.__recordHeaderColor&&s.backgroundImage==='none'&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.backgroundClip!=='text'&&
                ['x','y','width','height'].every(key=>Math.abs(r[key]-old[key])<.1);
            })()", "header text uses stable neutral color without clipped backgrounds or layout changes");
            await main.ExecuteScriptAsync("document.querySelector('.topbar-submission-records').click()");
            await Task.Delay(100);
            Require(((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.Count(dialog => dialog.DialogType == "submission-records") == 1,
                "Repeated header click created duplicate record windows");
            await main.ExecuteScriptAsync("document.querySelector('.topbar-submission-records').disabled=true");
            await RequireJs(main, "getComputedStyle(document.querySelector('.topbar-submission-records')).color===window.__recordHeaderColor", "disabled header keeps neutral text");
            await main.ExecuteScriptAsync("document.querySelector('.topbar-submission-records').disabled=false");
            form.CloseWebViewDialog(records.DialogId, new Dictionary<string, object>());
            await WaitRecordUi(main, "!document.querySelector('.topbar-submission-records.active')", "header resets after records close");
            await RequireJs(main, "getComputedStyle(document.querySelector('.topbar-submission-records')).color===window.__recordHeaderColor", "closed header hover keeps its text color");
        }
        form.Bounds = original;
        Console.WriteLine("PASS record header: actual click/open, inactive-window hover, focus, disabled, close, repeated open and narrow layout; stable neutral text in 2 themes x 2 accents");
    }

    private static async Task RunRecordWindows(MainForm form)
    {
        CoreWebView2 main = ((WebView2)Get(form, "browser")).CoreWebView2;
        await main.ExecuteScriptAsync(RecordFixtureScript);
        await CheckRecordHeaderHover(form, main);
        WebViewDialogForm submissions = await OpenRecordWindow(form, "submission-records", new Dictionary<string, object>());
        CoreWebView2 web = submissions.CoreWebView;
        await web.ExecuteScriptAsync(RecordFixtureScript);
        await RequireJs(main, "!document.querySelector('.submission-records-dialog')", "main window stays usable without a records overlay");
        await RequireJs(web, "!!document.querySelector('.submission-records-empty')", "empty submission history");
        await main.ExecuteScriptAsync(@"(()=>{const tasks={};for(let i=0;i<18;i++)tasks['record-'+i]=window.__recordFixture('record-'+i,'独立窗口记录 '+i);localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify(tasks))})()");
        await WaitRecordUi(web, "document.querySelectorAll('.submission-record-item').length===18", "submission storage changes reach the independent window");
        string id = submissions.DialogId;
        Require((string)form.OpenWebViewDialog("submission-records", new Dictionary<string, object>())["dialog_id"] == id, "duplicate open replaced the history window");
        form.MinimizeWebViewDialog(id);
        Require(submissions.WindowState == FormWindowState.Minimized && form.WindowState != FormWindowState.Minimized, "minimize affected the main window");
        form.OpenWebViewDialog("submission-records", new Dictionary<string, object>());
        Require(submissions.WindowState == FormWindowState.Normal, "repeat open did not restore the minimized window");
        foreach (string theme in new[] { "dark", "light" }) foreach (string accent in new[] { "#F596AA", "#813C85" })
        {
            await main.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "',theme_accent:'" + accent + "'})");
            await WaitRecordUi(web, "document.querySelector('.records-window-backdrop.theme-" + theme + "')?.dataset.themeAccent==='" + accent + "'", "record window theme synchronizes");
            submissions.Size = new System.Drawing.Size(630, 544);
            await CheckRecordGlass(submissions);
            await RequireJs(web, @"(()=>{const root=document.querySelector('.records-window-backdrop'),panel=root.querySelector('.device-log-record-panel'),list=root.querySelector('.device-log-record-list');
              list.scrollTop=list.scrollHeight;
              return panel.getBoundingClientRect().height>=innerHeight-1&&list.scrollTop>0&&list.scrollWidth<=list.clientWidth+1;
            })()", "narrow record window has one reachable scroll container");
            await RequireJs(web, @"(()=>{const button=document.querySelector('[aria-label=""关闭窗口""]'),r=button.getBoundingClientRect();
              return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&getComputedStyle(document.querySelector('.records-workflow-window')).pointerEvents==='none';
            })()", "native shell does not intercept record controls");
            await Capture(web, "records-submissions-" + theme + "-" + accent.Substring(1) + ".png");
            if (accent == "#813C85") CaptureWindow(submissions, "native-records-submissions-" + theme + ".png");
        }
        await web.ExecuteScriptAsync("document.querySelector('.submission-record-item').click()");
        await WaitRecordUi(web, "document.querySelector('.submission-decision-dialog')", "open analysis within the record window");
        await RequireJs(main, "!document.querySelector('.submission-decision-dialog')", "analysis does not cover the main window");
        await web.ExecuteScriptAsync("document.querySelector('[aria-label=\"关闭分析结果\"]').click()");
        await RequireJs(web, "!!document.querySelector('.submission-records-dialog')&&!document.querySelector('.submission-decision-dialog')", "close analysis returns to records");
        await web.ExecuteScriptAsync("document.querySelector('.submission-record-item').click()");
        await WaitRecordUi(web, "document.querySelector('.submission-decision-dialog')", "reopen analysis");
        await web.ExecuteScriptAsync("[...document.querySelectorAll('.submission-decision-dialog button')].find(e=>e.textContent.includes('确认提单')).click()");
        await WaitRecordUi(web, "document.querySelector('.submission-records-list').textContent.includes('BUG #123')", "confirm updates record state");
        await WaitRecordUi(main, "Object.values(JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))).filter(t=>t.response.outcome?.bugId===123).length===1", "main receives changed task");
        await Task.Delay(1200);
        await RequireJs(main, "Object.values(JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))).filter(t=>t.response.outcome?.bugId===123).length===1", "an older poll cannot overwrite a confirmed result");
        await RequireJs(web, "window.__recordConfirms===1&&window.__recordQueries===0&&Object.keys(JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'))).length===18", "one confirmation, no independent polling, other history preserved");
        await main.ExecuteScriptAsync("window.__queriesBeforeRefresh=window.__recordQueries");
        await web.ExecuteScriptAsync("deskflowNative.api.publish_workflow_event({kind:'submission-refresh-requested',submission_id:'record-15'})");
        await WaitRecordUi(main, "window.__recordQueries===window.__queriesBeforeRefresh+1", "manual refresh is executed by the main window");
        await RequireJs(web, "window.__recordQueries===0", "manual refresh does not create a child poller");
        web.Reload();
        await WaitRecordUi(web, "document.querySelectorAll('.submission-record-item').length===18", "records survive reload");
        await CheckRecordGlass(submissions);
        await web.ExecuteScriptAsync("document.querySelector('[aria-label=\"关闭窗口\"]').click()");
        for (int attempt = 0; !submissions.IsDisposed && attempt < 100; attempt++) await Task.Delay(50);
        Require(submissions.IsDisposed && !form.IsDisposed, "close record window closed the application");
        submissions = await OpenRecordWindow(form, "submission-records", new Dictionary<string, object>());
        await WaitRecordUi(submissions.CoreWebView, "document.querySelectorAll('.submission-record-item').length===18", "records survive close and reopen");
        await CheckRecordGlass(submissions);
        form.CloseWebViewDialog(submissions.DialogId, new Dictionary<string, object>());
        Console.WriteLine("PASS submission record window: native Acrylic, transparent roots/translucent panel/header, independent, singleton, minimize/restore, live storage, confirm, no independent polling, preserve other tasks, themes/accents, narrow scroll, close/reopen/reload");
        await CheckDeviceLogWindow(form, main);
    }

    private const string LogFixtureScript = @"(()=>{
      window.__logRows=Array.from({length:16},(_,i)=>({id:'saved-'+i,kind:'monitor',path:'C:\\LogsFixture\\saved-'+i+'\\all.log',session_path:'C:\\LogsFixture\\saved-'+i,
        started_at:'2026-11-26 12:'+String(i).padStart(2,'0'),duration_seconds:60,size_bytes:1024,active:i===0,has_video:true}));
      window.__logQueries=[];window.__logDeletes=[];window.__logPrepares=[];
      window.__logRow=id=>[...document.querySelectorAll('.device-log-record-item')].find(e=>e.textContent.includes(window.__logRows.find(r=>r.id===id)?.started_at));
      const original=deskflowNative.api;
      deskflowNative.api=new Proxy(original,{get(target,method){
        if(method==='get_android_log_records')return async serial=>{window.__logQueries.push(serial);return {ok:true,records:window.__logRows}};
        if(method==='delete_android_log_records')return async(serial,ids)=>{window.__logDeletes.push({serial,ids});window.__logRows=window.__logRows.filter(r=>!ids.includes(r.id));
          await original.publish_workflow_event({kind:'device-log-records-changed',device_serial:serial});return {ok:true,message:'测试删除完成'}};
        if(method==='prepare_android_log_record_analysis')return async(serial,id)=>{window.__logPrepares.push({serial,id});return {ok:true,session_id:'prepared-fixture',session_path:'C:\\LogsFixture\\'+id,path:'C:\\LogsFixture\\'+id,
          active:false,pending:false,device:serial,device_name:'测试设备A',started_at:'',duration_seconds:0,segment_seconds:300,segment_count:0}};
        return target[method];
      }});
      return true;
    })()";

    private static async Task CheckDeviceLogWindow(MainForm form, CoreWebView2 main)
    {
        Dictionary<string, object> context = new Dictionary<string, object> {
            { "selected_device_serial", "fixture-device-A" }, { "device_name", "测试设备A" },
            { "selected_device", new Dictionary<string, object> { { "serial", "fixture-device-A" }, { "model", "测试设备A" }, { "state", "offline" } } }
        };
        WebViewDialogForm logs = await OpenRecordWindow(form, "device-logs", context);
        CoreWebView2 web = logs.CoreWebView;
        await web.ExecuteScriptAsync(RecordFixtureScript);
        await web.ExecuteScriptAsync(LogFixtureScript);
        await web.ExecuteScriptAsync("window.__baselineLogQueries=window.__logQueries.length");
        await RequireJs(main, "!document.querySelector('.device-log-record-dialog')", "log list does not cover the main window");
        await main.ExecuteScriptAsync("deskflowNative.api.publish_workflow_event({kind:'device-log-records-changed',device_serial:'fixture-device-B'})");
        await Task.Delay(150);
        await RequireJs(web, "window.__logQueries.length===window.__baselineLogQueries", "another device does not invalidate this log window");
        await main.ExecuteScriptAsync("deskflowNative.api.publish_workflow_event({kind:'device-log-records-changed',device_serial:'fixture-device-A'})");
        await WaitRecordUi(web, "document.querySelectorAll('.device-log-record-item').length===16", "bound device log records loaded by event");
        Require((string)form.OpenWebViewDialog("device-logs", context)["dialog_id"] == logs.DialogId, "same-device repeat open replaced the log window");
        await RequireJs(web, "window.__logRow('saved-0').querySelector('input').disabled", "active log cannot be selected");
        await web.ExecuteScriptAsync("window.__logRow('saved-1').querySelector('input').click();document.querySelector('[aria-label=\"删除已选择的日志\"]').click()");
        await WaitRecordUi(web, "document.querySelectorAll('.device-log-record-item').length===15", "deletion invalidates the bound list");
        await RequireJs(web, "window.__logDeletes.length===1&&window.__logDeletes[0].serial==='fixture-device-A'&&JSON.stringify(window.__logDeletes[0].ids)==='[\"saved-1\"]'", "delete targets the bound device and selected record only");
        foreach (string theme in new[] { "dark", "light" }) foreach (string accent in new[] { "#F596AA", "#813C85" })
        {
            await main.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'" + theme + "',theme_accent:'" + accent + "'})");
            await WaitRecordUi(web, "document.querySelector('.records-window-backdrop.theme-" + theme + "')?.dataset.themeAccent==='" + accent + "'", "log window theme synchronizes");
            logs.Size = new System.Drawing.Size(630, 544);
            await CheckRecordGlass(logs);
            await RequireJs(web, @"(()=>{const list=document.querySelector('.device-log-record-list');list.scrollTop=list.scrollHeight;
              return list.scrollTop>0&&list.scrollWidth<=list.clientWidth+1&&document.querySelector('.device-log-record-heading').scrollWidth<=innerWidth;
            })()", "log list remains scrollable in a narrow window");
            await Capture(web, "records-logs-" + theme + "-" + accent.Substring(1) + ".png");
            if (accent == "#813C85") CaptureWindow(logs, "native-records-logs-" + theme + ".png");
        }
        await main.ExecuteScriptAsync(@"(()=>{const tasks=JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'));
          const task=window.__recordFixture('log-result','日志分析结果');task.sessionPath='C:\\LogsFixture\\saved-2';
          tasks['log-result']=task;localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify(tasks));
        })()");
        await WaitRecordUi(web, "window.__logRow('saved-2').querySelector('.device-log-analysis-result button')", "log list receives live submission status");
        await web.ExecuteScriptAsync("window.__logRow('saved-2').querySelector('.device-log-analysis-result button').click()");
        await WaitRecordUi(web, "document.querySelector('.submission-decision-dialog')", "log analysis opens in the log window");
        await web.ExecuteScriptAsync("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
        await RequireJs(web, "!document.querySelector('.submission-decision-dialog')&&!!document.querySelector('.device-log-record-dialog')", "Escape returns from analysis to logs");
        await main.ExecuteScriptAsync(@"(()=>{const tasks=JSON.parse(localStorage.getItem('deskflow.submission-tasks.v1'));
          const task=window.__recordFixture('log-noticket','未提单原因测试');task.sessionPath='C:\\LogsFixture\\saved-4';
          task.response.status='analyzed';task.response.analysis_status='analyzed';task.response.outcome={action:'notify_dingtalk',reason:'测试数据未复现，已通知',summary:'自测说明'};
          tasks['log-noticket']=task;localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify(tasks));
        })()");
        await WaitRecordUi(web, "window.__logRow('saved-4').querySelector('.device-log-title-button')", "no-ticket result synchronizes to logs");
        await web.ExecuteScriptAsync("window.__logRow('saved-4').querySelector('.device-log-title-button').click()");
        await WaitRecordUi(web, "document.querySelector('.device-log-reason-dialog')", "reason opens within the independent log window");
        await RequireJs(main, "!document.querySelector('.device-log-reason-dialog')", "reason does not cover the main window");
        await web.ExecuteScriptAsync("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
        await RequireJs(web, "!document.querySelector('.device-log-reason-dialog')&&!!document.querySelector('.device-log-record-dialog')", "Escape returns from reason to logs");
        await web.ExecuteScriptAsync("window.__logRow('saved-3').querySelector('.device-log-analyze').click()");
        WebViewDialogForm report = null;
        for (int attempt = 0; attempt < 160 && report == null; attempt++)
        {
            report = ((Dictionary<string, WebViewDialogForm>)Get(form, "webViewDialogs")).Values.FirstOrDefault(item => item.DialogType == "monitor-report");
            if (report == null) await Task.Delay(50);
        }
        Require(report != null, "log analysis did not open an independent report window");
        Dictionary<string, object> reportContext = form.GetWebViewDialogContext(report.DialogId);
        Require((string)reportContext["selected_device_serial"] == "fixture-device-A" && (string)reportContext["analysis_record_id"] == "saved-3", "report opened against another device or record");
        await RequireJs(web, "window.__logPrepares.length===1&&window.__logQueries.every(serial=>serial==='fixture-device-A')&&!!document.querySelector('.device-log-record-dialog')", "log window remains pinned and usable after report launch");
        form.CloseWebViewDialog(logs.DialogId, new Dictionary<string, object>());
        Require(!report.IsDisposed, "closing logs destroyed an independent pending report");
        form.CloseWebViewDialog(report.DialogId, new Dictionary<string, object>());
        context["selected_device_serial"] = "fixture-device-B";
        context["selected_device"] = new Dictionary<string, object> { { "serial", "fixture-device-B" }, { "model", "测试设备B" } };
        logs = await OpenRecordWindow(form, "device-logs", context);
        await RequireJs(logs.CoreWebView, "document.querySelector('.device-log-record-heading').textContent.includes('测试设备B')", "another device opens with its own context");
        await CheckRecordGlass(logs);
        form.CloseWebViewDialog(logs.DialogId, new Dictionary<string, object>());
        Console.WriteLine("PASS log record window: native Acrylic, transparent roots/translucent panel/header, pinned device, singleton, offline history, active-log guard, targeted deletion/event refresh, live analysis, Escape back, report handoff, independent close, themes/accents and narrow scroll");
    }
}

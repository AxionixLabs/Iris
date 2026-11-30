using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    [DllImport("dwmapi.dll", EntryPoint="DwmGetWindowAttribute")]
    private static extern int ReadCoastWindowAttribute(IntPtr window,int attribute,out int value,int size);

    private static async Task CheckCoastDecorations(CoreWebView2 web,string label)
    {
        await RequireJs(web,@"(()=>{
          const canvas=document.querySelector('.coastal-scene'),box=canvas.getBoundingClientRect();
          const items=JSON.parse(canvas.dataset.sceneDecorations||'[]');
          const xScale=canvas.clientWidth/box.width,yScale=canvas.clientHeight/box.height;
          const protectedBoxes=[...canvas.parentElement.querySelectorAll('[data-scene-region]')]
            .map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height).map(r=>({x:(r.x-box.x)*xScale,y:(r.y-box.y)*yScale,width:r.width*xScale,height:r.height*yScale}));
          const fineBoxes=[...canvas.parentElement.querySelectorAll('main button,main input,main select,main textarea,main a,main [role=button],main [role=listbox],main img,main video,main canvas,main svg,[data-scene-region=media],[data-scene-region=chrome],[data-scene-region=toolbar],[data-scene-region=overlay],[data-scene-decoration=none]')]
            .map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height).map(r=>({x:(r.x-box.x)*xScale,y:(r.y-box.y)*yScale,width:r.width*xScale,height:r.height*yScale}));
          const main=canvas.parentElement.querySelector('.main'),walker=document.createTreeWalker(main,NodeFilter.SHOW_TEXT),range=document.createRange();
          for(let node=walker.nextNode();node;node=walker.nextNode()){
            if(node.parentElement.closest('script,style,svg,textarea,select'))continue;
            range.selectNodeContents(node);
            for(const r of range.getClientRects())if(r.width&&r.height)fineBoxes.push({x:(r.x-box.x)*xScale,y:(r.y-box.y)*yScale,width:r.width*xScale,height:r.height*yScale});
          }
          if((!items.length&&'"+label+@"'!=='pc tools')||items.length>13)throw Error('Unexpected decoration count: '+items.length);
          for(const [kind,max] of [['bird',5],['boat',2],['palm',6]])if(items.filter(item=>item.kind===kind).length>max)throw Error('Too many decorations: '+kind);
          if(items.filter(item=>item.kind==='palm'&&!item.anchor).length>2)throw Error('More than two offshore island palms');
          if('"+label+@"'!=='narrow settings'&&'"+label+@"'!=='pc tools'&&items.filter(item=>item.kind==='palm'&&item.anchor).length<2)throw Error('Fewer than two control-edge palms');
          if('"+label+@"'==='device page')for(const [kind,min] of [['bird',3],['boat',1],['palm',3]])if(items.filter(item=>item.kind===kind).length<min)throw Error('Main page decoration minimum not reached: '+kind);
          for(const item of items){
            const a=item.bounds;
            const barriers=item.anchor?fineBoxes:protectedBoxes;
            if(barriers.some(b=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y))throw Error('Decoration overlaps protected UI: '+item.kind);
            if(item.anchor&&(a.x<item.anchor.x||a.y<item.anchor.y||a.x+a.width>item.anchor.x+item.anchor.width||a.y+a.height>item.anchor.y+item.anchor.height))throw Error('Palm left its card');
            if(item.anchor&&Math.min(a.x-item.anchor.x,a.y-item.anchor.y,item.anchor.x+item.anchor.width-a.x-a.width,item.anchor.y+item.anchor.height-a.y-a.height)>4.1)throw Error('Palm is away from its control edge');
          }
          const gl=canvas.getContext('webgl2');
          return gl.getError()===gl.NO_ERROR&&window.__coastSpriteCalls>0;
        })()","cached decoration sprites and UI clearance: "+label);
    }

    private static async Task CheckCoastStatusStability(CoreWebView2 web)
    {
        await RequireJs(web,@"(async()=>{
          let clock=document.createElement('span');clock.textContent='00:00';Object.assign(clock.style,{position:'fixed',left:'3px',top:'3px'});document.querySelector('.main').appendChild(clock);
          await new Promise(r=>setTimeout(r,250));
          const canvas=document.querySelector('.coastal-scene'),before=canvas.dataset.sceneDecorations,uploads=window.__coastUploads,frames=window.__coastDraws,sprites=window.__coastSpriteCalls;
          window.__coastAlphaMin=1;window.__coastTrackAlpha=true;
          for(let i=0;i<10;i++){const next=clock.cloneNode(true);next.textContent=i%2?'11:11':'88:88';clock.replaceWith(next);clock=next;await new Promise(r=>setTimeout(r,100))}
          await new Promise(r=>setTimeout(r,100));window.__coastTrackAlpha=false;
          const drawn=window.__coastDraws-frames,decorated=window.__coastSpriteCalls-sprites;
          const drawingStable=JSON.parse(before).length?decorated>=drawn-2:decorated===0;
          const result=drawn>=5&&canvas.dataset.sceneDecorations===before&&window.__coastUploads===uploads&&window.__coastAlphaMin>.99&&drawingStable;
          clock.remove();if(!result)throw Error(JSON.stringify({drawn,decorated,alpha:window.__coastAlphaMin,uploads:window.__coastUploads-uploads}));return true;
        })()","status text changes do not blink or relocate decorations");
    }

    private static async Task CheckCoastPcTools(CoreWebView2 web)
    {
        await web.ExecuteScriptAsync(@"window.__scenePcApi=window.deskflowNative.api;
          window.deskflowNative.api=new Proxy(window.__scenePcApi,{get(target,key){
            if(key==='get_pc_app_status')return async()=>({ok:true,state:'found',name:'桌面应用',install_dir:'C:\\SceneFixture',log_dir:'C:\\SceneFixture\\logs',message:'已发现应用与日志'});
            if(key==='get_pc_app_details')return async()=>({ok:true,state:'found',app_id:'scene-fixture',name:'桌面应用',display_version:'1.0.0',file_version:'1.0.0',product_version:'1.0.0',process_state:'running',process_id:123,windows_version:'Windows 11',windows_build:'26100',architecture:'x64',install_dir:'C:\\SceneFixture',executable_path:'C:\\SceneFixture\\app.exe'});
            if(key==='get_pc_log_files')return async()=>({ok:true,files:Array.from({length:6},(_,i)=>({id:'scene-'+i,name:'application-'+i+'.log',date:'2026-11-30',size_bytes:2048}))});
            return target[key];}});");
        await Click(web,"桌面工具");
        foreach(string tone in new[]{"light","dark"})
        foreach(string accent in new[]{"#F596AA","#813C85"})
        {
            await web.ExecuteScriptAsync("window.deskflowNative.api.save_config({scene_theme:'coast',theme:'"+tone+"',theme_accent:'"+accent+"'})");
            await Task.Delay(900);
            await RequireJs(web,@"(async()=>{
              const main=document.querySelector('main');main.scrollTop=0;await new Promise(r=>setTimeout(r,250));
              const canvas=document.querySelector('.coastal-scene'),regions=JSON.parse(canvas.dataset.sceneRegions),viewport=main.getBoundingClientRect();
              const panels=[...main.querySelectorAll('[data-scene-region=panel]')].filter(e=>{const b=e.getBoundingClientRect();return b.bottom>viewport.top&&b.top<viewport.bottom});
              if(!panels.length||!panels.every(e=>regions.some(r=>r.key===e.dataset.sceneKey)))throw Error('PC panels are missing from the land field');
              if(!panels.every(e=>getComputedStyle(e).backgroundColor.startsWith('rgba(')))throw Error('PC panel materials are opaque');
              if(JSON.parse(canvas.dataset.sceneDecorations).filter(item=>item.anchor).length<2)throw Error('PC status panel lacks safe edge palms: '+JSON.stringify({regions,canvas:[canvas.clientWidth,canvas.getBoundingClientRect().width],status:document.querySelector('[data-scene-key=pc-status]').getBoundingClientRect().toJSON(),height:getComputedStyle(document.querySelector('[data-scene-key=pc-status]')).minHeight,items:JSON.parse(canvas.dataset.sceneDecorations)}));
              if(main.scrollWidth>main.clientWidth+1)throw Error('PC page overflows horizontally');
              return true;
            })()","desktop tools contribute semantic panels and package materials");
            await CheckCoastDecorations(web,"pc tools");
            await CheckCoastStatusStability(web);
            await Capture(web,"coast-pc-"+tone+"-"+(accent=="#F596AA"?"pink":"purple")+".png");
        }
        await RequireJs(web,@"(async()=>{
          const main=document.querySelector('main');main.scrollTop=main.scrollHeight;await new Promise(r=>setTimeout(r,300));
          if(!JSON.parse(document.querySelector('.coastal-scene').dataset.sceneRegions).some(r=>r.key==='pc-preview'))throw Error('Scrolled preview did not form land');
          const probe=document.createElement('section');probe.className='unlisted-panel';Object.assign(probe.dataset,{sceneRegion:'panel',sceneKey:'semantic-probe',sceneDecoration:'none'});
          Object.assign(probe.style,{position:'fixed',left:'250px',top:'330px',width:'400px',height:'100px'});main.appendChild(probe);
          await new Promise(r=>setTimeout(r,250));
          const canvas=document.querySelector('.coastal-scene');if(!JSON.parse(canvas.dataset.sceneRegions).some(r=>r.key==='semantic-probe'))throw Error('Unlisted class was not recognized');
          const before=canvas.dataset.sceneDecorations;probe.className='renamed-panel';await new Promise(r=>setTimeout(r,250));
          if(!JSON.parse(canvas.dataset.sceneRegions).some(r=>r.key==='semantic-probe')||canvas.dataset.sceneDecorations!==before)throw Error('Scene depends on business class names');
          const nested=document.createElement('div');Object.assign(nested.dataset,{sceneRegion:'panel',sceneKey:'nested-probe'});Object.assign(nested.style,{width:'150px',height:'60px'});probe.appendChild(nested);
          await new Promise(r=>setTimeout(r,250));if(JSON.parse(canvas.dataset.sceneRegions).some(r=>r.key==='nested-probe'))throw Error('Nested panels created duplicate terrain');
          probe.hidden=true;await new Promise(r=>setTimeout(r,250));if(JSON.parse(canvas.dataset.sceneRegions).some(r=>r.key==='semantic-probe'))throw Error('Hidden panel remained in terrain');
          probe.hidden=false;probe.style.top='-400px';await new Promise(r=>setTimeout(r,250));if(JSON.parse(canvas.dataset.sceneRegions).some(r=>r.key==='semantic-probe'))throw Error('Offscreen panel remained in terrain');
          probe.remove();main.scrollTop=0;await new Promise(r=>setTimeout(r,250));return true;
        })()","scrolling updates terrain; unlisted and renamed classes keep semantic identity");
        await RequireJs(web,@"(()=>{
          const regions=[...document.querySelectorAll('[data-scene-key]')],keys=regions.map(e=>e.dataset.sceneKey);
          return keys.length===new Set(keys).size&&!document.querySelector('[data-coast-landmark]');
        })()","unique stable scene keys replace coast-specific layout markers");
        await web.ExecuteScriptAsync("window.deskflowNative.api=window.__scenePcApi;delete window.__scenePcApi;");
        Console.WriteLine("PASS semantic PC scene: 5 functional panels, light/dark x 2 accents, live scrolling, materials, class independence and stable decorations");
    }

    private static async Task CheckActivityPanelSizing(MainForm form,CoreWebView2 web)
    {
        var originalSize=form.Size;
        var originalMinimum=form.MinimumSize;
        System.Runtime.ExceptionServices.ExceptionDispatchInfo failure=null;
        await RequireJs(web,@"(async()=>{window.__activityConfig=await window.deskflowNative.api.get_config();return true})()","save isolated activity configuration");
        try
        {
            foreach(bool separate in new[]{false,true})
            foreach(string tone in new[]{"light","dark"})
            {
                await RequireJs(web,"(async()=>{await window.deskflowNative.api.save_config({separate_screen_mode:"+(separate?"true":"false")+",theme:'"+tone+"',theme_accent:'"+(tone=="light"?"#F596AA":"#813C85")+"'});return true})()","activity panel mode and tone");
                await Task.Delay(350);form.ShowMainWindow();await Task.Delay(350);
                await RequireJs(web,@"(()=>{
                  const source=document.querySelector('[data-scene-key=phone-activity]'),panel=source.cloneNode(true);source.style.display='none';source.after(panel);
                  const list=panel.querySelector('.device-operation-list'),count=panel.querySelector('.device-operation-clear-slot small');
                  const latest='<div class=""device-operation-item device-operation-latest success""><i class=""device-operation-latest-status""></i><div class=""device-operation-latest-copy""><span class=""device-operation-latest-head""><span><b>安装测试包</b><em>最近任务</em><em class=""operation-state success"">已完成</em></span><time>10:30:00</time></span><p>示例操作已完成</p><small>位置：C:\\SceneFixture\\records</small></div></div>';
                  const history=i=>'<div class=""device-operation-item device-operation-history info""><i></i><div class=""device-operation-history-copy""><b>手机监听</b><em>示例操作记录 '+i+'</em></div><span class=""device-operation-history-tail""><time>10:29:00</time></span></div>';
                  window.__activityProbe={source,panel,list,set(n){list.innerHTML=n?latest+Array.from({length:n-1},(_,i)=>history(i)).join(''):'<div class=""device-operation-empty"">操作功能后，结果会显示在这里</div>';count.textContent=n+'条';list.scrollTop=0}};
                  return true;
                })()","isolated activity layout fixture");
                await RequireJs(web,@"(async()=>{
                  const p=window.__activityProbe;p.set(0);await new Promise(r=>setTimeout(r,250));p.emptyHeight=p.panel.getBoundingClientRect().height;
                  if(p.emptyHeight<127||p.emptyHeight>160)throw Error('Empty history is not compact: '+p.emptyHeight);
                  return true;
                })()","empty activity remains compact");
                await Task.Delay(700);await Capture(web,"coast-activity-"+(separate?"separate":"normal")+"-"+tone+"-empty.png");
                await RequireJs(web,@"(async()=>{
                  const p=window.__activityProbe;p.set(1);await new Promise(r=>setTimeout(r,150));p.oneHeight=p.panel.getBoundingClientRect().height;
                  p.set(2);await new Promise(r=>setTimeout(r,250));p.twoHeight=p.panel.getBoundingClientRect().height;
                  if(p.oneHeight<p.emptyHeight-1||p.twoHeight<p.oneHeight+10||p.twoHeight>260)throw Error(JSON.stringify({empty:p.emptyHeight,one:p.oneHeight,two:p.twoHeight}));
                  const canvas=document.querySelector('.coastal-scene'),field=JSON.parse(canvas.dataset.sceneRegions).find(r=>r.key==='phone-activity');
                  if(!field||Math.abs(field.height-p.twoHeight*canvas.clientHeight/canvas.getBoundingClientRect().height)>1)throw Error('Island did not follow compact activity height');
                  return true;
                })()","one/two records grow naturally and shoreline follows");
                await Task.Delay(700);await Capture(web,"coast-activity-"+(separate?"separate":"normal")+"-"+tone+"-two.png");
                await RequireJs(web,@"(async()=>{
                  const p=window.__activityProbe;p.set(60);await new Promise(r=>setTimeout(r,250));
                  const box=p.panel.getBoundingClientRect(),host=p.panel.parentElement.getBoundingClientRect();
                  if(box.bottom>host.bottom+1||p.list.scrollHeight<=p.list.clientHeight+20)throw Error(JSON.stringify({height:box.height,bottom:box.bottom,hostBottom:host.bottom,scroll:p.list.scrollHeight,client:p.list.clientHeight}));
                  p.list.scrollTop=p.list.scrollHeight;const last=p.list.lastElementChild.getBoundingClientRect();
                  if(last.bottom>p.list.getBoundingClientRect().bottom+1)throw Error('Last activity is unreachable');
                  p.set(0);await new Promise(r=>setTimeout(r,250));if(Math.abs(p.panel.getBoundingClientRect().height-p.emptyHeight)>1)throw Error('Clearing history left a tall empty island');
                  return true;
                })()","long history scrolls within available space and clearing shrinks it");
                if(tone=="dark")
                {
                    form.MinimumSize=System.Drawing.Size.Empty;form.Size=new System.Drawing.Size(800,500);await Task.Delay(350);
                    await RequireJs(web,@"(async()=>{
                      const p=window.__activityProbe,page=document.querySelector('.main-device-page');p.set(60);await new Promise(r=>setTimeout(r,250));
                      if(page.scrollWidth>page.clientWidth+1||getComputedStyle(p.list).overflowY!=='visible')throw Error('Narrow history: '+JSON.stringify({width:page.clientWidth,scroll:page.scrollWidth,overflow:getComputedStyle(p.list).overflowY,layout:getComputedStyle(p.panel.parentElement).display,viewport:innerWidth}));
                      page.scrollTop=page.scrollHeight;await new Promise(r=>setTimeout(r,150));
                      if(p.list.lastElementChild.getBoundingClientRect().bottom>page.getBoundingClientRect().bottom+1)throw Error('Narrow history last row is unreachable');
                      p.set(0);page.scrollTop=0;return true;
                    })()","narrow activity uses page scrolling and keeps the last row reachable");
                    form.Size=originalSize;form.MinimumSize=originalMinimum;await Task.Delay(300);
                }
                await web.ExecuteScriptAsync("window.__activityProbe.panel.remove();window.__activityProbe.source.style.display='';delete window.__activityProbe;");
                Console.WriteLine("PASS activity panel "+(separate?"separate":"normal")+" "+tone+": empty/one/two/60 records, shoreline, final-row access and clear");
            }
        }
        catch(Exception exception){failure=System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(exception);}
        await RequireJs(web,@"(async()=>{if(window.__activityProbe){window.__activityProbe.panel.remove();window.__activityProbe.source.style.display='';delete window.__activityProbe}const c=window.__activityConfig;await window.deskflowNative.api.save_config({separate_screen_mode:c.separate_screen_mode,theme:c.theme,theme_accent:c.theme_accent});delete window.__activityConfig;return true})()","restore activity layout fixture and configuration");
        form.Size=originalSize;form.MinimumSize=originalMinimum;form.ShowMainWindow();await Task.Delay(300);
        if(failure!=null)failure.Throw();
    }

    private static async Task RunCoastalTheme(MainForm form)
    {
        var view=(WebView2)Get(form,"browser");
        var web=view.CoreWebView2;
        await WaitRecordUi(web,"window.deskflowNative?.api&&document.querySelector('.sidebar')","coastal host ready");
        await WaitRecordUi(web,"window.localStorage.getItem('deskflow.pc-templates-seeded.v2')==='1'","startup template/config synchronization settled");
        await web.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia","{\"features\":[{\"name\":\"prefers-reduced-motion\",\"value\":\"no-preference\"}]}");
        await Click(web,"设置");
        await web.ExecuteScriptAsync(@"window.__coastDraws=0;
          const coastDraw=WebGL2RenderingContext.prototype.drawArrays;
          WebGL2RenderingContext.prototype.drawArrays=function(...args){if(this.canvas.classList.contains('coastal-scene'))window.__coastDraws++;return coastDraw.apply(this,args)};
          window.__coastUploads=0;const coastUpload=WebGL2RenderingContext.prototype.texImage2D;
          WebGL2RenderingContext.prototype.texImage2D=function(...args){if(this.canvas.classList.contains('coastal-scene'))window.__coastUploads++;return coastUpload.apply(this,args)};
          window.__coastSpriteCalls=0;const coastSprites=WebGL2RenderingContext.prototype.drawArraysInstanced;
          WebGL2RenderingContext.prototype.drawArraysInstanced=function(...args){if(this.canvas.classList.contains('coastal-scene'))window.__coastSpriteCalls++;return coastSprites.apply(this,args)};
          window.__coastTrackAlpha=false;window.__coastAlphaMin=1;const coastInstances=WebGL2RenderingContext.prototype.bufferSubData;
          WebGL2RenderingContext.prototype.bufferSubData=function(...args){if(window.__coastTrackAlpha&&this.canvas.classList.contains('coastal-scene')&&args[2] instanceof Float32Array){for(let i=6;i<args[2].length;i+=8)window.__coastAlphaMin=Math.min(window.__coastAlphaMin,args[2][i])}return coastInstances.apply(this,args)};
          window.__coastErrors=[];window.addEventListener('error',e=>window.__coastErrors.push(e.message));
          window.__coastClicks=[];window.addEventListener('click',e=>{const b=e.target.closest('button');if(b)window.__coastClicks.push([b.textContent.trim(),e.isTrusted])},true);");
        foreach(string tone in new[]{"light","dark"})
        foreach(string accent in new[]{"#F596AA","#813C85"})
        {
            await RequireJs(web,@"(async()=>{
              await window.deskflowNative.api.save_config({scene_theme:'coast',theme:'"+tone+@"',theme_accent:'"+accent+@"'});
              return true;
            })()","save coastal configuration");
            await WaitRecordUi(web,"document.documentElement.dataset.sceneTheme==='coast'&&document.querySelector('.app-shell.theme-"+tone+" .coastal-scene.is-ready')","coast shader and palette");
            await WaitRecordUi(web,"document.querySelector('.settings-page .font-setting-control input')","coastal settings stayed selected after startup");
            await Task.Delay(850);
            Require(!(bool)Get(form,"nativeBackdropActive"),"Coastal theme retained native Acrylic");
            Require(view.DefaultBackgroundColor.A==255,"Coastal WebView must be opaque");
            await RequireJs(web,@"(()=>{
              const c=document.querySelector('.coastal-scene');
              const details={canvas:[c.width,c.height,c.dataset.sceneFps,getComputedStyle(c).opacity],regions:['.topbar','.sidebar','.main','.app-footer'].map(s=>[s,getComputedStyle(document.querySelector(s)).backgroundColor]),panels:[...document.querySelectorAll('.settings-group')].map(e=>getComputedStyle(e).backgroundColor),blur:[...document.querySelectorAll('*')].filter(e=>getComputedStyle(e).backdropFilter!=='none').map(e=>e.className)};
              window.__coastMaterialDetails=details;
              const valid=c.width*c.height<=905000&&c.width>300&&c.dataset.sceneFps==='30'&&
                ['.topbar','.sidebar','.main','.app-footer'].every(s=>getComputedStyle(document.querySelector(s)).backgroundColor==='rgba(0, 0, 0, 0)')&&
                getComputedStyle(c).pointerEvents==='none'&&getComputedStyle(c).position==='absolute'&&getComputedStyle(c).opacity==='1'&&
                [...document.querySelectorAll('.settings-group')].every(e=>getComputedStyle(e).backgroundColor.startsWith('rgba('))&&
                [...document.querySelectorAll('*')].every(e=>getComputedStyle(e).backdropFilter==='none');
              if(!valid)throw Error(JSON.stringify(details));return true;
            })()","settings wash, transparent chrome, pixel budget and no blur");
            if(WindowsAcrylicBackdrop.WindowsBuild>=22000){
                int corner;
                Require(ReadCoastWindowAttribute(form.Handle,33,out corner,4)==0&&corner==2,"Coast lost native rounded corners");
            }
            await web.CallDevToolsProtocolMethodAsync("DOM.enable","{}");
            await web.CallDevToolsProtocolMethodAsync("CSS.enable","{}");
            var document=JsonUtil.CreateSerializer().Deserialize<Dictionary<string,object>>(await web.CallDevToolsProtocolMethodAsync("DOM.getDocument","{}"));
            int rootNode=Convert.ToInt32(((Dictionary<string,object>)document["root"])["nodeId"]);
            var inputNode=JsonUtil.CreateSerializer().Deserialize<Dictionary<string,object>>(await web.CallDevToolsProtocolMethodAsync("DOM.querySelector","{\"nodeId\":"+rootNode+",\"selector\":\".font-setting-control input\"}"));
            int nodeId=Convert.ToInt32(inputNode["nodeId"]);
            Require(nodeId>0,"Coastal settings focus target was not mounted");
            await web.CallDevToolsProtocolMethodAsync("CSS.forcePseudoState","{\"nodeId\":"+nodeId+",\"forcedPseudoClasses\":[\"focus\",\"focus-visible\"]}");
            await Task.Delay(200);
            await RequireJs(web,@"(()=>{
              const input=document.querySelector('.font-setting-control input');
              const accent=getComputedStyle(input).getPropertyValue('--df-accent').trim();
              const expected='rgb('+[1,3,5].map(i=>parseInt(accent.slice(i,i+2),16)).join(', ')+')';
              return getComputedStyle(input).borderTopColor===expected;
            })()","coastal input focus remains visible");
            await web.CallDevToolsProtocolMethodAsync("CSS.forcePseudoState","{\"nodeId\":"+nodeId+",\"forcedPseudoClasses\":[]}");
            await CheckCoastDecorations(web,tone+" "+accent);
            await RequireJs(web,"JSON.parse(document.querySelector('.coastal-scene').dataset.sceneDecorations).some(item=>item.kind==='palm'&&item.anchor)","a palm can decorate a main-content card");
            await Capture(web,"coast-settings-"+tone+"-"+(accent=="#F596AA"?"pink":"purple")+".png");
            Console.WriteLine("PASS coast palette "+tone+" "+accent+": transparent chrome/settings, opaque WebView and rounded corners");
        }
        await CheckCoastStatusStability(web);
        await RequireJs(web,@"(async()=>{
          const canvas=document.querySelector('.coastal-scene'),bounds=canvas.getBoundingClientRect();
          const palm=JSON.parse(canvas.dataset.sceneDecorations).find(item=>item.anchor),a=palm.bounds;
          const blocker=document.createElement('button');blocker.id='coast-content-probe';blocker.textContent='占位';
          Object.assign(blocker.style,{position:'fixed',left:(bounds.x+a.x*bounds.width/canvas.clientWidth)+'px',top:(bounds.y+a.y*bounds.height/canvas.clientHeight)+'px',width:(a.width*bounds.width/canvas.clientWidth)+'px',height:(a.height*bounds.height/canvas.clientHeight)+'px'});
          document.querySelector('.main').appendChild(blocker);
          await new Promise(r=>setTimeout(r,1000));
          const b=blocker.getBoundingClientRect(),x=(b.x-bounds.x)*canvas.clientWidth/bounds.width,y=(b.y-bounds.y)*canvas.clientHeight/bounds.height;
          const result=JSON.parse(canvas.dataset.sceneDecorations).every(item=>!item.anchor||item.bounds.x+item.bounds.width<=x||item.bounds.x>=x+b.width*canvas.clientWidth/bounds.width||item.bounds.y+item.bounds.height<=y||item.bounds.y>=y+b.height*canvas.clientHeight/bounds.height);
          blocker.remove();await new Promise(r=>setTimeout(r,250));return result;
        })()","new content makes card palms choose a safe position");
        var originalSize=form.Size;
        form.Size=new System.Drawing.Size(1000,625);await Task.Delay(900);
        await RequireJs(web,"document.querySelector('.main').scrollWidth<=document.querySelector('.main').clientWidth+1","narrow coastal settings have no horizontal overflow");
        await CheckCoastDecorations(web,"narrow settings");
        await Capture(web,"coast-settings-narrow.png");
        form.Size=originalSize;await Task.Delay(250);
        await CheckCoastPcTools(web);
        await RequireJs(web,@"(async()=>{
          const api=window.deskflowNative.api;
          await api.save_config({scene_theme:'coast',theme:'light',theme_accent:'#DE7622'});
          return (await api.get_config()).scene_theme==='coast';
        })()","coast persists through config read");
        await Task.Delay(500);
        await Click(web,"手机工具");
        await Task.Delay(900);
        await RequireJs(web,@"(async()=>{
          const positions=()=>JSON.parse(document.querySelector('.coastal-scene').dataset.sceneDecorations).map(({kind,x,y})=>[kind,x,y]);
          const before=positions();window.focusSearch(false,'settings');await new Promise(r=>setTimeout(r,200));window.focusSearch(false,'device');await new Promise(r=>setTimeout(r,900));
          const after=positions();return ['palm','boat','bird'].every(kind=>JSON.stringify(before.filter(item=>item[0]===kind))!==JSON.stringify(after.filter(item=>item[0]===kind)));
        })()","returning to a page creates a new decoration arrangement");
        await Capture(web,"coast-device-light.png");
        await CheckCoastStatusStability(web);
        await CheckCoastDecorations(web,"device page");
        await RequireJs(web,"[...document.querySelectorAll('.device-selector-bar,.release-package-card')].every(e=>getComputedStyle(e).backgroundColor.startsWith('rgba('))","device panels use the same light wash as settings");
        form.ShowMainWindow();await Task.Delay(250);
        await RequireJs(web,@"(async()=>{
          const start=window.__coastDraws,started=performance.now();await new Promise(r=>setTimeout(r,1100));
          const count=window.__coastDraws-start,elapsed=performance.now()-started;
          window.__coastFrameSample={count,elapsed,fps:count*1000/elapsed,hidden:document.hidden};
          if(window.__coastFrameSample.fps>33)throw Error(JSON.stringify(window.__coastFrameSample));
          return count>=3||document.hidden||!document.hasFocus();
        })()","coast draws within 30 FPS budget");

        await web.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia","{\"features\":[{\"name\":\"prefers-reduced-motion\",\"value\":\"reduce\"}]}");
        await Task.Delay(300);
        await RequireJs(web,@"(async()=>{
          const c=document.querySelector('.coastal-scene');const start=window.__coastDraws,sprites=window.__coastSpriteCalls;
          await new Promise(r=>setTimeout(r,300));return c.dataset.sceneMotion==='still'&&window.__coastDraws===start&&window.__coastSpriteCalls===sprites;
        })()","reduced motion keeps a static scene");
        await web.CallDevToolsProtocolMethodAsync("Emulation.setEmulatedMedia","{\"features\":[{\"name\":\"prefers-reduced-motion\",\"value\":\"no-preference\"}]}");
        await Task.Delay(250);

        form.Hide();await Task.Delay(350);
        await RequireJs(web,@"(async()=>{const start=window.__coastDraws,sprites=window.__coastSpriteCalls;await new Promise(r=>setTimeout(r,250));return window.__coastDraws===start&&window.__coastSpriteCalls===sprites})()","hidden native window pauses scene and decorations");
        form.ShowMainWindow();await Task.Delay(450);
        Require(form.Visible,"Native window did not return");
        await WaitRecordUi(web,"document.querySelector('.coastal-scene').dataset.sceneMotion===(document.hidden?'paused':'running')","scene follows visibility after native window returns");

        // Simulate a device only in this isolated test profile. No ADB is installed here.
        await web.ExecuteScriptAsync(@"const realCoastApi=window.deskflowNative.api;window.__coastDevices=[];window.__coastBeforeEmpty=window.__coastUploads;
          window.deskflowNative.api=new Proxy(realCoastApi,{get(target,key){
            if(key==='get_android_devices')return async()=>({ok:true,initialized:true,adb_available:true,devices:window.__coastDevices});
            if(key==='start_android_screen_mirror')return async serial=>({ok:true,active:true,ready:false,serial,backend:'scrcpy-stream'});
            return Reflect.get(target,key);
          }});");
        await RequireJs(web,"(async()=>{await window.deskflowNative.api.save_config({separate_screen_mode:false});return true})()","normal preview mode");
        await web.ExecuteScriptAsync("window.focusSearch(false,'device')");
        await WaitRecordUi(web,"document.querySelector('.main-device-page')","device page before simulated preview");
        await web.ExecuteScriptAsync("document.querySelector('button[aria-label=\"刷新设备\"]').click()");
        await WaitRecordUi(web,"document.querySelector('.device-empty')&&window.__coastUploads>window.__coastBeforeEmpty","new empty-device panel rebuilds island field");
        await Task.Delay(800);await Capture(web,"coast-empty-device-light.png");
        await web.ExecuteScriptAsync("window.__coastDevices=[{serial:'COAST-TEST',state:'device',model:'Coast preview',resolution:'1080 x 1920'}];document.querySelector('button[aria-label=\"刷新设备\"]').click()");
        await WaitRecordUi(web,"document.querySelector('.coastal-scene[data-scene-fps=\"15\"]')","video lowers scene budget");
        await RequireJs(web,@"(async()=>{const start=window.__coastDraws,started=performance.now();await new Promise(r=>setTimeout(r,1100));const count=window.__coastDraws-start,elapsed=performance.now()-started;window.__coastVideoFrameSample={count,elapsed,fps:count*1000/elapsed};if(window.__coastVideoFrameSample.fps>17)throw Error(JSON.stringify(window.__coastVideoFrameSample));return count>=3||document.hidden||!document.hasFocus()})()","active preview keeps scene within 15 FPS budget");
        await Capture(web,"coast-normal-light.png");
        await RequireJs(web,"document.querySelector('[data-scene-key=\"phone-monitor\"][data-scene-region=\"panel\"]')!==null","monitor panel joins island geometry");
        await CheckActivityPanelSizing(form,web);

        await RequireJs(web,@"(async()=>{
          const c=document.querySelector('.coastal-scene');window.__coastContextControl=c.getContext('webgl2').getExtension('WEBGL_lose_context');window.__coastContextControl.loseContext();
          await new Promise(r=>setTimeout(r,150));return !c.classList.contains('is-ready');
        })()","lost graphics context falls back to static background");
        await RequireJs(web,@"(async()=>{
          window.__coastContextControl.restoreContext();
          await new Promise(r=>setTimeout(r,600));return !!document.querySelector('.coastal-scene.is-ready');
        })()","graphics context restoration recreates renderer");

        await Click(web,"设置");
        await RequireJs(web,"(()=>{const b=document.querySelector('.scene-theme-swatch.is-classic')?.closest('button');if(!b)return false;b.click();return true})()","choose classic theme");
        await WaitRecordUi(web,"document.documentElement.dataset.sceneTheme==='none'&&!document.querySelector('.coastal-scene')","classic switch disposes scene");
        Require((bool)Get(form,"nativeBackdropActive")&&view.DefaultBackgroundColor.A==0,"Classic Acrylic did not recover");
        await RequireJs(web,"(()=>{const b=document.querySelector('.scene-theme-swatch.is-coast')?.closest('button');if(!b)return false;b.click();return true})()","choose coast theme");
        await WaitRecordUi(web,"document.querySelector('.coastal-scene.is-ready')","coast can be reentered");

        foreach(string type in new[]{"submission-records","device-logs","clipboard"}){
            var opened=form.OpenWebViewDialog(type,new Dictionary<string,object>());
            var dialogs=(Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs");
            var dialog=dialogs[(string)opened["dialog_id"]];
            for(int i=0;dialog.CoreWebView==null&&i<100;i++)await Task.Delay(50);
            await WaitRecordUi(dialog.CoreWebView,"document.documentElement.dataset.sceneTheme==='coast'","detached "+type+" receives theme");
            Require(!(bool)typeof(WebViewDialogForm).GetField("nativeBackdropActive",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(dialog),type+" retained Acrylic");
            await Capture(dialog.CoreWebView,"coast-"+type+".png");
            dialog.Close();
        }
        foreach(string tone in new[]{"light","dark"}){
            await RequireJs(web,"(async()=>{await window.deskflowNative.api.save_config({theme:'"+tone+"'});return true})()","screenshot follows coast tone");
            typeof(MainForm).GetField("pendingScreenshot",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(form,ToolbarCapture(System.Drawing.Color.FromArgb(40,90,110)));
            var opened=form.OpenWebViewDialog("screenshot",new Dictionary<string,object>());
            var dialog=((Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs"))[(string)opened["dialog_id"]];
            for(int i=0;dialog.CoreWebView==null&&i<100;i++)await Task.Delay(50);
            await WaitRecordUi(dialog.CoreWebView,"document.querySelector('.screenshot-overlay.theme-"+tone+" .screenshot-canvas')","coastal screenshot ready");
            await Task.Delay(250);
            await Capture(dialog.CoreWebView,"coast-screenshot-"+tone+".png");
            await RequireJs(dialog.CoreWebView,@"(()=>{
              const c=document.querySelector('.screenshot-canvas'),pixel=[...c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data];
              window.__coastScreenshotPixel=pixel;
              return pixel[3]===255&&
                [...document.querySelectorAll('.screenshot-hint,.screenshot-history-panel')].every(e=>getComputedStyle(e).backdropFilter==='none');
            })()","coastal screenshot has flat controls");
            await RequireJs(web,"(async()=>{await window.deskflowNative.api.save_config({scene_theme:'none'});return true})()","compare screenshot with classic theme");
            await WaitRecordUi(dialog.CoreWebView,"document.documentElement.dataset.sceneTheme==='none'","screenshot classic baseline");
            await RequireJs(dialog.CoreWebView,@"(()=>{const c=document.querySelector('.screenshot-canvas'),pixel=[...c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data];return JSON.stringify(pixel)===JSON.stringify(window.__coastScreenshotPixel)})()","scene does not change screenshot canvas pixels");
            await RequireJs(web,"(async()=>{await window.deskflowNative.api.save_config({scene_theme:'coast'});return true})()","restore coast after screenshot comparison");
            form.CloseScreenshot(true);
        }
        await RequireJs(web,"window.__coastErrors.length===0","no runtime errors");
        web.Reload();await Task.Delay(800);
        await WaitRecordUi(web,"document.documentElement.dataset.sceneTheme==='coast'&&document.querySelector('.coastal-scene.is-ready')","coast restores after reload");
        Console.WriteLine("PASS coast: palettes/accents, transparent chrome/panels, native opaque window/corners, focus/narrow layout, frame budgets, hidden/reduced motion, context recovery, classic toggle, detached windows, screenshot pixels and reload.");
    }
}

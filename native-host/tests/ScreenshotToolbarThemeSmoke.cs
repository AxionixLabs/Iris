using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using DeskFlow.Native;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static partial class DisplayModeSmoke
{
    private static Dictionary<string, object> ToolbarCapture(Color color)
    {
        using (Bitmap bitmap=new Bitmap(1280,720))
        using (Graphics graphics=Graphics.FromImage(bitmap))
        using (MemoryStream stream=new MemoryStream())
        {
            graphics.Clear(color);
            bitmap.Save(stream,ImageFormat.Png);
            return new Dictionary<string,object>{{"ok",true},{"capture_id",Guid.NewGuid().ToString("N")},
                {"width",1280},{"height",720},{"data","data:image/png;base64,"+Convert.ToBase64String(stream.ToArray())}};
        }
    }

    private static async Task ToolbarMouse(CoreWebView2 web,string type,double x,double y)
    {
        await web.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",JsonUtil.CreateSerializer().Serialize(new {
            type=type,x=x,y=y,button=type=="mouseMoved"?"none":"left",clickCount=type=="mouseMoved"?0:1
        }));
    }

    private static async Task HoverToolbarButton(CoreWebView2 web,string title)
    {
        string json=await web.ExecuteScriptAsync("JSON.stringify((()=>{const e=document.querySelector('.screenshot-toolbar-float button[title="+JsonUtil.CreateSerializer().Serialize(title)+"]'),r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})())");
        var point=JsonUtil.CreateSerializer().Deserialize<Dictionary<string,double>>(JsonUtil.CreateSerializer().Deserialize<string>(json));
        await ToolbarMouse(web,"mouseMoved",point["x"],point["y"]);
        await Task.Delay(180);
    }

    private const string CheckToolbarPalette=@"(()=>{
      const root=document.querySelector('.screenshot-overlay'),toolbar=root.querySelector('.screenshot-toolbar-float'),style=getComputedStyle(root);
      for(const element of root.querySelectorAll('.screenshot-history-panel,.screenshot-toolbar-float,.screenshot-annotation-subtoolbar,.screenshot-hint,.screenshot-toast')){
        const material=getComputedStyle(element),filter=material.backdropFilter||material.webkitBackdropFilter||'';
        if(!/blur\(/.test(filter)||material.backgroundImage==='none'||material.boxShadow==='none')throw Error('Screenshot material was reset to a static surface');
      }
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const context=canvas.getContext('2d');
      const rgb=color=>{context.clearRect(0,0,1,1);context.fillStyle=color;context.fillRect(0,0,1,1);return [...context.getImageData(0,0,1,1).data].slice(0,3)};
      const token=name=>rgb(style.getPropertyValue(name));
      const same=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<=1);
      const luminance=color=>color.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
      const ratio=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
      const blend=(a,b,alpha)=>a.map((v,i)=>v*alpha+b[i]*(1-alpha));
      const results=[];
      for(const button of toolbar.querySelectorAll('button')){
        const glyph=rgb(getComputedStyle(button.querySelector('svg')).color),text=rgb(getComputedStyle(button.querySelector('span')).color);
        const expected=button.disabled?'--df-ui-text':button.classList.contains('save')?'--df-ui-success-icon':button.classList.contains('cancel')?'--df-ui-danger-icon':'--df-screenshot-tool-icon';
        if(!same(glyph,token(expected)))throw Error(button.title+' glyph lost semantic color');
        const emphasized=!button.disabled&&(button.matches(':hover')||button.classList.contains('active'));
        if(!same(text,token(emphasized?'--df-ui-strong':'--df-ui-text')))throw Error(button.title+' text is not neutral');
        if(!button.disabled){
          const buttonColor=getComputedStyle(button).backgroundColor;
          for(const desktop of [[0,0,0],[255,255,255]])for(const name of ['--df-ui-surface','--df-ui-control']){
            let background=blend(token(name),desktop,.88);
            background=blend([255,255,255],background,root.classList.contains('theme-light')?.45:.08);
            if(!buttonColor.startsWith('rgba('))background=rgb(buttonColor);
            if(ratio(glyph,background)<3)throw Error(button.title+' icon contrast too low: '+ratio(glyph,background));
          }
        }
        results.push({title:button.title,disabled:button.disabled,glyph,text});
      }
      const box=root.querySelector('.screenshot-toolbar-stack').getBoundingClientRect();
      if(box.left<-.5||box.top<-.5||box.right>innerWidth+.5||box.bottom>innerHeight+.5)throw Error('Toolbar escaped viewport');
      const quick=root.querySelector('.screenshot-quick-submit');
      if(!same(rgb(getComputedStyle(quick.querySelector('svg')).color),token('--df-accent-foreground')))throw Error('Primary action lost its contrasting foreground');
      for(const swatch of root.querySelectorAll('.screenshot-color-palette button')){
        const s=getComputedStyle(swatch);
        if(!same(rgb(s.backgroundColor),rgb(s.getPropertyValue('--swatch'))))throw Error('Annotation ink swatch was tinted');
      }
      const annotation=root.querySelector('.screenshot-annotation-subtoolbar');
      if(annotation){
        const overlay=getComputedStyle(annotation,'::before');
        if(parseFloat(overlay.width)>annotation.clientWidth+1||parseFloat(overlay.height)>annotation.clientHeight+1)throw Error('Annotation material escaped its own toolbar');
      }
      window.__toolbarPaletteResults=results;
      return true;
    })()";

    private static async Task<double> ToolbarTextureVariation(CoreWebView2 web,Dictionary<string,double> box)
    {
        using(MemoryStream stream=new MemoryStream())
        {
            await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
            stream.Position=0;
            using(Bitmap image=new Bitmap(stream))
            {
                double scale=image.Width/box["viewport"];
                int left=(int)((box["x"]+15)*scale),right=(int)((box["x"]+box["width"]-15)*scale);
                int y=(int)((box["y"]+box["height"]/2)*scale);
                double sum=0;
                for(int x=left+1;x<right;x++)
                {
                    Color a=image.GetPixel(x-1,y),b=image.GetPixel(x,y);
                    sum+=(Math.Abs(a.R-b.R)+Math.Abs(a.G-b.G)+Math.Abs(a.B-b.B))/3.0;
                }
                return sum/Math.Max(1,right-left-1);
            }
        }
    }

    private static async Task CheckScreenshotMaterialRendering(CoreWebView2 web,string theme)
    {
        // Flat black/white sources prove contrast, but cannot reveal a lost blur.
        // Put a high-frequency synthetic texture on the displayed canvas only.
        string json=await web.ExecuteScriptAsync(@"JSON.stringify((()=>{
          const c=document.querySelector('.screenshot-canvas'),r=c.getBoundingClientRect(),ctx=c.getContext('2d'),step=Math.max(1,Math.round(c.width/r.width*4));
          for(let x=0;x<c.width;x+=step){ctx.fillStyle=Math.floor(x/step)%2?'#fff':'#000';ctx.fillRect(x,0,step,c.height)}
          const t=document.querySelector('.screenshot-toolbar-float'),b=t.getBoundingClientRect();
          for(const child of t.children)child.style.visibility='hidden';
          return {x:b.x,y:b.y,width:b.width,height:b.height,viewport:innerWidth}
        })())");
        var box=JsonUtil.CreateSerializer().Deserialize<Dictionary<string,double>>(JsonUtil.CreateSerializer().Deserialize<string>(json));
        await Task.Delay(150);
        double blurred=await ToolbarTextureVariation(web,box);
        await Capture(web,"toolbar-glass-"+theme+"-blurred.png");
        await web.ExecuteScriptAsync(@"document.querySelector('.screenshot-toolbar-float').style.setProperty('backdrop-filter','none','important')");
        await Task.Delay(150);
        double unblurred=await ToolbarTextureVariation(web,box);
        await Capture(web,"toolbar-glass-"+theme+"-unblurred.png");
        await web.ExecuteScriptAsync(@"const t=document.querySelector('.screenshot-toolbar-float');t.style.removeProperty('backdrop-filter');for(const child of t.children)child.style.removeProperty('visibility')");
        Require(unblurred>1&&blurred<unblurred*.55,
            "Screenshot material did not blur captured texture in "+theme+": blurred="+blurred+", unblurred="+unblurred);
        Console.WriteLine("PASS screenshot material pixels "+theme+": edge variation "+unblurred.ToString("F2")+" -> "+blurred.ToString("F2"));
    }

    private static async Task RunScreenshotToolbarTheme(MainForm form)
    {
        CoreWebView2 main=((WebView2)Get(form,"browser")).CoreWebView2;
        int cases=0;
        foreach(string theme in new[]{"dark","light"})foreach(string accent in new[]{"#F596AA","#813C85"})foreach(Color desktop in new[]{Color.Black,Color.White})
        {
            await main.ExecuteScriptAsync("deskflowNative.api.save_config({theme:'"+theme+"',theme_accent:'"+accent+"'})");
            typeof(MainForm).GetField("pendingScreenshot",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(form,ToolbarCapture(desktop));
            var opened=form.OpenWebViewDialog("screenshot",new Dictionary<string,object>());
            var dialog=((Dictionary<string,WebViewDialogForm>)Get(form,"webViewDialogs"))[(string)opened["dialog_id"]];
            for(int i=0;(dialog.CoreWebView==null||!(bool)typeof(WebViewDialogForm).GetField("contentReady",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(dialog))&&i<160;i++)await Task.Delay(50);
            Require(dialog.CoreWebView!=null,"Synthetic screenshot did not initialize");
            CoreWebView2 web=dialog.CoreWebView;
            bool narrow=accent=="#F596AA";
            dialog.ClientSize=new Size(narrow?720:1280,narrow?520:720);
            await Task.Delay(150);
            await WaitRecordUi(web,"document.querySelector('.screenshot-overlay.theme-"+theme+"')?.dataset.themeAccent==='"+accent+"'","screenshot theme/accent");
            await RequireJs(web,@"['.screenshot-hint','.screenshot-history-panel'].every(selector=>{
              const e=document.querySelector(selector);if(!e)return false;const s=getComputedStyle(e);
              return s.backdropFilter.includes('blur(')&&s.backgroundImage!=='none'&&s.boxShadow!=='none'
            })","screenshot hint and history retain their glass material");
            await ToolbarMouse(web,"mouseMoved",350,100);
            await ToolbarMouse(web,"mousePressed",350,100);
            await ToolbarMouse(web,"mouseMoved",narrow?670:980,245);
            await ToolbarMouse(web,"mouseReleased",narrow?670:980,245);
            await WaitRecordUi(web,"document.querySelector('.screenshot-toolbar-float')","screenshot toolbar");
            await Task.Delay(100);
            await RequireJs(web,CheckToolbarPalette,"toolbar defaults in "+theme+"/"+accent);
            foreach(string title in new[]{"保存到本地","取消截图","清除标注"}){
                await HoverToolbarButton(web,title);
                await RequireJs(web,CheckToolbarPalette,"toolbar hover/disabled in "+theme+"/"+accent+"/"+title);
            }
            await web.ExecuteScriptAsync("document.querySelector('[title=\"画笔标注\"]').click()");
            await WaitRecordUi(web,"document.querySelector('.screenshot-annotation-subtoolbar')","annotation controls");
            await RequireJs(web,CheckToolbarPalette,"toolbar selection and annotation expansion");
            await web.ExecuteScriptAsync("document.querySelector('[title=\"重新框选\"]').focus()");
            await web.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\"keyDown\",\"key\":\"Tab\",\"code\":\"Tab\",\"windowsVirtualKeyCode\":9}");
            await web.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\"keyUp\",\"key\":\"Tab\",\"code\":\"Tab\",\"windowsVirtualKeyCode\":9}");
            await RequireJs(web,"document.activeElement.closest('.screenshot-toolbar-float')&&document.activeElement.matches(':focus-visible')&&getComputedStyle(document.activeElement).outlineWidth==='0px'","Tab navigation remains active without the outer focus frame");
            await RequireJs(web,"(()=>{const c=document.querySelector('.screenshot-canvas'),r=c.getBoundingClientRect(),s=document.querySelector('.screenshot-selection').getBoundingClientRect();const x=Math.floor((s.x+s.width/2-r.x)/r.width*c.width),y=Math.floor((s.y+s.height/2-r.y)/r.height*c.height);return [...c.getContext('2d').getImageData(x,y,1,1).data].slice(0,3).every(v=>v==="+(desktop==Color.Black?"0":"255")+")})()","toolbar theme did not modify selected screenshot pixels");
            await Capture(web,"toolbar-theme-"+theme+"-"+accent.Substring(1)+"-"+(desktop==Color.Black?"black":"white")+".png");
            await web.ExecuteScriptAsync("document.querySelector('[title=\"文字标注\"]').click()");
            await ToolbarMouse(web,"mouseMoved",450,160);
            await ToolbarMouse(web,"mousePressed",450,160);
            await ToolbarMouse(web,"mouseReleased",450,160);
            await WaitRecordUi(web,"document.querySelector('.screenshot-inline-text')","annotation text input");
            await RequireJs(web,"(()=>{const s=getComputedStyle(document.querySelector('.screenshot-inline-text'));return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.backgroundImage==='none'})()","annotation text input stays transparent in both themes");
            if(accent=="#813C85"&&desktop==Color.White)await CheckScreenshotMaterialRendering(web,theme);
            form.CloseScreenshot(true);
            cases++;
        }
        Console.WriteLine("PASS screenshot toolbar: "+cases+" theme/accent/background combinations, semantic glyphs, neutral text, default/hover/active/disabled/focus, icon contrast, 720/1280px layouts, palette, material blur/bounds, transparent text input and untouched screenshot pixels");
    }
}

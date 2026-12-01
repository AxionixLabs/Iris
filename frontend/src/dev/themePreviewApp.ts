import {createBrowserMockApi} from '../platform/browserMock'
import {themePackageLoader} from '../themes/themePackageRegistry'
import type {ThemeManifest} from '../themes/types'

export type PreviewPayload={manifest:ThemeManifest;css:string;variables:Record<string,string>;tone:'dark'|'light';page:string}
declare global {interface Window {__themePreview?:PreviewPayload}}
const payload=window.parent.__themePreview
if(!import.meta.env.DEV||window.parent===window||!payload)throw Error('预览入口只允许由本机主题工作台打开')
// Isolate drafts/tasks from the developer's normal application storage.
const memory=new Map<string,string>()
Object.defineProperty(window,'localStorage',{value:{get length(){return memory.size},clear:()=>memory.clear(),getItem:(key:string)=>memory.get(key)??null,key:(index:number)=>[...memory.keys()][index]??null,removeItem:(key:string)=>memory.delete(key),setItem:(key:string,value:string)=>memory.set(key,String(value))}})
const now=Date.now()
localStorage.setItem('deskflow.submission-tasks.v1',JSON.stringify(Object.fromEntries(['failed','analyzed'].map((status,index)=>['theme-sample-'+status,{feature:index?'示例：设备连接后界面状态未刷新':'示例：等待提示与失败状态',sessionPath:'D:\\Theme Preview',operationId:'sample-'+status,updatedAt:now-index*60000,response:{ok:true,submissionId:'theme-sample-'+status,status,echo:true,analysisRevision:1,receivedAt:new Date(now-index*60000).toISOString(),failure:status==='failed'?{message:'示例提示：未填写指派人，请补充后重试。',retryable:true}:undefined,analysis:status==='analyzed'?{title:'设备连接后界面状态未刷新',assignedTo:'tester',steps:['连接设备','打开手机工具'],actualResult:'设备状态未更新',expectedResult:'显示已连接'}:undefined}}]))))
const mock=createBrowserMockApi()
await mock.save_config({theme:payload.tone,scene_theme:payload.manifest.id==='classic'?'none':payload.manifest.id,separate_screen_mode:true})
mock.get_webview_dialog_context=async()=>({ok:true,selected_device:(await mock.get_android_devices()).devices[0],session:{screenshot_only:true,session_id:'theme-preview',duration_seconds:0,path:'',session_path:'',device:''}})
window.deskflowNative={api:mock}
document.documentElement.classList.add('native-host')
const load=themePackageLoader.load.bind(themePackageLoader)
themePackageLoader.load=async(id,includeScene)=>{
 const loaded=await load(id,includeScene)
 const manifest={...payload.manifest,assets:payload.manifest.assets.logo.startsWith('data:')?payload.manifest.assets:loaded.manifest.assets}
 try{await themePackageLoader.ensureFonts(manifest)}catch(error){window.parent.postMessage({kind:'theme-preview-error',message:String(error instanceof Error?error.message:error)},location.origin);throw error}
 return{...loaded,manifest}
}
await import('../main')
const style=document.createElement('style');style.textContent=payload.css
const activate=()=>{
 if(document.documentElement.dataset.themePackage!==payload.manifest.id)return false
 if(payload.page==='capture'&&!window.openScreenshot)return false
 if(['settings','desktop'].includes(payload.page)&&(!window.focusSearch||!document.querySelector('.device-select-trigger:enabled')))return false
 const expected:Record<string,string>={records:'.submission-records-dialog',clipboard:'.clipboard-popup',editor:'.monitor-dialog-window'}
 if(expected[payload.page]&&!document.querySelector(expected[payload.page]))return false
 document.head.appendChild(style)
 if(payload.page==='settings')window.focusSearch?.(false,'settings')
 if(payload.page==='desktop')window.focusSearch?.(false,'pc-desktop')
 if(payload.page==='capture'){
  const canvas=document.createElement('canvas');canvas.width=960;canvas.height=600
  const context=canvas.getContext('2d')!;context.fillStyle='#325c72';context.fillRect(0,0,960,600);context.fillStyle='#e9eff5';context.fillRect(140,100,520,280)
  window.openScreenshot?.(canvas.toDataURL())
 }
 window.parent.postMessage({kind:'theme-preview-ready'},location.origin);return true
}
const timer=window.setInterval(()=>{if(activate())clearInterval(timer)},60)
window.setTimeout(()=>clearInterval(timer),15000)
let highlight:HTMLElement|null=null
let locationTicket=0
window.addEventListener('message',event=>{
 if(event.source!==parent||event.origin!==location.origin||event.data?.kind!=='theme-locate')return
 const ticket=++locationTicket
 const locate=(attempt=0)=>{
 if(ticket!==locationTicket)return
 highlight?.remove();highlight=null
 let count=0
 for(const selector of event.data.selectors||[])try{
  const safe=selector.replace(/::[\w-]+(?:\([^)]*\))?/g,'').replace(/:(hover|focus-visible|focus-within|focus|active)\b/g,'')
  const elements=[...document.querySelectorAll(safe)].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height})
  count+=elements.length
  if(!highlight&&elements[0]){
   elements[0].scrollIntoView({block:'nearest'});const r=elements[0].getBoundingClientRect()
   highlight=document.createElement('div');highlight.dataset.themeHighlight='true';highlight.style.cssText=`position:fixed;pointer-events:none;z-index:2147483647;outline:3px solid #00c9ec;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;document.body.appendChild(highlight)
  }
 }catch{/* A pseudo selector can have no DOM counterpart; use the property sample. */}
 if(!count&&attempt<8){setTimeout(()=>locate(attempt+1),100);return}
 parent.postMessage({kind:'theme-located',count,id:event.data.id},location.origin)
 }
 locate()
})

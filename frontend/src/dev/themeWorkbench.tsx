/** 开发期主题作者工作台：提供参数索引检索、JSON 实时校验编译、单文件 .iristheme 打包及页面实时定位预览。 */
import {useEffect,useRef,useState,type CSSProperties} from 'react'
import {createRoot} from 'react-dom/client'
import {themeIconRegistry} from '../themes/icons'
import type {PreviewPayload} from './themePreviewApp'
import {themeZip} from './themeZip'
import {parseThemeJson} from '../themes/themeJson'
import './themeWorkbench.css'

type Field={file:string;path:string[];page:string;section:string;label:string;property:string;description:string;preview:string;selectors:string[];target:string[];optional?:boolean}
type Json=Record<string,any>
type Catalog={authoring:{pages:Record<string,string>;files:{file:string;label:string}[];fields:Field[]};packages:string[]}
const read=(o:Json,path:string[]):any=>path.reduce((v,k)=>v?.[k],o)
const set=(o:Json,path:string[],value:unknown)=>{let t=o;for(const k of path.slice(0,-1))t=t[k]??={};t[path[path.length-1]]=value}
const fetchJson=async(url:string,options?:RequestInit)=>{const r=await fetch('/__theme-kit'+url,options),v=await r.json();if(!r.ok)throw Error(v.error);return v}
const encode=new TextEncoder()
/** 主题工作台主组件，仅在开发模式下挂载渲染。 */
function Workbench(){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[id,setId]=useState('starter'),[tone,setTone]=useState<'dark'|'light'>('dark'),[page,setPage]=useState('global'),[query,setQuery]=useState('')
 const [files,setFiles]=useState<Json>({}),[extras,setExtras]=useState<Record<string,string>>({}),[selected,setSelected]=useState<Field|null>(null),[value,setValue]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[compiled,setCompiled]=useState<PreviewPayload|null>(null),[revision,setRevision]=useState(0),[located,setLocated]=useState(''),[width,setWidth]=useState('wide')
 const [sourceLoading,setSourceLoading]=useState(true),[editingFile,setEditingFile]=useState(''),[fileText,setFileText]=useState('')
 const [packing,setPacking]=useState(false)
 const iframe=useRef<HTMLIFrameElement>(null),ticket=useRef(0)
 useEffect(()=>{void fetchJson('/catalog').then(setCatalog).catch(e=>setError(e.message))},[])
 useEffect(()=>{let cancelled=false;ticket.current++;setSourceLoading(true);setCompiled(null);setNotice('正在加载主题配置…');void fetchJson('/source?id='+encodeURIComponent(id)).then(v=>{if(cancelled)return;setSourceLoading(false);setEditingFile('');setFileText('');setFiles(v.files);setExtras(v.extras);setSelected(null);setError('');setNotice('已加载独立配置；编辑后点击“验证并预览”')}).catch(e=>setError(e.message));return()=>{cancelled=true}},[id])
 useEffect(()=>{const handle=(event:MessageEvent)=>{
  if(event.source!==iframe.current?.contentWindow||event.origin!==location.origin)return
  if(event.data?.kind==='theme-preview-ready'&&selected?.selectors.length)iframe.current?.contentWindow?.postMessage({kind:'theme-locate',selectors:selected.selectors,id:selected.file+'#'+selected.path.join('.')},location.origin)
  if(event.data?.kind==='theme-preview-error')setError(event.data.message)
  if(event.data?.kind==='theme-located'&&selected?.selectors.length&&event.data.id===selected.file+'#'+selected.path.join('.'))setLocated(event.data.count?`当前页面找到 ${event.data.count} 个匹配区域，青色框标出了第一个。`:'当前页面没有可见匹配区域，请切换对应页面或状态；下方为属性样例。')
 };addEventListener('message',handle);return()=>removeEventListener('message',handle)},[selected])
 const preview=async(candidate=files,resources=extras,render=true)=>{
  if(sourceLoading)return false
  const own=++ticket.current
  try{
   const asset=candidate['theme.json']?.assets?.logo?.replace('./',''),data=resources[asset]
   if(!data)throw Error('缺少 logo 资源：'+asset)
   const v=await fetchJson('/compile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({files:candidate,base:id==='starter'?'classic':id,tone})})
   if(own!==ticket.current)return
   if(!render){setError('');return true}
   const extension=asset.split('.').pop(),mime=({svg:'image/svg+xml',ico:'image/x-icon',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',avif:'image/avif',gif:'image/gif'} as Record<string,string>)[extension]||'application/octet-stream'
   v.manifest.assets={logo:`data:${mime};base64,${data}`}
   const font=candidate['fonts.json'],fontPath=font.source?.replace('./','')
   if(font.family!=='system'){
    const fontData=resources[fontPath]
    if(!fontData)throw Error('缺少主题字体文件：'+font.source)
    const fontMime=({woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'} as Record<string,string>)[fontPath.split('.').pop()||'']
    v.manifest.fonts.url=`data:${fontMime};base64,${fontData}`
   }
   const payload={...v,tone,page};window.__themePreview=payload;setCompiled(payload);setRevision(r=>r+1);setError('');setNotice('全部配置验证通过，预览使用演示数据。');return true
  }catch(e){if(own===ticket.current)setError(String(e instanceof Error?e.message:e));return false}
 }
 const apply=async()=>{
  if(!selected)return
  const candidate=structuredClone(files),old=read(candidate[selected.file],selected.path)
  if(typeof old!=='string'&&!(old===undefined&&selected.optional)){setError('此项为结构字段，请使用文件编辑器修改。');return}
  set(candidate[selected.file],selected.path,value)
  if(await preview(candidate))setFiles(candidate)
 }
 const choose=(field:Field)=>{setSelected(field);setValue(String(read(files[field.file]||{},field.path)??''));setLocated(field.selectors.length?'点击“定位页面”查看实际位置。':'此为公共参数，通过右侧控件状态样例与真实页面检查。');iframe.current?.contentWindow?.postMessage({kind:'theme-locate',selectors:field.selectors,id:field.file+'#'+field.path.join('.')},location.origin)}
 const exportPackage=async(format:'zip'|'iristheme'='zip')=>{
  if(selected&&(selected.optional||typeof read(files[selected.file],selected.path)==='string')&&value!==String(read(files[selected.file],selected.path)??'')){setError('当前参数尚未应用，请先应用并验证，再导出。');return}
  if(editingFile&&fileText!==JSON.stringify(files[editingFile],null,2)){setError('当前 JSON 文件尚未保存，请先保存并验证，再导出。');return}
  if(!await preview(files,extras,false))return
  if(format==='iristheme'){
   setPacking(true)
   try{
    const response=await fetch('/__theme-kit/pack',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({files,extras})})
    if(!response.ok)throw Error((await response.json()).error)
    const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=(files['theme.json']?.id||'theme')+'.iristheme';a.click();URL.revokeObjectURL(url)
    setNotice('已导出单文件主题包，包含可安装运行资源与可编辑源码。导入的脚本仅编译，不在工作台执行。')
   }catch(e){setError(String(e instanceof Error?e.message:e))}finally{setPacking(false)}
   return
  }
  const output:Record<string,Uint8Array>={}
  for(const [file,data]of Object.entries(files))output[file]=encode.encode(JSON.stringify(data,null,2)+'\n')
  for(const [file,data]of Object.entries(extras))output[file]=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
  const url=URL.createObjectURL(themeZip(output)),a=document.createElement('a');a.href=url;a.download=(files['theme.json']?.id||'theme')+'.zip';a.click();URL.revokeObjectURL(url);setNotice('已导出全部配置、入口和原始二进制资源；解压目录名须与 id 一致。')
 }
 const importBundle=async(file?:File)=>{
  if(!file)return
  try{
   const result=await fetchJson('/unpack',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file})
   if(await preview(result.files,result.extras)){setFiles(result.files);setExtras(result.extras);setSelected(null);setEditingFile('');setFileText('');setNotice(`已校验并导入 ${result.theme.name} ${result.theme.version}；预览不执行包内脚本。`)}
  }catch(e){setError(String(e instanceof Error?e.message:e))}
 }
 const importFolder=async(list:FileList|null)=>{
  if(!list||!catalog)return
  try{
   const candidate:Json={},binary:Record<string,string>={},allowed=new Set(['theme.json',...catalog.authoring.files.map(f=>f.file)])
   for(const file of Array.from(list)){
    const path=file.webkitRelativePath.split('/').slice(1).join('/')
    if(path.includes('..')||file.size>8*1024*1024)throw Error('不支持的路径或资源过大：'+path)
    if(allowed.has(path))candidate[path]=parseThemeJson(await file.text(),path)
    else if(path==='index.ts'||/^(styles\.css|palette\.ts|scene\.tsx|renderer\.ts|decorations\.ts|decoration-atlas\.ts)$/.test(path)||/^assets\/[a-z\d][a-z\d._-]*\.(ico|svg|png|jpg|jpeg|webp|avif|gif|woff|woff2|ttf|otf)$/.test(path)){
     const bytes=new Uint8Array(await file.arrayBuffer());let text='';for(const byte of bytes)text+=String.fromCharCode(byte);binary[path]=btoa(text)
    }else throw Error('未声明文件：'+path)
   }
   if(!binary['index.ts'])throw Error('缺少 index.ts')
   const logo=candidate['theme.json']?.assets?.logo
   if(typeof logo!=='string'||!binary[logo.replace('./','')])throw Error('缺少清单中的 logo 资源')
   if(await preview(candidate,binary)){setFiles(candidate);setExtras(binary);setSelected(null);setNotice('已导入。仅预览 JSON 与 logo；导入的 JS/CSS 场景代码不会执行，导出时原样保留。')}
  }catch(e){setError(String(e instanceof Error?e.message:e))}
 }
 const fields=catalog?.authoring.fields.filter(f=>f.page===page&&(!query||(f.label+' '+f.file+' '+f.path.join('.')).toLowerCase().includes(query.toLowerCase())))||[]
 const dialogs:Record<string,string>={clipboard:'clipboard',capture:'screenshot',records:'submission-records',editor:'monitor-report'}
 const sampleStyle:CSSProperties={...(compiled?.variables||{})} as CSSProperties
 const activeValue=selected&&read(files[selected.file]||{},selected.path)
 const sampleProperty=selected?.preview==='shadow'?'boxShadow':selected?.preview==='radius'?'borderRadius':selected?.property==='text'?'color':selected?.property
 const sample=selected?.preview==='font'?{fontFamily:'var(--df-font-family-root)'}:typeof activeValue==='string'&&sampleProperty?{[sampleProperty]:activeValue}:{}
 const Icon=selected?.file==='icons.json'?themeIconRegistry[activeValue as keyof typeof themeIconRegistry]:undefined
 return <main className={'tk '+tone}>
  <header className="tk-header"><h1>Iris 主题工作台</h1><p>按页面查找参数，验证后查看真实组件。Windows 毛玻璃与动画需在原生宿主复核。</p></header>
  <div className="tk-tools"><label>起点<select aria-label="起点" value={id} onChange={e=>setId(e.target.value)}>{catalog?.packages.map(p=><option key={p}>{p}</option>)}</select></label><label>预览模式<select aria-label="预览模式" value={tone} onChange={e=>setTone(e.target.value as 'dark'|'light')}><option value="dark">暗色</option><option value="light">亮色</option></select></label><button disabled={sourceLoading||packing} onClick={()=>void preview()}>验证并预览</button><button disabled={sourceLoading||packing} onClick={()=>void exportPackage('iristheme')}>{packing?'正在编译主题包…':'导出 .iristheme'}</button><button disabled={sourceLoading||packing} onClick={()=>void exportPackage()}>导出完整主题 ZIP</button><label className="tk-import">导入 .iristheme<input aria-label="导入 .iristheme" type="file" accept=".iristheme" disabled={packing} onChange={e=>{void importBundle(e.target.files?.[0]);e.target.value=''}}/></label><label className="tk-import">导入主题目录<input type="file" multiple {...{webkitdirectory:''}} onChange={e=>void importFolder(e.target.files)}/></label><a href="/__theme-kit/guide" target="_blank">完整说明与模板</a></div>
  <p className="tk-notice" role="status">{notice}</p>{error&&<pre className="tk-error" role="alert">{error}</pre>}
  <div className="tk-layout"><aside className="tk-catalog" data-source-id={files['theme.json']?.id}><label>页面<select aria-label="页面" value={page} onChange={e=>{setPage(e.target.value);setSelected(null)}}>{Object.entries(catalog?.authoring.pages||{}).map(([p,label])=><option key={p} value={p}>{label}</option>)}</select></label><input placeholder="搜索中文位置、文件或参数" value={query} onChange={e=>setQuery(e.target.value)}/><p>{fields.length} 项；索引共 {catalog?.authoring.fields.length||0} 项</p><div className="tk-fields">{fields.map(f=><button key={f.file+f.path.join('.')} className={selected===f?'chosen':''} onClick={()=>choose(f)}><span>{f.label}</span><small>{f.file} · {f.path.join('.')}</small></button>)}</div></aside>
   <section className="tk-editor"><h2>{selected?.label||'选择左侧参数'}</h2>{selected&&<><code>{selected.file}<br/>{selected.path.join('.')}</code><p>{selected.description}</p><label>值<textarea placeholder={selected.optional?'未设置时继承基础控件与通用状态':undefined} value={value} onChange={e=>setValue(e.target.value)}/></label><div className="tk-row"><button onClick={()=>void apply()}>应用并验证</button><button onClick={()=>iframe.current?.contentWindow?.postMessage({kind:'theme-locate',selectors:selected.selectors},location.origin)}>定位页面</button></div><p>{located}</p><h3>属性样例</h3><p>用于观察单个值；实际级联、父容器间距与条件以右侧页面为准。</p><div className="tk-specimen" style={sampleStyle}><div className="tk-specimen-target" style={sample}>{Icon?<Icon size={32}/>:<><strong>标题与图标 ◇</strong><span>正文和辅助信息</span></>}</div></div></>}
   <h3>通用按钮状态</h3><div className="tk-state-grid" style={sampleStyle}>{['normal','confirm','cancel','delete'].map(variant=><div key={variant}><strong>{{normal:'普通',confirm:'确认',cancel:'取消',delete:'删除'}[variant]}</strong>{['default','hover','pressed','focus','selected','disabled','loading'].map(state=>{const prefix='--df-control-button-'+variant+'-'+state+'-';return <button key={state} disabled={state==='disabled'} style={{background:`var(${prefix}background)`,color:`var(${prefix}text)`,borderColor:`var(${prefix}border)`,boxShadow:`var(${prefix}shadow)`,opacity:`var(${prefix}opacity)`}}>{({default:'默认',hover:'悬停',pressed:'按下',focus:'焦点',selected:'选中',disabled:'禁用',loading:'加载中'} as Record<string,string>)[state]}</button>})}</div>)}</div>
   <details><summary>编辑当前文件 JSON</summary><p>保存时检查整个主题。元数据可从左侧“全局基础”以外直接编辑 theme.json。</p><select aria-label="配置文件" value={editingFile} onChange={e=>{setEditingFile(e.target.value);setFileText(JSON.stringify(files[e.target.value],null,2)||'')}}><option value="">选择文件</option>{Object.keys(files).map(f=><option key={f}>{f}</option>)}</select><textarea aria-label="文件 JSON" value={fileText} onChange={e=>setFileText(e.target.value)}/><button disabled={!editingFile} onClick={()=>{try{const candidate={...files,[editingFile]:parseThemeJson(fileText,editingFile)};void preview(candidate).then(ok=>{if(ok)setFiles(candidate)})}catch(e){setError(String(e))}}}>保存文件并验证</button></details></section>
   <section className="tk-preview"><div className="tk-row"><h2>真实页面预览</h2><select aria-label="窗口宽度" value={width} onChange={e=>setWidth(e.target.value)}><option value="wide">标准宽度</option><option value="narrow">窄窗口</option></select></div><p>切换页面、模式后点“验证并预览”。全局与控件参数可在任一页面检查。</p>{compiled?<iframe data-revision={revision} key={revision} ref={iframe} title="主题真实页面" style={{width:width==='narrow'?520:960}} src={'/theme-preview-app.html'+(dialogs[compiled.page]?'?dialog='+dialogs[compiled.page]+'&dialogId=theme-kit':'')}/>:<div className="tk-placeholder">点击“验证并预览”载入演示页面</div>}</section>
  </div>
 </main>
}
if(import.meta.env.DEV)createRoot(document.getElementById('root')!).render(<Workbench/> )

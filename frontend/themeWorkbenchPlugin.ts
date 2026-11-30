import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import type {Plugin} from 'vite'
import {authoring,composeThemeFiles,readThemeFiles} from './src/themes/theme-source.mjs'
import {validateCompiledTheme,contract} from './src/themes/theme-package-validator.mjs'
import {renderThemeStyleCss} from './src/themes/themeStyleTokens.ts'
import {resolveThemeVariables} from './src/themes/themeVariables.ts'

// DEV only. JSON editing never invokes native services or executes imported code.
export function themeWorkbenchPlugin():Plugin{
 const themes=fileURLToPath(new URL('./src/themes/',import.meta.url)),starter=fileURLToPath(new URL('../theme-kit/starter/',import.meta.url))
 const extras=(root:string,prefix=''):Record<string,string>=>Object.fromEntries(readdirSync(join(root,prefix),{withFileTypes:true}).flatMap(entry=>{
  const file=prefix+entry.name
  return entry.isDirectory()?Object.entries(extras(root,file+'/')):file.endsWith('.json')?[]:[[file,readFileSync(join(root,file)).toString('base64')]]
 }))
 return{name:'deskflow-theme-workbench',apply:'serve',configureServer(server){
  server.middlewares.use('/__theme-kit',async(req,res)=>{
   const send=(status:number,value:unknown)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(value))}
   try{
    const url=new URL(req.url||'/','http://localhost')
    const ids=readdirSync(themes,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name)
    if(req.method==='GET'&&url.pathname==='/guide'){res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(readFileSync(fileURLToPath(new URL('../theme-kit/guide.md',import.meta.url))));return}
    if(req.method==='GET'&&url.pathname==='/catalog'){send(200,{authoring,packages:['starter',...ids]});return}
    if(req.method==='GET'&&url.pathname==='/source'){
     const id=url.searchParams.get('id')||'starter'
     if(id!=='starter'&&!ids.includes(id)){send(404,{error:'主题不存在'});return}
     const root=id==='starter'?starter:join(themes,id)
     send(200,{files:readThemeFiles(root),extras:extras(root)});return
    }
    if(req.method==='POST'&&url.pathname==='/compile'){
     if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host){send(403,{error:'只接受本机同源请求'});return}
     let text=''
     for await(const chunk of req){text+=chunk;if(text.length>4*1024*1024){send(413,{error:'配置过大'});return}}
     const {files,base='classic',tone='dark'}=JSON.parse(text)
     if(!ids.includes(base)||!['dark','light'].includes(tone))throw Error('预览主题或模式无效')
     const manifest=composeThemeFiles(files),errors=validateCompiledTheme(manifest)
     if(errors.length){send(400,{error:errors.join('\n')});return}
     const preview={...manifest,id:base}
     send(200,{manifest:preview,css:renderThemeStyleCss(base,preview.styles,contract.manifest.styles.bindings),variables:resolveThemeVariables(preview,tone)});return
    }
    send(404,{error:'预览接口不存在'})
   }catch(error){send(400,{error:String(error instanceof Error?error.message:error)})}
  })
 }}
}

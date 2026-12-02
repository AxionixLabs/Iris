import {readFileSync,readdirSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import type {Plugin} from 'vite'
import {authoring,composeThemeFiles,readThemeFiles} from './src/themes/theme-source.mjs'
import {validateCompiledTheme,contract} from './src/themes/theme-package-validator.mjs'
import {renderThemeStyleCss} from './src/themes/themeStyleTokens.ts'
import {resolveThemeVariables} from './src/themes/themeVariables.ts'
import {compileTheme} from './scripts/compile-theme.mjs'
import {verifyThemeBundle} from './src/themes/themeBundle.mjs'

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
    if(req.method==='GET'&&url.pathname==='/guide'){res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(readFileSync(fileURLToPath(new URL('../theme-kit/standalone-guide.md',import.meta.url))));return}
    if(req.method==='GET'&&url.pathname==='/catalog'){send(200,{authoring,packages:['starter',...ids]});return}
    if(req.method==='GET'&&url.pathname==='/source'){
     const id=url.searchParams.get('id')||'starter'
     if(id!=='starter'&&!ids.includes(id)){send(404,{error:'主题不存在'});return}
     const root=id==='starter'?starter:join(themes,id)
     send(200,{files:readThemeFiles(root),extras:extras(root)});return
    }
    if(req.method==='POST'&&['/compile','/pack','/unpack'].includes(url.pathname)){
     if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host){send(403,{error:'只接受本机同源请求'});return}
     const chunks:Buffer[]=[];let size=0
     for await(const chunk of req){size+=chunk.length;if(size>64*1024*1024){send(413,{error:'主题包或配置过大'});return}chunks.push(Buffer.from(chunk))}
     const bytes=Buffer.concat(chunks)
     if(url.pathname==='/unpack'){
      const bundle=verifyThemeBundle(bytes)
      if(bundle.manifest.payload.sourceRoot!=='source')throw Error('此运行包未包含可编辑源码，请向作者获取包含源码的 .dftheme')
      const files:Record<string,unknown>={},resources:Record<string,string>={}
      for(const [path,data]of bundle.entries)if(path.startsWith('source/')){
       const file=path.slice(7)
       if(file.endsWith('.json'))files[file]=JSON.parse(data.toString('utf8'));else resources[file]=data.toString('base64')
      }
      composeThemeFiles(files)
      send(200,{files,extras:resources,theme:bundle.manifest.theme});return
     }
     const {files,extras:resources={},base='classic',tone='dark'}=JSON.parse(bytes.toString('utf8'))
     if(url.pathname==='/pack'){
      const manifest=composeThemeFiles(files),errors=validateCompiledTheme(manifest)
      if(errors.length)throw Error(errors.join('\n'))
      const temporary=mkdtempSync(join(tmpdir(),'deskflow-theme-workbench-')),directory=join(temporary,manifest.id)
      try{
       const allowed=new Set(['theme.json',...authoring.files.map((file:{file:string})=>file.file)])
       for(const [file,value]of Object.entries({...files,...resources})){
        if(!allowed.has(file)&&! /^(index\.ts|styles\.css|palette\.ts|scene\.tsx|renderer\.ts|decorations\.ts|decoration-atlas\.ts|assets\/[a-z\d][a-z\d._-]*\.(ico|svg|png|jpg|jpeg|webp|avif|gif|woff|woff2|ttf|otf))$/.test(file))throw Error('未声明文件：'+file)
        const target=join(directory,file);mkdirSync(dirname(target),{recursive:true})
        writeFileSync(target,allowed.has(file)?JSON.stringify(value,null,2)+'\n':Buffer.from(String(value),'base64'))
       }
       const bundle=await compileTheme(directory)
       res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Disposition',`attachment; filename="${manifest.id}.dftheme"`);res.end(bundle.buffer);return
      }finally{rmSync(temporary,{recursive:true,force:true})}
     }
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

import {readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import type {Plugin} from 'vite'
import {compileTheme} from './scripts/compile-theme.mjs'
import {readBundledThemes} from './themeBundleSources.mjs'

// Built-ins use the same independently compiled package as imported themes.
export function themeBundleAssets():Plugin{
 const frontend=fileURLToPath(new URL('./',import.meta.url))
 return {name:'deskflow-runtime-theme-bundles',configureServer(server){
  const directory=join(frontend,'theme-bundles');server.watcher.add(directory)
  const changed=(path:string)=>{if(path.replaceAll('\\','/').startsWith(directory.replaceAll('\\','/')+'/'))server.ws.send({type:'full-reload'})}
  server.watcher.on('add',changed).on('change',changed).on('unlink',changed)
  server.middlewares.use((request,response,next)=>{
   try{
    const path=new URL(request.url||'/','http://localhost').pathname
    if(path!=='/__theme-bundles/catalog'&&!/^\/[a-f0-9]{64}\/runtime\//.test(path)){next();return}
    const bundles=readBundledThemes(frontend),origin='http://'+request.headers.host
    if(path==='/__theme-bundles/catalog'){
     response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,items:bundles.map(({hash,compiledManifest:theme,manifest})=>({id:theme.id,name:theme.name,description:theme.description,version:theme.version,preview:theme.window.background,bundle:{hash,entry:origin+'/'+hash+'/runtime/index.js',styles:manifest.payload.styles.map((file:string)=>origin+'/'+hash+'/'+file)}}))}));return
    }
    const hash=path.split('/')[1],bundle=bundles.find(bundle=>bundle.hash===hash),file=path.split('/').slice(2).join('/'),data=bundle?.entries.get(file)
    if(!data){response.statusCode=404;response.end();return}
    response.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'application/octet-stream');response.end(data)
   }catch(error){response.statusCode=400;response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:false,message:String(error)}))}
  })
 },async generateBundle(){
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  for(const entry of readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory())){
   const result=await compileTheme(join(root,entry.name),{includeSource:false})
   this.emitFile({type:'asset',fileName:'themes/'+entry.name+'.dftheme',source:result.buffer})
  }
  for(const bundle of readBundledThemes(frontend))this.emitFile({type:'asset',fileName:'themes/'+bundle.compiledManifest.id+'.dftheme',source:bundle.buffer})
 }}
}

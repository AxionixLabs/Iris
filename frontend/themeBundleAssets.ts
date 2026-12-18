import {readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {basename,extname,join} from 'node:path'
import type {Plugin} from 'vite'
import {compileTheme} from './scripts/compile-theme.mjs'
import {readBundledThemes} from './themeBundleSources.mjs'

const imageTypes:Record<string,string>={
 '.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.jpg':'image/jpeg',
 '.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif',
}
function bundlePreview(theme:{window:{background:Record<'dark'|'light',string>};assets:{logo:string};interaction:Record<'dark'|'light',{accent:string}>},entries:Map<string,Buffer>,baseUrl:string){
 const {window:{background},assets:{logo},interaction}=theme
 const keys=[...entries.keys()]
 const result:Partial<Record<'dark'|'light',string>>={}
 for(const tone of ['dark','light'] as const){
  let coverFile:string|undefined
  for(const stem of ['preview-'+tone,'preview']){
   for(const extension of ['webp','png','jpg','jpeg','avif','svg']){
    const pattern=new RegExp('^runtime/assets/'+stem+'(-[a-z0-9_-]+)?\\.'+extension+'$','i')
    coverFile=keys.find(path=>pattern.test(path))
    if(coverFile)break
   }
   if(coverFile)break
  }
  if(coverFile)result[tone]='url('+JSON.stringify(baseUrl+'runtime/assets/'+encodeURIComponent(basename(coverFile)))+') center / cover no-repeat, '+background[tone]
 }
 if(result.dark&&result.light)return {dark:result.dark,light:result.light}
 const names=['mark.svg',logo.startsWith('./assets/')?logo.slice('./assets/'.length):'']
 for(const name of names){
  const extension=extname(name)
  if(!imageTypes[extension.toLowerCase()]||!/^[a-z0-9_.-]+$/i.test(name))continue
  const stem=basename(name,extension).replace(/\./g,'\\.')
  const assetName=new RegExp('^runtime/assets/'+stem+'(-[a-z0-9_-]+)?'+extension.replace('.','\\.')+'$','i')
  const file=keys.find(path=>assetName.test(path))
  if(!file)continue
  const image='url('+JSON.stringify(baseUrl+'runtime/assets/'+encodeURIComponent(basename(file)))+') center / 28px 28px no-repeat, '
  const preview=(tone:'dark'|'light')=>{
   if(result[tone])return result[tone]!
   const accent=interaction[tone].accent
   const plate=extension.toLowerCase()==='.ico'?'linear-gradient('+accent+', '+accent+') center / 34px 30px no-repeat, ':''
   const glow='radial-gradient(ellipse at 82% 18%, color-mix(in srgb, '+accent+' 34%, transparent), transparent 64%), '
   return image+plate+glow+background[tone]
  }
  return {dark:preview('dark'),light:preview('light')}
 }
 return {dark:result.dark??background.dark,light:result.light??background.light}
}

// Built-ins use the same independently compiled package as imported themes.
export function themeBundleAssets():Plugin{
 const frontend=fileURLToPath(new URL('./',import.meta.url))
 return {name:'iris-runtime-theme-bundles',configureServer(server){
  const directory=join(frontend,'theme-bundles');server.watcher.add(directory)
  const changed=(path:string)=>{if(path.replaceAll('\\','/').startsWith(directory.replaceAll('\\','/')+'/'))server.ws.send({type:'full-reload'})}
  server.watcher.on('add',changed).on('change',changed).on('unlink',changed)
  server.middlewares.use((request,response,next)=>{
   try{
    const path=new URL(request.url||'/','http://localhost').pathname
    if(path!=='/__theme-bundles/catalog'&&!/^\/[a-f0-9]{64}\/runtime\//.test(path)){next();return}
    const bundles=readBundledThemes(frontend),origin='http://'+request.headers.host
    if(path==='/__theme-bundles/catalog'){
     const items=bundles.map(({hash,compiledManifest:theme,manifest,entries})=>{
      const baseUrl=origin+'/'+hash+'/'
      return {id:theme.id,name:theme.name,description:theme.description,version:theme.version,
       preview:bundlePreview(theme,entries,baseUrl),
       bundle:{hash,entry:baseUrl+'runtime/index.js',styles:manifest.payload.styles.map((file:string)=>baseUrl+file)}}
     })
     response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,items}));return
    }
    const hash=path.split('/')[1],bundle=bundles.find(bundle=>bundle.hash===hash),file=path.split('/').slice(2).join('/'),data=bundle?.entries.get(file)
    if(!data){response.statusCode=404;response.end();return}
    const extension=extname(file).toLowerCase()
    response.setHeader('Content-Type',extension==='.js'?'text/javascript':extension==='.css'?'text/css':imageTypes[extension]??'application/octet-stream');response.end(data)
   }catch(error){response.statusCode=400;response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:false,message:String(error)}))}
  })
 },async generateBundle(){
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  if(process.env.IRIS_BUNDLE_ALL_THEMES==='1'){
   for(const entry of readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory())){
    const result=await compileTheme(join(root,entry.name),{includeSource:false})
    this.emitFile({type:'asset',fileName:'themes/'+entry.name+'.iristheme',source:result.buffer})
   }
   for(const bundle of readBundledThemes(frontend))this.emitFile({type:'asset',fileName:'themes/'+bundle.compiledManifest.id+'.iristheme',source:bundle.buffer})
   return
  }
  const result=await compileTheme(join(root,'classic'),{includeSource:false})
  this.emitFile({type:'asset',fileName:'themes/classic.iristheme',source:result.buffer})
 }}
}

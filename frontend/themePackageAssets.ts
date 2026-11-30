import {readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import type {Plugin} from 'vite'
import {validateThemeRoot} from './src/themes/theme-package-validator.mjs'
import {resolveThemeVariables} from './src/themes/themeVariables.ts'
import type {ThemeManifest} from './src/themes/types.ts'

// Local theme content, separate from application update/release manifests.
export function themePackageAssets():Plugin {
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  const virtualId='virtual:deskflow-theme-catalog'
  const resolvedId='\0'+virtualId
  const manifests=()=>readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>
    JSON.parse(readFileSync(root+entry.name+'/theme.json','utf8')) as ThemeManifest)
  const preview=(manifest:ThemeManifest,tone:'dark'|'light')=>{
    const variables=resolveThemeVariables(manifest,tone) as Record<string,string>
    let value=manifest.regions[tone].page
    for(let i=0;i<20&&value.includes('var(');i++)value=value.replace(/var\((--[\w-]+)\)/g,(match,key)=>variables[key]??match)
    return value.includes('var(')?manifest.window.background[tone]:value
  }
  return {name:'deskflow-theme-packages',
  resolveId(id){if(id===virtualId)return resolvedId},
  load(id){
    if(id!==resolvedId)return
    const errors=validateThemeRoot(root)
    if(errors.length)this.error('主题包校验失败：\n'+errors.join('\n'))
    const catalog=Object.fromEntries(manifests().map(manifest=>[manifest.id,{
      id:manifest.id,name:manifest.name,description:manifest.description,version:manifest.version,
      preview:{dark:preview(manifest,'dark'),light:preview(manifest,'light')},
    }]))
    return 'export default '+JSON.stringify(catalog)
  },
  handleHotUpdate({file,server}){
    if(!file.replaceAll('\\','/').startsWith(root.replaceAll('\\','/'))||!file.endsWith('theme.json'))return
    const module=server.moduleGraph.getModuleById(resolvedId)
    if(module)server.moduleGraph.invalidateModule(module)
    server.ws.send({type:'full-reload'})
  },
  generateBundle() {
    const errors=validateThemeRoot(root)
    if(errors.length)this.error('主题包校验失败：\n'+errors.map(error=>' - '+error).join('\n'))
    for(const directory of readdirSync(root,{withFileTypes:true})) {
      if(!directory.isDirectory())continue
      const path=root+directory.name+'/theme.json'
      try {
        const source=readFileSync(path,'utf8')
        const manifest=JSON.parse(source)
        this.emitFile({type:'asset',fileName:'themes/'+manifest.id+'/theme.json',source})
      } catch { /* validator above reports the actionable error */ }
    }
  }}
}

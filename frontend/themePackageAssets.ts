import {readdirSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname,sep} from 'node:path'
import type {Plugin} from 'vite'
import {validateThemeRoot,validateThemePackage,contract} from './src/themes/theme-package-validator.mjs'
import {resolveThemeVariables} from './src/themes/themeVariables.ts'
import {renderThemeStyleCss} from './src/themes/themeStyleTokens.ts'
import type {ThemeManifest} from './src/themes/types.ts'
import {readThemeSource,sourceFiles} from './src/themes/theme-source.mjs'
import {readBundledThemes} from './themeBundleSources.mjs'

// Local theme content, separate from application update/release manifests.
export function themePackageAssets():Plugin {
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  const virtualId='virtual:iris-theme-catalog'
  const resolvedId='\0'+virtualId
  const styleId='\0iris-theme-style:'
  const configId='\0iris-theme-config:'
  const normalize=(path:string)=>path.replaceAll('\\','/')
  const styleModule=(manifestPath:string)=>styleId+normalize(manifestPath)+'.css'
  let isBuild=false
  const manifests=()=>{
    const all=[...readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>
      readThemeSource(root+entry.name) as ThemeManifest),...readBundledThemes(resolve(root,'../..')).map(bundle=>bundle.compiledManifest as ThemeManifest)]
    if(isBuild&&process.env.IRIS_BUNDLE_ALL_THEMES!=='1')return all.filter(item=>item.id==='classic')
    return all
  }
  const preview=(manifest:ThemeManifest,tone:'dark'|'light')=>{
    const variables=resolveThemeVariables(manifest,tone) as Record<string,string>
    let value=manifest.regions[tone].page
    for(let i=0;i<20&&value.includes('var(');i++)value=value.replace(/var\((--[\w-]+)\)/g,(match,key)=>variables[key]??match)
    return value==='transparent'||value.includes('var(')?manifest.window.background[tone]:value
  }
  return {name:'iris-theme-packages',enforce:'pre',
  configResolved(config){
    isBuild=config.command==='build'
  },
  resolveId(id,importer){
    if(id===virtualId)return resolvedId
    if((id==='./theme.json?theme-styles.css'||id==='./theme.json?theme-config')&&importer){
      const path=resolve(dirname(importer),'theme.json')
      if(!path.startsWith(resolve(root)+sep))this.error('主题样式必须来自包内清单')
      return id.endsWith('theme-config')?configId+normalize(path)+'.js':styleModule(path)
    }
  },
  load(id){
    if(id.startsWith(styleId)||id.startsWith(configId)){
      const isStyle=id.startsWith(styleId)
      const path=isStyle?id.slice(styleId.length,-'.css'.length):id.slice(configId.length,-'.js'.length)
      for(const file of sourceFiles())this.addWatchFile(resolve(dirname(path),file))
      const errors=validateThemePackage(dirname(path))
      if(errors.length)this.error('主题包校验失败：\n'+errors.join('\n'))
      const manifest=readThemeSource(dirname(path)) as ThemeManifest
      return isStyle?renderThemeStyleCss(manifest.id,manifest.styles,contract.manifest.styles.bindings):'export default '+JSON.stringify(manifest)
    }
    if(id!==resolvedId)return
    const errors=validateThemeRoot(root)
    if(errors.length)this.error('主题包校验失败：\n'+errors.join('\n'))
    const packages=manifests()
    const imports:string[]=[]
    const previewImages:string[]=[]
    const assetVars=new Map<string,string>()
    const coverExts=['webp','png','jpg','jpeg','avif','svg']
    const findAsset=(directory:string,stems:string[])=>{
      for(const stem of stems)for(const ext of coverExts){
        const candidate='assets/'+stem+'.'+ext
        if(existsSync(resolve(directory,candidate)))return candidate
      }
      return null
    }
    const importAsset=(themeId:string,asset:string)=>{
      const full='/src/themes/'+themeId+'/'+asset
      const existing=assetVars.get(full)
      if(existing)return existing
      const variable='swatch'+imports.length
      imports.push('import '+variable+' from '+JSON.stringify(full+'?url'))
      assetVars.set(full,variable)
      return variable
    }
    for(const manifest of packages){
      const directory=resolve(root,manifest.id)
      const darkCover=findAsset(directory,['preview-dark','preview'])
      const lightCover=findAsset(directory,['preview-light','preview'])
      if(darkCover)previewImages.push('cover('+JSON.stringify(manifest.id)+',"dark",'+importAsset(manifest.id,darkCover)+')')
      if(lightCover)previewImages.push('cover('+JSON.stringify(manifest.id)+',"light",'+importAsset(manifest.id,lightCover)+')')
      if(!darkCover||!lightCover){
        const mark='assets/mark.svg'
        const logo=manifest.assets.logo.replace(/^\.\//,'')
        const asset=existsSync(resolve(directory,mark))?mark:logo
        if(existsSync(resolve(directory,asset))){
          const variable=importAsset(manifest.id,asset)
          const tint=asset.toLowerCase().endsWith('.ico')?{dark:manifest.interaction.dark.accent,light:manifest.interaction.light.accent}:null
          const accents={dark:manifest.interaction.dark.accent,light:manifest.interaction.light.accent}
          const missingTones=[...(!lightCover?['light']:[]),...(!darkCover?['dark']:[])]
          previewImages.push('decorate('+JSON.stringify(manifest.id)+','+variable+','+JSON.stringify(tint)+','+JSON.stringify(accents)+','+JSON.stringify(missingTones)+')')
        }
      }
    }
    const catalog=Object.fromEntries(packages.map(manifest=>[manifest.id,{
      id:manifest.id,name:manifest.name,description:manifest.description,version:manifest.version,
      preview:{dark:preview(manifest,'dark'),light:preview(manifest,'light')},
    }]))
    return [
      ...imports,
      'const catalog='+JSON.stringify(catalog),
      'function cover(id,tone,url){catalog[id].preview[tone]="url("+JSON.stringify(url)+") center / cover no-repeat, "+catalog[id].preview[tone]}',
      'function decorate(id,url,tint,accents,tones){for(const tone of tones){const plate=tint?"linear-gradient("+tint[tone]+", "+tint[tone]+") center / 34px 30px no-repeat, ":"";const glow="radial-gradient(ellipse at 82% 18%, color-mix(in srgb, "+accents[tone]+" 34%, transparent), transparent 64%), ";catalog[id].preview[tone]="url("+JSON.stringify(url)+") center / 28px 28px no-repeat, "+plate+glow+catalog[id].preview[tone]}}',
      ...previewImages,
      'export default catalog',
    ].join('\n')
  },
  handleHotUpdate({file,server}){
    if(!file.replaceAll('\\','/').startsWith(root.replaceAll('\\','/'))||!['.json','.svg','.webp','.png','.jpg','.jpeg','.avif'].some(extension=>file.endsWith(extension)))return
    const packageRoot=resolve(root,file.slice(root.length).split(/[\\/]/)[0])
    const module=server.moduleGraph.getModuleById(resolvedId)
    if(module)server.moduleGraph.invalidateModule(module)
    const style=server.moduleGraph.getModuleById(styleModule(resolve(packageRoot,'theme.json')))
    if(style)server.moduleGraph.invalidateModule(style)
    const config=server.moduleGraph.getModuleById(configId+normalize(resolve(packageRoot,'theme.json'))+'.js')
    if(config)server.moduleGraph.invalidateModule(config)
    server.ws.send({type:'full-reload'})
  },
  generateBundle() {
    const errors=validateThemeRoot(root)
    if(errors.length)this.error('主题包校验失败：\n'+errors.map(error=>' - '+error).join('\n'))
  }}
}

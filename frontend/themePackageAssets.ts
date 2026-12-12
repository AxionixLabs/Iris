import {readFileSync,readdirSync,existsSync} from 'node:fs'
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
  const manifests=()=>[...readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>
    readThemeSource(root+entry.name) as ThemeManifest),...readBundledThemes(resolve(root,'../..')).map(bundle=>bundle.compiledManifest as ThemeManifest)]
  const preview=(manifest:ThemeManifest,tone:'dark'|'light')=>{
    const variables=resolveThemeVariables(manifest,tone) as Record<string,string>
    let value=manifest.regions[tone].page
    for(let i=0;i<20&&value.includes('var(');i++)value=value.replace(/var\((--[\w-]+)\)/g,(match,key)=>variables[key]??match)
    const background=value.includes('var(')?manifest.window.background[tone]:value
    // Themes may drop assets/mark.svg next to the logo to put their own glyph
    // on the style swatch; the swatch keeps the page colour underneath.
    const mark=resolve(root,manifest.id,'assets/mark.svg')
    if(existsSync(mark))return `url("data:image/svg+xml;base64,${readFileSync(mark).toString('base64')}") center / 14px 14px no-repeat ${background}`
    // A flat paper colour cannot identify a pictorial theme. Embed its SVG
    // brand in the generated preview without loading the package runtime.
    if(manifest.assets.logo.endsWith('.svg')&&existsSync(resolve(root,manifest.id,manifest.assets.logo))&&!/(?:gradient|url)\(/i.test(background)){
      const logo=readFileSync(resolve(root,manifest.id,manifest.assets.logo)).toString('base64')
      return `url("data:image/svg+xml;base64,${logo}") center / contain no-repeat ${background}`
    }
    return background
  }
  return {name:'iris-theme-packages',enforce:'pre',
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
    for(const manifest of packages)this.addWatchFile(resolve(root,manifest.id,manifest.assets.logo))
    const catalog=Object.fromEntries(packages.map(manifest=>[manifest.id,{
      id:manifest.id,name:manifest.name,description:manifest.description,version:manifest.version,
      mark:existsSync(resolve(root,manifest.id,'assets/mark.svg')),
      preview:{dark:preview(manifest,'dark'),light:preview(manifest,'light')},
    }]))
    return 'export default '+JSON.stringify(catalog)
  },
  handleHotUpdate({file,server}){
    if(!file.replaceAll('\\','/').startsWith(root.replaceAll('\\','/'))||!['.json','.svg'].some(extension=>file.endsWith(extension)))return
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

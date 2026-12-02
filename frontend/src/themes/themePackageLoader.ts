import type {LoadedThemePackage,ThemePackageDefinition} from './types'
import {validateControlCss} from './controlTokens.ts'
import {themeFontFamilyName} from './themeVariables.ts'

type PackageEntry=()=>Promise<{default:ThemePackageDefinition}>

// Owns transport/cache only. All concrete dependencies are declared by each package.
export class ThemePackageLoader {
  private entries:Record<string,PackageEntry>
  private definitions=new Map<string,Promise<ThemePackageDefinition>>()
  private scenes=new Map<string,Promise<LoadedThemePackage>>()
  private failedStyles=new Map<string,HTMLLinkElement[]>()
  private fonts=new Map<string,Promise<void>>()
  constructor(entries:Record<string,PackageEntry>){this.entries=entries}
  register(id:string,entry:PackageEntry){this.entries[id]=entry;this.definitions.delete(id);this.scenes.delete(id)}
  unregister(id:string){delete this.entries[id];this.definitions.delete(id);this.scenes.delete(id)}

  private async importWithStyles<T>(id:string,load:()=>Promise<T>):Promise<T>{
    const failed=this.failedStyles.get(id)
    if(failed&&typeof document!=='undefined'){
      // Vite remembers a failed CSS preload. Repair the observed stylesheet
      // before retrying its module, so a retry cannot apply an unstyled theme.
      await Promise.all(failed.map(template=>new Promise<void>((resolve,reject)=>{
        const link=template.cloneNode(false) as HTMLLinkElement
        link.onload=()=>resolve()
        link.onerror=()=>{link.remove();reject(new Error('无法加载主题样式：'+link.href))}
        document.head.appendChild(link)
      })))
      this.failedStyles.delete(id)
    }
    try{return await load()}
    catch(error){
      if(typeof document!=='undefined'){
        const message=String(error instanceof Error?error.message:error)
        const links=Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).filter(link=>link.href&&message.includes(link.href))
        if(links.length){this.failedStyles.set(id,links);for(const link of links)link.remove()}
      }
      throw error
    }
  }

  private definition(id:string):Promise<ThemePackageDefinition>{
    const cached=this.definitions.get(id)
    if(cached)return cached
    const entry=this.entries[id]
    if(!entry)return Promise.reject(new Error('主题包不存在：'+id))
    const pending=Promise.resolve().then(()=>this.importWithStyles(id,entry)).then(module=>{
      const value=module.default
      if(!value||typeof value!=='object'||!value.manifest||value.manifest.id!==id||value.manifest.schemaVersion!==5||value.manifest.format!=='deskflow-theme'||!value.manifest.controls||!value.manifest.styles||!value.manifest.fonts)
        throw new Error('主题包入口配置无效：'+id)
      if(Object.keys(value).some(key=>!['manifest','icons','Brand','loadScene','activate'].includes(key)))throw new Error('主题包入口存在未定义字段：'+id)
      if(value.activate!==undefined&&typeof value.activate!=='function')throw new Error('主题包 activate 必须是函数：'+id)
      if(value.loadScene!==undefined&&typeof value.loadScene!=='function')throw new Error('主题包 loadScene 必须是函数：'+id)
      if(typeof value.manifest.assets?.logo!=='string'||!value.manifest.assets.logo||value.manifest.assets.logo.startsWith('./assets/'))
        throw new Error('主题包入口未解析品牌资源：'+id)
      validateControlCss(value.manifest.controls)
      return this.ensureFonts(value.manifest).then(()=>value)
    }).catch(error=>{this.definitions.delete(id);throw error})
    this.definitions.set(id,pending)
    return pending
  }

  ensureFonts(manifest:ThemePackageDefinition['manifest']):Promise<void>{
    const fonts=manifest.fonts
    if(!fonts||fonts.family==='system')return Promise.resolve()
    if(typeof fonts.url!=='string'||!fonts.url||fonts.url.startsWith('./assets/'))return Promise.reject(new Error('主题包字体资源未解析：'+manifest.id))
    if(typeof document==='undefined')return Promise.resolve()
    if(typeof FontFace==='undefined')return Promise.reject(new Error('当前运行环境不支持自定义字体'))
    const family=themeFontFamilyName(manifest.id,fonts.family,fonts.url),key=[family,fonts.url,fonts.weight,fonts.style].join('|')
    const cached=this.fonts.get(key)
    if(cached)return cached
    const pending=new FontFace(family,`url(${JSON.stringify(fonts.url)})`,{weight:fonts.weight,style:fonts.style,display:'swap'})
      .load().then(face=>{document.fonts.add(face)}).catch(error=>{this.fonts.delete(key);throw new Error('自定义字体加载失败：'+String(error instanceof Error?error.message:error))})
    this.fonts.set(key,pending)
    return pending
  }

  async load(id:string,includeScene=false):Promise<LoadedThemePackage>{
    const definition=await this.definition(id)
    const base={manifest:definition.manifest,runtime:{icons:definition.icons,Brand:definition.Brand,activate:definition.activate,Scene:null}}
    if(!includeScene||!definition.loadScene)return base
    const cached=this.scenes.get(id)
    if(cached)return cached
    const pending=Promise.resolve().then(()=>this.importWithStyles(id+':scene',()=>definition.loadScene!())).then(Scene=>{
      if(Scene!==null&&typeof Scene!=='function'&&typeof Scene!=='object')throw new Error('主题场景组件无效：'+id)
      if(Scene?.Entrance!==undefined&&(Scene.Entrance===null||typeof Scene.Entrance!=='function'&&typeof Scene.Entrance!=='object'))throw new Error('主题入场前奏组件无效：'+id)
      return {...base,runtime:{...base.runtime,Scene}}
    }).catch(error=>{this.scenes.delete(id);throw error})
    this.scenes.set(id,pending)
    return pending
  }
}

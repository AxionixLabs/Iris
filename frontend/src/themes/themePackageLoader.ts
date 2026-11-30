import type {LoadedThemePackage,ThemePackageDefinition} from './types'

type PackageEntry=()=>Promise<{default:ThemePackageDefinition}>

// Owns transport/cache only. All concrete dependencies are declared by each package.
export class ThemePackageLoader {
  private entries:Record<string,PackageEntry>
  private definitions=new Map<string,Promise<ThemePackageDefinition>>()
  private scenes=new Map<string,Promise<LoadedThemePackage>>()
  constructor(entries:Record<string,PackageEntry>){this.entries=entries}

  private definition(id:string):Promise<ThemePackageDefinition>{
    const cached=this.definitions.get(id)
    if(cached)return cached
    const entry=this.entries[id]
    if(!entry)return Promise.reject(new Error('主题包不存在：'+id))
    const pending=Promise.resolve().then(entry).then(module=>{
      const value=module.default
      if(!value||typeof value!=='object'||!value.manifest||value.manifest.id!==id||value.manifest.schemaVersion!==2||value.manifest.format!=='deskflow-theme')
        throw new Error('主题包入口配置无效：'+id)
      if(Object.keys(value).some(key=>!['manifest','icons','Brand','loadScene'].includes(key)))throw new Error('主题包入口存在未定义字段：'+id)
      if(value.loadScene!==undefined&&typeof value.loadScene!=='function')throw new Error('主题包 loadScene 必须是函数：'+id)
      if(typeof value.manifest.assets?.logo!=='string'||!value.manifest.assets.logo||value.manifest.assets.logo.startsWith('./assets/'))
        throw new Error('主题包入口未解析品牌资源：'+id)
      return value
    }).catch(error=>{this.definitions.delete(id);throw error})
    this.definitions.set(id,pending)
    return pending
  }

  async load(id:string,includeScene=false):Promise<LoadedThemePackage>{
    const definition=await this.definition(id)
    const base={manifest:definition.manifest,runtime:{icons:definition.icons,Brand:definition.Brand,Scene:null}}
    if(!includeScene||!definition.loadScene)return base
    const cached=this.scenes.get(id)
    if(cached)return cached
    const pending=Promise.resolve().then(()=>definition.loadScene!()).then(Scene=>{
      if(Scene!==null&&typeof Scene!=='function'&&typeof Scene!=='object')throw new Error('主题场景组件无效：'+id)
      return {...base,runtime:{...base.runtime,Scene}}
    }).catch(error=>{this.scenes.delete(id);throw error})
    this.scenes.set(id,pending)
    return pending
  }
}

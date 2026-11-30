import type {ThemeTone} from './types'

export type ThemeConfig=Record<string,unknown>
export const themePreferenceKeys=['theme','scene_theme','window_opacity','font_app_title_size','font_app_title_bold','font_feature_title_size','font_feature_title_bold','font_feature_body_size','font_feature_body_bold','font_description_size','font_description_bold'] as const
export const themePreferences=(value:ThemeConfig):ThemeConfig=>Object.fromEntries(themePreferenceKeys.filter(key=>key in value).map(key=>[key,value[key]]))

export function resolveThemeSelection<T extends {id:string}>(config:ThemeConfig,packages:Record<string,T>){
  const requested=config.scene_theme==='none'?'classic':String(config.scene_theme||'classic')
  const id=Object.prototype.hasOwnProperty.call(packages,requested)?requested:'classic'
  const tone:ThemeTone=config.theme==='light'?'light':'dark'
  return {id,tone,manifest:packages[id]}
}

export function resolveFontVariables(config:ThemeConfig):Record<string,string>{
  const result:Record<string,string>={}
  for(const [role,fallback] of [['app_title',14],['feature_title',25],['feature_body',12],['description',10]] as const){
    const size=Number(config['font_'+role+'_size'])
    const variable=role.replace(/_/g,'-')
    result['--df-'+variable+'-size']=Math.max(8,Math.min(48,Number.isFinite(size)&&size>0?size:fallback))+'px'
    result['--df-'+variable+'-weight']=config['font_'+role+'_bold']?'700':'400'
  }
  return result
}

// One manager per WebView. The host's config-updated event synchronizes realms.
export type PreparedThemeChange={apply:()=>void;rollback:()=>void}
export class ThemeManager {
  private config:ThemeConfig
  private revision=0
  private queue=Promise.resolve()
  private save:(patch:ThemeConfig)=>Promise<ThemeConfig|null>
  private apply:(patch:ThemeConfig)=>void
  private prepare?: (config:ThemeConfig)=>Promise<PreparedThemeChange>
  constructor(initial:ThemeConfig,save:(patch:ThemeConfig)=>Promise<ThemeConfig|null>,apply:(patch:ThemeConfig)=>void,prepare?:(config:ThemeConfig)=>Promise<PreparedThemeChange>){this.config=themePreferences(initial);this.save=save;this.apply=apply;this.prepare=prepare}
  synchronize(config:ThemeConfig){this.config={...this.config,...themePreferences(config)}}
  receiveExternal(config:ThemeConfig){
    const next=themePreferences(config)
    if(Object.entries(next).some(([key,value])=>!Object.is(this.config[key],value)))this.revision++
    this.synchronize(config)
  }
  change(patch:ThemeConfig,applyVisual?:(apply:()=>void)=>Promise<void>):Promise<void>{
    const operation=this.queue.then(async()=>{
      const next=themePreferences(patch)
      if(Object.entries(next).every(([key,value])=>Object.is(this.config[key],value)))return
      const previous=Object.fromEntries(Object.keys(next).map(key=>[key,this.config[key]]))
      const revision=this.revision
      const prepared=this.prepare?await this.prepare({...this.config,...next}):undefined
      if(this.revision!==revision)throw new Error('主题配置已在其他窗口更新，请重试')
      const apply=()=>{prepared?.apply();this.synchronize(next);this.apply(next)}
      const animation=applyVisual?applyVisual(apply):Promise.resolve(apply())
      try{
        const result=await this.save(next)
        if(!result||result.ok===false)throw new Error(String(result?.message||'主题设置保存失败'))
        if(this.revision===revision){const saved={...next,...themePreferences(result)};this.synchronize(saved);this.apply(saved)}
      }catch(error){
        if(this.revision===revision){prepared?.rollback();this.synchronize(previous);this.apply(previous)}
        throw error
      }finally{await animation}
    })
    this.queue=operation.catch(()=>{})
    return operation
  }
}

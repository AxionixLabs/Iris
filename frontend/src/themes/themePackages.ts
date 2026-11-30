import type {CSSProperties} from 'react'
import type {ThemeManifest,ThemeRuntime,ThemeSceneProps} from './types'
import type {ComponentType} from 'react'

const manifests = import.meta.glob<ThemeManifest>('./*/theme.json',{eager:true,import:'default'})
const runtimes = import.meta.glob<ThemeRuntime>('./*/index.ts',{eager:true,import:'default'})
const assets = import.meta.glob<string>('./*/assets/**/*.{svg,png,jpg,jpeg,webp,avif,gif,ico,woff,woff2}',{eager:true,import:'default',query:'?url'})

export const themePackages:Record<string,ThemeManifest> = Object.create(null)
export const themeBundles:Record<string,ThemeRuntime & {Scene:ComponentType<ThemeSceneProps>|null}> = Object.create(null)
for(const [path,manifest] of Object.entries(manifests)) {
  const folder=path.split('/')[1]
  if(manifest.schemaVersion!==2||!/^[a-z][a-z0-9-]{0,63}$/.test(manifest.id)||manifest.id==='none'||manifest.id!==folder||manifest.format!=='deskflow-theme')
    throw new Error('无效的主题包标识：'+path)
  if(!['acrylic','opaque'].includes(manifest.window.material))throw new Error('主题包缺少有效窗口材质：'+folder)
  const logo=manifest.assets.logo
  const resolvedLogo=logo.startsWith('./assets/')?assets['./'+folder+'/'+logo.slice(2)]:logo
  if(logo.startsWith('./assets/')&&!resolvedLogo)throw new Error('主题包品牌资源不存在：'+folder+'/'+logo)
  themePackages[manifest.id]={...manifest,assets:{logo:resolvedLogo}}
  themeBundles[manifest.id]={Scene:null,...runtimes['./'+folder+'/index.ts']}
}
if(!themePackages.classic)throw new Error('缺少经典主题包')

export type ThemePackageId = string
export type ThemePackageTone = 'dark'|'light'
export type ThemePackage = ThemeManifest
export type {ThemeIconRole} from './types'
export type SceneTheme = string

export const normalizeThemePackage = (value:unknown):ThemePackageId =>
  typeof value==='string'&&Object.prototype.hasOwnProperty.call(themePackages,value)?value:'classic'
export const sceneThemeValue = (id:string):SceneTheme => id==='classic'?'none':id
export const normalizeSceneTheme = (value:unknown):SceneTheme => sceneThemeValue(normalizeThemePackage(value))

const kebab = (value:string) => value.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())

export function resolveThemeVariables(theme:ThemePackage,tone:ThemePackageTone):CSSProperties {
  const variables:Record<string,string> = {'--df-theme-package':theme.id}
  for(const [key,value] of Object.entries(theme.palette[tone]))variables['--df-palette-'+key]=value
  for(const [key,value] of Object.entries(theme.metrics))variables['--df-metric-'+key]=value
  for(const [key,value] of Object.entries(theme.effects[tone]))variables['--df-effect-'+key]=value
  for(const [key,value] of Object.entries(theme.tones[tone])) variables['--df-color-'+kebab(key)]=value
  for(const [key,value] of Object.entries(theme.regions[tone])) variables['--df-region-'+kebab(key)]=value
  for(const [key,value] of Object.entries(theme.typography)) variables['--df-text-'+kebab(key)]=value
  const interaction=theme.interaction[tone]
  const aliases:Record<string,string>={accent:'--df-accent',foreground:'--df-accent-foreground',hover:'--df-accent-hover',pressed:'--df-accent-pressed',soft:'--df-accent-soft',muted:'--df-accent-muted',border:'--df-accent-border',background:'--df-accent-bg',icon:'--df-ui-accent-icon',hoverBackground:'--df-ui-accent-hover-bg',hoverBorder:'--df-ui-accent-hover-border',disabledBackground:'--df-disabled-background',disabledText:'--df-disabled-text',focus:'--df-focus'}
  for(const [key,name] of Object.entries(aliases))variables[name]=interaction[key as keyof typeof interaction]
  variables['--df-ui-accent-bg']=interaction.background
  variables['--df-capture-dim']=interaction.captureDim
  variables['--df-ui-accent-border']=interaction.border
  variables['--df-theme-transition-background']=theme.tones[tone].page
  if(theme.scenePalettes) {
    for(const [key,value] of Object.entries(theme.scenePalettes[tone])) variables['--df-'+theme.id+'-'+key]=String(value)
  }
  return variables as CSSProperties
}

export const themePackageVariables = (id:ThemePackageId,tone:ThemePackageTone):CSSProperties =>
  resolveThemeVariables(themePackages[id],tone)

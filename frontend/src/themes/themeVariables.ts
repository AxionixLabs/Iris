/** 将主题包 manifest 的色调、区域材质、排版、交互强调色与控件参数汇总为根节点 CSS 变量表。 */
import type {CSSProperties} from 'react'
import type {ThemeManifest,ThemeTone} from './types.ts'
import {resolveControlVariables} from './controlTokens.ts'

type ThemePackage=ThemeManifest
type ThemePackageTone=ThemeTone

const kebab = (value:string) => value.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())
export const themeFontFamilyName=(id:string,family:string,url?:string)=>{
  const revision=url?.match(/\/([a-f0-9]{64})\/runtime\//)?.[1]
  return `DeskFlow-${id}-${family.replace(/[^A-Za-z0-9-]/g,'-')}${revision?'-'+revision:''}`
}
const defaultFontFamily='system-ui,"Segoe UI","Microsoft YaHei",sans-serif'

export function resolveThemeVariables(theme:ThemePackage,tone:ThemePackageTone):CSSProperties {
  const variables:Record<string,string> = {'--df-theme-package':theme.id}
  variables['--df-font-family-root']=theme.fonts.family==='system'?defaultFontFamily:`"${themeFontFamilyName(theme.id,theme.fonts.family,theme.fonts.url)}",${defaultFontFamily}`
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
  Object.assign(variables,resolveControlVariables(theme.controls[tone]))
  return variables as CSSProperties
}


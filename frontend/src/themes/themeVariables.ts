import type {CSSProperties} from 'react'
import type {ThemeManifest,ThemeTone} from './types.ts'

type ThemePackage=ThemeManifest
type ThemePackageTone=ThemeTone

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


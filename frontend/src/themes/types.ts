import type {ComponentType} from 'react'
import type {LucideIcon} from 'lucide-react'
import type classic from './classic/theme.json'

export type ThemeTone = 'dark'|'light'
export type ThemeSceneRegion = 'panel'|'media'|'chrome'|'toolbar'|'overlay'
export type ThemeIconRole = keyof typeof classic.icons
export type ThemeSceneProps = {tone:ThemeTone;visible:boolean;videoActive:boolean;layoutKey:string}
export type ThemeManifest = {
  schemaVersion:2; id:string;name:string;description:string;version:string;format:'deskflow-theme'
  window:{material:'acrylic'|'opaque';background:Record<ThemeTone,string>;acrylicTint:Record<ThemeTone,string>;darkMode:Record<ThemeTone,boolean>}
  interaction:Record<ThemeTone,Record<'accent'|'foreground'|'hover'|'pressed'|'soft'|'muted'|'border'|'background'|'icon'|'hoverBackground'|'hoverBorder'|'disabledBackground'|'disabledText'|'focus'|'captureDim',string>>
  palette:Record<ThemeTone,Record<string,string>>
  metrics:Record<string,string>
  effects:Record<ThemeTone,Record<string,string>>
  regions:Record<ThemeTone,typeof classic.regions.dark>
  tones:Record<ThemeTone,typeof classic.tones.dark>
  typography:typeof classic.typography
  icons:Record<ThemeIconRole,string>
  assets:{logo:string}
  scenePalettes?:Record<ThemeTone,Record<string,string>>
}
export type ThemeRuntime = {
  Scene?:ComponentType<ThemeSceneProps>|null
  icons?:Record<string,LucideIcon>
  Brand?:ComponentType
}
export type ThemePackageSummary = Pick<ThemeManifest,'id'|'name'|'description'|'version'> & {
  preview:Record<ThemeTone,string>
}
export type ThemePackageDefinition = Omit<ThemeRuntime,'Scene'> & {
  manifest:ThemeManifest
  loadScene?:()=>Promise<ComponentType<ThemeSceneProps>|null>
}
export type LoadedThemePackage = {manifest:ThemeManifest;runtime:ThemeRuntime}

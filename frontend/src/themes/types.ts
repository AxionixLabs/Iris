/** 主题包 v5 契约的核心 TypeScript 类型定义（manifest、运行时导出、场景组件与摘要信息）。 */
import type {ComponentType} from 'react'
import type {LucideIcon} from 'lucide-react'
import type icons from './classic/icons.json'
import type regions from './classic/regions.json'
import type tones from './classic/colors.json'
import type typography from './classic/typography.json'
import type {ThemeControls} from './controlTokens'
import type {ThemeStyleTree} from './themeStyleTokens'

export type ThemeTone = 'dark'|'light'
export type ThemeSceneRegion = 'panel'|'media'|'chrome'|'toolbar'|'overlay'
// pin 是截图工具栏的运行时角色，已发布的 v5 包无需增补清单。
export type ThemeIconRole = keyof typeof icons | 'pin'
export type ThemeSceneProps = {
  tone:ThemeTone;visible:boolean;videoActive:boolean;layoutKey:string
  appFocused?:boolean
  resizing?:boolean
  entrance?:{key:number;complete:()=>void}
}
export type ThemeEntranceProps={tone:ThemeTone;visible:boolean;complete:(skipReveal?:boolean)=>void}
export type ThemeSceneComponent=ComponentType<ThemeSceneProps>&{Entrance?:ComponentType<ThemeEntranceProps>}
export type ThemeManifest = {
  schemaVersion:5; id:string;name:string;description:string;version:string;format:'iris-theme'
  controls:Record<ThemeTone,ThemeControls>
  window:{material:'acrylic'|'opaque';background:Record<ThemeTone,string>;acrylicTint:Record<ThemeTone,string>;darkMode:Record<ThemeTone,boolean>}
  interaction:Record<ThemeTone,Record<'accent'|'foreground'|'hover'|'pressed'|'soft'|'muted'|'border'|'background'|'icon'|'hoverBackground'|'hoverBorder'|'disabledBackground'|'disabledText'|'focus'|'captureDim',string>>
  styles:ThemeStyleTree
  regions:Record<ThemeTone,typeof regions.dark>
  tones:Record<ThemeTone,typeof tones.dark>
  typography:typeof typography
  fonts:{family:string;source:string;weight:string;style:'normal'|'italic';url?:string}
  icons:Record<keyof typeof icons,string>
  assets:{logo:string}
  scenePalettes?:Record<ThemeTone,Record<string,string>>
}
export type ThemeRuntime = {
  activate?:()=>void|(()=>void)
  Scene?:ThemeSceneComponent|null
  icons?:Record<string,LucideIcon>
  Brand?:ComponentType
}
export type ThemePackageSummary = Pick<ThemeManifest,'id'|'name'|'description'|'version'> & {
  preview:Record<ThemeTone,string>
  source?:'bundled'|'online'|'imported'
  bundle?:{hash:string;entry:string;styles:string[]}
}
export type OnlineThemeItem = {
  id:string;name:string;description:string;version:string;size:number;sha256:string;downloadUrl:string
  previewUrl?:string
  previewUrls?:Partial<Record<ThemeTone,string>>
}
export type ThemePackageDefinition = Omit<ThemeRuntime,'Scene'> & {
  manifest:ThemeManifest
  loadScene?:()=>Promise<ThemeSceneComponent|null>
}
export type LoadedThemePackage = {manifest:ThemeManifest;runtime:ThemeRuntime}

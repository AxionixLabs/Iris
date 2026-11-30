import type {CSSProperties} from 'react'
import {themeCatalog} from './themePackageRegistry'

// Only summaries/previews are synchronous. Package code stays behind its entry.
export const themePackages=themeCatalog
export type ThemePackageId=string
export type ThemePackageTone='dark'|'light'
export type {ThemeManifest as ThemePackage,ThemeIconRole} from './types'
export type SceneTheme=string
export {resolveThemeVariables} from './themeVariables'

export const normalizeThemePackage=(value:unknown):ThemePackageId=>
  typeof value==='string'&&Object.prototype.hasOwnProperty.call(themePackages,value)?value:'classic'
export const sceneThemeValue=(id:string):SceneTheme=>id==='classic'?'none':id
export const normalizeSceneTheme=(value:unknown):SceneTheme=>sceneThemeValue(normalizeThemePackage(value))
export const themePreviewVariables=(id:string,tone:ThemePackageTone):CSSProperties=>
  ({'--df-region-page':themePackages[id].preview[tone]} as CSSProperties)

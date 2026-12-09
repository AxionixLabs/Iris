/** 主题包目录索引与命名归一化工具（公共层仅同步暴露摘要与预览色，具体包代码延迟加载）。 */
import type {CSSProperties} from 'react'
import {themeCatalog} from './themePackageRegistry'

// 仅同步导出摘要与预览色；主题包运行时与场景代码保持在各自入口后按需加载。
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

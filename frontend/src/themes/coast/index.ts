/** 海岛（Coast）主题包入口：解析配置与资源并提供异步加载的 CoastalScene 场景组件。 */
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

export default {
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.CoastalScene),
} satisfies ThemePackageDefinition

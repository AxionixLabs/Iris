import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

export default {
  manifest: {
    ...manifest,
    assets: {logo: assets[manifest.assets.logo]},
    fonts: {...manifest.fonts, url: manifest.fonts.source ? assets[manifest.fonts.source] : undefined},
  } as ThemeManifest,
  loadScene: () => import('./scene').then(module => module.WorkbenchScene),
} satisfies ThemePackageDefinition

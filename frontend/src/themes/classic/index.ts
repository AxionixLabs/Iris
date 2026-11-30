import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]}} as ThemeManifest} satisfies ThemePackageDefinition

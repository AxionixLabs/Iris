import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]}} as ThemeManifest} satisfies ThemePackageDefinition

import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})
// The workbench injects package CSS as text. Resolve this artwork through the
// package entry as well, so its URL stays correct in previews and native builds.
if(typeof document!=='undefined'){
  const artwork=document.querySelector<HTMLStyleElement>('style[data-ink-art]')??document.createElement('style')
  artwork.dataset.inkArt='true'
  artwork.textContent=`html[data-theme-package="ink"]{--ink-close-sun-art:url(${JSON.stringify(assets['./assets/close-sun.png'])});--ink-close-moon-art:url(${JSON.stringify(assets['./assets/close-moon.png'])});--ink-close-cloud-art:url(${JSON.stringify(assets['./assets/close-cloud.png'])});--ink-close-cloud-moon-art:url(${JSON.stringify(assets['./assets/close-cloud-moon.png'])})}`
  if(!artwork.isConnected)document.head.appendChild(artwork)
}

export default {
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.InkLandscape),
} satisfies ThemePackageDefinition

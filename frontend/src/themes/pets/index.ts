import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
// Mascot images are imported by the lazy scene, never by the base package.
const assets=import.meta.glob<string>(['./assets/*.ico','./assets/*.svg','./assets/*.woff','./assets/*.woff2','./assets/*.ttf','./assets/*.otf'],{eager:true,import:'default',query:'?url'})
function activate(){
  const style=document.createElement('style');style.dataset.petsArtwork='true'
  style.textContent='html[data-theme-package="pets"]{'+['cat','dog','open','closed'].map(name=>'--pets-paw-'+name+':url('+JSON.stringify(assets['./assets/paw-'+name+'.svg'])+')').join(';')+'}'
  document.head.appendChild(style)
  return()=>style.remove()
}
export default {
  activate,
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.PetScene),
} satisfies ThemePackageDefinition

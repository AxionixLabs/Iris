/** 暹罗猫（Siamese Cat）主题包入口：注入气泡边框、角贴小猫与波浪分割线资产变量，并按需加载猫咪场景。 */
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'

const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

function activate(){
  if(typeof document==='undefined')return
  const artwork=document.querySelector<HTMLStyleElement>('style[data-siamese-cat-art]')??document.createElement('style')
  artwork.dataset.siameseCatArt='true'
  const vars=(suffix:'light'|'dark')=>[
    `--siamese-bubble:url(${JSON.stringify(assets[`./assets/bubble-${suffix}.svg`])})`,
    `--siamese-bubble-accent:url(${JSON.stringify(assets[`./assets/bubble-accent-${suffix}.svg`])})`,
    `--siamese-bubble-danger:url(${JSON.stringify(assets[`./assets/bubble-danger-${suffix}.svg`])})`,
    `--siamese-bubble-card:url(${JSON.stringify(assets[`./assets/bubble-card-${suffix}.svg`])})`,
    `--siamese-mini-cat:url(${JSON.stringify(assets[`./assets/mini-cat-${suffix}.svg`])})`,
    `--siamese-wave:url(${JSON.stringify(assets[`./assets/wave-divider-${suffix}.svg`])})`,
    `--siamese-mouse-toy-url:url(${JSON.stringify(assets[`./assets/mouse-toy-${suffix}.svg`])})`,
  ].join(';')
  artwork.textContent=[
    `html[data-theme-package="siamese-cat"],html[data-theme-package="siamese-cat"] :is(.theme-dark,.app-shell.theme-dark,.themed-dialog-root.theme-dark,.screenshot-overlay.theme-dark){${vars('dark')}}`,
    `html[data-theme-package="siamese-cat"] :is(.theme-light,.app-shell.theme-light,.themed-dialog-root.theme-light,.screenshot-overlay.theme-light){${vars('light')}}`,
  ].join('\n')
  if(!artwork.isConnected)document.head.appendChild(artwork)
  return()=>{artwork.remove()}
}

export default {
  activate,
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.SiameseCatScene),
} satisfies ThemePackageDefinition

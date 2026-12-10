/** 莲（Lotus）主题包入口：导出配置、解析品牌与字体资源并注入本包作用域样式。 */
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})

// 冷启动与「切到莲」用两套入场参数：冷启动带淡入，切主题只缩放、不从底色淡入。
let coldStart=true
export default {
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  activate(){
    const root=document.documentElement
    root.classList.remove('lotus-enter','lotus-switch')
    root.classList.add(coldStart?'lotus-enter':'lotus-switch')
    coldStart=false
    window.setTimeout(()=>root.classList.remove('lotus-enter','lotus-switch'),1400)
  },
} satisfies ThemePackageDefinition

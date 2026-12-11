/**
 * 莲（Lotus）主题包入口。
 *
 * 覆盖范围（本轮）：主视图、手机工具、设置、桌面工具 / Aether 四页。
 * 提单、记录、截图工具条等页面仍保留 classic 的冷色硬编码（约 605 处），
 * 打开会看到偏蓝底色——已知未覆盖项，不是本轮新引入的问题。
 *
 * 已知行为：
 *   - 浅色与深色是两张不同照片，切换亮暗模式会换图，不是同一张调亮。
 *   - 常规使用中卡片为透明填充，只留 1px 细边与文字浅投影；压在暗花瓣上的
 *     少数行按需补羽化底，其余位置不加面板。
 *   - 入场动画仅在激活时播放一次：冷启动 0.9s、切主题 0.6s；系统开启
 *     「减少动态效果」时全部跳过。背景层不挂任何持续动画。
 *
 * 素材来源：用户用即梦（文生图）生成，原图 2560×1440 JPEG，AI 生成、用户自有。
 * 处理：保留 16:9 → 一次 Lanczos 放大到 2650×1491 → WebP q82，未裁切、未调色、
 * 未锐化。出图 seed 未记录，重出无法复现同一张。
 * 原始母版归档在 docs/theme-assets/lotus/（附 README 说明处理链）；重裁切、
 * 换构图或做三页都从那里的原始 JPEG 出发，不要从成品 webp 往回处理。
 */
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

/** 墨隐（Ink）主题包入口：注入动态水墨选中印迹/关闭图标变量、监听语义控件选中变更并懒加载场景。 */
import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})
const inkDrops=['burst','speckle','stroke','splash','pool','trail'] as const
// 主题工作台会以纯文本形式注入包内 CSS；通过包入口统一解析资产 URL，保证预览与原生打包路径均正确。
function activate(){
 if(typeof document==='undefined')return
  const artwork=document.querySelector<HTMLStyleElement>('style[data-ink-art]')??document.createElement('style')
  artwork.dataset.inkArt='true'
  const drops=inkDrops.map(kind=>`--ink-selection-${kind}-art:url(${JSON.stringify(assets[`./assets/selection-${kind}.png`])})`).join(';')
  artwork.textContent=`html[data-theme-package="ink"]{--ink-close-sun-art:url(${JSON.stringify(assets['./assets/close-sun.png'])});--ink-close-moon-art:url(${JSON.stringify(assets['./assets/close-moon.png'])});--ink-close-cloud-art:url(${JSON.stringify(assets['./assets/close-cloud.png'])});--ink-close-cloud-moon-art:url(${JSON.stringify(assets['./assets/close-cloud-moon.png'])});${drops};--ink-selection-art:var(--ink-selection-burst-art)}`
  if(!artwork.isConnected)document.head.appendChild(artwork)

  // 水墨选中印迹仅响应语义控件进入选中状态（或再次点击已选中项），绝不在悬停、重绘或亮暗切换时重抽。
  const controls='[data-control="button"],[data-control="listItem"],[data-control="dropdownOption"],[data-control="card"]:is(button,[role="button"],.clickable,[aria-selected])'
  const selected='.active,.selected,.is-selected,[aria-selected="true"],[aria-pressed="true"],[aria-checked="true"]'
  const surfaces='.app-shell,.themed-dialog-root,.screenshot-overlay'
  let chosen=new WeakSet<HTMLElement>()
  let lastDrop=-1
  const enabled=()=>document.documentElement.dataset.themePackage==='ink'
  let wasEnabled=enabled()
  const choose=(element:HTMLElement)=>{
    const choices=inkDrops.filter((kind,index)=>index!==lastDrop&&kind!==element.dataset.inkSelectionVariant)
    const kind=choices[Math.floor(Math.random()*choices.length)]
    lastDrop=inkDrops.indexOf(kind)
    element.style.setProperty('--ink-selection-art',`var(--ink-selection-${kind}-art)`)
    element.dataset.inkSelectionVariant=kind
    chosen.add(element)
  }
  const update=(element:HTMLElement)=>{
    if(!element.matches(controls)||!element.closest(surfaces))return
    if(element.matches(selected)){if(!chosen.has(element))choose(element)}
    else chosen.delete(element)
  }
  const scan=(root:ParentNode)=>root.querySelectorAll<HTMLElement>(controls).forEach(update)
  const selections=new MutationObserver(records=>{
    if(!enabled()){
      if(wasEnabled)chosen=new WeakSet<HTMLElement>()
      wasEnabled=false
      return
    }
    wasEnabled=true
    for(const record of records){
      if(record.target===document.documentElement){scan(document);continue}
      if(record.target instanceof HTMLElement){
        update(record.target)
        const owner=record.target.closest<HTMLElement>(controls)
        if(owner)update(owner)
      }
      for(const node of record.addedNodes)if(node instanceof HTMLElement){update(node);scan(node)}
    }
  })
  selections.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','aria-selected','aria-pressed','aria-checked','data-control','data-theme-package']})
  const reselect=(event:MouseEvent)=>{
    if(!enabled()||!(event.target instanceof Element))return
    const control=event.target.closest<HTMLElement>('[data-control]')
    if(control?.matches(controls)&&control.matches(selected)&&control.closest(surfaces))choose(control)
  }
  document.addEventListener('click',reselect,true)
  if(enabled())scan(document)
  return()=>{selections.disconnect();document.removeEventListener('click',reselect,true);artwork.remove();document.querySelectorAll<HTMLElement>('[data-ink-selection-variant]').forEach(element=>{delete element.dataset.inkSelectionVariant;element.style.removeProperty('--ink-selection-art')})}
}

export default {
  activate,
  manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
  loadScene:()=>import('./scene').then(module=>module.InkLandscape),
} satisfies ThemePackageDefinition

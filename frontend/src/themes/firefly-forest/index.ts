import type {ThemeManifest,ThemePackageDefinition} from '../types'
import manifest from './theme.json?theme-config'
import './theme.json?theme-styles.css'
import './styles.css'
const assets=import.meta.glob<string>('./assets/*',{eager:true,import:'default',query:'?url'})
function activate(){
 const bursts=new Map<HTMLElement,number>()
 const quiet=matchMedia('(prefers-reduced-motion: reduce)'),contrast=matchMedia('(prefers-contrast: more)'),forced=matchMedia('(forced-colors: active)')
 const clear=()=>{bursts.forEach((timer,node)=>{clearTimeout(timer);node.remove()});bursts.clear()}
 const click=(event:MouseEvent)=>{
  if(document.documentElement.dataset.themePackage!=='firefly-forest'||quiet.matches||contrast.matches||forced.matches||document.hidden)return
  if(!(event.target instanceof Element))return
  const button=event.target.closest<HTMLElement>('[data-control="button"],button')
  if(!button||!button.closest('.app-shell:not(.clipboard-popup):not(.dialog-window):not(.dialog-shell)')||button.closest('[data-scene-region="media"],[data-scene-region="overlay"],.themed-dialog-root,.screenshot-overlay'))return
  const variant=button.getAttribute('data-variant')
  const isPrimaryAction=variant==='confirm'||variant==='deleteConfirm'||!!button.closest('.topbar,.sidebar')
  if(!isPrimaryAction)return
  if(button.matches(':disabled,[aria-disabled="true"],[aria-busy="true"]'))return
  // Clip decoration to button edges; never intercept the business event.
  const rect=button.getBoundingClientRect(),burst=document.createElement('span')
  burst.className='firefly-click-burst';burst.setAttribute('aria-hidden','true')
  Object.assign(burst.style,{left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`})
  for(let i=0;i<3;i++)burst.appendChild(document.createElement('i'))
  if(bursts.size>=3)clear()
  document.body.appendChild(burst)
  bursts.set(burst,window.setTimeout(()=>{burst.remove();bursts.delete(burst)},700))
 }
 document.addEventListener('click',click,true)
 document.addEventListener('visibilitychange',clear)
 document.addEventListener('scroll',clear,true);window.addEventListener('resize',clear)
 const prefs=[quiet,contrast,forced];prefs.forEach(q=>q.addEventListener('change',clear))
 return()=>{clear();document.removeEventListener('click',click,true);document.removeEventListener('visibilitychange',clear);document.removeEventListener('scroll',clear,true);window.removeEventListener('resize',clear);prefs.forEach(q=>q.removeEventListener('change',clear))}
}
export default {
 activate,
 manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:manifest.fonts.source?assets[manifest.fonts.source]:undefined}} as ThemeManifest,
 loadScene:()=>import('./scene').then(module=>module.FireflyForestScene),
} satisfies ThemePackageDefinition

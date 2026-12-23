/** 运行时主题包目录注册表：汇总内置主题摘要并同步宿主导入的外部 .iristheme 主题包。 */
import catalog from 'virtual:iris-theme-catalog'
import type {ThemePackageDefinition} from './types'
import {ThemePackageLoader} from './themePackageLoader'
import {themeSdk} from './themeSdk'
import {api} from '../platform/nativeApi'
import type {ThemePackageSummary} from './types'

const entries=import.meta.env.DEV?import.meta.glob<{default:ThemePackageDefinition}>('./*/index.ts'):{}
const loaders=Object.fromEntries(Object.entries(entries).map(([path,load])=>[path.split('/')[1],load]))
const sourceCatalog=Object.fromEntries(Object.keys(loaders).map(id=>[id,catalog[id]]))
export const themeCatalog={...catalog}
export const themePackageLoader=new ThemePackageLoader(loaders)
const installed=new Map<string,string>(),listeners=new Set<()=>void>()
let revision=0,request=0
export const subscribeThemeCatalog=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener)}}
export const themeCatalogRevision=()=>revision
/** 从原生宿主或开发服务器拉取最新主题包目录，增量注册/注销外部主题包并通知订阅方刷新。 */
export async function refreshThemeCatalog(force=false){
 const native=api()
 if(!native?.get_theme_packages&&!import.meta.env.DEV)return
 const ticket=++request
 const result=native?.get_theme_packages?await native.get_theme_packages():await(await fetch('/__theme-bundles/catalog')).json()
 if(ticket!==request)return
 if(!result?.ok||!Array.isArray(result.items))throw Error(result?.message||'无法读取主题包目录')
 let changed=false
 const present=new Set<string>()
 for(const item of result.items as ThemePackageSummary[]){
  if(!item.bundle||!/^[a-z][a-z0-9-]{0,63}$/.test(item.id)||!/^([a-f0-9]{64})$/.test(item.bundle.hash)||!Array.isArray(item.bundle.styles))continue
  const prefix=`/${item.bundle.hash}/runtime/`
  const trustedUrl=(value:string)=>{try{const url=new URL(value);return (url.origin==='https://iris-themes.local'||url.origin===location.origin)&&url.pathname.startsWith(prefix)&&!url.search&&!url.hash}catch{return false}}
  if(!trustedUrl(item.bundle.entry)||!item.bundle.styles.every(trustedUrl))continue
  present.add(item.id)
  if(installed.get(item.id)===item.bundle.hash&&themeCatalog[item.id]?.source===item.source)continue
  const bundle=item.bundle
  const builtIn=catalog[item.id]
  themeCatalog[item.id]={...item,preview:item.preview.dark.startsWith('url(')?item.preview:(builtIn?.preview??item.preview)}
  themePackageLoader.register(item.id,async()=>{
   const sheets:HTMLLinkElement[]=[]
   try{
    await Promise.all(bundle.styles.map(url=>new Promise<void>((resolve,reject)=>{
     const link=document.createElement('link');sheets.push(link);link.rel='stylesheet';link.media='not all';link.href=url;link.dataset.themeBundle=item.id;link.onload=()=>resolve();link.onerror=()=>reject(Error('无法加载主题样式：'+url));document.head.appendChild(link)
    })))
    const module=await themeSdk.importModule(bundle.entry) as {default:ThemePackageDefinition}
    const activate=module.default.activate
    return {default:{...module.default,activate:()=>{sheets.forEach(sheet=>{sheet.media='all'});const dispose=activate?.();return()=>{dispose?.();sheets.forEach(sheet=>{sheet.media='not all'})}}}}
   }catch(error){sheets.forEach(sheet=>sheet.remove());throw error}
  })
  installed.set(item.id,bundle.hash);changed=true
 }
 for(const id of installed.keys())if(!present.has(id)){
  installed.delete(id);themePackageLoader.unregister(id)
  if(sourceCatalog[id]){themeCatalog[id]=sourceCatalog[id];if(loaders[id])themePackageLoader.register(id,loaders[id])}else delete themeCatalog[id]
  changed=true
 }
 for(const id of Object.keys(themeCatalog))if(!present.has(id)&&!loaders[id]){delete themeCatalog[id];themePackageLoader.unregister(id);changed=true}
 if(changed||force){revision++;listeners.forEach(listener=>listener())}
}

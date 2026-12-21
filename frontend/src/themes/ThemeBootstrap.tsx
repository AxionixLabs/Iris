/**
 * 启动期主题引导组件：先读取配置并按需加载选中的主题包（含可选场景脚本），就绪后再挂载主应用。
 * 这样首帧渲染与握手前即可拿到完整的主题变量与字体。
 */
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react'
import {waitForApi} from '../platform/nativeApi'
import {themePackageLoader,refreshThemeCatalog} from './themePackageRegistry'
import {normalizeThemePackage,sceneThemeValue} from './themePackages'
import type {ThemeConfig} from './themeManager'
import type {LoadedThemePackage} from './types'

type InitialTheme={config:ThemeConfig;loaded:LoadedThemePackage;includeScene:boolean;error:string}
const InitialThemeContext=createContext<InitialTheme|null>(null)
let initial:Promise<InitialTheme>|undefined

function loadInitialTheme():Promise<InitialTheme>{
  if(initial)return initial
  initial=(async()=>{
    const api=await waitForApi()
    if(!api)throw new Error('应用服务尚未就绪，请重试')
    let config:ThemeConfig={}
    let revision=0
    const webview=window.chrome?.webview
    const onConfig=(event:MessageEvent)=>{
      if(event.data?.kind==='config-updated'&&event.data.config&&typeof event.data.config==='object'){
        config={...config,...event.data.config};revision++
      }
    }
    webview?.addEventListener('message',onConfig)
    try{
      const beforeRead=revision
      const [fetched]=await Promise.all([api.get_config(),refreshThemeCatalog()])
      if(!fetched||typeof fetched!=='object'||Array.isArray(fetched))throw new Error('无法读取应用配置，请重新加载')
      config=beforeRead===revision?fetched:{...fetched,...config}
      const includeScene=!new URLSearchParams(window.location.search).get('dialog')
      for(;;){
        const beforeLoad=revision
        const id=normalizeThemePackage(config.scene_theme==='none'?'classic':config.scene_theme)
        let loaded:LoadedThemePackage,error=''
        try{loaded=await themePackageLoader.load(id,includeScene)}
        catch(reason){
          if(beforeLoad!==revision)continue
          if(id==='classic')throw reason
          loaded=await themePackageLoader.load('classic',includeScene)
          error='主题加载失败，已恢复经典主题：'+String(reason instanceof Error?reason.message:reason)
        }
        if(beforeLoad!==revision)continue
        return{config:{...config,scene_theme:sceneThemeValue(loaded.manifest.id)},loaded,includeScene,error}
      }
    }finally{webview?.removeEventListener('message',onConfig)}
  })().catch(error=>{initial=undefined;throw error})
  return initial
}

// 在选中的主题包就绪后再挂载 App，确保启动副作用与首帧握手前样式已经到位。
export function ThemeBootstrap({children}:{children:ReactNode}){
  const [value,setValue]=useState<InitialTheme|null>(null)
  const [error,setError]=useState('')
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let active=true
    void loadInitialTheme().then(value=>{if(active)setValue(value)},reason=>{if(active)setError(String(reason instanceof Error?reason.message:reason))})
    return()=>{active=false}
  },[attempt])
  if(value)return <InitialThemeContext.Provider value={value}>{children}</InitialThemeContext.Provider>
  return error?<div role="alert">{error}<button type="button" onClick={()=>{setError('');setAttempt(value=>value+1)}}>重新加载</button></div>:null
}

/** 获取启动阶段已解析并挂载的初始主题上下文。 */
export function useInitialTheme(){
  const value=useContext(InitialThemeContext)
  if(!value)throw new Error('缺少启动主题')
  return value
}

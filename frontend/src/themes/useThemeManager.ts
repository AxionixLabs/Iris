/** 主题管理器 React Hook：负责启动挂载、按需加载主题包、入场前奏衔接、失败回退及跨窗口同步。 */
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type Dispatch,type SetStateAction} from 'react'
import {flushSync} from 'react-dom'
import {themePackages,resolveThemeVariables,sceneThemeValue} from './themePackages'
import {themePackageLoader,themeCatalogRevision,subscribeThemeCatalog,refreshThemeCatalog} from './themePackageRegistry'
import {ThemeManager,resolveFontVariables,resolveThemeSelection,type ThemeConfig} from './themeManager'
import {transitionTheme} from '../features/theme/themeTransition'
import {useSystemThemePreferences} from './useSystemThemePreferences'
import {useInitialTheme} from './ThemeBootstrap'
import type {LoadedThemePackage,ThemeTone,ThemeSceneComponent} from './types'

type AppliedTheme={loaded:LoadedThemePackage;tone:ThemeTone;entryKey?:number}

export function useThemeManager<T extends ThemeConfig>(config:T,setConfig:Dispatch<SetStateAction<T>>,save:(patch:ThemeConfig)=>Promise<ThemeConfig|null>){
  const initial=useInitialTheme()
  const catalogRevision=useSyncExternalStore(subscribeThemeCatalog,themeCatalogRevision)
  const appliedCatalog=useRef(catalogRevision)
  const [view,setView]=useState<AppliedTheme>(()=>({loaded:initial.loaded,tone:initial.config.theme==='light'?'light':'dark'}))
  const viewRef=useRef(view)
  const generation=useRef(0)
  const entrySequence=useRef(0)
  const [prelude,setPrelude]=useState<{id:string;Component:NonNullable<ThemeSceneComponent['Entrance']>;tone:ThemeTone;complete:(skipReveal?:boolean)=>void}|null>(null)
  const finishPrelude=useRef<(()=>void)|null>(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState(initial.error)
  useEffect(()=>{
    const webview=window.chrome?.webview
    const refresh=(event:MessageEvent)=>{if(event.data?.kind==='theme-packages-updated')void refreshThemeCatalog(true).catch(reason=>setError(String(reason)))}
    webview?.addEventListener('message',refresh)
    return()=>webview?.removeEventListener('message',refresh)
  },[])
  const [busy,setBusy]=useState(false)
  const system=useSystemThemePreferences()
  const pending=useRef(0)
  const commit=(value:AppliedTheme)=>{generation.current++;viewRef.current=value;setView(value);setPrelude(null);setLoading(false);setError('')}
  const callbacks=useRef({save,setConfig,commit});callbacks.current={save,setConfig,commit}
  const manager=useRef<ThemeManager|null>(null)
  if(!manager.current)manager.current=new ThemeManager(config,patch=>callbacks.current.save(patch),patch=>callbacks.current.setConfig(current=>({...current,...patch})),async desired=>{
    const selection=resolveThemeSelection(desired,themePackages)
    const loaded=await themePackageLoader.load(selection.id,initial.includeScene)
    const previous=viewRef.current
    const Entrance=loaded.runtime.Scene?.Entrance
    let skipReveal=false
    if(initial.includeScene&&Entrance&&previous.loaded.manifest.id!==selection.id){
      await new Promise<void>(resolve=>{
        const complete=(skip=false)=>{
          skipReveal=skip
          // 保持带 key 的入场视觉组件挂载，直至新主题包正式提交；提前清空会导致 await 间隙画布销毁。
          if(finishPrelude.current===complete)finishPrelude.current=null
          resolve()
        }
        finishPrelude.current=complete;setPrelude({id:selection.id,Component:Entrance,tone:selection.tone,complete})
      })
    }
    const entryKey=!skipReveal&&initial.includeScene&&loaded.runtime.Scene&&previous.loaded.manifest.id!==selection.id?++entrySequence.current:undefined
    return{apply:()=>callbacks.current.commit({loaded,tone:selection.tone,entryKey}),rollback:()=>callbacks.current.commit({...previous,entryKey:undefined})}
  })
  manager.current.synchronize(config)
  const desired=resolveThemeSelection(config,themePackages)
  useEffect(()=>{if(finishPrelude.current){finishPrelude.current();setPrelude(null)}},[desired.id,desired.tone])
  useEffect(()=>()=>{finishPrelude.current?.()},[])
  useEffect(()=>{
    if(viewRef.current.loaded.manifest.id===desired.id&&viewRef.current.tone===desired.tone&&appliedCatalog.current===catalogRevision)return
    const ticket=++generation.current
    setLoading(true)
    void themePackageLoader.load(desired.id,initial.includeScene).then(loaded=>{
      if(ticket===generation.current){appliedCatalog.current=catalogRevision;commit({loaded,tone:desired.tone})}
    },reason=>{
      if(ticket!==generation.current)return
      setLoading(false);setError('主题加载失败：'+String(reason instanceof Error?reason.message:reason))
      const previous=viewRef.current
      callbacks.current.setConfig(current=>({...current,theme:previous.tone,scene_theme:sceneThemeValue(previous.loaded.manifest.id)}))
    })
    return()=>{if(ticket===generation.current)generation.current++}
  },[desired.id,desired.tone,initial.includeScene,catalogRevision])
  const resolved=useMemo(()=>{
    const {manifest,runtime}=view.loaded
    const entryKey=view.entryKey
    const entrance=entryKey===undefined?undefined:{key:entryKey,complete:()=>{
      if(viewRef.current.entryKey!==entryKey)return
      const next={...viewRef.current,entryKey:undefined}
      viewRef.current=next;setView(next)
    }}
    return {id:manifest.id,tone:view.tone,manifest,runtime,...system,scene:sceneThemeValue(manifest.id),Scene:runtime.Scene,entrance,
      variables:{...resolveFontVariables(config),...resolveThemeVariables(manifest,view.tone),
        '--df-native-shell-alpha':'0.6','--df-native-panel-alpha':String(Math.max(0,Math.min(1,Number(config.window_opacity)||0)))}}
  },[config.font_app_title_size,config.font_feature_title_size,config.font_feature_body_size,config.font_description_size,config.window_opacity,view,system])
  useLayoutEffect(()=>{
    const root=document.documentElement
    root.dataset.sceneTheme=resolved.scene;root.dataset.themePackage=resolved.id
    root.dataset.themeContrast=resolved.contrast?'forced':'normal'
    root.dataset.reducedMotion=String(resolved.reducedMotion)
    for(const [name,value] of Object.entries(resolved.variables))root.style.setProperty(name,String(value))
    document.body.classList.toggle('theme-light',resolved.tone==='light')
    return()=>{delete root.dataset.sceneTheme;delete root.dataset.themePackage}
  },[resolved])
  const change=async(patch:ThemeConfig,animated=false)=>{
    pending.current++;setBusy(true)
    try{await manager.current!.change(patch,animated?apply=>transitionTheme(patch.theme==='light'?'light':'dark',()=>flushSync(apply)):undefined)}
    finally{if(!finishPrelude.current)setPrelude(null);pending.current--;setBusy(pending.current>0)}
  }
  return {...resolved,prelude,error,busy:busy||loading,change,receiveExternal:(value:ThemeConfig)=>manager.current!.receiveExternal(value)}
}

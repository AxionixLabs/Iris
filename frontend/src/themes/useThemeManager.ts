import {useLayoutEffect,useMemo,useRef,useState,type Dispatch,type SetStateAction} from 'react'
import {flushSync} from 'react-dom'
import {themePackages,themeBundles,themePackageVariables,sceneThemeValue} from './themePackages'
import {ThemeManager,resolveFontVariables,resolveThemeSelection,type ThemeConfig} from './themeManager'
import {transitionTheme} from '../features/theme/themeTransition'
import {useSystemThemePreferences} from './useSystemThemePreferences'

export function useThemeManager<T extends ThemeConfig>(config:T,setConfig:Dispatch<SetStateAction<T>>,save:(patch:ThemeConfig)=>Promise<ThemeConfig|null>){
  const [busy,setBusy]=useState(false)
  const system=useSystemThemePreferences()
  const pending=useRef(0)
  const callbacks=useRef({save,setConfig});callbacks.current={save,setConfig}
  const manager=useRef<ThemeManager|null>(null)
  if(!manager.current)manager.current=new ThemeManager(config,patch=>callbacks.current.save(patch),patch=>callbacks.current.setConfig(current=>({...current,...patch})))
  manager.current.synchronize(config)
  const resolved=useMemo(()=>{
    const selection=resolveThemeSelection(config,themePackages)
    const accessibility:Record<string,string>={}
    if(system.reducedMotion)for(const key of Object.keys(selection.manifest.effects[selection.tone]))if(key.startsWith('duration'))accessibility['--df-effect-'+key]='0s'
    return {...selection,...system,scene:sceneThemeValue(selection.id),Scene:themeBundles[selection.id].Scene,
      variables:{...resolveFontVariables(config),...themePackageVariables(selection.id,selection.tone),
        ...accessibility,
        '--df-native-shell-alpha':'0.6','--df-native-panel-alpha':String(Math.max(0,Math.min(1,Number(config.window_opacity)||0)))}}
  },[config,system])
  useLayoutEffect(()=>{
    const root=document.documentElement
    root.dataset.sceneTheme=resolved.scene;root.dataset.themePackage=resolved.id
    root.dataset.themeContrast=resolved.contrast?'forced':'normal'
    root.dataset.reducedMotion=String(resolved.reducedMotion)
    // Body portals and the document background share primitive package tokens.
    for(const [name,value] of Object.entries(resolved.variables))root.style.setProperty(name,String(value))
    document.body.classList.toggle('theme-light',resolved.tone==='light')
    return()=>{delete root.dataset.sceneTheme;delete root.dataset.themePackage}
  },[resolved])
  const change=async(patch:ThemeConfig,animated=false)=>{
    pending.current++;setBusy(true)
    try{await manager.current!.change(patch,animated?apply=>transitionTheme(patch.theme==='light'?'light':'dark',()=>flushSync(apply)):undefined)}
    finally{pending.current--;setBusy(pending.current>0)}
  }
  return {...resolved,busy,change,receiveExternal:(value:ThemeConfig)=>manager.current!.receiveExternal(value)}
}

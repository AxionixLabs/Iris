/** 线上主题索引拉取与按需下载安装状态管理 Hook。 */
import {useCallback,useEffect,useRef,useState} from 'react'
import {api} from '../platform/nativeApi'
import {refreshThemeCatalog} from './themePackageRegistry'
import type {OnlineThemeItem} from './types'

export type OnlineThemesState = {
  items:OnlineThemeItem[]
  loading:boolean
  error:string
  installingId:string
  refresh:()=>Promise<void>
  install:(id:string)=>Promise<void>
}

export function useOnlineThemes(active:boolean):OnlineThemesState {
  const [items,setItems]=useState<OnlineThemeItem[]>([])
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [installingId,setInstallingId]=useState('')
  const requestId=useRef(0)
  const loadedOnce=useRef(false)

  const refresh=useCallback(async()=>{
    const native=api()
    if(!native?.get_online_themes)return
    const ticket=++requestId.current
    setLoading(true)
    setError('')
    try{
      const result=await native.get_online_themes()
      if(ticket!==requestId.current)return
      if(!result?.ok||!Array.isArray(result.items)){
        setError(result?.message||'无法获取线上主题列表')
        return
      }
      setItems(result.items)
      loadedOnce.current=true
    }catch(reason){
      if(ticket!==requestId.current)return
      setError(reason instanceof Error?reason.message:'无法获取线上主题列表')
    }finally{
      if(ticket===requestId.current)setLoading(false)
    }
  },[])

  useEffect(()=>{
    if(!active||loadedOnce.current)return
    void refresh()
  },[active,refresh])

  const install=useCallback(async(id:string)=>{
    const native=api()
    if(!native?.install_online_theme)throw new Error('当前环境不支持线上下载主题')
    setInstallingId(id)
    try{
      const result=await native.install_online_theme(id)
      if(!result?.ok)throw new Error(result?.message||'主题下载安装失败')
      await refreshThemeCatalog(true)
    }finally{
      setInstallingId(current=>current===id?'':current)
    }
  },[])

  return {items,loading,error,installingId,refresh,install}
}

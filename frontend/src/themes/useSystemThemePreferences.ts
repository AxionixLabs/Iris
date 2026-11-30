import {useEffect,useState} from 'react'

export function useSystemThemePreferences(){
  const read=()=>({reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches,contrast:window.matchMedia('(forced-colors: active)').matches})
  const [preferences,setPreferences]=useState(read)
  useEffect(()=>{
    const queries=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(query=>window.matchMedia(query))
    const update=()=>setPreferences(read())
    queries.forEach(query=>query.addEventListener('change',update));update()
    return()=>queries.forEach(query=>query.removeEventListener('change',update))
  },[])
  return preferences
}

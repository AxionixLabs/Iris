import {createContext,useContext,useLayoutEffect,type ReactNode} from 'react'
import type {ThemeManifest,ThemeRuntime} from './types'

const ThemePackageContext = createContext<{manifest:ThemeManifest;runtime:ThemeRuntime}|null>(null)

// The package comes from App's existing saved configuration; this adds no state.
export function ThemePackageProvider({value,runtime,children}:{value:ThemeManifest;runtime:ThemeRuntime;children:ReactNode}) {
  useLayoutEffect(()=>runtime.activate?.(),[runtime.activate])
  return <ThemePackageContext.Provider value={{manifest:value,runtime}}>{children}</ThemePackageContext.Provider>
}

function useLoadedTheme(){
  const value=useContext(ThemePackageContext)
  if(!value)throw new Error('主题包尚未加载')
  return value
}
export const useThemePackage=()=>useLoadedTheme().manifest
export const useThemeRuntime=()=>useLoadedTheme().runtime

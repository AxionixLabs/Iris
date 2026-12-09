/** 当前生效主题包的上下文提供器，并在布局阶段同步执行包的 activate 生命周期钩子。 */
import {createContext,useContext,useLayoutEffect,type ReactNode} from 'react'
import type {ThemeManifest,ThemeRuntime} from './types'

const ThemePackageContext = createContext<{manifest:ThemeManifest;runtime:ThemeRuntime}|null>(null)

// 主题包实例由 App 已保存的配置决定，此处不额外复制或持有主题状态。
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

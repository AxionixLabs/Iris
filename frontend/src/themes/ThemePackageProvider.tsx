import {createContext,useContext,type ReactNode} from 'react'
import {themePackages,themeBundles,type ThemePackage} from './themePackages'

const ThemePackageContext = createContext<ThemePackage>(themePackages.classic)

// The package comes from App's existing saved configuration; this adds no state.
export function ThemePackageProvider({value,children}:{value:ThemePackage;children:ReactNode}) {
  return <ThemePackageContext.Provider value={value}>{children}</ThemePackageContext.Provider>
}

export const useThemePackage = () => useContext(ThemePackageContext)
export const useThemeRuntime = () => themeBundles[useThemePackage().id]

import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react'

const LiquidGlassContext = createContext(false)

export function DisplayModeProvider({mode, children}:{mode:string; children:ReactNode}) {
  const liquidGlass = mode === 'liquid-glass'
  useLayoutEffect(() => {
    document.documentElement.dataset.visualMode = liquidGlass ? 'liquid-glass' : 'normal'
  }, [liquidGlass])
  return <LiquidGlassContext.Provider value={liquidGlass}>{children}</LiquidGlassContext.Provider>
}

export const useLiquidGlass = () => useContext(LiquidGlassContext)

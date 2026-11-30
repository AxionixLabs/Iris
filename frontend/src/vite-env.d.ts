/// <reference types="vite/client" />

declare module 'virtual:deskflow-theme-catalog' {
  const catalog:Record<string,import('./themes/types').ThemePackageSummary>
  export default catalog
}

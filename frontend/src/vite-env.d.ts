/// <reference types="vite/client" />

declare module '*?theme-config' {
  const manifest:import('./themes/types').ThemeManifest
  export default manifest
}

declare module 'virtual:deskflow-theme-catalog' {
  const catalog:Record<string,import('./themes/types').ThemePackageSummary>
  export default catalog
}

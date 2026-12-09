/// <reference types="vite/client" />

/** 声明主题配置文件（?theme-config）与虚拟主题目录模块的类型定义。 */
declare module '*?theme-config' {
  const manifest:import('./themes/types').ThemeManifest
  export default manifest
}

/** 构建期注入的内置主题包摘要索引。 */
declare module 'virtual:deskflow-theme-catalog' {
  const catalog:Record<string,import('./themes/types').ThemePackageSummary>
  export default catalog
}

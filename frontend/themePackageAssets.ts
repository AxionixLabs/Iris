import {readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import type {Plugin} from 'vite'
import {validateThemeRoot} from './src/themes/theme-package-validator.mjs'

// Local theme content, separate from application update/release manifests.
export function themePackageAssets():Plugin {
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  return {name:'deskflow-theme-packages',generateBundle() {
    const errors=validateThemeRoot(root)
    if(errors.length)this.error('主题包校验失败：\n'+errors.map(error=>' - '+error).join('\n'))
    for(const directory of readdirSync(root,{withFileTypes:true})) {
      if(!directory.isDirectory())continue
      const path=root+directory.name+'/theme.json'
      try {
        const source=readFileSync(path,'utf8')
        const manifest=JSON.parse(source)
        this.emitFile({type:'asset',fileName:'themes/'+manifest.id+'/theme.json',source})
      } catch { /* validator above reports the actionable error */ }
    }
  }}
}

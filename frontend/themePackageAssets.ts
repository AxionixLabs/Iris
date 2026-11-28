import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import type {Plugin} from 'vite'

// Local theme content, separate from application update/release manifests.
export function themePackageAssets():Plugin {
  const root=fileURLToPath(new URL('./src/themes/',import.meta.url))
  return {name:'deskflow-theme-packages',generateBundle() {
    for(const directory of readdirSync(root,{withFileTypes:true})) {
      if(!directory.isDirectory())continue
      const path=root+directory.name+'/theme.json'
      if(!existsSync(path))continue
      const source=readFileSync(path,'utf8')
      const manifest=JSON.parse(source)
      if(manifest.id!==directory.name||manifest.id==='none'||!/^[a-z][a-z0-9-]{0,63}$/.test(manifest.id)||manifest.format!=='deskflow-theme')
        this.error('无效的主题包标识：'+path)
      if(!['acrylic','opaque'].includes(manifest.window?.material)||!['dark','light'].every(tone=>/^#[0-9a-f]{6}$/i.test(manifest.window?.background?.[tone]||'')))
        this.error('主题包必须声明窗口材质和亮暗背景色：'+path)
      this.emitFile({type:'asset',fileName:'themes/'+manifest.id+'/theme.json',source})
    }
  }}
}

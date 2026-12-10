import {existsSync,readdirSync,readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {verifyThemeBundle} from './src/themes/themeBundle.mjs'
const cache=new Map()
export function readBundledThemes(frontend){
 const directory=join(frontend,'theme-bundles')
 if(!existsSync(directory))return []
 return readdirSync(directory).filter(name=>name.endsWith('.iristheme')).sort().map(name=>{
  const file=join(directory,name),stat=statSync(file),cached=cache.get(file)
  if(stat.size>64*1024*1024)throw Error(name+' 超过主题包 64 MiB 限制')
  let result=cached?.mtime===stat.mtimeMs&&cached?.size===stat.size?cached.result:null
  if(!result){const buffer=readFileSync(file),verified=verifyThemeBundle(buffer);result={...verified,buffer,hash:createHash('sha256').update(buffer).digest('hex')};cache.set(file,{mtime:stat.mtimeMs,size:stat.size,result})}
  const id=result.compiledManifest.id
  if(result.manifest.bundleKind!=='runtime'||name!==id+'.iristheme')throw Error(name+' 必须是以主题 ID 命名的运行包')
  if(existsSync(join(frontend,'src/themes',id)))throw Error('主题源码与单文件包 ID 重复：'+id)
  return result
 })
}

import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {resolve,dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {verifyThemeBundle} from '../src/themes/themeBundle.mjs'

const root=resolve(process.argv[2]),dist=resolve(process.argv[3]),items=[]
await mkdir(root,{recursive:true})
for(const id of ['classic','coast','ink']){
  const bytes=await readFile(resolve(dist,'themes',id+'.dftheme'))
  const {compiledManifest:theme,manifest,entries}=verifyThemeBundle(bytes)
  const hash=createHash('sha256').update(bytes).digest('hex')
  for(const [path,data]of entries)if(path.startsWith('runtime/')){
    const destination=resolve(root,hash,path);await mkdir(dirname(destination),{recursive:true});await writeFile(destination,data)
  }
  const base='https://deskflow-themes.local/'+hash+'/'
  items.push({id,name:theme.name,description:theme.description,version:theme.version,preview:theme.window.background,bundle:{hash,entry:base+'runtime/index.js',styles:manifest.payload.styles.map(path=>base+path)}})
}
await writeFile(resolve(root,'catalog.json'),JSON.stringify({ok:true,items}))

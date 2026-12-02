// Creates a self-contained external theme in a temporary directory, never src/themes.
import {mkdtempSync,writeFileSync,readFileSync,copyFileSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createTheme} from '../scripts/create-theme.mjs'
import {compileTheme} from '../scripts/compile-theme.mjs'
const id='native-external-probe',temporary=mkdtempSync(join(tmpdir(),'deskflow-native-bundle-')),directory=join(temporary,id)
try{
 createTheme({id,name:'外部主题验证',out:directory,guide:fileURLToPath(new URL('../../theme-kit/standalone-guide.md',import.meta.url))})
 const metadata=JSON.parse(readFileSync(join(directory,'theme.json'),'utf8'));metadata.version='1.0.0';writeFileSync(join(directory,'theme.json'),JSON.stringify(metadata))
 writeFileSync(join(directory,'fonts.json'),JSON.stringify({family:'External Sans',source:'./assets/external.ttf',weight:'400',style:'normal'}))
 copyFileSync('C:/Windows/Fonts/arial.ttf',join(directory,'assets/external.ttf'))
 const icons=JSON.parse(readFileSync(join(directory,'icons.json'),'utf8'));icons.phone='external-phone';writeFileSync(join(directory,'icons.json'),JSON.stringify(icons))
 writeFileSync(join(directory,'index.ts'),[
  "import {Flame} from 'lucide-react'", "import manifest from './theme.json?theme-config'", "import './theme.json?theme-styles.css'",
  "const assets=import.meta.glob('./assets/*',{eager:true,import:'default',query:'?url'})",
  "export default {manifest:{...manifest,assets:{logo:assets[manifest.assets.logo]},fonts:{...manifest.fonts,url:assets[manifest.fonts.source]}},icons:{'external-phone':Flame},loadScene:()=>import('./scene').then(m=>m.Scene)}",
 ].join('\n'))
 writeFileSync(join(directory,'scene.tsx'),"import {useState} from 'react';export function Scene(){const [count,setCount]=useState(0);return <button data-native-bundle-scene onClick={()=>setCount(value=>value+1)}>{count}</button>}")
 const file=resolve(process.argv[2]);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,(await compileTheme(directory)).buffer)
 console.log('Built external runtime fixture: '+file)
}finally{rmSync(temporary,{recursive:true,force:true})}

import {build} from 'vite'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {readThemeSource} from '../src/themes/theme-source.mjs'
import {validateThemePackage,contract} from '../src/themes/theme-package-validator.mjs'
import {renderThemeStyleCss} from '../src/themes/themeStyleTokens.ts'
import {createThemeBundle,verifyThemeBundle} from '../src/themes/themeBundle.mjs'

const frontend=fileURLToPath(new URL('../',import.meta.url))
export async function compileTheme(directory,{includeSource=true}={}){
 const manifest=readThemeSource(directory)
 const errors=validateThemePackage(directory,manifest.id);if(errors.length)throw Error(errors.join('\n'))
 const output=mkdtempSync(join(tmpdir(),'deskflow-theme-compile-'))
 const shared={react:{field:'react',exports:Object.keys(React)},'react/jsx-runtime':{field:'jsx',exports:Object.keys(jsx)}}
 const plugin={name:'deskflow-theme-compiler',enforce:'pre',renderChunk(code){
  // Retrying an ESM URL that failed once otherwise reuses the browser's rejection.
  // Dependencies remain in the build graph; only the emitted transport is shared.
  return {code:code.replace(/import\((['"])(\.\/[^'"]+)\1\)/g,(_,quote,path)=>`globalThis.__deskflowThemeSdk.importModule(${JSON.stringify(path)},import.meta.url)`),map:null}
 },resolveId(id){
  if(shared[id])return '\0theme-sdk:'+id
  if(id==='lucide-react')return fileURLToPath(import.meta.resolve('lucide-react'))
  if(id==='./theme.json?theme-config')return '\0theme-manifest'
  if(id==='./theme.json?theme-styles.css')return '\0theme-style.css'
 },load(id){
  if(id==='\0theme-manifest')return 'export default '+JSON.stringify(manifest)
  if(id==='\0theme-style.css')return renderThemeStyleCss(manifest.id,manifest.styles,contract.manifest.styles.bindings)
  if(id.startsWith('\0theme-sdk:')){
   const module=shared[id.slice('\0theme-sdk:'.length)]
   return `const sdk=globalThis.__deskflowThemeSdk;if(!sdk||sdk.version!==1)throw Error('主题 SDK 不兼容');const runtime=sdk.${module.field};\n`+module.exports.filter(key=>key!=='default'&&/^[$\w]+$/.test(key)).map(key=>`export const ${key}=runtime.${key};`).join('\n')+'\nexport default runtime;'
  }
 }}
 try{
  await build({configFile:false,root:frontend,publicDir:false,base:'./',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},oxc:{jsx:{runtime:'automatic',importSource:'react',development:false,refresh:false}},plugins:[plugin],build:{outDir:output,emptyOutDir:true,minify:true,cssCodeSplit:false,assetsInlineLimit:0,rolldownOptions:{input:{index:join(directory,'index.ts')},preserveEntrySignatures:'strict',output:{entryFileNames:'index.js',chunkFileNames:'chunks/[name]-[hash].js',assetFileNames:'assets/[name]-[hash][extname]'}}}})
  const runtime=[]
  function walk(prefix=''){for(const entry of readdirSync(join(output,prefix),{withFileTypes:true})){const path=prefix+entry.name;if(entry.isDirectory())walk(path+'/');else runtime.push({path:'runtime/'+path,data:readFileSync(join(output,path))})}}walk()
  const styles=runtime.filter(file=>file.path.endsWith('.css')).map(file=>file.path)
  const result=createThemeBundle({directory:includeSource?directory:null,compiledManifest:manifest,runtime,styles,sdkVersion:1})
  verifyThemeBundle(result.buffer)
  return result
 }finally{rmSync(output,{recursive:true,force:true})}
}

import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {validateThemeRoot} from '../src/themes/theme-package-validator.mjs'
import {readBundledThemes} from '../themeBundleSources.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../src/themes')
const errors=validateThemeRoot(root)
try{readBundledThemes(resolve(root,'../..'))}catch(error){errors.push(String(error instanceof Error?error.message:error))}
if(errors.length){
  console.error('主题包校验失败：')
  for(const error of errors)console.error(' - '+error)
  process.exitCode=1
}else console.log('主题包校验通过：'+root)

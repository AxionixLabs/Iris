import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {validateThemePackage} from '../src/themes/theme-package-validator.mjs'
import {verifyThemeBundle,extractThemeBundle} from '../src/themes/themeBundle.mjs'
import {compileTheme} from './compile-theme.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
import {dirname,relative,isAbsolute} from 'node:path'

const root=fileURLToPath(new URL('../src/themes/',import.meta.url))
function arg(name){const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1]}
async function main(){
 const command=process.argv[2],id=process.argv[3]
 if(!['pack','verify','extract'].includes(command)){console.error('用法：theme:bundle pack <id> [--out file] | verify <file> | extract <file> <directory>');process.exitCode=2;return}
 if(command==='pack'){
  if(!id)throw Error('pack 需要主题 ID')
  const directory=resolve(arg('--source')||join(root,id)),out=resolve(arg('--out')||join(process.cwd(),`${id}.iristheme`))
  const inside=relative(directory,out);if(!inside.startsWith('..')&&!isAbsolute(inside))throw Error('输出文件不能位于主题源码目录内')
  if(!id||!existsSync(directory))throw Error('主题目录不存在：'+directory)
  const errors=validateThemePackage(directory,id);if(errors.length)throw Error(errors.join('\n'))
  const result=await compileTheme(directory)
  mkdirSync(dirname(out),{recursive:true});writeFileSync(out,result.buffer)
  console.log(JSON.stringify({file:out,id,kind:result.manifest.bundleKind,version:result.manifest.theme.version,size:result.buffer.length,files:result.manifest.files.length},null,2));return
 }
 if(!process.argv[3])throw Error(command+' 需要主题包路径')
 const file=resolve(process.argv[3]);if(!existsSync(file))throw Error('主题包不存在：'+file);const bundle=readFileSync(file),result=verifyThemeBundle(bundle)
 if(command==='verify'){console.log(JSON.stringify({file,id:result.manifest.theme.id,version:result.manifest.theme.version,size:bundle.length,files:result.manifest.files.length,contentSha256:result.manifest.contentSha256},null,2));return}
 if(!process.argv[4])throw Error('extract 需要目标目录')
 const directory=resolve(process.argv[4]);if(existsSync(directory)&&readdirSync(directory).length)throw Error('解压目标目录不为空：'+directory);extractThemeBundle(bundle,directory);console.log(JSON.stringify({file,directory,id:result.manifest.theme.id,files:result.manifest.files.length},null,2))
}
try{await main()}catch(error){console.error(error.message);process.exitCode=1}

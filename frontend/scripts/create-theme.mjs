import {readFileSync,readdirSync,existsSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {sourceFiles} from '../src/themes/theme-source.mjs'
import {validateThemePackage} from '../src/themes/theme-package-validator.mjs'

export function extractGuide(text){
  const files={}
  for(const match of text.matchAll(/<!-- theme-file: ([a-zA-Z\d/._-]+) -->\r?\n```[^\n]*\n([\s\S]*?)\r?\n```/g)){
    const file=match[1]
    if(Object.hasOwn(files,file))throw new Error('模板文件重复：'+file)
    if(![...sourceFiles(),'index.ts','assets/logo.svg'].includes(file))throw new Error('不允许的模板文件：'+file)
    files[file]=match[2]+'\n'
  }
  for(const file of [...sourceFiles(),'index.ts','assets/logo.svg'])if(!files[file])throw new Error('模板缺少文件：'+file)
  return files
}
function readStarter(root,prefix=''){
  return Object.fromEntries(readdirSync(join(root,prefix),{withFileTypes:true}).flatMap(entry=>{
    const file=prefix+entry.name
    return entry.isDirectory()?Object.entries(readStarter(root,file+'/')):[[file,readFileSync(join(root,file),'utf8')]]
  }))
}
export function createTheme({id,name=id,out,guide}={}){
  if(!/^[a-z][a-z0-9-]{0,63}$/.test(id||'')||id==='none')throw new Error('id 应为小写字母开头的字母、数字或连字符，不能是 none')
  const target=resolve(out||fileURLToPath(new URL('../src/themes/'+id,import.meta.url)))
  if(existsSync(target))throw new Error('目标目录已存在，拒绝覆盖：'+target)
  if(target.split(/[\\/]/).at(-1)!==id)throw new Error('目标目录名必须等于主题 id')
  const files=guide?extractGuide(readFileSync(guide,'utf8')):readStarter(fileURLToPath(new URL('../../theme-kit/starter/',import.meta.url)))
  const manifest=JSON.parse(files['theme.json']);manifest.id=id;manifest.name=name;files['theme.json']=JSON.stringify(manifest,null,2)+'\n'
  try{
    for(const [file,text]of Object.entries(files)){const path=join(target,file);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
    const errors=validateThemePackage(target,id)
    if(errors.length)throw new Error(errors.join('\n'))
  }catch(error){rmSync(target,{recursive:true,force:true});throw error}
  return target
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2),get=flag=>{const at=args.indexOf(flag);return at<0?undefined:args[at+1]}
    console.log('已创建完整主题包：'+createTheme({id:args[0],name:get('--name'),out:get('--out'),guide:get('--from-guide')}))
  }catch(error){console.error(error.message);process.exitCode=1}
}

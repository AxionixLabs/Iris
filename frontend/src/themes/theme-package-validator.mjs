import {readFileSync,readdirSync,statSync} from 'node:fs'
import {join,sep} from 'node:path'
import {validateControls,validateControlReferences} from './control-token-validator.mjs'
import {validateParameterKeys,validateStyleTokens} from './style-token-validator.mjs'
import {authoring,readThemeSource,sourceFiles} from './theme-source.mjs'

const contractPath=new URL('./theme-package.contract.json',import.meta.url)
const contract=JSON.parse(readFileSync(contractPath,'utf8'))
const set=value=>new Set(value)

function checkExact(value,requiredFields,path,errors,optionalFields=[]){
  if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(`${path} 必须是对象`);return false}
  const required=set(requiredFields)
  const allowed=new Set([...requiredFields,...optionalFields])
  let valid=true
  for(const key of requiredFields)if(!Object.prototype.hasOwnProperty.call(value,key)){errors.push(`${path}.${key} 缺少必填字段`);valid=false}
  for(const key of Object.keys(value))if(!allowed.has(key)){errors.push(`${path}.${key} 是未定义字段`);valid=false}
  return valid
}
function checkString(value,path,errors,{pattern,minLength=1,maxLength=4096}={}){
  if(typeof value!=='string'){errors.push(`${path} 必须是字符串`);return}
  if(value.length<minLength||value.length>maxLength)errors.push(`${path} 长度必须在 ${minLength} 到 ${maxLength} 之间`)
  if(pattern&&!new RegExp(pattern).test(value))errors.push(`${path} 格式不符合 ${pattern}`)
}
function checkStringMap(value,fieldNames,path,errors){
  if(!checkExact(value,fieldNames,path,errors))return
  for(const key of fieldNames)checkString(value[key],`${path}.${key}`,errors)
}
function walk(directory){
  const entries=[]
  for(const entry of readdirSync(directory,{withFileTypes:true})){
    const path=join(directory,entry.name)
    if(entry.isDirectory())for(const child of walk(path))entries.push(join(entry.name,child))
    else entries.push(entry.name)
  }
  return entries
}
function validateFiles(directory,id,errors){
  const allowedRoot=new Set([...contract.packageFiles.required,...contract.packageFiles.optional,...sourceFiles()])
  const allowedAssets=new RegExp(contract.packageFiles.directories.assets.filePattern)
  const allowedDirectories=new Set(['assets'])
  for(const file of allowedRoot){const parts=file.split('/');for(let i=1;i<parts.length;i++)allowedDirectories.add(parts.slice(0,i).join('/'))}
  function directories(root,prefix=''){
    for(const entry of readdirSync(root,{withFileTypes:true}))if(entry.isDirectory()){
      const path=prefix+entry.name
      if(!allowedDirectories.has(path))errors.push(`${id}/${path} 是未声明的子目录`)
      directories(join(root,entry.name),path+'/')
    }
  }
  directories(directory)
  for(const file of walk(directory)){
    const normalized=file.split(sep).join('/')
    if(normalized.startsWith('assets/')){
      const name=normalized.slice('assets/'.length)
      if(name.includes('/')||!allowedAssets.test(name))errors.push(`${id}/${normalized} 不是允许的资源文件名`)
      continue
    }
    if(!allowedRoot.has(normalized))errors.push(`${id}/${normalized} ${normalized.includes('/')?'位于未声明的子目录':'不是主题包允许的文件名'}`)
  }
  for(const required of contract.packageFiles.required){
    try{statSync(join(directory,required))}catch{errors.push(`${id}/${required} 缺少必填文件`)}
  }
}
function validateCode(directory,id,errors){
  for(const file of walk(directory).filter(name=>/\.(?:ts|tsx)$/.test(name))){
    const path=join(directory,file)
    const source=readFileSync(path,'utf8')
    if(file==='index.ts'&&!/export\s+default\b/.test(source))errors.push(`${id}/index.ts 必须导出默认 ThemePackageDefinition`)
    if(file==='index.ts'&&!/from\s+['"]\.\/theme\.json\?theme-config['"]/.test(source))errors.push(`${id}/index.ts 必须导入包内 ./theme.json?theme-config`)
    if(file==='index.ts'&&!source.includes("'"+contract.runtime.styleImport+"'")&&!source.includes('"'+contract.runtime.styleImport+'"'))errors.push(`${id}/index.ts 必须导入包内 ${contract.runtime.styleImport}`)
    for(const match of source.matchAll(/from\s+['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]/g)){
      const target=match[1]||match[2]||match[3]
      if(target.startsWith('../')&&!['../types','../types.ts'].includes(target))errors.push(`${id}/${file} 不允许引用主题包外部路径 ${target}`)
    }
  }
}
function validateManifest(directory,id,errors,provided){
  let manifest
  try{manifest=provided??readThemeSource(directory)}catch(error){errors.push(`${id}/${error.message}`);return}
  const schema=contract.manifest
  if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)){errors.push(`${id}/theme.json 必须是对象`);return}
  validateParameterKeys(manifest,`${id}/theme.json`,errors)
  checkExact(manifest,schema.required,`${id}/theme.json`,errors,schema.optional)
  validateControls(manifest.controls,schema.controls,`${id}/theme.json.controls`,errors)
  validateControlReferences(manifest,`${id}/theme.json`,errors)
  validateStyleTokens(manifest.styles,schema.styles,`${id}/theme.json.styles`,errors)
  if(checkExact(manifest.fonts,schema.fonts,`${id}/fonts.json`,errors)){
    checkString(manifest.fonts.family,`${id}/fonts.json.family`,errors,{pattern:schema.fontFamilyPattern,maxLength:64})
    checkString(manifest.fonts.source,`${id}/fonts.json.source`,errors,{pattern:'^(?:'+schema.fontSourcePattern+')?$',maxLength:180,minLength:0})
    checkString(manifest.fonts.weight,`${id}/fonts.json.weight`,errors,{pattern:schema.fontWeightPattern,maxLength:16})
    if(!schema.fontStyles.includes(manifest.fonts.style))errors.push(`${id}/fonts.json.style 只能是 ${schema.fontStyles.join(' / ')}`)
    if(manifest.fonts.family==='system'&&manifest.fonts.source!=='')errors.push(`${id}/fonts.json.source 使用 system 字体时必须为空`)
    if(manifest.fonts.family!=='system'&&!manifest.fonts.source)errors.push(`${id}/fonts.json.source 自定义字体时必须指向 assets/ 字体文件`)
    if(typeof manifest.fonts.source==='string'&&new RegExp(schema.fontSourcePattern).test(manifest.fonts.source)){
      const asset=manifest.fonts.source.slice('./assets/'.length)
      if(directory)try{if(!statSync(join(directory,'assets',asset)).isFile())errors.push(`${id}/fonts.json.source 必须指向字体文件：assets/${asset}`)}catch{errors.push(`${id}/fonts.json.source 指向的字体文件不存在：assets/${asset}`)}
    }
    if(typeof manifest.fonts.weight==='string'&&new RegExp(schema.fontWeightPattern).test(manifest.fonts.weight)){
      const weights=manifest.fonts.weight.split(' ').map(Number)
      if(weights.some(weight=>weight<100||weight>900)||(weights.length===2&&weights[0]>weights[1]))errors.push(`${id}/fonts.json.weight 必须在 100 到 900 范围内且顺序正确`)
    }
  }
  for(const field of ['interaction','regions','tones'])checkExact(manifest[field],['dark','light'],`${id}/theme.json.${field}`,errors)
  if(manifest.schemaVersion!==contract.schemaVersion)errors.push(`${id}/theme.json.schemaVersion 必须是 ${contract.schemaVersion}`)
  checkString(manifest.id,`${id}/theme.json.id`,errors,{pattern:contract.idPattern,maxLength:64})
  if(manifest.id!==id)errors.push(`${id}/theme.json.id 必须与目录名一致`)
  checkString(manifest.name,`${id}/theme.json.name`,errors,{maxLength:40})
  checkString(manifest.description,`${id}/theme.json.description`,errors,{maxLength:240})
  checkString(manifest.version,`${id}/theme.json.version`,errors,{pattern:contract.versionPattern,maxLength:80})
  if(manifest.format!==contract.format)errors.push(`${id}/theme.json.format 必须是 ${contract.format}`)
  for(const tone of ['dark','light']){
    checkStringMap(manifest.interaction?.[tone],schema.interaction,`${id}/theme.json.interaction.${tone}`,errors)
    checkStringMap(manifest.regions?.[tone],schema.regions,`${id}/theme.json.regions.${tone}`,errors)
    checkStringMap(manifest.tones?.[tone],schema.tones,`${id}/theme.json.tones.${tone}`,errors)
  }
  checkStringMap(manifest.typography,schema.typography,`${id}/theme.json.typography`,errors)
  checkStringMap(manifest.icons,schema.icons,`${id}/theme.json.icons`,errors)
  if(!checkExact(manifest.window,schema.window,`${id}/theme.json.window`,errors)){}
  if(!schema.windowMaterials.includes(manifest.window?.material))errors.push(`${id}/theme.json.window.material 只能是 ${schema.windowMaterials.join(' / ')}`)
  if(!manifest.window?.background||!checkExact(manifest.window.background,['dark','light'],`${id}/theme.json.window.background`,errors)){}
  for(const tone of ['dark','light'])checkString(manifest.window?.background?.[tone],`${id}/theme.json.window.background.${tone}`,errors,{pattern:schema.colorPattern,maxLength:7})
  checkExact(manifest.window?.acrylicTint,['dark','light'],`${id}/theme.json.window.acrylicTint`,errors)
  checkExact(manifest.window?.darkMode,['dark','light'],`${id}/theme.json.window.darkMode`,errors)
  for(const tone of ['dark','light']){
    checkString(manifest.window?.acrylicTint?.[tone],`${id}/theme.json.window.acrylicTint.${tone}`,errors,{pattern:'^#[0-9a-fA-F]{8}$',maxLength:9})
    if(typeof manifest.window?.darkMode?.[tone]!=='boolean')errors.push(`${id}/theme.json.window.darkMode.${tone} 必须是布尔值`)
  }
  if(!checkExact(manifest.assets,schema.assets,`${id}/theme.json.assets`,errors)){}
  checkString(manifest.assets?.logo,`${id}/theme.json.assets.logo`,errors,{pattern:schema.assetPathPattern,maxLength:180})
  if(typeof manifest.assets?.logo==='string'){
    const asset=manifest.assets.logo.slice('./assets/'.length)
    if(directory)try{statSync(join(directory,'assets',asset))}catch{errors.push(`${id}/theme.json.assets.logo 指向的资源不存在：assets/${asset}`)}
  }
  if(manifest.scenePalettes!==undefined){
    if(!checkExact(manifest.scenePalettes,['dark','light'],`${id}/theme.json.scenePalettes`,errors))return
    for(const tone of ['dark','light']){
      const palette=manifest.scenePalettes[tone]
      if(!palette||typeof palette!=='object'||Array.isArray(palette))errors.push(`${id}/theme.json.scenePalettes.${tone} 必须是字符串映射`)
      else for(const [key,value] of Object.entries(palette))checkString(value,`${id}/theme.json.scenePalettes.${tone}.${key}`,errors)
    }
  }
}

export function validateThemePackage(directory,id=directory.split(/[\\/]/).pop()){
  const errors=[]
  if(!new RegExp(contract.idPattern).test(id)||id==='none')errors.push(`${id} 不是合法主题包目录名`)
  validateFiles(directory,id,errors)
  validateManifest(directory,id,errors)
  validateCode(directory,id,errors)
  return authorErrors(errors)
}
function authorErrors(errors){
  const mappings=authoring.fields.map(f=>['theme.json.'+f.target.join('.'),f.file+'.'+f.path.join('.')]).sort((a,b)=>b[0].length-a[0].length)
  return errors.map(error=>{
    for(const [target,source]of mappings)if(error.includes(target))return error.replace(target,source)
    for(const field of ['family','source','weight','style'])if(error.includes('theme.json.fonts.'+field))return error.replace('theme.json.fonts.'+field,'fonts.json.'+field)
    return error
  })
}
export function validateCompiledTheme(manifest){const errors=[];validateManifest(null,manifest?.id,errors,manifest);return authorErrors(errors)}
export function validateThemeRoot(root){
  const result=[]
  let classicValid=false
  for(const entry of readdirSync(root,{withFileTypes:true})){
    if(!entry.isDirectory())continue
    const directory=join(root,entry.name)
    try{statSync(join(directory,'theme.json'))}catch{result.push(`${entry.name}/theme.json 缺少必填文件`);continue}
    const packageErrors=validateThemePackage(directory,entry.name)
    if(entry.name==='classic'&&packageErrors.length===0)classicValid=true
    result.push(...packageErrors)
  }
  if(!classicValid)result.push('缺少可用的 classic 主题包')
  return result
}
export {contract}

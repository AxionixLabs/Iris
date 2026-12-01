import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseThemeJson} from './themeJson.ts'
import {validateControls} from './control-token-validator.mjs'

// Author files are a fixed public interface. Renderer paths stay private here.
export const authoring=JSON.parse(readFileSync(new URL('./theme-authoring.contract.json',import.meta.url),'utf8'))
const controlSchema=JSON.parse(readFileSync(new URL('./theme-package.contract.json',import.meta.url),'utf8')).manifest.controls
// Each source recipe has one destination, including optional states/properties.
// The template describes defaults; the control contract defines allowed fields.
export const controlSources=authoring.files.filter(file=>file.recipe).map(file=>({file:file.file,...file.recipe})).sort((a,b)=>Number(!!a.variant)-Number(!!b.variant))
export function controlSourcePath(path){
  for(const source of [...controlSources].sort((a,b)=>Number(!!b.variant)-Number(!!a.variant)))for(const tone of ['dark','light']){
    const prefix=['controls',tone,source.category,...(source.variant?['variants',source.variant]:[])].join('.')
    if(path===prefix||path.startsWith(prefix+'.'))return source.file+'.'+tone+path.slice(prefix.length)
  }
  return path
}
export const readPath=(object,path)=>path.reduce((value,key)=>value?.[key],object)
export function setPath(object,path,value){
  let target=object
  for(const key of path.slice(0,-1))target=target[key]??=(Object.create(null))
  target[path.at(-1)]=value
}
export const sourceFiles=()=>['theme.json',...authoring.files.map(file=>file.file)]
export function readThemeFiles(directory){
  return Object.fromEntries(sourceFiles().map(file=>{
    try{return[file,parseThemeJson(readFileSync(join(directory,file),'utf8'),file)]}
    catch(error){throw new Error(`${file} 不是有效 JSON 或文件缺失：${error.message}`)}
  }))
}
function exact(value,template,path,errors){
  if(template===null){if(value===undefined)errors.push(path+' 缺少必填字段');return}
  if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(path+' 必须是对象');return}
  for(const key of Object.keys(template))exact(value[key],template[key],path+'.'+key,errors)
  for(const key of Object.keys(value))if(!Object.hasOwn(template,key))errors.push(path+'.'+key+' 是未定义字段')
}
export function composeThemeFiles(files){
  const errors=[]
  const metadata=files['theme.json']
  exact(metadata,Object.fromEntries(authoring.metadata.map(key=>[key,null])),'theme.json',errors)
  for(const file of authoring.files)if(!file.recipe)exact(files[file.file],file.tree,file.file,errors)
  for(const file of Object.keys(files))if(!sourceFiles().includes(file))errors.push(file+' 不是声明的配置文件')
  if(errors.length)throw new Error(errors.join('\n'))
  const manifest=structuredClone(metadata)
  for(const field of authoring.fields)if(field.target[0]!=='controls')setPath(manifest,field.target,readPath(files[field.file],field.path))
  manifest.fonts={...files['fonts.json']}
  manifest.controls={dark:{},light:{}}
  for(const source of controlSources){
    exact(files[source.file],{dark:null,light:null},source.file,errors)
    for(const tone of ['dark','light']){
      const value=files[source.file]?.[tone]
      if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(`${source.file}.${tone} 必须是对象`);continue}
      if(source.variant)setPath(manifest.controls,[tone,source.category,'variants',source.variant],structuredClone(value))
      else {
        if(source.category==='button'&&value&&Object.hasOwn(value,'variants'))errors.push(`${source.file}.${tone}.variants 是未定义字段，请在各用途文件配置`)
        manifest.controls[tone][source.category]=structuredClone(value)
      }
    }
  }
  const controlErrors=[]
  validateControls(manifest.controls,controlSchema,'controls',controlErrors)
  errors.push(...controlErrors.map(controlSourcePath))
  if(errors.length)throw new Error(errors.join('\n'))
  const scene=files['scene.json']
  if(typeof scene.enabled!=='boolean')throw new Error('scene.json.enabled 必须是布尔值')
  for(const tone of ['dark','light']){
    const palette=scene[tone]
    if(!palette||typeof palette!=='object'||Array.isArray(palette))throw Error(`scene.json.${tone} 必须是字符串映射`)
    for(const [key,value]of Object.entries(palette))if(!/^[A-Za-z][A-Za-z-]*$/.test(key)||typeof value!=='string'||!value.trim()||/[;{}]|@import|!important/i.test(value))throw Error(`scene.json.${tone}.${key} 必须使用语义名称和非空 CSS 值`)
  }
  if(scene.enabled)manifest.scenePalettes={dark:scene.dark,light:scene.light}
  return manifest
}
export function readThemeSource(directory){return composeThemeFiles(readThemeFiles(directory))}
export function themeFilesFromManifest(manifest){
  const files={'theme.json':Object.fromEntries(authoring.metadata.map(key=>[key,manifest[key]]))}
  for(const file of authoring.files)files[file.file]={}
  for(const field of authoring.fields)if(field.target[0]!=='controls')setPath(files[field.file],field.path,readPath(manifest,field.target))
  files['fonts.json']=structuredClone(manifest.fonts)
  for(const source of controlSources)for(const tone of ['dark','light']){
    const recipe=manifest.controls[tone][source.category]
    const value=source.variant?recipe.variants[source.variant]:source.category==='button'?Object.fromEntries(Object.entries(recipe).filter(([key])=>key!=='variants')):recipe
    files[source.file][tone]=structuredClone(value)
  }
  files['scene.json']={enabled:!!manifest.scenePalettes,dark:manifest.scenePalettes?.dark??{},light:manifest.scenePalettes?.light??{}}
  return files
}
export function writeThemeSource(directory,manifest){
  for(const [file,value]of Object.entries(themeFilesFromManifest(manifest))){
    mkdirSync(dirname(join(directory,file)),{recursive:true})
    writeFileSync(join(directory,file),JSON.stringify(value,null,2)+'\n')
  }
}
export const themesDirectory=fileURLToPath(new URL('./',import.meta.url))

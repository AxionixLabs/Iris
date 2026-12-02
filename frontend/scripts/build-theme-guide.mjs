import {readFileSync,readdirSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {authoring,readPath,readThemeFiles} from '../src/themes/theme-source.mjs'

const kit=fileURLToPath(new URL('../../theme-kit/',import.meta.url))
const starter=join(kit,'starter')
const files=readThemeFiles(starter)
const cell=value=>String(value).replaceAll('|','\\|').replaceAll('\n',' ')
const icons=readFileSync(new URL('../src/themes/icons.tsx',import.meta.url),'utf8')
  .split('export const themeIconRegistry = {')[1].split('} as const')[0]
const iconNames=[...icons.matchAll(/'([^']+)':/g)].map(match=>'`'+match[1]+'`')

function fieldsForFile(file){return authoring.fields.filter(field=>field.file===file)}
function renderDescriptor(descriptor){
 let text='#### '+descriptor.file+'\n\n'+descriptor.label+'\n\n'
 text+='| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |\n| --- | --- | --- | --- |\n'
 for(const field of fieldsForFile(descriptor.file)){
  const value=JSON.stringify(readPath(files[field.file],field.path)) ?? '省略（继承）'
  text+='| '+[field.path.join('.'),field.label,value,field.description+' / '+field.preview].map(cell).join(' | ')+' |\n'
 }
 if(descriptor.file==='scene.json'){
  text+='| enabled | 是否提供本包场景色板 | false | 布尔值；不会自动创建场景 |\n'
  text+='| dark / light | 场景私有语义色板 | {} | 配合本包绘制代码使用，不是普通页面参数 |\n'
 }
 return text+'\n'
}
function renderPage(page,title){
 let text='## '+title+'\n\n'
 for(const descriptor of authoring.files.filter(file=>file.page===page)) text+=renderDescriptor(descriptor)
 return text
}
function descriptorFileName(file){
 return 'fields-'+file.replace(/\.json$/,'').replaceAll('/','-')+'.md'
}
function renderFullIndex(){
 let text='## 文件与参数完整索引\n\n'
 text+='公开视觉字段 '+authoring.fields.length+' 项。按页面和文件组织；配置值为独立模板的默认值。\n\n'
 text+='内置图标名称：'+iconNames.join('、')+'。在 icons.json 中按功能角色选用；自定义图标需本包入口注册。\n\n'
 for(const [page,title] of Object.entries(authoring.pages)) text+=renderPage(page,title).replace(/^## /,'### ')
 return text
}
function renderTemplates(){
 let text='## 完整独立模板文件\n\n以下块可直接由提取命令生成全部文件。无外部参考包依赖。\n\n'
 function walk(prefix=''){
  return readdirSync(join(starter,prefix),{withFileTypes:true})
   .flatMap(entry=>entry.isDirectory()?walk(prefix+entry.name+'/'):[prefix+entry.name])
 }
 for(const file of walk()){
  const language=file.endsWith('.json')?'json':file.endsWith('.ts')?'typescript':'xml'
  text+='<!-- theme-file: '+file+' -->\n```'+language+'\n'+readFileSync(join(starter,file),'utf8').trimEnd()+'\n```\n\n'
 }
 return text
}
function writeReferences(){
 const reference=join(kit,'reference')
 mkdirSync(reference,{recursive:true})
 for(const entry of readdirSync(reference)){
  if(/^fields-.+\.md$/i.test(entry)||entry==='index.md')rmSync(join(reference,entry),{force:true})
 }
 let index='# DeskFlow 主题参数参考\n\n按当前页面读取对应文件，避免一次加载全部参数。默认值来自 `theme-kit/starter/`。\n\n'
 for(const [page,title] of Object.entries(authoring.pages)){
  const pageFile='fields-'+page+'.md'
  const descriptors=authoring.files.filter(file=>file.page===page)
  let pageText='# '+title+' 参数参考\n\n按配置文件读取当前功能区的字段。\n\n'
  for(const descriptor of descriptors){
   const detailFile=descriptorFileName(descriptor.file)
   const count=fieldsForFile(descriptor.file).length
   pageText+='- ['+descriptor.file+']('+detailFile+')：'+count+' 项公开字段\n'
   writeFileSync(join(reference,detailFile),'# '+title+' · '+descriptor.file+'\n\n'+renderDescriptor(descriptor).replace(/^#### /,'## '))
  }
  writeFileSync(join(reference,pageFile),pageText)
  const count=authoring.fields.filter(field=>field.page===page).length
  index+='- ['+title+']('+pageFile+')：'+count+' 项公开字段\n'
 }
 index+='\n内置图标名称：'+iconNames.join('、')+'。在 `icons.json` 中按功能角色选用。\n'
 writeFileSync(join(reference,'index.md'),index)
}

const guide=readFileSync(join(kit,'guide.md'),'utf8').trimEnd()
if(Buffer.byteLength(guide,'utf8')>20*1024)
 throw new Error('theme-kit/guide.md 超过 20 KiB，请将详细参数移入 reference/ 或 standalone-guide.md')
writeReferences()
writeFileSync(join(kit,'standalone-guide.md'),guide+'\n\n'+renderFullIndex()+'\n'+renderTemplates())
console.log('已生成精简指南、按页面和配置文件拆分的参数参考及完整单文件指南：theme-kit/guide.md、theme-kit/reference/、theme-kit/standalone-guide.md')

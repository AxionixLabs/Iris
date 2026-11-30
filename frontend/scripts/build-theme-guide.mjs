import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {authoring,readPath,readThemeFiles} from '../src/themes/theme-source.mjs'
const kit=fileURLToPath(new URL('../../theme-kit/',import.meta.url)),starter=join(kit,'starter'),files=readThemeFiles(starter)
const cell=value=>String(value).replaceAll('|','\\|').replaceAll('\n',' ')
let text=readFileSync(join(kit,'README.md'),'utf8')+'\n\n## 文件与参数完整索引\n\n'
text+='公开视觉字段 '+authoring.fields.length+' 项。按页面和文件组织；配置值为独立模板的默认值。\n\n'
const icons=readFileSync(new URL('../src/themes/icons.tsx',import.meta.url),'utf8').split('export const themeIconRegistry = {')[1].split('} as const')[0]
text+='内置图标名称：'+[...icons.matchAll(/'([^']+)':/g)].map(match=>'`'+match[1]+'`').join('、')+'。在 icons.json 中按功能角色选用；自定义图标需本包入口注册。\n\n'
for(const [page,title]of Object.entries(authoring.pages)){
 text+='### '+title+'\n\n'
 for(const descriptor of authoring.files.filter(f=>f.page===page)){
  text+='#### '+descriptor.file+'\n\n'+descriptor.label+'\n\n'
  text+='| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |\n| --- | --- | --- | --- |\n'
  for(const field of authoring.fields.filter(f=>f.file===descriptor.file))text+='| '+[field.path.join('.'),field.label,JSON.stringify(readPath(files[field.file],field.path))??'省略（继承）',field.description+' / '+field.preview].map(cell).join(' | ')+' |\n'
  if(descriptor.file==='scene.json')text+='| enabled | 是否提供本包场景色板 | false | 布尔值；不会自动创建场景 |\n| dark / light | 场景私有语义色板 | {} | 配合本包绘制代码使用，不是普通页面参数 |\n'
  text+='\n'
 }
}
text+='## 完整独立模板文件\n\n以下块可直接由上面的提取命令生成全部文件。无外部参考包依赖。\n\n'
function walk(prefix=''){return readdirSync(join(starter,prefix),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(prefix+e.name+'/'):[prefix+e.name])}
for(const file of walk())text+='<!-- theme-file: '+file+' -->\n```'+(file.endsWith('.json')?'json':file.endsWith('.ts')?'typescript':'xml')+'\n'+readFileSync(join(starter,file),'utf8').trimEnd()+'\n```\n\n'
writeFileSync(join(kit,'guide.md'),text.trimEnd()+'\n')
console.log('已生成独立说明、参数索引和完整模板：theme-kit/guide.md')

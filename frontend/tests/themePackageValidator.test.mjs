import test from 'node:test'
import assert from 'node:assert/strict'
import {cp,mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {validateThemePackage,validateThemeRoot} from '../src/themes/theme-package-validator.mjs'
import {authoring,readThemeSource} from '../src/themes/theme-source.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
const sourceRoot=fileURLToPath(new URL('../src/themes/classic/',import.meta.url))
async function fixture(run){
 const root=await mkdtemp(join(process.env.TEMP||'.','deskflow-theme-validator-')),directory=join(root,'fixture')
 try{await cp(sourceRoot,directory,{recursive:true});await edit(directory,'theme.json',m=>{m.id='fixture'});await run(directory)}finally{await rm(root,{recursive:true,force:true})}
}
async function edit(directory,file,run){const path=join(directory,file),value=JSON.parse(await readFile(path,'utf8'));run(value);await writeFile(path,JSON.stringify(value))}
function editSync(directory,file,run){const path=join(directory,file),value=JSON.parse(readFileSync(path,'utf8'));run(value);writeFileSync(path,JSON.stringify(value))}
const errors=directory=>validateThemePackage(directory,'fixture').join('\n')
test('built-in split packages satisfy the fixed source and compiled contracts',()=>assert.deepEqual(validateThemeRoot(dirname(sourceRoot)),[]))
test('unknown files, directories and source metadata are rejected',()=>fixture(async d=>{
 await writeFile(join(d,'unexpected.ts'),'export default {}');await mkdir(join(d,'components'));await writeFile(join(d,'components/scene.tsx'),'export default null');await edit(d,'theme.json',m=>{m.unpublishedField=true})
 for(const expected of ['unexpected.ts 不是主题包允许的文件名','components/scene.tsx 位于未声明的子目录','unpublishedField 是未定义字段'])assert(errors(d).includes(expected),errors(d))
}))
test('invalid JSON, scalar metadata, old schema and missing files fail clearly',()=>fixture(async d=>{
 const path=join(d,'theme.json'),original=await readFile(path,'utf8')
 await writeFile(path,'{"id":');assert.match(errors(d),/theme.json 不是有效 JSON/)
 for(const value of [null,[],42]){await writeFile(path,JSON.stringify(value));assert.match(errors(d),/theme.json 必须是对象/)}
 await writeFile(path,original);await edit(d,'theme.json',m=>{m.schemaVersion=4});assert.match(errors(d),/schemaVersion 必须是 5/)
 await rm(join(d,'colors.json'));assert.match(errors(d),/colors.json 不是有效 JSON 或文件缺失/)
}))
test('source structure, parameter names and compiled nested types are checked',()=>fixture(async d=>{
 await edit(d,'colors.json',m=>{m.dark.text={broken:true}});assert.match(errors(d),/colors.json.dark.text 必须是字符串/)
 await cp(join(sourceRoot,'colors.json'),join(d,'colors.json'));await edit(d,'colors.json',m=>{m.unknown={}});assert.match(errors(d),/unknown 是未定义字段/)
 await cp(join(sourceRoot,'colors.json'),join(d,'colors.json'));await edit(d,'controls/confirm.json',m=>{m.dark.states.hover.wrong='#fff'});assert.match(errors(d),/wrong 是未定义字段/)
}))
test('style values, undefined references and missing author fields are rejected',()=>fixture(async d=>{
 const field=authoring.fields.find(f=>f.target.join('.')==='styles.transitions.reveal.base.animation')
 await edit(d,field.file,m=>{m.reveal.base.animation='var(--not-declared)'});assert.match(errors(d),/未声明变量 --not-declared/)
 await edit(d,field.file,m=>{delete m.reveal.base.animation});assert.match(errors(d),/animation 缺少必填字段/)
}))
test('native tint, boolean mode and missing assets fail validation',()=>fixture(async d=>{
 await edit(d,'window.json',m=>{m.darkMode.light='false';m.acrylicTint.dark='#fff'});await edit(d,'theme.json',m=>{m.assets.logo='./assets/missing.svg'})
 for(const pattern of [/darkMode.light 必须是布尔值/,/acrylicTint.dark/,/指向的资源不存在/])assert.match(errors(d),pattern)
}))
test('package entry and lazy imports must remain inside the package',()=>fixture(async d=>{
 await writeFile(join(d,'index.ts'),"import manifest from './theme.json?theme-config'; export default {loadScene:()=>import('../../App')}")
 assert.match(errors(d),/必须导入包内/);assert.match(errors(d),/不允许引用主题包外部路径/)
 await rm(join(d,'index.ts'));assert.match(errors(d),/index.ts 缺少必填文件/)
}))
test('an unenabled scene does not leak renderer palettes into a theme',()=>{assert.equal(readThemeSource(sourceRoot).scenePalettes,undefined)})
test('theme fonts require a declared family and an existing safe package font asset',()=>fixture(async d=>{
 const errors=change=>{change();return validateThemePackage(d,'fixture').join('\n')}
 assert.match(errors(()=>editSync(d,'fonts.json',f=>{f.family='Demo Font';f.source='./assets/missing.woff2'})),/fonts.json.source 指向的字体文件不存在/)
 assert.match(errors(()=>editSync(d,'fonts.json',f=>{f.family='Demo Font;body';f.source='./assets/logo.ico'})),/fonts.json.family 格式不符合/)
 assert.match(errors(()=>editSync(d,'fonts.json',f=>{f.family='system';f.source='./assets/logo.ico'})),/使用 system 字体时必须为空/)
}))

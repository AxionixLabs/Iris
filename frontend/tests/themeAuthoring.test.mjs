import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,mkdtempSync,rmSync,writeFileSync,mkdirSync,cpSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {authoring,controlSources,readThemeSource,readThemeFiles,composeThemeFiles,themeFilesFromManifest,sourceFiles} from '../src/themes/theme-source.mjs'
import {parseThemeJson} from '../src/themes/themeJson.ts'
import {validateParameterKeys} from '../src/themes/style-token-validator.mjs'
import {validateThemePackage,validateCompiledTheme,contract} from '../src/themes/theme-package-validator.mjs'
import {resolveControlVariables} from '../src/themes/controlTokens.ts'
import {resolveThemeVariables,themeFontFamilyName} from '../src/themes/themeVariables.ts'
import {createTheme,extractGuide} from '../scripts/create-theme.mjs'
import {themeZip} from '../src/dev/themeZip.ts'
const repo=fileURLToPath(new URL('../../',import.meta.url)),starter=join(repo,'theme-kit/starter')
const walk=(root,prefix='')=>readdirSync(join(root,prefix),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(root,prefix+e.name+'/'):[prefix+e.name])
test('split source roundtrips completely, keeps metadata small and all author files bounded',()=>{
 for(const directory of [starter,...['classic','coast'].map(id=>join(repo,'frontend/src/themes',id))]){
  const manifest=readThemeSource(directory),files=readThemeFiles(directory)
  assert.deepEqual(JSON.parse(JSON.stringify(composeThemeFiles(themeFilesFromManifest(manifest)))),JSON.parse(JSON.stringify(manifest)))
  assert(readFileSync(join(directory,'theme.json'),'utf8').split('\n').length<30)
  for(const file of sourceFiles()){
   assert(readFileSync(join(directory,file),'utf8').split('\n').length<=400,file)
   const errors=[];validateParameterKeys(files[file],file,errors);assert.deepEqual(errors,[])
  }
  assert.deepEqual(validateThemePackage(directory),[])
 }
})
test('every public field has a page, readable location, value instructions and a supported sample',()=>{
 const supported=new Set(['color','border','shadow','radius','spacing','motion','icon','font']),targets=new Set(),sources=new Set()
 for(const f of authoring.fields){
  assert(authoring.pages[f.page]);assert(f.label.startsWith(authoring.pages[f.page]+' → '));assert(/[\u4e00-\u9fff]/.test(f.description));assert(supported.has(f.preview))
  assert(f.path.every(key=>key.length<=45&&!/\d|Child|Adjacent|Pseudo|Shared/.test(key)),f.path.join('.'))
  const target=f.target.join('.'),source=f.file+':'+f.path.join('.');assert(!targets.has(target),target);assert(!sources.has(source),source);targets.add(target);sources.add(source)
  if(f.target[0]==='styles')assert(f.selectors.length>0)
 }
 const waiting=authoring.fields.find(f=>f.target.includes('submissionRecordCopyChildSubmissionWaitMessage'))
 assert.deepEqual(waiting.path,['waitingMessage','base','margin']);assert.equal(waiting.file,'pages/records/history.json')
})
test('standalone Markdown embeds every starter text file and creates a valid package without reading a reference',()=>{
 const compactGuide=readFileSync(join(repo,'theme-kit/guide.md'),'utf8')
 assert(compactGuide.length<20*1024,'guide.md must remain a compact model-facing guide')
 assert.match(compactGuide,/reference\/index\.md/)
 const guide=readFileSync(join(repo,'theme-kit/standalone-guide.md'),'utf8'),files=extractGuide(guide)
 assert.deepEqual(Object.keys(files).sort(),walk(starter).sort())
 for(const [file,text]of Object.entries(files))assert.equal(text.replaceAll('\r\n','\n'),readFileSync(join(starter,file),'utf8').replaceAll('\r\n','\n'),file)
 const root=mkdtempSync(join(tmpdir(),'deskflow-guide-'))
 try{
  const onlyGuide=join(root,'only.md');writeFileSync(onlyGuide,guide)
  const directory=createTheme({id:'guide-only',name:'仅文档主题',out:join(root,'guide-only'),guide:onlyGuide})
  assert.deepEqual(validateThemePackage(directory),[]);assert.equal(readThemeSource(directory).name,'仅文档主题')
  assert.throws(()=>createTheme({id:'guide-only',out:directory,guide:onlyGuide}),/拒绝覆盖/)
 }finally{rmSync(root,{recursive:true,force:true})}
})
test('duplicate JSON keys, unknown source fields and invalid disabled-scene maps cannot be hidden',()=>{
 assert.throws(()=>parseThemeJson('{"dark":{"text":"red","te\\u0078t":"blue"}}','colors.json'),/重复 JSON 键/)
 assert.deepEqual(parseThemeJson('{"text":"{ : \\\"key\\\" }","items":[{"key":true}]}'),{text:'{ : "key" }',items:[{key:true}]})
 const files=readThemeFiles(starter);files['scene.json'].dark={color413:'#fff'};assert.throws(()=>composeThemeFiles(files),/语义名称/)
 delete files['scene.json'].dark.color413;files['extra.json']={};assert.throws(()=>composeThemeFiles(files),/不是声明的配置文件/)
 assert.throws(()=>extractGuide('<!-- theme-file: ../bad -->\n```json\n{}\n```'),/不允许的模板文件/)
})
test('theme ZIP preserves raw icon bytes and valid standard directory offsets',async()=>{
 const raw=Uint8Array.from([0,255,17,0,128]),text=new TextEncoder().encode('{"name":"主题"}')
 const bytes=new Uint8Array(await themeZip({'assets/logo.ico':raw,'theme.json':text}).arrayBuffer()),view=new DataView(bytes.buffer)
 let at=0
 for(const [name,expected]of [['assets/logo.ico',raw],['theme.json',text]]){
  assert.equal(view.getUint32(at,true),0x04034b50);const size=view.getUint32(at+18,true),length=view.getUint16(at+26,true)
  assert.equal(new TextDecoder().decode(bytes.slice(at+30,at+30+length)),name);assert.deepEqual(bytes.slice(at+30+length,at+30+length+size),expected);at+=30+length+size
 }
 assert.equal(view.getUint32(at,true),0x02014b50);assert.equal(view.getUint32(bytes.length-6,true),at)
})

test('all contract-supported control overrides survive source composition, inheritance and export',()=>{
 const files=readThemeFiles(starter),schema=contract.manifest.controls
 const visual={background:'#123456',text:'#eef0fa',icon:'#abcdef',border:'#789abc',shadow:'none',opacity:'0.8'}
 for(const source of controlSources)for(const tone of ['dark','light']){
  const value=files[source.file][tone]
  for(const state of schema.categories[source.category].states)value.states[state]={...visual}
  if(source.category==='dropdown')for(const state of schema.categories.listItem.states)value.option.states[state]={...visual}
 }
 const manifest=composeThemeFiles(files)
 assert.deepEqual(validateCompiledTheme(manifest),[])
 assert.equal(manifest.controls.dark.button.variants.delete.states.hover.icon,'#abcdef')
 assert.equal(resolveControlVariables(manifest.controls.dark)['--df-control-button-delete-hover-icon'],'#abcdef')
 const exported=themeFilesFromManifest(manifest)
 for(const source of controlSources)assert.deepEqual(exported[source.file],files[source.file])
 delete files['controls/delete.json'].dark.states.hover
 files['controls/button.json'].dark.states.hover.icon='#654321'
 const inherited=composeThemeFiles(files)
 assert.equal(resolveControlVariables(inherited.controls.dark)['--df-control-button-delete-hover-icon'],'#654321')
 // Optional paths are also discoverable/editable when absent from the starter.
 for(const source of controlSources)for(const tone of ['dark','light'])for(const state of schema.categories[source.category].states)for(const key of schema.visual){
  assert(authoring.fields.some(f=>f.file===source.file&&f.path.join('.')===[tone,'states',state,key].join('.')&&f.optional),source.file+'.'+state+'.'+key)
 }
})

test('control source validation rejects typos, foreign states and fields in the wrong recipe file',()=>{
 for(const patch of [
  files=>{files['controls/delete.json'].dark.states.hover.icno='#fff'},
  files=>{files['controls/delete.json'].dark.states.hovre={icon:'#fff'}},
  files=>{files['controls/delete.json'].dark.extra={}},
  files=>{files['controls/button.json'].dark.variants={normal:{states:{}}}},
 ]){
  const files=readThemeFiles(starter);patch(files)
  assert.throws(()=>composeThemeFiles(files),/controls\/(?:delete|button).json.*是未定义字段/)
 }
 const files=readThemeFiles(starter);delete files['controls/field.json'].dark.base
 assert.throws(()=>composeThemeFiles(files),/controls\/field.json.dark.base 缺少必填字段/)
})

test('regional CSS property values reject wrong types, including aliases, and preserve valid spacing',()=>{
 const field=authoring.fields.find(f=>f.file==='pages/records/history.json'&&f.path.join('.')==='waitingMessage.base.margin')
 for(const value of ['red','calc(red + 1px)','calc(1px + 1s)','var(--df-color-page)','var(--df-style-application-root-base-color-page)']){
  const files=readThemeFiles(starter);files[field.file].waitingMessage.base.margin=value
  const errors=validateCompiledTheme(composeThemeFiles(files)).join('\n')
  assert.match(errors,/pages\/records\/history.json.waitingMessage.base.margin/)
  assert.match(errors,/CSS margin/)
 }
 for(const value of ['13px','0 auto','-2px 10%','calc(1rem + 2px) 10%','var(--df-style-application-root-base-button-padding-inline)']){
  const files=readThemeFiles(starter);files[field.file].waitingMessage.base.margin=value
  assert.deepEqual(validateCompiledTheme(composeThemeFiles(files)),[],value)
 }
})

test('theme font settings validate packaged files and produce one theme-scoped family',()=>{
 const files=readThemeFiles(starter),root=mkdtempSync(join(tmpdir(),'deskflow-theme-font-')),directory=join(root,'font-fixture')
 files['theme.json'].id='font-fixture'
 files['fonts.json']={family:'DeskFlow Display',source:'./assets/display.ttf',weight:'400',style:'normal'}
 try{
  cpSync(starter,directory,{recursive:true})
  mkdirSync(join(directory,'assets'),{recursive:true})
  writeFileSync(join(directory,'assets','display.ttf'),Buffer.from('font fixture'))
  for(const [file,value]of Object.entries(files)){
   const target=join(directory,file);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,JSON.stringify(value,null,2))
  }
  assert.deepEqual(validateThemePackage(directory,'font-fixture'),[])
  const manifest=readThemeSource(directory),variables=resolveThemeVariables(manifest,'dark')
  assert.equal(manifest.fonts.family,'DeskFlow Display')
  assert.equal(variables['--df-font-family-root'],`"${themeFontFamilyName('font-fixture','DeskFlow Display')}",system-ui,"Segoe UI","Microsoft YaHei",sans-serif`)
  const roundtrip=themeFilesFromManifest(manifest);assert.deepEqual(roundtrip['fonts.json'],files['fonts.json'])
  files['fonts.json'].family='system';files['fonts.json'].source=''
  files['fonts.json'].weight='400';files['fonts.json'].style='normal'
  assert.equal(composeThemeFiles(files).fonts.family,'system')
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('invalid font field types return author-facing validation errors without throwing',()=>{
 for(const [field,value]of [['family',null],['source',42],['weight',400],['weight','900 100'],['style',false]]){
  const manifest=readThemeSource(starter)
  manifest.fonts[field]=value
  assert.match(validateCompiledTheme(manifest).join('\n'),new RegExp('fonts.json.'+field))
 }
})

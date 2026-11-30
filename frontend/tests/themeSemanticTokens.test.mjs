import {readManifest} from './themeSourceFixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {contract} from '../src/themes/theme-package-validator.mjs'
import {validateParameterKeys,validateStyleTokens} from '../src/themes/style-token-validator.mjs'
import {renderThemeStyleCss,themeStyleVariable,themeStyleValue} from '../src/themes/themeStyleTokens.ts'

const root=new URL('../src/',import.meta.url)
const manifest=readManifest(new URL('themes/classic/theme.json',root))
const walk=path=>readdirSync(path,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(path,entry.name)):[join(path,entry.name)])

test('all package and contract parameter keys have semantic names without numeric suffixes',()=>{
 for(const id of ['classic','coast']){
  const value=readManifest(new URL('themes/'+id+'/theme.json',root)),errors=[]
  validateParameterKeys(value,id,errors)
  assert.deepEqual(errors,[])
  for(const key of ['palette','metrics','effects'])assert.equal(Object.hasOwn(value,key),false,key+' must not remain as an obsolete table')
 }
 const errors=[];validateParameterKeys(contract,'contract',errors);assert.deepEqual(errors,[])
 for(const file of walk(fileURLToPath(root)).filter(file=>file.endsWith('.css'))){
  assert.doesNotMatch(readFileSync(file,'utf8'),/--df-(?:palette|metric|effect)-/,file)
 }
 const names=contract.manifest.styles.bindings.map(binding=>themeStyleVariable(binding.path))
 assert.equal(new Set(names).size,names.length,'public style variable names must be unique')
})

test('style tokens reject numbered parameters, unknown references, missing paths and cycles',()=>{
 const schema=contract.manifest.styles
 const value=structuredClone(manifest.styles)
 value.capture.shadow120='none'
 value.transitions.reveal.base.animation='var(--not-declared)'
 delete value.capture.annotationSwatchSelected.base.shadow
 const errors=[];validateParameterKeys(value,'styles',errors);validateStyleTokens(value,schema,'styles',errors)
 assert.match(errors.join('\n'),/不允许使用含数字的配置键/)
 assert.match(errors.join('\n'),/shadow120 是未定义字段/)
 assert.match(errors.join('\n'),/annotationSwatchSelected.base.shadow 缺少必填字段/)
 assert.match(errors.join('\n'),/未声明变量 --not-declared/)
 const cyclic=structuredClone(manifest.styles)
 const path=['transitions','reveal','base','animation']
 cyclic.transitions.reveal.base.animation='var('+themeStyleVariable(path)+')'
 const cyclicErrors=[];validateStyleTokens(cyclic,schema,'styles',cyclicErrors)
 assert.match(cyclicErrors.join('\n'),/循环变量引用/)
})

test('package style declarations bind on their actual element and preserve conditional scopes',()=>{
 const bindings=[
  {path:['capture','swatch','selected','shadow'],selector:'.swatch.selected,html.native-host .swatch::after',property:'box-shadow',at:[{name:'media',params:'(forced-colors:active)'}]},
  {path:['application','shell','base','background'],selector:':root,body.theme-light',property:'background',at:[]},
 ]
 const styles={capture:{swatch:{selected:{shadow:'0 0 0 2px var(--selection-color)'}}},application:{shell:{base:{background:'#112233'}}}}
 const css=renderThemeStyleCss('aurora',styles,bindings)
 assert.match(css,/@media \(forced-colors:active\)/)
 assert.match(css,/:where\(html\[data-theme-package="aurora"\]\) \.swatch\.selected\{?[,]/)
 assert.match(css,/html:where\(\[data-theme-package="aurora"\]\)\.native-host \.swatch::after/)
 assert.match(css,/:root:where\(\[data-theme-package="aurora"\]\)/)
 assert.match(css,/--df-style-capture-swatch-selected-shadow:0 0 0 2px var\(--selection-color\)/)
 assert.equal(themeStyleValue(styles,['application','shell','base','background']),'#112233')
 assert.throws(()=>themeStyleValue(styles,['missing']),/缺少字段/)
 assert.throws(()=>renderThemeStyleCss('bad"{}',styles,bindings),/标识无效/)
})

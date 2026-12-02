import {readManifest} from './themeSourceFixture.mjs'
import test from 'node:test'
import {readFileSync} from 'node:fs'
const controls=readManifest(new URL('../src/themes/classic/theme.json',import.meta.url)).controls
import assert from 'node:assert/strict'
import {ThemePackageLoader} from '../src/themes/themePackageLoader.ts'
import {themeFontFamilyName} from '../src/themes/themeVariables.ts'

const definition=id=>({manifest:{id,schemaVersion:5,controls,styles:{},fonts:{family:'system',source:'',weight:'400',style:'normal'},format:'deskflow-theme',assets:{logo:'/assets/'+id+'.ico'}}})

test('only selected package is imported, concurrent reads share the entry and scenes are opt-in',async()=>{
 let classic=0,coast=0,scenes=0
 const Scene=()=>null
 const loader=new ThemePackageLoader({classic:async()=>{classic++;return{default:definition('classic')}},coast:async()=>{coast++;return{default:{...definition('coast'),loadScene:async()=>{scenes++;return Scene}}}}})
 await Promise.all([loader.load('classic'),loader.load('classic')])
 assert.equal(classic,1);assert.equal(coast,0)
 assert.equal((await loader.load('coast')).runtime.Scene,null);assert.equal(scenes,0)
 const [a,b]=await Promise.all([loader.load('coast',true),loader.load('coast',true)])
 assert.equal(a.runtime.Scene,Scene);assert.equal(a,b);assert.equal(coast,1);assert.equal(scenes,1)
 assert.equal((await loader.load('coast')).runtime.Scene,null)
})

test('failed entry and scene loads can retry without dropping a valid base package',async()=>{
 let entries=0,scenes=0
 const loader=new ThemePackageLoader({coast:async()=>{
  if(++entries===1)throw Error('entry unavailable')
  return{default:{...definition('coast'),loadScene:async()=>{if(++scenes===1)throw Error('scene unavailable');return()=>null}}}
 }})
 await assert.rejects(loader.load('coast'),/entry unavailable/)
 await loader.load('coast')
 await assert.rejects(loader.load('coast',true),/scene unavailable/)
 assert.equal((await loader.load('coast')).runtime.Scene,null)
 assert.equal(typeof(await loader.load('coast',true)).runtime.Scene,'function')
 assert.equal(entries,2);assert.equal(scenes,2)
})

test('scene preludes remain lazy, and invalid prelude components fail before a theme switch',async()=>{
 let loads=0,invalid=true
 const Entrance=()=>null
 const Scene=()=>null
 const loader=new ThemePackageLoader({coast:async()=>({default:{...definition('coast'),loadScene:async()=>{loads++;Scene.Entrance=invalid?'invalid':Entrance;return Scene}}})})
 assert.equal((await loader.load('coast')).runtime.Scene,null)
 assert.equal(loads,0,'independent windows must not load the prelude')
 await assert.rejects(loader.load('coast',true),/入场前奏组件无效/)
 invalid=false
 assert.equal((await loader.load('coast',true)).runtime.Scene.Entrance,Entrance)
 assert.equal(loads,2,'an invalid prelude must allow a corrected retry')
})

test('entry identity, unresolved assets, unexpected fields and absent packages fail clearly',async()=>{
 const loader=new ThemePackageLoader({wrong:async()=>({default:definition('different')}),unresolved:async()=>({default:{...definition('unresolved'),manifest:{...definition('unresolved').manifest,assets:{logo:'./assets/logo.ico'}}}}),unknown:async()=>({default:{...definition('unknown'),Scene:()=>null}})})
 await assert.rejects(loader.load('wrong'),/入口配置无效/)
 await assert.rejects(loader.load('unresolved'),/未解析品牌资源/)
 await assert.rejects(loader.load('unknown'),/未定义字段/)
 await assert.rejects(loader.load('missing'),/不存在/)
})

test('custom package fonts load once, and a failed font load can retry',async()=>{
 const oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document'),oldFontFace=Object.getOwnPropertyDescriptor(globalThis,'FontFace')
 let loads=0,added=0,fail=true
 class FixtureFontFace{constructor(family,source,descriptors){this.family=family;this.source=source;this.descriptors=descriptors}async load(){loads++;if(fail){fail=false;throw Error('font data unavailable')}return this}}
 Object.defineProperty(globalThis,'FontFace',{configurable:true,value:FixtureFontFace})
 Object.defineProperty(globalThis,'document',{configurable:true,value:{fonts:{add(){added++}}}})
 try{
  const loader=new ThemePackageLoader({})
  const manifest={...definition('fixture').manifest,fonts:{family:'Fixture Sans',source:'./assets/font.woff2',weight:'100 900',style:'normal',url:'/fixture/font.woff2'}}
  await assert.rejects(loader.ensureFonts(manifest),/自定义字体加载失败/)
  await Promise.all([loader.ensureFonts(manifest),loader.ensureFonts(manifest)])
  assert.equal(loads,2);assert.equal(added,1)
 }finally{
  if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document
  if(oldFontFace)Object.defineProperty(globalThis,'FontFace',oldFontFace);else delete globalThis.FontFace
 }
})
test('preparing an updated package cannot replace the active version font face',async()=>{
 const oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document'),oldFace=Object.getOwnPropertyDescriptor(globalThis,'FontFace'),faces=[]
 class Face{constructor(family){this.family=family}async load(){return this}}
 Object.defineProperty(globalThis,'FontFace',{configurable:true,value:Face})
 Object.defineProperty(globalThis,'document',{configurable:true,value:{fonts:{add(face){faces.push(face)}}}})
 try{
  const loader=new ThemePackageLoader({}),fonts={family:'Display Sans',source:'./assets/display.ttf',weight:'400',style:'normal'}
  const url=version=>'https://deskflow-themes.local/'+version.repeat(64)+'/runtime/assets/display.ttf'
  const previous={...definition('fixture').manifest,fonts:{...fonts,url:url('a')}},next={...previous,fonts:{...fonts,url:url('b')}}
  await loader.ensureFonts(previous);await loader.ensureFonts(next)
  const first=themeFontFamilyName('fixture',fonts.family,previous.fonts.url),second=themeFontFamilyName('fixture',fonts.family,next.fonts.url)
  assert.notEqual(first,second);assert.deepEqual(faces.map(face=>face.family),[first,second])
  await loader.ensureFonts(previous);assert.equal(faces.length,2)
 }finally{
  if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document
  if(oldFace)Object.defineProperty(globalThis,'FontFace',oldFace);else delete globalThis.FontFace
 }
})

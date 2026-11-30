import test from 'node:test'
import assert from 'node:assert/strict'
import {cp,mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {validateThemePackage,validateThemeRoot} from '../src/themes/theme-package-validator.mjs'

const sourceRoot=dirname(fileURLToPath(new URL('../src/themes/classic/theme.json',import.meta.url)))

async function fixture(){
  const root=await mkdtemp(join(process.env.TEMP||process.env.TMP||'.','deskflow-theme-validator-'))
  const directory=join(root,'fixture')
  await cp(sourceRoot,directory,{recursive:true})
  return {root,directory}
}

test('built-in theme packages satisfy the fixed file and manifest contract',()=>{
  const root=dirname(sourceRoot)
  assert.deepEqual(validateThemeRoot(root),[])
})

test('validator rejects unknown files, directories and manifest fields',async()=>{
  const {root,directory}=await fixture()
  try{
    await writeFile(join(directory,'unexpected.ts'),'export default {}')
    await mkdir(join(directory,'components'))
    await writeFile(join(directory,'components','scene.tsx'),'export default null')
    const manifest=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
    manifest.unpublishedField=true
    await writeFile(join(directory,'theme.json'),JSON.stringify(manifest))
    const errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/unexpected\.ts 不是主题包允许的文件名/)
    assert.match(errors.join('\n'),/components\/scene\.tsx 位于未声明的子目录/)
    assert.match(errors.join('\n'),/unpublishedField 是未定义字段/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('validator rejects malformed JSON, schema version, missing files and invalid imports',async()=>{
  const {root,directory}=await fixture()
  try{
    await writeFile(join(directory,'theme.json'),'{"id":"fixture"')
    let errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/theme\.json 不是有效 JSON/)

    await cp(join(sourceRoot,'theme.json'),join(directory,'theme.json'))
    const manifest=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
    manifest.schemaVersion=99
    await writeFile(join(directory,'theme.json'),JSON.stringify(manifest))
    await rm(join(directory,'index.ts'))
    errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/schemaVersion 必须是 2/)
    assert.match(errors.join('\n'),/index\.ts 缺少必填文件/)

    await cp(join(sourceRoot,'index.ts'),join(directory,'index.ts'))
    await writeFile(join(directory,'index.ts'),"import bad from '../../native-host/src/Host/MainForm'\nexport default bad")
    errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/不允许引用主题包外部路径/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('validator rejects bad nested types and missing declared assets',async()=>{
  const {root,directory}=await fixture()
  try{
    const manifest=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
    manifest.regions.dark.panel={broken:true}
    manifest.assets.logo='./assets/missing.svg'
    await writeFile(join(directory,'theme.json'),JSON.stringify(manifest))
    const errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/regions\.dark\.panel 必须是字符串/)
    assert.match(errors.join('\n'),/指向的资源不存在/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('v2 requires complete interaction states and rejects the old schema',async()=>{
  const {root,directory}=await fixture()
  try{
    const manifest=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
    manifest.id='fixture'
    manifest.schemaVersion=1
    delete manifest.interaction.light.focus
    await writeFile(join(directory,'theme.json'),JSON.stringify(manifest))
    const errors=validateThemePackage(directory,'fixture')
    assert.match(errors.join('\n'),/schemaVersion 必须是 2/)
    assert.match(errors.join('\n'),/interaction.light.focus 缺少必填字段/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('v2 validates metric/effect keys, native tint and boolean mode',async()=>{
 const {root,directory}=await fixture()
 try{
  const manifest=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
  manifest.id='fixture';manifest.window.darkMode.light='false';manifest.window.acrylicTint.dark='#fff'
  manifest.metrics.unknown='1px';delete manifest.effects.dark.duration001
  await writeFile(join(directory,'theme.json'),JSON.stringify(manifest))
  const errors=validateThemePackage(directory,'fixture').join('\n')
  assert.match(errors,/darkMode.light 必须是布尔值/)
  assert.match(errors,/acrylicTint.dark/)
  assert.match(errors,/metrics.unknown 是未定义字段/)
  assert.match(errors,/effects.dark.duration001 缺少必填字段/)
 }finally{await rm(root,{recursive:true,force:true})}
})

test('validator rejects nonobject manifests and unknown tone containers',async()=>{
 const {root,directory}=await fixture()
 try{
  const source=JSON.parse(await readFile(join(directory,'theme.json'),'utf8'))
  for(const value of [null,[],42]){
   await writeFile(join(directory,'theme.json'),JSON.stringify(value))
   assert.match(validateThemePackage(directory,'fixture').join('\n'),/theme.json 必须是对象/)
  }
  source.id='fixture'
  for(const field of ['interaction','palette','effects','regions','tones'])source[field].unknown={}
  await writeFile(join(directory,'theme.json'),JSON.stringify(source))
  const errors=validateThemePackage(directory,'fixture').join('\n')
  for(const field of ['interaction','palette','effects','regions','tones'])assert.match(errors,new RegExp(field+'\\.unknown 是未定义字段'))
 }finally{await rm(root,{recursive:true,force:true})}
})

test('package entry owns its manifest and lazy imports stay inside the package',async()=>{
 const {root,directory}=await fixture()
 try{
  await writeFile(join(directory,'index.ts'),"export default {loadScene:()=>import('../../App')}")
  const errors=validateThemePackage(directory,'fixture').join('\n')
  assert.match(errors,/必须导入包内/)
  assert.match(errors,/不允许引用主题包外部路径/)
 }finally{await rm(root,{recursive:true,force:true})}
})

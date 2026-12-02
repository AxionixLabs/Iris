import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {readThemeSource} from '../src/themes/theme-source.mjs'
import {createThemeBundle,verifyThemeBundle,extractThemeBundle} from '../src/themes/themeBundle.mjs'
import {compileTheme} from '../scripts/compile-theme.mjs'
const repo=fileURLToPath(new URL('../../',import.meta.url)),source=join(repo,'frontend/src/themes/classic')
test('dftheme source bundle is deterministic, self-describing and hash verified',()=>{
 const manifest=readThemeSource(source),a=createThemeBundle({directory:source,compiledManifest:manifest}),b=createThemeBundle({directory:source,compiledManifest:manifest})
 assert.deepEqual(a.buffer,b.buffer);assert.equal(a.manifest.bundleKind,'source');assert.equal(a.manifest.theme.id,'classic');assert(a.manifest.files.some(file=>file.path==='source/fonts.json'));assert(a.buffer.length<100000)
 const verified=verifyThemeBundle(a.buffer);assert.equal(verified.compiledManifest.id,'classic');assert.equal(verified.entries.get('source/theme.json').toString().includes('"id": "classic"'),true)
 const changed=Buffer.from(a.buffer);changed[changed.length-30]^=1;assert.throws(()=>verifyThemeBundle(changed),/主题包|ZIP/)
})
test('bundle extraction restores source files byte-for-byte and refuses overwrites',()=>{
 const manifest=readThemeSource(source),result=createThemeBundle({directory:source,compiledManifest:manifest}),directory=mkdtempSync(join(tmpdir(),'deskflow-bundle-'))
 try{extractThemeBundle(result.buffer,directory);assert.equal(readFileSync(join(directory,'source/theme.json'),'utf8'),readFileSync(join(source,'theme.json'),'utf8'));assert.equal(readFileSync(join(directory,'source/fonts.json'),'utf8'),readFileSync(join(source,'fonts.json'),'utf8'));assert.throws(()=>extractThemeBundle(result.buffer,directory),/不为空/)}finally{rmSync(directory,{recursive:true,force:true})}
})
test('runtime compiler is deterministic and extracted sources compile independently',async()=>{
 const a=await compileTheme(source),b=await compileTheme(source)
 assert.deepEqual(a.buffer,b.buffer);const verified=verifyThemeBundle(a.buffer)
 assert.equal(a.manifest.bundleKind,'runtime');assert(verified.entries.has('runtime/index.js'));assert(a.manifest.payload.styles.length)
 const temporary=mkdtempSync(join(tmpdir(),'deskflow-bundle-')),directory=join(temporary,'classic')
 try{extractThemeBundle(a.buffer,directory);const restored=await compileTheme(join(directory,'source'));assert.deepEqual(restored.buffer,a.buffer)}finally{rmSync(temporary,{recursive:true,force:true})}
 const coast=verifyThemeBundle((await compileTheme(join(repo,'frontend/src/themes/coast'),{includeSource:false})).buffer)
 const scripts=[...coast.entries].filter(([path])=>path.endsWith('.js')).map(([,data])=>data.toString()).join('\n')
 assert(scripts.includes('__deskflowThemeSdk'));assert(!scripts.includes('react.production'));assert(![...coast.entries.keys()].some(path=>path.startsWith('source/')))
 assert([...coast.entries.keys()].some(path=>path.startsWith('runtime/chunks/')))
})
test('bundle verification rejects unsafe paths, collisions, unsupported SDK and invalid configuration',()=>{
 const manifest=readThemeSource(source),entry={path:'runtime/index.js',data:Buffer.from('export default {}')}
 for(const path of ['../escape.js','runtime/../../escape.js','runtime/C:evil.js','runtime/CON.js']){
  const result=createThemeBundle({compiledManifest:manifest,runtime:[entry,{path,data:Buffer.from('bad')}]})
  assert.throws(()=>verifyThemeBundle(result.buffer),/路径不安全/)
 }
 assert.throws(()=>verifyThemeBundle(createThemeBundle({compiledManifest:manifest,runtime:[entry,{...entry,path:'runtime/INDEX.js'}]}).buffer),/路径重复/)
 assert.throws(()=>verifyThemeBundle(createThemeBundle({compiledManifest:manifest,runtime:[entry],sdkVersion:2}).buffer),/接口不兼容/)
 const invalid=structuredClone(manifest);invalid.window.material='unknown'
 assert.throws(()=>verifyThemeBundle(createThemeBundle({compiledManifest:invalid,runtime:[entry]}).buffer),/配置无效/)
 assert.throws(()=>verifyThemeBundle(Buffer.alloc(8)),/不完整/)
})

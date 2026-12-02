import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile,readFile,copyFile,rm,access} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {verifyThemeBundle} from '../src/themes/themeBundle.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.DESKFLOW_PLAYWRIGHT_MODULE||'playwright')
const base=process.env.DESKFLOW_UI_TEST_URL||'http://127.0.0.1:5189',output='artifacts/theme-bundle'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:960,height:760}}),errors=[]
page.on('pageerror',error=>errors.push(error.message))
try{
 for(const id of ['classic','coast','ink']){
  const source=await (await page.request.get(base+'/__theme-kit/source?id='+id)).json()
  const response=await page.request.post(base+'/__theme-kit/pack',{data:source,timeout:30000})
  assert(response.ok(),await response.text());const bytes=await response.body(),verified=verifyThemeBundle(bytes)
  assert.equal(verified.manifest.theme.id,id)
  const unpack=await page.request.post(base+'/__theme-kit/unpack',{data:bytes,headers:{'content-type':'application/octet-stream'}})
  assert(unpack.ok(),await unpack.text());const restored=await unpack.json()
  assert.deepEqual(restored.files,source.files);assert.deepEqual(restored.extras,source.extras)
 }
 await page.goto(base+'/theme-kit.html')
 await page.waitForFunction(()=>document.querySelector('.tk-catalog')?.dataset.sourceId==='starter')
 const downloadPromise=page.waitForEvent('download')
 await page.getByRole('button',{name:'导出 .dftheme',exact:true}).click()
 const file=output+'/starter.dftheme';await(await downloadPromise).saveAs(file)
 const bytes=await readFile(file);assert.equal(verifyThemeBundle(bytes).manifest.theme.id,'starter')
 await page.getByLabel('导入 .dftheme',{exact:true}).setInputFiles(file)
 await page.waitForFunction(()=>document.querySelector('.tk-notice')?.textContent.includes('已校验并导入'))
 await page.goto(base)
 await page.getByRole('button',{name:'设置',exact:true}).click()
 await page.getByRole('button',{name:'系统设置',exact:true}).click()
 await page.getByRole('button',{name:'导入主题包',exact:true}).waitFor()
 assert(await page.getByRole('button',{name:'导出当前主题包',exact:true}).isVisible())
 await page.getByRole('button',{name:'关闭调试模式',exact:true}).click()
 assert.equal(await page.getByRole('button',{name:'导入主题包',exact:true}).count(),0)
 assert.equal(await page.getByRole('button',{name:'导出当前主题包',exact:true}).count(),0)
 await page.getByRole('button',{name:'外观与字体',exact:true}).click()
 assert(await page.getByRole('button',{name:'经典',exact:true}).isVisible())
 assert.equal(await page.getByRole('button',{name:'导入主题包',exact:true}).count(),0)
 await page.getByRole('button',{name:'系统设置',exact:true}).click()
 for(let i=0;i<5;i++)await page.getByRole('button',{name:'DeskFlow',exact:true}).click()
 await page.getByRole('button',{name:'导入主题包',exact:true}).waitFor()
 await page.screenshot({path:output+'/debug-settings.png',fullPage:true})
 const frontend=fileURLToPath(new URL('../',import.meta.url)),packed=resolve(frontend,'theme-bundles/native-external-probe.dftheme'),fixture=resolve(output,'native-external-probe.dftheme')
 try{await access(packed);throw Error('Refusing to replace existing theme input')}catch(error){if(error.code!=='ENOENT')throw error}
 try{
  const created=spawnSync(process.execPath,[resolve(frontend,'tests/buildThemeBundleFixture.mjs'),fixture],{encoding:'utf8',windowsHide:true});assert.equal(created.status,0,created.stdout+created.stderr)
  await copyFile(fixture,packed)
  await page.goto(base)
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'外部主题验证',exact:true}).click()
  await page.waitForFunction(()=>document.documentElement.dataset.themePackage==='native-external-probe')
  assert(await page.locator('.lucide-flame').count())
  await page.locator('[data-native-bundle-scene]').dispatchEvent('click')
  await page.locator('[data-native-bundle-scene]').filter({hasText:'1'}).waitFor()
  const build=spawnSync(process.execPath,[resolve(frontend,'node_modules/vite/bin/vite.js'),'build'],{cwd:frontend,encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stdout+build.stderr)
  assert.deepEqual(await readFile(resolve(frontend,'dist/themes/native-external-probe.dftheme')),await readFile(packed),'single-file input survives production unchanged')
 }finally{await rm(packed,{force:true})}
 assert.deepEqual(errors,[])
 await writeFile(output+'/results.json',JSON.stringify({roundTrips:['classic','coast','ink'],debugImportExport:true,errors},null,2))
 console.log('PASS bundle workbench: three complete source/resource round trips, real download/import, debug-only import/export, normal selection and one-file-only dev/build discovery')
}finally{await browser.close()}

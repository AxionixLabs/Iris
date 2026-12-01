import test from 'node:test'
import assert from 'node:assert/strict'
import {ThemeManager,resolveFontVariables,resolveThemeSelection} from '../src/themes/themeManager.ts'

test('ThemeManager serializes changes, rolls back failed saves, and keeps unrelated config out',async()=>{
 const requests=[],patches=[]
 const manager=new ThemeManager({theme:'dark',scene_theme:'none'},async patch=>{requests.push(patch);if(patch.theme==='light')throw Error('offline');return patch},patch=>patches.push(patch))
 const first=manager.change({theme:'light',theme_accent:'#fff',font_feature_body_bold:true,token:'secret'})
 const second=manager.change({scene_theme:'coast'})
 await assert.rejects(first,/offline/);await second
 assert.deepEqual(requests,[{theme:'light'},{scene_theme:'coast'}])
 assert.deepEqual(patches,[{theme:'light'},{theme:'dark'},{scene_theme:'coast'},{scene_theme:'coast'}])
})
test('external config wins over an older failed theme change',async()=>{
 let reject
 const patches=[]
 const manager=new ThemeManager({theme:'dark'},()=>new Promise((_,r)=>{reject=r}),patch=>patches.push(patch))
 const pending=manager.change({theme:'light'});await Promise.resolve()
 manager.receiveExternal({theme:'dark'})
 reject(Error('offline'));await assert.rejects(pending)
 assert.deepEqual(patches,[{theme:'light'}])
})
test('selection ignores obsolete accent, uses own package, and fonts expose exactly four roles',()=>{
 const packages={classic:{id:'classic'},coast:{id:'coast'}}
 assert.equal(resolveThemeSelection({scene_theme:'missing',theme_accent:'#fff'},packages).id,'classic')
 assert.equal(resolveThemeSelection({scene_theme:'coast',theme:'light'},packages).tone,'light')
 const fonts=resolveFontVariables({font_app_title_size:99,font_description_size:0,font_feature_body_bold:true})
 assert.equal(Object.keys(fonts).length,8)
 assert.equal(fonts['--df-app-title-size'],'48px');assert.equal(fonts['--df-description-size'],'10px');assert.equal(fonts['--df-feature-body-weight'],'400')
 assert.equal(fonts['--df-app-title-weight'],'700');assert.equal(fonts['--df-feature-title-weight'],'700')
 assert.equal(fonts['--df-description-weight'],'400')
})

test('package preparation finishes before config/save, and a failed save restores the previous runtime',async()=>{
 const events=[]
 const manager=new ThemeManager({scene_theme:'none'},async()=>{events.push('save');throw Error('disk')},patch=>events.push(patch.scene_theme),async config=>{
  events.push('prepare '+config.scene_theme)
  return{apply:()=>events.push('runtime coast'),rollback:()=>events.push('runtime classic')}
 })
 await assert.rejects(manager.change({scene_theme:'coast'}),/disk/)
 assert.deepEqual(events,['prepare coast','runtime coast','coast','save','runtime classic','none'])
})

test('a failed or superseded package preparation never applies or saves the stale selection',async()=>{
 const applied=[],saved=[]
 const failed=new ThemeManager({scene_theme:'none'},async patch=>{saved.push(patch);return patch},patch=>applied.push(patch),async()=>{throw Error('missing chunk')})
 await assert.rejects(failed.change({scene_theme:'coast'}),/missing chunk/)
 let finish
 const superseded=new ThemeManager({scene_theme:'none'},async patch=>{saved.push(patch);return patch},patch=>applied.push(patch),()=>new Promise(resolve=>{finish=resolve}))
 const pending=superseded.change({scene_theme:'coast'});await Promise.resolve()
 superseded.receiveExternal({scene_theme:'none',theme:'light'})
 finish({apply:()=>applied.push('runtime'),rollback:()=>{}})
 await assert.rejects(pending,/其他窗口更新/)
 assert.deepEqual(applied,[]);assert.deepEqual(saved,[])
})

test('unrelated or unchanged config broadcasts do not cancel a pending package preparation',async()=>{
 let finish
 const saved=[]
 const manager=new ThemeManager({scene_theme:'none',theme:'dark'},async patch=>{saved.push(patch);return patch},()=>{},()=>new Promise(resolve=>{finish=resolve}))
 const pending=manager.change({scene_theme:'coast'});await Promise.resolve()
 manager.receiveExternal({scene_theme:'none',theme:'dark',startup_enabled:true})
 finish({apply:()=>{},rollback:()=>{}});await pending
 assert.deepEqual(saved,[{scene_theme:'coast'}])
})

test('a rapid switch back is queued while redundant settled selections are skipped',async()=>{
 const saved=[]
 const manager=new ThemeManager({theme:'dark'},async patch=>{saved.push(patch);return patch},()=>{})
 await Promise.all([manager.change({theme:'light'}),manager.change({theme:'dark'})])
 await manager.change({theme:'dark'})
 assert.deepEqual(saved,[{theme:'light'},{theme:'dark'}])
})

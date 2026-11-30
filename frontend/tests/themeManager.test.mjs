import test from 'node:test'
import assert from 'node:assert/strict'
import {ThemeManager,resolveFontVariables,resolveThemeSelection} from '../src/themes/themeManager.ts'

test('ThemeManager serializes changes, rolls back failed saves, and keeps unrelated config out',async()=>{
 const requests=[],patches=[]
 const manager=new ThemeManager({theme:'dark',scene_theme:'none'},async patch=>{requests.push(patch);if(patch.theme==='light')throw Error('offline');return patch},patch=>patches.push(patch))
 const first=manager.change({theme:'light',theme_accent:'#fff',token:'secret'})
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
 assert.equal(fonts['--df-app-title-size'],'48px');assert.equal(fonts['--df-description-size'],'10px');assert.equal(fonts['--df-feature-body-weight'],'700')
})

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mirrorModeForDevice,retainDisconnectedIphone,phoneMirrorHint} from '../src/domain/phoneMirrorPolicy.ts'

test('entering another device defaults to WDA; native only applies to the current visit',()=>{
  assert.equal(mirrorModeForDevice({serial:'android',mode:'native'},'iphone'),'wda')
  assert.equal(mirrorModeForDevice({serial:'iphone',mode:'native'},'iphone'),'native')
  assert.equal(mirrorModeForDevice({serial:'iphone-2',mode:'native'},'iphone'),'wda')
})
test('losing selected iPhone USB does not silently select a connected Android',()=>{
  const ios={serial:'iphone',platform:'ios',state:'device'}
  const android={serial:'android',platform:'android',state:'device'}
  assert.deepEqual(retainDisconnectedIphone([android],ios),[android,{...ios,state:'offline'}])
  assert.deepEqual(retainDisconnectedIphone([android,ios],{...ios,state:'offline'}),[android,ios])
  assert.deepEqual(retainDisconnectedIphone([],android),[])
})
test('native failures and USB disconnect have actionable mirror-area messages',()=>{
  assert.match(phoneMirrorHint(true,'native',true,'未找到窗口'),/原生镜像暂不可用.*未找到窗口.*独立控制/)
  assert.match(phoneMirrorHint(true,'wda',false,''),/USB.*重试连接/)
  assert.equal(phoneMirrorHint(true,'wda',true,'Runner 无响应'),'Runner 无响应')
})

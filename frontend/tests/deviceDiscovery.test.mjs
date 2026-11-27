import assert from 'node:assert/strict'
import {test} from 'node:test'
import {deviceDiscoveryMessage} from '../src/features/devices/deviceDiscovery.ts'

test('empty discovery distinguishes healthy snapshots from listener failures',()=>{
  assert.equal(deviceDiscoveryMessage({initialized:false}),'')
  assert.equal(deviceDiscoveryMessage({initialized:true}),'')
  assert.match(deviceDiscoveryMessage({tracking_error:'daemon unavailable'}),/正在自动重连.*daemon unavailable/)
  assert.equal(deviceDiscoveryMessage({message:'未找到 adb',tracking_error:'retry'}),'未找到 adb')
})

test('listener recovery clears errors and preserves phone authorization feedback',()=>{
  assert.equal(deviceDiscoveryMessage({}, {state:'device'}),'')
  assert.equal(deviceDiscoveryMessage({}, {state:'unauthorized',state_message:'请确认 USB 调试授权'}),'请确认 USB 调试授权')
  assert.match(deviceDiscoveryMessage({}, {state:'offline'}),/设备连接异常/)
})

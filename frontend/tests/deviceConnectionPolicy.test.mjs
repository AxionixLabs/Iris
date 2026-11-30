import assert from 'node:assert/strict'
import {test} from 'node:test'
import {selectConnectedDeviceSerial, androidAuthorizationHint} from '../src/domain/deviceConnectionPolicy.ts'
const phone = {serial:'android-new',platform:'android',state:'unauthorized'}
const iphone = {serial:'iphone',platform:'ios',state:'device'}

test('selected unauthorized Android is retained with another ready iPhone', () => {
  assert.equal(selectConnectedDeviceSerial([phone,iphone],phone.serial),phone.serial)
  assert.equal(selectConnectedDeviceSerial([{...phone,state:'device'},iphone],phone.serial),phone.serial)
})
test('insertion preserves active selection; removal picks a ready replacement', () => {
  assert.equal(selectConnectedDeviceSerial([phone,iphone],iphone.serial),iphone.serial)
  assert.equal(selectConnectedDeviceSerial([iphone],phone.serial),iphone.serial)
  assert.equal(selectConnectedDeviceSerial([phone],''),phone.serial)
  assert.equal(selectConnectedDeviceSerial([],phone.serial),'')
})
test('authorization hint is visible even when another phone is selected and clears on approval', () => {
  assert.match(androidAuthorizationHint([phone,iphone],iphone.serial),/android-new.*等待调试授权/)
  assert.match(androidAuthorizationHint([phone],phone.serial),/授权后将自动开始投屏/)
  assert.equal(androidAuthorizationHint([{...phone,state:'device'}],phone.serial),'')
  assert.equal(androidAuthorizationHint([{...iphone,state:'unauthorized'}],iphone.serial),'')
})

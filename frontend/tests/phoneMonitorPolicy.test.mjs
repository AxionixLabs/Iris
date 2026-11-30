import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pendingMonitorBlocksStart} from '../src/domain/phoneMonitorPolicy.ts'

test('old Android pending capture does not prevent iOS recovery after a canceled draft', () => {
  for (const platform of [undefined, 'android']) {
    assert.equal(pendingMonitorBlocksStart('macos', true, platform, true), false)
  }
})

test('pending captures still block their own platform and retain Windows behavior', () => {
  assert.equal(pendingMonitorBlocksStart('macos', true, 'ios', true), true)
  assert.equal(pendingMonitorBlocksStart('macos', false, undefined, true), true)
  assert.equal(pendingMonitorBlocksStart('windows', true, undefined, true), true)
  assert.equal(pendingMonitorBlocksStart('macos', true, 'ios', false), false)
})

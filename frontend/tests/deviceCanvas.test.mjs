import assert from 'node:assert/strict'
import {test} from 'node:test'
import {evidenceGeometry} from '../src/features/deviceCanvas/evidence.ts'

test('dual captures keep order and use a single aspect-preserving scale',()=>{
  const sizes=[{width:1170,height:2532},{width:2560,height:1440}]
  const layout=evidenceGeometry(sizes)
  assert.deepEqual(layout.widths,[1170,2560])
  assert.equal(layout.height,2596)
  const scaled=evidenceGeometry(sizes.map(size=>({width:2*size.width,height:2*size.height})))
  assert.ok(scaled.width<=4096&&scaled.height<=4096)
  assert.ok(Math.abs(scaled.widths[0]-2340*scaled.scale)<1)
  assert.ok(Math.abs(scaled.widths[1]-5120*scaled.scale)<1)
})

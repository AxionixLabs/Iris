import assert from 'node:assert/strict'
import {test} from 'node:test'
import {actualResultImageCount} from '../src/domain/submissionImages.ts'

const actual={path:'actual.png',role:'defect_screenshot'}
const expected={path:'expected.png',role:'expected_screenshot'}
test('default frame counts only while retained and a video segment exists',()=>{
  assert.equal(actualResultImageCount([],true,true),1)
  assert.equal(actualResultImageCount([],false,true),0)
  assert.equal(actualResultImageCount([],true,false),0)
})
test('expected images do not satisfy the actual result requirement',()=>{
  assert.equal(actualResultImageCount([expected],false,true),0)
  assert.equal(actualResultImageCount([actual,expected],false,true),1)
  assert.equal(actualResultImageCount([actual,expected],true,true),2)
  assert.equal(actualResultImageCount([actual],false,false),1)
})

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mergeDeviceOperation} from '../src/domain/deviceOperations.ts'
import {submissionActivityTime} from '../src/domain/submissions.ts'

test('polling an unchanged queued submission preserves capture order and time',()=>{
  const queued = {id:'submission:old',feature:'人工提交',message:'已进入分析队列',status:'info',time:'10:00:00',timestamp:1000}
  const capture = {id:'capture:live',feature:'手机监听',message:'正在常驻抓取日志和录屏',status:'info',time:'11:00:00',timestamp:2000}
  const operations = mergeDeviceOperation([queued],capture)
  assert.equal(mergeDeviceOperation(operations,{...queued,time:'12:00:00',timestamp:3000}),operations)
  assert.equal(operations[0].id,capture.id)
  assert.equal(operations[1].time,'10:00:00')
})

test('restoring an older task inserts it below a newer capture; a status change moves it forward',()=>{
  const capture = {id:'capture:live',feature:'手机监听',message:'正在常驻抓取日志和录屏',status:'info',time:'11:00:00',timestamp:2000}
  const queued = {id:'submission:old',feature:'人工提交',message:'已进入分析队列',status:'info',time:'10:00:00',timestamp:1000}
  const restored = mergeDeviceOperation([capture],queued)
  assert.equal(restored[0].id,capture.id)
  const completed = mergeDeviceOperation(restored,{...queued,message:'分析完成',status:'success',timestamp:3000})
  assert.equal(completed[0].id,queued.id)
  assert.equal(completed[1],capture)
})

test('queued tasks use server receipt time and unchanged polls preserve task activity time',()=>{
  const response = {submissionId:'old',status:'queued',receivedAt:'2026-11-19T21:40:37+08:00'}
  const previous = {response,feature:'人工提交',sessionPath:'',operationId:'old',updatedAt:Date.parse('2026-11-24T19:34:04+08:00')}
  assert.equal(submissionActivityTime(previous,response,'人工提交',''),Date.parse(response.receivedAt))
  const analyzing = {...response,status:'analyzing'}
  assert.equal(submissionActivityTime({...previous,response:analyzing},analyzing,'人工提交','',999),previous.updatedAt)
  assert.equal(submissionActivityTime(previous,analyzing,'人工提交','',999),999)
})

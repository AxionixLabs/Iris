import assert from 'node:assert/strict'
import {test} from 'node:test'
import {reconcileSubmissionWait,submissionWaitView,submissionPollDelay} from '../src/domain/submissionWait.ts'
import {reconcileSubmissionResponse,loadSubmissionTasks} from '../src/domain/submissions.ts'
import {runSubmissionPolling,withSubmissionQueryTimeout} from '../src/features/submissions/pollSubmission.ts'

const base=Date.parse('2026-11-24T12:00:00Z')
const iso=ms=>new Date(ms).toISOString()
const task=(status='queued',response={})=>({response:{submissionId:'test',status,receivedAt:iso(base),...response},
  feature:'AI 一键提单',sessionPath:'capture',operationId:'submission:test',updatedAt:base})
const hydrate=(value,now=base)=>({...value,clientWait:reconcileSubmissionWait(value,value,now)})

test('queue warning and timeout use receipt time with a 30 second grace',()=>{
  const current=hydrate(task())
  assert.equal(submissionWaitView(current,base+59_999).kind,'waiting')
  assert.equal(submissionWaitView(current,base+60_000).kind,'slow')
  assert.equal(submissionWaitView(current,base+209_999).kind,'slow')
  assert.equal(submissionWaitView(current,base+210_000).kind,'overdue')
  assert.equal(current.response.status,'queued')
})

test('analysis and BUG creation have separate budgets and do not expire while awaiting confirmation',()=>{
  const analysis=hydrate(task('analyzing',{startedAt:iso(base)}))
  assert.equal(submissionWaitView(analysis,base+180_000).kind,'slow')
  assert.equal(submissionWaitView(analysis,base+330_000).kind,'overdue')
  const creating=hydrate({...task('creating_bug'),pendingDecision:{action:'create_bug',requestId:'create',analysisRevision:1,startedAt:base}})
  assert.match(submissionWaitView(creating,base+150_000).message,/避免重复提单/)
  assert.equal(submissionWaitView(task('awaiting_confirmation'),base+10*86400_000),undefined)
})

test('server deadlines take priority and serverNow corrects clock skew',()=>{
  const skew=4*3600_000
  const current=task('queued',{queueDeadlineAt:iso(base+600_000),serverNow:iso(base)})
  current.clientWait=reconcileSubmissionWait(undefined,current,base+skew,{serverNow:current.response.serverNow,checked:true})
  assert.equal(current.clientWait.deadlineAt,base+skew+600_000)
  assert.equal(submissionWaitView(current,base+skew+210_000).kind,'slow')
  const restored=JSON.parse(JSON.stringify(current))
  assert.equal(reconcileSubmissionWait(restored,restored,base+skew+200_000).deadlineAt,current.clientWait.deadlineAt)
})

test('same-phase polling and restart preserve deadlines even without any server timestamps',()=>{
  const current=hydrate(task('analyzing',{receivedAt:undefined,startedAt:undefined}))
  const later={...current,response:{...current.response}}
  assert.equal(reconcileSubmissionWait(current,later,base+120_000,{checked:true}).deadlineAt,current.clientWait.deadlineAt)
  const original=globalThis.window
  globalThis.window={localStorage:{getItem:()=>JSON.stringify({test:current})}}
  try {assert.equal(loadSubmissionTasks().test.clientWait.deadlineAt,current.clientWait.deadlineAt)}
  finally {globalThis.window=original}
})

test('a previously measured clock offset survives a phase change without another serverNow',()=>{
  const previous=task()
  previous.clientWait=reconcileSubmissionWait(undefined,previous,base+3600_000,{serverNow:iso(base)})
  const next={...previous,response:{...previous.response,status:'analyzing',startedAt:iso(base+1000)}}
  assert.equal(reconcileSubmissionWait(previous,next,base+3600_000+1000).deadlineAt,base+3600_000+1000+300_000)
})

test('new reanalysis gets its own time budget while repeated status responses do not reset it',()=>{
  const old=hydrate(task('awaiting_confirmation',{receivedAt:iso(base-86400_000),startedAt:iso(base-86400_000)}))
  const pendingDecision={action:'reanalyze',requestId:'retry-1',analysisRevision:1,startedAt:base}
  const reconciled=reconcileSubmissionResponse(old.response,{...old.response,status:'analyzed'},pendingDecision)
  const next={...old,...reconciled}
  next.clientWait=reconcileSubmissionWait(old,next,base)
  assert.equal(next.clientWait.deadlineAt,base+300_000)
  assert.equal(reconcileSubmissionWait(next,next,base+120_000,{checked:true}).deadlineAt,base+300_000)
  const later={...next,pendingDecision:{...pendingDecision,requestId:'retry-2',startedAt:base+600_000}}
  assert.equal(reconcileSubmissionWait(next,later,base+600_000).deadlineAt,base+900_000)
})

test('a previous analysis deadline cannot expire a new pending decision',()=>{
  const current=task('reanalyzing',{runDeadlineAt:iso(base-1000)})
  current.pendingDecision={action:'reanalyze',requestId:'new',analysisRevision:1,startedAt:base}
  current.clientWait=reconcileSubmissionWait(undefined,current,base,{serverPhase:'analyzed',checked:true})
  assert.equal(current.clientWait.deadlineAt,base+300_000)
  assert.equal(reconcileSubmissionWait(current,current,base+1000,{serverPhase:'reanalyzing',serverDeadlineAt:null,checked:true}).deadlineAt,base+300_000)
})

test('an accepted custom server deadline survives reload even for a pending decision',()=>{
  const current=task('reanalyzing',{runDeadlineAt:iso(base+600_000)})
  current.pendingDecision={action:'reanalyze',requestId:'new',analysisRevision:1,startedAt:base}
  current.clientWait=reconcileSubmissionWait(undefined,current,base,{serverPhase:'reanalyzing',checked:true})
  assert.equal(current.clientWait.deadlineAt,base+600_000)
  assert.equal(reconcileSubmissionWait(current,current,base+1000).deadlineAt,base+600_000)
})

test('network failure stays separate from server execution and clears on a successful lookup',()=>{
  const current=hydrate(task())
  current.clientWait.syncError='network disconnected'
  assert.equal(submissionWaitView(current,base+10_000).kind,'sync_error')
  assert.match(submissionWaitView(current,base+210_000).message,/服务端最后状态/)
  assert.equal(current.response.status,'queued')
  assert.equal(reconcileSubmissionWait(current,current,base+20_000,{checked:true}).syncError,undefined)
})

test('a newly observed phase without startedAt does not inherit time spent in a queue',()=>{
  const previous=hydrate(task())
  const next={...previous,response:{...previous.response,status:'analyzing'}}
  assert.equal(reconcileSubmissionWait(previous,next,base+180_000).deadlineAt,base+480_000)
  const creating={...next,response:{...next.response,status:'creating_bug',startedAt:iso(base)}}
  assert.equal(reconcileSubmissionWait(next,creating,base+600_000).deadlineAt,base+720_000)
})

test('invalid optional timestamps fall back to a finite, persisted deadline',()=>{
  const current=hydrate(task('queued',{receivedAt:'bad',queueDeadlineAt:'bad'}))
  assert.equal(current.clientWait.deadlineAt,base+180_000)
  assert.equal(submissionPollDelay(current,base+209_500),500)
})

const simulation=async(initial,responses,afterQuery)=>{
  let current=hydrate(initial),now=base,queries=0,active=true
  const sleeps=[]
  await runSubmissionPolling({now:()=>now,current:()=>active,task:()=>current,
    query:async()=>{
      queries++
      const next=responses?.(queries,current,now)
      if(next){const previous=current;current={...current,response:next};current.clientWait=reconcileSubmissionWait(previous,current,now,{checked:true})}
      afterQuery?.({current,queries,cancel:()=>{active=false}})
    },changed:()=>{},sleep:async ms=>{assert.ok(ms>0);sleeps.push(ms);now+=ms}})
  return {current,now,queries,sleeps}
}

test('an old restored task gets one live query then stops if it is still queued',async()=>{
  const result=await simulation(task('queued',{receivedAt:iso(base-86400_000)}))
  assert.equal(result.queries,1)
  assert.deepEqual(result.sleeps,[])
  assert.equal(result.current.response.status,'queued')
})

test('polling ends at the elapsed-time deadline rather than after 120 requests',async()=>{
  const result=await simulation(task())
  assert.equal(result.now,base+210_000)
  assert.ok(result.queries<120)
})

test('manual lookup can discover a late success after the client deadline',async()=>{
  const result=await simulation(task('queued',{receivedAt:iso(base-86400_000)}),()=>({submissionId:'test',status:'analyzed'}))
  assert.equal(result.queries,1)
  assert.equal(submissionWaitView(result.current,result.now),undefined)
  assert.equal(result.current.clientWait,undefined)
})

test('a server-confirmed timeout is terminal and preserves its failure details',async()=>{
  const result=await simulation(task(),()=>({submissionId:'test',status:'failed',failure:{code:'QUEUE_TIMEOUT',message:'排队超时',retryable:true}}))
  assert.equal(result.queries,1)
  assert.equal(result.current.response.failure.code,'QUEUE_TIMEOUT')
  assert.equal(result.current.response.failure.retryable,true)
})

test('cancelling a polling generation prevents subsequent queries',async()=>{
  const result=await simulation(task(),undefined,({cancel})=>cancel())
  assert.equal(result.queries,1)
  assert.deepEqual(result.sleeps,[])
})

test('an unresponsive native query is bounded without waiting for its eventual result',async()=>{
  await assert.rejects(withSubmissionQueryTimeout(()=>new Promise(()=>{}),5),/查询状态超过10秒/)
  assert.deepEqual(await withSubmissionQueryTimeout(async()=>({status:'queued'})),{status:'queued'})
})

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DeviceToolStateSync,deviceStateFallbackMs,monitorElapsedSeconds} from '../src/features/devices/deviceToolStateSync.ts'

const state=(revision,active=false)=>({revision,adb_available:true,output_dir:'fixture',log:{active:false},recording:{active:false},
  monitor:{active,stopping:false,session_id:active?'live':'',duration_seconds:12}})
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve()}
function fixture(read){
  let now=0,id=0
  const timers=new Map(),applied=[]
  const sync=new DeviceToolStateSync({read,apply:value=>applied.push(value),
    schedule:(fn,delay)=>{const key=++id;timers.set(key,{at:now+delay,fn});return key},cancel:key=>timers.delete(key)})
  return {sync,applied,timers,async advance(ms){
    const end=now+ms
    while(true){
      const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]
      if(!next||next[1].at>end)break
      now=next[1].at;timers.delete(next[0]);next[1].fn();await flush()
    }
    now=end;await flush()
  }}
}

test('visible device page queries on activation then only once per minute',async()=>{
  let reads=0
  const f=fixture(async()=>state(++reads))
  f.sync.setActive(true);await flush()
  assert.equal(reads,1)
  await f.advance(1200*40);assert.equal(reads,1)
  await f.advance(deviceStateFallbackMs-48000);assert.equal(reads,2)
  f.sync.setActive(false);assert.equal(f.timers.size,0)
  await f.advance(deviceStateFallbackMs*3);assert.equal(reads,2)
  f.sync.setActive(true);await flush();assert.equal(reads,3)
  f.sync.dispose()
})

test('native snapshots apply directly, reject old RPC replies and duplicate events',async()=>{
  let resolve,reads=0
  const f=fixture(()=>{reads++;return new Promise(done=>resolve=done)})
  f.sync.setActive(true);await flush()
  assert.equal(f.sync.accept(state(10,true)),true)
  assert.equal(f.sync.accept(state(10,false)),false)
  assert.equal(f.sync.accept(state(9,false)),false)
  resolve(state(8));await flush()
  assert.equal(reads,1);assert.deepEqual(f.applied.map(s=>s.revision),[10])
  f.sync.setActive(false)
  assert.equal(f.sync.accept(state(11,false)),true)
  assert.equal(f.timers.size,0)
  f.sync.dispose()
})

test('parallel refreshes share a request and resuming during an old query schedules one fresh read',async()=>{
  let reads=0
  const resolvers=[]
  const f=fixture(()=>{reads++;return new Promise(done=>resolvers.push(done))})
  f.sync.setActive(true);await flush()
  const a=f.sync.refresh(),b=f.sync.refresh()
  assert.equal(a,b);assert.equal(reads,1)
  f.sync.setActive(false);f.sync.setActive(true)
  resolvers.shift()(state(1));await flush()
  assert.equal(reads,2)
  resolvers.shift()(state(2));await flush()
  assert.equal(f.timers.size,1)
  f.sync.dispose();assert.equal(f.timers.size,0)
})

test('errors recover through the fallback and disposal ignores late responses',async()=>{
  let reads=0,resolve
  const f=fixture(()=>{
    if(++reads===1)return Promise.reject(new Error('fixture transport error'))
    return new Promise(done=>resolve=done)
  })
  f.sync.setActive(true);await flush();assert.equal(f.timers.size,1)
  await f.advance(deviceStateFallbackMs);assert.equal(reads,2)
  f.sync.dispose();resolve(state(2));await flush()
  assert.equal(f.applied.length,0);assert.equal(f.timers.size,0)
})

test('an unversioned old host works until versioned snapshots arrive',()=>{
  const f=fixture(async()=>null)
  assert.equal(f.sync.accept({...state(undefined)}),true)
  assert.equal(f.sync.accept(state(2)),true)
  assert.equal(f.sync.accept(state(undefined)),false)
  f.sync.dispose()
})

test('duration advances locally, freezes when stopped, and resets for a new session',()=>{
  assert.equal(monitorElapsedSeconds(state(1,true).monitor,1000,4600),15.6)
  assert.equal(monitorElapsedSeconds({...state(1,true).monitor,stopping:true},1000,4600),12)
  assert.equal(monitorElapsedSeconds(state(2,false).monitor,1000,90000),12)
  assert.equal(monitorElapsedSeconds({...state(3,true).monitor,session_id:'new',duration_seconds:0},9000,10000),1)
  assert.equal(monitorElapsedSeconds(state(4,true).monitor,9000,1000),12)
})

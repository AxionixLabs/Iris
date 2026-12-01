import test from 'node:test'
import assert from 'node:assert/strict'
import {blendInkFields,buildInkField,inkGeometryKey,planInkMountains} from '../src/themes/ink/decorations.ts'

const panels=[{x:210,y:85,width:720,height:70},{x:210,y:170,width:330,height:360},{x:560,y:170,width:370,height:170}]
const guards=[{x:0,y:0,width:960,height:66},{x:0,y:730,width:960,height:30},{x:0,y:80,width:185,height:210}]

test('one seeded composition spans the whole shell without sidebar or main partitions',()=>{
  const plan=planInkMountains(960,760,.2)
  assert.equal(plan.length,6)
  assert.deepEqual(plan,planInkMountains(960,760,.2))
  assert.notDeepEqual(plan,planInkMountains(960,760,.8))
  assert.equal(new Set(plan.map(m=>JSON.stringify(m.bounds))).size,1)
  assert.ok(plan.every(({bounds})=>bounds.x<0&&bounds.x+bounds.width>960&&bounds.y<0&&bounds.y+bounds.height>760))
  assert.ok(plan.some(m=>m.x-m.width/2<185&&m.x+m.width/2>700),'mountains must cross the sidebar/main boundary')
})

test('resizing scales the same composition instead of selecting different gaps',()=>{
  assert.deepEqual(planInkMountains(70,50,.2),[])
  const a=planInkMountains(960,760,.2),b=planInkMountains(1920,1520,.2)
  a.forEach((m,i)=>{
    for(const key of ['x','y','width','height'])assert.equal(b[i][key],m[key]*2)
    assert.equal(m.phase,b[i].phase)
  })
})

test('cloud distances fuse across neighbouring panels and keep media protection separate',()=>{
  const sample=(f,x,y,channel)=>{
    const column=Math.round(x/400*(f.columns-1)),row=Math.round(y/240*(f.rows-1))
    return (f.pixels[(row*f.columns+column)*2+channel]/255-.5)*320
  }
  const a={x:20,y:20,width:170,height:160},b={x:210,y:20,width:170,height:160},media={x:120,y:80,width:80,height:60}
  const field=buildInkField(400,240,[a,b],[media])
  assert.ok(sample(field,200,100,0)<0,'nearby cloud banks must join instead of leaving a seam')
  assert.ok(sample(field,150,100,1)<0,'media keeps its independent protection field')
  assert.ok(sample(field,30,220,0)>0,'open areas must remain available for ink landscape')
  assert.deepEqual(field,buildInkField(400,240,[b,a],[media]))
  const empty=buildInkField(400,240,[],[])
  assert.equal(empty.pixels.length,empty.columns*empty.rows*2)
  assert.ok(empty.pixels.every(v=>v===255))
})

test('content updates and region keys do not rebuild an unchanged geometry field',()=>{
  const renamed=panels.map((r,i)=>({...r,key:'new-region-'+i}))
  assert.equal(inkGeometryKey(960,760,panels,guards,.2),inkGeometryKey(960,760,renamed.reverse(),guards,.2))
  assert.notEqual(inkGeometryKey(960,760,panels,guards,.2),inkGeometryKey(960,760,panels,guards,.8))
})

test('interrupted field transitions resume from the visible state without jumping to the previous target',()=>{
  const a={columns:2,rows:2,pixels:new Uint8Array(8).fill(20)},b={...a,pixels:new Uint8Array(8).fill(220)}
  const visible=blendInkFields(a,b,.25)
  assert.ok(visible.pixels.every(v=>v===70))
  const c={...a,pixels:new Uint8Array(8).fill(120)}
  assert.deepEqual(blendInkFields(visible,c,0),visible)
  assert.ok(blendInkFields(visible,c,.5).pixels.every(v=>v===95))
  const resized={columns:3,rows:3,pixels:new Uint8Array(18).fill(120)}
  assert.ok(blendInkFields(visible,resized,0).pixels.every(v=>v===70))
  assert.deepEqual(blendInkFields(visible,c,1),c)
})

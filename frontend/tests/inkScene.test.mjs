import test from 'node:test'
import assert from 'node:assert/strict'
import {buildInkField,inkGeometryKey,inkRectDistance,planInkMountains} from '../src/themes/ink/decorations.ts'

const panels=[{x:210,y:85,width:720,height:70},{x:210,y:170,width:330,height:360},{x:560,y:170,width:370,height:170}]
const guards=[{x:0,y:0,width:960,height:66},{x:0,y:730,width:960,height:30},{x:0,y:80,width:185,height:210}]

test('ink mountains are seeded, order independent, and generated from the actual free space',()=>{
  const plan=planInkMountains(960,760,panels,guards,.2)
  assert.ok(plan.length>=3&&plan.length<=9)
  assert.deepEqual(plan,planInkMountains(960,760,panels,guards,.2))
  assert.deepEqual(plan,planInkMountains(960,760,[...panels].reverse(),[...guards].reverse(),.2))
  assert.notDeepEqual(plan,planInkMountains(960,760,panels,guards,.8))
  for(const {bounds,height}of plan){
    assert.ok(height<=bounds.width*.45,'narrow gaps must not generate needle-shaped mountains')
    for(let y=bounds.y+10;y<bounds.y+bounds.height;y+=20)for(let x=bounds.x+10;x<bounds.x+bounds.width;x+=20)
      for(const blocker of [...panels,...guards])assert.ok(inkRectDistance(x,y,blocker)>20,'mountain footprint enters protected geometry')
  }
})

test('occupied layouts omit mountains and changed layout recomposes the landscape',()=>{
  assert.deepEqual(planInkMountains(800,500,[{x:0,y:0,width:800,height:500}],[],.2),[])
  assert.deepEqual(planInkMountains(70,50,[],[],.2),[])
  const plan=planInkMountains(960,760,panels,guards,.2)
  assert.notDeepEqual(plan,planInkMountains(960,760,[...panels,{x:550,y:350,width:400,height:370}],guards,.2))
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

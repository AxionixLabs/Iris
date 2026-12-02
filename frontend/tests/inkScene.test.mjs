import test from 'node:test'
import assert from 'node:assert/strict'
import {blendInkFields,blendInkLandscape,buildInkField,continueInkLandscape,inkBoatFootprint,inkBoatPosition,inkCliffRim,inkGeometryKey,inkMountainSceneBounds,inkMountainSceneSlices,inkPineFits,inkPineFootprint,inkPineGeometry,inkPineOcclusion,paintInkCompanion,planInkBoats,planInkLandscape} from '../src/themes/ink/decorations.ts'

const panels=[{x:210,y:85,width:720,height:70},{x:210,y:170,width:330,height:360},{x:560,y:170,width:370,height:170}]
const guards=[{x:0,y:0,width:960,height:66},{x:0,y:730,width:960,height:30},{x:0,y:80,width:185,height:210}]

test('a sparse layout-aware composition spans the whole shell and reserves a broad river',()=>{
  const plan=planInkLandscape(960,760,panels,guards,.2)
  assert.equal(plan.mountains.length,3)
  assert.deepEqual(plan,planInkLandscape(960,760,panels,guards,.2))
  assert.deepEqual(plan,planInkLandscape(960,760,[...panels].reverse(),[...guards].reverse(),.2))
  assert.notDeepEqual(plan,planInkLandscape(960,760,panels,guards,.8))
  assert.equal(new Set(plan.mountains.map(m=>JSON.stringify(m.bounds))).size,1)
  assert.ok(plan.mountains.every(({bounds})=>bounds.x<0&&bounds.x+bounds.width>960&&bounds.y<0&&bounds.y+bounds.height>760))
  assert.ok(plan.river.width>=.4&&plan.river.horizon<.66,'water must occupy a substantial part of the composition')
  assert.equal([0,1].filter(i=>plan.pineMask&(1<<i)).length,1,'a new composition starts with exactly one pine')
  assert.notDeepEqual(plan,planInkLandscape(960,760,[{x:0,y:200,width:480,height:500}],guards,.2),'UI occupancy must change the mountain and water arrangement')
})

test('resizing scales the same composition instead of selecting different gaps',()=>{
  assert.deepEqual(planInkLandscape(70,50,[],[],.2).mountains,[])
  const a=planInkLandscape(960,760,[],[],.2),b=planInkLandscape(1920,1520,[],[],.2)
  a.mountains.forEach((m,i)=>{
    for(const key of ['x','y','width','height'])assert.equal(b.mountains[i][key],m[key]*2)
    assert.equal(m.phase,b.mountains[i].phase)
  })
})

test('one supplied mountain is seeded per scene and keeps its shape through navigation and resizing',()=>{
  const variants=new Set()
  for(let i=0;i<100;i++){
    const plan=planInkLandscape(960,760,[],[],i/100),scaled=planInkLandscape(1920,1520,[],[],i/100)
    variants.add(plan.mountainVariant)
    assert.equal(scaled.mountainVariant,plan.mountainVariant)
    const {bounds,slice}=inkMountainSceneBounds(plan,960,760)
    const [,,w,h]=inkMountainSceneSlices[plan.mountainVariant]
    assert.ok(Math.abs(bounds[2]/bounds[3]-w/h)<.00001,'reference artwork must retain its aspect ratio')
    if(plan.mountainVariant===inkMountainSceneSlices.length-1){
      assert.ok(bounds[0]>=960/2,'the cropped cliff must stay on the right side')
      assert.ok(bounds[0]+bounds[2]>960,'the cropped cliff must continue beyond the right edge')
      const otherBank={...plan,mountains:plan.mountains.map(m=>({...m,direction:-m.direction}))}
      assert.deepEqual(inkMountainSceneBounds(otherBank,960,760).bounds,bounds,'the cliff must stay right even when the pine shore changes sides')
    }
    assert.deepEqual(inkMountainSceneBounds(scaled,1920,1520).slice,slice)
    assert.deepEqual(inkMountainSceneBounds(scaled,1920,1520).bounds,bounds.map(v=>v*2))
    const next=continueInkLandscape(plan,plan,960,760,[],true,true).plan
    assert.equal(next.mountainVariant,plan.mountainVariant)
    assert.equal(blendInkLandscape(plan,next,.5).mountainVariant,plan.mountainVariant)
  }
  assert.equal(variants.size,inkMountainSceneSlices.length,'all five reference silhouettes must be reachable')
})

test('one or two distinct boat silhouettes are seeded once and stay in the river',()=>{
  const counts=new Set(),kinds=new Set()
  for(let i=0;i<64;i++){
    const plan=planInkLandscape(960,760,[],[],i/64)
    assert.ok(plan.boats.length>=1&&plan.boats.length<=2)
    assert.equal(new Set(plan.boats.map(b=>b.kind)).size,plan.boats.length)
    plan.boats.forEach(b=>{kinds.add(b.kind);assert.ok(b.y>plan.river.horizon*760);assert.equal(b.opacity,1)})
    counts.add(plan.boats.length)
  }
  assert.deepEqual([...counts].sort(),[1,2]);assert.deepEqual([...kinds].sort(),['fishing','sail'])
})

test('a second boat is selected in ten percent of unobstructed scenes',()=>{
  const river=planInkLandscape(960,760,[],[],.2).river
  let pairs=0
  for(let i=0;i<2000;i++)if(planInkBoats(960,760,river,[],i/2000).length===2)pairs++
  assert.ok(pairs>=185&&pairs<=215,`expected about 200 pairs, received ${pairs}`)
})

test('boat silhouettes and reflections reserve clear space and relocate when a control covers them',()=>{
  const river=planInkLandscape(960,760,[],[],.2).river,busy=[...panels,...guards]
  const boats=planInkBoats(960,760,river,busy,.2)
  const intersects=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
  assert.ok(boats.length>=1)
  for(const b of boats){
    const r=inkBoatFootprint(b);assert.ok(busy.every(g=>!intersects(r,g)))
    assert.ok(r.y>river.horizon*760&&r.y+r.height<740)
  }
  assert.deepEqual(planInkBoats(960,760,river,busy,.2,boats),boats)
  const blocked=inkBoatFootprint(boats[0]),moved=planInkBoats(960,760,river,[...busy,blocked],.2,boats)
  assert.ok(moved.length>=1);assert.ok(!intersects(inkBoatFootprint(moved[0]),blocked))
})

test('boat motion is slow, bounded and deterministic, and transitions never duplicate a type',()=>{
  const a=planInkLandscape(960,760,[],[],.2),b=planInkLandscape(960,760,[],[],.7),boat=a.boats[0]
  for(const time of [0,5,30,120]){
    const p=inkBoatPosition(boat,time)
    assert.ok(Math.abs(p.x-boat.x)<=boat.width*.24&&Math.abs(p.y-boat.y)<=1.2)
    assert.deepEqual(p,inkBoatPosition(boat,time))
  }
  const p=inkBoatPosition(boat,0),q=inkBoatPosition(boat,10)
  assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>.1&&Math.hypot(p.x-q.x,p.y-q.y)<20)
  for(const t of [0,.2,.5,.9,1]){
    const boats=blendInkLandscape(a,b,t).boats
    assert.ok(boats.length>=1&&boats.length<=2);assert.equal(new Set(boats.map(b=>b.kind)).size,boats.length)
  }
})

test('boats regain the requested size when a previously cramped river becomes clear',()=>{
  const river=planInkLandscape(960,760,[],[],.2).river
  const full=planInkBoats(960,760,river,[],.2),small=full.map(b=>({...b,width:b.width*.58}))
  const restored=planInkBoats(960,760,river,[],.2,small)
  assert.deepEqual(restored.map(b=>b.width),full.map(b=>b.width))
})

test('mountains stay at the destination while water changes through interrupted navigation',()=>{
  const a=planInkLandscape(960,760,panels,guards,.2),b=planInkLandscape(960,760,[{x:0,y:200,width:480,height:500}],guards,.2)
  assert.deepEqual(blendInkLandscape(a,b,0).river,a.river)
  assert.deepEqual(blendInkLandscape(a,b,1),b)
  const half=blendInkLandscape(a,b,.5)
  for(const t of [0,.1,.5,.9,1])assert.deepEqual(blendInkLandscape(a,b,t).mountains,b.mountains,'ink must reveal at fixed coordinates, never slide or collapse through a mirrored direction')
  const c=planInkLandscape(960,760,[],guards,.2)
  assert.deepEqual(blendInkLandscape(half,c,0).river,half.river)
  assert.equal(half.river.center,(a.river.center+b.river.center)/2)
})

test('a clear companion stays on one fixed ledge across page changes without cycling counts',()=>{
  const current=planInkLandscape(960,760,[],[],.2),candidate=planInkLandscape(960,760,panels,guards,.2)
  const kept=continueInkLandscape(current,candidate,960,760,[],false,false)
  assert.equal(kept.mode,'retain');assert.equal(kept.plan,current)
  const first=continueInkLandscape(current,candidate,960,760,[],true,true)
  assert.equal(first.mode,'add');assert.equal(first.plan.pineMask,3)
  assert.deepEqual(first.plan.mountains,current.mountains)
  assert.equal(first.plan.pineSlots,current.pineSlots)
  for(let i=0;i<12;i++){
    const next=continueInkLandscape(first.plan,candidate,960,760,[],true,true)
    assert.equal(next.mode,'retain')
    assert.equal(next.plan.pineMask,3)
    assert.equal(next.plan.mountains,current.mountains)
    assert.equal(next.plan.pineSlots,current.pineSlots)
  }
})

test('the two pine shapes are seeded independently of tone and use their own footprints',()=>{
  const kinds=new Set()
  for(let i=0;i<20;i++){
    const plan=planInkLandscape(960,760,[],[],i/20)
    assert.equal(new Set(plan.pineKinds).size,2)
    assert.equal(plan.pineKinds.filter(k=>k==='upright').length,1)
    plan.pineKinds.forEach(k=>kinds.add(k))
    const leaning=inkPineFootprint({...plan,pineKinds:['leaning','leaning']},0)
    const upright=inkPineFootprint({...plan,pineKinds:['upright','upright']},0)
    assert.ok(upright.width<leaning.width)
    assert.ok(upright.height/upright.width>leaning.height/leaning.width)
  }
  assert.deepEqual([...kinds].sort(),['leaning','upright'])
})

test('navigation cannot remove or relocate the base pine when a control overlaps it',()=>{
  const current=planInkLandscape(960,760,[],[],.2),candidate=planInkLandscape(960,760,panels,guards,.2)
  const full={x:0,y:0,width:960,height:760}
  const moved=continueInkLandscape(current,candidate,960,760,[full],true,true)
  assert.equal(moved.mode,'retain');assert.equal(moved.plan,current)
  assert.equal(moved.plan.pineMask,1)
  assert.equal(continueInkLandscape(current,candidate,800,600,[],true,true).mode,'replace','resizing needs a composition for the new paper size')
})

test('the initial pine finds a clear shore or ledge instead of disappearing behind a control',()=>{
  const free=planInkLandscape(960,760,[],[],.2),covered=inkPineFootprint(free,0)
  const plan=planInkLandscape(960,760,[],[covered],.2)
  const indexes=[0,1].filter(i=>plan.pineMask&(1<<i))
  assert.equal(indexes.length,1)
  assert.ok(inkPineFits(plan,indexes[0],[covered],960,760))
  assert.notDeepEqual(plan.mountains[2],free.mountains[2])
  const full=planInkLandscape(960,760,[],[{x:0,y:0,width:960,height:760}],.2)
  assert.equal([0,1].filter(i=>full.pineMask&(1<<i)).length,1)
})

test('transparent brush margins and light branch occlusion do not erase the companion',()=>{
  const plan=planInkLandscape(960,760,[],[],.2),current={...plan,pineMask:3},p=inkPineGeometry(plan,1)
  const samples=Array.from({length:10},(_,i)=>({u:.3+i*.05,v:.25+i*.05,weight:1}))
  const masks={leaning:samples,upright:samples}
  const at=(u,v)=>({x:p.rootX+(u-p.originX)*p.width*p.direction-2,y:p.rootY+(v-p.originY)*p.height-2,width:4,height:4})
  const emptyCorner=at(.03,.03)
  assert.equal(inkPineOcclusion(plan,1,[emptyCorner],960,760,masks).blocked,0)
  const minor=at(samples[0].u,samples[0].v)
  assert.ok(inkPineOcclusion(plan,1,[minor],960,760,masks).blocked<.42)
  assert.equal(continueInkLandscape(current,plan,960,760,[minor],true,true,masks).mode,'retain')
  assert.equal(continueInkLandscape(plan,plan,960,760,[minor],true,true,masks).mode,'retain','a hidden companion needs more clearance than an existing one')
})

test('heavy occlusion or a covered root hides only the companion after the layout settles',()=>{
  const base=planInkLandscape(960,760,[],[],.2),current={...base,pineMask:3},p=inkPineGeometry(base,1)
  const full={x:0,y:0,width:960,height:760}
  assert.equal(continueInkLandscape(current,base,960,760,[full],false,false).mode,'retain','moving layout must not erase a tree')
  const root={x:p.rootX-5,y:p.rootY-7,width:10,height:10}
  const hidden=continueInkLandscape(current,base,960,760,[root],true,false)
  assert.equal(hidden.mode,'prune');assert.equal(hidden.plan.pineMask,1)
  assert.equal(hidden.plan.mountains,current.mountains);assert.equal(hidden.plan.pineSlots,current.pineSlots)
  assert.equal(continueInkLandscape(hidden.plan,base,960,760,[],true,false).mode,'retain','new space must remain clear before revealing')
  assert.equal(continueInkLandscape(hidden.plan,base,960,760,[],true,true).mode,'add')
})

test('both roots sit on predetermined rock ledges rather than moving to newly found gaps',()=>{
  const plan=planInkLandscape(960,760,[],[],.2),rock=plan.mountains[2]
  for(let i=0;i<2;i++){
    const p=inkPineGeometry(plan,i),slot=plan.pineSlots[i]
    const rim=inkCliffRim(.56+slot.offset/.78,rock.phase+plan.seed*97)
    assert.equal(p.rootY,rock.y-rock.height*.9+rim*rock.height*1.18+3+slot.level*rock.height)
    assert.equal(p.rootX,rock.x+rock.direction*rock.width*slot.offset)
  }
})

test('fog precedes fading and interrupted brush reveals resume from the visible state',()=>{
  const empty={opacity:0,reveal:0,mist:0},visible={opacity:1,reveal:1,mist:0}
  const entering=paintInkCompanion(empty,true,.1),leaving=paintInkCompanion(visible,false,.1)
  assert.ok(entering.mist>0);assert.equal(entering.reveal,0)
  assert.ok(leaving.mist>0);assert.equal(leaving.opacity,1)
  const half=paintInkCompanion(visible,false,.6)
  assert.ok(half.opacity>0&&half.opacity<1)
  assert.deepEqual(paintInkCompanion(half,true,0),half)
  assert.deepEqual(paintInkCompanion(half,true,1),visible)
  assert.equal(paintInkCompanion(visible,false,1).opacity,0)
})

test('cloud distances fuse across neighbouring panels and keep media protection separate',()=>{
  const sample=(f,x,y,channel)=>{
    const column=Math.round(x/400*(f.columns-1)),row=Math.round(y/240*(f.rows-1))
    return (f.pixels[(row*f.columns+column)*3+channel]/255-.5)*320
  }
  const a={x:20,y:20,width:170,height:160},b={x:210,y:20,width:170,height:160},media={x:120,y:80,width:80,height:60,protection:'media'},control={x:280,y:80,width:80,height:60}
  const field=buildInkField(400,240,[a,b],[media,control])
  assert.ok(sample(field,200,100,0)<0,'nearby cloud banks must join instead of leaving a seam')
  assert.ok(sample(field,150,100,2)<0,'media keeps its independent protection field')
  assert.ok(sample(field,310,100,1)<0,'controls retain their readability and decoration avoidance field')
  assert.ok(sample(field,310,100,2)>0,'transparent controls must not become opaque media cutouts')
  const glyphs=buildInkField(400,240,[],[{...control,protection:'text'}])
  assert.ok(sample(glyphs,310,100,2)<0,'individual labels keep a readable backdrop without clearing the whole control')
  assert.ok(sample(field,30,220,0)>0,'open areas must remain available for ink landscape')
  assert.deepEqual(field,buildInkField(400,240,[b,a],[control,media]))
  const empty=buildInkField(400,240,[],[])
  assert.equal(empty.pixels.length,empty.columns*empty.rows*3)
  assert.ok(empty.pixels.every(v=>v===255))
})

test('content updates and region keys do not rebuild an unchanged geometry field',()=>{
  const renamed=panels.map((r,i)=>({...r,key:'new-region-'+i}))
  assert.equal(inkGeometryKey(960,760,panels,guards,.2),inkGeometryKey(960,760,renamed.reverse(),guards,.2))
  assert.notEqual(inkGeometryKey(960,760,panels,guards,.2),inkGeometryKey(960,760,panels,guards,.8))
  assert.notEqual(inkGeometryKey(960,760,panels,guards,.2),inkGeometryKey(960,760,panels,guards.map(r=>({...r,protection:'media'})),.2),'changing a control region to media must refresh its protection channel')
})

test('interrupted field transitions resume from the visible state without jumping to the previous target',()=>{
  const a={columns:2,rows:2,pixels:new Uint8Array(12).fill(20)},b={...a,pixels:new Uint8Array(12).fill(220)}
  const visible=blendInkFields(a,b,.25)
  assert.ok(visible.pixels.every(v=>v===70))
  const c={...a,pixels:new Uint8Array(12).fill(120)}
  assert.deepEqual(blendInkFields(visible,c,0),visible)
  assert.ok(blendInkFields(visible,c,.5).pixels.every(v=>v===95))
  const resized={columns:3,rows:3,pixels:new Uint8Array(27).fill(120)}
  assert.ok(blendInkFields(visible,resized,0).pixels.every(v=>v===70))
  assert.deepEqual(blendInkFields(visible,c,1),c)
})

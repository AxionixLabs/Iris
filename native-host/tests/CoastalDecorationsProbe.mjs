import assert from 'node:assert/strict'
import {planCoastalDecorations,coastalDecorationPose} from '../../frontend/src/themes/coast/decorations.ts'

let layouts=0,samples=0
for(const [width,height] of [[1325,828],[1000,625],[1920,1200],[800,500]]){
  const barriers=[{x:0,y:0,width,height:66},{x:13,y:90,width:159,height:140},{x:0,y:height-23,width,height:23},
    {x:209,y:83,width:width-234,height:68},{x:209,y:164,width:width-234,height:180}]
  const plan=planCoastalDecorations(width,height,barriers,(_x,y)=>y-height*.32)
  assert.ok(plan.items.length>0&&plan.items.length<=13)
  assert.deepEqual(plan,planCoastalDecorations(width,height,barriers,(_x,y)=>y-height*.32),'same layout should not randomly reposition decorations')
  assert.ok(plan.items.filter(item=>item.kind==='palm').length<=6)
  assert.ok(plan.items.filter(item=>item.kind==='palm'&&!item.anchor).length<=2,'offshore islands must contain at most two palms')
  assert.ok(plan.islands.length<=2,'at most two separate palm islands')
  assert.ok(plan.items.filter(item=>item.kind==='boat').length<=2)
  assert.ok(plan.items.filter(item=>item.kind==='bird').length<=5)
  for(const item of plan.items){
    for(const box of barriers)assert.ok(item.bounds.x+item.bounds.width<=box.x||item.bounds.x>=box.x+box.width||item.bounds.y+item.bounds.height<=box.y||item.bounds.y>=box.y+box.height,'motion envelope intersects protected UI')
    for(let time=0;time<240;time+=.37){
      const pose=coastalDecorationPose(item,time),c=Math.abs(Math.cos(pose.angle)),s=Math.abs(Math.sin(pose.angle))
      const halfX=(c*item.width+s*item.height)/2,halfY=(s*item.width+c*item.height)/2
      assert.ok(pose.x-halfX>=item.bounds.x&&pose.x+halfX<=item.bounds.x+item.bounds.width&&pose.y-halfY>=item.bounds.y&&pose.y+halfY<=item.bounds.y+item.bounds.height,'animated sprite escapes reserved envelope')
      samples++
    }
  }
  assert.equal(planCoastalDecorations(width,height,[{x:0,y:0,width,height}],()=>150).items.length,0,'fully occupied layout should omit decorations')
  layouts++
}
console.log(`PASS decorations: ${layouts} layouts, ${samples} animated poses, stable placement, UI clearance and occupied-layout fallback`)

const panels=[{x:220,y:150,width:620,height:300},{x:880,y:150,width:350,height:300}]
const guards=[{x:230,y:160,width:240,height:40},{x:1050,y:180,width:150,height:60}]
const placement={panels,guards,seed:.25}
const onPanels=planCoastalDecorations(1325,828,panels,()=>250,placement)
const anchored=onPanels.items.filter(item=>item.kind==='palm'&&item.anchor)
let cardSamples=0
assert.ok(anchored.length>=2,'palms can use at least two card edges even when shore placement is unavailable')
assert.equal(onPanels.islands.length,0,'card palms use the existing land instead of growing extra islands')
for(const item of anchored){
  const a=item.bounds,p=item.anchor
  assert.ok(a.x>=p.x&&a.y>=p.y&&a.x+a.width<=p.x+p.width&&a.y+a.height<=p.y+p.height)
  assert.ok(Math.min(a.x-p.x,a.y-p.y,p.x+p.width-a.x-a.width,p.y+p.height-a.y-a.height)<=4.01,'card palms must stay on an edge')
  for(const b of guards)assert.ok(a.x+a.width<=b.x||a.x>=b.x+b.width||a.y+a.height<=b.y||a.y>=b.y+b.height,'card palm hides content')
  for(let time=0;time<240;time+=.37){
    const pose=coastalDecorationPose(item,time),c=Math.abs(Math.cos(pose.angle)),s=Math.abs(Math.sin(pose.angle))
    const halfX=(c*item.width+s*item.height)/2,halfY=(s*item.width+c*item.height)/2
    assert.ok(pose.x-halfX>=a.x&&pose.x+halfX<=a.x+a.width&&pose.y-halfY>=a.y&&pose.y+halfY<=a.y+a.height)
    cardSamples++
  }
}
assert.deepEqual(onPanels,planCoastalDecorations(1325,828,panels,()=>250,placement),'card palms stay stable within one scene')
assert.notDeepEqual(onPanels,planCoastalDecorations(1325,828,panels,()=>250,{...placement,seed:.8}),'a new scene seed can choose different card positions')
assert.equal(planCoastalDecorations(1325,828,panels,()=>250,{...placement,guards:panels}).items.filter(item=>item.kind==='palm').length,0,'fully covered cards should not receive palms')
const retained=planCoastalDecorations(1325,828,panels,()=>250,{...placement,guards:[]},onPanels)
assert.deepEqual(retained.items.filter(item=>item.anchor).map(item=>item.bounds),anchored.map(item=>item.bounds),'unrelated content changes must not relocate safe palms')
const randomBarriers=[{x:0,y:0,width:1325,height:66},{x:13,y:90,width:159,height:140},{x:0,y:805,width:1325,height:23}]
const sceneA=planCoastalDecorations(1325,828,randomBarriers,(_x,y)=>y-265,{panels:[],guards:[],seed:.17})
const sceneB=planCoastalDecorations(1325,828,randomBarriers,(_x,y)=>y-265,{panels:[],guards:[],seed:.83})
for(const kind of ['palm','boat','bird']){
  const positions=plan=>plan.items.filter(item=>item.kind===kind).map(({x,y,phase})=>[x,y,phase])
  assert.ok(positions(sceneA).length&&positions(sceneB).length)
  assert.notDeepEqual(positions(sceneA),positions(sceneB),`${kind} must use the scene seed`)
}
console.log(`PASS card palms: ${cardSamples} poses, random stable anchors, content clearance, motion bounds, no extra islands and blocked-card fallback`)
console.log('PASS all decoration kinds randomize with scene seed; safe card palms remain stable across content changes')

const seenCounts={bird:new Set(),boat:new Set(),palm:new Set()}
const populationPanels=[{x:220,y:120,width:850,height:130},{x:1300,y:120,width:850,height:130}]
for(let index=0;index<100;index++){
  const placement={panels:populationPanels,guards:[],seed:(index+.5)/100}
  const plan=planCoastalDecorations(2400,1500,populationPanels,(_x,y)=>y-260,placement)
  const cardPalms=plan.items.filter(item=>item.kind==='palm'&&item.anchor)
  assert.ok(cardPalms.length>=2,'at least two palms must decorate controls when space permits')
  assert.ok(plan.islands.length<=2,'offshore island cap applies across every seed')
  for(const item of cardPalms){
    const a=item.bounds,p=item.anchor
    assert.ok(Math.min(a.x-p.x,a.y-p.y,p.x+p.width-a.x-a.width,p.y+p.height-a.y-a.height)<=4.01,'all card palms must align with an edge')
  }
  for(const [kind,min,max] of [['bird',3,5],['boat',1,2],['palm',3,6]]){
    const count=plan.items.filter(item=>item.kind===kind).length
    assert.ok(count>=min&&count<=max,`${kind}: ${count} is outside ${min}–${max} with ample space`)
    seenCounts[kind].add(count)
  }
  for(let a=0;a<plan.items.length;a++)for(let b=a+1;b<plan.items.length;b++){
    const left=plan.items[a].bounds,right=plan.items[b].bounds
    assert.ok(left.x+left.width<=right.x||left.x>=right.x+right.width||left.y+left.height<=right.y||left.y>=right.y+right.height,'more decorations must still reserve separate motion envelopes')
  }
  assert.deepEqual(plan,planCoastalDecorations(2400,1500,populationPanels,(_x,y)=>y-260,placement),'counts and positions remain stable within a scene')
  const noCards=planCoastalDecorations(2400,1500,[],(_x,y)=>y-260,{...placement,panels:[]})
  assert.ok(noCards.items.filter(item=>item.kind==='palm').length<=2,'missing control space must never create extra offshore palms')
}
for(const [kind,expected] of [['bird',[3,4,5]],['boat',[1,2]],['palm',[3,4,5,6]]])assert.deepEqual([...seenCounts[kind]].sort(),expected,`${kind}: every requested count should occur across scene seeds`)
console.log('PASS population: 100 seeds, birds 3–5, boats 1–2, palms 3–6, stable counts and separate motion envelopes')
console.log('PASS palm distribution: at most two offshore islands, at least two control palms on edges, occupied-layout fallback')

const keyedPanels=panels.map((panel,index)=>({...panel,key:`panel-${index}`}))
const keyedPlacement={...placement,panels:keyedPanels}
const keyedPlan=planCoastalDecorations(1325,828,keyedPanels,()=>250,keyedPlacement)
const reordered=planCoastalDecorations(1325,828,keyedPanels,()=>250,{...keyedPlacement,panels:[...keyedPanels].reverse()},keyedPlan)
for(const old of keyedPlan.items.filter(item=>item.anchor)){
  assert.ok(reordered.items.some(item=>item.anchor?.key===old.anchor.key&&item.x===old.x&&item.y===old.y),'stable semantic keys must preserve safe tree positions after panel reordering')
}
console.log('PASS semantic panel identity: reordering keeps safe control-edge palms attached to their original panels')

const compactPanel={x:242,y:205,width:1016,height:68,key:'pc-status'}
const adjacentToolbar={x:242,y:273,width:1016,height:40}
const compact=planCoastalDecorations(1325,828,[compactPanel,adjacentToolbar],()=>250,
  {panels:[compactPanel],guards:[adjacentToolbar,{x:250,y:210,width:150,height:55}],seed:.3})
const compactTrees=compact.items.filter(item=>item.anchor)
assert.equal(compactTrees.length,2,'a compact status panel can host two edge palms beside a touching toolbar')
assert.ok(compactTrees.every(item=>item.bounds.y+item.bounds.height<=adjacentToolbar.y-4),'tree motion remains at least four pixels clear of the adjacent toolbar')
console.log('PASS compact semantic panels: two edge palms fit without covering the adjacent toolbar')

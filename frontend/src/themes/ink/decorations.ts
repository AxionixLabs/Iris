export type InkRect={x:number;y:number;width:number;height:number;key?:string;protection?:'media'|'text'}
export type InkMountain={x:number;y:number;width:number;height:number;depth:number;phase:number;direction:number;bounds:InkRect}
export type InkRiver={center:number;bend:number;horizon:number;width:number}
export type InkBoat={kind:'sail'|'fishing';x:number;y:number;width:number;phase:number;direction:number;opacity:number}
export type InkPineKind='leaning'|'upright'
export type InkPineSlot={scale:number;offset:number;level:number}
export type InkPineSample={u:number;v:number;weight:number}
export type InkPineSilhouettes=Record<InkPineKind,InkPineSample[]>
export type InkLandscapePlan={seed:number;mountainVariant:number;mountains:InkMountain[];pineMask:number;pineKinds:InkPineKind[];pineSlots:InkPineSlot[];river:InkRiver;boats:InkBoat[]}
// Isolated silhouettes from the supplied reference, packed on a 1024x1600
// transparent atlas. Each scene adds one wash without neighboring fragments.
export const inkMountainSceneSlices=[
  [8,32,1008,256],
  [286,425,451,109],
  [215,712,593,175],
  [64,1010,896,219],
  [52,1288,919,304],
] as const
export function inkMountainSceneBounds(plan:InkLandscapePlan,width:number,height:number){
  const [x,y,w,h]=inkMountainSceneSlices[plan.mountainVariant]
  const brushWidth=Math.min(width*.82,height*.27*w/h),brushHeight=brushWidth*h/w
  const side=plan.mountains[2]?.direction??1
  // The last cutout ends in a cropped foreground cliff. Let it continue off
  // the right edge so its heavy rock face never floats in the open river.
  const left=plan.mountainVariant===inkMountainSceneSlices.length-1?
    Math.max(width*.52,width-brushWidth*.8):(width-brushWidth)/2+side*width*.07
  return {
    slice:[x/1024,y/1600,w/1024,h/1600] as [number,number,number,number],
    bounds:[left,height*(plan.river.horizon+.025)-brushHeight,brushWidth,brushHeight] as [number,number,number,number],
  }
}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))
export function inkRectDistance(x:number,y:number,r:InkRect){
  const radius=Math.min(20,r.width/4,r.height/4)
  const dx=Math.abs(x-r.x-r.width/2)-(r.width/2-radius),dy=Math.abs(y-r.y-r.height/2)-(r.height/2-radius)
  return Math.hypot(Math.max(dx,0),Math.max(dy,0))+Math.min(Math.max(dx,dy),0)-radius
}
const ordered=(rects:InkRect[])=>rects.slice().sort((a,b)=>a.x-b.x||a.y-b.y||a.width-b.width||a.height-b.height||(a.protection??'').localeCompare(b.protection??''))
export const inkGeometryKey=(w:number,h:number,panels:InkRect[],guards:InkRect[],seed:number)=>
  JSON.stringify([w,h,seed,...[panels,guards].map(list=>ordered(list).map(r=>[...[r.x,r.y,r.width,r.height].map(Math.round),r.protection??'']))])
const smoothUnion=(a:number,b:number)=>{const h=Math.max(30-Math.abs(a-b),0)/30;return Math.min(a,b)-h*h*7.5}

// Same geometry-to-distance-field pipeline as the coast. Union is evaluated
// globally, so adjoining cloud banks merge without tile borders or scallops.
export function buildInkField(width:number,height:number,panels:InkRect[],guards:InkRect[]){
  const columns=Math.ceil(width/8)+1,rows=Math.ceil(height/8)+1,pixels=new Uint8Array(columns*rows*3)
  const sorted=ordered(panels)
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const x=column/(columns-1)*width,y=row/(rows-1)*height
    let cloud=160,guard=160,clear=160
    // Keep a small shared overlap so adjacent clouds fuse without a seam;
    // the shader controls the visible wash radius separately.
    for(const rect of sorted)cloud=smoothUnion(cloud,inkRectDistance(x,y,rect)-7)
    for(const rect of guards){
      const distance=inkRectDistance(x,y,rect)
      guard=Math.min(guard,distance)
      if(rect.protection)clear=Math.min(clear,distance)
    }
    const i=(row*columns+column)*3
    pixels[i]=Math.round(clamp(.5+cloud/320,0,1)*255)
    pixels[i+1]=Math.round(clamp(.5+guard/320,0,1)*255)
    pixels[i+2]=Math.round(clamp(.5+clear/320,0,1)*255)
  }
  return {columns,rows,pixels}
}

export type InkField=ReturnType<typeof buildInkField>
// If layout changes during a transition, start at the field actually on screen.
// Resample at new sizes so interruption never jumps to a previous target field.
export function blendInkFields(from:InkField,to:InkField,amount:number):InkField{
  const pixels=new Uint8Array(to.pixels.length),t=clamp(amount,0,1)
  const read=(x:number,y:number,channel:number)=>{
    const sx=x/(to.columns-1)*(from.columns-1),sy=y/(to.rows-1)*(from.rows-1)
    const left=Math.floor(sx),top=Math.floor(sy),right=Math.min(left+1,from.columns-1),bottom=Math.min(top+1,from.rows-1)
    const a=from.pixels[(top*from.columns+left)*3+channel]*(1-(sx-left))+from.pixels[(top*from.columns+right)*3+channel]*(sx-left)
    const b=from.pixels[(bottom*from.columns+left)*3+channel]*(1-(sx-left))+from.pixels[(bottom*from.columns+right)*3+channel]*(sx-left)
    return a*(1-(sy-top))+b*(sy-top)
  }
  for(let y=0;y<to.rows;y++)for(let x=0;x<to.columns;x++)for(let channel=0;channel<3;channel++){
    const i=(y*to.columns+x)*3+channel
    pixels[i]=Math.round(read(x,y,channel)*(1-t)+to.pixels[i]*t)
  }
  return {columns:to.columns,rows:to.rows,pixels}
}

// Compose one landscape from actual occupied areas, with a broad river through
// the empty space. Stable slots let the renderer morph layouts without a reset.
export function planInkLandscape(width:number,height:number,panels:InkRect[],guards:InkRect[],seed:number,silhouettes?:InkPineSilhouettes):InkLandscapePlan{
  const empty={seed,mountainVariant:0,mountains:[],pineMask:0,pineKinds:[],pineSlots:[],river:{center:.52,bend:0,horizon:.61,width:.43},boats:[]}
  if(width<100||height<80)return empty
  let state=(Math.floor(seed*2147483646)+1)>>>0
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const bounds={x:-width*.2,y:-height*.1,width:width*1.4,height:height*1.3}
  const blockers=[...panels,...guards]
  const openness=(cx:number,cy:number,w:number,h:number)=>{
    let open=0
    for(let y=0;y<5;y++)for(let x=0;x<7;x++){
      const px=(cx+(x/6-.5)*w)*width,py=(cy+(y/4-.5)*h)*height
      const distance=blockers.reduce((min,r)=>Math.min(min,inkRectDistance(px,py,r)),160)
      open+=clamp((distance+8)/60,0,1)
    }
    return open/35
  }
  const left=openness(.15,.68,.26,.38),right=openness(.85,.68,.26,.38)
  const bank=right>=left?1:0,quiet=bank?right:left
  const bias=clamp((right-left)*.18,-.1,.1)
  const mountains:InkMountain[]=[
    {x:width*(.29+bias),y:height*(.56+left*.035),width:width*(.65+random()*.07),height:Math.min(height*(.2+left*.065),width*.32),depth:0,phase:random()*100,direction:0,bounds},
    {x:width*(.82+bias*.6),y:height*(.59+right*.045),width:width*(.49+random()*.06),height:Math.min(height*(.13+right*.05),width*.22),depth:.28,phase:random()*100,direction:0,bounds},
    {x:width*(bank?1.035-quiet*.04:-.035+quiet*.04),y:height*.84,width:width*(.32+quiet*.06),height:Math.min(height*(.28+quiet*.075),width*.39),depth:1,phase:random()*100,direction:bank?1:-1,bounds},
  ]
  const river={center:clamp(.51+bias*.6+(bank?-.035:.035),.4,.62),bend:(bank?-.07:.07)+bias*.4,horizon:.61+(1-(left+right)/2)*.035,width:.43}
  const primary:InkPineKind=random()<.5?'leaning':'upright'
  const pineKinds:InkPineKind[]=[primary,primary==='leaning'?'upright':'leaning']
  // Two ledges belong to this rock. Neither root nor scale is searched again
  // when a page changes; the small companion simply waits behind the mist.
  const pineSlots=[{scale:1,offset:-.18,level:0},{scale:primary==='leaning'?.62:.5,offset:primary==='leaning'?-.08:-.34,level:0}]
  const mountainVariant=Math.floor(random()*inkMountainSceneSlices.length)
  const plan=placeInkBasePine({seed,mountainVariant,mountains,pineMask:1,pineKinds,pineSlots,river,boats:[]},guards,width,height,silhouettes)
  return {...plan,boats:planInkBoats(width,height,plan.river,guards,seed)}
}

export function inkBoatPosition(boat:InkBoat,time:number){
  return {x:boat.x+Math.sin(time*.045+boat.phase)*boat.width*.24*boat.direction,y:boat.y+Math.sin(time*.31+boat.phase)*1.2}
}
// The whole drifting silhouette and its reflection are reserved, so a sail
// cannot drift into a field just because its hull happened to fit initially.
export function inkBoatFootprint(boat:InkBoat):InkRect{
  const h=boat.width*.6875,top=boat.kind==='sail'?.945:.66
  return {x:boat.x-boat.width*.75-5,y:boat.y-h*top-4,width:boat.width*1.5+10,height:h*top*1.7+20}
}
const overlaps=(a:InkRect,b:InkRect)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
export function planInkBoats(width:number,height:number,river:InkRiver,guards:InkRect[],seed:number,previous:InkBoat[]=[]):InkBoat[]{
  if(width<100||height<80)return []
  const boatScale=.8
  let state=(Math.floor(seed*2147483646)+93187)>>>0
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const first:InkBoat['kind']=random()<.5?'sail':'fishing',wantTwo=random()<.1
  const kinds:InkBoat['kind'][]=wantTwo?[first,first==='sail'?'fishing':'sail']:[first]
  const sorted=ordered(guards),boats:InkBoat[]=[]
  const inWater=(boat:InkBoat)=>{
    const depth=clamp((boat.y/height-river.horizon)/(1-river.horizon),0,1)
    const center=river.center+river.bend*Math.sin(depth*2.4),half=.13+(river.width-.13)*depth**.65
    return boat.y>height*(river.horizon+.08)&&Math.abs(boat.x/width-center)+(boat.width*.75+5)/width<half-.01
  }
  const fits=(boat:InkBoat)=>{
    const r=inkBoatFootprint(boat)
    return r.x>8&&r.x+r.width<width-8&&r.y>height*river.horizon&&r.y+r.height<height-20&&inWater(boat)&&
      sorted.every(g=>!overlaps(r,g))&&boats.every(b=>!overlaps(r,inkBoatFootprint(b)))
  }
  for(const [index,kind]of kinds.entries()){
    const phase=random()*Math.PI*2,direction=random()<.5?-1:1
    const old=previous.find(b=>b.kind===kind)
    const nominalWidth=clamp(width*(index===0?.105:.085),index===0?80:64,index===0?132:110)*boatScale
    if(old&&old.width>=nominalWidth-.01&&fits(old)){boats.push(old);continue}
    let selected:InkBoat|null=null
    for(const factor of [1,.78,.58]){
      const boatWidth=Math.max(46,clamp(width*(index===0?.105:.085),index===0?80:64,index===0?132:110)*factor)*boatScale
      let best=-Infinity
      for(const y of [.74,.81,.88,.92]){
        const depth=clamp((y-river.horizon)/(1-river.horizon),0,1)
        const center=river.center+river.bend*Math.sin(depth*2.4),half=.13+(river.width-.13)*depth**.65
        for(const offset of [0,-.32,.32,-.62,.62,-.82,.82]){
          const boat={kind,x:width*(center+half*offset),y:height*y,width:boatWidth,phase,direction,opacity:1}
          if(!fits(boat))continue
          const clearance=sorted.reduce((min,r)=>Math.min(min,inkRectDistance(boat.x,boat.y,r)),160)
          const score=clearance*.25-Math.abs(offset)*width*.025-Math.abs(y-(index===0?.85:.77))*height*(index===0?.08:.24)
          if(score>best){best=score;selected=boat}
        }
      }
      if(selected)break
    }
    if(selected)boats.push(selected)
    else if(index===0)boats.push({kind,x:width*river.center,y:height*.86,width:46*boatScale,phase,direction,opacity:1})
  }
  return boats
}

// This ledge profile is shared with the shader, so roots sit on the actual
// stone rim rather than an approximation of its rectangular bounds.
export function inkCliffRim(x:number,phase:number){
  return .1+Math.sin(x*14+phase)*.025+Math.sin(x*39+phase*1.7)*.012-.025*Math.exp(-(((x-.38)/.08)**2))
}
export function inkPineGeometry(plan:InkLandscapePlan,index:number){
  const m=plan.mountains[2],{scale,offset,level}=plan.pineSlots[index],upright=plan.pineKinds[index]==='upright'
  const width=clamp(m.width*.61,125,260)*scale*(upright?.48*180/148:1),height=width*(upright?230/180:.625)
  const originX=upright?.765:.98,originY=upright?.98:.52
  const rootX=m.x+m.direction*m.width*offset
  const rootY=m.y-m.height*.9+inkCliffRim(.56+offset/.78,m.phase+plan.seed*97)*m.height*1.18+3+level*m.height
  return {rootX,rootY,width,height,originX,originY,direction:m.direction}
}
export function inkPineFootprint(plan:InkLandscapePlan,index:number):InkRect{
  const p=inkPineGeometry(plan,index)
  return {x:p.rootX-(p.direction>0?p.originX:1-p.originX)*p.width,y:p.rootY-p.originY*p.height,width:p.width,height:p.height}
}
// A small analytical fallback supports authoring/tests before brush images are
// ready. Runtime decisions use samples of the actual transparent artwork.
const fallbackPines:InkPineSilhouettes={leaning:[],upright:[]}
for(const kind of ['leaning','upright'] as const)for(let y=0;y<30;y++)for(let x=0;x<32;x++){
  const u=(x+.5)/32,v=(y+.5)/30
  const ellipse=(cx:number,cy:number,rx:number,ry:number)=>((u-cx)/rx)**2+((v-cy)/ry)**2<1
  const ink=kind==='upright'?
    Math.abs(u-(.72+Math.sin(v*9)*.05))<.035||[.15,.34,.55,.72].some(cy=>ellipse(.57,cy,.34,.055)):
    Math.abs(v-(.52-.31*Math.sin((1-u)*2.4)))<.028||ellipse(.48,.29,.39,.085)||ellipse(.25,.57,.2,.09)
  if(ink)fallbackPines[kind].push({u,v,weight:1})
}
export function inkPineOcclusion(plan:InkLandscapePlan,index:number,guards:InkRect[],width:number,height:number,silhouettes:InkPineSilhouettes=fallbackPines){
  const p=inkPineGeometry(plan,index),samples=silhouettes[plan.pineKinds[index]]
  let blocked=0,total=0,clearance=Infinity
  for(const sample of samples){
    const x=p.rootX+(sample.u-p.originX)*p.width*p.direction,y=p.rootY+(sample.v-p.originY)*p.height
    if(x<0||x>width||y<0||y>height)continue
    const distance=guards.reduce((min,r)=>Math.min(min,inkRectDistance(x,y,r)),160)
    total+=sample.weight;if(distance<0)blocked+=sample.weight
    clearance=Math.min(clearance,distance)
  }
  const rootBlocked=guards.some(r=>inkRectDistance(p.rootX,p.rootY-3,r)<5)
  return {blocked:total?blocked/total:1,rootBlocked,clearance}
}
export function inkPineFits(plan:InkLandscapePlan,index:number,guards:InkRect[],width:number,height:number,silhouettes?:InkPineSilhouettes){
  const coverage=inkPineOcclusion(plan,index,guards,width,height,silhouettes)
  return coverage.blocked<.04&&!coverage.rootBlocked&&coverage.clearance>=12
}
export function placeInkBasePine(plan:InkLandscapePlan,guards:InkRect[],width:number,height:number,silhouettes?:InkPineSilhouettes):InkLandscapePlan{
  const bank=plan.mountains[2]
  // The main pine and its companion ledge are chosen once, before navigation.
  for(const scale of [1,.8,.62])for(const mirrored of [false,true])for(const dy of [0,height*.12,-height*.1]){
    const near={...bank,x:mirrored?width-bank.x:bank.x,y:bank.y+dy,direction:mirrored?-bank.direction:bank.direction}
    const slots=plan.pineSlots.map(slot=>({...slot,scale:slot.scale*scale}))
    const candidate={...plan,mountains:[...plan.mountains.slice(0,2),near],pineMask:1,pineSlots:slots,
      river:mirrored?{...plan.river,center:1-plan.river.center,bend:-plan.river.bend}:plan.river}
    if(inkPineFits(candidate,0,guards,width,height,silhouettes))return candidate
  }
  // A full media/overlay guard may cover the entire paper. Keep the baseline
  // in the plan; the protection field still prevents drawing over its content.
  return {...plan,pineMask:1}
}
export function continueInkLandscape(current:InkLandscapePlan,candidate:InkLandscapePlan,width:number,height:number,guards:InkRect[],settled:boolean,revealReady:boolean,silhouettes?:InkPineSilhouettes){
  const replace={plan:candidate,mode:'replace' as const}
  const m=current.mountains[2]
  if(!m||Math.abs(m.bounds.width-width*1.4)>1||Math.abs(m.bounds.height-height*1.3)>1)return replace
  if(!settled)return {plan:current,mode:'retain' as const}
  const coverage=inkPineOcclusion(current,1,guards,width,height,silhouettes)
  if((current.pineMask&2)&&(coverage.blocked>.42||coverage.rootBlocked))
    return {plan:{...current,pineMask:1},mode:'prune' as const}
  if(!(current.pineMask&2)&&revealReady&&inkPineFits(current,1,guards,width,height,silhouettes))
    return {plan:{...current,pineMask:3},mode:'add' as const}
  return {plan:current,mode:'retain' as const}
}

export type InkCompanionPaint={opacity:number;reveal:number;mist:number}
export function paintInkCompanion(from:InkCompanionPaint,visible:boolean,progress:number):InkCompanionPaint{
  const t=clamp(progress,0,1),smooth=(v:number)=>{const x=clamp(v,0,1);return x*x*(3-2*x)}
  if(t===0)return from
  if(t===1)return {opacity:visible?1:0,reveal:visible?1:from.reveal,mist:0}
  const stroke=smooth((t-(visible?.12:.25))/(visible?.88:.75))
  const mist=(from.mist+(.6-from.mist)*smooth(t/.18))*(1-smooth((t-.25)/.75))
  return {opacity:from.opacity+((visible?1:0)-from.opacity)*stroke,reveal:visible?from.reveal+(1-from.reveal)*stroke:from.reveal,mist}
}

export function blendInkLandscape(from:InkLandscapePlan,to:InkLandscapePlan,amount:number):InkLandscapePlan{
  const t=clamp(amount,0,1),mix=(a:number,b:number)=>a+(b-a)*t
  if(t===1)return to
  return {
    seed:to.seed,
    mountainVariant:to.mountainVariant,
    // Mountains are painted at their destination. The renderer preserves and
    // erases the visible old strokes; geometry never slides across the river.
    mountains:to.mountains,
    pineMask:to.pineMask,
    pineKinds:to.pineKinds,
    pineSlots:to.pineSlots,
    river:{center:mix(from.river.center,to.river.center),bend:mix(from.river.bend,to.river.bend),horizon:mix(from.river.horizon,to.river.horizon),width:mix(from.river.width,to.river.width)},
    boats:([...new Set([...to.boats,...from.boats].map(b=>b.kind))] as InkBoat['kind'][]).map(kind=>{
      const a=from.boats.find(b=>b.kind===kind),b=to.boats.find(b=>b.kind===kind)
      if(!a)return {...b!,opacity:b!.opacity*t}
      if(!b)return {...a,opacity:a.opacity*(1-t)}
      return {...b,x:mix(a.x,b.x),y:mix(a.y,b.y),width:mix(a.width,b.width),opacity:mix(a.opacity,b.opacity)}
    }),
  }
}

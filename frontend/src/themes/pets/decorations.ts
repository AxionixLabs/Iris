export type Rect={x:number;y:number;width:number;height:number}
export type PetKind='cat'|'dog'|'penguin'|'panda'
export type PetPlacement=Rect&{kind:PetKind;key:string;flip:boolean;pose?:'sit'|'peek';anchor?:string}
export type PetSpace=Rect&{key:string}
export const intersects=(a:Rect,b:Rect,gap=0)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y
export function hash(value:string){let h=2166136261;for(const c of value)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0}
export function cast(seed:number):PetKind[]{
  const primary:PetKind=seed%2?'cat':'dog',out:PetKind[]=[primary]
  if(hash(seed+':companion')%100<55)out.push(primary==='cat'?'dog':'cat')
  if(hash(seed+':penguin')%100<35)out.push('penguin')
  if(hash(seed+':panda')%100<20)out.push('panda')
  return out
}
const ratios:Record<PetKind,number>={cat:165/158,dog:201/181,penguin:197/246,panda:195/224}
// Full visual envelopes include shadow, ground and breathing/response movement.
// Never force a mascot over protected content when the viewport has no room.
export function arrangePets(spaces:PetSpace[],guards:Rect[],seed:number,previous:PetPlacement[]=[]):PetPlacement[]{
  const chosen:PetPlacement[]=[]
  for(const [index,kind] of cast(seed).entries()){
    const candidates:PetPlacement[]=[]
    for(const space of spaces){
      for(const size of index===0?[144,112,86,64]:[118,92]){
        const width=Math.round(size*ratios[kind])+24,height=size+28
        if(space.width<width+12||space.height<height+12)continue
        for(let y=space.y+space.height-height-6;y>=space.y+6;y-=24){
          for(let x=space.x+6;x+width<=space.x+space.width-6;x+=24){
            const rect={x,y,width,height}
            if(guards.some(g=>intersects(rect,g,8))||chosen.some(g=>intersects(rect,g,22)))continue
            candidates.push({...rect,kind,key:kind,flip:(hash(seed+kind)%2)===0})
          }
        }
        if(candidates.length)break
      }
    }
    const old=previous.find(p=>p.kind===kind)
    if(old&&spaces.some(s=>old.x>=s.x&&old.y>=s.y&&old.x+old.width<=s.x+s.width&&old.y+old.height<=s.y+s.height)&&!guards.some(g=>intersects(old,g,8))&&!chosen.some(g=>intersects(old,g,22))){chosen.push(old);continue}
    candidates.sort((a,b)=>b.height-a.height||(b.y+b.height)-(a.y+a.height)||hash(seed+':'+a.x+':'+a.y)-hash(seed+':'+b.x+':'+b.y))
    if(candidates[0])chosen.push(candidates[0])
  }
  return chosen
}

export type PetEdge=Rect&{key:string}
export function anchorPeeker(pets:PetPlacement[],edges:PetEdge[],guards:Rect[]):PetPlacement[]{
  const index=pets.findIndex(p=>p.kind==='dog');if(index<0)return pets
  for(const edge of [...edges].sort((a,b)=>a.key.localeCompare(b.key))){
    for(const height of [104,82]){
      const width=Math.round((height-16)*184/158)+20
      if(edge.width<width+16||edge.height<height+16)continue
      for(const y of [edge.y+8,edge.y+edge.height-height-8])for(let x=edge.x+edge.width-width-8;x>=edge.x+8;x-=24){
        const candidate={x,y,width,height}
        if(guards.some(g=>intersects(candidate,g,8))||pets.some((p,i)=>i!==index&&intersects(candidate,p,22)))continue
        return pets.map((p,i)=>i===index?{...p,...candidate,pose:'peek',anchor:edge.key}:p)
      }
    }
  }
  return pets
}
// A continuous floor is permitted only inside a genuinely empty bottom band.
export function groundBands(spaces:PetSpace[],guards:Rect[]):PetSpace[]{
  return spaces.flatMap(space=>{
    const bottom=space.y+space.height-14,top=Math.max(space.y,bottom-170)
    const band={x:space.x+6,y:top,width:space.width-12,height:bottom-top-4}
    if(band.width<80||band.height<44)return []
    const occupied=guards.filter(g=>intersects(band,g,10))
    const safeTop=Math.max(top,...occupied.map(g=>g.y+g.height+10))
    return bottom-safeTop>=44?[{...band,y:safeTop,height:bottom-safeTop-4,key:space.key}]:[]
  })
}

export type PetRoute={key:string;envelope:Rect;left:number;right:number;phase:number;axis?:'horizontal'|'vertical'}
export type PetActivity='walk'|'ball'|'sleep'|'idle'
export type PetFrame=PetPlacement&{activity:PetActivity;progress:number;direction:number;envelope:Rect;ballX?:number;ballY?:number}
// Reserve the WHOLE corridor including sprite, ball and shadows. Corridors cannot cross.
export function planRoutes(pets:PetPlacement[],spaces:PetSpace[],guards:Rect[],seed:number):PetRoute[]{
  const routes:PetRoute[]=[]
  for(const p of pets){
    const space=spaces.find(s=>p.x>=s.x&&p.y>=s.y&&p.x+p.width<=s.x+s.width&&p.y+p.height<=s.y+s.height)
    let left=p.x,right=p.x
    const obstacles=[...guards,...pets.filter(q=>q!==p),...routes.map(r=>r.envelope)]
    if(space&&!p.pose){
      const safe=(x:number,w:number)=>!obstacles.some(g=>intersects({x,y:p.y,width:w,height:p.height},g,10))
      for(let x=p.x-16;x>=Math.max(space.x+8,p.x-280);x-=16){if(!safe(x,right+p.width-x))break;left=x}
      for(let x=p.x+16;x+p.width<=Math.min(space.x+space.width-8,p.x+p.width+280);x+=16){if(!safe(left,x+p.width-left))break;right=x}
    }
    let envelope:Rect={x:left,y:p.y,width:right-left+p.width,height:p.height},axis:'horizontal'|'vertical'='horizontal'
    if(space&&!p.pose&&right-left<64){
      let top=p.y,bottom=p.y
      for(let y=p.y-16;y>=Math.max(space.y+8,p.y-240);y-=16){if(obstacles.some(g=>intersects({x:p.x,y,width:p.width,height:bottom+p.height-y},g,10)))break;top=y}
      for(let y=p.y+16;y+p.height<=Math.min(space.y+space.height-8,p.y+p.height+240);y+=16){if(obstacles.some(g=>intersects({x:p.x,y:top,width:p.width,height:y+p.height-top},g,10)))break;bottom=y}
      if(bottom-top>right-left){axis='vertical';left=top;right=bottom;envelope={x:p.x,y:top,width:p.width,height:bottom-top+p.height}}
    }
    routes.push({key:p.key,left,right,envelope,axis,phase:hash(seed+':activity:'+p.key)%5000})
  }
  return routes
}
export function activityFrame(pet:PetPlacement,route:PetRoute,time:number,motion:boolean):PetFrame{
  const distance=route.right-route.left
  if(!motion||pet.pose)return {...pet,activity:'idle',progress:0,direction:0,envelope:route.envelope}
  // 42 second routine: patrol, chase a ball, then curl up. Slow constant-duration bouts.
  const cycle=(time+route.phase)%42000
  const activity:PetActivity=cycle<18000?'walk':cycle<30000?'ball':'sleep'
  const progress=activity==='walk'?cycle/18000:activity==='ball'?(cycle-18000)/12000:(cycle-30000)/12000
  const wave=activity==='walk'?(1-Math.cos(progress*Math.PI*2))/2:0
  const vertical=route.axis==='vertical'
  const x=vertical?pet.x:route.left+distance*wave,y=vertical?route.left+distance*wave:pet.y
  const direction=activity==='walk'?(progress<.5?1:-1):1
  // Limited rooms still show a small head/breathing response and sleeping, never invent a path.
  const frame:PetFrame={...pet,x,y,flip:direction>0,activity:activity==='walk'&&distance<32?'idle':activity,progress,direction,envelope:route.envelope}
  if(activity==='ball'&&distance>=64&&!vertical){
    const travel=Math.max(0,distance-32),bounce=Math.abs(Math.sin(progress*Math.PI*5))
    frame.x=route.left+travel*(1-Math.cos(progress*Math.PI*4))*.5
    frame.ballX=Math.min(route.envelope.x+route.envelope.width-10,frame.x+pet.width-7+14*bounce)
    frame.ballY=pet.y+pet.height-13-15*bounce
  }else if(activity==='ball'&&vertical&&distance>=64){
    const travel=Math.max(0,distance-24),bounce=Math.abs(Math.sin(progress*Math.PI*5))
    frame.y=route.left+travel*(1-Math.cos(progress*Math.PI*4))*.5
    frame.ballX=pet.x+pet.width/2+Math.sin(progress*Math.PI*4)*10
    frame.ballY=Math.min(route.envelope.y+route.envelope.height-10,frame.y+pet.height-9+8*bounce)
  }else if(activity==='ball')frame.activity='idle'
  return frame
}

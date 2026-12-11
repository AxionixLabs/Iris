export type KittyRect = {left:number;top:number;width:number;height:number}
export type KittyPlacement = KittyRect & {key:string;kind:'nest'|'nap'}

export function overlaps(first:KittyRect,second:KittyRect,gap=8){
  return first.left<second.left+second.width+gap&&first.left+first.width+gap>second.left&&
    first.top<second.top+second.height+gap&&first.top+first.height+gap>second.top
}

const napWidth=132
const napHeight=78

export function placeKitties(sidebar:KittyRect|null,panels:(KittyRect&{key:string})[],guards:KittyRect[],viewport:KittyRect,floorGuards:KittyRect[]=guards):KittyPlacement[]{
  const result:KittyPlacement[]=[]
  const fits=(rect:KittyRect,area:KittyRect)=>rect.left>=area.left&&rect.top>=area.top&&
    rect.left+rect.width<=area.left+area.width&&rect.top+rect.height<=area.top+area.height
  const clear=(rect:KittyRect,gap=8,list=guards)=>list.every(guard=>!overlaps(rect,guard,gap))&&result.every(placed=>!overlaps(rect,placed,24))
  if(sidebar&&sidebar.width>=120&&sidebar.height>=200){
    const width=Math.min(168,sidebar.width-24),height=width*1.12
    const nest:KittyPlacement={key:'sidebar-nest',kind:'nest',left:sidebar.left+(sidebar.width-width)/2,top:sidebar.top+sidebar.height-height-24,width,height}
    if(fits(nest,sidebar)&&clear(nest))result.push(nest)
  }
  const nap=(key:string,left:number,top:number,area:KittyRect,gap=8,list=guards)=>{
    const rect:KittyPlacement={key,kind:'nap',left,top,width:napWidth,height:napHeight}
    if(fits(rect,area)&&fits(rect,viewport)&&clear(rect,gap,list))result.push(rect)
    return result.some(placed=>placed.kind==='nap')
  }
  for(const panel of panels){
    if(result.some(placed=>placed.kind==='nap'))break
    if(panel.width<200||panel.height<112)continue
    for(const top of [panel.top+panel.height-90,panel.top+12]){
      if(nap(panel.key,panel.left+panel.width-148,top,panel))break
    }
  }
  if(!result.some(placed=>placed.kind==='nap')&&viewport.width>=napWidth+48&&viewport.height>=napHeight+48){
    const floor=viewport.top+viewport.height-napHeight-24
    const spots:[string,number,number][]=[
      ['main-floor-right',viewport.left+viewport.width-napWidth-24,floor],
      ['main-floor-left',viewport.left+24,floor],
      ['main-floor-center',viewport.left+(viewport.width-napWidth)/2,floor]
    ]
    for(const [key,left,top] of spots)if(nap(key,left,top,viewport,2,floorGuards))break
  }
  if(!result.some(placed=>placed.kind==='nap')&&panels.length===0&&viewport.height>=napHeight+160){
    nap('main-empty',(viewport.width-napWidth)/2+viewport.left,viewport.top+viewport.height*.58,viewport,2,floorGuards)
  }
  return result
}
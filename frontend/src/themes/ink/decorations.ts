export type InkRect={x:number;y:number;width:number;height:number;key?:string}
export type InkMountain={x:number;y:number;width:number;height:number;depth:number;phase:number;bounds:InkRect}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))
export function inkRectDistance(x:number,y:number,r:InkRect){
  const radius=Math.min(20,r.width/4,r.height/4)
  const dx=Math.abs(x-r.x-r.width/2)-(r.width/2-radius),dy=Math.abs(y-r.y-r.height/2)-(r.height/2-radius)
  return Math.hypot(Math.max(dx,0),Math.max(dy,0))+Math.min(Math.max(dx,dy),0)-radius
}
const ordered=(rects:InkRect[])=>rects.slice().sort((a,b)=>a.x-b.x||a.y-b.y||a.width-b.width||a.height-b.height)
export const inkGeometryKey=(w:number,h:number,panels:InkRect[],guards:InkRect[],seed:number)=>
  JSON.stringify([w,h,seed,...[panels,guards].map(list=>ordered(list).map(r=>[r.x,r.y,r.width,r.height].map(Math.round)))])
const smoothUnion=(a:number,b:number)=>{const h=Math.max(30-Math.abs(a-b),0)/30;return Math.min(a,b)-h*h*7.5}

// Same geometry-to-distance-field pipeline as the coast. Union is evaluated
// globally, so adjoining cloud banks merge without tile borders or scallops.
export function buildInkField(width:number,height:number,panels:InkRect[],guards:InkRect[]){
  const columns=Math.ceil(width/8)+1,rows=Math.ceil(height/8)+1,pixels=new Uint8Array(columns*rows*2)
  const sorted=ordered(panels)
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const x=column/(columns-1)*width,y=row/(rows-1)*height
    let cloud=160,guard=160
    // Keep a small shared overlap so adjacent clouds fuse without a seam;
    // the shader controls the visible wash radius separately.
    for(const rect of sorted)cloud=smoothUnion(cloud,inkRectDistance(x,y,rect)-7)
    for(const rect of guards)guard=Math.min(guard,inkRectDistance(x,y,rect))
    const i=(row*columns+column)*2
    pixels[i]=Math.round(clamp(.5+cloud/320,0,1)*255)
    pixels[i+1]=Math.round(clamp(.5+guard/320,0,1)*255)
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
    const a=from.pixels[(top*from.columns+left)*2+channel]*(1-(sx-left))+from.pixels[(top*from.columns+right)*2+channel]*(sx-left)
    const b=from.pixels[(bottom*from.columns+left)*2+channel]*(1-(sx-left))+from.pixels[(bottom*from.columns+right)*2+channel]*(sx-left)
    return a*(1-(sy-top))+b*(sy-top)
  }
  for(let y=0;y<to.rows;y++)for(let x=0;x<to.columns;x++)for(let channel=0;channel<2;channel++){
    const i=(y*to.columns+x)*2+channel
    pixels[i]=Math.round(read(x,y,channel)*(1-t)+to.pixels[i]*t)
  }
  return {columns:to.columns,rows:to.rows,pixels}
}

// One scroll-painting spans the entire shell. UI geometry affects the mist
// field only; navigation cannot split or randomly regenerate the mountains.
export function planInkMountains(width:number,height:number,seed:number):InkMountain[]{
  if(width<100||height<80)return []
  let state=(Math.floor(seed*2147483646)+1)>>>0
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const bounds={x:-width*.2,y:-height*.1,width:width*1.4,height:height*1.3}
  const mountains:InkMountain[]=[]
  for(let depth=0;depth<3;depth++)for(let group=0;group<2;group++)mountains.push({
    x:width*(group*.51+.19+random()*.16),y:height*(.53+depth*.17+random()*.035),
    width:width*(.91+random()*.26),height:Math.min(height*(.22+random()*.075),width*.36),
    depth:depth/2,phase:random()*100,bounds,
  })
  return mountains
}

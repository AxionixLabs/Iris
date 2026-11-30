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
    for(const rect of sorted)cloud=smoothUnion(cloud,inkRectDistance(x,y,rect)-7)
    for(const rect of guards)guard=Math.min(guard,inkRectDistance(x,y,rect))
    const i=(row*columns+column)*2
    pixels[i]=Math.round(clamp(.5+cloud/320,0,1)*255)
    pixels[i+1]=Math.round(clamp(.5+guard/320,0,1)*255)
  }
  return {columns,rows,pixels}
}

// Maximal empty rectangles form adaptive compositions in the actual gaps.
// The seed is stable for a scene; resizing/reordering never introduces Math.random.
export function planInkMountains(width:number,height:number,panels:InkRect[],guards:InkRect[],seed:number):InkMountain[]{
  if(width<100||height<80)return []
  let state=(Math.floor(seed*2147483646)+1)>>>0
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const step=20,columns=Math.ceil(width/step),rows=Math.ceil(height/step),cells=new Uint8Array(columns*rows)
  const blockers=[...panels,...guards]
  for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
    const px=(x+.5)*step,py=(y+.5)*step
    cells[y*columns+x]=px<width-10&&py<height-10&&blockers.every(r=>inkRectDistance(px,py,r)>24)?1:0
  }
  const mountains:InkMountain[]=[]
  for(let group=0;group<3;group++){
    let best={x:0,y:0,w:0,h:0,area:0}
    const heights=new Array<number>(columns).fill(0)
    for(let y=0;y<rows;y++){
      for(let x=0;x<columns;x++)heights[x]=cells[y*columns+x]?heights[x]+1:0
      const stack:number[]=[]
      for(let x=0;x<=columns;x++){
        while(stack.length&&heights[stack[stack.length-1]]>(x===columns?0:heights[x])){
          const top=stack.pop()!,h=heights[top],left=stack.length?stack[stack.length-1]+1:0,w=x-left,area=w*h
          if(w>=5&&h>=4&&area>best.area)best={x:left,y:y-h+1,w,h,area}
        }
        stack.push(x)
      }
    }
    if(best.area<28)break
    const bounds={x:best.x*step+5,y:best.y*step+5,width:Math.min(width-10,(best.x+best.w)*step)-best.x*step-10,height:Math.min(height-10,(best.y+best.h)*step)-best.y*step-10}
    for(let depth=0;depth<3;depth++)mountains.push({
      x:bounds.x+bounds.width*(.24+random()*.5),y:bounds.y+bounds.height*(.55+depth*.13),
      width:bounds.width*(.64+random()*.28),height:Math.min(bounds.height*(.35+random()*.14),bounds.width*.45),
      depth:depth/2,phase:random()*100,bounds,
    })
    for(let y=best.y;y<best.y+best.h;y++)for(let x=best.x;x<best.x+best.w;x++)cells[y*columns+x]=0
  }
  return mountains
}

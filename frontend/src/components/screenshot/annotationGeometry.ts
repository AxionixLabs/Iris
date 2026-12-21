import type {Annotation,Point,Selection} from '../../domain/types'

const drawRoundedRect = (ctx:CanvasRenderingContext2D, x:number, y:number, w:number, h:number, radius:number) => {
  const left = Math.min(x, x + w)
  const top = Math.min(y, y + h)
  const right = Math.max(x, x + w)
  const bottom = Math.max(y, y + h)
  const r = Math.min(radius, (right - left) / 2, (bottom - top) / 2)
  ctx.beginPath()
  ctx.moveTo(left + r, top)
  ctx.lineTo(right - r, top)
  ctx.quadraticCurveTo(right, top, right, top + r)
  ctx.lineTo(right, bottom - r)
  ctx.quadraticCurveTo(right, bottom, right - r, bottom)
  ctx.lineTo(left + r, bottom)
  ctx.quadraticCurveTo(left, bottom, left, bottom - r)
  ctx.lineTo(left, top + r)
  ctx.quadraticCurveTo(left, top, left + r, top)
  ctx.closePath()
  ctx.stroke()
}
function arrowWings(a:Annotation,width:number) {
  const tip=endPoint(a)
  const length=Math.max(10,width*4)
  return [-1,1].map(sign=>{
    const angle=Math.atan2(a.h,a.w)+sign*Math.PI/6
    return {x:tip.x-length*Math.cos(angle),y:tip.y-length*Math.sin(angle)}
  })
}

const drawArrow = (ctx:CanvasRenderingContext2D,a:Annotation) => {
  const tip=endPoint(a)
  ctx.beginPath()
  ctx.moveTo(a.x,a.y)
  ctx.lineTo(tip.x,tip.y)
  for(const wing of arrowWings(a,ctx.lineWidth)) {
    ctx.moveTo(tip.x,tip.y)
    ctx.lineTo(wing.x,wing.y)
  }
  ctx.stroke()
}
const wrapText = (ctx:CanvasRenderingContext2D, text:string, maxWidth:number) => {
  const lines:string[] = []
  const safeWidth = Number.isFinite(maxWidth) ? Math.max(1, maxWidth) : Number.POSITIVE_INFINITY
  text.split('\n').forEach(paragraph => {
    if (!paragraph) {
      lines.push('')
      return
    }
    let line = ''
    Array.from(paragraph).forEach(character => {
      const candidate = line + character
      if (line && ctx.measureText(candidate).width > safeWidth) {
        lines.push(line)
        line = character
      } else {
        line = candidate
      }
    })
    lines.push(line)
  })
  return lines
}
export const drawAnnotation = (ctx:CanvasRenderingContext2D, annotation:Annotation, maxTextWidth=Number.POSITIVE_INFINITY, imageWidth=ctx.canvas.width) => {
  ctx.strokeStyle = annotation.color
  ctx.fillStyle = annotation.color
  ctx.lineWidth = annotation.width || Math.max(3, Math.round(imageWidth / 480))
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (annotation.type === 'rect') drawRoundedRect(ctx, annotation.x, annotation.y, annotation.w, annotation.h, 8)
  if (annotation.type === 'arrow') drawArrow(ctx,annotation)
  if (annotation.type === 'pen') {
    const points = annotation.points || []
    if (points.length > 1) {
      ctx.beginPath()
      ctx.moveTo(points[0].x, points[0].y)
      points.slice(1).forEach(point => ctx.lineTo(point.x, point.y))
      ctx.stroke()
    }
  }
  if (annotation.type === 'text') {
    const fontSize = Math.max(12, annotation.fontSize || Math.max(22, Math.round(imageWidth / 68)))
    ctx.font = `${fontSize}px sans-serif`
    ctx.textBaseline = 'top'
    const lines = wrapText(ctx, annotation.text || '', maxTextWidth)
    lines.forEach((line,index)=>ctx.fillText(line,annotation.x,annotation.y+index*Math.round(fontSize*1.25)))
    ctx.textBaseline = 'alphabetic'
  }
}

export const handlePositions = (box:Selection) => ({nw:{x:box.x,y:box.y},n:{x:box.x+box.w/2,y:box.y},ne:{x:box.x+box.w,y:box.y},w:{x:box.x,y:box.y+box.h/2},e:{x:box.x+box.w,y:box.y+box.h/2},sw:{x:box.x,y:box.y+box.h},s:{x:box.x+box.w/2,y:box.y+box.h},se:{x:box.x+box.w,y:box.y+box.h}})

const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
const endPoint=(a:Annotation)=>({x:a.x+a.w,y:a.y+a.h})

export function annotationBounds(a:Annotation,area:Selection,ctx:CanvasRenderingContext2D):Selection {
  if(a.type==='text') {
    const size=a.fontSize||Math.max(22,Math.round(ctx.canvas.width/68))
    ctx.save()
    ctx.font=String(size)+'px sans-serif'
    const lines=wrapText(ctx,a.text||'',area.x+area.w-a.x)
    const width=lines.reduce((w,line)=>Math.max(w,ctx.measureText(line).width),0)
    ctx.restore()
    return {x:a.x,y:a.y,w:width,h:lines.length*Math.round(size*1.25)}
  }
  let left=a.x,top=a.y,right=a.x,bottom=a.y
  for(const p of a.type==='pen'?a.points||[]:[endPoint(a)]) {
    left=Math.min(left,p.x);top=Math.min(top,p.y)
    right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
  }
  return {x:left,y:top,w:right-left,h:bottom-top}
}

export function annotationHandles(a:Annotation,bounds:Selection):Record<string,Point> {
  if(a.type==='arrow') return {start:{x:a.x,y:a.y},end:endPoint(a)}
  return a.type==='rect'?handlePositions(bounds):{}
}

function distance(p:Point,a:Point,b:Point) {
  const x=b.x-a.x,y=b.y-a.y
  const t=clamp(((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1),0,1)
  return Math.hypot(p.x-a.x-t*x,p.y-a.y-t*y)
}

function touches(a:Annotation,p:Point,area:Selection,ctx:CanvasRenderingContext2D,tolerance:number) {
  const radius=tolerance+(a.width||4)/2
  if(a.type==='pen') return a.points?.some((point,i,path)=>i>0&&distance(p,path[i-1],point)<=radius)
  if(a.type==='arrow') {
    const tip=endPoint(a)
    if(distance(p,a,tip)<=radius) return true
    return arrowWings(a,a.width||4).some(wing=>distance(p,tip,wing)<=radius)
  }
  const {x,y,w,h}=annotationBounds(a,area,ctx)
  const edge=Math.min(p.x-x,x+w-p.x,p.y-y,y+h-p.y)
  return edge>=-radius&&(a.type==='text'||edge<=radius)
}

export function hitAnnotation(items:Annotation[],selected:number,p:Point,area:Selection,ctx:CanvasRenderingContext2D,scale:number) {
  const active=items[selected]
  if(active&&(active.type==='arrow'||active.type==='rect')) {
    const handles=annotationHandles(active,annotationBounds(active,area,ctx))
    let nearest=9*scale,handle=''
    for(const [key,point] of Object.entries(handles)) {
      const d=Math.hypot(point.x-p.x,point.y-p.y)
      if(d<nearest) {nearest=d;handle=key}
    }
    if(handle) return {index:selected,handle}
  }
  if(p.x<area.x||p.x>area.x+area.w||p.y<area.y||p.y>area.y+area.h) return null
  for(let i=items.length-1;i>=0;i--) {
    if(touches(items[i],p,area,ctx,5*scale)) return {index:i,handle:''}
  }
  return null
}

export type AnnotationDrag = {
  index:number; handle:string; origin:Point; original:Annotation; bounds:Selection; area:Selection
}

export function transformAnnotation(drag:AnnotationDrag,p:Point):Annotation {
  const {original:a,handle,origin,bounds:b,area}=drag
  const right=area.x+area.w,bottom=area.y+area.h
  const dx=p.x-origin.x,dy=p.y-origin.y
  if(!dx&&!dy) return a
  if(!handle) {
    const x=clamp(dx,Math.min(0,area.x-b.x),Math.max(0,right-b.x-b.w))
    const y=clamp(dy,Math.min(0,area.y-b.y),Math.max(0,bottom-b.y-b.h))
    const move=(point:Point)=>({x:point.x+x,y:point.y+y})
    const moved={...a,...move(a)}
    if(a.points) moved.points=a.points.map(move)
    return moved
  }
  if(a.type==='arrow') {
    const tip=endPoint(a)
    const start=handle==='start'
    const shift=(point:Point)=>({x:clamp(point.x+dx,area.x,right),y:clamp(point.y+dy,area.y,bottom)})
    const from=start?shift(a):a,to=start?tip:shift(tip)
    const w=to.x-from.x,h=to.y-from.y
    return Math.hypot(w,h)<4?a:{...a,x:from.x,y:from.y,w,h}
  }
  const x=handle.includes('w')?clamp(b.x+dx,area.x,b.x+b.w-4):b.x
  const y=handle.includes('n')?clamp(b.y+dy,area.y,b.y+b.h-4):b.y
  const x2=handle.includes('e')?clamp(b.x+b.w+dx,x+4,right):b.x+b.w
  const y2=handle.includes('s')?clamp(b.y+b.h+dy,y+4,bottom):b.y+b.h
  return {...a,x,y,w:x2-x,h:y2-y}
}

import type {Annotation, Selection} from '../domain/types'

// Use originals plus editable annotations for both the active shot and history.
export function renderScreenshot(image:HTMLImageElement, selection:Selection, outputAnnotations:Annotation[], draft:Annotation|null = null) {
    const output=document.createElement('canvas'); output.width=Math.max(1,Math.round(selection.w)); output.height=Math.max(1,Math.round(selection.h))
    const ctx=output.getContext('2d'); if(!ctx)return ''
    ctx.drawImage(image,selection.x,selection.y,selection.w,selection.h,0,0,output.width,output.height)
    const drawRoundedRect=(x:number,y:number,w:number,h:number,radius:number)=>{const left=Math.min(x,x+w),top=Math.min(y,y+h),right=Math.max(x,x+w),bottom=Math.max(y,y+h),r=Math.min(radius,(right-left)/2,(bottom-top)/2);ctx.beginPath();ctx.moveTo(left+r,top);ctx.lineTo(right-r,top);ctx.quadraticCurveTo(right,top,right,top+r);ctx.lineTo(right,bottom-r);ctx.quadraticCurveTo(right,bottom,right-r,bottom);ctx.lineTo(left+r,bottom);ctx.quadraticCurveTo(left,bottom,left,bottom-r);ctx.lineTo(left,top+r);ctx.quadraticCurveTo(left,top,left+r,top);ctx.closePath();ctx.stroke()}
    const drawArrow=(x:number,y:number,w:number,h:number)=>{const endX=x+w,endY=y+h,angle=Math.atan2(h,w),head=Math.max(10,(ctx.lineWidth||3)*4);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(endX,endY);ctx.moveTo(endX,endY);ctx.lineTo(endX-head*Math.cos(angle-Math.PI/6),endY-head*Math.sin(angle-Math.PI/6));ctx.moveTo(endX,endY);ctx.lineTo(endX-head*Math.cos(angle+Math.PI/6),endY-head*Math.sin(angle+Math.PI/6));ctx.stroke()}
    const drawWrappedText=(text:string,x:number,y:number,fontSize:number,maxWidth:number) => {const lines:string[]=[];const safeWidth=Math.max(1,maxWidth);text.split('\n').forEach(paragraph=>{if(!paragraph){lines.push('');return}let line='';Array.from(paragraph).forEach(character=>{const candidate=line+character;if(line&&ctx.measureText(candidate).width>safeWidth){lines.push(line);line=character}else line=candidate});lines.push(line)});const lineHeight=Math.round(fontSize*1.25);lines.forEach((line,index)=>ctx.fillText(line,x,y+index*lineHeight))}
    const draw=(annotation:Annotation) => {
      ctx.strokeStyle=annotation.color;ctx.fillStyle=annotation.color;ctx.lineWidth=annotation.width||Math.max(3,Math.round(image.naturalWidth/480));ctx.lineCap='round';ctx.lineJoin='round'
      if(annotation.type==='rect')drawRoundedRect(annotation.x-selection.x,annotation.y-selection.y,annotation.w,annotation.h,8)
      if(annotation.type==='arrow')drawArrow(annotation.x-selection.x,annotation.y-selection.y,annotation.w,annotation.h)
      if(annotation.type==='pen'){const points=annotation.points||[];if(points.length>1){ctx.beginPath();ctx.moveTo(points[0].x-selection.x,points[0].y-selection.y);points.slice(1).forEach(point=>ctx.lineTo(point.x-selection.x,point.y-selection.y));ctx.stroke()}}
      if(annotation.type==='text'){const fontSize=Math.max(12,annotation.fontSize||Math.max(22,Math.round(image.naturalWidth/68)));ctx.font=`${fontSize}px sans-serif`;ctx.textBaseline='top';drawWrappedText(annotation.text||'',annotation.x-selection.x,annotation.y-selection.y,fontSize,output.width-(annotation.x-selection.x));ctx.textBaseline='alphabetic'}
    }
    outputAnnotations.forEach(draw); if(draft)draw(draft)
    return output.toDataURL('image/png')
}

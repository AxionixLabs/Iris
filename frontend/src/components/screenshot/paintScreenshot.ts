import type {Annotation, Selection} from '../../domain/types'
import {drawAnnotation} from './annotationGeometry'

export type PaintedFrame = {
  image:HTMLImageElement
  canvas:HTMLCanvasElement
  dim:string
  selection:Selection|null
}

export function paintScreenshot(ctx:CanvasRenderingContext2D, image:HTMLImageElement,
  selection:Selection|null, annotations:readonly Annotation[], draft:Annotation|null,
  previous:PaintedFrame|null):PaintedFrame|null {
  const canvas = ctx.canvas
  const dim = getComputedStyle(canvas).getPropertyValue('--df-capture-dim').trim() || 'transparent'
  const resized = canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight
  if (canvas.width !== image.naturalWidth) canvas.width = image.naturalWidth
  if (canvas.height !== image.naturalHeight) canvas.height = image.naturalHeight

  // 选区外的遮罩保持不变。移动和缩放时只恢复上次的选区，向外取整覆盖亚像素边缘。
  const reset = resized || previous?.canvas !== canvas || previous.image !== image || previous.dim !== dim
  const old = reset ? {x:0, y:0, w:canvas.width, h:canvas.height} : previous.selection
  if (old) {
    const x = Math.floor(old.x), y = Math.floor(old.y)
    const w = Math.ceil(old.x + old.w) - x, h = Math.ceil(old.y + old.h) - y
    if (w > 0 && h > 0) {
      ctx.drawImage(image, x, y, w, h, x, y, w, h)
      ctx.fillStyle = dim
      ctx.fillRect(x, y, w, h)
    }
  }
  if (selection) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(selection.x, selection.y, selection.w, selection.h)
    ctx.clip()
    ctx.drawImage(image, 0, 0)
    for (const item of annotations) drawAnnotation(ctx, item, selection.x + selection.w - item.x)
    if (draft) drawAnnotation(ctx, draft)
    ctx.restore()
  } else if (draft) {
    drawAnnotation(ctx, draft)
    return null
  }
  return {canvas, image, dim, selection}
}

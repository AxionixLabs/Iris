import {useMemo,useRef,useState,type RefObject} from 'react'
import type {Annotation,Point,Selection} from '../../domain/types'
import {annotationBounds,annotationHandles,hitAnnotation,transformAnnotation,type AnnotationDrag} from './annotationGeometry'

type EditProps = {
  items:Annotation[]
  area:Selection|null
  canvas:RefObject<HTMLCanvasElement|null>
  editingText:boolean
  commit:(items:Annotation[])=>void
}

export function useAnnotationEditing({items,area,canvas,editingText,commit}:EditProps) {
  const [index,select]=useState(-1)
  const [preview,setPreview]=useState<Annotation|null>(null)
  const drag=useRef<AnnotationDrag|null>(null)
  const sliding=useRef(false)
  const selected=items[index]&&(preview||items[index])
  // 仅替换预览中的目标对象，保留图层顺序，指针释放时再写入撤销栈。
  const visible=useMemo(()=>{
    if(index<0) return items
    if(editingText) return items.filter((_,i)=>i!==index)
    return preview?items.map((a,i)=>i===index?preview:a):items
  },[items,index,editingText,preview])

  function reset() {
    drag.current=null
    sliding.current=false
    setPreview(null)
    select(-1)
    if(canvas.current) canvas.current.style.cursor=''
  }
  function replace(next:Annotation) {
    commit(items.map((a,i)=>i===index?next:a))
  }
  function remove() {
    if(index>=0) commit(items.filter((_,i)=>i!==index))
    reset()
  }
  function hit(p:Point) {
    const el=canvas.current,ctx=el?.getContext('2d')
    if(!el||!ctx||!area) return null
    return hitAnnotation(items,index,p,area,ctx,el.width/el.getBoundingClientRect().width)
  }
  function hover(p:Point) {
    const el=canvas.current
    if(!el) return
    const target=hit(p)
    const h=target?.handle
    el.style.cursor=!target?'':!h?'move':h==='start'||h==='end'?'crosshair':h+'-resize'
  }
  function begin(p:Point) {
    const ctx=canvas.current?.getContext('2d')
    const target=hit(p)
    if(!target||!area||!ctx) return false
    const original=items[target.index]
    select(target.index)
    drag.current={...target,original,origin:p,area,bounds:annotationBounds(original,area,ctx)}
    return true
  }
  function move(p:Point,finish=false) {
    const current=drag.current
    if(!current) return false
    const next=transformAnnotation(current,p)
    if(finish) {
      drag.current=null
      setPreview(null)
      if(next!==current.original) commit(items.map((a,i)=>i===current.index?next:a))
    } else setPreview(next)
    return true
  }
  function style(patch:Partial<Pick<Annotation,'color'|'width'|'fontSize'>>) {
    if(!selected) return
    const next={...selected,...patch}
    if(sliding.current) setPreview(next)
    else replace(next)
  }
  function endSlide() {
    if(!sliding.current) return
    sliding.current=false
    if(preview) replace(preview)
    setPreview(null)
  }
  const sliderProps={
    onPointerDown:()=>{sliding.current=true},
    onPointerUp:endSlide,
    onLostPointerCapture:endSlide,
    onPointerCancel:()=>{sliding.current=false;setPreview(null)}
  }
  const overlay=useMemo(()=>{
    const ctx=canvas.current?.getContext('2d')
    if(!selected||!area||!ctx||editingText) return null
    const bounds=annotationBounds(selected,area,ctx)
    return {bounds,handles:annotationHandles(selected,bounds),type:selected.type}
  },[selected,area,canvas,editingText])
  return {index,select,selected,visible,overlay,reset,remove,begin,move,hover,hit,style,sliderProps}
}

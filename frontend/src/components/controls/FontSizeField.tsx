/** 字号数字输入控件：支持失焦或回车提交、Escape 还原，并限制在 [8, 48] 范围内。 */
import {useEffect,useRef,useState} from 'react'

export function FontSizeField({label,value,onCommit}:{label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  const editing=useRef(false)
  const cancelled=useRef(false)

  useEffect(()=>{if(!editing.current)setDraft(String(value))},[value])

  return <input data-control="field" type="number" min="8" max="48" step="1" aria-label={`${label}字号`}
    value={draft} onFocus={()=>{editing.current=true;cancelled.current=false}}
    onChange={event=>setDraft(event.target.value)}
    onBlur={event=>{
      editing.current=false
      const raw=event.target.value
      const parsed=Number(raw)
      const next=cancelled.current||!raw.trim()||!Number.isFinite(parsed)
        ? value : Math.max(8,Math.min(48,Math.round(parsed)))
      cancelled.current=false
      setDraft(String(next))
      if(next!==value)onCommit(next)
    }}
    onKeyDown={event=>{
      if(event.key!=='Enter'&&event.key!=='Escape')return
      event.preventDefault()
      event.stopPropagation()
      cancelled.current=event.key==='Escape'
      event.currentTarget.blur()
    }}/>
}

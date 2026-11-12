import {useLayoutEffect,useRef} from 'react'
import {drawFrameSnapshot,type MonitorFrameSnapshot} from './frameSnapshot'

export function MonitorSnapshotCanvas({snapshot,thumbnail=false}:{snapshot:MonitorFrameSnapshot;thumbnail?:boolean}) {
  const canvasRef=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    if(canvasRef.current)drawFrameSnapshot(snapshot,canvasRef.current,thumbnail?176:undefined)
  },[snapshot,thumbnail])
  return <canvas ref={canvasRef} role="img" aria-label="缺陷节点实际结果" data-frame-key={snapshot.key}
    data-frame-second={snapshot.second} data-frame-media-time={snapshot.mediaTime}/>
}

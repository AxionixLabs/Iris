import {useEffect,useRef,useState,type RefObject} from 'react'
import type {MonitorPreviewSegment} from '../../domain/types'
import {captureFrameSnapshot,releaseFrameSnapshot,type MonitorFrameSnapshot} from './frameSnapshot'

type PreviewOptions = {
  videoRef:RefObject<HTMLVideoElement|null>
  enabled:boolean
  snapshotEnabled?:boolean
  sessionKey:string
  segment:MonitorPreviewSegment|null
  second:number
  confirmedSecond:number
  interacting:boolean
}
type DecodedFrame = {video:HTMLVideoElement;target:number;mediaTime:number}

export function useMonitorFramePreview(options:PreviewOptions) {
  const latest=useRef(options)
  latest.current=options
  const [state,setState]=useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [snapshot,setSnapshot]=useState<MonitorFrameSnapshot|null>(null)
  const [snapshotError,setSnapshotError]=useState('')
  const retainedSnapshot=useRef<MonitorFrameSnapshot|null>(null)
  const applied=useRef<{video:HTMLVideoElement;target:number}|null>(null)
  const decoded=useRef<DecodedFrame|null>(null)
  const seekAnimation=useRef(0)
  const captureAnimation=useRef(0)
  const frameCallback=useRef<{video:HTMLVideoElement;id:number}|null>(null)

  const cancelCapture=()=>{
    window.cancelAnimationFrame(captureAnimation.current)
    captureAnimation.current=0
    if(frameCallback.current){
      frameCallback.current.video.cancelVideoFrameCallback(frameCallback.current.id)
      frameCallback.current=null
    }
  }
  const targetFor=(video:HTMLVideoElement)=>{
    const {segment,second}=latest.current
    const duration=Number.isFinite(video.duration)?video.duration:(segment?.duration_seconds||0)
    return Math.max(0,Math.min(Math.max(0,duration-.05),second-(segment?.start_second||0)))
  }
  const canCapture=(frame:DecodedFrame)=>{
    const current=latest.current
    return current.enabled&&current.snapshotEnabled!==false&&!current.interacting&&!!current.sessionKey&&!!current.segment&&
      current.videoRef.current===frame.video&&!frame.video.seeking&&frame.video.readyState>=2&&
      Math.abs(current.second-current.confirmedSecond)<.001&&
      Math.abs(frame.target-targetFor(frame.video))<.001&&decoded.current===frame
  }
  const scheduleSnapshot=(video:HTMLVideoElement)=>{
    const frame=decoded.current
    if(!frame||frame.video!==video||!canCapture(frame))return
    const current=latest.current
    const key=`${current.sessionKey}|${Math.round(current.confirmedSecond*10)}`
    if(retainedSnapshot.current?.key===key)return
    cancelCapture()
    const capture=(mediaTime=frame.mediaTime)=>{
      if(!canCapture(frame))return
      if(key!==`${latest.current.sessionKey}|${Math.round(latest.current.confirmedSecond*10)}`)return
      cancelCapture()
      try{
        const next=captureFrameSnapshot(video,key,latest.current.confirmedSecond,mediaTime)
        const previous=retainedSnapshot.current
        retainedSnapshot.current=next
        setSnapshot(next)
        setSnapshotError('')
        releaseFrameSnapshot(previous)
      }catch(error){
        setSnapshotError(error instanceof Error?error.message:'无法读取录屏当前帧')
      }
    }
    if(typeof video.requestVideoFrameCallback==='function'){
      const id=video.requestVideoFrameCallback((_now,metadata)=>capture(metadata.mediaTime))
      frameCallback.current={video,id}
    }
    // A paused video may already have presented its frame before we register a
    // callback. Let two render frames pass rather than waiting for another video
    // frame that will never arrive. Both paths still validate the seek request.
    captureAnimation.current=window.requestAnimationFrame(()=>{
      captureAnimation.current=window.requestAnimationFrame(()=>capture())
    })
  }
  const queueSeek=(video:HTMLVideoElement)=>{
    window.cancelAnimationFrame(seekAnimation.current)
    seekAnimation.current=window.requestAnimationFrame(()=>{
      seekAnimation.current=0
      const current=latest.current
      if(!current.enabled||video!==current.videoRef.current||video.readyState<1||video.seeking)return
      const target=targetFor(video)
      video.pause()
      const previous=decoded.current
      if(previous?.video===video&&Math.abs(previous.target-target)<.001){
        setState('ready')
        scheduleSnapshot(video)
        return
      }
      if(Math.abs(video.currentTime-target)<.001&&video.readyState>=2){
        decoded.current={video,target,mediaTime:video.currentTime}
        setState('ready')
        scheduleSnapshot(video)
        return
      }
      cancelCapture()
      applied.current={video,target}
      decoded.current=null
      try{video.currentTime=target}catch{setState('error')}
    })
  }
  const onSeeked=(video:HTMLVideoElement)=>{
    if(video!==latest.current.videoRef.current||!latest.current.enabled)return
    const request=applied.current
    if(request?.video===video){
      // Keep the request position independently of the displayed timestamp:
      // variable-frame-rate recordings need not contain a frame at that instant.
      decoded.current={...request,mediaTime:video.currentTime}
      setState('ready')
      scheduleSnapshot(video)
    }
    queueSeek(video)
  }
  const onLoadStart=()=>{
    cancelCapture()
    applied.current=null
    decoded.current=null
    setState('loading')
  }
  const onError=()=>{
    cancelCapture()
    setState('error')
    setSnapshotError('录屏预览加载失败')
  }
  useEffect(()=>{
    const video=options.videoRef.current
    if(options.enabled&&options.segment&&video)queueSeek(video)
    return()=>window.cancelAnimationFrame(seekAnimation.current)
  },[options.enabled,options.segment,options.second,options.confirmedSecond,options.interacting,options.snapshotEnabled])
  useEffect(()=>{
    if(options.snapshotEnabled!==false)return
    cancelCapture()
    releaseFrameSnapshot(retainedSnapshot.current)
    retainedSnapshot.current=null
    setSnapshot(null)
    setSnapshotError('')
  },[options.snapshotEnabled])
  useEffect(()=>{
    if(!options.enabled){setState('idle');setSnapshotError('')}
    return()=>{
      window.cancelAnimationFrame(seekAnimation.current)
      cancelCapture()
      applied.current=null
      decoded.current=null
      releaseFrameSnapshot(retainedSnapshot.current)
      retainedSnapshot.current=null
      setSnapshot(null)
    }
  },[options.enabled,options.sessionKey])
  return {state,snapshot,snapshotError,queueSeek,onSeeked,onLoadStart,onError}
}

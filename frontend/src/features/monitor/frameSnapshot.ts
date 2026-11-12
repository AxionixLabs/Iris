export type MonitorFrameSnapshot = {
  key:string
  second:number
  mediaTime:number
  width:number
  height:number
  canvas:HTMLCanvasElement
  blob?:Promise<Blob>
  dataUrl?:Promise<string>
}

export function captureFrameSnapshot(video:HTMLVideoElement,key:string,second:number,
  mediaTime:number):MonitorFrameSnapshot {
  const canvas=document.createElement('canvas')
  canvas.width=video.videoWidth
  canvas.height=video.videoHeight
  const context=canvas.getContext('2d')
  if(!context||!canvas.width||!canvas.height)throw new Error('无法读取录屏当前帧')
  context.drawImage(video,0,0)
  return {key,second,mediaTime,width:canvas.width,height:canvas.height,canvas}
}

export function drawFrameSnapshot(snapshot:MonitorFrameSnapshot,target:HTMLCanvasElement,
  maximumEdge?:number) {
  const scale=maximumEdge?Math.min(1,maximumEdge/Math.max(snapshot.width,snapshot.height)):1
  target.width=Math.max(1,Math.round(snapshot.width*scale))
  target.height=Math.max(1,Math.round(snapshot.height*scale))
  target.getContext('2d')?.drawImage(snapshot.canvas,0,0,target.width,target.height)
}

// Encoding is deliberately lazy: displaying or replacing a frame never creates
// a PNG/Base64 string. Both the viewer and submission export this same snapshot.
export function encodeFrameSnapshot(snapshot:MonitorFrameSnapshot):Promise<string> {
  if(snapshot.dataUrl)return snapshot.dataUrl
  snapshot.blob??=new Promise<Blob>((resolve,reject)=>{
    snapshot.canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('无法生成缺陷截图')),'image/png')
  })
  snapshot.dataUrl=snapshot.blob.then(blob=>new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('无法读取缺陷截图'))
    reader.onerror=()=>reject(reader.error||new Error('无法读取缺陷截图'))
    reader.readAsDataURL(blob)
  })).catch(error=>{
    snapshot.blob=undefined
    snapshot.dataUrl=undefined
    throw error
  })
  return snapshot.dataUrl
}

export function releaseFrameSnapshot(snapshot:MonitorFrameSnapshot|null) {
  if(!snapshot)return
  snapshot.canvas.width=0
  snapshot.canvas.height=0
  snapshot.blob=undefined
  snapshot.dataUrl=undefined
}

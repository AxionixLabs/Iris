export type CanvasCapture = {
  serial:string
  platform:'android'|'ios'
  label:string
  timestamp:number
  image:HTMLCanvasElement
}

export function evidenceGeometry(sizes:{width:number;height:number}[], header=64) {
  const height = Math.max(...sizes.map(size=>size.height))
  const scale = Math.min(1, 4096 / sizes.reduce((sum,size)=>sum+size.width,0), (4096-header)/height)
  const widths = sizes.map(size=>Math.max(1,Math.round(size.width*scale)))
  return {width:widths.reduce((sum,width)=>sum+width,0),height:Math.ceil(height*scale)+header,widths,scale,header}
}

export function joinCanvasEvidence(frames:CanvasCapture[]):string {
  if (!frames.length || frames.some(frame=>!frame.image.width||!frame.image.height)) throw new Error('所选设备截图不完整')
  const layout = evidenceGeometry(frames.map(frame=>frame.image))
  const output = document.createElement('canvas')
  output.width = layout.width
  output.height = layout.height
  const context = output.getContext('2d')
  if (!context) throw new Error('无法拼接设备截图')
  context.fillStyle = '#171923'
  context.fillRect(0,0,output.width,output.height)
  context.fillStyle = '#f3f4f6'
  context.font = '24px sans-serif'
  context.textBaseline = 'middle'
  let x = 0
  frames.forEach((frame,index)=>{
    const width = layout.widths[index]
    context.fillText(`${frame.label} · ${frame.platform==='ios'?'iOS':'Android'}`,x+12,20,Math.max(1,width-24))
    const time = new Date(frame.timestamp)
    context.fillText(`${time.toLocaleTimeString('zh-CN',{hour12:false})}.${String(time.getMilliseconds()).padStart(3,'0')}`,x+12,46,Math.max(1,width-24))
    const height = frame.image.height * layout.scale
    context.drawImage(frame.image,x,layout.header+(output.height-layout.header-height)/2,width,height)
    x += width
  })
  // A PNG with complex screens can exceed the shared attachment size limit.
  const png = output.toDataURL('image/png')
  return png.length < 13_900_000 ? png : output.toDataURL('image/jpeg',0.94)
}

import {useEffect,useRef,useState,type KeyboardEvent,type PointerEvent} from 'react'
import {api} from '../../platform/nativeApi'
import type {AndroidDevice} from '../../domain/types'
import type {CanvasCapture} from './evidence'

export const canvasDeviceKey = (device:AndroidDevice) => `${device.platform||'android'}:${device.serial}`
export const canvasDeviceName = (device:AndroidDevice) => [device.manufacturer,device.model].filter(Boolean).join(' ')||device.serial

const bytes = (data:string) => Uint8Array.from(atob(data),character=>character.charCodeAt(0))
const noFrame = '实时画面尚未连接'
type Capture = () => CanvasCapture | Promise<CanvasCapture>

type Props = {device:AndroidDevice;paused:boolean;register:(key:string,capture?:Capture)=>void;onError:(error:string)=>void;onAspectRatio:(key:string,ratio:number)=>void}

export function DeviceCanvasStream({device,paused,register,onError,onAspectRatio}:Props) {
  const platform = device.platform||'android'
  const serial = device.serial
  const key = canvasDeviceKey(device)
  const label = canvasDeviceName(device)
  const canvas = useRef<HTMLCanvasElement>(null)
  const keyboard = useRef<HTMLTextAreaElement>(null)
  const timestamp = useRef(0)
  const ready = useRef(false)
  const readyForVideo = useRef(false)
  const lease = useRef('')
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const pointer = useRef<number|null>(null)
  const [issue,setIssue] = useState('')
  const [hasPicture,setHasPicture] = useState(false)
  const online = device.state==='device'

  useEffect(()=>{
    register(key,async()=>{
      const native = api()
      const token = lease.current
      let failure = '当前宿主没有原始截图接口'
      if (online && token && native?.capture_canvas_device) {
        try {
          const frame = await native.capture_canvas_device(serial,platform,token)
          if (!frame?.ok || frame.serial!==serial || !frame.data.startsWith('data:image/png;base64,') ||
              !Number.isFinite(frame.timestamp) || Math.abs(Date.now()-frame.timestamp)>3000)
            throw new Error('设备返回的截图无效或已过期')
          const source = new Image()
          source.src = frame.data
          await source.decode()
          if (lease.current!==token || Date.now()-frame.timestamp>3000) throw new Error('截图已过期或画布订阅已更换')
          const image = document.createElement('canvas')
          image.width=source.naturalWidth; image.height=source.naturalHeight
          const context = image.getContext('2d')
          if (!context || !image.width || !image.height) throw new Error('无法读取设备截图')
          context.drawImage(source,0,0)
          return {serial,platform,label,image,timestamp:frame.timestamp}
        } catch (error) { failure=error instanceof Error?error.message:String(error) }
      }
      const source = canvas.current
      const stamp = timestamp.current
      if (!online || lease.current!==token || !readyForVideo.current || !source?.width || !source.height || !stamp || Date.now()-stamp>1500)
        throw new Error(`${label} 截图失败：${failure}，且没有可用的新鲜投屏帧`)
      const image = document.createElement('canvas')
      image.width=source.width; image.height=source.height
      const context = image.getContext('2d')
      if (!context) throw new Error(`${label} 无法读取投屏画面`)
      context.drawImage(source,0,0)
      return {serial,platform,label,image,timestamp:stamp}
    })
    return ()=>register(key)
  },[key,label,online,platform,register,serial])

  useEffect(()=>{
    const native=api()
    const webview=window.chrome?.webview
    if (!online || !native?.subscribe_canvas_device || !webview) return
    let live=true, decoder:VideoDecoder|undefined, decoderFormat='', config='', needsKey=true
    let pending:{data:string;stamp:number;session:string}|undefined, decoding=false, frameSession=''
    let visible=true
    let reportedAspect=0
    const element=canvas.current
    const observer=element ? new IntersectionObserver(entries=>{visible=!!entries[entries.length-1]?.isIntersecting}) : null
    if (observer&&element) observer.observe(element)
    const draw=(source:CanvasImageSource,width:number,height:number,stamp:number)=>{
      const target=canvas.current
      if (!live || !target || !width || !height) return
      if (pausedRef.current || !visible) return
      const aspect=width/height
      if (aspect!==reportedAspect) {
        reportedAspect=aspect
        onAspectRatio(key,aspect)
      }
      if (target.width!==width || target.height!==height) {target.width=width; target.height=height}
      target.getContext('2d')?.drawImage(source,0,0,width,height)
      timestamp.current=stamp
      setHasPicture(true)
    }
    const decodeImage=async()=>{
      decoding=true
      try {
        while (live&&pending) {
          const request=pending
          pending=undefined
          const image=new Image()
          image.src=`data:image/jpeg;base64,${request.data}`
          await image.decode()
          if (request.session===frameSession) draw(image,image.naturalWidth,image.naturalHeight,request.stamp)
        }
      } catch {if(live)setIssue('iPhone 实时画面解码失败')}
      finally {decoding=false}
    }
    const acceptState=(message:any)=>{
      readyForVideo.current=!!message.ready
      ready.current=!!message.ready && (platform==='android'||!!message.input_ready)
      const nextSession=String(message.session_id||'')
      if (nextSession!==frameSession || !message.ready) {
        frameSession=nextSession;timestamp.current=0;needsKey=true;config=''
        if (decoder && decoder.state!=='closed') decoder.close()
      }
      setIssue(String(message.error||''))
    }
    const onMessage=(event:MessageEvent)=>{
      const message=event.data
      if (!live||message?.serial!==serial) return
      if (message.kind==='device-screen-state') {
        if (platform==='ios'&&message.backend!=='ios-wda') return
        acceptState(message); return
      }
      if (message.kind==='device-screen-control-error') {setIssue(String(message.error||'设备操作失败'));return}
      if (platform==='ios'&&message.kind==='device-screen-image'&&message.backend==='ios-wda'&&message.session_id===frameSession) {
        if (pausedRef.current||!visible) return
        pending={data:String(message.data),stamp:Number(message.received_at_ms)||Date.now(),session:frameSession}
        if (!decoding) void decodeImage()
        return
      }
      if (platform!=='android'||message.kind!=='device-screen-packet') return
      if (message.config) {config=String(message.data||'');return}
      if (pausedRef.current||!visible) {needsKey=true;return}
      const codec=String(message.codec||'avc1.42E01E'), width=Number(message.width), height=Number(message.height)
      const format=`${codec}:${width}x${height}`
      try {
        if (!window.VideoDecoder) throw new Error('当前 WebView 不支持实时视频解码')
        if (!decoder || decoder.state!=='configured' || decoderFormat!==format || decoder.decodeQueueSize>6) {
          if (decoder && decoder.state!=='closed') decoder.close()
          decoder=new VideoDecoder({output:frame=>{
            try {draw(frame,frame.displayWidth,frame.displayHeight,Date.now())}
            finally {frame.close()}
          },error:error=>{if(live)setIssue(error.message)}})
          decoder.configure({codec,codedWidth:width,codedHeight:height,optimizeForLatency:true,hardwareAcceleration:'prefer-hardware'})
          decoderFormat=format
          needsKey=true
        }
        if (needsKey&&!message.key_frame) return
        let data:Uint8Array<ArrayBuffer>=bytes(String(message.data))
        if (message.key_frame && (message.codec_config||config)) {
          const header=bytes(String(message.codec_config||config))
          const combined=new Uint8Array(header.length+data.length)
          combined.set(header);combined.set(data,header.length);data=combined
        }
        decoder.decode(new EncodedVideoChunk({type:message.key_frame?'key':'delta',timestamp:Number(message.pts)||0,data}))
        needsKey=false
      } catch (error) {if(live)setIssue(error instanceof Error?error.message:String(error))}
    }
    webview.addEventListener('message',onMessage)
    const token=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`
    let requested=false
    lease.current=token
    const starting=Promise.resolve().then(async()=>{
      if (!live) return
      requested=true
      const result=await native.subscribe_canvas_device?.(serial,platform,token)
      if (live && result && !timestamp.current) acceptState(result)
    }).catch(error=>{if(live)setIssue(String(error))})
    return ()=>{
      live=false;ready.current=false;readyForVideo.current=false;timestamp.current=0
      if (lease.current===token) lease.current=''
      observer?.disconnect()
      webview.removeEventListener('message',onMessage)
      if (decoder && decoder.state!=='closed') decoder.close()
      void starting.then(()=>requested?native.unsubscribe_canvas_device?.(serial,platform,token):undefined).catch(()=>{})
    }
  },[key,label,onAspectRatio,online,platform,serial])

  const send=(payload:Record<string,unknown>)=>{
    if (!ready.current||paused) return
    const request=api()?.canvas_screen_control?.(serial,platform,payload,lease.current)
    void request?.then(result=>{if(!result?.ok)onError(result?.message||'设备操作未发送')}).catch(error=>onError(String(error)))
  }
  const touch=(event:PointerEvent<HTMLCanvasElement>, action:0|1|2|3)=>{
    const target=event.currentTarget
    const frame=target.getBoundingClientRect()
    if (!timestamp.current||frame.width<1||frame.height<1) return
    const scale=Math.min(frame.width/target.width,frame.height/target.height)
    const left=frame.left+(frame.width-target.width*scale)/2, top=frame.top+(frame.height-target.height*scale)/2
    const x=(event.clientX-left)/scale, y=(event.clientY-top)/scale
    if (action===0&&(x<0||y<0||x>=target.width||y>=target.height)) return
    send({action:'touch',touch_action:action,pointer_id:Math.max(1,event.pointerId),
      x:Math.max(0,Math.min(target.width-1,Math.round(x))),y:Math.max(0,Math.min(target.height-1,Math.round(y))),
      screen_width:target.width,screen_height:target.height,buttons:1,pressure:action===1||action===3?0:1})
  }
  const keyDown=(event:KeyboardEvent<HTMLTextAreaElement>)=>{
    if (event.nativeEvent.isComposing) return
    const code:Record<string,number>={Enter:66,Backspace:67,ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,Escape:4,Tab:61,Delete:112}
    if (!code[event.key]) return
    event.preventDefault()
    if (platform==='ios'&&!['Enter','Backspace'].includes(event.key)) {onError('当前 iOS 控制仅支持文字、Enter 和 Backspace 键');return}
    send({action:'key',key_action:0,key_code:code[event.key],key_name:event.key,repeat:0,meta_state:0})
    if (platform==='android') send({action:'key',key_action:1,key_code:code[event.key],repeat:0,meta_state:0})
  }
  const commitText=(field:HTMLTextAreaElement)=>{
    const value=field.value
    field.value=''
    const encoder=new TextEncoder()
    let chunk=''
    for (const character of value) {
      if (encoder.encode(chunk+character).length>280) {send({action:'text',text:chunk});chunk=''}
      chunk+=character
    }
    if (chunk) send({action:'text',text:chunk})
  }
  return <div className="canvas-device-stream">
    <canvas ref={canvas} aria-label={`${label} 实时画面`} tabIndex={0} onContextMenu={event=>event.preventDefault()}
      onFocus={()=>keyboard.current?.focus({preventScroll:true})}
      onPointerDown={event=>{
        if (!ready.current||paused) return
        if (event.button===2) {if(platform==='android')send({action:'back'});else onError('iOS 请使用画面中的返回按钮');return}
        if (event.button!==0) return
        pointer.current=event.pointerId;event.currentTarget.setPointerCapture(event.pointerId);touch(event,0)
        keyboard.current?.focus({preventScroll:true})
      }} onPointerMove={event=>{if(pointer.current===event.pointerId)touch(event,2)}}
      onPointerUp={event=>{if(pointer.current===event.pointerId){touch(event,1);pointer.current=null}}}
      onPointerCancel={event=>{if(pointer.current===event.pointerId){touch(event,3);pointer.current=null}}}/>
    <textarea ref={keyboard} aria-label={`${label} 远程键盘`} className="device-screen-keyboard" onKeyDown={keyDown}
      onCompositionEnd={event=>commitText(event.currentTarget)}
      onInput={event=>{if(!(event.nativeEvent as InputEvent).isComposing)commitText(event.currentTarget)}}/>
    {(!hasPicture||issue||!online)&&<span className="canvas-stream-status" role="status">{!online?'设备离线':issue||noFrame}</span>}
  </div>
}

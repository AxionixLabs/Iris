/** 分离模式下的 iOS AirPlay 独立实时画面窗口，复用 WebCodecs 解码与主题变量。 */
import { useEffect, useRef, useState } from 'react'
import { Smartphone } from '../../themes/icons'
import { decodeBase64, joinBytes } from '../../shared/format'
import type { ScreenMirrorState } from '../../domain/types'
import { RecordsWindowActions } from './RecordsWindowActions'

export interface IosScreenWindowModel {
  serial: string
  deviceName: string
  initialState?: Partial<ScreenMirrorState> | null
  beginDialogDrag: () => void
  minimizeWindow: () => void
  closeWindow: () => void
}

export function IosScreenWindow({ model }: { model: IosScreenWindowModel }) {
  const { serial, deviceName, initialState, beginDialogDrag, minimizeWindow, closeWindow } = model
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const decoderRef = useRef<any>(null)
  const decoderCodecRef = useRef('')
  const configRef = useRef<Uint8Array | null>(null)
  const needsKeyFrameRef = useRef(true)
  const [hasFrame, setHasFrame] = useState(false)
  const [mirror, setMirror] = useState<ScreenMirrorState>(() => ({
    ok: initialState?.ok !== false,
    active: initialState?.active !== false,
    ready: !!initialState?.ready,
    serial: serial || String(initialState?.serial || ''),
    device_name: String(initialState?.device_name || ''),
    backend: 'airplay-stream',
    error: String(initialState?.error || ''),
    width: Number(initialState?.width || 0),
    height: Number(initialState?.height || 0),
    codec: String(initialState?.codec || ''),
  }))

  useEffect(() => {
    if (!initialState) return
    setMirror(current => ({
      ...current,
      ok: initialState.ok !== false,
      active: initialState.active !== false,
      ready: !!initialState.ready,
      serial: serial || String(initialState.serial || current.serial),
      device_name: String(initialState.device_name || current.device_name || ''),
      error: String(initialState.error || ''),
      width: Number(initialState.width || current.width || 0),
      height: Number(initialState.height || current.height || 0),
      codec: String(initialState.codec || current.codec || ''),
    }))
  }, [initialState, serial])

  const renderSource = (source: CanvasImageSource, sourceWidth: number, sourceHeight: number) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const cssWidth = Math.max(1, canvas.clientWidth)
    const cssHeight = Math.max(1, canvas.clientHeight)
    const dpr = Math.max(1, window.devicePixelRatio || 1)
    const targetWidth = Math.max(1, Math.round(cssWidth * dpr))
    const targetHeight = Math.max(1, Math.round(cssHeight * dpr))
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth
      canvas.height = targetHeight
    }
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssWidth, cssHeight)
    const scale = Math.min(cssWidth / Math.max(1, sourceWidth), cssHeight / Math.max(1, sourceHeight))
    const width = Math.max(1, sourceWidth * scale)
    const height = Math.max(1, sourceHeight * scale)
    const x = (cssWidth - width) / 2
    const y = (cssHeight - height) / 2
    const radius = Math.min(12, width / 12, height / 12)
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(x + width - radius, y)
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
    ctx.lineTo(x + width, y + height - radius)
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
    ctx.lineTo(x + radius, y + height)
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
    ctx.lineTo(x, y + radius)
    ctx.quadraticCurveTo(x, y, x + radius, y)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(source, x, y, width, height)
    ctx.restore()
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf = 0
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        const src = sourceCanvasRef.current
        if (src && src.width > 0 && src.height > 0) renderSource(src, src.width, src.height)
      })
    })
    observer.observe(canvas)
    return () => {
      window.cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const webview = window.chrome?.webview
    if (!webview || !serial) return
    const closeDecoder = () => {
      const dec = decoderRef.current
      decoderRef.current = null
      decoderCodecRef.current = ''
      configRef.current = null
      needsKeyFrameRef.current = true
      try { if (dec && dec.state !== 'closed') dec.close() } catch {}
    }
    const createDecoder = (codec: string, width: number, height: number) => {
      const VideoDecoderCtor = (window as any).VideoDecoder
      if (!VideoDecoderCtor) throw new Error('当前 WebView2 不支持实时视频解码')
      const prev = decoderRef.current
      try { if (prev && prev.state !== 'closed') prev.close() } catch {}
      const dec = new VideoDecoderCtor({
        output: (frame: any) => {
          try {
            const w = Number(frame.displayWidth || frame.codedWidth || 1)
            const h = Number(frame.displayHeight || frame.codedHeight || 1)
            let src = sourceCanvasRef.current
            if (!src) {
              src = document.createElement('canvas')
              sourceCanvasRef.current = src
            }
            if (src.width !== w || src.height !== h) {
              src.width = w
              src.height = h
            }
            const sctx = src.getContext('2d', { alpha: false, desynchronized: true })
            if (sctx) {
              sctx.drawImage(frame, 0, 0, w, h)
              renderSource(src, w, h)
              setHasFrame(true)
            }
          } finally {
            try { frame.close() } catch {}
          }
        },
        error: (err: unknown) => setMirror(cur => ({ ...cur, ok: false, ready: false, error: `视频解码失败：${String(err)}` })),
      })
      dec.configure({
        codec: codec || 'avc1.42E01E',
        codedWidth: Math.max(1, width),
        codedHeight: Math.max(1, height),
        optimizeForLatency: true,
        hardwareAcceleration: 'prefer-hardware',
      })
      decoderRef.current = dec
      decoderCodecRef.current = `${codec}:${width}x${height}`
      needsKeyFrameRef.current = true
      return dec
    }

    const onMessage = (event: MessageEvent) => {
      const msg = event.data || {}
      if (msg.kind !== 'device-screen-state' && msg.kind !== 'device-screen-packet') return
      if (msg.serial && msg.serial !== serial) return
      if (msg.kind === 'device-screen-state') {
        const ready = !!msg.ready
        if (!ready) {
          closeDecoder()
          setHasFrame(false)
        }
        setMirror({
          ok: msg.ok !== false,
          active: !!msg.active,
          ready,
          serial: String(msg.serial || serial),
          device_name: String(msg.device_name || ''),
          backend: String(msg.backend || 'airplay-stream'),
          error: String(msg.error || ''),
          width: Number(msg.width || 0),
          height: Number(msg.height || 0),
          codec: String(msg.codec || ''),
        })
        return
      }
      try {
        const packet = decodeBase64(String(msg.data || ''))
        if (!packet.length) return
        if (msg.config) {
          configRef.current = packet
          return
        }
        const codec = String(msg.codec || 'avc1.42E01E')
        const width = Math.max(1, Number(msg.width || 1))
        const height = Math.max(1, Number(msg.height || 1))
        const key = `${codec}:${width}x${height}`
        let dec = decoderRef.current
        if (!dec || dec.state !== 'configured' || decoderCodecRef.current !== key) {
          dec = createDecoder(codec, width, height)
        }
        const keyFrame = !!msg.key_frame
        if (needsKeyFrameRef.current && !keyFrame) return
        const data = keyFrame && configRef.current ? joinBytes(configRef.current, packet) : packet
        const ChunkCtor = (window as any).EncodedVideoChunk
        if (!ChunkCtor) return
        dec.decode(new ChunkCtor({
          type: keyFrame ? 'key' : 'delta',
          timestamp: Math.max(0, Number(msg.pts || 0)),
          data,
        }))
        if (keyFrame) needsKeyFrameRef.current = false
      } catch (err) {
        closeDecoder()
        setMirror(cur => ({ ...cur, ok: false, ready: false, error: String(err) }))
      }
    }

    webview.addEventListener('message', onMessage)
    return () => {
      webview.removeEventListener('message', onMessage)
      closeDecoder()
    }
  }, [serial])

  const statusText = hasFrame ? '在线' : mirror.error ? '离线' : '等待镜像'
  const statusClass = hasFrame ? ' ready' : mirror.error ? ' error' : ''
  const targetName = mirror.device_name || 'Iris'

  return (
    <section className="ios-screen-window" aria-label="iPhone 实时画面">
      <header className="ios-screen-window-header" onMouseDown={beginDialogDrag}>
        <div className="ios-screen-window-title">
          <Smartphone size={15} />
          <span>{deviceName || 'iPhone'}</span>
          <em className={`ios-screen-window-badge${statusClass}`}>{statusText}</em>
        </div>
        <RecordsWindowActions minimize={minimizeWindow} close={closeWindow} />
      </header>
      <div className="ios-screen-window-stage">
        <canvas ref={canvasRef} className="ios-screen-window-canvas" aria-label="iPhone 实时屏幕镜像" />
        {!hasFrame && (
          <div className="device-screen-placeholder">
            <Smartphone size={24} />
            <b>{mirror.error ? '实时画面已断开' : mirror.ready ? '正在同步实时画面' : '等待 iPhone 屏幕镜像'}</b>
            <span>
              {mirror.error || (mirror.ready
                ? '如数秒未刷新画面，请在 iPhone 重新点选一次屏幕镜像'
                : `请在 iPhone 控制中心点「屏幕镜像」→ 选择「${targetName}」`)}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}

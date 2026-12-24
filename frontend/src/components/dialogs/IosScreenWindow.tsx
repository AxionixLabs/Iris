/** 分离模式下的 iOS AirPlay 独立实时画面窗口，复用 WebCodecs 解码与主题变量，并集成 2.4G 热点二维码引导与仅抓日志入口。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Smartphone } from '../../themes/icons'
import { decodeBase64, joinBytes } from '../../shared/format'
import { api, waitForApi } from '../../platform/nativeApi'
import type { IosHotspotStatus, ScreenMirrorState } from '../../domain/types'
import { IosMirrorGuide } from '../devices/IosMirrorGuide'
import { RecordsWindowActions } from './RecordsWindowActions'

export interface IosScreenWindowModel {
  serial: string
  deviceName: string
  initialState?: Partial<ScreenMirrorState> | null
  beginDialogDrag: () => void
  minimizeWindow: () => void
  closeWindow: () => void
  showToast?: (message: string, kind?: 'default' | 'error') => void
}

export function IosScreenWindow({ model }: { model: IosScreenWindowModel }) {
  const { serial, deviceName, initialState, beginDialogDrag, minimizeWindow, closeWindow, showToast } = model
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const decoderRef = useRef<any>(null)
  const decoderCodecRef = useRef('')
  const configRef = useRef<Uint8Array | null>(null)
  const needsKeyFrameRef = useRef(true)
  const [hasFrame, setHasFrame] = useState(false)
  const [hotspot, setHotspot] = useState<IosHotspotStatus | null>(null)
  const [hotspotLoading, setHotspotLoading] = useState(false)
  const [logOnlyActive, setLogOnlyActive] = useState(false)
  const [logOnlyBusy, setLogOnlyBusy] = useState(false)
  const [showQrOverride, setShowQrOverride] = useState(false)
  const [skipQrToMirror, setSkipQrToMirror] = useState(false)
  const lastMatchedRef = useRef(false)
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
      if (msg.kind === 'device-tools-changed' && msg.state) {
        const activeSerial = String(msg.state.ios_log_only_serial || '')
        setLogOnlyActive(!!activeSerial && activeSerial.toLowerCase() === serial.toLowerCase())
        return
      }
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

  const queryHotspot = useCallback(async (autoStart: boolean) => {
    if (!serial) return
    const nativeApi = await waitForApi(1600)
    if (!nativeApi?.get_ios_hotspot_status) return
    if (autoStart) setHotspotLoading(true)
    try {
      const result = await nativeApi.get_ios_hotspot_status(serial, autoStart)
      if (!result) return
      const nextMatched = !!result.matched
      const wasMatched = lastMatchedRef.current
      lastMatchedRef.current = nextMatched
      setHotspot(prev => {
        if (
          prev &&
          prev.active === result.active &&
          prev.matched === result.matched &&
          prev.match_reason === result.match_reason &&
          prev.ssid === result.ssid &&
          prev.band === result.band &&
          prev.wifi_qr === result.wifi_qr &&
          prev.client_count === result.client_count &&
          prev.error === result.error
        ) return prev
        return result
      })
      if (typeof result.log_only === 'boolean') setLogOnlyActive(result.log_only)
      // 仅在从未匹配新变为匹配时自动切回等待镜像，避免覆盖用户手动点开的二维码页
      if (!wasMatched && nextMatched) setShowQrOverride(false)
    } catch {
      // 忽略瞬时轮询错误，等待下次重试
    } finally {
      if (autoStart) setHotspotLoading(false)
    }
  }, [serial])

  useEffect(() => {
    if (!serial) return
    lastMatchedRef.current = false
    setHotspot(null)
    setShowQrOverride(false)
    setSkipQrToMirror(false)
    let cancelled = false
    const runInitial = async () => {
      if (cancelled) return
      await queryHotspot(true)
    }
    void runInitial()
    return () => { cancelled = true }
  }, [serial, queryHotspot])

  useEffect(() => {
    if (!serial || hasFrame || mirror.ready || logOnlyActive) return
    const timer = window.setInterval(() => { void queryHotspot(false) }, 3000)
    return () => window.clearInterval(timer)
  }, [serial, hasFrame, mirror.ready, logOnlyActive, queryHotspot])

  const toggleLogOnlyMode = useCallback(async (enabled: boolean) => {
    if (!serial || logOnlyBusy) return
    const nativeApi = api() || await waitForApi(1600)
    if (!nativeApi?.set_ios_log_only_mode) return
    setLogOnlyBusy(true)
    try {
      const result = await nativeApi.set_ios_log_only_mode(serial, enabled)
      if (result?.ok) {
        setLogOnlyActive(!!result.log_only)
        showToast?.(result.message || (enabled ? '已进入仅抓日志模式' : '已切换回屏幕镜像引导'))
        if (!enabled) void queryHotspot(false)
      } else {
        showToast?.(result?.message || '切换仅抓日志模式失败', 'error')
      }
    } catch (error) {
      showToast?.(String(error), 'error')
    } finally {
      setLogOnlyBusy(false)
    }
  }, [serial, logOnlyBusy, showToast, queryHotspot])

  const statusText = hasFrame ? '在线' : logOnlyActive ? '仅抓日志' : mirror.error ? '离线' : ((hotspot?.matched || skipQrToMirror) && !showQrOverride) || mirror.ready ? '等待镜像' : '连接热点'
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
          <IosMirrorGuide
            deviceReady={true}
            mirrorError={mirror.error}
            mirrorReady={mirror.ready}
            mirrorDeviceName={targetName}
            hotspot={hotspot}
            hotspotLoading={hotspotLoading}
            logOnlyActive={logOnlyActive}
            logOnlyBusy={logOnlyBusy}
            showQrOverride={showQrOverride}
            skipQrToMirror={skipQrToMirror}
            onEnableLogOnly={() => void toggleLogOnlyMode(true)}
            onDisableLogOnly={() => void toggleLogOnlyMode(false)}
            onRefreshHotspot={() => void queryHotspot(true)}
            onShowQr={() => { setShowQrOverride(true); setSkipQrToMirror(false) }}
            onSkipQrToMirror={() => { setSkipQrToMirror(true); setShowQrOverride(false) }}
          />
        )}
      </div>
    </section>
  )
}

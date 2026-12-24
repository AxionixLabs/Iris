/**
 * iOS 投屏等待与热点二维码引导组件：
 * 供主窗口内嵌投屏区与独立 iOS 投屏窗共用，支持自动 2.4G 热点扫码引导、匹配后切换等待镜像以及「仅抓日志」模式。
 */
import { useMemo } from 'react'
import { FileText, Monitor, Network, RefreshCw, Scan, Smartphone } from '../../themes/icons'
import { Button } from '../controls/Button'
import { Loading } from '../controls/Loading'
import { encodeQrMatrix, qrMatrixToSvgPath } from '../../shared/qrCode'
import type { IosHotspotStatus } from '../../domain/types'

export type IosMirrorGuideProps = {
  deviceReady: boolean
  deviceStateMessage?: string
  mirrorError?: string
  mirrorReady?: boolean
  mirrorDeviceName: string
  hotspot: IosHotspotStatus | null
  hotspotLoading: boolean
  logOnlyActive: boolean
  logOnlyBusy: boolean
  showQrOverride: boolean
  skipQrToMirror: boolean
  onEnableLogOnly: () => void
  onDisableLogOnly: () => void
  onRefreshHotspot: () => void
  onShowQr: () => void
  onSkipQrToMirror: () => void
}

const QR_QUIET_ZONE = 4

export function IosMirrorGuide({
  deviceReady,
  deviceStateMessage,
  mirrorError,
  mirrorReady,
  mirrorDeviceName,
  hotspot,
  hotspotLoading,
  logOnlyActive,
  logOnlyBusy,
  showQrOverride,
  skipQrToMirror,
  onEnableLogOnly,
  onDisableLogOnly,
  onRefreshHotspot,
  onShowQr,
  onSkipQrToMirror,
}: IosMirrorGuideProps) {
  const qrRender = useMemo(() => {
    const payload = hotspot?.active ? (hotspot.wifi_qr || '').trim() : ''
    if (!payload) return null
    try {
      const matrix = encodeQrMatrix(payload)
      const viewSize = matrix.size + QR_QUIET_ZONE * 2
      return { viewSize, path: qrMatrixToSvgPath(matrix, QR_QUIET_ZONE) }
    } catch {
      return null
    }
  }, [hotspot?.active, hotspot?.wifi_qr])

  if (!deviceReady) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide">
        <Smartphone size={28} />
        <b>等待信任此电脑</b>
        <span>{deviceStateMessage || '请在 iPhone 上解锁并点击「信任此电脑」'}</span>
      </div>
    )
  }

  if (logOnlyActive) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide">
        <FileText size={28} />
        <b>仅抓日志模式</b>
        <span>正在通过 USB 抓取 iOS 日志，可直接点击「AI 一键提单」；如需同步录屏可随时切换回屏幕镜像</span>
        <div className="ios-mirror-guide-actions">
          <Button variant="normal" busy={logOnlyBusy} onClick={onDisableLogOnly} icon={<Smartphone size={14} />}>
            切换屏幕镜像
          </Button>
        </div>
      </div>
    )
  }

  if (mirrorError) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide error">
        <Monitor size={28} />
        <b>AirPlay 投屏不可用</b>
        <span title={mirrorError}>{mirrorError}</span>
        <div className="ios-mirror-guide-actions">
          <Button variant="normal" busy={logOnlyBusy} onClick={onEnableLogOnly} icon={<FileText size={14} />}>
            仅抓日志
          </Button>
        </div>
      </div>
    )
  }

  if (mirrorReady) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide">
        <Smartphone size={28} />
        <b>正在同步实时画面</b>
        <span>如数秒未刷新画面，请在 iPhone 重新点选一次屏幕镜像</span>
      </div>
    )
  }

  // 首次检测未返回前保持加载态，避免误闪「等待 iPhone 屏幕镜像」
  if (!hotspot) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide">
        <Loading size="panel" />
        <b>正在开启 2.4G 移动热点</b>
        <span>正在自动开启电脑热点并检测已连接的 iOS 设备...</span>
        <div className="ios-mirror-guide-actions">
          <Button variant="normal" busy={logOnlyBusy} onClick={onEnableLogOnly} icon={<FileText size={14} />}>
            仅抓日志
          </Button>
        </div>
      </div>
    )
  }

  const targetName = mirrorDeviceName || 'Iris'
  const showWaitingMirror = (!!hotspot.matched || skipQrToMirror) && !showQrOverride

  if (showWaitingMirror) {
    return (
      <div className="device-screen-placeholder ios-mirror-guide">
        <Smartphone size={28} />
        <b>等待 iPhone 屏幕镜像</b>
        <span>请在 iPhone 控制中心点「屏幕镜像」→ 选择「{targetName}」</span>
        {hotspot.matched && hotspot.ssid && (
          <em className="ios-hotspot-matched-pill">已连接热点：{hotspot.ssid}{hotspot.band ? ` · ${hotspot.band}` : ''}</em>
        )}
        <div className="ios-mirror-guide-actions">
          <Button variant="normal" busy={logOnlyBusy} onClick={onEnableLogOnly} icon={<FileText size={14} />}>
            仅抓日志
          </Button>
          {qrRender && (
            <Button variant="normal" onClick={onShowQr} icon={<Scan size={14} />}>
              热点二维码
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (qrRender && hotspot.active) {
    const hintText = hotspot.match_reason === 'unverified_client'
      ? `用 iPhone 相机扫码连接热点；若本机已连入热点，可直接开启「屏幕镜像」选择「${targetName}」或点「已连同网」`
      : `用 iPhone 相机扫码连接热点，连入后在控制中心点「屏幕镜像」→ 选择「${targetName}」`
    return (
      <div className="device-screen-placeholder ios-mirror-guide ios-mirror-guide-qr">
        <div className="ios-hotspot-qr-frame" aria-label={`连接热点 ${hotspot.ssid} 的 Wi-Fi 二维码`}>
          <svg
            className="ios-hotspot-qr-svg"
            viewBox={`0 0 ${qrRender.viewSize} ${qrRender.viewSize}`}
            shapeRendering="crispEdges"
            role="img"
            aria-label={`热点 ${hotspot.ssid} 二维码`}
          >
            <rect width={qrRender.viewSize} height={qrRender.viewSize} fill="#ffffff" />
            <path d={qrRender.path} fill="#111111" />
          </svg>
        </div>
        <b>扫码连接电脑热点</b>
        <div className="ios-hotspot-credentials">
          <span>{hotspot.ssid}{hotspot.band ? ` · ${hotspot.band}` : ''}</span>
        </div>
        <span className="ios-hotspot-hint">{hintText}</span>
        <div className="ios-mirror-guide-actions">
          <Button variant="normal" busy={logOnlyBusy} onClick={onEnableLogOnly} icon={<FileText size={14} />}>
            仅抓日志
          </Button>
          <Button variant="normal" onClick={onSkipQrToMirror} icon={<Smartphone size={14} />}>
            已连同网
          </Button>
          <Button
            variant="icon"
            title="重新检测热点连接"
            aria-label="重新检测热点连接"
            busy={hotspotLoading}
            onClick={onRefreshHotspot}
            icon={<RefreshCw size={14} />}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="device-screen-placeholder ios-mirror-guide">
      <Network size={28} />
      <b>请连接同一 Wi-Fi</b>
      <span>
        {hotspot.error || hotspot.message
          ? `${hotspot.error || hotspot.message}；请将 iPhone 与电脑连至同一 Wi-Fi 后，在控制中心点「屏幕镜像」→ 选择「${targetName}」`
          : `请将 iPhone 与电脑连至同一 Wi-Fi 后，在控制中心点「屏幕镜像」→ 选择「${targetName}」`}
      </span>
      <div className="ios-mirror-guide-actions">
        <Button variant="normal" busy={logOnlyBusy} onClick={onEnableLogOnly} icon={<FileText size={14} />}>
          仅抓日志
        </Button>
        <Button variant="normal" busy={hotspotLoading} onClick={onRefreshHotspot} icon={<RefreshCw size={14} />}>
          重试热点
        </Button>
      </div>
    </div>
  )
}

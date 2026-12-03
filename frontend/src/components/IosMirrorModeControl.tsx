import { Camera, Home, Monitor, RefreshCw, Smartphone } from '../themes/icons'
import type { WDASigningState } from '../domain/types'
import type { IosMirrorMode } from '../platform/nativeApi'

type Props = {
  mode:IosMirrorMode; busy:boolean; connected:boolean; inputReady:boolean; inputError:string
  onChange:(mode:IosMirrorMode)=>void; onHome:()=>void; onScreenshot:()=>void
  signing?:WDASigningState; signingBusy:boolean; onRenewSigning:()=>void
}

function signingMessage(signing:WDASigningState):string {
  const expiry = new Date(signing.expires_at * 1000).toLocaleString('zh-CN',{hour12:false})
  if (signing.status==='expired') return `WDA 签名已于 ${expiry} 过期。`
  const minutes = Math.ceil(signing.remaining_seconds / 60)
  const hours = Math.floor(minutes / 60)
  const remaining = hours >= 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`
    : `${hours} 小时 ${minutes % 60} 分钟`
  return `${signing.status==='expiring'?'WDA 签名即将到期':'WDA 签名有效'}，剩余 ${remaining}（${expiry} 到期）。`
}

export function IosMirrorModeControl({mode,busy,connected,inputReady,inputError,onChange,onHome,onScreenshot,signing,signingBusy,onRenewSigning}:Props) {
  return <section className="ios-mirror-mode" aria-label="iPhone 投屏模式">
    <div className="ios-mirror-mode-actions" role="group" aria-label="选择投屏模式">
      <button type="button" aria-pressed={mode==='native'} disabled={busy} onClick={()=>onChange('native')}><Monitor size={16}/>原生镜像模式</button>
      <button type="button" aria-pressed={mode==='wda'} disabled={busy} onClick={()=>onChange('wda')}><Smartphone size={16}/>独立控制模式</button>
      {mode==='wda'&&<button type="button" disabled={!connected||!inputReady||busy} onClick={onHome} title="返回 iPhone 主屏幕"><Home size={16}/>Home</button>}
      {mode==='wda'&&<button type="button" disabled={!connected||busy} onClick={onScreenshot}><Camera size={16}/>手机截图</button>}
      {mode==='wda'&&signing?.can_renew&&<button type="button" disabled={busy} onClick={onRenewSigning}><RefreshCw size={16}/>{signingBusy?'正在更新签名…':'更新 WDA 签名'}</button>}
    </div>
    <p className="ios-mirror-mode-description" role="status">{signingBusy?'正在使用 Xcode 更新签名并安装 WDA Runner…':busy?'正在连接或切换模式…':mode==='wda'
      ?'USB 独立控制：保持 iPhone 解锁，可关闭苹果官方镜像。'+(connected&&!inputReady?' 输入连接正在恢复。':'')
      :'使用苹果原生镜像画面，沿用现有投屏与录屏。'}</p>
    {mode==='wda'&&signing&&<p className="ios-mirror-mode-description">{signingMessage(signing)}{!signing.can_renew&&' 未找到已注册的 WDA 工程。'}</p>}
    {mode==='wda'&&!signing&&connected&&<p className="ios-mirror-mode-description">尚未登记 WDA 签名到期时间。</p>}
    {mode==='wda'&&inputError&&<p className="ios-mirror-mode-description" role="alert">{inputError}</p>}
  </section>
}

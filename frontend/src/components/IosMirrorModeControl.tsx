import { Camera, Home, Monitor, Smartphone } from '../themes/icons'
import type { IosMirrorMode } from '../platform/nativeApi'

type Props = {
  mode:IosMirrorMode; busy:boolean; connected:boolean; inputReady:boolean; inputError:string
  onChange:(mode:IosMirrorMode)=>void; onHome:()=>void; onScreenshot:()=>void
}

export function IosMirrorModeControl({mode,busy,connected,inputReady,inputError,onChange,onHome,onScreenshot}:Props) {
  return <section className="ios-mirror-mode" aria-label="iPhone 投屏模式">
    <div className="ios-mirror-mode-actions" role="group" aria-label="选择投屏模式">
      <button type="button" aria-pressed={mode==='native'} disabled={busy} onClick={()=>onChange('native')}><Monitor size={16}/>原生镜像模式</button>
      <button type="button" aria-pressed={mode==='wda'} disabled={busy} onClick={()=>onChange('wda')}><Smartphone size={16}/>独立控制模式</button>
      {mode==='wda'&&<button type="button" disabled={!connected||!inputReady||busy} onClick={onHome} title="返回 iPhone 主屏幕"><Home size={16}/>Home</button>}
      {mode==='wda'&&<button type="button" disabled={!connected||busy} onClick={onScreenshot}><Camera size={16}/>手机截图</button>}
    </div>
    <p className="ios-mirror-mode-description" role="status">{busy?'正在保存当前采集并切换模式…':mode==='wda'
      ?'USB 独立控制：保持 iPhone 解锁，可关闭苹果官方镜像。'+(connected&&!inputReady?' 输入连接正在恢复。':'')
      :'使用苹果原生镜像画面，沿用现有投屏与录屏。'}</p>
    {mode==='wda'&&inputError&&<p className="ios-mirror-mode-description" role="alert">{inputError}</p>}
  </section>
}

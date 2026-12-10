import { Camera, Home } from '../themes/icons'

type Props = {
  connected:boolean
  captureBusy:boolean
  onHome:()=>void
  onScreenshot:()=>void
}

export function AndroidScreenActions({connected,captureBusy,onHome,onScreenshot}:Props) {
  return <section className="phone-screen-tools" aria-label="Android 手机操作">
    <div className="phone-screen-tools-actions" role="group" aria-label="手机快捷操作">
      <button type="button" disabled={!connected} onClick={onHome} title="返回 Android 主屏幕"><Home size={16}/>Home</button>
      <button type="button" disabled={!connected||captureBusy} onClick={onScreenshot} title="截取手机画面，编辑后可保存或提单"><Camera size={16}/>{captureBusy?'正在截图…':'手机截图'}</button>
    </div>
  </section>
}

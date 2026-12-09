/** 手机工具页面骨架：根据投屏画面分辨率计算纵横比变量，并在普通模式与分离模式之间切换布局。 */
import {type CSSProperties, type ReactNode} from 'react'

type Props = {
  separate:boolean
  hasDevice:boolean
  resolution?:string
  previewWidth?:number
  previewHeight?:number
  screen:ReactNode
  selector:ReactNode
  packages:ReactNode
  notice:ReactNode
  monitor:ReactNode
  records:ReactNode
}

export function DeviceToolsView({separate,hasDevice,resolution,previewWidth,previewHeight,
  screen,selector,packages,notice,monitor,records}:Props) {
  const dimensions=resolution?.match(/\d+/g)?.map(Number)
  const width=previewWidth||dimensions?.[0]||9
  const height=previewHeight||dimensions?.[1]||20
  const style={'--df-device-preview-aspect':Math.max(.3,Math.min(2,width/height))} as CSSProperties
  return <section className="view device-tools-page main-device-page">
    <div className={`device-workspace${hasDevice?'':' no-device'}${separate?' separate-screen':''}`} style={style}>
      {screen}
      <div className="device-details-column">
        {selector}
        <div className="device-tools-and-records">
          <div className="device-tools-controls">
            {packages}
            {notice}
            {monitor}
          </div>
          {records}
        </div>
      </div>
    </div>
  </section>
}

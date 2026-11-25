import { FolderOpen, LoaderCircle, Video } from 'lucide-react'

type Props = {
  active: boolean
  awaitingSave: boolean
  busy: boolean
  disabled: boolean
  onStart: () => void
  onStop: () => void
  onOpenOutput: () => void
}

export function MacRecordingPanel({ active, awaitingSave, busy, disabled, onStart, onStop, onOpenOutput }: Props) {
  return <section className="device-action-panel" aria-label="Android 屏幕录制">
    <div className="device-action-compact mac-recording-controls">
      <div className="device-action-label"><span><Video size={18}/></span><div className="device-action-copy"><b>屏幕录制</b><small>{awaitingSave ? '录屏已结束，请检查并保存文件' : active ? '正在录屏，停止后保存 MP4' : '录制 Android 屏幕，不含音频'}</small></div></div>
      <button className="primary" type="button" disabled={busy || (!active && disabled)} aria-busy={busy} onClick={active ? onStop : onStart}>{busy ? <LoaderCircle className="spinning" size={15}/> : <Video size={15}/>} {active ? '停止并保存' : '开始录屏'}</button>
      <button className="icon-btn" type="button" title="打开输出目录" aria-label="打开输出目录" onClick={onOpenOutput}><FolderOpen size={16}/></button>
    </div>
  </section>
}

/** 通用数值、时长、文件大小与二进制解码格式化工具。 */
import type { CSSProperties } from 'react'

/** 将面板缩放百分比限制在合法区间 [60, 100]。 */
export const clampPanelPercent = (value:unknown) => {
  const numeric = Number(value)
  return Math.max(60,Math.min(100,Number.isFinite(numeric)?numeric:100))
}
/** 生成滑块进度条所需的 CSS 自定义变量。 */
export const rangeProgressStyle = (value:number,minimum:number,maximum:number) => ({
  '--df-range-progress':`${Math.max(0,Math.min(100,((value-minimum)/Math.max(.001,maximum-minimum))*100))}%`,
} as CSSProperties)
/** 将秒数格式化为 mm:ss 或 hh:mm:ss。 */
export const formatElapsed = (value:number) => {
  const seconds = Math.max(0,Math.floor(Number(value)||0))
  const hours = Math.floor(seconds/3600)
  const minutes = Math.floor((seconds%3600)/60)
  const tail = seconds%60
  return hours>0
    ? `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}`
    : `${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}`
}
/** 将秒数格式化为带十分之一秒精度的时长文本。 */
export const formatPreciseElapsed = (value:number) => {
  const tenths = Math.max(0,Math.round((Number(value)||0)*10))
  const seconds = Math.floor(tenths/10)
  const hours = Math.floor(seconds/3600)
  const minutes = Math.floor((seconds%3600)/60)
  const tail = seconds%60
  const fraction = tenths%10
  return hours>0
    ? `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}.${fraction}`
    : `${String(minutes).padStart(2,'0')}:${String(tail).padStart(2,'0')}.${fraction}`
}
/** 将字节数格式化为易读的 B / KB / MB 字符串。 */
export const formatFileSize = (value:number) => {
  const bytes = Math.max(0,Number(value)||0)
  if (bytes<1024) return `${bytes} B`
  if (bytes<1024*1024) return `${(bytes/1024).toFixed(bytes<10*1024?1:0)} KB`
  return `${(bytes/1024/1024).toFixed(1)} MB`
}
/** 将 Base64 字符串解码为 Uint8Array 字节数组。 */
export const decodeBase64 = (value:string) => {
  const decoded = window.atob(value)
  const bytes = new Uint8Array(decoded.length)
  for (let index=0;index<decoded.length;index+=1) bytes[index]=decoded.charCodeAt(index)
  return bytes
}
/** 拼接两段 Uint8Array 二进制缓冲区（常用于拼接 H.264 帧前缀头与负载）。 */
export const joinBytes = (prefix:Uint8Array,value:Uint8Array) => {
  const result = new Uint8Array(prefix.length+value.length)
  result.set(prefix)
  result.set(value,prefix.length)
  return result
}

/** 根据设备快照与选中设备状态生成可读的设备发现提示文案。 */
import type {AndroidDevice} from '../../domain/types'

export function deviceDiscoveryMessage(snapshot:{message?:string;tracking_error?:string;initialized?:boolean},selected?:AndroidDevice){
  if(snapshot.message)return snapshot.message
  if(snapshot.tracking_error)return `设备监听异常，正在自动重连：${snapshot.tracking_error}`
  return selected&&selected.state!=='device'?selected.state_message||'设备连接异常，请检查 USB 调试授权':''
}

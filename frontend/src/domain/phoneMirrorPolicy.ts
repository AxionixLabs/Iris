export type MirrorSelection = {serial:string; mode:'native'|'wda'}

// A mode belongs to one visit to one phone. Returning from Android always starts WDA.
export function mirrorModeForDevice(selection:MirrorSelection, serial:string):'native'|'wda' {
  return selection.serial === serial ? selection.mode : 'wda'
}

export function retainDisconnectedIphone<T extends {serial:string; platform?:string; state:string}>(devices:T[], previous:T|undefined):T[] {
  if (!previous || previous.platform !== 'ios' || devices.some(device => device.serial === previous.serial)) return devices
  return [...devices,{...previous,state:'offline'}]
}

export function phoneMirrorHint(isIos:boolean, mode:'native'|'wda', connected:boolean, error:string):string {
  if (!connected) return 'USB 连接已断开或尚未就绪，请重新插入连接线、解锁手机并点击重试连接。'
  if (isIos && mode === 'native' && error) return `原生镜像暂不可用：${error}。请先打开并连接苹果“iPhone 镜像”，或切换到独立控制模式。`
  return error || (isIos ? '请保持 iPhone 解锁并信任此 Mac；连接失败可重试。' : '请保持手机解锁并允许 USB 调试')
}

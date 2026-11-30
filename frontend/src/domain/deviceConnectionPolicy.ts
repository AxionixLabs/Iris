type Connection = {serial:string; state:string; platform?:string; model?:string}

export function selectConnectedDeviceSerial(devices:Connection[], requestedSerial:string):string {
  // Keep an explicitly selected phone while it awaits authorization, including
  // when another (e.g. iOS) device is already online.
  return devices.some(device => device.serial === requestedSerial)
    ? requestedSerial
    : devices.find(device => device.state === 'device')?.serial || devices[0]?.serial || ''
}

export function androidAuthorizationHint(devices:Connection[], selectedSerial:string):string {
  const pending = devices.filter(device => device.platform !== 'ios' && device.state === 'unauthorized')
  if (!pending.length) return ''
  const names = pending.map(device => device.model || device.serial).join('、')
  const next = pending.some(device => device.serial === selectedSerial)
    ? '授权后将自动开始投屏，无需刷新。'
    : '授权后在设备列表选择该手机即可投屏；当前投屏保持不变。'
  return `Android ${names} 已通过 USB 接入，等待调试授权。请解锁手机，在“允许 USB 调试”弹窗中点击“允许”，可勾选“始终允许使用这台计算机进行调试”。${next}`
}

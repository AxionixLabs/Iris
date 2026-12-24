import {useEffect,useState} from 'react'
import type {AndroidDevice,AndroidLogApp} from '../../domain/types'
import {api,type AndroidDeviceInfo} from '../../platform/nativeApi'
import {Check,Copy,Eye,EyeOff,Info,X} from '../../themes/icons'
import {Button} from '../controls/Button'
import {Loading} from '../controls/Loading'

function Identifier({label,value,privateValue=false}:{label:string;value:string;privateValue?:boolean}) {
  const [visible,setVisible]=useState(false)
  const [feedback,setFeedback]=useState('')
  useEffect(()=>{
    if(!feedback)return
    const timer=window.setTimeout(()=>setFeedback(''),1800)
    return ()=>window.clearTimeout(timer)
  },[feedback])
  const copy=async()=>{
    try {
      const result=await api()?.copy_device_identifier?.(value)
      setFeedback(result?.ok?'已复制':'复制失败')
    } catch { setFeedback('复制失败') }
  }
  return <div className="device-info-row">
    <dt>{label}</dt>
    <dd>
      <span>{privateValue&&!visible?value.slice(0,2)+'•••••••••••'+value.slice(-2):value}</span>
      {privateValue&&<Button variant="iconQuiet" aria-label={(visible?'隐藏':'显示')+label}
        icon={visible?<EyeOff size={15}/>:<Eye size={15}/>} onClick={()=>setVisible(!visible)}/>}
      <Button variant="iconQuiet" aria-label={'复制'+label} title={'复制完整'+label}
        icon={feedback==='已复制'?<Check size={15}/>:<Copy size={15}/>} onClick={copy}/>
      <span className="df-description-text" role="status">{feedback==='复制失败'?feedback:''}</span>
    </dd>
  </div>
}

function Details({device,apps}:{device:AndroidDevice;apps:AndroidLogApp[]}) {
  const [info,setInfo]=useState<AndroidDeviceInfo|null>(null)
  const [imeis,setImeis]=useState<string[]|null>(null)
  useEffect(()=>{
    let active=true
    async function loadApp(){
      try {
        const result=await api()?.get_android_device_info?.(device.serial)
        if(active)setInfo(result?.ok?result:{})
      } catch { if(active)setInfo({}) }
    }
    async function loadImeis(){
      try {
        const result=await api()?.get_android_device_imeis?.(device.serial)
        if(active)setImeis(result?.ok?result.imeis:[])
      } catch { if(active)setImeis([]) }
    }
    queueMicrotask(()=>{
      if(!active)return
      void loadApp()
      void loadImeis()
    })
    return ()=>{active=false}
  },[device.serial])
  const isIos=device.platform==='ios'
  const serial=device.hardware_serial||(!device.serial.includes(':')?device.serial:'')
  const pending=device.system_version===undefined
  const app=info?.foreground_app
  return <>
    <dl className="df-feature-body-text">
      <div className="device-info-row"><dt>{isIos?'iOS 版本':'安卓版本'}</dt><dd>{device.android_version||(pending?<Loading size="compact" label="读取中"/>:'暂不可用')}</dd></div>
      <div className="device-info-row"><dt>{isIos?'内部版本':'系统版本'}</dt><dd>{pending?<Loading size="compact" label="读取中"/>:device.system_version||'暂不可用'}</dd></div>
      {serial?<Identifier label="序列号" value={serial}/>:<div className="device-info-row"><dt>序列号</dt><dd>{pending?<Loading size="compact" label="读取中"/>:'暂不可用'}</dd></div>}
      {isIos&&device.serial&&device.serial!==serial&&<Identifier label="UDID" value={device.serial}/>}
      <div className="device-info-row"><dt>测试应用</dt><dd>
        {app?<span title={app.package}>
          {apps.find(item=>item.package===app.package)?.name||app.package}
          {app.version&&' '+app.version}
        </span>:!info?<Loading size="compact" label="读取中"/>:app===null?(isIos?'未检测到 NEEWER 应用':'前台无 NEEWER 应用'):'暂不可用'}
      </dd></div>
      {imeis?.length?imeis.map((value,i)=><Identifier key={value} privateValue
        label={imeis.length>1?'IMEI '+(i+1):'IMEI'} value={value}/>)
        :<div className="device-info-row"><dt>IMEI</dt><dd>{imeis===null?<Loading size="compact" label="读取中"/>:'暂不可用'}</dd></div>}
    </dl>
  </>
}

export function DeviceInfo({device,apps,openAssets}:{device:AndroidDevice;apps:AndroidLogApp[];openAssets?:(device:AndroidDevice)=>void}) {
  const [open,setOpen]=useState(false)
  return <>
    <Button variant="iconQuiet" className="device-info-trigger" aria-label="设备信息" title="设备信息"
      popoverTarget="device-info" aria-expanded={open} icon={<Info size={16}/>}/>
    <section id="device-info" popover="auto" role="dialog" aria-label="设备信息"
      onToggle={event=>setOpen(event.currentTarget.matches(':popover-open'))}
      data-control="dropdownPopup" data-scene-region="overlay" data-scene-key="phone-info" data-scene-decoration="none">
      <header className="df-feature-title-text">设备信息
        <Button variant="iconQuiet" aria-label="关闭设备信息" popoverTarget="device-info" popoverTargetAction="hide" icon={<X size={16}/>}/>
      </header>
      {open&&<Details device={device} apps={apps}/>}
      {openAssets&&<Button className="device-assets-open" popoverTarget="device-info" popoverTargetAction="hide"
        onClick={()=>openAssets(device)}>资产管理</Button>}
    </section>
  </>
}

import {useEffect,useRef,useState} from 'react'
import type {AndroidDevice} from '../../domain/types'
import {api,type AssetAction,type DeviceAsset} from '../../platform/nativeApi'
import {Smartphone,X} from '../../themes/icons'
import {Button} from '../controls/Button'
import {Loading} from '../controls/Loading'

const connection=(device:AndroidDevice)=>JSON.stringify([device.serial,device.connection_revision])
const validImei=(value:string)=>/^[0-9]{14,16}$/.test(value)&&!/^0+$/.test(value)
const mask=(value:string)=>value.slice(0,2)+'•••••••••••'+value.slice(-2)

export function useAssetQueue(enabled:boolean,devices:AndroidDevice[]){
  const [queue,setQueue]=useState<string[]>([])
  const seen=useRef(new Set<string>())
  useEffect(()=>{
    const online=new Set(enabled?devices.filter(d=>d.state==='device').map(connection):[])
    const added=[...online].filter(id=>!seen.current.has(id))
    seen.current=online
    setQueue(current=>added.length||current.some(id=>!online.has(id))
      ?[...current.filter(id=>online.has(id)),...added]:current)
  },[enabled,devices])
  const device=enabled?devices.find(d=>d.state==='device'&&connection(d)===queue[0]):undefined
  return {
    open:enabled?(item:AndroidDevice)=>setQueue(current=>[connection(item),...current.filter(id=>id!==connection(item))]):undefined,
    dialog:device?<DeviceAssetDialog key={connection(device)} device={device}
      close={()=>setQueue(current=>current.filter(id=>id!==connection(device)))}/>:null
  }
}

type Stage='reading'|'manual'|'lookup'|'ready'|'confirm'|'saving'|'error'
function DeviceAssetDialog({device,close}:{device:AndroidDevice;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const sequence=useRef(0)
  const [stage,setStage]=useState<Stage>('reading')
  const [imeis,setImeis]=useState<string[]>([])
  const [manual,setManual]=useState('')
  const [usage,setUsage]=useState('')
  const [asset,setAsset]=useState<DeviceAsset|null>(null)
  const [message,setMessage]=useState('')
  const [success,setSuccess]=useState('')
  const serial=device.hardware_serial||(!device.serial.includes(':')&&!device.serial.endsWith('._adb-tls-connect._tcp')?device.serial:'')
  const serialValid=/^[a-zA-Z0-9._:-]{4,64}$/.test(serial)&&!/^unknown$/i.test(serial)
  const borrowerName=asset?.userName?.trim()
  const borrowed=!!(asset?.userId||borrowerName)
  const saving=stage==='saving'
  const confirming=stage==='confirm'||saving
  const action=asset?'登记归还':'上报设备'
  const pendingSerial=device.hardware_serial===undefined&&!serial
  const content=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(content.current)content.current.scrollTop=stage==='confirm'||stage==='saving'||stage==='error'||stage==='manual'||success?content.current.scrollHeight:0
  },[stage,success])
  const request=async(payload:AssetAction)=>{
    const result=await api()?.device_asset_request?.(device.serial,device.connection_revision??0,payload)
    if(!result?.ok){
      if(result?.status===412)throw new Error('资产状态已变化，请重新查询后再操作')
      throw new Error(result?.message||'资产服务不可用，请重新查询')
    }
    return result.data
  }
  const fail=(error:unknown)=>{
    setMessage(error instanceof Error?error.message:'查询失败，请重试')
    setStage('error')
  }
  async function lookup(values:string[]){
    const token=++sequence.current
    setImeis(values)
    setAsset(null)
    setMessage('')
    setSuccess('')
    setStage('lookup')
    try {
      const replies=await Promise.all(values.map(imei=>request({action:'lookup',imei})))
      if(token!==sequence.current)return
      const matches=new Map<string,DeviceAsset>()
      for(const reply of replies){
        // IMEI 精确查询在线上直接返回资产对象，文档和旧服务返回分页列表。
        if(!reply||typeof reply!=='object')throw new Error('资产查询响应异常，请重新查询')
        const items='matches' in reply||'count' in reply
          ? ('matches' in reply&&Array.isArray(reply.matches)&&reply.count===reply.matches.length?reply.matches:null)
          : [reply]
        if(!items)throw new Error('资产查询结果不完整，请核对台账后重试')
        for(const item of items){
          if(!item?.id||!item.systemAssetId||!Number.isInteger(item.version)||item.version<1)
            throw new Error('资产信息不完整，请重新查询')
          const previous=matches.get(item.id)
          if(previous&&previous.version!==item.version)throw new Error('资产状态已变化，请重新查询')
          matches.set(item.id,item)
        }
      }
      if(matches.size>1)throw new Error('匹配到多条资产，请先核对台账')
      setAsset([...matches.values()][0]??null)
      setStage('ready')
    } catch(error){if(token===sequence.current)fail(error)}
  }
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    const token=++sequence.current
    queueMicrotask(async()=>{
      if(token!==sequence.current)return
      // 多台手机同时接入时，当前弹窗的设备可能尚未在手机工具页选中。
      if(device.system_version===undefined)void api()?.get_android_devices(device.serial,false,true).catch(()=>{})
      try {
        const result=await api()?.get_android_device_imeis?.(device.serial)
        if(token!==sequence.current)return
        const ids=result?.ok?[...new Set(result.imeis.filter(validImei))]:[]
        if(ids.length){void lookup(ids);return}
      } catch {if(token!==sequence.current)return}
      setStage('manual')
    })
    return ()=>{sequence.current++;node.close()}
  },[])
  async function submit(){
    if(stage!=='confirm'||(!asset&&!serialValid))return
    const token=++sequence.current
    setStage('saving')
    try {
      const result=await request(asset?{action:'return',id:asset.id,version:asset.version}:{
        action:'report',serial,imei:imeis[0],brand:device.brand,model:device.model===device.serial?'':device.model,
        osVersion:device.android_version?'Android '+device.android_version:'',internalUse:usage.trim()
      })
      if(sequence.current!==token)return
      if(!result||!('id' in result)||!result.id||!result.systemAssetId||!result.version||(asset&&asset.id!==result.id))
        throw new Error('未能确认操作结果，请重新查询')
      setAsset(result)
      setSuccess(asset?'已登记归还':'设备已上报')
      setStage('ready')
    } catch(error){if(sequence.current===token)fail(error)}
  }
  const status=borrowed?(asset?.isOverdue?'已逾期':'借用中'):asset?'空闲中':'未登记'
  return <dialog className="update-dialog device-asset-dialog" ref={dialog} aria-labelledby="asset-heading"
    data-scene-region="overlay" data-scene-key="device-assets" data-scene-decoration="none"
    onCancel={event=>{event.preventDefault();if(!saving){if(confirming)setStage('ready');else close()}}}
    onKeyDown={event=>event.stopPropagation()}>
    <header>
      <span className="update-dialog-icon"><Smartphone size={21}/></span>
      <div><h2 id="asset-heading">设备资产管理</h2><p>{[device.brand,device.model].filter(Boolean).join(' ')||device.serial}</p></div>
      <Button variant="iconQuiet" aria-label="关闭资产管理" disabled={saving} icon={<X size={16}/>} onClick={close}/>
    </header>
    <div ref={content} className="update-dialog-body df-feature-body-text">
      <dl>
        <dt>安卓版本</dt><dd>{device.android_version||'—'}</dd>
        <dt>系统版本</dt><dd>{device.system_version||'—'}</dd>
        <dt>序列号</dt><dd>{serial||'—'}</dd>
        {imeis.map((id,i)=><Field key={id} name={imeis.length>1?'IMEI '+(i+1):'IMEI'} value={mask(id)}/>)}
      </dl>
      <div className="asset-summary df-feature-title-text">资产信息
        {(stage==='ready'||confirming)&&<span className="df-feature-body-text">{status}</span>}
      </div>
      {stage==='reading'&&<Loading label="正在读取 IMEI"/>}
      {stage==='lookup'&&<Loading label="正在查询资产"/>}
      {stage==='manual'&&<label>未能读取 IMEI，请手动输入
        <input data-control="field" className="text-field" aria-label="IMEI" inputMode="numeric" autoComplete="off"
          placeholder="14 至 16 位数字" value={manual} onChange={e=>setManual(e.target.value.trim())}/>
      </label>}
      {stage==='error'&&<div role="alert">{message}</div>}
      {asset&&<dl>
        <Field name="资产编号" value={asset.systemAssetId}/>
        <Field name="登记型号" value={[asset.brand,asset.model].filter(Boolean).join(' ')}/>
        <Field name="内部用途" value={asset.internalUse}/>
        <Field name="登记时间" value={asset.createdAt?.slice(0,10)}/>
        {borrowed&&<>
          <Field name="借用人员" value={borrowerName||'未提供'}/>
          <Field name="借用类型" value={asset.borrowType==='external'?'外借':asset.borrowType==='internal'?'内借':asset.borrowType}/>
          <Field name="借用日期" value={asset.borrowedAt}/>
          <Field name="应还日期" value={asset.dueDate}/>
          {asset.isOverdue&&<Field name="逾期天数" value={String(asset.overdueDays??'—')}/>}
        </>}
      </dl>}
      {!asset&&stage==='ready'&&<>
        <label>内部用途（选填）<input className="text-field" data-control="field" placeholder="例如自动化测试" value={usage} onChange={e=>setUsage(e.target.value)}/></label>
        {pendingSerial?<Loading label="正在读取硬件序列号"/>:!serialValid&&<div role="alert">没有有效的硬件序列号，暂时无法上报</div>}
      </>}
      {confirming&&<div role="status">{asset?'确认已收到设备并登记归还 '+asset.systemAssetId+'？':
        '确认上报序列号 '+serial+' 的设备？将使用'+(imeis.length>1?'首个 IMEI ':' IMEI ')+mask(imeis[0])+(usage.trim()?'，用途为'+usage.trim():'')}</div>}
      {success&&<div role="status">{success}</div>}
    </div>
    <footer>
      <Button variant="cancel" disabled={saving} onClick={()=>confirming?setStage('ready'):close()}>{confirming?'取消':'关闭'}</Button>
      {manual&&['error','ready'].includes(stage)&&!success&&<Button onClick={()=>{setAsset(null);setImeis([]);setStage('manual')}}>修改 IMEI</Button>}
      {stage==='manual'&&<Button variant="confirm" disabled={!validImei(manual)} onClick={()=>void lookup([manual])}>查询</Button>}
      {stage==='error'&&<Button variant="confirm" onClick={()=>void lookup(imeis)}>重新查询</Button>}
      {stage==='ready'&&(!asset||borrowed)&&<Button variant="confirm" disabled={!asset&&!serialValid} onClick={()=>setStage('confirm')}>{action}</Button>}
      {confirming&&<Button variant="confirm" busy={saving} onClick={()=>void submit()}>确认{action}</Button>}
    </footer>
  </dialog>
}

function Field({name,value}:{name:string;value?:string}){
  return value?<><dt>{name}</dt><dd>{value}</dd></>:null
}

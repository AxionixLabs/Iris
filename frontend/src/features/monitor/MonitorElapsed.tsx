/** 监听计时组件：在页面可见且任务运行期间每秒刷新已持续时长显示。 */
import {useEffect,useMemo,useState} from 'react'
import type {MonitorTask} from '../../domain/types'
import {formatElapsed} from '../../shared/format'
import {monitorElapsedSeconds} from '../devices/deviceToolStateSync'

export function MonitorElapsed({monitor,visible}:{monitor:MonitorTask;visible:boolean}){
  const receivedAt=useMemo(()=>performance.now(),[monitor])
  const [now,setNow]=useState(()=>performance.now())
  useEffect(()=>{
    setNow(performance.now())
    if(!visible||!monitor.active||monitor.stopping)return
    const timer=window.setInterval(()=>setNow(performance.now()),1000)
    return()=>window.clearInterval(timer)
  },[visible,monitor])
  return <>{formatElapsed(monitorElapsedSeconds(monitor,receivedAt,now))}</>
}

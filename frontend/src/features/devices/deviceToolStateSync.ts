/**
 * 设备工具任务状态同步器。
 * 通过单调递增的 revision 防止乱序/陈旧推送覆盖最新状态，并在活跃可见时以长间隔兜底刷新。
 */
import type {DeviceToolState, MonitorTask} from '../../domain/types'

export const deviceStateFallbackMs = 60000
type SyncOptions={
  read:()=>Promise<DeviceToolState|null|undefined>
  apply:(state:DeviceToolState)=>void
  schedule?:(callback:()=>void,delay:number)=>ReturnType<typeof setTimeout>
  cancel?:(timer:ReturnType<typeof setTimeout>)=>void
}

export class DeviceToolStateSync {
  private active=false
  private disposed=false
  private revision=-1
  private pending:Promise<void>|null=null
  private refreshAfterPending=false
  private timer:ReturnType<typeof setTimeout>|undefined

  private readonly options:SyncOptions
  constructor(options:SyncOptions){this.options=options}

  /** 接收一次状态快照，仅当 revision 更新时才通知上层并重置兜底定时器。 */
  accept(state:DeviceToolState|null|undefined) {
    if(this.disposed||!state?.log||!state.recording||!state.monitor)return false
    const revision=Number(state.revision)
    if(Number.isFinite(revision)){
      if(revision<=this.revision)return false
      this.revision=revision
    }else if(this.revision>=0)return false
    this.options.apply(state)
    this.arm()
    return true
  }

  /** 切换同步器启用状态；恢复激活时立即触发刷新或排队在当前请求后补刷。 */
  setActive(active:boolean){
    if(this.disposed||this.active===active)return
    this.active=active
    this.clear()
    if(active){
      if(this.pending)this.refreshAfterPending=true
      else void this.refresh()
    }
  }

  /** 主动拉取最新设备任务状态，并合并并发刷新请求。 */
  refresh():Promise<void>{
    if(this.disposed)return Promise.resolve()
    if(this.pending)return this.pending
    this.clear()
    // 延迟到 pending 赋值后再执行读取，兼容同步返回的测试替身。
    const request=Promise.resolve().then(()=>this.options.read()).then(state=>{this.accept(state)})
      .catch(()=>{}).finally(()=>{
        if(this.pending===request)this.pending=null
        if(this.disposed)return
        if(this.refreshAfterPending&&this.active){
          this.refreshAfterPending=false
          void this.refresh()
        }else{
          this.refreshAfterPending=false
          this.arm()
        }
      })
    this.pending=request
    return request
  }

  dispose(){this.disposed=true;this.clear()}
  private clear(){
    if(this.timer!==undefined)(this.options.cancel||clearTimeout)(this.timer)
    this.timer=undefined
  }
  private arm(){
    this.clear()
    if(this.active&&!this.disposed)
      this.timer=(this.options.schedule||setTimeout)(()=>{this.timer=undefined;void this.refresh()},deviceStateFallbackMs)
  }
}

/** 基于最近一次快照持续推算监听已运行时长，避免每秒轮询宿主。 */
export function monitorElapsedSeconds(monitor:MonitorTask,receivedAt:number,now:number){
  const baseline=Math.max(0,Number(monitor.duration_seconds)||0)
  return baseline+(monitor.active&&!monitor.stopping?Math.max(0,now-receivedAt)/1000:0)
}

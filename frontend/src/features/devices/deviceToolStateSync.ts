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

  setActive(active:boolean){
    if(this.disposed||this.active===active)return
    this.active=active
    this.clear()
    if(active){
      if(this.pending)this.refreshAfterPending=true
      else void this.refresh()
    }
  }

  refresh():Promise<void>{
    if(this.disposed)return Promise.resolve()
    if(this.pending)return this.pending
    this.clear()
    // Defer read until pending is assigned, including synchronously resolved fixtures.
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

export function monitorElapsedSeconds(monitor:MonitorTask,receivedAt:number,now:number){
  const baseline=Math.max(0,Number(monitor.duration_seconds)||0)
  return baseline+(monitor.active&&!monitor.stopping?Math.max(0,now-receivedAt)/1000:0)
}

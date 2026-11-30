import { Monitor, Network, Settings2, Smartphone } from '../../themes/icons'

type AppSidebarModel = Record<string, any>

export function AppSidebar({model}:{model:AppSidebarModel}) {
  const { tab, setClipboardPopup, setTab, openSettings } = model as any
  return <aside className="sidebar">
        <nav className="settings-nav-list sidebar-primary-nav" data-scene-region="chrome" data-scene-key="window-sidebar" aria-label="主功能">
          <button data-control="listItem" className={`nav settings-nav-item${tab==='device'?' active':''}`} onClick={()=>{setClipboardPopup(false);setTab('device')}}><Smartphone size={16}/><span>手机工具</span></button>
          <button data-control="listItem" className={`nav settings-nav-item${tab==='pc-desktop'?' active':''}`} title="桌面工具" onClick={()=>{setClipboardPopup(false);setTab('pc-desktop')}}><Monitor size={16}/><span>桌面工具</span></button>
          <button data-control="listItem" className={`nav settings-nav-item${tab==='devicemesh'?' active':''}`} onClick={()=>{setClipboardPopup(false);setTab('devicemesh')}}><Network size={16}/><span>DeviceMesh</span></button>
          <button data-control="listItem" className={`nav settings-nav-item${tab==='settings'?' active':''}`} onClick={openSettings}><Settings2 size={16}/><span>设置</span></button>
        </nav>
      </aside>
}

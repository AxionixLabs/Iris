/** 主题包导入与导出操作行组件，导入后同步刷新运行时主题目录。 */
import {useState} from 'react'
import {api} from '../platform/nativeApi'
import {refreshThemeCatalog} from '../themes/themePackageRegistry'
import {Button} from './controls/Button'
import {Download,Save} from '../themes/icons'

export function ThemeBundleActions({themeId}:{themeId:string}){
 const [action,setAction]=useState<'import'|'export'|null>(null),[message,setMessage]=useState('')
 const run=async(install:boolean)=>{
  if(action)return
  setAction(install?'import':'export');setMessage('')
  try{
   const native=api(),result=install?await native?.import_theme_package?.():await native?.export_theme_package?.(themeId)
   if(!result?.ok)throw Error(result?.message||'当前宿主不支持主题包导入导出')
   if(result.cancelled)return
   if(install)await refreshThemeCatalog(true)
   setMessage(install?'主题已导入，可在上方界面风格中选择':'当前主题包已导出')
  }catch(error){setMessage(String(error instanceof Error?error.message:error))}finally{setAction(null)}
 }
 return <div className="setting-row"><div><b>主题包</b><span>{message||'仅导入可信来源的 .iristheme，主题可以包含场景脚本'}</span></div><div className="theme-switch">
  <Button variant="normal" className="tool" disabled={!!action} busy={action==='import'} icon={<Download size={14}/>} onClick={()=>void run(true)}>导入主题包</Button>
  <Button variant="normal" className="tool" disabled={!!action} busy={action==='export'} icon={<Save size={14}/>} onClick={()=>void run(false)}>导出当前主题包</Button>
 </div></div>
}

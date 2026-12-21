/** 调试模式下的测试包读取令牌（RELEASE_READ_TOKEN）加密配置行组件。 */
import {Button} from './controls/Button'
import {useEffect, useRef, useState} from 'react'
import {Eye, EyeOff, Save, Trash2} from '../themes/icons'
import {callReleaseApi, type ReleaseTokenSettings} from '../platform/nativeApi'
import '../styles/release-token-setting.css'

export function ReleaseTokenSetting({onSaved}:{onSaved:()=>void}) {
  const [settings,setSettings] = useState<ReleaseTokenSettings|null>(null)
  const [draft,setDraft] = useState('')
  const [visible,setVisible] = useState(false)
  const [loading,setLoading] = useState(true)
  const [action,setAction] = useState<'save'|'clear'|null>(null)
  const saving = action!==null
  const [message,setMessage] = useState('')
  const [error,setError] = useState(false)
  const mountedRef=useRef(true)
  const savingRef=useRef(false)
  useEffect(()=>{
    mountedRef.current=true
    let cancelled=false
    void callReleaseApi('get_release_token_settings').then(result=>{
      if(cancelled) return
      setSettings(result)
      if(!result.ok){setError(true);setMessage(result.message||'无法读取令牌配置')}
    }).catch(()=>{if(!cancelled){setError(true);setMessage('无法读取测试包令牌配置')}})
      .finally(()=>{if(!cancelled)setLoading(false)})
    return()=>{cancelled=true;mountedRef.current=false}
  },[])
  const save=async(clear=false)=>{
    if(savingRef.current||loading||(!clear&&!draft.trim())) return
    savingRef.current=true
    setAction(clear?'clear':'save')
    setMessage('')
    setError(false)
    try {
      const result=await callReleaseApi('save_release_token',clear?'':draft.trim())
      if(!mountedRef.current) return
      setError(!result.ok)
      setMessage(result.message||(result.ok?'令牌配置已保存':'令牌配置保存失败'))
      if(result.ok){setSettings(result);setDraft('');setVisible(false);onSaved()}
    } catch {if(mountedRef.current){setError(true);setMessage('令牌配置保存失败，请重试')}}
    finally {savingRef.current=false;if(mountedRef.current)setAction(null)}
  }
  const status=loading?'正在读取配置':settings?.source==='environment'?'已配置，当前使用环境变量':settings?.configured?'已配置，保存新值可替换':'未配置'
  return <div className="setting-row release-token-setting">
    <div className="release-token-label"><label htmlFor="release-read-token"><b>测试包读取令牌</b></label><span className="df-description-text">{status}</span></div>
    <form className="release-token-editor" aria-label="测试包读取令牌配置" onSubmit={event=>{event.preventDefault();void save()}}>
      <div className="release-token-input">
        <input data-control="field" id="release-read-token" className="text-field" type={visible?'text':'password'} value={draft} maxLength={8192} autoComplete="off" spellCheck={false} autoCapitalize="off" disabled={loading||saving} placeholder={settings?.configured?'输入新令牌以替换':'输入 RELEASE_READ_TOKEN'} onChange={event=>{setDraft(event.target.value);setMessage('')}}/>
        <Button variant="icon" type="button" className="icon-btn" aria-label={visible?'隐藏测试包令牌':'显示测试包令牌'} disabled={loading||saving||!draft} onClick={()=>setVisible(value=>!value)}>{visible?<EyeOff size={15}/>:<Eye size={15}/>}</Button>
      </div>
      <div className="release-token-actions">
        {settings?.source==='saved'&&<Button variant="delete" type="button" className="tool" disabled={loading||saving} onClick={()=>void save(true)} busy={action==='clear'} icon={<Trash2 size={15}/>}><span>清除配置</span></Button>}
        <Button busy={action==='save'} variant="confirm" type="submit" className="primary" disabled={loading||saving||!draft.trim()} icon={<Save size={15}/>}><span>保存令牌</span></Button>
      </div>
      <p className={`release-token-message df-description-text${error?' error':''}`} role="status">{message||'保存后立即生效，使用当前 Windows 用户加密存储'}</p>
    </form>
  </div>
}

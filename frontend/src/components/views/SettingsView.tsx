/** 设置页面视图：包含外观与布局、快捷键与截图、禅道与提单配置、系统设置及调试模式隐藏入口。 */
import {Loading,Progress} from '../controls/Loading'
import {Button} from '../controls/Button'
import {FontSizeField} from '../controls/FontSizeField'
import {ThemeBrand} from '../../themes/ThemeBrand'
import {themePackages,themePreviewVariables,normalizeThemePackage} from '../../themes/themePackages'
import type {OnlineThemeItem} from '../../themes/types'
import {ReleaseTokenSetting} from '../ReleaseTokenSetting'
import {ThemeBundleActions} from '../ThemeBundleActions'
import {useEffect,useState,useSyncExternalStore,type CSSProperties} from 'react'
import {subscribeThemeCatalog,themeCatalogRevision} from '../../themes/themePackageRegistry'
import { Camera, Check, ChevronDown, ChevronRight, Clipboard, Command, Download, Eye, EyeOff, FolderOpen, Globe2, Moon, PackageSearch, Plus, Power, RefreshCw, Save, Settings2, ShieldCheck, Sparkles, Sun, Trash2, Type, Video } from '../../themes/icons'


type SettingsViewModel = Record<string, any>

export function SettingsView({model}:{model:SettingsViewModel}) {
  useSyncExternalStore(subscribeThemeCatalog,themeCatalogRevision)
  const {applyingThemeId,deletingThemeId,deleteImportedTheme,aiTemplateAction,sceneThemeBusy,onlineThemes,selectSceneThemeCard,appliedTheme,appliedScene}=model
  const [confirmDeleteThemeId,setConfirmDeleteThemeId]=useState('')
  const [confirmUninstallIos,setConfirmUninstallIos]=useState(false)
  const [assetSaving,setAssetSaving]=useState(false)
  const toggleAssets=async(enabled:boolean)=>{
    setAssetSaving(true)
    try {
      const saved=await model.call('save_config',{device_assets_enabled:enabled})
      if(saved?.device_assets_enabled!==enabled){model.showToast('设备资产设置保存失败','error');return}
      model.setConfig((current:typeof model.config)=>({...current,device_assets_enabled:enabled}))
      model.showToast('配置已保存')
    } finally {setAssetSaving(false)}
  }
  const selectedTheme=normalizeThemePackage(appliedScene)
  const remoteItems:OnlineThemeItem[] = Array.isArray(onlineThemes?.items) ? onlineThemes.items : []
  const remoteById = new Map<string, OnlineThemeItem>(remoteItems.map(item => [item.id, item]))
  const installedCards = Object.values(themePackages)
    .sort((a, b) => (a.id === 'classic' ? -1 : b.id === 'classic' ? 1 : 0))
    .map(local => {
      const remote = remoteById.get(local.id)
      const hasUpdate = !!remote && !!local.bundle?.hash && remote.sha256.toLowerCase() !== local.bundle.hash.toLowerCase()
      return {
        id: local.id,
        name: local.name,
        description: local.description,
        installed: true as const,
        imported: local.source === 'imported',
        hasUpdate,
        size: remote?.size || 0,
      }
    })
  const remoteOnlyCards = remoteItems
    .filter(item => !Object.prototype.hasOwnProperty.call(themePackages, item.id))
    .map(remote => ({
      id: remote.id,
      name: remote.name,
      description: remote.description,
      installed: false as const,
      imported: false,
      hasUpdate: false,
      size: remote.size,
      previewUrl: remote.previewUrls?.[appliedTheme==='light'?'light':'dark'] || remote.previewUrl || '',
    }))
  const themeCards:Array<{id:string;name:string;description:string;installed:boolean;imported:boolean;hasUpdate:boolean;size:number;previewUrl?:string}> = [...installedCards, ...remoteOnlyCards]
  const installingId = String(onlineThemes?.installingId || '')
  const themePickerBusy = !!sceneThemeBusy || !!installingId || !!deletingThemeId
  const { settingsSection, setSettingsSection, config, changeTheme, updateFontSetting, formatFileSize, separateScreenBusy, changeSeparateScreenMode, saveConfig, hotkeyField, chooseScreenshotOutputDir, zentaoConfigExpanded, setZentaoConfigExpanded, zentaoConnection, zentaoLoading, zentaoPasswordVisible, setZentaoPasswordVisible, zentaoConfig, zentaoBusy, updateZentaoConfig, zentaoStatus, validateZentaoConfig, saveZentaoConfig, submissionRecordingRadiusOptions, normalizeSubmissionRecordingRadius, submissionEchoBusy, changeSubmissionEcho, aiTemplateBusy, aiPromptTemplates, aiTemplateEditorId, addAiPromptTemplate, selectAiTemplateEditor, aiTemplateDraftName, setAiTemplateDraftName, aiTemplateDraftPrompt, setAiTemplateDraftPrompt, deleteAiPromptTemplate, saveAiPromptTemplate, call, setConfig, showToast, formatEndpointHost, debugVersionDraft, setDebugVersionDraft, saveDebugVersion, disableDebugMode, updatePreviewEnabled, changeUpdatePreview, openEnvironmentDialog, setCacheClearDialog, updateState, runUpdateAction, debugUnlockClicksRef, refreshReleasePackages, iosPatchStatus, iosPatchBusy, installIosPatch, uninstallIosPatch } = model as any
  useEffect(()=>{if(settingsSection!=='appearance')setConfirmDeleteThemeId('');if(settingsSection!=='system')setConfirmUninstallIos(false)},[settingsSection])
  const updateButtonLabels: Record<string,string> = {
    checking: '检查中',
    downloading: updateState.total_bytes>0?`下载中 ${updateState.progress}%`:'下载中',
    applying: '正在应用',
    scheduled: '下次启动生效',
  }
  const updating=['checking','downloading','applying'].includes(updateState.status)
  const updateButtonLabel = updateButtonLabels[updateState.status] || '检查更新'
  return         <section className={`view settings-page settings-section-${settingsSection}`}>
          <div className="eyebrow" data-scene-region="toolbar" data-scene-key="settings-heading">设置</div>
          <nav className="settings-category-tabs" data-scene-region="toolbar" data-scene-key="settings-tabs" aria-label="设置分类">
            <button data-control="listItem" type="button" className={settingsSection==='appearance'?'active':''} onClick={()=>setSettingsSection('appearance')}><Moon size={15}/><span>外观与布局</span></button>
            <button data-control="listItem" type="button" className={settingsSection==='hotkeys'?'active':''} onClick={()=>setSettingsSection('hotkeys')}><Command size={15}/><span>快捷与截图</span></button>
            <button data-control="listItem" type="button" className={settingsSection==='zentao'?'active':''} onClick={()=>setSettingsSection('zentao')}><Sparkles size={15}/><span>提单配置</span></button>
            <button data-control="listItem" type="button" className={settingsSection==='system'?'active':''} onClick={()=>setSettingsSection('system')}><Settings2 size={15}/><span>系统设置</span></button>
          </nav>
          <div className={`settings-layout settings-section-${settingsSection}`}>
            {settingsSection==='appearance'&&config.debug_version_editable&&<section data-control="card" className="settings-group separate-screen-setting-group" data-scene-region="panel" data-scene-key="settings-separate" data-scene-decoration="edge"><label className="setting-row"><div><b>分离模式{separateScreenBusy&&<Loading size="compact"/>}</b><span>主页面隐藏实时屏幕，并为当前设备单独打开 scrcpy</span></div><input type="checkbox" checked={!!config.separate_screen_mode} disabled={separateScreenBusy} onChange={event=>void changeSeparateScreenMode(event.target.checked)}/></label></section>}
            <div className="appearance-settings-pair" hidden={settingsSection!=='appearance'}>
              <section data-control="card" className="settings-group appearance-settings-group scene-theme-setting-group" data-scene-region="panel" data-scene-key="settings-appearance" data-scene-decoration="edge">
                <div data-control-part="icon" className="settings-category"><Moon size={16}/><div><b>外观</b><span>亮暗模式与界面风格</span></div></div>
                <div className="setting-row"><div><b>主题</b><span>切换后立即应用</span></div><div className="theme-switch" role="group" aria-label="主题">
                  <button data-control="listItem" type="button" className={appliedTheme==='dark'?'theme-option active':''} onClick={()=>void changeTheme('dark')}><Moon size={14}/>暗色</button>
                  <button data-control="listItem" type="button" className={appliedTheme==='light'?'theme-option active':''} onClick={()=>void changeTheme('light')}><Sun size={14}/>亮色</button>
                </div></div>
                <label className="setting-row"><div><b>桌面悬浮球</b><span>贴边常驻桌面，移入或点击展开截图、剪贴板与 AI 提单快捷入口</span></div><input type="checkbox" role="switch" aria-label="桌面悬浮球" checked={config.floating_ball_enabled!==false} onChange={event=>void saveConfig({floating_ball_enabled:event.target.checked})}/></label>
                {config.floating_ball_enabled!==false&&<div className="setting-row"><div><b>悬浮球贴边位置</b><span>可直接在桌面拖动悬浮球跨边切换</span></div><div className="theme-switch" role="group" aria-label="悬浮球贴边位置">
                  <button data-control="listItem" type="button" className={(config.floating_ball_side||'right')==='left'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({floating_ball_side:'left'})}>左侧</button>
                  <button data-control="listItem" type="button" className={(config.floating_ball_side||'right')!=='left'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({floating_ball_side:'right'})}>右侧</button>
                </div></div>}
                {config.debug_version_editable&&<div className="setting-row"><div><b>界面缩放</b><span>{String(config.ui_scale||'auto')==='auto'?`按屏幕分辨率自动适配（当前 ${Math.round((Number(config.effective_ui_scale)||1)*100)}%）`:'应用到主窗口与独立弹窗，切换后立即生效'}</span></div><div className="theme-switch" role="group" aria-label="界面缩放">
                  {[
                    {value:'auto',label:'自动'},
                    {value:'0.9',label:'90%'},
                    {value:'1',label:'100%'},
                    {value:'1.1',label:'110%'},
                    {value:'1.25',label:'125%'},
                  ].map(option=><button data-control="listItem" key={option.value} type="button" className={String(config.ui_scale||'auto')===option.value?'theme-option active':'theme-option'} onClick={()=>void saveConfig({ui_scale:option.value})}>{option.label}</button>)}
                </div></div>}
                <div className="setting-row scene-theme-setting">
                  <div className="scene-theme-header">
                    <div className="scene-theme-header-copy">
                      <b>界面风格</b>
                      <span>{themePackages[selectedTheme]?.description || '简洁面板与 Windows 原生毛玻璃'}</span>
                      {onlineThemes?.error && <small className="scene-theme-online-error">{onlineThemes.error}</small>}
                    </div>
                    <Button variant="icon" type="button" className="icon-btn" title="刷新线上主题列表" aria-label="刷新线上主题列表" disabled={!!onlineThemes?.loading} onClick={()=>void onlineThemes?.refresh()} busy={!!onlineThemes?.loading} icon={<RefreshCw size={14}/>}/>
                  </div>
                  <div className="scene-theme-options" role="group" aria-label="界面风格">
                    {themeCards.map(card=>{
                      const active = card.installed && selectedTheme===card.id
                      const downloading = installingId===card.id
                      const applying = applyingThemeId===card.id
                      const deleting = deletingThemeId===card.id
                      const confirmingDelete = confirmDeleteThemeId===card.id
                      const pending = downloading||applying||deleting
                      return <div className={`scene-theme-card-slot${confirmingDelete?' is-confirming-delete':''}`} key={card.id}
                        onMouseLeave={()=>{if(confirmingDelete&&!deleting)setConfirmDeleteThemeId('')}}
                        onKeyDown={event=>{if(event.key==='Escape'&&confirmingDelete){event.stopPropagation();setConfirmDeleteThemeId('')}}}>
                        <button data-control="card" type="button" title={card.description} className={active?'scene-theme-option active':'scene-theme-option'} aria-pressed={active} aria-busy={pending||undefined} aria-disabled={themePickerBusy||undefined} disabled={themePickerBusy} onClick={()=>void selectSceneThemeCard(card.id,!card.installed,card.hasUpdate)}>
                        {card.installed ? (
                          <i className={pending?'scene-theme-swatch is-'+card.id+' is-downloading':'scene-theme-swatch is-'+card.id} style={themePreviewVariables(card.id,appliedTheme)} aria-hidden="true">
                            {pending && (
                              <span className="scene-theme-download-indicator" aria-hidden="true">
                                <Loading/>
                              </span>
                            )}
                            {pending ? <em className="scene-theme-badge">{deleting?'删除中':applying?'应用中':'下载中'}</em> : card.hasUpdate ? <em className="scene-theme-badge">可更新</em> : null}
                          </i>
                        ) : card.previewUrl ? (
                          <i className={downloading?'scene-theme-swatch is-remote-preview is-downloading':'scene-theme-swatch is-remote-preview'} style={{'--df-region-page':`url(${JSON.stringify(card.previewUrl)}) center / cover no-repeat, var(--df-color-inset)`} as CSSProperties} aria-hidden="true">
                            <span className="scene-theme-download-indicator" aria-hidden="true">
                              {downloading ? <Loading/> : <Download size={16}/>}
                            </span>
                            <em className="scene-theme-badge">{downloading ? '下载中...' : formatFileSize(card.size)}</em>
                          </i>
                        ) : (
                          <i className="scene-theme-swatch is-remote" aria-hidden="true">
                            <span className="scene-theme-remote-overlay">
                              {downloading ? <Loading/> : <Download size={18}/>}
                              <small>{downloading ? '下载中...' : formatFileSize(card.size)}</small>
                            </span>
                          </i>
                        )}
                        <div className="scene-theme-name">
                          <b>{card.name}</b>
                          {pending ? null
                            : card.hasUpdate ? <Download size={14} className="scene-theme-action-icon" aria-hidden="true"/>
                            : active ? <Check size={14} className="scene-theme-check" aria-hidden="true"/>
                            : !card.installed ? <Download size={14} className="scene-theme-action-icon is-muted" aria-hidden="true"/>
                            : null}
                        </div>
                      </button>
                      {card.installed&&card.imported&&!pending&&(confirmingDelete
                        ? <Button variant="deleteConfirm" type="button" className="scene-theme-delete-btn is-confirm" disabled={themePickerBusy} aria-label={`确认删除${card.name}主题`} onClick={event=>{event.stopPropagation();setConfirmDeleteThemeId('');void deleteImportedTheme(card.id)}}>确认删除</Button>
                        : <Button iconOnly variant="delete" type="button" className="scene-theme-delete-btn" disabled={themePickerBusy} title={`删除已导入主题「${card.name}」`} aria-label={`删除${card.name}主题`} onClick={event=>{event.stopPropagation();setConfirmDeleteThemeId(card.id)}}><Trash2 size={13}/></Button>)}
                      </div>
                    })}
                  </div>
                </div>
              </section>
            </div>
            {settingsSection==='appearance'&&config.debug_version_editable&&<section data-control="card" className="settings-group font-settings-group" data-scene-region="panel" data-scene-key="settings-fonts" data-scene-decoration="edge">
              <div data-control-part="icon" className="settings-category"><Type size={16}/><div><b>字体</b><span>失焦或按回车后应用，字号范围 8–48</span></div></div>
              {[
                {key:'font_app_title_size',label:'应用标题',description:'品牌名称与应用标识',fallback:15},
                {key:'font_feature_title_size',label:'功能标题',description:'页面和功能区标题',fallback:28},
                {key:'font_feature_body_size',label:'功能正文',description:'按钮、记录和设置项文字',fallback:13},
                {key:'font_description_size',label:'描述文本',description:'辅助说明、状态和提示信息',fallback:11},
              ].map(({key,label,description,fallback})=><div className="setting-row font-setting-row" key={key}>
                <div><b>{label}</b><span>{description}</span></div>
                <div className="font-setting-control"><FontSizeField label={label} value={config[key]??fallback} onCommit={value=>updateFontSetting(key,value)}/></div>
              </div>)}
            </section>}
            <section data-control="card" className="settings-group" data-scene-region="panel" data-scene-key="settings-hotkeys" hidden={settingsSection!=='hotkeys'} data-scene-decoration="edge"><div data-control-part="icon" className="settings-category"><Command size={16}/><div><b>快捷键</b><span>点击输入区后按下组合键，再确认或取消</span></div></div>{hotkeyField('hotkey','打开前台','显示主窗口并置于前台')}{hotkeyField('ai_submission_hotkey','AI 一键提单','打开手机工具并进入提单流程')}{hotkeyField('screenshot_hotkey','区域截图','启动全屏截图工具')}{hotkeyField('clipboard_hotkey','剪贴板历史','打开剪贴板弹出页')}</section>
            <section data-control="card" className="settings-group" data-scene-region="panel" data-scene-key="settings-screenshot" hidden={settingsSection!=='hotkeys'} data-scene-decoration="edge"><div data-control-part="icon" className="settings-category"><Camera size={16}/><div><b>截图</b><span>截图文件的保存位置</span></div></div><div className="setting-row screenshot-path-row"><div><b>保存路径</b><span>保存按钮会直接写入此文件夹</span></div><div className="screenshot-path-control"><input data-control="field" className="text-field path-field" readOnly value={config.screenshot_output_dir} placeholder="请选择截图保存文件夹"/><Button variant="normal" type="button" className="tool screenshot-path-button" onClick={()=>void chooseScreenshotOutputDir()}><FolderOpen size={15}/>选择文件夹</Button></div></div></section>
            <section data-control="card" className={`settings-group zentao-settings-group${zentaoConfigExpanded?'':' is-collapsed'}`} data-scene-region="panel" data-scene-key="settings-zentao" hidden={settingsSection!=='zentao'} data-scene-decoration="edge"><div data-control-part="icon" className="settings-category zentao-category-toggle" role="button" tabIndex={0} title={zentaoConfigExpanded?'收起禅道配置':'展开禅道配置'} aria-label={zentaoConfigExpanded?'收起禅道配置':'展开禅道配置'} aria-expanded={zentaoConfigExpanded} aria-controls="zentao-config-form" onClick={()=>setZentaoConfigExpanded((value:boolean)=>!value)} onKeyDown={event=>{if(event.key!=='Enter'&&event.key!==' ')return;event.preventDefault();setZentaoConfigExpanded((value:boolean)=>!value)}}><Globe2 className="settings-feature-icon" size={16}/><div><b>禅道配置</b><span>{!zentaoConfigExpanded&&zentaoConnection.status==='online'?`已连接${zentaoConnection.username?` · ${zentaoConnection.username}`:''}`:'连接地址、登录凭据与会话'}</span></div>{zentaoLoading&&<Loading className="zentao-loading"/>}<span className="zentao-collapse-indicator" aria-hidden="true">{zentaoConfigExpanded?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span></div>{zentaoConfigExpanded&&<form id="zentao-config-form" className="zentao-form" onSubmit={e=>{e.preventDefault();void saveZentaoConfig()}}><label className="setting-row zentao-setting-row"><div><b>禅道地址</b><span>禅道站点根地址</span></div><input data-control="field" className="text-field zentao-input" type="url" required autoComplete="url" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.address} onChange={e=>updateZentaoConfig('address',e.target.value)} placeholder="https://zentao.example.com"/></label><label className="setting-row zentao-setting-row"><div><b>用户名</b><span>用于登录禅道的账号</span></div><input data-control="field" className="text-field zentao-input" type="text" required autoComplete="username" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.username} onChange={e=>updateZentaoConfig('username',e.target.value)}/></label><label className="setting-row zentao-setting-row"><div><b>密码</b><span>使用 Windows 当前用户密钥加密保存</span></div><div className="zentao-password-control"><input data-control="field" className="text-field zentao-input" type={zentaoPasswordVisible?'text':'password'} required autoComplete="current-password" disabled={zentaoLoading||!!zentaoBusy} value={zentaoConfig.password} onChange={e=>updateZentaoConfig('password',e.target.value)}/><Button variant="icon" type="button" className="zentao-password-toggle" title={zentaoPasswordVisible?'隐藏密码':'显示密码'} aria-label={zentaoPasswordVisible?'隐藏密码':'显示密码'} disabled={zentaoLoading||!!zentaoBusy} onClick={()=>setZentaoPasswordVisible((value:boolean)=>!value)}>{zentaoPasswordVisible?<EyeOff size={16}/>:<Eye size={16}/>}</Button></div></label><div className="zentao-config-footer"><div className={`zentao-status${zentaoStatus?` ${zentaoStatus.kind}`:''}`} role="status" aria-live="polite">{zentaoStatus?.message||(zentaoConfig.address?'已读取本地配置':'尚未配置')}</div><div className="zentao-actions"><Button busy={zentaoBusy==='validate'} variant="normal" type="button" className="tool" disabled={zentaoLoading||!!zentaoBusy} onClick={()=>void validateZentaoConfig()} icon={<ShieldCheck size={15}/>}>验证连接</Button><Button busy={zentaoBusy==='save'} variant="confirm" type="submit" className="primary" disabled={zentaoLoading||!!zentaoBusy} icon={<Save size={15}/>}>保存配置</Button></div></div></form>}</section>
            <section data-control="card" className="settings-group recording-attachment-settings-group" data-scene-region="panel" data-scene-key="settings-recording" hidden={settingsSection!=='zentao'} data-scene-decoration="edge"><div className="setting-row"><div><b data-control-part="icon" className="setting-title-with-icon"><Video className="settings-feature-icon" size={16}/>录屏范围</b></div><div className="theme-switch" role="group" aria-label="录屏保留范围">{submissionRecordingRadiusOptions.map((seconds:number)=><button data-control="listItem" type="button" key={seconds} className={normalizeSubmissionRecordingRadius(config.submission_recording_radius_seconds)===seconds?'theme-option active':'theme-option'} onClick={()=>void saveConfig({submission_recording_radius_seconds:seconds})}>{seconds} 秒</button>)}</div></div></section>
            <section data-control="card" className="settings-group submission-echo-settings-group" data-scene-region="panel" data-scene-key="settings-echo" hidden={settingsSection!=='zentao'} data-scene-decoration="edge">
              <label className="setting-row"><div><b data-control-part="icon" className="setting-title-with-icon"><Eye className="settings-feature-icon" size={16}/>提单回显{submissionEchoBusy&&<Loading size="compact"/>}</b></div><input type="checkbox" role="switch" aria-label="提单回显" checked={config.submission_echo!==false} disabled={submissionEchoBusy} onChange={event=>void changeSubmissionEcho(event.target.checked)}/></label>
            </section>
            <section data-control="card" className="settings-group ai-template-settings-group" data-scene-region="panel" data-scene-key="settings-ai" hidden={settingsSection!=='zentao'} data-scene-decoration="edge">
              <div data-control-part="icon" className="settings-category"><Sparkles className="settings-feature-icon" size={16}/><div><b>提示词模板</b><span>本地模板可独立使用。服务端仅在模板名称完全一致时追加提示词。</span></div></div>
              <div className="ai-template-manager">
                <div className="ai-template-list-panel">
                  <div className="ai-template-list-heading"><span>模板列表</span><Button variant="icon" busy={aiTemplateAction==='add'} icon={<Plus size={15}/>} type="button" title="新增提示词模板" aria-label="新增提示词模板" disabled={aiTemplateBusy||aiPromptTemplates.length>=20} onClick={()=>void addAiPromptTemplate()}/></div>
                  <div className="ai-template-list">{aiPromptTemplates.map((template:any)=><button data-control="listItem" type="button" key={template.id} className={template.id===aiTemplateEditorId?'active':''} onClick={()=>selectAiTemplateEditor(template)}><Sparkles size={14}/><span>{template.name}</span></button>)}</div>
                </div>
                <div className="ai-template-editor">
                  <label><span>模板名称</span><input data-control="field" type="text" maxLength={80} disabled={aiTemplateBusy} value={aiTemplateDraftName} onChange={event=>setAiTemplateDraftName(event.target.value)} placeholder="输入自定义模板名称"/></label>
                  <label><span>系统提示词</span><textarea data-control="field" maxLength={12000} disabled={aiTemplateBusy} value={aiTemplateDraftPrompt} onChange={event=>setAiTemplateDraftPrompt(event.target.value)} rows={10}/></label>
                  <div className="ai-template-editor-footer"><span>至少保留一个模板，最多 20 个</span><div><Button variant="delete" type="button" className="tool danger-action" title="删除提示词模板" disabled={aiTemplateBusy||aiPromptTemplates.length<=1} onClick={()=>void deleteAiPromptTemplate()} busy={aiTemplateAction==='delete'} icon={<Trash2 size={15}/>}><span>删除</span></Button><Button busy={aiTemplateAction==='save'} variant="confirm" type="button" className="primary" title="保存提示词模板修改" disabled={aiTemplateBusy||!aiTemplateDraftName.trim()||!aiTemplateDraftPrompt.trim()} onClick={()=>void saveAiPromptTemplate()} icon={<Save size={15}/>}><span>保存修改</span></Button></div></div>
                </div>
              </div>
            </section>
            <section data-control="card" className="settings-group" data-scene-region="panel" data-scene-key="settings-startup" hidden={settingsSection!=='system'} data-scene-decoration="edge"><div data-control-part="icon" className="settings-category"><Clipboard size={16}/><div><b>启动与记录</b><span>{config.debug_version_editable?'后台运行、环境切换与历史容量':'后台运行与历史容量'}</span></div></div><label className="setting-row"><div><b>开机时启动</b><span>登录 Windows 后自动运行</span></div><input type="checkbox" checked={!!config.startup_enabled} onChange={async e=>{const r=await call('set_startup',e.target.checked);if(r?.ok){setConfig({...config,startup_enabled:e.target.checked});showToast(e.target.checked?'已启用开机启动':'已关闭开机启动')}else showToast(r?.message||'设置失败')}}/></label>{config.debug_version_editable&&<div className="setting-row analysis-endpoint-row"><div><b>环境切换</b><span>切换本地调试与线上服务</span></div><div className="analysis-endpoint-control"><div className="theme-switch" role="group" aria-label="运行环境"><button data-control="listItem" type="button" className={config.analysis_endpoint_effective_mode==='local'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({analysis_endpoint_mode:'local'})}>本地调试</button><button data-control="listItem" type="button" className={config.analysis_endpoint_effective_mode==='online'?'theme-option active':'theme-option'} onClick={()=>void saveConfig({analysis_endpoint_mode:'online'})}>线上服务</button></div><code title={formatEndpointHost(config.analysis_endpoint)}>{formatEndpointHost(config.analysis_endpoint)}</code></div></div>}{config.debug_version_editable&&<label className="setting-row"><div><b>发起人统计上报</b><span>仅对当前服务（{formatEndpointHost(config.analysis_endpoint)}）生效，服务端升级支持后开启</span></div><input type="checkbox" role="switch" aria-label="发起人统计上报" checked={!!config.submitter_stats_enabled} onChange={event=>{const endpoint=String(config.analysis_endpoint||'').trim().replace(/\/+$/,'').toLowerCase();const existing=(Array.isArray(config.submitter_stats_endpoints)?config.submitter_stats_endpoints:[]).map((item:unknown)=>String(item||'').trim().replace(/\/+$/,'').toLowerCase()).filter(Boolean);const next=event.target.checked?Array.from(new Set([...existing,...(endpoint?[endpoint]:[])])):existing.filter((item:string)=>item!==endpoint);void saveConfig({submitter_stats_endpoints:next})}}/></label>}{config.debug_version_editable&&<div className="setting-row"><div><b>调试版本号</b><span>修改后用于验证应用更新的版本比较逻辑</span></div><div className="debug-version-control"><input data-control="field" className="text-field" type="text" maxLength={32} value={debugVersionDraft} onChange={event=>setDebugVersionDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')void saveDebugVersion()}}/><Button variant="confirm" type="button" className="primary" disabled={!debugVersionDraft.trim()||debugVersionDraft.trim()===config.current_version} onClick={()=>void saveDebugVersion()}><Check size={15}/>应用</Button></div></div>}{settingsSection==='system'&&config.debug_version_editable&&<ReleaseTokenSetting onSaved={refreshReleasePackages}/>}{settingsSection==='system'&&config.debug_version_editable&&<ThemeBundleActions themeId={selectedTheme}/>}
              <label className="setting-row">
                <div><b>设备资产管理</b><span>自动投屏和自动监听改为手动。连接手机时弹窗并使用禅道账号和 IMEI 查询内网资产台账</span></div>
                <input type="checkbox" role="switch" aria-label="设备资产管理" disabled={assetSaving} checked={!!config.device_assets_enabled}
                  onChange={event=>void toggleAssets(event.target.checked)}/>
              </label>
              {config.debug_version_editable&&<label className="setting-row">
                <div><b>模拟更新样式</b><span>在设置和桌面工具页左下角显示更新预览</span></div>
                <input type="checkbox" role="switch" aria-label="模拟更新样式" checked={updatePreviewEnabled}
                  onChange={event=>changeUpdatePreview(event.target.checked)}/>
              </label>}
{config.debug_version_editable&&<div className="setting-row"><div><b>调试模式</b><span>关闭后隐藏调试配置</span></div><Button variant="normal" type="button" className="tool" onClick={()=>void disableDebugMode()}><Power size={15}/>关闭调试模式</Button></div>}<div className="setting-row"><div><b>环境检测</b><span>检测 ADB、scrcpy、FFmpeg 与扩展依赖</span></div><Button variant="normal" type="button" className="tool environment-check-entry" onClick={openEnvironmentDialog}><PackageSearch size={15}/>检测环境</Button></div><div className="setting-row ios-patch-setting"><div><b>iOS 扩展补丁</b><span>{iosPatchStatus?.installed?`已安装${iosPatchStatus.installed_version?` v${iosPatchStatus.installed_version}`:''}${iosPatchStatus.update_available&&iosPatchStatus.remote_version?` · 可更新至 v${iosPatchStatus.remote_version}`:''}${iosPatchStatus.apple_service_available?' · 支持 iPhone 日志与投屏':' · 未检测到 Apple USB 驱动服务'}`:`可选补丁包，从 Z 盘/内网下载安装后支持 iPhone 设备识别、日志与 AirPlay 投屏${iosPatchStatus?.remote_available&&iosPatchStatus?.remote_version?`（可用 v${iosPatchStatus.remote_version}）`:''}`}</span></div><div className="ios-patch-actions">{!iosPatchStatus?.installed?<Button busy={iosPatchBusy==='install'} variant="confirm" type="button" className="primary" disabled={!!iosPatchBusy} onClick={()=>void installIosPatch()} icon={<Download size={15}/>}>下载安装</Button>:confirmUninstallIos?<><Button variant="cancel" type="button" className="tool" disabled={!!iosPatchBusy} onClick={()=>setConfirmUninstallIos(false)}>取消</Button><Button busy={iosPatchBusy==='uninstall'} variant="deleteConfirm" type="button" className="tool danger-action" disabled={!!iosPatchBusy} onClick={async()=>{await uninstallIosPatch();setConfirmUninstallIos(false)}} icon={<Trash2 size={15}/>}>确认卸载</Button></>:<>{iosPatchStatus.update_available&&<Button busy={iosPatchBusy==='install'} variant="normal" type="button" className="tool" disabled={!!iosPatchBusy} onClick={()=>void installIosPatch()} icon={<Download size={15}/>}>更新补丁</Button>}<Button variant="delete" type="button" className="tool danger-action" disabled={!!iosPatchBusy} onClick={()=>setConfirmUninstallIos(true)} icon={<Trash2 size={15}/>}>卸载</Button></>}</div></div>{config.debug_version_editable&&<label className="setting-row clipboard-history-limit-setting"><div><b>剪贴板历史上限</b><span>控制本地保留的最大数量</span></div><select data-control="dropdown" value={config.clipboard_history_limit} onChange={e=>saveConfig({clipboard_history_limit:Number(e.target.value)})}><option value={50}>50 条</option><option value={100}>100 条</option><option value={200}>200 条</option><option value={500}>500 条</option></select></label>}<div className="setting-row device-cache-setting"><div><b>设备缓存</b><span>清空 Documents\Iris\DeviceTools 中的日志、录屏及监听数据</span></div><Button variant="delete" type="button" className="tool danger-action" onClick={()=>setCacheClearDialog(true)}><Trash2 size={15}/>清空缓存</Button></div></section>
            {settingsSection==='system'&&<section data-control="card" className="settings-group pc-start-tool-setting" data-scene-region="panel" data-scene-key="settings-start-tool" data-scene-decoration="edge"><div data-control-part="icon" className="settings-category"><div><b>默认启动工具</b><span>下次启动生效</span></div></div><label className="setting-row"><div><b>启动页面</b><span>{config.device_assets_enabled?'设备资产管理已开启，桌面工具启动时也会检测手机连接':'桌面工具启动时不监听手机设备，进入手机工具后启用'}</span></div><select data-control="dropdown" aria-label="默认启动工具" value={config.default_start_tab==='pc-desktop'?'pc-desktop':'device'} onChange={event=>void saveConfig({default_start_tab:event.target.value})}><option value="device">手机工具</option><option value="pc-desktop">桌面工具</option></select></label></section>}
          </div>
          <div data-control="card" className="about-card" data-scene-region="panel" data-scene-key="settings-about" data-scene-decoration="edge"><button type="button" className="brand-mark about-debug-unlock" aria-label="Iris" onClick={()=>{if(config.debug_version_editable)return;const now=Date.now();const clicks=[...debugUnlockClicksRef.current.filter((value:number)=>now-value<3000),now];debugUnlockClicksRef.current=clicks;if(clicks.length<5)return;debugUnlockClicksRef.current=[];void call('enable_debug_mode').then((result:any)=>{if(!result?.ok){showToast(result?.message||'无法开启调试模式');return}setConfig((previous:any)=>({...previous,...result,debug_version_editable:true}));showToast('调试模式已开启')})}}><ThemeBrand/></button><div><b>Iris</b><span className="about-version">版本：{config.current_version}</span>{updateState.status==='downloading'&&<Progress label="更新下载进度" value={updateState.total_bytes>0?updateState.progress:undefined}/>}</div><Button busy={updating} variant="normal" type="button" className="about-update-button tool" title={updateState.status==='downloading'?`${updateState.progress}% · ${formatFileSize(updateState.bytes_received)} / ${formatFileSize(updateState.total_bytes)}`:updateState.message} onClick={()=>void runUpdateAction()} icon={<RefreshCw size={14}/>}><span>{updateButtonLabel}</span></Button></div>
        </section>

}

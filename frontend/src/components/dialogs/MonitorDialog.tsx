/** 手机监听确认弹窗与 AI 一键提单表单弹窗（支持录屏时间轴抽帧与补充截图）。 */
import {Loading} from '../controls/Loading'
import {Button} from '../controls/Button'
import { Bug, Check, ChevronDown, CircleAlert, Image as ImageIcon, Plus, RotateCcw, Save, Sparkles, Video, X } from '../../themes/icons'
import { MonitorSnapshotCanvas } from '../../features/monitor/MonitorSnapshotCanvas'

type MonitorDialogModel = Record<string, any>

export function MonitorDialog({model}:{model:MonitorDialogModel}) {

  const { dialogMode, monitorDialog, monitorSession, activeTheme, beginDialogDrag, monitorBusy, closeNativeDialog, cancelPhoneMonitorAiReport, monitorDeleteUnusedLogs, setMonitorDeleteUnusedLogs, finishPhoneMonitorWithoutBug, confirmPhoneMonitorBug, monitorPreparingReport, monitorAiSupplement, setMonitorAiSupplement, monitorScreenshotPreview, openSupplementalImagePreview, monitorPreviewSegment, monitorPreviewMounted, monitorPreviewRef, monitorFrames, monitorPreviewState, monitorTemplateSelectRef, monitorTemplateMenuOpen, setMonitorTemplateMenuOpen, monitorAiTemplate, aiPromptTemplates, setMonitorAiTemplateId, setMonitorSystemPromptDraft, monitorRestoredSystemPromptRef, rememberLastAiTemplate, aiTemplateBusy, monitorSystemPromptDraft, saveMonitorSystemPrompt, pasteMonitorSupplementalImages, monitorExpectedImages, monitorImagePasting, chooseMonitorSupplementalImages, monitorSupplementalImages, setMonitorSupplementalImages, monitorActualImages, monitorIncludeDefectFrame, setMonitorIncludeDefectFrame, monitorActualImageCount, monitorActualImagesMissing, currentMonitorDefectFrame, formatPreciseElapsed, openMonitorFrameInViewer, monitorTimelineMax, monitorDefectSecond, rangeProgressStyle, beginMonitorTimelineInteraction, setMonitorTimelinePosition, updateMonitorTimelinePreview, monitorTimelineInteractingRef, monitorAnalysisRecordId, submitPhoneMonitorAiAnalysis, monitorPreconditionVisible, monitorPreconditionTestVersion, setMonitorPreconditionTestVersion, monitorPreconditionOsVersion, setMonitorPreconditionOsVersion } = model as any
  return <>
    {(!dialogMode||dialogMode==='monitor-confirm'||dialogMode==='monitor-report')&&monitorDialog&&monitorSession&&<div className={`monitor-dialog-backdrop workflow-dialog-root theme-${activeTheme}${dialogMode?' monitor-dialog-window-backdrop':' embedded-dialog-root'}`} role="presentation">
      <section className={`monitor-dialog${monitorDialog==='ai-report'?' monitor-dialog-report':''}${dialogMode?' monitor-dialog-window':''}`} data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="monitor-dialog-title">
        {dialogMode&&<header className="monitor-window-titlebar dialog-drag-region" onMouseDown={event=>{if(event.button===0)beginDialogDrag()}}>
          <div><span>{monitorDialog==='confirm'?<Bug size={16}/>:<Sparkles size={16}/>}</span><b id="monitor-dialog-title">{monitorDialog==='confirm'?'本次监听是否发现 Bug？':monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</b></div>
          <Button variant="icon" type="button" title="关闭窗口" aria-label="关闭窗口" disabled={!!monitorBusy} onMouseDown={event=>event.stopPropagation()} onClick={()=>void (monitorDialog==='confirm'?closeNativeDialog({action:'closed'}):cancelPhoneMonitorAiReport())}><X size={17}/></Button>
        </header>}
        {monitorDialog==='confirm'?<>
          {!dialogMode&&<><div className="monitor-dialog-icon"><Bug size={22}/></div><div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">本次监听是否发现 Bug？</h2><p>选择“是”后保留当前数据并进入提单，选择“否”将继续当前采集。</p></div></>}
          <div className={dialogMode?'monitor-dialog-window-body':''}>
            <label className="monitor-cleanup-option"><input type="checkbox" checked={monitorDeleteUnusedLogs} disabled={monitorBusy} onChange={event=>setMonitorDeleteUnusedLogs(event.target.checked)}/><span>删除当前日志并重新开始录制</span></label>
            <div className="monitor-dialog-actions"><Button variant={monitorDeleteUnusedLogs?'delete':'cancel'} type="button" className={monitorDeleteUnusedLogs?'tool danger-action':'tool'} busy={model.monitorAction==='discard'} disabled={monitorBusy} onClick={()=>void finishPhoneMonitorWithoutBug()}>否</Button><Button variant="confirm" type="button" className="primary" disabled={monitorBusy} onClick={()=>void confirmPhoneMonitorBug()}>是</Button></div>
          </div>
        </>:<>
          {!dialogMode&&<><div className="monitor-dialog-icon"><Sparkles size={22}/></div><div className="monitor-dialog-heading"><h2 id="monitor-dialog-title">{monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</h2><p>{monitorPreparingReport?'正在停止录屏并整理提单数据，其他内容可以先填写。':monitorSession.screenshot_only?'当前框选截图已作为实际结果带入，可直接补充预期结果和说明。':'缺陷节点截图、实际结果和预期结果图片将与日志、录屏一并提交。'}</p></div></>}
          <div className="monitor-report-layout">
            <div className={`monitor-preview-panel${monitorSession.screenshot_only?' screenshot-preview-panel':''}`}>
              {monitorSession.screenshot_only?<>
                <div className="monitor-preview-heading"><span><ImageIcon size={15}/>截图预览</span></div>
                <div className={`monitor-preview-stage screenshot-preview-stage${monitorScreenshotPreview&&!monitorBusy?' clickable':''}`} data-scene-region="media" data-scene-key="monitor-screenshot"
                  role={monitorScreenshotPreview&&!monitorBusy?'button':undefined}
                  tabIndex={monitorScreenshotPreview&&!monitorBusy?0:undefined}
                  title={monitorScreenshotPreview&&!monitorBusy?'点击用系统图片查看器查看当前截图':undefined}
                  onClick={()=>{if(monitorScreenshotPreview&&!monitorBusy)void openSupplementalImagePreview(monitorScreenshotPreview)}}
                  onKeyDown={event=>{if(monitorScreenshotPreview&&!monitorBusy&&(event.key==='Enter'||event.key===' ')){event.preventDefault();void openSupplementalImagePreview(monitorScreenshotPreview)}}}>
                  {monitorScreenshotPreview?.preview_data?<img src={monitorScreenshotPreview.preview_data} alt="当前提单截图"/>:<div className="monitor-preview-empty"><ImageIcon size={25}/><span>截图预览不可用</span></div>}
                </div>
              </>:<>
                <div className="monitor-preview-heading"><span><Video size={15}/>录屏预览</span></div>
                <div className={`monitor-preview-stage${!monitorPreparingReport&&monitorPreviewSegment?' clickable':''}`} data-scene-region="media" data-scene-key="monitor-video" role={!monitorPreparingReport&&monitorPreviewSegment?'button':undefined} tabIndex={!monitorPreparingReport&&monitorPreviewSegment?0:undefined} title={!monitorPreparingReport&&monitorPreviewSegment?'点击用系统图片查看器查看当前帧':undefined} onClick={()=>{if(!monitorPreparingReport)void openMonitorFrameInViewer()}} onKeyDown={event=>{if(!monitorPreparingReport&&monitorPreviewSegment&&(event.key==='Enter'||event.key===' ')){event.preventDefault();void openMonitorFrameInViewer()}}}>
                  {monitorPreparingReport?<div className="monitor-preview-empty"><Loading size="panel"/><span>正在停止录屏并整理预览</span></div>:monitorPreviewSegment?<>
                    {monitorPreviewMounted&&<video key={monitorPreviewSegment.url} ref={monitorPreviewRef} src={monitorPreviewSegment.url} crossOrigin="anonymous" muted playsInline preload="metadata" onLoadStart={monitorFrames.onLoadStart} onLoadedMetadata={event=>{monitorFrames.queueSeek(event.currentTarget)}} onSeeked={event=>monitorFrames.onSeeked(event.currentTarget)} onLoadedData={event=>{monitorFrames.queueSeek(event.currentTarget)}} onError={monitorFrames.onError}/>}
                    {monitorPreviewState!=='ready'&&monitorPreviewState!=='error'&&<div className="monitor-preview-overlay"><Loading size="panel"/><span>{monitorPreviewMounted?'正在定位画面':'正在准备录屏预览'}</span></div>}
                    {monitorPreviewState==='error'&&<div className="monitor-preview-overlay error"><Video size={20}/><span>录屏预览加载失败</span></div>}
                  </>:<div className="monitor-preview-empty"><Video size={25}/><span>本次监听没有可用录屏</span></div>}
                </div>
              </>}
            </div>
            <div className="monitor-report-fields monitor-submission-fields monitor-ai-fields">
              <div className="monitor-form-field"><span>提示词模板</span><div ref={monitorTemplateSelectRef} className={`monitor-template-select${monitorTemplateMenuOpen?' open':''}`}>
                <button data-control="dropdown" type="button" className="monitor-template-trigger" disabled={monitorBusy||model.linkedReview} aria-haspopup="listbox" aria-expanded={monitorTemplateMenuOpen} aria-controls="monitor-template-menu" onClick={()=>setMonitorTemplateMenuOpen((open:boolean)=>!open)} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setMonitorTemplateMenuOpen(true)}else if(event.key==='Escape'){event.preventDefault();setMonitorTemplateMenuOpen(false)}}}><span>{model.linkedReview ? '沿用原单模板' : monitorAiTemplate?.name || '请选择模板'}</span><ChevronDown size={15}/></button>
                {!model.linkedReview&&monitorTemplateMenuOpen&&<div data-control="dropdownPopup" id="monitor-template-menu" className="monitor-template-menu" role="listbox" aria-label="提示词模板">
                  {aiPromptTemplates.map((template:any)=>{
                    const selected = template.id===monitorAiTemplate?.id
                    return <button data-control="dropdownOption" type="button" role="option" aria-selected={selected}
                      className={selected?'selected':''} key={'local:'+template.id} onClick={()=>{
                        if (!selected) {
                          setMonitorAiTemplateId(template.id)
                          setMonitorSystemPromptDraft(template.prompt)
                          monitorRestoredSystemPromptRef.current=null
                          rememberLastAiTemplate(template.id)
                        }
                        setMonitorTemplateMenuOpen(false)
                      }}><span>{template.name}</span>{selected&&<Check size={14}/>}</button>
                  })}
                </div>}
              </div></div>
              {!monitorSession.screenshot_only&&monitorPreconditionVisible&&<div className="monitor-form-field monitor-precondition-field">
                <span>前置条件</span>
                <div className="monitor-precondition-grid">
                  <label><span>测试版本</span><input data-control="field" className="text-field" type="text" maxLength={64} disabled={monitorBusy} value={monitorPreconditionTestVersion} onChange={event=>setMonitorPreconditionTestVersion(event.target.value)} placeholder="测试版本"/></label>
                  <label><span>系统版本</span><input data-control="field" className="text-field" type="text" maxLength={64} disabled={monitorBusy} value={monitorPreconditionOsVersion} onChange={event=>setMonitorPreconditionOsVersion(event.target.value)} placeholder="系统版本"/></label>
                </div>
              </div>}
              {!model.linkedReview&&<div className="monitor-form-field monitor-system-prompt-field"><div className="monitor-form-field-heading"><span>系统提示词</span><Button busy={aiTemplateBusy} variant="normal" type="button" className="monitor-prompt-save" disabled={monitorBusy||aiTemplateBusy||!monitorSystemPromptDraft.trim()||monitorSystemPromptDraft.trim()===(monitorAiTemplate?.prompt||'').trim()} onClick={()=>void saveMonitorSystemPrompt()} icon={<Save size={13}/>}><span>保存</span></Button></div><textarea data-control="field" className="monitor-ai-prompt" value={monitorSystemPromptDraft} onChange={event=>setMonitorSystemPromptDraft(event.target.value)} maxLength={12000} rows={5}/></div>}
              <div className="monitor-form-field monitor-supplement-field">
                <label htmlFor="monitor-ai-supplement-input">补充说明</label>
                <textarea id="monitor-ai-supplement-input" data-control="field" className="monitor-ai-supplement" value={monitorAiSupplement} onChange={event=>setMonitorAiSupplement(event.target.value)} onPaste={event=>void pasteMonitorSupplementalImages(event)} maxLength={4000} rows={5} placeholder="试试说，优先级调整为P2"/>
              </div>
              <div className="monitor-composer">
                <div className="monitor-composer-media">
                  <div className="monitor-composer-image-group" role="group" aria-label="预期结果，可粘贴图片" tabIndex={monitorBusy?-1:0} onPaste={event=>void pasteMonitorSupplementalImages(event,'expected_screenshot')}>
                    <div className="monitor-composer-image-heading"><span>预期结果</span><small>{monitorExpectedImages.length} 张</small></div>
                    <div className="monitor-composer-attachments" aria-label={`预期结果图片，已添加 ${monitorExpectedImages.length} 张，全部图片最多 5 张`}>
                      {monitorExpectedImages.map((item:any)=><div key={item.path} className="monitor-composer-image" title={`${item.name} · ${item.width} × ${item.height}`}><button type="button" className="monitor-composer-image-preview" aria-label={`预览 ${item.name}`} onClick={()=>void openSupplementalImagePreview(item)}>{item.preview_data?<img src={item.preview_data} alt={item.name}/>:<ImageIcon size={18}/>}</button><Button iconOnly variant="delete" type="button" className="monitor-supplemental-remove" title="移除图片" aria-label={`移除 ${item.name}`} disabled={monitorBusy} onClick={()=>setMonitorSupplementalImages((current:any)=>current.filter((image:any)=>image.path!==item.path))}><X size={11}/></Button></div>)}
                      {monitorSupplementalImages.length<5&&<Button busy={model.monitorImageRole==='expected_screenshot'} variant="icon" type="button" className="monitor-composer-add" title="添加预期结果图片" aria-label="添加预期结果图片" disabled={monitorBusy||monitorImagePasting} onClick={()=>void chooseMonitorSupplementalImages('expected_screenshot')} icon={<Plus size={17}/>}/>}
                    </div>
                  </div>
                  <div className="monitor-composer-image-group" role="group" aria-label="实际结果，可粘贴图片" tabIndex={monitorBusy?-1:0} onPaste={event=>void pasteMonitorSupplementalImages(event,'defect_screenshot')}>
                    <div className="monitor-composer-image-heading"><span>实际结果（必填）</span><small>{monitorActualImageCount} 张</small></div>
                    <div className="monitor-composer-attachments" aria-label={`实际结果图片，已保留 ${monitorActualImageCount} 张，至少需要 1 张`}>
                      {monitorIncludeDefectFrame&&monitorPreviewSegment&&<div className={`monitor-composer-image monitor-defect-frame${currentMonitorDefectFrame?'':' pending'}`} title={currentMonitorDefectFrame?`缺陷节点 +${formatPreciseElapsed(currentMonitorDefectFrame.second)} · ${currentMonitorDefectFrame.width} × ${currentMonitorDefectFrame.height}`:monitorFrames.snapshotError||'正在生成缺陷节点实际结果'}>{currentMonitorDefectFrame?<button type="button" className="monitor-composer-image-preview" aria-label="预览缺陷节点实际结果" onClick={()=>void openMonitorFrameInViewer()}><MonitorSnapshotCanvas snapshot={currentMonitorDefectFrame} thumbnail/></button>:monitorFrames.snapshotError?<CircleAlert size={16}/>:<Loading/>}<Button iconOnly variant="delete" type="button" className="monitor-supplemental-remove" title="移除当前帧" aria-label="移除当前帧" disabled={monitorBusy} onClick={()=>setMonitorIncludeDefectFrame(false)}><X size={11}/></Button></div>}
                      {!monitorIncludeDefectFrame&&monitorActualImagesMissing&&monitorPreviewSegment&&<Button variant="icon" type="button" className="monitor-composer-add" title="恢复当前帧" aria-label="恢复当前帧" disabled={monitorBusy} onClick={()=>setMonitorIncludeDefectFrame(true)}><RotateCcw size={17}/></Button>}
                      {monitorActualImages.map((item:any)=><div key={item.path} className="monitor-composer-image" title={`${item.name} · ${item.width} × ${item.height}`}><button type="button" className="monitor-composer-image-preview" aria-label={`预览 ${item.name}`} onClick={()=>void openSupplementalImagePreview(item)}>{item.preview_data?<img src={item.preview_data} alt={item.name}/>:<ImageIcon size={18}/>}</button><Button iconOnly variant="delete" type="button" className="monitor-supplemental-remove" title="移除图片" aria-label={`移除 ${item.name}`} disabled={monitorBusy} onClick={()=>setMonitorSupplementalImages((current:any)=>current.filter((image:any)=>image.path!==item.path))}><X size={11}/></Button></div>)}
                      {monitorSupplementalImages.length<5&&<Button busy={model.monitorImageRole==='defect_screenshot'} variant="icon" type="button" className="monitor-composer-add" title="添加实际结果图片" aria-label="添加实际结果图片" disabled={monitorBusy||monitorImagePasting} onClick={()=>void chooseMonitorSupplementalImages('defect_screenshot')} icon={<Plus size={17}/>}/>}
                      {monitorActualImagesMissing&&!monitorPreparingReport&&<span className="monitor-actual-image-required df-description-text" role="alert">请添加至少一张实际结果图片</span>}
                    </div>
                  </div>
                </div>
              </div>
              {!monitorSession.screenshot_only&&<div className="monitor-timeline-field">
                <div><span>缺陷发生节点</span><output>+{formatPreciseElapsed(monitorDefectSecond)}</output></div>
                <input type="range" min="0" max={monitorTimelineMax} step="0.1" disabled={monitorBusy||monitorPreparingReport}
                  value={Math.min(monitorDefectSecond,monitorTimelineMax)} style={rangeProgressStyle(Math.min(monitorDefectSecond,monitorTimelineMax),0,monitorTimelineMax)}
                  onPointerDown={event=>{beginMonitorTimelineInteraction();event.currentTarget.setPointerCapture(event.pointerId)}}
                  onPointerUp={event=>setMonitorTimelinePosition(Number(event.currentTarget.value))}
                  onPointerCancel={event=>setMonitorTimelinePosition(Number(event.currentTarget.value))}
                  onLostPointerCapture={event=>{if(monitorTimelineInteractingRef.current)setMonitorTimelinePosition(Number(event.currentTarget.value))}}
                  onChange={event=>updateMonitorTimelinePreview(Number(event.currentTarget.value))}
                  onKeyDown={event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))beginMonitorTimelineInteraction()}}
                  onKeyUp={event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))setMonitorTimelinePosition(Number(event.currentTarget.value))}}
                  onBlur={event=>{if(monitorTimelineInteractingRef.current)setMonitorTimelinePosition(Number(event.currentTarget.value))}}/>
                <div className="monitor-timeline-labels"><span>开始</span><span>{formatPreciseElapsed(monitorTimelineMax)}</span></div>
              </div>}
            </div>
          </div>
          <div className="monitor-dialog-actions"><Button variant="cancel" type="button" className="tool" busy={model.monitorAction==='cancel'} disabled={monitorBusy} onClick={()=>void cancelPhoneMonitorAiReport()}>{monitorAnalysisRecordId?'关闭':'取消'}</Button><Button variant="confirm" type="button" className="primary" busy={model.monitorAction==='submit'} disabled={monitorImagePasting||monitorBusy||monitorPreparingReport||(!model.linkedReview&&(!monitorAiTemplate||!monitorSystemPromptDraft.trim()))||monitorActualImagesMissing} title={monitorActualImagesMissing?'请添加至少一张实际结果图片':undefined} onClick={()=>void submitPhoneMonitorAiAnalysis()}>{monitorPreparingReport?'正在整理':model.monitorAction==='submit'?'正在提交':monitorAiSupplement.trim()?'人工提交':'AI 一键提单'}</Button></div>
        </>}
      </section>
    </div>}
  </>
}

import {SCREENSHOT_SUBMISSION_LIMIT} from '../../domain/screenshotSubmission'
import { type CSSProperties } from 'react'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, ClipboardCopy, Clock, Eraser, History as HistoryIcon, Image as ImageIcon, LoaderCircle, PencilLine, Redo2, RotateCcw, Save, Scan, Sparkles, Square, Type, Undo2, X } from '../../themes/icons'

type ScreenshotEditorModel = Record<string, any>

export function ScreenshotEditor({model}:{model:ScreenshotEditorModel}) {
  const {
    activeTheme, activeThemeAccent, styleVariables, screenshotActive, deviceScreenshot, imageSize, viewport, canvasRef, pointerDown, pointerMove, pointerUp,
    screenshotHistoryCollapsed, setScreenshotHistoryCollapsed, screenshotHistory, screenshotHistoryLoading, screenshotHistoryId, screenshotSubmissionIds, toggleScreenshotSubmission,
    openScreenshotHistory, deleteScreenshotHistory, selection, selectionView, activeSelection, handlePositions, toolbarLeft, screenshotToolbarRef,
    toolbarTop, mode, toolbarAction, resetSelection, annotationColors, ink, setInk, textFontSize, setTextFontSize, rangeProgressStyle,
    strokeWidth, setStrokeWidth, screenshotActionBusy, updateAnnotations, annotations, annotationUndoRef, annotationRedoRef, undoAnnotations,
    redoAnnotations, saveShot, copyShot, handleCancelScreenshot, requestScreenshotAiSubmission, monitorBusy, annotationMode,
    textEditorView, textEditorRef, textInput, setTextInput, textInputRef, commitTextAnnotation, setTextEditorPoint, textEditorWidth,
    textEditorFontSize, toast, toastKind
  } = model as any
  // Explicit dimensions avoid WebKit sizing a portrait canvas from its intrinsic
  // grid track; selection coordinates still use the canvas's actual client rect.
  const deviceScale = deviceScreenshot && imageSize.width && imageSize.height
    ? Math.min((viewport.width - 32) / imageSize.width, (viewport.height - 160) / imageSize.height, 1) : 0
  const deviceCanvasStyle:CSSProperties|undefined = deviceScale > 0
    ? {width:imageSize.width * deviceScale,height:imageSize.height * deviceScale} : undefined
  return <>
    {screenshotActive&&<div className={`screenshot-overlay theme-${activeTheme}`} data-theme-accent={activeThemeAccent.color} style={styleVariables}>
      <div className="screenshot-editor-stage"><canvas ref={canvasRef} className="screenshot-canvas" style={deviceCanvasStyle} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}/></div>
      <aside className={`screenshot-history-panel${screenshotHistoryCollapsed?' collapsed':''}`} onPointerDown={e=>e.stopPropagation()}>
        {screenshotHistoryCollapsed?<button className="screenshot-history-expand" type="button" title="展开截图历史" aria-label="展开截图历史" aria-expanded={false} onClick={()=>setScreenshotHistoryCollapsed(false)}>
          <Clock className="screenshot-history-expand-clock" size={17} aria-hidden="true"/>
          <ChevronRight className="screenshot-history-expand-arrow" size={17} aria-hidden="true"/>
        </button>:<>
          <div className="screenshot-history-heading"><div><HistoryIcon size={16}/><div><b>截图历史</b><span>点击预览标注 · 勾选多张提单</span></div></div><div className="screenshot-history-actions"><em>{screenshotHistory.length}</em><button title="收起截图历史" aria-label="收起截图历史" onClick={()=>setScreenshotHistoryCollapsed(true)}><ChevronLeft size={15}/></button></div></div>
          <div className="screenshot-history-list">
            {screenshotHistoryLoading&&<div className="screenshot-history-empty">正在读取历史…</div>}
            {!screenshotHistoryLoading&&!screenshotHistory.length&&<div className="screenshot-history-empty"><ImageIcon size={22}/><span>还没有截图历史</span></div>}
            {!screenshotHistoryLoading&&screenshotHistory.map((item:any, index:number)=>{
              const preview = item.annotated_preview_data || item.original_preview_data
              const checked = screenshotSubmissionIds.includes(item.id)
              return <div key={item.id} className={`screenshot-history-item${screenshotHistoryId===item.id?' active':''}${checked?' submission-selected':''}`}>
                <button type="button" className="screenshot-history-open" title="打开原图并重新标注" aria-label={`打开第 ${index + 1} 张截图`} disabled={!!screenshotActionBusy} onClick={()=>void openScreenshotHistory(item)}>
                  <div className="screenshot-history-thumb">{preview?<img src={preview} alt="截图历史预览"/>:<ImageIcon size={22}/>}</div>
                  <div className="screenshot-history-copy"><b>{item.time}</b><span>{item.width} × {item.height}</span></div>
                </button>
                <label className="screenshot-history-choice">
                  <input type="checkbox" checked={checked} disabled={!!screenshotActionBusy || (!checked && screenshotSubmissionIds.length >= SCREENSHOT_SUBMISSION_LIMIT)} aria-label={`选择第 ${index + 1} 张截图用于提单`} onChange={()=>toggleScreenshotSubmission(item.id)}/>
                  <span>用于提单{!screenshotSubmissionIds.length && index===0?'（默认）':''}</span>
                </label>
                <button type="button" className="screenshot-history-delete" title="删除截图历史" aria-label={`删除第 ${index + 1} 张截图`} disabled={!!screenshotActionBusy} onClick={()=>void deleteScreenshotHistory(item)}><X size={13}/></button>
              </div>
            })}
          </div>
          <div className="screenshot-history-submit">
            <p role="status">{screenshotSubmissionIds.length ? `已选择 ${screenshotSubmissionIds.length} / ${SCREENSHOT_SUBMISSION_LIMIT} 张，按历史顺序带入` : '未勾选时默认带入第一张（最新）截图'}</p>
            <button type="button" disabled={monitorBusy || !!screenshotActionBusy || screenshotHistoryLoading || !screenshotHistory.length} onClick={()=>void requestScreenshotAiSubmission()}>
              {screenshotActionBusy==='submit'?<LoaderCircle className="spinning" size={16}/>:<Sparkles size={16}/>}
              <span>一键提单（{screenshotSubmissionIds.length || 1} 张）</span>
            </button>
          </div>
        </>}
      </aside>
      {!selection&&<div className="screenshot-hint">{selectionView?'点击确认窗口区域 · 拖动鼠标手动框选 · Esc 取消':'移动鼠标预览窗口区域 · 拖动鼠标框选 · Esc 取消'}</div>}
      {selectionView&&<div className={`screenshot-selection${selection?'':' auto'}`} style={{left:selectionView.left,top:selectionView.top,width:selectionView.width,height:selectionView.height}}>{selection&&Object.entries(handlePositions(activeSelection!)).map(([name])=><i key={name} className={`selection-handle handle-${name}`}/>)}</div>}
      {selectionView&&selection&&<div ref={screenshotToolbarRef} className="screenshot-toolbar-stack" style={{left:toolbarLeft,top:toolbarTop}} onPointerDown={e=>e.stopPropagation()}>
        <div className="screenshot-toolbar-main-row">
          <div className="screenshot-toolbar-float">
            <button className={mode==='select'?'active':''} title="调整选区" onClick={()=>toolbarAction('select')}><Scan size={17}/><span>调整</span></button>
            <button title="重新框选" onClick={resetSelection}><RotateCcw size={17}/><span>重选</span></button>
            <button className={mode==='pen'?'active':''} title="画笔标注" disabled={!selection} onClick={()=>toolbarAction('pen')}><PencilLine size={17}/><span>画笔</span></button>
            <button className={mode==='arrow'?'active':''} title="箭头标注" disabled={!selection} onClick={()=>toolbarAction('arrow')}><ArrowUpRight size={17}/><span>箭头</span></button>
            <button className={mode==='rect'?'active':''} title="矩形标注" disabled={!selection} onClick={()=>toolbarAction('rect')}><Square size={17}/><span>矩形</span></button>
            <button className={mode==='text'?'active':''} title="文字标注" disabled={!selection} onClick={()=>toolbarAction('text')}><Type size={17}/><span>文字</span></button>
            <button title="清除标注" disabled={!selection||!annotations.length||!!screenshotActionBusy} onClick={()=>updateAnnotations([])}><Eraser size={17}/><span>清除</span></button>
            <button title="撤销标注" disabled={!annotationUndoRef.current.length||!!screenshotActionBusy} onClick={undoAnnotations}><Undo2 size={17}/><span>撤销</span></button>
            <button title="重做标注" disabled={!annotationRedoRef.current.length||!!screenshotActionBusy} onClick={redoAnnotations}><Redo2 size={17}/><span>重做</span></button>
            <button className="save" title="保存到本地" disabled={!selection||!!screenshotActionBusy} onClick={saveShot}>{screenshotActionBusy==='save'?<LoaderCircle className="spinning" size={17}/>:<Save size={17}/>}<span>保存</span></button>
            <button title="直接复制" disabled={!selection||!!screenshotActionBusy} onClick={copyShot}>{screenshotActionBusy==='copy'?<LoaderCircle className="spinning" size={17}/>:<ClipboardCopy size={17}/>}<span>复制</span></button>
            <button className="cancel" type="button" title="取消截图" disabled={!!screenshotActionBusy} onPointerDown={handleCancelScreenshot}><X size={18}/><span>取消</span></button>
          </div>
          <button className="screenshot-quick-submit" type="button" title={screenshotSubmissionIds.length ? `带入所选 ${screenshotSubmissionIds.length} 张截图` : "默认带入第一张历史截图"} aria-label="一键提单" disabled={monitorBusy||!!screenshotActionBusy||screenshotHistoryLoading} onClick={()=>void requestScreenshotAiSubmission()}>{screenshotActionBusy==='submit'?<LoaderCircle className="spinning" size={16}/>:<Sparkles size={16}/>}<span>一键提单</span></button>
        </div>
        {annotationMode&&<div className="screenshot-annotation-subtoolbar">
          <div className="screenshot-color-palette" aria-label="标注颜色">{annotationColors.map((color:string)=><button key={color} type="button" className={ink===color?'selected':''} title={color} aria-label={`选择颜色 ${color}`} style={{'--swatch':color} as CSSProperties} onClick={()=>setInk(color)} />)}</div>
          {mode==='text'
            ? <label className="screenshot-width-control"><span>字号</span><input type="range" min="12" max="96" step="1" value={textFontSize} style={rangeProgressStyle(textFontSize,12,96)} onChange={e=>setTextFontSize(Number(e.target.value))}/><output>{textFontSize}px</output></label>
            : <label className="screenshot-width-control"><span>粗细</span><input type="range" min="1" max="12" step="1" value={strokeWidth} style={rangeProgressStyle(strokeWidth,1,12)} onChange={e=>setStrokeWidth(Number(e.target.value))}/><output>{strokeWidth}</output></label>}
        </div>}
      </div>}
      {textEditorView&&<textarea ref={textEditorRef} rows={1} wrap="soft" className="screenshot-inline-text" value={textInput} onChange={e=>{textInputRef.current=e.target.value;setTextInput(e.target.value)}} onCompositionEnd={e=>{textInputRef.current=e.currentTarget.value;setTextInput(e.currentTarget.value)}} onKeyDown={e=>{if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();commitTextAnnotation()}else if(e.key==='Escape'){e.preventDefault();textInputRef.current='';setTextEditorPoint(null);setTextInput('')}}} onPointerDown={e=>e.stopPropagation()} style={{left:textEditorView.left,top:textEditorView.top,width:textEditorWidth,fontSize:textEditorFontSize,color:ink}} />}
      {toast&&<div className={`screenshot-toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    </div>}
  </>
}

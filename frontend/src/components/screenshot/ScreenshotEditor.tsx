/** 全屏区域截图编辑器：承载原图与标注画布、截图历史侧栏、选区手柄、浮动标注工具栏及 AI 一键提单入口。 */
import {Button} from '../controls/Button'
import { type CSSProperties } from 'react'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, ClipboardCopy, Clock, Eraser, History as HistoryIcon, Image as ImageIcon, LoaderCircle, PencilLine, Redo2, RotateCcw, Save, Scan, Sparkles, Square, Type, Undo2, X } from '../../themes/icons'

type ScreenshotEditorModel = Record<string, any>

export function ScreenshotEditor({model}:{model:ScreenshotEditorModel}) {
  const {
    activeTheme, activeThemeAccent, styleVariables, screenshotActive, canvasRef, pointerDown, pointerMove, pointerUp,
    screenshotHistoryCollapsed, setScreenshotHistoryCollapsed, screenshotHistory, screenshotHistoryLoading, screenshotHistoryId,
    openScreenshotHistory, deleteScreenshotHistory, selection, selectionView, activeSelection, handlePositions, toolbarLeft, screenshotToolbarRef,
    toolbarTop, mode, toolbarAction, resetSelection, annotationColors, ink, setInk, textFontSize, setTextFontSize, rangeProgressStyle,
    strokeWidth, setStrokeWidth, screenshotActionBusy, updateAnnotations, annotations, annotationUndoRef, annotationRedoRef, undoAnnotations,
    redoAnnotations, saveShot, copyShot, handleCancelScreenshot, requestScreenshotAiSubmission, monitorBusy, annotationMode,
    textEditorView, textEditorRef, textInput, setTextInput, textInputRef, commitTextAnnotation, setTextEditorPoint, textEditorWidth,
    textEditorFontSize, toast, toastKind
  } = model as any
  return <>
    {screenshotActive&&<div className={`screenshot-overlay theme-${activeTheme}`} data-scene-region="overlay" data-scene-key="screenshot-overlay" data-theme-accent={activeThemeAccent.color} style={styleVariables}>
      <div className="screenshot-editor-stage"><canvas ref={canvasRef} className="screenshot-canvas" data-scene-region="media" data-scene-key="screenshot-image" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}/></div>
      <aside className={`screenshot-history-panel${screenshotHistoryCollapsed?' collapsed':''}`} onPointerDown={e=>e.stopPropagation()}>
        {screenshotHistoryCollapsed?<Button variant="iconQuiet" className="screenshot-history-expand" type="button" title="展开截图历史" aria-label="展开截图历史" aria-expanded={false} onClick={()=>setScreenshotHistoryCollapsed(false)}>
          <Clock className="screenshot-history-expand-clock" size={17} aria-hidden="true"/>
          <ChevronRight className="screenshot-history-expand-arrow" size={17} aria-hidden="true"/>
        </Button>:<>
          <div className="screenshot-history-heading"><div><HistoryIcon size={16}/><div><b>截图历史</b><span>选择原图重新标注</span></div></div><div className="screenshot-history-actions"><em>{screenshotHistory.length}</em><Button variant="icon" title="收起截图历史" aria-label="收起截图历史" onClick={()=>setScreenshotHistoryCollapsed(true)}><ChevronLeft size={15}/></Button></div></div>
          <div className="screenshot-history-list">
            {screenshotHistoryLoading&&<div className="screenshot-history-empty">正在读取历史…</div>}
            {!screenshotHistoryLoading&&!screenshotHistory.length&&<div className="screenshot-history-empty"><ImageIcon size={22}/><span>还没有截图历史</span></div>}
            {!screenshotHistoryLoading&&screenshotHistory.map((item:any)=>{const preview=item.annotated_preview_data||item.original_preview_data;return <div key={item.id} className={`screenshot-history-item${screenshotHistoryId===item.id?' active':''}`} role="button" tabIndex={0} title="打开原图并重新标注" onClick={()=>void openScreenshotHistory(item)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();void openScreenshotHistory(item)}}}><div className="screenshot-history-thumb">{preview?<img src={preview} alt="截图历史预览"/>:<ImageIcon size={22}/>}</div><div className="screenshot-history-copy"><b>{item.time}</b><span>{item.width} × {item.height}</span></div><Button iconOnly variant="delete" className="screenshot-history-delete" title="删除截图历史" aria-label="删除截图历史" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void deleteScreenshotHistory(item)}}><X size={13}/></Button></div>})}
          </div>
        </>}
      </aside>
      {!selection&&<div className="screenshot-hint">{selectionView?'点击确认窗口区域 · 拖动鼠标手动框选 · Esc 取消':'移动鼠标预览窗口区域 · 拖动鼠标框选 · Esc 取消'}</div>}
      {selectionView&&<div className={`screenshot-selection${selection?'':' auto'}`} style={{left:selectionView.left,top:selectionView.top,width:selectionView.width,height:selectionView.height}}>{selection&&Object.entries(handlePositions(activeSelection!)).map(([name])=><i key={name} className={`selection-handle handle-${name}`}/>)}</div>}
      {selectionView&&selection&&<div ref={screenshotToolbarRef} className="screenshot-toolbar-stack" data-scene-region="toolbar" data-scene-key="screenshot-tools" style={{left:toolbarLeft,top:toolbarTop}} onPointerDown={e=>e.stopPropagation()}>
        <div className="screenshot-toolbar-main-row">
          <div className="screenshot-toolbar-float">
            <Button iconOnly variant="normal" className={mode==='select'?'active':''} title="调整选区" aria-label="调整选区" onClick={()=>toolbarAction('select')}><Scan size={17}/></Button>
            <Button iconOnly variant="normal" title="重新框选" aria-label="重新框选" onClick={resetSelection}><RotateCcw size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='pen'?'active':''} title="画笔标注" aria-label="画笔标注" disabled={!selection} onClick={()=>toolbarAction('pen')}><PencilLine size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='arrow'?'active':''} title="箭头标注" aria-label="箭头标注" disabled={!selection} onClick={()=>toolbarAction('arrow')}><ArrowUpRight size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='rect'?'active':''} title="矩形标注" aria-label="矩形标注" disabled={!selection} onClick={()=>toolbarAction('rect')}><Square size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='text'?'active':''} title="文字标注" aria-label="文字标注" disabled={!selection} onClick={()=>toolbarAction('text')}><Type size={17}/></Button>
            <Button iconOnly variant="normal" title="清除标注" aria-label="清除标注" disabled={!selection||!annotations.length||!!screenshotActionBusy} onClick={()=>updateAnnotations([])}><Eraser size={17}/></Button>
            <Button iconOnly variant="normal" title="撤销标注" aria-label="撤销标注" disabled={!annotationUndoRef.current.length||!!screenshotActionBusy} onClick={undoAnnotations}><Undo2 size={17}/></Button>
            <Button iconOnly variant="normal" title="重做标注" aria-label="重做标注" disabled={!annotationRedoRef.current.length||!!screenshotActionBusy} onClick={redoAnnotations}><Redo2 size={17}/></Button>
            <Button iconOnly busy={!!(screenshotActionBusy==='save')} variant="normal" className="save" title="保存到本地" aria-label="保存到本地" disabled={!selection||!!screenshotActionBusy} onClick={saveShot}>{screenshotActionBusy==='save'?<LoaderCircle className="spinning" size={17}/>:<Save size={17}/>}</Button>
            <Button iconOnly busy={!!(screenshotActionBusy==='copy')} variant="normal" title="直接复制" aria-label="直接复制" disabled={!selection||!!screenshotActionBusy} onClick={copyShot}>{screenshotActionBusy==='copy'?<LoaderCircle className="spinning" size={17}/>:<ClipboardCopy size={17}/>}</Button>
            <Button iconOnly variant="cancel" className="cancel" type="button" title="取消截图" aria-label="取消截图" disabled={!!screenshotActionBusy} onPointerDown={handleCancelScreenshot}><X size={18}/></Button>
          </div>
          <Button busy={!!(screenshotActionBusy==='submit')} variant="confirm" className="screenshot-quick-submit" type="button" title="带入当前框选截图并打开 AI 一键提单" aria-label="一键提单" disabled={monitorBusy||!!screenshotActionBusy} onClick={()=>void requestScreenshotAiSubmission()}>{screenshotActionBusy==='submit'?<LoaderCircle className="spinning" size={16}/>:<Sparkles size={16}/>}<span>一键提单</span></Button>
        </div>
        {annotationMode&&<div className="screenshot-annotation-subtoolbar">
          <div className="screenshot-color-palette" aria-label="标注颜色">{annotationColors.map((color:string)=><button key={color} type="button" className={ink===color?'selected':''} title={color} aria-label={`选择颜色 ${color}`} style={{'--swatch':color} as CSSProperties} onClick={()=>setInk(color)} />)}</div>
          {mode==='text'
            ? <label className="screenshot-width-control"><span>字号</span><input type="range" min="12" max="96" step="1" value={textFontSize} style={rangeProgressStyle(textFontSize,12,96)} onChange={e=>setTextFontSize(Number(e.target.value))}/><output>{textFontSize}px</output></label>
            : <label className="screenshot-width-control"><span>粗细</span><input type="range" min="1" max="12" step="1" value={strokeWidth} style={rangeProgressStyle(strokeWidth,1,12)} onChange={e=>setStrokeWidth(Number(e.target.value))}/><output>{strokeWidth}</output></label>}
        </div>}
      </div>}
      {textEditorView&&<textarea data-control="field" ref={textEditorRef} rows={1} wrap="soft" className="screenshot-inline-text" value={textInput} onChange={e=>{textInputRef.current=e.target.value;setTextInput(e.target.value)}} onCompositionEnd={e=>{textInputRef.current=e.currentTarget.value;setTextInput(e.currentTarget.value)}} onKeyDown={e=>{if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();commitTextAnnotation()}else if(e.key==='Escape'){e.preventDefault();textInputRef.current='';setTextEditorPoint(null);setTextInput('')}}} onPointerDown={e=>e.stopPropagation()} style={{left:textEditorView.left,top:textEditorView.top,width:textEditorWidth,fontSize:textEditorFontSize,color:ink}} />}
      {toast&&<div className={`screenshot-toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    </div>}
  </>
}

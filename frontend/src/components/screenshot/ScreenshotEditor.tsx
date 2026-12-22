/** 全屏区域截图编辑器：承载原图与标注画布、截图历史侧栏、选区手柄、浮动标注工具栏及 AI 一键提单入口。 */
import {Loading,Skeleton} from '../controls/Loading'
import {Button} from '../controls/Button'
import type {Point,Selection} from '../../domain/types'
import { type CSSProperties } from 'react'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, ClipboardCopy, Clock, Eraser, History as HistoryIcon, Image as ImageIcon, PencilLine, Pin, Redo2, RotateCcw, Save, Scan, Sparkles, Square, Type, Trash2, Undo2, X } from '../../themes/icons'

type ScreenshotEditorModel = Record<string, any>

export function ScreenshotEditor({model}:{model:ScreenshotEditorModel}) {
  const {
    activeTheme, activeThemeAccent, styleVariables, screenshotActive, canvasRef, pointerDown, pointerMove, pointerUp,
    screenshotHistoryCollapsed, setScreenshotHistoryCollapsed, screenshotHistory, historyStatus, refreshScreenshotHistory, screenshotHistoryId,
    historyAction, openScreenshotHistory, deleteScreenshotHistory, selection, selectionView, activeSelection, handlePositions, toolbarLeft, screenshotToolbarRef,
    toolbarTop, mode, toolbarAction, resetSelection, annotationColors, ink, setInk, textFontSize, setTextFontSize, rangeProgressStyle,
    strokeWidth, setStrokeWidth, screenshotActionBusy, clearAnnotations, annotations, annotationUndoRef, annotationRedoRef, undoAnnotations,
    redoAnnotations, saveShot, copyShot, pinShot, handleCancelScreenshot, requestScreenshotAiSubmission, monitorBusy, annotationMode,
    textEditorView, textEditorRef, textInput, setTextInput, textInputRef, commitTextAnnotation, resetAnnotationEdit, textEditorWidth,
    overlay, canvasFrame, imageSize, styleType, sliderProps, deleteSelected, cancelPointer, editText,
    textEditorFontSize, toast, toastKind
  } = model as any
  return <>
    {screenshotActive&&<div className={`screenshot-overlay theme-${activeTheme}`} data-scene-region="overlay" data-scene-key="screenshot-overlay" data-theme-accent={activeThemeAccent.color} style={styleVariables}>
      <div className="screenshot-editor-stage"><canvas ref={canvasRef} className="screenshot-canvas" data-scene-region="media" data-scene-key="screenshot-image" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={cancelPointer} onDoubleClick={editText}/></div>
      <aside className={`screenshot-history-panel${screenshotHistoryCollapsed?' collapsed':''}`} onPointerDown={e=>e.stopPropagation()}>
        {screenshotHistoryCollapsed?<Button variant="iconQuiet" className="screenshot-history-expand" type="button" title="展开截图历史" aria-label="展开截图历史" aria-expanded={false} onClick={()=>setScreenshotHistoryCollapsed(false)}>
          <Clock className="screenshot-history-expand-clock" size={17} aria-hidden="true"/>
          <ChevronRight className="screenshot-history-expand-arrow" size={17} aria-hidden="true"/>
        </Button>:<>
          <div className="screenshot-history-heading"><div><HistoryIcon size={16}/><div><b>截图历史</b><span>选择原图重新标注</span></div></div><div className="screenshot-history-actions"><em>{historyStatus==='ready'?screenshotHistory.length:'…'}</em><Button variant="icon" title="收起截图历史" aria-label="收起截图历史" onClick={()=>setScreenshotHistoryCollapsed(true)}><ChevronLeft size={15}/></Button></div></div>
          <div className="screenshot-history-list">
            {historyStatus==='error'&&<div className="screenshot-history-empty" role="alert">读取历史失败<Button variant="normal" onClick={()=>void refreshScreenshotHistory()}>重试</Button></div>}
            {historyStatus==='loading'&&<div className="screenshot-history-empty" ><Skeleton label="正在读取历史"/></div>}
            {historyStatus==='ready'&&!screenshotHistory.length&&<div className="screenshot-history-empty"><ImageIcon size={22}/><span>还没有截图历史</span></div>}
            {historyStatus==='ready'&&screenshotHistory.map((item:any)=>{
              const preview=item.annotated_preview_data||item.original_preview_data
              const current=historyAction?.id===item.id
              const opening=current&&historyAction.kind==='open'
              const blocked=!!screenshotActionBusy||opening||historyAction?.kind==='delete'
              return <div key={item.id} className={`screenshot-history-item${screenshotHistoryId===item.id?' active':''}`}
                role="button" tabIndex={0} title="打开原图并重新标注" aria-busy={current} aria-disabled={blocked}
                onClick={()=>void openScreenshotHistory(item)}
                onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();void openScreenshotHistory(item)}}}>
                <div className="screenshot-history-thumb">{opening?<Loading size="panel"/>:preview?<img src={preview} loading="lazy" decoding="async" alt="截图历史预览"/>:<ImageIcon size={22}/>}</div>
                <div className="screenshot-history-copy"><b>{item.time}</b><span>{current?(opening?'正在读取原图':'正在删除'):`${item.width} × ${item.height}`}</span></div>
                <Button iconOnly variant="delete" className="screenshot-history-delete" title="删除截图历史" aria-label="删除截图历史"
                  icon={<X size={13}/>} busy={current&&!opening} disabled={!!historyAction||!!screenshotActionBusy}
                  onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void deleteScreenshotHistory(item)}}/>
              </div>
            })}
          </div>
        </>}
      </aside>
      {!selection&&<div className="screenshot-hint">{selectionView?'点击确认窗口区域 · 拖动鼠标手动框选 · Esc 取消':'移动鼠标预览窗口区域 · 拖动鼠标框选 · Esc 取消'}</div>}
      {selectionView&&<div className={`screenshot-selection${selection?'':' auto'}`} style={{left:selectionView.left,top:selectionView.top,width:selectionView.width,height:selectionView.height}}>{selection&&Object.entries(handlePositions(activeSelection!)).map(([name])=><i key={name} className={`selection-handle handle-${name}`}/>)}</div>}
      {overlay&&selectionView&&<AnnotationControls overlay={overlay} frame={canvasFrame} image={imageSize} clip={selectionView}/>}
      {selectionView&&selection&&<div ref={screenshotToolbarRef} className="screenshot-toolbar-stack" data-scene-region="toolbar" data-scene-key="screenshot-tools" style={{left:toolbarLeft,top:toolbarTop}} onPointerDown={e=>e.stopPropagation()}>
        <div className="screenshot-toolbar-main-row">
          <div className="screenshot-toolbar-float">
            <Button iconOnly variant="normal" className={mode==='select'?'active':''} title="调整选区（按住 Shift 优先调整截图选区）" aria-label="调整选区" onClick={()=>toolbarAction('select')}><Scan size={17}/></Button>
            <Button iconOnly variant="normal" title="重新框选" aria-label="重新框选" onClick={resetSelection}><RotateCcw size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='pen'?'active':''} title="画笔标注" aria-label="画笔标注" disabled={!selection} onClick={()=>toolbarAction('pen')}><PencilLine size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='arrow'?'active':''} title="箭头标注" aria-label="箭头标注" disabled={!selection} onClick={()=>toolbarAction('arrow')}><ArrowUpRight size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='rect'?'active':''} title="矩形标注" aria-label="矩形标注" disabled={!selection} onClick={()=>toolbarAction('rect')}><Square size={17}/></Button>
            <Button iconOnly variant="normal" className={mode==='text'?'active':''} title="文字标注" aria-label="文字标注" disabled={!selection} onClick={()=>toolbarAction('text')}><Type size={17}/></Button>
            <Button iconOnly variant="normal" title="清除标注" aria-label="清除标注" disabled={!selection||!annotations.length||!!screenshotActionBusy} onClick={clearAnnotations}><Eraser size={17}/></Button>
            <Button iconOnly variant="normal" title="撤销标注" aria-label="撤销标注" disabled={!annotationUndoRef.current.length||!!screenshotActionBusy} onClick={undoAnnotations}><Undo2 size={17}/></Button>
            <Button iconOnly variant="normal" title="重做标注" aria-label="重做标注" disabled={!annotationRedoRef.current.length||!!screenshotActionBusy} onClick={redoAnnotations}><Redo2 size={17}/></Button>
            <Button iconOnly busy={screenshotActionBusy==='save'} variant="normal" className="save" title="保存到本地" aria-label="保存到本地" disabled={!selection||!!historyAction||!!screenshotActionBusy} onClick={saveShot} icon={<Save size={17}/>}/>
            <Button iconOnly busy={screenshotActionBusy==='pin'} variant="normal" className="screenshot-pin"
              title="钉到屏幕 · 拖动移动，滚轮缩放，右键菜单，双击关闭" aria-label="钉到屏幕"
              disabled={!selection||!!historyAction||!!screenshotActionBusy} onClick={pinShot} icon={<Pin size={17}/>}/>
            <Button iconOnly busy={screenshotActionBusy==='copy'} variant="normal" title="直接复制" aria-label="直接复制" disabled={!selection||!!historyAction||!!screenshotActionBusy} onClick={copyShot} icon={<ClipboardCopy size={17}/>}/>
            <Button iconOnly variant="cancel" className="cancel" type="button" title="取消截图" aria-label="取消截图" disabled={!!screenshotActionBusy} onPointerDown={handleCancelScreenshot}><X size={18}/></Button>
          </div>
          <Button busy={screenshotActionBusy==='submit'} variant="confirm" className="screenshot-quick-submit" type="button" title="带入当前框选截图并打开 AI 一键提单" aria-label="一键提单" disabled={monitorBusy||!!historyAction||!!screenshotActionBusy} onClick={()=>void requestScreenshotAiSubmission()} icon={<Sparkles size={16}/>}><span>一键提单</span></Button>
        </div>
        {annotationMode&&<div className="screenshot-annotation-subtoolbar">
          <div className="screenshot-color-palette" aria-label="标注颜色">{annotationColors.map((color:string)=><button key={color} type="button" className={ink===color?'selected':''} title={color} aria-label={`选择颜色 ${color}`} style={{'--swatch':color} as CSSProperties} onClick={()=>setInk(color)} />)}</div>
          {styleType==='text'
            ? <label className="screenshot-width-control"><span>字号</span><input {...sliderProps} type="range" min="12" max="96" step="1" value={textFontSize} style={rangeProgressStyle(textFontSize,12,96)} onChange={e=>setTextFontSize(Number(e.target.value))}/><output>{textFontSize}px</output></label>
            : <label className="screenshot-width-control"><span>粗细</span><input {...sliderProps} type="range" min="1" max="12" step="1" value={strokeWidth} style={rangeProgressStyle(strokeWidth,1,12)} onChange={e=>setStrokeWidth(Number(e.target.value))}/><output>{strokeWidth}</output></label>}
          {overlay&&<Button iconOnly variant="delete" title="删除选中标注 (Delete)" aria-label="删除选中标注" disabled={!!screenshotActionBusy} onClick={deleteSelected}><Trash2 size={16}/></Button>}
        </div>}
      </div>}
      {textEditorView&&<textarea data-control="field" ref={textEditorRef} rows={1} wrap="soft" className="screenshot-inline-text" aria-label="编辑标注文字" title="Ctrl + Enter 确认，Esc 取消" value={textInput} onChange={e=>{textInputRef.current=e.target.value;setTextInput(e.target.value)}} onCompositionEnd={e=>{textInputRef.current=e.currentTarget.value;setTextInput(e.currentTarget.value)}} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();commitTextAnnotation()}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();resetAnnotationEdit()}}} onPointerDown={e=>e.stopPropagation()} style={{left:textEditorView.left,top:textEditorView.top,width:textEditorWidth,fontSize:textEditorFontSize,color:ink}} />}
      {toast&&<div className={`screenshot-toast ${toastKind==='error'?'error':''}`}>{toastKind==='error'?<CircleAlert size={16}/>:<Check size={16}/>} {toast}</div>}
    </div>}
  </>
}

type ScreenBox={left:number;top:number;width:number;height:number}

function AnnotationControls({overlay,frame,image,clip}:{
  overlay:{type:string;bounds:Selection;handles:Record<string,Point>}
  frame:ScreenBox
  image:{width:number;height:number}
  clip:ScreenBox
}) {
  if(!image.width||!image.height) return null
  const sx=frame.width/image.width,sy=frame.height/image.height
  const position=(p:Point)=>({left:frame.left+p.x*sx-clip.left,top:frame.top+p.y*sy-clip.top})
  const {bounds,handles,type}=overlay
  return <div className="annotation-controls" style={clip} aria-hidden="true" data-annotation={type}>
    {(type==='pen'||type==='text')&&<div className="annotation-outline" style={{...position(bounds),width:bounds.w*sx,height:bounds.h*sy}}/>}
    {Object.entries(handles).map(([name,p])=><i key={name} className="selection-handle" data-handle={name} style={position(p)}/>)}
  </div>
}

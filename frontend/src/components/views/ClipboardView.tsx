/** 剪贴板历史视图：支持文本与图片搜索、点击一键复制及清空历史入口。 */
import {Button} from '../controls/Button'
import { Clipboard, Copy, Image as ImageIcon, Search, Trash2, X } from '../../themes/icons'

type ClipboardViewModel = Record<string, any>

export function ClipboardView({model}:{model:ClipboardViewModel}) {
  const { filteredClips, setClipboardClearDialog, clipSearchRef, clipQuery, setClipQuery, clipQueryRef, scheduleClipSearch, refreshClips, clipGridRef, handleClipWheel, call, showToast } = model as any
  return <section className="view clipboard-view">
          <div className="clipboard-heading" data-scene-region="toolbar" data-scene-key="clipboard-heading"><div><div className="eyebrow">CLIPBOARD SPACE</div><h1>剪贴板</h1><p className="subheading">最近复制的文本与图片</p></div><div className="clipboard-summary"><span>{filteredClips.length} 条记录</span><Button variant="icon" className="bare-btn" title="清空历史" onClick={()=>setClipboardClearDialog(true)}><Trash2 size={16}/></Button></div></div>
          <div data-control="field" className="searchbox clipboard-search" data-scene-region="toolbar" data-scene-key="clipboard-search"><Search size={18}/><input data-control="field" className="clipboard-search-input" ref={clipSearchRef} value={clipQuery} onChange={e=>{const value=e.target.value;setClipQuery(value);clipQueryRef.current=value;scheduleClipSearch(value)}} placeholder="搜索文本或图片尺寸…"/><Button variant="icon" className="clipboard-search-clear" type="button" title="清空搜索" aria-label="清空搜索" disabled={!clipQuery} onClick={()=>{setClipQuery('');clipQueryRef.current='';void refreshClips('')}}><X size={16}/></Button></div>
          <div className="clipboard-list-head"><span>最近复制</span><span className="muted">点击记录即可复制</span></div>
          <div ref={clipGridRef} className="clip-grid" data-scene-region="panel" data-scene-key="clipboard-history" data-scene-decoration="none" onWheel={handleClipWheel}>
            {filteredClips.map((c:any) => c.type === 'image' ? (
              <div data-control="card" className="clip-card image-clip" key={c.id} role="button" tabIndex={0}
                onClick={async () => { const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') }}
                onKeyDown={async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') } }}>
                <div className="clip-card-meta image-clip-category"><span><small className="clip-category">图片</small></span></div>
                <div className="clip-preview" data-scene-region="media" data-scene-key={`clipboard-image:${c.id}`}>{(c.image_url || c.image_data) ? <img src={c.image_url || c.image_data} loading="lazy" decoding="async" alt="剪贴板图片"/> : <ImageIcon size={25}/>}</div>
                <div className="clip-card-meta image-clip-description"><span><small className="clip-description image-resolution">{c.width} × {c.height}</small><small className="clip-description image-time">{c.time}</small></span></div>
                <Button variant="icon" className="clip-copy-float" type="button" title="复制图片" aria-label="复制图片" onClick={async e => { e.stopPropagation(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '图片已复制') }}><Copy size={14}/></Button>
              </div>
            ) : (
              <div data-control="card" className="clip-card text-clip" key={c.id} role="button" tabIndex={0}
                onClick={async () => { const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') }}
                onKeyDown={async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') } }}>
                <div className="clip-card-meta"><span><small className="clip-category">文本</small><b>{c.text || '空文本'}</b><small className="clip-description">{c.time}</small></span></div>
                <Button variant="icon" className="clip-copy-float" type="button" title="复制文本" aria-label="复制文本" onClick={async e => { e.stopPropagation(); const r = await call('copy_clipboard_item', c.id); showToast(r?.message || '已复制') }}><Copy size={14}/></Button>
              </div>
            ))}
          </div>
          {!filteredClips.length&&<div className="empty" data-scene-region="panel" data-scene-key="clipboard-empty" data-scene-decoration="none"><Clipboard size={28}/><b>还没有匹配的记录</b><span>复制文本或图片后，它会出现在这里。</span></div>}
        </section>
}

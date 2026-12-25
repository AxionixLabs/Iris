/** 剪贴板历史底部横向卡片栏：支持搜索、鼠标滚轮横向浏览、键盘 ←/→ 导航、点击自动粘贴、仅复制及单条删除。 */
import { Loading, Skeleton } from '../controls/Loading'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Clip } from '../../domain/types'
import { Button } from '../controls/Button'
import { Clipboard, Copy, Image as ImageIcon, Search, Trash2, X } from '../../themes/icons'

type ClipboardViewModel = Record<string, any>

export function ClipboardView({ model }: { model: ClipboardViewModel }) {
  const {
    filteredClips,
    clipStatus,
    clipboardPopup,
    clipboardDialog,
    setClipboardClearDialog,
    clipSearchRef,
    clipQuery,
    scheduleClipSearch,
    refreshClips,
    clipGridRef,
    handleClipWheel,
    call,
    showToast,
  } = model as any

  const [busyId, setBusyId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const cardRefs = useRef(new Map<string, HTMLDivElement>())

  const clips: Clip[] = Array.isArray(filteredClips) ? filteredClips : []
  const selectedIndex = useMemo(() => {
    if (!clips.length) return -1
    const idx = clips.findIndex(item => item.id === selectedId)
    return idx >= 0 ? idx : 0
  }, [clips, selectedId])
  const activeClip: Clip | null = selectedIndex >= 0 ? clips[selectedIndex] : null

  useEffect(() => {
    if (!clips.length) {
      if (selectedId) setSelectedId('')
      return
    }
    if (!clips.some(item => item.id === selectedId)) setSelectedId(clips[0].id)
  }, [clips, selectedId])

  useEffect(() => {
    if (!activeClip) return
    cardRefs.current.get(activeClip.id)?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [activeClip?.id])

  useEffect(() => {
    if (!clipboardDialog) return
    const onFocus = () => {
      window.requestAnimationFrame(() => {
        clipSearchRef.current?.focus()
        clipSearchRef.current?.select()
      })
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [clipboardDialog, clipSearchRef])

  const pasteClip = useCallback(async (clip: Clip) => {
    if (busyId !== null) return
    setBusyId(clip.id)
    try {
      const result = clipboardPopup
        ? await call('paste_clipboard_item', clip.id)
        : await call('copy_clipboard_item', clip.id)
      if (!result) return
      if (!result.ok) showToast(result.message || '粘贴失败', 'error')
      else if (!result.pasted) showToast(result.message || '已复制到剪贴板')
    } finally {
      setBusyId(null)
    }
  }, [busyId, clipboardPopup, call, showToast])

  const copyClipOnly = useCallback(async (clip: Clip) => {
    if (busyId !== null) return
    setBusyId(clip.id)
    try {
      const result = await call('copy_clipboard_item', clip.id)
      if (result) showToast(result.message || (result.ok ? '已复制' : '复制失败'), result.ok ? 'default' : 'error')
    } finally {
      setBusyId(null)
    }
  }, [busyId, call, showToast])

  const deleteClip = useCallback(async (clip: Clip) => {
    if (busyId !== null) return
    setBusyId(clip.id)
    try {
      const idx = clips.findIndex(item => item.id === clip.id)
      const fallback = clips[idx + 1]?.id || clips[idx - 1]?.id || ''
      const result = await call('delete_clipboard_item', clip.id)
      if (result?.ok) {
        if (fallback) setSelectedId(fallback)
        await refreshClips(clipQuery)
      } else {
        showToast(result?.message || '删除失败', 'error')
      }
    } finally {
      setBusyId(null)
    }
  }, [busyId, clips, call, refreshClips, clipQuery, showToast])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      const inSearch = event.target === clipSearchRef.current
      if (event.key === 'Escape') {
        event.preventDefault()
        if (clipQuery) {
          scheduleClipSearch('')
          clipSearchRef.current?.focus()
        } else if (clipboardPopup) {
          void call('hide_clipboard_popup')
        }
        return
      }
      if (event.key === 'ArrowRight' && clips.length && (!inSearch || !clipQuery)) {
        event.preventDefault()
        setSelectedId(clips[(selectedIndex + 1) % clips.length].id)
        return
      }
      if (event.key === 'ArrowLeft' && clips.length && (!inSearch || !clipQuery)) {
        event.preventDefault()
        setSelectedId(clips[(selectedIndex - 1 + clips.length) % clips.length].id)
        return
      }
      if (event.key === 'Enter' && activeClip) {
        event.preventDefault()
        if (event.ctrlKey || event.shiftKey) void copyClipOnly(activeClip)
        else void pasteClip(activeClip)
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (/^[1-9]$/.test(event.key)) {
          const idx = Number(event.key) - 1
          if (idx >= 0 && idx < clips.length) {
            event.preventDefault()
            setSelectedId(clips[idx].id)
            void pasteClip(clips[idx])
            return
          }
        }
        if (event.key === 'Delete' && activeClip) {
          event.preventDefault()
          void deleteClip(activeClip)
          return
        }
      }
      if (event.key === 'Delete' && activeClip && (!inSearch || !clipQuery)) {
        event.preventDefault()
        void deleteClip(activeClip)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clips, selectedIndex, activeClip, clipQuery, clipboardPopup, clipSearchRef, scheduleClipSearch, call, pasteClip, copyClipOnly, deleteClip])

  const loading = clipStatus === 'loading'
  const failed = clipStatus === 'error'
  const pendingLabel = clipQuery.trim() ? '正在搜索剪贴板' : '正在读取剪贴板'

  return (
    <section className="view clipboard-view">
      <div className="clipboard-heading" data-scene-region="toolbar" data-scene-key="clipboard-heading">
        <div>
          <div className="eyebrow">CLIPBOARD SPACE</div>
          <h1>剪贴板</h1>
          <p className="subheading">最近复制的文本与图片</p>
        </div>
        <div className="clipboard-summary">
          <span>{clipStatus !== 'ready' && !clips.length ? '' : `${clips.length} 条记录`}</span>
          <Button variant="icon" className="bare-btn" title="清空历史" onClick={() => setClipboardClearDialog(true)}>
            <Trash2 size={16} />
          </Button>
        </div>
      </div>

      <div data-control="field" className="searchbox clipboard-search" data-scene-region="toolbar" data-scene-key="clipboard-search">
        {loading && clips.length > 0 ? <Loading fallback={<Search size={18} />} /> : <Search size={18} />}
        <input
          data-control="field"
          className="clipboard-search-input"
          ref={clipSearchRef}
          value={clipQuery}
          onChange={e => scheduleClipSearch(e.target.value)}
          placeholder="搜索文本或图片尺寸…"
        />
        <Button
          variant="icon"
          className="clipboard-search-clear"
          type="button"
          title="清空搜索"
          aria-label="清空搜索"
          disabled={!clipQuery}
          onClick={() => scheduleClipSearch('')}
        >
          <X size={16} />
        </Button>
      </div>

      <div className="clipboard-list-head">
        <span>最近复制</span>
        <span className="muted df-description-text" role="status">
          {busyId !== null
            ? '正在处理'
            : failed
              ? <>读取失败 <Button variant="normal" onClick={() => void refreshClips()}>重试</Button></>
              : loading
                ? (clips.length ? pendingLabel : '')
                : clips.length
                  ? (clipboardPopup ? '点击或按 Enter 直接粘贴 · ←→ 切换 · Del 删除' : '点击记录即可复制')
                  : ''}
        </span>
      </div>

      {!!clips.length && (
        <div
          aria-busy={loading}
          ref={clipGridRef}
          className="clip-grid"
          data-scene-region="panel"
          data-scene-key="clipboard-history"
          data-scene-decoration="none"
          onWheel={handleClipWheel}
        >
          {clips.map((c: Clip) => {
            const image = c.type === 'image'
            const copyLabel = image ? '仅复制图片' : '仅复制文本'
            const isSelected = activeClip?.id === c.id
            return (
              <div
                ref={el => {
                  if (el) cardRefs.current.set(c.id, el)
                  else cardRefs.current.delete(c.id)
                }}
                data-control="card"
                className={`clip-card ${image ? 'image-clip' : 'text-clip'}${isSelected ? ' is-selected' : ''}`}
                key={c.id}
                role="button"
                tabIndex={0}
                aria-selected={isSelected}
                aria-busy={busyId === c.id}
                aria-disabled={busyId !== null}
                onMouseEnter={() => setSelectedId(c.id)}
                onClick={() => void pasteClip(c)}
                onKeyDown={e => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    void pasteClip(c)
                  }
                }}
              >
                {image ? (
                  <>
                    <div className="clip-card-meta image-clip-category">
                      <span><small className="clip-category">图片</small></span>
                    </div>
                    <div className="clip-preview" data-scene-region="media" data-scene-key={`clipboard-image:${c.id}`}>
                      {(c.image_url || c.image_data)
                        ? <img src={c.image_url || c.image_data} loading="lazy" decoding="async" alt="剪贴板图片" />
                        : <ImageIcon size={25} />}
                    </div>
                    <div className="clip-card-meta image-clip-description">
                      <span>
                        <small className="clip-description image-resolution">{c.width} × {c.height}</small>
                        <small className="clip-description image-time">{c.time}</small>
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="clip-card-meta">
                    <span>
                      <small className="clip-category">文本</small>
                      <b>{c.text || '空文本'}</b>
                      <small className="clip-description">{c.time}</small>
                    </span>
                  </div>
                )}
                <div className="clip-card-float-actions">
                  <Button
                    variant="icon"
                    className="clip-delete-float"
                    title="删除此记录 (Delete)"
                    aria-label="删除此记录"
                    icon={<Trash2 size={13} />}
                    disabled={busyId !== null}
                    onClick={e => {
                      e.stopPropagation()
                      void deleteClip(c)
                    }}
                  />
                  <Button
                    variant="icon"
                    className="clip-copy-float"
                    title={copyLabel}
                    aria-label={copyLabel}
                    icon={<Copy size={14} />}
                    busy={busyId === c.id}
                    disabled={busyId !== null}
                    onClick={e => {
                      e.stopPropagation()
                      void copyClipOnly(c)
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!clips.length && (
        <div className="empty" role={loading ? undefined : 'status'} data-scene-region="panel" data-scene-key="clipboard-empty" data-scene-decoration="none">
          {loading ? <Skeleton label={pendingLabel} /> : <Clipboard size={28} />}
          {!loading && <b>{failed ? '无法读取剪贴板' : clipQuery.trim() ? '还没有匹配的记录' : '还没有剪贴板记录'}</b>}
          {!loading && !failed && <span>{clipQuery.trim() ? '试试其他关键词。' : '复制文本或图片后，它会出现在这里。'}</span>}
        </div>
      )}
    </section>
  )
}

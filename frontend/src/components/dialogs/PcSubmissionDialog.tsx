/** PC 桌面日志 AI 提单弹窗：选择禅道产品、提示词模板及补充预期/实际结果截图后提交分析。 */
import {Button} from '../controls/Button'
import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { FileText, LoaderCircle, Plus, Sparkles, X } from '../../themes/icons'
import { defaultPcAiPromptTemplate, includePcAiPromptTemplate } from '../../app/config'
import { normalizeSupplementalImage } from '../../domain/submissions'
import type { AiPromptTemplate, PcLogFile, PcLogPreview, PcSoftware, PcSubmissionOptions, SupplementalImage } from '../../domain/types'
import { hasApiMethod, waitForApi } from '../../platform/nativeApi'

type Props = {
  software:PcSoftware; file:PcLogFile; preview:PcLogPreview; templates:AiPromptTemplate[]; description:string
  activeTheme:string; accent:string; styleVariables:CSSProperties; onClose:()=>void; onSubmit:(options:PcSubmissionOptions)=>Promise<void>
}
type ImageRole = 'expected_screenshot'|'defect_screenshot'
type DraftImage = {id:string; file:File; staged:SupplementalImage}
const maxImages = 5
const maxImageBytes = 10 * 1024 * 1024
const readImageDataUrl = (file:File):Promise<string> => new Promise((resolve,reject) => {
  const reader = new FileReader()
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取补充图片'))
  reader.onerror = () => reject(new Error('无法读取补充图片'))
  reader.readAsDataURL(file)
})
const discardStagedImage = async (path:string) => {
  try {
    const native = await waitForApi(1200)
    if (hasApiMethod(native,'discard_staged_submission_image')) await native.discard_staged_submission_image(path)
  } catch { }
}

/** 渲染 PC 端 AI 提单确认弹窗，关闭时自动清理未提交的本地暂存图片。 */
export function PcSubmissionDialog({software,file,preview,templates,description,activeTheme,accent,styleVariables,onClose,onSubmit}:Props) {
  const dialogRef = useRef<HTMLElement>(null)
  const pcTemplates = includePcAiPromptTemplate(templates)
  const initialTemplate = pcTemplates.find(item => item.name.toLowerCase() === software.target_name.toLowerCase())
    || pcTemplates.find(item => item.name.toLowerCase() === software.name.toLowerCase())
    || pcTemplates.find(item => item.id === defaultPcAiPromptTemplate.id) || pcTemplates[0]
  const [targets, setTargets] = useState<string[]>([])
  const [projectName, setProjectName] = useState('')
  const [loading, setLoading] = useState(true)
  const [targetError, setTargetError] = useState('')
  const [demo, setDemo] = useState(false)
  const [templateId, setTemplateId] = useState(initialTemplate?.id || '')
  const [systemPrompt, setSystemPrompt] = useState(initialTemplate?.prompt || '')
  const [supplement, setSupplement] = useState(description)
  const [images, setImages] = useState<DraftImage[]>([])
  const imagesRef = useRef<DraftImage[]>([])
  const imageBusyRef = useRef(false)
  const submitBusyRef = useRef(false)
  const disposedRef = useRef(false)
  const [imageBusy, setImageBusy] = useState(false)
  const [imageError, setImageError] = useState('')
  const [submitBusy, setSubmitBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [expandedImageId, setExpandedImageId] = useState('')
  const expectedInputRef = useRef<HTMLInputElement>(null)
  const actualInputRef = useRef<HTMLInputElement>(null)
  const expandedImageRef = useRef<HTMLDivElement>(null)

  // 关闭弹窗时释放尚未提交的本地临时图片文件。
  useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
      if (!submitBusyRef.current) imagesRef.current.forEach(item => { void discardStagedImage(item.staged.path) })
    }
  }, [])
  // 关闭弹窗时释放尚未提交的本地临时图片文件。
  useEffect(() => { if (expandedImageId) expandedImageRef.current?.scrollIntoView({block:'nearest'}) }, [expandedImageId])

  const addImages = async (files:File[], role:ImageRole) => {
    if (imageBusyRef.current || submitBusyRef.current) return
    imageBusyRef.current = true
    setImageBusy(true)
    setImageError('')
    const next = [...imagesRef.current]
    let error = ''
    try {
      const native = await waitForApi(1200)
      if (!hasApiMethod(native,'stage_submission_image')) throw new Error('本地图片暂存服务尚未接入')
      for (const file of files) {
        if (next.length >= maxImages) { error = '补充图片最多保留 5 张'; break }
        if (!['image/png','image/jpeg'].includes(file.type) || !/\.(png|jpe?g)$/i.test(file.name)) {
          error = '只支持 PNG、JPG 或 JPEG 图片'; continue
        }
        if (file.size === 0 || file.size > maxImageBytes) { error = '每张图片不能超过 10 MiB'; continue }
        if (next.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) {
          error = '重复图片已忽略'; continue
        }
        const staged = await native.stage_submission_image(await readImageDataUrl(file),file.name)
        const image = staged?.ok ? normalizeSupplementalImage(staged.item,role) : null
        if (!image?.preview_data.startsWith('data:image/')) {
          error = staged?.message || '无法暂存图片：' + file.name; continue
        }
        if (disposedRef.current) { void discardStagedImage(image.path); continue }
        next.push({id:Math.random().toString(36).slice(2),file,staged:image})
        imagesRef.current = next
        setImages([...next])
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : '无法暂存补充图片'
    } finally {
      if (!disposedRef.current) setImageError(error)
      imageBusyRef.current = false
      if (!disposedRef.current) setImageBusy(false)
    }
  }
  const pasteImages = (event:ClipboardEvent<HTMLElement>, role:ImageRole) => {
    const files = Array.from(event.clipboardData.items).flatMap(item => {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) return []
      const file = item.getAsFile()
      return file ? [file] : []
    })
    if (!files.length) return
    event.preventDefault()
    if (imageBusyRef.current || submitBusyRef.current) return
    void addImages(files,role)
  }
  const removeImage = (id:string) => {
    const removed = imagesRef.current.find(item => item.id === id)
    imagesRef.current = imagesRef.current.filter(item => item.id !== id)
    setImages(imagesRef.current)
    if (expandedImageId === id) setExpandedImageId('')
    if (removed) void discardStagedImage(removed.staged.path)
    setImageError('')
  }

  // 关闭弹窗时释放尚未提交的本地临时图片文件。
  useEffect(() => {
    let active = true
    setTargets([])
    setProjectName('')
    setTargetError('')
    setLoading(true)
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLSelectElement>('select')?.focus()
    void (async () => {
      try {
        const native = await waitForApi(1200)
        if (!hasApiMethod(native, 'get_iris_projects') || !native.get_iris_projects) throw new Error('当前版本无法读取项目列表')
        const result = await native.get_iris_projects() as {ok:boolean; items?:string[]; demo?:boolean; message?:string}
        if (!result.ok) throw new Error(result.message || '无法读取项目列表')
        if (!active) return
        const items = Array.isArray(result.items) ? result.items.filter((item): item is string => typeof item === 'string' && !!item.trim()) : []
        if (!items.length) throw new Error('当前没有可用项目')
        setTargets(items)
        setDemo(!!result.demo)
        setProjectName(items.find(item => item.toLowerCase() === software.target_name.toLowerCase()) || '')
      } catch (error) { if (active) setTargetError(error instanceof Error ? error.message : '无法读取项目列表') }
      finally { if (active) setLoading(false) }
    })()
    return () => { active = false; previousFocus?.focus() }
  }, [software.id,software.target_name])

  const submit = async () => {
    if (submitBusyRef.current || imageBusyRef.current || loading || !projectName || !systemPrompt.trim()) return
    submitBusyRef.current = true
    setSubmitBusy(true); setSubmitError('')
    try {
      if (!targets.includes(projectName)) throw new Error('请选择有效的项目')
      const supplementalImages:PcSubmissionOptions['supplemental_images'] = imagesRef.current.map(({staged}) => ({path:staged.path,role:staged.role}))
      await onSubmit({app_id:software.id,file_id:file.id,snapshot_id:preview.snapshot_id,
        project_name:projectName,system_prompt:systemPrompt.trim(),
        additional_context:supplement.trim(),supplemental_images:supplementalImages})
      await Promise.all(imagesRef.current.map(item => discardStagedImage(item.staged.path)))
      imagesRef.current = []
      onClose()
    } catch (cause) { setSubmitError(cause instanceof Error ? cause.message : '提交 AI 分析失败') }
    finally { submitBusyRef.current = false; if (!disposedRef.current) setSubmitBusy(false) }
  }

  // 关闭弹窗时释放尚未提交的本地临时图片文件。
  useEffect(() => {
    const closeOnEscape = (event:globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (expandedImageId) setExpandedImageId('')
      else if (!imageBusy && !submitBusy) onClose()
    }
    window.addEventListener('keydown',closeOnEscape)
    return () => window.removeEventListener('keydown',closeOnEscape)
  }, [expandedImageId,imageBusy,submitBusy,onClose])

  // 在弹窗内锁定 Tab 焦点循环，防止焦点移出模态层。
  const handleKeyDown = (event:KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),textarea:not(:disabled)') || [])
    if (!controls.length) return
    if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length-1].focus() }
    else if (!event.shiftKey && document.activeElement === controls[controls.length-1]) { event.preventDefault(); controls[0].focus() }
  }

  const renderImageGroup = (role:ImageRole, label:string) => <div className="pc-image-group" role="group"
    aria-label={label + '图片'} tabIndex={0} onPaste={event => pasteImages(event,role)}>
    <div className="pc-image-heading"><span>{label}</span><small>{images.filter(item => item.staged.role === role).length} 张</small></div>
    <div className="pc-image-list">{images.filter(item => item.staged.role === role).map(item => <div className="pc-image-item" key={item.id}>
      <Button variant="iconQuiet" type="button" className="pc-image-thumb" title={'预览 ' + item.file.name} aria-label={'预览 ' + item.file.name}
        onClick={() => setExpandedImageId(item.id)}><img src={item.staged.preview_data} alt={item.file.name}/></Button>
      <Button iconOnly variant="delete" type="button" className="pc-image-remove" title="移除图片" aria-label={'移除 ' + item.file.name}
        disabled={imageBusy || submitBusy} onClick={() => removeImage(item.id)}><X size={12}/></Button>
    </div>)}
      {images.length < maxImages && <Button variant="icon" type="button" className="pc-image-add" title={'添加' + label + '图片'}
        aria-label={'添加' + label + '图片'} disabled={imageBusy || submitBusy} onClick={() => (role === 'expected_screenshot' ? expectedInputRef : actualInputRef).current?.click()}><Plus size={18}/></Button>}
    </div>
    <input ref={role === 'expected_screenshot' ? expectedInputRef : actualInputRef} type="file" multiple
      accept=".png,.jpg,.jpeg,image/png,image/jpeg" className="pc-image-input" aria-label={'选择' + label + '图片'}
      onChange={event => { void addImages(Array.from(event.target.files || []),role); event.target.value = '' }}/>
  </div>

  const expandedImage = images.find(item => item.id === expandedImageId)

  return createPortal(<div className={'pc-submission-backdrop themed-dialog-root theme-' + activeTheme}
    data-theme-accent={accent} style={styleVariables} role="presentation" onKeyDown={handleKeyDown}
    onMouseDown={event => { if (event.target === event.currentTarget && !imageBusy && !submitBusy) onClose() }}>
    <section ref={dialogRef} className="pc-submission-dialog" data-scene-region="overlay" role="dialog" aria-modal="true" aria-labelledby="pc-submission-title">
      <header><div><Sparkles size={18}/><h2 id="pc-submission-title">AI 一键提单</h2></div>
        <Button variant="icon" type="button" title="关闭" aria-label="关闭 PC 提单窗口" disabled={imageBusy || submitBusy} onClick={onClose}><X size={17}/></Button></header>
      <div className="pc-submission-body">
        <div className="pc-submission-source"><FileText size={17}/><div><b>{software.name}</b><span>{file.name} · {preview.record_count} 条日志</span></div><time>{preview.from}</time></div>
        <div className="pc-submission-fields">
          <label><span>所属项目</span><select data-control="dropdown" aria-label="所属项目" value={projectName} disabled={loading || !targets.length}
            onChange={event => setProjectName(event.target.value)}><option value="">{loading ? '正在读取项目列表' : '请选择项目'}</option>
            {targets.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
          {targetError && <p className="pc-target-error" role="alert">{targetError}</p>}
          {demo && <p className="pc-target-demo">演示项目列表</p>}
          <label><span>提示词模板</span><select data-control="dropdown" aria-label="提示词模板" value={templateId} onChange={event => {
            const next = pcTemplates.find(item => item.id === event.target.value)
            setTemplateId(next?.id || ''); setSystemPrompt(next?.prompt || '')
          }}><option value="">请选择提示词模板</option>{pcTemplates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label><span>系统提示词</span><textarea data-control="field" rows={5} maxLength={12000} value={systemPrompt} onChange={event => setSystemPrompt(event.target.value)}/></label>
          <label><span>补充说明</span><textarea data-control="field" rows={4} maxLength={4000} value={supplement} onChange={event => setSupplement(event.target.value)}
            onPaste={event => pasteImages(event,'expected_screenshot')} placeholder="描述复现操作和实际表现"/></label>
          <div className="pc-image-groups" aria-label="补充图片">{renderImageGroup('expected_screenshot','预期结果')}{renderImageGroup('defect_screenshot','实际结果')}</div>
          {imageBusy && <p className="pc-image-status" role="status">正在暂存图片…</p>}
          {imageError && <p className="pc-target-error" role="alert">{imageError}</p>}
          {submitError && <p className="pc-target-error" role="alert">{submitError}</p>}
          {expandedImage && <div ref={expandedImageRef} className="pc-image-expanded"><div><b>{expandedImage.file.name}</b>
            <Button variant="icon" type="button" title="关闭图片预览" aria-label="关闭图片预览" onClick={() => setExpandedImageId('')}><X size={15}/></Button></div>
            <img src={expandedImage.staged.preview_data} alt={expandedImage.file.name}/></div>}
        </div>
      </div>
      <footer><Button variant="cancel" type="button" onClick={onClose} disabled={imageBusy || submitBusy}>取消</Button><Button busy={!!(loading || imageBusy || submitBusy)} variant="confirm" type="button"
        disabled={loading || imageBusy || submitBusy || !projectName || !systemPrompt.trim()} onClick={() => void submit()}>
        {loading || imageBusy || submitBusy ? <LoaderCircle className="spinning" size={15}/> : <Sparkles size={15}/>}提交 AI 分析</Button></footer>
    </section>
  </div>, document.body)
}

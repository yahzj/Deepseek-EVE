import { useId, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ImagePlus, X } from 'lucide-react'
import { BUILD, BUILD_FORM } from '../game/buildInfo'
import { tr } from '../i18n/locale'
import {
  LIMITS, feedbackError, feedbackFields, feedbackMeta, feedbackReceipt, readDraft, validBootCode, writeDraft,
  type FeedbackField, type FeedbackKind,
} from './feedbackForm'

const FEEDBACK_ENDPOINT = 'https://game.bajibaji.party:7777/api/feedback'
const MAX_IMAGES = 3
const MAX_IMAGE_MB = 5
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

async function readImage(file: File): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reader.onabort = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = url
  await image.decode()
  return url
}

function useScreenshots() {
  const nextId = useRef(0)
  const slots = useRef(new Map<number, string>())
  const [shots, setShots] = useState<[number, string][]>([])
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<number | null>(null)

  useLayoutEffect(() => {
    const pending = slots.current
    return () => pending.clear()
  }, [])

  function remove(id: number) {
    slots.current.delete(id)
    setShots([...slots.current])
    setError('')
    if (preview === id) setPreview(null)
  }

  function add(files: File[]) {
    const current = slots.current
    setError('')
    for (const file of files) {
      if (current.size >= MAX_IMAGES) {
        setError(tr('ui.feedback.011', { p1: MAX_IMAGES }))
        break
      }
      if (!IMAGE_TYPES.includes(file.type)) {
        setError(tr('ui.feedback.010'))
        continue
      }
      if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        setError(tr('ui.feedback.012', { p1: MAX_IMAGE_MB }))
        continue
      }
      // 先占位再读取。删除或关闭后，迟到的结果不能重新插入截图。
      const id = ++nextId.current
      current.set(id, '')
      void readImage(file).then((url) => {
        if (!current.has(id)) return
        current.set(id, url)
        setShots([...current])
      }, () => {
        if (!current.delete(id)) return
        setError(tr('ui.feedback.030'))
        setShots([...current])
      })
    }
    setShots([...current])
  }

  function images() {
    const urls = [...slots.current.values()]
    if (urls.some((url) => !url)) return null
    return urls.map((url) => ({ data: url.slice(url.indexOf(',') + 1) }))
  }

  return { shots, add, remove, images, error, preview, setPreview, pending: shots.some(([, url]) => !url) }
}

function Receipt({ number, url }: ReturnType<typeof feedbackReceipt>) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setCopy('copied')
    } catch {
      setCopy('failed')
    }
  }
  return (
    <div className="app-feedback-done" role="status">
      <div className="app-feedback-done-title">{tr('ui.feedback.007')}</div>
      {number !== null && <strong data-feedback-number={number}>{tr('ui.feedback.032', { p1: number })}</strong>}
      {url && <>
        {BUILD_FORM === 'web' && (
          <a data-feedback-link href={url} target="_blank" rel="noopener noreferrer">{tr('ui.feedback.033')}</a>
        )}
        <button type="button" className="app-btn" data-feedback-copy onClick={() => void copyLink(url)}>
          {copy === 'copied' ? tr('ui.App.044') : tr('ui.feedback.034')}
        </button>
        {copy === 'failed' && <>
          <span>{tr('ui.feedback.035')}</span>
          <input className="app-feedback-input" readOnly aria-label={tr('ui.feedback.033')} value={url} onFocus={(e) => e.target.select()} />
        </>}
      </>}
    </div>
  )
}

/** 游戏内反馈弹窗：描述 + Ctrl+V 粘贴截图 → 服务器代发 GitHub Issue。 */
export function FeedbackDialog({ onClose, initialText, bootCode }: {
  onClose: () => void
  /** 载入失败时预填的诊断文本：玩家不用打字就能提交 */
  initialText?: string
  /** 载入失败的自检代号，随请求一起提交，便于后台对表 */
  bootCode?: string
}) {
  const code = validBootCode(bootCode)
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const sending = useRef(false)
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [drafts, setDrafts] = useState(() => ({
    bug: readDraft('bug', code, initialText),
    suggestion: readDraft('suggestion'),
  }))
  const bugs = useScreenshots()
  const suggestions = useScreenshots()
  const screenshots = kind === 'bug' ? bugs : suggestions
  const draft = drafts[kind]
  const [busy, setBusy] = useState(false)
  const [unsaved, setUnsaved] = useState({ bug: false, suggestion: false })
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<FeedbackField | null>(null)
  const [done, setDone] = useState<ReturnType<typeof feedbackReceipt> | null>(null)

  useLayoutEffect(() => {
    const node = dialog.current!
    const viewport = window.visualViewport
    function fit() {
      if (!viewport) return
      node.style.top = viewport.offsetTop + 'px'
      node.style.left = viewport.offsetLeft + 'px'
      node.style.width = viewport.width + 'px'
      node.style.height = viewport.height + 'px'
      if (node.open && node.contains(document.activeElement)) {
        document.activeElement?.scrollIntoView({ block: 'nearest' })
      }
    }
    fit()
    node.showModal()
    viewport?.addEventListener('resize', fit)
    viewport?.addEventListener('scroll', fit)
    return () => {
      viewport?.removeEventListener('resize', fit)
      viewport?.removeEventListener('scroll', fit)
      node.close()
    }
  }, [])

  useLayoutEffect(() => {
    if (done) dialog.current?.querySelector('button')?.focus()
    if (invalid) dialog.current?.querySelector<HTMLElement>(`[name="${invalid}"]`)?.focus()
  }, [done, invalid])

  function choose(next: FeedbackKind) {
    if (sending.current || kind === next) return
    setKind(next)
    setError('')
    setInvalid(null)
  }

  function update(field: FeedbackField, value: string) {
    const next = { ...draft, [field]: value }
    setDrafts({ ...drafts, [kind]: next })
    setUnsaved({ ...unsaved, [kind]: !writeDraft(kind, code, next) })
    setError('')
    if (invalid === field) setInvalid(null)
  }

  function onPaste(e: ClipboardEvent<HTMLDialogElement>) {
    const files = Array.from(e.clipboardData.files)
    if (!files.length) {
      for (const item of Array.from(e.clipboardData.items)) {
        const file = item.kind === 'file' && item.getAsFile()
        if (file) files.push(file)
      }
    }
    if (!files.length) return
    e.preventDefault()
    if (!sending.current && !done) screenshots.add(files)
  }

  async function submit() {
    if (sending.current || screenshots.pending || done) return
    const fields = feedbackFields(kind, draft)
    if (!fields.text) {
      setInvalid('text')
      return
    }
    for (const name of Object.keys(LIMITS) as FeedbackField[]) {
      if ((fields[name]?.length ?? 0) > LIMITS[name]) {
        setInvalid(name)
        return
      }
    }
    const images = screenshots.images()
    if (!images) return
    sending.current = true
    setBusy(true)
    setError('')
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 60000)
    try {
      const res = await fetch(FEEDBACK_ENDPOINT, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...fields,
          images,
          meta: feedbackMeta(kind, code),
        }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok || payload?.ok !== true) {
        setError(feedbackError(res.status, payload))
        return
      }
      const receipt = feedbackReceipt(payload)
      if (receipt.number === null) {
        setError(tr('ui.feedback.039'))
        return
      }
      setDone(receipt)
      writeDraft(kind, code, null)
    } catch {
      setError(tr('ui.feedback.039'))
    } finally {
      window.clearTimeout(timer)
      sending.current = false
      setBusy(false)
    }
  }

  function field(name: FeedbackField, label: string, placeholder?: string) {
    const props = {
      name, 'data-feedback-field': name,
      value: draft[name], maxLength: LIMITS[name], placeholder,
      disabled: busy, required: name === 'text',
      'aria-invalid': invalid === name,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(name, e.target.value),
    }
    return (
      <label className="app-feedback-field">
        <span className="app-feedback-label">
          {label}
          <span aria-hidden="true" className="app-dim">{draft[name].length}/{LIMITS[name]}</span>
        </span>
        {name === 'title'
          ? <input type="text" autoComplete="off" className="app-feedback-input" {...props} />
          : <textarea className={name === 'text' ? 'app-feedback-textarea' : 'app-feedback-input'} rows={name === 'text' ? 4 : 2} {...props} />}
        {invalid === name && (
          <span role="alert" className="app-feedback-error">
            {name === 'text' && !draft.text.trim() ? tr('ui.feedback.009')
              : name === 'text' ? tr('ui.feedback.013', { p1: LIMITS.text }) : tr('ui.feedback.038', { p1: LIMITS[name] })}
          </span>
        )}
      </label>
    )
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="app-modal-mask app-feedback-mask"
      aria-labelledby={heading}
      aria-describedby={done ? undefined : `${heading}-warning`}
      onCancel={(e) => { e.preventDefault(); if (!sending.current) onClose() }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget && !sending.current) onClose()
      }}
      onPaste={onPaste}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!sending.current && !done && e.dataTransfer.files.length) screenshots.add(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="app-modal app-feedback-modal" data-feedback-dialog={kind}>
        <div className="app-modal-head">
          {/* ⟪文案调整 2026-12-28⟫ 明示两类反馈及公开范围。 */}
          <span id={heading} className="app-report-title">{tr('ui.feedback.001')}</span>
          <button type="button" className="app-btn is-small" data-feedback-close disabled={busy} onClick={onClose}>
            {tr('ui.feedback.005')}
          </button>
        </div>
        <div className="app-modal-body" aria-busy={busy}>
          {done ? <Receipt {...done} /> : <>
            <div className="app-subtabs app-feedback-kinds" role="group" aria-label={tr('ui.feedback.037')}>
              {(['bug', 'suggestion'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  data-feedback-kind={option}
                  className={`app-subtab${kind === option ? ' is-active' : ''}`}
                  aria-pressed={kind === option}
                  disabled={busy}
                  onClick={() => choose(option)}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                    e.preventDefault()
                    const next = option === 'bug' ? 'suggestion' : 'bug'
                    choose(next)
                    dialog.current?.querySelector<HTMLButtonElement>(`[data-feedback-kind="${next}"]`)?.focus()
                  }}
                >
                  {option === 'bug' ? tr('ui.feedback.016') : tr('ui.feedback.017')}
                </button>
              ))}
            </div>
            <div id={`${heading}-warning`} className="app-feedback-warning" data-feedback-warning role="note">
              <AlertTriangle size={18} aria-hidden />
              <div><strong>{tr('ui.feedback.018')}</strong>{tr('ui.feedback.019')}</div>
            </div>
            {field('title', tr('ui.feedback.020'), tr('ui.feedback.021'))}
            {kind === 'bug' ? <>
              {field('text', tr('ui.feedback.022'), tr('ui.feedback.003'))}
              {field('steps', tr('ui.feedback.025'))}
              {field('expected', tr('ui.feedback.026'))}
            </> : field('text', tr('ui.feedback.023'), tr('ui.feedback.024'))}
            <div className="app-feedback-attachments">
              <input
                ref={picker} type="file" hidden multiple accept={IMAGE_TYPES.join(',')}
                data-feedback-file disabled={busy}
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? [])
                  e.currentTarget.value = ''
                  if (!sending.current && files.length) screenshots.add(files)
                }}
              />
              <button
                type="button" className="app-btn" data-feedback-add
                disabled={busy || screenshots.shots.length >= MAX_IMAGES} onClick={() => picker.current?.click()}
              >
                <ImagePlus size={16} aria-hidden />{tr('ui.feedback.027')}
              </button>
              <span className="app-feedback-hint">{tr('ui.feedback.028', { p1: MAX_IMAGES, p2: MAX_IMAGE_MB })}</span>
            </div>
            {screenshots.shots.length > 0 && (
              <div className="app-feedback-shots">
                {screenshots.shots.map(([id, url], index) => (
                  <div key={id} className={`app-feedback-shot${screenshots.preview === id ? ' is-expanded' : ''}`}>
                    <button
                      className="app-feedback-preview" type="button" data-feedback-preview
                      aria-expanded={screenshots.preview === id} disabled={!url || busy}
                      onClick={() => screenshots.setPreview(screenshots.preview === id ? null : id)}
                    >
                      {url ? <img src={url} alt={tr('ui.feedback.031', { p1: index + 1 })} draggable={false} />
                        : tr('ui.feedback.029')}
                    </button>
                    <button
                      className="app-feedback-shot-del" type="button" data-feedback-remove
                      aria-label={tr('ui.feedback.015')} title={tr('ui.feedback.015')}
                      disabled={busy} onClick={() => screenshots.remove(id)}
                    >
                      <X size={18} aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {screenshots.error && <div className="app-feedback-error" role="alert">{screenshots.error}</div>}
            <div className={unsaved[kind] ? 'app-feedback-error' : 'app-feedback-hint'} role="status">
              {unsaved[kind] ? tr('ui.feedback.036') : tr('ui.feedback.002')}
            </div>
            {error && <div className="app-feedback-error" role="alert">{error}</div>}
            <div className="app-feedback-foot">
              <span className="app-dim">
                {tr('ui.feedback.014', {
                  p1: BUILD.version,
                  p2: BUILD_FORM === 'web' ? tr('ui.App.172') : tr('ui.App.173'),
                })}
                {kind === 'bug' && code ? ` · ${tr('ui.boot.205', { p1: code })}` : ''}
              </span>
              <span className="app-settings-btns">
                <button type="button" className="app-btn is-small" disabled={busy} onClick={onClose}>
                  {tr('ui.feedback.005')}
                </button>
                <button
                  type="button" className="app-btn is-small is-primary" data-feedback-submit
                  disabled={busy || screenshots.pending} onClick={() => void submit()}
                >
                  {busy ? tr('ui.feedback.006') : screenshots.pending ? tr('ui.feedback.029') : tr('ui.feedback.004')}
                </button>
              </span>
            </div>
          </>}
        </div>
      </div>
    </dialog>,
    document.body,
  )
}

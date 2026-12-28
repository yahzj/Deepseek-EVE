import { BOOT_CODES, BOOT_STAGES, type BootCodeId } from '../game/bootProgress'
import { BUILD, BUILD_FORM } from '../game/buildInfo'
import { tr } from '../i18n/locale'

export type FeedbackKind = 'bug' | 'suggestion'
export const LIMITS = { title: 80, text: 4000, steps: 1500, expected: 500 } as const
export type FeedbackField = keyof typeof LIMITS
export type FeedbackDraft = Record<FeedbackField, string>

const DRAFT_KEY = 'whale-idle:feedback-draft'
const EMPTY: FeedbackDraft = { title: '', text: '', steps: '', expected: '' }

export function validBootCode(code?: string): BootCodeId | undefined {
  return code && Object.hasOwn(BOOT_CODES, code) ? code as BootCodeId : undefined
}

// formatBootDiagnostics 还包含地址、浏览器与任意错误详情。仅从固定工序和计时行重建公开摘要。
function bootSummary(code: BootCodeId, initialText: string): string {
  const [, stageLine, timeLine] = initialText.split('\n', 3)
  const stage = BOOT_STAGES.find(({ labelKey }) => stageLine?.endsWith(tr(labelKey)))
  const seconds = timeLine?.match(/\d{1,8}\.\d/)?.[0]
  return [
    tr(BOOT_CODES[code].titleKey),
    tr('ui.boot.205', { p1: code }),
    stage && tr(stage.labelKey),
    seconds && tr('ui.boot.206', { p1: seconds }),
  ].filter(Boolean).join('\n')
}

function draftKey(kind: FeedbackKind, code?: BootCodeId): string {
  return kind === 'bug' && code ? `${DRAFT_KEY}:bug:${code}` : `${DRAFT_KEY}:${kind}`
}

export function readDraft(kind: FeedbackKind, code?: BootCodeId, initialText = ''): FeedbackDraft {
  const draft = { ...EMPTY }
  if (kind === 'bug' && code) draft.text = bootSummary(code, initialText)
  try {
    const raw = localStorage.getItem(draftKey(kind, code))
    if (raw !== null) {
      const stored = JSON.parse(raw)
      for (const field of Object.keys(EMPTY) as FeedbackField[]) {
        if (typeof stored?.[field] === 'string') draft[field] = stored[field]
      }
    } else if (kind === 'bug' && !code) {
      const legacy = localStorage.getItem(DRAFT_KEY) ?? ''
      // 旧版在编辑启动诊断后会把整段写进普通草稿，迁移时去掉其中的自动诊断私密行。
      draft.text = legacy.includes('【载入失败】自检代号 SG-')
        ? legacy.replace(/^(?:地址|浏览器|存档大小|详情)：.*(?:\r?\n|$)/gm, '')
        : legacy
    }
  } catch {
    // 禁用本地存储时仍可填写、提交。
  }
  return draft
}

export function writeDraft(kind: FeedbackKind, code: BootCodeId | undefined, draft: FeedbackDraft | null): boolean {
  try {
    const key = draftKey(kind, code)
    if (draft && Object.values(draft).some(Boolean)) localStorage.setItem(key, JSON.stringify(draft))
    else localStorage.removeItem(key)
    if (kind === 'bug' && !code) localStorage.removeItem(DRAFT_KEY)
    return true
  } catch {
    return false
  }
}

export function feedbackFields(kind: FeedbackKind, draft: FeedbackDraft) {
  const text = draft.text.trim()
  const title = draft.title.trim() || text.split(/[\r\n]/, 1)[0].slice(0, LIMITS.title).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
  const steps = kind === 'bug' ? draft.steps.trim() : ''
  const expected = kind === 'bug' ? draft.expected.trim() : ''
  return { kind, title, text, ...(steps && { steps }), ...(expected && { expected }) }
}

export function feedbackMeta(kind: FeedbackKind, code?: BootCodeId) {
  return {
    version: BUILD.version,
    platform: BUILD_FORM,
    sha: BUILD.sha,
    ...(kind === 'bug' && code ? { bootCode: code } : {}),
  }
}

export function feedbackError(status: number, payload: { code?: string; retryAfterMs?: number } | null): string {
  const retry = payload?.retryAfterMs
  if (status === 429 && typeof retry === 'number' && Number.isFinite(retry) && retry > 0) {
    return tr('ui.feedback.040', { p1: Math.ceil(retry / 1000) })
  }
  if (status === 413) return tr('ui.feedback.045')
  switch (payload?.code) {
    case 'feedback_empty': return tr('ui.feedback.009')
    case 'feedback_too_long': return tr('ui.feedback.013', { p1: LIMITS.text })
    case 'feedback_images_disabled': return tr('ui.feedback.043')
    case 'bad_feedback_image': return tr('ui.feedback.030')
    case 'github_issue_failed': return tr('ui.feedback.042')
  }
  return status === 400 ? tr('ui.feedback.044') : tr('ui.feedback.041')
}

export function feedbackReceipt(data: { number?: unknown; url?: unknown }) {
  const { number, url } = data
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number <= 0) return { number: null, url: null }
  const issue = typeof url === 'string' && /^https:\/\/github\.com\/[a-zA-Z0-9][\w-]*\/[\w.-]+\/issues\/([1-9]\d*)$/.exec(url)
  const safe = issue && issue[1] === String(number) && new URL(issue[0]).href === url
  return { number, url: safe ? issue[0] : null }
}

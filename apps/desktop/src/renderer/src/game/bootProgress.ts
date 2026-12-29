/**
 * 启动工序与自检代号：页面载入进度、失败代号、诊断文本的唯一来源。
 * 玩家可见文案在 packages/data/src/l10n/table.ts（ui.boot.001-213）；
 * 预置包阶段的 SG-01/02/03 由 web/public/boot.js 直接显示（那时业务包还没加载），
 * 代号对照与排查口径见 docs/boot-codes.md。
 */

export type BootStageId =
  | 'wake'
  | 'sync'
  | 'lock'
  | 'probe'
  | 'read'
  | 'verify'
  | 'settle'
  | 'persist'
  | 'bridge'

export type BootCodeId =
  | 'SG-01'
  | 'SG-02'
  | 'SG-03'
  | 'SG-04'
  | 'SG-05'
  | 'SG-06'
  | 'SG-07'
  | 'SG-08'
  | 'SG-09'
  | 'SG-FF'

export interface BootDownloadSnapshot {
  /** 已收到的引擎包字节数。浏览器无法提供实时字节数时保持为 0。 */
  readonly loadedBytes: number
  /** 引擎包总字节数，服务器未提供 Content-Length 时为空。 */
  readonly totalBytes: number | null
  /** 当前可观测到的资源请求数。 */
  readonly resourceCount: number
  /** 已完成的资源请求数。 */
  readonly completedResources: number
  /** 是否仍在等待资源下载或大小探测。 */
  readonly active: boolean
}

const EMPTY_DOWNLOAD: BootDownloadSnapshot = {
  loadedBytes: 0,
  totalBytes: null,
  resourceCount: 0,
  completedResources: 0,
  active: false,
}

function normalizeDownload(input: unknown): BootDownloadSnapshot | null {
  if (input === null || typeof input !== 'object') return null
  const value = input as Partial<BootDownloadSnapshot>
  const loadedBytes = Number(value.loadedBytes)
  const totalBytes = value.totalBytes === null || value.totalBytes === undefined ? null : Number(value.totalBytes)
  const resourceCount = Number(value.resourceCount)
  const completedResources = Number(value.completedResources)
  if (!Number.isFinite(loadedBytes) || !Number.isFinite(resourceCount) || !Number.isFinite(completedResources)) return null
  return {
    loadedBytes: Math.max(0, Math.floor(loadedBytes)),
    totalBytes: totalBytes !== null && Number.isFinite(totalBytes) ? Math.max(0, Math.floor(totalBytes)) : null,
    resourceCount: Math.max(0, Math.floor(resourceCount)),
    completedResources: Math.max(0, Math.floor(completedResources)),
    active: value.active === true,
  }
}

/**
 * 读取预置启动脚本记录的下载统计，桌面端则回退到 Performance Resource Timing。
 * 资源计时只会在请求完成后出现，因此未知总量时由界面显示活动状态，避免伪造百分比。
 */
export function bootDownloadSnapshot(): BootDownloadSnapshot {
  if (typeof window === 'undefined') return EMPTY_DOWNLOAD

  const bridge = (window as Window & {
    __WHALE_BOOT__?: { download?: unknown; entrySrc?: string }
  }).__WHALE_BOOT__
  const explicit = normalizeDownload(bridge?.download)
  if (explicit !== null) return explicit

  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return EMPTY_DOWNLOAD
  const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
  const entrySrc = bridge?.entrySrc
  const target = entrySrc
    ? entries.filter((entry) => entry.name === entrySrc && entry.initiatorType === 'script')
    : entries.filter((entry) => entry.initiatorType === 'script')
  const usable = target.length > 0 ? target : entries
  let loadedBytes = 0
  let completedResources = 0
  for (const entry of usable) {
    const bodyBytes = Number(entry.encodedBodySize) || 0
    const transferBytes = Number(entry.transferSize) || 0
    loadedBytes += Math.max(bodyBytes, transferBytes)
    if (entry.responseEnd > 0) completedResources += 1
  }
  if (usable.length === 0) return EMPTY_DOWNLOAD
  return {
    loadedBytes: Math.max(0, Math.floor(loadedBytes)),
    totalBytes: loadedBytes > 0 ? Math.max(0, Math.floor(loadedBytes)) : null,
    resourceCount: usable.length,
    completedResources,
    active: completedResources < usable.length,
  }
}

export interface BootStageDef {
  readonly id: BootStageId
  readonly labelKey: string
  /** 该工序完成后的整体进度（0-100），只在真实完成时前进 */
  readonly percent: number
  readonly slowMs: number
  readonly failMs: number
  readonly failCode: BootCodeId | null
}

export const BOOT_STAGES: readonly BootStageDef[] = [
  { id: 'wake', labelKey: 'ui.boot.001', percent: 4, slowMs: 0, failMs: 0, failCode: null },
  { id: 'sync', labelKey: 'ui.boot.002', percent: 20, slowMs: 0, failMs: 0, failCode: null },
  { id: 'lock', labelKey: 'ui.boot.003', percent: 30, slowMs: 5000, failMs: 15000, failCode: 'SG-05' },
  { id: 'probe', labelKey: 'ui.boot.004', percent: 38, slowMs: 4000, failMs: 15000, failCode: 'SG-04' },
  { id: 'read', labelKey: 'ui.boot.005', percent: 58, slowMs: 6000, failMs: 25000, failCode: 'SG-06' },
  { id: 'verify', labelKey: 'ui.boot.006', percent: 68, slowMs: 8000, failMs: 30000, failCode: 'SG-09' },
  { id: 'settle', labelKey: 'ui.boot.007', percent: 84, slowMs: 8000, failMs: 45000, failCode: 'SG-07' },
  { id: 'persist', labelKey: 'ui.boot.008', percent: 92, slowMs: 6000, failMs: 25000, failCode: 'SG-08' },
  { id: 'bridge', labelKey: 'ui.boot.009', percent: 100, slowMs: 8000, failMs: 30000, failCode: 'SG-09' },
]

export interface BootCodeDef {
  readonly titleKey: string
  readonly adviceKey: string
}

export const BOOT_CODES: Readonly<Record<BootCodeId, BootCodeDef>> = {
  'SG-01': { titleKey: 'ui.boot.101', adviceKey: 'ui.boot.102' },
  'SG-02': { titleKey: 'ui.boot.103', adviceKey: 'ui.boot.104' },
  'SG-03': { titleKey: 'ui.boot.105', adviceKey: 'ui.boot.106' },
  'SG-04': { titleKey: 'ui.boot.107', adviceKey: 'ui.boot.108' },
  'SG-05': { titleKey: 'ui.boot.109', adviceKey: 'ui.boot.110' },
  'SG-06': { titleKey: 'ui.boot.111', adviceKey: 'ui.boot.112' },
  'SG-07': { titleKey: 'ui.boot.113', adviceKey: 'ui.boot.114' },
  'SG-08': { titleKey: 'ui.boot.115', adviceKey: 'ui.boot.116' },
  'SG-09': { titleKey: 'ui.boot.117', adviceKey: 'ui.boot.118' },
  'SG-FF': { titleKey: 'ui.boot.119', adviceKey: 'ui.boot.120' },
}

export function bootStageIndexOf(id: BootStageId): number {
  const index = BOOT_STAGES.findIndex((stage) => stage.id === id)
  return index < 0 ? 0 : index
}

/** 已完成工序的进度；当前工序进行中时停在上一道工序的完成值 */
export function bootCompletedPercentOf(id: BootStageId): number {
  const index = bootStageIndexOf(id)
  return index <= 0 ? 0 : BOOT_STAGES[index - 1]!.percent
}

export function bootStageDefOf(id: BootStageId): BootStageDef {
  return BOOT_STAGES[bootStageIndexOf(id)]!
}

export interface BootDiagnosticsInput {
  code: BootCodeId
  stageId: BootStageId | null
  /** 已经翻译好的工序名；预置包阶段传「引擎包同步」 */
  stageLabel: string
  elapsedMs: number
  detail?: string
  saveBytes?: number | null
}

type DiagnosticText = (id: string, params?: Record<string, string | number>) => string

function versionLines(tr: DiagnosticText): string[] {
  const build = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'
  const sha = typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : 'dev'
  const time = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '—'
  return [tr('ui.boot.216', { p1: build, p2: sha, p3: time })]
}

/** 反馈与排查用的诊断文本：玩家一键提交或复制给管理员 */
export function formatBootDiagnostics(tr: DiagnosticText, input: BootDiagnosticsInput): string {
  const seconds = (input.elapsedMs / 1000).toFixed(1)
  const lines = [
    tr('ui.boot.217', { p1: input.code }),
    tr('ui.boot.218', { p1: input.stageLabel }),
    tr('ui.boot.219', { p1: seconds }),
    ...versionLines(tr),
    tr('ui.boot.220', { p1: typeof window !== 'undefined' && window.whale !== undefined ? 'desktop' : 'web' }),
  ]
  if (typeof window !== 'undefined') {
    lines.push(tr('ui.boot.221', { p1: window.location.origin + window.location.pathname }))
    lines.push(navigator.onLine ? tr('ui.boot.222') : tr('ui.boot.223'))
    lines.push(tr('ui.boot.224', { p1: navigator.userAgent }))
  }
  if (input.saveBytes !== undefined && input.saveBytes !== null) {
    lines.push(tr('ui.boot.225', { p1: (input.saveBytes / 1024).toFixed(0) }))
  }
  if (input.detail !== undefined && input.detail !== '') lines.push(tr('ui.boot.226', { p1: input.detail }))
  return lines.join('\n')
}

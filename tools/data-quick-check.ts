/**
 * T0 数据微调定向核对（AGENTS.md §2.2 / 开发约定 §二）
 *
 * 对照判档基线与工作区的 packages/data/src/static/*.json，逐条目报告数值差异，
 * 并对市场卡做三项判定：价格合法、主键/引用未被改动、下架后不产生死物品。
 *
 * 边界：**不读、不写、不重导 content-csv/**（那是船长审查用的 gitignore 派生副本）；
 * 不复跑 content:check / typecheck / l10n / ui:rot-check，全套检查留给 T1/T2。
 * 工具报 ⚠ 时改动自动升回 T1，按正常流程处理。
 *
 * 用法：npm run data:quick [-- --base <提交>]
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { changes, git } from './verification/changes'

const STATIC_REL = 'packages/data/src/static'
export const isQuickTable = (file: string) => /^packages\/data\/src\/static\/(items|market)\.json$/.test(file)
type Row = Record<string, unknown>
type Doc = { groups: Record<string, Row[]> }

/** 收集静态表里所有 id/key/refId，用于判断引用是否仍然存在 */
function idPool(doc: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(doc)) { for (const v of doc) idPool(v, out); return out }
  if (!doc || typeof doc !== 'object') return out
  const obj = doc as Record<string, unknown>
  for (const k of ['id', 'key', 'refId']) if (typeof obj[k] === 'string') out.add(obj[k] as string)
  for (const v of Object.values(obj)) idPool(v, out)
  return out
}

function onlyNumbers(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number') return typeof b === 'number' && Number.isFinite(b)
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && onlyNumbers(v, (b as Row)[k]))
}

export function inspectData(root: string, base: string, file: string) {
  const notes: string[] = []
  const warnings: string[] = []
  const errors: string[] = []
  const market = file.endsWith('/market.json')
  const before: Doc = JSON.parse(git(root, 'show', base + ':' + file))
  const after: Doc = JSON.parse(readFileSync(join(root, file), 'utf8'))
  const id = (r: Row) => String(r.key ?? r.id)
  const removed: string[] = []
  if (!isDeepStrictEqual({ ...before, groups: undefined }, { ...after, groups: undefined }) ||
      !isDeepStrictEqual(Object.keys(before.groups), Object.keys(after.groups))) warnings.push('表头或分组变化')
  for (const [group, rows] of Object.entries(before.groups)) {
    const next = after.groups[group] ?? []
    const entries = new Map(next.map(r => [id(r), r]))
    const kept = rows.filter(r => entries.has(id(r)))
    if (entries.size !== next.length || !isDeepStrictEqual(kept.map(id), next.map(id))) warnings.push(group + ' 新增、重排或重复了条目')
    for (const row of rows) {
      const key = id(row)
      const current = entries.get(key)
      if (!current) {
        notes.push(key + ' 移除')
        if (market && typeof row.refId === 'string') removed.push(row.refId)
        else warnings.push(key + ' 非市场卡移除')
        continue
      }
      if (isDeepStrictEqual(row, current)) continue
      if (!onlyNumbers(row, current)) warnings.push(key + ' 存在非数值变动')
      if (row.basePrice !== current.basePrice && !(typeof current.basePrice === 'number' && Number.isFinite(current.basePrice) && current.basePrice > 0))
        errors.push(key + ' 的 basePrice 必须为正数')
      for (const field of Object.keys(current)) if (!isDeepStrictEqual(row[field], current[field]))
        notes.push(key + '.' + field + ' ' + JSON.stringify(row[field]) + ' → ' + JSON.stringify(current[field]))
    }
  }
  if (removed.length) {
    const pool = new Set<string>()
    for (const name of readdirSync(join(root, STATIC_REL))) {
      if (name.endsWith('.json') && name !== 'market.json') idPool(JSON.parse(readFileSync(join(root, STATIC_REL, name), 'utf8')), pool)
    }
    for (const key of removed) if (pool.has(key)) errors.push('下架会让 ' + key + ' 成为死物品（仍被内容表引用）')
  }
  return { notes, warnings, errors }
}

export function printData(audit: ReturnType<typeof inspectData>) {
  for (const note of audit.notes.slice(0, 15)) console.log('  ' + note)
  if (audit.notes.length > 15) console.log('  … 另有 ' + (audit.notes.length - 15) + ' 项')
  for (const note of audit.warnings) console.warn('⚠ 超出 T0，需跑 T1。' + note)
  for (const error of audit.errors) console.error('✗ ' + error)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: { base: { type: 'string' } } })
  const root = process.cwd()
  const { base, files } = changes(root, values.base)
  const data = files.filter(f => f.startsWith(STATIC_REL + '/') && f.endsWith('.json'))
  console.log('data:quick · 对照 ' + base.slice(0, 9) + '，' + data.length + ' 张表')
  if (data.length) {
    if (data.length !== 1 || !isQuickTable(data[0])) throw new Error('超出单表快检范围，需跑 T1')
    const audit = inspectData(root, base, data[0])
    printData(audit)
    if (audit.errors.length || audit.warnings.length) process.exitCode = 1
  }
}

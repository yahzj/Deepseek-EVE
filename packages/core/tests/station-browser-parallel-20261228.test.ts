import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { options, matrix, runMatrix, monitor } = require('../../../tools/player-station-game/browserParallel.cjs')
const { transportSource } = require('../../../tools/player-station-game/transportSmoke.cjs')

type Shard = { id: string; layout: string; width: number; expected: string[]; debug: boolean; preview: boolean; transport: boolean }
type Report = {
  output: string; success: boolean; cases: { case: string }[]; screenshots: string[]
  consoleErrors: unknown[]; exceptions: unknown[]; failures: unknown[]
}
const base = { suite: 'all', jobs: 2, target: resolve('web'), output: resolve('synthetic'), buildModified: 'test' }
const layouts = ['classic-1366', 'classic-390', 'modern-1366', 'modern-390']
const handover = ['preview-growth']
const supply = ['scan', 'switch', 'supply']
const preview = [...handover, 'first-task-lesson', 'station-lesson', ...supply, 'resident']
const debug = ['ready-debug', 'wheel-debug', 'handover-debug', 'crew-debug', 'source-debug', 'discovered-normal']
const transport = ['transport']

function pass(shard: Shard, report: Report) {
  report.success = true
  report.cases = shard.expected.map(name => ({ case: name }))
  report.screenshots.push(join(report.output, 'film.png'))
}

it('保留默认两套、指定构建优先级、运输合成档目录及互斥开关', () => {
  const args = ['--all', '--jobs=4', '--dist', base.target]
  expect(options(args, { WHALE_STATION_DIST: 'other' })).toEqual({ suite: 'all', jobs: 4, target: base.target })
  expect(options([], { WHALE_STATION_DIST: 'candidate' })).toEqual({ suite: 'both', jobs: 2, target: resolve('candidate') })
  expect(options(['--jobs', '1', '--preview'])).toMatchObject({ suite: 'preview', jobs: 1 })
  for (const jobs of ['', '0', '5', '-1', '1.5', '02', 'NaN']) expect(() => options(['--jobs=' + jobs])).toThrow()
  for (const flag of ['--preview', '--debug', '--handover', '--supply', '--transport']) expect(() => options(['--all', flag])).toThrow()
  expect(() => options(['--handover', '--supply'])).toThrow()
  const file = 'test-save-station-transport-20261228.json'
  const tools = dirname(require.resolve('../../../tools/player-station-game/transportSmoke.cjs'))
  expect(transportSource('')).toBe(resolve(tools, '../_ui-artifacts/station-transport-20261228', file))
  vi.stubEnv('WHALE_STATION_FIXTURE_DIR', base.output)
  try { expect(transportSource()).toBe(join(base.output, file)) } finally { vi.unstubAllEnvs() }
})

for (const [suite, names, total] of [
  ['handover', handover, 4], ['supply', supply, 12], ['preview', preview, 28],
  ['debug', debug, 28], ['transport', transport, 4], ['both', [...preview, ...debug], 56],
  ['all', [...preview, ...debug, ...transport], 60],
] as const) {
  it(`${suite} 精确覆盖 ${total} 组，保留桌面专属项且同一视口只执行一次`, () => {
    const plan: Shard[] = matrix(suite)
    expect(plan.map(s => s.id)).toEqual(layouts)
    for (const shard of plan) {
      const desktop = debug.some(name => names.includes(name)) && shard.width === 1366
      const expected = desktop ? [...names, 'unexplored-debug', 'discovered-debug'] : [...names]
      expect(shard.id).toBe(shard.layout + '-' + shard.width)
      expect(shard.preview).toBe(names.some(name => preview.includes(name)))
      expect(shard.debug).toBe(names.some(name => debug.includes(name)))
      expect(shard.transport).toBe(names.includes('transport'))
      expect([...shard.expected].sort()).toEqual(expected.map(name => shard.id + '-' + name).sort())
    }
    expect(new Set(plan.flatMap(s => s.expected)).size).toBe(total)
  })
}

it.each([1, 2, 3, 4])('全局最多同时运行 %i 片，独立输出并按计划顺序汇总', async jobs => {
  let active = 0, peak = 0
  const saved = new Set<string>()
  const report = await runMatrix({ ...base, jobs }, async (shard: Shard, part: Report) => {
    peak = Math.max(peak, ++active)
    await Promise.resolve()
    pass(shard, part)
    Object.assign(part, { saveTouches: [{ name: shard.id }], url: 'test-' + shard.id, ownedPid: layouts.indexOf(shard.id) + 1 })
  }, async (part: Report) => {
    await Promise.resolve()
    saved.add(part.output)
    active--
  })
  expect(peak).toBe(jobs)
  expect(active).toBe(0)
  expect(saved.size).toBe(4)
  expect(report).toMatchObject({ ...base, jobs, success: true, coverage: { complete: true }, failures: [], ownedPid: 1, url: 'test-classic-1366' })
  expect(report.cases).toHaveLength(60)
  expect(report.screenshots).toEqual(layouts.map(id => join(base.output, id, 'film.png')))
  expect(report.saveTouches).toEqual(layouts.map(name => ({ name })))
  expect(report.shards.map((s: { report: string }) => s.report)).toEqual(layouts.map(id => join(base.output, id, 'report.json')))
})

it('总数正确仍拒绝重复、遗漏、未知用例以及分片间互换', async () => {
  const bad = await runMatrix(base, (shard: Shard, part: Report) => {
    pass(shard, part)
    if (shard.id === layouts[0]) {
      part.cases[0] = part.cases[1]
      part.cases[2] = { case: 'unknown' }
    }
  })
  expect(bad.success).toBe(false)
  expect(bad.cases).toHaveLength(60)
  expect(bad.coverage).toMatchObject({ complete: false, missing: ['classic-1366-preview-growth', 'classic-1366-station-lesson'],
    duplicates: ['classic-1366-first-task-lesson'], unexpected: ['unknown'] })
  const swapped = await runMatrix({ ...base, suite: 'transport' }, (shard: Shard, part: Report) => {
    pass(shard, part)
    part.cases[0].case = layouts[3 - layouts.indexOf(shard.id)] + '-transport'
  })
  expect(swapped.success).toBe(false)
  expect(swapped.coverage.complete).toBe(false)
})

it('分片异常和写报告失败不会中止其他片，保留错误、失败界面与截图', async () => {
  const report = await runMatrix(base, (shard: Shard, part: Report) => {
    pass(shard, part)
    if (shard.id === layouts[0]) {
      Object.assign(part, { failedCase: 'failed', body: '界面', geometry: { bottom: 10 }, panelAncestors: ['panel'] })
      throw new Error('中途失败')
    }
    if (shard.id === layouts[1]) part.consoleErrors.push({ text: 'console' })
    if (shard.id === layouts[2]) part.exceptions.push({ text: 'exception' })
    if (shard.id === layouts[3]) part.failures.push({ check: 'geometry' })
  }, (part: Report) => {
    if (part.output.endsWith(layouts[3])) throw new Error('写入失败')
  })
  expect(report).toMatchObject({ success: false, failedCase: 'failed', body: '界面', geometry: { bottom: 10 },
    panelAncestors: ['panel'], consoleErrors: [{ text: 'console' }], exceptions: [{ text: 'exception' }] })
  expect(report.error).toContain('中途失败')
  expect(report.error).toContain('写入失败')
  expect(report.failures).toContainEqual({ check: 'geometry' })
  expect(report.screenshots).toHaveLength(4)
  expect(report.shards.every((s: Report) => !s.success)).toBe(true)
})

it('Chrome 提前退出、线程报错、未交报告或交完报告后异常退出都判失败', async () => {
  const payload = { success: true, cases: [], screenshots: [], consoleErrors: [], exceptions: [], failures: [] }
  for (const scenario of ['chrome', 'spawn', 'crash', 'missing', 'invalid', 'exit', 'ok']) {
    const child = new EventEmitter(), worker = new EventEmitter()
    const report = { suite: 'all' }
    const waiting = monitor(child, worker, report)
    if (scenario === 'chrome') child.emit('exit', 0)
    if (scenario === 'spawn') child.emit('error', new Error('无法启动'))
    if (scenario === 'crash') worker.emit('error', new Error('线程异常'))
    if (scenario !== 'missing') worker.emit('message', scenario === 'invalid' ? {} : payload)
    worker.emit('exit', scenario === 'exit' ? 1 : 0)
    if (scenario === 'ok') {
      await waiting
      expect(report).toMatchObject(payload)
    } else await expect(waiting).rejects.toThrow()
  }
})

it('即使已收到报告，分片线程迟迟不退出仍按超时失败', async () => {
  vi.useFakeTimers()
  try {
    const worker = new EventEmitter()
    const waiting = monitor(new EventEmitter(), worker, { suite: 'debug' })
    worker.emit('message', { success: true, cases: [], screenshots: [], consoleErrors: [], exceptions: [], failures: [] })
    const rejected = expect(waiting).rejects.toThrow(/超时/)
    await vi.advanceTimersByTimeAsync(1_200_000)
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

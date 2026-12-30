import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { needsStationWorker, settleStationInBackground, type SettlementInput, type SettlementWorker } from '../../../apps/desktop/src/renderer/src/game/stationSettlement'
import { newSettleStats } from '../src'

const ctx = { ...buildSimContext(), stationPreview: true }
function setup() {
  const { state } = gameFixture('crew')
  const input: SettlementInput = { state, from: 0, until: 3600000, locale: 'zh' }
  const siege = state.playerStation!.siege
  siege.orders.auto = true
  const handlers: Record<string, (e: unknown) => void> = {}
  const worker: SettlementWorker = { terminate: vi.fn(), postMessage: vi.fn(), addEventListener(type, fn) {
    handlers[type] = fn as (e: unknown) => void
  } }
  return { input, siege, worker, handlers }
}

afterEach(() => { vi.useRealTimers() })

describe('重型空间站离线结算', () => {
  it('只分流已开放的长时守备、预警到点或在途战斗', async () => {
    const { input, siege } = setup()
    expect(needsStationWorker(input, ctx)).toBe(true)
    expect(needsStationWorker(input, { ...ctx, stationPreview: false })).toBe(false)
    expect(needsStationWorker({ ...input, until: 1 }, ctx)).toBe(false)
    siege.closed = true
    const create = vi.fn()
    expect(await settleStationInBackground(input, ctx, create)).toBeNull()
    expect(create).not.toHaveBeenCalled()
    siege.closed = false
    siege.war.phase = 'warning'
    siege.war.nextAt = input.state.playerStation!.security.clockMs + input.until + 1
    expect(needsStationWorker(input, ctx)).toBe(false)
    siege.war.nextAt--
    expect(needsStationWorker(input, ctx)).toBe(true)
    siege.critical = true
    expect(needsStationWorker({ ...input, until: 1 }, ctx)).toBe(true)
  })
  it('只交付一次完整结果，原件保留给失败回退', async () => {
    const { input, worker, handlers } = setup()
    const settled = settleStationInBackground(input, ctx, () => worker)
    expect(worker.postMessage).toHaveBeenCalledWith(input)
    const state = structuredClone(input.state)
    state.gameMs++
    const result = { state, stats: newSettleStats(), events: [] }
    handlers.message?.({ data: result })
    expect(await settled).toBe(result)
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    expect(state.gameMs).toBe(input.state.gameMs + 1)
  })
  it('导入长时间离线档时允许强制走后台线程', async () => {
    const { input, worker, handlers } = setup()
    input.state.playerStation!.siege.closed = true
    const settled = settleStationInBackground(input, ctx, () => worker, true)
    expect(worker.postMessage).toHaveBeenCalledWith(input)
    handlers.message?.({ data: { state: structuredClone(input.state), stats: newSettleStats(), events: [] } })
    expect(await settled).not.toBeNull()
  })
  it.each(['create', 'clone', 'error', 'invalid', 'timeout'])('异常 %s 不提交部分结算，延迟回包无效', async cause => {
    vi.useFakeTimers()
    const { input, worker, handlers } = setup(), before = structuredClone(input)
    const settled = settleStationInBackground(input, ctx, () => {
      if (cause === 'create') throw Error()
      if (cause === 'clone') worker.postMessage = () => { throw Error() }
      return worker
    })
    if (cause === 'timeout') vi.advanceTimersByTime(40_000)
    if (cause === 'invalid') handlers.message?.({ data: { state: input.state } })
    if (cause === 'error') handlers.error({ preventDefault() {} })
    handlers.message?.({ data: { state: input.state, stats: {}, events: [] } })
    expect(await settled).toBeNull()
    expect(input).toEqual(before)
    if (cause !== 'create') expect(worker.terminate).toHaveBeenCalledTimes(1)
  })
})

import { beforeAll, describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { stationGrowthJourney } from '../../../tools/player-station-game/growthJourney'
import {
  advanceComms, advanceStationMail, commsInbox, commsPopupQueue, commsTriggerMet, commsUnreadCount, markCommsRead,
} from '../src/comms'
import { advanceGame } from '../src/engine'
import { ANCIENT_STATION_GALAXY_ID } from '../src/playerStation/discovery'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createInitialState, type GameState } from '../src/state'

const ids = ['msg-station-discovery', 'msg-station-resident', 'msg-station-production', 'msg-station-independence']
const full = buildSimContext()
const preview = {
  ...full, stationPreview: true,
  commsMessages: new Map([...full.commsMessages].filter(([, msg]) => msg.trigger.kind === 'stationMail')),
}

function reload(state: GameState) {
  return loadSaveFile(serializeSaveFile(state, 0)).state
}

function delivered(state: GameState) {
  return Object.keys(state.commsDelivered ?? {}).filter(id => ids.includes(id))
}

describe('空间站通讯', () => {
  let goalsSave: string
  beforeAll(() => {
    goalsSave = serializeSaveFile(stationGrowthJourney().state, 0)
  }, 30000)

  it('v31 无站点、无通讯记录，探索最后一个实际星系后补发，时间戳为零也不重发', () => {
    const old = createInitialState({ nowWallMs: 0, seed: 20261223 })
    old.version = 31
    delete old.commsDelivered
    delete old.commsRead
    delete old.commsPopups
    const galaxies = [...full.galaxies.keys()].filter(id => id !== ANCIENT_STATION_GALAXY_ID)
    old.exploredGalaxies = [...galaxies, galaxies[1], 'unknown-galaxy']
    const state = reload(old)
    advanceComms(state, preview)
    expect(delivered(state)).toEqual([])
    state.exploredGalaxies.push(ANCIENT_STATION_GALAXY_ID)
    advanceComms(state, preview)
    expect(state.playerStation).toBeUndefined()
    expect(state.commsDelivered).toEqual({ [ids[0]]: 0 })
    expect(commsPopupQueue(state)).toEqual([])
    expect(commsUnreadCount(state, preview)).toBe(1)
    expect(markCommsRead(state, ids[0]).ok).toBe(true)
    const back = reload(state)
    back.gameMs = 1000
    advanceComms(back, preview)
    expect(back.commsDelivered).toEqual(state.commsDelivered)
    expect(commsPopupQueue(back)).toEqual([])
    expect(commsInbox(back, full)[0]).toMatchObject({ id: ids[0], read: true })
  })

  it('未明确开启预览，或旧档只记了发现、当前星图不全，两个入口均不投递', () => {
    const { state } = loadSaveFile(goalsSave)
    state.playerStation!.campaign.independent = true
    const before = structuredClone(state)
    for (const ctx of [full, { ...full, stationPreview: false }]) {
      advanceStationMail(state, ctx)
      advanceComms(state, { ...ctx, commsMessages: preview.commsMessages })
      for (const msg of preview.commsMessages.values()) expect(commsTriggerMet(state, ctx, msg.trigger)).toBe(false)
    }
    expect(state).toEqual(before)
    const missing = state.exploredGalaxies.pop()!
    advanceStationMail(state, preview)
    advanceComms(state, preview)
    expect(delivered(state)).toEqual([])
    state.exploredGalaxies.push(missing)
    advanceStationMail(state, preview)
    expect(delivered(state)).toEqual(ids)
    expect(commsPopupQueue(state)).toEqual(commsPopupQueue(before))
  })

  it('站内信不进弹窗队列，不干扰同拍普通消息，单独推进不触发普通消息', () => {
    expect([...preview.commsMessages.values()].map(msg => msg.popup)).toEqual([false, false, false, false])
    const state = createInitialState({ nowWallMs: 0, seed: 20261223 })
    state.exploredGalaxies = [...full.galaxies.keys()]
    const ctx = { ...full, stationPreview: true }
    const direct = structuredClone(state)
    advanceStationMail(direct, ctx)
    expect(Object.keys(direct.commsDelivered!)).toEqual([ids[0]])
    expect(commsPopupQueue(direct)).toEqual([])
    advanceComms(state, ctx)
    expect(delivered(state)).toEqual([ids[0]])
    expect(commsPopupQueue(state)).toHaveLength(1)
    expect(commsPopupQueue(state)).not.toContain(ids[0])
  })

  it('首人接收完成、首批精炼实际交货各发一次，撤掉产线后读档不重发', () => {
    const { state } = stationGrowthJourney(0, 'power')
    const runtime = new PlayerStationGameRuntime(state, preview)
    const shipId = Object.keys(state.fleet).find(id => state.fleet[id].defId === 'whale-king')!
    const advance = (ms: number) => advanceGame(state, ms, preview, { nowWallMs: 0 })
    const until = (ready: () => boolean) => {
      for (let step = 0; !ready() && step < 20; step++) {
        const next = runtime.nextEventMs()
        expect(Number.isFinite(next)).toBe(true)
        advance(Math.max(1, next))
      }
      expect(ready()).toBe(true)
    }
    for (const [index, facility] of ['life-support', 'service'].entries()) {
      expect(runtime.command('station', { kind: 'build', facility, cellIndex: index + 1 }).ok).toBe(true)
    }
    until(() => runtime.view().receptionReady && !runtime.g.station.projects.length)
    expect(runtime.command('population', { kind: 'start', shipId, count: 1 }).ok).toBe(true)
    until(() => runtime.g.population.people[0].status === 'receiving')
    advance(runtime.nextEventMs() - 1)
    expect(delivered(state)).toEqual(ids.slice(0, 1))
    advance(1)
    expect(delivered(state)).toEqual(ids.slice(0, 2))
    expect(runtime.command('training', { kind: 'enqueue', course: 'engineer' }).ok).toBe(true)
    until(() => runtime.trainingView().engineers === 1)
    expect(runtime.command('station', { kind: 'build', facility: 'refinery', cellIndex: 3 }).ok).toBe(true)
    until(() => !runtime.g.station.projects.length)
    expect(runtime.command('refining', { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: 'ore-veldspar' }).ok).toBe(true)
    const { cycleMs } = runtime.g.refining.runs[0]
    const firstDeliveryMs = Math.ceil(cycleMs * 10 / 11)
    advance(firstDeliveryMs - 1)
    expect(runtime.g.refining.runs[0].batchesDone).toBe(0)
    expect(delivered(state)).toEqual(ids.slice(0, 2))
    advance(1)
    expect(runtime.g.refining.runs[0].batchesDone).toBe(1)
    expect(delivered(state)).toEqual(ids.slice(0, 3))
    advance(cycleMs - firstDeliveryMs)
    expect(delivered(state)).toEqual(ids.slice(0, 3))
    expect(runtime.command('refining', { kind: 'stop', cellIndex: 3 }).ok).toBe(true)
    const back = reload(state)
    advanceComms(back, preview)
    expect(back.commsDelivered).toEqual(state.commsDelivered)
    expect(back.logs).toEqual(state.logs)
  })

  it('原仓物资与普通制造不触发交货，只有站内制造产出也能触发', () => {
    const { state } = loadSaveFile(goalsSave)
    const station = state.playerStation!
    station.campaign.achieved = station.campaign.achieved.filter(id => id !== 'industry')
    station.refining.runs = []
    station.manufacturing.runs = []
    station.history.refiningPeak = 0
    station.history.manufacturingPeak = 0
    // 还原到首批产出之前，已存在的交货纪事也必须和产线账同步撤去。
    expect(()=>reload(state)).toThrow()
    station.campaign.chronicle=station.campaign.chronicle?.filter(entry=>entry.kind!=='delivery'&&entry.kind!=='stock')
    state.warehouse.items['part-frame'] = 10
    state.importantTasks['first-produce'] = { done: true }
    advanceComms(state, preview)
    expect(delivered(state)).toEqual(ids.slice(0, 2))
    station.history.manufacturingPeak = 1
    const back = reload(state)
    advanceComms(back, preview)
    expect(delivered(back)).toEqual(ids.slice(0, 3))
  })

  it('八项成果旧档按序补信，确认自主后即时送达，重读和关闭预览都能回看原文', () => {
    const { state } = loadSaveFile(goalsSave)
    const priorPopups = [...commsPopupQueue(state)]
    expect([...preview.commsMessages.keys()]).toEqual(ids)
    advanceComms(state, preview)
    expect(delivered(state)).toEqual(ids.slice(0, 3))
    expect(commsPopupQueue(state)).toEqual(priorPopups)
    expect(markCommsRead(state, ids[1]).ok).toBe(true)
    const runtime = new PlayerStationGameRuntime(state, preview)
    expect(runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    runtime.g.campaign.independent = true
    runtime.g.campaign.handover = runtime.campaignHost.chronicle!.snapshot()
    advanceStationMail(state, preview)
    expect(delivered(state)).toEqual(ids)
    expect(commsPopupQueue(state)).toEqual(priorPopups)
    advanceComms(state, preview)
    const entries = commsInbox(state, preview).filter(entry => ids.includes(entry.id))
    expect(entries.map(entry => entry.id)).toEqual(ids)
    expect(entries.map(entry => [entry.from, entry.subject, ...entry.paragraphs])).toEqual([
      ['古代休眠站', '穹顶墓园的回讯', '收到你的扫描信号。休眠舱仍在运行。请先建好接收站，恢复供电和生命维持，再来接我们。'],
      ['居民', '第一位居民', '我听见风扇在转。睁开眼的时候，我还以为自己在船上。谢谢你来接我。下一班，我来值。'],
      ['居民', '第一批交货', '货已经送回仓库。以前是你给我们送物资，这一回，换我们给你交货。'],
      ['居民', '自主据点', '你送来的第一船矿，我们已经炼成了零件。现在，研究室有人，码头有船，轮值表也排满了。今晚你可以放心远航。这里是我们的家了。'],
    ])
    const logs = state.logs.filter(log => log.textId === 'core.comms.001')
    expect(logs.map(log => log.textParams)).toEqual(entries.map(entry => ({ p1: entry.from, p2: entry.subject })))
    expect(entries.map(entry => entry.read)).toEqual([false, true, false, false])
    const back = reload(state)
    back.gameMs += 1000
    advanceStationMail(back, preview)
    advanceComms(back, preview)
    expect(commsInbox(back, full).filter(entry => ids.includes(entry.id))).toEqual(entries)
    expect(commsPopupQueue(back)).toEqual(commsPopupQueue(state))
    expect(back.logs.filter(log => log.textId === 'core.comms.001')).toEqual(logs)
  })
})

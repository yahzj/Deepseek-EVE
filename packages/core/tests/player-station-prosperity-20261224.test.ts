import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { L10N } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { createInitialState } from '../src/state'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { stationProsperity } from '../src/playerStation/prosperity'
import { stationCampaignView } from '../src/playerStation/campaign'
import { newAssociation } from '../src/playerStation/associationModel'
import { STATION_RESEARCH_CATALOG } from '../src/playerStation/research'
import type { PlayerFacilityKind } from '../src/playerStation/types'

const ctx = buildSimContext()
function station(kinds: PlayerFacilityKind[], residents = 0) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  g.station.cells = kinds.map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  for (const person of g.population.people.slice(0, residents)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications.fill('engineer', 0, residents)
  return new PlayerStationGameRuntime(state, ctx)
}

function settlement(residents: number) {
  const rt = station(['power', 'power', 'power', 'life-support', 'life-support', 'life-support', 'life-support',
    'life-support', 'life-support', 'service', 'research', 'refinery', 'manufacturing', 'training', 'warning',
    'manufacturing', 'training', 'shipyard', 'berth'], residents)
  rt.g.development.expanded = rt.g.development.outer = true
  for (let i = 0; i < 9; i++) rt.g.development.levels[i] = 4
  return rt
}

describe('常住人口、有效建筑与站级', () => {
  it('只计正式居民，重复地块、倒换位置和同类设施都不会多算首座', () => {
    const rt = station(['power', 'power', 'life-support', 'service'], 1)
    const { population, development, station: base } = rt.g
    for (const [i, status] of (['processing', 'waiting', 'aboard', 'receiving', 'protected'] as const).entries()) {
      population.people[i + 1].status = status
    }
    development.levels[1] = 2
    base.cells.push({ ...base.cells[1] })
    development.layout = [8, 7, 6, 5, 4, 3, 2, 1, 0]
    const before = structuredClone(rt.g)
    expect(stationProsperity(rt)).toMatchObject({ residents: 1, facilities: 4, kinds: 3, upgrades: 1, buildings: 8, stationLevel: 0, total: 9 })
    expect(rt.g).toEqual(before)
    base.cells.reverse()
    base.cells.find(c => c.cellIndex === 0)!.enabled = false
    expect(stationProsperity(rt)).toMatchObject({ buildings: 7, facilities: 3, total: 8 })
    development.damaged.push(1)
    expect(stationProsperity(rt)).toMatchObject({ buildings: 0, upgrades: 0, total: 1 })
  })

  it('实际供电不足的产线不计，库存补足和暂停错峰后按待机供电计分', () => {
    const rt = station(['power', 'life-support', 'life-support', 'service', 'refinery', 'refinery', 'refinery'], 3)
    const itemId = 'ore-veldspar'
    const { batchUnits } = rt.refiningHost.recipe(itemId)!
    const targetItemId = Object.keys(rt.refiningHost.output(itemId, batchUnits))[0]
    rt.state.warehouse.items[itemId] = 10 * batchUnits
    const target = rt.host.available(targetItemId) + 1
    for (const cellIndex of [4, 5, 6]) {
      expect(rt.command('refining', { kind: 'assign', cellIndex, personIndex: cellIndex - 4, itemId,
        ...(cellIndex === 4 ? { target, targetItemId } : {}) })).toEqual({ ok: true })
    }
    expect(rt.refiningView().runs[2].blocked).toBe('power')
    expect(stationProsperity(rt)).toMatchObject({ facilities: 6, buildings: 10 })
    rt.advance(rt.refiningView().runs[0].remainingMs)
    expect(rt.refiningView().runs[0].targetReached).toBe(true)
    expect(rt.command('refining', { kind: 'pause', cellIndex: 5 })).toEqual({ ok: true })
    expect(rt.refiningView().runs[2].blocked).toBeUndefined()
    expect(stationProsperity(rt)).toMatchObject({ facilities: 7, buildings: 11 })
    expect(rt.command('station', { kind: 'toggle', cellIndex: 4 })).toEqual({ ok: true })
    expect(stationProsperity(rt)).toMatchObject({ facilities: 6, buildings: 10 })
  })

  it('升级按完工等级，改建不重复计分，取消保留原等级，完成后清除旧等级', () => {
    const rt = station(['power', 'power', 'life-support', 'service'], 1)
    const g = rt.g
    g.training.qualifications[0] = 'engineer'
    const technology = STATION_RESEARCH_CATALOG.find(p => p.id === 'station-power-2')!
    g.research.archives[technology.id] = { progressMs: technology.durationMs, completed: true }
    g.development.levels[1] = 2
    for (const id of ctx.items.keys()) rt.state.warehouse.items[id] = 500_000
    const toggle = () => expect(rt.command('station', { kind: 'toggle', cellIndex: 0 })).toEqual({ ok: true })
    const replace = () => expect(rt.command('station', { kind: 'replace', facility: 'research', cellIndex: 0 })).toEqual({ ok: true })
    expect(rt.command('development', { kind: 'power-upgrade', cellIndex: 0 })).toEqual({ ok: true })
    rt.advance(rt.nextEventMs() - 1)
    expect(stationProsperity(rt)).toMatchObject({ upgrades: 1, buildings: 8 })
    rt.advance(1)
    expect(stationProsperity(rt)).toMatchObject({ upgrades: 2, buildings: 9 })
    toggle()
    replace()
    expect(stationProsperity(rt)).toMatchObject({ upgrades: 1, buildings: 7, facilities: 3 })
    expect(rt.command('station', { kind: 'cancel', cellIndex: 0 })).toEqual({ ok: true })
    toggle()
    expect(stationProsperity(rt)).toMatchObject({ upgrades: 2, buildings: 9 })
    toggle()
    replace()
    rt.advance(rt.nextEventMs())
    expect(stationProsperity(rt)).toMatchObject({ upgrades: 1, buildings: 9, facilities: 4, kinds: 4 })
  })

  it('十九座十类，九座四级。建筑最多五十分，达到分数也不能跳过八项', () => {
    for (const residents of [110, 179, 180, 220]) {
      const rt = settlement(residents)
      expect(rt.ready()).toBe(true)
      const score = stationProsperity(rt)
      expect(score).toMatchObject({ facilities: 19, kinds: 10, upgrades: 27, residents, buildings: 50, stationLevel: 20, total: residents + 70 })
      expect(stationCampaignView(rt.g.campaign, rt.campaignHost)).toMatchObject({ prosperity: score.total, canDeclare: false })
      expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
      expect(rt.g.campaign.handover).toBeUndefined()
    }
  })
})

it('标题依次显示航线与交班分数，明细列出贡献、缺口和已交班状态', async () => {
  const path = '../../../apps/desktop/src/renderer/src/features/stations/'
  const { StationProsperity } = await import(/* @vite-ignore */ path + 'StationProsperity.tsx')
  const { StationFinale } = await import(/* @vite-ignore */ path + 'StationFinale.tsx')
  const text = (key: string, params: Record<string, number> = {}) => {
    const id = PLAYER_STATION_TEXT_IDS[key] ?? key
    return L10N[id].zh.replace(/\{(p\d+)\}/g, (_, slot) => {
      if (params[slot] === undefined) throw new Error(id + ' ' + slot)
      return String(params[slot])
    })
  }
  const runtime = settlement(109)
  const props = { runtime, text, visit: () => {}, canDeclare: false }
  const header = { runtime, text, onCommand: () => {}, onNavigate: () => {} }
  const render = () => renderToStaticMarkup(createElement(StationProsperity as ComponentType<typeof props>, props))
  const title = () => renderToStaticMarkup(createElement(StationFinale as ComponentType<typeof header>, header))
  expect(title()).toContain('data-station-prosperity-open')
  expect(title()).toContain('179/180')
  const first = render()
  expect(first).toContain(text('ui.stationProsperity.003', { p1: 109, p2: 50, p3: 50, p4: 20 }))
  expect(first).toContain(text('ui.stationProsperity.009', { p1: 180, p2: 1 }))
  runtime.g.association = { ...newAssociation(), partner: true }
  expect(title()).toContain('179/250')
  expect(render()).toContain(text('ui.stationAssociation.007'))
  delete runtime.g.association
  runtime.g.population.people[109].status = 'resident'
  expect(title()).toContain('180/250')
  expect(render()).toContain(text('ui.stationProsperity.010', { p1: 180 }))
  expect(render()).toContain(text('ui.stationProsperity.011', { p1: 250, p2: 70 }))
  const last = runtime.g.population.people.slice(110, 180)
  for (const person of last) person.status = 'resident'
  expect(title()).toContain(text('ui.stationProsperity.001', { p1: 250 }) + '</button>')
  expect(render()).toContain(text('ui.stationProsperity.012', { p1: 250 }))
  props.canDeclare = true
  expect(render()).toContain(text('ui.stationProsperity.013', { p1: 250 }))
  for (const person of last) person.status = 'dormant'
  props.canDeclare = false
  runtime.g.campaign.independent = true
  expect(title()).toContain(text('ui.stationProsperity.001', { p1: 180 }) + '</button>')
  expect(render()).toContain(text('ui.stationProsperity.014'))
})

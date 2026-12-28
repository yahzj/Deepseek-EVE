import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { CREW_QUALIFICATION_MS, stationCrewCommand } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { deploySiege, releaseSiege, siegeCommand } from '../src/playerStation/siegeHost'

function text(key: string, params: Record<string, string | number> = {}) {
  const id = PLAYER_STATION_TEXT_IDS[key] ?? key
  if (!L10N[id]) throw Error('Missing translation ' + id)
  return l10nEntryText(L10N[id], 'zh').replace(/\{(p\d+)\}/g, (_, slot) => {
    if (params[slot] === undefined) throw Error('Missing parameter ' + id + ' ' + slot)
    return String(params[slot])
  })
}
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text }))

const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { StationSiege } = await import(/* @vite-ignore */ ui + 'StationSiege.tsx')
const { StationWatch } = await import(/* @vite-ignore */ ui + 'StationWatch.tsx')
const { siegeVisit, siegeWatch } = await import(/* @vite-ignore */ ui + 'StationSiegeSummary.tsx')
const label = (n: number, ...values: (number | string)[]) => text('ui.stationSiege.' + String(n).padStart(3, '0'),
  Object.fromEntries(values.map((value, i) => ['p' + (i + 1), value])))
const fmt = (n: number) => n.toLocaleString()
const ctx = buildSimContext()

function fixture(context: typeof ctx = { ...ctx, stationSiegeSimulation: true }) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.station.built = g.active = true
  g.station.cells = (['power', 'life-support', 'service'] as const).map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  const runtime = new PlayerStationGameRuntime(state, context)
  const onCommand = vi.fn()
  function render(component: ComponentType<Record<string, unknown>>, props = {}) {
    const html = renderToStaticMarkup(createElement(component, { runtime, text, onCommand, ...props }))
    expect(html).not.toMatch(/\{p\d+\}|ui\.station(Siege|Rearm)\.|undefined|NaN/)
    expect(onCommand).not.toHaveBeenCalled()
    return html
  }
  const watch = () => render(StationWatch, { view: runtime.view(), jump: vi.fn() })
  const status = (prior?: unknown) => siegeWatch(runtime, runtime.view().power, text, siegeVisit(g), prior)
  return { runtime, g, z: g.siege, panel: () => render(StationSiege), status, watch }
}

describe('station siege defence and return summary', () => {
  it('暂停正式攻城后只展示演练和常用防务，隐藏动员条件', () => {
    const { panel, z, g } = fixture(ctx)
    const html = panel()
    for (const item of [label(36), label(52), label(2)]) expect(html).not.toContain(item)
    for (const item of [text('ui.stationFarewell.009'), label(46), label(55, 6)]) expect(html).toContain(item)
    z.orders.auto = true
    g.security.guard = { teamIds: [], shipIds: [], paused: false }
    const enabled = panel()
    expect(enabled).not.toContain(label(53))
    expect(enabled).toContain(label(106))
    expect(enabled.indexOf(label(106))).toBeGreaterThan(enabled.indexOf(text('ui.stationFarewell.011')))
  })

  it('leaves defence and costly supplies off until saved and separates chase permission', () => {
    const { runtime, g, z, panel, status } = fixture()
    const original = structuredClone(g)
    const html = panel()
    for (const item of [label(113), label(52), label(26, 20), label(55, 6), label(63), label(68, 60, 40),
      label(64, fmt(31000)), label(65, fmt(57000)), label(66, fmt(80000)), label(71, fmt(80000)),
      text('ui.stationRearm.010', { p1: fmt(560000), p2: fmt(720000) })]) expect(html).toContain(item)
    expect(html).not.toContain('checked=""')
    expect(status()).toBeUndefined()
    expect(g).toEqual(original)
    z.orders.rescue = ['away']
    expect(panel()).toContain(label(74))
    expect(panel()).toContain(label(60))
    const orders = { ...z.orders, auto: true, expensive: true, budget: 80000, rescue: [] }
    expect(siegeCommand(runtime, { kind: 'orders', orders }).ok).toBe(true)
    z.remaining -= 250
    z.drones--
    expect(panel()).toContain(label(62, fmt(79750), fmt(80000)))
    expect(panel()).toContain(label(124, 60, 39))
    expect(siegeCommand(runtime, { kind: 'orders', orders }).ok).toBe(true)
    expect(panel()).toContain(label(124, 60, 40))
    expect(panel()).toContain(label(62, fmt(80000), fmt(80000)))
  })

  it('shows the warning, the interception plan and missing defenders before ships are locked', () => {
    const { g, z, runtime, panel, status } = fixture()
    g.security.clockMs = 1234
    Object.assign(z.war, { sequence: 1, phase: 'warning', nextAt: g.security.clockMs + 30 * 60000 })
    expect(status().title).toContain(label(51))
    z.orders.auto = true
    expect(siegeCommand(runtime, { kind: 'war-strike', enabled: true }).ok).toBe(true)
    const html = panel()
    for (const value of [label(3), label(12, text('ui.playerStation.minutes', { p1: 30 })), label(46),
      label(47, 36), label(76), label(107), label(37, 0, 40)]) expect(html).toContain(value)
    expect(status().title).toContain(label(103))
    g.security.guard = { teamIds: [], shipIds: [], paused: true }
    expect(status().title).toContain(label(109))
    expect(panel()).toContain(text('ui.stationAssociation.039'))
  })

  it('offers only unused teams and locks orders during an independent auto chase', () => {
    const { g, z, runtime, panel } = fixture()
    g.population.people[0] = { status: 'resident', receiveMs: 120000 }
    const shipId = addShipToFleet(runtime.state, 'sh-falconet')
    expect(stationCrewCommand(g.crew, runtime.crewHost, { kind: 'create', shipId }).ok).toBe(true)
    const team = g.crew.teams[0]
    Object.assign(team, { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    const option = 'value="' + team.id + '"'
    expect(panel().split(option)).toHaveLength(5)
    const orders = { ...z.orders, rescue: [team.id] }
    expect(siegeCommand(runtime, { kind: 'orders', orders }).ok).toBe(true)
    expect(z.orders.auto).toBe(false)
    expect(panel()).not.toContain(option)
    expect(panel()).toContain(label(74))
    expect(deploySiege(runtime, 'rescue', orders.rescue)).toBe(true)
    expect(panel()).toContain(label(129))
    expect(panel()).not.toContain('<select')
    releaseSiege(runtime, 'rescue')
    expect(panel()).toContain('<select')
  })

  it('distinguishes lost routes, interception, waiting rounds and the eight-wave final', () => {
    const { z, panel } = fixture()
    z.orders.auto = z.critical = true
    Object.assign(z.war, { phase: 'front', sequence: 1, round: 4, tradeBlocked: true, relays: 1, deployed: 296, destroyed: 202 })
    z.war.fronts = [
      { line: 'trade', state: 'lost', wave: 0 }, { line: 'supply', state: 'cut', wave: 2 },
      { line: 'near', state: 'waiting', wave: 4 },
    ]
    const html = panel()
    for (const value of [label(5), label(15, 5, 12), label(17), label(18), label(19), label(29), label(30),
      label(31), label(32, 1, '1.90'), label(33), label(34, fmt(2040), 296, 202), label(54)]) expect(html).toContain(value)
    expect(html).not.toContain('<select')
    expect(html).not.toContain(label(46))
    z.war.phase = 'final'
    z.war.fronts = [{ line: 'near', state: 'fighting', wave: 7 }]
    expect(panel()).toContain(label(6))
    expect(panel()).toContain(text('ui.stationPirates.050', { p1: 8, p2: 8 }))
  })

  it('reports each outcome and suppresses a fictitious full campaign on early clearance', () => {
    const { z, panel } = fixture()
    z.war.resolved = true
    z.war.outcome = 'cleared'
    expect(panel()).toContain(label(8))
    expect(panel()).not.toContain(label(105))
    z.war.sequence = 1
    z.war.outcome = 'repelled'
    expect(panel()).toContain(label(9))
    expect(panel()).toContain(label(7))
    z.war.resolved = false
    z.war.outcome = 'held'
    z.war.cooldownUntil = 24 * 3600000
    expect(panel()).toContain(label(10))
    expect(panel()).toContain(label(14, label(16, 24, 0)))
    z.war.outcome = 'defeat'
    expect(panel()).toContain(label(11))
  })

  it('explains closure, manual reopening and the five-minute disabled ship service', () => {
    const { runtime, g, z, panel } = fixture()
    const shipId = runtime.state.shipId
    z.disabled[shipId] = 0
    z.closed = true
    z.incident = { at: 0, source: 1, kind: 'raid', captives: 0, damage: 1 }
    g.security.clockMs = 60001
    const html = panel()
    for (const item of [label(80), label(82), label(86), label(91), label(92, 5),
      label(96, text('ui.playerStation.minutes', { p1: 1 }))]) expect(html).toContain(item)
    expect(siegeCommand(runtime, { kind: 'recover-ship', shipId }).ok).toBe(true)
    expect(panel()).toContain(label(93))
    expect(panel()).not.toContain(label(91))
    z.war.resolved = true
    expect(panel()).toContain(label(89))
    expect(siegeCommand(runtime, { kind: 'reopen' }).ok).toBe(true)
    expect(panel()).not.toContain(label(88))
  })

  it('merges a long absence into one report and counts only changes since the previous visit', () => {
    const { runtime, g, z, panel, status, watch } = fixture()
    z.spent = { 'ammo-kinetic-l': 19 }
    z.engaged = z.wins = 1
    const prior = siegeVisit(g)
    g.security.clockMs = 64 * 3600000
    z.closed = true
    z.incidents = 1
    z.incident = { kind: 'siege', at: 300000, source: 2, captives: 4, damage: 2 }
    z.spoils.batches[2] = 'pending'
    z.rescue.batch = { source: 2, takenAt: 300000, guards: 2, chased: true, sheltered: [],
      workers: [{ id: 0, cell: 1, slot: 0, work: 'refining' }] }
    z.spent['ammo-kinetic-l'] += 915
    z.engaged += 24
    z.wins += 20
    z.destroyed = 213
    z.remaining = 0
    const snapshot = structuredClone(g)
    const report = status(prior)
    expect(report.alert).toBe(true)
    for (const entry of [label(94, 1), label(79), label(83)]) expect(report.title).toContain(entry)
    for (const entry of [label(100, 3), label(101, 2), label(102, 1), label(108), label(35, 24, 20, 213),
      runtime.host.itemName('ammo-kinetic-l') + ' × 915']) expect(report.rows.join(' ')).toContain(entry)
    expect(panel()).toContain(label(81))
    expect(watch().match(/wh-siege-watch/g)).toHaveLength(1)
    expect(status(prior)).toEqual(report)
    expect(status(siegeVisit(g)).rows).not.toContain(label(100, 3))
    expect(g).toEqual(snapshot)
  })

  it('prioritizes emergency power repairs and never counts an empty rescue trip as a return', () => {
    const { g, z, status, panel, runtime } = fixture()
    z.closed = true
    g.development.damaged.push(0)
    runtime.state.warehouse.items = {}
    z.rescue.batch = { source: 2, takenAt: 0, guards: 1, chased: true, sheltered: [],
      workers: [{ id: 0, cell: 1, slot: 0, work: 'refining' }],
      trip: { kind: 'chase', phase: 'returning', endAt: 30000, legMs: 30000, aboard: [], seats: 1 } }
    const report = status()
    expect(report.title).toContain(label(84))
    expect(report.rows).toContain(text('ui.stationDamage.024'))
    expect(report.rows).toContain(text('ui.stationRescue.024', { p1: 1 }))
    expect(report.rows.join(' ')).not.toContain(label(119))
    expect(panel()).toContain(label(83))
    expect(panel()).toContain(label(84))
  })
})

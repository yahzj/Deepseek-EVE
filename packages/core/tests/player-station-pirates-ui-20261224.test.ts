import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import type { FrontierItems, FrontierRecord, FrontierView } from '../src/playerStation/frontierModel'
import { createStationSecurity } from '../src/playerStation/securityModel'
import { PIRATE_WAVES } from '../src/playerStation/pirateDirectorFleet'
import { createInitialState } from '../src/state'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { reconcileFrontier } from '../src/playerStation/frontier'

function text(key: string, params: Record<string, string | number> = {}) {
  const id = PLAYER_STATION_TEXT_IDS[key] ?? key
  if (!L10N[id]) throw Error('Missing translation ' + id)
  const template = l10nEntryText(L10N[id], 'zh')
  return template.replace(/\{(p\d+)\}/g, (_, slot) => {
    if (params[slot] === undefined) throw Error('Missing parameter ' + id + ' ' + slot)
    return String(params[slot])
  })
}
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text }))

const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { StationPirates, pirateVisit, pirateWatch } = await import(/* @vite-ignore */ ui + 'StationPirates.tsx')
const label = (n: number) => text('ui.stationPirates.' + String(n).padStart(3, '0'))
const itemName = (id: string) => id
const sourceName = (id: string) => text('ui.playerStationGame.security.sourceName.' + id)
const materialList = (bill: FrontierItems) => Object.entries(bill).map(([id, n]) => id + ' × ' + n).join(' / ')
function view(): FrontierView {
  return {
    warning: true, unsafe: false, secured: false, delayMs: 0,
    sources: [0, 1, 2].map(index => ({
      index, cleared: false, located: index === 1, defence: index === 1 ? 2 : 0, stock: { ['item' + index]: 20 }, ready: 6,
    })),
    reports: [], totals: { won: 0, lost: 0, avoided: 0, spent: {}, loot: {} },
  }
}
function current(action: number): NonNullable<FrontierView['current']> {
  const waves = PIRATE_WAVES[action] ?? [1]
  return { action, source: 1, route: 'cargo', ships: waves[0], waves: waves.length, wave: 1, remainingMs: 9001, phase: 'outbound' }
}
function report(id: number, outcome: FrontierRecord['outcome']): FrontierRecord {
  return { id, at: id * 60_000, action: outcome === 'sighting' || outcome === 'cleared' ? -1 : 4, source: 1, route: 'mine',
    outcome, ships: 5, waves: 1, intercepted: false, controlled: false, loot: {}, spent: {} }
}
function render(component: ComponentType<Record<string, unknown>>, props: Record<string, unknown>) {
  const html = renderToStaticMarkup(createElement(component, props))
  expect(html).not.toMatch(/\{p\d+\}|ui\.stationPirates\.|undefined|NaN/)
  return html
}
function panel(frontier: FrontierView, security = {}) {
  return render(StationPirates, {
    frontier, security: { ...createStationSecurity(), ready: true, ...security }, text, materialList, sourceName, passive: true, threat: () => 3,
  })
}

describe('station pirate watch', () => {
  it('matches every action to its objective, current wave and time to intercept without issuing commands', () => {
    expect(PIRATE_WAVES).toHaveLength(16)
    for (const action of PIRATE_WAVES.keys()) {
      const state = { ...view(), current: current(action) }
      const initial = structuredClone(state)
      const html = panel(state)
      expect(html).toContain(label(action + 1))
      expect(html).toContain(label(action + 17))
      expect(html).toContain(label(46))
      expect(html).toContain(label(96))
      expect(html).toContain(text('ui.stationPirates.051', { p1: 10 }))
      if (action >= 12) expect(html).toContain(text('ui.stationPirates.050', { p1: 1, p2: state.current.waves }))
      expect(state).toEqual(initial)
    }
  })

  it('separates first warning, approach, combat and withdrawal, with no arrival estimate while offline', () => {
    const state = { ...view(), current: current(-1) }
    expect(panel(state)).toContain(label(53))
    expect(panel(state)).not.toContain(label(46))
    state.current = current(7)
    state.warning = false
    state.unsafe = true
    const html = panel(state, { guard: { paused: true }, guardSupplies: { missing: { ammo: 9 } } })
    expect(html).toContain(label(52))
    expect(html).toContain(label(57))
    expect(html).toContain(label(98))
    expect(html).not.toContain(text('ui.stationPirates.051', { p1: 10 }))
    expect(pirateWatch(state, undefined, text, itemName).source).toBeUndefined()
    state.current.phase = 'fighting'
    expect(panel(state)).toContain(label(47))
    state.current.phase = 'returning'
    expect(panel(state)).toContain(label(48))
    expect(panel(state)).not.toContain(label(46))
  })

  it('keeps finite stock, empty warehouses and permanent clearance distinct', () => {
    const state = view()
    state.sources[1].stock = {}
    state.sources[2].cleared = true
    const html = panel(state)
    expect(html).toContain('item0 × 20')
    expect(html).toContain(label(64))
    expect(html).not.toContain('item2 ×')
    state.sources.forEach(source => { source.cleared = true })
    state.secured = true
    expect(panel(state)).toContain(label(56))
    expect(panel(state)).not.toContain(label(63))
  })

  it('keeps the running totals independent of report pagination and accounts separately for objectives and salvage', () => {
    const state = view()
    const outcomes: FrontierRecord['outcome'][] = ['victory', 'defeat', 'evaded', 'cancelled', 'cleared', 'intercepted', 'escaped', 'sighting']
    state.reports = outcomes.map((outcome, i) => report(9 - i, outcome))
    state.reports[0] = { ...state.reports[0], action: 13, waves: 2, controlled: true, loot: { plate: 64 }, spent: { ammo: 121 } }
    state.reports[1] = { ...state.reports[1], intercepted: true, missing: { repair: 3 }, loot: { plate: 36 } }
    state.reports.push({ ...report(1, 'victory'), loot: { hidden: 28 } })
    state.totals = { won: 39, lost: 4, avoided: 6, loot: { plate: 100 }, spent: { ammo: 455 } }
    const html = panel(state)
    expect(html).toContain(text('ui.stationPirates.073', { p1: 39, p2: 6, p3: 4 }))
    expect(html).toContain(text('ui.stationPirates.079', { p1: 2 }))
    for (const id of [33, 34, 35, 36, 37, 38, 39, 40, 75, 76, 77, 78, 80]) expect(html).toContain(label(id))
    for (const entry of ['plate × 100', 'plate × 64', 'plate × 36', 'repair × 3', 'ammo × 121', 'ammo × 455']) expect(html).toContain(entry)
    expect(html.indexOf(label(37))).toBeLessThan(html.indexOf(label(38)))
    expect(html).toContain(text('ui.playerStationGame.security.older'))
    expect(html).not.toContain('hidden × 28')
  })

  it('shows one return summary from cumulative deltas even if older reports have fallen off the list', () => {
    const state = view()
    state.reports = [report(3, 'victory')]
    state.totals = { won: 3, lost: 0, avoided: 0, loot: { plate: 40 }, spent: { ammo: 222 } }
    const prior = pirateVisit(state)
    expect(pirateWatch(state, undefined, text, itemName).message).toContain(label(87))
    expect(pirateWatch(state, prior, text, itemName)).toBeUndefined()
    state.reports = [report(71, 'defeat')]
    state.totals.won += 43
    state.totals.lost += 1
    state.totals.avoided += 24
    state.totals.loot.plate += 53
    state.totals.spent.ammo += 937
    state.delayMs = 60_001
    const status = pirateWatch(state, prior, text, itemName)
    expect(status.alert).toBe(true)
    expect(status.source).toBe(1)
    expect(status.message).toContain(label(86))
    expect(status.message).toContain(text('ui.stationPirates.073', { p1: 43, p2: 24, p3: 1 }))
    expect(status.message).toContain('plate × 53')
    expect(status.message).toContain('ammo × 937')
    expect(status.message).toContain(text('ui.stationPirates.058', { p1: 2 }))
    expect(pirateWatch(state, prior, text, itemName)).toEqual(status)
  })

  it('merges waves by action and source, without folding in a previous attack of the same kind', () => {
    const state = view()
    state.reports = [3, 2, 1, 3, 2, 1].map((waves, i) => ({
      ...report(6 - i, i === 1 ? 'defeat' : 'victory'), action: 12, waves, spent: { ammo: 17 + i },
    }))
    const html = panel(state)
    expect(html.match(/wh-pirates-waves/g)).toHaveLength(2)
    expect(html).toContain(text('ui.stationPirates.073', { p1: 2, p2: 0, p3: 1 }))
    expect(html).toContain(text('ui.stationPirates.073', { p1: 3, p2: 0, p3: 0 }))
    for (let i = 17; i <= 22; i++) expect(html).toContain('ammo × ' + i)
  })

  it('shows the first real sighting on both screens, removes flat charges and preserves historic rewards', async () => {
    const { PlayerStationGameSecurity } = await import(/* @vite-ignore */ ui + 'PlayerStationGameSecurity.tsx')
    const { StationWatch } = await import(/* @vite-ignore */ ui + 'StationWatch.tsx')
    const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
    const ctx = buildSimContext()
    const g = state.playerStation = createPlayerStationGame()
    g.active = g.discovered = g.station.built = true
    g.station.cells = (['power', 'life-support', 'service'] as const).map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
    g.delivery = { shipId: state.shipId, target: 'source', cargo: { 'part-circuit': 1 }, durationMs: 300_000, progressMs: 0 }
    const runtime = new PlayerStationGameRuntime(state, ctx)
    reconcileFrontier(runtime, vi.fn())
    g.security.clockMs += 5000
    reconcileFrontier(runtime, vi.fn())
    expect(g.frontier.reports[0].outcome).toBe('sighting')
    const onCommand = vi.fn()
    const screen = () => render(PlayerStationGameSecurity, { runtime, text, onCommand })
    const initial = structuredClone(g)
    const html = screen()
    expect(html).toContain(label(33))
    expect(html).toContain(label(93))
    expect(html).not.toContain(text('ui.stationGuard.001', { p1: 6, p2: 5 }))
    expect(html).not.toContain(text('ui.playerStationGame.security.reward'))
    expect(html).not.toContain(text('ui.playerStationGame.security.stock', {
      p1: runtime.host.itemName('repairkit-civ'), p2: 4, p3: runtime.host.available('repairkit-civ'),
    }))
    const watch = render(StationWatch, { runtime, view: runtime.view(), jump: vi.fn() })
    expect(watch).toContain(label(33))
    expect(watch).toContain('wh-shift-alert')
    expect(g).toEqual(initial)
    g.security.reports.push({ id: 1, clockMs: 0, kind: 'escort', outcome: 'victory', route: 'local', teamIds: [],
      durationMs: 1000, ammoUsed: { 'repairkit-civ': 4 }, reward: { 'part-circuit': 20 }, experience: 20, materialRisk: false })
    const history = screen()
    expect(history).toContain(text('ui.playerStationGame.security.safePassage'))
    expect(history).toContain(runtime.host.itemName('part-circuit') + ' × 20')
    expect(history).toContain(runtime.host.itemName('repairkit-civ') + ' × 4')
    expect(onCommand).not.toHaveBeenCalled()
  })
})

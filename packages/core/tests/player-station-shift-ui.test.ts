import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createInitialState } from '../src/state'
import { buildSimContext } from '@whale/data'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'

const { text } = vi.hoisted(() => ({
  text: (id: string, params: Record<string, string | number> = {}) => [id, ...Object.values(params)].join('|'),
}))
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text }))

async function render(name: string, props: Record<string, unknown>) {
  const path = `../../../apps/desktop/src/renderer/src/features/stations/${name}.tsx`
  const module = await import(/* @vite-ignore */ path)
  return renderToStaticMarkup(createElement(module[name] as ComponentType<typeof props>, props))
}

function station() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const ctx = buildSimContext()
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = [{ kind: 'power', cellIndex: 0, enabled: true }, { kind: 'life-support', cellIndex: 1, enabled: true },
    { kind: 'service', cellIndex: 2, enabled: true }, { kind: 'refinery', cellIndex: 3, enabled: true }]
  g.population.people[0] = { status: 'resident', receiveMs: 120000 }
  g.training.qualifications[0] = 'engineer'
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const itemId = 'ore-veldspar'
  const recipe = runtime.refiningHost.recipe(itemId)!
  const panel = () => render('StationIndustryPanel', {
    refining: true, host: runtime.refiningHost, view: runtime.refiningView(), facilities: [3],
    people: [{ index: 0, available: true }], recipes: [{ id: itemId, name: itemId }], text,
    recipe: () => ({ input: { [itemId]: recipe.batchUnits }, output: { metal: 1 }, cycleMs: recipe.cycleMs }),
    itemName: (id: string) => id, onControl: vi.fn(), onAssign: vi.fn(),
  })
  const watch = () => render('StationWatch', { runtime, view: runtime.view(), jump: vi.fn() })
  const jobs = () => render('PlayerStationResidentJobs', { text, onCommand: vi.fn(), size: g.population.people.length,
    jobs: runtime.populationView().jobs })
  const order = { kind: 'assign', itemId, cellIndex: 3, personIndex: 0 }
  return { g, runtime, panel, watch, jobs, order, stock: state.warehouse.items, itemId, ...recipe }
}

describe('industrial shift presentation', () => {
  it('keeps shortage and staffing visible outside details, shows a waiting order and leaves the game untouched', async () => {
    const w = station()
    w.stock[w.itemId] = w.batchUnits - 52
    w.runtime.command('refining', w.order)
    w.runtime.advance(29 * 60_000)
    const held = structuredClone(w.g)
    const visible = (await w.panel()).split('<details')[0]
    expect(visible).toContain('ui.stationShift.007')
    expect(visible).toContain(`ui.stationShift.009|${w.itemId}|52|${w.batchUnits}|${w.batchUnits - 52}|0`)
    expect(visible).toContain('ui.stationShift.010|29')
    const alert = await w.watch()
    expect(alert).toContain('ui.stationShift.025')
    expect(alert).toContain('ui.stationShift.027')
    expect(alert).toContain('|52')
    expect(await w.jobs()).toContain('ui.stationShift.021|1|0')
    expect(w.g).toEqual(held)
    w.runtime.command('refining', { kind: 'shift', mode: 'return', cellIndex: 3 })
    const pending = await w.panel()
    expect(pending).toContain('ui.stationShift.008')
    expect(pending).toContain('ui.stationShift.028')
    expect(await w.jobs()).toContain('ui.stationShift.020|0|1|0')
    expect(await w.watch()).toContain('ui.stationShift.021|0|1')
  })

  it('shows the next decision at release or exhaustion, without treating every batch as a decision', async () => {
    const w = station()
    w.stock[w.itemId] = w.batchUnits * 609
    w.runtime.command('refining', { ...w.order, batches: 609 })
    expect(await w.panel()).toContain('ui.stationShift.015|609')
    expect(await w.watch()).toContain('ui.stationShift.015|609')
    w.stock[w.itemId] = w.batchUnits * 3
    expect(await w.watch()).toContain('ui.stationShift.016|3')
    w.runtime.advance(w.runtime.refiningView().runs[0].remainingMs)
    expect(await w.watch()).toContain('ui.stationShift.024|1|0|0')
    w.runtime.command('refining', { kind: 'pause', cellIndex: 3 })
    expect(await w.watch()).not.toContain('ui.stationShift.026')
  })
})

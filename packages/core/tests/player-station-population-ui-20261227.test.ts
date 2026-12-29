import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { addShipToFleet } from '../src/fleetBook'
import { createInitialState } from '../src/state'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'

const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const draft = vi.hoisted(() => ({ mode: 'once' }))
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useState: (value: unknown) => react.useState(value === 'once' ? draft.mode : value) }
})
const { stationText } = await import(/* @vite-ignore */ ui + 'PlayerStationGameSupport.ts')
const panel = await import(/* @vite-ignore */ ui + 'PlayerStationPopulationPanel.tsx')

describe('人口页中文读数', () => {
  it('同一份待建电站账，切换模式即更新可复苏数量和缺料，不改仓库', () => {
    const state = createInitialState({ nowWallMs: 0, seed: 20261227 }), ctx = buildSimContext()
    const shipId = addShipToFleet(state, 'whale-king')
    const g = state.playerStation = createPlayerStationGame()
    g.discovered = g.active = g.station.built = true
    g.station.cells = (['power','service','life-support'] as const).map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
    for (const p of g.population.people.slice(0, 4)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    g.plan = { queue: [{ facility: 'power', cellIndex: 3 }], priority: [], paused: true }
    state.warehouse.items = { 'repairkit-civ': 4, 'part-coolant': 20, 'part-circuit': 10 }
    const rt = new Runtime(state, ctx), before = structuredClone(state.warehouse)
    const props = { view: rt.populationView(), ships: [{ id: shipId, name: 'A', ...rt.populationHost.ship(shipId) }],
      text: stationText, onCommand: () => {} }
    const render = (mode: string) => {
      draft.mode = mode
      try { return renderToStaticMarkup(createElement(panel.PlayerStationPopulationPanel as ComponentType<typeof props>, props)) }
      finally { draft.mode = 'once' }
    }
    expect(render('once')).toContain('可供 1 人复苏')
    const fixed = render('fixed')
    expect(fixed).toContain('可供 0 人复苏')
    expect(fixed).toContain('data-revival-materials=""')
    expect(fixed).toContain('<th scope="row">民用修理组件</th><td>4</td><td>缺少 0</td>')
    expect(fixed).toContain('<th scope="row">冷却导管</th><td>20</td><td class="is-missing">缺少 20</td>')
    expect(fixed).toContain('<th scope="row">电路基板</th><td>10</td><td class="is-missing">缺少 10</td>')
    expect(render('prosperity')).toContain('可供 0 人复苏')
    expect(state.warehouse).toEqual(before)
  })

  it('正式宿主的接收方式、三项材料、岗位和工厂供电随当前状态更新，不改游戏', () => {
    const state = createInitialState({ nowWallMs: 0, seed: 20261227 }), ctx = buildSimContext()
    state.exploredGalaxies = [...ctx.galaxies.keys()]
    const shipId = addShipToFleet(state, 'whale-king')
    const g = state.playerStation = createPlayerStationGame()
    g.discovered = g.active = g.station.built = true
    g.station.cells = (['power','service','life-support','manufacturing','warning'] as const)
      .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
    g.population.people[0] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    g.training.qualifications[0] = 'engineer'
    const rt = new Runtime(state, ctx)
    const render = () => {
      const before = structuredClone(g)
      const props = { view: rt.populationView(), ships: [{ id: shipId, name: 'A', ...rt.populationHost.ship(shipId) }],
        text: stationText, onCommand: () => {} }
      const html = renderToStaticMarkup(createElement(panel.PlayerStationPopulationPanel as ComponentType<typeof props>, props))
      expect(g).toEqual(before)
      expect(html).not.toMatch(/ui\.stationPopulationPlan|\{p\d+\}/)
      return html
    }
    const initial = render()
    for (const text of ['接收一次', '固定常住目标', '补至 250 繁荣', '达标需常住 240 单位', '供电可并行',
      '在岗 0 · 舰员 0 · 工程待命 1 · 可轮换 0 · 未使用 0']) expect(initial).toContain(text)
    for (const row of rt.populationView().revivalBill) expect(initial).toContain('留存' + row.itemName)
    expect(rt.command('population', { kind: 'start', shipId, count: 239, goal: 'prosperity', reserve: { 'part-circuit': 70 } }).ok).toBe(true)
    g.station.cells[4].enabled = false
    rt.advance(1)
    const active = render()
    expect(active).toContain('达标需常住 242 单位')
    expect(active).toContain('留存 70')
    expect(active).toContain(stationText('ui.playerStation.stopTransfer'))
    expect(active).not.toContain('接收一次')
  })
})

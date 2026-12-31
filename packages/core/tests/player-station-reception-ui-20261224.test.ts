import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import * as estimates from '../src/playerStation/arrivalEstimate'
import { createStationPopulation, POPULATION_RECEIVE_MS, stationPopulationView } from '../src/playerStation/population'
import type { PopulationAction } from '../src/playerStation/populationTypes'
import { STATION_SOURCE_SIZE } from '../src/playerStation/stationLimits'

const stationUi = '../../../apps/desktop/src/renderer/src/features/stations/'
const stationReturn = await import(/* @vite-ignore */ stationUi + 'StationReturn.tsx')

const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/PlayerStationPopulationPanel.tsx', import.meta.url)
const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: 'PlayerStationPopulationPanel.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText
type Props = Record<string, unknown>
type Control = { value: string | number; disabled?: boolean; onClick(): void; onChange(e: { target: { value: string } }): void }

function panel() {
  const state = createStationPopulation(STATION_SOURCE_SIZE)
  for (let i = 0; i < 6; i++) state.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  state.people[6].status = 'protected'
  const view = stationPopulationView(state, {
    sourceKnown: () => true, dispatchUnlocked: () => true, reception: () => ({ ready: true, capacity: 180 }), lanes: () => 4,
    ship: () => undefined, claimShip: () => false, releaseShip: () => {}, available: () => 10000, take: () => false, give: () => {},
  })
  const hooks: unknown[] = [], actions: PopulationAction[] = []
  const controls = new Map<string, Control>(), messages = new Map<string, Props>()
  let cursor = 0
  function useState(initial: unknown) {
    const i = cursor++
    return [hooks[i] ?? initial, (v: unknown) => { hooks[i] = v }]
  }
  const text = (id: string, params: Props = {}) => { messages.set(id, params); return id }
  const jsx = (type: string, props: Props) => {
    if (type === 'input') controls.set(String(props['aria-label'] ?? 'beds'), props as Control)
    if (type === 'button') controls.set(String([props.children].flat().at(-1)), props as Control)
  }
  const ui: Record<string, (props: Props) => void> = {}
  runInNewContext(code, { exports: ui, require: (id: string) => {
    if (id === 'react') return { useState }
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (id === 'lucide-react' || id === './PlayerStationResidentJobs') return {}
    if (id === './PlayerStationDetails') return { STATION_NUMBER: { format: String } }
    if (id === './StationChoiceModal') return { StationChoiceModal: () => null }
    if (id === './StationReturn') return stationReturn
    if (id.endsWith('/arrivalEstimate')) return estimates
    throw Error(id)
  } })
  function render() {
    cursor = 0
    controls.clear(); messages.clear()
    ui.PlayerStationPopulationPanel({ view, text, onCommand: (a: PopulationAction) => actions.push(a),
      ships: [{ id: 'carrier', name: 'A', available: true, freeM3: 800, location: 'home' }] })
  }
  const control = (id: string) => controls.get(id)!
  const input = (id: string, value: string) => { control(id).onChange({ target: { value } }); render() }
  render()
  return { control, input, render, messages, actions }
}

describe('接收页面的目标人口', () => {
  const target = 'ui.playerStation.transferCount', quantity = 'ui.stationReception.001', start = 'ui.playerStation.startTransfer'
  it('将现有居民计入目标，保护队列占接收名额但不重复收料，按实际运力逐趟估时', () => {
    const f = panel()
    expect(f.control(target).value).toBe(7)
    f.input(target, '180')
    expect(f.control(quantity).value).toBe(174)
    expect(f.messages.get('ui.stationReception.002')).toEqual({ p1: 4 })
    expect(f.messages.get('ui.playerStationGame.residents.batch')).toEqual({ p1: 173 })
    expect(f.messages.get('ui.stationWorks.015')).toEqual({ p1: 22, p2: '660' })
    expect(f.control(start).disabled).toBe(false)
    f.control(start).onClick()
    expect(f.actions).toEqual([{ kind: 'start', shipId: 'carrier', count: 174, keepFree: 0, byGap: false }])
  })
  it('目标须新增至少一个单位且不超古站储量，手填数量和填满空床均回算目标', () => {
    const f = panel()
    for (const input of ['', '6', '3', '301', '6.5']) {
      f.input(target, input)
      expect(f.control(start).disabled).toBe(true)
      expect(f.messages.get('ui.stationReception.003')).toEqual({ p1: 7, p2: 300 })
      expect(f.messages.has('ui.stationWorks.015')).toBe(false)
    }
    f.input(quantity, '5')
    expect(f.control(target).value).toBe(11)
    f.input('beds', '2')
    f.control('ui.playerStationGame.residents.space').onClick(); f.render()
    expect(f.control(target).value).toBe(178)
    f.input(target, '180')
    expect(f.messages.get('ui.stationWorks.016')).toEqual({ p1: 2 })
    f.control(start).onClick()
    expect(f.actions).toEqual([{ kind: 'start', shipId: 'carrier', count: 174, keepFree: 2, byGap: false }])
  })
})

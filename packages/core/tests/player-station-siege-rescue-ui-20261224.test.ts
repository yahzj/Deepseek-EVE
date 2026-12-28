import * as stationCrewNames from '../../../apps/desktop/src/renderer/src/features/stations/stationCrewNames'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import type { rescueView } from '../src/playerStation/siegeRescue'

const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/StationRescue.tsx', import.meta.url)
const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: 'StationRescue.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText
type Props = Record<string, unknown>
type Control = { disabled?: boolean; onClick(): void; onChange(): void }

function panel() {
  const teams = [{ id: 'crew-1', name: 'A', available: true }]
  const view: Partial<ReturnType<typeof rescueView>> = {
    teams, missing: [4], pending: 1, escapeMs: 20 * 60_000, source: 'ano-harbor-escort', guards: 1, unitM3: 100,
    free: true, available: 4, need: 4, durationMs: 60 * 60_000, takenAt: 302,
  }
  const runtime = { g: { siege: { rescue: { batch: {} } }, crew: { teams } } }
  const confirm = vi.fn(() => false), onCommand = vi.fn()
  const messages = new Map<string, Props>(), elements = new Map<string, Control>()
  const text = (id: string, params: Props = {}) => { messages.set(id, params); return id }
  const jsx = (type: string, props: Props) => {
    if (type === 'button') elements.set(String(props.children), props as Control)
    if (type === 'input') elements.set('team', props as Control)
  }
  let choices: string[] = []
  const exports: Record<string, (props: Props) => void> = {}
  runInNewContext(code, { exports, window: { confirm }, require: (id: string) => {
    if (id === 'react') return { useState: () => [choices, (ids: string[]) => { choices = ids }] }
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (id === './PlayerStationDetails') return { STATION_NUMBER: { format: String } }
    if (id === './stationCrewNames') return stationCrewNames
    if (id === './PlayerStationGameSupport') return { stationGameLabel: (_: unknown, key: string) => key }
    if (id.endsWith('/combat/command/rules')) return { COMBAT_MAX_SHIPS: 12 }
    if (id.endsWith('/siegeRescue')) return { rescueView: (_: unknown, ids: string[]) => ({
      ...view, seats: ids.length, legMs: ids.length * 5 * 60_000,
    }) }
    throw Error(id)
  } })
  const render = () => {
    messages.clear()
    elements.clear()
    exports.StationRescue({ runtime, text, onCommand })
  }
  render()
  return { view, confirm, onCommand, messages, elements, render }
}

describe('安全页居民营救', () => {
  it('按居民编号显示待救人员，确认总价后才发出委托，材料不足或已在途不可再次提交', () => {
    const { view, confirm, messages, elements, render, onCommand } = panel()
    expect(messages.get('ui.stationRescue.003')).toEqual({ p1: '5' })
    expect(messages.get('ui.stationRescue.017')).toEqual({ p1: 4, p2: 4 })
    const guild = 'ui.stationRescue.018'
    elements.get(guild)!.onClick()
    expect(confirm).toHaveBeenCalledWith('ui.stationRescue.019')
    expect(onCommand).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    elements.get(guild)!.onClick()
    expect(onCommand).toHaveBeenCalledWith('siege', { kind: 'rescue-guild', count: 1, takenAt: 302 })
    view.available = 3
    render()
    expect(elements.get(guild)?.disabled).toBe(true)
    Object.assign(view, { free: false, pending: 0, phase: 'guild', remainingMs: 30001 })
    render()
    expect(messages.get('ui.stationRescue.020')).toEqual({ p1: '0.6' })
    expect(elements.size).toBe(0)
  })

  it('选队后显示舱位与实际航时，撤离期、关押区和安全接应点显示对应操作', () => {
    const { view, messages, elements, render, onCommand } = panel()
    expect(elements.get('ui.stationRescue.009')?.disabled).toBe(true)
    elements.get('team')!.onChange()
    render()
    expect(messages.get('ui.stationRescue.013')).toEqual({ p1: 1, p2: '5' })
    elements.get('ui.stationRescue.009')!.onClick()
    expect(onCommand).toHaveBeenCalledWith('siege', { kind: 'rescue-dispatch', teamIds: ['crew-1'] })
    view.chased = true
    render()
    expect(elements.has('ui.stationRescue.009')).toBe(false)
    view.escapeMs = 0
    render()
    expect(elements.get('ui.stationRescue.010')?.disabled).toBe(false)
    view.guards = 0
    render()
    expect(elements.get('ui.stationRescue.011')?.disabled).toBe(false)
    view.teams!.pop()
    render()
    expect(elements.get('ui.stationRescue.011')?.disabled).toBe(true)
  })
})

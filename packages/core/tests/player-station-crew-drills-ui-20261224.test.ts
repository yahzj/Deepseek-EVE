import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/index'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { fitModule } from '../src/equipment'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewCommand, stationCrewView, type StationCrewHost } from '../src/playerStation/crew'
import * as drills from '../src/playerStation/crewDrill'

const ctx = buildSimContext()
const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/PlayerStationGameCrewDrills.tsx', import.meta.url)
const code = ts.transpileModule(readFileSync(file, 'utf8'), {
  fileName: 'PlayerStationGameCrewDrills.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText
type Props = Record<string, unknown>
type Control = { label: string; disabled?: boolean; onClick(): void; onChange(event: { target: { value: string } }): void }
function text(key: string, args: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key] ?? key]
  if (!entry) throw Error(key)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, token) => {
    if (!(token in args)) throw Error(key + ' ' + token)
    return String(args[token])
  })
}
const label = (n: number, args?: Record<string, string | number>) => text('ui.stationDrills.' + String(n).padStart(3, '0'), args)

function page() {
  const state = createInitialState({ seed: 35, nowWallMs: 0 })
  const shipId = state.shipId = addShipToFleet(state, 'sh-hammerhead')
  const g = state.playerStation = createPlayerStationGame()
  const host: StationCrewHost = {
    residents: () => [1, 2, 3], personAvailable: () => true, ready: () => true, trainingReady: () => true,
    ship: () => ({ tier: 1, home: true, available: true, trainingTags: ['fire-control'] }),
    claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
  }
  expect(stationCrewCommand(g.crew, host, { kind: 'create', name: 'A', shipId, tier: 3 }).ok).toBe(true)
  const team = g.crew.teams[0]
  const controls: Control[] = []
  const hooks: unknown[] = []
  let index = 0
  function useState(initial: unknown) {
    const slot = index++
    if (!(slot in hooks)) hooks[slot] = initial
    return [hooks[slot], (value: unknown) => { hooks[slot] = value }]
  }
  function jsx(type: unknown, props: Props): string {
    if (typeof type === 'function') return type(props)
    const label = [props.children].flat(Infinity).filter(v => typeof v === 'string' || typeof v === 'number').join('')
    if (type === 'select' || type === 'button') controls.push({ ...props, label } as Control)
    return label
  }
  const ui: Record<string, (props: Props) => string> = {}
  runInNewContext(code, { exports: ui, require(name: string) {
    if (name === 'react') return { useState }
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (name.endsWith('/crewDrill')) return drills
    if (name.endsWith('.css')) return {}
    if (name === './PlayerStationGameCrewTraining') return {
      categoryName: (t: typeof text, id: string) => t('ui.playerStationGame.crew.category.' + id),
    }
    throw Error(name)
  } })
  const render = () => {
    controls.length = index = 0
    const view = stationCrewView(g.crew, host)
    return ui.CrewDrills({ runtime: { state, ctx }, team: view.teams[0], view, text })
  }
  const button = (name: string) => {
    const control = controls.find(c => c.label === name)
    if (!control) throw Error(name)
    return control
  }
  const click = (name: string) => {
    const control = button(name)
    expect(control.disabled).not.toBe(true)
    control.onClick()
    return render()
  }
  const select = (value: string) => {
    controls.find(c => c.onChange)!.onChange({ target: { value } })
    return render()
  }
  return { render, click, button, select, team, state, shipId }
}

describe('crew drill controls', () => {
  it('offers every encounter with localized equipment, observations and lesson, clearing stale results on changes', () => {
    const f = page()
    const before = structuredClone(f.state)
    expect(f.render()).toContain(label(50, { p1: 14 }))
    for (const drill of drills.CREW_DRILLS) {
      expect(f.select(drill.category)).not.toContain(label(56))
      const prompt = f.click(text(drill.title))
      expect(prompt).toContain(text(drill.scene))
      expect(prompt).toContain(text(drill.equipment))
      expect(prompt).not.toContain(label(56))
      const result = f.click(label(55))
      expect(result).toContain(label(65, { p1: label(64) }))
      expect(result).toContain(label(56))
      expect(result).toContain(text(drill.lesson))
      if (drill.id === 'intercept') {
        expect(result).toContain(label(59))
        expect(result).toContain(label(68, { p1: 1 }))
        expect(result).toContain(label(92))
      }
    }
    expect(f.state).toStrictEqual(before)
  })

  it('explains absent equipment and leaves the borrowed ship accessible to unbound teams', () => {
    const f = page()
    f.render()
    expect(f.click(label(54))).toContain(label(96))
    expect(f.click(label(55))).toContain(label(56))
    expect(f.click(label(4))).not.toContain(label(56))
    delete f.team.shipId
    expect(f.render()).toContain(label(94))
    expect(f.button(label(54)).disabled).toBe(true)
    expect(f.click(label(55))).toContain(label(72))
  })

  it('compares the actual fitted team against a temporary removal, reporting competing actions', () => {
    const f = page()
    for (const module of ['mod-hullrep-1', 'mod-lair-armor-c']) {
      f.state.moduleBay[module] = 1
      expect(fitModule(f.state, module, ctx, { shipId: f.shipId }).ok).toBe(true)
    }
    f.team.skills = ['bulkhead-watch', 'surplus-routing']
    f.render()
    f.select('logistics')
    const result = f.click(label(54))
    expect(result).toContain(label(65, { p1: label(63) }))
    expect(result).toContain(label(58, { p1: text('ui.playerStationGame.crew.surplus-routing.name') }))
    expect(result).toContain(text('crew.bulkhead-watch.name'))
    expect(result).toContain(label(86, { p1: 0 }))
    expect(f.click(label(55))).toContain(label(85, { p1: 7 }))
  })
})

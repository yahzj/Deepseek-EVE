import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import * as strings from '../../data/src/l10n/stationRefit'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import * as research from '../src/playerStation/research'
import * as scienceCatalog from '../src/playerStation/scienceCatalog'
import * as dock from '../src/playerStation/dock'
import * as dockModel from '../src/playerStation/dockModel'
import * as dockRefit from '../src/playerStation/dockRefit'
import * as instances from '../src/instances'
import * as shipDamage from '../src/shipDamage'

const t = strings.STATION_REFIT_TEXT_IDS
const ctx = buildSimContext()
const modules: Record<string, unknown> = { dock, dockModel, dockRefit, instances, shipDamage, research, scienceCatalog,
  stationRefit: strings, 'lucide-react': {}, PlayerStationDetails: { STATION_NUMBER: new Intl.NumberFormat('en') } }
const sources = ['StationDock.tsx', 'StationResearchGuide.ts'].map(fileName => {
  const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/' + fileName, import.meta.url)
  return ts.transpileModule(readFileSync(file, 'utf8'), { fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
})
type Props = Record<string, unknown>
type Control = { type: string; label: string; disabled?: boolean; onClick(): void; onChange(e: { target: { value: string } }): void }
function text(key: string, params: Props = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key] ?? key]
  if (!entry) throw Error('Missing translation ' + key)
  for (const [, token] of l10nEntryText(entry, 'zh').matchAll(/\{(p\d+)\}/g)) {
    if (params[token] === undefined) throw Error('Missing parameter ' + key + ' ' + token)
  }
  return [key, ...Object.values(params)].join('|')
}

function fixture() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const uid = addShipToFleet(state, 'sh-falconet')
  const twin = addShipToFleet(state, 'sh-falconet')
  for (const id of [uid, twin]) state.fleet[id].damagePlugs = ['shield', 'shield']
  state.fleet[uid].plugs = ['plug-pirate-damage-management']
  state.warehouse.items[dockModel.REFIT_KIT] = 5
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.station.built = g.discovered = true
  for (const p of research.ALL_STATION_RESEARCH) {
    if (['station-berth', 'station-manufacturing', 'station-warning', 'station-equipment', 'station-refit'].includes(p.id))
      g.research.archives[p.id] = { completed: true, progressMs: p.durationMs }
  }
  g.station.cells = (['power', 'life-support', 'service', 'berth'] as const).map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.population.people[0] = { status: 'resident', receiveMs: 120000 }
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const actions: Props[] = []
  const onCommand = (domain: string, action: Props) => {
    expect(domain).toBe('dock')
    actions.push(action)
    expect(runtime.command(domain, action).ok).toBe(true)
  }
  const hooks = new Map<string, unknown>()
  const controls: Control[] = []
  let scope = '', cursor = 0
  function useState(initial: unknown) {
    const id = scope + ':' + cursor++
    if (!hooks.has(id)) hooks.set(id, initial)
    return [hooks.get(id), (next: unknown) => hooks.set(id, next)]
  }
  function jsx(type: unknown, props: Props, key?: string): string {
    if (typeof type === 'function') {
      const previous = scope, index = cursor
      scope = type.name + (key ?? '')
      cursor = 0
      const value = type(props)
      scope = previous
      cursor = index
      return value
    }
    const label = [props.children].flat(Infinity).filter(v => typeof v === 'number' || typeof v === 'string').join('')
    if (type === 'button' || type === 'select' || type === 'input') controls.push({ ...props, type, label } as Control)
    return label
  }
  const ui: { StationDock?: unknown; scienceText?: (t: typeof text, project: string, field?: string) => string
    researchDestination?: (id: string) => string } = {}
  for (const source of sources) runInNewContext(source, { exports: ui, require: (name: string) => {
    if (name === 'react') return { useState }
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (name.endsWith('/StationChoiceModal')) return { StationChoiceModal: ({ options, onSelect }: { options: Array<{ id: string }>; onSelect(id: string): void }) =>
      options.map(option => jsx('button', { children: 'choice:' + option.id, onClick: () => onSelect(option.id) })) }
    const key = name.split('/').at(-1)!
    if (Object.hasOwn(modules, key)) return modules[key]
    throw Error(name)
  } })
  const render = () => {
    controls.length = 0
    return jsx(ui.StationDock, { runtime, text, onCommand })
  }
  const control = (type: string, label = '') => {
    const item = controls.find(c => c.type === type && c.label.includes(label))
    if (!item) throw Error(type + ' ' + label)
    return item
  }
  const selectShip = (value: string) => {
    control('button', t.ship).onClick()
    render()
    control('button', 'choice:' + value).onClick()
  }
  const choose = (value: string) => control('select', t.choose).onChange({ target: { value } })
  const click = (label: string) => {
    const button = control('button', label)
    expect(button.disabled).toBeFalsy()
    button.onClick()
  }
  return { ui, state, runtime, uid, twin, g, actions, render, control, click, choose, selectShip }
}

describe('station-refit controls', () => {
  it('routes the new research to production and hides controls until unlocked', () => {
    for (const id of Object.values(t)) expect(L10N[id]?.zh).toBeTruthy()
    const { ui, g, render } = fixture()
    expect(ui.scienceText!(text, 'station-refit')).toBe(t.name)
    expect(ui.scienceText!(text, 'station-refit', 'result')).toBe(t.result)
    expect(ui.researchDestination!('station-refit')).toBe('production')
    delete g.research.archives['station-refit']
    const locked = render()
    expect(locked).toContain(t.locked)
    expect(locked).not.toContain(t.choose)
  })

  it('requires selection, shows the real tradeoff and sends the reviewed UID, ordinal and snapshot once', () => {
    const { state, uid, actions, render, choose, click, runtime, selectShip } = fixture()
    expect(render()).toContain(t.none)
    selectShip(uid)
    const initial = render()
    for (const i of [1, 2]) expect(initial).toContain(text(t.entry, { p1: i, p2: 'ui.shipDamage.001' }))
    expect(initial).not.toContain(t.confirm)
    choose('1')
    const reviewed = render()
    expect(reviewed).toContain(t.warning)
    expect(reviewed).toContain(t.kinetic)
    expect(reviewed).toContain(t.plasma)
    expect(reviewed).toContain(t.factor + '|98.01%|99%')
    expect(reviewed).toContain(t.cost + '|3|ui.playerStationGame.dock.estimate')
    expect(actions).toHaveLength(0)
    click(t.confirm + '|2')
    expect(actions).toEqual([{ kind: 'refit', shipId: uid, confirm: true, cellIndex: 3,
      damageKind: 'shield', damageSnapshot: ['shield', 'shield'], damageIndex: 1 }])
    expect(render()).toContain(t.reserved + '|3')
    expect(state.warehouse.items[dockModel.REFIT_KIT]).toBe(2)
    runtime.advance(dockModel.REFIT_MS)
    const done = render()
    expect(done).toContain('ui.playerStationGame.dock.last|' + t.refit)
    expect(done).not.toContain(t.confirm)
    expect(state.fleet[uid].damagePlugs).toEqual(['shield'])
  })

  it('resets stale selections, enforces reserves and only exposes cancellation for a conflict', () => {
    const { state, uid, twin, render, choose, control, click, runtime, selectShip } = fixture()
    render()
    selectShip(uid)
    render()
    choose('0')
    render()
    selectShip(twin)
    expect(render()).not.toContain(t.confirm)
    choose('0')
    expect(render()).not.toContain(t.warning)
    control('input').onChange({ target: { value: '3' } })
    render()
    expect(control('button', t.confirm).disabled).toBe(true)
    click(t.save)
    render()
    choose('0')
    expect(render()).toContain(t.short + '|1')
    expect(control('button', t.confirm).disabled).toBe(true)
    state.warehouse.items[dockModel.REFIT_KIT]++
    render()
    click(t.confirm)
    state.fleet[twin].damagePlugs = ['armor', 'shield']
    runtime.advance(1)
    expect(render()).toContain(t.conflict)
    expect(control('button', 'ui.playerStation.resume').disabled).toBe(true)
    click(t.cancel)
    expect(state.warehouse.items[dockModel.REFIT_KIT]).toBe(6)
    expect(state.fleet[twin].damagePlugs).toEqual(['armor', 'shield'])
  })
})

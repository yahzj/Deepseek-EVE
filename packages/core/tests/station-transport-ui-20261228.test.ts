import { createElement, type ComponentType, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSimContext, L10N, l10nEntryText } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { notePreparationSquad } from '../src/preparationSquads'
import { noteStandingEarned, DSI_FACTION_ID } from '../src/standing'
import { COMMAND_STANDING_REQUIRED } from '../src/combat/command/rules'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { PLAYER_STATION_BODY_BILL } from '../src/playerStation/rules'
import { projectMaterials } from '../../../apps/desktop/src/renderer/src/features/stations/stationMaterials'

type Control = {
  disabled?: boolean; onClick?: () => void; onChange?: (event: { target: { checked: boolean } }) => void
}
const ui = vi.hoisted(() => ({
  section: 'logistics', controls: new Map<string, Control>(), selection: undefined as string[] | undefined,
  open: vi.fn(),
}))

vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useLayoutEffect: react.useEffect, useState: (initial: unknown) =>
    ui.selection && Array.isArray(initial) ? [ui.selection, (ids: string[]) => { ui.selection = ids }] : react.useState(initial) }
})
function capture(element: ReactElement) {
  if (element.type === 'button' || element.type === 'input') {
    const props = element.props
    for (const attr of Object.keys(props)) {
      if (attr.startsWith('data-station-')) ui.controls.set(attr.slice('data-station-'.length) + ':' + props[attr], props)
    }
    if (props.className === 'wh-transport-link') ui.controls.set('open', props)
  }
  return element
}
vi.mock('react/jsx-dev-runtime', async importOriginal => {
  const react = await importOriginal<typeof import('react/jsx-dev-runtime')>()
  return { ...react, jsxDEV: (...args: Parameters<typeof react.jsxDEV>) => capture(react.jsxDEV(...args)) }
})
vi.mock('react/jsx-runtime', async importOriginal => {
  const react = await importOriginal<typeof import('react/jsx-runtime')>()
  return { ...react, jsx: (...args: Parameters<typeof react.jsx>) => capture(react.jsx(...args)),
    jsxs: (...args: Parameters<typeof react.jsxs>) => capture(react.jsxs(...args)) }
})
vi.mock('../../../apps/desktop/src/renderer/src/features/stations/StationSections', async importOriginal => ({
  ...await importOriginal<object>(),
  useStationSections: () => ({ tab: 'construction', section: ui.section, choices: {}, panel: { current: null }, open: ui.open }),
}))
vi.mock('../../../apps/desktop/src/renderer/src/features/exchange/availability', () => ({ useExchangeAvailable: () => false }))
vi.mock('../../../apps/desktop/src/renderer/src/features/exchange/factory', () => ({
  createExchangeClient: () => ({ client: { getSnapshot: () => ({
    account: { holdings: [], positions: [] }, bonds: { principal: 0 }, funds: { principal: 0 },
  }) } }),
}))

const renderer = '../../../apps/desktop/src/renderer/src/'
const station = renderer + 'features/stations/'
const { PlayerStationGamePage } = await import(/* @vite-ignore */ station + 'PlayerStationGamePage.tsx')
const { StationTransport } = await import(/* @vite-ignore */ station + 'StationTransport.tsx')
const { StationProgress } = await import(/* @vite-ignore */ station + 'StationProgress.tsx')
const { stationCommandFeedback } = await import(/* @vite-ignore */ station + 'PlayerStationGameSupport.ts')
const { playerStationArrivals } = await import(/* @vite-ignore */ station + 'PlayerStationGameOperations.tsx')
const { ActivityBar } = await import(/* @vite-ignore */ renderer + 'panels/ActivityBar.tsx')
const { ActivityBarClassic } = await import(/* @vite-ignore */ renderer + 'panels/ActivityBarClassic.tsx')
const ctx = { ...buildSimContext(), stationPreview: true }
const fleet = { target: 'body', fleet: true, repeat: true }

function render<T extends object>(component: ComponentType<T>, props: T) {
  ui.controls.clear()
  const html = renderToStaticMarkup(createElement(component, props))
  expect(html).not.toMatch(/(?:ui|core)\.(?:playerStation|stationTransport|stationSections|departure)|\{p\d+\}/)
  return html
}

function click(key: string) {
  const control = ui.controls.get(key)
  expect(control?.onClick, key).toBeTypeOf('function')
  expect(control?.disabled, key).not.toBe(true)
  control!.onClick!()
}

function setup() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const wing = addShipToFleet(state, 'sh-flyingfish')
  const aux = addShipToFleet(state, 'sh-sailfish')
  const other = addShipToFleet(state, 'sh-manatee')
  noteStandingEarned(state, DSI_FACTION_ID, COMMAND_STANDING_REQUIRED)
  expect(notePreparationSquad(state, 'combat', [state.shipId, wing], ctx)).toBe(true)
  const rt = new PlayerStationGameRuntime(state, ctx)
  state.warehouse.items = { ...PLAYER_STATION_BODY_BILL }
  expect(rt.command('activate', {}).ok).toBe(true)
  expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
  const command = vi.fn((domain: string, action: unknown) => rt.command(domain, action))
  const engine = { state, ctx, playerStationGameCommand: command, synapticAccelerantRemainMs: () => 0 }
  const page = () => render(PlayerStationGamePage, { engine })
  const dispatch = () => render(StationTransport, {
    runtime: rt, view: rt.view(), ships: rt.shipsView(), summary: rt.supplyView(), command, onDeck: vi.fn(),
  })
  return { rt, state, wing, aux, other, command, engine, page, dispatch }
}

beforeEach(() => {
  ui.selection = undefined
  ui.section = 'logistics'
  ui.open.mockClear()
})

describe('建站运输入口与分船读数', () => {
  it.each([false, true])('多选、全选与取消全选，只派空闲副船，连续运料 %s', repeat => {
    const { rt, wing, aux, other, dispatch, command } = setup()
    ui.selection = []
    expect(dispatch()).toContain('全选空闲副船')
    expect(ui.controls.get('bulk:start')?.disabled).toBe(true)
    click('select-all:true')
    expect(ui.selection).toEqual(Object.keys(rt.state.fleet).filter(id => id !== rt.state.shipId))
    expect(dispatch()).toContain('取消全选')
    click('select-all:true')
    expect(ui.selection).toEqual([])
    for (const id of [aux, other, wing]) {
      dispatch()
      ui.controls.get('ship:' + id)!.onChange!({ target: { checked: true } })
    }
    expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(dispatch()).not.toContain(`data-station-ship="${wing}"`)
    click(repeat ? 'bulk:start' : 'single:ships')
    expect(command).toHaveBeenCalledWith('delivery', { target: 'body', shipIds: [aux, other], ...(repeat && { repeat: true }) })
    expect(rt.g.bodyFlights?.map(f => f.shipId)).toEqual([aux, other])
    expect(rt.supplyView().plans).toHaveLength(repeat ? 2 : 0)
    expect(ui.selection).toEqual([])
  })

  it('两种派船可并行，单船停止不影响其他续运，全部停止不撤回在途货物', () => {
    const { rt, state, aux, other, page, command } = setup()
    expect(rt.command('delivery', { target: 'body', shipIds: [aux, other], repeat: true }).ok).toBe(true)
    const html = page()
    expect(html.match(/data-station-flight="outbound"/g)).toHaveLength(2)
    expect(html).toContain('已往返 0 趟')
    click('bulk:fleet')
    expect(command).toHaveBeenCalledWith('delivery', fleet)
    const initial = structuredClone(rt.supplyView().incoming)
    page()
    click('ship-stop:' + aux)
    expect(command).toHaveBeenLastCalledWith('delivery-stop', { shipId: aux })
    expect(rt.supplyView().plans.map(p => p.status)).toEqual(['stopping', 'running'])
    expect(state.transit.delivery?.construction?.repeat).toBe(true)
    expect(page()).toContain('返港后停运')
    click('bulk:stop')
    expect(command).toHaveBeenLastCalledWith('delivery-stop', {})
    expect(rt.supplyView().plans.every(p => p.status === 'stopping')).toBe(true)
    expect(state.transit.delivery?.construction?.repeat).toBe(false)
    expect(rt.supplyView().incoming).toEqual(initial)
    expect(page()).not.toContain('data-station-bulk="stop"')
  })

  it('主体待交已全在途时显示等待到货，主控单趟仍可中途返航', () => {
    const { state, rt, command, page } = setup()
    const id = 'min-tritanium'
    rt.g.station.bodyMaterials = { ...PLAYER_STATION_BODY_BILL, [id]: PLAYER_STATION_BODY_BILL[id] - 3 }
    page()
    click('single:fleet')
    expect(command).toHaveBeenCalledWith('delivery', { target: 'body', fleet: true })
    expect(rt.supplyView()).toMatchObject({ incoming: { [id]: 3 }, waiting: true })
    const html = page()
    expect(html).toContain('等待到货')
    expect(html).toContain('在途 3')
    expect(html).not.toMatch(/仓库缺料|仍缺|data-station-fleet="stop"/)
    expect(ui.controls.get('bulk:start')?.disabled).toBe(true)
    ui.section = 'deck'
    expect(page()).toMatch(/现场待交.*<td>3<\/td><td>3<\/td>/)
    ui.section = 'logistics'
    page()
    click('fleet:return')
    expect(state.transit.delivery?.phase).toBe('to-station')
    expect(rt.supplyView().waiting).toBe(false)
    expect(page()).not.toContain('data-station-fleet="return"')
  })

  it('迁移航单与回程各自显示进度，非主体回收照常计入备料', () => {
    const { rt, aux, other, page } = setup()
    const id = 'min-tritanium'
    rt.g.bodyFlights = [
      { shipId: aux, phase: 'legacy', cargo: { [id]: 3 }, progressMs: 5, durationMs: 60 },
      { shipId: other, phase: 'return', cargo: { [id]: 2 }, progressMs: 20, durationMs: 90 },
    ]
    rt.g.delivery = { shipId: 'recovery', target: 'recovery', cargo: { [id]: 7 }, progressMs: 1, durationMs: 100 }
    const html = page()
    expect(html).toContain('往返运输')
    expect(html).toContain('正在返港')
    expect(html).toContain('value="5" max="60"')
    expect(html).toContain('value="20" max="90"')
    expect(rt.supplyView().incoming[id]).toBe(3)
    expect(projectMaterials(rt, rt.view(), [{ kind: 'body' }]).rows.find(row => row.id === id)?.onWay).toBe(10)
    expect(playerStationArrivals(rt)).toContainEqual({ shipId: other, remainingMs: 70 })
  })

  it('离线摘要列出各船，已暂停的工程禁止两种出发，缺料等失败原因可读', () => {
    const { rt, aux, other, page } = setup()
    expect(rt.command('delivery', { target: 'body', shipIds: [aux, other], repeat: true }).ok).toBe(true)
    const html = render(StationProgress, { summary: rt.supplyView(), shipName: (id: string) => id === aux ? '前锋' : '后卫' })
    expect(html).toContain('前锋 已往返')
    expect(html).toContain('后卫 已往返')
    expect(html).not.toContain('<button')
    expect(rt.command('station', { kind: 'pause' }).ok).toBe(true)
    expect(page()).toContain('工程已暂停')
    for (const key of ['single:fleet', 'bulk:fleet', 'single:ships', 'bulk:start']) expect(ui.controls.get(key)?.disabled, key).toBe(true)
    for (const [reason, word] of Object.entries({ waiting: '等待到货', materials: '仓库缺料', capacity: '货舱', ship: '指挥点', busy: '停靠' })) {
      expect(stationCommandFeedback('delivery', fleet, { ok: false, reason })).toContain(word)
    }
    expect(stationCommandFeedback('delivery', { shipIds: [aux] }, { ok: false, reason: 'ship' })).toContain('副船')
  })

  it.each([['新版', ActivityBar], ['经典', ActivityBarClassic]] as const)('%s活动栏能跳转、单独停主控、返航，保留副船续运', (_, bar) => {
    const { rt, engine, aux, state, command } = setup()
    expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(rt.command('delivery', { target: 'body', shipIds: [aux], repeat: true }).ok).toBe(true)
    const onGoPage = vi.fn()
    const activity = () => render(bar, { engine, onToast: vi.fn(), onGoPage })
    expect(activity()).toContain('主控运料 · 去程')
    click('open')
    expect(onGoPage).toHaveBeenCalledWith('playerStation')
    click('fleet:stop')
    expect(command).toHaveBeenCalledWith('delivery-stop', { fleet: true })
    expect(activity()).not.toContain('data-station-fleet="stop"')
    expect(state.transit.delivery?.phase).toBe('to-site')
    click('fleet:return')
    expect(command).toHaveBeenCalledWith('delivery-return', {})
    expect(state.transit.delivery?.phase).toBe('to-station')
    expect(activity()).toContain('主控运料 · 返航')
    expect(ui.controls.has('fleet:return')).toBe(false)
    expect(rt.supplyView().plan?.status).toBe('running')
  })

  it('新增文案在英文环境回退中文', () => {
    const entries = Object.entries(L10N).filter(([id]) => id.startsWith('ui.stationTransport.'))
    expect(entries.length).toBeGreaterThan(0)
    for (const [, entry] of entries) expect(l10nEntryText(entry, 'en')).toBe(entry.zh)
  })
})

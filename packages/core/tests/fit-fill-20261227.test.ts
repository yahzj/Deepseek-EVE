import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  addShipToFleet, applyFitFill, createInitialState, marketGoodOf, previewFitFill, saveFitPreset,
} from '../src/index'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { makeTestCtx, moduleDef, ship } from './helpers'

const defId = 'test-ship'

function world(cpu = 100) {
  const ctx = makeTestCtx({
    quietEvents: true,
    ships: [ship(defId, { cpu, slots: { high: 2, mid: 1, low: 1 } }), ship('other')],
    modules: [
      moduleDef('gun', 'turret', 0, { cpuUse: 10 }),
      moduleDef('shield', 'shield', 0, { cpuUse: 5 }),
      moduleDef('old', 'laser', 0, { cpuUse: 5 }),
      moduleDef('cpu', 'cpu', 0, { cpuBonus: 20, cpuUse: 0 }),
      moduleDef('extension', 'plug', 0, { midSlotsAdd: 1 }),
      moduleDef('low-extension', 'plug', 0, { lowSlotsAdd: 1 }),
      { ...moduleDef('unique', 'armor', 0), unique: true },
    ],
  })
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.fleet = {}
  const source = addShipToFleet(state, defId)
  state.shipId = source
  const targets = Array.from({ length: 5 }, () => addShipToFleet(state, defId))
  const other = addShipToFleet(state, 'other')
  state.fleet[source]!.fitted = { high: ['gun', 'gun'], mid: ['shield'], low: ['cpu'] }
  state.fleet[source]!.droneLoad = { fighter: 2 }
  expect(saveFitPreset(state, ctx, source, '巡防').ok).toBe(true)
  state.moduleBay = { gun: 10, shield: 5, cpu: 5 }
  const preview = (ids?: string[]) => previewFitFill(state, ctx, defId, 0, ids)!
  const preset = state.fitPresets![defId]![0]!
  return { ctx, state, source, targets, other, preview, preset }
}

describe('同型舰按方案补空槽', () => {
  it('预览纯读，五舰一次补二十件，已满舰与异型舰不动，重放不能重复扣库', () => {
    const { state, ctx, source, targets, other, preview } = world(5)
    const before = structuredClone(state)
    const plan = preview()
    expect(state).toEqual(before)
    expect(plan.ships.map(s => s.shipId)).toEqual([source, ...targets])
    expect(plan.ships[0]).toMatchObject({ selectable: false, selected: false, installed: 0 })
    expect(plan).toMatchObject({ installed: 20, changed: 5, missing: 0 })
    expect(plan.referenceTotal).toBe(Object.entries(state.moduleBay).reduce((n, [id, qty]) =>
      n + marketGoodOf(ctx, 'module', id)!.basePrice * qty, 0))
    expect(plan.stock.find(item => item.moduleId === 'gun')).toMatchObject({ available: 10, mounted: 2, used: 10 })
    expect(applyFitFill(state, ctx, plan).ok).toBe(true)
    for (const id of targets) {
      expect(state.fleet[id]!.fitted).toEqual(before.fleet[source]!.fitted)
      expect(state.fleet[id]!.droneLoad).toBeUndefined()
    }
    expect(state.moduleBay).toEqual({})
    expect(state.logs.at(-1)).toMatchObject({ textId: 'core.fitFill.003', textParams: { p1: '巡防', p2: 5, p3: 20 } })
    expect({ ...state, fleet: before.fleet, logs: before.logs, moduleBay: before.moduleBay }).toEqual(before)
    expect(state.fleet[source]).toEqual(before.fleet[source])
    expect(state.fleet[other]).toEqual(before.fleet[other])
    const after = structuredClone(state)
    expect(applyFitFill(state, ctx, plan).ok).toBe(false)
    expect(applyFitFill(state, ctx, preview()).ok).toBe(false)
    expect(state).toEqual(after)
  })

  it('手选按舰队顺序共享库存，保留冲突位、弹药、无人机与插件，不挪用舰上装备', () => {
    const { state, ctx, targets: [one, two, three], other, preview } = world()
    const ship = state.fleet[two]!
    ship.fitted.high = ['old', null]
    ship.ammoPref = { kinetic: 'ammo-x' }
    ship.plugs = ['extension']
    ship.droneLoad = { fighter: 1 }
    state.moduleBay = { gun: 2 }
    const before = structuredClone(state)
    const plan = preview([three, two, two, other, 'unknown'])
    expect(plan).toMatchObject({ installed: 2, changed: 2, missing: 5 })
    expect(plan.stock.find(s => s.moduleId === 'gun')).toMatchObject({ used: 2, missing: 1 })
    expect(plan.ships.filter(row => row.selected).map(row => row.shipId)).toEqual([two, three])
    expect(applyFitFill(state, ctx, plan).ok).toBe(true)
    expect(ship).toEqual({ ...before.fleet[two], fitted: { ...before.fleet[two]!.fitted, high: ['old', 'gun'] } })
    expect(state.fleet[three]!.fitted.high).toEqual(['gun', null])
    expect(state.fleet[one]).toEqual(before.fleet[one])
    expect(state.moduleBay).toEqual({})
    expect(preview([]).installed).toBe(0)
  })

  it('正在守备、AI 出勤及主控采矿各自跳过，闲舰仍可装配', () => {
    const { state, ctx, targets: [one, two, three], preview } = world()
    state.playerStation = createPlayerStationGame()
    state.playerStation.shipLocks[one] = 'security'
    state.aiAssignments[two] = { task: { kind: 'mining' } } as never
    state.shipId = three
    state.mining.active = true
    const before = structuredClone(state)
    const plan = preview()
    expect(plan.changed).toBe(2)
    expect(plan.ships[1]!.blocked?.errorId).toBe('core.playerStationGame.001')
    expect(plan.ships.filter(row => row.blocked).map(row => row.shipId)).toEqual([one, two, three])
    expect(applyFitFill(state, ctx, plan).ok).toBe(true)
    for (const id of [one, two, three]) expect(state.fleet[id]).toEqual(before.fleet[id])
    expect(state.playerStation).toEqual(before.playerStation)
    expect(state.aiAssignments).toEqual(before.aiAssignments)
    expect(state.mining).toEqual(before.mining)
  })

  it('按实有扩槽和 CPU 余量校验，跳过错槽和未知件', () => {
    const { state, ctx, targets: [one, two], preview, preset } = world(10)
    preset.fitted = { high: ['gun', 'gun'], mid: ['gun', 'shield'], low: ['unknown'] }
    state.fleet[one]!.plugs = ['extension']
    const plan = preview([one, two])
    expect(plan.ships[1]!.slots.map(s => s.status)).toEqual(['install', 'blocked', 'invalid', 'blocked', 'invalid'])
    expect(plan.ships[2]!.slots[3]!.status).toBe('outside')
    expect(plan.ships[1]!.slots[1]!.reason?.errorId).toBe('core.equipment.009')
    expect(applyFitFill(state, ctx, plan).ok).toBe(true)
    expect(state.moduleBay).toEqual({ gun: 8, shield: 5, cpu: 5 })
    preset.fitted = { high: [], mid: [null, 'shield'], low: ['cpu'] }
    expect(applyFitFill(state, ctx, preview([one, two])).ok).toBe(true)
    expect(state.fleet[one]!.fitted.mid).toEqual([null, 'shield'])
    expect(state.fleet[two]!.fitted.mid).toEqual([null])
  })

  it('已有唯一装备时拒绝重复安装，无参考价仍可使用库存', () => {
    const { state, ctx, targets: [id], preset } = world()
    const noPrices = { ...ctx, marketGoods: new Map() }
    state.fleet[id]!.plugs = ['low-extension']
    state.fleet[id]!.fitted.low = ['unique', null]
    state.moduleBay.unique = 1
    preset.fitted = { high: [null, 'gun'], mid: [], low: [null, 'unique'] }
    const plan = previewFitFill(state, noPrices, defId, 0, [id])!
    expect(plan).toMatchObject({ changed: 1, installed: 1, unpriced: 1, referenceTotal: 0 })
    expect(plan.ships[1]!.slots[1]!.reason?.errorId).toBe('core.equipment.028')
    expect(applyFitFill(state, noPrices, plan).ok).toBe(true)
    expect(state.fleet[id]!.fitted).toMatchObject({ high: [null, 'gun'], low: ['unique', null] })
    expect(state.moduleBay.unique).toBe(1)
  })

  it.each(['库存', '占用', '另一槽', '方案', '权限', '移除舰船', '删除方案', '伪造变更'])('%s变化使旧预览整批失效', change => {
    const { state, ctx, targets, preview, preset } = world()
    const plan = preview()
    const id = targets[4]!
    if (change === '库存') state.moduleBay.gun++
    if (change === '占用') state.fleet[id]!.fitted.high[0] = 'old'
    if (change === '另一槽') state.fleet[id]!.plugs = ['extension']
    if (change === '方案') preset.fitted.high[0] = 'old'
    if (change === '权限') state.aiAssignments[id] = { task: { kind: 'mining' } } as never
    if (change === '移除舰船') delete state.fleet[id]
    if (change === '删除方案') delete state.fitPresets
    if (change === '伪造变更') plan.ships[1]!.slots[0]!.moduleId = 'old'
    const before = structuredClone(state)
    expect(applyFitFill(state, ctx, plan)).toMatchObject({ ok: false, errorId: 'core.fitFill.001' })
    expect(state).toEqual(before)
  })

  it('批量命令只在成功时通知和保存一次', async () => {
    const { state, ctx, preview } = world()
    const path = '../../../apps/desktop/src/renderer/src/game/engine.ts'
    const { GameEngine } = await import(path)
    const persist = vi.fn(), notify = vi.fn()
    const engine = Object.assign(Object.create(GameEngine.prototype), { state, ctx, persist, notify })
    const plan = preview()
    expect(engine.applyFitFillAt(plan).ok).toBe(true)
    expect(engine.applyFitFillAt(plan).ok).toBe(false)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('装配预览展示可用量、占用、缺件、实际支出、原因和唯一确认入口', async () => {
    const { state, ctx, targets } = world()
    state.moduleBay.gun = 2
    state.playerStation = createPlayerStationGame()
    state.playerStation.shipLocks[targets[0]!] = 'security'
    const path = '../../../apps/desktop/src/renderer/src/features/ships/fitting/FitFillDialog.tsx'
    const { FitFillDialog } = await import(path)
    const html = renderToStaticMarkup(createElement(FitFillDialog, { engine: { state, ctx }, defId, index: 0 }))
    expect(html.match(/type="checkbox"/g)).toHaveLength(6)
    expect(html.match(/确认补装/g)).toHaveLength(1)
    expect(html).toContain('可用 2 · 舰上占用 2 · 将用 2 · 缺 6')
    expect(html).toContain('实际支出 ◆0')
    expect(html).toContain('空间站')
    expect(html).toContain('槽位已占用')
    expect(html).not.toMatch(/undefined|NaN|\{p\d\}|core\.|ui\./)
  })
})

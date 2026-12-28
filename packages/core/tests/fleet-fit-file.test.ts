import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { exportFleetFitFile, parseFleetFitFile, FLEET_FIT_FILE_MAX_BYTES, type FleetFitFile, type FleetFitShip } from '../src/ships/fitting/fleetFitFile'
import { applyFleetFitFile, fleetFitPlan } from '../src/ships/fitting/fleetFitPlan'
import { combatRosterOf } from '../src/combat/command/roster'
import { COMMAND_SKILLS } from '../src/combat/command/rules'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { makeTestCtx, moduleDef, ship } from './helpers'
import type { ItemDef } from '../src/types'

const drone: ItemDef = { id: 'drone-test', name: '无人机', kind: 'drone', unitM3: 10,
  cpuUse: 10, baseSellPriceIsk: 1, description: '' }
const ammo: ItemDef = { id: 'ammo-kinetic-2', name: '弹药', kind: 'ammo', damageType: 'kinetic',
  unitM3: 1, baseSellPriceIsk: 1, description: '' }

function world() {
  const ctx = makeTestCtx({ quietEvents: true, ships: [ship('sh-test', { cpu: 100, droneBayM3: 40,
    slots: { high: 2, mid: 1, low: 2 }, plugSlots: 3 })], items: [drone, ammo], modules: [
    moduleDef('gun', 'turret', 0, { rack: 'high', cpuUse: 20 }),
    moduleDef('cpu', 'cpu', 0, { rack: 'low', cpuUse: 0, cpuBonus: 100 }),
    moduleDef('armor', 'armor', 0, { rack: 'low', cpuUse: 10 }),
    { ...moduleDef('plug', 'plug', 0, { rack: 'low' }), shieldHpAdd: 10 },
    { ...moduleDef('plug-mid', 'plug', 0, { rack: 'low' }), midSlotsAdd: 1 },
    moduleDef('mid', 'shield', 0, { rack: 'mid', cpuUse: 10 }),
  ] })
  const state = createInitialState({ nowWallMs: 0, seed: 1 })
  state.fleet = {}
  state.moduleBay = {}
  state.warehouse.items = {}
  const ids = Array.from({ length: 3 }, () => addShipToFleet(state, 'sh-test'))
  state.shipId = ids[0]!
  state.standingsEarned = { dsi: 100 }
  for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  state.preparationSquads = { combat: ids.slice(0, 2) }
  return { state, ctx, ids }
}

function template(patch: Partial<FleetFitShip> = {}): FleetFitShip {
  return { defId: 'sh-test', fitted: { high: [], mid: [], low: [] }, droneLoad: {}, plugs: [], ammoPref: {}, ...patch }
}
function file(...ships: FleetFitShip[]): FleetFitFile { return { format: 'whale-fleet-fit', version: 1, ships } }
function assets(state: GameState) {
  const result = { ...state.moduleBay, ...state.warehouse.items }
  const add = (id: string, n = 1) => { result[id] = (result[id] ?? 0) + n }
  for (const ship of Object.values(state.fleet)) {
    for (const rack of ['high', 'mid', 'low'] as const) for (const id of ship.fitted[rack]) if (id) add(id)
    for (const id of ship.plugs ?? []) add(id)
    for (const [id, n] of Object.entries(ship.droneLoad ?? {})) add(id, n)
  }
  return result
}

describe('舰队装配 JSON', () => {
  it('只导出编队型号、顺序与装配，不携带实例、名称、货物或存档；不修改状态', () => {
    const { state, ctx, ids } = world()
    state.preparationSquads!.combat = [ids[1]!, ids[0]!]
    state.fleet[ids[0]!]!.customName = '私人名称'
    state.fleet[ids[0]!]!.cargo = { cargo: 999 }
    state.fleet[ids[0]!]!.fitted.high = ['gun']
    state.fleet[ids[0]!]!.plugs = ['plug', 'plug']
    state.fleet[ids[0]!]!.droneLoad = { [drone.id]: 2 }
    state.fleet[ids[0]!]!.ammoPref = { kinetic: ammo.id }
    const before = structuredClone(state)
    const result = exportFleetFitFile(state, ctx)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.file.ships).toHaveLength(2)
    expect(result.file.ships[0]).toMatchObject({ defId: 'sh-test', plugs: ['plug', 'plug'], droneLoad: { [drone.id]: 2 } })
    expect(JSON.stringify(result.file)).not.toMatch(/私人名称|cargo|shipId|#2|warehouse/)
    expect(parseFleetFitFile(JSON.stringify(result.file), ctx)).toEqual(result)
    expect(state).toEqual(before)
  })

  it.each(['{', '{}', '[]', 'null', '"x"'])('拒绝损坏文件 %s', text => {
    expect(parseFleetFitFile(text, world().ctx).ok).toBe(false)
  })

  it('严格校验版本、数量、装备槽位、插件类别、无人机整数与弹药类型', () => {
    const { ctx } = world()
    const good = file(template())
    const bad: unknown[] = [
      { ...good, format: 'whale-idle-save' }, { ...good, version: 2 }, file(),
      { ...good, ships: Array(13).fill(template()) },
      file(template({ defId: 'missing' })),
      file(template({ fitted: { high: ['armor'], mid: [], low: [] } })),
      file(template({ fitted: { high: [], mid: [], low: ['plug'] } })),
      file(template({ fitted: { high: Array(65).fill(null), mid: [], low: [] } })),
      file(template({ plugs: ['gun'] })), file(template({ plugs: Array(33).fill('plug') })),
      ...[0, -1, 1.1, 100001, Infinity, '2'].map(n => file(template({ droneLoad: { [drone.id]: n as number } }))),
      file(template({ droneLoad: { armor: 1 } })),
      file(template({ ammoPref: { plasma: ammo.id } })),
    ]
    for (const row of bad) expect(parseFleetFitFile(JSON.stringify(row), ctx).ok).toBe(false)
    expect(parseFleetFitFile(' '.repeat(FLEET_FIT_FILE_MAX_BYTES + 1), ctx).ok).toBe(false)
  })

  it('逐舰可选同型号，缺船/重复目标明确拒绝', () => {
    const { state, ctx, ids } = world()
    const wanted = file(template(), template())
    const plan = fleetFitPlan(state, ctx, wanted)
    expect(plan.targets.map(row => row.shipId)).toEqual(ids.slice(0, 2))
    expect(plan.targets[0]!.candidates).toEqual(ids)
    for (const targets of [[ids[0]!, ids[0]!], [ids[0]!, ''], ['wrong', ids[1]!]]) {
      const before = structuredClone(state)
      expect(applyFleetFitFile(state, ctx, wanted, targets).ok).toBe(false)
      expect(state).toEqual(before)
    }
  })

  it('跨所选舰船复用装备与无人机，不拆其他船；替换库存守恒', () => {
    const { state, ctx, ids } = world()
    state.fleet[ids[0]!]!.fitted.high = ['gun']
    state.fleet[ids[0]!]!.droneLoad = { [drone.id]: 2 }
    state.fleet[ids[1]!]!.fitted.low = ['armor']
    state.fleet[ids[2]!]!.fitted.high = ['gun']
    state.moduleBay.cpu = 1
    const wanted = file(template({ fitted: { high: [], mid: [], low: ['armor', 'cpu'] } }),
      template({ fitted: { high: ['gun'], mid: [], low: [] }, droneLoad: { [drone.id]: 2 }, ammoPref: { kinetic: ammo.id } }))
    const total = assets(state), other = structuredClone(state.fleet[ids[2]!]!)
    const before = structuredClone(state)
    expect(fleetFitPlan(state, ctx, wanted).ok).toBe(true)
    expect(state).toEqual(before)
    expect(applyFleetFitFile(state, ctx, wanted, ids.slice(0, 2)).ok).toBe(true)
    expect(state.fleet[ids[1]!]!.fitted.high[0]).toBe('gun')
    expect(state.fleet[ids[1]!]!.droneLoad).toEqual({ [drone.id]: 2 })
    expect(state.fleet[ids[1]!]!.ammoPref).toEqual({ kinetic: ammo.id })
    expect(state.fleet[ids[2]!]).toEqual(other)
    expect(assets(state)).toEqual(total)
  })

  it('汇总缺装备、无人机和插件，未选舰船的物品不计库存，失败完全不变', () => {
    const { state, ctx, ids } = world()
    state.fleet[ids[2]!]!.fitted.high = ['gun']
    const wanted = file(template({ fitted: { high: ['gun', 'gun'], mid: [], low: [] }, plugs: ['plug'], droneLoad: { [drone.id]: 2 } }))
    const before = structuredClone(state)
    const plan = fleetFitPlan(state, ctx, wanted, [ids[0]!])
    expect(plan.stock.map(row => [row.id, row.missing])).toEqual([['gun', 2], [drone.id, 2], ['plug', 1]])
    expect(plan.ok).toBe(false)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!], plan.confirmationKey).ok).toBe(false)
    expect(state).toEqual(before)
  })

  it('安装插件前必须确认，只补缺少件，重复应用不重复扣减', () => {
    const { state, ctx, ids } = world()
    state.fleet[ids[0]!]!.plugs = ['plug']
    state.moduleBay.plug = 1
    const wanted = file(template({ plugs: ['plug', 'plug'] }))
    const plan = fleetFitPlan(state, ctx, wanted, [ids[0]!])
    expect(plan.newPlugs).toEqual([{ shipId: ids[0], moduleId: 'plug' }])
    const before = structuredClone(state)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!]).errorId).toBe('core.fleetFit.008')
    expect(state).toEqual(before)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!], plan.confirmationKey).ok).toBe(true)
    expect(state.fleet[ids[0]!]!.plugs).toEqual(['plug', 'plug'])
    expect(state.moduleBay.plug).toBeUndefined()
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!]).ok).toBe(true)
    expect(state.fleet[ids[0]!]!.plugs).toHaveLength(2)
  })

  it('插件冲突不能移除、不能转移；自动优先匹配插件兼容的船', () => {
    const { state, ctx, ids } = world()
    state.fleet[ids[0]!]!.plugs = ['plug']
    const empty = file(template())
    expect(fleetFitPlan(state, ctx, empty).targets[0]!.shipId).toBe(ids[1])
    const before = structuredClone(state)
    expect(applyFleetFitFile(state, ctx, empty, [ids[0]!]).errorId).toBe('core.fleetFit.005')
    const wanted = file(template(), template({ plugs: ['plug'] }))
    expect(applyFleetFitFile(state, ctx, wanted, ids.slice(0, 2)).ok).toBe(false)
    expect(state).toEqual(before)
  })

  it('扩槽插件先装再装新增槽，槽位/CPU/无人机容量不合法时不永久安装', () => {
    const { state, ctx, ids } = world()
    state.moduleBay = { 'plug-mid': 1, mid: 2, gun: 2, cpu: 1 }
    state.warehouse.items[drone.id] = 100
    const wanted = file(template({ plugs: ['plug-mid'], fitted: { high: [], mid: ['mid', 'mid'], low: [] } }))
    const plan = fleetFitPlan(state, ctx, wanted, [ids[0]!])
    expect(plan.ok).toBe(true)
    const before = structuredClone(state)
    const invalid = [
      template({ plugs: ['plug-mid'], fitted: { high: [], mid: ['mid', 'mid', 'mid'], low: [] } }),
      template({ plugs: ['plug-mid'], fitted: { high: ['gun', 'gun'], mid: [], low: [] }, droneLoad: { [drone.id]: 7 } }),
    ]
    for (const row of invalid) {
      expect(applyFleetFitFile(state, ctx, file(row), [ids[0]!], plan.confirmationKey).ok).toBe(false)
      expect(state).toEqual(before)
    }
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!], plan.confirmationKey).ok).toBe(true)
    expect(state.fleet[ids[0]!]!.fitted.mid).toEqual(['mid', 'mid'])
  })

  it('自动匹配为后续插件受限装配保留唯一兼容舰船', () => {
    const { state, ctx, ids } = world()
    state.fleet[ids[0]!]!.plugs = ['plug']
    state.fleet[ids[1]!]!.plugs = ['plug-mid']
    delete state.fleet[ids[2]!]
    state.moduleBay.plug = 1
    const wanted = file(template({ plugs: ['plug', 'plug-mid'] }), template({ plugs: ['plug'] }))
    const plan = fleetFitPlan(state, ctx, wanted)
    expect(plan.targets.map(row => row.shipId)).toEqual([ids[1], ids[0]])
    expect(plan.ok).toBe(true)
    const before = assets(state)
    expect(applyFleetFitFile(state, ctx, wanted, plan.targets.map(row => row.shipId), plan.confirmationKey).ok).toBe(true)
    expect(assets(state)).toEqual(before)
  })

  it('CPU扩容件优先安装，仍超载则整套拒绝', () => {
    const { state, ctx, ids } = world()
    ctx.modules.get('gun')!.cpuUse = 80
    state.moduleBay = { gun: 2, cpu: 1 }
    const wanted = file(template({ fitted: { high: ['gun', 'gun'], mid: [], low: ['cpu'] } }))
    const before = structuredClone(state)
    expect(fleetFitPlan(state, ctx, wanted).ok).toBe(true)
    expect(applyFleetFitFile(state, ctx, file(template({ fitted: { high: ['gun', 'gun'], mid: [], low: [] } })), [ids[0]!]).ok).toBe(false)
    expect(state).toEqual(before)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!]).ok).toBe(true)
  })

  it.each(['current-busy', 'target-busy', 'away', 'locked', 'budget'] as const)('%s不允许改装且不变更状态', reason => {
    const { state, ctx, ids } = world()
    const wanted = file(template(), template())
    if (reason === 'current-busy') state.mining.active = true
    if (reason === 'target-busy') state.shipReturns[ids[1]!] = { beltId: null, legMs: 100, phaseAccMs: 0 }
    if (reason === 'away') state.awayGalaxy = 'galaxy-grave'
    if (reason === 'locked') state.wormholeAuto = [{ shipIds: [ids[1]!] }] as GameState['wormholeAuto']
    if (reason === 'budget') state.standingsEarned = {}
    const before = structuredClone(state)
    expect(applyFleetFitFile(state, ctx, wanted, ids.slice(0, 2)).ok).toBe(false)
    expect(state).toEqual(before)
  })

  it('应用时重新检查库存、目标状态及插件确认目标，不信任旧预览', () => {
    const { state, ctx, ids } = world()
    state.moduleBay = { plug: 1, gun: 1 }
    const wanted = file(template({ plugs: ['plug'], fitted: { high: ['gun'], mid: [], low: [] } }))
    const old = fleetFitPlan(state, ctx, wanted, [ids[0]!])
    expect(old.ok).toBe(true)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[1]!], old.confirmationKey).errorId).toBe('core.fleetFit.008')
    delete state.moduleBay.gun
    const before = structuredClone(state)
    expect(applyFleetFitFile(state, ctx, wanted, [ids[0]!], old.confirmationKey).ok).toBe(false)
    expect(state).toEqual(before)
  })

  it('后舰不合法时，前舰已预演安装的永久插件与装备不提交', () => {
    const { state, ctx, ids } = world()
    state.moduleBay = { plug: 1, gun: 2 }
    ctx.modules.get('gun')!.cpuUse = 80
    const wanted = file(template({ plugs: ['plug'] }), template({ fitted: { high: ['gun', 'gun'], mid: [], low: [] } }))
    const before = structuredClone(state)
    const plan = fleetFitPlan(state, ctx, wanted, ids.slice(0, 2))
    expect(plan.ok).toBe(false)
    expect(plan.issues.at(-1)?.index).toBe(1)
    expect(applyFleetFitFile(state, ctx, wanted, ids.slice(0, 2), plan.confirmationKey).ok).toBe(false)
    expect(state).toEqual(before)
  })

  it('设置旗舰顺序并保留非装配资产；真目录存档往返不丢新增插件与装备', () => {
    const ctx = buildSimContext()
    const state = createInitialState({ nowWallMs: 0, seed: 1 })
    const id = addShipToFleet(state, 'sh-shrike')
    state.moduleBay = { 'plug-shield-plate': 1 }
    const source = exportFleetFitFile(state, ctx)
    expect(source.ok).toBe(true)
    if (!source.ok) return
    const wanted = source.file
    wanted.ships = [{ ...wanted.ships[0]!, defId: 'sh-shrike', plugs: ['plug-shield-plate'] }]
    state.fleet[id]!.cargo = { 'min-tritanium': 3 }
    const plan = fleetFitPlan(state, ctx, wanted, [id])
    expect(plan.ok).toBe(true)
    expect(applyFleetFitFile(state, ctx, wanted, [id], plan.confirmationKey).ok).toBe(true)
    expect(state.shipId).toBe(id)
    expect(combatRosterOf(state)).toEqual([id])
    expect(state.fleet[id]!.cargo).toEqual({ 'min-tritanium': 3 })
    const back = loadSaveFile(serializeSaveFile(state)).state
    expect(back.fleet[id]!.plugs).toEqual(['plug-shield-plate'])
    expect(back.fleet[id]!.fitted).toEqual(state.fleet[id]!.fitted)
  })
})

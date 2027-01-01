import assert from 'node:assert/strict'
import { advanceGame } from '../../packages/core/src/engine'
import { addLog } from '../../packages/core/src/state'
import { ensureMarket } from '../../packages/core/src/market/initialize'
import { associationMaterials } from '../../packages/core/src/playerStation/associationLogistics'
import { stationCampaignView } from '../../packages/core/src/playerStation/campaign'
import type { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { confirmDrill, handoverView, prepareDrill } from '../../packages/core/src/playerStation/handover'
import { simulateHandover } from '../../packages/core/src/playerStation/handoverDrill'
import { STATION_INDEPENDENCE_PROSPERITY } from '../../packages/core/src/playerStation/prosperity'
import { researchCompleted } from '../../packages/core/src/playerStation/research'

/** 只给合成档提供技能、蓝图、物资和本地报价。协会回执与守城证明必须分别通过正式流程取得。 */
export function prepareHandover(rt: PlayerStationGameRuntime, now: number) {
  const { state, g, ctx } = rt
  const command = (domain: string, action: object) => {
    const result = rt.command(domain, action)
    assert(result.ok, JSON.stringify({ domain, action, result }))
  }
  const until = (ready: () => boolean, reason: string) => {
    for (let i = 0; !ready() && i < 300; i++) {
      const ms = rt.nextEventMs()
      assert(Number.isFinite(ms), reason)
      advanceGame(state, Math.max(1, ms), ctx, { nowWallMs: now })
    }
    assert(ready(), reason)
  }
  for (const projectId of ['station-supplies', 'station-dispatch'] as const) {
    command('research', { kind: 'assign', cellIndex: 4, personIndex: 2, projectId })
    until(() => researchCompleted(g.research, projectId), '交班科研未完成 ' + projectId)
  }
  addLog(state, 'system', '交班合成档 · 准备前。从成长纪事全满、尚不能交班的起点补充蓝图、作战技能、物资、弹药偏好及本地报价。')
  state.learnedRecipes.push('bp-repairkit-civ')
  rt.host.give({ 'min-tritanium': 100_000, 'min-pyerite': 100_000, 'ammo-kinetic-3': 100_000, 'repairkit-mil': 80 })
  for (const skill of ['gunnery', 'kinetic-gunnery', 'reload-drills', 'fire-control',
    'shield-operation', 'armor-tuning', 'evasion-maneuvering', 'vector-maneuvering']) state.skills.trained[skill] = 5
  for (const team of g.crew.teams) {
    assert(team.shipId)
    state.fleet[team.shipId].ammoPref = { kinetic: 'ammo-kinetic-3' }
  }

  const shipId = Object.keys(state.fleet).find(id => state.fleet[id].defId === 'whale-king')
  assert(shipId)
  ensureMarket(state, ctx)
  const itemId = 'ammo-kinetic-l'
  state.market.npcSell[itemId] = [{ qty: 50, price: 5, expiresAtGameMs: state.gameMs + 9_000_000 }]
  command('trade', { kind: 'start', order: 'ammo', itemId, shipId, quantity: 1, price: 5,
    budget: 10_000, trips: 1, reserve: 0, risk: 'open' })
  until(() => !!g.association?.contacted, '市场首单未取得协会呼号')

  const produce = (maintenance: boolean) => {
    const { id, batches, materials } = associationMaterials(rt, maintenance, 0)
    rt.host.give(Object.fromEntries(materials.map(m => [m.itemId, m.amount])))
    const engineer = rt.manufacturingHost.residents()[0]
    assert(engineer !== undefined, '交班夹具缺少工程资格居民')
    command('manufacturing', { kind: 'assign', personIndex: engineer, cellIndex: 9, blueprintId: 'bp-' + id, batches })
  }
  command('trade', { kind: 'trial', shipId })
  produce(false)
  until(() => !!g.association?.route, '试单未交付')
  command('security', { kind: 'guard', teamIds: g.crew.teams.map(t => t.id) })
  command('trade', { kind: 'handover' })
  produce(true)
  until(() => !!g.association?.partner, '协会护送或维护交付未完成')
  command('siege', { kind: 'orders', orders: { ...g.siege.orders, auto: true, expensive: true } })
  const view = handoverView(rt)
  const status = stationCampaignView(g.campaign, rt.campaignHost)
  assert(status.prosperity === STATION_INDEPENDENCE_PROSPERITY && !status.canDeclare)
  assert(view.life && view.production && view.association && view.guard && view.canDrill, JSON.stringify(view))
  assert(!view.defense && !view.proof && !g.campaign.independent && !g.campaign.handover)
  rt.validateContext()
  addLog(state, 'system', '交班合成档 · 准备后。生产、协会交付与驻防已就绪，尚无守城证明。请先运行无损演练，再确认交班。')
}

export async function completeHandover(rt: PlayerStationGameRuntime) {
  const plan = prepareDrill(rt)
  const result = await simulateHandover(rt)
  assert.equal(confirmDrill(rt, plan, result), 'passed', JSON.stringify(result))
  assert.deepEqual(rt.command('declare', {}), { ok: true })
  assert.equal(rt.g.campaign.handover?.transfer?.kind, 'drill')
  addLog(rt.state, 'system', '交班合成档 · 已交班。已通过无损演练并确认交班，用于核对回执、片尾回放和继续建设。')
}

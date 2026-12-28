import { hashSeed } from '../rng'
import { fleetRangeOf } from '../fleetRange'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { supplyReadiness } from './handoverSupply'
import { siegeUnit } from './siegeFleet'
import { extraRoles } from './siegeModel'
import { reserveCheck, waveAvailable } from './defenseOrders'
import { masteryRate } from './masteryRate'
import { researchCompleted } from './research'
import { stationSecurityPreview } from './security'
import { integer, identity } from './securityModel'
import { stationProsperity } from './prosperity'
import type { Transfer } from './handoverRecord'
import type { WarPhase } from './siegeWar'

export interface DefenseProof {
  kind: 'drill' | 'battle'
  deployed: number
  destroyed: number
  ammo: number
  plan: string
  fire?: number
  spent: Record<string, number>
}
type Block = 'guard' | 'supplies' | 'busy' | 'authority' | 'recovery'

function canonical(value: unknown) {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
}

// 不把当前时钟、累计出勤或仓库余量混入编队标识。补货、重新启用原班底后可复用记录。
export function defensePlan(rt: Runtime, fire = masteryRate(rt.state, 'fire')): string {
  const { g, state } = rt, { orders, war } = g.siege
  // 未授权自动追击时保留旧版的四组顺序，旧实战记录仍可严格匹配。
  const groups = [g.security.guard?.teamIds ?? [], orders.trade, orders.supply, orders.reserve]
  if (orders.rescue.length) groups.push(orders.rescue)
  const formation = groups.map(ids => {
    const teams = ids.map(id => g.crew.teams.find(t => t.id === id && !t.archived))
    const ships = teams.flatMap(t => t?.shipId ? [t.shipId] : [])
    return [fleetRangeOf(state, ships), teams.map(t => {
      const ship = t?.shipId && state.fleet[t.shipId]
      return t && ship && [t.id, t.members, t.tier, t.shipId, t.attributes, t.skills, t.traits, t.talent, t.career?.mastered,
        t.career?.disabled, ship.defId, ship.fitted, ship.plugs ?? [], ship.damagePlugs ?? [], ship.ammoPref ?? {},
        ship.droneLoad ?? {}, ship.durability, ship.armorPct ?? 1,
        ...(g.siege.fallback?.[t.shipId!] ? [g.siege.fallback[t.shipId!]] : [])]
    })]
  })
  // 复核时沿用出战时的火控倍率，其他条件仍从当前舰队读取。
  const controlled = researchCompleted(g.research, 'station-fallback')
  const data = canonical([orders.auto, orders.expensive, war.strike, formation, state.skills.trained,
    ...(fire !== 1 || controlled || g.siege.wavePlan ? [fire, controlled, g.siege.wavePlan] : [])])
  return hashSeed(data).toString(36) + '-' + hashSeed(data.split('').reverse().join('')).toString(36)
}

function defenseBlock(rt: Runtime): Block | undefined {
  const g=rt.g, z=g.siege
  if (z.closed || z.rescue.batch || !rt.ready()) return 'recovery'
  if (z.war.phase !== 'idle' || g.security.raid || g.frontier.battle || g.frontier.director.active) return 'busy'
  if (!z.orders.auto) return 'authority'
  const unit = siegeUnit(rt, 'near')
  if (!unit || unit.post !== 'guard' || !rt.securityHost.budget?.(unit.shipIds,'guard').ok) return 'guard'
  for (const role of extraRoles) {
    const ids = z.orders[role]
    if (ids.length && !stationSecurityPreview(g.security, rt.securityHost, ids).ok) return 'busy'
  }
  if (z.wavePlan) {
    if (!waveAvailable(rt, z.wavePlan)
      || z.wavePlan.ships.some((id, i) => rt.securityHost.team(z.orders.reserve[i])?.shipId !== id)) return 'guard'
    const standby = reserveCheck(rt)
    if (!standby.ok) return standby.reason === 'supplies' ? 'supplies' : 'guard'
  }
  const load = rt.securityHost.guardSupplies?.(unit.shipIds)
  if (!load || Object.keys(load.missing).length || Object.values(load.need).reduce((n,v)=>n+v,0)>z.remaining) return 'supplies'
}

const rehearsals = new WeakMap<Runtime['g'], { proof: DefenseProof; required: Record<string, number> }>()

function summarize(rt: Runtime, plan: string, kind: DefenseProof['kind'],
  { deployed, destroyed, spent }: Pick<DefenseProof, 'deployed' | 'destroyed' | 'spent'>, fire = masteryRate(rt.state, 'fire')): DefenseProof {
  const ammo = Object.entries(spent).reduce((n, [id, v]) => rt.ctx.items.get(id)?.kind === 'ammo' ? n + v : n, 0)
  return { kind, deployed, destroyed, ammo, plan, fire, spent: { ...spent } }
}

function supplied(rt: Runtime, proof: DefenseProof, required: Record<string, number>) {
  const { siege } = rt.g
  if (siege.remaining < proof.ammo) return false
  let kits = 0, drones = 0
  for (const [id, amount] of Object.entries(proof.spent)) {
    if (rt.host.available(id) < required[id]) return false
    const kind = rt.ctx.items.get(id)?.kind
    if (kind === 'drone') drones += amount
    else if (kind !== 'ammo') kits += amount
  }
  return kits <= siege.kits && drones <= siege.drones
}

export function prepareDrill(rt: Runtime) {
  const fire = masteryRate(rt.state, 'fire')
  return { fire, plan: defensePlan(rt, fire), stock: { ...rt.state.warehouse.items } }
}

type DrillResult = Pick<DefenseProof, 'deployed' | 'destroyed' | 'spent'> & { passed: boolean }

function planChange(rt: Runtime, { plan, fire }: Pick<DefenseProof, 'plan' | 'fire'>): 'fire' | 'plan' | undefined {
  if (fire !== undefined && fire > masteryRate(rt.state, 'fire')) return 'fire'
  if (plan !== defensePlan(rt, fire)) return 'plan'
}

export function rememberDrill(rt: Runtime, initial: ReturnType<typeof prepareDrill>, result: DrillResult): boolean {
  return confirmDrill(rt, initial, result) === 'passed'
}

export function confirmDrill(rt: Runtime, initial: ReturnType<typeof prepareDrill>,
  result: DrillResult): Block | 'plan' | 'fire' | 'changed' | 'passed' | 'stock' {
  if (!result.passed) return 'changed'
  const block = defenseBlock(rt) ?? planChange(rt, initial)
  if (block) return block
  const { plan, stock, fire } = initial
  const { deployed, destroyed, spent } = result
  if (!integer(deployed, 2040) || deployed < 744 || !integer(destroyed, deployed)
    || Object.entries(spent).some(([id, n]) => !identity(id) || !integer(n) || !rt.ctx.items.has(id))) return 'changed'
  const proof = summarize(rt, plan, 'drill', result, fire)
  // 在途补给和预警期产出已经过副本实算，不能把它们再计入出发时的库存需求。
  const required = Object.fromEntries(Object.entries(spent).map(([id, n]) => [id, Math.min(stock[id] ?? 0, n)]))
  if (!supplied(rt, proof, required)) return 'stock'
  rehearsals.set(rt.g, { proof, required })
  return 'passed'
}

export function handoverView(rt: Runtime) {
  const readiness = supplyReadiness(rt)
  const drillBlock = defenseBlock(rt)
  const battle = rt.g.campaign.verification?.battle
  const drill = rehearsals.get(rt.g)
  const verified = battle && !planChange(rt, battle)
  const proof = verified ? battle : drill?.proof ?? battle
  const guard = !drillBlock
  let changed: 'fire' | 'plan' | 'supplies' | undefined
  if (guard && proof && !verified) {
    changed = planChange(rt, proof)
    if (!changed && drill && !supplied(rt, proof, drill.required)) changed = 'supplies'
  }
  const defense = guard && !!proof && !changed
  return { ...readiness, guard, drillBlock, canDrill: guard, proof, defense, changed }
}

export function handoverTransfer(rt:Runtime):Transfer|undefined {
  const v=handoverView(rt), a=rt.g.association
  if (!v.life || !v.production || !v.association || !v.defense || !v.proof || !a?.callsign) return
  const {kind,deployed,destroyed,ammo}=v.proof
  return {kind,deployed,destroyed,ammo,prosperity:stationProsperity(rt).total,callsign:a.callsign,
    peaceful:kind==='drill' && rt.g.security.sources.some(s=>s.cleared)}
}

export function interruptWatch(rt:Runtime,domain:string,action:Record<string,unknown>) {
  const v=rt.g.campaign.verification
  if (!v?.watch) return
  if (['security','crew','siege','dock','development','station','trade'].includes(domain)
    && !['save-template','delete-template','spoils-collect'].includes(String(action.kind))) delete v.watch
}

export function recordWatch(rt:Runtime, before:WarPhase, stock?:Record<string,number>) {
  const {siege:z,campaign:c}=rt.g, w=z.war
  if(c.independent) return
  const v=c.verification ??= {version:1}
  if(stock && z.critical && z.orders.auto) v.watch={sequence:w.sequence,stock}
  if(before==='idle'||w.phase!=='idle'||!v.watch)return
  const start=v.watch
  delete v.watch
  if(start.sequence!==w.sequence || (w.outcome!=='repelled'&&w.outcome!=='held') || w.deployed<744)return
  const spent=Object.fromEntries(Object.entries(z.spent).flatMap(([id,total])=>{
    const n=total-(start.stock[id]??0)
    return n>0 ? [[id,n]] : []
  }))
  if (!z.closed && z.orders.auto && siegeUnit(rt, 'near')?.post === 'guard') {
    v.battle = summarize(rt, defensePlan(rt), 'battle', { deployed: w.deployed, destroyed: w.destroyed, spent })
  }
}

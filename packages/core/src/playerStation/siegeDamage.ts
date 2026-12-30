import { academyJobs, stationAcademyBlock } from './academy'
import { workRemaining } from './adjacency'
import { assistedRepairMs, batteryView } from './stationBattery'
import { protectedStock } from './associationLogistics'
import { developmentPower, developmentSpec, essentialFacility, stationDevelopmentCommand, stationSlots } from './development'
import { refitConflict } from './dockRefit'
import { researchParallelLines, stationResearchBlock } from './research'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { PlayerFacilityKind, PlayerStationBill } from './types'
import { DAMAGE_CONTROL_MS, damageMaterials, type StationDamage } from './siegeDamageModel'
export { newDamage, cleanDamage, damageHeld, type StationDamage } from './siegeDamageModel'

const targetOrder: PlayerFacilityKind[] = ['berth', 'manufacturing', 'warning', 'shipyard', 'refinery', 'research',
  'training', 'selection', 'power', 'life-support', 'service']
const recoveryOrder: PlayerFacilityKind[] = ['power', 'life-support', 'service', ...targetOrder]

function targets(rt: Runtime) {
  const { g } = rt
  const exposed = g.station.cells.filter(c => c.enabled && rt.operational(c.cellIndex)
    && !g.station.projects.some(p => p.cellIndex === c.cellIndex))
  return exposed.sort((a, b) => targetOrder.indexOf(a.kind) - targetOrder.indexOf(b.kind) || a.cellIndex - b.cellIndex)
}

function activeSlot(rt: Runtime, cell: number, kind: PlayerFacilityKind) {
  const { g } = rt
  if (kind === 'manufacturing' || kind === 'refinery') {
    if (g.frontier.disruption?.service === 'industry') return
    const batch = g.siege.rescue.batch
    const exposed = batch?.takenAt === g.security.clockMs && batch.workers.find(w => w.cell === cell)
    if (exposed) return exposed.slot < 3 ? exposed.slot : Math.floor((exposed.slot - 3) / 3)
    const runs = kind === 'manufacturing' ? rt.manufacturingView().runs : rt.refiningView().runs
    return runs.find(r => r.cellIndex === cell && !r.blocked)?.slot
      ?? g.workshop?.lanes.find(l => l.seat?.cellIndex === cell)?.seat?.slot
  }
  if (kind === 'research') {
    if (g.research.assignment?.cellIndex === cell && !stationResearchBlock(g.research, rt.researchHost)) return 0
    const parallel = researchParallelLines(g.research).find(line => line.cellIndex === cell && !line.paused)
    if (parallel) return parallel.slot ?? 1
  }
  if (kind === 'training') {
    const job = academyJobs(g.academy).find(j => j.cellIndex === cell && !stationAcademyBlock(g.academy, rt.academyHost, j))
    if (job) return job.seatIndex ?? 0
    return g.crew.teams.find(t => t.seat?.cellIndex === cell && !t.paused)?.seat?.slot
  }
  if (kind === 'warning' && g.frontier.disruption?.service !== 'warning' || kind === 'selection') return 0
  if (g.frontier.disruption?.service !== 'berth') {
    const dock = g.dock?.runs.find(r => r.cellIndex === cell && !r.paused && (r.kind !== 'refit' || !refitConflict(rt, r)))
    if (dock) return dock.slot ?? 0
  }
}

function recoveryCells(g: PlayerStationGame) {
  return g.station.cells.filter(c => g.development.damaged.includes(c.cellIndex)).sort((a, b) =>
    recoveryOrder.indexOf(a.kind) - recoveryOrder.indexOf(b.kind)
    || a.cellIndex - b.cellIndex)
}
export function damageBlocking(rt: Runtime) {
  return recoveryCells(rt.g).some(c => essentialFacility(c.kind))
}

export function hitStation(rt: Runtime, hit: { light: boolean; heavy: boolean }, limit: number): void {
  const { g } = rt, siege = g.siege, d = siege.damage, now = g.security.clockMs
  if (!g.station.built || siege.closed || ![1, 2].includes(limit) || (!hit.light && !hit.heavy)
    || d.light.length || d.last?.at === now) return
  const director = g.frontier.director
  const identified = !!director.bases[1].position || siege.war.phase === 'final'
  const { running } = developmentPower(g.development, rt.developmentHost)
  const cells = targets(rt).map(c => {
    const slot = activeSlot(rt, c.cellIndex, c.kind)
    const installation = slot === undefined && g.development.projects.some((p, i) => p.cellIndex === c.cellIndex && running.has(i))
    return { ...c, slot, installation }
  })
  const heavy = hit.heavy && cells.find(c => essentialFacility(c.kind) ? identified : c.slot !== undefined || c.installation)
  const slots = Math.min((director.active?.action ?? 0) >= 12 ? 2 : 1, limit - Number(!!heavy))
  const light = hit.light ? cells.filter(c => c !== heavy && !essentialFacility(c.kind) && (c.slot !== undefined || c.installation))
    .slice(0, slots) : []
  if (!heavy && !light.length) return
  if (heavy) g.development.damaged.push(heavy.cellIndex)
  d.light = light.map(c => ({ cellIndex: c.cellIndex, slot: c.slot ?? 0, until: now + DAMAGE_CONTROL_MS,
    ...(c.installation ? { installation: true as const } : {}) }))
  d.last = { at: now, light: light.length, heavy: !!heavy }
  reconcileDamage(rt)
}

function available(rt: Runtime, id: string) {
  return Math.max(0, rt.host.available(id) - protectedStock(rt, id, 0))
}
export function takeRepair(rt: Runtime, bill: PlayerStationBill) {
  const d = rt.g.siege.damage, refund = { ...d.reserve }, topUp: Record<string, number> = {}
  for (const [id, n] of Object.entries(bill)) {
    const spent = Math.min(n, refund[id] ?? 0)
    if (n > spent) topUp[id] = n - spent
    if (refund[id] > spent) refund[id] -= spent
    else delete refund[id]
  }
  if (Object.entries(topUp).some(([id, n]) => available(rt, id) < n) || !rt.host.take(topUp)) return false
  rt.host.give(refund)
  delete d.reserve
  return true
}

function repair(rt: Runtime, cellIndex: number) {
  return stationDevelopmentCommand(rt.g.development, { ...rt.developmentHost, takeRepair: bill => takeRepair(rt, bill) },
    { kind: 'repair', cellIndex })
}
export function reconcileDamage(rt: Runtime): void {
  const { g } = rt, d = g.siege.damage
  if (d.light.length && d.light[0].until <= g.security.clockMs) d.light = []
  if (!d.reserve || !g.development.damaged.length || g.development.projects.some(p => p.kind === 'repair')) return
  const first = recoveryCells(g)[0]
  if (!first) return
  const spec = developmentSpec('repair', first.cellIndex, rt.developmentHost)
  if (spec && Object.entries(spec.bill).every(([id, count]) => (d.reserve![id] ?? 0) >= count)) repair(rt, first.cellIndex)
}
function timeLeft(rt: Runtime, job: Runtime['g']['development']['projects'][number]) {
  const base = workRemaining(job, job.durationMs, rt.factor(job.cellIndex!, 'repair'))
  return rt.g.development.batteries ? assistedRepairMs(base, job.cellIndex!, batteryView(rt)) : base
}
export function damageNext(rt: Runtime): number {
  const { g } = rt
  const job = g.development.projects.find(p => p.kind === 'repair' && !p.paused)
  const light = g.siege.damage.light[0]
  return Math.min(light ? Math.max(0, light.until - g.security.clockMs) : Infinity, job ? timeLeft(rt, job) : Infinity)
}

type Result = { ok: true } | { ok: false; reason: 'busy' | 'requirements' | 'supplies' | 'invalid-action' }
export function damageCommand(rt: Runtime, action: Record<string, unknown>): Result {
  const { g } = rt, d = g.siege.damage
  if (action.kind === 'damage-cancel') {
    if (!d.reserve) return { ok: false, reason: 'requirements' }
    rt.host.give(d.reserve)
    delete d.reserve
    return { ok: true }
  }
  if (action.kind === 'damage-authorize') {
    if (d.reserve) return { ok: false, reason: 'busy' }
    if (!g.station.built || !g.station.cells.length) return { ok: false, reason: 'requirements' }
    const bill = damageMaterials(g.station.cells.map(c => c.kind))
    if (Object.entries(bill).some(([id, count]) => available(rt, id) < count) || !rt.host.take(bill)) {
      return { ok: false, reason: 'supplies' }
    }
    d.reserve = bill
    reconcileDamage(rt)
    return { ok: true }
  }
  if (action.kind !== 'damage-repair' || typeof action.cellIndex !== 'number' || !Number.isInteger(action.cellIndex)) {
    return { ok: false, reason: 'invalid-action' }
  }
  const result = repair(rt, action.cellIndex)
  if (result.ok) return result
  return { ok: false, reason: result.reason === 'materials' ? 'supplies' : result.reason === 'busy' ? 'busy' : 'requirements' }
}

export function damageView(rt: Runtime) {
  const { g } = rt, d: StationDamage = g.siege.damage
  const rows = (bill: PlayerStationBill) => Object.entries(bill).map(([id, required]) => {
    const stock = available(rt, id), reserved = d.reserve?.[id] ?? 0
    return { id, required, stock, reserved, missing: Math.max(0, required - stock - reserved) }
  })
  const active = g.development.projects.find(p => p.kind === 'repair')
  const heavy = recoveryCells(g).map(({ cellIndex, kind }) => {
    const spec = developmentSpec('repair', cellIndex, rt.developmentHost)!
    const job = g.development.projects.find(p => p.kind === 'repair' && p.cellIndex === cellIndex)
    return { cellIndex, kind, level: stationSlots(g.development, cellIndex), essential: essentialFacility(kind),
      materials: rows(spec.bill), staffed: !!spec.engineers, busy: !!active && !job, repairing: !!job, paused: !!job?.paused,
      remainingMs: job ? timeLeft(rt, job) : workRemaining({ progressMs: 0 }, spec.durationMs, rt.factor(cellIndex, 'repair')) }
  })
  const light = d.light.map(l => ({ ...l, remainingMs: Math.max(0, l.until - g.security.clockMs),
    kind: g.station.cells.find(c => c.cellIndex === l.cellIndex)!.kind, level: stationSlots(g.development, l.cellIndex) }))
  const reserve = rows(d.reserve ?? damageMaterials(g.station.cells.map(c => c.kind)))
  return { light, heavy, reserve, authorized: !!d.reserve, shelter: damageBlocking(rt) && !rt.ready(),
    last: d.last && { ...d.last }, blocking: damageBlocking(rt) }
}

import { academyJobs, stationAcademyBlock } from './academy'
import { crewBusyPeople } from './crew'
import { developmentPower, stationSlots } from './development'
import { refitConflict } from './dockRefit'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { industryComplete } from './industryLines'
import { stationMiningBlock } from './mining'
import { stationProsperity } from './prosperity'
import { scienceTiming } from './research'
import { PLAYER_FACILITIES } from './rules'
import { playerStationPower } from './runtime'
import { damageHeld } from './siegeDamageModel'
import { missingPeople } from './siegeRescueModel'
import { stationTrainingJobs, stationTrainingNextEventMs } from './training'
import { workshopHolds } from './workshopReserve'
import { populationWorkUnits } from './populationLedger'

export function populationServices(rt: Runtime) {
  return {
    prosperity: () => stationProsperity(rt),
    workforce: () => populationWork(rt),
    stockHolds: () => workshopHolds(rt, 'reception'),
  }
}

function factoryCapacity(rt: Runtime, power: ReturnType<typeof playerStationPower>) {
  const { g } = rt
  const requests = rt.host.workingCells?.() ?? []
  let spare = Math.max(0, power.supply - power.runningDemand - power.constructionRequested)
  const ready = g.frontier.disruption?.service !== 'industry' && rt.ready()
  return g.station.cells.flatMap(({ kind, cellIndex }) => {
    if (kind !== 'refinery' && kind !== 'manufacturing') return []
    const level = stationSlots(g.development, cellIndex)
    const line = kind === 'refinery' ? g.refining : g.manufacturing
    const host = kind === 'refinery' ? rt.refiningHost : rt.manufacturingHost
    const online = ready && power.onlineCells.has(cellIndex) && host.facilityAvailable(cellIndex)
    const active = online ? requests.filter(cell => cell === cellIndex).length : 0
    const { workPower, power: idle } = PLAYER_FACILITIES[kind]
    let open = 0
    for (let slot = 0; online && slot < level; slot++) {
      if (damageHeld(g, cellIndex, slot) || host.manualHandover?.(cellIndex, slot)
        || line.runs.some(r => r.cellIndex === cellIndex && (r.slot ?? 0) === slot && !industryComplete(r)
          && (r.personIndex !== undefined || r.waitingFor !== undefined))) continue
      open += level - (g.workshop?.lanes.filter(l => l.seat?.cellIndex === cellIndex && l.seat.slot === slot).length ?? 0)
    }
    const credit = active ? 0 : idle
    const extra = Math.min(open, Math.floor((spare + credit) / workPower!))
    if (extra) spare -= extra * workPower! - credit
    return [{ kind, cellIndex, installed: level * level, active, powered: active + extra }]
  })
}

export function populationWork(rt: Runtime) {
  const { g } = rt
  const power = playerStationPower(g.station, g.station.projects, rt.host)
  const crew = new Set(crewBusyPeople(g.crew)), absent = new Set(missingPeople(g))
  const active = new Set<number>(), rotation = new Set<number>()
  const training = new Set<number>(), construction = new Set<number>(), research = new Set<number>()
  const production = new Set<number>(), mining = new Set<number>()
  const mark = (set: Set<number>, index: number) => { set.add(index); active.add(index) }
  for (const p of g.station.projects) if (p.engineerIndex !== undefined && power.powered.has(p)) mark(construction, p.engineerIndex)
  for (const i of developmentPower(g.development, rt.developmentHost).running)
    for (const id of g.development.projects[i].engineerIndices) mark(construction, id)
  if (Number.isFinite(stationTrainingNextEventMs(g.training, rt.trainingHost)))
    for (const job of stationTrainingJobs(g.training)) if (!job.paused) mark(training, job.personIndex)
  for (const job of academyJobs(g.academy)) if (!stationAcademyBlock(g.academy, rt.academyHost, job)) mark(training, job.personIndex)
  for (const post of g.field?.posts ?? []) mark(research, post.personIndex)
  if (g.research.assignment || g.research.parallel || g.research.parallels?.length) {
    for (const row of scienceTiming(g.research, rt.researchHost).seats) if (!row.block) mark(research, row.seat.personIndex)
  }
  for (const run of g.dock?.runs ?? []) {
    if (run.paused || g.frontier.disruption?.service === 'berth' || !rt.ready() || !power.onlineCells.has(run.cellIndex)
      || damageHeld(g, run.cellIndex, run.slot) || run.kind === 'refit' && refitConflict(rt, run)
      || run.people.some(id => !rt.personFree(id, 'dock'))) continue
    for (const id of run.people) mark(production, id)
  }
  for (const run of g.mining.runs) {
    if (!stationMiningBlock(run, rt.miningHost)) mark(mining, run.personIndex)
    if (run.replacement !== undefined) rotation.add(run.replacement)
  }
  for (const p of g.population.handovers ?? []) rotation.add(p.personIndex)
  for (const run of [...rt.refiningView().runs, ...rt.manufacturingView().runs]) {
    if (run.waitingFor !== undefined) rotation.add(run.waitingFor)
    if (!run.blocked && run.personIndex !== undefined && g.frontier.disruption?.service !== 'industry') mark(production, run.personIndex)
  }
  for (const lane of g.workshop?.lanes ?? []) if (lane.seat) mark(production, lane.seat.personIndex)
  const counts = { working: 0, crew: 0, standby: 0, rotation: 0, unused: 0, held: 0 }
  g.population.people.forEach((person, i) => {
    if (person.status !== 'resident' || absent.has(i)) return
    if (crew.has(i)) counts.crew++
    else if (active.has(i)) counts.working++
    else if (!rt.personFree(i, 'jobs')) counts.held++
    else if (rotation.has(i)) counts.rotation++
    else if (g.training.qualifications[i] === 'engineer') counts.standby++
    else counts.unused++
  })
  const units = populationWorkUnits(g.population, g.training.qualifications, {
    crew, training, construction, research, production, mining, rotation,
    held: new Set([...g.population.people.keys()].filter(index => !active.has(index) && !rotation.has(index) && !rt.personFree(index, 'jobs'))),
  }, absent)
  return { counts, factories: factoryCapacity(rt, power), units }
}

import { cleanWorkshop } from './workshop'
import { cleanField, validateFieldLinks } from './fieldSave'
import { SCIENCE_CATALOG, isMastery } from './scienceCatalog'
import { HOUR } from './masteryRate'
import { cleanContract } from './contract'
import { cleanResidentOrders } from './residentOrders'
import { validateStationChronicle } from './chronicleSave'
import { associationShip, cleanAssociation } from './associationModel'
import { newSiege, cleanSiege } from './siegeSave'
import { cleanFrontier, newFrontier } from './frontierSave'
import { cleanTrade } from './trade'
import { checkRefitFleet,cleanDock,dockShips,dockWorking,quarantineRefit } from './dockModel'
import { STATION_SOURCE_SIZE } from './stationLimits'
import { cleanBuildingPlan,installedSeats,replaceable,researchGate } from './buildingPlan'
import { stationSlots } from './development'
import { academyJobs } from './academy'
import { stationCourseLoad, stationTrainingJobs } from './training'
import { validateStationJobs } from './residentJobs'
import { STATION_SECURITY_MIN_ESCORT_MS } from './security'
import { STATION_ADVANCED_RESEARCH } from './research'
import { PLAYER_STATION_SHIP_STOCK_MAX, type PlayerStationGame } from './gameTypes'
import type { PlayerFacilityKind } from './types'
import { createPlayerStation } from './runtime'
import { cleanPlayerStation } from './save'
import { createStationPopulation, POPULATION_REVIVAL_BILL, POPULATION_SOURCE_COUNT, POPULATION_LOCAL_TRAVEL_MS } from './population'
import { cleanStationPopulation } from './populationSave'
import { cleanStationTraining, createStationTraining } from './training'
import { cleanStationRefining, createStationRefining } from './refining'
import { cleanStationMining, createStationMining, recoverStationMining, type StationMiningRecovery } from './mining'
import { cleanStationResearch, createStationResearch, repairResearchOrder, researchCompleted, researchParallelLines, STATION_RESEARCH_CATALOG } from './research'
import { cleanStationDevelopment, createStationDevelopment } from './development'
import { cleanStationAcademy, createStationAcademy } from './academy'
import { cleanStationManufacturing, createStationManufacturing } from './manufacturing'
import { cleanStationCrew, createStationCrew } from './crew'
import { cleanStationSecurity, createStationSecurity } from './security'
import { cleanStationMiningRoutes, createStationMiningRoutes } from './miningRoutes'
import { stationGoalProved, cleanStationCampaign, createStationCampaign } from './campaign'
import { PLAYER_STATION_BODY_BILL } from './rules'

const invalid = (reason: string): never => { throw new Error(`Invalid player station game snapshot: ${reason}`) }
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
const identity = (id: string): boolean => /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(id) && !['constructor', 'prototype'].includes(id)
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return invalid('object')
  return value as Record<string, unknown>
}
function fields(value: unknown, allowed: string): Record<string, unknown> {
  const raw = record(value)
  if (Object.keys(raw).some(key => !allowed.split(' ').includes(key))) return invalid('unexpected field')
  return raw
}
// 子模块清洗器是字段单源；正式复合档不静默丢弃额外预览账或稀疏数组。
function knownFields(value: unknown, cleaned: unknown): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    if (!Array.isArray(cleaned) || value.length !== cleaned.length || Object.keys(value).length !== value.length) return invalid('array shape')
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(value, index)) return invalid('sparse array')
      knownFields(value[index], cleaned[index])
    }
    return
  }
  const raw = record(value), target = record(cleaned)
  for (const [key, entry] of Object.entries(raw)) {
    if (!Object.hasOwn(target, key)) {
      if (entry === undefined) continue
      return invalid('unexpected nested field')
    }
    knownFields(entry, target[key])
  }
}

/** 只初始化未发现、未建成的运行账，不创建舰船、库存或已复苏人口。 */
export function createPlayerStationGame(): PlayerStationGame {
  return { version: 2, scienceVersion: 1, recoveryVersion: 1, workshopVersion: 1, discovered: false, active: false, station: createPlayerStation(), population: createStationPopulation(STATION_SOURCE_SIZE),
    training: createStationTraining(STATION_SOURCE_SIZE), refining: createStationRefining(), mining: createStationMining(), research: createStationResearch(),
    development: createStationDevelopment(), academy: createStationAcademy(), manufacturing: createStationManufacturing(),
    crew: createStationCrew(), security: createStationSecurity(), miningRoutes: createStationMiningRoutes(), frontier: newFrontier(), siege:newSiege(), campaign: createStationCampaign(), shipLocks: {},
    rewardedReportId: 0, guardServiceMs: 0,
    history: { refiningPeak: 0, manufacturingPeak: 0, crewGrowthPeak: 0, escortsReturned: 0, defensesWon: 0 } }
}

/** 无内容上下文的真实舰队交叉检查；不创建替身船，也不修剪冲突任务。 */
export function validatePlayerStationFleet(game: PlayerStationGame, fleet: Readonly<Record<string, unknown>>, mainId: string, foreignBusyIds: ReadonlySet<string>): void {
  checkRefitFleet(game, fleet, mainId, foreignBusyIds)
  const ids = new Set([...Object.keys(game.shipLocks), ...(game.stationShips ?? []), ...game.crew.teams.flatMap(team => team.shipId ? [team.shipId] : []), ...game.mining.runs.map(run => run.shipId),
    ...(game.population.plan ? [game.population.plan.shipId] : []), ...(game.population.trip ? [game.population.trip.shipId] : []),
    ...(game.delivery ? [game.delivery.shipId] : []), ...(game.security.guard?.shipIds ?? []), ...(game.security.mission?.shipIds ?? []),...(game.security.mission2?.shipIds ?? [])])
  for (const id of ids) {
    if (!identity(id) || !Object.hasOwn(fleet, id)) return invalid('fleet reference')
    record(fleet[id])
    if (game.shipLocks[id] && (id === mainId || foreignBusyIds.has(id))) return invalid('foreign ship conflict')
  }
}

/** 缺字段保留旧档语义；字段存在时任一坏账拒绝整档，不清空已投入资产。 */
export interface PlayerStationRecovery { mining: StationMiningRecovery[] }
export function cleanPlayerStationGame(value: unknown, recovery?: PlayerStationRecovery): PlayerStationGame | undefined {
  if (value === undefined) return undefined
  const raw = fields(value, 'version discovered active station population training refining mining research development academy manufacturing crew security miningRoutes campaign shipLocks sourceShips stationShips delivery bodyFlights rewardedReportId guardServiceMs history plan trade dock association frontier siege workshopVersion workshop orders contract scienceVersion recoveryVersion field')
  if (raw.recoveryVersion !== undefined && raw.recoveryVersion !== 1) return invalid('recovery version')
  if(raw.scienceVersion!==undefined && raw.scienceVersion!==1 || raw.field!==undefined && raw.scienceVersion!==1)return invalid('science version')
  if (raw.workshopVersion !== undefined && raw.workshopVersion !== 1
    || (raw.orders !== undefined || raw.contract !== undefined || raw.workshop !== undefined)
      && (raw.workshopVersion !== 1 || raw.version !== 2 || !raw.active)) return invalid('workshop version')
  if (raw.version !== 1 && raw.version !== 2 || typeof raw.discovered !== 'boolean' || typeof raw.active !== 'boolean' || raw.active && !raw.discovered) return invalid('version/discovery')
  const developmentRaw = fields(raw.development, 'version costVersion expanded levels damaged projects outer layout batteries')
  const station = cleanPlayerStation(raw.station, developmentRaw.outer === true ? 25 : developmentRaw.expanded === true ? 16 : 9)
  const count=raw.version===1?POPULATION_SOURCE_COUNT:STATION_SOURCE_SIZE
  const population = cleanStationPopulation(raw.population,count,raw.recoveryVersion===1 && raw.version===2 && raw.active)
  if((record(raw.population).people as unknown[]).length!==count || (record(raw.training).qualifications as unknown[])?.length!==count) return invalid('population size')
  const residents = population.people.flatMap((person, index) => person.status === 'resident' ? [index] : [])
  const training = cleanStationTraining(raw.training, residents,count)
  const research = cleanStationResearch(raw.research, true)
  const facility = (index: number) => station.cells.find(cell => cell.cellIndex === index)?.kind
  const engineers = residents.filter(index => training.qualifications[index] === 'engineer')
  const development = cleanStationDevelopment(developmentRaw, {
    built: () => station.built, facility, engineers: () => engineers, technology: id => researchCompleted(research, id),
    ready: () => false, availablePower: () => 0, engineeringLevel: () => 0, available: () => 0, take: () => false, give: () => {},
  })
  // 这里只提供结构绑定，真实船体准入、地点和课程标签由 gameRuntime 的 ctx 再校验。
  const academy=cleanStationAcademy(raw.academy)
  const seats=installedSeats(station,development,academy)
  const crew = cleanStationCrew(raw.crew, {
    seats:()=>seats, professional:()=>researchCompleted(research,'station-simulation'),
    residents: () => residents, personAvailable: index => residents.includes(index),
    ship: id => identity(id) ? { tier: 1, available: false, home: true, trainingTags: ['fire-control', 'damage-control', 'drones','maneuver','electronic','formation'] } : undefined,
    claimShip: () => false, releaseShip: () => {}, ready: () => false, trainingReady: () => false, teamAvailable: () => false,
  })
  const security = cleanStationSecurity(raw.security, { team: id => {
    const team = crew.teams.find(team => team.id === id)
    return team?.shipId ? { shipId: team.shipId, available: false,memberIds:team.members } : undefined
  } },raw.version)
  if(raw.frontier===undefined||raw.version===1)for(const m of [security.mission,security.mission2]){
    if(m&&!m.onWatch&&m.phase!=='returning'&&(m.kind==='escort'||m.phase==='operation'))m.oldOrder=true
  }
  const history = fields(raw.history, 'refiningPeak manufacturingPeak crewGrowthPeak escortsReturned defensesWon')
  const historyKeys = ['refiningPeak', 'manufacturingPeak', 'crewGrowthPeak', 'escortsReturned', 'defensesWon'] as const
  if (!historyKeys.every(key => integer(history[key])) || !integer(raw.rewardedReportId) || raw.rewardedReportId !== security.sequence
    || !integer(raw.guardServiceMs, security.clockMs) || crew.clockMs !== security.clockMs || crew.clockMs > station.clockMs) return invalid('time/report ledger')
  const state: PlayerStationGame = { version: 2, scienceVersion: 1, recoveryVersion: 1, workshopVersion: 1, discovered: raw.discovered, active: raw.active, station, population, training, research, development,
    refining: cleanStationRefining(raw.refining), mining: (() => {
      try { return cleanStationMining(raw.mining, count, true) }
      catch (error) {
        if (!recovery || raw.mining === undefined) throw error
        const repaired = recoverStationMining(raw.mining, count)
        recovery.mining.push(...repaired.recovered)
        return repaired.state
      }
    })(), academy,
    manufacturing: cleanStationManufacturing(raw.manufacturing), crew, security, miningRoutes: cleanStationMiningRoutes(raw.miningRoutes), frontier: cleanFrontier(raw.frontier, security), siege:newSiege(), campaign: cleanStationCampaign(raw.campaign), shipLocks: {},
    rewardedReportId: raw.rewardedReportId, guardServiceMs: raw.guardServiceMs,
    history: Object.fromEntries(historyKeys.map(key => [key, history[key]])) as PlayerStationGame['history'] }

  if(raw.plan!==undefined)state.plan=cleanBuildingPlan(raw.plan,state)
  if(raw.dock!==undefined)state.dock=cleanDock(raw.dock,state)
  if(raw.association!==undefined)state.association=cleanAssociation(raw.association,state)
  if(raw.trade!==undefined)state.trade=cleanTrade(raw.trade,state)
  if (raw.bodyFlights !== undefined) {
    if (!state.active || !Array.isArray(raw.bodyFlights) || !raw.bodyFlights.length) return invalid('body flights')
    const inbound: Record<string, number> = {}
    state.bodyFlights = raw.bodyFlights.map(value => {
      const leg = fields(value, 'shipId phase cargo progressMs durationMs cancelled')
      const { shipId, phase, durationMs, progressMs, cancelled } = leg
      if (typeof shipId !== 'string' || !identity(shipId) || phase !== 'outbound' && phase !== 'return' && phase !== 'legacy'
        || !integer(durationMs, 8 * 24 * 60 * 60_000) || !durationMs || !integer(progressMs, durationMs - 1)
        || progressMs > station.clockMs || cancelled !== undefined && (cancelled !== true || phase === 'return')) return invalid('body flight')
      const cargo: Record<string, number> = {}
      for (const [id, n] of Object.entries(record(leg.cargo))) {
        if (!Object.hasOwn(PLAYER_STATION_BODY_BILL, id) || !integer(n, PLAYER_STATION_BODY_BILL[id]) || !n) return invalid('body cargo')
        cargo[id] = n
        if (phase !== 'return' && !cancelled) {
          inbound[id] = (inbound[id] ?? 0) + n
          if (inbound[id] > PLAYER_STATION_BODY_BILL[id]) return invalid('body cargo total')
        }
      }
      if (phase !== 'return' && !Object.keys(cargo).length) return invalid('empty body cargo')
      return { shipId, phase, durationMs, progressMs, cargo, ...(cancelled ? { cancelled: true as const } : {}) }
    })
  }
  if (raw.delivery !== undefined) {
    const delivery = fields(raw.delivery, 'shipId target cargo progressMs durationMs')
    if (typeof delivery.shipId !== 'string' || !identity(delivery.shipId) || !['body', 'source', 'recovery', 'return'].includes(String(delivery.target))
      || !integer(delivery.durationMs, 8 * 24 * 60 * 60_000) || delivery.durationMs < 1
      || !integer(delivery.progressMs, delivery.durationMs - 1) || delivery.progressMs > station.clockMs) return invalid('delivery time/target')
    const maxima = delivery.target === 'source' ? POPULATION_REVIVAL_BILL : PLAYER_STATION_BODY_BILL
    const cargo: Record<string, number> = {}
    for (const [id, n] of Object.entries(record(delivery.cargo))) {
      const maximum = delivery.target === 'recovery' ? Number.MAX_SAFE_INTEGER : maxima[id] * (delivery.target === 'source' ? count : 1)
      if (!Object.hasOwn(maxima, id) || !integer(n, maximum) || n < 1) return invalid('delivery cargo')
      cargo[id] = n
    }
    if ((Object.keys(cargo).length === 0) !== (delivery.target === 'return') || !state.discovered || !state.active
      || (delivery.target === 'source' || delivery.target === 'return') && !station.built
      || delivery.target === 'return' && delivery.durationMs !== POPULATION_LOCAL_TRAVEL_MS) return invalid('delivery discovery/cargo')
    state.delivery = { shipId: delivery.shipId, target: delivery.target as NonNullable<PlayerStationGame['delivery']>['target'], cargo, progressMs: delivery.progressMs, durationMs: delivery.durationMs }
  }

  const people = new Set<number>()
  function person(index: number | undefined, qualification?: 'engineer' | 'researcher' | null): void {
    if (index === undefined) return
    if (!residents.includes(index) || people.has(index) || qualification !== undefined && training.qualifications[index] !== qualification) return invalid('person/qualification conflict')
    people.add(index)
  }
  function cell(index: number, kind: PlayerFacilityKind): void {
    if (facility(index) !== kind) return invalid('facility assignment')
  }
  for (const job of stationTrainingJobs(training)) person(job.personIndex,job.from??null)
  for(const i of dockWorking(state))person(i)
  const trainingSeats = new Set<string>()
  for (const job of stationTrainingJobs(training)) if(job.cellIndex!==undefined) {
    cell(job.cellIndex,'service')
    if((job.slot ?? 0) >= stationSlots(development,job.cellIndex) || trainingSeats.has(`${job.cellIndex}.${job.slot ?? 0}`)) return invalid('training seat')
    trainingSeats.add(`${job.cellIndex}.${job.slot ?? 0}`)
  }
  for (const project of station.projects) person(project.engineerIndex, 'engineer')
  for (const project of development.projects) for (const index of project.engineerIndices) person(index, 'engineer')
  for (const run of state.refining.runs) { cell(run.cellIndex, 'refinery'); person(run.personIndex); if((run.slot??0)>=stationSlots(development,run.cellIndex)) return invalid('slot') }
  for (const run of state.manufacturing.runs) { cell(run.cellIndex, 'manufacturing'); person(run.personIndex); if((run.slot??0)>=stationSlots(development,run.cellIndex)) return invalid('slot') }
  for (const run of state.mining.runs) person(run.personIndex)
  if (research.assignment) { cell(research.assignment.cellIndex, 'research'); person(research.assignment.personIndex, 'researcher') }
  const researchSeats = new Set<string>()
  if (research.assignment) researchSeats.add(`${research.assignment.cellIndex}.0`)
  for(const task of researchParallelLines(research)){
    cell(task.cellIndex,'research')
    person(task.personIndex,'researcher')
    if((task.slot ?? 1)>=stationSlots(development,task.cellIndex) || researchSeats.has(`${task.cellIndex}.${task.slot ?? 1}`))return invalid('research seat')
    researchSeats.add(`${task.cellIndex}.${task.slot ?? 1}`)
  }
  for(const job of academyJobs(academy)){
    cell(job.cellIndex,'training');person(job.personIndex,null)
    if(!seats.some(s=>s.cellIndex===job.cellIndex&&s.slot===(job.seatIndex??0)))return invalid('academy seat')
  }
  // 工程师和科研人员现在允许直接编入舰员团队，舰员归属本身不清除资格。
  for (const team of crew.teams) for (const index of team.members) person(index)
  if(stationCourseLoad(training)+academyJobs(academy).length+crew.teams.reduce((n,t)=>n+t.members.length,0)>count) return invalid('training seat')
  validateStationJobs(state)
  for(const project of station.projects) if(project.replace && !replaceable(state,project.cellIndex!))return invalid('occupied replacement')
  if(research.program){
    if(raw.scienceVersion!==1||!station.built||!state.active)return invalid('research authorizations')
    for(const id of Object.keys(research.program.drugMs))if(!population.people[+id]||population.people[+id].status==='dormant')return invalid('research dose')
  }
  for(const def of SCIENCE_CATALOG){
    const progress=def.id===research.projectId?research:research.archives[def.id]
    if(!progress)continue
    if((progress.progressMs||progress.remainder)&&!researchGate(state,def.id))return invalid('science milestones')
    if(raw.scienceVersion!==1||!station.built||!state.active||!development.expanded&&(!isMastery(def.id)||progress.progressMs>12*HOUR))return invalid('science stage')
  }
  for(const p of STATION_ADVANCED_RESEARCH){
    const progress=p.id===research.projectId?research:research.archives[p.id]
    if((progress?.progressMs||progress?.remainder||researchParallelLines(research).some(line=>line.projectId===p.id))&&!researchGate(state,p.id))return invalid('research milestones')
  }

  for (const entry of [...station.cells, ...station.projects]) {
    if (['manufacturing', 'training', 'warning','shipyard','berth'].includes(entry.kind) && !researchCompleted(research, `station-${entry.kind}`)) return invalid('facility technology')
  }
  if (development.expanded && !researchCompleted(research, 'station-expansion-1')
    || Object.keys(development.levels).some(index => ['power','life-support'].includes(facility(Number(index))!) && !researchCompleted(research, facility(Number(index)) === 'power' ? 'station-power-2' : 'station-life-2'))) return invalid('development technology')
  if (!station.built && (population.plan || population.people.some(person => person.status !== 'dormant') || Object.keys(population.sourceMaterials).length
    || development.expanded || Object.keys(development.levels).length || development.damaged.length || development.projects.length
    || STATION_RESEARCH_CATALOG.some(project => researchCompleted(research, project.id)) || research.progressMs > 0
    || Object.values(research.archives).some(progress => progress.progressMs > 0))) return invalid('unbuilt station progress')
  if (!state.discovered && (station.built || station.bodyApproved || station.project || station.clockMs > 0
    || Object.keys(station.recoveryMaterials).length || population.plan || Object.keys(population.sourceMaterials).length)) return invalid('undiscovered station progress')

  const expected = new Map<string, PlayerStationGame['shipLocks'][string]>()
  function claim(id: string, kind: PlayerStationGame['shipLocks'][string]): void {
    if (!identity(id) || expected.has(id)) return invalid('ship conflict')
    expected.set(id, kind)
  }
  if (raw.sourceShips !== undefined) {
    if (!Array.isArray(raw.sourceShips) || raw.sourceShips.length < 1 || raw.sourceShips.length > 64
      || !state.active || !station.built || new Set(raw.sourceShips).size !== raw.sourceShips.length) return invalid('source ships')
    state.sourceShips = raw.sourceShips.map(id => {
      if (!identity(id)) return invalid('source ship identity')
      claim(id, 'population'); return id
    })
  }
  if (raw.stationShips !== undefined) {
    if (!Array.isArray(raw.stationShips) || raw.stationShips.length > PLAYER_STATION_SHIP_STOCK_MAX || !state.active || !station.built
      || new Set(raw.stationShips).size !== raw.stationShips.length) return invalid('station ships')
    state.stationShips = raw.stationShips.map(id => {
      if (!identity(id)) return invalid('station ship identity')
      return id
    })
  }
  if (population.trip) claim(population.trip.shipId, 'population')
  if (state.delivery) claim(state.delivery.shipId, 'population')
  for (const leg of state.bodyFlights ?? []) claim(leg.shipId, 'population')
  for (const run of state.mining.runs) claim(run.shipId, 'mining')
  for (const team of crew.teams) {
    const duty = security.guard?.teamIds.includes(team.id) ? 'guard' : security.mission?.teamIds.includes(team.id) || security.mission2?.teamIds.includes(team.id) ? 'mission' : undefined
    if (duty ? team.activity !== duty : team.activity === 'guard' || team.activity === 'mission') return invalid('crew/security duty')
    if (team.activity === 'training' || duty) {
      if (!team.shipId) return invalid('unbound active crew')
      claim(team.shipId, duty ? 'security' : 'training')
    }
  }
  const locks = record(raw.shipLocks)
  for (const run of state.dock?.runs ?? []) {
    if (run.kind === 'refit' && locks[run.shipId] !== 'dock') quarantineRefit(state, run)
  }
  for(const id of dockShips(state))claim(id,'dock')
  if(state.trade?.leg && !state.trade.pickup)claim(state.trade.shipId,'trade')
  const courier = associationShip(state)
  if(courier) claim(courier,'trade')
  const releasedMining = new Set(recovery?.mining.flatMap(entry => entry.shipId ? [entry.shipId] : []))
  const lockEntries = Object.entries(locks).filter(([id, kind]) => !(kind === 'mining' && releasedMining.has(id)))
  if (lockEntries.length !== expected.size || [...expected].some(([id, kind]) => !Object.hasOwn(locks, id) || locks[id] !== kind)) return invalid('ship lock ledger')
  for (const [id, kind] of expected) state.shipLocks[id] = kind

  state.siege=cleanSiege(raw.siege,state)
  if (raw.orders !== undefined) state.orders = cleanResidentOrders(raw.orders, state)
  if(state.orders?.supply&&raw.scienceVersion!==1)return invalid('science supply')
  if (raw.contract !== undefined) state.contract = cleanContract(raw.contract, state)
  if(raw.field!==undefined){
    state.field=cleanField(raw.field,state,raw.recoveryVersion===1)
    for (const post of state.field.posts)person(post.personIndex,'researcher')
  }else validateFieldLinks(state)
  if (raw.workshop !== undefined) state.workshop = cleanWorkshop(raw.workshop, state, person)
  const h = state.history
  if (h.crewGrowthPeak > 72 || h.crewGrowthPeak > 0 && crew.sequence === 0
    || h.escortsReturned > Math.floor(security.exposure / STATION_SECURITY_MIN_ESCORT_MS) || h.defensesWon > security.sequence
    || crew.teams.some(team => team.growth > h.crewGrowthPeak) || state.refining.runs.some(run => run.batchesDone > h.refiningPeak)
    || state.manufacturing.runs.some(run => run.batchesDone > h.manufacturingPeak)) return invalid('history ledger')
  if (state.campaign.achieved.some(goal => !stationGoalProved(state,goal))) return invalid('campaign proof')
  validateStationChronicle(state)
  knownFields(raw, state)
  if (state.delivery?.target === 'body') {
    if (state.bodyFlights) return invalid('mixed body manifests')
    const { shipId, cargo, progressMs, durationMs } = state.delivery
    state.bodyFlights = [{ shipId, cargo, progressMs, durationMs, phase: 'legacy' }]
    delete state.delivery
  }
  repairResearchOrder(research)
  if(raw.version===1){
    while(population.people.length<STATION_SOURCE_SIZE)population.people.push({status:'dormant',receiveMs:0})
    while(training.qualifications.length<STATION_SOURCE_SIZE) training.qualifications.push(null)
  }
  return state
}

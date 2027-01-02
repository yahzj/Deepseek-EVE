import { advanceContract, contractCommand, contractNext, reconcileContract } from './contract'
import { residentOrdersCommand, validateResidentOrders } from './residentOrders'
import { advanceWorkshop, assignWorkshop, releaseWorkshop, workshopNext, workshopSpeed } from './workshop'
import { recordWorkshopGoods } from './chronicle'
import { associationOutput, interruptAssociation, reconcileAssociation } from './association'
import { associationSailing } from './associationModel'
import { stationProsperity } from './prosperity'
import { flightHeld, missionHeld, frontierBusy } from './frontierRoutes'
import { siegeNext, reconcileSiege, siegeCommand } from './siegeHost'
import { outsideBlocked } from './siegePort'
import { siegeAssignment } from './siegeFleet'
import { damageHeld } from './siegeDamageModel'
import { takeRepair } from './siegeDamage'
import { missingPeople } from './siegeRescueModel'
import { frontierNext, frontierReport, reconcileFrontier } from './frontier'
import { tradeCommand, tradeNext, advanceTrade, validateTrade } from './trade'
import { dockCommand, dockNext, advanceDock, validateDock, reconcileDock } from './dock'
import { advanceBattery, batteryReception } from './stationBattery'
import { advanceField, assignField, releaseField, fieldNext, fieldCommand, fieldTutored } from './fieldService'
import { scienceHost, reconcileScience, prepareOffline } from './scienceRuntime'
import { releaseResearchSupply } from './researchSupply'
import { offlineCapMsOf } from '../offlineCap'
import { workRate } from '../workRate'
import { dockWorking, dockRequests } from './dockModel'
import { workFactor,stationShape,type StationWork } from './adjacency'
import { replaceable,installedSeats,researchGate,buildingPlanCommand,reconcileBuildingPlan } from './buildingPlan'
import { resumeWorks } from './plannedWorks'
import { createStationChronicle } from './chronicle'
import { handoverTransfer, recordWatch, interruptWatch } from './handover'
import { maxLevel,stationSlots } from './development'
import { stationJobFactor } from './facilityEfficiency'
import { stationAcademyView,academyJobs } from './academy'
import { stationCourseLoad, stationTrainingJobs } from './training'
import { stationCrewSeats,reconcileStationCrew,crewRecruitmentLimit } from './crew'
import { stationSecurityBudget,validateStationSecurityFleets } from './gameShips'
import { stationManufacturingInventory,stationManufacturingItems,validStationRefiningRun,validStationManufacturingRun } from './gameRecipes'
import { reconcileStationRefining, stationRefiningRequests } from './refining'
import { reconcileStationManufacturing, stationManufacturingRequests } from './manufacturing'
import { shiftPhases } from './industryLines'
import type { GameState } from '../state'
import type { SimContext } from '../types'
import { shipDisplayName } from '../instances'
import { cargoCapacityM3Of, cargoUsedM3Of } from '../inventory'
import { shortestTravelMinutes, travelLegMs } from '../travel'
import { createPlayerStationGame, validatePlayerStationFleet } from './gameSave'
import { ancientStationDiscovered, stationMapComplete } from './discovery'
import { setSupplyPlans, stopSupplies, supplyPlans } from './supply'
import { bodyIncoming } from './bodyCargo'
import { advanceBodyShips, bodyArrivalMs, dispatchBodyShips } from './bodyFlights'
import { returnBodyFleet, startBodyFleet, stopBodyFleet } from './bodyFleet'
import type { PlayerStationGame } from './gameTypes'
import type { PlayerStationHost, PlayerStationAction, PlayerStationBill, PlayerStationRemoveReason } from './types'
import { PLAYER_STATION_GALAXY_ID } from './rules'
import { playerStationBill, playerStationCommand, playerStationView, playerStationPower, playerStationNextEventMs, advancePlayerStation, reconcilePlayerStation, takePlayerStationRecovery } from './runtime'
import { stationPopulationCommand, stationPopulationView, stationPopulationNextEventMs, advanceStationPopulation, reconcileStationPopulation, POPULATION_LOCAL_TRAVEL_MS } from './population'
import { sourceDeliveryRows } from './populationGoal'
import type { PopulationHost, PopulationAction } from './populationTypes'
import { populationServices } from './populationWork'
import { stationTrainingCommand, stationTrainingView, stationTrainingNextEventMs, advanceStationTraining, reconcileStationTraining } from './training'
import type { StationTrainingHost, StationTrainingAction } from './training'
import { stationRefiningCommand, stationRefiningView, stationRefiningNextEventMs, advanceStationRefining } from './refining'
import type { StationRefiningHost, StationRefiningAction } from './refining'
import { stationMiningCommand, stationMiningView, stationMiningNextEventMs, advanceStationMining } from './mining'
import type { StationMiningHost, StationMiningAction } from './mining'
import { advanceStationMiningRoutes, clearStationMiningRoute, configureStationMiningRoutePatrol, disableStationMiningRoutePatrol, ensureStationMiningRoutes, resumeStationMiningRoutePatrol, stationMiningRouteCanClear, stationMiningRouteKnown, stationMiningRouteOpen, stationMiningRoutePatrolFailed, stationMiningRoutePatrolled, stationMiningRoutesNextEventMs, stationMiningRoutesView } from './miningRoutes'
import type { StationMiningRoutePatrolAction } from './miningRoutes'
import { stationResearchCommand, stationResearchView, stationResearchNextEventMs, researchCompleted, type StationResearchHost, type StationResearchAction } from './research'
import { advanceReportedResearch } from './scienceOffline'
import { stationDevelopmentCommand, stationDevelopmentNextEventMs, advanceStationDevelopment, developmentPower, developmentSpec, developmentBill } from './development'
import type { StationDevelopmentHost, DevelopmentAction } from './development'
import { stationAcademyCommand, stationAcademyBlock, stationAcademyNextEventMs, advanceStationAcademy } from './academy'
import type { StationAcademyHost, StationAcademyAction } from './academy'
import { stationManufacturingCommand, stationManufacturingView, stationManufacturingNextEventMs, advanceStationManufacturing } from './manufacturing'
import type { StationManufacturingHost, StationManufacturingAction } from './manufacturing'
import { stationCrewCommand, stationCrewView, stationCrewSeatTeam, stationCrewNextEventMs, advanceStationCrew, crewBusyPeople, crewTeamBonuses, markCrewDuty, applyCrewReport } from './crew'
import type { StationCrewHost, StationCrewAction } from './crew'
import { crewDutyCommand, dutyBudget, dutyTeam } from './crewDuty'
import { stationSecurityView, stationSecurityNextEventMs, advanceStationSecurity, stationSecurityPreview } from './security'
import type { StationSecurityHost, StationSecurityAction } from './security'
import { stationGoalProved, reconcileStationCampaign, declareStationIndependence } from './campaign'
import type { StationCampaignHost } from './campaign'
import { refiningRecipe, refiningOutput, manufacturingRecipe, miningParams, miningCycle, miningReturnMs } from './gameRecipes'
import { stationShipAvailable, stationCrewShip, stationSecurityResolve, stationGuardSupplies } from './gameShips'

type Result = { ok: boolean; reason?: string; teamId?: string }
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0

const engineeringLevel = (state: GameState) => Math.min(5, Math.max(0, state.skills.trained['station-engineering'] ?? 0))

/** 提前备料只读共仓，不创建或揭示古站。 */
export function stationPreparation(state: GameState, ctx: SimContext) {
  return Object.entries(playerStationBill({ engineeringLevel: () => engineeringLevel(state) })).map(([itemId, need]) => ({
    itemId, itemName: ctx.items.get(itemId)?.name ?? itemId, need, available: state.warehouse.items[itemId] ?? 0,
  }))
}

/** 正式资源宿主；不拥有第二套库存/船表，不从开发预览引入任何状态。 */
export class PlayerStationGameRuntime {
  readonly g: PlayerStationGame
  readonly host: PlayerStationHost
  readonly populationHost: PopulationHost
  readonly trainingHost: StationTrainingHost
  readonly refiningHost: StationRefiningHost
  readonly miningHost: StationMiningHost
  readonly researchHost: StationResearchHost
  readonly developmentHost: StationDevelopmentHost
  readonly academyHost: StationAcademyHost
  readonly manufacturingHost: StationManufacturingHost
  readonly crewHost: StationCrewHost
  readonly securityHost: StationSecurityHost
  readonly campaignHost: StationCampaignHost
  private segmentOnline?:ReadonlySet<number>
  private segmentDispatch?:boolean
  private researchClock = 0
  private segmentWorking?: number[]
  private segmentDevelopment?: number
  private segmentReady?: boolean
  private readonly offline: boolean

  constructor(readonly state: GameState, readonly ctx: SimContext, options: { offline?: boolean } = {}) {
    this.offline = options.offline === true
    this.g = state.playerStation ?? createPlayerStationGame()
    if (!state.playerStation && ancientStationDiscovered(state, ctx)) this.g.discovered = true
    this.g.miningRoutes = ensureStationMiningRoutes(this.g.miningRoutes, { belts: ctx.belts, galaxies: ctx.galaxies, galaxyEdges: ctx.galaxyEdges })
    const g = this.g
    const factor=(cell:number,work:StationWork)=>this.factor(cell,work)
    const slots=(cell:number)=>stationSlots(g.development,cell)
    this.host = {
      fieldPower:()=>g.field?.posts.length??0,
      engineeringLevel: () => engineeringLevel(state),
      available: id => state.warehouse.items[id] ?? 0,
      take: bill => {
        const entries = this.bill(bill)
        if (entries.some(([id, n]) => (state.warehouse.items[id] ?? 0) < n)) return false
        for (const [id, n] of entries) state.warehouse.items[id] = (state.warehouse.items[id] ?? 0) - n
        return true
      },
      give: bill => {
        const entries = this.bill(bill)
        if (entries.some(([id, n]) => !safe((state.warehouse.items[id] ?? 0) + n))) throw new Error('Station inventory overflow')
        for (const [id, n] of entries) state.warehouse.items[id] = (state.warehouse.items[id] ?? 0) + n
      },
      itemName: id => ctx.items.get(id)?.name ?? id,
      cellCount: () => stationShape(g.development),
      adjacency: () => ({ active: this.segmentDispatch ?? researchCompleted(g.research,'station-dispatch'), layout:g.development.layout }),
      canReplace:cell=>![...g.refining.runs, ...g.manufacturing.runs].some(run => run.cellIndex === cell && run.waitingFor !== undefined)
        && replaceable(g,cell),
      canRemove:cell=>{
        if (![...g.refining.runs, ...g.manufacturing.runs].every(run => run.cellIndex !== cell || run.waitingFor === undefined)) return false
        return replaceable(g,cell) && !g.population.trip
      },
      removeReason:cell=>{
        if (!g.station.cells.some(entry => entry.cellIndex === cell)) return 'invalid-cell' as PlayerStationRemoveReason
        if (g.population.trip) return 'population-transfer'
        if (!replaceable(g,cell) || [...g.refining.runs, ...g.manufacturing.runs].some(run => run.cellIndex === cell)) return 'active-work'
        return undefined
      },
      facilitySupplyWarning: action => this.stationSupplyWarning(action),
      replacementFinished:cell=>{
        delete g.development.levels[cell]
        delete g.development.batteries?.[cell]
        g.refining.runs=g.refining.runs.filter(run=>run.cellIndex!==cell)
        g.manufacturing.runs=g.manufacturing.runs.filter(run=>run.cellIndex!==cell)
        if(g.plan){
          g.plan.priority=g.plan.priority.filter(id=>id!==cell)
          if(g.plan.works)g.plan.works=g.plan.works.filter(work=>work.cellIndex!==cell)
        }
      },
      priority:()=>g.plan?.priority??[],
      unlocked: kind => !['manufacturing', 'training', 'warning','shipyard','berth'].includes(kind) || researchCompleted(g.research, `station-${kind}`),
      facilityState: index => ({ level: g.development.levels[String(index)] ?? 1, damaged: g.development.damaged.includes(index) }),
      workingCells: () => this.segmentWorking ?? this.workingRequests(),
      externalConstructionPower: () => this.segmentDevelopment ?? developmentPower(g.development, this.developmentHost).demand,
      engineers: () => this.residents().filter(index => g.training.qualifications[index] === 'engineer' && this.personFree(index, 'construction')),
    }
    this.populationHost = { ...populationServices(this), canDepart:()=>!g.siege.closed,
      lanes:()=>Math.max(1,Math.min(g.development.outer?4:g.development.expanded?2:1,
        g.station.cells.filter(c=>c.kind==='life-support'&&this.operational(c.cellIndex)).length)),
      game:()=>g,personFree:index=>this.personFree(index,'jobs'),workstations:slots,
      sourceKnown: () => g.discovered,
      reception: () => batteryReception(this),
      ship: id => {
        if (!state.fleet[id]) return undefined
        const source = g.sourceShips?.includes(id) === true
        const location = source ? 'source' as const : g.population.trip?.shipId === id ? 'elsewhere' as const : 'home' as const
        return { available: source || this.shipFree(id), auxiliary: id !== state.shipId, location,
          freeM3: Math.max(0, cargoCapacityM3Of(state, ctx, id) - cargoUsedM3Of(state, ctx, id)) }
      },
      claimShip: id => {
        if (g.sourceShips?.includes(id)) { this.leaveSource(id); return true }
        return this.claimShip(id, 'population')
      },
      releaseShip: (id, location) => {
        if (location === 'source') {
          g.sourceShips = [...new Set([...(g.sourceShips ?? []), id])]
          g.shipLocks[id] = 'population'
        } else delete g.shipLocks[id]
      },
      available: this.host.available, take: this.host.take, give: this.host.give, itemName: this.host.itemName,
    }
    this.trainingHost = { residents: () => this.residents(), available: index => this.personFree(index, 'training'), ready: () => this.ready(),
      serviceCell:()=>g.station.cells.find(c=>c.kind==='service'&&this.operational(c.cellIndex))?.cellIndex,
      serviceCells:()=>g.station.cells.filter(c=>c.kind==='service'&&this.operational(c.cellIndex)).map(c=>({cellIndex:c.cellIndex,slots:stationSlots(g.development,c.cellIndex)})),
      online:cell=>this.operational(cell),factor,reserved:()=>academyJobs(g.academy).length+crewBusyPeople(g.crew).length,targets:()=>g.population.staffing }
    const shiftHost = (work: 'refining' | 'manufacturing') => ({
      damageHeld:(cell:number,slot:number)=>damageHeld(g,cell,slot),
      automaticWorker: (index: number, substitute: boolean) => g.training.qualifications[index] === 'engineer'
        && !g.population.handovers?.some(plan => plan.personIndex === index)
        && !g.mining.runs.some(run => run.replacement === index),
      manualHandover: (cell: number, slot: number) =>
        !!g.population.handovers?.some(plan => plan.work === work && plan.cellIndex === cell && plan.slot === slot),
    })
    this.refiningHost = { factor,slots, ...shiftHost('refining'),
      residents: () => this.residents().filter(index => g.training.qualifications[index] === 'engineer'), personAvailable: index => this.personFree(index, 'refining'),
      facilityAvailable: index => this.facility(index, 'refinery'), powered: index => this.ready() && this.operational(index),
      recipe: id => refiningRecipe(state, ctx, id), output: (id, n) => refiningOutput(state, ctx, id, n),
      available: this.host.available, settle: (input, output) => {
        if (!this.settle(input, output)) return false
        if (this.activeWorkshop !== undefined) recordWorkshopGoods(g, 'refinery', output)
        return true
      },
    }
    this.miningHost = {
      rate:()=>workRate(state,'mining'),
      held:id=>flightHeld(g,'mine:'+id)||g.siege.closed&&g.mining.runs.some(r=>r.shipId===id&&r.phase!=='returning'),
      residents: () => this.residents(), personAvailable: index => this.personFree(index, 'mining'), ready: () => this.ready(),
      ship: id => state.fleet[id] ? { available: this.shipFree(id), auxiliary: id !== state.shipId, home: stationShipAvailable(state, ctx, id, true) } : undefined,
      params: (id, belt) => miningParams(state, ctx, id, belt),
      routeOpen: belt => stationMiningRouteOpen(g.miningRoutes!, { belts: ctx.belts, galaxies: ctx.galaxies, galaxyEdges: ctx.galaxyEdges }, belt, g.security.clockMs),
      claimShip: id => {
        if (!this.claimShip(id, 'mining')) return undefined
        const cargo = { ...state.fleet[id].cargo }; state.fleet[id].cargo = {}; return cargo
      },
      releaseShip: (id, cargo) => { state.fleet[id].cargo = { ...cargo }; delete g.shipLocks[id] },
      cycle: run => miningCycle(state, ctx, run), returnMs: run => miningReturnMs(state, ctx, run), unload: this.host.give,
    }
    this.researchHost = { factor,slots,damageHeld:(cell,slot)=>damageHeld(g,cell,slot),permitted:id=>researchGate(g,id),
      science:scienceHost(this,()=>state.gameMs+this.researchClock),
      researchers: () => this.residents().filter(index => g.training.qualifications[index] === 'researcher'),
      personAvailable: index => this.personFree(index, 'research'), facilityAvailable: index => this.facility(index, 'research'),
      powered: index => this.ready() && this.operational(index),
    }
    this.developmentHost = { runtime:()=>this, factor,state:()=>g.development,takeRepair:bill=>takeRepair(this,bill),
      installationHeld:cell=>g.siege.damage.light.some(d=>d.cellIndex===cell&&d.installation),
      built: () => g.station.built, facility: index => g.station.projects.some(p=>p.cellIndex===index)?undefined:g.station.cells.find(cell => cell.cellIndex === index)?.kind,
      engineers: () => this.residents().filter(index => g.training.qualifications[index] === 'engineer' && this.personFree(index, 'development')),
      technology: id => researchCompleted(g.research, id),
      ready: () => playerStationPower(g.station, g.station.projects, { ...this.host, externalConstructionPower: undefined }).receptionReady,
      availablePower: () => playerStationPower(g.station, g.station.projects, { ...this.host, externalConstructionPower: undefined }).availableForDevelopment,
      engineeringLevel: this.host.engineeringLevel, available: this.host.available, take: this.host.take, give: this.host.give,
      supplyWarning: action => this.layoutSupplyWarning(action.order),
    }
    this.academyHost = { factor,
      seats:()=>this.seats(false).filter(s=>!s.team).map(s=>({cellIndex:s.cellIndex,seatIndex:s.slot})),
      candidate: index => g.training.qualifications[index] === null && this.personFree(index, 'academy'),
      facility: index => this.facility(index, 'training'), powered: (index,slot) => !damageHeld(g,index,slot) && this.ready() && this.operational(index),
      qualify: (index, course) => { g.training.qualifications[index] = course },
    }
    const inventory=stationManufacturingInventory(state,ctx)
    this.manufacturingHost = { factor,slots, ...shiftHost('manufacturing'),
      residents: () => this.residents().filter(index => g.training.qualifications[index] === 'engineer'), personAvailable: index => this.personFree(index, 'manufacturing'),
      facilityAvailable: index => this.facility(index, 'manufacturing'), powered: index => this.ready() && this.operational(index),
      recipe: id => manufacturingRecipe(state, ctx, id), available: inventory.available,
      settle:(input,output)=>{
        if(!inventory.settle(input,output))return false
        if (this.activeWorkshop !== undefined) recordWorkshopGoods(g, 'manufacturing', output)
        associationOutput(this,{...output})
        return true
      },
    }
    this.crewHost = { strictShipTier: true, factor,tutored:id=>fieldTutored(g,id), professional:()=>researchCompleted(g.research,'station-simulation'),
      serviceOnline:()=>g.station.cells.some(c=>c.kind==='service' && this.operational(c.cellIndex)),
      trainingOnline:()=>g.station.cells.some(c=>c.kind==='training' && this.operational(c.cellIndex)),
      selectionCells:()=>g.station.cells.filter(c=>c.kind==='selection').map(({cellIndex})=>({
        cellIndex,level:slots(cellIndex),online:!damageHeld(g,cellIndex)&&this.operational(cellIndex),factor:factor(cellIndex,'selection') })),
      recruitLimit:()=>crewRecruitmentLimit(g),
      seats:()=>installedSeats(g.station,g.development,g.academy).map(s=>({...s,online:this.operational(s.cellIndex)&&!damageHeld(g,s.cellIndex,s.slot)})),
      residents: () => this.residents(), personAvailable: index => this.personFree(index, 'crew'),
      personPriority: index => g.training.qualifications[index] === null ? 0 : 1,
      ship: id => { const ship = stationCrewShip(state, ctx, id); return ship ? { ...ship, available: this.shipFree(id) } : undefined },
      claimShip: id => this.claimShip(id, 'training'), releaseShip: id => { delete g.shipLocks[id] }, ready: () => this.ready(),
      trainingReady: () => !g.academy.active && this.trainingCell() !== undefined && this.operational(this.trainingCell()!),
      teamAvailable: id => !g.security.guard?.teamIds.includes(id) && !g.security.mission?.teamIds.includes(id) && !g.security.mission2?.teamIds.includes(id),
    }
    this.securityHost = { factor,frontier:true,held:m=>missionHeld(g,m)||siegeAssignment(g,m),jointReady:()=>researchCompleted(g.research,'station-joint'),
      routeClearAvailable: galaxyId => stationMiningRouteCanClear(g.miningRoutes!, { belts: ctx.belts, galaxies: ctx.galaxies, galaxyEdges: ctx.galaxyEdges }, galaxyId, g.security.clockMs),
      routeCleared: galaxyId => { clearStationMiningRoute(g.miningRoutes!, galaxyId, g.security.clockMs) },
      routePatrolAvailable: (galaxyId, shipIds) => this.routePatrolAvailable(galaxyId, shipIds),
      routePatrolled: galaxyId => { stationMiningRoutePatrolled(g.miningRoutes!, galaxyId, g.security.clockMs) },
      routePatrolFailed: (galaxyId, reason) => { stationMiningRoutePatrolFailed(g.miningRoutes!, galaxyId, reason === 'defeat' ? 'defeat' : reason === 'stopped' ? 'stopped' : 'stock') },
      garrisonLoss:(id,n)=>{
        const base=g.frontier.director.bases[g.security.sources.findIndex(s=>s.id===id)]
        if(!base||n>base.ships)throw new Error('Invalid garrison loss')
        base.destroyed+=n
        base.ships-=n
      },
      warningCell:()=>g.station.cells.find(c=>c.kind==='warning'&&this.operational(c.cellIndex)&&!damageHeld(g,c.cellIndex))?.cellIndex,
      budget:(ids,owned)=>stationSecurityBudget(state,ctx,ids,owned),
      guardSupplies: ids => stationGuardSupplies(state, ctx, ids),
      ready: () => this.ready(), warningOnline: cell => this.warningView().online && (cell===undefined || this.facility(cell,'warning')&&this.operational(cell)&&!damageHeld(g,cell)),
      team: id => {
        const team=dutyTeam(g,state,ctx,id)
        if(team&&Object.hasOwn(g.siege.disabled,team.shipId))team.available=false
        return team
      },
      claimTeams: ids => {
        const teams = ids.map(id => g.crew.teams.find(team => team.id === id))
        if (teams.some(team => !team?.shipId || team.activity !== 'idle' || !this.shipFree(team.shipId)) || new Set(teams.map(team => team!.shipId)).size !== ids.length) return false
        for (const team of teams) g.shipLocks[team!.shipId!] = 'security'
        return true
      },
      releaseTeams: ids => {
        for (const mission of [g.security.mission,g.security.mission2]) if(mission?.kind==='escort'&&mission.completed&&mission.teamIds.every(id=>ids.includes(id))) g.history.escortsReturned++
        for (const id of ids) {
          const team = g.crew.teams.find(team => team.id === id)
          if (!team?.shipId || g.shipLocks[team.shipId] !== 'security' || !markCrewDuty(g.crew, id, 'idle'))
            throw new Error('Invalid station duty release')
          delete g.shipLocks[team.shipId]
        }
      },
      available: this.host.available, take: this.host.take, settle: result => this.host.give(result.reward),
      resolve: (ids, source, options) => {
        this.applyReports()
        const teams = ids.map(id => g.crew.teams.find(team => team.id === id)!)
        if (teams.some(team => !team.shipId)) throw new Error('Unbound station security crew')
        return stationSecurityResolve(state, ctx, teams.map(team => team.shipId!), source, Object.fromEntries(teams.map(team => [team.shipId!, crewTeamBonuses(team)])),options)
      },
    }
    this.campaignHost = {
      prosperity:()=>stationProsperity(this).total,
      transfer:()=>handoverTransfer(this),
      chronicle:createStationChronicle(this),
      fulfilled:goal=>stationGoalProved(g,goal)&&(goal!=='settlement'||this.ready()),
    }
  }
  activeWorkshop?: number
  private bill(value: PlayerStationBill) {
    const entries = Object.entries(value)
    if (entries.some(([id, n]) => !this.ctx.items.has(id) || !safe(n))) throw new Error('Invalid station resource bill')
    return entries
  }
  private settle(input: PlayerStationBill, output: PlayerStationBill) {
    const needs = this.bill(input), gives = this.bill(output)
    const next = { ...this.state.warehouse.items }
    if (needs.some(([id, n]) => (next[id] ?? 0) < n)) return false
    for (const [id, n] of needs) next[id] = (next[id] ?? 0) - n
    for (const [id, n] of gives) { if (!safe((next[id] ?? 0) + n)) throw new Error('Station inventory overflow'); next[id] = (next[id] ?? 0) + n }
    this.state.warehouse.items = next; return true
  }
  private residents() {
    const away=missingPeople(this.g)
    const people = this.g.population.people, list: number[] = []
    for (let index = 0; index < people.length; index++) {
      if (people[index].status === 'resident' && !away.includes(index)) list.push(index)
    }
    return list
  }
  private facility(index: number, kind: string) { return !this.g.station.projects.some(p=>p.cellIndex===index) && this.g.station.cells.some(cell => cell.cellIndex === index && cell.kind === kind) }
  private seats(online:boolean){
    return stationCrewSeats(this.g.crew,online?this.crewHost:{...this.crewHost,seats:()=>installedSeats(this.g.station,this.g.development,this.g.academy)})
  }
  private online(){return this.segmentOnline??playerStationPower(this.g.station,this.g.station.projects,this.host).onlineCells}
  operational(index:number){return this.online().has(index)}
  factor(cell: number, work: StationWork) {
    const base = this.segmentDispatch === false ? 1 : workFactor(this.g, cell, work, this.online())
    const duration = stationJobFactor(this.g.station.cells.find(c => c.cellIndex === cell)?.kind, work, base)
    return work === 'refine' || work === 'make' || work === 'equipment' ? duration / workshopSpeed(this.g, cell) / workRate(this.state,work==='refine'?'refine':'make') : duration
  }
  private trainingCell() { return this.g.station.cells.find(cell => cell.kind === 'training')?.cellIndex }
  ready(): boolean {
    if (this.segmentReady !== undefined) return this.segmentReady
    const power = playerStationPower(this.g.station, this.g.station.projects, this.host), count = this.g.population.people.filter(person => person.status !== 'dormant').length
    return power.receptionReady && power.populationCapacity >= count
  }
  private stationSupplyWarning(action: Extract<PlayerStationAction, { kind: 'replace' | 'remove' }>): boolean {
    const count = this.g.population.people.filter(person => person.status !== 'dormant').length
    if (count === 0) return false
    const cells = action.kind === 'remove'
      ? this.g.station.cells.filter(cell => cell.cellIndex !== action.cellIndex)
      : this.g.station.cells.map(cell => cell.cellIndex === action.cellIndex
        ? { ...cell, kind: action.facility, enabled: true }
        : cell)
    const station = { ...this.g.station, cells }
    const host = action.kind === 'replace'
      ? { ...this.host, facilityState: (index: number) => index === action.cellIndex
          ? { level: 1, damaged: false }
          : this.host.facilityState!(index) }
      : this.host
    const power = playerStationPower(station, station.projects, host)
    return !power.receptionReady || power.populationCapacity < count
  }
  private layoutSupplyWarning(order: readonly number[]): boolean {
    const count = this.g.population.people.filter(person => person.status !== 'dormant').length
    if (count === 0) return false
    const power = playerStationPower(this.g.station, this.g.station.projects, {
      ...this.host,
      adjacency: () => ({ active: this.segmentDispatch ?? researchCompleted(this.g.research, 'station-dispatch'), layout: order }),
    })
    return !power.receptionReady || power.populationCapacity < count
  }
  shipFree(id: string) { return !Object.hasOwn(this.g.siege.disabled,id) && !this.g.shipLocks[id] && stationShipAvailable(this.state, this.ctx, id, true) }
  private claimShip(id: string, kind: PlayerStationGame['shipLocks'][string]) {
    if (!this.shipFree(id)) return false
    this.g.shipLocks[id] = kind; return true
  }
  private leaveSource(id: string) {
    const remaining = this.g.sourceShips?.filter(shipId => shipId !== id) ?? []
    if (remaining.length) this.g.sourceShips = remaining
    else delete this.g.sourceShips
  }
  personFree(index: number, domain: string) {
    const g = this.g
    return g.population.people[index]?.status==='resident'&&!missingPeople(g).includes(index)
      && (domain === 'workshop' || !g.workshop?.lanes.some(l => l.seat?.personIndex === index))
      && (domain === 'construction' || !g.station.projects.some(project => project.engineerIndex === index))
      && (domain === 'development' || !g.development.projects.some(project => project.engineerIndices.includes(index)))
       && (domain === 'training' || !stationTrainingJobs(g.training).some(job => job.personIndex === index))
      && (domain === 'academy' || !academyJobs(g.academy).some(a=>a.personIndex===index))
      && (domain === 'refining' || !g.refining.runs.some(run => run.personIndex === index))
      && (domain === 'manufacturing' || !g.manufacturing.runs.some(run => run.personIndex === index))
      && (domain === 'mining' || !g.mining.runs.some(run => run.personIndex === index))
      && (domain === 'field'||!g.field?.posts.some(p=>p.personIndex===index))
       && (domain === 'research' || g.research.assignment?.personIndex !== index && ![g.research.parallel, ...(g.research.parallels ?? [])].some(job => job?.personIndex === index))
      && (domain === 'crew' || !crewBusyPeople(g.crew).includes(index))
      && (domain === 'dock' || !dockWorking(g).includes(index))
  }
  private workingRequests() {
    const g = this.g, cells: number[] = []
    cells.push(...dockRequests(g))
    for (const lane of g.workshop?.lanes ?? []) if (lane.seat) cells.push(lane.seat.cellIndex)
    cells.push(...stationRefiningRequests(g.refining,this.refiningHost),...stationManufacturingRequests(g.manufacturing,this.manufacturingHost))
    const researchLines = [
      ...(g.research.assignment ? [{ ...g.research.assignment, projectId: g.research.projectId, slot: 0 }] : []),
      ...[g.research.parallel, ...(g.research.parallels ?? [])].filter(Boolean).map((line, index) => ({ ...line!, slot: line!.slot ?? index + 1 })),
    ]
    for (const line of researchLines)
      if(!line.paused&&!damageHeld(g,line.cellIndex,line.slot)
        &&!(g.field?.atlas?.paused&&line.projectId.startsWith('atlas-')))cells.push(line.cellIndex)
    for(const job of academyJobs(g.academy))
      if(!job.paused&&!damageHeld(g,job.cellIndex,job.seatIndex))cells.push(job.cellIndex)
    for(const seat of this.seats(false)) if(seat.team&&!seat.team.paused&&!damageHeld(g,seat.cellIndex,seat.slot))cells.push(seat.cellIndex)
    return cells
  }
  view() { return playerStationView(this.g.station, this.host) }
  populationView() { return stationPopulationView(this.g.population, this.populationHost) }
  trainingView() { return stationTrainingView(this.g.training, this.trainingHost) }
  refiningView() { return stationRefiningView(this.g.refining, this.refiningHost) }
  miningView() { return stationMiningView(this.g.mining, this.miningHost) }
  miningRoutesView() { return stationMiningRoutesView(this.g.miningRoutes!, { belts: this.ctx.belts, galaxies: this.ctx.galaxies, galaxyEdges: this.ctx.galaxyEdges }, this.g.security.clockMs) }
  private routePatrolAvailable(galaxyId: string, shipIds?: readonly string[]) {
    const route = this.g.miningRoutes?.routes.find(entry => entry.galaxyId === galaxyId)
    if (!route?.patrol || route.status !== 'contested' || route.patrol.pausedReason) return false
    if (!shipIds) return true
    try {
      const plan = stationGuardSupplies(this.state, this.ctx, shipIds)
      return !Object.entries(plan.need).some(([id, amount]) =>
        (this.state.warehouse.items[id] ?? 0) - amount < (route.patrol!.minimumStock[id] ?? 0))
    } catch { return false }
  }
  private routePatrolCommand(action: StationMiningRoutePatrolAction): Result {
    const route = this.g.miningRoutes?.routes.find(entry => entry.galaxyId === action.galaxyId)
    if (!route || route.status === 'locked' || route.status === 'open') return { ok: false, reason: 'source' }
    const active = [this.g.security.mission, this.g.security.mission2].some(m => m?.routeGalaxyId === action.galaxyId && m.kind === 'patrol')
    if (active && action.action !== 'resume') return { ok: false, reason: 'busy' }
    if (action.action === 'disable') return disableStationMiningRoutePatrol(this.g.miningRoutes!, action.galaxyId)
      ? { ok: true } : { ok: false, reason: 'unassigned' }
    if (action.action === 'resume') {
      const resumed = resumeStationMiningRoutePatrol(this.g.miningRoutes!, action.galaxyId)
      if (resumed) {
        const mission = [this.g.security.mission, this.g.security.mission2].find(m => m?.routeGalaxyId === action.galaxyId && m.kind === 'patrol')
        if (mission?.paused && mission.reason === 'paused') {
          mission.paused = false
          delete mission.reason
        }
      }
      return resumed ? { ok: true } : { ok: false, reason: 'unassigned' }
    }
    if (action.action !== 'enable') return { ok: false, reason: 'invalid-action' }
    const preview = stationSecurityPreview(this.g.security, this.securityDutyHost(), action.teamIds)
    if (!preview.ok) return preview
    const reserveBatches = action.reserveBatches ?? 1
    const plan = stationGuardSupplies(this.state, this.ctx, preview.entry.shipIds)
    const minimumStock = Object.fromEntries(Object.entries(plan.need).map(([id, amount]) => [id, amount * reserveBatches]))
    if (!configureStationMiningRoutePatrol(this.g.miningRoutes!, action.galaxyId, action.teamIds, minimumStock, reserveBatches)) {
      return { ok: false, reason: 'invalid-action' }
    }
    return { ok: true }
  }
  private dispatchMiningRoutePatrols() {
    if (!this.g.active) return
    if (this.offline) {
      for (const route of this.g.miningRoutes?.routes ?? []) {
        if (!route.patrol) continue
        const mission = [this.g.security.mission, this.g.security.mission2].find(m => m?.routeGalaxyId === route.galaxyId && m.kind === 'patrol')
        if (mission && mission.phase !== 'returning') {
          mission.paused = true
          mission.reason = 'paused'
          route.patrol.pausedReason = 'offline'
        }
      }
      return
    }
    for (const route of this.g.miningRoutes?.routes ?? []) {
      if (!route.patrol || route.status !== 'contested' || route.patrol.pausedReason
        || [this.g.security.mission, this.g.security.mission2].some(m => m?.routeGalaxyId === route.galaxyId)) continue
      const target = !this.g.security.mission ? 'mission' : !this.g.security.mission2 ? 'mission2' : undefined
      if (!target) continue
      const preview = stationSecurityPreview(this.g.security, this.securityDutyHost(), route.patrol.teamIds)
      if (!preview.ok) { route.patrol.pausedReason = 'teams'; continue }
      const plan = stationGuardSupplies(this.state, this.ctx, preview.entry.shipIds)
      if (Object.entries(plan.need).some(([id, amount]) =>
        (this.state.warehouse.items[id] ?? 0) - amount < (route.patrol!.minimumStock[id] ?? 0))) {
        route.patrol.pausedReason = 'stock'
        continue
      }
      const result = crewDutyCommand(this.g, this.securityDutyHost(), { kind: 'start', missionKind: 'patrol', target,
        routeGalaxyId: route.galaxyId, teamIds: [...route.patrol.teamIds], trainingShipIds: [] })
      if (!result.ok) route.patrol.pausedReason = result.reason === 'supplies' ? 'stock' : 'teams'
    }
  }
  researchView() { return stationResearchView(this.g.research, this.researchHost) }
  academyView() {
    return { ...stationAcademyView(this.g.academy,this.academyHost), blocked: stationAcademyBlock(this.g.academy, this.academyHost),
      crewSeatBusy: this.crewSeatBusy(), coursePlansFull: this.coursePlansFull() }
  }
  manufacturingView() { return stationManufacturingView(this.g.manufacturing, this.manufacturingHost) }
  crewView() {
    const view = stationCrewView(this.g.crew, this.crewHost, !!this.g.academy.active)
    return { ...view, teams: view.teams.map(team => ({ ...team, shipAvailable: !!team.shipId && !!this.crewHost.ship(team.shipId)?.crewAvailable,
      blocked: (team.activity === 'idle' || team.activity === 'qualifying') && (!team.shipId || !this.crewHost.ship(team.shipId)?.crewAvailable)
        ? 'ship' : team.blocked })) }
  }
  securityDutyHost(): StationSecurityHost {
    return { ...this.securityHost,
      team: id => {
        const team=dutyTeam(this.g, this.state, this.ctx, id, true)
        if(team&&Object.hasOwn(this.g.siege.disabled,team.shipId))team.available=false
        return team
      },
      budget: (ids, owned) => owned ? stationSecurityBudget(this.state, this.ctx, ids, owned) : dutyBudget(this.state, this.ctx, ids),
    }
  }
  securityView() { return stationSecurityView(this.g.security, this.securityHost) }
  developmentView() {
    const g = this.g
    return { ...structuredClone(g.development), running: [...developmentPower(g.development, this.developmentHost).running],
      availableEngineers: this.developmentHost.engineers().filter(index => !g.development.projects.some(project => project.engineerIndices.includes(index))),
      options: [{ kind: 'expand' as const, cellIndex: undefined },
        ...g.station.cells.filter(cell=>maxLevel(cell.kind,g.development)>stationSlots(g.development,cell.cellIndex) && !g.station.projects.some(p=>p.cellIndex===cell.cellIndex))
          .map(cell=>({kind:cell.kind==='power'?'power-upgrade' as const:cell.kind==='life-support'?'life-upgrade' as const:'install' as const,cellIndex:cell.cellIndex})),
        ...g.development.damaged.map(cellIndex => ({ kind: 'repair' as const, cellIndex }))]
        .filter(option => option.kind !== 'expand' || !g.development.outer)
        .map(option => ({ ...option, spec: developmentSpec(option.kind, option.cellIndex, this.developmentHost), bill: developmentBill(option.kind, option.cellIndex, this.developmentHost) })),
    }
  }
  warningView() { return { online: this.g.frontier.disruption?.service!=='warning' && this.g.station.cells.some(cell => cell.kind === 'warning' && this.operational(cell.cellIndex) && !damageHeld(this.g,cell.cellIndex)) } }
  supplyView(view = this.view(), population = this.populationView()) {
    const incoming = bodyIncoming(this)
    const waiting = view.bodyApproved && !view.project && view.bill.some(row => row.remaining > 0)
      && view.bill.every(row => row.remaining <= (incoming[row.itemId] ?? 0))
    const plans = supplyPlans(this.state.stationSupply).map(entry => {
      if (entry.status !== 'waiting' || waiting) return entry
      return { ...entry, status: view.project || view.built ? 'complete' as const : 'stopped' as const }
    })
    const plan = plans.find(p => p.status === 'running') ?? plans[0]
    const ship = plan && this.state.fleet[plan.shipId] ? shipDisplayName(this.state, this.ctx, plan.shipId) : undefined
    const missing = !view.bodyApproved || view.project ? [] : view.bill.flatMap(row => {
      const count = row.remaining - (incoming[row.itemId] ?? 0) - this.host.available(row.itemId)
      return count > 0 ? [{ name: row.itemName, count }] : []
    })
    const next = !view.built || population.residents > 0 || population.trip ? null
      : view.receptionReady ? 'ready'
      : !view.cells.some(cell => cell.kind === 'power') && !view.projects.some(project => project.kind === 'power') ? 'powerNext'
      : !view.cells.some(cell => cell.kind === 'life-support') || !view.cells.some(cell => cell.kind === 'service') ? 'serviceNext' : null
    return { plan, ship, missing, next, incoming, waiting, plans }
  }
  shipsView() {
    return Object.keys(this.state.fleet).map(id => {
      const ship = stationCrewShip(this.state, this.ctx, id)
      return { id, name: shipDisplayName(this.state, this.ctx, id), flagship:ship?.flagship, stationed: this.g.stationShips?.includes(id) ?? false, crewAvailable:ship?.crewAvailable, available: this.g.sourceShips?.includes(id) || this.shipFree(id), auxiliary: id !== this.state.shipId,
        freeM3: Math.max(0, cargoCapacityM3Of(this.state, this.ctx, id) - cargoUsedM3Of(this.state, this.ctx, id)),
        location: this.g.sourceShips?.includes(id) ? 'source' as const : this.g.shipLocks[id] || !ship?.home ? 'elsewhere' as const : 'home' as const,
        tier: ship?.tier ?? 1, trainingTags: ship?.trainingTags ?? [] }
    })
  }
  refiningItems() { return [...this.ctx.items.values()].flatMap(item => { const recipe = this.refiningHost.recipe(item.id); return recipe ? [{ id: item.id, name: item.name, ...recipe }] : [] }) }
  manufacturingItems() { return stationManufacturingItems(this.state,this.ctx) }
  belts() { return [...this.ctx.belts.values()].filter(belt => belt.galaxyId !== undefined
    && stationMiningRouteOpen(this.g.miningRoutes!, { belts: this.ctx.belts, galaxies: this.ctx.galaxies, galaxyEdges: this.ctx.galaxyEdges }, belt.id, this.g.security.clockMs))
    .map(belt => ({ id: belt.id, name: belt.name })) }

  recallStationShip(shipId: string): Result {
    if (!this.g.stationShips?.includes(shipId)) return { ok: false, reason: 'station-ship' }
    if (shipId === this.state.shipId || this.g.shipLocks[shipId]) return { ok: false, reason: 'busy' }
    if (this.g.population.plan?.shipId === shipId) return { ok: false, reason: 'busy' }
    if (this.g.crew.teams.some(team => team.shipId === shipId)) return { ok: false, reason: 'crew' }
    this.g.stationShips = this.g.stationShips.filter(id => id !== shipId)
    return { ok: true }
  }

  command(domain: string, value: unknown): Result {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: 'invalid-action' }
    const action = value as Record<string, unknown>
    if (this.ctx.stationPreview === false) return { ok: false, reason: 'debug-only' }
    if ((domain === 'activate' || this.ctx.stationPreview) && !stationMapComplete(this.state, this.ctx)) return { ok: false, reason: 'undiscovered' }
    if (domain === 'activate') {
      this.state.playerStation = this.g; this.g.discovered = true; this.g.active = true
      return { ok: true }
    }
    if (!this.state.playerStation || !this.g.active) return { ok: false, reason: 'inactive' }
    const before = this.checkpoint()
    const travel = action.fleet === true || this.state.transit.delivery?.construction
      ? structuredClone({ transit: this.state.transit, departure: this.state.departure, combatEscort: this.state.combatEscort,
        dockedSite: this.state.dockedSite, awayGalaxy: this.state.awayGalaxy }) : undefined
    let result: Result
    try {
      this.validateContext()
      if(frontierBusy(this.g,domain,action)||outsideBlocked(this.g,domain,action))return {ok:false,reason:'busy'}
      releaseField(this.g)
      if (['station','development','refining','manufacturing','training','academy','research','crew','dock','mining','population','plan'].includes(domain)&&!(domain==='development'&&action.kind==='transfer')) releaseWorkshop(this.g)
      switch (domain) {
        case 'field': result=fieldCommand(this,action);break
        case 'science-supply':
          if(action.kind==='stop'){releaseResearchSupply(this);result={ok:true}}
          else if(action.kind==='once' && typeof action.refine==='boolean' && !this.g.orders?.supply?.once && prepareOffline(this,offlineCapMsOf(this.state),action.refine))result={ok:true}
          else result={ok:false,reason:'invalid-action'}
          break
        case 'residentOrders': result = residentOrdersCommand(this, action); break
        case 'contract': result = contractCommand(this, action); break
        case 'plan': result=buildingPlanCommand(this.g,action); break
        case 'dock': result=dockCommand(this,action);break
        case 'siege': result=siegeCommand(this,action);break
        case 'trade': result=tradeCommand(this,action);break
        case 'station': result = playerStationCommand(this.g.station, this.host, value as PlayerStationAction); break
        case 'population': result = stationPopulationCommand(this.g.population, this.populationHost, value as PopulationAction); break
        case 'training': result = action.kind === 'enqueue' && this.coursePlansFull() ? { ok: false, reason: 'queue-full' }
          : stationTrainingCommand(this.g.training, this.trainingHost, value as StationTrainingAction); break
        case 'refining': result = stationRefiningCommand(this.g.refining, this.refiningHost, value as StationRefiningAction, true); break
        case 'mining': result = stationMiningCommand(this.g.mining, this.miningHost, value as StationMiningAction); break
        case 'research':
          result = stationResearchCommand(this.g.research, this.researchHost, value as StationResearchAction)
          if(result.ok&&this.g.orders?.supply?.once&&['release','parallel-release','plan','assign','pause','parallel-pause','sequence'].includes(String(action.kind)))releaseResearchSupply(this)
          break
        case 'development': result = stationDevelopmentCommand(this.g.development, this.developmentHost, value as DevelopmentAction); break
        case 'academy': result = action.kind === 'assign' && (this.crewSeatBusy() || this.coursePlansFull()) ? { ok: false, reason: 'busy' }
          : stationAcademyCommand(this.g.academy, this.academyHost, value as StationAcademyAction); break
        case 'manufacturing': result = stationManufacturingCommand(this.g.manufacturing, this.manufacturingHost, value as StationManufacturingAction, true); break
        case 'crew': result = action.kind === 'recall-ship' && typeof action.shipId === 'string'
          ? this.recallStationShip(action.shipId)
          : this.g.academy.active && this.seats(false).every(s=>s.academy) && ['create','promote','plan'].includes(String(action.kind))
            ? {ok:false,reason:'busy'} : stationCrewCommand(this.g.crew, this.crewHost, value as StationCrewAction); break
        case 'security':
          result = action.kind === 'route-patrol'
            ? this.routePatrolCommand(value as StationMiningRoutePatrolAction)
            : crewDutyCommand(this.g, this.securityDutyHost(), value as StationSecurityAction)
          if (!result.ok) return result
          this.applyReports()
          break
        case 'declare': result = declareStationIndependence(this.g.campaign, this.campaignHost); break
        case 'recover': result = this.deliver({ ...action, target: 'recovery' }); break
        case 'delivery': {
          if (action.target !== 'body') {
            if (action.repeat === true || action.fleet || action.shipIds) return { ok: false, reason: 'invalid-action' }
            result = this.deliver(action)
          } else if (action.fleet === true) {
            if (action.shipId !== undefined || action.shipIds !== undefined) return { ok: false, reason: 'invalid-action' }
            result = startBodyFleet(this, action.repeat === true)
          } else result = dispatchBodyShips(this, action)
          break
        }
        case 'delivery-return': result = returnBodyFleet(this.state, this.ctx); break
        case 'delivery-stop': {
          if (action.shipId !== undefined && (typeof action.shipId !== 'string' || action.fleet === true)) return { ok: false, reason: 'invalid-action' }
          const aux = action.fleet !== true && stopSupplies(this.state, action.shipId)
          const fleet = action.shipId === undefined && stopBodyFleet(this.state)
          result = aux || fleet ? { ok: true } : { ok: false, reason: 'inactive' }
          break
        }
        case 'population-return': {
          const id = action.shipId
          if (typeof id !== 'string' || !this.g.sourceShips?.includes(id) || this.g.delivery) result = { ok: false, reason: 'ship' }
          else {
            if (this.g.population.plan?.shipId === id) delete this.g.population.plan
            this.leaveSource(id)
            this.g.delivery = { shipId: id, target: 'return', cargo: {}, progressMs: 0, durationMs: POPULATION_LOCAL_TRAVEL_MS }
            result = { ok: true }
          }
          break
        }
        default: result = { ok: false, reason: 'invalid-action' }
      }
      if (domain === 'station' && result.ok && action.cellIndex === undefined && (action.kind === 'cancel' || action.kind === 'pause')) {
        stopSupplies(this.state)
        stopBodyFleet(this.state)
        if (action.kind === 'cancel') {
          for (const leg of this.g.bodyFlights ?? []) if (leg.phase !== 'return') leg.cancelled = true
          setSupplyPlans(this.state, supplyPlans(this.state.stationSupply).filter(plan => plan.status === 'stopping'))
          if (this.state.transit.delivery?.construction) returnBodyFleet(this.state, this.ctx)
        }
      }
      if (result.ok && this.g.siege.critical) interruptWatch(this, domain, action)
      this.reconcile()
      return result
    } catch (error) {
      for (const key of Object.keys(this.g)) delete (this.g as unknown as Record<string, unknown>)[key]
      Object.assign(this.g, before.g)
      this.rollback(before)
      if (travel) {
        Object.assign(this.state, travel)
        for (const [id, ship] of Object.entries(before.assets.fleet)) this.state.fleet[id].cargo = ship.cargo
      }
      throw error
    }
  }
  private crewSeatBusy() { return this.academyHost.seats!().length===0 && !!stationCrewSeatTeam(this.g.crew) }
  private coursePlansFull() {
    const g = this.g
    return stationCourseLoad(g.training) + academyJobs(g.academy).length + crewBusyPeople(g.crew).length >= g.population.people.length
  }
  /** 内容级校验在ctx可用后执行；读档清洗层只验证结构与资源归属。 */
  validateContext() {
    const g = this.g
    validateStationSecurityFleets(this.state,this.ctx)
    validateDock(this)
    if (g.orders) validateResidentOrders(this)
    validateTrade(this)
    validatePlayerStationFleet(g, this.state.fleet, this.state.shipId, new Set())
    for (const id of Object.keys(g.shipLocks)) if (!this.state.fleet[id] || id === this.state.shipId || !stationShipAvailable(this.state, this.ctx, id, true)) throw new Error('Invalid station ship assignment')
    for (const run of g.mining.runs) {
      if (!this.ctx.belts.has(run.beltId) || !stationMiningRouteKnown(g.miningRoutes!, { belts: this.ctx.belts, galaxies: this.ctx.galaxies, galaxyEdges: this.ctx.galaxyEdges }, run.beltId) || !this.state.fleet[run.shipId]) throw new Error('Invalid station mining content')
      this.bill(run.cargo)
    }
    for (const run of g.refining.runs) if (!validStationRefiningRun(this.ctx, run)) throw new Error('Invalid station refining content')
    for (const run of g.manufacturing.runs) {
      if(!validStationManufacturingRun(this.state,this.ctx,run)) throw new Error('Invalid station manufacturing content')
    }
    for (const team of g.crew.teams) {
      if (!team.shipId && (team.activity === 'idle' || team.activity === 'qualifying')) continue
      if (!team.shipId) throw new Error('Unbound active station crew')
      const ship = stationCrewShip(this.state, this.ctx, team.shipId)
      // 新绑定由队务命令拦截，旧档仍允许已绑定的低等级舰船继续运行。
      if (!ship || ship.tier > team.tier
        || team.activity === 'training' && !ship.trainingTags.includes(team.course)) throw new Error('Invalid station crew content')
    }
    const patrolTeams = new Set<string>()
    for (const route of g.miningRoutes?.routes ?? []) {
      if (!route.patrol) continue
      if (route.clearCount < 1 || route.status !== 'protected' && route.status !== 'contested') throw new Error('Invalid mining route patrol state')
      const active = [g.security.mission, g.security.mission2].find(m => m?.routeGalaxyId === route.galaxyId && m.kind === 'patrol')
      for (const id of route.patrol.teamIds) {
        if (patrolTeams.has(id)) throw new Error('Duplicate mining route patrol team')
        patrolTeams.add(id)
        const team = g.crew.teams.find(entry => entry.id === id)
        if (!team?.shipId || (active ? !active.teamIds.includes(id) || team.activity !== 'mission' : team.activity !== 'idle')) {
          throw new Error('Invalid mining route patrol crew')
        }
      }
    }
  }
  private deliver(action: Record<string, unknown>): Result {
    const shipId = action.shipId
    if (typeof shipId !== 'string' || !this.shipFree(shipId) || this.g.delivery || this.g.population.trip?.shipId === shipId) return { ok: false, reason: 'ship' }
    if (action.target !== 'source' && action.target !== 'recovery') return { ok: false, reason: 'invalid-action' }
    if (action.target === 'source' && !this.g.station.built) return { ok: false, reason: 'invalid-action' }
    let free = cargoCapacityM3Of(this.state, this.ctx, shipId) - cargoUsedM3Of(this.state, this.ctx, shipId)
    const cargo: Record<string, number> = {}
    const rows = action.target === 'recovery' ? Object.entries(this.g.station.recoveryMaterials).map(([itemId, remaining]) => ({ itemId, remaining }))
      : sourceDeliveryRows(this.g.population, this.populationHost)
    for (const row of rows) {
      const volume = this.ctx.items.get(row.itemId)?.unitM3 ?? 1
      const count = Math.min(row.remaining, action.target === 'recovery' ? Number.MAX_SAFE_INTEGER - this.host.available(row.itemId) : this.host.available(row.itemId), Math.floor(free / Math.max(0.001, volume)))
      if (count > 0) { cargo[row.itemId] = count; free -= count * volume }
    }
    if (!Object.keys(cargo).length) return { ok: false, reason: 'materials' }
    const minutes = shortestTravelMinutes(this.ctx, 'galaxy-hub', PLAYER_STATION_GALAXY_ID)
    if (!Number.isFinite(minutes)) return { ok: false, reason: 'ship' }
    if (action.target === 'recovery') takePlayerStationRecovery(this.g.station, cargo)
    else if (!this.host.take(cargo)) return { ok: false, reason: 'materials' }
    this.g.shipLocks[shipId] = 'population'
    this.g.delivery = { shipId, target: action.target, cargo, progressMs: 0, durationMs: Math.max(1, travelLegMs(this.state, this.ctx, minutes * 2, shipId)) }
    return { ok: true }
  }
  private applyReports() {
    for (const report of this.g.security.reports) if (report.id > this.g.rewardedReportId) {
      frontierReport(this,report)
      if(!report.experience)continue
      if (report.kind === 'raid' && report.outcome === 'victory') this.g.history.defensesWon++
      // 同一次接敌可以由守备、护航或巡逻队接手。按本次出战的整支队伍核验岗位。
      const dispatched = report.kind === 'raid' && report.battleMs
        ? [this.g.security.mission, this.g.security.mission2].find(m =>
          m && m.teamIds.length === report.teamIds.length && m.teamIds.every((id,i) =>
            id === report.teamIds[i] && m.shipIds[i] === report.shipIds?.[i])) : undefined
      applyCrewReport(this.g.crew, report, this.crewHost,
        dispatched?.kind === 'escort' ? 'escort' : dispatched?.kind === 'patrol' ? 'mission' : undefined)
    }
    this.g.rewardedReportId = this.g.security.sequence
  }
  private reconcile() {
    const g = this.g
    advanceStationMiningRoutes(g.miningRoutes!, g.security.clockMs)
    releaseWorkshop(g)
    releaseField(g)
    // An operator released by the last batch is available to queued manual work at this boundary.
    reconcileStationRefining(g.refining, this.refiningHost, 'release')
    reconcileStationManufacturing(g.manufacturing, this.manufacturingHost, 'release')
    reconcilePlayerStation(g.station, this.host); reconcileBuildingPlan(g,this.host); reconcileStationPopulation(g.population, this.populationHost); reconcileStationTraining(g.training, this.trainingHost)
    reconcileStationCrew(g.crew,this.crewHost)
    g.history.refiningPeak = Math.max(g.history.refiningPeak, ...g.refining.runs.map(run => run.batchesDone))
    g.history.manufacturingPeak = Math.max(g.history.manufacturingPeak, ...g.manufacturing.runs.map(run => run.batchesDone))
    resumeWorks(g, this.host, this.developmentHost)
    for (const phase of shiftPhases) {
      reconcileStationRefining(g.refining, this.refiningHost, phase)
      reconcileStationManufacturing(g.manufacturing, this.manufacturingHost, phase)
    }
    reconcileFrontier(this, rt=>{
      if(associationSailing(rt.g))interruptAssociation(rt)
      else if(rt.g.trade?.leg&&rt.g.trade.status==='running')tradeCommand(rt,{kind:'stop'})
    })
    this.applyReports()
    if ((g.workshop || g.orders || g.contract) && siegeNext(this) === 0) assignWorkshop(this)
    const phase = g.siege.war.phase
    const beforeSiege = phase==='warning' && g.siege.war.nextAt<=g.security.clockMs ? {...g.siege.spent} : undefined
    reconcileSiege(this)
    recordWatch(this,phase,beforeSiege)
    this.applyReports()
    g.history.crewGrowthPeak = Math.max(g.history.crewGrowthPeak, ...g.crew.teams.map(team => team.growth))
    reconcileDock(this)
    reconcileAssociation(this)
    if (g.contract) reconcileContract(this)
    reconcileScience(this)
    if (g.workshop || g.orders || g.contract) assignWorkshop(this)
    if(g.field)assignField(this)
    reconcileStationCampaign(g.campaign, this.campaignHost)
    this.dispatchMiningRoutePatrols()
  }
  private freezePower() {
    const g = this.g
    this.segmentWorking = this.workingRequests()
    const construction = developmentPower(g.development, this.developmentHost)
    this.segmentDevelopment = construction.demand
    const power = playerStationPower(g.station, g.station.projects, this.host)
    this.segmentReady = power.receptionReady && power.populationCapacity >= g.population.people.filter(person => person.status !== 'dormant').length
    this.segmentOnline = power.onlineCells
    this.segmentDispatch = researchCompleted(g.research, 'station-dispatch')
    return construction.running
  }
  private releasePower() {
    this.segmentWorking = undefined
    this.segmentDevelopment = undefined
    this.segmentReady = undefined
    this.segmentOnline = undefined
    this.segmentDispatch = undefined
  }
  nextEventMs() {
    if (!this.g.active) return Infinity
    if (this.segmentWorking) return this.eventDelay()
    try {
      this.freezePower()
      return this.eventDelay()
    } finally { this.releasePower() }
  }
  private eventDelay() {
    const g = this.g
    return Math.min(bodyArrivalMs(g.bodyFlights),fieldNext(this),workshopNext(this), g.contract ? contractNext(this) : Infinity, siegeNext(this),frontierNext(g),flightHeld(g,'trade')?Infinity:tradeNext(this),g.frontier.disruption?.service==='berth'?Infinity:dockNext(this),playerStationNextEventMs(g.station, this.host), stationMiningRoutesNextEventMs(g.miningRoutes!, g.security.clockMs),
      flightHeld(g,'people')?Infinity:stationPopulationNextEventMs(g.population), stationTrainingNextEventMs(g.training, this.trainingHost),
      g.frontier.disruption?.service==='industry'?Infinity:stationRefiningNextEventMs(g.refining, this.refiningHost), stationMiningNextEventMs(g.mining, this.miningHost), stationResearchNextEventMs(g.research, this.researchHost),
      stationDevelopmentNextEventMs(g.development, this.developmentHost), stationAcademyNextEventMs(g.academy, this.academyHost), g.frontier.disruption?.service==='industry'?Infinity:stationManufacturingNextEventMs(g.manufacturing, this.manufacturingHost),
      stationCrewNextEventMs(g.crew, this.crewHost), stationSecurityNextEventMs(g.security, this.securityHost), g.delivery&&!flightHeld(g,'delivery') ? g.delivery.durationMs - g.delivery.progressMs : Infinity)
  }
  private checkpoint() {
    const s=this.state
    return {market:s.market, logs:s.logs, ...structuredClone({g:this.g,plan:s.stationSupply, assets:{
      fleet:s.fleet,warehouse:s.warehouse,moduleBay:s.moduleBay,wallet:s.wallet,blueprintStock:s.blueprintStock,
      skillBoostUntilMs:s.skillBoostUntilMs,spentOneTimeRecipes:s.spentOneTimeRecipes,firstShipBuilt:s.firstShipBuilt,firstStats:s.firstStats,
    }})}
  }
  private rollback(before:ReturnType<PlayerStationGameRuntime['checkpoint']>){
    this.state.market=before.market
    this.state.logs=before.logs
    const {fleet,...assets}=before.assets
    for(const id of Object.keys(this.state.fleet))if(!Object.hasOwn(fleet,id))delete this.state.fleet[id]
    for(const [id,saved] of Object.entries(fleet)){
      const current=this.state.fleet[id]
      if(!current)this.state.fleet[id]=saved
      else if(this.g.mining.runs.some(run=>run.shipId===id)||this.g.shipLocks[id]==='dock'||this.g.shipLocks[id]==='trade'){
        for(const key of Object.keys(current))if(!Object.hasOwn(saved,key))Reflect.deleteProperty(current,key)
        Object.assign(current,saved)
      }
    }
    Object.assign(this.state,assets)
    if(before.plan)this.state.stationSupply=before.plan
    else delete this.state.stationSupply
  }
  prepareGameStep() {
    const before = this.checkpoint()
    const until = this.forward(0, before, false, true)
    // No station mutation between preparation and the matching segment in advanceGame.
    return { until, advance: (ms: number) => this.forward(ms, before, !!this.g.orders?.supply) }
  }
  advance(deltaMs: number) {
    if (!this.g.active) return
    if (!safe(deltaMs)) throw new Error('Invalid station elapsed time')
    this.forward(deltaMs, this.checkpoint())
  }
  private forward(deltaMs: number, before: ReturnType<PlayerStationGameRuntime['checkpoint']>, prepared=false, preparing=false) {
    this.researchClock=0
    try {
      if(!prepared){
        this.validateContext()
        this.reconcile()
      }
      if(preparing && this.g.orders?.supply){
        const due=this.nextEventMs()
        if(due>0)return due
      }
      let left = deltaMs, zeroSteps = 0, until = 0
      do {
        const g = this.g, running = this.freezePower()
        const step = Math.min(left, this.eventDelay())
        if (step === 0 && ++zeroSteps > 20) throw new Error('Station event did not settle')
        try {
          if(g.development.batteries)advanceBattery(this,step)
          if(g.field)advanceField(this,step)
          advanceReportedResearch(g.research, this.researchHost, step)
          this.researchClock+=step
          if (this.segmentReady && !g.siege.closed && g.security.guard && !g.security.guard.paused) g.guardServiceMs += step
          advanceStationCrew(g.crew, this.crewHost, step, true); advanceStationSecurity(g.security, this.securityHost, step); advanceStationMiningRoutes(g.miningRoutes!, g.security.clockMs); this.applyReports()
          advanceStationAcademy(g.academy, this.academyHost, step)
          advanceStationTraining(g.training, this.trainingHost, step, true)
          if(!flightHeld(g,'people'))advanceStationPopulation(g.population, this.populationHost, step, true)
          if(g.frontier.disruption?.service!=='industry'){
            advanceStationManufacturing(g.manufacturing, this.manufacturingHost, step, true)
            advanceStationRefining(g.refining, this.refiningHost, step, true)
            if (g.workshop) advanceWorkshop(this, step)
          }
          if(g.frontier.disruption?.service!=='berth')advanceDock(this,step)
          if(!flightHeld(g,'trade'))advanceTrade(this,step)
          if (g.contract) advanceContract(this,step)
          advancePlayerStation(g.station, this.host, step); advanceStationMining(g.mining, this.miningHost, step)
          advanceStationDevelopment(g.development, this.developmentHost, step, running)
          advanceBodyShips(this, step)
          if (g.delivery&&!flightHeld(g,'delivery')) {
            g.delivery.progressMs += step
            if (g.delivery.progressMs >= g.delivery.durationMs) {
              const delivery = g.delivery
              if (delivery.target === 'recovery') this.host.give(delivery.cargo)
              else for (const [id, n] of Object.entries(delivery.cargo)) g.population.sourceMaterials[id] = (g.population.sourceMaterials[id] ?? 0) + n
              delete g.shipLocks[delivery.shipId]; delete g.delivery
            }
          }
        } finally { this.releasePower() }
        this.reconcile()
        left -= step
        if (!left) until = this.nextEventMs()
      } while (left > 0 || until === 0)
      return until
    } catch (error) {
      this.releasePower()
      for (const key of Object.keys(this.g)) delete (this.g as unknown as Record<string, unknown>)[key]
      Object.assign(this.g, before.g)
      this.rollback(before)
      throw error
    }
  }
}

export function advancePlayerStationGame(state: GameState, ctx: SimContext, deltaMs: number) {
  if (!state.playerStation) {
    if (!ancientStationDiscovered(state, ctx)) return
    state.playerStation = createPlayerStationGame(); state.playerStation.discovered = true
  }
  if (ancientStationDiscovered(state, ctx)) state.playerStation.discovered = true
  if (state.playerStation.active) new PlayerStationGameRuntime(state, ctx).advance(deltaMs)
}

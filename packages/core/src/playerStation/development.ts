import type { PlayerStationGameRuntime } from './gameRuntime'
import { BATTERY_CAPACITY, batteryNext } from './stationBattery'
import { transferIndustry, type TransferOrder } from './stationTransfer'
import { advanceWork, workRemaining, validRemainder, stationShape, type StationWork } from './adjacency'
import { STATION_MAX_PEOPLE } from './stationLimits'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL, selectionMaxLevel } from './rules'
import type { PlayerFacilityKind, PlayerStationBill } from './types'

export type DevelopmentKind = 'battery' | 'install' | 'expand' | 'power-upgrade' | 'life-upgrade' | 'repair'
export interface StationDevelopment {
  version: 1
  costVersion?: 2
  expanded: boolean
  outer?: true
  layout?: number[]
  levels: Record<string, 2 | 3 | 4>
  damaged: number[]
  batteries?: Record<string, { charge: number; rescue?: true }>
  projects: { legacyExpansion?:true; remainder?:number; kind: DevelopmentKind; cellIndex?: number; engineerIndices: number[]; durationMs: number; progressMs: number; paused: boolean; spent: Record<string, number> }[]
}
export interface StationDevelopmentHost {
  state?(): StationDevelopment
  runtime?(): PlayerStationGameRuntime
  factor?(cell:number,work:StationWork):number
  built(): boolean
  facility(index: number): PlayerFacilityKind | undefined
  engineers(): readonly number[]
  technology(id: string): boolean
  ready(): boolean
  availablePower(): number
  engineeringLevel(): number
  available(id: string): number
  take(bill: PlayerStationBill): boolean
  takeRepair?(bill: PlayerStationBill): boolean
  installationHeld?(cellIndex: number): boolean
  give(bill: PlayerStationBill): void
  /** 迁移后会让当前人口失去正常供养时，要求界面先确认。 */
  supplyWarning?(action: Extract<DevelopmentAction, { kind: 'layout' }>): boolean
}
export type DevelopmentAction = TransferOrder | { kind: 'rescue-power'; cellIndex: number; enabled: boolean }
  | { kind: 'expand' } | { kind: 'battery' | 'install' | 'power-upgrade' | 'life-upgrade' | 'repair'; cellIndex: number }
  | { kind:'layout'; order:number[]; confirm?: boolean }
  | { kind: 'pause' | 'resume' | 'cancel'; projectIndex: number }
export type DevelopmentReason = 'facility' | 'research' | 'engineer' | 'power' | 'materials' | 'busy' | 'invalid-action' | 'supply-warning'

const legacyBill = { 'min-tritanium': 500_000, 'part-frame': 30_000, 'part-armor-plate': 20_000, 'part-cable': 15_000, 'part-circuit': 15_000, 'part-coolant': 15_000, 'part-gyro': 2_500, 'part-lens': 2_500 }
export const DEVELOPMENT_RULES = {
  expand: { durationMs: 240 * 60_000, engineers: 2, power: 6, technology: 'station-expansion-1',
    bill: scaleBill(PLAYER_STATION_BODY_BILL, 3) },
  'power-upgrade': { durationMs: 60 * 60_000, engineers: 1, power: 4, technology: 'station-power-2',
    bill: { 'min-tritanium': 100_000, 'part-frame': 3_000, 'part-cable': 6_000, 'part-circuit': 3_000, 'part-coolant': 6_000 } },
  'life-upgrade': { durationMs: 90 * 60_000, engineers: 1, power: 4, technology: 'station-life-2',
    bill: { 'min-tritanium': 100_000, 'part-frame': 4_000, 'part-armor-plate': 4_000, 'part-cable': 2_000, 'part-circuit': 4_000, 'part-coolant': 6_000 } },
} as const
const REPAIR = {
  power: { durationMs: 15 * 60_000, bill: { 'part-cable': 400, 'part-circuit': 200, 'part-coolant': 400 } },
  'life-support': { durationMs: 20 * 60_000, bill: { 'part-armor-plate': 400, 'part-circuit': 400, 'part-coolant': 600 } },
  service: { durationMs: 10 * 60_000, bill: { 'part-circuit': 500, 'part-cable': 200, 'part-lens': 100 } },
} as const
export function essentialFacility(kind: PlayerFacilityKind) {
  return Object.hasOwn(REPAIR, kind)
}
export function facilityRepair(kind: PlayerFacilityKind, staffed = false) {
  const task = essentialFacility(kind) ? { ...REPAIR[kind as keyof typeof REPAIR], engineers: 0 }
    : { durationMs: (staffed ? 20 : 40) * 60_000, engineers: staffed ? 1 : 0, bill: { 'repairkit-civ': 5 } }
  return { ...task, power: 0, technology: '' }
}
export function createStationDevelopment(): StationDevelopment { return { version: 1, costVersion: 2, expanded: false, levels: {}, damaged: [], projects: [] } }
export function stationSlots(state:StationDevelopment,cellIndex:number) {
  return state.levels[String(cellIndex)]??1
}
export function installTechnology(facility:PlayerFacilityKind,n:number) {
  if(facility==='berth') return 'station-double-berth'
  if(facility==='shipyard') return 'station-twin-yard'
  if(facility==='research') return 'station-truss'
  if(facility==='training'||facility==='selection') return 'station-simulation'
  return n===1?'station-equipment':'station-supplies'
}
function production(k?:PlayerFacilityKind){return k==='refinery'||k==='manufacturing'}
export function maxLevel(kind:PlayerFacilityKind, state:StationDevelopment){
  if(kind==='berth'||kind==='shipyard') return state.expanded?2:1
  if(kind==='selection') return selectionMaxLevel(stationShape(state))
  if(kind==='power'||kind==='life-support') return state.outer?4:state.expanded?3:2
  if(production(kind)) return state.outer?3:state.expanded?2:1
  return state.outer&&(kind==='training'||kind==='research')?2:1
}
function validLayout(ids:unknown,size:number):ids is number[]{
  return Array.isArray(ids)&&ids.length===size&&new Set(ids).size===size&&Array.from(ids).every(n=>Number.isInteger(n)&&n>=0&&n<size)
}
function scaleBill(bill:PlayerStationBill,factor:number){
  return Object.fromEntries(Object.entries(bill).map(([k,n])=>[k,n*factor]))
}
export function developmentSpec(kind: DevelopmentKind, cellIndex: number | undefined, host: StationDevelopmentHost) {
  const facility = cellIndex === undefined ? undefined : host.facility(cellIndex)
  const d=host.state?.()
  const level=d&&cellIndex!==undefined?stationSlots(d,cellIndex):1
  if(kind==='expand'){
    const base=DEVELOPMENT_RULES.expand
    return d?.expanded ? {...base,technology:'station-truss',durationMs:360*60_000,bill:scaleBill(PLAYER_STATION_BODY_BILL,10)}:base
  }
  if (kind === 'battery') {
    if (facility !== 'power' || !d?.expanded || d.batteries?.[cellIndex!]) return
    return { ...DEVELOPMENT_RULES['power-upgrade'], technology: 'station-battery' }
  }
  if(kind==='install'){
    if(!facility||!d||(!production(facility)&&facility!=='berth'&&facility!=='shipyard'&&facility!=='training'&&facility!=='research'&&facility!=='selection')||level>=maxLevel(facility,d))return undefined
    return {durationMs:45*60_000*level,engineers:1,power:4,technology:installTechnology(facility,level),bill:scaleBill(PLAYER_FACILITIES[facility].bill,level)}
  }
  if (kind !== 'repair') {
    const base=DEVELOPMENT_RULES[kind]
    return level===1 ? base : {...base,technology:kind==='power-upgrade'?'station-grid':'station-habitat',durationMs:level*base.durationMs,bill:scaleBill(base.bill,level)}
  }
  if (!facility) return undefined
  if (essentialFacility(facility)) return facilityRepair(facility)
  const assigned = d?.projects.find(p => p.kind === 'repair' && p.cellIndex === cellIndex)
  const staffed = assigned ? !!assigned.engineerIndices.length
    : host.ready() && host.engineers().some(n => !d?.projects.some(p => p.engineerIndices.includes(n)))
  return facilityRepair(facility, staffed)
}
export function developmentBill(kind: DevelopmentKind, cellIndex: number | undefined, host: StationDevelopmentHost) {
  const spec = developmentSpec(kind, cellIndex, host)
  if (!spec) return undefined
  const level = host.engineeringLevel()
  if (!Number.isInteger(level) || level < 0 || level > 5) throw new Error('Invalid engineering level')
  return Object.fromEntries(Object.entries(spec.bill).map(([id, n]) => [id, Math.ceil(n * (kind === 'repair' ? 100 : 100 - 8 * level) / 100)]))
}
export function developmentPower(state: StationDevelopment, host: StationDevelopmentHost) {
  if (state.projects.length === 0) return { running: new Set<number>(), demand: 0 }
  const available = host.availablePower()
  let left = available
  const running = new Set<number>()
  state.projects.forEach((project, index) => {
    const spec = developmentSpec(project.kind, project.cellIndex, host)
    if (!spec || project.paused || project.kind !== 'repair' && (!host.ready() || project.engineerIndices.some(person => !host.engineers().includes(person))
      || project.cellIndex !== undefined && (state.damaged.includes(project.cellIndex) || host.installationHeld?.(project.cellIndex)))) return
    if (left >= spec.power) { left -= spec.power; running.add(index) }
  })
  return { running, demand: available - left }
}
export function stationDevelopmentCommand(state: StationDevelopment, host: StationDevelopmentHost, action: DevelopmentAction): { ok: true } | { ok: false; reason: DevelopmentReason } {
  if (action.kind === 'transfer') {
    const runtime = host.runtime?.()
    if (!runtime || runtime.g.development !== state) return { ok: false, reason: 'invalid-action' }
    return transferIndustry(runtime, action)
  }
  if (action.kind === 'rescue-power') {
    const battery = state.batteries?.[action.cellIndex]
    if (!host.technology('station-rescue-power')) return { ok: false, reason: 'research' }
    if (typeof action.enabled !== 'boolean' || !Number.isInteger(action.cellIndex) || !battery || host.facility(action.cellIndex) !== 'power')
      return { ok: false, reason: 'facility' }
    if (action.enabled) battery.rescue = true
    else delete battery.rescue
    return { ok: true }
  }
  if(action.kind==='layout'){
    if(!host.built()||!validLayout(action.order,stationShape(state)))return {ok:false,reason:'invalid-action'}
    if(!action.confirm&&host.supplyWarning?.(action))return {ok:false,reason:'supply-warning'}
    state.layout=[...action.order]
    return {ok:true}
  }
  if (action.kind === 'pause' || action.kind === 'resume' || action.kind === 'cancel') {
    const project = state.projects[action.projectIndex]
    if (!Number.isInteger(action.projectIndex) || !project) return { ok: false, reason: 'invalid-action' }
    if (action.kind !== 'cancel') project.paused = action.kind === 'pause'
    else {
      const refund = Object.fromEntries(Object.entries(project.spent).map(([id, n]) => [id, Number(BigInt(n) * BigInt(project.durationMs - project.progressMs) / BigInt(project.durationMs))]))
      host.give(refund); state.projects.splice(action.projectIndex, 1)
    }
    return { ok: true }
  }
  if (!['battery', 'expand', 'power-upgrade', 'life-upgrade', 'install', 'repair'].includes(action.kind)) return { ok: false, reason: 'invalid-action' }
  const kind = action.kind as DevelopmentKind, cellIndex = 'cellIndex' in action ? action.cellIndex : undefined
  const facility = cellIndex === undefined ? undefined : host.facility(cellIndex)
  if (!host.built() || kind === 'expand' && (state.outer || state.expanded && !host.state) || kind !== 'expand' && (!Number.isInteger(cellIndex) || !facility)
    || kind === 'battery' && state.damaged.includes(cellIndex!)
    || kind === 'power-upgrade' && facility !== 'power' || kind === 'life-upgrade' && facility !== 'life-support'
    || (kind.endsWith('upgrade') || kind==='install') && (stationSlots(state,cellIndex!) >= maxLevel(facility!,state) || state.damaged.includes(cellIndex!))
    || kind === 'repair' && !state.damaged.includes(cellIndex!)) return { ok: false, reason: 'facility' }
  if (state.projects.some(project => kind === 'expand' ? project.kind === 'expand'
    : kind === 'repair' ? project.kind === 'repair' : project.cellIndex === cellIndex)) return { ok: false, reason: 'busy' }
  const spec = developmentSpec(kind, cellIndex, host), spent = developmentBill(kind, cellIndex, host)
  if (!spec || !spent) return { ok: false, reason: 'facility' }
  if (spec.technology && !host.technology(spec.technology)) return { ok: false, reason: 'research' }
  const used = state.projects.flatMap(project => project.engineerIndices)
  const people = [...new Set(host.engineers())].filter(index => Number.isInteger(index) && index >= 0 && index < STATION_MAX_PEOPLE && !used.includes(index)).slice(0, spec.engineers)
  if (people.length < spec.engineers || spec.engineers > 0 && !host.ready()) return { ok: false, reason: 'engineer' }
  const power = developmentPower(state, host)
  if (host.availablePower() - power.demand < spec.power) return { ok: false, reason: 'power' }
  if (!(kind === 'repair' && host.takeRepair ? host.takeRepair(spent) : host.take(spent))) return { ok: false, reason: 'materials' }
  state.projects.push({ kind, ...(cellIndex === undefined ? {} : { cellIndex }), engineerIndices: people,
    durationMs: spec.durationMs, progressMs: 0, paused: false, spent })
  return { ok: true }
}
function devFactor(job:StationDevelopment['projects'][number],host:StationDevelopmentHost){
  return job.cellIndex===undefined?1:host.factor?.(job.cellIndex,job.kind==='install'?'install':job.kind==='repair'?'repair':'upgrade')??1
}
export function stationDevelopmentNextEventMs(state: StationDevelopment, host: StationDevelopmentHost) {
  const battery = state.batteries && host.runtime ? batteryNext(host.runtime()) : Infinity
  return Math.min(battery, ...[...developmentPower(state, host).running].map(index => workRemaining(state.projects[index],state.projects[index].durationMs,devFactor(state.projects[index],host))))
}
export function advanceStationDevelopment(state: StationDevelopment, host: StationDevelopmentHost, deltaMs: number, running = developmentPower(state, host).running): void {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid development elapsed time')
  state.projects.forEach((project, index) => {
    if (running.has(index)) {
      const factor=devFactor(project,host)
      advanceWork(project,Math.min(deltaMs,workRemaining(project,project.durationMs,factor)),factor)
      if(project.progressMs>=project.durationMs)project.progressMs=project.durationMs
    }
    if (project.progressMs !== project.durationMs) return
    if (project.kind === 'expand') {
      if(state.expanded)state.outer=true
      state.expanded=true
      if(state.layout)while(state.layout.length<stationShape(state))state.layout.push(state.layout.length)
    }
    else if (project.kind === 'battery') (state.batteries ??= {})[project.cellIndex!] = { charge: 0 }
    else if (project.kind === 'repair') state.damaged = state.damaged.filter(index => index !== project.cellIndex)
    else state.levels[String(project.cellIndex)] = (stationSlots(state,project.cellIndex!)+1) as 2|3|4
  })
  state.projects = state.projects.filter(project => project.progressMs < project.durationMs)
}
export function cleanStationDevelopment(value: unknown, host: StationDevelopmentHost): StationDevelopment {
  const invalid = (): never => { throw new Error('Invalid station development snapshot') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const raw = value as StationDevelopment
  if (raw.costVersion !== undefined && raw.costVersion !== 2) return invalid()
  if (raw.version !== 1 || typeof raw.expanded !== 'boolean' || !raw.levels || typeof raw.levels !== 'object' || Array.isArray(raw.levels)
    || !Array.isArray(raw.damaged) || !Array.isArray(raw.projects) || raw.projects.length > 26 || raw.outer!==undefined && (!raw.expanded||raw.outer!==true||!host.technology('station-truss')) || raw.layout!==undefined && !validLayout(raw.layout,stationShape(raw))) return invalid()
  const validCell = (index: number) => Number.isInteger(index) && index >= 0 && index < stationShape(raw) && !!host.facility(index)
  for(const [key,level] of Object.entries(raw.levels)){
    const n=Number(key), f=host.facility(n)
    if(String(n)!==key||!validCell(n)||!f||!Number.isInteger(level)||level<2||level>maxLevel(f,raw))return invalid()
    if(f==='power'||f==='life-support'){
      if(level>=3&&!host.technology(f==='power'?'station-grid':'station-habitat'))return invalid()
    }else for(let i=1;i<level;i++)if(!host.technology(installTechnology(f,i)))return invalid()
  }
  if (new Set(raw.damaged).size !== raw.damaged.length || raw.damaged.some(index => !validCell(index))) return invalid()
  const state: StationDevelopment = { version: 1, costVersion: 2, expanded: raw.expanded, ...(raw.layout?{layout:[...raw.layout]}:{}), ...(raw.outer?{outer:true as const}:{}), levels: { ...raw.levels }, damaged: [...raw.damaged], projects: [] }
  if (raw.batteries !== undefined) {
    if (!state.expanded || !host.technology('station-battery') || !raw.batteries
      || typeof raw.batteries !== 'object' || Array.isArray(raw.batteries)) return invalid()
    state.batteries = {}
    for (const [key, value] of Object.entries(raw.batteries)) {
      const index = Number(key)
      if (String(index) !== key || !validCell(index) || host.facility(index) !== 'power' || !value
        || Object.keys(value).some(k => k !== 'charge' && k !== 'rescue')
        || !Number.isSafeInteger(value.charge) || value.charge < 0 || value.charge > BATTERY_CAPACITY
        || value.rescue !== undefined && (value.rescue !== true || !host.technology('station-rescue-power'))) return invalid()
      state.batteries[key] = { ...value }
    }
  }
  for (const project of raw.projects) {
    if (!project || !['battery', 'expand', 'power-upgrade', 'life-upgrade', 'install', 'repair'].includes(project.kind)) return invalid()
    const spec = project.kind === 'repair' && validCell(project.cellIndex!)
      ? facilityRepair(host.facility(project.cellIndex!)!, project.engineerIndices?.length === 1)
      : developmentSpec(project.kind, project.cellIndex, {...host,state:()=>state})
    if (!spec || !validRemainder(project.remainder) || project.durationMs !== spec.durationMs || !Number.isSafeInteger(project.progressMs) || project.progressMs < 0 || project.progressMs >= project.durationMs
      || typeof project.paused !== 'boolean' || !Array.isArray(project.engineerIndices) || project.engineerIndices.length !== spec.engineers
      || project.engineerIndices.some(index => !Number.isInteger(index) || index < 0 || index >= STATION_MAX_PEOPLE || !host.engineers().includes(index))
      || !project.spent || typeof project.spent !== 'object' || Array.isArray(project.spent)) return invalid()
    if (project.kind === 'expand' ? raw.outer || project.cellIndex !== undefined : !validCell(project.cellIndex!)) return invalid()
    if (project.kind === 'power-upgrade' && host.facility(project.cellIndex!) !== 'power' || project.kind === 'life-upgrade' && host.facility(project.cellIndex!) !== 'life-support'
      || (project.kind.endsWith('upgrade')||project.kind==='install') && stationSlots(state,project.cellIndex!)>=maxLevel(host.facility(project.cellIndex!)!,state)
      || project.kind === 'repair' && !state.damaged.includes(project.cellIndex!) || spec.technology && !host.technology(spec.technology)) return invalid()
    if (project.legacyExpansion !== undefined && (project.legacyExpansion !== true || project.kind !== 'expand')) return invalid()
    const legacy = project.kind === 'expand' && (raw.costVersion === undefined || project.legacyExpansion === true)
    const matches = [0, 1, 2, 3, 4, 5].some(level => {
      const bill = legacy
        ? Object.fromEntries(Object.entries(legacyBill).map(([id,n]) => [id, Math.ceil(n * (state.expanded ? 2 : 1) * (100 - 8 * level) / 100)]))
        : developmentBill(project.kind, project.cellIndex, { ...host, state:()=>state, engineeringLevel: () => level })!
      return Object.keys(bill).length === Object.keys(project.spent).length && Object.entries(bill).every(([id, n]) => project.spent[id] === n)
    })
    if (!matches || state.projects.some(entry => project.kind === 'expand' ? entry.kind === 'expand'
      : entry.cellIndex === project.cellIndex && (entry.kind === 'repair') === (project.kind === 'repair'))) return invalid()
    state.projects.push({ ...(legacy ? {legacyExpansion:true} : {}), ...(project.remainder ? {remainder:project.remainder}:{}), kind: project.kind, ...(project.cellIndex===undefined?{}:{cellIndex:project.cellIndex}), engineerIndices: [...project.engineerIndices], durationMs: project.durationMs, progressMs: project.progressMs, paused: project.paused, spent: { ...project.spent } })
  }
  const engineers = state.projects.flatMap(project => project.engineerIndices)
  if (new Set(engineers).size !== engineers.length) return invalid()
  return state
}

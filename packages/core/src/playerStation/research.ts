import { SCIENCE_CATALOG, isMastery, isReview, scienceProject, experiment, type ScienceBill } from './scienceCatalog'
import { HOUR, MASTERY_HOURS, masteryStage } from './masteryRate'
import { cleanProgram, newProgram, rotationRemaining, validDose, validSupply, type ScienceProgram, type ScienceHost, type SupplyPolicy } from './sciencePlan'
export { EXPERIMENT_RESEARCH } from './scienceCatalog'
import { workRemaining, advanceWork, validRemainder, type StationWork } from './adjacency'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'
export const STATION_FIRST_RESEARCH = Object.freeze({ id: 'station-expansion-1', durationMs: 60 * 60_000 } as const)
/** 六项基础科研互不设前置，也不向宿主收取材料。 */
export const STATION_RESEARCH_CATALOG = Object.freeze([
  STATION_FIRST_RESEARCH,
  Object.freeze({ id: 'station-power-2', durationMs: 120 * 60_000 } as const),
  Object.freeze({ id: 'station-life-2', durationMs: 120 * 60_000 } as const),
  Object.freeze({ id: 'station-manufacturing', durationMs: 90 * 60_000 } as const),
  Object.freeze({ id: 'station-training', durationMs: 90 * 60_000 } as const),
  Object.freeze({ id: 'station-warning', durationMs: 60 * 60_000 } as const),
] as const)
const advanced = <I extends string>(id:I, minutes:number, requirements: string[]) => ({id, durationMs:minutes*60000, requirements})
export const STATION_ADVANCED_RESEARCH = [
  advanced('station-grid',120,['station-power-2']),
  advanced('station-truss',240,['station-expansion-1']),
  advanced('station-shipyard',240,['station-manufacturing','station-expansion-1']),
  advanced('station-berth',120,['station-warning','station-manufacturing']),
  advanced('station-habitat',120,['station-life-2']),
  advanced('station-equipment',150,['station-manufacturing']),
  advanced('station-supplies',150,['station-manufacturing']),
  advanced('station-dispatch',90,[]),
  advanced('station-observation',90,['station-warning']),
  advanced('station-routing',120,['station-observation']),
  advanced('station-simulation',150,['station-training']),
  advanced('station-joint',180,['station-simulation','station-observation']),
  advanced('station-refit',180,['station-berth','station-equipment']),
] as const
type AdvancedCategory = 'engineering' | 'industry' | 'defense'
const categories: Record<typeof STATION_ADVANCED_RESEARCH[number]['id'], AdvancedCategory> = {
  'station-grid': 'engineering', 'station-truss': 'engineering', 'station-shipyard': 'engineering', 'station-berth': 'engineering',
  'station-habitat': 'industry', 'station-equipment': 'industry', 'station-supplies': 'industry', 'station-dispatch': 'industry',
  'station-observation': 'defense', 'station-routing': 'defense', 'station-simulation': 'defense', 'station-joint': 'defense',
  'station-refit': 'industry',
}
export function stationResearchCategory(id: string) {
  const extra = scienceProject(id)
  if (extra) return extra.category
  return Object.hasOwn(categories, id) ? categories[id as keyof typeof categories] : 'basic'
}
export const ALL_STATION_RESEARCH = [...STATION_RESEARCH_CATALOG,...STATION_ADVANCED_RESEARCH]
export const RESEARCH_OPTIONS = [...ALL_STATION_RESEARCH, ...SCIENCE_CATALOG]
export type StationResearchProjectId = typeof RESEARCH_OPTIONS[number]['id']
export function researchNeeds(state:StationResearch, id:string, host: StationResearchHost){
  const extra=scienceProject(id)
  const needs = (extra ?? STATION_ADVANCED_RESEARCH.find(p=>p.id===id))?.requirements.filter(key=>!researchCompleted(state,key))??[]
  if (extra) {
    const status=state.projectId===id?state:state.archives[extra.id]
    if (!host.science || (!host.science.expanded() && (!isMastery(id) || (status?.progressMs??0)>=12*HOUR))
      || host.permitted?.(id)===false || isReview(id) && !host.science.reviewReady(id)) needs.push('operation')
  }
  if (!host.permitted?.(id) && STATION_ADVANCED_RESEARCH.some(p=>p.id===id)) needs.push('operation')
  return needs
}
export interface StationResearchProgress { remainder?:number; progressMs: number; completed: boolean }

export interface StationResearch extends StationResearchProgress {
  program?: ScienceProgram
  version: 2
  projectId: StationResearchProjectId
  /** 仅保存非当前项目；未开始的项目无需记录。 */
  archives: Partial<Record<StationResearchProjectId, StationResearchProgress>>
  queue: StationResearchProjectId[]
  parallel?: { cellIndex:number; personIndex:number; paused:boolean; projectId:StationResearchProjectId; slot?:number }
  /** 第三条及之后的研究线。旧档的 parallel 作为第二条线继续保留。 */
  parallels?: { cellIndex:number; personIndex:number; paused:boolean; projectId:StationResearchProjectId; slot?:number }[]
  assignment?: { cellIndex: number; personIndex: number; paused: boolean }
}
export interface StationResearchHost {
  science?: ScienceHost
  factor?(cell:number,work:StationWork):number
  slots?(cell:number):number
  permitted?(id:string):boolean
  /** 已接收且取得基础研究资格的身份，不复制人口或资格账。 */
  researchers(): readonly number[]
  personAvailable(index: number): boolean
  facilityAvailable(cellIndex: number): boolean
  /** 宿主统一检查生活保障、中心与研究室作业供电。 */
  powered(cellIndex: number): boolean
  damageHeld?(cellIndex: number, slot: number): boolean
}
export type StationResearchAction = { kind: 'assign'; cellIndex: number; personIndex: number; projectId?: string }
  | { kind:'plan'; projects:string[]; level:number; supply:SupplyPolicy; cover?:boolean; insert?:boolean; second?:boolean; cellIndex?:number; personIndex?:number }
  | { kind:'dose'; user:string; left:number; keep:number }
  | { kind:'parallel'; projectId:string; cellIndex:number; personIndex:number; slot?:number }
  | { kind:'parallel-pause'|'parallel-resume'|'parallel-release'; projectId?:string }
  | { kind: 'enqueue'; projectId: string }
  | { kind: 'sequence'; projectId: string }
  | { kind: 'remove'; index: number }
  | { kind: 'move'; fromIndex: number; toIndex: number }
  | { kind: 'pause' | 'resume' | 'release' }
export type StationResearchReason = 'person' | 'facility' | 'power' | 'paused' | 'unassigned' | 'completed' | 'busy'
  | 'invalid-action' | 'project' | 'queued' | 'invalid-index'

export function createStationResearch(): StationResearch {
  return { version: 2, projectId: STATION_FIRST_RESEARCH.id, progressMs: 0, completed: false, archives: {}, queue: [] }
}
export function researchParallelLines(state: StationResearch) {
  return [state.parallel, ...(state.parallels ?? [])].filter((line): line is NonNullable<StationResearch['parallel']> => !!line)
}
function researchProject(id: unknown) {
  return RESEARCH_OPTIONS.find(project => project.id === id)
}
export function researchProgress(state: StationResearch, id: StationResearchProjectId): StationResearchProgress {
  return id === state.projectId ? state : state.archives[id] ?? { progressMs: 0, completed: false }
}
export function researchCompleted(state: StationResearch, id: string): boolean {
  const project = researchProject(id)
  return !!project && researchProgress(state, project.id).completed
}
function selectResearch(state: StationResearch, id: StationResearchProjectId): void {
  if (id === state.projectId) return
  const progress = researchProgress(state, id)
  state.archives[state.projectId] = { ...(state.remainder ? {remainder:state.remainder}:{}), progressMs: state.progressMs, completed: state.completed }
  delete state.archives[id]
  state.projectId = id
  if(progress.remainder) state.remainder=progress.remainder; else delete state.remainder
  state.progressMs = progress.progressMs
  state.completed = progress.completed
}
function nextResearch(state: StationResearch): void {
  const next = state.queue.shift()
  if (next) selectResearch(state, next)
  else delete state.assignment
}
function removeParallel(state: StationResearch, projectId: string): void {
  if (state.parallel?.projectId === projectId) {
    const [next, ...rest] = state.parallels ?? []
    if (next) state.parallel = next
    else delete state.parallel
    if (rest.length) state.parallels = rest
    else delete state.parallels
    return
  }
  if (state.parallels?.some(line => line.projectId === projectId)) {
    state.parallels = state.parallels.filter(line => line.projectId !== projectId)
    if (!state.parallels.length) delete state.parallels
  }
}
function lineSlot(state: StationResearch, cellIndex: number, requested?: number): number | undefined {
  const used = new Set<number>()
  if (state.assignment?.cellIndex === cellIndex) used.add(0)
  for (const line of researchParallelLines(state)) if (line.cellIndex === cellIndex) used.add(line.slot ?? 1)
  if (requested !== undefined) return used.has(requested) ? undefined : requested
  for (let slot = 0; slot < 4; slot++) if (!used.has(slot)) return slot
  return undefined
}
export function yieldIdleReview(state:StationResearch) {
  if(state.projectId==='atlas-a' && state.queue.length)nextResearch(state)
  if(state.queue.includes('atlas-a'))state.queue=state.queue.filter(id=>id!=='atlas-a')
}
function validQueueIndex(index: number, queue: readonly string[]): boolean {
  return Number.isSafeInteger(index) && index >= 0 && index < queue.length
}
export function stationResearchBlock(state: StationResearch, host: StationResearchHost, id=state.projectId): StationResearchReason | undefined {
  if (state.completed) return 'completed'
  const assignment = state.assignment
  if (!assignment) return 'unassigned'
  if (researchNeeds(state,id,host).length) return 'project'
  if (assignment.paused) return 'paused'
  if (!host.researchers().includes(assignment.personIndex) || !host.personAvailable(assignment.personIndex)) return 'person'
  if (!host.facilityAvailable(assignment.cellIndex) || host.damageHeld?.(assignment.cellIndex, 0)) return 'facility'
  if (!host.powered(assignment.cellIndex)) return 'power'
  return undefined
}
export function researchSequence(state:StationResearch,id:string) {
  const ordered:StationResearchProjectId[]=[]
  const seen=new Set<string>()
  const visit=(key:string)=>{
    const def=researchProject(key)
     if (!def || seen.has(key) || researchParallelLines(state).some(line=>line.projectId===key) || researchCompleted(state,key)) return
    seen.add(key)
    if ('requirements' in def) def.requirements.forEach(visit)
    ordered.push(def.id)
  }
  visit(id)
  return ordered
}

function orderResearch(s:StationResearch, projects=[s.projectId,...s.queue]) {
  if(projects.length===1&&projects[0]===s.projectId&&!s.queue.length)return
  const pending=new Set(projects)
  if(s.assignment && isReview(s.projectId) && researchParallelLines(s).some(line=>isReview(line.projectId))
    && projects.some(id=>!isReview(id)))pending.delete(s.projectId)
  const ordered:StationResearchProjectId[]=[]
  for(const id of projects)if(pending.has(id)){
    for(const key of researchSequence(s,id))if(pending.delete(key))ordered.push(key)
  }
  selectResearch(s,ordered[0])
  s.queue=ordered.slice(1)
}

export function stationResearchCommand(state: StationResearch, host: StationResearchHost, action: StationResearchAction): { ok: true } | { ok: false; reason: StationResearchReason } {
  if(action.kind==='plan')return planResearch(state,host,action)
  if(action.kind==='dose'){
    if(!host.science || typeof action.user!=='string' || !validDose(action.user,action.left,action.keep)
      || action.left>0 && action.user!=='pilot' && !host.researchers().includes(+action.user))return {ok:false,reason:'person'}
    const p=state.program??=newProgram()
    if(action.left)p.doses[action.user]={left:action.left,keep:action.keep}
    else delete p.doses[action.user]
    return {ok:true}
  }
  if((action.kind==='sequence'||action.kind==='enqueue')&&isReview(action.projectId)&&!host.science?.reviewReady(action.projectId))return {ok:false,reason:'project'}
  if (action.kind==='sequence') {
    const ordered=researchSequence(state,action.projectId)
    if (!ordered.length) return {ok:false,reason:'project'}
    const others=state.queue.filter(id=>!ordered.includes(id))
    if (state.assignment && !ordered.includes(state.projectId)) {
      state.queue=[...ordered,...others]
    } else {
      const [first,...queue]=ordered
      if (!state.completed && (state.progressMs || state.remainder || state.program?.goals[state.projectId]) && !ordered.includes(state.projectId)) queue.push(state.projectId)
      selectResearch(state,first)
      state.queue=[...queue,...others]
    }
    orderResearch(state)
    return {ok:true}
  }
  if(action.kind==='parallel'){
    const p=researchProject(action.projectId)
    if(!p || p.id===state.projectId || researchParallelLines(state).some(line=>line.projectId===p.id) || researchCompleted(state,p.id) || state.queue.includes(p.id) || researchNeeds(state,p.id,host).length) return {ok:false,reason:'project'}
    if(!host.facilityAvailable(action.cellIndex)) return {ok:false,reason:'facility'}
    const slot = lineSlot(state, action.cellIndex, action.slot)
    if(slot === undefined || slot >= (host.slots?.(action.cellIndex) ?? 1)) return {ok:false,reason:'facility'}
    if(action.personIndex===state.assignment?.personIndex || researchParallelLines(state).some(line=>line.personIndex===action.personIndex)
      || !host.researchers().includes(action.personIndex) || !host.personAvailable(action.personIndex)) return {ok:false,reason:'person'}
    state.archives[p.id] ??= {progressMs:0,completed:false}
    const line = {cellIndex:action.cellIndex, personIndex:action.personIndex,paused:false,projectId:p.id, slot}
    if (!state.parallel) state.parallel=line
    else (state.parallels ??= []).push(line)
    return {ok:true}
  }
  if(action.kind==='parallel-pause'||action.kind==='parallel-resume'||action.kind==='parallel-release'){
    const parallel = action.projectId ? researchParallelLines(state).find(line=>line.projectId===action.projectId) : state.parallel
    if(!parallel) return {ok:false,reason:'unassigned'}
    if(action.kind==='parallel-release') removeParallel(state,parallel.projectId)
    else parallel.paused=action.kind==='parallel-pause'
    return {ok:true}
  }
  if (action.kind === 'assign') {
    const project = researchProject(action.projectId === undefined ? state.projectId : action.projectId)
    if (!project) return { ok: false, reason: 'project' }
    if (researchCompleted(state, project.id)) return { ok: false, reason: 'completed' }
    if (state.assignment || researchParallelLines(state).some(line => line.projectId===project.id || line.personIndex===action.personIndex)) return { ok: false, reason: 'busy' }
    if(researchNeeds(state,project.id,host).length) return {ok:false,reason:'project'}
    if (!Number.isInteger(action.cellIndex) || action.cellIndex < 0 || action.cellIndex >= STATION_MAX_CELLS || !host.facilityAvailable(action.cellIndex)) return { ok: false, reason: 'facility' }
    if (!Number.isInteger(action.personIndex) || action.personIndex < 0 || action.personIndex >= STATION_MAX_PEOPLE
      || !host.researchers().includes(action.personIndex) || !host.personAvailable(action.personIndex)) return { ok: false, reason: 'person' }
    selectResearch(state, project.id)
    state.queue = state.queue.filter(id => id !== project.id)
    state.assignment = { cellIndex: action.cellIndex, personIndex: action.personIndex, paused: false }
  } else if (action.kind === 'enqueue') {
    const project = researchProject(action.projectId)
    if (!project) return { ok: false, reason: 'project' }
    if (researchCompleted(state, project.id)) return { ok: false, reason: 'completed' }
    if (researchParallelLines(state).some(line=>line.projectId===project.id) || project.id === state.projectId) return { ok: false, reason: 'busy' }
    if (state.queue.includes(project.id)) return { ok: false, reason: 'queued' }
    state.queue.push(project.id)
    if (state.completed) nextResearch(state)
    orderResearch(state)
  } else if (action.kind === 'remove') {
    if (!validQueueIndex(action.index, state.queue)) return { ok: false, reason: 'invalid-index' }
    const [removed]=state.queue.splice(action.index, 1)
    if(state.program)delete state.program.goals[removed]
  } else if (action.kind === 'move') {
    if (!validQueueIndex(action.fromIndex, state.queue) || !validQueueIndex(action.toIndex, state.queue)) return { ok: false, reason: 'invalid-index' }
    const [projectId] = state.queue.splice(action.fromIndex, 1)
    state.queue.splice(action.toIndex, 0, projectId)
    orderResearch(state)
  } else {
    if (action.kind !== 'pause' && action.kind !== 'resume' && action.kind !== 'release') return { ok: false, reason: 'invalid-action' }
    if (!state.assignment) return { ok: false, reason: 'unassigned' }
    if (action.kind === 'release') {
      host.science?.releaseRotation?.()
      delete state.assignment
    }
    else state.assignment.paused = action.kind === 'pause'
  }
  return { ok: true }
}
function factorFor(host:StationResearchHost, cell:number, project:string){
  return host.factor?.(cell,stationResearchCategory(project)==='defense'?'defenseResearch':'research')??1
}
function parallelReady(s:StationResearch,h:StationResearchHost, p:NonNullable<StationResearch['parallel']>){
  const slot=p.slot ?? 1
  return !p.paused && !h.damageHeld?.(p.cellIndex, slot) && h.facilityAvailable(p.cellIndex) && h.powered(p.cellIndex) && h.personAvailable(p.personIndex)
    && h.researchers().includes(p.personIndex) && slot < (h.slots?.(p.cellIndex)??1) && !researchNeeds(s,p.projectId,h).length ? p:undefined
}
export function stationResearchNextEventMs(state: StationResearch, host: StationResearchHost) {
  if(host.science)return scienceTiming(state,host).next
  const times = [stationResearchBlock(state,host) ? Infinity : workRemaining(state,researchProject(state.projectId)!.durationMs,factorFor(host,state.assignment!.cellIndex,state.projectId))]
  for (const line of researchParallelLines(state)) {
    const ready=parallelReady(state,host,line)
    if(ready)times.push(workRemaining(state.archives[ready.projectId]!, researchProject(ready.projectId)!.durationMs, factorFor(host,ready.cellIndex,ready.projectId)))
  }
  return Math.min(...times)
}
export function advanceStationResearch(state: StationResearch, host: StationResearchHost, deltaMs: number, _deferBoundary = false): void {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid research elapsed time')
  if(host.science){if(deltaMs>0)advanceScience(state,host,deltaMs);return}
  const lines=researchParallelLines(state), first=!stationResearchBlock(state,host)
  function tick(job: StationResearchProgress,id: StationResearchProjectId,cell:number){
    const limit=researchProject(id)!.durationMs, f=factorFor(host,cell,id)
    advanceWork(job, Math.min(deltaMs,workRemaining(job,limit,f)),f)
    if(job.progressMs>=limit){job.progressMs=limit;delete job.remainder;job.completed=true}
    return job.completed
  }
  if (first && tick(state,state.projectId,state.assignment!.cellIndex)) nextResearch(state)
  for (const line of lines) {
    const ready=parallelReady(state,host,line)
    if(ready && tick(state.archives[ready.projectId]!,ready.projectId,ready.cellIndex)) removeParallel(state,ready.projectId)
  }
}
export function stationResearchView(state: StationResearch, host: StationResearchHost) {
  const durationMs = researchProject(state.projectId)!.durationMs
  const factor = state.assignment ? factorFor(host, state.assignment.cellIndex, state.projectId) : 1
  const parallel = state.parallel
  const parallels = researchParallelLines(state)
  return { projectId: state.projectId, progressMs: state.progressMs, completed: state.completed,
    assignment: state.assignment ? { ...state.assignment } : undefined,
    durationMs, remainingMs: workRemaining(state, durationMs, factor), blocked: stationResearchBlock(state, host),
    advanced: [...STATION_ADVANCED_RESEARCH,...(host.science ? SCIENCE_CATALOG : [])].map(p=>({...p,needs:researchNeeds(state,p.id,host),progressMs:researchProgress(state,p.id).progressMs,completed:researchCompleted(state,p.id)})),
    parallel: parallel && { ...parallel, remainingMs: workRemaining(researchProgress(state, parallel.projectId),
      researchProject(parallel.projectId)!.durationMs, factorFor(host, parallel.cellIndex, parallel.projectId)) },
    parallels: parallels.slice(1).map(line => ({ ...line, remainingMs: workRemaining(researchProgress(state, line.projectId),
      researchProject(line.projectId)!.durationMs, factorFor(host, line.cellIndex, line.projectId)) })),
    catalog: STATION_RESEARCH_CATALOG.map(project => {
      const progress = researchProgress(state, project.id)
      return { ...project, progressMs: progress.progressMs, completed: progress.completed }
    }), queue: [...state.queue] }
}
export function cleanStationResearch(value: unknown, deferOrder = false): StationResearch {
  const invalid = (): never => { throw new Error('Invalid station research snapshot') }
  const record = (entry: unknown): entry is Record<string, unknown> => !!entry && typeof entry === 'object'
    && (Object.getPrototypeOf(entry) === Object.prototype || Object.getPrototypeOf(entry) === null)
  const cleanProgress = (entry: unknown, durationMs: number): StationResearchProgress => {
    if (!record(entry) || typeof entry.completed !== 'boolean'
      || typeof entry.progressMs !== 'number' || !Number.isSafeInteger(entry.progressMs) || entry.progressMs < 0 || entry.progressMs > durationMs
      || entry.completed !== (entry.progressMs === durationMs)) return invalid()
    if (!validRemainder(entry.remainder) || entry.completed && entry.remainder) return invalid()
    return { progressMs: entry.progressMs, completed: entry.completed,...(entry.remainder ? {remainder:entry.remainder as number}:{}) }
  }
  if (!record(value)) return invalid()
  const raw = value, project = researchProject(raw.projectId)
  if (!project || (raw.version !== 1 && raw.version !== 2)) return invalid()
  if (raw.version === 1 && (project.id !== STATION_FIRST_RESEARCH.id || raw.archives !== undefined || raw.queue !== undefined)) return invalid()
  const state: StationResearch = { version: 2, projectId: project.id, ...cleanProgress(raw, project.durationMs), archives: {}, queue: [] }
  if (raw.version === 2) {
    if (!record(raw.archives) || !Array.isArray(raw.queue) || raw.queue.length >= RESEARCH_OPTIONS.length) return invalid()
    for (const [id, progress] of Object.entries(raw.archives)) {
      const archivedProject = researchProject(id)
      if (!archivedProject || id === state.projectId) return invalid()
      state.archives[archivedProject.id] = cleanProgress(progress, archivedProject.durationMs)
    }
    for (const id of raw.queue) {
      const queuedProject = researchProject(id)
      if (!queuedProject || id === state.projectId || state.queue.includes(queuedProject.id) || researchCompleted(state, queuedProject.id)) return invalid()
      state.queue.push(queuedProject.id)
    }
    if (state.completed && state.queue.length > 0) return invalid()
  }
  if (raw.assignment !== undefined) {
    if (state.completed || !record(raw.assignment)) return invalid()
    const assignment = raw.assignment
    if (typeof assignment.cellIndex !== 'number' || !Number.isInteger(assignment.cellIndex) || assignment.cellIndex < 0 || assignment.cellIndex >= STATION_MAX_CELLS
      || typeof assignment.personIndex !== 'number' || !Number.isInteger(assignment.personIndex) || assignment.personIndex < 0 || assignment.personIndex >= STATION_MAX_PEOPLE
      || typeof assignment.paused !== 'boolean') return invalid()
    state.assignment = { cellIndex: assignment.cellIndex, personIndex: assignment.personIndex, paused: assignment.paused }
  }
  if(raw.parallels!==undefined && (!Array.isArray(raw.parallels) || raw.parallels.length > 15 || !raw.parallel))return invalid()
  const rawLines = raw.parallel === undefined ? [] : [raw.parallel, ...(Array.isArray(raw.parallels) ? raw.parallels : [])]
  const usedProjects = new Set<string>(), usedPeople = new Set<number>(), usedSeats = new Set<string>()
  for (const rawLine of rawLines) {
    const p=rawLine
    if(!record(p)||typeof p.cellIndex!=='number'||!Number.isInteger(p.cellIndex)||p.cellIndex<0||p.cellIndex>=STATION_MAX_CELLS
      ||typeof p.personIndex!=='number'||!Number.isInteger(p.personIndex)||p.personIndex<0||p.personIndex>=STATION_MAX_PEOPLE
      ||p.personIndex===state.assignment?.personIndex||typeof p.paused!=='boolean')return invalid()
    const slot = p.slot === undefined ? 1 : Number(p.slot)
    if(!Number.isInteger(slot)||slot<0||slot>3)return invalid()
    const def=researchProject(p.projectId)
    if(!def||!state.archives[def.id]||state.queue.includes(def.id)||researchCompleted(state,def.id)
      || usedProjects.has(def.id) || usedPeople.has(p.personIndex) || usedSeats.has(`${p.cellIndex}.${slot}`))return invalid()
    usedProjects.add(def.id); usedPeople.add(p.personIndex); usedSeats.add(`${p.cellIndex}.${slot}`)
    const line={cellIndex:p.cellIndex,personIndex:p.personIndex,projectId:def.id,paused:p.paused,slot}
    if (!state.parallel) state.parallel=line
    else (state.parallels ??= []).push(line)
  }
  if(raw.program!==undefined)state.program=cleanProgram(raw.program)
  for(const [key,goal] of Object.entries(state.program?.goals??{})){
    if(!isMastery(key))continue
    const progress=researchProgress(state,key as StationResearchProjectId)
    if(masteryStage(progress.progressMs)>=goal.level)return invalid()
  }
  for(const item of [...STATION_ADVANCED_RESEARCH,...SCIENCE_CATALOG])if((researchCompleted(state,item.id)||researchProgress(state,item.id).progressMs>0||researchProgress(state,item.id).remainder)
    && item.requirements.some(key=>!researchCompleted(state,key)))return invalid()
  if(!deferOrder)orderResearch(state)
  return state
}

export function repairResearchOrder(state:StationResearch) {
  orderResearch(state)
}

function planResearch(s:StationResearch,h:StationResearchHost,a:Extract<StationResearchAction,{kind:'plan'}>):ReturnType<typeof stationResearchCommand>{
  const fail=(reason:StationResearchReason)=>({ok:false as const,reason})
  if(!h.science || !Array.isArray(a.projects) || !a.projects.length || a.projects.length>6
    || new Set(a.projects).size!==a.projects.length || !validSupply(a.supply)
    || !Number.isInteger(a.level) || a.level<1 || a.level>5 || a.cover!==undefined&&typeof a.cover!=='boolean'
    || a.second!==undefined&&typeof a.second!=='boolean'||a.insert!==undefined&&typeof a.insert!=='boolean')return fail('invalid-action')
  const selected:StationResearchProjectId[]=[]
  for(const id of a.projects){
    const p=scienceProject(id)
    if(!p || (!isMastery(id) && (a.projects.length!==1 || a.level!==1))
      || !h.science.expanded() && (!isMastery(id) || a.level>1)
      || isReview(id)&&!h.science.reviewReady(id))return fail('project')
    if(researchCompleted(s,p.id)||isMastery(id)&&masteryStage(researchProgress(s,p.id).progressMs)>=a.level)return fail('completed')
    if(researchParallelLines(s).some(line=>line.projectId===p.id))return fail('busy')
    selected.push(p.id)
  }
  const ids=[...new Set(selected.flatMap(id=>researchSequence(s,id)))]
  if(!ids.length)return fail('completed')
  if(researchParallelLines(s).some(line=>ids.includes(line.projectId)))return fail('busy')
  const {cellIndex,personIndex}=a
  const assigned=!!s.assignment
  if(a.second){
    if(ids.length!==1||ids[0]===s.projectId||s.queue.includes(ids[0]))return fail('busy')
      if(cellIndex===undefined||personIndex===undefined)return fail('person')
      const result=stationResearchCommand(s,h,{kind:'parallel',cellIndex,personIndex,projectId:ids[0]})
    if(!result.ok)return result
  } else {
    if(!s.assignment && (personIndex!==undefined || cellIndex!==undefined)) {
      if(cellIndex===undefined || !h.facilityAvailable(cellIndex))return fail('facility')
      if(personIndex===undefined || personIndex===s.parallel?.personIndex || !h.researchers().includes(personIndex) || !h.personAvailable(personIndex))return fail('person')
      s.assignment={cellIndex,personIndex,paused:false}
    }
    const order=[s.projectId,...s.queue].filter(id=>!researchCompleted(s,id)&&(!isReview(id)||h.science!.reviewReady(id)))
    if(!assigned&&!s.queue.length&&!s.program?.goals[s.projectId]&&order[0]===s.projectId&&(!s.progressMs&&!s.remainder||isMastery(s.projectId)||isReview(s.projectId)))order.shift()

    const first=a.insert||!assigned
    const plan=first?[...ids,...order]:[...order,...ids]
    orderResearch(s,plan)
  }
  const p=s.program??=newProgram()
  for(const id of ids)if(scienceProject(id)){
    if(p.goals[id]&&!selected.includes(id))continue
    p.goals[id]={level:isMastery(id)?a.level:1,supply:structuredClone(a.supply),...(a.cover?{cover:true}:{})}
  }
  return {ok:true}
}

export function studyTarget(s:StationResearch,id:StationResearchProjectId) {
  const project=researchProject(id)!
  if(!isMastery(id))return project.durationMs
  const level=s.program?.goals[id]?.level??Math.min(5,masteryStage(researchProgress(s,id).progressMs)+1)
  return MASTERY_HOURS[level]*HOUR
}
type Assignment = NonNullable<StationResearch['assignment']>
type Study = {
  id:StationResearchProjectId; seat:Assignment; second:boolean; job:StationResearchProgress;
  block?:StationResearchReason|'material'; missing?:string; bill?:ScienceBill; factor:number
  alternate?:boolean; rotation?:boolean; until:number; target:number; boosted:boolean; assisted:number
}
function studySeats(s:StationResearch,h:StationResearchHost,rotate:boolean) {
  const seats:Study[]=[]
  const stock:ScienceBill={}
  const reserve:ScienceBill={}
  for(const id of [s.assignment&&s.projectId,...researchParallelLines(s).map(line=>line.projectId)])if(id){
    for(const [k,n] of Object.entries(s.program?.goals[id]?.supply.reserve??{}))reserve[k]=Math.max(n,reserve[k]??0)
  }
  const add=(seat:Assignment,id:StationResearchProjectId,second:boolean,block?:StationResearchReason,alternate=false)=>{
    if(alternate)for(const [k,n] of Object.entries(s.program?.goals[id]?.supply.reserve??{})) {
      const next=Math.max(reserve[k]??0,n)
      if(stock[k]!==undefined)stock[k]=Math.min(stock[k],h.science!.available(k,next))
      reserve[k]=next
    }
    const job=researchProgress(s,id)
    const target=studyTarget(s,id)
    const group=experiment(id,job.progressMs)
    const until=group?Math.min(target,group.until):target
    const row:Study={seat,job,id,second,alternate,block,target,until,factor:factorFor(h,seat.cellIndex,id),boosted:false,assisted:0}
    if(!block && group && job.progressMs%group.size===0&&!job.remainder){

      const missing=Object.keys(group.bill).find(k=>{
        const avail=stock[k]??=h.science!.available(k,reserve[k])
        return avail<group.bill[k]
      })
      if(missing){row.block='material';row.missing=missing}
      else{
        row.bill=group.bill
        for(const k in group.bill)stock[k]-=group.bill[k]
      }
    }
    if(!alternate||!row.block)seats.push(row)
    return !row.block
  }
  if(s.assignment){
    const id=rotate?'atlas-a':s.projectId
    add(s.assignment,id,false,stationResearchBlock(s,h,id))
    if(rotate)seats[0].rotation=true
  }
  for (const p of researchParallelLines(s)) add(p,p.projectId,true,parallelReady(s,h,p)?undefined:p.paused?'paused':researchNeeds(s,p.projectId,h).length?'project':
    h.damageHeld?.(p.cellIndex,p.slot ?? 1)||!h.facilityAvailable(p.cellIndex)?'facility':!h.personAvailable(p.personIndex)?'person':'power')
  const main=seats[0], seat=s.assignment
  if(seat&&!seat.paused&&['project','material'].includes(main.block??'')&&!isReview(main.id)
    &&h.researchers().includes(seat.personIndex)&&h.personAvailable(seat.personIndex)
    &&h.facilityAvailable(seat.cellIndex)&&!h.damageHeld?.(seat.cellIndex,0)&&h.powered(seat.cellIndex)){
    for(const id of s.queue){
      if(isMastery(id)&&s.program?.goals[id]?.cover&&!researchNeeds(s,id,h).length
        &&add(seat,id,false,undefined,true))break
    }
  }
  return seats
}

export function scienceTiming(s:StationResearch,h:StationResearchHost) {
  const host=h.science!, program=s.program
  let next=Infinity
  for(const ms of Object.values(program?.drugMs??{}))next=Math.min(next,ms)
  const rotation=host.rotation?.()
  const seats=studySeats(s,h,!!rotation&&!rotationRemaining(rotation)), active=seats.filter(row=>!row.block)
  const doses:string[]=[]
  let free=program&&Object.keys(program.doses).length ? host.pills() : 0
  function dose(user:string,ms:number) {
    if(ms>0){next=Math.min(next,ms);return true}
    const plan=program?.doses[user]
    if(!plan?.left||free<=plan.keep)return false
    free--;doses.push(user);next=Math.min(next,24*HOUR);return true
  }
  const research=active.filter(row=>!isReview(row.id))
  const counting=rotation&&research.some(row=>!row.second&&!row.alternate)?rotation:undefined
  if(counting)next=Math.min(next,rotationRemaining(counting))
  for(const row of research){
    const user=String(row.seat.personIndex)
    row.boosted=dose(user,program?.drugMs[user]??0)
  }
  const assist=research.length&&host.assist() ? (dose('pilot',host.pilotMs())?0.5:0.25)/research.length : 0
  for(const row of active){
    row.assisted=isReview(row.id)?0:assist
    row.factor/= (row.boosted?2:1)+row.assisted
    next=Math.min(next,workRemaining(row.job,row.until,row.factor))
  }
  return {next,seats,doses,counting}
}

function completeStudy(s:StationResearch,h:StationResearchHost,row:Study) {
  const {id,job,second}=row
  const goal=s.program?.goals[id]
  if(isReview(id)){
    if(!h.science!.reviewComplete(id))throw new Error('Station review receipt failed')

    if(row.rotation||h.science!.reviewReady(id))return
  }else if(isMastery(id)){
    if(job.progressMs < 3000*HOUR){
      const reached=job.progressMs>=row.target
      const level=masteryStage(job.progressMs)
      if(!reached && (!level || job.progressMs!==MASTERY_HOURS[level]*HOUR || second || row.alternate))return
      if(!reached){
        if(!s.queue.length)return
        s.queue.push(id)
        nextResearch(s)
        return
      }
    }else job.completed=true
  }else{
    if(job.progressMs<row.target)return
    job.completed=true
  }
  if(goal)delete s.program!.goals[id]
  if(row.alternate)s.queue=s.queue.filter(key=>key!==id)
  else if(second)removeParallel(s,id)
  else nextResearch(s)
}
function advanceScience(s:StationResearch,h:StationResearchHost,elapsed:number) {
  const {next,seats,doses,counting}=scienceTiming(s,h)
  const delta=Math.min(next,elapsed)
  if(!delta)return
  if(counting)counting.workedMs+=delta
  for(const key of doses){
    const p=s.program!
    h.science!.dose(key==='pilot')
    if(key!=='pilot')p.drugMs[key]=24*HOUR
    p.used++
    if(!--p.doses[key].left)delete p.doses[key]
  }
  for(const user of Object.keys(s.program?.drugMs??{})){
    if((s.program!.drugMs[user]-=delta)<=0)delete s.program!.drugMs[user]
  }
  for(const row of seats){
    const {job,id,bill,block,until}=row
    if(block){
      if(block==='material'){
        const p=s.program??=newProgram()
        p.waits[id]=(p.waits[id]??0)+delta
      }
      continue
    }
    if(bill){
      if(!h.science!.take(bill))throw new Error('Station experimental stock changed')
      const p=s.program??=newProgram()
      for(const k in bill)p.spent[k]=(p.spent[k]??0)+bill[k]
    }
    if(row.alternate||row.rotation)s.archives[id]=job
    advanceWork(job,delta,row.factor)
    if(job.progressMs>=until){
      job.progressMs=until
      delete job.remainder
      completeStudy(s,h,row)
    }
  }
}

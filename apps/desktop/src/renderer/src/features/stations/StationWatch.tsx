import { useEffect, useState } from 'react'
import { transitStatus } from '@whale/core'
import { bodyArrivalMs } from '../../../../../../../packages/core/src/playerStation/bodyFlights'
import { workshopNotice } from './stationWorkshopNotice'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { IndustryRun } from '../../../../../../../packages/core/src/playerStation/industryLines'
import { frontierView } from '../../../../../../../packages/core/src/playerStation/frontier'
import type { PlayerStationView } from './PlayerStationPanel'
import type { StationGoalLocation } from './stationFinaleFacts'
import type { StationSection } from './StationSections'
import { stationText as text,trReason } from './PlayerStationGameSupport'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { operatorStatus, shiftDecision, stalledTime, waitReason } from './StationShift'
import { pirateVisit, pirateWatch } from './StationPirates'
import { siegeVisit, siegeWatch, StationSiegeSummary } from './StationSiegeSummary'
import { associationIssue, disruptionIssue, portIssue, receptionIssue, returnTargets, StationReturnHint, waitingTradeIssue,
  type ReturnIssue, type ReturnJump } from './StationReturn'

type Visit = Map<IndustryRun, { done: number; complete: boolean; waiting?: number; person?: number }>
const visits = new WeakMap<PlayerStationGameRuntime['g'], {
  industry: Visit; pirates: ReturnType<typeof pirateVisit>; siege: ReturnType<typeof siegeVisit>
}>()

export function StationWatch({runtime,view,jump,onReturnJump}:{runtime:PlayerStationGameRuntime;view:PlayerStationView;jump:(goal:StationGoalLocation, section?:StationSection)=>void;onReturnJump?:ReturnJump}){
  const g=runtime.g
  const [last] = useState(() => ({ game: g, visit: visits.get(g) }))
  const prior = last.game === g ? last.visit : undefined
  const baseline = prior?.industry
  const current: Visit = new Map()
  const frontier = frontierView(runtime)
  const siege = siegeVisit(g)
  const closed = portIssue(runtime, text)
  const summary = siegeWatch(runtime, view.power, text, siege, prior?.siege, !!closed)
  const population = runtime.populationView()
  const go: ReturnJump = onReturnJump ?? (key => jump({ tab: returnTargets[key][0] }, key))
  const waits: ReturnIssue[] = closed ? [closed] : ([
    [text('ui.stationSections.005'), receptionIssue(population, text), 'reception'],
    [text('ui.playerStationGame.trade.title'), waitingTradeIssue(runtime, text), 'routes'],
    [text('ui.stationAssociation.001'), associationIssue(runtime, text), 'routes'],
  ] as const).flatMap(([task, issue, origin]) => issue ? [{
    ...issue, message: task + ' · ' + issue.message, extra: issue.target === origin ? undefined : origin,
  }] : [])
  const disruption = disruptionIssue(runtime, text)
  if (disruption) waits.push(disruption)
  useEffect(() => { visits.set(g, { industry: current, pirates: pirateVisit(frontier), siege }) }, [g, current, frontier, siege])
  const status=new Map<string,{message:string;target:StationGoalLocation;style?:string}>()
  const report=(key:string,message:string,target:StationGoalLocation,style?:string)=>{
    if(!status.has(key))status.set(key,{message,target,style})
  }
  const location=(cellIndex:number):StationGoalLocation=>({tab:'construction',cellIndex})
  const name=(i:number)=>text('ui.playerStation.cell',{p1:i+1})
  const pirates = pirateWatch(frontier, prior?.pirates, text, id => runtime.ctx.modules.get(id)?.name ?? runtime.host.itemName(id))
  if (g.security.raid) report('raid', text('ui.stationPirates.100'), { tab: 'security', sourceId: g.security.raid.sourceId }, 'wh-shift-alert')
  else if (pirates && !summary) report('raid', pirates.message, {
    tab: 'security', sourceId: pirates.source === undefined ? undefined : g.security.sources[pirates.source]?.id,
  }, pirates.alert ? 'wh-shift-alert' : undefined)
  const hasPowerFault=view.cells.find(c=>c.enabled&&!c.operational&&!c.damaged)
  if(hasPowerFault)report('power',text('ui.playerStationGame.deck.reach'),location(hasPowerFault.cellIndex))
  for(const entry of view.projects)if(entry.blockedReason)report(entry.blockedReason,name(entry.cellIndex!)+' · '+trReason('station',entry.blockedReason),location(entry.cellIndex!))
  const industry = [
    ...runtime.refiningView().runs.map((run, i) => ({ run, order: g.refining.runs[i], line: 'refinery' as const })),
    ...runtime.manufacturingView().runs.map((run, i) => ({ run, order: g.manufacturing.runs[i], line: 'manufacturing' as const })),
  ].map(row => ({ ...row, target: { tab: 'production' as const, line: row.line, cellIndex: row.run.cellIndex,
    sourceId: `${row.run.cellIndex}-${row.run.slot}` }, decision: shiftDecision(row.run, text),
    label: text('ui.playerStationGame.industry.slot', { p1: row.run.cellIndex + 1, p2: row.run.slot + 1 }) }))
  const totals = { refinery: 0, manufacturing: 0, complete: 0, resumed: 0 }
  for (const { run, order, line, label, target } of industry) {
    const prior = baseline?.get(order)
    current.set(order, { done: run.batchesDone, complete: run.completed, waiting: run.waitingFor, person: run.personIndex })
    totals[line] += Math.max(0, run.batchesDone - (prior?.done ?? 0))
    if (run.completed && !prior?.complete) totals.complete++
    if (prior?.waiting !== undefined && !run.blocked) totals.resumed++
    if (prior && run.personIndex !== undefined && (prior.waiting ?? prior.person) !== run.personIndex) {
      report('changed', label + ' · ' + text('ui.stationShift.032', {
        p1: text('ui.playerStation.populationNumber', { p1: run.personIndex + 1 }),
      }), target)
    }
  }
  const blocked = industry.filter(({ run }) => run.blocked && !['completed','paused','no-run','committed'].includes(run.blocked))
    .sort((a, b) => (b.run.stalled?.ms ?? 0) - (a.run.stalled?.ms ?? 0))
  for (const [index, { run, target, label }] of blocked.entries()) {
    const missing = run.deficits.map(({ id, short }) => text('ui.stationShift.027', {
      p1: runtime.ctx.modules.get(id)?.name ?? runtime.host.itemName(id), p2: NUMBER.format(short),
    }))
    const row = [label, waitReason(run, text) ?? (run.blocked === 'materials' ? undefined : trReason('production', run.blocked)),
      ...(run.blocked === 'materials' ? missing : []),
      operatorStatus(run, text), run.stalled && stalledTime(run.stalled.ms, text)].filter(Boolean).join(' · ')
    report('industry-' + run.blocked, !index && run.stalled ? text('ui.stationShift.025', { p1: row }) : row, target, 'wh-shift-alert')
  }
  const workAlert = workshopNotice(runtime, text)
  if (workAlert?.line) report('workshop', workAlert.message, { tab: 'production', line: workAlert.line }, 'wh-shift-alert')
  else if (workAlert && !closed) report('contract', workAlert.message, { tab: 'security', section: 'routes' }, 'wh-shift-alert')
  const paused = industry.filter(({ run }) => run.blocked === 'paused')
  if (paused.length) report('paused', text('ui.stationReturn.013', { p1: paused.length, p2: paused[0].label }), paused[0].target)
  const jobs = population.jobs
  if (jobs) {
    const { idle, staffing } = jobs
    const free = idle.ordinary + idle.engineer + idle.researcher
    const residents = staffing.current.ordinary + staffing.current.engineer + staffing.current.researcher
    if (residents || staffing.unreserved) report('people', [text('ui.stationShift.019', { p1: free, p2: residents }),
      (jobs.held || jobs.waiting) ? text('ui.stationShift.021', { p1: jobs.held, p2: jobs.waiting }) : '',
      staffing.unreserved ? text('ui.stationShift.030', { p1: staffing.unreserved }) : ''].filter(Boolean).join(' · '), { tab: 'population' })
  }
  for(const h of g.population.handovers??[]){
    const project=g.development.projects.find(p=>p.engineerIndices.includes(h.personIndex))
    if(project&&!project.paused&&runtime.developmentView().running.includes(g.development.projects.indexOf(project)))
      report('handover',text('ui.playerStationGame.deck.until',{p1:h.personIndex+1,p2:Math.ceil((project.durationMs-project.progressMs)/60000)}),{tab:'population'})
  }
  const pending=g.crew.teams.filter(t=>t.pending).length
  if(pending)report('letters',text('ui.playerStationGame.deck.crew',{p1:pending}),{tab:'crew'})
  const next=Math.min(...view.projects.filter(p=>!p.blocked&&!p.paused).map(p=>p.durationMs-p.progressMs),
    bodyArrivalMs(g.bodyFlights), runtime.state.transit.delivery?.construction ? transitStatus(runtime.state, runtime.ctx).remainingMs : Infinity,
    g.delivery?g.delivery.durationMs-g.delivery.progressMs:Infinity)
  const upcoming = industry.filter(row => row.decision).sort((a, b) => a.decision!.ms - b.decision!.ms)[0]
  if (upcoming?.decision && upcoming.decision.ms <= next) report('next', text('ui.stationShift.026', {
    p1: upcoming.label + ' · ' + upcoming.decision.message,
  }), upcoming.target, 'wh-shift-next')
  const delivered = totals.refinery + totals.manufacturing + totals.complete > 0
  const pendingGoods = g.siege.spoils.batches.filter(batch => batch === 'pending').length
  if(!summary&&!waits.length&&!status.size&&!Number.isFinite(next)&&!delivered)return <p className="app-dim">{text('ui.playerStationGame.finale.noIssue')}</p>
  return <div className="wh-watch">
    {waits.map(issue => <StationReturnHint key={issue.message} issue={issue} text={text} jump={go} />)}
    {summary && <StationSiegeSummary summary={summary} pirate={pirates?.message} text={text} open={() => go('defense')} />}
    {!!pendingGoods && <button type="button" className="app-btn is-small" onClick={() => go('spoils')}>
      {text('ui.stationSiege.102', { p1: pendingGoods })}</button>}
    {delivered && <span>{text(baseline ? 'ui.stationShift.023' : 'ui.stationShift.024', {
      p1: NUMBER.format(totals.refinery), p2: NUMBER.format(totals.manufacturing), p3: totals.complete,
    })}</span>}
    {totals.resumed > 0 && <span>{text('ui.stationShift.033', { p1: totals.resumed })}</span>}
    {Array.from(status, ([id, { message, target, style }]) => {
      const section = id === 'letters' ? 'seats' : target.tab === 'population' ? 'staffing'
        : id === 'raid' && !target.sourceId ? 'intel' : undefined
      return <button type="button" className={`app-btn is-small ${style ?? ''}`} key={id} onClick={() => jump(target, section)}>{message}</button>
    })}
    {Number.isFinite(next)&&!status.has('next')&&<span>{text('ui.playerStationGame.deck.next',{p1:Math.ceil(next/60000)})}</span>}
  </div>
}

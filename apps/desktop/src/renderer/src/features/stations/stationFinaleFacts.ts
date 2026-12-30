import { stationCampaignView, STATION_GOAL_RESEARCH, STATION_GOAL_SOURCES } from '../../../../../../../packages/core/src/playerStation/campaign'
import type { StationChronicleEntry, StationFinaleSnapshot } from '../../../../../../../packages/core/src/playerStation/chronicle'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { PLAYER_FACILITIES } from '../../../../../../../packages/core/src/playerStation/rules'
import { STATION_SECURITY_JOB_MS } from '../../../../../../../packages/core/src/playerStation/securityModel'
import { CREW_SKILLS } from '../../../../../../../packages/core/src/playerStation/crewContent'
import { scienceText } from './StationResearchGuide'
import { crewForDisplay, crewLabel } from './stationCrewNames'
import { stationTrainingJobs } from '../../../../../../../packages/core/src/playerStation/training'

type PlayerStationText = (id: string, params?: Record<string, string | number>) => string
type Tab = 'population' | 'production' | 'research' | 'construction' | 'crew' | 'security'
export interface StationGoalLocation {
  tab: Tab
  section?: 'development' | 'recovery' | 'routes' | 'fleet' | 'defense'
  cellIndex?: number
  projectId?: string
  sourceId?: string
  line?: 'refinery' | 'manufacturing'
}

export function stationTime(text: PlayerStationText, ms: number) {
  return text('ui.playerStationGame.finale.shift', { p1: Math.floor(ms / 3600000), p2: Math.floor(ms / 60000) % 60 })
}
function teamName(text: PlayerStationText, entry: { team: string; ship?: string }) {
  const name = crewLabel(text, entry.team)
  return entry.ship ? text('ui.playerStationGame.finale.onShip', { p1: name, p2: entry.ship }) : name
}
export function crewLine(text: PlayerStationText, crew: NonNullable<StationFinaleSnapshot['crew']>) {
  const skill = CREW_SKILLS.find(item => item.id === crew.skill)
  return text('ui.playerStationGame.finale.job', {
    p1: teamName(text, crew), p2: text('ui.playerStationGame.status.' + crew.activity), p3: crew.growth,
  }) + (skill ? ' · ' + text('ui.playerStationGame.finale.skill', { p1: text(skill.nameId) }) : '')
}

export function entryText(runtime: PlayerStationGameRuntime, text: PlayerStationText, entry: StationChronicleEntry) {
  const key = 'ui.playerStationGame.finale.entry.' + entry.kind
  switch (entry.kind) {
    case 'resident': case 'power': return text(key)
    case 'course': return text(key, { p1: text('ui.playerStation.training.course.' + entry.course) })
    case 'mining': return text(key, { p1: entry.ship, p2: runtime.host.itemName(entry.itemId), p3: entry.count })
    case 'delivery': return text(key, { p1: text(PLAYER_FACILITIES[entry.line].nameId), p2: productName(runtime, entry.itemId), p3: entry.count })
    case 'stock': return text(key, { p1: productName(runtime, entry.itemId), p2: entry.count })
    case 'repair': return text(key, { p1: text(PLAYER_FACILITIES[entry.facility].nameId) })
    case 'batch': case 'moreBeds': return text(key, { p1: entry.count })
    case 'guard': case 'return': return text(key, { p1: teamName(text, entry) })
    case 'clear': return text(key, { p1: runtime.ctx.anomalies.get(entry.sourceId)?.name ?? text('ui.playerStationGame.security.unknownSource') })
  }
}

export function stationSummary(text: PlayerStationText, snapshot: StationFinaleSnapshot) {
  return text('ui.stationFarewell.001', { p1: snapshot.residents, p2: Math.sqrt(snapshot.size), p3: snapshot.cells.length })
}

export function showsDefense(snapshot?: StationFinaleSnapshot) {
  const transfer = snapshot?.transfer
  return transfer ? !transfer.peaceful && transfer.kind === 'battle' : !!snapshot?.defenses
}

export function finaleLab(snapshot?: StationFinaleSnapshot) {
  if (snapshot?.focus !== 'research' || !snapshot.research) return
  return snapshot.cells.find(c => c.kind === 'research' && c.status === 'working')
    ?? snapshot.cells.find(c => c.kind === 'research' && c.status === 'idle')
}

type Proof = Pick<NonNullable<StationFinaleSnapshot['transfer']>, 'kind' | 'deployed' | 'destroyed' | 'ammo'>
export function proofLine(text: PlayerStationText, proof: Proof) {
  return text(proof.kind === 'drill' ? 'ui.stationFarewell.030' : 'ui.stationFarewell.031', {
    p1: proof.deployed, p2: proof.destroyed, p3: proof.ammo,
  })
}

export const FINALE_SECONDS = 60
export const FINALE_STARTS = [0, 8, 20, 34, 48] as const
export function finaleAct(seconds: number) {
  return FINALE_STARTS.reduce<number>((act, start, index) => seconds >= start ? index : act, 0)
}
export function finaleScript(runtime: PlayerStationGameRuntime, text: PlayerStationText) {
  const { handover: snap, chronicle } = runtime.g.campaign
  const entries = snap ? chronicle?.slice(0, snap.entries) : []
  const delivery = entries?.find(entry => entry.kind === 'delivery')
  const guard = entries?.find(entry => entry.kind === 'guard')
  const watch = guard?.kind === 'guard' ? text('ui.playerStationGame.finale.crewWatch', { p1: teamName(text, guard) }) : ''
  const research = snap ? text('ui.playerStationGame.finale.researchText', { p1: snap.research }) : ''
  const industry = delivery ? entryText(runtime, text, delivery) : text('ui.playerStationGame.finale.workStill')
  const works = snap?.focus === 'industry'
  const transfer = snap?.transfer
  const receipt = transfer?.callsign ? { p1: transfer.callsign } : undefined
  const defense = showsDefense(snap)
  return [
    { title: text('ui.stationMail.001'), line: text('ui.playerStationGame.finale.signal'), note: text('ui.stationMail.009') },
    { title: text('ui.stationMail.003'), line: text('ui.stationMail.004'), note: text('ui.playerStationGame.finale.light') },
    receipt && !works && !finaleLab(snap)
      ? { title: text('ui.stationAssociation.003'), line: text('ui.stationAssociation.009', receipt), note: text('ui.stationAssociation.010') }
      : snap ? { title: text(works ? 'ui.playerStationGame.finale.industry' : 'ui.playerStationGame.finale.research'),
      line: works ? industry : research, note: receipt ? text('ui.stationAssociation.009', receipt) : works ? research : industry }
      : { title: text('ui.playerStationGame.finale.legacyMid'), line: text('ui.playerStationGame.finale.legacyMidText'), note: text('ui.stationMail.005') },
    transfer ? {
      title: text(transfer.peaceful ? 'ui.stationFarewell.029' : defense ? 'ui.stationFarewell.033' : 'ui.stationFarewell.008'),
      line: text(transfer.peaceful ? 'ui.stationFarewell.032' : defense ? 'ui.stationFarewell.034' : 'ui.stationFarewell.041'),
      note: proofLine(text, transfer),
    } : snap ? { title: defense ? text('ui.playerStationGame.finale.win', { p1: snap.defenses })
      : text('ui.playerStationGame.finale.safe', { p1: Math.floor(snap.guardMs / 60000) }),
      line: text(defense ? 'ui.playerStationGame.finale.hold' : 'ui.playerStationGame.finale.quietWatch'),
      note: watch || text('ui.playerStationGame.finale.manifest', { p1: snap.escorts }) }
      : { title: text('ui.playerStationGame.finale.legacyWatch'), line: text('ui.playerStationGame.finale.legacyWatchText'),
        note: text('ui.playerStationGame.finale.legacy') },
    { title: text('ui.stationMail.007'), line: text('ui.stationMail.008'),
      note: receipt ? text('ui.stationAssociation.011', receipt)
        : snap ? stationSummary(text, snap) : text('ui.playerStationGame.finale.lightStill') },
  ]
}

export function stationChecklist(runtime: PlayerStationGameRuntime, text: PlayerStationText,
  goals = stationCampaignView(runtime.g.campaign, runtime.campaignHost)) {
  const { g } = runtime
  const view = runtime.view(), pop = runtime.populationView(), science = runtime.researchView()
  const security = runtime.securityView(), history = g.history
  const scienceLines = [science.parallel, ...(science.parallels ?? [])]
    .filter((line): line is NonNullable<typeof science.parallel> => !!line)
  const crews = runtime.crewView().teams.filter(t => !t.archived).map(crewForDisplay(text, g.crew))
  const refiners = runtime.refiningView().runs, factories = runtime.manufacturingView().runs
  const job = (label: string, value: string) => text('ui.playerStationGame.finale.wait', { p1: label, p2: value })
  const state = (id: string) => text('ui.playerStationGame.status.' + id)
  const supply = (id: string, amount: number) => text('ui.playerStationGame.finale.needSupply', { p1: runtime.host.itemName(id), p2: amount })
  const lack = (run: typeof refiners[number] | typeof factories[number]) => Object.entries(run.input).flatMap(([id, n]) => {
    const missing = n + (run.reserve?.[id] ?? 0) - runtime.host.available(id)
    return missing > 0 ? [supply(id, missing)] : []
  })
  const problems: { label: string; target: StationGoalLocation }[] = []
  const warn = (tab: Tab, label: string, cellIndex?: number) => problems.push({ label, target: { tab, cellIndex } })
  if (view.built && !pop.receptionReady) warn('construction', text('ui.playerStationGame.finale.offline'))
  for (const cell of view.cells) if (!cell.operational || cell.damaged) warn('construction', text('ui.playerStationGame.finale.fault', {
    p1: text(PLAYER_FACILITIES[cell.kind].nameId), p2: cell.cellIndex + 1,
    p3: text(cell.damaged ? 'ui.playerStationGame.finale.repair' : 'ui.playerStationGame.finale.outage'),
  }), cell.cellIndex)
  for (const project of [...view.projects, ...g.development.projects]) {
    if (project.paused || ('blocked' in project && project.blocked)) warn('construction',
      job(text('ui.playerStationGame.tab.construction'), project.paused ? state('paused') : text('ui.playerStationGame.finale.blocked')), project.cellIndex)
  }
  for (const run of [...refiners, ...factories]) if (run.blocked && run.personIndex !== undefined && !run.completed) {
    const reason = run.blocked === 'committed' ? text('ui.playerStationGame.finale.committed') : state(run.blocked)
    warn('production', text('ui.playerStationGame.finale.lineWait', {
      p1: run.cellIndex + 1, p2: run.blocked === 'materials' ? lack(run).join(' · ') : reason,
    }), run.cellIndex)
  }
  if (science.assignment && science.blocked) warn('research', job(scienceText(text, science.projectId),
    text(science.blocked === 'project' ? 'ui.playerStationGame.science.locked' : 'ui.playerStation.science.status.' + science.blocked)),
    science.assignment.cellIndex)
  if (stationTrainingJobs(g.training).some(line => line.paused)) warn('population', job(text('ui.playerStation.training.title'), state('paused')))
  if (g.academy.active?.paused || g.academy.additional?.some(course => course.paused)) warn('crew', job(text('ui.playerStationGame.finale.academy'), state('paused')))
  if (pop.wait) warn('population', job(text('ui.playerStationGame.tab.population'), state(pop.wait)))
  if (g.mining.runs.some(run => run.paused)) warn('production', job(text('ui.playerStationGame.finale.mining'), state('paused')))
  for (const team of crews) if (team.paused) warn('crew', job(team.name, state('paused')))
  if (security.guard?.paused) warn('security', text('ui.playerStationGame.security.guardPaused'))
  for (const task of security.missions) if (task.paused || task.blocked) warn('security', job(state(task.kind),
    task.paused ? state('paused') : text('ui.playerStationGame.finale.blocked')))
  const next = science.catalog.find(p => !p.completed && STATION_GOAL_RESEARCH.some(id => p.id === id))
  const ready = crews.filter(team => runtime.securityHost.team(team.id)?.available).length
  const duty = text('ui.playerStationGame.finale.duty', { p1: ready })
  const mission = security.missions.find(m => m.kind === 'escort')
  const missing = Object.entries(security.missing).map(([id, n]) => supply(id, n))
  const beds = Math.max(0, pop.capacity - pop.residents - pop.reserved)
  const facility = (kind: 'power' | 'life-support') => view.cells.find(c => c.kind === kind && c.level >= 2)
  const need = !facility('power') ? 'power' : !facility('life-support') ? 'life-support' : undefined
  const items = goals.goals.map(goal => {
    const done = goal.achieved || goal.current
    const item = (target: StationGoalLocation, ...facts: string[]) => ({ ...goal, done, target, facts: facts.filter(Boolean) })
    switch (goal.id) {
      case 'settlement':
        return item({ tab: !pop.receptionReady || (!beds && !done) ? 'construction' : 'population' },
          text('ui.stationFarewell.002', { p1: pop.residents, p2: pop.reserved, p3: beds }),
          !pop.receptionReady ? text('ui.playerStationGame.finale.needPower') : done ? '' : pop.trip ? text('ui.playerStationGame.finale.trip')
            : !beds ? text('ui.playerStationGame.finale.needsBeds') : text('ui.playerStationGame.finale.nextTrip', { p1: 3 - pop.residents }))
      case 'industry': {
        const line = !history.refiningPeak ? 'refinery' : 'manufacturing'
        const run = (line === 'refinery' ? refiners : factories).find(r => r.personIndex !== undefined)
        const status = (peak: number) => text(peak ? 'ui.playerStationGame.finale.delivered' : 'ui.playerStationGame.finale.missing')
        return item({ tab: 'production', line, cellIndex: run?.cellIndex }, text('ui.playerStationGame.finale.lines', {
          p1: status(history.refiningPeak), p2: status(history.manufacturingPeak),
        }), done ? '' : text('ui.playerStationGame.finale.needLine', { p1: text(PLAYER_FACILITIES[line].nameId) }),
        ...(!done && run?.blocked === 'materials' ? lack(run) : []))
      }
      case 'research':
        return item({ tab: 'research', projectId: next?.id }, text('ui.playerStationGame.finale.basic', {
          p1: science.catalog.filter(p => p.completed).length, p2: STATION_GOAL_RESEARCH.length,
          p3: runtime.researchHost.researchers().filter(i => runtime.researchHost.personAvailable(i)
            && science.assignment?.personIndex !== i && !scienceLines.some(line => line.personIndex === i)).length,
        }), next ? text('ui.playerStationGame.finale.nextResearch', { p1: scienceText(text, next.id) }) : '')
      case 'expansion':
        return item({ tab: 'construction', section: 'development', cellIndex: view.cells.find(cell => cell.kind === need)?.cellIndex },
          !g.development.expanded ? text('ui.playerStationGame.finale.expand') : '',
          need ? text('ui.playerStationGame.finale.upgrade', { p1: text(PLAYER_FACILITIES[need].nameId) }) : '',
          done ? text('ui.playerStationGame.finale.upgraded', { p1: Math.sqrt(view.cellCount), p2: facility('power')?.level ?? 1,
            p3: facility('life-support')?.level ?? 1 }) : text('ui.playerStationGame.finale.engineers', { p1: runtime.developmentView().availableEngineers.length }))
      case 'crew': {
        const team = crews.find(t => t.growth) ?? crews[0]
        const ship = !done && runtime.shipsView().find(s => s.available && s.trainingTags.length && s.location === 'home')
        return item({ tab: 'crew' }, team ? text('ui.playerStationGame.finale.growth', { p1: team.name, p2: team.growth })
          : text(done ? 'ui.playerStationGame.finale.growthPast' : 'ui.playerStationGame.finale.team'),
        done ? '' : team?.blocked ? text('ui.playerStationGame.crew.blocked.' + team.blocked)
          : ship ? text('ui.playerStationGame.finale.trainShip', { p1: ship.name }) : text('ui.playerStationGame.finale.noShip'))
      }
      case 'logistics':
        return item({ tab: 'security', section: 'routes' }, text('ui.playerStationGame.finale.manifest', { p1: history.escortsReturned }),
          done ? '' : mission ? text('ui.playerStationGame.finale.waiting', { p1: state('escort'), p2: state(mission.phase), p3: Math.ceil(mission.remainingMs / 1000) })
            : job(duty, text('ui.playerStationGame.finale.escort')), ...(!mission && !done ? missing : []))
      case 'security': {
        const sources = STATION_GOAL_SOURCES.filter(id => !security.sources.some(s => s.id === id && s.cleared))
        return item({ tab: 'security', sourceId: sources[0] }, done ? text('ui.playerStationGame.finale.safeZone') : duty,
          ...sources.map(id => text('ui.playerStationGame.finale.active', { p1: runtime.ctx.anomalies.get(id)?.name ?? text('ui.playerStationGame.security.unknownSource') })))
      }
      case 'defense':
        return item({ tab: 'security' }, history.defensesWon ? text('ui.playerStationGame.finale.win', { p1: history.defensesWon })
          : text('ui.playerStationGame.finale.safe', { p1: Math.floor(g.guardServiceMs / 60000) }),
        done ? '' : text('ui.playerStationGame.finale.left', { p1: Math.ceil((STATION_SECURITY_JOB_MS - g.guardServiceMs) / 60000) }),
        done ? '' : security.guard ? text(security.guard.paused ? 'ui.playerStationGame.security.guardPaused' : 'ui.playerStationGame.security.guardReady')
          : job(duty, text('ui.playerStationGame.finale.defend')))
    }
  })
  for (const line of scienceLines) if (line.paused) problems.push({ label: job(scienceText(text, line.projectId), state('paused')),
    target: { tab: 'research', projectId: line.projectId, cellIndex: line.cellIndex } })
  for (const run of g.dock?.runs ?? []) if (run.paused) warn('production', job(text('ui.playerStationGame.dock.title'), state('paused')), run.cellIndex)
  if (g.trade?.status === 'waiting' && g.trade.reason) warn('security', job(text('ui.playerStationGame.trade.title'),
    text('ui.playerStationGame.trade.reason.' + g.trade.reason)))
  return { items, problems }
}

function productName(runtime: PlayerStationGameRuntime, id: string) {
  return runtime.ctx.modules.get(id)?.name ?? runtime.host.itemName(id)
}

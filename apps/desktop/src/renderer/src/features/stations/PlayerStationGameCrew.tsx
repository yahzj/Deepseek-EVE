import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, MessageSquare, Pause, Play, Square, Users, X } from 'lucide-react'
import { CREW_QUALIFICATION_MS, crewCanManage, crewRecruitmentLimit } from '../../../../../../../packages/core/src/playerStation/crew'
import type { CrewCourse, CrewTeamOperation } from '../../../../../../../packages/core/src/playerStation/crew'
import { combatRosterOf } from '../../../../../../../packages/core/src/combat/command/roster'
import { crewBattleEventText } from '../../../../../../../packages/core/src/playerStation/crewBattleEvents'
import { CREW_CHOICE_EVENTS, CREW_EVENTS, CREW_COURSES, type CrewReward } from '../../../../../../../packages/core/src/playerStation/crewContent'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import type { StationGameCommand } from './PlayerStationGameSupport'
import type { SectionOf } from './StationSections'
import { CrewRosterTalent, CrewTraining, CrewStudy, CrewRewardDetail } from './PlayerStationGameCrewTraining'
import { CrewRetired, CrewTrainers } from './PlayerStationGameCrewTrainers'
import { CrewSelection, SelectionStations } from './PlayerStationGameCrewSelection'
import { CrewReorganize } from './PlayerStationGameCrewReorganize'
import { CrewDrills } from './PlayerStationGameCrewDrills'
import { careerText, CrewCareer, CrewMilestones, CrewPlanFields, CrewSummary, type PlanOptions } from './PlayerStationGameCrewCareer'
import { dutyStatus, queueStatus } from './PlayerStationGameCrewDuty'
import { crewSeatEstimates } from '../../../../../../../packages/core/src/playerStation/crewSeatEstimate'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

type CrewSection = SectionOf<'crew'>
interface CrewProps {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
  section?: CrewSection
  rosterSize?: number
  onSection?: (key: CrewSection) => void
}
type CrewView = ReturnType<PlayerStationGameRuntime['crewView']>
type CrewTeamView = CrewView['teams'][number]
type CrewTeamProps = CrewProps & { free: number; focus: (id: string) => void; team: CrewTeamView; view: CrewView; ships: ReturnType<PlayerStationGameRuntime['shipsView']>; status: string; queue?: string }

function sourceLabel(text: PlayerStationText, tag: string) {
  return text(`ui.playerStationGame.crew.source.${Object.hasOwn(CREW_COURSES, tag)
    || ['battle', 'guard', 'mission', 'mission2', 'escort', 'refit', 'handover'].includes(tag) ? tag : 'mission'}`)
}
function CrewDispatch({ team, view, text, onCommand }: Pick<CrewTeamProps, 'team' | 'view' | 'text' | 'onCommand'>) {
  const pending = team.pending
  if (!pending) return null
  const event = CREW_CHOICE_EVENTS.find(entry => entry.id === pending.eventId)
  if (!event) return null
  return <article className="app-player-station-project app-player-station-crew-dispatch">
    <header className="app-player-station-project-head">
      <h4 className="app-player-station-title"><MessageSquare size={14} aria-hidden="true" />{text(event.nameId)}</h4>
      <span className="app-dim">{team.name}</span>
    </header>
    <p className="app-player-station-notice">{text(event.descId)}</p>
    {team.archived && <span className="app-dim">{text('ui.playerStationGame.crew.frozen')}</span>}
    <div className="app-player-station-crew-options">{([0, 1] as const).map(index => {
      const reward = pending.options[index]
      const item = (reward.kind === 'skill' ? view.skills : view.traits).find(entry => entry.id === reward.id)
      if (!item) return null
      return <button key={index} type="button" className="app-btn" disabled={team.archived} onClick={() => onCommand('crew', { kind: 'reply', teamId: team.id, choice: index })}>
        <strong>{text(item.nameId)}</strong>
        <span className="app-dim">{text(reward.kind === 'skill' ? 'ui.playerStationGame.crew.opportunities' : 'ui.playerStationGame.crew.traits')}</span>
        <CrewRewardDetail team={team} item={item} text={text} />
      </button>
    })}</div>
  </article>
}

function CrewHistory({ team, view, ships, text }: Pick<CrewTeamProps, 'team' | 'view' | 'ships' | 'text'>) {
  const shipName = (id: string) => ships.find(ship => ship.id === id)?.name ?? text('ui.playerStationGame.crew.formerShip')
  const result = (reward: CrewReward) => {
    const item = (reward.kind === 'skill' ? view.skills : view.traits).find(item => item.id === reward.id)
    return item ? text(reward.kind === 'skill' ? 'ui.playerStationGame.crew.unlocked' : 'ui.playerStationGame.crew.gained',
      { p1: text(item.nameId) }) : ''
  }
  return <>
    {!!team.battleEvents?.length && <details>
      <summary>{text('ui.playerStationGame.crew.battleReports', { p1: team.battleEvents.length })}</summary>
      {team.battleEvents.map((event, index) => <p key={index} className="app-player-station-notice">
        {team.battleEvents!.findIndex(item => item.skillId === event.skillId) === index && <strong>{text('ui.playerStationGame.crew.firstTrigger')}</strong>}
        {crewBattleEventText(event, text, shipName)}
        {!!event.masteryCount && <strong className="app-player-station-crew-active"
          title={careerText(text)(`ui.playerStationGame.career.effect.${event.skillId}`)}>
          {careerText(text)('ui.playerStationGame.career.triggers', { p1: event.masteryCount })}
        </strong>}
      </p>)}
    </details>}
    {!!team.recent?.length && <span className="app-dim">{text('ui.playerStationGame.crew.recent', {
      p1: [...new Set(team.recent.map(entry => sourceLabel(text, entry.tag)))].reverse().join(' · ') })}</span>}
    {!!team.log?.length && <details>
      <summary>{text('ui.playerStationGame.crew.log', { p1: team.log.length })}</summary>
      {[...team.log].reverse().map(entry => {
        const ordinary = CREW_EVENTS.find(event => event.id === entry.eventId)
        const dispatch = CREW_CHOICE_EVENTS.find(event => event.id === entry.eventId)
        const event = ordinary ?? dispatch
        const reward = ordinary?.result ?? (entry.choice === undefined ? undefined : dispatch?.options[entry.choice])
        return event && <article key={entry.eventId} className="app-player-station-project">
          <strong>{text('ui.playerStationGame.crew.record', { p1: entry.growth, p2: sourceLabel(text, entry.tag), p3: text(event.nameId) })}</strong>
          <span>{text(event.descId)}</span><span className="app-dim">{reward ? result(reward) : text('ui.playerStationGame.crew.waitReply')}</span>
        </article>
      })}
    </details>}
  </>
}

function crewStatus(runtime: PlayerStationGameRuntime, team: CrewTeamView, text: PlayerStationText) {
  if (team.archived) return text('ui.playerStationGame.crew.archived')
  if (team.selection) return text(team.selection.stopped ? 'ui.playerStationGame.crew.selection.stopped' : 'ui.playerStationGame.crew.selection.running')
  return dutyStatus(runtime, team, text) ?? stationGameLabel(text, team.activity)
}

function CrewTeam({ runtime, team, view, ships, text, onCommand, free, focus, section, onSection, status, queue }: CrewTeamProps) {
  const show = (key: CrewSection) => !section || section === key
  const [selection, setCourse] = useState<CrewCourse>()
  const course = selection ?? team.course
  const [draft, setDraft] = useState<PlanOptions>()
  const plan = draft ?? { target: team.career.target, rotate: team.career.rotate }
  const [binding, setBinding] = useState('')
  const [study, setStudy] = useState('')
  const busy = team.occupied || !!team.archived
  const current = ships.find(ship => ship.id === team.shipId)
  const canTrain = !busy && team.activity !== 'qualifying' && !current?.flagship && !!team.growthRemaining
    && (plan.target === undefined || plan.target > team.growth)
  const bindingShips = ships.filter(ship => ship.id !== team.shipId && ship.tier <= team.tier && ship.crewAvailable
    && !view.teams.some(other => other.shipId === ship.id))
  const selectedShip = bindingShips.find(ship => ship.id === binding)
  const canBind = !!selectedShip && !team.occupied && (!team.archived || free >= team.tier)
    && (team.activity === 'idle' || team.activity === 'qualifying')
  const shipName = current?.name ?? text('ui.playerStationGame.crew.unbound')
  const courseInfo = view.courses.find(entry => entry.id === course)!
  const reason = !courseInfo.unlocked ? 'professional' : current?.flagship ? 'flagship'
    : !current?.trainingTags.includes(course) ? 'course' : undefined
  return <article className="app-player-station-project wh-crew-team" aria-label={team.name}>
    <header className="app-player-station-project-head"><h4 className="app-player-station-label">{team.name}</h4>
    </header>
    {!team.archived && <div className="wh-crew-duty">
      <strong>{status}</strong>{queue && <span>{queue}</span>}
      {team.paused && <span>{text('ui.playerStationGame.crew.blocked.paused')}</span>}
    </div>}
    {team.archived ? <span>{text('ui.playerStationGame.crew.restoreNeed', { p1: team.tier, p2: free })}</span>
      : <span className="app-dim">{text('ui.playerStationGame.crew.members', { p1: shipName,
        p2: team.members.map(index => index + 1).join(' / '), p3: team.tier })}</span>}
    {team.selection && section && section !== 'selection' && <div className="app-player-station-actions">
      <span>{text('ui.stationSections.031')}</span>
      <button type="button" className="app-btn" onClick={() => onSection?.('selection')}>{text('ui.stationSections.021')}</button>
    </div>}
    {show('talent') && !team.selection && <CrewTraining team={team} text={text} onCommand={onCommand} />}
    {show('training') && <>
    {!team.selection && <>
      <progress value={team.activity === 'qualifying' ? team.qualificationMs : team.growthRemaining ? team.progressMs : team.tickMs}
        max={team.activity === 'qualifying' ? CREW_QUALIFICATION_MS : team.tickMs} aria-label={text('ui.playerStationGame.crew.progress')} />
      <CrewMilestones team={team} text={text} />
    </>}
    {!team.archived && !team.selection && <>
      {team.blocked && !['paused', 'seat', 'ship'].includes(team.blocked) && <span className="app-dim">{text(`ui.playerStationGame.crew.blocked.${team.blocked}`)}</span>}
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.crew.course')}
          <select value={course} onChange={event => setCourse(event.target.value as CrewCourse)}>
            {view.courses.map(entry => <option key={entry.id} value={entry.id}>{sourceLabel(text, entry.id)}</option>)}
          </select></label>
        <span>{text('ui.playerStationGame.crew.focus', { p1: stationGameLabel(text, courseInfo.primary), p2: stationGameLabel(text, courseInfo.secondary) })}</span>
        {reason && <span className="app-dim">{reason === 'course' ? text(`ui.playerStationGame.crew.needs.${course}`)
          : text(`ui.playerStationGame.crew.blocked.${reason}`)}</span>}
      </div>
      <CrewPlanFields text={text} team={team} plan={plan} change={setDraft} />
    </>}
    <div className="app-player-station-actions">
      {!team.archived && !team.selection && <>
      <button type="button" className="app-btn" disabled={!canTrain || !!reason} onClick={() => {
        if (!canTrain || reason) return
        onCommand('crew', { kind: 'plan', teamId: team.id, course, ...plan })
        setCourse(undefined)
        setDraft(undefined)
      }}>
        <Play size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.plan')}</button>
      <button type="button" className="app-btn" disabled={busy || !team.planned && team.activity !== 'qualifying'} onClick={() => onCommand('crew', { kind: team.paused ? 'resume' : 'pause', teamId: team.id })}>
        {team.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(team.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}</button>
      <button type="button" className="app-btn" disabled={busy || !team.planned} onClick={() => onCommand('crew', { kind: 'idle', teamId: team.id })}>
        <Square size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.idle')}</button>
      <button type="button" className="app-btn" disabled={busy || team.activity !== 'idle' || team.tier === 3 || free < 1} onClick={() => onCommand('crew', { kind: 'promote', teamId: team.id })}>
        <ArrowUp size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.promote')}</button>
      </>}
      {crewCanManage(team, 'archive') && <button type="button" className="app-btn" disabled={busy} onClick={() => {
        if (window.confirm(text('ui.playerStationGame.crew.archiveConfirm', { p1: team.name, p2: team.members.length }))) onCommand('crew', { kind: 'archive', teamId: team.id })
      }}>{text('ui.playerStationGame.crew.archive')}</button>}
      <button type="button" className="app-btn is-warn" disabled={team.occupied} onClick={() => {
        if (window.confirm(text(team.selection ? 'ui.playerStationGame.crew.selection.release'
          : 'ui.playerStationGame.crew.disbandConfirm', { p1: team.name, p2: team.members.length }))) onCommand('crew', { kind: 'disband', teamId: team.id })
      }}><X size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.disband')}</button>
    </div>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.playerStationGame.crew.bindShip')}
        <select value={binding} onChange={event => setBinding(event.target.value)}>
          <option value="">{text(bindingShips.length ? 'ui.playerStationGame.crew.selectShip' : 'ui.playerStationGame.noShip')}</option>
          {bindingShips.map(ship => <option key={ship.id} value={ship.id}>{ship.name}{ship.flagship && text('ui.playerStationGame.crew.flagship')}</option>)}
        </select></label>
      <button type="button" className="app-btn" disabled={!canBind}
        onClick={() => onCommand('crew', { kind: team.archived ? 'restore' : 'bind', teamId: team.id, shipId: binding })}><Users size={14} aria-hidden="true" />{text(team.archived ? 'ui.playerStationGame.crew.restore' : 'ui.playerStationGame.crew.bind')}</button>
    </div>
    </>}
    {!team.selection && <div hidden={!show('career')} className="wh-crew-career">
      <CrewCareer team={team} view={view} text={text} onCommand={onCommand} />
      {!team.archived && <CrewDrills key={team.shipId} runtime={runtime} team={team} view={view} text={text} />}
      <CrewHistory team={team} view={view} ships={ships} text={text} />
    </div>}
    <div hidden={!show('selection')} className="wh-crew-selection">
      <CrewSelection team={team} view={view} text={text} onCommand={onCommand} />
      {!team.archived && !team.selection && <CrewReorganize view={view} team={team} text={text}
      shipName={shipName} onCommand={onCommand} focus={focus} />}
    </div>
    {show('skills') && !team.selection && <CrewStudy team={team} view={view} text={text} onCommand={onCommand}
      itemId={study} onPick={section ? setStudy : undefined} />}
  </article>
}

const PAGE_SIZE = 10
function CrewPages<T>({ rows, text, children, size = PAGE_SIZE }: {
  size?: number
  rows: readonly T[]; text: PlayerStationText; children: (rows: readonly T[], offset: number) => ReactNode
}) {
  const [offset, setOffset] = useState(0)
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.floor(offset / size), pages - 1), start = current * size
  return <>
    {pages > 1 && <div className="app-player-station-actions">
      <button className="app-btn" type="button" disabled={!current} onClick={() => setOffset(start - size)}>{text('ui.playerStationGame.residents.prev')}</button>
      <span aria-live="polite">{text('ui.playerStationGame.residents.page', { p1: current + 1, p2: pages })}</span>
      <button className="app-btn" type="button" disabled={current + 1 >= pages} onClick={() => setOffset(start + size)}>{text('ui.playerStationGame.residents.next')}</button>
    </div>}
    {children(rows.slice(start, start + size), start)}
  </>
}
type CrewRow = { key: string; name: string; people: number; eligible: boolean; detail: ReactNode }
function CrewPicker({ rows, text, free, action, submit, preview, size = PAGE_SIZE }: {
  size?: number
  rows: CrewRow[]; text: PlayerStationText; free: number; action: CrewTeamOperation | 'plan' | 'create' | 'restore'
  submit: (keys: string[]) => void; preview: (count: number) => string
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const eligible = rows.filter(row => row.eligible)
  const chosen = eligible.filter(row => selected.has(row.key))
  const stale = chosen.length !== selected.size
  const people = chosen.reduce((count, row) => count + row.people, 0)
  const needed = action === 'promote' ? chosen.length : action === 'create' || action === 'restore' ? people : 0
  const toggle = (entries: CrewRow[], checked: boolean) => setSelected(previous => {
    const next = new Set(previous)
    for (const row of entries) {
      if (checked) next.add(row.key)
      else next.delete(row.key)
    }
    return next
  })
  const confirm = () => {
    if (!chosen.length || stale || needed > free) return
    if ((action === 'archive' || action === 'restore') && !window.confirm(text(action === 'archive'
      ? 'ui.playerStationGame.crew.archiveMany' : 'ui.playerStationGame.crew.restoreMany', { p1: chosen.length, p2: people }))) return
    submit(chosen.map(entry => entry.key))
    setSelected(new Set())
  }
  return <div className="app-player-station-project" data-crew-picker={action}>
    <div className="app-player-station-actions">
      <button className="app-btn" type="button" disabled={!eligible.length}
        onClick={() => setSelected(new Set(eligible.map(row => row.key)))}>
        {text(action === 'create' ? 'ui.playerStationGame.crew.chooseShips' : 'ui.playerStationGame.crew.pickAll', { p1: eligible.length })}</button>
      <button className="app-btn" type="button" disabled={!selected.size} onClick={() => setSelected(new Set())}>{text('ui.playerStationGame.crew.clear')}</button>
      <button className="app-btn is-primary" type="button" disabled={!chosen.length || stale || needed > free}
        onClick={confirm}>{preview(chosen.length)}</button>
    </div>
    {stale ? <span role="status">{text('ui.playerStationGame.crew.stale')}</span>
      : <span role="status">{text('ui.playerStationGame.crew.selected', { p1: chosen.length, p2: people })}</span>}
    {needed > 0 && <span className="app-dim">{needed > free ? text('ui.playerStationGame.crew.needPeople', { p1: needed - free })
      : text('ui.playerStationGame.crew.batchPreview', { p1: needed, p2: free - needed })}</span>}
    {action === 'archive' && !!people && <span className="app-dim">{text('ui.playerStationGame.crew.release', { p1: people })}</span>}
    {!rows.length && <span className="app-dim">{text(action === 'create' ? 'ui.playerStationGame.crew.noMatch' : 'ui.stationSections.030')}</span>}
    <CrewPages rows={rows} text={text} size={size}>{page => {
      const ready = page.filter(row => row.eligible)
      const all = ready.every(row => selected.has(row.key))
      return <>
        {rows.length > size && <div className="app-player-station-actions">
          <button className="app-btn" type="button" disabled={!ready.length} onClick={() => toggle(ready, !all)}>
            {text(all && ready.length ? 'ui.playerStationGame.crew.clearPage' : 'ui.playerStationGame.crew.selectPage')}</button>
        </div>}
        <div className="app-player-station-project-list">
          {page.map(row => <div className="app-player-station-toggle" key={row.key}>
            <input type="checkbox" aria-label={text('ui.playerStationGame.crew.selectTeam', { p1: row.name })}
              disabled={!row.eligible} checked={row.eligible && selected.has(row.key)} onChange={event => toggle([row], event.target.checked)} />
            {row.detail}
          </div>)}
        </div>
      </>
    }}</CrewPages>
  </div>
}
const operations = {
  plan: 'ui.playerStationGame.crew.batch',
  pause: 'ui.playerStation.pause',
  resume: 'ui.playerStation.resume',
  idle: 'ui.playerStationGame.crew.idlePlan',
  promote: 'ui.playerStationGame.crew.promote',
  archive: 'ui.playerStationGame.crew.archive',
  restore: 'ui.playerStationGame.crew.restore',
} as const


const filters = ['all', 'reserve', 'player', 'training', 'guard', 'mission', 'archived'] as const
type Filter = typeof filters[number]
export function PlayerStationGameCrew({ runtime, text, onCommand, section, onSection, rosterSize }: CrewProps) {
  const show = (key: CrewSection) => !section || section === key
  const teamPage = show('training') || show('talent') || show('skills') || show('career') || show('selection')
  const [shipId, setShipId] = useState(''), [name, setName] = useState('')
  const [batch, setBatch] = useState<CrewCourse>('fire-control')
  const [batchPlan, setBatchPlan] = useState<PlanOptions>({})
  const [formation, setFormation] = useState('all')
  const [operation, setOperation] = useState<keyof typeof operations>('plan')
  const [createTier, setCreateTier] = useState<1 | 2 | 3>(1)
  const [shipQuery, setShipQuery] = useState('')
  const [fleetOnly, setFleetOnly] = useState(false)
  const [query, setQuery] = useState(''), [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState('')
  const [teamModal, setTeamModal] = useState(false)
  const [createShipModal, setCreateShipModal] = useState(false)
  const [createModal, setCreateModal] = useState(section === 'create')
  const createOpen = createModal
  const closeCreate = () => {
    setCreateModal(false)
    onSection?.('roster')
  }
  const ships = runtime.shipsView(), raw = runtime.crewView()
  const stationedShips = ships.filter(ship => ship.stationed)
  const display = crewForDisplay(text, runtime.g.crew)
  const view = { ...raw, teams: raw.teams.map(display),
    retraining: { ...raw.retraining, history: raw.retraining.history.map(display) } }
  const estimates = crewSeatEstimates(view, runtime.crewHost)
  const queue = (entry: CrewTeamView) => queueStatus(entry, estimates.get(entry.id), text)
  const status = new Map(view.teams.map(entry => [entry.id, crewStatus(runtime, entry, text)]))
  const byShip = new Map(ships.map(ship => [ship.id, ship]))
  const assigned = new Set(view.teams.map(team => team.shipId))
  const members = new Set(view.teams.flatMap(team => team.members))
  const free = Math.min(crewRecruitmentLimit(runtime.g),
    runtime.crewHost.residents().filter(i => !members.has(i) && runtime.crewHost.personAvailable(i)).length)
  const eligibleShips = ships.filter(ship => ship.crewAvailable && !assigned.has(ship.id))
  const ship = eligibleShips.find(entry => entry.id === shipId) ?? eligibleShips[0]
  const defaultName = text('ui.playerStationGame.crew.numbered', { p1: runtime.g.crew.sequence + 1 })
  const group = (team: CrewTeamView): Filter => {
    if (team.archived) return 'archived'
    if (team.activity === 'guard' || team.activity === 'mission') return team.activity
    if (team.activity !== 'idle' || team.planned) return 'training'
    if (team.shipId && (byShip.get(team.shipId)?.flagship || team.occupied)) return 'player'
    return 'reserve'
  }
  const shipLabel = (team: CrewTeamView) => {
    const vessel = team.shipId ? byShip.get(team.shipId) : undefined
    return vessel ? vessel.name + (vessel.flagship ? text('ui.playerStationGame.crew.flagship') : '') : text('ui.playerStationGame.crew.unbound')
  }
  const focusTeam = (id: string) => {
    setSelectedId(id)
    onSection?.(runtime.g.crew.teams.find(entry => entry.id === id)?.selection ? 'selection' : 'training')
  }
  const combatShips = new Set(combatRosterOf(runtime.state))
  const templates = runtime.g.security.templates ?? []
  const template = templates.find(entry => String(entry.slot) === formation)
  const inFormation = (entry: CrewTeamView) => {
    if (formation === 'all') return true
    if (formation === 'combat') return !!entry.shipId && combatShips.has(entry.shipId)
    const index = template?.teamIds.indexOf(entry.id) ?? -1
    return index >= 0 && !!entry.shipId && template?.shipIds[index] === entry.shipId
  }
  const search = query.trim().toLowerCase()
  const roster = view.teams.filter(team => (filter === 'all' || group(team) === filter) && inFormation(team)
    && (!search || (team.name + ' ' + shipLabel(team)).toLowerCase().includes(search)
      || team.members.some(index => String(index + 1) === search)))
  const team = view.teams.find(team => team.id === selectedId) ?? view.teams[0]
  const teamChoices: StationChoiceOption[] = view.teams.map(entry => ({
    id: entry.id,
    title: entry.name,
    detail: `${status.get(entry.id)} · ${shipLabel(entry)}${entry.paused ? ` · ${text('ui.playerStation.paused')}` : ''}`,
    searchText: `${entry.name} ${shipLabel(entry)}`,
    selected: team?.id === entry.id,
  }))
  const createShipChoices: StationChoiceOption[] = eligibleShips.map(entry => ({
    id: entry.id,
    title: entry.name,
    detail: `${text('ui.playerStationGame.crew.shipTier', { p1: entry.tier })}${entry.flagship ? text('ui.playerStationGame.crew.flagship') : ''}`,
    searchText: entry.name,
    selected: ship?.id === entry.id,
  }))
  const createRows = eligibleShips.filter(ship => ship.tier === createTier && (!fleetOnly || combatShips.has(ship.id))
    && ship.name.toLowerCase().includes(shipQuery.trim().toLowerCase())).map(ship => ({
    key: ship.id, name: ship.name, people: createTier, eligible: true,
    detail: <span>{ship.name}{ship.flagship && text('ui.playerStationGame.crew.flagship')} · {text('ui.playerStationGame.crew.shipTier', { p1: ship.tier })}</span>,
  }))
  const bindings = new Map<string, typeof eligibleShips[number]>()
  if (operation === 'restore') {
    const pool = [...eligibleShips].sort((a, b) => b.tier - a.tier || Number(a.flagship) - Number(b.flagship))
    for (const entry of roster.filter(t => t.archived).sort((a, b) => a.tier - b.tier)) {
    const index = pool.findIndex(ship => ship.tier === entry.tier)
      if (index >= 0) bindings.set(entry.id, pool.splice(index, 1)[0])
    }
  }
  const courseReady = view.courses.some(entry => entry.id === batch && entry.unlocked)
  const rows = roster.map(entry => {
    const ship = entry.shipId ? byShip.get(entry.shipId) : undefined
    const restore = bindings.get(entry.id)
    const eligible = operation === 'restore' ? !!restore : !entry.occupied && (operation === 'plan'
      ? courseReady && entry.activity === 'idle' && !entry.archived && !entry.selection && !entry.planned && !!entry.growthRemaining
        && (batchPlan.target === undefined || entry.growth < batchPlan.target)
        && !!ship?.available && !ship.flagship && ship.trainingTags.includes(batch) : crewCanManage(entry, operation))
    return {
      key: JSON.stringify([entry.id, restore?.id ?? entry.shipId, entry.tier]), id: entry.id,
      name: entry.name, eligible, people: entry.tier,
      detail: <button type="button" className={`app-player-station-project-link${team?.id === entry.id ? ' is-selected' : ''}`}
        style={{ flex: '1 1 0', minWidth: 0, overflowWrap: 'anywhere' }} onClick={() => focusTeam(entry.id)}>
        <strong>{entry.name} · {status.get(entry.id)}
          {entry.paused && <> · {text('ui.playerStationGame.crew.blocked.paused')}</>}</strong>
        {!!entry.queuePosition && <span>{queue(entry)}</span>}
        {entry.archived ? <span>{text('ui.playerStationGame.crew.shipTier', { p1: entry.tier })}
          {restore && <> · {text('ui.playerStationGame.crew.restoreShip', { p1: restore.name })}{restore.flagship && text('ui.playerStationGame.crew.flagship')}</>}</span>
          : <span>{text('ui.playerStationGame.crew.members', { p1: shipLabel(entry),
            p2: entry.members.map(index => index + 1).join(' / '), p3: entry.tier })}</span>}
        <CrewRosterTalent team={entry} text={text} />
        {entry.planned && <span>{sourceLabel(text, entry.course)}</span>}
        {!entry.selection && <CrewSummary team={entry} text={text} target={operation === 'plan' ? batchPlan.target : undefined} />}
        {!entry.archived && entry.blocked && !['paused', 'seat', 'ship'].includes(entry.blocked) &&
          <span className="app-dim">{text(`ui.playerStationGame.crew.blocked.${entry.blocked}`)}</span>}
      </button>,
    }
  })
  const submit = (keys: string[]) => {
    const selected = new Set(keys)
    const teamIds = rows.filter(row => selected.has(row.key)).map(row => row.id)
    if (operation === 'plan') onCommand('crew', { kind: 'batch', teamIds, course: batch, ...batchPlan })
    else if (operation === 'restore') onCommand('crew', { kind: 'bulk', operation,
      bindings: teamIds.map(teamId => ({ teamId, shipId: bindings.get(teamId)!.id })) })
    else onCommand('crew', { kind: 'bulk', operation, teamIds })
  }
  const waiting = view.teams.filter(team => team.queuePosition).sort((a, b) => a.queuePosition - b.queuePosition)
  const pending = view.teams.filter(entry => entry.pending)
  const createDialog = createOpen && <div className="app-modal-mask" onClick={closeCreate}>
    <div className="app-modal app-modal-wide app-station-crew-create-modal" role="dialog" aria-modal="true"
      aria-label={text('ui.playerStationGame.crew.create')} onClick={event => event.stopPropagation()}>
      <div className="app-modal-head">
        <strong>{text('ui.playerStationGame.crew.create')}</strong>
        <button type="button" className="app-btn is-small" onClick={closeCreate}>{text('ui.FitPage.055')}</button>
      </div>
      <div className="app-modal-body">
        <label className="app-player-station-field">{text('ui.playerStationGame.crew.name')}
          <input maxLength={48} value={name} onChange={event => setName(event.target.value)} placeholder={defaultName} /></label>
        <div className="app-player-station-field">{text('ui.playerStationGame.crew.targetShip')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setCreateShipModal(true)}>
            {ship?.name ?? text('ui.playerStationGame.noShip')}{ship ? ` · ${text('ui.playerStationGame.crew.shipTier', { p1: ship.tier })}` : ''}
          </button></div>
        {ship && <span>{text('ui.playerStationGame.crew.preview', { p1: ship.tier, p2: Math.max(0, free - ship.tier) })}</span>}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn is-primary" disabled={!ship || free < (ship?.tier ?? Number.MAX_SAFE_INTEGER)} onClick={() => {
            if (!ship) return
            const id = `crew-${runtime.g.crew.sequence + 1}`
            onCommand('crew', { kind: 'create', tier: ship.tier, shipId: ship.id, name: name.trim() || defaultName })
            closeCreate()
            focusTeam(id)
            setName('')
          }}><Users size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.create')}</button>
        </div>
      </div>
    </div>
  </div>
  return <section className="app-player-station wh-crew" aria-label={text('ui.playerStationGame.crew.title')}>
    <header className="app-player-station-head"><h3 className="app-player-station-title"><Users size={17} aria-hidden="true" />{text('ui.playerStationGame.crew.title')}</h3>
      {section && teamPage && team && <div className="app-player-station-field">{text('ui.stationSections.029')}
        <button type="button" className="app-btn app-station-choice-trigger" data-station-team="" onClick={() => setTeamModal(true)}>
          {team.name} · {status.get(team.id)} · {shipLabel(team)}
        </button>
      </div>}
      {!!view.teams.length && show('roster') && <strong>{text('ui.playerStationGame.crew.rosterSize',
        { p1: roster.length, p2: roster.reduce((n, entry) => n + entry.members.length, 0) })}</strong>}
      {show('roster') && <button type="button" className="app-btn is-primary" data-crew-create="" onClick={() => setCreateModal(true)}>
        <Users size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.create')}</button>}
      <span>{text('ui.playerStationGame.crew.headcount', { p1: members.size, p2: free })}</span>
      <span>{text('ui.playerStationGame.crew.seats', { p1: view.seatUsed, p2: view.seatCount })}</span></header>
    <div className="wh-crew-seats" hidden={!show('seats')}>
    {pending.map(team => <CrewDispatch key={team.id} team={team} view={view} text={text} onCommand={onCommand} />)}
    {section && !pending.length && !view.seats.length && !waiting.length && <span className="app-dim">{text('ui.stationSections.032')}</span>}
    <div className="app-player-station-crew-options">{view.seats.map(seat => {
      const entry = view.teams.find(team => team.id === seat.teamId)
      const exam = entry?.activity === 'qualifying'
      return <button type="button" data-crew-seat={seat.cellIndex} key={seat.cellIndex + '-' + seat.slot} className="app-btn" disabled={!entry}
        onClick={() => entry && focusTeam(entry.id)}>
        <strong>{text('ui.playerStationGame.crew.seatNumber', { p1: seat.cellIndex + 1, p2: seat.slot + 1 })}</strong>
        {entry ? <>
          <span>{entry.name} · {shipLabel(entry)}</span>
          <span>{exam ? stationGameLabel(text, 'qualifying') : sourceLabel(text, entry.course)} · {text('ui.playerStationGame.crew.time',
            { p1: Math.ceil((exam ? entry.qualificationRemainingMs : entry.remainingMs) / 1000) })}</span>
          {!exam && <CrewSummary team={entry} text={text} />}
          {entry.blocked && <span>{text(`ui.playerStationGame.crew.blocked.${entry.blocked}`)}</span>}
        </> : <span>{text(seat.academy ? 'ui.playerStationGame.crew.academyBusy' : seat.online
          ? 'ui.playerStationGame.crew.emptySeat' : 'ui.playerStationGame.crew.blocked.training')}</span>}
      </button>
    })}</div>
    {!!waiting.length && <details>
      <summary>{text('ui.playerStationGame.crew.waiting', { p1: waiting.length })}</summary>
      <CrewPages rows={waiting} text={text}>{(page, offset) => <ol className="app-player-station-crew-queue" start={offset + 1}>{page.map(entry => <li key={entry.id}>
        <button type="button" className="app-btn" onClick={() => focusTeam(entry.id)}>{entry.name}</button>
        {' '}{shipLabel(entry)} · {entry.activity === 'qualifying' ? stationGameLabel(text, 'qualifying') : sourceLabel(text, entry.course)}
        {' · '}{queue(entry)} · {status.get(entry.id)}
        {entry.blocked && entry.blocked !== 'seat' && <> · {text(`ui.playerStationGame.crew.blocked.${entry.blocked}`)}</>}
        <CrewSummary team={entry} text={text} />
      </li>)}</ol>}</CrewPages>
    </details>}
    </div>
    {!!stationedShips.length && <section className="app-player-station-actions">
      <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.stationShips')}</h4>
      {stationedShips.map(ship => <div className="app-player-station-actions" key={ship.id}>
        <span>{ship.name}</span>
        <button type="button" className="app-btn" disabled={!!view.teams.some(team => team.shipId === ship.id) || !!runtime.g.shipLocks[ship.id] || runtime.g.population.plan?.shipId === ship.id}
          onClick={() => onCommand('crew', { kind: 'recall-ship', shipId: ship.id })}>{text('ui.playerStationGame.crew.recallShip')}</button>
      </div>)}
    </section>}
    <section hidden={!show('bulk')}>
      <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.bulkCreate')}</h4>
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.crew.applyTier')}
          <select value={createTier} onChange={event => setCreateTier(Number(event.target.value) as 1 | 2 | 3)}>
            {[1, 2, 3].map(n => <option key={n} value={n}>{text('ui.playerStationGame.crew.shipTier', { p1: n })}</option>)}
          </select></label>
        <label className="app-player-station-field">{text('ui.playerStationGame.crew.targetShip')}
          <input value={shipQuery} onChange={event => setShipQuery(event.target.value)} /></label>
        <label className="app-player-station-toggle">
          <input type="checkbox" checked={fleetOnly} onChange={event => setFleetOnly(event.target.checked)} />
          {text('ui.playerStationGame.crew.currentFleet')}</label>
        <span>{text('ui.playerStationGame.crew.shipList', { p1: createRows.length })}</span>
      </div>
      <CrewPicker key={JSON.stringify([createTier, shipQuery, fleetOnly])} size={rosterSize && rosterSize * 2} rows={createRows} text={text} action="create" free={free}
        preview={count => text('ui.playerStationGame.crew.newTeams', { p1: count })}
        submit={keys => {
          const start = runtime.g.crew.sequence + 1
          onCommand('crew', { kind: 'bulk', operation: 'create', tier: createTier,
            ships: keys.map((shipId, i) => ({ shipId, name: text('ui.playerStationGame.crew.numbered', { p1: start + i }) })) })
          focusTeam(`crew-${start}`)
        }} />
    </section>
    {!view.teams.length && (teamPage || show('roster')) && <div className="app-player-station-actions">
      <span className="app-dim">{text('ui.playerStationGame.crew.empty')}</span>
      <button type="button" className="app-btn is-primary" onClick={() => setCreateModal(true)}>{text('ui.playerStationGame.crew.create')}</button>
    </div>}
    {!!view.teams.length && <section hidden={!show('roster')} className="wh-crew-roster">
        <div className="app-player-station-actions">
          <label className="app-player-station-field">{text('ui.playerStationGame.crew.crewList')}
            <input value={query} onChange={event => setQuery(event.target.value)} /></label>
          <label className="app-player-station-field">{text('ui.playerStationGame.crew.filter')}
            <select value={filter} onChange={event => setFilter(event.target.value as Filter)}>
              {filters.map(key => <option key={key} value={key}>{text(`ui.playerStationGame.crew.group.${key}`)} · {view.teams.filter(t => key === 'all' || group(t) === key).length}</option>)}
            </select></label>
          <label className="app-player-station-field">{text('ui.playerStationGame.security.template')}
            <select value={formation} onChange={event => setFormation(event.target.value)}>
              <option value="all">{text('ui.playerStationGame.crew.group.all')}</option>
              <option value="combat">{text('ui.playerStationGame.crew.currentFleet')}</option>
              {templates.map(entry => <option key={entry.slot} value={entry.slot}>{text('ui.playerStationGame.security.slot', { p1: entry.slot + 1 })}</option>)}
            </select></label>
          <label className="app-player-station-field">{text('ui.playerStationGame.crew.manage')}
            <select value={operation} onChange={event => setOperation(event.target.value as keyof typeof operations)}>
              {Object.entries(operations).map(([key, label]) => <option key={key} value={key}>{text(label)}</option>)}
            </select></label>
          {operation === 'plan' && <>
            <label className="app-player-station-field">{text('ui.playerStationGame.crew.course')}
              <select value={batch} onChange={event => setBatch(event.target.value as CrewCourse)}>
                {view.courses.map(entry => <option key={entry.id} value={entry.id} disabled={!entry.unlocked}>{sourceLabel(text, entry.id)}</option>)}
              </select></label>
            <span className="app-dim">{text(`ui.playerStationGame.crew.needs.${batch}`)}</span>
            {roster.some(entry => !entry.talent && entry.talentOptions?.length) && <span>{text('ui.playerStationGame.crew.talent.batch')}</span>}
          </>}
        </div>
        {operation === 'plan' && <CrewPlanFields text={text} plan={batchPlan} change={setBatchPlan} />}
        <CrewPicker key={JSON.stringify([filter, query, formation, operation, batch])} size={rosterSize} rows={rows} free={free} action={operation}
          text={text} submit={submit} preview={count => operation === 'plan' ? text('ui.playerStationGame.crew.batchPlan', { p1: count })
            : `${text(operations[operation])} · ${count}`} />
    </section>}
    <div hidden={!teamPage} className="wh-crew-detail">
      {team && <CrewTeam key={team.id} focus={focusTeam} team={team} view={view} ships={ships} runtime={runtime} status={status.get(team.id)!} queue={queue(team)}
        text={text} onCommand={onCommand} free={free} section={section} onSection={onSection} />}
      <div hidden={!show('skills')}>
        <CrewTrainers view={view} team={team} text={text} onCommand={onCommand} />
      </div>
      <div hidden={!show('selection')}>
        <SelectionStations view={view} text={text} focus={focusTeam} />
        <CrewRetired view={view} text={text} focus={focusTeam} />
      </div>
    </div>
    {teamModal && <StationChoiceModal text={text} title={text('ui.stationSections.029')} options={teamChoices}
      onClose={() => setTeamModal(false)} onSelect={id => { setSelectedId(id); setTeamModal(false); onSection?.(runtime.g.crew.teams.find(entry => entry.id === id)?.selection ? 'selection' : 'training') }} />}
    {createDialog && (typeof document === 'undefined' ? createDialog : createPortal(createDialog, document.body))}
    {createShipModal && <StationChoiceModal text={text} title={text('ui.playerStationGame.crew.targetShip')} options={createShipChoices}
      onClose={() => setCreateShipModal(false)} onSelect={id => { setShipId(id); setCreateShipModal(false) }} />}
  </section>
}

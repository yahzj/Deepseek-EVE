import { useStationTarget } from './PlayerStationGameSupport'
import { stationRangePreview } from '../../../../../../../packages/core/src/playerStation/gameShips'
import { useState } from 'react'
import { CREW_CAREER_TEXT_IDS } from '../../../../../../../packages/data/src/l10n/crewCareer'
import { ArrowRight, Check, Circle, Flag, MapPinned, Pause, Play, Shield, Square, Truck } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { stationCampaignView, type StationStageGoal } from '../../../../../../../packages/core/src/playerStation/campaign'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import type { StationGameCommand } from './PlayerStationGameSupport'
import type { StationTab } from './PlayerStationGamePage'
import type { SectionOf } from './StationSections'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

import { commandBudgetOf, COMMAND_STANDING_REQUIRED, COMBAT_MAX_SHIPS, shipCommandCostOf } from '../../../../../../../packages/core/src/combat/command/rules'
import { fleetDefOf, shipDisplayName } from '../../../../../../../packages/core/src/instances'
import { crewBattleEventText } from '../../../../../../../packages/core/src/playerStation/crewBattleEvents'
import { researchCompleted } from '../../../../../../../packages/core/src/playerStation/research'
import { frontierView } from '../../../../../../../packages/core/src/playerStation/frontier'
import { frontierBusy } from '../../../../../../../packages/core/src/playerStation/frontierRoutes'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { StationPirates } from './StationPirates'
import { DefenseOrders, DefensePractice } from './StationScienceDefense'
import { reportTime } from './StationSiegeSummary'
import { confirmDuty, dutyChanges, dutyStatus } from './PlayerStationGameCrewDuty'
import { trainingDutySelection } from '../../../../../../../packages/core/src/playerStation/crewDuty'
import { outsideBlocked } from '../../../../../../../packages/core/src/playerStation/siegePort'
import { SECURITY_SLOTS, SECURITY_TEMPLATES, stationSecurityPreview,
  type SecurityRoute, type SecuritySlot, type StationSecurityReport } from '../../../../../../../packages/core/src/playerStation/security'

interface SecurityProps { runtime: PlayerStationGameRuntime; text: PlayerStationText; onCommand: StationGameCommand }

function SecurityReports({ reports, text, teamNames, shipName, materialList, sourceName, routeName, now, onSection }: {
  now: number; onSection?: (key: SecuritySection) => void
  reports: StationSecurityReport[]; text: PlayerStationText; teamNames: (ids: readonly string[]) => string
  shipName: (id: string) => string; materialList: (bill: Record<string, number>) => string; sourceName: (id: string) => string
  routeName: (id: string) => string
}) {
  const [limit, setLimit] = useState(8)
  return <section className="wh-security-reports">
    <h4 className="app-player-station-label">{text('ui.stationPirates.083')}</h4>
    {!reports.length && <span className="app-dim">{text('ui.playerStationGame.security.noReports')}</span>}
    {reports.slice(-limit).reverse().map(r => <details key={r.id} className="app-player-station-project">
      <summary>{r.drill && <>{text('ui.playerStationGame.security.drill')} · </>}{r.stage && r.kind !== 'returned'
        ? text(`ui.playerStationGame.security.${r.stage}`) : r.interdict && r.kind !== 'returned' ? text('ui.stationPirates.114') : r.kind === 'harassment' ? text('ui.stationGuard.004') : stationGameLabel(text, r.kind)}
        {' · '}{r.route && !r.battleMs && r.outcome === 'victory' ? text('ui.playerStationGame.security.safePassage')
          : r.outcome ? stationGameLabel(text, r.outcome) : r.reason ? stationGameLabel(text, r.reason) : text('ui.playerStationGame.status.completed')}
        {/* ⟪文案调整 2026-12-27⟫ 单列出勤和实际交火，注明战报发生站时。 */}
        {r.kind === 'clear' && !r.drill && r.outcome === 'victory' && !r.battleMs && <> · {text('ui.stationReturn.032')}</>}
        {' · '}{reportTime(text, r.clockMs, now)}</summary>
      <div className="app-player-station-notice">
        {r.route && <span>{text(`ui.playerStationGame.security.${r.route}`)}</span>}
        {r.sourceId && <strong>{sourceName(r.sourceId)}</strong>}
        {r.routeGalaxyId && <strong>{text('ui.playerStationGame.security.routeMission')} · {routeName(r.routeGalaxyId)}</strong>}
        {r.reinforced && <span>{text('ui.playerStationGame.security.reinforced')}</span>}
        {r.supplyCut !== undefined && <span>{text(r.supplyCut ? 'ui.playerStationGame.security.cut' : 'ui.playerStationGame.security.intact')}</span>}
        {r.battleMs && <span>{text('ui.playerStationGame.security.battleTime', { p1: Math.ceil(r.battleMs / 1000) })}</span>}
      </div>
      <div>{teamNames(r.teamIds)}{r.shipIds && <> · {r.shipIds.map(shipName).join(' / ')}</>}</div>
      {r.outcome === 'defeat' && <span className="is-missing">{text('ui.playerStationGame.security.regroup')}</span>}
      {r.missing && <span className="is-missing">{text('ui.playerStationGame.security.short', { p1: materialList(r.missing) })}</span>}
      <dl className="app-player-station-recovery-list">
        <div><dt>{text('ui.playerStationGame.security.consumed')}</dt><dd>{materialList(r.ammoUsed)}</dd></div>
        {Object.keys(r.reward).length > 0 &&
          <div><dt>{text('ui.playerStationGame.security.reward')}</dt><dd>{materialList(r.reward)}</dd></div>}
      </dl>
      {onSection && !r.drill && r.outcome && (r.kind === 'raid' || r.kind === 'clear') &&
        <button type="button" className="app-btn is-small" onClick={() => onSection('spoils')}>{text('ui.stationReturn.037')}</button>}
      {r.crewEvents?.map((event, i) => <div key={i}>{teamNames([event.teamId])} · {crewBattleEventText(event,text,shipName)}
        {!!event.masteryCount && <strong className="app-player-station-crew-active"
          title={text(CREW_CAREER_TEXT_IDS[`ui.playerStationGame.career.effect.${event.skillId}`])}>
          {' · '}{text(CREW_CAREER_TEXT_IDS['ui.playerStationGame.career.triggers'], { p1: event.masteryCount })}
        </strong>}
      </div>)}
    </details>)}
    {reports.length > limit && <div><button type="button" className="app-btn" onClick={() => setLimit(limit + 8)}>
      {text('ui.playerStationGame.security.older')}</button></div>}
  </section>
}

type SecuritySection = SectionOf<'security'>

export function PlayerStationGameSecurity({ runtime, text, onCommand, section, onSection, compactRoster }: SecurityProps & {
  section?: SecuritySection
  compactRoster?: boolean
  onSection?: (key: SecuritySection) => void
}) {
  const frontier = frontierView(runtime)
  const destination = useStationTarget()
  const [drafts, setDrafts] = useState<Record<SecuritySlot, string[]>>({ mission: [], mission2: [] })
  const [target, setTarget] = useState<SecuritySlot>('mission')
  const [route, setRoute] = useState<SecurityRoute>('harbor')
  const [selectedSourceId, setSource] = useState(() => destination?.sourceId
    ?? (frontier.warning && frontier.current ? runtime.g.security.sources[frontier.current.source]?.id : undefined) ?? '')
  const [lastDestination, setLastDestination] = useState(destination)
  if (destination !== lastDestination) {
    setLastDestination(destination)
    if (destination?.sourceId) setSource(destination.sourceId)
  }
  const [template, setTemplate] = useState(0)
  const [showAll, setAll] = useState(false)
  const [offset, setOffset] = useState(0)
  const [selectedRouteId, setSelectedRouteId] = useState('')
  const [patrolRouteId, setPatrolRouteId] = useState('')
  const [patrolReserveBatches, setPatrolReserveBatches] = useState(1)
  const [routeModal, setRouteModal] = useState<'clear' | 'patrol' | null>(null)
  const [choiceModal, setChoiceModal] = useState<'source' | 'template' | null>(null)
  const view = runtime.securityView(), host = runtime.securityDutyHost()
  const miningRoutes = runtime.miningRoutesView()
  const inBattle = runtime.g.frontier.battle?.post
  const guardBusy = runtime.g.siege.critical || !!view.raid || frontierBusy(runtime.g, 'security', { kind: 'unguard' })
  const teams = runtime.g.crew.teams.filter(t => !t.archived).map(crewForDisplay(text, runtime.g.crew))
  const passive = researchCompleted(runtime.g.research, 'station-observation') && host.warningOnline()
  const teamMap = new Map(teams.map(team => [team.id, team]))
  const source = view.sources.find(entry => entry.id === selectedSourceId && !entry.cleared) ?? view.sources.find(entry => !entry.cleared)
  const slot = view.jointReady ? target : 'mission', other = slot === 'mission' ? 'mission2' : 'mission'
  const selected = drafts[slot]
  const setSelected = (ids: string[]) => setDrafts({ ...drafts, [slot]: ids })
  const available = new Set(teams.filter(t => host.team(t.id)?.available).map(t => t.id))
  const sourceName = (id: string) => text(`ui.playerStationGame.security.sourceName.${id}`)
  const sourceChoices: StationChoiceOption[] = view.sources.map(entry => ({ id: entry.id, title: sourceName(entry.id),
    detail: entry.cleared ? text('ui.playerStationGame.status.cleared') : text('ui.playerStationGame.status.idle'), disabled: entry.cleared, selected: source?.id === entry.id }))
  const templateChoices: StationChoiceOption[] = SECURITY_TEMPLATES.map(index => ({ id: String(index), title: text('ui.playerStationGame.security.slot', { p1: index + 1 }), selected: template === index }))
  const shipName = (id: string) => runtime.state.fleet[id] ? shipDisplayName(runtime.state,runtime.ctx,id) : text('ui.playerStationGame.security.lost')
  const teamNames = (ids: readonly string[]) => ids.map(id => teamMap.get(id)?.name ?? text('ui.playerStationGame.security.unknownTeam')).join(' / ')
  const materialList = (items: Record<string, number>) => Object.entries(items).filter(([, n]) => n > 0)
    .map(([id, n]) => `${runtime.ctx.modules.get(id)?.name ?? runtime.host.itemName(id)} × ${number.format(n)}`).join(' / ') || text('ui.playerStationGame.none')
  const preview = stationSecurityPreview(runtime.g.security, host, selected)
  const [range,setRange]=useState<{ key:string; result:ReturnType<typeof stationRangePreview> }>()
  const sourceId=source?.id??view.sources[0]?.id
  const routeTarget = miningRoutes.find(route => route.galaxyId === selectedRouteId && route.availableForClear)
    ?? miningRoutes.find(route => route.availableForClear)
  const patrolRoutes = miningRoutes.filter(route => route.status === 'protected' || route.status === 'contested')
  const patrolTarget = patrolRoutes.find(route => route.galaxyId === patrolRouteId) ?? patrolRoutes[0]
  const patrolMission = patrolTarget && view.missions.find(m => m.kind === 'patrol' && m.routeGalaxyId === patrolTarget.galaxyId)
  const clearRouteChoices: StationChoiceOption[] = miningRoutes.filter(route => route.availableForClear).map(route => ({
    id: route.galaxyId, title: route.name, detail: text(`ui.playerStationGame.security.routeStatus.${route.status}`), searchText: route.name,
    selected: routeTarget?.galaxyId === route.galaxyId,
  }))
  const patrolRouteChoices: StationChoiceOption[] = patrolRoutes.map(route => ({
    id: route.galaxyId, title: route.name, detail: text(`ui.playerStationGame.security.routeStatus.${route.status}`), searchText: route.name,
    selected: patrolTarget?.galaxyId === route.galaxyId,
  }))
  const rangeKey=JSON.stringify([sourceId,preview.ok?preview.entry.shipIds:null])
  const rangeReport=range?.key===rangeKey?range.result:undefined
  const guardShort = !!Object.keys(view.guardSupplies?.missing ?? {}).length
  const supplyInfo = (plan: typeof view.guardSupplies) => plan && <>
    {!!Object.keys(plan.need).length && <span className="app-dim">{text('ui.stationGuard.002', { p1: materialList(plan.need) })}</span>}
    {!!Object.keys(plan.missing).length && <span className="is-missing">{text('ui.playerStationGame.security.short', { p1: materialList(plan.missing) })}</span>}
    {!!plan.damaged.length && <span className="is-missing">{text('ui.stationGuard.003', { p1: plan.damaged.map(shipName).join(' / ') })}</span>}
  </>
  const budget = commandBudgetOf(runtime.state,runtime.ctx,selected.flatMap(id => teamMap.get(id)?.shipId ?? []))
  const training = trainingDutySelection(teams, available, selected, drafts[other])
  const changes = dutyChanges(teams, selected, text)
  const closed = runtime.g.siege.closed
  const guardLocked = outsideBlocked(runtime.g, 'security', { kind: 'guard' })
  const guardResumeLocked = outsideBlocked(runtime.g, 'security', { kind: 'resume', target: 'guard' })
  const ready = preview.ok && view.ready
  const canStart = ready && !view[slot]
  const saved = view.templates?.find(row => row.slot === template)
  const changed = saved?.teamIds.some((id,i) => teamMap.get(id)?.shipId !== saved.shipIds[i])
  const start = (kind: 'patrol' | 'clear' | 'escort' | 'guard', interdict = false) => {
    const trainingShipIds = confirmDuty(teams, selected, kind === 'guard', text)
    if (!trainingShipIds) return
    const dispatch = { teamIds: selected, trainingShipIds }
    if (kind === 'guard') onCommand('security', { kind: 'guard', ...dispatch })
    else onCommand('security', { kind: 'start', missionKind: kind, target: slot, ...(interdict && { interdict }), ...dispatch,
      ...(kind === 'escort' ? { route } : { sourceId: source?.id }) })
    setSelected([])
  }
  const clearMiningRoute = () => {
    if (!routeTarget || !selected.length) return
    const trainingShipIds = confirmDuty(teams, selected, false, text)
    if (!trainingShipIds) return
    onCommand('security', { kind: 'start', missionKind: 'clear', target: slot, routeGalaxyId: routeTarget.galaxyId, teamIds: selected, trainingShipIds })
    setSelected([])
  }
  const configureMiningPatrol = () => {
    if (!patrolTarget || patrolMission) return
    if (patrolTarget.patrol?.pausedReason) {
      onCommand('security', { kind: 'route-patrol', action: 'resume', galaxyId: patrolTarget.galaxyId })
    } else if (patrolTarget.patrol) {
      onCommand('security', { kind: 'route-patrol', action: 'disable', galaxyId: patrolTarget.galaxyId })
    } else if (selected.length) {
      onCommand('security', { kind: 'route-patrol', action: 'enable', galaxyId: patrolTarget.galaxyId,
        teamIds: selected, reserveBatches: patrolReserveBatches })
      setSelected([])
    }
  }
  const joint = () => {
    const trainingShipIds = confirmDuty(teams, [...drafts.mission, ...drafts.mission2], false, text)
    if (!trainingShipIds) return
    const jointDispatch = { teamIds: drafts.mission, secondTeamIds: drafts.mission2, trainingShipIds }
    onCommand('security', { kind: 'joint', ...jointDispatch,
      sourceId: source?.id ?? view.sources[2].id })
    setDrafts({ mission: [], mission2: [] })
  }
  const roster = teams.filter(t => showAll || selected.includes(t.id) || available.has(t.id))
  const pageSize = compactRoster ? 4 : COMBAT_MAX_SHIPS
  const pages = Math.max(1, Math.ceil(roster.length / pageSize))
  const current = Math.min(Math.floor(offset / pageSize), pages - 1)
  const visible = roster.slice(current * pageSize, (current + 1) * pageSize)
  const show = (key: SecuritySection) => !section || section === key
  const toFleet = onSection && <button type="button" className="app-btn" onClick={() => onSection('fleet')}>
    {text('ui.stationSections.028')}<ArrowRight size={14} aria-hidden="true" />
  </button>
  return <section className="app-player-station wh-security" aria-label={text('ui.playerStationGame.security.title')}>
    {show('intel') && <>
    {section === 'intel' && <DefensePractice runtime={runtime} text={text} onCommand={onCommand} />}
    <header className="app-player-station-head"><h3 className="app-player-station-title"><Shield size={17} aria-hidden="true" />{text('ui.playerStationGame.security.title')}</h3>
      <span>{text('ui.playerStationGame.security.cleared', { p1: view.sources.filter(entry => entry.cleared).length, p2: view.sources.length })}</span></header>
    {/* ⟪文案调整 2026-12-24⟫ 按实际航迹和敌情提示，撤去定时来袭说明。 */}
    <StationPirates frontier={frontier} security={view} text={text} sourceName={sourceName}
      materialList={materialList} passive={passive} threat={id => runtime.ctx.anomalies.get(id)?.threat ?? 0} />
    <section className="app-player-station-project" aria-label={text('ui.playerStationGame.security.miningRoutes')}>
      <div className="app-player-station-project-head">
        <strong><MapPinned size={15} aria-hidden="true" /> {text('ui.playerStationGame.security.miningRoutes')}</strong>
        <span className="app-dim">{text('ui.playerStationGame.security.routeClearHelp')}</span>
      </div>
      <div className="app-player-station-notice">
        {miningRoutes.map(route => <span key={route.galaxyId}>
          <strong>{route.name}</strong> · {text(`ui.playerStationGame.security.routeStatus.${route.status}`, route.remainingMs === undefined ? undefined
            : { p1: `${Math.ceil(route.remainingMs / 3_600_000)} h` })}
          {' · '}{text('ui.playerStationGame.security.routeBelt', { p1: route.beltNames.join('、') })}
          {route.patrol && <> · {route.patrol.pausedReason
              ? text('ui.playerStationGame.security.routePatrolPaused', { p1: text(`ui.playerStationGame.security.routePatrolReason.${route.patrol.pausedReason}`) })
              : view.missions.some(m => m.kind === 'patrol' && m.routeGalaxyId === route.galaxyId)
                ? text('ui.playerStationGame.security.routePatrolActive') : text('ui.playerStationGame.security.routePatrol')}</>}
          {route.patrol && Object.keys(route.patrol.minimumStock).length > 0 && <>
            {' · '}{text('ui.playerStationGame.security.routePatrolMinimum')}: {materialList(route.patrol.minimumStock)}
          </>}
        </span>)}
      </div>
      {routeTarget && <div className="app-player-station-actions">
        <div className="app-player-station-field">{text('ui.playerStationGame.security.routeMission')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setRouteModal('clear')}>{routeTarget.name}</button>
        </div>
        <button type="button" className="app-btn" disabled={!ready || !canStart || !selected.length} onClick={clearMiningRoute}>
          <MapPinned size={14} aria-hidden="true" />{text('ui.playerStationGame.security.routeClear')}
        </button>
      </div>}
      {patrolTarget && <div className="app-player-station-actions">
        <div className="app-player-station-field">{text('ui.playerStationGame.security.routePatrol')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setRouteModal('patrol')}>{patrolTarget.name}</button>
        </div>
        {!patrolTarget.patrol && <label className="app-player-station-field">{text('ui.playerStationGame.security.routePatrolReserve')}
          <select value={patrolReserveBatches} onChange={event => setPatrolReserveBatches(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>}
        <button type="button" className="app-btn" disabled={(!!patrolMission && !patrolTarget.patrol?.pausedReason)
          || (!patrolTarget.patrol && (!ready || !selected.length)) || (patrolTarget.patrol && !view.ready)} onClick={configureMiningPatrol}>
          {patrolTarget.patrol?.pausedReason ? <Play size={14} aria-hidden="true" /> : <Shield size={14} aria-hidden="true" />}
          {text(patrolTarget.patrol?.pausedReason ? 'ui.playerStationGame.security.routePatrolResume'
            : patrolTarget.patrol ? 'ui.playerStationGame.security.routePatrolDisable' : 'ui.playerStationGame.security.routePatrolEnable')}
        </button>
      </div>}
      {patrolTarget?.patrol && <div className="app-player-station-notice">
        <span>{text('ui.playerStationGame.security.routePatrolHelp')}</span>
        {patrolTarget.patrol.pausedReason === 'stock' && <span className="is-missing">{text('ui.playerStationGame.security.routePatrolStock')}</span>}
      </div>}
    </section>
    {onSection && <div><button type="button" className="app-btn is-small" onClick={() => onSection('spoils')}>
      {text('ui.stationReturn.037')}</button></div>}
    </>}
    {view.missions.filter(m => !Object.values(runtime.g.siege.assigned).includes(m.slot)
      && show(m.kind === 'escort' ? 'routes' : 'fleet')).map(m => <div key={m.id} className="app-player-station-project">
      <strong>{text(`ui.playerStationGame.security.${m.slot}`)} · {m.stage ? text(`ui.playerStationGame.security.${m.stage}`) : m.interdict ? text('ui.stationPirates.114') : stationGameLabel(text, m.kind)}
        {m.route && <> · {text(`ui.playerStationGame.security.${m.route}`)}</>}{m.sourceId && <> · {sourceName(m.sourceId)}</>}
        {m.routeGalaxyId && <> · {text('ui.playerStationGame.security.routeMission')} · {runtime.ctx.galaxies.get(m.routeGalaxyId)?.name ?? m.routeGalaxyId}</>}
        {' · '}{m.waiting ? text('ui.playerStationGame.security.waiting') : m.fighting || inBattle === m.slot
          ? text('ui.playerStationGame.security.engaged') : stationGameLabel(text,m.phase)}</strong>
      <span>{teamNames(m.teamIds)}{m.drill && <> · {text('ui.playerStationGame.security.drill')}</>}
        {m.supplyCut !== undefined && <> · {text(m.supplyCut ? 'ui.playerStationGame.security.cut' : 'ui.playerStationGame.security.intact')}</>}</span>
      {!m.waiting && <progress value={m.progressMs} max={m.durationMs} aria-label={text('ui.playerStationGame.security.missionProgress')} />}
      {m.legacyHold && m.phase !== 'returning' && <span className="app-dim">
        {text(m.phase === 'outbound' ? 'ui.playerStationGame.security.legacyOutbound' : 'ui.playerStationGame.security.legacyOperation')}
      </span>}
      <div className="app-player-station-project-head">
        <span className="app-dim">{!m.waiting && text('ui.playerStationGame.security.remaining', { p1: Math.ceil(m.remainingMs / 1000) })}
          {(m.blocked || m.reason) && <> · {stationGameLabel(text,m.blocked ?? m.reason!)}</>}</span>
        {m.phase !== 'returning' && <div className="app-player-station-actions">
          <button type="button" className="app-btn" disabled={inBattle === m.slot || m.blocked === 'command-points' || m.blocked === 'command-standing'}
            onClick={() => onCommand('security', { kind: m.paused ? 'resume' : 'pause', target: m.slot })}>
            {m.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(m.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}</button>
          <button type="button" className="app-btn is-warn" disabled={inBattle === m.slot || !!m.legacyHold && !!m.result}
            onClick={() => onCommand('security', { kind: 'stop', target: m.slot })}>
            <Square size={14} aria-hidden="true" />{text(m.waiting ? 'ui.playerStationGame.security.stopJoint' : 'ui.playerStationGame.security.stop')}</button>
        </div>}
      </div>
    </div>)}
    {show('defense') && (view.guard ? <div className="app-player-station-project">
      <strong>{text('ui.playerStationGame.security.guardTitle')} · {teamNames(view.guard.teamIds)}</strong>
      {view.raid && <progress value={view.raid.progressMs} max={view.raid.result.durationMs} aria-label={text('ui.playerStationGame.security.defending')} />}
      <span className="app-dim">{text(view.raid || inBattle === 'guard' ? 'ui.playerStationGame.security.defending'
        : guardLocked ? 'ui.stationSiege.054' : guardResumeLocked ? 'ui.stationReturn.003'
        : view.guard.paused ? 'ui.playerStationGame.security.guardPaused' : guardBusy ? 'ui.stationPirates.111'
        : guardShort ? 'ui.stationGuard.005' : 'ui.playerStationGame.security.guardReady')}</span>
      {supplyInfo(view.guardSupplies)}
      {view.guardBlocked && <span className="is-missing">{stationGameLabel(text,view.guardBlocked)}{' '}
        {text(view.raid ? 'ui.playerStationGame.security.legacyRaid' : 'ui.playerStationGame.security.legacyGuard')}</span>}
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!!view.raid || !!view.guardBlocked || (view.guard.paused ? guardShort || guardResumeLocked : guardBusy)} onClick={() => onCommand('security', { kind: view.guard!.paused ? 'resume' : 'pause', target: 'guard' })}>
          {view.guard.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(view.guard.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}</button>
        <button type="button" className="app-btn" disabled={guardBusy} onClick={() => onCommand('security', { kind: 'unguard' })}>
          <Square size={14} aria-hidden="true" />{text('ui.playerStationGame.security.unguard')}</button>
      </div>
    </div> : <div className="app-player-station-actions">{toFleet}</div>)}
    {show('defense') && <>
      <DefenseOrders runtime={runtime} text={text} onCommand={onCommand} />
      <DefensePractice runtime={runtime} text={text} onCommand={onCommand} />
    </>}
    {show('fleet') && <>
    {!view.ready && <span className="is-missing">{stationGameLabel(text,'facilities')}</span>}
    <div className="wh-fleet">
      <div className="wh-fleet-roster">
      <div className="app-player-station-project-head">
        <strong>{text('ui.playerStationGame.security.teams')}</strong>
        <label className="app-player-station-toggle"><input type="checkbox" checked={showAll} onChange={e => { setAll(e.target.checked); setOffset(0) }} />
          {text('ui.playerStationGame.security.showAll')}</label>
      </div>
      <div className="app-player-station-actions">
        {SECURITY_SLOTS.map(s => <button key={s} type="button" className={s === slot ? 'app-btn is-primary' : 'app-btn'}
          disabled={s === 'mission2' && !view.jointReady} aria-pressed={slot === s} onClick={() => setTarget(s)}>
          {text(`ui.playerStationGame.security.${s}`)} · {drafts[s].length}</button>)}
        <button type="button" className="app-btn" disabled={!selected.length} onClick={() => setSelected([])}>
          {text('ui.playerStationGame.security.reset')}</button>
        <button type="button" className="app-btn" disabled={!training.added} title={text('ui.stationCrewShift.004')}
          onClick={() => setSelected(training.teamIds)}>
          {text('ui.stationCrewShift.003', { p1: training.added, p2: training.candidates })}</button>
      </div>
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.security.template')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('template')}>{text('ui.playerStationGame.security.slot', { p1: template + 1 })}</button></label>
        <button type="button" className="app-btn" disabled={!preview.ok} onClick={() => onCommand('security',{ kind: 'save-template', slot: template, teamIds: selected })}>
          {text(saved ? 'ui.playerStationGame.security.replace' : 'ui.playerStationGame.security.save')}</button>
        <button type="button" className="app-btn" disabled={!saved || changed} onClick={() => saved && setSelected([...saved.teamIds])}>
          {text('ui.playerStationGame.security.load')}</button>
        <button type="button" className="app-btn is-warn" disabled={!saved} onClick={() => onCommand('security',{ kind: 'delete-template', slot: template })}>
          {text('ui.playerStationGame.security.delete')}</button>
      </div>
      {saved && <span className="app-dim">{teamNames(saved.teamIds)}{changed && <> · {text('ui.playerStationGame.security.changed')}</>}</span>}
      <div className="wh-fleet-teams">
        {visible.map(team => {
          const checked = selected.includes(team.id), ship = team.shipId, busy = !available.has(team.id)
          return <label key={team.id} className="app-player-station-toggle">
            <input type="checkbox" checked={checked} disabled={!checked && (busy || selected.length >= COMBAT_MAX_SHIPS || drafts[other].includes(team.id))}
              onChange={e => setSelected(e.target.checked ? [...selected, team.id] : selected.filter(id => id !== team.id))} />
            {team.name} · {ship ? shipName(ship) : text('ui.playerStationGame.security.lost')}
            {ship && <> · {text('ui.playerStationGame.security.cost', { p1: shipCommandCostOf(fleetDefOf(runtime.state,runtime.ctx,ship)) })}</>}
            {(busy || team.planned) && <> · {dutyStatus(runtime, team, text) ?? stationGameLabel(text, 'busy')}</>}
            {drafts[other].includes(team.id) && <> · {text(`ui.playerStationGame.security.${other}`)}</>}
          </label>
        })}
        {!visible.length && <span className="app-dim">{text(teams.length ? 'ui.playerStationGame.security.noAvailable' : 'ui.playerStationGame.security.noTeams')}</span>}
      </div>
      {pages > 1 && <div className="app-player-station-actions">
        <button type="button" className="app-btn is-small" disabled={!current} onClick={() => setOffset((current - 1) * pageSize)}>{text('ui.playerStationGame.security.prev')}</button>
        <span aria-live="polite">{current + 1} / {pages}</span>
        <button type="button" className="app-btn is-small" disabled={current + 1 >= pages} onClick={() => setOffset((current + 1) * pageSize)}>{text('ui.playerStationGame.security.next')}</button>
      </div>}
      </div>
      <div className="wh-fleet-orders">
      {selected.length > 0 && <span>{teamNames(selected)}</span>}
      <div role="status" className="app-player-station-notice">
        <strong>{text('ui.playerStationGame.security.budget', { p1: selected.length, p2: budget.maxShips, p3: budget.cost, p4: budget.capacity })}</strong>
        <span className="app-dim">{text('ui.playerStationGame.security.standing', { p1: budget.standing, p2: COMMAND_STANDING_REQUIRED })}</span>
        {changes.map(change => <span key={change}>{change}</span>)}
        {!!changes.length && <span className="app-dim">{text(CREW_CAREER_TEXT_IDS['ui.playerStationGame.security.trainingDuty'])}</span>}
        {!!selected.length && !preview.ok && <span className="is-missing">{text(`ui.playerStationGame.status.${preview.reason}`)}</span>}
        {preview.ok && supplyInfo(host.guardSupplies?.(preview.entry.shipIds))}
        {preview.ok && sourceId && <div className="app-player-station-actions">
          <button type="button" className="app-btn is-small" data-guard-range="" onClick={()=>{
            setRange({key:rangeKey,result:stationRangePreview(runtime.state,runtime.ctx,preview.entry.shipIds,sourceId)})
          }}>{text('ui.stationFirePlan.011')}</button>
          {range?.key===rangeKey&&<span>{rangeReport?text(rangeReport.auto?'ui.stationFirePlan.008':'ui.stationFirePlan.012',{p1:rangeReport.metres}):text('ui.stationFirePlan.013')}</span>}
          {rangeReport?.auto&&<span className="app-dim">{text('ui.stationFirePlan.010')}</span>}
          {!!rangeReport?.uncovered.length&&<span className="is-missing">{text('ui.stationFirePlan.009',{p1:rangeReport.uncovered.map(shipName).join(' / ')})}</span>}
        </div>}
      </div>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!ready || !!view.guard || guardLocked} onClick={() => start('guard')}>
          <Shield size={14} aria-hidden="true" />{text('ui.playerStationGame.security.guard')}</button>
        {guardLocked && <span>{text('ui.stationSiege.054')}</span>}
        {onSection && (view.guard || closed) && <button type="button" className="app-btn is-small" onClick={() => onSection('defense')}>
          {view.guard?.paused && <>{text('ui.stationSiege.109')} · </>}{text('ui.stationSiege.097')}</button>}
        <label className="app-player-station-field">{text('ui.playerStationGame.security.source')}
          <button type="button" data-station-source="" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('source')} disabled={!view.sources.length}>
            {source ? sourceName(source.id) : text('ui.playerStationGame.status.cleared')}</button></label>
        <button type="button" className="app-btn" disabled={closed || !canStart || !source || source.reserved} onClick={() => start('patrol')}>
          <Play size={14} aria-hidden="true" />{text('ui.playerStationGame.security.patrol')}</button>
        <button type="button" className="app-btn" disabled={!canStart || !source || source.reserved} onClick={() => start('clear')}>
          <Flag size={14} aria-hidden="true" />{text('ui.playerStationGame.security.clear')}</button>
        {source?.id === 'ano-pirate-post' && <>
          {source.surveyed && !runtime.g.frontier.cutId && <button type="button" className="app-btn" data-station-interdict
            disabled={closed || !canStart || source.reserved} onClick={() => start('patrol', true)}>{text('ui.stationPirates.114')}</button>}
          <span className="app-dim">{text(runtime.g.frontier.cutId ? 'ui.stationPirates.117'
            : source.surveyed ? 'ui.stationPirates.116' : 'ui.stationPirates.115')}</span>
        </>}
      </div>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!view.jointReady || !canStart || !!view[other]
          || drafts[other].some(id => selected.includes(id)) || !stationSecurityPreview(runtime.g.security,host,drafts[other]).ok} onClick={joint}>
          {text(source ? 'ui.playerStationGame.security.joint' : 'ui.playerStationGame.security.drill')}</button>
        <span className="app-dim">{text(!view.jointReady ? 'ui.playerStationGame.status.joint-locked'
          : source ? 'ui.playerStationGame.security.jointHelp' : 'ui.playerStationGame.security.drillHelp')}</span>
      </div>
      {onSection && <div className="app-player-station-actions">
        <button type="button" className="app-btn" onClick={() => onSection('routes')}>
          <Truck size={14} aria-hidden="true" />{text('ui.playerStationGame.security.escort')}<ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>}
      </div>
    </div>
    </>}
    {show('routes') && <div className="app-player-station-project">
      <div className="app-player-station-actions">
        <strong>{text(`ui.playerStationGame.security.${slot}`)} · {selected.length ? teamNames(selected) : text('ui.playerStationGame.none')}</strong>
        {toFleet}
        <label className="app-player-station-field">{text('ui.playerStationGame.security.route')}
          <select value={route} onChange={e => setRoute(e.target.value as SecurityRoute)}>
            <option value="harbor">{text('ui.playerStationGame.security.harbor')}</option>
            <option value="local">{text('ui.playerStationGame.security.local')}</option>
          </select></label>
        <button type="button" className="app-btn" disabled={closed || !canStart} onClick={() => start('escort')}>
          <Truck size={14} aria-hidden="true" />{text('ui.playerStationGame.security.escort')}</button>
        {route === 'harbor' && !view.sources[0].cleared && <span>{text('ui.stationPirates.094')}</span>}
      </div>
      {/* ⟪文案调整 2026-12-24⟫ 自家护航取消固定扣料。 */}
      <span className="app-dim">{text('ui.stationPirates.093')}</span>
      {!!changes.length && <span>{text(CREW_CAREER_TEXT_IDS['ui.playerStationGame.security.trainingDuty'])}</span>}
    </div>}
    {show('intel') && (!!view.reports.length || !frontier.reports.length) &&
      <SecurityReports reports={view.reports} now={view.clockMs} onSection={onSection} text={text} teamNames={teamNames} materialList={materialList} sourceName={sourceName} shipName={shipName}
        routeName={id => runtime.ctx.galaxies.get(id)?.name ?? id} />}
    {routeModal === 'clear' && <StationChoiceModal text={text} title={text('ui.playerStationGame.security.routeMission')} options={clearRouteChoices}
      onClose={() => setRouteModal(null)} onSelect={id => { setSelectedRouteId(id); setRouteModal(null) }} />}
    {routeModal === 'patrol' && <StationChoiceModal text={text} title={text('ui.playerStationGame.security.routePatrol')} options={patrolRouteChoices}
      onClose={() => setRouteModal(null)} onSelect={id => { setPatrolRouteId(id); setRouteModal(null) }} />}
    {choiceModal === 'template' && <StationChoiceModal text={text} title={text('ui.playerStationGame.security.template')} options={templateChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setTemplate(Number(id)); setChoiceModal(null) }} />}
    {choiceModal === 'source' && <StationChoiceModal text={text} title={text('ui.playerStationGame.security.source')} options={sourceChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setSource(id); setChoiceModal(null) }} />}
  </section>
}

const GOAL_TABS = {
  settlement: 'population', industry: 'production', research: 'research', expansion: 'construction',
  crew: 'crew', logistics: 'security', security: 'security', defense: 'security',
} as const satisfies Record<StationStageGoal, StationTab>

export function PlayerStationGameGoals({ runtime, text, onCommand, onNavigate }: SecurityProps & { onNavigate: (tab: StationTab) => void }) {
  const view = stationCampaignView(runtime.g.campaign, runtime.campaignHost)
  const achieved = (goal: typeof view.goals[number]) => goal.achieved || goal.current
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.goals.title')}>
    <header className="app-player-station-head"><h3 className="app-player-station-title"><Flag size={17} aria-hidden="true" />{text('ui.playerStationGame.goals.title')}</h3>
      <span>{view.goals.filter(achieved).length} / {view.goals.length}</span></header>
    <ul className="app-player-station-goals">{view.goals.map(goal => {
      // ⟪文案调整 2026-12-23⟫
      const tab = GOAL_TABS[goal.id], label = text(`ui.playerStationGame.goals.${goal.id}`)
      const done = achieved(goal)
      return <li key={goal.id} className="app-player-station-project-head">
        <span className="app-player-station-notice">{done ? <Check size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
          <span>{label}</span><span className="app-dim">{text(done ? 'ui.playerStationGame.status.completed' : 'ui.playerStation.pending')}</span></span>
        {!done && <button type="button" className="app-btn is-small" onClick={() => onNavigate(tab)}
          aria-label={`${label} · ${text(`ui.playerStationGame.tab.${tab}`)}`}>
          {text(`ui.playerStationGame.tab.${tab}`)}<ArrowRight size={14} aria-hidden="true" /></button>}
      </li>
    })}</ul>
    <div><button type="button" className="app-btn is-primary" disabled={!view.canDeclare} onClick={() => onCommand('declare', {})}>
      <Flag size={15} aria-hidden="true" />{text(view.independent ? 'ui.playerStationGame.goals.independent' : 'ui.playerStationGame.goals.declare')}</button></div>
    {view.independent && <div className="app-player-station-actions" data-station-finale>
      <span>{text('ui.playerStationGame.supply.freeplay')}</span>
      <button type="button" className="app-btn" onClick={() => window.dispatchEvent(new CustomEvent('whale-page-change', { detail: { page: 'comms' } }))}>
        {text('ui.playerStationGame.supply.review')}</button>
    </div>}
  </section>
}

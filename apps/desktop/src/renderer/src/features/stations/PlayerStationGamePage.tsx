import { useId, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { Factory, FlaskConical, Hammer, Power, Shield, Truck, Undo2, Users, UsersRound } from 'lucide-react'
import { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { GameEngine } from '../../game/engine'
import type { ToastFn } from '../../pages/common'
import { stationText as text, stationCommandFeedback } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import { moveTab, StationPane, StationSectionTabs, useStationSections } from './StationSections'
import { spoilsView } from '../../../../../../../packages/core/src/playerStation/siegeSpoils'
import { STATION_NUMBER as NUMBER, bodyStatusId, stationGridLabel } from './PlayerStationDetails'
import { PlayerStationPanel } from './PlayerStationPanel'
import { StationProgress } from './StationProgress'
import { StationTransport } from './StationTransport'
import { PlayerStationPopulationPanel } from './PlayerStationPopulationPanel'
import { PlayerStationTrainingPanel } from './PlayerStationTrainingPanel'
import { PlayerStationRefiningPanel } from './PlayerStationRefiningPanel'
import { PlayerStationMiningPanel } from './PlayerStationMiningPanel'
import { PlayerStationResearchPanel } from './PlayerStationResearchPanel'
import { StationField } from './StationField'
import { ResearchPlans, ResearchSupplies, ResearchSupport } from './StationScience'
import { PlayerStationGameAcademy, PlayerStationGameDevelopment, PlayerStationGameManufacturing, PlayerStationGameWarning, playerStationArrivals } from './PlayerStationGameOperations'
import { PlayerStationGameCrew } from './PlayerStationGameCrew'
import { StationPlanner } from './StationPlanner'
import type { PurchaseFocus } from './stationMaterials'
import { StationDeck, StationQueue } from './StationDeck'
import { StationSiege } from './StationSiege'
import { siegeHeading } from './StationSiegeSummary'
import { warView } from '../../../../../../../packages/core/src/playerStation/siegeWar'
import { StationRescue } from './StationRescue'
import { StationDamage } from './StationDamage'
import { StationSpoils } from './StationSpoils'
import { StationTrade } from './StationTrade'
import { StationDock } from './StationDock'
import { StationWatch } from './StationWatch'
import { disruptionIssue, portIssue, returnTargets, StationReturnHint, type ReturnJump } from './StationReturn'
import { outsideBlocked } from '../../../../../../../packages/core/src/playerStation/siegePort'
import { StationFinale } from './StationFinale'
import type { StationGoalLocation } from './stationFinaleFacts'
import { academyJobs } from '../../../../../../../packages/core/src/playerStation/academy'
import { researchParallelLines } from '../../../../../../../packages/core/src/playerStation/research'
import { PlayerStationGameSecurity } from './PlayerStationGameSecurity'
import { stationMilestones, stationRequirement } from './stationMilestones'
import { StationLessons, stationLessonGoal } from './StationLessons'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

const TABS = [
  { id: 'construction', Icon: Hammer }, { id: 'population', Icon: Users },
  { id: 'production', Icon: Factory }, { id: 'research', Icon: FlaskConical },
  { id: 'crew', Icon: UsersRound }, { id: 'security', Icon: Shield },
] as const
export type StationTab = typeof TABS[number]['id']
const CATALOG_GROUPS = ['basic', 'engineering', 'industry', 'defense']

export interface PlayerStationGamePageProps {
  engine: GameEngine
  onToast?: ToastFn
  marketAway?: boolean
  logisticsRequest?: number
  onMarket?: (focus: PurchaseFocus) => void
}

/** 正式页只取运行视图，所有写命令交回引擎。 */
export function PlayerStationGamePage({ engine, onToast, marketAway, onMarket, logisticsRequest }: PlayerStationGamePageProps) {
  const runtime = new PlayerStationGameRuntime(engine.state, engine.ctx)
  const game = runtime.g
  const milestones = stationMilestones(game)
  const [deliveryShip, setDeliveryShip] = useState('')
  const [sourceShipId, setSourceShipId] = useState('')
  const [choiceModal, setChoiceModal] = useState<'delivery' | 'source' | 'development' | null>(null)
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null)
  const { tab, section, choices, target, panel, open, back } = useStationSections(milestones, (next, key) => {
    const message = text(stationRequirement(next, key, game.station.built))
    setFeedback({ text: message, error: false })
    onToast?.(message)
  }, logisticsRequest)
  const [, refresh] = useReducer(value => value + 1, 0)
  const id = useId()
  const [selection, setSelection] = useState(0)
  const [catalog, setCatalog] = useState(0)
  const [compactRoster, setCompactRoster] = useState(false)
  const [visitedCrew, setVisitedCrew] = useState(false)
  const returnTo = useRef<{ top: number; button: HTMLButtonElement } | null>(null)
  useLayoutEffect(() => {
    const body = panel.current
    if (!body || (section !== 'roster' && section !== 'fleet' && section !== 'bulk')) return
    const resize = () => setCompactRoster(body.clientHeight <= 350)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(body)
    return () => observer.disconnect()
  }, [panel, section])
  useLayoutEffect(() => {
    if (marketAway || !returnTo.current || !panel.current) return
    const { top, button } = returnTo.current
    returnTo.current = null
    // 缺口已补齐时购买按钮会消失，此时将焦点交还给地块所在面板。
    const target = button.isConnected ? button : panel.current
    target.focus({ preventScroll: true })
    panel.current.scrollTop = top
  }, [marketAway])
  const command = (domain: string, action: unknown) => {
    const result = engine.playerStationGameCommand(domain, action)
    const port = !result.ok && game.siege.closed && outsideBlocked(game, domain, action as Record<string, unknown>)
      ? portIssue(runtime, text) : undefined
    const message = port?.message ?? stationCommandFeedback(domain, action, result)
    setFeedback({ text: message, error: !result.ok })
    onToast?.(message, !result.ok)
    refresh()
    return result
  }
  const title = <h2 className="app-player-station-title"><Hammer size={18} aria-hidden="true" />{text('ui.playerStationGame.pageTitle')}</h2>

  if (!game.discovered) return <section className="page-stack page-fill wh-station" aria-label={text('ui.playerStationGame.pageTitle')}>
    {title}<p className="app-dim">{text('ui.playerStationGame.discoveryRequired')}</p>
  </section>
  if (!game.active) return <section className="page-stack page-fill wh-station" aria-label={text('ui.playerStationGame.pageTitle')}>
    {title}
    <div className="wh-station-body">
      <section className="wh-station-welcome">
        <h3>{text('ui.playerStationGame.activationReady')}</h3>
        <p>{text('ui.stationLesson.056')}</p>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn is-primary" onClick={() => command('activate', {})}>
            <Power size={16} aria-hidden="true" />{text('ui.playerStationGame.activate')}
          </button>
          <StationLessons milestones={milestones} built={false} goal={{ id: 'start', note: undefined }} />
        </div>
        {feedback && <p role="status" className={feedback.error ? 'is-missing' : 'app-dim'}>{feedback.text}</p>}
      </section>
    </div>
  </section>

  const view = runtime.view(), population = runtime.populationView(), training = runtime.trainingView()
  const refining = runtime.refiningView(), mining = runtime.miningView(), research = runtime.researchView()
  const ships = runtime.shipsView()
  const deliveryShips = ships.filter(ship => ship.auxiliary)
  const selectedShip = deliveryShip ? deliveryShips.find(ship => ship.id === deliveryShip) : deliveryShips.find(ship => ship.available && ship.location === 'home') ?? deliveryShips[0]
  const sourceShipIds = game.sourceShips ?? []
  const populationShips = ships.filter(ship => ship.auxiliary).map(ship => {
    const populationShip = runtime.populationHost.ship(ship.id)
    return populationShip ? { ...ship, available: populationShip.available, location: populationShip.location } : ship
  })
  const sourceShips = populationShips.filter(ship => sourceShipIds.includes(ship.id))
  const selectedSourceShip = sourceShips.find(ship => ship.id === sourceShipId) ?? sourceShips.find(ship => ship.available) ?? sourceShips[0]
  const deliveryChoices: StationChoiceOption[] = deliveryShips.map(ship => ({
    id: ship.id,
    title: ship.name,
    detail: `${NUMBER.format(ship.freeM3)} m³ · ${text(`ui.playerStation.shipLocation.${ship.location}`)} · ${text(ship.available ? 'ui.playerStation.shipIdle' : 'ui.playerStation.shipOccupied')}`,
    searchText: ship.name,
    disabled: sourceShipIds.includes(ship.id) ? !runtime.populationHost.ship(ship.id)?.available : !ship.available || ship.location !== 'home',
    selected: selectedShip?.id === ship.id,
  }))
  const sourceChoices: StationChoiceOption[] = sourceShips.map(ship => ({
    id: ship.id,
    title: ship.name,
    detail: text(ship.available ? 'ui.playerStation.shipIdle' : 'ui.playerStation.shipOccupied'),
    searchText: ship.name,
    disabled: !ship.available,
    selected: selectedSourceShip?.id === ship.id,
  }))
  const residents = runtime.trainingHost.residents()
  // 页头 HUD 与页签标记全部复用正式运行视图与既有文案，不新增计算规则或玩家字符串。
  const power = view.power
  const powerWarning = power.constructionRequested > power.constructionDemand ? 'ui.playerStationGame.constructionPowerShortage'
    : power.runningDemand > power.supply ? 'ui.playerStationGame.powerShortage' : undefined
  const development = runtime.developmentView()
  const engineers = development.availableEngineers.length
  const sites = Array.from(new Set([...development.projects, ...development.options]
    .flatMap(entry => entry.cellIndex === undefined ? [] : [entry.cellIndex])))
  const site = sites.includes(selection) ? selection : sites[0]
  const developmentChoices: StationChoiceOption[] = sites.map(index => {
    const cell = view.cells.find(entry => entry.cellIndex === index)
    const project = development.projects.find(entry => entry.cellIndex === index)
    return { id: String(index), title: text('ui.playerStation.cell', { p1: index + 1 }),
      detail: [cell && text(view.facilityOptions[cell.kind].nameId), project && text(project.paused ? 'ui.playerStation.paused' : 'ui.playerStation.building'),
        cell?.damaged && text('ui.stationDamage.003')].filter(Boolean).join(' · '), selected: site === index }
  })
  const warning = runtime.warningView()
  const defenceStatus = game.siege.closed ? text('ui.stationSiege.079')
    : game.siege.war.phase !== 'idle' ? siegeHeading(warView(runtime), text) : undefined
  const warningStatus = !warning.online ? 'ui.playerStationGame.warning.offline'
    : playerStationArrivals(runtime).length ? 'ui.playerStationGame.warning.detected' : 'ui.playerStationGame.warning.empty'
  const summary = runtime.supplyView(view, population)
  const lesson = stationLessonGoal({ runtime, milestones, view, population, training, summary, text })
  const bodyStatus = bodyStatusId(view, summary.waiting)
  const fleetDelivery = engine.state.transit.delivery?.construction
  const pendingReplies = game.crew.teams.filter(team => team.pending).length
  const recovery = !!game.siege.rescue.batch || game.siege.damage.light.length > 0 || view.cells.some(cell => cell.damaged)
  const port = game.siege.closed ? portIssue(runtime, text) : undefined
  const disruption = disruptionIssue(runtime, text, section)
  const jump: ReturnJump = key => {
    const [next] = returnTargets[key]
    const association = key === 'routes' && game.trade?.status !== 'waiting'
    open(next, key, association ? { tab: 'security', section: 'routes' } : undefined, true, true)
  }
  const crewStart = pendingReplies ? 'seats' : game.crew.teams.length ? 'training' : 'create'
  const selectTab = (next: StationTab) => {
    if (next === 'crew') setVisitedCrew(true)
    open(next, next === 'crew' && !visitedCrew ? crewStart : undefined)
  }
  const openGoalTab = (next: StationTab, goal?: StationGoalLocation, anchor?: string) => {
    const cell = goal?.cellIndex
    if (cell !== undefined) setSelection(cell)
    if (next === 'crew') setVisitedCrew(true)
    const kind = view.cells.find(entry => entry.cellIndex === cell)?.kind
    const line = kind === 'manufacturing' || kind === 'refinery' ? kind
      : kind === 'berth' || kind === 'shipyard' ? 'dock' : mining.runs.some(run => run.paused) ? 'mining' : 'refinery'
    const defaults = {
      construction: 'deck', population: 'reception', production: line, research: 'lab',
      crew: crewStart, security: goal?.sourceId ? 'fleet' : 'defense',
    }
    open(next, anchor ?? goal?.section ?? goal?.line ?? defaults[next], goal, true)
  }
  const badges: Partial<Record<StationTab, { value: string; alert: boolean; label: string }>> = {
    construction: view.projects.length ? { value: String(view.projects.length), alert: view.projects.some(project => project.blocked),
      label: text('ui.playerStation.projects', { p1: view.projects.length }) } : undefined,
    crew: pendingReplies ? { value: String(pendingReplies), alert: true, label: String(pendingReplies) } : undefined,
    security: defenceStatus || milestones.alert || (milestones.facilities.has('warning') && !warning.online)
      ? { value: '!', alert: true, label: defenceStatus ?? text(warningStatus) } : undefined,
  }
  const cells = (kind: string) => view.cells.filter(cell => cell.kind === kind).map(cell => cell.cellIndex)
  const transport = (domain: 'delivery' | 'recover') => {
    if (selectedShip?.available && selectedShip.location === 'home') command(domain, { shipId: selectedShip.id, ...(domain === 'delivery' ? { target: 'source' } : {}) })
    else {
      const message = text('ui.playerStationGame.noShip')
      setFeedback({ text: message, error: true })
      onToast?.(message, true)
    }
  }
  const construction = <PlayerStationPanel view={view} text={text} deck={<></>} incoming={summary.incoming} waiting={summary.waiting}
    onCommand={action => command('station', action)} onDeliver={() => open('construction', 'logistics', undefined, true)}
    onRecover={() => transport('recover')} />
  const additionalOccupations = [
    ...(game.field?.posts.map(p=>({personIndex:p.personIndex,label:text('ui.fieldService.002')}))??[]),
    ...game.development.projects.flatMap(project => project.engineerIndices.map(personIndex => ({ personIndex, label: text('ui.playerStationGame.occupation.development') }))),
    ...academyJobs(game.academy).map(job=>({personIndex:job.personIndex,label:text('ui.playerStationGame.occupation.academy')})),
    ...researchParallelLines(game.research).map(line => ({personIndex:line.personIndex,label:text('ui.playerStation.research')})),
    ...(game.dock?.runs.flatMap(run=>run.people.map(personIndex=>({personIndex,label:text(run.kind==='ship'?'ui.playerStation.shipyard':'ui.playerStation.berth')})))??[]),
    ...game.manufacturing.runs.flatMap(run => run.personIndex === undefined ? [] : [{ personIndex: run.personIndex, label: text('ui.playerStationGame.occupation.manufacturing') }]),
    ...game.crew.teams.map(crewForDisplay(text, game.crew)).flatMap(team => {
      const label = text('ui.playerStationGame.occupation.crew', { p1: team.name })
      return team.members.map(personIndex => ({ personIndex, label }))
    }),
  ]

  return <section className="page-stack page-fill wh-station" style={{ display: marketAway ? 'none' : undefined, minHeight: 0, overflow: 'hidden' }} aria-label={text('ui.playerStationGame.pageTitle')}>
    <header className="app-player-station-head">{title}
      <StationLessons milestones={milestones} built={view.built} goal={lesson}
        go={(next, key) => open(next, key, undefined, true)} />
      {milestones.allows('construction', 'watch') && <StationFinale runtime={runtime} text={text} onCommand={command} onNavigate={openGoalTab} />}
      {view.built && <span className="app-dim">{text('ui.playerStationGame.residentSummary', { p1: population.residents, p2: population.capacity })}</span>}
      {view.built ? <dl className="app-player-station-stats app-player-station-hud">
        <div><dt>{text('ui.playerStation.supply')}</dt><dd>{NUMBER.format(power.supply)}</dd></div>
        <div className={powerWarning ? 'is-missing' : undefined}>
          <dt>{text('ui.playerStation.demand')}</dt><dd>{NUMBER.format(power.demand)}{powerWarning && <> · {text(powerWarning)}</>}</dd></div>
        {milestones.allows('population', 'training') && <div><dt>{text('ui.playerStation.engineersAvailable')}</dt><dd>{engineers}</dd></div>}
        {milestones.allows('security') && <div className={defenceStatus || !warning.online ? 'is-missing' : undefined}>
          <dt>{text(defenceStatus ? 'ui.stationSiege.001' : 'ui.playerStationGame.warning.title')}</dt><dd>{defenceStatus ?? text(warningStatus)}</dd></div>}
      </dl> : <span className="app-dim app-player-station-hud">{text(bodyStatus)}</span>}
    </header>
    <div className="wh-station-nav">
    <div className="app-subtabs wh-station-tabs" role="tablist" aria-label={text('ui.playerStationGame.pageTitle')}>
      {TABS.filter(item => milestones.allows(item.id)).map(({ id: key, Icon }) => <button key={key} type="button" role="tab" data-station-tab={key} id={`${id}-${key}-tab`}
        aria-controls={`${id}-${key}-panel`} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
        data-badge={badges[key]?.value} data-badge-alert={badges[key]?.alert || undefined}
        aria-label={badges[key] ? `${text(`ui.playerStationGame.tab.${key}`)} · ${badges[key]!.label}` : undefined}
        className={`app-subtab${tab === key ? ' is-active' : ''}`} onClick={() => selectTab(key)}
        onKeyDown={moveTab}><Icon size={15} aria-hidden="true" />{text(`ui.playerStationGame.tab.${key}`)}</button>)}
    </div>
    <StationSectionTabs id={id} tab={tab} active={section} built={view.built} milestones={milestones} select={key => open(tab, key)}
      badges={{ seats: pendingReplies, defense: defenceStatus ? '!' : undefined, recovery: recovery ? '!' : undefined,
        spoils: tab === 'security' ? spoilsView(runtime).pending : undefined,
        logistics: game.delivery || game.bodyFlights?.length || fleetDelivery ? '•' : undefined }} />
    </div>
    {feedback && <div role="status" aria-live="polite" className={feedback.error ? 'is-missing' : 'app-dim'}>{feedback.text}</div>}
    <div ref={panel} role="tabpanel" id={id + '-' + tab + '-panel'} aria-labelledby={id + '-' + tab + '-tab'} tabIndex={0}
      className="wh-station-body" data-station-panel={section}>
      <div role="tabpanel" id={id + '-' + tab + '-' + section + '-panel'} aria-labelledby={id + '-' + tab + '-' + section}>
      {lesson.note && (section === 'deck' || section === 'reception') &&
        <p className="app-player-station-notice wh-station-next">{lesson.note}</p>}
      {back && <button type="button" className="app-btn is-small wh-station-back" onClick={back}>
        <Undo2 size={14} aria-hidden />{text('ui.stationReturn.009')}</button>}
      {port && (section === 'mining' || section === 'logistics' || section === 'fleet' || section === 'deck') &&
        <StationReturnHint issue={port} text={text} here={section === 'mining' ? undefined : section} jump={jump} />}
      {port?.extra && section === 'defense' &&
        <StationReturnHint issue={port} text={text} here="defense" jump={jump} />}
      {disruption && <StationReturnHint issue={disruption} text={text} here={section === 'intel' ? 'intel' : undefined} jump={jump} />}
      {section === 'watch' && view.built && <StationWatch runtime={runtime} view={view}
        onReturnJump={jump} jump={(goal, anchor) => openGoalTab(goal.tab, goal, anchor)} />}
      {(section === 'logistics' || (section === 'deck' && !population.residents)) &&
        <StationProgress summary={summary} flights={game.bodyFlights} fleetRepeat={fleetDelivery?.repeat}
          shipName={id => ships.find(ship => ship.id === id)?.name} itemName={runtime.host.itemName}
          onStop={shipId => command('delivery-stop', shipId ? { shipId } : {})} onReceive={() => openGoalTab('population')} />}
      <StationPane active={section === 'deck'}>
        {view.built ? <section className="app-player-station" aria-label={text('ui.stationSections.001')}>
          <StationDeck runtime={runtime} view={view} command={command} active={selection} onPick={setSelection}
          canNavigate={next => next === 'construction' ? milestones.allows(next, 'development') : milestones.allows(next)}
          onNavigate={(next, kind) => openGoalTab(next, { tab: next, cellIndex: selection },
            next === 'construction' ? 'development' : kind === 'selection' ? 'selection' : kind === 'training' ? 'seats'
              : kind === 'warning' ? 'intel' : undefined)} />
        </section> : construction}
      </StationPane>
      <StationPane active={section === 'logistics'}>
        <section className="app-player-station wh-logistics">
          <h3 className="app-player-station-title"><Truck size={17} aria-hidden="true" />{text('ui.playerStationGame.deliveryTitle')}</h3>
          <StationTransport runtime={runtime} ships={ships} view={view} summary={summary} command={command}
            onDeck={() => open('construction', 'deck', undefined, true)} />
          {(view.built || Object.values(view.recoveryMaterials).some(n => n > 0)) &&
          <div className="app-player-station-actions"><div className="app-player-station-field">
            {text(view.built ? 'ui.playerStationGame.deliveryShip' : 'ui.stationTransport.037')}
            <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('delivery')}>
              {selectedShip?.name ?? text('ui.playerStationGame.noShip')}{selectedShip ? ` · ${NUMBER.format(selectedShip.freeM3)} m³` : ''}
            </button></div>
            {view.built ? <button type="button" className="app-btn" disabled={!!port || !selectedShip?.available || selectedShip.location !== 'home' || !!game.delivery}
              onClick={() => transport('delivery')}><Truck size={14} aria-hidden="true" />{text('ui.playerStationGame.deliverSource')}</button>
              : <button type="button" className="app-btn" disabled={!selectedShip?.available || selectedShip.location !== 'home' || !!game.delivery}
                onClick={() => transport('recover')}>{text('ui.playerStation.recover')}</button>}
          </div>}
          {game.delivery && <div className="app-player-station-project">
            <span>{text('ui.playerStationGame.deliveryProgress', { p1: ships.find(ship => ship.id === game.delivery!.shipId)?.name ?? game.delivery.shipId,
              p2: text(['recovery', 'return'].includes(game.delivery.target) ? 'ui.playerStationGame.recoveryDestination' : game.delivery.target === 'body' ? 'ui.playerStationGame.bodyDestination' : 'ui.playerStationGame.sourceDestination') })}</span>
            <progress value={game.delivery.progressMs} max={game.delivery.durationMs} aria-label={text('ui.playerStationGame.deliveryTitle')} />
          </div>}
          {view.built && construction}
        </section>
      </StationPane>
      <StationPane active={section === 'plan'}>
        <StationQueue runtime={runtime} view={view} command={command}/>
        <StationPlanner runtime={runtime} view={view} active={selection} onMarket={onMarket && ((focus, button) => {
          returnTo.current = { top: panel.current?.scrollTop ?? 0, button }
          if (selectedShip) setDeliveryShip(selectedShip.id)
          onMarket(focus)
        })} />
      </StationPane>
      <StationPane active={section === 'development'}>
        <div id={id + '-development'} tabIndex={-1} data-development-site={site}>
          {site !== undefined && <div className="app-player-station-field wh-development-site">
            {stationGridLabel(text, view.cellCount)}
            <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('development')}>
              {text('ui.playerStation.cell', { p1: site + 1 })}
            </button>
          </div>}
          {site !== undefined && <style>{`.wh-station [data-development-site="${site}"] [data-development-cell]:not([data-development-cell="${site}"]) { display: none }`}</style>}
          <PlayerStationGameDevelopment runtime={runtime} text={text} onCommand={command} />
        </div>
      </StationPane>
      <StationPane active={section === 'reception' || section === 'staffing' || section === 'residents'}>
        {section === 'reception' && population.residents === 1 && <p className="app-player-station-notice">{text('ui.playerStationGame.supply.resident')}</p>}
        {section === 'residents' && !population.residents && !population.reserved &&
          <p className="app-dim">{text('ui.playerStationGame.residents.emptyFilter')}</p>}
        <div role="group" aria-label={text(section === 'reception' ? 'ui.stationSections.005' : 'ui.stationSections.006')}>
          <PlayerStationPopulationPanel view={population} training={training} construction={view.projects} refining={refining.runs} mining={mining.runs}
            research={research.assignment} additionalOccupations={additionalOccupations} ships={populationShips} text={text}
            port={port} jump={jump} onCommand={action => command('population', action)} />
        </div>
        {section === 'reception' && <>
        <div className="app-player-station-actions">
          <div className="app-player-station-field">{text('ui.playerStationGame.sourceShip')}
            <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('source')}>
              {selectedSourceShip?.name ?? text('ui.playerStationGame.noSourceShip')}
            </button>
          </div>
          <button type="button" className="app-btn" disabled={!selectedSourceShip?.available || !!game.delivery}
            onClick={() => selectedSourceShip && command('population-return', { shipId: selectedSourceShip.id })}>
            <Undo2 size={14} aria-hidden="true" />{text('ui.playerStationGame.returnSourceShip')}</button>
          {game.delivery?.target === 'return' && <progress value={game.delivery.progressMs} max={game.delivery.durationMs}
            aria-label={text('ui.playerStationGame.returnSourceShip')} />}
        </div>
        </>}
      </StationPane>
      <StationPane active={tab === 'population' && section === 'training'}>
        <PlayerStationTrainingPanel view={training} text={text} onCommand={action => command('training', action)} />
      </StationPane>
      <StationPane active={section === 'academy'}>
        <PlayerStationGameAcademy runtime={runtime} text={text} onCommand={command} />
      </StationPane>
      <StationPane active={section === 'refinery'} target={target}>
        <div id={id+'-refinery'} tabIndex={-1}><PlayerStationRefiningPanel runtime={runtime} onOrder={command} host={runtime.refiningHost} view={refining} facilities={cells('refinery')} recipes={runtime.refiningItems()}
          people={residents.map(index => ({ index, available: runtime.refiningHost.personAvailable(index) }))}
          text={text} itemName={itemId => runtime.host.itemName(itemId)} onCommand={action => command('refining', action)} /></div>
      </StationPane>
      <StationPane active={section === 'mining'}>
        <PlayerStationMiningPanel view={mining} ships={ships.filter(ship => ship.auxiliary).map(ship => ({ ...ship, available: ship.available && ship.location === 'home', capacityM3: ship.freeM3 }))}
          people={residents.map(index => ({ index, available: runtime.miningHost.personAvailable(index) }))} belts={runtime.belts()}
          text={text} itemName={itemId => runtime.host.itemName(itemId)} onCommand={action => command('mining', action)} />
      </StationPane>
      <StationPane active={section === 'manufacturing'} target={target}>
        <div id={id + '-manufacturing'} tabIndex={-1}><PlayerStationGameManufacturing runtime={runtime} text={text} onCommand={command} /></div>
      </StationPane>
      <StationPane active={section === 'dock'}>
        <div id={id + '-dock'} tabIndex={-1}><StationDock runtime={runtime} text={text} onCommand={command} /></div>
      </StationPane>
      <StationPane active={tab === 'research'} target={target}>
        {section === 'field' ? <StationField runtime={runtime} text={text} onCommand={action=>command('field',action)} onResearch={action=>command('research',action)} />
          : section === 'mastery' ? <ResearchPlans runtime={runtime} text={text} onCommand={action=>command('research',action)} />
          : section === 'assistance' ? <ResearchSupport runtime={runtime} text={text} onCommand={action=>command('research',action)} />
          : section === 'supplyLab' ? <ResearchSupplies runtime={runtime} text={text} onCommand={action=>command('science-supply',action)}
            onProduction={key => open('production', key, undefined, true, true)}
            onMarket={onMarket && ((focus, button) => {
              returnTo.current = { top: panel.current?.scrollTop ?? 0, button }
              onMarket(focus)
            })} />
          : <div data-research-group={CATALOG_GROUPS[catalog]} onClick={event => {
          if (section === 'catalog' && event.target instanceof Element && event.target.closest('.app-player-station-research > details button')) openGoalTab('research')
        }}>
          {section === 'catalog' && <div className="app-tasktabs wh-catalog-group" role="tablist" aria-label={text('ui.playerStationGame.science.catalog')}>
            {CATALOG_GROUPS.map((key, index) => <button key={key} type="button" role="tab" aria-selected={catalog === index}
              className={`app-tasktab${catalog === index ? ' is-active' : ''}`} onClick={() => setCatalog(index)}>
              {text('ui.playerStationGame.science.' + key)}
            </button>)}
          </div>}
          <PlayerStationResearchPanel runtime={runtime} catalogMode={section === 'catalog'} onNavigate={openGoalTab} view={research} facilities={cells('research')}
            people={runtime.researchHost.researchers().map(index => ({ index, available: runtime.researchHost.personAvailable(index)||runtime.personFree(index,'field') }))}
            text={text} onCommand={action => command('research', action)} />
        </div>}
      </StationPane>
      <StationPane active={tab === 'crew'}>
        <PlayerStationGameCrew runtime={runtime} text={text} onCommand={command} section={choices.crew} rosterSize={compactRoster ? 2 : 4}
          onSection={key => open('crew', key, undefined, true)} />
      </StationPane>
      <StationPane active={section === 'routes'}>
        <StationTrade runtime={runtime} text={text} onCommand={command} jump={jump}/>
      </StationPane>
      <StationPane active={section === 'recovery'}>
        <StationRescue runtime={runtime} text={text} onCommand={command}/>
        <StationDamage runtime={runtime} text={text} onCommand={command}/>
      </StationPane>
      <StationPane active={section === 'spoils'}>
        <StationSpoils runtime={runtime} text={text} onCommand={command}/>
      </StationPane>
      {section === 'intel' && <PlayerStationGameWarning runtime={runtime} text={text} />}
      <StationPane active={tab === 'security' && section !== 'recovery' && section !== 'spoils'} target={target}>
        <PlayerStationGameSecurity runtime={runtime} text={text} onCommand={command} section={choices.security} compactRoster={compactRoster}
          onSection={key => open('security', key, undefined, true)} />
      </StationPane>
      <StationPane active={section === 'defense'}>
        <StationSiege runtime={runtime} text={text} onCommand={command}/>
      </StationPane>
      </div>
      {choiceModal === 'delivery' && <StationChoiceModal text={text} title={text('ui.playerStationGame.deliveryShip')}
        options={deliveryChoices} onClose={() => setChoiceModal(null)} onSelect={id => { setDeliveryShip(id); setChoiceModal(null) }} />}
      {choiceModal === 'source' && <StationChoiceModal text={text} title={text('ui.playerStationGame.sourceShip')}
        options={sourceChoices} onClose={() => setChoiceModal(null)} onSelect={id => { setSourceShipId(id); setChoiceModal(null) }} />}
      {choiceModal === 'development' && <StationChoiceModal text={text} title={stationGridLabel(text, view.cellCount)} options={developmentChoices}
        onClose={() => setChoiceModal(null)} onSelect={id => { setSelection(Number(id)); setChoiceModal(null) }} />}
    </div>
  </section>
}

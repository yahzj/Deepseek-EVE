import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, BookOpen, Check, Circle, Flag, Pause, Play, RotateCcw, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { stationCampaignView } from '../../../../../../../packages/core/src/playerStation/campaign'
import { STATION_INDEPENDENCE_PROSPERITY } from '../../../../../../../packages/core/src/playerStation/prosperity'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { useSfxPrefs } from '../../game/audio/prefs'
import { StationFinaleScene, StationPortrait, useStationMotion } from './StationFinaleScene'
import { StationHandover, StationWatchReport } from './StationHandover'
import { prosperityLabel, StationProsperity } from './StationProsperity'
import { crewLine, entryText, finaleScript, proofLine, stationChecklist, stationSummary, stationTime, type StationGoalLocation } from './stationFinaleFacts'
import './stationFinale.css'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
  onNavigate: (tab: StationGoalLocation['tab'], target?: StationGoalLocation) => void
}

type Panel = 'goals' | 'log' | 'before' | 'film'

function Panes({ labels, children }: { labels: [string, string]; children: [ReactNode, ReactNode] }) {
  const [active, setActive] = useState(0)
  const id = useId()
  return <div className="sf-panes">
    <div className="sf-switch">
      {labels.map((label, i) => <button key={i} type="button" className="app-btn" aria-pressed={active === i}
        aria-controls={id + i} onClick={() => setActive(i)}>{label}</button>)}
    </div>
    {children.map((child, i) => <section className={'sf-pane' + (active === i ? ' is-current' : '')} key={i}
      id={id + i} aria-label={labels[i]} tabIndex={0}>{child}</section>)}
  </div>
}

function StationLedger({ runtime, text, visit }: Pick<Props, 'runtime' | 'text'> & { visit: (target: StationGoalLocation) => void }) {
  const { handover: snap, independent, chronicle = [] } = runtime.g.campaign
  const film = independent ? finaleScript(runtime, text) : []
  const count = snap?.entries ?? (independent ? 0 : chronicle.length)
  const rows = (start: number, end: number) => <ol className="sf-entries">
    {chronicle.slice(start, end).map(entry => <li key={entry.kind} data-entry={entry.kind}>
      <span className="app-dim">{stationTime(text, entry.clockMs)}</span><span>{entryText(runtime, text, entry)}</span>
    </li>)}
  </ol>
  const history = text('ui.playerStationGame.finale.history'), record = text('ui.playerStationGame.finale.recordTitle')
  const book = <>
    <h3>{record}</h3>
    {!chronicle.length && <p className="app-dim">{text('ui.playerStationGame.finale.noRecords')}</p>}
    {rows(0, count)}
    {count < chronicle.length && <><h3>{text('ui.playerStationGame.finale.after')}</h3>{rows(count, chronicle.length)}</>}
    {independent && <div className="app-player-station-actions">
      {(['production', 'population', 'crew'] as const).map(tab => <button className="app-btn" type="button" key={tab}
        onClick={() => visit({ tab })}>{text('ui.playerStationGame.tab.' + tab)}<ArrowRight size={14} aria-hidden /></button>)}
    </div>}
  </>
  if (!independent) return <section className="sf-pane sf-book" tabIndex={0} aria-label={record}>{book}</section>
  return <Panes labels={[history, record]}>
    <section className="sf-summary sf-history" data-station-finale>
      <h3>{history}</h3>
      {snap ? <>
        <StationPortrait snapshot={snap} />
        <strong>{stationSummary(text, snap)}</strong>
        <p>{stationTime(text, snap.clockMs)}{snap.transfer && <> · {text('ui.stationProsperity.001', { p1: snap.transfer.prosperity })}</>}</p>
        <p>{text('ui.playerStationGame.finale.findings', {
          p1: snap.research, p2: snap.cells.filter(c => c.status === 'idle' || c.status === 'working').length,
        })} · {text('ui.playerStationGame.finale.manifest', { p1: snap.escorts })}</p>
        {snap.transfer && <p className="sf-proof">
          {snap.transfer.peaceful && <strong>{text('ui.stationFarewell.029')} · </strong>}
          {proofLine(text, snap.transfer)}
        </p>}
        {snap.crew && <p>{crewLine(text, snap.crew)}</p>}
      </> : <p>{text('ui.playerStationGame.finale.legacy')}</p>}
      <details><summary>{text('ui.playerStationGame.finale.transcript')}</summary>
        {film.map((part, i) => <div key={i}><strong>{part.title}</strong><p>{part.line}</p><p className="app-dim">{part.note}</p></div>)}
      </details>
    </section>
    {book}
  </Panes>
}

function Checklist({ runtime, text, visit, review, view, failed, onRunningChange }: Pick<Props, 'runtime' | 'text'> & {
  visit: (target: StationGoalLocation) => void; review: boolean; view: ReturnType<typeof stationCampaignView>; failed: boolean
  onRunningChange: (running: boolean) => void
}) {
  const { canDeclare } = view
  const { items, problems } = stationChecklist(runtime, text, view)
  const attention = text('ui.playerStationGame.finale.attention') + ' · ' + problems.length
  const progress = text('ui.stationFarewell.003', { p1: items.filter(item => item.done).length, p2: items.length })
  return <Panes labels={[text('ui.stationFarewell.028'), review ? attention : progress]}>
    <>
      {review && <p className="sf-confirm">{text('ui.playerStationGame.finale.confirm')}</p>}
      {review && (failed || !canDeclare) && <p className="sf-warn" role="alert">{text(failed
        ? 'ui.playerStationGame.finale.failed' : 'ui.stationFarewell.040')}</p>}
      <StationProsperity runtime={runtime} text={text} visit={visit} canDeclare={canDeclare} />
      {!runtime.g.campaign.independent && <StationHandover runtime={runtime} text={text} visit={visit} review={review} onRunningChange={onRunningChange} />}
    </>
    <>
      {review ? <StationWatchReport runtime={runtime} text={text} /> : <>
        <h3>{progress}</h3>
        <p className="app-dim">{text('ui.stationFarewell.042')}</p>
        <ol className="sf-goals">
          {items.map(goal => {
            const label = text(goal.id === 'settlement' ? 'ui.stationFarewell.044' : 'ui.playerStationGame.goals.' + goal.id)
            const Icon = goal.done ? Check : Circle
            const dest = text('ui.playerStationGame.tab.' + goal.target.tab)
            const state = !goal.done ? 'ui.stationFarewell.043'
              : goal.current ? 'ui.playerStationGame.finale.complete' : 'ui.playerStationGame.finale.recorded'
            return <li key={goal.id} data-goal={goal.id} className={goal.done ? 'is-complete' : ''}>
              <h3><Icon size={17} aria-hidden />{label}</h3>
              <span>{text(state)}</span>
              <p>{goal.facts.join(' · ')}</p>
              <button type="button" className="app-btn is-small" onClick={() => visit(goal.target)} aria-label={label + ' · ' + dest}>
                {dest}<ArrowRight size={14} aria-hidden />
              </button>
            </li>
          })}
        </ol>
      </>}
      <h3>{attention}</h3>
      {!problems.length && <p className="app-dim">{text('ui.playerStationGame.finale.noIssue')}</p>}
      <div className="app-player-station-actions">{problems.map(({ label, target }, i) => <button key={i} type="button" className="app-btn"
        onClick={() => visit(target)}>{label}<ArrowRight size={14} aria-hidden /></button>)}</div>
    </>
  </Panes>
}

function Film({ runtime, text, finish, muted, toggleMute }: Pick<Props, 'runtime' | 'text'> & {
  finish: () => void; muted: boolean; toggleMute: () => void
}) {
  const [act, setAct] = useState(0), [paused, pause] = useState(false), [still, freeze] = useState(false)
  const reduced = useStationMotion(), { prefs } = useSfxPrefs()
  const globalMute = prefs.muted || prefs.master === 0
  const script = finaleScript(runtime, text), part = script[act]
  const snap = runtime.g.campaign.handover
  const caption = useRef<HTMLElement>(null)
  useLayoutEffect(() => { if (caption.current) caption.current.scrollTop = 0 }, [act])
  return <>
    <div className="sf-screen" onKeyDown={event => {
      if (event.key !== ' ') return
      event.preventDefault()
      if (!event.repeat) pause(value => !value)
    }}>
      <StationFinaleScene snapshot={snap} act={act} onAct={setAct} onEnd={finish}
        paused={paused} muted={muted || globalMute} reduced={reduced || still} text={text} />
      <section className="sf-caption" ref={caption} aria-live="polite" aria-atomic="true" tabIndex={0}>
        <div key={act}>
          <h3><span>{text('ui.playerStationGame.finale.act', { p1: act + 1, p2: script.length })}</span> {part.title}</h3>
          <p>{part.line}</p>
          <div className={snap?.transfer && (act === 2 || act === 4) ? 'sf-receipt' : 'app-dim'}>{part.note}</div>
          {act === 4 && snap && <div className="sf-closing">{snap.transfer
            ? stationSummary(text, snap) + ' · ' + text('ui.stationProsperity.001', { p1: snap.transfer.prosperity })
            : snap.crew && crewLine(text, snap.crew)}</div>}
        </div>
      </section>
    </div>
    <footer>
      <button className="app-btn" type="button" data-station-pause onClick={() => pause(!paused)}>
        {paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
        {text(paused ? 'ui.playerStationGame.finale.resume' : 'ui.playerStationGame.finale.pause')}</button>
      <button className="app-btn" type="button" onClick={toggleMute} disabled={globalMute}>
        {muted || globalMute ? <VolumeX size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}
        {text(globalMute ? 'ui.playerStationGame.finale.quiet' : muted ? 'ui.playerStationGame.finale.muted' : 'ui.playerStationGame.finale.mute')}</button>
      <button className="app-btn" type="button" aria-pressed={still || reduced} disabled={reduced} onClick={() => freeze(!still)}
        title={reduced ? text('ui.playerStationGame.finale.systemStill') : undefined}>{text('ui.playerStationGame.finale.still')}</button>
      <button className="app-btn" type="button" onClick={finish}><BookOpen size={15} aria-hidden />{text('ui.playerStationGame.finale.read')}</button>
    </footer>
  </>
}

export function StationFinale({ runtime, text, onCommand, onNavigate }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null), [failed, setFailed] = useState(false)
  const [muted, setMuted] = useState(false)
  const [drilling, setDrilling] = useState(false)
  const trigger = useRef<HTMLButtonElement | null>(null), dialog = useRef<HTMLDivElement>(null), title = useId()
  const view = stationCampaignView(runtime.g.campaign, runtime.campaignHost)
  const gap = STATION_INDEPENDENCE_PROSPERITY - view.prosperity
  const hint = view.independent ? undefined : gap > 0
    ? text('ui.stationFarewell.036', { p1: STATION_INDEPENDENCE_PROSPERITY, p2: gap })
    : text(view.canDeclare ? 'ui.stationFarewell.038' : 'ui.stationFarewell.037', { p1: STATION_INDEPENDENCE_PROSPERITY })
  const open = (button: HTMLButtonElement, next: Panel) => { trigger.current = button; setPanel(next) }
  const close = () => { setPanel(null); trigger.current?.focus() }
  const visit = (target: StationGoalLocation) => {
    setPanel(null)
    onNavigate(target.tab, target)
  }
  const declare = () => {
    if (drilling || !view.canDeclare || runtime.g.campaign.independent) return
    try {
      const result: unknown = onCommand('declare', {})
      if (runtime.g.campaign.independent && (!result || (result as { ok?: boolean }).ok !== false)) {
        setPanel('film')
        return
      }
    } catch { /* 保留引擎的存档保护提示。 */ }
    setFailed(true)
  }
  useEffect(() => {
    if (!panel) return
    const root = dialog.current!
    const initial = root.querySelector<HTMLElement>('[data-station-pause]') ?? root
    initial.focus({ preventScroll: true })
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
      if (event.key !== 'Tab') return
      const controls = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),summary,[tabindex="0"]'))
        .filter(element => element.getClientRects().length > 0)
      const position = controls.indexOf(document.activeElement as HTMLElement)
      if (position < 0 || (event.shiftKey ? position === 0 : position === controls.length - 1)) {
        event.preventDefault()
        controls[event.shiftKey ? controls.length - 1 : 0]?.focus()
      }
    }
    document.addEventListener('keydown', keys, true)
    return () => document.removeEventListener('keydown', keys, true)
  }, [panel])
  const film = panel === 'film'
  const portal = panel && <div className="app-modal-mask sf-mask">
    <div ref={dialog} role="dialog" aria-labelledby={title} aria-modal="true" tabIndex={-1} className={'sf-dialog' + (film ? ' is-film' : '')}>
      <header><h2 id={title}>{text(film ? 'ui.stationMail.007' : panel === 'before' ? 'ui.playerStationGame.finale.before'
        : panel === 'log' ? 'ui.playerStationGame.finale.log' : 'ui.stationFarewell.035')}</h2>
        {film && <button className="app-btn" type="button" onClick={() => setPanel('log')}><SkipForward size={15} aria-hidden />{text('ui.playerStationGame.finale.skip')}</button>}
        <button className="app-btn" type="button" onClick={close}><X size={16} aria-hidden />{text('ui.playerStationGame.finale.exit')}</button>
      </header>
      {film ? <Film runtime={runtime} text={text} finish={() => setPanel('log')} muted={muted} toggleMute={() => setMuted(!muted)} /> : <>
        {panel === 'log' ? <StationLedger runtime={runtime} text={text} visit={visit} />
          : <Checklist key={panel} runtime={runtime} text={text} visit={visit} review={panel === 'before'}
            failed={failed} view={view} onRunningChange={setDrilling} />}
        <footer>
          {panel !== 'goals' && <button className="app-btn" type="button" onClick={() => setPanel('goals')}>
            <Flag size={14} aria-hidden />{text('ui.playerStationGame.finale.goals')}</button>}
          {panel === 'goals' && <button className="app-btn" type="button" onClick={() => setPanel('log')}>
            <BookOpen size={14} aria-hidden />{text('ui.playerStationGame.finale.log')}</button>}
          {panel === 'log' && <button className="app-btn" type="button" onClick={() => {
            setPanel(null)
            window.dispatchEvent(new CustomEvent('whale-page-change', { detail: { page: 'comms' } }))
          }}>{text('ui.playerStationGame.finale.original')}</button>}
          {panel === 'before' && <button className="app-btn" type="button" onClick={close}>{text('ui.playerStationGame.finale.later')}</button>}
          {view.canDeclare && !drilling && <button type="button" className="app-btn is-primary" data-station-declare={panel === 'before' ? 'confirm' : 'review'}
            onClick={panel === 'before' ? declare : () => { setFailed(false); setPanel('before') }}>
            {text(panel === 'before' ? 'ui.playerStationGame.goals.declare' : 'ui.playerStationGame.finale.before')}</button>}
          {view.independent && <>
            <button type="button" className="app-btn" onClick={() => setPanel('film')}><RotateCcw size={14} aria-hidden />
              {text(runtime.g.campaign.handover ? 'ui.playerStationGame.finale.replay' : 'ui.playerStationGame.finale.legacyReplay')}</button>
            <button type="button" className="app-btn is-primary" onClick={() => visit({ tab: 'construction' })}>{text('ui.playerStationGame.finale.free')}</button>
          </>}
        </footer>
      </>}
    </div>
  </div>
  return <>
    <button type="button" className={'app-btn sf-trigger' + (view.canDeclare ? ' is-primary' : '')} aria-haspopup="dialog"
      data-station-chronicle title={hint} aria-expanded={!!panel} onClick={event => open(event.currentTarget, view.independent ? 'log' : 'goals')}>
      <BookOpen size={15} aria-hidden />{text(view.independent ? 'ui.playerStationGame.finale.open' : 'ui.stationFarewell.035')}
    </button>
    <button type="button" className="app-btn sf-trigger" aria-haspopup="dialog" aria-expanded={panel === 'goals'}
      title={text('ui.stationProsperity.004')} data-station-prosperity-open onClick={event => open(event.currentTarget, 'goals')}>
      {prosperityLabel(text, view.prosperity, runtime.g)}
    </button>
    {portal && createPortal(portal, document.querySelector('.app-root') ?? document.body)}
  </>
}

import { useCallback, useId, useRef, useState } from 'react'
import { Ban, Hammer, Pause, Play, Plus, RotateCcw, Truck } from 'lucide-react'
import type { playerStationCommand, playerStationView } from '../../../../../../../packages/core/src/playerStation/index'
import { stationOrder } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { bodyStatusId, FACILITY_ICONS, FacilityDetails, MaterialBill, ProjectDetails, projectStatus, stationGridLabel, STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { PlayerStationWheel } from './PlayerStationWheel'
import type { StationInputMode } from './PlayerStationWheel'
import './playerStation.css'

export type PlayerStationView = ReturnType<typeof playerStationView>
export type PlayerStationAction = Parameters<typeof playerStationCommand>[2]
export type PlayerStationText = (id: string, params?: Record<string, string | number>) => string

export interface PlayerStationPanelProps {
  deck?: React.ReactNode
  incoming?: Record<string, number>
  waiting?: boolean
  view: PlayerStationView
  onCommand(action: PlayerStationAction): void
  onDeliver(): void
  onRecover(): void
  text: PlayerStationText
}

export function PlayerStationPanel({ deck, view, incoming, waiting, onCommand, onDeliver, onRecover, text }: PlayerStationPanelProps) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  // 回收材料在主体建成后默认折叠，玩家可展开；null=跟随建成状态。
  const [recoveryOpen, setRecoveryOpen] = useState<boolean | null>(null)
  const [wheel, setWheel] = useState<{ cellIndex: number; anchor: HTMLButtonElement; inputMode: StationInputMode } | null>(null)
  const inputMode = useRef<StationInputMode>('keyboard')
  const wheelAnchor = useRef<HTMLButtonElement | null>(null)
  const id = useId()
  const project = view.project
  const selectedCell = view.cells.find((cell) => cell.cellIndex === selectedIndex)
  const selectedProject = view.projects.find((entry) => entry.cellIndex === selectedIndex)
  const recoveries = Object.entries(view.recoveryMaterials).filter(([, amount]) => amount > 0)
  const itemNames = new Map([...view.bill, ...Object.values(view.facilityBills).flat()].map((row) => [row.itemId, row.itemName]))
  const closeWheel = useCallback(() => {
    setWheel(null)
    if (wheelAnchor.current?.isConnected) wheelAnchor.current.focus({ preventScroll: true })
  }, [])
  const bodyStatus = bodyStatusId(view, !!waiting)
  const facilityName = (kind: keyof PlayerStationView['facilityOptions']) => text(view.facilityOptions[kind].nameId)

  if (!view.visible) return null

  return <section className="app-player-station" aria-labelledby={`${id}-title`}>
    {(!view.built||!deck)&&<header className="app-player-station-head">
      <h3 id={`${id}-title`} className="app-player-station-title"><Hammer size={17} aria-hidden="true" />{text('ui.playerStation.title')}</h3>
      <span className="app-dim">{text(view.built ? 'ui.playerStation.built' : bodyStatus)}</span>
    </header>}

    {!view.built ? <section aria-labelledby={`${id}-materials`}>
      <h4 id={`${id}-materials`} className="app-player-station-label">{text('ui.playerStation.bodyMaterials')}</h4>
      <MaterialBill rows={view.bill} incoming={incoming} text={text} />
      {incoming && <span className="app-dim">{text('ui.stationTransport.038')}</span>}
      <div className="app-player-station-actions">
        <button type="button" className="app-btn is-small is-primary" disabled={view.bodyApproved || !!project} onClick={() => onCommand({ kind: 'approve' })}>
          <Hammer size={14} aria-hidden="true" />{text('ui.playerStation.approve')}
        </button>
        <button type="button" className="app-btn is-small" disabled={!incoming && view.bill.every(row => row.remaining <= 0)} onClick={onDeliver}>
          <Truck size={14} aria-hidden="true" />{text(incoming ? 'ui.stationTransport.003' : 'ui.playerStation.deliver')}
        </button>
      </div>
      {project ? <ProjectDetails project={project} name={text('ui.playerStation.body')} text={text} onCommand={onCommand} />
        : view.bodyApproved && <>
          <p className="app-dim app-player-station-notice">{text(bodyStatus)}</p>
          <div className="app-player-station-actions">
            <button type="button" className="app-btn is-small" onClick={() => onCommand({ kind: view.bodyPaused ? 'resume' : 'pause' })}>
              {view.bodyPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(view.bodyPaused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
            </button>
            <button type="button" className="app-btn is-small is-warn" onClick={() => onCommand({ kind: 'cancel' })}>
              <Ban size={14} aria-hidden="true" />{text('ui.playerStation.cancel')}
            </button>
          </div>
        </>}
    </section> : deck ?? <>
      <dl className="app-player-station-stats">
        <div><dt>{text('ui.playerStation.supply')}</dt><dd>{NUMBER.format(view.power.supply)}</dd></div>
        <div><dt>{text('ui.playerStation.demand')}</dt><dd>{NUMBER.format(view.power.demand)}</dd></div>
        <div><dt>{text('ui.playerStation.runningDemand')}</dt><dd>{NUMBER.format(view.power.runningDemand)}</dd></div>
        <div className={view.power.constructionRequested > view.power.constructionDemand ? 'is-missing' : undefined}>
          <dt>{text('ui.playerStation.constructionDemand')}</dt><dd>{text('ui.playerStation.powerAllocation', { p1: NUMBER.format(view.power.constructionDemand), p2: NUMBER.format(view.power.constructionRequested) })}</dd>
        </div>
        <div><dt>{text('ui.playerStation.capacity')}</dt><dd>{NUMBER.format(view.power.populationCapacity)}</dd></div>
      </dl>
      <div className="app-player-station-layout">
        <div className="app-player-station-grid" style={{ gridTemplateColumns: `repeat(${Math.sqrt(view.cellCount)}, minmax(0, 1fr))` }}
          role="group" aria-label={stationGridLabel(text, view.cellCount)}>
          {stationOrder(view.cellCount).map(cellIndex => {
            const cell = view.cells.find((entry) => entry.cellIndex === cellIndex)
            const cellProject = view.projects.find((entry) => entry.cellIndex === cellIndex)
            const kind = cell?.kind ?? cellProject?.kind
            const Icon = kind && kind !== 'body' ? FACILITY_ICONS[kind] : Plus
            const name = kind && kind !== 'body' ? facilityName(kind) : text('ui.playerStation.empty')
            const statusId = cell ? cell.damaged ? 'ui.playerStation.damaged' : !cell.enabled ? 'ui.playerStation.disabled' : !cell.operational ? 'ui.playerStation.facilityPowerBlocked'
              : cell.working ? 'ui.playerStation.refining.status.running' : cell.kind === 'refinery' || cell.kind === 'research' ? 'ui.playerStation.standby' : 'ui.playerStation.enabled'
              : cellProject ? projectStatus(cellProject) : 'ui.playerStation.vacant'
            const label = `${text('ui.playerStation.cell', { p1: cellIndex + 1 })} ${name} ${text(statusId)}`
            return <button key={cellIndex} type="button" data-cell={cellIndex}
              className={`app-btn app-player-station-cell${selectedIndex === cellIndex ? ' is-selected' : ''}${cell && !cell.enabled ? ' is-off' : ''}${cellProject ? ' is-building' : ''}`}
              aria-pressed={selectedIndex === cellIndex} aria-label={label}
              aria-haspopup={!cell && !cellProject ? 'dialog' : undefined} aria-expanded={!cell && !cellProject ? wheel?.cellIndex === cellIndex : undefined}
              onPointerDown={(event) => { inputMode.current = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse' }}
              onKeyDown={() => { inputMode.current = 'keyboard' }}
              onClick={(event) => {
                setSelectedIndex(cellIndex)
                if (!cell && !cellProject) {
                  wheelAnchor.current = event.currentTarget
                  setWheel({ cellIndex, anchor: event.currentTarget, inputMode: inputMode.current })
                }
              }}>
              <span className="app-player-station-cell-top"><span>{cellIndex + 1}</span><Icon size={22} aria-hidden="true" /></span>
              <span className="app-player-station-cell-name">{name}</span>
              <span className="app-dim app-player-station-cell-status">{text(statusId)}{cellProject && <span> {NUMBER.format(cellProject.progressMs / cellProject.durationMs * 100)}%</span>}</span>
            </button>
          })}
        </div>
        <aside className="app-player-station-selection" aria-labelledby={`${id}-selection`}>
          <h4 id={`${id}-selection`} className="app-player-station-label">{text('ui.playerStation.cell', { p1: selectedIndex + 1 })}</h4>
          {selectedCell ? <>
            <FacilityDetails view={view} kind={selectedCell.kind} text={text} bill={false} />
            {selectedCell.level === 2 && <span className="app-dim">{text('ui.playerStation.upgraded')}</span>}
            <label className="app-player-station-toggle">
              <input type="checkbox" role="switch" checked={selectedCell.enabled}
                aria-label={text('ui.playerStation.toggle', { p1: facilityName(selectedCell.kind) })}
                onChange={() => onCommand({ kind: 'toggle', cellIndex: selectedIndex })} />
              {text(selectedCell.enabled ? 'ui.playerStation.enabled' : 'ui.playerStation.disabled')}
            </label>
          </> : selectedProject ? <ProjectDetails project={selectedProject} name={selectedProject.kind === 'body' ? text('ui.playerStation.body') : facilityName(selectedProject.kind)} text={text} onCommand={onCommand} />
            : <span className="app-dim">{text('ui.playerStation.empty')}</span>}
          <section className="app-player-station-project-list" aria-labelledby={`${id}-projects`}>
            <h4 id={`${id}-projects`} className="app-player-station-label">{text('ui.playerStation.projects', { p1: view.projects.length })}</h4>
            {view.projects.length === 0 ? <span className="app-dim">{text('ui.playerStation.noProjects')}</span> : <ol>
              {view.projects.map((entry) => <li key={entry.cellIndex}>
                <button type="button" className={`app-btn app-player-station-project-link${entry.cellIndex === selectedIndex ? ' is-selected' : ''}`}
                  aria-pressed={entry.cellIndex === selectedIndex} onClick={() => setSelectedIndex(entry.cellIndex!)}>
                  <span>{text('ui.playerStation.cell', { p1: entry.cellIndex! + 1 })} · {entry.kind === 'body' ? text('ui.playerStation.body') : facilityName(entry.kind)}</span>
                  <span className={entry.blocked ? 'is-missing' : 'app-dim'}>{text(projectStatus(entry))} · {NUMBER.format(entry.progressMs / entry.durationMs * 100)}%</span>
                </button>
              </li>)}
            </ol>}
          </section>
        </aside>
      </div>
    </>}

    <details className="app-player-station-recovery app-player-station-disclosure" aria-label={text('ui.playerStation.recoveryMaterials')}
      open={recoveryOpen ?? !view.built} onToggle={event => setRecoveryOpen(event.currentTarget.open)}>
      <summary className="app-player-station-label">{text('ui.playerStation.recoveryMaterials')}</summary>
      {recoveries.length ? <dl className="app-player-station-recovery-list">{recoveries.map(([itemId, amount]) => <div key={itemId}>
        <dt>{itemNames.get(itemId) ?? itemId}</dt><dd>{NUMBER.format(amount)}</dd>
      </div>)}</dl> : <span className="app-dim">{text('ui.playerStation.noRecovery')}</span>}
      <div className="app-player-station-actions">
        <button type="button" className="app-btn is-small" disabled={recoveries.length === 0} onClick={onRecover}>
          <RotateCcw size={14} aria-hidden="true" />{text('ui.playerStation.recover')}
        </button>
      </div>
    </details>
    {wheel && <PlayerStationWheel {...wheel} view={view} text={text} onCommand={onCommand} onClose={closeWheel} />}
  </section>
}

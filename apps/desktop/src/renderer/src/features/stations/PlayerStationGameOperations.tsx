import { Factory, Hammer, Pause, Play, Radar, X } from 'lucide-react'
import { transitStatus } from '@whale/core'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { bodyLegRemainingMs } from '../../../../../../../packages/core/src/playerStation/supply'
import { developmentPower, developmentBill, developmentSpec } from '../../../../../../../packages/core/src/playerStation/development'
import { playerStationPower } from '../../../../../../../packages/core/src/playerStation/runtime'
import { assistedRepairMs, BATTERY_CAPACITY, batteryView } from '../../../../../../../packages/core/src/playerStation/stationBattery'
import { transferOptions } from '../../../../../../../packages/core/src/playerStation/stationTransfer'
import { selectionChance } from './StationBuildingPreview'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { stationGameLabel } from './PlayerStationGameSupport'
import type { StationGameCommand } from './PlayerStationGameSupport'

interface OperationsProps { runtime: PlayerStationGameRuntime; text: PlayerStationText; onCommand: StationGameCommand }

import { stationSlots, type DevelopmentKind } from '../../../../../../../packages/core/src/playerStation/development'
import { workRemaining } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { PLAYER_FACILITIES, STATION_BEDS, STATION_LIFE_DRAW, STATION_OUTPUT } from '../../../../../../../packages/core/src/playerStation/rules'
import { scienceText } from './StationResearchGuide'
import { StationWorkQueue, ScheduleWork } from './StationWorkQueue'
import { workAt } from '../../../../../../../packages/core/src/playerStation/plannedWorks'

export function PlayerStationGameDevelopment({ runtime, text, onCommand }: OperationsProps) {
  const view = runtime.developmentView(), host = runtime.developmentHost
  const power = host.availablePower() - developmentPower(runtime.g.development, host).demand
  const station = runtime.view()
  const size = Math.sqrt(station.cellCount)
  const ready = host.ready()
  const reserve = batteryView(runtime)
  const options = [...view.options, ...(reserve?.cells ?? []).filter(c => !c.installed).map(({ cellIndex }) => ({
    kind: 'battery' as const, cellIndex, spec: developmentSpec('battery', cellIndex, host), bill: developmentBill('battery', cellIndex, host),
  }))]
  const title = (kind: DevelopmentKind, index?: number) => {
    if (kind === 'expand') return text('ui.playerStationGame.development.grid', { p1: size, p2: size + 1 })
    if (kind === 'battery') return text('ui.scienceEngineering.001', { p1: index! + 1 })
    const facility = index === undefined ? undefined : host.facility(index)
    if (kind === 'install' && facility === 'selection') return text('ui.playerStationGame.deck.selectionLevel') + ' · ' + text('ui.playerStation.cell', { p1: index! + 1 })
    const name = facility ? text(PLAYER_FACILITIES[facility].nameId) : ''
    return [text(`ui.playerStationGame.development.${kind}`), name, text('ui.playerStation.cell', { p1: index! + 1 })].join(' · ')
  }
  const benefit = (kind: DevelopmentKind, index?: number) => {
    if (kind === 'expand') return text('ui.playerStationGame.development.cells', { p1: size ** 2, p2: (size + 1) ** 2 })
    if (kind === 'battery') return text('ui.scienceEngineering.002', { p1: BATTERY_CAPACITY / 60_000 })
    if (kind === 'repair') return text('ui.playerStationGame.development.recovery')
    if (kind === 'install' && host.facility(index!) === 'berth') return text('ui.scienceEngineering.003', { p1: PLAYER_FACILITIES.berth.workPower! })
    if (kind === 'install' && host.facility(index!) === 'shipyard') return text('ui.scienceEngineering.004', { p1: PLAYER_FACILITIES.shipyard.workPower! })
    const level = stationSlots(view,index!)
    if (kind === 'install' && host.facility(index!) === 'selection') return text('ui.playerStationGame.deck.selectionGain', {
      p1: selectionChance(level), p2: selectionChance(level+1),
    })
    if (kind === 'install') return text('ui.playerStationGame.development.slots', { p1: level, p2: level + 1 })
    if (kind === 'power-upgrade') return text('ui.playerStationGame.development.output', { p1: STATION_OUTPUT[level], p2: STATION_OUTPUT[level + 1] })
    const current = station.cells.find(c=>c.cellIndex===index)
    const g = runtime.g.station
    const after = playerStationPower(g,g.projects,{ ...runtime.host, facilityState: cell => {
      const state = runtime.host.facilityState!(cell)
      return cell===index ? { ...state, level:level+1 } : state
    } })
    return text('ui.playerStationGame.development.beds', {
      p1: current?.enabled ? current.populationCapacity??0 : STATION_BEDS[level],
      p2: current?.enabled ? after.capacityByCell[index!]??0 : STATION_BEDS[level+1],
      p3: STATION_LIFE_DRAW[level], p4: STATION_LIFE_DRAW[level + 1],
    }) + ' · ' + text('ui.playerStationGame.deck.housingUpgrade', { p1:station.power.populationCapacity, p2:after.populationCapacity })
  }
  const estimate = (job: { kind: DevelopmentKind; cellIndex?: number; progressMs: number; remainder?: number; durationMs: number }) => {
    const factor = job.cellIndex === undefined ? 1 : host.factor?.(job.cellIndex, job.kind === 'install' ? 'install' : job.kind === 'repair' ? 'repair' : 'upgrade') ?? 1
    const base = workRemaining(job, job.durationMs, factor)
    const remaining = job.kind === 'repair' ? assistedRepairMs(base, job.cellIndex!, reserve) : base
    return text('ui.playerStationGame.science.estimate', { p1: Math.ceil(remaining / 60_000), p2: Math.round((1-factor) * 100) })
  }
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.development.title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Hammer size={17} aria-hidden="true" />{text('ui.playerStationGame.development.title')}</h3>
      <span className="app-dim">{text('ui.playerStationGame.development.summary', { p1: size ** 2, p2: view.availableEngineers.length })}
        {' · '}{text('ui.playerStationGame.development.powerFree', { p1: power })}</span>
    </header>
    {reserve?.cells.filter(c => c.installed).map(cell => <div key={cell.cellIndex} className="app-player-station-project">
      <div className="app-player-station-project-head">
        <strong>{text('ui.scienceEngineering.005', { p1: cell.cellIndex + 1, p2: NUMBER.format(cell.charge / 60_000), p3: BATTERY_CAPACITY / 60_000 })}</strong>
        {reserve.rescue && <label><input type="checkbox" checked={cell.rescue}
          onChange={e => onCommand('development', { kind: 'rescue-power', cellIndex: cell.cellIndex, enabled: e.target.checked })} />
          {text('ui.scienceEngineering.006')}</label>}
      </div>
      <progress max={BATTERY_CAPACITY} value={cell.charge} aria-label={text('ui.scienceEngineering.007')} />
      {!cell.enabled && <span className="is-missing">{text('ui.scienceEngineering.008')}</span>}
      {cell.rescue && <span className="app-dim">{text('ui.scienceEngineering.009')}</span>}
    </div>)}
    {reserve && reserve.capacity > 0 && <div className="app-dim">
      {reserve.rate > 0 ? text('ui.scienceEngineering.010', { p1: reserve.rate, p2: Math.ceil(reserve.remainingMs / 60_000) })
        : reserve.rate < 0 ? text('ui.scienceEngineering.011', { p1: -reserve.rate, p2: reserve.supported, p3: Math.ceil(reserve.remainingMs / 1000) })
        : text('ui.scienceEngineering.012')}
      {reserve.repairCell !== undefined && text('ui.scienceEngineering.013', { p1: reserve.repairCell + 1 })}
    </div>}
    {transferOptions(runtime).map(({ work, cellIndex, slot, itemId, progressMs, cycleMs, paused, stopped, targets }) =>
      <div key={cellIndex + '/' + slot} className="app-player-station-project">
        <strong>{text('ui.scienceEngineering.014', { p1: cellIndex + 1, p2: slot + 1, p3: runtime.host.itemName(itemId), p4: Math.floor(100 * progressMs / cycleMs) })}</strong>
        <span className="app-dim">{text(paused ? 'ui.scienceEngineering.015' : 'ui.scienceEngineering.016')}</span>
        {!targets.length && <span className="is-missing">{text(stopped ? 'ui.scienceEngineering.017' : 'ui.scienceEngineering.018')}</span>}
        <div className="app-player-station-actions">
          {targets.map(({ toCell, toSlot }) => <button type="button" key={toCell + '/' + toSlot} className="app-btn"
            onClick={() => onCommand('development', { kind: 'transfer', work, cellIndex, slot, toCell, toSlot })}>
            {text('ui.scienceEngineering.019', { p1: toCell + 1, p2: toSlot + 1 })}
          </button>)}
        </div>
      </div>)}
    <StationWorkQueue runtime={runtime} onCommand={onCommand} title={title}/>
    {view.outer && <span className="app-dim">{text('ui.playerStationGame.development.outer')}</span>}
    {view.projects.map((project, index) => {
      const refund = Object.entries(project.spent).flatMap(([id, n]) => {
        const count = Number(BigInt(n) * BigInt(project.durationMs - project.progressMs) / BigInt(project.durationMs))
        return count ? [`${runtime.host.itemName(id)} × ${NUMBER.format(count)}`] : []
      })
      return <div className="app-player-station-project" tabIndex={-1} data-development-cell={project.cellIndex} key={`${project.kind}-${project.cellIndex}`}>
        <strong>{title(project.kind, project.cellIndex)}
          {' · '}{text(project.paused ? 'ui.playerStation.paused' : view.running.includes(index) ? 'ui.playerStation.building' : 'ui.playerStationGame.development.waiting')}</strong>
        <span>{benefit(project.kind, project.cellIndex)}</span>
        <span className="app-dim">{text('ui.playerStationGame.development.engineers', { p1: project.engineerIndices.map(person => person + 1).join(' / ') || text('ui.playerStationGame.none') })}</span>
        <span>{text('ui.playerStation.progressValue', { p1: NUMBER.format(project.progressMs / 60_000), p2: project.durationMs / 60_000 })} · {estimate(project)}</span>
        <progress value={project.progressMs} max={project.durationMs} aria-label={title(project.kind,project.cellIndex)} />
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => onCommand('development', { kind: project.paused ? 'resume' : 'pause', projectIndex: index })}>
            {project.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(project.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}</button>
          <details>
            <summary>{text('ui.playerStationGame.development.cancel')}</summary>
            <p>{text('ui.playerStationGame.development.refund', { p1: refund.join(' / ') || text('ui.playerStationGame.none') })}</p>
            <button type="button" className="app-btn is-warn" onClick={() => onCommand('development', { kind: 'cancel', projectIndex: index })}>
              <X size={14} aria-hidden="true" />{text('ui.playerStationGame.development.confirm')}</button>
          </details>
        </div>
      </div>
    })}
    {options.map(option => {
      const { kind, cellIndex, spec } = option
      const occupied = view.projects.some(project => kind === 'expand' ? project.kind === 'expand' : project.cellIndex === cellIndex)
      if (occupied) return null
      const missing = Object.entries(option.bill ?? {}).filter(([id,n]) => host.available(id) < n)
      const blocked = !host.built() ? 'body-required' : !spec || (kind !== 'repair' && cellIndex !== undefined && view.damaged.includes(cellIndex)) ? 'facility'
        : spec.technology && !host.technology(spec.technology) ? 'research'
        : view.availableEngineers.length < spec.engineers || spec.engineers > 0 && !ready ? 'engineer'
        : power < spec.power ? 'power' : missing.length ? 'materials' : undefined
      return <div className="app-player-station-project" tabIndex={-1} data-development-cell={kind !== 'battery' || view.options.some(o => o.cellIndex === cellIndex) ? cellIndex : undefined} key={`${kind}-${cellIndex}`}>
        <div className="app-player-station-project-head">
          <strong>{title(kind,cellIndex)}</strong>
          <ScheduleWork runtime={runtime} onCommand={onCommand} w={workAt(runtime.g,kind,cellIndex,undefined)}/>
          <button type="button" className="app-btn" disabled={!!blocked}
            onClick={() => onCommand('development', kind === 'expand' ? { kind } : { kind, cellIndex: cellIndex! })}>
            <Hammer size={14} aria-hidden="true" />{text('ui.playerStationGame.development.start')}</button>
        </div>
        <div className="app-player-station-project-head">
          <span>{benefit(kind,cellIndex)}</span>
          {blocked && <span className="is-missing">{blocked === 'research' && spec
            ? text('ui.playerStationGame.development.technology', { p1: scienceText(text,spec.technology) }) : stationGameLabel(text,blocked)}</span>}
        </div>
        {spec && <span className="app-dim">{text('ui.playerStationGame.development.spec', { p1: spec.durationMs / 60_000, p2: spec.engineers, p3: spec.power })}
          {' · '}{estimate({ kind,cellIndex,progressMs:0,durationMs:spec.durationMs })}</span>}
        <details open={kind === 'repair' || kind === 'expand'}>
          <summary>{text('ui.playerStationGame.development.list', { p1: missing.length, p2: Object.keys(option.bill ?? {}).length })}</summary>
          <dl className="app-player-station-recovery-list">{Object.entries(option.bill ?? {}).map(([itemId, amount]) => {
            const stock = host.available(itemId)
            return <div key={itemId}>
              <dt>{runtime.host.itemName(itemId)}</dt><dd>{text('ui.playerStationGame.materialAvailable', { p1: NUMBER.format(amount), p2: NUMBER.format(stock) })}
                {stock < amount && <span className="is-missing"> · {text('ui.playerStationGame.development.short', { p1: NUMBER.format(amount - stock) })}</span>}
              </dd>
            </div>
          })}</dl>
        </details>
      </div>
    })}
    {options.length === 0 && view.projects.length === 0 && <span className="app-dim">{text('ui.playerStationGame.development.empty')}</span>}
  </section>
}

import { StationIndustryPanel } from './StationIndustryPanel'
import { residentRecipe } from '../../../../../../../packages/core/src/playerStation/residentOrders'

export function PlayerStationGameManufacturing({ runtime, text, onCommand }: OperationsProps) {
  const host = runtime.manufacturingHost
  const factories = runtime.view().cells.filter(cell => cell.kind === 'manufacturing')
  const items = runtime.manufacturingItems()
  const itemName = (id: string) => runtime.ctx.modules.get(id)?.name ?? runtime.host.itemName(id)
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.manufacturing.title')}>
    <h3 className="app-player-station-title"><Factory size={17} aria-hidden="true" />{text('ui.playerStationGame.manufacturing.title')}</h3>
    <StationIndustryPanel runtime={runtime} onOrder={onCommand} view={runtime.manufacturingView()} host={host} facilities={factories.map(cell => cell.cellIndex)}
      people={host.residents().map(index => ({ index, available: host.personAvailable(index) }))}
      recipes={items.map(item => ({ id: item.blueprintId, name: item.name }))} recipe={id => residentRecipe(runtime, 'manufacturing', id)}
      itemName={itemName} text={text}
      source={id => {
        const sources = [...runtime.ctx.items.values()].filter(item => item.refine?.some(row => row.mineralId === id))
        const source = sources.find(item => runtime.host.available(item.id) > 0) ?? sources[0]
        if (!source) return undefined
        const incoming = runtime.g.mining.runs.reduce((n, run) => n + (run.cargo[source.id] ?? 0), 0)
        return text('ui.playerStationGame.industry.upstream', { p1: itemName(source.id),
          p2: NUMBER.format(runtime.host.available(source.id)), p3: NUMBER.format(incoming) })
      }}
      onControl={action => onCommand('manufacturing', action)}
      onAssign={({ id, ...order }) => onCommand('manufacturing', { ...order, blueprintId: id })} />
    <span className="app-dim">{text('ui.playerStationGame.industry.permits')}</span>
  </section>
}

export { PlayerStationAcademyPanel as PlayerStationGameAcademy } from './PlayerStationAcademyPanel'

export function playerStationArrivals(runtime: PlayerStationGameRuntime) {
  const { state, ctx, g } = runtime
  const delivery = state.transit.delivery
  const returning = state.transit.active && delivery?.phase === 'to-station' && delivery.construction
  const fleetMs = returning ? transitStatus(state, ctx).remainingMs : 0
  return [
    ...(runtime.g.population.trip && ['inbound', 'empty-home'].includes(runtime.g.population.trip.phase)
      ? [{ shipId: runtime.g.population.trip.shipId, remainingMs: runtime.g.population.trip.positionMs }] : []),
    ...runtime.miningView().runs.filter(run => run.phase === 'returning').map(run => ({ shipId: run.shipId, remainingMs: run.remainingMs })),
    ...[runtime.g.security.mission, runtime.g.security.mission2].flatMap(mission => mission?.phase === 'returning'
      ? mission.shipIds.map(shipId => ({ shipId, remainingMs: mission.durationMs - mission.progressMs })) : []),
    ...(runtime.g.delivery ? [{ shipId: runtime.g.delivery.shipId, remainingMs: runtime.g.delivery.durationMs - runtime.g.delivery.progressMs }] : []),
    ...(g.bodyFlights ?? []).filter(leg => leg.phase !== 'outbound')
      .map(leg => ({ shipId: leg.shipId, remainingMs: bodyLegRemainingMs(leg) })),
    ...(returning ? returning.loads.map(load => ({ shipId: load.shipId, remainingMs: fleetMs })) : []),
  ]
}

export function PlayerStationGameWarning({ runtime, text }: Pick<OperationsProps, 'runtime' | 'text'>) {
  const warning = runtime.warningView()
  const arrivals = playerStationArrivals(runtime)
  const ships = runtime.shipsView()
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.warning.title')}>
    <h3 className="app-player-station-title"><Radar size={17} aria-hidden="true" />{text('ui.playerStationGame.warning.title')}</h3>
    <span className="app-dim">{text(!warning.online ? 'ui.playerStationGame.warning.offline' : arrivals.length ? 'ui.playerStationGame.warning.detected' : 'ui.playerStationGame.warning.empty')}</span>
    {warning.online && arrivals.map(arrival => <span key={arrival.shipId}>{text('ui.playerStationGame.warning.arrival', { p1: ships.find(ship => ship.id === arrival.shipId)?.name ?? arrival.shipId, p2: NUMBER.format(arrival.remainingMs / 1000) })}</span>)}
  </section>
}

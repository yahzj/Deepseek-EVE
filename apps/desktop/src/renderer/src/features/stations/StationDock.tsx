import { useState } from 'react'
import { Anchor, Pause, Play, Ship, X } from 'lucide-react'
import { dockView, dockLoad, shipFactor, HULL_MS, RESTOCK_MS } from '../../../../../../../packages/core/src/playerStation/dock'
import { REFIT_MS, REFIT_KITS } from '../../../../../../../packages/core/src/playerStation/dockModel'
import { refitPreview } from '../../../../../../../packages/core/src/playerStation/dockRefit'
import { SHIP_DAMAGE_DEFS, type ShipDamageKind } from '../../../../../../../packages/core/src/shipDamage'
import { STATION_REFIT_TEXT_IDS as t } from '../../../../../../../packages/data/src/l10n/stationRefit'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { shipDisplayName } from '../../../../../../../packages/core/src/instances'
import type { StationGameCommand } from './PlayerStationGameSupport'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
}
type View = ReturnType<typeof dockView>

function estimate(text: PlayerStationText, duration: number, factor: number) {
  return text('ui.playerStationGame.dock.estimate', {
    p1: number.format(Math.ceil(duration * factor / 1000)), p2: Math.round((1 - factor) * 100),
  })
}

function Site({ view, kind, selected, choose, text }: {
  view: View; kind: 'shipyard' | 'berth'; selected: number; choose: (cell: number) => void; text: PlayerStationText
}) {
  const [open, setOpen] = useState(false)
  const cells = view.cells.filter(c => c.kind === kind && !c.busy)
  const options: StationChoiceOption[] = cells.map(c => ({ id: String(c.cellIndex), title: text('ui.playerStationGame.dock.cell', { p1: c.cellIndex + 1 }),
    detail: `${c.slots > 1 ? text('ui.scienceEngineering.020', { p1: c.slot + 1 }) : ''}${!c.online ? text('ui.playerStationGame.dock.offline') : ''}`, selected: selected === c.cellIndex }))
  return <>
    <label className="app-player-station-field">{text('ui.playerStationGame.dock.site')}
      <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setOpen(true)} disabled={!cells.length}>{text('ui.playerStationGame.dock.cell', { p1: selected + 1 })}</button>
    </label>
    {open && <StationChoiceModal text={text} title={text('ui.playerStationGame.dock.site')} options={options}
      onClose={() => setOpen(false)} onSelect={id => { choose(Number(id)); setOpen(false) }} />}
  </>
}

function DockJob({ runtime, text, onCommand, run }: Props & { run: View['runs'][number] }) {
  const { kind, cellIndex, name, people, blocked, paused } = run
  const slot = run.slot ?? 0
  return <div className="app-player-station-project" data-dock-cell={cellIndex} data-dock-slot={slot}>
    <div className="app-player-station-project-head">
      <strong>{text('ui.playerStationGame.dock.job', { p1: cellIndex + 1, p2: text(kind === 'refit' ? t.refit : `ui.playerStationGame.dock.${kind}`), p3: name ?? '' })}
        {runtime.g.development.levels[cellIndex] === 2 && text('ui.scienceEngineering.020', { p1: slot + 1 })}</strong>
      <span className={blocked ? 'is-missing' : 'app-dim'}>{blocked
        ? text(blocked === 'conflict' ? t.conflict : `ui.playerStationGame.dock.${blocked}`) : text('ui.playerStation.refining.secondsRemaining', { p1: number.format(Math.ceil(run.remainingMs / 1000)) })}</span>
    </div>
    <progress value={run.progressMs} max={run.durationMs} aria-label={text('ui.playerStation.progressLabel')} />
    <div className="app-dim">{text(kind === 'ship' ? 'ui.scienceEngineering.021' : 'ui.playerStationGame.dock.working', {
      p1: people.map(i => i + 1).join(' / '), p2: Math.round((1 - run.factor) * 100),
    })}</div>
    {run.kind === 'refit' && <span>{damageLabel(text, run.damageKind, run.damageIndex)} · {text(t.reserved, { p1: run.kits })}</span>}
    {run.kind === 'restock' && <span>{text('ui.playerStationGame.dock.loading', {
      p1: runtime.ctx.items.get(run.itemId)?.name ?? run.itemId, p2: number.format(run.count),
    })}</span>}
    {run.kind === 'hull' && <span>{text('ui.playerStationGame.dock.paid', { p1: number.format(run.cost) })}</span>}
    {run.kind === 'ship' && <details>
      <summary>{text('ui.playerStationGame.dock.reserved')}</summary>
      {run.bookSpent && <div>{text('ui.playerStationGame.dock.usedBook')}</div>}
      {run.materials.map((m, i) => <div key={i}>{text('ui.playerStationGame.dock.loading', {
        p1: runtime.ctx.items.get(m.itemId)?.name ?? m.itemId, p2: number.format(m.count),
      })}</div>)}
    </details>}
    <div className="app-player-station-actions">
      <button type="button" className="app-btn" disabled={blocked === 'conflict'} onClick={() => onCommand('dock', { kind: paused ? 'resume' : 'pause', cellIndex, slot })}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
        {text(paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
      </button>
      <button type="button" className="app-btn is-warn" onClick={() => onCommand('dock', { kind: 'cancel', cellIndex, slot })}>
        <X size={14} aria-hidden="true" />{text(kind === 'refit' ? t.cancel : 'ui.playerStationGame.dock.cancel')}
      </button>
    </div>
  </div>
}

const statNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })

function damageLabel(text: PlayerStationText, kind: ShipDamageKind, index: number) {
  return text(t.entry, { p1: index + 1, p2: text(SHIP_DAMAGE_DEFS.find(d => d.id === kind)!.nameId) })
}

function Refit({ runtime, text, onCommand, view, ship, cellIndex, blocked }: Props & {
  view: View; ship: View['ships'][number]; cellIndex: number; blocked: boolean
}) {
  const [selected, setSelected] = useState('')
  const { stock, reserve, available, missing } = view.refitStock
  const [keep, setKeep] = useState(String(reserve))
  if (!view.refit) return <span className="app-dim">{text(t.locked)}</span>
  if (!ship.damagePlugs.length) return <span className="app-dim">{text(t.none)}</span>
  const preview = selected === '' ? undefined : refitPreview(runtime, ship.id, Number(selected))
  const changed = keep !== String(reserve)
  const format = (n: number, percent: boolean) => percent ? statNumber.format(n * 100) + '%' : statNumber.format(n)
  const comparison = (label: string, a: number, b: number, percent = true) =>
    text(t.beforeAfter, { p1: text(label), p2: format(a, percent), p3: format(b, percent) })
  return <div className="app-player-station-project">
    <strong>{text(t.refit)}</strong>
    <label className="app-player-station-field">{text(t.select)}
      <select value={selected} onChange={e => setSelected(e.target.value)}>
        <option value="">{text(t.choose)}</option>
        {ship.damagePlugs.map((kind, index) => <option key={index} value={index}>
          {damageLabel(text, kind, index)}
        </option>)}
      </select>
    </label>
    <div aria-live="polite">
      {preview && <>
        <div>{comparison(t[preview.target.damageKind], preview.before.value, preview.after.value, false)}</div>
        <div>{comparison(t.factor, preview.before.multiplier, preview.after.multiplier)}</div>
        <div className={preview.losesResist ? 'is-missing' : undefined}>
          {preview.losesResist && <strong>{text(t.warning)}</strong>}
          <div>{comparison(t.kinetic, preview.before.kinetic, preview.after.kinetic)}</div>
          <div>{comparison(t.plasma, preview.before.plasma, preview.after.plasma)}</div>
        </div>
        <div className="app-dim">{text(t.unchanged)}</div>
      </>}
    </div>
    <span>{text(t.cost, { p1: REFIT_KITS, p2: estimate(text, REFIT_MS, runtime.factor(cellIndex, 'hull')) })}</span>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text(t.reserve)}
        <input type="number" min="0" step="1" value={keep} onChange={e => setKeep(e.target.value)} />
      </label>
      <button type="button" className="app-btn"
        disabled={!changed || !keep || !Number.isSafeInteger(Number(keep)) || Number(keep) < 0}
        onClick={() => onCommand('dock', { kind: 'reserve', cellIndex, reserve: Number(keep) })}>{text(t.save)}</button>
    </div>
    <span className="app-dim">{text(t.stock, { p1: number.format(stock), p2: number.format(reserve), p3: number.format(available) })}</span>
    {missing > 0 && <span className="is-missing">{text(t.short, { p1: missing })}</span>}
    {preview && <div className="app-player-station-actions">
      <button type="button" className="app-btn is-warn" disabled={blocked || changed || missing > 0}
        onClick={() => onCommand('dock', { kind: 'refit', cellIndex, ...preview.target, confirm: true })}>
        {text(t.confirm, { p1: preview.target.damageIndex + 1 })}
      </button>
    </div>}
  </div>
}

function Berth({ runtime, text, onCommand, view }: Props & { view: View }) {
  const [cell, setCell] = useState(-1)
  const [uid, setUid] = useState('')
  const [supply, setSupply] = useState('')
  const [choiceModal, setChoiceModal] = useState<'ship' | 'supply'>()
  const [target, setTarget] = useState('1000')
  const [limit, setLimit] = useState('500')
  const open = view.cells.filter(c => c.kind === 'berth' && !c.busy)
  const site = open.find(c => c.cellIndex === cell) ?? open.find(c => c.online) ?? open[0]
  if (!site) return <span className="app-dim">{text(view.cells.some(c => c.kind === 'berth')
    ? 'ui.playerStationGame.dock.busy' : view.berth ? 'ui.playerStationGame.dock.needBerth' : 'ui.playerStationGame.dock.researchBerth')}</span>
  const ship = view.ships.find(row => row.id === uid) ?? view.ships[0]
  if (!ship) return <span className="app-dim">{text('ui.playerStationGame.dock.noShip')}</span>
  const cellIndex = site.cellIndex, shipId = ship.id
  const item = view.supplies.find(row => row.id === supply) ?? view.supplies[0]
  const shipChoices: StationChoiceOption[] = view.ships.map(row => ({ id: row.id,
    title: view.refit ? text(t.ship, { p1: row.name, p2: row.damagePlugs.length }) : row.name,
    detail: text('ui.playerStationGame.dock.condition', { p1: number.format(row.armor * 100), p2: number.format(row.hull * 100), p3: number.format(row.freeM3) }), selected: row.id === shipId }))
  const supplyChoices: StationChoiceOption[] = view.supplies.map(row => ({ id: row.id, title: row.name, selected: row.id === item?.id }))
  const load = item && dockLoad(runtime, shipId, item.id, Number(target), Number(limit))
  const blocked = !site.online ? 'power' : !view.people.length ? 'person' : undefined
  const loadBlock = load ? load.blocked : 'invalid-count'
  return <div className="app-player-station-project">
    <div className="app-player-station-actions">
      <Site view={view} kind="berth" selected={cellIndex} choose={setCell} text={text} />
      <label className="app-player-station-field">{text('ui.playerStationGame.dock.vessel')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('ship')}>
          {view.refit ? text(t.ship, { p1: ship.name, p2: ship.damagePlugs.length }) : ship.name}
        </button>
      </label>
    </div>
    <div className="app-dim">{text('ui.playerStationGame.dock.condition', {
      p1: number.format(ship.armor * 100), p2: number.format(ship.hull * 100), p3: number.format(ship.freeM3),
    })}</div>
    {blocked && <span className="is-missing">{text(`ui.playerStationGame.dock.${blocked}`)}</span>}
    <div className="app-player-station-project-head">
      <span>{ship.blocked === 'completed' ? text('ui.playerStationGame.dock.intact')
        : text('ui.playerStationGame.dock.repairCost', { p1: number.format(ship.cost), p2: estimate(text, HULL_MS, runtime.factor(cellIndex, 'hull')) })}</span>
      <button type="button" className="app-btn" disabled={!!blocked || !!ship.blocked}
        onClick={() => onCommand('dock', { kind: 'hull', cellIndex, shipId })}>{text('ui.playerStationGame.dock.hull')}</button>
    </div>
    {ship.blocked === 'funds' && <span className="is-missing">{text('ui.playerStationGame.dock.funds')}</span>}
    <Refit key={JSON.stringify([cellIndex, ship.id, ship.damagePlugs, view.refitStock.reserve])}
      {...{ runtime, text, onCommand, view, ship, cellIndex }} blocked={!!blocked} />
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.playerStationGame.dock.supply')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('supply')}>
          {item?.name ?? text('ui.playerStationGame.dock.supply')}
        </button>
      </label>
      <label className="app-player-station-field">{text('ui.playerStationGame.dock.target')}
        <input type="number" min="1" step="1" value={target} onChange={e => setTarget(e.target.value)} />
      </label>
      <label className="app-player-station-field">{text('ui.playerStationGame.dock.limit')}
        <input type="number" min="1" step="1" value={limit} onChange={e => setLimit(e.target.value)} />
      </label>
    </div>
    {load && <span>{text('ui.playerStationGame.dock.quantity', {
      p1: number.format(load.aboard), p2: number.format(load.stock), p3: number.format(load.room), p4: number.format(load.count),
    })}</span>}
    <div className="app-player-station-project-head">
      <span className={loadBlock ? 'is-missing' : 'app-dim'}>{loadBlock ? text(`ui.playerStationGame.dock.${loadBlock}`)
        : estimate(text, RESTOCK_MS, runtime.factor(cellIndex, 'restock'))}</span>
      <button type="button" className="app-btn" disabled={!!blocked || !!loadBlock}
        onClick={() => onCommand('dock', { kind: 'restock', cellIndex, shipId, itemId: item.id, target: Number(target), limit: Number(limit) })}>
        {text('ui.playerStationGame.dock.restock')}
      </button>
    </div>
    {choiceModal === 'ship' && <StationChoiceModal text={text} title={text('ui.playerStationGame.dock.vessel')} options={shipChoices}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setUid(id); setChoiceModal(undefined) }} />}
    {choiceModal === 'supply' && <StationChoiceModal text={text} title={text('ui.playerStationGame.dock.supply')} options={supplyChoices}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setSupply(id); setChoiceModal(undefined) }} />}
  </div>
}

function FleetKit({ runtime, text, onCommand, view }: Props & { view: View }) {
  const [selected, setSelected] = useState(view.kit?.templates[0]?.slot ?? -1)
  const [supply, setSupply] = useState(view.supplies[0]?.id ?? '')
  const [target, setTarget] = useState('')
  const [limit, setLimit] = useState('')
  if (!view.kit) return null
  const { templates, kits } = view.kit
  const team = templates.find(t => t.slot === selected) ?? templates[0]
  const item = view.supplies.find(s => s.id === supply) ?? view.supplies[0]
  const valid = [Number(target), Number(limit)].every(n => Number.isSafeInteger(n) && n > 0)
  const conflict = team && kits.some(k => k.itemId === item?.id && k.shipIds.some(id => team.shipIds.includes(id)))
  const slotLabel = (i: number) => text('ui.playerStationGame.security.slot', { p1: i + 1 })
  return <details className="app-player-station-project">
    <summary>{text('ui.scienceEngineering.022', { p1: kits.length })}</summary>
    <p className="app-dim">{text('ui.scienceEngineering.023')}</p>
    {kits.map(k => <div key={k.slot + '/' + k.itemId} className="app-player-station-project-head">
      <span>{text('ui.scienceEngineering.024', { p1: slotLabel(k.slot), p2: runtime.host.itemName(k.itemId),
        p3: number.format(k.target), p4: number.format(k.limit), p5: k.waiting })}</span>
      <button type="button" className="app-btn is-warn"
        onClick={() => onCommand('dock', { kind: 'kit-stop', template: k.slot, itemId: k.itemId })}>
        {text('ui.scienceEngineering.025')}
      </button>
    </div>)}
    {!team ? <span className="app-dim">{text('ui.scienceEngineering.026')}</span> : <>
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.security.template')}
          <select value={team.slot} onChange={e => setSelected(Number(e.target.value))}>
            {templates.map(t => <option key={t.slot} value={t.slot}>{slotLabel(t.slot)}</option>)}
          </select>
        </label>
        <label className="app-player-station-field">{text('ui.playerStationGame.dock.supply')}
          <select value={item?.id ?? ''} onChange={e => setSupply(e.target.value)}>
            {view.supplies.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="app-player-station-field">{text('ui.scienceEngineering.027')}
          <input type="number" min="1" step="1" value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <label className="app-player-station-field">{text('ui.scienceEngineering.028')}
          <input type="number" min="1" step="1" value={limit} onChange={e => setLimit(e.target.value)} />
        </label>
      </div>
      <div className="app-dim">{team.shipIds.map(id => runtime.state.fleet[id] ? shipDisplayName(runtime.state, runtime.ctx, id) : id).join(' / ')}</div>
      {!team.valid || conflict || !valid ? <span className="is-missing">
        {text(!team.valid ? 'ui.scienceEngineering.029' : conflict ? 'ui.scienceEngineering.030' : 'ui.scienceEngineering.031')}
      </span> : <span>{text('ui.scienceEngineering.032', { p1: number.format(item?.stock ?? 0), p2: team.shipIds.length })}</span>}
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!team.valid || conflict || !item || !valid}
          onClick={() => onCommand('dock', { kind: 'kit', template: team.slot, itemId: item.id, target: Number(target), limit: Number(limit), confirm: true })}>
          {text('ui.scienceEngineering.033')}
        </button>
      </div>
    </>}
  </details>
}

export function StationDock(props: Props) {
  const { runtime, text, onCommand } = props
  const [cell, setCell] = useState(-1)
  const [selected, setSelected] = useState('')
  const [blueprintModal, setBlueprintModal] = useState(false)
  const view = dockView(runtime, selected)
  const recipe = view.blueprints.find(row => row.id === view.blueprintId)
  const open = view.cells.filter(c => c.kind === 'shipyard' && !c.busy)
  const site = open.find(c => c.cellIndex === cell) ?? open.find(c => c.online) ?? open[0]
  const blocked = !site?.online ? 'power' : view.people.length < 2 ? 'person' : recipe?.blocked
  const { last } = view
  const blueprintChoices: StationChoiceOption[] = view.blueprints.map(row => ({ id: row.id,
    title: row.name, detail: text('ui.playerStationGame.dock.option', { p1: row.tier, p2: row.permit ? text('ui.playerStationGame.dock.learned') : text('ui.playerStationGame.dock.locked'), p3: '' }),
    disabled: !row.permit, selected: recipe?.id === row.id }))
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.dock.title')}>
    <h3 className="app-player-station-title"><Ship size={17} aria-hidden="true" />{text('ui.playerStationGame.dock.title')}</h3>
    <span className="app-dim">{text('ui.playerStationGame.dock.staff', { p1: view.people.length })}</span>
    {view.cells.filter(c => c.expandable).map(c => <span className="app-dim" key={c.cellIndex}>
      {text('ui.scienceEngineering.035', { p1: c.cellIndex + 1, p2: text(c.kind === 'berth' ? 'ui.stationExpansion.004' : 'ui.stationExpansion.001') })}
    </span>)}
    {last && <span>{text('ui.playerStationGame.dock.last', {
      p1: text(last.kind === 'refit' ? t.refit : `ui.playerStationGame.dock.${last.kind}`),
      p2: runtime.state.fleet[last.shipId] ? shipDisplayName(runtime.state, runtime.ctx, last.shipId) : last.shipId,
      p3: last.kind === 'refit' && last.damageKind && last.damageIndex !== undefined ? damageLabel(text, last.damageKind, last.damageIndex)
        : last.itemId ? text('ui.playerStationGame.dock.loading', { p1: runtime.ctx.items.get(last.itemId)?.name ?? last.itemId, p2: last.count ?? 0 }) : '',
    })}</span>}
    {view.runs.map(run => <DockJob key={run.cellIndex + '/' + (run.slot ?? 0)} {...props} run={run} />)}
    {site && recipe ? <div className="app-player-station-project">
      <div className="app-player-station-actions">
        <Site view={view} kind="shipyard" selected={site.cellIndex} choose={setCell} text={text} />
        <label className="app-player-station-field">{text('ui.playerStationGame.dock.blueprint')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setBlueprintModal(true)}>{recipe.name}</button>
        </label>
      </div>
      {blueprintModal && <StationChoiceModal text={text} title={text('ui.playerStationGame.dock.blueprint')} options={blueprintChoices}
        onClose={() => setBlueprintModal(false)} onSelect={id => { setSelected(id); setBlueprintModal(false) }} />}
      <div className="app-player-station-project-head">
        <span>{text(!recipe.permit ? 'ui.playerStationGame.dock.license' : recipe.book ? 'ui.playerStationGame.dock.oneTime' : 'ui.playerStationGame.dock.learned')}</span>
        {view.durationMs && <span className="app-dim">{text('ui.scienceEngineering.034', {
          p1: number.format(Math.ceil(view.durationMs * shipFactor(runtime, site.cellIndex, recipe.heavy) / 1000)),
        })}</span>}
      </div>
      <dl className="app-player-station-recovery-list">
        {recipe.materials.map(row => <div key={row.itemId} className={row.missing ? 'is-missing' : undefined}>
          <dt>{runtime.ctx.items.get(row.itemId)?.name ?? row.itemId}</dt>
          <dd>{text('ui.playerStationGame.dock.need', { p1: number.format(row.have), p2: number.format(row.need) })}
            {row.missing > 0 && text('ui.playerStationGame.dock.short', { p1: number.format(row.missing) })}</dd>
        </div>)}
      </dl>
      <div className="app-player-station-project-head">
        <span className={blocked ? 'is-missing' : 'app-dim'}>{text(blocked ? `ui.playerStationGame.dock.${blocked}` : 'ui.playerStationGame.dock.delivery')}</span>
        <button type="button" className="app-btn" disabled={!!blocked}
          onClick={() => onCommand('dock', { kind: 'ship', cellIndex: site.cellIndex, blueprintId: recipe.id })}>
          {text('ui.playerStationGame.dock.ship')}</button>
      </div>
    </div> : <span className="app-dim">{text(view.cells.some(c => c.kind === 'shipyard')
      ? 'ui.playerStationGame.dock.busy' : view.shipyard ? 'ui.playerStationGame.dock.needYard' : 'ui.playerStationGame.dock.researchYard')}</span>}
    <h3 className="app-player-station-title"><Anchor size={17} aria-hidden="true" />{text('ui.playerStationGame.dock.berth')}</h3>
    {view.refit && <span className="app-dim">{text(t.available)}</span>}
    <FleetKit {...props} view={view} />
    <Berth {...props} view={view} />
  </section>
}

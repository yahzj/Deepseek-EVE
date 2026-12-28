import { isEn, tr } from '../../../../i18n/locale'
import { useEffect, useId, useMemo, useState } from 'react'
import {
  Add,
  ChevronDown,
  ChevronRight,
  Information,
  Pause,
  Play,
  TrashCan,
  WarningAlt,
} from '@carbon/icons-react'
import type { ExchangeClient, ExchangeSnapshot, StrategySpec } from '../../client'
import type { ToastFn } from '../../../../pages/common'
import { amount } from '../../format'
import { T } from '../../texts'
import { StrategyRunLog } from './StrategyRunLog'

export type BotTemplate = 'dca' | 'grid' | 'trailing_tp'

export interface BotPanelProps {
  client: ExchangeClient
  snap: ExchangeSnapshot
  code: string
  onToast: ToastFn
  alwaysOpen?: boolean
}

const TEMPLATES: Array<{ key: BotTemplate; label: string }> = [
  { key: 'grid', label: T.strategyGrid },
  { key: 'dca', label: T.strategyDca },
  { key: 'trailing_tp', label: T.strategyTrailingTp },
]

function templateLabel(template: StrategySpec['template']): string {
  if (template === 'dca') return T.strategyDca
  if (template === 'grid') return T.strategyGrid
  if (template === 'trailing_tp') return T.strategyTrailingTp
  return template
}

function formatNum(val: number, decimals = 0): string {
  if (!Number.isFinite(val)) return '0'
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function GridVisualizer({
  lowerPrice,
  upperPrice,
  currentPrice,
  grids,
}: {
  lowerPrice: number
  upperPrice: number
  currentPrice: number
  grids: number
}) {
  const isValidRange = Number.isFinite(lowerPrice) && Number.isFinite(upperPrice) && upperPrice > lowerPrice && lowerPrice > 0
  const cur = currentPrice > 0 ? currentPrice : lowerPrice

  const span = isValidRange ? upperPrice - lowerPrice : 1
  const rawPos = isValidRange ? ((cur - lowerPrice) / span) * 100 : 50
  const clampedPos = Math.max(0, Math.min(100, rawPos))
  const isBelow = cur < lowerPrice
  const isAbove = cur > upperPrice

  const lowerDiffPct = cur > 0 ? ((lowerPrice - cur) / cur) * 100 : 0
  const upperDiffPct = cur > 0 ? ((upperPrice - cur) / cur) * 100 : 0

  const validGrids = Math.max(2, Math.min(50, Math.round(grids) || 4))
  const stepPrice = span / validGrids

  const lineCount = Math.min(validGrids, 30)
  const gridLines = useMemo(() => {
    const lines: number[] = []
    for (let i = 1; i < lineCount; i++) {
      lines.push((i / lineCount) * 100)
    }
    return lines
  }, [lineCount])

  return (
    <div className="ex-bot-viz" aria-label={tr('ui.stockReports.031')}>
      <div className="ex-bot-viz-head">
        <div className="ex-bot-viz-bound is-lower">
          <span className="ex-bot-viz-lbl">{T.strategyLower}</span>
          <span className="ex-bot-viz-val font-mono">{formatNum(lowerPrice)}</span>
          <span className="ex-bot-viz-pct font-mono">
            {lowerDiffPct >= 0 ? `+${lowerDiffPct.toFixed(1)}%` : `${lowerDiffPct.toFixed(1)}%`}
          </span>
        </div>

        <div className="ex-bot-viz-cur-block">
          <span className="ex-bot-viz-lbl">{T.colPrice}</span>
          <span className="ex-bot-viz-cur font-mono">{formatNum(cur)}</span>
          <span
            className={`ex-bot-viz-badge ${
              isBelow ? 'is-warn' : isAbove ? 'is-danger' : 'is-normal'
            }`}
          >
            {isBelow ? tr('ui.stockReports.025') : isAbove ? tr('ui.stockReports.026') : tr('ui.stockReports.027')}
          </span>
        </div>

        <div className="ex-bot-viz-bound is-upper">
          <span className="ex-bot-viz-lbl">{T.strategyUpper}</span>
          <span className="ex-bot-viz-val font-mono">{formatNum(upperPrice)}</span>
          <span className="ex-bot-viz-pct font-mono">
            {upperDiffPct >= 0 ? `+${upperDiffPct.toFixed(1)}%` : `${upperDiffPct.toFixed(1)}%`}
          </span>
        </div>
      </div>

      {/* 视觉刻度轨 */}
      <div className="ex-bot-track-container">
        <div className="ex-bot-track">
          {/* 网格刻度线体现套利密度 */}
          {gridLines.map((pct, idx) => (
            <div key={idx} className="ex-bot-grid-tick" style={{ left: `${pct}%` }} />
          ))}

          {/* 当前市价位置游标 */}
          <div
            className={`ex-bot-pin ${isBelow ? 'is-left' : isAbove ? 'is-right' : 'is-mid'}`}
            style={{ left: `${clampedPos}%` }}
            title={`${T.colPrice}: ${formatNum(cur)} ${T.creditUnit} (${clampedPos.toFixed(1)}%)`}
          >
            <div className="ex-bot-pin-line" />
            <div className="ex-bot-pin-head" />
          </div>
        </div>
      </div>

      {/* 底部指标概览 */}
      <div className="ex-bot-viz-foot">
        <span className="ex-bot-stat-pill">
          {T.botDensity}: <b className="font-mono">{validGrids} {isEn() ? 'grids' : '格'}</b>
        </span>
        <span className="ex-bot-stat-pill">
          {T.botStepDiff}: <b className="font-mono">{formatNum(stepPrice)} {T.creditUnit}</b>
        </span>
      </div>
    </div>
  )
}

function StrategyCardItem({
  spec,
  currentPrice,
  onToggle,
  onDelete,
}: {
  spec: StrategySpec
  currentPrice: number
  onToggle: (spec: StrategySpec) => void
  onDelete: (spec: StrategySpec) => void
}) {
  const [confirmStop, setConfirmStop] = useState(false)
  const p = spec.params

  useEffect(() => {
    if (!confirmStop) return
    const timer = setTimeout(() => setConfirmStop(false), 3500)
    return () => clearTimeout(timer)
  }, [confirmStop])

  const isGrid = spec.template === 'grid'
  const isDca = spec.template === 'dca'
  const isTp = spec.template === 'trailing_tp'

  const qty = Number(p.qty ?? 100)
  const basePrice = Number(p.basePrice ?? currentPrice)
  const lowerPct = Number(p.lowerPct ?? -6)
  const upperPct = Number(p.upperPct ?? 6)
  const lowerPrice = Number(p.lowerPrice ?? (basePrice * (1 + lowerPct / 100)))
  const upperPrice = Number(p.upperPrice ?? (basePrice * (1 + upperPct / 100)))


  return (
    <div className={`ex-bot-card${spec.enabled ? ' is-active' : ' is-idle'}`}>
      <div className="ex-bot-card-top">
        <div className="ex-bot-status-group">
          <span className={`ex-bot-pulse-dot ${spec.enabled ? 'is-running' : 'is-paused'}`} />
          <span className="ex-bot-status-text">
            {spec.enabled ? T.strategyEnabled : T.strategyDisabled}
          </span>
          <span className="ex-bot-badge-tag">{templateLabel(spec.template)}</span>
        </div>

        <div className="ex-bot-card-actions">
          <button
            type="button"
            className={`ex-bot-action-btn ${spec.enabled ? 'is-pause' : 'is-resume'}`}
            onClick={() => onToggle(spec)}
            title={spec.enabled ? T.strategyPauseAction : T.strategyResumeAction}
          >
            {spec.enabled ? (
              <>
                <Pause size={12} /> {T.strategyPauseAction}
              </>
            ) : (
              <>
                <Play size={12} /> {T.strategyResumeAction}
              </>
            )}
          </button>

          <button
            type="button"
            className={`ex-bot-action-btn is-stop${confirmStop ? ' is-confirming' : ''}`}
            onClick={() => {
              if (confirmStop) {
                onDelete(spec)
                setConfirmStop(false)
              } else {
                setConfirmStop(true)
              }
            }}
            title={confirmStop ? T.strategyStopConfirm : T.strategyStopAction}
          >
            {confirmStop ? (
              <>
                <WarningAlt size={12} /> {T.strategyStopConfirm}
              </>
            ) : (
              <>
                <TrashCan size={12} /> {T.strategyStopAction}
              </>
            )}
          </button>
        </div>
      </div>

      {/* 核心指标展示（全量等宽字体） */}
      <div className="ex-bot-card-metrics">
        {isGrid ? (
          <>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{T.botPriceRange}</span>
              <span className="ex-bot-metric-val font-mono">
                {formatNum(lowerPrice)} ~ {formatNum(upperPrice)}
              </span>
            </div>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{isEn() ? T.strategyQty : isGrid ? tr('ui.stockReports.045') : tr('ui.stockReports.044')}</span>
              <span className="ex-bot-metric-val font-mono">{amount(qty)} {T.sharesSuffix}</span>
            </div>
          </>
        ) : null}

        {isDca ? (
          <>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{T.strategyAmount}</span>
              <span className="ex-bot-metric-val font-mono">{amount(Number(p.amount ?? 0))} {T.creditUnit}</span>
            </div>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{T.strategyInterval}</span>
              <span className="ex-bot-metric-val font-mono">{Math.round(Number(p.intervalSec ?? 0))} {isEn() ? 's' : '秒'}</span>
            </div>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{T.botStatus}</span>
              <span className="ex-bot-metric-val font-mono">{spec.enabled ? T.strategyEnabled : T.strategyDisabled}</span>
            </div>
          </>
        ) : null}

        {isTp ? (
          <>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{isEn() ? T.strategyActivate : tr('ui.stockReports.042')}</span>
              <span className="ex-bot-metric-val font-mono">+{Number(p.activatePct ?? 0)}%</span>
            </div>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{isEn() ? T.strategyTrail : tr('ui.stockReports.043')}</span>
              <span className="ex-bot-metric-val font-mono">{Number(p.trailPct ?? 0)}%</span>
            </div>
            <div className="ex-bot-metric-col">
              <span className="ex-bot-metric-lbl">{isEn() ? T.strategyQty : isGrid ? tr('ui.stockReports.045') : tr('ui.stockReports.044')}</span>
              <span className="ex-bot-metric-val font-mono">{amount(qty)} {T.sharesSuffix}</span>
            </div>
          </>
        ) : null}
      </div>
      <StrategyRunLog spec={spec} />
    </div>
  )
}

export function BotPanel({
  client,
  snap,
  code,
  onToast,
  alwaysOpen = false,
}: BotPanelProps) {
  const uniquePrefix = useId()
  const [open, setOpen] = useState(alwaysOpen)
  const [template, setTemplate] = useState<BotTemplate>('grid')
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    let alive = true
    let loading = false
    const pull = (): void => {
      if (loading || document.hidden) return
      loading = true
      void client.listStrategies()
        .then(() => { if (alive) setLoadFailed(false) })
        .catch(() => { if (alive) setLoadFailed(true) })
        .finally(() => { loading = false })
    }
    pull()
    const timer = window.setInterval(pull, 10_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [client])

  const stock = snap.stocks.find((s) => s.code === code)
  const currentPrice = stock?.price ?? 0
  const disabled = !stock || !!stock.halted || currentPrice <= 0
  const availableCash = snap.account?.cash ?? 0

  const [lowerPriceText, setLowerPriceText] = useState(() => String(Math.round(currentPrice * 0.94)))
  const [upperPriceText, setUpperPriceText] = useState(() => String(Math.round(currentPrice * 1.06)))
  const [gridsText, setGridsText] = useState('6')
  const [qtyText, setQtyText] = useState('100')

  const [dcaAmountText, setDcaAmountText] = useState('50000')
  const [dcaIntervalText, setDcaIntervalText] = useState('20')

  const [tpActivateText, setTpActivateText] = useState('5')
  const [tpTrailText, setTpTrailText] = useState('2')
  const [tpQtyText, setTpQtyText] = useState('100')

  const [touched, setTouched] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!touched.lowerPrice && !touched.upperPrice && currentPrice > 0) {
      setLowerPriceText(String(Math.round(currentPrice * 0.94)))
      setUpperPriceText(String(Math.round(currentPrice * 1.06)))
    }
  }, [code, currentPrice, touched.lowerPrice, touched.upperPrice])

  const markTouched = (field: string) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  const numLower = Number(lowerPriceText)
  const numUpper = Number(upperPriceText)
  const numGrids = Number(gridsText)
  const numQty = Number(qtyText)

  const singleGridAmount = (currentPrice > 0 ? currentPrice : numLower) * numQty
  const maxQty = client.maxOrderQty ?? 10_000_000

  const errors = useMemo(() => {
    const errs: Record<string, string> = {}
    if (template === 'grid') {
      if (!Number.isInteger(numLower) || numLower <= 0) {
        errs.lowerPrice = T.botGridErrLower
      }
      if (!Number.isInteger(numUpper) || numUpper <= 0) {
        errs.upperPrice = T.botGridErrUpper
      } else if (Number.isFinite(numLower) && numUpper <= numLower) {
        errs.upperPrice = T.botGridErrUpperGtLower
      }
      if (!Number.isInteger(numGrids) || numGrids < 2 || numGrids > 50) {
        errs.grids = T.botGridErrGrids
      }
      if (!Number.isInteger(numQty) || numQty < 1) {
        errs.qty = T.botGridErrQty
      }
      if (numLower > 1_000_000_000) errs.lowerPrice = tr('ui.stockReports.048')
      if (numUpper > 1_000_000_000) errs.upperPrice = tr('ui.stockReports.048')
      if (numQty > maxQty) errs.qty = tr('ui.stockReports.046', { p1: formatNum(maxQty) })
      if (singleGridAmount > availableCash) {
        errs.cash = tr('ui.exchange.025')
      }
    } else if (template === 'dca') {
      const amt = Number(dcaAmountText)
      const intv = Number(dcaIntervalText)
      if (!Number.isInteger(amt) || amt <= 0) {
        errs.dcaAmount = T.botDcaErrAmount
      } else if (amt > 1_000_000_000_000) {
        errs.dcaAmount = tr('ui.stockReports.049')
      } else if (amt > availableCash) {
        errs.dcaAmount = isEn() ? `DCA amount exceeds available cash (${formatNum(availableCash)} Credits)` : tr('ui.stockReports.030', { p1: formatNum(availableCash) })
      }
      if (!Number.isInteger(intv) || intv < 3 || intv > 31_536_000) {
        errs.dcaInterval = tr('ui.stockReports.047')
      }
    } else {
      const act = Number(tpActivateText)
      const trail = Number(tpTrailText)
      const q = Number(tpQtyText)
      if (!Number.isFinite(act) || act <= 0) {
        errs.tpActivate = T.botTpErrActivate
      }
      if (act > 10_000) errs.tpActivate = tr('ui.stockReports.050')
      if (!Number.isFinite(trail) || trail <= 0 || trail >= 100) {
        errs.tpTrail = tr('ui.stockReports.051')
      } else if (Number.isFinite(act) && trail >= act) {
        errs.tpTrail = T.botTpErrTrailLt
      }
      if (!Number.isInteger(q) || q < 1) {
        errs.tpQty = T.botTpErrQty
      } else if (q > maxQty) {
        errs.tpQty = tr('ui.stockReports.046', { p1: formatNum(maxQty) })
      }
    }
    return errs
  }, [
    template,
    numLower,
    numUpper,
    numGrids,
    numQty,
    singleGridAmount,
    maxQty,
    availableCash,
    dcaAmountText,
    dcaIntervalText,
    tpActivateText,
    tpTrailText,
    tpQtyText,
  ])

  const buildSpec = (): StrategySpec => {
    const params: Record<string, number> = {}
    if (template === 'grid') {
      const base = currentPrice > 0 ? currentPrice : (numLower + numUpper) / 2
      const lowerPct = ((numLower - base) / base) * 100
      const upperPct = ((numUpper - base) / base) * 100

      params.basePrice = Math.round(base)
      params.lowerPct = Number(lowerPct.toFixed(2))
      params.upperPct = Number(upperPct.toFixed(2))
      params.lowerPrice = numLower
      params.upperPrice = numUpper
      params.grids = numGrids
      params.qty = numQty
    } else if (template === 'dca') {
      params.amount = Number(dcaAmountText)
      params.intervalSec = Number(dcaIntervalText)
    } else {
      params.activatePct = Number(tpActivateText)
      params.trailPct = Number(tpTrailText)
      params.qty = Number(tpQtyText)
    }
    return { template, code, params, enabled: true }
  }

  const handleDeploy = (): void => {
    if (busy || disabled) return
    setTouched({
      lowerPrice: true,
      upperPrice: true,
      grids: true,
      qty: true,
      dcaAmount: true,
      dcaInterval: true,
      tpActivate: true,
      tpTrail: true,
      tpQty: true,
    })

    const errorKeys = Object.keys(errors)
    if (errorKeys.length > 0) {
      onToast(errors[errorKeys[0]], true)
      return
    }

    setBusy(true)
    void client
      .saveStrategy(buildSpec())
      .then(() => onToast(T.toastStrategySaved))
      .catch((err: unknown) => onToast(err instanceof Error ? err.message : String(err), true))
      .finally(() => setBusy(false))
  }

  const handleToggle = (spec: StrategySpec): void => {
    if (!spec.id || busy) return
    setBusy(true)
    void client
      .saveStrategy({ ...spec, enabled: !spec.enabled })
      .then(() => onToast(spec.enabled ? tr('ui.stockReports.033') : tr('ui.stockReports.034')))
      .catch((err: unknown) => onToast(err instanceof Error ? err.message : String(err), true))
      .finally(() => setBusy(false))
  }

  const handleDelete = (spec: StrategySpec): void => {
    if (!spec.id || busy) return
    setBusy(true)
    void client
      .deleteStrategy(spec.id)
      .then(() => onToast(T.toastStrategyDeleted))
      .catch((err: unknown) => onToast(err instanceof Error ? err.message : String(err), true))
      .finally(() => setBusy(false))
  }

  const strategies = snap.strategies.filter((s) => s.code === code)

  const deployButtonLabel = template === 'grid'
    ? isEn() ? T.strategyDeployGrid : tr('ui.stockReports.022')
    : template === 'dca'
    ? isEn() ? T.strategyDeployDca : tr('ui.stockReports.023')
    : isEn() ? T.strategyDeployTrailingTp : tr('ui.stockReports.024')
  const templateHint = template === 'grid' ? tr('ui.stockReports.019')
    : template === 'dca' ? tr('ui.stockReports.020') : tr('ui.stockReports.021')

  return (
    <section className={`ex-panel ex-auto ex-bot-panel${open ? ' is-open' : ''}`} aria-label={T.autoTradeTitle}>
      <button
        type="button"
        className="ex-auto-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="ex-auto-caret">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
        <span className="ex-panel-title">{T.autoTradeTitle}</span>
        <span className="ex-dim">{T.autoTradeHint}</span>
      </button>

      {open ? (
        <div className="ex-auto-body ex-bot-body">
          <p className="ex-dim">{isEn() ? tr('ui.exchange.010') : tr('ui.stockReports.018')}</p>
          {disabled && <p role="status" className="xr-warning">{tr('ui.stockReports.017')}</p>}
          {loadFailed && <p role="alert" className="xr-warning">{tr('ui.stockReports.035')}</p>}
          {/* 已运行的策略列表卡片 */}
          <div className="ex-bot-list">
            {strategies.length === 0 ? (
              !loadFailed && <div className="ex-empty">{T.autoTradeEmpty}</div>
            ) : (
              strategies.map((s) => (
                <StrategyCardItem
                  key={s.id}
                  spec={s}
                  currentPrice={currentPrice}
                  onToggle={handleToggle}
                  onDelete={handleDelete}
                />
              ))
            )}
          </div>

          {/* 新建策略表单 */}
          <div className="ex-bot-form-container">
            <div className="ex-bot-form-title-row">
              <h4 className="ex-subtitle">{T.strategyCreateTitle}</h4>
              <span className="ex-bot-cash-hint">
                {T.strategyAvailCash}: <b className="font-mono">{formatNum(availableCash)} {T.creditUnit}</b>
              </span>
            </div>

            {/* 模板切换 Tab */}
            <div className="ex-seg ex-seg-wide" role="tablist" aria-label={T.strategyCreateTitle}>
              {TEMPLATES.map((t) => (
                <button
                  type="button"
                  key={t.key}
                  role="tab"
                  aria-selected={template === t.key}
                  className={`ex-seg-btn${template === t.key ? ' is-on' : ''}`}
                  onClick={() => setTemplate(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <p className="xr-strategy-note" role="status">{templateHint}</p>

            {/* 网格策略表单与可视化 */}
            {template === 'grid' ? (
              <div className="ex-bot-grid-form">
                <div className="ex-form-grid">
                  <label className="ex-field" htmlFor={`${uniquePrefix}-lower`}>
                    <span className="ex-label">{T.strategyLower} ({T.creditUnit})</span>
                    <input
                      id={`${uniquePrefix}-lower`}
                      className={`ex-input ex-num${touched.lowerPrice && errors.lowerPrice ? ' has-error' : ''}`}
                      inputMode="decimal"
                      value={lowerPriceText}
                      onChange={(e) => setLowerPriceText(e.target.value)}
                      onBlur={() => markTouched('lowerPrice')}
                    />
                    {touched.lowerPrice && errors.lowerPrice ? (
                      <span className="ex-field-error">{errors.lowerPrice}</span>
                    ) : null}
                  </label>

                  <label className="ex-field" htmlFor={`${uniquePrefix}-upper`}>
                    <span className="ex-label">{T.strategyUpper} ({T.creditUnit})</span>
                    <input
                      id={`${uniquePrefix}-upper`}
                      className={`ex-input ex-num${touched.upperPrice && errors.upperPrice ? ' has-error' : ''}`}
                      inputMode="decimal"
                      value={upperPriceText}
                      onChange={(e) => setUpperPriceText(e.target.value)}
                      onBlur={() => markTouched('upperPrice')}
                    />
                    {touched.upperPrice && errors.upperPrice ? (
                      <span className="ex-field-error">{errors.upperPrice}</span>
                    ) : null}
                  </label>

                  <label className="ex-field" htmlFor={`${uniquePrefix}-grids`}>
                    <span className="ex-label">{T.strategyGrids} {isEn() ? '(2~50)' : '(2~50格)'}</span>
                    <input
                      id={`${uniquePrefix}-grids`}
                      className={`ex-input ex-num${touched.grids && errors.grids ? ' has-error' : ''}`}
                      inputMode="numeric"
                      value={gridsText}
                      onChange={(e) => setGridsText(e.target.value)}
                      onBlur={() => markTouched('grids')}
                    />
                    {touched.grids && errors.grids ? (
                      <span className="ex-field-error">{errors.grids}</span>
                    ) : null}
                  </label>

                  <label className="ex-field" htmlFor={`${uniquePrefix}-qty`}>
                    <span className="ex-label">{isEn() ? T.strategyQty : tr('ui.stockReports.045')}</span>
                    <input
                      id={`${uniquePrefix}-qty`}
                      className={`ex-input ex-num${touched.qty && errors.qty ? ' has-error' : ''}`}
                      inputMode="numeric"
                      value={qtyText}
                      onChange={(e) => setQtyText(e.target.value)}
                      onBlur={() => markTouched('qty')}
                    />
                    {touched.qty && errors.qty ? (
                      <span className="ex-field-error">{errors.qty}</span>
                    ) : null}
                  </label>
                </div>

                {/* 网格资金与投资预估前置提示 */}
                <div className={`ex-bot-fund-info${errors.cash ? ' is-error' : ''}`}>
                  <div className="ex-bot-fund-row">
                    <span className="ex-dim"><Information size={12} /> {tr('ui.stockReports.028')}</span>
                    <span className={`font-mono${errors.cash ? ' is-cash-overflow' : ''}`}>
                      {Number.isSafeInteger(singleGridAmount) && singleGridAmount > 0 ? formatNum(singleGridAmount) : '—'} {T.creditUnit}
                    </span>
                  </div>
                  <p className="xr-strategy-note">{tr('ui.stockReports.029')}</p>
                  {errors.cash ? <div className="ex-field-error">{errors.cash}</div> : null}
                </div>

                {/* 网格区间与市价位置可视化微型进度条 */}
                <GridVisualizer
                  lowerPrice={numLower}
                  upperPrice={numUpper}
                  currentPrice={currentPrice}
                  grids={numGrids}
                />
              </div>
            ) : null}

            {/* 定投策略表单 */}
            {template === 'dca' ? (
              <div className="ex-form-grid">
                <label className="ex-field" htmlFor={`${uniquePrefix}-dca-amt`}>
                  <span className="ex-label">{T.strategyAmount} ({T.creditUnit})</span>
                  <input
                    id={`${uniquePrefix}-dca-amt`}
                    className={`ex-input ex-num${touched.dcaAmount && errors.dcaAmount ? ' has-error' : ''}`}
                    inputMode="decimal"
                    value={dcaAmountText}
                    onChange={(e) => setDcaAmountText(e.target.value)}
                    onBlur={() => markTouched('dcaAmount')}
                  />
                  {touched.dcaAmount && errors.dcaAmount ? (
                    <span className="ex-field-error">{errors.dcaAmount}</span>
                  ) : null}
                </label>

                <label className="ex-field" htmlFor={`${uniquePrefix}-dca-int`}>
                  <span className="ex-label">{T.strategyInterval} {isEn() ? '(≥3s)' : '(≥3秒)'}</span>
                  <input
                    id={`${uniquePrefix}-dca-int`}
                    className={`ex-input ex-num${touched.dcaInterval && errors.dcaInterval ? ' has-error' : ''}`}
                    inputMode="numeric"
                    value={dcaIntervalText}
                    onChange={(e) => setDcaIntervalText(e.target.value)}
                    onBlur={() => markTouched('dcaInterval')}
                  />
                  {touched.dcaInterval && errors.dcaInterval ? (
                    <span className="ex-field-error">{errors.dcaInterval}</span>
                  ) : null}
                </label>
              </div>
            ) : null}

            {/* 移动止盈策略表单 */}
            {template === 'trailing_tp' ? (
              <div className="ex-form-grid">
                <label className="ex-field" htmlFor={`${uniquePrefix}-tp-act`}>
                  <span className="ex-label">{isEn() ? T.strategyActivate : tr('ui.stockReports.042') + ' (%)'}</span>
                  <input
                    id={`${uniquePrefix}-tp-act`}
                    className={`ex-input ex-num${touched.tpActivate && errors.tpActivate ? ' has-error' : ''}`}
                    inputMode="decimal"
                    value={tpActivateText}
                    onChange={(e) => setTpActivateText(e.target.value)}
                    onBlur={() => markTouched('tpActivate')}
                  />
                  {touched.tpActivate && errors.tpActivate ? (
                    <span className="ex-field-error">{errors.tpActivate}</span>
                  ) : null}
                </label>

                <label className="ex-field" htmlFor={`${uniquePrefix}-tp-tr`}>
                  <span className="ex-label">{isEn() ? T.strategyTrail : tr('ui.stockReports.043') + ' (%)'}</span>
                  <input
                    id={`${uniquePrefix}-tp-tr`}
                    className={`ex-input ex-num${touched.tpTrail && errors.tpTrail ? ' has-error' : ''}`}
                    inputMode="decimal"
                    value={tpTrailText}
                    onChange={(e) => setTpTrailText(e.target.value)}
                    onBlur={() => markTouched('tpTrail')}
                  />
                  {touched.tpTrail && errors.tpTrail ? (
                    <span className="ex-field-error">{errors.tpTrail}</span>
                  ) : null}
                </label>

                <label className="ex-field" htmlFor={`${uniquePrefix}-tp-qty`}>
                  <span className="ex-label">{isEn() ? T.strategyQty : tr('ui.stockReports.044')}</span>
                  <input
                    id={`${uniquePrefix}-tp-qty`}
                    className={`ex-input ex-num${touched.tpQty && errors.tpQty ? ' has-error' : ''}`}
                    inputMode="numeric"
                    value={tpQtyText}
                    onChange={(e) => setTpQtyText(e.target.value)}
                    onBlur={() => markTouched('tpQty')}
                  />
                  {touched.tpQty && errors.tpQty ? (
                    <span className="ex-field-error">{errors.tpQty}</span>
                  ) : null}
                </label>
              </div>
            ) : null}

            {/* 科技紫高光微光部署按钮 */}
            <button
              type="button"
              className="ex-primary ex-primary-small is-algo ex-bot-deploy-btn"
              onClick={handleDeploy}
              disabled={busy || disabled}
            >
              <Add size={14} /> {busy ? tr('ui.stockReports.032') : deployButtonLabel}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { ExchangeClient } from '../client'
import { ExchangeError } from '../errors'
import type { ToastFn } from '../../../pages/common'
import { amount, money } from '../format'
import { tr } from '../../../i18n/locale'
import { T, TF } from '../texts'
import { DEFAULT_CLOUD_SERVER, readCloudPreferences } from '../../cloud/preferences'
import { pendingTransferKey, readPendingTransfer, writePendingTransfer } from './pendingTransfer'
import { keepDialogFocus } from './keepDialogFocus'
import './cashierEntry.css'

export type CashierMode = 'deposit' | 'withdraw'

export interface DepositIntent {
  amount: number
  onFunded?: () => void
}

export function transferAmount(input: string): number {
  const raw = input.trim()
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(raw)) return NaN
  const n = Number(raw.replaceAll(',', ''))
  return Number.isSafeInteger(n) && n > 0 ? n : NaN
}

const AMBIGUOUS_ERROR_CODES = new Set(['timeout', 'network_error', 'internal_error', 'malformed_response', 'server_error'])

function isAmbiguousFailure(err: unknown): boolean {
  return !(err instanceof ExchangeError) || AMBIGUOUS_ERROR_CODES.has(err.code)
}

const DEPOSIT_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1_000_000, label: T.cashierPreset1m },
  { value: 5_000_000, label: T.cashierPreset5m },
  { value: 10_000_000, label: T.cashierPreset10m },
  { value: 100_000_000, label: T.cashierPreset100m },
  { value: 1_000_000_000, label: T.cashierPreset1b },
]

type TransferRef = { current: { nonce: string; amount: number } | null }
type CashTransfers = { deposit: TransferRef; withdraw: TransferRef; writing: boolean }
const transfers = new WeakMap<ExchangeClient, CashTransfers>()

function transferStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function transferScope(): string {
  try {
    const prefs = readCloudPreferences()
    return `${prefs.server.trim() || DEFAULT_CLOUD_SERVER}|${prefs.session?.playerId ?? 'anon'}`
  } catch {
    return 'local|anon'
  }
}

function readStoredTransfer(kind: CashierMode): { nonce: string; amount: number } | null {
  const store = transferStorage()
  return store ? readPendingTransfer(store, pendingTransferKey(transferScope(), kind)) : null
}

function writeStoredTransfer(kind: CashierMode, value: { nonce: string; amount: number } | null): void {
  const store = transferStorage()
  if (store) writePendingTransfer(store, pendingTransferKey(transferScope(), kind), value)
}

function pendingCashTransfers(client: ExchangeClient): CashTransfers {
  const saved = transfers.get(client)
  if (saved) return saved
  const state: CashTransfers = {
    deposit: { current: readStoredTransfer('deposit') },
    withdraw: { current: readStoredTransfer('withdraw') },
    writing: false,
  }
  transfers.set(client, state)
  return state
}

export function Cashier({
  mode,
  intent,
  cash,
  client,
  localIsk,
  onLocalDelta,
  onToast,
  onClose,
  onRefresh,
}: {
  mode: CashierMode
  intent?: DepositIntent
  cash: number
  client: ExchangeClient
  localIsk: number
  onLocalDelta: (delta: number) => boolean
  onToast: ToastFn
  onClose: () => void
  onRefresh: () => void
}) {
  const pendingDeposit = pendingCashTransfers(client).deposit
  const pendingWithdraw = pendingCashTransfers(client).withdraw
  const transfer = mode === 'deposit' ? pendingDeposit : pendingWithdraw
  const [amountText, setAmountText] = useState(() =>
    String(transfer.current?.amount ?? (mode === 'deposit' ? intent?.amount : undefined) ?? ''),
  )
  const [retry, setRetry] = useState(() => transfer.current !== null)
  const submitting = useRef(false)
  const locked = () => submitting.current || pendingCashTransfers(client).writing
  const dismiss = () => { if (!locked()) closeRef.current() }
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (!submitting.current) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const input = inputRef.current
    const previous = document.activeElement
    if (!input) return
    if (input.disabled) input.closest('.ex-modal')?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
    else {
      input.focus()
      input.select()
    }
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  const value = transferAmount(amountText)
  const depositing = mode === 'deposit'
  const allCash = Math.floor(cash)
  const balance = Math.floor(depositing ? localIsk : cash)
  const invalid = !Number.isFinite(value)
  const exceeds = !retry && value > balance
  const valid = !invalid && !exceeds
  const presets = [
    { value: 10, label: '10' },
    { value: 10_000, label: money(10_000) },
    ...DEPOSIT_PRESETS,
  ].filter((preset) => preset.value <= balance)
  const walletAfter = Math.floor(localIsk) + (depositing ? -value : value)
  const exchangeAfter = allCash + (depositing ? value : -value)

  const putPending = (kind: CashierMode, next: { nonce: string; amount: number } | null): void => {
    const ref = kind === 'deposit' ? pendingDeposit : pendingWithdraw
    ref.current = next
    writeStoredTransfer(kind, next)
  }

  const submit = (): void => {
    if (busy || locked()) return
    if (!valid) return
    const pendingRef = mode === 'deposit' ? pendingDeposit : pendingWithdraw
    if (pendingRef.current !== null && pendingRef.current.amount !== value) {
      onToast(T.cashierPendingMismatch, true)
      return
    }
    submitting.current = true
    pendingCashTransfers(client).writing = true
    setBusy(true)
    const refresh = async (): Promise<void> => {
      await client.getAccount().catch(() => undefined)
      if (aliveRef.current) onRefresh()
    }
    void (async () => {
      try {
        if (mode === 'deposit') {
          const replay = pendingDeposit.current !== null
          if (!replay && !onLocalDelta(-value)) {
            onToast(T.cashierLocalInsufficient, true)
            return
          }
          const nonce = pendingDeposit.current?.nonce ?? crypto.randomUUID()
          if (!replay) putPending('deposit', { nonce, amount: value })
          try {
            const result = await client.deposit(value, nonce)
            putPending('deposit', null)
            onToast(TF.cashierDepositDone(amount(result.applied)))
          } catch (err) {
            if (isAmbiguousFailure(err)) {
              onToast(T.cashierDepositPending, true)
              return
            }
            const pending = pendingDeposit.current
            putPending('deposit', null)
            if (pending !== null) onLocalDelta(pending.amount)
            throw err
          }
        } else {
          const replay = pendingWithdraw.current !== null
          const nonce = pendingWithdraw.current?.nonce ?? crypto.randomUUID()
          if (!replay) putPending('withdraw', { nonce, amount: value })
          try {
            const result = await client.withdraw(value, nonce)
            const credited =
              Number.isFinite(result.amount) && result.amount > 0 ? onLocalDelta(result.amount) : false
            if (!credited) {
              onToast(T.cashierWithdrawLocalFail, true)
              return
            }
            putPending('withdraw', null)
            onToast(TF.cashierWithdrawDone(amount(result.amount)))
          } catch (err) {
            if (isAmbiguousFailure(err)) {
              onToast(T.cashierWithdrawPending, true)
              return
            }
            putPending('withdraw', null)
            throw err
          }
        }
        await refresh()
        if (aliveRef.current) {
          closeRef.current()
          if (depositing && intent && value >= intent.amount) intent.onFunded?.()
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : String(err), true)
      } finally {
        submitting.current = false
        pendingCashTransfers(client).writing = false
        if (aliveRef.current) {
          setRetry(transfer.current !== null)
          setBusy(false)
        }
      }
    })()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    keepDialogFocus(event)
    if (event.key !== 'Enter') return
    if (event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    submit()
  }

  const title = mode === 'deposit' ? T.cashierDepositTitle : T.cashierWithdrawTitle
  const hint = mode === 'deposit' ? T.cashierDepositHint : T.cashierWithdrawHint
  const confirmLabel = mode === 'deposit' ? T.cashierConfirmDeposit : T.cashierConfirmWithdraw

  return (
    <div
      className="ex-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={dismiss}
    >
      <div className="ex-modal ex-cashier" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <h4 className="ex-modal-title">{title}</h4>
        <p className="ex-modal-text">{hint}</p>
        <div className="ex-cashier-balances ex-num" aria-live="polite">
          <div>
            <span>{T.cashierLocalWallet}</span>
            <strong>{money(localIsk)}</strong>
            {valid && !retry && !busy && <small>{tr('ui.stockEntry.001', { p1: money(walletAfter) })}</small>}
          </div>
          <div>
            <span>{T.cashierExchangeCash}</span>
            <strong>{money(cash)}</strong>
            {valid && !retry && !busy && <small>{tr('ui.stockEntry.001', { p1: money(exchangeAfter) })}</small>}
          </div>
        </div>
        {retry && <p className="ex-cashier-warn is-warn" role="status">{mode === 'deposit' ? T.cashierDepositPending : T.cashierWithdrawPending}</p>}

        <div className="ex-field">
          <label className="ex-label" htmlFor="ex-cashier-amount">
            {T.cashierAmount}
          </label>
          <input
            id="ex-cashier-amount"
            ref={inputRef}
            className="ex-input ex-num"
            inputMode="numeric"
            maxLength={20}
            aria-invalid={!!amountText && !valid}
            aria-describedby="ex-cashier-message"
            placeholder="0"
            value={amountText}
            disabled={busy || retry}
            onChange={(e) => setAmountText(e.target.value)}
          />
          <div className="ex-quick-row">
            {mode === 'deposit' ? (
              <>
                {presets.map((preset) => (
                  <button
                    key={preset.value}
                    aria-pressed={value === preset.value}
                    type="button"
                    className="ex-mini-btn"
                    disabled={busy || retry}
                    onClick={() => setAmountText(String(preset.value))}
                  >
                    {preset.label}
                  </button>
                ))}
                {/* 「全部」：把本地钱包 ISK 全数入金（2026-11-16 船长令）；超过服务端单笔/日配额时由服务端拒绝并提示 */}
                <button
                  type="button"
                  className="ex-mini-btn is-accent"
                  disabled={busy || retry || localIsk < 1}
                  onClick={() => setAmountText(localIsk > 0 ? String(Math.floor(localIsk)) : '')}
                >
                  {T.cashierAll}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="ex-mini-btn"
                  disabled={busy || retry || allCash < 2}
                  onClick={() => setAmountText(allCash > 1 ? String(Math.floor(allCash * 0.5)) : '')}
                >
                  50%
                </button>
                <button
                  type="button"
                  className="ex-mini-btn is-accent"
                  disabled={busy || retry || allCash < 1}
                  onClick={() => setAmountText(allCash > 0 ? String(allCash) : '')}
                >
                  {T.cashierAll}
                </button>
              </>
            )}
          </div>
          <div id="ex-cashier-message" aria-live="polite">
            {exceeds ? (
              <div className="ex-cashier-warn is-warn">
                {depositing ? TF.cashierExceedLocalWallet(money(localIsk)) : TF.cashierExceedExchangeCash(money(cash))}
              </div>
            ) : amountText && invalid ? (
              <div className="ex-cashier-warn is-warn">{T.cashierInvalidAmount}</div>
            ) : depositing && intent && !retry ? (
              <span className="ex-dim">{tr('ui.stockEntry.002', { p1: money(intent.amount) })}</span>
            ) : null}
          </div>
        </div>

        <div className="ex-modal-actions">
          <button type="button" className="ex-mini-btn" disabled={busy} onClick={dismiss}>
            {T.cashierCancel}
          </button>
          <button
            type="button"
            className={'ex-primary ex-primary-small ' + (mode === 'deposit' ? 'is-deposit' : 'is-withdraw')}
            data-sfx={mode === 'deposit' ? 'exchange-withdraw-confirm' : 'exchange-deposit-confirm'}
            disabled={busy || !valid}
            onClick={submit}
          >
            {busy ? T.cashierSubmitting : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

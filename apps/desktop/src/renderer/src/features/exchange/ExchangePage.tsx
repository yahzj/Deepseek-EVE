import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ExchangeDesk } from './trading/ExchangeDesk'
import type { PageProps } from '../../pages/common'
import type { MarginCallPayload } from './client'
import type { ExchangeClientBundle, ExchangeSourceInfo } from './factory'
import { createExchangeClient } from './factory'
import { CLOUD_SESSION_CHANGE_EVENT } from '../cloud/preferences'
import { amount } from './format'
import { T, TF } from './texts'
import { Cashier, type CashierMode, type DepositIntent } from './components/Cashier'
import { getExchangeSelectedCode, setExchangeSelectedCode, subscribeExchangeSelectedCode } from './selectedCode'
import { setCrtBusy } from '../../ui/crtEffect'
import { useExchangeMotion } from './useExchangeMotion'
import './exchange.css'
import './trading/exchangeDesk.css'
import './components/companyReports.css'
import './exchangeMotion.css'
import './exchangeModern.css'

export function ExchangePage({ engine, onToast, onOpenSettings }: PageProps) {
  useEffect(() => {
    setCrtBusy('exchange', true)
    return () => setCrtBusy('exchange', false)
  }, [])
  const [authTick, bumpAuth] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const onChange = (): void => bumpAuth()
    window.addEventListener(CLOUD_SESSION_CHANGE_EVENT, onChange)
    return () => window.removeEventListener(CLOUD_SESSION_CHANGE_EVENT, onChange)
  }, [])
  const bundle = useMemo(() => createExchangeClient(), [authTick])
  if (bundle.error) return <ExchangeGuide bundle={bundle} />
  return (
    <ExchangeBody
      key={authTick}
      bundle={bundle}
      engine={engine}
      onToast={onToast}
      onOpenSettings={onOpenSettings}
    />
  )
}

function SourceBadge({ source }: { source: ExchangeSourceInfo }) {
  const guest = source.auth === 'guest'
  return (
    <span
      className={`ex-source-badge${guest ? ' is-guest' : ' is-server'}`}
      title={`${T.sourceBadgeHint}：${source.serverUrl}`}
    >
      {guest ? T.sourceGuest : T.sourceAccount}
    </span>
  )
}

function ExchangeGuide({ bundle }: { bundle: ExchangeClientBundle }) {
  return (
    <div className="page-stack page-fill ex-page ex-guide-page">
      <header className="ex-topbar">
        <div className="ex-title">
          <h2 className="ex-title-text">{T.simpleTopTitle}</h2>
        </div>
        <div className="ex-top-actions">
          <SourceBadge source={bundle.source} />
        </div>
      </header>
      <section className="ex-panel ex-guide" aria-label={T.guideTitle}>
        <h3 className="ex-guide-title">{T.guideTitle}</h3>
        <p className="ex-guide-text">{bundle.error?.message}</p>
        <p className="ex-guide-hint">{T.guideHint}</p>
      </section>
    </div>
  )
}

function ExchangeBody({
  bundle,
  engine,
  onToast,
  onOpenSettings,
}: {
  bundle: ExchangeClientBundle
  engine: PageProps['engine']
  onToast: PageProps['onToast']
  onOpenSettings?: PageProps['onOpenSettings']
}) {
  const page = useExchangeMotion()
  const client = bundle.client
  const guest = bundle.source.auth === 'guest'
  const requireLogin = (): void => {
    onToast(T.guestNeedLogin, true)
    onOpenSettings?.('account')
  }
  const [tick, bump] = useReducer((n: number) => n + 1, 0)
  const [code, setCode] = useState(getExchangeSelectedCode)
  const codeRef = useRef(code)
  codeRef.current = code
  useEffect(() => subscribeExchangeSelectedCode(setCode), [])
  const [cashier, setCashier] = useState<{ mode: CashierMode; intent?: DepositIntent } | null>(null)

  const toastRef = useRef(onToast)
  toastRef.current = onToast

  useEffect(() => {
    const stopTick = client.onTick(bump)
    const stopMargin = client.on('margin_call', (payload) => {
      const call = payload as MarginCallPayload
      const side = call.side === 'long' ? T.posSideLong : T.posSideShort
      toastRef.current(TF.marginCalled(call.code, side, amount(call.qty)), true)
    })
    const stopError = client.on('error', (payload) => {
      toastRef.current(TF.dataLoadFailed(payload instanceof Error ? payload.message : String(payload)), true)
      window.setTimeout(() => client.retryBootstrap?.(), 1200)
    })
    const watchdog = window.setInterval(() => {
      if (client.getSnapshot(codeRef.current).stocks.length === 0) client.retryBootstrap?.()
    }, 3000)
    const marketRefresh = window.setInterval(() => {
      void client.refreshMarketData?.(codeRef.current)
    }, 10_000)
    client.start()
    return () => {
      window.clearInterval(watchdog)
      window.clearInterval(marketRefresh)
      stopTick()
      stopMargin()
      stopError()
      client.stop()
    }
  }, [client])

  const snap = useMemo(() => ({ ...client.getSnapshot(code), tick }), [client, code, tick])

  const refresh = useCallback(() => {
    void Promise.allSettled([
      client.getAccount(),
      client.getOrders(),
      client.refreshMarketData?.(codeRef.current),
    ]).then(bump)
  }, [client])

  const selectCode = useCallback((next: string) => {
    setExchangeSelectedCode(next)
    setCode(next)
  }, [])

  useEffect(() => {
    if (!snap.stocks.length) return
    if (!snap.stocks.some((stock) => stock.code === code)) selectCode(snap.stocks[0]!.code)
    else client.ensureSymbolData?.(code)
  }, [client, code, snap.stocks.length, selectCode])

  return (
    <div ref={page} className="page-stack page-fill ex-page pvs-page">
      <ExchangeDesk
        client={client}
        snap={snap}
        code={code}
        guest={guest}
        onToast={onToast}
        onRefresh={refresh}
        onSelectCode={selectCode}
        onRequireLogin={requireLogin}
        cashierOpen={cashier !== null}
        openCashier={(mode, intent) => (guest ? requireLogin() : setCashier({ mode, intent }))}
      />
      {cashier !== null ? (
        <Cashier
          mode={cashier.mode}
          intent={cashier.intent}
          cash={snap.account.cash}
          client={client}
          localIsk={engine.state.wallet.isk}
          onLocalDelta={(delta) => engine.exchangeWalletDelta(delta)}
          onToast={onToast}
          onClose={() => setCashier(null)}
          onRefresh={refresh}
        />
      ) : null}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Analytics, Book, Portfolio, Wallet } from '@carbon/icons-react'
import { tr } from '../../../i18n/locale'
import { EXCH_PREF, EXCHANGE_PREF_EVENT, readExchangeChoice, writeExchangePref } from '../viewPrefs'
import { useExchangeIndicator } from '../useExchangeMotion'
import { BondCard } from '../components/BondCard'
import { FundCard } from '../components/FundCard'
import { CompanyPanel } from '../components/CompanyPanel'
import { ProExchange } from '../components/ProExchange'
import { RoundBadge } from '../components/RoundBadge'
import { NewsTicker } from '../components/NewsTicker'
import { AutoTrade } from '../components/AutoTrade'
import { DuelArena } from '../duel/DuelArena'
import type { DepositIntent } from '../components/Cashier'
import { DuelBotPanel } from '../duel/DuelBotPanel'
import { sharesOf } from '../duel/duelModel'
import { StockProTour, StockWelcome } from '../components/StockOnboarding'
import {
  markOnboardingSeen,
  proTourDue,
  readOnboardingSeen,
  welcomeTourDue,
  type OnboardingKind,
  type OnboardingSeen,
} from '../onboarding'
import { Issuance } from './Issuance'
import { Lending } from './Lending'
import { Contracts } from './Contracts'
import { ExchangeHelp } from './ExchangeHelp'
import { Spot, Journal } from './Spot'
import { type MarketPage, type MarketProps, type Issue, fmt, useMarketResource } from './market'
import { type PoolQuote, validPool } from './poolModel'

type Props = Omit<MarketProps, 'onDeposit' | 'onArena' | 'go'> & {
  openCashier: (mode: 'deposit' | 'withdraw', intent?: DepositIntent) => void
  cashierOpen: boolean
}
const names = () => ({
  spot: tr('ui.stockRebuild.002'),
  orders: tr('ui.stockRebuild.003'),
  ipo: tr('ui.stockRebuild.004'),
  lending: tr('ui.stockRebuild.005'),
  contracts: tr('ui.stockRebuild.006'),
  bot: tr('ui.stockRebuild.007'),
  auto: tr('ui.stockRebuild.008'),
  company: tr('ui.stockRebuild.009'),
  funds: tr('ui.stockRebuild.010'),
  legacy: tr('ui.stockRebuild.011'),
})
const keys = Object.keys(names()) as MarketPage[]
function startPage(): MarketPage {
  const wanted = readExchangeChoice(EXCH_PREF.proSide, [...keys, 'finance'] as const, 'spot')
  return wanted === 'finance' ? 'funds' : wanted
}
const readMode = () => readExchangeChoice(EXCH_PREF.viewMode, ['simple', 'pro'] as const, 'simple')

export function ExchangeDesk(props: Props) {
  const { client, snap, code, guest, openCashier, onSelectCode, onRequireLogin, onRefresh } = props
  const [mode, setMode] = useState(readMode)
  const [page, setPage] = useState<MarketPage>(startPage)
  const [help, setHelp] = useState(false)
  const [firstBuy, setFirstBuy] = useState(false)
  const [onboarding, setOnboarding] = useState<OnboardingKind | null>(null)
  const [seen, setSeen] = useState<OnboardingSeen>(() => readOnboardingSeen())
  const issue = useMarketResource<Issue>(client, '/ipo', true, 10000)
  const phase = issue.data?.phase ?? 'loading'
  const old = phase === 'disabled'
  const pool = useMarketResource<PoolQuote>(
    client,
    '/pool?code=' + encodeURIComponent(code),
    !old && phase === 'listed',
    6000,
  )
  const was = useRef<string>('')
  const labels = names()
  const pro = mode === 'pro'
  useEffect(() => {
    const jump = () => {
      setPage(startPage())
      setMode(readMode())
      setFirstBuy(false)
    }
    window.addEventListener(EXCHANGE_PREF_EVENT, jump)
    return () => window.removeEventListener(EXCHANGE_PREF_EVENT, jump)
  }, [])
  useEffect(() => {
    if (!issue.data?.enabled) return
    const id = issue.data.marketId + '/' + phase
    if (was.current === id) return
    was.current = id
    client.syncMarketId?.(id)
    onSelectCode(issue.data.code)
    onRefresh()
  }, [client, issue.data, phase, onRefresh, onSelectCode])
  const setView = (view: 'simple' | 'pro') => {
    setMode(view)
    writeExchangePref(EXCH_PREF.viewMode, view)
  }
  const go = (to: MarketPage) => {
    setView('pro')
    setPage(to)
    setFirstBuy(false)
    writeExchangePref(EXCH_PREF.proSide, to)
  }
  const onArena = () => setView('simple')
  const onBuy = (next: string) => {
    onSelectCode(next)
    go(phase === 'open' || phase === 'failed' ? 'ipo' : 'spot')
    setFirstBuy(true)
  }
  const canShowTour = !props.cashierOpen && !help
  const toursReady = !guest && !old && phase !== 'loading' && canShowTour
  useEffect(() => {
    if (!toursReady) return
    if (welcomeTourDue({ guest, ready: toursReady, seen: seen.welcome, active: onboarding !== null })) {
      setOnboarding('welcome')
      return
    }
    if (
      proTourDue({
        guest,
        ready: toursReady,
        listed: phase === 'listed',
        mode,
        seenWelcome: seen.welcome,
        idle: onboarding === null,
        seen: seen.pro,
      })
    ) {
      setOnboarding('pro')
    }
  }, [toursReady, guest, phase, mode, seen, onboarding])
  const finishOnboarding = () => {
    if (onboarding === null) return
    markOnboardingSeen(onboarding)
    setSeen((prev) => ({ ...prev, [onboarding]: true }))
    setOnboarding(null)
  }
  const onboardingBuy = () => {
    finishOnboarding()
    go(phase === 'open' || phase === 'failed' ? 'ipo' : 'spot')
  }
  const onboardingDeposit = () => {
    finishOnboarding()
    openCashier('deposit')
  }
  const onboardingArena = () => {
    finishOnboarding()
    onArena()
  }
  const onboardingGoSpot = () => {
    finishOnboarding()
    go(phase === 'listed' ? 'spot' : 'ipo')
  }
  const replayWelcome = () => {
    setHelp(false)
    setOnboarding('welcome')
  }
  const replayProTour = () => {
    setHelp(false)
    if (mode !== 'pro') go('spot')
    setOnboarding('pro')
  }
  const shared: MarketProps = {
    ...props,
    onDeposit: () => openCashier('deposit'),
    go,
    onArena,
    pool: validPool(pool.data) ? pool.data : undefined,
    poolFailure: pool.failure,
    refreshPool: pool.refresh,
  }
  const arena = {
    ...shared,
    onBot: () => go('bot'),
    onTopUp: (amount: number, onFunded?: () => void) => openCashier('deposit', { amount, onFunded }),
    onOrders: () => go('orders'),
    onBuy,
    ipoPhase: phase as Issue['phase'] | 'loading',
    myBid: issue.data?.myBid,
    offer: issue.data,
  }
  const tabs = keys.filter((k) => (old ? !['bot', 'ipo', 'lending', 'contracts'].includes(k) : k !== 'legacy'))
  const selected =
    !old && (phase === 'open' || phase === 'failed') && ['spot', 'lending', 'contracts', 'auto'].includes(page)
      ? 'ipo'
      : !tabs.includes(page)
        ? 'spot'
        : page
  const modeBar = useExchangeIndicator(mode)
  const tabsBar = useExchangeIndicator(pro ? selected : '')
  const login = (
    <div className="pvs-empty">
      <Wallet size={28} />
      <h3>{tr('ui.stockRebuild.012')}</h3>
      <button type="button" className="pvs-btn is-primary" onClick={onRequireLogin}>
        {tr('ui.stockRebuild.013')}
      </button>
    </div>
  )
  const unavailable = (
    <div className="pvs-empty" role="status">
      <Portfolio size={32} />
      <h3>
        {old ? tr('ui.stockRebuild.014') : issue.failure ? tr('ui.stockRebuild.015') : tr('ui.stockRebuild.016')}
      </h3>
      <span>{old ? tr('ui.stockRebuild.017') : issue.failure}</span>
      <div className="pvs-actions">
        {old && (
          <button type="button" className="pvs-btn is-primary" onClick={() => go('spot')}>
            {tr('ui.stockRebuild.018')}
          </button>
        )}
        <button
          type="button"
          className="pvs-btn"
          onClick={() => {
            issue.refresh()
            client.retryBootstrap?.()
          }}
        >
          {tr('ui.stockRebuild.019')}
        </button>
      </div>
    </div>
  )
  function content() {
    if (!pro) return old || phase === 'loading' ? unavailable : <DuelArena {...arena} />
    if ((!issue.data && issue.failure) || phase === 'loading') return unavailable
    if (guest && !['spot', 'ipo', 'company'].includes(selected)) return login
    if (
      !old &&
      ['spot', 'ipo', 'lending', 'contracts', 'auto'].includes(selected) &&
      (selected === 'ipo' || phase !== 'listed')
    ) {
      return <Issuance {...shared} issue={issue} />
    }
    switch (selected) {
      case 'bot':
        return <DuelBotPanel {...arena} />
      case 'orders':
        return <Journal {...shared} />
      case 'contracts':
        return <Contracts {...shared} />
      case 'lending':
        return <Lending {...shared} />
      case 'auto':
        return (
          <div className="pvs-scroll ex-pro-dock-body">
            <AutoTrade client={client} snap={snap} code={code} onToast={props.onToast} alwaysOpen />
          </div>
        )
      case 'company':
        return (
          <div className="pvs-scroll ex-simple-companies">
            <CompanyPanel client={client} stocks={snap.stocks} />
          </div>
        )
      case 'funds':
        return (
          <div className="pvs-scroll pvs-funds">
            <BondCard client={client} snap={snap} onToast={props.onToast} onRefresh={onRefresh} />
            <FundCard client={client} snap={snap} onToast={props.onToast} onRefresh={onRefresh} />
          </div>
        )
      case 'legacy':
        return (
          <ProExchange
            client={client}
            snap={snap}
            code={code}
            pickedPrice={null}
            onSelectCode={onSelectCode}
            onPickPrice={() => go('spot')}
            onToast={props.onToast}
          />
        )
      default:
        return <Spot {...shared} key={code + String(firstBuy)} firstBuy={firstBuy} legacy={old} />
    }
  }
  return (
    <>
      <header className="pvs-bar">
        <div className="pvs-brand">
          <svg
            width="26"
            height="26"
            viewBox="0 0 30 30"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M4 9 15 3 26 9v12L15 27 4 21z M4 9l11 6 11-6M15 15v12M9 6l11 6v7l-5 3-6-3v-7L21 6" />
          </svg>
          <div className="pvs-brand-copy">
            <strong>{tr('ui.stockRebuild.020')}</strong>
            {pro && <span>{labels[selected]}</span>}
          </div>
        </div>
        <div
          ref={modeBar}
          className="app-subtabs pvs-switch pvs-mode"
          role="group"
          aria-label={tr('ui.stockRebuild.021')}
          data-tour="mode"
        >
          <button type="button" aria-pressed={!pro} onClick={onArena} data-tour="arena">
            <Portfolio size={16} />
            {tr('ui.stockRebuild.022')}
            {!pro && <span className="pvs-indicator" aria-hidden />}
          </button>
          <button type="button" aria-pressed={pro} onClick={() => setView('pro')}>
            <Analytics size={16} />
            {tr('ui.stockRebuild.023')}
            {pro && <span className="pvs-indicator" aria-hidden />}
          </button>
        </div>
        <span className="pvs-spacer" />
        {!guest && (
          <div className="pvs-account" data-tour="account">
            <span className="pvs-balance">
              <span>{tr('ui.stockRebuild.024')}</span>
              <b className="ex-num" title={fmt(snap.account.cash)}>{fmt(snap.account.cash)}</b>
            </span>
            <span className="pvs-balance is-frozen">
              <span>{tr('ui.stockRebuild.025')}</span>
              <b className="ex-num" title={fmt(snap.account.frozen)}>{fmt(snap.account.frozen)}</b>
            </span>
            <button
              type="button"
              className="pvs-btn is-deposit"
              data-sfx="exchange-withdraw"
              onClick={() => openCashier('deposit')}
            >
              {tr('ui.stockRebuild.026')}
            </button>
            <button
              type="button"
              className="pvs-btn is-withdraw"
              data-sfx="exchange-deposit"
              onClick={() => openCashier('withdraw')}
            >
              {tr('ui.stockRebuild.027')}
            </button>
          </div>
        )}
        {guest && (
          <button type="button" className="pvs-btn" onClick={onRequireLogin}>
            {tr('ui.stockRebuild.028')}
          </button>
        )}
        <button
          type="button"
          className="pvs-btn pvs-help-trigger"
          aria-label={tr('ui.stockRebuild.029')}
          title={tr('ui.stockRebuild.029')}
          data-tour="help"
          onClick={() => setHelp(true)}
        >
          <Book size={16} aria-hidden />
          <span>{tr('ui.stockRebuild.029')}</span>
        </button>
      </header>
      {pro && (
        <nav className="pvs-nav" aria-label={tr('ui.stockRebuild.023')}>
          <div ref={tabsBar} className="app-subtabs pvs-tabs" data-tour="tabs">
            {tabs.map((k) => (
              <button
                key={k}
                type="button"
                className={'app-subtab' + (selected === k ? ' is-active' : '')}
                aria-current={selected === k ? 'page' : undefined}
                onClick={() => go(k)}
              >
                {labels[k]}
                {selected === k && <span className="pvs-indicator" aria-hidden />}
                {k === 'orders' && snap.orders.length ? ' · ' + snap.orders.length : ''}
              </button>
            ))}
          </div>
          <RoundBadge client={client} onNewRound={onRefresh} onRefreshMarket={onRefresh} />
        </nav>
      )}
      {!pro && !old && phase !== 'loading' && (
        <div className="pvs-news-simple">
          <NewsTicker news={snap.news} agents={snap.agents} onSelectCode={onSelectCode} />
        </div>
      )}
      <div className={'pvs-stage' + (pro ? ' is-pro' : ' is-arena')}>{content()}</div>
      {help && (
        <ExchangeHelp
          onClose={() => setHelp(false)}
          pro={pro}
          onOnboarding={replayWelcome}
          onProTour={phase === 'listed' ? replayProTour : undefined}
          onPage={(to) => {
            setHelp(false)
            if (to === 'arena') onArena()
            else go(to)
          }}
        />
      )}
      {onboarding === 'welcome' && canShowTour && (
        <StockWelcome
          listed={phase === 'listed'}
          hasStock={sharesOf(snap, issue.data?.code ?? code).available >= 1}
          cash={snap.account.cash}
          smallAvailable={!!shared.pool?.tierMatching && !!shared.pool.tiers?.some((t) => t.credits === 10)}
          onClose={finishOnboarding}
          onDeposit={onboardingDeposit}
          onBuyStock={onboardingBuy}
          onArena={onboardingArena}
        />
      )}
      {onboarding === 'pro' && mode === 'pro' && canShowTour && (
        <StockProTour onDone={finishOnboarding} onGoSpot={onboardingGoSpot} />
      )}
    </>
  )
}

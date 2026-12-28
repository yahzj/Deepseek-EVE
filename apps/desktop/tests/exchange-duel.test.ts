import { afterAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReportDetail, strategyReminder } from '../src/renderer/src/features/exchange/duel/DuelReports'
import type { ExchangeSnapshot } from '../src/renderer/src/features/exchange/client'
import {
  botView,
  defaultLayout,
  elapsed,
  layoutValid,
  moveInsider,
  moveVote,
  recentDuelForm,
  replaySeats,
  natural,
  restoredStake,
  shareQuantity,
  score,
  seats,
  sharesOf,
  stopError,
  summarizeReports,
  validDuel,
  vote,
  votesLeft,
} from '../src/renderer/src/features/exchange/duel/duelModel'
import { chooseAction, stakeIssue } from '../src/renderer/src/features/exchange/duel/DuelControls'
import {
  acceptedStake,
  mayDropRetry,
  newManualReport,
} from '../src/renderer/src/features/exchange/duel/duelFeedback'
import { budgetForShares } from '../src/renderer/src/features/exchange/duel/QuickBuyStock'
import { wireDuelCommand } from '../src/renderer/src/features/exchange/duel/useDuel'
import type {
  BotConfig,
  DuelBot,
  DuelCommand,
  DuelEntry,
  DuelProps,
  DuelReport,
  DuelView,
  Layout,
  Votes,
} from '../src/renderer/src/features/exchange/duel/duelTypes'
import {
  formatShareUnits,
  parseShareUnits,
  shareUnitsText,
} from '../src/renderer/src/features/exchange/format'
import {
  type PoolQuote,
  budgetForUnits,
  quotePoolBuy,
  quotePoolSell,
  reportDelta,
  stakeUnits,
  validPool,
} from '../src/renderer/src/features/exchange/trading/poolModel'
import { duelJourney, offerJourney } from '../src/renderer/src/features/exchange/journey'

const bot: BotConfig = {
  ...defaultLayout,
  code: 'XJZG',
  qty: 2,
  lossLimit: 5,
  netLimit: 0,
  drawdownLimit: 0,
  streakLimit: 0,
  roundLimit: 5,
}
const sample: DuelReport = {
  id: 'r1',
  ts: 1234,
  code: 'XJZG',
  qty: 1,
  opponent: 'human',
  auto: false,
  name: 'A',
  mine: defaultLayout,
  theirs: { votes: [3, 1, 1], insider: 2 },
  seats: [-1, 1, 1],
  delta: 1,
}

function outcome(a: Layout, b: Layout) {
  const result: Votes = [0, 0, 0]
  for (const i of seats) {
    const l = a.votes[i] * 2 + Number(a.insider === i)
    const r = b.votes[i] * 2 + Number(b.insider === i)
    result[i] = Math.sign(l - r)
  }
  return result
}

describe('夺股战布票与复盘', () => {
  it('五票用尽时必须先减后加，不能出现负票', () => {
    expect(vote(defaultLayout, 0, 1)).toBe(defaultLayout)
    const first = vote(defaultLayout, 1, -1)
    expect(votesLeft(first)).toBe(1)
    expect(layoutValid(first)).toBe(false)
    expect(vote(first, 1, -1)).toBe(first)
    expect(vote(first, 2, 1).votes).toEqual([2, 0, 3])
    expect(defaultLayout.votes).toEqual([2, 1, 2])
  })
  it('平票由唯一内应决胜，双方派到同一席则相抵', () => {
    expect(outcome(sample.mine, sample.theirs)).toEqual([-1, 1, 1])
    const b = { ...sample.theirs, insider: 1 as const }
    expect(outcome(sample.mine, b)).toEqual([-1, 0, 1])
    expect(score([-1, 0, 1]).result).toBe(0)
  })
  it('穷举 3969 种对局，复盘建议必须真能改善结果', () => {
    const layouts: Layout[] = []
    for (let i = 0; i <= 5; i++)
      for (let j = 0; j <= 5 - i; j++)
        for (const insider of seats) layouts.push({ votes: [i, j, 5 - i - j], insider })
    let draws = 0
    let checked = 0
    const improvements = { lossToWin: 0, lossToDraw: 0, drawToWin: 0 }
    for (const mine of layouts)
      for (const theirs of layouts) {
        const results = outcome(mine, theirs)
        const now = score(results)
        if (!now.result) draws++
        const report = { ...sample, mine, theirs, seats: results, delta: now.result }
        const change = moveInsider(report)
        const best = Math.max(...seats.map((insider) => score(outcome({ ...mine, insider }, theirs)).result))
        expect(change?.result ?? now.result).toBe(best)
        if (change) {
          expect(score(outcome({ ...mine, insider: change.seat }, theirs)).result).toBe(change.result)
          checked++
        }
        expect(replaySeats(mine, theirs)).toEqual(results)
        const move = moveVote(report)
        let bestVote = now.result
        for (const candidate of layouts) {
          if (candidate.insider !== mine.insider) continue
          const distance = seats.reduce<number>((sum, i) => sum + Math.abs(candidate.votes[i] - mine.votes[i]), 0)
          if (distance === 2) bestVote = Math.max(bestVote, score(outcome(candidate, theirs)).result)
        }
        expect(move?.result ?? now.result).toBe(bestVote)
        if (move) {
          expect(move.result).toBeGreaterThan(now.result)
          expect(layoutValid(move.layout)).toBe(true)
          expect(move.layout.insider).toBe(mine.insider)
          expect(move.layout.votes.map((n, i) => n - mine.votes[i])).toEqual(
            seats.map((i) => Number(i === move.to) - Number(i === move.from)),
          )
          expect(move.after).toEqual(outcome(move.layout, theirs))
          expect(score(move.after).result).toBe(move.result)
          if (now.result === 0) improvements.drawToWin++
          else if (move.result === 1) improvements.lossToWin++
          else improvements.lossToDraw++
        }
      }
    expect(layouts).toHaveLength(63)
    expect(draws).toBe(1239)
    expect(checked).toBeGreaterThan(0)
    expect(improvements).toEqual({ lossToWin: 654, lossToDraw: 456, drawToWin: 1074 })
  })
  it('优先从仍能守住的席位挪票，保持战报、押股和内应不变', () => {
    const loss: DuelReport = {
      ...sample, theirs: { votes: [3, 2, 0], insider: 2 }, seats: [-1, -1, 1], delta: -200004000, units: 200004000,
    }
    const original = JSON.stringify(loss)
    expect(moveVote(loss)).toEqual({
      from: 2, to: 1, layout: { votes: [2, 2, 1], insider: 1 }, after: [-1, 1, 1], result: 1,
    })
    expect(moveInsider(loss)).toBeUndefined()
    expect(summarizeReports([loss], loss.code).opportunities).toEqual([loss])
    const onTry = vi.fn()
    const render = (step: number) => renderToStaticMarkup(createElement(ReportDetail, { report: loss, step, onTry }))
    expect(render(3)).not.toContain('试试这套布阵')
    expect(render(4)).toContain('这局能赢')
    expect(render(4)).toContain('试试这套布阵')
    expect(renderToStaticMarkup(createElement(ReportDetail, { report: loss }))).not.toContain('试试这套布阵')
    expect(onTry).not.toHaveBeenCalled()
    expect(JSON.stringify(loss)).toBe(original)
  })
  it('复盘区分仅能扳平、无解和内应破平', () => {
    const render = (report: DuelReport) => renderToStaticMarkup(createElement(ReportDetail, { report }))
    const loss: DuelReport = { ...sample, theirs: { votes: [3, 2, 0], insider: 1 }, seats: [-1, -1, 1], delta: -1 }
    expect(render(loss)).toContain('这局能扳平')
    expect(render({ ...loss, mine: { votes: [0, 0, 5], insider: 0 }, theirs: defaultLayout })).toContain('无法改善')
    expect(render(sample)).toContain('内应破平')
    expect(render(sample)).toContain('你拿下了研发部和商会')
    expect(render(sample)).not.toContain('挪 1 票')
  })
  it('只统计当前股票最新连续手动战报，重复回执不累计，平局截断连败', () => {
    const lost = { ...sample, delta: -1 }
    const prev = { ...lost, id: 'prev' }
    const draw = { ...lost, id: 'tie', delta: 0 }
    expect(recentDuelForm([], sample.code)).toMatchObject({ losses: 0 })
    expect(recentDuelForm([lost, lost], sample.code)).toEqual({ losses: 1, repeatedLayout: undefined })
    expect(recentDuelForm([lost, lost, prev, draw, { ...lost, id: 'old' }], sample.code))
      .toEqual({ losses: 2, repeatedLayout: defaultLayout })
    expect(strategyReminder([lost, prev], sample.code, defaultLayout)).toContain('最近 2 局都输了')
    expect(strategyReminder([lost, prev], sample.code, defaultLayout)).toContain('连用了两局')
    expect(strategyReminder([lost, prev], sample.code, { ...defaultLayout, insider: 0 })).not.toContain('连用了两局')
    expect(strategyReminder([lost], sample.code, defaultLayout)).toBe('')
    expect(recentDuelForm([draw, lost, prev], sample.code)).toEqual({ losses: 0, repeatedLayout: defaultLayout })
    expect(recentDuelForm([lost, { ...prev, mine: { ...defaultLayout, insider: 2 } }], sample.code))
      .toEqual({ losses: 2, repeatedLayout: undefined })
    for (const boundary of [{ ...draw, code: 'OTHER' }, { ...draw, auto: true }]) {
      expect(recentDuelForm([lost, boundary, prev], sample.code)).toEqual({ losses: 1, repeatedLayout: undefined })
    }
  })
  it('按服务端时间显示等待秒数，不受负时差影响', () => {
    expect(elapsed(-1234)).toBe('00:00')
    expect(elapsed(59999)).toBe('00:59')
    expect(elapsed(60000)).toBe('01:00')
    expect(elapsed(3600000)).toBe('01:00:00')
  })
})

describe('手动参战音效与揭晓', () => {
  const entry: DuelEntry = { ...defaultLayout, qty: 1, code: sample.code }
  const idle: DuelView = { now: 1, queue: null, bot: null, reports: [] }
  const waiting: DuelView = {
    ...idle,
    now: 11,
    queue: { ...entry, auto: false, ticket: 'first', queuedAt: 10, aiAt: 60010 },
  }
  const settled: DuelView = { ...idle, now: 62000, reports: [sample] }
  it('普通报名和全押回执的音效互斥，按可押现股判断', () => {
    expect(acceptedStake(idle, waiting, entry, 10)).toBe('exchange-bet')
    expect(acceptedStake(idle, waiting, entry, 1)).toBe('exchange-allin')
    expect(acceptedStake(idle, settled, entry, 10)).toBe('exchange-bet')
    expect(acceptedStake(idle, settled, entry, 1)).toBe('exchange-allin')
  })
  it('无有效回执、重复请求、库存不足、队列内容不匹配都不会响', () => {
    expect(acceptedStake(undefined, waiting, entry, 10)).toBeNull()
    expect(acceptedStake(idle, idle, entry, 10)).toBeNull()
    expect(acceptedStake(waiting, waiting, entry, 10)).toBeNull()
    expect(acceptedStake(idle, waiting, entry, 0)).toBeNull()
    expect(acceptedStake(idle, waiting, { ...entry, qty: 5 }, 10)).toBeNull()
    expect(acceptedStake(idle, waiting, { ...entry, insider: 2 }, 10)).toBeNull()
    expect(acceptedStake(idle, waiting, { ...entry, code: 'XMWL' }, 10)).toBeNull()
  })
  it('只揭晓本局，历史、托管和重复轮询只读成绩', () => {
    const reduced = { ...sample, qty: 0, units: 900_000, requestedUnits: 1_000_000 }
    const matched = { ...settled, reports: [reduced] }
    expect(newManualReport(waiting, matched)).toBe(reduced)
    expect(acceptedStake(idle, matched, entry, 1)).toBe('exchange-bet')
    expect(newManualReport(idle, matched, { ...entry, qty: 2 })).toBeUndefined()
    expect(newManualReport(idle, settled, entry)).toBe(sample)
    expect(newManualReport(waiting, settled)).toBe(sample)
    expect(newManualReport(idle, settled)).toBeUndefined()
    expect(newManualReport(undefined, settled)).toBeUndefined()
    expect(newManualReport(settled, settled, entry)).toBeUndefined()
    expect(newManualReport(waiting, { ...settled, reports: [{ ...sample, auto: true }] })).toBeUndefined()
    expect(newManualReport(waiting, { ...settled, reports: [{ ...sample, qty: 3 }] })).toBeUndefined()
  })
})

describe('断线后的排队与托管核对', () => {
  const idle: DuelView = { now: 500, queue: null, bot: null, reports: [] }
  const join: DuelCommand = { path: '/duel/join', body: { code: 'XJZG', qty: 1, ...defaultLayout } }
  const queue = { code: 'XJZG', qty: 1, ...defaultLayout, ticket: 'new', queuedAt: 600, aiAt: 60600, auto: false }
  const waiting: DuelView = { ...idle, now: 640, queue }
  const start: DuelCommand = { path: '/duel/bot', body: { action: 'start', ...bot } }
  const stop: DuelCommand = { path: '/duel/bot', body: { action: 'stop' } }
  const active: DuelBot = {
    ...bot,
    enabled: true,
    startedAt: 610,
    nextAt: 610,
    rounds: 0,
    streak: 0,
    reason: '',
    wins: 0,
    losses: 0,
    draws: 0,
    net: 0,
    lost: 0,
    peak: 0,
    drawdown: 0,
  }
  const running = { ...idle, now: 700, bot: active }
  it('报名超时后服务端已排队，就允许撤回；空结果仍保留同一操作重试', () => {
    expect(mayDropRetry(idle, idle, join)).toBe(false)
    expect(mayDropRetry(idle, waiting, join)).toBe(true)
    expect(acceptedStake(idle, waiting, join.body, 0)).toBeNull()
    expect(mayDropRetry(idle, running, join)).toBe(true)
    expect(mayDropRetry(idle, { ...waiting, now: 100 }, join)).toBe(false)
  })
  it('报名直接结算只认新战报，不能拿旧局或其他托管结果当到场凭据', () => {
    const complete = { ...idle, now: 1300, reports: [sample] }
    expect(mayDropRetry(idle, complete, join)).toBe(true)
    expect(newManualReport(idle, complete, join.body)).toBe(sample)
    expect(mayDropRetry({ ...idle, reports: [sample] }, complete, join)).toBe(false)
    for (const r of [
      { ...sample, ts: 499 },
      { ...sample, ts: 1301 },
      { ...sample, auto: true },
    ]) {
      const bad = { ...complete, reports: [r] }
      expect(mayDropRetry(idle, bad, join)).toBe(false)
      expect(newManualReport(idle, bad, join.body)).toBeUndefined()
      expect(acceptedStake(idle, bad, join.body, 1)).toBeNull()
    }
  })
  it('启动超时，已在运行或新启动即达到止损都可核销，以前停掉的策略不能代替', () => {
    const stopped = { ...running, bot: { ...active, enabled: false } }
    expect(mayDropRetry(idle, running, start)).toBe(true)
    expect(mayDropRetry(idle, stopped, start)).toBe(true)
    expect(mayDropRetry(stopped, stopped, start)).toBe(false)
    expect(mayDropRetry(idle, { ...stopped, bot: { ...stopped.bot, startedAt: 480 } }, start)).toBe(false)
  })
  it('撤回超时保留旧票号，只要队列已换就禁止重发旧操作', () => {
    const cancel: DuelCommand = { path: '/duel/cancel', body: { ticket: queue.ticket } }
    expect(mayDropRetry(waiting, waiting, cancel)).toBe(false)
    expect(mayDropRetry(waiting, { ...waiting, queue: null }, cancel)).toBe(true)
    expect(mayDropRetry(waiting, { ...waiting, queue: { ...queue, ticket: 'other' } }, cancel)).toBe(true)
  })
  it('停止超时但服务端已停或另一设备开了新一轮，旧停止请求不重放', () => {
    expect(mayDropRetry(running, running, stop)).toBe(false)
    expect(mayDropRetry(running, { ...running, bot: { ...active, enabled: false } }, stop)).toBe(true)
    expect(mayDropRetry(running, { ...running, now: 801, bot: { ...active, startedAt: 800 } }, stop)).toBe(true)
  })
})

describe('最近战绩与改派复盘', () => {
  const draw: DuelReport = {
    ...sample,
    id: 'draw',
    delta: 0,
    theirs: { votes: [2, 2, 1], insider: 2 },
    seats: [0, -1, 1],
  }
  const loss: DuelReport = {
    ...draw,
    id: 'loss',
    qty: 5,
    delta: -5,
    theirs: { votes: [2, 2, 1], insider: 0 },
    seats: [-1, -1, 1],
  }
  it('按股票筛选、同一战报只计一次，净变动累加实际得失', () => {
    const summary = summarizeReports([sample, sample, loss, draw, { ...sample, id: 'other', code: 'XMWL' }], 'XJZG')
    expect(summary).toMatchObject({
      wins: 1,
      losses: 1,
      draws: 1,
      net: -4,
      frequent: 2,
      locations: [1, 0, 2],
      helped: 1,
    })
    expect(summary.opportunities.map((report) => report.id)).toEqual(['loss', 'draw'])
    expect(summary.reports.map((report) => report.id)).toEqual([sample.id, 'loss', 'draw'])
  })
  it('不足三局、不分胜负的落点分布都不指定热门席位', () => {
    expect(summarizeReports([], 'XJZG').frequent).toBeNull()
    expect(summarizeReports([sample, draw], 'XJZG').frequent).toBeNull()
    const tied = summarizeReports([sample, draw, loss, { ...loss, id: 'loss2' }], 'XJZG')
    expect(tied.frequent).toBeNull()
    expect(tied.locations).toEqual([2, 0, 2])
  })
  it('内应只影响一席但没有改变胜负时不计为救场', () => {
    const plain: DuelReport = {
      ...sample,
      mine: { votes: [2, 1, 2], insider: 1 },
      theirs: { votes: [1, 3, 1], insider: 0 },
      seats: [1, -1, 1],
    }
    expect(summarizeReports([plain], 'XJZG').helped).toBe(0)
    const protectedDraw: DuelReport = {
      ...draw,
      mine: { votes: [2, 1, 2], insider: 0 },
      theirs: { votes: [2, 2, 1], insider: 0 },
    }
    expect(summarizeReports([protectedDraw], 'XJZG').helped).toBe(1)
  })
})

describe('第一股与参战入口', () => {
  function pageState() {
    const actions: string[] = []
    const p = {
      code: 'XJZG',
      guest: false,
      ipoPhase: 'listed',
      snap: { account: { holdings: [], cash: 100000 }, stocks: [{ code: 'XJZG', halted: false }], orders: [] },
      onBuy: (code: string) => actions.push(code),
      onOrders: () => actions.push('orders'),
      onRequireLogin: () => actions.push('login'),
    } as unknown as DuelProps
    return { actions, p }
  }
  it('游客必须登录，未开放和申购期不能直接开战', () => {
    const { actions, p } = pageState()
    chooseAction({ ...p, guest: true })?.run?.()
    expect(chooseAction({ ...p, ipoPhase: 'loading' })?.run).toBeUndefined()
    const offer = chooseAction({ ...p, ipoPhase: 'open' })
    expect(offer?.text).toBe('去申购')
    offer?.run?.()
    expect(actions).toEqual(['login', 'XJZG'])
  })
  it('已提交申购时提示冻结进度，不重复引导申购', () => {
    const { actions, p } = pageState()
    const active = chooseAction({
      ...p,
      ipoPhase: 'open',
      myBid: { price: 50000, qty: 2, frozen: 100000, allocated: 0, paid: 0, status: 'active' },
    })
    expect(active?.text).toBe('查看申购')
    expect(active?.hint).toContain('2')
    expect(active?.hint).toContain('100,000')
    active?.run?.()
    expect(actions).toEqual(['XJZG'])
    const cancelled = chooseAction({
      ...p,
      ipoPhase: 'open',
      myBid: { price: 50000, qty: 2, frozen: 0, allocated: 0, paid: 0, status: 'cancelled' },
    })
    expect(cancelled?.text).toBe('去申购')
  })
  it('满额仍能出价，已申购的玩家能看到截止时间和冻结金额', () => {
    const { p, actions } = pageState()
    const offer = { offeredQty: 2000, subscribedQty: 2000, endAt: new Date(2026, 11, 28, 20, 13).getTime() }
    const open = { ...p, ipoPhase: 'open' as const, offer }
    const full = chooseAction(open)
    expect(full?.hint).toContain('20:13')
    expect(full?.hint).toContain('还能出价')
    full?.run?.()
    expect(actions).toEqual(['XJZG'])
    expect(chooseAction({ ...open, offer: { ...offer, subscribedQty: 1999 } })?.hint).not.toContain('已满')
    expect(chooseAction({ ...open, offer: { ...offer, subscribedQty: 2200 } })?.hint).toContain('还能出价')
    const bid = { price: 50000, qty: 1, frozen: 50000, allocated: 0, paid: 0, status: 'active' }
    const active = chooseAction({ ...open, myBid: bid })
    expect(active?.text).toBe('查看申购')
    expect(active?.hint).toContain('20:13')
    expect(active?.hint).toContain('50,000')
    expect(chooseAction({ ...open, guest: true, myBid: bid })?.hint).not.toContain('50,000')
  })
  it('回到牌桌时保留有效押股数，旧押注超出余额时回到一股，不自动全押', () => {
    expect(restoredStake('10', 10)).toBe('10')
    expect(restoredStake('10', 8)).toBe('1')
    expect(restoredStake('10', 1)).toBe('1')
    expect(restoredStake('10', 0)).toBe('1')
    expect(restoredStake('', 10)).toBe('1')
    expect(restoredStake('0.5', 0.5)).toBe('1')
    expect(restoredStake('3', 0.5)).toBe('1')
    expect(restoredStake('1.5', 3)).toBe('1')
    expect(restoredStake('2', 2.5)).toBe('2')
    expect(restoredStake('3', 0)).toBe('1')
    const fractional = botView({
      ...bot,
      ...{
        qty: 0,
        units: 500_000,
        lossLimit: 1_000_000,
        netLimit: 750_000,
        drawdownLimit: 500_000,
        enabled: true,
        rounds: 2,
        wins: 1,
        losses: 1,
        draws: 0,
        net: -250_000,
        lost: 750_000,
        peak: 250_000,
        drawdown: 500_000,
        streak: 1,
        reason: '',
        nextAt: 0,
        startedAt: 0,
      },
    })
    expect(fractional).toMatchObject({
      qty: 0.5,
      lossLimit: 1,
      netLimit: 0.75,
      drawdownLimit: 0.5,
      net: -0.25,
      lost: 0.75,
      peak: 0.25,
      drawdown: 0.5,
      rounds: 2,
      roundLimit: 5,
    })
  })
  it('上市无持仓时引导买入，有待成交买单时直达委托', () => {
    const { actions, p } = pageState()
    const buy = chooseAction(p)
    expect(buy?.text).toBe('去买股票')
    buy?.run?.()
    p.snap.orders = [
      { code: 'XJZG', side: 'buy', status: 'queued', qtyRemaining: 1, leverage: 1 },
    ] as ExchangeSnapshot['orders']
    chooseAction(p)?.run?.()
    expect(actions).toEqual(['XJZG', 'orders'])
  })
  it('挂卖占用和借入股份不允许开战，获得自有可用股后恢复', () => {
    const { actions, p } = pageState()
    p.snap.account.holdings = [
      { code: 'XJZG', qty: 2, availableQty: 1, ownedQty: 0, value: 100000, avgCost: 50000 },
    ]
    chooseAction(p)?.run?.()
    expect(actions).toEqual(['orders'])
    p.snap.account.holdings[0].ownedQty = 1
    expect(chooseAction(p)).toBeNull()
    p.snap.stocks[0].halted = true
    expect(chooseAction(p)).not.toBeNull()
  })
})

describe('首股路径引导', () => {
  const base = {
    cash: 0,
    frozen: 0,
    hasAnyHolding: false,
    available: 0,
    pendingBuy: false,
    activeBid: false,
    phase: 'listed' as const,
    halted: false,
    reviewed: false,
    queued: false,
  }
  it('没有信用点时先引入金，入金后再指向申购或买股', () => {
    expect(duelJourney(base)).toMatchObject({ fund: 'active', stock: 'todo', board: 'todo', match: 'todo' })
    expect(duelJourney({ ...base, cash: 50_000, phase: 'open' })).toMatchObject({
      fund: 'done',
      stock: 'active',
      stockCase: 'open-new',
      board: 'todo',
    })
    expect(duelJourney({ ...base, cash: 50_000, pendingBuy: true })).toMatchObject({
      stock: 'active',
      stockCase: 'listed-pending',
    })
    expect(duelJourney({ ...base, cash: 50_000 }).stockCase).toBe('listed-buy')
  })
  it('已申购后指向配股等待，暂停或到期失败不会误导买入', () => {
    expect(duelJourney({ ...base, activeBid: true, phase: 'open' })).toMatchObject({
      fund: 'done',
      stock: 'active',
      stockCase: 'open-bid',
    })
    expect(duelJourney({ ...base, cash: 100, phase: 'failed' }).stockCase).toBe('failed')
    expect(duelJourney({ ...base, cash: 100, halted: true })).toMatchObject({ stock: 'todo', stockCase: 'waiting' })
    expect(duelJourney({ ...base, cash: 100, phase: 'loading' })).toMatchObject({
      stock: 'todo',
      stockCase: 'waiting',
    })
  })
  it('拿到可用股票后先确认布票，确认后才开放报名匹配', () => {
    const owned = { ...base, cash: 1000, available: 1 }
    expect(duelJourney(owned)).toMatchObject({ stock: 'done', board: 'active', match: 'todo' })
    expect(duelJourney({ ...owned, reviewed: true })).toMatchObject({ board: 'done', match: 'active' })
    expect(duelJourney({ ...owned, queued: true })).toMatchObject({ board: 'done', match: 'active' })
  })
  it('申购路径按资金、申购、配股、夺股逐级推进，配股失败引导到现货', () => {
    expect(offerJourney({ cash: 0, floorPrice: 50000, phase: 'open', activeBid: false, allocated: 0 })).toMatchObject({
      fund: 'active',
      apply: 'todo',
      allot: 'todo',
      duel: 'todo',
    })
    expect(
      offerJourney({ cash: 50000, floorPrice: 50000, phase: 'open', activeBid: false, allocated: 0 }),
    ).toMatchObject({ fund: 'done', apply: 'active', allot: 'todo' })
    expect(
      offerJourney({ cash: 0, floorPrice: 50000, phase: 'open', activeBid: true, allocated: 0 }),
    ).toMatchObject({ fund: 'done', apply: 'done', allot: 'active' })
    expect(
      offerJourney({ cash: 0, floorPrice: 50000, phase: 'listed', activeBid: false, allocated: 10 }),
    ).toMatchObject({ fund: 'done', apply: 'done', allot: 'done', duel: 'active', allocated: true })
    expect(
      offerJourney({ cash: 0, floorPrice: 50000, phase: 'listed', activeBid: false, allocated: 0 }).allocated,
    ).toBe(false)
  })
})

describe('夺股托管与资产边界', () => {
  it('三项股数限制均按下一局可能输掉的股数预检', () => {
    for (const key of ['lossLimit', 'netLimit', 'drawdownLimit'] as const) {
      expect(stopError({ ...bot, [key]: 1 })).toBe('small')
      expect(stopError({ ...bot, [key]: 2 })).toBeNull()
    }
  })
  it('可单独设置场次，不能全部关闭或输入超限值', () => {
    expect(stopError({ ...bot, lossLimit: 0 })).toBeNull()
    expect(stopError({ ...bot, lossLimit: 0, roundLimit: 0 })).toBe('none')
    expect(stopError({ ...bot, lossLimit: 0, roundLimit: 0, streakLimit: 1 })).toBeNull()
    expect(stopError({ ...bot, roundLimit: 10000001 })).toBe('invalid')
    expect(stopError({ ...bot, roundLimit: 1.5 })).toBe('invalid')
    expect(Number.isNaN(natural('1e6'))).toBe(true)
    expect(Number.isNaN(natural(''))).toBe(true)
    expect(natural('0')).toBe(0)
    expect(natural('10000000')).toBe(10000000)
  })
  it('只接受自有可用股票，挂单、借券或待成交买单不计为入场股数', () => {
    const snap = {
      account: { holdings: [{ code: 'XJZG', qty: 20, availableQty: 10, ownedQty: 2 }] },
      orders: [
        { code: 'XJZG', side: 'buy', status: 'open', leverage: 1, qtyRemaining: 4 },
        { code: 'XMWL', side: 'buy', status: 'queued', leverage: 5, qtyRemaining: 3 },
        { code: 'Y', side: 'buy', status: 'queued', leverage: 1, qtyRemaining: 3, reduceOnly: true },
      ],
    } as unknown as ExchangeSnapshot
    expect(sharesOf(snap, 'XJZG')).toEqual({ available: 2, total: 20, pending: true })
    expect(sharesOf(snap, 'XMWL')).toEqual({ available: 0, total: 0, pending: false })
    expect(sharesOf(snap, 'Y').pending).toBe(false)
    snap.account.holdings[0].ownedQty = 0
    expect(sharesOf(snap, 'XJZG').available).toBe(0)
    delete snap.account.holdings[0].ownedQty
    expect(sharesOf(snap, 'XJZG').available).toBe(10)
  })
  it('响应不完整或不合法时禁用报名，避免误报空队列', () => {
    const view = { now: 123, queue: null, bot: null, reports: [sample] }
    expect(validDuel(view)).toBe(true)
    expect(validDuel({ ...view, queue: undefined })).toBe(false)
    expect(validDuel({ ...view, reports: [{ ...sample, seats: [1, 2, 3] }] })).toBe(false)
    expect(validDuel({ ...view, bot: { ...bot, enabled: true } })).toBe(false)
    expect(validDuel({ ...view, reports: [{ ...sample, mine: { votes: [3, 2, 1], insider: 2 } }] })).toBe(false)
    expect(
      validDuel({
        ...view,
        queue: { code: 'XJZG', qty: 1, ticket: 'm', auto: false, queuedAt: 10, aiAt: 60010, ...defaultLayout },
      }),
    ).toBe(true)
  })
  it('常规押股只收正整数，已有小额队列和战报保留六位小数', () => {
    expect(shareQuantity('0.5')).toBe(0.5)
    expect(shareQuantity('0.000001')).toBe(0.000001)
    expect(shareQuantity('0.0000001')).toBeNaN()
    expect(stakeIssue(0.5, 0.5)).not.toBe('')
    expect(stakeIssue(1.5, 2)).not.toBe('')
    expect(stakeIssue(1, 1.5)).toBe('')
    expect(stakeIssue(2, 1.5)).not.toBe('')
    expect(stakeIssue(0.500001, 0.5)).not.toBe('')
    expect(stakeIssue(0, 1)).not.toBe('')
    const snap = {
      account: { holdings: [{ code: 'XJZG', qty: 2, units: 2_500_000, availableUnits: 1_500_000 }] },
      orders: [],
    } as unknown as ExchangeSnapshot
    expect(sharesOf(snap, 'XJZG')).toEqual({ available: 1.5, total: 2.5, pending: false })
    const entry = { ...defaultLayout, code: 'XJZG', qty: 0, units: 500_000 }
    const view = {
      now: 20,
      queue: { ...entry, ticket: 'fraction', auto: false, queuedAt: 10, aiAt: 60010 },
      bot: null,
      reports: [
        {
          ...sample,
          id: 'fraction-report',
          qty: 0,
          units: 500_000,
          delta: 500_000,
        },
      ],
    }
    expect(validDuel(view)).toBe(true)
    expect(reportDelta(view.reports[0])).toBe(0.5)
    expect(validDuel({ ...view, queue: { ...view.queue, qty: 1 } })).toBe(false)
    expect(
      validDuel({
        ...view,
        queue: null,
        bot: {
          ...bot,
          qty: 0,
          units: 500_000,
          lossLimit: 1_000_000,
          netLimit: 750_000,
          drawdownLimit: 500_000,
          streakLimit: 0,
          roundLimit: 5,
          enabled: true,
          rounds: 2,
          wins: 1,
          losses: 1,
          draws: 0,
          net: -250_000,
          lost: 750_000,
          peak: 250_000,
          drawdown: 500_000,
          streak: 1,
          reason: '',
          nextAt: 0,
          startedAt: 0,
        },
      }),
    ).toBe(true)
    expect(
      acceptedStake(
        { now: 1, queue: null, bot: null, reports: [] },
        view,
        { ...defaultLayout, code: 'XJZG', qty: 0.5 },
        1,
      ),
    ).toBe('exchange-bet')
    expect(
      acceptedStake(
        { now: 1, queue: null, bot: null, reports: [] },
        view,
        { ...defaultLayout, code: 'XJZG', qty: 0.5 },
        0.5,
      ),
    ).toBe('exchange-allin')
  })
})

describe('资金池报价与零碎股', () => {
  const pool: PoolQuote = {
    enabled: true,
    code: 'XJZG',
    shareReserveUnits: 10_000_000_000_000,
    cashReserve: 500_000_000_000,
    price: 50_000,
    feeBp: 30,
    tiers: [],
    trades: [],
  }

  it('六位小数输入按最小单位精确换算，不经过浮点乘法', () => {
    expect(parseShareUnits('0.000001')).toBe(1)
    expect(parseShareUnits('12.345678')).toBe(12_345_678)
    expect(parseShareUnits('10000000')).toBe(10_000_000_000_000)
    expect(parseShareUnits('0.0000001')).toBeNaN()
    expect(parseShareUnits('10000000.000001')).toBeNaN()
    expect(shareUnitsText(12_345_678)).toBe('12.345678')
    expect(shareUnitsText(12_340_000)).toBe('12.34')
    expect(formatShareUnits(12_345_678)).toBe('12.345678')
    expect(formatShareUnits(11_000_000_000_000)).toBe('11,000,000')
    expect(validPool(pool)).toBe(true)
    expect(validPool({ enabled: false })).toBe(true)
    expect(validPool({ ...pool, shareReserveUnits: 0 })).toBe(false)
    expect(validPool({ ...pool, feeBp: Number.NaN })).toBe(false)
  })

  it('快速买入只按整股报价，10 信用点小额场仍按最小单位报价', () => {
    const market = { ...pool, feeBp: 0, shareReserveUnits: 60_000_000_000_000, cashReserve: 3_000_000_000_000 }
    for (const qty of [-1, 0, 0.5, 1.1, NaN, Infinity, 10_000_001]) {
      expect(budgetForShares(market, qty)).toBeNaN()
    }
    expect(budgetForShares(market)).toBe(50_001)
    expect(budgetForShares(market, 3)).toBe(150_001)
    expect(quotePoolBuy(market, 10)?.units).toBe(199)
    const small = wireDuelCommand({
      path: '/duel/join', body: { ...defaultLayout, code: 'XJZG', tierCredits: 10, qty: 0, units: 199 },
    })
    expect(small.body).toMatchObject({ qty: 0, units: 199, tierCredits: 10 })
  })

  it('零费池每档反算最少预算，不能差一个最小单位', () => {
    const market = { ...pool, feeBp: 0, shareReserveUnits: 60_000_000_000_000, cashReserve: 3_000_000_000_000 }
    for (const credits of [10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 5e9, 1e10]) {
      const target = credits * 20
      const budget = budgetForUnits(market, target)
      expect(quotePoolBuy(market, budget)?.units).toBeGreaterThanOrEqual(target)
      expect(quotePoolBuy(market, budget - 1)?.units).toBeLessThan(target)
      expect(quotePoolBuy(market, budget)?.fee).toBe(0)
    }
    expect(budgetForUnits(market, 2000)).toBe(101)
    expect(budgetForUnits(market, market.shareReserveUnits)).toBeNaN()
  })

  it('买入先扣 0.3% 池内手续费，再按恒定乘积给股数', () => {
    expect(quotePoolBuy(pool, 1_000_000_000)).toEqual({
      units: 19_900_318_764,
      fee: 3_000_000,
      averagePrice: 50_100,
      price: 50_199,
    })
    expect(quotePoolBuy(pool, 1)?.units).toBe(19)
    expect(quotePoolBuy(pool, 0)).toBeNull()
    expect(quotePoolBuy({ ...pool, shareReserveUnits: 1 }, 1_000_000_000)).toBeNull()
  })

  it('卖出按池内当前储备计价，手续费留在池内并压低下一口池价', () => {
    expect(quotePoolSell(pool, 1_000_000)).toEqual({
      gross: 49_999,
      fee: 149,
      payout: 49_850,
      averagePrice: 49_999,
      price: 49_999,
    })
    expect(quotePoolSell(pool, 1)).toBeNull()
    expect(quotePoolSell(pool, 0)).toBeNull()
  })

  it('新旧夺股回执分别按整数股与最小单位换算', () => {
    expect(stakeUnits({ qty: 3 })).toBe(3_000_000)
    expect(stakeUnits({ qty: 0, units: 500_000 })).toBe(500_000)
    expect(reportDelta({ delta: -2 })).toBe(-2)
    expect(reportDelta({ delta: -500_000, units: 500_000 })).toBe(-0.5)
  })

  it('报名按整数股或最小单位提交，零碎股托管连止损额度一起换算', () => {
    const whole = wireDuelCommand({ path: '/duel/join', body: { ...defaultLayout, code: 'XJZG', qty: 2 } })
    expect(whole.body).toMatchObject({ qty: 2 })
    expect('units' in whole.body).toBe(false)
    const fractional = wireDuelCommand({
      path: '/duel/join',
      body: { ...defaultLayout, code: 'XJZG', qty: 0.5 },
    })
    expect(fractional.body).toMatchObject({ qty: 0, units: 500_000 })
    const botCommand = wireDuelCommand({
      path: '/duel/bot',
      body: { action: 'start', ...bot, qty: 0.5, lossLimit: 2, netLimit: 1, drawdownLimit: 1 },
    })
    expect(botCommand.body).toMatchObject({
      qty: 0,
      units: 500_000,
      lossLimit: 2_000_000,
      netLimit: 1_000_000,
      drawdownLimit: 1_000_000,
      streakLimit: 0,
      roundLimit: 5,
    })
    const halfShareLimit = wireDuelCommand({
      path: '/duel/bot',
      body: { action: 'start', ...bot, qty: 2, lossLimit: 0.5 },
    })
    expect(halfShareLimit.body).toMatchObject({ qty: 0, units: 2_000_000, lossLimit: 500_000 })
  })
})

describe('夺股托管向导', () => {
  it('一键方案随押股数缩放，并封顶在允许的最大股数', async () => {
    const { presetFields } = await import('../src/renderer/src/features/exchange/duel/DuelBotPanel')
    expect(presetFields(2, 0)).toEqual({ lossLimit: '8', netLimit: '0', drawdownLimit: '0', streakLimit: '2', roundLimit: '5' })
    expect(presetFields(2, 1)).toEqual({ lossLimit: '20', netLimit: '0', drawdownLimit: '0', streakLimit: '3', roundLimit: '10' })
    expect(presetFields(2, 2)).toEqual({ lossLimit: '40', netLimit: '0', drawdownLimit: '0', streakLimit: '5', roundLimit: '20' })
    expect(presetFields(0, 0).lossLimit).toBe('4')
    expect(presetFields(10_000_000, 2).lossLimit).toBe('10000000')
  })
  it('第一步先选股票和押股，并显示步骤进度与下一步', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { BotWizard } = await import('../src/renderer/src/features/exchange/duel/DuelBotPanel')
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'whale-idle:locale' ? 'zh' : null) })
    const snap = {
      stocks: [{ code: 'XJZG', nameKey: '', sector: '军工', price: 50_000 }],
      account: { cash: 1_000_000, holdings: [{ code: 'XJZG', qty: 10, availableQty: 10, ownedQty: 10 }] },
      orders: [],
    } as unknown as ExchangeSnapshot
    const props = {
      client: {},
      snap,
      code: 'XJZG',
      onSelectCode: () => {},
      onToast: () => {},
      guest: false,
      onRequireLogin: () => {},
      onDeposit: () => {},
      onBuy: () => {},
      onBot: () => {},
      onRefresh: () => {},
    } as unknown as DuelProps
    const session = {
      data: { now: 1, queue: null, bot: null, reports: [] },
      ready: true,
      busy: false,
      problem: '',
      receivedAt: 0,
      submit: () => {},
    } as unknown as Parameters<typeof BotWizard>[0]['session']
    const html = renderToStaticMarkup(createElement(BotWizard, { props, session }))
    expect(html).toContain('选股票和押股')
    expect(html).toContain('第 1 步 · 共 4 步')
    expect(html).toContain('下一步')
    expect(html).toContain('在挑战大厅匿名发布')
    expect(html).toContain('每次只锁一局')
    expect(html).toContain('不会把赢到的股票加到下局押注')
  })
  it('公开挑战保留原始股数和票号，单局拿回金额含本金', async () => {
    const { StakePreview, shareholderTitle } = await import('../src/renderer/src/features/exchange/duel/DuelCommunity')
    const html = renderToStaticMarkup(createElement(StakePreview, { qty: 20 }))
    expect(html).toContain('每人押 20 股')
    expect(html).toContain('胜方拿回 40 股（含本金，净赢 20 股）')
    expect(html).toContain('输了扣 20 股')
    const join = wireDuelCommand({ path: '/duel/join', body: { code: 'XJZG', qty: 20, ticket: 'once', ...defaultLayout } })
    expect(join.body).toMatchObject({ ticket: 'once', qty: 20 })
    const start = wireDuelCommand({ path: '/duel/bot', body: { ...bot, action: 'start', publish: true } })
    expect(start.body).toMatchObject({ qty: 2, publish: true })
    expect([1, 2, 10, 11, 0].map(shareholderTitle)).toEqual(['第一大股东', '前十股东', '前十股东', '股东', '暂未持股'])
  })
})

describe('新盘快讯', () => {
  it('数组顺序被打乱时也展示最新的一条新盘事件', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { NewsTicker } = await import('../src/renderer/src/features/exchange/components/NewsTicker')
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'whale-idle:locale' ? 'zh' : null) })
    const older = {
      id: 'pvp-pool-1',
      ts: 100,
      title: '资金池大额买入：星舰重工',
      body: '有玩家投入 100.00 万 信用点买入 20 股，池价 5.00 万 信用点。',
      tone: 'info' as const,
      codes: ['XJZG'],
    }
    const newer = {
      id: 'pvp-duel-x',
      ts: 200,
      title: '星舰重工夺股战：一场对局分胜负',
      body: '双方各押 1 股，胜方净得 1 股，败方净失 1 股。',
      tone: 'info' as const,
      codes: ['XJZG'],
    }
    const html = renderToStaticMarkup(
      createElement(NewsTicker, { news: [older, newer], agents: [], onSelectCode: () => {} }),
    )
    expect(html).toContain('星舰重工夺股战：一场对局分胜负')
    expect(html).toContain('双方各押 1 股')
    expect(html).not.toContain('资金池大额买入：星舰重工')
  })
})

afterAll(() => vi.unstubAllGlobals())

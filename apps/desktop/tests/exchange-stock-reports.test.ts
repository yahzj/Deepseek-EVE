import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type {
  CompanyInfo,
  CompanyReport,
  ExchangeClient,
  ExchangeSnapshot,
  StrategySpec,
} from '../src/renderer/src/features/exchange/client'

const company: CompanyInfo = {
  name: '星舰重工',
  company: 'XJZG',
  sector: '军工',
  anchorShiftBp: 200,
  anchorPrice: 50_000,
}
const report: CompanyReport = {
  id: 'x',
  ts: 123456,
  company: 'XJZG',
  name: '星舰重工',
  weekKey: '2026-12-28',
  revenue: 98_000,
  cost: 110_000,
  gross: -12_000,
  trades: 42,
  prevAvgGross: 200,
  grossDeltaBp: -300,
  anchorShiftBp: 200,
}
let panel: typeof import('../src/renderer/src/features/exchange/components/CompanyPanel')
let bots: typeof import('../src/renderer/src/features/exchange/components/bot/BotPanel')
let logs: typeof import('../src/renderer/src/features/exchange/components/bot/StrategyRunLog')

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'whale-idle:locale' ? 'zh' : null) })
  panel = await import('../src/renderer/src/features/exchange/components/CompanyPanel')
  bots = await import('../src/renderer/src/features/exchange/components/bot/BotPanel')
  logs = await import('../src/renderer/src/features/exchange/components/bot/StrategyRunLog')
})
afterAll(() => vi.unstubAllGlobals())

describe('企业财报', () => {
  it('按服务端周一起始日展示完整一周，跨年与闰日不受本机时区影响', () => {
    expect(panel.reportPeriod('2026-12-28')).toBe('2026-12-28 至 2027-01-03')
    expect(panel.reportPeriod('2024-02-26')).toBe('2024-02-26 至 2024-03-03')
    expect(panel.reportPeriod('2025-02-29')).toBe('报告周次待确认')
  })
  it('没有周报时不猜经营状态也不显示假的零值', () => {
    const html = renderToStaticMarkup(createElement(panel.CompanyRow, { company }))
    expect(html).toContain('暂未发布周报')
    expect(html).not.toMatch(/<dd|开张|看涨|看跌|红火|估值/)
  })
  it('展示营收、开支、毛利和成交笔数，忽略估值偏移', () => {
    const html = renderToStaticMarkup(
      createElement(panel.CompanyRow, { company: { ...company, lastReport: report } }),
    )
    for (const value of ['98,000', '110,000', '-12,000', '42 笔', '2026-12-28 至 2027-01-03'])
      expect(html).toContain(value)
    expect(html).not.toMatch(/看涨|看跌|估值|本周|下周|内在价值/)
  })
  it('展示本周尚未结算的经营汇总和现价，不等正式周报', () => {
    const week = {
      weekKey: '2026-12-21',
      revenue: 120_000,
      cost: 95_000,
      gross: 25_000,
      trades: 7,
      settleAt: 1798502400000,
    }
    const html = renderToStaticMarkup(
      createElement(panel.CompanyRow, { company: { ...company, week }, price: 50_500 }),
    )
    for (const value of ['本周进行中', '未结算', '本周营收', '120,000', '95,000', '25,000', '7 笔', '现价', '50,500'])
      expect(html).toContain(value)
    expect(html).toContain('每周一早上 8 点（北京时间）结算上一周')
    expect(html).not.toContain('已结算财报')
  })
  it('本周没有记录且没有周报时说明结算时间，不编造数字', () => {
    const html = renderToStaticMarkup(createElement(panel.CompanyRow, { company }))
    expect(html).toContain('本周还没有经营记录。')
    expect(html).not.toMatch(/<dd/)
  })
})

describe('自动交易', () => {
  it('用当前价显示单笔预计金额，不承诺总收益', () => {
    const snap = {
      stocks: [{ code: company.company, price: 50000 }],
      account: { cash: 10_000_000 },
      strategies: [],
    } as unknown as ExchangeSnapshot
    const html = renderToStaticMarkup(
      createElement(bots.BotPanel, {
        client: {} as ExchangeClient,
        snap,
        code: company.company,
        onToast: () => {},
        alwaysOpen: true,
      }),
    )
    expect(html).toContain('每笔预计金额')
    expect(html).toContain('启用网格交易')
    expect(html).toContain('5,000,000')
    expect(html).not.toMatch(/部署|预估总投入|套利运行中|已出局/)
  })
  it('按实际成交数量说明部分成交，区分没钱买一股和参数错误', () => {
    const spec: StrategySpec = {
      template: 'grid',
      enabled: true,
      code: company.company,
      params: {},
      runtime: {
        lastRound: 1,
        events: [
          { status: 'expired', reason: 'submitted', qty: 12, filledQty: 4, roundNo: 1, ts: 123 },
          { status: 'skipped', reason: 'amount_too_small', roundNo: 2, ts: 456 },
        ],
      },
    }
    const html = renderToStaticMarkup(createElement(logs.StrategyRunLog, { spec }))
    expect(html).toContain('已成交 4 股，共委托 12 股')
    expect(html).toContain('这次投入的钱不够买一股。')
    expect(html).not.toContain('参数')
  })
})

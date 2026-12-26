import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SFX_CUES } from '../src/renderer/src/game/audio/cues'
import { builtinSfxUrls } from '../src/renderer/src/game/audio/manifest'
import { playCue, stopAllSfx } from '../src/renderer/src/game/audio/player'
import { writeSfxPrefs } from '../src/renderer/src/game/audio/prefs'
import { clickCueFor, defaultSfxPrefs, matchSfxFileName } from '../src/renderer/src/game/audio/rules'
import { ExchangeError } from '../src/renderer/src/features/exchange/errors'
import { useDuel, type DuelSession } from '../src/renderer/src/features/exchange/duel/useDuel'
import type {
  DuelCommand, DuelEntry, DuelProps, DuelReport, DuelView,
} from '../src/renderer/src/features/exchange/duel/duelTypes'

const renderer = resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/src')
const cues = [
  'exchange-bet', 'exchange-allin', 'exchange-buy', 'exchange-sell',
  'exchange-deposit', 'exchange-withdraw', 'exchange-deposit-confirm', 'exchange-withdraw-confirm',
] as const

const played: TestAudio[] = []
class TestAudio extends EventTarget {
  volume = 0
  paused = false
  constructor(public src: string) { super() }
  async play() { played.push(this) }
  pause() { this.paused = true }
}
let clock = 1000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('Audio', TestAudio)
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn() })
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1000))
  writeSfxPrefs(defaultSfxPrefs())
})

afterEach(() => {
  stopAllSfx()
  played.length = 0
  writeSfxPrefs(defaultSfxPrefs())
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function source(relative: string) {
  const name = resolve(renderer, 'features/exchange', relative)
  return ts.createSourceFile(name, readFileSync(name, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
}

function bindings(relative: string) {
  const rows: Array<Record<string, string>> = []
  const file = source(relative)
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(file) === 'button') {
      const attrs: Record<string, string> = {}
      for (const attr of node.attributes.properties) {
        if (!ts.isJsxAttribute(attr) || !attr.initializer) continue
        const init = attr.initializer
        attrs[attr.name.getText(file)] = ts.isStringLiteral(init)
          ? init.text
          : ts.isJsxExpression(init) ? init.expression?.getText(file).replace(/\s+/g, '') ?? '' : ''
      }
      if (attrs['data-sfx']) rows.push(attrs)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return rows
}

describe('股市原有音效与按钮', () => {
  it.each(cues)('%s 的 MP3、清单、分类和实际播放器均可用', cue => {
    const file = cue + '.mp3'
    const bytes = readFileSync(resolve(renderer, 'assets/sfx', file))
    expect(bytes.length).toBeGreaterThan(1024)
    expect(bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)).toBe(true)
    expect(matchSfxFileName(file)).toBe(cue)
    const urls = builtinSfxUrls(cue)
    expect(urls.some(url => url.split('?')[0].endsWith('/' + file))).toBe(true)
    expect(SFX_CUES[cue].category).toBe('ui')
    const prefs = defaultSfxPrefs()
    writeSfxPrefs({ ...prefs, master: 0.4, categories: { ...prefs.categories, ui: 0.3 } })
    const handle = playCue(cue)
    expect(played).toHaveLength(1)
    expect(played[0]).toBe(handle)
    expect(urls).toContain(played[0].src)
    expect(played[0].volume).toBeCloseTo(0.4 * 0.3 * SFX_CUES[cue].gain)
  })

  it('静音、主音量或界面音量为零时都不产生播放', () => {
    const prefs = defaultSfxPrefs()
    for (const settings of [
      { ...prefs, muted: true },
      { ...prefs, master: 0 },
      { ...prefs, categories: { ...prefs.categories, ui: 0 } },
    ]) {
      writeSfxPrefs(settings)
      for (const cue of cues) expect(playCue(cue)).toBeNull()
    }
    expect(played).toEqual([])
  })

  it('保留从本地钱包视角命名的入金、出金及二次确认音效', () => {
    const bar = bindings('trading/ExchangeDesk.tsx')
    for (const [mode, cue] of [['deposit', 'exchange-withdraw'], ['withdraw', 'exchange-deposit']] as const) {
      const button = bar.find(a => a.onClick === "()=>openCashier('" + mode + "')")
      expect(button?.['data-sfx']).toBe(cue)
      expect(clickCueFor(cue, button?.['data-sfx-on'] === 'success')).toBe(cue)
    }
    const confirm = bindings('components/Cashier.tsx').find(a => a.onClick === 'submit')
    expect(confirm?.['data-sfx']).toBe("mode==='deposit'?'exchange-withdraw-confirm':'exchange-deposit-confirm'")
    expect(confirm?.['data-sfx-on']).not.toBe('success')
  })

  it('报名确认和现货确认都屏蔽点击即响，买卖动作音等待成功回执', () => {
    const duel = bindings('duel/DuelArena.tsx').find(a => a.onClick === 'lock')
    expect(duel?.['data-sfx-on']).toBe('success')
    expect(duel?.['data-sfx']).toBe('confirmedJoinCue(confirm.qty,held.available)')
    const spot = bindings('trading/Spot.tsx').find(a => a.type === 'submit')
    expect(spot?.['data-sfx-on']).toBe("confirm?'success':undefined")
    expect(spot?.['data-sfx']).toBe("confirm?(side==='buy'?'exchange-buy':'exchange-sell'):undefined")
    const file = source('trading/Spot.tsx')
    const spotCalls: ts.CallExpression[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) spotCalls.push(node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    const order = spotCalls.find(call => call.expression.getText(file) === 'client.placeOrder')
    const notify = spotCalls.filter(call => call.expression.getText(file) === 'notifyUiAction')
    expect(order).toBeDefined()
    expect(ts.isAwaitExpression(order!.parent)).toBe(true)
    expect(notify).toHaveLength(1)
    expect(notify[0].getStart()).toBeGreaterThan(order!.getEnd())
    expect(notify[0].arguments[0].getText(file).replace(/\s+/g, '')).toBe("side==='buy'?'exchange-buy':'exchange-sell'")
    const orderBlock = ts.findAncestor(order, ts.isTryStatement)
    expect(orderBlock).toBeDefined()
    expect(ts.findAncestor(notify[0], ts.isBlock)).toBe(orderBlock!.tryBlock)
    for (const cue of cues.slice(0,4)) expect(clickCueFor(cue,true)).toBeNull()
  })
})

const entry: DuelEntry = { code: 'XJZG', qty: 1, votes: [2, 1, 2], insider: 1 }
const join: DuelCommand = { path: '/duel/join', body: entry }
const idle: DuelView = { now: 1000, queue: null, bot: null, reports: [] }
const waiting: DuelView = {
  ...idle, now: 2000,
  queue: { ...entry, ticket:'q1', auto:false, queuedAt:2000, aiAt:62000 },
}
const report: DuelReport = {
  code:entry.code, id:'r1', ts:2300, qty:1, auto:false, opponent:'human', name:'A',
  mine:entry, theirs:{votes:[3,1,1],insider:2}, seats:[-1,1,1], delta:1,
}
const settled: DuelView = { ...idle, now:2400, reports:[report] }

async function sessionFixture(available = 2, initial = idle) {
  const replies: Array<unknown> = []
  const calls: Array<{path: string; nonce?: string}> = []
  let view = initial
  const api = async (path: string, body?: {nonce: string}) => {
    if (!body) return view
    calls.push({path, nonce:body.nonce})
    const next = replies.shift()
    if (next instanceof Error) throw next
    return next
  }
  let session!: DuelSession
  const props = {
    client: { pvpRequest:api },
    snap: { account:{holdings:[{code:entry.code, qty:10, availableQty:8, ownedQty:available}]}, orders:[] },
    guest:false, onToast:vi.fn(), onRefresh:vi.fn(),
  } as unknown as DuelProps
  function Harness() {
    session = useDuel(props)
    return null
  }
  renderToStaticMarkup(createElement(Harness))
  session.refresh()
  await vi.advanceTimersByTimeAsync(0)
  return {
    calls,
    async send(command: DuelCommand, response: unknown, after: DuelView) {
      view = after
      replies.push(response)
      await session.submit(command)
      await vi.advanceTimersByTimeAsync(0)
    },
    async retry(response: DuelView) {
      view = response
      replies.push(response)
      session.retry()
      await vi.advanceTimersByTimeAsync(0)
    },
    async poll(next: DuelView) {
      view = next
      session.refresh()
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

describe('手动报名只在首次成功回执播放', () => {
  it.each([['等待匹配', waiting], ['即时结算',settled]] as const)('%s 时普通押股只响一次，轮询和后续结算不补响', async (_, result) => {
    const session = await sessionFixture()
    await session.send(join, result, result)
    await session.poll(settled)
    await session.poll(settled)
    expect(played.map(a=>a.src)).toEqual([builtinSfxUrls('exchange-bet')[0]])
  })

  it('未收到回执时不能抢先播放，重复提交不得再发请求或叠音', async () => {
    const session = await sessionFixture()
    let complete!: (value: DuelView) => void
    const deferred = new Promise<DuelView>(resolve => { complete = resolve })
    const first = session.send(join, deferred, waiting)
    await session.send(join, waiting, waiting)
    expect(session.calls).toHaveLength(1)
    expect(played).toHaveLength(0)
    complete(waiting)
    await first
    expect(played.map(a => a.src)).toEqual([builtinSfxUrls('exchange-bet')[0]])
  })

  it('受借券和冻结影响时按有效自有股判断全押，互斥播放并在 1.5 秒截止', async () => {
    const session = await sessionFixture(1)
    await session.send(join, waiting, waiting)
    expect(played.map(a=>a.src)).toEqual([builtinSfxUrls('exchange-allin')[0]])
    await vi.advanceTimersByTimeAsync(1499)
    expect(played[0].paused).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(played[0].paused).toBe(true)
  })

  it('手动取消不响，读取历史与托管战报也不响', async () => {
    const session = await sessionFixture(2,waiting)
    const cleared = {...idle,now:2100}
    await session.send({path:'/duel/cancel',body:{ticket:'q1'}},cleared,cleared)
    await session.poll(settled)
    await session.poll({...settled,now:2600,reports:[{...report,auto:true,id:'r2',ts:2550},report]})
    await sessionFixture(1,settled)
    expect(played).toEqual([])
  })

  it('托管启动、自动结算、手动停机不会调用报名音', async () => {
    const session = await sessionFixture(1)
    const config = { ...entry, lossLimit:1, netLimit:0, drawdownLimit:0, streakLimit:0, roundLimit:5 }
    const bot = {
      ...config, enabled:true, rounds:0, wins:0, losses:0, draws:0, net:0, lost:0,
      peak:0, drawdown:0, streak:0, reason:'', nextAt:2000, startedAt:2000,
    }
    const start = { ...idle, now:2000, bot }
    const playedRound = {
      ...start, now:2500, bot:{...bot, rounds:1, wins:1, net:1, peak:1, nextAt:302500},
      reports:[{...report, auto:true}],
    }
    const stop = { ...playedRound, now:3000, bot:{...playedRound.bot, enabled:false, nextAt:0} }
    await session.send({path:'/duel/bot',body:{action:'start',...config}},start,start)
    await session.poll(playedRound)
    await session.send({path:'/duel/bot',body:{action:'stop'}},stop,stop)
    expect(session.calls.map(call => call.path)).toEqual(['/duel/bot','/duel/bot'])
    expect(played).toEqual([])
  })

  it('拒绝、无效响应、历史成交和不吻合的布票都不会触发成功音', async () => {
    for(const response of [
      new ExchangeError('duel_insufficient','余额不足'), {}, idle,
      {...waiting,queue:{...waiting.queue,insider:2}},
      {...settled,reports:[{...report,auto:true}]},
    ]) {
      const session = await sessionFixture()
      await session.send(join,response,idle)
    }
    const session = await sessionFixture(1,settled)
    await session.send(join,settled,settled)
    expect(played).toEqual([])
  })

  it('请求超时后，原操作号重试成功仍然静音', async () => {
    const session = await sessionFixture()
    await session.send(join,new ExchangeError('timeout','超时'),idle)
    await session.retry(waiting)
    expect(session.calls).toHaveLength(2)
    expect(session.calls[0].nonce).toBeTruthy()
    expect(session.calls[1].nonce).toBe(session.calls[0].nonce)
    expect(played).toEqual([])
  })

  it('仅查询到报名生效，不把丢失的原回执当成新提交', async () => {
    const session = await sessionFixture(1)
    await session.send(join,new ExchangeError('network_error','断线'),waiting)
    await session.poll(settled)
    expect(played).toEqual([])
  })

  it('静音时普通与全押成功都不穿透偏好', async () => {
    writeSfxPrefs({ ...defaultSfxPrefs(), muted:true })
    for(const available of [1,2]){
      const session = await sessionFixture(available)
      await session.send(join,waiting,waiting)
    }
    expect(played).toEqual([])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CLOUD_SERVER } from '../src/renderer/src/features/cloud/preferences'
import { HttpExchangeClient } from '../src/renderer/src/features/exchange/http/HttpExchangeClient'
import { MarketCache } from '../src/renderer/src/features/exchange/http/MarketCache'
import { RendererTransport } from '../src/renderer/src/features/exchange/http/RendererTransport'
import {
  ExchangeAuthError,
  type Transport,
  type TransportRequest,
} from '../src/renderer/src/features/exchange/http/transport'

const base = '/api/exchange'
const primary = new URL(DEFAULT_CLOUD_SERVER).origin
const fallback = 'https://backup.invalid'
const token = 'fixture-account-1'
const code = 'XJZG'
const chartKey = 'whale-idle:exch-charts:v1'
const indexKey = 'whale-idle:exchange-index-base-v1'
const idKey = 'whale-idle:exch-market-id'
const viewers: HttpExchangeClient[] = []

function clientFor(transport: Transport, guest = false) {
  const client = new HttpExchangeClient(transport, base, guest)
  viewers.push(client)
  return client
}

function storageFixture() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value)
    },
    removeItem: (key: string) => {
      entries.delete(key)
    },
  }
}

function reply(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

function httpFixture(cache = new MarketCache({ storage: null }), account = true) {
  const fetchImpl = vi.fn<typeof fetch>()
  const transport = new RendererTransport({
    serverUrl: primary,
    fallbackServerUrl: fallback,
    tokenProvider: () => (account ? token : null),
    allowAnonymous: !account,
    webSocketImpl: null,
    cache,
    fetchImpl,
  })
  const read = (path: string, anonymous = false) =>
    transport.request({ method: 'GET', path: base + path, anonymous })
  return { fetchImpl, transport, cache, read }
}

class TestTransport implements Transport {
  readonly calls: TransportRequest[] = []
  readonly clearMarketCache = vi.fn()
  readonly bodies = new Map<string, unknown>()
  readonly failures = new Set<string>()
  subscribe() {
    return () => undefined
  }
  async request<T>(req: TransportRequest): Promise<T> {
    this.calls.push(req)
    const suffix = req.path.slice(base.length)
    if (this.failures.has(suffix)) throw new Error('fixture offline')
    return (this.bodies.get(suffix) ?? []) as T
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-26T00:00:00Z'))
})

afterEach(() => {
  for (const client of viewers.splice(0)) client.dispose()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('交易所传输与账户隔离', () => {
  it('401 不能读取缓存冒充成功，凭证仅发往主地址', async () => {
    const { read, fetchImpl, cache } = httpFixture()
    cache.put(base + '/stocks', [{ code, price: 1 }])
    fetchImpl.mockResolvedValueOnce(reply({ code: 'unauthorized', message: '登录已过期' }, 401))
    await expect(read('/stocks')).rejects.toBeInstanceOf(ExchangeAuthError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(primary + base + '/stocks')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + token)
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' })
  })

  it('带凭证的公开请求断网时不携带令牌跨源重试', async () => {
    const { read, fetchImpl } = httpFixture()
    fetchImpl.mockRejectedValue(new TypeError('offline'))
    await expect(read('/stocks')).rejects.toMatchObject({ code: 'network_error' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe(primary + base + '/stocks')
  })

  it('匿名公开行情可以切备用地址，两个请求都没有 Authorization', async () => {
    const { read, fetchImpl } = httpFixture()
    fetchImpl.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(reply([{ code }]))
    await expect(read('/stocks', true)).resolves.toEqual([{ code }])
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      primary + base + '/stocks',
      fallback + base + '/stocks',
    ])
    for (const [, init] of fetchImpl.mock.calls) {
      expect(new Headers(init?.headers).has('Authorization')).toBe(false)
      expect(init?.redirect).toBe('error')
    }
  })

  it.each([
    '/duel',
    '/pool?code=XJZG',
    '/desk',
    '/lending',
    '/ipo',
    '/orders',
    '/orders/mine',
    '/trades/mine?limit=100',
    '/account',
    '/strategies',
    '/unknown-feature',
  ])('%s 不保存响应，失败时也不回退到旧缓存或备用地址', async (path) => {
    const { read, fetchImpl, cache, transport } = httpFixture()
    fetchImpl.mockResolvedValueOnce(reply({ private: true })).mockRejectedValue(new TypeError('offline'))
    await expect(read(path)).resolves.toEqual({ private: true })
    expect(fetchImpl.mock.calls[0][1]?.cache).toBe('no-store')
    expect(cache.get(base + path)).toBeUndefined()
    cache.put(base + path, { stale: true })
    expect(transport.getCached(base + path, 10000)).toBeUndefined()
    await expect(read(path, true)).rejects.toMatchObject({ code: 'network_error' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(fetchImpl.mock.calls[1][0]).toBe(primary + base + path)
  })

  it('游客不能发起写请求，已登录写请求失败不走备用地址', async () => {
    const guest = httpFixture(undefined, false)
    await expect(clientFor(guest.transport, true).pvpRequest('/duel/join', { qty: 1 })).rejects.toBeInstanceOf(
      ExchangeAuthError,
    )
    expect(guest.fetchImpl).not.toHaveBeenCalled()
    const { transport, fetchImpl } = httpFixture()
    fetchImpl.mockRejectedValue(new TypeError('offline'))
    const body = { nonce: 'fixture-id', qty: 1, code }
    await expect(clientFor(transport).pvpRequest('/duel/join', body)).rejects.toMatchObject({
      code: 'network_error',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe(primary + base + '/duel/join')
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify(body),
      cache: 'no-store',
    })
  })

  it.each([true, false])('推送首次连接失败后按身份切换地址，登录状态 %s', async (account) => {
    const attempted: URL[] = []
    class Socket {
      constructor(raw: string) {
        attempted.push(new URL(raw))
        throw new Error('unreachable')
      }
    }
    const transport = new RendererTransport({
      serverUrl: primary,
      fallbackServerUrl: fallback,
      tokenProvider: () => (account ? token : null),
      allowAnonymous: !account,
      webSocketImpl: Socket as unknown as typeof WebSocket,
      reconnectBaseMs: 100,
      cache: new MarketCache({ storage: null }),
    })
    const stop = transport.subscribe(base + '/stream', () => undefined)
    try {
      await vi.advanceTimersByTimeAsync(100)
      expect(attempted.map((url) => url.host)).toEqual([
        new URL(primary).host,
        new URL(account ? primary : fallback).host,
      ])
      expect(attempted.map((url) => url.searchParams.get('token'))).toEqual(account ? [token, token] : [null, null])
    } finally {
      stop()
    }
    await vi.advanceTimersByTimeAsync(500)
    expect(attempted).toHaveLength(2)
  })
})

describe('缓存清理与重新发行', () => {
  it('重建传输时清除持久化账户和私有帧，保留历史公开行情', () => {
    const storage = storageFixture()
    const legacy = new MarketCache({ storage })
    const keep = [base + '/stocks', base + '/trades/XJZG?limit=50', base + '/klines/XJZG?interval=1m', 'frame:book']
    const remove = [
      base + '/duel',
      base + '/pool?code=XJZG',
      base + '/ipo',
      base + '/orders',
      base + '/trades/mine?limit=10',
      'frame:account',
      'frame:orders',
    ]
    for (const key of [...keep, ...remove]) legacy.put(key, { key })
    legacy.flush()
    const cache = new MarketCache({ storage })
    const { transport } = httpFixture(cache)
    expect(cache.paths().sort()).toEqual([...keep].sort())
    expect(transport.getLastFrame('book')).toEqual({ key: 'frame:book' })
    expect(transport.getLastFrame('account')).toBeUndefined()
    transport.clearMarketCache()
    expect(new MarketCache({ storage }).paths()).toEqual([])
  })

  it('公开行情网络故障回退本地快照，恢复后更新快照与离线状态', async () => {
    const { read, transport, fetchImpl } = httpFixture()
    const url = '/book/XJZG'
    fetchImpl
      .mockResolvedValueOnce(reply({ version: 1 }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(reply({ version: 2 }))
    await read(url, true)
    await expect(read(url, true)).resolves.toEqual({ version: 1 })
    expect(transport.isOffline()).toBe(true)
    await expect(read(url, true)).resolves.toEqual({ version: 2 })
    expect(transport.isOffline()).toBe(false)
    expect(transport.getCached(base + url, 1000)).toEqual({ version: 2 })
  })

  it('另一页签先更新市场批次时，本实例也必须清理旧行情', async () => {
    const localStorage = storageFixture()
    vi.stubGlobal('window', { localStorage })
    const a = new TestTransport()
    const b = new TestTransport()
    b.bodies.set('/book/' + code, { code, bids: [{ price: 40, qty: 10 }], asks: [] })
    const first = clientFor(a)
    const second = clientFor(b)
    first.syncMarketId('first/listed')
    second.syncMarketId('first/listed')
    await second.getBook(code)
    expect(second.getSnapshot(code).book.bids).toHaveLength(1)
    b.clearMarketCache.mockClear()
    first.syncMarketId('next/open')
    expect(localStorage.getItem(idKey)).toBe('next/open')
    second.syncMarketId('next/open')
    expect(second.getSnapshot(code).book.bids).toEqual([])
    expect(b.clearMarketCache).toHaveBeenCalledTimes(1)
    second.syncMarketId('next/open')
    expect(b.clearMarketCache).toHaveBeenCalledTimes(1)
  })

  it('浏览器禁用持久化时，内存批次仍只在切换时清理一次', () => {
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('storage disabled')
      },
    })
    const transport = new TestTransport()
    const client = clientFor(transport)
    client.syncMarketId('one/open')
    client.syncMarketId('one/open')
    client.syncMarketId('one/listed')
    expect(transport.clearMarketCache).toHaveBeenCalledTimes(2)
  })

  it('同一批次保留行情，切换后清理同名股票的指数、盘口、成交和图表', async () => {
    const localStorage = storageFixture()
    vi.stubGlobal('window', { localStorage })
    const transport = new TestTransport()
    transport.bodies.set('/book/' + code, { code, bids: [{ price: 50, qty: 1 }], asks: [{ price: 52, qty: 3 }] })
    transport.bodies.set('/trades/' + code + '?limit=50', [{ id: 1, code, qty: 1, price: 51, ts: 100 }])
    transport.bodies.set('/klines/' + code + '?interval=1m&limit=120', [
      { ts: 100, o: 51, h: 51, l: 51, c: 51, v: 1 },
    ])
    const client = clientFor(transport)
    client.syncMarketId('prior/listed')
    localStorage.setItem(chartKey, 'prior')
    localStorage.setItem(indexKey, 'prior')
    await Promise.all([client.getBook(code), client.getTrades(code), client.getKlines(code, '1m')])
    client.syncMarketId('prior/listed')
    const old = client.getSnapshot(code)
    expect(old.book.bids).toHaveLength(1)
    expect(old.trades).toHaveLength(1)
    expect(old.klines).toHaveLength(1)
    expect(transport.clearMarketCache).toHaveBeenCalledTimes(1)
    client.syncMarketId('next/open')
    expect(transport.clearMarketCache).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(idKey)).toBe('next/open')
    expect(localStorage.getItem(chartKey)).toBeNull()
    expect(localStorage.getItem(indexKey)).toBeNull()
    expect(client.getSnapshot(code)).toMatchObject({
      book: { bids: [], asks: [] },
      trades: [],
      klines: [],
      myTrades: [],
    })
  })
})

describe('真实账户、长期委托和逐笔回执', () => {
  it('自有数量可为零，与可出售数量区分，旧账户字段保持缺省', async () => {
    const transport = new TestTransport()
    transport.bodies.set('/account', {
      cash: 100,
      holdings: [
        { code, qty: 20, availableQty: 8, ownedQty: 0 },
        { code: 'XMWL', qty: 12, availableQty: 9, ownedQty: 4 },
        { code: 'XGYH', qty: 5 },
      ],
    })
    const account = await clientFor(transport).getAccount()
    expect(account.holdings[0]).toMatchObject({ qty: 20, availableQty: 8, ownedQty: 0 })
    expect(account.holdings[1]).toMatchObject({ qty: 12, availableQty: 9, ownedQty: 4 })
    expect(account.holdings[2].ownedQty).toBeUndefined()
  })

  it('保留 3 天单和长期单的期限、未成交数量，已过期的单不占用活单列表', async () => {
    const transport = new TestTransport()
    const order = { code, side: 'buy', qty: 10, price: 50000, type: 'limit' }
    const expiresAt = Date.now() + 3 * 86400000
    transport.bodies.set('/orders', {
      orders: [
        { ...order, id: 10, status: 'partial', qtyRemaining: 7, tif: '3d', expiresAt },
        { ...order, id: 11, status: 'queued', qtyRemaining: 10, tif: 'GTC' },
        { ...order, id: 12, status: 'expired', qtyRemaining: 10, tif: '1d' },
      ],
    })
    const client = clientFor(transport)
    await client.getOrders()
    expect(client.getSnapshot(code).orders).toMatchObject([
      { id: '10', qtyRemaining: 7, tif: '3d', expiresAt },
      { id: '11', qtyRemaining: 10, tif: 'GTC' },
    ])
  })

  it('游客只浏览公开数据，后台不拉个人成交和账户', async () => {
    const transport = new TestTransport()
    const client = clientFor(transport, true)
    client.start(false)
    await vi.advanceTimersByTimeAsync(45000)
    expect(transport.calls.some((req) => req.path === base + '/stocks' && req.anonymous)).toBe(true)
    expect(transport.calls.filter((req) => /\/(?:account|orders|trades\/mine)(?:[/?]|$)/.test(req.path))).toEqual(
      [],
    )
    expect(client.getSnapshot(code).myTrades).toHaveLength(0)
  })

  it('后台同步真实成交并去重，失败保留上轮结果，换盘清空，停止后不再拉取', async () => {
    const transport = new TestTransport()
    const mine = '/trades/mine?limit=100'
    const first = { id: 31, code, side: 'sell', qty: 2, price: 51000, ts: 20 }
    const second = { id: 32, code, side: 'buy', qty: 1, price: 49000, ts: 30 }
    transport.bodies.set('/account', { holdings: [], cash: 100 })
    transport.bodies.set(mine, [first])
    const client = clientFor(transport)
    const history = () => client.getSnapshot(code).myTrades.map((row) => row.id)
    client.start(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(history()).toEqual(['31'])
    transport.failures.add(mine)
    await vi.advanceTimersByTimeAsync(20000)
    expect(history()).toEqual(['31'])
    transport.failures.clear()
    transport.bodies.set(mine, [second, first])
    await vi.advanceTimersByTimeAsync(20000)
    expect(history()).toEqual(['32', '31'])
    client.syncMarketId('new/listed')
    expect(history()).toEqual([])
    transport.bodies.set(mine, [{ ...first, id: 50 }])
    await vi.advanceTimersByTimeAsync(10000)
    expect(history()).toEqual(['50'])
    client.stop()
    const count = transport.calls.length
    await vi.advanceTimersByTimeAsync(60000)
    expect(transport.calls).toHaveLength(count)
  })
})

import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const source = readFileSync(new URL('../../../web/public/boot.js', import.meta.url), 'utf8')
const html = readFileSync(new URL('../../../web/index.html', import.meta.url), 'utf8')

interface Options {
  url?: string
  network?: string
  online?: boolean
  locale?: string
  modules?: boolean
  clone?: boolean
  probe?: '404' | 'stuck'
}

function start(options: Options = {}) {
  const nodes = new Map([...html.matchAll(/<[^>]*\bid="(boot-[\w-]+)"[^>]*>/g)].map(([tag, id]) =>
    [id, { hidden: tag.includes('hidden'), disabled: false, textContent: '', className: '', href: '', style: {}, onclick: () => {} }] as const))
  const get = (suffix: string) => {
    const el = nodes.get('boot-' + suffix)
    if (!el) throw new Error('未找到首屏节点 ' + suffix)
    return el
  }
  const location = Object.assign(new URL(options.url ?? 'https://game.bajibaji.party:7777/?test=private-value'), {
    reload: vi.fn(), replace: vi.fn(),
  })
  const events = new Map<string, (e: unknown) => void>()
  const listen = (name: string, fn: (e: unknown) => void) => events.set(name, fn)
  const emit = (name: string, event?: unknown) => events.get(name)?.(event)
  const entry = { tagName: 'SCRIPT', type: 'module', src: location.origin + '/assets/index-Test5678.js?key=private-value' }
  const document = {
    hidden: false, documentElement: {}, querySelectorAll: () => [], querySelector: () => entry,
    addEventListener: listen, removeEventListener: (name: string) => events.delete(name),
    getElementById: (id: string) => nodes.get(id),
  }
  const window = {
    addEventListener: listen,
    __WHALE_BOOT__: {} as { bundleReady(): void; handover(): void; unsupported: boolean },
  }
  const clipboard = vi.fn().mockResolvedValue(undefined)
  const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() }
  const fetch = vi.fn(async (_url: string, init: { method: string; body?: string }) => {
    if (init.method === 'HEAD' && options.probe === 'stuck') return new Promise<never>(() => {})
    return { status: 404, ok: true, json: async () => ({ ok: true }) }
  })
  const history = { replaceState: vi.fn() }
  runInNewContext(source, {
    document, window, location, history, performance: { now: Date.now }, URL, Date,
    HTMLScriptElement: { prototype: options.modules === false ? {} : { noModule: true } },
    localStorage: storage, sessionStorage: storage, fetch,
    structuredClone: options.clone === false ? undefined : structuredClone,
    navigator: {
      connection: { effectiveType: options.network ?? '4g' }, onLine: options.online !== false,
      userAgent: 'private-value', language: options.locale ?? 'zh', clipboard: { writeText: clipboard },
    },
    setTimeout, clearTimeout, setInterval, clearInterval,
  })
  return { get, location, history, events, emit, entry, document, boot: window.__WHALE_BOOT__, fetch, storage, clipboard }
}

describe('网页首屏启动诊断', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([['4g', 75], ['3g', 110], ['2g', 150], ['slow-2g', 150]] as const)(
    '%s 门限只展开等待操作，主包迟到仍能接管', (network, limit) => {
      const s = start({ network })
      vi.advanceTimersByTime(15_000)
      expect(s.get('slow-hint').hidden).toBe(false)
      expect(s.get('switch-note').hidden).toBe(false)
      vi.advanceTimersByTime((limit - 15) * 1000 - 1)
      expect(s.get('wait').hidden).toBe(true)
      vi.advanceTimersByTime(1)
      expect(s.get('wait').hidden).toBe(false)
      expect(s.get('fail').hidden).toBe(true)
      expect(s.get('slow-hint').hidden).toBe(true)
      vi.advanceTimersByTime(180_000)
      expect(s.get('status-text').textContent).toContain(String(limit + 180))
      expect(s.get('fallback').href).toContain('yahzj.github.io')
      expect(s.fetch).not.toHaveBeenCalled()
      expect(s.location.reload).not.toHaveBeenCalled()
      s.boot.bundleReady()
      expect(s.get('options').hidden).toBe(true)
      expect(s.get('wait').hidden).toBe(true)
      expect(s.get('switch-note').hidden).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
      s.emit('offline')
      s.emit('error', { target: s.entry })
      s.boot.handover()
      expect(s.get('fail').hidden).toBe(true)
      expect(s.location.replace).not.toHaveBeenCalled()
    })

  it('标签页恢复后重查状态，公开摘要与本地详细诊断分离', () => {
    const s = start({ url: 'https://yahzj.github.io/Deepseek-EVE/?key=private-value', locale: 'en' })
    s.document.hidden = true
    vi.advanceTimersByTime(357_000)
    expect(s.get('options').hidden).toBe(true)
    s.document.hidden = false
    s.emit('visibilitychange')
    expect(s.get('fallback').href).toContain('7777')
    const preview = s.get('summary').textContent
    expect(preview).toMatch(/SG-01[\s\S]*357[\s\S]*Pages · Test5678 · waiting · No retry/)
    expect(s.fetch).not.toHaveBeenCalled()
    s.get('report').onclick()
    s.get('report').onclick()
    expect(s.fetch).toHaveBeenCalledTimes(1)
    const payload = s.fetch.mock.calls[0][1].body!
    expect(JSON.parse(payload).text).toBe(preview)
    expect(payload).not.toMatch(/private-value|https?:|userAgent/)
    s.get('copy').onclick()
    expect(s.clipboard).toHaveBeenCalledWith(expect.stringContaining('private-value'))
    s.get('retry').onclick()
    expect(s.location.reload).toHaveBeenCalledOnce()
  })

  it.each([{ modules: false }, { clone: false }])('预检缺能力时明确升级浏览器，不换站或刷新', (opts) => {
    const s = start(opts)
    expect(s.boot.unsupported).toBe(true)
    expect(s.get('fail-advice').textContent).toContain('WebView')
    expect(s.get('fail-code').textContent).toContain('SG-03')
    expect(s.get('fallback').hidden).toBe(true)
    expect(s.get('retry').hidden).toBe(true)
    s.emit('error', { target: s.entry })
    expect(s.location.replace).not.toHaveBeenCalled()
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('区分语法不兼容和运行异常，不把原始错误写入公开内容', () => {
    const parser = start()
    parser.emit('error', { message: "Uncaught SyntaxError: Unexpected token '?'" })
    expect(parser.get('summary').textContent).toContain('syntax')
    expect(parser.get('fallback').hidden).toBe(true)
    const s = start()
    vi.advanceTimersByTime(90_000)
    s.emit('error', { message: 'private-value' })
    expect(s.get('wait').hidden).toBe(true)
    expect(s.get('summary').textContent).toContain('runtime')
    s.get('report').onclick()
    expect(s.fetch.mock.calls[0][1].body).not.toContain('private-value')
    expect(s.location.replace).not.toHaveBeenCalled()
  })

  it('主包到达后，首屏被替换前的同步异常仍可诊断', () => {
    const s = start()
    s.boot.bundleReady()
    s.emit('error', { message: 'private-value' })
    expect(s.get('fail').hidden).toBe(false)
    expect(s.get('summary').textContent).toContain('runtime')
    expect(s.get('summary').textContent).not.toContain('private-value')
  })

  it('初始断网和等待中断网都走 SG-02，避免不断提示刷新或换站', () => {
    for (const s of [start({ online: false }), start()]) {
      vi.advanceTimersByTime(80_000)
      s.emit('offline')
      expect(s.get('fail-code').textContent).toContain('SG-02')
      expect(s.get('wait').hidden).toBe(true)
      expect(s.get('fallback').hidden).toBe(true)
      expect(s.location.replace).not.toHaveBeenCalled()
    }
  })

  it('主包明确请求失败时只重试一次，404 可定位且不带地址', async () => {
    const cold = start()
    vi.advanceTimersByTime(90_000)
    cold.emit('error', { target: cold.entry })
    cold.emit('error', { target: cold.entry })
    expect(cold.location.replace).toHaveBeenCalledOnce()
    const url = cold.location.replace.mock.calls[0][0] as string
    expect(url).toMatch(/_fw=\d+/)
    const second = start({ url, probe: '404' })
    second.emit('error', { target: second.entry })
    await vi.advanceTimersByTimeAsync(10)
    expect(second.get('summary').textContent).toContain('resource-404')
    expect(second.get('summary').textContent).not.toContain('private-value')
    expect(second.location.replace).not.toHaveBeenCalled()
    expect(second.fetch).toHaveBeenCalledOnce()
    const success = start({ url })
    success.boot.bundleReady()
    expect(success.storage.removeItem).toHaveBeenCalled()
    expect(success.history.replaceState.mock.calls[0][2]).not.toContain('_fw')
  })

  it('诊断请求本身挂起也能退出，不二次重载', () => {
    const s = start({ url: 'https://game.bajibaji.party:7777/?_fw=3', probe: 'stuck' })
    s.emit('error', { target: s.entry })
    vi.advanceTimersByTime(4_500)
    expect(s.get('fail-code').textContent).toContain('SG-03')
    expect(s.get('summary').textContent).toContain('probe-timeout')
    expect(s.location.replace).not.toHaveBeenCalled()
  })
})

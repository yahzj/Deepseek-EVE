import { Blob } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createInitialState } from '../src/state'

const source = readFileSync(new URL('../../../web/public/rescue.js', import.meta.url), 'utf8')
const html = readFileSync(new URL('../../../web/public/rescue.html', import.meta.url), 'utf8')
const main = 'whale:idle:save'
const backup = 'whale:idle:backup:save-20261228-180302.json'
const station = 'whale:idle:station-v1:save-station-recovery-1798452182000-2.json'
const original = serializeSaveFile(createInitialState({ nowWallMs: 100, seed: 55 }), 1798452182000)

class Element {
  children: Element[] = []
  parentNode?: Element
  download = ''
  onclick = () => {}
  private value = ''
  constructor(readonly tag: string) {}
  setAttribute() {}
  appendChild(child: Element) { this.children.push(child); child.parentNode = this }
  removeChild(child: Element) { this.children.splice(this.children.indexOf(child), 1) }
  set textContent(s: string) { this.value = s; this.children = [] }
  get textContent(): string { return this.value + this.children.map(c => c.textContent).join('') }
  buttons(): Element[] { return this.tag === 'button' ? [this] : this.children.flatMap(c => c.buttons()) }
}

function open(saves: Record<string, string>, framed = false) {
  const nodes = new Map([...html.matchAll(/id="([\w-]+)"/g)].map(([, key]) => [key, new Element(key)]))
  const get = (id: string) => nodes.get(id)!
  const click = vi.fn()
  const storage = {
    get length() { return Object.keys(saves).length },
    key: (i: number) => Object.keys(saves)[i],
    getItem: vi.fn((name: string) => saves[name] ?? null),
    setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn(),
  }
  const url = { createObjectURL: vi.fn((_blob: Blob) => 'blob:local'), revokeObjectURL: vi.fn() }
  const fetch = vi.fn(), share = vi.fn(), writeText = vi.fn(), request = vi.fn(), openDB = vi.fn()
  const document = {
    getElementById: get, documentElement: {}, body: new Element('body'),
    createElement: (tag: string) => Object.assign(new Element(tag), { click }),
  }
  const self = {}
  const context = {
    document, navigator: { language: 'zh', share, clipboard: { writeText }, locks: { request } },
    location: new URL('https://yahzj.github.io/Deepseek-EVE/rescue.html?key=private'),
    addEventListener: vi.fn(), localStorage: storage, indexedDB: { open: openDB }, fetch,
    URL: url, Blob, setTimeout: (fn: () => void) => fn(), self, top: framed ? {} : self,
  }
  runInNewContext(source, { ...context, window: context })
  const records = get('records')
  return {
    get, records, url, click, storage, buttons: () => records.buttons(),
    assertIsolated() {
      for (const fn of [storage.setItem, storage.removeItem, storage.clear, fetch, share, writeText, request, openDB]) {
        expect(fn).not.toHaveBeenCalled()
      }
    },
  }
}

describe('独立网页存档救援', () => {
  it('独立入口只加载本地脚本，禁止联网，嵌入时不读取数据', () => {
    expect(html.match(/<script\b[^>]*>/g)).toEqual([expect.stringMatching(/src="\.\/rescue\.js\?v=\d+"/)])
    expect(html).toContain("connect-src 'none'")
    const boot = readFileSync(new URL('../../../web/index.html', import.meta.url), 'utf8')
    expect(boot.slice(boot.indexOf('id="boot-options"')).split('<details>')[0]).toContain('href="./rescue.html"')
    const page = open({ [main]: original }, true)
    expect(page.storage.getItem).not.toHaveBeenCalled()
    page.assertIsolated()
  })

  it('只读白名单，逐份下载原文并保留 BOM 和换行，合法副本可通过原读档入口', async () => {
    const raw = '\uFEFF \r\n' + original + '\r\n'
    const saves = {
      [main]: raw, [backup]: original, [station]: ' \n' + original,
      'whale-idle:locale': 'en', 'whale.cloud.session:server': 'private',
      'whale:idle:ironman-ledger': 'private', 'whale:idle:save:extra': 'private',
      [backup + '.secret']: 'private', [station.replace('recovery', 'auth')]: 'private',
      'whale:idle:backup:other.json': 'private',
    }
    const page = open(saves)
    expect(page.storage.getItem.mock.calls.map(([k]) => k)).toEqual(['whale-idle:locale', main, backup, station])
    expect(page.records.textContent).toContain('Main browser save')
    expect(page.records.textContent).not.toMatch(/private|whale-idle-save/)
    expect(page.buttons()).toHaveLength(3)
    expect(page.url.createObjectURL).not.toHaveBeenCalled()
    for (const button of page.buttons()) button.onclick()
    const bytes = await Promise.all(page.url.createObjectURL.mock.calls.map(async ([blob]) => Buffer.from(await blob.arrayBuffer())))
    expect(bytes).toEqual([raw, original, ' \n' + original].map(s => Buffer.from(s)))
    expect(loadSaveFile(bytes[0].toString().replace(/^\uFEFF/, '')).savedAtWallMs).toBe(1798452182000)
    expect(page.click).toHaveBeenCalledTimes(3)
    expect(page.url.revokeObjectURL).toHaveBeenCalledTimes(3)
    page.assertIsolated()
  })

  it('主档截断仍可下载原文，空档不可下载，同一秒的不同备份分别保留', async () => {
    const damaged = '{"token":"private","state":'
    const page = open({ [main]: damaged, [backup]: original, [backup.replace('.json', '-1.json')]: ' ' + original, [station]: '' })
    expect(page.records.textContent).toContain('无法识别')
    expect(page.records.textContent).toContain('文件为空')
    expect(page.records.textContent).not.toContain('private')
    expect(page.buttons()).toHaveLength(3)
    page.buttons()[0].onclick()
    expect(await page.url.createObjectURL.mock.calls[0][0].text()).toBe(damaged)
    page.assertIsolated()
  })

  it('另一标签页更换或删除存档后不下载旧副本，刷新后使用新快照', async () => {
    const saves: Record<string, string> = { [main]: original, [backup]: original }
    const page = open(saves)
    saves[main] = ' ' + original
    delete saves[backup]
    page.buttons().forEach(button => button.onclick())
    expect(page.click).not.toHaveBeenCalled()
    expect(page.records.textContent).toContain('已更改或移除')
    page.get('refresh').onclick()
    expect(page.buttons()).toHaveLength(1)
    page.buttons()[0].onclick()
    expect(await page.url.createObjectURL.mock.calls[0][0].text()).toBe(saves[main])
    page.assertIsolated()
  })

  it('无主档可单独取备份，权限撤回、下载异常都不误报成功或回显内部异常', () => {
    const page = open({ [station]: original })
    expect(page.get('status').textContent).toContain('未找到')
    const fail = () => { throw new Error('private') }
    page.click.mockImplementation(fail)
    page.buttons()[0].onclick()
    expect(page.records.textContent).toContain('无法下载')
    expect(page.url.revokeObjectURL).toHaveBeenCalledOnce()
    page.storage.getItem.mockImplementation(fail)
    page.buttons()[0].onclick()
    expect(page.records.textContent).toContain('无法读取')
    expect(page.records.textContent).not.toMatch(/private|已请求下载/)
    page.get('refresh').onclick()
    expect(page.buttons()).toHaveLength(0)
    expect(page.get('status').textContent).toContain('无法读取')
    page.assertIsolated()
  })
})

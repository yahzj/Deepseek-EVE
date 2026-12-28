import { constants, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createInitialState } from '../src/state'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { createStationPopulation } from '../src/playerStation/population'
import { createStationTraining } from '../src/playerStation/training'
import { flush, gameSaveMethods, gate, runSaveModule } from './helpers/save-shell'

const old = '{\r\n  "format":"whale-idle-save","version":32,"savedAtWallMs":123,\r\n  "state":{"version":32, "playerStation":{"version":1,"label":"旧原文"}}\r\n}\n'
const fork = old.replace('旧原文', '分叉')
const upgraded = old.replace('"version":1', '"version":2')
const other = '{"version":32,"state":{"log":"playerStation","wallet":123}}'
const name = 'save-station-v1-123.json'
const key = 'whale:idle:station-v1:' + name
const save = 'whale:idle:save'
const ordinary = 'save-20261223-121212.json'
const backup = 'whale:idle:backup:' + ordinary

type Result = { ok: boolean; name?: string; text?: string; changed?: boolean; token?: number; browserSaved?: boolean; fileSaved?: boolean }
interface BrowserApi {
  saveBridge: {
    save(text: string): Promise<boolean>
    load(): Promise<string | null>
    backup(text?: string): Promise<Result>
    readBackup(name: string): Promise<Result>
    restore(name: string): Promise<Result>
    listBackups(): Promise<{ backups: { name: string }[] }>
    saveFile: {
      bind(): Promise<Result>
      reconnect(): Promise<Result>
      resolve(token: number, expected: string, text: string, choice: 'file' | 'current'): Promise<Result>
    }
  }
  preserveImportedStation(text: string): Promise<boolean>
}
function web(initial?: string, fileText?: string) {
  const entries = new Map<string, string>()
  if (initial !== undefined) entries.set(save, initial)
  const timers = new Map<number, () => void>()
  let quota = false, silent = false, writer = true, permitted = true
  const localStorage = {
    get length() { return entries.size },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (k: string) => entries.get(k) ?? null,
    removeItem: (k: string) => entries.delete(k),
    setItem: vi.fn((k: string, value: string) => {
      if (k.startsWith('whale:idle:station-v1:')) {
        if (quota) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
        if (silent) return
      }
      entries.set(k, value)
    }),
  }
  const read = vi.fn(async () => fileText ?? '')
  const handle = {
    name: 'synthetic.json', queryPermission: async () => permitted ? 'granted' : 'denied',
    requestPermission: async () => permitted ? 'granted' : 'denied',
    getFile: async () => ({ size: fileText?.length, text: read }),
    createWritable: vi.fn(async () => {
      let staged = ''
      return { write: async (text: string) => { staged = text }, abort: async () => {}, close: async () => { fileText = staged } }
    }),
  }
  function request(result: unknown) {
    const req: { result: unknown; onsuccess?: () => void } = { result }
    queueMicrotask(() => req.onsuccess?.())
    return req
  }
  const indexedDB = { open: () => request({ transaction: () => {
    const tx = { oncomplete: undefined as (() => void) | undefined,
      objectStore: () => ({ get: () => request(handle), put: () => queueMicrotask(() => tx.oncomplete?.()) }) }
    return tx
  } }) }
  const window = { localStorage, showSaveFilePicker: fileText === undefined ? undefined : async () => handle,
    setTimeout(fn: () => void, ms: number) { timers.set(ms, fn); return ms }, clearTimeout(ms: number) { timers.delete(ms) } }
  const open = () => runSaveModule<BrowserApi>('apps/desktop/src/renderer/src/game/storage.ts', {
    '../i18n/locale': { tr: (id: string) => id }, './saveWriter': { canWriteSave: () => writer },
    './saveGuard': { noteSaveFileWriteFailed: vi.fn() },
  }, { window, indexedDB, TextEncoder, console: { warn: vi.fn() } })
  return { entries, open, localStorage, handle, read, expire: () => timers.get(4000)!(), file: () => fileText,
    change: (text: string) => { fileText = text }, revoke: () => { permitted = false }, readOnly: () => { writer = false },
    quota: (fail: boolean) => { quota = fail }, silent: () => { silent = true } }
}

describe('空间站旧档原文保护 · 浏览器主档和绑定文件', () => {
  it('正式 v32 六人原档经生产读档升成三百人，副本逐字保留六人并可重读', async () => {
    const state = createInitialState({ nowWallMs: 0, seed: 20261223 })
    state.playerStation = createPlayerStationGame()
    state.playerStation.version = 1
    delete state.playerStation.workshopVersion
    state.playerStation.population = createStationPopulation(6)
    state.playerStation.training = createStationTraining(6)
    const original = JSON.stringify(JSON.parse(serializeSaveFile(state, 123)), null, 2)
    const w = web(original, original)
    const bridge = w.open().saveBridge
    const text = await bridge.load()
    expect(w.entries.get(key)).toBe(original)
    const loaded = loadSaveFile(text!).state
    expect(loaded.version).toBe(32)
    expect(loaded.playerStation!.version).toBe(2)
    expect(loaded.playerStation!.workshopVersion).toBe(1)
    expect(loaded.playerStation!.population.people).toHaveLength(300)
    expect(await bridge.save(serializeSaveFile(loaded, 456))).toBe(true)
    expect(JSON.parse(w.file()!).state.playerStation.version).toBe(2)
    const copy = (await bridge.readBackup(name)).text!
    expect(copy).toBe(original)
    expect(JSON.parse(copy).state.playerStation.population.people).toHaveLength(6)
    expect(loadSaveFile(copy).state.playerStation).toEqual(loaded.playerStation)
  })
  it('主档先保原文，重复载入不重写，在备份列表可读可恢复，独立于30份普通轮换', async () => {
    const w = web(old), { saveBridge: bridge } = w.open()
    expect(await bridge.load()).toBe(old)
    expect(w.entries.get(key)).toBe(old)
    expect(await bridge.load()).toBe(old)
    expect(await bridge.save(upgraded)).toBe(true)
    expect(await bridge.save(other)).toBe(true)
    expect(w.localStorage.setItem.mock.calls.filter(([k]) => k === key)).toHaveLength(1)
    for (let i = 0; i < 30; i++) w.entries.set('whale:idle:backup:save-20261101-1000' + String(i).padStart(2, '0') + '.json', other)
    expect((await bridge.backup(upgraded)).ok).toBe(true)
    const list = (await bridge.listBackups()).backups
    expect(list).toHaveLength(31)
    expect(list[0].name).toBe(name)
    expect((await bridge.readBackup(name)).text).toBe(old)
    expect((await bridge.restore(name)).ok).toBe(true)
    expect(w.entries.get(save)).toBe(old)
    expect((await bridge.readBackup('../' + name)).ok).toBe(false)
  })
  it('同时间戳不同原文分别留档，导入重复原文不新建', async () => {
    const w = web(old), api = w.open()
    await api.saveBridge.load()
    expect(await api.preserveImportedStation(fork)).toBe(true)
    expect(await api.preserveImportedStation(fork)).toBe(true)
    expect(w.entries.get(key)).toBe(old)
    expect(w.entries.get(key.replace('.json', '-1.json'))).toBe(fork)
    expect(w.entries.size).toBe(3)
  })
  it.each(['quota', 'silent'])('备份失败 %s 不覆盖两端，不腾出普通备份，不打开写流', async mode => {
    const w = web(old, old), bridge = w.open().saveBridge
    w.entries.set(backup, upgraded)
    w.entries.set(backup.replace('121212', '121213'), other)
    if (mode === 'quota') w.quota(true)
    else w.silent()
    await expect(bridge.load()).rejects.toThrow('ui.storage.002')
    expect(await bridge.save(upgraded)).toBe(false)
    expect((await bridge.restore(ordinary)).ok).toBe(false)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
    expect(w.entries.get(backup)).toBe(upgraded)
    expect(w.entries.get(save)).toBe(old)
    expect(w.file()).toBe(old)
    expect(w.entries.has(key)).toBe(false)
  })
  it.each([upgraded, other])('新版或无站不产生副本 %s', async current => {
    const w = web(current), bridge = w.open().saveBridge
    expect(await bridge.load()).toBe(current)
    expect(await bridge.save(other)).toBe(true)
    expect([...w.entries.keys()]).toEqual([save])
  })
  it('非写入标签页不私自建副本，也不能升级覆盖', async () => {
    const w = web(old), api = w.open()
    w.readOnly()
    expect(await api.saveBridge.load()).toBe(old)
    expect(await api.saveBridge.save(upgraded)).toBe(false)
    expect(await api.preserveImportedStation(old)).toBe(false)
    expect([...w.entries.values()]).toEqual([old])
  })
  it('仅有绑定文件时保留含字节序标记的旧原文，回写只发一次', async () => {
    const w = web(undefined, '\uFEFF' + old), bridge = w.open().saveBridge
    expect(await bridge.load()).toBe(old)
    expect(w.entries.get(key)).toBe('\uFEFF' + old)
    expect(await bridge.save(upgraded)).toBe(true)
    expect(w.file()).toBe(upgraded)
    expect(w.handle.createWritable).toHaveBeenCalledTimes(1)
    expect(w.entries.size).toBe(2)
  })
  it.each(['正常', '撤权', '备份失败'])('绑定已有旧档文件时先保护原件 · %s', async mode => {
    const w = web(upgraded, old), bridge = w.open().saveBridge
    if (mode === '撤权') w.revoke()
    if (mode === '备份失败') w.quota(true)
    expect((await bridge.saveFile.bind()).ok).toBe(mode === '正常')
    expect(w.handle.createWritable).toHaveBeenCalledTimes(mode === '正常' ? 1 : 0)
    expect(w.entries.get(key)).toBe(mode === '正常' ? old : undefined)
    expect(w.file()).toBe(mode === '正常' ? upgraded : old)
  })
  it('4秒超时后迟到的旧文件不激活写入，也不把迟到内容当成本次原件', async () => {
    const w = web(other, old), bridge = w.open().saveBridge
    const entered = gate(), wait = gate()
    w.read.mockImplementationOnce(async () => { entered.release(); await wait.promise; return old })
    const load = bridge.load()
    await entered.promise
    w.expire()
    expect(await load).toBe(other)
    wait.release(); await flush()
    expect(await bridge.save(upgraded)).toBe(true)
    expect(w.entries.get(save)).toBe(upgraded)
    expect(w.entries.has(key)).toBe(false)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
    expect(w.file()).toBe(old)
  })
  it('读取后撤权，浏览器独立推进，文件保持旧档和暂停标记', async () => {
    const w = web(old, old), bridge = w.open().saveBridge
    await bridge.load()
    w.revoke()
    expect(await bridge.save(upgraded)).toBe(true)
    expect(w.entries.get(key)).toBe(old)
    expect(w.entries.get('whale:idle:file-paused')).toBe('1')
    expect(w.entries.get(save)).toBe(upgraded)
    expect(w.file()).toBe(old)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
  })
  it('仅绑定文件的副本被移除后，写流开启前再核对，备份失败保留文件原文', async () => {
    const w = web(undefined, old), bridge = w.open().saveBridge
    expect(await bridge.load()).toBe(old)
    w.entries.delete(key)
    w.quota(true)
    expect(await bridge.save(upgraded)).toBe(true)
    expect(w.entries.get(save)).toBe(upgraded)
    expect(w.entries.get('whale:idle:file-paused')).toBe('1')
    expect(w.file()).toBe(old)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
  })
  it.each(['current', 'file'] as const)('重连选 %s 两端旧档先分别留存，任一副本失败都不提交', async choice => {
    const w = web(old, fork), bridge = w.open().saveBridge
    const prompt = await bridge.saveFile.reconnect()
    w.quota(true)
    expect((await bridge.saveFile.resolve(prompt.token!, fork, upgraded, choice)).ok).toBe(false)
    expect(w.file()).toBe(fork)
    expect(w.entries.get(save)).toBe(old)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
    w.quota(false)
    expect((await bridge.saveFile.resolve(prompt.token!, fork, upgraded, choice)).ok).toBe(true)
    expect(w.file()).toBe(upgraded)
    expect(w.entries.get(save)).toBe(upgraded)
    expect([...w.entries.values()]).toEqual(expect.arrayContaining([old, fork]))
  })
  it('重连后文件再次改变或旧令牌已失效，均不覆盖', async () => {
    const w = web(other, old), bridge = w.open().saveBridge
    const prompt = await bridge.saveFile.reconnect()
    w.change(fork)
    expect(await bridge.saveFile.resolve(prompt.token!, old, upgraded, 'current')).toMatchObject({ changed: true })
    await bridge.saveFile.reconnect()
    expect((await bridge.saveFile.resolve(prompt.token!, fork, upgraded, 'file')).ok).toBe(false)
    expect(w.file()).toBe(fork)
    expect(w.handle.createWritable).not.toHaveBeenCalled()
  })
  it('存档导入和备份恢复即使已解析成站内新版，备份失败都不提交候选', async () => {
    const w = web(other), api = w.open(), commit = vi.fn()
    w.entries.set(backup, old)
    w.quota(true)
    const methods = gameSaveMethods(['importSaveText', 'restoreBackup'], {
      saveBridge: api.saveBridge, preserveImportedStation: api.preserveImportedStation, tr: (id: string) => id,
      loadSaveFile: () => ({ state: { playerStation: { version: 2 } } }),
    })
    const probe = Object.assign(methods, { ironmanLoadCheck: async () => ({ ok: true }), commitLoadedSave: commit }) as unknown as {
      importSaveText(text: string): Promise<Result>; restoreBackup(name: string): Promise<Result> }
    expect((await probe.importSaveText(old)).ok).toBe(false)
    expect((await probe.restoreBackup(ordinary)).ok).toBe(false)
    expect(commit).not.toHaveBeenCalled()
    expect(w.entries.get(save)).toBe(other)
    expect(w.entries.get(backup)).toBe(old)
  })
  it('导入保留带字节序标记的原文，铁人检查与读档使用同一份可解析文本', async () => {
    const w = web(other), api = w.open()
    const parse = vi.fn((text: string) => ({ state: { playerStation: { version: 2 } }, savedAtWallMs: JSON.parse(text).savedAtWallMs }))
    const methods = gameSaveMethods(['importSaveText'], {
      preserveImportedStation: api.preserveImportedStation, loadSaveFile: parse, tr: (id: string) => id,
    })
    const check = vi.fn(async () => ({ ok: true }))
    const probe = Object.assign(methods, { ironmanLoadCheck: check, syncIronmanHead: async () => {},
      prepareImportedState: () => null, commitLoadedSave: async () => w.entries.get(key) === '\uFEFF' + old }) as unknown as {
      importSaveText(text: string): Promise<Result> }
    expect((await probe.importSaveText('\uFEFF' + old)).ok).toBe(true)
    expect(parse).toHaveBeenCalledWith(old)
    expect(check).toHaveBeenCalledWith(old, 123, false)
  })
})

type Handler = (event: null, data?: unknown) => Promise<unknown>
async function desktop(test: (dir: string, call: (id: string, data?: string) => Promise<unknown>, prevent: () => void) => Promise<void>) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'whale-synthetic-station-v1-'))
  const handlers = new Map<string, Handler>()
  let denied = false
  const io = { ...fs, copyFile: async (from: string, to: string, flags: number) => {
    if (denied) throw new Error('denied')
    await fs.copyFile(from, to, flags)
  } }
  try {
    runSaveModule('apps/desktop/src/main/index.ts', {
      electron: { app: { getPath: () => dir }, ipcMain: { handle: (id: string, fn: Handler) => handlers.set(id, fn) } },
      '@whale/data': { L10N: {} }, 'node:fs': { constants, promises: io },
      './ironmanLedger': { ironmanLedgerStore: () => ({ savedAtOfBackup: async () => 123 }), ironmanInfoOfSaveText: () => null },
    })
    await test(dir, (id, data) => handlers.get('save:' + id)!(null, data), () => { denied = true })
  } finally {
    for (const file of await fs.readdir(dir)) await fs.unlink(join(dir, file))
    await fs.rmdir(dir)
  }
}

describe('空间站旧档原文保护 · 桌面主进程与隔离目录', () => {
  it('主进程队列先存原文，重复载入复用，覆盖后仍可由列表导出和恢复', async () => {
    await desktop(async (dir, call) => {
      const main = join(dir, 'save.json')
      await fs.writeFile(main, old)
      const load = call('load')
      const persist = call('save', upgraded)
      expect(await load).toBe(old)
      expect(await persist).toBe(true)
      expect(await fs.readFile(join(dir, name), 'utf8')).toBe(old)
      expect(await call('load')).toBe(upgraded)
      expect(await call('list-backups')).toMatchObject({ backups: [{ name }] })
      expect(await call('read-backup', name)).toEqual({ ok: true, text: old })
      expect(await call('restore', name)).toMatchObject({ ok: true })
      expect(await call('load')).toBe(old)
      expect(await fs.readFile(main, 'utf8')).toBe(old)
      expect(await fs.readdir(dir)).toHaveLength(2)
    })
  })
  it('同名不同原文不覆盖，跳过读取直接写入也受保护', async () => {
    await desktop(async (dir, call) => {
      await fs.writeFile(join(dir, 'save.json'), old)
      await fs.writeFile(join(dir, name), fork)
      expect(await call('save', upgraded)).toBe(true)
      expect(await fs.readFile(join(dir, name), 'utf8')).toBe(fork)
      expect(await fs.readFile(join(dir, name.replace('.json', '-1.json')), 'utf8')).toBe(old)
      expect(await call('read-backup', '../' + name)).toMatchObject({ ok: false })
    })
  })
  it('没有副本写权限时读档、覆盖、恢复均不会破坏原件，临时文件清理完毕', async () => {
    await desktop(async (dir, call, prevent) => {
      await fs.writeFile(join(dir, 'save.json'), old)
      await fs.writeFile(join(dir, ordinary), other)
      prevent()
      await expect(call('load')).rejects.toThrow('denied')
      await expect(call('save', upgraded)).rejects.toThrow('denied')
      expect(await call('restore', ordinary)).toMatchObject({ ok: false })
      expect(await fs.readFile(join(dir, 'save.json'), 'utf8')).toBe(old)
      expect(await fs.readdir(dir)).toHaveLength(2)
    })
  })
  it('无站和站内新版不增加文件', async () => {
    await desktop(async (dir, call) => {
      await fs.writeFile(join(dir, 'save.json'), other)
      expect(await call('load')).toBe(other)
      expect(await call('save', upgraded)).toBe(true)
      expect(await call('load')).toBe(upgraded)
      expect(await fs.readdir(dir)).toEqual(['save.json'])
    })
  })
})

import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stationBackupName, stationBackupStamp, stationBackupTime } from '../../../apps/desktop/src/shared/stationBackup'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createInitialState } from '../src/state'
import { runSaveModule } from './helpers/save-shell'

const name = 'save-station-workshop-123.json'
const second = 'save-station-workshop-123-1.json'
const handover = 'save-station-handover-123.json'
const verified = { version: 2, frontier: {}, siege: {}, campaign: { verification: { version: 1 } } }
const snapshot = (playerStation: unknown) => JSON.stringify({ savedAtWallMs: 123, state: { playerStation } })

describe('工位升级前的副本归类', () => {
  it.each([
    ['v1', { ...verified, version: 1 }],
    ['crew', { ...verified, crew: { version: 1, teams: [{}] }, development: { version: 1 } }],
    ['operations', { ...verified, development: { version: 1 } }],
    ['frontier', { ...verified, development: { costVersion: 2 }, frontier: undefined }],
    ['siege', { ...verified, siege: undefined }],
    ['handover', { ...verified, campaign: {} }],
    ['workshop', verified],
  ] as const)('优先保留 %s 原件', (kind, station) => {
    const raw = snapshot(station)
    expect(stationBackupStamp(raw)).toBe(123)
    const file = stationBackupName(123, 1, raw)
    expect(file).toBe('save-station-' + kind + '-123-1.json')
    expect(stationBackupTime(file)).toBe(123)
  })

  it('无站、缺少交班依据的残片、已升级和未知版本均不建工位副本', () => {
    for (const station of [undefined, { version: 2 }, { ...verified, workshopVersion: 1 },
      { ...verified, workshopVersion: 2 }, { ...verified, version: 3 }]) {
      expect(stationBackupStamp(snapshot(station))).toBeUndefined()
    }
  })
})

interface Bridge {
  load(): Promise<string | null>
  save(text: string): Promise<boolean>
  backup(text: string): Promise<{ ok: boolean; name?: string }>
  listBackups(): Promise<{ backups: { name: string; savedAtWallMs?: number }[] }>
  readBackup(file: string): Promise<{ ok: boolean; text?: string }>
  restore(file: string): Promise<{ ok: boolean }>
}

const primary = 'whale:idle:save'
const prefix = 'whale:idle:station-v1:'
const regular = Array.from({ length: 30 }, (_, i) => 'save-20261201-1200' + String(i).padStart(2, '0') + '.json')
const earlier = snapshot({ ...verified, campaign: {} })
const fork = snapshot(verified)

function oldSave() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.playerStation = createPlayerStationGame()
  expect(state.playerStation).toMatchObject({ version: 2, workshopVersion: 1 })
  const raw = JSON.parse(serializeSaveFile(state, 123))
  for (const field of ['workshopVersion', 'orders', 'contract', 'workshop']) delete raw.state.playerStation[field]
  return '\uFEFF' + JSON.stringify(raw, null, 2)
}

async function roundTrip(bridge: Bridge, original: string) {
  const loaded = await bridge.load()
  expect(loaded).toBe(original.slice(1))
  expect(await bridge.readBackup(second)).toEqual({ ok: true, text: original })
  const { state } = loadSaveFile(loaded!)
  expect(state.playerStation).toMatchObject({ version: 2, workshopVersion: 1, campaign: { verification: { version: 1 } } })
  state.wallet.isk = 4567
  const upgraded = serializeSaveFile(state, 456)
  expect(stationBackupStamp(upgraded)).toBeUndefined()
  expect(await bridge.save(upgraded)).toBe(true)
  const saved = await bridge.backup(upgraded)
  expect(saved.ok).toBe(true)
  expect(await bridge.backup(original)).toEqual({ ok: true, name: second })
  const list = (await bridge.listBackups()).backups
  expect(list).toHaveLength(33)
  expect(list.slice(0, 3).map(b => b.name).sort()).toEqual([name, second, handover].sort())
  expect(list.find(b => b.name === second)?.savedAtWallMs).toBe(123)
  expect((await bridge.readBackup(name)).text).toBe(fork)
  expect((await bridge.readBackup(handover)).text).toBe(earlier)
  expect((await bridge.readBackup('../' + second)).ok).toBe(false)
  expect((await bridge.restore(second)).ok).toBe(true)
  expect(await bridge.load()).toBe(original.slice(1))
  expect((await bridge.restore(saved.name!)).ok).toBe(true)
  const resumed = loadSaveFile((await bridge.load())!).state
  expect(resumed.wallet.isk).toBe(4567)
  expect(resumed.playerStation).toEqual(state.playerStation)
  expect((await bridge.readBackup(second)).text).toBe(original)
}

function web(entries: Map<string, string>, full = false) {
  const localStorage = {
    get length() { return entries.size },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    removeItem: (key: string) => entries.delete(key),
    setItem(key: string, value: string) {
      if (full && key.startsWith(prefix)) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
      entries.set(key, value)
    },
  }
  return runSaveModule<{ saveBridge: Bridge }>('apps/desktop/src/renderer/src/game/storage.ts', {
    '../i18n/locale': { tr: (id: string) => id }, './saveWriter': { canWriteSave: () => true }, './saveGuard': {
      noteSaveFileWriteFailed: () => {},
    },
  }, { window: { localStorage, setTimeout, clearTimeout }, TextEncoder }).saveBridge
}

describe('工位升级保留同刻分叉、交班原件及普通备份的 30 个名额', () => {
  it('网页可读回带字节序标记的原件，回退后可恢复新进度', async () => {
    const original = oldSave()
    const entries = new Map([[primary, original], [prefix + name, fork], [prefix + handover, earlier]])
    for (const file of regular) entries.set('whale:idle:backup:' + file, '{}')
    await roundTrip(web(entries), original)
    expect(entries.get(prefix + second)).toBe(original)
  })

  it('网页副本配额不足时不挤掉原有备份，也不覆盖主档', async () => {
    const entries = new Map([[primary, fork], [prefix + handover, earlier]])
    for (const file of regular) entries.set('whale:idle:backup:' + file, '{}')
    const before = new Map(entries)
    const bridge = web(entries, true)
    await expect(bridge.load()).rejects.toThrow('ui.storage.002')
    expect(await bridge.save(snapshot({ ...verified, workshopVersion: 1 }))).toBe(false)
    expect(entries).toEqual(before)
  })

  it('桌面预加载桥与主进程在隔离目录内可回退、恢复并逐字读回两份原件', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'whale-station-workshop-'))
    try {
      const original = oldSave()
      await fs.writeFile(join(dir, 'save.json'), original)
      await fs.writeFile(join(dir, name), fork)
      await fs.writeFile(join(dir, handover), earlier)
      for (const file of regular) await fs.writeFile(join(dir, file), '{}')
      type Handler = (event: null, data?: string) => Promise<unknown>
      const handlers = new Map<string, Handler>()
      let bridge!: Bridge
      const electron = {
        app: { getPath: () => dir },
        ipcMain: { handle: (id: string, fn: Handler) => handlers.set(id, fn) },
        ipcRenderer: { invoke: (id: string, data?: string) => handlers.get(id)!(null, data) },
        contextBridge: { exposeInMainWorld: (key: string, api: Bridge) => { if (key === 'whale') bridge = api } },
      }
      runSaveModule('apps/desktop/src/main/index.ts', { electron, '@whale/data': { L10N: {} } })
      runSaveModule('apps/desktop/src/preload/index.ts', { electron })
      await roundTrip(bridge, original)
      expect(await fs.readFile(join(dir, second), 'utf8')).toBe(original)
    } finally {
      for (const file of await fs.readdir(dir)) await fs.unlink(join(dir, file))
      await fs.rmdir(dir)
    }
  })
})

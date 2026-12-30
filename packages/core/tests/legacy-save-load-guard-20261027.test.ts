import { describe, expect, it, vi } from 'vitest'
import { createInitialState, CURRENT_STATE_VERSION } from '../src/state'
import { loadSaveFile, SaveError, serializeSaveFile } from '../src/save'
import { bumpIronmanSeq } from '../src/ironman'
import { gameSaveMethods } from './helpers/save-shell'

describe('旧版本拒读后的外壳保存保护', () => {
  it.each([24, 30, CURRENT_STATE_VERSION + 1])('v%s 被拒后原文不变，玩家明确放行前不保存', async (version) => {
    const file = JSON.parse(serializeSaveFile(createInitialState({ nowWallMs: 0, seed: 21 }), 0))
    file.version = version
    const original = JSON.stringify(file)
    let stored = original
    const save = vi.fn(async (text: string) => { stored = text; return true })
    const ensureSaveInterval = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const probe = gameSaveMethods(['start', 'loadSaveRescueCandidate', 'saveWriteState', 'persist', 'createSaveSnapshot', 'persistSnapshot', 'allowSaveAfterLoadError'], {
      createInitialState, loadSaveFile, SaveError, serializeSaveFile, bumpIronmanSeq,
      saveStorageProbe: () => ({ ok: true }), canWriteSave: () => true,
      saveBridge: { load: async () => stored, save },
      migrateDeprecatedAmmo: vi.fn(), wormholeNormalizeLegacyTemp: vi.fn(),
      repairDeprecatedModules: vi.fn(), repairMisplacedWarehouseModules: vi.fn(), repairHoldForbiddenCargo: vi.fn(),
      requestPersistentStorage: vi.fn(), noteSaveWriteFailed: vi.fn(),
      tr: (id: string) => id, addLog: vi.fn(), window: { addEventListener: vi.fn() },
    })
    Object.assign(probe, {
      state: createInitialState({ nowWallMs: 0, seed: 1 }), savePaused: false, saveUnavailable: false,
      winCache: { reset: vi.fn() }, ensurePump: vi.fn(), ensureSaveInterval,
      notify: vi.fn(), installWormholeTestApi: vi.fn(), installPlanetaryTestApi: vi.fn(),
    })
    const engine = probe as unknown as {
      state: ReturnType<typeof createInitialState>
      start(): Promise<void>
      saveWriteState(): string
      persist(): Promise<boolean>
      allowSaveAfterLoadError(): Promise<boolean>
    }
    try {
      await expect(engine.start()).rejects.toThrow()
      expect(engine.saveWriteState()).toBe('paused')
      expect(await engine.persist()).toBe(false)
      expect(ensureSaveInterval).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
      expect(stored).toBe(original)
      expect(await engine.allowSaveAfterLoadError()).toBe(true)
      expect(save).toHaveBeenCalledTimes(1)
      expect(ensureSaveInterval).toHaveBeenCalledTimes(1)
      expect(loadSaveFile(stored).state.version).toBe(CURRENT_STATE_VERSION)
    } finally {
      error.mockRestore()
    }
  })

  it('主档损坏时读取上上次自动救援副本，并在玩家确认前暂停写回', async () => {
    const makeSave = (isk: number): string => {
      const file = JSON.parse(serializeSaveFile(createInitialState({ nowWallMs: 0, seed: 22 }), 0)) as { state: { wallet: { isk: number } } }
      file.state.wallet.isk = isk
      return JSON.stringify(file)
    }
    const oldest = makeSave(222)
    const newer = makeSave(333)
    const saved = vi.fn(async () => true)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const probe = gameSaveMethods(['start', 'loadSaveRescueCandidate', 'ironmanLoadCheck', 'saveWriteState', 'persist', 'createSaveSnapshot', 'persistSnapshot'], {
      createInitialState, loadSaveFile, SaveError, serializeSaveFile, bumpIronmanSeq,
      saveStorageProbe: () => ({ ok: true }), canWriteSave: () => true,
      saveBridge: {
        load: async () => '{broken', save: saved,
        listSaveRescues: async () => ({ ok: true, rescues: [
          { name: 'save-rescue-0.json', size: oldest.length, wallMs: 1000 },
          { name: 'save-rescue-1.json', size: newer.length, wallMs: 2000 },
        ] }),
        readSaveRescue: async (name: string) => ({ ok: true, text: name.endsWith('-0.json') ? oldest : newer }),
      },
      migrateDeprecatedAmmo: vi.fn(), wormholeNormalizeLegacyTemp: vi.fn(),
      repairDeprecatedModules: vi.fn(), repairMisplacedWarehouseModules: vi.fn(), repairHoldForbiddenCargo: vi.fn(),
      requestPersistentStorage: vi.fn(), noteSaveWriteFailed: vi.fn(),
      tr: (id: string) => id, addLog: vi.fn(), window: { addEventListener: vi.fn() },
    })
    Object.assign(probe, {
      state: createInitialState({ nowWallMs: 0, seed: 1 }), savePaused: false, saveUnavailable: false,
      saveRecoveryLoaded: false, winCache: { reset: vi.fn() }, ensurePump: vi.fn(), ensureSaveInterval: vi.fn(),
      notify: vi.fn(), installWormholeTestApi: vi.fn(), installPlanetaryTestApi: vi.fn(),
      wormholeTestEnabled: () => true,
      ironmanLoadCheck: vi.fn(async () => ({ ok: true, rescue: false })),
    })
    const engine = probe as unknown as { start(): Promise<void>; state: ReturnType<typeof createInitialState>; saveWriteState(): string; saveRecoveryLoaded: boolean }
    try {
      await engine.start()
      expect(engine.state.wallet.isk).toBe(222)
      expect(engine.saveWriteState()).toBe('paused')
      expect(engine.saveRecoveryLoaded).toBe(true)
      expect(saved).not.toHaveBeenCalled()
    } finally {
      error.mockRestore()
      warn.mockRestore()
    }
  })
})

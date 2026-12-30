import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AUTO_BACKUP_INTERVAL_MS,
  cloudAutoBackupGate,
  readCloudAutoBackupSettings,
  readCloudAutoBackupState,
  recordCloudAutoBackupBaseline,
  releaseCloudSaveOperation,
  tryAcquireCloudSaveOperation,
  writeCloudAutoBackupSettings,
} from '../../../apps/desktop/src/renderer/src/features/cloud/cloudAutoBackup'

function store() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

afterEach(() => {
  releaseCloudSaveOperation()
  vi.restoreAllMocks()
})

describe('scheduled cloud backup safety', () => {
  it('defaults to opt-in and accepts only supported intervals', () => {
    const storage = store()
    expect(readCloudAutoBackupSettings(storage)).toEqual({ enabled: false, intervalMs: DEFAULT_AUTO_BACKUP_INTERVAL_MS })
    writeCloudAutoBackupSettings({ enabled: true, intervalMs: 1234 }, storage)
    expect(readCloudAutoBackupSettings(storage)).toEqual({ enabled: true, intervalMs: DEFAULT_AUTO_BACKUP_INTERVAL_MS })
  })

  it('keeps a per-account baseline for conflict-safe uploads', () => {
    const storage = store()
    recordCloudAutoBackupBaseline('https://one.example', 7, 12, storage)
    const state = readCloudAutoBackupState('https://one.example', 7, storage)
    expect(state).toMatchObject({ baselineVersion: 12, status: 'ready' })
    expect(readCloudAutoBackupState('https://two.example', 7, storage).baselineVersion).toBeUndefined()
  })

  it('serializes manual and scheduled save operations', () => {
    expect(tryAcquireCloudSaveOperation()).toBe(true)
    expect(tryAcquireCloudSaveOperation()).toBe(false)
    releaseCloudSaveOperation()
    expect(tryAcquireCloudSaveOperation()).toBe(true)
  })

  it('requires a manual decision before replacing an existing cloud version', () => {
    expect(cloudAutoBackupGate(0, undefined)).toBeNull()
    expect(cloudAutoBackupGate(1, undefined)).toBe('manual')
    expect(cloudAutoBackupGate(4, 4)).toBeNull()
    expect(cloudAutoBackupGate(5, 4)).toBe('conflict')
    expect(cloudAutoBackupGate(0, 4)).toBe('conflict')
  })
})

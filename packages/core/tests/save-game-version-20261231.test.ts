import { afterEach, describe, expect, it } from 'vitest'
import { createInitialState } from '../src/state'
import { loadSaveFile, SaveError, serializeSaveFile, setCurrentGameVersion } from '../src/save'

describe('存档部署版本保护', () => {
  afterEach(() => setCurrentGameVersion(null))

  it('当前部署写入版本号并可正常读回', () => {
    setCurrentGameVersion('42')
    const state = createInitialState({ nowWallMs: 0, seed: 42 })
    const text = serializeSaveFile(state, 100)
    expect(JSON.parse(text).gameVersion).toBe('42')
    expect(loadSaveFile(text).state.character.name).toBe(state.character.name)
  })

  it('读取未来部署版本时拒绝读档并给出更新提示', () => {
    setCurrentGameVersion('42')
    const text = serializeSaveFile(createInitialState({ nowWallMs: 0, seed: 43 }), 100)
    setCurrentGameVersion('41')
    try {
      loadSaveFile(text)
      throw new Error('expected future save to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(SaveError)
      expect((error as SaveError).code).toBe('GAME_VERSION')
      expect((error as Error).message).toContain('游戏版本过旧')
    }
  })

  it('没有部署版本字段的旧档继续兼容', () => {
    setCurrentGameVersion('42')
    const state = createInitialState({ nowWallMs: 0, seed: 44 })
    const file = JSON.parse(serializeSaveFile(state, 100)) as Record<string, unknown>
    delete file.gameVersion
    expect(loadSaveFile(JSON.stringify(file)).state.character.name).toBe(state.character.name)
  })
})

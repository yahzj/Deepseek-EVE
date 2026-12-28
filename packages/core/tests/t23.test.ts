/**
 * v23 序章·苏醒：prologue 新档默认（零资金/鲣鱼带伤/磷虾预装民用舰炮）
 * 与 v22→v23 迁移（补 onboarding/importantTasks）回归测试。
 */
import { describe, expect, it } from 'vitest'
import { createInitialState, DEFAULT_START_ISK } from '../src/index'
import { CURRENT_STATE_VERSION } from '../src/state'

describe('v23 序章·苏醒', () => {
  it('prologue 新档：零资金，驾驶带伤的鲣鱼，磷虾预装民用舰炮，仓库有 150 发动能弹药，序章从第 0 步开始', () => {
    const s = createInitialState({ nowWallMs: 0, seed: 1, prologue: true })
    expect(s.version).toBe(CURRENT_STATE_VERSION)
    expect(s.wallet.isk).toBe(0)
    expect(s.shipId).toBe('sh-falconet')
    expect(s.fleet['sh-falconet']!.durability).toBe(0.8)
    expect(s.fleet['sh-falconet']!.armorPct).toBe(0.8)
    expect(s.fleet['sandcat']!.durability).toBe(1)
    expect(Object.keys(s.moduleBay).length).toBe(0)
    expect(s.fleet.sandcat!.fitted.high).toEqual(['mod-turret-civ', null])
    expect(s.warehouse.items).toEqual({ 'ammo-kinetic-l': 150 })
    expect(s.onboarding.step).toBe(0)
    expect(Object.keys(s.importantTasks).length).toBe(0)
  })

  it('经典开局（默认）：历史行为不变（10k 资金/磷虾/预置炮台与弹药），序章按「已完成」计', () => {
    const s = createInitialState({ nowWallMs: 0, seed: 1 })
    expect(s.wallet.isk).toBe(DEFAULT_START_ISK)
    expect(s.shipId).toBe('sandcat')
    expect(s.moduleBay['mod-turret-kin-1']).toBe(1)
    expect(s.warehouse.items['ammo-kinetic-l']).toBe(60)
    // 2026-09-17 教程重做：经典开局/老档不再有「教程未开始」这一态 ⇒ 一律 99（见 OnboardingState）
    expect(s.onboarding.step).toBe(99)
  })

})

import { describe, expect, it } from 'vitest'
import { STATION_STAGE_GOALS, cleanStationCampaign, createStationCampaign, declareStationIndependence, reconcileStationCampaign, stationCampaignView } from '../src/playerStation/campaign'

const verified = {
  transfer: () => ({ prosperity: 250, callsign: '试验号', kind: 'drill' as const, peaceful: true, deployed: 744, destroyed: 742, ammo: 23000 }),
  chronicle: {
    observe() {},
    snapshot: () => ({
      clockMs: 0, entries: 0, residents: 200, size: 25, research: 0, guardMs: 0, defenses: 0, escorts: 0, focus: 'research' as const,
      cells: (['power', 'life-support', 'service', 'manufacturing'] as const).map((kind, position) =>
        ({ kind, position, level: 1, status: 'idle' as const })),
    }),
  },
}

describe('第二阶段成果与独立确认', () => {
  it('无条件时不能跳过经营、团队与安全目标', () => {
    const state = createStationCampaign(), host = { fulfilled: () => false, prosperity: () => 250 }
    expect(declareStationIndependence(state, host)).toEqual({ ok: false, reason: 'requirements' })
    expect(state.independent).toBe(false)
    expect(state.achieved).toEqual([])
  })
  it('目标只登记一次，已完成经历保留但不会自动宣布独立', () => {
    const state = createStationCampaign(), achieved = new Set<string>(['settlement', 'research'])
    const host = { fulfilled: (goal: string) => achieved.has(goal) }
    reconcileStationCampaign(state, host); reconcileStationCampaign(state, host)
    expect(state.achieved).toEqual(['settlement', 'research'])
    achieved.clear(); reconcileStationCampaign(state, host)
    expect(state.achieved).toEqual(['settlement', 'research']); expect(state.independent).toBe(false)
  })
  it('旧档八项齐备也要按确认时的繁荣值重验，缺分或掉分不落交班记录', () => {
    const state = cleanStationCampaign({ version: 1, achieved: [...STATION_STAGE_GOALS], independent: false })
    const historyOnly = { fulfilled: () => false }
    expect(declareStationIndependence(state, historyOnly)).toEqual({ ok: false, reason: 'requirements' })
    let prosperity = 250
    const host = { ...verified, ...historyOnly, prosperity: () => prosperity }
    expect(stationCampaignView(state, host).canDeclare).toBe(true)
    prosperity = 249
    expect(stationCampaignView(state, host).canDeclare).toBe(false)
    expect(declareStationIndependence(state, host)).toEqual({ ok: false, reason: 'requirements' })
    expect(state).toEqual({ version: 1, verification: { version: 1 }, achieved: [...STATION_STAGE_GOALS], independent: false })
    prosperity = 250
    expect(declareStationIndependence(state, host)).toEqual({ ok: true })
    prosperity = 0
    expect(stationCampaignView(state, host)).toMatchObject({ independent: true, canDeclare: false })
    expect(declareStationIndependence(state, host)).toEqual({ ok: false, reason: 'completed' })
  })
  it('纪事为空也可凭当前站况显式确认，无材料/资产/外交接口或奖励重复入口', () => {
    const state = createStationCampaign(), host = { ...verified, fulfilled: () => false, prosperity: () => 250 }
    expect(stationCampaignView(state, host).canDeclare).toBe(true)
    expect(state.achieved).toEqual([])
    expect(declareStationIndependence(state, host)).toEqual({ ok: true })
    const snapshot = structuredClone(state)
    expect(declareStationIndependence(state, host)).toEqual({ ok: false, reason: 'completed' })
    expect(state).toEqual(snapshot)
    expect(cleanStationCampaign(JSON.parse(JSON.stringify(state)))).toEqual(state)
  })
  it('视图不泄露引用，读档拒绝未知/重复目标和未达成独立态', () => {
    const state = createStationCampaign(), host = { fulfilled: () => false }
    stationCampaignView(state, host).goals[0].achieved = true
    expect(state.achieved).toEqual([])
    for (const raw of [{ ...state, achieved: ['unknown'] }, { ...state, achieved: [STATION_STAGE_GOALS[0], STATION_STAGE_GOALS[0]] },
      { ...state, independent: true }, { ...state, independent: 'true' }]) expect(() => cleanStationCampaign(raw)).toThrow()
  })
})

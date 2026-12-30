import { describe, expect, it } from 'vitest'
import {
  STATION_COURSE_MS, advanceStationResearch, advanceStationTraining, cleanStationResearch, cleanStationTraining,
  createStationResearch, createStationTraining, researchParallelLines, stationResearchCommand,
  stationTrainingCommand, stationTrainingJobs, stationTrainingView,
} from '../src/playerStation/index'
import type { StationResearchHost, StationTrainingHost } from '../src/playerStation/index'

describe('空间站重复建筑并行线', () => {
  it('服务中心按建筑工位并行安排基础课程，旧宿主仍保持单线兼容', () => {
    const state = createStationTraining(6)
    const host: StationTrainingHost = {
      residents: () => [0, 1], available: () => true, ready: () => true,
      serviceCells: () => [{ cellIndex: 2, slots: 1 }, { cellIndex: 7, slots: 1 }],
    }
    expect(stationTrainingCommand(state, host, { kind: 'enqueue', course: 'engineer', count: 2 })).toEqual({ ok: true })
    expect(stationTrainingJobs(state)).toHaveLength(2)
    expect(new Set(stationTrainingJobs(state).map(job => job.cellIndex)).size).toBe(2)
    expect(stationTrainingView(state, host)).toMatchObject({ seatCount: 2, seatUsed: 2 })
    advanceStationTraining(state, host, STATION_COURSE_MS)
    expect(state.qualifications.slice(0, 2)).toEqual(['engineer', 'engineer'])
    expect(state.active).toBeUndefined()
    expect(cleanStationTraining(JSON.parse(JSON.stringify(state)), [0, 1], 6)).toEqual(state)
  })

  it('研究室按所有建筑的工位总和开放并行科研，基础研究室也能各开一线', () => {
    const state = createStationResearch()
    const host: StationResearchHost = {
      researchers: () => [0, 1, 2], personAvailable: () => true,
      facilityAvailable: cell => [3, 4, 5].includes(cell), powered: () => true,
      slots: () => 1, permitted: () => true,
    }
    expect(stationResearchCommand(state, host, { kind: 'assign', cellIndex: 3, personIndex: 0, projectId: 'station-expansion-1' })).toEqual({ ok: true })
    expect(stationResearchCommand(state, host, { kind: 'parallel', cellIndex: 4, personIndex: 1, projectId: 'station-power-2' })).toEqual({ ok: true })
    expect(stationResearchCommand(state, host, { kind: 'parallel', cellIndex: 5, personIndex: 2, projectId: 'station-life-2' })).toEqual({ ok: true })
    expect(researchParallelLines(state)).toHaveLength(2)
    expect(researchParallelLines(state).map(line => line.slot)).toEqual([0, 0])
    const copy = cleanStationResearch(JSON.parse(JSON.stringify(state)))
    expect(researchParallelLines(copy)).toHaveLength(2)
    advanceStationResearch(state, host, 60 * 60_000)
    expect(state.archives['station-power-2']?.progressMs).toBeGreaterThan(0)
    expect(state.archives['station-life-2']?.progressMs).toBeGreaterThan(0)
  })

  it('同一高等级研究室按工位数限制线数，不能占用同一工位', () => {
    const state = createStationResearch()
    const host: StationResearchHost = {
      researchers: () => [0, 1, 2], personAvailable: () => true,
      facilityAvailable: cell => cell === 3, powered: () => true,
      slots: () => 2, permitted: () => true,
    }
    expect(stationResearchCommand(state, host, { kind: 'assign', cellIndex: 3, personIndex: 0, projectId: 'station-expansion-1' })).toEqual({ ok: true })
    expect(stationResearchCommand(state, host, { kind: 'parallel', cellIndex: 3, personIndex: 1, projectId: 'station-power-2' })).toEqual({ ok: true })
    expect(stationResearchCommand(state, host, { kind: 'parallel', cellIndex: 3, personIndex: 2, projectId: 'station-life-2' })).toEqual({ ok: false, reason: 'facility' })
    expect(researchParallelLines(state)).toHaveLength(1)
  })
})

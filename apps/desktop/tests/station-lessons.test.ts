import { describe, expect, it } from 'vitest'
import { stationLessonGoal } from '../src/renderer/src/features/stations/stationLessonGoal'

function progress(training: { engineers: number; researchers: number; ordinary: number; active?: unknown }) {
  const facilities = new Set(['power', 'life-support', 'service', 'research'])
  return {
    runtime: { g: {
      active: true,
      plan: undefined,
      mining: { runs: [] },
      history: { refiningPeak: 0, manufacturingPeak: 0 },
      crew: { teams: [] },
    } },
    milestones: {
      alert: false, full: false, scienceStarted: false, facilities,
      allows: () => true,
    },
    view: { built: true, receptionReady: true, projects: [], facilityOptions: {} },
    summary: { waiting: false, missing: [] },
    population: { residents: 1, plan: undefined, trip: undefined, reserved: 0, freeBeds: 1 },
    training,
    text: (id: string) => id,
  } as never
}

describe('空间站教程资格推进', () => {
  it('首门基础工程课程完成后进入生产教程，不继续停留在首门课程', () => {
    expect(stationLessonGoal(progress({ engineers: 1, researchers: 0, ordinary: 0 })).id).toBe('industry')
  })

  it('首门基础研究课程完成后进入科研教程', () => {
    expect(stationLessonGoal(progress({ engineers: 0, researchers: 1, ordinary: 0 })).id).toBe('lab')
  })

  it('两类资格齐备后仍从科研教程开始', () => {
    expect(stationLessonGoal(progress({ engineers: 1, researchers: 1, ordinary: 0 })).id).toBe('lab')
  })

  it('还没有任何资格时继续提示安排第一门课', () => {
    expect(stationLessonGoal(progress({ engineers: 0, researchers: 0, ordinary: 1 })).id).toBe('staff')
  })
})

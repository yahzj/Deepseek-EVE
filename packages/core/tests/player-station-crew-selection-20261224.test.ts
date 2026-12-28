import { describe, expect, it } from 'vitest'
import { advanceStationCrew, cleanStationCrew, createStationCrew, stationCrewCommand, stationCrewNextEventMs,
  stationCrewView, type CrewTeam, type StationCrewHost } from '../src/playerStation/crew'
import { crewTalentOptions, progressTalent, repeatQualification, teamTalentOptions, validTraining,
  type CrewTalent } from '../src/playerStation/crewTraining'
import { acceptSelection, advanceSelection, beginSelection, canBeginSelection, CREW_SELECTION_MS as duration,
  selectionRemainingMs, selectionView, stopSelection, validSelection, type SelectionSupport } from '../src/playerStation/crewSelection'

const target: CrewTalent = { attribute: 'engineering', path: 'specialist', quality: 3 }
const host: StationCrewHost = {
  residents: () => [0, 1, 2], personAvailable: () => true, ready: () => true, trainingReady: () => true,
  ship: () => ({ tier: 1, home: true, available: true, trainingTags: [] }),
  claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
}

function make(n = 1, qualified = false) {
  const state = createStationCrew()
  state.sequence = n - 1
  expect(stationCrewCommand(state, host, { kind: 'create', shipId: 'ship' }).ok).toBe(true)
  const team = state.teams[0]
  if (qualified) {
    team.activity = 'idle'
    team.qualificationMs = 1_800_000
  }
  return team
}

const key = (t: CrewTalent) => t.attribute + t.path
const hit = (t: CrewTalent) => key(t) === key(target) && t.quality === target.quality
const draw = (n: number, round: number, support: SelectionSupport = 0) =>
  crewTalentOptions('crew-' + n, round, { target, support })
function sample(test: (n: number) => boolean) {
  for (let n = 1; n <= 10000; n++) if (test(n)) return n
  throw new Error('缺少选拔样本')
}
function read(team: CrewTeam): CrewTeam {
  const back = JSON.parse(JSON.stringify(team))
  expect(validTraining(back)).toBe(true)
  return back
}

describe('舰员自动选拔', () => {
  it('每轮两个不同方向，定向只改变目标出现率，候选各自抽品质', () => {
    const count = 40000
    for (const support of [0, 1, 2] as const) {
      let included = 0, matched = 0, duplicate = 0, doubleTop = 0
      const levels = [0, 0, 0, 0], directions = new Map<string, number>()
      for (let n = 1; n <= count; n++) {
        const pair = draw(n, 1, support)
        if (key(pair[0]) === key(pair[1])) duplicate++
        if (pair.some(t => key(t) === key(target))) included++
        if (pair.some(hit)) matched++
        if (pair.every(t => t.quality === 3)) doubleTop++
        for (const t of pair) {
          levels[t.quality]++
          directions.set(key(t), (directions.get(key(t)) ?? 0) + 1)
        }
      }
      const chance = [.25, .5, .75][support]
      expect(duplicate).toBe(0)
      expect(directions.size).toBe(8)
      for (const [id, total] of directions) {
        expect(Math.abs(total / count - (id === key(target) ? chance : (2 - chance) / 7))).toBeLessThan(.01)
      }
      levels.forEach((total, i) => expect(Math.abs(total / (2 * count) - [.5, .3, .15, .05][i])).toBeLessThan(.01))
      expect(Math.abs(matched / count - chance * .05)).toBeLessThan(.004)
      expect(Math.abs(doubleTop / count - .0025)).toBeLessThan(.001)
      console.info('选拔读数', { support, count, included, matched, levels, duplicate })
    }
  })

  it('两项不能拼接达标，逐轮保留每方向最高品质，不设第四十轮保底', () => {
    const n = sample(i => Array.from({ length: 60 }, (_, j) => draw(i, j + 1)).every(pair => !pair.some(hit)))
    let team = make(n)
    const original = structuredClone(team)
    expect(beginSelection(team, target)).toBe(true)
    const best = new Map<string, CrewTalent>()
    for (let round = 1; round <= 60; round++) {
      for (const t of draw(n, round)) if (t.quality > (best.get(key(t))?.quality ?? -1)) best.set(key(t), t)
      expect(advanceSelection(team, duration, 0)).toBe(duration)
      team = read(team)
      expect(team.selection!.rounds).toBe(round)
      expect(selectionView(team, 0)!.best).toEqual([...best.values()])
    }
    expect(best.size).toBe(8)
    expect(team).toMatchObject(original)
    const cross = make(sample(i => draw(i, 1).some(t => key(t) === key(target) && t.quality < 3)
      && draw(i, 1).some(t => t.quality === 3)))
    beginSelection(cross, target)
    advanceSelection(cross, duration, 0)
    expect(cross.talent).toBeUndefined()
    expect(cross.selection!.best).toHaveLength(2)
  })

  it('断电、支持降档、停选与丢船不重抽，改目标等本轮完成后先检查已有候选', () => {
    const n = sample(i => !draw(i, 1, 2).some(hit) && !draw(i, 2, 2).some(hit))
    let team = make(n)
    beginSelection(team, target)
    expect(advanceSelection(team, duration + 1, 2, .9)).toBe(duration + 1)
    const next = { ...team.selection!.best[0].talent, quality: 0 as const }
    expect(beginSelection(team, next)).toBe(true)
    expect(team.selection!.current).toEqual({ target, support: 2 })
    expect(team.selection!.remainder).toBeGreaterThan(0)
    const frozen = read(team)
    for (const support of [undefined, 0, 1] as const) {
      expect(selectionRemainingMs(team, support)).toBe(Infinity)
      expect(advanceSelection(team, 8 * duration, support)).toBe(0)
      expect(team).toEqual(frozen)
    }
    delete team.shipId
    team = read(team)
    expect(canBeginSelection(team)).toBe(false)
    expect(advanceSelection(team, duration, 2)).toBe(0)
    expect(stopSelection(team)).toBe(true)
    team = read(team)
    expect(beginSelection(team, next)).toBe(false)
    team.shipId = 'new-ship'
    expect(advanceSelection(team, duration, 2)).toBe(0)
    expect(beginSelection(team, next)).toBe(true)
    const remaining = selectionRemainingMs(team, 2, .8)
    advanceSelection(team, remaining - 1, 2, .8)
    expect(team.talent).toBeUndefined()
    expect(advanceSelection(team, duration, 2, .8)).toBe(1)
    expect(team.selection).toBeUndefined()
    expect(team.selectionResult).toMatchObject({ manual: false, target: next, rounds: 2 })
    expect(key(read(team).talent!)).toBe(key(next))
    expect(advanceSelection(team, duration, 2)).toBe(0)
  })

  it('同刻先按原条件命中，支持升级不改已开工的轮次，批量推进只收达标前的工时', () => {
    const n = sample(i => draw(i, 1).some(hit) && !draw(i, 1, 2).some(hit))
    const team = make(n)
    beginSelection(team, target)
    advanceSelection(team, 1, 0)
    beginSelection(team, { ...target, attribute: 'command' })
    expect(advanceSelection(team, duration * 40, 2)).toBe(duration - 1)
    expect(read(team).talent).toEqual(target)
    expect(team.selectionResult).toMatchObject({ rounds: 1, target, chosen: { source: { support: 0 } } })
    expect(beginSelection(team, target)).toBe(false)
    const id = sample(i => !draw(i, 1, 1).some(hit) && draw(i, 3, 1).some(hit) && !draw(i, 2, 1).some(hit))
    const batch = make(id)
    beginSelection(batch, target)
    let split = read(batch)
    expect(advanceSelection(batch, duration * 20, 1, .6)).toBe(duration * .6 * 3)
    for (let i = 0; i < 3; i++) {
      advanceSelection(split, 31, 1, .6)
      split = read(split)
      advanceSelection(split, duration * .6 - 31, 1, .6)
    }
    expect(read(split)).toEqual(read(batch))
  })

  it('已考核手选队带入保留项，命中无需再抽，未考核队看不到手动候选', () => {
    const team = make(5, true)
    const old = teamTalentOptions(team)[0]
    repeatQualification(team, 0)
    team.qualificationMs = 1_800_000
    team.activity = 'idle'
    const best = teamTalentOptions(team).filter(t => key(t) === key(old)).sort((a, b) => b.quality - a.quality)[0]
    expect(beginSelection(team, old)).toBe(true)
    expect(read(team).talent).toEqual(best)
    expect(team.selectionResult!.rounds).toBe(0)
    expect(team.qualificationMs).toBe(1_800_000)
    const fresh = make(5)
    beginSelection(fresh, old)
    expect(selectionView(fresh, 1)?.best).toEqual([])
    expect(acceptSelection(fresh, 0)).toBe(false)
    expect(fresh.talent).toBeUndefined()
    for (const field of ['growth', 'progressMs', 'qualificationMs'] as const) {
      const used = make()
      used[field] = 1
      expect(beginSelection(used, target)).toBe(false)
    }
  })

  it('停选保留，手动锁定只接受真实下标；成长或换船后校验自动来源', () => {
    const n = sample(i => !draw(i, 1).some(hit) && draw(i, 1).some(t => t.path === 'versatile'))
    let team = make(n)
    beginSelection(team, target)
    advanceSelection(team, duration + 2, 0)
    stopSelection(team)
    team = read(team)
    const view = selectionView(team, 0)!
    expect(view).toMatchObject({ stopped: true, remainingMs: null, chance: .0125, expectedMs: 40 * 3600000 })
    for (const choice of [-1, .5, 2, NaN]) expect(acceptSelection(team, choice)).toBe(false)
    const index = view.best.findIndex(t => t.path === 'versatile')
    const picked = { ...view.best[index] }
    view.best[index].quality = 0
    expect(acceptSelection(team, index)).toBe(true)
    expect(acceptSelection(team, index)).toBe(false)
    expect(read(team).talent).toEqual(picked)
    expect(team.selectionResult).toMatchObject({ manual: true, rounds: 1 })
    team.growth = 6
    team.attributes.engineering = 6
    team.shipId = 'new'
    progressTalent(team, 'damage-control')
    expect(read(team).talentStudy).toHaveLength(1)
    team.talent!.quality = picked.quality === 3 ? 2 : 3
    expect(validTraining(team)).toBe(false)
  })

  it.each([false, true])('真实队列与存档，已考核=%s，选拔不占培训席，失船停工、换船后只考核一次', qualified => {
    const n = sample(i => !crewTalentOptions('crew-' + i).some(hit) && draw(i, 1, 2).some(hit))
    const cell = { cellIndex: 5, online: true, level: 3, factor: .9 }
    const facilities: StationCrewHost = { ...host, selectionCells: () => [cell],
      seats: () => [{ cellIndex: 1, slot: 0, online: true }] }
    let state = createStationCrew()
    state.sequence = n - 1
    const reload = () => { state = cleanStationCrew(JSON.parse(JSON.stringify(state)), facilities) }
    const view = () => stationCrewView(state, facilities)
    expect(stationCrewCommand(state, facilities, { kind: 'create', shipId: 'ship' }).ok).toBe(true)
    const teamId = state.teams[0].id
    if (qualified) advanceStationCrew(state, facilities, 1_800_000)
    const select = { kind: 'select', teamId, target } as const
    expect(stationCrewCommand(state, facilities, select).ok).toBe(true)
    expect(view().seatUsed).toBe(0)
    expect(view().teams[0].selectionView).toMatchObject({ durationMs: 1620000, chance: .0375, cellIndex: 5 })
    advanceStationCrew(state, facilities, 1)
    delete state.teams[0].shipId
    reload()
    expect(stationCrewNextEventMs(state, facilities)).toBe(Infinity)
    expect(stationCrewCommand(state, facilities, { kind: 'stopSelection', teamId }).ok).toBe(true)
    reload()
    expect(stationCrewCommand(state, facilities, select).ok).toBe(false)
    expect(stationCrewCommand(state, facilities, { kind: 'bind', teamId, shipId: 'replacement' }).ok).toBe(true)
    expect(stationCrewCommand(state, facilities, select).ok).toBe(true)
    cell.level = 2
    advanceStationCrew(state, facilities, duration)
    cell.level = 3
    expect(stationCrewNextEventMs(state, facilities)).toBe(1619999)
    advanceStationCrew(state, facilities, 1619999)
    reload()
    expect(state.teams[0]).toMatchObject({ talent: target, selectionResult: { rounds: 1, manual: false } })
    expect(state.teams[0].selection).toBeUndefined()
    expect(view().seatUsed).toBe(qualified ? 0 : 1)
    expect(state.teams[0].qualificationMs).toBe(qualified ? 1_800_000 : 0)
    expect(stationCrewNextEventMs(state, facilities)).toBe(qualified ? Infinity : 1_800_000)
    advanceStationCrew(state, facilities, 1_800_000)
    reload()
    expect(state.teams[0]).toMatchObject({ activity: 'idle', growth: 0, qualificationMs: 1_800_000 })
    expect(view().seatUsed).toBe(0)
    expect(view().retraining.drives).toBe(0)
  })

  it('拒绝坏轮次、错队候选、伪造品质、缺失冻结条件和重复方向', () => {
    const n = sample(i => !draw(i, 1, 1).some(hit))
    const team = make(n)
    beginSelection(team, target)
    advanceSelection(team, duration + 1, 1)
    expect(validTraining(team)).toBe(true)
    for (const patch of [{ progressMs: duration }, { progressMs: -1 }, { remainder: 2520 }, { current: undefined },
      { current: { support: 3, target } }, { rounds: 0 }, { rounds: .1 }, { best: [] }, { extra: 1 },
      { best: [team.selection!.best[0], team.selection!.best[0]] }]) {
      expect(validSelection({ ...team, selection: { ...team.selection!, ...patch } } as CrewTeam)).toBe(false)
    }
    expect(validTraining({ ...team, qualificationMs: 5000 })).toBe(false)
    expect(validTraining({ ...team, id: 'crew-100001' })).toBe(false)
    const forged = read(team)
    forged.selection!.best[0].talent.quality = forged.selection!.best[0].talent.quality === 3 ? 0 : 3
    expect(validTraining(forged)).toBe(false)
    acceptSelection(team, 0)
    expect(validTraining(team)).toBe(true)
    team.selectionResult!.chosen.round = 2
    expect(validTraining(team)).toBe(false)
  })
})

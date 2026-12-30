import type { PlayerStationPopulation } from './populationTypes'

export type PopulationWorkGroup =
  | 'rescue' | 'transit' | 'crew' | 'training' | 'construction' | 'research'
  | 'production' | 'mining' | 'held' | 'rotation' | 'standby' | 'idle'

export interface PopulationUnitSummary {
  total: number
  residents: number
  availableResidents: number
  absent: number
  transit: number
  dormant: number
  reserved: number
  qualifications: { ordinary: number; engineer: number; researcher: number }
}

export interface PopulationWorkUnits extends PopulationUnitSummary {
  occupied: number
  available: number
  groups: Record<PopulationWorkGroup, number>
}

export interface PopulationWorkAssignments {
  crew?: ReadonlySet<number>
  training?: ReadonlySet<number>
  construction?: ReadonlySet<number>
  research?: ReadonlySet<number>
  production?: ReadonlySet<number>
  mining?: ReadonlySet<number>
  held?: ReadonlySet<number>
  rotation?: ReadonlySet<number>
}

const GROUPS: readonly PopulationWorkGroup[] = [
  'rescue', 'transit', 'crew', 'training', 'construction', 'research',
  'production', 'mining', 'held', 'rotation', 'standby', 'idle',
]

function emptyGroups(): Record<PopulationWorkGroup, number> {
  return Object.fromEntries(GROUPS.map(group => [group, 0])) as Record<PopulationWorkGroup, number>
}

function absentSet(value: ReadonlySet<number> | readonly number[] = []) {
  return value instanceof Set ? value : new Set(value)
}

/**
 * 将旧版逐单位人口账汇总为稳定的批量读数。
 * 业务模块仍可使用旧索引完成岗位互斥，玩家界面和统计只消费这里的单位数量。
 */
export function populationUnitSummary(state: PlayerStationPopulation, absent: ReadonlySet<number> | readonly number[] = []): PopulationUnitSummary {
  const away = absentSet(absent)
  const summary: PopulationUnitSummary = {
    total: state.people.length,
    residents: 0,
    availableResidents: 0,
    absent: 0,
    transit: 0,
    dormant: 0,
    reserved: 0,
    qualifications: { ordinary: 0, engineer: 0, researcher: 0 },
  }
  for (const [index, person] of state.people.entries()) {
    if (person.status === 'dormant') {
      summary.dormant++
      continue
    }
    if (person.status === 'resident') {
      summary.residents++
      if (away.has(index)) summary.absent++
      else summary.availableResidents++
    } else {
      summary.reserved++
      summary.transit++
    }
  }
  return summary
}

/**
 * 按实际用途生成互斥的人口单位分组。每个单位只出现在一个分组中，
 * 用于人口页、离线摘要和批量岗位统计，避免为 300 个单位生成逐行界面。
 */
export function populationWorkUnits(
  state: PlayerStationPopulation,
  qualifications: readonly (string | null)[] = [],
  assignments: PopulationWorkAssignments = {},
  absent: ReadonlySet<number> | readonly number[] = [],
): PopulationWorkUnits {
  const base = populationUnitSummary(state, absent)
  const away = absentSet(absent)
  const groups = emptyGroups()
  const qualified = { ordinary: 0, engineer: 0, researcher: 0 }
  const occupiedGroups = new Set<PopulationWorkGroup>([
    'crew', 'training', 'construction', 'research', 'production', 'mining', 'held',
  ])
  const order: readonly [PopulationWorkGroup, ReadonlySet<number> | undefined][] = [
    ['crew', assignments.crew],
    ['training', assignments.training],
    ['construction', assignments.construction],
    ['research', assignments.research],
    ['production', assignments.production],
    ['mining', assignments.mining],
    ['held', assignments.held],
    ['rotation', assignments.rotation],
  ]

  for (const [index, person] of state.people.entries()) {
    if (person.status === 'dormant') continue
    const qualification = qualifications[index] === 'engineer' || qualifications[index] === 'researcher'
      ? qualifications[index] : 'ordinary'
    if (person.status === 'resident' && !away.has(index)) qualified[qualification]++

    let group: PopulationWorkGroup
    if (person.status === 'resident' && away.has(index)) group = 'rescue'
    else if (person.status !== 'resident') group = 'transit'
    else group = order.find(([, ids]) => ids?.has(index))?.[0] ?? (qualification === 'ordinary' ? 'idle' : 'standby')
    groups[group]++
  }

  const available = groups.idle + groups.standby + groups.rotation
  const occupied = GROUPS.reduce((sum, group) => sum + (occupiedGroups.has(group) ? groups[group] : 0), 0)
  return {
    ...base,
    availableResidents: base.availableResidents,
    qualifications: qualified,
    occupied,
    available,
    groups,
  }
}

export function populationGroupUnits(summary: PopulationWorkUnits, group: PopulationWorkGroup): number {
  return summary.groups[group]
}

import { describe, expect, it } from 'vitest'
import {
  createStationPopulation,
  populationUnitSummary,
  populationWorkUnits,
  rescuePopulationUnits,
} from '../src/playerStation'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import type { PlayerStationGame } from '../src/playerStation/gameTypes'

describe('population unit ledger', () => {
  it('aggregates legacy population slots without changing their status ledger', () => {
    const population = createStationPopulation(8)
    population.people[0] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    population.people[1] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    population.people[2] = { status: 'processing', receiveMs: 0 }
    population.people[3] = { status: 'protected', receiveMs: 0 }
    const before = structuredClone(population)

    const summary = populationUnitSummary(population, [1])
    expect(summary).toMatchObject({ total: 8, residents: 2, availableResidents: 1, absent: 1, reserved: 2, dormant: 4 })
    expect(population).toEqual(before)
  })

  it('assigns each resident unit to one work group', () => {
    const population = createStationPopulation(12)
    for (let index = 0; index < 9; index++) population.people[index] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    const result = populationWorkUnits(population,
      [null, 'engineer', 'researcher', null, 'engineer', null, null, null, null],
      {
        crew: new Set([0]),
        training: new Set([1]),
        construction: new Set([2]),
        research: new Set([3]),
        production: new Set([4]),
        mining: new Set([5]),
        rotation: new Set([6]),
        held: new Set([7]),
      },
      [8],
    )

    expect(result.groups).toMatchObject({
      crew: 1, training: 1, construction: 1, research: 1, production: 1,
      rescue: 1, mining: 1, rotation: 1,
    })
    expect(result.groups.held).toBe(1)
    expect(result.occupied).toBe(7)
    expect(result.available).toBe(1)
    expect(Object.values(result.groups).reduce((sum, units) => sum + units, 0)).toBe(9)
  })

  it('summarizes rescue batches in population units', () => {
    const game = { siege: { rescue: { batch: {
      source: 1, takenAt: 0, guards: 2, chased: true,
      workers: [{ id: 2, cell: 1, slot: 0, work: 'manufacturing' }, { id: 3, cell: 1, slot: 1, work: 'refining' }],
      sheltered: [2], trip: { kind: 'rescue', phase: 'returning', endAt: 1, legMs: 1, seats: 2, aboard: [3] },
      guild: { endAt: 1, people: [] }, clear: { missionId: 1, people: [] },
    } } } } as unknown as PlayerStationGame

    expect(rescuePopulationUnits(game)).toEqual({ missing: 2, sheltered: 1, aboard: 1, guild: 0, clear: 0, atSource: 0 })
  })
})

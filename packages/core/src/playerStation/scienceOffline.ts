import { advanceStationResearch, scienceTiming, type StationResearch, type StationResearchHost } from './research'

export interface ScienceOfflineStats {
  covered: Record<string, number>
  alternate: Record<string, number>
}

const sessions = new WeakMap<StationResearch, ScienceOfflineStats>()

export function beginScienceOffline(state: StationResearch) {
  const stats: ScienceOfflineStats = { covered: {}, alternate: {} }
  sessions.set(state, stats)
  return () => {
    sessions.delete(state)
    return stats
  }
}

export function advanceReportedResearch(state: StationResearch, host: StationResearchHost, elapsed: number) {
  const stats = elapsed > 0 && host.science && state.assignment && sessions.get(state)
  if (!stats || !state.queue.some(id => state.program?.goals[id]?.cover)) {
    return advanceStationResearch(state, host, elapsed)
  }
  const { seats, next } = scienceTiming(state, host)
  advanceStationResearch(state, host, elapsed)
  const delta = Math.min(next, elapsed)
  if (!delta) return
  const alternate = seats.find(row => row.alternate && !row.block)
  if (!alternate) return
  stats.alternate[alternate.id] = (stats.alternate[alternate.id] ?? 0) + delta
  const waiting = seats.find(row => !row.second && row.block === 'material')
  if (waiting) stats.covered[waiting.id] = (stats.covered[waiting.id] ?? 0) + delta
}

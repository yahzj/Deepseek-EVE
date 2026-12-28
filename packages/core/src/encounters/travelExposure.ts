import type { SimContext } from '../types'
import type { GameState } from '../state'
import { shortestTravelPath } from '../travel'

export function constructionExposure(state: GameState, ctx: SimContext) {
  const t = state.transit, run = t.delivery?.construction
  if (!t.active || !run || !t.fromGalaxy || !t.toGalaxy || state.departure) return null
  return timedRouteExposureOf(ctx, t.fromGalaxy, t.toGalaxy, run.fullLegMs, run.fullLegMs - (t.finishAtGameMs - state.gameMs))
}

export function timedRouteExposureOf(ctx: SimContext, from: string, to: string, durationMs: number, progressMs: number): { galaxyId: string; remainingMs: number } | null {
  const route = shortestTravelPath(ctx, from, to)
  const total = route.hopMinutes.reduce((sum, value) => sum + value, 0)
  if (!total || !(durationMs > 0)) return null
  let end = 0
  for (let i = 0; i < route.hopMinutes.length; i++) {
    end += durationMs * route.hopMinutes[i]! / total
    if (progressMs >= end && i + 1 < route.hopMinutes.length) continue
    const a = route.galaxies[i]!, b = route.galaxies[i + 1]!
    return { galaxyId: (ctx.galaxies.get(a)?.security ?? 1) < (ctx.galaxies.get(b)?.security ?? 1) ? a : b, remainingMs: Math.max(1, Math.ceil(end - progressMs)) }
  }
  return null
}

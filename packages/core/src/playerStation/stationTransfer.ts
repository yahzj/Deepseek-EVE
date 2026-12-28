import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { DevelopmentReason } from './development'
import { industryComplete, industrySlots } from './industryLines'
import { researchCompleted } from './research'
import { canPowerWork } from './runtime'

export interface TransferOrder {
  kind: 'transfer'
  work: 'refining' | 'manufacturing'
  cellIndex: number
  slot: number
  toCell: number
  toSlot: number
}

export function transferOptions(rt: Runtime) {
  const { g } = rt
  if (!g.active || !g.station.built || !researchCompleted(g.research, 'station-transfer')) return []
  const stopped = g.frontier.disruption?.service === 'industry' || !rt.ready()
  return (['refining', 'manufacturing'] as const).flatMap(work => {
    const host = work === 'refining' ? rt.refiningHost : rt.manufacturingHost
    const runs = g[work].runs
    const free = stopped ? [] : g.station.cells.flatMap(({ cellIndex, enabled, kind }) => {
      if (kind !== (work === 'refining' ? 'refinery' : 'manufacturing') || !enabled
        || !host.facilityAvailable(cellIndex) || !canPowerWork(g.station, rt.host, cellIndex)) return []
      return Array.from({ length: industrySlots(host, cellIndex) }, (_, slot) => slot).flatMap(slot => {
        if (host.damageHeld?.(cellIndex, slot) || host.manualHandover?.(cellIndex, slot)
          || runs.some(r => r.cellIndex === cellIndex && (r.slot ?? 0) === slot && (r.personIndex !== undefined || r.waitingFor !== undefined))
          || g.workshop?.lanes.some(l => l.seat?.cellIndex === cellIndex && l.seat.slot === slot)) return []
        return [{ toCell: cellIndex, toSlot: slot }]
      })
    })
    return runs.flatMap(run => {
      const { cellIndex, slot = 0, personIndex } = run
      if (!host.damageHeld?.(cellIndex, slot) || industryComplete(run) || personIndex === undefined
        || !host.personAvailable(personIndex) || host.manualHandover?.(cellIndex, slot)) return []
      return [{ work, cellIndex, slot, paused: run.paused, progressMs: run.progressMs, cycleMs: run.cycleMs,
        itemId: 'itemId' in run ? run.itemId : Object.keys(run.output)[0],
        stopped, targets: free.filter(t => t.toCell !== cellIndex) }]
    })
  })
}

export function transferIndustry(rt: Runtime, order: TransferOrder): { ok: true } | { ok: false; reason: DevelopmentReason } {
  const { work, cellIndex, slot, toCell, toSlot } = order
  if (!researchCompleted(rt.g.research, 'station-transfer')) return { ok: false, reason: 'research' }
  const source = transferOptions(rt).find(r => r.work === work && r.cellIndex === cellIndex && r.slot === slot)
  if (!source?.targets.some(t => t.toCell === toCell && t.toSlot === toSlot)) return { ok: false, reason: 'facility' }
  const runs = rt.g[work].runs
  const run = runs.find(r => r.cellIndex === cellIndex && (r.slot ?? 0) === slot)!
  const old = runs.findIndex(r => r.cellIndex === toCell && (r.slot ?? 0) === toSlot)
  if (old !== -1) runs.splice(old, 1)
  run.cellIndex = toCell
  run.slot = toSlot
  delete run.stalled
  return { ok: true }
}

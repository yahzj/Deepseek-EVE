import { prepareDrill, handoverView, confirmDrill } from '../../../../../../../packages/core/src/playerStation/handover'
import { compareDrillAmmo, simulateHandover } from '../../../../../../../packages/core/src/playerStation/handoverDrill'
import type { AmmoPair, DrillReport } from '../../../../../../../packages/core/src/playerStation/drillDebrief'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'

type Outcome = ReturnType<typeof confirmDrill> | 'defeat' | 'cancelled' | 'error'

export type DrillPreview = NonNullable<Awaited<ReturnType<typeof compareDrillAmmo>>>

export async function previewStationAmmo(runtime: Runtime, pair: AmmoPair, progress: (n: number) => void, signal: AbortSignal) {
  return compareDrillAmmo(runtime, pair, progress, () => signal.aborted)
}

export async function runStationDrill(runtime: Runtime, progress: (n: number) => void, signal: AbortSignal,
  report?: (report: DrillReport) => void): Promise<Outcome> {
  if (signal.aborted) return 'cancelled'
  try {
    const block = handoverView(runtime).drillBlock
    if (block) return block
    const plan=prepareDrill(runtime)
    const result=await simulateHandover(runtime,progress,()=>signal.aborted,report)
    if (signal.aborted) return 'cancelled'
    if (!result.passed) return result.reason ?? 'defeat'
    return confirmDrill(runtime,plan,result)
  } catch { return 'error' }
}

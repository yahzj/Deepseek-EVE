import { offlineCapMsOf } from '../offlineCap'
import { workRemaining } from './adjacency'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { scienceTiming } from './research'
import { researchSupplyInputs } from './researchSupply'
import { experiment, type ScienceBill } from './scienceCatalog'
import { supplyWindow } from './scienceRuntime'

type Seat = ReturnType<typeof scienceTiming>['seats'][number]

function stockDuration(seats: Seat[], free: ScienceBill, duration: number) {
  const support: Record<string, number> = {}
  const pending = seats.flatMap(row => {
    const { id, job, target, factor, block } = row
    const group = experiment(id, job.progressMs)
    if (!group || block && block !== 'material') return []
    if (block) {
      support[id] = 0
      return []
    }
    support[id] = Math.min(duration, workRemaining(job, target, factor))
    const from = row.bill ? job.progressMs : group.until
    return [{ row, from, at: workRemaining(job, from, factor) }]
  })
  // 同时领料按实际席位顺序，已开组不再扣料。
  while (pending.length) {
    let next = 0
    for (let i = 1; i < pending.length; i++) if (pending[i].at < pending[next].at) next = i
    const cursor = pending[next]
    const { id, job, factor } = cursor.row
    const group = experiment(id, cursor.from)
    if (!group || cursor.at >= support[id]) {
      pending.splice(next, 1)
      continue
    }
    if (Object.keys(group.bill).some(key => (free[key] ?? 0) < group.bill[key])) {
      support[id] = cursor.at
      pending.splice(next, 1)
      continue
    }
    for (const key in group.bill) free[key] -= group.bill[key]
    cursor.from = group.until
    cursor.at = workRemaining(job, cursor.from, factor)
  }
  return support
}

export function researchSupplyView(rt: Runtime) {
  const duration = offlineCapMsOf(rt.state)
  const { demand, reserve } = supplyWindow(rt, duration)
  const { seats } = scienceTiming(rt.g.research, rt.researchHost)
  const { plan, recipes, materials } = researchSupplyInputs(rt, demand, reserve)
  const support = stockDuration(seats, Object.fromEntries(plan.map(row => [row.id, row.free])), duration)
  const studies = seats.map(({ id, missing, target, job }) => ({
    id, missing, remaining: target - job.progressMs, support: support[id],
  }))
  const paths = recipes.map(part => {
    const projects = seats.filter(row => support[row.id] !== undefined && (row.bill || row.missing || row.until < row.target)
      && experiment(row.id, row.job.progressMs)?.bill[part.id])
      .map(row => row.id)
    return { ...part, projects }
  }).sort((a, b) => Number(seats.some(row => row.missing === b.id)) - Number(seats.some(row => row.missing === a.id)))
  return { duration, studies, plan, paths, materials }
}

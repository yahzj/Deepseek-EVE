import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { StationMilestones } from './stationMilestones'

type LessonText = (id: string, params?: Record<string, string | number>) => string

interface Progress {
  runtime: Runtime
  milestones: StationMilestones
  view: ReturnType<Runtime['view']>
  summary: ReturnType<Runtime['supplyView']>
  population: ReturnType<Runtime['populationView']>
  training: ReturnType<Runtime['trainingView']>
  text: LessonText
}

export function stationLessonGoal({ runtime, milestones, view, summary, population, training, text }: Progress) {
  const { g } = runtime
  const goal = (id: string, note?: string) => ({ id, note })
  if (!g.active) return goal('start')
  if (!view.built) {
    if (view.bodyPaused || view.project?.paused) return goal('frame', text('ui.stationLesson.049'))
    if (!view.bodyApproved) return goal('frame')
    if (view.project) return goal('plan', text('ui.stationLesson.052'))
    if (summary.waiting) return goal('haul', text('ui.stationLesson.051'))
    if (summary.missing.length) return goal('stock', text('ui.stationLesson.050', { p1: summary.missing.length }))
    return goal('haul')
  }
  if (milestones.alert) return goal('defend')
  for (const [kind, id] of [['power', 'power'], ['life-support', 'life'], ['service', 'service']] as const) {
    if (milestones.facilities.has(kind)) continue
    if (g.plan?.queue.some(job => job.facility === kind)) return goal('plan', text('ui.stationLesson.054'))
    const project = view.projects.find(job => job.kind === kind)
    return goal(id, project && text('ui.stationLesson.053', { p1: text(view.facilityOptions[kind].nameId) }))
  }
  if (!view.receptionReady) return goal('service', text('ui.stationLesson.111'))
  if (!population.residents) return population.plan || population.trip || population.reserved
    ? goal('arrival', text('ui.stationLesson.057')) : goal('receive')
  if (milestones.full) return goal('watch')
  if (!training.engineers && !training.researchers) {
    if (!training.ordinary && !training.lines.length && !population.plan && population.freeBeds > 0) return goal('receive', text('ui.stationLesson.058'))
    return goal('staff')
  }
  // 首门课程完成后按已经具备的资格继续引导。生产路线可以先采矿，科研路线
  // 仍会提示研究室和另一类资格，避免把玩家留在“安排第一门课”这张旧卡上。
  if (!training.engineers) return goal('lab', text('ui.stationLesson.061'))
  if (!training.researchers && !g.mining.runs.length && !g.history.refiningPeak && !g.history.manufacturingPeak) return goal('industry')
  if (!milestones.scienceStarted) return goal('lab', !milestones.facilities.has('research') ? text('ui.stationLesson.061') : undefined)
  if (!g.mining.runs.length && !g.history.refiningPeak && !g.history.manufacturingPeak) return goal('industry')
  if (milestones.allows('crew') && !g.crew.teams.length) return goal('crew')
  return goal('watch')
}

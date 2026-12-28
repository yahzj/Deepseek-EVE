import { useState } from 'react'
import { BookOpen, Bot, Crosshair, Factory, Flame, GraduationCap, Magnet, Orbit, Pickaxe, Radar, Rocket, ShoppingCart, Truck, Wrench } from 'lucide-react'
import { FIRST_TASKS, firstTaskText, type GameState } from '@whale/core'
import { tr, type Locale } from '../i18n/locale'
import { LessonCard } from '../ui/LessonCard'
import { sessionPick, setSessionPick } from '../ui/sessionView'
import type { TaskJump } from './FirstTasks'

type Instruction = [title: string, body: string, jump?: number]
const lessons: Record<string, [typeof Radar, Instruction[]]> = {
  'first-scan': [Radar, [
    ['ui.firstLesson.001', 'ui.firstLesson.101', 0],
    ['ui.firstLesson.003', 'ui.firstLesson.102', 0],
    ['ui.firstLesson.005', 'ui.firstLesson.006'],
  ]],
  'first-mine': [Pickaxe, [
    ['ui.firstLesson.007', 'ui.firstLesson.008', 0],
    ['ui.firstLesson.009', 'ui.firstLesson.010', 1],
    ['ui.firstLesson.011', 'ui.firstLesson.103', 2],
  ]],
  'first-refine': [Flame, [
    ['ui.firstLesson.013', 'ui.firstLesson.014'],
    ['ui.firstLesson.015', 'ui.firstLesson.104', 0],
    ['ui.firstLesson.017', 'ui.firstLesson.105', 0],
  ]],
  'first-bounty': [Crosshair, [
    ['ui.firstLesson.019', 'ui.firstLesson.020', 0],
    ['ui.firstLesson.021', 'ui.firstLesson.022', 1],
    ['ui.firstLesson.023', 'ui.firstLesson.024'],
  ]],
  'first-repair': [Wrench, [
    ['ui.firstLesson.025', 'ui.firstLesson.106', 0],
    ['ui.firstLesson.027', 'ui.firstLesson.107', 0],
  ]],
  'first-salvage': [Magnet, [
    ['ui.firstLesson.029', 'ui.firstLesson.108', 0],
    ['ui.firstLesson.031', 'ui.firstLesson.032', 1],
  ]],
  'first-skill': [GraduationCap, [
    ['ui.firstLesson.033', 'ui.firstLesson.034', 0],
    ['ui.firstLesson.035', 'ui.firstLesson.109', 0],
  ]],
  'first-ai': [Bot, [
    ['ui.firstLesson.037', 'ui.firstLesson.038'],
    ['ui.firstLesson.039', 'ui.firstLesson.040', 0],
  ]],
  'first-produce': [Factory, [
    ['ui.firstLesson.041', 'ui.firstLesson.042', 0],
    ['ui.firstLesson.043', 'ui.firstLesson.044', 1],
  ]],
  'first-order': [ShoppingCart, [
    ['ui.firstLesson.045', 'ui.firstLesson.110', 0],
    ['ui.firstLesson.047', 'ui.firstLesson.048', 0],
  ]],
  'first-ship': [Rocket, [
    ['ui.firstLesson.049', 'ui.firstLesson.050', 0],
    ['ui.firstLesson.051', 'ui.firstLesson.052', 1],
    ['ui.firstLesson.053', 'ui.firstLesson.054'],
  ]],
  'first-haul': [Truck, [
    ['ui.firstLesson.055', 'ui.firstLesson.056', 0],
    ['ui.firstLesson.057', 'ui.firstLesson.111', 1],
  ]],
  'first-wormhole': [Orbit, [
    ['ui.firstLesson.059', 'ui.firstLesson.112', 0],
    ['ui.firstLesson.061', 'ui.firstLesson.062', 1],
  ]],
}

export function firstLessonSteps(id: string, jumps: readonly TaskJump[], go?: (jump: TaskJump) => void) {
  const lesson = lessons[id]
  if (!lesson) return []
  const [Icon, instructions] = lesson
  return instructions.map(([title, body, index]) => {
    const jump = index === undefined ? undefined : jumps[index]
    return {
      Icon, title: tr(title), body: tr(body),
      extra: jump && go && <button type="button" className="ex-ob-link" onClick={() => go(jump)}>
        {tr('ui.FirstTasks.029', { p1: tr(jump.labelId) })} ›
      </button>,
    }
  })
}

export function FirstTaskLesson({ id, ready, jumps, go }: {
  id: string
  ready: boolean
  jumps: readonly TaskJump[]
  go?: (jump: TaskJump) => void
}) {
  const key = 'first.lesson.' + id
  const saved = sessionPick(key)
  const [open, setOpen] = useState<boolean | undefined>(undefined)
  const steps = firstLessonSteps(id, jumps, go)
  if (!steps.length) return null
  if (!(open ?? (!ready && saved !== 'skip'))) {
    return <div className="wh-first-resume">
      {ready && <strong role="status">{tr('ui.lesson.002')}</strong>}
      <button className="app-btn is-small" type="button" onClick={() => {
        setSessionPick(key, null)
        setOpen(true)
      }}><BookOpen size={14} aria-hidden />{tr('ui.lesson.005')}</button>
    </div>
  }
  return <LessonCard inline label={tr('ui.lesson.006')} steps={steps}
    initialStep={Number(saved) || 0} onMove={i => setSessionPick(key, String(i))}
    onClose={() => { setOpen(false); setSessionPick(key, 'skip') }} finishLabel={tr('ui.lesson.004')} />
}

export function FirstTaskReview({ state, locale }: { state: GameState; locale: Locale }) {
  const [replay, setReplay] = useState('')
  const done = FIRST_TASKS.filter(task => state.importantTasks[task.id]?.done && lessons[task.id])
  const selected = done.find(task => task.id === replay)
  if (!done.length) return null
  return <>
    <details className="wh-first-review">
      <summary>{tr('ui.lesson.003')} · {done.length}</summary>
      <div>{done.map(task => <button key={task.id} type="button" className="app-btn is-small" onClick={() => setReplay(task.id)}>
        {firstTaskText(task, locale, 'title')}
      </button>)}</div>
    </details>
    {selected && <LessonCard label={firstTaskText(selected, locale, 'title')} steps={firstLessonSteps(selected.id, [])} onClose={() => setReplay('')} />}
  </>
}

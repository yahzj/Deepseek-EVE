import { useEffect, useRef, useState } from 'react'
import { BedDouble, BookOpen, ChevronRight, ClipboardList, Clock, FlaskConical, GraduationCap, Hammer, HeartPulse,
  Pickaxe, Route, Shield, Ship, Truck, Users, UsersRound, Zap } from 'lucide-react'
import { LessonCard } from '../../ui/LessonCard'
import { sessionPick, setSessionPick } from '../../ui/sessionView'
import { stationText as text } from './PlayerStationGameSupport'
import { sectionLabel, type SectionOf, type StationSection } from './StationSections'
import { stationRequirement, type StationMilestones } from './stationMilestones'
import type { StationTab } from './PlayerStationGamePage'
import { stationLessonGoal } from './stationLessonGoal'
export { stationLessonGoal } from './stationLessonGoal'

type Destination = { [T in StationTab]: { tab: T; section: SectionOf<T> } }[StationTab]
type Lesson = { id: string; Icon: typeof Route; title: string; body: string } & (Destination | { tab?: never; section?: never })
const lessons: Lesson[] = [
  { id: 'start', Icon: Route, title: 'ui.stationLesson.001', body: 'ui.stationLesson.002' },
  { id: 'frame', Icon: Hammer, title: 'ui.stationLesson.003', body: 'ui.stationLesson.101', tab: 'construction', section: 'deck' },
  { id: 'stock', Icon: ClipboardList, title: 'ui.stationLesson.005', body: 'ui.stationLesson.006', tab: 'construction', section: 'plan' },
  { id: 'haul', Icon: Truck, title: 'ui.stationLesson.007', body: 'ui.stationLesson.008', tab: 'construction', section: 'logistics' },
  { id: 'plan', Icon: Clock, title: 'ui.stationLesson.009', body: 'ui.stationLesson.102', tab: 'construction', section: 'plan' },
  { id: 'power', Icon: Zap, title: 'ui.stationLesson.011', body: 'ui.stationLesson.103', tab: 'construction', section: 'deck' },
  { id: 'life', Icon: BedDouble, title: 'ui.stationLesson.013', body: 'ui.stationLesson.014', tab: 'construction', section: 'deck' },
  { id: 'service', Icon: HeartPulse, title: 'ui.stationLesson.015', body: 'ui.stationLesson.104', tab: 'construction', section: 'deck' },
  { id: 'receive', Icon: Users, title: 'ui.stationLesson.017', body: 'ui.stationLesson.105', tab: 'population', section: 'reception' },
  { id: 'arrival', Icon: Ship, title: 'ui.stationLesson.019', body: 'ui.stationLesson.106', tab: 'population', section: 'reception' },
  { id: 'staff', Icon: GraduationCap, title: 'ui.stationLesson.021', body: 'ui.stationLesson.107', tab: 'population', section: 'training' },
  { id: 'industry', Icon: Pickaxe, title: 'ui.stationLesson.023', body: 'ui.stationLesson.024', tab: 'production', section: 'mining' },
  { id: 'lab', Icon: FlaskConical, title: 'ui.stationLesson.025', body: 'ui.stationLesson.108', tab: 'research', section: 'lab' },
  { id: 'crew', Icon: UsersRound, title: 'ui.stationLesson.027', body: 'ui.stationLesson.028', tab: 'crew', section: 'create' },
  { id: 'defend', Icon: Shield, title: 'ui.stationLesson.029', body: 'ui.stationLesson.109', tab: 'security', section: 'defense' },
  { id: 'watch', Icon: ClipboardList, title: 'ui.stationLesson.031', body: 'ui.stationLesson.110', tab: 'construction', section: 'watch' },
]

type Props = {
  milestones: StationMilestones
  built: boolean
  goal: ReturnType<typeof stationLessonGoal>
  go?: (tab: StationTab, section: StationSection) => void
}

export function StationLessons({ milestones, built, goal, go }: Props) {
  const [open, setOpen] = useState(false)
  const prompted = useRef<string>()
  const current = lessons.findIndex(item => item.id === goal.id)
  const label = text('ui.lesson.008')
  const lesson = lessons[current] ?? lessons[0]
  const title = text(lesson.title)
  const lessonKey = `station.lesson.${lesson.id}`
  const close = () => {
    setOpen(false)
    setSessionPick(lessonKey, 'seen')
  }
  useEffect(() => {
    if (!go || prompted.current === lesson.id) return
    const initial = prompted.current === undefined
    prompted.current = lesson.id
    if (initial && lesson.id === 'watch') {
      setSessionPick(lessonKey, 'seen')
      return
    }
    if (sessionPick(lessonKey) !== 'seen') {
      setSessionPick(lessonKey, 'seen')
      setOpen(true)
    }
  }, [go, lesson.id, lessonKey])
  const available = lesson.tab && go && milestones.allows(lesson.tab, lesson.section)
  const need = !go ? 'ui.stationLesson.059'
    : lesson.tab && !available ? stationRequirement(lesson.tab, lesson.section, built) : undefined
  return <>
    <button type="button" className="app-btn is-small wh-station-lesson" data-station-lesson={goal.id}
      aria-haspopup="dialog" onClick={() => setOpen(true)} title={goal.note ?? title}>
      <BookOpen size={15} aria-hidden />{text('ui.stationLesson.048', { p1: title })}
    </button>
    {open && <LessonCard label={label} onClose={close} steps={[{
      title: text(lesson.title), body: text(lesson.body), Icon: lesson.Icon,
      extra: <>
        <strong className="ex-ob-wallet">{goal.note ?? text('ui.lesson.009')}</strong>
        {available && <button type="button" className="ex-ob-link" onClick={() => { close(); go(lesson.tab, lesson.section) }}>
          {text('ui.FirstTasks.029', { p1: sectionLabel(lesson.tab, lesson.section, built) })}<ChevronRight size={14} aria-hidden />
        </button>}
        {need && <p className="app-dim">{text('ui.lesson.010')} · {text(need)}</p>}
      </>,
    }]} />}
  </>
}

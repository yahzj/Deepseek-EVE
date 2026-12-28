import { useId } from 'react'
import { Crosshair, Minus, Plus, RotateCcw, ScanEye } from 'lucide-react'
import { seats, vote, votesLeft } from './duelModel'
import { D } from './duelText'
import type { Layout, Seat } from './duelTypes'

export function seatName(seat: Seat) {
  return [D.seatDock, D.seatLab, D.seatTrade][seat]
}

export function layoutText(layout: Layout) {
  return D.summary(layout.votes.join(' / '), seatName(layout.insider))
}

function Dock() {
  return (
    <>
      <path opacity=".4" d="M15 57 79 30 145 57 79 85Z M28 60 79 39 131 60 79 81Z M79 31V15 M33 49V28 M126 49V28" />
      <g fill="rgb(var(--wui-bg-panel))">
        <path d="m20 42 8-3 11 4v17l-8 5-11-5z m102 1 11-4 8 3v18l-11 5-8-5z" />
        <path d="m47 30 11-5 6 3v19l-10 4-7-3z m49-2 6-3 11 5v18l-7 3-10-4z" />
        <path d="m45 45 13-9h12l9-15 9 15h13l13 9-11 12-13 4-11 18-11-18-13-4z" />
        <path d="m45 45 24 5 10-29 11 29 24-5-16 10-10-1-9 25-9-25-10 1z" />
      </g>
      <path strokeWidth="2" d="m59 45 8-5m32 5-8-5M31 49v9m99-9v9M79 40v14" />
      <path opacity=".6" d="M20 42l11 5 8-4m83 0 8 4 11-5M39 69l17 7m64-7-17 7" />
    </>
  )
}

function Lab() {
  return (
    <>
      <g opacity=".45">
        <path d="M46 27 80 8l34 19v38L80 84 46 65z M40 46h80 M80 7v77" strokeDasharray="3 3" />
        <circle cx="80" cy="46" r="31" />
      </g>
      {[0, 60, 120].map((a) => (
        <g key={a} transform={'rotate(' + a + ' 80 46)'}>
          <ellipse cx="80" cy="46" rx="43" ry="17" />
          <circle cx="37" cy="46" r="3" fill="currentColor" />
        </g>
      ))}
      <path d="m80 29 15 9v16l-15 9-15-9V38z" fill="rgb(var(--wui-bg-panel))" strokeWidth="1.8" />
      <path d="m65 38 15 8 15-8m-15 8v17m-7-22 7-4 7 4" />
    </>
  )
}

function Chamber() {
  return (
    <>
      <g opacity=".45">
        <path d="M21 61 80 36l59 25-59 26z M35 67v-8m90 8v-8M80 12v65" strokeDasharray="3 3" />
        <ellipse cx="80" cy="58" rx="54" ry="19" />
      </g>
      <g fill="rgb(var(--wui-bg-panel))">
        <path d="m35 50 45-21 45 21v9L80 80 35 59z M39 54 80 72l41-18" />
        <path d="m47 33 11-5 10 5v24l-11 4-10-4z m46 0 10-5 10 5v24l-10 4-10-4z" />
        <path d="m66 19 14-7 14 7v40l-14 8-14-8z" />
      </g>
      <path d="m66 19 14 8 14-8M80 27v40M47 33l10 5 11-5M57 38v23m36-28 10 5 10-5m-10 5v23" />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} transform={'translate(0 ' + i * 6 + ')'} d="m71 30 5 3m8 0 5-3m-38 11 3 2m52 0 3-2" />
      ))}
    </>
  )
}

function SeatArt({ seat }: { seat: Seat }) {
  return (
    <svg
      className="xd-art"
      viewBox="0 0 160 92"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.3"
    >
      <path opacity=".35" strokeWidth="1" d="M6 19V9h10m128 0h10v10m0 54v10h-10M16 83H6V73m0-27h7m134 0h7" />
      {seat === 0 ? <Dock /> : seat === 1 ? <Lab /> : <Chamber />}
    </svg>
  )
}

export function DuelBoard({
  layout,
  onChange,
  locked = false,
  compact = false,
}: {
  layout: Layout
  onChange: (next: Layout) => void
  locked?: boolean
  compact?: boolean
}) {
  const id = useId()
  const left = votesLeft(layout)
  return (
    <section className={'xd-board' + (compact ? ' xd-board-mini' : '')} aria-label={D.board}>
      <div className="xd-line">
        <div className="xd-label">
          <Crosshair size={16} aria-hidden />
          {locked ? D.seal : D.board}
        </div>
        <div className="xd-tools">
          <span className={left ? 'xd-warn' : ''} role="status">
            {left ? D.left(left) : D.ready}
          </span>
          {!locked && (
            <button
              type="button"
              className="xd-icon"
              aria-label={D.clear}
              title={D.clear}
              onClick={() => onChange({ votes: [0, 0, 0], insider: layout.insider })}
            >
              <RotateCcw size={15} aria-hidden />
            </button>
          )}
        </div>
      </div>
      <div className="xd-seats">
        {seats.map((i) => {
          const name = seatName(i)
          const count = layout.votes[i]
          const sent = i === layout.insider
          return (
            <div key={i} className={'xd-seat' + (sent ? ' is-infiltrated' : '')} role="group" aria-label={name}>
              <div className="xd-seat-name">
                <span aria-hidden>0{i + 1}</span>
                <b>{name}</b>
              </div>
              {!compact && <SeatArt seat={i} />}
              <div className="xd-votes" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((n) => (
                  <i key={n} className={n < count ? 'is-cast' : ''} />
                ))}
              </div>
              <div className="xd-adjust">
                {!locked && (
                  <button
                    type="button"
                    className="xd-step"
                    aria-label={D.remove(name)}
                    title={D.remove(name)}
                    disabled={count === 0}
                    onClick={() => onChange(vote(layout, i, -1))}
                  >
                    <Minus size={16} aria-hidden />
                  </button>
                )}
                <b aria-label={D.count(count)}>{count}</b>
                {!locked && (
                  <button
                    type="button"
                    className="xd-step"
                    aria-label={D.add(name)}
                    title={left === 0 ? D.voteHint : D.add(name)}
                    disabled={left === 0}
                    onClick={() => onChange(vote(layout, i, 1))}
                  >
                    <Plus size={16} aria-hidden />
                  </button>
                )}
              </div>
              <label className="xd-agent">
                <input
                  type="radio"
                  name={id}
                  checked={sent}
                  disabled={locked}
                  aria-label={D.send(name)}
                  onChange={() => onChange({ ...layout, insider: i })}
                />
                <ScanEye size={16} aria-hidden />
                {sent ? D.sent : D.put}
              </label>
            </div>
          )
        })}
      </div>
      {!compact && (
        <div className="xd-rule">
          {left ? D.needVotes(left) : locked ? D.assigned(seatName(layout.insider)) : D.rule}
        </div>
      )}
    </section>
  )
}

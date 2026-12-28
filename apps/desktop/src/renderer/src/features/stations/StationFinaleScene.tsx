import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { HandoverCell, StationFinaleSnapshot } from '../../../../../../../packages/core/src/playerStation/chronicle'
import type { PlayerStationText } from './PlayerStationPanel'
import { finaleAct, finaleLab, FINALE_SECONDS, FINALE_STARTS, showsDefense } from './stationFinaleFacts'
import { StationDeparture, StationDispatch, StationHorizon } from './StationFarewellArt'
import { finaleAudio } from './stationFinaleAudio'

const deck = (position: number, side: number) => {
  const col = position % side, row = Math.floor(position / side)
  return [(col - row) * 34, (col + row - side + 1) * 17]
}
const glyphs = {
  power: 'M0 -21L-8 -9H-1L-3 -2L8 -14H1Z',
  'life-support': 'M-13 -7V-11A13 10 0 0 1 13 -11V-7ZM-6 -7Q-6 -25 0 -21Q6 -21 6 -7M-13 -11H13',
  service: 'M-5 -17H5V-13H11V-8H5V-4H-5V-8H-11V-13H-5Z',
  refinery: 'M-11 -4V-21H-5V-10H1V-18H7V-10H13V-4ZM-14 -4H15M-11 -15H-5',
  manufacturing: 'M-12 -6V-16L0 -10V-16L12 -10V-4H-12ZM-8 -8H-5M1 -8H4',
  training: 'M-14 -17L0 -10L14 -17M-14 -11L0 -4L14 -11M-7 -20L0 -17L7 -20',
  selection: 'M-12 -14V-20H-6M6 -20H12V-14M-12 -10V-4H-6M6 -4H12V-10M-4 -15A4 4 0 1 0 4 -15A4 4 0 1 0 -4 -15M-8 -4Q0 -15 8 -4',
  research: 'M-10 -5H10M-6 -5L2 -13M-9 -22Q-12 -6 11 -11ZM2 -15L8 -22M6 -22H10',
  warning: 'M0 -5V-20M-5 -17Q-10 -13 -5 -9M5 -17Q10 -13 5 -9M-10 -21Q-18 -13 -10 -5M10 -21Q18 -13 10 -5',
  shipyard: 'M-14 -21V-4H14V-21M-10 -12L0 -19L10 -12L0 -7ZM0 -19V-7',
  berth: 'M-11 -8H11M-7 -20V-4M7 -20V-4M-11 -16H11',
}
function Module({ cell, side }: { cell: HandoverCell; side: number }) {
  const [x, y] = deck(cell.position, side)
  return <g transform={'translate(' + x + ' ' + y + ')'} className={'sf-module is-' + cell.status} data-facility={cell.kind}>
    <path className="sf-metal" d="M-29 0V-9L0 -23L29 -9V0L0 14Z" />
    <path d="M-29 -9L0 5L29 -9M0 5V14M-21 -4V4M21 -4V4" opacity=".65"/>
    <path d={glyphs[cell.kind]} className="sf-symbol" strokeWidth="1.6" />
    <path d="M4 7L12 3M16 1L19 -1" strokeWidth="2.6" className="sf-port" />
    {Array.from({ length: cell.level }, (_, i) => <path key={i} transform={'translate(' + (i * 4) + ' ' + (i * 2) + ')'} d="M-18 -1V2" />)}
    {cell.status === 'damaged' && <path d="M-20 -18L16 4M20 -18L-16 4" strokeWidth="2" />}
  </g>
}

function ArrayWing() {
  return <g className="sf-rail">
    <path d="M86 4H240M92 11H234M106 4L115 11L124 4L133 11L142 4L151 11L160 4L169 11L178 4L187 11L196 4L205 11L214 4L223 11"/>
    {[0, 1, 2].map(i => <g key={i} transform={'translate(' + (177 + i * 23) + ' 8) skewY(-12)'}>
      <path className="sf-metal" d="M-9 -50H9V-6H-9ZM-9 6H9V50H-9Z" />
      <path opacity=".65" d="M-9 -39H9M-9 -28H9M-9 -17H9M-9 17H9M-9 28H9M-9 39H9M0 -50V50"/>
    </g>)}
  </g>
}

const StationDrawing = memo(function StationDrawing({ snapshot, portrait }: { snapshot?: StationFinaleSnapshot; portrait?: boolean }) {
  const side = snapshot ? Math.sqrt(snapshot.size) : 0
  const battle = showsDefense(snapshot)
  const glow = useId()
  return <svg viewBox={portrait ? '-256 -135 512 270' : '0 0 960 400'} aria-hidden="true" focusable="false" className="sf-cosmos">
    <defs>
      <radialGradient id={glow}><stop stopColor="currentColor" stopOpacity=".36"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
    </defs>
    <g data-shot="camera" transform={portrait ? undefined : 'translate(680 220)'} stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" fill="none">
      {!portrait && <>
      <g data-shot="map" opacity=".55">
        {[140, 240, 345, 475].map(r => <ellipse key={r} cx="-392" cy="-36" rx={r} ry={r * .57} strokeWidth=".65" strokeDasharray="3 6"/>)}
        <path d="M-791 -123L-556 42L-392 -36L-207 37L-62 -93L167 -137M-207 37L-145 176" opacity=".65"/>
        {[[-556,42],[-207,37],[-62,-93],[167,-137],[-145,176]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="4" fill="currentColor"/>)}
        <path d="M-392 -36Q-212 -160 0 0" className="sf-gold" strokeDasharray="8 6"/>
        <g data-shot="signal" className="sf-gold" fill="currentColor" stroke="none">
          <circle r="29" fill={'url(#' + glow + ')'}/><circle r="4"/>
        </g>
      </g>
      <g transform="translate(-392 -36)" className="sf-gold">
        <circle r="122" stroke="none" fill={'url(#' + glow + ')'}/>
        <circle data-shot="echo" r="46"/>
        <ellipse rx="70" ry="27" transform="rotate(-24)" strokeDasharray="44 6 2 6"/>
        <path className="sf-metal" d="M-43 4Q-41 -29 -5 -34Q34 -36 42 4L26 20L0 28L-26 20Z"/>
        <path d="M-43 4Q0 -10 42 4M-38 -7Q0 -20 37 -7M-24 0Q-25 -22 -5 -34Q19 -26 19 0M-6 -34V0M-40 8L0 18L38 7M0 18V44M-22 23V34M22 23V34"/>
        <circle r="3.4" cy="-34" fill="currentColor"/>
      </g>
      </>}
      <g data-shot="station">
        <ellipse rx="230" ry="119" strokeWidth="1.2" strokeDasharray="80 4 12 8" opacity=".45"/>
        <ellipse rx="237" ry="124" opacity=".24"/>
        <ArrayWing/><g transform="scale(-1 1)"><ArrayWing/></g>
        <path className="sf-metal" d="M-165 0L0 -83L165 0V13L0 98L-165 13Z"/>
        <path d="M-165 0L0 83L165 0M0 83V98M-134 24L-21 82M21 82L134 24" />
        <g data-shot="frame">
          {Array.from({ length: side + 1 }, (_, i) => {
            const n = side * 17, p = i * 34
            const line = 'M' + (p - n * 2) + ' ' + (-p / 2) + 'l' + (2 * n) + ' ' + n
            return <g key={i} opacity=".45"><path d={line}/><path d={line} transform="scale(-1 1)"/></g>
          })}
          <path d="M-135 0L0 -69L135 0L0 69ZM-67 -35L68 34M0 -69L135 0M67 -35L-68 34M-135 0H135M0 -69V69" strokeDasharray="3 3"/>
          {!snapshot && <g><ellipse rx="82" ry="42"/><ellipse rx="68" ry="34"/><path d="M-31 9V-32L0 -55L31 -32V9L0 26ZM0 -55V-81"/></g>}
        </g>
        {snapshot && <g data-shot="cells">{snapshot.cells.map(cell => <Module key={cell.position} cell={cell} side={side} />)}</g>}
        <g transform="translate(0 103)">
          <path className="sf-metal" d="M-65 -38L-36 -22H36L65 -38L60 -19L32 -5H-32L-60 -19ZM-38 -12H38V13H-38Z"/>
          <path d="M-37 -9H37M-37 9H37M-32 -4H-23M23 -4H32M-32 0H-23M23 0H32M-32 4H-23M23 4H32"/>
          <g data-shot="window" className="sf-gold">
            <ellipse rx="43" ry="29" fill={'url(#' + glow + ')'} stroke="none"/>
            <path fill="currentColor" d="M-16 -6H16V6H-16Z"/>
            <g className="sf-shadow" data-shot="person" strokeWidth=".75">
              <circle cy="-3" r="1.55"/><path d="M-2 2V0Q0 -3 2 0V2L1 6H-1Z"/>
            </g>
            <path className="sf-shadow" d="M-8 -6V6M8 -6V6M-16 3H16"/>
          </g>
        </g>
        <g transform="translate(172 44)">
          <path className="sf-metal" d="M-62 -9H28L43 -2V9H-66ZM-62 13H32V20H-51Z"/>
          <path d="M-52 -8L-43 6L-32 -8L-22 6L-11 -8L0 6L11 -8L22 6L32 -5M-43 16H26"/>
          {!portrait && snapshot?.focus === 'industry' && <g data-shot="cargo" className="sf-gold">
            <path className="sf-metal" d="M-15 -9V-25L-6 -31L15 -29V-12L7 -7Z"/>
            <path d="M-15 -25L6 -23L15 -29M6 -23V-7M-10 -23V-10M1 -22V-9"/>
          </g>}
        </g>
        {!portrait && finaleLab(snapshot) && <g data-shot="research" className="sf-gold">
          <ellipse rx="44" ry="19" strokeDasharray="8 3"/><ellipse rx="36" ry="15" transform="rotate(-42)"/>
          <path d="M-36 21L0 38L36 21M0 38V15M-60 0H-29M29 0H60"/>
          <circle r="5" fill="currentColor"/>
        </g>}
      </g>
      {!portrait && <>
      <g data-shot="watch">
        <path d="M184 -93Q320 -85 335 38M170 -108Q342 -100 350 50" strokeDasharray="5 8"/>
        {battle && <path data-shot="shield" className="sf-gold" d="M202 -66Q281 -26 251 69M209 -75Q293 -24 260 74" strokeWidth="2"/>}
        {[ [250,-84], [307,-39], [334,15] ].map(([x,y], i) => <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
          <circle r="9" className="sf-metal"/><circle r="2" fill="currentColor"/>
          <g className="sf-gold" data-shot={'marker' + i}>
            {battle ? <path d="M0 -13L13 10H-13Z" strokeWidth="2"/>
              : <><circle r="12" strokeDasharray="12 7"/><circle r="4" fill="currentColor"/></>}
            <circle r="17" opacity=".4"/>
          </g>
        </g>)}
        {(snapshot?.crew?.activity === 'guard' || battle) && <g data-shot="patrol">
          <path className="sf-metal" d="M-37 2L-23 -8L-18 -19L1 -9L39 -2L15 6L-18 10L-25 19L-27 8Z"/>
          <path d="M-28 1L15 -2M-18 -7L-9 8M5 -5L15 -2L7 2" />
          <path className="sf-gold" d="M-37 -2L-57 0L-36 5" strokeWidth="1.8"/>
        </g>}
      </g>
      <StationDeparture />
      {snapshot?.transfer && <StationDispatch />}
      </>}
    </g>
  </svg>
})

export function StationPortrait({ snapshot }: { snapshot: StationFinaleSnapshot }) {
  return <div className="sf-portrait"><StationDrawing snapshot={snapshot} portrait /></div>
}

const ease = (t: number, start: number, end: number) => {
  const n = Math.min(1, Math.max(0, (t - start) / (end - start)))
  return n * n * (3 - 2 * n)
}
function director(root: HTMLElement, snap?: StationFinaleSnapshot) {
  const parts = new Map(Array.from(root.querySelectorAll<SVGElement>('[data-shot]'), el => [el.dataset.shot!, el] as const))
  const set = (key: string, attr: string, value: string) => {
    const part = parts.get(key)
    if (part && part.getAttribute(attr) !== value) part.setAttribute(attr, value)
  }
  const fade = (key: string, amount: number) => set(key, 'opacity', amount.toFixed(3))
  const move = (key: string, x: number, y: number, rest = '') => set(key, 'transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ')' + rest)
  const work = snap?.focus === 'industry', battle = showsDefense(snap)
  const lab = finaleLab(snap)
  const [lx, ly] = snap && lab ? deck(lab.position, Math.sqrt(snap.size)) : [0, 23]
  const [tx, ty] = work ? [166, 32] : [lx, ly - 23]
  const [mx, my, zoom] = snap?.transfer ? [223, 9, 2.5] : [tx, ty, work || lab ? 3.52 : 1.48]
  const detail = work || lab ? 3.15 : 1.42
  const keyframes = [
    [0, -206, -19, .91], [5, -120, -19, 1.16], [8, -48, -10, 1.31], [12, 0, 0, 1.53], [18, 0, 100, 5.3],
    [20, 0, 100, 5.3], [25, tx, ty, detail], [27, tx, ty, detail],
    [31, mx, my, zoom], [34, 145, 0, 1.7], [38, 221, -14, 2.42], [45, 236, -20, 2.56],
    [48, 159, 22, 1.62], [52, 118, 38, 1.49], [56, 115, 8, 1.1], [60, 204, -15, .89],
  ]
  return (time: number, still: boolean) => {
    const act = finaleAct(time), t = still ? [4, 17, 26, 40, 57][act] : time
    const i = Math.max(1, keyframes.findIndex(f => f[0] >= t))
    const a = keyframes[i - 1], b = keyframes[i], f = ease(t, a[0], b[0])
    const at = (n: number) => a[n] + (b[n] - a[n]) * f
    move('camera', 480, 200, ' scale(' + at(3).toFixed(4) + ') translate(' + (-at(1)).toFixed(2) + ' ' + (-at(2)).toFixed(2) + ')')
    move('sky', -at(1) * .055, -at(2) * .05)
    move('horizon', 0, 142 + 65 * ease(t, 8, 14) - 183 * ease(t, 48, 60))
    fade('map', .72 * (1 - ease(t, 7, 12)))
    const pulse = (t % 2.9) / 2.9
    fade('echo', (1 - pulse) * (1 - ease(t, 7, 10)))
    if (t < 10) set('echo', 'r', (35 + pulse * 76).toFixed(2))
    const signal = ease(t, 1, 7)
    move('signal', -392 + 360 * signal + 32 * signal ** 2, -36 - 248 * signal + 284 * signal ** 2)
    fade('station', .65 + .35 * ease(t, 7, 11))
    fade('cells', ease(t, 12, 15))
    fade('window', ease(t, 13, 14.5))
    const walk = ease(t, 14.8, 19.8)
    move('person', 27 * walk - 13.5, .25 * Math.sin(walk * 25))
    fade('person', ease(t, 14.8, 15.3) - ease(t, 19, 19.8))
    const mid = ease(t, 20, 23) - ease(t, 32, 34)
    fade('research', mid)
    if (mid) move('research', lx, ly - 41, ' rotate(' + ((t - 24) * 8).toFixed(2) + ')')
    fade('cargo', mid)
    move('cargo', -53 + 67 * ease(t, 22, 27), -13 * (1 - ease(t, 26, 28)))
    fade('watch', ease(t, 34, 35) - ease(t, 47, 49))
    fade('shield', ease(t, 37, 38) - ease(t, 41, 43))
    for (let j = 0; j < 3; j++) {
      const lit = ease(t, 38 + j * 3, 39 + j * 3)
      fade('marker' + j, snap?.transfer && !battle ? lit : 1 - lit)
    }
    const pass = ease(t, 34, 47)
    move('patrol', 133 + 180 * pass, 23 - Math.sin(pass * Math.PI) * (battle ? 65 : 23))
    const order = snap?.transfer ? ease(t, 27, 29) - ease(t, 32, 34) : 0
    const handoff = ease(t, 48, 49) - ease(t, 53, 55)
    fade('dispatch', order + handoff)
    if (snap?.transfer && (order || handoff)) {
      const [x, y, leg] = order ? [278, 14, ease(t, 28.3, 31)] : [0, 103, ease(t, 48.7, 51.8)]
      set('order-line', 'd', 'M532 -126L' + x + ' ' + y)
      move('envelope', 532 + (x - 532) * leg, -126 + (y + 126) * leg)
      move('receipt', x, y)
      const arrived = ease(leg, .91, 1)
      fade('envelope', 1 - arrived)
      fade('receipt', arrived)
    }
    const fly = ease(t, 52, 61)
    fade('outbound', order + ease(t, 47.5, 49))
    move('outbound', 276 + 402 * fly, 43 - 174 * fly, ' rotate(' + (-24 * ease(t, 51, 54)).toFixed(2)
      + ') scale(' + (.78 - .47 * fly).toFixed(3) + ')')
    fade('engines', ease(t, 51.8, 53.6))
  }
}

function reduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('no-fx')
}
export function useStationMotion() {
  const [reduced, set] = useState(reduceMotion)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => set(reduceMotion())
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    media.addEventListener('change', sync)
    sync()
    return () => { observer.disconnect(); media.removeEventListener('change', sync) }
  }, [])
  return reduced
}

interface SceneProps {
  snapshot?: StationFinaleSnapshot
  paused: boolean
  muted: boolean
  reduced: boolean
  act: number
  text: PlayerStationText
  onAct: (act: number) => void
  onEnd: () => void
}
export function StationFinaleScene(props: SceneProps) {
  const root = useRef<HTMLDivElement>(null), progress = useRef<HTMLProgressElement>(null)
  const settings = useRef(props)
  const sync = useRef<(() => void) | null>(null)
  settings.current = props
  useLayoutEffect(() => {
    const snap = settings.current.snapshot
    const sound = finaleAudio(snap?.focus === 'industry', !!snap?.defenses)
    const draw = director(root.current!, snap)
    let elapsed = 0, previous = performance.now(), handle = 0, last = -1, still = false, ended = false
    const frame = (now: number) => {
      if (document.hidden || ended) return
      const { paused, muted, reduced, onAct, onEnd } = settings.current
      if (!paused) elapsed = Math.min(FINALE_SECONDS, elapsed + Math.max(0, now - previous) / 1000)
      previous = now
      const act = finaleAct(elapsed)
      if (act !== last) onAct(act)
      if (last !== act || still !== reduced || !reduced) draw(elapsed, reduced)
      if (progress.current && (!reduced || act !== last || still !== reduced)) progress.current.value = reduced ? FINALE_STARTS[act] : elapsed
      last = act
      still = reduced
      if (paused) { sound.pause(); return }
      sound.frame(elapsed, muted)
      if (elapsed >= FINALE_SECONDS) { ended = true; sound.close(); onEnd(); return }
      handle = requestAnimationFrame(frame)
    }
    const visibility = () => {
      cancelAnimationFrame(handle)
      if (document.hidden || ended) { sound.pause(); return }
      previous = performance.now()
      frame(previous)
      if (!settings.current.paused) sound.resume()
    }
    document.addEventListener('visibilitychange', visibility)
    sync.current = visibility
    return () => { sync.current = null; document.removeEventListener('visibilitychange', visibility); cancelAnimationFrame(handle); sound.close() }
  }, [])
  useLayoutEffect(() => { sync.current?.() }, [props.paused, props.reduced])
  return <div ref={root} className="sf-scene" data-act={props.act} data-reduced={props.reduced}>
    <StationHorizon />
    <StationDrawing snapshot={props.snapshot} />
    <progress ref={progress} max={FINALE_SECONDS} aria-label={props.text('ui.playerStationGame.finale.elapsed')}/>
  </div>
}

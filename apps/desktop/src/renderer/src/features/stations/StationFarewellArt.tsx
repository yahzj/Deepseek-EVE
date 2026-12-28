import { memo, useId } from 'react'

const stars = Array.from({ length: 218 }, (_, i) => <circle key={i}
  cx={(i * 457 + i * i * 23) % 1061 - 50} cy={(i * 337 + i * i * 31) % 443 - 18}
  r={i % 13 === 0 ? 1.45 : .65} opacity={.24 + i % 7 / 10} />)

export const StationHorizon = memo(function StationHorizon() {
  const limb = useId(), dawn = useId()
  return <svg viewBox="0 0 960 400" preserveAspectRatio="xMidYMid slice" className="sf-cosmos sf-horizon" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id={limb}>
        <stop offset=".87" className="sf-night" />
        <stop offset=".967" className="sf-hull" />
        <stop offset=".997" stopColor="currentColor" stopOpacity=".48" />
        <stop offset="1" stopColor="currentColor" />
      </radialGradient>
      <radialGradient id={dawn} className="sf-gold">
        <stop stopColor="currentColor" />
        <stop offset=".09" stopColor="currentColor" stopOpacity=".62" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </radialGradient>
    </defs>
    <g fill="currentColor" data-shot="sky">{stars}</g>
    <g data-shot="horizon">
      <g fill={'url(#' + dawn + ')'}>
        <circle cx="784" cy="338" r="107" />
        <ellipse cx="784" cy="338" rx="297" ry="5" />
      </g>
      <g transform="translate(160 1628)" stroke="currentColor" fill="none">
        <circle r="1440" strokeOpacity=".1" />
        <circle r="1436" strokeOpacity=".26" />
        <circle r="1432" fill={'url(#' + limb + ')'} />
        {[1423, 1418, 1401, 1371, 1324].map(r => <circle key={r} r={r} strokeDasharray="87 4 20 8 196 2 10 21" strokeOpacity=".13" />)}
      </g>
    </g>
  </svg>
})

export function StationDispatch() {
  return <g className="sf-gold" data-shot="dispatch">
    <path data-shot="order-line" d="M532 -126L173 21" strokeDasharray="5 6" opacity=".7" />
    <g data-shot="envelope" strokeWidth="1.25">
      <circle r="19" className="sf-metal" />
      <path d="M-11 -7H11V7H-11ZM-11 -7L0 2L11 -7M-11 7L-3 0M11 7L3 0" />
      <circle r="24" strokeDasharray="21 6 2 6" opacity=".55" />
    </g>
    <g data-shot="receipt">
      <circle r="12" className="sf-metal" />
      <path d="M-6 0L-1 5L7 -5" strokeWidth="2" />
      <circle r="17" strokeDasharray="20 3" opacity=".65" />
    </g>
  </g>
}

export function StationDeparture() {
  return <g data-shot="outbound">
    <g className="sf-gold" data-shot="engines">
      <path d="M-56 -11L-127 -9L-56 -6M-56 6L-127 9L-56 11" fill="currentColor" stroke="none" opacity=".55" />
      <path d="M-56 -9H-113M-56 9H-113M-44 0H-174" opacity=".92" />
      <path d="M-59 -9H-82M-59 9H-82M-50 0H-106" strokeWidth="3" />
    </g>
    <path className="sf-metal" d="M-43 -10L-61 -34L-36 -30L14 -10V10L-36 30L-61 34L-43 10Z" />
    {[-1, 1].map(side => <g key={side} transform={'scale(1 ' + side + ')'}>
      <path d="M-45 12L-54 29L-19 16L6 13M-45 22L-29 17" />
      <path className="sf-metal" d="M-58 6V12L-48 15H-18L-6 8L-17 5Z" />
      <path d="M-52 6V14M-45 6V15M-37 7H-23" />
      <path className="sf-gold" d="M-59 7V11M-55 31L-49 30" strokeWidth="2" />
    </g>)}
    <path className="sf-metal" d="M-48 -5L-7 -13L33 -9L77 0L33 9L-7 13L-48 5Z" />
    <path d="M-37 -7L-22 0L-37 7M-22 0H20L35 -8M20 0L35 8M44 -4L63 0L44 4" />
    <path className="sf-gold" fill="currentColor" d="M10 -6L22 -5L16 -2H11ZM10 6L22 5L16 2H11Z" />
  </g>
}

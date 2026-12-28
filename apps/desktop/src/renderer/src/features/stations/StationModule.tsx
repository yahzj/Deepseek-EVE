import type { FacilityKind } from './PlayerStationDetails'

/** Shared connectors line up across the square deck. Each silhouette is drawn in the same 96-unit frame. */
export function StationModule({kind}:{kind:FacilityKind}){
  const cell = {
    selection:<><path d="M8 17h80v38H8zM15 24v24m66-24v24"/><path d="M32 6h32l10 10v40L64 66H32L22 56V16Z"/>
      <circle cx="48" cy="36" r="22"/><circle className="lit" cx="48" cy="29" r="7"/><path className="lit" d="M34 47a14 10 0 0 1 28 0l-6 4H40Z"/>
      <path d="M48 10v9m0 34v9M22 36h9m34 0h9" strokeWidth="3"/></>,
    power:<><path d="M3 18h25v36H3zM68 18h25v36H68zM15 18v36m65-36v36M3 30h25M3 42h25m40-12h25M68 42h25" fill="#194572"/>
      <path d="M38 9h20l9 12v30L56 63H40L29 51V21Z"/><circle cx="48" cy="36" r="14"/><path className="lit" d="m50 25-9 12h7l-3 11 10-14h-7Z"/></>,
    'life-support':<>{[10,37,64].map((x,i)=><g key={x} transform={'translate('+x+' '+(i===1?6:14)+')'}><rect width="22" height={i===1?60:44} rx="11"/><path d="M0 12h22M0 32h22"/><rect className="lit" x="7" y="16" width="8" height="12" rx="3"/><path d="M5 7h12"/></g>)}</>,
    service:<><path d="M6 24h84v24H6zm29-17h26v58H35z"/><circle cx="48" cy="36" r="24"/><circle cx="48" cy="36" r="19"/><path className="lit" d="M44 22h8v10h10v8H52v10h-8V40H34v-8h10Z"/><path d="M12 30v12m72 0V30"/></>,
    refinery:<><path d="M7 22h16v30H7ZM73 22h16v30H73Z"/>{[23,50].map(x=><g key={x} transform={'translate('+x+' 6)'}><path d="M4 0h15l5 10v35l-8 13H9L0 45V10Z"/><path d="M0 12h24M0 42h24M6 5h12M2 47h20"/><path className="lit" d="M6 18h12v5H6zm0 9h12v5H6zm0 9h12v2H6Z"/></g>)}</>,
    research:<><circle cx="48" cy="36" r="29"/><circle cx="48" cy="36" r="24"/><g fill="none" transform="rotate(-30 48 36)"><ellipse cx="48" cy="36" rx="40" ry="12"/><ellipse cx="48" cy="36" rx="12" ry="30"/></g><circle className="lit" cx="48" cy="36" r="7"/><circle className="lit" cx="76" cy="12" r="3"/></>,
    manufacturing:<><path d="M11 11h74v50H11ZM16 19h64v34H16z"/><path d="M23 56V40l16-9v-9M70 15v17l-14 9v9" fill="none" strokeWidth="6"/><circle cx="23" cy="40" r="5"/><circle cx="70" cy="32" r="5"/><path className="lit" d="m39 40 10-6 9 5-10 7Z"/><path d="M19 12h9m5 0h9m14 47h15"/></>,
    training:<><path d="M25 10h46l14 26-14 26H25L11 36Z"/><path d="M28 16h40l11 20-11 20H28L17 36Z"/>{[24,40,56].map(x=><path key={x} className="lit" transform={'translate('+x+' 0)'} d="m0 24 16 12L0 48l4-12Z"/>)}</>,
    warning:<><path d="M20 57h56v7H20Zm20-1 8-27 8 27Z"/><g transform="rotate(-28 48 34)"><path d="M14 24q34 56 68 0ZM14 24h68L48 10Z"/><path d="M48 10v32M30 24q16 31 36 0" fill="none"/><circle cx="48" cy="10" r="4" className="lit"/></g><path d="M10 24Q11 9 29 6M16 24q1-10 13-12" fill="none"/></>,
    shipyard:<><path d="M15 9h13v54H15zM68 9h13v54H68zM28 10h40v7H28zM28 54h40v7H28z"/><path className="lit" d="m48 7 9 24 7 14-12-3v12h-8V42l-12 3 7-14Z"/><path d="M17 20h17M17 35h12m-12 13h17m28-28h17M67 35h12M62 48h17"/></>,
    berth:<><path d="m10 23 12-11h52l12 11v26L74 60H22L10 49Z"/><path d="M21 6h12v60H21ZM63 6h12v60H63ZM39 25h18v22H39z"/><path className="lit" d="M25 14h4v15h-4zm42 0h4v15h-4zM25 42h4v15h-4zm42 0h4v15h-4z"/></>,
  }
  return <svg viewBox="0 0 96 72" aria-hidden="true" className="wh-module" stroke="currentColor" strokeWidth="1.7" fill="#10273b" strokeLinejoin="round">
    <path d="M0 32h96v8H0ZM44 0h8v72h-8Z" opacity=".42"/>{cell[kind]}
  </svg>
}

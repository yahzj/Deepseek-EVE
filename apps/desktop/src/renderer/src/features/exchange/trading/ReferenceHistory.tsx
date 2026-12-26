import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChartNoAxesCombined, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { tr } from '../../../i18n/locale'
import type { ExchangeClient, Kline } from '../client'
import { stockName } from '../texts'
import { fmt } from './market'
import {
  historyDate, historyPeriods, historyWindow, requestReferenceHistory,
  type HistoryPeriod, type ReferenceData,
} from './referenceHistoryData'
import './referenceHistory.css'

type Source = { client: ExchangeClient; code: string; marketId?: string }

const periodName = (p: HistoryPeriod) => ({
  m1: tr('ui.stockHistory.005'), m5: tr('ui.stockHistory.006'), h1: tr('ui.stockHistory.007'),
  d1: tr('ui.stockHistory.008'), d7: tr('ui.stockHistory.009'), d30: tr('ui.stockHistory.010'),
})[p]

function dateOf(bar: Kline, period: HistoryPeriod) {
  return historyDate(bar.t, period === 'm1' || period === 'm5' || period === 'h1')
}

function HistoryCandles({ bars, focus, select }: {
  bars: readonly Kline[]
  focus: number
  select: (i: number) => void
}) {
  const low = Math.min(...bars.map(b => b.l))
  const high = Math.max(...bars.map(b => b.h))
  const volume = Math.max(1, ...bars.map(b => b.v))
  const span = Math.max(1, high - low)
  const step = 900 / bars.length
  const w = Math.min(35, Math.max(1, step * .63))
  const x = (i: number) => (i + .5) * step
  const y = (price: number) => high === low ? 127 : 10 + 234 * (high - price) / span
  return <div className="pvh-chart">
    <div className="pvh-price" aria-hidden>
      <span>{fmt(high)}</span><span>{fmt(Math.round((high + low) / 2))}</span><span>{fmt(low)}</span>
    </div>
    <svg viewBox="0 0 900 320" preserveAspectRatio="none" role="img" aria-label={tr('ui.stockHistory.026')}
      onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect()
        if (box.width > 0) select(Math.min(bars.length - 1, Math.max(0, Math.floor((e.clientX - box.left) * bars.length / box.width))))
      }}>
      {[10,69,127,186,244,263,319].map(p => <path key={p} className="pvh-grid" d={'M0 ' + p + 'h900'} />)}
      {bars.map((bar,i) => {
        const bodyTop = y(Math.max(bar.o,bar.c))
        const height = Math.max(1.5, Math.abs(y(bar.o) - y(bar.c)))
        const barHeight = 49 * bar.v / volume
        const direction = bar.c === bar.o ? 'flat' : bar.c > bar.o ? 'rise' : 'fall'
        return <g key={bar.t} className={'pvh-' + direction}>
          <line x1={x(i)} x2={x(i)} y1={y(bar.h)} y2={y(bar.l)} stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke"/>
          <rect x={x(i)-w/2} width={w} height={height} y={bodyTop} stroke="currentColor"
            vectorEffect="non-scaling-stroke" fill={direction==='rise'?'var(--pvh-field)':'currentColor'}/>
          <rect x={x(i)-w/2} width={w} height={barHeight} y={319-barHeight} fill="currentColor" opacity=".5"/>
        </g>
      })}
      <line x1={x(focus)} x2={x(focus)} y1="0" y2="320" stroke="currentColor" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>
    </svg>
    <span className="pvh-mark">{tr('ui.stockHistory.026')}</span>
  </div>
}

function HistoryChart({ data }: { data: ReferenceData }) {
  const [period,setPeriod] = useState<HistoryPeriod>('d1')
  const [cursor,setCursor] = useState(data.series.d1.length)
  const [index,setIndex] = useState(data.series.d1.length - 1)
  const container = useRef<HTMLDivElement>(null)
  const [narrow,setNarrow] = useState(false)
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => setNarrow(entries[0].contentRect.width < 580))
    observer.observe(container.current)
    return () => observer.disconnect()
  },[])
  const all = data.series[period]
  const frame = historyWindow(all, cursor, narrow ? 36 : 90)
  const active = Math.max(frame.start,Math.min(index,frame.end - 1))
  const bar = all[active]
  const jump = (next: number) => {
    const i = Math.max(0, Math.min(all.length-1,next))
    if (i < frame.start) setCursor(Math.min(all.length,i+frame.rows.length))
    else if (i >= frame.end) setCursor(i+1)
    setIndex(i)
  }
  const page = (next: number) => {
    const bounds = historyWindow(all,next,frame.rows.length)
    setCursor(bounds.end)
    setIndex(bounds.end-1)
  }
  const labels = [tr('ui.stockHistory.015'),tr('ui.stockHistory.016'),tr('ui.stockHistory.017'),tr('ui.stockHistory.018'),tr('ui.stockHistory.019')]
  const values = (row: Kline) => [row.o,row.h,row.l,row.c,row.v]
  return <div ref={container} className="pvh-content">
    <div className="pvh-rule">
      <b>{tr('ui.stockHistory.026')}</b>
      <span>{tr('ui.stockHistory.003')}</span>
    </div>
    <div className="pvh-row">
      <span>{tr('ui.stockHistory.022',{p1:historyDate(data.series.d1[0].t),p2:historyDate(data.cutoff-1)})}</span>
      <b>{tr('ui.stockHistory.004',{p1:fmt(data.anchor)})}</b>
    </div>
    <div className="pvh-controls" role="group" aria-label={tr('ui.stockHistory.011')}>
      {historyPeriods.map(p => <button type="button" key={p} aria-pressed={p===period} onClick={()=>{
        setPeriod(p)
        setCursor(data.series[p].length)
        setIndex(data.series[p].length - 1)
      }}>{periodName(p)}</button>)}
    </div>
    <div className="pvh-readout">
      <time dateTime={new Date(bar.t).toISOString()}>{dateOf(bar,period)} UTC</time>
      {values(bar).map((n,i)=><span key={i}>{labels[i]} <b>{fmt(n)}</b></span>)}
    </div>
    <HistoryCandles bars={frame.rows} focus={active-frame.start} select={i=>setIndex(frame.start + i)}/>
    <div className="pvh-row pvh-axis">
      <span>{dateOf(frame.rows[0],period)}</span>
      <span>{dateOf(frame.rows[frame.rows.length-1],period)}</span>
    </div>
    <div className="pvh-range">
      <button type="button" disabled={active===0} aria-label={tr('ui.stockHistory.020')} onClick={()=>jump(active-1)}>
        <ChevronLeft size={16} aria-hidden/>
      </button>
      <input type="range" min={0} max={all.length-1} value={active} aria-label={tr('ui.stockHistory.027')}
        aria-valuetext={[dateOf(bar,period),...values(bar).map((n,i)=>labels[i]+' '+fmt(n))].join(' · ')}
        onChange={e=>jump(e.currentTarget.valueAsNumber)}/>
      <button type="button" disabled={active===all.length-1} aria-label={tr('ui.stockHistory.021')} onClick={()=>jump(active+1)}>
        <ChevronRight size={16} aria-hidden/>
      </button>
    </div>
    <div className="pvh-row">
      <span>{tr('ui.stockHistory.023',{p1:frame.start+1,p2:frame.end,p3:all.length})}</span>
      <div className="pvh-controls">
        <button type="button" disabled={frame.start===0} onClick={()=>page(frame.start)}>{tr('ui.stockHistory.012')}</button>
        <button type="button" disabled={frame.end===all.length} onClick={()=>page(frame.end+frame.rows.length)}>{tr('ui.stockHistory.013')}</button>
        <button type="button" disabled={active===all.length-1} onClick={()=>page(all.length)}>{tr('ui.stockHistory.014')}</button>
      </div>
    </div>
    <div className="pvh-units">{tr('ui.stockHistory.031')} {tr('ui.stockHistory.032')}</div>
    <details className="pvh-table">
      <summary>{tr('ui.stockHistory.028')}</summary>
      <div><table>
        <thead><tr><th scope="col">{tr('ui.stockHistory.029')}</th>{labels.map(l=><th scope="col" key={l}>{l}</th>)}</tr></thead>
        <tbody>{frame.rows.map(row=><tr key={row.t} aria-current={bar.t===row.t?'true':undefined}>
          <th scope="row">{dateOf(row,period)}</th>
          {values(row).map((n,i)=><td key={i}>{fmt(n)}</td>)}
        </tr>)}</tbody>
      </table></div>
    </details>
  </div>
}

function HistoryDialog({ data, close }: { data: ReferenceData; close: () => void }) {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node = dialog.current
    if (!node) return
    const previous = document.activeElement
    node.showModal()
    return () => {
      node.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true})
    }
  },[])
  return createPortal(<dialog ref={dialog} className="pvh-dialog" aria-labelledby={heading}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="pvh-shell">
      <header className="pvh-row">
        <h2 id={heading}>{tr('ui.stockHistory.002',{p1:stockName(data.code)})}</h2>
        <button type="button" aria-label={tr('ui.stockHistory.030')} onClick={close}><X size={17} aria-hidden/></button>
      </header>
      <HistoryChart data={data}/>
    </div>
  </dialog>,document.body)
}

function HistoryAccess({client, code, marketId}: Source) {
  const [data,setData] = useState<ReferenceData>()
  const [failed,setFailed] = useState(false)
  const [opened,setOpened] = useState(false)
  const [attempt,setAttempt] = useState(0)
  useEffect(()=>{
    let alive=true
    setData(undefined)
    setOpened(false)
    setFailed(false)
    void requestReferenceHistory(client,code,marketId).then(history=>{
      if (alive && history) setData(history)
    }).catch(()=>{if(alive)setFailed(true)})
    return ()=>{alive=false}
  },[client,code,marketId,attempt])
  if (failed) return <button type="button" className="pvs-btn pvh-entry" title={tr('ui.stockHistory.024')}
    onClick={()=>setAttempt(value=>value+1)}>{tr('ui.stockHistory.001')} · {tr('ui.stockHistory.025')}</button>
  if (!data) return null
  return <>
    <button className="pvs-btn pvh-entry" type="button" aria-haspopup="dialog" onClick={()=>setOpened(true)}>
      <ChartNoAxesCombined size={15} aria-hidden/>{tr('ui.stockHistory.001')}
    </button>
    {opened && <HistoryDialog data={data} close={()=>setOpened(false)}/>}
  </>
}

export function ReferenceHistory(props: Source) {
  return <HistoryAccess key={JSON.stringify([props.code,props.marketId])} {...props}/>
}

import { useEffect, useId, useRef, useState } from 'react'
import { tr } from '../../../i18n/locale'
import type { MarketPage } from './market'

type Chapter = {
  name: string
  title: string
  page: MarketPage | 'arena'
  action: string
  body: string[]
  example: string
}
function chapters(): Chapter[] {
  return [
    {
      name: tr('ui.stockRebuild.150'),
      title: tr('ui.stockRebuild.151'),
      page: 'spot',
      action: tr('ui.stockRebuild.018'),
      body: [tr('ui.stockRebuild.152'), tr('ui.stockRebuild.153'), tr('ui.stockRebuild.154')],
      example: tr('ui.stockRebuild.155'),
    },
    {
      name: tr('ui.stockPool.053'),
      title: tr('ui.stockPool.054'),
      page: 'spot',
      action: tr('ui.stockPool.060'),
      body: [tr('ui.stockPool.055'), tr('ui.stockPool.056'), tr('ui.stockPool.057'), tr('ui.stockPool.058')],
      example: tr('ui.stockPool.059'),
    },
    {
      name: tr('ui.stockRebuild.022'),
      title: tr('ui.stockRebuild.156'),
      page: 'arena',
      action: tr('ui.stockRebuild.084'),
      body: [
        tr('ui.stockRebuild.157'),
        tr('ui.stockRebuild.158'),
        tr('ui.stockRebuild.159'),
        tr('ui.stockRebuild.160'),
      ],
      example: tr('ui.stockRebuild.161'),
    },
    {
      name: tr('ui.stockRebuild.007'),
      title: tr('ui.stockRebuild.162'),
      page: 'bot',
      action: tr('ui.stockRebuild.163'),
      body: [tr('ui.stockRebuild.164'), tr('ui.stockRebuild.165'), tr('ui.stockRebuild.166')],
      example: tr('ui.stockRebuild.167'),
    },
    {
      name: tr('ui.stockRebuild.004'),
      title: tr('ui.stockRebuild.168'),
      page: 'ipo',
      action: tr('ui.stockRebuild.169'),
      body: [tr('ui.stockRebuild.170'), tr('ui.stockRebuild.171'), tr('ui.stockRebuild.172')],
      example: tr('ui.stockRebuild.173'),
    },
    {
      name: tr('ui.stockRebuild.174'),
      title: tr('ui.stockRebuild.175'),
      page: 'orders',
      action: tr('ui.stockRebuild.176'),
      body: [tr('ui.stockRebuild.177'), tr('ui.stockRebuild.178'), tr('ui.stockRebuild.179')],
      example: tr('ui.stockRebuild.180'),
    },
    {
      name: tr('ui.stockRebuild.005'),
      title: tr('ui.stockRebuild.181'),
      page: 'lending',
      action: tr('ui.stockRebuild.182'),
      body: [tr('ui.stockRebuild.183'), tr('ui.stockRebuild.184'), tr('ui.stockRebuild.185')],
      example: tr('ui.stockRebuild.186'),
    },
    {
      name: tr('ui.stockRebuild.006'),
      title: tr('ui.stockRebuild.187'),
      page: 'contracts',
      action: tr('ui.stockRebuild.188'),
      body: [tr('ui.stockRebuild.189'), tr('ui.stockRebuild.190'), tr('ui.stockRebuild.191')],
      example: tr('ui.stockRebuild.192'),
    },
    {
      name: tr('ui.stockRebuild.193'),
      title: tr('ui.stockRebuild.194'),
      page: 'funds',
      action: tr('ui.stockRebuild.195'),
      body: [tr('ui.stockRebuild.196'), tr('ui.stockRebuild.197'), tr('ui.stockRebuild.198')],
      example: tr('ui.stockRebuild.199'),
    },
  ]
}
export function ExchangeHelp({
  onClose,
  pro,
  onPage,
  onOnboarding,
  onProTour,
}: {
  onClose: () => void
  pro: boolean
  onPage: (to: MarketPage | 'arena') => void
  onOnboarding?: () => void
  onProTour?: () => void
}) {
  const root = useRef<HTMLDialogElement>(null)
  const [index, select] = useState(() =>
    pro ? 0 : Math.max(0, chapters().findIndex((chapter) => chapter.page === 'arena')),
  )
  const id = useId()
  useEffect(() => {
    const d = root.current
    if (!d) return
    d.showModal()
    return () => d.close()
  }, [])
  const list = chapters()
  const chapter = list[index]!
  return (
    <dialog
      className="pvs-help"
      ref={root}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="pvs-row">
        <h2 id={id}>{tr('ui.stockRebuild.029')}</h2>
        <div className="ex-ob-help-actions">
          {onOnboarding && (
            <button type="button" className="pvs-btn" onClick={onOnboarding}>
              {tr('ui.stockWelcome.027')}
            </button>
          )}
          {onProTour && (
            <button type="button" className="pvs-btn" onClick={onProTour}>
              {tr('ui.stockWelcome.028')}
            </button>
          )}
          <button type="button" className="pvs-btn" onClick={onClose}>
            {tr('ui.stockRebuild.200')}
          </button>
        </div>
      </div>
      <div className="pvs-chapters">
        <nav aria-label={tr('ui.stockRebuild.201')}>
          {list.map((ch, i) => (
            <button
              type="button"
              key={ch.name}
              aria-current={index === i ? 'page' : undefined}
              onClick={() => select(i)}
            >
              {ch.name}
            </button>
          ))}
        </nav>
        <article key={chapter.name}>
          <h3>{chapter.title}</h3>
          {chapter.body.map((para, i) => (
            <p key={para}>
              <b className="ex-num">{String(i + 1).padStart(2, '0')}</b>
              <span>{para}</span>
            </p>
          ))}
          <div className="pvs-call">{chapter.example}</div>
          <button type="button" className="pvs-btn is-primary" onClick={() => onPage(chapter.page)}>
            {chapter.action}
          </button>
        </article>
      </div>
    </dialog>
  )
}

import { useEffect, useState } from 'react'
import { tr } from '../../../i18n/locale'
import type { CompanyInfo, ExchangeClient } from '../client'
import { money } from '../format'
import { T } from '../texts'

export function reportPeriod(weekKey: string): string {
  const start = new Date(weekKey + 'T00:00:00Z')
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== weekKey) {
    return tr('ui.stockReports.009')
  }
  const end = new Date(start)
  end.setUTCDate(start.getUTCDate() + 6)
  return tr('ui.stockReports.008', { p1: weekKey, p2: end.toISOString().slice(0, 10) })
}

export function CompanyRow({ company }: { company: CompanyInfo }) {
  const report = company.lastReport
  return (
    <article className="xr-company">
      <header className="xr-summary">
        <h4>
          {company.name}{' '}
          <span>
            {company.company} · {company.sector}
          </span>
        </h4>
        <span>{report ? reportPeriod(report.weekKey) : tr('ui.stockReports.010')}</span>
      </header>
      {report && (
        <dl className="xr-values">
          <div>
            <dt>{tr('ui.stockReports.003')}</dt>
            <dd>{money(report.revenue)}</dd>
          </div>
          <div>
            <dt>{tr('ui.stockReports.004')}</dt>
            <dd>{money(report.cost)}</dd>
          </div>
          <div>
            <dt>{tr('ui.stockReports.005')}</dt>
            <dd className={report.gross > 0 ? 'xr-positive' : report.gross < 0 ? 'xr-negative' : ''}>
              {money(report.gross)}
            </dd>
          </div>
          <div>
            <dt>{tr('ui.stockReports.006')}</dt>
            <dd>{tr('ui.stockReports.007', { p1: money(report.trades) })}</dd>
          </div>
        </dl>
      )}
    </article>
  )
}

export function CompanyPanel({ client }: { client: ExchangeClient }) {
  const [companies, setCompanies] = useState<CompanyInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    let busy = false
    const pull = async (): Promise<void> => {
      if (!alive || busy) return
      busy = true
      setLoading(true)
      try {
        const rows = await client.getCompanies?.()
        if (!alive) return
        setCompanies(rows ?? [])
        setFailed(false)
      } catch {
        if (alive) setFailed(true)
      } finally {
        busy = false
        if (alive) setLoading(false)
      }
    }
    void pull()
    const timer = window.setInterval(() => {
      if (!document.hidden) void pull()
    }, 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [client, attempt])

  const hasReports = companies?.some((company) => company.lastReport !== undefined)
  return (
    <section className="ex-company-panel xr-panel" aria-label={T.companyTitle} aria-busy={loading}>
      <div className="xr-summary">
        <h3>{T.companyTitle}</h3>
        <button
          type="button"
          className="pvs-btn"
          disabled={loading || !client.getCompanies}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {loading ? tr('ui.stockReports.016') : tr('ui.stockReports.002')}
        </button>
      </div>
      {failed && (
        <p role="alert" className="xr-warning">
          {companies?.length ? tr('ui.stockReports.012') : T.companyLoadFailed}
        </p>
      )}
      {companies === null ? (
        !failed && <p role="status">{tr('ui.stockReports.001')}</p>
      ) : companies.length === 0 ? (
        <p role="status">{tr('ui.stockReports.011')}</p>
      ) : (
        <>
          <div className="xr-about">
            {hasReports ? (
              <>
                <p>{T.companyHint}</p>
                <p>
                  {tr('ui.stockReports.013')} {tr('ui.stockReports.014')}
                </p>
              </>
            ) : (
              <p role="status">{tr('ui.exchangeTexts.521')}</p>
            )}
            <p>{tr('ui.stockReports.015')}</p>
          </div>
          <div className="xr-reports">
            {companies.map((company) => (
              <CompanyRow key={company.company} company={company} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

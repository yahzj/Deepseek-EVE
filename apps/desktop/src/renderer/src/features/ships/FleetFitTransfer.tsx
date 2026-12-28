import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { exportFleetFitFile, parseFleetFitFile, FLEET_FIT_FILE_MAX_BYTES, type FleetFitFile } from '@whale/core'
import type { GameEngine } from '../../game/engine'
import { cmdText, tr } from '../../i18n/locale'
import { FleetFitImport } from './FleetFitImport'
import './fleetFitTransfer.css'

export function FleetFitTransfer({ engine, onToast }: { engine: GameEngine; onToast: (text: string, error?: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<FleetFitFile | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  async function readFile(picked: File): Promise<void> {
    setReading(true)
    setError('')
    try {
      if (picked.size > FLEET_FIT_FILE_MAX_BYTES) { setError(tr('core.fleetFit.001')); return }
      const result = parseFleetFitFile(await picked.text(), engine.ctx)
      if (result.ok) setFile(result.file)
      else setError(cmdText(result))
    } catch { setError(tr('ui.fleetFit.017')) }
    finally { setReading(false) }
  }
  function download(): void {
    const result = exportFleetFitFile(engine.state, engine.ctx)
    if (!result.ok) { setError(cmdText(result)); return }
    try {
      const blob = new Blob([JSON.stringify(result.file, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'whale-fleet-fit.json'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setError('')
    } catch { setError(tr('ui.fleetFit.018')) }
  }
  return <>
    <button className="app-btn is-small app-fleet-preset-icon" title={tr('ui.fleetFit.001')} aria-label={tr('ui.fleetFit.001')} onClick={download}><Download size={15} aria-hidden /></button>
    <button className="app-btn is-small app-fleet-preset-icon" disabled={reading} title={tr('ui.fleetFit.002')} aria-label={tr('ui.fleetFit.002')} onClick={() => input.current?.click()}><Upload size={15} aria-hidden /></button>
    <input ref={input} type="file" accept=".json,application/json" hidden aria-label={tr('ui.fleetFit.002')} onChange={event => {
      const picked = event.target.files?.[0]
      event.target.value = ''
      if (picked) void readFile(picked)
    }} />
    {error ? <span className="app-warn app-fleet-fit-file-error" role="alert">{error}</span> : null}
    {file ? <FleetFitImport engine={engine} file={file} onClose={() => setFile(null)} onToast={onToast} /> : null}
  </>
}

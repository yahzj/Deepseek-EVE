import { useCallback, useEffect, useRef, useState } from 'react'
import type { ExchangeClient } from '../client'
import { ExchangeError } from '../errors'
import { SHARE_UNITS } from '../format'
import { stakeUnits } from '../trading/poolModel'
import { playCue } from '../../../game/audio/player'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import { sharesOf, validDuel } from './duelModel'
import { acceptedStake, mayDropRetry, newManualReport } from './duelFeedback'
import { D } from './duelText'
import type { DuelCommand, DuelProps, DuelReport, DuelView } from './duelTypes'

interface Request {
  command: DuelCommand
  nonce: string
  before: DuelView
}

const pending = new WeakMap<ExchangeClient, Request>()
const notices = new WeakMap<ExchangeClient, string>()

function uncertain(error: unknown): boolean {
  return (
    !(error instanceof ExchangeError) ||
    /^(?:http_5\d\d|http_408|internal|exchange_offline|network_error|timeout|internal_error|malformed_response|bad_response)$/.test(
      error.code,
    )
  )
}

function reason(error: unknown): string {
  if (!(error instanceof ExchangeError)) return D.offline
  if (error.code === 'login_required' || error.code === 'unauthorized') return D.relogin
  if (error.code === 'duel_closed' || error.code === 'not_found') return D.unsupported
  if (error.code === 'malformed_response') return D.missingData
  return uncertain(error) ? D.offline : error.message
}

function playAllIn() {
  const audio = playCue('exchange-allin')
  if (!audio) return
  const timer = window.setTimeout(() => {
    audio.pause()
    audio.dispatchEvent(new Event('ended'))
  }, 1500)
  const clear = () => window.clearTimeout(timer)
  audio.addEventListener('ended', clear, { once: true })
  audio.addEventListener('error', clear, { once: true })
}

export function wireDuelCommand(command: DuelCommand): DuelCommand {
  if (command.path === '/duel/cancel') return command
  if (command.path === '/duel/join') {
    const units = stakeUnits(command.body)
    if (units <= 0) return command
    if (units % SHARE_UNITS === 0) {
      const { units: _units, ...rest } = command.body
      return { path: '/duel/join', body: { ...rest, qty: units / SHARE_UNITS } }
    }
    return { path: '/duel/join', body: { ...command.body, qty: 0, units } }
  }
  if (command.path !== '/duel/bot' || command.body.action === 'stop') return command
  const body = command.body
  const units = stakeUnits(body)
  if (units <= 0) return command
  const fractionalLimits = [body.lossLimit, body.netLimit, body.drawdownLimit].some((value) => value % 1 !== 0)
  if (units % SHARE_UNITS === 0 && !fractionalLimits) {
    const { units: _units, ...rest } = body
    return { path: '/duel/bot', body: { ...rest, qty: units / SHARE_UNITS } }
  }
  const scale = (value: number) => (value > 0 ? Math.round(value * SHARE_UNITS) : 0)
  return {
    path: command.path,
    body: {
      ...body,
      qty: 0,
      units,
      lossLimit: scale(body.lossLimit),
      netLimit: scale(body.netLimit),
      drawdownLimit: scale(body.drawdownLimit),
    },
  }
}

export function useDuel({ client, snap, guest, onToast, onRefresh }: DuelProps) {
  const [data, setData] = useState<DuelView>()
  const [receivedAt, setReceivedAt] = useState(0)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<DuelReport>()
  const [unconfirmed, setUnconfirmed] = useState(() => pending.has(client))
  const version = useRef(0)
  const fetching = useRef(false)
  const writing = useRef(false)
  const last = useRef<DuelView>()
  const refresh = useRef(onRefresh)
  const toast = useRef(onToast)
  refresh.current = onRefresh
  toast.current = onToast

  const receive = useCallback(
    (view: unknown, action?: DuelCommand, available = 0) => {
      if (!validDuel(view)) throw new ExchangeError('malformed_response', D.missingData)
      const previous = last.current
      if (previous && view.now < previous.now) return
      const waiting = pending.get(client)
      const recovered =
        !action && waiting && mayDropRetry(waiting.before, view, waiting.command) ? waiting : undefined
      if (recovered) pending.delete(client)
      const newest = view.reports[0]
      const before = notices.get(client)
      const changed = before !== undefined && newest && before !== newest.id
      last.current = view
      notices.set(client, newest?.id ?? '')
      setData(view)
      setUnconfirmed(pending.has(client))
      setReceivedAt(Date.now())
      setProblem('')
      if (
        action ||
        recovered ||
        changed ||
        previous?.queue?.ticket !== view.queue?.ticket ||
        previous?.bot?.enabled !== view.bot?.enabled
      ) {
        refresh.current()
      }
      const joined = action?.path === '/duel/join' && available > 0 ? action.body : undefined
      if (joined) {
        const cue = acceptedStake(previous, view, joined, available)
        if (cue === 'exchange-allin') playAllIn()
        else if (cue === 'exchange-bet') notifyUiAction('exchange-bet')
      }
      const resolvedEntry = recovered?.command.path === '/duel/join' ? recovered.command.body : undefined
      const live = newManualReport(resolvedEntry ? recovered?.before : previous, view, joined ?? resolvedEntry)
      if (changed && live) setResult(live)
      if (changed && newest.auto) toast.current(D.newResult)
      if (action?.path === '/duel/join' && view.queue) toast.current(D.queued)
      if (action?.path === '/duel/cancel' && !changed) toast.current(D.cancelled)
      if (action?.path === '/duel/bot') toast.current(view.bot?.enabled ? D.botStarted : D.stopDone)
    },
    [client],
  )

  const poll = useCallback(async () => {
    if (guest || fetching.current || writing.current) return
    if (!client.pvpRequest) {
      setProblem(D.unsupported)
      return
    }
    const id = ++version.current
    fetching.current = true
    try {
      const view = await client.pvpRequest<unknown>('/duel')
      if (id === version.current) receive(view)
    } catch (error) {
      if (id === version.current) setProblem(reason(error))
    } finally {
      if (id === version.current) fetching.current = false
    }
  }, [client, guest, receive])

  useEffect(() => {
    last.current = undefined
    fetching.current = false
    writing.current = false
    setData(undefined)
    setResult(undefined)
    setBusy(false)
    setUnconfirmed(pending.has(client))
    setProblem('')
    void poll()
    return () => {
      version.current++
    }
  }, [client, poll])

  const interval = data?.queue ? 1000 : problem || data?.bot?.enabled ? 8000 : 30000
  useEffect(() => {
    if (guest) return
    const check = () => {
      if (!document.hidden) void poll()
    }
    const timer = window.setInterval(check, interval)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [guest, interval, poll])

  const submit = useCallback(
    async (command?: DuelCommand) => {
      if (guest || writing.current || !client.pvpRequest) return
      const before = last.current
      if (command && (pending.has(client) || !before)) return
      const request = command && before ? { command, nonce: crypto.randomUUID(), before } : pending.get(client)
      if (!request) return
      pending.set(client, request)
      writing.current = true
      fetching.current = false
      const id = ++version.current
      setBusy(true)
      try {
        const available = command?.path === '/duel/join' ? sharesOf(snap, command.body.code).available : 0
        const { path, body } = wireDuelCommand(request.command)
        const view = await client.pvpRequest<unknown>(path, { ...body, nonce: request.nonce })
        if (id === version.current) receive(view, command, available)
        if (pending.get(client) === request) pending.delete(client)
      } catch (error) {
        if (!uncertain(error) && pending.get(client) === request) pending.delete(client)
        if (id === version.current) {
          if (uncertain(error)) setProblem(reason(error))
          else toast.current(reason(error), true)
        }
      } finally {
        if (id === version.current) {
          writing.current = false
          setBusy(false)
          setUnconfirmed(pending.has(client))
          void poll()
        }
      }
    },
    [client, guest, poll, receive, snap],
  )

  return {
    data,
    busy,
    result,
    problem,
    unconfirmed,
    receivedAt,
    dismiss: () => setResult(undefined),
    refresh: () => void poll(),
    retry: () => void submit(),
    submit,
    ready: !!data && !problem && !unconfirmed && !busy && !guest,
  }
}

export type DuelSession = ReturnType<typeof useDuel>

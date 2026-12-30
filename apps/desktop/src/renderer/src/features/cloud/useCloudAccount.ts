import { useCallback, useEffect, useRef, useState } from 'react'
import { CloudApiError, createCloudApi } from './api'
import type { CloudApi } from './api'
import type { CloudAuthResponse, CloudProfile, CloudSave } from './types'
import { CLOUD_SESSION_CHANGE_EVENT, readCloudPreferences, refreshCloudPreferences, saveCloudSession } from './preferences'
import type { CloudPreferences } from './preferences'
import type { GameEngine } from '../../game/engine'
import { CloudRequestScope, cloudDownloadPreview, cloudErrorNotice, cloudRetryDelay, matchesCloudTarget, normalizeRecoveryInput, pendingRecoveryCode, rememberRecoveryCode } from './cloudState'
import type { CloudNotice, DownloadPreview, PendingRecovery, UploadPreview } from './cloudState'
import { recordCloudAutoBackupBaseline, releaseCloudSaveOperation, tryAcquireCloudSaveOperation } from './cloudAutoBackup'

type AuthMode = 'login' | 'signup' | 'recovery'
type Verification = Pick<CloudAuthResponse, 'token' | 'playerId'> & { source: AuthMode | 'stored' }
type Ticket = ReturnType<CloudRequestScope['begin']>

export function useCloudAccount(engine: GameEngine) {
  const [preferences, setPreferences] = useState(readCloudPreferences)
  const { server, session } = preferences
  const token = session?.token ?? ''
  const sessionPlayerId = session?.playerId
  const [profile, setProfile] = useState<CloudProfile | null>(null)
  const [mode, setModeState] = useState<AuthMode>('login')
  const [username, setUsernameState] = useState('')
  const [password, setPassword] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [freshRecoveryCode, setRecoveryCodeState] = useState<PendingRecovery | null>(null)
  const [verification, setVerification] = useState<Verification | null>(null)
  const [available, setAvailable] = useState<boolean | null>(null)
  const [latest, setLatest] = useState<Omit<CloudSave, 'data'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [status, setStatus] = useState<CloudNotice | null>(null)
  const [localExitOffered, setLocalExitOffered] = useState(false)
  const [uploadConfirm, setUploadConfirm] = useState<UploadPreview | null>(null)
  const [downloadCandidate, setDownloadCandidate] = useState<DownloadPreview | null>(null)
  const [savePaused, setSavePaused] = useState(() => engine.saveWriteState() !== 'ok')
  const [limits, setLimits] = useState(() => new Map<string, number>())
  const loginKey = username.trim().toLowerCase()
  const globalLimit = limits.get('') ?? 0
  const loginLimit = mode === 'login' && !profile && !verification && loginKey ? limits.get(loginKey) ?? 0 : 0
  const cooldownUntil = Math.max(globalLimit, loginLimit)
  const scope = useRef(new CloudRequestScope())
  const mounted = useRef(false)
  const active = useRef(preferences)
  const busyRef = useRef(false)
  const applyingRef = useRef(false)
  const precheck = useRef<Ticket | null>(null)
  const verifiedIdentity = useRef('')

  const cancel = useCallback(() => {
    scope.current.cancel(); precheck.current = null; busyRef.current = false
  }, [])
  const resetCloud = useCallback(() => {
    setProfile(null); setLatest(null)
    setUploadConfirm(null); setDownloadCandidate(null); setLocalExitOffered(false)
  }, [])
  const resetIdentity = useCallback((next: CloudPreferences) => {
    const previous = active.current
    rememberRecoveryCode(previous.server, previous.session, null)
    cancel(); verifiedIdentity.current = ''
    active.current = next
    setPreferences(next); resetCloud(); setBusy(false); setRecoveryCodeState(null)
    setModeState('login'); setUsernameState(''); setPassword(''); setRecoveryCode('')
    setAvailable(null); setVerification(null); setStatus(null)
    if (previous.server !== next.server) setLimits(new Map())
  }, [cancel, resetCloud])
  const clearSession = useCallback(() => {
    if (applyingRef.current) return
    const { server } = active.current
    resetIdentity({ server, session: null })
    saveCloudSession(server, null)
  }, [resetIdentity])
  const handleError = useCallback((error: unknown, writing = false, login = '') => {
    if (error instanceof CloudApiError) {
      if (error.status === 401 && (active.current.session || error.code !== 'bad_credentials')) clearSession()
      if (error.status === 429 || error.code === 'rate_limited' || error.code === 'login_locked') {
        const key = error.code === 'login_locked' ? login : ''
        const until = Date.now() + cloudRetryDelay(error)
        setLimits(previous => new Map(previous).set(key, Math.max(previous.get(key) ?? 0, until)))
        return
      }
    }
    setStatus(cloudErrorNotice(error, writing))
  }, [clearSession])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; cancel() }
  }, [cancel])
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sync = (next: CloudPreferences) => {
      const current = active.current
      if (current.server !== next.server || current.session?.token !== next.session?.token || current.session?.playerId !== next.session?.playerId) {
        resetIdentity(next)
      }
    }
    const changed = () => sync(readCloudPreferences())
    const stored = (event: StorageEvent) => sync(refreshCloudPreferences(event.key))
    window.addEventListener(CLOUD_SESSION_CHANGE_EVENT, changed)
    window.addEventListener('storage', stored)
    changed()
    return () => {
      window.removeEventListener(CLOUD_SESSION_CHANGE_EVENT, changed)
      window.removeEventListener('storage', stored)
    }
  }, [resetIdentity])
  const verifyProfile = useCallback(async (attempt: Verification, ticket: Ticket, signupCode: PendingRecovery | null = null) => {
    const { playerId, token, source } = attempt
    let verified: CloudProfile
    try {
      verified = await createCloudApi({ server, token }).profile(ticket.signal)
    } catch (error) {
      if (!ticket.current() || !mounted.current) return
      if (error instanceof CloudApiError && error.status === 401) { clearSession(); setStatus({ id: 'ui.cloud.102' }); return }
      setVerification(attempt)
      setRecoveryCodeState(signupCode)
      setStatus({ id: 'ui.cloud.136' })
      if (error instanceof CloudApiError && (error.status === 429 || error.code === 'rate_limited' || error.code === 'login_locked')) handleError(error)
      return
    }
    if (!ticket.current() || !mounted.current) return
    if (verified.playerId !== playerId) { clearSession(); setStatus({ id: 'ui.cloud.102' }); return }
    const previous = active.current.session
    const pending = source === 'stored' ? pendingRecoveryCode(server, previous) : signupCode
    rememberRecoveryCode(server, previous, null)
    const confirmed = { ...verified, token }
    verifiedIdentity.current = `${server}\n${token}`
    active.current = { server, session: confirmed }
    saveCloudSession(server, confirmed)
    if (!ticket.current() || !mounted.current) return
    active.current = readCloudPreferences()
    rememberRecoveryCode(server, active.current.session, pending)
    setPreferences(active.current); resetCloud(); setProfile(verified)
    setVerification(null); setRecoveryCodeState(pending)
    setUsernameState(''); setAvailable(null)
    setStatus(source === 'stored' ? null : { id: source === 'signup' ? 'ui.cloud.021' : source === 'recovery' ? 'ui.cloud.138' : 'ui.cloud.120' })
  }, [clearSession, handleError, resetCloud, server])
  useEffect(() => {
    if (!server || sessionPlayerId === undefined || !token || verifiedIdentity.current === `${server}\n${token}`) return
    const ticket = scope.current.begin()
    setBusy(true); busyRef.current = true
    void verifyProfile({ token, playerId: sessionPlayerId, source: 'stored' }, ticket).finally(() => {
      if (ticket.current() && mounted.current) { busyRef.current = false; setBusy(false) }
      ticket.finish()
    })
    return () => { ticket.abort(); ticket.finish() }
  }, [server, sessionPlayerId, token, verifyProfile])
  useEffect(() => engine.subscribe(() => setSavePaused(engine.saveWriteState() !== 'ok')), [engine])
  const secondsLeft = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000))
  useEffect(() => {
    if (!secondsLeft) return
    const timer = setTimeout(() => {
      setLimits(previous => new Map([...previous].filter(([, until]) => until > Date.now())))
    }, Math.min(1000, Math.max(0, cooldownUntil - Date.now())))
    return () => clearTimeout(timer)
  }, [cooldownUntil, secondsLeft, limits])

  const setUsername = useCallback((value: string) => {
    precheck.current?.abort(); setAvailable(null); setUsernameState(value); setStatus(null)
  }, [])
  const setMode = useCallback((value: AuthMode) => {
    if (busyRef.current || profile) return
    precheck.current?.abort()
    setStatus(null); setVerification(null); setRecoveryCodeState(null)
    setAvailable(null); setPassword(''); setRecoveryCode(''); setModeState(value)
    if (value === 'signup') setUsernameState('')
  }, [profile])
  useEffect(() => {
    if (mode !== 'signup' || profile || verification || !server || secondsLeft || busy || !username.trim()) return
    const ticket = scope.current.begin()
    precheck.current = ticket
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await createCloudApi({ server, token: '' }).usernameAvailable(username.trim(), ticket.signal)
          if (!ticket.current() || !mounted.current) return
          setAvailable(result.available)
          if (!result.available) setStatus({ id: result.reason === 'bad_format' ? 'ui.cloud.103' : 'ui.cloud.016' })
        } catch (error) {
          if (ticket.current() && mounted.current) handleError(error)
        } finally { ticket.finish() }
      })()
    }, 350)
    return () => { clearTimeout(timer); ticket.abort(); ticket.finish() }
  }, [busy, secondsLeft, handleError, mode, profile, verification, server, username])

  const run = useCallback(async (work: (api: CloudApi, ticket: Ticket) => Promise<void>, writing = false, login = '') => {
    if (!mounted.current || busyRef.current || !active.current.server || cooldownUntil > Date.now()) return
    precheck.current?.abort()
    const ticket = scope.current.begin()
    const current = active.current
    busyRef.current = true; setBusy(true); setStatus(null)
    try {
      await work(createCloudApi({ server: current.server, token: current.session?.token ?? '' }), ticket)
    } catch (error) {
      if (ticket.current() && mounted.current) handleError(error, writing, login)
    } finally {
      if (ticket.current() && mounted.current) { busyRef.current = false; setBusy(false) }
      ticket.finish()
    }
  }, [cooldownUntil, handleError])

  const submitAuth = useCallback(() => {
    if (profile || busyRef.current || cooldownUntil > Date.now()) return
    if (verification) {
      void run((_, ticket) => verifyProfile(verification, ticket, freshRecoveryCode))
      return
    }
    const code = normalizeRecoveryInput(recoveryCode)
    if (mode === 'recovery' && !code) {
      setStatus({ id: recoveryCode.trim() ? 'ui.cloud.134' : 'ui.cloud.133' })
      return
    }
    if (mode !== 'recovery' && (!username.trim() || !password)) {
      setStatus({ id: 'ui.cloud.135' })
      return
    }
    void run(async (api, ticket) => {
      const auth = mode === 'recovery' ? await api.redeemRecovery(code!, undefined, ticket.signal)
        : mode === 'signup' ? await api.signup(username.trim(), password, ticket.signal)
          : await api.login(username.trim(), password, ticket.signal)
      if (!ticket.current() || !mounted.current) return
      const { playerId, nickname, username: name, token } = auth
      const pending = mode === 'signup' && auth.recoveryCode
        ? { owner: { playerId, nickname, username: name }, code: auth.recoveryCode } : null
      setPassword(''); setRecoveryCode('')
      await verifyProfile({ playerId, token, source: mode }, ticket, pending)
    }, false, mode === 'login' ? loginKey : '')
  }, [cooldownUntil, freshRecoveryCode, loginKey, mode, password, profile, recoveryCode, run, username, verification, verifyProfile])

  const localLogout = useCallback(() => { clearSession(); setStatus({ id: 'ui.cloud.122' }) }, [clearSession])
  const logout = useCallback(() => {
    void run(async (api, ticket) => {
      try { await api.logout(ticket.signal) } catch (error) {
        if (ticket.current() && mounted.current) {
          setLocalExitOffered(true); handleError(error)
          if (!(error instanceof CloudApiError && (error.status === 401 || error.status === 429))) setStatus({ id: 'ui.cloud.123' })
        }
        return
      }
      if (!ticket.current() || !mounted.current) return
      let noticeId = 'ui.cloud.131'
      try {
        await api.profile(ticket.signal)
      } catch (error) {
        noticeId = error instanceof CloudApiError && error.status === 401 ? 'ui.cloud.121' : 'ui.cloud.122'
      }
      if (!ticket.current() || !mounted.current) return
      clearSession(); setStatus({ id: noticeId })
    })
  }, [clearSession, handleError, run])

  const readMetadata = useCallback(async (api: CloudApi, ticket: Ticket) => {
    const save = await api.saveLatest(ticket.signal)
    if (!ticket.current() || !mounted.current) return
    setLatest({ version: save.version, createdAt: save.createdAt, size: save.size }); setUploadConfirm(null)
  }, [])
  const refresh = useCallback(() => { if (profile) void run(readMetadata) }, [profile, readMetadata, run])
  const previewUpload = useCallback(() => {
    if (!profile || engine.saveWriteState() !== 'ok') return
    setUploadConfirm(null); setDownloadCandidate(null)
    void run(async (api, ticket) => {
      const save = await api.saveLatest(ticket.signal)
      if (!ticket.current() || !mounted.current) return
      setLatest({ version: save.version, createdAt: save.createdAt, size: save.size })
      setUploadConfirm({ server, playerId: profile.playerId, baseVersion: save.version })
    })
  }, [engine, profile, run, server])
  const confirmUpload = useCallback(() => {
    const confirmation = uploadConfirm
    if (!confirmation || !profile || !matchesCloudTarget(confirmation, server, profile.playerId) || engine.saveWriteState() !== 'ok') return
    if (busyRef.current || cooldownUntil > Date.now() || !tryAcquireCloudSaveOperation()) {
      setStatus({ id: 'ui.cloud.157' })
      return
    }
    setUploadConfirm(null)
    void run(async (api, ticket) => {
      try {
        const snapshot = await engine.exportCloudSave()
        if (!ticket.current() || !mounted.current || engine.saveWriteState() !== 'ok') return
        if (!snapshot.ok || snapshot.text === undefined) { setStatus({ id: 'ui.cloud.124' }); return }
        const uploaded = await api.uploadSave(snapshot.text, confirmation.baseVersion, ticket.signal)
        if (!ticket.current() || !mounted.current) return
        setLatest({ version: uploaded.version, size: uploaded.size })
        recordCloudAutoBackupBaseline(server, profile.playerId, uploaded.version)
        setStatus({ id: 'ui.cloud.125', params: { p1: uploaded.version } })
      } catch (error) {
        if (!ticket.current() || !mounted.current) return
        if (error instanceof CloudApiError && error.status === 409) {
          setStatus({ id: 'ui.cloud.112' }); await readMetadata(api, ticket); return
        }
        throw error
      } finally {
        releaseCloudSaveOperation()
      }
    }, true)
  }, [cooldownUntil, engine, profile, readMetadata, run, server, uploadConfirm])
  const previewDownload = useCallback(() => {
    if (!profile) return
    setDownloadCandidate(null); setUploadConfirm(null)
    void run(async (api, ticket) => {
      const save = await api.saveLatest(ticket.signal)
      if (!ticket.current() || !mounted.current) return
      setDownloadCandidate(cloudDownloadPreview(save, { server, playerId: profile.playerId }))
    })
  }, [profile, run, server])
  const confirmDownload = useCallback(() => {
    const candidate = downloadCandidate
    if (!candidate || !profile || !matchesCloudTarget(candidate, server, profile.playerId) || engine.saveWriteState() !== 'ok') return
    if (busyRef.current || cooldownUntil > Date.now() || !tryAcquireCloudSaveOperation()) {
      setStatus({ id: 'ui.cloud.157' })
      return
    }
    setDownloadCandidate(null)
    void run(async (api, ticket) => {
      try {
        const verified = await api.profile(ticket.signal)
        if (!ticket.current() || !mounted.current || !matchesCloudTarget(candidate, server, verified.playerId) || engine.saveWriteState() !== 'ok') return
        applyingRef.current = true
        setApplying(true)
        const result = await engine.importCloudSave(candidate.text)
        if (!ticket.current() || !mounted.current) return
        if (result.ok) recordCloudAutoBackupBaseline(server, profile.playerId, candidate.version)
        setStatus(result.ok ? { id: 'ui.cloud.126' } : { id: 'ui.cloud.127', params: { p1: result.error ?? '' } })
      } finally {
        applyingRef.current = false
        if (mounted.current) {
          setApplying(false)
          setSavePaused(engine.saveWriteState() !== 'ok')
        }
        releaseCloudSaveOperation()
      }
    })
  }, [cooldownUntil, downloadCandidate, engine, profile, run, server])
  const copyRecovery = useCallback(async () => {
    if (!freshRecoveryCode) return
    const ticket = scope.current.begin()
    try {
      await navigator.clipboard.writeText(freshRecoveryCode.code)
      if (ticket.current() && mounted.current) setStatus({ id: 'ui.cloud.128' })
    } catch {
      if (ticket.current() && mounted.current) setStatus({ id: 'ui.cloud.129' })
    } finally { ticket.finish() }
  }, [freshRecoveryCode])
  const dismissRecovery = useCallback(() => {
    rememberRecoveryCode(server, active.current.session, null)
    setRecoveryCodeState(null)
  }, [server])

  return {
    serverConfigured: server !== '', session, profile, mode, setMode, username, setUsername, password,
    setPassword: (value: string) => { setPassword(value); setStatus(null) },
    recoveryCode, setRecoveryCode: (value: string) => { setRecoveryCode(value); setStatus(null) },
    freshRecoveryCode, dismissRecovery, available, busy, applying, latest, retryProfile: !!verification,
    status: secondsLeft ? { id: loginLimit > globalLimit ? 'ui.cloud.108' : 'ui.cloud.107', params: { p1: secondsLeft } } : status,
    uploadConfirm, downloadCandidate, setUploadConfirm, setDownloadCandidate, submitAuth, logout, localLogout, localExitOffered,
    refresh, previewUpload, confirmUpload, previewDownload, confirmDownload, copyRecovery, savePaused, coolingDown: secondsLeft > 0,
  }
}

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CloudApiError, normalizeCloudServerURL } from '../../../apps/desktop/src/renderer/src/features/cloud/api'
import {
  CloudRequestScope, cloudDownloadPreview, cloudErrorNotice, matchesCloudTarget,
  pendingRecoveryCode, rememberRecoveryCode, cloudRetryDelay,
} from '../../../apps/desktop/src/renderer/src/features/cloud/cloudState'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { createInitialState } from '../src/state'
import { serializeSaveFile } from '../src/save'
import { runSaveModule } from './helpers/save-shell'
import type { CloudApi } from '../../../apps/desktop/src/renderer/src/features/cloud/api'
import type { CloudPreferences } from '../../../apps/desktop/src/renderer/src/features/cloud/preferences'
import { DEFAULT_CLOUD_SERVER } from '../../../apps/desktop/src/renderer/src/features/cloud/preferences'
import * as cloudState from '../../../apps/desktop/src/renderer/src/features/cloud/cloudState'

const root = resolve(__dirname, '../../..')
const feature = 'apps/desktop/src/renderer/src/features/cloud/'
const source = (path: string) => readFileSync(resolve(root, path), 'utf8')
const target = { server: 'https://one.example', playerId: 7 }
const owner = { playerId: 7, username: 'pilot', nickname: 'Pilot' }

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('cloud settings controls', () => {
  it('has no player URL input, server label or apply action', () => {
    const panel = source(feature + 'CloudSavePanel.tsx')
    const ast = ts.createSourceFile('CloudSavePanel.tsx', panel, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const inputs: ts.JsxSelfClosingElement[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(ast) === 'input') inputs.push(node)
      ts.forEachChild(node, visit)
    }
    visit(ast)
    expect(inputs.length).toBeGreaterThan(0)
    for (const input of inputs) expect(input.getText(ast)).not.toMatch(/serverInput|inputMode="url"|autoComplete="url"|https?:/)
    expect(panel).not.toContain('ui.cloud.003')
    expect(panel).not.toContain('ui.cloud.004')
    expect(panel).not.toContain('applyServer')
  })

  it('mounts once in the account tab before local-save controls without a new settings tab', () => {
    const settings = source('apps/desktop/src/renderer/src/panels/appSettings.tsx')
    const save = settings.indexOf("{settingsPage === 'save' ? <>")
    const panel = settings.indexOf('<CloudSavePanel engine={engine} onApplyingChange={setCloudApplying} />')
    expect(panel).toBeGreaterThan(save)
    expect(panel).toBeLessThan(settings.indexOf('onReset()', save))
    expect(settings.match(/<CloudSavePanel /g)).toHaveLength(1)
    expect(settings).not.toContain("id: 'cloud'")
  })

  it('registers every literal cloud ID in both languages with matching parameters and distinct status meanings', () => {
    const slots = (value: string) => (value.match(/\{[^{}]+\}/g) ?? []).sort()
    const files = ['CloudSavePanel.tsx', 'useCloudAccount.ts', 'cloudState.ts', 'cloudAutoBackup.ts']
    for (const file of files) {
      for (const [, id] of source(feature + file).matchAll(/['"](ui\.cloud\.\d+)['"]/g)) {
        const row = L10N[id!]!
        expect(row, id).toBeDefined()
        expect(row.enDeferred, id).toBeUndefined()
        expect(row.zh, id).toMatch(/\p{Script=Han}/u)
        expect(row.en.replace(/\{[^{}]+\}/g, ''), id).toMatch(/[A-Za-z]/)
        expect(row.en, id).not.toMatch(/\p{Script=Han}|ui\.cloud\./u)
        expect(slots(row.en), id).toEqual(slots(row.zh))
        expect(l10nEntryText(row, 'zh'), id).toBe(row.zh)
        expect(l10nEntryText(row, 'en'), id).toBe(row.en)
      }
    }
    expect(cloudErrorNotice(new CloudApiError(401, 'invalid_token', 'private'))).toEqual({ id: 'ui.cloud.102' })
    expect(L10N['ui.cloud.042']!.zh).not.toBe(L10N['ui.cloud.102']!.zh)
    expect(L10N['ui.cloud.042']!.en).not.toBe(L10N['ui.cloud.102']!.en)
  })

  it('keeps the pending code only for its in-memory session, server and player', () => {
    const session = { ...owner, token: 'test-session' }
    const pending = { owner, code: 'secret-recovery' }
    rememberRecoveryCode(target.server, session, pending)
    expect(pendingRecoveryCode(target.server, session)).toEqual(pending)
    expect(pendingRecoveryCode(target.server, null)).toBeNull()
    expect(pendingRecoveryCode(target.server, { ...session })).toBeNull()
    expect(pendingRecoveryCode('https://two.example', session)).toBeNull()
    rememberRecoveryCode(target.server, session, null)
    expect(pendingRecoveryCode(target.server, session)).toBeNull()
    rememberRecoveryCode(target.server, session, { ...pending, owner: { ...owner, playerId: 8 } })
    expect(pendingRecoveryCode(target.server, session)).toBeNull()
  })

  it('invalidates confirmation for either a server or an account change', () => {
    expect(matchesCloudTarget(target, target.server, 7)).toBe(true)
    expect(matchesCloudTarget(target, 'https://two.example', 7)).toBe(false)
    expect(matchesCloudTarget(target, target.server, 8)).toBe(false)
    expect(matchesCloudTarget(target, target.server, undefined)).toBe(false)
  })
})

describe('settings local-commit close protection', () => {
  const ast = ts.createSourceFile('appSettings.tsx', source('apps/desktop/src/renderer/src/panels/appSettings.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const settings = ast.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'SettingsPanel')!
  const elements: Array<ts.JsxOpeningElement | ts.JsxSelfClosingElement> = []
  const declarations: ts.FunctionDeclaration[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) elements.push(node)
    if (ts.isFunctionDeclaration(node)) declarations.push(node)
    ts.forEachChild(node, visit)
  }
  visit(settings)
  const attribute = (node: typeof elements[number], name: string): ts.Expression => {
    const attr = node.attributes.properties.find((item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText(ast) === name)!
    if (attr.initializer && ts.isJsxExpression(attr.initializer)) return attr.initializer.expression!
    return attr.initializer as ts.Expression
  }
  const evaluate = (expression: ts.Node, bindings: Record<string, unknown>): unknown => {
    const js = ts.transpileModule(`(${expression.getText(ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
    return runInNewContext(js, bindings)
  }
  const roleTab = elements.find(node => node.tagName.getText(ast) === 'button' && node.attributes.properties.some(attr => ts.isJsxAttribute(attr) && attr.name.getText(ast) === 'role' && attr.initializer?.getText(ast) === '"tab"'))!
  const foot = elements.find(node => node.tagName.getText(ast) === 'div' && node.attributes.properties.some(attr => ts.isJsxAttribute(attr) && attr.initializer?.getText(ast) === '"app-settings-foot"'))!
  const footButtons = elements.filter(node => node.tagName.getText(ast) === 'button' && node.pos > foot.pos && node.end < foot.parent.end)
  const done = footButtons.at(-1)!
  const reset = footButtons.at(-2)!
  const mask = elements.find(node => node.tagName.getText(ast) === 'div' && node.attributes.properties.some(attr => ts.isJsxAttribute(attr) && attr.initializer?.getText(ast) === '"app-modal-mask"'))!
  const close = declarations.find(node => node.name?.text === 'onClose')!

  it.each([true, false])('runs actual mask, completion and navigation handlers with applying=%s', cloudApplying => {
    const onRequestClose = vi.fn()
    const bindings = {
      cloudApplying, onRequestClose, persist: vi.fn(), setSettingsPage: vi.fn(),
      page: { id: 'sound' }, setZoom: vi.fn(), setFs: vi.fn(), selectFont: vi.fn(),
      visibleSettingsPages: [{ id: 'save' }, { id: 'sound' }], index: 0,
      document: { getElementById: vi.fn(() => ({ focus: vi.fn() })) },
      onClose: undefined as unknown,
    }
    bindings.onClose = evaluate(close, bindings)
    ;(evaluate(attribute(mask, 'onClick'), bindings) as () => void)()
    ;(evaluate(attribute(done, 'onClick'), bindings) as () => void)()
    ;(evaluate(attribute(roleTab, 'onClick'), bindings) as () => void)()
    ;(evaluate(attribute(roleTab, 'onKeyDown'), bindings) as (event: unknown) => void)({ key: 'ArrowRight', preventDefault: vi.fn() })
    ;(evaluate(attribute(reset, 'onClick'), bindings) as () => void)()
    expect(onRequestClose).toHaveBeenCalledTimes(cloudApplying ? 0 : 2)
    expect(bindings.persist).toHaveBeenCalledTimes(cloudApplying ? 0 : 1)
    expect(bindings.setSettingsPage).toHaveBeenCalledTimes(cloudApplying ? 0 : 2)
    expect(bindings.selectFont).toHaveBeenCalledTimes(cloudApplying ? 0 : 1)
    for (const button of [done, reset, roleTab]) expect(evaluate(attribute(button, 'disabled'), bindings)).toBe(cloudApplying)
  })

  it('notifies the parent from the actual panel effect only with applying, not network busy', () => {
    const panelAst = ts.createSourceFile('CloudSavePanel.tsx', source(feature + 'CloudSavePanel.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let effect: ts.ArrowFunction | undefined
    const findEffect = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText(panelAst) === 'useEffect' && node.getText(panelAst).includes('onApplyingChange')) effect = node.arguments[0] as ts.ArrowFunction
      ts.forEachChild(node, findEffect)
    }
    findEffect(panelAst)
    const onApplyingChange = vi.fn()
    for (const applying of [false, true, false]) {
      const js = ts.transpileModule(`(${effect!.getText(panelAst)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
      const callback = runInNewContext(js, { onApplyingChange, cloud: { applying, busy: true } }) as () => void
      callback()
    }
    expect(onApplyingChange.mock.calls).toEqual([[false], [true], [false]])
  })
})

describe('cloud settings cancellation', () => {
  it('aborts every request and prevents late work after service switch or unmount', async () => {
    const scope = new CloudRequestScope()
    const first = scope.begin()
    const second = scope.begin()
    const commit = vi.fn()
    let resolveRequest!: () => void
    const transport = new Promise<void>(resolve => { resolveRequest = resolve })
    const pending = transport.then(() => { if (first.current()) commit() })
    scope.cancel()
    resolveRequest()
    await pending
    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(true)
    expect(commit).not.toHaveBeenCalled()
    const next = scope.begin()
    expect(next.current()).toBe(true)
    expect(next.signal.aborted).toBe(false)
    scope.cancel()
  })

  it('cancels an obsolete username check without invalidating other work', () => {
    const scope = new CloudRequestScope()
    const precheck = scope.begin()
    const current = scope.begin()
    precheck.abort()
    expect(precheck.current()).toBe(false)
    expect(current.current()).toBe(true)
    current.finish()
    scope.cancel()
    expect(current.current()).toBe(false)
  })
})

describe('cloud error mapping', () => {
  it('uses bounded server retry timing with safe fallbacks', () => {
    expect(cloudRetryDelay(new CloudApiError(429, 'rate_limited', '', { retryAfterMs: 2500 }))).toBe(2500)
    for (const retryAfterMs of [NaN, Infinity, -1, 0, 2 ** 31, Number.MAX_SAFE_INTEGER, '2500']) {
      expect(cloudRetryDelay(new CloudApiError(429, 'rate_limited', '', { retryAfterMs }))).toBe(60_000)
      expect(cloudRetryDelay(new CloudApiError(429, 'login_locked', '', { retryAfterMs }))).toBe(600_000)
    }
  })
  it.each([
    ['rate_limited', 400, '107'], ['login_locked', 400, '108'], ['unknown', 429, '107'],
  ])('always supplies retry seconds for %s with HTTP %s', (code, status, suffix) => {
    expect(cloudErrorNotice(new CloudApiError(status, code, '', { retryAfterMs: 2500 })))
      .toEqual({ id: `ui.cloud.${suffix}`, params: { p1: 3 } })
  })
  it.each([
    ['bad_credentials', 401, '101'], ['missing_token', 401, '102'], ['token_expired', 401, '102'],
    ['username_taken', 409, '016'], ['nickname_taken', 409, '016'], ['bad_username', 400, '103'],
    ['bad_password', 400, '104'], ['bad_recovery_code', 400, '134'], ['recovery_not_found', 404, '105'],
    ['rate_limited', 429, '107'], ['login_locked', 429, '108'], ['invalid_server', 0, '109'],
    ['network_error', 0, '110'], ['timeout', 0, '111'], ['save_conflict', 409, '112'],
    ['save_too_large', 413, '113'], ['response_too_large', 200, '113'], ['malformed_response', 200, '114'],
    ['invalid_base_version', 0, '115'], ['version_not_found', 404, '116'], ['internal_error', 500, '117'],
  ])('maps %s to a stable ID without displaying code or remote message', (code, status, suffix) => {
    expect(cloudErrorNotice(new CloudApiError(status as number, code as string, 'DO NOT DISPLAY')))
      .toEqual({ id: `ui.cloud.${suffix}`, ...(status === 429 ? { params: { p1: code === 'login_locked' ? 600 : 60 } } : {}) })
  })

  it('uses a generic fallback and reports uncertain writes without retrying', () => {
    expect(cloudErrorNotice(new Error('secret'))).toEqual({ id: 'ui.cloud.117' })
    expect(cloudErrorNotice(new CloudApiError(500, 'unknown', 'secret'))).toEqual({ id: 'ui.cloud.117' })
    expect(cloudErrorNotice(new CloudApiError(401, 'unknown', 'secret'))).toEqual({ id: 'ui.cloud.102' })
    expect(cloudErrorNotice(new CloudApiError(429, 'unknown', 'secret'))).toEqual({ id: 'ui.cloud.107', params: { p1: 60 } })
    expect(cloudErrorNotice(new CloudApiError(0, 'timeout', ''), true)).toEqual({ id: 'ui.cloud.119' })
    expect(cloudErrorNotice(new CloudApiError(0, 'network_error', ''), true)).toEqual({ id: 'ui.cloud.119' })
  })
})

describe('download candidate preflight', () => {
  it.each([false, true])('reads the actual pilot, timestamp and ironman flag (%s) without applying', ironman => {
    const state = createInitialState({ nowWallMs: 1000, seed: 42 })
    state.character.name = 'CloudPilot'
    state.ironman = { on: ironman, seq: 4 }
    const text = serializeSaveFile(state, 2000)
    const candidate = cloudDownloadPreview({ version: 3, data: text }, target)
    expect(candidate).toMatchObject({ ...target, version: 3, pilot: 'CloudPilot', savedAt: 2000, ironman, text })
    expect(state.character.name).toBe('CloudPilot')
  })

  it('rejects missing data, malformed JSON, wrong format, unsupported version, and >10MB', () => {
    expect(() => cloudDownloadPreview({ version: 0, data: null }, target)).toThrow(CloudApiError)
    expect(() => cloudDownloadPreview({ version: 1, data: '{' }, target)).toThrow()
    expect(() => cloudDownloadPreview({ version: 1, data: '{}' }, target)).toThrow()
    const text = serializeSaveFile(createInitialState({ nowWallMs: 0, seed: 1 }), 1)
    const future = JSON.parse(text)
    future.version = 1_000_000
    expect(() => cloudDownloadPreview({ version: 1, data: JSON.stringify(future) }, target)).toThrow()
    expect(() => cloudDownloadPreview({ version: 1, data: 'a'.repeat(10 * 1024 * 1024 + 1) }, target)).toThrow(CloudApiError)
  })
})

// 运行真实 hook；仅替换 React 调度器、网络、偏好及引擎边界，不另写业务流程。
interface HookView {
  retryProfile: boolean
  coolingDown: boolean
  recoveryCode: string
  password: string
  setRecoveryCode(value: string): void
  dismissRecovery(): void
  profile: typeof owner | null
  uploadConfirm: { baseVersion: number } | null
  status: { id: string; params?: Record<string, string | number> } | null
  serverConfigured: boolean
  username: string
  applying: boolean
  localExitOffered: boolean
  freshRecoveryCode: { owner: typeof owner; code: string } | null
  previewUpload(): void
  confirmUpload(): void
  setUsername(value: string): void
  setMode(value: string): void
  setPassword(value: string): void
  submitAuth(): void
  previewDownload(): void
  confirmDownload(): void
  refresh(): void
  logout(): void
  localLogout(): void
}

function hookFixture(stored = true, server = target.server) {
  type Slot = { value?: unknown; deps?: unknown[]; cleanup?: () => void }
  const slots: Slot[] = []
  let index = 0
  let dirty = false
  let effects: Array<() => void> = []
  const sameDeps = (a?: unknown[], b?: unknown[]) => a && b && a.length === b.length && a.every((value, at) => Object.is(value, b[at]))
  const hooks = {
    useState(initial: unknown) {
      const at = index++
      if (!slots[at]) slots[at] = { value: typeof initial === 'function' ? initial() : initial }
      return [slots[at]!.value, (next: unknown) => {
        const value = typeof next === 'function' ? next(slots[at]!.value) : next
        if (!Object.is(value, slots[at]!.value)) { slots[at]!.value = value; dirty = true }
      }]
    },
    useRef(value: unknown) {
      const at = index++
      if (!slots[at]) slots[at] = { value: { current: value } }
      return slots[at]!.value
    },
    useCallback(callback: unknown, deps: unknown[]) {
      const at = index++
      if (!slots[at] || !sameDeps(slots[at]!.deps, deps)) slots[at] = { value: callback, deps }
      return slots[at]!.value
    },
    useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
      const at = index++
      if (slots[at] && sameDeps(slots[at]!.deps, deps)) return
      const old = slots[at]
      slots[at] = { deps }
      effects.push(() => { old?.cleanup?.(); slots[at]!.cleanup = effect() })
    },
  }
  const profile = { playerId: 7, username: 'pilot', nickname: 'Pilot' }
  let preferences: CloudPreferences = { server, session: stored ? { ...profile, token: 'old-token' } : null }
  const window = new EventTarget()
  const changeSession = (session: CloudPreferences['session'], event = 'session-change') => {
    preferences = { server, session: session ? { ...session } : null }
    window.dispatchEvent(new Event(event))
  }
  const saveSession = vi.fn((_server: string, session: CloudPreferences['session']) => changeSession(session))
  const api = {
    profile: vi.fn(async () => profile),
    usernameAvailable: vi.fn(async () => ({ available: true })),
    login: vi.fn(async () => ({ ...profile, token: 'new-token' })),
    signup: vi.fn(async () => ({ ...profile, token: 'new-token', recoveryCode: 'memory-secret' })),
    redeemRecovery: vi.fn(async () => ({ ...profile, token: 'recovery-token' })),
    logout: vi.fn(async () => {}),
    saveLatest: vi.fn(async (_signal?: AbortSignal): Promise<{ version: number; data: string | null }> => ({ version: 0, data: null })),
    uploadSave: vi.fn(async () => ({ version: 1, size: 100 })), rotateRecovery: vi.fn(),
    chatHistory: vi.fn(async () => ({ channel: 'zh' as const, messages: [], nextBeforeId: null })),
    marketRelaySync: vi.fn(async () => ({
      protocolVersion: 1 as const, requestId: '', serverTime: 0,
      policy: { version: 1 as const, scarceMultiplier: 1, sampleRatio: 0, maxOffers: 0, maxPriceRatio: 1, offerTtlMs: 0 },
      offers: [], settlements: [], acknowledgedSettlementIds: [], acknowledgedFillIds: [],
    })),
  } satisfies CloudApi
  const factory = vi.fn(() => api)
  const engine = {
    state: { character: { name: 'LocalPilot' } }, saveWriteState: vi.fn(() => 'ok'),
    subscribe: vi.fn(() => () => {}),
    exportCloudSave: vi.fn(async () => ({ ok: true, text: 'exact-snapshot' })),
    importCloudSave: vi.fn(async () => ({ ok: true })),
  }
  const module = runSaveModule<{ useCloudAccount: (engine: unknown) => HookView }>(feature + 'useCloudAccount.ts', {
    react: hooks, './api': { CloudApiError, createCloudApi: factory, normalizeCloudServerURL }, './cloudState': cloudState,
    './preferences': {
      CLOUD_SESSION_CHANGE_EVENT: 'session-change',
      refreshCloudPreferences: () => preferences,
      readCloudPreferences: () => preferences,
      saveCloudSession: saveSession,
      saveCloudServer: (server: string) => { preferences = { server, session: null } },
    },
  }, { AbortController, URL, setTimeout, clearTimeout, window, Date })
  let view!: HookView
  function render() {
    index = 0; dirty = false; effects = []
    view = module.useCloudAccount(engine as never)
    for (const effect of effects) effect()
  }
  async function flush() {
    for (let tick = 0; tick < 20; tick++) { await Promise.resolve(); if (dirty) render() }
  }
  render()
  const unmount = () => { for (const slot of slots) slot.cleanup?.() }
  const remount = () => { unmount(); slots.length = 0; render() }
  return { api, engine, factory, saveSession, flush, render, view: () => view, unmount, remount, changeSession,
    session: () => preferences.session }
}

describe('账号找回与恢复码隔离', () => {
  async function signup(f: ReturnType<typeof hookFixture>) {
    f.view().setMode('signup'); await f.flush()
    f.view().setUsername(owner.username); f.view().setPassword('test-only'); await f.flush()
    f.view().submitAuth(); await f.flush()
    expect(f.view().freshRecoveryCode).toEqual({ owner, code: 'memory-secret' })
  }

  async function recovery(f: ReturnType<typeof hookFixture>) {
    f.view().setMode('recovery'); await f.flush()
    f.view().setRecoveryCode(' abcd-efgh jklm-npqr '); await f.flush()
    f.view().submitAuth(); await f.flush()
  }

  it.each(['logout', 'localLogout', 'expired', 'session-change', 'storage'])('未关闭恢复码时，%s 后重开账户页不再展示', async action => {
    const f = hookFixture(false)
    await signup(f)
    f.remount()
    expect(f.view().freshRecoveryCode).toBeNull()
    await f.flush()
    expect(f.view().freshRecoveryCode?.code).toBe('memory-secret')
    const previous = f.session()
    if (action === 'logout') f.view().logout()
    else if (action === 'localLogout') f.view().localLogout()
    else if (action === 'expired') {
      f.api.saveLatest.mockRejectedValueOnce(new CloudApiError(401, 'token_expired', ''))
      f.view().refresh()
    } else f.changeSession(null, action)
    await f.flush()
    expect(f.session()).toBeNull()
    expect(f.view().freshRecoveryCode).toBeNull()
    expect(pendingRecoveryCode(target.server, previous)).toBeNull()
    f.remount(); await f.flush()
    expect(f.view().freshRecoveryCode).toBeNull()
    expect(f.view().profile).toBeNull()
    f.unmount()
  })

  it('确认保存恢复码后，同一会话再次核验也不重显', async () => {
    const f = hookFixture(false)
    await signup(f)
    f.view().dismissRecovery(); await f.flush()
    f.remount(); await f.flush()
    expect(f.view().profile).toEqual(owner)
    expect(f.view().freshRecoveryCode).toBeNull()
    f.unmount()
  })

  it('切号取消尚未完成的核验，迟到的原账号响应不能恢复旧码或覆盖新账号', async () => {
    const f = hookFixture(false)
    await signup(f)
    let finish!: (value: typeof owner) => void
    f.api.profile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    f.remount(); await f.flush()
    const next = { playerId: 8, nickname: 'Other', username: 'other' }
    f.api.profile.mockResolvedValueOnce(next)
    f.changeSession({ ...next, token: 'other-session' }, 'storage'); await f.flush()
    finish(owner); await f.flush()
    expect(f.session()).toEqual({ ...next, token: 'other-session' })
    expect(f.view().profile).toEqual(next)
    expect(f.view().freshRecoveryCode).toBeNull()
    f.unmount()
  })

  it('注册后资料失败只救济当前操作，切换方式会清除本次恢复码和待核验凭据', async () => {
    const f = hookFixture(false)
    f.api.profile.mockRejectedValueOnce(new CloudApiError(503, 'internal_error', ''))
    await signup(f)
    expect(f.view().retryProfile).toBe(true)
    f.view().setMode('login'); await f.flush()
    expect(f.view().retryProfile).toBe(false)
    expect(f.view().freshRecoveryCode).toBeNull()
    f.remount(); await f.flush()
    expect(f.view().freshRecoveryCode).toBeNull()
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    expect(f.saveSession).not.toHaveBeenCalled()
    f.unmount()
  })

  it('空输入和错误格式不发请求，服务端拒绝和本地格式提示分开，切换方式清除旧提示', async () => {
    const f = hookFixture(false)
    f.view().submitAuth(); await f.flush()
    expect(f.view().status?.id).toBe('ui.cloud.135')
    f.view().setMode('recovery'); await f.flush()
    f.view().setRecoveryCode('  '); await f.flush()
    f.view().submitAuth(); await f.flush()
    expect(f.view().status?.id).toBe('ui.cloud.133')
    for (const value of ['1234', 'abcd-efgh-jklm-npqr-s', 'abcd-efgh-jklm-np!r']) {
      f.view().setRecoveryCode(value); await f.flush()
      f.view().submitAuth(); await f.flush()
      expect(f.view().status?.id).toBe('ui.cloud.134')
    }
    expect(f.factory).not.toHaveBeenCalled()
    f.api.redeemRecovery.mockRejectedValueOnce(new CloudApiError(404, 'recovery_not_found', ''))
    await recovery(f)
    expect(f.api.redeemRecovery).toHaveBeenCalledWith('ABCDEFGHJKLMNPQR', undefined, expect.any(AbortSignal))
    expect(f.view().status?.id).toBe('ui.cloud.105')
    f.view().setMode('login'); await f.flush()
    expect(f.view().status).toBeNull()
    expect(f.view().recoveryCode).toBe('')
    expect(f.api.profile).not.toHaveBeenCalled()
    f.unmount()
  })

  it('兑换后只重试资料核验，不重复兑换、不自动读写云档', async () => {
    const f = hookFixture(false)
    f.api.profile.mockRejectedValueOnce(new CloudApiError(500, 'internal_error', ''))
    await recovery(f)
    expect(f.view().status?.id).toBe('ui.cloud.136')
    expect(f.view().retryProfile).toBe(true)
    expect(f.view().recoveryCode).toBe('')
    expect(f.saveSession).not.toHaveBeenCalled()
    f.view().submitAuth(); f.view().submitAuth(); await f.flush()
    expect(f.api.redeemRecovery).toHaveBeenCalledTimes(1)
    expect(f.api.profile).toHaveBeenCalledTimes(2)
    expect(f.factory).toHaveBeenLastCalledWith({ server: target.server, token: 'recovery-token' })
    expect(f.view().retryProfile).toBe(false)
    expect(f.view().status?.id).toBe('ui.cloud.138')
    expect(f.session()).toEqual({ ...owner, token: 'recovery-token' })
    expect(f.api.saveLatest).not.toHaveBeenCalled()
    expect(f.api.uploadSave).not.toHaveBeenCalled()
    expect(f.api.rotateRecovery).not.toHaveBeenCalled()
    f.view().refresh(); await f.flush()
    expect(f.api.saveLatest).toHaveBeenCalledTimes(1)
    f.unmount()
  })

  it('资料限流期间禁止重试，到期后手动核验，不重发兑换请求', async () => {
    vi.useFakeTimers()
    const f = hookFixture(false)
    f.api.profile.mockRejectedValueOnce(new CloudApiError(429, 'rate_limited', '', { retryAfterMs: 2300 }))
    await recovery(f)
    expect(f.view().status).toEqual({ id: 'ui.cloud.107', params: { p1: 3 } })
    expect(f.view().retryProfile).toBe(true)
    f.view().submitAuth(); await f.flush()
    await vi.advanceTimersByTimeAsync(2300); await f.flush()
    expect(f.view().status?.id).toBe('ui.cloud.136')
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    expect(f.session()).toBeNull()
    f.view().submitAuth(); await f.flush()
    expect(f.api.redeemRecovery).toHaveBeenCalledTimes(1)
    expect(f.api.profile).toHaveBeenCalledTimes(2)
    expect(f.view().status?.id).toBe('ui.cloud.138')
    f.unmount()
  })

  it('关闭账户页会丢弃本次未核验的临时凭据，再次进入不自动重试', async () => {
    const f = hookFixture(false)
    f.api.profile.mockRejectedValueOnce(new CloudApiError(0, 'network_error', ''))
    await signup(f)
    f.remount(); await f.flush()
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    expect(f.view().retryProfile).toBe(false)
    expect(f.view().freshRecoveryCode).toBeNull()
    expect(f.saveSession).not.toHaveBeenCalled()
    f.unmount()
  })

  it.each(['expired', 'wrong-player'])('资料核验返回 %s 时撤销待核验状态，不保留凭据', async result => {
    const f = hookFixture(false)
    f.api.profile.mockRejectedValueOnce(new CloudApiError(0, 'timeout', ''))
    await signup(f)
    if (result === 'expired') f.api.profile.mockRejectedValueOnce(new CloudApiError(401, 'invalid_token', ''))
    else f.api.profile.mockResolvedValueOnce({ ...owner, playerId: 8 })
    f.view().submitAuth(); await f.flush()
    expect(f.view().status?.id).toBe('ui.cloud.102')
    expect(f.view().freshRecoveryCode).toBeNull()
    expect(f.view().retryProfile).toBe(false)
    expect(f.session()).toBeNull()
    f.unmount()
  })

  it('密码锁仅影响同一用户名，通用限流覆盖所有方式且不缩短原密码锁', async () => {
    vi.useFakeTimers()
    const f = hookFixture(false)
    f.view().setUsername(' Pilot '); f.view().setPassword('test-only'); await f.flush()
    f.api.login.mockRejectedValueOnce(new CloudApiError(429, 'login_locked', ''))
    f.view().submitAuth(); await f.flush()
    expect(f.view().status).toEqual({ id: 'ui.cloud.108', params: { p1: 600 } })
    f.view().setUsername('other'); await f.flush()
    expect(f.view().coolingDown).toBe(false)
    f.view().setUsername('pilot'); await f.flush()
    f.view().submitAuth(); await f.flush()
    expect(f.api.login).toHaveBeenCalledTimes(1)
    f.api.redeemRecovery.mockRejectedValueOnce(new CloudApiError(429, 'rate_limited', '', { retryAfterMs: 2500 }))
    await recovery(f)
    expect(f.view().password).toBe('')
    expect(f.view().status).toEqual({ id: 'ui.cloud.107', params: { p1: 3 } })
    f.view().setMode('signup'); await f.flush()
    expect(f.view().coolingDown).toBe(true)
    await recovery(f)
    expect(f.api.redeemRecovery).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2500); await f.flush()
    expect(f.view().coolingDown).toBe(false)
    f.view().setMode('login'); f.view().setUsername('pilot'); await f.flush()
    expect(f.view().status).toEqual({ id: 'ui.cloud.108', params: { p1: 598 } })
    await vi.advanceTimersByTimeAsync(597500); await f.flush()
    expect(f.view().status).toBeNull()
    f.unmount()
  })
})

describe('actual cloud hook workflow', () => {
  it('starts blank and makes no unauthenticated default-loopback requests or pilot-name edits', async () => {
    const f = hookFixture(false, DEFAULT_CLOUD_SERVER); await f.flush()
    expect(f.view().username).toBe('')
    f.view().setUsername('TypedLogin'); await f.flush()
    f.view().setMode('signup'); await f.flush()
    expect(f.view().username).toBe('')
    f.view().setMode('login'); await f.flush()
    f.view().setMode('signup'); await f.flush()
    expect(f.view().username).toBe('')
    expect(f.factory).not.toHaveBeenCalled()
    expect(f.view()).not.toHaveProperty('serverInput')
    expect(f.view()).not.toHaveProperty('applyServer')
    expect(f.view()).not.toHaveProperty('server')
    expect(f.view().serverConfigured).toBe(true)
    f.view().setUsername('IndependentAccount'); await f.flush()
    f.view().setPassword('password-123'); await f.flush()
    f.view().submitAuth(); await f.flush()
    expect(f.api.signup).toHaveBeenCalledWith('IndependentAccount', 'password-123', expect.any(AbortSignal))
    expect(f.engine.state.character.name).toBe('LocalPilot')
    f.unmount()
  })
  it.each([
    ['200', 'ui.cloud.131'], ['401', 'ui.cloud.121'], ['network', 'ui.cloud.122'],
  ])('verifies the same token after logout: profile %s clears only local persistence and reports accurately', async (result, noticeId) => {
    const f = hookFixture(); await f.flush()
    const factoryCalls = f.factory.mock.calls.length
    f.saveSession.mockClear()
    if (result === '401') f.api.profile.mockRejectedValueOnce(new CloudApiError(401, 'invalid_token', ''))
    if (result === 'network') f.api.profile.mockRejectedValueOnce(new CloudApiError(0, 'network_error', ''))
    f.view().logout(); await f.flush()
    expect(f.api.logout).toHaveBeenCalledTimes(1)
    expect(f.api.profile).toHaveBeenCalledTimes(2)
    expect(f.factory.mock.calls.length).toBe(factoryCalls + 1)
    expect(f.factory).toHaveBeenLastCalledWith({ server: target.server, token: 'old-token' })
    expect(f.view().status?.id).toBe(noticeId)
    expect(f.view().profile).toBeNull()
    expect(f.saveSession.mock.calls).toEqual([[target.server, null]])
    f.unmount()
  })

  it('retains the explicit local exit option when logout itself fails', async () => {
    const f = hookFixture(); await f.flush()
    f.saveSession.mockClear()
    f.api.logout.mockRejectedValueOnce(new CloudApiError(0, 'network_error', ''))
    f.view().logout(); await f.flush()
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    expect(f.view().profile).not.toBeNull()
    expect(f.view().localExitOffered).toBe(true)
    expect(f.saveSession).not.toHaveBeenCalled()
    f.view().localLogout(); await f.flush()
    expect(f.saveSession).toHaveBeenLastCalledWith(target.server, null)
    expect(f.view().status?.id).toBe('ui.cloud.122')
    f.unmount()
  })

  it('verifies a stored token once without any automatic cloud read or write', async () => {
    const f = hookFixture()
    await f.flush()
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    expect(f.api.saveLatest).not.toHaveBeenCalled()
    expect(f.engine.exportCloudSave).not.toHaveBeenCalled()
    expect(f.view().profile?.nickname).toBe('Pilot')
    f.render(); await f.flush()
    expect(f.api.profile).toHaveBeenCalledTimes(1)
    f.unmount()
  })

  it('can confirm a first upload with baseVersion 0 and the exact persisted snapshot', async () => {
    const f = hookFixture(); await f.flush()
    f.view().previewUpload(); await f.flush()
    expect(f.view().uploadConfirm?.baseVersion).toBe(0)
    expect(f.api.uploadSave).not.toHaveBeenCalled()
    f.view().confirmUpload(); await f.flush()
    expect(f.api.uploadSave).toHaveBeenCalledWith('exact-snapshot', 0, expect.any(AbortSignal))
    expect(f.view().uploadConfirm).toBeNull()
    expect(f.view().status?.id).toBe('ui.cloud.125')
    f.unmount()
  })

  it('does not PUT after unmounting a configured-server panel while its snapshot is pending', async () => {
    const f = hookFixture(); await f.flush()
    f.view().previewUpload(); await f.flush()
    let finish!: (value: { ok: boolean; text: string }) => void
    f.engine.exportCloudSave.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    f.view().confirmUpload(); await f.flush()
    f.unmount()
    finish({ ok: true, text: 'old-server-snapshot' }); await f.flush()
    expect(f.api.uploadSave).not.toHaveBeenCalled()
    expect(f.view().uploadConfirm).toBeNull()
  })

  it('drops confirmations on 409 and refreshes metadata without retrying the write', async () => {
    const f = hookFixture(); await f.flush()
    f.view().previewUpload(); await f.flush()
    f.api.uploadSave.mockRejectedValueOnce(new CloudApiError(409, 'save_conflict', ''))
    f.view().confirmUpload(); await f.flush()
    expect(f.api.uploadSave).toHaveBeenCalledTimes(1)
    expect(f.api.saveLatest).toHaveBeenCalledTimes(2)
    expect(f.view().uploadConfirm).toBeNull()
    expect(f.view().status?.id).toBe('ui.cloud.112')
    f.unmount()
  })

  it('reports uncertain upload without a retry', async () => {
    const f = hookFixture(); await f.flush()
    f.view().previewUpload(); await f.flush()
    f.api.uploadSave.mockRejectedValueOnce(new CloudApiError(0, 'timeout', ''))
    f.view().confirmUpload(); await f.flush()
    expect(f.api.uploadSave).toHaveBeenCalledTimes(1)
    expect(f.view().status?.id).toBe('ui.cloud.119')
    f.unmount()
  })

  it('preserves signup recovery in memory when profile fails, without persisting auth payload', async () => {
    const f = hookFixture(false); await f.flush()
    f.view().setMode('signup'); await f.flush()
    expect(f.view().username).toBe('')
    f.view().setUsername('IndependentAccount'); await f.flush()
    f.view().setPassword('password-123'); await f.flush()
    f.api.profile.mockRejectedValueOnce(new CloudApiError(0, 'network_error', ''))
    f.view().submitAuth(); await f.flush()
    expect(f.view().freshRecoveryCode).toEqual({ owner, code: 'memory-secret' })
    expect(f.saveSession).not.toHaveBeenCalled()
    expect(f.view().retryProfile).toBe(true)
    expect(pendingRecoveryCode(target.server, f.session())).toBeNull()
    f.view().submitAuth(); await f.flush()
    expect(f.api.signup).toHaveBeenCalledTimes(1)
    expect(f.api.profile).toHaveBeenCalledTimes(2)
    expect(f.view().profile).toEqual(owner)
    expect(pendingRecoveryCode(target.server, f.session())?.code).toBe('memory-secret')
    expect(f.session()).not.toHaveProperty('recoveryCode')
    f.unmount()
  })

  it('ignores a late profile after unmount and blocks writes when storage is unavailable', async () => {
    const f = hookFixture(); await f.flush()
    f.engine.saveWriteState.mockReturnValue('unavailable')
    f.view().previewUpload(); await f.flush()
    expect(f.api.saveLatest).not.toHaveBeenCalled()
    f.api.saveLatest.mockImplementationOnce(() => new Promise(() => {}))
    f.view().refresh(); await f.flush()
    const signal = f.api.saveLatest.mock.calls[0]?.[0]
    f.unmount()
    expect(signal?.aborted).toBe(true)
    expect(f.api.uploadSave).not.toHaveBeenCalled()
  })

  it('resets applying in finally without exposing server configuration actions', async () => {
    const f = hookFixture(); await f.flush()
    const text = serializeSaveFile(createInitialState({ nowWallMs: 0, seed: 3 }), 1)
    f.api.saveLatest.mockResolvedValueOnce({ version: 1, data: text })
    f.view().previewDownload(); await f.flush()
    let finish!: (value: { ok: boolean }) => void
    f.engine.importCloudSave.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    f.view().confirmDownload(); await f.flush()
    expect(f.view().applying).toBe(true)
    expect(f.view()).not.toHaveProperty('setServerInput')
    expect(f.view()).not.toHaveProperty('applyServer')
    expect(f.view()).not.toHaveProperty('server')
    expect(f.view().serverConfigured).toBe(true)
    finish({ ok: true }); await f.flush()
    expect(f.view().applying).toBe(false)
    expect(f.view().status?.id).toBe('ui.cloud.126')
    f.unmount()
  })
})

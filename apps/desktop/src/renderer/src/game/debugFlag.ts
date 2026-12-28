import { isLocalDebugOrigin } from '@whale/core'

const DEBUG_KEY = 'whale-idle:debug'
const STATION_KEY = 'whale:idle:station-preview'

function stationReleased(): boolean {
  if (typeof location === 'undefined') return false
  if (location.origin === 'https://game.bajibaji.party:7777') return true
  return location.origin === 'https://yahzj.github.io' && location.pathname.startsWith('/Deepseek-EVE/')
}

/** 两个正式入口开放。仅本机回环地址接受预览参数，调试权限保持独立。 */
export function stationPreviewEnabled(): boolean {
  if (stationReleased()) return true
  if (!debugAllowed() || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)) return false
  try {
    const opt = new URLSearchParams(location.search).get('station-preview')
    if (opt === '1' || opt === '0') return opt === '1'
    return debugEnabled() || localStorage.getItem(STATION_KEY) === '1'
  } catch { return false }
}

export function initializeStationPreview(): boolean {
  if (stationReleased()) return true
  if (!debugAllowed() || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)) return false
  try {
    const opt = new URLSearchParams(location.search).get('station-preview')
    if (opt === '1') localStorage.setItem(STATION_KEY, '1')
    if (opt === '0') localStorage.removeItem(STATION_KEY)
  } catch { /* 禁用持久化时只对当前网址生效。 */ }
  return stationPreviewEnabled()
}

export function debugAllowed(): boolean {
  try {
    if (typeof location === 'undefined') return false
    return isLocalDebugOrigin(location.protocol, location.hostname)
  } catch {
    return false
  }
}

export function debugEnabled(): boolean {
  if (!debugAllowed()) return false
  try {
    const v = localStorage.getItem(DEBUG_KEY)
    return v === '1' || v === 'true'
  } catch {
    return false
  }
}

export function setDebugEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(DEBUG_KEY, '1')
    else localStorage.removeItem(DEBUG_KEY)
  } catch {
  }
}

export function futureWormholeEnabled(): boolean {
  if (!debugEnabled()) return false
  try {
    return localStorage.getItem('whale-idle:future-wormhole') === '1' || localStorage.getItem('whale-idle:wh-expedition-test') === '1'
  } catch { return false }
}

export function planetaryEnabled(): boolean {
  return debugEnabled()
}

export function setFutureWormholeEnabled(on: boolean): void {
  if (!debugAllowed()) return
  try {
    if (on) localStorage.setItem('whale-idle:future-wormhole', '1')
    else localStorage.removeItem('whale-idle:future-wormhole')
    window.dispatchEvent(new Event('whale-future-wormhole-change'))
  } catch { }
}

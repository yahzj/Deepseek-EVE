export type OnboardingKind = 'welcome' | 'pro'

export const ONBOARDING_KEYS: Record<OnboardingKind, string> = {
  welcome: 'whale-idle:exch-onboard-welcome',
  pro: 'whale-idle:exch-onboard-pro',
}

export interface OnboardingSeen {
  welcome: boolean
  pro: boolean
}

export interface ReadStore {
  getItem(key: string): string | null
}

export interface WriteStore {
  setItem(key: string, value: string): void
}

function browserStore(): (ReadStore & WriteStore) | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export function readOnboardingSeen(store: ReadStore | undefined = browserStore()): OnboardingSeen {
  const seen = (kind: OnboardingKind): boolean => {
    try {
      return store?.getItem(ONBOARDING_KEYS[kind]) === '1'
    } catch {
      return false
    }
  }
  return { welcome: seen('welcome'), pro: seen('pro') }
}

export function markOnboardingSeen(kind: OnboardingKind, store: WriteStore | undefined = browserStore()): void {
  try {
    store?.setItem(ONBOARDING_KEYS[kind], '1')
  } catch {
  }
}

export function welcomeTourDue(input: {
  guest: boolean
  ready: boolean
  seen: boolean
  active: boolean
}): boolean {
  return !input.guest && input.ready && !input.seen && !input.active
}

export function proTourDue(input: {
  guest: boolean
  ready: boolean
  listed: boolean
  mode: 'simple' | 'pro'
  seenWelcome: boolean
  idle: boolean
  seen: boolean
}): boolean {
  return (
    !input.guest &&
    input.ready &&
    input.listed &&
    input.mode === 'pro' &&
    input.seenWelcome &&
    input.idle &&
    !input.seen
  )
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface TourSpot {
  left: number
  top: number
  width: number
  height: number
}

export interface TourPlacement {
  spot: TourSpot | null
  bubble: {
    left: number
    top: number
    below: boolean
  }
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), Math.max(low, high))

export function tourPlacement(target: Box | null, bubble: Size, view: Size): TourPlacement {
  const margin = 12
  const gap = 12
  const pad = 4
  const width = Math.max(0, view.width)
  const height = Math.max(0, view.height)
  if (!target) {
    return {
      spot: null,
      bubble: {
        left: clamp((width - bubble.width) / 2, margin, width - bubble.width - margin),
        top: clamp((height - bubble.height) / 2, margin, height - bubble.height - margin),
        below: true,
      },
    }
  }
  const spot: TourSpot = {
    left: Math.max(0, target.left - pad),
    top: Math.max(0, target.top - pad),
    width: Math.max(0, Math.min(width, target.width + pad * 2)),
    height: Math.max(0, Math.min(height, target.height + pad * 2)),
  }
  const left = clamp((target.left + target.right) / 2 - bubble.width / 2, margin, width - bubble.width - margin)
  const belowTop = target.bottom + pad + gap
  const aboveTop = target.top - pad - gap - bubble.height
  if (belowTop + bubble.height <= height - margin) {
    return { spot, bubble: { left, top: belowTop, below: true } }
  }
  if (aboveTop >= margin) {
    return { spot, bubble: { left, top: aboveTop, below: false } }
  }
  return {
    spot,
    bubble: {
      left,
      top: Math.max(margin, height - bubble.height - margin),
      below: false,
    },
  }
}

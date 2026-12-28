import { useEffect, useLayoutEffect, useRef } from 'react'

const panels = '.xd-stage .xd-seat, .xd-supply, .xd-history, .pvs-panel, .pvs-bar, .xd-bot-grid > .xd-panel'
const reduce = '(prefers-reduced-motion: reduce)'

function motionOff() {
  return document.hidden || document.body.classList.contains('no-fx') || window.matchMedia(reduce).matches
}

export function useExchangeMotion() {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const page = root.current
    if (!page) return
    const media = window.matchMedia(reduce)
    let frame = 0
    let lit: HTMLElement[] = []
    let x = 0
    let y = 0
    let target: HTMLElement | null = null

    function clear() {
      cancelAnimationFrame(frame)
      frame = 0
      for (const el of lit) el.removeAttribute('data-lit')
      lit = []
      target = null
    }

    function paint() {
      frame = 0
      if (!target?.isConnected || motionOff()) return clear()
      const seats = target.closest('.xd-seats')
      const group = seats ? Array.from(seats.querySelectorAll<HTMLElement>('.xd-seat')) : [target]
      const hits = group.map(el => {
        const rect = el.getBoundingClientRect()
        const px = (x - rect.left) * el.offsetWidth / rect.width
        const py = (y - rect.top) * el.offsetHeight / rect.height
        return { el, px, py, scroll: el.scrollTop }
      })
      for (const el of lit) if (!group.includes(el)) el.removeAttribute('data-lit')
      lit = group
      for (const { el, px, py, scroll } of hits) {
        el.style.setProperty('--ex-light-x', Math.round(px) + 'px')
        el.style.setProperty('--ex-light-y', Math.round(py) + 'px')
        el.style.setProperty('--ex-light-scroll', scroll + 'px')
        if (!el.hasAttribute('data-lit')) el.setAttribute('data-lit', '')
      }
    }

    function move(event: PointerEvent) {
      if (event.pointerType === 'touch' || !(event.target instanceof Element)) return clear()
      target = event.target.closest<HTMLElement>(panels)
      if (!target || media.matches || document.body.classList.contains('no-fx')) return clear()
      x = event.clientX
      y = event.clientY
      if (!frame) frame = requestAnimationFrame(paint)
    }

    page.addEventListener('pointermove', move, { passive: true })
    page.addEventListener('pointerleave', clear)
    page.addEventListener('pointercancel', clear)
    page.addEventListener('scroll', clear, true)
    window.addEventListener('blur', clear)
    document.addEventListener('visibilitychange', clear)
    media.addEventListener('change', clear)
    return () => {
      clear()
      page.removeEventListener('pointermove', move)
      page.removeEventListener('pointerleave', clear)
      page.removeEventListener('pointercancel', clear)
      page.removeEventListener('scroll', clear, true)
      window.removeEventListener('blur', clear)
      document.removeEventListener('visibilitychange', clear)
      media.removeEventListener('change', clear)
    }
  }, [])
  return root
}

export function useExchangeIndicator(active: string) {
  const bar = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const next = bar.current?.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]')
    const from = previous.current
    previous.current = next ?? null
    const line = next?.querySelector<HTMLElement>('.pvs-indicator')
    if (!next || !from?.isConnected || from === next || !line || motionOff() || !next.offsetWidth) return
    const dx = from.offsetLeft - next.offsetLeft
    const dy = from.offsetTop - next.offsetTop
    if (dy !== 0) return
    const animation = line.animate([
      { transform: 'translateX(' + dx + 'px) scaleX(' + from.offsetWidth / next.offsetWidth + ')' },
      { transform: 'translateX(0) scaleX(1)' },
    ], { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
    return () => animation.cancel()
  }, [active])
  return bar
}

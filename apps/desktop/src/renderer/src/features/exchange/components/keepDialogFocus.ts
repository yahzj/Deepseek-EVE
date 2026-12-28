import type { KeyboardEvent } from 'react'

export function keepDialogFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab') return
  const items = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled, a[href]')
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || (event.shiftKey
    ? event.target === first || event.target === event.currentTarget
    : event.target === last)) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target?.focus()
  }
}

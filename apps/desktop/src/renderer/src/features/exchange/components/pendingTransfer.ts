export type PendingTransfer = { nonce: string; amount: number }

export interface PendingTransferStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const PREFIX = 'whale-idle:exch-pending-transfer:'

export function pendingTransferKey(scope: string, kind: 'deposit' | 'withdraw'): string {
  return `${PREFIX}${kind}:${scope}`
}

export function readPendingTransfer(store: PendingTransferStore, key: string): PendingTransfer | null {
  try {
    const raw = store.getItem(key)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return null
    const pending = value as Partial<PendingTransfer>
    if (
      typeof pending.nonce !== 'string' ||
      pending.nonce === '' ||
      typeof pending.amount !== 'number' ||
      !Number.isSafeInteger(pending.amount) ||
      pending.amount <= 0
    )
      return null
    return { nonce: pending.nonce, amount: pending.amount }
  } catch {
    return null
  }
}

export function writePendingTransfer(
  store: PendingTransferStore,
  key: string,
  pending: PendingTransfer | null,
): void {
  try {
    if (pending === null) store.removeItem(key)
    else store.setItem(key, JSON.stringify({ nonce: pending.nonce, amount: pending.amount }))
  } catch {
  }
}

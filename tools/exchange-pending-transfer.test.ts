import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  pendingTransferKey,
  readPendingTransfer,
  writePendingTransfer,
  type PendingTransferStore,
} from '../apps/desktop/src/renderer/src/features/exchange/components/pendingTransfer'

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const store: PendingTransferStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
  return { store, data }
}

test('未决出入金记录跨重启恢复，按类型与账号隔离', () => {
  const first = memoryStore()
  const key = pendingTransferKey('https://game.example:8443|7', 'deposit')
  writePendingTransfer(first.store, key, { nonce: 'n-1', amount: 1000 })
  const restarted = memoryStore(Object.fromEntries(first.data)).store
  assert.deepEqual(readPendingTransfer(restarted, key), { nonce: 'n-1', amount: 1000 })
  assert.equal(readPendingTransfer(restarted, pendingTransferKey('https://game.example:8443|7', 'withdraw')), null)
  assert.equal(readPendingTransfer(restarted, pendingTransferKey('https://game.example:8443|8', 'deposit')), null)
})

test('确认成功或明确失败后清除未决记录', () => {
  const { store } = memoryStore()
  const key = pendingTransferKey('scope', 'withdraw')
  writePendingTransfer(store, key, { nonce: 'n-2', amount: 500 })
  writePendingTransfer(store, key, null)
  assert.equal(readPendingTransfer(store, key), null)
})

test('损坏或非法的未决记录按无记录处理', () => {
  for (const raw of ['{', 'null', '[]', '{"nonce":"","amount":1}', '{"nonce":"n","amount":0}', '{"nonce":"n","amount":1.5}', '{"nonce":1,"amount":1}']) {
    const { store } = memoryStore({ k: raw })
    assert.equal(readPendingTransfer(store, 'k'), null, raw)
  }
})

test('存储不可用时读写不抛错', () => {
  const broken: PendingTransferStore = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
    removeItem: () => {
      throw new Error('denied')
    },
  }
  assert.equal(readPendingTransfer(broken, 'k'), null)
  assert.doesNotThrow(() => writePendingTransfer(broken, 'k', { nonce: 'n', amount: 1 }))
  assert.doesNotThrow(() => writePendingTransfer(broken, 'k', null))
})

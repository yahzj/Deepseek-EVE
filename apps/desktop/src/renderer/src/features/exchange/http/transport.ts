import { tr } from '../../../i18n/locale'
import type { Unsubscribe } from '../client'
import { ExchangeError } from '../errors'

export class ExchangeOfflineError extends ExchangeError {
  constructor(message = tr('ui.exchangeFail.029')) {
    super('exchange_offline', message)
    this.name = 'ExchangeOfflineError'
  }
}

export class ExchangeAuthError extends ExchangeError {
  constructor(message = tr('ui.exchangeFail.030')) {
    super('unauthorized', message)
    this.name = 'ExchangeAuthError'
  }
}

export interface TransportRequest {
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  body?: unknown
  signal?: AbortSignal
  anonymous?: boolean
}

export interface Transport {
  request<T>(req: TransportRequest): Promise<T>
  subscribe(path: string, onMessage: (payload: unknown) => void): Unsubscribe
  getCached?<T>(path: string, maxAgeMs: number): T | undefined
  clearMarketCache?(): void
}

export class NotConnectedTransport implements Transport {
  async request<T>(_req: TransportRequest): Promise<T> {
    throw new ExchangeOfflineError()
  }

  subscribe(_path: string, _onMessage: (payload: unknown) => void): Unsubscribe {
    throw new ExchangeOfflineError()
  }
}

import { Logger } from '@nestjs/common'

export interface PushMessage {
  /** The device's push token. */
  to: string
  title: string
  body: string
  /** Delivered to the app with the notification; says what to open when it is tapped. */
  data: Record<string, string>
}

export interface PushResult {
  /** Tokens the push service no longer knows: the app was removed or pushes were turned off. */
  unregistered: string[]
}

export interface PushSender {
  /** False when no push service is configured; notifications are then only listed in the apps. */
  readonly enabled: boolean
  send(messages: readonly PushMessage[]): Promise<PushResult>
}

export const PUSH_SENDER = Symbol('PushSender')

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'
/** The push service takes at most this many messages in one request. */
export const EXPO_PUSH_BATCH = 100
const SEND_TIMEOUT_MS = 15_000

interface ExpoTicket {
  status?: string
  details?: { error?: string }
}

export class PushSendError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PushSendError'
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>

/**
 * Sends through the Expo push service, which holds the Apple and Google credentials and talks to
 * APNs and FCM. A request that fails as a whole throws, so the message is retried; a ticket that
 * says the device is gone is reported so its token can be forgotten.
 */
export class ExpoPushSender implements PushSender {
  readonly enabled = true

  constructor(
    private readonly accessToken: string | undefined,
    private readonly fetcher: Fetch = fetch
  ) {}

  async send(messages: readonly PushMessage[]): Promise<PushResult> {
    const unregistered: string[] = []
    for (let start = 0; start < messages.length; start += EXPO_PUSH_BATCH) {
      const batch = messages.slice(start, start + EXPO_PUSH_BATCH)
      const tickets = await this.post(batch)
      tickets.forEach((ticket, index) => {
        const message = batch[index]
        if (message && ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          unregistered.push(message.to)
        }
      })
    }
    return { unregistered }
  }

  private async post(batch: readonly PushMessage[]): Promise<ExpoTicket[]> {
    let response: Pick<Response, 'ok' | 'status' | 'json'>
    try {
      response = await this.fetcher(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {})
        },
        body: JSON.stringify(batch.map(message => ({ ...message, sound: 'default' }))),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
      })
    } catch (error) {
      throw new PushSendError(`Push service unreachable: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new PushSendError(`Push service answered ${response.status}`)
    const body = (await response.json()) as { data?: unknown }
    return Array.isArray(body.data) ? (body.data as ExpoTicket[]) : []
  }
}

/** Used until a push service is configured: nothing leaves the server. */
export class NoPushSender implements PushSender {
  readonly enabled = false

  async send(): Promise<PushResult> {
    return { unregistered: [] }
  }
}

/**
 * PUSH_PROVIDER=expo turns pushes on; anything else leaves them off. EXPO_ACCESS_TOKEN is only
 * needed when the Expo project requires a token for sending.
 */
export function pushSenderFromEnvironment(env: Record<string, string | undefined>): PushSender {
  const provider = (env['PUSH_PROVIDER'] ?? '').trim().toLowerCase()
  if (provider === 'expo') return new ExpoPushSender(env['EXPO_ACCESS_TOKEN']?.trim() || undefined)
  if (provider && provider !== 'off') {
    new Logger('Push').warn(`PUSH_PROVIDER=${provider} is not supported; pushes stay off`)
  }
  return new NoPushSender()
}

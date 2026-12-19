import type { PushMessage } from './push-sender'

import { describe, expect, it, vi } from 'vitest'

import {
  EXPO_PUSH_BATCH,
  EXPO_PUSH_URL,
  ExpoPushSender,
  NoPushSender,
  pushSenderFromEnvironment,
  PushSendError
} from './push-sender'

const message = (index: number): PushMessage => ({
  to: `ExponentPushToken[${index}]`,
  title: 'Saved to Postfly',
  body: 'A long read',
  data: { jobId: 'job-1' }
})
const answer = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => ({ data }) })
type FetchFn = (url: string, init: RequestInit) => Promise<ReturnType<typeof answer>>

describe('ExpoPushSender @m1.4', () => {
  it('posts the messages as one JSON array and reports no dead tokens when every ticket is ok', async () => {
    const fetcher = vi.fn<FetchFn>(async () => answer([{ status: 'ok', id: 'ticket-1' }]))
    const result = await new ExpoPushSender(undefined, fetcher).send([message(1)])

    expect(result).toEqual({ unregistered: [] })
    const [url, init] = fetcher.mock.calls[0] ?? []
    expect(url).toBe(EXPO_PUSH_URL)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ accept: 'application/json', 'content-type': 'application/json' })
    expect(JSON.parse(String(init?.body))).toEqual([{ ...message(1), sound: 'default' }])
  })

  it('sends the access token when one is configured', async () => {
    const fetcher = vi.fn<FetchFn>(async () => answer([{ status: 'ok' }]))
    await new ExpoPushSender('expo-token', fetcher).send([message(1)])
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: 'Bearer expo-token' })
  })

  it('reports the tokens whose tickets say the device is gone, by position', async () => {
    const fetcher = vi.fn<FetchFn>(async () =>
      answer([
        { status: 'ok', id: 'ticket-1' },
        { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } }
      ])
    )
    const result = await new ExpoPushSender(undefined, fetcher).send([message(1), message(2), message(3)])
    expect(result).toEqual({ unregistered: ['ExponentPushToken[2]'] })
  })

  it('splits more messages than one request may carry', async () => {
    const fetcher = vi.fn<FetchFn>(async (_, init) =>
      answer((JSON.parse(String(init.body)) as unknown[]).map(() => ({ status: 'ok' })))
    )
    const messages = Array.from({ length: EXPO_PUSH_BATCH + 1 }, (_, index) => message(index))
    await new ExpoPushSender(undefined, fetcher).send(messages)
    expect(fetcher.mock.calls.map(call => (JSON.parse(String(call[1].body)) as unknown[]).length)).toEqual([
      EXPO_PUSH_BATCH,
      1
    ])
  })

  it('throws when the request fails as a whole, so the message is retried', async () => {
    const refused = vi.fn<FetchFn>(async () => answer(undefined, 503))
    await expect(new ExpoPushSender(undefined, refused).send([message(1)])).rejects.toBeInstanceOf(PushSendError)
    const unreachable = vi.fn<FetchFn>(async () => {
      throw new Error('socket hang up')
    })
    await expect(new ExpoPushSender(undefined, unreachable).send([message(1)])).rejects.toThrow('socket hang up')
  })

  it('sends nothing for an empty list', async () => {
    const fetcher = vi.fn<FetchFn>(async () => answer([]))
    await expect(new ExpoPushSender(undefined, fetcher).send([])).resolves.toEqual({ unregistered: [] })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('pushSenderFromEnvironment', () => {
  it('keeps pushes off unless PUSH_PROVIDER names the Expo push service', async () => {
    expect(pushSenderFromEnvironment({})).toBeInstanceOf(NoPushSender)
    expect(pushSenderFromEnvironment({ PUSH_PROVIDER: 'off' }).enabled).toBe(false)
    expect(pushSenderFromEnvironment({ PUSH_PROVIDER: 'apns' }).enabled).toBe(false)
    expect(pushSenderFromEnvironment({ PUSH_PROVIDER: ' Expo ' })).toBeInstanceOf(ExpoPushSender)
    await expect(new NoPushSender().send()).resolves.toEqual({ unregistered: [] })
  })
})

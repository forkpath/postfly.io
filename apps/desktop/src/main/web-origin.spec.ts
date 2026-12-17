import type { Session } from 'electron'

import { describe, expect, it } from 'vitest'

import { bridgedRequestHeaders, bridgedResponseHeaders, installWebOriginBridge } from './web-origin'

const APP = 'app://postfly'
const WEB = 'https://postfly.io'

describe('web origin bridge headers', () => {
  it('sends a request made by the interface as the web origin', () => {
    expect(bridgedRequestHeaders({ Origin: APP, 'Content-Type': 'image/png' }, APP, WEB)).toEqual({
      Origin: WEB,
      'Content-Type': 'image/png'
    })
  })

  it('leaves requests without the interface origin alone', () => {
    expect(bridgedRequestHeaders({ Accept: '*/*' }, APP, WEB)).toBeNull()
    expect(bridgedRequestHeaders({ origin: 'https://elsewhere.example' }, APP, WEB)).toBeNull()
  })

  it('lets the interface read a response only when storage allowed the web origin', () => {
    expect(bridgedResponseHeaders({ 'Access-Control-Allow-Origin': [WEB], ETag: ['"a"'] }, APP, WEB)).toEqual({
      'Access-Control-Allow-Origin': [APP],
      ETag: ['"a"']
    })
    const refused = { 'access-control-allow-origin': ['https://elsewhere.example'] }
    expect(bridgedResponseHeaders(refused, APP, WEB)).toBe(refused)
    const none = { etag: ['"a"'] }
    expect(bridgedResponseHeaders(none, APP, WEB)).toBe(none)
  })
})

describe('installWebOriginBridge', () => {
  type Listener = (details: never, callback: (response: unknown) => void) => void
  function setup() {
    const listeners: Record<string, Listener> = {}
    const register = (name: string) => (_filter: unknown, listener: Listener) => {
      listeners[name] = listener
    }
    const session = {
      webRequest: {
        onBeforeSendHeaders: register('send'),
        onHeadersReceived: register('received'),
        onCompleted: register('completed'),
        onErrorOccurred: register('failed')
      }
    } as unknown as Session
    installWebOriginBridge(session, APP, WEB)
    const call = (name: string, details: unknown) => {
      let result: unknown
      listeners[name]?.(details as never, response => {
        result = response
      })
      return result
    }
    return call
  }

  it('rewrites the response only for requests it rewrote, and forgets them when they end', () => {
    const call = setup()
    const allowed = { id: 1, responseHeaders: { 'Access-Control-Allow-Origin': [WEB] } }

    expect(call('received', allowed)).toEqual({})
    expect(call('send', { id: 1, requestHeaders: { Origin: APP } })).toEqual({ requestHeaders: { Origin: WEB } })
    expect(call('received', allowed)).toEqual({ responseHeaders: { 'Access-Control-Allow-Origin': [APP] } })
    call('completed', { id: 1 })
    expect(call('received', allowed)).toEqual({})

    expect(call('send', { id: 2, requestHeaders: { Origin: 'https://elsewhere.example' } })).toEqual({})
    expect(call('received', { ...allowed, id: 2 })).toEqual({})

    call('send', { id: 3, requestHeaders: { Origin: APP } })
    call('failed', { id: 3 })
    expect(call('received', { ...allowed, id: 3 })).toEqual({})
  })
})

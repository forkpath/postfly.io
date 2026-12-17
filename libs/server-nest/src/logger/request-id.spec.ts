import type { IncomingMessage, ServerResponse } from 'node:http'

import { assignRequestId, REQUEST_ID_HEADER, requestIdFrom } from './request-id'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('request id', () => {
  it('keeps a well-formed upstream id', () => {
    expect(requestIdFrom('6f1c2c0e-7a57-4d0b-9c58-2f4f2a0d9a11')).toBe('6f1c2c0e-7a57-4d0b-9c58-2f4f2a0d9a11')
    expect(requestIdFrom(['kong.req_0001', 'ignored'])).toBe('kong.req_0001')
  })

  it.each([undefined, '', 'short', 'has space in it', 'line\nbreak-injected', '-leading-dash', 'x'.repeat(129)])(
    'replaces %j with a generated id',
    header => {
      expect(requestIdFrom(header)).toMatch(UUID)
    }
  )

  it('echoes the id it assigned on the response', () => {
    const setHeader = vi.fn()
    const id = assignRequestId(
      { headers: { [REQUEST_ID_HEADER]: 'client-request-0001' } } as unknown as IncomingMessage,
      { setHeader } as unknown as ServerResponse
    )

    expect(id).toBe('client-request-0001')
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'client-request-0001')
  })
})

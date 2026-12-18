import { describe, expect, it } from 'vitest'

import { collabEndpointOf } from './collab-endpoint'

describe('@m1.2 desktop collab endpoint', () => {
  it('P-2.4 connects to the server the app talks to, over a secure socket when the server is secure', () => {
    expect(collabEndpointOf('https://postfly.io')).toBe('wss://postfly.io/collab')
    expect(collabEndpointOf('https://staging.example.com/api/v1')).toBe('wss://staging.example.com/collab')
  })

  it('P-2.4 uses a plain socket for the local test server', () => {
    expect(collabEndpointOf('http://127.0.0.1:44081')).toBe('ws://127.0.0.1:44081/collab')
  })
})

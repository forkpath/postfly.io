import { describe, expect, it } from 'vitest'

import { resolveApiEndpoint } from './api-endpoint'

describe('resolveApiEndpoint', () => {
  it('uses the address compiled into the app', () => {
    expect(resolveApiEndpoint('https://postfly.io', {})).toBe('https://postfly.io')
    expect(resolveApiEndpoint('https://postfly.io', { desktopTestApiEndpoint: '' })).toBe('https://postfly.io')
  })

  it('lets a test package point at a server on this machine', () => {
    expect(resolveApiEndpoint('https://postfly.io', { desktopTestApiEndpoint: 'http://127.0.0.1:4010' })).toBe(
      'http://127.0.0.1:4010'
    )
    expect(resolveApiEndpoint('https://postfly.io', { desktopTestApiEndpoint: 'http://localhost:4010/x' })).toBe(
      'http://localhost:4010'
    )
  })

  it('ignores an override that points anywhere else', () => {
    for (const desktopTestApiEndpoint of [
      'https://attacker.example',
      'http://attacker.example',
      'http://127.0.0.1.attacker.example',
      'https://127.0.0.1:4010',
      'not a url',
      42
    ])
      expect(resolveApiEndpoint('https://postfly.io', { desktopTestApiEndpoint })).toBe('https://postfly.io')
  })
})

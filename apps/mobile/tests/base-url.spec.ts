import { resolveBaseUrl } from '~/lib/api/base-url'

jest.mock('expo-constants', () => ({ expoConfig: {} }))

describe('resolveBaseUrl', () => {
  it('uses a remote address as configured in a development build', () => {
    expect(resolveBaseUrl('https://yambalucy.com', true, '192.168.1.20:8081')).toBe('https://yambalucy.com')
  })

  it('points localhost at the computer that runs Metro in a development build', () => {
    expect(resolveBaseUrl('http://localhost:8000', true, '192.168.1.20:8081')).toBe('http://192.168.1.20:8000')
    expect(resolveBaseUrl('http://127.0.0.1:9000/', true, '192.168.1.20:8081')).toBe('http://192.168.1.20:9000')
  })

  it('keeps localhost when Metro reports no host', () => {
    expect(resolveBaseUrl('http://localhost:8000', true, undefined)).toBe('http://localhost:8000')
  })

  it('never rewrites the address in a release build', () => {
    expect(resolveBaseUrl('http://localhost:8000', false, '192.168.1.20:8081')).toBe('http://localhost:8000')
    expect(resolveBaseUrl('https://postfly.io/api/v1', false, undefined)).toBe('https://postfly.io')
  })
})

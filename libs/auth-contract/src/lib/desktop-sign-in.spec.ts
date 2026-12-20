import { describe, expect, it } from 'vitest'

import { SocialProvider } from '@libs/common'

import {
  desktopCallbackUrl,
  desktopSignInPath,
  parseDesktopCallbackUrl,
  parseDesktopSignInRequest
} from './desktop-sign-in'

describe('desktop sign-in through the browser', () => {
  const state = 'S'.repeat(43)
  const codeChallenge = 'c-_'.repeat(14) + 'c'

  it('carries the attempt to the web page and reads it back', () => {
    const path = desktopSignInPath({ state, codeChallenge, provider: SocialProvider.GITHUB })
    expect(path.startsWith('/auth/desktop?')).toBe(true)
    const search = Object.fromEntries(new URLSearchParams(path.split('?')[1]))
    expect(parseDesktopSignInRequest(search)).toEqual({ state, codeChallenge, provider: 'github' })
    expect(parseDesktopSignInRequest({ state, code_challenge: codeChallenge })).toEqual({ state, codeChallenge })
  })

  it('drops an unknown provider and refuses malformed values', () => {
    expect(parseDesktopSignInRequest({ state, code_challenge: codeChallenge, provider: 'apple' })).toEqual({
      state,
      codeChallenge
    })
    expect(parseDesktopSignInRequest({ state: 'short', code_challenge: codeChallenge })).toBeNull()
    expect(parseDesktopSignInRequest({ state, code_challenge: `${codeChallenge}"<` })).toBeNull()
    expect(parseDesktopSignInRequest({ state })).toBeNull()
    expect(parseDesktopSignInRequest({ state: [state], code_challenge: codeChallenge })).toBeNull()
  })

  it('hands the code back in a link only the desktop app opens', () => {
    const code = 'a1B2'.repeat(8)
    const link = desktopCallbackUrl(code, state)
    expect(link.startsWith('postfly://auth/callback#token=')).toBe(true)
    expect(link).not.toContain(code)
    expect(parseDesktopCallbackUrl(link)).toEqual({ code, state })
    expect(parseDesktopCallbackUrl(link.replace('callback#', 'callback/#'))).toEqual({ code, state })
  })

  it('ignores links that are not a sign-in callback', () => {
    const link = desktopCallbackUrl('a1B2'.repeat(8), state)
    expect(parseDesktopCallbackUrl(link.replace('postfly://', 'https://'))).toBeNull()
    expect(parseDesktopCallbackUrl(link.replace('auth/callback', 'auth/other'))).toBeNull()
    expect(parseDesktopCallbackUrl('postfly://auth/callback')).toBeNull()
    expect(parseDesktopCallbackUrl('postfly://auth/callback#token=not-json')).toBeNull()
    expect(parseDesktopCallbackUrl(desktopCallbackUrl('has space', state))).toBeNull()
    expect(parseDesktopCallbackUrl(desktopCallbackUrl('a1B2'.repeat(8), 'short'))).toBeNull()
    expect(parseDesktopCallbackUrl('postfly://expo-sharing')).toBeNull()
  })
})

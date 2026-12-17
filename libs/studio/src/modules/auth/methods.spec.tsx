import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { JoinPage } from './join'
import { LoginFlow } from './login'
import { ALL_SIGN_IN_METHODS, IN_WINDOW_SIGN_IN_METHODS } from './methods'
import { RegisterPage } from './register'

// 这里只验证「提供哪些登录入口」；每个入口自己的表单各有用例，用占位元素代替。
vi.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('./form/social-providers', () => ({
  SocialProviders: ({ providers }: { providers: string[] }) => <div data-testid="social">{providers.join(',')}</div>
}))
vi.mock('./form/login/passkey', () => ({ PasskeyLogin: () => <div data-testid="passkey" /> }))
vi.mock('./form/login/form', () => ({
  LoginForm: ({ options }: { options: string[] }) => <div data-testid="login-form">{options.join(',')}</div>,
  LoginCta: () => null
}))
vi.mock('./form/register-form', () => ({
  RegisterForm: () => <div data-testid="register-form" />,
  RegisterCta: () => null
}))
vi.mock('./form/anonymous', () => ({ AnonymousLogin: () => <div data-testid="anonymous" /> }))
vi.mock('./form/two-factor', () => ({ TwoFactorForm: {}, TwoFactorCta: {} }))
vi.mock('./layout/divider', () => ({ AuthDivider: () => <hr data-testid="divider" /> }))
vi.mock('./layout/header', () => ({ AuthHeader: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('./layout/invitation-disclaimer', () => ({ InvitationDisclaimer: () => null }))

afterEach(cleanup)

describe('sign-in methods on the login page', () => {
  it('offers every method by default, as on the web', () => {
    render(<LoginFlow />)

    expect(screen.getByTestId('social').textContent).toBe('google,github')
    expect(screen.getByTestId('passkey')).toBeTruthy()
    expect(screen.getByTestId('divider')).toBeTruthy()
    expect(screen.getByTestId('login-form').textContent).toBe('password,magicLink')
    expect(screen.getByTestId('anonymous')).toBeTruthy()
  })

  it('offers only what can finish inside the window when the app cannot leave it', () => {
    render(<LoginFlow methods={IN_WINDOW_SIGN_IN_METHODS} />)

    expect(screen.queryByTestId('social')).toBeNull()
    expect(screen.queryByTestId('passkey')).toBeNull()
    // Nothing above the form, so nothing to divide.
    expect(screen.queryByTestId('divider')).toBeNull()
    expect(screen.getByTestId('login-form').textContent).toBe('password')
    expect(screen.getByTestId('anonymous')).toBeTruthy()
  })

  it('treats each method on its own', () => {
    render(<LoginFlow methods={{ social: false, passkey: true, magicLink: false }} />)

    expect(screen.queryByTestId('social')).toBeNull()
    expect(screen.getByTestId('passkey')).toBeTruthy()
    expect(screen.getByTestId('divider')).toBeTruthy()
    expect(screen.getByTestId('login-form').textContent).toBe('password')
  })
})

describe.each([
  ['register', RegisterPage],
  ['join', JoinPage]
] as const)('sign-in methods on the %s page', (_name, Page) => {
  it('offers Google and GitHub by default', () => {
    render(<Page methods={ALL_SIGN_IN_METHODS} />)

    expect(screen.getByTestId('social').textContent).toBe('google,github')
    expect(screen.getByTestId('divider')).toBeTruthy()
    expect(screen.getByTestId('register-form')).toBeTruthy()
  })

  it('leaves them out, with the divider, when the app cannot leave its window', () => {
    render(<Page methods={IN_WINDOW_SIGN_IN_METHODS} />)

    expect(screen.queryByTestId('social')).toBeNull()
    expect(screen.queryByTestId('divider')).toBeNull()
    expect(screen.getByTestId('register-form')).toBeTruthy()
    expect(screen.getByTestId('anonymous')).toBeTruthy()
  })
})

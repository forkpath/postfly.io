import type { LoginOption } from './form/login/constants'
import type { SignInMethods } from './methods'

import { memo, useState } from 'react'

import { AuthProvider, SecondFactor, SocialProvider } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'

import { AnonymousLogin } from './form/anonymous'
import { LOGIN_OPTIONS } from './form/login/constants'
import { LoginForm } from './form/login/form'
import { PasskeyLogin } from './form/login/passkey'
import { RegisterCta } from './form/register-form'
import { SocialProviders } from './form/social-providers'
import { TwoFactorCta, TwoFactorForm } from './form/two-factor'
import { AuthDivider } from './layout/divider'
import { AuthHeader } from './layout/header'
import { InvitationDisclaimer } from './layout/invitation-disclaimer'
import { ALL_SIGN_IN_METHODS } from './methods'

const LoginStep = {
  FORM: 'form',
  TWO_FACTOR: 'twoFactor'
} as const

type LoginStepValue = (typeof LoginStep)[keyof typeof LoginStep]

interface LoginFlowProps {
  readonly redirectTo?: string
  readonly invitationId?: string
  readonly email?: string
  /** 这个端能提供的登录方式；不传时是全部（Web）。 */
  readonly methods?: SignInMethods
}

export const LoginFlow = ({ redirectTo, invitationId, email, methods }: LoginFlowProps) => {
  const [step, setStep] = useState<LoginStepValue>(LoginStep.FORM)

  switch (step) {
    case LoginStep.FORM:
      return (
        <Login
          redirectTo={redirectTo}
          invitationId={invitationId}
          email={email}
          methods={methods}
          onTwoFactorRedirect={() => setStep(LoginStep.TWO_FACTOR)}
        />
      )
    case LoginStep.TWO_FACTOR:
      return <TwoFactor redirectTo={redirectTo} />
  }
}

interface LoginProps extends LoginFlowProps {
  readonly onTwoFactorRedirect?: () => void
}

const Login = memo<LoginProps>(
  ({ redirectTo, invitationId, email, methods = ALL_SIGN_IN_METHODS, onTwoFactorRedirect }) => {
    const { t } = useTranslation('auth')

    const oAuthProviders = methods.social ? [SocialProvider.GOOGLE, SocialProvider.GITHUB] : []
    const options = [AuthProvider.PASSWORD, ...(methods.magicLink ? [AuthProvider.MAGIC_LINK] : [])].filter(opt =>
      LOGIN_OPTIONS.includes(opt as LoginOption)
    ) as LoginOption[]
    const hasQuickSignIn = oAuthProviders.length > 0 || methods.passkey

    return (
      <>
        <AuthHeader title={t('login.header.title')} description={t('login.header.description')} />

        {invitationId && <InvitationDisclaimer />}

        {hasQuickSignIn && (
          <div className="flex flex-col gap-2">
            {oAuthProviders.length > 0 && (
              <SocialProviders providers={oAuthProviders} redirectTo={redirectTo} browser={methods.browser} />
            )}
            {methods.passkey && <PasskeyLogin redirectTo={redirectTo} />}
          </div>
        )}

        {hasQuickSignIn && options.length > 0 && <AuthDivider />}

        <div className="flex flex-col gap-2">
          <LoginForm
            options={options}
            redirectTo={redirectTo}
            email={email}
            onTwoFactorRedirect={onTwoFactorRedirect}
          />

          <AnonymousLogin />
        </div>

        <RegisterCta />
      </>
    )
  }
)

Login.displayName = 'Login'

const TwoFactor = memo<LoginFlowProps>(({ redirectTo }) => {
  const [factor, setFactor] = useState<SecondFactor>(SecondFactor.TOTP)
  const { t } = useTranslation('auth')

  const Form = TwoFactorForm[factor]
  const Cta = factor === SecondFactor.TOTP ? TwoFactorCta[SecondFactor.BACKUP_CODE] : TwoFactorCta[SecondFactor.TOTP]

  return (
    <>
      <AuthHeader
        title={t(`login.twoFactor.${factor}.header.title`)}
        description={t(`login.twoFactor.${factor}.header.description`)}
      />

      <Form redirectTo={redirectTo} />
      <Cta onFactorChange={setFactor} />
    </>
  )
})

TwoFactor.displayName = 'TwoFactor'

import type { SignInMethods } from './methods'

import { SocialProvider } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'

import { AnonymousLogin } from './form/anonymous'
import { LoginCta } from './form/login/form'
import { RegisterForm } from './form/register-form'
import { SocialProviders } from './form/social-providers'
import { AuthDivider } from './layout/divider'
import { AuthHeader } from './layout/header'
import { InvitationDisclaimer } from './layout/invitation-disclaimer'
import { ALL_SIGN_IN_METHODS } from './methods'

interface RegisterPageProps {
  readonly redirectTo?: string
  readonly invitationId?: string
  readonly email?: string
  /** 这个端能提供的登录方式；不传时是全部（Web）。 */
  readonly methods?: SignInMethods
}

export const RegisterPage = ({ redirectTo, invitationId, email, methods = ALL_SIGN_IN_METHODS }: RegisterPageProps) => {
  const { t } = useTranslation('auth')

  const oAuthProviders = methods.social ? [SocialProvider.GOOGLE, SocialProvider.GITHUB] : []

  return (
    <>
      <AuthHeader title={t('register.header.title')} description={t('register.header.description')} />
      {invitationId && <InvitationDisclaimer />}
      {oAuthProviders.length > 0 && (
        <>
          <SocialProviders providers={oAuthProviders} redirectTo={redirectTo} browser={methods.browser} />
          <AuthDivider />
        </>
      )}
      <div className="flex flex-col gap-2">
        <RegisterForm redirectTo={redirectTo} email={email} />
        <AnonymousLogin />
      </div>
      <LoginCta />
    </>
  )
}

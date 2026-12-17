import type { AuthConfig } from '@libs/auth-contract'

import { authConfigSchema, SocialProvider } from '@libs/auth-contract'

import { mobileEnv } from '~/lib/env'

const oAuthProviders: SocialProvider[] = [SocialProvider.GOOGLE, SocialProvider.GITHUB]

export const authConfig = authConfigSchema.parse({
  providers: {
    password: mobileEnv.auth.password,
    magicLink: mobileEnv.auth.magicLink,
    emailOtp: mobileEnv.auth.emailOtp,
    anonymous: mobileEnv.auth.anonymous,
    oAuth: oAuthProviders
  }
}) satisfies AuthConfig

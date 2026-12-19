import { createClient } from '@libs/api-client'
import { sessionCookieAuth } from '@libs/auth-client-native'
import { Platform } from '@libs/common'

import { authClient } from '~/lib/auth'

import { getApiBaseUrl } from './base-url'

export { getApiBaseUrl, getBaseUrl } from './base-url'

export const api = createClient({
  runtime: Platform.MOBILE,
  baseURL: getApiBaseUrl(),
  withCredentials: false,
  headers: {
    'x-client-platform': Platform.MOBILE
  },
  auth: sessionCookieAuth(() => authClient.getCookie())
})

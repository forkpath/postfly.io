import type { SignInDeps } from '~/lib/auth/device-sign-in'

import { browser } from 'wxt/browser'

import { logger } from '@libs/common'

import { appConfig } from '~/config/app'
import { cancelSignIn, finishSignIn, startSignIn } from '~/lib/auth/device-sign-in'
import { signInStore } from '~/lib/auth/token'
import { Message, onMessage } from '~/lib/messaging'

const deps: SignInDeps = {
  fetch: (input, init) => fetch(input, init),
  apiBaseUrl: appConfig.apiBaseUrl,
  webUrl: appConfig.url,
  store: signInStore,
  now: () => Date.now(),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms))
}

let polling: Promise<void> | null = null

/**
 * Polls for the pending sign-in, once at a time. The popup closes as soon as the approval tab
 * opens, so the waiting happens here; the state lives in storage, and this is called again when
 * the worker starts and when the popup opens, in case the browser stopped the worker meanwhile.
 */
function resumeSignIn(): void {
  polling ??= finishSignIn(deps)
    .catch(error => logger.error('Extension sign-in failed:', error))
    .finally(() => {
      polling = null
    })
}

/**
 * Leads the person to sign in without the popup, for a capture made while signed out. A sign-in
 * that is already waiting keeps its code, so the popup and the approval page stay in step; its
 * page is opened again in case the person closed it.
 */
export async function beginSignIn(): Promise<void> {
  const waiting = await signInStore.getPending()
  const pending = waiting && waiting.expiresAt > Date.now() ? waiting : await startSignIn(deps)
  await browser.tabs.create({ url: pending.approvalUrl })
  resumeSignIn()
}

// Registered when this module loads, like the other message handlers: WXT reads the background
// entry at install time without any configuration, and it leaves side-effect imports out then.
onMessage(Message.SIGN_IN_START, async () => {
  const pending = await startSignIn(deps)
  await browser.tabs.create({ url: pending.approvalUrl })
  resumeSignIn()
})
onMessage(Message.SIGN_IN_RESUME, () => resumeSignIn())
onMessage(Message.SIGN_IN_CANCEL, () => cancelSignIn(signInStore))
resumeSignIn()

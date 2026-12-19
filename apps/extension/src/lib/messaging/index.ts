import { defineExtensionMessaging } from '@webext-core/messaging'

export const Message = {
  HELLO: 'hello',
  /** Start signing in: get a code and open the web approval page. */
  SIGN_IN_START: 'signIn.start',
  /** Keep a pending sign-in moving, for example after the background worker was restarted. */
  SIGN_IN_RESUME: 'signIn.resume',
  /** Give up a pending sign-in. */
  SIGN_IN_CANCEL: 'signIn.cancel',
  /** "Save" was chosen on the banner of a video page; sent by the page the banner is on. */
  VIDEO_SAVE: 'video.save'
} as const

export type Message = (typeof Message)[keyof typeof Message]

interface Messages {
  [Message.HELLO]: (filename: string) => string
  [Message.SIGN_IN_START]: () => void
  [Message.SIGN_IN_RESUME]: () => void
  [Message.SIGN_IN_CANCEL]: () => void
  [Message.VIDEO_SAVE]: () => void
}

export const { onMessage, sendMessage } = defineExtensionMessaging<Messages>()

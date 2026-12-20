import type { BrowserSignInAPI } from '~/shared/browser-sign-in'
import type { UpdateAPI } from '~/shared/updates'

export interface ElectronWindowAPI {
  updates: UpdateAPI
  /** Google / GitHub sign-in, finished in the system browser (see main/browser-sign-in.ts). */
  browserSignIn: BrowserSignInAPI
  minimize: () => void
  maximize: () => void
  unmaximize: () => void
  close: () => void
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  /** Where realtime document editing connects, for example wss://postfly.io/collab. */
  collabEndpoint: () => Promise<string>
  platform: NodeJS.Platform
}

declare global {
  interface Window {
    electronAPI: ElectronWindowAPI
  }
}

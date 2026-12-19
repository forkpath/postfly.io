import { pathsConfig } from '~/config/paths'

/** The host of the address expo-sharing opens the app with when something is shared to it. */
const SHARE_HOST = 'expo-sharing'

/**
 * Where to go for an address the system opened the app with: the share page when it announces a
 * share from another app, null for every other address (which keeps its own route).
 */
export function sharePath(path: string): string | null {
  try {
    return new URL(path).hostname === SHARE_HOST ? pathsConfig.dashboard.user.share : null
  } catch {
    // A bare path such as `/auth/login` is not a share.
    return null
  }
}

import { sharePath } from '~/modules/product/share-path'

/**
 * Every address the system opens the app with passes through here before routing. A share from
 * another app arrives as `<scheme>://expo-sharing`; it is sent to the page that saves what was shared.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return sharePath(path) ?? path
}

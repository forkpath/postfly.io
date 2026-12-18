import { config, isLocaleSupported, loadTranslation } from '@libs/i18n'

import { appConfig } from '~/config/app'
import { getLocale } from '~/lib/i18n'

type Locale = (typeof config.locales)[number]

/** The language the extension speaks: the web app's choice, then the browser's, then the default. */
async function locale(): Promise<Locale> {
  const preferred = await getLocale().catch(() => appConfig.locale)
  for (const candidate of [preferred, preferred.split('-')[0] ?? '', appConfig.locale]) {
    if (isLocaleSupported(candidate)) return candidate
  }
  return 'en'
}

function lookup(tree: unknown, path: string): string | null {
  let node = tree
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null || !(part in node)) return null
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : null
}

/**
 * A product string for places without React: the context menu, page notices, the workspace name.
 * `path` is a key of the `product` namespace, such as `extension.capture.saved`.
 */
export async function productText(path: string, values: Readonly<Record<string, string>> = {}): Promise<string> {
  const text = lookup(await loadTranslation(await locale(), 'product'), path) ?? path
  return text.replace(/\{\{(\w+)\}\}/g, (match, name: string) => values[name] ?? match)
}

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ReactNode } from 'react'

/* 单测共用：直接读取真实的翻译文件，让断言落在访客实际看到的文案上。 */
type Copy = { [key: string]: string | Copy }

export function loadSiteCopy(locale: 'en' | 'zh'): Copy {
  const file = path.resolve(import.meta.dirname, `../../../../../libs/i18n/src/translations/${locale}/marketing.json`)
  return (JSON.parse(readFileSync(file, 'utf8')) as { site: Copy }).site
}

export function lookup(copy: Copy, key: string): string | undefined {
  let node: string | Copy | undefined = copy
  for (const part of key.split('.')) {
    if (typeof node !== 'object') return undefined
    node = node[part]
  }
  return typeof node === 'string' ? node : undefined
}

const english = loadSiteCopy('en')

/* 与 i18next 一致：找不到键时返回键本身，并替换 {{占位符}}。 */
export function translate(key: string, options?: Record<string, unknown>): string {
  const value = lookup(english, key) ?? key
  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}

export const i18nextMock = {
  useTranslation: () => ({ t: translate, i18n: { language: 'en', changeLanguage: async () => undefined } })
}

/* 路由 Link 的替身：渲染成普通链接，测试只关心去向。 */
export const routerMock = {
  Link: ({
    to,
    hash,
    children,
    ...props
  }: { to: string; hash?: string; children?: ReactNode } & Record<string, unknown>) => {
    const { search: _search, activeOptions: _activeOptions, ...rest } = props
    return (
      <a href={hash ? `${to}#${hash}` : to} {...rest}>
        {children}
      </a>
    )
  }
}

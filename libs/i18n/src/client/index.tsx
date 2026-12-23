import type { FlatNamespace, i18n, InitOptions, Namespace, TFunction, TOptions } from 'i18next'
import type { UseTranslationOptions } from 'react-i18next'

import { startTransition, useEffect, useState } from 'react'

import dayjs from 'dayjs'
import i18next from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import resourcesToBackend from 'i18next-resources-to-backend'
import { I18nextProvider, initReactI18next, useTranslation as useTranslationBase } from 'react-i18next'
import * as z from 'zod'

import { config, getInitOptions } from '../config'
import { loadTranslation, makeZodI18nMap } from '../utils'

// 简化的翻译函数类型，允许字符串键
type TranslateFunction<Ns extends FlatNamespace | FlatNamespace[] | undefined = undefined> = {
  (key: string, options?: TOptions): string
  <K extends string>(key: K, options?: TOptions): string
} & TFunction<Ns extends undefined ? 'common' : Ns>

let client: i18n | null = null

let iteration = 0
const MAX_ITERATIONS = 20

// 初始化 i18n（动态加载语言包），用于浏览器端渲染
const initializeI18nClient = async ({
  locale,
  defaultLocale,
  ns
}: {
  locale?: string
  defaultLocale?: string
  ns?: Namespace
} = {}) => {
  if (client) {
    return client
  }

  const loadedLanguages = new Set<string>()
  const loadedNamespaces = new Set<string>()
  const i18n = i18next.createInstance()

  await i18n
    .use(initReactI18next)
    .use(initReactI18next)
    .use(
      resourcesToBackend(
        async (language: (typeof config.locales)[number], namespace: (typeof config.namespaces)[number], callback) => {
          // 客户端按需加载语言包，减少首屏体积
          const data = await loadTranslation(language, namespace)

          if (!loadedLanguages.has(language)) {
            loadedLanguages.add(language)
          }

          if (!loadedNamespaces.has(namespace)) {
            loadedNamespaces.add(namespace)
          }

          return callback(null, data)
        }
      )
    )
    .use(LanguageDetector)
    .init(
      {
        ...getInitOptions({
          locale,
          defaultLocale,
          ns
        }),
        detection: {
          order: ['htmlTag', 'cookie', 'navigator'],
          caches: ['cookie'],
          lookupCookie: config.cookie
        }
      },
      err => {
        if (err) {
          console.error('Error initializing i18n client', err)
        }
      }
    )

  if (iteration >= MAX_ITERATIONS) {
    console.debug(`Max iterations reached: ${MAX_ITERATIONS}`)

    client = i18n
    return client
  }

  if (loadedLanguages.size === 0 || loadedNamespaces.size === 0) {
    iteration++

    console.debug(
      `Keeping component from rendering if no languages or namespaces are loaded. Iteration: ${iteration}. Will stop after ${MAX_ITERATIONS} iterations.`
    )

    // 通过抛错阻止渲染，等待异步资源加载
    throw new Error('No languages or namespaces loaded')
  }

  client = i18n
  return client
}

// 客户端：React Hook，用于组件内获取 t 函数
export const useTranslation = <Ns extends FlatNamespace | FlatNamespace[] | undefined = undefined>(
  ns?: Ns,
  options?: UseTranslationOptions<undefined>
) => {
  const result = useTranslationBase(ns, options)
  return {
    ...result,
    t: result.t as unknown as TranslateFunction<Ns>
  }
}

// 客户端：获取或初始化 i18n 实例，适用于非组件场景
export const getI18n = async ({
  locale,
  defaultLocale,
  ns
}: {
  locale?: string
  defaultLocale?: string
  ns?: Namespace
}) => {
  if (!client) {
    return initializeI18nClient({ locale, defaultLocale, ns })
  }

  const t = client.getFixedT<Namespace>(client.language, ns)

  await client.changeLanguage(locale)
  dayjs.locale(locale)
  z.config({
    localeError: makeZodI18nMap({ t: t as TFunction })
  })

  if (ns) {
    await client.loadNamespaces(ns)
  }
  return client
}

/** 语言 -> 命名空间 -> 文案，随代码打包、可同步使用的语言包 */
export type BundledResources = Readonly<Record<string, Readonly<Record<string, object>>>>

// 读取访客上次选择的语言（cookie），没有或不支持时返回 undefined
const readStoredLocale = () => {
  if (typeof document === 'undefined') return undefined
  const match = new RegExp(`(?:^|;\\s*)${config.cookie}=([^;]+)`).exec(document.cookie)
  const stored = match?.[1] ? decodeURIComponent(match[1]) : undefined
  return stored && (config.locales as readonly string[]).includes(stored) ? stored : undefined
}

// 用打包好的语言包同步建立实例：服务端渲染与浏览器首帧都能立刻输出正文，其余语言按需加载。
// ready 在所选语言的语言包可用后完成（默认语言随代码打包，立即可用）。
const createBundledClient = ({
  resources,
  locale,
  defaultLocale,
  ns
}: {
  resources: BundledResources
  locale?: string
  defaultLocale?: string
  ns?: Namespace
}) => {
  const lng = locale ?? defaultLocale ?? config.defaultLocale
  const i18n = i18next.createInstance()

  const ready = i18n
    .use(initReactI18next)
    .use(
      resourcesToBackend((language: (typeof config.locales)[number], namespace: (typeof config.namespaces)[number]) =>
        loadTranslation(language, namespace)
      )
    )
    .init({
      ...getInitOptions({ locale: lng, defaultLocale, ns }),
      resources: resources as InitOptions['resources'],
      partialBundledLanguages: true,
      initAsync: false,
      react: { useSuspense: false }
    })

  if (typeof document !== 'undefined') {
    // 记住访客选择的语言，并同步到 <html lang>
    i18n.on('languageChanged', language => {
      document.cookie = `${config.cookie}=${encodeURIComponent(language)}; path=/; max-age=31536000; samesite=lax`
      document.documentElement.lang = language
    })
  }

  return { i18n, ready }
}

// 客户端：Provider 包装组件树，支持语言切换与资源加载
export const I18nProvider = ({
  children,
  locale,
  defaultLocale,
  ns,
  resources
}: {
  children: React.ReactNode
  locale?: string
  defaultLocale?: string
  ns?: Namespace
  /** 打包好的默认语言包。提供后首帧同步渲染（可服务端渲染），之后再切到访客上次选择的语言 */
  resources?: BundledResources
}) => {
  const [i18nClient, setI18nClient] = useState<i18n | null>(() => {
    if (!client && resources) {
      client = createBundledClient({ resources, defaultLocale, ns }).i18n
    }
    return client
  })

  useEffect(() => {
    void (async () => {
      if (!client) {
        setI18nClient(await getI18n({ locale, defaultLocale, ns }))
      }
    })()
  }, [client])

  useEffect(() => {
    if (!i18nClient) return
    const stored = resources ? readStoredLocale() : undefined
    if (!stored || stored === i18nClient.language) {
      void i18nClient.changeLanguage(stored ?? locale)
      return
    }
    // 打包语言包的模式下，服务端输出与浏览器首帧固定用默认语言，之后再恢复访客上次选择的语言。
    // 页面的各个区块是分批接管的，不能直接对当前实例 changeLanguage：实例是 React 之外的可变状态，
    // 尚未接管的区块稍后会读到新语言，与服务端输出的文案不一致（React #418）。浏览器空闲的时机也不可靠，
    // Safari 没有 requestIdleCallback，路由代码又是按需加载的。
    // 因此另建一个该语言的实例，语言包就绪后在 transition 里替换 Provider 的值：
    // 这是一次 context 更新，React 会先用旧实例（默认语言）接管完剩余区块，再统一切换。
    let cancelled = false
    const cancel = () => {
      cancelled = true
    }
    // 恢复之前访客已经手动切换语言：以访客的操作为准
    i18nClient.on('languageChanged', cancel)
    const restored = createBundledClient({
      resources: resources as BundledResources,
      locale: stored,
      defaultLocale,
      ns
    })
    void restored.ready.then(() => {
      if (cancelled) return
      client = restored.i18n
      startTransition(() => setI18nClient(restored.i18n))
    })
    return () => {
      cancel()
      i18nClient.off('languageChanged', cancel)
    }
  }, [locale])

  if (!i18nClient) {
    return null
  }

  const t = i18nClient.getFixedT<Namespace>(i18nClient.language, ns)

  z.config({
    localeError: makeZodI18nMap({ t: t as TFunction })
  })

  dayjs.locale(locale)

  return <I18nextProvider i18n={i18nClient}>{children}</I18nextProvider>
}

export type { ParseKeys as TranslationKey } from 'i18next'

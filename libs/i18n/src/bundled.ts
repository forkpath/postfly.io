import admin from './translations/en/admin.json'
import auth from './translations/en/auth.json'
import billing from './translations/en/billing.json'
import common from './translations/en/common.json'
import dashboard from './translations/en/dashboard.json'
import marketing from './translations/en/marketing.json'
import organization from './translations/en/organization.json'
import product from './translations/en/product.json'
import validation from './translations/en/validation.json'

/*
 * 随代码一起打包的英文语言包。
 * 交给 I18nProvider 的 resources 后，服务端渲染和浏览器首帧都能直接输出英文正文，
 * 不必等语言包异步加载；其他语言仍按需加载。
 * 单独一个入口（@libs/i18n/bundled），只有需要服务端渲染的应用才引入，避免增大其他端的包体积。
 */
export const bundledLocale = 'en'

export const bundledResources = {
  en: { common, admin, organization, dashboard, auth, billing, marketing, validation, product }
} as const

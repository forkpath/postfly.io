/* 营销站的路径、外链与联系方式。下载地址在各端正式发布前为 null，页面显示「即将上线」。 */
export const marketingPaths = {
  home: '/',
  pricing: '/pricing',
  download: '/download',
  faq: '/support/faq',
  contact: '/support/contact',
  signIn: '/auth/login',
  register: '/auth/register'
} as const

export const CONTACT_EMAIL = 'contact@misfog.com'

export const LOCALES = [
  { value: 'en', label: 'English', short: 'EN' },
  { value: 'zh', label: '中文', short: '中' }
] as const

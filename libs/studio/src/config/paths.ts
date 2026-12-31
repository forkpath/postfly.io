const ADMIN_PREFIX = '/admin'
const AI_PREFIX = '/ai'
const AUTH_PREFIX = '/auth'
const BLOG_PREFIX = '/blog'
const WORKSPACE_PREFIX = '/workspace'
const LEGAL_PREFIX = '/legal'

const API_PREFIX = '/api/v1'

const pathsConfig = {
  index: '/',
  // 产品主导航（Web / Desktop 共用）。营销首页占用 `/`，产品首页是 `/home`。
  app: {
    home: '/home',
    library: '/library',
    studio: '/studio',
    radar: '/radar',
    publish: '/publish'
  },
  /** One document open in the Studio editor. */
  doc: (id: string) => `/studio/${id}`,
  ai: {
    index: AI_PREFIX,
    chat: (id: string) => `${AI_PREFIX}/chat/${id}`
  },
  admin: {
    index: ADMIN_PREFIX,
    users: {
      index: `${ADMIN_PREFIX}/users`,
      user: (id: string) => `${ADMIN_PREFIX}/users/${id}`
    },
    organizations: {
      index: `${ADMIN_PREFIX}/organizations`,
      organization: (id: string) => `${ADMIN_PREFIX}/organizations/${id}`
    },
    customers: {
      index: `${ADMIN_PREFIX}/customers`,
      customer: (id: string) => `${ADMIN_PREFIX}/customers/${id}`
    }
  },
  auth: {
    login: `${AUTH_PREFIX}/login`,
    register: `${AUTH_PREFIX}/register`,
    join: `${AUTH_PREFIX}/join`,
    forgotPassword: `${AUTH_PREFIX}/password/forgot`,
    updatePassword: `${AUTH_PREFIX}/password/update`,
    error: `${AUTH_PREFIX}/error`
  },
  marketing: {
    pricing: '/pricing',
    contact: '/contact',
    blog: {
      index: BLOG_PREFIX,
      post: (slug: string) => `${BLOG_PREFIX}/${slug}`
    },
    legal: (slug: string) => `${LEGAL_PREFIX}/${slug}`
  },
  /**
   * Pages of the Settings dialog, as addresses: the app's home with the dialog open on that page
   * (D-069). Emails, sign-in providers and the payment provider send people back to these.
   */
  settings: {
    profile: '/home?settings=profile',
    security: '/home?settings=security',
    billing: '/home?settings=billing'
  },
  workspace: {
    index: WORKSPACE_PREFIX,
    select: `${WORKSPACE_PREFIX}/select`
  }
} as const

export { pathsConfig, ADMIN_PREFIX, WORKSPACE_PREFIX, BLOG_PREFIX, AUTH_PREFIX, API_PREFIX, LEGAL_PREFIX }

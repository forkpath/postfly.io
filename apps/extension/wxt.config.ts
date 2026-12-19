import { fileURLToPath } from 'url'
import type { UserConfig } from 'wxt'

import tailwindcss from '@tailwindcss/vite'
import { loadEnv } from 'vite'
import svgr from 'vite-plugin-svgr'
import { defineConfig } from 'wxt'

// config 文件在构建前由 WXT 加载器执行，不解析 tsconfig 的 @libs/* 别名。
// brand.ts 是零依赖叶子模块，用相对路径直引最安全，不会牵连 barrel 的传递依赖。
// eslint-disable-next-line @nx/enforce-module-boundaries
import { APP_NAME } from '../../libs/common/src/constants/brand'

/**
 * 视频转储可申请的站点范围。识别规则由服务端下发、可随时修改，但能申请的域名范围写在清单里，
 * 新增域名需要发版；这里按站点的主域名放宽到子域名，规则在主域名内换子域名不用发版。
 */
const VIDEO_SITE_ORIGINS = [
  '*://*.youtube.com/*',
  '*://*.bilibili.com/*',
  '*://*.xiaohongshu.com/*',
  '*://x.com/*',
  '*://*.x.com/*',
  '*://twitter.com/*',
  '*://*.twitter.com/*'
]

/** Firefox 商店里的插件 id。发布后不能改：改了就是另一个插件，用户的登录和待发送内容都会丢。 */
const FIREFOX_ADDON_ID = 'extension@postfly.io'
/**
 * Firefox 安装时向用户说明、用户同意后才安装的数据类型：登录凭据（插件自己的会话）、
 * 用户保存的网页内容（图片、文章），以及被保存页面的地址和标题。
 * Firefox 包不带用量统计和错误上报（见 src/lib/telemetry.ts），所以这里没有那一类。
 */
const FIREFOX_DATA_COLLECTION = ['authenticationInfo', 'websiteContent', 'browsingActivity'] as const

const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url))
const srcRoot = fileURLToPath(new URL('./src', import.meta.url))
const isE2E = process.env.POSTFLY_EXTENSION_E2E === '1'
// The three store packages built against example addresses, to check what each one asks for
// (scripts/check-packages.mjs). Never published.
const isPackageCheck = process.env.POSTFLY_EXTENSION_PACKAGE_CHECK === '1'
// WXT calls prepare a build internally, but generating types needs no endpoints.
const isPrepare = process.argv.slice(2).includes('prepare')

const getWxtMode = () => {
  const explicitMode = process.env.MODE ?? process.env.NODE_ENV
  if (explicitMode) return explicitMode

  const argv = process.argv.join(' ')
  return /\b(build|zip)\b/.test(argv) ? 'production' : 'development'
}

/**
 * 单根 .env 策略：环境变量统一放在 monorepo 根目录的唯一 .env 中。
 * 因为不存在多个 .env.* 文件，所以没有"谁覆盖谁"的优先级问题，
 * 直接用 Vite 的 loadEnv 从根目录加载即可（prefix 传 '' 表示加载全部变量）。
 *
 * extension 自身目录不放 .env —— 仅根目录一处，便于维护。
 */
const loadRootEnv = (mode: string) =>
  isPrepare
    ? {}
    : isE2E
      ? {
          VITE_URL: 'http://127.0.0.1:4178',
          VITE_API_BASE_URL: 'http://127.0.0.1:4178',
          VITE_DEFAULT_LOCALE: 'en',
          VITE_ANALYTICS_PROVIDER: 'posthog',
          VITE_MONITORING_PROVIDER: 'sentry',
          VITE_THEME_MODE: 'system'
        }
      : isPackageCheck
        ? {
            VITE_URL: 'https://app.example.test',
            VITE_API_BASE_URL: 'https://api.example.test',
            VITE_STORAGE_URL: 'https://storage.example.test',
            VITE_DEFAULT_LOCALE: 'en',
            VITE_ANALYTICS_PROVIDER: 'posthog',
            VITE_MONITORING_PROVIDER: 'sentry',
            VITE_THEME_MODE: 'system'
          }
        : loadEnv(mode, workspaceRoot, '')

Object.assign(process.env, loadRootEnv(getWxtMode()))

// WXT 0.20.20 still declares Vite 7 plugin types while this workspace is on
// Vite 8. Keep the incompatibility at the config boundary until WXT updates
// its peer range; the returned object remains validated by WXT at runtime.
export default defineConfig({
  manifest: async ({ browser }) => {
    const mode = getWxtMode()
    const env = loadRootEnv(mode)
    const isDev = mode === 'development'

    const appConfig = {
      name: APP_NAME,
      apiBaseUrl: env.VITE_API_BASE_URL,
      url: env.VITE_URL
    }

    if (!isPrepare && !isDev && (!appConfig.apiBaseUrl || !appConfig.url)) {
      throw new Error(
        'Extension build requires VITE_API_BASE_URL and VITE_URL. Use extension:e2e for an isolated test build.'
      )
    }

    // 开发环境使用 <all_urls> 方便调试；
    // 生产构建从 env 中的 API / 站点地址派生最小权限，降低商店审核风险。
    // VITE_STORAGE_URL 是对象存储的地址（预签名上传地址所在的源）：插件把图片直接 PUT 过去，
    // 有了这个源的权限就不依赖 bucket 的 CORS 认识插件的源（每个浏览器、每次安装都可能不同）。
    // 对象存储与 API 同源时不用填。网页本身的访问靠点击右键菜单时的 activeTab，不申请 <all_urls>。
    const hostPermissions: string[] = isPrepare
      ? []
      : isDev
        ? ['<all_urls>']
        : [
            ...new Set(
              [appConfig.apiBaseUrl, appConfig.url, env.VITE_STORAGE_URL]
                .filter(Boolean)
                .map(url => `${new URL(url).origin}/*`)
            )
          ]

    return {
      name: appConfig.name,
      permissions: ['storage', 'cookies', 'contextMenus', 'scripting', 'activeTab'],
      host_permissions: hostPermissions,
      // 视频转储的四个站点：安装时不申请，用户在弹窗里逐站允许后才能看到这些站点的页面地址并显示横幅。
      // 站点开关默认全关（服务端下发），没有站点打开时弹窗里不出现这一项。
      optional_host_permissions: VIDEO_SITE_ORIGINS,
      // Firefox 需要固定的插件 id（存储和商店更新靠它）、最低版本，以及向用户说明会发送哪些数据。
      // 140（ESR）是第一个在安装时显示数据说明的版本；optional_host_permissions 需要 128 以上。
      ...(browser === 'firefox' && {
        browser_specific_settings: {
          gecko: {
            id: FIREFOX_ADDON_ID,
            strict_min_version: '140.0',
            data_collection_permissions: { required: [...FIREFOX_DATA_COLLECTION] }
          }
        }
      })
    }
  },
  dev: {
    server: {
      // WXT 开发服务器端口，供 popup 页面做 HMR
      port: 1234
    }
  },
  webExt: {
    // 关闭 web-ext 自动拉起浏览器和自动临时安装扩展
    // 当前仓库采用“手动在浏览器中加载 build 目录”的调试方式
    disabled: true
  },
  // WXT 源码目录
  srcDir: 'src',
  // WXT 入口点目录，包含 background/popup/content 等
  entrypointsDir: 'app',
  // 扩展构建输出目录
  outDir: isE2E ? 'build-e2e' : isPackageCheck ? 'build-check' : 'build',
  // 三个浏览器都用 Manifest V3（WXT 对 Firefox 默认是 V2）。
  manifestVersion: 3,
  // 启用 React 支持和自动图标生成
  modules: ['@wxt-dev/module-react', '@wxt-dev/auto-icons'],
  // 关闭 WXT 自动导入，避免和 monorepo 里的显式导入习惯冲突
  imports: false,
  vite: () => ({
    envDir: isE2E || isPackageCheck ? false : undefined,
    // Chromium rejects raw Unicode noncharacters (e.g. transliteration's
    // U+10FFFF sentinel) in content scripts. Vite 8's pinned Oxc emits it raw;
    // esbuild's ASCII output preserves the value as an accepted JS escape.
    build: { minify: 'esbuild' },
    esbuild: { charset: 'ascii' },
    // 复用 monorepo 的路径别名、Tailwind 和 SVG React 组件能力
    plugins: [
      tailwindcss(),
      svgr({
        svgrOptions: {
          exportType: 'default',
          ref: true,
          svgo: true,
          titleProp: true
        }
      })
    ],
    optimizeDeps: {
      // 避免把构建产物目录误参与依赖预构建
      exclude: ['*/build']
    },
    resolve: {
      tsconfigPaths: true,
      // 保证整个扩展运行时只使用一份 React，避免 hooks/context 异常
      dedupe: ['react', 'react-dom']
    },
    define: {
      // 向扩展代码注入可序列化的环境变量，并过滤掉不适合暴露的 path
      'process.env': Object.fromEntries(Object.entries(import.meta.env).filter(([key]) => key.toLowerCase() !== 'path'))
    },
    alias: {
      // 统一使用 ~/ 指向扩展 src 根目录
      '~': srcRoot
    }
  })
} as UserConfig)

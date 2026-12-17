import { builtinModules } from 'node:module'
import path from 'node:path'

import { defineConfig, loadEnv } from 'vite'

const external = [
  'electron',
  'electron-updater',
  '@sentry/electron/main',
  ...builtinModules,
  ...builtinModules.map(module => `node:${module}`)
]

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(import.meta.dirname, '../..'), 'VITE_')
  // 主进程把界面的 /api 请求转发到这个地址（见 src/main/app-protocol.ts）。
  const apiEndpoint =
    process.env.VITE_API_ENDPOINT ||
    process.env.VITE_API_BASE_URL ||
    env.VITE_API_ENDPOINT ||
    env.VITE_API_BASE_URL ||
    'http://localhost:8000'
  if (!/^https?:\/\//.test(apiEndpoint)) throw new Error('Desktop API endpoint must be an absolute HTTP(S) URL')
  return {
    resolve: {
      alias: {
        '~': path.resolve(import.meta.dirname, 'src')
      }
    },
    build: {
      lib: {
        entry: path.resolve(import.meta.dirname, 'src/main/main.ts'),
        formats: ['cjs'],
        fileName: () => 'main.cjs'
      },
      outDir: path.resolve(import.meta.dirname, '.vite/main'),
      emptyOutDir: true,
      rolldownOptions: {
        external
      }
    },
    define: {
      ...Object.fromEntries(
        ['VITE_SENTRY_DESKTOP_DSN', 'VITE_SENTRY_ENVIRONMENT'].map(key => [
          `process.env.${key}`,
          JSON.stringify(process.env[key] ?? env[key] ?? '')
        ])
      ),
      'process.env.VITE_API_ENDPOINT': JSON.stringify(apiEndpoint)
    },
    // do not remove logs when HMR
    clearScreen: false
  }
})

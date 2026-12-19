import { resolve } from 'node:path'

import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig } from 'vitest/config'

import { unitCoverage } from '../../scripts/testing/unit-coverage.mjs'

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/auth-client-native',
  plugins: [tsconfigPaths({ root: import.meta.dirname, projects: ['../../tsconfig.base.json'] })],
  test: {
    name: 'auth-client-native',
    watch: false,
    globals: true,
    environment: 'node',
    // The Expo plugin's own code runs in specs; only the native modules it imports are replaced.
    server: { deps: { inline: ['@better-auth/expo'] } },
    alias: Object.fromEntries(
      ['react-native', 'expo-constants', 'expo-linking', 'expo-network'].map(name => [
        name,
        resolve(import.meta.dirname, 'tests/native-modules.ts')
      ])
    ),
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: unitCoverage('libs/auth-client-native')
  }
}))

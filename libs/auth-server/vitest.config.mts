import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig } from 'vitest/config'

import { unitCoverage } from '../../scripts/testing/unit-coverage.mjs'

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/auth-server',
  plugins: [tsconfigPaths({ root: import.meta.dirname, projects: ['../../tsconfig.base.json'] })],
  test: {
    name: 'auth-server',
    watch: false,
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      POSTGRES_DATABASE_URL: 'postgresql://postfly_test:postfly_test@127.0.0.1:5432/postfly_test',
      BETTER_AUTH_SECRET: 'auth-server-test-secret-32-characters-minimum',
      BETTER_AUTH_URL: 'https://auth.example.test',
      EMAIL_FROM: 'noreply@example.test',
      RESEND_API_KEY: 're_auth_server_test',
      GOOGLE_CLIENT_ID: 'google-client-test',
      GOOGLE_CLIENT_SECRET: 'google-secret-test',
      GITHUB_CLIENT_ID: 'github-client-test',
      GITHUB_CLIENT_SECRET: 'github-secret-test',
      AUTH_APPLE_CLIENT_ID: 'apple-client-test',
      AUTH_APPLE_CLIENT_SECRET: 'apple-secret-test',
      AUTH_APPLE_APP_BUNDLE_IDENTIFIER: 'dev.postfly.test'
    },
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: unitCoverage('libs/auth-server')
  }
}))

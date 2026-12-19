import { spawnSync } from 'node:child_process'
import { isAbsolute } from 'node:path'

if (!process.env.EXTENSION_BUILD_DIR || !isAbsolute(process.env.EXTENSION_BUILD_DIR))
  throw new Error('Set EXTENSION_BUILD_DIR to the absolute directory of the extracted release archive')

// Only the specs that work with any build. The sign-in and capture specs need the e2e build:
// it is compiled against the stub API's address (e2e/stub-server.ts), a release build is not.
const specs = ['e2e/framework.spec.ts']

const result = spawnSync('pnpm', ['exec', 'playwright', 'test', '--config', 'playwright.config.mts', ...specs], {
  cwd: new URL('..', import.meta.url),
  stdio: 'inherit'
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1

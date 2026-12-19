import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// What each store package (Chrome, Edge, Firefox) asks the browser for, checked on the built
// packages themselves. A permission, a page or a host that slips into a manifest fails here
// rather than in a store review.
//
//   node scripts/check-packages.mjs            build the three packages against example
//                                              addresses, check them, load the Chromium ones
//   node scripts/check-packages.mjs --built    check the release packages already in build/
//                                              (their hosts come from the VITE_* variables)

const root = fileURLToPath(new URL('..', import.meta.url))
const built = process.argv.includes('--built')
const outDir = built ? 'build' : 'build-check'
const BROWSERS = ['chrome', 'edge', 'firefox']

const PERMISSIONS = ['activeTab', 'contextMenus', 'cookies', 'scripting', 'storage']
const VIDEO_HOSTS = [
  '*://*.bilibili.com/*',
  '*://*.twitter.com/*',
  '*://*.x.com/*',
  '*://*.xiaohongshu.com/*',
  '*://*.youtube.com/*',
  '*://twitter.com/*',
  '*://x.com/*'
]
/** Everything a manifest may contain. A new key has to be added here on purpose. */
const KEYS = [
  'action',
  'background',
  'browser_specific_settings',
  'host_permissions',
  'icons',
  'manifest_version',
  'name',
  'optional_host_permissions',
  'permissions',
  'version'
]

const addresses = built
  ? [process.env.VITE_API_BASE_URL, process.env.VITE_URL, process.env.VITE_STORAGE_URL]
  : ['https://api.example.test', 'https://app.example.test', 'https://storage.example.test']
const hosts = [...new Set(addresses.filter(Boolean).map(address => `${new URL(address).origin}/*`))].sort()

function run(command, args, env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

export function checkManifest(browser, manifest, expectedHosts) {
  const at = `${browser} manifest`
  assert.equal(manifest.manifest_version, 3, `${at}: Manifest V3`)
  assert.equal(manifest.name, 'Postfly', `${at}: name`)
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, `${at}: version`)
  const unknown = Object.keys(manifest).filter(key => !KEYS.includes(key))
  assert.deepEqual(unknown, [], `${at}: unexpected keys`)
  assert.deepEqual([...manifest.permissions].sort(), PERMISSIONS, `${at}: permissions`)
  assert.deepEqual([...manifest.host_permissions].sort(), expectedHosts, `${at}: sites reached without asking`)
  assert.ok(expectedHosts.length > 0, `${at}: the API address is missing`)
  assert.deepEqual([...manifest.optional_host_permissions].sort(), VIDEO_HOSTS, `${at}: sites asked for later`)
  assert.equal(manifest.action?.default_popup, 'popup.html', `${at}: popup`)
  assert.equal(manifest.action?.default_title, 'Postfly', `${at}: toolbar button title`)

  if (browser === 'firefox') {
    // Firefox has no extension service worker; the same script runs as an event page.
    assert.deepEqual(manifest.background, { scripts: ['background.js'] }, `${at}: background`)
    const gecko = manifest.browser_specific_settings?.gecko
    assert.equal(gecko?.id, 'extension@postfly.io', `${at}: add-on id`)
    assert.equal(gecko?.strict_min_version, '140.0', `${at}: oldest Firefox`)
    assert.deepEqual(
      gecko?.data_collection_permissions,
      { required: ['authenticationInfo', 'websiteContent', 'browsingActivity'] },
      `${at}: declared data`
    )
  } else {
    assert.deepEqual(manifest.background, { service_worker: 'background.js' }, `${at}: background`)
    assert.equal(manifest.browser_specific_settings, undefined, `${at}: Firefox-only settings`)
  }
}

function checkPackage(browser) {
  const directory = path.join(root, outDir, `${browser}-mv3`)
  const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'))
  checkManifest(browser, manifest, hosts)

  const pages = readdirSync(directory).filter(name => name.endsWith('.html'))
  assert.deepEqual(pages, ['popup.html'], `${browser}: pages in the package`)
  assert.ok(existsSync(path.join(directory, 'background.js')), `${browser}: background.js`)

  if (built) {
    const archives = readdirSync(path.join(root, outDir)).filter(name => name.endsWith(`-${browser}.zip`))
    assert.equal(archives.length, 1, `${browser}: exactly one archive in ${outDir}/`)
  }
  console.log(`ok ${browser}: ${manifest.permissions.length} permissions, hosts ${manifest.host_permissions.join(' ')}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!built) {
    // Like the e2e build: no developer or CI variable reaches these packages.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITE_')))
    for (const browser of BROWSERS) {
      run('pnpm', ['exec', 'wxt', 'build', '-b', browser], {
        ...env,
        POSTFLY_EXTENSION_PACKAGE_CHECK: '1',
        NODE_ENV: 'production'
      })
    }
  }
  for (const browser of BROWSERS) checkPackage(browser)

  if (!built) {
    // Edge runs Chromium extensions unchanged, so both Chromium packages are loaded in Chromium.
    // Firefox cannot be driven with an extension loaded here; it is walked through by hand (M1.3-A9).
    for (const browser of ['chrome', 'edge']) {
      run('pnpm', ['exec', 'playwright', 'test', '--config', 'playwright.config.mts', 'e2e/framework.spec.ts'], {
        ...process.env,
        EXTENSION_BUILD_DIR: path.join(outDir, `${browser}-mv3`)
      })
    }
  }
}

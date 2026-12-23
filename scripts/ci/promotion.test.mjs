import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

import { parse } from 'yaml'

import { deploymentConfig, githubClient, releaseTarget, verifyHead } from '../release/promotion.mjs'
import { developmentOnlyImages, infrastructureImages } from '../testing/backend-containers.mjs'

const commit = 'a'.repeat(40)
const repository = 'fixture/postfly'
const production = {
  GITHUB_REPOSITORY: repository,
  GITHUB_SHA: commit,
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_WORKFLOW: 'CI',
  RELEASE_ENVIRONMENT: 'production'
}
const staging = { ...production, GITHUB_REF: 'refs/heads/dev', RELEASE_ENVIRONMENT: 'staging' }
const target = releaseTarget(production)

test('staging follows dev push CI; production follows main push CI, with the triggering commit', () => {
  assert.equal(target.environment, 'production')
  assert.equal(releaseTarget(staging).environment, 'staging')
  for (const change of [
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_REF: 'refs/heads/dev' },
    { GITHUB_WORKFLOW: 'Deploy' },
    { RELEASE_COMMIT: 'c'.repeat(40) },
    { RELEASE_ENVIRONMENT: 'preview' },
    { RELEASE_ENVIRONMENT: 'constructor' }
  ])
    assert.throws(() => releaseTarget({ ...production, ...change }))
  for (const change of [{ GITHUB_REF: 'refs/heads/main' }, { GITHUB_WORKFLOW: 'Deploy' }])
    assert.throws(() => releaseTarget({ ...staging, ...change }))
})

test('the real command refuses a deployment once its branch has advanced', async t => {
  let head = commit
  const server = createServer((request, response) => {
    assert.equal(request.headers.authorization, 'Bearer isolated-test-token')
    response.setHeader('content-type', 'application/json')
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname.endsWith('/git/ref/heads/main')) response.end(JSON.stringify({ object: { sha: head } }))
    else {
      response.statusCode = 403
      response.end('{}')
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const env = {
    ...production,
    GITHUB_TOKEN: 'isolated-test-token',
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`
  }
  const api = githubClient(env)
  await verifyHead(api, target)
  const directory = mkdtempSync(join(tmpdir(), 'postfly-promotion-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const output = join(directory, 'outputs')
  const script = resolve('scripts/release/promotion.mjs')
  async function command(mode) {
    writeFileSync(output, '')
    const child = spawn(process.execPath, [script, mode], {
      cwd: directory,
      env: { ...env, GITHUB_OUTPUT: output },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let error = ''
    child.stderr.on('data', chunk => {
      error += chunk
    })
    child.stdout.resume()
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', resolve)
    })
    return { code, error, outputs: readFileSync(output, 'utf8') }
  }
  const resolved = await command('resolve')
  assert.equal(resolved.code, 0, resolved.error)
  assert.match(
    resolved.outputs,
    /environment=production\ncommit=a{40}\nrepository=fixture\/postfly\nprefix=ghcr.io\/fixture\/postfly/
  )
  head = 'd'.repeat(40)
  await assert.rejects(verifyHead(api, target), /obsolete deployment/)
  const stale = await command('resolve')
  assert.notEqual(stale.code, 0)
  assert.equal(stale.outputs, '')
  await assert.rejects(api('forbidden'), /GitHub 403/)
})

test('deployment configuration requires environment credentials, HTTPS and a pinned SSH host', () => {
  const env = {
    DEPLOY_HOST: 'example.invalid',
    DEPLOY_USER: 'postfly',
    DEPLOY_SSH_KEY: 'isolated-test-value',
    GHCR_TOKEN: 'isolated-test-value',
    PUBLIC_ORIGIN: 'https://example.invalid',
    DEPLOY_HOST_FINGERPRINT: `SHA256:${'a'.repeat(43)}`,
    DEPLOY_PATH: '/opt/postfly-staging'
  }
  deploymentConfig(env)
  for (const change of [
    { DEPLOY_SSH_KEY: '' },
    { DEPLOY_HOST_FINGERPRINT: '' },
    { DEPLOY_PATH: '/opt/../postfly' },
    { DEPLOY_PATH: '/opt/postfly;whoami' },
    { DEPLOY_PORT: '70000' },
    { PUBLIC_ORIGIN: 'http://example.invalid' },
    { PUBLIC_ORIGIN: 'https://example.invalid/' }
  ])
    assert.throws(() => deploymentConfig({ ...env, ...change }))
})

test('development, Testcontainers and deployment use the same immutable infrastructure versions', () => {
  const development = parse(readFileSync('docker/docker-compose.dev.yml', 'utf8'))
  assert.deepEqual(Object.keys(infrastructureImages).sort(), [
    'elasticsearch',
    'kong',
    'mongo',
    'postgres',
    'rabbitmq',
    'redis'
  ])
  for (const [service, image] of Object.entries(infrastructureImages)) {
    assert.match(
      image,
      service === 'elasticsearch'
        ? /^docker\.elastic\.co\/elasticsearch\/elasticsearch:[\d.]+@sha256:[a-f0-9]{64}$/
        : /^docker\.io\/library\/[a-z]+:[\w.-]+@sha256:[a-f0-9]{64}$/
    )
    assert.equal(development.services[service].image, image)
  }
  // MinIO replaces AWS S3 locally and in tests; it is pinned too, but must never be deployed.
  assert.deepEqual(Object.keys(developmentOnlyImages), ['minio'])
  assert.match(developmentOnlyImages.minio, /^cgr\.dev\/chainguard\/minio:latest@sha256:[a-f0-9]{64}$/)
  assert.equal(parse(readFileSync('docker/docker-compose.infra.yml', 'utf8')).services.minio, undefined)
  // Search is published on the internal network only and never blocks a release.
  const search = parse(readFileSync('docker/docker-compose.infra.yml', 'utf8')).services.elasticsearch
  assert.equal(search.ports, undefined)
  assert.match(
    readFileSync('scripts/release/deploy.sh', 'utf8'),
    /compose up -d --wait postgres redis mongo rabbitmq\n(#.*\n)*compose up -d --wait elasticsearch \|\| printf/
  )
  for (const workflow of ['ci', 'deploy']) {
    const config = parse(readFileSync(`.github/workflows/${workflow}.yml`, 'utf8'))
    const databases = Object.values(config.jobs).flatMap(job => Object.values(job.services ?? {}))
    assert.ok(databases.length > 0)
    for (const database of databases) assert.equal(database.image, infrastructureImages.postgres)
  }
  const app = parse(readFileSync('docker/docker-compose.app.yml', 'utf8'), { merge: true })
  for (const service of ['engine', 'pulse', 'worker']) {
    assert.equal(app.services[service].environment.REDIS_PORT, 6379)
    assert.equal(app.services[service].environment.MONGO_PORT, 27017)
  }
})

test('the gateway follows app containers to their new addresses after a deployment', () => {
  // Docker answers container names with a 600 s TTL. Recreated app containers can swap addresses,
  // and a gateway that kept the old answer sent /api to another service (HTTP 502 on staging).
  const kong = parse(readFileSync('docker/docker-compose.infra.yml', 'utf8')).services.kong.environment
  const ttl = Number(kong.KONG_DNS_VALID_TTL)
  assert.ok(Number.isInteger(ttl) && ttl > 0 && ttl <= 10, 'Kong must re-resolve upstream names within seconds')
  assert.match(
    readFileSync('scripts/testing/backend-containers.mjs', 'utf8'),
    /KONG_DNS_VALID_TTL: infrastructure\.services\.kong\.environment\.KONG_DNS_VALID_TTL/
  )
})

test('the gateway passes on a sign-in redirect whose headers exceed 4k', () => {
  // The phone app's Google/GitHub callback answers with the session cookies in Set-Cookie and again
  // inside the app link. nginx's default 4k header buffer turned that into HTTP 502 on staging.
  const kong = parse(readFileSync('docker/docker-compose.infra.yml', 'utf8')).services.kong.environment
  const kilobytes = value => Number(/^(\d+)k$/.exec(String(value))?.[1])
  const bufferSize = kilobytes(kong.KONG_NGINX_PROXY_PROXY_BUFFER_SIZE)
  assert.ok(bufferSize >= 16, 'Kong must accept at least 16k of upstream response headers')
  const [count, size] = String(kong.KONG_NGINX_PROXY_PROXY_BUFFERS).split(' ')
  assert.ok(Number(count) >= 4 && kilobytes(size) >= bufferSize)
  // nginx refuses to start unless busy buffers fit in the buffers minus one.
  const busy = kilobytes(kong.KONG_NGINX_PROXY_PROXY_BUSY_BUFFERS_SIZE)
  assert.ok(busy >= bufferSize && busy <= (Number(count) - 1) * kilobytes(size))
  const containers = readFileSync('scripts/testing/backend-containers.mjs', 'utf8')
  for (const name of ['PROXY_BUFFER_SIZE', 'PROXY_BUFFERS', 'PROXY_BUSY_BUFFERS_SIZE']) {
    assert.ok(containers.includes(`infrastructure.services.kong.environment.KONG_NGINX_PROXY_${name}`))
  }
})

test('CI deploys staging after dev push checks and production after main push checks', () => {
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const deploy = parse(readFileSync('.github/workflows/deploy.yml', 'utf8'))
  assert.deepEqual(ci.on.push.branches, ['dev', 'main'])
  const extensionRelease = parse(readFileSync('.github/workflows/release-extension.yml', 'utf8'))
  assert.equal(ci.on.push.tags, undefined)
  assert.deepEqual(extensionRelease.on.push.tags, ['v*'])
  assert.equal(extensionRelease.jobs['quality-gate'].uses, './.github/workflows/ci.yml')
  assert.equal(extensionRelease.jobs['quality-gate'].with.full, true)
  assert.equal(extensionRelease.jobs['quality-gate'].permissions.packages, 'write')
  // deploy.yml has no trigger of its own: every deployment follows a CI run's Required checks.
  assert.deepEqual(Object.keys(deploy.on), ['workflow_call'])
  assert.ok(ci.jobs['required-checks'].needs.includes('security'))
  for (const [job, environment, branch] of [
    ['deploy-staging', 'staging', 'dev'],
    ['deploy-production', 'production', 'main']
  ]) {
    const caller = ci.jobs[job]
    assert.equal(caller.needs, 'required-checks')
    assert.equal(caller.uses, './.github/workflows/deploy.yml')
    assert.equal(caller.with.environment, environment)
    assert.match(caller.if, /github.event_name == 'push'/)
    assert.match(caller.if, new RegExp(`refs/heads/${branch}`))
    // A successful aggregate can have deliberately skipped ancestors. An explicit
    // status function prevents GitHub's implicit success() from skipping deploy.
    assert.match(caller.if, /always\(\)/)
    assert.match(caller.if, /!cancelled\(\)/)
    assert.match(caller.if, /needs.required-checks.result == 'success'/)
  }
  assert.equal(ci.jobs['staging-deployment'], undefined)
  // Each environment builds, verifies and publishes its own commit's images before deploying them.
  assert.equal(deploy.jobs['build-and-push'].if, undefined)
  assert.deepEqual(deploy.jobs.deploy.needs, ['resolve', 'build-and-push'])
  assert.equal(deploy.jobs.deploy.environment.name, '${{ needs.resolve.outputs.environment }}')
  const steps = deploy.jobs['build-and-push'].steps
  const verify = steps.findIndex(step => step.id === 'verify-images')
  const publish = steps.findIndex(step => step.id === 'publish')
  assert.ok(verify >= 0 && verify < publish)
  assert.ok(deploy.jobs.deploy.steps.some(step => step.run?.includes('framework-smoke.mjs')))
  assert.equal(deploy.concurrency['cancel-in-progress'], false)
})

test('branch policy: dev PRs and pushes run affected suites, the release PR and main pushes run the full matrix', () => {
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const policy = parse(readFileSync('.github/workflows/pr-policy.yml', 'utf8'))
  assert.deepEqual(ci.on.pull_request.branches, ['dev', 'main'])
  assert.deepEqual(ci.on.push.branches, ['dev', 'main'])
  assert.equal(ci.permissions['pull-requests'], 'read')
  // PR policy must report on every pull request, including those targeting other branches.
  assert.equal(policy.on.pull_request.branches, undefined)
  assert.equal(policy.jobs.policy.name, 'PR policy')
})

test('every workflow that calls CI grants every permission CI or its jobs request', () => {
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const rank = { none: 0, read: 1, write: 2 }
  // GitHub validates nested job permissions before any job runs, even jobs that `if` would skip.
  const requested = {}
  for (const permissions of [ci.permissions, ...Object.values(ci.jobs).map(job => job.permissions ?? {})]) {
    for (const [scope, level] of Object.entries(permissions)) {
      if (rank[level] > rank[requested[scope] ?? 'none']) requested[scope] = level
    }
  }
  const callers = readdirSync('.github/workflows')
    .filter(file => file.endsWith('.yml'))
    .flatMap(file =>
      Object.entries(parse(readFileSync(`.github/workflows/${file}`, 'utf8')).jobs ?? {})
        .filter(([, job]) => job.uses === './.github/workflows/ci.yml')
        .map(([name, job]) => ({ name: `${file}:${name}`, permissions: job.permissions ?? {} }))
    )
  assert.ok(callers.length > 0)
  for (const caller of callers) {
    for (const [scope, level] of Object.entries(requested)) {
      assert.ok(
        rank[caller.permissions[scope] ?? 'none'] >= rank[level],
        `${caller.name} must grant ${scope}: ${level}`
      )
    }
  }
})

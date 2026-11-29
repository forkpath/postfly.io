import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const services = ['engine', 'web', 'pulse', 'worker', 'migrator']
export const DEPLOYMENT_BRANCHES = { staging: 'dev', production: 'main' }

export function releaseTarget(env) {
  const environment = env.RELEASE_ENVIRONMENT || 'production'
  const commit = env.RELEASE_COMMIT || env.GITHUB_SHA
  const repository = env.GITHUB_REPOSITORY
  assert.match(commit ?? '', /^[a-f0-9]{40}$/, 'Release requires a full commit SHA')
  assert.match(repository ?? '', /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'Invalid repository')
  assert.equal(commit, env.GITHUB_SHA, 'Release must use the triggering commit')
  // Both environments deploy only from CI, after that run's Required checks passed:
  // staging after the affected suites of a dev push, production after the full matrix of a main push.
  assert.ok(Object.hasOwn(DEPLOYMENT_BRANCHES, environment), 'Unknown deployment environment')
  const branch = DEPLOYMENT_BRANCHES[environment]
  assert.equal(env.GITHUB_EVENT_NAME, 'push', `${environment} deploys after a push to ${branch}`)
  assert.equal(env.GITHUB_REF, `refs/heads/${branch}`, `${environment} requires ${branch}`)
  assert.equal(env.GITHUB_WORKFLOW, 'CI', `${environment} must be called by CI`)
  return { environment, commit, repository, prefix: `ghcr.io/${repository.toLowerCase()}` }
}

export function githubClient(env) {
  assert.ok(env.GITHUB_TOKEN, 'GITHUB_TOKEN is required')
  const base = env.GITHUB_API_URL || 'https://api.github.com'
  return async path => {
    const response = await fetch(`${base}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30_000)
    })
    if (!response.ok) throw new Error(`GitHub ${response.status}: ${path.split('?')[0]}`)
    return response.json()
  }
}

export async function verifyHead(api, target) {
  const branch = DEPLOYMENT_BRANCHES[target.environment]
  const head = await api(`git/ref/heads/${branch}`)
  assert.equal(head.object?.sha, target.commit, `${branch} advanced; refusing an obsolete deployment`)
}

export function deploymentConfig(env) {
  for (const name of ['DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_SSH_KEY', 'GHCR_TOKEN', 'PUBLIC_ORIGIN']) {
    assert.ok(env[name]?.trim(), `Configure ${name} in the selected GitHub Environment`)
  }
  assert.match(env.DEPLOY_HOST_FINGERPRINT ?? '', /^SHA256:[A-Za-z0-9+/]{43}=?$/, 'Configure the SSH host fingerprint')
  assert.match(
    env.DEPLOY_PATH ?? '',
    /^\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/,
    'Invalid DEPLOY_PATH'
  )
  const port = Number(env.DEPLOY_PORT || 22)
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid DEPLOY_PORT')
  const origin = new URL(env.PUBLIC_ORIGIN)
  assert.equal(origin.protocol, 'https:', 'Public deployments require HTTPS')
  assert.equal(
    origin.origin,
    env.PUBLIC_ORIGIN,
    'PUBLIC_ORIGIN must be an origin without credentials, path or trailing slash'
  )
}

function output(values) {
  assert.ok(process.env.GITHUB_OUTPUT, 'GITHUB_OUTPUT is required')
  for (const [name, value] of Object.entries(values)) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

async function main(command) {
  const env = process.env
  const target = releaseTarget(env)
  if (command === 'config') {
    deploymentConfig(env)
    return
  }
  assert.ok(['resolve', 'head'].includes(command), 'Unknown promotion command')
  const api = githubClient(env)
  await verifyHead(api, target)
  if (command === 'head') return
  output(target)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2])

/**
 * Pull request branch policy, reported as the status check "PR policy".
 *
 * - Work branches (and Dependabot) open pull requests into dev.
 * - main only takes the release pull request from dev; CI runs the full matrix on it.
 *
 * GitHub cannot stop anyone from opening a pull request against another branch, so this
 * check makes such pull requests visibly fail; the dev and main rulesets require it.
 * See docs/development/branch-workflow.md.
 *
 * Usage (GitHub Actions, pull_request event): node scripts/ci/pr-policy.mjs
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const PULL_REQUEST_BASES = ['dev', 'main']

export function checkBranches({ base, head, headRepository, repository }) {
  if (!PULL_REQUEST_BASES.includes(base)) {
    return [`Pull requests must target ${PULL_REQUEST_BASES.join(' or ')}; this one targets "${base}".`]
  }
  if (base === 'main' && (head !== 'dev' || headRepository !== repository)) {
    return [
      `main only accepts the release pull request from this repository's dev branch; this one comes from "${headRepository}:${head}" (branch-workflow.md, section 4).`
    ]
  }
  return []
}

function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  const pullRequest = event.pull_request
  if (!pullRequest) throw new Error('PR policy runs on pull_request events only')
  const errors = checkBranches({
    base: pullRequest.base.ref,
    head: pullRequest.head.ref,
    headRepository: pullRequest.head.repo?.full_name,
    repository: process.env.GITHUB_REPOSITORY
  })

  const summary =
    errors.length === 0
      ? `PR policy passed: ${pullRequest.head.ref} -> ${pullRequest.base.ref}.`
      : `PR policy failed:\n\n${errors.map(error => `- ${error}`).join('\n')}`
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  if (errors.length > 0) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()

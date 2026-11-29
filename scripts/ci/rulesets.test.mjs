import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

import { parse } from 'yaml'

// .github/rulesets/*.json are the source of truth for the GitHub rulesets (branch-workflow.md, section 5).
// These tests keep them consistent with the workflows and the documented branch policy.
const root = resolve(import.meta.dirname, '../..')
const directory = resolve(root, '.github/rulesets')
const rulesets = Object.fromEntries(
  readdirSync(directory)
    .filter(file => file.endsWith('.json'))
    .map(file => [file.replace(/\.json$/, ''), JSON.parse(readFileSync(resolve(directory, file), 'utf8'))])
)
const GITHUB_ACTIONS_APP = 15368
const rule = (ruleset, type) => ruleset.rules.find(item => item.type === type)
const checks = ruleset => rule(ruleset, 'required_status_checks')?.parameters.required_status_checks.map(c => c.context)

test('one active branch ruleset per protected branch, named after the file and the branch', () => {
  assert.deepEqual(Object.keys(rulesets).sort(), ['dev', 'main'])
  for (const [file, ruleset] of Object.entries(rulesets)) {
    assert.equal(ruleset.name, file)
    assert.equal(ruleset.target, 'branch')
    assert.equal(ruleset.enforcement, 'active')
    assert.deepEqual(ruleset.conditions.ref_name.include, [`refs/heads/${file}`])
    // Nobody bypasses: dev and main both change only through pull requests.
    assert.deepEqual(ruleset.bypass_actors, [])
    assert.ok(rule(ruleset, 'deletion'))
    assert.ok(rule(ruleset, 'non_fast_forward'))
  }
})

test('required checks name real GitHub Actions jobs', () => {
  const ci = parse(readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8'))
  const policy = parse(readFileSync(resolve(root, '.github/workflows/pr-policy.yml'), 'utf8'))
  const jobNames = new Set([...Object.values(ci.jobs), ...Object.values(policy.jobs)].map(job => job.name))
  for (const ruleset of Object.values(rulesets)) {
    assert.deepEqual(checks(ruleset), ['Required checks', 'PR policy'])
    for (const check of rule(ruleset, 'required_status_checks').parameters.required_status_checks) {
      assert.ok(jobNames.has(check.context), `${ruleset.name}: no job named "${check.context}"`)
      assert.equal(check.integration_id, GITHUB_ACTIONS_APP)
    }
    // Both branches already exist; their checks apply to every update.
    assert.equal(rule(ruleset, 'required_status_checks').parameters.do_not_enforce_on_create, false)
  }
})

test('merge methods: work branches enter dev by rebase, dev enters main by merge commit, never squash', () => {
  const methods = name => rule(rulesets[name], 'pull_request').parameters.allowed_merge_methods
  assert.deepEqual(methods('dev'), ['merge', 'rebase'])
  // A merge commit keeps dev's commits; rebase would copy them and make dev and main diverge.
  assert.deepEqual(methods('main'), ['merge'])
  for (const ruleset of Object.values(rulesets)) {
    const pullRequest = rule(ruleset, 'pull_request').parameters
    assert.equal(pullRequest.required_approving_review_count, 0)
    assert.equal(pullRequest.required_review_thread_resolution, true)
    assert.equal(rule(ruleset, 'required_linear_history'), undefined)
    // main holds merge commits that dev never receives, so "up to date with main" could never pass.
    assert.equal(rule(ruleset, 'required_status_checks').parameters.strict_required_status_checks_policy, false)
  }
})

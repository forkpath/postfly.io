import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkBranches } from './pr-policy.mjs'

const repository = 'forkpath/postfly.io'
const pr = change => ({ base: 'dev', head: 'feat/login', headRepository: repository, repository, ...change })

test('work branches open pull requests into dev only', () => {
  assert.deepEqual(checkBranches(pr()), [])
  for (const base of ['arch', 'feature/login', 'release', 'Dev']) {
    assert.match(checkBranches(pr({ base }))[0], /must target dev or main/)
  }
})

test('main only accepts the release pull request from this repository dev branch', () => {
  assert.deepEqual(checkBranches(pr({ base: 'main', head: 'dev' })), [])
  assert.match(checkBranches(pr({ base: 'main' }))[0], /only accepts the release pull request/)
  assert.match(
    checkBranches(pr({ base: 'main', head: 'dev', headRepository: 'outsider/postfly.io' }))[0],
    /only accepts the release pull request/
  )
})

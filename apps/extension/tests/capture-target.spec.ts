import { describe, expect, it } from 'vitest'

import {
  filingOf,
  filingRequest,
  isFiled,
  isUnknownFiling,
  pruneFiling,
  TARGET_MAX_TAGS,
  toggleTag
} from '~/lib/capture/target'

const ORG = 'org-1'
const target = { organizationId: ORG, projectId: 'p1', tagIds: ['t1', 't2'] }

describe('@m1.3 C-1.5 where captures are filed', () => {
  it('uses the remembered choice only in the workspace it was made in', () => {
    expect(filingOf(target, ORG)).toEqual({ projectId: 'p1', tagIds: ['t1', 't2'] })
    expect(filingOf(target, 'org-2')).toEqual({ projectId: null, tagIds: [] })
    expect(filingOf(null, ORG)).toEqual({ projectId: null, tagIds: [] })
  })

  it('drops a project or tags the workspace no longer has, and keeps the same object when nothing changed', () => {
    const filing = filingOf(target, ORG)
    expect(pruneFiling(filing, new Set(['p1']), new Set(['t1', 't2']))).toBe(filing)
    expect(pruneFiling(filing, new Set(), new Set(['t2']))).toEqual({ projectId: null, tagIds: ['t2'] })
    expect(pruneFiling(filing, new Set(['p1']), new Set())).toEqual({ projectId: 'p1', tagIds: [] })
  })

  it('toggles a tag and stops adding at the limit', () => {
    expect(toggleTag(['t1'], 't2')).toEqual(['t1', 't2'])
    expect(toggleTag(['t1', 't2'], 't1')).toEqual(['t2'])
    const full = Array.from({ length: TARGET_MAX_TAGS }, (_, index) => `t${index}`)
    expect(toggleTag(full, 'one-more')).toBe(full)
    expect(toggleTag(full, 't0')).toHaveLength(TARGET_MAX_TAGS - 1)
  })

  it('sends only what was chosen', () => {
    expect(filingRequest({ projectId: null, tagIds: [] })).toEqual({})
    expect(filingRequest({ projectId: 'p1', tagIds: [] })).toEqual({ projectId: 'p1' })
    expect(filingRequest({ projectId: null, tagIds: ['t1'] })).toEqual({ tagIds: ['t1'] })
    expect(isFiled({ projectId: null, tagIds: [] })).toBe(false)
    expect(isFiled({ projectId: null, tagIds: ['t1'] })).toBe(true)
  })

  it("recognises the server's refusal of a deleted project or tag, and nothing else", () => {
    const refusal = (msg: unknown, status = 400) => ({ status, response: { status, data: { code: status, msg } } })
    expect(isUnknownFiling(refusal('Content: unknown_project_or_tag'))).toBe(true)
    expect(isUnknownFiling(refusal('Content: unknown_project_or_tag', 409))).toBe(true)
    expect(isUnknownFiling(refusal('Content: file_too_large'))).toBe(false)
    expect(isUnknownFiling(refusal(null))).toBe(false)
    expect(isUnknownFiling({ response: { data: null } })).toBe(false)
    expect(isUnknownFiling(new Error('Network Error'))).toBe(false)
    expect(isUnknownFiling(null)).toBe(false)
  })
})

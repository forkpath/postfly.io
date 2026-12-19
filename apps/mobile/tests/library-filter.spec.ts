import {
  clearSheetFilters,
  EMPTY_LIBRARY_FILTER,
  isFiltered,
  LIBRARY_MAX_TAGS,
  sheetFilterCount,
  toAssetFilter,
  toggleTag
} from '~/modules/product/library-filter'

const NOW = new Date('2026-12-19T08:00:00.000Z')
const PROJECT = '6f1d1f0e-4c0f-4d55-9a53-3b0c7b3f9a01'
const TAG_A = '9a7b5f3e-1c2d-4e6f-8a9b-0c1d2e3f4a5b'
const TAG_B = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'

describe('@m1.4 Library filters on the phone', () => {
  it('sends no condition when nothing is chosen', () => {
    expect(toAssetFilter(EMPTY_LIBRARY_FILTER, NOW)).toEqual({})
    expect(isFiltered(EMPTY_LIBRARY_FILTER)).toBe(false)
    expect(sheetFilterCount(EMPTY_LIBRARY_FILTER)).toBe(0)
  })

  it('combines type, date, project, tags and search text into one request', () => {
    const state = {
      type: 'video' as const,
      range: 'last7d' as const,
      projectId: PROJECT,
      tagIds: [TAG_A, TAG_B],
      q: '  launch '
    }

    expect(toAssetFilter(state, NOW)).toEqual({
      types: ['video'],
      createdFrom: '2026-12-12T08:00:00.000Z',
      projectId: PROJECT,
      tagIds: [TAG_A, TAG_B],
      q: 'launch'
    })
    expect(isFiltered(state)).toBe(true)
    // The button on the sheet counts what the sheet holds: one range, one project, two tags.
    expect(sheetFilterCount(state)).toBe(4)
  })

  it('treats "no project" as a condition and blank search text as none', () => {
    const state = { ...EMPTY_LIBRARY_FILTER, projectId: 'none', q: '   ' }
    expect(toAssetFilter(state, NOW)).toEqual({ projectId: 'none' })
    expect(sheetFilterCount(state)).toBe(1)
  })

  it('cuts search text to what the API accepts', () => {
    expect(toAssetFilter({ ...EMPTY_LIBRARY_FILTER, q: 'x'.repeat(300) }, NOW).q).toHaveLength(200)
  })

  it('adds and removes a tag, and takes no more than the API allows', () => {
    const one = toggleTag(EMPTY_LIBRARY_FILTER, TAG_A)
    expect(one.tagIds).toEqual([TAG_A])
    expect(toggleTag(one, TAG_A).tagIds).toEqual([])

    const full = {
      ...EMPTY_LIBRARY_FILTER,
      tagIds: Array.from({ length: LIBRARY_MAX_TAGS }, (_, index) => `tag-${index}`)
    }
    expect(toggleTag(full, TAG_A)).toBe(full)
  })

  it('clears what the sheet set and keeps the type tab and the search text', () => {
    const state = { type: 'image' as const, range: 'today' as const, projectId: PROJECT, tagIds: [TAG_A], q: 'cat' }
    expect(clearSheetFilters(state)).toEqual({ type: 'image', range: null, projectId: null, tagIds: [], q: 'cat' })
  })
})

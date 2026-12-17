import { describe, expect, it } from 'vitest'

import {
  EMPTY_FILTER,
  EMPTY_SELECTION,
  fromSavedViewFilter,
  isEmptyFilter,
  pruneSelection,
  sameFilter,
  selectAll,
  selectRange,
  toggled,
  toggleSelected,
  toListFilter,
  toSavedViewFilter
} from './library-state'

const now = new Date('2026-12-17T16:45:30.000Z')
const P = '00000000-0000-4000-8000-000000000001'
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'

describe('@m1.1 P-4.1 library filter state', () => {
  it('sends nothing for an empty filter and only the trash flag for the trash', () => {
    expect(isEmptyFilter(EMPTY_FILTER)).toBe(true)
    expect(isEmptyFilter({ ...EMPTY_FILTER, q: '  ' })).toBe(true)
    expect(isEmptyFilter({ ...EMPTY_FILTER, range: 'today' })).toBe(false)
    expect(toListFilter(EMPTY_FILTER, false, now)).toEqual({})
    expect(toListFilter(EMPTY_FILTER, true, now)).toEqual({ trashed: true })
  })

  it('normalizes order so equal filters share one cache key, and expands ranges per hour', () => {
    const a = {
      types: ['image', 'video'] as const,
      projectId: P,
      tagIds: [T2, T1],
      range: 'last7d' as const,
      q: ' coast '
    }
    const b = { ...a, types: ['video', 'image'] as const, tagIds: [T1, T2], q: 'coast' }
    const listed = toListFilter({ ...a, types: [...a.types] }, false, now)
    expect(listed).toEqual({
      types: ['image', 'video'],
      projectId: P,
      tagIds: [T1, T2],
      createdFrom: '2026-12-10T16:00:00.000Z',
      q: 'coast'
    })
    expect(toListFilter({ ...b, types: [...b.types] }, false, new Date('2026-12-17T16:59:59.000Z'))).toEqual(listed)
    expect(sameFilter({ ...a, types: [...a.types] }, { ...b, types: [...b.types] })).toBe(true)
    expect(sameFilter({ ...a, types: [...a.types] }, EMPTY_FILTER)).toBe(false)
  })

  it('round-trips through a saved view, keeping the relative range and dropping deleted references', () => {
    const filter = { types: ['audio' as const], projectId: 'none', tagIds: [T1], range: 'today' as const, q: 'memo' }
    const saved = toSavedViewFilter(filter)
    expect(saved).toEqual({ types: ['audio'], projectId: 'none', tagIds: [T1], range: 'today', q: 'memo' })
    expect(fromSavedViewFilter(saved)).toEqual(filter)
    expect(toSavedViewFilter(EMPTY_FILTER)).toEqual({})
    expect(fromSavedViewFilter({})).toEqual(EMPTY_FILTER)

    const known = { projectIds: new Set<string>(), tagIds: new Set([T2]) }
    expect(fromSavedViewFilter({ projectId: P, tagIds: [T1, T2] }, known)).toEqual({
      ...EMPTY_FILTER,
      tagIds: [T2]
    })
    expect(fromSavedViewFilter({ projectId: 'none' }, known).projectId).toBe('none')
  })

  it('toggles a value in a list', () => {
    expect(toggled(['a', 'b'], 'a')).toEqual(['b'])
    expect(toggled(['a'], 'b')).toEqual(['a', 'b'])
  })
})

describe('@m1.1 P-4.3 library selection', () => {
  const order = ['a', 'b', 'c', 'd', 'e']

  it('toggles single items and remembers the last one as the range anchor', () => {
    const one = toggleSelected(EMPTY_SELECTION, 'b')
    expect([...one.ids]).toEqual(['b'])
    expect(one.anchor).toBe('b')
    expect([...toggleSelected(one, 'b').ids]).toEqual([])
  })

  it('selects the span between the anchor and a shift-click in either direction', () => {
    const anchored = toggleSelected(EMPTY_SELECTION, 'd')
    expect([...selectRange(anchored, 'b', order).ids].sort()).toEqual(['b', 'c', 'd'])
    const down = selectRange(toggleSelected(EMPTY_SELECTION, 'b'), 'e', order)
    expect([...down.ids].sort()).toEqual(['b', 'c', 'd', 'e'])
    expect(down.anchor).toBe('b')
    // 没有起点（或起点已不在列表里）时就是一次普通点选。
    expect([...selectRange(EMPTY_SELECTION, 'c', order).ids]).toEqual(['c'])
    expect([...selectRange({ ids: new Set(['x']), anchor: 'x' }, 'c', order).ids].sort()).toEqual(['c', 'x'])
  })

  it('selects everything and drops what left the list', () => {
    const all = selectAll(order)
    expect(all.ids.size).toBe(5)
    const pruned = pruneSelection(all, ['b', 'c'])
    expect([...pruned.ids]).toEqual(['b', 'c'])
    expect(pruned.anchor).toBeNull()
    expect(pruneSelection(pruned, order)).toBe(pruned)
    expect(selectAll([]).anchor).toBeNull()
  })
})

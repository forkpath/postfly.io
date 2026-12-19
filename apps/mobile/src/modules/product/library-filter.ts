import type { AssetFilter, AssetType, SavedViewRange } from '@libs/asset-contract'

import { savedViewRangeStart } from '@libs/asset-contract'

/** What the Library's search box, type tabs and filter sheet are set to. */
export interface LibraryFilterState {
  readonly type: AssetType | 'all'
  readonly range: SavedViewRange | null
  /** A project id, `NO_PROJECT`, or null for any project. */
  readonly projectId: string | null
  readonly tagIds: readonly string[]
  /** As typed; trimmed when sent. */
  readonly q: string
}

export const EMPTY_LIBRARY_FILTER: LibraryFilterState = { type: 'all', range: null, projectId: null, tagIds: [], q: '' }

/** The ranges the sheet offers, in order. */
export const LIBRARY_RANGES = ['today', 'last7d', 'last30d', 'last90d'] as const satisfies readonly SavedViewRange[]

/** Most tags one filter can hold (the API's limit). */
export const LIBRARY_MAX_TAGS = 20

/** The conditions as the API takes them. A relative range starts counting from `now`. */
export function toAssetFilter(state: LibraryFilterState, now: Date = new Date()): AssetFilter {
  const q = state.q.trim().slice(0, 200)
  return {
    ...(state.type !== 'all' && { types: [state.type] }),
    ...(state.range && { createdFrom: savedViewRangeStart(state.range, now).toISOString() }),
    ...(state.projectId && { projectId: state.projectId }),
    ...(state.tagIds.length > 0 && { tagIds: [...state.tagIds] }),
    ...(q && { q })
  }
}

/** How many conditions the filter sheet holds; shown on its button. The type tabs and the search box show their own. */
export const sheetFilterCount = (state: LibraryFilterState): number =>
  (state.range ? 1 : 0) + (state.projectId ? 1 : 0) + state.tagIds.length

export const isFiltered = (state: LibraryFilterState): boolean =>
  state.type !== 'all' || state.q.trim() !== '' || sheetFilterCount(state) > 0

/** Adds the tag, or removes it when it is already there. A full filter takes no more. */
export function toggleTag(state: LibraryFilterState, tagId: string): LibraryFilterState {
  if (state.tagIds.includes(tagId)) return { ...state, tagIds: state.tagIds.filter(id => id !== tagId) }
  if (state.tagIds.length >= LIBRARY_MAX_TAGS) return state
  return { ...state, tagIds: [...state.tagIds, tagId] }
}

/** Clears what the sheet sets; the type tab and the search text stay. */
export const clearSheetFilters = (state: LibraryFilterState): LibraryFilterState => ({
  ...state,
  range: null,
  projectId: null,
  tagIds: []
})

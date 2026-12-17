import type { SavedViewFilter } from '@libs/asset-contract'

import { SAVED_VIEW_NAME_MAX_LENGTH } from '@libs/asset-contract'

import { ContentName } from './content-name.vo'
import { ContentError } from './content.error'

export interface SavedViewSnapshot {
  id: string
  organizationId: string
  userId: string
  name: string
  filter: SavedViewFilter
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

export interface SavedViewChanges {
  name?: string
  filter?: SavedViewFilter
  sortOrder?: number
}

/**
 * A view must narrow the library somehow, and it names its time window one way only:
 * a relative range that moves with the clock, or fixed dates.
 */
function checkFilter(filter: SavedViewFilter): SavedViewFilter {
  const conditions = [
    filter.types,
    filter.projectId,
    filter.tagIds,
    filter.range,
    filter.createdFrom,
    filter.createdTo,
    filter.q
  ]
  if (conditions.every(condition => condition === undefined)) throw new ContentError('invalid', 'empty_filter')
  if (filter.range && (filter.createdFrom || filter.createdTo)) throw new ContentError('invalid', 'ambiguous_range')
  if (filter.createdFrom && filter.createdTo && filter.createdFrom >= filter.createdTo) {
    throw new ContentError('invalid', 'invalid_range')
  }
  return {
    ...filter,
    ...(filter.types ? { types: [...new Set(filter.types)] } : {}),
    ...(filter.tagIds ? { tagIds: [...new Set(filter.tagIds)] } : {})
  }
}

export class SavedView {
  private constructor(private readonly state: SavedViewSnapshot) {}

  static restore(state: SavedViewSnapshot): SavedView {
    return new SavedView({ ...state })
  }

  static create(input: {
    id: string
    organizationId: string
    userId: string
    name: string
    filter: SavedViewFilter
    now: Date
  }): SavedView {
    return new SavedView({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      name: ContentName.create(input.name, SAVED_VIEW_NAME_MAX_LENGTH).value,
      filter: checkFilter(input.filter),
      sortOrder: 0,
      createdAt: input.now,
      updatedAt: input.now
    })
  }

  revise(changes: SavedViewChanges, now: Date): SavedView {
    if (changes.name === undefined && changes.filter === undefined && changes.sortOrder === undefined) {
      throw new ContentError('invalid', 'no_changes')
    }
    if (changes.sortOrder !== undefined && !Number.isSafeInteger(changes.sortOrder)) {
      throw new ContentError('invalid', 'invalid_sort_order')
    }
    return new SavedView({
      ...this.state,
      name:
        changes.name === undefined
          ? this.state.name
          : ContentName.create(changes.name, SAVED_VIEW_NAME_MAX_LENGTH).value,
      filter: changes.filter === undefined ? this.state.filter : checkFilter(changes.filter),
      sortOrder: changes.sortOrder ?? this.state.sortOrder,
      updatedAt: now
    })
  }

  snapshot(): SavedViewSnapshot {
    return { ...this.state }
  }
}

import type { AssetListFilter } from '@libs/api-client'
import type { AssetType, SavedViewFilter, SavedViewRange } from '@libs/asset-contract'

import { ASSET_TYPES, NO_PROJECT, savedViewRangeStart } from '@libs/asset-contract'

/** Library 工具栏上的筛选状态；各条件取交集。 */
export interface LibraryFilter {
  types: AssetType[]
  /** null 表示不限；`none` 表示未归入任何项目。 */
  projectId: string | null
  tagIds: string[]
  range: SavedViewRange | null
  q: string
}

export const EMPTY_FILTER: LibraryFilter = { types: [], projectId: null, tagIds: [], range: null, q: '' }

export function isEmptyFilter(filter: LibraryFilter): boolean {
  return (
    filter.types.length === 0 &&
    filter.projectId === null &&
    filter.tagIds.length === 0 &&
    filter.range === null &&
    filter.q.trim() === ''
  )
}

/** 选中则取消，未选中则加入；保持首次选择的顺序。 */
export function toggled<TValue>(list: readonly TValue[], value: TValue): TValue[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

/** 类型按固定顺序排列，这样「视频+图片」和「图片+视频」是同一个缓存键。 */
function orderedTypes(types: readonly AssetType[]): AssetType[] {
  return ASSET_TYPES.filter(type => types.includes(type))
}

/**
 * 换算成列表接口的参数。相对时间段按 `now` 所在的整点展开，
 * 同一小时内得到同一个起始时间，列表缓存不会每次渲染都失效。
 */
export function toListFilter(filter: LibraryFilter, trashed: boolean, now: Date): AssetListFilter {
  const q = filter.q.trim()
  const hour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000)
  return {
    ...(filter.types.length > 0 ? { types: orderedTypes(filter.types) } : {}),
    ...(filter.projectId === null ? {} : { projectId: filter.projectId }),
    ...(filter.tagIds.length > 0 ? { tagIds: [...filter.tagIds].sort() } : {}),
    ...(filter.range ? { createdFrom: savedViewRangeStart(filter.range, hour).toISOString() } : {}),
    ...(q ? { q } : {}),
    ...(trashed ? { trashed: true } : {})
  }
}

/** 保存为视图时保留相对时间段，明天打开「最近 7 天」仍然是最近 7 天。 */
export function toSavedViewFilter(filter: LibraryFilter): SavedViewFilter {
  const q = filter.q.trim()
  return {
    ...(filter.types.length > 0 ? { types: orderedTypes(filter.types) } : {}),
    ...(filter.projectId === null ? {} : { projectId: filter.projectId }),
    ...(filter.tagIds.length > 0 ? { tagIds: [...filter.tagIds].sort() } : {}),
    ...(filter.range ? { range: filter.range } : {}),
    ...(q ? { q } : {})
  }
}

export interface KnownReferences {
  projectIds: ReadonlySet<string>
  tagIds: ReadonlySet<string>
}

/** 打开保存的视图；其中已被删除的项目或标签直接忽略，而不是得到一个永远为空的列表。 */
export function fromSavedViewFilter(view: SavedViewFilter, known?: KnownReferences): LibraryFilter {
  const projectId = view.projectId ?? null
  return {
    types: orderedTypes(view.types ?? []),
    projectId:
      projectId !== null && projectId !== NO_PROJECT && known && !known.projectIds.has(projectId) ? null : projectId,
    tagIds: (view.tagIds ?? []).filter(id => !known || known.tagIds.has(id)),
    range: view.range ?? null,
    q: view.q ?? ''
  }
}

export function sameFilter(a: LibraryFilter, b: LibraryFilter): boolean {
  return JSON.stringify(toSavedViewFilter(a)) === JSON.stringify(toSavedViewFilter(b))
}

// ==================== 多选 ====================

export interface Selection {
  ids: ReadonlySet<string>
  /** 最近一次单独点选的资产，Shift 连选从它开始。 */
  anchor: string | null
}

export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null }

/** 单击切换一项，并把它记为连选的起点。 */
export function toggleSelected(selection: Selection, id: string): Selection {
  const ids = new Set(selection.ids)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  return { ids, anchor: id }
}

/** Shift 点选：把起点到当前项之间（含两端）按列表顺序全部选中；起点不在列表里时退化为单选。 */
export function selectRange(selection: Selection, id: string, order: readonly string[]): Selection {
  const from = selection.anchor === null ? -1 : order.indexOf(selection.anchor)
  const to = order.indexOf(id)
  if (from < 0 || to < 0) return toggleSelected(selection, id)
  const ids = new Set(selection.ids)
  for (let index = Math.min(from, to); index <= Math.max(from, to); index += 1) ids.add(order[index])
  return { ids, anchor: selection.anchor }
}

export function selectAll(order: readonly string[]): Selection {
  return { ids: new Set(order), anchor: order[0] ?? null }
}

/** 列表变化后（筛选、删除）去掉已经不在列表里的选中项。 */
export function pruneSelection(selection: Selection, order: readonly string[]): Selection {
  const present = new Set(order)
  const ids = new Set([...selection.ids].filter(id => present.has(id)))
  if (ids.size === selection.ids.size) return selection
  return { ids, anchor: selection.anchor !== null && present.has(selection.anchor) ? selection.anchor : null }
}

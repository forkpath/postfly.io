/** Where new captures are filed: the choice made in the popup, remembered on this browser. */
export interface CaptureTarget {
  /** The workspace the choice was made in; it means nothing in another one. */
  readonly organizationId: string
  readonly projectId: string | null
  readonly tagIds: readonly string[]
}

export interface Filing {
  readonly projectId: string | null
  readonly tagIds: readonly string[]
}

/** How many tags one capture can be given from the popup. */
export const TARGET_MAX_TAGS = 20

const UNFILED: Filing = { projectId: null, tagIds: [] }

/** The remembered choice, as far as it belongs to this workspace. */
export function filingOf(target: CaptureTarget | null, organizationId: string): Filing {
  if (!target || target.organizationId !== organizationId) return UNFILED
  return { projectId: target.projectId, tagIds: target.tagIds }
}

/** The choice without a project or tags that the workspace no longer has. */
export function pruneFiling(filing: Filing, projectIds: ReadonlySet<string>, tagIds: ReadonlySet<string>): Filing {
  const projectId = filing.projectId !== null && projectIds.has(filing.projectId) ? filing.projectId : null
  const kept = filing.tagIds.filter(id => tagIds.has(id))
  return projectId === filing.projectId && kept.length === filing.tagIds.length ? filing : { projectId, tagIds: kept }
}

/** Adds the tag, or takes it off when it is on. A tag past the limit is not added. */
export function toggleTag(tagIds: readonly string[], id: string): readonly string[] {
  if (tagIds.includes(id)) return tagIds.filter(tagId => tagId !== id)
  return tagIds.length >= TARGET_MAX_TAGS ? tagIds : [...tagIds, id]
}

/** The part of an upload or download request that says where the capture is filed. */
export function filingRequest(filing: Filing): { projectId?: string; tagIds?: string[] } {
  return {
    ...(filing.projectId ? { projectId: filing.projectId } : {}),
    ...(filing.tagIds.length > 0 ? { tagIds: [...filing.tagIds] } : {})
  }
}

export const isFiled = (filing: Filing): boolean => filing.projectId !== null || filing.tagIds.length > 0

/**
 * True when the server refused a request because its project or one of its tags does not exist
 * (deleted on the web since it was chosen here). The capture itself is fine.
 */
export function isUnknownFiling(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('response' in error)) return false
  const { response } = error
  if (typeof response !== 'object' || response === null || !('data' in response)) return false
  const { data } = response
  if (typeof data !== 'object' || data === null || !('msg' in data)) return false
  return typeof data.msg === 'string' && data.msg.includes('unknown_project_or_tag')
}

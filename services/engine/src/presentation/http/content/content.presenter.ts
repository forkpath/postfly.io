import type {
  Asset,
  AssetDetail,
  AssetVersion,
  CollabToken,
  Doc,
  DocCommentThread,
  Job,
  ListAssetsReq,
  ListDocSnapshotsRes,
  Notification,
  Project,
  SavedView,
  Tag,
  UploadSession,
  UploadStatusRes
} from '@libs/asset-contract'
import type { DocCommentThreadView } from '~/application/use-cases/content/doc-comment.use-cases'
import type { CollabTokenView, DocVersionView, DocView } from '~/application/use-cases/content/doc.use-cases'
import type { UploadStatusView, UploadView } from '~/application/use-cases/content/upload.use-cases'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { AssetFilter, NotificationView } from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'
import type { ProjectSnapshot, TagSnapshot } from '~/domain/content/project.entity'
import type { SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { NO_PROJECT } from '@libs/asset-contract'

/** Responses carry contract shapes only: no storage keys and no tenant columns. */
export function presentAsset(asset: AssetSnapshot & { thumbnailUrl?: string | null }): Asset {
  return {
    id: asset.id,
    type: asset.type,
    title: asset.title,
    projectId: asset.projectId,
    source: asset.source,
    sourceUrl: asset.sourceUrl,
    sourceTitle: asset.sourceTitle,
    status: asset.status,
    mime: asset.mime,
    sizeBytes: asset.sizeBytes,
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    tagIds: asset.tagIds,
    duplicateOfId: asset.duplicateOfId,
    thumbnailUrl: asset.thumbnailUrl ?? null,
    deletedAt: asset.deletedAt?.toISOString() ?? null,
    createdBy: asset.userId,
    createdAt: asset.createdAt.toISOString(),
    updatedAt: asset.updatedAt.toISOString()
  }
}

export function presentVersion(version: AssetVersionSnapshot): AssetVersion {
  return {
    id: version.id,
    assetId: version.assetId,
    kind: version.kind,
    mime: version.mime,
    sizeBytes: version.sizeBytes,
    params: version.params,
    createdByJobId: version.createdByJobId,
    createdAt: version.createdAt.toISOString()
  }
}

export function presentAssetDetail(
  asset: AssetSnapshot & { thumbnailUrl?: string | null },
  versions: AssetVersionSnapshot[]
): AssetDetail {
  return { ...presentAsset(asset), versions: versions.map(presentVersion) }
}

export function presentJob(job: JobSnapshot & { assetTitle?: string | null }): Job {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    assetId: job.assetId,
    assetTitle: job.assetTitle ?? null,
    parentRunId: job.parentRunId,
    attempts: job.attempts,
    error: job.error,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null
  }
}

export function presentProject(project: ProjectSnapshot): Project {
  return {
    id: project.id,
    name: project.name,
    color: project.color,
    sortOrder: project.sortOrder,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString()
  }
}

export function presentTag(tag: TagSnapshot): Tag {
  return { id: tag.id, name: tag.name, color: tag.color, createdAt: tag.createdAt.toISOString() }
}

export function presentSavedView(view: SavedViewSnapshot): SavedView {
  return {
    id: view.id,
    name: view.name,
    filter: view.filter,
    sortOrder: view.sortOrder,
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString()
  }
}

export function presentNotification(notification: NotificationView): Notification {
  return {
    id: notification.id,
    kind: notification.kind,
    jobId: notification.jobId,
    jobType: notification.jobType,
    assetId: notification.assetId,
    title: notification.title,
    errorCode: notification.errorCode,
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString()
  }
}

/** Query-string filter to the domain filter; the M0 single-value parameters fold into the lists. */
export function toAssetFilter(query: Omit<ListAssetsReq, 'cursor' | 'limit'>): AssetFilter {
  const types = [...new Set([...(query.types ?? []), ...(query.type ? [query.type] : [])])]
  const tagIds = [...new Set([...(query.tagIds ?? []), ...(query.tagId ? [query.tagId] : [])])]
  return {
    ...(types.length > 0 ? { types } : {}),
    ...(query.projectId === undefined ? {} : { projectId: query.projectId === NO_PROJECT ? null : query.projectId }),
    ...(tagIds.length > 0 ? { tagIds } : {}),
    ...(query.createdFrom ? { createdFrom: new Date(query.createdFrom) } : {}),
    ...(query.createdTo ? { createdTo: new Date(query.createdTo) } : {}),
    ...(query.q ? { q: query.q } : {}),
    trashed: query.trashed ?? false
  }
}

export function presentUpload(upload: UploadView): UploadSession {
  return {
    uploadId: upload.uploadId,
    assetId: upload.assetId,
    partSize: upload.partSize,
    partCount: upload.partCount,
    expiresAt: upload.expiresAt.toISOString()
  }
}

export function presentUploadStatus(upload: UploadStatusView): UploadStatusRes {
  return { ...presentUpload(upload), uploadedParts: upload.uploadedParts }
}

export interface AuthenticatedSession {
  user: { id: string }
}

export function contentScope(session: AuthenticatedSession, params: { organizationId: string }) {
  return { userId: session.user.id, organizationId: params.organizationId }
}

export function presentDoc(view: DocView): Doc {
  return {
    id: view.asset.id,
    title: view.asset.title,
    projectId: view.asset.projectId,
    workspaceRole: view.doc.workspaceRole,
    role: view.role,
    wordCount: view.doc.wordCount,
    contentUpdatedAt: view.doc.contentUpdatedAt?.toISOString() ?? null,
    deletedAt: view.asset.deletedAt?.toISOString() ?? null,
    members: view.members.map(member => ({
      userId: member.userId,
      name: member.name,
      email: member.email,
      image: member.image,
      role: member.role
    })),
    createdAt: view.asset.createdAt.toISOString(),
    updatedAt: view.doc.updatedAt.toISOString()
  }
}

export function presentDocVersions(versions: DocVersionView[]): ListDocSnapshotsRes {
  return { items: versions.map(version => ({ ...version, createdAt: version.createdAt.toISOString() })) }
}

export function presentDocCommentThread(thread: DocCommentThreadView): DocCommentThread {
  return {
    ...thread,
    comments: thread.comments.map(comment => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString()
  }
}

export function presentCollabToken(view: CollabTokenView): CollabToken {
  return { ...view, expiresAt: view.expiresAt.toISOString() }
}

import type {
  Asset,
  AssetDetail,
  AssetVersion,
  Job,
  Project,
  Tag,
  UploadSession,
  UploadStatusRes
} from '@libs/asset-contract'
import type { UploadStatusView, UploadView } from '~/application/use-cases/content/upload.use-cases'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { JobSnapshot } from '~/domain/content/job.entity'
import type { ProjectSnapshot, TagSnapshot } from '~/domain/content/project.entity'

/** Responses carry contract shapes only: no storage keys and no tenant columns. */
export function presentAsset(asset: AssetSnapshot): Asset {
  return {
    id: asset.id,
    type: asset.type,
    title: asset.title,
    projectId: asset.projectId,
    source: asset.source,
    sourceUrl: asset.sourceUrl,
    status: asset.status,
    mime: asset.mime,
    sizeBytes: asset.sizeBytes,
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    tagIds: asset.tagIds,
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

export function presentAssetDetail(asset: AssetSnapshot, versions: AssetVersionSnapshot[]): AssetDetail {
  return { ...presentAsset(asset), versions: versions.map(presentVersion) }
}

export function presentJob(job: JobSnapshot): Job {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    assetId: job.assetId,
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
